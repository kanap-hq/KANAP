/**
 * The Windows vulnerabilities published before Microsoft gave the fixed builds (lot V2 of 26.12.5).
 * Until early 2021 its records say "affected until publication", or only name the release: no
 * source bounds them, and a server fully up to date kept more than a thousand of them for ever.
 *
 * Windows updates are cumulative: a build that reaches the fixes Microsoft published for the same
 * branch at least 12 months after the vulnerability has its fix too. The build of a month is known
 * from the vulnerabilities of that month that have a bound (low median, five at least).
 *
 * The arbitration (`arbitrate`) reads it last: any bound that compares wins. Everything comes from
 * the records already in the database, read once per pass (`readWindowsUpdates`).
 */
import type { EntityManager } from 'typeorm';
import type { CveName } from './cve-affected-rules';
import { cveNameKey, type ParsedAffectedVersion } from './cve-record';
import type { SourceReading } from './vulnerability-arbitration';
import { compareSegments, type MatchVersion } from './vulnerability-rules';

/** The releases whose records were read one by one. Later ones have had bounds from their first day. */
const RELEASES = ['2012', '2012 r2', '2016', '2019', '2022', '2025'];
const MARGIN_MONTHS = 12;
const MONTH_MINIMUM = 5;
/** The last records without a bound are of April 2021: the ones read stop long after their margin. */
const PUBLISHED_BEFORE = '2023-01-01';

/**
 * Fixed otherwise than by the cumulative update of the time, as the page of each one says
 * (https://msrc.microsoft.com/update-guide/vulnerability/<CVE>, read in December 2026): they stay.
 */
const ANOTHER_STEP = new Set([
  'CVE-2018-8455', // fixed in January 2021 only on 2012 R2 (KB4598285) and 2016 (KB4598243)
  'CVE-2018-8566', // servicing stack update (KB4465659, KB4465664)
  'CVE-2019-1316', // setup dynamic update (KB4519335, KB4519337)
  'CVE-2020-0689', // separate Secure Boot update (KB5012170)
  'CVE-2020-1032', 'CVE-2020-1036', 'CVE-2020-1040', 'CVE-2020-1041', 'CVE-2020-1042', 'CVE-2020-1043', // RemoteFX vGPU: no patch
  'CVE-2020-1346', // servicing stack update (KB4565912, KB4558997)
  'CVE-2021-1731', // the PFX files are to be made again after the update
]);

/** One `affected` block of a Microsoft record that names a Windows Server. `month`: its publication, `2020-08`. */
export type MicrosoftStatement = { cve_id: string; month: string; product_key: string; versions: ParsedAffectedVersion[] };
/** For a release, the build from which the vulnerability is known to be fixed. */
export type WindowsUpdate = { release: string; build: string };

export function isWindowsServer(tech: { products: readonly string[]; names: readonly CveName[] }): boolean {
  return tech.products.some((product) => product.startsWith('o:microsoft:windows_server'))
    || tech.names.some((name) => cveNameKey(name.vendor) === 'microsoft' && cveNameKey(name.product).startsWith('windows server '));
}

const CORE = / ?(?:server )?core installation$/;
const monthNumber = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
const segments = (build: string): number[] => build.split('.').map(Number);
const isBuild = (text: string | null | undefined): text is string => /^\d+\.\d+\.\d+\.\d+$/.test(text ?? '');
const branchOf = (build: string): string => build.slice(0, build.lastIndexOf('.'));

/** The release a statement speaks of, and whether it has no bound: "until publication", or the name alone. */
function readStatement(productKey: string, version: ParsedAffectedVersion): { release: string; unbounded: boolean } | null {
  const name = cveNameKey(version.version ?? '');
  const product = productKey.replace(CORE, '');
  // "Windows Server", version "2019  (Core installation)".
  const inVersion = product === 'windows server';
  const release = inVersion ? name.replace(CORE, '') : product.replace(/^windows server /, '');
  if (!RELEASES.includes(release)) return null;
  const open = version.status === 'affected' && !version.lessThanOrEqual && version.changes.length === 0;
  const nameAlone = !version.lessThan && (inVersion || name === product || name === 'server core installation');
  return { release, unbounded: open && (nameAlone || version.lessThan?.trim().toLowerCase() === 'publication') };
}

