// @database-spec
import * as assert from 'node:assert/strict';
import { apply, asset, createHere, decide, decideServer, difference, host, id, linksOf, names, read, runInventorySpec, seed, serverNamed, software, softwareNamed, technology, type World } from './inventory.fixtures';

// The exact number an inventory fills on a link somebody else wrote (S6 of 26.12.5): asked first, written
// alone, followed until a person writes there, given back when the software or the server is taken back.

const controllerOf = (world: World, file: string, name: string) => world.h.get(file, name);
const assetSide = (world: World) => controllerOf(world, 'assets/asset-technologies.controller', 'AssetTechnologiesController');
/** A server with Grafana 13.2 and Ubuntu 22.04 LTS, both typed by a person without their numbers. */
async function typed(world: World, name: string, more: { author?: string; ref?: string } = {}) {
  const srv = await asset(world, name);
  const { mg, tenantId } = world;
  const known = async (label: string, version: string, family: string) => {
    const [found] = await mg.query(`SELECT t.id, v.id AS version FROM technologies t JOIN technology_versions v ON v.technology_id = t.id AND v.label = $3 WHERE t.tenant_id = $1 AND t.name = $2`, [tenantId, label, version]);
    if (found) return found as { id: string; version: string };
    const made = await technology(world, label, label === 'Grafana' ? 'Grafana Labs' : 'Canonical', [version]);
    await mg.query(`UPDATE technologies SET family = $2 WHERE id = $1`, [made.id, family]);
    return { id: made.id, version: made.versions[0] };
  };
  const links: Record<string, string> = {};
  const technologies: Record<string, string> = {};
  for (const [label, version, family] of [['Grafana', '13.2', 'other'], ['Ubuntu', '22.04 LTS', 'operating_system']] as const) {
    const of = await known(label, version, family);
    technologies[label] = of.id;
    links[label] = await id(mg, `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, is_operating_system, source, source_ref, notes, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'Mine', '2026-01-02', '2026-01-03')`,
      [tenantId, srv, of.id, of.version, family !== 'other', more.author ?? 'manual', more.ref ?? null]);
  }
  return { srv, links, technologies };
}
const list = (name: string, grafana: string | null, ubuntu: string, more: string[] = []) => [
  host(name, [...(grafana ? [software('Grafana Labs', 'Grafana', grafana)] : []), ...more.map((version) => software('Grafana Labs', 'Grafana Enterprise', version))], {}, { name: 'Ubuntu', version: ubuntu }),
];
const numbers = async (world: World, srv: string) => (await linksOf(world, srv)).map(({ number }) => number);
const kinds = async (world: World) => (await world.h.controller.differences({}, world.ctx)).items.map(({ kind, technology: of, read: found }) => [kind, of?.name ?? null, found?.version]);
const toUpdate = async (world: World) => (await world.h.controller.servers({ updates: 'true' }, world.ctx)).items.map((row: any) => [row.name, row.updates.operating_system]);
const rows = (world: World, srv: string) => world.mg.query(`SELECT to_jsonb(at) - 'installed_version' - 'source_ref' - 'observed_at' AS kept FROM asset_technologies at WHERE tenant_id = $1 AND asset_id = $2 ORDER BY id`, [world.tenantId, srv]);

