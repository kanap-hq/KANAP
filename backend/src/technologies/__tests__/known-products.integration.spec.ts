// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { Features } from '../../config/features';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { cveNameKey } from '../../vulnerabilities/cve-record';
import { TechnologyCpeEvents } from '../technology-cpe-events';
import { services, type AuditEntry } from './technologies.fixtures';

// A record typed by hand finds its product (lot R2 of 26.12.5): asked when it is clear, searched otherwise,
// linked or created complete, from the catalog as from the names published on CVE.org.

Features.VULNERABILITY_FEED_ENABLED = true;
Features.CVE_LIST_FEED_ENABLED = true;

let serial = 0;
async function published(runner: QueryRunner, vendor: string, product: string, count = 1) {
  for (let i = 0; i < count; i += 1) {
    serial += 1;
    const id = `CVE-2095-${String(70000 + serial)}`;
    await runner.query(`INSERT INTO vulnerability_cve_records (cve_id, state, published_at, updated_at, summary) VALUES ($1, 'published', now(), now(), 'Spec')`, [id]);
    await runner.query(
      `INSERT INTO vulnerability_cve_affected (cve_id, container, vendor, product, vendor_key, product_key, default_status, versions, cpe_products) VALUES ($1, 'cna', $2, $3, $4, $5, 'affected', '[]', '{}')`,
      [id, vendor, product, cveNameKey(vendor), cveNameKey(product)],
    );
  }
}

const NAMES = [
  // Most of them write the `++` out, as CVE.org does.
  ['Penpad++', 'Penpad++', 2], ['penpad-plus-plus', 'penpad-plus-plus', 6], ['n/a', 'PenPad++', 1], ['cxasm', 'penpad--', 1], ['7-Zap', '7-Zap', 3], ['mcmilk', '7-Zap', 2], ['Specone', 'Widgetspec', 1], ['Spectwo', 'Widgetspec', 2],
  ['Specone', 'Dashboard', 1], ['Specone', 'Gadgetspec', 1], ['Specone Inc.', 'Gadgetspec', 1],
] as const;

/** One workspace, the published names, and what the services say to the vulnerability feed. */
async function inSpace(tag: string, run: (space: { runner: QueryRunner; tenantId: string; opts: any; audit: AuditEntry[]; asked: string[] } & ReturnType<typeof services>) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, tag);
    for (const [vendor, product, count] of NAMES) await published(runner, vendor, product, count);
    const audit: AuditEntry[] = [];
    const asked: string[] = [];
    const all = services(audit);
    const events = new TechnologyCpeEvents();
    events.subscribe(async ({ technologyId }) => { asked.push(technologyId); });
    (all.technologies as any).cpeEvents = events;
    await run({ runner, tenantId, opts: { manager: runner.manager, tenantId }, audit, asked, ...all });
  });
}

const penpad = { kind: 'cve_name', vendor: 'Penpad++', product: 'Penpad++' };

