export type FlowField = 'integration_pattern' | 'data_format';

/** Distinct codes in order of first use. A partially filled route is blank only if all its legs are. */
export function flowCodes(field: FlowField): string {
  return `ARRAY(SELECT l.${field} FROM interface_legs l
    WHERE l.tenant_id = i.tenant_id AND l.interface_id = i.id AND btrim(l.${field}) <> ''
    GROUP BY l.${field} ORDER BY min(l.order_index), l.${field})`;
}

/** Keep interfaces without a value in the blank group, including those with no legs. */
export function flowGroup(field: FlowField) {
  const alias = `flow_${field}`;
  return {
    expression: `${alias}.code`,
    joins: [`LEFT JOIN LATERAL unnest(${flowCodes(field)}) AS ${alias}(code) ON true`],
  };
}
