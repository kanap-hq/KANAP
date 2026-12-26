// @database-spec
import 'dotenv/config';
import { generateKeyPairSync, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { DataSource, QueryRunner } from 'typeorm';
import { feedReadStates } from '../../installation/feeds-installation-status';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../../notifications/notifications.constants';
import { NotificationsService } from '../../notifications/notifications.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { asset, installed, one, technology, version } from '../../technologies/__tests__/technologies.fixtures';
import { TechnologyReachService } from '../../technologies/technology-reach.service';
import { KADRATIS_FEED_KEYS } from '../kadratis-feed-keys';
import { defaultKadratisRuntime, KadratisFeedService, type KadratisRuntime } from '../kadratis-feed.service';
import { vendorFixesByRow } from '../vendor-fixes';
import { VulnerabilitiesService, vulnerabilityFeedSources } from '../vulnerabilities.service';
import { VulnerabilityMatchService } from '../vulnerability-match.service';
import { VulnerabilityNotificationsService } from '../vulnerability-notifications.service';

// The Kadratis advisories feed (lot V5b of 26.12.5) against a real database, in transactions rolled
// back at the end: the file accepted or refused, its data kept, its state on the External feeds page;
// its rows beside those of the NVD, its withdrawals, its detail; no e-mail for a row it alone keeps.
// Two tenants on the matching: the other one's rows are never touched.

const [NEW, KNOWN, GONE] = ['CVE-2098-10001', 'CVE-2098-10002', 'CVE-2098-10003'];
const PRODUCT = 'a:kanapspec:vendorfix';
const current = generateKeyPairSync('ed25519');
const backup = generateKeyPairSync('ed25519');
const stranger = generateKeyPairSync('ed25519');
const pem = (pair: typeof current) => pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const KEYS = [pem(current), pem(backup)];

const matcher = new VulnerabilityMatchService();
const service = new VulnerabilitiesService(new TechnologyReachService(), matcher, { log: async () => undefined } as any);

const entry = (cve: string, patch: Record<string, unknown> = {}) => ({
  cve, product: 'grafana', fixed: ['12.4.18', '13.1.13', '13.2.9'], status: 'confirmed', method: 'release_notes', added_at: '2026-12-26T10:00:00Z',
  source_url: 'https://github.com/grafana/grafana/releases/tag/v13.2.9', quote: `<b>Fix</b> ${cve}`, ...patch,
});
const file = (fixes: unknown[], patch: Record<string, unknown> = {}) =>
  gzipSync(JSON.stringify({ format: 1, generated_at: '2026-12-26T10:00:00Z', fixes, recognition: [], ...patch }));
const signature = (bytes: Buffer, by = current) => `${sign(null, bytes, by.privateKey).toString('base64')}\n`;

/** A host that serves these bytes and this signature. */
function runtime(bytes: Buffer, sig: string = signature(bytes), patch: Partial<KadratisRuntime> = {}, headers: Record<string, string> = {}): KadratisRuntime {
  return {
    fetch: (async (url: string) => {
      assert.ok(['https://mirror.example/feed/feed.json.gz', 'https://mirror.example/feed/feed.json.gz.sig'].includes(String(url)), String(url));
      return new Response(String(url).endsWith('.sig') ? sig : new Uint8Array(bytes), { headers });
    }) as unknown as typeof fetch,
    baseUrl: 'https://mirror.example/feed', userAgent: 'spec', keys: KEYS, ...patch,
  };
}

/** The pool a run uses, on the transaction of the spec. */
const feedOn = (runner: QueryRunner) => new KadratisFeedService({
  query: (sql: string, params?: unknown[]) => runner.query(sql, params),
  transaction: (fn: any) => runner.manager.transaction(fn),
} as unknown as DataSource);
const held = async (runner: QueryRunner): Promise<string[]> =>
  (await runner.query(`SELECT cve_id FROM vulnerability_vendor_fixes ORDER BY cve_id`)).map((row: any) => row.cve_id);
const sourceRow = async (runner: QueryRunner) => (await runner.query(
  `SELECT last_success_at, last_error, cursor FROM vulnerability_feed_sources WHERE source = 'kadratis'`))[0];

/** Ships the keys for the time of `fn`: the source exists only then. */
async function withKeys(fn: () => Promise<void>): Promise<void> {
  const keys = KADRATIS_FEED_KEYS as string[];
  const shipped = keys.splice(0, keys.length, ...KEYS);
  try { await fn(); } finally { keys.splice(0, keys.length, ...shipped); }
}

async function testRefusals() {
  await inRolledBackTransaction(async (runner) => {
    const feed = feedOn(runner);
    const good = file([entry(NEW), entry(KNOWN)]);
    assert.deepEqual(await feed.collect(runtime(good)), { status: 'updated', fixes: 2 });
    assert.deepEqual(await held(runner), [NEW, KNOWN]);
    assert.equal((await feed.collect(runtime(good))).status, 'not_modified', 'the same date is no error');

    const later = { generated_at: '2026-12-27T10:00:00Z' };
    const next = file([entry(GONE)], later);
    const refusals: Array<[string, KadratisRuntime, RegExp]> = [
      ['older', runtime(file([entry(GONE)], { generated_at: '2026-12-26T09:59:59Z' })), /older than the one held/],
      ['format 2', runtime(file([entry(GONE)], { ...later, format: 2 })), /Format 2/],
      ['malformed entry', runtime(file([entry(GONE), entry(KNOWN, { fixed: [] })], later)), /CVE-2098-10002 \(grafana\) is malformed \(fixed\)/],
      ['truncated', runtime(next.subarray(0, next.length - 20)), /truncated or corrupt/],
      ['too large', runtime(next, undefined, { maxDownload: 50 }), /larger than 50 bytes/],
      ['too large once decompressed', runtime(next, undefined, { maxInflated: 100 }), /once decompressed/],
      ['re-encoded by a mirror', runtime(next, undefined, {}, { 'content-encoding': 'gzip' }), /Content-Encoding/],
      ['not found', { ...runtime(next), fetch: (async () => new Response('', { status: 404 })) as unknown as typeof fetch }, /HTTP 404/],
    ];
    for (const [label, run, reason] of refusals) {
      const summary = await feed.collect(run);
      assert.match(summary.error ?? '', reason, label);
      assert.deepEqual(await held(runner), [NEW, KNOWN], `${label}: the data stays`);
      const row = await sourceRow(runner);
      assert.match(row.last_error, reason, `${label}: the reason is kept`);
      assert.equal(row.cursor.generated_at, '2026-12-26T10:00:00Z', label);
    }

    // The backup key signs as well as the current one; what the file no longer lists goes.
    assert.equal((await feed.collect(runtime(next, signature(next, backup)))).status, 'updated');
    assert.deepEqual(await held(runner), [GONE]);
    assert.deepEqual([(await sourceRow(runner)).last_error, (await sourceRow(runner)).cursor], [null, { generated_at: '2026-12-27T10:00:00Z' }]);
  });
}

async function testSignatureMismatch() {
  await inRolledBackTransaction(async (runner) => {
    const feed = feedOn(runner);
    const good = file([entry(NEW)]);
    await feed.collect(runtime(good));
    // The host still serves the previous signature: nothing to say the first time.
    const next = file([entry(KNOWN)], { generated_at: '2026-12-27T10:00:00Z' });
    assert.equal((await feed.collect(runtime(next, signature(good)))).status, 'refused');
    assert.deepEqual([(await sourceRow(runner)).last_error, await held(runner)], [null, [NEW]]);
    assert.equal((await feed.collect(runtime(next, signature(next, stranger)))).status, 'refused');
    assert.match((await sourceRow(runner)).last_error, /signature does not match/, 'twice in a row is said');
    assert.deepEqual(await held(runner), [NEW]);
    // The right one arrives: the count starts again.
    assert.equal((await feed.collect(runtime(next))).status, 'updated');
    await feed.collect(runtime(good, signature(next)));
    assert.equal((await sourceRow(runner)).last_error, null);
  });
}

async function testStateOfTheSource() {
  await inRolledBackTransaction(async (runner) => {
    // No key: neither read nor shown.
    const feed = feedOn(runner);
    const never = { ...defaultKadratisRuntime(), keys: [], fetch: (async () => { throw new Error('read'); }) as unknown as typeof fetch };
    assert.deepEqual(await feed.collect(never), { status: 'disabled', fixes: 0 });
    assert.equal(await sourceRow(runner), undefined);
    assert.ok(!('kadratis' in await feedReadStates(runner.manager)) || KADRATIS_FEED_KEYS.length > 0);

    await withKeys(async () => {
      const at = (hours: number) => `${new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 19)}Z`;
      // The robot stopped 48 hours ago: the reads succeed, the file ages.
      const old = at(48);
      await feed.collect(runtime(file([entry(NEW)], { generated_at: old })));
      let state = (await feedReadStates(runner.manager)).kadratis!;
      assert.deepEqual([state.generated_at, state.stale, state.last_error, state.last_success_at != null], [old, true, null, true]);
      const fresh = at(2);
      await feed.collect(runtime(file([entry(NEW)], { generated_at: fresh })));
      state = (await feedReadStates(runner.manager)).kadratis!;
      assert.deepEqual([state.generated_at, state.stale], [fresh, false]);
      const listed = (await vulnerabilityFeedSources(runner.manager)).find((item) => item.source === 'kadratis')!;
      assert.deepEqual([listed.generated_at, listed.failing], [fresh, false]);
      await runner.query(`UPDATE vulnerability_feed_sources SET last_success_at = now() - interval '6 hours' WHERE source = 'kadratis'`);
      await feed.collect(runtime(file([entry(NEW)], { format: 2 })));
      state = (await feedReadStates(runner.manager)).kadratis!;
      assert.match(state.last_error ?? '', /Format 2/);
      assert.equal(state.generated_at, fresh, 'the age stays that of the file held');
    });
  });
}

/** Grafana from the catalog, one version on a server, one IT owner who reads the infrastructure. */
async function seed(runner: QueryRunner, tag: string, label: string, catalogKey: string | null = 'grafana') {
  const tenantId = await seedTenant(runner, tag);
  const tech = await technology(runner, tenantId, 1, `Grafana ${tag}`);
  await runner.query(`UPDATE technologies SET cpe_products = ARRAY['${PRODUCT}'], catalog_key = $2 WHERE id = $1`, [tech, catalogKey]);
  const v = await version(runner, tenantId, tech, label);
  await installed(runner, tenantId, await asset(runner, tenantId, `SRV ${tag}`), tech, v);
  const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, `Role ${tag}`]);
  await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'infrastructure', 'reader')`, [tenantId, role]);
  const user = await one(runner,
    `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status) VALUES ($1, $2, 'Ana', 'Spec', $3, 'enabled') RETURNING id`,
    [tenantId, role, `ana.${tenantId.slice(0, 8)}@example.invalid`]);
  await runner.query(`INSERT INTO technology_owners (tenant_id, technology_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [tenantId, tech, user]);
  return { tenantId, tech, v };
}

