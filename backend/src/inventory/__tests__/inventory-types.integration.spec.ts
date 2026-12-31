// @database-spec
import * as assert from 'node:assert/strict';
import { setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import {
  application, apply, asset, contextOf, createHere, decide, host, id, linksOf, names, published, read, refused, removeLink, runInventorySpec, seed, serverNamed, software, softwareNamed, technology, type World,
} from './inventory.fixtures';

// What a software read becomes: a technology, a utility, or an application of the workspace whose version
// is then written on its servers (26.12.5). The rules alone are in `software-recognition.spec.ts`.

const PRTG = (version: string) => software('Paessler GmbH', 'PRTG Network Monitor', version);
const WINDOWS_11 = { name: 'Microsoft Windows 11 Pro', version: '24H2', build: '26100.4349' };
const kinds = async ({ mg, tenantId }: World): Promise<string[]> => (await mg.query(
  `SELECT kind || ' ' || name || CASE WHEN vulnerability_alerts THEN '' ELSE ' quiet' END AS said FROM technologies WHERE tenant_id = $1 AND family IS DISTINCT FROM 'operating_system' ORDER BY 1`, [tenantId])).map(({ said }: { said: string }) => said);
const followed = async ({ mg, tenantId }: World): Promise<string[]> => (await mg.query(
  `SELECT a.name || ' > ' || t.name AS said FROM application_technologies l JOIN applications a ON a.id = l.application_id JOIN technologies t ON t.id = l.technology_id WHERE l.tenant_id = $1`, [tenantId])).map(({ said }: { said: string }) => said).sort();
const numbersOn = async (world: World, assetId: string) => (await linksOf(world, assetId)).filter(({ os }) => !os).map(({ technology: name, number, source }) => [name, number, source]);
const deployed = async ({ mg, tenantId }: World): Promise<number> => (await mg.query(`SELECT count(*)::int AS count FROM app_asset_assignments WHERE tenant_id = $1`, [tenantId]))[0].count;
const recensed = ({ mg, tenantId }: World, on: boolean) => mg.query(
  `UPDATE tenants SET metadata = metadata || jsonb_build_object('it_ops', jsonb_build_object('vulnerabilities', jsonb_build_object('utilities_inventoried', $2::boolean))) WHERE id = $1`, [tenantId, on]);
/** Applies what is ready, with nothing refused. */
const applyAll = async (world: World) => { const report = await apply(world); assert.deepEqual(report.refused.items, []); return report; };
const targetOf = async (world: World, name: string) => { const { state, reason, type, target } = await softwareNamed(world, name); return [state, reason, type, target?.name ?? null]; };

/** The application of the workspace that has the name: its deployment, and its version by the software it follows. */
async function testAnApplicationAndItsVersion(world: World) {
  const server = await asset(world, 'riec-mon');
  const prtg = await application(world, 'PRTG Network Monitor');
  await world.mg.query(`UPDATE applications SET version = '23.4' WHERE id = $1`, [prtg]);
  await read(world, [host('riec-mon', [PRTG('26.2.116.1542')])]);
  assert.deepEqual(await targetOf(world, 'PRTG Network Monitor'), ['ready', 'application_name', 'application', 'PRTG Network Monitor']);
  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual([preview.applications.assigned, preview.links.created, preview.technologies.created, preview.utilities.created], [1, 1, 0, 0], 'the version is said, and no new record');
  await applyAll(world);
  assert.deepEqual([await followed(world), (await kinds(world)).map((said) => said.split(' ')[0]), await deployed(world)], [['PRTG Network Monitor > PRTG Network Monitor'], ['application'], 1]);
  assert.deepEqual(await numbersOn(world, server), [['PRTG Network Monitor', '26.2.116.1542', 'agent:file']], 'the version read, and not the one typed before');
  assert.equal((await apply(world)).id, null, 'once');

  await read(world, [host('riec-mon', [PRTG('26.3.120.1000')])]);
  await applyAll(world);
  assert.deepEqual([await numbersOn(world, server), await deployed(world), (await followed(world)).length], [[['PRTG Network Monitor', '26.3.120.1000', 'agent:file']], 1, 1], 'the next reading keeps the version up to date');

  // Deleted by a person: said, never written again by itself.
  await removeLink(world, server, 'PRTG Network Monitor');
  await read(world, [host('riec-mon', [PRTG('26.4.0.1')])]);
  await applyAll(world);
  assert.deepEqual([await numbersOn(world, server), await deployed(world)], [[], 1]);
}

/** A version a person wrote is a difference, read under the application, and kept when they say so. */
async function testAVersionByHand(world: World) {
  const { controller } = world.h;
  const server = await asset(world, 'riec-mon');
  const applicationId = await application(world, 'PRTG Network Monitor');
  const own = await technology(world, 'PRTG Network Monitor', 'Paessler', ['25.1']);
  await world.mg.query(`UPDATE technologies SET kind = 'application' WHERE id = $1`, [own.id]);
  await world.mg.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id) VALUES ($1, $2, $3)`, [world.tenantId, applicationId, own.id]);
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source) VALUES ($1, $2, $3, $4, '25.1.0', 'manual')`, [world.tenantId, server, own.id, own.versions[0]]);
  await read(world, [host('riec-mon', [PRTG('26.2.116.1542')])]);
  await applyAll(world);
  assert.deepEqual(await numbersOn(world, server), [['PRTG Network Monitor', '25.1.0', 'manual']], 'never over what a person wrote');
  const seen = async (ctx = world.ctx) => (await controller.differences({}, ctx)).items.filter(({ kind }) => kind === 'version_differs');
  const [difference] = await seen();
  assert.deepEqual([difference?.technology, (difference?.application as { name?: string })?.name, difference?.answer], [null, 'PRTG Network Monitor', null]);
  // Without the right to read applications: neither its name, nor a way to write it.
  const blind = await seen(contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' }));
  assert.equal(JSON.stringify(blind).includes('PRTG'), false);
  assert.ok(blind.every(({ can_take }) => !can_take));
  await controller.answerDifferences({ keys: [difference.key], answer: 'keep' }, world.ctx);
  await read(world, [host('riec-mon', [PRTG('26.2.116.1542')])]);
  await applyAll(world);
  assert.deepEqual([(await seen())[0]?.answer, await numbersOn(world, server)], ['keep', [['PRTG Network Monitor', '25.1.0', 'manual']]]);
}

