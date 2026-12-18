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
import { resolveBusinessContributorScope } from '../../auth/business-contributor-scope';
import { cancelCreation, readCreationChanges } from '../../common/creation/creation-routes';
import { issueCreationToken } from '../../common/creation/creation-token';
import { countChangesSinceCreation, countOtherAuthorsSinceCreation } from '../../common/creation/creation-changes';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceBindingsController } from '../interface-bindings.controller';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'interface-public-writes-spec-secret';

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
  const [{ id: flow }] = await runner.query('SELECT interface_instance_id AS id FROM interface_bindings WHERE tenant_id = $1 AND id = $2',
    [tenantId, feed.bindingId]);
  assert.deepEqual(await bindings.delete(feed.bindingId, null, opts), { deleted: true });
  const links = [relinked.id, two.id, keptFeed].sort();
  assert.deepEqual(await fresh(), [['connections', 'update', first, null, 'manual'], ['interface_bindings', 'delete', feed.bindingId, feed.id, null],
    ...links.map((id) => ['interface_connection_links', 'delete', id, feed.id, null]), ['interface_instances', 'delete', flow, feed.id, null]],
  'the instance left empty goes too');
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

  // The definition's history shows the link of its configuration by the deleted connection's name, without an internal id.
  const permissions = { applications: 'reader', infrastructure: 'reader' } as const;
  const person = await seedPerson(runner, w.tenantId, { first: 'Ada', last: 'Net' }, permissions);
  const page = await new RecordHistoryService().list({
    tenantId: w.tenantId, manager: runner.manager, userId: person.id, isAdmin: false, permissions,
  }, 'interface_shared_legs', w.extract, {});
  const removed = page.items.filter((item) => item.subject.kind === 'link').flatMap((item) => item.changes).map((change) => [change.event, change.before]);
  assert.deepEqual(removed, [['removed', { hidden: true, kind: 'connection', deleted: true }]]);
  assert.ok(![primary.link, primary.connection, w.common].some((id) => JSON.stringify(page).includes(id)), 'no internal id');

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
  // A POST between environments has no implicit attachment, even with one instance.
  await assert.rejects(bindings.create(route.id, { ...route.qaLoad, source_instance_id: route.load.source_instance_id }, tenantId, null, opts),
    (error: any) => coded(409, 'INTERFACE_INSTANCE_CHOICE_REQUIRED')(error)
      && error.getResponse().interface_instances.length === 1 && error.getResponse().interface_instances[0].environment === 'qa');
  await assert.rejects(bindings.create(route.id, { ...route.qaLoad, environment: 'prod' }, tenantId, null, opts),
    coded(400, 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS'));
  assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1', [tenantId]))[0].n, 1);
}

/** A cell between environments: the roles first (400), then the preview (409); its values alone change, with one end sent back as stored or none. */
async function crossEnvironmentOrder(runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  const { bindings } = services(runner.manager);
  const opts = { manager: runner.manager };
  const stored = async (id: string) => (await runner.query(
    `SELECT environment, interface_instance_id, source_instance_id, target_instance_id, env_notes, updated_at
       FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, id]))[0];
  const cell = w.pharmacyQa.extract; // QA source, production hub, in the QA instance
  const [{ id: labQa }] = await runner.query(
    "INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'qa') RETURNING id", [w.tenantId, w.lab]);
  const fresh = journal(runner, w.tenantId);
  await fresh();
  const before = await stored(cell);
  await assert.rejects(bindings.update(cell, { environment: 'prod', env_notes: 'Moved' }, w.tenantId, null, opts),
    coded(400, 'INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS'));
  const role = (side: string) => (error: any) => error.getStatus() === 400 && new RegExp(`does not match leg ${side} role`).test(error.message);
  await assert.rejects(bindings.update(cell, { source_instance_id: labQa, env_notes: 'Moved' }, w.tenantId, null, opts), role('source'),
    'a deployment of another role, with the hub of another environment: the roles answer');
  await assert.rejects(bindings.update(cell, { target_instance_id: labQa }, w.tenantId, null, opts), role('target'));
  await assert.rejects(bindings.update(cell, { source_instance_id: w.sourceProd, env_notes: 'Moved' }, w.tenantId, null, opts),
    coded(409, 'INTERFACE_BINDING_PREVIEW_REQUIRED'), 'the right role: the preview');
  assert.deepEqual([await stored(cell), await fresh()], [before, []], 'nothing written');

  for (const [payload, notes] of [[{ source_instance_id: w.sourceQa, environment: 'qa', env_notes: 'One end' }, 'One end'], [{ env_notes: 'No end' }, 'No end']] as const) {
    const saved = await bindings.update(cell, payload, w.tenantId, null, opts);
    assert.deepEqual([saved.environment, saved.env_notes], ['qa', notes]);
    const row = await stored(cell);
    assert.deepEqual([row.env_notes, row.interface_instance_id, row.environment, row.source_instance_id, row.target_instance_id],
      [notes, w.pharmacyQa.id, 'qa', w.sourceQa, w.hubProd], 'no reclassification');
  }
  assert.deepEqual((await fresh()).map((r) => r.slice(0, 3)), [['interface_bindings', 'update', cell], ['interface_bindings', 'update', cell]]);
}

async function relayContinuity(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'public-transform');
  const route = await seedRoute(runner, tenantId);
  const { bindings } = services(runner.manager);
  const opts = { manager: runner.manager };
  const relay = route.extract.target_instance_id;
  const [{ id: other }] = await runner.query(
    `INSERT INTO app_instances (tenant_id, application_id, environment, name)
     SELECT tenant_id, application_id, environment, 'Other' FROM app_instances WHERE tenant_id = $1 AND id = $2 RETURNING id`,
    [tenantId, relay]);
  const [{ id: step }] = await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
     VALUES ($1, $2, 'transform', 'middleware', 'middleware', 'schedule', 'batch', 'json', 3) RETURNING id`, [tenantId, route.id]);
  const add = (cell: object) => bindings.create(route.id, cell, tenantId, null, opts);
  const patch = (id: string, values: object) => bindings.update(id, values, tenantId, null, opts);
  const conflict = coded(400, 'INTERFACE_PATH_CONTRADICTS_STEP');
  const transform = await add({ interface_leg_id: step, source_instance_id: relay, target_instance_id: relay });
  await assert.rejects(add({ ...route.extract, target_instance_id: other }), conflict);
  await assert.rejects(add({ ...route.load, source_instance_id: other }), conflict);
  const extract = await add(route.extract);
  const load = await add(route.load);
  await assert.rejects(patch(extract.id, { target_instance_id: other }), conflict);
  await assert.rejects(patch(load.id, { source_instance_id: other }), conflict);
  await assert.rejects(patch(transform.id, { target_instance_id: other }), conflict);
  // A different flow is independent. A missing handoff without a transformation is only a signal.
  await add(route.qaExtract);
  await bindings.delete(transform.id, null, opts);
  await patch(extract.id, { target_instance_id: other });
  await assert.rejects(add({ interface_leg_id: step, source_instance_id: relay, target_instance_id: relay }), conflict);
  await add({ interface_leg_id: step, source_instance_id: other, target_instance_id: relay });
}

/** A POST into an attachment with several instances: 409 INTERFACE_INSTANCE_CHOICE_REQUIRED, nothing written. */
async function instanceChoice(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'public-choice');
  const route = await seedRoute(runner, tenantId);
  const { bindings } = services(runner.manager);
  const opts = { manager: runner.manager };
  {
    const instances: string[] = [];
    for (const name of ['North', 'South']) {
      const [{ id }] = await runner.query(
        "INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, 'prod', $3, 'active') RETURNING id",
        [tenantId, route.id, name]);
      await runner.query(
        `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
         VALUES ($1, $2, $3, 'prod', $4, $5, $6, 'active')`,
        [tenantId, route.id, id, route.extract.interface_leg_id, route.extract.source_instance_id, route.extract.target_instance_id]);
      instances.push(id);
    }
    const fresh = journal(runner, tenantId);
    await fresh();
    await assert.rejects(bindings.create(route.id, { ...route.load, env_notes: 'Night' }, tenantId, null, opts), (error: any) =>
      coded(409, 'INTERFACE_INSTANCE_CHOICE_REQUIRED')(error)
      && JSON.stringify(error.getResponse().interface_instances.map((p: { id: string }) => p.id)) === JSON.stringify([...instances].sort()));
    await assert.rejects(bindings.create(route.id, route.extract, tenantId, null, opts), coded(400, 'INTERFACE_BINDING_TAKEN'));
    // Only one free cell in a choice of two instances still requires a choice.
    await runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
       VALUES ($1, $2, $3, 'prod', $4, $5, $6, 'active')`,
      [tenantId, route.id, instances[0], route.load.interface_leg_id, route.load.source_instance_id, route.load.target_instance_id]);
    await assert.rejects(bindings.create(route.id, route.load, tenantId, null, opts), (error: any) =>
      coded(409, 'INTERFACE_INSTANCE_CHOICE_REQUIRED')(error)
      && JSON.stringify(error.getResponse().interface_instances) === JSON.stringify([{ id: instances[1], environment: 'prod' }]));
    const cells = await runner.query('SELECT interface_instance_id FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2',
      [tenantId, route.load.interface_leg_id]);
    assert.deepEqual([cells, await fresh()], [[{ interface_instance_id: instances[0] }], []], 'nothing written');
  }
}

/** Another tenant's binding, link and connection: its removals and its PATCH find nothing and write nothing. */
async function otherTenant(runner: QueryRunner) {
  const owner = await seedTenant(runner, 'public-owner');
  const apps = await seedApps(runner, owner);
  const feed = await seedInterface(runner, owner, apps, { name: 'Feed' });
  const connection = await seedConnection(runner, owner, 'Owned');
  const link = await seedConnectionLink(runner, owner, connection, { interface_binding_id: feed.bindingId });
  const rows = () => runner.query(
    `SELECT (SELECT env_notes FROM interface_bindings WHERE tenant_id = $1 AND id = $2) AS notes,
            (SELECT count(*)::int FROM interface_connection_links WHERE tenant_id = $1 AND id = $3) AS links,
            (SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $4) AS mode`, [owner, feed.bindingId, link, connection]);
  const kept = await rows();
  const fresh = journal(runner, owner);
  await fresh();
  const stranger = await seedTenant(runner, 'public-stranger');
  const { bindings } = services(runner.manager);
  const { crud } = connectionServices(runner.manager);
  const opts = { manager: runner.manager };
  await assert.rejects(bindings.delete(feed.bindingId, null, opts), NotFoundException);
  await assert.rejects(bindings.deleteConnectionLink(feed.bindingId, link, null, opts), NotFoundException);
  await assert.rejects(crud.delete(connection, null, opts), NotFoundException);
  await assert.rejects(bindings.update(feed.bindingId, { env_notes: 'Elsewhere' }, stranger, null, opts), NotFoundException);
  const strangerJournal = (await runner.query('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1', [stranger]))[0].n;
  await setCurrentTenant(runner, owner);
  assert.deepEqual([await rows(), await fresh(), strangerJournal], [kept, [], 0], 'nothing written in either tenant');
}

/** T12 with the real profile: a Business Contributor at member level, its access limited by the role. */
async function restrictedContributor(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'public-contributor');
  const person = await seedPerson(runner, tenantId, { first: 'Bea', last: 'Scope' }, { applications: 'member', infrastructure: 'member' },
    { exactRoleName: 'Business Contributor' });
  const req = () => ({ user: { sub: person.id }, tenant: { id: tenantId }, queryRunner: { manager: runner.manager }, isAdmin: false, method: 'POST' });
  assert.deepEqual(await resolveBusinessContributorScope(req(), 'applications', 'reader'), { userId: person.id }, 'the profile is restricted');
  const served: string[] = [];
  const svc = new Proxy({}, { get: (_, name) => async () => { served.push(String(name)); return 'served'; } }) as any;
  const binding = new InterfaceBindingsController(svc);
  const connections = new ConnectionsController(svc, {} as any);
  // The binding reads refuse it, as before.
  for (const read of [() => binding.list('i', req()), () => binding.deploymentChoices('i', req()), () => binding.listConnectionLinks('b', req())]) {
    await assert.rejects(read(), coded(403, 'BUSINESS_CONTRIBUTOR_NO_ACCESS'));
  }
  // The routes these writes serve do not read the scope: past the guard (member), they serve it, as before.
  const answers: unknown[] = [
    await binding.create('i', {}, req()), await binding.update('b', {}, req()), await binding.delete('b', req()),
    await binding.createConnectionLink('b', {}, req()), await binding.deleteConnectionLink('b', 'l', req()),
    await connections.bulkLinkInterfaces('c', { binding_ids: [] }, req()), await connections.delete('c', req()),
    await connections.listInterfaceLinkOptions('c', {}, req()),
  ];
  assert.deepEqual([answers.every((answer) => answer === 'served'), served], [true, [
    'create', 'update', 'delete', 'createConnectionLink', 'deleteConnectionLink', 'bulkLinkInterfaceBindings', 'delete', 'listInterfaceLinkOptions',
  ]]);
}

/**
 * Cancel of an interface being created, now that its links are in its history: another person's link
 * ends it (CREATION_CANCEL_EXPIRED); the author's own link is counted (`children.link`) and does not.
 */
async function creationCancel(runner: QueryRunner) {
  const tenantId = await seedTenant(runner, 'public-creation');
  const apps = await seedApps(runner, tenantId);
  const rights = { applications: 'member', infrastructure: 'member' } as const;
  const author = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Author' }, rights);
  const other = await seedPerson(runner, tenantId, { first: 'Bob', last: 'Other' }, rights);
  const audit = new AuditService(runner.manager.getRepository(AuditLog));
  const { bindings, crud } = services(runner.manager);
  const opts = { manager: runner.manager };
  const connection = await seedConnection(runner, tenantId, 'Uplink', { risk_mode: 'manual' });
  const created = async (name: string) => {
    const intf = await seedInterface(runner, tenantId, apps, { name });
    await audit.log({ table: 'interfaces', recordId: intf.id, action: 'create', before: null, after: { id: intf.id, name }, userId: author.id },
      { manager: runner.manager });
    return intf;
  };
  const ctx = { tenantId, userId: author.id, manager: runner.manager };
  const token = (id: string) => issueCreationToken({ tenantId, family: 'interfaces', recordId: id, userId: author.id });
  const cancel = (id: string) => cancelCreation('interfaces', id, token(id), ctx,
    (manager) => crud.delete(id, author.id, { manager, deleteRelatedBindings: true }));
  const exists = async (id: string) => (await runner.query('SELECT 1 FROM interfaces WHERE tenant_id = $1 AND id = $2', [tenantId, id])).length === 1;

  const theirs = await created('Orders');
  await bindings.createConnectionLink(theirs.bindingId, { connection_id: connection }, tenantId, other.id, opts);
  await assert.rejects(cancel(theirs.id), coded(403, 'CREATION_CANCEL_EXPIRED'), 'another person linked its binding');
  assert.equal(await exists(theirs.id), true);

  assert.equal(await countOtherAuthorsSinceCreation(runner.manager, tenantId, 'interfaces', theirs.id, author.id), 1, 'the link entry names its author');

  const own = await created('Invoices');
  await bindings.createConnectionLink(own.bindingId, { connection_id: connection }, tenantId, author.id, opts);
  assert.deepEqual([await countOtherAuthorsSinceCreation(runner.manager, tenantId, 'interfaces', own.id, author.id),
    await countChangesSinceCreation(runner.manager, tenantId, 'interfaces', own.id)], [0, { fields: 0, children: { link: 1 } }]);
  // A link that stands on its binding ends Cancel for whoever set it, the creator included (a link row has no author).
  await assert.rejects(cancel(own.id), coded(403, 'CREATION_CANCEL_EXPIRED'));
  assert.equal(await exists(own.id), true);
  // Once removed, the creator's own entries leave Cancel open; another person's keep it closed.
  const [ownLink] = await runner.query('SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = $2', [tenantId, own.bindingId]);
  await bindings.deleteConnectionLink(own.bindingId, ownLink.id, author.id, opts);
  assert.deepEqual(await readCreationChanges('interfaces', own.id, token(own.id), ctx), { changes: { fields: 0, children: { link: 2 } } });
  const [theirLink] = await runner.query('SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = $2', [tenantId, theirs.bindingId]);
  await bindings.deleteConnectionLink(theirs.bindingId, theirLink.id, other.id, opts);
  await assert.rejects(cancel(theirs.id), coded(403, 'CREATION_CANCEL_EXPIRED'), 'another person wrote on it, though nothing is left');
  await cancel(own.id);
  assert.equal(await exists(own.id), false, 'the author cancelled it');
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
      // The real profile of a restricted Business Contributor: member level, its access limited by its role (`restrictedContributor`).
      await allowed(controller, route, { applications: 'member', infrastructure: 'member' }, 'Business Contributor'),
    ], [false, false, false, true, true], route);
  }
  // The bindings offered to a link: an Infrastructure reader.
  const options = (ConnectionsController.prototype as any).listInterfaceLinkOptions;
  assert.deepEqual(Reflect.getMetadata(REQUIRE_LEVEL_KEY, options), { resource: 'infrastructure', level: 'reader' });
  assert.deepEqual([
    await allowed(ConnectionsController, 'listInterfaceLinkOptions', { infrastructure: 'reader' }),
    await allowed(ConnectionsController, 'listInterfaceLinkOptions', { applications: 'admin' }),
    await allowed(ConnectionsController, 'listInterfaceLinkOptions', { applications: 'member', infrastructure: 'member' }, 'Business Contributor'),
  ], [true, false, true]);
}

void runSpecs('interface-public-writes', [
  ['link routes and binding removal', () => inRolledBackTransaction(linkRoutes)],
  ['series link and shared bindings', () => inRolledBackTransaction(seriesAndShared)],
  ['connection removal', () => inRolledBackTransaction(connectionRemoval)],
  ['PATCH of a cell between environments', () => inRolledBackTransaction(crossEnvironmentPatch)],
  ['a cell between environments: roles before the preview, values alone', () => inRolledBackTransaction(crossEnvironmentOrder)],
  ['legacy writes respect the transformation of this flow only', () => inRolledBackTransaction(relayContinuity)],
  ['POST into an attachment with several instances', () => inRolledBackTransaction(instanceChoice)],
  ['another tenant: removals and PATCH find nothing', () => inRolledBackTransaction(otherTenant)],
  ['instance restriction on POST and PATCH', () => inRolledBackTransaction(instanceRestriction)],
  ['rights', rights],
  ['rights of a restricted Business Contributor', () => inRolledBackTransaction(restrictedContributor)],
  ['cancel of an interface being created, with its links', () => inRolledBackTransaction(creationCancel)],
]);
