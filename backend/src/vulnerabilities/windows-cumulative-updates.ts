/**
 * The Windows vulnerabilities published before Microsoft gave the fixed builds (lot V2 of 26.12.5).
 * Until early 2021 its records say "affected until publication", or only name the release: no
 * source bounds them, and a server fully up to date kept more than a thousand of them for ever.
 *
 * Windows updates are cumulative: a build that reaches the fixes Microsoft published for the same
 * branch at least 12 months after the vulnerability has its fix too. The build of a month is known
 * from the vulnerabilities of that month that have a bound (low median, five at least).
 *
 * The NVD also names a release alone where Microsoft says nothing of it in a field that is read: a sentence
 * until 2018 (EternalBlue: "The SMBv1 server in Microsoft Windows Vista SP2; ... Windows Server 2016"), or
 * other releases only. The monthly bulletins of Microsoft were read for each of them (the 843 of December
 * 2026, api.msrc.microsoft.com): fixed by the cumulative update of the release, or the release is not named.
 * The exceptions are `OWN_STEP`, and what came out before the updates of a release were cumulative
 * (`CUMULATIVE_SINCE`): those are to confirm at such a build, never set aside.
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
/** The last records without a bound are of April 2021, those of the NVD of February 2024: the ones read go past their margin. */
const PUBLISHED_BEFORE = '2025-04-01';

/**
 * Fixed otherwise than by the cumulative update of the time, as the page of each one says
 * (https://msrc.microsoft.com/update-guide/vulnerability/<CVE>, read in December 2026): they stay.
 * The six of RemoteFX vGPU (CVE-2020-1032 to 1043) are not here: no patch, and the updates since April 2021
 * no longer contain the feature (KB4570006).
 */
const ANOTHER_STEP = new Set([
  'CVE-2018-8566', // servicing stack update (KB4465659, KB4465664)
  'CVE-2019-1316', // setup dynamic update (KB4519335, KB4519337)
  'CVE-2020-0689', // separate Secure Boot update (KB5012170)
  'CVE-2020-1346', // servicing stack update (KB4565912, KB4558997)
  'CVE-2021-1731', // the PFX files are to be made again after the update
]);

/**
 * Named by the NVD alone, and not fixed by the cumulative update alone, as the bulletin or the advisory of
 * Microsoft says: a setting to make, a separate update, or no fix.
 */
const OWN_STEP = new Set([
  'CVE-2016-7247', // Secure Boot: the revocation depends on the firmware
  'CVE-2017-8563', // LdapEnforceChannelBinding to set (KB4034879)
  'CVE-2018-0886', // CredSSP: a group policy to set
  'CVE-2018-3639', // speculative store bypass: a registry value to set (ADV180012)
  'CVE-2018-17612', // certificates of a third party to remove (ADV180029)
  'CVE-2019-9510', // Remote Desktop and the lock screen: by design, no fix
  'CVE-2020-15705', 'CVE-2020-15706', 'CVE-2020-15707', // GRUB: separate Secure Boot update
  'CVE-2022-34301', 'CVE-2022-34302', 'CVE-2022-34303', // boot loaders: separate Secure Boot update (KB5012170)
  'CVE-2023-20569', // AMD processors: a setting to make
]);
/** Fixed by a cumulative update much later than published: in January 2021 on 2012 R2 (KB4598285) and 2016 (KB4598243). */
const FIXED_LATE: Record<string, string> = { 'CVE-2018-8455': '2021-01' };
/** The month the updates of these releases became cumulative; from the first day for the later ones. */
const CUMULATIVE_SINCE: Record<string, string> = { '2012': '2016-10', '2012 r2': '2016-10' };
/**
 * Until October 2023 these releases also had security updates that hold the fixes of their month alone: a build
 * below does not tell which of the two a server takes. Since then, one update a month, cumulative.
 */
const BUILDS_SINCE: Record<string, string> = { '2012': '2023-11', '2012 r2': '2023-11' };

