// @database-spec
import * as assert from 'node:assert/strict';
import { glpiWorld, readGlpi, runGlpiSpec, type GlpiWorld } from './glpi.fixtures';
import { asset, names, rowsOf, serverNamed, softwareNamed, unplaced } from './inventory.fixtures';

// The reading of GLPI, by its real client, on a GLPI that answers as the API of GLPI 11 does (`glpi.fake.ts`).

const stored = async ({ mg, tenantId }: GlpiWorld): Promise<Array<{ host: string; software: string; version: string; missing: boolean }>> => mg.query(
  `SELECT h.external_name AS host, s.name AS software, i.version, i.missing_since IS NOT NULL AS missing FROM inventory_installations i
     JOIN asset_external_links h ON h.id = i.host_id JOIN inventory_software s ON s.id = i.software_id WHERE i.tenant_id = $1 ORDER BY 1, 2, 3`, [tenantId]);
const observed = async ({ mg, tenantId }: GlpiWorld, name: string) => (await mg.query(`SELECT state, observed, proposal FROM asset_external_links WHERE tenant_id = $1 AND source = 'glpi' AND external_name = $2`, [tenantId, name]))[0];

/** A small server room: a Windows server, a Debian one, and somebody's laptop. */
function room({ glpi }: GlpiWorld) {
  const web = glpi.computer('web-01', { serial: 'SGH1234AB', type: 'VMware', os: ['Microsoft Windows Server 2022 Standard', '21H2', '20348.4405'], addresses: ['10.20.0.11', '127.0.0.1', '169.254.3.4', 'fe80::1'] });
  const db = glpi.computer('db-01.example.test', { type: 'QEMU', os: ['Debian GNU/Linux 12 (bookworm)', '12 (bookworm)', undefined, '6.1.0-28-amd64'], addresses: ['10.20.0.12', '10.20.0.13'] });
  const laptop = glpi.computer('laptop-7', { type: 'Notebook', os: ['Microsoft Windows 11 Pro', '24H2', '26100.4349'] });
  glpi.add('Item_Rack', { racks_id: glpi.add('Rack', { name: 'R12', is_deleted: 0, is_template: 0 }), itemtype: 'Computer', items_id: db, position: 14, is_reserved: 0 });
  glpi.install(web, 'Igor Pavlov', '7-Zip 24.09 (x64)', '24.09');
  glpi.install(web, 'Microsoft Corporation', 'Microsoft.UI.Xaml.2.8', '8.2310.30001.0', 'store');
  glpi.install(web, 'Microsoft Corporation', 'Update for Windows (KB5001716)', '8.94.0.0', 'security_update');
  glpi.install(db, 'Debian', 'apache2', '2.4.62-1~deb12u2');
  glpi.install(db, 'Debian', 'bsdutils', '1:2.38.1-5+deb12u3');
  glpi.install(laptop, 'Mozilla', 'Mozilla Firefox', '140.0');
  return { web, db, laptop };
}

async function readsWholeTables(world: GlpiWorld) {
  const { glpi } = world;
  room(world);
  glpi.computer('template', { row: { is_template: 1 } });
  glpi.computer('in the trash', { row: { is_deleted: 1 } });
  const { last } = await readGlpi(world);
  assert.deepEqual([last.status, last.error_code, last.notices, last.trigger], ['success', null, [], 'manual']);
  assert.deepEqual([last.counts?.servers, last.counts?.servers_added, last.counts?.installations], [3, 3, 6]);
  assert.deepEqual((await observed(world, 'web-01')).observed, { name: 'web-01', fqdn: null, serial: 'SGH1234AB', kind: 'VMware', address: '10.20.0.11', os: { name: 'Microsoft Windows Server 2022 Standard', version: '21H2', build: '20348.4405' } });
  const db = (await observed(world, 'db-01.example.test')).observed;
  assert.deepEqual([db.fqdn, db.serial, db.address, db.os.build, db.rack, db.rack_unit], ['db-01.example.test', null, undefined, '6.1.0-28-amd64', 'R12', '14'], 'two addresses: neither is said to be the one');
  // The workstation nobody has a record of: listed and set aside, its software read for the day a person takes it back.
  assert.equal((await observed(world, 'laptop-7')).state, 'ignored');
  assert.deepEqual((await stored(world)).map(({ host }) => host), ['db-01.example.test', 'db-01.example.test', 'laptop-7', 'web-01', 'web-01', 'web-01']);
  // Only reads, whole tables, none asked for one computer.
  assert.deepEqual(Array.from(glpi.methods), ['GET']);
  assert.ok(!glpi.requests.some((request) => /\/\d+|items_id/.test(request)), glpi.requests.join('\n'));
  // One table each, the software twice (its trash), the session: opened, asked what it sees, closed.
  assert.equal(glpi.requests.length, 19, glpi.requests.join('\n'));
  assert.equal(glpi.requests.at(-1), 'killSession');
}

