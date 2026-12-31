import * as assert from 'node:assert/strict';
import { buildMatcherIndex, type ExistingAsset } from '../../netbox/netbox-matcher';
import { branchOf, filledNumber, filledNumbers, isPending, lessPrecise, operatingSystemOf, planGroup, renamedVersions, type PlanGroup, type PlanInstallation, type PlanLink, type PlanVersion, saysMore, withoutNumber } from '../inventory-plan';
import { isWorkstation, recognizeServer, usableSerial, type KnownAsset, type ObservedHost } from '../server-recognition';

// What an application would write, and which record a machine is (lot V6a of 26.12.5). Pure: no database.

const version = (label: string, id: string | null = label): PlanVersion => ({ id, label, cpe_version: null, build_prefixes: null });
const seen = (id: string, number: string, more: Partial<PlanInstallation> = {}): PlanInstallation => ({ id, host_id: 'h', software_name: 'x', package_format: null, version: number, link_id: null, applied_version: null, ...more });
const link = (id: string, label: string | null, installed: string | null, source = 'agent', ref: string | null = 'file'): PlanLink => ({ id, technology_version_id: label, label, cpe_version: null, build_prefixes: null, installed_version: installed, source, source_ref: ref });
const plan = (installations: PlanInstallation[], links: PlanLink[] = [], versions = [version('2.4'), version('2.2')], more: Partial<PlanGroup> = {}) => planGroup({ source: 'file', versions, installations, links, ...more });

// ---- The branch of a number ------------------------------------------------------------------------
assert.deepEqual(branchOf([version('2.4'), version('2')], '2.4.58-1ubuntu8.21', 'apache2'), { label: '2.4', id: '2.4' }, 'the most precise, inside the package version');
assert.deepEqual(branchOf([version('10.11')], '1:10.11.13-0ubuntu0.24.04.1', 'mariadb-server'), { label: '10.11', id: '10.11' });
assert.deepEqual(branchOf([version('10.0'), version('9.5')], '11.0.7', 'GLPI'), { label: '11.0', id: null }, 'a branch nobody has takes the shape of the others');
assert.deepEqual(branchOf([version('139'), version('138')], '140.0.3485.54', 'Browser'), { label: '140', id: null });
assert.deepEqual(branchOf([], '26.218.1108', 'Tool'), { label: '26.218', id: null });
const java8 = '1.8.0.502.b08-1.el9';
assert.deepEqual([[version('21'), version('8')], [version('21'), version('17')], [version('8'), version('1.8')], []].map((versions) => branchOf(versions, java8, 'java-1.8.0-openjdk')),
  [{ label: '8', id: '8' }, { label: '8', id: null }, { label: '1.8', id: '1.8' }, { label: '1.8', id: null }], 'the number of Java 8, among the releases of Java');
assert.deepEqual(branchOf([version('2019'), version('2022')], '15.0.2000.5', 'Microsoft SQL Server 2019'), { label: '2019', id: '2019' }, 'the release of the name, when no number begins with it');
assert.deepEqual(branchOf([version('11'), version('9')], '10.1.4', 'Reader 11'), { label: '10', id: null }, 'a number of another version than the name says counts more than the name');
assert.equal(branchOf([version('1.0')], null, 'Tool'), null);
assert.deepEqual([branchOf([], '23.01', '7-Zip'), branchOf([version('23.1')], '23.01', '7-Zip'), branchOf([version('23.1'), version('23.01')], '23.01.2', '7-Zip'), branchOf([version('24.08')], '23.01', '7-Zip')], [
  { label: '23.01', id: null }, { label: '23.1', id: '23.1' }, { label: '23.01', id: '23.01' }, { label: '23.01', id: null },
], 'a version is written as it is read, and is one the technology already has');
// A version a person renamed is still the one its links were written for, for a new number and for another server.
const renamed: PlanVersion[] = [{ ...version('Apache 2.4 (main)'), id: 'v' }];
const onIt = [seen('i', '2.4.60', { link_id: 'l', applied_version: '2.4.58' })];
renamedVersions({ versions: renamed, installations: onIt, links: [{ ...link('l', 'Apache 2.4 (main)', '2.4.58'), technology_version_id: 'v' }] });
assert.deepEqual([branchOf(renamed, '2.4.60', 'Apache'), branchOf(renamed, '2.6.1', 'Apache')], [{ label: 'Apache 2.4 (main)', id: 'v' }, { label: '2.6', id: null }]);
assert.deepEqual(branchOf([version('RC')], 'rc', 'Tool'), { label: 'RC', id: 'RC' }, 'as the technology compares its labels');

