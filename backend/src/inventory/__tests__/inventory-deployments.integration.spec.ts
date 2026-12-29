// @database-spec
import * as assert from 'node:assert/strict';
import { apply, asset, contextOf, decide, host, id, inHouse, read, refused, runInventorySpec, software, softwareNamed, type World } from './inventory.fixtures';

// On which deployment a server goes when its environment does not say it: a person chooses one of the application's,
// or a new one in an environment where it has none. The answer is kept with its value, and written by Apply.

const ERP = software('Orion', 'Orion ERP', '12.4');
const shown = async (world: World, ctx = world.ctx) => (await world.h.controller.differences({}, ctx)).items;
const only = async (world: World) => { const rows = await shown(world); assert.equal(rows.length, 1, JSON.stringify(rows)); return rows[0]; };
const answer = (world: World, answered: 'take' | 'keep' | null, key: string, deployment?: unknown) =>
  world.h.controller.answerDifferences({ keys: [key], answer: answered, ...(deployment ? { deployments: { [key]: deployment } } : {}) }, world.ctx);
const TAKEN = { updated: 1, skipped: [] };
const deployments = (world: World): Promise<Array<{ id: string; environment: string; name: string | null; servers: string | null }>> => world.mg.query(
  `SELECT ai.id, ai.environment, ai.name, (SELECT string_agg(s.name, ',' ORDER BY s.name) FROM app_asset_assignments aa JOIN assets s ON s.id = aa.asset_id WHERE aa.app_instance_id = ai.id) AS servers
     FROM app_instances ai WHERE ai.tenant_id = $1 ORDER BY ai.environment, ai.name NULLS FIRST`, [world.tenantId]);
const places = async (world: World) => (await deployments(world)).map(({ environment, name, servers }) => [environment, name, servers]);
/** A server of this environment runs the application, which is the one meant. */
async function company(world: World, environment: string, has: string[]): Promise<string> {
  await asset(world, 'crozon', { environment });
  const erp = await inHouse(world, 'Orion ERP', has);
  await read(world, [host('crozon', [ERP])]);
  await decide(world, 'Orion ERP', { action: 'accept' });
  return erp;
}

/** One deployment, in another environment: it is proposed, and any environment without one may get a new one. */
async function testProposed(world: World) {
  await company(world, 'test', ['prod']);
  const [prod] = await deployments(world);
  const row = await only(world);
  assert.deepEqual([row.kind, row.can_take, row.answer, row.deployments!.chosen, row.deployments!.new_in], ['no_deployment', true, null, { id: prod.id }, ['pre_prod', 'qa', 'test', 'dev', 'sandbox']]);
  assert.deepEqual(row.deployments!.in_service.map((one) => [one.id, one.environment, one.alone]), [[prod.id, 'prod', true]]);
  assert.deepEqual(await answer(world, 'take', row.key), TAKEN, 'without a choice, the one proposed');
  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual([preview.applications.assigned, preview.applications.deployments.created, preview.applications.items[0].environment], [1, 0, 'prod']);
  assert.deepEqual(await places(world), [['prod', null, null]], 'nothing before Apply');
  await apply(world, { digest: preview.digest });
  assert.deepEqual([await places(world), await shown(world)], [[['prod', null, 'crozon']], []]);
}

/** A new one, in the environment chosen: kept, read again, said, then written there. */
async function testNewOne(world: World) {
  await company(world, 'test', ['prod', 'pre_prod']);
  const row = await only(world);
  assert.deepEqual(row.deployments!.chosen, { environment: 'test' }, 'several deployments: a new one where the server is');
  assert.deepEqual(await answer(world, 'take', row.key, { environment: 'qa' }), TAKEN);
  await read(world, [host('crozon', [ERP])]);
  const kept = await only(world);
  assert.deepEqual([kept.answer, kept.deployments!.chosen], ['take', { environment: 'qa' }], 'the same reading asks nothing');
  const [said] = await world.mg.query(`SELECT after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'inventory_differences'`, [world.tenantId]);
  assert.deepEqual([said.after_json.answer, said.after_json.environment, said.after_json.app_instance_id], ['take', 'qa', null]);
  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual(preview.applications.deployments.items.map(({ environment }) => environment), ['qa']);
  await apply(world, { digest: preview.digest });
  assert.deepEqual([await places(world), await shown(world)], [[['pre_prod', null, null], ['prod', null, null], ['qa', null, 'crozon']], []]);
  assert.equal((await apply(world)).id, null, 'once');
}