/** 1 and 2: ready, in words, and written alone. */
async function testAskedThenWritten(world: World) {
  for (const source of ['file', 'glpi'] as const) {
    const name = `${source}-1`;
    const { srv } = await typed(world, name);
    const before = await rows(world, srv);
    const marks = await linksOf(world, srv);
    await read(world, list(name, '13.2.9', '22.04.5'), true, source);
    assert.deepEqual([await names(world, 'ready'), await difference(world)], [['Grafana'], []]);
    assert.deepEqual((await softwareNamed(world, 'Grafana')).fills, { items: [{ number: '13.2.9', servers: 1 }], total: 1 });
    const preview = await world.h.controller.preview({}, world.ctx);
    assert.deepEqual([preview.links.updated, preview.links.items, preview.operating_systems.items, preview.versions.created], [1, [{ action: 'update', technology: 'Grafana', version: '13.2.9', server: name }], [{ server: name, system: 'Ubuntu 22.04 LTS (22.04.5)' }], 0]);
    assert.deepEqual(await linksOf(world, srv), marks, 'nothing before Apply');
    await apply(world);
    assert.deepEqual([await numbers(world, srv), await rows(world, srv)], [['13.2.9', '22.04.5'], before], 'the version, the note, the author and the dates stay');
    assert.deepEqual((await linksOf(world, srv)).map((link) => link.source), [`manual:${source}`, `manual:${source}`]);
    assert.deepEqual([(await apply(world)).id, await difference(world), (await softwareNamed(world, 'Grafana')).fills], [null, [], { items: [], total: 0 }]);
    // 6: the history says who filled it.
    const entries = await world.mg.query(`SELECT user_id, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'asset_technologies' AND after_json->>'asset_id' = $2 ORDER BY after_json->>'installed_version'`, [world.tenantId, srv]);
    assert.deepEqual(entries.map(({ user_id, before_json, after_json }: any) => [user_id, before_json.installed_version, after_json.installed_version, after_json.source, after_json.source_ref]), [[world.userId, null, '13.2.9', 'manual', source], [world.userId, null, '22.04.5', 'manual', source]]);
    const history = await controllerOf(world, 'audit/record-history.controller', 'RecordHistoryController').list('assets', srv, {}, world.ctx);
    const filled = history.items.flatMap(({ actor, changes }: any) => changes.filter(({ field }: any) => field === 'installed_version').map(({ after, filled_by }: any) => [actor.name, after, filled_by]));
    assert.deepEqual(filled.sort(), [['Ada Martin', '13.2.9', source], ['Ada Martin', '22.04.5', source]]);
  }
}

/** A last part at zero says which patch is installed, as any other: 13.2.0 on 13.2, 22.04.0 on 22.04 LTS. */
async function testEndsWithZero(world: World) {
  const { srv } = await typed(world, 'quimper-1');
  await read(world, list('quimper-1', '13.2.0', '22.04.0'));
  assert.deepEqual([(await softwareNamed(world, 'Grafana')).fills.items, await names(world, 'ready')], [[{ number: '13.2.0', servers: 1 }], ['Grafana']]);
  await apply(world);
  assert.deepEqual(await numbers(world, srv), ['13.2.0', '22.04.0']);
  await read(world, list('quimper-1', '13.2.0', '22.04.0'));
  assert.deepEqual([(await apply(world)).id, await names(world, 'ready'), await toUpdate(world), await difference(world)], [null, [], [], []], 'the same again: nothing to do');
}

/** A server that takes its record on Apply says what Apply writes there, as one that has it. */
async function testServerNotLinked(world: World) {
  const { srv } = await typed(world, 'morlaix-1');
  await read(world, [...list('morlaix-1', '13.2.9', '22.04.5'), ...list('morlaix-new', '13.2.9', '22.04.5')]);
  await decideServer(world, 'morlaix-new', createHere(world));
  const ready = async () => (await world.h.controller.servers({ state: 'ready' }, world.ctx)).items.map((row: any) => [row.name, row.updates]);
  assert.deepEqual(await ready(), [['morlaix-1', { operating_system: { from: 'Ubuntu 22.04 LTS', to: 'Ubuntu 22.04 LTS (22.04.5)', number: '22.04.5' } }], ['morlaix-new', null]]);
  assert.deepEqual([await toUpdate(world), (await world.h.controller.summary(world.ctx)).servers_to_update], [[], 0], 'it is counted once, among the ready');
  await apply(world);
  assert.deepEqual([await numbers(world, srv), await ready()], [['13.2.9', '22.04.5'], []]);
}

