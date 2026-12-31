// @database-spec
import * as assert from 'node:assert/strict';
import { apply, application, asset, decide, host, id, inHouse, linksOf, published, read, runInventorySpec, seed, software, softwareNamed, type World } from './inventory.fixtures';

// Two records for one thing: an application and a technology of its name, which only a person puts side by side, and a
// record typed by hand, which Apply completes with what the inventory knows of the product.

const optsOf = (world: World) => ({ manager: world.mg, tenantId: world.tenantId, userId: world.userId });
const byKad = async (world: World, name: string, choice: string) =>
  world.h.lists.answerAsKad({ software: [{ id: (await softwareNamed(world, name)).id, choice, why: 'The same product.' }] } as any, optsOf(world), await world.h.rights(world.ctx));
const records = (world: World): Promise<Array<{ name: string; kind: string; editor: string | null; catalog_key: string | null; cve_names: any[] }>> =>
  world.mg.query(`SELECT name, kind, editor, catalog_key, cve_names FROM technologies WHERE tenant_id = $1 AND kind <> 'application' ORDER BY name`, [world.tenantId]);
const namesOf = async (world: World) => (await records(world)).map(({ name }) => name);
const DESK = software('Orion', 'Orion Desk', '3.1');
const stored = async (world: World, name: string) => (await world.mg.query(`SELECT state, reason, target_kind, decided_as FROM inventory_software WHERE tenant_id = $1 AND name = $2`, [world.tenantId, name]))[0];

/** Kad chose the published product while the publisher was not given: his decision creates a record. */
async function decidedByKad(world: World): Promise<void> {
  await asset(world, 'pontivy');
  await published(world.mg, 'Orion', 'Orion Desk', 3);
  await read(world, [host('pontivy', [software(null, 'Orion Desk', '3.1')])]);
  const row = await softwareNamed(world, 'Orion Desk');
  assert.deepEqual([row.state, row.reason], ['to_decide', 'publisher_missing']);
  assert.equal((await byKad(world, 'Orion Desk', row.candidates[0].choice)).software.updated, 1);
  assert.deepEqual(await stored(world, 'Orion Desk'), { state: 'ready', reason: 'kad', target_kind: 'cve_name', decided_as: 'kad' });
}

/** What Kad decided is read again once an application has that name, and the history says it. */
async function testKadReadAgain(world: World) {
  await decidedByKad(world);
  const again = () => read(world, [host('pontivy', [software(null, 'Orion Desk', '3.1')])]);
  await again();
  assert.equal((await stored(world, 'Orion Desk')).decided_as, 'kad', 'nothing new: it stays');
  await application(world, 'Orion Desk', ['prod']);
  await again();
  assert.deepEqual(await stored(world, 'Orion Desk'), { state: 'ready', reason: 'application_name', target_kind: 'application', decided_as: null });
  const [entry] = await world.mg.query(`SELECT before_json->>'decision_maker' AS before, after_json->>'decision_maker' AS after FROM audit_log WHERE tenant_id = $1 AND table_name = 'inventory_software' ORDER BY created_at DESC, id LIMIT 1`, [world.tenantId]);
  assert.deepEqual(entry, { before: 'kad', after: 'rule' });
  await apply(world);
  assert.deepEqual(await namesOf(world), [], 'the server is on the application, and nothing is created beside it');
}

/** The other lines of a product do not follow a decision that is read again. */
async function testNoFollower(world: World) {
  await decidedByKad(world);
  await application(world, 'Orion Desk', ['prod']);
  await read(world, [host('pontivy', [software(null, 'Orion Desk', '3.1'), DESK])]);
  const rows = await world.mg.query(`SELECT target_kind, decided_as FROM inventory_software WHERE tenant_id = $1`, [world.tenantId]);
  assert.deepEqual(rows, [{ target_kind: 'application', decided_as: null }, { target_kind: 'application', decided_as: null }]);
}

/** A person's word stays, and is written: the technology beside the application. */
async function testPersonKept(world: World) {
  await asset(world, 'pontivy');
  await published(world.mg, 'Orion', 'Orion Desk', 3);
  await application(world, 'Orion Desk', ['prod']);
  await read(world, [host('pontivy', [DESK])]);
  await decide(world, 'Orion Desk', { action: 'link', target: { kind: 'cve_name', vendor: 'Orion', product: 'Orion Desk', as: 'technology' } });
  await read(world, [host('pontivy', [DESK])]);
  assert.equal((await stored(world, 'Orion Desk')).decided_as, 'person');
  const report = await apply(world);
  assert.deepEqual([report.refused.total, report.technologies.created, await namesOf(world)], [0, 1, ['Orion Desk']]);
}

