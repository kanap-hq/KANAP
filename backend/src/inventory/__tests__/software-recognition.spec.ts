import * as assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import type { EntityManager } from 'typeorm';
import { Features } from '../../config/features';
import { packageFormatOf, packagedNumber, packageVersion } from '../../technologies/package-version';
import { suggestCatalogEntry } from '../../technologies/catalog/catalog-suggestion';
import { catalogEntryName, TechnologyCatalogService, type CatalogProduct } from '../../technologies/catalog/technology-catalog.service';
import { readProductName } from '../../vulnerabilities/cve-product-name';
import { catalogSuggester, InventoryNamesService } from '../inventory-names.service';
import { branchOf } from '../inventory-plan';
import type { InventorySoftware, SoftwareTarget } from '../inventory.types';
import { boundedText } from '../inventory.types';
import { nameWithoutVariant, shownPublisher, softwareIdentity, softwareVersion } from '../software-name';
import { alignProducts, factsOf, NameIndex, recognize, targetKey, type KnownApplication, type Named, type RecognitionNames } from '../software-recognition';
import { PACKAGE_RULES, ruleFor, SOFTWARE_RULES, TYPE_RULES, typeRuleFor } from '../software-rules';

/** How a software of an inventory is known, and recognised (lot V6a of 26.12.5). Pure: no database. */
assert.ok(readdirSync(__dirname).length > 0);

const identity = (seen: InventorySoftware) => {
  const found = softwareIdentity(seen);
  assert.ok(found, seen.name);
  return found;
};
const key = (publisher: string | null, name: string, version: string | null = null) => identity({ publisher, name, version }).key;

// ---- One software, whatever its version, its architecture and its language -----------------------
assert.equal(key('Mozilla', 'Mozilla Thunderbird (x64 fr)', '159.0'), key('Mozilla Corporation', 'Mozilla Thunderbird (x86 en-US)', '140.2'));
assert.equal(nameWithoutVariant('Mozilla Firefox 128.0 (x64 fr)', '128.0'), 'Mozilla Firefox');
assert.equal(nameWithoutVariant('Java 8 Update 401 (64-bit)', '8.0.4010.10'), 'Java');
assert.equal(nameWithoutVariant('Python 3.12.1 Core Interpreter (64-bit)', '3.12.1150.0'), 'Python Core Interpreter');
assert.equal(nameWithoutVariant('Microsoft .NET Runtime - 8.0.1 (x64)', '64.4.1'), 'Microsoft .NET Runtime');
assert.equal(nameWithoutVariant('Microsoft Office LTSC Professional Plus 2024 - fr-fr', '16.0.17932.21222'), 'Microsoft Office LTSC Professional Plus 2024');
assert.equal(nameWithoutVariant('PostgreSQL 16', '16.2-1'), 'PostgreSQL');
assert.equal(nameWithoutVariant('PuTTY release 0.76 (64-bit)', '0.76.0.0'), 'PuTTY');
assert.equal(nameWithoutVariant('Adobe Acrobat Reader - Français', '23.006.20320'), 'Adobe Acrobat Reader');
assert.equal(nameWithoutVariant('7-Zip 24.08 (x64)', '24.08'), '7-Zip');
assert.equal(nameWithoutVariant('Notepad++ (64-bit x64)', '8.6.2'), 'Notepad++');
assert.equal(nameWithoutVariant('Apache Tomcat 9.0 (remove only)', '9.0.85'), 'Apache Tomcat');
// A release that is a part of the product's name stays, and so does what brackets really say.
assert.equal(nameWithoutVariant('Microsoft SQL Server 2019 (64-bit)', '15.0.2000.5'), 'Microsoft SQL Server 2019');
assert.equal(nameWithoutVariant('Zimbra Collaboration Suite (ZCS)', null), 'Zimbra Collaboration Suite (ZCS)');
assert.notEqual(key('Contoso', 'Editor Pro'), key('Contoso', 'Editor'));
assert.notEqual(key('Contoso', 'Editor'), key('Northwind', 'Editor'));
assert.equal(nameWithoutVariant('2.0', '2.0'), '2.0', 'a name that is only a number stays');

