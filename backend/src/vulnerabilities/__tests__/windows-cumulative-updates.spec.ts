import * as assert from 'node:assert/strict';
import { arbitrate, nvdReading, type SourceReading } from '../vulnerability-arbitration';
import type { MatchCriterion, MatchVersion } from '../vulnerability-rules';
import { cumulativeReading, isWindowsServer, windowsUpdates, withoutDate, type MicrosoftStatement } from '../windows-cumulative-updates';

// The vulnerabilities Microsoft published before it gave the fixed builds: one test per rule, on the
// forms of its own records (CVE.org, December 2026). No database.

const v = (label: string, cpe_version: string | null): MatchVersion => ({ label, cpe_version });
const says = (cve_id: string, month: string, product: string, version: string, lessThan: string | null = null, patch = {}): MicrosoftStatement => ({
  cve_id, month, product_key: product, versions: [{ version, status: 'affected', versionType: null, lessThan, lessThanOrEqual: null, changes: [], ...patch }],
});
const S2019 = 'windows server 2019';
/** Five bounded vulnerabilities of a month: enough to know the build of its update. */
const month = (name: string, builds: string[], product = S2019) => builds.map((build, n) => (
  says(`CVE-${name}-${n}`, name, product, `${build.split('.').slice(0, 3).join('.')}.0`, build)));
const NOV_2020 = month('2020-11', ['10.0.17763.1577', '10.0.17763.1577', '10.0.17763.1577', '10.0.17763.1579', '10.0.17763.8880']);
const AUG_2021 = month('2021-08', Array(5).fill('10.0.17763.2114'));
const MARKERS = [...NOV_2020, ...AUG_2021];

const EVERY_2019: MatchCriterion & { product: string } = {
  product: 'o:microsoft:windows_server_2019', criteria: 'cpe:2.3:o:microsoft:windows_server_2019:-:*:*:*:*:*:*:*',
  version_exact: null, version_start: null, start_including: null, version_end: null, end_including: null,
};
/** The verdict of the NVD, which names every Windows Server 2019, beside what Microsoft states. */
function judge(version: MatchVersion, cve: string, rows: MicrosoftStatement[], criterion = EVERY_2019) {
  const readings = [nvdReading(version, [criterion]), cumulativeReading(version, windowsUpdates([...MARKERS, ...rows]).get(cve))];
  const { basis, decidedBy, fixedVersion } = arbitrate(readings.filter((reading): reading is SourceReading => reading != null));
  return [basis, decidedBy, fixedVersion];
}
const KEPT = ['version_in_range', 'nvd', null];
const CURRENT = v('2019', '10.0.17763.9625');
const CVE = 'CVE-2019-0708';

function testSetAside() {
  const out = [null, 'cve_org', '10.0.17763.1577'];
  // The three ways Microsoft wrote "every build until the update of this month".
  assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-05', S2019, '10.0.0', 'publication')]), out);
  assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-05', 'windows server', '2019 ')]), out);
  assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-05', 'windows server', '2019  (Core installation)')]), out);
  assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-01', S2019, '(Server Core installation)')]), out);
  assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-01', S2019, 'Windows Server 2019')]), out);
  assert.deepEqual(judge(v('2019', '10.0.17763.1577'), CVE, [says(CVE, '2019-05', S2019, '10.0.0', 'publication')]), out, 'at the marker itself');
}

function testTwelveMonths() {
  const rows = [says('CVE-2020-1472', '2020-08', S2019, '10.0.0', 'publication')];
  assert.deepEqual(judge(v('2019', '10.0.17763.2113'), 'CVE-2020-1472', rows), KEPT, 'the update of November 2020 is only 3 months later');
  assert.deepEqual(judge(v('2019', '10.0.17763.2114'), 'CVE-2020-1472', rows), [null, 'cve_org', '10.0.17763.2114']);
  assert.deepEqual(judge(CURRENT, 'CVE-2020-9999', [says('CVE-2020-9999', '2020-09', S2019, '10.0.0', 'publication')]), KEPT, 'no month 12 months later');
}

function testTooOld() {
  assert.deepEqual(judge(v('2019', '10.0.17763.1576'), CVE, [says(CVE, '2019-05', S2019, '10.0.0', 'publication')]), KEPT);
}

function testNoNumber() {
  for (const version of [v('2019', null), v('2019', '10.0.17763'), v('2019', '1809')]) {
    assert.equal(cumulativeReading(version, windowsUpdates([...MARKERS, says(CVE, '2019-05', S2019, '10.0.0', 'publication')]).get(CVE)), null);
  }
}

