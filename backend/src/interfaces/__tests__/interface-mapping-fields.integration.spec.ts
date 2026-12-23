// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { readFlow } from '../interface-flow-editor';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { interfaceInstanceCompaniesSql } from '../../interface-bindings/interface-instance-companies';
import { applyMappingChange, previewMappingChange, type MappingDecision } from '../interface-mapping-change';
import { readInterfaceUsageImpact } from '../interface-usage-impact';
import { readFieldReferences } from '../interface-mapping-fields';
import { readInterfaceExchanges } from '../interface-exchange-read';
import { InterfaceRouteChangeService } from '../interface-route-change';
import { services } from './interface-instance.fixtures';
import { reference } from './interface-usage-reference';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';

async function setup(runner: QueryRunner) {
  const fixture = await reference(runner, 'mapping');
  const { tenantId } = fixture;
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Fields' }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const manager = runner.manager;
  const api = services(manager);
  const read = async (id: string) => (await readInterfaceExchanges(manager, actor, [id], api.settings))[0];
  const apply = async (interface_id: string, ...decisions: MappingDecision[]) => {
    const change = { interface_id, decisions };
    const plan = await previewMappingChange(manager, actor, change);
    return applyMappingChange(manager, actor, change, plan.fingerprint);
  };
  return { ...fixture, ...api, manager, actor, read, apply };
}