// A package: known by its name, whoever built it. The publisher alone never says it is one.
assert.equal(key('Ubuntu', 'apache2', '2.4.58-1ubuntu8.21'), key('Debian Apache Maintainers <x@example.org>', 'apache2', '2.4.62-1~deb12u1'));
assert.equal(identity({ publisher: 'Red Hat, Inc.', name: 'httpd', version: '2.4.37' }).package_format, 'rpm');
assert.equal(identity({ publisher: null, name: 'semaphore', version: '2.18.20' }).package_format, null);
assert.equal(identity({ publisher: 'Microsoft Corporation', name: 'Photos', version: '1.0-2' }).package_format, null);
assert.equal(identity({ publisher: 'Vendor', name: 'tool', version: '1.2-1', package_format: 'DEB' }).package_format, 'deb');
// The distribution is written as the publisher of what it did not build: a plain number says so, except on its own tools.
assert.deepEqual([identity({ publisher: 'Ubuntu', name: 'semaphore', version: '2.10.22' })].map(({ publisher, package_format }) => [publisher, package_format]), [[null, null]]);
assert.deepEqual([identity({ publisher: 'Ubuntu', name: 'netbase', version: '6.4' })].map(({ publisher, package_format }) => [publisher, package_format]), [['Ubuntu', 'deb']]);
for (const [name, version] of [['unminimize', '0.2.1'], ['whois', '5.5.22'], ['hostname', '3.25'], ['logcheck-database', '1.4.3']] as const) {
  assert.equal(identity({ publisher: 'Ubuntu Developers', name, version }).package_format, 'deb', `${name}: the distribution's own tool, whose version has no revision`);
}
// The publisher of a package is that of one of the servers which have its name: a distribution's is not shown.
for (const publisher of ['Red Hat, Inc.', 'Ubuntu Developers <ubuntu-devel-discuss@lists.ubuntu.com>', 'Debian OpenSSL Team', 'SUSE LLC <https://www.suse.com/>']) assert.equal(shownPublisher(publisher, 'rpm'), null, publisher);
assert.deepEqual([shownPublisher('Docker Inc.', 'deb'), shownPublisher('Red Hat, Inc.', null), shownPublisher(null, 'deb')], ['Docker Inc.', 'Red Hat, Inc.', null]);
assert.equal(identity({ publisher: 'Ubuntu', name: 'semaphore', version: '2.10.22' }).key, identity({ publisher: 'Debian', name: 'semaphore', version: '2.10.22-1' }).key);

// Names come from outside: bounded, without control characters, kept as text.
assert.equal(boundedText('  a\u0000b\u202e c ', 10), 'a b c');
assert.equal(boundedText('a\ud800b', 10), 'a\ufffdb', 'half a character, which PostgreSQL refuses');
assert.equal(identity({ name: 'x'.repeat(5000) }).name.length, 300);
assert.equal(identity({ name: "<img src=x onerror=alert(1)>'; DROP TABLE x" }).name, "<img src=x onerror=alert(1)>'; DROP TABLE x");
assert.equal(softwareIdentity({ name: ' \t ' }), null);

// ---- The version of a package ---------------------------------------------------------------------
for (const [version, format, number] of [
  ['2.4.58-1ubuntu8.21', 'deb', '2.4.58'], ['1:10.11.14-0ubuntu0.24.04.1', 'deb', '10.11.14'], ['1:9.6p1-3ubuntu13.20', 'deb', '9.6p1'],
  ['1:1.22-1', 'deb', '1.22'], ['9.2.0+dfsg-0ubuntu5', 'deb', '9.2.0'], ['5:7.0.15-1~deb12u7', 'deb', '7.0.15'], ['1:10.11.6+maria~deb12', 'deb', '10.11.6'],
  ['2.4.37-65.module+el8.10.0+22069', 'rpm', '2.4.37'], ['3.0.7-27.el9', 'rpm', '3.0.7'], ['2.4.58-150600.5.23.1', 'rpm', '2.4.58'], ['2.4.58-r1', 'apk', '2.4.58'],
  ['1.22.1-9 (deb)', 'deb', '1.22.1'], ['4.2-1build2', 'deb', '4.2'],
] as const) {
  assert.equal(packageFormatOf(version), format, version);
  assert.equal(packagedNumber(version), number, version);
}
for (const version of ['14.1-66.59', '7.1.1-39', '7.0.1-5151', '159.0.8154.113', '10.0.26200.9711', '13.2.9', '17.1.0-ee.0', '10.2.7-h3', '7.0.5,build0304', '1.2.3-build1234', '22.4R3-S2', null]) {
  assert.equal(packageFormatOf(version), null, String(version));
}
assert.equal(packageVersion('1.22.1-9', 'deb'), '1.22.1-9 (deb)', 'a package whose version bears no mark says its format');
assert.equal(packageVersion('2.4.58-1ubuntu8.21', 'deb'), '2.4.58-1ubuntu8.21');
assert.equal(packageVersion('1.2.3', null), '1.2.3');

// ---- The shipped rules, each with its examples ----------------------------------------------------
for (const [rules, packaged] of [[PACKAGE_RULES, true], [SOFTWARE_RULES, false]] as const) {
  for (const rule of rules) {
    assert.ok(rule.examples.length > 0, String(rule.name));
    if ('catalog' in rule.outcome) assert.ok(catalogEntryName(rule.outcome.catalog), `the catalog has ${rule.outcome.catalog}`);
    for (const example of rule.examples) {
      const [name, publisher] = example.split('|').reverse();
      const read = identity({ name, publisher, package_format: packaged ? 'deb' : null });
      assert.equal(ruleFor(rules, read.name, read.publisher), rule, `${example} is read by ${rule.name}`);
    }
  }
}

