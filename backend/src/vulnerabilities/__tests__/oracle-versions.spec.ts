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

const JAVA_SE: CveName = { vendor: 'Oracle Corporation', product: 'Oracle Java SE' };
const ORACLE_JDK = { products: ['a:oracle:jdk', 'a:oracle:jre', 'a:oracle:java_se'], names: [JAVA_SE] };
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
  for (const other of [named('8u100', { lessThanOrEqual: '8u600' }), named('JRockit R28.3.18')]) {
    assert.equal(judge(ORACLE_JDK, { blocks: [block('Oracle Java SE', [named('8u503'), other])] }, '8u511'), 'version_not_comparable cve_org', other.version!);
  }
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
  testAnOlderJavaIsConcerned, testANewerJavaIsNot, testWhatCannotBeReadStaysToConfirm, testAnotherAssignerSaysOnlyWhatItNames, testTheOtherProductsAreToConfirm,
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