/** One `affected` block of a Microsoft record that names a Windows Server. `month`: its publication, `2020-08`. */
export type MicrosoftStatement = { cve_id: string; month: string; product_key: string; versions: ParsedAffectedVersion[] };
/** For a release, the build from which the vulnerability is known to be fixed; `unsure`: from which it is to confirm. */
export type WindowsUpdate = { release: string; build: string; unsure?: true };
/** A vulnerability the NVD gives without a bound on a release (`o:microsoft:windows_server_2016`). */
export type NamedByNvd = { cve_id: string; month: string; product: string };

export function isWindowsServer(tech: { products: readonly string[]; names: readonly CveName[] }): boolean {
  return tech.products.some((product) => product.startsWith('o:microsoft:windows_server'))
    || tech.names.some((name) => cveNameKey(name.vendor) === 'microsoft' && cveNameKey(name.product).startsWith('windows server '));
}

const CORE = / ?(?:server )?core installation$/;
export const monthNumber = (month: string): number => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
const segments = (build: string): number[] => build.split('.').map(Number);
export const isBuild = (text: string | null | undefined): text is string => /^\d+\.\d+\.\d+\.\d+$/.test(text ?? '');
/** The updates a build belongs to: `10.0.17763` for Windows; for SQL Server, its track (`14.0.3`: 14.0.3000 to 14.0.3999). */
export const trackOf = (build: string): string => (/^1[3-7]\./.test(build) ? build.replace(/\d{3}\.\d+$/, '') : build.slice(0, build.lastIndexOf('.')));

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
export function windowsUpdates(rows: readonly MicrosoftStatement[], named: readonly NamedByNvd[] = []): Map<string, WindowsUpdate[]> {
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
      else unbounded.set(key, { cve, release, month: monthNumber(FIXED_LATE[cve] ?? month), every: statement.unbounded });
      const end = version.lessThan?.trim();
      if (version.status !== 'affected' || !isBuild(end)) continue;
      const months = ends.get(release) ?? ends.set(release, new Map()).get(release)!;
      const of = months.get(monthNumber(month)) ?? months.set(monthNumber(month), new Map()).get(monthNumber(month))!;
      const known = of.get(cve);
      if (!known || compareSegments(segments(end), segments(known)) > 0) of.set(cve, end);
    }
  }
  const markers = new Map(Array.from(ends, ([release, months]) => [release, monthBuilds(months).filter(({ month }) => month >= monthNumber(BUILDS_SINCE[release] ?? '0000-01'))]));
  const updates = new Map<string, WindowsUpdate[]>();
  const add = (cve: string, release: string, month: number, unsure?: boolean) => {
    const build = laterMonth(markers.get(release) ?? [], month);
    if (build) updates.set(cve, [...(updates.get(cve) ?? []), { release, build, ...(unsure ? { unsure: true as const } : {}) }]);
  };
  for (const { cve, release, month, every } of unbounded.values()) if (every && !ANOTHER_STEP.has(cve)) add(cve, release, month);
  for (const { cve_id: cve, month, product } of named) {
    // One product for 2012 and 2012 R2.
    for (const release of RELEASES.filter((known) => known.replace(/ r2$/, '') === product.replace('o:microsoft:windows_server_', ''))) {
      if (unbounded.has(`${cve}|${release}`) || ANOTHER_STEP.has(cve)) continue;
      add(cve, release, monthNumber(FIXED_LATE[cve] ?? month), OWN_STEP.has(cve) || month < (CUMULATIVE_SINCE[release] ?? '') || undefined);
    }
  }
  return updates;
}

/** The build of the first month known past the margin. */
export const laterMonth = (builds: ReadonlyArray<{ month: number; build: string }>, month: number): string | undefined => builds.find((known) => known.month >= month + MARGIN_MONTHS)?.build;

/** The build of each month that has enough bounded vulnerabilities, oldest month first. */
export function monthBuilds(months: Map<number, Map<string, string>>): Array<{ month: number; build: string }> {
  return Array.from(months, ([month, builds]) => ({ month, builds: Array.from(builds.values()) }))
    .filter(({ builds }) => builds.length >= MONTH_MINIMUM)
    .map(({ month, builds }) => ({
      month,
      build: builds.sort((a, b) => compareSegments(segments(a), segments(b)))[Math.floor((builds.length - 1) / 2)],
    }))
    .sort((a, b) => a.month - b.month);
}

