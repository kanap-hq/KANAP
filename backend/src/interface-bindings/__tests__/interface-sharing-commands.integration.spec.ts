// @database-spec
import 'dotenv/config';
import { readTreatmentChoices } from '../leg-deployment-choices';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { readConnectionLinkUsages } from '../../interface-connection-links/connection-link-usages';
import { seedConnection, seedConnectionLink, seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { readMiddlewareLegInventory } from '../../interfaces/interface-application-read';
import { readEffectiveBindings } from '../../interfaces/interface-usage-read';
import { assertLegacyTreatments } from '../../interfaces/interface-legacy-route';
import { duplicateAfter, readDuplicateState } from '../interface-duplicates';
import { seedMixedEnvironments } from '../../interfaces/__tests__/interface-usage-reference';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../interface-sharing-commands.service';

const COUNTS: Record<string, string> = {
  definitions: 'SELECT count(*) FROM interface_shared_legs WHERE tenant_id = $1',
  configurations: 'SELECT count(*) FROM interface_shared_configs WHERE tenant_id = $1',
  shared_legs: 'SELECT count(*) FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id IS NOT NULL',
  instances: 'SELECT count(*) FROM interface_instances WHERE tenant_id = $1',
  bindings: 'SELECT count(*) FROM interface_bindings WHERE tenant_id = $1',
  shared_bindings: 'SELECT count(*) FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id IS NOT NULL',
  links: 'SELECT count(*) FROM interface_connection_links WHERE tenant_id = $1',
  connections: 'SELECT count(*) FROM connections WHERE tenant_id = $1',
  history: 'SELECT count(*) FROM audit_log WHERE tenant_id = $1',
};
async function counts(runner: QueryRunner, tenantId: string): Promise<Record<string, number>> {
  const [row] = await runner.query(`SELECT ${Object.entries(COUNTS).map(([key, sql]) => `(${sql})::int AS ${key}`).join(', ')}`, [tenantId]);
  return row;
}

async function setup(runner: QueryRunner, tag: string, seeded?: string) {
  const tenantId = seeded ?? await seedTenant(runner, tag);
  const manager = runner.manager;
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), new AuditService(manager.getRepository(AuditLog)));
  const sharing = new InterfaceSharingCommandsService(settings);
  const instances = new InterfaceInstanceCommandsService(settings);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'admin', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const admin = { ...actor, permissions: { ...actor.permissions, applications: 'admin' as const } };
  type Actor = typeof actor | typeof admin;
  const opts = { manager };
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [tenantId, name, ['Hub', 'IRIS', 'Mirth'].includes(name)]);
  const deploy = (application: string, environment = 'prod') =>
    one('INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, application, environment]);
  /** An INT through its middlewares: extract, transform, load. */
  const intf = async (name: string, source: string, target: string, ...middlewares: string[]) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) VALUES ($1, $2, $2, $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`, [tenantId, name, source, target]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) SELECT $1, $2, unnest($3::uuid[])', [tenantId, id, middlewares]);
    const legs: Array<{ id: string; leg_type: string }> = await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 0), ($1, $2, 'transform', 'middleware', 'middleware', 'scheduled', 'etl_batch', 'json', 1),
              ($1, $2, 'load', 'middleware', 'target', 'scheduled', 'etl_batch', 'json', 2) RETURNING id, leg_type`, [tenantId, id]);
    const leg = (type: string) => legs.find((row) => row.leg_type === type)!.id;
    return { id, extract: leg('extract'), load: leg('load') };
  };
  /** A flow of `at` in `environment`; each binding is `[leg, source, target, values]`. */
  const flow = async (environment: string, ...bindings: Array<[string, string, string, object?]>) => {
    const legs: Array<{ interface_id: string }> = await runner.query('SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND id = $2', [tenantId, bindings[0][0]]);
    const path = await instances.apply({ operation: 'create_instance', interface_id: legs[0].interface_id, environment,
      bindings: bindings.map(([interface_leg_id, source_instance_id, target_instance_id, values]) => ({ interface_leg_id, source_instance_id, target_instance_id, status: 'active', ...values })) },
    actor, { ...opts, fingerprint: undefined });
    return { id: path!.id, bindings: path!.usages.map((usage) => usage.id) };
  };
  const preview = (command: object, who: Actor = actor) => sharing.preview(command, who, opts);
  const apply = (command: object, fingerprint?: string, sourceRef?: string, who: Actor = actor) =>
    sharing.apply(command, who, { ...opts, fingerprint, audit: sourceRef ? { sourceRef } : undefined });
  const confirmed = async (command: object, sourceRef?: string, who: Actor = actor) => apply(command, (await preview(command, who)).fingerprint, sourceRef, who);
  const binding = async (id: string) => (await runner.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [tenantId, id]))[0];
  const created = (result: { creates: Array<{ table: string; id: string }> }, table: string) => result.creates.find((item) => item.table === table)!.id;
  return { tenantId, manager, sharing, instances, actor, admin, opts, one, app, deploy, intf, flow, preview, apply, confirmed, binding, created };
}

/** The command is refused with `code` and writes nothing; returns the error body. */
async function refused(runner: QueryRunner, tenantId: string, run: () => Promise<unknown>, code: string): Promise<any> {
  const before = await counts(runner, tenantId);
  let body: any;
  await assert.rejects(run, (error: any) => {
    body = error.getResponse();
    assert.equal(body.code, code, JSON.stringify(body));
    return true;
  });
  assert.deepEqual(await counts(runner, tenantId), before, `${code} wrote nothing`);
  return body;
}

/** Usages and distinct configurations (a private binding is its own configuration). */
async function shape(runner: QueryRunner, tenantId: string) {
  const [row] = await runner.query(
    `SELECT count(DISTINCT interface_id)::int AS interfaces, count(DISTINCT interface_instance_id)::int AS instances, count(*)::int AS usages,
            count(DISTINCT COALESCE(shared_config_id, id))::int AS configurations FROM interface_bindings WHERE tenant_id = $1`, [tenantId]);
  return row;
}

/** T15: a Y in both directions by promotion then attachment; no implicit attachment; a preview leaves nothing. History of the promotion. */
async function yBothWays() {
  for (const side of ['extract', 'load'] as const) {
    await inRolledBackTransaction(async (runner) => {
      const s = await setup(runner, `y-${side}`);
      const records = await s.app('Records'), other = await s.app('Records B'), lab = await s.app('Laboratory'), pharmacy = await s.app('Pharmacy'), hub = await s.app('Hub');
      const [aSource, aTarget, bSource, bTarget] = side === 'extract' ? [records, lab, records, pharmacy] : [records, pharmacy, other, pharmacy];
      const a = await s.intf('Movements', aSource, aTarget, hub), b = await s.intf('Orders', bSource, bTarget, hub);
      const relay = await s.deploy(hub), dep = new Map<string, string>();
      for (const id of new Set([aSource, aTarget, bSource, bTarget])) dep.set(id, await s.deploy(id));
      const north = await s.flow('prod', [a.extract, dep.get(aSource)!, relay], [a.load, relay, dep.get(aTarget)!]);
      const south = await s.flow('prod', [b.extract, dep.get(bSource)!, relay], [b.load, relay, dep.get(bTarget)!]);
      const [aCell, bCell] = side === 'extract' ? [north.bindings[0], south.bindings[0]] : [north.bindings[1], south.bindings[1]];
      const connection = await seedConnection(runner, s.tenantId, 'Primary');
      const link = await seedConnectionLink(runner, s.tenantId, connection, { interface_binding_id: aCell });

      const promote = { operation: 'promote_leg', interface_leg_id: a[side], binding_ids: [aCell] };
      const before = await counts(runner, s.tenantId);
      const seen = await s.preview(promote);
      assert.deepEqual(await counts(runner, s.tenantId), before, 'a preview writes nothing');
      assert.deepEqual(seen.creates, [{ table: 'interface_shared_legs', id: 'new' }, { table: 'interface_shared_configs', id: `new:${aCell}` }]);
      assert.deepEqual(seen.updates, [{ table: 'interface_legs', id: a[side] }, { table: 'interface_bindings', id: aCell }, { table: 'interface_connection_links', id: link }]);
      assert.equal(seen.requires_confirmation, false);
      const sourceRef = randomUUID();
      const done = await s.apply(promote, undefined, sourceRef);
      const definition = s.created(done, 'interface_shared_legs'), config = s.created(done, 'interface_shared_configs');
      const [stored] = await runner.query('SELECT name, leg_type, data_format FROM interface_shared_legs WHERE id = $1', [definition]);
      assert.deepEqual(stored, { name: side === 'extract' ? 'Records → Hub · Movements' : 'Hub → Pharmacy · Movements', leg_type: side, data_format: 'json' });
      const [moved] = await runner.query('SELECT interface_binding_id, shared_config_id, connection_id FROM interface_connection_links WHERE id = $1', [link]);
      assert.deepEqual(moved, { interface_binding_id: null, shared_config_id: config, connection_id: connection }, 'the link changes owner');
      const history = await runner.query(
        `SELECT table_name, action, record_id, parent_table, parent_id FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 ORDER BY table_name`, [s.tenantId, sourceRef]);
      assert.deepEqual(history, [
        { table_name: 'interface_bindings', action: 'update', record_id: aCell, parent_table: 'interfaces', parent_id: a.id },
        { table_name: 'interface_connection_links', action: 'update', record_id: link, parent_table: 'interface_shared_legs', parent_id: definition },
        { table_name: 'interface_legs', action: 'update', record_id: a.id, parent_table: null, parent_id: null },
        { table_name: 'interface_shared_configs', action: 'create', record_id: config, parent_table: 'interface_shared_legs', parent_id: definition },
        { table_name: 'interface_shared_legs', action: 'create', record_id: definition, parent_table: null, parent_id: null },
      ]);
      // The history carries the values the screens show: a promotion changes none.
      const payloads = await runner.query(`SELECT table_name, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2
        AND table_name IN ('interface_legs', 'interface_bindings') ORDER BY table_name`, [s.tenantId, sourceRef]);
      assert.deepEqual([payloads[0].before_json.status, payloads[0].after_json.status, payloads[0].after_json.shared_config_id], ['active', 'active', config]);
      assert.deepEqual([payloads[1].before_json[0].data_format, payloads[1].after_json[0].data_format, payloads[1].after_json[0].shared_leg_id], ['json', 'json', definition]);
      const [bLeg] = await runner.query('SELECT shared_leg_id FROM interface_legs WHERE id = $1', [b[side]]);
      assert.equal(bLeg.shared_leg_id, null, 'no implicit attachment');

      const attachLeg = { operation: 'attach_leg', interface_leg_id: b[side], shared_leg_id: definition };
      const kept = await counts(runner, s.tenantId);
      const offer = await s.preview(attachLeg);
      assert.deepEqual(await counts(runner, s.tenantId), kept, 'a cancelled attachment leaves nothing');
      assert.deepEqual([offer.scope.interface_count, offer.scope.interface_instance_count, offer.differences], [2, 2, []]);
      assert.equal(offer.requires_confirmation, true, 'every flow of the INT is touched');
      await refused(runner, s.tenantId, () => s.apply(attachLeg), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
      await s.apply(attachLeg, offer.fingerprint);
      const attach = { operation: 'attach_binding', interface_binding_id: bCell, shared_config_id: config };
      assert.equal((await s.preview(attach)).requires_confirmation, false, 'same values, same deployments');
      const attachRef = randomUUID();
      await s.apply(attach, undefined, attachRef);
      const [entry] = await runner.query('SELECT before_json, after_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2', [s.tenantId, attachRef]);
      const values = (row: Record<string, unknown>) => ['status', 'source_endpoint', 'env_notes'].map((field) => row[field]);
      assert.deepEqual(values(entry.after_json), values(entry.before_json), 'an attachment without difference shows no value change');
      assert.deepEqual(await shape(runner, s.tenantId), { interfaces: 2, instances: 2, usages: 4, configurations: 3 });
      assert.equal((await counts(runner, s.tenantId)).connections, 1, 'no connection created');
    });
  }
}

/** T16: promotion at constant status; a cell of another status is signalled and confirmed; the flows keep their own lifecycle. */
async function statusOnAttachment() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'status');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub);
    {
      const north = await s.flow('prod', [a.extract, source, relay, { status: 'active' }]);
      const south = await s.flow('prod', [a.extract, source, relay, { status: 'proposed', source_endpoint: 'sftp://south' }], [a.load, relay, await s.deploy(lab)]);
      await runner.query(`UPDATE interface_instances SET lifecycle = 'proposed' WHERE id = $1`, [south.id]);
      const done = await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [north.bindings[0]] });
      const config = s.created(done, 'interface_shared_configs');
      const [row] = await runner.query('SELECT status FROM interface_shared_configs WHERE id = $1', [config]);
      assert.equal(row.status, 'active', 'the configuration keeps the status of the promoted binding');
      const attach = { operation: 'attach_binding', interface_binding_id: south.bindings[0], shared_config_id: config };
      const seen = await s.preview(attach);
      assert.deepEqual(seen.differences.map((d) => [d.field, d.before, d.after]), [['source_endpoint', 'sftp://south', null], ['status', 'proposed', 'active']]);
      assert.deepEqual(seen.losses, [{ interface_binding_id: south.bindings[0], fields: ['source_endpoint'], connection_ids: [], connection_count: 0 }]);
      assert.equal(seen.requires_confirmation, true);
      await refused(runner, s.tenantId, () => s.apply(attach), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
      assert.equal((await s.binding(south.bindings[0])).source_endpoint, 'sftp://south', 'nothing lost without the confirmation');
      await s.apply(attach, seen.fingerprint);
      const after = await s.binding(south.bindings[0]);
      assert.deepEqual([after.shared_config_id, after.status, after.source_endpoint], [config, 'active', null]);
      const lifecycles = await runner.query('SELECT id, lifecycle FROM interface_instances WHERE id = ANY($1::uuid[]) ORDER BY lifecycle', [[north.id, south.id]]);
      assert.deepEqual(lifecycles, [{ id: north.id, lifecycle: 'active' }, { id: south.id, lifecycle: 'proposed' }]);
    }
  });
}