async function orders(runner: QueryRunner) {
  const { add, flush, app, deploy, intf, leg, tenantId, manager, actor, mappings, read, crud, apply, settings } = await setup(runner);
  const web = app('Shop'), erp = app('ERP'), hub = add('applications', { name: 'Relay', etl_enabled: true });
  const id = intf(50, 'Orders', web, erp, 'direct');
  const direct = leg(id, 'direct', 'source', 'target', 0);
  const qa = add('interface_instances', { interface_id: id, environment: 'qa', lifecycle: 'active' });
  add('interface_bindings', { interface_id: id, interface_instance_id: qa, interface_leg_id: direct,
    environment: 'qa', source_instance_id: deploy(web), target_instance_id: deploy(erp, 'qa'), status: 'active' });
  const set = add('interface_mapping_sets', { interface_id: id, name: 'Orders', is_default: true });
  const decisions: MappingDecision[] = [];
  const common = { interface_id: id, mapping_set_id: set };
  const extension = { leg_id: 'external key', vendor: { data: [1, 2] }, type: 'string' };
  const fields = { source: [direct], target: [direct], place: null };
  for (const [title, size] of [['Head', 18], ['Item', 22]] as const) {
    const group_id = add('interface_mapping_groups', { ...common, title, order_index: size });
    for (let n = 0; n < size; n++) {
      const field = n === 12 ? 'devise' : 'field' + n;
      const path = (title === 'Head' || n === 12 ? 'header.' : 'lines[].') + field;
      const rule_id = add('interface_mapping_rules', { ...common, group_id, title: title + n, order_index: n,
        applies_to_leg_id: n === 2 ? direct : null, environment_scope: ['qa'], condition_text: 'Test', remarks: 'Note',
        source_bindings: JSON.stringify([n === 1 ? { field: path, ...extension } : { path, ...extension }]),
        target_bindings: JSON.stringify([{ path: (title === 'Head' ? 'order.' : 'positions[].') + field }]) });
      decisions.push({ rule_id, field_legs: { ...fields, place: n === 2 ? direct : null } });
    }
  }
  await flush();
  const opts = { manager };
  assert.equal((await mappings.listRules(set, undefined, opts)).items[0].origin, 'suggested');
  await apply(id, ...decisions);
  const page = await mappings.listRules(set, undefined, { manager, q: 'DEVISE', page: '2', limit: '1' });
  assert.equal(page.total, 2);
  assert.equal(page.rule_count, 40);
  assert.equal(page.items[0].target_bindings[0].path, 'positions[].devise');
  assert.equal((await mappings.listRules(set, undefined, { manager, q: 'positions[]' })).total, 22);
  assert.equal((await mappings.listRules(set, undefined, { manager, q: 'lines[]' })).total, 21);
  const original = await read(id);
  assert.equal(original.instances[0].usages.length, 1);
  assert.equal(original.deliveries.length, 1);
  assert.equal(original.contributions.length, 0);
  const copyOpts = { manager, usageReader: actor, copyBindings: true };
  const { fingerprint } = await crud.previewCopy(id, copyOpts);
  const copy = await crud.duplicate(id, tenantId, actor.userId, { ...copyOpts, fingerprint });
  const copied = await read(copy.id);
  assert.equal(copied.mapping.rules.length, 40);
  assert.equal(copied.instances[0].usages.length, 1);
  assert.equal(copied.deliveries.length, 1);
  assert.deepEqual(copied.mapping.groups.map(g => copied.mapping.rules.filter(r => r.group_id === g.id).length), [18, 22]);
  const end = copied.legs[0].id;
  assert.notEqual(end, direct);
  for (const rule of copied.mapping.rules) {
    const src = original.mapping.rules.find(r => r.title === rule.title)!;
    assert.deepEqual(rule.field_legs, { source: [end], target: [end], place: src.applies_to_leg_id ? end : null });
    assert.equal(rule.applies_to_leg_id, src.applies_to_leg_id ? end : null);
    for (const k of ['order_index', 'condition_text', 'remarks', 'source_bindings', 'target_bindings', 'environment_scope'] as const) {
      assert.deepEqual(rule[k], src[k]);
    }
  }
  const empty = intf(51, 'Empty', web, erp, 'direct');
  await flush();
  await assert.rejects(mappings.cloneInterfaceMappings(id, empty, tenantId, actor.userId, opts), /Check the mapping/);
  const rule = original.mapping.rules[0];
  await assert.rejects(mappings.updateRule(rule.id, { source_bindings: [] }, actor.userId, opts), /preview/);
  await assert.rejects(mappings.deleteRule(rule.id, actor.userId, opts), /preview/);
  const custom = await mappings.createGroup(set, { title: 'Extras' }, actor.userId, opts);
  await mappings.updateRule(rule.id, { group_id: custom.id }, actor.userId, opts);
  await mappings.deleteGroup(custom.id, actor.userId, opts);
  const ungrouped = await mappings.getRule(rule.id, opts);
  assert.equal(ungrouped.group_id, null);
  assert.deepEqual(ungrouped.source_bindings, rule.source_bindings);
  assert.deepEqual(ungrouped.field_legs, fields);

  const route = new InterfaceRouteChangeService(settings);
  const scoped = original.mapping.rules.filter(r => r.applies_to_leg_id);
  const command = { interface_id: id, integration_route_type: 'via_middleware', middleware_application_ids: [hub],
    mapping_rule_legs: Object.fromEntries(scoped.map(r => [r.id, 'transform'])) };
  await assert.rejects(route.preview(command, actor, opts), { status: 409 });
  const mappingPlaces = new Map<string, string>();
  assert.ok((await route.preview(command, actor, { manager, mappingPlaces })).blockers.some(b => b.code === 'INTERFACE_MAPPING_PLACE_IN_USE'));
  for (const rule of scoped) mappingPlaces.set(rule.id, 'load');
  const plan = await route.preview(command, actor, { manager, mappingPlaces });
  assert.equal(plan.updates.length, 40);
  await route.apply(command, actor, { manager, mappingPlaces, fingerprint: plan.fingerprint });
  const via = await read(id);
  const byType = (type: string) => via.legs.find(l => l.leg_type === type)!.id;
  assert.equal(via.mapping.rules.length, 40);
  assert.equal(via.contributions.length, 1);
  for (const r of via.mapping.rules) {
    assert.deepEqual(r.field_legs, { source: [byType('extract')], target: [byType('load')], place: r.applies_to_leg_id ? byType('load') : null });
    assert.equal(r.applies_to_leg_id, scoped.some(s => s.id === r.id) ? byType('transform') : null);
  }
  console.log('Orders: 18 + 22 rules, 2 currency matches, 1 direct, 40 copied, 40 moved');
}

