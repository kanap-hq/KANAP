import * as assert from 'node:assert/strict';
import { probesOf, type CveName } from '../cve-affected-rules';
import { cveNameKey, type ParsedAffected, type ParsedAffectedVersion } from '../cve-record';
import { followsOracle, javaNumber } from '../oracle-versions';
import { arbitrate } from '../vulnerability-arbitration';
import { readingsOf, type Evidence, type MatchTechnology } from '../vulnerability-match.service';
import { cpeProduct } from '../vulnerability-rules';

// The versions Oracle names in its advisories of October to December 2026 (CVE.org and the NVD):
// one for each branch, the last one supported, which stands for the older ones. No database.

const named = (version: string, patch: Partial<ParsedAffectedVersion> = {}): ParsedAffectedVersion => ({
  version, status: 'affected', versionType: 'semver', lessThan: null, lessThanOrEqual: null, changes: [], ...patch,
});
const block = (product: string, versions: ParsedAffectedVersion[], vendor = 'Oracle Corporation'): ParsedAffected => ({
  container: 'cna', vendor, product, vendor_key: cveNameKey(vendor), product_key: cveNameKey(product),
  default_status: null, versions, cpe_products: [], cpes: [], package_name: null, collection_url: null, platforms: [], modules: [],
});
/** A criterion of the NVD, from its CPE. */
const cpe = (criteria: string) => {
  const { product, version } = cpeProduct(criteria)!;
  return { cve_id: 'CVE-2026-1', product, criteria, version_exact: version ?? null, version_start: null, start_including: null, version_end: null, end_including: null };
};

type Published = { blocks?: ParsedAffected[]; criteria?: string[]; oracle?: boolean };
/** What a technology reads of a CVE on an installed number: its basis and its sources. */
function judge(tech: Pick<MatchTechnology, 'products' | 'names'>, { blocks = [], criteria = [], oracle = true }: Published, number: string, label = number) {
  const evidence = {
    criteria: criteria.map(cpe).filter(({ product }) => tech.products.includes(product)),
    blocks: blocks.map((one) => ({ block: { ...one, id: '1', cve_id: 'CVE-2026-1' }, probes: probesOf(tech.names, tech.products, one) })).filter(({ probes }) => probes.length),
    ...(oracle ? { oracle } : {}),
  } as Evidence;
  const { basis, sources } = arbitrate(readingsOf(tech as MatchTechnology, evidence, { label, cpe_version: number }));
  return basis && `${basis} ${sources.join('+')}`;
}

/** The names of the catalog: Oracle has filed Java under each of them. */
const JAVA_SE: CveName[] = ['Oracle Java SE', 'Java', 'Java SE JDK and JRE'].map((product) => ({ vendor: 'Oracle Corporation', product }));
const ORACLE_JDK = { products: ['a:oracle:jdk', 'a:oracle:jre', 'a:oracle:java_se'], names: JAVA_SE };
/** Temurin, Corretto and the others read the CVE of Java in the NVD only, on the products of Oracle. */
const TEMURIN = { products: ['a:eclipse:temurin', 'a:oracle:jdk', 'a:oracle:openjdk'], names: [] };
const october: Published = {
  blocks: [block('Oracle Java SE', ['8u503', '8u503-perf', '11.0.32.1', '17.0.20.1', '21.0.12.1', '25.0.4.1', '27'].map((version) => named(version)))],
  criteria: ['1.8.0:update503:*:*:-', '1.8.0:update503:*:*:enterprise_performance_pack', '11.0.32.1:*:*:*:*', '17.0.20.1:*:*:*:*', '21.0.12.1:*:*:*:*', '25.0.4.1:*:*:*:*', '27:*:*:*:*'].map((end) => `cpe:2.3:a:oracle:jdk:${end}:*:*:*`),
};