/** T16: a first shared binding through the flow commands: the configuration alone, its deployments, checked as an attachment, with its initial status. */
async function firstSharedBinding() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'first');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub), b = await s.intf('Orders', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub);
    const north = await s.flow('prod', [a.extract, source, relay]);
    const config = s.created(await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [north.bindings[0]] }), 'interface_shared_configs');
    const create = (interface_id: string, binding: object) => ({ operation: 'create_instance', interface_id, environment: 'qa', bindings: [binding] });
    const run = (command: object, fingerprint?: string) => s.instances.apply(command, s.actor, { ...s.opts, fingerprint });
    const shared = { interface_leg_id: a.extract, shared_config_id: config };
    for (const [extra, field] of [[{ status: 'active' }, 'bindings.0.status'], [{ source_instance_id: source }, 'bindings.0.source_instance_id']] as const) {
      const body = await refused(runner, s.tenantId, () => run(create(a.id, { ...shared, ...extra })), 'INTERFACE_COMMAND_INVALID');
      assert.deepEqual(body.params, { field });
    }
    await refused(runner, s.tenantId, () => run(create(a.id, { interface_leg_id: a.extract })), 'INTERFACE_COMMAND_INVALID');
    await refused(runner, s.tenantId, () => run(create(a.id, { ...shared, shared_config_id: randomUUID() })), 'INTERFACE_SHARED_CONFIG_NOT_FOUND');
    await refused(runner, s.tenantId, () => run(create(b.id, { ...shared, interface_leg_id: b.extract })), 'INTERFACE_SHARING_LEG_PRIVATE');
    const seen = await s.instances.preview(create(a.id, shared), s.actor, s.opts);
    assert.equal(seen.requires_confirmation, true, 'a QA flow on production deployments');
    await refused(runner, s.tenantId, () => run(create(a.id, shared)), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    const path = await run(create(a.id, shared), seen.fingerprint);
    const code = 'INTERFACE_INSTANCE_DUPLICATE_PATH';
    await refused(runner, s.tenantId, () => run({ ...create(a.id, shared), environment: 'prod' }), code);
    const parallel = await s.flow('prod', [a.extract, source, relay, { env_job_name: 'Parallel' }]);
    for (const command of [
      { operation: 'attach_binding', interface_binding_id: parallel.bindings[0], shared_config_id: config },
      { operation: 'update_shared_config', shared_config_id: config, env_job_name: 'Parallel' },
    ]) {
      const { blockers } = await s.preview(command);
      assert.deepEqual(blockers.map((b) => b.code), [code]);
      assert.deepEqual(new Set(Object.values(blockers[0].params)), new Set([north.id, parallel.id]), 'both instances are given');
      await refused(runner, s.tenantId, () => s.confirmed(command), code);
    }
    const cell = await s.binding(path!.usages[0].id);
    assert.deepEqual([cell.shared_config_id, cell.status, cell.source_instance_id, cell.target_instance_id], [config, 'active', source, relay]);
    await s.confirmed({ operation: 'update_shared_leg', shared_leg_id: cell.shared_leg_id, job_name: 'Later', data_format: 'csv' });
    const output = await runner.query('SELECT produced_format, env_job_name FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2',
      [s.tenantId, config]);
    assert.deepEqual(output, [{ produced_format: 'json', env_job_name: null }]);
    await refused(runner, s.tenantId, () => run(create(a.id, shared)), 'INTERFACE_SHARING_FORMAT');
    await assert.rejects(assertLegacyTreatments(s.manager, s.tenantId, [a.id], [config]), { status: 409 });
    assert.equal(path!.usages[0].status, 'active', 'the status is the configuration\'s');
  });
}

/** T06 and T04: mixed middlewares refused before attachment; a private cell under a definition follows its format and keeps its address; detach a cell, then the leg. */
async function portees() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'scopes');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), iris = await s.app('IRIS'), mirth = await s.app('Mirth');
    const mixed = await s.intf('Mixed', records, lab, iris, mirth);
    await s.flow('prod', [mixed.extract, await s.deploy(records), await s.deploy(iris)]);
    const qa = await s.flow('qa', [mixed.extract, await s.deploy(records, 'qa'), await s.deploy(mirth, 'qa')]);
    const made = await s.apply({ operation: 'create_shared_leg', name: 'Records to IRIS', leg_type: 'extract', business_application_id: records,
      middleware_application_id: iris, trigger_type: 'Scheduled', integration_pattern: 'etl_batch', data_format: 'csv' });
    const definition = s.created(made, 'interface_shared_legs');
    const [stored] = await runner.query('SELECT trigger_type, job_name FROM interface_shared_legs WHERE id = $1', [definition]);
    assert.deepEqual(stored, { trigger_type: 'scheduled', job_name: null }, 'a catalog value resolves to its code');
    const mixing = { operation: 'attach_leg', interface_leg_id: mixed.extract, shared_leg_id: definition };
    const mix = await s.preview(mixing);
    assert.deepEqual(mix.blockers.map((b) => [b.code, b.params]), [['INTERFACE_SHARING_CELL_MIDDLEWARE', { binding: qa.bindings[0], side: 'target' }]]);
    await refused(runner, s.tenantId, () => s.apply(mixing, mix.fingerprint), 'INTERFACE_SHARING_CELL_MIDDLEWARE');

    const own = await s.intf('Own', records, lab, iris);
    const source = await s.deploy(records), relay = await s.deploy(iris);
    const local = await s.flow('prod', [own.extract, source, relay, { source_endpoint: 'sftp://north', env_notes: 'Local' }]);
    const attach = { operation: 'attach_leg', interface_leg_id: own.extract, shared_leg_id: definition };
    const seen = await s.preview(attach);
    assert.deepEqual(seen.differences.map((d) => [d.field, d.before, d.after]), [['data_format', 'json', 'csv']]);
    await s.apply(attach, seen.fingerprint);
    const cell = await s.binding(local.bindings[0]);
    assert.deepEqual([cell.shared_config_id, cell.source_endpoint], [null, 'sftp://north'], 'T04: a private address stays private');
    const [effective] = await runner.query(`SELECT sl.data_format FROM interface_legs l JOIN interface_shared_legs sl ON sl.id = l.shared_leg_id WHERE l.id = $1`, [own.extract]);
    assert.equal(effective.data_format, 'csv', 'the private cell follows the format of the definition');
    await s.instances.apply({ operation: 'update_binding', interface_binding_id: local.bindings[0], source_endpoint: 'sftp://north-2' }, s.actor, s.opts);
    assert.equal((await s.binding(local.bindings[0])).source_endpoint, 'sftp://north-2', 'T04: the local address changes alone');

    const config = s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: source, target_instance_id: relay,
      source_endpoint: 'sftp://shared', status: 'active' }), 'interface_shared_configs');
    await s.confirmed({ operation: 'attach_binding', interface_binding_id: local.bindings[0], shared_config_id: config });
    assert.equal((await s.preview({ operation: 'detach_binding', interface_binding_id: local.bindings[0] })).requires_confirmation, false);
    await s.apply({ operation: 'detach_binding', interface_binding_id: local.bindings[0] });
    const independent = await s.binding(local.bindings[0]);
    assert.deepEqual([independent.shared_config_id, independent.shared_leg_id, independent.source_endpoint, independent.status], [null, null, 'sftp://shared', 'active']);
    const [leg] = await runner.query('SELECT shared_leg_id FROM interface_legs WHERE id = $1', [own.extract]);
    assert.equal(leg.shared_leg_id, definition, 'the definition stays used by the leg');
    await s.apply({ operation: 'detach_leg', interface_leg_id: own.extract });
    const [privateLeg] = await runner.query('SELECT shared_leg_id, trigger_type, integration_pattern, data_format FROM interface_legs WHERE id = $1', [own.extract]);
    assert.deepEqual(privateLeg, { shared_leg_id: null, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'csv' });
    assert.equal((await s.binding(local.bindings[0])).source_endpoint, 'sftp://shared', 'the local values stay stable');
    assert.equal((await counts(runner, s.tenantId)).definitions, 1, 'a shared resource survives its last use');
  });
}

/** T19: detach the QA use of the shared extraction of § 2.4; Prod keeps it and its links; the copies reach the same connections. */
async function mixedEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seedMixedEnvironments(runner);
    const s = await setup(runner, 'mixed', seeded.tenantId);
    const before = await counts(runner, s.tenantId);
    const command = { operation: 'detach_binding', interface_binding_id: seeded.labQa.extract };
    const seen = await s.preview(command);
    assert.deepEqual([seen.scope.interface_count, seen.scope.interface_instance_count, seen.scope.environments], [1, 2, ['prod', 'qa']]);
    assert.deepEqual(seen.creates.map((item) => item.id).sort(), seeded.links.map(({ link }) => `new:${link}:${seeded.labQa.extract}`).sort());
    await s.apply(command);
    const qa = await s.binding(seeded.labQa.extract), prod = await s.binding(seeded.labProd.extract);
    assert.deepEqual([qa.shared_config_id, qa.status, prod.shared_config_id], [null, 'active', seeded.common]);
    const links = await runner.query(
      `SELECT interface_binding_id, shared_config_id, connection_id FROM interface_connection_links WHERE tenant_id = $1 ORDER BY shared_config_id NULLS LAST, connection_id`, [s.tenantId]);
    const connections = seeded.links.map(({ connection }) => connection).sort();
    assert.deepEqual(links, [...connections.map((connection_id) => ({ interface_binding_id: null, shared_config_id: seeded.common, connection_id })),
      ...connections.map((connection_id) => ({ interface_binding_id: seeded.labQa.extract, shared_config_id: null, connection_id }))]);
    const after = await counts(runner, s.tenantId);
    assert.deepEqual([after.connections, after.links, after.configurations], [before.connections, before.links + 2, before.configurations]);
  });
}