function testOtherBranch() {
  const rows = [says(CVE, '2019-05', S2019, '10.0.0', 'publication')];
  assert.deepEqual(judge(v('2019', '10.0.20348.6019'), CVE, rows), KEPT, 'a number of another branch');
  assert.deepEqual(judge(v('2016', '10.0.17763.9625'), CVE, rows, { ...EVERY_2019, product: 'o:microsoft:windows_server_2016' }), KEPT, 'another release');
  const r2 = month('2023-11', Array(5).fill('6.3.9600.21668'), 'windows server 2012 r2');
  const old = [...r2, says(CVE, '2019-05', 'windows server', '2012 R2')];
  assert.equal(cumulativeReading(v('2012 R2', '6.3.9600.23470'), windowsUpdates(old).get(CVE))?.fixedVersion, '6.3.9600.21668');
  assert.equal(cumulativeReading(v('2012', '6.3.9600.23470'), windowsUpdates(old).get(CVE)), null, '2012 is not 2012 R2');
}

function testBoundWins() {
  const rows = [says(CVE, '2019-05', S2019, '10.0.0', 'publication')];
  const bounded = { ...EVERY_2019, version_end: '10.0.17763.9999', end_including: false };
  assert.deepEqual(judge(CURRENT, CVE, rows, bounded), ['version_in_range', 'nvd', '10.0.17763.9999'], 'a bound above the build keeps the row');
  // Microsoft gives a bound for this release: its bound speaks, whatever the other block says.
  assert.deepEqual(judge(CURRENT, CVE, [...rows, says(CVE, '2019-05', `${S2019} server core installation`, '10.0.17763.0', '10.0.17763.9999')]), KEPT);
}

function testOtherWords() {
  // CVE-2013-3900 (a setting to turn on), CVE-2021-26887, CVE-2020-1424, CVE-2024-6768.
  for (const word of ['N/A', '-', 'unspecified', '10.0.0', '']) {
    assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-05', S2019, word)]), KEPT, word);
    assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-05', S2019, '10.0.0', 'publication'), says(CVE, '2019-05', S2019, word)]), KEPT, `publication, and ${word}`);
  }
  assert.deepEqual(judge(CURRENT, CVE, [says(CVE, '2019-05', S2019, '10.0.0', 'publication', { status: 'unknown' })]), KEPT);
}

function testFewMarkers() {
  const four = windowsUpdates([...NOV_2020.slice(0, 4), says(CVE, '2019-05', S2019, '10.0.0', 'publication')]);
  assert.equal(four.get(CVE), undefined, 'four bounded vulnerabilities do not make a month');
  const twice = windowsUpdates([...NOV_2020.slice(0, 4), { ...NOV_2020[0], product_key: `${S2019} server core installation` }, says(CVE, '2019-05', S2019, '10.0.0', 'publication')]);
  assert.equal(twice.get(CVE), undefined, 'one vulnerability counts once');
  const even = windowsUpdates([...NOV_2020, ...month('2020-11', ['10.0.17763.1600']).map((row) => ({ ...row, cve_id: 'CVE-2020-11-9' })), says(CVE, '2019-05', S2019, '10.0.0', 'publication')]);
  assert.equal(even.get(CVE)?.[0].build, '10.0.17763.1577', 'the low median');
}

function testExtraStep() {
  // A servicing stack update: the build says nothing of it. The month is one the markers cover.
  assert.deepEqual(judge(CURRENT, 'CVE-2020-1346', [says('CVE-2020-1346', '2019-05', 'windows server', '2019')]), KEPT);
  // RemoteFX was never patched: the updates since April 2021 no longer contain it.
  assert.notDeepEqual(judge(CURRENT, 'CVE-2020-1040', [says('CVE-2020-1040', '2019-05', 'windows server', '2019')]), KEPT);
  // Published in September 2018, fixed by the update of January 2021 alone: the 12 months run from that one.
  const LATE = 'CVE-2018-8455';
  const rows = [says(LATE, '2018-09', 'windows server', '2019')];
  assert.deepEqual(judge(CURRENT, LATE, rows), KEPT, 'August 2021 is 7 months later');
  assert.deepEqual(judge(CURRENT, LATE, [...rows, ...month('2022-02', Array(5).fill('10.0.17763.2565'))]), [null, 'cve_org', '10.0.17763.2565']);
}

