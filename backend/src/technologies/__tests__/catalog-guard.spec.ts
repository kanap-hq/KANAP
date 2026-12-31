import * as assert from 'node:assert/strict';
import { DEFAULT_TECHNOLOGY_FAMILIES } from '../../it-ops-settings/it-ops-settings.service';
import { CPE_PRODUCT_RE } from '../technology-rows';
import { TechnologyCatalogService } from '../catalog/technology-catalog.service';
import { matchingNames } from '../../vulnerabilities/cve-affected-rules';
import { isBareProductName, publisherOf, sameProduct } from '../../vulnerabilities/cve-product-name';
import { cveNameKey, type ParsedAffected } from '../../vulnerabilities/cve-record';
import { cpeProduct } from '../../vulnerabilities/vulnerability-rules';

// Guards of the shipped catalog: unique keys, families the tenants can list, and the fields that
// separate a KANAP-maintained product from an endoflife.date entry. The slash test is the matcher:
// an NVD criterion written `purity\/\/fa` is the same identifier a technology stores.

const catalog = new TechnologyCatalogService({} as any, {} as any);
const shipped = catalog.all();
const FAMILY_CODES = new Set(DEFAULT_TECHNOLOGY_FAMILIES.map((item) => item.code));

function testUniqueKeys() {
  const keys = shipped.map((product) => product.key);
  assert.equal(new Set(keys).size, keys.length, 'product keys');
  assert.ok(keys.length >= 430, `the shipped catalog has its products (${keys.length})`);
  for (const product of shipped) {
    const versionKeys = product.versions.map((version) => version.key);
    assert.equal(new Set(versionKeys).size, versionKeys.length, `${product.key} version keys`);
    const labels = product.versions.map((version) => version.label.toLowerCase());
    assert.equal(new Set(labels).size, labels.length, `${product.key} labels`);
  }
}

function testFamilies() {
  assert.ok(FAMILY_CODES.has('network'));
  assert.ok(FAMILY_CODES.has('network_security'));
  for (const product of shipped) {
    assert.ok(FAMILY_CODES.has(product.family), `${product.key} family ${product.family}`);
  }
}

