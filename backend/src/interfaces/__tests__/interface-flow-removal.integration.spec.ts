// @database-spec
import { giveJob } from './interface-jobs.fixtures';
import * as assert from 'node:assert/strict';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { RecordHistoryService } from '../../audit/record-history.service';
import { initializeInterfaceRoutes } from '../../common/interface-route-backfill';
import { readInterfaceUsage } from '../interface-usage-read';
import { codeOf, refused, runBranched, type World } from './interface-branched.fixtures';
import { editorFixture } from './interface-editor.fixtures';
import { setCurrentTenant } from './interface-seed-helpers';

// Remove an input or an output of an interface. Each case checks what the preview announces, what the
// apply writes, and that no other row of the interface model moves (`changes`).

type Preview = { fingerprint: string; removed: string[]; links: number; lost_jobs?: Array<{ id: string; name: string }>; rules: string[]; messages: string[]; unfed: string[]; unused: string[];
  emptied: Array<{ id: string; environment: string; name: string | null }> };
const nothing = { removed: [], links: 0, rules: [], messages: [], unfed: [], unused: [], emptied: [] };

const command = (w: World, leg_id: string, interface_id = w.id) => ({ operation: 'edit_flow', interface_id, leg_id, remove: true });
const preview = (w: World, leg: string, actor: object = w.actor, interface_id = w.id): Promise<Preview> =>
  w.h.changes.preview({ command: command(w, leg, interface_id) }, actor, { manager: w.manager });
const confirm = (w: World, leg: string, fingerprint: string, actor: object = w.actor): Promise<Preview> =>
  w.h.changes.apply({ command: command(w, leg), fingerprint }, actor, { manager: w.manager });

const historyOf = async (w: World) => (await w.q(`SELECT id, table_name AS "table", record_id AS record, action, before_json AS before, after_json AS after
  FROM audit_log WHERE tenant_id = $1`)) as Array<{ id: string; table: string; record: string; action: string; before: any; after: any }>;

/** The removal, its preview without order, its rows and its history. */
async function remove(w: World, leg: string, actor: object = w.actor) {
  const before = await w.read();
  const plan = await preview(w, leg, actor);
  assert.deepEqual(await w.changes(before), {}, 'the preview writes nothing');
  const past = new Set((await historyOf(w)).map((row) => row.id));
  assert.deepEqual(await confirm(w, leg, plan.fingerprint, actor), plan, 'the apply answers its preview');
  const { fingerprint: _fingerprint, ...said } = plan;
  const entries = (await historyOf(w)).filter((row) => !past.has(row.id));
  const count: Record<string, number> = {};
  for (const { table, action } of entries) count[`${table} ${action}`] = (count[`${table} ${action}`] ?? 0) + 1;
  return { said: { ...said, removed: [...said.removed].sort(), rules: [...said.rules].sort() }, changes: await w.changes(before), entries, count };
}
/** The rule `title` in a copy of the interface, copied as it is. */
async function copiedRule(w: World, title: string) {
  const options = { manager: w.manager, usageReader: w.actor };
  const { fingerprint } = await w.h.interfaces.previewCopy(w.id, options);
  const copy = await w.h.interfaces.duplicate(w.id, w.tenantId, w.actor.userId, { ...options, fingerprint });
  const [set] = await w.q('SELECT id FROM interface_mapping_sets WHERE tenant_id = $1 AND interface_id = $2', copy.id);
  return (await w.h.mappings.listRules(set.id, undefined, { manager: w.manager })).items.find((row: any) => row.title === title);
}
const flowOf = (w: World, id = w.id) => w.h.changes.flow(id, w.actor, { manager: w.manager });
const headerOf = async (w: World, id = w.id) => (await w.q(`SELECT source_application_id AS source, target_application_id AS target, integration_route_type AS route
  FROM interfaces WHERE tenant_id = $1 AND id = $2`, id))[0];
const declared = async (w: World, id = w.id) => (await w.q('SELECT application_id AS id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', id))
  .map((row: { id: string }) => row.id);
const ruleOf = async (w: World, id: string) => (await w.h.mappings.listRules(w.set, undefined, { manager: w.manager })).items.find((row: any) => row.id === id);
async function editRule(w: World, id: string, change: object, field_legs?: object) {
  const { id: _id, tenant_id, interface_id, mapping_set_id, created_at, updated_at, field_legs: _legs, origin, ...value } = await ruleOf(w, id);
  const [{ revision }] = await w.q('SELECT revision_number AS revision FROM interface_mapping_sets WHERE tenant_id = $1 AND id = $2', w.set);
  return w.apply({ operation: 'edit_mapping', interface_id: w.id, mapping_set_id: w.set, rule_id: id, revision, value: { ...value, ...change }, field_legs });
}

async function directAmongSeveral(w: World) {
  const flow = { operation: 'edit_flow', interface_id: w.id, leg_id: null, leg_type: 'direct', flow_label: 'Schedules', source_application_id: w.directory,
    target_application_id: w.time, from_relay_id: null, to_relay_id: null, input_ids: [] };
  await w.apply(flow);
  const { said, changes, entries, count } = await remove(w, w.direct);
  assert.deepEqual(said, { ...nothing, removed: ['prod'] });
  assert.deepEqual(changes, { interface_legs: [1, 0], interface_bindings: [1, 0], interface_instance_exclusions: [1, 0] });
  assert.deepEqual(count, { 'interface_legs update': 1, 'interface_bindings delete': 1, 'interface_instances update': 1 });
  const legs = entries.find((row) => row.table === 'interface_legs')!;
  assert.deepEqual([legs.record, legs.before.length - legs.after.length, legs.after.some((leg: any) => leg.id === w.direct)], [w.id, 1, false]);
  const instance = entries.find((row) => row.table === 'interface_instances')!;
  assert.deepEqual([instance.record, instance.before.excluded_leg_ids, instance.after.excluded_leg_ids],
    [w.qaInstance, [w.accounts, w.course, w.direct].sort(), [w.accounts, w.course].sort()]);
}