/** The NVD names every version of the product. */
async function nvd(runner: QueryRunner, id: string, end: string | null = null) {
  await runner.query(
    `INSERT INTO vulnerability_cves (cve_id, summary, cvss_score, severity, cvss_version, published_at, nvd_status, cisa_kev)
     VALUES ($1, 'Spec flaw', 9.8, 'critical', '3.1', now() - interval '2 days', 'Analyzed', true)
     ON CONFLICT (cve_id) DO UPDATE SET summary = EXCLUDED.summary, severity = EXCLUDED.severity, published_at = EXCLUDED.published_at, nvd_status = EXCLUDED.nvd_status, cisa_kev = true`, [id]);
  await runner.query(
    `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, version_end, end_including, vulnerable)
     VALUES ($1, $2, 'cpe:2.3:' || $2 || ':*:*:*:*:*:*:*:*', $3, CASE WHEN $3::text IS NULL THEN NULL ELSE false END, true)`, [id, PRODUCT, end]);
}

const rowsOf = async (runner: QueryRunner, tenantId: string) => (await runner.query(
  `SELECT cve_id, match_basis, match_sources, verdict_source, verdict_fixed_version FROM technology_vulnerabilities WHERE tenant_id = $1 AND matching ORDER BY cve_id`,
  [tenantId])).map((r: any) => [r.cve_id, r.match_basis, r.match_sources, r.verdict_source, r.verdict_fixed_version]);

