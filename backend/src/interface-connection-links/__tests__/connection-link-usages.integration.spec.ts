// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { DEFAULT_CLASSIFICATION_CATALOG } from '../../it-ops-settings/classification-catalog';
import { Asset } from '../../assets/asset.entity';
import { Connection } from '../../connections/connection.entity';
import { ConnectionLeg } from '../../connections/connection-leg.entity';
import { ConnectionProtocol } from '../../connections/connection-protocol.entity';
import { ConnectionServer } from '../../connections/connection-server.entity';
import { ConnectionsListService } from '../../connections/services/connections-list.service';
import { readEffectiveRiskOfConnections } from '../../connections/services/connections-base.service';
import type { InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import {
  seedApps, seedConnection, seedConnectionLink, seedInterface, seedTenant, setCurrentTenant,
} from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments } from '../../interfaces/__tests__/interface-usage-reference';
import { readConnectionLinkUsages, readCrossReadAccess, type ConnectionLinkUsageBounds } from '../connection-link-usages';

const CATALOG = {
  ...DEFAULT_CLASSIFICATION_CATALOG,
  businessCriticalityLevels: [
    { code: 'alpha_top', label: 'Top', description: '', rank: 40, maxMtdMinutes: 60 },
    { code: 'zulu_low', label: 'Low', description: '', rank: 10, maxMtdMinutes: null },
  ],
  dataClasses: [
    { code: 'secret', label: 'Secret', description: '', rank: 90 },
    { code: 'open', label: 'Open', description: '', rank: 3 },
  ],
};

function connectionsService(mg: EntityManager) {
  const settings = { getClassificationCatalog: async () => CATALOG, getSettings: async () => ({ entities: [], connectionTypes: [] }) };
  return new ConnectionsListService(mg.getRepository(Connection), mg.getRepository(ConnectionServer),
    mg.getRepository(ConnectionProtocol), mg.getRepository(ConnectionLeg), mg.getRepository(Asset), settings as any);
}

function counting(mg: EntityManager) {
  const state = { queries: 0, mg: Object.create(mg) as EntityManager };
  state.mg.query = ((sql: string, parameters?: unknown[]) => {
    state.queries += 1;
    return mg.query(sql, parameters);
  }) as EntityManager['query'];
  return state;
}

function sameIds(actual: Array<string | null>, expected: string[]) {
  assert.deepEqual([...actual].sort(), [...expected].sort());
}

async function unusedConfig(runner: QueryRunner, w: Awaited<ReturnType<typeof seedMixedEnvironments>>) {
  const [row] = await runner.query(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id,
    target_instance_id, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [w.tenantId, w.extract, w.sourceQa, w.hubProd]);
  return row.id as string;
}

/** § 2.4: two links on the common configuration, each serving the production and QA instances. */
async function sharedLinks(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const read = (by: ConnectionLinkUsageBounds) => readConnectionLinkUsages(runner.manager, w.tenantId, by);
  const connections = w.links.map((l) => l.connection);
  const all = await read({ connectionIds: connections });
  assert.equal(all.length, 4);
  assert.deepEqual(all.map((u) => [u.connection_id, u.link_id]),
    [...all].sort((a, b) => a.connection_id.localeCompare(b.connection_id) || a.link_id.localeCompare(b.link_id))
      .map((u) => [u.connection_id, u.link_id]), 'stable order');
  for (const { connection, link } of w.links) {
    const rows = all.filter((u) => u.connection_id === connection);
    assert.deepEqual(new Set(rows.map((u) => `${u.link_id} ${u.owner} ${u.shared_config_id} ${u.interface_id}`)),
      new Set([`${link} shared_config ${w.common} ${w.labRoute.id}`]));
    sameIds(rows.map((u) => u.interface_instance_id), [w.labProd.id, w.labQa.id]);
    sameIds(rows.map((u) => u.interface_binding_id), [w.labProd.extract, w.labQa.extract]);
  }
  const qa = await read({ interfaceInstanceIds: [w.labQa.id] });
  sameIds(qa.map((u) => u.link_id), w.links.map((l) => l.link));
  assert.ok(qa.every((u) => u.interface_binding_id === w.labQa.extract && u.environment === 'qa'));
  assert.equal((await read({ bindingIds: [w.labProd.extract], connectionIds: [connections[0]] })).length, 1);

  const counted = counting(runner.manager);
  assert.deepEqual(await readConnectionLinkUsages(counted.mg, w.tenantId, { connectionIds: connections, interfaceIds: [] }), []);
  assert.equal(counted.queries, 0, 'an empty bound reads nothing');
  await assert.rejects(readConnectionLinkUsages(counted.mg, w.tenantId, {}), /at least one bound/);
}

