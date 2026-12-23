import { lockCopyOwners } from '../../interfaces/interface-copy';
import { businessEndSql, endNamesSql } from '../../interfaces/interface-business';
import type { EntityManager } from 'typeorm';
import { applicationConflict, applicationNameKey } from '../application-rules';

export async function lockVersionSharing(mg: EntityManager, tenantId: string, ids: string[], sourceId: string) {
  await lockCopyOwners(mg, tenantId, ids);
  // Recheck the wizard's selection before cloning even the application and its documents.
  // Losing a route must not turn a version into an independent duplicate.
  const selected = await versionInterfaces(mg, tenantId, sourceId, ids);
  if (selected.length !== new Set(ids.map((id) => String(id).toLowerCase())).size) {
    throw applicationConflict('retry', 'An interface is no longer on this application. Reload the page.');
  }
}

export async function versionInterfaces(mg: EntityManager, tenant: string, app: string, ids?: string[]) {
  return mg.query<Array<{ id: string; name: string; app_role: string; interface_reference: string | null; interface_id: string | null; lifecycle: string; source_app_name: string | null; target_app_name: string | null }>>(`SELECT i.id, i.name, i.interface_reference, i.interface_id, i.lifecycle,
      ${endNamesSql('source')} AS source_app_name, ${endNamesSql('target')} AS target_app_name,
      CASE WHEN r.source AND r.target THEN 'both' WHEN r.source THEN 'source'
        WHEN r.target THEN 'target' WHEN r.relay THEN 'via_middleware' ELSE 'runner' END AS app_role
    FROM interfaces i CROSS JOIN LATERAL (
      SELECT $2 = ANY((${businessEndSql('source')})::uuid[]) AS source,
        $2 = ANY((${businessEndSql('target')})::uuid[]) AS target,
        (EXISTS (SELECT 1 FROM interface_middleware_applications m
          WHERE m.tenant_id=i.tenant_id AND m.interface_id=i.id AND m.application_id=$2)
        OR EXISTS (SELECT 1 FROM interface_legs l WHERE l.tenant_id=i.tenant_id AND l.interface_id=i.id AND $2 IN (l.from_relay_id,l.to_relay_id))
        OR EXISTS (SELECT 1 FROM interface_bindings b
          LEFT JOIN interface_shared_configs c ON c.tenant_id=b.tenant_id AND c.id=b.shared_config_id
          WHERE b.tenant_id=i.tenant_id AND b.interface_id=i.id AND
            CASE WHEN b.shared_config_id IS NULL THEN b.integration_tool_application_id ELSE c.integration_tool_application_id END=$2)) AS relay
    ) r WHERE i.tenant_id=$1 AND ($3::uuid[] IS NULL OR i.id=ANY($3)) AND (r.source OR r.target OR r.relay
      OR EXISTS (SELECT 1 FROM interface_bindings b
        LEFT JOIN interface_shared_configs c ON c.tenant_id=b.tenant_id AND c.id=b.shared_config_id
        JOIN app_instances d ON d.tenant_id=b.tenant_id AND d.application_id=$2
          AND d.id=CASE WHEN b.shared_config_id IS NULL THEN b.job_runner_instance_id ELSE c.job_runner_instance_id END
        WHERE b.tenant_id=i.tenant_id AND b.interface_id=i.id)
    ) ORDER BY i.name,i.id`, [tenant, app, ids ?? null]);
}

/** Reserve the names used as natural keys on import, including earlier copies of this selection. */
function reserve(values: string[]) {
  const taken = new Set(values.map(applicationNameKey));
  return (base: string) => {
    let name = base;
    for (let i = 2; taken.has(applicationNameKey(name)); i++) name = `${base} (${i})`;
    taken.add(applicationNameKey(name));
    return name;
  };
}

export async function versionNames(mg: EntityManager, tenantId: string, targetName: string) {
  const used: { name: string; interface_id: string | null }[] = await mg.query(
    `SELECT name, interface_id FROM interfaces WHERE tenant_id = $1 AND (
       strpos(lower(name), lower($2)) > 0 OR strpos(lower(interface_id), lower($2)) > 0 OR
       strpos(lower(name), lower($3)) > 0 OR strpos(lower(interface_id), lower($3)) > 0
     )`, [tenantId, '(new version)', `(via ${targetName})`],
  );
  return {
    name: reserve(used.map((row) => row.name)),
    code: reserve(used.flatMap((row) => row.interface_id ? [row.interface_id] : [])),
  };
}
