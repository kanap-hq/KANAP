// @database-spec
import 'dotenv/config';
import { generateKeyPairSync, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { DataSource, QueryRunner } from 'typeorm';
import { Features } from '../../config/features';
import { feedReadStates } from '../../installation/feeds-installation-status';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../../notifications/notifications.constants';
import { NotificationsService } from '../../notifications/notifications.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { asset, installed, one, technology, version } from '../../technologies/__tests__/technologies.fixtures';
import { TechnologyReachService } from '../../technologies/technology-reach.service';
import { KADRATIS_FEED_KEYS } from '../kadratis-feed-keys';
import { defaultKadratisRuntime, KadratisFeedService, type KadratisRuntime } from '../kadratis-feed.service';
import { vendorFixesByRow } from '../vendor-fixes';
import { NvdFeedService } from '../nvd-feed.service';
import { VulnerabilitiesService, vulnerabilityFeedSources } from '../vulnerabilities.service';
import { closeMail } from '../vulnerability-mail-log';
import { VulnerabilityMatchService } from '../vulnerability-match.service';
import { VulnerabilityNotificationsService } from '../vulnerability-notifications.service';

// The Kadratis advisories feed (lot V5b of 26.12.5) against a real database, in transactions rolled
// back at the end: the file accepted or refused, its data kept, its state on the External feeds page;
// its rows beside those of the NVD, its withdrawals, its detail; its e-mails, each version told once.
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
  cve, product: 'grafana', fixed: ['12.4.18', '13.1.13', '13.2.9'], status: 'confirmed', method: 'release_notes', added_at: '2026-12-25T10:00:00Z',
  source_url: 'https://github.com/grafana/grafana/releases/tag/v13.2.9', quote: `<b>Fix</b> ${cve}`, ...patch,
});
const file = (fixes: unknown[], patch: Record<string, unknown> = {}) =>
  gzipSync(JSON.stringify({ format: 1, generated_at: '2026-12-25T10:00:00Z', fixes, recognition: [], ...patch }));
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

    const later = { generated_at: '2026-12-26T10:00:00Z' };
    const next = file([entry(GONE)], later);
    const refusals: Array<[string, KadratisRuntime, RegExp]> = [
      ['older', runtime(file([entry(GONE)], { generated_at: '2026-12-25T09:59:59Z' })), /older than the one held/],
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
      assert.equal(row.cursor.generated_at, '2026-12-25T10:00:00Z', label);
    }

    // The backup key signs as well as the current one; what the file no longer lists goes.
    assert.equal((await feed.collect(runtime(next, signature(next, backup)))).status, 'updated');
    assert.deepEqual(await held(runner), [GONE]);
    const { last_error, cursor: { read_at, ...cursor } } = await sourceRow(runner);
    assert.deepEqual([last_error, cursor], [null, { generated_at: '2026-12-26T10:00:00Z', first_generated_at: '2026-12-25T10:00:00Z', previous_generated_at: '2026-12-25T10:00:00Z' }]);
    // The same file again: when it was first read does not move.
    assert.equal((await feed.collect(runtime(next, signature(next, backup)))).status, 'not_modified');
    assert.deepEqual((await sourceRow(runner)).cursor, { ...cursor, read_at });
  });
}

async function testSignatureMismatch() {
  await inRolledBackTransaction(async (runner) => {
    const feed = feedOn(runner);
    const good = file([entry(NEW)]);
    await feed.collect(runtime(good));
    // The host still serves the previous signature: nothing to say the first time.
    const next = file([entry(KNOWN)], { generated_at: '2026-12-26T10:00:00Z' });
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

/** Two CVE published alike share one verdict on a version with several numbers: not when the feed names one of them. */
async function testAlikeButForAFix() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, KNOWN);
    await nvd(runner, GONE);
    const s = await seed(runner, 'feed-alike', '13.2');
    const second = await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV second'), s.tech, s.v);
    await runner.query(`UPDATE asset_technologies SET installed_version = CASE WHEN id = $2 THEN '13.2.2' ELSE '13.2.1' END WHERE tenant_id = $1`, [s.tenantId, second]);
    await feedOn(runner).collect(runtime(file([entry(KNOWN)])));
    await setTenant(runner, s.tenantId);
    await matcher.matchTenant(runner.manager, s.tenantId);
    assert.deepEqual(new Map((await rowsOf(runner, s.tenantId)).map(([id, ...row]: unknown[]) => [id, row])), new Map([
      [KNOWN, ['version_in_range', ['nvd', 'kadratis'], 'kadratis', '13.2.9']],
      [GONE, ['version_in_range', ['nvd'], 'nvd', null]],
    ]));
  });
}

/** A version nothing uses counts what its row would say once used, and each fix once, whatever the slices. */
async function testPublishedUnused() {
  await inRolledBackTransaction(async (runner) => {
    const feed = feedOn(runner);
    await nvd(runner, KNOWN);
    const s = await seed(runner, 'feed-unused', '13.2.9');
    const older = await version(runner, s.tenantId, s.tech, '13.2.1');
    // Several slices (a first one takes 100 rows), with CVE both sources name and CVE of the feed alone.
    const ids = Array.from({ length: 250 }, (_, n) => `CVE-2097-${80_000 + n}`);
    for (const id of ids.slice(0, 150)) await nvd(runner, id);
    await feed.collect(runtime(file([entry(KNOWN), ...ids.map((id) => entry(id))])));
    await setTenant(runner, s.tenantId);
    const opts = { manager: runner.manager, tenantId: s.tenantId };
    const { versions } = await service.publishedForUnused(s.tech, opts);
    assert.deepEqual(versions.map((row) => [row.label, row.total, row.open.critical, row.open.unknown]), [['13.2.1', 251, 151, 100]]);
    await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV later'), s.tech, older);
    await matcher.matchTenant(runner.manager, s.tenantId);
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_version_id = $2 AND matching`, [s.tenantId, older]);
    assert.equal(n, 251, 'the same count once it is used');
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
     VALUES ($1, 'Spec flaw', 9.8, 'critical', '3.1', now() - interval '2 days', 'Analyzed', false)
     ON CONFLICT (cve_id) DO UPDATE SET summary = EXCLUDED.summary, severity = EXCLUDED.severity, published_at = EXCLUDED.published_at, nvd_status = EXCLUDED.nvd_status`, [id]);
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
    await feed.collect(runtime(file([], { generated_at: '2026-12-26T10:00:00Z' })));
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
    await feed.collect(runtime(file([entry(NEW, open), entry(KNOWN, open), entry(GONE, open)], { generated_at: '2026-12-26T10:00:00Z' })));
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

async function testVendorNumbering() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'feed-numbering', '13.2.1');
    await feedOn(runner).collect(runtime(file([entry(NEW), entry(KNOWN, { fixed: ['15SU5'] })])));
    assert.deepEqual(await held(runner), [NEW, KNOWN].sort(), 'the file is read whole');
    await setTenant(runner, s.tenantId);
    await matcher.matchTenant(runner.manager, s.tenantId);
    assert.deepEqual(await rowsOf(runner, s.tenantId), [
      [NEW, 'version_in_range', ['kadratis'], 'kadratis', '13.2.9'],
      [KNOWN, 'version_not_comparable', ['kadratis'], 'kadratis', null],
    ]);
    const detail: any = await service.detail(KNOWN, { manager: runner.manager, tenantId: s.tenantId }, {});
    const [match] = detail.technologies[0].versions[0].matches;
    assert.deepEqual([match.fixed_version, match.next_fixed_version, match.fixed_versions], [null, null, ['15SU5']], 'the number is shown as the vendor writes it');
  });
}

