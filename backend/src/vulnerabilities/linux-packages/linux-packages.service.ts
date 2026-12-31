import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { EventLoopShare } from '../../common/event-loop-share';
import { withTenant } from '../../common/tenant-runner';
import { feedSwitchNow } from '../../installation/feeds-installation-settings';
import { InstallationSettingsService } from '../../installation/installation-settings.service';
import { connectionsFirst, operatingSystemOf } from '../../inventory/inventory-plan';
import { withoutNestedLoops } from '../../inventory/inventory-statement';
import { INVENTORY_HOST_TYPE } from '../../inventory/inventory.types';
import type { ObservedHost } from '../../inventory/server-recognition';
import { assetInServiceSql, inServiceSql } from '../../technologies/technology-reach.service';
import { VulnerabilityMatchService, type RaisedCve } from '../vulnerability-match.service';
import type { PackageAdvisories, PackageFix } from './advisory-collector';
import { OTHER_VERSIONS } from './container-list';
import { ADVISORIES, defaultLinuxFeedRuntime, LinuxAdvisoriesFeedService, publishedReadings, type LinuxEstate, type LinuxFeedRuntime, type LinuxFeedSummary } from './linux-advisories-feed.service';
import { debKernelKey, lacksAdvisories, linuxReleaseOf, type LinuxRelease } from './linux-releases';
import { WRITE_PACKAGE_COUNTS } from '../vulnerability-reach-counts';
import type { IndexedSource } from './package-index';
import { ReleaseJudge, tellsKernel, type InstalledPackage, type PackageVerdict } from './package-judge';
import type { PackageFamily } from './package-version-order';

/**
 * What the judgement says of one server, beside its packages to update (`asset_external_links.package_check`), or of
 * one container of an application (`application_sboms.package_check`):
 * - `examined`: its packages answer for it, in the place of its system and of what its distribution shipped;
 * - `partial`: the inventory, or the file of a container, lists some packages, and not those every system has: they
 *   answer for nothing. The image of a single program, without a C library, is one of them, and so is a file with more
 *   versions of a package than an image has, which are not all kept;
 * - `not_examined`: Kadratis does not read the advisories of its distribution, or their source is turned off;
 * - `not_read`: it does, and has not read them yet;
 * - `failed`: the judgement of this container alone did not succeed.
 * Without a list of packages there is no judgement at all (null).
 */
export type PackageCheck = {
  state: 'examined' | 'partial' | 'not_examined' | 'not_read' | 'failed';
  /**
   * - `incomplete_advisories`: not examined, although advisories exist: the ones Kadratis can read lack updates the
   *   distribution published;
   * - `turned_off`: not examined, as the installation turned off the packages of the Linux distributions;
   * - `many_versions`: partial, as the file has more versions of a package than are kept.
   */
  reason?: 'incomplete_advisories' | 'turned_off' | 'many_versions';
  /** Null: the inventory of a server, or the list of components of a container, does not name its system. */
  release: string | null;
  packages: number;
  /** Packages the advisories do not cover, or not in these versions, and the first of their names. */
  unrecognised: number;
  unrecognised_names: string[];
  /** Flaws known without a fix, those of the kernel apart. Null when the distribution does not publish them. */
  unfixed: number | null;
  unfixed_kernel: number | null;
  /**
   * The kernel judged: the one that runs, the newest installed when the inventory does not say, or none (`version`
   * null). `missing` says why none is:
   * - `not_listed`: the inventory does not list its package;
   * - `not_read`: the advisories were read before a server ran it, and are to be read again;
   * - `not_published`: the distribution publishes next to nothing of its kernel (Alpine);
   * - `foreign`: it is not the distribution's.
   * Null when the inventory names no kernel at all.
   */
  kernel: { known: boolean; name: string | null; version: string | null; missing?: 'not_listed' | 'not_read' | 'not_published' | 'foreign' } | null;
};

export type LinuxJudgement = {
  /** False: the source is turned off. What changed of judge is then no news (`matchTenant`, `silent`). */
  on: boolean;
  servers: number;
  updates: number;
  raised: RaisedCve[];
  /** The technologies whose links changed of judge: they are matched again. */
  technologies: string[];
  /** A server waits for a release, or for a kernel, that was never read. */
  waiting: boolean;
};

/** A list without the package every system of the family has, or shorter than the smallest of them, is not the list of a system. */
const SYSTEM_PACKAGE: Record<PackageFamily, string> = { deb: 'libc6', rpm: 'glibc', apk: 'musl' };
/** The kernel of an image of Ubuntu, by series and flavour (`6.8.0-generic`). */
const imageKey = (name: string) => debKernelKey(name.replace(/^linux-image-(?:unsigned-)?/, ''));
const NAMES_SHOWN = 50;
/** The packages of containers judged together: a file holds 50,000 at most, and an application 200 containers. */
const PACKAGES_AT_ONCE = 50_000;
const BATCH = 200;

