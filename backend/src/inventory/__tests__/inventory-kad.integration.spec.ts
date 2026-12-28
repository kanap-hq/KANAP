// @database-spec
import * as assert from 'node:assert/strict';
import {
  application, asset, contextOf, createHarness, host, linksOf, published, read, refused, rolledBack, rowsOf, seed, serverNamed, software, softwareNamed, technology,
  type World,
} from './inventory.fixtures';

// What Kad may answer by himself (lot V6a of 26.12.5): the choices of a closed list, under a person's
// decision, and nothing on the records before Apply. He is played here: the model is lot V6k's.

const optsOf = (world: World) => ({ manager: world.mg, tenantId: world.tenantId, userId: world.userId });
const rightsOf = (world: World, ctx = world.ctx) => world.h.rights(ctx);
const questions = async (world: World, ctx = world.ctx) => world.h.lists.questions({ limit: 200 }, optsOf(world), await rightsOf(world, ctx));
const answer = async (world: World, answers: { software?: unknown[]; servers?: unknown[] }, ctx = world.ctx) =>
  world.h.lists.answerAsKad(answers as any, optsOf(world), await rightsOf(world, ctx));
const asked = async (world: World, name: string) => {
  const { software: list, servers } = await questions(world);
  return [...list.items, ...servers.items].find((item) => item.name === name) as any;
};
const why = 'The publisher and the name are those of the product.';
const RECORDS = ['asset_technologies', 'technologies', 'technology_versions', 'assets', 'app_asset_assignments'];

