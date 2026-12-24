import type { EntityManager } from 'typeorm';
import { groupBy } from './interface-deliveries';
import { effectiveLegValue, sharedLegJoin } from './interface-usage-read';

export type FlowField = 'integration_pattern' | 'data_format';

/** What a usage of the leg says itself: its own pattern, or the format its job produces. A blank one leaves the leg's. */
const USAGE_VALUE: Record<FlowField, { value: string; owner: string }> = {
  integration_pattern: { value: 'b.integration_pattern', owner: '' },
  data_format: { value: 'COALESCE(sc.produced_format, b.produced_format)',
    owner: 'LEFT JOIN interface_shared_configs sc ON sc.tenant_id = b.tenant_id AND sc.id = b.shared_config_id' },
};

/**
 * Distinct codes of the interface `i`, in order of first use: what its instances run with, and for a leg set up in none, the
 * leg's own value (the definition's when it has one). An interface is blank only if none of them says a value.
 */
export function flowCodes(field: FlowField): string {
  const { value, owner } = USAGE_VALUE[field];
  return `ARRAY(SELECT e.code FROM (SELECT COALESCE(NULLIF(btrim(${value}), ''), ${effectiveLegValue(field)}) AS code, l.order_index
      FROM interface_legs l ${sharedLegJoin}
      LEFT JOIN interface_bindings b ON b.tenant_id = l.tenant_id AND b.interface_leg_id = l.id AND b.interface_id = l.interface_id ${owner}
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
 * `flowCodes` of both fields for the interfaces `ids` (a page of the list), the legs and definitions read once by ids and
 * the codes grouped and ordered by the database on their values: read for each row, a planner with stale statistics scans
 * the legs of the workspace each time.
 */
export async function readFlowCodes(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, Record<FlowField, string[]>>> {
  const out = new Map<string, Record<FlowField, string[]>>(ids.map((id) => [id, { integration_pattern: [], data_format: [] }]));
  if (!ids.length) return out;
  type Values = Record<FlowField, string | null>;
  const legs: Array<{ id: string; interface_id: string; order_index: number; shared_leg_id: string | null } & Values> = await mg.query(
    `SELECT l.id::text AS id, l.interface_id::text AS interface_id, l.order_index, l.shared_leg_id::text AS shared_leg_id, l.integration_pattern, l.data_format
       FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, [tenantId, ids]);
  const usages: Array<{ interface_leg_id: string; shared_config_id: string | null } & Values> = legs.length ? await mg.query(
    `SELECT DISTINCT b.interface_leg_id::text AS interface_leg_id, b.shared_config_id::text AS shared_config_id, b.integration_pattern, b.produced_format AS data_format
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`, [tenantId, ids]) : [];
  const jobs = new Map<string, string | null>((usages.some((usage) => usage.shared_config_id) ? await mg.query(
    'SELECT sc.id::text AS id, sc.produced_format FROM interface_shared_configs sc WHERE sc.tenant_id = $1 AND sc.id = ANY($2::uuid[])',
    [tenantId, [...new Set(usages.flatMap((usage) => usage.shared_config_id ?? []))]]) : []).map((row: any) => [row.id, row.produced_format]));
  const used = groupBy(usages, (usage) => usage.interface_leg_id);
  const definitions = new Map<string, Values>((legs.some((leg) => leg.shared_leg_id) ? await mg.query(
    'SELECT sl.id::text AS id, sl.integration_pattern, sl.data_format FROM interface_shared_legs sl WHERE sl.tenant_id = $1 AND sl.id = ANY($2::uuid[])',
    [tenantId, [...new Set(legs.flatMap((leg) => leg.shared_leg_id ?? []))]]) : []).map((row: any) => [row.id, row]));
  for (const field of ['integration_pattern', 'data_format'] as const) {
    const said = (usage: (typeof usages)[number]) => (field === 'data_format' && usage.shared_config_id ? jobs.get(usage.shared_config_id) : usage[field])?.trim() || null;
    const codes = legs.flatMap((leg) => {
      const own = leg.shared_leg_id == null ? leg[field] : definitions.get(leg.shared_leg_id)?.[field] ?? null;
      return (used.get(leg.id)?.map((usage) => said(usage) ?? own) ?? [own]).map((code) => ({ interface_id: leg.interface_id, order_index: leg.order_index, code }));
    });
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