/** Deletions (administrator): a configuration in use and a definition referenced are refused; unused configurations are detailed and deleted; a reference or a link since the preview: 409. */
async function deletions() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'deletions');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub);
    const north = await s.flow('prod', [a.extract, source, relay]);
    const promoted = await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [north.bindings[0]] });
    const definition = s.created(promoted, 'interface_shared_legs'), used = s.created(promoted, 'interface_shared_configs');
    const inUse = await refused(runner, s.tenantId, () => s.confirmed({ operation: 'delete_shared_config', shared_config_id: used }, undefined, s.admin), 'INTERFACE_SHARED_CONFIG_IN_USE');
    assert.deepEqual(inUse.params, { interfaces: 1, interface_instances: 1 });
    await refused(runner, s.tenantId, () => s.confirmed({ operation: 'delete_shared_leg', shared_leg_id: definition }, undefined, s.admin), 'INTERFACE_SHARED_LEG_IN_USE');

    const spare = (await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: source, target_instance_id: relay })).creates[0].id;
    const drop = { operation: 'delete_shared_config', shared_config_id: spare };
    const seen = await s.preview(drop, s.admin);
    assert.equal(seen.requires_confirmation, true, 'a deletion is always confirmed');
    await refused(runner, s.tenantId, () => s.apply(drop, undefined, undefined, s.admin), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    {
      const south = await s.flow('prod', [a.extract, source, relay], [a.load, relay, await s.deploy(lab)]);
      await s.confirmed({ operation: 'attach_binding', interface_binding_id: south.bindings[0], shared_config_id: spare });
      await refused(runner, s.tenantId, () => s.apply(drop, seen.fingerprint, undefined, s.admin), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    }

    const other = s.created(await s.apply({ operation: 'create_shared_leg', name: 'Unused', leg_type: 'load', business_application_id: lab,
      middleware_application_id: hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs');
    const target = await s.deploy(lab);
    const configs = [];
    for (let i = 0; i < 2; i++) {
      configs.push((await s.apply({ operation: 'create_shared_config', shared_leg_id: other, source_instance_id: relay, target_instance_id: target })).creates[0].id);
    }
    // A link added to a configuration between the preview of its deletion and the confirmation.
    const dropFirst = { operation: 'delete_shared_config', shared_config_id: configs[0] };
    const early = await s.preview(dropFirst, s.admin);
    const connection = await seedConnection(runner, s.tenantId, 'Backup');
    const link = await seedConnectionLink(runner, s.tenantId, connection, { shared_config_id: configs[0] });
    await refused(runner, s.tenantId, () => s.apply(dropFirst, early.fingerprint, undefined, s.admin), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    const command = { operation: 'delete_shared_leg', shared_leg_id: other };
    const detail = await s.preview(command, s.admin);
    assert.deepEqual(new Set(detail.removes.map((item) => `${item.table}:${item.id}`)), new Set([
      ...configs.map((id) => `interface_shared_configs:${id}`), `interface_connection_links:${link}`, `interface_shared_legs:${other}`]));
    const sourceRef = randomUUID();
    await s.apply(command, detail.fingerprint, sourceRef, s.admin);
    const history = await runner.query(`SELECT table_name, action, parent_table, parent_id FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 ORDER BY table_name`, [s.tenantId, sourceRef]);
    const entry = { action: 'delete', parent_table: 'interface_shared_legs', parent_id: other };
    // The connection lost its last link with the configuration: manual again.
    assert.deepEqual(history, [{ table_name: 'connections', action: 'update', parent_table: null, parent_id: null },
      { table_name: 'interface_connection_links', ...entry }, { table_name: 'interface_shared_configs', ...entry },
      { table_name: 'interface_shared_configs', ...entry }, { table_name: 'interface_shared_legs', action: 'delete', parent_table: null, parent_id: null }]);
    const [gone] = await runner.query('SELECT (SELECT count(*) FROM interface_shared_legs WHERE id = $1)::int AS d, (SELECT count(*) FROM connections WHERE id = $2)::int AS c', [other, connection]);
    assert.deepEqual(gone, { d: 0, c: 1 }, 'the connection stays');
  });
}

/** A replacement that loses a value and a link: 409 without a fingerprint, kept; confirmed, replaced and recorded. Connections masked without Infrastructure. */
async function replacementWithLoss() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'loss');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub);
    const north = await s.flow('prod', [a.extract, source, relay, { source_endpoint: 'sftp://local' }]);
    const definition = s.created(await s.confirmed({ operation: 'promote_leg', interface_leg_id: a.extract }), 'interface_shared_legs');
    const config = s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: source, target_instance_id: relay,
      source_endpoint: 'sftp://shared', status: 'active' }), 'interface_shared_configs');
    const local = await seedConnection(runner, s.tenantId, 'Local'), common = await seedConnection(runner, s.tenantId, 'Common');
    const link = await seedConnectionLink(runner, s.tenantId, local, { interface_binding_id: north.bindings[0] });
    await seedConnectionLink(runner, s.tenantId, common, { shared_config_id: config });
    const attach = { operation: 'attach_binding', interface_binding_id: north.bindings[0], shared_config_id: config };
    const seen = await s.preview(attach);
    assert.deepEqual(seen.losses, [{ interface_binding_id: north.bindings[0], fields: ['source_endpoint'], connection_ids: [local], connection_count: 1 }]);
    assert.deepEqual(seen.removes, [{ table: 'interface_connection_links', id: link }]);
    const viewer = await seedPerson(runner, s.tenantId, { first: 'Cy', last: 'Loss' }, { applications: 'member' });
    await refused(runner, s.tenantId, () => s.preview(attach, { ...s.actor, userId: viewer.id,
      permissions: { applications: 'member' } } as any), 'MODULE_RIGHT_REQUIRED');
    await refused(runner, s.tenantId, () => s.apply(attach), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    const kept = await s.binding(north.bindings[0]);
    assert.deepEqual([kept.source_endpoint, kept.shared_config_id], ['sftp://local', null]);
    const sourceRef = randomUUID();
    await s.apply(attach, seen.fingerprint, sourceRef);
    assert.equal((await s.binding(north.bindings[0])).shared_config_id, config);
    const history = await runner.query(`SELECT table_name, action, record_id, parent_table, parent_id FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 ORDER BY table_name`, [s.tenantId, sourceRef]);
    assert.deepEqual(history, [
      { table_name: 'connections', action: 'update', record_id: local, parent_table: null, parent_id: null },
      { table_name: 'interface_bindings', action: 'update', record_id: north.bindings[0], parent_table: 'interfaces', parent_id: a.id },
      { table_name: 'interface_connection_links', action: 'delete', record_id: link, parent_table: 'interfaces', parent_id: a.id },
    ]);
    // The binding's entry carries the values shown: its own before, the configuration's after.
    const [entry] = await runner.query(`SELECT before_json, after_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 AND table_name = 'interface_bindings'`,
      [s.tenantId, sourceRef]);
    assert.deepEqual([entry.before_json.source_endpoint, entry.before_json.status, entry.before_json.shared_config_id], ['sftp://local', 'active', null]);
    assert.deepEqual([entry.after_json.source_endpoint, entry.after_json.status, entry.after_json.shared_config_id], ['sftp://shared', 'active', config]);
    const [{ risk_mode }] = await runner.query('SELECT risk_mode FROM connections WHERE id = $1', [local]);
    assert.equal(risk_mode, 'manual', 'its last link gone with the private values');
  });
}