/** Orion Editor is a technology of another publisher, Orion Suite is published by its own, nobody knows Alpha Tool. */
async function company(world: World) {
  const srv = await asset(world, 'quimper-app');
  const editor = await technology(world, 'Orion Editor', 'Contoso', ['3.1']);
  await published(world.mg, 'Orion', 'Orion Suite', 2);
  const [{ cve_id }] = await world.mg.query(`SELECT cve_id FROM vulnerability_cve_affected WHERE product = 'Orion Suite' ORDER BY cve_id LIMIT 1`);
  await world.mg.query(`INSERT INTO vulnerability_cves (cve_id, cisa_kev) VALUES ($1, true)`, [cve_id]);
  const hosts = () => [
    host('quimper-app', [software('Northwind', 'Orion Editor', '3.1'), software(null, 'Orion Suite', '6.0'), software('Contoso', 'Alpha Tool', '1.0'), software('Ubuntu', 'adduser', '3.137ubuntu1'), software('Ubuntu', 'libssl3t64', '3.0.13-0ubuntu3.6'), software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')], {}, { name: 'Ubuntu 24.04.4 LTS', version: '24.04.4' }),
  ];
  await read(world, hosts());
  return { srv, editor, hosts };
}

/** What he is given: each question once, its closed list, and what the server knows of each candidate. */
async function testQuestions(world: World) {
  const { controller } = world.h;
  const { editor } = await company(world);
  const { software: list, servers } = await questions(world);
  assert.deepEqual([list.items.map(({ name }) => name).sort(), servers.total], [['Alpha Tool', 'Orion Editor', 'Orion Suite'], 0]);
  assert.deepEqual((await asked(world, 'Alpha Tool')).choices, ['set_aside', 'ask_person']);

  const other = await asked(world, 'Orion Editor');
  assert.deepEqual(other.choices, [`technology:${editor.id}`, 'set_aside', 'ask_person']);
  const [candidate] = other.candidates;
  assert.deepEqual([candidate.choice, candidate.same_publisher, candidate.exact_name, candidate.known_cves, candidate.known_exploited], [other.choices[0], false, true, null, null]);
  assert.deepEqual([other.platforms, other.to_confirm, other.for_person], [['Ubuntu 24.04.4 LTS'], false, false]);
  const suite = await asked(world, 'Orion Suite');
  assert.deepEqual([suite.candidates[0].same_publisher, suite.candidates[0].exact_name, suite.candidates[0].known_cves, suite.candidates[0].known_exploited], [null, true, 2, 1]);
  assert.deepEqual([suite.known_cves, suite.known_exploited], [2, 1]);

  // The screen reads the same rows, by reason; a package of a distribution says that its CVE are to confirm.
  const summary = await controller.summary(world.ctx);
  assert.deepEqual(summary.set_aside_reasons, { software: { distribution_package: 1, library: 1 }, servers: {} });
  assert.deepEqual((await controller.software({ state: 'set_aside', reason: 'library' }, world.ctx)).items.map(({ name, to_confirm }) => [name, to_confirm]), [['libssl3t64', true]]);
  assert.equal((await controller.software({ state: 'to_decide', reason: 'library' }, world.ctx)).total, 0);
  assert.equal((await controller.servers({ state: 'ready', reason: 'name' }, world.ctx)).total, 1);
  assert.equal((await controller.servers({ state: 'ready', reason: 'serial' }, world.ctx)).total, 0);
  await refused(world, () => controller.software({ reason: 'nonsense' }, world.ctx), 400);
  await refused(world, () => controller.servers({ reason: 'library' }, world.ctx), 400);
}

/** His answers: written as his, with why, in the lists alone; kept by the next readings; then applied as the others. */
async function testAnswers(world: World) {
  const { controller } = world.h;
  const { srv, editor, hosts } = await company(world);
  const before = await rowsOf(world);
  const [orion, suite, alpha] = [await asked(world, 'Orion Editor'), await asked(world, 'Orion Suite'), await asked(world, 'Alpha Tool')];
  const ready = await softwareNamed(world, 'apache2');
  const nowhere = '00000000-0000-4000-8000-000000000000';

  const wrong = await answer(world, { software: [
    { id: orion.id, choice: suite.choices[0], why }, { id: suite.id, choice: 'new:Orion Suite', why }, { id: alpha.id, choice: 'accept', why }, { id: ready.id, choice: 'set_aside', why }, { id: nowhere, choice: 'set_aside', why },
  ] });
  assert.deepEqual([wrong.software.updated, wrong.software.skipped.map(({ reason }) => reason)], [0, ['not_a_choice', 'not_a_choice', 'not_a_choice', 'not_asked', 'not_found']]);
  assert.deepEqual(await rowsOf(world), before, 'a refused answer writes nothing');
  await refused(world, () => answer(world, { software: [{ id: orion.id, choice: 'set_aside' }] }), 400);
  await refused(world, () => answer(world, { software: [{ id: 'x', choice: 'set_aside', why }] }), 400);

  const given = await answer(world, { software: [{ id: orion.id, choice: orion.choices[0], why }, { id: suite.id, choice: suite.choices[0], why }, { id: alpha.id, choice: 'set_aside', why: 'x'.repeat(900) }] });
  assert.deepEqual([given.software.updated, given.software.skipped], [3, []]);
  const after = await rowsOf(world);
  for (const table of RECORDS) assert.equal(after[table], before[table], `${table}: nothing before Apply`);
  const mine = await softwareNamed(world, 'Orion Editor');
  assert.deepEqual([mine.state, mine.reason, mine.decided_by, mine.decided_by_name, mine.decision_note, mine.target.id, mine.for_person], ['ready', 'kad', 'kad', null, why, editor.id, false]);
  const aside = await softwareNamed(world, 'Alpha Tool');
  assert.deepEqual([aside.state, aside.reason, aside.decision_note.length], ['set_aside', 'kad', 500]);
  assert.deepEqual((await controller.summary(world.ctx)).decided_by_kad, { software: 3, servers: 0 });
  assert.equal((await controller.software({ state: 'ready', decided_by: 'kad' }, world.ctx)).total, 2);
  assert.equal((await controller.software({ state: 'ready', decided_by: 'rule' }, world.ctx)).total, 1);
  const { history } = await controller.softwareDetail(mine.id, {}, world.ctx);
  assert.deepEqual([history.length, (history[0].before as any).decided_by, (history[0].after as any).decided_by, (history[0].after as any).note, history[0].by], [1, 'rule', 'kad', why, 'Ada Martin']);
  assert.deepEqual((await answer(world, { software: [{ id: orion.id, choice: 'set_aside', why }] })).software.skipped, [{ id: orion.id, reason: 'not_asked' }], 'not twice');

  const settled = await rowsOf(world);
  await read(world, hosts());
  assert.deepEqual(await rowsOf(world), settled, 'kept from one reading to the next');
  await controller.apply({}, world.ctx);
  assert.deepEqual((await linksOf(world, srv)).filter(({ technology: name }) => name.startsWith('Orion')).map((row) => [row.technology, row.version, row.source]), [['Orion Editor', '3.1', 'agent:file'], ['Orion Suite', '6.0', 'agent:file']]);
}

/** A person's word is above his: it replaces his, and he does not come back on it, nor on one they took back. */
async function testPersonWins(world: World) {
  const { controller } = world.h;
  const { hosts } = await company(world);
  const [orion, suite, alpha] = [await asked(world, 'Orion Editor'), await asked(world, 'Orion Suite'), await asked(world, 'Alpha Tool')];
  // Decided by a person first.
  await controller.decideSoftware({ ids: [alpha.id], decision: { action: 'set_aside' }, note: 'An old tool of ours.' }, world.ctx);
  assert.equal((await softwareNamed(world, 'Alpha Tool')).decision_note, 'An old tool of ours.');
  assert.equal((await answer(world, { software: [{ id: alpha.id, choice: 'set_aside', why }] })).software.skipped[0].reason, 'not_asked');
  // Decided by Kad, then otherwise by a person.
  await answer(world, { software: [{ id: orion.id, choice: orion.choices[0], why }, { id: suite.id, choice: suite.choices[0], why }] });
  await controller.decideSoftware({ ids: [orion.id], decision: { action: 'set_aside' } }, world.ctx);
  const theirs = await softwareNamed(world, 'Orion Editor');
  assert.deepEqual([theirs.state, theirs.decided_by, theirs.decided_by_name, theirs.decision_note], ['set_aside', 'person', 'Ada Martin', null]);
  // Taken back: what the rules say, and the question is the person's from then on.
  for (const row of [orion, suite, alpha]) {
    const undone = (await controller.undoSoftware({ ids: [row.id] }, world.ctx)).items[0];
    assert.deepEqual([undone.state, undone.decided_by, undone.decision_note, undone.for_person], ['to_decide', 'rule', null, true], row.name);
  }
  await read(world, hosts());
  assert.equal((await questions(world)).software.total, 0);
  assert.equal((await answer(world, { software: [{ id: suite.id, choice: suite.choices[0], why }] })).software.skipped[0].reason, 'not_asked');
  assert.equal((await softwareNamed(world, 'Orion Suite')).for_person, true);
  assert.equal((await controller.summary(world.ctx)).software.to_decide, 3);
}

/** A target deleted since is a person's question, whoever had chosen it. */
async function testTargetDeleted(world: World) {
  const { editor, hosts } = await company(world);
  const orion = await asked(world, 'Orion Editor');
  await answer(world, { software: [{ id: orion.id, choice: orion.choices[0], why }] });
  await world.mg.query(`DELETE FROM technologies WHERE id = $1`, [editor.id]);
  for (const step of ['before any reading', 'after a reading']) {
    const row = await softwareNamed(world, 'Orion Editor');
    assert.deepEqual([row.state, row.reason, row.for_person], ['to_decide', 'target_deleted', true], step);
    assert.equal((await answer(world, { software: [{ id: orion.id, choice: 'set_aside', why }] })).software.skipped[0].reason, 'not_asked', step);
    await read(world, hosts());
  }
  // A candidate deleted since is no choice, for him nor for a person.
  const second = await technology(world, 'Beta Tool', 'Contoso');
  await read(world, [host('quimper-app', [software('Northwind', 'Beta Tool', '1.0')])]);
  const beta = await asked(world, 'Beta Tool');
  assert.deepEqual(beta.choices, [`technology:${second.id}`, 'set_aside', 'ask_person']);
  await world.mg.query(`DELETE FROM technologies WHERE id = $1`, [second.id]);
  assert.equal((await answer(world, { software: [{ id: beta.id, choice: beta.choices[0], why }] })).software.skipped[0].reason, 'not_a_choice');
  assert.equal((await world.h.controller.decideSoftware({ ids: [beta.id], decision: { action: 'accept' } }, world.ctx)).skipped[0].reason, 'no_candidate');
  assert.deepEqual((await softwareNamed(world, 'Beta Tool')).candidates, []);
}

/** A doubt decides nothing: the question stays with what is missing, and is asked again only once its facts have changed. */
async function testDoubts(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'dinan-app');
  const machine = (name: string, os = 'Ubuntu 24.04.4 LTS') => host(name, [software('Northwind', 'Gamma Tool', '1.0'), software('Northwind', 'Delta Tool', '1.0')], { external_id: 'm1' }, { name: os });
  const again = (name = 'dinan-app.example.test', os?: string) => read(world, [machine(name, os)]);
  await again();
  const before = await rowsOf(world);
  const [gamma, delta, server] = [await asked(world, 'Gamma Tool'), await asked(world, 'Delta Tool'), await asked(world, 'dinan-app.example.test')];
  const missing = 'Nothing says who publishes it.';
  const given = await answer(world, { software: [gamma, delta].map(({ id }) => ({ id, choice: 'ask_person', why: missing })), servers: [{ id: server.id, choice: 'ask_person', why: missing }] });
  assert.deepEqual([given.software.updated, given.software.left, given.servers.updated, given.servers.left], [0, 2, 0, 1]);
  const after = await rowsOf(world);
  for (const table of RECORDS) assert.equal(after[table], before[table], table);
  for (const row of [await softwareNamed(world, 'Gamma Tool'), await serverNamed(world, 'dinan-app.example.test')]) {
    assert.deepEqual([row.state, row.decided_by, row.decision_note, row.for_person], ['to_decide', 'rule', missing, false]);
  }
  const open = async () => { const { software: list, servers } = await questions(world); return [...list.items, ...servers.items].map(({ name }) => name).sort(); };
  assert.deepEqual(await open(), []);
  assert.equal((await answer(world, { software: [{ id: gamma.id, choice: 'set_aside', why }] })).software.skipped[0].reason, 'not_asked');

  // The same reading again: nothing new to look at.
  await again();
  assert.deepEqual(await open(), []);
  assert.equal((await serverNamed(world, 'dinan-app.example.test')).decision_note, missing);
  // A technology of that name since, and another system on the machine: other facts, asked again.
  const known = await technology(world, 'Gamma Tool', 'Contoso');
  await again('dinan-app.example.test', 'Debian 13');
  assert.deepEqual(await open(), ['Gamma Tool', 'dinan-app.example.test']);
  assert.deepEqual([(await softwareNamed(world, 'Gamma Tool')).decision_note, (await serverNamed(world, 'dinan-app.example.test')).decision_note], [null, null]);
  assert.equal((await answer(world, { software: [{ id: gamma.id, choice: `technology:${known.id}`, why }], servers: [{ id: server.id, choice: `asset:${srv}`, why }] })).software.updated, 1);
  // A person decides where he left it.
  assert.equal((await controller.decideSoftware({ ids: [delta.id], decision: { action: 'set_aside' } }, world.ctx)).updated, 1);
  assert.equal((await softwareNamed(world, 'Delta Tool')).decision_note, null);
}

/** An application the person cannot write stays with a person who may, and is not named. */
async function testApplications(world: World) {
  await asset(world, 'auray-app');
  const erp = await application(world, 'Orion ERP', ['prod']);
  await read(world, [host('auray-app', [software('Orion', 'Orion ERP', '12.4')])]);
  const row = await softwareNamed(world, 'Orion ERP');
  for (const permissions of [{ infrastructure: 'admin' }, { infrastructure: 'admin', applications: 'reader' }] as Array<Record<string, string>>) {
    const ctx = contextOf(world.mg, world.tenantId, world.userId, permissions);
    const seen = await questions(world, ctx);
    assert.deepEqual([seen.software.total, JSON.stringify(seen).includes(erp)], [0, false]);
    for (const choice of [`application:${erp}`, 'set_aside']) assert.equal((await answer(world, { software: [{ id: row.id, choice, why }] }, ctx)).software.skipped[0].reason, 'withheld');
  }
  assert.equal((await answer(world, { software: [{ id: row.id, choice: `application:${erp}`, why }] })).software.updated, 1);
  assert.equal((await softwareNamed(world, 'Orion ERP')).target.id, erp);
  // Why is free text: it is read by those who may read the application it speaks of.
  const outsider = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' });
  const { controller } = world.h;
  const detail = await controller.softwareDetail(row.id, {}, outsider);
  assert.deepEqual([detail.decided_by, detail.decision_note, (detail.history[0].after as any).note], ['kad', null, null]);
  assert.equal((await controller.software({ state: 'ready' }, outsider)).items[0].decision_note, null);
  assert.deepEqual([(await softwareNamed(world, 'Orion ERP')).decision_note, ((await controller.softwareDetail(row.id, {}, world.ctx)).history[0].after as any).note], [why, why]);
}

/** Another workspace: neither its questions, nor its rows by their identifiers. */
async function testIsolation(world: World) {
  await company(world);
  await asset(world, 'dinan-app');
  await read(world, [host('dinan-app.example.test', [])], false);
  const [orion, server] = [await asked(world, 'Orion Editor'), await asked(world, 'dinan-app.example.test')];
  const mine = await rowsOf(world);
  const other = await seed(world.h, world.runner);
  const theirs = await questions(other);
  assert.deepEqual([theirs.software.total, theirs.servers.total], [0, 0]);
  const given = await answer(other, { software: [{ id: orion.id, choice: orion.choices[0], why }], servers: [{ id: server.id, choice: server.choices[0], why }] });
  assert.deepEqual([given.software.skipped, given.servers.skipped], [[{ id: orion.id, reason: 'not_found' }], [{ id: server.id, reason: 'not_found' }]]);
  await world.runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [world.tenantId]);
  assert.deepEqual(await rowsOf(world), mine);
}

