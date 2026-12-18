// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { DEFAULT_CLASSIFICATION_CATALOG } from '../../it-ops-settings/classification-catalog';
import { Application } from '../../applications/application.entity';
import { ApplicationsListService } from '../../applications/services/applications-list.service';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { Asset } from '../../assets/asset.entity';
import { AuditService } from '../../audit/audit.service';
import { AuditLog } from '../../audit/audit.entity';
import { Connection } from '../../connections/connection.entity';
import { ConnectionLeg } from '../../connections/connection-leg.entity';
import { ConnectionProtocol } from '../../connections/connection-protocol.entity';
import { ConnectionServer } from '../../connections/connection-server.entity';
import { ConnectionsListService } from '../../connections/services/connections-list.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { parseInterfaceInstanceSelection } from '../interface-instance-selection';
import { InterfaceBindingsManagementService } from '../services/interface-bindings.service';
import type { InterfaceUsageReader } from '../services/interfaces-base.service';
import { seedApps, seedConnection, seedConnectionLink, seedInterface, seedTenant, setCurrentTenant } from './interface-seed-helpers';
import { seedMixedEnvironments } from './interface-usage-reference';

const CATALOG = {
  ...DEFAULT_CLASSIFICATION_CATALOG,
  businessCriticalityLevels: [
    { code: 'alpha_top', label: 'Top', description: '', rank: 40, maxMtdMinutes: 60 },
    { code: 'zulu_low', label: 'Low', description: '', rank: 10, maxMtdMinutes: null },
  ],
};
const settings = { getClassificationCatalog: async () => CATALOG, getSettings: async () => ({ entities: [], connectionTypes: [] }) } as any;

function services(mg: EntityManager) {
  const audit = new AuditService(mg.getRepository(AuditLog));
  return {
    interfaces: new InterfaceBindingsManagementService(mg.getRepository(InterfaceEntity), mg.getRepository(InterfaceLeg),
      mg.getRepository(InterfaceMiddlewareApplication), mg.getRepository(Application), mg.getRepository(InterfaceBinding), settings, audit),
    bindings: new InterfaceBindingsService(mg.getRepository(InterfaceBinding), mg.getRepository(InterfaceEntity),
      mg.getRepository(InterfaceLeg), mg.getRepository(InterfaceMiddlewareApplication), mg.getRepository(AppInstance),
      mg.getRepository(Application), audit, settings),
    connections: new ConnectionsListService(mg.getRepository(Connection), mg.getRepository(ConnectionServer),
      mg.getRepository(ConnectionProtocol), mg.getRepository(ConnectionLeg), mg.getRepository(Asset), settings),
    applications: new ApplicationsListService(mg.getRepository(Application)),
  };
}

const reader = (tenantId: string, values: Partial<InterfaceUsageReader> = { isAdmin: true }) =>
  ({ tenantId, userId: randomUUID(), ...values }) as InterfaceUsageReader;
const appsOnly = { permissions: { applications: 'reader' } } as Partial<InterfaceUsageReader>;