async function loadWithItsStep(w: World) {
  const { said, changes, count } = await remove(w, w.badge);
  assert.deepEqual(said, { ...nothing, removed: ['prod', 'prod', 'qa'], unused: [w.accounts] }, 'its rule is not listed: the message says it');
  assert.deepEqual(changes, { interface_legs: [2, 0], interface_leg_contributions: [2, 0], interface_delivery_steps: [1, 0], interface_bindings: [3, 0],
    interface_binding_sources: [1, 0], interface_message_links: [3, 0], interface_mapping_fields: [4, 0], interface_mapping_sets: [1, 1] });
  assert.deepEqual(count, { 'interface_legs update': 1, 'interface_bindings delete': 3, 'interface_mapping_rules update': 1 });
  const { legs, deliveries } = await flowOf(w);
  assert.ok(legs.some((leg: any) => leg.id === w.accounts), 'the input stays, unused');
  assert.deepEqual(deliveries.map((d: any) => [d.output_leg_id, d.input_leg_ids]).sort(), [[w.course, [w.people]], [w.direct, [w.direct]]].sort());
}

async function stepUsedElsewhere(w: World) {
  await w.q('INSERT INTO interface_delivery_steps (tenant_id, interface_id, output_leg_id, step_leg_id, position) VALUES ($1, $2, $3, $4, 0)', w.id, w.course, w.step);
  const { said, changes } = await remove(w, w.badge);
  assert.deepEqual(said, { ...nothing, removed: ['prod', 'qa'], unused: [w.accounts] });
  assert.deepEqual(changes, { interface_legs: [1, 0], interface_leg_contributions: [2, 0], interface_delivery_steps: [1, 0], interface_bindings: [2, 0],
    interface_binding_sources: [1, 0], interface_message_links: [3, 0], interface_mapping_fields: [4, 0], interface_mapping_sets: [1, 1] });
  assert.deepEqual((await flowOf(w)).deliveries.find((d: any) => d.output_leg_id === w.course).step_leg_ids, [w.step]);
}

/** Deployed twice, chosen by the badges, the only input of the jobs, with a network link of its own. */
async function inputOfTwoOutputs(w: World) {
  const { said, changes, entries, count } = await remove(w, w.people);
  assert.deepEqual(said, { ...nothing, removed: ['prod', 'prod', 'qa'], links: 1, rules: ['Badge', 'Job'], unfed: [w.course] });
  assert.deepEqual(changes, { interface_legs: [3, 2], interface_leg_contributions: [2, 0], interface_bindings: [3, 0], interface_binding_sources: [1, 0],
    interface_mapping_sets: [1, 1], interface_mapping_fields: [3, 0], interface_connection_links: [1, 0], connections: [1, 1] },
  'both outputs stay, with their sources to confirm again');
  assert.deepEqual(count, { 'interface_legs update': 1, 'interface_bindings delete': 3, 'interface_bindings update': 1, 'interface_mapping_rules update': 2,
    'interface_connection_links delete': 1, 'connections update': 1 });
  const badge = entries.find((row) => row.table === 'interface_bindings' && row.action === 'update')!;
  assert.deepEqual([badge.record, badge.before.upstream_sources, badge.after.upstream_sources],
    [w.badgeBinding, [{ leg: w.people, binding: w.secondPeople }], undefined], 'the choice goes with the leg it named');
  assert.deepEqual((await w.q('SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $2', w.connection))[0].risk_mode, 'manual');
  const { deliveries } = await flowOf(w);
  assert.deepEqual([w.badge, w.course].map((id) => deliveries.find((d: any) => d.output_leg_id === id).input_leg_ids), [[w.accounts], []]);
}

async function emptiedInstances(w: World) {
  const test = await w.insert('interface_instances', { interface_id: w.id, environment: 'test', name: 'Trial', lifecycle: 'active' });
  const bare = await w.insert('interface_instances', { interface_id: w.id, environment: 'dev', lifecycle: 'active' });
  await w.bind(w.id, test, 'test', w.badge, w.prod.hub, w.prod.access);
  await w.q('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', w.qaPeople);
  const { said, changes, entries } = await remove(w, w.badge);
  assert.deepEqual(said, { ...nothing, removed: ['prod', 'prod', 'qa', 'test'], unused: [w.accounts],
    emptied: [{ id: test, environment: 'test', name: 'Trial' }] });
  assert.deepEqual([changes.interface_instances, changes.interface_instance_exclusions], [[1, 0], undefined]);
  const left = (await w.q('SELECT id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2', w.id)).map((row: any) => row.id).sort();
  assert.deepEqual(left, [w.instance, w.qaInstance, bare].sort(), 'QA says what it leaves out, and the one already empty is not concerned');
  assert.deepEqual(entries.filter((row) => row.table === 'interface_instances').map((row) => [row.record, row.action]), [[test, 'delete']]);
}

/** Its bindings gone and its only exclusion on the removed leg: nothing left to say. */
async function lastExclusion(w: World) {
  const test = await w.insert('interface_instances', { interface_id: w.id, environment: 'test', lifecycle: 'active' });
  await w.bind(w.id, test, 'test', w.step, w.prod.hub, w.prod.hub);
  await w.q('INSERT INTO interface_instance_exclusions (tenant_id, interface_id, interface_instance_id, interface_leg_id) VALUES ($1, $2, $3, $4)', w.id, test, w.badge);
  const { said, count } = await remove(w, w.badge);
  assert.deepEqual([said.emptied, count['interface_instances delete'], count['interface_instances update']], [[{ id: test, environment: 'test', name: null }], 1, undefined]);
}

