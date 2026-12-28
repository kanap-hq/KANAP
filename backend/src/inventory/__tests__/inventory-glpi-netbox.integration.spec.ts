// @database-spec
import * as assert from 'node:assert/strict';
import { normalizeNetboxVirtualMachine } from '../../netbox/netbox-mapper';
import { NetboxApiError } from '../../netbox/netbox.types';
import { readGlpi, runGlpiSpec, type GlpiWorld } from './glpi.fixtures';
import { asset, createHere, decideServer, linksOf, rowsOf, serverNamed } from './inventory.fixtures';

// Netbox and GLPI on the same servers, each with its real service on a simulated server: who says what,
// and that they never answer each other. Every case of the table of `doc/architecture.md`.

const NETBOX = 'https://netbox.example.test';
type Machine = { id: number; name: string; platform?: string; serial?: string; ip?: string };
type Both = GlpiWorld & { machines: Machine[]; /** The Netbox that is read now. */ address: string; places: Array<{ id: string; name: string }>; netbox: () => Promise<any> };

/** Netbox connected too, its virtual machines given by `machines`. */
async function withNetbox(world: GlpiWorld, machines: Machine[] = []): Promise<Both> {
  const { h, mg, tenantId, locationId } = world;
  const cipher = h.get('ai/ai-secret-cipher.service', 'AiSecretCipherService');
  await mg.query(
    `INSERT INTO ai_adapter_configs (tenant_id, provider_kind, provider_key, implementation, environment, enabled, base_url, credential_ref_json, live_test_safety, metadata_json)
     VALUES ($1, 'inventory', 'netbox', 'netbox', 'production', true, $2, $3::jsonb, 'mock_only', $4::jsonb)`,
    [tenantId, NETBOX, JSON.stringify({ kind: 'encrypted', ciphertext: cipher.encrypt('t'), material_shape: 'api_token' }), JSON.stringify({ role_map: { 'kanap:virtual-machines': 'virtual_machine' }, site_map: { lorient: locationId }, os_map: { 'ubuntu-22': 'Ubuntu 22.04' } })],
  );
  const sync = h.get('netbox/netbox-sync.service', 'NetboxSyncService');
  const list = { listDevices: async () => ({ objects: [], complete: true }), listLocations: async () => ({ complete: true, locations: (world as Both).places.map((place) => ({ ...place, description: null, parentId: null, siteSlug: 'lorient', url: `${(world as Both).address}/dcim/locations/${place.id}/` })) }), listVirtualMachines: async () => ({ complete: true, objects: (world as Both).machines.map((vm) => normalizeNetboxVirtualMachine({
    id: vm.id, name: vm.name, status: { value: 'active' }, site: { slug: 'lorient', name: 'Lorient' }, serial: vm.serial, primary_ip4: vm.ip ? { address: `${vm.ip}/24` } : null, platform: vm.platform ? { slug: vm.platform, name: vm.platform } : null,
  }, (world as Both).address)) }) };
  Object.assign(sync.client, list);
  const both: Both = Object.assign(world as Both, {
    machines, address: NETBOX, places: [],
    netbox: async () => {
      const result = await sync.runInBackground(tenantId, 'scheduled');
      assert.equal(result.status, 'success', JSON.stringify(result));
      return result.counts;
    },
  });
  await technologyOf(both, 'Ubuntu', ['22.04', '24.04']);
  return both;
}

async function technologyOf({ mg, tenantId }: GlpiWorld, name: string, versions: string[]) {
  const [{ id }] = await mg.query(`INSERT INTO technologies (tenant_id, item_number, name, family) VALUES ($1, 7001, $2, 'operating_system') RETURNING id`, [tenantId, name]);
  for (const label of versions) await mg.query(`INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, $3)`, [tenantId, id, label]);
}

const apply = (world: GlpiWorld, body = {}) => world.h.controller.apply(body, world.ctx);
const systemOf = async (world: GlpiWorld, assetId: string) => { const os = (await linksOf(world, assetId)).find((link) => link.os); return os ? [`${os.technology} ${os.version}`, os.number, os.source] : null; };
const recordOf = async ({ mg, tenantId }: GlpiWorld, assetId: string) => (await mg.query(
  `SELECT a.name, a.hostname, a.ip_addresses->0->>'ip' AS ip, h.serial_number, h.rack_location, h.rack_unit FROM assets a LEFT JOIN asset_hardware_info h ON h.asset_id = a.id WHERE a.tenant_id = $1 AND a.id = $2`, [tenantId, assetId]))[0];
