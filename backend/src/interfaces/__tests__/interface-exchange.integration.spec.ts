// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { initializeInterfaceRoutes } from '../../common/interface-route-backfill';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { readConnectionLinkUsages } from '../../interface-connection-links/connection-link-usages';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { readInterfaceExchanges } from '../interface-exchange-read';
import { readInterfaceUsage } from '../interface-usage-read';
import type { InterfaceUsageReader } from '../services/interfaces-base.service';
import { services } from './interface-instance.fixtures';
import { setCurrentTenant } from './interface-seed-helpers';
import { reference, seedMixedEnvironments, seedTwoSites } from './interface-usage-reference';

const reader = (tenantId: string): InterfaceUsageReader =>
  ({ tenantId, userId: randomUUID(), permissions: { applications: 'reader', infrastructure: 'reader' } });
const read = (runner: QueryRunner, who: InterfaceUsageReader, ids: string[]) =>
  readInterfaceExchanges(runner.manager, who, ids, services(runner.manager).settings);
type Flow = Awaited<ReturnType<typeof read>>[number];

const addresses = { source_endpoint: '/out/data.csv', target_endpoint: '/in/data.csv' };
const field = { path: 'header.currency', type: 'string', extension: { original: true, extra: [1, 2] } };

/** The eleven historical shapes share deployments, never a parent inferred from those deployments. */
async function historicalRows(runner: QueryRunner) {
  const { tenantId, add, flush, app, deploy, definition, route, intf, leg } = await reference(runner, 'exchanges');
  const source = app('Source'), target = app('Target'), hub = app('Relay'), hub2 = app('Other relay');
  const origin = deploy(source), qa = deploy(target, 'qa'), first = deploy(target), second = deploy(target);
  const a = deploy(hub), b = deploy(hub2);
  const spec = definition('extract', source, hub, 'Common input');
  const shared = add('interface_shared_configs', { shared_leg_id: spec, source_instance_id: origin, target_instance_id: a,
    status: 'active', env_job_name: 'Common', ...addresses, authentication_mode: 'key', trigger_details: 'Daily',
    monitoring_url: 'monitor', env_notes: 'Shared', integration_tool_application_id: hub });
  const network = add('connections', { name: 'Link', topology: 'server_to_server', risk_mode: 'derived' });
  const ids = new Map<number, string>();
  const direct = intf(1, 'Orders', source, target, 'direct');
  ids.set(1, direct);
  const directLeg = leg(direct, 'direct', 'source', 'target', 0);
  const attached = add('interface_instances', { interface_id: direct, environment: 'qa', lifecycle: 'proposed' });
  add('interface_bindings', { interface_id: direct, interface_instance_id: attached, interface_leg_id: directLeg,
    environment: 'qa', source_instance_id: origin, target_instance_id: qa, status: 'active', target_endpoint: '/orders' });
  const mapping_set_id = add('interface_mapping_sets', { interface_id: direct, name: 'Orders' });
  add('interface_message_links', { interface_id: direct, output_leg_id: directLeg, output_type: 'direct', mapping_set_id });
  for (const [title, count] of [['Head', 18], ['Item', 22]] as const) {
    const group_id = add('interface_mapping_groups', { interface_id: direct, mapping_set_id, title, order_index: title === 'Head' ? 0 : 1 });
    for (let n = 0; n < count; n++) {
      add('interface_mapping_rules', { interface_id: direct, mapping_set_id, group_id, title: `${title} ${n}`, order_index: n,
        applies_to_leg_id: directLeg, environment_scope: ['qa'], condition_text: 'Condition', remarks: 'Keep',
        source_bindings: JSON.stringify([n ? { path: `source.${n}` } : field]),
        target_bindings: JSON.stringify([{ path: `${title}.${n}`, extension: n }]) });
    }
  }

  for (let n = 2; n <= 11; n++) {
    const via = route(n, `Transfer ${n}`, source, target, hub, n === 6 ? spec : undefined);
    const interface_id = via.id;
    ids.set(n, interface_id);
    const otherRelay = n === 4 || n === 8;
    if (otherRelay) add('interface_middleware_applications', { interface_id, application_id: hub2 });
    const lifecycle = n === 5 || n === 7 ? 'proposed' : n === 9 || n === 11 ? 'retired' : 'active';
    for (const destination of n === 6 || n === 10 ? [first, second] : [first]) {
      const interface_instance_id = add('interface_instances', { interface_id, environment: 'prod', lifecycle,
        name: n === 7 ? 'North' : null });
      if (n === 7) continue;
      const bind = (interface_leg_id: string, source_instance_id: string, target_instance_id: string,
        status: string | null, extra = {}) => add('interface_bindings', {
          interface_id, interface_instance_id, interface_leg_id, environment: 'prod', source_instance_id, target_instance_id, status, ...extra,
        });
      const extraction = n === 6
        ? bind(via.extract, origin, a, null, { shared_config_id: shared, shared_leg_id: spec })
        : bind(via.extract, origin, a, n === 3 ? 'proposed' : n === 9 || n === 11 ? 'retired' : 'active',
          { ...addresses, env_job_name: destination === first ? 'Extract' : 'Second job' });
      if (n === 2) add('interface_connection_links', { interface_binding_id: extraction, connection_id: network });
      if ([3, 8, 11].includes(n)) bind(via.transform, a, otherRelay ? b : a, n === 11 ? 'retired' : 'active');
      if (n !== 5) bind(via.load, otherRelay ? b : a, destination,
        n === 3 || n === 11 ? 'retired' : n === 6 && destination === second ? 'proposed' : 'active');
    }
  }
  add('interface_connection_links', { shared_config_id: shared, connection_id: network });
  await flush();
  return { tenantId, ids, shared };
}

