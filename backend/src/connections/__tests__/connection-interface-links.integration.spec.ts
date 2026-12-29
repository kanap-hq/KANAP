// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { DEFAULT_CLASSIFICATION_CATALOG } from '../../it-ops-settings/classification-catalog';
import { Asset } from '../../assets/asset.entity';
import { Connection } from '../connection.entity';
import { ConnectionLeg } from '../connection-leg.entity';
import { ConnectionProtocol } from '../connection-protocol.entity';
import { ConnectionServer } from '../connection-server.entity';
import { ConnectionsController } from '../connections.controller';
import { ConnectionsCrudService } from '../services/connections-crud.service';
import { ConnectionsListService } from '../services/connections-list.service';
import { ConnectionsService } from '../services/connections.service';
import type { InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import { readCrossReadAccess } from '../../interface-connection-links/connection-link-usages';
import {
  seedApps, seedConnection, seedConnectionLink, seedInterface, seedTenant, setCurrentTenant,
} from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments } from '../../interfaces/__tests__/interface-usage-reference';

const CATALOG = {
  ...DEFAULT_CLASSIFICATION_CATALOG,
  businessCriticalityLevels: [
    { code: 'alpha_top', label: 'Top', description: '', rank: 40, maxMtdMinutes: 60 },
    { code: 'zulu_low', label: 'Low', description: '', rank: 10, maxMtdMinutes: null },
  ],
  dataClasses: [{ code: 'secret', label: 'Secret', description: '', rank: 90 }, { code: 'open', label: 'Open', description: '', rank: 3 }],
};
const SETTINGS = { entities: [], connectionTypes: [], lifecycleStates: [{ code: 'active' }], serverRoles: [], hostingTypes: [] };
const TARGET_KEYS = ['withheld', 'usage', 'interface_instance_id', 'derived_link_count',
  'derived_usage_count', 'derived_interface_instance_count', 'derived_counts_withheld'];

function services(mg: EntityManager) {
  const settings = { getClassificationCatalog: async () => CATALOG, getSettings: async () => SETTINGS } as any;
  const repos = [mg.getRepository(Connection), mg.getRepository(ConnectionServer), mg.getRepository(ConnectionProtocol),
    mg.getRepository(ConnectionLeg), mg.getRepository(Asset)] as const;
  const list = new ConnectionsListService(...repos, settings);
  const facade = new ConnectionsService(list, new ConnectionsCrudService(...repos, settings, {} as any), {} as any, {} as any);
  return { list, facade, controller: new ConnectionsController(facade, {} as any) };
}

const reader = (tenantId: string, rights: object = { isAdmin: true }) =>
  ({ tenantId, userId: randomUUID(), ...rights }) as InterfaceUsageReader;
const infraOnly = (tenantId: string) => reader(tenantId, { permissions: { infrastructure: 'reader' } });

function counting(mg: EntityManager) {
  const state = { queries: 0, mg: Object.create(mg) as EntityManager };
  state.mg.query = ((sql: string, parameters?: unknown[]) => {
    state.queries += 1;
    return mg.query(sql, parameters);
  }) as EntityManager['query'];
  return state;
}

/** The statements a read sends, the repository ones included (the query runner sees them all). */
async function sentBy(runner: QueryRunner, read: () => Promise<unknown>): Promise<number> {
  const query = runner.query;
  let sent = 0;
  runner.query = ((...args: Parameters<QueryRunner['query']>) => { sent += 1; return query.apply(runner, args); }) as QueryRunner['query'];
  try {
    await read();
  } finally {
    runner.query = query;
  }
  return sent;
}

const counts = (instances: number | null, usages: number | null, links: number | null, interfaces = instances && 1) => ({
  derived_interface_count: interfaces, derived_interface_instance_count: instances, derived_usage_count: usages,
  derived_link_count: links, derived_counts_withheld: instances === null,
});
const countsOf = (item: Record<string, unknown>) => Object.fromEntries(Object.keys(counts(0, 0, 0)).map((key) => [key, item[key]]));
const noTargetKey = (value: unknown) => assert.ok(!TARGET_KEYS.some((key) => JSON.stringify(value).includes(`"${key}"`)));