async function employees(runner: QueryRunner) {
  const { add, flush, app, deploy, intf, leg, tenantId, manager, actor, mappings, read, apply } = await setup(runner);
  const ad = app('Directory'), hr = app('HR'), access = app('Badges'), training = app('Training'), hub = app('Relay');
  const id = intf(49, 'Employees', hr, training, 'via_middleware');
  const input = leg(id, 'extract', 'source', 'middleware', 0);
  const people = leg(id, 'extract', 'source', 'middleware', 1);
  const step = leg(id, 'transform', 'middleware', 'middleware', 2);
  const badge = leg(id, 'load', 'middleware', 'target', 3);
  const course = leg(id, 'load', 'middleware', 'target', 4);
  const direct = leg(id, 'direct', 'source', 'target', 5);
  const set = add('interface_mapping_sets', { interface_id: id, name: 'Employees' });
  for (const output_leg_id of [badge, course, direct]) add('interface_message_links', {
    interface_id: id, output_leg_id, output_type: output_leg_id === direct ? 'direct' : 'load', mapping_set_id: set,
  });
  const rule = (title: string, paths: string[]) => add('interface_mapping_rules', {
    interface_id: id, mapping_set_id: set, title, source_bindings: JSON.stringify(paths.map(path => ({ path }))),
    target_bindings: JSON.stringify([{ path: 'value' }]),
  });
  const key = rule('Badge', ['account', 'contract', 'name']), job = rule('Job', ['job']);
  const second = rule('Second', ['account']);
  const qa = rule('Test', ['account']), constant = rule('Constant', []);
  const relay = deploy(hub), origin = deploy(hr), accounts = deploy(ad), to = deploy(training), gate = deploy(access);
  const instances = ['prod', 'qa'].map(environment => {
    const pid = add('interface_instances', { interface_id: id, environment, lifecycle: 'active' });
    for (const [interface_leg_id, source_instance_id, target_instance_id] of [[input, accounts, relay], [people, origin, relay],
      [step, relay, relay], [badge, relay, gate], [course, relay, to], [direct, origin, to]]) {
      add('interface_bindings', { interface_id: id, interface_instance_id: pid, interface_leg_id, environment,
        source_instance_id, target_instance_id, status: 'active' });
    }
    return pid;
  });
  await flush();
  await manager.query(`UPDATE interface_legs SET source_application_id = CASE WHEN id = $3 THEN $4::uuid WHEN from_role = 'source' THEN $5::uuid END,
    target_application_id = CASE WHEN id = $6 THEN $7::uuid WHEN to_role = 'target' THEN $8::uuid END,
    sources_confirmed = CASE WHEN leg_type = 'load' THEN true END WHERE tenant_id = $1 AND interface_id = $2`,
  [tenantId, id, input, ad, hr, badge, access, training]);
  await manager.query(`INSERT INTO interface_leg_contributions(tenant_id, interface_id, input_leg_id, output_leg_id)
    VALUES ($1,$2,$3,$4), ($1,$2,$3,$5)`, [tenantId, id, people, badge, course]);
  const selection = (rule_id: string, source: string[], output: string, place: string | null = null) =>
    ({ rule_id, field_legs: { source, target: [output], place } });
  const test = { ...selection(qa, [input], course), environment_scope: ['qa'], applies_to_leg_id: step };
  const change = { interface_id: id, decisions: [selection(key, [input, people, people], badge, step),
    selection(job, [people], course), selection(constant, [], direct)] };
  assert.equal((await mappings.getRule(key, { manager })).origin, 'unresolved');
  const preview = await previewMappingChange(manager, actor, change);
  assert.deepEqual(preview.effects[0].added, [{ input_leg_id: input, output_leg_id: badge }]);
  assert.equal((await readFieldReferences(manager, tenantId, [id])).length, 0);
  const denied = { ...actor, permissions: { applications: 'reader' as const } };
  await assert.rejects(applyMappingChange(manager, denied, change, preview.fingerprint), { status: 403 });
  await runner.query('SAVEPOINT lost_right');
  await manager.query("UPDATE users SET status = 'disabled' WHERE tenant_id = $1 AND id = $2", [tenantId, actor.userId]);
  await assert.rejects(applyMappingChange(manager, actor, change, preview.fingerprint), { status: 403 });
  await runner.query('ROLLBACK TO SAVEPOINT lost_right');
  await manager.query("UPDATE interface_mapping_rules SET title = 'Changed' WHERE tenant_id = $1 AND id = $2", [tenantId, job]);
  await assert.rejects(applyMappingChange(manager, actor, change, preview.fingerprint), { status: 409 });
  await apply(id, ...change.decisions);
  const assigned = (await readFlow(manager, actor, id)).messages.links;
  assert.deepEqual(assigned.filter(r => r.output_leg_id === direct).map(r => r.mapping_set_id), [set]);
  assert.deepEqual(assigned.filter(r => r.output_leg_id === badge).map(r => r.mapping_set_id), [set]);
  const flow = await read(id);
  assert.equal(flow.contributions.length, 3);
  assert.equal(flow.deliveries.length, 3);
  const sources = (rows: typeof flow.deliveries, target: string) => rows.find(d => d.output_leg_id === target)!.input_leg_ids;
  assert.deepEqual(sources(flow.deliveries, badge), [input, people].sort());
  assert.deepEqual(sources(flow.deliveries, course), [people]);
  assert.deepEqual(sources(flow.deliveries, direct), [direct]);
  assert.ok(flow.instances.every(i => i.usages.length === 6));
  const [history] = await manager.query(`SELECT count(*)::int AS n, count(DISTINCT source_ref)::int AS refs FROM audit_log
    WHERE tenant_id = $1 AND table_name = 'interface_mapping_rules' AND record_id = ANY($2::uuid[])`, [tenantId, [job, key, constant]]);
  assert.deepEqual(history, { n: 3, refs: 1 });
  await apply(id, test);
  const impact = await readInterfaceUsageImpact(manager, tenantId, { kind: 'mapping_rule', id: qa }, actor);
  assert.deepEqual(impact.interface_instance_ids, [instances[1]]);
  assert.deepEqual(impact.interface_leg_ids, [course, input].sort());
  const scoped = await read(id);
  const at = (env: string) => scoped.instances.find(p => p.environment === env)!;
  assert.deepEqual(sources(at('prod').deliveries, course), [people]);
  assert.deepEqual(sources(at('qa').deliveries, course), [people, input].sort());
  const page = await mappings.listRules(set, undefined, { manager, limit: '1', q: 'absent', instance_id: instances[1] });
  assert.equal(page.items.length, 0);
  assert.equal(page.contributions.length, 4);
  const ends = await manager.query('SELECT * FROM interface_scoped_delivery_ends($1,$2,true) WHERE output_id = $3 AND NOT destination',
    [tenantId, [id], course]);
  assert.deepEqual(ends.filter((e: any) => e.instance_id === instances[0]).map((e: any) => e.leg_id), [people]);
  assert.equal(ends.length, 3);
  assert.equal((await manager.query(interfaceInstanceCompaniesSql('$1', '$2'), [tenantId, [id]])).length, 2);
  assert.equal((await apply(id, { ...test, rule_id: second })).effects.length, 0);
  const proof = (await read(id)).contributions.find(c => c.input_leg_id === input && c.output_leg_id === course);
  assert.deepEqual(proof?.rule_ids, [qa, second].sort());
  assert.equal((await apply(id, { rule_id: second, remove: true })).effects.length, 0);
  const retired = await apply(id, { ...test, lifecycle: 'retired' });
  assert.deepEqual(retired.effects.find(e => e.instance_id === instances[1])!.review, [{ input_leg_id: input, output_leg_id: course }]);
  assert.deepEqual(sources((await read(id)).deliveries, course), [people]);
  assert.equal((await apply(id, { ...test, lifecycle: 'proposed' })).effects.length, 0);
  await apply(id, selection(job, [direct], direct));
  const rerouted = await read(id);
  assert.deepEqual(sources(rerouted.deliveries, badge), [input, people].sort());
  assert.deepEqual(rerouted.mapping.rules.find(r => r.id === job)?.field_legs, { source: [direct], target: [direct], place: null });
  assert.equal((await apply(id, { rule_id: job, remove: true })).effects.length, 0);
  assert.deepEqual(sources((await read(id)).deliveries, course), [people]);
  await apply(id, selection(key, [people, people, people], badge, step));
  assert.deepEqual(sources((await read(id)).deliveries, badge), [people]);
  await assert.rejects(apply(id, selection(qa, [badge], course)), /Check the mapping/);
  await assert.rejects(apply(id, selection(qa, [people], direct)), /Check the mapping/);
  await assert.rejects(apply(id, selection(qa, [randomUUID()], course)), /Check the mapping/);
  await assert.rejects(apply(id, { rule_id: qa, field_legs: { source: [people], target: [badge, course], place: null } }), /Check the mapping/);
  await assert.rejects(underSavepoint(runner, () => manager.query('DELETE FROM interface_legs WHERE tenant_id = $1 AND id = $2', [tenantId, step])), { code: '23503' });
  const other = await seedTenant(runner, 'foreign');
  assert.equal((await readFieldReferences(manager, other, [id])).length, 0);
  await assert.rejects(mappings.getRule(key, { manager }), { status: 404 });
  await assert.rejects(previewMappingChange(manager, actor, change), { status: 403 });
  await setCurrentTenant(runner, tenantId);
  console.log('Employees: 2 badge inputs, 1 training input, QA only adds the second, 6 usages');
}

void runSpecs('Mapping fields', [
  ['orders', () => inRolledBackTransaction(orders)],
  ['employees', () => inRolledBackTransaction(employees)],
]);
