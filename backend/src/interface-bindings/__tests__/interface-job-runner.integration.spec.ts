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
import { editJob } from '../../interfaces/interface-job-editor';
import { readInstanceEditor } from '../../interfaces/interface-instance-editor';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceInstanceCommandsService } from '../interface-instance-commands.service';
import { requireLinkScope } from '../interface-treatments';
import { readJobChoices, readJobRunnerChoices } from '../job-runner-choices';

// A job runs on a deployment of the workspace or on a server (an asset): the commands that create, move or
// take it, the reads with and without the right to read the infrastructure, the choices offered, the
// deletion of the server, and the history of the interface.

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
  const instances = new InterfaceInstanceCommandsService(set.settings);
  const opts = { manager, treatments: true };
  type Actor = typeof actor | typeof blind;
  const save = async (command: object, who: Actor = actor) =>
    instances.apply(command, who, { ...opts, fingerprint: (await instances.preview(command, who, opts)).fingerprint });
  const create = (values: object, who: Actor = actor) => save({ operation: 'create_instance', interface_id: route.id, environment: 'prod', name: 'North',
    bindings: [{ ...route.extract, status: 'active', jobs: [{ name: 'Nightly', ...values }] }] }, who);
  const stored = async (id: string) => (await runner.query(
    `SELECT j.name, j.runner_instance_id AS deployment, j.runner_asset_id AS server, j.notes FROM interface_jobs j WHERE j.tenant_id = $1 AND j.id = $2`, [tenantId, id]))[0];
  /** A setting of the job, from its window or its box: previewed, then written. */
  const change = async (job: string, values: object, who: Actor = actor, action: 'update' | 'rename' = 'update') => {
    const command = { operation: 'edit_job' as const, interface_id: route.id, job_id: job, change: { action, fields: values } } as any;
    return editJob(manager, who, set.settings, command, (await editJob(manager, who, set.settings, command)).fingerprint);
  };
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
  return { runner, manager, tenantId, foreign, theirs, route, server, batch, spare, scheduler, night, actor, blind, set, instances, opts, save, create, change, stored, refused, one };
}

const INVALID = 'INTERFACE_COMMAND_INVALID', RIGHT = 'MODULE_RIGHT_REQUIRED';

async function places() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-private');
    await w.refused(() => w.create({ runner_label: 'Cron' }), INVALID, 'bindings.0.jobs.0.runner_label');
    await w.refused(() => w.create({ runner_asset_id: w.theirs }), INVALID, 'runner_asset_id');
    await w.refused(() => w.create({ runner_asset_id: w.batch, runner_instance_id: w.night }), INVALID, 'bindings.0.jobs.0.runner_asset_id');
    await w.refused(() => w.create({ runner_instance_id: w.batch }), INVALID, 'runner_instance_id');
    // The right comes first: an unknown server is not told from a known one.
    for (const id of [w.batch, w.theirs]) await w.refused(() => w.create({ runner_asset_id: id }, w.blind), RIGHT);

    const created = await w.create({ runner_asset_id: w.batch });
    const flow = created!.usages[0].id, job = created!.usages[0].jobs[0].id;
    assert.deepEqual(await w.stored(job), { name: 'Nightly', deployment: null, server: w.batch, notes: null });

    // Without the right: the other values change beside the server, which stays, and the flow keeps its job.
    await w.change(job, { notes: 'Checked' }, w.blind);
    await w.save({ operation: 'update_binding', interface_binding_id: flow, status: 'deprecated' }, w.blind);
    await w.save({ operation: 'update_binding', interface_binding_id: flow, jobs: [{ id: job }, { name: 'Weekly' }] }, w.blind);
    await w.save({ operation: 'update_binding', interface_binding_id: flow, jobs: [{ id: job }] }, w.blind);
    assert.deepEqual(await w.stored(job), { name: 'Nightly', deployment: null, server: w.batch, notes: 'Checked' });
    for (const values of [{ runner_asset_id: null }, { runner_asset_id: w.spare }, { runner_instance_id: w.night }]) {
      for (const action of ['update', 'rename'] as const) await w.refused(() => w.change(job, values, w.blind, action), RIGHT);
    }
    for (const command of [{ operation: 'delete_instance', interface_instance_id: created!.id }, { operation: 'delete_binding', interface_binding_id: flow },
      { operation: 'update_binding', interface_binding_id: flow, jobs: [] }]) {
      await w.refused(() => w.save(command, w.blind), RIGHT);
      await w.refused(() => w.instances.preview(command, w.blind, { manager: w.manager }), RIGHT);
    }
    await w.refused(() => requireLinkScope(w.manager, w.blind, [w.route.id], 'interface_id'), RIGHT);

    await w.refused(() => w.change(job, { runner_instance_id: w.night, runner_asset_id: w.batch }), INVALID, 'fields.runner_asset_id');
    await w.refused(() => w.change(job, { runner_asset_id: w.theirs }), INVALID, 'runner_asset_id');
    await w.change(job, { runner_asset_id: w.spare });
    assert.equal((await w.stored(job)).server, w.spare);
    // Any deployment of the workspace, not only the ends of the flow. One place replaces the other.
    await w.change(job, { runner_instance_id: w.night });
    assert.deepEqual(await w.stored(job), { name: 'Nightly', deployment: w.night, server: null, notes: 'Checked' });
    // No server any more: the right is no longer needed.
    await w.change(job, { runner_instance_id: null }, w.blind);
    assert.deepEqual(await w.stored(job), { name: 'Nightly', deployment: null, server: null, notes: 'Checked' });
    await requireLinkScope(w.manager, w.blind, [w.route.id], 'interface_id');
  });
}

