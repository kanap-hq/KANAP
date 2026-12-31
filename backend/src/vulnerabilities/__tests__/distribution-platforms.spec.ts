import * as assert from 'node:assert/strict';
import { TechnologyCatalogService } from '../../technologies/catalog/technology-catalog.service';
import { distributionsOf, inPackages, isLinuxDistribution, notOnWindows, onDistributions, readDistributions, runsOn, serverSystem } from '../distribution-platforms';
import { judgeNumbers } from '../vulnerability-numbers';
import { readingsOf } from '../vulnerability-match.service';

// A vulnerability of the packaging of a distribution, that the NVD tells of the software itself.

const on = (product: string, ...versions: string[]) => versions.map((version_exact) => ({ product, version_exact }));
const redis = [...on('o:debian:debian_linux', '10.0', '9.0', '11.0'), ...on('o:canonical:ubuntu_linux', '21.10', '20.04')];
const said = (product: string, platforms: Array<{ product: string; version_exact: string | null }>) => distributionsOf([product], platforms);

assert.deepEqual(said('a:redis:redis', redis), ['Debian 9, 10, 11', 'Ubuntu 20.04, 21.10']);
assert.deepEqual(said('a:apache:tomcat', [...on('o:redhat:enterprise_linux_server_aus', '7.2'), ...on('o:redhat:enterprise_linux_desktop', '7.0', '7.2'), ...on('o:oracle:linux', '7')]), ['Oracle Linux 7', 'Red Hat Enterprise Linux 7, 7.2'], 'one line for the variants of a distribution');
assert.deepEqual(said('a:libtiff:libtiff', [{ product: 'o:redhat:enterprise_linux', version_exact: '-' }, { product: 'o:gentoo:linux', version_exact: null }]), ['Gentoo', 'Red Hat Enterprise Linux']);
// A system that is no distribution, or the one its own publisher sells it for: the software itself is concerned.
for (const product of ['o:microsoft:windows', 'o:linux:linux_kernel', 'o:apple:macos', 'o:ibm:aix']) assert.equal(said('a:redis:redis', [...redis, ...on(product, '-')]), null, product);
assert.equal(said('a:redhat:satellite', on('o:redhat:enterprise_linux', '8.0')), null);
assert.equal(said('a:redis:redis', []), null);

const reading = { source: 'nvd' as const, verdict: 'affected' as const, bounded: false, fixedVersion: null };
const debian = { names: ['Debian 9'], packaging: true };
assert.equal(onDistributions(reading, debian)!.verdict, 'unknown');
assert.deepEqual([onDistributions({ ...reading, bounded: true }, debian)!.verdict, onDistributions(reading, undefined)!.verdict, onDistributions(null, debian)], ['affected', 'affected', null], 'a bound decides');

// CVE-2022-0543 on Ubuntu 22.04: a later release than those named. An earlier one, or a system that is not known, may be concerned.
const named = ['Debian 9, 10, 11', 'Ubuntu 20.04, 21.10'];
const ubuntu = (version: string | null) => serverSystem(['o:canonical:ubuntu_linux'], version);
const redhat = serverSystem(['o:redhat:enterprise_linux'], '9.3');
for (const system of [ubuntu('22.04 LTS'), serverSystem(['o:debian:debian_linux'], '12 (Bookworm)'), redhat, serverSystem(['o:microsoft:windows_server_2022'], '2022')]) assert.equal(runsOn(system!, named), false, JSON.stringify(system));
for (const system of [ubuntu('20.04.6'), ubuntu('21.04'), ubuntu('18.04'), ubuntu(null), serverSystem(['o:debian:debian_linux'], '11')]) assert.equal(runsOn(system!, named), true, JSON.stringify(system));
assert.equal(runsOn(ubuntu('22.04')!, ['Debian 9, 10, 11']), true, 'Ubuntu takes the packages of Debian');
assert.equal(runsOn(redhat!, ['Red Hat Enterprise Linux']), true, 'no version named: every one');
// CVE-2022-0543, CVE-2008-3844, CVE-2016-5425, then CVE-2023-6228: Red Hat files a flaw of libtiff itself under its own products.
assert.deepEqual([
  'due to a packaging issue, is prone to a (Debian-specific) Lua sandbox escape', 'Certain Red Hat Enterprise Linux (RHEL) 4 and 5 packages for OpenSSH, as signed in August 2008',
  'The Tomcat package on Red Hat Enterprise Linux (RHEL) 7, Fedora, and possibly other Linux distributions uses weak permissions', 'An issue was found in the tiffcp utility distributed by the libtiff package', null,
].map(inPackages), [true, true, false, false, false]);
assert.equal(serverSystem(['o:linux:linux_kernel'], null), null);