const assetNamed = async ({ mg, tenantId }: GlpiWorld, name: string): Promise<string> => (await mg.query(`SELECT id FROM assets WHERE tenant_id = $1 AND lower(name) = lower($2)`, [tenantId, name]))[0].id;
const messageOf = async ({ mg, tenantId }: GlpiWorld) => (await mg.query(`SELECT message_code AS code, message_params AS params FROM asset_external_links WHERE tenant_id = $1 AND source = 'netbox'`, [tenantId]))[0];
const differences = async (world: GlpiWorld) => (await world.h.controller.differences({ limit: 200 }, world.ctx)).items.map((row: any) => [row.kind, row.recorded?.version ?? null, row.read?.version ?? null, row.in_netbox ?? false]);
const pageOf = async (world: GlpiWorld, assetId: string) => Object.fromEntries((await world.h.get('assets/services', 'AssetsService').get(assetId, { manager: world.mg, tenantId: world.tenantId })).external_links.map((link: any) => [link.source, link.differs]));
/** Everything a pass could write: the records and their history. Netbox marks its own rows as seen, whatever it finds. */
const written = async (world: GlpiWorld) => {
  const { asset_external_links: _, ...rows } = await rowsOf(world);
  const [history] = await world.mg.query(`SELECT count(*)::int AS entries FROM audit_log WHERE tenant_id = $1 AND NOT (table_name = 'software_inventory' AND action = 'read')`, [world.tenantId]);
  const machines = await world.mg.query(`SELECT source, external_id, state, asset_id, message_code, message_params, managed_fields, proposal, observed FROM asset_external_links WHERE tenant_id = $1 ORDER BY 1, 2`, [world.tenantId]);
  return { rows, history, machines };
};

const VM: Machine = { id: 41, name: 'app-01', platform: 'ubuntu-22', serial: undefined, ip: '10.30.0.5' };
function inGlpi({ glpi }: GlpiWorld): number {
  const id = glpi.computer('APP-01', { serial: 'QK77XZ12', type: 'QEMU', os: ['Ubuntu 24.04.4 LTS', '24.04.4 LTS (Noble Numbat)', undefined, '6.8.0-90-generic'], addresses: ['10.99.0.5'] });
  glpi.add('Item_Rack', { racks_id: glpi.add('Rack', { name: 'R7', is_deleted: 0 }), itemtype: 'Computer', items_id: id, position: 3 });
  glpi.install(id, 'Ubuntu', 'apache2', '2.4.58-1ubuntu8.6');
  return id;
}

async function eachSaysItsPart(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }]);
  inGlpi(world);
  await both.netbox();
  const app = await assetNamed(world, 'app-01');
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', null, 'netbox']);
  await readGlpi(world);
  // Waiting for a person: nothing was written.
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', null, 'netbox']);
  assert.equal((await serverNamed(world, 'APP-01')).asset.id, app);
  const report: any = await apply(world);
  assert.deepEqual([report.operating_systems.written, report.completed.servers], [1, 0]);
  // The operating system and the software are GLPI's; the name, the address and the rack are Netbox's.
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 24.04', '24.04.4', 'agent:glpi']);
  assert.deepEqual(await recordOf(world, app), { name: 'app-01', hostname: 'app-01', ip: '10.30.0.5', serial_number: null, rack_location: null, rack_unit: null });

  // From the third pass on, nobody writes anything.
  await both.netbox();
  const { code, params } = await messageOf(world);
  assert.deepEqual([code, params], ['os_held_by_glpi', { netbox_os: 'Ubuntu 22.04', glpi_os: 'Ubuntu 24.04' }]);
  const before = await written(world);
  for (const pass of [() => readGlpi(world), () => apply(world), both.netbox, () => readGlpi(world), () => apply(world), both.netbox]) {
    await pass();
    assert.deepEqual(await written(world), before);
  }
  // Both values, in the lists and on the record.
  const shown = await differences(world);
  assert.deepEqual(shown.filter(([kind]) => kind !== 'link_removed'), [['address_differs', '10.30.0.5', '10.99.0.5', false], ['operating_system_netbox', 'Ubuntu 24.04', 'Ubuntu 22.04', false]]);
  assert.deepEqual((await world.h.controller.differences({ limit: 200 }, world.ctx)).items.filter(({ kind }) => ['address_differs', 'operating_system_netbox'].includes(kind)).map(({ can_take }) => can_take), [false, false], 'what Netbox says of it is settled there');
  assert.deepEqual(await pageOf(world, app), { glpi: [{ field: 'address', recorded: '10.30.0.5', read: '10.99.0.5' }], netbox: [{ field: 'operating_system', recorded: 'Ubuntu 24.04', read: 'Ubuntu 22.04' }] });
}