/** § 2.4: each connection has one link per flow that uses it. */
async function twoFlows(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const { list, facade } = services(runner.manager);
  const opts = { manager: runner.manager }, target = { ...opts, usageReader: reader(w.tenantId) };
  for (const { connection, link, qaLink } of w.links) {
    const historical = await list.listInterfaceLinks(connection, w.tenantId, opts);
    assert.deepEqual(historical.items.map((r) => [r.id, r.binding_id, r.environment, r.binding_status, r.interface_name]),
      [[link, w.labProd.extract, 'prod', 'active', 'Lab movements'], [qaLink, w.labQa.extract, 'qa', 'active', 'Lab movements']]);
    noTargetKey(historical);
    const links = await list.listInterfaceLinks(connection, w.tenantId, target);
    assert.ok(links.withheld === null);
    assert.deepEqual([links.interface_count, links.interface_instance_count, links.usage_count, links.link_count], [1, 2, 2, 2]);
    assert.deepEqual(links.items.map(({ id, usage: u }) => [id, u.interface_binding_id, u.interface_id, u.interface_instance_id, u.environment,
      u.binding_status, !!u.source_deployment && !!u.target_deployment]),
    [[link, w.labProd.extract, w.labRoute.id, w.labProd.id, 'prod', 'active', true], [qaLink, w.labQa.extract, w.labRoute.id, w.labQa.id, 'qa', 'active', true]]);
    assert.deepEqual(countsOf(await facade.get(connection, w.tenantId, target)), counts(2, 2, 2));
  }

  await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [w.tenantId, [w.labProd.extract, w.labQa.extract]]);
  const [primary] = w.links;
  assert.deepEqual((await list.listInterfaceLinks(primary.connection, w.tenantId, opts)).items, []);
  const kept = await list.listInterfaceLinks(primary.connection, w.tenantId, target);
  assert.ok(kept.withheld === null);
  assert.deepEqual([kept.items, kept.interface_count, kept.interface_instance_count, kept.usage_count, kept.link_count], [[], 0, 0, 0, 0]);
  const detail = await facade.get(primary.connection, w.tenantId, target);
  assert.deepEqual([detail.effective_criticality, detail.effective_data_class, detail.classification_incomplete], [null, null, true]);
  assert.deepEqual(countsOf(detail), counts(0, 0, 0, 0));
}