/** Products whose versions the catalog does not list: the last number decides, link by link. */
async function testLastNumber() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'feed-last-number', '15', 'cisco-cucm');
    const links = ['15SU4', '15SU6', '15SU3a'];
    await runner.query(`UPDATE asset_technologies SET installed_version = $2 WHERE tenant_id = $1`, [s.tenantId, links[0]]);
    const add = async (label: string | null, number: string | null) => {
      const v = label ? await version(runner, s.tenantId, s.tech, label) : s.v;
      const link = await installed(runner, s.tenantId, await asset(runner, s.tenantId, `SRV ${label} ${number}`), s.tech, v);
      await runner.query(`UPDATE asset_technologies SET installed_version = $2 WHERE id = $1`, [link, number]);
    };
    for (const number of links.slice(1)) await add(null, number);
    await add('14SU3', null);
    await add('7.4', '7.4.2');
    const entries = [entry(NEW, { product: 'cisco-cucm', fixed: ['14SU6', '15SU5'] }), entry(KNOWN, { product: 'cisco-cucm', fixed: ['7.4.3'] })];
    await feedOn(runner).collect(runtime(file(entries)));
    await setTenant(runner, s.tenantId);
    await matcher.matchTenant(runner.manager, s.tenantId);
    const rows = await runner.query(
      `SELECT tv.cve_id, v.label, tv.match_basis, tv.verdict_fixed_version, tv.cleared_versions FROM technology_vulnerabilities tv JOIN technology_versions v ON v.id = tv.technology_version_id
        WHERE tv.tenant_id = $1 AND tv.matching ORDER BY tv.cve_id, v.label COLLATE "C"`, [s.tenantId]);
    assert.deepEqual(rows.map((r: any) => [r.cve_id, r.label, r.match_basis, r.verdict_fixed_version, r.cleared_versions]), [
      [NEW, '14SU3', 'version_in_range', '14SU6', []], [NEW, '15', 'version_in_range', '15SU5', ['15SU6']], [NEW, '7.4', 'version_not_comparable', null, []],
      [KNOWN, '14SU3', 'version_not_comparable', null, []], [KNOWN, '15', 'version_not_comparable', null, []], [KNOWN, '7.4', 'version_in_range', '7.4.3', []],
    ]);
    // The fix shown is the one that decided, on the panel and for the assistant.
    const fixes = async (cve: string) => {
      const detail: any = await service.detail(cve, { manager: runner.manager, tenantId: s.tenantId }, {});
      const shown = detail.technologies[0].versions.map((row: any) => [row.version_label, row.matches[0].fixed_version]);
      const told = Array.from((await vendorFixesByRow(runner.manager, s.tenantId, cve)).values()).map((fix) => fix.fixed_version);
      assert.deepEqual([...told].sort(), shown.map(([, fix]: any) => fix).sort());
      return Object.fromEntries(shown);
    };
    assert.deepEqual(await fixes(NEW), { 15: '15SU5', '14SU3': '14SU6', 7.4: null });
    assert.deepEqual(await fixes(KNOWN), { 15: null, '14SU3': null, 7.4: '7.4.3' });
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

const NOTIFIER = new VulnerabilityNotificationsService(new NotificationsService(undefined as any, undefined as any, undefined as any,
  { getForUser: async () => ({ ...DEFAULT_NOTIFICATION_PREFERENCES, emails_enabled: true }) } as any));
const now = async (runner: QueryRunner) => new Date((await runner.query(`SELECT now() AS t`))[0].t).toISOString();
const daysAgo = (days: number) => `${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19)}Z`;

/** What a run finds was written before it: its rows and its records move back a day. */
async function nextDay(runner: QueryRunner, tenantId: string) {
  await runner.query(
    `UPDATE technology_vulnerabilities SET detected_at = detected_at - interval '1 day', verdict_at = verdict_at - interval '1 day',
            newly_concerned_at = newly_concerned_at - interval '1 day', reopened_at = reopened_at - interval '1 day', state_changed_at = state_changed_at - interval '1 day',
            updated_at = updated_at - interval '1 day' WHERE tenant_id = $1`, [tenantId]);
  for (const table of ['technologies', 'asset_technologies', 'audit_log']) {
    await runner.query(`UPDATE ${table} SET created_at = created_at - interval '1 day' WHERE tenant_id = $1`, [tenantId]);
  }
  await runner.query(`UPDATE asset_technologies SET observed_at = observed_at - interval '1 day' WHERE tenant_id = $1`, [tenantId]);
  for (const [source, date] of [['nvd', 'completed_run_at'], ['kadratis', 'read_at']]) {
    await runner.query(
      `UPDATE vulnerability_feed_sources SET cursor = cursor || jsonb_build_object($2::text, (cursor->>$2)::timestamptz - interval '1 day')
        WHERE source = $1 AND cursor ? $2`, [source, date]);
  }
}

/** One run of the feed for a tenant: the file, the matching, the claim. Its e-mails as `CVE: versions`, one per line. */
async function run(runner: QueryRunner, tenantId: string, bytes: Buffer | null): Promise<string[]> {
  await setTenant(runner, tenantId);
  await nextDay(runner, tenantId);
  if (bytes) assert.equal((await feedOn(runner).collect(runtime(bytes))).error, undefined);
  const { rated } = await matcher.matchTenant(runner.manager, tenantId);
  const digests = await NOTIFIER.claim(runner.manager, tenantId, await now(runner), rated ?? []);
  await runner.query(
    `INSERT INTO vulnerability_feed_sources AS s (source, cursor) VALUES ('nvd', jsonb_build_object('completed_run_at', now()))
     ON CONFLICT (source) DO UPDATE SET cursor = s.cursor || EXCLUDED.cursor`);
  // The mail server accepts them.
  for (const { id } of digests) await closeMail(runner.manager, tenantId, id, 'sent');
  return digests.flatMap((digest) => [
    ...digest.items.map((item) => `${item.cveId}: ${item.versions.join(', ')}`),
    ...(digest.ruledOut ?? []).map((item) => `${item.cveId} ruled out`),
  ]);
}

/** A CVE the cache knows, published two days ago, that no source ties to the product yet. */
const described = (runner: QueryRunner, id: string, severity = 'critical', exploited = false, days = 2) => runner.query(
  `INSERT INTO vulnerability_cves (cve_id, summary, cvss_score, severity, cvss_version, published_at, nvd_status, cisa_kev)
   VALUES ($1, 'Spec flaw', 9.8, $2, '3.1', now() - make_interval(days => $4::int), 'Analyzed', $3)`, [id, severity, exploited, days]);
async function setNumber(runner: QueryRunner, tenantId: string, number: string | null) {
  await setTenant(runner, tenantId);
  await runner.query(`UPDATE asset_technologies SET installed_version = $2 WHERE tenant_id = $1`, [tenantId, number]);
}
const [FIRST, SECOND, THIRD, FOURTH] = [daysAgo(4), daysAgo(3), daysAgo(2), daysAgo(1)];
const added = (cve: string, at: string, patch: Record<string, unknown> = {}) => entry(cve, { added_at: at, ...patch });

