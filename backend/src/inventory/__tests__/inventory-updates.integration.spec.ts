// @database-spec
import * as assert from 'node:assert/strict';
import {
  inHouse, apply, asset, contextOf, decide, difference, host, id, linksOf, read, refused, removeLink, runInventorySpec, software, softwareNamed, technology, type World,
} from './inventory.fixtures';

// What Apply creates for an application nobody recorded, what a new server is proposed with, and what a
// person answers to the differences (one screen, 26.12.5): all is said first, and written by the one Apply.

const MARIADB = (number: string) => software('Ubuntu', 'mariadb-server', `1:${number}-0ubuntu0.24.04.1`);
const shown = async (world: World) => (await world.h.controller.differences({}, world.ctx)).items;
const keyOf = async (world: World, kind: string) => {
  const found = (await shown(world)).filter((row) => row.kind === kind);
  assert.equal(found.length, 1, `${kind}: ${JSON.stringify(await difference(world))}`);
  assert.ok(found[0].can_take, `${kind} can be taken`);
  return found[0].key;
};
const answer = (world: World, answered: 'take' | 'keep' | null, ...keys: string[]) => world.h.controller.answerDifferences({ keys, answer: answered }, world.ctx);
const answers = async (world: World) => (await shown(world)).map((row) => [row.kind, row.answer]);
/** Answers that the record takes it, reads what Apply changes, then applies. */
async function update(world: World, ...keys: string[]) {
  assert.deepEqual(await answer(world, 'take', ...keys), { updated: keys.length, skipped: [] });
  const preview = await world.h.controller.preview({}, world.ctx);
  const report = await world.h.controller.apply({ digest: preview.digest }, world.ctx);
  assert.ok(report.id, 'its report is kept');
  assert.equal(report.refused.total, 0);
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
  assert.deepEqual([ready.state, ready.target], ['ready', { kind: 'new_application', name: 'Cheese Control', editor: 'In-house', product: { kind: 'new', name: 'cheese-control', editor: 'In-house' } }]);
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
  await inHouse(world, 'Old Till', ['prod']);
  await read(world, [host('bannalec', [software(null, 'old-till', '1'), software(null, 'cheese-control', '4')])]);
  await decide(world, 'old-till', { action: 'link', target: { kind: 'new_application', name: 'OLD TILL' } });
  assert.equal((await softwareNamed(world, 'old-till')).target.kind, 'application');
  await decide(world, 'cheese-control', NEW);
  await inHouse(world, 'Cheese control', []);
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
  const key = await keyOf(world, 'version_differs');
  const nothing = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual([nothing.links.updated, nothing.differences], [0, 1], 'a question writes nothing');
  await answer(world, 'take', key);
  assert.deepEqual(await answers(world), [['version_differs', 'take']]);
  assert.equal((await linksOf(world, srv))[0].version, '10.6', 'nothing before Apply');
  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual([preview.links.updated, preview.links.created, preview.differences, preview.links.items.map(({ technology: name, version, server }) => [name, version, server])], [1, 0, 0, [['MariaDB', '1:10.11.13-0ubuntu0.24.04.1', 'moelan']]]);
  await refused(world, () => world.h.controller.apply({ digest: nothing.digest }, world.ctx), 409, 'inventory_changed');
  await update(world, key);
  assert.deepEqual(await linksOf(world, srv), [{ technology: 'MariaDB', version: '10.11', number: '1:10.11.13-0ubuntu0.24.04.1', source: 'agent:file', os: false }]);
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
  await inHouse(world, 'Orion ERP', ['prod']);
  await read(world, [host('melgven', [MARIADB('10.11.13'), software('Orion', 'Orion ERP', '12.4')])]);
  await decide(world, 'Orion ERP', { action: 'accept' });
  await apply(world);
  await removeLink(world, srv, 'MariaDB');
  const [back, missing] = [await keyOf(world, 'link_removed'), await keyOf(world, 'no_deployment')];
  // Its only deployment is proposed: this one is a new one, where the server is.
  assert.deepEqual(await world.h.controller.answerDifferences({ keys: [missing], answer: 'take', deployments: { [missing]: { environment: 'test' } } }, world.ctx), { updated: 1, skipped: [] });
  const report = await update(world, back);
  assert.deepEqual([report.links.created, report.applications.deployments.created, report.applications.assigned], [1, 1, 1]);
  assert.deepEqual((await linksOf(world, srv)).map(({ technology: name }) => name), ['MariaDB']);
  assert.ok((await deployments(world)).some((row: any) => row.environment === 'test' && row.servers === 'melgven'));
  assert.deepEqual(await difference(world), []);
}

