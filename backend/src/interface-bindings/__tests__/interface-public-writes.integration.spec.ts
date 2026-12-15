// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { EntityManager, QueryRunner } from 'typeorm';
import { Asset } from '../../assets/asset.entity';
import { DEFAULT_CLASSIFICATION_CATALOG } from '../../it-ops-settings/classification-catalog';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { RecordHistoryService } from '../../audit/record-history.service';
import { PermissionGuard } from '../../auth/permission.guard';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { Connection } from '../../connections/connection.entity';
import { ConnectionLeg } from '../../connections/connection-leg.entity';
import { ConnectionProtocol } from '../../connections/connection-protocol.entity';
import { ConnectionServer } from '../../connections/connection-server.entity';
import { ConnectionsController } from '../../connections/connections.controller';
import { ConnectionsCrudService } from '../../connections/services/connections-crud.service';
import { ConnectionsListService } from '../../connections/services/connections-list.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedApps, seedConnection, seedConnectionLink, seedInterface, seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments } from '../../interfaces/__tests__/interface-usage-reference';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceBindingsController } from '../interface-bindings.controller';

// The public writes of bindings and network links follow the rules of the interface commands: the history
// of each link and the risk mode of its connection, a binding that uses a shared configuration has no link
// of its own, the restriction of the instance written into, and a cell between environments stays in its instance.

function connectionServices(mg: EntityManager) {
  const read = async () => ({ lifecycleStates: [{ code: 'active' }] });
  const settings = { getSettings: read, getSettingsForWrite: read, getClassificationCatalog: async () => DEFAULT_CLASSIFICATION_CATALOG } as any;
  const repos = [mg.getRepository(Connection), mg.getRepository(ConnectionServer), mg.getRepository(ConnectionProtocol),
    mg.getRepository(ConnectionLeg), mg.getRepository(Asset)] as const;
  return { list: new ConnectionsListService(...repos, settings), crud: new ConnectionsCrudService(...repos, settings, new AuditService(mg.getRepository(AuditLog))) };
}

/** The history rows written since the last call: table, action, record, parent, and the risk mode a connection row ends with. */
function journal(runner: QueryRunner, tenantId: string) {
  const seen = new Set<string>();
  return async () => {
    const rows: Array<{ id: string; row: unknown[] }> = await runner.query(
      `SELECT id, jsonb_build_array(table_name, action, record_id, parent_id, after_json->>'risk_mode') AS row
         FROM audit_log WHERE tenant_id = $1 ORDER BY table_name, action, record_id`, [tenantId]);
    const fresh = rows.filter((r) => !seen.has(r.id));
    for (const r of rows) seen.add(r.id);
    return fresh.map((r) => r.row);
  };
}

const modes = async (runner: QueryRunner, tenantId: string, ids: string[]) => (await runner.query(
  'SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY array_position($2::uuid[], id)', [tenantId, ids],
)).map((r: { risk_mode: string }) => r.risk_mode);

const coded = (status: number, code: string) => (error: any) => error.getStatus() === status && error.getResponse().code === code;
const linksOf = (runner: QueryRunner, tenantId: string, bindingIds: string[]) => runner.query(
  'SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = ANY($2::uuid[])', [tenantId, bindingIds]);

