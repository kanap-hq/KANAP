import * as assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { assertSigned, branchOf, branchWithoutFix, dayOf, FeedRefused, FeedSignatureRefused, fixByLastNumber, fixFor, fixInBranch, fixVerdict, isComparable, parseFeed, writtenVersion, type FixVerdict } from '../kadratis-feed-format';
import { KADRATIS_FEED_KEYS } from '../kadratis-feed-keys';
import { plainPassage } from '../vendor-fixes';

// The Kadratis advisories feed, read from its public contract (`FORMAT.md`). `fixtures/kadratis-feed`
// is the `example/` folder of the feed's repository, copied as it is: its signature is checked with
// its test key and every verdict it lists is played. No database.

const fixture = (name: string) => readFileSync(resolve(process.cwd(), 'src/vulnerabilities/__tests__/fixtures/kadratis-feed', name));
const BYTES = fixture('feed.json.gz');
const SIGNATURE = fixture('feed.json.gz.sig').toString('utf8');
const TEST_KEY = fixture('test-key.pub.pem').toString('utf8');
const TEXT = gunzipSync(BYTES).toString('utf8');

const other = generateKeyPairSync('ed25519');
const OTHER_KEY = other.publicKey.export({ type: 'spki', format: 'pem' }).toString();

function testSignature() {
  assertSigned(BYTES, SIGNATURE, [TEST_KEY]);
  assertSigned(BYTES, SIGNATURE, [OTHER_KEY, TEST_KEY]);
  assertSigned(BYTES, `${sign(null, BYTES, other.privateKey).toString('base64')}\n`, [TEST_KEY, OTHER_KEY]);
  const changed = Buffer.from(BYTES);
  changed[changed.length - 1] ^= 1;
  for (const [bytes, signature, keys] of [
    [changed, SIGNATURE, [TEST_KEY]], [BYTES, SIGNATURE, [OTHER_KEY]], [BYTES, SIGNATURE, []], [BYTES, '', [TEST_KEY]],
    [BYTES, 'not a signature', [TEST_KEY]], [BYTES, '<html>404</html>', [TEST_KEY]],
  ] as Array<[Buffer, string, string[]]>) {
    assert.throws(() => assertSigned(bytes, signature, keys), FeedSignatureRefused);
  }
  assert.ok(!KADRATIS_FEED_KEYS.some((key) => key.replace(/\s/g, '') === TEST_KEY.replace(/\s/g, '')), 'the test key never ships');
}

function testExampleVerdicts() {
  const feed = parseFeed(TEXT);
  const cases: Array<{ cve: string; product: string; branch: string; installed: string; branch_released?: string; verdict: FixVerdict }> =
    JSON.parse(fixture('verdicts.json').toString('utf8'));
  assert.ok(cases.length >= 39);
  for (const c of cases) {
    const entry = feed.fixes.find((fix) => fix.cve_id === c.cve && fix.product === c.product)!;
    const { verdict } = fixVerdict(entry, { installed: c.installed, branch: c.branch, branchReleased: c.branch_released ?? null }, feed.generatedAt);
    assert.equal(verdict, c.verdict, JSON.stringify(c));
  }
}

function testMalformedEntryRefusesTheFile() {
  const document = JSON.parse(TEXT);
  const broken = (patch: Record<string, unknown>) => JSON.stringify({ ...document, fixes: [document.fixes[0], { ...document.fixes[1], ...patch }] });
  assert.equal(parseFeed(broken({})).fixes.length, 2);
  for (const patch of [
    { cve: 'cve-2026-0002' }, { product: 'Grafana' }, { fixed: [] }, { fixed: ['13.2.9', '13.1.4'] }, { fixed: ['13.2', '13.2.0'] },
    { fixed: ['1.2.3.4.5.6.7'] }, { fixed: Array.from({ length: 51 }, (_, i) => `${i + 1}.0`) }, { uncertain_from: null }, { uncertain_from: '' },
    { uncertain_from: '13.2' }, { status: 'Confirmed' }, { method: 3 }, { added_at: '2026-12-26' }, { added_at: '2026-02-31T10:00:00Z' },
    { source_url: 'http://example.com/x' }, { source_url: 'javascript:alert(1)' }, { source_url: 'https://user:secret@example.com/x' }, { source_url: `https://example.com/${'x'.repeat(2000)}` }, { method: 'x'.repeat(101) }, { quote: 'two\nlines' }, { quote: 'x'.repeat(501) },
    { cve: document.fixes[0].cve, product: document.fixes[0].product },
  ]) assert.throws(() => parseFeed(broken(patch)), FeedRefused, JSON.stringify(patch).slice(0, 80));
  // PostgreSQL keeps no null character: said in words, before any write.
  for (const field of ['method', 'source_url', 'quote']) {
    assert.throws(() => parseFeed(broken({ [field]: field === 'source_url' ? 'https://example.com/\0' : 'a\0b' })), /null character/, field);
  }
  // Five hundred characters, as a reader counts them.
  assert.equal(parseFeed(broken({ quote: '\u{1F512}'.repeat(500) })).fixes.length, 2);
  for (const patch of [{ format: 2 }, { format: '1' }, { generated_at: null }, { generated_at: '2026-12-26T10:00:00+01:00' }, { fixes: null }]) {
    assert.throws(() => parseFeed(JSON.stringify({ ...document, ...patch })), FeedRefused, JSON.stringify(patch));
  }
  // A date ahead of the clock would refuse every file after it; a day of drift is let through.
  const ahead = (hours: number) => JSON.stringify({ ...document, generated_at: `${new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 19)}Z` });
  assert.throws(() => parseFeed(ahead(25)), /in the future/);
  assert.equal(parseFeed(ahead(23)).fixes.length, document.fixes.length);
  assert.throws(() => parseFeed('{"format":1'), FeedRefused);
  assert.throws(() => parseFeed('null'), FeedRefused);
}

