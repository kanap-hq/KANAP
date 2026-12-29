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

void runInventorySpec('inventory deployments', [testProposed, testNewOne, testAmongTwo, testStale, testNoQuestion, testPutBack, testRefusals]);