/** T08 through the link routes and the binding removal: first link, last link, a link kept, a manual choice respected. */
async function linkRoutes(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'public-links');
  const apps = await seedApps(runner, tenantId);
  const feed = await seedInterface(runner, tenantId, apps, { name: 'Feed' });
  const spare = await seedInterface(runner, tenantId, apps, { name: 'Spare' });
  const first = await seedConnection(runner, tenantId, 'First', { risk_mode: 'manual' });
  const chosen = await seedConnection(runner, tenantId, 'Chosen', { risk_mode: 'manual' });
  await seedConnectionLink(runner, tenantId, chosen, { interface_binding_id: spare.bindingId });
  const { bindings } = services(runner.manager);
  const opts = { manager: runner.manager };
  const fresh = journal(runner, tenantId);
  await fresh();

  const one = await bindings.createConnectionLink(feed.bindingId, { connection_id: first }, tenantId, null, opts);
  assert.deepEqual([one.interface_binding_id, one.connection_id, 'shared_config_id' in one], [feed.bindingId, first, false]);
  assert.deepEqual(await fresh(), [['connections', 'update', first, null, 'derived'], ['interface_connection_links', 'create', one.id, feed.id, null]]);
  const two = await bindings.createConnectionLink(feed.bindingId, { connection_id: chosen }, tenantId, null, opts);
  const three = await bindings.createConnectionLink(spare.bindingId, { connection_id: first }, tenantId, null, opts);
  assert.deepEqual((await fresh()).map((r) => r.slice(0, 4)), [
    ['interface_connection_links', 'create', two.id, feed.id], ['interface_connection_links', 'create', three.id, spare.id],
  ].sort((a, b) => a[2].localeCompare(b[2])), 'no change of risk mode: a link kept, a manual choice');
  assert.equal((await bindings.createConnectionLink(feed.bindingId, { connection_id: first }, tenantId, null, opts)).id, one.id);
  assert.deepEqual(await fresh(), [], 'an existing link: nothing written');
  assert.deepEqual(await modes(runner, tenantId, [first, chosen]), ['derived', 'manual']);

  assert.deepEqual(await bindings.deleteConnectionLink(feed.bindingId, one.id, null, opts), { deleted: true });
  assert.deepEqual(await fresh(), [['interface_connection_links', 'delete', one.id, feed.id, null]], 'the connection keeps a link');
  await bindings.deleteConnectionLink(spare.bindingId, three.id, null, opts);
  assert.deepEqual(await fresh(), [['connections', 'update', first, null, 'manual'], ['interface_connection_links', 'delete', three.id, spare.id, null]]);

  // The binding goes: its private links with it, each recorded; only the connection left without links is manual again.
  const kept = await seedConnection(runner, tenantId, 'Kept');
  await seedConnectionLink(runner, tenantId, kept, { interface_binding_id: spare.bindingId });
  const relinked = await bindings.createConnectionLink(feed.bindingId, { connection_id: first }, tenantId, null, opts);
  const keptFeed = await seedConnectionLink(runner, tenantId, kept, { interface_binding_id: feed.bindingId });
  await fresh();
  assert.deepEqual(await bindings.delete(feed.bindingId, null, opts), { deleted: true });
  const links = [relinked.id, two.id, keptFeed].sort();
  assert.deepEqual(await fresh(), [['connections', 'update', first, null, 'manual'], ['interface_bindings', 'delete', feed.bindingId, feed.id, null],
    ...links.map((id) => ['interface_connection_links', 'delete', id, feed.id, null])]);
  assert.deepEqual(await modes(runner, tenantId, [first, chosen, kept]), ['manual', 'manual', 'derived'], 'connections kept');
  assert.deepEqual(await linksOf(runner, tenantId, [feed.bindingId]), [], 'no orphan link');
  assert.deepEqual((await linksOf(runner, tenantId, [spare.bindingId])).length, 2);

  // The interface's history shows each link by its connection's name, without an internal id.
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Net' }, { applications: 'reader', infrastructure: 'reader' });
  const page = await new RecordHistoryService().list({
    tenantId, manager: runner.manager, userId: person.id, isAdmin: false, permissions: { applications: 'reader', infrastructure: 'reader' },
  }, 'interfaces', feed.id, {});
  const named = page.items.filter((item) => item.subject.kind === 'link').flatMap((item) => item.changes)
    .map((change) => [change.event, ((change.after ?? change.before) as { label?: string }).label]);
  assert.deepEqual(named.filter(([event]) => event === 'removed').length, 4);
  assert.ok(named.every(([, label]) => label === 'First' || label === 'Chosen' || label === 'Kept'));
  assert.ok(![one.id, relinked.id, feed.bindingId].some((id) => JSON.stringify(page).includes(id)));
}