/** Rule I3 on an attachment, with the flow's restriction; a replacement on other deployments is shown and confirmed. */
async function ruleAndDeployments() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'rule');
    const company = (name: string) => s.one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`, [s.tenantId, name]);
    const north = await company('North'), south = await company('South');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, unnest($2::uuid[]), unnest($3::uuid[])',
      [s.tenantId, [records, records, lab, lab], [north, south, north, south]]);
    const serving = async (application: string, served: string) => {
      const id = await s.deploy(application);
      await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [s.tenantId, application, id, served]);
      return id;
    };
    const recordsNorth = await serving(records, north), recordsSouth = await serving(records, south), labNorth = await serving(lab, north);
    const relay = await s.deploy(hub), otherRelay = await s.deploy(hub);
    const a = await s.intf('Movements', records, lab, hub);
    const definition = s.created(await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract }), 'interface_shared_legs');
    const config = async (source: string, target: string) => s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition,
      source_instance_id: source, target_instance_id: target, status: 'active' }), 'interface_shared_configs');
    const southConfig = await config(recordsSouth, relay), northConfig = await config(recordsNorth, relay), movedConfig = await config(recordsNorth, otherRelay);
    {
      const restricted = await s.instances.apply({ operation: 'create_instance', interface_id: a.id, environment: 'prod', company_ids: [north],
        bindings: [{ interface_leg_id: a.load, source_instance_id: relay, target_instance_id: labNorth, status: 'active' }] }, s.actor, s.opts);
      const attach = (shared_config_id: string) => ({ operation: 'attach_binding', shared_config_id, interface_instance_id: restricted!.id, interface_leg_id: a.extract });
      const seen = await s.preview(attach(southConfig));
      assert.deepEqual(seen.blockers.map((b) => [b.code, b.params.binding, b.params.side, b.params.companies]), [['INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE', 'new', 'source', 'North']]);
      await refused(runner, s.tenantId, () => s.apply(attach(southConfig), seen.fingerprint), 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE');
      await s.confirmed(attach(northConfig));

      const local = await s.flow('prod', [a.extract, recordsNorth, relay]);
      const replace = { operation: 'attach_binding', interface_binding_id: local.bindings[0], shared_config_id: movedConfig };
      const offer = await s.preview(replace);
      assert.deepEqual(offer.differences.map((d) => [d.field, d.before, d.after]), [['target_instance_id', relay, otherRelay]]);
      assert.equal(offer.requires_confirmation, true);
      await refused(runner, s.tenantId, () => s.apply(replace), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
      await s.apply(replace, offer.fingerprint);
      assert.equal((await s.binding(local.bindings[0])).target_instance_id, otherRelay);
      const same = await s.flow('prod', [a.extract, recordsNorth, relay]);
      const kept = await s.preview({ operation: 'attach_binding', interface_binding_id: same.bindings[0], shared_config_id: northConfig });
      assert.deepEqual([kept.differences, kept.requires_confirmation], [[], false], 'same deployments, same values');
    }
  });
}

/** Runs `change` once, right after the first statement that starts with `prefix`: a write between a read before the locks and the locks. */
async function meanwhile<T>(runner: QueryRunner, prefix: string, change: (query: QueryRunner['query']) => Promise<unknown>, run: () => Promise<T>): Promise<T> {
  const query = runner.query.bind(runner);
  runner.query = (async (...args: Parameters<QueryRunner['query']>) => {
    const result = await query(...args);
    if (String(args[0]).startsWith(prefix)) {
      runner.query = query;
      await change(query);
    }
    return result;
  }) as QueryRunner['query'];
  try {
    return await run();
  } finally {
    runner.query = query;
  }
}

/** A shared reference changed between the read before the locks and the locks, or a user INT gone: 409 `retry`, nothing written. */
async function staleReferences() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'stale');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub);
    const north = await s.flow('prod', [a.extract, source, relay]);
    const definition = s.created(await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract }), 'interface_shared_legs');
    const config = s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: source, target_instance_id: relay,
      status: 'active' }), 'interface_shared_configs');
    const other = s.created(await s.apply({ operation: 'create_shared_leg', name: 'Other', leg_type: 'extract', business_application_id: records,
      middleware_application_id: hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs');
    const stale = async (command: object, prefix: string, change: (query: QueryRunner['query']) => Promise<unknown>) => {
      const [before] = await runner.query('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1', [s.tenantId]);
      await assert.rejects(() => meanwhile(runner, prefix, change, () => s.apply(command, undefined, undefined, s.admin)),
        (error: any) => error.getResponse().code === 'retry');
      assert.deepEqual((await runner.query('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1', [s.tenantId]))[0], before, 'nothing written');
    };
    const detachLeg = { operation: 'detach_leg', interface_leg_id: a.extract };
    assert.deepEqual((await s.preview(detachLeg)).blockers, [], 'the normal state');
    await stale(detachLeg, 'SELECT interface_id, shared_leg_id FROM interface_legs', (query) =>
      query('UPDATE interface_legs SET shared_leg_id = $2 WHERE id = $1', [a.extract, other]));
    await runner.query('UPDATE interface_legs SET shared_leg_id = $2 WHERE id = $1', [a.extract, definition]);
    const detachBinding = { operation: 'detach_binding', interface_binding_id: north.bindings[0] };
    assert.equal((await s.preview(detachBinding)).blockers[0].code, 'INTERFACE_SHARING_BINDING_PRIVATE', 'the normal state');
    await stale(detachBinding, 'SELECT interface_id, shared_config_id FROM interface_bindings', (query) =>
      query('UPDATE interface_bindings SET shared_config_id = $2, shared_leg_id = $3, status = NULL WHERE id = $1', [north.bindings[0], config, definition]));
    // The binding now uses the configuration: its INT is gone between the read of the users and their locks.
    await stale({ operation: 'delete_shared_config', shared_config_id: config }, 'WITH c AS', (query) =>
      query('DELETE FROM interfaces WHERE tenant_id = $1 AND id = $2', [s.tenantId, a.id]));
  });
}

async function promoteBinding() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'one-cell');
    const source = await s.app('Records'), hub = await s.app('Hub'), target = await s.app('Laboratory');
    const a = await s.intf('Orders', source, target, hub);
    const from = await s.deploy(source), to = await s.deploy(hub);
    const values = { source_endpoint: 'sftp://in', target_endpoint: 'sftp://out', status: 'proposed', env_job_name: 'Night',
      env_notes: 'Encrypted', trigger_details: 'Daily', monitoring_url: 'https://monitor.example', integration_tool_application_id: hub };
    const north = await s.flow('prod', [a.extract, from, to, values]);
    const south = await s.flow('prod', [a.extract, from, to, { env_job_name: 'Day' }]);
    const id = north.bindings[0];
    const command = { operation: 'promote_binding', interface_binding_id: id };
    await refused(runner, s.tenantId, () => s.apply(command), 'INTERFACE_SHARING_LEG_PRIVATE');
    const definition = s.created(await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract }), 'interface_shared_legs');
    const prior = await s.binding(south.bindings[0]);
    const count = await shape(runner, s.tenantId);
    const connection = await seedConnection(runner, s.tenantId, 'Delivery');
    const link = await seedConnectionLink(runner, s.tenantId, connection, { interface_binding_id: id }, 'Overnight');
    const before = await counts(runner, s.tenantId);
    const preview = await s.preview(command);
    assert.deepEqual(await counts(runner, s.tenantId), before);
    assert.equal(preview.requires_confirmation, true);
    assert.deepEqual(preview.scope.interface_instances, [{ id: north.id, interface_id: a.id, environment: 'prod' }]);
    assert.deepEqual(preview.creates, [{ table: 'interface_shared_configs', id: `new:${id}` }]);
    assert.deepEqual(preview.updates, [{ table: 'interface_bindings', id }, { table: 'interface_connection_links', id: link }]);
    assert.deepEqual([preview.blockers, preview.removes, preview.losses], [[], [], []]);
    const viewer = await seedPerson(runner, s.tenantId, { first: 'Cy', last: 'Promotion' }, { applications: 'member' });
    await refused(runner, s.tenantId, () => s.sharing.preview(command, { ...s.actor, userId: viewer.id,
      permissions: { applications: 'member' } }, s.opts), 'MODULE_RIGHT_REQUIRED');
    await refused(runner, s.tenantId, () => s.apply(command), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    await runner.query("UPDATE interface_connection_links SET notes = 'After midnight' WHERE tenant_id = $1 AND id = $2", [s.tenantId, link]);
    const changed = await refused(runner, s.tenantId, () => s.apply(command, preview.fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    assert.equal((await s.binding(id)).shared_config_id, null);
    const sourceRef = randomUUID();
    const result = await s.apply(command, changed.preview.fingerprint, sourceRef);
    const config = s.created(result, 'interface_shared_configs');
    const [stored] = await runner.query('SELECT * FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', [s.tenantId, config]);
    const row = await s.binding(id);
    for (const [field, value] of Object.entries(values)) {
      assert.equal(stored[field], value, field);
      assert.equal(row[field], field === 'status' ? value : null, field);
    }
    for (const item of [stored, row]) assert.deepEqual([item.shared_leg_id, item.source_instance_id, item.target_instance_id], [definition, from, to]);
    assert.deepEqual([row.shared_config_id, row.interface_instance_id], [config, north.id]);
    assert.deepEqual(await s.binding(south.bindings[0]), prior);
    assert.deepEqual(await shape(runner, s.tenantId), count);
    assert.deepEqual(await runner.query(
      `SELECT l.id, l.interface_binding_id, l.shared_config_id, l.notes, c.risk_mode FROM interface_connection_links l
       JOIN connections c ON c.tenant_id = l.tenant_id AND c.id = l.connection_id WHERE l.tenant_id = $1 AND c.id = $2`, [s.tenantId, connection]),
    [{ id: link, interface_binding_id: null, shared_config_id: config, notes: 'After midnight', risk_mode: 'derived' }]);
    assert.deepEqual(await runner.query(
      'SELECT table_name, action, record_id, parent_id FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 ORDER BY table_name', [s.tenantId, sourceRef]), [
      { table_name: 'interface_bindings', action: 'update', record_id: id, parent_id: a.id },
      { table_name: 'interface_connection_links', action: 'update', record_id: link, parent_id: definition },
      { table_name: 'interface_shared_configs', action: 'create', record_id: config, parent_id: definition },
    ]);
    await refused(runner, s.tenantId, () => s.apply(command), 'INTERFACE_SHARING_BINDING_SHARED');
  });
}

/** Rights: a reader, a restricted Business Contributor and another session tenant are refused; no leak between tenants. */
async function rights() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'rights');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const north = await s.flow('prod', [a.extract, await s.deploy(records), await s.deploy(hub)]);
    const promote = { operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [north.bindings[0]] };
    const [transform] = await runner.query(`SELECT id FROM interface_legs WHERE interface_id = $1 AND leg_type = 'transform'`, [a.id]);
    await refused(runner, s.tenantId, () => s.apply({ operation: 'promote_leg', interface_leg_id: transform.id }), 'INTERFACE_SHARING_LEG_TYPE');
    const contributor = await seedPerson(runner, s.tenantId, { first: 'Bea', last: 'Lee' }, { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    for (const who of [{ ...s.actor, permissions: { applications: 'reader' as const } }, { ...s.actor, userId: contributor.id }, { ...s.actor, tenantId: randomUUID() }]) {
      await refused(runner, s.tenantId, () => s.sharing.apply(promote, who, s.opts), 'MODULE_RIGHT_REQUIRED');
    }
    const done = await s.apply(promote);
    const updates = [{ operation: 'update_shared_leg', shared_leg_id: s.created(done, 'interface_shared_legs'), name: 'Renamed' },
      { operation: 'update_shared_config', shared_config_id: s.created(done, 'interface_shared_configs'), env_notes: 'Night' }];
    for (const who of [{ ...s.actor, permissions: { applications: 'reader' as const } }, { ...s.actor, userId: contributor.id }, { ...s.actor, tenantId: randomUUID() }]) {
      for (const command of updates) await refused(runner, s.tenantId, () => s.sharing.preview(command, who, s.opts), 'MODULE_RIGHT_REQUIRED');
    }
    // Deleting a shared resource needs the administrator level, before any state is read (an unknown id included), preview too.
    for (const command of [{ operation: 'delete_shared_leg', shared_leg_id: s.created(done, 'interface_shared_legs') },
      { operation: 'delete_shared_config', shared_config_id: s.created(done, 'interface_shared_configs') }, { operation: 'delete_shared_leg', shared_leg_id: randomUUID() }]) {
      await refused(runner, s.tenantId, () => s.preview(command), 'MODULE_RIGHT_REQUIRED');
      await refused(runner, s.tenantId, () => s.confirmed(command), 'MODULE_RIGHT_REQUIRED');
    }
    const kept = await counts(runner, s.tenantId);
    const other = await setup(runner, 'other');
    const foreign = (command: object, code: string) => refused(runner, other.tenantId, () => other.apply(command, undefined, undefined, other.admin), code);
    await foreign(promote, 'INTERFACE_LEG_NOT_FOUND');
    await foreign({ operation: 'detach_binding', interface_binding_id: north.bindings[0] }, 'INTERFACE_BINDING_NOT_FOUND');
    await foreign({ operation: 'delete_shared_leg', shared_leg_id: s.created(done, 'interface_shared_legs') }, 'INTERFACE_SHARED_LEG_NOT_FOUND');
    await foreign({ operation: 'delete_shared_config', shared_config_id: s.created(done, 'interface_shared_configs') }, 'INTERFACE_SHARED_CONFIG_NOT_FOUND');
    await foreign(updates[0], 'INTERFACE_SHARED_LEG_NOT_FOUND');
    await foreign(updates[1], 'INTERFACE_SHARED_CONFIG_NOT_FOUND');
    await foreign({ operation: 'attach_binding', shared_config_id: s.created(done, 'interface_shared_configs'), interface_instance_id: north.id, interface_leg_id: a.load },
      'INTERFACE_INSTANCE_NOT_FOUND');
    await refused(runner, other.tenantId, () => other.preview({ operation: 'attach_binding', shared_config_id: randomUUID(), interface_binding_id: randomUUID(), interface_leg_id: a.load }),
      'INTERFACE_COMMAND_INVALID');
    await setCurrentTenant(runner, s.tenantId);
    assert.deepEqual(await counts(runner, s.tenantId), kept);
  });
}

/** The number of statements does not depend on the number of usages: promote, attach and detach a leg. */
async function constantStatements() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'statements');
    const counted: Record<string, number> = {};
    const count = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
      const query = runner.query.bind(runner);
      counted[name] = 0;
      runner.query = ((...args: Parameters<QueryRunner['query']>) => { counted[name]++; return query(...args); }) as QueryRunner['query'];
      try {
        return await run();
      } finally {
        runner.query = query;
      }
    };
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const source = await s.deploy(records), relay = await s.deploy(hub);
    /** An INT with `n` productions, each with an extraction. */
    const seeded = async (n: number) => {
      const intf = await s.intf(`Movements ${n}`, records, lab, hub);
      const ids: Array<{ id: string }> = await runner.query(
        `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) SELECT $1, $2, 'prod', 'active' FROM generate_series(1, $3) RETURNING id`,
        [s.tenantId, intf.id, n]);
      const bindings: Array<{ id: string }> = await runner.query(
        `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
         SELECT $1, $2, unnest($3::uuid[]), 'prod', $4, $5, $6, 'active' RETURNING id`, [s.tenantId, intf.id, ids.map((row) => row.id), intf.extract, source, relay]);
      return { ...intf, bindings: bindings.map((row) => row.id) };
    };
    const statements = async (n: number) => {
      const a = await seeded(n), b = await seeded(n);
      const promote = { operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: a.bindings };
      await s.preview(promote);
      const definition = s.created(await count('promote', () => s.apply(promote)), 'interface_shared_legs');
      const attach = { operation: 'attach_leg', interface_leg_id: b.extract, shared_leg_id: definition };
      const { fingerprint } = await count('attach_leg preview', () => s.preview(attach));
      await count('attach_leg', () => s.apply(attach, fingerprint));
      await count('detach_leg', () => s.apply({ operation: 'detach_leg', interface_leg_id: a.extract }));
      return { ...counted };
    };
    {
      assert.deepEqual(await statements(1), await statements(30));
    }
  });
}

/** The value of a binding the screens show: its configuration's when it is shared. */
async function shown(runner: QueryRunner, id: string, field: string): Promise<unknown> {
  const [row] = await runner.query(`SELECT CASE WHEN b.shared_config_id IS NULL THEN b.${field} ELSE c.${field} END AS value
    FROM interface_bindings b LEFT JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id WHERE b.id = $1`, [id]);
  return row.value;
}

/** T19: change for all the shared extraction reaches both flows; the QA copy made independent then changed spares Prod; same with a shared loading. */
async function modifyForAll() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seedMixedEnvironments(runner);
    const s = await setup(runner, 'modify', seeded.tenantId);
    const reach = async (command: object) => {
      const seen = await s.preview(command);
      assert.deepEqual([seen.scope.interface_count, seen.scope.interface_instance_count, seen.scope.environments, seen.requires_confirmation], [1, 2, ['prod', 'qa'], true]);
      await s.apply(command, seen.fingerprint);
      return seen;
    };
    const leg = await reach({ operation: 'update_shared_leg', shared_leg_id: seeded.extract, data_format: 'xml' });
    assert.deepEqual(leg.differences.map((d) => [d.table, d.field, d.after]), [['interface_legs', 'data_format', 'xml']]);
    const config = await reach({ operation: 'update_shared_config', shared_config_id: seeded.common, env_notes: 'Night run' });
    assert.deepEqual(config.differences.map((d) => d.id).sort(), [seeded.labProd.extract, seeded.labQa.extract].sort());
    await s.apply({ operation: 'detach_binding', interface_binding_id: seeded.labQa.extract });
    await s.instances.apply({ operation: 'update_binding', interface_binding_id: seeded.labQa.extract, env_notes: 'QA only' }, s.actor, s.opts);
    assert.deepEqual([await shown(runner, seeded.labQa.extract, 'env_notes'), await shown(runner, seeded.labProd.extract, 'env_notes')], ['QA only', 'Night run']);
  });
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'modify-load');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub), b = await s.intf('Orders', records, lab, hub);
    const relay = await s.deploy(hub), target = await s.deploy(lab);
    const north = await s.flow('prod', [a.load, relay, target]), south = await s.flow('prod', [b.load, relay, target]);
    const done = await s.apply({ operation: 'promote_leg', interface_leg_id: a.load, binding_ids: [north.bindings[0]] });
    const config = s.created(done, 'interface_shared_configs');
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: b.load, shared_leg_id: s.created(done, 'interface_shared_legs') });
    await s.confirmed({ operation: 'attach_binding', interface_binding_id: south.bindings[0], shared_config_id: config });
    const update = { operation: 'update_shared_config', shared_config_id: config, target_endpoint: 'https://lab/in' };
    const seen = await s.preview(update);
    assert.deepEqual([seen.scope.interface_count, seen.scope.interface_instance_count], [2, 2]);
    await s.apply(update, seen.fingerprint);
    await s.apply({ operation: 'detach_binding', interface_binding_id: south.bindings[0] });
    await s.instances.apply({ operation: 'update_binding', interface_binding_id: south.bindings[0], target_endpoint: 'https://lab/orders' }, s.actor, s.opts);
    assert.deepEqual([await shown(runner, south.bindings[0], 'target_endpoint'), await shown(runner, north.bindings[0], 'target_endpoint')], ['https://lab/orders', 'https://lab/in']);
  });
}

/** Change for all a definition: each property, the name alone, catalog values, forbidden fields, without usage or change, a usage since the preview, history. */
async function definitionUpdates() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'definition');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub), b = await s.intf('Orders', records, lab, hub);
    await s.flow('prod', [a.extract, await s.deploy(records), await s.deploy(hub)]);
    const definition = s.created(await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract }), 'interface_shared_legs');
    const update = (values: object) => ({ operation: 'update_shared_leg', shared_leg_id: definition, ...values });
    for (const [field, before, after] of [['trigger_type', 'scheduled', 'real_time'], ['integration_pattern', 'etl_batch', 'rest_api_sync'], ['data_format', 'json', 'xml'], ['job_name', null, 'NIGHT01']]) {
      const seen = await s.preview(update({ [field!]: after }));
      assert.deepEqual([seen.differences, seen.updates], [[{ table: 'interface_legs', id: a.extract, field, before, after }],
        [{ table: 'interface_shared_legs', id: definition }, { table: 'interface_legs', id: a.extract }]]);
    }
    const renamed = await s.preview(update({ name: 'Movements extract' }));
    assert.deepEqual([renamed.differences, renamed.requires_confirmation], [[], true], 'the name alone: no value changes, the usage confirms');
    await refused(runner, s.tenantId, () => s.apply(update({ name: 'Movements extract' })), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    await s.apply(update({ name: 'Movements extract' }), renamed.fingerprint);
    await refused(runner, s.tenantId, () => s.apply(update({ trigger_type: 'carrier pigeon' })), 'catalog_value_unknown');
    for (const field of ['leg_type', 'business_application_id']) {
      const body = await refused(runner, s.tenantId, () => s.apply(update({ [field]: field === 'leg_type' ? 'load' : lab })), 'INTERFACE_COMMAND_INVALID');
      assert.deepEqual(body.params, { field });
    }
    await refused(runner, s.tenantId, () => s.apply(update({})), 'INTERFACE_COMMAND_INVALID');
    // A value held outside the catalog stays while it does not change.
    await runner.query(`UPDATE interface_shared_legs SET trigger_type = 'legacy_pull' WHERE id = $1`, [definition]);
    const kept = await s.preview(update({ trigger_type: 'legacy_pull', data_format: 'csv' }));
    assert.deepEqual([kept.blockers, kept.differences.map((d) => d.field)], [[], ['data_format']]);
    const [unchanged] = await runner.query('SELECT updated_at FROM interface_shared_legs WHERE id = $1', [definition]);
    const idle = await s.preview(update({ data_format: 'json' }));
    assert.deepEqual([idle.updates, idle.requires_confirmation], [[], false]);
    const stored = await counts(runner, s.tenantId);
    await s.apply(update({ data_format: 'json' }));
    assert.deepEqual([await counts(runner, s.tenantId), (await runner.query('SELECT updated_at FROM interface_shared_legs WHERE id = $1', [definition]))[0]],
      [stored, unchanged], 'no change: nothing written');
    const spare = s.created(await s.apply({ operation: 'create_shared_leg', name: 'Spare', leg_type: 'extract', business_application_id: records,
      middleware_application_id: hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs');
    const free = { operation: 'update_shared_leg', shared_leg_id: spare, data_format: 'csv' };
    assert.equal((await s.preview(free)).requires_confirmation, false, 'no usage, no confirmation');
    await s.apply(free);

    // A usage added since the preview; then every INT changed under one operation.
    const change = update({ data_format: 'xml', name: 'Movements v2' });
    const early = await s.preview(change);
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: b.extract, shared_leg_id: definition });
    await refused(runner, s.tenantId, () => s.apply(change, early.fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    const sourceRef = randomUUID();
    await s.confirmed(change, sourceRef);
    const history = await runner.query(`SELECT table_name, record_id, parent_table, before_json, after_json FROM audit_log
      WHERE tenant_id = $1 AND source_ref = $2 ORDER BY table_name, record_id`, [s.tenantId, sourceRef]);
    assert.deepEqual(history.map((row: any) => [row.table_name, row.record_id, row.parent_table]),
      [...[a.id, b.id].sort().map((id) => ['interface_legs', id, null]), ['interface_shared_legs', definition, null]]);
    for (const row of history.slice(0, 2)) assert.deepEqual([row.before_json[0].data_format, row.after_json[0].data_format, row.after_json[0].shared_leg_id], ['json', 'xml', definition]);
    assert.deepEqual([history[2].before_json.name, history[2].after_json.name], ['Movements extract', 'Movements v2']);
  });
}

/** Change for all a configuration: a value seen by two INTs, the status, a replacement (T22) accepted or refused, a usage since the preview, a gap confirmed, history. */
async function configurationUpdates() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'configuration');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub), b = await s.intf('Orders', records, lab, hub), c = await s.intf('Results', records, lab, hub);
    const source = await s.deploy(records), sourceQa = await s.deploy(records, 'qa'), relay = await s.deploy(hub), otherRelay = await s.deploy(hub);
    const north = await s.flow('prod', [a.extract, source, relay]), south = await s.flow('prod', [b.extract, source, relay]);
    const done = await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [north.bindings[0]] });
    const definition = s.created(done, 'interface_shared_legs'), config = s.created(done, 'interface_shared_configs');
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: b.extract, shared_leg_id: definition });
    await s.apply({ operation: 'attach_binding', interface_binding_id: south.bindings[0], shared_config_id: config });
    const cells = [north.bindings[0], south.bindings[0]];
    const update = (values: object) => ({ operation: 'update_shared_config', shared_config_id: config, ...values });
    const links: string[] = [];
    for (const name of ['Line', 'Backup']) links.push(await seedConnectionLink(runner, s.tenantId, await seedConnection(runner, s.tenantId, name), { shared_config_id: config }));

    const notes = update({ env_notes: 'Night' });
    const seen = await s.preview(notes);
    assert.deepEqual([seen.scope.interface_count, seen.differences.map((d) => [d.id, d.field, d.before, d.after]).sort(), seen.links_to_check],
      [2, cells.map((id) => [id, 'env_notes', null, 'Night']).sort(), []], 'a value alone: no link to check');
    await refused(runner, s.tenantId, () => s.apply(notes), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    const sourceRef = randomUUID();
    await s.apply(notes, seen.fingerprint, sourceRef);
    assert.deepEqual(await Promise.all(cells.map((id) => shown(runner, id, 'env_notes'))), ['Night', 'Night'], 'seen by both INTs');
    const history = await runner.query(`SELECT table_name, record_id, parent_table, parent_id, before_json, after_json FROM audit_log
      WHERE tenant_id = $1 AND source_ref = $2 ORDER BY table_name, parent_id`, [s.tenantId, sourceRef]);
    assert.deepEqual(history.map((row: any) => [row.table_name, row.record_id, row.parent_table, row.parent_id]), [
      ...[[north.bindings[0], a.id], [south.bindings[0], b.id]].sort((x, y) => x[1].localeCompare(y[1])).map(([id, parent]) => ['interface_bindings', id, 'interfaces', parent]),
      ['interface_shared_configs', config, 'interface_shared_legs', definition]]);
    for (const row of history.slice(0, 2)) assert.deepEqual([row.before_json.env_notes, row.after_json.env_notes, row.after_json.status], [null, 'Night', 'active']);
    await s.confirmed(update({ status: 'proposed' }));
    assert.deepEqual(await runner.query('SELECT status FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [s.tenantId, cells]), [{ status: 'proposed' }, { status: 'proposed' }]);
    const idle = await s.preview(update({ status: 'proposed' }));
    assert.deepEqual([idle.updates, idle.requires_confirmation], [[], false]);
    const stored = await counts(runner, s.tenantId);
    await s.apply(update({ status: 'proposed' }));
    assert.deepEqual(await counts(runner, s.tenantId), stored, 'no change: nothing written');

    // T22: a deployment of another application is refused; one of the middleware replaces it for every usage.
    const labDeployment = await s.deploy(lab);
    const wrong = await refused(runner, s.tenantId, () => s.confirmed(update({ target_instance_id: labDeployment })), 'INTERFACE_SHARING_CONFIGURATION_APPLICATION');
    assert.deepEqual(wrong.params, { side: 'target' });
    const replace = update({ target_instance_id: otherRelay });
    const offer = await s.preview(replace);
    assert.deepEqual([offer.differences.map((d) => [d.id, d.field, d.before, d.after]).sort(), offer.requires_confirmation],
      [cells.map((id) => [id, 'target_instance_id', relay, otherRelay]).sort(), true]);
    assert.deepEqual(offer.links_to_check.map((item) => [item.table, item.id]).sort(), links.map((id) => ['interface_connection_links', id]).sort(), 'kept, to check');
    const replaceRef = randomUUID();
    await s.apply(replace, offer.fingerprint, replaceRef);
    for (const id of cells) assert.equal((await s.binding(id)).target_instance_id, otherRelay, 'the binding follows its configuration');
    assert.equal((await counts(runner, s.tenantId)).links, links.length, 'no link removed');
    const replaced = await runner.query(`SELECT table_name, record_id, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2`, [s.tenantId, replaceRef]);
    assert.deepEqual(replaced.map((row: any) => [row.table_name, row.record_id]).sort(),
      [...cells.map((id) => ['interface_bindings', id]), ['interface_shared_configs', config]].sort());
    for (const row of replaced) {
      assert.deepEqual([row.before_json.source_instance_id, row.before_json.target_instance_id, row.after_json.source_instance_id, row.after_json.target_instance_id],
        [source, relay, source, otherRelay], row.table_name);
    }

    // A usage added since the preview: 409; the new preview counts it.
    const late = update({ env_notes: 'Day' });
    const early = await s.preview(late);
    const west = await s.flow('prod', [c.extract, source, otherRelay]);
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: c.extract, shared_leg_id: definition });
    await s.confirmed({ operation: 'attach_binding', interface_binding_id: west.bindings[0], shared_config_id: config });
    await refused(runner, s.tenantId, () => s.apply(late, early.fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    const fresh = await s.preview(late);
    assert.equal(fresh.scope.interface_count, 3);
    await s.apply(late, fresh.fingerprint);

    // The path of a user instance: a transformation on the relay of INT a refuses another relay.
    const [transform] = await runner.query(`SELECT id FROM interface_legs WHERE interface_id = $1 AND leg_type = 'transform'`, [a.id]);
    await s.instances.apply({ operation: 'create_binding', interface_instance_id: north.id, interface_leg_id: transform.id, source_instance_id: otherRelay,
      target_instance_id: otherRelay, status: 'active' }, s.actor, s.opts);
    const path = await refused(runner, s.tenantId, () => s.confirmed(update({ target_instance_id: relay })), 'INTERFACE_PATH_CONTRADICTS_STEP');
    assert.deepEqual([path.params.binding, path.params.side, path.blockers.length], [north.bindings[0], 'target', 1]);

    // A source in QA for production flows: a gap per instance, confirmed.
    const gap = update({ source_instance_id: sourceQa });
    const gaps = await s.preview(gap);
    assert.deepEqual(gaps.gaps.map((row) => [row.interface_instance_id, row.gaps.map((item) => item.change)]).sort(),
      [north.id, south.id, west.id].map((id) => [id, ['created']]).sort());
    await refused(runner, s.tenantId, () => s.apply(gap), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    await s.apply(gap, gaps.fingerprint);
    assert.equal((await s.binding(west.bindings[0])).source_instance_id, sourceQa);
  });
}

/** Rule I3 on a replacement, with the restriction of a user flow: named by its binding and side only. */
async function configurationRule() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'config-rule');
    const company = (name: string) => s.one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`, [s.tenantId, name]);
    const north = await company('North'), south = await company('South');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, unnest($2::uuid[]), unnest($3::uuid[])',
      [s.tenantId, [records, records, lab, lab], [north, south, north, south]]);
    const serving = async (application: string, served: string) => {
      const id = await s.deploy(application);
      await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [s.tenantId, application, id, served]);
      return id;
    };
    const recordsNorth = await serving(records, north), recordsSouth = await serving(records, south), labNorth = await serving(lab, north), relay = await s.deploy(hub);
    const a = await s.intf('Movements', records, lab, hub);
    const definition = s.created(await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract }), 'interface_shared_legs');
    const config = s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: recordsNorth,
      target_instance_id: relay, status: 'active' }), 'interface_shared_configs');
    const restricted = await s.instances.apply({ operation: 'create_instance', interface_id: a.id, environment: 'prod', company_ids: [north],
      bindings: [{ interface_leg_id: a.load, source_instance_id: relay, target_instance_id: labNorth, status: 'active' }] }, s.actor, s.opts);
    const attached = await s.confirmed({ operation: 'attach_binding', shared_config_id: config, interface_instance_id: restricted!.id, interface_leg_id: a.extract });
    const body = await refused(runner, s.tenantId, () => s.confirmed({ operation: 'update_shared_config', shared_config_id: config, source_instance_id: recordsSouth }),
      'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE');
    assert.deepEqual(body.params, { binding: s.created(attached, 'interface_bindings'), side: 'source' });
  });
}