/** Two deployments in the environment of the server: one is chosen, and nothing is proposed. The names say which is which. */
async function testAmongTwo(world: World) {
  const erp = await company(world, 'prod', ['prod']);
  const second = await id(world.mg, `INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Bretagne')`, [world.tenantId, erp]);
  const row = await only(world);
  assert.deepEqual([row.kind, row.can_take, row.deployments!.chosen, row.deployments!.in_service.map(({ name, alone }) => [name, alone])], ['several_deployments', true, null, [[null, false], ['Bretagne', false]]]);
  assert.deepEqual(row.deployments!.in_service.map(({ companies }) => companies), [null, null], 'this person does not read the companies');
  const reads = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin', applications: 'admin', companies: 'reader' });
  assert.deepEqual((await shown(world, reads))[0].deployments!.in_service.map(({ companies }) => companies), [[], []]);
  assert.deepEqual(await answer(world, 'take', row.key), { updated: 0, skipped: [{ id: row.key, reason: 'deployment_missing' }] });
  assert.deepEqual(await answer(world, 'take', row.key, { id: second }), TAKEN);
  await apply(world);
  assert.deepEqual(await places(world), [['prod', null, null], ['prod', 'Bretagne', 'crozon']]);
}

/** The deployment chosen is retired since, or gone: a question again. One created since where a new one was asked is that one. */
async function testStale(world: World) {
  const erp = await company(world, 'test', ['prod', 'qa']);
  const [prod, qa] = await deployments(world);
  const { key } = await only(world);
  await answer(world, 'take', key, { id: qa.id });
  await world.mg.query(`UPDATE app_instances SET lifecycle = 'retired' WHERE id = $1`, [qa.id]);
  const back = await only(world);
  assert.deepEqual([back.answer, back.deployments!.chosen], [null, { id: prod.id }]);
  assert.deepEqual([(await apply(world)).applications.assigned, (await places(world)).some(([, , servers]) => servers)], [0, false], 'and nothing is written');
  assert.deepEqual(await answer(world, 'take', key, { id: qa.id }), { updated: 0, skipped: [{ id: key, reason: 'changed' }] });
  await answer(world, 'take', key, { environment: 'dev' });
  const dev = await id(world.mg, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'dev')`, [world.tenantId, erp]);
  const kept = await only(world);
  assert.deepEqual([kept.answer, kept.deployments!.chosen], ['take', { id: dev }]);
  const report = await apply(world);
  assert.deepEqual([report.applications.deployments.created, (await places(world)).filter(([, , servers]) => servers)], [0, [['dev', null, 'crozon']]]);
}

/** The only deployment of the server's environment: no question. A new application says the environment of its deployment. */
async function testNoQuestion(world: World) {
  await company(world, 'prod', ['prod', 'test']);
  assert.deepEqual(await shown(world), []);
  await asset(world, 'camaret', { environment: 'qa' });
  await read(world, [host('camaret', [software('In-house', 'cheese-control', '4')])], false);
  await decide(world, 'cheese-control', { action: 'link', target: { kind: 'new_application', name: 'Cheese Control', editor: 'In-house' } });
  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual(preview.applications.items.map(({ server, environment }) => [server.name, environment]).sort(), [['camaret', 'qa'], ['crozon', 'prod']]);
}

/** Taken off its server by a person, then put back: where, when its environment does not say it. */
async function testPutBack(world: World) {
  await company(world, 'test', ['prod', 'qa']);
  const { key } = await only(world);
  const [, qa] = await deployments(world);
  await answer(world, 'take', key, { id: qa.id });
  await apply(world);
  await world.mg.query(`DELETE FROM app_asset_assignments WHERE tenant_id = $1`, [world.tenantId]);
  const row = (await shown(world)).find(({ kind }) => kind === 'link_removed')!;
  assert.deepEqual(row.deployments!.chosen, { environment: 'test' });
  await answer(world, 'take', row.key, { id: qa.id });
  await apply(world);
  assert.deepEqual((await places(world)).filter(([, , servers]) => servers), [['qa', null, 'crozon']]);
}

/** Taken off a server whose environment tells its deployment: that one is proposed, another one may be chosen, and the line of the software says nothing more. */
async function testPutBackElsewhere(world: World) {
  await company(world, 'prod', ['prod', 'test']);
  const [prod, test] = await deployments(world);
  await apply(world);
  await world.mg.query(`DELETE FROM app_asset_assignments WHERE tenant_id = $1`, [world.tenantId]);
  const row = (await shown(world)).find(({ kind }) => kind === 'link_removed')!;
  assert.deepEqual(row.deployments!.chosen, { id: prod.id });
  await answer(world, 'take', row.key, { id: test.id });
  assert.deepEqual(await placements(world), []);
  await apply(world);
  assert.deepEqual(await places(world), [['prod', null, null], ['test', null, 'crozon']]);
}

/** What a request may name: a deployment of this application, in this workspace, that the person may write. */
async function testRefusals(world: World) {
  const { controller } = world.h;
  await company(world, 'test', ['prod', 'qa']);
  const { key } = await only(world);
  const other = await inHouse(world, 'Old Till', ['prod']);
  const [elsewhere] = await world.mg.query(`SELECT id FROM app_instances WHERE application_id = $1`, [other]);
  for (const deployment of [{ id: elsewhere.id }, { id: '00000000-0000-4000-8000-000000000000' }]) assert.deepEqual(await answer(world, 'take', key, deployment), { updated: 0, skipped: [{ id: key, reason: 'changed' }] });
  for (const deployment of [{ id: 'x' }, { environment: 'x' }, {}, null, { id: elsewhere.id, environment: 'test' }]) await refused(world, () => controller.answerDifferences({ keys: [key], answer: 'take', deployments: { [key]: deployment } }, world.ctx), 400);
  await refused(world, () => controller.answerDifferences({ keys: [key], answer: 'take', deployments: 'x' }, world.ctx), 400);
  const outsider = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' });
  assert.equal(JSON.stringify(await shown(world, outsider)).includes('in_service'), false);
  assert.equal((await controller.answerDifferences({ keys: [key], answer: 'take', deployments: { [key]: { environment: 'dev' } } }, outsider)).updated, 0);
  assert.equal((await softwareNamed(world, 'Orion ERP')).state, 'applied', 'nothing to write yet');
}

/** The companies of the application, those a deployment may serve. */
async function companies(world: World, applicationId: string, ...names: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    ids.push(await id(world.mg, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lorient')`, [world.tenantId, name]));
    await world.mg.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [world.tenantId, applicationId, ids.at(-1)]);
  }
  return ids;
}
/** Everything a person of the inventory may read, the companies included. */
const reader = (world: World) => contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin', applications: 'admin', companies: 'reader' });
const placedRows = async (world: World, query: Record<string, unknown> = {}) => (await world.h.controller.differences({ kind: 'deployment_proposed', ...query }, reader(world))).items;
const keyOf = async (world: World, server: string) => (await placedRows(world)).find((row) => row.server.name === server)!.key;
const placements = async (world: World) => (await world.h.controller.preview({}, reader(world))).applications.placements!;
/** A second server of the same environment, that runs the application too. */
async function twoServers(world: World): Promise<string> {
  await asset(world, 'camaret', { environment: 'prod' });
  const erp = await company(world, 'prod', ['prod']);
  await read(world, [host('camaret', [ERP])], false);
  return erp;
}