type Host = {
  id: string; asset_id: string; source: string; os: ObservedHost['os'] | null; package_check: PackageCheck | null; packaged_link_ids: string[] | null;
  label: string; release: LinuxRelease | null; packages: number;
};
/** A container of an application in service, from its list of components. */
type Container = { id: string; label: string | null; release: LinuxRelease | null; packages: number; libraries: string[]; cut: boolean };
/** What one pass judges: the servers or not, these containers, and those said to have failed; nothing while the source is turned off (`on`). */
type Pass = { on: boolean; servers: boolean; containers: Container[]; failed: Container[] };
/** What one release is judged for: its servers, then its containers, both named by their place in that order. */
type Carriers = { hosts: Host[]; containers: Container[] };
type PackageRow = { name: string; publisher: string | null; version: string; on: number[] };
type Line = { source: string; version: string; kernel: boolean; packages: Set<string>; verdict: PackageVerdict; on: Set<number> };
type WrittenLine = Line & { release: string; asset_ids: string[]; sbom_ids: string[] };

/** What the judgement adds up for one server or one container. */
type Tally = { names: string[]; unrecognised: number; open: Set<PackageVerdict>; unfixed: Set<PackageVerdict>; kernel: PackageCheck['kernel']; kernelVerdict: PackageVerdict | null };

/**
 * The packages of the Linux servers and of the applications' containers, compared with what their
 * distribution publishes (lot V7 of 26.12.5). The lists come from the software inventory
 * (`inventory_installations`) and from the files a person put on an application (`application_sboms`), and
 * never leave; the public data is read by `LinuxAdvisoriesFeedService`.
 *
 * One pass judges the whole workspace: each distinct package of a release once, whatever the number of
 * servers and containers that have it. What there is to update goes to `package_updates`, the rest of what a server needs
 * to say to `package_check`. The packages of a server replace, for it, the links its distribution
 * answers for: its system, and the products the inventory tied to packages it recognises
 * (`packaged_link_ids`, read by the counts and by the matching). A flaw then counts once.
 *
 * It runs in the vulnerability feed's pass, before the matching, and after an inventory was read or
 * applied. No e-mail speaks of a package.
 *
 * Turned off on the External feeds page, no package is judged: the lines go, every server and container says why, and
 * its system and its products are compared with the other sources again (`NvdFeedService.followLinuxSwitch`).
 */
@Injectable()
export class LinuxPackagesService {
  private readonly logger = new Logger(LinuxPackagesService.name);
  private reading: Promise<LinuxFeedSummary[]> | null = null;
  /** The smallest system of these distributions, without a kernel, has about 90 packages. The specs write shorter lists. */
  minimumPackages = 80;

  constructor(
    private readonly dataSource: DataSource,
    private readonly feed: LinuxAdvisoriesFeedService,
    private readonly matcher: VulnerabilityMatchService,
    /** The switch as stored now, whichever process moved it. Specs that build the service by hand leave it out. */
    @Optional() private readonly settings?: InstallationSettingsService,
  ) {}

  private on(): Promise<boolean> {
    return feedSwitchNow(this.settings, 'linux_packages_feed_enabled');
  }

  /** Reads what the distributions publish, for the releases the workspaces `tenantIds` have. One reading at a time; it never throws. */
  collect(tenantIds: () => Promise<string[]>, runtime: LinuxFeedRuntime = defaultLinuxFeedRuntime()): Promise<LinuxFeedSummary[]> {
    this.reading ??= this.readAll(tenantIds, runtime).catch((error): LinuxFeedSummary[] => {
      this.logger.warn(`[linux-packages] reading: ${String(error?.message ?? error).slice(0, 300)}`);
      return [];
    }).finally(() => { this.reading = null; });
    return this.reading;
  }

  /** The first reading a server waits for is running. */
  isReading(): boolean {
    return this.reading !== null;
  }

  private async readAll(tenantIds: () => Promise<string[]>, runtime: LinuxFeedRuntime): Promise<LinuxFeedSummary[]> {
    if (!(await this.on())) return [];
    const estate: LinuxEstate = { releases: new Set(), kernels: new Set() };
    for (const tenantId of await tenantIds()) {
      const own = await withTenant(this.dataSource, tenantId, (mg) => this.estate(mg, tenantId));
      for (const release of own.releases) estate.releases.add(release);
      for (const kernel of own.kernels) estate.kernels.add(kernel);
    }
    return estate.releases.size > 0 ? this.feed.collect(estate, runtime, () => this.on()) : [];
  }

