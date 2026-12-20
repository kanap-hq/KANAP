import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs } from '../../audit/audit.service';
import type { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceSharedConfig } from '../../interfaces/interface-shared-config.entity';
import { InterfaceSharedLeg } from '../../interfaces/interface-shared-leg.entity';
import type { EffectiveBinding, EffectiveLeg } from '../../interfaces/interface-usage-read';
import { applicationConflict, applicationNameKey } from '../application-rules';

/**
 * After lockInterfaceWriteScope, hold the inputs in the sharing writers' order. Unlike an edit
 * to a shared resource this read never changes the other users, so only lock the selection.
 */
export async function lockVersionSharing(mg: EntityManager, tenantId: string, ids: string[], sourceId: string) {
  const params = [tenantId, ids];
  await mg.query(`SELECT id FROM interface_instances
    WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY id FOR SHARE`, params);
  await mg.query(`SELECT id FROM interface_shared_legs WHERE tenant_id = $1 AND id IN (
    SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
  ) ORDER BY id FOR SHARE`, params);
  await mg.query(`SELECT id FROM interface_shared_configs WHERE tenant_id = $1 AND id IN (
    SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
  ) ORDER BY id FOR SHARE`, params);
  await mg.query(`SELECT id FROM interface_bindings
    WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY id FOR SHARE`, params);

  // Recheck the wizard's selection before cloning even the application and its documents.
  // Losing a route must not turn a version into an independent duplicate.
  const selected: { id: string }[] = await mg.query(
    `SELECT i.id FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND (
       $3 IN (i.source_application_id, i.target_application_id)
       OR EXISTS (SELECT 1 FROM interface_middleware_applications m
                   WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id AND m.application_id = $3)
       OR EXISTS (SELECT 1 FROM interface_bindings b
                   LEFT JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
                   WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id
                     AND coalesce(c.integration_tool_application_id, b.integration_tool_application_id) = $3)
     )`, [tenantId, ids, sourceId],
  );
  if (selected.length !== new Set(ids.map((id) => String(id).toLowerCase())).size) {
    throw applicationConflict('retry', 'An interface is no longer on this application. Reload the page.');
  }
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
    // The configuration FK pins every usage to this definition and the very same deployments.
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
      parent: { table: 'interface_shared_legs' as const, id: row.shared_leg_id } })),
  ]);
}