// ---- What an application writes ----------------------------------------------------------------------
assert.deepEqual(plan([seen('i', '2.4.58')]).writes, [{ link_id: null, label: '2.4', version_id: '2.4', installed_version: '2.4.58', installations: ['i'] }]);
assert.equal(plan([seen('i', '2.4.58', { package_format: 'deb' })]).writes[0].installed_version, '2.4.58 (deb)', 'a package says it is one');
assert.equal(plan([seen('a', '2.4.58'), seen('b', '2.2.1')]).writes.length, 2, 'two versions of a software on a server are two links');
assert.deepEqual(plan([seen('a', '2.4.58'), seen('b', '2.4.52')]).writes.map((write) => [write.installed_version, write.installations]), [['2.4.52', ['a', 'b']]], 'two numbers of a branch are one link, at the older');
assert.equal(plan([seen('a', '15SU6'), seen('b', '15SU4')], [], [version('15')]).writes[0].installed_version, '15SU4', 'in the vendor\'s own numbering too');
assert.equal(plan([seen('a', '2:2.4+93ubuntu2'), seen('b', '2.4.58-1ubuntu8.21')]).writes[0].installed_version, '2.4.58-1ubuntu8.21', 'a number that says more is kept');
assert.deepEqual(plan([seen('i', '')]).writes.map(({ label, installed_version }) => [label, installed_version]), [[null, null]]);
const settled = seen('i', '2.4.58', { link_id: 'l', applied_version: '2.4.58' });
assert.deepEqual(plan([settled], [link('l', '2.4', '2.4.58')]), { writes: [], held: [], fills: [], removed: [], unchanged: 1 }, 'nothing to write twice');
assert.deepEqual(plan([{ ...settled, version: '2.4.60' }], [link('l', '2.4', '2.4.58')]).writes.map(({ link_id, installed_version }) => [link_id, installed_version]), [['l', '2.4.60']], 'the link follows the version');
assert.deepEqual(plan([{ ...settled, version: '2.2.9' }], [link('l', '2.4', '2.4.58')]).writes.map(({ link_id, label }) => [link_id, label]), [['l', '2.2']], 'and the branch');
const removed = { removed: true };
assert.deepEqual(plan([{ ...settled, link_id: null }, seen('new', '2.2.1')], [], undefined, removed), { writes: [], held: [], fills: [], removed: ['i', 'new'], unchanged: 0 }, 'a link a person deleted is not written again, for another version neither');
assert.deepEqual(plan([{ ...settled, version: '2.4.60' }, seen('gone', '2.2.1', { applied_version: '2.2.1' })], [link('l', '2.4', '2.4.58')], undefined, removed).writes.map(({ link_id, installations }) => [link_id, installations]), [['l', ['i']]], 'the link that stays follows its version');

// A connection takes over what a file wrote, a file never what a connection wrote.
const taken = (links: PlanLink[], more: Partial<PlanGroup> = {}) => plan([seen('i', '2.4.60')], links, undefined, { source: 'glpi', ...more }).writes.map(({ link_id, label }) => [link_id, label]);
assert.deepEqual(taken([link('l', '2.4', '2.4.60')]), [['l', '2.4']]);
assert.deepEqual(taken([link('l', '2.2', '2.2.1')]), [['l', '2.4']], 'whatever version the file said');
assert.deepEqual(taken([link('l', '2.2', '2.2.1')], removed), [], 'but not to put back what a person deleted');
assert.deepEqual(taken([link('l', '2.4', '2.4.58'), link('m', '2.2', null, 'manual', null)]), [], 'nor beside a link a person wrote');
assert.deepEqual(plan([seen('i', '2.4.60')], [link('l', '2.4', '2.4.60', 'agent', 'glpi')], undefined, { source: 'glpi' }).writes.map(({ link_id }) => link_id), ['l'], 'the row takes its link');