  /** The releases of the servers and containers of one workspace whose packages are known, and the kernels of Ubuntu its servers have. */
  async estate(mg: EntityManager, tenantId: string): Promise<LinuxEstate> {
    const hosts = (await this.hosts(mg, tenantId)).filter((host) => host.release);
    const ubuntu = hosts.filter((host) => host.release!.source === 'ubuntu').map(({ id }) => id);
    const images: Array<{ name: string }> = ubuntu.length === 0 ? [] : await mg.query(
      `SELECT DISTINCT s.name FROM inventory_software s JOIN inventory_installations i ON i.tenant_id = s.tenant_id AND i.software_id = s.id AND i.missing_since IS NULL AND i.host_id = ANY($2::uuid[])
        WHERE s.tenant_id = $1 AND s.package_format IS NOT NULL AND s.name LIKE 'linux-image-%'`,
      [tenantId, ubuntu],
    );
    return {
      releases: new Set([...hosts, ...(await this.containers(mg, tenantId)).filter(({ release }) => release)].map(({ release }) => release!.label)),
      kernels: new Set(images.map(({ name }) => imageKey(name)).filter((key): key is string => !!key)),
    };
  }

  /** The machine that speaks for each server in service: the one with a list of packages, a connection before a file. */
  private async hosts(mg: EntityManager, tenantId: string): Promise<Host[]> {
    const rows: Array<Omit<Host, 'label' | 'release'>> = await withoutNestedLoops(mg,
      `SELECT h.id, h.asset_id, h.source, h.observed->'os' AS os, h.package_check, h.packaged_link_ids, COALESCE(p.packages, 0) AS packages
         FROM asset_external_links h
         JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = h.asset_id
         LEFT JOIN (SELECT i.host_id, count(*)::int AS packages FROM inventory_installations i
                      JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id AND s.package_format IS NOT NULL
                     WHERE i.tenant_id = $1 AND i.missing_since IS NULL GROUP BY i.host_id) p ON p.host_id = h.id
        WHERE h.tenant_id = $1 AND h.external_type = '${INVENTORY_HOST_TYPE}' AND h.state IN ('linked', 'missing') AND h.observed IS NOT NULL
          AND ${assetInServiceSql('a')}
        ORDER BY h.asset_id, (h.state = 'linked') DESC, h.last_seen_at DESC NULLS LAST, h.id`,
      [tenantId],
    );
    const chosen = new Map<string, Host>();
    for (const row of rows.sort(connectionsFirst)) {
      if (row.packages === 0 || chosen.has(row.asset_id)) continue;
      const label = operatingSystemOf(row.os ?? { name: null, version: null, build: null })?.label ?? '';
      chosen.set(row.asset_id, { ...row, label, release: linuxReleaseOf(label, row.os?.name) });
    }
    return Array.from(chosen.values());
  }

  private async containers(mg: EntityManager, tenantId: string): Promise<Container[]> {
    const rows: Array<Omit<Container, 'release'>> = await mg.query(
      `SELECT s.id, s.system AS label, jsonb_array_length(s.packages) AS packages, jsonb_exists(s.others, '${OTHER_VERSIONS}') AS cut,
              ARRAY(SELECT DISTINCT p.value->>0 FROM jsonb_array_elements(s.packages) AS p(value) WHERE p.value->>0 = ANY($2::text[])) AS libraries
         FROM application_sboms s
         JOIN applications a ON a.tenant_id = s.tenant_id AND a.id = s.application_id AND ${inServiceSql('a')}
        WHERE s.tenant_id = $1 ORDER BY s.id`,
      [tenantId, Object.values(SYSTEM_PACKAGE)],
    );
    return rows.map((row) => ({ ...row, release: linuxReleaseOf(row.label) }));
  }

  /**
   * Judges the packages of one workspace, and writes what changed. A container comes from a file a person chose: one
   * that cannot be judged is found, said to have failed, and stops neither the others nor the servers.
   */
  async judge(mg: EntityManager, tenantId: string): Promise<LinuxJudgement> {
    await mg.query(`SELECT pg_advisory_xact_lock(hashtext('linux-packages'), hashtext($1))`, [tenantId]);
    // Once the lock is held: the last judgement written follows the switch.
    const on = await this.on();
    const containers = await this.containers(mg, tenantId);
    try {
      return await this.attempt(mg, tenantId, { on, servers: true, containers, failed: [] });
    } catch (error: any) {
      if (containers.length === 0) throw error;
      this.logger.warn(`[linux-packages] judged again without the containers that fail: ${String(error?.message ?? error).slice(0, 300)}`);
    }
    const sound = await this.judgeable(mg, tenantId, containers);
    try {
      return await this.attempt(mg, tenantId, { on, servers: true, containers: sound, failed: containers.filter((one) => !sound.includes(one)) });
    } catch (error) {
      if (sound.length === 0) throw error;
      return this.attempt(mg, tenantId, { on, servers: true, containers: [], failed: containers });
    }
  }

  /** The containers that can be judged: each half is tried, down to the ones that fail alone. Nothing a trial writes is kept. */
  private async judgeable(mg: EntityManager, tenantId: string, containers: Container[]): Promise<Container[]> {
    const passed = await this.attempt(mg, tenantId, { on: true, servers: false, containers, failed: [] }, false).then(() => true, () => false);
    if (passed || containers.length === 1) return passed ? containers : [];
    const middle = Math.ceil(containers.length / 2);
    return [...await this.judgeable(mg, tenantId, containers.slice(0, middle)), ...await this.judgeable(mg, tenantId, containers.slice(middle))];
  }