async function testMatching() {
  await inRolledBackTransaction(async (runner) => {
    const feed = feedOn(runner);
    await nvd(runner, KNOWN);
    const s = await seed(runner, 'feed-old', '13.2.1');
    const patched = await seed(runner, 'feed-patched', '13.2.9');
    const typed = await seed(runner, 'feed-typed', '13.2.1', null);
    const match = async (tenantId: string) => { await setTenant(runner, tenantId); return matcher.matchTenant(runner.manager, tenantId); };
    await match(s.tenantId);
    assert.deepEqual(await rowsOf(runner, s.tenantId), [[KNOWN, 'version_in_range', ['nvd'], 'nvd', null]]);

    // NEW: neither the NVD nor CVE.org knows it yet. GONE and KNOWN: clarified by the vendor.
    await feed.collect(runtime(file([entry(NEW), entry(KNOWN), entry(GONE, { product: 'nothing-known' })])));
    await match(s.tenantId);
    assert.deepEqual(await rowsOf(runner, s.tenantId), [
      [NEW, 'version_in_range', ['kadratis'], 'kadratis', '13.2.9'],
      [KNOWN, 'version_in_range', ['nvd', 'kadratis'], 'kadratis', '13.2.9'],
    ]);
    // Fixed for the vendor: the NVD still keeps KNOWN, so it stays, to confirm; NEW does not appear.
    await match(patched.tenantId);
    assert.deepEqual(await rowsOf(runner, patched.tenantId), [[KNOWN, 'sources_disagree', ['nvd'], 'nvd', null]]);
    // Typed by hand, outside the catalog: the feed says nothing of it.
    await match(typed.tenantId);
    assert.deepEqual(await rowsOf(runner, typed.tenantId), [[KNOWN, 'version_in_range', ['nvd'], 'nvd', null]]);

    // The detail, the filter, the export and the assistant, in the tenant that has the row.
    await setTenant(runner, s.tenantId);
    const opts = { manager: runner.manager, tenantId: s.tenantId };
    const detail: any = await service.detail(NEW, opts, {});
    const [match0] = detail.technologies[0].versions[0].matches;
    assert.deepEqual([match0.source, match0.fixed_version, match0.next_fixed_version, match0.fixed_versions, match0.source_url, match0.quote], [
      'kadratis', '13.2.9', null, ['12.4.18', '13.1.13', '13.2.9'], 'https://github.com/grafana/grafana/releases/tag/v13.2.9', `Fix ${NEW}`]);
    assert.equal((await runner.query(`SELECT quote FROM vulnerability_vendor_fixes WHERE cve_id = $1`, [NEW]))[0].quote, `<b>Fix</b> ${NEW}`, 'stored as the file gives it');
    const bySource = async (values: string[]) => (await service.list({ filters: JSON.stringify({ source: { filterType: 'set', values } }) }, opts, {})).items.map((i: any) => i.cve_id).sort();
    assert.deepEqual([await bySource(['kadratis']), await bySource(['nvd']), await bySource(['both'])], [[NEW, KNOWN], [KNOWN], []]);
    assert.equal((await service.list({ source: 'kadratis' }, opts, {})).total, 2);
    const csv = String((await service.exportCsv({}, 'en', opts, {})).content);
    assert.match(csv, /NVD, Kadratis/);
    assert.deepEqual(Array.from((await vendorFixesByRow(runner.manager, s.tenantId, NEW)).values()).map((fix) => fix.fixed_version), ['13.2.9']);
    assert.equal((await vendorFixesByRow(runner.manager, typed.tenantId, KNOWN)).size, 0);

    // Withdrawn from the feed: NEW goes, KNOWN stays with the NVD. The other tenant is untouched.
    await feed.collect(runtime(file([], { generated_at: '2026-12-27T10:00:00Z' })));
    await match(s.tenantId);
    assert.deepEqual(await rowsOf(runner, s.tenantId), [[KNOWN, 'version_in_range', ['nvd'], 'nvd', null]]);
    await setTenant(runner, patched.tenantId);
    assert.deepEqual(await rowsOf(runner, patched.tenantId), [[KNOWN, 'sources_disagree', ['nvd'], 'nvd', null]]);
  });
}

