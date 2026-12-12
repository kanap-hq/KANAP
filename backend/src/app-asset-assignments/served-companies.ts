import { effectiveAssignmentsSql } from './effective-assignments';

/**
 * The companies a server serves: computed when read, never stored. They are the companies of the
 * deployments it runs, through its effective assignments (`effectiveAssignmentsSql`: a member of a
 * cluster runs what its cluster carries); a shared deployment (no company named) serves every
 * company of its application, so it brings them all (an application of the whole group holds a row
 * per company). Every deployment counts, whatever its lifecycle, as the assignment count does.
 *
 * Form: a SQL fragment, as `effectiveAssignmentsSql` (placeholders or columns, never values; inner
 * aliases start with `sc_`), and a batch read for a page of servers.
 */

/** One row per `(asset_id, company_id)` the servers of `assets` (a SQL array) serve, in the tenant `tenant`. */
export function servedCompanyIdsSql(p: { tenant: string; assets: string }): string {
  return `SELECT DISTINCT sc_e.asset_id, COALESCE(sc_l.company_id, sc_ac.company_id) AS company_id
       FROM (${effectiveAssignmentsSql({ tenant: p.tenant, assets: p.assets })}) sc_e
       JOIN app_instances sc_i ON sc_i.tenant_id = sc_e.tenant_id AND sc_i.id = sc_e.app_instance_id
       LEFT JOIN app_instance_companies sc_l ON sc_l.tenant_id = sc_i.tenant_id AND sc_l.app_instance_id = sc_i.id
       LEFT JOIN application_companies sc_ac ON sc_l.id IS NULL AND sc_ac.tenant_id = sc_i.tenant_id AND sc_ac.application_id = sc_i.application_id
      WHERE COALESCE(sc_l.company_id, sc_ac.company_id) IS NOT NULL`;
}

/**
 * The list filter on the companies an asset `a` serves: the names ticked, and `null` for "None" (a
 * server that serves no company: no deployment, or deployments of applications without a company),
 * joined by OR. Pushes the names on `params` (positional placeholders).
 */
export function servedCompaniesSetPredicate(values: unknown[], params: unknown[]): string {
  const served = servedCompanyIdsSql({ tenant: 'a.tenant_id', assets: 'ARRAY[a.id]' });
  const clauses: string[] = [];
  const names = values.filter((value) => value !== null && value !== undefined).map(String);
  if (names.length > 0) {
    const placeholders = names.map((name) => {
      params.push(name);
      return `$${params.length}`;
    });
    clauses.push(`EXISTS (SELECT 1 FROM (${served}) sc
        JOIN companies sc_c ON sc_c.tenant_id = a.tenant_id AND sc_c.id = sc.company_id
       WHERE sc_c.name IN (${placeholders.join(', ')}))`);
  }
  if (values.some((value) => value === null || value === undefined)) clauses.push(`NOT EXISTS (SELECT 1 FROM (${served}) sc)`);
  return clauses.length > 0 ? `(${clauses.join(' OR ')})` : '1=0';
}

type Querier = { query: (sql: string, params?: unknown[]) => Promise<any> };

/** The companies each server of `assetIds` serves, by name (sorted), in one statement; a server that serves none is absent. */
export async function servedCompaniesOf(
  manager: Querier,
  tenantId: string,
  assetIds: string[],
): Promise<Map<string, Array<{ id: string; name: string }>>> {
  const out = new Map<string, Array<{ id: string; name: string }>>();
  if (assetIds.length === 0) return out;
  const rows: Array<{ asset_id: string; id: string; name: string }> = await manager.query(
    `SELECT s.asset_id::text AS asset_id, c.id::text AS id, c.name
       FROM (${servedCompanyIdsSql({ tenant: '$1', assets: '$2' })}) s
       JOIN companies c ON c.tenant_id = $1 AND c.id = s.company_id
      ORDER BY lower(c.name), c.id`,
    [tenantId, Array.from(new Set(assetIds))],
  );
  for (const row of rows) out.set(row.asset_id, [...(out.get(row.asset_id) ?? []), { id: row.id, name: row.name }]);
  return out;
}
