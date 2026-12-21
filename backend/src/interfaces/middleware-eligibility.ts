import type { EntityManager } from 'typeorm';
import { interfaceBadRequest } from './interface-companies';

/**
 * Route and definition writers hold the settings lock (tenant FOR SHARE) until commit.
 * Both writers of etl_enabled take FOR NO KEY UPDATE on that row before checking usages.
 * After either wait the queries below see the other write. Retained legacy declarations
 * stay readable and can be removed without first qualifying the application.
 */
export async function assertMiddlewareEligible(
  mg: EntityManager, tenantId: string, ids: readonly string[], retained: readonly string[] = [],
): Promise<void> {
  const held = new Set(retained);
  const added = [...new Set(ids.map((id) => id.toLowerCase()))].filter((id) => !held.has(id));
  if (!added.length) return;
  const rows: { label: string; etl_enabled: boolean }[] = await mg.query(
    `SELECT concat_ws(' · ', sequential_id, name) AS label, etl_enabled
       FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY name, id`, [tenantId, added]);
  if (rows.length !== added.length) throw interfaceBadRequest('INTERFACE_APPLICATION_NOT_FOUND', 'Application not found');
  const denied = rows.filter((row) => !row.etl_enabled);
  if (!denied.length) return;
  const applications = denied.map((row) => row.label).join(', ');
  throw interfaceBadRequest('INTERFACE_MIDDLEWARE_ETL_REQUIRED',
    `Enable Data integration / ETL for ${applications} before using it as middleware.`, { middleware: applications });
}

/** Include stand-alone definitions and historical middleware deployments without a declaration.
 * An integration tool or a business endpoint alone does not make an application middleware. */
export async function middlewareUseErrors(mg: EntityManager, tenantId: string, ids: readonly string[], showNames: boolean) {
  const errors = new Map<string, { code: string; message: string; params?: { records: string } }>();
  if (!ids.length) return errors;
  const rows: { app: string; records: string }[] = await mg.query(
    `WITH routes AS (
       SELECT application_id AS app, interface_id FROM interface_middleware_applications
        WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])
       UNION
       SELECT ends.app, l.interface_id FROM interface_legs l
         CROSS JOIN LATERAL unnest(ARRAY[l.from_relay_id, l.to_relay_id]) AS ends(app)
        WHERE l.tenant_id = $1 AND ends.app = ANY($2::uuid[])
       UNION
       SELECT d.application_id, b.interface_id FROM app_instances d
         JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND d.id IN (b.source_instance_id, b.target_instance_id)
         JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.interface_id = b.interface_id AND l.id = b.interface_leg_id
        WHERE d.tenant_id = $1 AND d.application_id = ANY($2::uuid[])
          AND ((d.id = b.source_instance_id AND l.from_role = 'middleware')
            OR (d.id = b.target_instance_id AND l.to_role = 'middleware'))
     ), uses AS (
       SELECT r.app, concat_ws(' · ', i.interface_reference, i.name) AS label FROM routes r
         JOIN interfaces i ON i.tenant_id = $1 AND i.id = r.interface_id
       UNION
       SELECT middleware_application_id, name FROM interface_shared_legs
        WHERE tenant_id = $1 AND middleware_application_id = ANY($2::uuid[])
     )
     SELECT app, string_agg(label, ', ' ORDER BY label) AS records FROM uses GROUP BY app`, [tenantId, ids]);
  for (const { app, records } of rows) {
    if (!showNames) {
      errors.set(app, { code: 'APPLICATION_ETL_IN_USE_RESTRICTED',
        message: 'Keep Data integration / ETL enabled while the application is used as middleware.' });
      continue;
    }
    errors.set(app, { code: 'APPLICATION_ETL_IN_USE', params: { records },
      message: `Keep Data integration / ETL enabled while this application serves as middleware for ${records}.` });
  }
  return errors;
}