/** Compare every field of the historical projections by identity, including unknown extension keys. */
async function compare(runner: QueryRunner, tenantId: string, flows: Flow[]) {
  const ids = flows.map((flow) => flow.id);
  const old = await readInterfaceUsage(runner.manager, tenantId, ids);
  const links = await readConnectionLinkUsages(runner.manager, tenantId, { interfaceIds: ids });
  const usages = flows.flatMap((f) => f.instances.flatMap((p) => p.usages));
  const byId = new Map(usages.map((u) => [u.id, u]));
  assert.equal(usages.length, old.bindings.length);
  assert.equal(byId.size, old.bindings.length);
  assert.equal(flows.flatMap((f) => f.legs).length, old.legs.length);
  for (const leg of old.legs) {
    const current = flows.find((f) => f.id === leg.interface_id)!.legs.find((l) => l.id === leg.id)!;
    const { source_application_id, target_application_id, flow_label, ...original } = current;
    assert.deepEqual(original, leg);
  }
  for (const binding of old.bindings) {
    const { effective_job_name, data_format, format_origin, effective_status, links: actual, ...original } = byId.get(binding.id)!;
    assert.deepEqual(original, binding);
    const leg = old.legs.find((l) => l.id === binding.interface_leg_id)!;
    assert.deepEqual([effective_job_name, data_format, format_origin, effective_status],
      [binding.shared_config_id ? binding.env_job_name : binding.env_job_name ?? leg.job_name, leg.data_format, leg.provenance, binding.status]);
    assert.deepEqual(actual!.map((l) => [l.id, l.connection_id, l.shared_config_id, l.interface_binding_id, l.notes]).sort(),
      links.filter((l) => l.interface_binding_id === binding.id)
        .map((l) => [l.link_id, l.connection_id, l.shared_config_id, l.shared_config_id ? null : binding.id, l.notes]).sort());
  }
  const parents = flows.flatMap((f) => f.instances);
  assert.equal(parents.filter((p) => p.usages.length).length, old.paths.length);
  for (const path of old.paths) {
    const current = parents.find((p) => p.id === path.id)!;
    for (const key of ['interface_id', 'environment', 'name', 'continuity', 'cross_environment', 'used_environments',
      'outside_interface_instance_environment', 'provisional', 'restriction', 'effective_company_ids', 'out_of_rule'] as const) {
      assert.deepEqual(current[key], path[key], key);
    }
    assert.equal(current.computed_lifecycle, path.lifecycle);
    assert.deepEqual(current.usages.map((u) => u.id), path.usages.map((u) => u.id));
  }
  return old;
}

