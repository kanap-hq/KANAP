import type { EntityManager } from 'typeorm';
import { assetInServiceSql, inServiceSql } from '../../technologies/technology-reach.service';

/**
 * What the packages of the servers and of the containers bring to the counts
 * (`vulnerability-reach-counts.ts`): a line of `package_updates` stands for a technology without a version,
 * and each of its servers is a link to it, as is each application that has a container with the package.
 * Its aliases start with `vr_p`.
 */

/**
 * The link `link` (an `asset_technologies` row) is answered for by the packages of its server: its system,
 * or a product its distribution shipped (`asset_external_links.packaged_link_ids`). What the packages say
 * replaces it, or a flaw the distribution corrected in its own build would still count.
 */
export const answeredByPackagesSql = (link: string): string => `EXISTS (
              SELECT 1 FROM asset_external_links vr_pm
               WHERE vr_pm.tenant_id = ${link}.tenant_id AND vr_pm.asset_id = ${link}.asset_id AND ${link}.id = ANY(vr_pm.packaged_link_ids))`;

/** One link per server in service of each package to update, with the columns of `assetLinksSql`. */
export const packageLinksSql = (p: { tenant: string; ids?: string }): string => `
          SELECT vr_pu.tenant_id, vr_pa.id AS subject_id, vr_pu.id AS technology_id, NULL::uuid AS technology_version_id, NULL::text AS installed_version
            FROM package_updates vr_pu
            CROSS JOIN LATERAL unnest(vr_pu.asset_ids) AS vr_pl(asset_id)
            JOIN assets vr_pa ON vr_pa.tenant_id = vr_pu.tenant_id AND vr_pa.id = vr_pl.asset_id AND ${assetInServiceSql('vr_pa')}
           WHERE vr_pu.tenant_id = ${p.tenant}${p.ids ? ` AND vr_pa.id = ANY(${p.ids}::uuid[])` : ''}`;

/** One link per container of each package to update, the subject being its application in service, with the same columns. */
export const containerLinksSql = (p: { tenant: string; ids?: string }): string => `
          SELECT vr_pu.tenant_id, vr_ps.application_id AS subject_id, vr_pu.id AS technology_id, NULL::uuid AS technology_version_id, NULL::text AS installed_version
            FROM package_updates vr_pu
            CROSS JOIN LATERAL unnest(vr_pu.sbom_ids) AS vr_pl(sbom_id)
            JOIN application_sboms vr_ps ON vr_ps.tenant_id = vr_pu.tenant_id AND vr_ps.id = vr_pl.sbom_id
            JOIN applications vr_pp ON vr_pp.tenant_id = vr_ps.tenant_id AND vr_pp.id = vr_ps.application_id AND ${inServiceSql('vr_pp')}
           WHERE vr_pu.tenant_id = ${p.tenant}${p.ids ? ` AND vr_ps.application_id = ANY(${p.ids}::uuid[])` : ''}`;

/** A container of an application, as the lists name it. */
export type ContainerOf = { id: string; application_id: string; name: string; version: string | null };

