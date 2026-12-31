// @database-spec
import * as assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { DataSource } from 'typeorm';
import { vulnerabilityUpdatesAnswer } from '../../../ai/ai-vulnerability-updates';
import { Features } from '../../../config/features';
import { application, apply, asset, contextOf, decideServer, host, read, refused, runInventorySpec, software, type World } from '../../../inventory/__tests__/inventory.fixtures';
import { ADVISORY_FILES, indexAddress, LinuxAdvisoriesFeedService, type LinuxFeedRuntime } from '../linux-advisories-feed.service';
import { DEFAULT_FILE_LIMITS } from '../public-files';
import { fileOf, syftFile, trivyFile, type Container } from './container-list.fixtures';
import { apkIndex, packageList, record, release, zip } from './linux-advisories.fixtures';

// The containers of an application (lot V7b of 26.12.5), from the files a person puts on it, against a real
// database, in transactions rolled back: their packages are judged as those of a server, their flaws count on
// their application, and nothing Kadratis did not examine is said to have none.

const cve = (n: number) => `CVE-2097-${72000 + n}`;
const ALL = { scope: undefined };
const V = 'Alpine:v3.20';

/** What Alpine publishes for these tests. */
function alpine(): Map<string, Buffer> {
  const [main, community] = release('Alpine Linux 3.20').indexes.map(indexAddress);
  return new Map([
    [main, apkIndex([['musl', '1.2.5-r1'], ['openssl', '3.3.6-r0'], ['libssl3', '3.3.6-r0', 'openssl'], ['nginx', '1.26.3-r0']])],
    [community, apkIndex([['nothing', '1-r0']])],
    [ADVISORY_FILES.alpine, zip([
      record(`ALPINE-${cve(1)}`, [cve(1)], [{ name: 'openssl', ecosystem: V, fixed: '3.3.5-r0' }]),
      record(`ALPINE-${cve(2)}`, [cve(2)], [{ name: 'openssl', ecosystem: V, fixed: '3.3.6-r0' }]),
      record(`ALPINE-${cve(3)}`, [cve(3)], [{ name: 'musl', ecosystem: V, fixed: '1.2.5-r1' }]),
      record(`ALPINE-${cve(4)}`, [cve(4)], [{ name: 'nginx', ecosystem: V, fixed: '1.26.3-r0' }]),
    ])],
  ]);
}
const runtimeOf = (files: Map<string, Buffer>): LinuxFeedRuntime => ({
  now: () => Date.now(), tmpDir: tmpdir(), userAgent: 'spec', limits: DEFAULT_FILE_LIMITS, mirror: null,
  fetch: (async (url: string) => (files.has(String(url)) ? new Response(new Uint8Array(files.get(String(url))!)) : new Response('gone', { status: 503 }))) as unknown as typeof fetch,
});