async function reads() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-reads');
    const instance = await w.create({ runner_asset_id: w.batch });
    await w.save({ operation: 'create_binding', interface_instance_id: instance!.id, ...w.route.load, status: 'active', jobs: [{ name: 'Push', runner_instance_id: w.night }] });
    const editor = (actor: any) => readInstanceEditor(w.manager, actor, w.route.id, w.set.settings);
    const screen = async (usageReader: any) => (await w.set.crud.get(w.route.id, { include: 'instances' }, { manager: w.manager, usageReader })).instances[0].usages;
    const deployment = { kind: 'deployment', application_name: 'Scheduler', environment: 'prod', name: 'Night' };
    const of = (jobs: any[]) => jobs.map((job) => [job.runner_instance_id, job.runner_asset_id, job.runner_withheld]).sort();
    const jobsOf = (usages: any[]) => usages.flatMap((usage) => usage.jobs);
    const runners = (read: any) => Object.fromEntries(read.jobs.map((job: any) => [job.name, job.runner]));

    const full = await editor(w.actor);
    assert.deepEqual(of(full.jobs), [[null, w.batch, undefined], [w.night, null, undefined]].sort());
    const { Nightly, Push } = runners(full);
    assert.deepEqual([Nightly.kind, Nightly.name, Nightly.asset_reference], ['server', 'batch-01', 'AST-907']);
    for (const [key, value] of Object.entries(deployment)) assert.equal(Push[key], value, key);
    assert.deepEqual(of(jobsOf(await screen(w.actor))), of(full.jobs));

    const blind = await editor(w.blind), list = await screen(w.blind);
    for (const jobs of [blind.jobs, jobsOf(list)]) {
      assert.deepEqual(of(jobs), [[null, undefined, true], [w.night, null, undefined]].sort());
      assert.ok(!('runner_asset_id' in jobs.find((job: any) => job.name === 'Nightly')));
    }
    assert.deepEqual(runners(blind).Nightly, { kind: 'server', withheld: true });
    for (const text of [w.batch, 'batch-01', 'AST-907']) assert.ok(!JSON.stringify([blind, list]).includes(text), text);

    // The jobs offered while a name is typed: their place and the interfaces that use them, never their settings.
    await w.change(full.jobs.find((job: any) => job.name === 'Nightly')!.id, { source_addresses: 'sftp://secret' });
    const offered = async (query: Record<string, unknown>, actor: any = w.actor) => (await readJobChoices(w.manager, actor, query)).items;
    assert.deepEqual((await offered({ q: 'nIGHTly' })).map((job) => [job.name, job.runner?.kind, job.used_by.map((use) => use.interface_reference)]), [['Nightly', 'server', ['INT-7']]]);
    assert.deepEqual((await offered({ q: 'night' })).map((job) => job.name), ['Nightly', 'Push'], 'by the name of its deployment too');
    assert.deepEqual((await offered({ q: 'night' }, w.blind))[0].runner, { kind: 'server', withheld: true });
    assert.deepEqual((await offered({})).map((job) => job.name).sort(), ['Nightly', 'Push']);
    assert.doesNotMatch(JSON.stringify(await offered({})), /secret/);
    // Found by an interface that uses it and by its place too; the name of a server only by a person who may read it.
    const names = async (query: Record<string, unknown>, actor?: any) => (await offered(query, actor)).map((job) => job.name);
    assert.deepEqual((await names({ q: 'int-7' })).sort(), ['Nightly', 'Push']);
    assert.deepEqual(await names({ q: 'INT-70' }), []);
    assert.deepEqual(await names({ q: 'schedul' }), ['Push']);
    assert.deepEqual([await names({ q: 'batch-0' }), await names({ q: 'batch-0' }, w.blind)], [['Nightly'], []]);
    // The deployments of the box: a job of one of their flows, or that runs on one of them, comes first.
    const near = async (deployments: string) => (await offered({ deployments, environment: 'prod' })).map((job) => [job.name, job.related]);
    assert.deepEqual(await near(''), [['Nightly', false], ['Push', false]]);
    assert.deepEqual(await near(w.route.load.target_instance_id), [['Push', true], ['Nightly', false]]);
    assert.deepEqual(await near(w.route.extract.source_instance_id), [['Nightly', true], ['Push', false]]);
    assert.deepEqual(await near(w.night), [['Push', true], ['Nightly', false]]);
    assert.deepEqual((await names({ q: 'nightly', deployments: w.night })), ['Nightly']);
    // The environments of its flows, for a job without a place only.
    const nightly = full.jobs.find((job: any) => job.name === 'Nightly')!.id;
    await w.change(nightly, { runner_asset_id: null });
    assert.deepEqual((await offered({})).map((job) => [job.name, job.environments]), [['Nightly', ['prod']], ['Push', []]]);
    await w.refused(() => offered({ deployments: 'x' }), 'INTERFACE_QUERY_INVALID', 'deployments');
    await w.refused(() => offered({ q: ['a'] }), 'INTERFACE_QUERY_INVALID', 'q');
    await w.refused(() => offered({}, { ...w.actor, permissions: {} }), RIGHT);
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
    const first = (await w.create({ runner_asset_id: w.batch }))!.usages[0].jobs[0].id;
    await refusal(usage);
    // A second flow of the same interface: still one interface.
    const second = (await w.save({ operation: 'create_instance', interface_id: w.route.id, environment: 'prod', name: 'South',
      bindings: [{ ...w.route.extract, status: 'active', jobs: [{ name: 'Weekly', runner_asset_id: w.batch }] }] }))!.usages[0].jobs[0].id;
    await refusal(usage);
    await w.change(first, { runner_asset_id: null });
    await refusal(usage);
    await w.change(second, { runner_asset_id: null });
    assert.deepEqual(await remove(), { deleted: true });
  });
}