/** The vulnerabilities without a bound, each with the build that has its fix, by release. */
export function windowsUpdates(rows: readonly MicrosoftStatement[]): Map<string, WindowsUpdate[]> {
  /** By release, then month, then vulnerability: the last build published for it. */
  const ends = new Map<string, Map<number, Map<string, string>>>();
  const unbounded = new Map<string, { cve: string; release: string; month: number; every: boolean }>();
  for (const { cve_id: cve, month, product_key, versions } of rows) {
    for (const version of versions) {
      const statement = readStatement(product_key, version);
      if (!statement) continue;
      const { release } = statement;
      const key = `${cve}|${release}`;
      const seen = unbounded.get(key);
      if (seen) seen.every &&= statement.unbounded;
      else unbounded.set(key, { cve, release, month: monthNumber(month), every: statement.unbounded });
      const end = version.lessThan?.trim();
      if (version.status !== 'affected' || !isBuild(end)) continue;
      const months = ends.get(release) ?? ends.set(release, new Map()).get(release)!;
      const of = months.get(monthNumber(month)) ?? months.set(monthNumber(month), new Map()).get(monthNumber(month))!;
      const known = of.get(cve);
      if (!known || compareSegments(segments(end), segments(known)) > 0) of.set(cve, end);
    }
  }
  const markers = new Map(Array.from(ends, ([release, months]) => [release, monthBuilds(months)]));
  const updates = new Map<string, WindowsUpdate[]>();
  for (const { cve, release, month, every } of unbounded.values()) {
    if (!every || ANOTHER_STEP.has(cve)) continue;
    const marker = markers.get(release)?.find((known) => known.month >= month + MARGIN_MONTHS);
    if (!marker) continue;
    updates.set(cve, [...(updates.get(cve) ?? []), { release, build: marker.build }]);
  }
  return updates;
}

/** The build of each month that has enough bounded vulnerabilities, oldest month first. */
function monthBuilds(months: Map<number, Map<string, string>>): Array<{ month: number; build: string }> {
  return Array.from(months, ([month, builds]) => ({ month, builds: Array.from(builds.values()) }))
    .filter(({ builds }) => builds.length >= MONTH_MINIMUM)
    .map(({ month, builds }) => ({
      month,
      build: builds.sort((a, b) => compareSegments(segments(a), segments(b)))[Math.floor((builds.length - 1) / 2)],
    }))
    .sort((a, b) => a.month - b.month);
}

/** What the cumulative updates say of an exact number, null when they say nothing. */
export function cumulativeReading(version: MatchVersion, updates: readonly WindowsUpdate[] | undefined): SourceReading | null {
  // Asked for every CVE of a pass, and hardly any has one.
  if (!updates) return null;
  const installed = version.cpe_version?.trim() || version.label?.trim();
  if (!isBuild(installed)) return null;
  const [, year, r2] = /\b(20\d\d)(?:\s*(r2))?\b/i.exec(version.label ?? '') ?? [];
  const update = updates.find(({ release }) => release === (r2 ? `${year} r2` : year));
  if (!update || branchOf(update.build) !== branchOf(installed) || compareSegments(segments(installed), segments(update.build)) < 0) return null;
  return { source: 'cve_org', verdict: 'not_affected', bounded: false, cumulative: true, fixedVersion: update.build };
}

/** `windowsUpdates` on the platform cache: one read of the records Microsoft published on these releases. */
export async function readWindowsUpdates(mg: Pick<EntityManager, 'query'>): Promise<Map<string, WindowsUpdate[]>> {
  const products = ['windows server', ...RELEASES.flatMap((release) => [`windows server ${release}`, `windows server ${release} server core installation`])];
  return windowsUpdates(await mg.query(
    `SELECT a.cve_id, to_char(r.published_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, a.product_key, a.versions
       FROM vulnerability_cve_affected a
       JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id
      WHERE a.vendor_key = 'microsoft' AND a.product_key = ANY($1::text[]) AND a.container = 'cna'
        AND r.assigner = 'microsoft' AND r.state = 'published' AND r.published_at < $2::date`,
    [products, PUBLISHED_BEFORE],
  ));
}

/**
 * The month Microsoft published a CVE that this rule set aside (`2020-08`), null for any other row.
 * The verdict keeps the build that showed the fix: a build Microsoft gives as a bound of that very
 * CVE is an ordinary verdict.
 */
export const cumulativeMonthSql = (row: string): string => `CASE
    WHEN NOT ${row}.matching AND ${row}.verdict_source = 'cve_org' AND ${row}.verdict_fixed_version ~ '^(6|10)[.][0-9]+[.][0-9]+[.][0-9]+$'
    THEN (SELECT to_char(m.published_at AT TIME ZONE 'UTC', 'YYYY-MM') FROM vulnerability_cve_records m
           WHERE m.cve_id = ${row}.cve_id AND m.assigner = 'microsoft'
             AND NOT EXISTS (SELECT 1 FROM vulnerability_cve_affected b
                              WHERE b.cve_id = m.cve_id AND b.versions @> jsonb_build_array(jsonb_build_object('lessThan', ${row}.verdict_fixed_version))))
  END`;
