// @database-spec
import * as assert from 'node:assert/strict';
import { readGlpiInventory } from '../glpi/glpi-inventory.reader';
import { glpiWorld, readGlpi, runGlpiSpec, type GlpiWorld } from './glpi.fixtures';
import { FakeGlpi } from './glpi.fake';
import { asset, decideServer, linksOf, removeLink, rowsOf, serverNamed, softwareNamed, technology } from './inventory.fixtures';

// A GLPI that moves, renumbers its computers, or answers badly: what was written on a server stays that
// server's, and a reading that cannot be told whole writes nothing.

const DATABASE = 'Invented Database';
const auto = (world: GlpiWorld) => world.h.controller.saveGlpi({ auto_sync: true }, world.ctx);
const scheduled = (world: GlpiWorld) => world.h.get('inventory/glpi/glpi-scheduled-read.service', 'GlpiScheduledReadService').run();
const last = async (world: GlpiWorld) => (await world.h.controller.glpiStatus(world.ctx)).last;
const service = (world: GlpiWorld) => world.h.get('ai/glpi/glpi.service', 'GlpiService');
const software = async (world: GlpiWorld, assetId: string) => (await linksOf(world, assetId)).filter(({ os }) => !os).map(({ technology: name, number }) => `${name} ${number}`);
const linkOf = async ({ mg, tenantId }: GlpiWorld, assetId: string): Promise<Array<{ number: string; name: string; state: string }>> => mg.query(
  `SELECT external_id AS number, external_name AS name, state FROM asset_external_links WHERE tenant_id = $1 AND source = 'glpi' AND asset_id = $2`, [tenantId, assetId]);
const decideDatabase = async (world: GlpiWorld, target: Record<string, unknown> = { kind: 'new', name: DATABASE, editor: 'Oracle' }) => {
  await world.h.controller.decideSoftware({ ids: [(await softwareNamed(world, DATABASE)).id], decision: { action: 'link', target } }, world.ctx);
};
/** What answers instead of the simulated GLPI, awaited. */
function through(world: GlpiWorld, before: (path: string) => Promise<void> | void) {
  service(world).request = async (address: string, init: RequestInit, read: (response: Response) => Promise<unknown>) => {
    await before(new URL(address).pathname.replace(/^.*\/apirest\.php\/?/, ''));
    return read(world.glpi.answer(address, init));
  };
}

const BOARD = 'SGH1234AB';
/** `web-01`, with a serial number, and `db-01` without one, each with its record and the database written. */
async function twoServers(world: GlpiWorld) {
  const { glpi } = world;
  const ids = [glpi.computer('web-01', { serial: BOARD, type: 'VMware' }), glpi.computer('db-01', { type: 'VMware' })];
  for (const id of ids) glpi.install(id, 'Oracle', DATABASE, '8.4.3');
  const [web, db] = [await asset(world, 'web-01', { serial: BOARD }), await asset(world, 'db-01')];
  await readGlpi(world);
  await decideDatabase(world);
  await world.h.controller.apply({}, world.ctx);
  assert.deepEqual([await software(world, web), await software(world, db)], [[`${DATABASE} 8.4.3`], [`${DATABASE} 8.4.3`]]);
  return { ids, web, db };
}

/** Another GLPI at another address, which counts its computers from 1 too. */
async function moveTo(world: GlpiWorld, fill: (glpi: FakeGlpi) => void) {
  world.glpi = new FakeGlpi();
  world.glpi.behind(service(world));
  fill(world.glpi);
  await world.mg.query(`UPDATE ai_settings SET glpi_url = 'https://other-glpi.example.test' WHERE tenant_id = $1`, [world.tenantId]);
}

