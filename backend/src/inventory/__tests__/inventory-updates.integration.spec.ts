// @database-spec
import * as assert from 'node:assert/strict';
import {
  application, apply, asset, contextOf, decide, difference, host, id, linksOf, read, refused, removeLink, runInventorySpec, software, softwareNamed, technology, type World,
} from './inventory.fixtures';

// What Apply creates for an application nobody recorded, and the differences a person takes the
// inventory's word for (fourth round of trials of 26.12.5): both are said first, and written on Apply.

const MARIADB = (number: string) => software('Ubuntu', 'mariadb-server', `1:${number}-0ubuntu0.24.04.1`);
const shown = async (world: World) => (await world.h.controller.differences({}, world.ctx)).items;
const keyOf = async (world: World, kind: string) => {
  const found = (await shown(world)).filter((row) => row.kind === kind);
  assert.equal(found.length, 1, `${kind}: ${JSON.stringify(await difference(world))}`);
  assert.ok(found[0].update, `${kind} can be updated`);
  return found[0].update!;
};
/** Reads what it changes, then changes it. */
async function update(world: World, ...differences: string[]) {
  const preview = await world.h.controller.preview({ differences }, world.ctx);
  const report = await world.h.controller.apply({ differences, digest: preview.digest }, world.ctx);
  assert.ok(report.id, 'its report is kept');
  return report;
}
const deployments = (world: World) => world.mg.query(
  `SELECT a.name, ai.environment, (SELECT string_agg(s.name, ',' ORDER BY s.name) FROM app_asset_assignments aa JOIN assets s ON s.id = aa.asset_id WHERE aa.app_instance_id = ai.id) AS servers
     FROM applications a JOIN app_instances ai ON ai.application_id = a.id WHERE a.tenant_id = $1 ORDER BY a.name, ai.environment`, [world.tenantId]);
const NEW = { action: 'link', target: { kind: 'new_application', name: 'Cheese Control', editor: 'In-house' } };

/** A new application is a decision like the others: ready, said, then created with its deployments. */
async function testNewApplication(world: World) {
  const { controller } = world.h;
  await asset(world, 'riec-app');
  await asset(world, 'riec-test', { environment: 'test' });
  const list = [software('In-house', 'cheese-control', '4.2.0')];
  await read(world, [host('riec-app', list), host('riec-test', list)]);
  const reader = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin', applications: 'reader' });
  const row = await softwareNamed(world, 'cheese-control');
  await refused(world, () => controller.decideSoftware({ ids: [row.id], decision: NEW }, reader), 403);
  await decide(world, 'cheese-control', NEW);
  const ready = await softwareNamed(world, 'cheese-control');
  assert.deepEqual([ready.state, ready.target], ['ready', { kind: 'new_application', name: 'Cheese Control', editor: 'In-house' }]);
  assert.deepEqual(await deployments(world), [], 'nothing before Apply');

  const preview = await controller.preview({}, world.ctx);
  assert.deepEqual([preview.applications.created, preview.applications.created_names, preview.applications.assigned, preview.technologies.created, preview.applications.deployments.items.map(({ environment }) => environment).sort()],
    [1, ['Cheese Control'], 2, 0, ['prod', 'test']]);
  const mute = await controller.apply({}, reader);
  assert.deepEqual([mute.applications.created, mute.applications.withheld], [0, 2], 'left for somebody who may create it');
  await apply(world, { digest: (await controller.preview({}, world.ctx)).digest });
  assert.deepEqual(await deployments(world), [
    { name: 'Cheese Control', environment: 'prod', servers: 'riec-app' }, { name: 'Cheese Control', environment: 'test', servers: 'riec-test' },
  ]);
  const applied = await softwareNamed(world, 'cheese-control');
  assert.deepEqual([applied.state, applied.target.kind, applied.target.name], ['applied', 'application', 'Cheese Control']);
  assert.equal((await apply(world)).id, null, 'once');
  const [counts] = (await controller.reports({ kind: 'apply' }, world.ctx)).items.filter((report: any) => report.counts.applications_created === 1);
  assert.equal((counts as any).counts.deployments, 2);
}