/** The number of statements does not depend on the number of usages: change for all a definition and a configuration used by 1 or 30 INTs. */
async function updateStatements() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'update-statements');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const source = await s.deploy(records), relay = await s.deploy(hub), otherRelay = await s.deploy(hub);
    const counted: Record<string, number> = {};
    const count = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
      const query = runner.query.bind(runner);
      counted[name] = 0;
      runner.query = ((...args: Parameters<QueryRunner['query']>) => { counted[name]++; return query(...args); }) as QueryRunner['query'];
      try {
        return await run();
      } finally {
        runner.query = query;
      }
    };
    /** `n` INTs whose extraction uses one definition and one configuration. */
    const statements = async (n: number) => {
      const ints = [];
      for (let i = 0; i < n; i++) ints.push(await s.intf(`Flow ${n}.${i}`, records, lab, hub));
      const definition = s.created(await s.apply({ operation: 'create_shared_leg', name: `Extract ${n}`, leg_type: 'extract', business_application_id: records,
        middleware_application_id: hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' }), 'interface_shared_legs');
      const config = s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: source,
        target_instance_id: relay, status: 'active' }), 'interface_shared_configs');
      await runner.query(`UPDATE interface_legs SET shared_leg_id = $2, trigger_type = NULL, integration_pattern = NULL, data_format = NULL
        WHERE tenant_id = $1 AND id = ANY($3::uuid[])`, [s.tenantId, definition, ints.map((row) => row.extract)]);
      await runner.query(
        `WITH p AS (INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) SELECT $1, unnest($2::uuid[]), 'prod', 'active' RETURNING id, interface_id)
         INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status, shared_config_id, shared_leg_id)
         SELECT $1, p.interface_id, p.id, 'prod', l.id, $3, $4, NULL, $5, $6 FROM p JOIN interface_legs l ON l.tenant_id = $1 AND l.interface_id = p.interface_id AND l.leg_type = 'extract'`,
        [s.tenantId, ints.map((row) => row.id), source, relay, config, definition]);
      const leg = { operation: 'update_shared_leg', shared_leg_id: definition, data_format: 'csv' };
      const { fingerprint } = await count('leg preview', () => s.preview(leg));
      await count('leg apply', () => s.apply(leg, fingerprint));
      const replace = { operation: 'update_shared_config', shared_config_id: config, target_instance_id: otherRelay, env_notes: 'Night' };
      const seen = await count('config preview', () => s.preview(replace));
      assert.deepEqual([seen.blockers, seen.scope.interface_count, seen.differences.length], [[], n, 2 * n]);
      await count('config apply', () => s.apply(replace, seen.fingerprint));
      return { ...counted };
    };
    assert.deepEqual(await statements(1), await statements(30));
  });
}

