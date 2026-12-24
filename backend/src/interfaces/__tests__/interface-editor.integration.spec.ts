// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { editFlow, editSettings, readFlow } from '../interface-flow-editor';
import { reference } from './interface-usage-reference';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { applyMappingChange, previewMappingChange, editMapping } from '../interface-mapping-change';
import { mappingEdit, settingsEdit, type FlowEdit } from '../interface-editor-command';
import { editorFixture } from './interface-editor.fixtures';
import { services } from './interface-instance.fixtures';

async function exercise(runner: QueryRunner) {
  const { actor, interface_id, mapping_set_id, badge, step, card, job, course, people, accounts, direct, hr, training, hub } = await editorFixture(runner);
  const manager = runner.manager;
  const { settings, mappings } = services(manager);
  const graph = () => readFlow(manager, actor, interface_id);
  const get = (id: string) => mappings.getRule(id, { manager });
  const initial = await graph();
  const tech = settingsEdit.parse({ operation: 'edit_flow', interface_id, leg_id: course, settings: { job_name: 'Nightly' } });
  const settingsPreview = await editSettings(manager, actor, tech, settings);
  await assert.rejects(editSettings(manager, actor, { ...tech, settings: { data_format: 'made-up' } }, settings), { status: 400 });
  await editSettings(manager, actor, tech, settings, settingsPreview.fingerprint);
  await assert.rejects(editSettings(manager, actor, tech, settings, settingsPreview.fingerprint), { status: 409 });
  const original = await graph();
  assert.equal(original.legs.find(l => l.id === course)?.job_name, 'Nightly');
  assert.deepEqual(original.deliveries, initial.deliveries);
  assert.deepEqual(original.contributions, initial.contributions);
  const before = await get(card);
  assert.ok(original.deliveries.every(d => !('sources_confirmed' in d)));
  assert.ok(original.legs.every(l => !('sources_confirmed' in l)));
  assert.deepEqual(original.messages.links.filter(l => l.output_leg_id === badge).map(l => l.mapping_set_id), [mapping_set_id]);
  assert.deepEqual(original.deliveries.find(d => d.output_leg_id === course)?.input_leg_ids, [people]);
  const plan: FlowEdit = { operation: 'edit_flow', interface_id, leg_id: course, leg_type: 'direct',
    flow_label: 'Jobs', source_application_id: hr, target_application_id: training,
    from_relay_id: null, to_relay_id: null, input_ids: [] };
  const run = (edit: FlowEdit, hash?: string) => editFlow(manager, actor, edit, settings, hash);
  const preview = await run(plan);
  assert.deepEqual(preview.rules, ['Job']);
  assert.deepEqual(preview.removed, ['prod']);
  assert.deepEqual(await graph(), original);
  await assert.rejects(editFlow(manager, { ...actor, permissions: { applications: 'reader' } }, plan, settings, preview.fingerprint), { status: 403 });
  assert.deepEqual(await graph(), original);
  await assert.rejects(run({ ...plan, leg_id: badge }), { status: 400 });
  await assert.rejects(run({ ...plan, flow_label: 'Else' }, preview.fingerprint), { status: 409 });
  await run(plan, preview.fingerprint);
  const after = await graph();
  assert.deepEqual(await manager.query(`SELECT source_application_id, target_application_id, integration_route_type
    FROM interfaces WHERE tenant_id=$1 AND id=$2`, [actor.tenantId, interface_id]),
  [{ source_application_id: null, target_application_id: null, integration_route_type: null }]);
  assert.deepEqual(after.deliveries.find(d => d.output_leg_id === badge), original.deliveries.find(d => d.output_leg_id === badge));
  assert.deepEqual(await get(card), before);
  assert.deepEqual((await get(job)).field_legs, { source: [course], target: [course], place: null });
  assert.equal(after.legs.find(l => l.id === course)?.job_name, 'Nightly');
  assert.deepEqual(after.messages.links.filter(l => l.output_leg_id === course).map(l => l.mapping_set_id), [mapping_set_id]);
  assert.equal(after.deliveries.filter(d => d.route === 'direct').length, 2);
  assert.ok(after.deliveries.some(d => d.output_leg_id === direct));
  const usages = await manager.query('SELECT interface_leg_id FROM interface_bindings WHERE tenant_id=$1 AND interface_id=$2', [actor.tenantId, interface_id]);
  assert.deepEqual(usages.map((b: { interface_leg_id: string }) => b.interface_leg_id).sort(), [accounts, people, step, badge, direct].sort());
  const back: FlowEdit = { ...plan, leg_type: 'load', source_application_id: null, input_ids: [people], from_relay_id: hub };
  await run(back, (await run(back)).fingerprint);
  const revision = async () => (await mappings.getSet(mapping_set_id, { manager })).revision_number;
  const { id, created_at, updated_at, tenant_id, interface_id: ignored, mapping_set_id: set, field_legs, origin, ...value } = await get(job);
  const copy = mappingEdit.parse({ operation: 'edit_mapping', interface_id, mapping_set_id, revision: await revision(),
    rule_id: null, value: { ...value, title: 'Extra', group_id: null }, field_legs: { ...field_legs, source: [accounts] } });
  const effect = await editMapping(manager, actor, copy);
  assert.deepEqual(effect.effects[0].added, [{ input_leg_id: accounts, output_leg_id: course }]);
  await editMapping(manager, actor, copy, effect.fingerprint);
  await assert.rejects(editMapping(manager, actor, copy, effect.fingerprint), { status: 409 });
  const extra = (await mappings.listRules(set, undefined, { manager })).items.find(r => r.title === 'Extra')!;
  assert.equal(extra.group_id, null);
  const update = { ...copy, rule_id: extra.id, revision: await revision(), value: { ...copy.value!, remarks: 'Updated',
    source_bindings: [...copy.value!.source_bindings, { path: 'code', format: { precision: 3 } }] },
    field_legs: { ...copy.field_legs!, source: [accounts, people] } };
  await editMapping(manager, actor, update, (await editMapping(manager, actor, update)).fingerprint);
  const updated = await get(extra.id);
  assert.equal(updated.remarks, 'Updated');
  assert.deepEqual(updated.source_bindings, update.value.source_bindings);
  assert.deepEqual(updated.field_legs, update.field_legs);
  assert.equal(updated.condition_text, 'Active');
  const del = { ...update, revision: await revision(), value: null };
  const withdrawal = await editMapping(manager, actor, del);
  assert.equal(withdrawal.effects[0].review.length, 1);
  await editMapping(manager, actor, del, withdrawal.fingerprint);
  assert.deepEqual((await graph()).deliveries.find(d => d.output_leg_id === course)?.input_leg_ids, [people]);
}