/** An application of that name is the one meant, whether it was there or came since. */
async function testApplicationAlreadyThere(world: World) {
  await asset(world, 'bannalec');
  await application(world, 'Old Till', ['prod']);
  await read(world, [host('bannalec', [software(null, 'old-till', '1'), software(null, 'cheese-control', '4')])]);
  await decide(world, 'old-till', { action: 'link', target: { kind: 'new_application', name: 'OLD TILL' } });
  assert.equal((await softwareNamed(world, 'old-till')).target.kind, 'application');
  await decide(world, 'cheese-control', NEW);
  await application(world, 'Cheese control', []);
  const report = await apply(world);
  assert.deepEqual([report.applications.created, report.applications.deployments.created], [0, 1]);
  assert.deepEqual((await deployments(world)).map(({ name, servers }: any) => [name, servers]), [['Cheese control', 'bannalec'], ['Old Till', 'bannalec']]);
  assert.equal((await softwareNamed(world, 'cheese-control')).target.name, 'Cheese control');
}

/** The version of a person, taken from the inventory, then kept by it; nothing else is written. */
async function testVersion(world: World) {
  const srv = await asset(world, 'moelan');
  const mariadb = await technology(world, 'MariaDB', 'MariaDB Foundation', ['10.6', '10.11']);
  const typed = await id(world.mg, `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source, notes) VALUES ($1, $2, $3, $4, '10.6.1', 'manual', 'mine')`, [world.tenantId, srv, mariadb.id, mariadb.versions[0]]);
  await read(world, [host('moelan', [MARIADB('10.11.13')])]);
  await apply(world);
  await read(world, [host('moelan', [MARIADB('10.11.13'), software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')])]);
  const key = await keyOf(world, 'version_differs');
  const preview = await world.h.controller.preview({ differences: [key] }, world.ctx);
  assert.deepEqual([preview.links.updated, preview.links.created, preview.links.items.map(({ technology: name, version, server }) => [name, version, server])], [1, 0, [['MariaDB', '1:10.11.13-0ubuntu0.24.04.1', 'moelan']]]);
  await refused(world, () => world.h.controller.apply({ differences: [key], digest: 'other' }, world.ctx), 409, 'inventory_changed');
  await update(world, key);
  assert.deepEqual(await linksOf(world, srv), [{ technology: 'MariaDB', version: '10.11', number: '1:10.11.13-0ubuntu0.24.04.1', source: 'agent:file', os: false }], 'and Apache waits for Apply');
  const [kept] = await world.mg.query(`SELECT id, notes FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, srv]);
  assert.deepEqual(kept, { id: typed, notes: 'mine' }, 'the same link, with its notes');
  const [entry] = await world.mg.query(`SELECT before_json->>'source' AS before, after_json->>'source' AS after FROM audit_log WHERE tenant_id = $1 AND table_name = 'asset_technologies' AND action = 'update' ORDER BY created_at DESC LIMIT 1`, [world.tenantId]);
  assert.deepEqual(entry, { before: 'manual', after: 'agent' });
  assert.deepEqual(await difference(world), []);
  await read(world, [host('moelan', [MARIADB('10.11.15')])]);
  await apply(world);
  assert.equal((await linksOf(world, srv))[0].number, '1:10.11.15-0ubuntu0.24.04.1', 'the inventory keeps it now');
}

/** The operating system and the fields of the record; a server Netbox holds is Netbox's. */
async function testRecord(world: World) {
  const srv = await asset(world, 'nevez', { serial: 'SN-OLD-1' });
  const debian = await technology(world, 'Debian', 'Debian', ['12']);
  await world.mg.query(`UPDATE technologies SET family = 'operating_system' WHERE id = $1`, [debian.id]);
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, is_operating_system, source) VALUES ($1, $2, $3, $4, true, 'manual')`, [world.tenantId, srv, debian.id, debian.versions[0]]);
  const machine = host('nevez', [], { serial: 'SN-OLD-1', address: '10.20.0.5', rack: 'A1', rack_unit: '12' }, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' });
  // The fields of a record are GLPI's to compare.
  await read(world, [machine], true, 'glpi');
  await apply(world);
  // A person changes the record since.
  await world.mg.query(`UPDATE assets SET name = 'old', hostname = NULL, fqdn = NULL, ip_addresses = jsonb_set(ip_addresses, '{0,ip}', '"10.20.0.9"') WHERE id = $1`, [srv]);
  await world.mg.query(`UPDATE asset_hardware_info SET serial_number = 'SN-TYPED-9', rack_location = 'B7' WHERE asset_id = $1`, [srv]);
  const report = await update(world, await keyOf(world, 'operating_system_differs'), await keyOf(world, 'name_differs'), await keyOf(world, 'serial_number_differs'), await keyOf(world, 'address_differs'), await keyOf(world, 'rack_differs'));
  const [record] = await world.mg.query(`SELECT a.name, a.ip_addresses->0->>'ip' AS ip, h.serial_number, h.rack_location, h.rack_unit::text FROM assets a JOIN asset_hardware_info h ON h.asset_id = a.id WHERE a.id = $1`, [srv]);
  assert.deepEqual(record, { name: 'nevez', ip: '10.20.0.5', serial_number: 'SN-OLD-1', rack_location: 'A1', rack_unit: '12' });
  assert.deepEqual([report.updated.items.map(({ fields }) => fields.sort()), report.completed.servers, report.operating_systems.written], [[['address', 'name', 'rack', 'serial_number']], 0, 1]);
  assert.deepEqual((await linksOf(world, srv)).filter(({ os }) => os).map(({ technology: name, version }) => [name, version]), [['Ubuntu', '24.04 LTS']]);
  assert.deepEqual(await difference(world), []);
  // The system a person deleted, put back on demand.
  await removeLink(world, srv, 'Ubuntu');
  await update(world, await keyOf(world, 'operating_system_removed'));
  assert.deepEqual((await linksOf(world, srv)).filter(({ os }) => os).map(({ technology: name }) => name), ['Ubuntu']);
}

/** A software no longer read leaves the server, and comes back when it is read again. */
async function testNoLongerRead(world: World) {
  const srv = await asset(world, 'tregunc');
  const both = [host('tregunc', [MARIADB('10.11.13'), software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')])];
  await read(world, both);
  await apply(world);
  await read(world, [host('tregunc', [MARIADB('10.11.13')])]);
  const report = await update(world, await keyOf(world, 'software_missing'));
  assert.deepEqual([report.links.removed, report.links.items.map(({ action }) => action)], [1, ['remove']]);
  assert.deepEqual((await linksOf(world, srv)).map(({ technology: name }) => name), ['MariaDB']);
  assert.deepEqual(await difference(world), []);
  await read(world, both);
  await apply(world);
  assert.equal((await linksOf(world, srv)).length, 2, 'no person deleted it');
}

/** What a person deleted comes back when a person asks for it, and an application gets its missing deployment. */
async function testBackAndDeployed(world: World) {
  const srv = await asset(world, 'melgven', { environment: 'test' });
  await application(world, 'Orion ERP', ['prod']);
  await read(world, [host('melgven', [MARIADB('10.11.13'), software('Orion', 'Orion ERP', '12.4')])]);
  await decide(world, 'Orion ERP', { action: 'accept' });
  await apply(world);
  await removeLink(world, srv, 'MariaDB');
  const [back, missing] = [await keyOf(world, 'link_removed'), await keyOf(world, 'no_deployment')];
  const report = await update(world, back, missing);
  assert.deepEqual([report.links.created, report.applications.deployments.created, report.applications.assigned], [1, 1, 1]);
  assert.deepEqual((await linksOf(world, srv)).map(({ technology: name }) => name), ['MariaDB']);
  assert.ok((await deployments(world)).some((row: any) => row.environment === 'test' && row.servers === 'melgven'));
  assert.deepEqual(await difference(world), []);
}

/** What a request may name, and what is settled on the record alone. */
async function testRequests(world: World) {
  const { controller } = world.h;
  for (const differences of [[], ['software:1'], ['name:x'], 'link:', Array(501).fill('link:00000000-0000-4000-8000-000000000000')]) await refused(world, () => controller.preview({ differences } as any, world.ctx), 400);
  await refused(world, () => controller.preview({ differences: ['link:00000000-0000-4000-8000-000000000000'], source: 'file' } as any, world.ctx), 400);
  await asset(world, 'scaer');
  await read(world, [host('scaer', [MARIADB('10.11.13')])]);
  const nothing = await controller.apply({ differences: ['link:00000000-0000-4000-8000-000000000000'] }, world.ctx);
  assert.deepEqual([nothing.id, nothing.servers.linked, nothing.links.created], [null, 0, 0], 'a difference that is gone writes nothing, and nothing else is written');
  await apply(world);
  await read(world, [host('other', [])]);
  const [gone] = (await shown(world)).filter(({ kind }) => kind === 'server_missing');
  assert.equal(gone.update, null);
}

void runInventorySpec('inventory updates', [testNewApplication, testApplicationAlreadyThere, testVersion, testRecord, testNoLongerRead, testBackAndDeployed, testRequests]);