/** § 2.4: two links on the common extraction, read from INT-31 and from its bindings. */
async function sharedExtraction(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const manager = runner.manager;
  const { interfaces, bindings } = services(manager);
  const admin = { manager, usageReader: reader(w.tenantId) };
  const [primary, backup] = w.links;

  const all = await interfaces.listConnectionLinksForInterface(w.labRoute.id, w.tenantId, {}, { manager });
  assert.equal(all.items.length, 4, 'two links, two usages each');
  assert.deepEqual(all.items.map((row) => row.id), [backup.link, backup.link, primary.link, primary.link]);
  assert.deepEqual(all.items.map((row) => [row.environment, row.binding_status, row.leg_type]),
    [['prod', 'active', 'extract'], ['qa', 'active', 'extract'], ['prod', 'active', 'extract'], ['qa', 'active', 'extract']]);
  const qa = await interfaces.listConnectionLinksForInterface(w.labRoute.id, w.tenantId, { environment: 'qa' }, { manager });
  assert.deepEqual(qa.items.map((row) => row.binding_id), [w.labQa.extract, w.labQa.extract]);

  const target = await interfaces.listConnectionLinksForInterface(w.labRoute.id, w.tenantId, {}, admin);
  assert.equal(target.withheld, null);
  assert.deepEqual(target.items.map((item) => [item.id, item.owner, item.shared_config_id, item.notes, item.usage_count]),
    [[backup.link, 'shared_config', w.common, 'Backup', 2], [primary.link, 'shared_config', w.common, 'Primary', 2]]);
  assert.deepEqual(target.items[0].usages, [
    { interface_binding_id: w.labProd.extract, interface_instance_id: w.labProd.id, interface_instance_name: null, environment: 'prod',
      source_environment: 'prod', target_environment: 'prod', leg_type: 'extract', binding_status: 'active' },
    { interface_binding_id: w.labQa.extract, interface_instance_id: w.labQa.id, interface_instance_name: null, environment: 'qa',
      source_environment: 'prod', target_environment: 'prod', leg_type: 'extract', binding_status: 'active' },
  ]);
  const selected = await interfaces.listConnectionLinksForInterface(w.labRoute.id, w.tenantId, {},
    { ...admin, interfaceInstanceSelection: parseInterfaceInstanceSelection({ environment: 'qa' }) });
  assert.deepEqual(selected.items.map((item) => [item.id, item.usages.map((u) => u.interface_binding_id), item.usage_count]),
    [[backup.link, [w.labQa.extract], 1], [primary.link, [w.labQa.extract], 1]]);

  const own = await seedConnection(runner, w.tenantId, 'Own');
  const ownLink = await seedConnectionLink(runner, w.tenantId, own, { interface_binding_id: w.labQa.load });
  const withOwn = await interfaces.listConnectionLinksForInterface(w.labRoute.id, w.tenantId, {}, admin);
  const ownItem = withOwn.items.find((item) => item.id === ownLink)!;
  assert.equal(withOwn.items.length, 3);
  assert.deepEqual([ownItem.owner, ownItem.shared_config_id, ownItem.usages.map((u) => [u.interface_binding_id, u.leg_type])],
    ['binding', null, [[w.labQa.load, 'load']]]);

  // The binding's panel: the links of its configuration, then with their owner and the usages of the physical link.
  const historical = await bindings.listConnectionLinks(w.labQa.extract, w.tenantId, { manager });
  assert.deepEqual(historical.items.map((item) => [item.id, item.interface_binding_id, item.notes, item.connection.name]),
    [[backup.link, w.labQa.extract, 'Backup', 'Backup'], [primary.link, w.labQa.extract, 'Primary', 'Primary']]);
  assert.ok(historical.items.every((item) => !('owner' in item)) && !('withheld' in historical));
  const panel = await bindings.listConnectionLinks(w.labQa.extract, w.tenantId, admin);
  assert.deepEqual(panel, { withheld: null, items: historical.items.map((item) =>
    ({ ...item, owner: 'shared_config', shared_config_id: w.common, usage_count: 2 })) });
  const ownPanel = await bindings.listConnectionLinks(w.labQa.load, w.tenantId, admin);
  assert.deepEqual(ownPanel.items.map((item) => [item.id, item.owner, item.usage_count]), [[ownLink, 'binding', 1]]);
}

/** The effective risk of each link's connection is the one the connections service gives. */
async function effectiveRisk(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const manager = runner.manager;
  const { interfaces, connections } = services(manager);
  await runner.query(`UPDATE interfaces SET criticality = 'alpha_top', contains_pii = true WHERE tenant_id = $1 AND id = $2`,
    [w.tenantId, w.labRoute.id]);
  await runner.query(`UPDATE connections SET risk_mode = 'manual', criticality = 'zulu_low' WHERE tenant_id = $1 AND id = $2`,
    [w.tenantId, w.links[1].connection]);
  const { items } = await interfaces.listConnectionLinksForInterface(w.labRoute.id, w.tenantId, {}, { manager, usageReader: reader(w.tenantId) });
  const listed = new Map((await connections.list(w.tenantId, { limit: 100 }, { manager })).items.map((item: any) => [item.id, item]));
  const pick = ({ effective_criticality, effective_data_class, effective_contains_pii, classification_incomplete }: any) =>
    ({ effective_criticality, effective_data_class, effective_contains_pii, classification_incomplete });
  assert.equal(items.length, 2);
  for (const item of items) assert.deepEqual(pick(item.connection), pick(listed.get(item.connection.id)));
  assert.deepEqual(items.map((item) => [item.connection.name, item.connection.effective_criticality, item.connection.criticality]),
    [['Backup', 'zulu_low', 'zulu_low'], ['Primary', 'alpha_top', null]]);
}

