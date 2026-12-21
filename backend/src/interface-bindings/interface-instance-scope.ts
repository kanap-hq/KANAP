import type { EntityManager } from 'typeorm';
import type { Delivery } from '../interfaces/interface-deliveries';

export type ScopeChange = { leg_id: string; excluded: boolean };

export async function readExclusions(mg: EntityManager, tenant: string, ids: readonly string[]) {
  return mg.query<Array<{ instance_id: string; leg_ids: string[] }>>(`
    SELECT interface_instance_id AS instance_id, array_agg(interface_leg_id ORDER BY interface_leg_id) AS leg_ids
      FROM interface_instance_exclusions
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
     GROUP BY interface_instance_id ORDER BY interface_instance_id`, [tenant, ids]);
}

/** Keep the functional routes intact. In particular a step can still serve another output. */
export function instanceRoutes(deliveries: Delivery[], excluded: string[]) {
  if (!excluded.length) return deliveries;
  const skip = new Set(excluded);
  return deliveries.filter(d => !skip.has(d.output_leg_id)).map(d => ({
    ...d, input_leg_ids: d.input_leg_ids.filter(id => !skip.has(id)),
  }));
}
