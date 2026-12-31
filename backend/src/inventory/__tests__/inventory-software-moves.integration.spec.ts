// @database-spec
import * as assert from 'node:assert/strict';
import {
  application, apply, asset, contextOf, decide, host, linksOf, names, published, read, removeLink, runInventorySpec, software, softwareNamed, technology, type World,
} from './inventory.fixtures';

// What the import remembers follows the software (26.12.5): an application that changes software or follows
// none, and a software that changes type, are read again as if they had always been so.

const NAME = 'PRTG Network Monitor';
const PRTG = (version: string) => software('Paessler GmbH', NAME, version);
const optsOf = ({ mg, tenantId, userId }: World) => ({ manager: mg, tenantId, userId });
const softwareOf = (world: World) => world.h.get('applications/services/application-software.service', 'ApplicationSoftwareService');
const change = async (world: World, body: Record<string, unknown>) => {
  const result = await world.h.get('technologies/software-type-change.service', 'SoftwareTypeChangeService').change(body, optsOf(world));
  assert.deepEqual(result.refused, []);
  return result;
};
const rows = ({ mg, tenantId }: World, sql: string): Promise<string[]> => mg.query(sql, [tenantId]).then((found: Array<{ said: string }>) => found.map(({ said }) => said));
const on = async (world: World, assetId: string) => (await linksOf(world, assetId)).map(({ technology: name, version, number }) => [name, number ?? version]);
const records = (world: World) => rows(world, `SELECT kind || ' ' || name AS said FROM technologies WHERE tenant_id = $1 ORDER BY 1`);
const followed = (world: World) => rows(world, `SELECT a.name || ' > ' || t.name AS said FROM application_technologies l JOIN applications a ON a.id = l.application_id JOIN technologies t ON t.id = l.technology_id WHERE l.tenant_id = $1 ORDER BY 1`);
const deployed = (world: World) => rows(world, `SELECT p.name || ' on ' || a.name AS said FROM app_asset_assignments x JOIN app_instances d ON d.id = x.app_instance_id JOIN applications p ON p.id = d.application_id JOIN assets a ON a.id = x.asset_id WHERE x.tenant_id = $1 ORDER BY 1`);
const questions = (world: World) => names(world, 'to_decide');
const differences = async (world: World): Promise<string[]> => (await world.h.controller.differences({}, world.ctx)).items.map((row: { kind: string }) => row.kind);
/** Reads these versions, by server, and applies all of it: nothing is refused, and nothing is left ready. */
async function readAndApply(world: World, versions: Record<string, string>) {
  await read(world, Object.entries(versions).map(([name, version]) => host(name, [PRTG(version)])));
  assert.deepEqual((await apply(world)).refused.items, []);
}
const idOf = async ({ mg, tenantId }: World, name: string) => (await mg.query(`SELECT id FROM technologies WHERE tenant_id = $1 AND name = $2`, [tenantId, name]))[0].id;

async function testAnotherSoftwareForTheApplication(world: World) {
  const server = await asset(world, 'riec-mon');
  const prtg = await application(world, NAME);
  await readAndApply(world, { 'riec-mon': '26.2.1' });
  await softwareOf(world).set(prtg, { target: { kind: 'new', name: 'PRTG Core Server', editor: 'Paessler' } }, optsOf(world));
  assert.deepEqual(await on(world, server), [], 'the version was the former software\'s');
  await readAndApply(world, { 'riec-mon': '26.3.0' });
  assert.deepEqual([await on(world, server), await followed(world), await differences(world)], [[['PRTG Core Server', '26.3.0']], [`${NAME} > PRTG Core Server`], []], 'the new software gets the version read, and nobody is said to have removed one');

  // A version a person removes of the new one is still theirs to remove.
  await removeLink(world, server, 'PRTG Core Server');
  await readAndApply(world, { 'riec-mon': '26.4.0' });
  assert.deepEqual(await on(world, server), []);
}

async function testAnApplicationThatFollowsNothing(world: World) {
  const [one, two] = [await asset(world, 'riec-mon'), await asset(world, 'riec-mon2')];
  const prtg = await application(world, NAME);
  await readAndApply(world, { 'riec-mon': '26.2.1' });
  await softwareOf(world).set(prtg, { none: true }, optsOf(world));
  await readAndApply(world, { 'riec-mon': '26.2.1' });
  assert.deepEqual([await records(world), await followed(world)], [[], []], 'the same reading does not bring it back');
  await readAndApply(world, { 'riec-mon': '26.3.0', 'riec-mon2': '26.3.0' });
  assert.deepEqual([await records(world), await followed(world), await differences(world)], [[], [], []], 'nor does a new version, or a new server');
  assert.deepEqual(await deployed(world), [`${NAME} on riec-mon`, `${NAME} on riec-mon2`], 'the deployments go on');

  const { suggestion } = await softwareOf(world).get(prtg, optsOf(world));
  await softwareOf(world).set(prtg, { target: suggestion?.target ?? { kind: 'new', name: NAME } }, optsOf(world));
  await readAndApply(world, { 'riec-mon': '26.4.0', 'riec-mon2': '26.4.0' });
  const [[name]] = await on(world, one);
  assert.deepEqual([await on(world, one), await on(world, two)], [[[name, '26.4.0']], [[name, '26.4.0']]], 'a person chose a software: its versions are written again');
}

