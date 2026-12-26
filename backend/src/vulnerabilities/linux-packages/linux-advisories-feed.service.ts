import { Injectable, Logger } from '@nestjs/common';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { DataSource, type EntityManager } from 'typeorm';
import { EventLoopShare } from '../../common/event-loop-share';
import { PRODUCT_NAME } from '../../config/product';
import { APP_VERSION } from '../../config/version';
import { ApkAdvisoryCollector, DebAdvisoryCollector, RpmAdvisoryCollector, type PackageAdvisories } from './advisory-collector';
import { LINUX_RELEASES, linuxReleaseOf, type AdvisorySource, type LinuxRelease } from './linux-releases';
import { readPackageIndex, type IndexedSource } from './package-index';
import { checkFile, DEFAULT_FILE_LIMITS, downloadFile, placeOf, readTar, readZip, unpackGzip, unpackXz, type FileLimits, type FileMark } from './public-files';

const OSV = 'https://osv-vulnerabilities.storage.googleapis.com';

/** The advisories of each distribution: one file for all its releases. */
export const ADVISORY_FILES: Record<AdvisorySource, string> = {
  ubuntu: 'https://security-metadata.canonical.com/osv/osv-all.tar.xz',
  debian: `${OSV}/Debian/all.zip`,
  redhat: `${OSV}/Red%20Hat/all.zip`,
  almalinux: `${OSV}/AlmaLinux/all.zip`,
  alpine: `${OSV}/Alpine/all.zip`,
};
/** Where the lists of packages of Ubuntu, Debian and Alpine are, by the first part of their path. */
const INDEX_HOSTS: Array<[prefix: string, host: string]> = [['ubuntu/', 'https://archive.ubuntu.com'], ['debian', 'https://deb.debian.org'], ['alpine/', 'https://dl-cdn.alpinelinux.org']];
export const indexAddress = (index: string): string => `${INDEX_HOSTS.find(([prefix]) => index.startsWith(prefix))![1]}/${index}`;

/** What a row of `distribution_packages` was read from: the advisories, or one list of packages. */
export const ADVISORIES = 'advisories';

/** One reading a day of each address, a little less so that a task every six hours keeps its time. */
const DAY_MS = 22 * 60 * 60_000;
const ERROR_LIMIT = 300;
const BATCH = 500;

/** The mirror of all these files, for a server that cannot reach their publishers. */
const MIRROR_VARIABLE = 'LINUX_PACKAGES_FEED_URL';

export type LinuxFeedRuntime = {
  fetch: typeof fetch; now: () => number; tmpDir: string; userAgent: string; limits: FileLimits;
  /** An http(s) address or a folder that holds each file under its host and its path. Null reads the publishers. */
  mirror: string | null;
};

export function defaultLinuxFeedRuntime(): LinuxFeedRuntime {
  return {
    fetch: (input, init) => fetch(input, init), now: () => Date.now(), tmpDir: tmpdir(), userAgent: `${PRODUCT_NAME}/${APP_VERSION}`, limits: DEFAULT_FILE_LIMITS,
    mirror: (process.env.LINUX_PACKAGES_FEED_URL ?? '').trim() || null,
  };
}

/** What the servers of all the workspaces run, without saying whose: the releases, and the kernels of Ubuntu by image (`6.8.0-generic`). */
export type LinuxEstate = { releases: Set<string>; kernels: Set<string> };

type FileState = FileMark & { read_at?: string };
/** `vulnerability_feed_sources.cursor`: each file read, by its published address wherever it was read, and the kernels the advisories were read for. */
export type LinuxCursor = { files?: Record<string, FileState>; kernels?: string[] };

export type LinuxFeedSummary = { source: AdvisorySource; status: 'updated' | 'not_modified' | 'failed'; packages: number; error?: string };

/** The distributions, as a person names them. */
export const DISTRIBUTION_NAMES: Record<AdvisorySource, string> = { ubuntu: 'Ubuntu', debian: 'Debian', redhat: 'Red Hat', almalinux: 'AlmaLinux', alpine: 'Alpine Linux' };