/** Servers: a record of the list that nothing contradicts. Never a new record, never two machines in one, and none set aside: an unknown machine is no question for him. */
async function testServers(world: World) {
  const { controller } = world.h;
  const short = await asset(world, 'dinan-app');
  const other = await asset(world, 'dinan-other');
  const differs = await asset(world, 'dinan-serial', { serial: 'CZ1234ABCD' });
  await asset(world, 'dinan-old', { status: 'retired' });
  const taken = await asset(world, 'dinan-taken');
  const hosts = () => [
    host('dinan-app.example.test', []), host('dinan-new', [], { kind: 'QEMU' }), host('dinan-serial', [], { serial: 'CZ9999ABCD' }), host('dinan-old', []),
    host('dinan-taken', [], { external_id: 't1' }), host('DINAN-TAKEN', [], { external_id: 't2' }),
  ];
  await read(world, hosts());
  const before = await rowsOf(world);
  const list = (await questions(world)).servers;
  assert.deepEqual(list.items.map(({ name, choices }) => [name, choices]).sort(), [['dinan-app.example.test', [`asset:${short}`, 'ask_person']]]);
  const [candidate] = (await asked(world, 'dinan-app.example.test')).candidates;
  assert.deepEqual([candidate.choice, candidate.same_serial, candidate.same_fqdn, candidate.same_name, candidate.taken, candidate.retired], [`asset:${short}`, null, null, false, false, false]);
  const refusals: Array<[string, string]> = [['dinan-serial', differs], ['dinan-old', other], ['dinan-taken', taken], ['DINAN-TAKEN', taken]];
  for (const [name, assetId] of refusals) {
    const row = await serverNamed(world, name);
    assert.equal(row.for_person, true, name);
    for (const choice of [`asset:${assetId}`, 'set_aside']) assert.deepEqual((await answer(world, { servers: [{ id: row.id, choice, why }] })).servers.skipped, [{ id: row.id, reason: 'not_asked' }], name);
  }
  const vm = await serverNamed(world, 'dinan-new');
  const app = await serverNamed(world, 'dinan-app.example.test');
  for (const [id, choice, reason] of [[vm.id, 'create', 'not_asked'], [vm.id, `asset:${other}`, 'not_asked'], [vm.id, 'set_aside', 'not_asked'], [app.id, `asset:${other}`, 'not_a_choice'], [app.id, 'create', 'not_a_choice'], [app.id, 'set_aside', 'not_a_choice']]) {
    assert.deepEqual((await answer(world, { servers: [{ id, choice, why }] })).servers.skipped, [{ id, reason }], choice);
  }
  assert.deepEqual(await rowsOf(world), before);

  const given = await answer(world, { servers: [{ id: app.id, choice: `asset:${short}`, why }] });
  assert.equal(given.servers.updated, 1);
  const linked = await serverNamed(world, 'dinan-app.example.test');
  assert.deepEqual([linked.state, linked.reason, linked.decided_by, linked.decision_note, linked.asset.id], ['ready', 'kad', 'kad', why, short]);
  assert.deepEqual((await controller.summary(world.ctx)).decided_by_kad, { software: 0, servers: 1 });
  assert.equal((await controller.servers({ state: 'ready', decided_by: 'kad', reason: 'kad' }, world.ctx)).total, 1);
  assert.equal((await rowsOf(world)).assets, before.assets);
  const settled = await rowsOf(world);
  await read(world, hosts());
  assert.deepEqual(await rowsOf(world), settled, 'kept from one reading to the next');

  // Taken back by a person: it is theirs, after another reading too.
  assert.deepEqual((await controller.undoServers({ ids: [app.id] }, world.ctx)).items.map(({ state, for_person }) => [state, for_person]), [['to_decide', true]]);
  await read(world, hosts());
  assert.equal((await questions(world)).servers.total, 0);
  // Away from a complete reading, then back: still theirs.
  await read(world, hosts().filter(({ host: { name } }) => name !== 'dinan-app.example.test'));
  await read(world, hosts());
  assert.equal((await serverNamed(world, 'dinan-app.example.test')).for_person, true);
  assert.equal((await questions(world)).servers.total, 0);
}