/** Grafana 13.2 with 13.2.1 on the link, CVE-2026-142621: the publisher's bounds leave 13.2 out, then the feed names it. */
async function testOneEmailForGrafana() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, GONE);
    const s = await seed(runner, 'mail-grafana', '13.2');
    const other = await seed(runner, 'mail-other', '13.2');
    await setNumber(runner, s.tenantId, '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    await described(runner, NEW);
    await runner.query(
      `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, version_start, start_including, version_end, end_including, vulnerable)
       VALUES ($1, $2, 'cpe:2.3:' || $2 || ':*:*:*:*:*:*:*:*', '13.1.0', true, '13.1.13', false, true)`, [NEW, PRODUCT]);
    assert.deepEqual(await run(runner, s.tenantId, file([], { generated_at: FIRST })), [], 'first pass: 13.2.1 is not named');
    const withEntry = file([added(NEW, SECOND)], { generated_at: SECOND });
    assert.deepEqual(await run(runner, s.tenantId, withEntry), [`${NEW}: 13.2.1`], 'second pass: the feed names its fix');
    assert.deepEqual(await run(runner, s.tenantId, withEntry), []);
    // The NVD follows, then the server changes number and stays concerned: told already.
    await nvd(runner, NEW, '13.2.9');
    assert.deepEqual(await run(runner, s.tenantId, null), []);
    await setNumber(runner, s.tenantId, '13.2.3');
    assert.deepEqual(await run(runner, s.tenantId, null), []);
    // Updated to 13.2.9: ruled out, which sends nothing by itself.
    await setNumber(runner, s.tenantId, '13.2.9');
    assert.deepEqual(await run(runner, s.tenantId, null), []);
    assert.deepEqual((await rowsOf(runner, s.tenantId)).map((row: any) => row[0]), [GONE]);
    // The next e-mail says so, once.
    await described(runner, KNOWN);
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, SECOND), added(KNOWN, THIRD, { fixed: ['13.2.10'] })], { generated_at: THIRD })),
      [`${KNOWN}: 13.2.9`, `${NEW} ruled out`]);
    // The fix was incomplete: 13.2.9 is concerned for the first time.
    await runner.query(`UPDATE vulnerability_cve_matches SET version_end = '13.2.10' WHERE cve_id = $1`, [NEW]);
    const again = file([added(NEW, SECOND, { fixed: ['13.2.10'] }), added(KNOWN, THIRD, { fixed: ['13.2.10'] })], { generated_at: FOURTH });
    assert.deepEqual(await run(runner, s.tenantId, again), [`${NEW}: 13.2.9`]);
    assert.deepEqual(await run(runner, s.tenantId, again), []);
    // The other tenant is matched for the first time, on its own rows and claims.
    await setTenant(runner, other.tenantId);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE table_name = 'vulnerability_notifications' AND tenant_id = $1`, [other.tenantId]))[0].n, 0);
  });
}

/** Two servers of one version: the fix of one is not the fix of the other. */
async function testEachNumberOnce() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, GONE);
    const s = await seed(runner, 'mail-numbers', '13.2');
    await setNumber(runner, s.tenantId, '13.2.1');
    await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV patched'), s.tech, s.v);
    await runner.query(`UPDATE asset_technologies SET installed_version = '13.2.9' WHERE tenant_id = $1 AND installed_version IS NULL`, [s.tenantId]);
    await matcher.matchTenant(runner.manager, s.tenantId);
    await described(runner, NEW);
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, SECOND)], { generated_at: SECOND })), [`${NEW}: 13.2.1`], '13.2.9 has the fix');
    // The row is there: its cleared number becomes concerned.
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, SECOND, { fixed: ['13.2.10'] })], { generated_at: THIRD })), [`${NEW}: 13.2.9`]);
    // Withdrawn, then back: every version was told.
    await run(runner, s.tenantId, file([], { generated_at: FOURTH }));
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, SECOND, { fixed: ['13.2.10'] })], { generated_at: daysAgo(0) })), []);
  });
}

/** The first file accepted is history, whatever becomes of the run that read it; the next source still tells it once. */
async function testFirstFileIsSilent() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, GONE);
    const s = await seed(runner, 'mail-first', '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    for (const id of [NEW, KNOWN]) await described(runner, id);
    const first = file([added(NEW, daysAgo(5)), added(KNOWN, daysAgo(5))], { generated_at: FIRST });
    // A refused first read, then one whose run stops before the matching: neither uses up the silence.
    assert.equal((await feedOn(runner).collect(runtime(first, signature(first, stranger)))).status, 'refused');
    assert.equal((await feedOn(runner).collect(runtime(first))).status, 'updated');
    assert.deepEqual(await run(runner, s.tenantId, first), []);
    assert.equal((await rowsOf(runner, s.tenantId)).length, 3);
    // The NVD names one of them in turn: news then, once.
    await nvd(runner, NEW);
    assert.deepEqual(await run(runner, s.tenantId, null), [`${NEW}: 13.2.1`]);
    assert.deepEqual(await run(runner, s.tenantId, null), []);
  });
}

/** The days run from the entry, whose CVE may be older; a row another source keeps has its own date; a product new to the feed brings its past. */
async function testDaysOfAnEntry() {
  await inRolledBackTransaction(async (runner) => {
    const old = [11, 12, 13, 14, 15].map((n) => `CVE-2098-100${n}`);
    await nvd(runner, GONE);
    const s = await seed(runner, 'mail-days', '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    for (const id of old) await described(runner, id, 'critical', false, id === old[2] ? 200 : 170);
    await run(runner, s.tenantId, file([], { generated_at: daysAgo(60) }));
    // The product enters the feed with its past: only its recent CVE is told.
    await described(runner, NEW);
    const base = [added(old[0], daysAgo(40)), added(old[1], SECOND)];
    assert.deepEqual(await run(runner, s.tenantId, file([added(old[2], daysAgo(50)), ...base], { generated_at: SECOND })), [`${old[1]}: 13.2.1`],
      'an entry of the last 30 days, on a CVE 170 days old; not the entry of 40 days');
    await runner.query(`DELETE FROM vulnerability_vendor_fixes`);
    assert.deepEqual(await run(runner, s.tenantId, file([added(old[3], THIRD), added(NEW, THIRD)], { generated_at: THIRD })), [`${NEW}: 13.2.1`]);
    // Kept by the NVD too: its publication counts.
    await runner.query(`INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, vulnerable) VALUES ($1, $2, 'cpe:2.3:' || $2 || ':*:*:*:*:*:*:*:*', true)`, [old[4], PRODUCT]);
    assert.deepEqual(await run(runner, s.tenantId, file([added(old[3], THIRD), added(old[4], FOURTH)], { generated_at: FOURTH })), []);
  });
}

/** The settings of the workspace hold for the feed's rows; an exploited CVE always goes; one nobody has rated waits for its severity. */
async function testSettingsOnTheFeed() {
  await inRolledBackTransaction(async (runner) => {
    const [HIGH, KEV] = ['CVE-2098-10021', 'CVE-2098-10022'];
    const s = await seed(runner, 'mail-settings', '13.0.4');
    const set = (value: Record<string, unknown>) => runner.query(
      `UPDATE tenants SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{it_ops}', jsonb_build_object('vulnerabilities', $2::jsonb)) WHERE id = $1`, [s.tenantId, JSON.stringify(value)]);
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    await described(runner, HIGH, 'high');
    await described(runner, KEV, 'low', true);
    // To confirm: 13.0 is older than the first fixed branch.
    await set({ mail_to_confirm: false });
    assert.deepEqual(await run(runner, s.tenantId, file([added(HIGH, SECOND), added(KEV, SECOND)], { generated_at: SECOND })), [`${KEV}: 13.0.4`]);
    const fixed = { fixed: ['13.0.9'] };
    await set({ mail_min_severity: 'critical' });
    await described(runner, KNOWN, 'high');
    await described(runner, NEW);
    assert.deepEqual(await run(runner, s.tenantId, file([added(HIGH, SECOND), added(KNOWN, THIRD, fixed), added(NEW, THIRD, fixed)], { generated_at: THIRD })), [`${NEW}: 13.0.4`]);
    // Known to nobody but the feed: its row waits, and the publisher's record sends it.
    await set({});
    const last = file([added(NEW, THIRD, fixed), added(GONE, FOURTH, fixed)], { generated_at: FOURTH });
    assert.deepEqual(await run(runner, s.tenantId, last), []);
    await runner.query(
      `INSERT INTO vulnerability_cve_records (cve_id, state, assigner, severity, cvss_score, published_at, updated_at) VALUES ($1, 'published', 'spec', 'high', 8.1, now(), now())`, [GONE]);
    assert.deepEqual(await run(runner, s.tenantId, last), [`${GONE}: 13.0.4`]);
    assert.deepEqual(await run(runner, s.tenantId, last), []);
  });
}

