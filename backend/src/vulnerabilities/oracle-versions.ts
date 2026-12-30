import type { SourceReading } from './vulnerability-arbitration';
import type { ParsedAffected } from './cve-record';
import { compareSegments, cpeVersionAndUpdate, parseVersion, sameBranch, withoutEpoch, type MatchCriterion, type MatchVersion } from './vulnerability-rules';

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
 * What a source names as affected on a product of Oracle: a version alone, or the end of a range (`range`).
 * `pack`: the Enterprise Performance Pack of Java 8 (`8u503-perf`), an edition apart that says nothing of the
 * ordinary Java 8. `apart`: another product filed under the same name (JRockit under Java).
 */
type NamedVersion = { java: boolean; version: string; update: string; pack: boolean; apart?: boolean; range?: { start: string | null; including: boolean } };

const ORACLE_PRODUCT = /^[aho]:oracle:/;
const ORACLE_VENDOR = /^oracle\b/;
const PACK = /-perf\b|:enterprise_performance_pack:/;
/** Java SE and GraalVM, not a product for Java (`Oracle Platform Security for Java`). */
const JAVA = /(?<!for )\b(?:java|jdk|jre|openjdk|graalvm)(?:\b|_)/;

/** Whether a technology follows a product of Oracle, by its CPE products or by its CVE.org names. */
export const followsOracle = (products: readonly string[], vendorKeys: readonly string[]): boolean => (
  products.some((product) => ORACLE_PRODUCT.test(product)) || vendorKeys.some((key) => ORACLE_VENDOR.test(key)));

const JAVA_SE_PRODUCT = /^a:(?:oracle|sun):(?:jdk|jre|java_se|openjdk)$/;
/** Whether a technology is Java SE, or GraalVM: Oracle files both under one name. */
const isJavaSe = (tech: Followed): boolean => tech.products.some((product) => JAVA_SE_PRODUCT.test(product)) || tech.names.some(({ product }) => /\bjava/i.test(product));
type Followed = { products: readonly string[]; names: ReadonlyArray<{ product: string }> };

/** `java se: 7u231`, `oracle_graalvm_enterprise_edition_20.3.3`, `jrockit: r28.3.18`: the product, then its number. */
const LABELLED = /^([a-z][a-z _]*?)[\s:_]+(?=r?\d)/;

/**
 * What a text of CVE.org names on Java. Until 2024 one text held several versions, and several products:
 * `Java SE: 7u231, 8u221, 11.0.4, 13; Java SE Embedded: 8u221; JRockit: R28.3.18`.
 */
function javaPieces(text: string, productKey: string, javaSe: boolean): Array<{ version: string; apart: boolean }> {
  return text.toLowerCase().split(';').map((part) => part.trim()).filter(Boolean).flatMap((part) => {
    const label = LABELLED.exec(part);
    const product = label ? label[1].replace(/_/g, ' ') : productKey;
    // Under a name that says both, a number alone is of Java SE.
    const own = javaSe ? /^(?:oracle )?(?:java(?: se)?|jdk|jre|openjdk)$/.test(product) || (!label && /\bjava/.test(product)) : /graalvm/.test(product);
    return part.slice(label?.[0].length ?? 0).split(',').map((version) => ({ version: version.trim(), apart: !own }));
  });
}

/** What CVE.org names as affected (its CNA and ADP blocks). */
export const namedInBlocks = (blocks: ReadonlyArray<{ block: ParsedAffected }>, tech: Followed): NamedVersion[] => blocks.flatMap(({ block }) => (
  !ORACLE_VENDOR.test(block.vendor_key) ? [] : block.versions.filter(({ status }) => status !== 'unaffected').flatMap(({ version, lessThan, lessThanOrEqual }): NamedVersion[] => {
    const java = JAVA.test(block.product_key);
    const text = (lessThan ?? lessThanOrEqual) == null ? version ?? '' : '';
    const pieces = java && text ? javaPieces(text, block.product_key, isJavaSe(tech)) : [{ version: text, apart: false }];
    return pieces.map((piece) => ({ java, ...piece, update: '', pack: PACK.test(piece.version) }));
  })));

/** What the NVD names as affected. Java 8 has its number in the update of the CPE: `jdk:1.8.0:update503`. */
export const namedInCriteria = (criteria: ReadonlyArray<MatchCriterion & { product: string }>): NamedVersion[] => (
  criteria.filter(({ product }) => ORACLE_PRODUCT.test(product)).map(({ product, version_exact, version_start, version_end, end_including, criteria: cpe }) => {
    const java = JAVA.test(product);
    const range = java && version_exact == null && version_end != null ? { start: version_start ?? null, including: end_including === true } : undefined;
    return { java, version: (range ? version_end : version_exact) ?? '', update: cpeVersionAndUpdate(cpe ?? '')?.update ?? '', pack: PACK.test(cpe ?? ''), range };
  }));