/**
 * Two servers go to the only deployment of their environment, without a question: the preview says so. One of them is
 * another company's: it gets a second deployment there, and the other one still goes where it was said to.
 */
async function testPlaceChanged(world: World) {
  const erp = await twoServers(world);
  const [prod] = await deployments(world);
  const [bretagne, armor] = await companies(world, erp, 'Bretagne SAS', 'Armor SA');
  const [before] = await placements(world);
  assert.deepEqual(before.groups, [{ chosen: { id: prod.id }, servers: 2, items: ['camaret', 'crozon'] }]);
  assert.deepEqual([before.application.kind, before.companies, before.in_service.map(({ id: one }) => one), before.new_in.includes('prod')], ['application', [{ id: armor, name: 'Armor SA' }, { id: bretagne, name: 'Bretagne SAS' }], [prod.id], false]);
  assert.deepEqual((await placedRows(world, { application: erp })).map(({ server, can_take, answer: given, deployments: found }) => [server.name, can_take, given, found!.environment, found!.chosen]).sort(), [['camaret', true, null, 'prod', { id: prod.id }], ['crozon', true, null, 'prod', { id: prod.id }]]);
  assert.deepEqual(await placedRows(world, { application: bretagne }), []);

  const chosen = { environment: 'prod', name: ' Bretagne ', company_ids: [bretagne.toUpperCase()] };
  const digest = (await world.h.controller.preview({}, world.ctx)).digest;
  assert.deepEqual(await answer(world, 'take', await keyOf(world, 'camaret'), chosen), TAKEN);
  const kept = { environment: 'prod', name: 'Bretagne', company_ids: [bretagne] };
  assert.deepEqual((await placements(world))[0].groups, [{ chosen: { id: prod.id }, servers: 1, items: ['crozon'] }, { chosen: kept, servers: 1, items: ['camaret'] }]);
  const page = await world.h.controller.differences({}, world.ctx);
  assert.deepEqual([page.items, page.counts], [[], { open: 0, take: 0, keep: 0 }], 'where a server goes is no difference');
  const [said] = await world.mg.query(`SELECT after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'inventory_differences'`, [world.tenantId]);
  assert.deepEqual([said.after_json.difference, said.after_json.environment, said.after_json.deployment_name, said.after_json.company_ids], ['deployment_proposed', 'prod', 'Bretagne', [bretagne]]);
  await refused(world, () => world.h.controller.apply({ digest }, world.ctx), 409);

  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual([preview.applications.deployments.items.map(({ environment, deployment_name }) => [environment, deployment_name]), preview.differences], [[['prod', 'Bretagne']], 0]);
  const report = await apply(world, { digest: preview.digest });
  assert.deepEqual(report.applications.items.map(({ server, deployment_name }) => [server.name, deployment_name]).sort(), [['camaret', 'Bretagne'], ['crozon', null]]);
  assert.deepEqual([await places(world), await shown(world), await placedRows(world)], [[['prod', null, 'crozon'], ['prod', 'Bretagne', 'camaret']], [], []]);
  assert.deepEqual(await world.mg.query(`SELECT l.company_id FROM app_instance_companies l JOIN app_instances ai ON ai.id = l.app_instance_id WHERE ai.name = 'Bretagne' AND ai.tenant_id = $1`, [world.tenantId]), [{ company_id: bretagne }]);
  const [{ kept: left }] = await world.mg.query(`SELECT count(*)::int AS kept FROM asset_external_links WHERE tenant_id = $1 AND proposal ? 'answers'`, [world.tenantId]);
  assert.equal(left, 0, 'the answer was written: it is forgotten');
  assert.equal((await apply(world)).id, null, 'once');
}