/** Already applied before, on a link without its number: ready all the same. The line of a server is there too, and both can be set aside. */
async function testReadyAgain(world: World) {
  const { srv, links } = await typed(world, 'vitre-1');
  await read(world, list('vitre-1', '13.2', '22.04'));
  await apply(world);
  assert.deepEqual([await names(world, 'applied'), await toUpdate(world)], [['Grafana'], []]);
  await read(world, list('vitre-1', '13.2.9', '22.04.5'));
  assert.deepEqual([await names(world, 'ready'), await toUpdate(world)], [['Grafana'], [['vitre-1', { from: 'Ubuntu 22.04 LTS', to: 'Ubuntu 22.04 LTS (22.04.5)', number: '22.04.5' }]]]);
  assert.equal((await serverNamed(world, 'vitre-1')).pending, 1);
  // Written only if it still is empty when it is applied: what a person typed meanwhile stays.
  const digest = (await world.h.controller.preview({}, world.ctx)).digest;
  await world.mg.query(`UPDATE asset_technologies SET installed_version = '13.2.7' WHERE id = $1`, [links.Grafana]);
  await assert.rejects(world.h.controller.apply({ digest }, world.ctx), (error: any) => error.getStatus() === 409);
  await world.mg.query(`UPDATE asset_technologies SET installed_version = NULL WHERE id = $1`, [links.Grafana]);
  // Even typed between the plan and the writing.
  const applying = controllerOf(world, 'inventory/inventory-apply.service', 'InventoryApplyService');
  const writeNumbers = applying.writeNumbers;
  await world.runner.query('SAVEPOINT typed_meanwhile');
  applying.writeNumbers = async function (...args: unknown[]) {
    await world.mg.query(`UPDATE asset_technologies SET installed_version = CASE WHEN is_operating_system THEN '22.04.3' ELSE '13.2.7' END WHERE asset_id = $1`, [srv]);
    return writeNumbers.apply(this, args);
  };
  try { await world.h.controller.apply({}, world.ctx); } finally { applying.writeNumbers = writeNumbers; }
  assert.deepEqual((await linksOf(world, srv)).map(({ number, source }) => [number, source]), [['13.2.7', 'manual'], ['22.04.3', 'manual']]);
  await world.runner.query('ROLLBACK TO SAVEPOINT typed_meanwhile');
  // A link moved to another version meanwhile does not take the number of the one it left.
  applying.writeNumbers = async function (...args: unknown[]) {
    await world.mg.query(`UPDATE asset_technologies SET technology_version_id = NULL WHERE asset_id = $1`, [srv]);
    return writeNumbers.apply(this, args);
  };
  try { await world.h.controller.apply({}, world.ctx); } finally { applying.writeNumbers = writeNumbers; }
  assert.deepEqual(await numbers(world, srv), [null, null]);
  await world.runner.query('ROLLBACK TO SAVEPOINT typed_meanwhile');
  await decide(world, 'Grafana', { action: 'set_aside' });
  assert.deepEqual(await names(world, 'set_aside'), ['Grafana']);
  await decideServer(world, 'vitre-1', { action: 'set_aside' });
  await apply(world);
  assert.deepEqual([await numbers(world, srv), await difference(world)], [[null, null], []]);
}

/** 3: the number follows, the version does not, and the link outlives the software. */
async function testFollows(world: World) {
  const { srv } = await typed(world, 'fougeres-1');
  await read(world, list('fougeres-1', '13.2.9', '22.04.5'));
  await apply(world);
  await read(world, list('fougeres-1', '13.2.10', '22.04.6'));
  assert.deepEqual([await numbers(world, srv), await names(world, 'ready'), (await softwareNamed(world, 'Grafana')).fills.items], [['13.2.9', '22.04.5'], ['Grafana'], [{ number: '13.2.10', servers: 1 }]]);
  assert.deepEqual((await toUpdate(world))[0][1], { from: 'Ubuntu 22.04 LTS (22.04.5)', to: 'Ubuntu 22.04 LTS (22.04.6)', number: '22.04.6' });
  await apply(world);
  assert.deepEqual(await numbers(world, srv), ['13.2.10', '22.04.6']);
  await read(world, list('fougeres-1', '12.4.1', '24.04.1'));
  await apply(world);
  assert.deepEqual([await numbers(world, srv), (await kinds(world)).sort()], [['13.2.10', '22.04.6'], [['operating_system_differs', null, 'Ubuntu 24.04 (24.04.1)'], ['version_differs', 'Grafana', '12.4.1']]]);
  await read(world, list('fougeres-1', null, '22.04.6'));
  await apply(world);
  assert.deepEqual([await numbers(world, srv), await difference(world)], [['13.2.10', '22.04.6'], []]);
}