  /** One pass, undone when it fails or when it is not to be kept, without ending the transaction it runs in. */
  private async attempt(mg: EntityManager, tenantId: string, pass: Pass, keep = true): Promise<LinuxJudgement> {
    await mg.query('SAVEPOINT linux_packages');
    let kept = false;
    try {
      const judged = await this.judgeAll(mg, tenantId, pass);
      kept = keep;
      return judged;
    } finally {
      if (!kept) await mg.query('ROLLBACK TO SAVEPOINT linux_packages');
      await mg.query('RELEASE SAVEPOINT linux_packages');
    }
  }

  private async judgeAll(mg: EntityManager, tenantId: string, pass: Pass): Promise<LinuxJudgement> {
    const share = new EventLoopShare();
    const readable = await publishedReadings(mg);
    const hosts = pass.servers ? await this.hosts(mg, tenantId) : [];
    const checks = new Map<string, { check: PackageCheck; links: string[] }>();
    const said = (one: Host | Container, state: PackageCheck['state'], reason?: PackageCheck['reason']) => checks.set(one.id, {
      links: [], check: { state, ...(reason ? { reason } : {}), release: one.label || null, packages: one.packages, unrecognised: 0, unrecognised_names: [], unfixed: null, unfixed_kernel: null, kernel: null },
    });
    const byRelease = new Map<LinuxRelease, Carriers>();
    let waiting = false;
    /** The servers or the containers of a release that can be judged; what is said of the others is written. */
    const place = <T extends Host | Container>(one: T, kept: (carriers: Carriers) => T[]) => {
      if (!one.release) said(one, 'not_examined', lacksAdvisories(one.label) ? 'incomplete_advisories' : undefined);
      else if (!pass.on) said(one, 'not_examined', 'turned_off');
      else if (!readable.releases.has(one.release.label)) {
        waiting = true;
        said(one, 'not_read');
      } else {
        const carriers = byRelease.get(one.release) ?? { hosts: [], containers: [] };
        kept(carriers).push(one);
        byRelease.set(one.release, carriers);
      }
    };
    for (const host of hosts) place(host, (carriers) => carriers.hosts);
    for (const container of pass.failed) said(container, 'failed');
    for (const container of pass.containers) {
      // Another image than a system's, or a list that lacks most of it: what it does not name is not known.
      if (!pass.on) place(container, (carriers) => carriers.containers);
      else if (container.release && container.cut) said(container, 'partial', 'many_versions');
      else if (container.release && !container.libraries.includes(SYSTEM_PACKAGE[container.release.family])) said(container, 'partial');
      else place(container, (carriers) => carriers.containers);
    }
    const lines: WrittenLine[] = [];
    for (const [release, { hosts: all, containers }] of byRelease) {
      const complete = all.length > 0 ? await this.complete(mg, tenantId, release, all) : [];
      for (const host of all) if (!complete.includes(host)) said(host, 'partial');
      if (complete.length + containers.length === 0) continue;
      const judged = await this.judgeRelease(mg, tenantId, release, { hosts: complete, containers }, readable.kernels, share);
      waiting ||= judged.waiting;
      for (const [one, check] of judged.checks) checks.set(one.id, check);
      for (const line of judged.lines) {
        const on = Array.from(line.on);
        lines.push({
          ...line, release: release.label,
          asset_ids: on.filter((at) => at < complete.length).map((at) => complete[at].asset_id).sort(),
          sbom_ids: on.filter((at) => at >= complete.length).map((at) => containers[at - complete.length].id).sort(),
        });
      }
    }
    const raised = await this.matcher.cacheCves(mg, Array.from(new Set(lines.flatMap(({ verdict }) => [...verdict.cves, ...verdict.doubtful, ...verdict.reserved]))));
    await this.writeLines(mg, tenantId, lines, share);
    const technologies = await this.writeChecks(mg, tenantId, checks);
    await this.writeCounts(mg, tenantId);
    return { on: pass.on, servers: checks.size, updates: lines.length, raised, technologies, waiting };
  }

  /** Counts the flaws of the packages to update again: a severity or an exploitation may have changed since. */
  async writeCounts(mg: EntityManager, tenantId: string): Promise<void> {
    await withoutNestedLoops(mg, WRITE_PACKAGE_COUNTS, [tenantId]);
  }

  /** The servers whose list is the list of a system. */
  private async complete(mg: EntityManager, tenantId: string, release: LinuxRelease, hosts: Host[]): Promise<Host[]> {
    const rows: Array<{ host_id: string }> = await mg.query(
      `SELECT DISTINCT i.host_id FROM inventory_software s JOIN inventory_installations i ON i.tenant_id = s.tenant_id AND i.software_id = s.id AND i.missing_since IS NULL AND i.host_id = ANY($2::uuid[])
        WHERE s.tenant_id = $1 AND s.package_format IS NOT NULL AND split_part(s.name, ':', 1) = $3`,
      [tenantId, hosts.map(({ id }) => id), SYSTEM_PACKAGE[release.family]],
    );
    const found = new Set(rows.map((row) => row.host_id));
    return hosts.filter(({ id, packages }) => found.has(id) && packages >= this.minimumPackages);
  }

