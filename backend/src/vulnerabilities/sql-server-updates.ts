/**
 * The vulnerabilities of SQL Server published before Microsoft gave the fixed builds, or named by the NVD on a
 * release alone (26.12.5): the same rule as Windows Server (`windows-cumulative-updates.ts`).
 *
 * Each release has two tracks of updates, and each update holds the fixes of the ones before it in its track:
 * the security updates alone (GDR: `14.0.2160.6`) and the cumulative ones (`14.0.3580.5`). A build that reaches
 * the fixes published on its track at least 12 months after the vulnerability has its fix too. Microsoft says of
 * the drivers that come with SQL Server (CVE-2023-29349) that its updates hold their fixes.
 */
import type { EntityManager } from 'typeorm';
import type { CveName } from './cve-affected-rules';
import { cveNameKey, type ParsedAffected } from './cve-record';
import { isBuild, isWindowsServer, laterMonth, monthBuilds, monthNumber, readWindowsUpdates, trackOf, type MicrosoftStatement, type NamedByNvd, type WindowsUpdate } from './windows-cumulative-updates';
import { compareSegments, type MatchCriterion, type MatchVersion } from './vulnerability-rules';

/** The releases whose two tracks have numbers of their own. Those of 2014 share theirs, and 2025 has had bounds from its first day. */
const RELEASES = ['2016', '2017', '2019', '2022'];
/** The last month of a release named without a bound is January 2024: the ones read go past their margin. */
const PUBLISHED_BEFORE = '2025-07-01';

/** Where the builds of the cumulative updates start in each release. Those below are the security updates alone, and the build it came out with. */
const CUMULATIVE_FROM: Record<string, number> = { '13.0': 7000, '14.0': 3000, '15.0': 4000, '16.0': 4000, '17.0': 4000 };

/** Whether a build is a cumulative update; null when it is no build of these releases. */
function isCumulative(build: string | null | undefined): boolean | null {
  const [, release, number] = /^(\d+\.\d+)\.(\d{4})(?:\.\d+)?$/.exec(build?.trim() ?? '') ?? [];
  return release in CUMULATIVE_FROM ? Number(number) >= CUMULATIVE_FROM[release] : null;
}

/**
 * The blocks of CVE.org that speak of the track an exact number follows. Microsoft bounds each track in a block of its
 * own, both from the start of the release (`14.0.0` up to `14.0.3471.2`): the bound of a cumulative update says nothing
 * of a server on the security updates alone, whose builds are all below it.
 */
export function ofItsTrack<T extends { block: Pick<ParsedAffected, 'vendor_key' | 'product_key' | 'versions'> }>(version: MatchVersion, blocks: readonly T[]): readonly T[] {
  if (isCumulative(version.cpe_version?.trim() || version.label) !== false) return blocks;
  return blocks.filter(({ block }) => !(block.vendor_key === 'microsoft' && block.product_key.startsWith('microsoft sql server 20')
    && block.versions.length > 0 && block.versions.every(({ status, lessThan }) => status === 'affected' && isCumulative(lessThan))));
}

/** The same for the criteria of the NVD, which bounds each track from its own first build, but for one range that runs from one track into the other (CVE-2024-21303). */
export function criteriaOfItsTrack<T extends MatchCriterion & { product: string }>(version: MatchVersion, criteria: readonly T[]): readonly T[] {
  if (isCumulative(version.cpe_version?.trim() || version.label) !== false) return criteria;
  return criteria.filter(({ product, version_end }) => !(product.startsWith('a:microsoft:sql_server') && isCumulative(version_end)));
}

type Followed = { products: readonly string[]; names: readonly CveName[] };

export function isSqlServer(tech: Followed): boolean {
  return tech.products.some((product) => /^a:microsoft:sql_server(?:_20\d\d)?$/.test(product))
    || tech.names.some((name) => cveNameKey(name.vendor) === 'microsoft' && /^microsoft sql server 20\d\d\b/.test(cveNameKey(name.product)));
}

const releaseOf = (text: string): string | null => RELEASES.find((release) => new RegExp(`(?:^|\\D)${release}(?:\\D|$)`).test(text)) ?? null;