// ---- Recognition ----------------------------------------------------------------------------------
const named = (target: SoftwareTarget, vendor: string | null, product: string, weight = 0): Named => ({ target, read: readProductName({ vendor, product }), weight });
const catalog = (entry: string, editor: string, name: string): Named => named({ kind: 'catalog', key: entry, name, editor }, editor, name);
const cve = (vendor: string, product: string, count: number): Named => named({ kind: 'cve_name', vendor, product, name: product, editor: vendor }, vendor, product, count);
const technology = (id: string, editor: string | null, name: string): Named => named({ kind: 'technology', id }, editor, name);
const application = (id: string, name: string): Named => named({ kind: 'application', id }, null, name);
type Known = Partial<Omit<KnownApplication, 'id'>> & { /** The product it follows, by its key. */ follows?: string };

function names(over: Partial<Record<'technologies' | 'catalog' | 'cve' | 'applications', Named[]>> & { known?: Record<string, Known> } = {}): RecognitionNames {
  const entries = over.catalog ?? [catalog('prtg', 'Paessler', 'PRTG Network Monitor'), catalog('apache-http-server', 'Apache', 'Apache HTTP Server'), catalog('nginx', 'F5', 'NGINX')];
  const published = over.cve ?? [cve('Google', 'Chrome', 7000), cve('microsoft', 'Microsoft Edge', 180), cve('Microsoft Corporation', 'Microsoft Edge', 90), cve('keepassxreboot', 'KeePassXC', 2), cve('semaphoreui', 'semaphore', 4), cve('GLPI Project', 'GLPI Agent', 3)];
  const suggest = catalogSuggester(entries.map(({ target }) => ({ ...target, cpe_products: [], cve_names: [] }) as unknown as CatalogProduct));
  return {
    suggested: ({ name, publisher }) => {
      const product = suggest({ name, editor: publisher });
      const target = entries.find((entry) => entry.target.kind === 'catalog' && entry.target.key === product?.key)?.target;
      return product && target ? { target, sure: factsOf({ name, publisher }, [{ vendor: product.editor, product: product.name }]).same_publisher === true } : null;
    },
    technologies: new NameIndex(over.technologies ?? []), catalog: new NameIndex(entries), cve: new NameIndex(published), applications: new NameIndex(over.applications ?? []),
    application: (id) => ({ id, editor: over.known?.[id]?.editor ?? null, in_house: over.known?.[id]?.in_house ?? false, tracks: !!over.known?.[id]?.follows }),
    followers: (product) => Object.entries(over.known ?? {}).flatMap(([id, { follows }]) => (follows === targetKey(product) ? [id] : [])),
    ofCatalog: (wanted) => {
      const target = entries.find((entry) => entry.target.kind === 'catalog' && entry.target.key === wanted)?.target;
      return target?.kind === 'catalog' ? { target, sure: true, names: [{ vendor: target.editor, product: target.name }] } : null;
    },
    cveList: published.length > 0,
    ofCve: (vendor, product) => published.find(({ target }) => target.kind === 'cve_name' && target.vendor === vendor && target.product === product)?.target ?? null,
  };
}
const read = (seen: InventorySoftware, given = names(), systems: string[] = []) => recognize(identity(seen), given, systems);
const summary = ({ state, reason, candidates }: ReturnType<typeof read>) => [state, reason, candidates.length];

// One sure answer: the name and the publisher. The most published spelling of one product is taken.
assert.deepEqual(summary(read({ publisher: 'Google LLC', name: 'Google Chrome', version: '159.0' })), ['ready', 'cve_name', 1]);
assert.deepEqual(read({ publisher: 'Microsoft Corporation', name: 'Microsoft Edge', version: '159.0' }).target, { kind: 'cve_name', vendor: 'microsoft', product: 'Microsoft Edge', name: 'Microsoft Edge', editor: 'microsoft', as: 'utility' });
assert.deepEqual(read({ publisher: 'Ubuntu', name: 'apache2', version: '2.4.58-1ubuntu8.21' }).target, { kind: 'catalog', key: 'apache-http-server', name: 'Apache HTTP Server', editor: 'Apache' });

