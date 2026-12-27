import * as assert from 'node:assert/strict';
import { readPackageIndex } from '../package-index';
import type { PackageAdvisories } from '../advisory-collector';
import { debKernelKey, hasDebForm, hasSuseForm, hasSuseMark, isModular, lacksAdvisories, linuxReleaseOf, minorStreamOf, rpmMajorOf } from '../linux-releases';
import { apk, debian, record, release, rpm, suse, suseRecord, ubuntu, ubuntuRecord } from './linux-advisories.fixtures';

// What is kept of the published records: the releases asked for, their fixes, what Ubuntu Pro and Red
// Hat's extended streams reserve, the kernels in use, and nothing of a withdrawn record.

async function main() {
  // ---- Ubuntu
  const U = 'Ubuntu:24.04:LTS'; const PRO = 'Ubuntu:Pro:24.04:LTS';
  const noble = await ubuntu(['Ubuntu 24.04'], ['6.8.0-generic'], [
    ubuntuRecord('CVE-2026-0001', [
      { name: 'openssl', ecosystem: 'Ubuntu:22.04:LTS', fixed: '3.0.2-0ubuntu1.9', versions: ['3.0.2-0ubuntu1'] },
      { name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5', versions: ['3.0.13-0ubuntu3'], binaries: ['openssl', 'libssl3t64'] },
    ]),
    ubuntuRecord('CVE-2026-0002', [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5', versions: ['3.0.13-0ubuntu3', '3.0.13-0ubuntu3.4'] }]),
    ubuntuRecord('CVE-2026-0003', [{ name: 'openssl', ecosystem: U, versions: ['3.0.13-0ubuntu3'] }]),
    ubuntuRecord('CVE-2026-0004', [{ name: 'tomcat9', ecosystem: PRO, fixed: '9.0.70-2ubuntu0.1+esm1', versions: ['9.0.70-2ubuntu0.1'] }]),
    ubuntuRecord('CVE-2026-0005', [{ name: 'openssl', ecosystem: U, fixed: '9' }], { withdrawn: '2026-01-01T00:00:00Z' }),
    ubuntuRecord('CVE-2026-0006', [
      { name: 'linux', ecosystem: U, fixed: '6.8.0-90.91', versions: ['6.8.0-31.31'], binaries: ['linux-image-6.8.0-90-generic', 'linux-image-6.8.0-90-lowlatency'] },
      { name: 'linux-aws', ecosystem: U, fixed: '6.8.0-1044.46', binaries: ['linux-image-6.8.0-1044-aws'] },
      { name: 'linux-riscv', ecosystem: U, fixed: '6.8.0-90.91.1', binaries: ['linux-image-6.8.0-90-generic'] },
    ]),
  ]);
  const of = (source: string) => noble.find((row) => row.source === source);
  assert.deepEqual(noble.map((row) => row.source).sort(), ['linux', 'openssl', 'tomcat9'], 'the kernels no server runs are left out, those of boards too');
  assert.deepEqual(of('openssl')!.fixes, [
    { fixed: ['3.0.13-0ubuntu3.5'], reserved: [], cves: ['CVE-2026-0001', 'CVE-2026-0002'] }, { fixed: [], reserved: [], cves: ['CVE-2026-0003'] },
  ], 'one fix holds all its flaws; one without a fix says so');
  assert.deepEqual(of('openssl')!.versions, ['3.0.13-0ubuntu3', '3.0.13-0ubuntu3.4', '3.0.13-0ubuntu3.5'], 'the other release is not read');
  assert.deepEqual(of('tomcat9')!.fixes, [{ fixed: [], reserved: ['9.0.70-2ubuntu0.1+esm1'], cves: ['CVE-2026-0004'] }]);
  assert.deepEqual([of('linux')!.kernel, of('linux')!.binaries], [true, ['6.8.0-generic']]);

  // ---- Debian: its tracker for the releases it follows, its advisories for the one it left
  const records = [
    record('DEBIAN-CVE-2026-0010', ['CVE-2026-0010'], [{ name: 'curl', ecosystem: 'Debian:12', fixed: '7.88.1-10+deb12u9' }, { name: 'curl', ecosystem: 'Debian:11' }]),
    record('DEBIAN-CVE-2026-0011', ['CVE-2026-0011'], [{ name: 'curl', ecosystem: 'Debian:12', urgency: 'unimportant' }]),
    record('DSA-5000-1', ['CVE-2026-0010'], [{ name: 'curl', ecosystem: 'Debian:12', fixed: '7.88.1-10+deb12u8' }, { name: 'curl', ecosystem: 'Debian:11', fixed: '7.74.0-1.3+deb11u14' }]),
  ];
  const curl = await debian(['Debian 11', 'Debian 12'], records);
  assert.deepEqual(curl.map((row) => [row.release, row.fixes]), [
    ['Debian 11', [{ fixed: ['7.74.0-1.3+deb11u14'], reserved: [], cves: ['CVE-2026-0010'] }]],
    ['Debian 12', [{ fixed: ['7.88.1-10+deb12u9'], reserved: [], cves: ['CVE-2026-0010'] }]],
  ]);

  // ---- Red Hat and AlmaLinux
  const el9 = await rpm(['Red Hat Enterprise Linux 9'], [
    record('RHSA-2026:1', ['CVE-2026-0020', 'CVE-2026-0021'], [
      { name: 'openssl', ecosystem: 'Red Hat:enterprise_linux:9::baseos', fixed: '1:3.0.7-28.el9_4' }, { name: 'openssl-libs', ecosystem: 'Red Hat:enterprise_linux:9::baseos', fixed: '1:3.0.7-28.el9_4' },
      { name: 'openssl-debuginfo', ecosystem: 'Red Hat:enterprise_linux:9::baseos', fixed: '1:3.0.7-28.el9_4' }, { name: 'openssl', ecosystem: 'Red Hat:enterprise_linux:8::baseos', fixed: '1:1.1.1k-14.el8_10' },
    ]),
    record('RHSA-2026:2', ['CVE-2026-0021'], [{ name: 'openssl', ecosystem: 'Red Hat:rhel_eus:9.2::baseos', fixed: '1:3.0.7-18.el9_2' }, { name: 'openssl-libs', ecosystem: 'Red Hat:rhel_eus:9.2::baseos', fixed: '1:3.0.7-18.el9_2' }]),
    record('RHEA-2026:3', [], [{ name: 'bash', ecosystem: 'Red Hat:enterprise_linux:9::baseos', fixed: '0:5.1.8-9.el9' }]),
  ]);
  assert.deepEqual(el9, [{
    release: 'Red Hat Enterprise Linux 9', source: 'openssl', kernel: false, binaries: ['openssl', 'openssl-libs'], versions: [],
    fixes: [{ fixed: ['1:3.0.7-28.el9_4'], reserved: [], cves: ['CVE-2026-0020'] }, { fixed: ['1:3.0.7-28.el9_4'], reserved: ['1:3.0.7-18.el9_2'], cves: ['CVE-2026-0021'] }],
  }], 'the packages of the same fixes together, and what an extended stream alone has, apart');
  assert.deepEqual((await rpm(['AlmaLinux 9'], [record('ALSA-2026:1', ['CVE-2026-0020'], [{ name: 'openssl', ecosystem: 'AlmaLinux:9', fixed: '1:3.0.7-28.el9_4' }])]))[0].fixes[0].fixed, ['1:3.0.7-28.el9_4']);

  // ---- SUSE
  const [SP6, SAP6, SP7] = ['SUSE Linux Enterprise Server 15 SP6', 'SUSE Linux Enterprise Server for SAP Applications 15 SP6', 'SUSE Linux Enterprise Server 15 SP7'];
  const M = 'SUSE:Linux Enterprise Module for';
  const ssl = (version: string) => [{ 'openssl-3': version, 'libopenssl3': version, 'libopenssl3-debuginfo': version }];
  const versionsOf = (rows: PackageAdvisories[]) => rows.map(({ release: label, source, fixes }) => [label, source, fixes.flatMap(({ fixed }) => fixed), fixes.flatMap(({ reserved }) => reserved)]);
  assert.deepEqual(await suse([SP7], [
    suseRecord('SUSE-SU-2026:1-1', ['CVE-2026-0060'], [`${M} Basesystem 15 SP7`, `${M} Basesystem 15 SP6`], ssl('3.5.0-150700.5.56.1')),
    suseRecord('SUSE-SU-2026:2-1', ['CVE-2026-0061'], [`${M} Web and Scripting 15 SP7`, 'SUSE:Real Time Module 15 SP7'], [{ nginx: '1.21.5-150600.10.12.1' }]),
    suseRecord('SUSE-SU-2026:3-1', ['CVE-2026-0062'], ['SUSE:Package Hub 15 SP7', 'SUSE:Linux Enterprise Server 16.0'], [{ chromium: '143.0-1.2', nginx: '1.29.0-1.2' }]),
    suseRecord('SUSE-SU-2026:4-1', [], [`${M} Basesystem 15 SP7`], [{ skopeo: '1.14.4-150300.11.31.1' }]),
    suseRecord('SUSE-SU-2026:5-1', ['CVE-2026-0063'], [`${M} Basesystem 15 SP7`], [{ curl: '8.14.1-150700.7.20.1' }], { withdrawn: '2026-01-01T00:00:00Z' }),
    suseRecord('SUSE-SU-2026:6-1', ['CVE-2026-0064'], [`${M} Basesystem 15 SP7`], [{ odd: '1.0-bp157.2.3.1' }]),
  ]).then((rows) => rows.map(({ source, binaries, fixes }) => [source, binaries, fixes.map(({ fixed, cves }) => [fixed, cves])])), [
    ['openssl-3', ['openssl-3', 'libopenssl3'], [[['3.5.0-150700.5.56.1'], ['CVE-2026-0060']]]],
    ['nginx', ['nginx'], [[['1.21.5-150600.10.12.1'], ['CVE-2026-0061']]]],
    ['products not read', ['chromium'], []],
  ], 'the modules of a service pack as one; the community\'s packages by their name alone; neither an update without a flaw, nor one withdrawn');
  assert.deepEqual(versionsOf(await suse([SP6, SAP6], [
    suseRecord('SUSE-SU-2025:1-1', ['CVE-2026-0065'], [`${M} Basesystem 15 SP6`], [{ sudo: '1.9.15p5-150600.3.9.1' }]),
    suseRecord('SUSE-SU-2026:7-1', ['CVE-2026-0066'], ['SUSE:Linux Enterprise Server 15 SP6-LTSS', 'SUSE:Linux Enterprise Server for SAP Applications 15 SP6'], [{ sudo: '1.9.15p5-150600.3.15.1' }]),
  ])), [
    [SP6, 'sudo', ['1.9.15p5-150600.3.9.1'], ['1.9.15p5-150600.3.15.1']],
    [SAP6, 'sudo', ['1.9.15p5-150600.3.9.1', '1.9.15p5-150600.3.15.1'], ['1.9.15p5-150600.3.15.1']],
  ], 'after the general support, for the subscribers of LTSS and for SLES for SAP');
  assert.deepEqual(versionsOf(await suse([SP6, SAP6, SP7], ['6', '7'].map((pack) => (
    suseRecord(`SUSE-SU-2026:8-${pack}`, ['CVE-2026-0067'], [`SUSE:Linux Enterprise Installer Updates 15 SP${pack}`], [{ libzypp: `17.38.13-150${pack}00.3.92.1` }]))))).filter(([, source]) => source === 'libzypp'), [
    [SP6, 'libzypp', [], ['17.38.13-150600.3.92.1']], [SAP6, 'libzypp', ['17.38.13-150600.3.92.1'], []], [SP7, 'libzypp', ['17.38.13-150700.3.92.1'], []],
  ], 'what the installer receives after the general support is what LTSS gives');

  // The tools of SUSE Manager and of Multi-Linux Manager follow no service pack: they are read for each of 15, and one of them that a module has too is told by its build.
  const tools = await suse([SP6, SP7], [
    suseRecord('SUSE-SU-2025:1-1', ['CVE-2026-0070'], ['SUSE:Manager Client Tools 15'], [{ 'venv-salt-minion': '3006.0-150000.3.87.1' }]),
    suseRecord('SUSE-SU-2025:2-1', ['CVE-2026-0070'], ['SUSE:Multi Linux Manager Tools SLE-15'], [{ 'venv-salt-minion': '3006.0-150002.5.22.1', 'node_exporter': '1.9.1-150002.3.3.1' }]),
    suseRecord('SUSE-SU-2025:3-1', ['CVE-2026-0070', 'CVE-2026-0071'], [`${M} Basesystem 15 SP7`], [{ 'node_exporter': '1.5.0-150100.3.38.1' }]),
  ]);
  const [salt, exporter, base] = [
    { fixed: [], reserved: [], earlier: ['3006.0-150000.3.87.1', '3006.0-150002.5.22.1'], apart: true, cves: ['CVE-2026-0070'] },
    { fixed: [], reserved: [], earlier: ['1.5.0-150100.3.38.1', '1.9.1-150002.3.3.1'], apart: true, cves: ['CVE-2026-0070'] },
    { fixed: ['1.5.0-150100.3.38.1'], reserved: [], cves: ['CVE-2026-0071'] },
  ];
  assert.deepEqual(tools.map(({ release: label, source, fixes }) => [label, source, fixes]), [
    [SP6, 'venv-salt-minion', [salt]], [SP6, 'node_exporter', [{ ...exporter, earlier: ['1.9.1-150002.3.3.1'] }]],
    [SP7, 'node_exporter', [base, exporter]], [SP7, 'venv-salt-minion', [salt]],
  ]);

  // What a product that is not read names is kept with its last fix, so that nothing is said of it: SLE 12, Package Hub, a product yet to come. Nothing of 16 or of Red Hat can be on a server of 15.
  const named = (await suse([SP6, SP7], [
    suseRecord('SUSE-SU-2025:4-1', ['CVE-2026-0072'], ['SUSE:Linux Enterprise Server 12 SP5-LTSS', 'SUSE:Enterprise Storage 7.1'], [{ libMagickCore: '6.8.8.1-71.10.1', curl: '8.0.1-11.1' }]),
    suseRecord('SUSE-SU-2025:5-1', ['CVE-2026-0073'], ['SUSE:Tools of Tomorrow SLE-15', 'openSUSE:Leap 15.6'], [{ libMagickCore: '6.8.8.1-71.200.1', tomorrow: '1.0-150003.2.1' }]),
    suseRecord('SUSE-SU-2025:6-1', ['CVE-2026-0074'], ['SUSE:Linux Micro 6.1', 'SUSE:SLFO:1.2', 'SUSE:Multi Linux Manager Tools EL-9', 'SUSE:Linux Enterprise Server for NVIDIA 16.1'], [{ later: '2.0-160000.1.1' }]),
    suseRecord('SUSE-SU-2025:7-1', ['CVE-2026-0075'], [`${M} Basesystem 15 SP7`], [{ curl: '8.14.1-150700.7.20.1' }]),
  ])).filter(({ source }) => source === 'products not read');
  assert.deepEqual(named.map(({ release: label, binaries, versions }) => [label, binaries, versions]), [
    [SP6, ['libMagickCore', 'curl', 'tomorrow'], ['6.8.8.1-71.200.1', '8.0.1-11.1', '1.0-150003.2.1']], [SP7, ['libMagickCore', 'tomorrow'], ['6.8.8.1-71.200.1', '1.0-150003.2.1']],
  ]);

  // An upgraded server keeps packages of the service packs before: what they fixed, and this one never names, is kept apart.
  const earlier = await suse([SP7], [
    suseRecord('SUSE-SU-2023:1-1', ['CVE-2026-0068', 'CVE-2026-0060'], [`${M} Basesystem 15 SP4`, 'SUSE:Linux Enterprise Server 15 SP3-LTSS'], [{ libopenssl1_1: '1.1.1l-150400.7.22.1', 'openssl-3': '3.0.8-150400.4.20.1', 'kernel-livepatch-5_14_21-150400_24_33-default': '5-150400.2.2' }]),
    suseRecord('SUSE-SU-2023:2-1', ['CVE-2026-0068'], ['SUSE:Linux Enterprise Server 15 SP2-LTSS'], [{ libopenssl1_1: '1.1.1d-150200.11.57.1' }]),
    suseRecord('SUSE-SU-2026:1-1', ['CVE-2026-0060'], [`${M} Basesystem 15 SP7`], ssl('3.5.0-150700.5.56.1')),
    suseRecord('SUSE-SU-2026:9-1', ['CVE-2026-0069'], ['SUSE:Linux Enterprise Server 16.0'], [{ bash: '5.2.37-160000.3.1' }]),
  ]);
  assert.deepEqual(earlier.map(({ source, fixes }) => [source, fixes]), [
    ['openssl-3', [{ fixed: ['3.5.0-150700.5.56.1'], reserved: [], cves: ['CVE-2026-0060'] }, { fixed: [], reserved: [], earlier: ['3.0.8-150400.4.20.1'], cves: ['CVE-2026-0068'] }]],
    ['libopenssl3', [{ fixed: ['3.5.0-150700.5.56.1'], reserved: [], cves: ['CVE-2026-0060'] }]],
    ['libopenssl1_1', [{ fixed: [], reserved: [], earlier: ['1.1.1d-150200.11.57.1', '1.1.1l-150400.7.22.1'], cves: ['CVE-2026-0068'] }, { fixed: [], reserved: [], earlier: ['1.1.1l-150400.7.22.1'], cves: ['CVE-2026-0060'] }]],
  ]);

  // ---- Alpine
  assert.deepEqual(await apk(['Alpine Linux 3.20'], [
    record('ALPINE-CVE-2026-0030', ['CVE-2026-0030'], [{ name: 'openssl', ecosystem: 'Alpine:v3.20', from: '3.3.0', fixed: '3.3.6-r0' }, { name: 'openssl', ecosystem: 'Alpine:v3.21', from: '3.3.0', fixed: '3.3.6-r0' }]),
    record('ALPINE-CVE-2026-0031', ['CVE-2026-0031'], [{ name: 'openssl', ecosystem: 'Alpine:v3.20', fixed: '3.3.6-r0' }]),
    record('ALPINE-CVE-2026-0032', ['CVE-2026-0032'], [{ name: 'openssl', ecosystem: 'Alpine:v3.20', fixed: '3.3.6-r0' }], { withdrawn: '2026-01-01T00:00:00Z' }),
  ]), [{
    release: 'Alpine Linux 3.20', source: 'openssl', kernel: false, binaries: [], versions: [],
    fixes: [{ fixed: ['3.3.6-r0'], reserved: [], from: '3.3.0', cves: ['CVE-2026-0030'] }, { fixed: ['3.3.6-r0'], reserved: [], cves: ['CVE-2026-0031'] }],
  }]);

  // ---- a list of packages
  const list = 'Package: libldb2\nSource: samba (2:4.19.5+dfsg-4ubuntu9.4)\nVersion: 2:2.8.0+samba4.19.5+dfsg-4ubuntu9.4\n\nPackage: samba\nVersion: 2:4.19.5+dfsg-4ubuntu9.4+b1\n';
  assert.deepEqual(await readPackageIndex((async function* () { yield Buffer.from(list); })()), [{
    source: 'samba', versions: ['2:4.19.5+dfsg-4ubuntu9.4'], packages: ['libldb2', 'samba'], other: [['libldb2', '2:2.8.0+samba4.19.5+dfsg-4ubuntu9.4', '2:4.19.5+dfsg-4ubuntu9.4']],
  }]);
  assert.deepEqual(await readPackageIndex((async function* () { yield Buffer.from('C:Q1=\nP:libssl3\nV:3.3.6-r0\np:so:libssl.so.3=3\no:openssl\n\nP:musl\nV:1.2.5-r1\n'); })(), 'apk'), [
    { source: 'openssl', versions: ['3.3.6-r0'], packages: ['libssl3'], other: [] }, { source: 'musl', versions: ['1.2.5-r1'], packages: ['musl'], other: [] },
  ]);
  await assert.rejects(readPackageIndex((async function* () { yield Buffer.from('<html>'); })()), /empty/);

  // ---- the releases read, and the marks of their versions
  assert.deepEqual(['Ubuntu 24.04', 'Debian 12', 'Red Hat Enterprise Linux 9', 'AlmaLinux 10', 'Alpine Linux 3.20'].map((label) => linuxReleaseOf(label)?.source), ['ubuntu', 'debian', 'redhat', 'almalinux', 'alpine']);
  assert.deepEqual([['15 SP7', 'SUSE Linux Enterprise Server 15 SP7'], ['15 SP6', 'SLES'], ['15 SP6', 'SUSE Linux Enterprise Server for SAP Applications 15 SP6'], ['15 SP6', 'SLES_SAP'], ['15 SP7', 'SUSE Linux Enterprise Server for NVIDIA 15 SP7']]
    .map(([number, system]) => linuxReleaseOf(`SUSE Linux Enterprise Server ${number}`, system)?.label ?? null), [SP7, SP6, SAP6, SAP6, null], 'the edition is in the name the inventory gives the system');
  for (const [version, form, mark] of [['3.5.0-150700.5.56.1', true, true], ['4.4-150400.27.13.3', true, true], ['5.2.37-160000.3.1', true, true], ['3006.0-150002.5.22.1', true, true], ['2.26-3.14', true, false], ['143.0-bp157.2.3.1', false, false], ['8.17.4-1', false, false], ['16.4-1PGDG.sles15', false, false]] as const) {
    assert.deepEqual([hasSuseForm(version), hasSuseMark(version)], [form, mark], version);
  }
  for (const label of ['Ubuntu 23.10', 'Debian 10', 'Rocky Linux 9', 'CentOS 7', 'SUSE Linux Enterprise Server 12', 'SUSE Linux Enterprise Server 15 SP5', 'SUSE Linux Enterprise Server 16', 'SUSE Linux Enterprise Server 16 SP1', 'openSUSE Leap 15.6', '']) assert.equal(linuxReleaseOf(label), null, `${label} is not read`);
  assert.deepEqual(['16', '16 SP1', '15 SP7', '15 SP5'].map((number) => lacksAdvisories(`SUSE Linux Enterprise Server ${number}`)), [true, true, false, false], 'OSV lacks updates of SUSE 16');
  for (const [version, own] of [['3.0.13-0ubuntu3.4', true], ['1.2-3build1', true], ['9.0.70-2ubuntu0.1+esm1', true], ['16.4-1.pgdg24.04+1', false], ['1.26.2-1~noble', false], ['8.3.6-1+ubuntu24.04.1+deb.sury.org+1', false]] as const) {
    assert.equal(hasDebForm(version, release('Ubuntu 24.04')), own, version);
  }
  for (const [version, own] of [['7.88.1-10+deb12u9', true], ['5.2.15-2+b7', true], ['16.4-1.pgdg120+1', false], ['1.26.2-1~bookworm', false], ['6.10.6-1~bpo12+1', false]] as const) {
    assert.equal(hasDebForm(version, release('Debian 12')), own, version);
  }
  for (const [version, major] of [['3.0.7-28.el9_4', '9'], ['2.4.57-11.el9_4.1', '9'], ['1.16.1-2.el8_9.alma.1', '8'], ['1.20.1-1.module+el8.4.0+9822+20bf1249', '8'], ['1.24.0-1.el9.ngx', null], ['16.4-1PGDG.rhel9', null], ['8.2.0-1.el9.remi', null]] as const) {
    assert.equal(rpmMajorOf(version), major, version);
  }
  assert.deepEqual([isModular('1-1.module_el8.5.0+1+a'), isModular('1-1.el8')], [true, false]);
  assert.deepEqual([minorStreamOf('3.0.7-28.el9_4'), minorStreamOf('3.0.7-28.el9')], ['9_4', null]);
  // The kernels of a series Canonical replaced: those of the same flavour that came after it are kept, for that release alone.
  const series = [ubuntuRecord('CVE-2026-0050', [
    { name: 'linux', ecosystem: 'Ubuntu:24.04:LTS', binaries: ['linux-image-6.8.0-90-generic'] },
    ...['6.11', '6.14', '6.17', '7.0'].map((one) => ({ name: `linux-hwe-${one}`, ecosystem: 'Ubuntu:24.04:LTS', binaries: [`linux-image-${one}.0-37-generic`] })),
    { name: 'linux-aws-7.0', ecosystem: 'Ubuntu:24.04:LTS', binaries: ['linux-image-7.0.0-1034-aws'] }, { name: 'linux', ecosystem: 'Ubuntu:26.04:LTS', binaries: ['linux-image-7.0.0-34-generic'] },
  ])];
  const heldFor = async (...kernels: string[]) => (await ubuntu(['Ubuntu 24.04', 'Ubuntu 26.04'], kernels, series)).map((row) => `${row.release} ${row.source} ${row.binaries}`);
  assert.deepEqual(await heldFor('6.14.0-generic'), ['Ubuntu 24.04 linux-hwe-6.14 6.14.0-generic', 'Ubuntu 24.04 linux-hwe-6.17 6.17.0-generic', 'Ubuntu 24.04 linux-hwe-7.0 7.0.0-generic']);
  assert.deepEqual(await heldFor('6.8.0-generic'), ['Ubuntu 24.04 linux 6.8.0-generic'], 'the kernel a release came with is not replaced');

  assert.deepEqual([debKernelKey('6.8.0-90-generic'), debKernelKey('5.14.0-427.el9.x86_64')], ['6.8.0-generic', null]);
  console.log('advisory-collector.spec: OK');
}
void main().catch((error) => { console.error(error); process.exit(1); });