function testAnOlderJavaIsConcerned() {
  for (const number of ['21.0.5', '21.0.12', '21.0.12.1', '17.0.5', '11.0.2', '25.0.1', '8u402', '1.8.0_402', '8 Update 402', '8.0.4020.8']) {
    assert.equal(judge(ORACLE_JDK, october, number), 'version_in_range cve_org+nvd', `Oracle JDK ${number}`);
  }
  for (const number of ['21.0.5+11-LTS', '21.0.12+7', '1.8.0_402-b06', '1.8.0_503-b10', '8.0.402.6', '1:17.0.12.0.7-2.el9']) {
    assert.equal(judge(TEMURIN, october, number), 'version_in_range nvd', `Temurin ${number}`);
  }
}

function testANewerJavaIsNot() {
  // The next quarter, a branch Oracle supports no more and names no more, and a version after the last branch.
  for (const number of ['21.0.13', '21.0.13.0.3', '17.0.21', '8u511', '1.8.0_511-b08', '19.0.1', '23.0.2', '28.0.1']) {
    for (const tech of [ORACLE_JDK, TEMURIN]) assert.equal(judge(tech, october, number), null, number);
  }
}

function testWhatCannotBeReadStaysToConfirm() {
  // A range, or a name that is no Java number: a newer Java 8 is not cleared on what was not read.
  for (const other of [named('8u100', { lessThanOrEqual: '8u600-b01' }), named('see the advisory')]) {
    assert.equal(judge(ORACLE_JDK, { blocks: [block('Oracle Java SE', [named('8u503'), other])] }, '8u511'), 'version_not_comparable cve_org', other.version!);
  }
  // Two updates of Java 8 compare.
  assert.equal(judge(ORACLE_JDK, { blocks: [block('Oracle Java SE', [named('8u503'), named('8u100', { lessThanOrEqual: '8u600' })])] }, '8u511'), 'version_in_range cve_org');
}

/** The texts of the advisories up to 2024: several versions in one, and the other products of the same name. */
function testTheFormerTextsAreRead() {
  const java = (product: string, ...texts: string[]): Published => ({ blocks: [block(product, texts.map((text) => named(text)))] });
  const texts: Array<[Published, string[], string[]]> = [
    [java('Java', 'Java SE: 7u231, 8u221, 11.0.4, 13', 'Java SE Embedded: 8u221'), ['8u202', '1.8.0_221-b11', '11.0.2', '7u80'], ['8u402', '11.0.28', '17.0.5', '21.0.13', '13.0.1']],
    [java('Java', 'Java SE: 6u171', '7u161', '8u152', '9.0.1; Java SE Embedded: 8u151; JRockit: R28.3.16'), ['8u144', '9.0.1'], ['8u402', '10.0.1', '21.0.5']],
    [java('Java SE JDK and JRE', 'Oracle Java SE:8u391', 'Oracle Java SE:8u391-perf', 'Oracle Java SE:17.0.9', 'Oracle GraalVM for JDK:21.0.1', 'Oracle GraalVM Enterprise Edition:20.3.12'), ['8u202', '17.0.5'], ['8u402', '17.0.12', '21.0.0.1', '21.0.13']],
    // Other products only, filed under Java.
    [java('Java', '; Java SE Embedded: 8u181', 'JRockit: R28.3.17', 'Java Advanced Management Console: 2.12'), [], ['8u144', '8u402', '21.0.5']],
  ];
  for (const [published, concerned, clear] of texts) {
    const text = published.blocks![0].versions[0].version;
    for (const number of concerned) assert.equal(judge(ORACLE_JDK, published, number), 'version_in_range cve_org', `${text} | ${number}`);
    for (const number of clear) assert.equal(judge(ORACLE_JDK, published, number), null, `${text} | ${number}`);
  }
  // A release installed without its number: another release is left out, its own stays to confirm.
  assert.equal(judge(ORACLE_JDK, texts[0][0], '21'), null);
  assert.equal(judge(ORACLE_JDK, texts[0][0], '8'), 'version_not_comparable cve_org');
}