/** A software inventory wrote the number: the entries of the feed held before are history, those of the next file are news. */
async function testInventoryNumber() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, KNOWN);
    const s = await seed(runner, 'mail-inventory', '13.2');
    await setNumber(runner, s.tenantId, '13.2.9');
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    await described(runner, NEW);
    await described(runner, GONE);
    await runner.query(`UPDATE vulnerability_cves SET fetched_at = now() - interval '9 days' WHERE cve_id = ANY($1::text[])`, [[NEW, GONE]]);
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, SECOND)], { generated_at: SECOND })), [], '13.2.9 has the fix');
    const wrote = async (number: string) => {
      const link = await installed(runner, s.tenantId, await asset(runner, s.tenantId, `SRV ${number}`), s.tech, await one(runner, `SELECT id FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2`, [s.tenantId, s.tech]));
      await runner.query(`UPDATE asset_technologies SET installed_version = $2, source = 'agent', source_ref = 'file', observed_at = clock_timestamp() WHERE id = $1`, [link, number]);
    };
    await wrote('13.2.1');
    assert.deepEqual(await run(runner, s.tenantId, null), [], 'the entry was held before the inventory');
    assert.ok((await rowsOf(runner, s.tenantId)).some((row: any) => row[0] === NEW), 'its row is on the screen');
    // Written in the feed before the inventory passed, read here after it.
    const both = [added(NEW, SECOND), added(GONE, THIRD)];
    await runner.query(`UPDATE asset_technologies SET observed_at = clock_timestamp() WHERE tenant_id = $1 AND source = 'agent'`, [s.tenantId]);
    assert.deepEqual(await run(runner, s.tenantId, file(both, { generated_at: FOURTH })), [`${GONE}: 13.2.1`]);
  });
}

/** Told before it was exploited, withdrawn when it became so, back on another number: one line, "now known to be exploited". */
async function testOwedOnAnotherNumber() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'mail-owed', '13.2');
    await setNumber(runner, s.tenantId, '13.2.1');
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    await described(runner, NEW);
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, SECOND)], { generated_at: SECOND })), [`${NEW}: 13.2.1`]);
    assert.deepEqual(await run(runner, s.tenantId, file([], { generated_at: THIRD })), []);
    await runner.query(`UPDATE vulnerability_cves SET cisa_kev = true, kev_added_at = current_date WHERE cve_id = $1`, [NEW]);
    assert.deepEqual(await NOTIFIER.claimNowExploited(runner.manager, s.tenantId, [NEW]), [], 'nothing while it is withdrawn');
    await setNumber(runner, s.tenantId, '13.2.3');
    await nextDay(runner, s.tenantId);
    await feedOn(runner).collect(runtime(file([added(NEW, SECOND)], { generated_at: FOURTH })));
    await matcher.matchTenant(runner.manager, s.tenantId);
    const claim = async () => (await NOTIFIER.claim(runner.manager, s.tenantId, await now(runner))).flatMap((digest) => digest.items);
    assert.deepEqual((await claim()).map((item) => [item.cveId, item.nowExploited, item.versions]), [[NEW, true, ['13.2.3']]]);
    assert.deepEqual(await claim(), [], 'once');
    assert.deepEqual(await NOTIFIER.claimNowExploited(runner.manager, s.tenantId, [NEW]), []);
  });
}

/** An e-mail from before the versions were kept told of every version its row had then. */
async function testEarlierEmails() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, NEW);
    const s = await seed(runner, 'mail-earlier', '13.2');
    await matcher.matchTenant(runner.manager, s.tenantId);
    const [{ user_id: user }] = await runner.query(`SELECT user_id FROM technology_owners WHERE tenant_id = $1`, [s.tenantId]);
    await runner.query(
      `INSERT INTO audit_log (tenant_id, table_name, record_id, action, after_json, source, source_ref, created_at)
       VALUES ($1, 'vulnerability_notifications', $2::uuid, 'create', jsonb_build_object('key', concat_ws(':', $3::text, $2::text, $4::text), 'recipient_user_id', $3::text, 'cve_id', $4::text, 'exploited', false), 'system', 'vulnerability-feed', now() - interval '3 days')`,
      [s.tenantId, s.tech, user, NEW]);
    // The row the update finds, gone since that e-mail, with a number entered since.
    await runner.query(`UPDATE technology_vulnerabilities SET newly_concerned_at = '-infinity', matching = false WHERE tenant_id = $1`, [s.tenantId]);
    await setNumber(runner, s.tenantId, '13.2.1');
    const raised = [{ cveId: NEW, before: 'low' }];
    const claim = async () => (await NOTIFIER.claim(runner.manager, s.tenantId, await now(runner), raised)).flatMap((digest) => digest.items.map((item) => item.versions));
    await nextDay(runner, s.tenantId);
    await matcher.matchTenant(runner.manager, s.tenantId);
    assert.deepEqual(await claim(), [], 'the update sends nothing again');
    // A version whose row came after that e-mail was not told.
    const later = await version(runner, s.tenantId, s.tech, '13.1');
    await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV later'), s.tech, later);
    await matcher.matchTenant(runner.manager, s.tenantId);
    await runner.query(`UPDATE technology_vulnerabilities SET detected_at = now() - interval '1 day' WHERE tenant_id = $1 AND technology_version_id = $2`, [s.tenantId, later]);
    assert.deepEqual(await claim(), [['13.1']]);
    assert.deepEqual(await claim(), []);
  });
}

/** CVE.org describes a CVE; with `product`, it names the versions of that product before 13.2.9. */
async function org(runner: QueryRunner, id: string, days: number, product: string | null = null) {
  await runner.query(
    `INSERT INTO vulnerability_cve_records (cve_id, state, assigner, severity, cvss_score, published_at, updated_at)
     VALUES ($1, 'published', 'spec', 'critical', 9.8, now() - make_interval(days => $2::int), now())`, [id, days]);
  if (product) {
    await runner.query(
      `INSERT INTO vulnerability_cve_affected (cve_id, container, vendor, product, vendor_key, product_key, default_status, versions, cpe_products, cpes)
       VALUES ($1, 'cna', 'Spec', 'Vendorfix', 'spec', 'vendorfix', 'unaffected', $3::jsonb, ARRAY[$2], ARRAY['cpe:2.3:' || $2 || ':*:*:*:*:*:*:*:*'])`,
      [id, product, JSON.stringify([{ version: '13.0.0', status: 'affected', versionType: 'semver', lessThan: '13.2.9', lessThanOrEqual: null, changes: [] }])]);
  }
}
const setting = (runner: QueryRunner, tenantId: string, value: Record<string, unknown>) => runner.query(
  `UPDATE tenants SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{it_ops}', jsonb_build_object('vulnerabilities', $2::jsonb)) WHERE id = $1`, [tenantId, JSON.stringify(value)]);