/** The rule of a removed output reads as any rule nobody assigned. */
async function rulesAfterAnOutput(w: World) {
  const { entries } = await remove(w, w.badge);
  const said = entries.find((row) => row.table === 'interface_mapping_rules')!;
  assert.deepEqual([said.record, said.after.field_legs], [w.card, { source: [], target: [], place: null }]);
  const lost = await ruleOf(w, w.card);
  assert.deepEqual([lost.origin, lost.field_legs, lost.source_bindings.length, lost.target_bindings.length], ['unresolved', null, 2, 1]);
  await editRule(w, w.card, { title: 'Badge to place' });
  assert.deepEqual([(await ruleOf(w, w.card)).title, (await ruleOf(w, w.card)).origin], ['Badge to place', 'unresolved']);

  const copied = await copiedRule(w, 'Badge to place');
  assert.deepEqual([copied.origin, copied.field_legs], ['unresolved', null]);

  await w.runner.query('SAVEPOINT suggested');
  await remove(w, w.direct);
  await remove(w, w.accounts);
  const suggested = await ruleOf(w, w.card);
  assert.deepEqual([suggested.origin, suggested.field_legs], ['suggested', { source: [w.people, w.people], target: [w.course], place: null }]);
  await w.runner.query('ROLLBACK TO SAVEPOINT suggested');

  await editRule(w, w.card, {}, { source: [w.accounts, w.people], target: [w.course], place: null });
  const found = await ruleOf(w, w.card);
  assert.deepEqual([found.origin, found.field_legs.target], ['assigned', [w.course]]);
  assert.equal(codeOf(await refused(w, () => editRule(w, w.card, { title: 'Other' }))), 'INTERFACE_MAPPING_INVALID_REFERENCE', 'a complete rule still says its legs');
}

/** The badges keep another input, the jobs lose the only one. */
async function rulesAfterAnInput(w: World) {
  const { entries } = await remove(w, w.people);
  const after = (rule: string) => entries.find((row) => row.table === 'interface_mapping_rules' && row.record === rule)!.after.field_legs;
  assert.deepEqual([after(w.card), after(w.job)], [{ source: [w.accounts], target: [w.badge], place: w.step }, { source: [], target: [], place: null }]);
  const [card, job] = [await ruleOf(w, w.card), await ruleOf(w, w.job)];
  assert.deepEqual([card.origin, card.field_legs], ['unresolved', { source: [w.accounts, null], target: [w.badge], place: w.step }]);
  assert.deepEqual([job.origin, job.field_legs], ['unresolved', null]);
  assert.deepEqual((await w.h.mappings.getRule(w.card, { manager: w.manager })).field_legs, card.field_legs);

  // Renamed before somebody chooses the input: what it still names stays, in its history too.
  const past = new Set((await historyOf(w)).map((row) => row.id));
  await editRule(w, w.card, { title: 'Badge to feed' });
  const renamed = await ruleOf(w, w.card);
  assert.deepEqual([renamed.title, renamed.field_legs], ['Badge to feed', card.field_legs]);
  const [entry] = (await historyOf(w)).filter((row) => !past.has(row.id));
  assert.deepEqual([entry.record, entry.before.field_legs, entry.after.field_legs], [w.card, after(w.card), after(w.card)]);
  const [first, second] = card.source_bindings;
  for (const change of [{ source_bindings: [second, first] }, { source_bindings: [first] }, { target_bindings: [{ path: 'other' }] }]) {
    assert.equal(codeOf(await refused(w, () => editRule(w, w.card, change))), 'INTERFACE_MAPPING_INVALID_REFERENCE', JSON.stringify(change));
  }

  const copied = await copiedRule(w, 'Badge to feed');
  assert.deepEqual([copied.origin, copied.field_legs.source.map(Boolean), copied.field_legs.target.length], ['unresolved', [true, false], 1]);

  await editRule(w, w.card, {}, { source: [w.accounts, w.accounts], target: [w.badge], place: w.step });
  assert.equal((await ruleOf(w, w.card)).origin, 'assigned');
}

const ruleHistory = async (w: World) => (await new RecordHistoryService().list({ ...w.actor, manager: w.manager }, 'interfaces', w.id, { limit: 100 }))
  .items.flatMap((item) => item.changes).filter((change) => ['applies_to_leg_id', 'field_legs'].includes(change.field));

async function ruleLimitedToTheLeg(w: World) {
  await w.q('UPDATE interface_mapping_rules SET applies_to_leg_id = $3 WHERE tenant_id = $1 AND id = $2', w.job, w.direct);
  await w.runner.query('SAVEPOINT assigned');
  const past = (await ruleHistory(w)).length;
  const { said, changes, entries } = await remove(w, w.direct);
  assert.deepEqual(said, { ...nothing, removed: ['prod'], rules: ['Job'] });
  assert.deepEqual([changes.interface_mapping_rules, changes.interface_mapping_fields, changes.interface_mapping_sets], [[1, 1], [2, 0], [1, 1]]);
  const rule = entries.find((row) => row.table === 'interface_mapping_rules')!;
  assert.deepEqual([rule.record, rule.before.applies_to_leg_id, rule.after.applies_to_leg_id, rule.after.field_legs],
    [w.job, w.direct, null, { source: [], target: [], place: null }]);
  assert.equal((await ruleHistory(w)).length, past + 1, 'said once');
  await w.runner.query('ROLLBACK TO SAVEPOINT assigned');

  // Without any assignment, the limit is all the rule loses: its history still says it.
  await w.q('DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND rule_id = $2', w.job);
  assert.deepEqual((await remove(w, w.direct)).said.rules, ['Job']);
  assert.deepEqual((await ruleHistory(w)).filter((change) => change.field === 'applies_to_leg_id'),
    [{ field: 'applies_to_leg_id', text: 'fieldAssignmentsChanged' }]);
}