function services(world: World, files = alpine()) {
  const source = { createQueryRunner: () => world.h.dataSource.createQueryRunner(), query: (sql: string, params?: unknown[]) => world.mg.query(sql, params), transaction: (run: any) => world.mg.transaction(run) } as unknown as DataSource;
  const { LinuxPackagesService } = require('../linux-packages.service');
  const packages = new LinuxPackagesService(source, null, world.h.get('vulnerabilities/vulnerability-match.service', 'VulnerabilityMatchService')) as import('../linux-packages.service').LinuxPackagesService;
  packages.minimumPackages = 1;
  const feed = new LinuxAdvisoriesFeedService(source);
  return {
    packages,
    controller: world.h.get('vulnerabilities/vulnerabilities.controller', 'ApplicationContainersController') as import('../../vulnerabilities.controller').ApplicationContainersController,
    updates: world.h.get('vulnerabilities/vulnerability-updates.service', 'VulnerabilityUpdatesService') as import('../../vulnerability-updates.service').VulnerabilityUpdatesService,
    list: world.h.get('vulnerabilities/vulnerabilities.service', 'VulnerabilitiesService') as import('../../vulnerabilities.service').VulnerabilitiesService,
    reach: world.h.get('vulnerabilities/vulnerability-reach.service', 'VulnerabilityReachService') as import('../../vulnerability-reach.service').VulnerabilityReachService,
    opts: { manager: world.mg, tenantId: world.tenantId, userId: world.userId },
    async publish() {
      await feed.collect(await packages.estate(world.mg, world.tenantId), runtimeOf(files));
      return packages.judge(world.mg, world.tenantId);
    },
  };
}
const flaws = async (world: World) => {
  for (const [n, severity, score, exploited] of [[1, 'critical', 9.8, true], [2, 'high', 7.5, false], [3, 'medium', 5, false], [4, 'high', 8, false]] as const) {
    await world.mg.query(`INSERT INTO vulnerability_cves (cve_id, summary, cvss_score, severity, cvss_version, published_at, nvd_status, cisa_kev) VALUES ($1, 'Spec flaw', $2, $3, '3.1', now(), 'Analyzed', $4)`, [cve(n), score, severity, exploited]);
  }
};
const upload = (content: unknown, name = 'web.cdx.json') => ({ originalname: name, mimetype: 'application/json', buffer: Buffer.isBuffer(content) ? content : fileOf(content) }) as Express.Multer.File;

/** The image of nginx: Alpine's system, the package of nginx's own publisher, and what Node brought. */
const WEB: Container = {
  image: 'nginx', tag: '1.27-alpine', system: ['alpine', '3.20.3'], type: 'apk',
  packages: [['musl', '1.2.5-r1'], ['libssl3', '3.3.4-r0'], ['openssl', '3.3.4-r0'], ['nginx', '1.27.3-r1']], npm: [['express', '4.18.2'], ['left-pad', '1.3.0']],
};