/** 4: typed, changed or emptied, the number is the person's. Another field of the link is not the number. */
async function testPersonsNumber(world: World) {
  const { srv, links, technologies } = await typed(world, 'redon-1');
  await read(world, list('redon-1', '13.2.9', '22.04.5'));
  await apply(world);
  const side = controllerOf(world, 'technologies/technology-links.service', 'TechnologyLinksService');
  const opts = { manager: world.mg, tenantId: world.tenantId, userId: world.userId };
  const write = (installed_version: string | null) => side.updateAssetLink(technologies.Grafana, links.Grafana, { installed_version }, opts);
  const system = (installed_version: string | null) => assetSide(world).setOperatingSystem(srv, { technology_id: technologies.Ubuntu, version_label: '22.04 LTS', installed_version }, world.ctx);

  await side.updateAssetLink(technologies.Grafana, links.Grafana, { notes: 'Mine again', installed_version: '13.2.9' }, opts);
  await system('22.04.5');
  await read(world, list('redon-1', '13.2.10', '22.04.6'));
  await apply(world);
  assert.deepEqual(await numbers(world, srv), ['13.2.10', '22.04.6'], 'a note does not take the number over');

  await write('13.2.8');
  await system('22.04.4');
  for (const source of ['file', 'glpi'] as const) {
    await read(world, list('redon-1', '13.2.11', '22.04.7'), true, source);
    await apply(world);
  }
  assert.deepEqual(await numbers(world, srv), ['13.2.8', '22.04.4']);
  assert.deepEqual((await kinds(world)).sort(), [...Array(2).fill(['operating_system_differs', null, 'Ubuntu 22.04 LTS (22.04.7)']), ...Array(2).fill(['version_differs', 'Grafana', '13.2.11'])]);
}

async function testEmptied(world: World) {
  const { srv, links, technologies } = await typed(world, 'dinard-1');
  await read(world, list('dinard-1', '13.2.9', '22.04.5'));
  await apply(world);
  const opts = { manager: world.mg, tenantId: world.tenantId, userId: world.userId };
  await controllerOf(world, 'technologies/technology-links.service', 'TechnologyLinksService').updateAssetLink(technologies.Grafana, links.Grafana, { installed_version: null }, opts);
  await assetSide(world).setOperatingSystem(srv, { technology_id: technologies.Ubuntu, version_label: '22.04 LTS', installed_version: null }, world.ctx);
  assert.deepEqual([await names(world, 'applied'), await toUpdate(world), await difference(world)], [['Grafana'], [], []], 'the same reading asks nothing again');
  await read(world, list('dinard-1', '13.2.10', '22.04.6'));
  await read(world, list('dinard-1', '13.2.10', '22.04.6'), true, 'glpi');
  await apply(world);
  assert.deepEqual([await numbers(world, srv), new Set((await kinds(world)).map(([kind]) => kind))], [[null, null], new Set(['version_differs', 'operating_system_differs'])]);
  // The machine comes back under another number of its source: it is still known.
  await read(world, []);
  await world.mg.query(`UPDATE asset_external_links SET state = 'missing' WHERE tenant_id = $1`, [world.tenantId]);
  await read(world, [{ ...list('dinard-1', '13.2.10', '22.04.6')[0], host: { external_id: 'other', name: 'dinard-1' } }]);
  await apply(world);
  assert.deepEqual(await numbers(world, srv), [null, null]);
}

/** 5: several numbers for one link, from two software or from two inventories. */
async function testSeveralNumbers(world: World) {
  const { srv, technologies } = await typed(world, 'cancale-1');
  await read(world, list('cancale-1', '13.2.9', '22.04.5', ['13.2.10']));
  await decide(world, 'Grafana Enterprise', { action: 'link', target: { kind: 'technology', id: technologies.Grafana } });
  await world.h.controller.apply({}, world.ctx);
  assert.deepEqual([await numbers(world, srv), await kinds(world)], [[null, '22.04.5'], [['numbers_differ', 'Grafana', '13.2.9, 13.2.10']]]);

  const second = await typed(world, 'cancale-2');
  await read(world, list('cancale-2', '13.2.9', '22.04.5'), false);
  await world.h.controller.apply({ source: 'glpi' }, world.ctx);
  await read(world, list('cancale-2', '13.2.10', '22.04.6'), false, 'glpi');
  await decideServer(world, 'cancale-2', { action: 'link', asset_id: second.srv }).catch(() => undefined);
  for (const body of [{ source: 'glpi' }, {}, { source: 'file' }]) await world.h.controller.apply(body, world.ctx);
  assert.deepEqual(await kinds(world).then((found) => found.filter(([, name, text]) => name === null || String(text).includes('13.2.10'))), [['numbers_differ', 'Grafana', '13.2.9, 13.2.10'], ['numbers_differ', 'Grafana', '13.2.9, 13.2.10'], ['numbers_differ', null, '22.04.5, 22.04.6']]);
  assert.deepEqual(await numbers(world, second.srv), [null, null]);
}

