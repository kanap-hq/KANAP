import { lockCopyOwners } from '../../interfaces/interface-copy';
import { businessEndSql, endNamesSql } from '../../interfaces/interface-business';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs } from '../../audit/audit.service';
import type { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceSharedConfig } from '../../interfaces/interface-shared-config.entity';
import { InterfaceSharedLeg } from '../../interfaces/interface-shared-leg.entity';
import type { EffectiveBinding, EffectiveLeg } from '../../interfaces/interface-usage-read';
import { applicationConflict, applicationNameKey } from '../application-rules';

export async function lockVersionSharing(mg: EntityManager, tenantId: string, ids: string[], sourceId: string, includeRunners = false) {
  await lockCopyOwners(mg, tenantId, ids);
  // Recheck the wizard's selection before cloning even the application and its documents.
  // Losing a route must not turn a version into an independent duplicate.
  const selected = await versionInterfaces(mg, tenantId, sourceId, ids, includeRunners);
  if (selected.length !== new Set(ids.map((id) => String(id).toLowerCase())).size) {
    throw applicationConflict('retry', 'An interface is no longer on this application. Reload the page.');
  }
}

export async function versionInterfaces(mg: EntityManager, tenant: string, app: string, ids?: string[], includeRunners = false) {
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
      OR ($4 AND EXISTS (SELECT 1 FROM interface_bindings b
        LEFT JOIN interface_shared_configs c ON c.tenant_id=b.tenant_id AND c.id=b.shared_config_id
        JOIN app_instances d ON d.tenant_id=b.tenant_id AND d.application_id=$2
          AND d.id=CASE WHEN b.shared_config_id IS NULL THEN b.job_runner_instance_id ELSE c.job_runner_instance_id END
        WHERE b.tenant_id=i.tenant_id AND b.interface_id=i.id))
    ) ORDER BY i.name,i.id`, [tenant, app, ids ?? null, includeRunners]);
}

// Limit the number of bind parameters even for selections with many distinct configurations.
async function insertCopies<T>(copies: T[], insert: (rows: T[]) => Promise<{ raw: T[] }>): Promise<T[]> {
  const stored: T[] = [];
  for (let i = 0; i < copies.length; i += 500) {
    const result = await insert(copies.slice(i, i + 500));
    stored.push(...result.raw);
  }
  return stored;
}

export type CopiedUsage = { original: EffectiveBinding; copy: InterfaceBinding };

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

/**
 * Called once, with only the cells whose copied flows survived the company restrictions.
 * The local legs already exist (mapping rules point to them). A private cell can inherit
 * a shared leg without sharing its configuration. Neither kind references an old resource.
 */
export async function copyVersionSharing(
  mg: EntityManager, tenantId: string, sourceId: string, targetId: string, targetName: string,
  legs: EffectiveLeg[], usages: CopiedUsage[], userId: string | null,
) {
  const byId = new Map(legs.map((leg) => [leg.id, leg]));
  const affected = usages.filter(({ original }) => {
    const leg = byId.get(original.interface_leg_id);
    return leg?.shared_leg_id && (leg.business_application_id === sourceId || leg.middleware_application_id === sourceId
      || original.source_application_id === sourceId || original.target_application_id === sourceId);
  });
  if (!affected.length) return;

  // The tenant lock of the classification catalog excludes concurrent sharing commands.
  const names: { name: string }[] = await mg.query(
    'SELECT name FROM interface_shared_legs WHERE tenant_id = $1 AND strpos(lower(name), lower($2)) > 0',
    [tenantId, `(${targetName})`],
  );
  const nameOf = reserve(names.map(({ name }) => name));

  const replace = (id: string) => id === sourceId ? targetId : id;
  const definitions = new Map<string, InterfaceSharedLeg>();
  const configurations = new Map<string, InterfaceSharedConfig>();
  const attachments = new Map<string, string>();
  const defRepo = mg.getRepository(InterfaceSharedLeg);
  const configRepo = mg.getRepository(InterfaceSharedConfig);
  for (const { original, copy } of affected) {
    const leg = byId.get(original.interface_leg_id)!;
    // The effective reader checks both applications, their roles and the declared relay.
    // The legacy copy guard has excluded independent treatments.
    if (original.anomalies.some((code) => code !== 'unknown_environment')
      || !leg.shared_leg_id || !leg.shared_leg_name || !leg.business_application_id || !leg.middleware_application_id
      || (leg.leg_type !== 'extract' && leg.leg_type !== 'load')) {
      throw applicationConflict('INTERFACE_SHARING_CONFIGURATION_APPLICATION',
        'A deployment of this configuration is not of the application its shared leg requires.');
    }
    let definition = definitions.get(leg.shared_leg_id);
    if (!definition) {
      definition = defRepo.create({
        tenant_id: tenantId, id: randomUUID(), name: nameOf(`${leg.shared_leg_name.trim()} (${targetName})`), leg_type: leg.leg_type,
        business_application_id: replace(leg.business_application_id), middleware_application_id: replace(leg.middleware_application_id),
        trigger_type: leg.trigger_type!, integration_pattern: leg.integration_pattern!, data_format: leg.data_format!, job_name: leg.job_name,
      });
      definitions.set(leg.shared_leg_id, definition);
    }
    attachments.set(copy.interface_leg_id, definition.id);
    if (!original.shared_config_id) continue;
    const match = [original.shared_config_id, copy.source_instance_id, copy.target_instance_id].join(':');
    let configuration = configurations.get(match);
    if (!configuration) {
      configuration = configRepo.create({
        tenant_id: tenantId, id: randomUUID(), shared_leg_id: definition.id, status: 'proposed',
        source_instance_id: copy.source_instance_id, target_instance_id: copy.target_instance_id,
        integration_tool_application_id: copy.integration_tool_application_id,
      });
      configurations.set(match, configuration);
    }
    copy.shared_leg_id = definition.id;
    copy.shared_config_id = configuration.id;
    // Like a private copy, the new usage starts proposed.
    copy.integration_tool_application_id = null;
  }

  const stored = await insertCopies([...definitions.values()],
    (rows) => defRepo.createQueryBuilder().insert().values(rows).returning('*').execute());
  const configs = await insertCopies([...configurations.values()],
    (rows) => configRepo.createQueryBuilder().insert().values(rows).returning('*').execute());
  await mg.query(
    `UPDATE interface_legs l SET shared_leg_id = a.definition_id,
       trigger_type = NULL, integration_pattern = NULL, data_format = NULL, job_name = NULL
       FROM unnest($2::uuid[], $3::uuid[]) AS a(id, definition_id)
      WHERE l.tenant_id = $1 AND l.id = a.id`,
    [tenantId, [...attachments.keys()], [...attachments.values()]],
  );
  const event = { action: 'create', before: null, userId, sourceRef: targetId };
  await writeAuditLogs(mg, [
    ...stored.map((row) => ({ ...event, table: 'interface_shared_legs', recordId: row.id, after: row })),
    ...configs.map((row) => ({ ...event, table: 'interface_shared_configs', recordId: row.id, after: row,
      parent: { table: 'interface_shared_legs' as const, id: row.shared_leg_id! } })),
  ]);
}