async function snapshot(runner: QueryRunner, tenantId: string) {
  const tables = ['interfaces', 'interface_legs', 'interface_instances', 'interface_instance_companies', 'interface_bindings',
    'interface_shared_legs', 'interface_shared_configs', 'interface_connection_links', 'interface_mapping_sets',
    'interface_mapping_groups', 'interface_mapping_rules', 'audit_log'];
  return runner.query(tables.map((table) =>
    `SELECT '${table}' AS family, jsonb_agg(to_jsonb(t) ORDER BY t.id) AS rows FROM ${table} t WHERE t.tenant_id = $1`
  ).join(' UNION ALL '), [tenantId]);
}

async function history(runner: QueryRunner) {
  const { tenantId, ids, shared } = await historicalRows(runner);
  const who = reader(tenantId);
  const before = await snapshot(runner, tenantId);
  const flows = await read(runner, who, [...ids.values()]);
  assert.deepEqual(await read(runner, who, [...ids.values()].reverse()), flows);
  assert.deepEqual(await snapshot(runner, tenantId), before, 'identical rows, dates and audit log');
  const old = await compare(runner, tenantId, flows);
  const at = (n: number) => flows.find((f) => f.id === ids.get(n))!;
  const parents = flows.flatMap((f) => f.instances);
  const usages = parents.flatMap((p) => p.usages);
  const counts = [flows.length, flows.flatMap((f) => f.legs).length, parents.length, usages.length,
    new Set(usages.map((u) => u.configuration_key)).size, new Set(usages.flatMap((u) => u.links!.map((l) => l.id))).size];
  assert.deepEqual(counts, [11, 31, 13, 25, 24, 2]);
  assert.deepEqual([old.legs.length, old.paths.length, old.bindings.length,
    new Set(old.bindings.map((u) => u.configuration_key)).size], [31, 12, 25, 24]);
  assert.deepEqual(flows.flatMap((f) => f.anomalies), []);
  assert.equal(parents.every((p) => p.refusals?.length === 0), true);
  for (const n of ids.keys()) {
    const f = at(n);
    assert.equal(f.lifecycle, 'active');
    assert.equal(f.contributions.length, n === 1 ? 0 : 1);
    for (const p of f.instances) {
      assert.equal(p.computed_lifecycle, n === 7 ? null : n === 11 ? 'retired' : 'active', `L${n}`);
      assert.equal(p.lifecycle_differs, [1, 5, 7, 9].includes(n));
      assert.equal(p.continuity, n === 4 ? 'discontinuous' : n === 5 || n === 7 ? 'incomplete' : 'continuous');
      if (![4, 5, 7].includes(n)) assert.deepEqual(p.signals, []);
    }
  }
  const [direct] = at(1).instances;
  assert.deepEqual([direct.environment, direct.cross_environment, direct.outside_interface_instance_environment], ['qa', true, true]);
  assert.equal(direct.usages.length, 1);
  assert.equal(at(1).legs.length, 1);
  assert.deepEqual(at(2).instances[0].legacy_signals, [
    { code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: [at(2).legs[1].id] },
  ]);
  const { sets, groups, rules } = at(1).mapping;
  assert.equal(sets.length, 1);
  assert.deepEqual(groups.map((g) => [g.title, rules.filter((r) => r.group_id === g.id).length]), [['Head', 18], ['Item', 22]]);
  const first = rules.filter((r) => !r.order_index);
  assert.equal(first.length, 2);
  for (const rule of first) {
    assert.deepEqual(rule.source_bindings, [field]);
    assert.deepEqual(rule.target_bindings, [{ path: `${rule.title.split(' ')[0]}.0`, extension: 0 }]);
    assert.deepEqual([rule.condition_text, rule.remarks, rule.environment_scope], ['Condition', 'Keep', ['qa']]);
  }
  const [gap] = at(4).instances;
  assert.deepEqual(gap.signals, [
    { code: 'INTERFACE_PATH_MISSING_RELAY', binding_ids: gap.usages.map((u) => u.id) },
    { code: 'INTERFACE_PATH_INCOMPLETE', interface_leg_ids: [at(4).legs[1].id] },
  ]);
  assert.equal(at(4).contributions[0].evidence, 'historical_pair');
  assert.equal(at(5).instances[0].signals?.[0].code, 'INTERFACE_PATH_INCOMPLETE');
  const [empty] = at(7).instances;
  assert.deepEqual([empty.name, empty.usages, empty.provisional], ['North', [], true]);
  assert.ok(!old.paths.some((p) => p.id === empty.id));
  for (const n of [6, 10]) {
    const same = at(n).instances.flatMap((p) => p.usages);
    assert.deepEqual([at(n).instances.length, same.length, new Set(same.map((u) => u.configuration_key)).size],
      [2, 4, n === 6 ? 3 : 4]);
    const extracts = same.filter((u) => u.leg_type === 'extract');
    assert.equal(new Set(extracts.map((u) => u.target_instance_id)).size, 1);
    assert.equal(new Set(same.filter((u) => u.leg_type === 'load').map((u) => u.target_instance_id)).size, 2);
    if (n === 6) {
      assert.deepEqual(at(n).instances.map((p) => p.flow_number), [1, 2]);
      assert.deepEqual([...new Set(extracts.flatMap((u) => u.links!.map((l) => l.shared_config_id)))], [shared]);
      assert.equal(new Set(extracts.flatMap((u) => u.links!.map((l) => l.id))).size, 1);
      assert.ok(extracts.every((u) => u.effective_status === 'active' && u.source_endpoint === addresses.source_endpoint
        && u.target_endpoint === addresses.target_endpoint && u.effective_job_name === 'Common' && u.data_format === 'csv'));
    } else assert.deepEqual(at(n).instances.map((p) => p.auto_name).sort(), ['Extract', 'Second job']);
  }
  for (const n of ids.keys()) {
    const f = at(n);
    const documented = [3, 8, 11].includes(n);
    assert.deepEqual(f.deliveries[0].step_leg_ids, documented ? [f.legs[1].id] : []);
  }
  const countsAfter = await initializeInterfaceRoutes(runner.manager, tenantId, [...ids.values()]);
  assert.deepEqual([countsAfter.routes, countsAfter.pairs], [11, 10]);
  assert.deepEqual(await read(runner, who, [...ids.values()]), flows, 'the persisted projection preserves the complete read');
  console.log('Historical cases (interfaces, legs, parents, usages, owners, links):', counts);
}

