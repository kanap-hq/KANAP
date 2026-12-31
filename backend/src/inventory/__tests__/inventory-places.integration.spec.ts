// @database-spec
import * as assert from 'node:assert/strict';
import { readGlpi, runGlpiSpec, type GlpiWorld } from './glpi.fixtures';
import { apply, asset, contextOf, host, id, PROD, read, rowsOf, serverNamed } from './inventory.fixtures';

// Where the servers are: the place an inventory gives, the site it is, and the question when nobody has said it.

const RIGHTS = { infrastructure: 'admin', applications: 'admin', locations: 'member' };
const withSites = (world: GlpiWorld) => contextOf(world.mg, world.tenantId, world.userId, RIGHTS);
const site = ({ mg, tenantId }: GlpiWorld, name: string) => id(mg, `INSERT INTO locations (tenant_id, name, hosting_type, location_reference) VALUES ($1, $2::text, 'on_prem', 'LOC-' || md5($2::text))`, [tenantId, name]);
const standing = (world: GlpiWorld, name: string, place: string | null, row: Record<string, unknown> = {}) => world.glpi.computer(name, { type: 'VMware', serial: `SN${name.replace(/\W/g, '').toUpperCase()}Q7`, row: { locations_id: place ? world.glpi.place(place) : 0, ...row } });
const server = (world: GlpiWorld, name: string): Promise<any> => serverNamed(world, name);
const places = async (world: GlpiWorld, source = 'glpi') => (await world.h.controller.places(source, world.ctx)).items as any[];
const answer = (world: GlpiWorld, place: string, given: Record<string, unknown> | null, ctx = withSites(world)) => world.h.controller.answerPlace({ place, site: given }, ctx);
const siteOf = async ({ mg, tenantId }: GlpiWorld, name: string): Promise<string> => (await mg.query(`SELECT l.name FROM assets a JOIN locations l ON l.id = a.location_id WHERE a.tenant_id = $1 AND a.name = $2`, [tenantId, name]))[0].name;
const differences = async (world: GlpiWorld) => (await world.h.controller.differences({ kind: 'location_differs' }, world.ctx)).items;

/** Each request has its own transaction here: a refused one leaves nothing. */
const refused = (run: () => Promise<unknown>, status: number) => assert.rejects(run, (error: any) => error.status === status);

/** The site of the same name, from the room up to the country; the deepest one counts. */
async function findsTheSiteByItsName(world: GlpiWorld) {
  const [france, lyon] = [await site(world, 'France'), await site(world, ' LYON ')];
  standing(world, 'lyon-01', 'France > Lyon > Room 2');
  standing(world, 'metz-01', 'France > Metz');
  standing(world, 'none-01', null);
  await readGlpi(world);
  assert.deepEqual([(await server(world, 'lyon-01')).proposal.asset.location_id, (await server(world, 'metz-01')).proposal.asset.location_id], [lyon, france]);
  // Nothing said by GLPI: the default of the workspace, and the screen knows it.
  const none = await server(world, 'none-01');
  assert.deepEqual([none.state, none.place, !!none.proposal.asset.location_id], ['ready', null, true]);
  assert.deepEqual((await places(world)).map(({ place, servers, asked, site: found }) => [place, servers, asked, found.name.trim(), found.from, found.at]), [
    ['France', 2, 0, 'France', 'name', 'France'], ['France > Lyon > Room 2', 1, 0, 'LYON', 'name', 'France > Lyon'], ['France > Metz', 1, 0, 'France', 'name', 'France'],
  ]);
  const before = await rowsOf(world);
  await readGlpi(world);
  assert.deepEqual(await rowsOf(world), before, 'a second reading writes nothing');
}

async function twoSitesOfOneNameAreNoAnswer(world: GlpiWorld) {
  await site(world, 'Metz');
  await site(world, 'metz ');
  standing(world, 'metz-01', 'Metz');
  await readGlpi(world);
  assert.equal((await server(world, 'metz-01')).reason, 'site_unknown');
}