async function testAnApplication(world: World) {
  const s = services(world);
  await flaws(world);
  const shop = await application(world, 'Shop');
  const put = await s.controller.put(shop, upload(syftFile(WEB)), world.ctx);
  assert.equal(put.replaced, false);
  const before = await s.reach.ofApplication(shop, s.opts, ALL);
  assert.deepEqual([before.containers!.map((one) => [one.name, one.version, one.file_name, one.system, one.packages, one.others, one.check]), before.packages], [
    [['nginx', '1.27-alpine', 'web.cdx.json', 'Alpine Linux 3.20', 4, [{ kind: 'npm', count: 2 }], null]], [],
  ]);
  assert.deepEqual([...(await s.packages.estate(world.mg, world.tenantId)).releases], ['Alpine Linux 3.20'], 'its distribution is read, for a workspace without a server');
  assert.deepEqual([(await s.packages.judge(world.mg, world.tenantId)).waiting, (await s.reach.ofApplication(shop, s.opts, ALL)).containers![0].check!.state], [true, 'not_read'], 'nothing published was read yet');
  assert.equal((await s.list.notVerified({}, s.opts, ALL)).containers.total, 1);

  assert.equal((await s.publish()).updates, 1);
  const found = await s.reach.ofApplication(shop, s.opts, ALL);
  const [container] = found.containers!;
  assert.deepEqual(container.check, { state: 'examined', release: 'Alpine Linux 3.20', packages: 4, unrecognised: 1, unrecognised_names: ['nginx'], unfixed: null, unfixed_kernel: null, kernel: null });
  assert.deepEqual([found.totals, found.packages.map((line) => [line.package.name, line.package.packages, line.installed_version, line.target_version, line.closed.total, line.containers])], [
    { open: 2, severe: 2, exploited_severe: 1 }, [['openssl', ['libssl3', 'openssl'], '3.3.4-r0', '3.3.6-r0', 2, [{ id: container.id, name: 'nginx', version: '1.27-alpine' }]]],
  ]);

  // The updates to make, their file, their panel, and that of a flaw.
  const list = await s.updates.list({}, s.opts, ALL);
  assert.deepEqual([list.items.map((item) => [item.package!.name, item.servers, item.containers, item.applications]), list.cves, (await s.list.notVerified({}, s.opts, ALL)).containers.total], [[['openssl', 0, 1, 1]], 2, 0]);
  const panel = await s.updates.detail({ update: list.items[0].id }, s.opts, ALL);
  assert.deepEqual([panel.servers_list, panel.applications_list!.map((one: any) => one.name), panel.containers_list!.map((one) => [one.name, one.application_id])], [[], ['Shop'], [['nginx', shop]]]);
  assert.match((await s.updates.exportCsv({}, 'en', s.opts, ALL)).content.toString(), /Containers,Why to confirm,Type,Software of,Server names,Application names,Exploited,Critical or high,Exact number unknown\r?\n[^\n]*openssl[^\n]*,1,,Package,,,Shop,1,2,\r?\n?$/);
  const flaw = await s.list.detail(cve(1), s.opts, ALL);
  assert.deepEqual([flaw.servers, flaw.applications, flaw.packages.map((line) => [line.name, line.servers, line.containers]), flaw.applications_list!.map((one) => [one.name, one.kind, one.container_name, one.technology_name])],
    [0, 1, [['openssl', 0, 1]], [['Shop', 'container', 'nginx:1.27-alpine', 'openssl']]]);
  const { applicationVulnerabilityCounts } = require('../../vulnerability-reach-counts');
  assert.deepEqual([(await applicationVulnerabilityCounts(world.mg, world.tenantId, [shop])).get(shop).open], [2], 'the number of the list of applications');
  assert.deepEqual([(await s.updates.list({ application: shop }, s.opts, ALL)).total, (await s.updates.list({ q: 'libssl' }, s.opts, ALL)).total], [1, 1]);
  const answer = await vulnerabilityUpdatesAnswer(s.updates, s.reach, { application: shop }, s.opts, ALL, null) as any;
  assert.deepEqual([answer.items[0].containers, answer.not_verified.containers.total, answer.application_containers.map((one: any) => [one.name, one.check.state, one.others])], [1, 0, [['nginx', 'examined', { npm: 2 }]]]);

  // The source turned off on the External feeds page: the container says why, and is among what is not verified.
  Features.LINUX_PACKAGES_FEED_ENABLED = false;
  try {
    await s.packages.judge(world.mg, world.tenantId);
    const silent = await s.reach.ofApplication(shop, s.opts, ALL);
    assert.deepEqual([silent.containers!.map(({ check }) => [check!.state, check!.reason, check!.release]), silent.packages, (await s.list.notVerified({}, s.opts, ALL)).containers.total], [[['not_examined', 'turned_off', 'Alpine Linux 3.20']], [], 1]);
  } finally {
    Features.LINUX_PACKAGES_FEED_ENABLED = true;
  }
  await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual((await s.reach.ofApplication(shop, s.opts, ALL)).packages.length, 1);
  const [again] = (await s.updates.list({}, s.opts, ALL)).items;
  await world.mg.query(`UPDATE applications SET criticality = 'business_critical' WHERE id = $1`, [shop]);
  assert.deepEqual([(await s.updates.list({ application_marks: 'critical' }, s.opts, ALL)).total, (await s.updates.list({ application_marks: 'external_facing' }, s.opts, ALL)).total], [1, 0]);

  // Who does not read the application learns that there is one, and neither its name nor its container's.
  const other = await world.mg.query(`INSERT INTO users (tenant_id, email, role_id, status) SELECT $1, 'other-containers@example.test', role_id, 'enabled' FROM users WHERE id = $2 RETURNING id`, [world.tenantId, world.userId]).then((rows: any[]) => rows[0].id);
  const narrow = { scope: { userId: other } } as any;
  assert.deepEqual((await s.updates.list({}, s.opts, narrow)).items.map((item) => [item.containers, item.applications, item.applications_hidden]), [[0, 0, 1]]);
  assert.deepEqual([(await s.updates.detail({ update: again.id }, s.opts, narrow)).containers_list, (await s.updates.detail({ update: again.id }, s.opts, null)).containers_list], [[], null]);
  assert.deepEqual((await s.list.detail(cve(1), s.opts, narrow)).applications_list, []);
  await assert.rejects(vulnerabilityUpdatesAnswer(s.updates, s.reach, { application: shop }, s.opts, narrow, null), /is not an application of this workspace/, 'the assistant says no more');
  await assert.rejects(s.reach.ofApplication(shop, s.opts, narrow), /not found/);
}

