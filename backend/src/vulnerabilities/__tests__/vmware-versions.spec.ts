import * as assert from 'node:assert/strict';
import { packagedNumber } from '../../technologies/package-version';
import { installedVersionFits } from '../../technologies/installed-version';
import { probesOf } from '../cve-affected-rules';
import { parseCveRecord, type ParsedAffected } from '../cve-record';
import { publishedNumber } from '../installer-number';
import { reachesUpdate, withEsxiBuild } from '../vmware-versions';
import { arbitrate, cveOrgReading, nvdReading, type SourceReading } from '../vulnerability-arbitration';
import { compareVersions, type MatchCriterion } from '../vulnerability-rules';

// How VMware numbers ESXi and vCenter Server. The bounds are those CVE.org published for the CVE named in each
// case (read in December 2026), and the NVD's when they are quoted. No database.

const ESXI = 'o:vmware:esxi', VCENTER = 'a:vmware:vcenter_server';
const CONFIRM = 'version_not_comparable', AFFECTED = 'version_in_range';
type Line = [version: string, lessThan?: string];
const published = (product: string, ...lines: Line[]): ParsedAffected[] => parseCveRecord({
  cveMetadata: { cveId: 'CVE-2026-0001', state: 'PUBLISHED' },
  containers: { cna: { affected: [{ vendor: 'VMware', product, defaultStatus: 'unaffected', versions: lines.map(([version, lessThan]) => ({ version, status: 'affected', versionType: 'custom', ...(lessThan ? { lessThan } : {}) })) }] } },
})!.affected;
/** An exact version of the NVD, its update in the field of its own. */
const nvd = (product: string, version: string, ...updates: string[]): Array<MatchCriterion & { product: string }> => updates.map((update) => ({
  product, criteria: `cpe:2.3:${product}:${version}:${update}:*:*:*:*:*:*`, version_exact: version, version_start: null, start_including: null, version_end: null, end_including: null }));

function verdict(blocks: ParsedAffected[], number: string, criteria: Array<MatchCriterion & { product: string }> = []): string {
  const names = blocks.map(({ vendor, product }) => ({ vendor: vendor!, product: product! }));
  const version = { label: number.split(/[ .-]/).slice(0, 2).join('.'), cpe_version: number };
  const { basis, fixedVersion } = arbitrate([
    cveOrgReading(version, blocks.map((block) => ({ block, probes: probesOf(names, [], block) })), names), nvdReading(version, criteria),
  ].filter((reading): reading is SourceReading => reading != null));
  return `${basis ?? 'out'}${fixedVersion ? ` ${fixedVersion}` : ''}`;
}
function expectAll(cve: string, blocks: ParsedAffected[], expected: Record<string, string>, criteria: Array<MatchCriterion & { product: string }> = []) {
  for (const [number, said] of Object.entries(expected)) assert.equal(verdict(blocks, number, criteria), said, `${cve}, ${number}`);
}

/** Two update branches of 8.0 receive the fix, each at its own level: the numbers of one say nothing of the other. */
function testUpdateBranchesOfEsxi() {
  const march2025 = published('ESXi', ['8.0', 'ESXi80U3d-24585383'], ['8.0', 'ESXi80U2d-24585300'], ['7.0', 'ESXi70U3s-24585291']);
  expectAll('CVE-2025-22224', march2025, {
    '8.0.3-24585383': 'out 8.0.3-24585383', '8.0.3-24585382': `${AFFECTED} 8.0.3-24585383`, '8.0.3-24022510': `${AFFECTED} 8.0.3-24585383`,
    // Fixed in Update 2, though its build is lower than that of the fix in Update 3.
    '8.0.2-24585300': 'out 8.0.2-24585300', '8.0.2-24585299': `${AFFECTED} 8.0.2-24585300`,
    // Update 1 received no fix of its own: the next levels have it.
    '8.0.1-23299997': `${AFFECTED} 8.0.3-24585383`,
    '7.0.3-24585291': 'out 7.0.3-24585291', '7.0.3-24585290': `${AFFECTED} 7.0.3-24585291`,
    // Without the build, 8.0.3 and 8.0.2 may have it or not.
    '8.0.3': CONFIRM, '8.0.2': CONFIRM, '7.0.3': CONFIRM,
    // As VMware writes its levels.
    '8.0 U3d': 'out 8.0 U3d', '8.0 U3c': `${AFFECTED} 8.0 U3d`, '8.0 Update 2d': 'out 8.0 U2d', '8.0 U2c': `${AFFECTED} 8.0 U2d`,
    '9.0.2-25595025': 'out', '9.1.0': 'out',
  });
  // The fix of Update 2 has the higher build here.
  const july2025 = published('ESXi', ['8.0', 'ESXi80U3f-24784735'], ['8.0', 'ESXi80U2e-24789317'], ['7.0', 'ESXi70U3w-24784741']);
  expectAll('CVE-2025-41236', july2025, {
    '8.0.3-24784735': 'out 8.0.3-24784735', '8.0.2-24784735': `${AFFECTED} 8.0.2-24789317`, '8.0.2-24789317': 'out 8.0.2-24789317', '7.0.3-24784741': 'out 7.0.3-24784741',
  });
}

