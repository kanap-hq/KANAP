// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { Connection } from '../../connections/connection.entity';
import { ConnectionsCrudService } from '../../connections/services/connections-crud.service';
import { ConnectionsListService } from '../../connections/services/connections-list.service';
import { assert, progress, runRaceSpecs, sql, withRace, type Race } from '../../spend/__tests__/race-harness';
import { seedRoute, services } from './interface-instance.fixtures';

async function concurrent<T, U>(
  race: Race, first: (mg: EntityManager) => Promise<T>, second: (mg: EntityManager) => Promise<U>,
) {
  const writer = await race.open('first');
  const waiter = await race.open('second');
  const held = race.gate(writer, { match: sql.lockOn('interfaces'), when: 'after', label: 'interface locked' });
  const one = race.start(writer, first);
  assert.equal(await progress(one, { party: writer, gate: held }), 'gated');
  const two = race.start(waiter, second);
  assert.equal(await progress(two, { party: waiter }), 'blocked');
  held.release();
  return Promise.all([one, two]);
}

const readGroups = (race: Race, id: string) => race.read(
  `SELECT p.id, count(b.id)::int AS n FROM interface_instances p
     LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
    WHERE p.tenant_id = $1 AND p.interface_id = $2 GROUP BY p.id`, [race.tenantId, id],
);

async function firstAndLast() {
  await withRace('interface-first-last', async (race) => {
    const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
    const add = (ends: typeof route.load) => (manager: EntityManager) =>
      services(manager).bindings.create(route.id, ends, race.tenantId, null, { manager });
    const [extract, load] = await concurrent(race, add(route.extract), add(route.load));
    const groups = await readGroups(race, route.id);
    assert.deepEqual(groups.map((group) => group.n), [2], 'one parent for two first writes');
    const remove = (id: string) => (manager: EntityManager) => services(manager).bindings.delete(id, null, { manager });
    await concurrent(race, remove(extract.id), remove(load.id));
    assert.deepEqual(await readGroups(race, route.id), []);
    const removals = await race.read(
      `SELECT record_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_instances'
         AND action = 'delete' AND parent_table = 'interfaces' AND parent_id = $2`, [race.tenantId, route.id],
    );
    assert.deepEqual(removals, [{ record_id: groups[0].id }]);
  });
}

async function editAndAdd() {
  await withRace('interface-edit-add', async (race) => {
    const route = await race.seedWith((r) => seedRoute(r, race.tenantId));
    const add = (ends: typeof route.load) => (manager: EntityManager) =>
      services(manager).bindings.create(route.id, ends, race.tenantId, null, { manager });
    const extract = await race.seedWith((r) => add(route.extract)(r.manager));
    const old = await readGroups(race, route.id);
    const patch = (body: object) => (manager: EntityManager) =>
      services(manager).bindings.update(extract.id, body, race.tenantId, null, { manager });
    const [, edited] = await concurrent(race, patch({ status: 'active' }), patch({ source_instance_id: route.extract.source_instance_id }));
    assert.equal(edited.status, 'active');
    assert.equal(edited.source_instance_id, route.extract.source_instance_id);
    const remove = (id: string) => (manager: EntityManager) => services(manager).bindings.delete(id, null, { manager });
    const [load] = await concurrent(race, add(route.load), remove(extract.id));
    assert.deepEqual(await readGroups(race, route.id), old, 'the other leg keeps its parent');
    await concurrent(race, remove(load.id), add(route.extract));
    const fresh = await readGroups(race, route.id);
    assert.deepEqual(fresh.map((group) => group.n), [1]);
    assert.notEqual(fresh[0].id, old[0].id, 'after the last removal a new binding gets a new identity');
  });
}