/** A newer list of the same image takes the place of the first; removed, it takes its flaws with it. */
async function testReplacedAndRemoved(world: World) {
  const s = services(world);
  await flaws(world);
  const judged: string[] = [];
  world.h.get('technologies/technology-cpe-events', 'TechnologyCpeEvents').subscribePackages(async ({ tenantId }: { tenantId: string }) => { if (tenantId === world.tenantId) judged.push(tenantId); });
  const [shop, blog] = [await application(world, 'Shop'), await application(world, 'Blog')];
  await s.controller.put(shop, upload(syftFile(WEB)), world.ctx);
  await s.controller.put(blog, upload(trivyFile(WEB)), world.ctx);
  assert.equal(judged.length, 2, 'judged after each file, without waiting for the day');
  assert.equal((await s.publish()).updates, 1);
  assert.deepEqual((await s.updates.list({}, s.opts, ALL)).items.map((item) => [item.containers, item.applications]), [[2, 2]], 'one line for the two applications');
  assert.equal((await s.reach.ofApplication(shop, s.opts, ALL)).packages[0].containers!.length, 1, 'each shows its own');

  const newer = await s.controller.put(shop, upload(syftFile({ ...WEB, tag: '1.28-alpine', packages: [['musl', '1.2.5-r0'], ['openssl', '3.3.6-r0']] })), world.ctx, { same_image: 'replace' });
  assert.equal(newer.replaced, true);
  const waiting = await s.reach.ofApplication(shop, s.opts, ALL);
  assert.deepEqual([waiting.containers!.map((one) => [one.version, one.check]), waiting.packages], [[['1.28-alpine', null]], []], 'what the file before said is gone at once');
  await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual((await s.reach.ofApplication(shop, s.opts, ALL)).packages.map((line) => line.package.name), ['musl']);

  const [container] = (await s.reach.ofApplication(shop, s.opts, ALL)).containers!;
  await refused(world, () => s.controller.remove(blog, container.id, world.ctx), 404);
  await s.controller.remove(shop, container.id, world.ctx);
  const after = await s.reach.ofApplication(shop, s.opts, ALL);
  assert.deepEqual([after.containers, after.packages, after.totals!.open], [[], [], 0]);
  assert.deepEqual((await s.updates.list({}, s.opts, ALL)).items.map((item) => [item.package!.name, item.containers]), [['openssl', 1]], 'before any new judgement');

  const history = await world.mg.query(`SELECT action, before_json->>'version' AS was, after_json->>'version' AS now, after_json->'packages' AS packages, parent_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'application_sboms' AND parent_id = $2 ORDER BY created_at, id`, [world.tenantId, shop]);
  assert.deepEqual(history.map((row: any) => [row.action, row.was, row.now, row.packages]).sort(), [['create', null, '1.27-alpine', 4], ['delete', '1.28-alpine', null, null], ['update', '1.27-alpine', '1.28-alpine', 2]], 'the history of the application has the three');

  // Out of service, an application has no flaw; back in service, its containers are judged again.
  const count = judged.length;
  await world.mg.query(`UPDATE applications SET status = 'disabled' WHERE id = $1`, [blog]);
  assert.deepEqual([(await s.updates.list({}, s.opts, ALL)).total, (await s.reach.ofApplication(blog, s.opts, ALL)).containers!.length], [0, 1], 'its file can still be removed');
  await s.packages.judge(world.mg, world.tenantId);
  await world.mg.query(`UPDATE applications SET status = 'enabled' WHERE id = $1`, [blog]);
  assert.equal((await s.reach.ofApplication(blog, s.opts, ALL)).containers![0].check, null, 'never said to be examined without its flaws');
  await world.h.get('technologies/technology-cpe-events', 'TechnologyCpeEvents').emitForSubjects(world.mg, world.tenantId, 'application', [blog]);
  assert.equal(judged.length, count + 1);
}