// A vendor's own numbering is kept as written, and ordered with its like alone: read as a number, `15SU5` would rule out every version.
function testVendorNumbering() {
  const document = JSON.parse(TEXT);
  const read = (patch: Record<string, unknown>) => parseFeed(JSON.stringify({ ...document, fixes: [...document.fixes, { ...document.fixes[1], product: 'vendor-numbered', uncertain_from: undefined, ...patch }] }));
  const untouched = parseFeed(TEXT).fixes;
  const versions = ['1', '3.3', '9.4', '9.4.5', '14', '14.2', '15', '15.5.3', '15.5.21', '16', '16.0.1', '99.1', '15SU4', '15SU5', 'X15.5.20', '3.3 Patch 4', null];
  // The only pairs of the lists below whose order is certain.
  const concluded: Record<string, FixVerdict> = {
    '15SU5 < 15SU4': 'affected', '15SU5 < 15SU5': 'fixed', 'X15.5.20 < X15.5.20': 'fixed', '3.3 Patch 12 < 3.3 Patch 4': 'affected',
  };
  const branches = ['1', '3.3', '9.4', '14', '14.2', '15', '15.5', '16', '99', '15SU5', null];
  for (const patch of [
    { fixed: ['15SU5'] }, { fixed: ['X15.5.20'] }, { fixed: ['3.3 Patch 12'] }, { fixed: ['9.4(5a)'] }, { fixed: ['4.3(6.260049)'] }, { fixed: ['v13.2.9'] },
    { fixed: ['14.2', '15SU5'] }, { fixed: ['15SU5', '14.2'] }, { fixed: ['14.2'], uncertain_from: '15SU1' }, { fixed: ['15SU5'], uncertain_from: '16' },
  ] as Array<{ fixed: string[]; uncertain_from?: string }>) {
    const said = JSON.stringify(patch);
    const { fixes } = read(patch);
    assert.deepEqual(fixes.slice(0, -1), untouched, `the other entries stay as they are: ${said}`);
    const entry = fixes[fixes.length - 1];
    assert.deepEqual([entry.fixed, entry.uncertain_from, isComparable(entry)], [patch.fixed, patch.uncertain_from ?? null, false], said);
    for (const installed of versions) for (const branch of branches) for (const branchReleased of ['2020-01-01', '2030-01-01', null]) {
      const version = { installed, branch, branchReleased };
      const at = `${said} ${JSON.stringify(version)}`;
      const fix = patch.fixed.find((number) => concluded[`${number} < ${installed}`]);
      assert.deepEqual(fixVerdict(entry, version, document.generated_at), { verdict: fix ? concluded[`${fix} < ${installed}`] : 'to_confirm', fixedVersion: fix ?? null }, at);
      assert.equal(fixVerdict({ ...entry, status: 'on_hold' }, version, document.generated_at).verdict, 'to_confirm', `not reviewed: ${at}`);
      assert.deepEqual(branchWithoutFix(entry, version), { newer: false, above: null }, at);
      if (!patch.fixed.every((fix) => /^[\d.]+$/.test(fix))) assert.equal(fixInBranch(entry.fixed, branch), null, at);
    }
  }
  assert.equal(read({ fixed: [`1${'a'.repeat(39)}`] }).fixes.length, untouched.length + 1, 'forty characters');
  for (const fixed of [
    '', ' ', 'latest', `1${'a'.repeat(40)}`, '15SU5\n', '15\nSU5', '15\tSU5', '<b>15</b>', '15SU5 ', ' 15SU5', '-15SU5', '15SU5-', '(15)', '15SU5;', '15/5', '15\u00a0SU5', '15\u200bSU5', '15é', '15\0SU5',
    // Dots and digits are the first form, whose limits hold.
    '1..2', '1.2.', '1.2.3.4.5.6.7', '1234567890',
  ]) {
    assert.throws(() => read({ fixed: [fixed] }), FeedRefused, JSON.stringify(fixed));
    assert.throws(() => read({ fixed: ['14.2'], uncertain_from: fixed }), FeedRefused, `uncertain_from ${JSON.stringify(fixed)}`);
  }
  assert.throws(() => read({ fixed: ['15SU5', '15SU5'] }), /\(fixed\)/, 'listed twice');
  assert.throws(() => read({ fixed: ['15SU5', 15] }), /\(fixed\)/, 'not a text');
}