/** A private link has one usage; a configuration without usage keeps its link and brings no interface. */
async function ownersAndUnusedConfiguration(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const read = (by: ConnectionLinkUsageBounds) => readConnectionLinkUsages(runner.manager, w.tenantId, by);
  const own = await seedConnection(runner, w.tenantId, 'Private');
  const ownLink = await seedConnectionLink(runner, w.tenantId, own, { interface_binding_id: w.pharmacyQa.extract }, 'Own');
  assert.deepEqual(await read({ connectionIds: [own] }), [{
    tenant_id: w.tenantId, link_id: ownLink, connection_id: own, notes: 'Own', owner: 'binding', shared_config_id: null,
    interface_binding_id: w.pharmacyQa.extract, interface_id: w.pharmacyRoute.id, interface_instance_id: w.pharmacyQa.id,
    environment: 'qa', interface_leg_id: w.pharmacyRoute.extract,
  }]);

  const config = await unusedConfig(runner, w);
  const spare = await seedConnection(runner, w.tenantId, 'Spare', { contains_pii: true });
  const spareLink = await seedConnectionLink(runner, w.tenantId, spare, { shared_config_id: config });
  const [primary] = w.links;
  await seedConnectionLink(runner, w.tenantId, primary.connection, { shared_config_id: config });
  const [row] = await read({ connectionIds: [spare] });
  assert.deepEqual([row.link_id, row.owner, row.shared_config_id, row.interface_binding_id, row.interface_id,
    row.interface_instance_id, row.environment], [spareLink, 'shared_config', config, null, null, null, null]);
  assert.equal((await read({ connectionIds: [spare] })).length, 1);
  assert.equal((await read({ interfaceIds: [w.labRoute.id] })).length, 4, 'bounded by interface, only the usages');

  await runner.query(`UPDATE interfaces SET criticality = 'alpha_top', data_class = 'secret', contains_pii = true
    WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.labRoute.id]);
  const risks = await readEffectiveRiskOfConnections(runner.manager, w.tenantId, [spare, primary.connection], CATALOG);
  assert.deepEqual(risks.get(spare), {
    effective_criticality: null, effective_data_class: null, effective_contains_pii: true, derived_interface_count: 0,
    classification_incomplete: true, interface_instance_count: 0, usage_count: 0, link_count: 1,
  });
  assert.deepEqual(risks.get(primary.connection), {
    effective_criticality: 'alpha_top', effective_data_class: 'secret', effective_contains_pii: true, derived_interface_count: 1,
    classification_incomplete: false, interface_instance_count: 2, usage_count: 2, link_count: 2,
  });
}

/** The risk of the two connections of § 2.4 through the real service, then manual, then usages cut. */
async function derivedRisk(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const svc = connectionsService(runner.manager);
  const [primary, backup] = w.links.map((l) => l.connection);
  await runner.query(`UPDATE interfaces SET criticality = 'alpha_top', data_class = 'secret', contains_pii = true
    WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.labRoute.id]);
  const risk = (ids: string[]) => (svc as any).computeEffectiveRiskForConnections(w.tenantId, ids.map((id) => ({ id })), runner.manager);
  const derived = { effective_criticality: 'alpha_top', effective_data_class: 'secret', effective_contains_pii: true,
    derived_interface_count: 1, classification_incomplete: false };
  assert.deepEqual(await risk([primary, backup]), new Map([[primary, derived], [backup, derived]]));
  const top = await svc.list(w.tenantId, { filters: JSON.stringify({ criticality: { filterType: 'set', values: ['alpha_top'] } }),
    limit: 100 }, { manager: runner.manager });
  // Both connections are created in one transaction: their default order is not fixed, so compare by name.
  assert.deepEqual(top.items.map((item: any) => [item.name, item.derived_interface_count]).sort(), [['Backup', 1], ['Primary', 1]]);

  await runner.query(`UPDATE connections SET risk_mode = 'manual', criticality = 'zulu_low', data_class = 'open'
    WHERE tenant_id = $1 AND id = $2`, [w.tenantId, backup]);
  assert.deepEqual((await risk([backup])).get(backup), { ...derived, effective_criticality: 'zulu_low',
    effective_data_class: 'open', effective_contains_pii: false });

  await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
    [w.tenantId, [w.labProd.extract, w.labQa.extract]]);
  assert.deepEqual((await risk([primary])).get(primary), { effective_criticality: null, effective_data_class: null,
    effective_contains_pii: false, derived_interface_count: 0, classification_incomplete: true });
  const [kept] = await readConnectionLinkUsages(runner.manager, w.tenantId, { connectionIds: [primary] });
  assert.deepEqual([kept.link_id, kept.interface_binding_id], [w.links[0].link, null]);
  assert.equal((await readEffectiveRiskOfConnections(runner.manager, w.tenantId, [primary], CATALOG)).get(primary)?.link_count, 1);
}