async function namesWhatTheAgentMarks(world: GlpiWorld) {
  room(world);
  await readGlpi(world);
  const kept = await names(world, 'set_aside');
  assert.ok(kept.includes('bsdutils'), 'a package of the distribution is set aside');
  assert.equal((await softwareNamed(world, 'bsdutils')).reason, 'distribution_package');
  assert.ok(await softwareNamed(world, 'apache2') && !kept.includes('apache2'), 'a real product is not');
  const [xaml, update] = [kept.find((name) => name.startsWith('Microsoft.UI.Xaml')), kept.find((name) => name.startsWith('Update for Windows'))];
  assert.deepEqual([(await softwareNamed(world, xaml!)).reason, (await softwareNamed(world, update!)).reason], ['built_in_app', 'update']);
}

async function secondReadingWritesNothing(world: GlpiWorld) {
  room(world);
  await readGlpi(world);
  const before = await rowsOf(world);
  const { last } = await readGlpi(world);
  assert.deepEqual([last.counts?.added, last.counts?.updated, last.counts?.missing], [0, 0, 0]);
  assert.deepEqual(await rowsOf(world), before);
}

async function pagesMoveWhileRead(world: GlpiWorld) {
  const { glpi } = world;
  const first = glpi.computer('srv-0000', { type: 'VMware' });
  for (let index = 1; index < 2300; index += 1) glpi.computer(`srv-${String(index).padStart(4, '0')}`, { type: 'VMware' });
  // A computer deleted between two pages: the next ones move up, and none is missed.
  let pages = 0;
  glpi.before = (path) => {
    if (path === 'Computer' && (pages += 1) === 2) glpi.remove('Computer', (row) => row.id === first || row.id === first + 5);
  };
  await readGlpi(world);
  const [{ found }] = await world.mg.query(`SELECT count(*)::int AS found FROM asset_external_links WHERE tenant_id = $1 AND source = 'glpi'`, [world.tenantId]);
  assert.equal(found, 2300);
}

async function cutReadingWritesNothing(world: GlpiWorld) {
  const { glpi } = world;
  const { web } = room(world);
  await readGlpi(world);
  const before = await rowsOf(world);
  glpi.remove('Computer', (row) => row.id === web);
  glpi.install(web, 'Notepad++ Team', 'Notepad++', '8.7');
  glpi.before = (path) => (path === 'Item_SoftwareVersion' ? new Response('upstream error', { status: 502, headers: { 'content-type': 'text/plain' } }) : undefined);
  const { last } = await readGlpi(world);
  assert.equal(last.status, 'failure');
  assert.ok(last.error_code && last.finished_at);
  assert.equal(glpi.requests.at(-1), 'killSession', 'the session of GLPI is closed');
  assert.deepEqual(await rowsOf(world), before);
  // Nothing holds the next one back.
  glpi.before = null;
  assert.equal((await readGlpi(world)).last.status, 'success');
}

async function saysWhyItFailed(world: GlpiWorld) {
  const { glpi } = world;
  room(world);
  const code = async () => (await readGlpi(world)).last.error_code;
  glpi.token = 'changed';
  assert.equal(await code(), 'glpi_user_token_invalid');
  glpi.token = 'reader';
  const refusal = (status: number, body: unknown) => (path: string) => (path === 'Software' ? new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }) : undefined);
  glpi.before = refusal(403, ['ERROR_RIGHT_MISSING', "You don't have permission to perform this action."]);
  assert.equal(await code(), 'glpi_inventory_right_missing');
  // A GLPI without these tables.
  glpi.before = refusal(400, ['ERROR_RESOURCE_NOT_FOUND_NOR_COMMONDBTM', 'resource not found']);
  assert.equal(await code(), 'glpi_inventory_unsupported');
  glpi.before = null;
  // The address and the rack are a help: an account that may not read them reads the rest.
  glpi.before = (path) => (path === 'IPAddress' || path === 'Rack' ? new Response(JSON.stringify(['ERROR_RIGHT_MISSING', 'no']), { status: 403 }) : undefined);
  assert.equal(await code(), null);
}