/** The update an exact number has reached, null when there is none. */
function reached(version: MatchVersion, updates: readonly WindowsUpdate[] | undefined): WindowsUpdate | null {
  // Asked for every CVE of a pass, and hardly any has one.
  if (!updates) return null;
  const installed = version.cpe_version?.trim() || version.label?.trim();
  if (!isBuild(installed)) return null;
  const [, year, r2] = /\b(20\d\d)(?:\s*(r2))?\b/i.exec(version.label ?? '') ?? [];
  const update = updates.find(({ release, build }) => release === (r2 ? `${year} r2` : year) && trackOf(build) === trackOf(installed));
  if (!update || compareSegments(segments(installed), segments(update.build)) < 0) return null;
  return update;
}

/** What the cumulative updates say of an exact number, null when they say nothing. */
export function cumulativeReading(version: MatchVersion, updates: readonly WindowsUpdate[] | undefined): SourceReading | null {
  const update = reached(version, updates);
  return update && !update.unsure ? { source: 'cve_org', verdict: 'not_affected', bounded: false, cumulative: true, fixedVersion: update.build } : null;
}

/** The reading of the NVD, to confirm when it names the release alone, the build is of a year later and the update alone does not fix it. */
export function withoutDate(reading: SourceReading | null, version: MatchVersion, updates: readonly WindowsUpdate[] | undefined): SourceReading | null {
  return reading?.verdict === 'affected' && !reading.bounded && reached(version, updates)?.unsure ? { ...reading, verdict: 'unknown' } : reading;
}

/** `windowsUpdates` on the platform cache: one read of the records Microsoft published on these releases, one of what the NVD names without a bound. */
export async function readWindowsUpdates(mg: Pick<EntityManager, 'query'>): Promise<Map<string, WindowsUpdate[]>> {
  const products = ['windows server', ...RELEASES.flatMap((release) => [`windows server ${release}`, `windows server ${release} server core installation`])];
  const named: NamedByNvd[] = await mg.query(
    `SELECT DISTINCT m.cve_id, m.product, to_char(c.published_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
       FROM vulnerability_cve_matches m
       JOIN vulnerability_cves c ON c.cve_id = m.cve_id
      WHERE m.vulnerable AND m.product = ANY($1::text[]) AND m.version_start IS NULL AND m.version_end IS NULL
        AND COALESCE(m.version_exact, '-') IN ('*', '-') AND c.published_at < $2::date`,
    [Array.from(new Set(RELEASES.map((release) => `o:microsoft:windows_server_${release.replace(/ r2$/, '')}`))), PUBLISHED_BEFORE],
  );
  return windowsUpdates(await mg.query(
    `SELECT a.cve_id, to_char(r.published_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, a.product_key, a.versions
       FROM vulnerability_cve_affected a
       JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id
      WHERE a.vendor_key = 'microsoft' AND a.product_key = ANY($1::text[]) AND a.container = 'cna'
        AND r.assigner = 'microsoft' AND r.state = 'published' AND r.published_at < $2::date`,
    [products, PUBLISHED_BEFORE],
  ), named);
}

/**
 * The month a CVE that this rule set aside came out (`2020-08`), null for any other row.
 * The verdict keeps the build that showed the fix: a build Microsoft gives as a bound of that very
 * CVE is an ordinary verdict. `technology`: the alias of its technology, as other publishers number that way too.
 */
export const cumulativeMonthSql = (row: string, technology: string): string => `CASE
    WHEN concat(array_to_string(${technology}.cpe_products, ' '), ${technology}.cve_names::text) ILIKE '%microsoft%' AND NOT ${row}.matching AND ${row}.verdict_source = 'cve_org' AND ${row}.verdict_fixed_version ~ '^(6|10|1[3-7])[.][0-9]+[.][0-9]+[.][0-9]+$'
    THEN (SELECT to_char(m.published_at AT TIME ZONE 'UTC', 'YYYY-MM') FROM vulnerability_cve_records m
           WHERE m.cve_id = ${row}.cve_id
             AND NOT EXISTS (SELECT 1 FROM vulnerability_cve_affected b
                              WHERE b.cve_id = m.cve_id AND b.versions @> jsonb_build_array(jsonb_build_object('lessThan', ${row}.verdict_fixed_version))))
  END`;