/** The history of an operation, with the risk mode a connection had before and after. */
const historyOf = (runner: QueryRunner, tenantId: string, sourceRef: string): Promise<Array<Record<string, unknown>>> => runner.query(
  `SELECT table_name, action, record_id, parent_table, parent_id, before_json->>'risk_mode' AS before, after_json->>'risk_mode' AS after
     FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 ORDER BY table_name, record_id`, [tenantId, sourceRef]);
const riskMode = async (runner: QueryRunner, id: string) => (await runner.query('SELECT risk_mode FROM connections WHERE id = $1', [id]))[0].risk_mode;

/** Network links of a configuration: one physical link for every usage, confirmed; duplicate, foreign and private links refused; the risk mode follows. */
async function sharedLinks() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'links');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), pharmacy = await s.app('Pharmacy'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub), b = await s.intf('Orders', records, pharmacy, hub);
    const source = await s.deploy(records), relay = await s.deploy(hub);
    const north = await s.flow('prod', [a.extract, source, relay], [a.load, relay, await s.deploy(lab)]);
    const south = await s.flow('prod', [b.extract, source, relay]);
    const promoted = await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [north.bindings[0]] });
    const definition = s.created(promoted, 'interface_shared_legs'), config = s.created(promoted, 'interface_shared_configs');
    await s.confirmed({ operation: 'attach_leg', interface_leg_id: b.extract, shared_leg_id: definition });
    const attachSouth = { operation: 'attach_binding', interface_binding_id: south.bindings[0], shared_config_id: config };
    await s.confirmed(attachSouth);
    const net = await seedConnection(runner, s.tenantId, 'Net', { risk_mode: 'manual' });
    const history = (sourceRef: string) => historyOf(runner, s.tenantId, sourceRef);

    const create = { operation: 'create_shared_link', shared_config_id: config, connection_id: net, notes: ' Night ' };
    const before = await counts(runner, s.tenantId);
    const seen = await s.preview(create);
    assert.deepEqual(await counts(runner, s.tenantId), before, 'a preview writes nothing');
    assert.deepEqual([seen.creates, seen.scope.interface_count, seen.scope.interface_instance_count, seen.requires_confirmation, seen.blockers],
      [[{ table: 'interface_connection_links', id: 'new' }], 2, 2, true, []]);
    await refused(runner, s.tenantId, () => s.apply(create), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    // Another state: a usage left the configuration since the preview.
    await s.apply({ operation: 'detach_binding', interface_binding_id: south.bindings[0] });
    await refused(runner, s.tenantId, () => s.apply(create, seen.fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    await s.confirmed(attachSouth);
    const sourceRef = randomUUID();
    const link = s.created(await s.confirmed(create, sourceRef), 'interface_connection_links');
    const [stored] = await runner.query('SELECT connection_id, interface_binding_id, shared_config_id, notes FROM interface_connection_links WHERE id = $1', [link]);
    assert.deepEqual(stored, { connection_id: net, interface_binding_id: null, shared_config_id: config, notes: 'Night' });
    assert.deepEqual(await history(sourceRef), [
      { table_name: 'connections', action: 'update', record_id: net, parent_table: null, parent_id: null, before: 'manual', after: 'derived' },
      { table_name: 'interface_connection_links', action: 'create', record_id: link, parent_table: 'interface_shared_legs', parent_id: definition, before: null, after: null },
    ]);
    // The network reads by usage: the link counts once per binding that uses it, from both INTs, one physical link.
    const usages = await readConnectionLinkUsages(s.manager, s.tenantId, { interfaceIds: [a.id, b.id], connectionIds: [net] });
    assert.deepEqual(usages.map((row) => `${row.link_id}:${row.interface_id}:${row.interface_binding_id}`).sort(),
      [`${link}:${a.id}:${north.bindings[0]}`, `${link}:${b.id}:${south.bindings[0]}`].sort());
    assert.equal((await counts(runner, s.tenantId)).links, before.links + 1, 'one physical link');
    assert.deepEqual((await s.preview(create)).blockers.map((row) => row.code), ['INTERFACE_SHARED_LINK_TAKEN']);
    await refused(runner, s.tenantId, () => s.confirmed(create), 'INTERFACE_SHARED_LINK_TAKEN');

    // A connection already linked keeps its mode, at the creation and at the removal of the configuration's link.
    const busy = await seedConnection(runner, s.tenantId, 'Busy', { risk_mode: 'manual' });
    const own = await seedConnectionLink(runner, s.tenantId, busy, { interface_binding_id: north.bindings[1] });
    const keptRef = randomUUID();
    const busyLink = s.created(await s.confirmed({ operation: 'create_shared_link', shared_config_id: config, connection_id: busy }, keptRef), 'interface_connection_links');
    assert.deepEqual([(await history(keptRef)).map((row) => row.table_name), await riskMode(runner, busy)], [['interface_connection_links'], 'manual']);
    await runner.query(`UPDATE connections SET risk_mode = 'derived' WHERE id = $1`, [busy]);
    const dropBusy = randomUUID();
    await s.confirmed({ operation: 'delete_shared_link', interface_connection_link_id: busyLink }, dropBusy);
    assert.deepEqual([(await history(dropBusy)).map((row) => row.table_name), await riskMode(runner, busy)], [['interface_connection_links'], 'derived']);
    await refused(runner, s.tenantId, () => s.confirmed({ operation: 'delete_shared_link', interface_connection_link_id: own }), 'INTERFACE_SHARING_LINK_PRIVATE');

    const drop = { operation: 'delete_shared_link', interface_connection_link_id: link };
    const offer = await s.preview(drop);
    assert.deepEqual([offer.removes, offer.scope.interface_count, offer.scope.interface_instance_count, offer.requires_confirmation],
      [[{ table: 'interface_connection_links', id: link }], 2, 2, true]);
    await refused(runner, s.tenantId, () => s.apply(drop), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    const dropRef = randomUUID();
    await s.apply(drop, offer.fingerprint, dropRef);
    assert.deepEqual(await history(dropRef), [
      { table_name: 'connections', action: 'update', record_id: net, parent_table: null, parent_id: null, before: 'derived', after: 'manual' },
      { table_name: 'interface_connection_links', action: 'delete', record_id: link, parent_table: 'interface_shared_legs', parent_id: definition, before: null, after: null },
    ]);

    // A configuration without usage: no confirmation. Rights as on the link routes: member, no restricted Business Contributor, Infrastructure reader required.
    const spare = s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: source, target_instance_id: relay }),
      'interface_shared_configs');
    const contributor = await seedPerson(runner, s.tenantId, { first: 'Bea', last: 'Links' }, { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    const viewer = await seedPerson(runner, s.tenantId, { first: 'Cy', last: 'Links' }, { applications: 'member' });
    const blind = { ...s.actor, userId: viewer.id, permissions: { applications: 'member' as const } } as any;
    const spareLink = { operation: 'create_shared_link', shared_config_id: spare, connection_id: net };
    for (const who of [{ ...s.actor, permissions: { applications: 'reader' as const } }, { ...s.actor, userId: contributor.id }] as any[]) {
      await refused(runner, s.tenantId, () => s.sharing.apply(spareLink, who, s.opts), 'MODULE_RIGHT_REQUIRED');
      await refused(runner, s.tenantId, () => s.sharing.preview({ operation: 'delete_shared_link', interface_connection_link_id: busyLink }, who, s.opts), 'MODULE_RIGHT_REQUIRED');
    }
    await refused(runner, s.tenantId, () => s.apply(spareLink, undefined, undefined, blind), 'MODULE_RIGHT_REQUIRED');
    const added = s.created(await s.apply(spareLink), 'interface_connection_links');
    assert.equal(await riskMode(runner, net), 'derived', 'a first link again');
    await refused(runner, s.tenantId, () => s.preview({ operation: 'delete_shared_link', interface_connection_link_id: added }, blind),
      'MODULE_RIGHT_REQUIRED');

    const other = await setup(runner, 'links-other');
    const foreign = await seedConnection(runner, other.tenantId, 'Foreign');
    await refused(runner, other.tenantId, () => other.apply({ operation: 'delete_shared_link', interface_connection_link_id: added }), 'INTERFACE_CONNECTION_LINK_NOT_FOUND');
    await refused(runner, other.tenantId, () => other.apply({ ...spareLink, connection_id: foreign }), 'INTERFACE_SHARED_CONFIG_NOT_FOUND');
    await setCurrentTenant(runner, s.tenantId);
    for (const connection_id of [foreign, randomUUID()]) {
      await refused(runner, s.tenantId, () => s.apply({ ...spareLink, connection_id }), 'INTERFACE_CONNECTION_NOT_FOUND');
    }
    await refused(runner, s.tenantId, () => s.preview({ ...spareLink, connection_id: 'net' }), 'INTERFACE_COMMAND_INVALID');
  });
}

/** A binding the flow commands remove takes its private links: a connection left without any is manual again, recorded; another one keeps its mode. */
async function riskModeOnRemovals() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'removals');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const relay = await s.deploy(hub);
    const north = await s.flow('prod', [a.extract, await s.deploy(records), relay], [a.load, relay, await s.deploy(lab)]);
    const alone = await seedConnection(runner, s.tenantId, 'Alone'), both = await seedConnection(runner, s.tenantId, 'Both');
    await seedConnectionLink(runner, s.tenantId, alone, { interface_binding_id: north.bindings[1] });
    for (const binding of north.bindings) await seedConnectionLink(runner, s.tenantId, both, { interface_binding_id: binding });
    const run = async (command: object) => {
      const sourceRef = randomUUID();
      const { fingerprint } = await s.instances.preview(command, s.actor, s.opts);
      await s.instances.apply(command, s.actor, { ...s.opts, fingerprint, audit: { sourceRef } });
      return (await historyOf(runner, s.tenantId, sourceRef)).filter((row) => row.table_name === 'connections');
    };
    const entry = (id: string) => ({ table_name: 'connections', action: 'update', record_id: id, parent_table: null, parent_id: null, before: 'derived', after: 'manual' });
    assert.deepEqual(await run({ operation: 'delete_binding', interface_binding_id: north.bindings[1] }), [entry(alone)]);
    assert.equal(await riskMode(runner, both), 'derived', 'a link left');
    assert.deepEqual(await run({ operation: 'delete_instance', interface_instance_id: north.id }), [entry(both)]);
  });
}

/** A link of the configuration removed or added between an attachment's preview and its confirmation: 409, nothing written; the new preview applies. */
async function configurationLinksSincePreview() {
  for (const change of ['delete_shared_link', 'create_shared_link'] as const) {
    await inRolledBackTransaction(async (runner) => {
      const s = await setup(runner, `since-${change}`);
      const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
      const a = await s.intf('Movements', records, lab, hub);
      const source = await s.deploy(records), relay = await s.deploy(hub);
      const north = await s.flow('prod', [a.extract, source, relay, { status: 'proposed' }]);
      const definition = s.created(await s.confirmed({ operation: 'promote_leg', interface_leg_id: a.extract }), 'interface_shared_legs');
      const config = s.created(await s.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: source,
        target_instance_id: relay, status: 'active' }), 'interface_shared_configs');
      const network = await seedConnection(runner, s.tenantId, 'Network');
      await seedConnectionLink(runner, s.tenantId, network, { interface_binding_id: north.bindings[0] });
      const shared = change === 'delete_shared_link' ? await seedConnectionLink(runner, s.tenantId, network, { shared_config_id: config }) : null;
      const attach = { operation: 'attach_binding', interface_binding_id: north.bindings[0], shared_config_id: config };
      const seen = await s.preview(attach);
      // The status confirms; the connection is lost only when the configuration has no link to it.
      assert.deepEqual([seen.requires_confirmation, seen.losses.length], [true, shared ? 0 : 1]);
      await s.confirmed(shared ? { operation: 'delete_shared_link', interface_connection_link_id: shared } : { operation: 'create_shared_link', shared_config_id: config, connection_id: network });
      await refused(runner, s.tenantId, () => s.apply(attach, seen.fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
      assert.equal((await s.binding(north.bindings[0])).shared_config_id, null);
      const again = await s.preview(attach);
      assert.equal(again.losses.length, shared ? 1 : 0, 'the new preview reads the links');
      await s.apply(attach, again.fingerprint);
      assert.equal((await s.binding(north.bindings[0])).shared_config_id, config);
    });
  }
}

