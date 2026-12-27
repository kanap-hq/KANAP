import * as assert from 'node:assert/strict';
import type { PackageAdvisories } from '../advisory-collector';
import { ReleaseJudge, type PackageVerdict } from '../package-judge';
import { debian, record, release, rpm, suse, suseRecord, ubuntu, ubuntuRecord } from './linux-advisories.fixtures';

// The judgement reads the advisories in the OSV format. What it says is held here to what each distribution
// writes elsewhere of the same flaws, on 26 December 2026: the OVAL files of Canonical, Red Hat and SUSE, and
// Debian's security tracker. The order of the versions is held to dpkg's and rpm's own tests (`package-version-order.spec.ts`).

type Said = 'open' | 'fixed' | 'no fix' | 'subscribers';
const saidOf = (verdict: PackageVerdict, cve: string): Said => (verdict.cves.includes(cve) ? 'open' : verdict.unfixed.includes(cve) ? 'no fix' : verdict.reserved.includes(cve) ? 'subscribers' : verdict.doubtful.includes(cve) ? assert.fail(`${cve} is to be confirmed`) : 'fixed');

async function check(label: string, advisories: PackageAdvisories[], indexed: Array<[string, string[]]>, cases: Array<[name: string, cve: string, said: Record<string, Said>]>) {
  const judge = new ReleaseJudge(release(label), advisories);
  judge.addIndex(indexed.map(([source, versions]) => ({ source, versions, packages: [source], other: [] })));
  for (const [name, cve, said] of cases) for (const [version, expected] of Object.entries(said)) {
    const found = judge.judge({ name, version, publisher: null });
    assert.equal(found.kind === 'judged' ? saidOf(found.verdict, cve) : found.kind, expected, `${label}: ${name} ${version}, ${cve}`);
  }
  return judge;
}