/** Publication: 180 days for the feed's own rows, whenever CVE.org is read; an exploited CVE at any age. */
async function testOldCve() {
  await inRolledBackTransaction(async (runner) => {
    const [LATE, KEV, HALF, PAST] = [31, 32, 33, 34].map((n) => `CVE-2098-100${n}`);
    await nvd(runner, GONE);
    const s = await seed(runner, 'mail-old', '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    // One older entry of the product: it is not new to the feed.
    await run(runner, s.tenantId, file([added(GONE, daysAgo(40))], { generated_at: FIRST }));
    const second = file([added(GONE, daysAgo(40)), ...[LATE, KEV, HALF, PAST].map((id) => added(id, SECOND))], { generated_at: SECOND });
    // CVE.org could not be read on that pass; it describes them on the next one.
    assert.deepEqual(await run(runner, s.tenantId, second), [], 'nobody describes them yet');
    await org(runner, LATE, 2500);
    await org(runner, KEV, 2500);
    await runner.query(`UPDATE vulnerability_cves SET cisa_kev = true WHERE cve_id = $1`, [KEV]);
    await org(runner, HALF, 170);
    await org(runner, PAST, 190);
    assert.deepEqual((await run(runner, s.tenantId, second)).sort(), [`${KEV}: 13.2.1`, `${HALF}: 13.2.1`]);
    assert.deepEqual(await run(runner, s.tenantId, second), []);
  });
}

/** The feed joins the only row CVE.org had on a product: that row still proves the product known. */
async function testFeedJoinsAReference() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'mail-reference', '13.2.1');
    await org(runner, KNOWN, 400, PRODUCT);
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    assert.deepEqual((await rowsOf(runner, s.tenantId)).map((row: any) => row[2]), [['cve_org']]);
    // The same run brings the entry on that row and a true critical of CVE.org.
    await org(runner, NEW, 2, PRODUCT);
    assert.deepEqual(await run(runner, s.tenantId, file([added(KNOWN, SECOND)], { generated_at: SECOND })), [`${NEW}: 13.2.1`]);
    assert.deepEqual((await rowsOf(runner, s.tenantId)).map((row: any) => row[2]), [['cve_org'], ['cve_org', 'kadratis']]);
  });
}

/** "To confirm" is off: the row waits in silence, and goes the day it is sure. */
async function testConfirmedLater() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'mail-confirmed', '13.0.4');
    await setting(runner, s.tenantId, { mail_to_confirm: false });
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    await described(runner, NEW);
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, SECOND)], { generated_at: SECOND })), [], 'to confirm: silent');
    const sure = file([added(NEW, SECOND, { fixed: ['13.0.9'] })], { generated_at: THIRD });
    assert.deepEqual(await run(runner, s.tenantId, sure), [`${NEW}: 13.0.4`]);
    assert.deepEqual(await run(runner, s.tenantId, sure), []);
  });
}

/** Said to be ruled out, then back on the same number: announced again; and ruled out again, said again. */
async function testBackAfterRuledOut() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, GONE);
    const s = await seed(runner, 'mail-back', '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    await run(runner, s.tenantId, null);
    const end = (value: string) => runner.query(`UPDATE vulnerability_cve_matches SET version_end = $2, end_including = false WHERE cve_id = $1`, [NEW, value]);
    await nvd(runner, NEW, '13.2.9');
    assert.deepEqual(await run(runner, s.tenantId, null), [`${NEW}: 13.2.1`]);
    await end('13.2.1');
    await nvd(runner, KNOWN);
    assert.deepEqual(await run(runner, s.tenantId, null), [`${KNOWN}: 13.2.1`, `${NEW} ruled out`]);
    await end('13.2.9');
    assert.deepEqual(await run(runner, s.tenantId, null), [`${NEW}: 13.2.1`]);
    assert.deepEqual(await run(runner, s.tenantId, null), []);
    await end('13.2.1');
    await nvd(runner, 'CVE-2098-10041');
    assert.deepEqual(await run(runner, s.tenantId, null), ['CVE-2098-10041: 13.2.1', `${NEW} ruled out`]);
    // Published long ago meanwhile: the person was told it was over, so its return is news.
    await runner.query(`UPDATE vulnerability_cves SET published_at = now() - interval '90 days' WHERE cve_id = $1`, [NEW]);
    await end('13.2.9');
    assert.deepEqual(await run(runner, s.tenantId, null), [`${NEW}: 13.2.1`]);
  });
}

/** The first view of a technology is silent, also when its server came while nothing read the feeds. */
async function testFirstView() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'mail-view', '13.2.1');
    await described(runner, NEW);
    await described(runner, KNOWN);
    await runner.query(`UPDATE technologies SET created_at = now() - interval '400 days' WHERE id = $1`, [s.tech]);
    await runner.query(`DELETE FROM asset_technologies WHERE tenant_id = $1`, [s.tenantId]);
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    await run(runner, s.tenantId, file([], { generated_at: SECOND }));
    // A technology a year old, a server attached since the last run.
    await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV new'), s.tech, s.v);
    const seen = file([added(NEW, THIRD)], { generated_at: THIRD });
    assert.deepEqual(await run(runner, s.tenantId, seen), [], 'first view');
    assert.deepEqual(await run(runner, s.tenantId, file([added(NEW, THIRD), added(KNOWN, FOURTH)], { generated_at: FOURTH })), [`${KNOWN}: 13.2.1`], 'then its news');
  });
}

/** Told with the version's label, then the number is typed: the same server. A second server, on a number of its own, is news. */
async function testNumberTypedLater() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'mail-typed', '13.2');
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    await described(runner, NEW);
    let withEntry = file([added(NEW, SECOND)], { generated_at: SECOND });
    assert.deepEqual(await run(runner, s.tenantId, withEntry), [`${NEW}: 13.2`]);
    await setNumber(runner, s.tenantId, '13.2.1');
    assert.deepEqual(await run(runner, s.tenantId, withEntry), [], 'the same server');
    // Withdrawn, then back: the row returns, its server was told.
    await run(runner, s.tenantId, file([], { generated_at: THIRD }));
    withEntry = file([added(NEW, SECOND)], { generated_at: FOURTH });
    assert.deepEqual(await run(runner, s.tenantId, withEntry), [], 'the same server, back');
    await setNumber(runner, s.tenantId, '13.2.9');
    assert.deepEqual(await run(runner, s.tenantId, withEntry), [], 'patched');
    await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV second'), s.tech, s.v);
    await runner.query(`UPDATE asset_technologies SET installed_version = '13.2.3' WHERE tenant_id = $1 AND installed_version IS NULL`, [s.tenantId]);
    assert.deepEqual(await run(runner, s.tenantId, withEntry), [`${NEW}: 13.2.3`]);
  });
}