  private async judgeRelease(mg: EntityManager, tenantId: string, release: LinuxRelease, { hosts, containers }: Carriers, kernels: ReadonlySet<string>, share: EventLoopShare): Promise<{ lines: Line[]; checks: Map<Host | Container, { check: PackageCheck; links: string[] }>; waiting: boolean }> {
    const ids = hosts.map(({ id }) => id);
    const ofServers: PackageRow[] = hosts.length === 0 ? [] : await withoutNestedLoops(mg,
      `SELECT split_part(s.name, ':', 1) AS name, s.publisher, i.version, array_agg(h.at) AS "on"
         FROM inventory_installations i
         JOIN (SELECT id, (at - 1)::int AS at FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id, at)) h ON h.id = i.host_id
         JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id AND s.package_format IS NOT NULL
        WHERE i.tenant_id = $1 AND i.missing_since IS NULL
        GROUP BY s.id, s.name, s.publisher, i.version ORDER BY s.name, i.version`,
      [tenantId, ids],
    );
    const tallies = [...hosts, ...containers].map((): Tally => ({ names: [], unrecognised: 0, open: new Set(), unfixed: new Set(), kernel: null, kernelVerdict: null }));
    const lines = new Map<string, Line>();
    const add = (found: { source: string; version: string; verdict: PackageVerdict }, name: string, on: readonly number[], kernel: boolean) => {
      const { verdict } = found;
      if (verdict.cves.length + verdict.doubtful.length + verdict.reserved.length > 0) {
        const key = [found.source, found.version, ...verdict.reasons].join('|');
        const line = lines.get(key) ?? { source: found.source, version: found.version, kernel, packages: new Set(), verdict, on: new Set() };
        line.packages.add(name);
        for (const at of on) line.on.add(at);
        lines.set(key, line);
        for (const at of on) tallies[at].open.add(line.verdict);
      }
      if (verdict.unfixed.length > 0) for (const at of on) tallies[at].unfixed.add(verdict);
    };
    const recognised = new Set<string>();
    const kernelParts = new Set<string>();
    const images = hosts.map((): InstalledPackage[] => []);
    let waiting = false;
    const judgeRows = async (judge: ReleaseJudge, rows: readonly PackageRow[], servers: boolean) => {
      for (const row of rows) {
        await share.rest();
        if (servers && tellsKernel(release, row.name)) for (const at of row.on) images[at].push(row);
        const found = judge.judge(row);
        if (found.kind === 'judged') {
          if (servers) recognised.add(`${row.name}|${row.version}`);
          // The epoch of a package of Red Hat is in a list of components, and in no inventory: a line shows none.
          add({ ...found, version: release.family === 'rpm' ? found.version.replace(/^\d+:/, '') : found.version }, row.name, row.on, false);
        } else if (found.kind === 'kernel_part') {
          if (servers) kernelParts.add(`${row.name}|${row.version}`);
        } else for (const at of row.on) {
          tallies[at].unrecognised += 1;
          if (tallies[at].names.length < NAMES_SHOWN) tallies[at].names.push(row.name);
        }
      }
    };
    // The servers and the first containers together, then the other containers: never more than so many packages held.
    const [first = [], ...others] = together(containers);
    const contained = await this.packagesOfContainers(mg, tenantId, first, hosts.length);
    const judge = await this.judgeOf(mg, release, namesOf(ofServers, contained), share);
    await judgeRows(judge, ofServers, true);
    await judgeRows(judge, contained, false);
    for (let from = hosts.length + first.length, at = 0; at < others.length; from += others[at].length, at += 1) {
      const rows = await this.packagesOfContainers(mg, tenantId, others[at], from);
      await judgeRows(await this.judgeOf(mg, release, namesOf(rows), share), rows, false);
    }
    for (const [at, host] of hosts.entries()) {
      await share.rest();
      const running = host.os?.build?.trim() || null;
      const unread = (image: InstalledPackage | undefined) => { const key = release.kernel && image ? imageKey(image.name) : null; return !!key && !kernels.has(key); };
      if (images[at].some(unread)) waiting = true;
      const image = judge.kernelImage(running, images[at]);
      if (!image) {
        // The kernel of an LXC container is its host's: its package is on no list. Nothing is said of a kernel nobody named.
        if (running) tallies[at].kernel = { known: true, name: running, version: null, missing: 'not_listed' };
        continue;
      }
      const found = unread(image) ? null : judge.judgeKernel(running, images[at]);
      if (!found) {
        tallies[at].kernel = { known: running !== null, name: running ?? image.name, version: null, missing: unread(image) ? 'not_read' : release.family === 'apk' ? 'not_published' : 'foreign' };
        continue;
      }
      tallies[at].kernel = { known: running !== null, name: found.name, version: found.version };
      tallies[at].kernelVerdict = found.verdict;
      add({ source: found.source, version: found.version, verdict: found.verdict }, found.name, [at], true);
    }
    const links = hosts.length === 0 ? new Map<string, string[]>() : await this.packagedLinks(mg, tenantId, ids, (at, name, version) => (
      recognised.has(`${name}|${version}`) || (kernelParts.has(`${name}|${version}`) && tallies[at].kernelVerdict !== null)));
    const checks = new Map<Host | Container, { check: PackageCheck; links: string[] }>();
    for (const [at, one] of [...hosts, ...containers].entries()) {
      await share.rest();
      checks.set(one, {
        links: at < hosts.length ? links.get(hosts[at].asset_id) ?? [] : [],
        check: { state: 'examined', release: release.label, packages: one.packages, ...unfixedOf(release, tallies[at]), kernel: tallies[at].kernel },
      });
    }
    return { lines: release.family === 'rpm' ? builtTogether(lines.values()) : Array.from(lines.values()), checks, waiting };
  }

