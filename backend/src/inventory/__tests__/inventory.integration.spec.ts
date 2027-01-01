// @database-spec
import * as assert from 'node:assert/strict';
import {
  inHouse, apply, asset, contextOf, createHarness, createHere, decide, decideServer, difference, host, id, linksOf, names, PROD, published, read, refused, rolledBack, rowsOf, seed, serverNamed,
  software, softwareNamed, technology, withoutCveList,
  type Harness, type World, unplaced,
} from './inventory.fixtures';
import type { InventoryNamesService } from '../inventory-names.service';
import { inventoryDisagreements } from '../server-disagreements';

// The software inventory from its reading to its links (lot V6a of 26.12.5): nothing reaches the
// records before Apply, a person is asked in doubt, and what a person typed is never changed.

/** Products CVE.org publishes and the catalog does not hold. */
const browsers = async ({ mg }: Pick<World, 'mg'>) => { await published(mg, 'Mozilla', 'Thunderbird', 2); await published(mg, 'Microsoft', 'Microsoft Edge'); };
const audits = async ({ mg, tenantId }: World, table: string) => (await mg.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = $2`, [tenantId, table]))[0].n as number;

/** Three machines, as a small company has them. */
const machines = () => [
  host('nantes-web', [
    software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21'), software('Ubuntu', 'php8.3', '8.3.6-0ubuntu0.24.04.6'), software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1'),
    software('Ubuntu', 'adduser', '3.137ubuntu1'), software('Ubuntu', 'libssl3t64', '3.0.13-0ubuntu3.6'), software('Ubuntu', 'semaphore', '2.10.22'),
  ], { kind: 'QEMU', fqdn: 'nantes-web.example.test' }, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' }),
  host('nantes-files', [software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21'), software('Ubuntu', 'adduser', '3.137ubuntu1')], { kind: 'QEMU' }, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' }),
  host('NANTES-DESK', [
    software('Mozilla', 'Mozilla Thunderbird (x64 fr)', '140.2.0'), software('Contoso', 'Contoso Billing', '4.2'), software('Dana Reyes', 'Shelf Packer 24.08 (x64)', '24.08'),
    software('Microsoft Corporation', 'Security Update for Windows (KB5000001)', null, { component: 'update' }), software('Microsoft Corporation', 'Photos', '2024.1', { component: 'built_in' }),
  ], { kind: 'Desktop' }, { name: 'Microsoft Windows 11 Pro', version: '25H2', build: '26200.9711' }),
];

/** The whole path, on a small company: what is ready, asked and set aside, then two applications. */
async function testWholePath(world: World) {
  const { controller } = world.h;
  const desk = await asset(world, 'nantes-desk');
  await published(world.mg, 'Shelf Packer', 'Shelf Packer', 3);
  await browsers(world);
  const before = await rowsOf(world);
  const counts = await read(world, machines());
  assert.deepEqual([counts.servers, counts.software, counts.installations, counts.added], [3, 11, 13, 13]);

  // The reading wrote its own lists, and no record.
  const after = await rowsOf(world);
  for (const table of ['asset_technologies', 'technologies', 'technology_versions', 'assets', 'app_asset_assignments']) assert.equal(after[table], before[table], table);

  // The machines nothing looks like are new servers, ready with their software.
  assert.deepEqual(await names(world, 'ready'), ['apache2', 'mariadb-server', 'Mozilla Thunderbird', 'php8.3']);
  assert.deepEqual([(await serverNamed(world, 'nantes-web')).state, (await serverNamed(world, 'nantes-web')).reason], ['ready', 'unknown_server']);
  await unplaced(world, 'nantes-web', 'nantes-files');

  // Ready: Apply would write it now. What only waits for its servers is not, and says how many wait.
  assert.deepEqual(await names(world, 'ready'), ['Mozilla Thunderbird']);
  assert.deepEqual(await names(world, 'applied'), ['apache2', 'mariadb-server', 'php8.3']);
  const waits = await softwareNamed(world, 'apache2');
  assert.deepEqual([waits.pending, waits.written, waits.servers, waits.servers_to_decide, waits.reason], [2, 0, 2, 2, 'rule']);
  const waiting = await controller.software({ waiting: 'true', sort: 'name' }, world.ctx);
  assert.deepEqual([waiting.total, waiting.items.map(({ name }) => name)], [3, ['apache2', 'mariadb-server', 'php8.3']]);
  assert.deepEqual(waiting.items.map(({ publisher }) => publisher), [null, null, null], 'the distribution of one server is not the publisher of a package');
  assert.equal((await controller.software({ waiting: 'true', state: 'ready' }, world.ctx)).total, 0);
  assert.deepEqual(await names(world, 'to_decide'), ['Contoso Billing', 'semaphore', 'Shelf Packer']);
  assert.deepEqual(await names(world, 'set_aside'), ['adduser', 'libssl3t64', 'Photos', 'Security Update for Windows (KB5000001)']);
  const packer = await softwareNamed(world, 'Shelf Packer');
  assert.deepEqual([packer.reason, packer.candidates[0].kind, packer.known_cves, packer.servers], ['publisher_differs', 'cve_name', 3, 1]);
  assert.equal((await softwareNamed(world, 'libssl3t64')).reason, 'library');
  // The workstation has its record.
  assert.deepEqual([(await serverNamed(world, 'nantes-web')).state, (await serverNamed(world, 'nantes-web')).reason], ['to_decide', 'unknown_server']);
  const known = await serverNamed(world, 'NANTES-DESK');
  assert.deepEqual([known.state, known.reason, known.asset.id], ['ready', 'name', desk]);
  assert.deepEqual((await controller.summary(world.ctx)).software, { to_decide: 3, ready: 1, set_aside: 4, applied: 3 });
  assert.equal((await controller.summary(world.ctx)).waiting_for_server, 3);

  // First application: the only server that has a record. The others wait, and are counted.
  const first = await controller.preview({}, world.ctx);
  assert.deepEqual([first.servers.linked, first.servers.created, first.links.created, first.technologies.created, first.utilities.created], [1, 0, 1, 1, 1], 'Windows, its operating system, is a new technology');
  assert.deepEqual([first.waiting.servers, first.waiting.software, first.waiting.installations], [2, 3, 7]);
  assert.equal((await rowsOf(world)).technologies, before.technologies, 'a preview writes nothing');
  const report = await apply(world, { digest: first.digest });
  assert.ok(report.id);
  const count = (rows: Record<string, string>) => Number(rows.technologies.split(' ')[0]);
  assert.equal(count(await rowsOf(world)) - count(before), first.technologies.created + first.utilities.created, 'as many as announced');
  assert.deepEqual(await linksOf(world, desk), [
    { technology: 'Mozilla Thunderbird', version: '140.2', number: '140.2.0', source: 'agent:file', os: false },
    { technology: 'Windows', version: '11', number: '10.0.26200.9711', source: 'agent:file', os: true },
  ]);

  assert.deepEqual(await names(world, 'ready'), [], 'nothing left to write is nothing ready');

  // The questions answered, the next application takes what waited.
  await decideServer(world, 'nantes-web', createHere(world));
  await decideServer(world, 'nantes-files', createHere(world));
  assert.deepEqual(await names(world, 'ready'), ['apache2', 'mariadb-server', 'php8.3'], 'their servers are known now');
  await decide(world, 'Shelf Packer', { action: 'accept' });
  await decide(world, 'semaphore', { action: 'link', target: { kind: 'new', name: 'Semaphore UI', editor: 'Semaphore' } });
  await decide(world, 'Contoso Billing', { action: 'set_aside' });
  const second = await apply(world);
  assert.deepEqual([second.servers.created, second.waiting.installations], [2, 0]);
  const web = (await serverNamed(world, 'nantes-web')).asset;
  const links = await linksOf(world, web.id);
  assert.deepEqual(links.map((row) => [row.technology, row.version, row.number]), [
    ['Apache HTTP Server', '2.4', '2.4.58-1ubuntu8.21'], ['MariaDB', '10.11', '1:10.11.13-0ubuntu0.24.04.1'], ['PHP', '8.3', '8.3.6-0ubuntu0.24.04.6'], ['Semaphore UI', '2.10', '2.10.22'], ['Ubuntu', '24.04 LTS', '24.04.4'],
  ]);
  assert.deepEqual([(await names(world, 'ready')).length, (await names(world, 'to_decide')).length], [0, 0]);
  assert.equal((await names(world, 'applied')).length, 6);
  assert.equal((await controller.summary(world.ctx)).waiting_for_server, 0);
  const detail = await controller.softwareDetail(packer.id, {}, world.ctx);
  assert.deepEqual([detail.state, detail.installations.total, detail.installations.items[0].applied, detail.installations.items[0].server.environment, detail.history[0].by], ['applied', 1, true, 'prod', 'Ada Martin']);
  const reports = await controller.reports({ kind: 'apply' }, world.ctx);
  assert.equal(reports.total, 2);
  assert.equal((await controller.report(second.id!, world.ctx) as any).servers.created, 2);
  assert.equal((await controller.reports({ kind: 'read' }, world.ctx)).total, 1);

  // A second application, and the same reading twice more: not one row moves.
  const settled = await rowsOf(world);
  assert.equal((await apply(world)).id, null);
  for (let pass = 0; pass < 2; pass += 1) {
    const again = await read(world, machines());
    assert.deepEqual([again.added, again.updated, again.missing, again.servers_added], [0, 0, 0, 0]);
  }
  assert.equal((await apply(world)).id, null);
  assert.deepEqual(await rowsOf(world), settled);
  assert.equal((await controller.reports({ kind: 'apply' }, world.ctx)).total, 2);
}

/** Versions follow, what disappears is signalled, and a link a person deleted does not come back. */
async function testNextPasses(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'brest-app');
  await browsers(world);
  const other = await asset(world, 'brest-db');
  const at = (edge: string[], more = [software('Mozilla', 'Mozilla Thunderbird', '140.2.0')]) => [host('brest-app', [...edge.map((version) => software('Microsoft Corporation', 'Microsoft Edge', version)), ...more])];
  const db = host('brest-db', [software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1')]);
  await read(world, [...at(['138.0.3351.55', '140.0.3485.54']), db]);
  await apply(world);
  const edges = async () => (await linksOf(world, srv)).filter((row) => row.technology === 'Microsoft Edge').map((row) => [row.version, row.number]);
  // Two versions of one software on a server are two links.
  assert.deepEqual(await edges(), [['138.0', '138.0.3351.55'], ['140.0', '140.0.3485.54']]);
  const [thunderbird] = await world.mg.query(`SELECT at.id FROM asset_technologies at JOIN technologies t ON t.id = at.technology_id WHERE at.asset_id = $1 AND t.name = 'Mozilla Thunderbird'`, [srv]);

  // One is updated, the other is gone; its link stays until a person removes it.
  await read(world, [...at(['140.0.3485.66'], [software('Mozilla', 'Mozilla Thunderbird', '141.0')]), db]);
  assert.deepEqual(await edges(), [['138.0', '138.0.3351.55'], ['140.0', '140.0.3485.54']], 'nothing before Apply');
  assert.deepEqual(await difference(world), [['software_missing', 'brest-app', 'Microsoft Edge']]);
  const report = await apply(world);
  assert.deepEqual([report.links.updated, report.links.created, report.differences], [2, 0, 1]);
  assert.deepEqual(report.links.items.map(({ action, technology: of, version, server }) => [action, of, version, server]).sort(), [['update', 'Microsoft Edge', '140.0.3485.66', 'brest-app'], ['update', 'Mozilla Thunderbird', '141.0', 'brest-app']], 'by name');
  assert.deepEqual(await edges(), [['138.0', '138.0.3351.55'], ['140.0', '140.0.3485.66']]);
  const followed = (await linksOf(world, srv)).filter((row) => row.technology === 'Mozilla Thunderbird');
  assert.deepEqual(followed.map((row) => [row.version, row.number]), [['141.0', '141.0']]);
  assert.equal((await world.mg.query(`SELECT id FROM asset_technologies WHERE id = $1`, [thunderbird.id])).length, 1, 'the same link, its version changed');

  // A person deletes a link the inventory still reads: signalled, never written again.
  await world.mg.query(`DELETE FROM asset_technologies WHERE id = $1`, [thunderbird.id]);
  assert.deepEqual((await difference(world)).map(([kind]) => kind).sort(), ['link_removed', 'software_missing']);
  assert.equal((await apply(world)).id, null);
  assert.equal((await linksOf(world, srv)).some((row) => row.technology === 'Mozilla Thunderbird'), false);

  // A complete reading without a machine signals it; its record and its links stay.
  await read(world, at(['140.0.3485.66']));
  assert.ok((await difference(world)).some(([kind, name]) => kind === 'server_missing' && name === 'brest-db'));
  assert.equal((await linksOf(world, other)).length, 1);
  assert.equal((await controller.servers({ state: 'missing' }, world.ctx)).total, 1);
  // A partial one says nothing of the machines it leaves out, and a machine that comes back is linked again.
  await read(world, [db], false);
  assert.equal((await controller.summary(world.ctx)).servers.missing, 0);
  assert.equal((await serverNamed(world, 'brest-app')).state, 'applied');
}

/**
 * After a first import the planner knows nothing of the rows, and expected one where there were 150,000:
 * the lists took over 30 seconds. No statement that joins the installations is left to its nested loops.
 */
async function testStatements(world: World) {
  const { manager } = world.ctx as any;
  const query = manager.query.bind(manager);
  const loops: string[] = [];
  const setting = async () => (await query(`SELECT current_setting('enable_nestloop') AS found`))[0].found;
  const before = await setting();
  manager.query = async (sql: string, params?: unknown[]) => {
    if (/(FROM|UPDATE) inventory_installations \w+[\s\S]*\b(JOIN|FROM)\b|JOIN inventory_installations/i.test(sql) && await setting() !== 'off') loops.push(sql.replace(/\s+/g, ' ').slice(0, 160));
    return query(sql, params);
  };
  try {
    const { controller } = world.h;
    await asset(world, 'nantes-desk');
    await browsers(world);
    await read(world, machines());
    const { items } = await controller.software({ limit: 200 }, world.ctx);
    await controller.softwareDetail(items[0].id, {}, world.ctx);
    for (const sort of ['name', 'software']) await controller.servers({ sort }, world.ctx);
    await controller.serverDetail((await serverNamed(world, 'NANTES-DESK')).id, {}, world.ctx);
    await decide(world, 'semaphore', { action: 'link', target: { kind: 'new', name: 'Semaphore UI', editor: null } });
    await controller.undoSoftware({ ids: [(await softwareNamed(world, 'semaphore')).id] }, world.ctx);
    await apply(world);
    await difference(world);
    await read(world, machines());
  } finally {
    manager.query = query;
  }
  assert.deepEqual(loops, []);
  assert.equal(await setting(), before, 'the setting is given back');
}

/** A version with a zero in front is one version of its technology, whichever reading brings it. */
async function testVersionLabels(world: World) {
  await published(world.mg, '7-Zip', '7-Zip');
  const list = (...found: Array<[string, string]>) => found.map(([name, number]) => host(name, [software('7-Zip', '7-Zip', number)]));
  for (const name of ['plouay-1', 'plouay-2', 'plouay-3']) await asset(world, name);
  await read(world, list(['plouay-1', '23.01'], ['plouay-2', '24.08']));
  await apply(world);
  await read(world, list(['plouay-1', '23.01'], ['plouay-2', '24.09'], ['plouay-3', '23.01']));
  await apply(world);
  const labels = async () => (await world.mg.query(`SELECT v.label FROM technology_versions v JOIN technologies t ON t.id = v.technology_id WHERE v.tenant_id = $1 AND t.name = '7-Zip' ORDER BY 1`, [world.tenantId])).map((row: { label: string }) => row.label);
  assert.deepEqual(await labels(), ['23.01', '24.08', '24.09']);
  // Written `23.1` by hand, it is the same one.
  await world.mg.query(`UPDATE technology_versions SET label = '23.1' WHERE tenant_id = $1 AND label = '23.01'`, [world.tenantId]);
  await asset(world, 'plouay-4');
  await read(world, list(['plouay-4', '23.01']), false);
  await apply(world);
  assert.deepEqual(await labels(), ['23.1', '24.08', '24.09']);
}

/** The links and the operating system of a person or of another source are never changed: the disagreement is shown. */
async function testOthersLinks(world: World) {
  const srv = await asset(world, 'vannes-app');
  const mariadb = await technology(world, 'MariaDB', 'MariaDB Foundation', ['10.6', '10.11']);
  const typed = await id(world.mg, `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source, notes) VALUES ($1, $2, $3, $4, '10.6.1', 'manual', 'mine')`, [world.tenantId, srv, mariadb.id, mariadb.versions[0]]);
  const debian = await technology(world, 'Debian', 'Debian', ['12']);
  await world.mg.query(`UPDATE technologies SET family = 'operating_system' WHERE id = $1`, [debian.id]);
  const system = await id(world.mg, `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, is_operating_system, source) VALUES ($1, $2, $3, $4, true, 'manual')`, [world.tenantId, srv, debian.id, debian.versions[0]]);
  const mark = async () => JSON.stringify(await world.mg.query(`SELECT ctid, * FROM asset_technologies WHERE tenant_id = $1 ORDER BY id`, [world.tenantId]));
  const before = await mark();
  await read(world, [host('vannes-app', [software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1')], {}, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' })]);
  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual([preview.links.created, preview.links.updated, preview.operating_systems.written, preview.differences], [0, 0, 0, 2], JSON.stringify(preview));
  await apply(world);
  assert.equal(await mark(), before);
  const shown = (await world.h.controller.differences({ kind: 'version_differs' }, world.ctx)).items;
  assert.deepEqual([shown.length, shown[0].recorded, shown[0].read], [1, { version: '10.6', installed_version: '10.6.1', source: 'manual' }, { version: '1:10.11.13-0ubuntu0.24.04.1' }]);
  assert.ok((await difference(world)).some(([kind]) => kind === 'operating_system_differs'));
  // Linked without saying that it is the operating system: still what the person said.
  await world.mg.query(`UPDATE asset_technologies SET is_operating_system = false WHERE id = $1`, [system]);
  assert.equal((await world.h.controller.preview({}, world.ctx)).operating_systems.written, 0);
  // The person writes what the server really has: nothing is left to say, and nothing is written.
  await world.mg.query(`UPDATE asset_technologies SET technology_version_id = $2, installed_version = '10.11.13' WHERE id = $1`, [typed, mariadb.versions[1]]);
  assert.equal((await world.h.controller.differences({ kind: 'version_differs' }, world.ctx)).total, 0);
  assert.equal((await apply(world)).id, null);
}

/** A text that is no version (`latest`) creates none and replaces none; the row says it before Apply. */
async function testUnreadableVersions(world: World) {
  const [old, fresh] = [await asset(world, 'crozon-1'), await asset(world, 'crozon-2')];
  await published(world.mg, 'Grafana Labs', 'Grafana');
  const ubuntu = await technology(world, 'Ubuntu', 'Canonical', ['22.04']);
  await world.mg.query(`UPDATE technologies SET family = 'operating_system' WHERE id = $1`, [ubuntu.id]);
  const list = (one: string, two: string | null = null) => [
    host('crozon-1', [software('Grafana Labs', 'Grafana', one)], {}, { name: 'Ubuntu', version: one === '10.4.2' ? '22.04.5' : one }),
    ...(two ? [host('crozon-2', [software('Grafana Labs', 'Grafana', two)], {}, { name: 'Ubuntu', version: two })] : []),
  ];
  await read(world, list('10.4.2'));
  await apply(world);
  const linksOf = (assetId: string) => world.mg.query(
    `SELECT t.name, v.label, at.installed_version AS number FROM asset_technologies at JOIN technologies t ON t.id = at.technology_id LEFT JOIN technology_versions v ON v.id = at.technology_version_id
      WHERE at.tenant_id = $1 AND at.asset_id = $2 ORDER BY t.name`, [world.tenantId, assetId]);
  const versions = () => world.mg.query(`SELECT id, label FROM technology_versions WHERE tenant_id = $1 ORDER BY id`, [world.tenantId]);
  const [before, known] = [await linksOf(old), await versions()];
  assert.deepEqual(before, [{ name: 'Grafana', label: '10.4', number: '10.4.2' }, { name: 'Ubuntu', label: '22.04', number: '22.04.5' }]);
  for (const text of ['latest', 'installed', 'n/a', 'unknown']) {
    await read(world, list(text, text));
    const row = await softwareNamed(world, 'Grafana');
    assert.deepEqual(row.versions, [/^(latest|installed)$/.test(text) ? { version: text, servers: 2, unreadable: true } : { version: null, servers: 2 }]);
    const preview = await world.h.controller.preview({}, world.ctx);
    assert.deepEqual([preview.versions.created, preview.links.updated], [0, 0], text);
    await apply(world);
    assert.deepEqual([await linksOf(old), await versions()], [before, known], text);
    assert.deepEqual(await linksOf(fresh), [{ name: 'Grafana', label: null, number: null }, { name: 'Ubuntu', label: null, number: null }], text);
    assert.equal((await apply(world)).id, null, 'once is enough');
    assert.deepEqual(await difference(world), []);
  }
  // A version of the technology that has no digit is one.
  const [{ id: grafana }] = await world.mg.query(`SELECT id FROM technologies WHERE tenant_id = $1 AND name = 'Grafana'`, [world.tenantId]);
  for (const technologyId of [grafana, ubuntu.id]) await world.mg.query(`INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, 'Rolling')`, [world.tenantId, technologyId]);
  await read(world, list('10.4.2', 'rolling'));
  assert.ok((await softwareNamed(world, 'Grafana')).versions.every((item: object) => !('unreadable' in item)));
  await apply(world);
  assert.deepEqual([await linksOf(old), await linksOf(fresh)], [before, [{ name: 'Grafana', label: 'Rolling', number: null }, { name: 'Ubuntu', label: 'Rolling', number: null }]]);
}

/** `Ubuntu 22.04`, typed by hand, beside the `22.04 LTS` of the catalog: one system, whoever says which. */
async function testOneSystemTwoLabels(world: World) {
  const ubuntu = await technology(world, 'Ubuntu', 'Canonical', ['22.04', '22.04 LTS', '24.04 LTS']);
  await world.mg.query(`UPDATE technologies SET family = 'operating_system' WHERE id = $1`, [ubuntu.id]);
  const [typed, ours, other] = [await asset(world, 'paimpol-1'), await asset(world, 'paimpol-2'), await asset(world, 'paimpol-3')];
  for (const [assetId, version, source, ref, number] of [[typed, 1, 'manual', null, '22.04.5'], [ours, 1, 'agent', 'file', '22.04.4'], [other, 2, 'manual', null, null]] as const) {
    await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, is_operating_system, source, source_ref) VALUES ($1, $2, $3, $4, $5, true, $6, $7)`,
      [world.tenantId, assetId, ubuntu.id, ubuntu.versions[version], number, source, ref]);
  }
  const mark = async (assetId: string) => JSON.stringify(await world.mg.query(`SELECT ctid, * FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, assetId]));
  const before = await mark(typed);
  const machines = (number: string) => ['paimpol-1', 'paimpol-2', 'paimpol-3'].map((name) => host(name, [], {}, { name: 'Ubuntu 22.04.5 LTS', version: number }));
  await read(world, machines('22.04.5'));
  const servers = await Promise.all(['paimpol-1', 'paimpol-2'].map((name) => serverNamed(world, name)));
  assert.equal((await world.h.controller.preview({}, world.ctx)).operating_systems.written, 1, 'the number of the link the file wrote');
  assert.equal(servers.length, 2);
  await apply(world);
  assert.equal(await mark(typed), before);
  assert.deepEqual(await world.mg.query(`SELECT technology_version_id AS version, installed_version AS number FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, ours]), [{ version: ubuntu.versions[1], number: '22.04.5' }], 'its version stays');
  assert.deepEqual(await difference(world), [['operating_system_differs', 'paimpol-3', null]], 'another branch is a difference');
  const settled = await mark(ours);
  await read(world, machines('22.04'));
  assert.equal((await world.h.controller.preview({}, world.ctx)).operating_systems.written, 0);
  await apply(world);
  assert.equal(await mark(ours), settled);
}