async function orders(runner: QueryRunner) {
  const { tenantId, intf, app, add, flush } = await reference(runner, 'editor-orders');
  const person = await seedPerson(runner, tenantId, { first: 'Alex', last: 'Editor' }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const manager = runner.manager;
  const { settings, mappings } = services(manager);
  const source = app('Shop'), target = app('ERP');
  const hub = add('applications', { name: 'Relay', etl_enabled: true });
  const interface_id = intf(50, 'Orders', source, target, 'direct');
  const output = add('interface_legs', { interface_id, leg_type: 'direct', from_role: 'source', to_role: 'target',
    trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch', data_format: 'json', order_index: 1 });
  const mapping_set_id = add('interface_mapping_sets', { interface_id, name: 'Orders', is_default: true });
  add('interface_message_links', { interface_id, output_leg_id: output, output_type: 'direct', mapping_set_id });
  const groups = ['Head', 'Item'].map((title, order_index) =>
    add('interface_mapping_groups', { interface_id, mapping_set_id, title, order_index }));
  const decisions = Array.from({ length: 40 }, (_, i) => ({
    rule_id: add('interface_mapping_rules', { interface_id, mapping_set_id, order_index: i, group_id: groups[i%2],
      title: 'Field ' + i, source_bindings: JSON.stringify([{ path: i < 2 ? 'head.currency' : 'field' + i }]),
      target_bindings: JSON.stringify([{ path: 'order.field' + i }]) }),
    field_legs: { source: [output], target: [output], place: null },
  }));
  await flush();
  const assignment = { interface_id, decisions };
  await applyMappingChange(manager, actor, assignment, (await previewMappingChange(manager, actor, assignment)).fingerprint);
  const before = await readFlow(manager, actor, interface_id);
  assert.deepEqual(before.deliveries.map(d => d.route), ['direct']);
  assert.equal(before.messages.items.find(m => m.id === mapping_set_id)?.rule_count, 40);
  const command: FlowEdit = { operation: 'edit_flow', interface_id, leg_id: output, leg_type: 'load',
    from_relay_id: hub, to_relay_id: null, target_application_id: target, source_application_id: null,
    input_ids: [], flow_label: null, trigger_type: 'scheduled', integration_pattern: 'file_transfer_batch',
    data_format: 'json', job_name: null };
  const preview = await editFlow(manager, actor, command, settings);
  assert.equal(preview.rules.length, 40);
  await editFlow(manager, actor, command, settings, preview.fingerprint);
  const after = await readFlow(manager, actor, interface_id);
  assert.equal(after.deliveries.length, 1);
  assert.equal(after.legs.length, 2);
  const [header] = await manager.query('SELECT integration_route_type FROM interfaces WHERE tenant_id=$1 AND id=$2', [tenantId, interface_id]);
  assert.equal(header.integration_route_type, 'via_middleware');
  assert.equal(after.contributions.length, 1);
  const input = after.legs.find(l => l.leg_type === 'extract')!;
  assert.equal(input.source_application_id, source);
  assert.equal(input.to_relay_id, hub);
  assert.equal(after.contributions[0].rule_ids?.length, 40);
  const rules = await mappings.listRules(mapping_set_id, undefined, { manager });
  assert.equal(rules.items.length, 40);
  for (const rule of rules.items) assert.deepEqual(rule.field_legs, { source: [input.id], target: [output], place: null });
  // Direct again: the input it was given leaves with the middleware, and every field keeps its reference.
  await runner.query('SAVEPOINT relayed');
  const back: FlowEdit = { ...command, leg_type: 'direct', source_application_id: source, from_relay_id: null };
  await editFlow(manager, actor, back, settings, (await editFlow(manager, actor, back, settings)).fingerprint);
  const direct = await readFlow(manager, actor, interface_id);
  assert.deepEqual([direct.legs.map(l => [l.id, l.leg_type]), direct.middleware], [[[output, 'direct']], []]);
  for (const rule of (await mappings.listRules(mapping_set_id, undefined, { manager })).items) {
    assert.deepEqual(rule.field_legs, { source: [output], target: [output], place: null });
  }
  await runner.query('ROLLBACK TO SAVEPOINT relayed');
  const extra = { ...command, leg_id: null, leg_type: 'extract' as const, source_application_id: target,
    target_application_id: null, to_relay_id: hub, from_relay_id: null, flow_label: 'Other' };
  const check = await editFlow(manager, actor, extra, settings);
  assert.ok(!('checks' in check));
  await editFlow(manager, actor, extra, settings, check.fingerprint);
  assert.deepEqual(await manager.query(`SELECT source_application_id, target_application_id, integration_route_type
    FROM interfaces WHERE tenant_id=$1 AND id=$2`, [tenantId, interface_id]),
  [{ source_application_id: null, target_application_id: target, integration_route_type: 'via_middleware' }]);
  const uncertain = await readFlow(manager, actor, interface_id);
  assert.deepEqual(uncertain.deliveries[0].input_leg_ids, [input.id]);
  assert.equal(uncertain.messages.items.find(m => m.id === mapping_set_id)?.rule_count, 40);
  const added = uncertain.legs.find(l => l.flow_label === 'Other')!;
  const fromInput = { ...extra, leg_id: added.id, output_ids: [output] };
  await assert.rejects(editFlow(manager, actor, { ...fromInput, output_ids: [input.id] }, settings), { status: 400 });
  await assert.rejects(editFlow(manager, actor, { ...fromInput, leg_id: input.id, source_application_id: source, output_ids: [] }, settings), { status: 400 });
  const save = async (edit: FlowEdit) => editFlow(manager, actor, edit, settings, (await editFlow(manager, actor, edit, settings)).fingerprint);
  await save(fromInput);
  const connected = await readFlow(manager, actor, interface_id);
  assert.deepEqual(connected.deliveries[0].input_leg_ids, [input.id, added.id].sort());
  await save({ ...fromInput, output_ids: [] });
  assert.deepEqual((await readFlow(manager, actor, interface_id)).contributions, uncertain.contributions);
  await save({ ...extra, output_ids: [output], flow_label: 'New' });
  assert.equal((await readFlow(manager, actor, interface_id)).deliveries[0].input_leg_ids.length, 2);
  await assert.rejects(editFlow(manager, actor, extra, settings), { status: 400 });
}

/** A job of the middleware serves the outputs it names; one more output takes the jobs all the others share. */
async function jobs(runner: QueryRunner) {
  const { actor, interface_id, badge, course, step, people, hub, hr } = await editorFixture(runner);
  const { manager } = runner;
  const { settings } = services(manager);
  const save = async (edit: FlowEdit) => editFlow(manager, actor, edit, settings, (await editFlow(manager, actor, edit, settings)).fingerprint);
  const base = { operation: 'edit_flow' as const, interface_id, leg_id: null, flow_label: null, source_application_id: null, input_ids: [] };
  const job: FlowEdit = { ...base, leg_type: 'transform', target_application_id: null, from_relay_id: hub, to_relay_id: hub, output_ids: [badge, course] };
  for (const output_ids of [undefined, [], [people], [badge, badge]]) {
    await assert.rejects(editFlow(manager, actor, { ...job, output_ids }, settings), { status: 400 });
  }
  await assert.rejects(editFlow(manager, actor, { ...job, leg_id: step }, settings), { status: 400 });
  const { leg_id: added } = await save(job) as { leg_id: string };
  const steps = async (output: string) => (await readFlow(manager, actor, interface_id)).deliveries.find(d => d.output_leg_id === output)!.step_leg_ids;
  assert.deepEqual([await steps(badge), await steps(course)], [[step, added], [added]]);
  const { leg_id: output } = await save({ ...base, leg_type: 'load', target_application_id: hr, from_relay_id: hub, to_relay_id: null,
    input_ids: [people] }) as { leg_id: string };
  assert.deepEqual(await steps(output), [added], 'not the job of the badges alone');
}

void runSpecs('Interface editor', [
  ['the jobs of a middleware and its outputs', () => inRolledBackTransaction(jobs)],
  ['change one delivery and its evidence', () => inRolledBackTransaction(exercise)],
  ['split a direct without inventing steps, rules or dependencies', () => inRolledBackTransaction(orders)],
]);