/** The picker leaves out a flow already linked, before the limit, in the tenant only. */
async function linkOptions(runner: QueryRunner) {
  const a = await seedMixedEnvironments(runner), b = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, a.tenantId);
  const { list } = services(runner.manager);
  const opts = { manager: runner.manager };
  const [primary] = a.links;
  await seedConnectionLink(runner, a.tenantId, primary.connection, { interface_binding_id: a.pharmacyQa.extract });
  const offered = (await list.listInterfaceLinkOptions(primary.connection, a.tenantId, {}, opts)).items.map((o) => o.binding_id);
  for (const linked of [a.labProd.extract, a.labQa.extract, a.pharmacyQa.extract]) assert.ok(!offered.includes(linked));
  assert.ok(offered.includes(a.labProd.load) && offered.includes(a.inventory));

  const spare = await seedConnection(runner, a.tenantId, 'Spare');
  const options = await list.listInterfaceLinkOptions(spare, a.tenantId, {}, { ...opts, usageReader: reader(a.tenantId) });
  assert.ok(options.withheld === null);
  const own = options.items.find((o) => o.binding_id === a.pharmacyQa.extract)!;
  assert.equal(own.interface_instance_id, a.pharmacyQa.id);
  // Each end names its application, and an application's name finds the flows it takes part in.
  const applicationNames = new Map<string, string>((await runner.query('SELECT id, name FROM applications WHERE tenant_id = $1', [a.tenantId]))
    .map((row: { id: string; name: string }) => [row.id, row.name]));
  for (const option of options.items) {
    for (const end of [option.source_deployment!, option.target_deployment!]) {
      assert.equal(end.application_name, applicationNames.get(end.application_id));
      assert.ok(end.application_name);
    }
  }
  const searched = own.source_deployment!;
  const bySource = await list.listInterfaceLinkOptions(spare, a.tenantId, { q: searched.application_name!.toUpperCase() }, { ...opts, usageReader: reader(a.tenantId) });
  assert.ok(bySource.items.some((o) => o.binding_id === own.binding_id));
  const bIds = [b.labProd.extract, b.labQa.extract, b.pharmacyQa.extract, b.inventory];
  assert.ok(options.items.every((o) => !bIds.includes(o.binding_id)));
  await assert.rejects(list.listInterfaceLinkOptions(b.links[0].connection, a.tenantId, {}, opts), NotFoundException);
  await assert.rejects(list.listInterfaceLinks(b.links[0].connection, a.tenantId, opts), NotFoundException);

  // 51 candidates, the first one already linked: 50 left, all of them within the default limit, in a stable order.
  const tenantId = await seedTenant(runner, 'options-limit');
  const apps = await seedApps(runner, tenantId);
  const feeds: Array<{ name: string; bindingId: string }> = [];
  for (let n = 0; n < 51; n++) {
    const name = `Feed ${String(n % 26).padStart(2, '0')}`;
    feeds.push({ name, ...(await seedInterface(runner, tenantId, apps, { name })) });
  }
  const connection = await seedConnection(runner, tenantId, 'Limit');
  await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: feeds[0].bindingId });
  const expected = feeds.slice(1).sort((x, y) => x.name.localeCompare(y.name) || x.bindingId.localeCompare(y.bindingId))
    .map((f) => f.bindingId);
  const page = async (query: object) => (await list.listInterfaceLinkOptions(connection, tenantId, query, opts)).items.map((o) => o.binding_id);
  assert.deepEqual(await page({}), expected);
  assert.deepEqual(await page({ limit: 10 }), expected.slice(0, 10));
}

