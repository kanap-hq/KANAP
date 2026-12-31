// @database-spec
import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { DataSource } from 'typeorm';
import { application, apply, asset, decideServer, host, read, runInventorySpec, software, technology, type World } from '../../../inventory/__tests__/inventory.fixtures';
import { VulnerabilityUpdatesInputSchema, vulnerabilityUpdatesAnswer } from '../../../ai/ai-vulnerability-updates';
import { readAiLinuxPackagesNote } from '../../../ai/query/ai-vulnerabilities.query';
import { Features } from '../../../config/features';
import { feedReadStates } from '../../../installation/feeds-installation-status';
import { takeTenantRunLock } from '../../../common/tenant-run-lock';
import { NvdFeedService, type FeedRuntime } from '../../nvd-feed.service';
import { ADVISORY_FILES, indexAddress, LinuxAdvisoriesFeedService, type LinuxFeedRuntime } from '../linux-advisories-feed.service';
import { packageList, record, release as releaseOf, suseRecord, tarXz, ubuntuRecord, zip } from './linux-advisories.fixtures';
import { DEFAULT_FILE_LIMITS } from '../public-files';
import { vulnerabilityHomeSummary } from '../../vulnerability-home-summary';

// The packages of the Linux servers (lot V7a of 26.12.5) against a real database, in transactions rolled
// back: what the distributions publish is read once a day and never lost to a failure; a server with a list
// has the flaws of its packages in the place of its system's, each once, in every count and on every screen.

const DAY = 24 * 60 * 60_000;
const U = 'Ubuntu:24.04:LTS'; const PRO = 'Ubuntu:Pro:24.04:LTS';
const NOBLE = { name: 'Ubuntu 24.04.1 LTS', version: '24.04', build: '6.8.0-31-generic' };
const cve = (n: number) => `CVE-2097-${71000 + n}`;
const ALL = { scope: undefined };