/** T08 by the series link of a connection, and the bindings that use a shared configuration (both routes, two tenants). */
async function seriesAndShared(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'public-series');
  const apps = await seedApps(runner, tenantId);
  const feed = await seedInterface(runner, tenantId, apps, { name: 'Feed' });
  const spare = await seedInterface(runner, tenantId, apps, { name: 'Spare' });
  const bulk = await seedConnection(runner, tenantId, 'Bulk', { risk_mode: 'manual' });
  const chosen = await seedConnection(runner, tenantId, 'Chosen', { risk_mode: 'manual' });
  await seedConnectionLink(runner, tenantId, chosen, { interface_binding_id: spare.bindingId });
  const { list } = connectionServices(runner.manager);
  const opts = { manager: runner.manager };
  const fresh = journal(runner, tenantId);
  await fresh();
  assert.deepEqual(await list.bulkLinkInterfaceBindings(bulk, tenantId, [spare.bindingId, feed.bindingId.toUpperCase()], null, opts), { linked: 2, skipped: 0 });
  const [created] = [await runner.query(
    'SELECT id, interface_binding_id FROM interface_connection_links WHERE tenant_id = $1 AND connection_id = $2 ORDER BY id', [tenantId, bulk])];
  const parentOf = (binding: string) => (binding === feed.bindingId ? feed.id : spare.id);
  assert.deepEqual(await fresh(), [['connections', 'update', bulk, null, 'derived'],
    ...created.map((l: any) => ['interface_connection_links', 'create', l.id, parentOf(l.interface_binding_id), null])]);
  assert.deepEqual(await list.bulkLinkInterfaceBindings(bulk, tenantId, [feed.bindingId], null, opts), { linked: 0, skipped: 1 });
  assert.deepEqual(await fresh(), []);
  assert.deepEqual(await list.bulkLinkInterfaceBindings(chosen, tenantId, [feed.bindingId], null, opts), { linked: 1, skipped: 0 });
  assert.deepEqual((await fresh()).map((r) => r[0]), ['interface_connection_links'], 'a manual choice kept');
  assert.deepEqual(await modes(runner, tenantId, [bulk, chosen]), ['derived', 'manual']);

  // A shared binding: 400 INTERFACE_BINDING_SHARED by both routes, nothing written for any binding of the series.
  const w = await seedMixedEnvironments(runner);
  const spareW = await seedConnection(runner, w.tenantId, 'Spare', { risk_mode: 'manual' });
  const { bindings } = services(runner.manager);
  const freshW = journal(runner, w.tenantId);
  await freshW();
  await assert.rejects(bindings.createConnectionLink(w.labQa.extract, { connection_id: spareW }, w.tenantId, null, opts), coded(400, 'INTERFACE_BINDING_SHARED'));
  await assert.rejects(list.bulkLinkInterfaceBindings(spareW, w.tenantId, [w.pharmacyQa.extract, w.labQa.extract], null, opts), coded(400, 'INTERFACE_BINDING_SHARED'));
  assert.deepEqual(await linksOf(runner, w.tenantId, [w.pharmacyQa.extract, w.labQa.extract]), []);
  assert.deepEqual([await freshW(), await modes(runner, w.tenantId, [spareW])], [[], ['manual']]);

  // Another tenant's binding or connection is not found, by both routes; nothing written there.
  await assert.rejects(list.bulkLinkInterfaceBindings(spareW, w.tenantId, [feed.bindingId], null, opts), NotFoundException);
  await assert.rejects(list.bulkLinkInterfaceBindings(bulk, w.tenantId, [w.pharmacyQa.extract], null, opts), NotFoundException);
  await assert.rejects(bindings.createConnectionLink(w.pharmacyQa.extract, { connection_id: bulk }, w.tenantId, null, opts));
  await setCurrentTenant(runner, tenantId);
  await assert.rejects(bindings.createConnectionLink(w.pharmacyQa.extract, { connection_id: bulk }, tenantId, null, opts), NotFoundException);
  assert.deepEqual([await fresh(), await freshW()], [[], []]);
}

/** A deleted connection: its links go by cascade, those of a shared configuration too, one entry each under its parent. */
async function connectionRemoval(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const [primary, backup] = w.links;
  const own = await seedConnectionLink(runner, w.tenantId, primary.connection, { interface_binding_id: w.pharmacyQa.extract });
  const { crud } = connectionServices(runner.manager);
  const opts = { manager: runner.manager };
  const fresh = journal(runner, w.tenantId);
  await fresh();
  assert.deepEqual(await crud.delete(primary.connection, null, opts), { success: true });
  assert.deepEqual(await fresh(), [['connections', 'delete', primary.connection, null, null],
    ...[[primary.link, w.extract], [own, w.pharmacyRoute.id]].sort(([a], [b]) => a.localeCompare(b))
      .map(([id, parent]) => ['interface_connection_links', 'delete', id, parent, null])]);
  assert.deepEqual((await runner.query('SELECT id FROM interface_connection_links WHERE tenant_id = $1 ORDER BY id', [w.tenantId])).map((r: any) => r.id), [backup.link]);

  // The links of a connection are counted in its tenant: a derived mode needs one.
  const alone = await seedConnection(runner, w.tenantId, 'Alone', { risk_mode: 'manual' });
  await assert.rejects(crud.update(alone, { risk_mode: 'derived' }, w.tenantId, null, opts), /no interface bindings are linked/);
  await runner.query("UPDATE connections SET risk_mode = 'manual' WHERE tenant_id = $1 AND id = $2", [w.tenantId, backup.connection]);
  await crud.update(backup.connection, { risk_mode: 'derived' }, w.tenantId, null, opts);
  assert.deepEqual(await modes(runner, w.tenantId, [backup.connection]), ['derived']);
}