/** Never the wrong product unasked: same name with another publisher, or an application of the name. */
async function testAskedInDoubt(world: World) {
  await asset(world, 'quimper-app');
  const editor = await technology(world, 'Orion Editor', 'Contoso');
  const monitor = await inHouse(world, 'Orion Monitor');
  await published(world.mg, 'Orion', 'Orion Suite', 2);
  await read(world, [host('quimper-app', [software('Northwind', 'Orion Editor', '3.1'), software('Orion', 'Orion Monitor', '9.4'), software('Orion', 'Orion Suite', '7.0'), software(null, 'Orion Suite', '6.0')])]);
  const same = await softwareNamed(world, 'Orion Editor');
  assert.deepEqual([same.state, same.reason, same.candidates], ['to_decide', 'publisher_differs', [{
    kind: 'technology', as: 'technology', id: editor.id, reference: same.candidates[0].reference, name: 'Orion Editor', editor: 'Contoso',
    choice: `technology:${editor.id}`, same_publisher: false, exact_name: true, known_cves: null, known_exploited: null,
  }]]);
  const app = await softwareNamed(world, 'Orion Monitor');
  assert.deepEqual([app.state, app.reason, app.candidates.at(-1).id], ['to_decide', 'also_application', monitor]);
  const both = (await world.h.controller.software({ state: 'to_decide', q: 'Orion Suite' }, world.ctx)).items;
  assert.deepEqual(both.map((item) => item.reason), ['publisher_missing'], JSON.stringify(both));
  assert.equal((await names(world, 'ready')).join(), 'Orion Suite');

  // The published product whose name another publisher's technology has: a second technology, told apart.
  await published(world.mg, 'Northwind', 'Orion Editor');
  await decide(world, 'Orion Editor', { action: 'link', target: { kind: 'cve_name', vendor: 'Northwind', product: 'Orion Editor' } });
  await apply(world);
  const made = await world.mg.query(`SELECT name FROM technologies WHERE tenant_id = $1 AND name ILIKE '%Orion Editor' ORDER BY name`, [world.tenantId]);
  assert.deepEqual(made.map((row: { name: string }) => row.name), ['Northwind Orion Editor', 'Orion Editor']);
}