/** The derived risk follows the interfaces, keeps a manual connection, and counts distinct usages. */
async function risk(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const { facade } = services(runner.manager);
  const opts = { manager: runner.manager }, target = { ...opts, usageReader: reader(w.tenantId) };
  const [primary, backup] = w.links.map((l) => l.connection);
  await runner.query(`UPDATE interfaces SET criticality = 'alpha_top', data_class = 'secret', contains_pii = true
    WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.labRoute.id]);
  for (const id of [primary, backup]) assert.equal((await facade.get(id, w.tenantId, opts)).effective_criticality, 'alpha_top');
  await runner.query(`UPDATE connections SET risk_mode = 'manual', criticality = 'zulu_low', data_class = 'open'
    WHERE tenant_id = $1 AND id = $2`, [w.tenantId, backup]);
  const manual = await facade.get(backup, w.tenantId, target);
  assert.deepEqual([manual.effective_criticality, manual.effective_data_class, manual.derived_interface_count], ['zulu_low', 'open', 1]);

  // A second link reaches the same interface instance: nothing is counted twice.
  await seedConnectionLink(runner, w.tenantId, primary, { interface_binding_id: w.labProd.load });
  const [server] = await runner.query(`INSERT INTO assets (tenant_id, name, kind, provider, environment, status, is_cluster, created_at, updated_at)
    VALUES ($1, 'Server', 'physical_server', 'on_premise', 'prod', 'active', false, now(), now()) RETURNING id`, [w.tenantId]);
  await runner.query('UPDATE connections SET source_asset_id = $2 WHERE tenant_id = $1 AND id = $3', [w.tenantId, server.id, primary]);
  const expected = counts(2, 3, 3);
  const links = await facade.listInterfaceLinks(primary, w.tenantId, target);
  assert.deepEqual(links.withheld === null && [links.interface_count, links.interface_instance_count, links.usage_count, links.link_count], [1, 2, 3, 3]);
  assert.deepEqual(countsOf(await facade.get(primary, w.tenantId, target)), expected);
  const listed = (await facade.list(w.tenantId, { limit: 100 }, target)).items.find((c) => c.id === primary)!;
  assert.deepEqual([countsOf(listed), listed.linked_interface_count], [expected, 1]);
  assert.deepEqual(countsOf((await facade.listByAsset(server.id, w.tenantId, target)).items[0]), expected);
  const drawn = (await facade.map(w.tenantId, { environment: 'prod' }, target)).connections.find((c) => c.id === primary)!;
  assert.deepEqual([countsOf(drawn), drawn.criticality], [expected, 'alpha_top']);
  assert.deepEqual(countsOf((await facade.effectiveRiskByIds(w.tenantId, [primary], target)).get(primary)!), expected);
  noTargetKey([await facade.get(primary, w.tenantId, opts), await facade.list(w.tenantId, {}, opts),
    await facade.listByAsset(server.id, w.tenantId, opts), await facade.map(w.tenantId, { environment: 'prod' }, opts),
    [...(await facade.effectiveRiskByIds(w.tenantId, [primary], opts)).values()]]);
}

/** Interface data read from a connection needs Applications; the connection itself needs Infrastructure. */
async function crossRights(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const { facade } = services(runner.manager);
  const [primary] = w.links.map((l) => l.connection);
  const as = (usageReader: InterfaceUsageReader) => ({ manager: runner.manager, usageReader });
  await runner.query(`UPDATE interfaces SET criticality = 'alpha_top' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.labRoute.id]);

  const accessQueries = await sentBy(runner, () => readCrossReadAccess(runner.manager, infraOnly(w.tenantId)));
  const withheld = { items: [], withheld: 'applications' };
  const linksQueries = await sentBy(runner, async () => assert.deepEqual(
    await facade.listInterfaceLinks(primary, w.tenantId, as(infraOnly(w.tenantId))), withheld));
  // The access read, then the existence of the connection (one more query, by its repository): nothing about interfaces.
  assert.equal(linksQueries, accessQueries + 1, 'no other query');
  assert.deepEqual(await facade.listInterfaceLinkOptions(primary, w.tenantId, {}, as(infraOnly(w.tenantId))), withheld);
  const other = await seedTenant(runner, 'links-other');
  const foreign = await seedConnection(runner, other, 'Foreign');
  await setCurrentTenant(runner, w.tenantId);
  for (const connection of [randomUUID(), foreign]) {
    await assert.rejects(facade.listInterfaceLinks(connection, w.tenantId, as(infraOnly(w.tenantId))), NotFoundException);
    await assert.rejects(facade.listInterfaceLinkOptions(connection, w.tenantId, {}, as(infraOnly(w.tenantId))), NotFoundException);
  }
  // The tenant asked for must be the reader's.
  await assert.rejects(facade.listInterfaceLinks(foreign, other, as(reader(w.tenantId))), ForbiddenException);
  await assert.rejects(facade.list(other, {}, as(reader(w.tenantId))), ForbiddenException);

  // Without Applications, the network reads keep their effective risk; the interface counts are null and flagged.
  const [server] = await runner.query(`INSERT INTO assets (tenant_id, name, kind, provider, environment, status, is_cluster, created_at, updated_at)
    VALUES ($1, 'Server', 'physical_server', 'on_premise', 'prod', 'active', false, now(), now()) RETURNING id`, [w.tenantId]);
  await runner.query('UPDATE connections SET source_asset_id = $2 WHERE tenant_id = $1 AND id = $3', [w.tenantId, server.id, primary]);
  const none = counts(null, null, null, null);
  const byAsset = (await facade.listByAsset(server.id, w.tenantId, as(infraOnly(w.tenantId)))).items[0];
  assert.deepEqual([countsOf(byAsset), byAsset.effective_criticality], [none, 'alpha_top']);
  const drawn = (await facade.map(w.tenantId, { environment: 'prod' }, as(infraOnly(w.tenantId)))).connections.find((c) => c.id === primary)!;
  assert.deepEqual([countsOf(drawn), drawn.criticality], [none, 'alpha_top']);
  const risk = (await facade.effectiveRiskByIds(w.tenantId, [primary], as(infraOnly(w.tenantId)))).get(primary)!;
  assert.deepEqual([countsOf(risk), risk.effective_criticality, risk.classification_incomplete], [none, 'alpha_top', true]);
  const detail = await facade.get(primary, w.tenantId, as(infraOnly(w.tenantId)));
  assert.deepEqual([countsOf(detail), detail.effective_criticality], [counts(null, null, null, null), 'alpha_top']);
  const listed = await facade.list(w.tenantId, {}, as(infraOnly(w.tenantId)));
  assert.ok(listed.items.every((c) => c.linked_interface_count === null && c.derived_counts_withheld));
  assert.ok(!JSON.stringify([detail, listed]).includes('Lab movements'));

  const refused = async (usageReader: InterfaceUsageReader) => {
    await assert.rejects(facade.listInterfaceLinks(primary, w.tenantId, as(usageReader)), ForbiddenException);
    await assert.rejects(facade.get(primary, w.tenantId, as(usageReader)), ForbiddenException);
  };
  await refused(reader(w.tenantId, { permissions: { applications: 'reader' } }));
  await refused(reader(randomUUID()));
  const [{ id: role }] = await runner.query("INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor') RETURNING id", [w.tenantId]);
  const [{ id: userId }] = await runner.query(`INSERT INTO users (tenant_id, role_id, email, first_name, last_name)
    VALUES ($1, $2, 'links-contributor@example.invalid', 'Alex', 'Dupont') RETURNING id`, [w.tenantId, role]);
  // A Business Contributor reads the connection as without the projection; the interface side is withheld from him.
  const contributor = { tenantId: w.tenantId, userId, permissions: { applications: 'reader', infrastructure: 'reader' } } as InterfaceUsageReader;
  assert.deepEqual(await facade.listInterfaceLinks(primary, w.tenantId, as(contributor)), { items: [], withheld: 'applications' });
  const seen = await facade.get(primary, w.tenantId, as(contributor));
  assert.deepEqual([countsOf(seen), seen.effective_criticality], [none, 'alpha_top']);
}