/** GraalVM reads its own versions under the names it shares with Java. */
function testGraalVmReadsItsOwn() {
  const graalvm = { products: ['a:oracle:graalvm_for_jdk'], names: [{ vendor: 'Oracle Corporation', product: 'Oracle GraalVM for JDK' }, { vendor: 'Oracle Corporation', product: 'Oracle GraalVM' }] };
  const shared: Published = { blocks: [block('Oracle GraalVM', [named('Oracle Java SE:21.0.9'), named('Oracle GraalVM for JDK:21.0.4'), named('oracle_graalvm_enterprise_edition_21.3.11')])] };
  assert.equal(judge(graalvm, shared, '21.0.2'), 'version_in_range cve_org');
  assert.equal(judge(graalvm, shared, '21.0.7'), null);
  // A number of its own for a Java release: not read.
  assert.equal(judge(graalvm, { blocks: [block('Oracle GraalVM for JDK', [named('Oracle GraalVM for JDK 17:23.0.13.1')])] }, '17.0.12'), 'version_not_comparable cve_org');
}

/** The NVD, on Java 8: the end of a range has its update in the CPE, and the first Java 8 is `8` or `1.8.0`. */
function testTheRangesOfTheNvdAreRead() {
  const range = (criteria: string, version_end: string, patch: object = {}) => ({ ...cpe(criteria), version_exact: null, version_end, end_including: true, ...patch });
  const judged = (criteria: object[], number: string) => {
    const { basis } = arbitrate(readingsOf(TEMURIN as unknown as MatchTechnology, { criteria, blocks: [], oracle: true } as unknown as Evidence, { label: number, cpe_version: number }));
    return basis;
  };
  const old = [range('cpe:2.3:a:oracle:jdk:*:update144:*:*:*:*:*:*', '1.8.0')];
  for (const number of ['1.8.0_121-b13', '8u144', '1.7.0_80']) assert.equal(judged(old, number), 'version_in_range', number);
  for (const number of ['1.8.0_402-b06', '8u152', '11.0.2', '21.0.5']) assert.equal(judged(old, number), null, number);
  const openjdk = [
    ...['8:-', '8:milestone2', '8:update101', '8:update312'].map((end) => cpe(`cpe:2.3:a:oracle:openjdk:${end}:*:*:*:*:*:*`)),
    range('cpe:2.3:a:oracle:openjdk:*:*:*:*:*:*:*:*', '11.0.13', { version_start: '11', start_including: true }),
  ];
  for (const number of ['1.8.0_302-b08', '11.0.5']) assert.equal(judged(openjdk, number), 'version_in_range', number);
  for (const number of ['1.8.0_402-b06', '11.0.28', '17.0.5']) assert.equal(judged(openjdk, number), null, number);
}

function testAnotherAssignerSaysOnlyWhatItNames() {
  // A library in a product of Oracle, filed by its own project: the NVD names the versions one by one.
  assert.equal(judge(ORACLE_JDK, { ...october, oracle: false }, '21.0.5'), null);
}

function testTheOtherProductsAreToConfirm() {
  const virtualbox = { products: ['a:oracle:vm_virtualbox'], names: [{ vendor: 'Oracle Corporation', product: 'Oracle VM VirtualBox' }] };
  const box: Published = { blocks: [block('Oracle VM VirtualBox', [named('7.2.20')])], criteria: ['cpe:2.3:a:oracle:vm_virtualbox:7.2.20:*:*:*:*:*:*:*'] };
  assert.equal(judge(virtualbox, box, '7.2.10'), 'version_not_comparable cve_org+nvd');
  assert.equal(judge(virtualbox, box, '7.2.20'), 'version_in_range cve_org+nvd');
  for (const number of ['7.2.22', '7.1.4', '7.0.30']) assert.equal(judge(virtualbox, box, number), null, number);

  // Five numbers for the middleware, the last one always 0.
  const weblogic = { products: ['a:oracle:weblogic_server'], names: [] };
  const server: Published = { criteria: ['12.2.1.4.0', '14.1.2.0.0'].map((version) => `cpe:2.3:a:oracle:weblogic_server:${version}:*:*:*:*:*:*:*`) };
  assert.equal(judge(weblogic, server, '12.2.1.3.0'), 'version_not_comparable nvd');
  for (const number of ['14.1.1.0.0', '12.1.3.0.0', '15.1.1.0.0']) assert.equal(judge(weblogic, server, number), null, number);

  // A range says where it starts: nothing to add to it.
  const mysql = { products: [], names: [{ vendor: 'Oracle Corporation', product: 'MySQL Server' }] };
  const ranges: Published = { blocks: [block('MySQL Server', [named('8.4.2', { lessThanOrEqual: '8.4.9' })])] };
  assert.equal(judge(mysql, ranges, '8.4.1'), null);
}

