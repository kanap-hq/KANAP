// @database-spec
import * as assert from 'node:assert/strict';
import {
  application, apply, asset, decide, difference, host, linksOf, read, removeLink, runInventorySpec, serverNamed, software, softwareNamed, technology, type World,
} from './inventory.fixtures';

// What a person takes off a server stays off (review of lot V6a of 26.12.5): whatever a next reading
// says, whichever inventory says it. The deletions go through the services of the screens. And two
// inventories of one server: a connection takes over what a file wrote, never the other way round.

const MARIADB = software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1');
const APACHE = software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21');
const UBUNTU = { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' };
const links = async (world: World, assetId: string) => (await linksOf(world, assetId)).map(({ technology: name }) => name);

/** The link of a software that leaves a reading and comes back, that another inventory reads, that comes under another name, or whose decision is taken again. */
async function testLinkRemoved(world: World) {
  const srv = await asset(world, 'quimper');
  const both = [host('quimper', [APACHE, MARIADB])];
  await read(world, both);
  await apply(world);
  assert.deepEqual(await links(world, srv), ['Apache HTTP Server', 'MariaDB']);
  await removeLink(world, srv, 'MariaDB');
  const stays = async (why: string) => {
    await apply(world);
    assert.deepEqual(await links(world, srv), ['Apache HTTP Server'], why);
  };
  await stays('the same reading');
  await read(world, [host('quimper', [APACHE])]);
  await stays('it is gone');
  await read(world, both);
  await stays('and comes back');
  assert.deepEqual(await difference(world), [['link_removed', 'quimper', 'MariaDB']]);
  await read(world, [host('quimper', [APACHE, software('Ubuntu', 'mariadb-server', '1:11.4.2-1')])]);
  await stays('another version');
  await read(world, both, true, 'glpi');
  await stays('another inventory');
  await read(world, [host('quimper', [APACHE, MARIADB, software('MariaDB Foundation', 'MariaDB', '10.11.13')])]);
  await decide(world, 'MariaDB', { action: 'link', target: { kind: 'catalog', key: 'mariadb' } });
  await stays('another name of the product');

  // The decisions taken again, on the software then on the server, say nothing of this link.
  const row = await softwareNamed(world, 'mariadb-server');
  await decide(world, 'mariadb-server', { action: 'accept' });
  await stays('accepted');
  await world.h.controller.undoSoftware({ ids: [row.id] }, world.ctx);
  await decide(world, 'mariadb-server', { action: 'accept' });
  await stays('undone and accepted');
  const machines = (await world.h.controller.servers({ state: 'applied' }, world.ctx)).items;
  await world.h.controller.undoServers({ ids: machines.map(({ id }) => id) }, world.ctx);
  for (const { id } of machines) await world.h.controller.decideServers({ ids: [id], decision: { action: 'link', asset_id: srv } }, world.ctx);
  await stays('the server undone and linked again');
  await world.h.controller.decideServers({ ids: machines.map(({ id }) => id), decision: { action: 'set_aside' } }, world.ctx);
  await world.h.controller.undoServers({ ids: machines.map(({ id }) => id) }, world.ctx);
  for (const source of ['file', 'glpi'] as const) await read(world, [host('douarnenez', [])], true, source);
  await read(world, both);
  for (const { id } of (await world.h.controller.servers({ state: 'to_decide', q: 'quimper' }, world.ctx)).items) await world.h.controller.decideServers({ ids: [id], decision: { action: 'link', asset_id: srv } }, world.ctx);
  await stays('the server left the inventory and came back');

  // Another product is another question.
  const other = await technology(world, 'Database engine', 'Contoso');
  await decide(world, 'mariadb-server', { action: 'link', target: { kind: 'technology', id: other.id } });
  await apply(world);
  assert.deepEqual(await links(world, srv), ['Apache HTTP Server', 'Database engine']);
}

/** The person writes the link back: it speaks for the inventory. */
async function testWrittenBack(world: World) {
  const srv = await asset(world, 'concarneau');
  await read(world, [host('concarneau', [MARIADB])]);
  await apply(world);
  await removeLink(world, srv, 'MariaDB');
  assert.equal((await difference(world)).length, 1);
  await world.mg.query(
    `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, source)
     SELECT $1, $2, t.id, v.id, 'manual' FROM technologies t JOIN technology_versions v ON v.technology_id = t.id AND v.label = '10.11' WHERE t.tenant_id = $1 AND t.name = 'MariaDB'`, [world.tenantId, srv],
  );
  assert.deepEqual(await difference(world), [['number_missing', 'concarneau', 'MariaDB']], 'only the number the person did not give');
  await apply(world);
  // And deletes it: the inventory had found it there, it does not put its own instead.
  await removeLink(world, srv, 'MariaDB');
  await apply(world);
  assert.deepEqual(await links(world, srv), []);
  assert.deepEqual(await difference(world), [['link_removed', 'concarneau', 'MariaDB']]);
}

async function testAssignmentRemoved(world: World) {
  const srv = await asset(world, 'carhaix');
  const erp = await application(world, 'Orion ERP');
  const list = [host('carhaix', [software('Orion', 'Orion ERP', '12.4')])];
  await read(world, list);
  await decide(world, 'Orion ERP', { action: 'link', target: { kind: 'application', id: erp } });
  await apply(world);
  const assigned = (): Promise<Array<{ id: string; app_instance_id: string }>> => world.mg.query(`SELECT id, app_instance_id FROM app_asset_assignments WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, srv]);
  const [held] = await assigned();
  await world.h.get('app-asset-assignments/app-asset-assignments.service', 'AppAssetAssignmentsService').delete(held.app_instance_id, held.id, world.userId, { manager: world.mg, tenantId: world.tenantId });
  for (const reading of [list, [host('carhaix', [])], list]) {
    await read(world, reading);
    await read(world, reading, true, 'glpi');
    await apply(world);
    assert.deepEqual(await assigned(), []);
  }
  assert.deepEqual((await difference(world)).map(([kind]) => kind), ['link_removed', 'link_removed']);
}

async function testSystemRemoved(world: World) {
  const srv = await asset(world, 'morlaix');
  await read(world, [host('morlaix', [], {}, UBUNTU)]);
  await apply(world);
  assert.deepEqual(await links(world, srv), ['Ubuntu']);
  await removeLink(world, srv, 'Ubuntu');
  for (const [source, os] of [['file', UBUNTU], ['glpi', UBUNTU], ['file', {}], ['file', { name: 'Ubuntu 26.04 LTS', version: '26.04' }]] as const) {
    await read(world, [host('morlaix', [], {}, os)], true, source);
    await apply(world);
    assert.deepEqual(await links(world, srv), [], `${source} ${JSON.stringify(os)}`);
  }
  assert.deepEqual((await difference(world)).map(([kind, name]) => [kind, name]), [['operating_system_removed', 'morlaix'], ['operating_system_removed', 'morlaix']]);
  // Another record of the same machine has none yet: it takes it.
  const next = await asset(world, 'morlaix-2');
  const [first] = await world.mg.query(`SELECT id FROM asset_external_links WHERE tenant_id = $1 AND source = 'file'`, [world.tenantId]);
  await world.h.controller.decideServers({ ids: [first.id], decision: { action: 'link', asset_id: next } }, world.ctx);
  await apply(world);
  assert.deepEqual(await links(world, next), ['Ubuntu']);
  // The machine that stays on the first record knows what was taken off it.
  await read(world, [host('morlaix', [software('Ubuntu', 'adduser', '3.1')], {}, UBUNTU)], true, 'glpi');
  await apply(world);
  assert.deepEqual(await links(world, srv), []);
}

/** A connection knows more than a file: it takes over the links the file wrote, which the file changes no more. */
async function testFileThenConnection(world: World) {
  const srv = await asset(world, 'landerneau');
  const said = async () => (await linksOf(world, srv)).map((row) => [row.technology, row.number, row.source]);
  const mariadb = (version: string) => [host('landerneau', [software('Ubuntu', 'mariadb-server', version)], {}, UBUNTU)];
  await read(world, mariadb('1:10.11.13-1'));
  await apply(world);
  const [before] = await world.mg.query(`SELECT array_agg(id ORDER BY id) AS ids FROM asset_technologies WHERE asset_id = $1`, [srv]);
  await read(world, mariadb('1:10.11.14-1'), true, 'glpi');
  await apply(world);
  const taken = [['MariaDB', '1:10.11.14-1', 'agent:glpi'], ['Ubuntu', '24.04.4', 'agent:glpi']];
  assert.deepEqual(await said(), taken);
  assert.deepEqual((await world.mg.query(`SELECT array_agg(id ORDER BY id) AS ids FROM asset_technologies WHERE asset_id = $1`, [srv]))[0], before, 'the same links');
  // The file says something else: shown, never written, whatever the order.
  await read(world, [host('landerneau', [software('Ubuntu', 'mariadb-server', '1:10.6.2-1')], {}, { name: 'Debian GNU/Linux 12', version: '12.5' })]);
  assert.deepEqual((await difference(world)).map(([kind]) => kind).sort(), ['operating_system_differs', 'version_differs']);
  for (let pass = 0; pass < 2; pass += 1) { await apply(world); assert.deepEqual(await said(), taken); }
  assert.equal((await apply(world)).id, null, 'no coming and going');
  assert.equal((await serverNamed(world, 'landerneau')).state, 'applied');

  // Both together, for a server neither knew: the connection speaks.
  const other = await asset(world, 'landivisiau');
  await read(world, [host('landivisiau', [software('Ubuntu', 'mariadb-server', '1:10.6.2-1')])], false);
  await read(world, [host('landivisiau', [software('Ubuntu', 'mariadb-server', '1:10.11.14-1')])], false, 'glpi');
  await apply(world);
  assert.deepEqual((await linksOf(world, other)).map((row) => [row.number, row.source]), [['1:10.11.14-1', 'agent:glpi']]);
  // Never a person's.
  const typed = await asset(world, 'landunvez');
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, source) SELECT $1, $2, id, 'manual' FROM technologies WHERE tenant_id = $1 AND name = 'MariaDB'`, [world.tenantId, typed]);
  await read(world, [host('landunvez', [software('Ubuntu', 'mariadb-server', '1:10.11.14-1')])], false, 'glpi');
  await apply(world);
  assert.deepEqual((await linksOf(world, typed)).map((row) => [row.number, row.source]), [[null, 'manual']]);
}

void runInventorySpec('software inventory removals', [testLinkRemoved, testWrittenBack, testAssignmentRemoved, testSystemRemoved, testFileThenConnection]);