  private async packagesOfContainers(mg: EntityManager, tenantId: string, containers: Container[], first: number): Promise<PackageRow[]> {
    if (containers.length === 0) return [];
    return withoutNestedLoops(mg,
      `SELECT p.value->>0 AS name, p.value->>2 AS publisher, p.value->>1 AS version, array_agg(c.at) AS "on"
         FROM (SELECT id, (at - 1)::int + $3::int AS at FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id, at)) c
         JOIN application_sboms s ON s.tenant_id = $1 AND s.id = c.id
        CROSS JOIN LATERAL jsonb_array_elements(s.packages) AS p(value)
        GROUP BY 1, 2, 3 ORDER BY 1, 3`,
      [tenantId, containers.map(({ id }) => id), first],
    );
  }

  /** What is published of the packages `names` of a release. */
  private async judgeOf(mg: EntityManager, release: LinuxRelease, names: string[], share: EventLoopShare): Promise<ReleaseJudge> {
    const indexed = release.indexes.length > 0;
    const rows: Array<{ origin: string; source: string; kernel: boolean; binaries: string[]; versions: string[]; other_versions: IndexedSource['other'] | null; fixes: PackageFix[] | null }> = await withoutNestedLoops(mg,
      `WITH wanted AS MATERIALIZED (SELECT DISTINCT unnest($2::text[]) AS name),
       built AS MATERIALIZED (
         SELECT d.source, unnest(d.binaries) AS name FROM distribution_packages d WHERE d.release = $1 AND (d.origin = '${ADVISORIES}') <> $3),
       held AS MATERIALIZED (SELECT DISTINCT b.source FROM built b JOIN wanted w ON w.name = b.name)
       SELECT d.origin, d.source, d.kernel, d.binaries, d.versions, d.other_versions, d.fixes
         FROM distribution_packages d LEFT JOIN held h ON h.source = d.source
        WHERE d.release = $1 AND (h.source IS NOT NULL OR d.kernel OR (d.source = 'linux' AND d.fixes IS NOT NULL))`,
      [release.label, names, indexed],
    );
    const advisories: PackageAdvisories[] = [];
    for (const { source, kernel, binaries, versions, fixes } of rows) if (fixes) advisories.push({ release: release.label, source, kernel, binaries, versions, fixes });
    const judge = new ReleaseJudge(release, advisories);
    for (const { origin, source, versions, binaries, other_versions } of rows) {
      await share.rest();
      if (origin !== ADVISORIES) judge.addIndex([{ source, versions, packages: binaries, other: other_versions ?? [] }]);
    }
    return judge;
  }

  /**
   * The links of each server its packages answer for: its system's, and those the inventory tied to
   * packages that are all the distribution's. One tied to a package of another publisher stays: nothing
   * else speaks of it.
   */
  private async packagedLinks(mg: EntityManager, tenantId: string, hostIds: string[], answers: (at: number, name: string, version: string) => boolean): Promise<Map<string, string[]>> {
    const rows: Array<{ asset_id: string; id: string; at: number; system: boolean; name: string | null; version: string | null; package_format: string | null }> = await withoutNestedLoops(mg,
      `SELECT l.asset_id, l.id, h.at, l.is_operating_system AS system, split_part(s.name, ':', 1) AS name, i.version, s.package_format
         FROM (SELECT m.id, m.asset_id, (u.at - 1)::int AS at FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id, at)
                 JOIN asset_external_links m ON m.tenant_id = $1 AND m.id = u.id) h
         JOIN asset_technologies l ON l.tenant_id = $1 AND l.asset_id = h.asset_id
         LEFT JOIN inventory_installations i ON i.tenant_id = $1 AND i.host_id = h.id AND i.link_id = l.id AND i.missing_since IS NULL
         LEFT JOIN inventory_software s ON s.tenant_id = $1 AND s.id = i.software_id
        WHERE l.is_operating_system OR i.id IS NOT NULL`,
      [tenantId, hostIds],
    );
    const kept = new Map<string, { asset: string; answered: boolean }>();
    for (const row of rows) {
      const answered = row.system || (row.package_format !== null && answers(row.at, row.name!, row.version!));
      const link = kept.get(row.id);
      kept.set(row.id, { asset: row.asset_id, answered: answered && (link?.answered ?? true) });
    }
    const links = new Map<string, string[]>();
    for (const [id, { asset, answered }] of kept) if (answered) links.set(asset, [...(links.get(asset) ?? []), id]);
    for (const list of links.values()) list.sort();
    return links;
  }