async function anUpgradeStaysGlpis(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }]);
  const id = inGlpi(world);
  await both.netbox();
  await readGlpi(world);
  await apply(world);
  const app = await assetNamed(world, 'app-01');
  // Netbox renames the server and moves its address: its part. The operating system does not follow.
  Object.assign(both.machines[0], { name: 'app-01-new', ip: '10.30.0.6' });
  await both.netbox();
  assert.deepEqual((({ name, ip }) => [name, ip])(await recordOf(world, app)), ['app-01-new', '10.30.0.6']);
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 24.04', '24.04.4', 'agent:glpi']);
  world.glpi.system(id, ['Ubuntu 22.04.5 LTS', '22.04.5 LTS (Jammy Jellyfish)']);
  await readGlpi(world);
  await apply(world);
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', '22.04.5', 'agent:glpi']);
  // They agree now: nothing more to say.
  assert.ok(!(await differences(world)).some(([kind]) => kind === 'operating_system_netbox'));
  await both.netbox();
  assert.equal((await messageOf(world)).code, null);
}

/** Netbox's `Ubuntu 22.04` and the record's `Ubuntu 22.04 LTS` are one branch of the catalog, both versions being there. */
async function oneSystemTwoLabels(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }]);
  const { mg, tenantId } = world;
  const [{ id: lts }] = await mg.query(`INSERT INTO technology_versions (tenant_id, technology_id, label) SELECT $1, id, '22.04 LTS' FROM technologies WHERE tenant_id = $1 AND name = 'Ubuntu' RETURNING id`, [tenantId]);
  await both.netbox();
  const app = await assetNamed(world, 'app-01');
  await mg.query(`UPDATE asset_technologies SET technology_version_id = $3 WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`, [tenantId, app, lts]);
  const id = inGlpi(world);
  world.glpi.system(id, ['Ubuntu 22.04.5 LTS', '22.04.5 LTS (Jammy Jellyfish)']);
  assert.equal((await both.netbox()).update, 0, 'Netbox has nothing to change');
  await readGlpi(world);
  await apply(world);
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04 LTS', '22.04.5', 'agent:glpi'], 'GLPI brings its number, on the version the record has');
  assert.equal((await both.netbox()).update, 0);
  assert.equal((await messageOf(world)).code, null);
  assert.ok(!(await differences(world)).some(([kind]) => /^operating_system/.test(String(kind))));
  assert.ok(!Object.values(await pageOf(world, app)).flat().some((row: any) => row?.field === 'operating_system'));
}

async function glpiUnplugged(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }]);
  const { h: { controller }, ctx } = world;
  const id = inGlpi(world);
  await both.netbox();
  await readGlpi(world);
  await apply(world);
  const app = await assetNamed(world, 'app-01');
  await controller.saveGlpi({ enabled: false }, ctx);
  await both.netbox();
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', null, 'netbox']);
  assert.deepEqual(await messageOf(world), { code: 'os_taken_from_glpi', params: { netbox_os: 'Ubuntu 22.04', glpi_os: 'Ubuntu 24.04' } });
  await both.netbox();
  assert.equal((await messageOf(world)).code, null, 'said once');
  // What GLPI said before takes nothing back: they would write over each other for ever.
  const kept = await written(world);
  for (const pass of [() => apply(world), both.netbox, () => apply(world), both.netbox]) {
    await pass();
    assert.deepEqual(await written(world), kept);
  }
  // Plugged again, GLPI takes it back when it is applied.
  await controller.saveGlpi({ enabled: true }, ctx);
  await readGlpi(world);
  await apply(world);
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 24.04', '24.04.4', 'agent:glpi']);
  // A server GLPI lists no more is no longer its to say either.
  world.glpi.computer('other', { type: 'QEMU' });
  world.glpi.remove('Computer', (row) => row.id === id);
  await readGlpi(world);
  await both.netbox();
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', null, 'netbox']);
}