// A link of a person, or of another source, speaks for the software: nothing is written.
for (const [source, ref] of [['manual', null], ['import', 'servers.csv'], ['agent', 'glpi']] as const) {
  const same = plan([seen('i', '2.4.58-1ubuntu8.21')], [link('l', '2.4', '2.4.58', source, ref)]);
  assert.deepEqual([same.writes, same.held], [[], [{ installation_id: 'i', link_id: 'l', differs: false }]], source);
  assert.equal(plan([seen('i', '2.4.58')], [link('l', '2.2', '2.2.1', source, ref)]).held[0].differs, true);
  // The branch alone agrees; the number a person's link does not have is said, and an inventory of another source's is not.
  assert.deepEqual((({ held, fills }) => [held, fills])(plan([seen('i', '2.4.58')], [link('l', '2.4', null, source, ref)])), [[{ installation_id: 'i', link_id: 'l', differs: false }], source === 'agent' ? [] : [{ link_id: 'l', version_id: '2.4', from: null, number: '2.4.58', installations: ['i'] }]]);
  assert.deepEqual(plan([seen('i', '2.4')], [link('l', '2.4', null, source, ref)]).held, [{ installation_id: 'i', link_id: 'l', differs: false }], 'nothing more to say');
}
const typed = (label: string, number: string) => plan([seen('i', number)], [link('l', label, null, 'manual', null)], [version(label)]).held[0].differs;
assert.deepEqual([typed('16', '17.2.1'), typed('16', '16.4'), typed('2019', '15.0.2000.5')], [true, false, false], 'a version named by a year is not said to differ from a build');

assert.deepEqual([[null, null, '1'], ['l', '1', '1'], ['l', '1', '2'], [null, '1', '1'], ['l', null, '1']].map(([link_id, applied_version, number]) => isPending({ link_id, applied_version, version: number! })), [true, false, true, false, false]);

// ---- A text that is no version -----------------------------------------------------------------------
const words = [version('XP'), version('Vista'), version('10.1')];
for (const text of ['latest', 'installed', 'unknown', 'n/a', 'Enterprise', '']) {
  assert.equal(branchOf([version('2.4')], text || null, 'Tool'), null, text);
  const on = (installed: PlanLink, more: Partial<PlanInstallation> = {}) => plan([{ ...settled, version: text, ...more }], [installed]).writes.map((write) => [write.link_id, write.label, write.version_id, write.installed_version]);
  assert.deepEqual(plan([seen('i', text)]).writes.map((write) => [write.link_id, write.label, write.installed_version]), [[null, null, null]], 'a new link: the technology, version unknown');
  assert.deepEqual(on(link('l', '2.4', '2.4.58')), [['l', '2.4', '2.4', '2.4.58']], 'the version and the number of the record stay');
  assert.deepEqual(on(link('l', '2.4', '2.4.58'), { link_id: null, applied_version: null }), [['l', '2.4', '2.4', '2.4.58']], 'on a link this row did not write either');
  assert.deepEqual(plan([{ ...settled, version: text, applied_version: text }], [link('l', '2.4', '2.4.58')]), { writes: [], held: [], fills: [], removed: [], unchanged: 1 }, 'and nothing is left to write');
  assert.deepEqual(plan([seen('i', text)], [link('l', '2.4', '2.4.58', 'manual', null)]).held, [{ installation_id: 'i', link_id: 'l', differs: false }], 'no difference with what a person wrote');
  // The release its name gives is a version; the number of the record stays with it.
  const named = plan([{ ...settled, version: text, software_name: 'Server 2019' }], [link('l', '2019', '15.0.4123')], [version('2019')]).writes[0];
  assert.deepEqual([named.label, named.installed_version], ['2019', '15.0.4123']);
  // Beside another installation of the product, it follows it.
  assert.deepEqual(plan([seen('a', text), seen('b', '2.4.60')]).writes.map((write) => [write.label, write.installed_version, write.installations]), [['2.4', '2.4.60', ['b', 'a']]]);
  assert.deepEqual(plan([{ ...settled, id: 'a', version: text }, { ...settled, id: 'b', version: '2.2.1' }], [link('l', '2.4', '2.4.58')]).writes.map((write) => [write.link_id, write.label, write.installations]), [['l', '2.2', ['b', 'a']]]);
  assert.deepEqual(plan([{ ...settled, id: 'a', version: text }, seen('b', '2.2.1')], [link('l', '2.4', '2.4.58')]).writes.map((write) => [write.link_id, write.label, write.installed_version]), [[null, '2.2', '2.2.1'], ['l', '2.4', '2.4.58']]);
}
assert.deepEqual([branchOf(words, 'xp', 'Windows'), branchOf(words, 'Vista', 'Windows'), branchOf(words, 'latest', 'Windows')], [{ label: 'XP', id: 'XP' }, { label: 'Vista', id: 'Vista' }, null], 'a version of the technology without a digit is one');
assert.deepEqual(plan([seen('i', 'Vista')], [], words).writes.map((write) => [write.label, write.installed_version]), [['Vista', null]]);
assert.deepEqual(plan([seen('i', 'Vista')], [link('l', 'XP', null, 'manual', null)], words).held[0].differs, true);

