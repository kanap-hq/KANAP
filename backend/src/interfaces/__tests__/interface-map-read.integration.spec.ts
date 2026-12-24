// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { parseInterfaceInstanceSelection, type InterfaceInstanceSelectionInput } from '../interface-instance-selection';
import { readInterfaceFlowMap, type InterfaceFlowMap } from '../interface-flow-map';
import { NO_INTERFACE_TYPE, readInterfaceMap, type InterfaceMap, type InterfaceMapOptions } from '../interface-map-read';
import { readInterfaceUsage } from '../interface-usage-read';
import { assertInterfaceUsageReader, type InterfaceUsageReader } from '../services/interfaces-base.service';
import { Application } from '../../applications/application.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfacesController } from '../interfaces.controller';
import { InterfacesListService } from '../services/interfaces-list.service';
import { InterfacesService } from '../services/interfaces.service';
import { seedTenant, setCurrentTenant } from './interface-seed-helpers';
import {
  seedFork, seedMixedEnvironments, seedParallelRelays, seedTwoSites,
} from './interface-usage-reference';

const reader = (tenantId: string): InterfaceUsageReader => ({ tenantId, userId: randomUUID(), permissions: { applications: 'reader' } });

function options(input: InterfaceInstanceSelectionInput, lifecycles = ['active']): InterfaceMapOptions {
  return { selection: parseInterfaceInstanceSelection(input), lifecycles };
}

function map(runner: QueryRunner, tenantId: string, input: InterfaceInstanceSelectionInput, lifecycles?: string[]) {
  return readInterfaceMap(runner.manager, tenantId, reader(tenantId), options(input, lifecycles));
}

type FlowOptions = Partial<Parameters<typeof readInterfaceFlowMap>[3]> & { permissions?: InterfaceUsageReader['permissions'] };
function flowMap(runner: QueryRunner, tenantId: string, { permissions = { applications: 'reader' }, ...rest }: FlowOptions = {}) {
  return readInterfaceFlowMap(runner.manager, tenantId, { ...reader(tenantId), permissions }, { lifecycles: ['active'], ...rest });
}
/** Each flow by its interface, its ends and the relays between them. */
const drawnFlows = (m: InterfaceFlowMap) => m.interfaces.flatMap((i) => i.flows.map((f) => [i.id, f.source_application_id, ...f.relay_application_ids, f.target_application_id].join(' > '))).sort();

const edges = (m: InterfaceMap) => m.technical.edges;
const edge = (m: InterfaceMap, id: string) => edges(m).find((e) => e.id === id)!;
const usages = (m: InterfaceMap) => edges(m).flatMap((e) => e.usages);
const instances = (m: InterfaceMap) => m.interfaces.map((i) => [i.id, i.instances.map((p) => p.interface_instance_id).sort()]);

/** Run `fn`, then undo what it wrote. */
async function undone(runner: QueryRunner, fn: () => Promise<void>) {
  await runner.query('SAVEPOINT map_case');
  try {
    await fn();
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT map_case');
    await runner.query('RELEASE SAVEPOINT map_case');
  }
}

async function insertOne(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(`${sql} RETURNING id`, params);
  return row.id;
}