function testThePerformancePackIsApart() {
  const pack: Published = {
    blocks: [block('Oracle Java SE', [named('8u511b33-perf'), named('21.0.13.0.3')])],
    criteria: ['cpe:2.3:a:oracle:jdk:1.8.0:update511_b33:*:*:enterprise_performance_pack:*:*:*', 'cpe:2.3:a:oracle:jdk:21.0.13.0.3:*:*:*:*:*:*:*'],
  };
  for (const number of ['8u402', '1.8.0_402']) assert.equal(judge(ORACLE_JDK, pack, number), null, number);
  assert.equal(judge(ORACLE_JDK, pack, '8u402-perf'), 'version_in_range cve_org+nvd');
  assert.equal(judge(ORACLE_JDK, pack, '21.0.13'), 'version_in_range cve_org+nvd');
}

function testJavaNumbers() {
  const read: Array<[string, string, number[] | null]> = [
    ['8u503', '', [8, 0, 503]], ['8u503-perf', '', [8, 0, 503]], ['8u511b33', '', [8, 0, 511, 33]], ['8 Update 412', '', [8, 0, 412]],
    ['1.8.0_502-b09', '', [8, 0, 502, 9]], ['1.8.0.502.b08-1.el9', '', [8, 0, 502, 8]], ['8.0.512.0', '', [8, 0, 512, 0]], ['8.0.4120.8', '', [8, 0, 412, 8]],
    ['1.8.0', 'update503', [8, 0, 503]], ['1.8.0', 'update511_b32', [8, 0, 511, 32]], ['8', 'update412', [8, 0, 412]], ['1.7.0_80', '', [7, 0, 80]],
    ['21.0.5+11-LTS', '', [21, 0, 5]], ['1:17.0.12.0.7-2.el9', '', [17, 0, 12, 0, 7]],
    ['21', '', null], ['8', '', null], ['1.8.0', '*', null], ['21.3.18', '', null],
  ];
  for (const [raw, update, expected] of read) assert.deepEqual(javaNumber(raw, update), expected, `${raw} ${update}`);
}

function testFollowsOracle() {
  assert.ok(followsOracle(['a:eclipse:temurin', 'a:oracle:jdk'], []) && followsOracle([], ['oracle corporation']));
  assert.ok(!followsOracle(['a:apache:tomcat'], ['the oracle of delphi']));
}

const tests = {
  testAnOlderJavaIsConcerned, testANewerJavaIsNot, testWhatCannotBeReadStaysToConfirm, testTheFormerTextsAreRead, testGraalVmReadsItsOwn, testTheRangesOfTheNvdAreRead, testAnotherAssignerSaysOnlyWhatItNames, testTheOtherProductsAreToConfirm,
  testThePerformancePackIsApart, testJavaNumbers, testFollowsOracle,
};
const failures: string[] = [];
for (const [name, test] of Object.entries(tests)) {
  try { test(); } catch (err) { failures.push(`${name}: ${(err as Error).message}`); }
}
if (failures.length) {
  console.error(`oracle versions: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('oracle versions: ok');