/** Handled on the numbers of that day: a server that arrives on another one puts the row back to review, with or without the feed. */
async function testHandledComesBack() {
  for (const withFeed of [true, false]) {
    await inRolledBackTransaction(async (runner) => {
      const s = await seed(runner, `mail-handled-${withFeed}`, '13.2');
      await setNumber(runner, s.tenantId, '13.2.1');
      await nvd(runner, GONE);
      await matcher.matchTenant(runner.manager, s.tenantId);
      await run(runner, s.tenantId, file([], { generated_at: FIRST }));
      await described(runner, NEW, 'critical', false, 100);
      const withEntry = file([added(NEW, SECOND)], { generated_at: SECOND });
      if (!withFeed) {
        await runner.query(
          `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, version_end, end_including, vulnerable) VALUES ($1, $2, 'cpe:2.3:' || $2 || ':*:*:*:*:*:*:*:*', '13.2.9', false, true)`, [NEW, PRODUCT]);
      }
      await run(runner, s.tenantId, withFeed ? withEntry : null);
      const row = async () => (await runner.query(
        `SELECT id, state, note, matching FROM technology_vulnerabilities WHERE tenant_id = $1 AND cve_id = $2 AND technology_version_id = $3`, [s.tenantId, NEW, s.v]))[0];
      const decide = (state: string) => runner.query(
        `UPDATE technology_vulnerabilities SET state = $3, note = 'Patched', state_changed_at = now() WHERE tenant_id = $1 AND cve_id = $2`, [s.tenantId, NEW, state]);
      const history = async () => (await runner.query(
        `SELECT before_json->>'state' AS before, after_json->>'state' AS after, after_json->'newly_concerned_versions' AS versions, source, user_id FROM audit_log
          WHERE tenant_id = $1 AND table_name = 'technology_vulnerabilities' AND record_id = $2`, [s.tenantId, (await row()).id]));
      const arrives = async (name: string, number: string) => {
        await installed(runner, s.tenantId, await asset(runner, s.tenantId, name), s.tech, s.v);
        await runner.query(`UPDATE asset_technologies SET installed_version = $2 WHERE tenant_id = $1 AND installed_version IS NULL`, [s.tenantId, number]);
      };
      // The person patches the server and says so; the row goes.
      await decide('handled');
      await setNumber(runner, s.tenantId, '13.2.9');
      assert.deepEqual(await run(runner, s.tenantId, null), []);
      assert.deepEqual([(await row()).state, (await row()).matching], ['handled', false]);
      // Another run, another reason to match: nothing newly concerned.
      assert.deepEqual(await run(runner, s.tenantId, null), []);
      assert.equal((await row()).state, 'handled');
      assert.deepEqual(await history(), []);
      // A server arrives on 13.2.3.
      await arrives('SRV late', '13.2.3');
      const mails = (await run(runner, s.tenantId, null)).filter((line) => line.startsWith(NEW));
      assert.deepEqual(mails, [`${NEW}: 13.2.3`], 'told once, whatever its age');
      assert.deepEqual([(await row()).state, (await row()).note], ['to_review', 'Patched']);
      const opts = { manager: runner.manager, tenantId: s.tenantId };
      const reason = async () => ((await service.detail(NEW, opts, {})) as any).technologies[0].versions[0].reopened_for;
      assert.deepEqual(await reason(), ['13.2.3'], 'the screen says why');
      assert.deepEqual(await history(), [{ before: 'handled', after: 'to_review', versions: ['13.2.3'], source: 'system', user_id: null }]);
      assert.deepEqual(await run(runner, s.tenantId, null), []);
      await decide('to_review');
      assert.equal(await reason(), null, 'a person has decided since');
      // Handled again: the same servers, a number that changes and a number typed change nothing.
      await decide('handled');
      await runner.query(`UPDATE asset_technologies SET installed_version = '13.2.4' WHERE tenant_id = $1 AND installed_version = '13.2.3'`, [s.tenantId]);
      assert.deepEqual(await run(runner, s.tenantId, null), []);
      assert.equal((await row()).state, 'handled', 'the same server, still concerned');
      // A server that was on another version of the technology moves to this one: the link is old, the number new.
      const other = await version(runner, s.tenantId, s.tech, '12.0');
      const moving = await asset(runner, s.tenantId, 'SRV moving');
      await installed(runner, s.tenantId, moving, s.tech, other);
      await run(runner, s.tenantId, null);
      await decide('handled');
      // One more server on a number the decision covered.
      await arrives('SRV same', '13.2.4');
      await run(runner, s.tenantId, null);
      assert.equal((await row()).state, 'handled');
      await runner.query(`UPDATE asset_technologies SET technology_version_id = $3, installed_version = '13.2.5' WHERE tenant_id = $1 AND asset_id = $2`, [s.tenantId, moving, s.v]);
      assert.deepEqual((await run(runner, s.tenantId, null)).filter((line) => line.startsWith(NEW)), [`${NEW}: 13.2.5`]);
      assert.deepEqual([(await row()).state, (await history()).length], ['to_review', 2]);
      // Two servers on one number, one of them changes: still to review, still told.
      await arrives('SRV twin', '13.2.5');
      assert.deepEqual((await run(runner, s.tenantId, null)).filter((line) => line.startsWith(NEW)), []);
      await runner.query(`UPDATE asset_technologies SET installed_version = '13.2.6' WHERE tenant_id = $1 AND asset_id = $2`, [s.tenantId, moving]);
      assert.deepEqual((await run(runner, s.tenantId, null)).filter((line) => line.startsWith(NEW)), []);
      // "Not affected" never moves.
      await decide('not_affected');
      await arrives('SRV last', '13.2.2');
      assert.deepEqual((await run(runner, s.tenantId, null)).filter((line) => line.startsWith(NEW)), []);
      assert.equal((await row()).state, 'not_affected');
      assert.equal((await history()).length, 2);
    });
  }
}

/** Handled while no number was known: a server that arrives with one is new, a number typed on a server already there is not. */
async function testHandledWithoutNumbers() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, NEW, '13.2.9');
    const s = await seed(runner, 'mail-unnumbered', '13.2');
    await installed(runner, s.tenantId, await asset(runner, s.tenantId, 'SRV other'), s.tech, s.v);
    await matcher.matchTenant(runner.manager, s.tenantId);
    await run(runner, s.tenantId, null);
    await runner.query(`UPDATE technology_vulnerabilities SET state = 'handled', state_changed_at = now() WHERE tenant_id = $1`, [s.tenantId]);
    const state = async () => (await runner.query(`SELECT state FROM technology_vulnerabilities WHERE tenant_id = $1`, [s.tenantId]))[0].state;
    await runner.query(`UPDATE asset_technologies SET installed_version = '13.2.1' WHERE id = (SELECT id FROM asset_technologies WHERE tenant_id = $1 LIMIT 1)`, [s.tenantId]);
    assert.deepEqual([await run(runner, s.tenantId, null), await state()], [[], 'handled']);
    const late = await asset(runner, s.tenantId, 'SRV late');
    await installed(runner, s.tenantId, late, s.tech, s.v);
    await runner.query(`UPDATE asset_technologies SET installed_version = '13.2.2' WHERE tenant_id = $1 AND asset_id = $2`, [s.tenantId, late]);
    assert.deepEqual([await run(runner, s.tenantId, null), await state()], [[`${NEW}: 13.2.2`], 'to_review']);
  });
}

/**
 * A row handled before its numbers were kept: the first matching after the update brings back the one a
 * server joined since the decision, with its number. The links the person had seen bring nothing back,
 * a number typed on them included, nor does a server without a number.
 */
