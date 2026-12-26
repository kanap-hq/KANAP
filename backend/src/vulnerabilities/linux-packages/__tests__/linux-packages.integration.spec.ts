// @database-spec
import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { DataSource } from 'typeorm';
import { application, apply, asset, decideServer, host, read, runInventorySpec, software, technology, type World } from '../../../inventory/__tests__/inventory.fixtures';
import { vulnerabilityUpdatesAnswer } from '../../../ai/ai-vulnerability-updates';
import { readAiLinuxPackagesNote } from '../../../ai/query/ai-vulnerabilities.query';
import { feedReadStates } from '../../../installation/feeds-installation-status';
import { ADVISORY_FILES, indexAddress, LinuxAdvisoriesFeedService, type LinuxFeedRuntime } from '../linux-advisories-feed.service';
import { packageList, record, release as releaseOf, tarXz, ubuntuRecord, zip } from './linux-advisories.fixtures';
import { DEFAULT_FILE_LIMITS } from '../public-files';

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
  const source = { query: (sql: string, params?: unknown[]) => world.mg.query(sql, params), transaction: (run: any) => world.mg.transaction(run) } as unknown as DataSource;
  const { LinuxPackagesService } = require('../linux-packages.service');
  return {
    feed: new LinuxAdvisoriesFeedService(source),
    packages: new LinuxPackagesService(source, null, world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService')) as import('../linux-packages.service').LinuxPackagesService,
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
  assert.equal(cut.status, 'failed');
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
  assert.match((await s.feed.collect(used, runtimeOf(s.host, now + 4 * DAY)))[0].error!, /says nothing/);
  assert.equal(await rows(), held);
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
    copy(ADVISORY_FILES.ubuntu, tarXz([ubuntuRecord(cve(1), [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5', versions: ['3.0.13-0ubuntu3.4'] }])]));
    assert.equal((await run()).status, 'updated', 'without waiting for the next day');
    assert.equal((await s.packages.judge(world.mg, world.tenantId)).updates, 1);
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
  assert.deepEqual(record.packages.map((line) => [line.package.name, line.package.packages]), [['openssl', ['libssl3t64', 'openssl']], ['linux', ['linux-image-6.8.0-31-generic']], ['tomcat9', ['tomcat9']]]);

  // The page of the vulnerabilities leaves them to the other view, and says how many.
  const page = await s.list.list({}, s.opts, ALL);
  assert.deepEqual([page.items.filter((item) => [1, 2, 4, 5].map(cve).includes(item.cve_id)), page.packages_cves], [[], 4]);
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
  const answer = await vulnerabilityUpdatesAnswer(s.updates, { asset: one, limit: 1 }, s.opts, ALL, null) as any;
  assert.deepEqual([answer.items[0].package.name, answer.items[0].technology, answer.items[0].target.number, answer.package_check.state], ['openssl', null, '3.0.13-0ubuntu3.18', 'examined']);
  assert.match((await readAiLinuxPackagesNote(world.mg, world.tenantId)).linux_packages!, /3 packages to update.*get_vulnerability_updates/);

  const list = await s.updates.list({}, s.opts, ALL);
  assert.deepEqual([list.cves, list.cves_closed], [5, 3], 'the totals of the view, too');
  // The filters of the page, on the packages.
  const packagesUnder = async (filters: Record<string, unknown>) => (await s.updates.list(filters, s.opts, ALL)).items.flatMap((item) => (item.package ? [[item.package.name, item.open.total]] : []));
  assert.deepEqual(await packagesUnder({ exploited: 'yes' }), [['openssl', 1]]);
  assert.deepEqual(await packagesUnder({ severity: 'high' }), [['linux', 1], ['openssl', 1]].sort());
  assert.deepEqual(await packagesUnder({ q: 'SSL' }), [['openssl', 2]]);
  assert.deepEqual(await packagesUnder({ q: cve(5) }), [['linux', 1]]);
  assert.deepEqual(await packagesUnder({ technology: product }), [], 'a package is no technology');
  assert.deepEqual((await packagesUnder({ application: shop })).length, 3);
  assert.deepEqual(await packagesUnder({ filters: JSON.stringify({ asset: { filterType: 'set', values: [one] }, severity: { filterType: 'set', values: ['critical'] } }) }), [['openssl', 1]]);

  const line = list.items.find((item) => item.package?.name === 'openssl')!;
  const detail = await s.updates.detail({ update: line.id }, s.opts, ALL);
  assert.deepEqual([detail.servers_list.length, detail.applications_list!.map((app: any) => app.name), detail.cves.closed.map((c) => c.cve_id)], [2, ['Shop'], [cve(1), cve(2)]]);
  const reserved = await s.updates.detail({ update: list.items.find((item) => item.package?.name === 'tomcat9')!.id }, s.opts, null);
  assert.deepEqual([reserved.package!.reserved, reserved.cves.left.length, reserved.applications_list, reserved.applications_hidden], [{ total: 1, exploited: 0, severe: 0, version: '9.0.70-2ubuntu0.1+esm1' }, 1, null, 1]);
  const file = await s.updates.exportCsv({}, 'en', s.opts, ALL);
  assert.match(file.content.toString(), /openssl[^\n]*3\.0\.13-0ubuntu3\.18[^\n]*Ubuntu 24\.04/);
}

async function testWhatIsNotExamined(world: World) {
  const s = await estate(world);
  const state = async (name: string) => {
    const [row] = await world.mg.query(`SELECT h.package_check->>'state' AS state FROM asset_external_links h JOIN assets a ON a.id = h.asset_id WHERE h.tenant_id = $1 AND a.name = $2`, [world.tenantId, name]);
    return row?.state ?? null;
  };
  const before = await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual([before.waiting, before.updates, await state('SRV-1')], [true, 0, 'not_read'], 'nothing published was read yet');
  assert.deepEqual([(await s.updates.list({}, s.opts, ALL)).servers_not_examined, (await s.reach.ofAsset(s.servers[0], s.opts)).package_check!.state], [2, 'not_read']);

  await s.feed.collect(await estateOf(world, s), runtimeOf(s.host));
  // A few packages of a server, and a distribution whose advisories are not read.
  await read(world, [host('SRV-1', LIST.filter((item) => item.name !== 'libc6'), {}, NOBLE), host('SRV-2', LIST, {}, { name: 'Rocky Linux 9.4 (Blue Onyx)', version: '9.4', build: null })]);
  const judged = await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual([judged.updates, judged.technologies, await state('SRV-1'), await state('SRV-2')], [0, [], 'partial', 'not_examined'], 'their system still answers for them');
  const rocky = (await s.reach.ofAsset(s.servers[1], s.opts)).package_check!;
  assert.deepEqual([rocky.release, rocky.unfixed], ['Rocky Linux 9', null]);
  assert.deepEqual(await s.updates.packageCheck(s.servers[1], s.opts), rocky);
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

void runInventorySpec('linux packages', [testReadingOnceADay, testReadingFromAFolder, testServer, testOneCount, testWhatIsNotExamined, testTwoWorkspaces, testWhenItIsJudged, testRedHat]);