// Every system of the catalog: a Linux distribution is known as one, by the identifiers the entry gives, and stays out of the alerts whatever its number.
const NO_LINUX = ['freebsd', 'openbsd', 'ibm-aix', 'ibm-i', 'oracle-solaris', 'windows-server'];
const systems = new TechnologyCatalogService({} as any, {} as any).all().filter((entry) => entry.family === 'operating_system');
assert.ok(systems.length > 15 && NO_LINUX.every((key) => systems.some((entry) => entry.key === key)), 'the catalog is read');
for (const { key, cpe_products } of systems) {
  const linux = !NO_LINUX.includes(key);
  assert.equal(cpe_products.some(isLinuxDistribution), linux, key);
  if (!linux) continue;
  assert.ok(serverSystem(cpe_products, '9'), key);
  const concerned = () => ({ basis: 'version_in_range', fixedVersion: null, sources: ['nvd'], decidedBy: 'nvd' }) as any;
  assert.deepEqual(judgeNumbers({ label: '9', cpe_version: null, numbers: ['9.2.1'] } as any, cpe_products, concerned, 'when_known').alerting, [], `${key}: out of the alerts`);
  assert.deepEqual(judgeNumbers({ label: '9', cpe_version: null, numbers: ['9.2.1'] } as any, cpe_products, concerned, 'always').alerting, ['9.2.1'], `${key}: the setting of the workspace`);
}
assert.deepEqual([serverSystem(['o:resf:rocky_linux'], '9'), serverSystem(['o:centos:stream'], '9'), serverSystem(['o:vmware:photon_os'], '5')].map((system) => system?.distribution), ['Rocky Linux', 'CentOS Stream', 'Photon OS']);
assert.deepEqual([runsOn(serverSystem(['o:resf:rocky_linux'], '9')!, ['Red Hat Enterprise Linux 9']), runsOn(serverSystem(['o:resf:rocky_linux'], '9')!, ['Debian 11'])], [true, false], 'the family of Red Hat');
const verdictOn = (...systems: Array<ReturnType<typeof ubuntu>>) => onDistributions(reading, { names: named, packaging: true }, systems)!.verdict;
assert.deepEqual([verdictOn(ubuntu('22.04')), verdictOn(ubuntu('22.04'), ubuntu('20.04')), verdictOn(ubuntu('22.04'), null), verdictOn()], ['not_affected', 'unknown', 'unknown', 'unknown']);
assert.equal(onDistributions(reading, { names: named, packaging: false }, [ubuntu('22.04')])!.verdict, 'unknown', 'a flaw of the software itself');

void (async () => {
  const asked: unknown[][] = [];
  const mg = { query: async (_sql: string, params: unknown[]) => { asked.push(params); return [{ cve_id: 'CVE-1', platforms: redis, summary: 'Debian-specific' }]; } } as any;
  const of = (cve_id: string, more: object = {}) => ({ cve_id, version_exact: null, version_start: null, start_including: null, version_end: null, end_including: null, ...more });
  assert.deepEqual(Array.from(await readDistributions(mg, ['a:redis:redis'], [of('CVE-1'), of('CVE-2'), of('CVE-2', { version_end: '7.2' }), of('CVE-3', { version_exact: '7.0' })])), [['CVE-1', { names: ['Debian 9, 10, 11', 'Ubuntu 20.04, 21.10'], packaging: true }]]);
  assert.deepEqual(asked, [[['CVE-1', 'CVE-2', 'CVE-3'], ['a:redis:redis']]]);
  // A flaw of Windows alone (CVE-2022-3734): the NVD names no other system, and the description says it. Bounds change nothing to it.
  const windows = [{ product: 'o:microsoft:windows', version_exact: '-' }];
  const read = async (summary: string | null, platforms = windows, product = 'a:redis:redis', more: object = {}) => (
    await readDistributions({ query: async () => [{ cve_id: 'CVE-1', platforms, summary }] } as any, [product], [of('CVE-1', more)])).get('CVE-1');
  const alone = { names: ['Windows'], packaging: false, windows: true as const };
  assert.deepEqual(await read('unknown code in the library C:/Program Files/Redis/dbghelp.dll'), alone);
  assert.deepEqual(await read('Apache HTTP Server 2.4.53 and earlier on Windows', windows, 'a:apache:http_server', { version_end: '2.4.53' }), alone);
  assert.equal(await read('An improper input validation'), undefined, 'the NVD alone says it');
  assert.equal(await read('on Windows and Mac OS X'), undefined, 'the description names another system');
  assert.equal(await read('on Windows', [...windows, { product: 'o:linux:linux_kernel', version_exact: '-' }]), undefined, 'the NVD names another system');
  assert.equal(await read('on Windows', windows, 'a:microsoft:sql_server'), undefined, 'the platform of its own publisher');
  // CVE-2021-21683: a Jenkins controller on Linux is concerned by its agents on Windows.
  assert.equal(await read('paths to files as absolute on Windows, with Overall/Read permission (Windows controller) or Job/Workspace permission (Windows agents)'), undefined, 'another machine');
  assert.equal(await read('sessions opened by clients on Windows'), undefined, 'another machine');
  assert.deepEqual([[ubuntu('22.04')], [ubuntu('22.04'), serverSystem(['o:microsoft:windows_server_2022'], null)], [ubuntu('22.04'), null], []].map((systems) => notOnWindows(alone, systems)), [true, false, false, false]);
  assert.equal(notOnWindows({ names: ['Debian 9'], packaging: true }, [ubuntu('22.04')]), false);
  // Neither the bounds of the NVD nor those of the publisher keep the row on Ubuntu; both do on Windows.
  const evidence = { criteria: [{ product: 'a:apache:http_server', criteria: '', version_exact: null, version_start: null, start_including: null, version_end: '2.4.62', end_including: false }], blocks: [], distributions: alone } as any;
  const verdicts = (system: ReturnType<typeof serverSystem>) => readingsOf({ id: 't', products: ['a:apache:http_server'], names: [] } as any, evidence, { label: '2.4', cpe_version: '2.4.52', systems: [system] }).map(({ source, verdict }) => [source, verdict]);
  assert.deepEqual([verdicts(ubuntu('22.04')), verdicts(serverSystem(['o:microsoft:windows_server_2022'], null))], [[['nvd', 'not_affected']], [['nvd', 'affected']]]);
  // A system runs on no distribution: nothing is read.
  await readDistributions(mg, ['o:linux:linux_kernel'], [of('CVE-1')]);
  assert.equal(asked.length, 1);
  console.log('distribution platforms: ok');
})();