async function testHandledBeforeTheUpdate() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, NEW, '13.2.9');
    for (const [name, late, expected] of [
      ['mail-legacy', undefined, ['handled', ['13.2.1'], [], []]],
      ['mail-legacy-unnumbered', null, ['handled', ['', '13.2.1'], [], []]],
      ['mail-legacy-late', '13.2.3', ['to_review', ['13.2.1', '13.2.3'], ['13.2.3'], [`${NEW}: 13.2.3`]]],
      // A server on a number with the fix is no risk.
      ['mail-legacy-fixed', '13.2.9', ['handled', ['13.2.1'], [], []]],
    ] as Array<[string, string | null | undefined, unknown[]]>) {
      const s = await seed(runner, name, '13.2');
      await matcher.matchTenant(runner.manager, s.tenantId);
      await runner.query(`UPDATE asset_technologies SET created_at = now() - interval '30 days' WHERE tenant_id = $1`, [s.tenantId]);
      await runner.query(`UPDATE technology_vulnerabilities SET state = 'handled', state_changed_at = now() - interval '9 days', concerned_versions = NULL, newly_concerned_at = '-infinity' WHERE tenant_id = $1`, [s.tenantId]);
      await setNumber(runner, s.tenantId, '13.2.1');
      if (late !== undefined) {
        const asset2 = await asset(runner, s.tenantId, 'SRV late');
        await installed(runner, s.tenantId, asset2, s.tech, s.v);
        await runner.query(`UPDATE asset_technologies SET installed_version = $3 WHERE tenant_id = $1 AND asset_id = $2`, [s.tenantId, asset2, late]);
      }
      const mails = await run(runner, s.tenantId, null);
      const [row] = await runner.query(`SELECT state, concerned_versions, newly_concerned_versions FROM technology_vulnerabilities WHERE tenant_id = $1`, [s.tenantId]);
      assert.deepEqual([row.state, row.concerned_versions, row.newly_concerned_versions, mails], expected, name);
      // Once: the matching that follows finds nothing new.
      assert.deepEqual(await run(runner, s.tenantId, null), [], name);
    }
  });
}

/** Two readers at once: the slower one fails after the other succeeded, and leaves no alarm. */
async function testTwoReaders() {
  await inRolledBackTransaction(async (runner) => {
    const good = file([entry(NEW)]);
    const slow = runtime(good);
    const failing = { ...slow, fetch: (async () => {
      assert.equal((await feedOn(runner).collect(runtime(good))).status, 'updated');
      throw new Error('socket hang up');
    }) as unknown as typeof fetch };
    assert.match((await feedOn(runner).collect(failing)).error ?? '', /socket hang up/);
    assert.equal((await sourceRow(runner)).last_error, null);
    // Alone and later, a failure is said.
    await feedOn(runner).collect({ ...slow, fetch: (async () => { throw new Error('socket hang up'); }) as unknown as typeof fetch });
    assert.match((await sourceRow(runner)).last_error, /socket hang up/);
  });
}

/** The runs of the feed on the transaction of the spec, with the switch of the External feeds page. */
function switchOn(runner: QueryRunner, tenantIds: string[], bytes: Buffer) {
  const nothing = async () => undefined;
  const statements: string[] = [];
  const query = (sql: string, params?: unknown[]) => { statements.push(sql); return runner.query(sql, params); };
  const pool = {
    query,
    createQueryRunner: () => ({ manager: runner.manager, query, connect: nothing, startTransaction: nothing, commitTransaction: nothing, rollbackTransaction: nothing, release: nothing }),
  } as unknown as DataSource;
  const page = { on: true, bytes, statements, duringTheDownload: () => undefined as void, moved: nothing as () => Promise<void> };
  const settings = {
    currentValue: async (_domain: string, key: string) => key === 'vulnerability_feed_enabled' || page.on,
    onSwitched: (key: string, follow: () => Promise<void>) => { assert.equal(key, 'kadratis_feed_enabled'); page.moved = follow; },
  };
  const source = {
    collect: async () => { const summary = await feedOn(runner).collect(runtime(page.bytes)); page.duringTheDownload(); return summary; },
    forget: async () => { statements.push('forget'); return feedOn(runner).forget(); },
  };
  const passes = new NvdFeedService(pool, { register: () => false } as any, matcher, { claim: async () => [], send: nothing } as any, undefined, undefined, undefined, settings as any, source as any);
  Object.assign(passes as any, {
    tenantIds: async () => tenantIds, notifiedTenantIds: async () => new Set(),
    collect: async () => ({ products: 0, requests: 0, cves: 0, failed_products: [], errors: [], tenants_matched: 0, rows_added: 0, rows_removed: 0 }),
  });
  passes.onModuleInit();
  return Object.assign(page, { passes, move: async (on: boolean) => { page.on = on; await page.moved(); } });
}

/**
 * The switch of the feed, moved on the External feeds page: off, what the feed alone says goes and the rest follows
 * the NVD; on again, it comes back with its states, its notes and without an e-mail. The other tenant keeps its rows.
 */
