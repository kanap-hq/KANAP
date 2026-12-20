import type { EntityManager } from 'typeorm';
import { effectiveCompanyIdsSql, hasOutOfRuleSql } from '../interfaces/interface-companies';

export type InterfaceInstanceCompanies = {
  effective_company_ids: string[];
  provisional: boolean;
  out_of_rule: boolean;
  restriction: string[];
};

/** The stored restriction, including any companies since removed from the interface's scope. */
export function interfaceInstanceRestrictionSql(path: string): string {
  return `ARRAY(SELECT r.company_id FROM interface_instance_companies r
                 WHERE r.tenant_id = ${path}.tenant_id AND r.interface_instance_id = ${path}.id
                 ORDER BY r.company_id)`;
}

/**
 * One row per interface instance with a binding for the detail and company filters. Arguments are SQL
 * expressions for a tenant and an array of interface IDs. Evaluate I2 once per interface.
 * Evaluate I3 on each known business end, including when its neighbour is still missing.
 * Only after that compute the intersection (or union) of the two sets actually served.
 */
export function interfaceInstanceCompaniesSql(tenantSql: string, interfaceIdsSql: string): string {
  return `WITH parents AS MATERIALIZED (
    SELECT i.tenant_id, i.id AS interface_id, i.source_application_id, i.target_application_id,
           ARRAY(SELECT c.id FROM unnest(${effectiveCompanyIdsSql('i')}) e(company_id)
                   JOIN companies c ON c.tenant_id = i.tenant_id AND c.id = e.company_id ORDER BY c.id) AS effective,
           ${hasOutOfRuleSql('i')} AS broken
      FROM interfaces i WHERE i.tenant_id = ${tenantSql} AND i.id = ANY(${interfaceIdsSql}::uuid[])
  ), paths AS MATERIALIZED (
    SELECT i.*, p.id AS interface_instance_id, ${interfaceInstanceRestrictionSql('p')} AS restriction
      FROM parents i
      JOIN interface_instances p ON p.tenant_id = i.tenant_id AND p.interface_id = i.interface_id
  ), business_ends AS MATERIALIZED (
    SELECT p.tenant_id, p.interface_id, p.interface_instance_id, p.restriction, scope.requested,
           p.broken OR NOT (p.restriction <@ p.effective) AS broken,
           CASE WHEN d.id IS NOT NULL THEN e.role END AS role,
           ARRAY(SELECT ac.company_id FROM application_companies ac
                  WHERE ac.tenant_id = p.tenant_id AND ac.application_id = d.application_id
                    AND ac.company_id = ANY(scope.requested)) AS relevant,
           ARRAY(SELECT dc.company_id FROM app_instance_companies dc
                  WHERE dc.tenant_id = p.tenant_id AND dc.app_instance_id = d.id) AS served
      FROM paths p
      CROSS JOIN LATERAL (SELECT COALESCE(NULLIF(p.restriction, '{}'), p.effective) AS requested) scope
      JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_id = p.interface_id
                               AND b.interface_instance_id = p.interface_instance_id
      LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.interface_id = b.interface_id AND l.id = b.interface_leg_id
      CROSS JOIN LATERAL (VALUES (l.from_role, b.source_instance_id), (l.to_role, b.target_instance_id)) e(role, deployment_id)
      LEFT JOIN app_instances d ON d.tenant_id = b.tenant_id AND d.id = e.deployment_id
                               AND d.application_id = CASE e.role WHEN 'source' THEN p.source_application_id
                                                                 WHEN 'target' THEN p.target_application_id END
  ), coverage AS (
    SELECT e.tenant_id, e.interface_id, e.interface_instance_id, e.restriction, e.requested,
           count(DISTINCT e.role) < 2 AS provisional,
           bool_or(e.broken OR (cardinality(e.relevant) > 0 AND cardinality(e.served) > 0
                                AND NOT (e.relevant && e.served))) AS out_of_rule,
           array_agg(c.id) FILTER (WHERE e.role = 'source' AND c.id IS NOT NULL) AS source_ids,
           array_agg(c.id) FILTER (WHERE e.role = 'target' AND c.id IS NOT NULL) AS target_ids
      FROM business_ends e
      LEFT JOIN LATERAL unnest(e.relevant) c(id) ON cardinality(e.served) = 0 OR c.id = ANY(e.served)
     GROUP BY e.tenant_id, e.interface_id, e.interface_instance_id, e.restriction, e.requested
  )
  SELECT c.tenant_id, c.interface_id, c.interface_instance_id, c.restriction, c.provisional, c.out_of_rule,
         CASE WHEN c.provisional THEN c.requested
              WHEN c.source_ids && c.target_ids THEN ARRAY(SELECT unnest(c.source_ids) INTERSECT SELECT unnest(c.target_ids) ORDER BY 1)
              ELSE ARRAY(SELECT unnest(c.source_ids) UNION SELECT unnest(c.target_ids) ORDER BY 1)
          END AS effective_company_ids
    FROM coverage c`;
}

