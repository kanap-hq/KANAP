import type { EntityManager } from 'typeorm';

/**
 * One-time initialization, also used immediately after a legacy writer creates its legs.
 * Only a whole, untouched legacy route can prove an association. In particular a missing
 * declaration on an already described output is never a reason to synthesize one.
 * The application at a middleware end may depend on the instance. Leave it open here.
 */
export async function initializeInterfaceRoutes(mg: EntityManager, tenantId: string, ids: string[] | null) {
  const [counts] = await mg.query(`
    WITH routes AS (
      SELECT i.id, i.source_application_id, i.target_application_id,
             (array_agg(l.id) FILTER (WHERE l.leg_type = 'extract'))[1] AS input,
             (array_agg(l.id) FILTER (WHERE l.leg_type = 'load'))[1] AS output,
             (array_agg(l.id) FILTER (WHERE l.leg_type = 'transform'))[1] AS step
        FROM interfaces i JOIN interface_legs l ON l.tenant_id = i.tenant_id AND l.interface_id = i.id
        JOIN applications a ON a.tenant_id = i.tenant_id AND a.id = i.source_application_id
        JOIN applications b ON b.tenant_id = i.tenant_id AND b.id = i.target_application_id
       WHERE i.tenant_id = $1 AND ($2::uuid[] IS NULL OR i.id = ANY($2))
         AND NOT EXISTS (SELECT 1 FROM interface_leg_contributions c WHERE c.tenant_id = i.tenant_id AND c.interface_id = i.id)
         AND NOT EXISTS (SELECT 1 FROM interface_delivery_steps s WHERE s.tenant_id = i.tenant_id AND s.interface_id = i.id)
       GROUP BY i.id
      HAVING bool_and(l.source_application_id IS NULL AND l.target_application_id IS NULL
                 AND l.from_relay_id IS NULL AND l.to_relay_id IS NULL AND l.flow_label IS NULL
                 AND l.sources_confirmed IS NULL)
         AND ((i.integration_route_type = 'direct' AND count(*) = 1
               AND bool_and((l.leg_type, l.from_role, l.to_role) = ('direct','source','target')))
           OR (i.integration_route_type = 'via_middleware'
               AND count(*) FILTER (WHERE l.leg_type = 'extract') = 1
               AND count(*) FILTER (WHERE l.leg_type = 'load') = 1
               AND count(*) FILTER (WHERE l.leg_type = 'transform') <= 1
               AND bool_and((l.leg_type, l.from_role, l.to_role) IN (
                  ('extract','source','middleware'), ('load','middleware','target'), ('transform','middleware','middleware')))))
    ), initialized AS (
      UPDATE interface_legs l
         SET source_application_id = CASE WHEN l.from_role = 'source' THEN r.source_application_id END,
             target_application_id = CASE WHEN l.to_role = 'target' THEN r.target_application_id END,
             sources_confirmed = CASE WHEN l.leg_type = 'load' THEN true END
        FROM routes r WHERE l.tenant_id = $1 AND l.interface_id = r.id AND l.leg_type <> 'transform'
      RETURNING l.id
    ), pairs AS (
      INSERT INTO interface_leg_contributions (tenant_id, interface_id, input_leg_id, output_leg_id, historical)
      SELECT $1, id, input, output, true FROM routes WHERE output IS NOT NULL RETURNING interface_id
    ), steps AS (
      INSERT INTO interface_delivery_steps (tenant_id, interface_id, output_leg_id, step_leg_id, position)
      SELECT $1, id, output, step, 0 FROM routes WHERE step IS NOT NULL RETURNING interface_id
    )
    SELECT (SELECT count(*)::int FROM routes) AS routes,
           (SELECT count(*)::int FROM initialized) AS endpoints,
           (SELECT count(*)::int FROM pairs) AS pairs,
           (SELECT count(*)::int FROM steps) AS steps,
           (SELECT count(output)::int FROM routes) AS expected_pairs,
           (SELECT count(step)::int FROM routes) AS expected_steps`, [tenantId, ids]);
  if (counts.endpoints !== counts.routes + counts.expected_pairs || counts.pairs !== counts.expected_pairs
      || counts.steps !== counts.expected_steps) {
    throw new Error('Incomplete interface route initialization');
  }
  return counts;
}