async function main() {
  // com.ubuntu.noble.cve.oval.xml: "openssl source package in noble, is affected and has been fixed (note: '3.0.13-0ubuntu3.16')",
  // "sudo source package in noble, is affected and has been fixed (note: '1.9.15p5-3ubuntu5.24.04.1')".
  const U = 'Ubuntu:24.04:LTS';
  const noble = await check('Ubuntu 24.04', await ubuntu(['Ubuntu 24.04'], ['6.14.0-generic', '6.17.0-generic', '7.0.0-generic'], [
    ubuntuRecord('CVE-2026-84782', [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.16', versions: ['3.0.13-0ubuntu3.12', '3.0.13-0ubuntu3.15'] }]),
    ubuntuRecord('CVE-2025-32462', [{ name: 'sudo', ecosystem: U, fixed: '1.9.15p5-3ubuntu5.24.04.1', versions: ['1.9.15p5-3ubuntu4', '1.9.15p5-3ubuntu5'] }]),
    ubuntuRecord('CVE-2026-72137', [
      { name: 'linux-hwe-6.14', ecosystem: U, binaries: ['linux-image-6.14.0-37-generic'] }, { name: 'linux-hwe-6.17', ecosystem: U, binaries: ['linux-image-6.17.0-42-generic'] },
      { name: 'linux-hwe-7.0', ecosystem: U, fixed: '7.0.0-34.34~24.04.1', binaries: ['linux-image-7.0.0-34-generic'] },
    ]),
  ]), [['openssl', ['3.0.13-0ubuntu3.18']], ['sudo', []]], [
    ['openssl', 'CVE-2026-84782', { '3.0.13-0ubuntu3.15': 'open', '3.0.13-0ubuntu3.16': 'fixed', '3.0.13-0ubuntu3.18': 'fixed' }],
    ['sudo', 'CVE-2025-32462', { '1.9.15p5-3ubuntu5': 'open', '1.9.15p5-3ubuntu5.24.04.1': 'fixed' }],
  ]);
  // The same file: "Is kernel 'linux-hwe-6.14' running?" (affected, without a fix), "'linux-hwe-7.0' kernel in noble was
  // vulnerable but has been fixed (note: '7.0.0-34.34~24.04.1')".
  for (const [image, version, expected] of [
    ['6.14.0-37-generic', '6.14.0-37.37~24.04.1', 'open'], ['6.17.0-42-generic', '6.17.0-42.42~24.04.1', 'open'], ['7.0.0-28-generic', '7.0.0-28.28~24.04.1', 'open'], ['7.0.0-34-generic', '7.0.0-34.34~24.04.1', 'fixed'],
  ] as const) {
    const { verdict } = noble.judgeKernel(image, [{ name: `linux-image-${image}`, version, publisher: null }])!;
    assert.deepEqual([saidOf(verdict, 'CVE-2026-72137'), verdict.target], [expected, expected === 'open' ? '7.0.0-34.34~24.04.1' : null], image);
  }

  // security-tracker.debian.org/tracker/data/json, bookworm: openssl CVE-2026-84782 resolved, fixed_version 3.0.22-1~deb12u2;
  // sudo CVE-2025-32462 resolved, fixed_version 1.9.13p3-1+deb12u2; curl CVE-2026-94266 open (7.88.1-10+deb12u15).
  await check('Debian 12', await debian(['Debian 12'], [
    record('DEBIAN-CVE-2026-84782', ['CVE-2026-84782'], [{ name: 'openssl', ecosystem: 'Debian:12', fixed: '3.0.22-1~deb12u2', versions: ['3.0.20-1~deb12u2', '3.0.22-1~deb12u1', '3.0.9-1'] }]),
    record('DEBIAN-CVE-2025-32462', ['CVE-2025-32462'], [{ name: 'sudo', ecosystem: 'Debian:12', fixed: '1.9.13p3-1+deb12u2', versions: ['1.9.13p3-1', '1.9.13p3-1+deb12u1'] }]),
    record('DEBIAN-CVE-2026-94266', ['CVE-2026-94266'], [{ name: 'curl', ecosystem: 'Debian:12', versions: ['7.88.1-10+deb12u15'] }]),
  ]), [['openssl', ['3.0.22-1~deb12u2']], ['sudo', ['1.9.13p3-1+deb12u4']], ['curl', ['7.88.1-10+deb12u15']]], [
    ['openssl', 'CVE-2026-84782', { '3.0.20-1~deb12u2': 'open', '3.0.22-1~deb12u1': 'open', '3.0.22-1~deb12u2': 'fixed' }],
    ['sudo', 'CVE-2025-32462', { '1.9.13p3-1+deb12u1': 'open', '1.9.13p3-1+deb12u2': 'fixed', '1.9.13p3-1+deb12u4': 'fixed' }],
    ['curl', 'CVE-2026-94266', { '7.88.1-10+deb12u15': 'no fix' }],
  ]);

  // rhel-9.oval.xml: "openssl is earlier than 1:3.5.8-2.el9_8" (RHSA-2026:77396), "sudo is earlier than 0:1.9.17p2-3.el9_8.3" (RHSA-2026:75571).
  await check('Red Hat Enterprise Linux 9', await rpm(['Red Hat Enterprise Linux 9'], [
    record('RHSA-2026:77396', ['CVE-2026-84782'], [{ name: 'openssl', ecosystem: 'Red Hat:enterprise_linux:9::baseos', fixed: '1:3.5.8-2.el9_8' }]),
    record('RHSA-2026:75571', ['CVE-2026-96512'], [{ name: 'sudo', ecosystem: 'Red Hat:enterprise_linux:9::baseos', fixed: '0:1.9.17p2-3.el9_8.3' }]),
  ]), [], [
    ['openssl', 'CVE-2026-84782', { '3.5.1-4.el9_7': 'open', '3.5.8-2.el9_8': 'fixed', '1:3.5.8-2.el9_8': 'fixed' }],
    ['sudo', 'CVE-2026-96512', { '1.9.17p2-3.el9_8.1': 'open', '1.9.17p2-3.el9_8.3': 'fixed' }],
  ]);

  // rhel-8.oval.xml, RHSA-2024:10219: one build of the module, published once per stream of Perl under three marks.
  await check('Red Hat Enterprise Linux 8', await rpm(['Red Hat Enterprise Linux 8'], [
    record('RHSA-2024:10219', ['CVE-2024-45321'], [{ name: 'perl-App-cpanminus', ecosystem: 'Red Hat:enterprise_linux:8::appstream', fixed: '0:1.7044-6.module+el8.10.0+22411+e14e3526' }]),
  ]), [], [
    ['perl-App-cpanminus', 'CVE-2024-45321', { '1.7044-6.module+el8.10.0+22411+85254afd': 'fixed', '1.7044-6.module+el8.10.0+22411+409a293e': 'fixed', '1.7044-6.module+el8.10.0+22411+e14e3526': 'fixed' }],
  ]);

  // suse.linux.enterprise.15-sp7.xml: "sudo less than 1.9.15p5-150600.3.9.1" (CVE-2025-32462), "kernel-default less than 6.4.0-150700.53.97.1"
  // (CVE-2026-99771), and for CVE-2022-4450, which SP7 never had, the version it shipped with, 1.1.1w-150700.9.37. 15-sp4.xml:
  // "libopenssl1_1 less than 1.1.1l-150400.7.22.1". 15-sp6.xml: "openssl-3 less than 3.1.4-150600.5.70.1" for 15 SP6-LTSS and SLES for SAP (CVE-2026-34182).
  const M = 'SUSE:Linux Enterprise Module for Basesystem 15'; const SLES = 'SUSE Linux Enterprise Server 15';
  const fixes = await suse([`${SLES} SP7`, `${SLES} SP6`], [
    suseRecord('SUSE-SU-2025:02177-1', ['CVE-2025-32462'], [`${M} SP6`, `${M} SP7`], [{ sudo: '1.9.15p5-150600.3.9.1' }]),
    suseRecord('SUSE-SU-2025:02179-1', ['CVE-2025-32462'], ['SUSE:Linux Enterprise Server 15 SP5-LTSS'], [{ sudo: '1.9.12p1-150500.7.13.1' }]),
    suseRecord('SUSE-SU-2023:0311-1', ['CVE-2022-4450'], [`${M} SP4`], [{ libopenssl1_1: '1.1.1l-150400.7.22.1' }]),
    suseRecord('SUSE-SU-2026:5762-1', ['CVE-2026-99771'], [`${M} SP7`], [{ 'kernel-default': '6.4.0-150700.53.97.1' }]),
    suseRecord('SUSE-RU-2026:5150-1', ['CVE-2026-34182'], ['SUSE:Linux Enterprise Server 15 SP6-LTSS', 'SUSE:Linux Enterprise Server for SAP Applications 15 SP6'], [{ 'openssl-3': '3.1.4-150600.5.70.1' }]),
  ]);
  const sp7 = await check(`${SLES} SP7`, fixes.filter((entry) => entry.release.endsWith('SP7')), [], [
    ['sudo', 'CVE-2025-32462', { '1.9.15p5-150600.3.6.1': 'open', '1.9.15p5-150600.3.9.1': 'fixed', '1.9.12p1-150500.7.10.1': 'open' }],
    ['libopenssl1_1', 'CVE-2022-4450', { '1.1.1l-150400.7.19.1': 'open', '1.1.1l-150400.7.22.1': 'fixed', '1.1.1w-150700.9.37': 'fixed' }],
  ]);
  for (const [build, expected] of [['94', 'open'], ['97', 'fixed']] as const) {
    assert.equal(saidOf(sp7.judgeKernel(`6.4.0-150700.53.${build}-default`, [{ name: 'kernel-default', version: `6.4.0-150700.53.${build}.1`, publisher: null }])!.verdict, 'CVE-2026-99771'), expected, build);
  }
  await check(`${SLES} SP6`, fixes.filter((entry) => entry.release.endsWith('SP6')), [], [['openssl-3', 'CVE-2026-34182', { '3.1.4-150600.5.48.1': 'subscribers', '3.1.4-150600.5.70.1': 'fixed' }]]);
  console.log('distribution-references.spec: OK');
}
void main().catch((error) => { console.error(error); process.exit(1); });