async function whatIsNotSeenIsNotGone(world: GlpiWorld) {
  const { glpi, mg, tenantId } = world;
  const { web, db } = room(world);
  await asset(world, 'web-01', { serial: 'SGH1234AB' });
  await readGlpi(world);
  await unplaced(world, 'db-01.example.test');
  await world.h.controller.apply({}, world.ctx);
  const states = async () => Object.fromEntries((await mg.query(`SELECT external_name AS name, state FROM asset_external_links WHERE tenant_id = $1 AND source = 'glpi'`, [tenantId])).map((row: any) => [row.name, row.state]));
  assert.equal((await states())['web-01'], 'linked');

  const [webRow] = glpi.data.Computer.filter((row) => row.id === web);
  glpi.remove('Computer', (row) => row.id === web);
  for (const [entities, right] of [[false, 1], [true, 0]] as const) {
    Object.assign(glpi, { allEntities: entities, computerRight: right });
    const { last } = await readGlpi(world);
    assert.deepEqual(last.notices, [{ code: 'partial_account' }]);
    assert.equal((await states())['web-01'], 'linked', 'an account that does not see everything declares nothing gone');
  }
  Object.assign(glpi, { allEntities: true, computerRight: 1 });
  assert.deepEqual((await readGlpi(world)).last.notices, []);
  assert.equal((await states())['web-01'], 'missing');

  // No computer at all: an empty answer is not an empty room.
  const all = glpi.data.Computer;
  glpi.data.Computer = [];
  assert.deepEqual((await readGlpi(world)).last.notices, [{ code: 'no_computer' }]);
  assert.equal((await states())['db-01.example.test'], 'ambiguous');
  glpi.data.Computer = [...all, webRow];

  // A software the account does not see: said, and what the machine had stays.
  const before = await stored(world);
  const seen = glpi.data.Software;
  glpi.data.Software = seen.filter((row) => row.name !== 'apache2');
  assert.deepEqual((await readGlpi(world)).last.notices, [{ code: 'hidden_software', count: 1 }]);
  assert.deepEqual((await stored(world)).filter(({ host }) => host.startsWith('db')), before.filter(({ host }) => host.startsWith('db')));
  // In the trash of GLPI it is gone, and nothing is hidden.
  glpi.data.Software = seen.map((row) => (row.name === 'apache2' ? { ...row, is_deleted: 1 } : row));
  assert.deepEqual((await readGlpi(world)).last.notices, []);
  assert.ok(!(await stored(world)).some(({ software }) => software === 'apache2'));
  glpi.data.Software = seen;

  // Not one installation left: an inventory turned off, not as many removals.
  await readGlpi(world);
  const kept = await stored(world);
  glpi.data.Item_SoftwareVersion = [];
  assert.deepEqual((await readGlpi(world)).last.notices, [{ code: 'no_software' }]);
  assert.deepEqual(await stored(world), kept);
  assert.ok(db);
}

async function anotherMachineUnderTheNumber(world: GlpiWorld) {
  const { glpi } = world;
  const { web } = room(world);
  await asset(world, 'web-01', { serial: 'SGH1234AB' });
  await readGlpi(world);
  await world.h.controller.apply({}, world.ctx);
  const row = glpi.data.Computer.find(({ id }) => id === web)!;
  // Renamed, or another board: the same machine.
  row.name = 'web-one';
  await readGlpi(world);
  assert.equal((await observed(world, 'web-one')).state, 'linked');
  Object.assign(row, { name: 'mail-09', serial: 'CZC9988XY' });
  await readGlpi(world);
  const now = await observed(world, 'mail-09');
  assert.deepEqual([now.state, now.proposal.reason], ['ambiguous', 'unknown_server']);
}

async function offUntilAsked(world: GlpiWorld) {
  const { h: { controller }, ctx, glpi, mg, tenantId } = world;
  await controller.saveGlpi({ enabled: false }, ctx);
  await assert.rejects(controller.readGlpi(ctx), (error: any) => error.getResponse().code === 'glpi_inventory_off');
  assert.deepEqual(glpi.requests, []);
  await controller.saveGlpi({ enabled: true, auto_sync: true }, ctx);
  await controller.saveGlpi({ enabled: true, auto_sync: true }, ctx);
  const entries = await mg.query(`SELECT action, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'ai_adapter_configs' ORDER BY created_at DESC, id`, [tenantId]);
  assert.deepEqual(entries[0].after_json, { provider_kind: 'inventory', provider_key: 'glpi', glpi_inventory_enabled: true, glpi_inventory_auto_sync: true });
  assert.equal(entries.length, 3, 'a save that changes nothing leaves no entry');
  // Without a connection it is off, whatever was chosen, and cannot be turned on.
  await mg.query(`UPDATE ai_settings SET glpi_url = NULL WHERE tenant_id = $1`, [tenantId]);
  assert.deepEqual((({ connected, enabled }) => [connected, enabled])(await controller.glpiStatus(ctx)), [false, false]);
  await assert.rejects(controller.saveGlpi({ enabled: true }, ctx), (error: any) => error.getResponse().code === 'glpi_url_missing');
}