/** Without the CVE.org list, the on-premise default: the rules and the catalog still answer, a name only the list knew is asked, and no count is made up. */
async function testWithoutCveList(world: World) {
  const { mg } = world;
  await asset(world, 'lorient-app');
  await browsers(world);
  await withoutCveList(async () => {
    await read(world, [host('lorient-app', [software('Mozilla', 'Mozilla Thunderbird', '140.2.0'), software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')])]);
    assert.deepEqual([await names(world, 'ready'), await names(world, 'to_decide')], [['apache2'], ['Mozilla Thunderbird']]);
    const asked = await softwareNamed(world, 'Mozilla Thunderbird');
    assert.deepEqual([asked.reason, asked.candidates, asked.known_cves, asked.known_exploited], ['unknown', [], null, null]);
    const apache = await softwareNamed(world, 'apache2');
    assert.deepEqual([apache.known_cves, apache.known_exploited, apache.to_confirm], [null, null, true]);
    assert.equal((await apply(world)).links.created, 1);
  });
  assert.equal((await mg.query(`SELECT count(*)::int AS n FROM technologies WHERE tenant_id = $1 AND name LIKE '%Thunderbird'`, [world.tenantId]))[0].n, 0);
}

/** Decisions: one or many, taken back, kept from one reading to the next, and the reasons nothing was done. */
async function testDecisions(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'rennes-app');
  const list = [software('Contoso', 'Alpha Tool', '1.0'), software('Contoso', 'Beta Tool', '2.0'), software('Contoso', 'Gamma Tool', '3.0')];
  await read(world, [host('rennes-app', list)]);
  const ids = (await controller.software({ state: 'to_decide' }, world.ctx)).items.map((item) => item.id);
  assert.equal(ids.length, 3);
  const missing = '00000000-0000-4000-8000-000000000000';
  const accepted = await controller.decideSoftware({ ids: [...ids, missing], decision: { action: 'accept' } }, world.ctx);
  assert.deepEqual([accepted.updated, accepted.skipped.map(({ reason }) => reason).sort()], [0, ['no_candidate', 'no_candidate', 'no_candidate', 'not_found']]);
  assert.equal((await controller.decideSoftware({ ids, decision: { action: 'set_aside' } }, world.ctx)).updated, 3);
  await read(world, [host('rennes-app', list)]);
  assert.equal((await names(world, 'set_aside')).length, 3, 'a decision is kept');
  assert.equal((await controller.undoSoftware({ ids: ids.slice(0, 1) }, world.ctx)).items[0].state, 'to_decide');
  assert.deepEqual((await controller.undoSoftware({ ids: ids.slice(0, 1) }, world.ctx)).skipped, [{ id: ids[0], reason: 'not_decided' }]);
  await refused(world, () => controller.decideSoftware({ ids: [], decision: { action: 'accept' } }, world.ctx), 400);
  await refused(world, () => controller.decideSoftware({ ids, decision: { action: 'link', target: { kind: 'technology', id: missing } } }, world.ctx), 404);

  // Applied, then something else: the first link stays, signalled, and the new one is written.
  await decide(world, 'Alpha Tool', { action: 'link', target: { kind: 'new', name: 'Alpha', editor: 'Contoso' } });
  await apply(world);
  await decide(world, 'Alpha Tool', { action: 'link', target: { kind: 'new', name: 'Alpha Pro', editor: 'Contoso' } });
  assert.equal((await softwareNamed(world, 'Alpha Tool')).state, 'ready');
  await apply(world);
  assert.deepEqual((await linksOf(world, srv)).map((row) => row.technology), ['Alpha', 'Alpha Pro']);
  assert.deepEqual(await difference(world), [['link_left', 'rennes-app', 'Alpha']]);

  // The technology deleted: a question again, before any reading.
  await world.mg.query(`DELETE FROM asset_technologies WHERE tenant_id = $1`, [world.tenantId]);
  await world.mg.query(`DELETE FROM technologies WHERE tenant_id = $1 AND name = 'Alpha Pro'`, [world.tenantId]);
  assert.deepEqual([(await softwareNamed(world, 'Alpha Tool')).state, (await softwareNamed(world, 'Alpha Tool')).reason], ['to_decide', 'target_deleted']);
}

/** A technology created from a published name also follows the product named as its own publisher, when the inventory says that vendor publishes it. */
async function testOwnName(world: World) {
  for (const [vendor, product, count] of [
    ['7-Zip', '7-Zip', 5], ['ipavlov', '7-Zip', 1], ['mcmilk', '7-Zip', 2], ['Mattermost', 'Mattermost', 4], ['jenkins', 'mattermost', 1], ['Notepad++', 'Notepad++', 2], ['cxasm', 'notepad--', 1],
    ['express', 'express', 1], ['Ubiquiti Inc', 'Express', 2], ['RocketChat', 'Rocket.Chat', 1], ['Rocket.Chat', 'Rocket.Chat', 2], ['agent', 'agent', 3], ['Contoso', 'Agent', 1],
  ] as const) await published(world.mg, vendor, product, count);
  await asset(world, 'caen-desk');
  await read(world, [host('caen-desk', [software('Igor Pavlov', '7-Zip 24.08 (x64)', '24.08')], { kind: 'Desktop' })]);
  await decide(world, '7-Zip', { action: 'link', target: { kind: 'cve_name', vendor: 'ipavlov', product: '7-Zip' } });
  await apply(world);
  const [{ cve_names: written }] = await world.mg.query(`SELECT cve_names FROM technologies WHERE tenant_id = $1 AND name = '7-Zip'`, [world.tenantId]);
  assert.deepEqual(written.map(({ vendor }: { vendor: string }) => vendor), ['7-Zip', 'ipavlov'], 'its own name, never the fork');

  const service = world.h.get<InventoryNamesService>('inventory/inventory-names.service', 'InventoryNamesService');
  const vendors = async (vendor: string, product: string, ...publishers: string[]) => (await service.spellings(world.mg, { vendor, product }, publishers)).map((name) => name.vendor);
  assert.deepEqual(await vendors('RocketChat', 'Rocket.Chat', 'Rocket.Chat Support'), ['RocketChat', 'Rocket.Chat']);
  assert.deepEqual(await vendors('7-Zip', '7-Zip', 'Igor Pavlov'), ['7-Zip', 'ipavlov'], 'and from it, the publisher the source gives');
  assert.deepEqual(await vendors('ipavlov', '7-Zip'), ['ipavlov'], 'no publisher given');
  // One company under two names, its newest CVE under the newest one: following a single name would miss them.
  for (const [vendor, product, count] of [['ManageEngine', 'ADAudit Plus', 4], ['Zohocorp', 'ManageEngine ADAudit Plus', 2], ['Zohocorp', 'ADAudit Plus', 1], ['Zohocorp', 'ManageEngine ADManager Plus', 1], ['Contoso', 'ADAudit Plus', 1]] as const) await published(world.mg, vendor, product, count);
  for (const [vendor, product] of [['ManageEngine', 'ADAudit Plus'], ['Zohocorp', 'ManageEngine ADAudit Plus'], ['Zohocorp', 'ADAudit Plus']]) {
    const names = await service.spellings(world.mg, { vendor, product });
    assert.deepEqual(names.map((name) => `${name.vendor} / ${name.product}`).sort(), ['ManageEngine / ADAudit Plus', 'Zohocorp / ADAudit Plus', 'Zohocorp / ManageEngine ADAudit Plus'], `${vendor} ${product}`);
  }
  assert.deepEqual(await vendors('mcmilk', '7-Zip', 'Igor Pavlov'), ['mcmilk']);
  assert.deepEqual(await vendors('jenkins', 'mattermost', 'Mattermost, Inc.'), ['jenkins']);
  assert.deepEqual(await vendors('Ubiquiti Inc', 'Express', 'Adobe Inc.'), ['Ubiquiti Inc']);
  assert.deepEqual(await vendors('cxasm', 'notepad--', 'Don HO'), ['cxasm']);
  assert.deepEqual(await vendors('cxasm', 'notepad--', 'cxasm'), ['cxasm'], 'the signs of a name count');
  assert.deepEqual(await vendors('Contoso', 'Agent', 'Contoso'), ['Contoso'], 'a generic name says no product');
}

/** Which record a machine is, and what a person may answer. */
async function testServers(world: World) {
  const { controller } = world.h;
  const serial = await asset(world, 'old-name', { serial: 'CZ1234ABCD' });
  await asset(world, 'dinan-app', { fqdn: 'dinan-app.example.test' });
  const cluster = await asset(world, 'dinan-cluster', { cluster: true });
  await read(world, [
    host('new-name', [], { serial: 'cz1234abcd' }), host('dinan-app.other.test', [], { fqdn: 'dinan-app.other.test' }), host('dinan-laptop', [], { kind: 'Notebook' }), host('dinan-vm', [], { kind: 'QEMU', serial: 'Not Specified' }),
  ]);
  const by = async (name: string) => { const row = await serverNamed(world, name); return [row.state, row.reason]; };
  assert.deepEqual(await by('new-name'), ['ready', 'serial']);
  assert.equal((await by('dinan-app.other.test'))[0], 'to_decide');
  assert.deepEqual(await by('dinan-laptop'), ['set_aside', 'workstation']);
  assert.deepEqual(await by('dinan-vm'), ['ready', 'unknown_server']);
  const vm = (await serverNamed(world, 'dinan-vm')).id;
  await refused(world, () => controller.decideServers({ ids: [vm], decision: { action: 'link', asset_id: cluster } }, world.ctx), 409, 'asset_is_cluster');
  await refused(world, () => controller.decideServers({ ids: [vm], decision: { action: 'create', asset: { kind: 'vm', environment: 'nowhere', location_id: world.locationId } } }, world.ctx), 400);
  // A laptop somebody wants all the same, and the same decision for several machines.
  const several = await controller.decideServers({ ids: [vm, (await serverNamed(world, 'dinan-laptop')).id], decision: createHere(world) }, world.ctx);
  assert.equal(several.updated, 2);
  await apply(world);
  await refused(world, () => controller.decideServers({ ids: [vm], decision: { action: 'link', asset_id: serial } }, world.ctx), 409, 'record_taken');
  assert.equal((await controller.summary(world.ctx)).servers.applied, 3);
  // Taken back: the record stays, the machine is a question again.
  const undone = await controller.undoServers({ ids: [vm] }, world.ctx);
  assert.deepEqual([undone.updated, undone.skipped], [0, [{ id: vm, reason: 'unchanged' }]], 'the rules find the record it has');
  assert.equal((await controller.decideServers({ ids: [vm], decision: { action: 'set_aside' } }, world.ctx)).items[0].state, 'set_aside');
  assert.deepEqual([(await controller.undoServers({ ids: [vm] }, world.ctx)).items[0].state, await by('dinan-vm')], ['ready', ['ready', 'fqdn']]);
}

/** Two machines that would be one record: both are asked, whichever comes first, and nothing moves on the next pass. */
async function testOneRecordTwice(world: World) {
  const srv = await asset(world, 'redon-app');
  const one = (id_: string, more = {}) => host('redon-app', [], { external_id: id_, ...more });
  const states = async () => (await world.mg.query(`SELECT external_id AS id, state, proposal->>'reason' AS reason, proposal->>'action' AS action FROM asset_external_links WHERE tenant_id = $1 ORDER BY 1`, [world.tenantId]))
    .map((row: any) => [row.id, row.state, row.reason, row.action]);
  await read(world, [one('1')]);
  assert.deepEqual(await states(), [['1', 'ambiguous', 'name', 'link']]);
  // Read later, in another batch: the first one is not sure any more.
  await read(world, [one('2')], false);
  assert.deepEqual(await states(), [['1', 'ambiguous', 'record_taken', null], ['2', 'ambiguous', 'record_taken', null]]);
  const settled = await rowsOf(world);
  await read(world, [one('2'), one('1')]);
  await read(world, [one('1')], false);
  assert.deepEqual(await rowsOf(world), settled);
  // A person says which one: the other waits for its own record.
  const id1 = (await world.mg.query(`SELECT id FROM asset_external_links WHERE tenant_id = $1 AND external_id = '1'`, [world.tenantId]))[0].id;
  await world.h.controller.decideServers({ ids: [id1], decision: { action: 'link', asset_id: srv } }, world.ctx);
  await read(world, [one('1'), one('2')]);
  assert.deepEqual(await states(), [['1', 'ambiguous', 'person', 'link'], ['2', 'ambiguous', 'record_taken', null]]);
  await world.h.controller.undoServers({ ids: [id1] }, world.ctx);
  assert.deepEqual((await states())[0], ['1', 'ambiguous', 'record_taken', null]);
}

/** Two inventories read one server otherwise: the one that wrote speaks, the other is a difference, and nothing moves in turn. */
async function testTwoInventories(world: World) {
  const srv = await asset(world, 'pontivy-app');
  const list = (version: string) => [host('pontivy-app', [software('Ubuntu', 'apache2', version)], {}, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' })];
  await read(world, list('2.4.58-1ubuntu8.21'));
  await world.h.reading.read('glpi', [host('pontivy-app', [software('Ubuntu', 'apache2', '2.4.52-1ubuntu4.9')], {}, { name: 'Ubuntu 22.04.5 LTS', version: '22.04.5' })], { manager: world.mg, tenantId: world.tenantId, userId: world.userId }, { complete: true });
  await apply(world);
  const settled = await rowsOf(world);
  assert.equal((await linksOf(world, srv)).length, 2);
  assert.equal(new Set((await linksOf(world, srv)).map(({ source }) => source)).size, 1, 'one inventory speaks for the record');
  assert.equal((await apply(world)).id, null);
  assert.deepEqual(await rowsOf(world), settled);
  assert.deepEqual((await difference(world)).map(([kind]) => kind).sort(), ['operating_system_differs', 'version_differs']);
}

/** A server two sources know, that nobody had recorded: one record, whatever the order, together or one after the other. */
async function testOneRecordForTwoSources(world: World) {
  const { controller, reading } = world.h;
  const opts = { manager: world.mg, tenantId: world.tenantId, userId: world.userId };
  const glpi = (hosts: Parameters<typeof reading.read>[1]) => reading.read('glpi', hosts, opts, { complete: false });
  const idOf = async (source: string, externalId: string) => (await world.mg.query(`SELECT id FROM asset_external_links WHERE tenant_id = $1 AND source = $2 AND external_id = $3`, [world.tenantId, source, externalId.toLowerCase()]))[0].id as string;
  const records = async () => (await world.mg.query(`SELECT count(*)::int AS n FROM assets WHERE tenant_id = $1`, [world.tenantId]))[0].n as number;
  /** The record both machines have. */
  const shared = async (ids: string[]) => {
    const found: string[] = (await world.mg.query(`SELECT DISTINCT asset_id FROM asset_external_links WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND state = 'linked'`, [world.tenantId, ids])).map((row: any) => row.asset_id);
    assert.equal(found.length, 1, 'one record for the two');
    return found[0];
  };
  const create = async (...ids: string[]) => assert.equal((await controller.decideServers({ ids, decision: createHere(world) }, world.ctx)).updated, ids.length);
  const both = async (name: string, more: Record<string, string>, other: string = name, otherMore = more) => {
    await read(world, [host(name, [software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')], more, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' })], false);
    await glpi([host(other, [software('Ubuntu', 'apache2', '2.2.1-1ubuntu1'), software('Ubuntu', 'openssl', '3.0.13-0ubuntu3.18')], otherMore, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' })]);
    return [await idOf('file', name), await idOf('glpi', other)];
  };

  // Together, by serial number, full name or name: what is announced is what is done.
  await inHouse(world, 'Billing');
  const cases: Array<[string, Record<string, string>, string, Record<string, string>]> = [
    ['vannes-db', { serial: 'SN-77A1' }, 'other-name', { serial: 'sn-77a1' }],
    ['arradon', { fqdn: 'arradon.example.test' }, 'Arradon.example.test', { fqdn: 'arradon.example.test' }],
    ['elven', {}, 'ELVEN', {}],
  ];
  for (const [name, more, other, otherMore] of cases) {
    const ids = await both(name, more, other, otherMore);
    await create(...ids);
    const preview = await controller.preview({ server_ids: ids }, world.ctx);
    const before = await records();
    assert.deepEqual([preview.servers.created, preview.servers.linked, preview.servers.asked], [1, 1, 0], name);
    const joined = preview.servers.items.find(({ action }: any) => action === 'link')!;
    assert.deepEqual([joined.asset, ids.includes(joined.same_as!.id)], [null, true]);
    const report = await controller.apply({ server_ids: ids, digest: preview.digest }, world.ctx);
    assert.ok(report.id);
    assert.equal(await records(), before + 1, name);
    const links = await linksOf(world, await shared(ids));
    assert.equal(links.length, preview.links.created + preview.operating_systems.written, 'the links announced');
    assert.equal(links.filter(({ technology: of }) => /Apache/.test(of)).length, 1, 'one source speaks for a software');
    assert.equal(links.filter(({ os }) => os).length, 1);
    assert.equal((await controller.apply({}, world.ctx)).id, null, 'nothing is left to write');
  }

  // One after the other, in both orders; and beside a record that came since the decision, by hand or from another tool.
  for (const [name, first] of [['theix', 0], ['sarzeau', 1]] as const) {
    const ids = await both(name, { serial: `SN-${name}-7` }, `${name}-2`);
    await create(...ids);
    await controller.apply({ server_ids: [ids[first]] }, world.ctx);
    const preview = await controller.preview({ server_ids: [ids[1 - first]] }, world.ctx);
    assert.deepEqual([preview.servers.created, preview.servers.linked, preview.servers.items[0].asset?.name], [0, 1, first === 0 ? name : `${name}-2`]);
    const before = await records();
    await controller.apply({ server_ids: [ids[1 - first]], digest: preview.digest }, world.ctx);
    assert.equal(await records(), before);
    await shared(ids);
  }
  const [late] = await both('baden', { serial: 'SN-BADEN-7' });
  await create(late);
  const byHand = await asset(world, 'baden-1', { serial: 'SN-BADEN-7' });
  await controller.apply({ server_ids: [late] }, world.ctx);
  assert.equal(await shared([late]), byHand);
  const seen = await controller.serverDetail(late, {}, world.ctx);
  const { items: installed, total } = seen.installed;
  assert.deepEqual([total, installed.length > 0, installed.every(({ name, state }) => !!name && !!state)], [installed.length, true, true], 'what was read on it');
  const { installed: next } = await controller.serverDetail(late, { limit: 1, page: 2 }, world.ctx);
  assert.deepEqual([next.items.map(({ id }) => id), next.page, next.limit], [installed.slice(1, 2).map(({ id }) => id), 2, 1]);
  assert.deepEqual([seen.state, seen.reason, seen.decided_by], ['applied', 'serial', 'rule'], 'the rules gave it the record, not the person');

  // An application both sources see there is assigned once.
  const app = await inHouse(world, 'Payroll');
  const twice = [host('muzillac', [software('Contoso', 'Payroll', '4.1')], {})];
  await read(world, twice, false);
  await glpi(twice);
  await controller.decideSoftware({ ids: [(await softwareNamed(world, 'Payroll')).id], decision: { action: 'link', target: { kind: 'application', id: app } } }, world.ctx);
  const muzillac = [await idOf('file', 'muzillac'), await idOf('glpi', 'muzillac')];
  await create(...muzillac);
  const assigned = await controller.preview({ server_ids: muzillac }, world.ctx);
  assert.equal(assigned.applications.assigned, 1);
  await controller.apply({ server_ids: muzillac, digest: assigned.digest }, world.ctx);
  assert.equal((await world.mg.query(`SELECT count(*)::int AS n FROM app_asset_assignments WHERE tenant_id = $1`, [world.tenantId]))[0].n, 1);

  // In doubt nothing is created: the machine is a question again, for a person, with the record it may be.
  const asked = async (which: string) => { const row = await controller.serverDetail(which, {}, world.ctx); return [row.state, row.reason, row.for_person, row.candidates.length]; };
  const [long, short] = await both('surzur.example.test', { fqdn: 'surzur.example.test' }, 'surzur', {});
  await create(long, short);
  const doubt = await controller.preview({ server_ids: [long, short] }, world.ctx);
  assert.deepEqual([doubt.servers.created, doubt.servers.linked, doubt.servers.asked], [1, 0, 1]);
  const waiting = doubt.waiting;
  let before = await records();
  await controller.apply({ server_ids: [long, short], digest: doubt.digest }, world.ctx);
  assert.equal(await records(), before += 1);
  const back = (await controller.serverDetail(long, {}, world.ctx)).state === 'applied' ? short : long;
  assert.deepEqual(await asked(back), ['to_decide', 'short_name', true, 1]);
  assert.deepEqual((await controller.preview({}, world.ctx)).waiting, waiting, 'said before as after');
  // A person who has seen that record and still wants another one gets it.
  await create(back);
  await controller.apply({ server_ids: [back] }, world.ctx);
  assert.equal(await records(), before += 1);

  // Two machines of one source for a record that came since: neither is sure.
  await read(world, [host('damgan-a', [], { serial: 'SN-DAMGAN-7' }), host('damgan-b', [], { serial: 'SN-DAMGAN-7' })], false);
  const twins = [await idOf('file', 'damgan-a'), await idOf('file', 'damgan-b')];
  await create(...twins);
  await asset(world, 'damgan', { serial: 'SN-DAMGAN-7' });
  await controller.apply({ server_ids: twins }, world.ctx);
  for (const twin of twins) assert.deepEqual(await asked(twin), ['to_decide', 'record_taken', true, 1]);
  assert.equal(await records(), before + 1, 'the one written by hand');
}

/** An application: assigned to its only deployment, never named to a person who does not read it, never written by one who may not. */
async function testApplications(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'auray-app');
  await asset(world, 'auray-test', { environment: 'test' });
  const erp = await inHouse(world, 'Orion ERP', ['prod']);
  const list = [software('Orion', 'Orion ERP', '12.4')];
  await read(world, [host('auray-app', list), host('auray-test', list)]);
  const row = await softwareNamed(world, 'Orion ERP');

  const outsider = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' });
  const hidden = (await controller.software({ state: 'to_decide' }, outsider)).items[0];
  assert.deepEqual([hidden.reason, hidden.candidates, hidden.candidates_withheld], ['also_application', [], 1]);
  await refused(world, () => controller.decideSoftware({ ids: [row.id], decision: { action: 'link', target: { kind: 'application', id: erp } } }, outsider), 404);
  assert.equal((await controller.decideSoftware({ ids: [row.id], decision: { action: 'accept' } }, outsider)).skipped[0].reason, 'withheld');
  const reader = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin', applications: 'reader' });
  await refused(world, () => controller.decideSoftware({ ids: [row.id], decision: { action: 'link', target: { kind: 'application', id: erp } } }, reader), 403);

  await controller.decideSoftware({ ids: [row.id], decision: { action: 'link', target: { kind: 'application', id: erp } } }, world.ctx);
  assert.equal(JSON.stringify([await controller.softwareDetail(row.id, {}, outsider), await controller.preview({}, outsider)]).includes(erp), false, 'an application the person does not read is not even an identifier');
  // The history says what was decided, by name: the application only to who reads it.
  const decided = async (ctx: typeof outsider) => (await controller.softwareDetail(row.id, {}, ctx)).history[0].after as any;
  assert.deepEqual([(await decided(world.ctx)).target.name, (await decided(outsider)).target], ['Orion ERP', { kind: 'application', withheld: true }]);
  const mute = await controller.apply({}, outsider);
  assert.deepEqual([mute.applications.assigned, mute.applications.withheld], [0, 2], 'said, for somebody who may to apply them');
  const report = await apply(world);
  assert.equal(report.applications.assigned, 1);
  const assigned = await world.mg.query(`SELECT aa.asset_id, aa.role FROM app_asset_assignments aa WHERE aa.tenant_id = $1`, [world.tenantId]);
  assert.deepEqual(assigned, [{ asset_id: srv, role: 'app' }]);
  // No deployment for the test server: a person's to say. `applications.version` is not this server's.
  const left = (await controller.differences({}, world.ctx)).items;
  assert.deepEqual(left.map((item) => [item.kind, item.server.name, (item.application as any).name]), [['no_deployment', 'auray-test', 'Orion ERP']]);
  assert.equal((await world.h.controller.summary(world.ctx)).waiting_for_server, 0, 'a deployment is wanted there, no decision on a server');
  assert.equal(JSON.stringify(await controller.differences({}, outsider)).includes('Orion ERP'), false);
  assert.equal(JSON.stringify(await controller.report(report.id!, outsider)).includes('Orion ERP'), false);
  // A new version of the application on the server writes nothing.
  const settled = (await rowsOf(world)).app_asset_assignments;
  await read(world, [host('auray-app', [software('Orion', 'Orion ERP', '12.5')]), host('auray-test', list)]);
  assert.equal((await apply(world)).id, null);
  assert.equal((await rowsOf(world)).app_asset_assignments, settled);
}

/** The assistant and MCP: the lists of the screen, for the same people, and what they may not read said. */
async function testAssistant(world: World) {
  await asset(world, 'auray-app');
  const erp = await inHouse(world, 'Orion ERP', ['prod']);
  await read(world, [host('auray-app', [software('Orion', 'Orion ERP', '12.4'), software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')])]);
  const person = async (permissions: Record<string, string>) => {
    const tag = Math.random().toString(36).slice(2, 10);
    const role = await id(world.mg, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2)`, [world.tenantId, tag]);
    for (const [resource, level] of Object.entries(permissions)) await world.mg.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [world.tenantId, role, resource, level]);
    const userId = await id(world.mg, `INSERT INTO users (tenant_id, email, role_id, status) VALUES ($1, $2, $3, 'enabled')`, [world.tenantId, `${tag}@example.test`, role]);
    return { tenantId: world.tenantId, userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: world.mg };
  };
  const ask = (who: Awaited<ReturnType<typeof person>>, input: Record<string, unknown>): Promise<any> => world.h.tools.execute(who, 'get_software_inventory', input);
  const offered = async (who: Awaited<ReturnType<typeof person>>) => (await world.h.tools.listAvailableTools(who)).some(({ name }) => name === 'get_software_inventory');

  const admin = await person({ infrastructure: 'admin', applications: 'reader' });
  const outsider = await person({ infrastructure: 'admin' });
  const member = await person({ infrastructure: 'member', applications: 'admin' });
  assert.deepEqual([await offered(admin), await offered(outsider), await offered(member)], [true, true, false]);
  await refused(world, () => ask(member, { section: 'summary' }), 400);

  assert.deepEqual((await ask(admin, { section: 'summary' })).software, { to_decide: 1, ready: 1, applied: 0, set_aside: 0 });
  const [asked] = (await ask(admin, { section: 'software' })).items;
  assert.deepEqual([asked.name, asked.candidates.map((candidate: any) => candidate.id)], ['Orion ERP', [erp]]);
  const [hidden] = (await ask(outsider, { section: 'software' })).items;
  assert.deepEqual([hidden.candidates, hidden.candidates_withheld], [[], 1], 'a hidden application is counted, never none');
  assert.deepEqual((await ask(admin, { section: 'software', id: asked.id })).installations.items.map((item: any) => item.server.name), ['auray-app']);
  assert.deepEqual((await ask(admin, { section: 'servers', state: 'ready' })).items.map((item: any) => item.name), ['auray-app']);
  const before = await rowsOf(world);
  assert.equal((await ask(admin, { section: 'preview' })).links.created, 1);
  assert.deepEqual(await rowsOf(world), before);
  assert.deepEqual([(await ask(admin, { section: 'differences' })).total, (await ask(admin, { section: 'reports' })).items[0].kind], [0, 'read']);
}

/** Limited to some rows, and what changed since the person read the preview. */
async function testScopeAndDigest(world: World) {
  const { controller } = world.h;
  await asset(world, 'vitre-app');
  await browsers(world);
  await asset(world, 'vitre-db');
  await read(world, [host('vitre-app', [software('Mozilla', 'Mozilla Thunderbird', '140.2.0')]), host('vitre-db', [software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1')])]);
  const preview = await controller.preview({}, world.ctx);
  const one = await apply(world, { software_ids: [(await softwareNamed(world, 'mariadb-server')).id] });
  assert.deepEqual([one.servers.items.map(({ name }) => name), one.links.created], [['vitre-db'], 1]);
  const said = await refused(world, () => apply(world, { digest: preview.digest }), 409, 'inventory_changed');
  assert.equal(said.preview.links.created, 1);
  assert.equal((await apply(world, { server_ids: [(await serverNamed(world, 'vitre-app')).id] })).links.created, 1);
  await refused(world, async () => controller.apply({ server_ids: ['x'] }, world.ctx), 400);
}

/** Another workspace sees none of it, even with the identifiers. */
async function testIsolation(world: World) {
  const { controller } = world.h;
  await asset(world, 'pontivy-app');
  await read(world, [host('pontivy-app', [software('Contoso', 'Alpha Tool', '1.0')])]);
  const seen = await softwareNamed(world, 'Alpha Tool');
  const server = await serverNamed(world, 'pontivy-app');
  const mine = await rowsOf(world);
  const other = await seed(world.h, world.runner);
  assert.equal((await controller.software({ state: 'to_decide' }, other.ctx)).total, 0);
  assert.equal((await controller.servers({ state: 'ready' }, other.ctx)).total, 0);
  assert.deepEqual((await controller.decideSoftware({ ids: [seen.id], decision: { action: 'set_aside' } }, other.ctx)).skipped, [{ id: seen.id, reason: 'not_found' }]);
  assert.deepEqual((await controller.undoServers({ ids: [server.id] }, other.ctx)).skipped, [{ id: server.id, reason: 'not_found' }]);
  await refused(other, () => controller.softwareDetail(seen.id, {}, other.ctx), 404);
  assert.equal((await controller.apply({}, other.ctx)).id, null);
  await world.runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [world.tenantId]);
  assert.deepEqual(await rowsOf(world), mine);
}

/** A committed tenant, for what needs two transactions. It writes nothing outside of it: no name of CVE.org. */
async function committed(h: Harness, work: (world: World) => Promise<void>): Promise<{ tenantId: string; userId: string }> {
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const world = await seed(h, runner);
    await work(world);
    await runner.commitTransaction();
    return world;
  } catch (error) {
    await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.release();
  }
}
async function inTenant<T>(h: Harness, { tenantId, userId }: { tenantId: string; userId: string }, run: (ctx: ReturnType<typeof contextOf>) => Promise<T>): Promise<T> {
  return h.dataSource.transaction(async (mg) => {
    await mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    return run(contextOf(mg, tenantId, userId));
  });
}

/** Two people apply at once: the second one waits, and finds nothing left. */
async function testTwoAtOnce(h: Harness) {
  const who = await committed(h, async (world) => {
    await asset(world, 'lanester-1');
    await read(world, [host('lanester-1', [software('Ubuntu', 'mariadb-server', '1:10.11.14-0ubuntu0.24.04.1'), software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')]), host('lanester-2', [software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')], { kind: 'QEMU' })]);
    await decideServer(world, 'lanester-2', createHere(world));
  });
  const reports = await Promise.all([1, 2].map(() => inTenant(h, who, (ctx) => h.controller.apply({}, ctx))));
  assert.deepEqual(reports.map(({ id: report }) => !!report).sort(), [false, true]);
  const [counts] = await inTenant(h, who, (ctx) => ctx.manager!.query(
    `SELECT (SELECT count(*)::int FROM assets WHERE tenant_id = $1) AS assets, (SELECT count(*)::int FROM asset_technologies WHERE tenant_id = $1) AS links, (SELECT count(*)::int FROM technologies WHERE tenant_id = $1) AS technologies`, [who.tenantId]));
  assert.deepEqual(counts, { assets: 2, links: 3, technologies: 2 });
}

/** A failure at the last server, which no record refused, leaves nothing of the ones before it. */
async function testNothingByHalves(h: Harness) {
  const who = await committed(h, async (world) => {
    await asset(world, 'guer-1');
    await read(world, [host('guer-1', [software('Ubuntu', 'mariadb-server', '1:10.11.14-0ubuntu0.24.04.1')]), host('guer-2', [software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')], { kind: 'QEMU' })]);
    await decideServer(world, 'guer-2', createHere(world));
  });
  const marks = () => inTenant(h, who, (ctx) => rowsOf({ mg: ctx.manager!, tenantId: who.tenantId } as World));
  const before = await marks();
  const assets = h.get('assets/services', 'AssetsService');
  assets.create = async () => { throw new Error('The connection was lost.'); };
  try {
    await assert.rejects(inTenant(h, who, (ctx) => h.controller.apply({}, ctx)), /connection was lost/);
  } finally {
    delete assets.create;
  }
  assert.deepEqual(await marks(), before);
}

/** A machine that has its record, and whose operating system alone changed, is counted and listed: Apply has it to write. */
async function testSystemAlone(world: World) {
  const machine = (os: Record<string, string>, source: 'file' | 'glpi' = 'file') => read(world, [host('srv-os', [software('F5 Networks', 'nginx', '1.24.0')], {}, os)], true, source);
  const toUpdate = async () => {
    const { servers_to_update } = await world.h.controller.summary(world.ctx);
    const page = await world.h.controller.servers({ updates: 'true' }, world.ctx);
    assert.equal(page.total, servers_to_update, 'the count is the length of the list');
    return page.items.map((item: any) => [item.name, item.state, item.updates.operating_system]);
  };
  for (const source of ['file', 'glpi'] as const) {
    const assetId = await asset(world, 'srv-os');
    await machine({ name: 'Microsoft Windows Server 2022 Standard', build: '20348.4405' }, source);
    assert.deepEqual(await toUpdate(), [], 'a machine that takes its record is counted as such, once');
    await apply(world);
    await machine({ name: 'Microsoft Windows Server 2022 Standard', build: '20348.4405' }, source);
    assert.deepEqual(await toUpdate(), []);

    await machine({ name: 'Microsoft Windows Server 2022 Standard', build: '20348.5000' }, source);
    assert.deepEqual(await toUpdate(), [['srv-os', 'applied', { from: 'Windows Server 2022 (10.0.20348.4405)', to: 'Windows Server 2022 (10.0.20348.5000)' }]]);
    assert.equal((await world.h.controller.servers({ updates: 'true', q: 'another' }, world.ctx)).total, 0);
    assert.equal((await apply(world)).operating_systems.written, 1);
    assert.equal((await linksOf(world, assetId)).find(({ os }) => os)!.number, '10.0.20348.5000');

    await machine({ name: 'Debian GNU/Linux 13 (trixie)' }, source);
    assert.deepEqual((await toUpdate()).map(([, , system]) => (system as { from: string }).from), ['Windows Server 2022 (10.0.20348.5000)']);
    await apply(world);
    assert.deepEqual(await toUpdate(), []);
    await world.mg.query('DELETE FROM asset_external_links WHERE tenant_id = $1', [world.tenantId]);
    await world.mg.query('DELETE FROM assets WHERE tenant_id = $1', [world.tenantId]);
  }
}

/** A software already applied, taken back, set aside or made something else: its links stay, and are not said to be read no more. */
async function testDecisionAfterApply(world: World) {
  const { controller } = world.h;
  const servers = ['plouay-1', 'plouay-2'];
  for (const name of servers) await asset(world, name);
  const list = (more: Array<[string, string]> = [['Alpha Tool', '1.0.3'], ['Beta Tool', '2.0.1']]) => servers.map((name) => host(name, more.map(([tool, version]) => software('Contoso', tool, version))));
  const target = { action: 'link', target: { kind: 'new', name: 'Alpha', editor: 'Contoso' } };
  await read(world, list());
  await decide(world, 'Alpha Tool', target);
  await decide(world, 'Beta Tool', target);
  await apply(world);
  const links = () => world.mg.query(`SELECT ctid, * FROM asset_technologies WHERE tenant_id = $1 ORDER BY id`, [world.tenantId]);
  const written = await links();
  assert.equal(written.length, 4);
  const said = async () => (await controller.differences({}, world.ctx)).items.map((row: any) => [row.kind, row.server.name, row.recorded.installed_version, !!row.since]);
  const kept = servers.map((name) => ['link_left', name, '1.0.3', false]);
  const { id: alpha } = await softwareNamed(world, 'Alpha Tool');

  // Taken back: a question again. Another software of the same technology stays on the server, with another version.
  assert.equal((await controller.undoSoftware({ ids: [alpha] }, world.ctx) as any).left_links, 2);
  assert.deepEqual(await said(), kept);
  assert.equal((await controller.preview({}, world.ctx)).differences, 2);
  await read(world, list());
  assert.deepEqual([await said(), await links()], [kept, written], 'another reading of the same says the same, and no link moved');
  // Decided the same again: the next Apply follows them, there is nothing to look at.
  await decide(world, 'Alpha Tool', target);
  assert.deepEqual(await said(), []);
  await apply(world);
  assert.deepEqual([await said(), (await links()).map(({ id: link }: { id: string }) => link)], [[], written.map(({ id: link }: { id: string }) => link)]);

  // Set aside, then something else, applied.
  assert.equal((await controller.decideSoftware({ ids: [alpha], decision: { action: 'set_aside' } }, world.ctx) as any).left_links, 2);
  assert.deepEqual(await said(), kept);
  await decide(world, 'Alpha Tool', { action: 'link', target: { kind: 'new', name: 'Alpha Pro', editor: 'Contoso' } });
  await apply(world);
  assert.deepEqual([await said(), (await links()).length], [kept, 6]);

  // What the reading holds no more is said so, with its date.
  await read(world, list([['Alpha Tool', '1.0.3']]));
  assert.deepEqual((await said()).filter(([, , number]) => number === '2.0.1'), servers.map((name) => ['software_missing', name, '2.0.1', true]));
}

/** Taken back while a new version waits, then decided the same again: the link of the installation follows, whichever was taken back, the software or the server. */
async function testTakenBackWhileItMoves(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'pornic-1');
  const versions = (...found: string[]) => [host('pornic-1', found.map((version) => software('Igor Pavlov', '7-Zip', version)))];
  const target = { action: 'link', target: { kind: 'new', name: 'File archiver', editor: 'Contoso' } };
  const links = async () => (await world.mg.query(`SELECT at.id, v.label, at.installed_version AS number FROM asset_technologies at LEFT JOIN technology_versions v ON v.id = at.technology_version_id WHERE at.tenant_id = $1 AND at.asset_id = $2 ORDER BY at.installed_version`, [world.tenantId, srv])).map(({ id, label, number }: any) => [id, label, number]);
  const undo = async () => controller.undoSoftware({ ids: [(await softwareNamed(world, '7-Zip')).id] }, world.ctx);
  await read(world, versions('24.08'));
  await decide(world, '7-Zip', target);
  await apply(world);
  const [[first]] = await links();
  await read(world, versions('24.09'));
  await undo();
  assert.deepEqual(await difference(world), [['link_left', 'pornic-1', 'File archiver']]);
  // Even read again with another version, and taken for something else meanwhile.
  await decide(world, '7-Zip', { action: 'set_aside' });
  await read(world, versions('24.10'));
  await decide(world, '7-Zip', target);
  assert.deepEqual(await difference(world), []);
  const preview = await controller.preview({}, world.ctx);
  assert.deepEqual([preview.links.created, preview.links.updated], [0, 1]);
  await apply(world);
  assert.deepEqual([await links(), await difference(world)], [[[first, '24.10', '24.10']], []]);

  // The server set aside, and given the same record.
  await read(world, versions('24.11'));
  await decideServer(world, 'pornic-1', { action: 'set_aside' });
  await decideServer(world, 'pornic-1', { action: 'link', asset_id: srv });
  await apply(world);
  assert.deepEqual([await links(), await difference(world)], [[[first, '24.11', '24.11']], []]);

  // Two versions side by side keep their two links; the one that moved takes its own.
  await read(world, versions('24.11', '25.01'));
  await apply(world);
  const [, [second]] = await links();
  await read(world, versions('24.11', '25.02'));
  await undo();
  await decide(world, '7-Zip', target);
  await apply(world);
  assert.deepEqual([await links(), await difference(world)], [[[first, '24.11', '24.11'], [second, '25.02', '25.02']], []]);

  // A version a person renamed keeps its name, and a link a person deletes meanwhile is no longer followed.
  await world.mg.query(`UPDATE technology_versions SET label = 'Our 24' WHERE tenant_id = $1 AND label = '24.11'`, [world.tenantId]);
  await undo();
  await world.mg.query(`DELETE FROM asset_technologies WHERE id = $1`, [second]);
  await decide(world, '7-Zip', target);
  await apply(world);
  const [kept, made, ...more] = await links();
  assert.deepEqual([kept, made.slice(1), made[0] === second, more], [[first, 'Our 24', '24.11'], ['25.02', '25.02'], false, []]);
}

/** `latest`, stored as a version by hand or by an import: never in the place of a number, for a software as for an operating system. */
async function testStoredWord(world: World) {
  const [old, fresh] = [await asset(world, 'morgat-1'), await asset(world, 'morgat-2')];
  await published(world.mg, 'Grafana Labs', 'Grafana');
  const ubuntu = await technology(world, 'Ubuntu', 'Canonical', ['22.04', 'latest']);
  await world.mg.query(`UPDATE technologies SET family = 'operating_system' WHERE id = $1`, [ubuntu.id]);
  const list = (version: string, system: string, more: string[] = []) => [
    host('morgat-1', [software('Grafana Labs', 'Grafana', version)], {}, { name: 'Ubuntu', version: system }), ...more.map((text) => host('morgat-2', [software('Grafana Labs', 'Grafana', text)], {}, { name: 'Ubuntu', version: text })),
  ];
  for (const source of ['file', 'glpi'] as const) {
    await read(world, list('13.2.1', '22.04.5'), true, source);
    await apply(world);
    const [{ id: grafana }] = await world.mg.query(`SELECT id FROM technologies WHERE tenant_id = $1 AND name = 'Grafana'`, [world.tenantId]);
    await world.mg.query(`INSERT INTO technology_versions (tenant_id, technology_id, label) SELECT $1, $2, 'latest' WHERE NOT EXISTS (SELECT 1 FROM technology_versions WHERE technology_id = $2 AND label = 'latest')`, [world.tenantId, grafana]);
    const before = await linksOf(world, old);
    assert.deepEqual(before.map(({ version, number }) => [version, number]), [['13.2', '13.2.1'], ['22.04', '22.04.5']]);
    await read(world, list('latest', 'latest'), true, source);
    assert.deepEqual((await softwareNamed(world, 'Grafana')).versions, [{ version: 'latest', servers: 1, unreadable: true }], 'said before Apply');
    const preview = await world.h.controller.preview({}, world.ctx);
    assert.deepEqual([preview.versions.created, preview.links.updated, preview.operating_systems.written, preview.differences], [0, 0, 0, 0], source);
    await apply(world);
    assert.deepEqual([await linksOf(world, old), await difference(world)], [before, []], source);
    assert.deepEqual(await inventoryDisagreements(world.mg, world.tenantId, old, world.h.get('technologies/operating-system.service', 'OperatingSystemService')), new Map());
    // A number read again is written again.
    await read(world, list('13.2.4', '22.04.6'), true, source);
    await apply(world);
    assert.deepEqual((await linksOf(world, old)).map(({ version, number }) => [version, number]), [['13.2', '13.2.4'], ['22.04', '22.04.6']]);
    await world.mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1`, [world.tenantId]);
    await world.mg.query(`DELETE FROM asset_technologies WHERE tenant_id = $1`, [world.tenantId]);
  }
  // A server with nothing yet takes the version of that name.
  await read(world, list('13.2.1', '22.04.5', ['latest']));
  await apply(world);
  assert.deepEqual((await linksOf(world, fresh)).map(({ version, number }) => [version, number]), [['latest', null], ['latest', null]]);
}

async function main() {
  const h = await createHarness();
  const failures: string[] = [];
  const tests: Array<[string, () => Promise<void>]> = [
    ...([testWholePath, testNextPasses, testVersionLabels, testStatements, testOthersLinks, testUnreadableVersions, testStoredWord, testOneSystemTwoLabels, testAskedInDoubt, testWithoutCveList, testDecisions, testOwnName, testDecisionAfterApply, testTakenBackWhileItMoves, testServers, testOneRecordTwice, testTwoInventories, testOneRecordForTwoSources, testApplications, testAssistant, testScopeAndDigest, testSystemAlone, testIsolation]
      .map((test): [string, () => Promise<void>] => [test.name, () => rolledBack(h, test)])),
    ['testTwoAtOnce', () => testTwoAtOnce(h)], ['testNothingByHalves', () => testNothingByHalves(h)],
  ];
  for (const [name, test] of tests) {
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    try { await test(); } catch (error) { failures.push(`${name}: ${(error as Error).stack?.split('\n').slice(0, 14).join('\n')}`); }
  }
  await h.close();
  if (failures.length > 0) { console.error(`${failures.length} failing\n${failures.join('\n\n')}`); process.exit(1); }
  console.log('software inventory: ok');
  process.exit(0);
}

void main();