/** A flaw on the server and in the container of one application counts once; a server of a distribution that is not read is named. */
async function testWithServers(world: World) {
  const files = alpine();
  const debian = release('Debian 12');
  for (const index of debian.indexes) files.set(indexAddress(index), packageList([['openssl', '3.0.15-1~deb12u1'], ['libssl3', '3.0.15-1~deb12u1', 'openssl'], ['libc6', '2.36-9+deb12u4', 'glibc']]));
  files.set(ADVISORY_FILES.debian, zip([record(`DEBIAN-${cve(1)}`, [cve(1)], [{ name: 'openssl', ecosystem: 'Debian:12', fixed: '3.0.15-1~deb12u1' }])]));
  const s = services(world, files);
  await flaws(world);
  const deb = (name: string, version: string) => software('Debian', name, version, { package_format: 'deb' });
  const [one, two] = [await asset(world, 'SRV-1'), await asset(world, 'SRV-2')];
  await read(world, [host('SRV-1', [deb('libc6', '2.36-9+deb12u4'), deb('openssl', '3.0.14-1~deb12u2')], {}, { name: 'Debian GNU/Linux 12 (bookworm)', version: '12', build: null }),
    host('SRV-2', [software('Rocky', 'openssl', '3.0.7-27.el9', { package_format: 'rpm' })], {}, { name: 'Rocky Linux 9.4 (Blue Onyx)', version: '9.4', build: null })]);
  await decideServer(world, 'SRV-1', { action: 'link', asset_id: one });
  await decideServer(world, 'SRV-2', { action: 'link', asset_id: two });
  await apply(world);
  const shop = await application(world, 'Shop');
  for (const server of [one, two]) await world.mg.query(`INSERT INTO app_asset_assignments (tenant_id, app_instance_id, asset_id, role) SELECT $1, i.id, $3, 'web' FROM app_instances i WHERE i.tenant_id = $1 AND i.application_id = $2`, [world.tenantId, shop, server]);
  await s.controller.put(shop, upload(syftFile(WEB)), world.ctx);
  // The same package at the same version, on the server and in an image built on the same release.
  await s.controller.put(shop, upload(trivyFile({ image: 'worker', tag: '2', system: ['debian', '12.7'], type: 'deb', packages: [['libc6', '2.36-9+deb12u4'], ['openssl', '3.0.14-1~deb12u2'], ['libssl3', '3.0.14-1~deb12u2']] })), world.ctx);
  await s.controller.put(shop, upload(trivyFile({ image: 'tools', system: ['rocky', '9.3'], type: 'rpm', packages: [['openssl', '3.0.7-27.el9']] })), world.ctx);
  await s.publish();
  const found = await s.reach.ofApplication(shop, s.opts, ALL);
  assert.deepEqual([found.totals!.open, found.not_verified!.linux_servers.items.map(({ name }) => name), found.containers!.map((c) => [c.name, c.check!.state, c.check!.release])],
    [2, ['SRV-2'], [['nginx', 'examined', 'Alpine Linux 3.20'], ['tools', 'not_examined', 'Rocky Linux 9'], ['worker', 'examined', 'Debian 12']]]);
  assert.deepEqual(found.packages.filter((line) => line.package.release === 'Debian 12').map((line) => [line.package.packages, line.servers!.map(({ name }) => name), line.containers!.map(({ name }) => name)]), [[['libssl3', 'openssl'], ['SRV-1'], ['worker']]]);
  const list = await s.updates.list({}, s.opts, ALL);
  const { linux_servers, containers } = await s.list.notVerified({}, s.opts, ALL);
  assert.deepEqual([linux_servers.items.map(({ name }) => name), containers.items.map((one) => [one.name, one.application.name])], [['SRV-2'], [['tools', 'Shop']]]);
  assert.deepEqual(list.items.map((item) => [item.package!.release, item.servers, item.containers, item.applications]).sort(), [['Alpine Linux 3.20', 0, 1, 1], ['Debian 12', 1, 1, 1]]);
  assert.equal((await s.reach.ofAsset(one, s.opts)).totals!.open, 1, 'the server has its own flaws only');
}