/** Update 3 came out after the fixes of Update 2 and 1. A build earlier than the fix proves nothing. */
function testLaterUpdateThanTheFix() {
  const march2024 = published('VMware ESXi', ['0', 'ESXi80U2sb-23305545'], ['8.0', 'ESXi80U1d-23299997'], ['7.0', 'ESXi70U3p-23307199']);
  expectAll('CVE-2024-22252', march2024, {
    '8.0.3-24022510': 'out', '8.0.3-23305000': CONFIRM, '8.0.2-23305545': 'out 8.0.2-23305545', '8.0.1-23299997': 'out 8.0.1-23299997', '8.0.1-22088125': `${AFFECTED} 8.0.1-23299997`,
    // `0` up to the fix of 8.0 speaks of 8.0: 7.0 has its own line.
    '7.0.3-24784741': 'out 7.0.3-23307199', '7.0.3-23307198': `${AFFECTED} 7.0.3-23307199`,
  });
  expectAll('CVE-2021-21974', published('VMware ESXi', ['7.0 before ESXi70U1c-17325551']), { '7.0.1-17325550': `${AFFECTED} 7.0.1-17325551`, '7.0.1-17325551': 'out 7.0.1-17325551', '7.0.1': CONFIRM });
}

/** From 9.0 on, four numbers and a build. */
function testEsxiNine() {
  const blocks = published('VMware ESX', ['9.1.x.x', 'ESXi-9.1.0.0200-25557999'], ['9.0.x.x', 'ESXi-9.0.2.0100-25595025'], ['8.0', 'ESXi80U3k-25595708']);
  expectAll('CVE-2026-47876', blocks, {
    '9.1.0-25557999': 'out 9.1.0-25557999', '9.1.0-25370933': `${AFFECTED} 9.1.0-25557999`, '9.1.0.0200': 'out 9.1.0.0200', '9.1.0.0100': `${AFFECTED} 9.1.0.0200`,
    '9.0.2-25595025': 'out 9.0.2-25595025', '9.0.2-25595024': `${AFFECTED} 9.0.2-25595025`, '9.0.2.0100-25595025': 'out 9.0.2-25595025', '9.0.2': CONFIRM,
    '9.0.1-24957456': `${AFFECTED} 9.0.2.0100-25595025`, '8.0.3-25595708': 'out 8.0.3-25595708', '7.0.3-24784741': 'out',
  });
  // A release without a fix stays to confirm when its number is known.
  assert.equal(verdict(published('VMware ESX', ['9.1.x.x', 'ESXi-9.1.2.0-25946735'], ['9.0.x.x']), '9.0.2-25595025'), CONFIRM, 'CVE-2026-123914');
}