/**
 * `interfaceInstanceCompaniesSql` for the instances of `interfaceIds`, read one table at a time by ids and computed here,
 * the effective companies of an interface (`interface_effective_company_ids`) and the I2 flag (`hasOutOfRuleSql`) included:
 * joined, or read for each row, a planner with stale statistics scans a whole table for each instance. The selection's SQL
 * keeps the joined form; a spec holds both to the same result.
 */
export async function readInterfaceInstanceCompanies(
  mg: EntityManager, tenantId: string, interfaceIds: string[],
  options?: { includeEmpty?: boolean },
): Promise<Map<string, InterfaceInstanceCompanies>> {
  if (!interfaceIds.length) return new Map();
  const rows = async <T>(sql: string, ids: Iterable<string | null>): Promise<T[]> => {
    const wanted = [...new Set([...ids].filter((id): id is string => !!id))];
    return wanted.length ? mg.query(sql, [tenantId, wanted]) : [];
  };
  const grouped = <T, V>(list: T[], key: (row: T) => string, value: (row: T) => V) => {
    const out = new Map<string, V[]>();
    for (const row of list) {
      if (!out.has(key(row))) out.set(key(row), []);
      out.get(key(row))!.push(value(row));
    }
    return out;
  };
  const companiesOf = (list: Array<{ owner: string; company_id: string }>) => grouped(list, (row) => row.owner, (row) => row.company_id);
  const interfaces = await rows<{ id: string; source_application_id: string | null; target_application_id: string | null }>(
    'SELECT i.id, i.source_application_id, i.target_application_id FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])', interfaceIds);
  const restrictionOf = companiesOf(await rows('SELECT r.interface_id AS owner, r.company_id FROM interface_companies r WHERE r.tenant_id = $1 AND r.interface_id = ANY($2::uuid[])',
    interfaces.map((i) => i.id)));
  const paths = await rows<{ id: string; interface_id: string }>(
    'SELECT p.id, p.interface_id FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])', interfaces.map((i) => i.id));
  const pathRestrictionOf = companiesOf(await rows(`SELECT r.interface_instance_id AS owner, r.company_id FROM interface_instance_companies r
    WHERE r.tenant_id = $1 AND r.interface_instance_id = ANY($2::uuid[])`, paths.map((p) => p.id)));
  const bindings = await rows<{ interface_id: string; interface_instance_id: string; interface_leg_id: string; source_instance_id: string;
    target_instance_id: string }>(`SELECT b.interface_id, b.interface_instance_id, b.interface_leg_id, b.source_instance_id, b.target_instance_id
    FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_instance_id = ANY($2::uuid[])`, paths.map((p) => p.id));
  const bindingsOf = grouped(bindings, (b) => b.interface_instance_id, (b) => b);
  const legs = new Map((await rows<{ id: string; interface_id: string; from_role: string; to_role: string }>(
    'SELECT l.id, l.interface_id, l.from_role, l.to_role FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
    bindings.map((b) => b.interface_leg_id))).map((leg) => [leg.id, leg]));
  const deployments = new Map((await rows<{ id: string; application_id: string }>(
    'SELECT d.id, d.application_id FROM app_instances d WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[])',
    bindings.flatMap((b) => [b.source_instance_id, b.target_instance_id]))).map((d) => [d.id, d]));
  const servedBy = companiesOf(await rows(`SELECT dc.app_instance_id AS owner, dc.company_id FROM app_instance_companies dc
    WHERE dc.tenant_id = $1 AND dc.app_instance_id = ANY($2::uuid[])`, deployments.keys()));
  const held = companiesOf(await rows('SELECT ac.application_id AS owner, ac.company_id FROM application_companies ac WHERE ac.tenant_id = $1 AND ac.application_id = ANY($2::uuid[])',
    [...interfaces.flatMap((i) => [i.source_application_id, i.target_application_id]), ...[...deployments.values()].map((d) => d.application_id)]));
  const sorted = (ids: Iterable<string>) => [...new Set(ids)].sort();
  // `interface_effective_company_ids`: the restriction; else the companies common to the applications; else those of both.
  // Only the companies that exist; the I2 flag: a restriction company neither application holds.
  const named = new Set((await rows<{ id: string }>('SELECT c.id FROM companies c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])',
    [...restrictionOf.values(), ...held.values()].flat())).map((c) => c.id));
  const parents = new Map(interfaces.map((i) => {
    const restriction = restrictionOf.get(i.id) ?? [];
    const [source, target] = [held.get(i.source_application_id ?? '') ?? [], held.get(i.target_application_id ?? '') ?? []];
    const common = source.filter((id) => target.includes(id));
    const effective = sorted(restriction.length ? restriction : common.length ? common : [...source, ...target]).filter((id) => named.has(id));
    return [i.id, { ...i, effective, broken: restriction.some((id) => !source.includes(id) && !target.includes(id)) }];
  }));
  const out = new Map<string, InterfaceInstanceCompanies>();
  for (const path of paths) {
    const parent = parents.get(path.interface_id)!;
    const own = (bindingsOf.get(path.id) ?? []).filter((b) => b.interface_id === path.interface_id);
    // The internal exchange read also needs the stored restriction and provisional scope of empty parents.
    if (!own.length && !options?.includeEmpty) continue;
    const restriction = sorted(pathRestrictionOf.get(path.id) ?? []);
    const requested = restriction.length ? restriction : parent.effective;
    const broken = parent.broken || !restriction.every((id) => parent.effective.includes(id));
    const roles = new Set<string>();
    const kept: Record<string, string[]> = { source: [], target: [] };
    let outOfRule = broken;
    for (const b of own) {
      const found = legs.get(b.interface_leg_id);
      const leg = found?.interface_id === b.interface_id ? found : undefined;
      for (const [role, id] of [[leg?.from_role, b.source_instance_id], [leg?.to_role, b.target_instance_id]] as const) {
        const d = id ? deployments.get(id) : undefined;
        const application = role === 'source' ? parent.source_application_id : role === 'target' ? parent.target_application_id : null;
        if (!d || !application || d.application_id !== application) continue;
        roles.add(role!);
        const served = servedBy.get(d.id) ?? [];
        const relevant = (held.get(d.application_id) ?? []).filter((company) => requested.includes(company));
        if (relevant.length && served.length && !relevant.some((company) => served.includes(company))) outOfRule = true;
        kept[role!].push(...relevant.filter((company) => !served.length || served.includes(company)));
      }
    }
    const provisional = roles.size < 2;
    const common = kept.source.filter((id) => kept.target.includes(id));
    out.set(path.id, {
      restriction, effective_company_ids: provisional ? requested : sorted(common.length ? common : [...kept.source, ...kept.target]),
      provisional, out_of_rule: outOfRule,
    });
  }
  return out;
}