function testCuratedFields() {
  let curated = 0;
  for (const product of shipped) {
    const maintained = Object.prototype.hasOwnProperty.call(product, 'source_updated');
    const endoflife = (product.source_url ?? '').startsWith('https://endoflife.date/');
    if (maintained) {
      curated += 1;
      assert.equal(endoflife, false, `${product.key} source`);
      assert.ok(product.source_url && /^https:\/\//.test(product.source_url), `${product.key} lifecycle`);
      assert.ok(product.versions.length > 0, product.key);
      for (const version of product.versions) {
        assert.match(version.source_url ?? '', /^https:\/\/\S+$/, `${product.key} ${version.label} source_url`);
        assert.match(version.checked_on ?? '', /^\d{4}-\d{2}-\d{2}$/, `${product.key} ${version.label} checked_on`);
      }
    } else {
      for (const version of product.versions) {
        assert.equal(version.source_url, undefined, `${product.key} ${version.label}`);
        assert.equal(version.checked_on, undefined, `${product.key} ${version.label}`);
        assert.equal(version.no_planned_end, undefined, `${product.key} ${version.label}`);
      }
    }
  }
  assert.equal(curated, 17);
}

/**
 * The page where the distributor tracks vulnerabilities. Windows Server, CentOS, CentOS Stream, AIX, IBM i and
 * Solaris have none. No other family carries the field.
 */
function testSecurityTrackers() {
  const trackers: Record<string, string> = {
    ubuntu: 'https://ubuntu.com/security/cves',
    rhel: 'https://access.redhat.com/security/security-updates/cve',
    debian: 'https://security-tracker.debian.org/tracker/',
    sles: 'https://www.suse.com/security/cve/',
    'rocky-linux': 'https://errata.rockylinux.org/',
    almalinux: 'https://errata.almalinux.org/',
    'oracle-linux': 'https://linux.oracle.com/security/',
    'amazon-linux': 'https://alas.aws.amazon.com/',
    'alpine-linux': 'https://security.alpinelinux.org/',
    freebsd: 'https://www.freebsd.org/security/advisories/',
    openbsd: 'https://www.openbsd.org/errata.html',
    opensuse: 'https://www.suse.com/security/cve/',
    'suse-linux-micro': 'https://www.suse.com/security/cve/',
    photon: 'https://github.com/vmware/photon/wiki/Security-Advisories',
  };
  const none = new Set(['windows-server', 'centos', 'centos-stream', 'ibm-aix', 'ibm-i', 'oracle-solaris']);
  for (const product of shipped) {
    if (product.family !== 'operating_system') {
      assert.equal(product.security_tracker, undefined, product.key);
      continue;
    }
    if (none.has(product.key)) assert.equal(product.security_tracker, undefined, product.key);
    else assert.equal(product.security_tracker, trackers[product.key], product.key);
  }
}

/** A label the CVE number another way carries that number: FileMaker 2026 is 26, Metabase 66 is 0.66. */
function testNumberingOfTheCve() {
  const versions = (key: string) => shipped.find((item) => item.key === key)!.versions;
  const filemaker = new Map(versions('filemaker').map((version) => [version.label, version.cpe_version]));
  assert.equal(filemaker.get('2025'), '22');
  assert.equal(filemaker.get('2026'), '26');
  for (const version of versions('metabase')) assert.match(version.label, /^0\.\d+$/);
  for (const version of versions('freebsd')) assert.match(version.label, /^\d+\.\d+$/);
  // These identifiers number another product: they would match, or stay silent, by mistake.
  for (const key of ['ansible', 'graalvm-ce', 'sonarqube-community', 'windows-powershell']) {
    assert.deepEqual(shipped.find((item) => item.key === key)!.cpe_products, [], key);
  }
}

/** `a:purestorage:purity\/\/fa` read from a criterion that writes the slash the same way. */
function testEscapedSlashIdentifier() {
  const stored = 'a:purestorage:purity\\/\\/fa';
  const parsed = cpeProduct(`cpe:2.3:${stored}:6.5.0:*:*:*:*:*:*:*`);
  assert.deepEqual(parsed, { product: stored, version: '6.5.0' });
  assert.equal(CPE_PRODUCT_RE.test(stored), true);
  assert.equal(parsed!.product, stored);
}

/**
 * No public lifecycle table: empty versions and no curated date fields, as Active Directory.
 * The user types the versions.
 */
function testHandTypedProducts() {
  const expected: Record<string, { cpe: string[]; names: number }> = {
    'active-directory': { cpe: [], names: 0 },
    'aruba-aos-cx': { cpe: ['o:hpe:arubaos-cx'], names: 2 },
    'pure-purity-fa': { cpe: ['a:purestorage:purity', 'a:purestorage:purity\\/\\/fa'], names: 1 },
    'hpe-alletra-nimble': { cpe: ['o:hpe:nimbleos'], names: 0 },
    'rubrik-cdm': { cpe: ['a:rubrik:cdm', 'a:rubrik:cloud_data_management'], names: 1 },
    'cohesity-dataprotect': { cpe: ['a:cohesity:cohesity_dataplatform', 'a:cohesity:dataplatform'], names: 0 },
    prtg: { cpe: ['a:paessler:prtg_network_monitor'], names: 2 },
  };
  for (const [key, want] of Object.entries(expected)) {
    const product = shipped.find((item) => item.key === key);
    assert.ok(product, key);
    assert.equal(product.source_url, null, key);
    assert.equal(Object.prototype.hasOwnProperty.call(product, 'source_updated'), false, key);
    assert.deepEqual(product.versions, [], key);
    assert.deepEqual(product.cpe_products, want.cpe, key);
    assert.equal(product.cve_names?.length ?? 0, want.names, key);
  }
}

/**
 * VMware and Fortinet published exploited CVE under the vendor `n/a`, some with the only bound that
 * keeps a version (CVE-2024-38812, vCenter Server below 8.0 U3b). A name without a vendor stands
 * alone: it says the entry's product, its own name or that of a named publisher, never a generic
 * word, and one entry only carries it. The comparison is exact on both sides, so another vendor's
 * product of the same name stays out.
 */
function testNamesWithoutPublisher() {
  const block = (vendor: string, product: string) => ({ vendor_key: cveNameKey(vendor), product_key: cveNameKey(product) }) as ParsedAffected;
  const namesOf = (key: string) => (shipped.find((item) => item.key === key)!.cve_names ?? []).map((name) => ({ ...name }));
  for (const [key, product] of [['vcenter', 'VMware vCenter Server'], ['esxi', 'VMware ESXi'], ['fortios', 'Fortinet FortiOS']]) {
    assert.equal(matchingNames(namesOf(key), block('n/a', product)).length, 1, `${key} reads n/a ${product}`);
    assert.equal(matchingNames(namesOf(key), block('Another vendor', product)).length, 0, `${key} leaves another vendor's ${product}`);
    assert.equal(matchingNames(namesOf(key), block('n/a', `${product} Tools`)).length, 0, `${key} leaves another product`);
  }

  const carriers = new Map<string, string>();
  for (const product of shipped) {
    const own = [
      { vendor: product.editor, product: product.name },
      ...(product.cve_names ?? []).filter((name) => publisherOf(name.vendor)),
    ];
    for (const name of product.cve_names ?? []) {
      if (publisherOf(name.vendor)) continue;
      const label = `${product.key}: ${name.product}`;
      assert.equal(isBareProductName(name.product), false, `${label} is a generic word`);
      // Failing the full name, it starts with a word of the entry's name (`ovirt-engine`) or of its publisher (`Mulesoft`).
      const words = cveNameKey(`${product.name} ${product.editor}`).split(' ');
      assert.ok(own.some((other) => sameProduct(other, name)) || words.includes(cveNameKey(name.product).split(' ')[0]), `${label} is not a name of the entry`);
      const key = cveNameKey(name.product);
      assert.equal(carriers.get(key) ?? product.key, product.key, `${label} is on two entries`);
      carriers.set(key, product.key);
    }
  }
}

/** A product named as its own vendor, its records read one by one: the entry's product, or another one of the same name. */
function testNamesOfTheProductItself() {
  const carries = (key: string, name: string) => (shipped.find((item) => item.key === key)!.cve_names ?? [])
    .some(({ vendor, product }) => cveNameKey(vendor) === cveNameKey(name) && cveNameKey(product) === cveNameKey(name));
  for (const [key, name] of [['postgresql', 'PostgreSQL'], ['checkmk', 'Checkmk'], ['jenkins', 'Jenkins'], ['nginx', 'nginx'], ['plesk', 'Plesk'], ['gladinet-triofox', 'TrioFox']]) {
    assert.ok(carries(key, name), `${key} reads ${name} / ${name}`);
  }
  // sentry.io, One Identity, an npm module, QuickJS filed under Ubuntu, a Perl module filed under cPanel, a build of Debian.
  for (const [key, name] of [['ivanti-sentry', 'Sentry'], ['veeam-one', 'One'], ['rejetto-hfs', 'http-file-server'], ['ubuntu', 'ubuntu'], ['cpanel', 'cpanel'], ['isc-dhcp', 'isc-dhcp']]) {
    assert.equal(carries(key, name), false, `${key} leaves ${name} / ${name}`);
  }
}

/** vSphere was one entry for two products. A workspace that follows it keeps it whole; nobody else is offered it. */
function testSplitEntry() {
  const vsphere = catalog.shippedProduct('vsphere')!;
  assert.deepEqual(vsphere.cpe_products, ['a:vmware:vcenter_server', 'o:vmware:esxi']);
  assert.deepEqual(vsphere.split_into, ['esxi', 'vcenter']);
  assert.ok(catalog.keys().includes('vsphere'), 'the daily update still brings its dates');
  assert.ok(!shipped.some((product) => product.key === 'vsphere'), 'not offered');
  const [esxi, vcenter] = vsphere.split_into!.map((key) => shipped.find((product) => product.key === key)!);
  assert.deepEqual([esxi.cpe_products, vcenter.cpe_products], [['o:vmware:esxi'], ['a:vmware:vcenter_server']]);
  const names = (product: typeof esxi) => (product.cve_names ?? []).map((name) => `${name.vendor}|${name.product}`);
  assert.deepEqual(names(vsphere).sort(), [...names(esxi), ...names(vcenter)].sort(), 'it reads what both read');
  assert.equal(names(esxi).filter((name) => names(vcenter).includes(name)).length, 0);
  for (const product of [vsphere, esxi, vcenter]) assert.equal(product.family, 'hypervisor');
}

function main() {
  testUniqueKeys();
  testFamilies();
  testCuratedFields();
  testSecurityTrackers();
  testNumberingOfTheCve();
  testEscapedSlashIdentifier();
  testHandTypedProducts();
  testNamesWithoutPublisher();
  testNamesOfTheProductItself();
  testSplitEntry();
  console.log('catalog-guard.spec: ok');
}

main();