async function testTheSwitch() {
  await inRolledBackTransaction(async (runner) => {
    const OLD = 'CVE-2098-10004';
    await nvd(runner, KNOWN);
    const s = await seed(runner, 'switch', '13.2.1');
    const other = await seed(runner, 'switch-other', '13.2.1', null);
    const patched = await seed(runner, 'switch-patched', '13.2.9');
    for (const { tenantId } of [s, other]) { await setTenant(runner, tenantId); await matcher.matchTenant(runner.manager, tenantId); }
    for (const id of [NEW, OLD]) await described(runner, id);
    await run(runner, s.tenantId, file([added(OLD, FIRST)], { generated_at: FIRST }));
    const bytes = file([added(OLD, FIRST), added(NEW, SECOND), added(KNOWN, SECOND)], { generated_at: SECOND });
    await run(runner, s.tenantId, bytes);
    await runner.query(`UPDATE technology_vulnerabilities SET state = 'handled', note = 'Patched' WHERE tenant_id = $1 AND cve_id = $2`, [s.tenantId, NEW]);
    // No e-mail told of it and it is still to review: the note alone keeps it.
    await runner.query(`UPDATE technology_vulnerabilities SET note = 'Ticket 12' WHERE tenant_id = $1 AND cve_id = $2`, [s.tenantId, OLD]);
    const choices = async () => (await runner.query(
      `SELECT id, cve_id, state, note FROM technology_vulnerabilities WHERE tenant_id = $1 AND cve_id = ANY($2::text[]) ORDER BY cve_id`, [s.tenantId, [NEW, OLD]]));
    const chosen = await choices();
    assert.deepEqual(chosen.map((row: any) => [row.cve_id, row.state, row.note]), [[NEW, 'handled', 'Patched'], [OLD, 'to_review', 'Ticket 12']]);
    await setTenant(runner, patched.tenantId);
    await matcher.matchTenant(runner.manager, patched.tenantId);

    const alone = (cve: string) => [cve, 'version_in_range', ['kadratis'], 'kadratis', '13.2.9'];
    const withFeed = [alone(NEW), [KNOWN, 'version_in_range', ['nvd', 'kadratis'], 'kadratis', '13.2.9'], alone(OLD)];
    const withoutFeed = [[KNOWN, 'version_in_range', ['nvd'], 'nvd', null]];
    const toConfirm = [[KNOWN, 'sources_disagree', ['nvd'], 'nvd', null]];
    const page = switchOn(runner, [s.tenantId, other.tenantId, patched.tenantId], bytes);
    const rows = async (tenantId: string) => { await setTenant(runner, tenantId); return rowsOf(runner, tenantId); };
    const all = async () => [await rows(s.tenantId), await rows(other.tenantId), await rows(patched.tenantId)];
    assert.deepEqual(await all(), [withFeed, withoutFeed, toConfirm]);

    await page.move(false);
    assert.deepEqual([await held(runner), await sourceRow(runner)], [[], undefined], 'nothing of the file is kept');
    assert.deepEqual(await all(), [withoutFeed, withoutFeed, withoutFeed]);
    assert.equal((await runner.query(`SELECT newly_concerned_at AS at FROM technology_vulnerabilities WHERE tenant_id = $1 AND cve_id = $2`, [patched.tenantId, KNOWN]))[0].at, null,
      'sure once the vendor is no longer heard: no news for the e-mails');

    // Turned off while the file is read: what was read goes again.
    page.duringTheDownload = () => { page.on = false; };
    await page.move(true);
    page.duringTheDownload = () => undefined;
    assert.deepEqual([await held(runner), await rows(s.tenantId)], [[], withoutFeed]);

    await page.move(true);
    assert.deepEqual(await all(), [withFeed, withoutFeed, toConfirm]);
    await setTenant(runner, s.tenantId);
    assert.deepEqual(await choices(), chosen, 'the same rows, with what the person wrote');
    assert.deepEqual(await run(runner, s.tenantId, null), [], 'known already: no e-mail');

    // Turned off in the file: the next run lets go before the moment from which it looks for news.
    page.on = false;
    page.statements.length = 0;
    await page.passes.run();
    const [gone, news] = [page.statements.indexOf('forget'), page.statements.findIndex((sql) => sql.includes('clock_timestamp() AS started'))];
    assert.ok(gone >= 0 && gone < news, `let go (${gone}) before the news (${news})`);
    assert.deepEqual([await held(runner), ...await all()], [[], withoutFeed, withoutFeed, withoutFeed]);
    await page.move(true);

    // What the vendor announces next is told as usual.
    await setTenant(runner, s.tenantId);
    await described(runner, GONE);
    assert.deepEqual(await run(runner, s.tenantId, file([added(OLD, FIRST), added(NEW, SECOND), added(KNOWN, SECOND), added(GONE, THIRD)], { generated_at: THIRD })), [`${GONE}: 13.2.1`]);
  });
}

/** Told by an e-mail, said to be ruled out while the feed is off: its return is told, though no run saw it. */
async function testRuledOutThenBack() {
  await inRolledBackTransaction(async (runner) => {
    await nvd(runner, GONE);
    const s = await seed(runner, 'switch-told', '13.2.1');
    await matcher.matchTenant(runner.manager, s.tenantId);
    // The NVD says it is fixed in 13.2.0: without the feed, it rules the version out.
    await nvd(runner, NEW, '13.2.0');
    await run(runner, s.tenantId, file([], { generated_at: FIRST }));
    const bytes = file([added(NEW, SECOND)], { generated_at: SECOND });
    assert.deepEqual(await run(runner, s.tenantId, bytes), [`${NEW}: 13.2.1`]);
    const page = switchOn(runner, [s.tenantId], bytes);
    await page.move(false);
    assert.deepEqual(await run(runner, s.tenantId, null), [], 'ruled out sends nothing by itself');
    await nvd(runner, KNOWN);
    assert.deepEqual(await run(runner, s.tenantId, null), [`${KNOWN}: 13.2.1`, `${NEW} ruled out`]);
    await page.move(true);
    assert.deepEqual(await run(runner, s.tenantId, null), [`${NEW}: 13.2.1`], 'back between two runs');
    assert.deepEqual(await run(runner, s.tenantId, null), [], 'once');
  });
}

const specs: Array<[string, () => Promise<void>]> = [
  ['the switch of the feed', testTheSwitch],
  ['ruled out while the feed is off, then back', testRuledOutThenBack],
  ['a refused file changes nothing and says why', testRefusals],
  ['a signature that does not match yet', testSignatureMismatch],
  ['the state of the source', testStateOfTheSource],
  ['the feed adds, clarifies and withdraws', testMatching],
  ['a branch without a fix', testBranchWithoutFix],
  ['a rejected CVE', testRejectedCve],
  ['a fix in the vendor\'s own numbering', testVendorNumbering],
  ['the last number decides', testLastNumber],
  ['one e-mail for Grafana 13.2.1', testOneEmailForGrafana],
  ['each number is told once', testEachNumberOnce],
  ['the first file is silent', testFirstFileIsSilent],
  ['the days of an entry', testDaysOfAnEntry],
  ['the settings hold for the feed', testSettingsOnTheFeed],
  ['a number an inventory wrote', testInventoryNumber],
  ['a message owed, on another number', testOwedOnAnotherNumber],
  ['the e-mails from before the update', testEarlierEmails],
  ['an old CVE', testOldCve],
  ['the feed joins a reference row', testFeedJoinsAReference],
  ['confirmed later', testConfirmedLater],
  ['back after being ruled out', testBackAfterRuledOut],
  ['the first view of a technology', testFirstView],
  ['a number typed later', testNumberTypedLater],
  ['handled comes back', testHandledComesBack],
  ['handled without numbers', testHandledWithoutNumbers],
  ['handled before the update', testHandledBeforeTheUpdate],
  ['two readers at once', testTwoReaders],
  ['the first entry of a product already followed', testFirstEntryOfACleanProduct],
  ['the versions nothing uses', testPublishedUnused],
  ['two CVE alike but for a fix', testAlikeButForAFix],
];
/** The first entry of a technology without any row is told; a product given to it since the last run is not. */
async function testFirstEntryOfACleanProduct() {
  const first = async (tag: string, change: (runner: QueryRunner, s: { tenantId: string; tech: string }) => Promise<unknown>) => {
    let told: string[] = [];
    await inRolledBackTransaction(async (runner) => {
      const s = await seed(runner, tag, '13.2.1');
      await run(runner, s.tenantId, file([], { generated_at: FIRST }));
      assert.deepEqual(await rowsOf(runner, s.tenantId), []);
      await described(runner, NEW);
      await nextDay(runner, s.tenantId);
      await change(runner, s);
      await feedOn(runner).collect(runtime(file([added(NEW, SECOND)], { generated_at: SECOND })));
      const { rated } = await matcher.matchTenant(runner.manager, s.tenantId);
      assert.equal((await rowsOf(runner, s.tenantId)).length, 1);
      told = (await NOTIFIER.claim(runner.manager, s.tenantId, await now(runner), rated ?? [])).flatMap((digest) => digest.items.map((item) => item.cveId));
    });
    return told;
  };
  assert.deepEqual(await first('clean-entry', async () => undefined), [NEW]);
  assert.deepEqual(await first('clean-attached', (runner, s) => runner.query(
    `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, created_at)
     VALUES ($1, 'technologies', $2, 'update', '{"catalog_key": null}'::jsonb, '{"catalog_key": "grafana"}'::jsonb, now() - interval '1 hour')`, [s.tenantId, s.tech])), [], 'attached to the catalog since the last run');
}

// The feed is off by default on-premise: no source would warn.
(Features as any).VULNERABILITY_FEED_ENABLED = true;
(Features as any).KADRATIS_FEED_ENABLED = true;

void runSpecs('kadratis feed', specs);
