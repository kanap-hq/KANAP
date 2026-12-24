// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { assert, progress, runRaceSpecs, sql, withRace, type Race } from '../../spend/__tests__/race-harness';
import { editJob } from '../interface-job-editor';
import { seedRoute, services } from './interface-instance.fixtures';

// Two people write the same job at once, each from their own interface: one job for a name and a place, never a
// flow that names a deleted job, never a job without a flow.

async function world(race: Race, jobs: { first?: object[]; second?: object[] }) {
  const { tenantId } = race;
  return race.seedWith(async (runner) => {
    const first = await seedRoute(runner, tenantId);
    const [second] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
      SELECT tenant_id, 'Returns', 'Returns', source_application_id, target_application_id, data_category, integration_route_type, lifecycle FROM interfaces WHERE tenant_id = $1 AND id = $2 RETURNING id`, [tenantId, first.id]);
    await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id)
      SELECT tenant_id, $3, application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2`, [tenantId, first.id, second.id]);
    const [leg] = await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      VALUES ($1, $2, 'extract', 'source', 'middleware', 'event', 'api', 'xml', 1) RETURNING id`, [tenantId, second.id]);
    const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Race' }, { applications: 'member' });
    const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
    const flow = async (interface_id: string, interface_leg_id: string, list: object[] = []) => {
      const { settings } = services(runner.manager);
      const instances = new InterfaceInstanceCommandsService(settings);
      const command = { operation: 'create_instance', interface_id, environment: 'prod', bindings: [{ ...first.extract, interface_leg_id, jobs: list }] };
      const opts = { manager: runner.manager, treatments: true };
      return (await instances.apply(command, actor, { ...opts, fingerprint: (await instances.preview(command, actor, opts)).fingerprint }))!.usages[0];
    };
    const a = await flow(first.id, first.extract.interface_leg_id, jobs.first);
    const b = await flow(second.id, leg.id, jobs.second);
    return { actor, place: first.extract.source_instance_id, first: { id: first.id, flow: a.id, jobs: a.jobs }, second: { id: second.id as string, flow: b.id, jobs: b.jobs } };
  });
}
type World = Awaited<ReturnType<typeof world>>;
type Side = World['first'];

const setJobs = (w: World, side: Side, jobs: object[]) => async (manager: EntityManager) => {
  const instances = new InterfaceInstanceCommandsService(services(manager).settings);
  const command = { operation: 'update_binding', interface_binding_id: side.flow, jobs };
  const opts = { manager, treatments: true };
  return instances.apply(command, w.actor, { ...opts, fingerprint: (await instances.preview(command, w.actor, opts)).fingerprint });
};
const change = (w: World, side: Side, job_id: string, value: object) => async (manager: EntityManager) => {
  const { settings } = services(manager);
  const command = { operation: 'edit_job', interface_id: side.id, job_id, change: value } as any;
  return editJob(manager, w.actor, settings, command, (await editJob(manager, w.actor, settings, command)).fingerprint);
};
const stored = (race: Race) => race.read(`SELECT j.id, j.name, (SELECT count(*)::int FROM interface_binding_jobs c WHERE c.tenant_id = j.tenant_id AND c.job_id = j.id) AS flows
  FROM interface_jobs j WHERE j.tenant_id = $1 ORDER BY j.name`, [race.tenantId]);

/** `first` pauses once its write is done, `second` waits for it, then both end. The code of the refusal, or null. */
async function race(run: Race, wrote: (text: string) => boolean, first: (mg: EntityManager) => Promise<unknown>, second: (mg: EntityManager) => Promise<unknown>) {
  const [writer, waiter] = [await run.open('first'), await run.open('second')];
  const gate = run.gate(writer, { match: wrote, when: 'after', label: 'written' });
  const one = run.start(writer, first);
  assert.equal(await progress(one, { party: writer, gate }), 'gated');
  const two = run.start(waiter, second);
  assert.equal(await progress(two, { party: waiter }), 'blocked');
  gate.release();
  const [a, b] = await Promise.allSettled([one, two]);
  const code = (result: PromiseSettledResult<unknown>) => (result.status === 'fulfilled' ? null : result.reason?.getResponse?.().code ?? String(result.reason));
  return [code(a), code(b)];
}

async function sameNew() {
  await withRace('job-same-new', async (run) => {
    const w = await world(run, {});
    const job = { name: 'Nightly', runner_instance_id: w.place };
    assert.deepEqual(await race(run, sql.insertInto('interface_jobs'), setJobs(w, w.first, [job]), setJobs(w, w.second, [{ ...job, name: 'NIGHTLY' }])),
      [null, 'INTERFACE_CHANGE_PREVIEW_CHANGED']);
    assert.deepEqual((await stored(run)).map((row: any) => [row.name, row.flows]), [['Nightly', 1]]);
  });
}

async function lastFlowLeaves() {
  await withRace('job-last-flow', async (run) => {
    const w = await world(run, { first: [{ name: 'Nightly' }] });
    const [{ id }] = w.first.jobs;
    assert.deepEqual(await race(run, sql.deleteFrom('interface_binding_jobs'), setJobs(w, w.first, []), setJobs(w, w.second, [{ id }])), [null, 'INTERFACE_JOB_NOT_FOUND']);
    assert.deepEqual(await stored(run), []);
  });
}

async function recalledFirst() {
  await withRace('job-recalled', async (run) => {
    const w = await world(run, { first: [{ name: 'Nightly' }] });
    const [{ id }] = w.first.jobs;
    assert.deepEqual(await race(run, sql.insertInto('interface_binding_jobs'), setJobs(w, w.second, [{ id }]), setJobs(w, w.first, [])), [null, null]);
    assert.deepEqual(await stored(run), [{ id, name: 'Nightly', flows: 1 }], 'the other interface has it');
    const deleted = await run.read("SELECT 1 FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_jobs' AND action = 'delete'", [run.tenantId]);
    assert.deepEqual(deleted, []);
  });
}

async function twoSettings() {
  await withRace('job-settings', async (run) => {
    const w = await world(run, { first: [{ name: 'Nightly', runner_instance_id: undefined }] });
    const [{ id }] = w.first.jobs;
    await run.seedWith((runner) => setJobs(w, w.second, [{ id }])(runner.manager));
    assert.deepEqual(await race(run, sql.touches('audit_log'), change(w, w.first, id, { action: 'update', fields: { notes: 'One' } }),
      change(w, w.second, id, { action: 'update', fields: { source_addresses: '/two' } })), [null, null]);
    assert.deepEqual(await run.read('SELECT notes, source_addresses FROM interface_jobs WHERE tenant_id = $1', [run.tenantId]), [{ notes: 'One', source_addresses: '/two' }]);
  });
}

async function changedWhileRecalled() {
  await withRace('job-reached', async (run) => {
    const w = await world(run, { first: [{ name: 'Nightly' }] });
    const [{ id }] = w.first.jobs;
    // A third interface takes the job while its settings change: its history would miss the change, so the writer starts again.
    assert.deepEqual(await race(run, sql.insertInto('interface_binding_jobs'), setJobs(w, w.second, [{ id }]),
      change(w, w.first, id, { action: 'update', fields: { notes: 'One' } })), [null, 'retry']);
    assert.deepEqual((await stored(run)).map((row: any) => row.flows), [2]);
  });
}

async function crossedRenames() {
  await withRace('job-crossed', async (run) => {
    const w = await world(run, { first: [{ name: 'Alpha' }], second: [{ name: 'Beta' }] });
    const place = (side: Side, name: string) => run.seedWith((runner) => change(w, side, side.jobs[0].id, { action: 'update', fields: { name, runner_instance_id: w.place } })(runner.manager));
    await place(w.first, 'Alpha');
    await place(w.second, 'Beta');
    // Each takes the name of the other: the second one waits, then starts again. Neither is stopped by a deadlock.
    assert.deepEqual(await race(run, sql.insertInto('interface_binding_jobs'), change(w, w.first, w.first.jobs[0].id, { action: 'rename', fields: { name: 'Beta' } }),
      change(w, w.second, w.second.jobs[0].id, { action: 'rename', fields: { name: 'Alpha' } })), [null, 'retry']);
    assert.deepEqual((await stored(run)).map((row: any) => [row.name, row.flows]), [['Beta', 2]]);
  });
}

void runRaceSpecs('interface jobs written at once', [
  ['one name and place: one job, the second write is asked to check again', sameNew],
  ['the last flow leaves the job while another interface takes it', lastFlowLeaves],
  ['another interface takes the job before the last flow leaves it', recalledFirst],
  ['two settings of one job, from two interfaces', twoSettings],
  ['two interfaces take the name of each other', crossedRenames],
  ['a setting changes while another interface takes the job', changedWhileRecalled],
]);
