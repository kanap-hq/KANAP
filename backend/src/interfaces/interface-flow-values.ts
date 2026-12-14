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
    expression: `${alias}.code`,
    joins: [`LEFT JOIN LATERAL unnest(${flowCodes(field)}) AS ${alias}(code) ON true`],
  };
}