export type DistributionReading = { source: AdvisorySource; last_success_at: Date | null; last_attempt_at: Date | null; last_error: string | null; failing: boolean };

/** When each distribution was last read. One no server runs was never read, and is not there. */
export async function distributionReadings(mg: Pick<EntityManager, 'query'>): Promise<DistributionReading[]> {
  const names = Object.keys(DISTRIBUTION_NAMES);
  const rows: Array<Omit<DistributionReading, 'failing'>> = await mg.query(
    `SELECT source, last_success_at, last_attempt_at, last_error FROM vulnerability_feed_sources WHERE source = ANY($1::text[]) ORDER BY array_position($1::text[], source)`, [names],
  );
  return rows.map((row) => ({ ...row, failing: !!row.last_error }));
}

/** The releases whose advisories and lists of packages were all read once: the others are not examined. */
export async function readableReleases(mg: Pick<EntityManager, 'query'>): Promise<Set<string>> {
  const rows: Array<{ source: AdvisorySource; cursor: LinuxCursor }> = await mg.query(
    `SELECT source, cursor FROM vulnerability_feed_sources WHERE source = ANY($1::text[])`, [Object.keys(ADVISORY_FILES)],
  );
  const files = new Map(rows.map((row) => [row.source, row.cursor?.files ?? {}]));
  return new Set(LINUX_RELEASES.filter((release) => {
    const read = files.get(release.source);
    return !!read?.[ADVISORY_FILES[release.source]]?.read_at && release.indexes.every((index) => read[indexAddress(index)]?.read_at);
  }).map(({ label }) => label));
}

/**
 * What Ubuntu, Debian, Red Hat, AlmaLinux and Alpine publish of their packages: their security advisories,
 * in the OSV format, and the lists of their packages where the advisories name sources. Public files,
 * downloaded whole for the distributions at least one server or container runs; what a server lists never leaves. The vulnerability feed's
 * run reads them before the servers are judged (`NvdFeedService.run`), under the same switch.
 *
 * Each address is read once a day at most, and downloaded only when it changed. A mirror
 * (`LINUX_PACKAGES_FEED_URL`) gives the same files; in a folder they are read where they are, as soon as
 * they change. A file is read as a stream (`public-files.ts`) and replaces its rows of `distribution_packages` in one transaction: a file
 * that fails, or is cut, leaves the data held, and its cause on `vulnerability_feed_sources`.
 */
@Injectable()
export class LinuxAdvisoriesFeedService {
  private readonly logger = new Logger(LinuxAdvisoriesFeedService.name);

  constructor(private readonly dataSource: DataSource) {}

  /** The pass. It never throws: a failure is in the summary and on `vulnerability_feed_sources`. */
  async collect(estate: LinuxEstate, runtime: LinuxFeedRuntime = defaultLinuxFeedRuntime()): Promise<LinuxFeedSummary[]> {
    const releases = Array.from(estate.releases, linuxReleaseOf).filter((release): release is LinuxRelease => !!release);
    const summaries: LinuxFeedSummary[] = [];
    for (const source of Object.keys(ADVISORY_FILES) as AdvisorySource[]) {
      const own = releases.filter((release) => release.source === source);
      if (own.length === 0) continue;
      try {
        summaries.push(await this.readSource(source, own, source === 'ubuntu' ? estate.kernels : new Set(), runtime));
      } catch (error: any) {
        const message = String(error?.message ?? error).slice(0, ERROR_LIMIT);
        this.logger.warn(`[linux-advisories] ${source}: ${message}`);
        summaries.push({ source, status: 'failed', packages: 0, error: message });
        await this.dataSource.query(`UPDATE vulnerability_feed_sources SET last_error = $2 WHERE source = $1`, [source, message])
          .catch((failure) => this.logger.warn(`[linux-advisories] progress: ${String(failure?.message ?? failure).slice(0, ERROR_LIMIT)}`));
      }
    }
    return summaries;
  }