/** An answer is taken back: the server goes where Kadratis proposed. Another deployment of the application is chosen as well. */
async function testPlaceTakenBack(world: World) {
  await company(world, 'prod', ['prod', 'test']);
  const [prod, test] = await deployments(world);
  const key = await keyOf(world, 'crozon');
  assert.deepEqual(await answer(world, 'take', key, { id: test.id }), TAKEN);
  assert.deepEqual((await placements(world))[0].groups[0].chosen, { id: test.id });
  assert.deepEqual(await answer(world, null, key), TAKEN);
  assert.deepEqual((await placements(world))[0].groups[0].chosen, { id: prod.id });
  await answer(world, 'take', key, { id: test.id });
  await world.mg.query(`UPDATE app_instances SET lifecycle = 'retired' WHERE id = $1`, [test.id]);
  assert.deepEqual((await placements(world))[0].groups[0].chosen, { id: prod.id }, 'the one chosen is gone: the one proposed');
}

/** Two servers a question is asked about get the same new deployment: it is created once, beside those of their environment. */
async function testOneForTwo(world: World) {
  const erp = await twoServers(world);
  await world.mg.query(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'prod', 'Bretagne')`, [world.tenantId, erp]);
  const rows = await shown(world);
  assert.deepEqual(rows.map(({ kind }) => kind), ['several_deployments', 'several_deployments']);
  assert.deepEqual(await placements(world), [], 'a question places nothing by itself');
  for (const [index, { key }] of rows.entries()) assert.deepEqual(await answer(world, 'take', key, { environment: 'prod', name: index ? 'SUD' : 'Sud', company_ids: [] }), TAKEN);
  assert.deepEqual((await world.h.controller.differences({}, world.ctx)).counts, { open: 0, take: 2, keep: 0 });
  const report = await apply(world);
  assert.deepEqual([report.applications.deployments.created, (await places(world)).filter(([, , servers]) => servers).map(([environment, name, servers]) => [environment, name!.toLowerCase(), servers])], [1, [['prod', 'sud', 'camaret,crozon']]]);
}

/** One that is there already is that one; one the application cannot get is refused when it is asked, with the reason. */
async function testUncreatable(world: World) {
  const erp = await company(world, 'prod', ['prod']);
  const [own] = await companies(world, erp, 'Armor SA');
  const other = await id(world.mg, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Elsewhere SA', 'FR', 'Brest')`, [world.tenantId]);
  const armor = await id(world.mg, `INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, 'test', 'Armor')`, [world.tenantId, erp]);
  await world.mg.query(`INSERT INTO app_instances (tenant_id, application_id, environment, name, lifecycle) VALUES ($1, $2, 'prod', 'Old', 'retired')`, [world.tenantId, erp]);
  const key = await keyOf(world, 'crozon');
  const why = async (deployment: unknown) => (await answer(world, 'take', key, deployment)).skipped.map(({ reason }) => reason);
  assert.deepEqual(await why({ environment: 'prod', name: 'old', company_ids: [] }), ['deployment_environment_taken']);
  assert.deepEqual(await why({ environment: 'prod', name: 'x'.repeat(500), company_ids: [] }), ['deployment_name_too_long']);
  assert.deepEqual(await why({ environment: 'prod', name: 'Else', company_ids: [other] }), ['changed']);
  assert.deepEqual(await why({ environment: 'test', name: ' ARMOR', company_ids: [] }), []);
  assert.deepEqual((await placements(world))[0].groups[0].chosen, { id: armor });
  for (const deployment of [{ environment: 'prod', name: 'x' }, { environment: 'prod', company_ids: 'x' }, { environment: 'prod', company_ids: ['x'] }, { environment: 'prod', name: 3, company_ids: [] }, { id: armor, company_ids: [own] }, { environment: 'x', company_ids: [] }]) {
    await refused(world, () => world.h.controller.answerDifferences({ keys: [key], answer: 'take', deployments: { [key]: deployment } }, world.ctx), 400);
  }
}