function testNamedByTheNvdAlone() {
  // EternalBlue on Windows Server 2016, named in a sentence: a build of a year later has its update, an older one stays concerned.
  const named = [{ cve_id: CVE, month: '2019-05', product: EVERY_2019.product }];
  const judged = (version: MatchVersion, rows: MicrosoftStatement[] = [], criterion = EVERY_2019) => {
    const updates = windowsUpdates([...MARKERS, ...rows], named).get(CVE);
    const { basis, decidedBy } = arbitrate([withoutDate(nvdReading(version, [criterion]), version, updates), cumulativeReading(version, updates)].filter((reading): reading is SourceReading => reading != null));
    return [basis, decidedBy];
  };
  assert.deepEqual(judged(CURRENT), [null, 'cve_org']);
  assert.deepEqual(judged(v('2019', '10.0.17763.1576')), ['version_in_range', 'nvd'], 'a build below the marker');
  assert.deepEqual(judged(v('2019', null)), ['version_in_range', 'nvd'], 'no exact number');
  assert.deepEqual(judged(CURRENT, [], { ...EVERY_2019, version_end: '10.0.17763.9999', end_including: false }), ['version_in_range', 'nvd'], 'a bound decides');
  // Microsoft speaks of this release: its word counts (a setting to turn on), or the update sets it aside.
  assert.deepEqual(judged(CURRENT, [says(CVE, '2019-05', S2019, 'N/A')]), ['version_in_range', 'nvd']);
  assert.deepEqual(judged(CURRENT, [says(CVE, '2019-05', S2019, '10.0.0', 'publication')]), [null, 'cve_org']);
  assert.deepEqual(judged(CURRENT, [says(CVE, '2019-05', 'windows server 2016', '10.0.14393.0', '10.0.14393.2999')]), [null, 'cve_org'], 'it names another release only');
  assert.equal(windowsUpdates(MARKERS, [{ ...named[0], cve_id: 'CVE-2020-1346' }]).get('CVE-2020-1346'), undefined, 'one known to need another step stays');
  // CredSSP: the update alone does not close it, a policy is to be set.
  const own = windowsUpdates(MARKERS, [{ cve_id: 'CVE-2018-0886', month: '2018-03', product: EVERY_2019.product }]).get('CVE-2018-0886');
  assert.deepEqual(own?.map(({ unsure }) => unsure), [true]);
  assert.equal(withoutDate(nvdReading(CURRENT, [EVERY_2019]), CURRENT, own)!.verdict, 'unknown', 'to confirm');
  // The updates of 2012 R2 are cumulative since October 2016.
  const of2012 = (name: string) => windowsUpdates([...month('2020-11', Array(5).fill('6.3.9600.19871'), 'windows server 2012 r2'), ...month('2023-11', Array(5).fill('6.3.9600.21668'), 'windows server 2012 r2')], [{ cve_id: CVE, month: name, product: 'o:microsoft:windows_server_2012' }]).get(CVE);
  // The build of November 2020 may be that of a server that takes the security updates alone, each for its month.
  assert.deepEqual(of2012('2016-10'), [{ release: '2012 r2', build: '6.3.9600.21668' }]);
  assert.deepEqual(of2012('2016-09'), [{ release: '2012 r2', build: '6.3.9600.21668', unsure: true }]);
}

function testWindowsOnly() {
  assert.equal(isWindowsServer({ products: ['o:microsoft:windows_server_2019'], names: [] }), true);
  assert.equal(isWindowsServer({ products: [], names: [{ vendor: 'Microsoft', product: 'Windows Server 2019', version: '2019' }] }), true);
  assert.equal(isWindowsServer({ products: ['a:microsoft:sql_server'], names: [{ vendor: 'Microsoft', product: 'SQL Server 2019' }] }), false);
}

const tests: Array<[string, () => void]> = [
  ['an update 12 months later sets the vulnerability aside', testSetAside],
  ['the margin is 12 months', testTwelveMonths],
  ['a build below the marker keeps the row', testTooOld],
  ['without an exact number, nothing changes', testNoNumber],
  ['the number and the release are those of the branch', testOtherBranch],
  ['a bound always wins', testBoundWins],
  ['only "publication" and the bare name count', testOtherWords],
  ['a month needs five bounded vulnerabilities', testFewMarkers],
  ['a fix that asks for another step stays', testExtraStep],
  ['named by the NVD alone, a year later it is to confirm', testNamedByTheNvdAlone],
  ['Windows Server only', testWindowsOnly],
];
let failed = 0;
for (const [name, run] of tests) {
  try { run(); console.log(`ok - ${name}`); } catch (error) { failed += 1; console.error(`not ok - ${name}`); console.error(error); }
}
if (failed > 0) process.exit(1);
