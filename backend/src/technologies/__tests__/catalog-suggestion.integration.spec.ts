// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { suggestCatalogEntry } from '../catalog/catalog-suggestion';
import type { CatalogProduct } from '../catalog/technology-catalog.service';
import { KnownProductsController } from '../known-products.controller';
import { asset, installed, services, version, type AuditEntry } from './technologies.fixtures';

// The catalog entry a hand-typed technology looks like (lot V1 of 26.12.5): proposed when clear,
// silent when in doubt, attached by one gesture that keeps the person's name.

const NOTHING = { keys: new Set<string>(), names: new Set<string>() };

function testClearOrNothing() {
  const catalog = services().catalog.all();
  const proposed = (name: string, editor: string | null = null) => suggestCatalogEntry({ name, editor }, catalog, NOTHING)?.key ?? null;

  assert.equal(proposed('FortiOS'), 'fortios');
  assert.equal(proposed('fortios', 'Fortinet Inc.'), 'fortios');
  assert.equal(proposed('Amazon Linux'), 'amazon-linux');
  // vSphere is two products, each with its versions: nothing says which one a record so named is.
  assert.equal(proposed('vSphere'), null);
  assert.equal(proposed('VMware vSphere', 'VMware'), null);
  assert.equal(proposed('SQL Server'), 'mssqlserver');
  assert.equal(proposed('Microsoft Windows Server'), 'windows-server');
  assert.equal(proposed('Postgre SQL'), 'postgresql');
  assert.equal(proposed('NodeJS'), 'nodejs');

  // An entry also answers to the products the NVD and CVE.org name it by.
  assert.equal(proposed('VMware ESXi'), 'esxi');
  assert.equal(proposed('ESXi'), 'esxi');
  assert.equal(proposed('ESXi', 'VMware'), 'esxi', 'the vendor of the CPE products is a publisher too');
  assert.equal(proposed('vCenter'), 'vcenter');
  assert.equal(proposed('vCenter Server'), 'vcenter');
  assert.equal(proposed('VMware vCenter Server'), 'vcenter');
  assert.equal(proposed('VMware ESXi', 'Contoso'), null, 'another publisher rules it out');
  assert.equal(proposed('SAP HANA'), null);
  // An entry of two products, as vSphere was offered before it was split.
  const vsphere: CatalogProduct = {
    key: 'vsphere', name: 'VMware vSphere', editor: 'Broadcom', family: 'hypervisor', mode: 'installed',
    cpe_products: ['a:vmware:vcenter_server', 'o:vmware:esxi'], source_url: null, versions: [],
  };
  const among = (name: string, products: CatalogProduct[]) => suggestCatalogEntry({ name, editor: null }, products, NOTHING)?.key ?? null;
  assert.equal(among('VMware ESXi', [vsphere]), 'vsphere', 'by its CPE product');
  assert.equal(among('vCenter Server', [vsphere]), 'vsphere');
  assert.equal(among('VMware ESXi', [{ ...vsphere, cpe_products: [], cve_names: [{ vendor: 'VMware', product: 'ESXi' }] }]), 'vsphere', 'by its CVE.org name');
  assert.equal(among('VMware ESXi', [vsphere, { ...vsphere, key: 'other', name: 'Other suite' }]), null, 'two entries: none');
  // "Java" alone names a language and many runtimes: the CVE.org name of one publisher's is not it.
  const jdk: CatalogProduct = {
    key: 'oracle-jdk', name: 'Oracle JDK', editor: 'Oracle', family: 'runtime', mode: 'installed',
    cpe_products: ['a:oracle:jdk'], cve_names: [{ vendor: 'Oracle Corporation', product: 'Java' }], source_url: null, versions: [],
  };
  assert.equal(among('Java', [jdk]), null, 'a generic word');
  assert.equal(among('Oracle JDK', [jdk]), 'oracle-jdk');
  assert.equal(among('JDK', [jdk]), 'oracle-jdk');
  // A product named for one release does not name the entry.
  // Generic product names of the NVD and CVE.org say nothing either.
  for (const generic of ['Web', 'Security', 'Firewall', 'Network Security', 'Enterprise Edition', 'Backup Server', 'Virtual Environment']) {
    assert.equal(proposed(generic), null, generic);
  }
  assert.equal(proposed('SQL Server 2019'), null);
  assert.equal(proposed('Windows Server 2012 R2'), null);
  assert.equal(proposed('Linux'), null, 'a common word names no product');
  assert.equal(proposed('Server'), null);
  assert.equal(proposed('Billing gateway'), null);

  assert.equal(suggestCatalogEntry({ name: 'FortiOS', editor: null }, catalog, { keys: new Set(['fortios']), names: new Set() }), null, 'already held');
  assert.equal(suggestCatalogEntry({ name: 'ESXi', editor: null }, catalog, { keys: new Set(), names: new Set(['vmware esxi']) }), null, 'another technology carries the entry name');

  const entry = (key: string, editor: string): CatalogProduct => ({ key, name: `${editor} Widget`, editor, family: 'other', mode: 'installed', cpe_products: [], source_url: null, versions: [] });
  const two = [entry('a', 'Alpha'), entry('b', 'Beta')];
  assert.equal(suggestCatalogEntry({ name: 'Widget', editor: null }, two, NOTHING), null, 'two answers: none');
  assert.equal(suggestCatalogEntry({ name: 'Widget', editor: 'Beta' }, two, NOTHING)?.key, 'b');
}

