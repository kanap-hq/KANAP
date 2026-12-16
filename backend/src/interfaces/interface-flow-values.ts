import type { EntityManager } from 'typeorm';
import { effectiveLegValue, sharedLegJoin } from './interface-usage-read';

export type FlowField = 'integration_pattern' | 'data_format';

/**
 * Distinct effective codes of the legs of `i` (the definition's when a leg has one), in order of first use.
 * A partially filled route is blank only if all its legs are.
 */
export function flowCodes(field: FlowField): string {
  return `ARRAY(SELECT e.code FROM (SELECT ${effectiveLegValue(field)} AS code, l.order_index
      FROM interface_legs l ${sharedLegJoin} WHERE l.tenant_id = i.tenant_id AND l.interface_id = i.id) e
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
 * `flowCodes` of both fields for the interfaces `ids` (a page of the list), the legs and definitions read once by ids and
 * the codes grouped and ordered by the database on their values: read for each row, a planner with stale statistics scans
 * the legs of the workspace each time.
 */
export async function readFlowCodes(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, Record<FlowField, string[]>>> {
  const out = new Map<string, Record<FlowField, string[]>>(ids.map((id) => [id, { integration_pattern: [], data_format: [] }]));
  if (!ids.length) return out;
  const legs: Array<{ interface_id: string; order_index: number; shared_leg_id: string | null } & Record<FlowField, string | null>> = await mg.query(
    `SELECT l.interface_id::text AS interface_id, l.order_index, l.shared_leg_id::text AS shared_leg_id, l.integration_pattern, l.data_format
       FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, [tenantId, ids]);
  const definitions = new Map<string, Record<FlowField, string | null>>((legs.some((leg) => leg.shared_leg_id) ? await mg.query(
    'SELECT sl.id::text AS id, sl.integration_pattern, sl.data_format FROM interface_shared_legs sl WHERE sl.tenant_id = $1 AND sl.id = ANY($2::uuid[])',
    [tenantId, [...new Set(legs.flatMap((leg) => leg.shared_leg_id ?? []))]]) : []).map((row: any) => [row.id, row]));
  for (const field of ['integration_pattern', 'data_format'] as const) {
    const code = (leg: (typeof legs)[number]) => (leg.shared_leg_id == null ? leg[field] : definitions.get(leg.shared_leg_id)?.[field] ?? null);
    const rows: Array<{ interface_id: string; codes: string[] }> = legs.length ? await mg.query(
      `SELECT x.interface_id, array_agg(x.code ORDER BY x.first, x.code) AS codes
         FROM (SELECT u.interface_id, u.code, min(u.order_index) AS first FROM unnest($1::text[], $2::text[], $3::int[]) u(interface_id, code, order_index)
                WHERE btrim(u.code) <> '' GROUP BY u.interface_id, u.code) x
        GROUP BY x.interface_id`,
      [legs.map((leg) => leg.interface_id), legs.map(code), legs.map((leg) => leg.order_index)]) : [];
    for (const row of rows) out.get(row.interface_id)![field] = row.codes;
  }
  return out;
}
