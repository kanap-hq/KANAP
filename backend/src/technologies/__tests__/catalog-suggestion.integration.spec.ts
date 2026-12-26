// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { catalogSuggestionFor, linkCatalogSuggestion, suggestCatalogEntry } from '../catalog/catalog-suggestion';
import type { CatalogProduct } from '../catalog/technology-catalog.service';
import { TechnologiesController } from '../technologies.controller';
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
  assert.equal(proposed('vSphere'), 'vsphere');
  assert.equal(proposed('vSphere', 'VMware'), 'vsphere', 'the vendor of the CPE products is a publisher too');
  assert.equal(proposed('SQL Server'), 'mssqlserver');
  assert.equal(proposed('Microsoft Windows Server'), 'windows-server');
  assert.equal(proposed('Postgre SQL'), 'postgresql');
  assert.equal(proposed('NodeJS'), 'nodejs');

  assert.equal(proposed('vSphere', 'Contoso'), null, 'another publisher rules it out');
  // An entry also answers to the products the NVD and CVE.org name it by.
  assert.equal(proposed('VMware ESXi'), 'vsphere');
  assert.equal(proposed('ESXi'), 'vsphere');
  assert.equal(proposed('VMware ESXi', 'Contoso'), null, 'another publisher rules it out');
  assert.equal(proposed('SAP HANA'), null);
  // The vSphere entry as the catalog ships it: an ESXi host is one of its products.
  const vsphere: CatalogProduct = {
    key: 'vsphere', name: 'VMware vSphere', editor: 'Broadcom', family: 'hypervisor', mode: 'installed',
    cpe_products: ['a:vmware:vcenter_server', 'o:vmware:esxi'], source_url: null, versions: [],
  };
  const among = (name: string, products: CatalogProduct[]) => suggestCatalogEntry({ name, editor: null }, products, NOTHING)?.key ?? null;
  assert.equal(among('VMware ESXi', [vsphere]), 'vsphere', 'by its CPE product');
  assert.equal(among('vCenter Server', [vsphere]), 'vsphere');
  assert.equal(among('VMware ESXi', [{ ...vsphere, cpe_products: [], cve_names: [{ vendor: 'VMware', product: 'ESXi' }] }]), 'vsphere', 'by its CVE.org name');
  assert.equal(among('VMware ESXi', [vsphere, { ...vsphere, key: 'other', name: 'Other suite' }]), null, 'two entries: none');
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
  assert.equal(suggestCatalogEntry({ name: 'vSphere', editor: null }, catalog, { keys: new Set(), names: new Set(['vmware vsphere']) }), null, 'another technology carries the entry name');

  const entry = (key: string, editor: string): CatalogProduct => ({ key, name: `${editor} Widget`, editor, family: 'other', mode: 'installed', cpe_products: [], source_url: null, versions: [] });
  const two = [entry('a', 'Alpha'), entry('b', 'Beta')];
  assert.equal(suggestCatalogEntry({ name: 'Widget', editor: null }, two, NOTHING), null, 'two answers: none');
  assert.equal(suggestCatalogEntry({ name: 'Widget', editor: 'Beta' }, two, NOTHING)?.key, 'b');
}

function testRoutes() {
  const proto = TechnologiesController.prototype as unknown as Record<string, object>;
  const expected: Array<[string, string, RequestMethod, string]> = [
    ['catalogSuggestion', ':id/catalog-suggestion', RequestMethod.GET, 'reader'],
    ['catalogLink', ':id/catalog-link', RequestMethod.POST, 'member'],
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
    const { technologies, catalog } = services(audit);
    const opts = { manager: runner.manager, tenantId };
    const typed = await technologies.create({ name: 'vSphere', family: 'hypervisor' }, opts);
    const v8 = await version(runner, tenantId, typed.id, '8.0');
    const server = await asset(runner, tenantId, 'esx-01');
    await installed(runner, tenantId, server, typed.id, v8);

    const before = await catalogSuggestionFor(catalog, typed.reference!, opts);
    assert.deepEqual(before.suggestion, { key: 'vsphere', name: 'VMware vSphere', editor: 'Broadcom' });
    await assert.rejects(() => linkCatalogSuggestion(catalog, typed.id, 'fortios', opts), /no longer applies/);

    audit.length = 0;
    const result = await linkCatalogSuggestion(catalog, typed.id, 'vsphere', opts);
    assert.equal(result.created, false);
    assert.equal(result.technology.name, 'vSphere', 'the chosen name stays');
    assert.equal(result.technology.id, typed.id);
    const [row] = await runner.query(`SELECT name, catalog_key, cpe_products, editor FROM technologies WHERE tenant_id = $1 AND id = $2`, [tenantId, typed.id]);
    assert.equal(row.name, 'vSphere');
    assert.equal(row.catalog_key, 'vsphere');
    assert.ok(row.cpe_products.includes('o:vmware:esxi'));
    assert.equal(row.editor, 'Broadcom');
    const labels = (await runner.query(`SELECT label FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, typed.id])).map((r: any) => r.label);
    assert.equal(labels.filter((label: string) => label === '8.0').length, 1, 'the typed version is not doubled');
    assert.ok(labels.length > 1, 'the catalog versions arrive');
    assert.ok(audit.some((item) => item.table === 'technologies' && item.action === 'update'), 'audited');
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM technologies WHERE tenant_id = $1`, [tenantId]))[0].n, 1, 'no second record');

    assert.equal((await catalogSuggestionFor(catalog, typed.id, opts)).suggestion, null, 'nothing left to propose');
    await assert.rejects(() => linkCatalogSuggestion(catalog, typed.id, 'vsphere', opts), /no longer applies/);

    // Two hand-typed records of one product: the second one is not proposed once the first holds it.
    const second = await technologies.create({ name: 'VMware vSphere', family: 'hypervisor' }, opts);
    assert.equal((await catalogSuggestionFor(catalog, second.id, opts)).suggestion, null);

    const retired = await technologies.create({ name: 'FortiOS', family: 'network' }, opts);
    await runner.query(`UPDATE technologies SET lifecycle = 'retired' WHERE tenant_id = $1 AND id = $2`, [tenantId, retired.id]);
    assert.equal((await catalogSuggestionFor(catalog, retired.id, opts)).suggestion, null);

    const other = await seedTenant(runner, 'vsugg2');
    await assert.rejects(() => catalogSuggestionFor(catalog, typed.id, { manager: runner.manager, tenantId: other }));
    await setTenant(runner, tenantId);
  });
}

runSpecs('catalog-suggestion.integration.spec', [
  ['proposed when clear only', async () => testClearOrNothing()],
  ['the routes: a reader reads, a member attaches', async () => testRoutes()],
  ['one gesture attaches, under the same name', testAttach],
]).catch((error) => { console.error(error); process.exit(1); });