function testRoutes() {
  const proto = KnownProductsController.prototype as unknown as Record<string, object>;
  const expected: Array<[string, string, RequestMethod, string]> = [
    ['search', 'technologies/known-products', RequestMethod.GET, 'reader'],
    ['createTechnology', 'technologies/from-product', RequestMethod.POST, 'member'],
    ['createUtility', 'utilities/from-product', RequestMethod.POST, 'member'],
    ['suggestion', 'technologies/:id/catalog-suggestion', RequestMethod.GET, 'reader'],
    ['link', 'technologies/:id/catalog-link', RequestMethod.POST, 'member'],
  ];
  for (const [name, path, method, level] of expected) {
    assert.equal(Reflect.getMetadata(PATH_METADATA, proto[name]), path);
    assert.equal(Reflect.getMetadata(METHOD_METADATA, proto[name]), method);
    assert.deepEqual(Reflect.getMetadata(REQUIRE_LEVEL_KEY, proto[name]), { resource: 'infrastructure', level });
  }
}

async function testAttach() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'vsugg');
    const audit: AuditEntry[] = [];
    const { technologies, products } = services(audit);
    const opts = { manager: runner.manager, tenantId };
    const typed = await technologies.create({ name: 'ESXi', family: 'hypervisor' }, opts);
    const v8 = await version(runner, tenantId, typed.id, '8.0');
    const server = await asset(runner, tenantId, 'esx-01');
    await installed(runner, tenantId, server, typed.id, v8);

    const before = await products.suggestion(typed.reference!, opts);
    assert.deepEqual(before.suggestion, { target: { kind: 'catalog', key: 'esxi' }, name: 'VMware ESXi', editor: 'Broadcom' });

    audit.length = 0;
    const result = await products.link(typed.id, { kind: 'catalog', key: 'esxi' }, opts);
    assert.equal(result.created, false);
    assert.equal(result.technology.name, 'ESXi', 'the chosen name stays');
    assert.equal(result.technology.id, typed.id);
    const [row] = await runner.query(`SELECT name, catalog_key, cpe_products, editor FROM technologies WHERE tenant_id = $1 AND id = $2`, [tenantId, typed.id]);
    assert.equal(row.name, 'ESXi');
    assert.equal(row.catalog_key, 'esxi');
    assert.ok(row.cpe_products.includes('o:vmware:esxi'));
    assert.equal(row.editor, 'Broadcom');
    const labels = (await runner.query(`SELECT label FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, typed.id])).map((r: any) => r.label);
    assert.equal(labels.filter((label: string) => label === '8.0').length, 1, 'the typed version is not doubled');
    assert.ok(labels.length > 1, 'the catalog versions arrive');
    assert.ok(audit.some((item) => item.table === 'technologies' && item.action === 'update'), 'audited');
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM technologies WHERE tenant_id = $1`, [tenantId]))[0].n, 1, 'no second record');

    assert.equal((await products.suggestion(typed.id, opts)).suggestion, null, 'nothing left to propose');
    await assert.rejects(() => products.link(typed.id, { kind: 'catalog', key: 'esxi' }, opts), /no longer applies/);

    // Two hand-typed records of one product: the second one is not proposed once the first holds it.
    const second = await technologies.create({ name: 'VMware ESXi', family: 'hypervisor' }, opts);
    assert.equal((await products.suggestion(second.id, opts)).suggestion, null);

    const retired = await technologies.create({ name: 'FortiOS', family: 'network' }, opts);
    await runner.query(`UPDATE technologies SET lifecycle = 'retired' WHERE tenant_id = $1 AND id = $2`, [tenantId, retired.id]);
    assert.equal((await products.suggestion(retired.id, opts)).suggestion, null);

    const other = await seedTenant(runner, 'vsugg2');
    await assert.rejects(() => products.suggestion(typed.id, { manager: runner.manager, tenantId: other }));
    await setTenant(runner, tenantId);
  });
}