/** The public routes answer the historical projection, whatever the request carries. */
async function historicalContract(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const { facade, controller } = services(runner.manager);
  const opts = { manager: runner.manager };
  const [primary] = w.links.map((l) => l.connection);
  const slipped = { usageReader: reader(w.tenantId), usage_reader: 'admin', withheld: 'applications' };
  const req = { tenant: { id: w.tenantId }, queryRunner: { manager: runner.manager }, user: { sub: randomUUID() }, isAdmin: true, ...slipped };
  const network = { ...req, isAdmin: false, permissions: { infrastructure: 'reader' } };
  assert.deepEqual(await controller.listInterfaceLinkOptions(primary, slipped, network), { items: [], withheld: 'applications' });
  assert.deepEqual(await controller.listInterfaceLinks(primary, network), { items: [], withheld: 'applications' });
  const pairs: Array<[unknown, unknown]> = [
    [await controller.listInterfaceLinks(primary, req), await facade.listInterfaceLinks(primary, w.tenantId, opts)],
    [await controller.listInterfaceLinkOptions(primary, slipped, req), await facade.listInterfaceLinkOptions(primary, w.tenantId, {}, opts)],
    [await controller.get(primary, req), await facade.get(primary, w.tenantId, opts)],
    [await controller.list(slipped, req), await facade.list(w.tenantId, {}, opts)],
  ];
  for (const [routed, served] of pairs) {
    assert.deepEqual(routed, served);
    noTargetKey(routed);
  }
}