/** A branch the entry names no fix in: older, the version is to confirm; newer, the feed alone creates no row. */
async function testBranchWithoutFix() {
  await inRolledBackTransaction(async (runner) => {
    const feed = feedOn(runner);
    const old = await seed(runner, 'feed-older', '13.0.4');
    const s = await seed(runner, 'feed-newer', '13.2.1');
    // A link that names no version, on a technology whose only version is in the newer branch.
    await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV without version'), s.tech, null);
    const match = async (tenantId: string) => { await setTenant(runner, tenantId); return matcher.matchTenant(runner.manager, tenantId); };
    await feed.collect(runtime(file([entry(NEW), entry(KNOWN), entry(GONE)])));
    await match(s.tenantId);
    assert.equal((await rowsOf(runner, s.tenantId)).length, 6, 'three CVE, on 13.2.1 and on the link without version');
    await runner.query(`UPDATE technology_vulnerabilities SET state = 'handled' WHERE tenant_id = $1 AND cve_id = $2`, [s.tenantId, GONE]);
    await nvd(runner, KNOWN);

    // The next file leaves the 13.2 branch open.
    const open = { fixed: ['13.1.13'], uncertain_from: '13.2' };
    await feed.collect(runtime(file([entry(NEW, open), entry(KNOWN, open), entry(GONE, open)], { generated_at: '2026-12-27T10:00:00Z' })));
    await match(s.tenantId);
    assert.deepEqual((await rowsOf(runner, s.tenantId)).sort((a: any, b: any) => a[1].localeCompare(b[1])), [
      [KNOWN, 'version_in_range', ['nvd', 'kadratis'], 'nvd', null],
      [KNOWN, 'version_unknown', ['nvd', 'kadratis'], 'nvd', null],
    ], 'the row of the NVD stays; the feed alone keeps none');
    assert.deepEqual((await runner.query(`SELECT cve_id, matching, state FROM technology_vulnerabilities WHERE tenant_id = $1 AND cve_id <> $2 ORDER BY 1, 2`, [s.tenantId, KNOWN])), [
      { cve_id: GONE, matching: false, state: 'handled' }, { cve_id: GONE, matching: false, state: 'handled' },
    ], 'a row nobody handled goes, a handled one stays as a trace');

    // Older: to confirm, with the first fix above it.
    await match(old.tenantId);
    assert.deepEqual(await rowsOf(runner, old.tenantId), [NEW, KNOWN, GONE].map((id) => (
      id === KNOWN ? [KNOWN, 'version_in_range', ['nvd', 'kadratis'], 'nvd', null] : [id, 'version_not_comparable', ['kadratis'], 'kadratis', '13.1.13'])));
    const detail: any = await service.detail(NEW, { manager: runner.manager, tenantId: old.tenantId }, {});
    const [match0] = detail.technologies[0].versions[0].matches;
    assert.deepEqual([match0.fixed_version, match0.next_fixed_version, match0.fixed_versions], [null, '13.1.13', ['13.1.13']]);
  });
}