// The same text around the numbers, the same numbers but the last one, which decides. Anything else is to confirm.
function testLastNumber() {
  const cases: Array<[string | null, string[], FixVerdict, string | null]> = [
    ['15SU4', ['15SU5'], 'affected', '15SU5'], ['15SU5', ['15SU5'], 'fixed', '15SU5'], ['15SU6', ['15SU5'], 'fixed', '15SU5'], ['15SU12', ['15SU5'], 'fixed', '15SU5'],
    ['14SU3', ['15SU5'], 'to_confirm', null], ['16SU1', ['15SU5'], 'to_confirm', null], ['14SU3', ['14SU6', '15SU5'], 'affected', '14SU6'], ['14SU7', ['15SU5', '14SU6'], 'fixed', '14SU6'],
    ['3.3 Patch 4', ['3.3 Patch 12'], 'affected', '3.3 Patch 12'], ['3.3', ['3.3 Patch 12'], 'to_confirm', null], ['3.2 Patch 14', ['3.3 Patch 12'], 'to_confirm', null],
    ['15SU3a', ['15SU5'], 'to_confirm', null], ['15SU3a', ['15SU5a'], 'affected', '15SU5a'], ['15SU5a', ['15SU5'], 'to_confirm', null], ['15', ['15SU5'], 'to_confirm', null],
    ['X15.4.1', ['X15.5.20'], 'to_confirm', null], ['X15.5.19', ['X15.5.20'], 'affected', 'X15.5.20'], ['X15.5.21', ['X15.5.20'], 'fixed', 'X15.5.20'], ['15.5.21', ['X15.5.20'], 'to_confirm', null],
    ['15.0.1.14900-30', ['15SU5'], 'to_confirm', null], ['9.4(4a)', ['9.4(5a)'], 'affected', '9.4(5a)'], ['9.4(5)', ['9.4(5a)'], 'to_confirm', null], ['9.4(5b)', ['9.4(5a)'], 'to_confirm', null],
    // Neither the case nor the repeated spaces count, nor the signs the NVD escapes; a missing space does.
    ['15su4', ['15SU5'], 'affected', '15SU5'], [' 3.3  patch 4 ', ['3.3 Patch 12'], 'affected', '3.3 Patch 12'], ['3.3Patch 4', ['3.3 Patch 12'], 'to_confirm', null], ['9.4\\(4a\\)', ['9.4(5a)'], 'affected', '9.4(5a)'],
    // The later of two fixes that begin alike, wherever it stands.
    ['15SU6', ['15SU5', '15SU7'], 'affected', '15SU7'], ['15SU6', ['15SU7', '15SU5'], 'affected', '15SU7'], ['7.4.4', ['7.4.3', '7.4.5'], 'affected', '7.4.5'],
    // Dotted numbers, whose branch the catalog does not say.
    ['7.4.2', ['7.4.3'], 'affected', '7.4.3'], ['7.4.3', ['7.4.3'], 'fixed', '7.4.3'], ['7.4.10', ['7.2.9', '7.4.3'], 'fixed', '7.4.3'], ['7.4.2.1', ['7.4.3'], 'to_confirm', null], ['7.4', ['7.4.3'], 'to_confirm', null],
    ['7.6.1', ['7.4.3'], 'to_confirm', null], ['7.4.3-rc.1', ['7.4.3'], 'to_confirm', null], ['7.4.2-rc.1', ['7.4.3'], 'to_confirm', null], ['7.4.3+build.5', ['7.4.3'], 'fixed', '7.4.3'], ['7.4.2+build.5', ['7.4.3'], 'affected', '7.4.3'], ['15SU5+1', ['15SU5'], 'to_confirm', null],
    ['7.4.2', ['7.4.3', '15SU5'], 'affected', '7.4.3'], ['15SU4', ['14.2', '15SU5'], 'affected', '15SU5'],
    // Over nine digits, on either side.
    ['15SU1234567890', ['15SU5'], 'to_confirm', null], ['15SU4', ['15SU1234567890'], 'to_confirm', null], ['7.4.1234567890', ['7.4.3'], 'to_confirm', null], ['15SU123456789', ['15SU5'], 'fixed', '15SU5'],
    // A single number says no branch: 21c is not a later 19c.
    ['21c', ['19c'], 'to_confirm', null], ['16', ['15'], 'to_confirm', null], ['Patch 14', ['Patch 12'], 'to_confirm', null],
    // Nor do two with a dot between them: 7.6 may be another branch than 7.4, and lack its fix.
    ['7.6', ['7.4'], 'to_confirm', null], ['7.3', ['7.4'], 'to_confirm', null], ['7.4', ['7.4'], 'to_confirm', null], ['X15.6', ['X15.5'], 'to_confirm', null], ['15.6a', ['15.5a'], 'to_confirm', null], ['15 SU 6', ['15 SU 5'], 'fixed', '15 SU 5'],
    ['#SU6', ['15SU5'], 'to_confirm', null], ['latest', ['15SU5'], 'to_confirm', null], [null, ['15SU5'], 'to_confirm', null],
  ];
  // Cisco's products have no version in the catalog, hence no branch, or one written `9.24(x)`.
  for (const [installed, fixed, verdict, fixedVersion] of cases) for (const branch of [null, '9.24(x)']) {
    const version = { installed, branch, branchReleased: '2020-01-01' };
    assert.deepEqual(fixVerdict({ fixed, uncertain_from: null, status: 'confirmed' }, version, '2026-12-26T10:00:00Z'), { verdict, fixedVersion }, `${installed} against ${fixed}`);
    assert.equal(fixFor({ fixed, uncertain_from: null }, version), fixedVersion);
  }
  // From `uncertain_from` on, a version that begins as a fix is no proof of it.
  const doubt = (installed: string, uncertain_from: string) => fixVerdict({ fixed: ['7.4.3', '15SU5'], uncertain_from, status: 'confirmed' }, { installed, branch: null, branchReleased: null }, '2026-12-26T10:00:00Z').verdict;
  assert.deepEqual([doubt('7.4.2', '7.4.6'), doubt('7.4.5', '7.4.6'), doubt('7.4.6', '7.4.6'), doubt('7.4.6+1', '7.4.6'), doubt('7.4.7', '7.4.6'), doubt('15SU6', '7.4.6'), doubt('15SU8', '15SU7')], ['affected', 'fixed', 'to_confirm', 'to_confirm', 'to_confirm', 'fixed', 'to_confirm']);
  // With a branch to read, the dotted numbers of a mixed list decide nothing, and an entry of them alone keeps the table.
  const inBranch = { installed: '7.4.2', branch: '7.4', branchReleased: '2020-01-01' };
  assert.equal(fixByLastNumber({ fixed: ['7.4.3', '15SU5'] }, inBranch), null);
  assert.equal(fixVerdict({ fixed: ['7.4.3'], uncertain_from: null, status: 'confirmed' }, { ...inBranch, installed: '7.4.2.1' }, '2026-12-26T10:00:00Z').verdict, 'affected');
  // What was written: the exact number, else the label in the vendor's own numbering, else what the NVD reads.
  assert.deepEqual([
    writtenVersion({ label: '15', cpe_version: null, installed: 'X15.5.19' }), writtenVersion({ label: '15SU3', cpe_version: '15.0.1', installed: '15.0.1.13900-52' }),
    writtenVersion({ label: '15SU4', cpe_version: '15.0' }), writtenVersion({ label: '15', cpe_version: '15su4' }), writtenVersion({ label: null, cpe_version: null }),
  ], ['X15.5.19', '15.0.1.13900-52', '15SU4', '15su4', null]);
}

