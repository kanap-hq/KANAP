// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { editJob } from '../interface-job-editor';
import { InterfaceRouteChangeService } from '../interface-route-change';
import { editMessage } from '../interface-message-change';
import { readInstanceEditor } from '../interface-instance-editor';
import { seedRoute, services } from './interface-instance.fixtures';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';

// The jobs of the flows, as a person writes them: created, recalled, changed for every interface that has them,
// renamed for one interface only, linked to its messages, and deleted with the last flow that has them.

async function world(runner: QueryRunner, tag: string) {
  const manager = runner.manager;
  const tenantId = await seedTenant(runner, tag);
  const routes = [await seedRoute(runner, tenantId)];
  const [first] = routes;
  // A second interface between the same deployments.
  const [other] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
    SELECT tenant_id, 'Returns', 'Returns', source_application_id, target_application_id, data_category, integration_route_type, lifecycle FROM interfaces WHERE tenant_id = $1 AND id = $2 RETURNING id`, [tenantId, first.id]);
  await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id)
    SELECT tenant_id, $3, application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2`, [tenantId, first.id, other.id]);
  const [leg] = await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
    VALUES ($1, $2, 'extract', 'source', 'middleware', 'event', 'api', 'xml', 1) RETURNING id`, [tenantId, other.id]);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'admin', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'admin' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const { settings, crud } = services(manager);
  const instances = new InterfaceInstanceCommandsService(settings);
  const opts = { manager, treatments: true };
  const preview = (command: object) => instances.preview(command, actor, opts);
  const save = async (command: object) => instances.apply(command, actor, { ...opts, fingerprint: (await preview(command)).fingerprint });
  const place = first.extract.source_instance_id, hub = first.extract.target_instance_id;
  const flow = async (interface_id: string, name: string, cell: object, jobs: object[] = []) => {
    const made = (await save({ operation: 'create_instance', interface_id, environment: 'prod', name, bindings: [{ ...cell, status: 'active', jobs }] }))!;
    return made.usages[0].id as string;
  };
  const jobs = (id: string, list: object[]) => ({ operation: 'update_binding', interface_binding_id: id, jobs: list });
  const command = (interface_id: string, job_id: string, change: object) => ({ operation: 'edit_job', interface_id, job_id, change }) as any;
  const look = (interfaceId: string, job: string, change: object) => editJob(manager, actor, settings, command(interfaceId, job, change)) as Promise<any>;
  const change = async (interfaceId: string, job: string, value: object) =>
    editJob(manager, actor, settings, command(interfaceId, job, value), (await look(interfaceId, job, value)).fingerprint) as Promise<any>;
  /** The jobs of a flow, in order. */
  const of = async (id: string): Promise<any[]> => runner.query(`SELECT j.*, c.position FROM interface_binding_jobs c JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
    WHERE c.tenant_id = $1 AND c.binding_id = $2 ORDER BY c.position`, [tenantId, id]);
  const names = async (id: string) => (await of(id)).map((job) => job.name);
  const count = async (table: string) => (await runner.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [tenantId]))[0].n as number;
  const message = async (interfaceId: string, name: string): Promise<string> => (await runner.query(
    'INSERT INTO interface_mapping_sets (tenant_id, interface_id, name, is_default) VALUES ($1, $2, $3, false) RETURNING id', [tenantId, interfaceId, name]))[0].id;
  const history = (interfaceId: string): Promise<Array<{ table_name: string; action: string; record_id: string }>> => runner.query(
    `SELECT table_name, action, record_id FROM audit_log WHERE tenant_id = $1 AND parent_id = $2 AND table_name IN ('interface_jobs', 'interface_job_messages') ORDER BY created_at, table_name`, [tenantId, interfaceId]);
  /** Refused with `code`, nothing written. */
  const refused = async (run: () => Promise<unknown>, code: string, field?: string) => {
    const before = [await count('audit_log'), await count('interface_jobs')];
    await assert.rejects(underSavepoint(runner, run), (error: any) => {
      const body = error.getResponse?.() ?? {};
      assert.equal(body.code, code, error.message);
      if (field) assert.equal(body.params.field, field);
      return true;
    });
    assert.deepEqual([await count('audit_log'), await count('interface_jobs')], before);
  };
  return { runner, manager, tenantId, actor, settings, crud, first, second: { id: other.id as string, extract: { ...first.extract, interface_leg_id: leg.id as string } },
    place, hub, preview, save, flow, jobs, look, change, of, names, count, message, history, refused };
}
type World = Awaited<ReturnType<typeof world>>;
const inWorld = (tag: string, test: (w: World) => Promise<void>) => () => inRolledBackTransaction(async (runner) => test(await world(runner, tag)));

async function lists(w: World) {
  const flow = await w.flow(w.first.id, 'North', w.first.extract, [{ name: ' Nightly ', runner_instance_id: w.place, source_addresses: ' /a \n\n/b\n/a' }]);
  const [nightly] = await w.of(flow);
  // The first job of a flow takes the values of its leg; on a source it extracts.
  assert.deepEqual([nightly.name, nightly.source_addresses, nightly.roles, nightly.trigger_type, nightly.integration_pattern, nightly.data_format],
    ['Nightly', '/a\n/b', ['extract'], 'schedule', 'batch', 'json']);
  await w.save(w.jobs(flow, [{ id: nightly.id }, { name: 'Check', runner_instance_id: w.place }, { name: 'Loose' }]));
  assert.deepEqual((await w.of(flow)).map((job) => [job.name, job.trigger_type]), [['Nightly', 'schedule'], ['Check', null], ['Loose', null]], 'the next ones say nothing');
  const [, check, loose] = await w.of(flow);
  await w.save(w.jobs(flow, [{ id: loose.id }, { id: nightly.id }, { id: check.id }]));
  assert.deepEqual(await w.names(flow), ['Loose', 'Nightly', 'Check']);

  // A name and a place already taken are that job, whatever the case; a name without a place never is, but on its own flow.
  const second = await w.flow(w.second.id, 'North', w.second.extract, [{ name: 'NIGHTLY', runner_instance_id: w.place }, { name: 'loose' }]);
  const [shared, own] = await w.of(second);
  assert.equal(shared.id, nightly.id);
  assert.notEqual(own.id, loose.id);
  assert.equal(own.trigger_type, null);
  await w.save(w.jobs(second, [{ name: 'Nightly', runner_instance_id: w.place }, { name: 'Loose' }]));
  assert.deepEqual((await w.of(second)).map((job) => job.id), [shared.id, own.id], 'typed again, nothing changes');
  // Chosen in the list, a job without a place is shared.
  await w.save(w.jobs(second, [{ id: shared.id }, { id: loose.id }]));
  assert.deepEqual((await w.of(second)).map((job) => job.id), [nightly.id, loose.id]);

  await w.refused(() => w.preview(w.jobs(flow, [{ id: nightly.id }, { name: 'nightly', runner_instance_id: w.place }])), 'INTERFACE_JOB_TWICE');
  await w.refused(() => w.preview(w.jobs(flow, [{ name: 'Twice' }, { name: 'twice' }])), 'INTERFACE_JOB_TWICE');
  await w.refused(() => w.preview(w.jobs(flow, [{ name: 'Nightly', runner_instance_id: w.place, notes: 'Other' }])), 'INTERFACE_JOB_TAKEN');
  await w.refused(() => w.preview(w.jobs(flow, [{ id: w.place }])), 'INTERFACE_JOB_NOT_FOUND');
  await w.refused(() => w.preview(w.jobs(flow, [{ name: ' ' }])), 'INTERFACE_COMMAND_INVALID', 'jobs.0.name');
  await w.refused(() => w.preview(w.jobs(flow, [{ id: nightly.id, notes: 'x' }])), 'INTERFACE_COMMAND_INVALID', 'jobs.0.id');

  // Ten jobs and more: no limit.
  await w.save(w.jobs(flow, Array.from({ length: 40 }, (_, i) => ({ name: `Step ${i}` })).concat([{ id: nightly.id }, { id: check.id }, { id: loose.id }] as any)));
  assert.equal((await w.of(flow)).length, 43);
}

async function deletion(w: World) {
  const north = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Nightly', runner_instance_id: w.place, notes: 'Mind the gap' }]);
  const [{ id: job }] = await w.of(north);
  const south = await w.flow(w.second.id, 'South', w.second.extract, [{ id: job }]);
  const orders = await w.message(w.first.id, 'Orders');
  await w.change(w.first.id, job, { action: 'link', message_id: orders });

  // The other interface keeps the job, but this one loses its message link: that is asked.
  const left = await w.preview(w.jobs(north, []));
  assert.deepEqual([left.requires_confirmation, left.lost_jobs], [true, [{ id: job, name: 'Nightly', stays: true }]]);
  // Nothing linked, nothing lost: the other interface may leave it without a question.
  const free = await w.preview(w.jobs(south, []));
  assert.deepEqual([free.requires_confirmation, free.lost_jobs], [false, undefined]);
  await w.save(w.jobs(north, []));
  assert.deepEqual([await w.count('interface_jobs'), await w.count('interface_job_messages')], [1, 0]);
  assert.deepEqual((await w.history(w.first.id)).at(-1), { table_name: 'interface_job_messages', action: 'delete', record_id: orders });

  // The last flow that has it: its settings go with it, and that is asked too. An empty job goes in silence.
  const last = await w.preview(w.jobs(south, [{ name: 'Empty' }]));
  assert.deepEqual([last.requires_confirmation, last.lost_jobs?.map((one) => one.name)], [true, ['Nightly']]);
  await w.save(w.jobs(south, [{ name: 'Empty' }]));
  assert.deepEqual(await w.runner.query('SELECT name FROM interface_jobs WHERE tenant_id = $1', [w.tenantId]), [{ name: 'Empty' }]);
  assert.ok((await w.history(w.second.id)).some((entry) => entry.action === 'delete' && entry.record_id === job));
  assert.equal((await w.preview(w.jobs(south, []))).requires_confirmation, false);

  // The interface deleted: its jobs with it, never one another interface has.
  const west = await w.flow(w.first.id, 'West', w.first.extract, [{ name: 'Shared' }, { name: 'Private', notes: 'Mine' }]);
  const [shared] = await w.of(west);
  await w.save(w.jobs(south, [{ id: shared.id }]));
  await w.crud.delete(w.first.id, w.actor.userId, { manager: w.manager, usageReader: w.actor, deleteRelatedBindings: true } as any);
  assert.deepEqual(await w.runner.query('SELECT name FROM interface_jobs WHERE tenant_id = $1', [w.tenantId]), [{ name: 'Shared' }]);
}

async function routeChange(w: World) {
  const flow = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Nightly', notes: 'Mine' }, { name: 'Empty' }, { name: 'Shared', notes: 'Ours' }]);
  const [, , shared] = await w.of(flow);
  await w.flow(w.second.id, 'South', w.second.extract, [{ id: shared.id }]);
  // A field written with the route it already has: the jobs do not stand in the way.
  await w.crud.update(w.first.id, { integration_route_type: 'via_middleware' }, w.tenantId, w.actor.userId, { manager: w.manager });
  const route = new InterfaceRouteChangeService();
  const command = { interface_id: w.first.id, integration_route_type: 'direct' };
  const preview = await route.preview(command, w.actor, { manager: w.manager });
  assert.deepEqual([preview.requires_confirmation, preview.lost_jobs?.map((job) => job.name)], [true, ['Nightly']], 'a job another interface has is not lost');
  await route.apply(command, w.actor, { manager: w.manager, fingerprint: preview.fingerprint });
  assert.deepEqual(await w.runner.query('SELECT name FROM interface_jobs WHERE tenant_id = $1', [w.tenantId]), [{ name: 'Shared' }]);
  assert.deepEqual((await w.history(w.first.id)).filter((entry) => entry.action === 'delete').length, 2);
}

async function updates(w: World) {
  const north = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Nightly', runner_instance_id: w.place }]);
  const [{ id: job }] = await w.of(north);
  const south = await w.flow(w.second.id, 'South', w.second.extract, [{ id: job }, { name: 'Check', runner_instance_id: w.place }]);
  const shown = await w.look(w.first.id, job, { action: 'update', fields: { source_addresses: '/one\n/two' } });
  assert.deepEqual([shown.effect, shown.used_by.length], ['update', 2]);
  await w.refused(() => editJob(w.manager, w.actor, w.settings, { operation: 'edit_job', interface_id: w.first.id, job_id: job,
    change: { action: 'update', fields: { source_addresses: '/three' } } } as any, shown.fingerprint), 'INTERFACE_CHANGE_PREVIEW_CHANGED');
  await w.change(w.first.id, job, { action: 'update', fields: { source_addresses: '/one\n/two', name: 'Nightly run', roles: ['load', 'extract'] } });
  for (const flow of [north, south]) {
    const [first] = await w.of(flow);
    assert.deepEqual([first.id, first.name, first.source_addresses, first.roles], [job, 'Nightly run', '/one\n/two', ['extract', 'load']], 'every interface that has it');
  }
  for (const id of [w.first.id, w.second.id]) assert.ok((await w.history(id)).some((entry) => entry.table_name === 'interface_jobs' && entry.action === 'update'), 'said in the history of each');

  await w.refused(() => w.look(w.first.id, job, { action: 'update', fields: { name: 'check' } }), 'INTERFACE_JOB_TAKEN');
  await w.refused(() => w.look(w.first.id, job, { action: 'update', fields: { name: null } }), 'INTERFACE_COMMAND_INVALID', 'fields.name');
  await w.refused(() => w.look(w.first.id, job, { action: 'update', fields: { status: 'active' } }), 'INTERFACE_COMMAND_INVALID', 'fields.status');
  await w.refused(() => w.look(w.first.id, job, { action: 'update', fields: { data_format: 'papyrus' } }), 'catalog_value_unknown');
  const [, check] = await w.of(south);
  await w.refused(() => w.look(w.first.id, check.id, { action: 'update', fields: { notes: 'x' } }), 'INTERFACE_JOB_NOT_FOUND');
  // A code retired from the lists stays on the job that holds it, and no other job takes it.
  await w.runner.query("UPDATE interface_jobs SET data_format = 'punched_card' WHERE tenant_id = $1 AND id = $2", [w.tenantId, job]);
  await w.change(w.first.id, job, { action: 'update', fields: { data_format: 'punched_card', notes: 'Kept' } });
  assert.deepEqual((await w.of(north)).map((one) => [one.data_format, one.notes]), [['punched_card', 'Kept']]);
  await w.refused(() => w.look(w.second.id, check.id, { action: 'update', fields: { data_format: 'punched_card' } }), 'catalog_value_unknown');
  // Nothing changed: nothing written.
  const entries = await w.count('audit_log');
  assert.equal((await w.change(w.first.id, job, { action: 'update', fields: { notes: ' Kept ' } })).effect, 'none');
  assert.equal(await w.count('audit_log'), entries);
}

async function renames(w: World) {
  const north = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Before' }, { name: 'Nightly', runner_instance_id: w.place, notes: 'Two sites' }]);
  const loadFlow = await w.flow(w.first.id, 'Load', w.first.load);
  const [, { id: job }] = await w.of(north);
  await w.save(w.jobs(loadFlow, [{ id: job }]));
  // Alone in its interface, the job is changed in place.
  assert.equal((await w.change(w.first.id, job, { action: 'rename', fields: { name: 'Nightly run' } })).effect, 'update');
  assert.deepEqual([(await w.of(north))[1].id, await w.names(loadFlow)], [job, ['Nightly run']]);

  // Shared, this interface takes its own, with the same settings, the same rank and its message links; the other keeps the old one.
  const south = await w.flow(w.second.id, 'South', w.second.extract, [{ id: job }]);
  const [mine, theirs] = [await w.message(w.first.id, 'Orders'), await w.message(w.second.id, 'Returns')];
  await w.change(w.first.id, job, { action: 'link', message_id: mine });
  await w.change(w.second.id, job, { action: 'link', message_id: theirs });
  // The case alone, at a place others share: the same job, whose name is theirs too.
  assert.equal((await w.look(w.first.id, job, { action: 'rename', fields: { name: 'NIGHTLY RUN' } })).effect, 'none');
  const own = await w.change(w.first.id, job, { action: 'rename', fields: { name: 'Evening', runner_instance_id: w.hub } });
  assert.equal(own.effect, 'own');
  // Its history says what changed, before and after, as on a job of its own.
  const [entry] = await w.runner.query("SELECT action, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_jobs' AND record_id = $2", [w.tenantId, own.job_id]);
  assert.deepEqual([entry.action, entry.before_json.name, entry.after_json.name, entry.before_json.runner_instance_id, entry.after_json.runner_instance_id],
    ['update', 'Nightly run', 'Evening', w.place, w.hub]);
  const [before, evening] = await w.of(north);
  assert.deepEqual([before.name, evening.id, evening.name, evening.runner_instance_id, evening.notes, evening.position], ['Before', own.job_id, 'Evening', w.hub, 'Two sites', 1]);
  assert.deepEqual([(await w.of(loadFlow)).map((one) => one.id), (await w.of(south)).map((one) => [one.id, one.name])], [[own.job_id], [[job, 'Nightly run']]]);
  assert.deepEqual(await w.runner.query('SELECT job_id, mapping_set_id FROM interface_job_messages WHERE tenant_id = $1 ORDER BY interface_id = $2 DESC', [w.tenantId, w.first.id]),
    [{ job_id: own.job_id, mapping_set_id: mine }, { job_id: job, mapping_set_id: theirs }]);

  // A name and a place another job has: that job, and what is lost is said.
  const back = await w.look(w.first.id, own.job_id, { action: 'rename', fields: { name: 'nightly RUN', runner_instance_id: w.place } });
  assert.deepEqual([back.effect, back.job_id, back.lost_jobs], ['recall', job, [{ id: own.job_id, name: 'Evening' }]]);
  await w.change(w.first.id, own.job_id, { action: 'rename', fields: { name: 'nightly RUN', runner_instance_id: w.place } });
  assert.deepEqual([(await w.of(north))[1].id, (await w.of(loadFlow))[0].id, await w.count('interface_jobs')], [job, job, 2]);
  // Already in the list of a flow: refused.
  await w.save(w.jobs(north, [{ id: before.id }, { id: job }, { name: 'Extra', runner_instance_id: w.place }]));
  await w.refused(() => w.look(w.first.id, job, { action: 'rename', fields: { name: 'Extra' } }), 'INTERFACE_JOB_TWICE');
  // The name of a job without a place never recalls another.
  const loose = await w.flow(w.second.id, 'Loose', w.second.extract, [{ name: 'Other' }]);
  const [{ id: other }] = await w.of(loose);
  assert.equal((await w.change(w.second.id, other, { action: 'rename', fields: { name: 'Before' } })).effect, 'update');
}

async function copyForOneFlow(w: World) {
  const north = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Before' }, { name: 'Nightly', runner_instance_id: w.place, notes: 'Two sites', roles: ['load'] }]);
  const [before, { id: job }] = await w.of(north);
  const load = await w.flow(w.first.id, 'Load', w.first.load, [{ id: job }]);
  const mine = await w.message(w.first.id, 'Orders');
  await w.change(w.first.id, job, { action: 'link', message_id: mine });
  // One flow of the interface parts from the others: its own job, same rank, settings and messages. The other flow keeps the first one.
  const command = w.jobs(north, [{ id: before.id }, { from: job, name: 'Evening' }]);
  assert.equal((await w.preview(command)).lost_jobs, undefined);
  await w.save(command);
  const [, evening] = await w.of(north);
  assert.deepEqual([evening.name, evening.runner_instance_id, evening.notes, evening.roles], ['Evening', w.place, 'Two sites', ['load']]);
  assert.deepEqual([evening.id !== job, (await w.of(load)).map((one) => one.id)], [true, [job]]);
  assert.deepEqual((await w.runner.query('SELECT job_id FROM interface_job_messages WHERE tenant_id = $1 AND mapping_set_id = $2', [w.tenantId, mine])).map((row: any) => row.job_id).sort(), [job, evening.id].sort());
  assert.equal((await w.history(w.first.id)).filter((row) => row.table_name === 'interface_job_messages' && row.action === 'create').length, 2);
  // The only flow that has it: the copy keeps all it held, nothing is lost.
  assert.equal((await w.preview(w.jobs(north, [{ id: before.id }, { from: evening.id, name: 'Night' }]))).lost_jobs, undefined);
  // A name and a place taken: that job, as anywhere.
  await w.save(w.jobs(north, [{ from: evening.id, name: 'nightly' }]));
  assert.deepEqual((await w.of(north)).map((one) => one.id), [job]);
  await w.refused(() => w.preview(w.jobs(north, [{ from: evening.id, name: 'Gone' }])), 'INTERFACE_JOB_NOT_FOUND');
  await w.refused(() => w.preview(w.jobs(north, [{ from: 'x', name: 'Bad' }])), 'INTERFACE_COMMAND_INVALID', 'jobs.0.from');
}

async function messages(w: World) {
  const north = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Nightly' }]);
  const [{ id: job }] = await w.of(north);
  await w.flow(w.second.id, 'South', w.second.extract, [{ id: job }]);
  const [orders, elsewhere] = [await w.message(w.first.id, 'Orders'), await w.message(w.second.id, 'Returns')];
  assert.equal(await w.count('interface_job_messages'), 0, 'nothing is ever linked by itself');
  await w.refused(() => w.look(w.first.id, job, { action: 'link', message_id: elsewhere }), 'INTERFACE_COMMAND_INVALID', 'message_id');
  await w.change(w.first.id, job, { action: 'link', message_id: orders });
  await w.change(w.first.id, job, { action: 'link', message_id: orders });
  await w.change(w.second.id, job, { action: 'link', message_id: elsewhere });
  assert.deepEqual((await w.history(w.first.id)).filter((entry) => entry.table_name === 'interface_job_messages'), [{ table_name: 'interface_job_messages', action: 'create', record_id: orders }]);
  const editor = await readInstanceEditor(w.manager, w.actor, w.first.id, w.settings);
  assert.deepEqual(editor.jobs.map((one: any) => [one.id, one.message_ids]), [[job, [orders]]], 'the messages of this interface only');
  await w.change(w.first.id, job, { action: 'unlink', message_id: orders });
  assert.deepEqual(await w.runner.query('SELECT mapping_set_id FROM interface_job_messages WHERE tenant_id = $1', [w.tenantId]), [{ mapping_set_id: elsewhere }]);
}

async function otherWorkspace(w: World) {
  const north = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Nightly', runner_instance_id: w.place }]);
  const [{ id: job }] = await w.of(north);
  const their = await world(w.runner, 'jobs-other');
  const flow = await their.flow(their.first.id, 'North', their.first.extract, [{ name: 'Nightly' }]);
  await their.refused(() => their.preview(their.jobs(flow, [{ id: job }])), 'INTERFACE_JOB_NOT_FOUND');
  await their.refused(() => their.look(their.first.id, job, { action: 'update', fields: { notes: 'x' } }), 'INTERFACE_JOB_NOT_FOUND');
  await their.refused(() => their.look(w.first.id, job, { action: 'update', fields: { notes: 'x' } }), 'INTERFACE_JOB_NOT_FOUND');
  await their.refused(() => their.preview(their.jobs(flow, [{ name: 'X', runner_instance_id: w.place }])), 'INTERFACE_COMMAND_INVALID', 'runner_instance_id');
  await setCurrentTenant(w.runner, w.tenantId);
  assert.deepEqual((await w.of(north)).map((one) => [one.id, one.notes]), [[job, null]]);
}

/** Without a place, a name says nothing: only what the command says is the same job is one. */
async function newOnSeveralFlows(w: World) {
  const create = (extract: object, load: object) => ({ operation: 'create_instance', interface_id: w.first.id, environment: 'prod', name: 'New',
    bindings: [{ ...w.first.extract, status: 'active', jobs: [extract] }, { ...w.first.load, status: 'active', jobs: [load] }] });
  const made = async (extract: object, load: object) => underSavepoint(w.runner, async () => {
    const { usages } = (await w.save(create(extract, load)))!;
    return Promise.all([w.first.extract, w.first.load].map(async (cell) => (await w.of(usages.find((usage) => usage.interface_leg_id === cell.interface_leg_id)!.id))[0]));
  });
  const [read, write] = await made({ name: 'Import', source_addresses: '/a' }, { name: 'Import', source_addresses: '/b' });
  assert.deepEqual([read.id === write.id, read.source_addresses, write.source_addresses, read.roles, write.roles], [false, '/a', '/b', ['extract'], ['load']]);
  const south = await made({ name: 'Export', key: 'a' }, { name: 'Export', key: 'a' });
  assert.equal(south[0].id, south[1].id, 'said to be the same');
  const placed = { name: 'Placed', runner_instance_id: w.place };
  const west = await made(placed, placed);
  assert.equal(west[0].id, west[1].id, 'a name and a place are one job');
  await w.refused(() => w.preview(create({ name: 'X', key: 1 }, { name: 'X' })), 'INTERFACE_COMMAND_INVALID', 'bindings.0.jobs.0.key');
}

/** A role chosen by hand is a setting: it does not go in silence. A message deleted says which jobs it leaves. */
async function rolesAndMessages(w: World) {
  const flow = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Plain' }, { name: 'Chosen', roles: ['transform'] }]);
  assert.deepEqual((await w.preview(w.jobs(flow, []))).lost_jobs?.map((job) => job.name), ['Chosen']);
  const [plain] = await w.of(flow);
  const { mappings } = services(w.manager);
  const drop = async (name: string, run: (id: string) => Promise<unknown>) => {
    const id = await w.message(w.first.id, name);
    await w.change(w.first.id, plain.id, { action: 'link', message_id: id });
    await run(id);
    assert.ok((await w.history(w.first.id)).some((entry) => entry.table_name === 'interface_job_messages' && entry.action === 'delete' && entry.record_id === id), name);
  };
  await drop('Orders', async (message_id) => {
    const command = { operation: 'edit_message', interface_id: w.first.id, change: { action: 'delete', message_id } } as any;
    const { fingerprint } = await editMessage(w.manager, w.actor, mappings, command);
    await editMessage(w.manager, w.actor, mappings, command, fingerprint);
  });
  await drop('Returns', async (id) => {
    await mappings.createGroup(id, { title: 'Reasons' }, w.actor.userId, { manager: w.manager });
    await mappings.deleteSet(id, w.actor.userId, { manager: w.manager });
    const logged = await w.runner.query(`SELECT before_json->>'title' AS title FROM audit_log WHERE tenant_id = $1 AND parent_id = $2
      AND table_name = 'interface_mapping_groups' AND action = 'delete'`, [w.tenantId, w.first.id]);
    assert.deepEqual(logged, [{ title: 'Reasons' }], 'the groups people added are named too');
  });
}

/** A server the person may not read: its jobs are recalled and left freely, but none goes for good nor is told by its name. */
async function hiddenServer(w: World) {
  const [server] = await w.runner.query("INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'SRV-HIDDEN', 'vm', 'prod') RETURNING id", [w.tenantId]);
  const north = await w.flow(w.first.id, 'North', w.first.extract, [{ name: 'Nightly', runner_asset_id: server.id }, { name: 'Peer', runner_asset_id: server.id }]);
  const south = await w.flow(w.second.id, 'South', w.second.extract);
  const [{ id: job }] = await w.of(north);
  const person = await seedPerson(w.runner, w.tenantId, { first: 'Bo', last: 'Blind' }, { applications: 'member' });
  const blind = { tenantId: w.tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const instances = new InterfaceInstanceCommandsService(w.settings);
  const opts = { manager: w.manager, treatments: true };
  const save = async (command: object) => instances.apply(command, blind, { ...opts, fingerprint: (await instances.preview(command, blind, opts)).fingerprint });
  await save(w.jobs(south, [{ id: job }]));
  await save(w.jobs(south, []));
  const forbidden = (run: () => Promise<unknown>) => assert.rejects(underSavepoint(w.runner, run), (error: any) => {
    assert.equal(error.getStatus(), 403);
    assert.ok(!JSON.stringify(error.getResponse()).match(/Peer|SRV-HIDDEN/));
    return true;
  });
  await forbidden(() => save(w.jobs(north, [])));
  await forbidden(() => editJob(w.manager, blind, w.settings, { operation: 'edit_job', interface_id: w.first.id, job_id: job, change: { action: 'update', fields: { name: 'peer' } } } as any));
  await editJob(w.manager, blind, w.settings, { operation: 'edit_job', interface_id: w.first.id, job_id: job, change: { action: 'update', fields: { notes: 'Seen' } } } as any);
}

void runSpecs('interface jobs', [
  ['the list of a flow: created, recalled, ordered, twice, taken, without limit', inWorld('jobs-lists', lists)],
  ['a job goes with the last flow that has it, and what is lost is asked', inWorld('jobs-gone', deletion)],
  ['a new route type: the jobs that go are named', inWorld('jobs-route', routeChange)],
  ['a setting changes for every interface that has the job', inWorld('jobs-update', updates)],
  ['a name or a place changes for one interface', inWorld('jobs-rename', renames)],
  ['one flow of an interface parts from the others with a copy', inWorld('jobs-copy', copyForOneFlow)],
  ['the same new name on several flows', inWorld('jobs-new', newOnSeveralFlows)],
  ['a role chosen by hand, a message deleted', inWorld('jobs-roles', rolesAndMessages)],
  ['a server the person may not read', inWorld('jobs-hidden', hiddenServer)],
  ['messages are linked by hand, in one interface', inWorld('jobs-messages', messages)],
  ['the jobs of another workspace', inWorld('jobs-tenant', otherWorkspace)],
]);