/** Turned on, and not answering for a week: Netbox says the operating system again. */
async function glpiSilentForAWeek(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }]);
  inGlpi(world);
  await both.netbox();
  await readGlpi(world);
  await apply(world);
  const app = await assetNamed(world, 'app-01');
  const readLast = (days: number) => world.mg.query(`UPDATE ai_adapter_configs SET metadata_json = metadata_json || jsonb_build_object('last_success_at', now() - make_interval(days => $2)) WHERE tenant_id = $1 AND provider_key = 'glpi'`, [world.tenantId, days]);
  await readLast(6);
  world.glpi.token = 'revoked';
  assert.equal((await readGlpi(world)).last.status, 'failure');
  await both.netbox();
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 24.04', '24.04.4', 'agent:glpi']);
  await readLast(8);
  await both.netbox();
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', null, 'netbox']);
  await apply(world);
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', null, 'netbox']);
  world.glpi.token = 'reader';
  await readGlpi(world);
  await apply(world);
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 24.04', '24.04.4', 'agent:glpi']);
}

/** Netbox turned off keeps nothing for itself: GLPI fills what is empty. */
async function netboxUnplugged(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM, ip: undefined }]);
  await both.netbox();
  const app = await assetNamed(world, 'app-01');
  inGlpi(world);
  await readGlpi(world);
  await apply(world);
  assert.deepEqual((({ ip, rack_location }) => [ip, rack_location])(await recordOf(world, app)), [null, null]);
  await world.mg.query(`UPDATE ai_adapter_configs SET enabled = false WHERE tenant_id = $1 AND provider_key = 'netbox'`, [world.tenantId]);
  assert.equal((await world.h.controller.summary(world.ctx)).servers_to_update, 1);
  await apply(world);
  assert.deepEqual((({ ip, rack_location, serial_number }) => [ip, rack_location, serial_number])(await recordOf(world, app)), ['10.99.0.5', 'R7', 'QK77XZ12']);
}

/** Another Netbox at another address gives its numbers to other machines, and other rooms. */
async function netboxElsewhere(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }, { id: 42, name: 'db-01' }, { id: 43, name: 'gone-01' }]);
  const { mg, tenantId, locationId } = world;
  both.places.push({ id: '7', name: 'Room A' });
  await mg.query(`INSERT INTO location_sub_items (tenant_id, location_id, name, display_order, external_source, external_id, external_url) VALUES ($1, $2, 'Room A', 1, 'netbox', '7', $3)`, [tenantId, locationId, `${NETBOX}/dcim/locations/7/`]);
  await both.netbox();
  const [app, db, gone] = [await assetNamed(world, 'app-01'), await assetNamed(world, 'db-01'), await assetNamed(world, 'gone-01')];
  both.address = 'https://other-netbox.example.test';
  await mg.query(`UPDATE ai_adapter_configs SET base_url = $2 WHERE tenant_id = $1 AND provider_key = 'netbox'`, [tenantId, both.address]);
  // 41 and 42 are others there; the first server is under 50, the second keeps its number, the third is nowhere.
  both.machines.splice(0, 3, { id: 41, name: 'mail-09', ip: '10.30.0.77' }, { id: 42, name: 'DB-01' }, { id: 50, name: 'app-01', ip: '10.30.0.5' }, { id: 43, name: 'proxy-02' });
  both.places[0].name = 'Room Z';
  const { create } = await both.netbox();
  assert.equal(create, 2, 'the two machines nobody knew');
  assert.deepEqual((({ name, ip }) => [name, ip])(await recordOf(world, app)), ['app-01', '10.30.0.5']);
  assert.equal((await recordOf(world, gone)).name, 'gone-01');
  const links = await mg.query(`SELECT external_id AS id, asset_id, state FROM asset_external_links WHERE tenant_id = $1 AND source = 'netbox' AND asset_id = ANY($2::uuid[]) ORDER BY external_id`, [tenantId, [app, db, gone]]);
  assert.deepEqual(links, [{ id: '42', asset_id: db, state: 'linked' }, { id: '50', asset_id: app, state: 'linked' }]);
  const rooms = await mg.query(`SELECT name, external_id AS id FROM location_sub_items WHERE tenant_id = $1`, [tenantId]);
  assert.deepEqual(rooms, [{ name: 'Room A', id: null }], 'a room keeps its name: the number is another room there');
  const [freed] = await mg.query(`SELECT before_json->>'external_id' AS id, after_json->>'external_id' AS now, source_ref FROM audit_log WHERE tenant_id = $1 AND table_name = 'location_sub_items'`, [tenantId]);
  assert.deepEqual(freed, { id: '7', now: null, source_ref: 'netbox' });
  const settled = await written(world);
  await both.netbox();
  assert.deepEqual(await written(world), settled);
}

