// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { InterfaceMessages1856710000000 } from '../../migrations/1856710000000-interface-messages';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { messageEdit, type MessageEdit } from '../interface-editor-command';
import { editMapping } from '../interface-mapping-change';
import { editMessage } from '../interface-message-change';
import { dropUnboundMessageLists, messageCatalog, messagesFor } from '../interface-messages';
import { readDeliveryRoutes, scopedProofs } from '../interface-deliveries';
import { readInstanceEditor } from '../interface-instance-editor';
import { readFlow } from '../interface-flow-editor';
import { readInterfaceUsageImpact } from '../interface-usage-impact';
import { InterfaceInstanceCommandsService, type InterfaceInstanceChangePreview } from '../../interface-bindings/interface-instance-commands.service';
import { editorFixture } from './interface-editor.fixtures';
import { services } from './interface-instance.fixtures';
import { expectCodedRefusal } from '../../common/__tests__/coded-refusal';

async function exercise(runner: QueryRunner) {
  const { manager } = runner;
  const { actor, interface_id, mapping_set_id, accounts, badge, direct, course } = await editorFixture(runner);
  const { settings, mappings } = services(manager);
  const read = () => readFlow(manager, actor, interface_id);
  const diagram = () => readInstanceEditor(manager, actor, interface_id, settings);
  const first = await diagram();
  const instance = first.instances[0].id;
  const route = { output_leg_id: badge, interface_instance_id: null };
  const local = { ...route, interface_instance_id: instance };
  const run = (change: MessageEdit['change'], hash?: string, who: Parameters<typeof editMessage>[1] = actor) =>
    editMessage(manager, who, mappings, messageEdit.parse({ operation: 'edit_message', interface_id, change }), hash);
  const apply = async (change: MessageEdit['change']) => run(change, (await run(change)).fingerprint!);
  const create = { action: 'create' as const, name: 'Cancel order', route };
  const before = await read();
  const preview = await run(create);
  assert.deepEqual(await read(), before);
  await assert.rejects(run(create, preview.fingerprint, { ...actor, permissions: { applications: 'reader' } }), { status: 403 });
  await assert.rejects(run({ ...create, route: { ...route, output_leg_id: accounts } }), { status: 400 });
  await assert.rejects(run({ ...create, route: { ...route, interface_instance_id: randomUUID() } }), { status: 400 });
  await assert.rejects(run({ action: 'link', route, message_id: randomUUID() }), { status: 400 });
  const created = await apply(create);
  assert.ok('message_id' in created && created.message_id);
  const message_id = created.message_id;
  const after = await read();
  assert.equal(after.messages.items.find(m => m.id === message_id)?.rule_count, 0);
  assert.ok(!('rules' in after));
  assert.deepEqual(after.messages.items.filter(m => m.id !== message_id), before.messages.items);
  assert.deepEqual((await mappings.listGroups(message_id, { manager })).items.map(g => g.title), ['Head','Item']);
  await assert.rejects(run({ ...create, name: 'Different' }, preview.fingerprint), { status: 409 });
  const ids = async (output: string, parent: string | null = null) =>
    messagesFor((await diagram()).messages.links, output, parent).sort();
  assert.deepEqual(await ids(badge, instance), [mapping_set_id, message_id].sort());
  await apply({ action: 'unlink', message_id, route: local });
  await apply({ action: 'unlink', message_id: mapping_set_id, route: local });
  assert.deepEqual(await ids(badge, instance), []);
  assert.deepEqual(await ids(badge), [mapping_set_id, message_id].sort());
  const evidence = async () => {
    const { proofs } = await readDeliveryRoutes(manager, actor.tenantId, [interface_id]);
    const current = first.instances[0];
    return scopedProofs(proofs, interface_id, current.environment, current.usages, instance)
      .filter(p => p.output_leg_id === badge);
  };
  assert.deepEqual(await evidence(), [], 'the local opt-out also suspends evidence for this destination');
  await apply({ action: 'link', message_id, route: { ...route, output_leg_id: direct } });
  assert.deepEqual(await ids(direct), [message_id]);
  const draft = { operation: 'edit_mapping' as const, interface_id, mapping_set_id: message_id, rule_id: null,
    revision: (await mappings.getSet(message_id, { manager })).revision_number,
    value: { title: 'Reason', group_id: null, operation_kind: 'direct', order_index: 1, lifecycle: 'active' as const,
      environment_scope: null, applies_to_leg_id: null, rule_key: null, source_bindings: [{ path: 'input.reason' }],
      target_bindings: [{ path: 'output.reason' }], condition_text: null, business_rule_text: null, middleware_rule_text: null,
      remarks: null, example_input: null, example_output: null, implementation_status: null, test_status: null } };
  await assert.rejects(editMapping(manager, actor, { ...draft, value: { ...draft.value, applies_to_leg_id: badge } }), { status: 400 });
  await assert.rejects(editMapping(manager, actor, { ...draft, field_legs: { source: [accounts], target: [course], place: null } }), { status: 400 });
  await editMapping(manager, actor, draft, (await editMapping(manager, actor, draft)).fingerprint);
  const rules = (await mappings.listRules(message_id, undefined, { manager })).items;
  assert.equal(rules.length, 1);
  const clear = { ...draft, rule_id: rules[0].id, value: null,
    revision: (await mappings.getSet(message_id, { manager })).revision_number };
  const attached = (await read()).messages.links;
  await editMapping(manager, actor, clear, (await editMapping(manager, actor, clear)).fingerprint);
  const cleared = (await read()).messages;
  assert.deepEqual(cleared.links, attached, 'deleting the last rule leaves the message on both routes');
  assert.equal(cleared.items.find(m => m.id === message_id)?.rule_count, 0);
  assert.deepEqual(await ids(direct), [message_id]);
  assert.deepEqual(await ids(badge, instance), []);
  await apply({ action: 'inherit', route: local });
  assert.deepEqual(await ids(badge, instance), await ids(badge));
  assert.equal((await evidence()).length, 2, 'inheritance restores the two assigned sources');
  await apply({ action: 'unlink', message_id: mapping_set_id, route });
  await new InterfaceMessages1856710000000().up(runner);
  assert.deepEqual(await ids(badge), [message_id]);
  assert.deepEqual(await ids(course), [mapping_set_id]);
  assert.equal((await read()).messages.items.find(m => m.id === mapping_set_id)?.rule_count, before.messages.items[0].rule_count);
  await apply({ action: 'rename', message_id, name: 'Cancellation' });
  assert.equal((await messageCatalog(manager, actor.tenantId, interface_id)).items.find(m => m.id === message_id)?.name, 'Cancellation');
  assert.deepEqual((await diagram()).instances.map(p => p.usages), first.instances.map(p => p.usages));
  await assert.rejects(mappings.deleteSet(message_id, actor.userId, { manager }), { status: 409 });
  // A message goes with its links, and the instance whose own list held it alone keeps a list of its own, now empty.
  await assert.rejects(run({ action: 'delete', message_id: randomUUID() }), { status: 400 });
  await apply({ action: 'unlink', message_id, route: local });
  await apply({ action: 'link', message_id, route: local });
  const removal = await run({ action: 'delete', message_id });
  await assert.rejects(run({ action: 'delete', message_id }, removal.fingerprint, { ...actor, permissions: { applications: 'reader' } }), { status: 403 });
  const removed = await run({ action: 'delete', message_id }, removal.fingerprint);
  assert.ok('items' in removed && removed.message_id === null && !removed.items.some(m => m.id === message_id));
  assert.deepEqual(removed.links.filter(l => l.output_leg_id === badge && l.interface_instance_id === instance),
    [{ interface_id, output_leg_id: badge, interface_instance_id: instance, mapping_set_id: null }]);
  assert.deepEqual([await ids(badge), await ids(direct), await ids(badge, instance)], [[], [], []]);
  assert.deepEqual(await ids(course), [mapping_set_id]);
  const [{ logged }] = await manager.query(`SELECT count(*)::int AS logged FROM audit_log
    WHERE tenant_id=$1 AND table_name='interface_mapping_sets' AND action='delete' AND record_id=$2`, [actor.tenantId, message_id]);
  assert.equal(logged, 1);
  // The list of its own goes with the last binding of the instance on that output; the flow keeps its messages.
  await manager.query('DELETE FROM interface_bindings WHERE tenant_id=$1 AND interface_instance_id=$2 AND interface_leg_id=$3',
    [actor.tenantId, instance, badge]);
  await dropUnboundMessageLists(manager, actor.tenantId, [interface_id]);
  const left = (await read()).messages.links;
  assert.ok(!left.some(l => l.interface_instance_id === instance && l.output_leg_id === badge));
  assert.deepEqual(left.filter(l => l.output_leg_id === course), [{ interface_id, output_leg_id: course, interface_instance_id: null, mapping_set_id }]);
}
/** A message goes with its rules in one confirmation: the preview says what each output loses, and the journal names them all. */
async function deletionWithRules(runner: QueryRunner) {
  const { manager } = runner;
  const { actor, interface_id, mapping_set_id, badge, course, card, job } = await editorFixture(runner);
  const { tenantId } = actor;
  const { mappings } = services(manager);
  const command = messageEdit.parse({ operation: 'edit_message', interface_id, change: { action: 'delete', message_id: mapping_set_id } });
  const run = (hash?: string) => editMessage(manager, actor, mappings, command, hash);
  const count = async () => (await manager.query('SELECT count(*)::int AS n FROM interface_mapping_rules WHERE tenant_id=$1 AND interface_id=$2', [tenantId, interface_id]))[0].n;
  const [{ id: instance }] = await manager.query('SELECT id FROM interface_instances WHERE tenant_id=$1 AND interface_id=$2', [tenantId, interface_id]);
  const preview = await run();
  assert.ok('outputs' in preview && preview.outputs && preview.effects);
  assert.equal(preview.rule_count, 2);
  const byLeg = (a: { leg_id: string }, b: { leg_id: string }) => a.leg_id.localeCompare(b.leg_id);
  assert.deepEqual([...preview.outputs].sort(byLeg), [badge, course].map(leg_id => ({ leg_id, rule_count: 1, instance_ids: [instance] })).sort(byLeg));
  assert.ok(preview.effects.every(e => !e.added.length), 'a deletion adds nothing');
  assert.equal(await count(), 2, 'the preview removes nothing');
  await manager.query("UPDATE interface_mapping_rules SET title='Badge number', updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2", [tenantId, card]);
  await assert.rejects(run(preview.fingerprint), { status: 409, response: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' } });
  assert.equal(await count(), 2, 'a stale confirmation removes nothing');
  await run((await run()).fingerprint);
  assert.equal(await count(), 0);
  const { messages } = await readFlow(manager, actor, interface_id);
  assert.deepEqual([messages.items, messages.links], [[], []]);
  const logged: Array<{ table_name: string; record_id: string; source_ref: string; name: string; parent_id: string }> = await manager.query(`SELECT table_name, record_id, source_ref,
      parent_id, COALESCE(before_json->>'title', before_json->>'name') AS name FROM audit_log
    WHERE tenant_id=$1 AND action='delete' AND table_name IN ('interface_mapping_sets','interface_mapping_rules') ORDER BY name`, [tenantId]);
  assert.deepEqual(logged.map(r => [r.record_id, r.name]), [[card, 'Badge number'], [mapping_set_id, 'Employees'], [job, 'Job']]);
  assert.equal(new Set(logged.map(r => r.source_ref)).size, 1, 'one gesture');
  assert.ok(logged.every(r => r.parent_id === interface_id));
}

/** What goes with a message besides its rules: its own groups and its links to jobs. The preview names them, the journal keeps them. */
async function deletionOfGroupsAndJobs(runner: QueryRunner) {
  const { manager } = runner;
  const { actor, interface_id } = await editorFixture(runner);
  const { tenantId } = actor;
  const { mappings } = services(manager);
  const run = (change: MessageEdit['change'], hash?: string) =>
    editMessage(manager, actor, mappings, messageEdit.parse({ operation: 'edit_message', interface_id, change }), hash);
  const message = async (name: string) => (await mappings.createSet(interface_id, { name }, actor.userId, { manager }))!.id as string;
  const gone = async (message_id: string): Promise<Array<{ table_name: string; name: string; source_ref: string }>> => manager.query(`SELECT table_name, source_ref,
      COALESCE(before_json->>'title', before_json->>'job_name', before_json->>'name') AS name FROM audit_log
    WHERE tenant_id=$1 AND action='delete' AND parent_table='interfaces' AND parent_id=$2
      AND (record_id=$3 OR before_json->>'mapping_set_id'=$3::text) ORDER BY table_name, name`, [tenantId, interface_id, message_id]);
  const orders = await message('Orders');
  const change = { action: 'delete' as const, message_id: orders };
  const bare = await run(change);
  assert.ok('groups' in bare);
  assert.deepEqual([bare.groups, bare.jobs, bare.rule_count], [[], [], 0], 'the two standard groups are not a loss');
  const [{ id: job }] = await manager.query("INSERT INTO interface_jobs(tenant_id, name) VALUES ($1,'Nightly orders') RETURNING id", [tenantId]);
  await manager.query('INSERT INTO interface_job_messages(tenant_id, interface_id, job_id, mapping_set_id) VALUES ($1,$2,$3,$4)', [tenantId, interface_id, job, orders]);
  await assert.rejects(run(change, bare.fingerprint), { status: 409, response: { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED' } });
  const group = await mappings.createGroup(orders, { title: 'Delivery address' }, actor.userId, { manager });
  const preview = await run(change);
  assert.ok('groups' in preview);
  assert.deepEqual(preview.groups, [{ id: group!.id, title: 'Delivery address' }]);
  assert.deepEqual(preview.jobs, [{ id: job, name: 'Nightly orders' }]);
  assert.deepEqual(await gone(orders), [], 'the preview removes nothing');
  await run(change, preview.fingerprint);
  const logged = await gone(orders);
  assert.deepEqual(logged.map(r => [r.table_name, r.name]), [['interface_job_messages', 'Nightly orders'],
    ['interface_mapping_groups', 'Delivery address'], ['interface_mapping_sets', 'Orders']]);
  assert.equal(new Set(logged.map(r => r.source_ref)).size, 1, 'one gesture');
}

/** A name another message has is refused as such, whatever its case, on creation and on renaming. */
async function takenName(runner: QueryRunner) {
  const { manager } = runner;
  const { actor, interface_id } = await editorFixture(runner);
  const { mappings } = services(manager);
  const other = (await mappings.createSet(interface_id, { name: 'Orders' }, actor.userId, { manager }))!.id as string;
  const run = (change: unknown) => editMessage(manager, actor, mappings, messageEdit.parse({ operation: 'edit_message', interface_id, change }));
  const refused = { status: 400, code: 'INTERFACE_MAPPING_SET_NAME_TAKEN', message: 'A mapping set with this name already exists', params: { name: 'employees' } } as const;
  await expectCodedRefusal(refused, () => run({ action: 'create', name: 'employees' }));
  await expectCodedRefusal(refused, () => run({ action: 'rename', name: 'employees', message_id: other }));
  assert.ok((await run({ action: 'rename', name: 'ORDERS', message_id: other })).fingerprint, 'its own name in another case is free');
  // The name of the empty message every interface starts with is reserved, whatever its case, except for a message that has it.
  for (const name of ['Default', 'default', 'DEFAULT']) {
    const reserved = { ...refused, params: { name } };
    await expectCodedRefusal(reserved, () => run({ action: 'create', name }));
    await expectCodedRefusal(reserved, () => run({ action: 'rename', name, message_id: other }));
  }
  // The route that writes a message directly follows the same rule.
  for (const name of ['employees', 'Default', 'default']) {
    const taken = { ...refused, params: { name } };
    await expectCodedRefusal(taken, () => mappings.createSet(interface_id, { name }, actor.userId, { manager }));
    await expectCodedRefusal(taken, () => mappings.updateSet(other, { name }, actor.userId, { manager }));
  }
  assert.equal((await mappings.updateSet(other, { name: 'ORDERS' }, actor.userId, { manager }))!.name, 'ORDERS');
  const [{ id: kept }] = await manager.query("INSERT INTO interface_mapping_sets(tenant_id, interface_id, name) VALUES ($1,$2,'default') RETURNING id", [actor.tenantId, interface_id]);
  assert.equal((await mappings.updateSet(kept, { name: 'default', description: 'Kept' }, actor.userId, { manager }))!.description, 'Kept');
  assert.ok((await run({ action: 'rename', name: 'DEFAULT', message_id: kept })).fingerprint);
  assert.ok((await run({ action: 'rename', name: 'Returns', message_id: kept })).fingerprint);
  // An interface without a message still starts with its empty one.
  await manager.query('DELETE FROM interface_mapping_sets WHERE tenant_id=$1 AND interface_id=$2', [actor.tenantId, interface_id]);
  assert.deepEqual((await mappings.listSets(interface_id, { manager })).items.map(set => set.name), ['Default']);
}

/** An instance uses no message of an output it excludes: a move of the instance leaves that message's rules out. */
async function excludedOutput(runner: QueryRunner) {
  const { manager } = runner;
  const { actor, interface_id, card, direct } = await editorFixture(runner);
  const { tenantId } = actor;
  const { settings, mappings } = services(manager);
  const [{ id: instance }] = await manager.query('SELECT id FROM interface_instances WHERE tenant_id=$1 AND interface_id=$2', [tenantId, interface_id]);
  const run = (change: MessageEdit['change'], hash?: string) =>
    editMessage(manager, actor, mappings, messageEdit.parse({ operation: 'edit_message', interface_id, change }), hash);
  const create = { action: 'create' as const, name: 'Absences', route: { output_leg_id: direct, interface_instance_id: null } };
  const created = await run(create, (await run(create)).fingerprint!);
  assert.ok('message_id' in created && created.message_id);
  const message = created.message_id;
  const draft = { operation: 'edit_mapping' as const, interface_id, mapping_set_id: message, rule_id: null,
    revision: (await mappings.getSet(message, { manager })).revision_number,
    value: { title: 'Day', group_id: null, operation_kind: 'direct', order_index: 1, lifecycle: 'active' as const,
      environment_scope: ['prod'], applies_to_leg_id: null, rule_key: null, source_bindings: [{ path: 'input.day' }],
      target_bindings: [{ path: 'output.day' }], condition_text: null, business_rule_text: null, middleware_rule_text: null,
      remarks: null, example_input: null, example_output: null, implementation_status: null, test_status: null } };
  await editMapping(manager, actor, draft, (await editMapping(manager, actor, draft)).fingerprint);
  const [{ id: absence }] = await manager.query('SELECT id FROM interface_mapping_rules WHERE tenant_id=$1 AND mapping_set_id=$2', [tenantId, message]);
  await manager.query("UPDATE interface_mapping_rules SET environment_scope=ARRAY['prod'] WHERE tenant_id=$1 AND id=$2", [tenantId, card]);
  // The instance stops running the direct output: its only message there is the flow's.
  await manager.query('DELETE FROM interface_bindings WHERE tenant_id=$1 AND interface_instance_id=$2 AND interface_leg_id=$3', [tenantId, instance, direct]);
  await manager.query(`INSERT INTO interface_instance_exclusions(tenant_id, interface_id, interface_instance_id, interface_leg_id)
    VALUES ($1,$2,$3,$4)`, [tenantId, interface_id, instance, direct]);
  const impact = await readInterfaceUsageImpact(manager, tenantId, { kind: 'mapping_rule', id: absence }, actor);
  assert.deepEqual(impact.interface_instance_ids, [], 'the impact leaves the instance out');
  const commands = new InterfaceInstanceCommandsService(settings);
  const move = { operation: 'reclassify_instance', interface_instance_id: instance, environment: 'dev' };
  const preview = await commands.preview(move, actor, { manager, treatments: true }) as InterfaceInstanceChangePreview;
  assert.deepEqual(preview.mapping_rules?.inapplicable.map(r => r.id), [card], 'a move carries the messages of the outputs it runs only');
  assert.deepEqual(preview.mapping_rules?.applicable, []);
}

void runSpecs('Interface messages', [
  ['links outlive rules, local lists can be empty, routes and rights are checked', () => inRolledBackTransaction(exercise)],
  ['a message goes with its rules after one preview', () => inRolledBackTransaction(deletionWithRules)],
  ['a message names the groups and the job links that go with it', () => inRolledBackTransaction(deletionOfGroupsAndJobs)],
  ['a message name already taken is refused as such', () => inRolledBackTransaction(takenName)],
  ['an excluded output brings no message to the instance', () => inRolledBackTransaction(excludedOutput)],
]);