/** § 2.4: one physical extraction serves two attachments. */
async function mixedEnvironments(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const all = await map(runner, w.tenantId, { environment: 'all' });
  const common = edge(all, `shared:${w.common}`);
  assert.deepEqual([common.usage_count, common.shared_leg_name, common.usages.map((u) => u.environment).sort()],
    [2, 'Movements', ['prod', 'qa']]);
  assert.deepEqual([common.source_environment, common.target_environment, common.cross_environment,
    common.outside_interface_instance_environment], ['prod', 'prod', false, true]);
  assert.deepEqual([edges(all).length, usages(all).length], [6, 7]);
  assert.equal(usages(all).filter((u) => u.cross_environment).length, 4);
  assert.equal(usages(all).filter((u) => u.outside_interface_instance_environment).length, 5);
  assert.deepEqual(instances(all), [[w.direct, [w.dev]], [w.labRoute.id, [w.labProd.id, w.labQa.id].sort()],
    [w.pharmacyRoute.id, [w.pharmacyQa.id]]]);

  const qa = await map(runner, w.tenantId, { environment: 'qa' });
  assert.deepEqual(edge(qa, `shared:${w.common}`).usages.map((u) => u.interface_instance_id), [w.labQa.id]);
  assert.equal(edge(qa, `shared:${w.common}`).usage_count, 1);
  const used = await map(runner, w.tenantId, { environment: 'qa', used_environment: 'prod' });
  assert.deepEqual(instances(used), [[w.labRoute.id, [w.labQa.id]], [w.pharmacyRoute.id, [w.pharmacyQa.id]]]);
  assert.deepEqual([edges(used).length, usages(used).length], [4, 4]);
  const prod = await map(runner, w.tenantId, { environment: 'prod' });
  assert.deepEqual(instances(prod), [[w.labRoute.id, [w.labProd.id]]]);
  assert.deepEqual(prod.interfaces[0].instances[0].used_environments, ['prod']);

  // Each usage carries its effective endpoints and job name: a shared usage its configuration's, a private one its own.
  await runner.query(`UPDATE interface_shared_configs SET source_endpoint = 'sftp://records/out', target_endpoint = 'mq://hub/in',
    env_job_name = 'MOVE_01' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.common]);
  await runner.query(`UPDATE interface_bindings SET target_endpoint = 'https://warehouse/stock' WHERE tenant_id = $1 AND id = $2`,
    [w.tenantId, w.inventory]);
  const valued = await map(runner, w.tenantId, { environment: 'all' });
  const values = (id: string) => {
    const u = usages(valued).find((row) => row.id === id)!;
    return [u.source_endpoint, u.target_endpoint, u.env_job_name];
  };
  for (const id of [w.labProd.extract, w.labQa.extract]) assert.deepEqual(values(id), ['sftp://records/out', 'mq://hub/in', 'MOVE_01']);
  assert.deepEqual(values(w.inventory), [null, 'https://warehouse/stock', null]);
  assert.deepEqual(values(w.labProd.load), [null, null, null]);
  // Nothing more than these three values of the usage's technical fields.
  assert.deepEqual(Object.keys(usages(valued)[0]).sort(), ['anomalies', 'branch_indices', 'companies', 'cross_environment', 'env_job_name', 'environment', 'id',
    'interface_id', 'interface_instance_id', 'interface_instance_name', 'interface_leg_id', 'leg_type', 'messages', 'outside_interface_instance_environment',
    'source_endpoint', 'source_environment', 'status', 'target_endpoint', 'target_environment']);
}

/** § 2.5: three relays, a passage between two of them only when a usage documents it. */
async function parallelRelays(runner: QueryRunner) {
  const w = await seedParallelRelays(runner, false);
  const relays = new Set([w.relayA, w.relayB, w.relayC]);
  const betweenRelays = (m: InterfaceMap) => edges(m).filter((e) => relays.has(e.source_deployment_id) && relays.has(e.target_deployment_id));
  // A declared EAI without usage, and the first relay as the business source of another route.
  const d = await insertOne(runner, `INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, 'Hub D', true)`, [w.tenantId]);
  const idle = await insertOne(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod')`, [w.tenantId, d]);
  await runner.query(`INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)`,
    [w.tenantId, w.movements.id, d]);
  const [{ lab }] = await runner.query(`SELECT target_application_id AS lab FROM interfaces WHERE tenant_id = $1 AND id = $2`,
    [w.tenantId, w.movements.id]);
  const report = await insertOne(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id,
    target_application_id, data_category, integration_route_type, lifecycle)
    VALUES ($1, 'Relay report', 'Report', $2, $3, 'operational', 'direct', 'active')`, [w.tenantId, w.a, lab]);
  const leg = await insertOne(runner, `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role,
    trigger_type, integration_pattern, data_format, order_index)
    VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0)`, [w.tenantId, report]);
  const reportPath = await insertOne(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    VALUES ($1, $2, 'prod', 'active')`, [w.tenantId, report]);
  const [{ target_instance_id: labProd }] = await runner.query(
    `SELECT target_instance_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.movement.load]);
  await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment,
    source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'prod', $5, $6, 'active')`,
  [w.tenantId, report, reportPath, leg, w.relayA, labProd]);

  const m = await map(runner, w.tenantId, { environment: 'prod' });
  assert.deepEqual([edges(m).length, betweenRelays(m).length], [7, 0]);
  assert.ok(!m.technical.nodes.some((n) => n.id === idle));
  assert.ok(m.interfaces.every((i) => i.instances.every((p) => p.continuity === 'continuous')));
  // Two declared relays and no relay said on the flow: the map by flow names none. A single one is it.
  const flowOf = async (id: string) => (await flowMap(runner, w.tenantId)).interfaces.find((i) => i.id === id)!.flows;
  assert.deepEqual((await flowOf(w.movements.id)).map((f) => [f.route, f.relay_application_ids]), [['via_middleware', []]]);
  assert.deepEqual((await flowOf(w.invoices.id)).map((f) => [f.route, f.relay_application_ids]), [['via_middleware', [w.b]]]);
  assert.deepEqual((await flowOf(report)).map((f) => [f.route, f.source_application_id, f.relay_application_ids]), [['direct', w.a, []]]);
  await undone(runner, async () => {
    await runner.query('UPDATE interface_legs SET target_application_id = $4, from_relay_id = $3, sources_confirmed = false WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.movements.load, d, lab]);
    await runner.query('INSERT INTO interface_leg_contributions (tenant_id, interface_id, input_leg_id, output_leg_id) VALUES ($1, $2, $3, $4)',
      [w.tenantId, w.movements.id, w.movements.extract, w.movements.load]);
    assert.deepEqual((await flowOf(w.movements.id)).map((f) => f.relay_application_ids), [[d]], 'the relay the flow says');
  });
  assert.deepEqual(m.technical.nodes.find((n) => n.id === w.relayA)!.roles.sort(), ['middleware', 'source']);
  const onB = await map(runner, w.tenantId, { environment: 'prod', application_id: w.b, application_role: 'middleware' });
  assert.deepEqual(instances(onB), [[w.invoices.id, [w.invoice.id]]]);

  await undone(runner, async () => {
    // A transformation on the same relay is read in the detail, not drawn.
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment,
      source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'prod', $5, $5, 'active')`,
    [w.tenantId, w.movements.id, w.movement.id, w.movements.transform, w.relayA]);
    const inner = await map(runner, w.tenantId, { environment: 'prod' });
    assert.equal(edges(inner).length, 7);
    assert.deepEqual(inner.technical.nodes.find((n) => n.id === w.relayA)!.internal_usages.map((u) => u.leg_type), ['transform']);
  });
  await undone(runner, async () => {
    // Two relay deployments without a documented passage: reported, nothing drawn between them.
    const other = await insertOne(runner, `INSERT INTO app_instances (tenant_id, application_id, environment, name)
      VALUES ($1, $2, 'prod', 'Second')`, [w.tenantId, w.b]);
    await runner.query(`UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2`,
      [w.tenantId, w.invoice.load, other]);
    const broken = await map(runner, w.tenantId, { environment: 'prod' });
    assert.equal(broken.interfaces.find((i) => i.id === w.invoices.id)!.instances[0].continuity, 'discontinuous');
    assert.equal(betweenRelays(broken).length, 0);
    assert.ok(!edges(broken).some((e) => e.source_deployment_id === w.relayB && e.target_deployment_id === other));
  });
  await undone(runner, async () => {
    await runner.query(`DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.invoice.load]);
    const partial = await map(runner, w.tenantId, { environment: 'prod' });
    assert.equal(partial.interfaces.find((i) => i.id === w.invoices.id)!.instances[0].continuity, 'incomplete');
    assert.ok(!edges(partial).some((e) => e.source_deployment_id === w.relayB));
  });

  const transfer = await seedParallelRelays(runner, true);
  const documented = await map(runner, transfer.tenantId, { environment: 'prod' });
  const passages = edges(documented).filter((e) => [transfer.relayA, transfer.relayB, transfer.relayC].includes(e.source_deployment_id)
    && [transfer.relayA, transfer.relayB, transfer.relayC].includes(e.target_deployment_id));
  assert.deepEqual(passages.map((e) => [e.source_deployment_id, e.target_deployment_id, e.usages[0].leg_type]),
    [[transfer.relayA, transfer.relayB, 'transform']]);
}