/** A Netbox that never ends: its rooms, a help, do not turn the end of the time into a run without rooms. */
async function netboxTooSlow(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }]);
  await both.netbox();
  both.machines[0].name = 'renamed';
  const sync = world.h.get('netbox/netbox-sync.service', 'NetboxSyncService');
  const { listLocations } = sync.client;
  let left = 0;
  sync.client.listLocations = async (connection: { until: number }) => { left = connection.until - Date.now(); throw new NetboxApiError('reading_too_long', 'x'); };
  const before = await rowsOf(world);
  const result = await sync.runInBackground(world.tenantId, 'scheduled');
  sync.client.listLocations = listLocations;
  assert.ok(left > 19 * 60_000 && left <= 20 * 60_000, `${left} ms left`);
  assert.equal(result.status, 'failure');
  assert.deepEqual(await rowsOf(world), before);
  const [{ code }] = await world.mg.query(`SELECT metadata_json->'sync_state'->>'error_code' AS code FROM ai_adapter_configs WHERE tenant_id = $1 AND provider_key = 'netbox'`, [world.tenantId]);
  assert.equal(code, 'netbox_reading_too_long');
}

async function aPersonsWordStays(world: GlpiWorld) {
  await withNetbox(world);
  const { h, mg, tenantId, userId } = world;
  inGlpi(world);
  const app = await asset(world, 'app-01', { serial: 'QK77XZ12' });
  const assets = h.get('assets/services', 'AssetsService');
  await assets.update(app, { operating_system: 'Ubuntu 22.04', hostname: 'typed-by-hand', ip_addresses: [{ type: 'host', ip: '10.1.1.1', subnet_cidr: null }] }, tenantId, userId, { manager: mg, tenantId });
  await readGlpi(world);
  const before = await recordOf(world, app);
  await apply(world);
  assert.deepEqual((await systemOf(world, app))?.slice(0, 2), ['Ubuntu 22.04', null]);
  assert.ok(!(await systemOf(world, app))![2]!.startsWith('agent'));
  assert.deepEqual(await recordOf(world, app), { ...before, rack_location: 'R7', rack_unit: '3' });
  const kinds = (await differences(world)).map(([kind]) => kind);
  assert.ok(kinds.includes('operating_system_differs') && kinds.includes('address_differs'), kinds.join());
}

async function glpiAloneFillsTheVoids(world: GlpiWorld) {
  const { h, mg, tenantId, userId } = world;
  inGlpi(world);
  const app = await asset(world, 'app-01');
  await readGlpi(world);
  const preview: any = await h.controller.preview({}, world.ctx);
  assert.deepEqual([preview.completed.servers, preview.completed.items[0].fields.sort()], [1, ['address', 'hostname', 'rack_location', 'rack_unit', 'serial_number']]);
  await apply(world);
  assert.deepEqual(await recordOf(world, app), { name: 'app-01', hostname: 'APP-01', ip: '10.99.0.5', serial_number: 'QK77XZ12', rack_location: 'R7', rack_unit: '3' });
  const before = await rowsOf(world);
  await readGlpi(world);
  await apply(world);
  assert.deepEqual(await rowsOf(world), before);
  // What a person takes off stays off.
  const assets = h.get('assets/services', 'AssetsService');
  await assets.update(app, { ip_addresses: [] }, tenantId, userId, { manager: mg, tenantId });
  await readGlpi(world);
  await apply(world);
  assert.equal((await recordOf(world, app)).ip, null);
}