async function history() {
  await inRolledBackTransaction(async (runner) => {
    const w = await world(runner, 'runner-history');
    const job = (await w.create({ runner_asset_id: w.batch }))!.usages[0].jobs[0].id;
    await w.change(job, { runner_instance_id: w.night });
    const changes = async (permissions: Record<string, string>) => {
      const page = await new RecordHistoryService().list({ tenantId: w.tenantId, manager: w.manager, userId: w.actor.userId, isAdmin: false, permissions }, 'interfaces', w.route.id, { limit: 100 });
      return page.items.filter((item) => item.subject.kind === 'interface_job' && item.action === 'update')
        .map((item) => Object.fromEntries(item.changes.map(({ field, ...change }: any) => [field, change])));
    };
    const night = { environment: 'prod', name: 'Night', companies: null, shared: false, application: 'Scheduler' };
    const batch = { kind: 'asset', id: w.batch, label: 'batch-01', reference: 'AST-907' };
    assert.deepEqual(await changes({ applications: 'reader', infrastructure: 'reader' }),
      [{ runner_instance_id: { before: null, after: night }, runner_asset_id: { before: batch, after: null } }]);
    assert.deepEqual(await changes({ applications: 'reader' }),
      [{ runner_instance_id: { before: null, after: night }, runner_asset_id: { before: { hidden: true, kind: 'asset' }, after: null } }]);
  });
}

void runSpecs('interface-job-runner', [
  ['a place: set, replaced, cleared, both refused, another workspace, without the right', places],
  ['the reads name the server, or say it is withheld', reads],
  ['the deployments and servers offered', choices],
  ['a server a job runs on is not deleted', assetDeletion],
  ['the history names where the job runs', history],
]);