async function testRejectedCve() {
  await inRolledBackTransaction(async (runner) => {
    await runner.query(`INSERT INTO vulnerability_cve_records (cve_id, state, assigner) VALUES ($1, 'rejected', 'spec')`, [NEW]);
    await runner.query(`INSERT INTO vulnerability_cves (cve_id, nvd_status) VALUES ($1, 'Rejected')`, [KNOWN]);
    await feedOn(runner).collect(runtime(file([entry(NEW), entry(KNOWN)])));
    const s = await seed(runner, 'feed-rejected', '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    assert.deepEqual(await rowsOf(runner, s.tenantId), []);
  });
}

async function testNoEmailForTheFeedAlone() {
  await inRolledBackTransaction(async (runner) => {
    const preferences = { getForUser: async () => ({ ...DEFAULT_NOTIFICATION_PREFERENCES, emails_enabled: true }) };
    const notifier = new VulnerabilityNotificationsService(new NotificationsService(undefined as any, undefined as any, undefined as any, preferences as any));
    // A product matched before the run, so that a new row of the NVD is announced: the check below bites.
    await nvd(runner, GONE);
    const s = await seed(runner, 'feed-mail', '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    await runner.query(`UPDATE technology_vulnerabilities SET detected_at = now() - interval '9 days', updated_at = now() - interval '9 days', verdict_at = now() - interval '9 days' WHERE tenant_id = $1`, [s.tenantId]);
    const since = new Date((await runner.query(`SELECT now() AS t`))[0].t).toISOString();

    // Critical, exploited, published two days ago, on a known product: every way of announcing it is open.
    await runner.query(
      `INSERT INTO vulnerability_cves (cve_id, summary, cvss_score, severity, cvss_version, published_at, nvd_status, cisa_kev, kev_added_at)
       VALUES ($1, 'Spec flaw', 9.8, 'critical', '3.1', now() - interval '2 days', 'Analyzed', true, current_date)`, [NEW]);
    await feedOn(runner).collect(runtime(file([entry(NEW)])));
    await matcher.matchTenant(runner.manager, s.tenantId);
    assert.equal((await rowsOf(runner, s.tenantId)).length, 2);
    const mails = async () => [
      ...await notifier.candidates(runner.manager, s.tenantId, since, [{ cveId: NEW, before: null }]),
      ...await notifier.owedExploitedCandidates(runner.manager, s.tenantId, since),
      ...await notifier.nowExploitedCandidates(runner.manager, s.tenantId, [NEW]),
    ].map((candidate) => candidate.item.cveId);
    assert.deepEqual(await mails(), [], 'brought by the feed alone: no e-mail');
    // A later run sees the same row as old: still nothing, by the severity raised either.
    await runner.query(`UPDATE technology_vulnerabilities SET detected_at = now() - interval '1 day' WHERE tenant_id = $1 AND cve_id = $2`, [s.tenantId, NEW]);
    assert.deepEqual(await mails(), []);
    // The NVD names the product in turn: the usual rules apply again.
    await nvd(runner, NEW);
    await matcher.matchTenant(runner.manager, s.tenantId);
    assert.deepEqual(new Set(await mails()), new Set([NEW]));
  });
}

const specs: Array<[string, () => Promise<void>]> = [
  ['a refused file changes nothing and says why', testRefusals],
  ['a signature that does not match yet', testSignatureMismatch],
  ['the state of the source', testStateOfTheSource],
  ['the feed adds, clarifies and withdraws', testMatching],
  ['a branch without a fix', testBranchWithoutFix],
  ['a rejected CVE', testRejectedCve],
  ['no e-mail for the feed alone', testNoEmailForTheFeedAlone],
];
void runSpecs('kadratis feed', specs);