/** T24: a cell between environments keeps its instance; other deployments for it need a preview. */
async function crossEnvironmentPatch(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const { bindings } = services(runner.manager);
  const opts = { manager: runner.manager };
  const stored = async (id: string) => (await runner.query(
    `SELECT environment, interface_instance_id, source_instance_id, target_instance_id, env_notes, updated_at
       FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, id]))[0];
  // An end outside the attachment and two environments (QA source, production hub), then both ends in production for a QA instance.
  const [transform] = await runner.query(
    `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
     VALUES ($1, $2, $3, 'qa', $4, $5, $5, 'active') RETURNING id`, [w.tenantId, w.labRoute.id, w.labQa.id, w.labRoute.transform, w.hubProd]);
  const cells = [
    { id: w.pharmacyQa.extract, instance: w.pharmacyQa.id, ends: { source_instance_id: w.sourceQa, target_instance_id: w.hubProd } },
    { id: transform.id, instance: w.labQa.id, ends: { source_instance_id: w.hubProd, target_instance_id: w.hubProd } },
  ];
  for (const cell of cells) {
    const saved = await bindings.update(cell.id, { ...cell.ends, env_notes: 'Night run' }, w.tenantId, null, opts);
    assert.deepEqual([saved.environment, saved.env_notes], ['qa', 'Night run']);
    assert.deepEqual([(await stored(cell.id)).interface_instance_id, (await stored(cell.id)).environment], [cell.instance, 'qa'], 'no reclassification');
  }
  const fresh = journal(runner, w.tenantId);
  await fresh();
  const [pharmacyCell] = cells;
  const before = await stored(pharmacyCell.id);
  for (const ends of [{ source_instance_id: w.sourceProd }, { target_instance_id: w.hubProd, source_instance_id: w.sourceProd }]) {
    await assert.rejects(bindings.update(pharmacyCell.id, { ...ends, env_notes: 'Moved' }, w.tenantId, null, opts), (error: any) =>
      coded(409, 'INTERFACE_BINDING_PREVIEW_REQUIRED')(error) && JSON.stringify(error.getResponse().params) === '{}');
  }
  assert.deepEqual([await stored(pharmacyCell.id), await fresh()], [before, []], 'nothing written');

  // A homogeneous cell whose new ends would be of two environments keeps the legacy refusal.
  const tenantId = await seedTenant(runner, 'public-patch');
  const route = await seedRoute(runner, tenantId);
  const qa = await bindings.create(route.id, route.qaExtract, tenantId, null, opts);
  await assert.rejects(bindings.update(qa.id, { target_instance_id: route.extract.target_instance_id }, tenantId, null, opts),
    (error: any) => error.getStatus() === 400 && /must share the same environment/.test(error.message));
  // The legacy POST between environments keeps its answer.
  await assert.rejects(bindings.create(route.id, { ...route.qaLoad, source_instance_id: route.load.source_instance_id }, tenantId, null, opts),
    /must share the same environment/);
  assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1', [tenantId]))[0].n, 1);
}

/** Rule I3 reads the restriction of the instance a POST or a PATCH writes into; without one, the interface's companies. */
async function instanceRestriction(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'public-restriction');
  const one = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
  const company = (name: string) => one("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id", [tenantId, name]);
  const [A, B] = [await company('Armor'), await company('Breizh')];
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]);
  const [S, T] = [await app('Sirius'), await app('Talos')];
  for (const c of [A, B]) await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [tenantId, S, c]);
  const deploy = async (appId: string, companies: string[]) => {
    const id = await one("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id", [tenantId, appId]);
    for (const c of companies) await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [tenantId, appId, id, c]);
    return id;
  };
  const [prodA, prodB, prodT] = [await deploy(S, [A]), await deploy(S, [B]), await deploy(T, [])];
  const flow = async (name: string, restriction: string[]) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
      VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active') RETURNING id`, [tenantId, name, S, T]);
    const leg = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [tenantId, id]);
    if (restriction.length) {
      const path = await one("INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id", [tenantId, id]);
      for (const c of restriction) await runner.query('INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3)', [tenantId, path, c]);
    }
    return { id, leg };
  };
  const { bindings } = services(runner.manager);
  const opts = { manager: runner.manager };
  const open = await flow('Open', []), restricted = await flow('Restricted', [A]);
  const ends = (f: { leg: string }, source: string) => ({ interface_leg_id: f.leg, source_instance_id: source, target_instance_id: prodT });
  await underSavepoint(runner, () => bindings.create(open.id, ends(open, prodB), tenantId, null, opts));
  const outOfRule = (error: any) => coded(400, 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE')(error) && error.getResponse().side === 'source'
    && error.getResponse().deployment.id === prodB;
  await assert.rejects(bindings.create(restricted.id, ends(restricted, prodB), tenantId, null, opts), outOfRule);
  const kept = await bindings.create(restricted.id, ends(restricted, prodA), tenantId, null, opts);
  await assert.rejects(bindings.update(kept.id, { source_instance_id: prodB }, tenantId, null, opts), outOfRule);
  assert.deepEqual(await runner.query('SELECT source_instance_id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', [tenantId, restricted.id]),
    [{ source_instance_id: prodA }], 'nothing written on a refusal');
}