/** In doubt, a person says. What they say of an in-house application is its deployment, without anything to follow. */
async function testWhoseNameItIs(world: World) {
  const server = await asset(world, 'riec-app');
  const own = await application(world, 'Payroll Suite');
  await world.mg.query(`UPDATE applications SET in_house = true WHERE id = $1`, [own]);
  await application(world, 'Fleet Desk');
  await technology(world, 'Fleet Desk', 'Contoso');
  await read(world, [host('riec-app', [software('Contoso', 'Payroll Suite', '4.2'), software('Contoso', 'Fleet Desk', '3.1')])]);
  for (const name of ['Payroll Suite', 'Fleet Desk']) assert.deepEqual((await targetOf(world, name)).slice(0, 2), ['to_decide', 'also_application'], name);
  await decide(world, 'Payroll Suite', { action: 'link', target: { kind: 'application', id: own } });
  await applyAll(world);
  assert.deepEqual([await deployed(world), await followed(world), await numbersOn(world, server)], [1, [], []]);
}

/** Two applications of one product follow one software; the application of another workspace is nobody's here. */
async function testOneSoftwareFollowed(world: World) {
  const other = await seed(world.h, world.runner);
  await application(other, 'Zeta Suite');
  await setTenant(world.runner, world.tenantId);
  const [paris, rome] = [await asset(world, 'paris-app'), await asset(world, 'rome-app')];
  await published(world.mg, 'Contoso', 'Zeta Suite', 2);
  await read(world, [host('paris-app', [software('Contoso', 'Zeta Suite', '1.2')]), host('rome-app', [software('Contoso', 'Zeta Suite', '1.2')])]);
  assert.deepEqual(await targetOf(world, 'Zeta Suite'), ['ready', 'cve_name', 'utility', 'Zeta Suite']);

  await decide(world, 'Zeta Suite', { action: 'link', target: { kind: 'new_application', name: 'Zeta', editor: 'Contoso' } });
  assert.deepEqual((await softwareNamed(world, 'Zeta Suite')).target.product, { kind: 'cve_name', vendor: 'Contoso', product: 'Zeta Suite', name: 'Zeta Suite', editor: 'Contoso' }, 'what it was read as');
  await applyAll(world);
  assert.deepEqual([await followed(world), await numbersOn(world, paris), await numbersOn(world, rome)], [['Zeta > Zeta Suite'], [['Zeta Suite', '1.2', 'agent:file']], [['Zeta Suite', '1.2', 'agent:file']]]);
  const [{ cve_names }] = await world.mg.query(`SELECT cve_names FROM technologies WHERE tenant_id = $1 AND kind = 'application'`, [world.tenantId]);
  assert.deepEqual(cve_names, [{ vendor: 'Contoso', product: 'Zeta Suite', version: null }], 'its vulnerabilities are followed');

  const second = await application(world, 'Zeta archive');
  await read(world, [host('paris-app', [software('Contoso', 'Zeta Suite', '1.2'), software('Contoso', 'Zeta Old', '1.1')])]);
  await decide(world, 'Zeta Old', { action: 'link', target: { kind: 'application', id: second, product: { kind: 'cve_name', vendor: 'Contoso', product: 'Zeta Suite' } } });
  await applyAll(world);
  assert.deepEqual([await followed(world), await kinds(world)], [['Zeta > Zeta Suite', 'Zeta archive > Zeta Suite'], ['application Zeta Suite']]);
}

