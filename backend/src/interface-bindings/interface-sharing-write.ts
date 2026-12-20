import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditParent } from '../audit/audit-parent-rules';
import { type AuditEntry, type AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';
import { treatmentFields } from '../interfaces/interface-treatment';
import type { EffectiveLeg } from '../interfaces/interface-usage-read';
import { followConnectionRiskModes } from './connection-link-effects';
import { CONFIGURATION_VALUES, LEG_PROPERTIES, type LegProperty } from './interface-sharing-rule';
import type { BindingRow } from './interface-instance-commands.service';
import type { ConfigRow, LinkRow, SharingPlan } from './interface-sharing-commands.service';

type LegValues = SharingPlan['legs'][number]['after'];
type StoredValues = Record<typeof storedFields[number], string | null>;
const retry = () => new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });

export const storedFields = [...CONFIGURATION_VALUES, ...treatmentFields] as const;
export const storedValues = (row: Record<string, unknown>) =>
  Object.fromEntries(storedFields.map((field) => [field, row[field] ?? null])) as StoredValues;

export const legProps = (row: Partial<Record<LegProperty, string | null>>) =>
  Object.fromEntries(LEG_PROPERTIES.map((field) => [field, row[field] ?? null])) as Record<LegProperty, string | null>;
/** A leg as `updateLegs` records it, with the values the screens show. */
const legSnapshot = (leg: LegValues & Pick<EffectiveLeg, 'leg_type' | 'order_index'>) => ({
  id: leg.id, leg_type: leg.leg_type, order_index: leg.order_index, shared_leg_id: leg.shared_leg_id, ...legProps(leg),
});
/** A stored column of a binding's value: only status stays local when shared. */
const storedValue = (field: string) => (field !== 'status' && (storedFields as readonly string[]).includes(field) ? `CASE WHEN x.shared_config_id IS NULL THEN x.${field} END` : `x.${field}`);

/**
 * The writes of a checked plan, in the order the keys require (none is deferred): definitions and
 * configurations created, legs attached, private links removed or moved, bindings, copied links,
 * legs made independent, configurations and definitions deleted, the risk mode of the connections. Then their history.
 */