/** An application came between the reading and the button: no second record, and the question says why. The rest is written. */
async function testLastGuard(world: World) {
  for (const decision of ['kad', 'rule'] as const) {
    await world.mg.query('SAVEPOINT one');
    if (decision === 'kad') await decidedByKad(world);
    else { await asset(world, 'pontivy'); await published(world.mg, 'Orion', 'Orion Desk', 3); await read(world, [host('pontivy', [DESK])]); }
    await read(world, [host('pontivy', [decision === 'kad' ? software(null, 'Orion Desk', '3.1') : DESK, software('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21')])]);
    const desk = await inHouse(world, 'orion desk ', ['prod']);
    const report = await apply(world);
    assert.deepEqual(report.refused.items.map(({ kind, name, code }) => [kind, name, code]), [['software', 'Orion Desk', 'inventory_application_named']], decision);
    assert.deepEqual([report.technologies.created, (await namesOf(world)).includes('Orion Desk')], [1, false]);
    const row = await softwareNamed(world, 'Orion Desk');
    assert.deepEqual([row.state, row.reason, row.for_person, row.candidates.some((one: any) => one.kind === 'application' && one.id === desk)], ['to_decide', 'also_application', true, true]);
    await world.mg.query('ROLLBACK TO SAVEPOINT one');
  }
}

/** Beside an application of the name, Kad is not offered a new record, and may not answer it. */
async function testKadGuard(world: World) {
  await asset(world, 'pontivy');
  await published(world.mg, 'Orion', 'Orion Desk', 3);
  const desk = await inHouse(world, 'Orion Desk', ['prod']);
  await read(world, [host('pontivy', [DESK])]);
  const { software: asked } = await world.h.lists.questions({}, optsOf(world), await world.h.rights(world.ctx));
  assert.deepEqual([asked.items[0].reason, asked.items[0].choices], ['also_application', [`application:${desk}`, 'set_aside', 'ask_person']]);
  const offered = asked.items[0].candidates.find(({ kind }) => kind === 'cve_name')!;
  assert.deepEqual((await byKad(world, 'Orion Desk', offered.choice)).software.skipped.map(({ reason }) => reason), ['not_a_choice']);
}

const typed = (world: World, name: string, editor: string | null, more: { kind?: string; catalog_state?: string } = {}) =>
  id(world.mg, `INSERT INTO technologies (tenant_id, item_number, name, editor, family, kind, catalog_state) VALUES ($1, $2, $3, $4, 'other', $5, $6)`, [world.tenantId, 8000 + Math.floor(Math.random() * 900), name, editor, more.kind ?? 'utility', more.catalog_state ?? null]);
/** Reads the software, then says it is this record, as a person or Kad does. */
async function linked(world: World, recordId: string, ...list: ReturnType<typeof software>[]) {
  await read(world, [host('pontivy', list)]);
  for (const { name } of list) await decide(world, name!, { action: 'link', target: { kind: 'technology', id: recordId } });
}

/** A utility typed with its name alone gets its publisher and its names on CVE.org, once, even when its links are written already. */
async function testCompleted(world: World) {
  const srv = await asset(world, 'pontivy');
  await published(world.mg, 'Orion', 'Orion Desk', 3);
  const mine = await typed(world, 'orion desk', null);
  await linked(world, mine, DESK);
  const summary = await world.h.controller.summary(world.ctx);
  assert.equal(summary.records_to_complete, 1);
  const preview = await world.h.controller.preview({}, world.ctx);
  assert.deepEqual([preview.identified.records, preview.identified.items.map(({ id: one, as, name, product, editor }) => [one, as, name, product, editor])], [1, [[mine, 'utility', 'orion desk', 'Orion Desk', 'Orion']]]);
  assert.equal((await records(world))[0].cve_names.length, 0, 'nothing before Apply');
  await apply(world, { digest: preview.digest });
  assert.deepEqual(await records(world), [{ name: 'orion desk', kind: 'utility', editor: 'Orion', catalog_key: null, cve_names: [{ vendor: 'Orion', product: 'Orion Desk', version: null }] }]);
  assert.equal((await linksOf(world, srv)).length, 1);
  const changes = await world.mg.query(`SELECT before_json->>'editor' AS before, after_json->>'editor' AS after FROM audit_log WHERE tenant_id = $1 AND table_name = 'technologies' AND record_id = $2`, [world.tenantId, mine]);
  assert.deepEqual(changes, [{ before: null, after: 'Orion' }]);
  assert.equal((await apply(world)).id, null, 'once');

  // Its identifiers taken off by a person: they do not come back.
  await world.h.get('technologies/technologies.service', 'TechnologiesService').update(mine, { cve_names: [] }, { ...optsOf(world), kind: 'utility' });
  assert.equal((await world.h.controller.summary(world.ctx)).records_to_complete, 0);
  assert.equal((await apply(world)).id, null);
}