/** The type of a new record is a person's to change, for every line of its product at once, and to put back. */
async function testTheTypeOfALine(world: World) {
  const { controller } = world.h;
  await asset(world, 'riec-app');
  await published(world.mg, 'Contoso', 'Zeta Suite', 2);
  await published(world.mg, 'Mozilla', 'Firefox', 1);
  // Two lines of one product: the name with its version, and the package.
  await read(world, [host('riec-app', [software('Contoso', 'Zeta Suite', '1.2'), software('Contoso Ltd', 'Zeta Suite', '1.2'), software('Mozilla', 'Mozilla Firefox (x64 en-US)', '140.0'), software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1')])]);
  const lines = async () => (await controller.software({ state: 'ready', limit: 200 }, world.ctx)).items;
  const typesOf = async (name: string) => (await lines()).filter((row) => row.name === name).map(({ type }) => type);
  assert.deepEqual([await typesOf('Mozilla Firefox'), await typesOf('mariadb-server')], [['utility'], ['technology']]);
  const zeta = (await lines()).filter(({ name }) => name === 'Zeta Suite');
  assert.ok(zeta.length > 0 && zeta.every(({ type }) => type === 'utility'));
  const summary = await controller.summary(world.ctx);
  assert.deepEqual(summary.ready_types, { application: 0, technology: 1, utility: zeta.length + 1 });
  assert.equal((await controller.software({ state: 'ready', type: 'utility', limit: 200 }, world.ctx)).total, zeta.length + 1);
  await refused(world, () => controller.software({ type: 'gadget' }, world.ctx), 400);

  const as = (kind: string) => ({ action: 'link', target: { kind: 'cve_name', vendor: 'Contoso', product: 'Zeta Suite', as: kind } });
  await controller.decideSoftware({ ids: [zeta[0].id], decision: as('technology') }, world.ctx);
  assert.deepEqual(await typesOf('Zeta Suite'), zeta.map(() => 'technology'), 'every line of the product');
  await refused(world, () => controller.decideSoftware({ ids: [zeta[0].id], decision: as('application') }, world.ctx), 400);
  await controller.undoSoftware({ ids: [zeta[0].id] }, world.ctx);
  assert.deepEqual(await typesOf('Zeta Suite'), zeta.map(() => 'utility'), 'and back');
  const report = await applyAll(world);
  assert.deepEqual([report.technologies.created, report.utilities.created], [1, 2]);
  assert.deepEqual((await kinds(world)).map((said) => said.split(' ')[0] + (said.endsWith('quiet') ? ' quiet' : '')).sort(), ['technology', 'utility quiet', 'utility quiet'], 'a utility raises no alert by itself');
  // Written: the type is the record's.
  const { target, type } = await softwareNamed(world, 'Mozilla Firefox');
  assert.deepEqual([type, target.as, target.reference.slice(0, 4)], ['utility', 'utility', 'UTI-']);
}

/** Not listed: the new ones are left aside, those recorded and those a person wants go on. Listed again, they are back without a reading. */
async function testUtilitiesNotListed(world: World) {
  const server = await asset(world, 'riec-app');
  const zip = (version: string) => software('Igor Pavlov', '7-Zip', version);
  const chrome = software('Google LLC', 'Google Chrome', '143.0.1');
  await published(world.mg, '7-Zip', '7-Zip', 1);
  await published(world.mg, 'Google', 'Chrome', 1);
  await published(world.mg, 'Mozilla', 'Firefox', 1);
  await read(world, [host('riec-app', [zip('24.08')])]);
  await decide(world, '7-Zip', { action: 'link', target: { kind: 'new', name: '7-Zip', editor: 'Igor Pavlov', as: 'utility' } });
  await applyAll(world);
  await recensed(world, false);
  const list = [zip('24.09'), chrome, software('Mozilla', 'Mozilla Firefox (x64 en-US)', '140.0'), software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1')];
  await read(world, [host('riec-app', list)]);
  assert.deepEqual(await names(world, 'ready'), ['7-Zip', 'mariadb-server']);
  assert.deepEqual([await names(world, 'set_aside'), (await targetOf(world, 'Google Chrome'))[1]], [['Google Chrome', 'Mozilla Firefox'], 'utility']);
  const summary = await world.h.controller.summary(world.ctx);
  assert.deepEqual([summary.utilities_inventoried, summary.set_aside_reasons.software.utility, summary.ready_types.utility], [false, 2, 1]);
  await decide(world, 'Google Chrome', { action: 'link', target: { kind: 'new', name: 'Google Chrome', editor: 'Google', as: 'utility' } });
  await applyAll(world);
  assert.deepEqual((await numbersOn(world, server)).map(([name]) => name), ['7-Zip', 'Google Chrome', 'MariaDB'], 'what is recorded, and what a person wants');
  await recensed(world, true);
  assert.deepEqual(await names(world, 'ready'), ['Mozilla Firefox']);
}

/** Somebody's machine is left aside with the software it alone has, and comes back with it. */
async function testAWorkstation(world: World) {
  const { controller } = world.h;
  await published(world.mg, 'Mozilla', 'Firefox', 1);
  await asset(world, 'riec-app');
  const desk = host('riec-desk', [software('Mozilla', 'Mozilla Firefox (x64 en-US)', '140.0'), software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1')], { kind: 'QEMU' }, WINDOWS_11);
  await read(world, [desk, host('riec-app', [software('Ubuntu', 'mariadb-server', '1:10.11.13-0ubuntu0.24.04.1')])]);
  assert.deepEqual([(await serverNamed(world, 'riec-desk')).state, (await controller.summary(world.ctx)).workstations], ['set_aside', { total: 1, systems: ['Windows 11'] }]);
  assert.deepEqual([await names(world, 'ready'), await names(world, 'set_aside')], [['mariadb-server'], []], 'its own software is in no list');
  await controller.decideServers({ ids: [(await serverNamed(world, 'riec-desk')).id], decision: createHere(world) }, world.ctx);
  assert.deepEqual([await names(world, 'ready'), (await controller.summary(world.ctx)).workstations.total], [['mariadb-server', 'Mozilla Firefox'], 0]);
  // One that has its record is read as any server.
  const known = await id(world.mg, `INSERT INTO assets (tenant_id, name, kind, environment, status, location_id) VALUES ($1, 'riec-kiosk', 'vm', 'prod', 'active', $2)`, [world.tenantId, world.locationId]);
  await read(world, [{ ...desk, host: { ...desk.host, external_id: 'riec-kiosk', name: 'riec-kiosk' } }], false);
  assert.deepEqual([(await serverNamed(world, 'riec-kiosk')).state, (await serverNamed(world, 'riec-kiosk')).asset.id], ['ready', known]);
}

void runInventorySpec('inventory types', [
  testAnApplicationAndItsVersion, testAVersionByHand, testWhoseNameItIs, testOneSoftwareFollowed, testTheTypeOfALine, testUtilitiesNotListed, testAWorkstation,
]);