// The catalog keeps the recent branches of a product: an older version belongs to none of them.
function testVersionOutsideTheCatalog() {
  const outside = (installed: string, ...fixed: string[]) => branchWithoutFix({ fixed }, { installed, branch: null, branchReleased: null });
  const newer = { newer: true, above: null };
  // CVE-2022-31107: Grafana 11 came out long after 9.0.3.
  for (const installed of ['11.0', '11.0.5', '9.1', '9.1.0-beta1']) assert.deepEqual(outside(installed, '8.4.10', '8.5.9', '9.0.3'), newer, installed);
  assert.deepEqual(outside('11.0', '12.4.15', '13.0.2'), { newer: false, above: '12.4.15' });
  assert.deepEqual(outside('11.5', '10.4.9', '12.4.15'), { newer: false, above: '12.4.15' }, 'between two fixes');
  // The branch of a fix, whatever the last number, or a number that names no branch.
  for (const installed of ['9.0', '9.0.2', '9.0.4', '9', '11', '14SU3', '11.0SU2', 'latest']) assert.deepEqual(outside(installed, '8.4.10', '9.0.3'), { newer: false, above: null }, installed);
}

function testWhatIsNoError() {
  const document = JSON.parse(TEXT);
  const entry = { ...document.fixes[1], product: 'something-new', status: 'on_hold', method: 'telepathy', extra: { a: 1 } };
  const [read] = parseFeed(JSON.stringify({ ...document, hello: 1, recognition: 'whatever', fixes: [entry] })).fixes;
  assert.deepEqual([read.product, read.status, read.method, 'extra' in read], ['something-new', 'on_hold', 'telepathy', false]);
  assert.equal(fixVerdict(read, { installed: '13.2.1', branch: '13.2', branchReleased: null }, document.generated_at).verdict, 'to_confirm', 'an unknown status is to confirm');
}