/** One question for a place, whatever its servers; its answer places them all, and those of the next readings. */
async function asksOncePerPlace(world: GlpiWorld) {
  const { controller } = world.h;
  for (const name of ['a-1', 'a-2', 'a-3', 'a-4']) standing(world, name, 'Rennes');
  standing(world, 'b-1', 'Brest');
  await readGlpi(world);
  const summary = await controller.summary(world.ctx, 'glpi');
  assert.deepEqual([summary.servers.to_decide, summary.places_to_decide], [5, { places: 2, servers: 5 }]);
  assert.equal((await controller.servers({ source: 'glpi', state: 'to_decide', not_reason: 'site_unknown' }, world.ctx)).total, 0, 'they are no questions of their own');
  assert.equal((await controller.servers({ source: 'glpi', state: 'to_decide', place: 'rennes' }, world.ctx)).total, 4);
  const [, rennes] = await places(world);
  assert.deepEqual([rennes.place, rennes.servers, rennes.asked, rennes.asked_names, rennes.site, rennes.beside], ['Rennes', 4, 4, ['a-1', 'a-2', 'a-3'], null, null]);
  assert.equal(summary.kad?.remaining ?? 0, 0, 'nothing for Kad: he does not know the sites');

  await answer(world, 'rennes', { location_id: world.locationId });
  assert.deepEqual((await controller.summary(world.ctx, 'glpi')).places_to_decide, { places: 1, servers: 1 });
  const placed = await server(world, 'a-1');
  assert.deepEqual([placed.state, placed.decided_by, placed.proposal.action, placed.proposal.asset.location_id], ['ready', 'rule', 'create', world.locationId]);
  standing(world, 'a-5', 'Rennes');
  await readGlpi(world);
  assert.equal((await server(world, 'a-5')).proposal.asset.location_id, world.locationId);
  // A correction reaches those still to create, but not the one a person has set apart.
  const [nantes, vannes] = [await site(world, 'Nantes'), await site(world, 'Vannes')];
  await controller.decideServers({ ids: [placed.id], decision: { action: 'create', asset: { ...PROD, location_id: vannes } } }, world.ctx);
  await answer(world, 'Rennes', { location_id: nantes });
  assert.deepEqual([(await server(world, 'a-1')).proposal.asset.location_id, (await server(world, 'a-2')).proposal.asset.location_id], [vannes, nantes]);
  // Taken back: the question again, for those nobody has set apart.
  await answer(world, 'Rennes', null);
  assert.deepEqual((await places(world)).map(({ place, asked }) => [place, asked]), [['Brest', 1], ['Rennes', 4]]);
  const history: Array<{ before: any; after: any }> = await world.mg.query(
    `SELECT before_json->'glpi_site_map' AS before, after_json->'glpi_site_map' AS after FROM audit_log WHERE tenant_id = $1 AND table_name = 'ai_adapter_configs' AND after_json ? 'glpi_site_map' ORDER BY created_at, id`, [world.tenantId]);
  assert.deepEqual(history.map(({ before, after }) => [before, after]), [[{}, { Rennes: world.locationId }], [{ Rennes: world.locationId }, { Rennes: nantes }], [{ Rennes: nantes }, {}]]);
  await refused(() => answer(world, 'Nowhere', null), 400);
}

/** Answered once for the building, for every room of it. */
async function answersForThePlaceAbove(world: GlpiWorld) {
  for (const room of [1, 2, 3]) standing(world, `r-${room}`, `France > Nice > Room ${room}`);
  standing(world, 'p-1', 'France > Pau');
  await readGlpi(world);
  const asked = (await places(world)).filter((one) => one.asked > 0);
  assert.deepEqual(asked.map(({ place, beside }) => [place, beside]), [
    ...[1, 2, 3].map((room) => [`France > Nice > Room ${room}`, { place: 'France > Nice', places: 2 }]), ['France > Pau', { place: 'France', places: 3 }],
  ]);
  const { items }: any = await answer(world, 'France > Nice', { location_id: world.locationId });
  assert.deepEqual(items.map(({ place, servers, asked: left, site: found }: any) => [place, servers, left, found?.from ?? null]), [
    ['France', 4, 0, null], ['France > Nice', 3, 0, 'place'], ...[1, 2, 3].map((room) => [`France > Nice > Room ${room}`, 1, 0, 'above']), ['France > Pau', 1, 1, null],
  ]);
}