/** One record, two machines: his answer does not hold against another machine that has the same right, nor against a person. */
async function testOneRecord(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'redon-app');
  const one = (name: string) => host(name, []);
  await read(world, [one('redon-app.example.test'), one('redon-app.other.test')]);
  const [first, second] = [await serverNamed(world, 'redon-app.example.test'), await serverNamed(world, 'redon-app.other.test')];
  const choice = `asset:${srv}`;
  // Both at once: neither.
  assert.deepEqual((await answer(world, { servers: [{ id: first.id, choice, why }, { id: second.id, choice, why }] })).servers.skipped.map(({ reason }) => reason), ['record_taken', 'record_taken']);
  // One after the other: the second one is refused.
  assert.equal((await answer(world, { servers: [{ id: first.id, choice, why }] })).servers.updated, 1);
  assert.equal((await serverNamed(world, 'redon-app.other.test')).candidates[0].taken, true);
  assert.equal((await answer(world, { servers: [{ id: second.id, choice, why }] })).servers.skipped[0].reason, 'not_asked');
  // A person gives the record to the other one: his answer goes back to being a question.
  assert.equal((await controller.decideServers({ ids: [second.id], decision: { action: 'link', asset_id: srv } }, world.ctx)).updated, 1);
  // Who decided is named, on a server as on a software.
  const given = await serverNamed(world, 'redon-app.other.test');
  assert.deepEqual([given.decided_by, given.decided_by_name], ['person', 'Ada Martin']);
  const back = await serverNamed(world, 'redon-app.example.test');
  assert.deepEqual([back.state, back.reason, back.decided_by, back.decided_by_name, back.for_person], ['to_decide', 'record_taken', 'rule', null, true]);
  await controller.undoServers({ ids: [second.id, first.id] }, world.ctx);

  // A machine named as the record comes later: both are asked.
  const later = await asset(world, 'vitre-app');
  await read(world, [one('vitre-app.example.test')], false);
  const mine = await serverNamed(world, 'vitre-app.example.test');
  assert.equal((await answer(world, { servers: [{ id: mine.id, choice: `asset:${later}`, why }] })).servers.updated, 1);
  await read(world, [one('vitre-app')], false);
  for (const name of ['vitre-app.example.test', 'vitre-app']) assert.deepEqual([(await serverNamed(world, name)).state, (await serverNamed(world, name)).reason], ['to_decide', 'record_taken'], name);
}