/** The vulnerabilities without a bound, each with the build of each track that has its fix. */
export function sqlServerUpdates(rows: readonly MicrosoftStatement[], named: readonly (NamedByNvd & { version?: string | null })[] = []): Map<string, WindowsUpdate[]> {
  /** By release and track, then month, then vulnerability: the last build published for it. */
  const ends = new Map<string, Map<number, Map<string, string>>>();
  const said = new Map<string, { cve: string; release: string; month: number; unbounded: boolean; cumulativeAlone: boolean }>();
  for (const { cve_id: cve, month, product_key, versions } of rows) {
    const release = releaseOf(product_key);
    if (!release) continue;
    for (const version of versions) {
      const end = version.lessThan?.trim();
      const unbounded = version.status === 'affected' && !version.lessThanOrEqual && version.changes.length === 0
        && (end ? end.toLowerCase() === 'publication' : /^unspecified$/i.test(version.version?.trim() ?? ''));
      const key = `${cve}|${release}`;
      const cumulativeAlone = version.status === 'affected' && isCumulative(end) === true;
      const seen = said.get(key);
      if (seen) {
        seen.unbounded &&= unbounded;
        seen.cumulativeAlone &&= cumulativeAlone;
      } else said.set(key, { cve, release, month: monthNumber(month), unbounded, cumulativeAlone });
      if (version.status !== 'affected' || !isBuild(end)) continue;
      const track = `${release}|${trackOf(end)}`;
      const months = ends.get(track) ?? ends.set(track, new Map()).get(track)!;
      const of = months.get(monthNumber(month)) ?? months.set(monthNumber(month), new Map()).get(monthNumber(month))!;
      const known = of.get(cve);
      if (!known || compareSegments(end.split('.').map(Number), known.split('.').map(Number)) > 0) of.set(cve, end);
    }
  }
  const markers = Array.from(ends, ([track, months]) => ({ release: track.split('|')[0], builds: monthBuilds(months) }));
  const updates = new Map<string, WindowsUpdate[]>();
  const add = (cve: string, release: string, month: number, securityAlone = false) => {
    const builds = markers.filter((marker) => marker.release === release).flatMap((marker) => laterMonth(marker.builds, month) ?? []).filter((build) => !securityAlone || !isCumulative(build));
    if (builds.length > 0) updates.set(cve, [...(updates.get(cve) ?? []), ...builds.map((build) => ({ release, build }))]);
  };
  for (const { cve, release, month, unbounded } of said.values()) if (unbounded) add(cve, release, month);
  const done = new Set<string>();
  for (const { cve_id: cve, month, product, version } of named) {
    const release = releaseOf(`${product} ${version ?? ''}`);
    const key = `${cve}|${release}`;
    // What Microsoft says of the release counts: its bounds, or the lack of one. Bounds on the cumulative updates alone leave the other track unsaid.
    const own = said.get(key);
    if (!release || (own && !own.cumulativeAlone) || done.has(key)) continue;
    done.add(key);
    add(cve, release, monthNumber(month), !!own);
  }
  return updates;
}

/** `sqlServerUpdates` on the platform cache: one read of the records of Microsoft, one of what the NVD names without a bound. */
export async function readSqlServerUpdates(mg: Pick<EntityManager, 'query'>): Promise<Map<string, WindowsUpdate[]>> {
  const named = await mg.query(
    `SELECT DISTINCT m.cve_id, m.product, m.version_exact AS version, to_char(c.published_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
       FROM vulnerability_cve_matches m
       JOIN vulnerability_cves c ON c.cve_id = m.cve_id
      WHERE m.vulnerable AND m.product = ANY($1::text[]) AND m.version_start IS NULL AND m.version_end IS NULL AND c.published_at < $2::date`,
    [['a:microsoft:sql_server', ...RELEASES.map((release) => `a:microsoft:sql_server_${release}`)], PUBLISHED_BEFORE],
  );
  return sqlServerUpdates(await mg.query(
    `SELECT a.cve_id, to_char(r.published_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, a.product_key, a.versions
       FROM vulnerability_cve_affected a
       JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id
      WHERE a.vendor_key = 'microsoft' AND a.product_key LIKE 'microsoft sql server 20%' AND a.container = 'cna'
        AND r.assigner = 'microsoft' AND r.state = 'published' AND r.published_at < $1::date`,
    [PUBLISHED_BEFORE],
  ), named);
}

/** The cumulative updates a technology follows, of Windows Server or of SQL Server; none for any other. Each is read once, when it is first asked for. */
export type CumulativeUpdates = (tech: Followed) => Promise<Map<string, WindowsUpdate[]>>;
export function cumulativeUpdates(mg: Pick<EntityManager, 'query'>): CumulativeUpdates {
  let windows: Promise<Map<string, WindowsUpdate[]>> | undefined;
  let sqlServer: Promise<Map<string, WindowsUpdate[]>> | undefined;
  return (tech) => {
    if (isWindowsServer(tech)) return windows ??= readWindowsUpdates(mg);
    return isSqlServer(tech) ? sqlServer ??= readSqlServerUpdates(mg) : Promise.resolve(new Map());
  };
}
