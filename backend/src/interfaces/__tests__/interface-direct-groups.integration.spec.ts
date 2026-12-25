// @database-spec
import { giveJob } from './interface-jobs.fixtures';
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceChangesService } from '../../interface-changes/interface-changes.service';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { readFlow } from '../interface-flow-editor';
import { IsolatedInterfaceEditor } from '../isolated-interface-editor';
import { editorFixture } from './interface-editor.fixtures';
import { services } from './interface-instance.fixtures';
import { setCurrentTenant } from './interface-seed-helpers';
import { reference } from './interface-usage-reference';

type Pair = { source_application_id: string; target_application_id: string };
const refused = { status: 400, response: { code: 'INTERFACE_FLOW_INVALID' } };
const pair = (source_application_id: string, target_application_id: string): Pair => ({ source_application_id, target_application_id });
const ends = (leg: { source_application_id: string | null; target_application_id: string | null }) =>
  [leg.source_application_id, leg.target_application_id];

/** The routes of the screen on an interface with one direct leg from Records to Laboratory, bound in production. */
async function setup(runner: QueryRunner, tag: string) {
  const { tenantId, app, add, flush, intf, deploy } = await reference(runner, tag);
  const person = await seedPerson(runner, tenantId, { first: 'Alex', last: 'Editor' }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const records = app('Records'), lab = app('Laboratory'), pharmacy = app('Pharmacy'), imaging = app('Imaging');
  const scheduler = app('Scheduler');
  const interface_id = intf(61, 'Movements', records, lab, 'direct');
  const direct = (target_application_id: string, order_index: number) => add('interface_legs', { interface_id, leg_type: 'direct',
    from_role: 'source', to_role: 'target', source_application_id: records, target_application_id, order_index,
    trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch', data_format: 'json' });
  const stored = direct(lab, 4);
  const manager = runner.manager;
  const { settings } = services(manager);
  const changes = new InterfaceChangesService(new InterfaceInstanceCommandsService(settings), null!, null!,
    new IsolatedInterfaceEditor(settings));
  const preview = (command: object) => underSavepoint(runner, () =>
    changes.preview({ command }, actor, { manager }) as Promise<{ fingerprint: string }>);
  const apply = (command: object, fingerprint: string) => underSavepoint(runner, () =>
    changes.apply({ command, fingerprint }, actor, { manager }));
  const save = async (command: object) => apply(command, (await preview(command)).fingerprint);
  const command = ([first, ...also]: Pair[], more: object = {}) => ({ operation: 'edit_flow', interface_id, leg_id: null,
    leg_type: 'direct', flow_label: null, from_relay_id: null, to_relay_id: null, input_ids: [], ...first,
    ...(also.length ? { also } : {}), ...more });
  const flow = () => readFlow(manager, actor, interface_id);
  const header = async () => (await manager.query(`SELECT source_application_id, target_application_id, integration_route_type
    FROM interfaces WHERE tenant_id = $1 AND id = $2`, [tenantId, interface_id]))[0];
  const history = (table: string): Promise<Array<{ record_id: string; user_id: string; source_ref: string; before_json: any; after_json: any }>> =>
    manager.query('SELECT * FROM audit_log WHERE tenant_id = $1 AND table_name = $2', [tenantId, table]);
  return { tenantId, actor, manager, add, flush, app, deploy, records, lab, pharmacy, imaging, scheduler, interface_id, direct, stored,
    preview, apply, save, command, flow, header, history };
}

async function threeSources(runner: QueryRunner) {
  const { flush, app, records, pharmacy, imaging, interface_id, stored, save, command, flow, header, history } = await setup(runner, 'groups-in');
  const billing = app('Billing');
  await flush();
  const before = await flow();
  const settings = { trigger_type: 'event_based', data_format: 'csv', job_name: 'Nightly' };
  await save(command([pair(records, pharmacy), pair(imaging, pharmacy), pair(billing, pharmacy)], { flow_label: ' Orders ', ...settings }));
  const after = await flow();
  const added = after.legs.filter(l => l.id !== stored).sort((a, b) => a.order_index - b.order_index);
  assert.deepEqual(added.map(ends), [[records, pharmacy], [imaging, pharmacy], [billing, pharmacy]]);
  assert.deepEqual(added.map(l => l.order_index), [5, 6, 7]);
  for (const leg of added) {
    assert.deepEqual([leg.leg_type, leg.from_role, leg.to_role, leg.flow_label, leg.trigger_type, leg.integration_pattern, leg.data_format, leg.job_name],
      ['direct', 'source', 'target', 'Orders', 'event_based', added[0].integration_pattern, 'csv', 'Nightly']);
  }
  assert.deepEqual(after.legs.find(l => l.id === stored), before.legs[0], 'the stored leg stays as it was');
  assert.equal(after.deliveries.filter(d => d.route === 'direct').length, 4);
  assert.deepEqual(await header(), { source_application_id: null, target_application_id: null, integration_route_type: 'direct' });
  const entries = await history('interface_legs');
  assert.equal(entries.length, 1, 'one entry for the whole command');
  assert.equal(entries[0].record_id, interface_id);
  assert.deepEqual(entries[0].before_json.map((l: { id: string }) => l.id), [stored]);
  assert.deepEqual(entries[0].after_json.map((l: { id: string }) => l.id).sort(), after.legs.map(l => l.id).sort());
}

async function threeTargets(runner: QueryRunner) {
  const { flush, app, records, pharmacy, imaging, stored, save, command, flow, header } = await setup(runner, 'groups-out');
  const billing = app('Billing');
  await flush();
  await save(command([pair(records, pharmacy), pair(records, imaging), pair(records, billing)]));
  assert.deepEqual((await flow()).legs.filter(l => l.id !== stored).sort((a, b) => a.order_index - b.order_index).map(ends),
    [[records, pharmacy], [records, imaging], [records, billing]]);
  assert.deepEqual(await header(), { source_application_id: records, target_application_id: null, integration_route_type: 'direct' },
    'the common source stays in the header');
}

async function commonTarget(runner: QueryRunner) {
  const { flush, lab, pharmacy, imaging, save, command, header } = await setup(runner, 'groups-target');
  await flush();
  await save(command([pair(pharmacy, lab), pair(imaging, lab)]));
  assert.deepEqual(await header(), { source_application_id: null, target_application_id: lab, integration_route_type: 'direct' });
}

async function duplicates(runner: QueryRunner) {
  const { flush, records, lab, pharmacy, imaging, preview, save, command, flow } = await setup(runner, 'groups-twice');
  await flush();
  const before = await flow();
  await assert.rejects(preview(command([pair(records, pharmacy), pair(records, pharmacy)])), refused, 'the first pair again');
  await assert.rejects(preview(command([pair(records, pharmacy), pair(records, imaging), pair(records, imaging.toUpperCase())])), refused, 'an extra pair again');
  await assert.rejects(preview(command([pair(records, pharmacy), pair(records, lab)])), refused, 'an extra pair already stored');
  await assert.rejects(preview(command([pair(records, lab), pair(records, pharmacy)])), refused, 'the first pair already stored');
  assert.deepEqual(await flow(), before);
  await save(command([pair(records, pharmacy), pair(records, lab)], { flow_label: 'Invoices' }));
  assert.equal((await flow()).legs.length, 3, 'another label makes another transfer');
}

async function onlyNewDirects(runner: QueryRunner) {
  const { add, flush, records, lab, pharmacy, imaging, stored, preview, command, flow } = await setup(runner, 'groups-refused');
  const hub = add('applications', { name: 'Hub', etl_enabled: true });
  await flush();
  const before = await flow();
  const also = [pair(records, imaging)];
  await assert.rejects(preview(command([pair(records, lab)], { leg_id: stored, also })), refused, 'an edit');
  await assert.rejects(preview(command([pair(records, pharmacy)], { leg_type: 'load', source_application_id: null, from_relay_id: hub, also })), refused, 'a load');
  await assert.rejects(preview(command([pair(records, pharmacy)], { leg_type: 'extract', target_application_id: null, to_relay_id: hub, also })), refused, 'an extract');
  for (const wrong of [[], Array.from({ length: 51 }, () => also[0]), [{ ...also[0], job_name: 'Other' }], [{ source_application_id: records }],
    [{ ...also[0], target_application_id: null }]]) {
    await assert.rejects(preview(command([pair(records, pharmacy)], { also: wrong })), { status: 400 }, 'a malformed list');
  }
  assert.deepEqual(await flow(), before);
}

async function otherTenant(runner: QueryRunner) {
  const foreign = await reference(runner, 'groups-foreign');
  const stranger = foreign.app('Stranger');
  await foreign.flush();
  const { tenantId, flush, records, pharmacy, preview, command, flow } = await setup(runner, 'groups-own');
  await flush();
  await setCurrentTenant(runner, tenantId);
  await assert.rejects(preview(command([pair(records, pharmacy), pair(records, stranger)])), refused);
  await assert.rejects(preview(command([pair(records, pharmacy), pair(stranger, pharmacy)])), refused);
  assert.equal((await flow()).legs.length, 1);
}

async function stale(runner: QueryRunner) {
  const { flush, records, pharmacy, imaging, preview, apply, save, command, flow } = await setup(runner, 'groups-stale');
  await flush();
  const changed = { status: 409, response: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' } };
  const both = command([pair(records, pharmacy), pair(records, imaging)]);
  const { fingerprint } = await preview(both);
  await assert.rejects(apply(command([pair(records, pharmacy)]), fingerprint), changed, 'without the extra pair');
  await assert.rejects(apply(command([pair(records, pharmacy), pair(imaging, pharmacy)]), fingerprint), changed, 'with another extra pair');
  await save(command([pair(records, pharmacy)], { flow_label: 'Meanwhile' }));
  await assert.rejects(apply(both, fingerprint), changed, 'after another change');
  assert.equal((await flow()).legs.length, 2);
}

/** The dialog of a direct transfer to three targets writes the job once: one job for the three flows. */
async function oneJob(runner: QueryRunner) {
  const { tenantId, actor, manager, add, flush, deploy, records, lab, pharmacy, imaging, scheduler, interface_id, direct, stored,
    preview, apply, save, history } = await setup(runner, 'groups-job');
  const legs = [stored, direct(pharmacy, 5), direct(imaging, 6)];
  const source = deploy(records), jobRunner = deploy(scheduler);
  const targets = [lab, pharmacy, imaging].map(application => deploy(application));
  const instance = (environment: string) => add('interface_instances', { interface_id, environment, lifecycle: 'active' });
  const prod = instance('prod'), qa = instance('qa');
  const bind = (interface_instance_id: string, environment: string, i: number) => add('interface_bindings', { interface_id, interface_instance_id,
    environment, interface_leg_id: legs[i], source_instance_id: source, target_instance_id: targets[i], status: 'active' });
  const usages = legs.map((_, i) => bind(prod, 'prod', i));
  const other = bind(qa, 'qa', 0);
  await flush();
  const own = await giveJob(runner, tenantId, usages[2], { name: 'Courier', notes: 'Own' });
  const read = async (): Promise<Array<{ status: string; jobs: string[] }>> => {
    const rows = await manager.query(`SELECT b.id, b.status, ARRAY(SELECT x.job_id::text FROM interface_binding_jobs x
        WHERE x.tenant_id = b.tenant_id AND x.binding_id = b.id ORDER BY x.position) AS jobs
      FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = $2`, [tenantId, interface_id]);
    return [...usages, other].map(id => { const { status, jobs } = rows.find((row: { id: string }) => row.id === id); return { status, jobs }; });
  };
  const jobRows = () => manager.query('SELECT id, name, runner_instance_id, notes FROM interface_jobs WHERE tenant_id = $1 ORDER BY name', [tenantId]);
  const edit = (bindings: object[]) => ({ operation: 'edit_instance', change: { operation: 'update_bindings', interface_instance_id: prod, bindings } });
  const job = { name: 'Movements nightly', runner_instance_id: jobRunner, trigger_type: 'scheduled' };
  const before = await read();
  assert.deepEqual(before.map((row) => row.jobs), [[], [], [own], []]);

  const stranger = edit([{ interface_binding_id: usages[0], jobs: [job] }, { interface_binding_id: other, jobs: [job] }]);
  await assert.rejects(preview(stranger), { status: 404, response: { code: 'INTERFACE_BINDING_NOT_FOUND', message: 'Binding not found' } });
  assert.deepEqual(await read(), before);

  // Each destination keeps the jobs of its own after the common one.
  const command = edit(usages.map((interface_binding_id, i) => ({ interface_binding_id, jobs: i === 2 ? [job, { id: own }] : [job],
    ...(i === 1 ? { status: 'deprecated' } : {}) })));
  const { fingerprint } = await preview(command);
  assert.deepEqual(await read(), before, 'a preview writes nothing');
  await apply(command, fingerprint);
  const written = await read();
  const common = written[0].jobs[0];
  assert.deepEqual(written, [{ status: 'active', jobs: [common] }, { status: 'deprecated', jobs: [common] }, { status: 'active', jobs: [common, own] }, before[3]],
    'one job for the three flows, the rest as it was');
  assert.deepEqual(await jobRows(), [{ id: own, name: 'Courier', runner_instance_id: null, notes: 'Own' },
    { id: common, name: 'Movements nightly', runner_instance_id: jobRunner, notes: null }]);
  await assert.rejects(apply(command, fingerprint), { status: 409 });

  const entries = await history('interface_bindings');
  assert.deepEqual(entries.map(e => e.record_id).sort(), [...usages].sort());
  assert.equal(new Set(entries.map(e => e.source_ref)).size, 1, 'one change in the history');
  for (const entry of entries) {
    const i = usages.indexOf(entry.record_id);
    assert.equal(entry.user_id, actor.userId);
    for (const [json, state] of [[entry.before_json, before], [entry.after_json, written]] as const) {
      assert.deepEqual([json.status, json.jobs.map((row: { id: string }) => row.id)], [state[i].status, state[i].jobs]);
    }
  }

  await save(edit(usages.slice(0, 2).map(interface_binding_id => ({ interface_binding_id, jobs: [] }))));
  assert.deepEqual((await read()).map((row) => row.jobs), [[], [], [common, own], []], 'the flows that keep it keep the job');
  await save(edit([{ interface_binding_id: usages[2], jobs: [{ id: own }] }]));
  assert.deepEqual((await jobRows()).map((row: { id: string }) => row.id), [own], 'without any flow, it goes');
}

/** On an interface that also has a middleware, the new pairs leave its deliveries, mappings and bindings alone. */
async function besideMiddleware(runner: QueryRunner) {
  const { actor, interface_id, hr, training, badge, direct } = await editorFixture(runner);
  const manager = runner.manager;
  const { settings } = services(manager);
  const changes = new InterfaceChangesService(null!, null!, null!, new IsolatedInterfaceEditor(settings));
  const before = await readFlow(manager, actor, interface_id);
  const access = before.legs.find(l => l.id === badge)!.target_application_id!;
  const command = { operation: 'edit_flow', interface_id, leg_id: null, leg_type: 'direct', flow_label: 'Copies', from_relay_id: null,
    to_relay_id: null, input_ids: [], ...pair(hr, training), also: [pair(hr, access)] };
  const { fingerprint } = await changes.preview({ command }, actor, { manager }) as { fingerprint: string };
  await changes.apply({ command, fingerprint }, actor, { manager });
  const after = await readFlow(manager, actor, interface_id);
  const known = new Set(before.legs.map(l => l.id));
  assert.equal(after.legs.length, before.legs.length + 2);
  assert.deepEqual(after.legs.filter(l => known.has(l.id)), before.legs);
  assert.deepEqual(after.contributions.filter(c => known.has(c.output_leg_id)), before.contributions);
  assert.deepEqual(after.deliveries.filter(d => known.has(d.output_leg_id)), before.deliveries);
  assert.ok(known.has(direct));
}

void runSpecs('Direct transfers added and set together', [
  ['one target takes three sources', () => inRolledBackTransaction(threeSources)],
  ['one source feeds three targets and stays in the header', () => inRolledBackTransaction(threeTargets)],
  ['a common target stays in the header', () => inRolledBackTransaction(commonTarget)],
  ['a pair named twice or already stored is refused', () => inRolledBackTransaction(duplicates)],
  ['only new direct transfers come together', () => inRolledBackTransaction(onlyNewDirects)],
  ['an application of another workspace is refused', () => inRolledBackTransaction(otherTenant)],
  ['a stale preview is refused', () => inRolledBackTransaction(stale)],
  ['deliveries through a middleware stay as they were', () => inRolledBackTransaction(besideMiddleware)],
  ['one job is written on three bindings at once', () => inRolledBackTransaction(oneJob)],
]);