/** Without the library every system has, a file does not list a system: nothing in it is said to be examined. */
async function testNotASystem(world: World) {
  const s = services(world);
  await flaws(world);
  const shop = await application(world, 'Shop');
  const system = { type: 'operating-system', name: 'alpine', version: '3.20.3' };
  const files: Array<[name: string, components: unknown[]]> = [
    ['npm-alone', [{ type: 'library', name: 'a', version: '1', purl: 'pkg:npm/a@1' }]],
    ['no-address', [{ type: 'library', name: 'openssl', version: '3.3.4-r0' }]],
    ['busybox', [{ type: 'library', name: 'busybox', version: '1.36.1-r29', purl: 'pkg:apk/alpine/busybox@1.36.1-r29?distro=alpine-3.20.3' }]],
  ];
  // More versions of a package than an image has: the one left out may be the one with the flaw, and nothing is said of the file.
  const versions = ['3.3.4-r0', ...Array.from({ length: 20 }, (_, n) => `3.3.${n + 6}-r0`)].reverse();
  files.push(['versions', [...versions.map((version) => ({ type: 'library', name: 'openssl', version, purl: `pkg:apk/alpine/openssl@${version}?distro=alpine-3.20.3` })), { type: 'library', name: 'musl', version: '1.2.5-r1', purl: 'pkg:apk/alpine/musl@1.2.5-r1?distro=alpine-3.20.3' }]]);
  for (const [name, components] of files) await s.controller.put(shop, upload({ bomFormat: 'CycloneDX', components: [system, ...components] }, `${name}.cdx.json`), world.ctx);
  await s.controller.put(shop, upload(syftFile(WEB)), world.ctx);
  await s.publish();
  assert.deepEqual((await s.reach.ofApplication(shop, s.opts, ALL)).containers!.map((one) => [one.name, one.check!.state, one.check!.reason]), [['busybox', 'partial', undefined], ['nginx', 'examined', undefined], ['no-address', 'partial', undefined], ['npm-alone', 'partial', undefined], ['versions', 'partial', 'many_versions']]);
  const answer = await vulnerabilityUpdatesAnswer(s.updates, s.reach, { application: shop }, s.opts, ALL, null) as any;
  assert.deepEqual([answer.not_verified.containers.total, answer.application_containers.map((one: any) => one.check.state).sort()], [4, ['examined', 'partial', 'partial', 'partial', 'partial']], 'the assistant says the same');
}