/** § 2.1: deployments distinguish the nodes of the map by instance, the map by flow draws applications; companies and lifecycle. */
async function twoSites(runner: QueryRunner) {
  const w = await seedTwoSites(runner);
  {
    await w.addSouth();
    const m = await map(runner, w.tenantId, { environment: 'prod' });
    assert.equal(m.technical.nodes.filter((n) => n.application_id === w.records).length, 2);
    assert.deepEqual([edges(m).length, usages(m).length], [5, 8]);
    assert.deepEqual(instances(m), [[w.labRoute.id, [w.labNorth.id, w.labSouth.id].sort()],
      [w.pharmacyRoute.id, [w.pharmacyNorth.id, w.pharmacySouth.id].sort()]]);
    const applications = [w.records, w.lab, w.pharmacy, w.hub].sort();
    assert.deepEqual(m.nodes.map((n) => n.id).sort(), applications);
    const flowsDrawn = await flowMap(runner, w.tenantId);
    assert.deepEqual(flowsDrawn.nodes.map((n) => n.id).sort(), applications);
    assert.deepEqual(drawnFlows(flowsDrawn), [[w.labRoute.id, w.records, w.hub, w.lab].join(' > '), [w.pharmacyRoute.id, w.records, w.hub, w.pharmacy].join(' > ')].sort());
    assert.deepEqual(flowsDrawn.interfaces.map((i) => [i.id, i.instance_count, i.instance_environments]).sort(),
      [[w.labRoute.id, 3, ['prod', 'qa']], [w.pharmacyRoute.id, 2, ['prod']]].sort());

    await flows(runner, w);

    // The company holds on the instance, the lifecycle on its interface.
    const north = { environment: 'all', companies: [w.north] };
    assert.deepEqual(instances(await map(runner, w.tenantId, north)),
      [[w.labRoute.id, [w.labNorth.id, w.labQa.id].sort()], [w.pharmacyRoute.id, [w.pharmacyNorth.id]]]);
    await runner.query(`UPDATE interfaces SET lifecycle = 'retired' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.pharmacyRoute.id]);
    assert.deepEqual(instances(await map(runner, w.tenantId, north)), [[w.labRoute.id, [w.labNorth.id, w.labQa.id].sort()]]);
    assert.deepEqual(instances(await map(runner, w.tenantId, north, ['retired'])), [[w.pharmacyRoute.id, [w.pharmacyNorth.id]]]);
    assert.deepEqual((await flowMap(runner, w.tenantId)).interfaces.map((i) => i.id), [w.labRoute.id]);
    assert.deepEqual((await flowMap(runner, w.tenantId, { lifecycles: ['retired'] })).interfaces.map((i) => i.id), [w.pharmacyRoute.id]);
    await runner.query(`UPDATE interfaces SET lifecycle = 'active' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.pharmacyRoute.id]);
    await types(runner, w);
  }
}

