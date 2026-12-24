// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { Asset } from '../../assets/asset.entity';
import { AssetsDeleteService } from '../../assets/assets-delete.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { RecordHistoryService } from '../../audit/record-history.service';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { readInstanceEditor } from '../../interfaces/interface-instance-editor';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../interface-sharing-commands.service';
import { requireLinkScope } from '../interface-treatment-reuse';
import { readJobRunnerChoices } from '../job-runner-choices';

// A job runs on a deployment of the workspace or on a server (an asset): the commands that set, replace,
// clear or carry a server, the reads with and without the right to read the infrastructure, the choices
// offered, the deletion of the server, and the history of the interface.

async function world(runner: QueryRunner, tag: string) {
  const manager = runner.manager;
  const foreign = await seedTenant(runner, `${tag}-other`);
  const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
  const server = (tenantId: string, name: string, values: Record<string, unknown> = {}) => {
    const row: Record<string, unknown> = { tenant_id: tenantId, name, kind: 'vm', environment: 'prod', ...values };
    const keys = Object.keys(row);
    return one(`INSERT INTO assets (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(row));
  };
  const theirs = await server(foreign, 'their-batch');
  const tenantId = await seedTenant(runner, tag);
  const route = await seedRoute(runner, tenantId);
  await runner.query(`UPDATE interfaces SET interface_reference = 'INT-7' WHERE tenant_id = $1`, [tenantId]);
  const batch = await server(tenantId, 'batch-01', { asset_reference: 'AST-907', hostname: 'srv_night.local' });
  const spare = await server(tenantId, 'batch-02', { asset_reference: 'AST-908' });
  const scheduler = await one(`INSERT INTO applications (tenant_id, name, sequential_id) VALUES ($1, 'Scheduler', 'APP-70') RETURNING id`, [tenantId]);
  const night = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Night') RETURNING id`, [tenantId, scheduler]);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'admin', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'admin' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const blind = { ...actor, permissions: { applications: 'admin' as const } };
  const set = services(manager);
  const instances = new InterfaceInstanceCommandsService(set.settings), sharing = new InterfaceSharingCommandsService(set.settings);
  const opts = { manager, treatments: true };
  type Actor = typeof actor | typeof blind;
  const save = async (command: object, who: Actor = actor) =>
    instances.apply(command, who, { ...opts, fingerprint: (await instances.preview(command, who, opts)).fingerprint });
  const share = async (command: object, who: Actor = actor) =>
    sharing.apply(command, who, { ...opts, fingerprint: (await sharing.preview(command, who, opts)).fingerprint });
  const create = (values: object, who: Actor = actor) => save({ operation: 'create_instance', interface_id: route.id, environment: 'prod', name: 'North',
    bindings: [{ ...route.extract, env_job_name: 'Nightly', status: 'active', ...values }] }, who);
  const stored = async (table: string, id: string) => (await runner.query(
    `SELECT job_runner_instance_id AS deployment, job_runner_asset_id AS server, env_notes AS notes FROM ${table} WHERE tenant_id = $1 AND id = $2`, [tenantId, id]))[0];
  /** Refused with `code` (on `field`), nothing written. */
  const refused = async (run: () => Promise<unknown>, code: string, field?: string) => {
    const count = async () => (await runner.query('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1', [tenantId]))[0].n;
    const before = await count();
    await assert.rejects(underSavepoint(runner, run), (error: any) => {
      const body = error.getResponse();
      assert.equal(body.code, code, JSON.stringify(body));
      if (field) assert.equal(body.params.field, field);
      return true;
    });
    assert.equal(await count(), before);
  };
  return { runner, manager, tenantId, foreign, theirs, route, server, batch, spare, scheduler, night, actor, blind, set, instances, sharing, opts, save, share, create, stored, refused, one };
}

const INVALID = 'INTERFACE_COMMAND_INVALID', RIGHT = 'MODULE_RIGHT_REQUIRED';

async function privateBindings() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-private');
    await w.refused(() => w.create({ job_runner_label: 'Cron' }), INVALID, 'bindings.0.job_runner_label');
    await w.refused(() => w.create({ job_runner_asset_id: w.theirs }), INVALID, 'job_runner_asset_id');
    await w.refused(() => w.create({ job_runner_asset_id: w.batch, job_runner_instance_id: w.night }), INVALID, 'job_runner_asset_id');
    await w.refused(() => w.create({ job_runner_instance_id: w.batch }), INVALID, 'job_runner_instance_id');
    // The right comes first: an unknown server is not told from a known one.
    for (const id of [w.batch, w.theirs]) await w.refused(() => w.create({ job_runner_asset_id: id }, w.blind), RIGHT);

    const created = await w.create({ job_runner_asset_id: w.batch });
    const id = created!.usages[0].id;
    const edit = (values: object) => ({ operation: 'update_binding', interface_binding_id: id, ...values });
    assert.deepEqual(await w.stored('interface_bindings', id), { deployment: null, server: w.batch, notes: null });

    // Without the right: the other values change beside the server, which stays.
    await w.save(edit({ env_notes: 'Checked' }), w.blind);
    await w.save({ operation: 'update_bindings', interface_instance_id: created!.id, bindings: [{ interface_binding_id: id, env_notes: 'Twice' }] }, w.blind);
    assert.deepEqual(await w.stored('interface_bindings', id), { deployment: null, server: w.batch, notes: 'Twice' });
    for (const values of [{ job_runner_asset_id: null }, { job_runner_asset_id: w.spare }, { job_runner_asset_id: null, job_runner_instance_id: w.night }]) {
      await w.refused(() => w.save(edit(values), w.blind), RIGHT);
    }
    for (const command of [{ operation: 'delete_instance', interface_instance_id: created!.id }, { operation: 'delete_binding', interface_binding_id: id }]) {
      await w.refused(() => w.save(command, w.blind), RIGHT);
      await w.refused(() => w.instances.preview(command, w.blind, { manager: w.manager }), RIGHT);
    }
    await w.refused(() => requireLinkScope(w.manager, w.blind, [w.route.id], 'interface_id'), RIGHT);

    await w.refused(() => w.save(edit({ job_runner_instance_id: w.night })), INVALID, 'job_runner_asset_id');
    await w.save(edit({ job_runner_asset_id: w.spare }));
    assert.equal((await w.stored('interface_bindings', id)).server, w.spare);
    // Any deployment of the workspace, not only the ends of the binding.
    await w.save(edit({ job_runner_asset_id: null, job_runner_instance_id: w.night }));
    assert.deepEqual(await w.stored('interface_bindings', id), { deployment: w.night, server: null, notes: 'Twice' });
    // No server any more: the right is no longer needed.
    await w.save(edit({ job_runner_asset_id: null, job_runner_instance_id: null }), w.blind);
    assert.deepEqual(await w.stored('interface_bindings', id), { deployment: null, server: null, notes: 'Twice' });
    await requireLinkScope(w.manager, w.blind, [w.route.id], 'interface_id');
  });
}