// Whatever the technology names its versions, a word never takes the place of a number, nor empties one.
const stored = [version('13.2'), version('latest')];
const numberedLink = link('l', '13.2', '13.2.1');
const written = (item: PlanInstallation, links: PlanLink[] = [numberedLink], more: Partial<PlanGroup> = {}) => plan([item], links, stored, more).writes.map((write) => [write.link_id, write.label, write.installed_version]);
for (const more of [{ link_id: 'l', applied_version: '13.2.1' }, {}]) assert.deepEqual(written(seen('i', 'latest', more)), [['l', '13.2', '13.2.1']]);
assert.deepEqual(written(seen('i', 'latest', { link_id: 'l', applied_version: '13.2.1' }), [link('l', '13.2', null)]), [['l', '13.2', null]], 'a version without its exact number is one too');
assert.deepEqual(written(seen('i', 'latest'), undefined, { source: 'glpi' }), [['l', '13.2', '13.2.1']], 'nor the one a file wrote, for a connection');
assert.deepEqual(plan([seen('i', 'latest')], [link('l', '13.2', '13.2.1', 'manual', null)], stored).held, [{ installation_id: 'i', link_id: 'l', differs: false }]);
// A part less is the same number (`13.2` beside `13.2.9`); a part more, or another one, is a question.
assert.deepEqual(['13.2', '13', '13.2.1', '13.2.1.4', '13.2.10', '13.1'].map((text) => plan([seen('i', text)], [link('l', '13.2', '13.2.1', 'manual', null)], stored).held[0].differs), [false, false, false, true, true, true]);
assert.deepEqual(plan([seen('i', 'latest', { link_id: 'l', applied_version: 'latest' })], [numberedLink], stored).unchanged, 1);
assert.deepEqual([written(seen('i', 'latest'), []), written(seen('i', '13.2.4', { link_id: 'l', applied_version: 'latest' }), [link('l', 'latest', null)])], [[[null, 'latest', null]], [['l', '13.2', '13.2.4']]], 'a new link takes the name, and a number takes its place');
// The release its name gives is no reason to empty a number either.
assert.deepEqual(plan([seen('i', 'latest', { link_id: 'l', applied_version: '10.1.4', software_name: 'Reader 11' })], [link('l', '10.1', '10.1.4')], [version('10.1'), version('11')]).writes.map((write) => [write.link_id, write.label, write.installed_version]), [['l', '10.1', '10.1.4']]);

