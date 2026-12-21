// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { interfaceInstanceCompaniesSql } from '../../interface-bindings/interface-instance-companies';
import { readRuleWorld, worldInterfaceCompanies } from '../../interface-bindings/binding-rule';
import { InterfaceDeliveryCompanies1856650000000 } from '../../migrations/1856650000000-interface-delivery-companies';
import { initializeInterfaceRoutes } from '../../common/interface-route-backfill';
import { reject } from '../../migrations/__tests__/interface-instances.fixtures';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readInterfaceExchanges } from '../interface-exchange-read';
import { interfaceLegRoles } from '../interface-usage-read';
import { services } from './interface-instance.fixtures';
import { reference } from './interface-usage-reference';

function reader(runner: QueryRunner, tenantId: string) {
  const who = { tenantId, userId: randomUUID(), permissions: { applications: 'reader' as const } };
  return async (id: string) => (await readInterfaceExchanges(runner.manager, who, [id], services(runner.manager).settings))[0];
}

async function mixed(runner: QueryRunner) {
  const { tenantId, app, flush, add, intf, deploy } = await reference(runner, 'local-routes');
  const ad = app('Directory'), hr = app('Staff'), access = app('Access'), training = app('Training'), time = app('Time');
  const relay = add('applications', { name: 'Relay', etl_enabled: true });
  const other = add('applications', { name: 'Other', etl_enabled: true });
  const unused = add('applications', { name: 'Undeclared', etl_enabled: true });
  const id = intf(1, 'Staff deliveries', ad, access, 'via_middleware');
  for (const application_id of [relay, other, time]) add('interface_middleware_applications', { interface_id: id, application_id });
  const endpoints = new Map([ad, hr, access, training, time, relay, other].map((appId) => [appId, deploy(appId)]));
  const parent = add('interface_instances', { interface_id: id, environment: 'prod', lifecycle: 'active' });
  await flush();
  const leg = (leg_type: keyof typeof interfaceLegRoles, label: string, from: string, to: string) => {
    const [from_role, to_role] = interfaceLegRoles[leg_type];
    return add('interface_legs', { interface_id: id, leg_type, from_role, to_role, flow_label: label,
      source_application_id: from_role === 'source' ? from : null, target_application_id: to_role === 'target' ? to : null,
      from_relay_id: from_role === 'middleware' ? from : null, to_relay_id: to_role === 'middleware' ? to : null,
      sources_confirmed: leg_type === 'load' ? false : null,
      trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'csv', order_index: 1 });
  };
  const branch = (type: keyof typeof interfaceLegRoles, name: string, from: string, to: string) => {
    const key = leg(type, name, from, to);
    add('interface_bindings', { interface_id: id, interface_instance_id: parent, interface_leg_id: key,
      source_instance_id: endpoints.get(from), target_instance_id: endpoints.get(to), environment: 'prod', status: 'active' });
    return key;
  };
  const directory = branch('extract', 'Accounts', ad, relay);
  const employees = branch('extract', 'People', hr, relay);
  const combine = branch('transform', 'Combine', relay, relay);
  const badge = branch('load', 'Badge', relay, access);
  const course = branch('load', 'Course', relay, training);
  const direct = branch('direct', 'Absence', hr, time);
  await flush();
  const declare = (input: string, output: string) => runner.query(`INSERT INTO interface_leg_contributions
    (tenant_id, interface_id, input_leg_id, output_leg_id) VALUES ($1,$2,$3,$4)`, [tenantId, id, input, output]);
  await declare(directory, badge);
  await declare(employees, badge);
  await declare(employees, course);
  await runner.query(`INSERT INTO interface_delivery_steps (tenant_id, interface_id, output_leg_id, step_leg_id, position)
    VALUES ($1,$2,$3,$4,0)`, [tenantId, id, badge, combine]);
  const confirm = () => runner.query("UPDATE interface_legs SET sources_confirmed = true WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'load'",
    [tenantId, id]);
  await confirm();
  const read = reader(runner, tenantId);
  await runner.query('SAVEPOINT coverage');
  const [a, b, c, unrelated] = Array.from({ length: 4 }, () => randomUUID());
  await runner.query(`INSERT INTO companies (tenant_id, id, name, country_iso, city)
    SELECT $1, id, 'Site ' || n, 'FR', 'Lyon' FROM unnest($2::uuid[]) WITH ORDINALITY t(id,n)`,
  [tenantId, [a, b, c, unrelated]]);
  await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id)
    SELECT $1, unnest($2::uuid[]), unnest($3::uuid[])`,
  [tenantId, [ad, hr, access, hr, access, training, hr, time, relay], [a, a, a, b, b, b, c, c, unrelated]]);
  const coverage = async () => {
    const [instance] = (await read(id)).instances;
    const [row] = await runner.query(`SELECT effective_company_ids, provisional, out_of_rule, restriction
      FROM (${interfaceInstanceCompaniesSql('$1', '$2')}) c WHERE c.interface_instance_id = $3`, [tenantId, [id], parent]);
    assert.deepEqual(row, { effective_company_ids: instance.effective_company_ids, provisional: instance.provisional,
      out_of_rule: instance.out_of_rule, restriction: instance.restriction });
    return new Map(instance.delivery_coverage!.map((d) => [d.output_leg_id, [d.effective_company_ids, d.provisional]]));
  };
  const expected = new Map([[badge, [[a], false]], [course, [[b], false]], [direct, [[c], false]]]);
  assert.deepEqual(await coverage(), expected);
  await runner.query('UPDATE interface_legs SET sources_confirmed = false WHERE tenant_id = $1 AND id = $2', [tenantId, course]);
  assert.deepEqual(await coverage(), expected, 'both SQL and the instance reader use known inputs');
  await new InterfaceDeliveryCompanies1856650000000().up(runner);
  assert.deepEqual(await coverage(), expected);
  const scope = async (tenant: string) => (await runner.query(
    'SELECT interface_effective_company_ids($1,$2) AS ids', [tenant, id]))[0].ids;
  assert.deepEqual(await scope(randomUUID()), []);
  assert.deepEqual(await scope(tenantId), [a, b, c].sort());
  const world = await readRuleWorld(runner.manager, tenantId, [id]);
  assert.deepEqual(worldInterfaceCompanies(world, world.interfaces.get(id)!).sort(), [a, b, c].sort());
  await runner.query(`INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id)
    VALUES ($1,$2,$3,$4)`, [tenantId, endpoints.get(access), access, b]);
  assert.deepEqual((await coverage()).get(badge), [[], true], 'disjoint without an explicit relationship');
  await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id)
    SELECT $1, $2, unnest($3::uuid[])`, [tenantId, id, [a, b]]);
  assert.deepEqual(await scope(tenantId), [a, b].sort());
  assert.deepEqual((await coverage()).get(badge), [[a, b].sort(), false]);
  await runner.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id)
    VALUES ($1,$2,$3)`, [tenantId, parent, b]);
  const limited = await coverage();
  assert.deepEqual(limited.get(course), [[b], false]);
  assert.deepEqual(limited.get(badge), [[], true]);
  assert.deepEqual(limited.get(direct), [[], true]);
  await runner.query('UPDATE interface_legs SET sources_confirmed = false WHERE tenant_id = $1 AND id = $2', [tenantId, course]);
  assert.deepEqual(await coverage(), limited, 'legacy confirmation has no effect on coverage');
  await runner.query('ROLLBACK TO SAVEPOINT coverage');
  const flow = await read(id);
  const delivery = (f: typeof flow, output: string) => f.deliveries.find((row) => row.output_leg_id === output)!;
  assert.equal(flow.deliveries.length, 3);
  assert.deepEqual([flow.route, flow.source_application_id, flow.target_application_id], [null, null, null]);
  assert.equal(flow.usages_by_id.size, 6);
  const [instance] = flow.instances;
  assert.equal(instance.continuity, 'continuous');
  assert.deepEqual(instance.refusals, []);
  assert.equal(instance.branches.length, 4);
  const usage = (legId: string) => instance.usages_by_leg.get(legId)![0].id;
  assert.deepEqual(instance.branches.filter((b) => b.output_leg_id === course).map((b) => b.input_binding_id), [usage(employees)]);
  assert.deepEqual(instance.branches.filter((b) => b.output_leg_id === badge).map((b) => b.step_binding_ids),
    [[usage(combine)], [usage(combine)]]);
  const absence = instance.branches.find((b) => b.output_leg_id === direct)!;
  assert.equal(absence.input_binding_id, absence.output_binding_id);
  assert.deepEqual(flow.anomalies, []);
  assert.equal(flow.contributions.length, 3);
  assert.ok(flow.contributions.every((c) => c.evidence === 'declared'));
  assert.deepEqual(delivery(flow, direct).input_leg_ids, [direct]);
  assert.deepEqual(delivery(flow, badge).input_leg_ids, [directory, employees].sort());
  assert.deepEqual(delivery(flow, badge).step_leg_ids, [combine]);
  assert.deepEqual(delivery(flow, course).input_leg_ids, [employees]);
  assert.deepEqual(delivery(flow, course).step_leg_ids, []);
  assert.equal(flow.legs.find((l) => l.id === direct)!.source_application_id, hr);
  assert.equal(flow.legs.find((l) => l.id === course)!.target_application_id, training);

  const opts = { manager: runner.manager };
  const { crud } = services(runner.manager);
  await assert.rejects(crud.update(id, { integration_route_type: 'direct' }, tenantId, null, opts), ConflictException);
  await reject(runner, 'UPDATE interface_legs SET to_relay_id = $3 WHERE tenant_id = $1 AND id = $2', [tenantId, directory, unused]);
  await reject(runner, 'UPDATE interface_legs SET to_relay_id = $3 WHERE tenant_id = $1 AND id = $2', [tenantId, directory, time], '23514');
  await reject(runner, 'UPDATE applications SET etl_enabled = false WHERE tenant_id = $1 AND id = $2', [tenantId, relay], '23514');
  assert.deepEqual(await read(id), flow);
  // A second relay is independent. A new extraction alone introduces no dependencies.
  const second = leg('extract', 'Sites', ad, other);
  const destination = leg('load', 'Locations', other, training);
  await flush();
  await declare(second, destination);
  await confirm();
  const extra = leg('extract', 'Groups', ad, relay);
  await flush();
  const review = await read(id);
  for (const output of [course, badge, direct]) {
    assert.deepEqual(delivery(review, output), delivery(flow, output));
  }
  assert.deepEqual(delivery(review, destination).input_leg_ids, [second]);
  assert.equal(review.contributions.length, 4);
  assert.ok(!review.contributions.some((p) => p.input_leg_id === extra));
  assert.equal(review.legs.find((l) => l.id === extra)!.flow_label, 'Groups');
  await declare(extra, course);
  await confirm();
  await runner.query('DELETE FROM interface_leg_contributions WHERE tenant_id = $1 AND input_leg_id = $2', [tenantId, employees]);
  await initializeInterfaceRoutes(runner.manager, tenantId, [id]);
  const kept = await read(id);
  assert.deepEqual(delivery(kept, badge).input_leg_ids, [directory]);
  assert.deepEqual(delivery(kept, course).input_leg_ids, [extra]);

  // The same local transformation can also start a path that crosses to a different
  // relay. A new input on the same relay leaves both routes intact.
  const transfer = leg('transform', 'Transfer', relay, other);
  const remote = leg('load', 'Remote', other, training);
  await flush();
  await declare(directory, remote);
  await runner.query(`INSERT INTO interface_delivery_steps (tenant_id, interface_id, output_leg_id, step_leg_id, position)
    VALUES ($1,$2,$3,$4,1), ($1,$2,$3,$5,0)`, [tenantId, id, remote, transfer, combine]);
  await confirm();
  leg('extract', 'New accounts', ad, relay);
  await flush();
  const routes = await read(id);
  assert.deepEqual(delivery(routes, remote).step_leg_ids, [combine, transfer]);
  assert.deepEqual(delivery(routes, badge).step_leg_ids, [combine]);
  assert.deepEqual(delivery(routes, remote).input_leg_ids, [directory]);
  assert.equal(routes.contributions.length, 4);
}

async function legacy(runner: QueryRunner) {
  const { tenantId, app, flush, add } = await reference(runner, 'simple');
  const source = app('Source'), target = app('Target'), next = app('New target');
  const hub = add('applications', { name: 'Hub', etl_enabled: true });
  await flush();
  const { crud, management } = services(runner.manager);
  const opts = { manager: runner.manager };
  const read = reader(runner, tenantId);
  const { id } = await crud.create({ name: 'Orders', business_purpose: 'Orders', source_application_id: source,
    target_application_id: target, data_category: 'master_data', integration_route_type: 'direct' }, tenantId, null, opts);
  assert.equal((await read(id)).legs.length, 1);
  await crud.update(id, { integration_route_type: 'via_middleware', middleware_application_ids: [hub] }, tenantId, null, opts);
  const flow = await read(id);
  assert.equal(flow.contributions.length, 1);
  const output = flow.contributions[0].output_leg_id;
  assert.equal(flow.legs.find((l) => l.id === output)!.target_application_id, target);
  await crud.update(id, { target_application_id: next }, tenantId, null, opts);
  const result = await management.updateLegs(id, { items: [
    { id: output, job_name: 'Send', flow_label: 'Injected', target_application_id: source, sources_confirmed: false },
  ] }, tenantId, null, opts);
  assert.ok(result.items.every((l) => !('flow_label' in l) && !('sources_confirmed' in l) && !('target_application_id' in l)));
  const changed = await read(id);
  const load = changed.legs.find((l) => l.id === output)!;
  assert.deepEqual([load.job_name, load.target_application_id, load.flow_label], ['Send', next, null]);
  assert.deepEqual(changed.deliveries, flow.deliveries);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Copy' }, { applications: 'member' });
  const usageReader = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const { fingerprint } = await crud.previewCopy(id, { ...opts, usageReader });
  const duplicate = await crud.duplicate(id, tenantId, null, { ...opts, usageReader, fingerprint });
  const copy = await read(duplicate.id);
  assert.equal(copy.contributions.length, 1);
  assert.ok(copy.legs.every((leg) => !flow.legs.some((old) => old.id === leg.id)));
  assert.deepEqual(copy.deliveries[0].step_leg_ids, [], 'an unused template is not a transformation');
  assert.deepEqual(await runner.query('SELECT step_leg_id FROM interface_delivery_steps WHERE tenant_id = $1 AND interface_id = $2',
    [tenantId, copy.id]), [{ step_leg_id: copy.legs.find((l) => l.leg_type === 'transform')!.id }]);
  await crud.update(id, { integration_route_type: 'direct', middleware_application_ids: [] }, tenantId, null, opts);
  const direct = await read(id);
  assert.equal(direct.legs.length, 1);
  assert.deepEqual(direct.contributions, []);
  assert.deepEqual(direct.deliveries[0].input_leg_ids, [direct.legs[0].id]);
  assert.deepEqual(await read(copy.id), copy);
}

void runSpecs('Local interface deliveries', [
  ['mixed routes and selective confirmation', () => inRolledBackTransaction(mixed)],
  ['simple creation, edit, endpoint, copy and route replacement', () => inRolledBackTransaction(legacy)],
]);