async function sharedConfigurations() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-shared');
    const first = (await w.create({ job_runner_asset_id: w.batch }))!.usages[0].id;
    const reuse = { operation: 'create_instance', interface_id: w.route.id, environment: 'prod', name: 'South',
      bindings: [{ interface_leg_id: w.route.extract.interface_leg_id, source_binding_id: first }, { ...w.route.load, status: 'active' }] };
    await w.refused(() => w.instances.preview(reuse, w.blind, w.opts), RIGHT);
    // The server's own date is in the preview's proof: a server renamed meanwhile is read again.
    const seen = await w.instances.preview(reuse, w.actor, w.opts);
    assert.deepEqual(seen.reuses![0].after.runner, { kind: 'server', name: 'batch-01', asset_reference: 'AST-907' });
    await runner.query(`UPDATE assets SET updated_at = now() + interval '1 minute' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.batch]);
    await w.refused(() => w.instances.apply(reuse, w.actor, { ...w.opts, fingerprint: seen.fingerprint }), 'INTERFACE_CHANGE_PREVIEW_CHANGED');

    const south = await w.save(reuse);
    const second = south!.usages.find((usage) => usage.shared_config_id)!;
    const config = second.shared_config_id!;
    assert.equal((await w.stored('interface_shared_configs', config)).server, w.batch);
    assert.equal((await w.stored('interface_bindings', first)).server, null, 'the configuration owns the value');

    const edit = (values: object) => ({ operation: 'update_shared_config', shared_config_id: config, ...values });
    for (const values of [{ job_runner_asset_id: w.spare }, { job_runner_asset_id: null }]) await w.refused(() => w.share(edit(values), w.blind), RIGHT);
    for (const interface_binding_id of [first, second.id]) await w.refused(() => w.share({ operation: 'detach_binding', interface_binding_id }, w.blind), RIGHT);
    await w.refused(() => w.share(edit({ job_runner_label: 'Cron' })), INVALID, 'job_runner_label');
    await w.refused(() => w.share(edit({ job_runner_asset_id: w.theirs })), INVALID, 'job_runner_asset_id');
    await w.refused(() => w.share(edit({ job_runner_instance_id: w.night })), INVALID, 'job_runner_asset_id');
    // The other values stay editable without the right, the server unnamed.
    const preview = await w.sharing.preview(edit({ env_notes: 'Checked' }), w.blind, w.opts);
    assert.deepEqual([preview.treatments![0].runner, preview.treatments![0].job_runner_withheld], [{ kind: 'server', withheld: true }, true]);
    assert.ok(![w.batch, 'batch-01', 'AST-907'].some((text) => JSON.stringify(preview).includes(text)));
    await w.share(edit({ env_notes: 'Checked' }), w.blind);
    assert.deepEqual(await w.stored('interface_shared_configs', config), { deployment: null, server: w.batch, notes: 'Checked' });

    // A binding deleted without the right says the server is there, and no more.
    const removal = await w.instances.preview({ operation: 'delete_binding', interface_binding_id: second.id }, w.blind, w.opts);
    assert.deepEqual(removal.removed_treatments![0].runner, { kind: 'server', withheld: true });
    assert.ok(!JSON.stringify(removal).includes(w.batch));

    await w.share({ operation: 'detach_binding', interface_binding_id: second.id });
    assert.equal((await w.stored('interface_bindings', second.id)).server, w.batch, 'the detached binding keeps its server');
    // One change, both places named, whichever kinds they are.
    const moved = await w.sharing.preview(edit({ job_runner_asset_id: null, job_runner_instance_id: w.night }), w.actor, w.opts);
    assert.deepEqual([...new Set(moved.differences.map(({ field, before, after }) => `${field} ${before} ${after}`))], [`job_runner ${w.batch} ${w.night}`]);
    assert.deepEqual(moved.runners, { [w.batch]: { kind: 'server', name: 'batch-01', asset_reference: 'AST-907' },
      [w.night]: { kind: 'deployment', application_name: 'Scheduler', environment: 'prod', name: 'Night' } });
    await w.share(edit({ job_runner_asset_id: null, job_runner_instance_id: w.night }));
    assert.deepEqual(await w.stored('interface_shared_configs', config), { deployment: w.night, server: null, notes: 'Checked' });

    // A promotion carries the server to the shared configuration it creates.
    const promote = { operation: 'promote_leg', interface_leg_id: w.route.extract.interface_leg_id, binding_ids: [second.id] };
    await w.refused(() => w.sharing.preview(promote, w.blind, { manager: w.manager }), RIGHT);
    const promoted = await underSavepoint(runner, async () => w.sharing.preview(promote, w.actor, { manager: w.manager })).catch((error) => error);
    assert.ok(promoted.creates?.some((item: { table: string }) => item.table === 'interface_shared_configs')
      || promoted.getResponse?.().code === 'edit_conflict', JSON.stringify(promoted));
  });
}

async function reads() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-reads');
    const instance = await w.create({ job_runner_asset_id: w.batch });
    await w.save({ operation: 'create_binding', interface_instance_id: instance!.id, ...w.route.load, status: 'active', job_runner_instance_id: w.night });
    const editor = async (actor: any) => {
      const read = await readInstanceEditor(w.manager, actor, w.route.id, w.set.settings);
      return { read, usages: read.instances[0].usages, runners: read.treatments.map((treatment) => treatment.runner) };
    };
    const screen = async (usageReader: any) => {
      const read = await w.set.crud.get(w.route.id, { include: 'instances' }, { manager: w.manager, usageReader });
      return { read, usages: read.instances[0].usages };
    };
    const deployment = { kind: 'deployment', application_name: 'Scheduler', environment: 'prod', name: 'Night' };
    const of = (usages: any[]) => usages.map((usage) => [usage.job_runner_instance_id, usage.job_runner_asset_id, usage.job_runner_withheld]);

    const full = await editor(w.actor);
    assert.deepEqual(of(full.usages), [[null, w.batch, undefined], [w.night, null, undefined]]);
    assert.deepEqual(new Set(full.runners.map((runner) => JSON.stringify(Object.entries(runner!).sort()))),
      new Set([deployment, { kind: 'server', name: 'batch-01', asset_reference: 'AST-907' }].map((runner) => JSON.stringify(Object.entries(runner).sort()))));
    assert.deepEqual(of((await screen(w.actor)).usages), [[null, w.batch, undefined], [w.night, null, undefined]]);

    const blind = await editor(w.blind), list = await screen(w.blind);
    for (const { usages } of [blind, list]) {
      assert.deepEqual(of(usages), [[null, undefined, true], [w.night, null, undefined]]);
      assert.ok(!('job_runner_asset_id' in usages[0]));
    }
    assert.ok(blind.runners.some((runner) => JSON.stringify(runner) === JSON.stringify({ kind: 'server', withheld: true })));
    for (const text of [w.batch, 'batch-01', 'AST-907']) assert.ok(!JSON.stringify([blind.read, list.read]).includes(text), text);
  });
}

async function choices() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-choices');
    const read = (query?: Record<string, unknown>, actor: any = w.actor) => readJobRunnerChoices(w.manager, actor, query);
    await runner.query(`INSERT INTO applications (tenant_id, name, lifecycle) VALUES ($1, 'Old scheduler', 'retired')`, [w.tenantId]);
    await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) SELECT $1, id, 'prod' FROM applications WHERE tenant_id = $1 AND name = 'Old scheduler'`, [w.tenantId]);
    await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment, name, lifecycle, status) VALUES ($1, $2, 'prod', 'Gone', 'retired', 'disabled'), ($1, $2, 'qa', NULL, 'active', 'enabled')`, [w.tenantId, w.scheduler]);
    await w.server(w.tenantId, 'batch-00', { status: 'retired' });
    await w.server(w.tenantId, 'a_cluster', { is_cluster: true, environment: 'qa' });

    const all = await read({ environment: 'qa' });
    assert.deepEqual(all.servers, [
      { id: all.servers[0].id, name: 'a_cluster', asset_reference: all.servers[0].asset_reference, environment: 'qa' },
      { id: w.batch, name: 'batch-01', asset_reference: 'AST-907', environment: 'prod' },
      { id: w.spare, name: 'batch-02', asset_reference: 'AST-908', environment: 'prod' },
    ], 'those of the environment first, then by name; no retired one, none of another workspace');
    assert.deepEqual(all.deployments.map((d) => d.environment), ['qa', 'qa', 'qa', 'qa', 'prod', 'prod', 'prod', 'prod']);
    assert.ok(!('withheld' in all));
    const named = (await read({ q: ' scheduler ' })).deployments;
    assert.deepEqual(named.map((d) => [d.environment, d.name]), [['qa', null], ['prod', 'Night']]);
    assert.deepEqual(named[1], { id: w.night, application_id: w.scheduler, application_name: 'Scheduler', application_reference: 'APP-70',
      environment: 'prod', name: 'Night', companies: null, shared: false, alone: false });

    // The application, its reference and the deployment's name; the server, its reference and its host name; the characters as typed.
    for (const q of ['app-70', 'NIGHT']) assert.ok((await read({ q })).deployments.some((d) => d.id === w.night), q);
    for (const q of ['ast-907', 'srv_night', 'BATCH-01']) assert.deepEqual((await read({ q })).servers.map((s) => s.id), [w.batch], q);
    assert.deepEqual((await read({ q: '_' })).servers.map((s) => s.name), ['a_cluster', 'batch-01']);
    assert.deepEqual(await read({ q: '%' }), { deployments: [], servers: [] });

    await runner.query(`INSERT INTO assets (tenant_id, name, kind, environment) SELECT $1, 'node-' || g, 'vm', 'prod' FROM generate_series(1, 60) g`, [w.tenantId]);
    assert.equal((await read()).servers.length, 50);

    const blind = await read({ q: 'batch' }, w.blind);
    assert.deepEqual(blind, { deployments: [], servers: [], withheld: 'infrastructure' });
    assert.equal((await read({}, w.blind)).deployments.length, 8);
    await w.refused(() => read({ environment: 'moon' }), 'INTERFACE_QUERY_INVALID', 'environment');
    await w.refused(() => read({ q: ['a', 'b'] }), 'INTERFACE_QUERY_INVALID', 'q');
    await w.refused(() => read({}, { ...w.actor, permissions: {} }), RIGHT);
  });
}

async function assetDeletion() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-delete');
    const assets = new AssetsDeleteService(w.manager.getRepository(Asset), new AuditService(w.manager.getRepository(AuditLog)));
    const remove = () => underSavepoint(runner, () => assets.deleteAsset(w.batch, w.tenantId, w.actor.userId, { manager: w.manager }));
    const usage = { code: 'ASSET_IN_USE', usages: [{ type: 'interface_jobs', total: 1 }], interfaces: ['INT-7 · Orders'] };
    const refusal = async (expected: object) => {
      await assert.rejects(remove, (error: any) => {
        const { code, usages, interfaces, message } = error.getResponse();
        assert.deepEqual({ code, usages, ...(interfaces ? { interfaces } : {}) }, expected);
        assert.match(message, /runs the jobs of 1 interface/);
        return true;
      });
      const { refused } = await assets.deleteCheck([w.batch, w.spare], w.tenantId, { manager: w.manager });
      assert.deepEqual(refused, [{ id: w.batch, name: 'batch-01', ...expected }]);
      const bulk = await assets.bulkDelete([w.batch], w.actor.userId, w.tenantId, { manager: w.manager });
      const { id, name, reason, ...details } = bulk.failed[0];
      assert.deepEqual(details, expected);
    };
    const first = (await w.create({ job_runner_asset_id: w.batch }))!.usages[0].id;
    await refusal(usage);
    // Through the shared configuration of two instances: one interface.
    const south = await w.save({ operation: 'create_instance', interface_id: w.route.id, environment: 'prod', name: 'South',
      bindings: [{ interface_leg_id: w.route.extract.interface_leg_id, source_binding_id: first }, { ...w.route.load, status: 'active' }] });
    await refusal(usage);
    // A configuration left without any binding: held by the name of its half-interface, else nobody can find it and it lets the server go.
    const config = south!.usages.find((one) => one.shared_config_id)!.shared_config_id!;
    await runner.query('SAVEPOINT unused');
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = $2', [w.tenantId, config]);
    const [{ deployment: source, target }] = await runner.query('SELECT source_instance_id AS deployment, target_instance_id AS target FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', [w.tenantId, config]);
    const applicationOf = async (id: string) => (await runner.query('SELECT application_id AS id FROM app_instances WHERE tenant_id = $1 AND id = $2', [w.tenantId, id]))[0].id;
    const half = await w.one(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
      VALUES ($1, 'Orders feed', 'extract', $2, $3, 'schedule', 'batch', 'json') RETURNING id`, [w.tenantId, await applicationOf(source), await applicationOf(target)]);
    const kept = await w.one(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, job_runner_asset_id)
      VALUES ($1, $2, $3, $4, $5) RETURNING id`, [w.tenantId, half, source, target, w.batch]);
    await refusal({ code: usage.code, usages: usage.usages, interfaces: ['Orders feed'] });
    await runner.query('DELETE FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', [w.tenantId, kept]);
    assert.deepEqual((await assets.deleteCheck([w.batch], w.tenantId, { manager: w.manager })).refused, []);
    assert.deepEqual(await remove(), { deleted: true });
    assert.equal((await w.stored('interface_shared_configs', config)).server, null);
    const [entry] = await runner.query(`SELECT before_json->>'job_runner_asset_id' AS before, after_json->>'job_runner_asset_id' AS after FROM audit_log
      WHERE tenant_id = $1 AND table_name = 'interface_shared_configs' AND record_id = $2 AND action = 'update'`, [w.tenantId, config]);
    assert.deepEqual(entry, { before: w.batch, after: null });
    await runner.query('ROLLBACK TO SAVEPOINT unused');
    await w.share({ operation: 'update_shared_config', shared_config_id: config, job_runner_asset_id: null });
    assert.deepEqual(await remove(), { deleted: true });
  });
}

async function history() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-history');
    const id = (await w.create({ job_runner_asset_id: w.batch }))!.usages[0].id;
    await w.save({ operation: 'update_binding', interface_binding_id: id, job_runner_asset_id: null, job_runner_instance_id: w.night });
    const changes = async (permissions: Record<string, string>) => {
      const page = await new RecordHistoryService().list({ tenantId: w.tenantId, manager: w.manager, userId: w.actor.userId, isAdmin: false, permissions }, 'interfaces', w.route.id, { limit: 100 });
      return page.items.filter((item) => item.subject.kind === 'binding').map((item) => item.changes.filter((change) => change.field.startsWith('job_runner')));
    };
    const night = { environment: 'prod', name: 'Night', companies: null, shared: false, application: 'Scheduler' };
    const batch = { kind: 'asset', id: w.batch, label: 'batch-01', reference: 'AST-907' };
    const byField = (list: any[]) => Object.fromEntries(list.map(({ field, ...change }) => [field, change]));
    const seen = await changes({ applications: 'reader', infrastructure: 'reader' });
    const updated = seen.find((list) => list.length === 2)!;
    assert.deepEqual(byField(updated), { job_runner_instance_id: { before: null, after: night }, job_runner_asset_id: { before: batch, after: null } });
    const hidden = await changes({ applications: 'reader' });
    assert.deepEqual(byField(hidden.find((list) => list.length === 2)!), {
      job_runner_instance_id: { before: null, after: night }, job_runner_asset_id: { before: { hidden: true, kind: 'asset' }, after: null } });
  });
}

void runSpecs('interface-job-runner', [
  ['a private binding: set, replaced, cleared, both refused, another workspace, without the right', privateBindings],
  ['a shared configuration: reused, edited, detached, promoted, without the right', sharedConfigurations],
  ['the reads name the server, or say it is withheld', reads],
  ['the deployments and servers offered', choices],
  ['a server a job runs on is not deleted', assetDeletion],
  ['the history names where the job runs', history],
]);