/** Detaching a binding or a leg keeps in private the values it showed: the history carries them before and after. */
async function detachHistory() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'detach-history');
    const records = await s.app('Records'), lab = await s.app('Laboratory'), hub = await s.app('Hub');
    const a = await s.intf('Movements', records, lab, hub);
    const north = await s.flow('prod', [a.extract, await s.deploy(records), await s.deploy(hub)]);
    const done = await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [north.bindings[0]] });
    const definition = s.created(done, 'interface_shared_legs'), config = s.created(done, 'interface_shared_configs');
    await s.confirmed({ operation: 'update_shared_config', shared_config_id: config, source_endpoint: 'sftp://shared', env_notes: 'Night' });
    await s.confirmed({ operation: 'update_shared_leg', shared_leg_id: definition, data_format: 'xml', job_name: 'NIGHT01' });
    const entry = async (command: object, table: string) => {
      const sourceRef = randomUUID();
      await s.confirmed(command, sourceRef);
      const rows = await runner.query('SELECT before_json, after_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2 AND table_name = $3', [s.tenantId, sourceRef, table]);
      assert.equal(rows.length, 1, table);
      return rows[0];
    };
    const cell = await entry({ operation: 'detach_binding', interface_binding_id: north.bindings[0] }, 'interface_bindings');
    const cellValues = (row: any) => [row.source_endpoint, row.env_notes, row.status];
    assert.deepEqual([cellValues(cell.before_json), cell.before_json.shared_config_id], [['sftp://shared', 'Night', 'active'], config]);
    assert.deepEqual([cellValues(cell.after_json), cell.after_json.shared_config_id], [['sftp://shared', 'Night', 'active'], null]);
    assert.deepEqual(cellValues(await s.binding(north.bindings[0])), ['sftp://shared', 'Night', 'active'], 'stored in private');
    const leg = await entry({ operation: 'detach_leg', interface_leg_id: a.extract }, 'interface_legs');
    const legValues = (row: any) => [row.id, row.trigger_type, row.integration_pattern, row.data_format, row.job_name];
    const shown = [a.extract, 'scheduled', 'etl_batch', 'xml', 'NIGHT01'];
    assert.deepEqual([leg.before_json.map(legValues), leg.before_json[0].shared_leg_id], [[shown], definition]);
    assert.deepEqual([leg.after_json.map(legValues), leg.after_json[0].shared_leg_id], [[shown], null]);
  });
}

async function independentOwner() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'independent');
    const source = await s.app('Source'), hub = await s.app('Hub'), target = await s.app('Target');
    const a = await s.intf('Downloads', source, target, hub), b = await s.intf('Reports', source, target, hub);
    const from = await s.deploy(source), to = await s.deploy(hub);
    const first = (await s.flow('prod', [a.extract, from, to, { source_endpoint: '/read', target_endpoint: '/write' }])).bindings[0];
    const second = (await s.flow('prod', [b.extract, from, to])).bindings[0];
    const qa = (await s.flow('qa', [b.extract, await s.deploy(source, 'qa'), await s.deploy(hub, 'qa')])).bindings[0];
    const qaBefore = await s.binding(qa);
    const connection = await seedConnection(runner, s.tenantId, 'Secure transfer');
    const link = await seedConnectionLink(runner, s.tenantId, connection, { interface_binding_id: first });
    await runner.query("UPDATE interface_legs SET job_name = 'Night' WHERE tenant_id = $1 AND id = $2", [s.tenantId, a.extract]);
    await runner.query("UPDATE interface_legs SET job_name = 'Local' WHERE tenant_id = $1 AND id = $2", [s.tenantId, b.extract]);
    // Only the isolated fixture can name a result, designate a runner and reuse across definitions.
    await runner.query(`UPDATE interface_bindings SET result_name = 'Accounts', job_runner_instance_id = $3
      WHERE tenant_id = $1 AND id = $2`, [s.tenantId, first, from]);
    const promoted = await s.apply({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [first] });
    const origin = s.created(promoted, 'interface_shared_legs'), config = s.created(promoted, 'interface_shared_configs');
    const replace = await s.deploy(source, 'test');
    const move = { operation: 'update_shared_config', shared_config_id: config, source_instance_id: replace };
    assert.ok((await s.preview(move)).blockers.some((issue) => issue.code === 'INTERFACE_JOB_RUNNER_MOVED'));
    await refused(runner, s.tenantId, () => s.apply(move), 'INTERFACE_JOB_RUNNER_MOVED');
    await refused(runner, s.tenantId, () => s.apply({ operation: 'update_shared_config', shared_config_id: config,
      job_runner_asset_id: from }), 'INTERFACE_COMMAND_INVALID');
    await refused(runner, s.tenantId, () => s.apply({ operation: 'attach_binding', shared_config_id: config,
      interface_binding_id: second }), 'INTERFACE_SHARING_LEG_PRIVATE');
    await runner.query(`UPDATE interface_bindings SET shared_config_id = $3, status = 'proposed'
      WHERE tenant_id = $1 AND id = $2`, [s.tenantId, second, config]);
    const inventory = async () => (await readMiddlewareLegInventory(s.manager, s.tenantId, s.actor, hub, { offset: 0, limit: 50 })).items;
    const served = (await inventory()).flatMap((line) => line.configurations.filter((c) => c.id === config).flatMap((c) => c.usages));
    assert.deepEqual(served.map((u) => u.interface_binding_id).sort(), [first, second].sort());
    await assert.rejects(assertLegacyTreatments(s.manager, s.tenantId, [b.id]), { status: 409 });
    const read = async () => (await readEffectiveBindings(s.manager, s.tenantId, [b.id])).find((r) => r.id === second)!;
    const check = async (id: string | null) => {
      const row = await read();
      assert.deepEqual([row.shared_config_id, row.leg_shared_leg_id, row.status, row.env_job_name, row.produced_format,
        row.result_name, row.job_runner_instance_id, row.source_endpoint, row.target_endpoint],
      [id, null, 'proposed', 'Night', 'json', 'Accounts', from, '/read', '/write']);
      assert.deepEqual(await s.binding(qa), qaBefore);
    };
    await check(config);
    await s.confirmed({ operation: 'detach_leg', interface_leg_id: a.extract });
    await s.confirmed({ operation: 'delete_shared_leg', shared_leg_id: origin }, undefined, s.admin);
    await check(config);
    await s.confirmed({ operation: 'detach_binding', interface_binding_id: second });
    await check(null);
    const edit = { operation: 'update_binding', interface_binding_id: second, source_instance_id: replace };
    assert.ok((await s.instances.preview(edit, s.actor, s.opts)).blockers.some((issue) => issue.code === 'INTERFACE_JOB_RUNNER_MOVED'));
    const spare = (await inventory()).flatMap((line) => line.configurations).find((c) => c.id === config);
    assert.equal(spare?.usage_count, 0);
    const links = await runner.query(`SELECT id, shared_config_id, interface_binding_id FROM interface_connection_links
       WHERE tenant_id = $1 AND connection_id = $2`, [s.tenantId, connection]);
    assert.equal(links.length, 3);
    assert.equal(links.find((x: any) => x.id === link).shared_config_id, config);
    await s.confirmed({ operation: 'delete_shared_config', shared_config_id: config }, undefined, s.admin);
    await check(null);
    const own = await runner.query(`SELECT interface_binding_id FROM interface_connection_links
      WHERE tenant_id = $1 AND connection_id = $2`, [s.tenantId, connection]);
    assert.deepEqual(own.map((x: any) => x.interface_binding_id).sort(), [first, second].sort());
  });
}

async function distinctOutputs() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'outputs');
    const source = await s.app('Source'), hub = await s.app('Hub');
    const a = await s.intf('Downloads', source, await s.app('Target'), hub);
    const from = await s.deploy(source), to = await s.deploy(hub);
    const first = await s.flow('prod', [a.extract, from, to, { env_job_name: 'Night' }]);
    const other = await s.flow('prod', [a.extract, from, to, { env_job_name: 'Day' }]);
    const snapshot = () => readDuplicateState(s.manager, s.tenantId, [a.id]);
    const before = await snapshot();
    const same = (values: object) => ({ ...before, usages: before.usages.map((b) =>
      ({ ...b, env_job_name: 'Night', ...(b.id === first.bindings[0] ? {} : values) })) });
    assert.ok(duplicateAfter(before, same({})));
    // One without a job beside one that has its own: what changes on both leaves them as distinct as they were.
    const state = (from: typeof before, one: object, two: object) => ({ ...from, usages: from.usages.map((b) =>
      ({ ...b, ...(b.id === first.bindings[0] ? one : two) })) });
    const half = state(before, { env_job_name: null }, {});
    const named = { result_name: 'Accounts' };
    assert.equal(duplicateAfter(half, state(half, named, named)), null);
    assert.ok(duplicateAfter(half, state(half, { ...named, env_job_name: 'Day' }, named)), 'the unnamed one takes the job of the other');
    assert.ok(duplicateAfter(half, state(half, named, { ...named, env_job_name: null })), 'the other loses its job');
    for (const [field, one, two] of [
      ['job_runner_instance_id', from, to], ['job_runner_asset_id', from, to],
      ['result_name', 'Accounts', 'Groups'], ['produced_format', 'csv', 'json'],
      ['source_endpoint', '/one', '/two'], ['target_endpoint', '/one', '/two'],
    ]) {
      const state = same({ [field]: two });
      const base = state.usages.find((b) => b.id === first.bindings[0])!;
      const next = state.usages.find((b) => b.id === other.bindings[0])!;
      Object.assign(base, { [field]: one });
      assert.equal(duplicateAfter(null, state), null, field);
      Object.assign(next, { [field]: null });
      assert.ok(duplicateAfter(null, state), 'missing ' + field);
    }
  });
}