async function oneRunAtATime(world: GlpiWorld) {
  const { h: { controller }, ctx, mg, tenantId } = world;
  room(world);
  const { takeTenantRunLock, INVENTORY_RUN } = require('../../common/tenant-run-lock');
  const lock = await takeTenantRunLock(world.h.dataSource, INVENTORY_RUN, tenantId);
  await assert.rejects(controller.readGlpi(ctx), (error: any) => error.getStatus() === 409 && error.getResponse().code === 'glpi_inventory_running');
  // Netbox waits for GLPI too: they are one run.
  assert.deepEqual(await world.h.get('netbox/netbox-sync.service', 'NetboxSyncService').runInBackground(tenantId, 'scheduled'), { status: 'skipped' });
  // A run that was cut leaves its state behind, not its lock: the state says so at once.
  await mg.query(`UPDATE ai_adapter_configs SET metadata_json = metadata_json || '{"sync_state":{"status":"running","trigger":"manual","started_at":"2026-01-01T00:00:00Z"}}' WHERE tenant_id = $1 AND provider_key = 'glpi'`, [tenantId]);
  assert.equal((await controller.glpiStatus(ctx)).last.status, 'running');
  await lock.release();
  assert.deepEqual((({ status, error_code }) => [status, error_code])((await controller.glpiStatus(ctx)).last), ['failure', 'glpi_inventory_interrupted']);
  assert.equal((await readGlpi(world)).last.status, 'success');
}

async function staysInItsTenant(world: GlpiWorld) {
  room(world);
  const other = await glpiWorld(world.h);
  try {
    world.glpi.behind(world.h.get('ai/glpi/glpi.service', 'GlpiService'));
    await readGlpi(world);
    assert.equal((await world.h.controller.servers({ state: 'to_decide' }, other.ctx)).total, 0);
    assert.equal((await other.h.controller.glpiStatus(other.ctx)).last.status, 'never');
    assert.ok(await serverNamed(world, 'web-01'));
  } finally { await other.runner.release(); }
}

/** The reading ends between the two looks of the status: its state, then its lock. It was not cut. */
async function endsWhileAsked(world: GlpiWorld) {
  room(world);
  const { h: { controller }, ctx, mg, tenantId } = world;
  await readGlpi(world);
  const state = (status: string) => mg.query(`UPDATE ai_adapter_configs SET metadata_json = jsonb_set(metadata_json, '{sync_state,status}', to_jsonb($2::text)) WHERE tenant_id = $1 AND provider_kind = 'inventory' AND provider_key = 'glpi'`, [tenantId, status]);
  await state('running');
  const manager = Object.create(ctx.manager as object, { query: { value: async (sql: string, params?: unknown[]) => {
    if (sql.includes('pg_locks')) await state('success');
    return ctx.manager!.query(sql, params);
  } } });
  const { last } = await controller.glpiStatus({ ...ctx, manager });
  assert.deepEqual([last.status, last.error_code], ['success', null]);
}

async function writesNoMail(world: GlpiWorld) {
  room(world);
  await readGlpi(world);
  const tables: Array<{ name: string }> = await world.mg.query(
    `SELECT table_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'tenant_id' AND table_name ~ 'mail|notification' ORDER BY 1`);
  assert.ok(tables.length > 0);
  for (const { name } of tables) assert.equal((await world.mg.query(`SELECT count(*)::int AS n FROM ${name} WHERE tenant_id = $1`, [world.tenantId]))[0].n, 0, name);
}

void runGlpiSpec('inventory-glpi', [
  readsWholeTables, namesWhatTheAgentMarks, secondReadingWritesNothing, pagesMoveWhileRead, cutReadingWritesNothing, saysWhyItFailed, whatIsNotSeenIsNotGone, anotherMachineUnderTheNumber, offUntilAsked, oneRunAtATime, endsWhileAsked, staysInItsTenant, writesNoMail,
]);