function testBranchOfATypedVersion() {
  const keys = ['12.4', '13', '13.2', '13.20', '2022-R2'];
  assert.deepEqual(['13.2.1', 'v13.2.1-rc.1', '13.20.4', '13.7.0', '13', '9.1', 'latest', '2:13.2.1', null].map((v) => branchOf(v, keys)),
    ['13.2', '13.2', '13.20', '13', '13', null, null, null, null]);
}

function testDays() {
  assert.deepEqual(['2026-12-25', '2026-12-25T23:30:00-02:00', '2026-12-25T10:00:00Z', '2026-12', '2026-12-25T10:00:00', '2026-02-31', '', null].map(dayOf),
    ['2026-12-25', '2026-12-26', '2026-12-25', null, null, null, null, null]);
}

function testPassageAsShown() {
  const shown: Array<[string, string]> = [
    ['<li><a href="https://vendor.example/45776">#45776</a> CVE-2025-5416 Information <code>admin/api</code></li>', '#45776 CVE-2025-5416 Information admin/api'],
    ['* [**CVE-2026-47262**](https://vendor.example/a) and [[GH-1](https://vendor.example/1)]', '* **CVE-2026-47262** and [GH-1]'],
    ['Fix [overflow](https://vendor.example/a_(b)) ![logo](x.png "Logo") [empty]()', 'Fix overflow logo empty'],
    ['Cut in its link [CVE-2026-1](https://vendor.example/secu', 'Cut in its link CVE-2026-1'],
    ['a < b, <version>, versions <13.2.9 and [server] stay', 'a < b, <version>, versions <13.2.9 and [server] stay'],
    ['<IMG src=x onerror=alert(1)>Fix &lt;b&gt;', 'Fix &lt;b&gt;'],
  ];
  for (const [quote, text] of shown) assert.equal(plainPassage(quote), text);
  const started = Date.now();
  for (const mark of ['[', '<a ', '[a](', '![', '<a href="']) plainPassage(mark.repeat(500));
  assert.ok(Date.now() - started < 200, 'a passage of marks never closed is read at once');
}

const tests: Array<[string, () => void]> = [
  ['the passage as shown', testPassageAsShown],
  ['one valid signature of the exact bytes', testSignature],
  ['the verdicts of the example', testExampleVerdicts],
  ['a malformed entry refuses the file', testMalformedEntryRefusesTheFile],
  ['a vendor\'s own numbering', testVendorNumbering],
  ['the last number decides', testLastNumber],
  ['a version outside the catalog', testVersionOutsideTheCatalog],
  ['what is no error', testWhatIsNoError],
  ['the branch of a version typed by hand', testBranchOfATypedVersion],
  ['days', testDays],
];
const failures: string[] = [];
for (const [label, test] of tests) {
  try { test(); } catch (err) { failures.push(`${label}: ${(err as Error).message}`); }
}
if (failures.length) {
  console.error(`kadratis feed format: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('kadratis feed format: ok');