/** A link a person typed is theirs, whoever decided for the software. */
async function testTypedLink(world: World) {
  const { srv, editor } = await company(world);
  const older = (await world.mg.query(`INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, '2.0') RETURNING id`, [world.tenantId, editor.id]))[0].id;
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, source, notes) VALUES ($1, $2, $3, $4, '2.0.7', 'manual', 'mine')`, [world.tenantId, srv, editor.id, older]);
  const typed = async () => JSON.stringify(await world.mg.query(`SELECT ctid, * FROM asset_technologies WHERE tenant_id = $1 AND source = 'manual'`, [world.tenantId]));
  const before = await typed();
  const orion = await asked(world, 'Orion Editor');
  assert.equal((await answer(world, { software: [{ id: orion.id, choice: orion.choices[0], why }] })).software.updated, 1);
  await world.h.controller.apply({}, world.ctx);
  assert.equal(await typed(), before);
  assert.equal((await linksOf(world, srv)).filter((row) => row.technology === 'Orion Editor').length, 1);
  assert.equal((await world.h.controller.differences({ kind: 'version_differs' }, world.ctx)).total, 1);
}

/** What he suggests: the question stays, nobody has decided, and Accept takes what the person saw, set aside included. */
async function testSuggested(world: World) {
  const { controller } = world.h;
  const { srv, editor, hosts } = await company(world);
  await asset(world, 'quimper-tools');
  await published(world.mg, 'Alpha Corp', 'Korrigan', 3);
  await published(world.mg, 'Omega Corp', 'Korrigan', 2);
  const all = () => [...hosts(), host('quimper-tools', [software('Northwind', 'Korrigan', '4.2')])];
  await read(world, all());
  const [korrigan, orion, alpha, suite] = [await asked(world, 'Korrigan'), await asked(world, 'Orion Editor'), await asked(world, 'Alpha Tool'), await asked(world, 'Orion Suite')];
  const [first, second] = korrigan.choices;
  const suggest = (row: { id: string }, choice: string) => ({ id: row.id, choice: 'ask_person', why, suggested: { choice, doubt: 'publisher' } });
  const before = await rowsOf(world);
  const wrong = await answer(world, { software: [suggest(korrigan, suite.choices[0]), suggest(suite, 'ask_person'), { ...suggest(alpha, 'set_aside'), choice: 'set_aside' }] });
  assert.deepEqual(wrong.software.skipped.map(({ reason }) => reason), ['not_a_choice', 'not_a_choice', 'not_a_choice']);
  assert.deepEqual(await rowsOf(world), before);

  const ready = (await controller.summary(world.ctx)).software.ready;
  const given = await answer(world, { software: [suggest(korrigan, second), suggest(orion, 'set_aside'), suggest(alpha, 'set_aside')] });
  assert.deepEqual([given.software.updated, given.software.left, given.software.suggested], [0, 3, 3]);
  const summary = await controller.summary(world.ctx);
  assert.deepEqual([summary.software.ready, summary.decided_by_kad, summary.suggested_by_kad], [ready, { software: 0, servers: 0 }, { software: 3, servers: 0 }]);
  const shown = async () => { const row = await softwareNamed(world, 'Korrigan'); return [row.state, row.decided_by, row.target, row.suggested, row.candidates.map(({ choice }: any) => choice), row.decision_note]; };
  const expected = ['to_decide', 'rule', null, second, [second, first], why];
  assert.deepEqual(await shown(), expected);
  const only = async () => (await controller.software({ state: 'to_decide', suggested: 'true' }, world.ctx)).items.map(({ name }) => name).sort();
  assert.deepEqual(await only(), ['Alpha Tool', 'Korrigan', 'Orion Editor']);
  await refused(world, () => controller.software({ suggested: 'maybe' }, world.ctx), 400);
  // The assistant and MCP read the same: suggested, decided by nobody.
  const mcp = { tenantId: world.tenantId, userId: world.userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: world.mg };
  const told: any = await world.h.tools.execute(mcp, 'get_software_inventory', { section: 'software', suggested: true });
  assert.deepEqual(told.items.map((row: any) => [row.name, row.state, row.suggested, row.decided_by]).sort(), [['Alpha Tool', 'to_decide', 'set_aside', 'rule'], ['Korrigan', 'to_decide', second, 'rule'], ['Orion Editor', 'to_decide', 'set_aside', 'rule']]);

  // The next reading, and another order of the same products, keep it. Apply has nothing to write for it.
  await read(world, all());
  assert.deepEqual(await shown(), expected);
  await published(world.mg, 'Omega Corp', 'Korrigan', 9);
  await read(world, all());
  assert.deepEqual([(await softwareNamed(world, 'Korrigan')).suggested, (await softwareNamed(world, 'Korrigan')).decision_note], [second, why]);
  await controller.apply({}, world.ctx);
  assert.equal((await linksOf(world, srv)).some(({ technology: name }) => ['Korrigan', 'Orion Editor'].includes(name)), false);

  // The person saw something else: left as it is.
  const accept = (rows: Array<{ id: string }>, choices?: Record<string, string>) => controller.decideSoftware({ ids: rows.map(({ id }) => id), decision: { action: 'accept' }, choices }, world.ctx);
  const stale = await accept([korrigan, orion, alpha], { [korrigan.id]: first, [orion.id]: `technology:${editor.id}`, [alpha.id]: 'new:alpha tool' });
  assert.deepEqual([stale.updated, stale.skipped.map(({ reason }) => reason)], [0, ['changed', 'changed', 'changed']]);
  // Together: each its suggestion, as the person's decision.
  assert.equal((await accept([korrigan, orion, alpha], { [korrigan.id]: second, [orion.id]: 'set_aside', [alpha.id]: 'set_aside' })).updated, 3);
  const after = await Promise.all(['Korrigan', 'Orion Editor', 'Alpha Tool'].map((name) => softwareNamed(world, name)));
  assert.deepEqual(after.map((row) => [row.state, row.decided_by, row.suggested, row.decision_note]), [['ready', 'person', null, null], ['set_aside', 'person', null, null], ['set_aside', 'person', null, null]]);
  assert.deepEqual([JSON.stringify(after[0].target).toLowerCase().includes(second.split(/[:|]/)[1]), after[1].target], [true, null]);
  const { history } = await controller.softwareDetail(korrigan.id, {}, world.ctx);
  assert.deepEqual([history.length, (history[0].after as any).decided_by, history[0].by], [1, 'person', 'Ada Martin']);
  const back = (await controller.undoSoftware({ ids: [orion.id] }, world.ctx)).items[0];
  assert.deepEqual([back.state, back.for_person, back.suggested], ['to_decide', true, null]);
}

/** A suggestion whose products have changed goes away with its note, and the question is asked again. */
async function testStaleSuggestion(world: World) {
  await asset(world, 'quimper-app');
  await published(world.mg, 'Alpha Corp', 'Korrigan', 3);
  const gone = await technology(world, 'Beta Tool', 'Contoso');
  const all = () => [host('quimper-app', [software('Northwind', 'Korrigan', '4.2'), software('Northwind', 'Beta Tool', '1.0')])];
  await read(world, all());
  const [korrigan, beta] = [await asked(world, 'Korrigan'), await asked(world, 'Beta Tool')];
  await answer(world, { software: [korrigan, beta].map(({ id, choices }) => ({ id, choice: 'ask_person', why, suggested: { choice: choices[0], doubt: 'publisher' } })) });
  // Deleted since, before any reading: neither shown nor accepted.
  await world.mg.query(`DELETE FROM technologies WHERE id = $1`, [gone.id]);
  const shown = await softwareNamed(world, 'Beta Tool');
  assert.deepEqual([shown.suggested, shown.decision_note, shown.candidates], [null, null, []]);
  assert.equal((await world.h.controller.decideSoftware({ ids: [beta.id], decision: { action: 'accept' }, choices: { [beta.id]: beta.choices[0] } }, world.ctx)).updated, 0);
  assert.equal((await world.h.controller.software({ state: 'to_decide', suggested: 'true' }, world.ctx)).total, 1);
  await published(world.mg, 'Omega Corp', 'Korrigan', 2);
  await read(world, all());
  for (const name of ['Korrigan', 'Beta Tool']) {
    const row = await softwareNamed(world, name);
    assert.deepEqual([row.suggested, row.decision_note], [null, null], name);
    assert.ok(await asked(world, name), 'asked again');
  }
  assert.deepEqual((await world.h.controller.summary(world.ctx)).suggested_by_kad, { software: 0, servers: 0 });
}

/** An application he suggests is named to those who may see it alone, its reason too. */
async function testSuggestedApplication(world: World) {
  const { controller } = world.h;
  await asset(world, 'auray-app');
  const erp = await application(world, 'Orion ERP', ['prod']);
  await read(world, [host('auray-app', [software('Orion', 'Orion ERP', '12.4')])]);
  const row = await asked(world, 'Orion ERP');
  const choice = `application:${erp}`;
  await answer(world, { software: [{ id: row.id, choice: 'ask_person', why, suggested: { choice, doubt: 'publisher' } }] });
  assert.equal((await softwareNamed(world, 'Orion ERP')).suggested, choice);
  const outsider = contextOf(world.mg, world.tenantId, world.userId, { infrastructure: 'admin' });
  const seen = (await controller.software({ state: 'to_decide' }, outsider)).items[0];
  assert.deepEqual([seen.suggested, seen.decision_note, JSON.stringify(seen).includes(erp)], [null, null, false]);
  assert.equal((await controller.software({ state: 'to_decide', suggested: 'true' }, outsider)).total, 0);
  assert.deepEqual((await controller.decideSoftware({ ids: [row.id], decision: { action: 'accept' } }, outsider)).skipped, [{ id: row.id, reason: 'withheld' }]);
  assert.equal((await controller.decideSoftware({ ids: [row.id], decision: { action: 'accept' }, choices: { [row.id]: choice } }, world.ctx)).updated, 1);
  assert.equal((await softwareNamed(world, 'Orion ERP')).target.id, erp);
}

/** Two machines he suggests one record for: accepted together, neither; one alone takes it, and the other has no suggestion any more. */
async function testSuggestedServers(world: World) {
  const { controller } = world.h;
  const srv = await asset(world, 'redon-app');
  const machines = (os = 'Debian 12') => ['redon-app.example.test', 'redon-app.other.test'].map((name) => host(name, [], {}, { name: os }));
  await read(world, machines());
  const names = ['redon-app.example.test', 'redon-app.other.test'];
  const [first, second] = [await asked(world, names[0]), await asked(world, names[1])];
  const choice = `asset:${srv}`;
  const suggest = () => answer(world, { servers: [first, second].map(({ id }) => ({ id, choice: 'ask_person', why, suggested: { choice, doubt: 'same_record' } })) });
  assert.deepEqual([(await suggest()).servers.suggested, (await controller.summary(world.ctx)).suggested_by_kad], [2, { software: 0, servers: 2 }]);
  assert.equal((await controller.servers({ state: 'to_decide', suggested: 'true' }, world.ctx)).total, 2);
  await read(world, machines());
  const row = await serverNamed(world, names[0]);
  assert.deepEqual([row.state, row.decided_by, row.suggested, row.candidates[0].choice, row.decision_note], ['to_decide', 'rule', choice, choice, why]);
  // Another system on the machine: other facts, and he is asked again.
  await read(world, machines('Ubuntu 24.04'));
  assert.deepEqual([(await serverNamed(world, names[0])).suggested, (await serverNamed(world, names[0])).decision_note], [null, null]);
  await suggest();

  const accept = (rows: Array<{ id: string }>, seen = choice) => controller.decideServers({ ids: rows.map(({ id }) => id), decision: { action: 'accept' }, choices: Object.fromEntries(rows.map(({ id }) => [id, seen])) }, world.ctx);
  assert.deepEqual((await accept([first, second])).skipped.map(({ reason }) => reason), ['record_taken', 'record_taken']);
  assert.deepEqual((await accept([first], `asset:${first.id}`)).skipped, [{ id: first.id, reason: 'changed' }]);
  assert.equal((await accept([first])).updated, 1);
  const linked = await serverNamed(world, names[0]);
  assert.deepEqual([linked.state, linked.decided_by, linked.asset.id, linked.suggested], ['ready', 'person', srv, null]);
  const other = await serverNamed(world, names[1]);
  assert.deepEqual([other.state, other.suggested, other.decision_note], ['to_decide', null, null]);
}

async function main() {
  const h = await createHarness();
  const failures: string[] = [];
  for (const test of [testQuestions, testAnswers, testPersonWins, testTargetDeleted, testDoubts, testApplications, testServers, testOneRecord, testTypedLink, testIsolation, testSuggested, testStaleSuggestion, testSuggestedApplication, testSuggestedServers]) {
    if (process.env.ONLY && process.env.ONLY !== test.name) continue;
    try { await rolledBack(h, test); } catch (error) { failures.push(`${test.name}: ${(error as Error).stack?.split('\n').slice(0, 14).join('\n')}`); }
  }
  await h.close();
  if (failures.length > 0) { console.error(`${failures.length} failing\n${failures.join('\n\n')}`); process.exit(1); }
  console.log('software inventory, Kad: ok');
  process.exit(0);
}

void main();