  private async writeLines(mg: EntityManager, tenantId: string, lines: readonly WrittenLine[], share: EventLoopShare): Promise<void> {
    const kept: string[] = [];
    for (let from = 0; from < lines.length; from += BATCH) {
      await share.rest();
      const rows: Array<{ id: string }> = await mg.query(
        `WITH incoming AS (
           SELECT i.release, i.source, i.installed_version, i.kernel, i.target_version, i.reserved_version, i.assets,
                  ARRAY(SELECT jsonb_array_elements_text(i.packages)) AS packages, ARRAY(SELECT jsonb_array_elements_text(i.cves)) AS cves,
                  ARRAY(SELECT jsonb_array_elements_text(i.doubtful)) AS doubtful, ARRAY(SELECT jsonb_array_elements_text(i.reserved)) AS reserved,
                  ARRAY(SELECT jsonb_array_elements_text(i.reasons)) AS reasons, ARRAY(SELECT jsonb_array_elements_text(i.assets)::uuid) AS asset_ids,
                  ARRAY(SELECT jsonb_array_elements_text(i.containers)::uuid) AS sbom_ids
             FROM jsonb_to_recordset($2::jsonb) AS i(release text, source text, installed_version text, kernel boolean, target_version text, reserved_version text,
                  packages jsonb, cves jsonb, doubtful jsonb, reserved jsonb, reasons jsonb, assets jsonb, containers jsonb)
         ), written AS (
           INSERT INTO package_updates AS p (tenant_id, release, source, installed_version, kernel, packages, target_version, reserved_version, cves, doubtful_cves, reserved_cves, reasons, asset_ids, sbom_ids)
           SELECT $1, release, source, installed_version, kernel, packages, target_version, reserved_version, cves, doubtful, reserved, reasons, asset_ids, sbom_ids FROM incoming
           ON CONFLICT (tenant_id, release, source, installed_version, reasons) DO UPDATE SET
             kernel = EXCLUDED.kernel, packages = EXCLUDED.packages, target_version = EXCLUDED.target_version, reserved_version = EXCLUDED.reserved_version,
             cves = EXCLUDED.cves, doubtful_cves = EXCLUDED.doubtful_cves, reserved_cves = EXCLUDED.reserved_cves, asset_ids = EXCLUDED.asset_ids, sbom_ids = EXCLUDED.sbom_ids
           WHERE (p.packages, p.target_version, p.reserved_version, p.cves, p.doubtful_cves, p.reserved_cves, p.asset_ids, p.sbom_ids)
             IS DISTINCT FROM (EXCLUDED.packages, EXCLUDED.target_version, EXCLUDED.reserved_version, EXCLUDED.cves, EXCLUDED.doubtful_cves, EXCLUDED.reserved_cves, EXCLUDED.asset_ids, EXCLUDED.sbom_ids)
           RETURNING id
         )
         SELECT id FROM written
         UNION SELECT p.id FROM package_updates p JOIN incoming i ON p.tenant_id = $1 AND (p.release, p.source, p.installed_version, p.reasons) = (i.release, i.source, i.installed_version, i.reasons)`,
        [tenantId, JSON.stringify(lines.slice(from, from + BATCH).map(({ release, source, version, kernel, packages, verdict, asset_ids, sbom_ids }) => ({
          release, source, installed_version: version, kernel, target_version: verdict.target, reserved_version: verdict.reservedTarget, packages: Array.from(packages).sort(),
          cves: sorted(verdict.cves), doubtful: sorted(verdict.doubtful), reserved: sorted(verdict.reserved), reasons: verdict.reasons, assets: asset_ids, containers: sbom_ids,
        })))],
      );
      for (const row of rows) kept.push(row.id);
    }
    await mg.query(`DELETE FROM package_updates WHERE tenant_id = $1 AND id <> ALL($2::uuid[])`, [tenantId, kept]);
  }