async function access(runner: QueryRunner) {
  const local = await seedMixedEnvironments(runner);
  const other = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, local.tenantId);
  const who = reader(local.tenantId);
  const ids = [local.labRoute.id, local.labRoute.id, other.labRoute.id, other.direct, other.labQa.id, other.common];
  const contributor = await seedPerson(runner, who.tenantId, { first: 'Test', last: 'Contributor' },
    { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
  for (const refused of [reader(other.tenantId), { ...who, userId: contributor.id }, { ...who, permissions: { infrastructure: 'admin' } }]) {
    await assert.rejects(read(runner, refused, ids), ForbiddenException);
  }
  assert.deepEqual(await read(runner, who, [other.labRoute.id]), []);
  const all = await read(runner, who, ids);
  assert.deepEqual(all.map((f) => f.id), [local.labRoute.id]);
  const [flow] = all;
  await compare(runner, who.tenantId, all);
  assert.equal(flow.mapping.rules[0].group_id, null);
  const [limited] = await read(runner, { ...who, permissions: { applications: 'reader' } }, ids);
  assert.equal(limited.withheld, 'infrastructure');
  assert.ok(limited.instances.every((p) => p.usages.every((u) => u.links === null)));
  const visible = JSON.stringify(limited);
  for (const id of [other.tenantId, other.common, other.hubProd, other.qaRule, ...local.links.flatMap((l) => [l.link, l.connection])]) {
    assert.ok(!visible.includes(id));
  }
  assert.deepEqual(limited.instances.map((p) => p.computed_lifecycle), ['active', 'active']);
}

async function restrictions(runner: QueryRunner) {
  const w = await seedTwoSites(runner);
  await w.addSouth();
  const [empty] = await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    VALUES ($1, $2, 'prod', 'proposed') RETURNING id`, [w.tenantId, w.labRoute.id]);
  await runner.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id)
    VALUES ($1, $2, $3)`, [w.tenantId, empty.id, w.south]);
  await runner.query(`UPDATE interface_instance_companies SET company_id = $3
    WHERE tenant_id = $1 AND interface_instance_id = $2`, [w.tenantId, w.labNorth.id, w.south]);
  await runner.query(`UPDATE interface_shared_legs SET job_name = 'Default job' WHERE tenant_id = $1 AND id = $2`,
    [w.tenantId, w.extract]);
  const who = reader(w.tenantId);
  const ids = [w.labRoute.id, w.pharmacyRoute.id];
  const flows = await read(runner, who, ids);
  await compare(runner, w.tenantId, flows);
  const lab = flows.find((f) => f.id === w.labRoute.id)!;
  const vacant = lab.instances.find((p) => p.id === empty.id)!;
  assert.deepEqual([vacant.restriction, vacant.provisional, vacant.computed_lifecycle], [[w.south], true, null]);
  const north = lab.instances.find((p) => p.id === w.labNorth.id)!;
  assert.ok(north.out_of_rule && north.usages.some((u) => u.out_of_rule));
  await runner.query('UPDATE interface_instances SET name = NULL WHERE tenant_id = $1 AND interface_id = $2',
    [w.tenantId, w.pharmacyRoute.id]);
  const [named] = await read(runner, { ...who, permissions: { applications: 'reader', companies: 'reader' } }, [w.pharmacyRoute.id]);
  assert.deepEqual(named.instances.map((p) => p.auto_name).sort(), ['North', 'South']);
  const [unnamed] = await read(runner, who, [w.pharmacyRoute.id]);
  assert.ok(unnamed.instances.every((p) => !p.auto_name && p.name === null));
  assert.equal(lab.usages_by_id.get(w.labNorth.extract)!.effective_job_name, null, 'a shared null is explicit');
  const privateUsage = lab.usages_by_id.get(w.labQa.extract)!;
  assert.deepEqual([privateUsage.provenance, privateUsage.format_origin, privateUsage.effective_job_name],
    ['private', 'shared', 'Default job']);
  // Fed by two deployments of the records, the instance of the north is no longer named after one of them.
  await runner.query("UPDATE app_instances SET name = 'Lille' WHERE tenant_id = $1 AND id = (SELECT source_instance_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2)", [w.tenantId, w.pharmacyNorth.extract]);
  const titled = async () => (await read(runner, who, [w.pharmacyRoute.id]))[0].instances.find((p) => p.id === w.pharmacyNorth.id)!.auto_name;
  assert.equal(await titled(), 'Lille');
  await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
    SELECT n.tenant_id, n.interface_id, n.interface_instance_id, n.environment, n.interface_leg_id, s.source_instance_id, n.target_instance_id, 'active'
      FROM interface_bindings n JOIN interface_bindings s ON s.tenant_id = n.tenant_id AND s.id = $3 WHERE n.tenant_id = $1 AND n.id = $2`,
  [w.tenantId, w.pharmacyNorth.extract, w.pharmacySouth.extract]);
  assert.equal(await titled(), undefined);
  const all = flows.flatMap((f) => [...f.usages_by_id.values()]);
  assert.equal(new Set(all.map((u) => u.configuration_key)).size, 7, 'shared across interfaces, private in QA');
}

async function volume(runner: QueryRunner) {
  const { tenantId, flush, app, deploy, route, path, mapping } = await reference(runner, 'exchange-volume');
  const source = app('Source'), target = app('Target'), hub = app('Hub');
  const from = deploy(source), to = deploy(target), relay = deploy(hub);
  const ids = Array.from({ length: 100 }, (_, index) => {
    const via = route(index + 1, `Transfer ${index}`, source, target, hub);
    path(via, 'prod', from, relay, to);
    mapping(via.id, via.load, ['prod'], via.load);
    return via.id;
  });
  await flush();
  const counts: number[] = [];
  const original = runner.query;
  try {
    for (const batch of [ids.slice(0, 1), ids]) {
      let count = 0;
      runner.query = function (sql: string, ...args: unknown[]) {
        assert.match(sql, /^\s*SELECT/i);
        count++;
        return Reflect.apply(original, runner, [sql, ...args]);
      } as QueryRunner['query'];
      const flows = await read(runner, reader(tenantId), batch);
      assert.equal(flows.length, batch.length);
      assert.ok(flows.every((f) => f.usages_by_id.size === 2));
      counts.push(count);
    }
  } finally {
    runner.query = original;
  }
  assert.ok(counts[0] > 0);
  assert.equal(counts[0], counts[1]);
  console.log('Exchange read queries for 1 and 100 interfaces:', counts);
}

async function missingAndHistorical(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const who = reader(w.tenantId);
  await runner.query(`UPDATE tenants SET metadata = '{"it_ops":{"lifecycle_states":[{"code":"pilot","label":"Pilot"}]}}'
    WHERE id = $1`, [w.tenantId]);
  for (const [status, expected] of [['paused', 'active'], ['enabled', 'active'], ['pilot', 'pilot'], ['unknown', null], [' ', null]]) {
    await runner.query('UPDATE interface_bindings SET status = $3 WHERE tenant_id = $1 AND id = $2',
      [w.tenantId, w.inventory, status]);
    const [flow] = await read(runner, who, [w.direct]);
    assert.equal(flow.instances[0].computed_lifecycle, expected, status!);
    assert.equal(flow.usages_by_id.get(w.inventory)!.status, status);
    if (!expected) assert.equal(flow.anomalies[0].code, status?.trim() ? 'unknown_status' : 'missing_status');
  }

  // The composite FK prevents an orphan on disk. Simulate an incomplete configuration read only.
  await runner.query("UPDATE interface_bindings SET status = 'retired' WHERE tenant_id = $1 AND id = $2",
    [w.tenantId, w.labProd.load]);
  const original = runner.manager.query;
  try {
    runner.manager.query = (async (sql: string, params?: unknown[]) =>
      /FROM interface_shared_configs\b/.test(sql) ? [] : original.call(runner.manager, sql, params)) as typeof original;
    const [flow] = await read(runner, who, [w.labRoute.id]);
    assert.equal(flow.anomalies.filter((a) => a.code === 'missing_shared_config').length, 2);
    assert.equal(flow.instances.find((p) => p.id === w.labProd.id)!.computed_lifecycle, 'active', 'a missing configuration does not erase the local status');
    assert.equal(flow.instances.find((p) => p.id === w.labQa.id)!.computed_lifecycle, 'active');
  } finally {
    runner.manager.query = original;
  }
}

void runSpecs('Internal interface exchanges', [
  ['historical comparisons', () => inRolledBackTransaction(history)],
  ['module rights and tenant isolation', () => inRolledBackTransaction(access)],
  ['restrictions, provisional coverage, private and shared definitions', () => inRolledBackTransaction(restrictions)],
  ['legacy values, custom codes and missing configurations', () => inRolledBackTransaction(missingAndHistorical)],
  ['constant query count', () => inRolledBackTransaction(volume)],
]);
