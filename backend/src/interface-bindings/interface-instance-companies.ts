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

export async function readInterfaceInstanceCompanies(
  mg: EntityManager, tenantId: string, interfaceIds: string[],
): Promise<Map<string, InterfaceInstanceCompanies>> {
  if (!interfaceIds.length) return new Map();
  const rows: Array<InterfaceInstanceCompanies & { interface_instance_id: string }> = await mg.query(
    `SELECT interface_instance_id, restriction, effective_company_ids, provisional, out_of_rule
       FROM (${interfaceInstanceCompaniesSql('$1', '$2')}) scope`,
    [tenantId, interfaceIds],
  );
  return new Map(rows.map(({ interface_instance_id, ...companies }) => [interface_instance_id, companies]));
}