/** Cross rights: no network without Infrastructure, no interface read for a restricted contributor or another tenant. */
async function rights(runner: QueryRunner) {
  const a = await seedMixedEnvironments(runner), b = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, a.tenantId);
  const manager = runner.manager;
  const { interfaces, bindings } = services(manager);
  const read = (tenantId: string, id: string, usageReader: InterfaceUsageReader) =>
    interfaces.listConnectionLinksForInterface(id, tenantId, {}, { manager, usageReader });

  const counted = counting(manager);
  const withheld = await interfaces.listConnectionLinksForInterface(a.labRoute.id, a.tenantId, {},
    { manager: counted.mg, usageReader: reader(a.tenantId, appsOnly) });
  assert.deepEqual(withheld, { items: [], withheld: 'infrastructure' });
  const historical = { manager: counted.mg, historicalReader: reader(a.tenantId, appsOnly) };
  assert.deepEqual(await interfaces.listConnectionLinksForInterface(a.labRoute.id, a.tenantId, {}, historical), withheld);
  assert.deepEqual(await bindings.listConnectionLinks(a.labQa.extract, a.tenantId, historical), withheld);
  assert.ok(counted.sql.length > 0 && counted.sql.every((sql) => !/connection/.test(sql)), 'no network query');
  assert.deepEqual(await bindings.listConnectionLinks(a.labQa.extract, a.tenantId, { manager, usageReader: reader(a.tenantId, appsOnly) }),
    { items: [], withheld: 'infrastructure' });

  const [{ id: role }] = await runner.query("INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor') RETURNING id", [a.tenantId]);
  const [{ id: userId }] = await runner.query(`INSERT INTO users (tenant_id, role_id, email, first_name, last_name)
    VALUES ($1, $2, 'network-read@example.invalid', 'Alex', 'Dupont') RETURNING id`, [a.tenantId, role]);
  const contributor = reader(a.tenantId, { userId, permissions: { applications: 'reader', infrastructure: 'reader' } } as any);
  await assert.rejects(read(a.tenantId, a.labRoute.id, contributor), ForbiddenException);
  await assert.rejects(bindings.listConnectionLinks(a.labQa.extract, a.tenantId, { manager, usageReader: contributor }), ForbiddenException);
  await assert.rejects(read(b.tenantId, b.labRoute.id, reader(b.tenantId)), ForbiddenException, 'a reader of another tenant');
  await assert.rejects(read(a.tenantId, b.labRoute.id, reader(a.tenantId)), NotFoundException);
  await assert.rejects(bindings.listConnectionLinks(b.labQa.extract, a.tenantId, { manager, usageReader: reader(a.tenantId) }), NotFoundException);
  await assert.rejects(interfaces.listConnectionLinksForInterface(b.labRoute.id, a.tenantId, {}, { manager }), NotFoundException);

  const own = (await read(a.tenantId, a.labRoute.id, reader(a.tenantId))).items;
  assert.deepEqual(own.map((item) => item.id).sort(), a.links.map((l) => l.link).sort(), 'only the links of this tenant');
  await assert.rejects(interfaces.listConnectionLinksForInterface(a.labRoute.id, a.tenantId, {},
    { manager, interfaceInstanceSelection: parseInterfaceInstanceSelection({}) } as any), /needs its usage reader/);
}

function counting(mg: EntityManager) {
  const state = { sql: [] as string[], mg: Object.create(mg) as EntityManager };
  state.mg.query = ((sql: string, parameters?: unknown[]) => {
    state.sql.push(sql);
    return mg.query(sql, parameters);
  }) as EntityManager['query'];
  return state;
}

/** As many queries for 1 and 200 links, in both projections. */
async function plan(runner: QueryRunner) {
  const counts: number[][] = [];
  for (const n of [1, 200]) {
    const tenantId = await seedTenant(runner, `network-${n}`);
    const feed = await seedInterface(runner, tenantId, await seedApps(runner, tenantId), { name: 'Feed' });
    await runner.query(`WITH c AS (
        INSERT INTO connections (tenant_id, name, topology, risk_mode)
        SELECT $1, 'Link ' || g, 'server_to_server', 'derived' FROM generate_series(1, $3::int) g RETURNING id)
      INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id) SELECT $1, id, $2 FROM c`,
    [tenantId, feed.bindingId, n]);
    const counted = counting(runner.manager);
    const { interfaces, bindings } = services(counted.mg);
    const opts = { manager: counted.mg, usageReader: reader(tenantId) };
    assert.equal((await interfaces.listConnectionLinksForInterface(feed.id, tenantId, {}, { manager: counted.mg })).items.length, n);
    const historical = counted.sql.length;
    assert.equal((await interfaces.listConnectionLinksForInterface(feed.id, tenantId, {}, opts)).items.length, n);
    const target = counted.sql.length;
    assert.equal((await bindings.listConnectionLinks(feed.bindingId, tenantId, opts)).items.length, n);
    counts.push([historical, target, counted.sql.length]);
  }
  assert.deepEqual(counts[0], counts[1]);
}