async function anotherAddress(world: GlpiWorld) {
  const { web, db } = await twoServers(world);
  await auto(world);
  await moveTo(world, (glpi) => {
    // Under the numbers of the two servers, two strangers. The first server is there, renamed; the second is not.
    const mail = glpi.computer('mail-09', { type: 'VMware' });
    const other = glpi.computer('proxy-02', { type: 'VMware' });
    const same = glpi.computer('web-one', { serial: BOARD, type: 'VMware' });
    glpi.system(mail, ['Debian GNU/Linux 12', '12']);
    for (const id of [mail, other]) glpi.install(id, 'Oracle', DATABASE, '9.9.9');
    glpi.install(same, 'Oracle', DATABASE, '8.4.4');
  });
  const strangers = world.glpi.data.Computer.map(({ id }) => id);
  assert.deepEqual((await linkOf(world, db)).map(({ number }) => strangers.includes(Number(number))), [true], 'the same number, another machine');
  assert.equal((await scheduled(world)).tenantsProcessed, 0, 'a person reads it first');
  assert.equal((await readGlpi(world)).last.status, 'success');

  assert.deepEqual((await linkOf(world, web)).map(({ name, state }) => [name, state]), [['web-one', 'linked']]);
  assert.deepEqual((await linkOf(world, db)).map(({ name, state }) => [name, state]), [['db-01', 'missing']]);
  for (const name of ['mail-09', 'proxy-02']) assert.deepEqual((({ state, asset: record }) => [state, record])(await serverNamed(world, name)), ['ready', null], name);

  // The scheduled run reads, and writes nothing before a person has applied.
  assert.deepEqual((await scheduled(world)).errors, []);
  assert.deepEqual((({ status, applied, notices }) => [status, applied, notices])(await last(world)), ['success', 0, [{ code: 'apply_first' }]]);
  assert.deepEqual([await software(world, web), await software(world, db)], [[`${DATABASE} 8.4.3`], [`${DATABASE} 8.4.3`]]);
  await world.h.controller.apply({}, world.ctx);
  assert.deepEqual([await linksOf(world, web), await linksOf(world, db)].map((links) => links.map(({ technology: name, number }) => `${name} ${number}`)), [[`${DATABASE} 8.4.4`], [`${DATABASE} 8.4.3`]]);
  const [computer] = world.glpi.data.Computer.filter(({ name }) => name === 'web-one');
  world.glpi.remove('Item_SoftwareVersion', ({ items_id: id }) => id === computer.id);
  world.glpi.install(computer.id, 'Oracle', DATABASE, '8.4.5');
  await scheduled(world);
  assert.deepEqual((({ applied, notices }) => [applied, notices])(await last(world)), [1, []]);
  assert.deepEqual(await software(world, web), [`${DATABASE} 8.4.5`]);
}

async function anotherAddressSameServers(world: GlpiWorld) {
  const { web, db } = await twoServers(world);
  await auto(world);
  await moveTo(world, (glpi) => {
    const [second, first] = [glpi.computer('DB-01', { type: 'VMware' }), glpi.computer('web-01', { serial: BOARD, type: 'VMware' })];
    for (const id of [first, second]) glpi.install(id, 'Oracle', DATABASE, '8.4.3');
  });
  const { last: { counts } } = await readGlpi(world);
  assert.deepEqual([counts?.servers_added, counts?.servers_missing], [0, 0], 'the numbers are exchanged, the servers are the same');
  assert.deepEqual([(await linkOf(world, web)).map(({ name, state }) => [name, state]), (await linkOf(world, db)).map(({ name, state }) => [name, state])], [[['web-01', 'linked']], [['DB-01', 'linked']]]);
  // Nothing to write: the scheduled run has nobody to wait for.
  await scheduled(world);
  assert.deepEqual((await last(world)).notices, []);
}