async function testAfterCreation() {
  await inSpace('known-after', async ({ technologies, products, opts, audit, asked, runner }) => {
    const typed = await technologies.create({ name: 'penpad++', notes: 'Mine' } as any, { ...opts, kind: 'utility' });
    const { suggestion } = await products.suggestion(typed.reference!, opts);
    assert.deepEqual(suggestion, { target: penpad, name: 'Penpad++', editor: 'Penpad++' }, 'the signs of the name count');

    audit.length = 0;
    asked.length = 0;
    const answer = await products.link(typed.id, penpad, opts);
    assert.deepEqual(answer.technology, { id: typed.id, kind: 'utility', reference: typed.reference, name: 'penpad++' });
    const after = await technologies.get(typed.id, { ...opts, kind: 'utility' });
    assert.deepEqual([after.name, after.editor, after.notes, after.cve_names.map(({ vendor, product }) => [vendor, product])], ['penpad++', 'Penpad++', 'Mine', [['n/a', 'PenPad++'], ['penpad-plus-plus', 'penpad-plus-plus'], ['Penpad++', 'Penpad++']]], 'under every writing');
    assert.deepEqual(asked, [typed.id], 'its vulnerabilities are looked for');
    assert.deepEqual(audit.map(({ table, action }) => [table, action]), [['technologies', 'update']]);
    assert.equal((await products.suggestion(typed.id, opts)).suggestion, null);
    await assert.rejects(products.link(typed.id, penpad, opts), /no longer applies/);

    // A technology too, and a publisher the person gave stays; a product published under its own name is asked whoever publishes it.
    const zip = await technologies.create({ name: '7-Zap', editor: 'Igor Pavlov' }, opts);
    assert.deepEqual((await products.suggestion(zip.id, opts)).suggestion?.target, { kind: 'cve_name', vendor: '7-Zap', product: '7-Zap' });
    await products.link(zip.id, { kind: 'cve_name', vendor: '7-Zap', product: '7-Zap' }, opts);
    const kept = await technologies.get(zip.id, opts);
    assert.deepEqual([kept.editor, kept.cve_names.map(({ vendor }) => vendor)], ['Igor Pavlov', ['7-Zap']], 'never the fork');

    // Another record of a product the workspace has is not asked about it, nor linked to it.
    const second = await technologies.create({ name: 'Penpad++ (64-bit)' }, opts);
    assert.equal((await products.suggestion(second.id, opts)).suggestion, null);
    await assert.rejects(products.link(second.id, penpad, opts), new RegExp(`already in the workspace: ${typed.reference}`));
    assert.equal((await technologies.get(second.id, opts)).cve_names.length, 0);
    await runner.query(`UPDATE technologies SET lifecycle = 'retired' WHERE tenant_id = $1 AND id = $2`, [opts.tenantId, second.id]);
    await assert.rejects(products.link(second.id, { kind: 'cve_name', vendor: 'Specone', product: 'Gadgetspec' }, opts), /no longer applies/);
  });
}