// ---- The exact number of a link somebody else wrote ----------------------------------------------------
/** Its number: what is written, `differs`, or the several numbers read. */
const ESXI: Partial<PlanGroup> = {};
const number = (stored: string | null, filled: string | null, mark: string | null, numbers: string[], more: Partial<PlanGroup> = {}, author = 'manual') => {
  const versions = more === ESXI ? ['8.0', '7.0'] : ['13.2', '12.4'];
  const { writes, held, fills } = plan(numbers.map((text, index) => seen(`i${index}`, text)), [{ ...link('l', versions[0], stored, author, mark), filled }], versions.map((label) => version(label)), more);
  assert.deepEqual(writes, []);
  return fills[0]?.number ?? held.find((item) => item.numbers)?.numbers ?? (held.some(({ differs }) => differs) ? 'differs' : null);
};
const glpi = { source: 'glpi' };
assert.deepEqual([number(null, null, null, ['13.2.9']), number(null, null, null, ['13.2']), number(null, null, null, ['latest']), number(null, null, null, ['12.4.1'])], ['13.2.9', null, null, 'differs']);
assert.deepEqual(['import', 'ai', 'netbox', 'agent'].map((author) => number(null, null, author === 'agent' ? 'glpi' : 'servers.csv', ['13.2.9'], {}, author)), ['13.2.9', '13.2.9', '13.2.9', null], 'another inventory keeps its own link');
assert.equal(number(null, null, null, ['13.2.9'], { decided: true }), null, 'a person applies the first one');
// A last part at zero is a part.
assert.deepEqual([number(null, null, null, ['13.2.0']), number('13.2.0', '13.2.0', 'file', ['13.2.0']), number('13.2.0', '13.2.0', 'file', ['13.2.1'])], ['13.2.0', null, '13.2.1']);
for (const [read, label, more] of [
  ['13.2.0', '13.2', true], ['1.0.0', '1.0', true], ['1.0', '1', true], ['22.04.0', '22.04 LTS', true], ['8.0.0', '8.0', true], ['10.0.20348', '2022', true], ['9.6p1', '9.6', true], ['1:13.2.0-1ubuntu1', '13.2', true],
  ['13.2', '13.2', false], ['22.04', '22.04 LTS', false], ['23.01', '23.1', false], ['13.2', '13.2.0', false], ['13.2-1ubuntu1', '13.2', false], ['13.2 (deb)', '13.2', false],
] as const) assert.equal(saysMore(read, label), more, `${read} on ${label}`);
// Filled, it follows its inventory, and a connection when a file filled it.
assert.deepEqual([number('13.2.9', '13.2.9', 'file', ['13.2.10']), number('13.2.9', '13.2.9', 'file', ['13.2.9']), number('13.2.9', '13.2.9', 'file', ['12.4.1']), number('13.2.9', '13.2.9', 'file', ['13.2'])], ['13.2.10', null, 'differs', null]);
assert.deepEqual([number('13.2.9', '13.2.9', 'glpi', ['13.2.10'], { ...glpi, decided: true }), number('13.2.9', '13.2.9', 'file', ['13.2.10'], glpi), number('13.2.9', '13.2.9', 'file', ['13.2.10'], { ...glpi, decided: true }), number('13.2.9', '13.2.9', 'glpi', ['13.2.10'])], ['13.2.10', '13.2.10', null, 'differs']);
// Less of the same number, read by the inventory that follows it or by another, never takes a part away.
assert.deepEqual([number('13.2.9', '13.2.9', 'file', ['13.2']), number('13.2.9.1', '13.2.9.1', 'file', ['13.2.9']), number('13.2.9.1', '13.2.9.1', 'file', ['13.2.9'], glpi), number('13.2.9', '13.2.9', 'glpi', ['13.2.9.1'], glpi)], [null, null, null, '13.2.9.1']);
// A person wrote on it since: another number is a difference, the same one is nothing to say.
assert.deepEqual([number('13.2.8', '13.2.9', null, ['13.2.9']), number('13.2.8', null, null, ['13.2.9']), number(null, '13.2.9', null, ['13.2.9']), number(null, '13.2.9', null, ['13.2.10'])], ['differs', 'differs', null, 'differs']);
assert.equal(number('13.2.8', null, 'glpi', ['13.2.9'], glpi, 'import'), 'differs', 'a file named as an inventory filled nothing');
// Several numbers for one link: none, whichever inventory reads the other. Two versions are two links.
assert.deepEqual([number(null, null, null, ['13.2.10', '13.2.9']), number(null, null, null, ['13.2.9'], { beside: [seen('o', '13.2.10')] }), number('13.2.9', '13.2.9', 'file', ['13.2.10', '13.2.11'])], [['13.2.9', '13.2.10'], ['13.2.9', '13.2.10'], ['13.2.10', '13.2.11']]);
assert.deepEqual([number(null, null, null, ['13.2.9', '13.2.9', '13.2']), number(null, null, null, ['13.2.9'], { beside: [seen('o', '12.4.1')] })], ['13.2.9', '13.2.9']);
assert.deepEqual([Array.from(filledNumbers(['hostname', filledNumber('a', '1:2.4 (deb)'), filledNumber('a', '3')])), withoutNumber(['hostname', filledNumber('a', '1'), filledNumber('b', '2')], 'a')], [[['a', '3']], ['hostname', 'number:b:2']]);