async function testATechnologyBecomesAnApplication(world: World) {
  const one = await asset(world, 'riec-mon');
  await technology(world, NAME, 'Paessler');
  await readAndApply(world, { 'riec-mon': '26.2.1' });
  const made = await change(world, { to: 'application', items: [{ kind: 'technology', id: await idOf(world, NAME) }] });
  const { state, type, target } = await softwareNamed(world, NAME);
  assert.deepEqual([state, type, target?.name], ['applied', 'application', NAME], 'the line of the import is the application, with nothing left to write');

  const two = await asset(world, 'riec-mon2');
  await read(world, [host('riec-mon', [PRTG('26.3.0')]), host('riec-mon2', [PRTG('26.3.0')])]);
  // Who has no right on the applications writes neither a version nor a deployment of one.
  await world.h.controller.apply({}, contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' }));
  assert.deepEqual([await on(world, two), await deployed(world)], [[], [`${NAME} on riec-mon`]]);

  await readAndApply(world, { 'riec-mon': '26.3.0', 'riec-mon2': '26.3.0' });
  assert.deepEqual([await on(world, one), await on(world, two)], [[[NAME, '26.3.0']], [[NAME, '26.3.0']]]);
  assert.deepEqual([await deployed(world), await records(world), await questions(world), await differences(world)], [[`${NAME} on riec-mon`, `${NAME} on riec-mon2`], [`application ${NAME}`], [], []]);

  // Taken back, the lines are the technology's again.
  await change(world, made.undo[0]);
  await readAndApply(world, { 'riec-mon': '26.4.0', 'riec-mon2': '26.4.0' });
  assert.deepEqual([await on(world, one), await on(world, two)], [[[NAME, '26.4.0']], [[NAME, '26.4.0']]]);
  assert.deepEqual([await records(world), await questions(world), await differences(world)], [[`technology ${NAME}`], [], []]);
}

/** The technology the import writes is the product an application follows already: the two become one, and the import goes on with it. */
async function testATechnologyJoinsTheSoftwareOfAnApplication(world: World) {
  const [one, two, three] = [await asset(world, 'riec-mon'), await asset(world, 'riec-mon2'), await asset(world, 'riec-mon3')];
  await technology(world, NAME, 'Paessler');
  await readAndApply(world, { 'riec-mon': '26.2.1', 'riec-mon2': '26.2.1', 'riec-mon3': '26.2.1' });
  await removeLink(world, three, NAME);
  const tech = await idOf(world, NAME);
  const removed = await differences(world);
  assert.deepEqual(removed, ['link_removed']);
  // The application was made afterwards, and says a version by hand on a server the technology is on too.
  const app = await application(world, NAME);
  const [instance] = await world.mg.query(`SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = $2`, [world.tenantId, app]);
  await world.mg.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) VALUES ($1, $2, $3, 'app')`, [world.tenantId, instance.id, one]);
  await softwareOf(world).set(app, { target: { kind: 'new', name: NAME, editor: 'Paessler' } }, optsOf(world));
  await softwareOf(world).addVersion(app, { asset_id: one, version: '26.2.1' }, optsOf(world));

  await change(world, { to: 'application', items: [{ kind: 'technology', id: tech }] });
  assert.deepEqual([await records(world), await followed(world), await deployed(world)], [[`application ${NAME}`], [`${NAME} > ${NAME}`], [`${NAME} on riec-mon`, `${NAME} on riec-mon2`]]);
  assert.deepEqual([await on(world, one), await on(world, two), await on(world, three)], [[[NAME, '26.2.1']], [[NAME, '26.2.1']], []]);
  const { state, type } = await softwareNamed(world, NAME);
  assert.deepEqual([state, type], ['applied', 'application']);

  for (const number of ['26.2.1', '26.3.0']) {
    await readAndApply(world, { 'riec-mon': number, 'riec-mon2': number, 'riec-mon3': number });
    assert.deepEqual([await on(world, one), await on(world, two), await on(world, three)], [[[NAME, number]], [[NAME, number]], []], `${number}: one link a server, and what a person removed stays so`);
    assert.deepEqual([await records(world), await questions(world), await differences(world)], [[`application ${NAME}`], [], removed], number);
  }
}

/** What a person took off a server stays off, whatever the software becomes. */
async function testWhatAPersonRemovedStaysRemoved(world: World) {
  const [one, two] = [await asset(world, 'riec-mon'), await asset(world, 'riec-mon2')];
  await technology(world, NAME, 'Paessler');
  await readAndApply(world, { 'riec-mon': '26.2.1', 'riec-mon2': '26.2.1' });
  await removeLink(world, two, NAME);
  await change(world, { to: 'application', items: [{ kind: 'technology', id: await idOf(world, NAME) }] });
  await readAndApply(world, { 'riec-mon': '26.3.0', 'riec-mon2': '26.3.0' });
  assert.deepEqual([await on(world, one), await on(world, two), await deployed(world)], [[[NAME, '26.3.0']], [], [`${NAME} on riec-mon`]]);
}

async function testAnApplicationBecomesATechnology(world: World) {
  const [one, two] = [await asset(world, 'riec-mon'), await asset(world, 'riec-mon2')];
  const prtg = await application(world, NAME);
  await readAndApply(world, { 'riec-mon': '26.2.1', 'riec-mon2': '26.2.1' });
  await change(world, { to: 'technology', family: 'other', items: [{ kind: 'application', id: prtg }] });
  assert.deepEqual((await softwareNamed(world, NAME)).type, 'technology');
  await readAndApply(world, { 'riec-mon': '26.3.0', 'riec-mon2': '26.3.0' });
  assert.deepEqual([await on(world, one), await on(world, two)], [[[NAME, '26.3.0']], [[NAME, '26.3.0']]]);
  assert.deepEqual([await records(world), await questions(world), await differences(world)], [[`technology ${NAME}`], [], []], 'no deleted target to answer for');
}

/** The answer of a person stands, on the record the software has become. */
async function testALineAPersonDecided(world: World) {
  const server = await asset(world, 'riec-mon');
  const monitoring = await application(world, 'Monitoring');
  await published(world.mg, 'Paessler', NAME, 2);
  await read(world, [host('riec-mon', [PRTG('26.2.1')])]);
  await decide(world, NAME, { action: 'link', target: { kind: 'application', id: monitoring } });
  await apply(world);
  await change(world, { to: 'utility', items: [{ kind: 'application', id: monitoring }] });
  const line = await softwareNamed(world, NAME);
  assert.deepEqual([line.state, line.reason, line.type], ['applied', 'person', 'utility']);
  await readAndApply(world, { 'riec-mon': '26.3.0' });
  const [[name, version]] = await on(world, server);
  assert.deepEqual([version, await records(world), await questions(world)], ['26.3.0', [`utility ${name}`], []]);
}

async function testAUtilityThereAndBack(world: World) {
  const server = await asset(world, 'riec-app');
  await published(world.mg, 'Contoso', 'Zeta Suite', 2);
  const zeta = async (version: string) => { await read(world, [host('riec-app', [software('Contoso', 'Zeta Suite', version)])]); await apply(world); };
  await zeta('1.2');
  assert.deepEqual(await records(world), ['utility Zeta Suite']);
  const id = await idOf(world, 'Zeta Suite');
  await change(world, { to: 'technology', family: 'other', items: [{ kind: 'utility', id }] });
  await zeta('1.3');
  assert.deepEqual([await on(world, server), await records(world)], [[['Zeta Suite', '1.3']], ['technology Zeta Suite']]);
  const made = await change(world, { to: 'application', items: [{ kind: 'technology', id }] });
  await zeta('1.4');
  assert.deepEqual([await on(world, server), await records(world), await deployed(world)], [[['Zeta Suite', '1.4']], ['application Zeta Suite'], ['Zeta Suite on riec-app']]);
  await change(world, { to: 'utility', items: made.undo[0].items });
  await zeta('1.5');
  assert.deepEqual([await on(world, server), await records(world), await questions(world)], [[['Zeta Suite', '1.5']], ['utility Zeta Suite'], []]);
}

/** A deployment taken off and put back: the version left with it, and comes back with the next reading. */
async function testAServerTheApplicationLeaves(world: World) {
  const server = await asset(world, 'riec-mon');
  const prtg = await application(world, NAME);
  await readAndApply(world, { 'riec-mon': '26.2.1' });
  const [{ id: assignment, instance }] = await world.mg.query(`SELECT id, app_instance_id AS instance FROM app_asset_assignments WHERE tenant_id = $1`, [world.tenantId]);
  const assignments = world.h.get('app-asset-assignments/app-asset-assignments.service', 'AppAssetAssignmentsService');
  await assignments.delete(instance, assignment, world.userId, { manager: world.mg, tenantId: world.tenantId });
  assert.deepEqual(await on(world, server), []);
  await readAndApply(world, { 'riec-mon': '26.3.0' });
  assert.deepEqual([await on(world, server), await deployed(world), await followed(world)], [[], [], [`${NAME} > ${NAME}`]], 'a person took the deployment off: neither comes back');
  await assignments.create(instance, { asset_id: server, role: 'app' }, world.userId, { manager: world.mg, tenantId: world.tenantId });
  await readAndApply(world, { 'riec-mon': '26.4.0' });
  assert.deepEqual([await on(world, server), (await softwareOf(world).get(prtg, optsOf(world))).versions.length], [[[NAME, '26.4.0']], 1]);
}

void runInventorySpec('inventory software moves', [
  testAnotherSoftwareForTheApplication, testAnApplicationThatFollowsNothing, testATechnologyBecomesAnApplication, testATechnologyJoinsTheSoftwareOfAnApplication, testWhatAPersonRemovedStaysRemoved, testAnApplicationBecomesATechnology,
  testALineAPersonDecided, testAUtilityThereAndBack, testAServerTheApplicationLeaves,
]);