async function treatmentReuse() {
  await inRolledBackTransaction(async runner => {
    const s = await setup(runner, 'reuse');
    const { manager, tenantId, actor, instances, sharing } = s;
    const opts = { manager, treatments: true };
    const source = await s.app('Directory'), relay = await s.app('Relay'), target = await s.app('Reports');
    const a = await s.intf('Accounts', source, target, relay), b = await s.intf('Groups', source, target, relay);
    const from = await s.deploy(source), to = await s.deploy(relay), end = await s.deploy(target);
    const first = (await s.flow('prod', [a.extract, from, to, { source_endpoint: '/read', target_endpoint: '/write', env_notes: 'original' }])).bindings[0];
    const qa = (await s.flow('qa', [b.extract, await s.deploy(source, 'qa'), await s.deploy(relay, 'qa')])).bindings[0];
    const qaBefore = await s.binding(qa);
    const connection = await seedConnection(runner, tenantId, 'Secure transfer');
    const link = await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: first }, 'network instructions');
    await runner.query("UPDATE interface_legs SET job_name = CASE WHEN id = $2 THEN 'Night' ELSE 'Other' END WHERE tenant_id = $1", [tenantId, a.extract]);
    const definitions = () => runner.query('SELECT * FROM interface_legs WHERE tenant_id = $1 ORDER BY id', [tenantId]);
    const originals = await definitions();
    const settings = { operation: 'update_binding', interface_binding_id: first, job_runner_instance_id: from, result_name: 'All accounts' };
    await refused(runner, tenantId, () => instances.apply(settings, actor, s.opts), 'INTERFACE_COMMAND_INVALID');
    await instances.apply(settings, actor, opts);
    const pair = { source_instance_id: from, target_instance_id: to };
    const lookup = { interface_id: b.id, interface_leg_id: b.extract, ...pair };
    const choices = () => readTreatmentChoices(manager, actor, lookup);
    const [choice] = await choices();
    assert.deepEqual([choice.source_binding_id, choice.env_job_name, choice.produced_format, choice.result_name, choice.job_runner_instance_id,
      choice.source_endpoint, choice.target_endpoint, choice.connections?.[0].notes, choice.usages[0].interface_name],
    [first, 'Night', 'json', 'All accounts', from, '/read', '/write', 'network instructions', 'Accounts']);
    assert.deepEqual(choice.runner, { kind: 'deployment', application_name: 'Directory', name: null, environment: 'prod' });
    assert.deepEqual(await readTreatmentChoices(manager, actor, { ...lookup, interface_leg_id: b.load }), []);
    const restricted = { ...actor, permissions: { applications: 'member' as const } };
    const hidden = await readTreatmentChoices(manager, restricted, lookup);
    assert.equal(hidden[0].connections, null);
    assert.ok(!JSON.stringify(hidden).includes(connection));
    const worker = await s.one("INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'Worker', 'vm', 'prod') RETURNING id", [tenantId]);
    const reused = { interface_leg_id: b.extract, source_binding_id: first };
    const fresh = { interface_leg_id: b.load, source_instance_id: to, target_instance_id: end, env_job_name: 'Load', job_runner_asset_id: worker, status: 'active' };
    const create = { operation: 'create_instance', interface_id: b.id, environment: 'prod', lifecycle: 'proposed', bindings: [reused, fresh] };
    const untouched = structuredClone(create);
    const initial = await counts(runner, tenantId);
    const preview = await instances.preview(create, actor, opts);
    assert.deepEqual(create, untouched);
    assert.deepEqual(await counts(runner, tenantId), initial);
    assert.equal(preview.reuses?.[0].after.usages[0].id, first);
    assert.deepEqual(preview.creates[0], { table: 'interface_shared_configs', id: `new:${first}` });
    assert.deepEqual(preview.updates?.map(item => item.id), [first, link]);
    assert.deepEqual(await instances.preview(create, actor, opts), preview);
    assert.deepEqual(preview.blockers, []);
    await refused(runner, tenantId, () => instances.apply(create, actor, s.opts), 'INTERFACE_COMMAND_INVALID');
    await refused(runner, tenantId, () => instances.apply(create, actor, opts), 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    await refused(runner, tenantId, () => instances.apply(create, restricted, { ...opts, fingerprint: preview.fingerprint }), 'MODULE_RIGHT_REQUIRED');
    await refused(runner, tenantId, () => instances.apply({ ...create, bindings: [reused, reused] }, actor, opts), 'INTERFACE_TREATMENT_INCOMPATIBLE');
    await refused(runner, tenantId, () => instances.apply({ ...create, bindings: [reused, { ...fresh, target_instance_id: from }] }, actor, opts),
      'INTERFACE_PATH_WRONG_APPLICATION');
    assert.equal((await s.binding(first)).shared_config_id, null);
    await assert.rejects(underSavepoint(runner, async () => {
      await runner.query("UPDATE interface_legs SET data_format = 'csv' WHERE tenant_id = $1 AND id = $2", [tenantId, b.extract]);
      assert.deepEqual(await choices(), []);
      await refused(runner, tenantId, () => instances.apply(create, actor, opts), 'INTERFACE_TREATMENT_INCOMPATIBLE');
      throw new Error('restore format');
    }), /restore format/);
    // Fail after promotion and audit but before the destination is inserted.
    const fault = Object.create(manager);
    fault.query = async (sql: string, values: unknown[]) => {
      if (sql.includes('INSERT INTO interface_instances ')) {
        assert.ok((await s.binding(first)).shared_config_id);
        assert.ok((await counts(runner, tenantId)).history > initial.history);
        throw new Error('forced failure after promotion');
      }
      return manager.query(sql, values);
    };
    await assert.rejects(underSavepoint(runner, () => instances.apply(create, actor,
      { ...opts, manager: fault, fingerprint: preview.fingerprint })), /forced failure after promotion/);
    assert.deepEqual(await counts(runner, tenantId), initial);
    assert.equal((await s.binding(first)).shared_config_id, null);
    assert.equal((await choices())[0].connections![0].interface_binding_id, first);
    await runner.query("UPDATE interface_connection_links SET notes = 'changed' WHERE tenant_id = $1 AND id = $2", [tenantId, link]);
    await refused(runner, tenantId, () => instances.apply(create, actor, { ...opts, fingerprint: preview.fingerprint }), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    const sourceRef = randomUUID();
    const created = await instances.apply(create, actor, { ...opts, fingerprint: (await instances.preview(create, actor, opts)).fingerprint, audit: { sourceRef } });
    const usage = created!.usages.find(u => u.interface_leg_id === b.extract)!;
    const config = usage.shared_config_id!;
    assert.ok(config);
    assert.deepEqual([usage.env_job_name, usage.job_runner_instance_id, usage.status, usage.env_notes], ['Night', from, 'proposed', 'original']);
    assert.equal(created!.usages.find(u => u.interface_leg_id === b.load)!.job_runner_asset_id, worker);
    assert.equal((await s.binding(first)).status, 'active');
    assert.deepEqual(await definitions(), originals);
    const logs = await runner.query('SELECT table_name, after_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2', [tenantId, sourceRef]);
    assert.equal(logs.length, 6);
    assert.equal(logs.filter((r: any) => r.table_name === 'interface_bindings' && r.after_json.env_job_name === 'Night').length, 2);
    const [common] = await choices();
    assert.equal(common.shared_config_id, config);
    assert.equal(common.usages.length, 2);
    assert.equal(common.connections?.length, 1);
    assert.equal(common.connections?.[0].id, link);
    await assert.rejects(underSavepoint(runner, async () => {
      const flow = await s.flow('prod', [b.load, to, end, { env_job_name: 'Parallel load' }]);
      const attach = { operation: 'create_binding', interface_instance_id: flow.id, interface_leg_id: b.extract,
        shared_config_id: config, status: 'deprecated' };
      const select = () => readTreatmentChoices(manager, actor, { ...lookup, interface_instance_id: flow.id });
      assert.deepEqual((await select()).map(row => row.shared_config_id), [config]);
      const prepared = await instances.preview(attach, actor, opts);
      const attached = await instances.apply(attach, actor, { ...opts, fingerprint: prepared.fingerprint });
      assert.equal(attached!.usages.find(u => u.interface_leg_id === b.extract)!.status, 'deprecated');
      assert.deepEqual(await select(), []);
      assert.equal((await choices())[0].usages.length, 3);
      throw new Error('restore pair');
    }), /restore pair/);
    const duplicate = { ...create, bindings: [{ interface_leg_id: b.extract, shared_config_id: config }, fresh] };
    await refused(runner, tenantId, () => instances.apply(duplicate, actor, opts), 'INTERFACE_INSTANCE_DUPLICATE_PATH');
    const edit = { operation: 'update_shared_config', shared_config_id: config, target_endpoint: '/new', job_runner_instance_id: to, env_notes: 'revised' };
    await refused(runner, tenantId, () => sharing.apply({ ...edit, status: 'retired' }, actor, opts), 'INTERFACE_COMMAND_INVALID');
    const change = await sharing.preview(edit, actor, opts);
    await refused(runner, tenantId, () => sharing.preview(edit, restricted, opts), 'MODULE_RIGHT_REQUIRED');
    await assert.rejects(underSavepoint(runner, async () => {
      await runner.query("DELETE FROM role_permissions WHERE tenant_id = $1 AND resource = 'infrastructure'", [tenantId]);
      const redacted = (await choices())[0];
      assert.equal(redacted.connections, null);
      await refused(runner, tenantId, () => sharing.apply(edit, actor, { ...opts, fingerprint: change.fingerprint }), 'MODULE_RIGHT_REQUIRED');
      throw new Error('restore network access');
    }), /restore network access/);
    await refused(runner, tenantId, () => sharing.apply({ ...edit, produced_format: 'csv' }, actor, opts), 'INTERFACE_SHARING_FORMAT');
    assert.equal(change.differences.length, 6);
    assert.equal(change.scope.interface_count, 2);
    assert.deepEqual(change.treatments![0].usages.map(u => u.id).sort(), [first, usage.id].sort());
    assert.equal((await choices())[0].target_endpoint, '/write');
    const status = { operation: 'update_binding', interface_binding_id: usage.id, status: 'retired' };
    await instances.apply(status, actor, opts);
    await refused(runner, tenantId, () => sharing.apply(edit, actor, { ...opts, fingerprint: change.fingerprint }), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    const save = async (command: object) => sharing.apply(command, actor, { ...opts, fingerprint: (await sharing.preview(command, actor, opts)).fingerprint });
    await save(edit);
    const changed = (await choices())[0];
    assert.deepEqual([changed.target_endpoint, changed.job_runner_instance_id, changed.env_notes], ['/new', to, 'revised']);
    assert.equal((await s.binding(usage.id)).status, 'retired');
    assert.equal((await s.binding(first)).status, 'active');
    await save({ operation: 'detach_binding', interface_binding_id: usage.id });
    await save({ ...edit, target_endpoint: '/latest' });
    const privateRow = await s.binding(usage.id);
    assert.deepEqual([privateRow.shared_config_id, privateRow.source_endpoint, privateRow.target_endpoint, privateRow.job_runner_instance_id,
      privateRow.produced_format, privateRow.env_job_name, privateRow.result_name, privateRow.env_notes, privateRow.status],
    [null, '/read', '/new', to, 'json', 'Night', 'All accounts', 'revised', 'retired']);
    const links = () => runner.query('SELECT * FROM interface_connection_links WHERE tenant_id = $1 AND connection_id = $2', [tenantId, connection]);
    assert.equal((await links()).length, 2);
    assert.equal((await links()).find((r: any) => r.interface_binding_id === usage.id).notes, 'changed');
    const attach = { operation: 'update_binding', interface_binding_id: usage.id, shared_config_id: config };
    const attaching = await instances.preview(attach, actor, opts);
    assert.equal(attaching.reuses?.[0].before?.env_notes, 'revised');
    assert.equal(attaching.reuses?.[0].before?.connections?.[0].notes, 'changed');
    assert.deepEqual(attaching.removes.map(item => item.id), [attaching.reuses![0].before!.connections![0].id]);
    await instances.apply(attach, actor, { ...opts, fingerprint: attaching.fingerprint });
    assert.equal((await links()).length, 1);
    assert.equal((await s.binding(usage.id)).status, 'retired');
    await save({ operation: 'detach_binding', interface_binding_id: usage.id });
    await save({ operation: 'detach_binding', interface_binding_id: first });
    assert.ok(!(await choices()).some(row => row.shared_config_id === config));
    assert.equal((await links()).length, 3);
    await refused(runner, tenantId, () => instances.apply(attach, actor, opts), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    const replace = { operation: 'update_binding', interface_binding_id: usage.id, source_binding_id: first };
    const again = randomUUID();
    await instances.apply(replace, actor, { ...opts, fingerprint: (await instances.preview(replace, actor, opts)).fingerprint, audit: { sourceRef: again } });
    const joined = (await s.binding(first)).shared_config_id;
    assert.ok(joined && joined !== config);
    assert.equal((await s.binding(usage.id)).shared_config_id, joined);
    assert.equal((await links()).length, 2);
    const history = await runner.query('SELECT table_name, before_json FROM audit_log WHERE tenant_id = $1 AND source_ref = $2', [tenantId, again]);
    assert.equal(history.length, 5);
    assert.ok(history.filter((r: any) => r.table_name === 'interface_connection_links').every((r: any) => !('name' in r.before_json)));
    assert.deepEqual(await definitions(), originals);
    assert.deepEqual(await s.binding(qa), qaBefore);
    const other = await setup(runner, 'reuse-other');
    const foreign = await other.intf('Other', await other.app('A'), await other.app('B'), await other.app('C'));
    for (const candidate of [{ shared_config_id: joined }, { source_binding_id: qa }]) {
      await refused(runner, other.tenantId, () => instances.apply({ ...create, interface_id: foreign.id,
        bindings: [{ interface_leg_id: foreign.extract, ...candidate }] }, other.actor, opts), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    }
    await refused(runner, other.tenantId, () => sharing.preview({ ...edit, shared_config_id: joined }, other.actor, opts), 'INTERFACE_SHARED_CONFIG_NOT_FOUND');
    await setCurrentTenant(runner, tenantId);
    await runner.query("DELETE FROM role_permissions WHERE tenant_id = $1 AND resource = 'applications'", [tenantId]);
    await refused(runner, tenantId, () => sharing.apply(edit, actor, { ...opts, fingerprint: change.fingerprint }), 'MODULE_RIGHT_REQUIRED');
    await assert.rejects(choices, { status: 403 });
  });
}

void runSpecs('interface-sharing-commands', [
  ['reuse across definitions with a mixed draft, preview and detach', treatmentReuse],
  ['an independent treatment survives origin removal and detachment', independentOwner],
  ['same job, distinct results, formats, executors and endpoints', distinctOutputs],
  ['a link of the configuration since an attachment preview', configurationLinksSincePreview],
  ['detached values in the history', detachHistory],
  ['T15: a Y both ways by promotion and attachment, history', yBothWays],
  ['T16: constant status on promotion, another status on attachment', statusOnAttachment],
  ['T16: a first shared binding through the flow commands', firstSharedBinding],
  ['T06 and T04: mixed middlewares, a private cell under a definition, detach a cell then the leg', portees],
  ['T19: detach the QA use of a shared extraction', mixedEnvironments],
  ['deletions of shared resources', deletions],
  ['a replacement that loses a value and a link', replacementWithLoss],
  ['rule I3 and deployments on an attachment', ruleAndDeployments],
  ['a reference changed before the locks', staleReferences],
  ['a single private binding becomes a shared configuration without replacing its network link', promoteBinding],
  ['rights and tenant isolation', rights],
  ['statements independent of the usages', constantStatements],
  ['T19: change for all, then a copy made independent changes alone', modifyForAll],
  ['change for all a definition', definitionUpdates],
  ['change for all a configuration, T22 replacement', configurationUpdates],
  ['rule I3 on a replacement of a configuration', configurationRule],
  ['statements independent of the usages: change for all', updateStatements],
  ['network links of a configuration, risk mode', sharedLinks],
  ['risk mode when the flow commands remove links', riskModeOnRemovals],
]);