/** Files at the limit, and one that cannot be judged: neither stops the other containers nor the servers. */
async function testNoneStopsTheOthers(world: World) {
  const files = alpine();
  const debian = release('Debian 12');
  for (const index of debian.indexes) files.set(indexAddress(index), packageList([['openssl', '3.0.15-1~deb12u1'], ['libc6', '2.36-9+deb12u4', 'glibc']]));
  files.set(ADVISORY_FILES.debian, zip([record(`DEBIAN-${cve(1)}`, [cve(1)], [{ name: 'openssl', ecosystem: 'Debian:12', fixed: '3.0.15-1~deb12u1' }])]));
  const s = services(world, files);
  await flaws(world);
  const deb = (name: string, version: string) => software('Debian', name, version, { package_format: 'deb' });
  const server = await asset(world, 'SRV-1');
  await read(world, [host('SRV-1', [deb('libc6', '2.36-9+deb12u4'), deb('openssl', '3.0.14-1~deb12u2')], {}, { name: 'Debian GNU/Linux 12 (bookworm)', version: '12', build: null })]);
  await decideServer(world, 'SRV-1', { action: 'link', asset_id: server });
  await apply(world);
  const shop = await application(world, 'Shop');
  const put = (name: string, packages: string) => world.mg.query(
    `INSERT INTO application_sboms (tenant_id, application_id, name, file_name, system, packages) VALUES ($1, $2, $3, 'x.json', 'Debian 12', '[["libc6", "2.36-9+deb12u4"], ["openssl", "3.0.14-1~deb12u2"]]'::jsonb || ${packages})`, [world.tenantId, shop, name]);
  for (const name of ['large-1', 'large-2', 'large-3']) await put(name, `(SELECT jsonb_agg(jsonb_build_array('${name}-' || n, '1-1')) FROM generate_series(1, 49998) AS g(n))`);
  await s.publish();
  const states = async () => (await s.reach.ofApplication(shop, s.opts, ALL)).containers!.map((one) => [one.name, one.check?.state]);
  assert.deepEqual(await states(), [['large-1', 'examined'], ['large-2', 'examined'], ['large-3', 'examined']]);
  const updates = async () => (await s.updates.list({}, s.opts, ALL)).items.map((item) => [item.package!.name, item.servers, item.containers]);
  assert.deepEqual(await updates(), [['openssl', 1, 3]]);

  await world.mg.query(`DELETE FROM application_sboms WHERE tenant_id = $1 AND name <> 'large-1'`, [world.tenantId]);
  await put('broken', `'[["openssl"]]'`);
  await s.packages.judge(world.mg, world.tenantId);
  assert.deepEqual([await states(), await updates(), (await s.list.notVerified({}, s.opts, ALL)).containers.total], [[['broken', 'failed'], ['large-1', 'examined']], [['openssl', 1, 1]], 1]);
}

/** Two tags of one image: what the file would replace is named, and the person chooses. */
async function testSameImage(world: World) {
  const s = services(world);
  const shop = await application(world, 'Shop');
  const file = (tag: string, at: string | null, name = 'postgres') => upload({
    bomFormat: 'CycloneDX', metadata: { ...(at ? { timestamp: at } : {}), component: { type: 'container', name: `${name}:${tag}` } },
    components: [{ type: 'operating-system', name: 'alpine', version: '3.20.3' }, { type: 'library', name: 'musl', version: '1.2.5-r1', purl: 'pkg:apk/alpine/musl@1.2.5-r1' }],
  });
  const put = (tag: string, at: string | null, choice?: Record<string, string>) => s.controller.put(shop, file(tag, at), world.ctx, choice);
  const asked = async (tag: string, at: string | null, choice?: Record<string, string>) => {
    const error: any = await put(tag, at, choice).then(() => assert.fail('asked'), (caught) => caught);
    assert.deepEqual([error.getStatus(), error.getResponse().code], [409, 'CONTAINER_LIST_SAME_IMAGE']);
    return error.getResponse().params;
  };
  const held = async () => (await s.reach.ofApplication(shop, s.opts, ALL)).containers!.map((one) => one.version).sort();
  const first = await put('15', '2026-12-03T10:00:00Z');
  assert.deepEqual(await asked('16', '2026-12-20T10:00:00Z'), { id: first.id, name: 'postgres:15', date: '2026-12-03T10:00:00.000Z', file_name: 'postgres:16', file_date: '2026-12-20T10:00:00.000Z', older: false, other_tag: true });
  assert.deepEqual(await held(), ['15'], 'nothing is saved before the choice');
  const second = await put('16', '2026-12-20T10:00:00Z', { same_image: 'keep' });
  assert.deepEqual([second.replaced, await held()], [false, ['15', '16']]);

  // The same tag first, else the one whose tag begins the same, else the latest; and an older file says so.
  const older = await asked('15', '2026-11-30T10:00:00Z');
  assert.deepEqual([older.id, older.older, older.other_tag], [first.id, true, false]);
  const near = await asked('15.10', '2026-12-21T10:00:00Z');
  assert.deepEqual([near.id, near.name, near.other_tag], [first.id, 'postgres:15', false], 'not the latest one');
  const other = await asked('17', '2026-12-22T10:00:00Z');
  assert.deepEqual([other.id, other.other_tag], [second.id, true]);
  assert.equal((await asked('17', '2026-12-22T10:00:00Z', { same_image: 'replace' })).id, second.id, 'with another tag, the one that goes has to be named');
  // The one that was named, and no other that took its place since.
  assert.equal((await asked('17', '2026-12-22T10:00:00Z', { same_image: 'replace', replaces: first.id })).id, second.id);
  assert.deepEqual([(await put('17', '2026-12-22T10:00:00Z', { same_image: 'replace', replaces: second.id })).replaced, await held()], [true, ['15', '17']]);
  await refused(world, () => put('18', null, { same_image: 'other' }), 400);
  assert.equal((await s.controller.put(shop, file('1', null, 'redis'), world.ctx, { same_image: 'replace' })).replaced, false, 'nothing to replace');
}

