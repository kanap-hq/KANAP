import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** The public cell key cannot express a repeated usage or an upstream choice. */
export async function assertSingleOccurrences(mg: EntityManager, tenantId: string, ids: readonly string[]) {
  if (!ids.length) return;
  const [unsupported] = await mg.query(`
    SELECT 1 FROM interface_bindings
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) AND interface_instance_id IS NOT NULL
     GROUP BY interface_instance_id, interface_leg_id HAVING count(*) > 1
    UNION ALL SELECT 1 FROM interface_binding_sources
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
    LIMIT 1`, [tenantId, ids]);
  if (unsupported) throw new ConflictException({ code: 'edit_conflict', message: 'This operation cannot preserve the interface usages.' });
}

/** Legacy replacement and copy know one leg per role, and no explicit local choices. */
export async function assertSimpleRoutes(mg: EntityManager, tenantId: string, ids: readonly string[]) {
  await assertSingleOccurrences(mg, tenantId, ids);
  const [unsupported] = await mg.query(`
    SELECT 1 FROM interface_legs l JOIN interfaces i ON i.tenant_id = l.tenant_id AND i.id = l.interface_id
     WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])
     GROUP BY l.interface_id
    HAVING count(*) <> count(DISTINCT l.leg_type)
        OR bool_or((l.leg_type = 'direct') <> (i.integration_route_type = 'direct')
             OR l.flow_label IS NOT NULL OR l.from_relay_id IS NOT NULL OR l.to_relay_id IS NOT NULL
             OR l.source_application_id <> i.source_application_id OR l.target_application_id <> i.target_application_id
             OR l.sources_confirmed IS FALSE)
    UNION ALL SELECT 1 FROM interface_leg_contributions
     WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) AND NOT historical
    LIMIT 1`, [tenantId, ids]);
  if (unsupported) throw new ConflictException({ code: 'edit_conflict', message: 'This operation cannot preserve the interface routes.' });
}