/** An address given back before its first reading ended: the rows are of both, and none is trusted by its number. */
async function anAddressLeftHalfway(world: GlpiWorld) {
  const { db } = await twoServers(world);
  await moveTo(world, (glpi) => { glpi.computer('mail-09', { type: 'VMware' }); glpi.computer('proxy-02', { type: 'VMware' }); });
  const reading = world.h.get('inventory/inventory-reading.service', 'InventoryReadingService');
  const finish = reading.finish;
  reading.finish = async () => { throw new Error('stopped'); };
  try { assert.equal((await readGlpi(world)).last.status, 'failure'); } finally { delete reading.finish; assert.equal(reading.finish, finish); }
  await readGlpi(world);
  assert.deepEqual((await linkOf(world, db)).map(({ name, state }) => [name, state]), [['db-01', 'missing']]);
}

async function importedAgain(world: GlpiWorld) {
  const { glpi } = world;
  const { ids, web, db } = await twoServers(world);
  const rows = Object.fromEntries((await linkOf(world, web)).concat(await linkOf(world, db)).map(({ name, number }) => [name, number]));
  // Deleted from GLPI and added again: other numbers. Once at the same reading, once after a reading without it.
  glpi.remove('Computer', ({ id }) => ids.includes(id));
  const again = glpi.computer('web-01', { serial: BOARD, type: 'VMware' });
  glpi.install(again, 'Oracle', DATABASE, '8.4.4');
  await readGlpi(world);
  assert.deepEqual(await linkOf(world, web), [{ number: String(again), name: 'web-01', state: 'linked' }]);
  assert.deepEqual((await linkOf(world, db)).map(({ state }) => state), ['missing']);
  const back = glpi.computer('db-01', { type: 'VMware' });
  glpi.install(back, 'Oracle', DATABASE, '8.4.4');
  await readGlpi(world);
  assert.deepEqual(await linkOf(world, db), [{ number: String(back), name: 'db-01', state: 'linked' }]);
  await world.h.controller.apply({}, world.ctx);
  assert.deepEqual([await software(world, web), await software(world, db)], [[`${DATABASE} 8.4.4`], [`${DATABASE} 8.4.4`]]);
  const { history } = await world.h.controller.serverDetail((await serverNamed(world, 'web-01')).id, {}, world.ctx);
  const moved = history.find((entry: any) => entry.after?.number)!;
  assert.deepEqual([(moved.before as any).number, (moved.after as any).number, (moved.after as any).asset.name], [rows['web-01'], String(again), 'web-01'], 'the history says it');

  // Two machines of that name: neither is said to be it.
  glpi.remove('Computer', ({ id }) => id === back);
  for (let twin = 0; twin < 2; twin += 1) glpi.computer('db-01', { type: 'VMware' });
  await readGlpi(world);
  assert.deepEqual((await linkOf(world, db)).map(({ number, state }) => [number, state]), [[String(back), 'missing']]);
}

/** A person gives the record of a machine that is gone to the one that replaces it. */
async function aRecordTakenOver(world: GlpiWorld) {
  const { glpi } = world;
  const { ids, web, db } = await twoServers(world);
  const [row] = glpi.data.Computer.filter(({ id }) => id === ids[1]);
  glpi.remove('Computer', ({ id }) => id === ids[1]);
  const newer = glpi.computer('db-02', { type: 'VMware' });
  glpi.install(newer, 'Oracle', DATABASE, '8.4.9');
  await readGlpi(world);
  // The record of a machine GLPI still lists is held.
  await assert.rejects(decideServer(world, 'db-02', { action: 'link', asset_id: web }), (error: any) => error.getStatus() === 409);
  assert.deepEqual((await decideServer(world, 'db-02', { action: 'link', asset_id: db })).skipped, []);
  await world.h.controller.apply({}, world.ctx);
  assert.deepEqual(await linkOf(world, db), [{ number: String(newer), name: 'db-02', state: 'linked' }]);
  assert.deepEqual(await software(world, db), [`${DATABASE} 8.4.9`]);
  // The first one comes back: a question.
  glpi.data.Computer.push(row);
  await readGlpi(world);
  assert.equal((await serverNamed(world, 'db-01')).asset, null);
}

