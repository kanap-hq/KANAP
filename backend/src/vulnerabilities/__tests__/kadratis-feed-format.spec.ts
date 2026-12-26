import * as assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { assertSigned, branchOf, dayOf, FeedRefused, FeedSignatureRefused, fixVerdict, parseFeed, type FixVerdict } from '../kadratis-feed-format';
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
    { cve: 'cve-2026-0002' }, { product: 'Grafana' }, { fixed: [] }, { fixed: ['v13.2.9'] }, { fixed: ['13.2.9', '13.1.4'] }, { fixed: ['13.2', '13.2.0'] },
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