/** A second direct transfer, with a message and a rule of its own. */
async function directWithItsRules(w: World) {
  const { q, insert } = w;
  await w.apply({ operation: 'edit_flow', interface_id: w.id, leg_id: null, leg_type: 'direct', flow_label: 'Schedules', source_application_id: w.directory,
    target_application_id: w.time, from_relay_id: null, to_relay_id: null, input_ids: [] });
  const [{ id: other }] = await q("SELECT id FROM interface_legs WHERE tenant_id = $1 AND flow_label = 'Schedules'");
  const rules: string[] = [];
  for (const [name, leg] of [['Absences', w.direct], ['Schedules', other]]) {
    const set = await insert('interface_mapping_sets', { interface_id: w.id, name });
    await q(`INSERT INTO interface_message_links (tenant_id, interface_id, output_leg_id, output_type, mapping_set_id) VALUES ($1, $2, $3, 'direct', $4)`, w.id, leg, set);
    const rule = await insert('interface_mapping_rules', { interface_id: w.id, mapping_set_id: set, title: name, source_bindings: '[{"path":"a"}]', target_bindings: '[{"path":"b"}]' });
    for (const side of ['source', 'target']) await q(`INSERT INTO interface_mapping_fields (tenant_id, interface_id, rule_id, side, position, leg_id, leg_type)
      VALUES ($1, $2, $3, $4, 0, $5, 'direct')`, w.id, rule, side, leg);
    rules.push(rule);
  }
  const { said, changes, entries } = await remove(w, w.direct);
  assert.deepEqual(said, { ...nothing, removed: ['prod'], messages: ['Absences'] });
  assert.deepEqual([changes.interface_mapping_fields, changes.interface_message_links, changes.interface_mapping_rules], [[2, 0], [1, 0], undefined]);
  assert.deepEqual(entries.filter((row) => row.table === 'interface_mapping_rules').map((row) => row.record), [rules[0]]);
  assert.deepEqual((await w.h.mappings.getRule(rules[1], { manager: w.manager })).field_legs, { source: [other], target: [other], place: null });
}

async function messagesLeftOut(w: World) {
  const message = (name: string) => w.insert('interface_mapping_sets', { interface_id: w.id, name });
  const link = (leg: string, set: string, parent: string | null = null) => w.q(`INSERT INTO interface_message_links
    (tenant_id, interface_id, output_leg_id, output_type, interface_instance_id, mapping_set_id) VALUES ($1, $2, $3, 'load', $4, $5)`, w.id, leg, parent, set);
  const [contracts, local, courses] = [await message('Contracts'), await message('Local'), await message('Courses')];
  await message('Never linked');
  await link(w.badge, contracts);
  await link(w.badge, local);
  await link(w.course, local, w.instance);
  await link(w.course, courses);
  assert.deepEqual((await remove(w, w.badge)).said.messages, ['Contracts'], 'one instance still carries Local');
  assert.deepEqual((await remove(w, w.course)).said.messages, ['Employees', 'Courses', 'Local']);
}

async function lastEnds(w: World) {
  const last = async (leg: string) => {
    const before = await w.read();
    assert.equal(codeOf(await refused(w, () => preview(w, leg))), 'INTERFACE_FLOW_LAST_END');
    assert.equal(codeOf(await refused(w, () => confirm(w, leg, 'x'))), 'INTERFACE_FLOW_LAST_END');
    assert.deepEqual(await w.changes(before), {});
  };
  await w.runner.query('SAVEPOINT ends');
  await remove(w, w.badge);
  await remove(w, w.course);
  await last(w.direct);
  await w.runner.query('ROLLBACK TO SAVEPOINT ends');
  await remove(w, w.direct);
  assert.deepEqual(await headerOf(w), { source: null, target: null, route: 'via_middleware' }, 'one route again, still two sources');
  await remove(w, w.people);
  await last(w.accounts);
}