// In doubt, a question: no publisher, another one, two products, a name that only starts alike, nothing known.
assert.deepEqual(summary(read({ name: 'semaphore', version: '2.18.20' })), ['to_decide', 'publisher_missing', 1]);
assert.deepEqual(summary(read({ publisher: 'KeePassXC Team', name: 'KeePassXC', version: '2.7.12' })), ['to_decide', 'publisher_differs', 1]);
assert.deepEqual(read({ publisher: 'Nmap Project', name: 'Npcap OEM', version: '1.60' }).target, { kind: 'new', name: 'Npcap OEM', editor: 'Nmap Project', as: 'utility' }, 'a common utility nobody publishes under');
assert.deepEqual(summary(read({ publisher: 'Martin Prikryl', name: 'WinSCP 6.1.2', version: '6.1.2' }, names({ cve: [] }))), ['to_decide', 'unknown', 0], 'without the CVE.org list, nobody knows whether it has a name');
assert.deepEqual(summary(read({ publisher: 'Contoso', name: 'Weighing client', version: '2.1' })), ['to_decide', 'unknown', 0], 'one word of a name does not say the product is known');
const zip = { publisher: 'Igor Pavlov', name: '7-Zip 23.01 (x64)', version: '23.01' };
const forks = [cve('mcmilk', '7-Zip', 8), cve('7-Zip', '7-Zip', 20)];
assert.deepEqual(read(zip, names({ catalog: [catalog('7-zip', '7-Zip', '7-Zip')], cve: forks })).target, { kind: 'catalog', key: '7-zip', name: '7-Zip', editor: '7-Zip', as: 'utility' }, 'its author is not a doubt');
assert.deepEqual(summary(read({ ...zip, publisher: 'Contoso' }, names({ cve: forks }))), ['to_decide', 'publisher_differs', 2]);
assert.deepEqual((read({ publisher: 'Veeam Software Group GmbH', name: 'Veeam Agent for Microsoft Windows' }, names({ cve: [cve('Veeam', 'Agent for Microsoft Windows', 3)] })).target as { name?: string }).name, 'Veeam Agent for Microsoft Windows', 'named as the servers write it');
assert.deepEqual(summary(read({ publisher: 'Google LLC', name: 'Google Chrome Beta', version: '1' })), ['to_decide', 'name_close', 1]);
// Another publisher's product that shares a word such as `server` or `windows` is no candidate: accepting a page of questions would take it.
const absurd = names({ catalog: [catalog('couchbase', 'Couchbase', 'Couchbase Server'), catalog('windows', 'Microsoft', 'Windows'), catalog('backup-exec', 'Veritas', 'Backup Exec')], technologies: [technology('t1', 'Northwind', 'Northwind Monitoring')] });
for (const seen of [{ publisher: 'FileZilla', name: 'FileZilla Server' }, { publisher: 'CrowdStrike, Inc.', name: 'CrowdStrike Windows Sensor' }, { name: 'Windows Sensor' }, { publisher: 'Contoso', name: 'Contoso Monitoring' }]) {
  assert.deepEqual(summary(read(seen, absurd)), ['to_decide', 'unknown', 0], seen.name);
}
assert.deepEqual(summary(read({ publisher: 'Symantec Corporation', name: 'Symantec Backup Exec' }, absurd)), ['to_decide', 'publisher_differs', 1], 'a product that changed hands keeps its candidate');
assert.deepEqual(summary(read({ publisher: 'Northwind', name: 'Northwind Monitoring Console' }, absurd)), ['to_decide', 'name_close', 1], 'the same publisher');
assert.deepEqual(summary(read({ publisher: 'The Git Development Community', name: 'Git' }, names({ catalog: [catalog('git', 'Software Freedom Conservancy', 'Git')] }))), ['to_decide', 'publisher_differs', 1], 'a short name is a name');
// The program of the workstation, under the name of the server.
assert.deepEqual(summary(read({ publisher: '8x8 Inc.', name: 'Jitsi Meet' })).slice(0, 2), ['to_decide', 'client']);
const twins = names({ technologies: [technology('t1', 'Contoso', 'Editor'), technology('t2', 'Contoso', 'Contoso Editor')] });
assert.deepEqual(summary(read({ publisher: 'Contoso', name: 'Editor' }, twins)), ['to_decide', 'several_candidates', 2]);