/** A site to create is written with the servers, by the button, by somebody who may create one. */
async function createsTheSiteWithTheRest(world: GlpiWorld) {
  const { mg, tenantId } = world;
  standing(world, 'dax-1', 'Dax');
  standing(world, 'dax-2', 'Dax');
  await readGlpi(world);
  const wanted = { new_location: { name: 'Dax site', hosting_type: 'on_prem' } };
  const count = async () => (await mg.query(`SELECT count(*)::int AS n FROM locations WHERE tenant_id = $1 AND name = 'Dax site'`, [tenantId]))[0].n;
  await refused(() => answer(world, 'Dax', wanted, world.ctx), 403);
  await refused(() => answer(world, 'Dax', { new_location: { name: 'Dax site', hosting_type: 'nothing' } }), 400);
  await answer(world, 'Dax', wanted);
  assert.equal(await count(), 0, 'nothing is written before the button');
  assert.deepEqual((await server(world, 'dax-1')).proposal.asset, { ...PROD, location_id: null, ...wanted });
  // Another environment for one of them keeps the site to create.
  await world.h.controller.decideServers({ ids: [(await server(world, 'dax-2')).id], decision: { action: 'create', asset: { ...PROD, environment: 'test', ...wanted } } }, withSites(world));
  // Whoever may not create a site still changes the rest of a server that waits for one.
  await world.h.controller.decideServers({ ids: [(await server(world, 'dax-2')).id], decision: { action: 'create', asset: { ...PROD, environment: 'qa', ...wanted } } }, world.ctx);
  const preview = await world.h.controller.preview({ source: 'glpi' }, world.ctx);
  assert.deepEqual([preview.locations, preview.servers.created], [{ created: 1, items: [{ name: 'Dax site' }] }, 2]);
  const report = await apply(world);
  assert.deepEqual([report.locations.created, report.servers.created, await count(), await siteOf(world, 'dax-1'), await siteOf(world, 'dax-2')], [1, 2, 1, 'Dax site', 'Dax site']);
  // The answer holds the record from now on, whatever its name becomes.
  await mg.query(`UPDATE locations SET name = 'Dax centre' WHERE tenant_id = $1 AND name = 'Dax site'`, [tenantId]);
  standing(world, 'dax-3', 'Dax');
  await readGlpi(world);
  assert.deepEqual([(await places(world))[0].site.name, (await server(world, 'dax-3')).state, (await differences(world)).length], ['Dax centre', 'ready', 0]);
  // Asked for as new, and created by hand meanwhile: the same site.
  standing(world, 'pau-1', 'Pau');
  await readGlpi(world);
  await answer(world, 'Pau', { new_location: { name: 'Pau site', hosting_type: 'on_prem' } });
  await site(world, 'Pau site');
  const again = await apply(world);
  assert.deepEqual([again.locations.created, again.refused.total, await siteOf(world, 'pau-1')], [0, 0, 'Pau site']);
}

/** A record on another site than its place: a difference, that a person takes or not. */
async function saysWhereARecordDiffers(world: GlpiWorld) {
  const { mg, tenantId, h: { controller }, ctx } = world;
  const vannes = await site(world, 'Vannes');
  const [here, there] = [await asset(world, 'app-1'), await asset(world, 'app-2')];
  standing(world, 'app-1', 'Vannes');
  standing(world, 'app-2', 'Vannes');
  standing(world, 'app-3', 'Auray');
  const third = await asset(world, 'app-3');
  await readGlpi(world);
  await apply(world);
  assert.deepEqual([await siteOf(world, 'app-1'), await siteOf(world, 'app-2')], ['Lorient', 'Lorient'], 'nothing moves by itself');
  const found = await differences(world);
  assert.deepEqual(found.map((row) => [row.server.asset?.name, row.recorded?.version, row.read?.version, row.can_take]), [['app-1', 'Lorient', 'Vannes', true], ['app-2', 'Lorient', 'Vannes', true]]);
  assert.deepEqual((await places(world)).map(({ place, asked }) => [place, asked]), [['Auray', 0], ['Vannes', 0]], 'a server that has its record asks nothing');
  const [one, two] = found;
  await controller.answerDifferences({ keys: [one.key], answer: 'take', values: { [one.key]: one.value } }, ctx);
  await controller.answerDifferences({ keys: [two.key], answer: 'keep', values: { [two.key]: two.value } }, ctx);
  const report = await apply(world);
  assert.deepEqual([report.updated.items.map(({ fields }) => fields), await siteOf(world, 'app-1'), await siteOf(world, 'app-2')], [[['location']], 'Vannes', 'Lorient']);
  // Named in the settings: the server that was there already is a difference too, with a site to create.
  await answer(world, 'Auray', { new_location: { name: 'Auray site', hosting_type: 'on_prem' } });
  const [auray] = (await differences(world)).filter(({ answer: given }) => !given);
  assert.deepEqual([auray.server.asset?.id, auray.read?.version], [third, 'Auray site']);
  await controller.answerDifferences({ keys: [auray.key], answer: 'take', values: { [auray.key]: auray.value } }, ctx);
  const last = await apply(world);
  assert.deepEqual([last.locations.created, last.refused.total, await siteOf(world, 'app-3')], [1, 0, 'Auray site']);
  // Its page says it, and not on a server Netbox places.
  const page = async () => (await world.h.get('assets/services', 'AssetsService').get(there, { manager: mg, tenantId })).external_links.flatMap((link: any) => link.differs ?? []);
  assert.deepEqual(await page(), [{ field: 'location', recorded: 'Lorient', read: 'Vannes' }]);
  await mg.query(`INSERT INTO ai_adapter_configs (tenant_id, provider_kind, provider_key, implementation, environment, enabled, base_url, live_test_safety) VALUES ($1, 'inventory', 'netbox', 'netbox', 'production', true, 'https://netbox.example.test', 'mock_only')`, [tenantId]);
  await mg.query(`INSERT INTO asset_external_links (tenant_id, source, external_type, external_id, external_name, state, asset_id) VALUES ($1, 'netbox', 'device', '7', 'app-2', 'linked', $2)`, [tenantId, there]);
  assert.deepEqual([(await differences(world)).length, await page()], [0, []]);
  assert.ok(here && vannes);
}