async function twins(w: World) {
  await w.q('DELETE FROM interface_connection_links WHERE tenant_id = $1');
  await w.q('DELETE FROM interface_binding_sources WHERE tenant_id = $1');
  const twin = await w.insert('interface_instances', { interface_id: w.id, environment: 'prod', name: 'Twin', lifecycle: 'active' });
  await w.q(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
    SELECT tenant_id, interface_id, $2, environment, interface_leg_id, source_instance_id, target_instance_id, status
      FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $3 AND interface_leg_id <> $4`, twin, w.instance, w.direct);
  const before = await w.read();
  assert.equal(codeOf(await refused(w, () => preview(w, w.direct))), 'INTERFACE_INSTANCE_DUPLICATE_PATH', 'said in the preview');
  assert.equal(codeOf(await refused(w, () => confirm(w, w.direct, 'x'))), 'INTERFACE_INSTANCE_DUPLICATE_PATH');
  assert.deepEqual(await w.changes(before), {});
  for (const instance of [twin, w.instance]) {
    const rows = await w.q(`SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $2 AND interface_leg_id = $3`, instance, w.badge);
    await giveJob(w.runner, w.tenantId, rows.map((row: any) => row.id), { name: instance === twin ? 'B' : 'A' });
  }
  assert.deepEqual((await remove(w, w.direct)).said, { ...nothing, removed: ['prod'] });
}

async function rights(w: World) {
  const actorOf = async (level: 'reader' | 'member') => {
    const person = await seedPerson(w.runner, w.tenantId, { first: level, last: 'Only' }, { applications: level });
    return { tenantId: w.tenantId, userId: person.id, isAdmin: false, permissions: { applications: level } };
  };
  const [reader, member] = [await actorOf('reader'), await actorOf('member')];
  const before = await w.read();
  const { fingerprint } = await preview(w, w.people);
  for (const [actor, leg, right] of [[reader, w.direct, /applications/i], [member, w.people, /infrastructure/i]] as const) {
    for (const act of [() => preview(w, leg, actor), () => confirm(w, leg, fingerprint, actor)]) {
      const error = await refused(w, act);
      assert.equal(error.getStatus?.(), 403);
      assert.match(JSON.stringify(error.getResponse()), right);
    }
  }
  assert.deepEqual(await w.changes(before), {});
  // A server that runs the job is held to the same right, for a removal as for a change of route.
  const [{ id: server }] = await w.q(`INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'batch-01', 'vm', 'prod') RETURNING id`);
  const flows = await w.q('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = ANY($2::uuid[])', [w.accounts, w.badge]);
  const jobs: string[] = [];
  for (const [i, row] of flows.entries()) jobs.push(await giveJob(w.runner, w.tenantId, row.id, { name: `Batch ${i}` }));
  const setServer = (id: string | null) => w.q('UPDATE interface_jobs SET runner_asset_id = $2 WHERE tenant_id = $1 AND id = ANY($3::uuid[])', id, jobs);
  const switched = (actor: object) => w.h.changes.preview({ command: toDirect(w) }, actor, { manager: w.manager });
  await setServer(server);
  assert.deepEqual((await preview(w, w.accounts)).removed, ['prod']);
  const refusedByServer = async (act: () => Promise<unknown>) => {
    const error = await refused(w, act);
    assert.deepEqual([error.getStatus?.(), codeOf(error)], [403, 'MODULE_RIGHT_REQUIRED']);
    assert.ok(![server, 'batch-01'].some((text) => JSON.stringify(error.getResponse()).includes(text)));
  };
  await refusedByServer(() => preview(w, w.accounts, member));
  // Both confirmations name the jobs that go with settings of their own; the preview alone deletes nothing.
  await w.runner.query('SAVEPOINT lost');
  await w.q(`UPDATE interface_jobs SET source_addresses = '/out/orders' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, jobs);
  const named = (plan: Partial<Preview>) => (plan.lost_jobs ?? []).map((job) => job.id);
  const gone = await w.q(`SELECT c.job_id AS id FROM interface_binding_jobs c JOIN interface_bindings b ON b.tenant_id = c.tenant_id AND b.id = c.binding_id
    WHERE c.tenant_id = $1 AND b.interface_leg_id = $2 AND c.job_id = ANY($3::uuid[])`, w.accounts, jobs);
  assert.ok(gone.length);
  assert.deepEqual(named(await preview(w, w.accounts)).sort(), gone.map((row: { id: string }) => row.id).sort());
  await remove(w, w.people);
  const rerouted = named(await switched(w.actor) as Partial<Preview>);
  assert.ok(rerouted.length && rerouted.every((id) => jobs.includes(id)), 'a change of route names them too');
  await w.runner.query('ROLLBACK TO SAVEPOINT lost');
  // A job that another flow keeps loses nothing: no right on its server is asked.
  await w.runner.query('SAVEPOINT shared');
  for (const job of jobs) for (const row of flows) {
    await w.q(`INSERT INTO interface_binding_jobs (tenant_id, interface_id, binding_id, job_id, position)
      SELECT $1, interface_id, id, $3, 1 FROM interface_bindings WHERE tenant_id = $1 AND id = $2 ON CONFLICT DO NOTHING`, row.id, job);
  }
  await w.q(`UPDATE interface_jobs SET source_addresses = '/out/orders' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, jobs);
  assert.deepEqual((({ removed, lost_jobs }) => ({ removed, lost_jobs }))(await preview(w, w.accounts, member)), { removed: ['prod'], lost_jobs: undefined });
  await w.runner.query('ROLLBACK TO SAVEPOINT shared');
  await w.runner.query('SAVEPOINT route');
  await remove(w, w.people);
  await refusedByServer(() => switched(member));
  await setServer(null);
  await switched(member);
  await w.runner.query('ROLLBACK TO SAVEPOINT route');
  await setServer(null);
  assert.deepEqual((await remove(w, w.accounts, member)).said, { ...nothing, removed: ['prod'], rules: ['Badge'] }, 'no network link goes');
}

async function oneSimpleRouteLeft(w: World) {
  await w.runner.query('SAVEPOINT route');
  for (const leg of [w.badge, w.course, w.accounts]) await remove(w, leg);
  assert.deepEqual(await declared(w), [w.hub], 'an input still goes through it');
  const { changes, entries } = await remove(w, w.people);
  assert.deepEqual([changes.interface_middleware_applications, await declared(w)], [[1, 0], []]);
  assert.deepEqual(await headerOf(w), { source: w.hr, target: w.time, route: 'direct' });
  const named = entries.find((row) => row.table === 'interfaces');
  assert.deepEqual([named?.before.middleware_application_ids, named?.after.middleware_application_ids], [[w.hub], []], 'its history names it');
  assert.equal((await flowOf(w)).singlePath, true);
  await w.runner.query('ROLLBACK TO SAVEPOINT route');

  for (const leg of [w.badge, w.direct, w.accounts]) await remove(w, leg);
  assert.deepEqual([await headerOf(w), await declared(w)], [{ source: w.hr, target: w.training, route: 'via_middleware' }, [w.hub]]);
}

const toDirect = (w: World, source = w.directory, target = w.access) => ({ operation: 'edit_flow', interface_id: w.id, leg_id: w.badge, leg_type: 'direct', flow_label: null,
  source_application_id: source, target_application_id: target, from_relay_id: null, to_relay_id: null, input_ids: [] });
const legTypes = async (w: World, id = w.id) => (await flowOf(w, id)).legs.map((leg: any) => leg.leg_type).sort();
const place = (w: World, rule: string) => w.q(`INSERT INTO interface_mapping_fields (tenant_id, interface_id, rule_id, side, position, leg_id, leg_type)
  VALUES ($1, $2, $3, 'place', 0, $4, 'transform')`, w.id, rule, w.step);

/** The Flow tab turns the last transfer through the middleware into a direct one. */
async function lastTransferBecomesDirect(w: World) {
  // A constant: it keeps its output and its place when the inputs go.
  await w.q("DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND rule_id = $2 AND side = 'source'", w.card);
  await w.q("UPDATE interface_mapping_rules SET source_bindings = '[]' WHERE tenant_id = $1 AND id = $2", w.card);
  for (const leg of [w.course, w.people, w.accounts]) await remove(w, leg);
  assert.deepEqual([await declared(w), (await ruleOf(w, w.card)).field_legs], [[w.hub], { source: [], target: [w.badge], place: w.step }]);
  await w.apply(toDirect(w));
  assert.deepEqual([(await headerOf(w)).route, await declared(w), await legTypes(w)], ['direct', [], ['direct', 'direct']]);
  assert.deepEqual((await ruleOf(w, w.card)).field_legs, { source: [], target: [w.badge], place: null });
}

/** An output that becomes direct leaves with it the processing that only it used, and the input that fed it alone. */
async function stepOfAConvertedOutput(w: World) {
  await remove(w, w.people);
  const [{ id: stepBinding }] = await w.q('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2', w.step);
  await w.insert('interface_connection_links', { interface_binding_id: stepBinding, connection_id: w.connection });
  await place(w, w.job);
  await w.q('UPDATE interface_mapping_rules SET applies_to_leg_id = $3 WHERE tenant_id = $1 AND id = $2', w.job, w.step);
  await w.runner.query('SAVEPOINT converted');

  const before = await w.read();
  const said = await w.h.changes.preview({ command: toDirect(w) }, w.actor, { manager: w.manager });
  assert.deepEqual([[...said.removed].sort(), said.links, [...said.rules].sort()], [['prod', 'prod', 'prod', 'qa'], 1, ['Badge', 'Job']]);
  await w.apply(toDirect(w));
  const changes = await w.changes(before);
  assert.deepEqual([changes.interface_bindings, changes.interface_delivery_steps, changes.interface_connection_links], [[4, 0], [1, 0], [1, 0]]);
  assert.deepEqual(await legTypes(w), ['direct', 'direct', 'load']);
  assert.deepEqual((await ruleOf(w, w.card)).field_legs, { source: [w.badge, null], target: [w.badge], place: null });
  const [job] = await w.q('SELECT applies_to_leg_id AS leg FROM interface_mapping_rules WHERE tenant_id = $1 AND id = $2', w.job);
  assert.deepEqual([job.leg, (await ruleOf(w, w.job)).field_legs], [null, null]);
  const usages = (await readInterfaceUsage(w.manager, w.tenantId, [w.id])).bindings;
  assert.ok(!usages.some((usage) => usage.leg_type === 'transform'));
  await w.runner.query('ROLLBACK TO SAVEPOINT converted');

  // Another output uses it: it stays, with its binding.
  await w.q('INSERT INTO interface_delivery_steps (tenant_id, interface_id, output_leg_id, step_leg_id, position) VALUES ($1, $2, $3, $4, 0)', w.id, w.course, w.step);
  assert.equal(codeOf(await refused(w, () => w.apply(toDirect(w)))), 'INTERFACE_FLOW_INVALID', 'a rule of this output is applied there');
  await w.q("DELETE FROM interface_mapping_fields WHERE tenant_id = $1 AND rule_id = $2 AND side = 'place'", w.card);
  const plan = await w.h.changes.preview({ command: toDirect(w) }, w.actor, { manager: w.manager });
  assert.deepEqual([[...plan.removed].sort(), plan.links, plan.rules], [['prod', 'prod', 'qa'], 0, ['Badge']]);
  await w.apply(toDirect(w));
  assert.deepEqual((await flowOf(w)).deliveries.find((d: any) => d.output_leg_id === w.course).step_leg_ids, [w.step]);
  assert.equal((await w.q('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', stepBinding)).length, 1);
}

async function restriction(w: World) {
  // East is a company of Access alone, the target of the badges.
  await w.q('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)', w.id, w.north, w.east);
  const before = await w.read();
  assert.equal(before.interface_companies.length, 2);
  assert.equal(codeOf(await refused(w, () => preview(w, w.badge))), 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS');
  assert.equal(codeOf(await refused(w, () => confirm(w, w.badge, 'x'))), 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS');
  assert.deepEqual(await w.changes(before), {});
  await remove(w, w.course);
}

/** West is a company of the portal alone: without it, an instance restricted to West would serve nobody. */
async function instanceRestriction(w: World) {
  const west = await w.company('West');
  const portal = await w.insert('applications', { name: 'Portal' });
  await w.insert('application_companies', { application_id: portal, company_id: west });
  const transfer = (leg_id: string | null, source: string) => ({ operation: 'edit_flow', interface_id: w.id, leg_id, leg_type: 'direct', flow_label: 'News',
    source_application_id: source, target_application_id: w.time, from_relay_id: null, to_relay_id: null, input_ids: [] });
  await w.apply(transfer(null, portal));
  const [{ id: news }] = await w.q("SELECT id FROM interface_legs WHERE tenant_id = $1 AND flow_label = 'News'");
  const instance = await w.insert('interface_instances', { interface_id: w.id, environment: 'test', name: 'West', lifecycle: 'active' });
  await w.bind(w.id, instance, 'test', w.people, w.prod.hr, w.prod.hub);
  const restrict = (parent: string, company: string) => w.q('INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3)', parent, company);
  await restrict(instance, west);
  // Already out of rule: no concern of this change.
  await restrict(w.qaInstance, w.south);

  const outside = async (command: object, code: string, params: object) => {
    const before = await w.read();
    for (const act of [() => w.h.changes.preview({ command }, w.actor, { manager: w.manager }),
      () => w.h.changes.apply({ command, fingerprint: 'x' }, w.actor, { manager: w.manager })]) {
      const error = await refused(w, act);
      assert.deepEqual([codeOf(error), error.getResponse().params], [code, params]);
    }
    assert.deepEqual(await w.changes(before), {});
  };
  for (const change of [command(w, news), transfer(news, w.directory)]) await outside(change, 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS', { name: 'West' });
  // Its last binding goes with the leg, and the instance too: nothing left to restrict.
  await w.runner.query('SAVEPOINT west');
  await w.q('UPDATE interface_bindings SET interface_leg_id = $3, source_instance_id = $4, target_instance_id = $5 WHERE tenant_id = $1 AND interface_instance_id = $2',
    instance, news, w.prod.hr, w.prod.time);
  assert.deepEqual((await remove(w, news)).said.emptied.map((row) => row.id), [instance]);
  await w.runner.query('ROLLBACK TO SAVEPOINT west');

  // An application still holds it, and no transfer covers it any more.
  await w.insert('application_companies', { application_id: w.training, company_id: west });
  await outside(command(w, news), 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', { interface_instance: instance, name: 'West' });
  await w.q('DELETE FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2', instance);
  await remove(w, news);
}

async function staleFingerprint(w: World) {
  const changesMeanwhile: Array<[string, () => Promise<unknown>]> = [
    ['a binding', () => w.q("UPDATE interface_bindings SET status = 'deprecated' WHERE tenant_id = $1 AND id = $2", w.badgeBinding)],
    ['a rule', () => w.q("UPDATE interface_mapping_rules SET title = 'Card' WHERE tenant_id = $1 AND id = $2", w.card)],
    ['an instance', () => w.q("UPDATE interface_instances SET name = 'Main' WHERE tenant_id = $1 AND id = $2", w.instance)],
    ['an exclusion', () => w.q('DELETE FROM interface_instance_exclusions WHERE tenant_id = $1 AND interface_leg_id = $2', w.accounts)],
    ['a network link', () => w.q("UPDATE interface_connection_links SET notes = 'Port 22' WHERE tenant_id = $1")],
  ];
  for (const [what, change] of changesMeanwhile) {
    const { fingerprint } = await preview(w, w.people);
    await change();
    const before = await w.read();
    const error = await refused(w, () => confirm(w, w.people, fingerprint));
    assert.deepEqual([error.getStatus?.(), codeOf(error)], [409, 'INTERFACE_CHANGE_PREVIEW_CHANGED'], what);
    assert.deepEqual(await w.changes(before), {});
  }
  const { fingerprint } = await preview(w, w.badge);
  assert.equal(codeOf(await refused(w, () => confirm(w, w.people, fingerprint))), 'INTERFACE_CHANGE_PREVIEW_CHANGED', 'the preview of another leg');
  const unconfirmed = await refused(w, () => w.h.changes.apply({ command: command(w, w.people) }, w.actor, { manager: w.manager }));
  assert.equal(codeOf(unconfirmed), 'INTERFACE_FLOW_INVALID', 'never without a preview');
}

async function notRemovable(w: World) {
  const foreign = await editorFixture(w.runner);
  await setCurrentTenant(w.runner, w.tenantId);
  const before = await w.read();
  const [{ id: neighbour }] = await w.q('SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 LIMIT 1', w.other);
  for (const [what, leg] of [['a transformation', w.step], ['a leg of another workspace', foreign.badge], ['a leg of another interface', neighbour]]) {
    assert.equal(codeOf(await refused(w, () => preview(w, leg))), 'INTERFACE_FLOW_INVALID', what);
    assert.equal(codeOf(await refused(w, () => confirm(w, leg, 'x'))), 'INTERFACE_FLOW_INVALID', what);
  }
  assert.equal((await refused(w, () => preview(w, foreign.badge, w.actor, foreign.interface_id))).getStatus?.(), 404);
  for (const extra of [{ remove: false }, { leg_type: 'load' }, { leg_id: null }]) {
    const error = await refused(w, () => w.h.changes.preview({ command: { ...command(w, w.badge), ...extra } }, w.actor, { manager: w.manager }));
    assert.equal(codeOf(error), 'INTERFACE_COMMAND_INVALID', JSON.stringify(extra));
  }
  assert.deepEqual(await w.changes(before), {});
}

/** Written before the described routes: the header alone names the applications of its legs, and keeps them. */
async function headerNamesTheEnds(w: World) {
  const old = await w.insert('interfaces', { interface_reference: 'INT-51', name: 'Old feed', source_application_id: w.hr, target_application_id: w.training,
    integration_route_type: 'via_middleware', business_purpose: 'Old', data_category: 'master_data', lifecycle: 'active' });
  await w.q('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', old, w.hub);
  const legs: string[] = [];
  for (const [order_index, leg_type] of ['extract', 'extract', 'load'].entries()) {
    legs.push(await w.insert('interface_legs', { interface_id: old, leg_type, order_index, from_role: leg_type === 'extract' ? 'source' : 'middleware',
      to_role: leg_type === 'extract' ? 'middleware' : 'target', trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch', data_format: 'json' }));
  }
  const before = await w.read();
  await w.apply(command(w, legs[1], old));
  assert.deepEqual(await w.changes(before), { interface_legs: [1, 0] });
  assert.deepEqual(await headerOf(w, old), { source: w.hr, target: w.training, route: 'via_middleware' });
}

/** An interface through one middleware, as the migration of the routes left it. */
async function template(w: World) {
  const id = await w.insert('interfaces', { interface_reference: 'INT-52', name: 'Template', source_application_id: w.hr, target_application_id: w.training,
    integration_route_type: 'via_middleware', business_purpose: 'Old', data_category: 'master_data', lifecycle: 'active' });
  await w.q('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', id, w.hub);
  const legs: Record<string, string> = {};
  for (const [order_index, leg_type] of ['extract', 'transform', 'load'].entries()) {
    legs[leg_type] = await w.insert('interface_legs', { interface_id: id, leg_type, order_index, from_role: leg_type === 'extract' ? 'source' : 'middleware',
      to_role: leg_type === 'load' ? 'target' : 'middleware', trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch', data_format: 'json' });
  }
  await initializeInterfaceRoutes(w.manager, w.tenantId, [id]);
  return { id, legs };
}

/** The unused transformation of an old template is no step of the output that loses its first input: it goes with it. */
async function oldTemplate(w: World) {
  const { id: old, legs } = await template(w);
  await w.runner.query('SAVEPOINT direct');
  await w.apply({ ...toDirect(w, w.hr, w.training), interface_id: old, leg_id: legs.load });
  assert.deepEqual([await legTypes(w, old), await declared(w, old)], [['direct'], []]);
  await w.runner.query('ROLLBACK TO SAVEPOINT direct');

  await w.apply({ operation: 'edit_flow', interface_id: old, leg_id: null, leg_type: 'extract', flow_label: null, source_application_id: w.directory,
    target_application_id: null, from_relay_id: null, to_relay_id: w.hub, input_ids: [], output_ids: [legs.load] });
  assert.equal((await headerOf(w, old)).source, null);
  await w.runner.query('SAVEPOINT template');
  await w.apply(command(w, legs.extract, old));
  const { deliveries } = await flowOf(w, old);
  assert.deepEqual(deliveries.map((d: any) => [d.output_leg_id, d.input_leg_ids.length, d.step_leg_ids, d.historical]), [[legs.load, 1, [], false]]);
  assert.deepEqual(await headerOf(w, old), { source: w.directory, target: w.training, route: 'via_middleware' });
  assert.deepEqual(await legTypes(w, old), ['extract', 'load']);
  await w.runner.query('ROLLBACK TO SAVEPOINT template');

  // A rule is limited to it: somebody still reads it.
  const set = await w.insert('interface_mapping_sets', { interface_id: old, name: 'Old' });
  await w.insert('interface_mapping_rules', { interface_id: old, mapping_set_id: set, title: 'Old', applies_to_leg_id: legs.transform });
  await w.apply(command(w, legs.extract, old));
  assert.deepEqual(await legTypes(w, old), ['extract', 'load', 'transform']);
}

/** Its transformation runs in production, then somebody adds a direct output: the header has no single route any more. */
async function templateBesideADirect(w: World) {
  const { id: old, legs } = await template(w);
  const instance = await w.insert('interface_instances', { interface_id: old, environment: 'prod', lifecycle: 'active' });
  for (const [leg, source, target] of [[legs.extract, w.prod.hr, w.prod.hub], [legs.transform, w.prod.hub, w.prod.hub], [legs.load, w.prod.hub, w.prod.training]]) {
    await w.bind(old, instance, 'prod', leg, source, target);
  }
  const anomalies = async () => (await readInterfaceUsage(w.manager, w.tenantId, [old])).bindings.map((usage) => [usage.leg_type, usage.anomalies]);
  const sound = ['extract', 'transform', 'load'].map((type) => [type, []]);
  assert.deepEqual(await anomalies(), sound);
  await w.apply({ operation: 'edit_flow', interface_id: old, leg_id: null, leg_type: 'direct', flow_label: null, source_application_id: w.hr,
    target_application_id: w.time, from_relay_id: null, to_relay_id: null, input_ids: [] });
  assert.equal((await headerOf(w, old)).route, null);
  assert.deepEqual(await anomalies(), sound);
  const options = { manager: w.manager, usageReader: w.actor, copyBindings: true };
  const { fingerprint } = await w.h.interfaces.previewCopy(old, options);
  const copy = await w.h.interfaces.duplicate(old, w.tenantId, w.actor.userId, { ...options, fingerprint });
  assert.equal((await w.q('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', copy.id)).length, 3);
}

runBranched('Removal of an input or an output', [
  ['a direct transfer among several', directAmongSeveral],
  ['an output with a step of its own', loadWithItsStep], ['an output whose step another one uses', stepUsedElsewhere],
  ['an input of two outputs, the only one of the second', inputOfTwoOutputs],
  ['an instance emptied, another kept for what it leaves out', emptiedInstances], ['an instance whose only exclusion goes too', lastExclusion],
  ['the rule of a removed output is read, edited, copied and assigned', rulesAfterAnOutput],
  ['the rules of a removed input are read, edited and assigned', rulesAfterAnInput],
  ['a rule limited to the leg', ruleLimitedToTheLeg],
  ['a direct transfer with its own rules beside another one', directWithItsRules], ['the messages no output carries any more', messagesLeftOut],
  ['the last output and the last input stay', lastEnds],
  ['two instances that would become equal', twins],
  ['a network link and the rights', rights],
  ['the header and the middleware when one simple route remains', oneSimpleRouteLeft],
  ['the middleware when the last transfer through it becomes direct', lastTransferBecomesDirect],
  ['the processing of an output that becomes direct', stepOfAConvertedOutput],
  ['a company only the removed application holds', restriction], ['an instance restricted to such a company', instanceRestriction],
  ['a preview that is no longer true', staleFingerprint],
  ['a transformation, another workspace, another interface', notRemovable],
  ['an old interface whose header names the ends', headerNamesTheEnds], ['an old template', oldTemplate],
  ['an old template beside a direct output', templateBesideADirect],
]).then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