/** The type of the interface: every type by default, one or several, the interfaces without one, and the applications that follow. */
async function types(runner: QueryRunner, w: Awaited<ReturnType<typeof seedTwoSites>>) {
  await runner.query('UPDATE interfaces SET interface_type = NULL WHERE tenant_id = $1', [w.tenantId]);
  await runner.query(`UPDATE interfaces SET interface_type = 'partner' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.labRoute.id]);
  const typed = async (interfaceTypes?: string[]) => {
    const m = await readInterfaceMap(runner.manager, w.tenantId, reader(w.tenantId), { ...options({ environment: 'prod' }), interfaceTypes });
    assert.deepEqual(m.interface_types, interfaceTypes ?? []);
    return m;
  };
  const shown = (m: InterfaceMap) => m.interfaces.map((i) => i.id).sort();
  const both = [w.labRoute.id, w.pharmacyRoute.id].sort();
  assert.deepEqual(shown(await typed()), both);
  assert.deepEqual(shown(await typed([])), both);
  const partner = await typed(['partner']);
  assert.deepEqual(shown(partner), [w.labRoute.id]);
  assert.deepEqual(partner.nodes.map((n) => n.id).sort(), [w.records, w.hub, w.lab].sort(), 'the applications of the other type leave');
  assert.ok(usages(partner).length > 0 && usages(partner).every((u) => u.interface_id === w.labRoute.id), 'a shared configuration keeps the usages shown');
  assert.deepEqual(shown(await typed([NO_INTERFACE_TYPE])), [w.pharmacyRoute.id]);
  assert.deepEqual(shown(await typed(['partner', NO_INTERFACE_TYPE])), both);
  assert.deepEqual(shown(await typed(['regulatory'])), []);
  for (const [interfaceTypes, expected] of [[['partner'], [w.labRoute.id]], [[NO_INTERFACE_TYPE], [w.pharmacyRoute.id]], [['regulatory'], []]]) {
    const m = await flowMap(runner, w.tenantId, { interfaceTypes });
    assert.deepEqual([m.interfaces.map((i) => i.id), m.interface_types], [expected, interfaceTypes]);
  }
}

/** Messages of each output, one instance with its own list; companies only when a filter bears on them, and only for who reads them. */
async function flows(runner: QueryRunner, w: Awaited<ReturnType<typeof seedTwoSites>>) {
  const { tenantId } = w;
  const set = (name: string) => insertOne(runner, 'INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1, $2, $3)',
    [tenantId, w.pharmacyRoute.id, name]);
  const [orders, bills] = [await set('Orders'), await set('Bills')];
  const send = (message: string, instance: string | null) => runner.query(`INSERT INTO interface_message_links
    (tenant_id, interface_id, output_leg_id, output_type, interface_instance_id, mapping_set_id) VALUES ($1, $2, $3, 'load', $4, $5)`,
  [tenantId, w.pharmacyRoute.id, w.pharmacyRoute.load, instance, message]);
  await send(orders, null);
  await send(bills, w.pharmacySouth.id);
  const read = (input: InterfaceInstanceSelectionInput, permissions: InterfaceUsageReader['permissions']) =>
    readInterfaceMap(runner.manager, tenantId, { ...reader(tenantId), permissions }, options(input));
  const both = { applications: 'reader', companies: 'reader' } as const;
  // What the load of each instance carries.
  const drawn = (m: InterfaceMap, route: string) => usages(m).filter((u) => u.interface_id === route && u.leg_type === 'load')
    .map((u): [string, string[], string[] | null] => [u.interface_instance_id!, u.messages.map((x) => x.name), u.companies && u.companies.map((x) => x.name)]);
  const m = await read({ environment: 'all' }, both);
  assert.deepEqual(new Map(drawn(m, w.pharmacyRoute.id).map(([key, ...rest]) => [key, rest])), new Map([
    [w.pharmacyNorth.id, [['Orders'], ['North']]], [w.pharmacySouth.id, [['Bills'], ['South']]]]));
  // The load and the extract of an instance carry what its output sends.
  for (const usage of usages(m).filter((u) => u.interface_instance_id === w.pharmacySouth.id)) {
    assert.deepEqual([usage.messages.map((x) => x.name), usage.companies?.map((x) => x.name)], [['Bills'], ['South']], usage.leg_type!);
  }
  // The QA instance serves both companies: named only on a map filtered by company, the chosen one first.
  const qa = async (input: InterfaceInstanceSelectionInput, permissions: InterfaceUsageReader['permissions'] = both) =>
    drawn(await read({ environment: 'qa', ...input }, permissions), w.labRoute.id);
  assert.deepEqual(await qa({}), [[w.labQa.id, ['Fields'], []]]);
  assert.deepEqual(await qa({ companies: [w.south] }), [[w.labQa.id, ['Fields'], ['South', 'North']]]);
  assert.deepEqual(await qa({ companies: [w.south] }, { applications: 'reader' }), [[w.labQa.id, ['Fields'], null]]);
  // The companies in use make the whole group; one closed is no longer expected of anybody, and nobody reads them without the right.
  const group = async (permissions: InterfaceUsageReader['permissions'] = both) => (await read({ environment: 'qa' }, permissions)).group_company_ids;
  const inUse: string[] = (await runner.query(`SELECT id::text AS id FROM companies WHERE tenant_id = $1 AND status = 'enabled' ORDER BY id`, [tenantId])).map((c: any) => c.id);
  assert.ok(inUse.includes(w.north) && inUse.includes(w.south));
  assert.deepEqual(await group(), inUse);
  assert.deepEqual(await group({ applications: 'reader' }), []);
  await runner.query('SAVEPOINT closed');
  await runner.query(`UPDATE companies SET disabled_at = now() - interval '1 day', status = 'disabled' WHERE tenant_id = $1 AND id = $2`, [tenantId, w.north]);
  assert.deepEqual(await group(), inUse.length > 2 ? inUse.filter((c) => c !== w.north) : [], 'a single company in use keeps its name');
  await runner.query('ROLLBACK TO SAVEPOINT closed');

  // By flow: the messages of the flow, never an instance's own list; the companies of every instance together.
  const carried = async (options: FlowOptions = {}) => (await flowMap(runner, tenantId, { permissions: both, ...options })).interfaces
    .flatMap((i) => i.flows.map((f) => [i.id, f.messages.map((x) => x.name), f.companies && f.companies.map((x) => x.name)]));
  const of = async (options?: FlowOptions) => new Map((await carried(options)).map(([key, ...rest]) => [key, rest]));
  assert.deepEqual(await of(), new Map([[w.labRoute.id, [['Fields'], []]], [w.pharmacyRoute.id, [['Orders'], []]]]));
  assert.deepEqual((await of({ companyIds: [w.south] })).get(w.pharmacyRoute.id), [['Orders'], ['South', 'North']], 'the chosen company first');
  assert.deepEqual((await of({ permissions: { applications: 'reader' } })).get(w.pharmacyRoute.id), [['Orders'], null]);
  await undone(runner, async () => {
    // Pharmacy runs for North alone: said without a filter, and the interface leaves the map of South.
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $2', [tenantId, w.pharmacySouth.id]);
    assert.deepEqual((await of()).get(w.pharmacyRoute.id), [['Orders'], ['North']]);
    assert.deepEqual([...(await of({ companyIds: [w.south] })).keys()], [w.labRoute.id]);
    // The filter holds for who may not read the companies; without an instance, the companies it could serve decide.
    assert.deepEqual([...(await of({ companyIds: [w.south], permissions: { applications: 'reader' } })).keys()], [w.labRoute.id]);
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', [tenantId, w.pharmacyRoute.id]);
    assert.ok((await of({ companyIds: [w.south] })).has(w.pharmacyRoute.id));
  });
}

/** § 2.3: the Y both ways, three configurations, the shared side once. */
async function forks(runner: QueryRunner) {
  for (const side of ['extract', 'load'] as const) {
    const w = await seedFork(runner, side);
    const m = await map(runner, w.tenantId, { environment: 'prod' });
    assert.equal(m.interfaces.length, 2);
    assert.deepEqual(edges(m).map((e) => [e.provenance, e.usage_count]).sort(),
      [['private', 1], ['private', 1], ['shared', 2]], side);
    assert.equal(edge(m, `shared:${w.common}`).shared_leg_name, 'Movements');
  }
}

async function access(runner: QueryRunner) {
  const a = await seedMixedEnvironments(runner), b = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, a.tenantId);
  const contributor = await seedPerson(runner, a.tenantId, { first: 'Evan', last: 'Lee' },
    { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
  const own = reader(a.tenantId);
  for (const refused of [{ ...own, userId: contributor.id }, { ...own, isAdmin: true, tenantId: b.tenantId },
    { ...own, permissions: { infrastructure: 'admin' } }] as InterfaceUsageReader[]) {
    await assert.rejects(readInterfaceMap(runner.manager, a.tenantId, refused, options({ environment: 'all' })), ForbiddenException);
    await assert.rejects(readInterfaceFlowMap(runner.manager, a.tenantId, refused, { lifecycles: ['active'] }), ForbiddenException);
  }
  const instanceMap = JSON.stringify(await readInterfaceMap(runner.manager, a.tenantId, own, options({ environment: 'all' })));
  assert.ok(instanceMap.includes(a.common) && instanceMap.includes(a.hubProd));
  const byFlow = JSON.stringify(await readInterfaceFlowMap(runner.manager, a.tenantId, own, { lifecycles: ['active'] }));
  assert.ok(byFlow.includes(a.records) && !byFlow.includes(a.hubProd), 'no deployment in the map by flow');
  for (const json of [instanceMap, byFlow]) for (const foreign of [b.tenantId, b.common, b.hubProd, b.sourceQa, b.records, b.hub, b.labRoute.id, b.labQa.id, b.dev]) {
    assert.ok(!json.includes(foreign), foreign);
  }
}

/** A constant number of queries, at most three on top of the shared readers. */
async function plan(runner: QueryRunner) {
  const totals: number[][] = [];
  for (const n of [1, 200]) {
    const tenantId = await seedTenant(runner, `map-plan-${n}`);
    const [source, target]: Array<{ id: string }> = await runner.query(
      `INSERT INTO applications (tenant_id, name) VALUES ($1, 'Plan source'), ($1, 'Plan target') RETURNING id`, [tenantId]);
    const [origin, destination]: Array<{ id: string }> = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment)
      VALUES ($1, $2, 'prod'), ($1, $3, 'prod') RETURNING id`, [tenantId, source.id, target.id]);
    await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
        data_category, integration_route_type, lifecycle)
      SELECT $1, 'Plan ' || n, 'Plan', $2, $3, 'master_data', 'direct', 'active' FROM generate_series(1, $4::int) n`,
    [tenantId, source.id, target.id, n]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
        integration_pattern, data_format, order_index)
      SELECT $1, id, 'direct', 'source', 'target', 'event_based', 'rest_api_sync', 'json', 0 FROM interfaces WHERE tenant_id = $1`,
    [tenantId]);
    await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      SELECT $1, id, 'prod', 'active' FROM interfaces WHERE tenant_id = $1`, [tenantId]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
        environment, source_instance_id, target_instance_id, status)
      SELECT $1, p.interface_id, p.id, l.id, 'prod', $2, $3, 'active'
        FROM interface_instances p JOIN interface_legs l ON l.tenant_id = p.tenant_id AND l.interface_id = p.interface_id
       WHERE p.tenant_id = $1`, [tenantId, origin.id, destination.id]);
    let queries = 0;
    const counted = Object.create(runner.manager) as EntityManager;
    counted.query = ((sql: string, parameters?: unknown[]) => {
      queries += 1;
      return runner.manager.query(sql, parameters);
    }) as EntityManager['query'];
    const m = await readInterfaceMap(counted, tenantId, reader(tenantId), options({ environment: 'prod' }));
    assert.deepEqual([m.interfaces.length, edges(m).length, usages(m).length], [n, n, n]);
    const total = queries;
    queries = 0;
    await assertInterfaceUsageReader(counted, reader(tenantId));
    await readInterfaceUsage(counted, tenantId, m.interfaces.map((i) => i.id));
    // Its own: the kept instances, their interfaces, what they carry, the applications.
    assert.ok(total - queries <= 5, `${total - queries} more queries than the shared readers`);
    queries = 0;
    const byFlow = await readInterfaceFlowMap(counted, tenantId, { ...reader(tenantId), permissions: { applications: 'reader', companies: 'reader' } }, { lifecycles: ['active'] });
    assert.deepEqual([byFlow.interfaces.length, drawnFlows(byFlow).length], [n, n]);
    totals.push([total, queries]);
  }
  assert.deepEqual(totals[0], totals[1], 'the same queries for 1 and 200 instances, by instance and by flow');
}