async function anAddressAlreadyTaken(world: GlpiWorld) {
  const { h, mg, tenantId, userId } = world;
  inGlpi(world);
  const other = await asset(world, 'old-gateway');
  const settings = h.get('it-ops-settings/it-ops-settings.service', 'ItOpsSettingsService');
  const { networkSegments } = await settings.getSettings(tenantId, { manager: mg });
  await settings.updateSettings(tenantId, { subnets: [{ location_id: world.locationId, cidr: '10.99.0.0/24', vlan_number: null, network_zone: networkSegments[0].code, description: null }] }, { manager: mg });
  await h.get('assets/services', 'AssetsService').update(other, { ip_addresses: [{ type: 'host', ip: '10.99.0.5', subnet_cidr: '10.99.0.0/24' }] }, tenantId, userId, { manager: mg, tenantId });
  const app = await asset(world, 'app-01');
  await readGlpi(world);
  const report: any = await apply(world);
  assert.equal(report.refused.total, 0, 'no question for anybody');
  assert.deepEqual((({ ip, serial_number }) => [ip, serial_number])(await recordOf(world, app)), [null, 'QK77XZ12']);
  assert.equal((await apply(world) as any).id, null, 'not tried again');
}

async function oneRecordTwoLinks(world: GlpiWorld) {
  const both = await withNetbox(world);
  inGlpi(world);
  await readGlpi(world);
  // Netbox is connected and does not know it: said with the proposal.
  assert.equal((await serverNamed(world, 'APP-01')).netbox, 'unknown');
  await decideServer(world, 'APP-01', createHere(world));
  await apply(world);
  const app = await assetNamed(world, 'APP-01');
  assert.deepEqual((({ ip, rack_location }) => [ip, rack_location])(await recordOf(world, app)), ['10.99.0.5', 'R7'], 'a new record is filled at once');
  // Netbox brings it later: the same record, a link for each, and its place is Netbox's from now on.
  both.machines.push({ ...VM });
  assert.deepEqual((({ create, update }) => [create, update])(await both.netbox()), [0, 1]);
  assert.equal(await assetNamed(world, 'app-01'), app);
  assert.equal((await recordOf(world, app)).ip, '10.30.0.5');
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 24.04', '24.04.4', 'agent:glpi']);
  assert.equal((await serverNamed(world, 'APP-01')).netbox, 'seen');
  assert.deepEqual(Object.keys(await pageOf(world, app)).sort(), ['glpi', 'netbox']);
  const before = await written(world);
  await readGlpi(world);
  await apply(world);
  await both.netbox();
  assert.deepEqual(await written(world), before);
}

async function goneFromOneOnly(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }, { id: 42, name: 'keeps-the-list', ip: '10.30.0.9' }]);
  const { h, mg, tenantId, ctx, userId } = world;
  const sync = h.get('netbox/netbox-sync.service', 'NetboxSyncService');
  const id = inGlpi(world);
  world.glpi.computer('stays', { type: 'QEMU' });
  await both.netbox();
  await readGlpi(world);
  await apply(world);
  const computers = world.glpi.data.Computer;

  world.glpi.remove('Computer', (row) => row.id === id);
  await readGlpi(world);
  assert.equal((await serverNamed(world, 'APP-01')).netbox, 'seen');
  assert.deepEqual((await differences(world)).filter(([kind]) => kind === 'server_missing'), [['server_missing', null, null, true]]);
  world.glpi.data.Computer = computers;
  await readGlpi(world);

  both.machines.shift();
  await both.netbox();
  const missing = async () => (await sync.listRecords(mg, tenantId, { state: 'missing' })).items[0];
  const record = await missing();
  assert.deepEqual([record.seen_by_glpi, record.message.code], [true, 'missing_seen_by_glpi']);
  await assert.rejects(sync.retireAsset(mg, tenantId, record.id, userId), (error: any) => error.getResponse().code === 'netbox_asset_seen_by_glpi');
  assert.equal((await serverNamed(world, 'APP-01')).netbox, 'missing');
  // Nobody sees it any more: a person may retire it.
  await h.controller.saveGlpi({ enabled: false }, ctx);
  assert.deepEqual((({ seen_by_glpi, message }) => [seen_by_glpi, message.code])(await missing()), [false, 'missing_from_netbox']);
  assert.equal((await sync.retireAsset(mg, tenantId, record.id, userId)).asset.status, 'retired');
}