  /** Writes what is said of each server and of each container, and returns the technologies of the links that changed of judge. */
  private async writeChecks(mg: EntityManager, tenantId: string, checks: ReadonlyMap<string, { check: PackageCheck; links: string[] }>): Promise<string[]> {
    const incoming = JSON.stringify(Array.from(checks, ([id, { check, links }]) => ({ id, said: check, links })));
    await mg.query(
      `UPDATE application_sboms s SET package_check = i.said
         FROM application_sboms t LEFT JOIN jsonb_to_recordset($2::jsonb) AS i(id uuid, said jsonb) ON i.id = t.id
        WHERE t.tenant_id = $1 AND s.tenant_id = $1 AND s.id = t.id AND s.package_check IS DISTINCT FROM i.said`,
      [tenantId, incoming],
    );
    const rows: Array<{ technology_ids: string[] | null }> = await mg.query(
      `WITH incoming AS (
         SELECT i.id, i.said, ARRAY(SELECT jsonb_array_elements_text(i.links)::uuid) AS links FROM jsonb_to_recordset($2::jsonb) AS i(id uuid, said jsonb, links jsonb)
       ), before AS (
         SELECT h.id, h.packaged_link_ids AS links, i.said, NULLIF(i.links, '{}') AS now_links FROM asset_external_links h LEFT JOIN incoming i ON i.id = h.id
          WHERE h.tenant_id = $1 AND h.external_type = '${INVENTORY_HOST_TYPE}'
            AND (h.package_check, h.packaged_link_ids) IS DISTINCT FROM (i.said, NULLIF(i.links, '{}'))
       ), written AS (
         UPDATE asset_external_links h SET package_check = b.said, packaged_link_ids = b.now_links FROM before b WHERE h.tenant_id = $1 AND h.id = b.id RETURNING h.id
       )
       SELECT array_agg(DISTINCT l.technology_id) AS technology_ids
         FROM before b JOIN written w ON w.id = b.id
         JOIN asset_technologies l ON l.tenant_id = $1 AND (l.id = ANY(COALESCE(b.links, '{}'))) <> (l.id = ANY(COALESCE(b.now_links, '{}')))
          AND l.id = ANY(COALESCE(b.links, '{}') || COALESCE(b.now_links, '{}'))`,
      [tenantId, incoming],
    );
    return rows[0]?.technology_ids ?? [];
  }
}

const namesOf = (...lists: ReadonlyArray<readonly PackageRow[]>): string[] => {
  const names = new Set<string>();
  for (const rows of lists) for (const { name } of rows) names.add(name);
  return Array.from(names);
};

/** The containers by groups of so many packages, in their order. */
function together(containers: Container[]): Container[][] {
  const groups: Container[][] = [];
  let held = Infinity;
  for (const container of containers) {
    if (held + container.packages > PACKAGES_AT_ONCE) {
      groups.push([]);
      held = 0;
    }
    groups[groups.length - 1].push(container);
    held += container.packages;
  }
  return groups;
}

/**
 * The advisories of Red Hat and AlmaLinux name packages, never the source they are built from. Packages at
 * one version, with the same flaws and the same version to install, are one line (`openssl`,
 * `openssl-libs`), under the shortest name the servers have. A kernel has its own already.
 */
function builtTogether(lines: Iterable<Line>): Line[] {
  const merged = new Map<string, Line>();
  for (const line of lines) {
    const { target, reservedTarget, cves, doubtful, reserved, reasons } = line.verdict;
    const key = JSON.stringify([line.kernel, line.version, target, reservedTarget, sorted(cves), sorted(doubtful), sorted(reserved), reasons]);
    const same = merged.get(key);
    if (!same) {
      merged.set(key, { ...line, packages: new Set(line.packages), on: new Set(line.on) });
      continue;
    }
    for (const name of line.packages) same.packages.add(name);
    for (const at of line.on) same.on.add(at);
  }
  return Array.from(merged.values(), (line) => (line.kernel ? line : { ...line, source: Array.from(line.packages).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0] }));
}

const sorted = (cves: readonly string[]): string[] => Array.from(new Set(cves)).sort();

/** The packages that are not the distribution's, and the flaws without a fix that nothing to update already names. */
function unfixedOf(release: LinuxRelease, tally: Tally): Pick<PackageCheck, 'unrecognised' | 'unrecognised_names' | 'unfixed' | 'unfixed_kernel'> {
  const names = { unrecognised: tally.unrecognised, unrecognised_names: Array.from(new Set(tally.names)).sort() };
  if (release.fixedOnly) return { ...names, unfixed: null, unfixed_kernel: null };
  const seen = new Set<string>();
  for (const { cves, doubtful, reserved } of tally.open) for (const list of [cves, doubtful, reserved]) for (const cve of list) seen.add(cve);
  const count = (verdicts: Iterable<PackageVerdict>) => {
    const before = seen.size;
    for (const { unfixed } of verdicts) for (const cve of unfixed) seen.add(cve);
    return seen.size - before;
  };
  const rest = Array.from(tally.unfixed).filter((verdict) => verdict !== tally.kernelVerdict);
  return { ...names, unfixed: count(rest), unfixed_kernel: tally.kernelVerdict ? count([tally.kernelVerdict]) : null };
}
