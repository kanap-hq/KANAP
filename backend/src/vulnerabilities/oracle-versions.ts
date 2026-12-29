import { sameBranch, type SourceReading } from './vulnerability-arbitration';
import type { ParsedAffected } from './cve-record';
import { compareSegments, cpeVersionAndUpdate, parseVersion, withoutEpoch, type MatchCriterion, type MatchVersion } from './vulnerability-rules';

/**
 * Oracle names one version for each branch, the last one it supports: `21.0.12.1` stands for Java 21
 * up to that number. Its advisories say that earlier versions are likely affected, and OpenJDK
 * publishes the same CVE for these versions "and earlier". Read as a version alone, it left an older
 * one out, the least safe of the branch.
 *
 * An older version of the same branch is concerned for Java, and to confirm for the other products
 * of Oracle. Only on the records Oracle publishes (`Evidence.oracle`): elsewhere, a version named
 * alone is often the only one affected (Fortinet, Grafana), or one of a list (the NVD, for a library
 * that a product of Oracle holds).
 */

/** A column more: whether Oracle publishes the CVE. Read by its key, never the whole table (`EXISTS` hashes it). */
export const ofOracleSql = (cveId: string): string => `,
                (SELECT o.assigner = 'oracle' FROM vulnerability_cve_records o WHERE o.cve_id = ${cveId}) AS of_oracle`;

/**
 * A version named alone as affected, on a product of Oracle (empty for a range). `pack`: the Enterprise
 * Performance Pack of Java 8 (`8u503-perf`), an edition apart that says nothing of the ordinary Java 8.
 */
type NamedVersion = { java: boolean; version: string; update: string; pack: boolean };

const ORACLE_PRODUCT = /^[aho]:oracle:/;
const ORACLE_VENDOR = /^oracle\b/;
const PACK = /-perf\b|:enterprise_performance_pack:/;
/** Java SE and GraalVM, not a product for Java (`Oracle Platform Security for Java`). */
const JAVA = /(?<!for )\b(?:java|jdk|jre|openjdk|graalvm)(?:\b|_)/;

/** Whether a technology follows a product of Oracle, by its CPE products or by its CVE.org names. */
export const followsOracle = (products: readonly string[], vendorKeys: readonly string[]): boolean => (
  products.some((product) => ORACLE_PRODUCT.test(product)) || vendorKeys.some((key) => ORACLE_VENDOR.test(key)));

/** What CVE.org names as affected (its CNA and ADP blocks). */
export const namedInBlocks = (blocks: ReadonlyArray<{ block: ParsedAffected }>): NamedVersion[] => blocks.flatMap(({ block }) => (
  !ORACLE_VENDOR.test(block.vendor_key) ? [] : block.versions.filter(({ status }) => status !== 'unaffected').map(({ version, lessThan, lessThanOrEqual }) => ({
    java: JAVA.test(block.product_key), version: (lessThan ?? lessThanOrEqual) == null ? version ?? '' : '', update: '', pack: PACK.test(version ?? ''),
  }))));

/** What the NVD names as affected. Java 8 has its number in the update of the CPE: `jdk:1.8.0:update503`. */
export const namedInCriteria = (criteria: ReadonlyArray<MatchCriterion & { product: string }>): NamedVersion[] => (
  criteria.filter(({ product }) => ORACLE_PRODUCT.test(product)).map(({ product, version_exact, criteria: cpe }) => ({
    java: JAVA.test(product), version: version_exact ?? '', update: cpeVersionAndUpdate(cpe ?? '')?.update ?? '', pack: PACK.test(cpe ?? ''),
  })));

/** The reading of a source on a CVE Oracle publishes, with what it says of the versions below the ones it names. */
export function withOlderVersions(reading: SourceReading | null, version: MatchVersion, published: () => NamedVersion[]): SourceReading | null {
  // Affected already, or past the end of a range of its branch: the source has spoken.
  if (!reading || reading.verdict === 'affected' || (reading.verdict === 'not_affected' && reading.bounded)) return reading;
  const named = published();
  const older = named.filter((one) => isOlder(version, one));
  if (older.some(({ java }) => java)) return { source: reading.source, verdict: 'affected', bounded: true, fixedVersion: null };
  if (reading.verdict === 'not_affected') return older.length === 0 ? reading : { source: reading.source, verdict: 'unknown', bounded: false, fixedVersion: null };
  // `8u511` and `8u503` were no numbers to compare, and are once read as Java: a newer one is not concerned.
  const decided = older.length === 0 && named.length > 0 && javaNumber(numberOf(version)) != null
    && named.every(({ java, version: text, update }) => java && (javaNumber(text, update) != null || /^\d+$/.test(text)));
  return decided ? { source: reading.source, verdict: 'not_affected', bounded: false, fixedVersion: null } : reading;
}

const numberOf = (version: MatchVersion): string => version.cpe_version?.trim() || version.label?.trim() || '';

/** Whether the version is of the branch of the one named, and below it. A Java 8 of the very update named counts too. */
function isOlder(version: MatchVersion, { java, version: text, update, pack }: NamedVersion): boolean {
  const raw = numberOf(version);
  if (pack && !/perf/i.test(raw)) return false;
  if (java) {
    const own = javaNumber(raw);
    const named = javaNumber(text, update);
    // `8u503` is every build of the update 503.
    if (own && named) return own[0] === named[0] && compareSegments(own[0] <= 8 ? own.slice(0, named.length) : own, named) <= 0;
  }
  const own = parseVersion(raw);
  const named = parseVersion(text);
  // An update apart from the number (`12.0:sp1`) is not a number to compare.
  if (!own || !named || own.segments.length < 2 || !/^[*-]?$/.test(update)) return false;
  const [mine, theirs] = [own, named].map((one) => ({ ...one, segments: releaseOf(one.segments) }));
  return sameBranch(version, mine, theirs) && compareSegments(mine.segments, theirs.segments) < 0;
}

/** The middleware of Oracle has five numbers, the last one always 0 (`12.2.1.4.0`): the fourth tells the releases of a branch apart. */
const releaseOf = (segments: number[]): number[] => (segments.length === 5 && segments[4] === 0 ? segments.slice(0, 4) : segments);

/** The release (`8`, `1.8.0`), its update, and the build behind it. */
const UP_TO_8 = /^(?:1\.)?([5-8])(?:\.0)?(?:[._\s-]*(?:update|u)[\s_]*|[._])(\d+)(?:[._-]*b?(\d+))?/;

/**
 * A Java number as its release, 0, its update and what follows. Null for a release alone (`21`), and
 * for another numbering (GraalVM Enterprise Edition `21.3.18`).
 * Up to Java 8, one update has many forms: `8u503` and `8u511b33` (Oracle), `1.8.0_502-b09` (the
 * command line), `1.8.0.502.b08` (Red Hat), `8 Update 502`, `8.0.512.0` (Semeru, Temurin on Windows),
 * and `8.0.5020.9` for Oracle on Windows, which writes ten times the update.
 */
export function javaNumber(raw: string, update = ''): number[] | null {
  const text = withoutEpoch(raw).toLowerCase();
  const old = UP_TO_8.exec(/^update/.test(update) ? `${text} ${update}` : text);
  if (old) {
    const number = Number(old[2]);
    return number === 0 ? null : [Number(old[1]), 0, number >= 1000 ? Math.floor(number / 10) : number, ...(old[3] ? [Number(old[3])] : [])];
  }
  const segments = parseVersion(text)?.segments;
  return segments && segments.length > 2 && segments[0] > 8 && segments[1] === 0 ? segments : null;
}