/** An object gone from Netbox: its asset is retired by the next run, or kept until the object comes back. */
async function retiredOrKept(world: GlpiWorld) {
  const vm = (id: number, name: string) => ({ id, name, ip: `10.30.0.${id}` });
  const both = await withNetbox(world, [vm(51, 'leaves'), vm(52, 'kept'), vm(53, 'stays'), vm(54, 'returns')]);
  const { h, mg, tenantId, userId } = world;
  const sync = h.get('netbox/netbox-sync.service', 'NetboxSyncService');
  await both.netbox();
  const all = both.machines.splice(0);
  both.machines.push(all[2]);
  const { missing } = await sync.preview(mg, tenantId, {});
  assert.deepEqual(missing.map((row: any) => [row.external_name, row.state, row.kept]), [['kept', 'linked', false], ['leaves', 'linked', false], ['returns', 'linked', false]]);
  const idOf = (name: string) => missing.find((row: any) => row.external_name === name).id;
  assert.equal((await sync.keepRecord(mg, tenantId, idOf('kept'), true)).kept, true);
  // Answered on the preview, before any run said the object is gone; one is back meanwhile.
  both.machines.push(all[3]);
  const { counts } = await sync.executeRun(tenantId, [], new Set(), { ids: [idOf('leaves'), idOf('returns')], userId });
  assert.deepEqual([counts.retired, counts.error], [1, 1]);
  const status = async (name: string) => (await mg.query(`SELECT status, (SELECT l.user_id FROM audit_log l WHERE l.tenant_id = a.tenant_id AND l.record_id = a.id AND l.action = 'update' ORDER BY l.created_at DESC LIMIT 1) AS by FROM assets a WHERE tenant_id = $1 AND name = $2`, [tenantId, name]))[0];
  assert.deepEqual([await status('leaves'), (await status('kept')).status === 'retired', (await status('returns')).status === 'retired'], [{ status: 'retired', by: userId }, false, false]);
  const open = async () => [(await sync.getStatus(mg, tenantId)).records.missing, ...await Promise.all(['false', 'true'].map(async (kept) => (await sync.listRecords(mg, tenantId, { state: 'missing', kept })).total))];
  assert.deepEqual(await open(), [0, 0, 1], 'nothing left to answer');
  await sync.keepRecord(mg, tenantId, idOf('kept'), false);
  assert.deepEqual(await open(), [1, 1, 0]);
  await sync.keepRecord(mg, tenantId, idOf('kept'), true);
  // Back, then gone again: asked again.
  both.machines.push(all[1]);
  await both.netbox();
  both.machines.pop();
  await both.netbox();
  assert.deepEqual(await open(), [1, 1, 0]);
  await assert.rejects(sync.startManualRun(mg, tenantId, { retire: ['x'] }), /could not be read/);
}

/** Said gone by a run, then in use again: Netbox lists the object, or another object has the asset. Neither a question nor to retire. */
async function inUseAgain(world: GlpiWorld) {
  const vm = (id: number, name: string) => ({ id, name, ip: `10.30.0.${id}` });
  const both = await withNetbox(world, [vm(61, 'returns'), vm(62, 'rebuilt'), vm(63, 'leaves'), vm(64, 'stays')]);
  const { h, mg, tenantId, userId } = world;
  const sync = h.get('netbox/netbox-sync.service', 'NetboxSyncService');
  await both.netbox();
  const all = both.machines.splice(0);
  both.machines.push(all[3]);
  await both.netbox();
  const { items } = await sync.listRecords(mg, tenantId, { state: 'missing', kept: 'false' });
  assert.equal(items.length, 3);
  const idOf = (name: string) => items.find((row: any) => row.external_name === name).id;
  both.machines.push(all[0], vm(72, 'rebuilt'));
  const { back, missing } = await sync.preview(mg, tenantId, {});
  assert.deepEqual([back, missing], [[idOf('returns'), idOf('rebuilt')].sort(), []]);
  const { counts } = await sync.executeRun(tenantId, [], null, { ids: items.map(({ id }: any) => id), userId });
  assert.deepEqual([counts.retired, counts.error], [1, 2]);
  const statuses = await mg.query(`SELECT name FROM assets WHERE tenant_id = $1 AND status = 'retired'`, [tenantId]);
  assert.deepEqual(statuses, [{ name: 'leaves' }]);
}