/** Links written long ago: the record is all there is to complete, and the button does it. An entry of the catalog comes with its versions. */
async function testCompletedFromCatalog(world: World) {
  const srv = await asset(world, 'pontivy');
  const mine = await typed(world, 'Grafana', null, { kind: 'technology', catalog_state: '{}' });
  await linked(world, mine, software('Grafana Labs', 'Grafana', '11.2.0'));
  await apply(world);
  assert.equal((await records(world))[0].catalog_key, null, 'taken off the catalog once: it stays off');
  await world.mg.query(`UPDATE technologies SET catalog_state = NULL WHERE id = $1`, [mine]);
  const report = await apply(world);
  assert.deepEqual([report.identified.records, report.links.created], [1, 0]);
  const [row] = await records(world);
  assert.deepEqual([row.name, row.kind, row.editor, row.catalog_key], ['Grafana', 'technology', 'Grafana Labs', 'grafana']);
  assert.equal((await linksOf(world, srv)).length, 1);
}

/** What is not sure is left alone: another publisher, another name, no known product, an identifier already there. */
async function testLeftAlone(world: World) {
  await asset(world, 'pontivy');
  await published(world.mg, 'Orion', 'Orion Desk', 3);
  const none = async (label: string, name: string, editor: string | null, ...list: ReturnType<typeof software>[]) => {
    await world.mg.query('SAVEPOINT one');
    const mine = await typed(world, name, editor);
    if (label === 'identified') await world.mg.query(`UPDATE technologies SET cpe_products = '{cpe:2.3:a:mine:desk}' WHERE id = $1`, [mine]);
    await linked(world, mine, ...list);
    const report = await apply(world);
    assert.deepEqual([report.identified.records, (await records(world)).map((row) => [row.name, row.editor, row.cve_names.length])], [0, [[name, editor, 0]]], label);
    await world.mg.query('ROLLBACK TO SAVEPOINT one');
  };
  await none('publisher', 'Orion Desk', 'Contoso', DESK);
  await none('name', 'Our tools', null, DESK);
  await none('identified', 'Orion Desk', null, DESK);
  await none('unknown', 'Alpha Tool', null, software('Alpha', 'Alpha Tool', '1'));
}

/** A person had the import create a record of their own in place of the known product: it is not completed after them. */
async function testNamedByAPerson(world: World) {
  await asset(world, 'pontivy');
  await published(world.mg, 'Orion', 'Orion Desk', 3);
  await read(world, [host('pontivy', [DESK])]);
  await decide(world, 'Orion Desk', { action: 'link', target: { kind: 'new', name: 'Orion Desk', editor: 'Orion', as: 'utility' } });
  await apply(world);
  assert.deepEqual([(await records(world))[0].cve_names, (await world.h.controller.preview({}, world.ctx)).identified.records], [[], 0]);
}

/** Another workspace: its applications and its records count for nothing here, and none is touched. */
async function testIsolation(world: World) {
  const other = await seed(world.h, world.runner);
  await application(other, 'Orion Desk', ['prod']);
  const theirs = await typed(other, 'Orion Desk', null);
  await world.mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [world.tenantId]);
  await decidedByKad(world);
  await read(world, [host('pontivy', [software(null, 'Orion Desk', '3.1')])]);
  assert.equal((await stored(world, 'Orion Desk')).decided_as, 'kad');
  const report = await apply(world);
  assert.deepEqual([report.refused.total, report.technologies.created + report.utilities.created, report.identified.records], [0, 1, 0]);
  await world.mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [other.tenantId]);
  const [row] = await world.mg.query(`SELECT editor, cve_names FROM technologies WHERE id = $1`, [theirs]);
  assert.deepEqual(row, { editor: null, cve_names: [] });
  await world.mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [world.tenantId]);
}

void runInventorySpec('inventory records', [testKadReadAgain, testNoFollower, testPersonKept, testLastGuard, testKadGuard, testCompleted, testCompletedFromCatalog, testLeftAlone, testNamedByAPerson, testIsolation]);