/** The companies are for who reads them, and the deployments for who writes the application. */
async function testPlaceRights(world: World) {
  const erp = await company(world, 'prod', ['prod']);
  const [armor] = await companies(world, erp, 'Armor SA');
  await answer(world, 'take', await keyOf(world, 'crozon'), { environment: 'prod', name: 'Armor', company_ids: [armor] });
  for (const read of [(await world.h.controller.preview({}, world.ctx)).applications.placements, (await world.h.controller.differences({ kind: 'deployment_proposed' }, world.ctx)).items]) {
    const text = JSON.stringify(read);
    assert.deepEqual([text.includes(armor), text.includes('Armor SA'), text.includes('"companies":null'), text.includes('"name":"Armor"')], [false, false, true, true]);
  }
  const outsider = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' });
  assert.deepEqual([(await world.h.controller.preview({}, outsider)).applications.placements, (await world.h.controller.differences({ kind: 'deployment_proposed' }, outsider)).items], [[], []]);
}

/** A reading that writes by itself, and an application limited to some rows, put the server where the person said; they leave the answers about the others. */
async function testPlaceAlone(world: World) {
  const applying = world.h.get('inventory/inventory-apply.service', 'InventoryApplyService');
  const opts = { manager: world.mg, tenantId: world.tenantId, userId: null };
  await asset(world, 'camaret', { environment: 'prod' });
  await company(world, 'prod', ['prod', 'test']);
  await read(world, [host('camaret', [software('Orion', 'Orion Desk', '3')])], false);
  await decide(world, 'Orion Desk', { action: 'link', target: { kind: 'new', name: 'Orion Desk', editor: 'Orion', as: 'technology' } });
  await apply(world);
  await read(world, [host('camaret', [software('Orion', 'Orion Desk', '3'), ERP])], false);
  const [, test] = await deployments(world);
  await answer(world, 'take', await keyOf(world, 'camaret'), { id: test.id });
  const desk = await softwareNamed(world, 'Orion Desk');
  await world.h.controller.apply({ software_ids: [desk.id] }, world.ctx);
  assert.deepEqual((await placements(world))[0].groups[0].chosen, { id: test.id }, 'another software: the answer stays');
  await applying.apply({ source: 'file', decided: true }, opts, await world.h.rights(world.ctx));
  assert.deepEqual(await places(world), [['prod', null, 'crozon'], ['test', null, 'camaret']]);
}

void runInventorySpec('inventory deployments', [testProposed, testNewOne, testAmongTwo, testStale, testNoQuestion, testPutBack, testPutBackElsewhere, testRefusals, testPlaceChanged, testPlaceTakenBack, testOneForTwo, testUncreatable, testPlaceRights, testPlaceAlone]);