/** What a person keeps is not asked again at the next run, and a record kept before any run said it is gone is among the kept. */
async function keptThroughRuns(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }, { id: 42, name: 'app-02', ip: '10.30.0.6' }]);
  inGlpi(world);
  await both.netbox();
  await readGlpi(world);
  await apply(world);
  await both.netbox();
  const { controller } = world.h;
  const held = async () => (await controller.differences({ kind: 'operating_system_netbox' }, world.ctx)).items;
  const [{ key, value }] = await held();
  assert.equal((await controller.answerDifferences({ keys: [key], answer: 'keep', values: { [key]: value } }, world.ctx)).updated, 1);
  await both.netbox();
  await both.netbox();
  assert.deepEqual((await held()).map(({ answer }: any) => answer), ['keep']);
  const sync = world.h.get('netbox/netbox-sync.service', 'NetboxSyncService');
  both.machines.pop();
  const { missing: [gone] } = await sync.preview(world.mg, world.tenantId, {});
  await sync.keepRecord(world.mg, world.tenantId, gone.id, true);
  assert.deepEqual((await sync.listRecords(world.mg, world.tenantId, { state: 'missing', kept: 'true' })).items.map(({ id }: any) => id), [gone.id]);
}

/** A file that leaves out a server GLPI still reads: there is nothing to retire. */
async function aFileAndGlpi(world: GlpiWorld) {
  inGlpi(world);
  await readGlpi(world);
  await apply(world, {});
  const servers = (await world.h.controller.servers({}, world.ctx)).items;
  if (servers.some(({ state }: any) => state !== 'applied')) { await world.h.controller.decideServers({ ids: servers.map(({ id }: any) => id), decision: { action: 'create' } }, world.ctx); await apply(world); }
  const { h, mg, tenantId, userId, ctx } = world;
  const file = (...names: string[]) => h.reading.read('file', names.map((name) => ({ host: { external_id: name, name }, os: { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' }, software: [] })), { manager: mg, tenantId, userId }, { complete: true });
  await file('app-01', 'app-09');
  await apply(world);
  await file('app-09');
  const gone = async () => (await h.controller.differences({ kind: 'server_missing' }, ctx)).items.map((row: any) => [row.server.name, row.in_glpi ?? false, row.can_take]);
  assert.deepEqual(await gone(), [['app-01', true, false]]);
  await h.controller.saveGlpi({ enabled: false }, ctx);
  assert.deepEqual(await gone(), [['app-01', false, true]]);
}

async function aFileNeverTakesNetboxs(world: GlpiWorld) {
  const both = await withNetbox(world, [{ ...VM }]);
  await both.netbox();
  const { h, mg, tenantId, userId } = world;
  await h.reading.read('file', [{ host: { external_id: 'app-01', name: 'app-01' }, os: { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' }, software: [] }], { manager: mg, tenantId, userId }, { complete: true });
  await apply(world);
  const app = await assetNamed(world, 'app-01');
  assert.deepEqual(await systemOf(world, app), ['Ubuntu 22.04', null, 'netbox']);
  assert.equal((await serverNamed(world, 'app-01')).netbox, 'seen');
}

void runGlpiSpec('inventory-glpi-netbox', [
  eachSaysItsPart, anUpgradeStaysGlpis, oneSystemTwoLabels, glpiUnplugged, glpiSilentForAWeek, netboxUnplugged, netboxElsewhere, netboxTooSlow, aPersonsWordStays, glpiAloneFillsTheVoids, anAddressAlreadyTaken, oneRecordTwoLinks, goneFromOneOnly, retiredOrKept, inUseAgain, keptThroughRuns, aFileAndGlpi, aFileNeverTakesNetboxs,
]);