/** 6: taking back gives the empty number back, if an inventory filled it. */
async function testTakenBack(world: World) {
  const [first, second] = [await typed(world, 'pontivy-1'), await typed(world, 'pontivy-2')];
  await world.mg.query(`UPDATE asset_technologies SET installed_version = '13.2.9' WHERE id = $1`, [second.links.Grafana]);
  await read(world, [...list('pontivy-1', '13.2.9', '22.04.5'), ...list('pontivy-2', '13.2.9', '22.04.5')]);
  await decide(world, 'Grafana', { action: 'link', target: { kind: 'technology', id: first.technologies.Grafana } });
  await apply(world);
  const before = await rows(world, first.srv);
  const emitted: string[] = [];
  const events = controllerOf(world, 'technologies/technology-cpe-events', 'TechnologyCpeEvents');
  const emit = events.emit;
  events.emit = async (event: { technologyId: string }) => { emitted.push(event.technologyId); };
  try {
    const grafana = (await softwareNamed(world, 'Grafana')).id;
    await world.h.controller.undoSoftware({ ids: [grafana] }, world.ctx);
    assert.deepEqual([await numbers(world, first.srv), await numbers(world, second.srv), await rows(world, first.srv)], [[null, '22.04.5'], ['13.2.9', '22.04.5'], before]);
    assert.deepEqual([(await linksOf(world, first.srv))[0].source, emitted], ['manual', [first.technologies.Grafana]], 'and the vulnerabilities are counted again');
    // Asked again, as the first time.
    assert.deepEqual(await names(world, 'ready'), ['Grafana']);
    emitted.length = 0;
    await apply(world);
    assert.deepEqual([await numbers(world, first.srv), emitted], [['13.2.9', '22.04.5'], [first.technologies.Grafana]]);
  } finally { events.emit = emit; }
  // The server taken back: what was read of it goes, its operating system too.
  await decideServer(world, 'pontivy-1', { action: 'set_aside' });
  assert.deepEqual([await numbers(world, first.srv), await numbers(world, second.srv)], [[null, null], ['13.2.9', '22.04.5']]);
  // What a person wrote since stays.
  await assetSide(world).setOperatingSystem(second.srv, { technology_id: second.technologies.Ubuntu, version_label: '22.04 LTS', installed_version: '22.04.3' }, world.ctx);
  await decide(world, 'Grafana', { action: 'set_aside' });
  await decideServer(world, 'pontivy-2', { action: 'set_aside' });
  assert.deepEqual(await numbers(world, second.srv), ['13.2.9', '22.04.3']);
}

/** 7: the scheduled application never fills the first one, then follows it. */
async function testScheduled(world: World) {
  const { srv } = await typed(world, 'auray-1');
  const scheduled = () => controllerOf(world, 'inventory/inventory-apply.service', 'InventoryApplyService').apply({ source: 'glpi', decided: true }, { manager: world.mg, tenantId: world.tenantId, userId: null, audit: { source: 'system', sourceRef: 'glpi-inventory' } }, { write: true, named: async () => new Map() });
  await read(world, list('auray-1', '13.2', '22.04'), true, 'glpi');
  await apply(world);
  await read(world, list('auray-1', '13.2.9', '22.04.5'), true, 'glpi');
  await scheduled();
  assert.deepEqual([await numbers(world, srv), await names(world, 'ready'), (await toUpdate(world)).length], [[null, null], ['Grafana'], 1], 'it waits for a person');
  await apply(world);
  await read(world, list('auray-1', '13.2.10', '22.04.6'), true, 'glpi');
  await scheduled();
  assert.deepEqual([await numbers(world, srv), await names(world, 'ready')], [['13.2.10', '22.04.6'], []]);
}

/** Two workspaces with the same server: one is filled, the other does not move. */
async function testTwoWorkspaces(world: World) {
  const other = await seed(world.h, world.runner);
  const theirs = await typed(other, 'lannion-1');
  await read(other, list('lannion-1', '13.2.9', '22.04.5'));
  const { setTenant } = require('../../spend/__tests__/round-inputs.fixtures');
  await setTenant(world.runner, world.tenantId);
  const { srv } = await typed(world, 'lannion-1');
  await read(world, list('lannion-1', '13.2.7', '22.04.3'));
  assert.deepEqual((await softwareNamed(world, 'Grafana')).fills.items, [{ number: '13.2.7', servers: 1 }]);
  await apply(world);
  // The link of the other workspace, named by its id, is given nothing back and takes nothing.
  await controllerOf(world, 'inventory/inventory-apply.service', 'InventoryApplyService').giveNumbersBack(Object.values(theirs.links), { manager: world.mg, tenantId: world.tenantId, userId: world.userId });
  assert.deepEqual(await numbers(world, srv), ['13.2.7', '22.04.3']);
  await setTenant(world.runner, other.tenantId);
  assert.deepEqual([await numbers(other, theirs.srv), await names(other, 'ready')], [[null, null], ['Grafana']]);
}