/** Kept: the question comes back once the inventory says something else, and not before. */
async function testKept(world: World) {
  const srv = await asset(world, 'nizon');
  const mariadb = await technology(world, 'MariaDB', 'MariaDB Foundation', ['10.6', '10.11']);
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source) VALUES ($1, $2, $3, $4, '10.6.1', 'manual')`, [world.tenantId, srv, mariadb.id, mariadb.versions[0]]);
  await read(world, [host('nizon', [MARIADB('10.11.13')])]);
  await apply(world);
  const key = await keyOf(world, 'version_differs');
  await answer(world, 'keep', key);
  const list = async (filter: string) => (await world.h.controller.differences({ answer: filter }, world.ctx)).total;
  assert.deepEqual([await list('open'), await list('keep'), await list('take')], [0, 1, 0]);
  assert.equal((await apply(world)).id, null, 'and nothing is written');
  await read(world, [host('nizon', [MARIADB('10.11.13')])]);
  assert.deepEqual(await answers(world), [['version_differs', 'keep']], 'the same reading asks nothing');
  await read(world, [host('nizon', [MARIADB('10.11.15')])]);
  assert.deepEqual(await answers(world), [['version_differs', null]], 'another number does');
  await answer(world, 'keep', key);
  await answer(world, null, key);
  assert.deepEqual(await answers(world), [['version_differs', null]], 'and an answer is taken back');
  const said = await world.mg.query(`SELECT before_json->>'answer' AS before, after_json->>'answer' AS after FROM audit_log WHERE tenant_id = $1 AND table_name = 'inventory_differences' ORDER BY created_at, id`, [world.tenantId]);
  assert.equal(said.length, 3);
  assert.equal((await linksOf(world, srv))[0].version, '10.6');
}

/** An answer given before the button is not lost to a reading, holds for what was read, and for the record as it was. */
async function testAnswersHold(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'langonnet');
  const mariadb = await technology(world, 'MariaDB', 'MariaDB Foundation', ['10.6', '10.11']);
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source) VALUES ($1, $2, $3, $4, '10.6.1', 'manual')`, [world.tenantId, srv, mariadb.id, mariadb.versions[0]]);
  const list = (number: string) => [host('langonnet', [MARIADB(number)])];
  await read(world, list('10.11.13'));
  assert.equal((await controller.summary(world.ctx)).servers.ready, 1, 'recognised, not written yet');
  const key = await keyOf(world, 'version_differs');
  for (const given of ['keep', 'take'] as const) {
    await answer(world, given, key);
    await read(world, list('10.11.13'));
    assert.deepEqual(await answers(world), [['version_differs', given]], `${given}: the same reading asks nothing`);
  }
  // On screen before another reading: what the person saw is not what would be written.
  const [{ value }] = await shown(world);
  await read(world, list('10.11.15'));
  assert.deepEqual(await answers(world), [['version_differs', null]]);
  const late = (answered: 'take' | 'keep' | null, seen: string) => controller.answerDifferences({ keys: [key], answer: answered, values: { [key]: seen } }, world.ctx);
  for (const given of ['take', 'keep'] as const) assert.deepEqual(await late(given, value), { updated: 0, skipped: [{ id: key, reason: 'changed' }] });
  assert.deepEqual(await answers(world), [['version_differs', null]]);
  assert.deepEqual(await late('take', (await shown(world))[0].value), { updated: 1, skipped: [] });
  // Corrected by hand since: the answer was about another value.
  await world.mg.query(`UPDATE asset_technologies SET installed_version = '10.6.9' WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, srv]);
  assert.deepEqual(await answers(world), [['version_differs', null]]);
  await refused(world, () => controller.answerDifferences({ keys: [key], answer: 'keep', values: 'x' as any }, world.ctx), 400);
}

/** An application the person does not read is not theirs to answer: a colleague's word stays. */
async function testHiddenApplication(world: World) {
  await asset(world, 'priziac', { environment: 'test' });
  await inHouse(world, 'Orion ERP', ['prod']);
  await read(world, [host('priziac', [software('Orion', 'Orion ERP', '12.4')])]);
  await decide(world, 'Orion ERP', { action: 'accept' });
  const key = await keyOf(world, 'no_deployment');
  await answer(world, 'take', key);
  const blind = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' });
  for (const given of ['keep', null]) assert.deepEqual(await world.h.controller.answerDifferences({ keys: [key], answer: given }, blind), { updated: 0, skipped: [{ id: key, reason: 'not_found' }] });
  assert.deepEqual(await answers(world), [['no_deployment', 'take']]);
}

/** The same machines under other numbers, before anything is written: they are the new servers, and no question. */
async function testRenumbered(world: World) {
  const machines = (prefix: string) => ['ploerdut', 'lignol'].map((name) => host(name, [], { external_id: `${prefix}${name}` }));
  const stateOf = async () => { const { servers } = await world.h.controller.summary(world.ctx); return [servers.ready, servers.to_decide]; };
  await read(world, machines(''));
  assert.deepEqual(await stateOf(), [2, 0]);
  await read(world, machines('id-'));
  assert.deepEqual(await stateOf(), [2, 0]);
  await read(world, [...machines('id-'), host('lignol', [], { external_id: 'other' })]);
  assert.deepEqual(await stateOf(), [2, 1], 'two machines of one name are still a question');
}

/** A server listed no more: its record is retired once a person says so, or kept. */
async function testRetired(world: World) {
  const [gone, stays] = [await asset(world, 'scaer'), await asset(world, 'elliant')];
  await read(world, [host('scaer', []), host('elliant', []), host('tourch', [])]);
  await apply(world);
  await read(world, [host('tourch', [])]);
  const missing = (await shown(world)).filter(({ kind }) => kind === 'server_missing');
  assert.deepEqual(missing.map(({ can_take, answer: given }) => [can_take, given]), [[true, null], [true, null]]);
  const of = (assetId: string) => missing.find(({ server }) => server.asset?.id === assetId)!.key;
  await answer(world, 'keep', of(stays));
  const report = await update(world, of(gone));
  assert.deepEqual([report.retired.servers, report.retired.items.map(({ name }) => name)], [1, ['scaer']]);
  const status = await world.mg.query(`SELECT name, status FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY name`, [world.tenantId, [gone, stays]]);
  assert.deepEqual(status.map((row: any) => [row.name, row.status === 'retired']), [['elliant', false], ['scaer', true]]);
  assert.deepEqual(await answers(world), [['server_missing', 'keep']], 'a retired record is no question');
}

/** One the record refuses is said and asked again; the rest is written. */
async function testRefusedAnswer(world: World) {
  const srv = await asset(world, 'guiscriff');
  await read(world, [host('guiscriff', [MARIADB('10.11.13')], { serial: 'SN-G-0001' }), host('lanvenegen', [])], true, 'glpi');
  await apply(world);
  await world.mg.query(`UPDATE assets SET name = 'old', hostname = NULL, fqdn = NULL WHERE id = $1`, [srv]);
  await asset(world, 'guiscriff');
  await read(world, [host('guiscriff', [MARIADB('10.11.13'), software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')], { serial: 'SN-G-0001' }), host('lanvenegen', [])], true, 'glpi');
  await answer(world, 'take', await keyOf(world, 'name_differs'));
  const report = await apply(world);
  assert.deepEqual(report.refused.items.map(({ kind, name }) => [kind, name]), [['difference', 'old']]);
  assert.equal((await linksOf(world, srv)).length, 2, 'Apache is written');
  assert.deepEqual((await answers(world)).filter(([kind]) => kind === 'name_differs'), [['name_differs', null]]);
}

/** A new server is ready with what the workspace has most, then with what the person chose last. */
async function testNewServers(world: World) {
  const { controller } = world.h;
  const other = await id(world.mg, `INSERT INTO locations (tenant_id, name, hosting_type, location_reference) VALUES ($1, 'Aaa second site', 'on_prem', 'LOC-SECOND')`, [world.tenantId]);
  for (const name of ['un', 'deux']) await asset(world, name, { kind: 'physical_server' });
  await read(world, [host('mellac', [MARIADB('10.11.13')]), host('baye', [], { kind: 'VMware' })], false);
  const proposed = async (name: string) => { const row = (await controller.servers({ state: 'ready' }, world.ctx)).items.find((item) => item.name === name)!; return [row.decided_by, row.proposal!.asset!.kind, row.proposal!.asset!.environment, row.proposal!.asset!.location_id === world.locationId]; };
  assert.deepEqual(await proposed('mellac'), ['rule', 'physical_server', 'prod', true]);
  assert.deepEqual(await proposed('baye'), ['rule', 'virtual_machine', 'prod', true], 'what the machine says of itself counts first');
  const summary = await controller.summary(world.ctx);
  assert.deepEqual([summary.servers.ready, summary.servers.to_decide, summary.software.ready], [2, 0, 1], 'its software is ready with it');
  const [baye] = (await controller.servers({ state: 'ready', q: 'baye' }, world.ctx)).items;
  await controller.decideServers({ ids: [baye.id], decision: { action: 'create', asset: { kind: 'virtual_machine', environment: 'test', location_id: other } } }, world.ctx);
  assert.deepEqual((await controller.software({ state: 'ready' }, world.ctx)).items.map((item) => item.server_names), [['mellac']]);
  const listed = async (action: string) => (await controller.servers({ state: 'ready', action }, world.ctx)).total;
  assert.deepEqual([await listed('create'), await listed('link')], [2, 0]);
  await refused(world, () => controller.servers({ action: 'x' }, world.ctx), 400);
  // Created without a word more: what a new server is proposed with, which follows the last choice.
  const mellac = (await controller.servers({ state: 'ready', q: 'mellac' }, world.ctx)).items[0];
  await controller.decideServers({ ids: [mellac.id], decision: { action: 'set_aside' } }, world.ctx);
  await controller.decideServers({ ids: [mellac.id], decision: { action: 'create' } }, world.ctx);
  assert.deepEqual((await proposed('mellac')).slice(0, 3), ['person', 'virtual_machine', 'test']);
  await controller.undoServers({ ids: [mellac.id] }, world.ctx);
  await controller.decideServers({ ids: [mellac.id], decision: { action: 'create', asset: { kind: 'physical_server', environment: 'prod', location_id: mellac.proposal!.asset!.location_id } } }, world.ctx);
  await controller.decideServers({ ids: [baye.id], decision: { action: 'create', asset: { kind: 'virtual_machine', environment: 'test', location_id: other } } }, world.ctx);
  await read(world, [host('arzano', [])], false);
  assert.deepEqual(await proposed('arzano'), ['rule', 'virtual_machine', 'test', false]);
  assert.deepEqual(await proposed('mellac'), ['person', 'physical_server', 'prod', true], 'what was chosen stays');
  const report = await apply(world);
  assert.deepEqual([report.servers.created, report.links.created], [3, 1]);
}

/** What a request may name, and what is settled on the record alone. */
async function testRequests(world: World) {
  const { controller } = world.h;
  const unknown = 'link:00000000-0000-4000-8000-000000000000';
  for (const keys of [undefined, [], ['software:1'], ['name:x'], 'link:', Array(501).fill(unknown)]) await refused(world, () => controller.answerDifferences({ keys, answer: 'take' } as any, world.ctx), 400);
  await refused(world, () => controller.answerDifferences({ keys: [unknown], answer: 'yes' }, world.ctx), 400);
  assert.deepEqual(await answer(world, 'take', unknown), { updated: 0, skipped: [{ id: unknown, reason: 'not_found' }] });
}

/** The technology and the version of an operating system are said as those of a software, once, and described in the language of the person. */
async function testNewSystem(world: World) {
  const { controller } = world.h;
  const systems = async (...names: string[]) => {
    await world.mg.query('DELETE FROM asset_external_links WHERE tenant_id = $1', [world.tenantId]);
    await read(world, names.map((name, index) => host(`auray-${index + 1}`, [software('F5 Networks', 'nginx', '1.24.0')], {}, { name })));
    return controller.preview({}, world.ctx);
  };
  const named = ({ created, items }: Awaited<ReturnType<typeof systems>>['technologies']) => [created, items.map(({ target, servers }) => [(target as { name: string }).name, servers])];
  const said = ({ technologies, versions, operating_systems }: Awaited<ReturnType<typeof systems>>) => ({
    technologies: named(technologies),
    ofSystems: named(operating_systems.technologies),
    versions: [versions.created, versions.items.map(({ technology: of, label }) => `${of} ${label}`)],
  });
  for (const name of ['auray-1', 'auray-2', 'auray-3']) await asset(world, name);
  await world.mg.query(`UPDATE users SET locale = 'fr' WHERE tenant_id = $1`, [world.tenantId]);
  await technology(world, 'nginx', 'F5 Networks', ['1.24.0']);

  const preview = await systems('Debian GNU/Linux 12 (bookworm)', 'Debian GNU/Linux 12 (bookworm)', 'Kerlinux 3');
  const expected = { technologies: [2, [['Debian', 2], ['Kerlinux', 1]]], ofSystems: [2, [['Debian', 2], ['Kerlinux', 1]]], versions: [1, ['Kerlinux 3']] };
  assert.deepEqual(said(preview), expected);
  const count = async () => Number((await world.mg.query(`SELECT count(*)::int AS n FROM technologies WHERE tenant_id = $1`, [world.tenantId]))[0].n);
  const before = await count();
  assert.deepEqual(said(await controller.apply({ digest: preview.digest }, world.ctx)), expected);
  assert.equal(await count(), before + 2, 'what was announced');
  const [{ description }] = await world.mg.query(`SELECT description FROM technologies WHERE tenant_id = $1 AND catalog_key = 'debian'`, [world.tenantId]);
  assert.match(description, /^Distribution Linux/);

  // The workspace has them now.
  for (const name of ['auray-1', 'auray-2', 'auray-3']) await world.mg.query('DELETE FROM assets WHERE tenant_id = $1 AND name = $2', [world.tenantId, name]);
  await asset(world, 'auray-1');
  assert.deepEqual(said(await systems('Debian GNU/Linux 12 (bookworm)')), { technologies: [0, []], ofSystems: [0, []], versions: [0, []] });

  // Typed by hand under another name, bearing the published name of the entry: completed, not created.
  await world.mg.query(`UPDATE technologies SET catalog_key = NULL, name = 'Our Debian', cve_names = '[{"vendor":"Debian","product":"Debian Linux"}]'::jsonb WHERE tenant_id = $1 AND catalog_key = 'debian'`, [world.tenantId]);
  const typed = await systems('Debian GNU/Linux 12 (bookworm)');
  const known = await count();
  await controller.apply({ digest: typed.digest }, world.ctx);
  assert.equal(await count() - known, typed.technologies.created);

  // Beside a software that makes one too: which one the system adds is said.
  await read(world, [host('auray-1', [MARIADB('10.11.13')], {}, { name: 'Penlinux 7' })]);
  const both = said(await controller.preview({}, world.ctx));
  assert.deepEqual([both.technologies[0], both.ofSystems], [2, [1, [['Penlinux', 1]]]]);
}

void runInventorySpec('inventory updates', [testNewApplication, testApplicationAlreadyThere, testVersion, testRecord, testNoLongerRead, testBackAndDeployed, testKept, testAnswersHold, testHiddenApplication, testRenumbered, testRetired, testRefusedAnswer, testNewServers, testNewSystem, testRequests]);