/** The containers `ids`, by id, those of an application out of service left out. */
export async function readContainers(mg: Pick<EntityManager, 'query'>, tenantId: string, ids: string[]): Promise<Map<string, ContainerOf>> {
  const rows: ContainerOf[] = ids.length === 0 ? [] : await mg.query(
    `SELECT s.id, s.application_id, s.name, s.version FROM application_sboms s
       JOIN applications ap ON ap.tenant_id = s.tenant_id AND ap.id = s.application_id AND ${inServiceSql('ap')}
      WHERE s.tenant_id = $1 AND s.id = ANY($2::uuid[]) ORDER BY lower(s.name), s.id`,
    [tenantId, ids],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * The lines a server or a container in service still has: one that has none left waits for the next
 * judgement to go. Listed once for the workspace, as looking each line's servers up took 95 ms on 2,300 lines.
 */
export const packagesInServiceSql = (tenant: string): string => `
              SELECT vr_pi.id FROM package_updates vr_pi CROSS JOIN LATERAL unnest(vr_pi.asset_ids) AS vr_pl(asset_id)
                JOIN assets vr_pa ON vr_pa.tenant_id = ${tenant} AND vr_pa.id = vr_pl.asset_id AND ${assetInServiceSql('vr_pa')} WHERE vr_pi.tenant_id = ${tenant}
              UNION
              SELECT vr_pi.id FROM package_updates vr_pi CROSS JOIN LATERAL unnest(vr_pi.sbom_ids) AS vr_pl(sbom_id)
                JOIN application_sboms vr_ps ON vr_ps.tenant_id = ${tenant} AND vr_ps.id = vr_pl.sbom_id
                JOIN applications vr_pp ON vr_pp.tenant_id = ${tenant} AND vr_pp.id = vr_ps.application_id AND ${inServiceSql('vr_pp')} WHERE vr_pi.tenant_id = ${tenant}`;

/** The flaws of a package to update: those it has, those to confirm, and those Ubuntu Pro alone fixes. */
export const packageCvesSql = (line: string): string => `(${line}.cves || ${line}.doubtful_cves || ${line}.reserved_cves)`;

/**
 * The groups the judgement stores (`package_update_counts`): the flaws that the same lines have, counted
 * once together, with the columns `keys`. A kernel that is behind closes thousands of flaws, and the
 * servers of a workspace share most of them: reading each at every display took 400 ms with 500 servers.
 * Written again when a line, a severity or an exploitation changed, and left alone otherwise.
 */
export const writePackageCountsSql = (p: { keys: readonly string[]; columns: string; severity: string; severe: string; exploited: string }): string => {
  const columns = p.keys.join(', ');
  const same = (a: string, b: string) => `(${a}.update_ids, ${p.keys.map((key) => `${a}.${key}`).join(', ')}) = (${b}.update_ids, ${p.keys.map((key) => `${b}.${key}`).join(', ')})`;
  return `
    WITH lines AS MATERIALIZED (
      SELECT vr_pu.id, row_number() OVER (ORDER BY vr_pu.id) AS n, ${packageCvesSql('vr_pu')} AS cves FROM package_updates vr_pu WHERE vr_pu.tenant_id = $1
    ), pairs AS MATERIALIZED (
      SELECT n, unnest(cves) AS cve_id FROM lines
    ), flaws AS MATERIALIZED (
      SELECT row_number() OVER () AS id, vr_pc.cve_id, ${p.severity} AS severity, ${p.severe} AS severe, ${p.exploited} AS exploited
        FROM vulnerability_cves vr_pc
        LEFT JOIN vulnerability_cve_records vr_pr ON vr_pr.cve_id = CASE WHEN vr_pc.cvss_score IS NULL THEN vr_pc.cve_id END
       WHERE vr_pc.cve_id = ANY(ARRAY(SELECT DISTINCT cve_id FROM pairs))
    ), sets AS (
      SELECT f.id, array_agg(p.n ORDER BY p.n) AS ns FROM pairs p JOIN flaws f ON f.cve_id = p.cve_id GROUP BY f.id
    ), sums AS MATERIALIZED (
      SELECT row_number() OVER () AS id, s.ns, ${p.columns} FROM sets s JOIN flaws vr_b ON vr_b.id = s.id GROUP BY s.ns
    ), fresh AS MATERIALIZED (
      SELECT u.update_ids, s.* FROM sums s
        JOIN (SELECT x.id, array_agg(l.id ORDER BY l.n) AS update_ids FROM (SELECT id, unnest(ns) AS n FROM sums) x JOIN lines l ON l.n = x.n GROUP BY x.id) u ON u.id = s.id
    ), gone AS (
      DELETE FROM package_update_counts g WHERE g.tenant_id = $1 AND NOT EXISTS (SELECT 1 FROM fresh f WHERE ${same('f', 'g')})
    )
    INSERT INTO package_update_counts (tenant_id, update_ids, ${columns})
    SELECT $1, f.update_ids, ${p.keys.map((key) => `f.${key}`).join(', ')} FROM fresh f
     WHERE NOT EXISTS (SELECT 1 FROM package_update_counts g WHERE g.tenant_id = $1 AND ${same('f', 'g')})`;
};

/**
 * What the packages to update add to `countsBySubjectSql`, from its links (`vr_links`), rows (`vr_rows`)
 * and classes (`vr_key_classes`): `vr_packages`, the figures of each subject from the groups of its lines,
 * and `vr_both`, to take away, those of the flaws it also has by a technology (`columns` over `vr_b`).
 */
export const packageTotalsSql = (p: { tenant: string; keys: readonly string[]; columns: string }): string => {
  const flaw = 'vr_s.cve_id, vr_s.severity, vr_s.severe, vr_s.exploited';
  return `
          vr_pgroups AS MATERIALIZED (
            SELECT vr_pg0.* FROM package_update_counts vr_pg0 WHERE vr_pg0.tenant_id = ${p.tenant}),
          vr_pgroup_lines AS MATERIALIZED (
            SELECT id, unnest(update_ids) AS update_id FROM vr_pgroups),
          vr_subject_pgroups AS MATERIALIZED (
            SELECT DISTINCT vr_l.subject_id, vr_gl.id FROM vr_links vr_l JOIN vr_pgroup_lines vr_gl ON vr_gl.update_id = vr_l.technology_id),
          vr_packages AS (
            SELECT vr_sp.subject_id, ${p.keys.map((key) => `sum(vr_pg.${key})::int AS ${key}`).join(', ')}
              FROM vr_subject_pgroups vr_sp JOIN vr_pgroups vr_pg ON vr_pg.id = vr_sp.id GROUP BY vr_sp.subject_id),
          vr_shared AS MATERIALIZED (
            SELECT vr_pf.id AS update_id, vr_r.class, vr_r.cve_id, vr_r.severity, vr_r.severe, vr_r.exploited
              FROM vr_rows vr_r
              JOIN (SELECT vr_pu.id, unnest(${packageCvesSql('vr_pu')}) AS cve_id FROM package_updates vr_pu WHERE vr_pu.tenant_id = ${p.tenant}) vr_pf ON vr_pf.cve_id = vr_r.cve_id),
          vr_both AS (
            SELECT vr_n.subject_id, ${p.keys.map((key) => `-vr_n.${key} AS ${key}`).join(', ')} FROM (
              SELECT vr_b.subject_id, ${p.columns} FROM (
                SELECT vr_l.subject_id, ${flaw} FROM vr_shared vr_s
                  JOIN vr_key_classes vr_kc ON vr_kc.class = vr_s.class
                  JOIN vr_links vr_l ON vr_l.technology_id = vr_kc.technology_id AND vr_l.vkey = vr_kc.vkey AND vr_l.num = vr_kc.num
                INTERSECT
                SELECT vr_l.subject_id, ${flaw} FROM vr_shared vr_s JOIN vr_links vr_l ON vr_l.technology_id = vr_s.update_id) vr_b
               GROUP BY vr_b.subject_id) vr_n)`;
};

/** The lines with a critical or high flaw. */
export const severePackagesSql = (tenant: string): string => `SELECT unnest(vr_pg.update_ids) FROM package_update_counts vr_pg WHERE vr_pg.tenant_id = ${tenant} AND vr_pg.severe > 0`;