// The catalog: its one clear entry (`suggestCatalogEntry`), from the same publisher. Two entries that answer are a question.
const shipped = (...entries: Array<[string, string, string]>) => names({ catalog: entries.map(([entry, editor, name]) => catalog(entry, editor, name)), cve: [cve('Contoso', 'Data Hub', 9)] });
assert.deepEqual(summary(read({ publisher: 'Contoso Ltd.', name: 'DataHub 4' }, shipped(['hub', 'Contoso', 'Contoso Data-Hub 4']))), ['ready', 'catalog_name', 1], 'the spacing aside');
assert.deepEqual(summary(read({ publisher: 'Contoso', name: 'Data Hub' }, shipped(['hub', 'Contoso', 'Contoso Data Hub'], ['hub-2', 'Contoso', 'Data  Hub.']))), ['to_decide', 'several_candidates', 2]);
assert.deepEqual(summary(read({ publisher: 'Fabrikam', name: 'Data Hub' }, shipped(['hub', 'Contoso', 'Data Hub']))), ['to_decide', 'publisher_differs', 1]);
assert.deepEqual(summary(read({ name: 'Data Hub' }, shipped(['hub', 'Contoso', 'Data Hub']))), ['to_decide', 'publisher_missing', 1]);
// A name of CVE.org that an entry or a technology already bears is that one, and two spellings of a publisher are one product.
const mysql = [cve('Oracle Corporation', 'MySQL Server', 1123), cve('Oracle', 'MySQL Server', 20)];
const community = { publisher: 'Oracle Corporation', name: 'MySQL Server Community Edition', version: '8.0.36' };
const shown = (given: RecognitionNames) => read(community, given).candidates.map((target) => (target.kind === 'cve_name' ? `${target.vendor}/${target.product}` : target.kind));
assert.deepEqual(shown(names({ catalog: [], cve: mysql })), ['Oracle Corporation/MySQL Server'], 'the most published spelling');
const entry = { kind: 'catalog' as const, key: 'mysql', name: 'MySQL', editor: 'Oracle' };
assert.deepEqual(shown(names({ catalog: [named(entry, 'Oracle', 'MySQL'), named(entry, 'Oracle Corporation', 'MySQL Server')], cve: mysql })), ['catalog']);
assert.deepEqual(shown(names({ catalog: [], technologies: [technology('t1', 'Oracle Corporation', 'MySQL Server')], cve: mysql })), ['technology']);
assert.deepEqual(summary(read({ name: 'Data Hub' }, names({ catalog: [], cve: [cve('Contoso', 'Data Hub', 9), cve('Fabrikam', 'Data Hub', 4)] }))), ['to_decide', 'publisher_missing', 2], 'two publishers stay two answers');
// A record that names no publisher, or a distribution, speaks of the product of that name; another publisher's does not.
const redis = [cve('n/a', 'redis', 90), cve('Debian', 'redis', 80), cve('[UNKNOWN]', 'redis', 70), cve('redis', 'redis', 46), cve('@langchain', 'redis', 1)];
const vendors = (given: RecognitionNames) => read({ name: 'redis' }, given).candidates.map((target) => (target.kind === 'cve_name' ? target.vendor : target.kind));
assert.deepEqual(vendors(names({ catalog: [], technologies: [technology('t1', 'Redis', 'Redis')], cve: redis })), ['technology', '@langchain']);
assert.deepEqual(vendors(names({ catalog: [], cve: redis })), ['redis', '@langchain']);
assert.deepEqual(vendors(names({ catalog: [], cve: redis.slice(0, 1) })), ['n/a'], 'alone, it is the answer');
// The name of a package, from a source that does not say it is one: sure with its publisher, a question without.
const engine = names({ catalog: [catalog('docker-engine', 'Docker', 'Docker Engine')], cve: [] });
assert.deepEqual(summary(read({ publisher: 'Docker', name: 'docker-ce' }, engine)), ['ready', 'rule', 1]);
assert.deepEqual(summary(read({ publisher: 'Docker Inc.', name: 'docker-ce', version: '26.1.3' }, engine)), ['ready', 'rule', 1]);
assert.deepEqual(summary(read({ name: 'docker-ce' }, engine)), ['to_decide', 'publisher_missing', 1]);
assert.deepEqual(summary(read({ publisher: 'Contoso', name: 'docker-ce' }, engine)), ['to_decide', 'publisher_differs', 1]);
assert.deepEqual(summary(read({ publisher: 'Docker', name: 'docker-ce-cli' }, engine)), ['set_aside', 'library', 0]);
// Read among the entries that share the end of a name, the answer is the one the whole catalog gives.
const all = new (TechnologyCatalogService as unknown as new () => TechnologyCatalogService)().all();
const suggest = catalogSuggester(all);
const free = { keys: new Set<string>(), names: new Set<string>() };
for (const [index, product] of all.entries()) {
  const other = all[(index * 7) % all.length];
  for (const seen of [{ name: product.name, editor: product.editor }, { name: `${product.editor ?? ''} ${product.name}`, editor: null }, { name: product.name.replace(/[\s.-]/g, ''), editor: product.editor }, { name: product.name, editor: other.editor }, { name: (product.cpe_products[0] ?? '::x').split(':')[2], editor: null }]) {
    assert.equal(suggest(seen)?.key ?? null, suggestCatalogEntry(seen, all, free)?.key ?? null, JSON.stringify(seen));
  }
}

// The workspace first: its technology of that name, and never a second one beside a technology typed by hand.
assert.deepEqual(read({ publisher: 'Google LLC', name: 'Google Chrome' }, names({ technologies: [technology('t1', 'Google', 'Chrome')] })).target, { kind: 'technology', id: 't1' });
assert.deepEqual(summary(read({ publisher: 'Google LLC', name: 'Google Chrome' }, names({ technologies: [technology('t1', null, 'Google Chrome')] }))), ['to_decide', 'publisher_differs', 2]);