async function testClosest() {
  await inSpace('known-close', async ({ technologies, products, opts, asked, runner }) => {
    const answer = async (name: string, editor: string | null = null, kind: 'technology' | 'utility' = 'technology') => {
      const typed = await technologies.create({ name, editor } as any, { ...opts, kind });
      return { typed, ...(await products.answer(typed.id, opts)) };
    };
    // The NVD names it alone, as its identifiers do.
    await runner.query(`INSERT INTO vulnerability_cves (cve_id, summary) VALUES ('CVE-2095-79001', 'Spec'), ('CVE-2095-79002', 'Spec')`);
    await runner.query(`INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, vulnerable) VALUES
      ('CVE-2095-79001', 'a:zorbium:zorbium_console', 'x', true), ('CVE-2095-79002', 'a:zorbium:zorbium_console', 'x', true), ('CVE-2095-79002', 'h:zorbium:zorbium_box', 'x', true)`);
    const nvd = await answer('Zorbium console 4');
    assert.deepEqual(nvd.close.map(({ name, editor, cpe_products, vulnerabilities, record }) => ({ name, editor, cpe_products, vulnerabilities, record })), [
      { name: 'Zorbium Console', editor: 'Zorbium', cpe_products: ['a:zorbium:zorbium_console'], vulnerabilities: 2, record: null },
    ], 'a device alone is not a software');
    assert.equal(nvd.suggestion, null);
    // The person says yes: its identifiers are written, and its vulnerabilities looked for.
    asked.length = 0;
    await technologies.update(nvd.typed.id, { cpe_products: nvd.close[0].cpe_products, cve_names: nvd.close[0].cve_names } as any, { ...opts, kind: 'technology' });
    assert.deepEqual(asked, [nvd.typed.id]);
    assert.deepEqual((await products.answer(nvd.typed.id, opts)).close, [], 'nothing left to ask');
    const again = await answer('Zorbium console agent', 'Zorbium');
    assert.deepEqual([again.close[0].name, again.close[0].record?.name], ['Zorbium Console', 'Zorbium console 4'], 'the record that has it is said');

    // A name typed with more words than the product, and one with less.
    assert.deepEqual((await answer('Widgetspec for the sites')).close.map(({ name, editor, vulnerabilities }) => [name, editor, vulnerabilities]), [['Widgetspec', 'Spectwo', 2], ['Widgetspec', 'Specone', 1]]);
    const database = await answer('Oracle Database 19c Client', 'Oracle Corporation', 'utility');
    assert.deepEqual(database.close.map(({ catalog_key }) => catalog_key).slice(0, 1), ['oracle-database']);
    // An entry another record has is not proposed as an entry again.
    await technologies.create({ name: 'Our databases', catalog_key: 'oracle-database' } as any, opts);
    await runner.query(`UPDATE technologies SET catalog_key = 'oracle-database' WHERE tenant_id = $1 AND name = 'Our databases'`, [opts.tenantId]);
    assert.ok(!(await products.answer(database.typed.id, opts)).close.some(({ catalog_key }) => catalog_key === 'oracle-database'));

    // One word in common says nothing.
    for (const name of ['Planning of the widgets', 'Pesage des meules', 'Server']) assert.deepEqual((await answer(name)).close, [], name);
    // An entry checked by hand: nothing to add, and nothing to ask.
    const directory = await answer('Directory of the group');
    await runner.query(`UPDATE technologies SET catalog_key = 'active-directory' WHERE tenant_id = $1 AND id = $2`, [opts.tenantId, directory.typed.id]);
    assert.deepEqual(await products.answer(directory.typed.id, opts), { suggestion: null, close: [], nothing_published: true });
    // The identifiers of an entry taken off: they are proposed again, and taken back on the same record.
    const linux = await answer('Amazon Linux');
    assert.deepEqual([linux.suggestion?.target, linux.suggestion?.by_package, typeof linux.suggestion?.vulnerabilities], [{ kind: 'catalog', key: 'amazon-linux' }, true, 'number']);
    await products.link(linux.typed.id, { kind: 'catalog', key: 'amazon-linux' }, opts);
    assert.deepEqual(await products.answer(linux.typed.id, opts), { suggestion: null, close: [], nothing_published: false }, 'it has its identifiers');
    await technologies.update(linux.typed.id, { cpe_products: [] } as any, { ...opts, kind: 'technology' });
    const { suggestion, close: [entry] } = await products.answer(linux.typed.id, opts);
    assert.deepEqual([suggestion, entry.catalog_key, entry.cpe_products, entry.record], [null, 'amazon-linux', ['o:amazon:amazon_linux'], null]);
    // Another workspace: its records are not read.
    const other = await seedTenant(runner, 'known-close-b');
    await setTenant(runner, other);
    const alone = await technologies.create({ name: 'Zorbium console agent' } as any, { ...opts, tenantId: other });
    assert.equal((await products.answer(alone.id, { ...opts, tenantId: other })).close[0].record, null);
    await setTenant(runner, opts.tenantId);
  });
}