// ---- Operating systems -------------------------------------------------------------------------------
const os = (name: string, number: string | null = null, build: string | null = null) => { const found = operatingSystemOf({ name, version: number, build }); return found && [found.label, found.installed_version]; };
assert.deepEqual(os('Microsoft Windows 11 Professionnel', '25H2', '26200.9711'), ['Windows 11', '10.0.26200.9711']);
assert.deepEqual(os('Microsoft Windows Server 2022 Standard', '21H2', '10.0.20348.2402'), ['Windows Server 2022', '10.0.20348.2402']);
assert.deepEqual(os('Microsoft® Windows Server® 2012 R2 Datacenter', '6.3.9600'), ['Windows Server 2012 R2', null]);
// The branch alone in one field never hides the level in the other, whichever way round, on a server or a workstation.
for (const [number, build, kept] of [
  ['10.0.20348.2402', '20348', '10.0.20348.2402'], ['20348', '10.0.20348.2402', '10.0.20348.2402'], ['10.0.20348.2402', null, '10.0.20348.2402'], ['21H2', '20348.2402', '10.0.20348.2402'],
  ['10.0.20348.2402', '20348.2402', '10.0.20348.2402'], ['21H2', '20348', '10.0.20348'], ['10.0.20348', null, '10.0.20348'], ['21H2 (OS Build 20348.2402)', '20348', '10.0.20348.2402'],
] as const) assert.deepEqual([os('Microsoft Windows Server 2022 Standard', number, build)![1], os('Microsoft Windows 11 Pro', number, build)![1]], [kept, kept], `${number} and ${build}`);
assert.equal(os('Microsoft Windows Server 2012 R2 Standard', '6.3.9600', '9600.21620')![1], '6.3.9600.21620');
// .NET and Ansible write a level of zero for a Windows whose level they do not read.
assert.deepEqual([os('Windows Server 2022 Standard', '10.0.20348.0', '20348.2402')![1], os('Windows Server 2022 Standard', '10.0.20348.0')![1]], ['10.0.20348.2402', '10.0.20348']);
// Two levels, or two branches: none is taken, both are said.
for (const [number, build, both] of [['10.0.20348.2402', '20348.2500', ['10.0.20348.2500', '10.0.20348.2402']], ['10.0.17763.5000', '20348', ['10.0.20348', '10.0.17763.5000']]] as const) {
  assert.deepEqual(operatingSystemOf({ name: 'Windows Server 2022 Standard', version: number, build }), { label: 'Windows Server 2022', installed_version: null, numbers: both });
}
assert.deepEqual(os('Ubuntu 24.04.4 LTS', '24.04.4 LTS (Noble Numbat)'), ['Ubuntu 24.04', '24.04.4']);
assert.deepEqual(os('Debian GNU/Linux 12 (bookworm)', '12.5'), ['Debian 12', '12.5']);
assert.deepEqual(os('Red Hat Enterprise Linux', '9.4 (Plow)'), ['Red Hat Enterprise Linux 9', '9.4']);
assert.deepEqual([os('Alpine Linux v3.20', '3.20.3'), os('Alpine Linux edge', '3.21.0_alpha20240807')], [['Alpine Linux 3.20', '3.20.3'], ['Alpine Linux edge', null]], 'what is being prepared is no version yet');
assert.equal(os(''), null);
// The service pack, the update and the half year are where each publisher writes them.
for (const [name, number] of [['SUSE Linux Enterprise Server 15 SP5', '15.5'], ['SUSE Linux Enterprise Server', '15-SP5'], ['SLES', '15.5'], ['SUSE Linux Enterprise Server 15 SP5', '15'], ['SUSE Linux Enterprise Server 15 SP5', null]] as const) {
  assert.deepEqual(os(name, number), ['SUSE Linux Enterprise Server 15 SP5', null], `${name} ${number}`);
}
assert.deepEqual([os('SUSE Linux Enterprise Server 16.0', '16.0'), os('SLES', '12')], [['SUSE Linux Enterprise Server 16', null], ['SUSE Linux Enterprise Server 12', null]]);
assert.deepEqual([os('VMware ESXi', '8.0.3 build-24022510'), os('VMware ESXi 7.0.3', '7.0.3'), os('ESXi 6.7'), os('VMware ESXi')], [['VMware ESXi 8.0', '8.0.3-24022510'], ['VMware ESXi 7.0', '7.0.3'], ['VMware ESXi 6.7', null], ['VMware ESXi', null]]);
// The build of an ESXi stays: 8.0.3 alone does not tell which patch it has. Before 7.0 no fix is read by its build.
for (const [name, version, build] of [['VMware ESXi', '8.0.3', '24022510'], ['VMware ESXi', '8.0.3', 'Releasebuild-24022510'], ['VMware ESXi 8.0.3 build-24022510', null, null], ['VMware ESXi', '8.0.3 (24022510)', null], ['ESXi', '8.0.3.24022510', null]] as const) {
  assert.deepEqual(os(name, version, build), ['VMware ESXi 8.0', '8.0.3-24022510'], `${name}, ${version}, ${build}`);
}
assert.deepEqual([os('VMware ESXi', '9.0.2.0100', '25595025'), os('VMware ESXi', '6.7.0', '17499825'), os('VMware ESXi', '8.0', '24022510')], [['VMware ESXi 9.0', '9.0.2-25595025'], ['VMware ESXi 6.7', '6.7.0'], ['VMware ESXi 8.0', null]]);
assert.deepEqual([lessPrecise('8.0.3', '8.0.3-24022510'), lessPrecise('8.0', '8.0.3-24022510'), lessPrecise('8.0.3-24022510', '8.0.3-24784735'), lessPrecise('2.4.57', '2.4.57-2')], [true, true, false, false], 'a package revision is no build');
// 8.0.3 written before is completed; read again without its build, nothing is taken away.
assert.deepEqual([number('8.0.3', '8.0.3', 'file', ['8.0.3-24022510'], ESXI), number('8.0.3-24022510', '8.0.3-24022510', 'file', ['8.0.3'], ESXI), number('8.0.3-24022510', '8.0.3-24022510', 'file', ['8.0.3-24784735'], ESXI), number(null, null, null, ['8.0.3', '8.0.3-24022510'], ESXI)],
  ['8.0.3-24022510', null, '8.0.3-24784735', '8.0.3-24022510']);