/** T12: the routes these writes serve keep their rights. */
async function rights() {
  const guardFor = (permissions: Record<string, string>, roleName = 'IT landscape team') => new PermissionGuard(
    new Reflector(),
    { findById: async () => ({ id: 'u-1', status: 'enabled', role_id: 'r-1', role: { role_name: roleName } }) } as any,
    { listForRoles: async () => new Map(Object.entries(permissions)) } as any,
    { manager: { getRepository: () => ({ find: async () => [] }) } } as any,
    { isConfigured: () => false } as any,
  );
  const allowed = async (controller: any, route: string, permissions: Record<string, string>, roleName?: string) => {
    const context = {
      getHandler: () => controller.prototype[route], getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => ({ user: { sub: 'u-1' }, method: 'POST' }), getResponse: () => ({}), getNext: () => undefined }),
    } as unknown as ExecutionContext;
    return guardFor(permissions, roleName).canActivate(context).then((ok) => ok, () => false);
  };
  const routes: Array<[unknown, string, string]> = [
    ...['create', 'update', 'delete', 'createConnectionLink', 'deleteConnectionLink'].map((route) => [InterfaceBindingsController, route, 'applications'] as [unknown, string, string]),
    [ConnectionsController, 'bulkLinkInterfaces', 'infrastructure'], [ConnectionsController, 'delete', 'infrastructure'],
  ];
  for (const [controller, route, resource] of routes) {
    assert.deepEqual(Reflect.getMetadata(REQUIRE_LEVEL_KEY, (controller as any).prototype[route]), { resource, level: 'member' }, route);
    const other = resource === 'applications' ? 'infrastructure' : 'applications';
    assert.deepEqual([
      await allowed(controller, route, { [resource]: 'reader' }),
      await allowed(controller, route, { [resource]: 'contributor' }, 'Business Contributor'),
      await allowed(controller, route, { [other]: 'admin' }),
      await allowed(controller, route, { [resource]: 'member' }),
    ], [false, false, false, true], route);
  }
}

void runSpecs('interface-public-writes', [
  ['link routes and binding removal', () => inRolledBackTransaction(linkRoutes)],
  ['series link and shared bindings', () => inRolledBackTransaction(seriesAndShared)],
  ['connection removal', () => inRolledBackTransaction(connectionRemoval)],
  ['PATCH of a cell between environments', () => inRolledBackTransaction(crossEnvironmentPatch)],
  ['instance restriction on POST and PATCH', () => inRolledBackTransaction(instanceRestriction)],
  ['rights', rights],
]);