async function tenantIsolation(runner: QueryRunner) {
  const a = await seedMixedEnvironments(runner), b = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, a.tenantId);
  const read = (tenantId: string, by: ConnectionLinkUsageBounds) => readConnectionLinkUsages(runner.manager, tenantId, by);
  const both = [a, b].flatMap((w) => w.links.map((l) => l.connection));
  sameIds([...new Set((await read(a.tenantId, { connectionIds: both })).map((u) => u.link_id))], a.links.map((l) => l.link));
  assert.deepEqual(await read(a.tenantId, { interfaceIds: [b.labRoute.id] }), []);
  assert.deepEqual(await read(a.tenantId, { interfaceInstanceIds: [b.labQa.id] }), []);
  assert.deepEqual(await read(a.tenantId, { bindingIds: [b.labQa.extract] }), []);
  assert.deepEqual(await read(b.tenantId, { connectionIds: both }), []);
  const risks = await readEffectiveRiskOfConnections(runner.manager, a.tenantId, both, CATALOG);
  sameIds([...risks.keys()], a.links.map((l) => l.connection));
}

/** One query for 1 and 200 links. */
async function plan(runner: QueryRunner) {
  for (const n of [1, 200]) {
    const tenantId = await seedTenant(runner, `links-${n}`);
    const feed = await seedInterface(runner, tenantId, await seedApps(runner, tenantId), { name: 'Feed' });
    await runner.query(`WITH c AS (
        INSERT INTO connections (tenant_id, name, topology, risk_mode)
        SELECT $1, 'Link ' || g, 'server_to_server', 'derived' FROM generate_series(1, $3::int) g RETURNING id)
      INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id) SELECT $1, id, $2 FROM c`,
    [tenantId, feed.bindingId, n]);
    const counted = counting(runner.manager);
    assert.equal((await readConnectionLinkUsages(counted.mg, tenantId, { interfaceIds: [feed.id] })).length, n);
    assert.equal(counted.queries, 1, `${n} links`);
  }
}

async function crossReadAccess(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'cross-read');
  const access = (reader: object) => readCrossReadAccess(runner.manager, { tenantId, userId: randomUUID(), ...reader } as InterfaceUsageReader);
  const both = { applications: 'reader', infrastructure: 'reader' };
  assert.deepEqual(await access({ isAdmin: true }), { applications: true, infrastructure: true });
  assert.deepEqual(await access({ permissions: { applications: 'reader' } }), { applications: true, infrastructure: false });
  assert.deepEqual(await access({ permissions: { infrastructure: 'admin' } }), { applications: false, infrastructure: true });
  const [{ id: contributorRole }] = await runner.query(
    "INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor') RETURNING id", [tenantId]);
  const [{ id: userId }] = await runner.query(`INSERT INTO users (tenant_id, role_id, email, first_name, last_name)
    VALUES ($1, $2, 'cross-read@example.invalid', 'Alex', 'Dupont') RETURNING id`, [tenantId, contributorRole]);
  assert.deepEqual(await access({ userId, permissions: both }), { applications: false, infrastructure: false });
  const [{ id: appRole }] = await runner.query("INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Applications') RETURNING id", [tenantId]);
  await runner.query("INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'applications', 'reader')",
    [tenantId, appRole]);
  await runner.query('INSERT INTO user_roles (tenant_id, role_id, user_id) VALUES ($1, $2, $3)', [tenantId, appRole, userId]);
  assert.deepEqual(await access({ userId, permissions: both }), { applications: true, infrastructure: false });
  await assert.rejects(access({ tenantId: randomUUID(), isAdmin: true }), ForbiddenException);
  await assert.rejects(access({ userId: 'someone', isAdmin: true }), ForbiddenException);
}

void runSpecs('connection-link-usages', [
  ['§ 2.4 links on the common configuration', () => inRolledBackTransaction(sharedLinks)],
  ['private link and configuration without usage', () => inRolledBackTransaction(ownersAndUnusedConfiguration)],
  ['derived risk through both owners', () => inRolledBackTransaction(derivedRisk)],
  ['two tenants', () => inRolledBackTransaction(tenantIsolation)],
  ['one query for 1 and 200 links', () => inRolledBackTransaction(plan)],
  ['cross read access', () => inRolledBackTransaction(crossReadAccess)],
]);