assert.deepEqual([number('8.0.3-24022510', null, null, ['8.0.3'], ESXI), number('8.0.3-24022510', null, null, ['8.0.3-24784735'], ESXI)], [null, 'differs'], 'what a person wrote is theirs');
assert.deepEqual([os('Microsoft Windows Server Datacenter', '23H2', '25398.1189'), os('Windows Server Standard', '10.0.17134'), os('Windows Server 2022 Datacenter', '21H2')], [['Windows Server 23H2', '10.0.25398.1189'], ['Windows Server', '10.0.17134'], ['Windows Server 2022', null]]);
assert.deepEqual([os('Appliance', 'n/a'), os('FortiOS', '7.4'), os('FortiOS', 'latest'), os('Ubuntu', 'installed')], [['Appliance', null], ['FortiOS 7.4', null], ['FortiOS', null], ['Ubuntu', null]]);
const long = os('x'.repeat(300), '9'.repeat(90))![0]!;
assert.deepEqual([long.length, long.endsWith(` ${'9'.repeat(90)}`)], [200, true]);

// ---- Which record a machine is -----------------------------------------------------------------------
const record = (id: string, name: string, more: Partial<ExistingAsset> = {}): ExistingAsset => ({
  id, name, asset_reference: null, status: 'active', kind: 'vm', location_id: null, sub_location_id: null, hostname: null, domain: null, fqdn: null, operating_system: null,
  ip_addresses: null, serial_number: null, manufacturer: null, model: null, rack_location: null, rack_unit: null, ...more,
} as ExistingAsset);
// What no manufacturer gave to one machine is no serial number.
for (const text of ['0123456789', '1234567890', '987654321', 'SerialNumber', 'System Serial Number', 'INVALID', 'O.E.M.', 'To be filled by O.E.M.', 'FFFFFFFF', '00000000-0000-0000-0000-000000000000', 'Not Provided', 'Not Specified',
  'VMware', 'QEMU', 'Default string', 'None', 'N/A', 'xxxxxxxx', 'ABCDEFGH', '0123456789ABCDEF', 'Chassis 1', 'S/N', '....', '12345678', 'Unknown', '\u65e0\u5e8f\u5217\u53f7', '']) assert.equal(usableSerial(text), null, text);
