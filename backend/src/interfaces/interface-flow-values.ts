import type { EntityManager } from 'typeorm';
import { groupBy } from './interface-deliveries';
import { flowValues, readFlowJobs } from './interface-jobs';
import { effectiveLegValue } from './interface-usage-read';

export type FlowField = 'integration_pattern' | 'data_format';

/**
 * Distinct codes of the interface `i`, in order of first use: those of the jobs of its flows, and for a flow without a job
 * or a leg set up in no instance, the leg's own value. An interface is blank only if none of them says a value.
 */
export function flowCodes(field: FlowField): string {
  return `ARRAY(SELECT e.code FROM (SELECT CASE WHEN c.job_id IS NULL THEN ${effectiveLegValue(field)} ELSE j.${field} END AS code, l.order_index
      FROM interface_legs l
      LEFT JOIN interface_bindings b ON b.tenant_id = l.tenant_id AND b.interface_leg_id = l.id AND b.interface_id = l.interface_id
      LEFT JOIN interface_binding_jobs c ON c.tenant_id = b.tenant_id AND c.binding_id = b.id
      LEFT JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
     WHERE l.tenant_id = i.tenant_id AND l.interface_id = i.id) e
    WHERE btrim(e.code) <> '' GROUP BY e.code ORDER BY min(e.order_index), e.code)`;
}

/** Keep interfaces without a value in the blank group, including those with no legs. */
export function flowGroup(field: FlowField) {
  const alias = `flow_${field}`;
  return {
    alias,
    expression: `${alias}.code`,
    joins: [`LEFT JOIN LATERAL unnest(${flowCodes(field)}) AS ${alias}(code) ON true`],
  };
}

/**
 * `flowCodes` of both fields for the interfaces `ids` (a page of the list), the legs, flows and jobs read once by ids and
 * the codes grouped and ordered by the database on their values: read for each row, a planner with stale statistics scans
 * the legs of the workspace each time.
 */
export async function readFlowCodes(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, Record<FlowField, string[]>>> {
  const out = new Map<string, Record<FlowField, string[]>>(ids.map((id) => [id, { integration_pattern: [], data_format: [] }]));
  if (!ids.length) return out;
  type Values = Record<FlowField, string | null>;
  const legs: Array<{ id: string; interface_id: string; order_index: number } & Values> = await mg.query(
    `SELECT l.id::text AS id, l.interface_id::text AS interface_id, l.order_index, l.integration_pattern, l.data_format
       FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, [tenantId, ids]);
  const usages: Array<{ id: string; interface_leg_id: string }> = legs.length ? await mg.query(
    `SELECT b.id, b.interface_leg_id::text AS interface_leg_id
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`, [tenantId, ids]) : [];
  const jobs = await readFlowJobs(mg, tenantId, usages.length ? ids : []);
  const used = groupBy(usages, (usage) => usage.interface_leg_id);
  for (const field of ['integration_pattern', 'data_format'] as const) {
    const codes = legs.flatMap((leg) => (used.get(leg.id)?.flatMap((usage) => flowValues(field, jobs.get(usage.id) ?? [], leg)) ?? [leg[field]])
      .map((code) => ({ interface_id: leg.interface_id, order_index: leg.order_index, code })));
    const rows: Array<{ interface_id: string; codes: string[] }> = legs.length ? await mg.query(
      `SELECT x.interface_id, array_agg(x.code ORDER BY x.first, x.code) AS codes
         FROM (SELECT u.interface_id, u.code, min(u.order_index) AS first FROM unnest($1::text[], $2::text[], $3::int[]) u(interface_id, code, order_index)
                WHERE btrim(u.code) <> '' GROUP BY u.interface_id, u.code) x
        GROUP BY x.interface_id`,
      [codes.map((row) => row.interface_id), codes.map((row) => row.code), codes.map((row) => row.order_index)]) : [];
    for (const row of rows) out.get(row.interface_id)![field] = row.codes;
  }
  return out;
}