  private async readSource(source: AdvisorySource, used: LinuxRelease[], kernels: ReadonlySet<string>, runtime: LinuxFeedRuntime): Promise<LinuxFeedSummary> {
    const [row]: Array<{ cursor: LinuxCursor }> = await this.dataSource.query(
      `INSERT INTO vulnerability_feed_sources AS s (source, last_attempt_at) VALUES ($1, now())
       ON CONFLICT (source) DO UPDATE SET last_attempt_at = now() RETURNING cursor`,
      [source],
    );
    const files = row?.cursor?.files ?? {};
    const directory = await mkdtemp(path.join(runtime.tmpDir, 'linux-advisories-'));
    let packages = 0;
    try {
      for (const index of Array.from(new Set(used.flatMap((release) => release.indexes)))) {
        const address = indexAddress(index);
        const release = used.find((one) => one.indexes.includes(index))!;
        packages += await this.readFile({ source, address, state: files[address], directory, runtime }, async (file) => {
          const sources = release.family === 'apk' ? await readApkIndex(file, runtime.limits) : await readPackageIndex(unpackXz(file, runtime.limits));
          return { origin: index, releases: [release.label], rows: indexedRows(release.label, sources) };
        });
      }
      // The advisories of every release of the distribution come in the same file. The kernels of Ubuntu are
      // most of it: only those in use are kept, and one nobody ran at the last reading has the file read again.
      const held = new Set(row?.cursor?.kernels ?? []);
      const covered = Array.from(kernels).every((kernel) => held.has(kernel));
      const releases = LINUX_RELEASES.filter((release) => release.source === source);
      const address = ADVISORY_FILES[source];
      packages += await this.readFile({ source, address, state: covered ? files[address] : { read_at: files[address]?.read_at }, directory, runtime, kernels }, async (file) => ({
        origin: ADVISORIES, releases: releases.map(({ label }) => label), rows: await this.advisories(source, releases, kernels, file, runtime.limits),
      }));
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
    await this.dataSource.query(`UPDATE vulnerability_feed_sources SET last_success_at = now(), last_error = NULL WHERE source = $1`, [source]);
    return { source, status: packages > 0 ? 'updated' : 'not_modified', packages };
  }

  /** Downloads a file when its day has come and it changed, and stores what it says. How many packages it brought. */
  private async readFile(
    p: { source: AdvisorySource; address: string; state: FileState | undefined; directory: string; runtime: LinuxFeedRuntime; kernels?: ReadonlySet<string> },
    read: (file: string) => Promise<{ origin: string; releases: string[]; rows: AsyncIterable<PublishedRow> }>,
  ): Promise<number> {
    const { source, address, state, runtime } = p;
    const { name, at } = placeOf(address, runtime.mirror, MIRROR_VARIABLE);
    if ('url' in at && state?.read_at && runtime.now() - Date.parse(state.read_at) < DAY_MS) return 0;
    const file = 'path' in at ? at.path : path.join(p.directory, 'file');
    const found = 'path' in at ? await checkFile({ name, path: file }, state, runtime.limits)
      : await downloadFile(runtime.fetch, { name, url: at.url }, file, state, runtime.userAgent, runtime.limits);
    const readAt = new Date(runtime.now()).toISOString();
    if (found.status === 'same') {
      await this.remember(this.dataSource, source, address, { ...state, read_at: readAt });
      return 0;
    }
    try {
      const { origin, releases, rows } = await read(file);
      return await this.dataSource.transaction(async (mg) => {
        await mg.query(`DELETE FROM distribution_packages WHERE origin = $1 AND release = ANY($2::text[])`, [origin, releases]);
        let count = 0;
        let batch: PublishedRow[] = [];
        const write = async () => {
          if (batch.length === 0) return;
          count += batch.length;
          await mg.query(
            `INSERT INTO distribution_packages (release, origin, source, kernel, binaries, versions, other_versions, fixes)
             SELECT i.release, $1, i.source, i.kernel, ARRAY(SELECT jsonb_array_elements_text(i.binaries)), ARRAY(SELECT jsonb_array_elements_text(i.versions)), i.other_versions, i.fixes
               FROM jsonb_to_recordset($2::jsonb) AS i(release text, source text, kernel boolean, binaries jsonb, versions jsonb, other_versions jsonb, fixes jsonb)`,
            [origin, JSON.stringify(batch)],
          );
          batch = [];
        };
        for await (const row of rows) {
          batch.push(row);
          if (batch.length >= BATCH) await write();
        }
        await write();
        if (count === 0) throw new Error(`${name} says nothing of ${releases.join(', ')}: refused`);
        await this.remember(mg, source, address, { ...found.mark, read_at: readAt }, p.kernels);
        return count;
      });
    } finally {
      if ('url' in at) await rm(file, { force: true }).catch(() => undefined);
    }
  }

  private async remember(mg: Pick<EntityManager, 'query'>, source: AdvisorySource, address: string, state: FileState, kernels?: ReadonlySet<string>): Promise<void> {
    await mg.query(
      `UPDATE vulnerability_feed_sources
          SET cursor = cursor || jsonb_build_object('files', COALESCE(cursor->'files', '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb))
                || CASE WHEN $4::jsonb IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('kernels', $4::jsonb) END
        WHERE source = $1`,
      [source, address, JSON.stringify(state), kernels ? JSON.stringify(Array.from(kernels).sort()) : null],
    );
  }

  private async advisories(source: AdvisorySource, releases: LinuxRelease[], kernels: ReadonlySet<string>, file: string, limits: FileLimits): Promise<AsyncIterable<PublishedRow>> {
    if (source === 'redhat' || source === 'almalinux') {
      const collector = new RpmAdvisoryCollector(releases);
      await readZip(file, isJson, (_, content) => collector.read(content), limits);
      return advisoryRows(collector.results());
    }
    if (source === 'alpine') {
      const collector = new ApkAdvisoryCollector(releases);
      await readZip(file, isJson, (_, content) => collector.read(content), limits);
      return advisoryRows(collector.results());
    }
    const collector = new DebAdvisoryCollector(releases, kernels);
    if (source === 'debian') await readZip(file, isJson, (_, content) => collector.readDebian(content), limits);
    else await readTar(unpackXz(file, limits), (name) => /^osv\/cve\/.*\.json$/.test(name), (_, content) => collector.readUbuntu(content));
    return advisoryRows(collector.results());
  }
}

/** Alpine's list is a text in an archive (`APKINDEX` in `APKINDEX.tar.gz`), some megabytes read by slices. */
const SLICE = 64 * 1024;
async function readApkIndex(file: string, limits: FileLimits): Promise<IndexedSource[]> {
  let content = Buffer.alloc(0);
  await readTar(unpackGzip(file, limits), (name) => name === 'APKINDEX', (_, bytes) => { content = Buffer.from(bytes); });
  return readPackageIndex((async function* () {
    for (let at = 0; at < content.length; at += SLICE) yield content.subarray(at, at + SLICE);
  })(), 'apk');
}

const isJson = (name: string) => name.endsWith('.json');

export type PublishedRow = {
  release: string; source: string; kernel: boolean; binaries: string[]; versions: string[];
  other_versions: IndexedSource['other'] | null; fixes: PackageAdvisories['fixes'] | null;
};

async function* indexedRows(release: string, sources: IndexedSource[]): AsyncGenerator<PublishedRow> {
  const share = new EventLoopShare();
  for (const { source, packages, versions, other } of sources) {
    await share.rest();
    yield { release, source, kernel: false, binaries: packages, versions, other_versions: other.length > 0 ? other : null, fixes: null };
  }
}

async function* advisoryRows(advisories: AsyncIterable<PackageAdvisories>): AsyncGenerator<PublishedRow> {
  for await (const { release, source, kernel, binaries, versions, fixes } of advisories) yield { release, source, kernel, binaries, versions, other_versions: null, fixes };
}