async function whatIsDecidedAgainWaits(world: GlpiWorld) {
  const { web, db } = await twoServers(world);
  await auto(world);
  // What a person took off one server is remembered for the software as it was, not as it is now.
  await removeLink(world, web, DATABASE);
  const other = await technology(world, 'Another Database', 'Somebody');
  await decideDatabase(world, { kind: 'technology', id: other.id });
  await scheduled(world);
  assert.equal((await last(world)).applied, 0);
  assert.deepEqual([await software(world, web), await software(world, db)], [[], [`${DATABASE} 8.4.3`]]);
  await world.h.controller.apply({}, world.ctx);
  assert.ok((await software(world, db)).includes('Another Database 8.4.3'));
}

async function createsNoTechnologyAlone(world: GlpiWorld) {
  const { glpi } = world;
  const { ids, web } = await twoServers(world);
  await auto(world);
  glpi.system(ids[0], ['Never Seen OS From Outside', '7']);
  const technologies = async () => (await world.mg.query(`SELECT count(*)::int AS n FROM technologies WHERE tenant_id = $1`, [world.tenantId]))[0].n;
  const before = await technologies();
  await scheduled(world);
  assert.equal(await technologies(), before);
  assert.deepEqual((await linksOf(world, web)).filter(({ os }) => os), []);
  // It waits for a person, who sees it.
  const summary: any = await world.h.controller.summary(world.ctx);
  assert.equal(summary.servers_to_update, 1);
  await world.h.controller.apply({}, world.ctx);
  assert.equal(await technologies(), before + 1);
  assert.equal((await linksOf(world, web)).filter(({ os }) => os).length, 1);
}

async function whatIsFilledCounts(world: GlpiWorld) {
  const { glpi } = world;
  const id = glpi.computer('app-07', { type: 'VMware' });
  const app = await asset(world, 'app-07');
  await readGlpi(world);
  await world.h.controller.apply({}, world.ctx);
  const toUpdate = async () => (await world.h.controller.summary(world.ctx)).servers_to_update;
  assert.equal(await toUpdate(), 0);
  glpi.data.Computer.find((row) => row.id === id)!.serial = 'CZC55501XY';
  await readGlpi(world);
  assert.equal(await toUpdate(), 1);
  assert.deepEqual((await world.h.controller.servers({ updates: 'true' }, world.ctx)).items[0].updates, { fields: [{ field: 'serial_number', to: 'CZC55501XY' }] });
  await world.h.controller.apply({}, world.ctx);
  assert.equal((await world.mg.query(`SELECT serial_number AS found FROM asset_hardware_info WHERE tenant_id = $1 AND asset_id = $2`, [world.tenantId, app]))[0].found, 'CZC55501XY');
  assert.equal(await toUpdate(), 0);
}