/** One link, a file that reads its exact number and GLPI that reads less: the number stays, whichever is applied last. */
async function testLessFromAnother(world: World) {
  const srv = await asset(world, 'houat-1');
  const made = await technology(world, 'Grafana', 'Grafana Labs', ['13']);
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, source) VALUES ($1, $2, $3, $4, 'manual')`, [world.tenantId, srv, made.id, made.versions[0]]);
  const grafana = (version: string) => [host('houat-1', [software('Grafana Labs', 'Grafana', version)])];
  await read(world, grafana('13.2.9'));
  await read(world, grafana('13.2'), true, 'glpi');
  for (const time of ['first', 'second']) {
    await apply(world);
    assert.deepEqual([(await linksOf(world, srv)).map((row) => [row.number, row.source]), await kinds(world)], [[['13.2.9', 'manual:file']], []], `${time} Apply`);
  }
}

/** The build of an ESXi completes the 8.0.3 written before it was read, and a reading without it takes nothing away. */
async function testEsxiBuild(world: World) {
  const esxi = (version: string, build: string | null) => read(world, [host('hoedic-1', [], {}, { name: 'VMware ESXi', version, build })]);
  const srv = await asset(world, 'hoedic-1');
  const applied = async () => { await apply(world); return [await numbers(world, srv), await kinds(world)]; };
  await esxi('8.0.3', null);
  assert.deepEqual(await applied(), [['8.0.3'], []]);
  await esxi('8.0.3 build-24022510', null);
  assert.deepEqual(await applied(), [['8.0.3-24022510'], []], 'no question');
  await esxi('8.0.3', null);
  assert.deepEqual(await applied(), [['8.0.3-24022510'], []]);
  await esxi('8.0.3', '24784735');
  assert.deepEqual(await applied(), [['8.0.3-24784735'], []]);
  // Typed as its console shows it, the same number is nothing to ask.
  await world.mg.query(`UPDATE asset_technologies SET installed_version = '8.0.3 build-24784735', source = 'manual', source_ref = NULL, observed_at = NULL WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, srv]);
  assert.deepEqual(await applied(), [['8.0.3 build-24784735'], []]);
}

