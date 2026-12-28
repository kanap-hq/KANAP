import * as assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { packageFormatOf, packagedNumber, packageVersion } from '../../technologies/package-version';
import { suggestCatalogEntry } from '../../technologies/catalog/catalog-suggestion';
import { catalogEntryName, TechnologyCatalogService, type CatalogProduct } from '../../technologies/catalog/technology-catalog.service';
import { readProductName } from '../../vulnerabilities/cve-product-name';
import { catalogSuggester } from '../inventory-names.service';
import type { InventorySoftware, SoftwareTarget } from '../inventory.types';
import { boundedText } from '../inventory.types';
import { nameWithoutVariant, shownPublisher, softwareIdentity, softwareVersion } from '../software-name';
import { factsOf, NameIndex, recognize, type Named, type RecognitionNames } from '../software-recognition';
import { PACKAGE_RULES, ruleFor, SOFTWARE_RULES } from '../software-rules';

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

function names(over: Partial<Record<'technologies' | 'catalog' | 'cve' | 'applications', Named[]>> = {}): RecognitionNames {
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
    ofCatalog: (wanted) => {
      const target = entries.find((entry) => entry.target.kind === 'catalog' && entry.target.key === wanted)?.target;
      return target?.kind === 'catalog' ? { target, sure: true, names: [{ vendor: target.editor, product: target.name }] } : null;
    },
    ofCve: (vendor, product) => published.find(({ target }) => target.kind === 'cve_name' && target.vendor === vendor && target.product === product)?.target ?? null,
  };
}
const read = (seen: InventorySoftware, given = names()) => recognize(identity(seen), given);
const summary = ({ state, reason, candidates }: ReturnType<typeof read>) => [state, reason, candidates.length];

// One sure answer: the name and the publisher. The most published spelling of one product is taken.
assert.deepEqual(summary(read({ publisher: 'Google LLC', name: 'Google Chrome', version: '159.0' })), ['ready', 'cve_name', 1]);
assert.deepEqual(read({ publisher: 'Microsoft Corporation', name: 'Microsoft Edge', version: '159.0' }).target, { kind: 'cve_name', vendor: 'microsoft', product: 'Microsoft Edge', name: 'Microsoft Edge', editor: 'microsoft' });
assert.deepEqual(read({ publisher: 'Ubuntu', name: 'apache2', version: '2.4.58-1ubuntu8.21' }).target, { kind: 'catalog', key: 'apache-http-server', name: 'Apache HTTP Server', editor: 'Apache' });

// In doubt, a question: no publisher, another one, two products, a name that only starts alike, nothing known.
assert.deepEqual(summary(read({ name: 'semaphore', version: '2.18.20' })), ['to_decide', 'publisher_missing', 1]);
assert.deepEqual(summary(read({ publisher: 'KeePassXC Team', name: 'KeePassXC', version: '2.7.12' })), ['to_decide', 'publisher_differs', 1]);
assert.deepEqual(summary(read({ publisher: 'Nmap Project', name: 'Npcap OEM', version: '1.60' })), ['to_decide', 'unknown', 0]);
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

// A catalog product that is also an application of the workspace: a person says which.
const both = read({ publisher: 'Paessler GmbH', name: 'PRTG Network Monitor' }, names({ applications: [application('a1', 'PRTG Network Monitor')] }));
assert.deepEqual(summary(both), ['to_decide', 'also_application', 2]);
assert.equal(both.target, null);
assert.deepEqual(both.candidates.map((target) => target.kind), ['catalog', 'application']);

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
assert.deepEqual(summary(read({ name: 'Ubuntu 24.04.4 LTS', version: '24.04.4 LTS (Noble Numbat)' })), ['set_aside', 'operating_system', 0]);
// The publisher `Ubuntu` on a package Ubuntu did not build: a question, because the rule knows the package.
assert.deepEqual(summary(read({ publisher: 'Ubuntu', name: 'glpi-agent', version: '1:1.22-1' })), ['to_decide', 'agent', 1]);

console.log('software recognition: ok');