/** A person says it is a new server while its place has no site yet: they are asked the site, and that answer is enough. */
async function newForAPersonWaitsForItsSite(world: GlpiWorld) {
  await asset(world, 'crm.example.test', { fqdn: 'crm.example.test' });
  standing(world, 'crm', 'Redon');
  await readGlpi(world);
  const crm = await server(world, 'crm');
  assert.equal(crm.state, 'to_decide');
  await world.h.controller.decideServers({ ids: [crm.id], decision: { action: 'create' } }, world.ctx);
  const waits = await server(world, 'crm');
  assert.deepEqual([waits.state, waits.reason, waits.decided_by], ['to_decide', 'site_unknown', 'person']);
  await readGlpi(world);
  await answer(world, 'Redon', { location_id: world.locationId });
  const placed = await server(world, 'crm');
  assert.deepEqual([placed.state, placed.reason, placed.decided_by, placed.proposal.asset.location_id], ['ready', 'person', 'person', world.locationId]);
}

/** A file has a column for it, and no settings: its answer is on its servers. */
async function aFileHasItsPlaces(world: GlpiWorld) {
  const { controller } = world.h;
  await read(world, [host('f-1', [], { place: 'Lorient' }), host('f-2', [], { place: 'France>Quimper' }), host('f-3', [], { place: 'Quimper' }), host('f-4', [], { place: 'quimper' })]);
  assert.equal((await server(world, 'f-1')).proposal.asset.location_id, world.locationId);
  assert.deepEqual((await places(world, 'file')).filter(({ asked }) => asked > 0).map(({ place, asked }) => [place, asked]), [['France>Quimper', 1], ['Quimper', 2]]);
  const ids = [(await server(world, 'f-3')).id, (await server(world, 'f-4')).id];
  await controller.decideServers({ ids, decision: { action: 'create', site: { new_location: { name: 'Quimper site', hosting_type: 'on_prem' } } } }, withSites(world));
  assert.equal((await server(world, 'f-3')).state, 'ready');
  await controller.undoServers({ ids }, world.ctx);
  assert.deepEqual([(await server(world, 'f-3')).reason, (await places(world, 'file')).find(({ place }) => place === 'Quimper').asked], ['site_unknown', 2]);
  await controller.decideServers({ ids, decision: { action: 'create', site: { location_id: world.locationId } } }, world.ctx);
  assert.equal((await server(world, 'f-4')).proposal.asset.location_id, world.locationId);
}

/** An account that may not read the places, and a server set aside: neither asks anything. */
async function asksNothingItCannotSay(world: GlpiWorld) {
  standing(world, 'x-1', 'Vitré');
  world.glpi.before = (path) => (path === 'Location' ? new Response(JSON.stringify(['ERROR_RIGHT_MISSING', 'No right']), { status: 403 }) : undefined);
  const { last } = await readGlpi(world);
  assert.deepEqual([last.status, (await server(world, 'x-1')).place, (await server(world, 'x-1')).state], ['success', null, 'ready']);
  world.glpi.before = null;
  await readGlpi(world);
  assert.equal((await server(world, 'x-1')).reason, 'site_unknown');
  await world.h.controller.decideServers({ ids: [(await server(world, 'x-1')).id], decision: { action: 'set_aside' } }, world.ctx);
  assert.deepEqual([await places(world), (await world.h.controller.summary(world.ctx, 'glpi')).places_to_decide], [[], { places: 0, servers: 0 }]);
}

/** A workspace without a site starts from the places of its inventory. */
async function startsAWorkspaceWithoutASite(world: GlpiWorld) {
  await world.mg.query(`DELETE FROM locations WHERE tenant_id = $1`, [world.tenantId]);
  standing(world, 'first', 'Fougères');
  await readGlpi(world);
  await answer(world, 'Fougères', { new_location: { name: 'Fougères', hosting_type: 'on_prem' } });
  const report = await apply(world);
  assert.deepEqual([report.locations.created, report.servers.created, await siteOf(world, 'first')], [1, 1, 'Fougères']);
}

void runGlpiSpec('inventory-places', [
  findsTheSiteByItsName, twoSitesOfOneNameAreNoAnswer, asksOncePerPlace, answersForThePlaceAbove, createsTheSiteWithTheRest, saysWhereARecordDiffers, newForAPersonWaitsForItsSite, aFileHasItsPlaces, asksNothingItCannotSay, startsAWorkspaceWithoutASite,
]);