/** The reading of a source on a CVE Oracle publishes, with what it says of the versions below the ones it names. */
export function withOlderVersions(reading: SourceReading | null, version: MatchVersion, published: () => NamedVersion[]): SourceReading | null {
  // Affected already, or past the end of a range of its branch: the source has spoken.
  if (!reading || reading.verdict === 'affected' || (reading.verdict === 'not_affected' && reading.bounded)) return reading;
  const named = published();
  const says = named.map((one) => ({ java: one.java, verdict: one.java ? onJava(version, one) : isOlder(version, one) ? 'older' : null }));
  if (says.some(({ java, verdict }) => java && verdict === 'older')) return { source: reading.source, verdict: 'affected', bounded: true, fixedVersion: null };
  const older = says.some(({ verdict }) => verdict === 'older');
  if (reading.verdict === 'not_affected') return older ? { source: reading.source, verdict: 'unknown', bounded: false, fixedVersion: null } : reading;
  // `8u511` and `8u503` were no numbers to compare, and are once read as Java: a newer one is not concerned.
  return says.length > 0 && says.every(({ verdict }) => verdict === 'apart') ? { source: reading.source, verdict: 'not_affected', bounded: false, fixedVersion: null } : reading;
}

const numberOf = (version: MatchVersion): string => version.cpe_version?.trim() || version.label?.trim() || '';

/** What a name says of an installed Java: `older` (concerned), `apart` (past it, another release, another product), or null when it cannot be read. */
function onJava(version: MatchVersion, one: NamedVersion): 'older' | 'apart' | null {
  if (one.apart) return 'apart';
  const raw = numberOf(version);
  if (one.pack && !/perf/i.test(raw)) return 'apart';
  const own = javaNumber(raw);
  const release = own?.[0] ?? javaRelease(raw);
  // Not a number of Java: the former GraalVM Enterprise Edition (`21.3.8`) is compared as it is written.
  if (release == null) return isOlder(version, one) ? 'older' : null;
  if (/^\d+\.[1-9]/.test(one.version) && !/^1\.\d(?!\d)/.test(one.version)) return 'apart';
  // `17:23.0.13.1`: a GraalVM for JDK 17 with a number of its own.
  if (one.version.includes(':')) return null;
  const named = javaNumber(one.version, one.update);
  const last = named?.[0] ?? javaRelease(one.version);
  if (last == null) return null;
  const start = one.range?.start;
  const from = start ? javaNumber(start) : null;
  const first = !one.range ? last : start ? from?.[0] ?? javaRelease(start) : 0;
  if (first == null) return null;
  if (release < first || release > last) return 'apart';
  if (from && release === first) {
    if (!own) return null;
    if (compareSegments(own, from) < 0) return 'apart';
  }
  if (release < last) return 'older';
  if (one.range && !one.range.including && !named) return 'apart';
  if (!own) return null;
  // `13` alone is that very version. Up to Java 8, a release without its update says less.
  if (!named) return one.range || (last <= 8 && /^\*?$/.test(one.update)) ? null : 'apart';
  // `8u503` is every build of the update 503.
  const compared = compareSegments(own[0] <= 8 ? own.slice(0, named.length) : own, named);
  return compared > 0 || (compared === 0 && one.range?.including === false) ? 'apart' : 'older';
}

/** Whether the version is of the branch of the one named, and below it. */
function isOlder(version: MatchVersion, { version: text, update }: NamedVersion): boolean {
  const own = parseVersion(numberOf(version));
  const named = parseVersion(text);
  // An update apart from the number (`12.0:sp1`) is not a number to compare.
  if (!own || !named || own.segments.length < 2 || !/^[*-]?$/.test(update)) return false;
  const [mine, theirs] = [own, named].map((one) => ({ ...one, segments: releaseOf(one.segments) }));
  return sameBranch(version, mine, theirs) && compareSegments(mine.segments, theirs.segments) < 0;
}

/** The release of a Java that gives no more: `21`, `17.0`, `1.8.0`, and `1.4.2_38`, which is Java 4. */
function javaRelease(raw: string): number | null {
  const read = /^(?:1\.([1-9])(?!\d)|(\d+)(?:\.0)*$)/.exec(withoutEpoch(raw).trim());
  return read ? Number(read[1] ?? read[2]) : null;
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