// The application of the workspace that has the name of the software is that software, and follows its product.
const prtg = { publisher: 'Paessler GmbH', name: 'PRTG Network Monitor', version: '26.2.116.1542' };
const product = { kind: 'catalog', key: 'prtg', name: 'PRTG Network Monitor', editor: 'Paessler' };
const mine = [application('a1', 'PRTG Network Monitor')];
const joined = read(prtg, names({ applications: mine }));
assert.deepEqual(summary(joined), ['ready', 'application_name', 1]);
assert.deepEqual(joined.target, { kind: 'application', id: 'a1', product });
assert.equal(read(prtg, names({ applications: mine, known: { a1: { editor: 'Paessler AG' } } })).state, 'ready');
// In doubt, a person says: the technology is there too, the application is made in house, or two have the name, or another publisher's, or it follows something else.
for (const [reason, given] of Object.entries({
  technology: names({ applications: mine, technologies: [technology('t1', 'Paessler', 'PRTG Network Monitor')] }), in_house: names({ applications: mine, known: { a1: { in_house: true } } }),
  two: names({ applications: [...mine, application('a2', 'PRTG Network Monitor')] }), namesake: names({ applications: mine, known: { a1: { editor: 'Contoso' } } }), other: names({ applications: mine, known: { a1: { follows: 'catalog:grafana' } } }),
})) assert.deepEqual([read(prtg, given).state, read(prtg, given).reason, read(prtg, given).target, read(prtg, given).candidates.some(({ kind }) => kind === 'application')], ['to_decide', 'also_application', null, true], reason);
// The one that follows the product is it, whatever its name; two that do are a question.
const follower = { follows: 'catalog:prtg' };
assert.deepEqual(read(prtg, names({ known: { a7: { ...follower, in_house: true } } })).target, { kind: 'application', id: 'a7', product });
assert.deepEqual(summary(read(prtg, names({ known: { a7: follower, a8: follower } }))), ['to_decide', 'also_application', 3]);
// Nobody knows the product, or the inventory gives no publisher: the name is enough, and the product is the one the application's editor confirms.
assert.deepEqual(read({ publisher: 'Contoso', name: 'Payroll Suite' }, names({ applications: [application('a1', 'Payroll Suite')] })).target, { kind: 'application', id: 'a1', product: { kind: 'new', name: 'Payroll Suite', editor: 'Contoso' } });
const unnamed = (editor: string | null) => read({ name: 'semaphore' }, names({ applications: [application('a1', 'Semaphore')], known: { a1: { editor } } })).target as { product: { kind: string } };
assert.deepEqual([unnamed('SemaphoreUI').product.kind, unnamed(null).product.kind], ['cve_name', 'new']);

// Nextcloud on Windows is its client: a utility, never the application of that name nor the server of the catalog. Elsewhere, a question.
const cloud = names({ catalog: [catalog('nextcloud', 'Nextcloud', 'Nextcloud Server')], applications: [application('a1', 'Nextcloud')] });
const nextcloud = { publisher: 'Nextcloud GmbH', name: 'Nextcloud', version: '33.0.4' };
assert.deepEqual(read(nextcloud, cloud, ['Microsoft Windows Server 2022']).target, { kind: 'new', name: 'Nextcloud Desktop', editor: 'Nextcloud', as: 'utility' });
assert.equal(read(nextcloud, cloud, ['Microsoft Windows 11 Pro', 'Ubuntu 24.04']).state, 'to_decide');
assert.deepEqual(read(nextcloud, names({ technologies: [technology('t1', 'Nextcloud', 'Nextcloud Desktop')] }), ['Windows Server 2022']).target, { kind: 'technology', id: 't1' });

// The type: the shipped rules, then the catalog, else a utility. Only a utility says so.
for (const { name, type, examples } of TYPE_RULES) for (const example of examples) assert.equal(typeRuleFor(example)?.type, type, `${example}: ${name}`);
for (const { name, kind } of all) {
  if (kind === 'utility') assert.equal(typeRuleFor(name)?.type, 'utility', `${name} is a utility`);
  else assert.ok(!typeRuleFor(name) || /\bagent\b|^pgAdmin$|^Microsoft Defender Antivirus$|^Chef Infra Client$/i.test(name), `${name} is a technology`);
}
const tools = all.filter(({ kind }) => kind === 'utility');
/**
 * The common tools of the servers, under the names Windows lists them by, in the version their number or their year says.
 * Read by the service itself, on a workspace that has none of them yet, with and without the names of CVE.org.
 */