/** The service: the controller's answer without option, `readInterfaceMap` with the reader; the query never selects. */
async function service(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, w.tenantId);
  const { manager } = runner;
  const list = new InterfacesListService(manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMiddlewareApplication), manager.getRepository(Application), manager.getRepository(InterfaceBinding),
    new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), {} as any));
  const interfaces = new InterfacesService(list, undefined!, undefined!, undefined!);
  const controller = new InterfacesController(interfaces, undefined!, undefined!, undefined!, runner.connection);
  const usageReader = reader(w.tenantId);
  const ctx = { ...usageReader, manager, userRoles: [] } as any;
  const query = { environment: 'qa', lifecycles: 'active' };
  const legacy: any = await controller.getMap(query as any, ctx);
  assert.deepEqual(await interfaces.getMap(query, w.tenantId, { manager }), legacy);
  assert.ok(legacy.interfaces.length > 0 && legacy.interfaces.every((i: any) => !('instances' in i)) && !('technical' in legacy));
  const slipped = { ...query, used_environment: 'prod', usageReader: ctx,
    interfaceInstanceSelection: parseInterfaceInstanceSelection({ environment: 'qa' }) };
  assert.deepEqual(await interfaces.getMap(slipped, w.tenantId, { manager }), legacy);

  const qa = { manager, usageReader, interfaceInstanceSelection: parseInterfaceInstanceSelection({ environment: 'qa' }) };
  assert.deepEqual(await interfaces.getMap({}, w.tenantId, qa), await map(runner, w.tenantId, { environment: 'qa' }));
  const prod = await map(runner, w.tenantId, { environment: 'prod' });
  assert.deepEqual(await interfaces.getMap({}, w.tenantId, { manager, usageReader }), prod);
  // The types of the address: comma-separated or a list, each once.
  assert.deepEqual((await interfaces.getMap({ interface_types: ' Partner,-,partner' }, w.tenantId, { manager, usageReader })).interface_types, ['partner', '-']);
  assert.deepEqual((await interfaces.getMap({ interface_types: ['absent'] }, w.tenantId, { manager, usageReader })).interfaces, []);
  assert.deepEqual(await interfaces.getMap({ ...slipped, environment: 'all' }, w.tenantId, { manager, usageReader }), prod);
  await assert.rejects(interfaces.getMap({}, w.tenantId, { manager, interfaceInstanceSelection: qa.interfaceInstanceSelection }),
    /needs its usage reader/);

  // The map by flow, asked with its own view: it takes no instance filter.
  const byFlow = await controller.getMap({ view: 'flows', environment: 'qa', lifecycles: 'active', interface_types: '-' } as any, ctx);
  assert.deepEqual(byFlow, await flowMap(runner, w.tenantId, { interfaceTypes: ['-'] }));
  await assert.rejects(controller.getMap({ view: 'flows', companies: 'north' } as any, ctx), BadRequestException);
  await assert.rejects(controller.getMap({ view: 'moon' } as any, ctx), BadRequestException);

  const contributor = await seedPerson(runner, w.tenantId, { first: 'Evan', last: 'Lee' },
    { applications: 'reader' }, { exactRoleName: 'Business Contributor' });
  await assert.rejects(controller.getMap({ view: 'flows' } as any, { ...ctx, userId: contributor.id }), ForbiddenException);
  await assert.rejects(controller.getMap(query as any, { ...ctx, userId: contributor.id }), ForbiddenException);
  await assert.rejects(interfaces.getMap({}, w.tenantId, { manager, usageReader: { ...usageReader, userId: contributor.id } }),
    ForbiddenException);
}

void runSpecs('interface-map-read', [
  ['§ 2.4 one extraction serves two attachments', () => inRolledBackTransaction(mixedEnvironments)],
  ['§ 2.5 parallel relays and documented passages', () => inRolledBackTransaction(parallelRelays)],
  ['§ 2.1 deployments, interfaces, companies and lifecycle', () => inRolledBackTransaction(twoSites)],
  ['§ 2.3 the Y both ways', () => inRolledBackTransaction(forks)],
  ['rights and two tenants', () => inRolledBackTransaction(access)],
  ['constant queries for 1 and 200 instances', () => inRolledBackTransaction(plan)],
  ['the service: historical without option, target with its reader', () => inRolledBackTransaction(service)],
]);