async function testRefusals(world: World) {
  const s = services(world);
  const shop = await application(world, 'Shop');
  await refused(world, () => s.controller.put(shop, undefined, world.ctx), 400);
  for (const [content, code] of [['<bom/>', 'NOT_JSON'], ['{"spdxVersion":"SPDX-2.3"}', 'SPDX'], ['{"a":1}', 'NOT_CYCLONEDX'], ['{"bomFormat":"CycloneDX","components":[]}', 'NO_COMPONENT']] as const) {
    await refused(world, () => s.controller.put(shop, upload(Buffer.from(content)), world.ctx), 400, `CONTAINER_LIST_${code}`);
  }
  // Nothing of a file without a system or a name is lost: what it is comes from its own name, and its packages wait for a system.
  await s.controller.put(shop, upload({ bomFormat: 'CycloneDX', components: [{ type: 'library', name: 'a', version: '1', purl: 'pkg:npm/a@1' }] }, 'front-end.cdx.json'), world.ctx);
  await s.packages.judge(world.mg, world.tenantId);
  const [found] = (await s.reach.ofApplication(shop, s.opts, ALL)).containers!;
  assert.deepEqual([found.name, found.system, found.packages, found.others, found.check!.state], ['front-end', null, 0, [{ kind: 'npm', count: 1 }], 'not_examined']);
  // Another workspace neither sees it nor reaches it.
  const [other] = await world.mg.query(`INSERT INTO tenants (id, slug, name, status, metadata, branding) VALUES (gen_random_uuid(), $1, 'Other', 'active', '{}', '{}') RETURNING id`, [`other-${world.tenantId.slice(0, 8)}`]);
  await world.mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [other.id]);
  await refused(world, () => s.controller.remove(shop, found.id, contextOf(world.mg, other.id, world.userId)), 404);
  await refused(world, () => s.controller.put(shop, upload(syftFile(WEB)), contextOf(world.mg, other.id, world.userId)), 404);
  assert.deepEqual([(await s.packages.judge(world.mg, other.id)).servers, (await s.list.notVerified({}, { ...s.opts, tenantId: other.id }, ALL)).containers.total], [0, 0]);
  await world.mg.query(`SELECT set_config('app.current_tenant', $1, true)`, [world.tenantId]);
  assert.equal((await s.reach.ofApplication(shop, s.opts, ALL)).containers!.length, 1);
}

void runInventorySpec('application containers', [testAnApplication, testReplacedAndRemoved, testWithServers, testNotASystem, testNoneStopsTheOthers, testSameImage, testRefusals]);