async function testCommonTools() {
  const service = new InventoryNamesService(new (TechnologyCatalogService as unknown as new () => TechnologyCatalogService)(), {} as never);
  const names = tools.flatMap(({ cve_names }) => (cve_names ?? []).map(({ vendor, product: name }) => ({ vendor, product: name, cves: 5 })));
  const seen = [
    ['Google LLC', 'Google Chrome', '158.0.7801.61', 'google-chrome', '158.0'],
    ['Microsoft Corporation', 'Microsoft Edge', '158.0.4123.50', 'microsoft-edge', '158.0'],
    ['Mozilla', 'Mozilla Firefox (x64 fr)', '162.0.1', 'mozilla-firefox', '162.0'],
    ['Mozilla', 'Mozilla Firefox ESR (x64 fr)', '153.9.0', 'mozilla-firefox', '153.9'],
    ['Microsoft Corporation', 'Microsoft Office LTSC Standard 2021 - fr-fr', '16.0.14332.20763', 'microsoft-office', '2021'],
    ['Microsoft Corporation', 'Microsoft Office Standard 2019 - en-us', '16.0.10417.20207', 'microsoft-office', '2019'],
    ['Microsoft Corporation', 'Microsoft Office Professional Plus 2016', '16.0.4266.1001', 'microsoft-office', '2016'],
    ['Microsoft Corporation', 'Microsoft Office Professional Plus 2013', '15.0.4569.1506', 'microsoft-office', '2013 SP1'],
    ['Microsoft Corporation', 'Microsoft 365 Apps for enterprise - fr-fr', '16.0.19929.20062', 'microsoft-365-apps', '16.0'],
    ['Adobe', 'Adobe Acrobat (64-bit)', '26.001.21651', 'adobe-acrobat', '26.001'],
    ['Adobe', 'Adobe Acrobat 2024', '24.001.30529', 'adobe-acrobat-2024', '24.001'],
    ['Adobe Systems Incorporated', 'Adobe Acrobat Reader DC - Français', '23.008.20470', 'adobe-acrobat-reader', '23.008'],
    ['win.rar GmbH', 'WinRAR 7.23 (64-bit)', '7.23.0', 'winrar', '7.23'],
    ['Igor Pavlov', '7-Zip 26.01 (x64)', '26.01', '7-zip', '26.01'],
    ['Notepad++ Team', 'Notepad++ (64-bit x64)', '8.9.8', 'notepad-plus-plus', '8.9'],
  ] as const;
  Object.assign(Features, { VULNERABILITY_FEED_ENABLED: true, CVE_LIST_FEED_ENABLED: true });
  for (const published of [names, []]) {
    const manager = { query: async (sql: string) => (/vulnerability_cve_affected/.test(sql) ? published : []) } as unknown as EntityManager;
    for (const [publisher, name, version, wanted, branch] of seen) {
      const software = identity({ publisher, name, version });
      const found = recognize(software, await service.load(manager, 'tenant', [software]), ['Microsoft Windows Server 2022']);
      const target = found.target as Extract<SoftwareTarget, { kind: 'catalog' }>;
      assert.deepEqual([found.state, target?.key, target?.as], ['ready', wanted, 'utility'], `${name}, ${published.length} published names`);
      const versions = tools.find((tool) => tool.key === wanted)!.versions.map((one) => ({ id: one.key, ...one }));
      assert.equal(branchOf(versions, version, software.name)?.label, branch, `${name}: its version`);
    }
    const explorer = identity({ publisher: 'Microsoft Corporation', name: 'Internet Explorer 11', version: '11.0' });
    assert.equal(recognize(explorer, await service.load(manager, 'tenant', [explorer]), []).reason, 'system_component', 'a part of Windows');
  }
  // Records the workspace already has, made before the catalog knew these tools: each stays the one of its product.
  const held = [
    { id: 'zip', name: '7-Zip', editor: '7-Zip', cve_names: [{ vendor: '7-Zip', product: '7-Zip' }] },
    { id: 'reader', name: 'Acrobat Reader', editor: 'Adobe', cve_names: [{ vendor: 'Adobe', product: 'Acrobat Reader' }] },
    { id: 'apps', name: 'Microsoft 365 Apps for enterprise', editor: 'Microsoft', cve_names: [{ vendor: 'Microsoft', product: 'Microsoft 365 Apps for Enterprise' }] },
    { id: 'office', name: 'Microsoft Office LTSC Standard 2021', editor: 'Microsoft', cve_names: [] },
    { id: 'firefox', name: 'Mozilla Firefox', editor: 'Mozilla', cve_names: [{ vendor: 'Mozilla', product: 'Firefox' }] },
    { id: 'esr', name: 'Mozilla Firefox ESR', editor: 'Mozilla', cve_names: [{ vendor: 'Mozilla', product: 'Firefox ESR' }] },
  ].map((row) => ({ catalog_key: null, ...row }));
  const workspace = { query: async (sql: string) => (/vulnerability_cve_affected/.test(sql) ? names : /FROM technologies WHERE/.test(sql) ? held : []) } as unknown as EntityManager;
  for (const [publisher, name, version, wanted] of [
    ['Igor Pavlov', '7-Zip 26.01 (x64)', '26.01', 'zip'],
    ['Adobe Systems Incorporated', 'Adobe Acrobat Reader DC - Français', '23.008.20470', 'reader'],
    ['Microsoft Corporation', 'Microsoft 365 Apps for business - fr-fr', '16.0.19929.20062', 'apps'],
    ['Microsoft Corporation', 'Microsoft Office LTSC Standard 2021 - fr-fr', '16.0.14332.20763', 'office'],
    ['Mozilla', 'Mozilla Firefox (x64 fr)', '162.0.1', 'firefox'],
    ['Mozilla', 'Mozilla Firefox ESR (x64 fr)', '153.9.0', 'esr'],
  ] as const) {
    const software = identity({ publisher, name, version });
    const found = recognize(software, await service.load(workspace, 'tenant', [software]), []);
    assert.deepEqual([found.state, found.target], ['ready', { kind: 'technology', id: wanted }], `${name}: its record`);
  }
}
for (const server of ['Microsoft SQL Server', 'Office Web Apps Server', 'Microsoft Project Server 2019', 'ONLYOFFICE Docs']) assert.equal(typeRuleFor(server), null, server);
assert.equal((read({ publisher: 'Google LLC', name: 'Google Chrome' }).target as { as?: string }).as, 'utility');
assert.equal('as' in read(prtg).target!, false);
assert.equal((read({ publisher: 'Contoso', name: 'Shiny' }, names({ cve: [cve('Contoso', 'Shiny', 1)] })).target as { as?: string }).as, 'utility', 'nothing places it');