/** The application's servers: only with Infrastructure, bounded to the deployments asked for. */
async function mapSummary(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'map-summary');
  const manager = runner.manager;
  const { applications } = services(manager);
  const [{ id: app }] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Laboratory') RETURNING id`, [tenantId]);
  const deployments: string[] = [];
  for (const environment of ['prod', 'qa']) {
    const [{ id: instance }] = await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment)
      VALUES ($1, $2, $3) RETURNING id`, [tenantId, app, environment]);
    const [{ id: asset }] = await runner.query(`INSERT INTO assets (tenant_id, name, kind, provider, environment, status, created_at, updated_at)
      VALUES ($1, $2, 'physical_server', 'on_premise', $3, 'active', now(), now()) RETURNING id`, [tenantId, `lab-${environment}`, environment]);
    await runner.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')`,
      [tenantId, instance, asset]);
    deployments.push(instance);
  }
  const historical = await applications.mapSummary(app, { manager, tenantId });
  assert.deepEqual(historical.assigned_servers.map((s) => s.name), ['lab-prod', 'lab-qa']);
  assert.ok(!('assigned_servers_withheld' in historical));
  assert.deepEqual(await applications.mapSummary(app, { manager, historicalReader: reader(tenantId) }), historical);
  assert.deepEqual(await applications.mapSummary(app, { manager, historicalReader: reader(tenantId, appsOnly) }),
    { ...historical, assigned_servers: [], assigned_servers_withheld: true });
  assert.deepEqual(await applications.mapSummary(app, { manager, tenantId, usageReader: reader(tenantId) }),
    { ...historical, assigned_servers_withheld: false });
  const bounded = await applications.mapSummary(app, { manager, usageReader: reader(tenantId), appInstanceIds: [deployments[1]] });
  assert.deepEqual(bounded.assigned_servers.map((s) => [s.name, s.app_instance_id]), [['lab-qa', deployments[1]]]);
  assert.deepEqual(await applications.mapSummary(app, { manager, usageReader: reader(tenantId, appsOnly) }),
    { ...historical, assigned_servers: [], assigned_servers_withheld: true });
  await assert.rejects(applications.mapSummary(app, { manager, appInstanceIds: [deployments[0]] } as any), /usage reader/);

  // The entry record is the application: Infrastructure alone is refused. A business contributor reads the application
  // as without the projection (the route bounds it to his scope) and its servers are withheld.
  const [{ id: role }] = await runner.query("INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor') RETURNING id", [tenantId]);
  const [{ id: userId }] = await runner.query(`INSERT INTO users (tenant_id, role_id, email, first_name, last_name)
    VALUES ($1, $2, 'map-summary@example.invalid', 'Alex', 'Dupont') RETURNING id`, [tenantId, role]);
  const contributor = reader(tenantId, { userId, permissions: { applications: 'reader', infrastructure: 'reader' } } as any);
  await assert.rejects(applications.mapSummary(app, { manager, usageReader: reader(tenantId, { permissions: { infrastructure: 'reader' } } as any) }),
    ForbiddenException);
  assert.deepEqual(await applications.mapSummary(app, { manager, usageReader: contributor }),
    { ...historical, assigned_servers: [], assigned_servers_withheld: true });
}

/** Without a shared configuration, the binding's historical panel keeps its fields and key order. */
async function historicalShape(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'network-shape');
  const feed = await seedInterface(runner, tenantId, await seedApps(runner, tenantId), { name: 'Feed' });
  const connection = await seedConnection(runner, tenantId, 'Shape');
  const link = await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: feed.bindingId }, 'Primary');
  const [{ connection_reference }] = await runner.query('SELECT connection_reference FROM connections WHERE tenant_id = $1 AND id = $2',
    [tenantId, connection]);
  const { bindings } = services(runner.manager);
  assert.equal(JSON.stringify(await bindings.listConnectionLinks(feed.bindingId, tenantId, { manager: runner.manager })), JSON.stringify({
    items: [{ id: link, interface_binding_id: feed.bindingId, connection_id: connection, notes: 'Primary', connection: {
      id: connection, connection_reference, name: 'Shape', topology: 'server_to_server', lifecycle: 'active',
      criticality: null, data_class: null, contains_pii: false } }],
  }));
}

void runSpecs('interface-network-read', [
  ['§ 2.4 shared extraction from the interface and its bindings', () => inRolledBackTransaction(sharedExtraction)],
  ['effective risk as the connections service', () => inRolledBackTransaction(effectiveRisk)],
  ['cross rights and two tenants', () => inRolledBackTransaction(rights)],
  ['same queries for 1 and 200 links', () => inRolledBackTransaction(plan)],
  ['application map summary', () => inRolledBackTransaction(mapSummary)],
  ['historical fields and key order', () => inRolledBackTransaction(historicalShape)],
]);