async function testInDoubt() {
  await inSpace('known-doubt', async ({ technologies, products, opts }) => {
    for (const [name, editor] of [['Widgetspec', null], ['Dashboard', null], ['Penpad', null], ['Gadgetspec', 'Another'], ['Internal tool', null]] as const) {
      const typed = await technologies.create({ name, editor }, { ...opts, kind: 'utility' });
      assert.equal((await products.suggestion(typed.id, opts)).suggestion, null, name);
    }
    const typed = await technologies.create({ name: 'Widgetspec agent', editor: 'Spectwo' }, opts);
    // The person searches, and chooses.
    const { items } = await products.search('widgetspec', { kind: 'technology', record: typed.id }, opts);
    assert.deepEqual(items.map(({ target, record }) => [(target as any).vendor, record?.name ?? null]), [['Spectwo', 'Widgetspec'], ['Specone', 'Widgetspec']], 'a record already typed for it is said');
    await assert.rejects(products.link(typed.id, { kind: 'cve_name', vendor: 'Made', product: 'Up' }, opts), /No published vulnerability/);
    await assert.rejects(products.link(typed.id, { kind: 'cve_name', vendor: 'Specone' }, opts), /needs a vendor and a product/);
    const catalogued = await products.link(typed.id, { kind: 'catalog', key: 'grafana' }, opts);
    assert.ok(catalogued.versions_added > 0, 'an entry of the catalog brings its versions');

    // Identifiers but no entry: the entry proposed, and nothing else.
    const fortios = await technologies.create({ name: 'FortiOS', cpe_products: ['o:fortinet:fortios'] } as any, opts);
    assert.deepEqual((await products.suggestion(fortios.id, opts)).suggestion?.target, { kind: 'catalog', key: 'fortios' });
    await assert.rejects(products.link(fortios.id, { kind: 'catalog', key: 'postgresql' }, opts), /no longer applies/);
    await products.link(fortios.id, { kind: 'catalog', key: 'fortios' }, opts);
    const named = await technologies.create({ name: 'penpad++', cpe_products: ['a:penpad-plus-plus:penpad\\+\\+'] } as any, opts);
    assert.equal((await products.suggestion(named.id, opts)).suggestion, null, 'it is followed already');

    // A common tool of the catalog is proposed as its entry, also when the record holds its published name already.
    for (const [name, editor, cve_names, key] of [
      ['Notepad++', null, [], 'notepad-plus-plus'], ['7-Zip', 'Igor Pavlov', [{ vendor: '7-Zip', product: '7-Zip' }], '7-zip'], ['Google Chrome', 'Google', [], 'google-chrome'],
    ] as const) {
      const tool = await technologies.create({ name, editor, cve_names } as any, { ...opts, kind: 'utility' });
      assert.deepEqual((await products.suggestion(tool.id, opts)).suggestion?.target, { kind: 'catalog', key }, name);
      const linked = await products.link(tool.id, { kind: 'catalog', key }, opts);
      assert.deepEqual([linked.technology.id, linked.technology.kind], [tool.id, 'utility'], `${name}: the same record`);
    }

    // The short name of an entry is asked too, unless the publisher is another one or a record has the entry.
    const prtg = await technologies.create({ name: 'PRTG' }, opts);
    assert.deepEqual((await products.suggestion(prtg.id, opts)).suggestion, { target: { kind: 'catalog', key: 'prtg' }, name: 'PRTG Network Monitor', editor: 'Paessler' });
    const rhel = await technologies.create({ name: 'RHEL', editor: 'Another' }, opts);
    assert.equal((await products.suggestion(rhel.id, opts)).suggestion, null);
    await technologies.create({ name: 'PRTG Network Monitor' }, opts);
    assert.equal((await products.suggestion(prtg.id, opts)).suggestion, null);

    // An operating system is no utility.
    const debian = await technologies.create({ name: 'Debian' }, { ...opts, kind: 'utility' });
    assert.equal((await products.suggestion(debian.id, opts)).suggestion, null);
    await assert.rejects(products.link(debian.id, { kind: 'catalog', key: 'debian' }, opts), /is a technology/);
    assert.equal((await products.search('debian', { kind: 'utility' }, opts)).items.some(({ target }) => target.kind === 'catalog' && target.key === 'debian'), false);
  });
}