/** A typed version of a catalog label becomes that version: its dates arrive, a person's stay, its links too. */
async function testTypedVersions() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'vsugg-typed');
    const audit: AuditEntry[] = [];
    const { technologies, products } = services(audit);
    const opts = { manager: runner.manager, tenantId };
    const typed = await technologies.create({ name: 'ESXi', family: 'hypervisor' }, opts);
    const v8 = await version(runner, tenantId, typed.id, '8.0');
    const v7 = await version(runner, tenantId, typed.id, '7.0', '2030-01-01');
    // An extended end typed before the catalog's standard end: that catalog date would contradict it.
    const v9 = await version(runner, tenantId, typed.id, '9.0');
    await runner.query(`UPDATE technology_versions SET extended_support_end = '2026-01-01' WHERE tenant_id = $1 AND id = $2`, [tenantId, v9]);
    const own = await version(runner, tenantId, typed.id, 'lab build');
    const server = await asset(runner, tenantId, 'esx-01');
    const link = await installed(runner, tenantId, server, typed.id, v8);

    audit.length = 0;
    await products.link(typed.id, { kind: 'catalog', key: 'esxi' }, opts);
    const rows: Array<{ id: string; label: string; catalog_key: string | null; standard: string | null; extended: string | null }> = await runner.query(
      `SELECT id, label, catalog_key, to_char(standard_support_end, 'YYYY-MM-DD') AS standard, to_char(extended_support_end, 'YYYY-MM-DD') AS extended
         FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, typed.id]);
    const by = (id: string) => rows.find((row) => row.id === id)!;
    assert.deepEqual([by(v8).catalog_key, by(v8).standard], ['esxi:8.0', '2027-10-11'], 'the typed version became the catalog one');
    assert.deepEqual([by(v7).catalog_key, by(v7).standard], ['esxi:7.0', '2030-01-01'], 'the typed date stays');
    assert.deepEqual([by(v9).catalog_key, by(v9).standard, by(v9).extended], ['esxi:9.0', null, '2026-01-01'], 'a contradicting date is not applied');
    assert.equal(by(own).catalog_key, null, 'another label stays typed');
    assert.equal(rows.filter((row) => row.label === '8.0').length, 1);
    const [kept] = await runner.query(`SELECT technology_version_id FROM asset_technologies WHERE tenant_id = $1 AND id = $2`, [tenantId, link]);
    assert.equal(kept.technology_version_id, v8, 'its links are untouched');
    assert.equal(audit.filter((item) => item.table === 'technology_versions' && item.action === 'update').length, 3, 'each completion is audited');
    const [state] = await runner.query(`SELECT catalog_state FROM technologies WHERE tenant_id = $1 AND id = $2`, [tenantId, typed.id]);
    assert.equal(state.catalog_state.versions['9.0'].standard_support_end, null, 'the next sync leaves the typed date');
    assert.equal(state.catalog_state.versions['7.0'].standard_support_end, '2025-10-02', 'the typed date counts as the person\'s');
  });
}

runSpecs('catalog-suggestion.integration.spec', [
  ['proposed when clear only', async () => testClearOrNothing()],
  ['the routes: a reader reads, a member attaches', async () => testRoutes()],
  ['one gesture attaches, under the same name', testAttach],
  ['a typed version of a catalog label becomes it', testTypedVersions],
]).catch((error) => { console.error(error); process.exit(1); });