/** The historical answers keep the fields and key order they had before the usages. */
async function historicalShape(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'links-shape');
  const apps = await seedApps(runner, tenantId);
  const feed = await seedInterface(runner, tenantId, apps, { name: 'Feed', criticality: 'alpha_top' });
  const spare = await seedInterface(runner, tenantId, apps, { name: 'Spare' });
  const connection = await seedConnection(runner, tenantId, 'Shape');
  const link = await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: feed.bindingId });
  const rows: Array<{ id: string; interface_reference: string; interface_id: string }> =
    await runner.query('SELECT id, interface_reference, interface_id FROM interfaces WHERE tenant_id = $1', [tenantId]);
  const refs = new Map(rows.map((r) => [r.id, r]));
  const deployment = (id: string, application_id: string) =>
    ({ id, application_id, environment: 'prod', name: null, companies: [], shared: true, alone: true });
  const head = (i: { id: string }, name: string) => ({ interface_id: i.id, interface_reference: refs.get(i.id)!.interface_reference,
    interface_code: refs.get(i.id)!.interface_id, interface_name: name, environment: 'prod', leg_type: 'direct',
    source_endpoint: null, target_endpoint: null, pattern: 'rest_api_sync', binding_status: 'proposed' });
  const ends = { source_deployment: deployment(apps.sourceInstance, apps.source), target_deployment: deployment(apps.targetInstance, apps.target) };
  const { list } = services(runner.manager);
  const opts = { manager: runner.manager };
  const linked = { id: link, binding_id: feed.bindingId, ...head(feed, 'Feed'), interface_lifecycle: 'active', interface_criticality: 'alpha_top',
    interface_data_class: null, interface_contains_pii: false, source_application_id: apps.source, target_application_id: apps.target, ...ends };
  assert.equal(JSON.stringify(await list.listInterfaceLinks(connection, tenantId, opts)), JSON.stringify({ items: [linked] }));
  assert.equal(JSON.stringify(await list.listInterfaceLinkOptions(connection, tenantId, {}, opts)),
    JSON.stringify({ items: [{ binding_id: spare.bindingId, ...head(spare, 'Spare'), ...ends }] }));
}

/** As many queries for 1 and 200 links, in both projections. */
async function plan(runner: QueryRunner) {
  const seen: number[][] = [];
  for (const n of [1, 200]) {
    const tenantId = await seedTenant(runner, `connection-links-${n}`);
    const apps = await seedApps(runner, tenantId);
    const connection = await seedConnection(runner, tenantId, 'Many');
    await runner.query(`WITH i AS (
        INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id,
                                data_category, integration_route_type, lifecycle)
        SELECT $1, 'Feed ' || g, 'Test', $2, $3, 'master_data', 'direct', 'active' FROM generate_series(1, $4::int) g RETURNING id),
      l AS (INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
                                        integration_pattern, data_format, order_index)
        SELECT $1, id, 'direct', 'source', 'target', 'event_based', 'rest_api_sync', 'json', 0 FROM i RETURNING id, interface_id),
      p AS (INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        SELECT $1, id, 'prod', 'active' FROM i RETURNING id, interface_id),
      b AS (INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
        SELECT $1, l.interface_id, p.id, l.id, 'prod', $5, $6 FROM l JOIN p ON p.interface_id = l.interface_id RETURNING id)
      INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id) SELECT $1, $7, id FROM b`,
    [tenantId, apps.source, apps.target, n, apps.sourceInstance, apps.targetInstance, connection]);
    const counted = counting(runner.manager);
    const { list, facade } = services(counted.mg);
    const target = { manager: counted.mg, usageReader: reader(tenantId) };
    const sizes = [(await list.listInterfaceLinks(connection, tenantId, { manager: counted.mg })).items.length];
    const links = await list.listInterfaceLinks(connection, tenantId, target);
    sizes.push(links.withheld === null ? links.link_count : -1);
    assert.deepEqual(sizes, [n, n]);
    await facade.get(connection, tenantId, target);
    seen.push([counted.queries]);
  }
  assert.deepEqual(seen[0], seen[1]);
}

void runSpecs('connection-interface-links', [
  ['§ 2.4 the flows of each connection', () => inRolledBackTransaction(twoFlows)],
  ['link options', () => inRolledBackTransaction(linkOptions)],
  ['derived risk and its counts', () => inRolledBackTransaction(risk)],
  ['cross rights', () => inRolledBackTransaction(crossRights)],
  ['historical contract', () => inRolledBackTransaction(historicalContract)],
  ['historical fields and key order', () => inRolledBackTransaction(historicalShape)],
  ['as many queries for 1 and 200 links', () => inRolledBackTransaction(plan)],
]);