async function reversedSelectionAndPatch() {
  await withRace('interface-reverse-links', async (race) => {
    const { tenantId } = race;
    const { a, b, connection } = await race.seedWith(async (runner) => {
      const route = await seedRoute(runner, tenantId);
      const opts = { manager: runner.manager };
      const { bindings } = services(runner.manager);
      const extract = await bindings.create(route.id, route.extract, tenantId, null, opts);
      const load = await bindings.create(route.id, route.load, tenantId, null, opts);
      const [a, b] = [extract.id, load.id].sort();
      const [{ id: connection }] = await runner.query(
        "INSERT INTO connections (tenant_id, name, topology) VALUES ($1, 'Orders', 'server_to_server') RETURNING id", [tenantId]);
      return { a, b, connection };
    });
    const connections = (m: EntityManager) => new ConnectionsListService(m.getRepository(Connection), null!, null!, null!, null!, null!);
    const writer = await race.open('PATCH');
    const waiter = await race.open('reverse selection');
    const held = race.gate(writer, { match: sql.lockOn('interface_bindings'), when: 'after', label: 'A locked' });
    const patch = race.start(writer, async (manager) => {
      // Take the same parent lock as the real PATCH before simulating a pause between rows.
      await manager.query(`SELECT id FROM interfaces WHERE tenant_id = $1 AND id IN (
        SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2) FOR UPDATE`, [tenantId, a]);
      // Stop after the first row of the ordered set, before PATCH requests the second one.
      await manager.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, a]);
      return services(manager).bindings.update(a, { status: 'deprecated' }, tenantId, null, { manager });
    });
    assert.equal(await progress(patch, { party: writer, gate: held }), 'gated');
    const link = (manager: EntityManager) =>
      connections(manager).bulkLinkInterfaceBindings(connection, tenantId, [b, a, b], null, { manager });
    const bulk = race.start(waiter, link);
    assert.equal(await progress(bulk, { party: waiter }), 'blocked');
    held.release();
    const [edited, added] = await Promise.all([patch, bulk]);
    assert.equal(edited.status, 'deprecated');
    assert.deepEqual(added, { linked: 2, skipped: 0 });
    await race.seedWith(async ({ manager }) => {
      assert.deepEqual(await link(manager), { linked: 0, skipped: 2 });
      const fromConnection = await connections(manager).listInterfaceLinks(connection, tenantId, { manager });
      assert.deepEqual(fromConnection.items.map((row) => row.binding_id).sort(), [a, b]);
      const fromBinding = await services(manager).bindings.listConnectionLinks(a, tenantId, { manager });
      assert.deepEqual(fromBinding.items.map((row) => row.connection_id), [connection]);
    });
  });
}

async function reversedDeleteAndPatch() {
  await withRace('interface-reverse-connection-delete', async (race) => {
    const { tenantId } = race;
    const { binding, ids } = await race.seedWith(async (runner) => {
      const { manager } = runner;
      const route = await seedRoute(runner, tenantId);
      const binding = await services(manager).bindings.create(route.id, route.extract, tenantId, null, { manager });
      const rows = await runner.query(
        `INSERT INTO connections (tenant_id, name, topology) VALUES
          ($1, 'Orders', 'server_to_server'), ($1, 'Backup', 'server_to_server') RETURNING id`, [tenantId]);
      const ids = rows.map((r: { id: string }) => r.id).sort();
      await runner.query(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id)
        SELECT $1,$2,unnest($3::uuid[])`, [tenantId, binding.id, ids]);
      await runner.query(`INSERT INTO connection_legs (tenant_id, connection_id, order_index, protocol_codes)
        SELECT $1,unnest($2::uuid[]),1,ARRAY['tcp']`, [tenantId, ids]);
      return { binding, ids };
    });
    const writer = await race.open('PATCH');
    const waiter = await race.open('reverse deletion');
    const held = race.gate(writer, { match: sql.lockOn('connections'), when: 'after', label: 'first connection locked' });
    const patch = race.start(writer, async (manager) => {
      await manager.query('SELECT id FROM interfaces WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, binding.interface_id]);
      await manager.query('SELECT id FROM connections WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, ids[0]]);
      return services(manager).bindings.update(binding.id, { status: 'deprecated' }, tenantId, null, { manager });
    });
    assert.equal(await progress(patch, { party: writer, gate: held }), 'gated');
    const remove = race.start(waiter, (manager) => {
      const audit = new AuditService(manager.getRepository(AuditLog));
      const crud = new ConnectionsCrudService(manager.getRepository(Connection), null!, null!, null!, null!, null!, audit);
      return crud.bulkDelete([...ids].reverse(), null, { manager });
    });
    assert.equal(await progress(remove, { party: waiter }), 'blocked');
    held.release();
    const [edited, deleted] = await Promise.all([patch, remove]);
    assert.equal(edited.status, 'deprecated');
    assert.deepEqual(deleted, { deleted: ids, failed: [] });
    assert.deepEqual(await race.read(`SELECT record_id FROM audit_log WHERE tenant_id = $1
      AND table_name = 'connections' AND action = 'delete' ORDER BY record_id`, [tenantId]), ids.map((record_id: string) => ({ record_id })));
    assert.deepEqual(await race.read('SELECT id FROM interface_connection_links WHERE tenant_id = $1', [tenantId]), []);
    assert.deepEqual(await race.read('SELECT id FROM connection_legs WHERE tenant_id = $1', [tenantId]), []);
  });
}

void runRaceSpecs('interface-instance-race', [
  ['a reverse deletion of connections waits for PATCH without holding the second connection', reversedDeleteAndPatch],
  ['a reverse selection from connections waits for PATCH without holding the second binding', reversedSelectionAndPatch],
  ['two first bindings and two last removals', firstAndLast],
  ['disjoint edits and an addition during removal in either order', editAndAdd],
]);