/** Each way a GLPI has not to give its inventory: an error said, and not one row changed. */
async function aBadReadingWritesNothing(world: GlpiWorld) {
  const { glpi } = world;
  const { ids } = await twoServers(world);
  const { GLPI_READING_LIMITS: limits } = require('../../ai/glpi/glpi.service');
  const usual = { ...limits };
  assert.deepEqual(usual, { rowsPerTable: 300_000, bytes: 200 * 1024 * 1024, minutes: 20 });
  const kept = glpi.data.Computer;
  const before = await rowsOf(world);
  const fails = async (code: string, label: string) => {
    // One of the two servers is gone, for a reading that would believe it.
    glpi.data.Computer = kept.filter(({ id }) => id !== ids[1]);
    const { last: { status, error_code } } = await readGlpi(world);
    assert.deepEqual([status, error_code], ['failure', code], label);
    assert.deepEqual(await rowsOf(world), before, label);
    assert.equal(glpi.requests.at(-1), 'killSession', label);
    Object.assign(limits, usual);
    glpi.before = null;
    glpi.behind(service(world));
  };
  for (let index = 0; index < 30; index += 1) glpi.add('SoftwareVersion', { softwares_id: 0, name: `${index}` });
  limits.rowsPerTable = 20;
  await fails('glpi_inventory_too_large', 'too many rows');
  limits.bytes = 1500;
  await fails('glpi_inventory_too_large', 'too many bytes');
  // An endless table: it never says its length, or says a short one.
  const endless = (range: string) => (path: string, params: URLSearchParams) => {
    if (path !== 'Software') return undefined;
    const [start, end] = params.get('range')!.split('-').map(Number);
    return new Response(JSON.stringify(Array.from({ length: end - start + 1 }, (_, index) => ({ id: start + index + 1, name: 'x' }))), { status: 206, headers: { 'content-range': `${start}-${end}/${range || end + 1000}` } });
  };
  limits.rowsPerTable = 3000;
  glpi.before = endless('');
  await fails('glpi_inventory_too_large', 'an endless table');
  limits.minutes = 0;
  await fails('glpi_inventory_too_long', 'no time left');
  // A page cut on the way, by a GLPI or a proxy that drops the total.
  for (const status of [200, 206]) {
    glpi.before = (path) => (path === 'Computer' ? new Response(JSON.stringify(glpi.data.Computer.slice(0, 1)), { status }) : undefined);
    await fails('glpi_invalid_response', `a list without its length, ${status}`);
  }
}

async function longNamesAreCut(world: GlpiWorld) {
  const { glpi } = world;
  const id = glpi.computer('n'.repeat(5000), { type: 'VMware', serial: 's'.repeat(5000), os: ['o'.repeat(5000), 'v'.repeat(5000)] });
  glpi.install(id, 'p'.repeat(5000), 'l'.repeat(5000), '1'.repeat(5000));
  assert.equal((await readGlpi(world)).last.status, 'success');
  const [longest] = await world.mg.query(
    `SELECT max(length(h.external_name))::int AS host, max(length(h.observed->'os'->>'name'))::int AS os, max(length(s.name))::int AS software, max(length(i.version))::int AS version
       FROM asset_external_links h JOIN inventory_installations i ON i.tenant_id = h.tenant_id AND i.host_id = h.id JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id WHERE h.tenant_id = $1`, [world.tenantId]);
  for (const [column, length] of Object.entries<number>(longest)) assert.ok(length > 0 && length <= 400, `${column}: ${length}`);
}

/** Cut as soon as it is read: a GLPI cannot fill the memory with its names either. */
async function longNamesAreNotKept() {
  const long = 'x'.repeat(100_000);
  const row = { id: 1, name: long, serial: long, computertypes_id: 1, items_id: 1, itemtype: 'Computer', mainitems_id: 1, mainitemtype: 'Computer', racks_id: 1, position: 1, manufacturers_id: 1, softwarecategories_id: 1, softwares_id: 1, softwareversions_id: 1, operatingsystems_id: 1, operatingsystemversions_id: 1, operatingsystemservicepacks_id: 1, operatingsystemkernelversions_id: 1 };
  const one = async (_: string, take: (found: typeof row) => void) => take(row);
  const { hosts } = await readGlpiInventory({ read: async (table, take, opts) => { if (!opts?.trash) await one(table, take); }, optional: one }, async () => new Set());
  assert.equal(hosts[0].software.length, 1);
  assert.ok(JSON.stringify(hosts).length < 4000, `${JSON.stringify(hosts).length} characters kept`);
}

async function theSessionIsOpenedAgainOnce(world: GlpiWorld) {
  const { glpi } = world;
  await twoServers(world);
  const expired = () => new Response(JSON.stringify(['ERROR_SESSION_TOKEN_INVALID', 'session_token seems invalid']), { status: 401 });
  let refused = 0;
  glpi.requests.length = 0;
  glpi.before = (path) => (path === 'Software' && (refused += 1) === 1 ? expired() : undefined);
  assert.equal((await readGlpi(world)).last.status, 'success');
  assert.equal(glpi.requests.filter((path) => path === 'initSession').length, 2);
  const before = await rowsOf(world);
  glpi.before = (path) => (path === 'Software' ? expired() : undefined);
  assert.deepEqual((({ status, error_code }) => [status, error_code])((await readGlpi(world)).last), ['failure', 'glpi_inventory_interrupted']);
  assert.deepEqual(await rowsOf(world), before);
}