async function testCreation() {
  await inSpace('known-create', async ({ technologies, products, opts, asked, runner }) => {
    const { items } = await products.search('penp', { kind: 'utility', limit: '5' }, opts);
    assert.ok(items.length <= 5);
    assert.deepEqual(items.filter(({ target }) => target.kind === 'cve_name').map(({ name, editor }) => [name, editor]), [['Penpad++', 'Penpad++'], ['penpad--', 'cxasm']]);
    assert.deepEqual((await products.search('n', { kind: 'utility' }, opts)).items, []);
    await products.search('++', { kind: 'utility' }, opts);

    const { created, technology } = await products.create(penpad, { ...opts, kind: 'utility' });
    assert.deepEqual([created, technology.kind, technology.name], [true, 'utility', 'Penpad++']);
    const record = await technologies.get(technology.id, { ...opts, kind: 'utility' });
    assert.deepEqual([record.editor, record.cve_names.length], ['Penpad++', 3]);
    assert.deepEqual(asked, [technology.id]);
    assert.equal((await products.search('penpad', { kind: 'technology' }, opts)).items.find(({ name }) => name === 'Penpad++')?.record?.reference, technology.reference);
    assert.deepEqual(await products.create(penpad, { ...opts, kind: 'technology' }), { created: false, technology }, 'the one the workspace has');

    const spelled = await products.create({ kind: 'cve_name', vendor: 'Specone', product: 'Gadgetspec' }, { ...opts, kind: 'technology' });
    assert.equal((await technologies.get(spelled.technology.id, opts)).cve_names.length, 2, 'every spelling of the published name');

    const grafana = await products.create({ kind: 'catalog', key: 'grafana' }, { ...opts, kind: 'utility' });
    assert.deepEqual([grafana.created, grafana.technology.kind], [true, 'utility']);
    // A record typed under the name of an entry is opened as it is: its page asks the question.
    const typed = await technologies.create({ name: 'postgresql' }, opts);
    assert.deepEqual(await products.create({ kind: 'catalog', key: 'postgresql' }, { ...opts, kind: 'technology' }), { created: false, technology: { id: typed.id, kind: 'technology', reference: typed.reference, name: 'postgresql' } });
    assert.equal((await technologies.get(typed.id, opts)).catalog_key, null);
    await assert.rejects(products.create({ kind: 'catalog', key: 'debian' }, { ...opts, kind: 'utility' }), /is a technology/);

    // Another workspace sees none of it, and links none of it.
    const other = await seedTenant(runner, 'known-other');
    const elsewhere = { manager: runner.manager, tenantId: other };
    assert.equal((await products.search('penpad', { kind: 'utility' }, elsewhere)).items.every(({ record: held }) => held === null), true);
    await assert.rejects(products.link(typed.id, { kind: 'catalog', key: 'postgresql' }, elsewhere), /not found/);
    await assert.rejects(products.suggestion(typed.id, elsewhere), /not found/);
    await setTenant(runner, opts.tenantId);
  });
}

/** On premise without the published names: the catalog alone answers. */
async function testWithoutTheList() {
  await inSpace('known-nolist', async ({ technologies, products, opts }) => {
    Features.CVE_LIST_FEED_ENABLED = false;
    try {
      const typed = await technologies.create({ name: 'Penpad++' }, { ...opts, kind: 'utility' });
      assert.equal((await products.suggestion(typed.id, opts)).suggestion, null);
      assert.deepEqual((await products.search('penpad++', { kind: 'utility' }, opts)).items, []);
      assert.ok((await products.search('grafana', { kind: 'utility' }, opts)).items.length > 0);
      const grafana = await technologies.create({ name: 'Grafana' }, opts);
      assert.deepEqual((await products.suggestion(grafana.id, opts)).suggestion?.target, { kind: 'catalog', key: 'grafana' });
    } finally {
      Features.CVE_LIST_FEED_ENABLED = true;
    }
  });
}

runSpecs('known-products.integration.spec', [
  ['a record typed by hand is asked about its product, and linked', testAfterCreation],
  ['the closest products are proposed when none is clear', testClosest],
  ['in doubt nothing is asked, and the search answers', testInDoubt],
  ['a record is created complete, or the one that is there opened', testCreation],
  ['without the published names the catalog answers alone', testWithoutTheList],
]).catch((error) => { console.error(error); process.exit(1); });