/** The number of a Windows, in one field or the other of an inventory: the most precise stays, and two that contradict each other are a question. */
async function testWindowsLevels(world: World) {
  const windows = (version: string, build: string, source: 'file' | 'glpi') => read(world, [host('groix-1', [], {}, { name: 'Microsoft Windows Server 2022 Standard', version, build })], true, source);
  const questions = async () => (await world.h.controller.differences({}, world.ctx)).items.map(({ kind, recorded, read: found }) => [kind, recorded?.installed_version ?? null, found?.version]);
  for (const source of ['file', 'glpi'] as const) {
    const srv = await asset(world, 'groix-1');
    const applied = async () => { await apply(world); return [await numbers(world, srv), await questions()]; };
    await windows('10.0.20348.2402', '20348', source);
    assert.deepEqual(await applied(), [['10.0.20348.2402'], []], source);
    // Read again with less, the level stays; with more, it follows.
    for (const [version, build] of [['21H2', '20348'], ['10.0.20348', '20348']]) {
      await windows(version, build, source);
      assert.deepEqual([await toUpdate(world), await applied()], [[], [['10.0.20348.2402'], []]], `${source}: ${version} and ${build}`);
    }
    await windows('20348', '10.0.20348.2700', source);
    assert.deepEqual(await applied(), [['10.0.20348.2700'], []]);

    // Two levels: nothing is written, and the question goes with an answer or a number typed.
    await windows('10.0.20348.2402', '20348.2500', source);
    const asked = ['numbers_differ', '10.0.20348.2700', '10.0.20348.2500, 10.0.20348.2402'];
    assert.deepEqual([await toUpdate(world), await applied()], [[], [['10.0.20348.2700'], [asked]]]);
    await world.mg.query(`UPDATE asset_technologies SET installed_version = '10.0.20348.2500', source = 'manual', source_ref = NULL, observed_at = NULL WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, srv]);
    assert.deepEqual(await applied(), [['10.0.20348.2500'], []]);
    // A number a person typed stays, whatever is read; less of the same says nothing against it.
    await windows('21H2', '20348', source);
    assert.deepEqual(await applied(), [['10.0.20348.2500'], []]);
    await windows('21H2', '20348.2900', source);
    assert.deepEqual(await applied(), [['10.0.20348.2500'], [['operating_system_differs', '10.0.20348.2500', 'Windows Server 2022 (10.0.20348.2900)']]]);
    await world.mg.query('DELETE FROM asset_external_links WHERE tenant_id = $1', [world.tenantId]);
    await world.mg.query('DELETE FROM assets WHERE tenant_id = $1', [world.tenantId]);
  }

  // A number typed another way is the same one; one that is neither of the two read is a question.
  const other = await asset(world, 'groix-1');
  const type = async (number: string) => world.mg.query(`UPDATE asset_technologies SET installed_version = $3, source = 'manual', source_ref = NULL, observed_at = NULL WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, other, number]);
  await windows('21H2', '20348.2402', 'file');
  await apply(world);
  for (const number of ['20348.2402', 'OS Build 20348.2402']) {
    await type(number);
    assert.deepEqual([await toUpdate(world), await questions()], [[], []], number);
  }
  await type('10.0.20348.2500');
  await windows('10.0.20348.2700', '20348.2900', 'file');
  assert.deepEqual(await questions(), [['numbers_differ', '10.0.20348.2500', '10.0.20348.2900, 10.0.20348.2700']]);
  await world.mg.query('DELETE FROM asset_external_links WHERE tenant_id = $1', [world.tenantId]);
  await world.mg.query('DELETE FROM assets WHERE tenant_id = $1', [world.tenantId]);

  // Two inventories on one machine: the one that reads the level holds the number, whichever came first, and goes on following it.
  for (const order of [['file', 'glpi'], ['glpi', 'file']] as const) {
    const both = await asset(world, 'groix-1');
    const readBy = { file: (level: string) => windows('21H2', level, 'file'), glpi: () => windows('21H2', '20348', 'glpi') };
    for (const source of order) {
      await readBy[source]('20348.2402');
      await apply(world);
    }
    const link = async () => (await linksOf(world, both)).map((row) => [row.number, row.source]);
    assert.deepEqual([await link(), await questions()], [[['10.0.20348.2402', 'agent:file']], []], order.join(' then '));
    await readBy.file('20348.2700');
    await apply(world);
    await readBy.glpi();
    await apply(world);
    assert.deepEqual([await link(), await questions()], [[['10.0.20348.2700', 'agent:file']], []], `${order.join(' then ')}: followed`);
    await world.mg.query('DELETE FROM asset_external_links WHERE tenant_id = $1', [world.tenantId]);
    await world.mg.query('DELETE FROM assets WHERE tenant_id = $1', [world.tenantId]);
  }

  // A new server whose two fields disagree takes its version alone, and the question follows.
  const srv = await asset(world, 'groix-1');
  await windows('10.0.20348.2402', '20348.2500', 'file');
  await apply(world);
  assert.deepEqual([await numbers(world, srv), await questions()], [[null], [['numbers_differ', null, '10.0.20348.2500, 10.0.20348.2402']]]);
}

/** A link of a file of links, or of Kad, is a person's too: its author stays. */
async function testOtherAuthors(world: World) {
  for (const [author, ref] of [['import', 'servers.csv'], ['ai', 'plan'], ['netbox', undefined]] as const) {
    const { srv } = await typed(world, `brest-${author}`, { author, ref });
    await read(world, list(`brest-${author}`, '13.2.9', '22.04.5'), false);
    await apply(world);
    assert.deepEqual((await linksOf(world, srv)).map(({ number, source }) => [number, source]), [['13.2.9', `${author}:file`], ['22.04.5', `${author}:file`]]);
  }
}

void runInventorySpec('inventory numbers', [testAskedThenWritten, testEndsWithZero, testServerNotLinked, testReadyAgain, testFollows, testPersonsNumber, testEmptied, testSeveralNumbers, testLessFromAnother, testWindowsLevels, testEsxiBuild, testTakenBack, testScheduled, testTwoWorkspaces, testOtherAuthors]);