async function turnedOffMeanwhile(world: GlpiWorld) {
  const { glpi } = world;
  const { ids, web } = await twoServers(world);
  await auto(world);
  glpi.remove('Item_SoftwareVersion', ({ items_id: id }) => id === ids[0]);
  glpi.install(ids[0], 'Oracle', DATABASE, '8.4.5');
  for (const [off, on] of [[{ auto_sync: false }, { auto_sync: true }], [{ enabled: false }, { enabled: true, auto_sync: true }]]) {
    through(world, async (path) => { if (path === 'Item_SoftwareVersion') await world.h.controller.saveGlpi(off, world.ctx); });
    await scheduled(world);
    assert.deepEqual(await software(world, web), [`${DATABASE} 8.4.3`], JSON.stringify(off));
    glpi.behind(service(world));
    await world.h.controller.saveGlpi(on, world.ctx);
  }
  await scheduled(world);
  assert.deepEqual(await software(world, web), [`${DATABASE} 8.4.5`]);
}

/** Slow GLPIs, several workspaces at once: they hold one connection between them, and no request waits for them. */
async function holdsNoConnection(world: GlpiWorld) {
  const others = [await glpiWorld(world.h), await glpiWorld(world.h)];
  const worlds = [world, ...others];
  try {
    const pool = world.h.dataSource.driver as unknown as { master: { totalCount: number; idleCount: number } };
    const active = () => pool.master.totalCount - pool.master.idleCount;
    // The reading of the test before says its end, then gives its connection back; what it wrote is matched in the background, on another one.
    const settle = async () => { await world.h.get('vulnerabilities/nvd-feed.service', 'NvdFeedService').whenIdle(); for (let i = 0; i < 100 && active() > worlds.length; i += 1) await new Promise((resolve) => { setTimeout(resolve, 20); }); };
    await settle();
    const alone = active();
    assert.equal(alone, worlds.length, 'one connection for each workspace of the test');
    let waiting = 0;
    let most = 0;
    let go = () => undefined as void;
    const all = new Promise<void>((resolve) => { go = resolve; });
    world.glpi.computer('web-01', { type: 'VMware' });
    through(world, async (path) => {
      if (path !== 'Computer') return;
      if ((waiting += 1) === worlds.length) { await new Promise((resolve) => { setTimeout(resolve, 200); }); most = active(); go(); }
      await all;
    });
    for (const { h: { controller }, ctx } of worlds) await controller.readGlpi(ctx);
    for (const { h: { controller }, ctx } of worlds) while ((await controller.glpiStatus(ctx)).last.status === 'running') await new Promise((resolve) => { setTimeout(resolve, 20); });
    assert.equal(waiting, worlds.length);
    assert.equal(most - alone, 1, 'the locks of every reading, on one connection');
    await settle();
    assert.equal(active(), alone, 'given back');
    for (const { h: { controller }, ctx } of worlds) assert.equal((await controller.glpiStatus(ctx)).last.status, 'success');
  } finally { for (const { runner } of others) await runner.release(); }
}

void runGlpiSpec('inventory-glpi-limits', [
  anotherAddress, anotherAddressSameServers, anAddressLeftHalfway, importedAgain, aRecordTakenOver, whatIsDecidedAgainWaits, createsNoTechnologyAlone, whatIsFilledCounts,
  aBadReadingWritesNothing, longNamesAreCut, longNamesAreNotKept, theSessionIsOpenedAgainOnce, turnedOffMeanwhile, holdsNoConnection,
]);