for (const text of ['CZ1234ABCD', '5CG1234XYZ', 'BCDFGHJ', 'VMware-42 1a 2b 3c 4d 5e 6f 70-81 92 a3 b4 c5 d6 e7 f8', '4c4c4544-0042-3510-8052-b4c04f4a4d32', 'PF2ABCDE', '9876-1234-5678-9012', 'Parallels-1A 2B 3C 4D']) assert.equal(usableSerial(text), text);
assert.deepEqual(['Poste de travail', 'PC', 'Laptop', 'All in One', 'Station de travail'].map((kind) => isWorkstation({ name: 'x', fqdn: null, serial: null, kind, os: { name: 'Windows 11', version: null, build: null } })), [true, true, true, true, true]);
assert.deepEqual(['PC Server', 'Serveur', 'QEMU', 'VMware Virtual Platform', null].map((kind) => isWorkstation({ name: 'x', fqdn: null, serial: null, kind, os: { name: null, version: null, build: null } })), [false, false, false, false, false]);
// A client Windows is somebody's machine on any hardware; a server, or a number that is not a release, is not.
const runs = (name: string, kind: string | null = 'QEMU') => isWorkstation({ name: 'x', fqdn: null, serial: null, kind, os: { name, version: null, build: null } });
for (const name of ['Microsoft Windows 11 Pro', 'Windows 10 Enterprise LTSC', 'Microsoft® Windows® 11 Entreprise', 'Windows 12']) assert.equal(runs(name), true, name);
for (const name of ['Microsoft Windows Server 2022 Standard', 'Windows Server 10', 'Windows 2016', 'Windows 10.0.14393', 'Ubuntu 24.04', 'Debian GNU/Linux 12']) assert.equal(runs(name), false, name);

const machine = (name: string, more: Partial<ObservedHost> = {}): ObservedHost => ({ name, fqdn: null, serial: null, kind: null, os: { name: null, version: null, build: null }, ...more });
function find(host: ObservedHost, records: ExistingAsset[], taken: string[] = []) {
  const found = recognizeServer(host, buildMatcherIndex(records), new Map(records.map((row) => [row.id, row as KnownAsset])), (id) => taken.includes(id));
  return [found.state, found.reason, found.assetId ?? found.candidates.join()];
}
assert.deepEqual(find(machine('renamed', { serial: 'cz1234abcd' }), [record('a', 'old', { serial_number: 'CZ1234ABCD' })]), ['ready', 'serial', 'a']);
assert.deepEqual(find(machine('APP-01'), [record('a', 'app-01')]), ['ready', 'name', 'a']);
assert.deepEqual(find(machine('app-01', { serial: 'CZ1234ABCD' }), [record('a', 'old', { serial_number: 'CZ1234ABCD' }), record('b', 'app-01')]), ['to_decide', 'record_differs', 'a,b'], 'the serial number says one record, the name another');
assert.deepEqual(find(machine('app-01', { serial: 'CZ1234ABCD' }), [record('a', 'app-01', { serial_number: 'CZ1234ABCD' }), record('b', 'app-01.lab', { fqdn: 'app-01.lab' })]), ['ready', 'serial', 'a']);
assert.deepEqual(find(machine('app-01'), [record('a', 'app-01'), record('b', 'APP-01')]), ['to_decide', 'several_candidates', 'a,b']);
assert.deepEqual(find(machine('app-01.north.test'), [record('a', 'app-01')])[0], 'to_decide', 'a short name is not a full one');
assert.deepEqual(find(machine('app-01'), [record('a', 'app-01')], ['a']), ['to_decide', 'record_taken', 'a']);
assert.deepEqual(find(machine('app-01'), [record('a', 'app-01', { status: 'retired' })]), ['to_decide', 'record_retired', 'a']);
assert.deepEqual(find(machine('app-01', { serial: 'SN-0001' }), [record('a', 'app-01', { serial_number: 'SN-0002' })]), ['to_decide', 'record_differs', 'a']);
assert.deepEqual(find(machine('new', { kind: 'QEMU' }), []), ['to_decide', 'unknown_server', ''], 'a virtual machine is a question');
assert.deepEqual(find(machine('new', { kind: 'Tower' }), []), ['to_decide', 'unknown_server', '']);
assert.deepEqual(find(machine('new', { kind: 'Notebook' }), []), ['set_aside', 'workstation', '']);
assert.deepEqual(find(machine('pc-7', { kind: 'Notebook' }), [record('a', 'pc-7')]), ['ready', 'name', 'a'], 'a workstation that has its record');
assert.deepEqual(['0000', 'Not Specified', 'To be filled by O.E.M.', '', null, 'CZ1234ABCD'].map(usableSerial), [null, null, null, null, null, 'CZ1234ABCD']);

console.log('software inventory plan: ok');