function testVcenterLevels() {
  const june2024 = published('VMware vCenter Server', ['8.0', '8.0 U2d'], ['8.0', '8.0 U1e'], ['7.0', '7.0 U3r']);
  expectAll('CVE-2024-37079', june2024, {
    '8.0 U2d': 'out 8.0 U2d', '8.0 U2c': `${AFFECTED} 8.0 U2d`, '8.0 U1e': 'out 8.0 U1e', '8.0 U1d': `${AFFECTED} 8.0 U1e`, '8.0 U3': 'out 8.0 U2d',
    '8.0.3': 'out 8.0 U2d', '8.0.2': CONFIRM, '8.0.1': CONFIRM, '7.0 U3r': 'out 7.0 U3r', '7.0 U3q': `${AFFECTED} 7.0 U3r`, '7.0.2': `${AFFECTED} 7.0 U3r`, '7.0.3': CONFIRM,
  });
  const levels: Array<[string, string]> = [['CVE-2026-59309', '8.0 U3k'], ['CVE-2026-149565', '8.0 U3n'], ['CVE-2024-38812', '8.0 U3b'], ['CVE-2025-41228', '8.0 U3e']];
  for (const [cve, fix] of levels) {
    expectAll(cve, published('VMware vCenter', ['8.0', fix]), { [fix]: `out ${fix}`, '8.0 U3': `${AFFECTED} ${fix}`, '8.0 U2d': `${AFFECTED} ${fix}`, '8.0.2': `${AFFECTED} ${fix}`, '8.0.3': CONFIRM, '8.0 U4a': `out ${fix}` });
  }
  // CVE-2023-34048: written without a space, and the NVD lists the updates before the fix.
  const october2023 = published('VMware vCenter Server', ['8.0', '8.0U2'], ['7.0', '7.0U3o']);
  expectAll('CVE-2023-34048', october2023, { '8.0 U2': 'out 8.0U2', '8.0 U1e': `${AFFECTED} 8.0U2`, '8.0.3': 'out 8.0U2', '7.0 U3n': `${AFFECTED} 7.0U3o` });
  assert.equal(verdict(published('VMware vCenter', ['8.0', '8.0 U3k']), '8.0 U3k', nvd(VCENTER, '8.0', '-', 'a', 'update1', 'update2d', 'update3', 'update3j')), 'out 8.0 U3k', 'the updates of the NVD are earlier ones');
  // The NVD names the fixed level itself: the two disagree.
  assert.equal(verdict(published('VMware vCenter Server', ['7.0', '7.0 U3s']), '7.0 U3s', nvd(VCENTER, '7.0', 'update3r', 'update3s')), 'sources_disagree');
}

/** The NVD alone, on exact versions with an update field: never fixed by default. */
function testNvdAlone() {
  assert.equal(verdict([], '8.0.3-24022510', nvd(ESXI, '8.0', '-', 'update_2b', 'update_3')), CONFIRM);
  assert.equal(verdict([], '8.0 U3e', nvd(ESXI, '8.0', '-', 'update_1', 'update_2b')), CONFIRM, 'the list may be short of it');
}

function testNumbers() {
  for (const text of ['VMware ESXi, 8.0.3, 24022510', '8.0.3 build-24022510', '8.0.3 (build 24022510)', '8.0.3.24022510', '8.0.3-24022510']) {
    assert.equal(withEsxiBuild(text), '8.0.3-24022510', text);
    assert.equal(publishedNumber(text, [ESXI]), '8.0.3-24022510', text);
  }
  assert.deepEqual([withEsxiBuild('8.0.3', '24022510'), withEsxiBuild('9.0.2.0100', '25595025'), withEsxiBuild('8.0.3'), withEsxiBuild('6.7.0', '17499825'), withEsxiBuild('8.0 U3e')], ['8.0.3-24022510', '9.0.2-25595025', '8.0.3', '6.7.0', '8.0 U3e']);
  assert.equal(publishedNumber('8.0.3 build-24022510', ['a:apache:http_server']), '8.0.3 build-24022510', 'another product keeps its text');
  const eight = { label: '8.0', cpe_version: '8.0', build_prefixes: null };
  for (const number of ['8.0.3-24022510', '8.0 U3k', '8.0.3']) assert.equal(installedVersionFits(number, eight), true, number);
  assert.equal(packagedNumber('8.0.3-24022510'), null, 'no package revision');
  assert.deepEqual([compareVersions('8.0 U3k', '8.0 U3n'), compareVersions('8.0 Update 3n', '8.0U3k'), compareVersions('8.0 U3', '8.0 U3b'), compareVersions('8.0 U2d', '8.0 U3')].map((order) => Math.sign(order!)), [-1, 1, -1, -1]);
  assert.deepEqual([reachesUpdate('8.0.3-24784735', '8.0.3'), reachesUpdate('8.0.3-24784735', '8.0.3-24022510'), reachesUpdate('8.0.2-24585300', '8.0.3')], [true, false, false]);
  assert.deepEqual([reachesUpdate('8.0 U3k', '8.0'), reachesUpdate('7.0 U3w', '8.0'), reachesUpdate('3.3 Patch 12', '3.3')], [true, false, false]);
  assert.deepEqual([reachesUpdate('8.0 U3k', '8.0.3'), reachesUpdate('8.0 U3k', '8.0.2'), reachesUpdate('8.0 U2d', '8.0.3'), reachesUpdate('7.0 U3w', '8.0.3'), reachesUpdate('8.0 U3k', '8.0.3-24022510')], [true, true, false, false, false]);
}

testUpdateBranchesOfEsxi();
testLaterUpdateThanTheFix();
testEsxiNine();
testVcenterLevels();
testNvdAlone();
testNumbers();
console.log('vmware-versions.spec: ok');
