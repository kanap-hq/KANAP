import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** The public cell key cannot express repeated usage or upstream choices. Only detailed reads preserve local scope. */
export async function assertSingleOccurrences(mg: EntityManager, tenantId: string, ids: readonly string[], readScope = false) {
  if (!ids.length) return;
  const [unsupported] = await mg.query(`
    SELECT 1 FROM interface_bindings
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) AND interface_instance_id IS NOT NULL
     GROUP BY interface_instance_id, interface_leg_id HAVING count(*) > 1
    UNION ALL SELECT 1 FROM interface_binding_sources
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
    UNION ALL SELECT 1 FROM interface_instance_exclusions
     WHERE NOT $3::boolean AND tenant_id = $1 AND interface_id = ANY($2::uuid[])
    LIMIT 1`, [tenantId, ids, readScope]);
  if (unsupported) throw new ConflictException({ code: 'edit_conflict', message: 'This operation cannot preserve the interface usages.' });
}

/** Legacy replacement and copy know one leg per role, and no explicit local choices. */
export async function assertSimpleRoutes(mg: EntityManager, tenantId: string, ids: readonly string[]) {
  await assertLegacyStructure(mg, tenantId, ids);
  await assertLegacyTreatments(mg, tenantId, ids);
}

export async function assertLegacyStructure(mg: EntityManager, tenantId: string, ids: readonly string[], allowBare = false) {
  if (!ids.length) return;
  await assertSingleOccurrences(mg, tenantId, ids);
  // Read each table once. Joining every leg to its header can scan the whole tenant per leg
  // immediately after a large load, before statistics are refreshed.
  type Header = { id: string; source_application_id: string; target_application_id: string; integration_route_type: string };
  const headers = new Map((await mg.query<Header[]>(`
    SELECT id, source_application_id, target_application_id, integration_route_type
    FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, ids])).map(row => [row.id, row]));
  const legs = await mg.query<Array<{
    interface_id: string; leg_type: string; source_application_id: string | null; target_application_id: string | null;
    local: boolean;
  }>>(`SELECT interface_id, leg_type, source_application_id, target_application_id,
      (flow_label IS NOT NULL OR from_relay_id IS NOT NULL OR to_relay_id IS NOT NULL) AS local
    FROM interface_legs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`, [tenantId, ids]);
  const described = new Set(legs.filter(l => l.source_application_id || l.target_application_id).map(l => l.interface_id));
  const seen = new Set<string>();
  const complex = legs.some(l => {
    const i = headers.get(l.interface_id);
    if (!i || l.local) return true;
    if (allowBare && !described.has(i.id)) return false;
    const key = i.id + ':' + l.leg_type;
    if (seen.has(key)) return true;
    seen.add(key);
    return (l.leg_type === 'direct') !== (i.integration_route_type === 'direct')
      || (l.source_application_id != null && l.source_application_id !== i.source_application_id)
      || (l.target_application_id != null && l.target_application_id !== i.target_application_id);
  });
  const unsupported = complex || (await mg.query(`
    SELECT 1 FROM interface_legs l
     WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[]) AND l.leg_type = 'load' AND l.target_application_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM interface_leg_contributions c
         WHERE c.tenant_id = $1 AND c.interface_id = l.interface_id AND c.output_leg_id = l.id)
    UNION ALL SELECT 1 FROM interface_delivery_steps
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) GROUP BY interface_id HAVING count(*) > 1
    UNION ALL SELECT 1 FROM interface_leg_contributions
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) AND NOT historical
    LIMIT 1`, [tenantId, ids])).length;
  if (unsupported) throw new ConflictException({ code: 'edit_conflict', message: 'This operation cannot preserve the interface routes.' });
}

/** Whether a command must follow the local routes, usages and choices of these interfaces, read under their locks. */
export async function hasLocalStructure(mg: EntityManager, tenantId: string, ids: readonly string[]): Promise<boolean> {
  try {
    await assertLegacyStructure(mg, tenantId, ids, true);
    return false;
  } catch (error) {
    if (error instanceof ConflictException) return true;
    throw error;
  }
}

/** The old copy resets environment details. It cannot reproduce a different owner,
 * a named result or an executor. The file must also preserve the exact output. */
export async function assertLegacyTreatments(
  mg: EntityManager, tenantId: string, ids: readonly string[], fileConfigs?: readonly string[],
) {
  if (!ids.length && !fileConfigs?.length) return;
  const [unsupported] = await mg.query(`
    SELECT 1 FROM interface_bindings b
      JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      LEFT JOIN interface_shared_legs d ON d.tenant_id = l.tenant_id AND d.id = l.shared_leg_id
      LEFT JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
     WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[]) AND (
       b.trigger_type IS NOT NULL OR b.integration_pattern IS NOT NULL OR
       b.job_runner_instance_id IS NOT NULL OR b.job_runner_asset_id IS NOT NULL OR b.result_name IS NOT NULL
       OR (b.produced_format IS NOT NULL AND (b.produced_format IS DISTINCT FROM coalesce(d.data_format, l.data_format)
         OR (b.env_job_name IS NULL AND coalesce(d.job_name, l.job_name) IS NOT NULL)))
       OR (b.shared_config_id IS NOT NULL AND (c.shared_leg_id IS NULL OR c.shared_leg_id IS DISTINCT FROM l.shared_leg_id
         OR c.job_runner_instance_id IS NOT NULL OR c.job_runner_asset_id IS NOT NULL OR c.result_name IS NOT NULL
         OR c.produced_format IS DISTINCT FROM d.data_format)))
    UNION ALL SELECT 1 FROM interface_shared_configs c
      LEFT JOIN interface_shared_legs d ON d.tenant_id = c.tenant_id AND d.id = c.shared_leg_id
     WHERE c.tenant_id = $1 AND c.id = ANY($3::uuid[]) AND (d.id IS NULL OR c.result_name IS NOT NULL
       OR c.job_runner_instance_id IS NOT NULL OR c.job_runner_asset_id IS NOT NULL
       OR c.produced_format IS DISTINCT FROM d.data_format OR (c.env_job_name IS NULL AND d.job_name IS NOT NULL))
    LIMIT 1`, [tenantId, ids, fileConfigs ?? []]);
  if (unsupported) throw new ConflictException({ code: 'edit_conflict', message: 'This operation cannot preserve the interface treatments.' });
}