export async function writeSharingPlan(mg: EntityManager, tenantId: string, plan: SharingPlan, configurations: Map<string, ConfigRow>, userId: string, audit: AuditSourceOptions): Promise<void> {
  const entries: AuditEntry[] = [];
  const log = (table: string, recordId: string, action: string, before: unknown, after: unknown, parent?: AuditParent) => {
    entries.push({ table, recordId, action, before, after, userId, ...audit, ...(parent ? { parent } : {}) });
  };
  const json = (rows: object[]) => JSON.stringify(rows);
  const valueColumns = storedFields.map((field) => `${field} ${field.endsWith('_id') ? 'uuid' : 'text'}`).join(', ');
  const definitionOfConfig = new Map([...configurations.values(), ...plan.configs].map((row) => [row.id, row.shared_leg_id]));
  const origin = (id?: string | null): AuditParent | undefined => id ? { table: 'interface_shared_legs', id } : undefined;
  const linkParent = (link: LinkRow, bindingInterface: (id: string) => string): AuditParent | undefined => (link.shared_config_id
    ? origin(definitionOfConfig.get(link.shared_config_id))
    : { table: 'interfaces', id: bindingInterface(link.interface_binding_id!) });
  const bindingInterface = new Map(plan.bindings.map(({ after }) => [after.id, after.interface_id as string]));
  const interfaceOf = (id: string) => bindingInterface.get(id)!;

  if (plan.definition) {
    const d = plan.definition;
    const [row] = await mg.query(
      `INSERT INTO interface_shared_legs (tenant_id, id, name, leg_type, business_application_id, middleware_application_id,
                                          trigger_type, integration_pattern, data_format, job_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [tenantId, d.id, d.name, d.leg_type, d.business_application_id, d.middleware_application_id, d.trigger_type, d.integration_pattern, d.data_format, d.job_name],
    );
    log('interface_shared_legs', row.id, 'create', null, row);
  }
  if (plan.configs.length) {
    const rows: ConfigRow[] = await mg.query(
      `INSERT INTO interface_shared_configs (tenant_id, id, shared_leg_id, leg_type, source_instance_id, target_instance_id, ${storedFields.join(', ')})
       SELECT $1, x.id, x.shared_leg_id, x.leg_type, x.source_instance_id, x.target_instance_id, ${storedFields.map((field) => `x.${field}`).join(', ')}
         FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, shared_leg_id uuid, leg_type text, source_instance_id uuid, target_instance_id uuid, ${valueColumns})
       RETURNING *`, [tenantId, json(plan.configs)],
    );
    for (const row of rows) log('interface_shared_configs', row.id, 'create', null, row, origin(row.shared_leg_id));
  }
  if (plan.definitionChange) {
    const [before, d] = plan.definitionChange;
    const [row] = await mg.query(
      `WITH changed AS (UPDATE interface_shared_legs SET name = $3, trigger_type = $4, integration_pattern = $5, data_format = $6, job_name = $7, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM changed`,
      [tenantId, d.id, d.name, d.trigger_type, d.integration_pattern, d.data_format, d.job_name],
    );
    log('interface_shared_legs', row.id, 'update', before, row);
  }
  if (plan.configChange) {
    // Its bindings follow through the cascade of their key (configuration, deployments).
    const [before, c] = plan.configChange;
    const [row] = await mg.query(
      `WITH changed AS (UPDATE interface_shared_configs SET source_instance_id = $3, target_instance_id = $4,
              ${storedFields.map((field, i) => `${field} = $${i + 5}`).join(', ')}, updated_at = now()
        WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM changed`,
      [tenantId, c.id, c.source_instance_id, c.target_instance_id, ...storedFields.map((field) => c[field])],
    );
    log('interface_shared_configs', row.id, 'update', before, row, origin(row.shared_leg_id));
  }
  const updateLegs = async (changes: SharingPlan['legs']) => {
    if (!changes.length) return;
    const rows: Array<{ id: string; interface_id: string }> = await mg.query(
      `WITH changed AS (UPDATE interface_legs l SET shared_leg_id = x.shared_leg_id, ${LEG_PROPERTIES.map((field) => `${field} = CASE WHEN x.shared_leg_id IS NULL THEN x.${field} END`).join(', ')}, updated_at = now()
         FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, shared_leg_id uuid, trigger_type text, integration_pattern text, data_format text, job_name text)
        WHERE l.tenant_id = $1 AND l.id = x.id RETURNING l.id, l.interface_id) SELECT * FROM changed ORDER BY id`,
      [tenantId, json(changes.map(({ after }) => after))],
    );
    if (rows.length !== changes.length) throw retry();
    // As `updateLegs` records them: the INT in `record_id`, its legs in the payload.
    for (const interfaceId of new Set(rows.map((row) => row.interface_id))) {
      const legs = changes.filter(({ before }) => before.interface_id === interfaceId);
      log('interface_legs', interfaceId, 'update', legs.map(({ before }) => legSnapshot(before)), legs.map(({ before, after }) => legSnapshot({ ...before, ...after })));
    }
  };
  await updateLegs(plan.legs.filter(({ after }) => after.shared_leg_id));

  // A link leaves a private binding before the binding becomes shared (its key reads the binding's privacy).
  if (plan.links.removed.length) {
    await mg.query('DELETE FROM interface_connection_links WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, plan.links.removed.map((link) => link.id)]);
    for (const link of plan.links.removed) log('interface_connection_links', link.id, 'delete', link, null, linkParent(link, interfaceOf));
  }
  if (plan.links.moved.length) {
    const rows: LinkRow[] = await mg.query(
      `WITH changed AS (UPDATE interface_connection_links l SET interface_binding_id = NULL, shared_config_id = x.shared_config_id, updated_at = now()
         FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, shared_config_id uuid)
        WHERE l.tenant_id = $1 AND l.id = x.id RETURNING l.*) SELECT * FROM changed ORDER BY id`,
      [tenantId, json(plan.links.moved.map(({ after }) => after))],
    );
    const before = new Map(plan.links.moved.map((move) => [move.before.id, move.before]));
    for (const row of rows) log('interface_connection_links', row.id, 'update', before.get(row.id), row, linkParent(row, interfaceOf));
  }
  const created = plan.bindings.filter(({ before }) => !before).map(({ after }) => after);
  const updated = plan.bindings.filter(({ before }) => before);
  const record = `source_instance_id uuid, target_instance_id uuid, shared_config_id uuid, shared_leg_id uuid, ${valueColumns}`;
  const fields = ['source_instance_id', 'target_instance_id', 'shared_config_id', 'shared_leg_id', ...storedFields];
  // The history shows the values of each binding as the screens do.
  const shown = new Map(plan.bindings.map(({ after }) => [after.id, storedValues(after)]));
  if (created.length) {
    // The technical columns are empty on the binding. Its status is local.
    const rows: BindingRow[] = await mg.query(
      `INSERT INTO interface_bindings (tenant_id, id, interface_id, interface_instance_id, environment, interface_leg_id, ${fields.join(', ')})
       SELECT $1, x.id, x.interface_id, x.interface_instance_id, x.environment, x.interface_leg_id, ${fields.map(storedValue).join(', ')}
         FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, interface_id uuid, interface_instance_id uuid, environment text, interface_leg_id uuid, ${record})
       RETURNING *`, [tenantId, json(created)],
    );
    for (const row of rows) log('interface_bindings', row.id, 'create', null, { ...row, ...shown.get(row.id) });
  }
  if (updated.length) {
    const changed = plan.configChange?.[1];
    const rows: BindingRow[] = changed
      // The bindings of a configuration changed above: dated, and on its deployments since the cascade.
      ? await mg.query(
        `WITH changed AS (UPDATE interface_bindings b SET updated_at = now()
           WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[]) AND b.shared_config_id = $3 AND b.source_instance_id = $4 AND b.target_instance_id = $5
          RETURNING b.*) SELECT * FROM changed ORDER BY id`,
        [tenantId, updated.map(({ after }) => after.id), changed.id, changed.source_instance_id, changed.target_instance_id])
      : await mg.query(
        `WITH changed AS (UPDATE interface_bindings b SET ${fields.map((field) => `${field} = ${storedValue(field)}`).join(', ')}, updated_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, ${record})
          WHERE b.tenant_id = $1 AND b.id = x.id RETURNING b.*) SELECT * FROM changed ORDER BY id`,
        [tenantId, json(updated.map(({ after }) => Object.fromEntries(['id', ...fields].map((field) => [field, after[field] ?? null]))))]);
    if (rows.length !== updated.length) throw retry();
    // Record a private source before the usage that joins it, even when its UUID sorts last.
    const byId = new Map(rows.map(row => [row.id, row]));
    for (const { before, after } of updated) {
      log('interface_bindings', after.id, 'update', before, { ...byId.get(after.id), ...shown.get(after.id) });
    }
  }
  if (plan.links.created.length) {
    // A configuration's link, or copies of its links on the binding made private: the same connections, none created.
    const rows: LinkRow[] = await mg.query(
      `INSERT INTO interface_connection_links (tenant_id, id, connection_id, interface_binding_id, shared_config_id, notes)
       SELECT $1, x.id, x.connection_id, x.interface_binding_id, x.shared_config_id, x.notes
         FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, connection_id uuid, interface_binding_id uuid, shared_config_id uuid, notes text)
       RETURNING *`, [tenantId, json(plan.links.created)],
    );
    for (const row of rows) log('interface_connection_links', row.id, 'create', null, row, linkParent(row, interfaceOf));
  }
  await updateLegs(plan.legs.filter(({ after }) => !after.shared_leg_id));

  let cascaded: LinkRow[] = [];
  if (plan.deletedConfigs.length) {
    // Their links go with them (cascade), recorded here.
    const ids = plan.deletedConfigs.map((row) => row.id);
    cascaded = await mg.query(
      'SELECT * FROM interface_connection_links WHERE tenant_id = $1 AND shared_config_id = ANY($2::uuid[]) ORDER BY id', [tenantId, ids]);
    await mg.query('DELETE FROM interface_shared_configs WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids]);
    for (const link of cascaded) log('interface_connection_links', link.id, 'delete', link, null, linkParent(link, interfaceOf));
    for (const row of plan.deletedConfigs) log('interface_shared_configs', row.id, 'delete', row, null, origin(row.shared_leg_id));
  }
  if (plan.deletedDefinition) {
    await mg.query('DELETE FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2', [tenantId, plan.deletedDefinition.id]);
    log('interface_shared_legs', plan.deletedDefinition.id, 'delete', plan.deletedDefinition, null);
  }
  // The connections locked with their links: `derived` at a first link, `manual` again without any.
  const lost = [...plan.links.removed, ...cascaded].map((link) => link.connection_id);
  for (const row of await followConnectionRiskModes(mg, tenantId, plan.links.created, lost)) log('connections', row.id, 'update', row.before, row.after);
  await writeAuditLogs(mg, entries);
}

export const emptyPlan = (): SharingPlan => ({
  definition: null, configs: [], definitionChange: null, configChange: null, legs: [], bindings: [], links: { removed: [], moved: [], created: [] }, deletedConfigs: [],
  deletedDefinition: null, keys: new Map(), blockers: [], differences: [], losses: [], gaps: [], confirm: false,
  scope: { definitions: [], configurations: [], interfaces: [], instances: [] },
});