// One product, one record: the lines nobody decided on follow the latest a person decided, before Kad.
const own = { kind: 'cve_name' as const, vendor: 'Contoso', product: 'Shiny', name: 'Shiny', editor: 'Contoso', as: 'utility' as const };
const { as: _, ...asTechnology } = own;
const line = (id: string, target: SoftwareTarget, decided_as: string | null = null, day = 1) => ({ id, target, own: decided_as ? null : own as SoftwareTarget, decided_as, decided_at: decided_as ? new Date(2026, 0, day) : null });
const application1: SoftwareTarget = { kind: 'new_application', name: 'Shiny', editor: 'Contoso', product: asTechnology };
const followers = (...rows: ReturnType<typeof line>[]) => alignProducts([line('free', own), ...rows]).map(({ row, target }) => [row.id, target]);
assert.deepEqual(followers(), [['free', own]]);
assert.deepEqual(followers(line('p', asTechnology, 'person'), line('k', own, 'kad', 9)), [['free', asTechnology]]);
assert.deepEqual(followers(line('p', asTechnology, 'person'), line('q', application1, 'person', 2)), [['free', application1]]);

// Noise, with its reason: what the source marks, the system, patches, libraries and the packages that are not a product.
assert.deepEqual(summary(read({ publisher: 'Microsoft Corporation', name: 'Narrator', component: 'system' })), ['set_aside', 'system_component', 0]);
assert.deepEqual(summary(read({ publisher: 'Microsoft Corporation', name: 'Clock', component: 'built_in' })), ['set_aside', 'built_in_app', 0]);
assert.deepEqual(summary(read({ name: 'KB5034441', component: 'update' })), ['set_aside', 'update', 0]);
assert.deepEqual(summary(read({ publisher: 'Ubuntu', name: 'libssl3t64', version: '3.0.13-0ubuntu3.18' })), ['set_aside', 'library', 0]);
assert.deepEqual(summary(read({ publisher: 'Ubuntu', name: 'bolt', version: '0.9.7-1' })), ['set_aside', 'distribution_package', 0]);
assert.deepEqual(summary(read({ publisher: 'Microsoft Corporation', name: 'Windows Server Update Services 3.0 SP2' }))[0], 'to_decide', 'a product, whose name begins as the system');
assert.deepEqual(summary(read({ publisher: 'Ubuntu', name: 'netbeans', version: '12.1-3' }, names({ cve: [cve('Apache Software Foundation', 'Apache NetBeans', 1)] }))), ['ready', 'rule', 1]);
assert.equal(read({ publisher: 'Ubuntu', name: 'netbeans', version: '12.1-3' }).state, 'to_decide');
for (const version of ['n/a', 'Unknown', '-', 'N.A.']) assert.equal(softwareVersion({ name: 'Tool', version }), null, version);
assert.equal(softwareVersion({ name: 'Tool', version: '1.0' }), '1.0');
assert.deepEqual(['ad 8.0.6', 'Version 2.1', '15 SP5', 'U3m'].map((version) => softwareVersion({ name: 'Tool', version })), ['8.0.6', '2.1', '15 SP5', 'U3m']);
assert.deepEqual(summary(read({ name: 'Ubuntu 24.04.4 LTS', version: '24.04.4 LTS (Noble Numbat)' })), ['set_aside', 'operating_system', 0]);
// The agent of the inventory, whose package the distribution did not build: a utility.
assert.deepEqual(summary(read({ publisher: 'Ubuntu', name: 'glpi-agent', version: '1:1.22-1' })), ['ready', 'rule', 1]);

/** What was read is kept for an hour, up to a number of applications: starting over takes nothing from the answer in hand. */
async function testClearApplicationsKept() {
  const service = new InventoryNamesService({} as never, {} as never) as any;
  const asked: number[] = [];
  service.readClear = async (_mg: unknown, _tenantId: string, unread: Array<{ id: string }>) => { asked.push(unread.length); return new Set(unread.map(({ id }) => id)); };
  const named = (name: string) => ({ id: name, name, editor: 'Editor', version: null });
  const mine = ['Confluence', 'GitLab', 'Grafana'].map(named);
  await service.clearApplications(null, 'a', mine);
  await service.clearApplications(null, 'b', Array.from({ length: 19_997 }, (_, i) => named(`x${i}`)));
  assert.deepEqual([...(await service.clearApplications(null, 'a', [...mine, named('Jenkins')]))].sort(), ['Confluence', 'GitLab', 'Grafana', 'Jenkins']);
  assert.deepEqual(asked, [3, 19_997, 1]);
}

testCommonTools().then(testClearApplicationsKept).then(() => console.log('software recognition: ok')).catch((err) => { console.error(err); process.exit(1); });