/** What Canonical and Ubuntu publish, for the few packages of these tests. */
function published(): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const index of releaseOf('Ubuntu 24.04').indexes) files.set(indexAddress(index), packageList([['nothing', '1-1ubuntu1']]));
  files.set(indexAddress(releaseOf('Ubuntu 24.04').indexes[0]), packageList([
    ['openssl', '3.0.13-0ubuntu3'], ['libssl3t64', '3.0.13-0ubuntu3', 'openssl'], ['libc6', '2.39-0ubuntu8', 'glibc'], ['curl', '8.5.0-2ubuntu10'], ['tomcat9', '9.0.70-2ubuntu0.1'],
  ]));
  files.set(ADVISORY_FILES.ubuntu, tarXz([
    ubuntuRecord(cve(1), [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5', versions: ['3.0.13-0ubuntu3', '3.0.13-0ubuntu3.4'] }]),
    ubuntuRecord(cve(2), [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.18', versions: ['3.0.13-0ubuntu3', '3.0.13-0ubuntu3.4'] }]),
    ubuntuRecord(cve(3), [{ name: 'openssl', ecosystem: U, versions: ['3.0.13-0ubuntu3', '3.0.13-0ubuntu3.4'] }]),
    ubuntuRecord(cve(4), [{ name: 'tomcat9', ecosystem: PRO, fixed: '9.0.70-2ubuntu0.1+esm1', versions: ['9.0.70-2ubuntu0.1'] }]),
    ubuntuRecord(cve(5), [{ name: 'linux', ecosystem: U, fixed: '6.8.0-90.91', binaries: ['linux-image-6.8.0-90-generic'] }]),
  ]));
  return files;
}

type Host = { files: Map<string, Buffer>; asked: string[]; etag: string };
const runtimeOf = (from: Host, now = Date.now()): LinuxFeedRuntime => ({
  now: () => now, tmpDir: tmpdir(), userAgent: 'spec', limits: DEFAULT_FILE_LIMITS, mirror: null,
  fetch: (async (url: string, init?: RequestInit) => {
    from.asked.push(String(url));
    const bytes = from.files.get(String(url));
    if (!bytes) return new Response('gone', { status: 503 });
    if ((init?.headers as Record<string, string>)['If-None-Match'] === from.etag) return new Response(null, { status: 304 });
    return new Response(new Uint8Array(bytes), { headers: { etag: from.etag } });
  }) as unknown as typeof fetch,
});
/** The services on the transaction of the test. */
function services(world: World) {
  const source = { createQueryRunner: () => world.h.dataSource.createQueryRunner(), query: (sql: string, params?: unknown[]) => world.mg.query(sql, params), transaction: (run: any) => world.mg.transaction(run) } as unknown as DataSource;
  const { LinuxPackagesService } = require('../linux-packages.service');
  const packages = new LinuxPackagesService(source, null, world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService')) as import('../linux-packages.service').LinuxPackagesService;
  packages.minimumPackages = 1;
  return {
    feed: new LinuxAdvisoriesFeedService(source),
    packages,
    updates: world.h.get('vulnerabilities/vulnerability-updates.service', 'VulnerabilityUpdatesService') as import('../../vulnerability-updates.service').VulnerabilityUpdatesService,
    list: world.h.get('vulnerabilities/vulnerabilities.service', 'VulnerabilitiesService') as import('../../vulnerabilities.service').VulnerabilitiesService,
    reach: world.h.get('vulnerabilities/vulnerability-reach.service', 'VulnerabilityReachService') as import('../../vulnerability-reach.service').VulnerabilityReachService,
    opts: { manager: world.mg, tenantId: world.tenantId, userId: world.userId },
  };
}
const flaw = (world: World, id: string, severity: string, score: number, exploited = false) => world.mg.query(
  `INSERT INTO vulnerability_cves (cve_id, summary, cvss_score, severity, cvss_version, published_at, nvd_status, cisa_kev) VALUES ($1, 'Spec flaw', $2, $3, '3.1', now(), 'Analyzed', $4)`, [id, score, severity, exploited]);

const deb = (name: string, version: string) => software('Ubuntu Developers', name, version, { package_format: 'deb' });
const LIST = [
  deb('libc6', '2.39-0ubuntu8'), deb('openssl', '3.0.13-0ubuntu3.4'), deb('libssl3t64:amd64', '3.0.13-0ubuntu3.4'), deb('curl', '8.5.0-2ubuntu10'), deb('tomcat9', '9.0.70-2ubuntu0.1'),
  deb('linux-image-6.8.0-31-generic', '6.8.0-31.31'), deb('nginx', '1.26.2-1~noble'),
];

/** Two servers alike, one of them in the cluster of an application, and what is published read. */
async function estate(world: World, os = NOBLE, list = LIST) {
  await flaw(world, cve(1), 'critical', 9.8, true);
  await flaw(world, cve(2), 'high', 7.5);
  await flaw(world, cve(4), 'medium', 5);
  await flaw(world, cve(5), 'high', 7.8);
  const servers = [await asset(world, 'SRV-1'), await asset(world, 'SRV-2')];
  await read(world, [host('SRV-1', list, {}, os), host('SRV-2', list, {}, os)]);
  for (const [at, name] of ['SRV-1', 'SRV-2'].entries()) await decideServer(world, name, { action: 'link', asset_id: servers[at] });
  await apply(world);
  const s = services(world);
  return { ...s, servers, host: { files: published(), asked: [], etag: '"1"' } as Host };
}
const estateOf = async (world: World, s: ReturnType<typeof services>) => s.packages.estate(world.mg, world.tenantId);

async function testReadingOnceADay(world: World) {
  const s = await estate(world);
  const used = await estateOf(world, s);
  assert.deepEqual([[...used.releases], [...used.kernels]], [['Ubuntu 24.04'], ['6.8.0-generic']], 'nothing more is asked for, and nothing of a server is said');
  const now = Date.now();
  const rows = async () => (await world.mg.query(`SELECT count(*)::int AS n FROM distribution_packages WHERE release = 'Ubuntu 24.04'`))[0].n;
  assert.deepEqual(await feedReadStates(world.mg).then((states) => states.distributions), [], 'a distribution never read is not there');

  assert.deepEqual((await s.feed.collect(used, runtimeOf(s.host, now))).map(({ source, status }) => [source, status]), [['ubuntu', 'updated']]);
  assert.equal(s.host.asked.length, 9, 'the lists of packages of the release in use and the advisories, and no other distribution');
  const held = await rows();
  assert.ok(held > 5);

  await s.feed.collect(used, runtimeOf(s.host, now + DAY / 2));
  assert.equal(s.host.asked.length, 9, 'once a day at most');
  assert.deepEqual((await s.feed.collect(used, runtimeOf(s.host, now + DAY))).map(({ status }) => status), ['not_modified']);
  assert.equal(await rows(), held);

  // A file that is cut, then a host that fails: what was read stays, and the page says why.
  const advisories = s.host.files.get(ADVISORY_FILES.ubuntu)!;
  s.host.etag = '"2"';
  s.host.files.set(ADVISORY_FILES.ubuntu, advisories.subarray(0, advisories.length - 40));
  const [cut] = await s.feed.collect(used, runtimeOf(s.host, now + 2 * DAY));
  assert.deepEqual([cut.status, /archive is incomplete|cannot be unpacked/.test(cut.error!)], ['updated', true], 'the lists of packages, changed too, were read');
  s.host.files.delete(ADVISORY_FILES.ubuntu);
  const [failed] = await s.feed.collect(used, runtimeOf(s.host, now + 3 * DAY));
  assert.match(failed.error!, /HTTP 503/);
  assert.equal(await rows(), held);
  const [state] = (await feedReadStates(world.mg)).distributions;
  assert.deepEqual([state.source, !!state.last_success_at], ['ubuntu', true]);
  assert.match(String((await world.mg.query(`SELECT last_error FROM vulnerability_feed_sources WHERE source = 'ubuntu'`))[0].last_error), /HTTP 503/);
  assert.equal((await s.packages.judge(world.mg, world.tenantId)).updates, 3, 'the servers are still judged');

  // An empty archive is no news that everything was fixed.
  s.host.etag = '"3"';
  s.host.files.set(ADVISORY_FILES.ubuntu, tarXz([]));
  assert.match((await s.feed.collect(used, runtimeOf(s.host, now + 4 * DAY)))[0].error!, /names 0 packages of Ubuntu 24.04/);
  assert.equal(await rows(), held);

  // Nor is a file that no longer names the release in use, or hardly: the last reading stays, and the page says so. The rest is read.
  const other = [6, 7].map((n) => ubuntuRecord(cve(n), [{ name: `package-${n}`, ecosystem: 'Ubuntu:22.04:LTS', fixed: '2-1ubuntu1' }]));
  for (const [etag, still] of [['"4"', []], ['"5"', [ubuntuRecord(cve(1), [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5' }])]]] as const) {
    s.host.etag = etag;
    s.host.files.set(ADVISORY_FILES.ubuntu, tarXz([...other, ...still]));
    const [collapsed] = await s.feed.collect(used, runtimeOf(s.host, now + (4 + Number(etag[1])) * DAY));
    assert.match(collapsed.error!, new RegExp(`names ${still.length} packages of Ubuntu 24.04, and 3 the last time: refused`));
    assert.deepEqual([await rows(), (await s.packages.judge(world.mg, world.tenantId)).updates], [held, 3]);
  }
  assert.equal((await world.mg.query(`SELECT count(*)::int AS n FROM distribution_packages WHERE release = 'Ubuntu 22.04'`))[0].n, 2);
  assert.match(String((await world.mg.query(`SELECT last_error FROM vulnerability_feed_sources WHERE source = 'ubuntu'`))[0].last_error), /the last time: refused/);
  s.host.files.set(ADVISORY_FILES.ubuntu, advisories);
  assert.deepEqual((await s.feed.collect(used, runtimeOf(s.host, now + 10 * DAY))).map(({ status, error }) => [status, error]), [['updated', undefined]], 'the same address is read again, whatever it said the last time');
}

/** One list that fails concerns its release alone; a release the advisories never named is not examined. */
async function testOneReleaseFails(world: World) {
  const s = await estate(world);
  await read(world, [host('SRV-1', LIST, {}, NOBLE), host('SRV-2', LIST, {}, { name: 'Ubuntu 22.04.4 LTS', version: '22.04', build: null })]);
  for (const index of releaseOf('Ubuntu 22.04').indexes.slice(1)) s.host.files.set(indexAddress(index), packageList([['nothing', '1-1ubuntu1']]));
  const used = await estateOf(world, s);
  const checks = async () => Object.fromEntries((await world.mg.query(`SELECT a.name, h.package_check->>'state' AS state FROM asset_external_links h JOIN assets a ON a.id = h.asset_id WHERE h.tenant_id = $1`, [world.tenantId])).map((row: any) => [row.name, row.state]));
  const [partly] = await s.feed.collect(used, runtimeOf(s.host));
  assert.deepEqual([partly.status, /HTTP 503/.test(partly.error!)], ['updated', true]);
  assert.deepEqual([(await s.packages.judge(world.mg, world.tenantId)).waiting, await checks()], [true, { 'SRV-1': 'examined', 'SRV-2': 'not_read' }]);
  s.host.files.set(indexAddress(releaseOf('Ubuntu 22.04').indexes[0]), packageList([['openssl', '3.0.2-0ubuntu1']]));
  assert.match((await s.feed.collect(used, { ...runtimeOf(s.host), now: () => Date.now() + 2 * DAY }))[0].error!, /^\S*osv-all\.tar\.xz says nothing of Ubuntu 22\.04$/, 'the list is read, and the advisories do not name it');
  await s.packages.judge(world.mg, world.tenantId);
  assert.equal((await checks())['SRV-2'], 'not_read', 'nothing was published of it: never "no flaw"');
}

/** A kernel nobody ran at the last reading: the file is read again at once, and until then the record says that it waits. */
async function testNewKernel(world: World) {
  const s = await estate(world);
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  s.host.files.set(ADVISORY_FILES.ubuntu, tarXz([
    ubuntuRecord(cve(1), [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5' }]), ubuntuRecord(cve(4), [{ name: 'tomcat9', ecosystem: PRO, fixed: '9.0.70-2ubuntu0.1+esm1' }]),
    ubuntuRecord(cve(5), [{ name: 'linux', ecosystem: U, fixed: '6.8.0-90.91', binaries: ['linux-image-6.8.0-90-generic'] }, { name: 'linux-hwe-6.14', ecosystem: U, binaries: ['linux-image-6.14.0-37-generic'] }, { name: 'linux-hwe-7.0', ecosystem: U, fixed: '7.0.0-34.34~24.04.1', binaries: ['linux-image-7.0.0-34-generic'] }]),
  ]));
  const moved = LIST.map((item) => (item.name.startsWith('linux-image') ? deb('linux-image-6.14.0-24-generic', '6.14.0-24.24~24.04.3') : item));
  const os = { ...NOBLE, build: '6.14.0-24-generic' };
  await read(world, [host('SRV-1', moved, {}, os), host('SRV-2', [...moved, deb('linux-image-7.0.0-35-generic', '7.0.0-35.35~24.04.1')], {}, os)]);
  assert.equal((await s.packages.judge(world.mg, world.tenantId)).waiting, true);
  assert.deepEqual((await s.reach.ofAsset(s.servers[0], s.opts)).package_check!.kernel, { known: true, name: '6.14.0-24-generic', version: null, missing: 'not_read' });
  const asked = s.host.asked.length;
  s.host.etag = '"2"';
  assert.equal((await s.feed.collect(await estateOf(world, s), runtimeOf(s.host)))[0].status, 'updated');
  assert.deepEqual(s.host.asked.slice(asked), [ADVISORY_FILES.ubuntu], 'the same day, and that file alone');
  assert.equal((await s.packages.judge(world.mg, world.tenantId)).waiting, false);
  // The series was replaced: what corrects it is the next one, and one of the servers has only to restart.
  const kernels = (await s.updates.list({}, s.opts, ALL)).items.filter((item) => item.package!.kernel).map((item) => [item.package!.name, item.target!.number, item.closed.total, item.servers, item.package!.reasons]);
  assert.deepEqual(kernels.sort((a, b) => (a[4] as string[]).length - (b[4] as string[]).length), [['linux-hwe-6.14', '7.0.0-34.34~24.04.1', 1, 1, []], ['linux-hwe-6.14', '7.0.0-34.34~24.04.1', 1, 1, ['restart']]]);
  assert.deepEqual((await s.list.detail(cve(5), s.opts, ALL)).packages.map((line) => line.outcome).sort(), ['closed', 'restart']);
  assert.match((await s.updates.exportCsv({}, 'en', s.opts, ALL)).content.toString(), /linux-hwe-6\.14[^\n]*Installed, restart needed/);
  // What there is to do, as the column filters it: the lines, their totals and the file; the list of vulnerabilities reads nothing of it.
  const todo = (...values: string[]) => ({ filters: JSON.stringify({ target: { filterType: 'set', values } }) });
  const restarts = await s.updates.list(todo('restart'), s.opts, ALL);
  assert.deepEqual([restarts.items.map((item) => [item.package!.name, item.action, item.server_names.length]), restarts.cves], [[['linux-hwe-6.14', 'restart', 1]], 1]);
  assert.equal((await s.updates.exportCsv(todo('restart'), 'en', s.opts, ALL)).rows, 1);
  const actions = async (...values: string[]) => (await s.updates.list(todo(...values), s.opts, ALL)).items.map(({ action }) => action);
  assert.deepEqual([Array.from(new Set(await actions('update', 'none'))).filter((action) => !['update', 'none'].includes(action)), await actions('version'), await actions()], [[], [], []]);
  assert.equal((await s.list.list(todo('restart'), s.opts, ALL)).packages_cves, (await s.list.list({}, s.opts, ALL)).packages_cves);
  assert.deepEqual((await vulnerabilityUpdatesAnswer(s.updates, s.reach, { action: ['restart'] }, s.opts, ALL, null) as any).items.map((item: any) => [item.package.name, item.action]), [['linux-hwe-6.14', 'restart']]);
}

/** Two processes read the same files: the second waits for the first, and judges what it brought. */
async function testTwoProcesses(world: World) {
  const s = await estate(world);
  const used = await estateOf(world, s);
  const other = await takeTenantRunLock(world.h.dataSource, 'linux-advisories', 'ubuntu');
  let done = false;
  const reading = s.feed.collect(used, runtimeOf(s.host)).then((result) => { done = true; return result; });
  try {
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual([done, s.host.asked.length], [false, 0]);
    // What the other process did meanwhile.
    await world.mg.query(`INSERT INTO vulnerability_feed_sources (source, cursor) VALUES ('ubuntu', $1)`, [JSON.stringify({
      kernels: [...used.kernels], files: Object.fromEntries([ADVISORY_FILES.ubuntu, ...releaseOf('Ubuntu 24.04').indexes.map(indexAddress)].map((address) => [address, { read_at: new Date().toISOString() }])),
    })]);
  } finally {
    await other!.release();
  }
  assert.deepEqual([(await reading).map(({ status }) => status), s.host.asked], [['updated'], []]);
  assert.equal((await s.feed.collect(used, runtimeOf(s.host)))[0].status, 'not_modified', 'the lock is given back');
}

/** The feed turned off while the packages were judged: nothing is asked for any more. */
async function testTurnedOff(world: World) {
  const service = world.h.get('vulnerabilities/nvd-feed.service', 'NvdFeedService') as any;
  const { linuxPackages } = service;
  let on = false; let asked = 0;
  try {
    service.linuxPackages = { collect: async () => { asked += 1; return []; } };
    service.feedOn = async () => on;
    await service.readDistributions(world.tenantId);
    assert.equal(asked, 0);
    on = true;
    await service.readDistributions(world.tenantId);
    assert.equal(asked, 1);
  } finally {
    service.linuxPackages = linuxPackages;
    delete service.feedOn;
  }
}

/** The CVE a run in progress would tell the IT owners of, on servers the last run that ended had looked at. */
const newsOf = async (world: World): Promise<string[]> => {
  const [{ since }] = await world.mg.query(`SELECT now() AS since`);
  await world.mg.query(`UPDATE asset_technologies SET created_at = now() - interval '3 days', observed_at = now() - interval '3 days' WHERE tenant_id = $1`, [world.tenantId]);
  await world.mg.query(
    `INSERT INTO vulnerability_feed_sources AS s (source, cursor) VALUES ('nvd', jsonb_build_object('completed_run_at', now() - interval '1 day'))
     ON CONFLICT (source) DO UPDATE SET cursor = s.cursor || EXCLUDED.cursor`);
  const notifier = world.h.get('vulnerabilities/vulnerability-notifications.service', 'VulnerabilityNotificationsService') as import('../../vulnerability-notifications.service').VulnerabilityNotificationsService;
  return (await notifier.candidates(world.mg, world.tenantId, since)).map((one) => one.item.cveId).sort();
};

/** A flaw of the Ubuntu system itself, of these versions, published before the last run. */
async function flawOfTheSystem(world: World, id: string, versions = { exact: '24.04' as string | null, before: null as string | null }) {
  await flaw(world, id, 'critical', 9.8);
  await world.mg.query(`UPDATE vulnerability_cves SET published_at = now() - interval '2 days', fetched_at = now() - interval '2 days' WHERE cve_id = $1`, [id]);
  await world.mg.query(
    `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, version_exact, version_end, end_including, vulnerable) VALUES ($1, 'o:canonical:ubuntu_linux', $2, $3, $4, CASE WHEN $4::text IS NOT NULL THEN false END, true)`,
    [id, `cpe:2.3:o:canonical:ubuntu_linux:${versions.exact ?? '*'}:*:*:*:lts:*:*:*`, versions.exact, versions.before]);
}

/** The passes of the feeds on the transaction of the test, with the switch of the External feeds page. */
function switchOf(world: World, s: Awaited<ReturnType<typeof estate>>) {
  const nothing = async () => undefined;
  const page = {
    on: true, day: 0, statements: [] as string[], matched: [] as Array<[string | undefined, boolean]>, news: [] as string[],
    whileReading: () => undefined as void, duringTheRun: () => undefined as void, moved: nothing as () => Promise<void>,
  };
  const query = (sql: string, params?: unknown[]) => { page.statements.push(sql); return world.mg.query(sql, params); };
  const pool = { query, createQueryRunner: () => ({ manager: world.mg, query, connect: nothing, startTransaction: nothing, commitTransaction: nothing, rollbackTransaction: nothing, release: nothing }) } as unknown as DataSource;
  const settings = {
    currentValue: async (_domain: string, key: string) => (key === 'linux_packages_feed_enabled' ? page.on : true),
    onSwitched: (key: string, follow: () => Promise<void>) => { if (key === 'linux_packages_feed_enabled') page.moved = follow; },
  } as any;
  const real = world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService') as import('../../vulnerability-match.service').VulnerabilityMatchService;
  const matcher = {
    matchTenant: (mg: any, tenant: string, id?: string, opts?: { silent?: boolean }) => { page.matched.push([id, opts?.silent === true]); return real.matchTenant(mg, tenant, id, opts); },
    cacheCves: real.cacheCves.bind(real),
  } as any;
  // A run looks at what was written since the transaction of the test began, which is what dates its rows.
  const notifier = { claim: async () => { page.news.push(...await newsOf(world)); return []; }, send: nothing } as any;
  const { LinuxPackagesService } = require('../linux-packages.service');
  const packages = new LinuxPackagesService(pool, s.feed, matcher, settings) as import('../linux-packages.service').LinuxPackagesService;
  packages.minimumPackages = 1;
  const collect = packages.collect.bind(packages);
  packages.collect = (ids) => {
    const runtime = runtimeOf(s.host, Date.now() + page.day * DAY);
    return collect(ids, { ...runtime, fetch: (async (url: string, init?: RequestInit) => { page.whileReading(); return runtime.fetch(url, init); }) as unknown as typeof fetch });
  };
  const passes = new NvdFeedService(pool, { register: () => false } as any, matcher, notifier, undefined, undefined, undefined, settings, undefined, packages);
  Object.assign(passes as any, {
    tenantIds: async () => [world.tenantId], notifiedTenantIds: async () => new Set([world.tenantId]),
    collect: async () => { page.duringTheRun(); return { products: 0, requests: 0, cves: 0, failed_products: [], errors: [], tenants_matched: 0, rows_added: 0, rows_removed: 0 }; },
  });
  passes.onModuleInit();
  return Object.assign(page, { passes, move: async (on: boolean) => { page.on = on; page.matched.length = 0; await page.moved(); } });
}

/**
 * The switch of the source, moved on the External feeds page. Off, no package is judged, every server says why and counts by
 * its system again; on, what was read answers at once, without a download. The matching it asks for sends no e-mail.
 */
async function testTheSwitch(world: World) {
  const s = await estate(world);
  const [one] = s.servers;
  const [system] = await world.mg.query(`SELECT technology_id, technology_version_id FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`, [world.tenantId, one]);
  // Three flaws of the system itself: one still to review, one an e-mail told of, one handled.
  const [open, told, handled] = [cve(20), cve(21), cve(22)];
  for (const id of [open, told, handled]) await flawOfTheSystem(world, id);
  await world.mg.query(`UPDATE technologies SET vulnerability_alerts = true, vulnerability_alerts_chosen = true, cpe_products = ARRAY['o:canonical:ubuntu_linux'] WHERE id = $1`, [system.technology_id]);
  await world.mg.query(`INSERT INTO technology_owners (tenant_id, technology_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [world.tenantId, system.technology_id, world.userId]);
  await world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService').matchTenant(world.mg, world.tenantId);
  await world.mg.query(`UPDATE technology_vulnerabilities SET detected_at = now() - interval '2 days' WHERE tenant_id = $1`, [world.tenantId]);
  await world.mg.query(`UPDATE technology_vulnerabilities SET state = 'handled', state_changed_at = now() - interval '1 day', state_changed_by = $3 WHERE tenant_id = $1 AND cve_id = $2`, [world.tenantId, handled, world.userId]);
  await world.mg.query(
    `INSERT INTO audit_log (tenant_id, table_name, record_id, action, after_json, source, source_ref)
     VALUES ($1, 'vulnerability_notifications', $2::uuid, 'create', jsonb_build_object('key', concat_ws(':', $3::text, $2::text, $4::text), 'recipient_user_id', $3::text, 'cve_id', $4::text), 'system', 'vulnerability-feed')`,
    [world.tenantId, system.technology_id, world.userId, told]);
  const rows = async () => (await world.mg.query(`SELECT cve_id, state, matching FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_id = $2 ORDER BY cve_id`, [world.tenantId, system.technology_id]))
    .map((row: any) => [row.cve_id, row.state, row.matching]);
  const bySystem = [[open, 'to_review', true], [told, 'to_review', true], [handled, 'handled', true]];
  const byPackages = [[told, 'to_review', false], [handled, 'handled', false]];
  assert.deepEqual([await rows(), await newsOf(world)], [bySystem, []]);
  const said = async () => {
    const { totals, package_check: check, packages } = await s.reach.ofAsset(one, s.opts);
    return [(await s.updates.list({}, s.opts, ALL)).items.flatMap((item) => item.package?.name ?? []), packages.length, totals!.open, check?.state, check?.reason, (await s.list.notVerified({}, s.opts, ALL)).linux_servers.total];
  };
  const on = [['openssl', 'linux', 'tomcat9'], 3, 4, 'examined', undefined, 0];
  const off = [[], 0, 2, 'not_examined', 'turned_off', 2];
  const quietly = () => assert.ok(page.matched.some(([id]) => id === system.technology_id) && page.matched.every(([, silent]) => silent), JSON.stringify(page.matched));
  /** What a run matched: the system quietly, with the products of the distribution, then the whole workspace. */
  const quietlyFirst = () => assert.deepEqual([page.matched.findIndex(([, silent]) => !silent), page.matched.at(-1), page.matched.some(([id]) => id === system.technology_id)], [page.matched.length - 1, [undefined, false], true]);

  const page = switchOf(world, s);
  await page.move(true);
  assert.deepEqual([await said(), s.host.asked.length, await rows()], [on, 9, byPackages], 'turned on: read, then judged');
  quietly();

  await page.move(false);
  assert.deepEqual([await said(), s.host.asked.length], [off, 9]);
  quietly();
  assert.deepEqual([await rows(), await newsOf(world)], [bySystem, []], 'what a person decided holds, and a run in progress tells nobody');
  // The same rows, written by anything else, are news: the test would see it.
  await world.mg.query('SAVEPOINT news');
  await world.mg.query(`UPDATE technology_vulnerabilities SET newly_concerned_at = CASE WHEN cve_id = $2 THEN now() END WHERE tenant_id = $1 AND state = 'to_review'`, [world.tenantId, told]);
  assert.deepEqual(await newsOf(world), [open, told]);
  await world.mg.query('ROLLBACK TO SAVEPOINT news');
  // What happens later to a row the switch wrote is news as on any other: what was to confirm is sure.
  await world.mg.query(`UPDATE technology_vulnerabilities SET match_basis = 'version_not_comparable' WHERE tenant_id = $1 AND cve_id = $2`, [world.tenantId, open]);
  await world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService').matchTenant(world.mg, world.tenantId);
  assert.deepEqual(await newsOf(world), [open]);
  await world.mg.query('ROLLBACK TO SAVEPOINT news');
  assert.match((await readAiLinuxPackagesNote(world.mg, world.tenantId)).linux_packages!, /are not examined, as the Linux packages source is turned off/);
  assert.equal((await s.reach.ofAsset(one, s.opts)).package_check!.release, 'Ubuntu 24.04');
  assert.equal((await world.mg.query(`SELECT count(*)::int AS n FROM package_updates WHERE tenant_id = $1`, [world.tenantId]))[0].n, 0);
  Features.LINUX_PACKAGES_FEED_ENABLED = false;
  try {
    assert.deepEqual((await feedReadStates(world.mg)).distributions, [], 'the page shows no reading of a source that is off');
  } finally {
    Features.LINUX_PACKAGES_FEED_ENABLED = true;
  }
  assert.equal((await feedReadStates(world.mg)).distributions.length, 1, 'what was read is kept');

  await page.move(true);
  assert.deepEqual([await said(), s.host.asked.length], [on, 9], 'on again the same day: at once, nothing is downloaded');
  quietly();

  // Turned off while the files are read: what they bring judges nobody.
  Object.assign(page, { day: 2, whileReading: () => { page.on = false; } });
  s.host.etag = '"2"';
  await page.move(true);
  page.whileReading = () => undefined;
  assert.deepEqual([await said(), s.host.asked.length, page.passes.packagesPending(world.tenantId)], [off, 10, false], 'the files that follow are not downloaded');

  // Turned off in the file: the next run lets go before the moment from which it looks for news, and reads nothing.
  page.on = true;
  await page.moved();
  assert.deepEqual(await said(), on);
  const asked = s.host.asked.length;
  Object.assign(page, { on: false, day: 9 });
  page.statements.length = 0;
  page.matched.length = 0;
  await page.passes.run();
  const news = page.statements.findIndex((sql) => sql.includes('clock_timestamp() AS started'));
  quietlyFirst();
  assert.deepEqual([await said(), s.host.asked.length], [off, asked]);
  assert.ok(news > 0 && page.statements.slice(0, news).filter((sql) => sql.includes('set_config')).length >= 2, 'before the news');
  assert.deepEqual([await rows(), page.news], [bySystem, []]);

  // Turned off during a run, by another process: the run is the first to see it.
  page.on = true;
  await page.moved();
  page.matched.length = 0;
  page.duringTheRun = () => { page.on = false; };
  await page.passes.run();
  quietlyFirst();
  assert.deepEqual([await said(), await rows(), page.news], [off, bySystem, []]);
}

/**
 * A third server of the same version lists no package: its number alone keeps the rows matching while the packages answer for the
 * two others. A decision taken on all of them holds when the packages answer no more, and a CVE published since the last run is told.
 */
async function testTheSwitchOfAMixedFleet(world: World) {
  const s = await estate(world);
  const [system] = await world.mg.query(`SELECT technology_id, technology_version_id FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`, [world.tenantId, s.servers[0]]);
  await world.mg.query(`UPDATE asset_technologies SET installed_version = '24.04.1' WHERE tenant_id = $1 AND technology_id = $2`, [world.tenantId, system.technology_id]);
  await world.mg.query(
    `INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id, installed_version, is_operating_system) VALUES ($1, $2, $3, $4, '24.04.3', true)`,
    [world.tenantId, await asset(world, 'SRV-3'), system.technology_id, system.technology_version_id]);
  await world.mg.query(`UPDATE technologies SET vulnerability_alerts = true, vulnerability_alerts_chosen = true, cpe_products = ARRAY['o:canonical:ubuntu_linux'] WHERE id = $1`, [system.technology_id]);
  await world.mg.query(`INSERT INTO technology_owners (tenant_id, technology_id, user_id, owner_type) VALUES ($1, $2, $3, 'it')`, [world.tenantId, system.technology_id, world.userId]);
  const [handled, noted] = [cve(23), cve(24)];
  for (const id of [handled, noted]) await flawOfTheSystem(world, id, { exact: null, before: '24.10' });
  const matcher = world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService') as import('../../vulnerability-match.service').VulnerabilityMatchService;
  await matcher.matchTenant(world.mg, world.tenantId);
  await world.mg.query(`UPDATE technology_vulnerabilities SET detected_at = now() - interval '2 days', state_changed_at = now() - interval '1 day', state_changed_by = $2, state = CASE WHEN cve_id = $3 THEN 'handled' ELSE state END WHERE tenant_id = $1`, [world.tenantId, world.userId, handled]);
  assert.deepEqual(await newsOf(world), []);
  const rows = async () => (await world.mg.query(`SELECT cve_id, state, matching, concerned_versions, reopened_at FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_id = $2 ORDER BY cve_id`, [world.tenantId, system.technology_id]))
    .map((row: any) => [row.cve_id, row.state, row.matching, row.concerned_versions, row.reopened_at]);
  const kept = [[handled, 'handled', true, ['24.04.1', '24.04.3'], null], [noted, 'to_review', true, ['24.04.1', '24.04.3'], null]];
  assert.deepEqual(await rows(), kept);

  const page = switchOf(world, s);
  await page.move(true);
  const [{ n: answered }] = await world.mg.query(`SELECT count(*)::int AS n FROM asset_external_links WHERE tenant_id = $1 AND cardinality(packaged_link_ids) > 0`, [world.tenantId]);
  assert.deepEqual([await rows(), answered], [kept, 2], 'the two servers the packages answer for still name their number');
  await matcher.matchTenant(world.mg, world.tenantId);
  await page.move(false);
  assert.deepEqual([await rows(), await newsOf(world)], [kept, []], 'what a person decided holds');
  // A number nobody decided on puts the row back to review, as without any switch.
  await world.mg.query('SAVEPOINT decision');
  await page.move(true);
  await world.mg.query(`UPDATE technology_vulnerabilities SET concerned_versions = ARRAY['24.04.3'] WHERE tenant_id = $1`, [world.tenantId]);
  await page.move(false);
  assert.deepEqual((await rows()).map(([id, state]: any[]) => [id, state]), [[handled, 'to_review'], [noted, 'to_review']]);
  assert.deepEqual(await newsOf(world), [], 'without an e-mail');
  await world.mg.query('ROLLBACK TO SAVEPOINT decision');

  // Turned off during a run that has just read a new CVE: the switch does not silence it.
  await page.move(true);
  const fresh = cve(25);
  await flawOfTheSystem(world, fresh, { exact: '24.04.1', before: null });
  await world.mg.query(`UPDATE vulnerability_cves SET published_at = now() - interval '1 hour' WHERE cve_id = $1`, [fresh]);
  await flawOfTheSystem(world, cve(26), { exact: '24.04.1', before: null });
  page.duringTheRun = () => { page.on = false; };
  await page.passes.run();
  assert.deepEqual([(await rows()).map(([id]: any[]) => id), page.news], [[handled, noted, fresh, cve(26)], [fresh]]);
}

/** A Rocky server and a Red Hat one list packages of the same names: whichever is read first, Red Hat's says the same. */
async function testReadingOrder(world: World) {
  const s = await estate(world);
  const E = 'Red Hat:enterprise_linux:9::baseos';
  s.host.files.set(ADVISORY_FILES.redhat, zip([record('RHSA-1', [cve(1)], [{ name: 'openssl', ecosystem: E, fixed: '1:3.0.7-28.el9_4' }])]));
  const list = (publisher: string) => [['glibc', '2.34-100.el9_4.2'], ['openssl', '3.0.7-27.el9'], ['filesystem', '3.16-2.el9'], ['agent', '1.0-1.el9']].map(([name, version]) => software(name === 'agent' && publisher.startsWith('Red') ? 'Example Corp' : publisher, name, version, { package_format: 'rpm' }));
  const rhel = (name: string) => host(name, list('Red Hat, Inc.'), {}, { name: 'Red Hat Enterprise Linux 9.4 (Plow)', version: '9.4', build: null });
  const others = ['Rocky Enterprise Software Foundation', 'CentOS', 'Oracle America', 'SUSE LLC <https://www.suse.com/>'];
  const seen: unknown[] = [];
  for (const [at, publisher] of others.entries()) for (const first of ['red hat', 'other']) {
    await world.mg.query(`DELETE FROM inventory_installations WHERE tenant_id = $1`, [world.tenantId]);
    await world.mg.query(`DELETE FROM inventory_software WHERE tenant_id = $1`, [world.tenantId]);
    const other = host('SRV-2', list(publisher), {}, { name: 'Rocky Linux 9.4 (Blue Onyx)', version: '9.4', build: null });
    for (const one of first === 'other' ? [other, rhel('SRV-1')] : [rhel('SRV-1'), other]) await read(world, [one], false);
    await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
    await s.packages.judge(world.mg, world.tenantId);
    const { packages, package_check } = await s.reach.ofAsset(s.servers[0], s.opts);
    seen.push([packages.map((line) => [line.package.name, line.target_version, line.closed.total]), package_check!.unrecognised_names, package_check!.packages]);
    assert.deepEqual(seen[seen.length - 1], [[['openssl', '3.0.7-28.el9_4', 1]], ['agent'], 4], `${others[at]}, ${first} first`);
  }
}

/** A mirror gives the date of its copy; the publisher's own file, unchanged for days, was still read today. */
async function testMirrorDate(world: World) {
  const s = await estate(world);
  const used = await estateOf(world, s);
  const readOn = async () => (await feedReadStates(world.mg)).distributions[0].last_success_at!.toISOString();
  const undated = async () => (await feedReadStates(world.mg)).distributions[0].undated;
  let modified: string | null = 'Tue, 01 Dec 2026 08:00:00 GMT';
  const dated = (runtime: LinuxFeedRuntime): LinuxFeedRuntime => ({
    ...runtime, fetch: (async (url: string, init?: RequestInit) => {
      const answer = await runtime.fetch(String(url).replace('https://mirror.example/linux/', 'https://'), init);
      return new Response(answer.status === 304 ? null : answer.body, { status: answer.status, headers: { etag: s.host.etag, ...(String(url).endsWith('osv-all.tar.xz') && answer.status === 200 && modified ? { 'last-modified': modified } : {}) } });
    }) as unknown as typeof fetch,
  });
  const now = Date.now();
  const started = new Date(now - 5000).toISOString();
  await s.feed.collect(used, dated(runtimeOf(s.host, now)));
  assert.ok(await readOn() > started, 'the publisher itself');
  assert.equal(await undated(), false);
  const mirror = (at: number) => ({ ...dated(runtimeOf(s.host, at)), mirror: 'https://mirror.example/linux' });
  s.host.etag = '"2"';
  assert.deepEqual([(await s.feed.collect(used, mirror(now + DAY)))[0].status, await readOn()], ['updated', '2026-12-01T08:00:00.000Z']);
  assert.deepEqual([(await s.feed.collect(used, mirror(now + 2 * DAY)))[0].status, await readOn(), await undated()], ['not_modified', '2026-12-01T08:00:00.000Z', false]);
  // Without a date, or with one that cannot be read, the reading alone has one, and the page says so.
  for (const [at, said] of [null, 'yesterday'].entries()) {
    modified = said;
    s.host.etag = `"${at + 3}"`;
    for (const status of ['updated', 'not_modified']) {
      assert.deepEqual([(await s.feed.collect(used, mirror(now + (2 * at + 3 + Number(status !== 'updated')) * DAY)))[0].status, await readOn() > started, await undated()], [status, true, true], `${said}: ${status}`);
    }
  }
  const refused = (await s.feed.collect(used, { ...runtimeOf(s.host, now + 9 * DAY), mirror: 'https://ada:s3cret@mirror.example/linux' }))[0];
  assert.equal(refused.error, 'LINUX_PACKAGES_FEED_URL must not hold a user name or a password: give an address that asks for none, or a folder', 'said once for all the files');
}

/** A list cut before its end, a kernel no package answers for, and a server taken out of service. */
async function testWhatIsLeftOut(world: World) {
  const s = await estate(world, { ...NOBLE, build: '6.8.0-31-generic' }, LIST.filter((item) => !item.name.startsWith('linux-image')));
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  const check = async () => (await s.reach.ofAsset(s.servers[0], s.opts)).package_check!;
  assert.deepEqual((await check()).kernel, { known: true, name: '6.8.0-31-generic', version: null, missing: 'not_listed' });
  s.packages.minimumPackages = 80;
  assert.equal((await s.packages.judge(world.mg, world.tenantId)).updates, 0);
  assert.equal((await check()).state, 'partial', 'six packages, the C library among them, are not a system');
  s.packages.minimumPackages = 1;
  await s.packages.judge(world.mg, world.tenantId);

  const home = async () => (await vulnerabilityHomeSummary(s.opts, null, async () => ({ items: [] }))).critical_published.last_7_days;
  const figures = async () => { const list = await s.updates.list({}, s.opts, ALL); return [list.items.length, list.cves, list.cves_closed, (await s.list.list({}, s.opts, ALL)).packages_cves, await home()]; };
  assert.deepEqual(await figures(), [2, 3, 2, 3, 1]);
  await world.mg.query(`UPDATE assets SET status = 'retired' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [world.tenantId, s.servers]);
  assert.deepEqual(await figures(), [0, 0, 0, 0, 0], 'at once, before the next judgement');
  assert.deepEqual(await readAiLinuxPackagesNote(world.mg, world.tenantId), {});
}

/** A server without internet: the files copied to a folder are read there, as soon as they change. */
async function testReadingFromAFolder(world: World) {
  const s = await estate(world);
  const used = await estateOf(world, s);
  const folder = mkdtempSync(path.join(tmpdir(), 'linux-packages-mirror-'));
  const place = (address: string) => path.join(folder, decodeURIComponent(address.replace('https://', '')));
  const copy = (address: string, bytes: Buffer) => { mkdirSync(path.dirname(place(address)), { recursive: true }); writeFileSync(place(address), bytes); };
  const run = async () => (await s.feed.collect(used, { ...runtimeOf(s.host), mirror: folder }))[0];
  try {
    for (const [address, bytes] of s.host.files) if (address !== ADVISORY_FILES.ubuntu) copy(address, bytes);
    assert.match((await run()).error!, /osv-all\.tar\.xz \(LINUX_PACKAGES_FEED_URL\) is not in the folder/, 'a missing file is named');
    assert.equal((await s.packages.judge(world.mg, world.tenantId)).updates, 0, 'and the packages are not examined');
    copy(ADVISORY_FILES.ubuntu, s.host.files.get(ADVISORY_FILES.ubuntu)!);
    assert.equal((await run()).status, 'updated');
    assert.equal((await s.packages.judge(world.mg, world.tenantId)).updates, 3);
    assert.equal((await run()).status, 'not_modified');
    copy(ADVISORY_FILES.ubuntu, tarXz([ubuntuRecord(cve(1), [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5', versions: ['3.0.13-0ubuntu3.4'] }]), ubuntuRecord(cve(2), [{ name: 'curl', ecosystem: U, fixed: '8.5.0-2ubuntu1' }])]));
    assert.equal((await run()).status, 'updated', 'without waiting for the next day');
    assert.equal((await s.packages.judge(world.mg, world.tenantId)).updates, 1);
    // A folder nobody fills any more: the reading has the date of the advisories it holds, and the screens warn.
    const readOn = async () => (await feedReadStates(world.mg)).distributions[0].last_success_at!.toISOString();
    const old = new Date('2026-12-01T08:00:00.000Z');
    utimesSync(place(ADVISORY_FILES.ubuntu), old, old);
    assert.deepEqual([(await run()).status, await readOn()], ['updated', old.toISOString()]);
    assert.deepEqual([(await run()).status, await readOn()], ['not_modified', old.toISOString()], 'read again and unchanged, it is no younger');
    utimesSync(place(ADVISORY_FILES.ubuntu), new Date('2099-01-01'), new Date('2099-01-01'));
    await run();
    assert.ok(Date.parse(await readOn()) <= Date.now(), 'a clock ahead dates nothing in the future');
    assert.ok(existsSync(place(ADVISORY_FILES.ubuntu)), 'the file of the person stays');
    assert.deepEqual(s.host.asked, [], 'no publisher was asked');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function testServer(world: World) {
  const s = await estate(world);
  const [one] = s.servers;
  // The system as the inventory tied it, with a flaw the NVD gives to all of Ubuntu 24.04.
  const [system] = await world.mg.query(`SELECT id, technology_id, technology_version_id FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`, [world.tenantId, one]);
  assert.ok(system, 'the inventory tied the system');
  await world.mg.query(`INSERT INTO vulnerability_cves (cve_id, cvss_score, severity, published_at) VALUES ($1, 9, 'critical', now())`, [cve(9)]);
  const row = (technologyId: string, versionId: string | null, id: string) => world.mg.query(
    `INSERT INTO technology_vulnerabilities (tenant_id, technology_id, technology_version_id, cve_id, match_basis, state, matching, detected_at) VALUES ($1, $2, $3, $4, 'version_in_range', 'to_review', true, now())`,
    [world.tenantId, technologyId, versionId, id]);
  await row(system.technology_id, system.technology_version_id, cve(9));

  await world.mg.query(`UPDATE technologies SET vulnerability_alerts = true, vulnerability_alerts_chosen = true WHERE id = $1`, [system.technology_id]);
  assert.equal((await s.reach.ofAsset(one, s.opts)).totals!.open, 1, 'before its packages are judged, a server counts by its system');

  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  const judged = await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual([judged.servers, judged.updates, judged.waiting, judged.technologies.includes(system.technology_id)], [2, 3, false, true], 'the matching reads the system again');

  const lines = (await s.updates.list({}, s.opts, ALL)).items.map((item) => [
    item.package?.name, item.installed_version, item.target?.number ?? item.reason, item.servers, item.closed.total, item.closed.exploited, item.to_confirm, item.left,
  ]);
  assert.deepEqual(lines, [
    ['openssl', '3.0.13-0ubuntu3.4', '3.0.13-0ubuntu3.18', 2, 2, 1, 0, 0],
    ['linux', '6.8.0-31.31', '6.8.0-90.91', 2, 1, 0, 0, 0],
    ['tomcat9', '9.0.70-2ubuntu0.1', 'reserved', 2, 0, 0, 0, 1],
  ]);

  const record = await s.reach.ofAsset(one, s.opts);
  assert.deepEqual([record.rows, record.totals], [[], { open: 4, severe: 3, exploited_severe: 1 }], 'the system says nothing more: its packages do');
  assert.deepEqual(record.package_check, {
    state: 'examined', release: 'Ubuntu 24.04', packages: 7, unrecognised: 1, unrecognised_names: ['nginx'], unfixed: 1, unfixed_kernel: 0,
    kernel: { known: true, name: 'linux-image-6.8.0-31-generic', version: '6.8.0-31.31' },
  });
  assert.deepEqual(record.packages.map((line) => line.reason), [null, null, 'reserved']);
  assert.deepEqual(record.packages.map((line) => [line.package.name, line.package.packages]), [['openssl', ['libssl3t64', 'openssl']], ['linux', ['linux-image-6.8.0-31-generic']], ['tomcat9', ['tomcat9']]]);

  // The page of the vulnerabilities leaves them to the other view, and says how many.
  const page = await s.list.list({}, s.opts, ALL);
  assert.deepEqual([page.items.filter((item) => [1, 2, 4, 5].map(cve).includes(item.cve_id)), page.packages_cves, page.cves_total], [[], 4, page.cves + 4]);
  // One flaw of the packages, looked for in the list: on how many packages it is, as the updates list them.
  const alone = await s.list.list({ q: cve(5) }, s.opts, ALL);
  assert.deepEqual([alone.total, alone.packages_cves, alone.packages_updates, (await s.updates.list({ q: cve(5) }, s.opts, ALL)).items.map((item) => [item.package!.name, item.server_names])], [0, 1, 1, [['linux', ['SRV-1', 'SRV-2']]]]);
  // The panel of a flaw that packages alone have.
  const detail = await s.list.detail(cve(1), s.opts, ALL);
  assert.deepEqual([detail.technologies, detail.servers, detail.packages.map((line) => [line.name, line.target_version, line.outcome, line.servers])], [[], 2, [['openssl', '3.0.13-0ubuntu3.18', 'closed', 2]]]);
  assert.deepEqual(detail.servers_list.map((server) => [s.servers.includes(server.asset_id), server.technology_name, server.version_label, server.direct]), Array(2).fill([true, 'openssl', '3.0.13-0ubuntu3.4', true]));

  // The figures are the same in a second pass, and nothing is written again.
  const marks = async () => (await world.mg.query(`SELECT string_agg(ctid::text, ',' ORDER BY id) AS m FROM package_updates WHERE tenant_id = $1`, [world.tenantId]))[0].m;
  const before = await marks();
  assert.deepEqual([(await s.packages.judge(world.mg, world.tenantId)).technologies, await marks()], [[], before]);

  // One of them updated openssl: it leaves the line, the other stays.
  const updated = LIST.map((item) => (/ssl/.test(item.name) ? { ...item, version: '3.0.13-0ubuntu3.18' } : item));
  await read(world, [host('SRV-1', updated, {}, NOBLE), host('SRV-2', LIST, {}, NOBLE)]);
  await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual((await s.reach.ofAsset(one, s.opts)).totals, { open: 2, severe: 1, exploited_severe: 0 });
  assert.equal((await s.updates.list({}, s.opts, ALL)).items[0].servers, 1);

  // The list is gone: the server counts by its system again.
  await read(world, [host('SRV-1', [], {}, NOBLE), host('SRV-2', LIST, {}, NOBLE)]);
  const back = await s.packages.judge(world.mg, world.tenantId);
  assert.ok(back.technologies.includes(system.technology_id));
  const again = await s.reach.ofAsset(one, s.opts);
  assert.deepEqual([again.package_check, again.packages, again.rows.length], [null, [], 1]);
}

/** An application at the highest criticality, or open to the Internet, puts its package first: for who reads it, and for nobody else. */
async function testOrderByApplication(world: World) {
  const s = await estate(world);
  const [one] = s.servers;
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  const shop = await application(world, 'Shop');
  await world.mg.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) SELECT $1, i.id, $3, 'web' FROM app_instances i WHERE i.tenant_id = $1 AND i.application_id = $2`, [world.tenantId, shop, s.servers[1]]);
  await world.mg.query(`UPDATE package_updates SET asset_ids = ARRAY[$2::uuid] WHERE tenant_id = $1 AND source <> 'tomcat9'`, [world.tenantId, one]);
  const order = async (access: any, filters = {}) => (await s.updates.list(filters, s.opts, access)).items.map((item) => [item.package!.name, item.application_names?.map(({ name }) => name) ?? null]);
  const [unread, figures] = [await order(null, { exploited: 'no' }), (await order(ALL, { exploited: 'no' })).map(([name]) => name)];
  assert.equal(figures[2], 'tomcat9');
  await world.mg.query(`UPDATE applications SET criticality = 'business_critical', external_facing = true WHERE id = $1`, [shop]);
  assert.deepEqual(await order(ALL, { exploited: 'no' }), [['tomcat9', ['Shop']], [figures[0], []], [figures[1], []]]);
  assert.deepEqual([unread.map(([name]) => name), await order(null, { exploited: 'no' })], [figures, unread], 'and nobody else learns it from the order');
}

/** Nothing to install is known, and the fixes are for everybody: the line is to be confirmed, and every reader says what is missing. */
async function testToConfirmAlone(world: World) {
  const s = await estate(world, NOBLE, [...LIST, deb('dmsetup', '2:1.02.185-3ubuntu3')]);
  s.host.files.set(indexAddress(releaseOf('Ubuntu 24.04').indexes[1]), packageList([['dmsetup', '2:1.02.185-3ubuntu3.2', 'lvm2 (2.03.16-3ubuntu3.2)']]));
  const advisories = tarXz([1, 2].map((n) => ubuntuRecord(cve(n), [{ name: 'lvm2', ecosystem: U, fixed: '2.03.16-3ubuntu3.1' }])).concat(ubuntuRecord(cve(4), [{ name: 'tomcat9', ecosystem: PRO, fixed: '9.0.70-2ubuntu0.1+esm1', versions: ['9.0.70-2ubuntu0.1'] }])));
  s.host.files.set(ADVISORY_FILES.ubuntu, advisories);
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  const { items } = await s.updates.list({}, s.opts, ALL);
  assert.deepEqual(items.map((item) => [item.package!.name, item.target, item.reason, item.to_confirm, item.package!.reasons]), [['dmsetup', null, 'to_confirm', 2, ['source_version']], ['tomcat9', null, 'reserved', 0, []]]);
  assert.deepEqual((await s.reach.ofAsset(s.servers[0], s.opts)).packages.map((line) => [line.package.name, line.reason]), [['dmsetup', 'to_confirm'], ['tomcat9', 'reserved']]);
  const file = (await s.updates.exportCsv({}, 'en', s.opts, ALL)).content.toString();
  assert.match(file, /dmsetup[^\n]*To confirm[^\n]*Source version of the installed package not known/);
  assert.match(file, /tomcat9[^\n]*Fixed by Ubuntu Pro only/);
  const answer = await vulnerabilityUpdatesAnswer(s.updates, s.reach, { limit: 5 }, s.opts, ALL, null) as any;
  assert.deepEqual(answer.items.map((item: any) => [item.rank, item.reason]), [[1, 'to_confirm'], [2, 'reserved']], 'the assistant numbers them as the page orders them');
  const second = await vulnerabilityUpdatesAnswer(s.updates, s.reach, { limit: 1, offset: 1 }, s.opts, ALL, null) as any;
  assert.deepEqual(second.items.map((item: any) => [item.rank, item.reason]), [[2, 'reserved']]);
}

/** The column "Technology or package" filters by both, as the cells name them. */
async function testPackagesOfTheColumn(world: World) {
  const s = await estate(world);
  const { id: product } = await technology(world, 'Appliance', 'Kanapspec');
  const [{ item_number: number }] = await world.mg.query(`SELECT item_number FROM technologies WHERE id = $1`, [product]);
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, source) VALUES ($1, $2, $3, 'manual')`, [world.tenantId, s.servers[0], product]);
  await world.mg.query(`INSERT INTO technology_vulnerabilities (tenant_id, technology_id, cve_id, match_basis, state, matching, detected_at) VALUES ($1, $2, $3, 'version_unknown', 'to_review', true, now())`, [world.tenantId, product, cve(2)]);
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual((await s.list.filterValues({ fields: 'package' }, s.opts, ALL) as any).package, ['linux (Ubuntu 24.04)', 'openssl (Ubuntu 24.04)', 'tomcat9 (Ubuntu 24.04)']);
  const under = async (values: Array<string | null>) => {
    const { items } = await s.updates.list({ filters: JSON.stringify({ technology: { filterType: 'set', values } }) }, s.opts, ALL);
    return items.map((item) => item.package?.name ?? item.technology!.name).sort();
  };
  assert.deepEqual(await under(['openssl (Ubuntu 24.04)']), ['openssl']);
  assert.deepEqual(await under(['openssl (Ubuntu 22.04)']), []);
  assert.deepEqual(await under([product, 'linux (Ubuntu 24.04)']), ['Appliance', 'linux']);
  assert.deepEqual([await under([product]), await under([`TEC-${number}`]), await under([])], [['Appliance'], ['Appliance'], []]);
  // The assistant: a package by its name alone, or with its distribution.
  const asked = async (name: string) => (await vulnerabilityUpdatesAnswer(s.updates, s.reach, { package: name }, s.opts, ALL, null) as any).items.map((item: any) => item.package?.name ?? item.technology.name);
  assert.deepEqual([await asked('openssl'), await asked('tomcat9 (Ubuntu 24.04)'), await asked('absent')], [['openssl'], ['tomcat9'], []]);
  // Of this workspace alone.
  await world.mg.query(`UPDATE assets SET status = 'retired' WHERE tenant_id = $1`, [world.tenantId]);
  assert.deepEqual((await s.list.filterValues({ fields: 'package' }, s.opts, ALL) as any).package, [], 'those of the servers in service');
}

/** A flaw a server has by a package and by a product tied by hand counts once; so do two servers of one application. */
async function testOneCount(world: World) {
  const s = await estate(world);
  const [one, two] = s.servers;
  const { id: product } = await technology(world, 'Appliance', 'Kanapspec');
  await world.mg.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, source) VALUES ($1, $2, $3, 'manual')`, [world.tenantId, one, product]);
  await flaw(world, cve(8), 'low', 2);
  for (const id of [cve(1), cve(8)]) {
    await world.mg.query(
      `INSERT INTO technology_vulnerabilities (tenant_id, technology_id, cve_id, match_basis, state, matching, detected_at) VALUES ($1, $2, $3, 'version_unknown', 'to_review', true, now())`, [world.tenantId, product, id]);
  }
  const cluster = await asset(world, 'CLUSTER', { cluster: true });
  for (const server of s.servers) await world.mg.query(`INSERT INTO asset_cluster_members (tenant_id, cluster_id, asset_id) VALUES ($1, $2, $3)`, [world.tenantId, cluster, server]);
  const shop = await application(world, 'Shop');
  await world.mg.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) SELECT $1, i.id, $3, 'web' FROM app_instances i WHERE i.tenant_id = $1 AND i.application_id = $2`, [world.tenantId, shop, two]);
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);

  const { assetVulnerabilityCounts, applicationVulnerabilityCounts } = require('../../vulnerability-reach-counts');
  const assets = await assetVulnerabilityCounts(world.mg, world.tenantId, [one, two, cluster]);
  assert.deepEqual([one, two, cluster].map((id) => assets.get(id).open), [5, 4, 5], 'the flaw of both counts once, on the server and on its cluster');
  const record = await s.reach.ofAsset(one, s.opts);
  assert.deepEqual([record.rows.map((row) => row.total), record.totals!.open], [[2], 5]);
  const members = await s.reach.ofAsset(cluster, s.opts);
  assert.deepEqual([members.member_totals!.open, members.packages[0].servers?.map(({ name }) => name)], [5, ['SRV-1', 'SRV-2']]);
  assert.equal((await applicationVulnerabilityCounts(world.mg, world.tenantId, [shop])).get(shop).open, 4);
  const app = await s.reach.ofApplication(shop, s.opts, ALL);
  assert.deepEqual([app.rows, app.totals!.open, app.packages[0].servers], [[], 4, [{ id: two, name: 'SRV-2' }]]);

  // The assistant reads the same lines, says what was read of a server, and where the packages are.
  const answer = await vulnerabilityUpdatesAnswer(s.updates, s.reach, { asset: one, limit: 1 }, s.opts, ALL, null) as any;
  assert.deepEqual([answer.items[0].package.name, answer.items[0].technology, answer.items[0].target.number, answer.package_check.state], ['openssl', null, '3.0.13-0ubuntu3.18', 'examined']);
  assert.match((await readAiLinuxPackagesNote(world.mg, world.tenantId)).linux_packages!, /3 packages to update.*get_vulnerability_updates/);

  const list = await s.updates.list({}, s.opts, ALL);
  // The first is closed in the package and open on the product; the product's own and the one kept for the subscribers are closed nowhere.
  assert.deepEqual([list.cves, list.cves_closed, list.cves_partly_closed, list.cves_not_closed], [5, 2, 1, 2], 'the totals of the view, too');
  const { items: _lines, ...said } = await vulnerabilityUpdatesAnswer(s.updates, s.reach, { limit: 1 }, s.opts, ALL, null) as any;
  assert.deepEqual([said.cves, said.cves_closed, said.cves_partly_closed, said.cves_not_closed], [5, 2, 1, 2], 'the assistant says the same');
  // Which ones, and where each stays open.
  const open = async (cves: 'partly_closed' | 'not_closed') => {
    const { cves: listed, total } = await vulnerabilityUpdatesAnswer(s.updates, s.reach, { cves }, s.opts, ALL, null) as any;
    return [total, listed.map((one: any) => [one.cve_id, one.updates.map((line: any) => [line.package?.name ?? line.technology.name, line.outcome]).sort()]).sort()];
  };
  assert.deepEqual(await open('partly_closed'), [1, [[cve(1), [['Appliance', 'to_confirm'], ['openssl', 'closed']]]]]);
  assert.deepEqual(await open('not_closed'), [2, [[cve(4), [['tomcat9', 'left']]], [cve(8), [['Appliance', 'to_confirm']]]]]);
  // The list has the rows of the product, says what the packages alone add, and finds the figures of the home tile.
  const counted = async (filters: Record<string, unknown>) => { const { cves, packages_cves, cves_total } = await s.list.list(filters, s.opts, ALL); return [cves, packages_cves, cves_total]; };
  assert.deepEqual([await counted({}), await counted({ state: 'to_review' })], [[2, 3, 5], [2, 3, 5]]);
  const tile = await vulnerabilityHomeSummary(s.opts, null, async () => ({ items: [] }));
  assert.deepEqual([(await counted({ exploited: 'yes', estate: '1' }))[2], (await counted({ severity: 'critical', estate: '1', from: new Date(Date.now() - 29 * DAY).toISOString().slice(0, 10) }))[2]], [tile.exploited, tile.critical_published.last_30_days]);
  // What is on a package is to review: another state has none of it.
  assert.deepEqual([await counted({ state: 'handled' }), await counted({ filters: JSON.stringify({ state: { filterType: 'set', values: ['handled'] } }) })], [[0, 0, 0], [0, 0, 0]]);
  // The filters of the page, on the packages.
  const packagesUnder = async (filters: Record<string, unknown>) => (await s.updates.list(filters, s.opts, ALL)).items.flatMap((item) => (item.package ? [[item.package.name, item.open.total]] : []));
  assert.deepEqual(await packagesUnder({ exploited: 'yes' }), [['openssl', 1]]);
  assert.deepEqual(await packagesUnder({ severity: 'high' }), [['linux', 1], ['openssl', 1]].sort());
  assert.deepEqual(await packagesUnder({ q: 'SSL' }), [['openssl', 2]]);
  assert.deepEqual(await packagesUnder({ q: cve(5) }), [['linux', 1]]);
  assert.deepEqual(await packagesUnder({ technology: product }), [], 'a package is no technology');
  assert.deepEqual((await packagesUnder({ application: shop })).length, 3);
  assert.deepEqual(await packagesUnder({ application_marks: 'critical,external_facing' }), [], 'no application is marked');
  await world.mg.query(`UPDATE applications SET external_facing = true WHERE id = $1`, [shop]);
  assert.deepEqual([await packagesUnder({ application_marks: 'external_facing' }), await packagesUnder({ application_marks: 'critical' })], [await packagesUnder({ application: shop }), []]);
  await world.mg.query(`UPDATE applications SET external_facing = false WHERE id = $1`, [shop]);
  assert.deepEqual(await packagesUnder({ filters: JSON.stringify({ asset: { filterType: 'set', values: [one] }, severity: { filterType: 'set', values: ['critical'] } }) }), [['openssl', 1]]);

  const line = list.items.find((item) => item.package?.name === 'openssl')!;
  const detail = await s.updates.detail({ update: line.id }, s.opts, ALL);
  assert.deepEqual([detail.servers_list.length, detail.applications_list!.map((app: any) => app.name), detail.cves.closed.map((c) => c.cve_id)], [2, ['Shop'], [cve(1), cve(2)]]);
  const reserved = await s.updates.detail({ update: list.items.find((item) => item.package?.name === 'tomcat9')!.id }, s.opts, null);
  assert.deepEqual([reserved.package!.reserved, reserved.cves.left.length, reserved.applications_list, reserved.applications_hidden], [{ total: 1, exploited: 0, severe: 0, version: '9.0.70-2ubuntu0.1+esm1' }, 1, null, 1]);
  const file = await s.updates.exportCsv({}, 'en', s.opts, ALL);
  assert.match(file.content.toString(), /openssl[^\n]*3\.0\.13-0ubuntu3\.18[^\n]*Ubuntu 24\.04/);
}

/** While the packages wait, the updates say it; an inventory without a Linux server says nothing. */
async function testSearchingSaid(world: World) {
  const s = services(world);
  const nvd = world.h.get('vulnerabilities/nvd-feed.service', 'NvdFeedService') as NvdFeedService;
  const real = nvd.packagesPending;
  let waiting = true;
  nvd.packagesPending = (id: string) => waiting && id === world.tenantId;
  try {
    const said = async () => (await s.reach.searching(s.opts)).packages;
    assert.equal(await said(), false, 'no server');
    await read(world, [host('WIN-1', [software('Igor Pavlov', '7-Zip', '24.08')], {}, { name: 'Windows Server 2022', version: '21H2', build: '10.0.20348' })]);
    await decideServer(world, 'WIN-1', { action: 'link', asset_id: await asset(world, 'WIN-1') });
    await apply(world);
    assert.equal(await said(), false, 'no list of packages');
    await estate(world);
    assert.equal(await said(), true);
    assert.equal(((await vulnerabilityUpdatesAnswer(s.updates, s.reach, {}, s.opts, ALL, null)) as any).searching.packages, true, 'the assistant says it');
    waiting = false;
    assert.equal(await said(), false, 'compared, or its reading failed');
  } finally {
    nvd.packagesPending = real;
  }
}

async function testWhatIsNotExamined(world: World) {
  const s = await estate(world);
  const state = async (name: string) => {
    const [row] = await world.mg.query(`SELECT h.package_check->>'state' AS state FROM asset_external_links h JOIN assets a ON a.id = h.asset_id WHERE h.tenant_id = $1 AND a.name = $2`, [world.tenantId, name]);
    return row?.state ?? null;
  };
  const before = await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual([before.waiting, before.updates, await state('SRV-1')], [true, 0, 'not_read'], 'nothing published was read yet');
  assert.deepEqual([(await s.list.notVerified({}, s.opts, ALL)).linux_servers.total, (await s.reach.ofAsset(s.servers[0], s.opts)).package_check!.state], [2, 'not_read']);

  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  // A few packages of a server, and a distribution whose advisories are not read.
  await read(world, [host('SRV-1', LIST.filter((item) => item.name !== 'libc6'), {}, NOBLE), host('SRV-2', LIST, {}, { name: 'Rocky Linux 9.4 (Blue Onyx)', version: '9.4', build: null })]);
  const judged = await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual([judged.updates, judged.technologies, await state('SRV-1'), await state('SRV-2')], [0, [], 'partial', 'not_examined'], 'their system still answers for them');
  const rocky = (await s.reach.ofAsset(s.servers[1], s.opts)).package_check!;
  assert.deepEqual([rocky.release, rocky.unfixed], ['Rocky Linux 9', null]);
  assert.deepEqual(await s.updates.packageCheck(s.servers[1], s.opts), rocky);

  // SUSE 16: its advisories exist, and lack updates. The record and the assistant say it is why.
  await read(world, [host('SRV-1', LIST, {}, NOBLE), host('SRV-2', LIST, {}, { name: 'SUSE Linux Enterprise Server 16.0', version: '16.0', build: null })]);
  await s.packages.judge(world.mg, world.tenantId);
  const sixteen = (await s.reach.ofAsset(s.servers[1], s.opts)).package_check!;
  assert.deepEqual([rocky.reason, sixteen.state, sixteen.reason, sixteen.release], [undefined, 'not_examined', 'incomplete_advisories', 'SUSE Linux Enterprise Server 16']);

  // A system the inventory does not name: its packages are known, and nothing says which advisories are theirs.
  await read(world, [host('SRV-1', LIST, {}, NOBLE), host('SRV-2', LIST, {}, { name: null, version: null, build: null })]);
  await s.packages.judge(world.mg, world.tenantId);
  const unnamed = (await s.reach.ofAsset(s.servers[1], s.opts)).package_check!;
  assert.deepEqual([unnamed.state, unnamed.release, unnamed.packages], ['not_examined', null, LIST.length]);
  assert.deepEqual((await s.list.notVerified({}, s.opts, ALL)).linux_servers.items.map(({ name }) => name), ['SRV-2']);
}

async function testTwoWorkspaces(world: World) {
  const s = await estate(world);
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  const [other] = await world.mg.query(`INSERT INTO tenants (id, slug, name, status, metadata, branding) VALUES (gen_random_uuid(), $1, 'Other', 'active', '{}', '{}') RETURNING id`, [`other-${world.tenantId.slice(0, 8)}`]);
  await world.mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [other.id]);
  assert.deepEqual([(await s.packages.judge(world.mg, other.id)).updates, (await s.updates.list({}, { ...s.opts, tenantId: other.id }, ALL)).total], [0, 0]);
  await world.mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [world.tenantId]);
  assert.equal((await s.updates.list({}, s.opts, ALL)).total, 3, 'the judgement of a workspace writes nothing in another');
}

async function testWhenItIsJudged(world: World) {
  const seen: string[] = [];
  world.h.get('technologies/technology-cpe-events', 'TechnologyCpeEvents').subscribePackages(async ({ tenantId }: { tenantId: string }) => { if (tenantId === world.tenantId) seen.push(tenantId); });
  await asset(world, 'SRV-1');
  await read(world, [host('SRV-1', LIST, {}, NOBLE)]);
  assert.equal(seen.length, 1, 'after a reading');
  await apply(world);
  assert.equal(seen.length, 2, 'and after its application');
}

/** Nobody publishes a severity with most flaws of the kernel: the NVD is asked for them once a server has one that is examined. */
async function testSeverityOfTheKernel(world: World) {
  const s = await estate(world);
  await world.mg.query(`UPDATE vulnerability_cves SET severity = NULL, cvss_score = NULL, nvd_status = NULL WHERE cve_id = $1`, [cve(5)]);
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  const asked: string[] = [];
  const item = {
    id: cve(5), published: '2024-05-01T00:00:00.000', lastModified: '2026-10-01T00:00:00.000', vulnStatus: 'Analyzed', descriptions: [{ lang: 'en', value: 'Flaw of the kernel' }],
    metrics: { cvssMetricV31: [{ type: 'Primary', cvssData: { baseScore: 7.8, baseSeverity: 'HIGH' } }] },
    configurations: [{ nodes: [{ cpeMatch: [{ vulnerable: true, criteria: 'cpe:2.3:o:linux:linux_kernel:*:*:*:*:*:*:*:*', versionEndExcluding: '6.9' }] }] }],
  };
  const runtime: FeedRuntime = {
    baseUrl: 'https://nvd.example/cves', apiKey: null, sleep: async () => undefined, now: () => Date.now(), spacingMs: 0, retryDelayMs: 0,
    fetch: (async (url: string) => {
      const product = new URL(url).searchParams.get('virtualMatchString')!.replace(/^cpe:2\.3:|(?::\*)+$/g, '');
      asked.push(product);
      const items = product === 'o:linux:linux_kernel' ? [{ cve: item }] : [];
      return new Response(JSON.stringify({ totalResults: items.length, vulnerabilities: items }));
    }) as unknown as typeof fetch,
  };
  // The feed on the transaction of the test, with the servers of this workspace alone.
  const runner = { connect: async () => undefined, release: async () => undefined, startTransaction: async () => undefined, commitTransaction: async () => undefined, rollbackTransaction: async () => undefined, manager: world.mg, query: (sql: string, params?: unknown[]) => world.mg.query(sql, params) };
  const source = { createQueryRunner: () => runner, query: runner.query, transaction: (run: any) => world.mg.transaction(run) } as unknown as DataSource;
  const matcher = world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService');
  const packages = { collect: async () => [], judge: s.packages.judge.bind(s.packages), writeCounts: s.packages.writeCounts.bind(s.packages) } as any;
  const feed = new NvdFeedService(source, { register: () => false } as any, matcher, { claim: async () => [], send: async () => undefined } as any, undefined, undefined, undefined, undefined, undefined, packages);
  (feed as any).tenantIds = async () => [world.tenantId];
  const kernel = async () => (await s.updates.list({}, s.opts, ALL)).items.filter((line) => line.package!.kernel).map((line) => [line.closed.total, line.closed.severe]);
  const technologies = async () => (await world.mg.query(`SELECT count(*)::int AS n FROM technologies WHERE tenant_id = $1`, [world.tenantId]))[0].n;
  const before = await technologies();

  await feed.run(runtime);
  assert.deepEqual([asked.includes('o:linux:linux_kernel'), await kernel()], [false, [[1, 0]]], 'no server is examined yet: the run ends with their judgement');
  await feed.run(runtime);
  assert.deepEqual([asked.filter((product) => product === 'o:linux:linux_kernel').length, await kernel()], [1, [[1, 1]]], 'the severity and the counts, in the same run');
  assert.deepEqual((await s.reach.ofAsset(s.servers[0], s.opts)).totals, { open: 4, severe: 3, exploited_severe: 1 });
  assert.equal(await technologies(), before, 'and no technology is created for it');

  await world.mg.query(`UPDATE asset_external_links SET package_check = NULL WHERE tenant_id = $1`, [world.tenantId]);
  assert.equal((await feed.followedProducts()).includes('o:linux:linux_kernel'), false, 'a workspace without a kernel examined asks for nothing more');
}

/** A flaw without a severity is shown as "Not rated": the filter finds it, in both views, in the address and for the assistant. */
async function testNotRated(world: World) {
  const s = await estate(world);
  await world.mg.query(`UPDATE vulnerability_cves SET severity = NULL, cvss_score = NULL WHERE cve_id = $1`, [cve(5)]);
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  const [system] = await world.mg.query(`SELECT technology_id, technology_version_id FROM asset_technologies WHERE tenant_id = $1 AND asset_id = $2 AND is_operating_system`, [world.tenantId, s.servers[0]]);
  await world.mg.query(`INSERT INTO vulnerability_cves (cve_id, cvss_score, severity, published_at) VALUES ($1, NULL, NULL, now()), ($2, 9, 'critical', now())`, [cve(8), cve(9)]);
  await world.mg.query(
    `INSERT INTO technology_vulnerabilities (tenant_id, technology_id, technology_version_id, cve_id, match_basis, state, matching, detected_at)
     SELECT $1, $2, $3, id, 'version_in_range', 'to_review', true, now() FROM unnest($4::text[]) AS id`, [world.tenantId, system.technology_id, system.technology_version_id, [cve(8), cve(9)]]);
  const rows = async (filters: object) => (await s.list.list({ alerts: 'all', ...filters }, s.opts, ALL)).items.map((item) => item.cve_id).sort();
  const updates = async (filters: object) => (await s.updates.list(filters, s.opts, ALL)).items.map((item) => item.package?.name);
  const model = (...values: string[]) => ({ filters: JSON.stringify({ severity: { filterType: 'set', values } }) });
  for (const asked of [model('unknown'), { severity: 'unknown' }]) assert.deepEqual([await rows(asked), await updates(asked)], [[cve(8)], ['linux']], JSON.stringify(asked));
  assert.deepEqual([await rows(model('unknown', 'critical')), await updates(model('unknown', 'critical'))], [[cve(8), cve(9)], ['openssl', 'linux']]);
  assert.deepEqual([await rows(model('critical')), await updates(model('critical'))], [[cve(9)], ['openssl']]);
  const input = VulnerabilityUpdatesInputSchema.parse({ severity: ['unknown'] });
  assert.deepEqual((await vulnerabilityUpdatesAnswer(s.updates, s.reach, input, s.opts, ALL, null) as any).items.map((item: any) => item.package.name), ['linux']);
}

/** Red Hat: only what was fixed is published, and the number without a fix is not known. */
async function testRedHat(world: World) {
  const rpm = (name: string, version: string) => software('Red Hat, Inc.', name, version, { package_format: 'rpm' });
  const s = await estate(world, { name: 'Red Hat Enterprise Linux 9.4 (Plow)', version: '9.4', build: null as unknown as string }, [
    rpm('glibc', '2.34-100.el9_4.2'), rpm('openssl', '3.0.7-27.el9'), rpm('openssl-libs', '3.0.7-27.el9'), rpm('kernel-core', '5.14.0-427.13.1.el9_4'),
  ]);
  const E = 'Red Hat:enterprise_linux:9::baseos';
  s.host.files.set(ADVISORY_FILES.redhat, zip([
    // An old flaw of `openssl-libs` alone: the advisories hold two groups, and an update is still one line.
    record('RHSA-0', [cve(2)], [{ name: 'openssl-libs', ecosystem: E, fixed: '1:3.0.1-1.el9' }]),
    record('RHSA-1', [cve(1)], [{ name: 'openssl', ecosystem: E, fixed: '1:3.0.7-28.el9_4' }, { name: 'openssl-libs', ecosystem: E, fixed: '1:3.0.7-28.el9_4' }]), record('RHSA-2', [cve(5)], [{ name: 'kernel-core', ecosystem: E, fixed: '5.14.0-503.11.1.el9_5' }, { name: 'perf', ecosystem: E, fixed: '5.14.0-503.11.1.el9_5' }]),
  ]));
  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  await s.packages.judge(world.mg, world.tenantId);
  const check = (await s.reach.ofAsset(s.servers[0], s.opts)).package_check!;
  assert.deepEqual([check.state, check.unfixed, check.unfixed_kernel, check.kernel], ['examined', null, null, { known: false, name: 'kernel-core', version: '5.14.0-427.13.1.el9_4' }]);
  assert.deepEqual((await s.updates.list({}, s.opts, ALL)).items.map((item) => [item.package!.name, item.package!.packages, item.target!.number, item.closed.total, item.to_confirm, item.package!.reasons]), [
    ['openssl', ['openssl', 'openssl-libs'], '3.0.7-28.el9_4', 1, 0, []], ['kernel', ['kernel-core'], '5.14.0-503.11.1.el9_5', 0, 1, ['kernel_unknown']],
  ], 'the kernel that runs is not known: the newest installed, to be confirmed');
}

/** SUSE: the modules of a service pack, the kernel that runs, LTSS, and who built a package, whichever server is read first. */
async function testSuse(world: World) {
  const s = await estate(world);
  const M = 'SUSE:Linux Enterprise Module for Basesystem 15';
  s.host.files.set(ADVISORY_FILES.suse, zip([
    suseRecord('SUSE-SU-1', [cve(1)], [`${M} SP7`], [{ 'openssl-3': '3.5.0-150700.5.56.1', libopenssl3: '3.5.0-150700.5.56.1' }]),
    suseRecord('SUSE-SU-2', [cve(5)], [`${M} SP7`], [{ 'kernel-default': '6.4.0-150700.53.28.1' }]),
    suseRecord('SUSE-SU-3', [cve(2)], ['SUSE:Linux Enterprise Server 15 SP6-LTSS', 'SUSE:Linux Enterprise Server for SAP Applications 15 SP6'], [{ sudo: '1.9.15p5-150600.3.15.1' }]),
    suseRecord('SUSE-SU-4', [cve(3)], ['SUSE:Multi Linux Manager Tools SLE-15'], [{ 'venv-salt-minion': '3006.0-150002.5.22.1' }]),
    suseRecord('SUSE-SU-5', [cve(4)], ['SUSE:Linux Enterprise Server 12 SP5-LTSS'], [{ 'libMagickCore-6_Q16-1': '6.8.8.1-71.200.1' }]),
  ]));
  const SUSE = 'SUSE LLC <https://www.suse.com/>';
  const list = (publisher: string, ...more: Array<[string, string]>) => [['glibc', '2.38-150600.14.32.1'], ...more].map(([name, version]) => software(publisher, name, version, { package_format: 'rpm' }));
  const sles = (name: string, publisher = SUSE) => host(name, list(publisher, ['openssl-3', '3.5.0-150700.5.45.2'], ['libopenssl3', '3.5.0-150700.5.45.2'], ['kernel-default', '6.4.0-150700.53.28.1'], ['kernel-default', '6.4.0-150700.53.16.1'], ['chromium', '143.0-bp157.2.3.1'],
    ['venv-salt-minion', '3006.0-150002.5.9.1'], ['libMagickCore-6_Q16-1', '6.8.8.1-19.1']), {},
    { name: 'SUSE Linux Enterprise Server 15 SP7', version: '15.7', build: '6.4.0-150700.53.16-default' });
  const sixth = (system: string) => host('SRV-2', list(SUSE, ['sudo', '1.9.15p5-150600.3.9.1']), {}, { name: system, version: '15.6', build: null });
  const linesOf = async (at: number) => (await s.reach.ofAsset(s.servers[at], s.opts)).packages.map((line) => [line.package.name, line.target_version, line.closed.total, line.package.reasons, line.package.reserved && [line.package.reserved.total, line.package.reserved.version]]);
  for (const first of [SUSE, 'Example Corp']) {
    await world.mg.query(`DELETE FROM inventory_installations WHERE tenant_id = $1`, [world.tenantId]);
    await world.mg.query(`DELETE FROM inventory_software WHERE tenant_id = $1`, [world.tenantId]);
    await read(world, [host('SRV-2', list(first, ['openssl-3', '1.0-1']), {}, { name: 'Rocky Linux 9.4 (Blue Onyx)', version: '9.4', build: null })], false);
    await read(world, [sles('SRV-1')], false);
    await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
    await s.packages.judge(world.mg, world.tenantId);
    assert.deepEqual((await linesOf(0)).sort((a, b) => Number(a[0] === 'venv-salt-minion') - Number(b[0] === 'venv-salt-minion')), [['openssl-3', '3.5.0-150700.5.56.1', 1, [], null], ['kernel-default', '6.4.0-150700.53.28.1', 1, ['restart'], null], ['venv-salt-minion', '3006.0-150002.5.22.1', 1, [], null]], `${first} first`);
    const check = (await s.reach.ofAsset(s.servers[0], s.opts)).package_check!;
    assert.deepEqual([check.state, check.release, check.unrecognised_names, check.unfixed, check.kernel], ['examined', 'SUSE Linux Enterprise Server 15 SP7', ['chromium', 'libMagickCore-6_Q16-1'], null, { known: true, name: 'kernel-default', version: '6.4.0-150700.53.16.1' }]);
  }
  // 15 SP6 after its general support: for the subscribers of LTSS, and an update like the others on SLES for SAP.
  const said: unknown[] = [];
  for (const system of ['SUSE Linux Enterprise Server 15 SP6', 'SUSE Linux Enterprise Server for SAP Applications 15 SP6']) {
    await read(world, [sixth(system)], false);
    await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
    await s.packages.judge(world.mg, world.tenantId);
    said.push(await linesOf(1));
  }
  assert.deepEqual(said, [[['sudo', null, 0, [], [1, '1.9.15p5-150600.3.15.1']]], [['sudo', '1.9.15p5-150600.3.15.1', 1, [], null]]]);
}

void runInventorySpec('linux packages', [testReadingOnceADay, testOneReleaseFails, testNewKernel, testTwoProcesses, testTurnedOff, testTheSwitch, testTheSwitchOfAMixedFleet, testReadingOrder, testNotRated, testSeverityOfTheKernel, testWhatIsLeftOut, testReadingFromAFolder, testMirrorDate, testServer, testOrderByApplication, testToConfirmAlone, testPackagesOfTheColumn, testOneCount, testSearchingSaid, testWhatIsNotExamined, testTwoWorkspaces, testWhenItIsJudged, testRedHat, testSuse]);
