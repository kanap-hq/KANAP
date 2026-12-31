import * as assert from 'node:assert/strict';
import { ReleaseJudge, type InstalledPackage, type JudgedPackage } from '../package-judge';
import type { IndexedSource } from '../package-index';
import { apk, debian, record, release, rpm, suse, suseRecord, ubuntu, ubuntuRecord } from './linux-advisories.fixtures';

// What is said of one package of a server. A fix the distribution carried back to its own version counts;
// what cannot be proven is to be confirmed or not recognised, and never fixed.

const pkg = (name: string, version: string, publisher: string | null = null): InstalledPackage => ({ name, version, publisher });
const said = (found: JudgedPackage) => (found.kind === 'judged' ? found.verdict : assert.fail(`judged, and not ${found.kind}`));
const source = (name: string, versions: string[], packages = [name], other: IndexedSource['other'] = []): IndexedSource => ({ source: name, versions, packages, other });

async function main() {
  // ---- Ubuntu
  const U = 'Ubuntu:24.04:LTS'; const PRO = 'Ubuntu:Pro:24.04:LTS';
  const noble = new ReleaseJudge(release('Ubuntu 24.04'), await ubuntu(['Ubuntu 24.04'], ['6.8.0-generic', '6.11.0-generic'], [
    ubuntuRecord('CVE-2026-0001', [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.5' }]),
    ubuntuRecord('CVE-2026-0002', [{ name: 'openssl', ecosystem: U, fixed: '3.0.13-0ubuntu3.18' }]),
    ubuntuRecord('CVE-2026-0003', [{ name: 'openssl', ecosystem: U }]),
    ubuntuRecord('CVE-2026-0004', [{ name: 'tomcat9', ecosystem: PRO, fixed: '9.0.70-2ubuntu0.1+esm1' }]),
    // The main repository moved to another version, while Pro patches the first one.
    ubuntuRecord('CVE-2026-0005', [{ name: 'tomcat10', ecosystem: U, fixed: '10.1.25-1ubuntu1' }, { name: 'tomcat10', ecosystem: PRO, fixed: '10.1.16-1ubuntu0.1~esm1' }]),
    ubuntuRecord('CVE-2026-0006', [
      { name: 'linux', ecosystem: U, fixed: '6.8.0-90.91', binaries: ['linux-image-6.8.0-90-generic'] },
      { name: 'linux-hwe-6.11', ecosystem: U, fixed: '6.11.0-29.29~24.04.1', binaries: ['linux-image-6.11.0-29-generic'] },
    ]),
    ubuntuRecord('CVE-2026-0007', [{ name: 'samba', ecosystem: U, fixed: '2:4.19.5+dfsg-4ubuntu9.4' }]),
    ubuntuRecord('CVE-2026-0008', [{ name: 'util-linux', ecosystem: U, fixed: '2.39.3-9ubuntu6.1' }]),
  ]));
  noble.addIndex([
    source('openssl', ['3.0.13-0ubuntu3', '3.0.13-0ubuntu3.18'], ['openssl', 'libssl3t64']), source('tomcat9', ['9.0.70-2ubuntu0.1']), source('tomcat10', ['10.1.16-1', '10.1.16-1ubuntu0.1']),
    source('samba', ['2:4.19.5+dfsg-4ubuntu9'], ['samba', 'libldb2'], [['libldb2', '2:2.8.0+samba4.19.5+dfsg-4ubuntu9', '2:4.19.5+dfsg-4ubuntu9']]), source('curl', ['8.5.0-2ubuntu10']),
    source('util-linux', ['2.39.3-9ubuntu6', '2.39.3-9ubuntu6.6'], ['util-linux', 'bsdutils'], [['bsdutils', '1:2.39.3-9ubuntu6.6', '2.39.3-9ubuntu6.6']]),
    source('linux', ['6.8.0-31.31'], ['linux-tools-common']), source('gcc-14', ['14-20240412-0ubuntu1'], ['libgcc-s1']), source('gcc-15', ['15-20250404-0ubuntu1'], ['libgcc-s1']),
  ]);
  assert.deepEqual(noble.judge(pkg('libssl3t64', '3.0.13-0ubuntu3.5')), {
    kind: 'judged', source: 'openssl', version: '3.0.13-0ubuntu3.5',
    verdict: { target: '3.0.13-0ubuntu3.18', cves: ['CVE-2026-0002'], doubtful: [], reserved: [], reservedTarget: null, unfixed: ['CVE-2026-0003'], reasons: [] },
  }, 'the flaw of the version it already holds is gone, one without a fix is apart');
  assert.deepEqual(said(noble.judge(pkg('openssl', '3.0.13-0ubuntu3'))).cves, ['CVE-2026-0001', 'CVE-2026-0002']);
  assert.deepEqual(said(noble.judge(pkg('openssl', '3.0.13-0ubuntu3.18'))).cves, [], 'up to date');
  assert.deepEqual(said(noble.judge(pkg('curl', '8.5.0-2ubuntu10'))), { target: null, cves: [], doubtful: [], reserved: [], reservedTarget: null, unfixed: [], reasons: [] }, 'the distribution\'s, with no flaw known');
  // Another repository, or a package built elsewhere, even under a name the distribution has.
  for (const other of [pkg('openssl', '3.4.0-1~noble'), pkg('nginx-plus', '1.0-1ubuntu1'), pkg('openssl', '3.0.13-0ubuntu99'), pkg('openssl', '')]) {
    assert.deepEqual(noble.judge(other), { kind: 'unrecognised' }, `${other.name} ${other.version}`);
  }
  // Written like the distribution's and never listed: to be confirmed under a fix.
  assert.deepEqual([said(noble.judge(pkg('openssl', '3.0.13-0ubuntu3.4'))).doubtful, said(noble.judge(pkg('openssl', '3.0.13-0ubuntu3.4'))).reasons], [['CVE-2026-0001', 'CVE-2026-0002'], ['version_unknown']]);
  // A package with a version of its own answers for its source's.
  assert.deepEqual(said(noble.judge(pkg('libldb2', '2:2.8.0+samba4.19.5+dfsg-4ubuntu9'))).cves, ['CVE-2026-0007']);
  assert.deepEqual(said(noble.judge(pkg('libldb2', '2:2.8.0+samba4.19.5+dfsg-4ubuntu9.1'))).reasons, ['source_version']);
  // Its own version is always its source's with an epoch: a version the lists no longer give is read the same way.
  assert.deepEqual([said(noble.judge(pkg('bsdutils', '1:2.39.3-9ubuntu6'))).cves, said(noble.judge(pkg('bsdutils', '1:2.39.3-9ubuntu6.6'))).cves], [['CVE-2026-0008'], []]);
  // A package that changed of source: the one that has the version.
  assert.equal((noble.judge(pkg('libgcc-s1', '14-20240412-0ubuntu1')) as any).source, 'gcc-14');
  // Ubuntu Pro
  const pro = said(noble.judge(pkg('tomcat9', '9.0.70-2ubuntu0.1')));
  assert.deepEqual([pro.cves, pro.reserved, pro.reservedTarget, pro.target], [[], ['CVE-2026-0004'], '9.0.70-2ubuntu0.1+esm1', null]);
  assert.deepEqual(said(noble.judge(pkg('tomcat9', '9.0.70-2ubuntu0.1+esm1'))).reserved, [], 'a subscriber has the fix');
  assert.deepEqual(said(noble.judge(pkg('tomcat10', '10.1.16-1ubuntu0.1'))).cves, ['CVE-2026-0005'], 'above the number of Pro\'s fix, without holding it');
  assert.deepEqual(said(noble.judge(pkg('tomcat10', '10.1.16-1ubuntu0.1~esm1'))).cves, []);

  // The running kernel alone
  const [old, hwe] = [pkg('linux-image-6.8.0-31-generic', '6.8.0-31.31'), pkg('linux-image-6.11.0-29-generic', '6.11.0-29.29~24.04.1')];
  for (const part of [old, pkg('linux-headers-6.8.0-31', '6.8.0-31.31'), pkg('linux-tools-common', '6.8.0-31.31')]) assert.equal(noble.judge(part).kind, 'kernel_part', part.name);
  const running = noble.judgeKernel('6.8.0-31-generic', [hwe, old])!;
  assert.deepEqual([running.name, running.source, running.version, running.verdict.cves, running.verdict.target], ['linux-image-6.8.0-31-generic', 'linux', '6.8.0-31.31', ['CVE-2026-0006'], '6.8.0-90.91']);
  assert.deepEqual(noble.judgeKernel('6.11.0-29-generic', [hwe, old])!.verdict.cves, [], 'the old image installed beside it says nothing');
  assert.equal(noble.judgeKernel('6.8.0-55-generic', [hwe, old]), null, 'a kernel that runs and is not installed is not judged');
  assert.equal(noble.judgeKernel('6.8.0-31-generic', []), null);
  const guessed = noble.judgeKernel(null, [old])!;
  assert.deepEqual([guessed.verdict.cves, guessed.verdict.doubtful, guessed.verdict.reasons], [[], ['CVE-2026-0006'], ['kernel_unknown']], 'the newest installed, to be confirmed');
  assert.equal(noble.judgeKernel(null, [old, hwe])!.name, hwe.name);
  assert.equal(noble.judgeKernel('6.8.0-31-custom', [pkg('linux-image-6.8.0-31-custom', '6.8.0-31.31custom1')]), null, 'a kernel built elsewhere');

  // A series Canonical replaced: what stays open in it is closed by the next one of the same flavour.
  const rolling = new ReleaseJudge(release('Ubuntu 24.04'), await ubuntu(['Ubuntu 24.04'], ['6.8.0-generic', '6.14.0-generic', '7.0.0-generic'], [
    ubuntuRecord('CVE-2026-0061', [
      { name: 'linux', ecosystem: U, binaries: ['linux-image-6.8.0-90-generic'] }, { name: 'linux-hwe-6.14', ecosystem: U, binaries: ['linux-image-6.14.0-37-generic'] },
      { name: 'linux-hwe-6.17', ecosystem: U, fixed: '6.17.0-20.20~24.04.1', binaries: ['linux-image-6.17.0-20-generic'] },
      { name: 'linux-hwe-7.0', ecosystem: U, fixed: '7.0.0-34.34~24.04.1', binaries: ['linux-image-7.0.0-34-generic'] }, { name: 'linux-aws-7.0', ecosystem: U, fixed: '7.0.0-1999.1~24.04.1', binaries: ['linux-image-7.0.0-1999-aws'] },
    ]),
    ubuntuRecord('CVE-2026-0062', [{ name: 'linux-hwe-6.14', ecosystem: U, binaries: ['linux-image-6.14.0-37-generic'] }, { name: 'linux-hwe-7.0', ecosystem: U, binaries: ['linux-image-7.0.0-34-generic'] }]),
    ubuntuRecord('CVE-2026-0063', [{ name: 'linux-hwe-6.14', ecosystem: U, binaries: ['linux-image-6.14.0-37-generic'] }]),
    ubuntuRecord('CVE-2026-0064', [{ name: 'linux-hwe-6.14', ecosystem: U, fixed: '6.14.0-37.37~24.04.1', binaries: ['linux-image-6.14.0-37-generic'] }, { name: 'linux-hwe-7.0', ecosystem: U, binaries: ['linux-image-7.0.0-34-generic'] }]),
    ubuntuRecord('CVE-2026-0065', [{ name: 'linux-hwe-6.14', ecosystem: U, fixed: '6.14.0-37.37~24.04.1', binaries: ['linux-image-6.14.0-37-generic'] }]),
  ]));
  const [ga, abandoned, latest] = [pkg('linux-image-6.8.0-31-generic', '6.8.0-31.31'), pkg('linux-image-6.14.0-24-generic', '6.14.0-24.24~24.04.3'), pkg('linux-image-7.0.0-34-generic', '7.0.0-34.34~24.04.1')];
  const replaced = rolling.judgeKernel('6.14.0-24-generic', [ga, abandoned])!;
  assert.deepEqual([replaced.source, replaced.verdict.cves, replaced.verdict.target], ['linux-hwe-6.14', ['CVE-2026-0065', 'CVE-2026-0061'], '7.0.0-34.34~24.04.1'], 'the newest series of the same flavour');
  assert.deepEqual(replaced.verdict.unfixed, ['CVE-2026-0062', 'CVE-2026-0063', 'CVE-2026-0064'], 'what the next series does not correct, or does not name, is not said to be closed by it');
  assert.deepEqual([rolling.judgeKernel('6.8.0-31-generic', [ga])!.verdict.cves, rolling.judgeKernel('6.8.0-31-generic', [ga])!.verdict.unfixed], [[], ['CVE-2026-0061']], 'the kernel the release came with is corrected to its end: no other is proposed');
  assert.deepEqual([rolling.judgeKernel('7.0.0-34-generic', [abandoned, latest])!.verdict.cves, rolling.judgeKernel(null, [abandoned])!.verdict.doubtful], [[], ['CVE-2026-0065', 'CVE-2026-0061']]);

  // The corrected kernel is installed and does not run yet: there is nothing to install.
  assert.deepEqual([rolling.judgeKernel('6.14.0-24-generic', [abandoned, latest])!.verdict.reasons, rolling.judgeKernel('6.14.0-24-generic', [abandoned, latest])!.verdict.cves.length, replaced.verdict.reasons], [['restart'], 2, []]);
  const waits = (images: InstalledPackage[]) => noble.judgeKernel('6.8.0-31-generic', images)!.verdict;
  assert.deepEqual([waits([old, pkg('linux-image-6.8.0-90-generic', '6.8.0-90.91')]).reasons, waits([old, pkg('linux-image-6.8.0-90-generic', '6.8.0-90.91')]).target], [['restart'], '6.8.0-90.91']);
  assert.deepEqual([waits([old, pkg('linux-image-6.8.0-60-generic', '6.8.0-60.63')]).reasons, waits([old, hwe]).reasons], [[], []], 'a later one without the fix, or of another series, changes nothing');

  // ---- Debian
  const bookworm = new ReleaseJudge(release('Debian 12'), await debian(['Debian 12'], [
    record('DEBIAN-CVE-2026-0010', ['CVE-2026-0010'], [{ name: 'curl', ecosystem: 'Debian:12', fixed: '7.88.1-10+deb12u9' }]),
    record('DEBIAN-CVE-2026-0011', ['CVE-2026-0011'], [{ name: 'linux', ecosystem: 'Debian:12', fixed: '6.1.119-1' }]),
  ]));
  bookworm.addIndex([source('curl', ['7.88.1-10+deb12u8', '7.88.1-10+deb12u9'])]);
  assert.deepEqual(said(bookworm.judge(pkg('curl', '7.88.1-10+deb12u8+b1'))).cves, ['CVE-2026-0010'], 'rebuilt without a change of its source');
  assert.deepEqual(bookworm.judge(pkg('curl', '8.11.0-1~bpo12+1')), { kind: 'unrecognised' }, 'a backport');
  // An earlier version than the list's of today, of a source without an advisory: Debian's, and it has nothing.
  bookworm.addIndex([source('tzdata', ['2026c-0+deb12u1']), source('base-files', ['12.4+deb12u15']), source('init-system-helpers', ['1.65.2+deb12u1']), source('postgresql-common', ['248+deb12u1', '248-1'])]);
  for (const [name, version] of [['tzdata', '2024a-0+deb12u1'], ['base-files', '12.4+deb12u5'], ['init-system-helpers', '1.65.2']] as const) {
    assert.deepEqual([bookworm.judge(pkg(name, version)).kind, said(bookworm.judge(pkg(name, version))).cves], ['judged', []], `${name} ${version}`);
  }
  for (const [name, version] of [['postgresql-common', '248'], ['tzdata', '2026c'], ['base-files', '12.4-1.pgdg12+1'], ['postgresql-common', '293.pgdg120+1'], ['tzdata', '2026c-0~bpo12+1'], ['curl', '7.88.1-10+deb12u10']] as const) {
    assert.deepEqual(bookworm.judge(pkg(name, version)), { kind: 'unrecognised' }, `${name} ${version}: another publisher's, or later than its fixes without having been listed`);
  }
  assert.deepEqual(bookworm.judgeKernel('6.1.0-27-amd64', [pkg('linux-image-6.1.0-27-amd64', '6.1.115-1')])!.verdict.cves, ['CVE-2026-0011']);

  // ---- Red Hat
  const E = 'Red Hat:enterprise_linux:9::appstream';
  const el9 = new ReleaseJudge(release('Red Hat Enterprise Linux 9'), await rpm(['Red Hat Enterprise Linux 9'], [
    record('RHSA-1', ['CVE-2026-0020'], [{ name: 'openssl', ecosystem: E, fixed: '1:3.0.7-28.el9_4' }, { name: 'openssl', ecosystem: 'Red Hat:rhel_eus:9.2::baseos', fixed: '1:3.0.7-18.el9_2' }]),
    record('RHSA-2', ['CVE-2026-0021'], [{ name: 'nodejs', ecosystem: E, fixed: '1:18.20.4-1.module+el9.4.0+22195+c221878e' }]),
    record('RHSA-3', ['CVE-2026-0022'], [{ name: 'bind', ecosystem: E, fixed: '32:9.16.23-18.el9_4.6' }, { name: 'bind', ecosystem: 'Red Hat:rhel_eus:9.2::appstream', fixed: '9.16.23-11.el9_2.5' }]),
    record('RHSA-4', ['CVE-2026-0023'], [{ name: 'kernel-core', ecosystem: E, fixed: '5.14.0-503.11.1.el9_5' }, { name: 'perf', ecosystem: E, fixed: '5.14.0-503.11.1.el9_5' }]),
    record('RHSA-5', ['CVE-2026-0024'], [{ name: 'sudo', ecosystem: 'Red Hat:rhel_eus:9.4::baseos', fixed: '1.9.5p2-10.el9_4' }]),
  ]));
  const redhat = (name: string, version: string) => said(el9.judge(pkg(name, version, 'Red Hat, Inc.')));
  assert.deepEqual([redhat('openssl', '3.0.7-27.el9').cves, redhat('openssl', '3.0.7-27.el9').target], [['CVE-2026-0020'], '3.0.7-28.el9_4']);
  assert.deepEqual(redhat('openssl', '3.0.7-28.el9_4').cves, []);
  assert.deepEqual([redhat('openssl', '3.0.7-18.el9_2').doubtful, redhat('openssl', '3.0.7-18.el9_2').reasons], [['CVE-2026-0020'], ['extended_support']], 'fixed in its extended stream, which the inventory does not name');
  assert.deepEqual(redhat('sudo', '1.9.5p2-9.el9').reasons, ['extended_support'], 'fixed there alone');
  assert.deepEqual([redhat('nodejs', '18.20.2-1.module+el9.4.0+21742+692df1ea').doubtful, redhat('nodejs', '18.20.2-1.module+el9.4.0+21742+692df1ea').reasons], [['CVE-2026-0021'], ['module']]);
  assert.deepEqual(['a1b2c3d4', '409a293e'].map((mark) => redhat('nodejs', `18.20.4-1.module+el9.4.0+22195+${mark}`).doubtful), [[], []], 'the same build of the module, for another context');
  assert.deepEqual(redhat('nodejs', '16.20.2-8.el9_4').cves, [], 'the package outside the module is not the one the advisory speaks of');
  assert.deepEqual(redhat('bind', '9.16.23-14.el9_3').reasons, ['epoch'], 'the numbering changed, and the inventory does not give it');
  // Who built it
  for (const [name, version, publisher] of [['openssl', '3.0.7-27.el9', 'Example Corp'], ['nginx', '1.24.0-1.el9.ngx', null], ['htop', '3.3.0-1.el9', null], ['openssl', '1.1.1k-14.el8_10', 'Red Hat, Inc.']] as const) {
    assert.deepEqual(el9.judge(pkg(name, version, publisher)), { kind: 'unrecognised' }, `${name} ${version} ${publisher}`);
  }
  for (const other of ['Ubuntu Developers', 'Debian OpenSSL Team', 'Rocky Enterprise Software Foundation', 'CentOS', 'Oracle America', 'SUSE LLC <https://www.suse.com/>', 'Fedora Project', 'Amazon Linux']) {
    assert.deepEqual(said(el9.judge(pkg('openssl', '3.0.7-27.el9', other))).cves, ['CVE-2026-0020'], `${other}: the publisher another server of the workspace gave the same name`);
  }
  assert.deepEqual(said(el9.judge(pkg('htop', '3.3.0-1.el9', 'Red Hat, Inc.'))).cves, [], 'Red Hat\'s, and in no advisory');
  assert.equal(el9.judge(pkg('gpg-pubkey', 'fd431d51-4ae0493b')).kind, 'kernel_part', 'the key of a repository is no package');
  const kernel = el9.judgeKernel('5.14.0-427.13.1.el9_4.x86_64', [pkg('kernel-core', '5.14.0-503.11.1.el9_5'), pkg('kernel-core', '5.14.0-427.13.1.el9_4')])!;
  assert.deepEqual([kernel.source, kernel.version, kernel.verdict.cves], ['kernel', '5.14.0-427.13.1.el9_4', ['CVE-2026-0023']]);

  const installed = pkg('kernel-core', '5.14.0-503.11.1.el9_5');
  assert.deepEqual([el9.judgeKernel('5.14.0-427.13.1.el9_4.x86_64', [installed, pkg('kernel-core', '5.14.0-427.13.1.el9_4')])!.verdict.reasons, el9.judgeKernel('5.14.0-427.13.1.el9_4.x86_64', [pkg('kernel-core', '5.14.0-427.13.1.el9_4')])!.verdict.reasons], [['restart'], []]);

  // ---- SUSE
  const M = 'SUSE:Linux Enterprise Module for Basesystem 15'; const LTSS = ['SUSE:Linux Enterprise Server 15 SP6-LTSS', 'SUSE:Linux Enterprise Server for SAP Applications 15 SP6'];
  const [SP7, SP6, SAP6] = ['SUSE Linux Enterprise Server 15 SP7', 'SUSE Linux Enterprise Server 15 SP6', 'SUSE Linux Enterprise Server for SAP Applications 15 SP6'];
  const records = [
    suseRecord('SUSE-SU-1', ['CVE-2026-0040'], [`${M} SP7`], [{ 'openssl-3': '3.5.0-150700.5.45.2' }]),
    suseRecord('SUSE-SU-2', ['CVE-2026-0040', 'CVE-2026-0041'], [`${M} SP7`], [{ 'openssl-3': '3.5.0-150700.5.56.1' }]),
    suseRecord('SUSE-SU-3', ['CVE-2026-0042'], [`${M} SP4`], [{ libopenssl1_1: '1.1.1l-150400.7.22.1' }]), suseRecord('SUSE-SU-4', ['CVE-2026-0042'], [`${M} SP2`], [{ libopenssl1_1: '1.1.1d-150200.11.57.1' }]),
    suseRecord('SUSE-SU-5', ['CVE-2026-0043', 'CVE-2026-0044'], [`${M} SP7`], [{ 'kernel-default': '6.4.0-150700.53.28.1', 'kernel-azure': '6.4.0-150700.20.9.1', 'dlm-kmp-default': '6.4.0-150700.53.28.1' }]),
    suseRecord('SUSE-SU-6', ['CVE-2026-0043'], ['SUSE:Linux Enterprise Live Patching 15 SP7'], [{ 'kernel-livepatch-6_4_0-150700_53_16-default': '4-150700.2.1' }]),
    suseRecord('SUSE-SU-7', ['CVE-2026-0045'], [`${M} SP6`], [{ python311: '3.11.14-150600.3.38.1' }]), suseRecord('SUSE-SU-8', ['CVE-2026-0045', 'CVE-2026-0046'], LTSS, [{ python311: '3.11.15-150600.3.53.1' }]),
    suseRecord('SUSE-SU-9', ['CVE-2026-0047'], ['SUSE:Manager Client Tools 15'], [{ 'venv-salt-minion': '3006.0-150000.3.87.1' }]),
    suseRecord('SUSE-SU-10', ['CVE-2026-0047', 'CVE-2026-0048'], ['SUSE:Multi Linux Manager Tools SLE-15'], [{ 'venv-salt-minion': '3006.0-150002.5.22.1', 'node_exporter': '1.9.1-150002.3.3.1' }]),
    suseRecord('SUSE-SU-11', ['CVE-2026-0047'], [`${M} SP7`], [{ 'node_exporter': '1.5.0-150100.3.38.1' }]),
    suseRecord('SUSE-SU-12', ['CVE-2026-0049'], ['SUSE:Linux Enterprise Server 12 SP5-LTSS'], [{ 'libMagickCore-6_Q16-1': '6.8.8.1-71.200.1', bash: '4.3-83.23.1' }]),
    suseRecord('SUSE-SU-14', ['CVE-2026-0050'], LTSS, [{ apache_exporter: '1.0.8-150100.3.9.1' }]), suseRecord('SUSE-SU-15', ['CVE-2026-0050'], ['SUSE:Multi Linux Manager Tools SLE-15'], [{ apache_exporter: '1.0.10-150002.3.12.1' }]),
    suseRecord('SUSE-SU-16', ['CVE-2026-0051'], [`${M} SP2`], [{ apache2: '2.4.43-150200.3.9.1' }]), suseRecord('SUSE-SU-17', ['CVE-2026-0051'], [`${M} SP4`], [{ apache2: '2.4.51-150400.6.3.1' }]),
    suseRecord('SUSE-SU-18', ['CVE-2026-0051'], ['SUSE:Linux Enterprise Server 15 SP4-LTSS'], [{ apache2: '2.4.66-150400.6.57.1' }]),
    suseRecord('SUSE-SU-13', ['CVE-2026-0049'], ['SUSE:Tools of Tomorrow SLE-15'], [{ tomorrow: '1.0-150003.2.1' }]),
  ];
  const packs = await suse([SP7, SP6, SAP6], records);
  const judgeOf = (label: string) => new ReleaseJudge(release(label), packs.filter((entry) => entry.release === label));
  const [sp7, sp6, sap6] = [SP7, SP6, SAP6].map(judgeOf);
  const openssl = (version: string) => said(sp7.judge(pkg('openssl-3', version, 'SUSE LLC <https://www.suse.com/>')));
  assert.deepEqual([openssl('3.5.0-150700.5.42.1').cves, openssl('3.5.0-150700.5.42.1').target, openssl('3.5.0-150700.5.56.1').cves], [['CVE-2026-0040', 'CVE-2026-0041'], '3.5.0-150700.5.56.1', []]);
  assert.deepEqual([openssl('3.5.0-150700.5.45.2').cves, openssl('3.5.0-150700.5.45.2').doubtful, openssl('3.5.0-150700.5.45.2').reasons], [['CVE-2026-0041'], ['CVE-2026-0040'], ['several_fixes']], 'a flaw corrected twice');
  // A package left from an older service pack answers to the fix of that one, and of all of them when it had none.
  const old11 = (version: string) => { const { cves, doubtful, target } = said(sp7.judge(pkg('libopenssl1_1', version))); return [cves.length, doubtful.length, target]; };
  assert.deepEqual(['1.1.1l-150400.7.19.1', '1.1.1l-150400.7.22.1', '1.1.1d-150200.11.54.1', '1.1.1d-150200.11.57.1', '1.1.1w-150700.9.37', '1.1.0i-150100.14.42.1', '1.1.1d-150300.1.1'].map(old11),
    [[1, 0, '1.1.1l-150400.7.22.1'], [0, 0, null], [1, 0, '1.1.1d-150200.11.57.1'], [0, 0, null], [0, 0, null], [1, 0, '1.1.1l-150400.7.22.1'], [0, 1, '1.1.1l-150400.7.22.1']]);
  // After the general support: for the subscribers of LTSS, even a flaw corrected a second time; for SLES for SAP, for all.
  const python = (judge: ReleaseJudge, version: string) => { const { cves, doubtful, reserved, reservedTarget } = said(judge.judge(pkg('python311', version))); return [cves, doubtful, reserved, reservedTarget]; };
  assert.deepEqual(python(sp6, '3.11.14-150600.3.35.1'), [['CVE-2026-0045'], [], ['CVE-2026-0046'], '3.11.15-150600.3.53.1']);
  assert.deepEqual(python(sp6, '3.11.14-150600.3.38.1'), [[], [], ['CVE-2026-0045', 'CVE-2026-0046'], '3.11.15-150600.3.53.1']);
  assert.deepEqual([python(sp6, '3.11.15-150600.3.53.1'), python(sap6, '3.11.14-150600.3.38.1')], [[[], [], [], null], [['CVE-2026-0046'], ['CVE-2026-0045'], [], null]]);
  // The tools of the two managers of SUSE are built apart: each answers to the fix of its own build, a module's too.
  const tool = (name: string, version: string) => { const { cves, doubtful, target } = said(sp7.judge(pkg(name, version, 'SUSE LLC <https://www.suse.com/>'))); return [cves, doubtful, target]; };
  assert.deepEqual(['3006.0-150002.5.9.1', '3006.0-150002.5.22.1', '3006.0-150000.3.80.1'].map((version) => tool('venv-salt-minion', version)),
    [[['CVE-2026-0047', 'CVE-2026-0048'], [], '3006.0-150002.5.22.1'], [[], [], null], [['CVE-2026-0047'], ['CVE-2026-0048'], '3006.0-150000.3.87.1']]);
  assert.deepEqual([tool('venv-salt-minion', '3006.0-150000.3.87.1'), said(sp7.judge(pkg('venv-salt-minion', '3006.0-150000.3.87.1'))).reasons], [[[], ['CVE-2026-0048'], '3006.0-150002.5.22.1'], ['other_build']], 'corrected in the tools of the other manager alone');
  assert.deepEqual(tool('venv-salt-minion', '3002.2-1.6.5')[0], ['CVE-2026-0047', 'CVE-2026-0048'], 'before SUSE marked its builds');
  assert.deepEqual([tool('node_exporter', '1.9.0-150002.3.1.1')[0], tool('node_exporter', '1.5.0-150100.3.26.2')[0], tool('node_exporter', '1.9.1-150002.3.3.1')[0]], [['CVE-2026-0047', 'CVE-2026-0048'], ['CVE-2026-0047'], []], 'a flaw counts once');
  const late = (judge: ReleaseJudge, version: string) => { const { cves, doubtful, reserved, reservedTarget } = said(judge.judge(pkg('apache_exporter', version))); return [cves, doubtful, reserved, reservedTarget]; };
  assert.deepEqual([late(sp6, '1.0.8-150100.3.6.1'), late(sap6, '1.0.8-150100.3.6.1'), late(sp6, '1.0.10-150002.3.9.1')],
    [[[], [], ['CVE-2026-0050'], '1.0.8-150100.3.9.1'], [['CVE-2026-0050'], [], [], null], [['CVE-2026-0050'], [], [], null]], 'the fix of the module is for the subscribers of LTSS, that of the tools for all');
  // Born with the service pack, above the first fix of each one before it: what their subscribers receive again says nothing of it.
  assert.deepEqual(['2.4.62-150700.2.4', '2.4.62-150500.2.4', '2.4.48-150700.2.4', '2.4.40-150700.2.4'].map((version) => tool('apache2', version)), [
    [[], [], null], [[], ['CVE-2026-0051'], '2.4.66-150400.6.57.1'], [[], ['CVE-2026-0051'], '2.4.66-150400.6.57.1'], [['CVE-2026-0051'], [], '2.4.66-150400.6.57.1'],
  ], 'of the service pack, left from another, under one of the first fixes, under all of them');
  // A product that is not read names the package: under its last fix nothing is known of it, and it is never said to have nothing.
  assert.deepEqual([['tomorrow', '1.0-150003.1.4'], ['libMagickCore-6_Q16-1', '6.8.8.1-19.1'], ['tomorrow', '1.0-150003.2.1'], ['bash', '4.4-150400.27.13.3'], ['libcap2', '2.63-150400.3.3.1']]
    .map(([name, version]) => sp7.judge(pkg(name, version, 'SUSE LLC <https://www.suse.com/>')).kind), ['unrecognised', 'unrecognised', 'judged', 'judged', 'judged']);
  // Who built it. The publisher may be the one another server gave the same name: SUSE's own mark says more than it.
  for (const publisher of [null, 'SUSE LLC <https://www.suse.com/>', 'Example Corp', 'openSUSE', 'Red Hat, Inc.']) assert.equal(sp7.judge(pkg('openssl-3', '3.5.0-150700.5.42.1', publisher)).kind, 'judged', String(publisher));
  for (const [name, version, publisher] of [['openssl-3', '3.5.0-150700.5.42.1', 'obs://build.opensuse.org/security'], ['chromium', '143.0-bp157.2.3.1', 'openSUSE'], ['agent', '1.0-1.2', 'Example Corp'], ['curl', '8.30.0-1.1', 'openSUSE'], ['curl', '8.30.0-1.1', 'Fedora Project'], ['nginx', '1.27.3-1', null], ['postgresql16', '16.4-1PGDG.sles15', null]] as const) {
    assert.deepEqual(sp7.judge(pkg(name, version, publisher)), { kind: 'unrecognised' }, `${name} ${version} ${publisher}`);
  }
  for (const publisher of [null, 'SUSE LLC <https://www.suse.com/>', 'Red Hat, Inc.']) assert.equal(sp7.judge(pkg('grep', '3.1-4.3.12', publisher)).kind, 'judged', `${publisher}: no package of Red Hat is written so`);
  // The kernel that runs, by the number and the flavour `uname -r` gives: the other ones installed say nothing.
  const [ga7, fixed7, azure] = [pkg('kernel-default', '6.4.0-150700.53.16.1'), pkg('kernel-default', '6.4.0-150700.53.28.1'), pkg('kernel-azure', '6.4.0-150700.20.6.1')];
  const runs = (running: string | null, installed: InstalledPackage[]) => { const found = sp7.judgeKernel(running, installed); return found && [found.name, found.version, found.verdict.cves.length, found.verdict.doubtful.length, found.verdict.target, found.verdict.reasons]; };
  assert.deepEqual(runs('6.4.0-150700.53.16-default', [azure, ga7]), ['kernel-default', '6.4.0-150700.53.16.1', 2, 0, '6.4.0-150700.53.28.1', []]);
  assert.deepEqual(runs('6.4.0-150700.53.16-default', [fixed7, ga7]), ['kernel-default', '6.4.0-150700.53.16.1', 2, 0, '6.4.0-150700.53.28.1', ['restart']], 'the corrected one is installed and does not run');
  assert.deepEqual([runs('6.4.0-150700.53.28-default', [fixed7, ga7]), runs('6.4.0-150700.20.6-azure', [fixed7, azure])], [['kernel-default', '6.4.0-150700.53.28.1', 0, 0, null, []], ['kernel-azure', '6.4.0-150700.20.6.1', 2, 0, '6.4.0-150700.20.9.1', []]], 'each flavour has its own numbers');
  assert.deepEqual([runs('6.4.0-150700.53.11-default', [fixed7, ga7]), runs(null, [ga7, pkg('kernel-default', '6.4.0-150700.53.11.1')])], [null, ['kernel-default', '6.4.0-150700.53.16.1', 0, 2, '6.4.0-150700.53.28.1', ['kernel_unknown']]]);
  // A live patch corrects the kernel that runs, and it alone.
  const livePatch = (version: string) => pkg('kernel-livepatch-6_4_0-150700_53_16-default', version);
  assert.deepEqual(['4-150700.2.1', '3-150700.2.1'].map((version) => runs('6.4.0-150700.53.16-default', [ga7, livePatch(version)])!.slice(1, 3)), [['6.4.0-150700.53.16.1 (kernel-livepatch 4-150700.2.1)', 1], ['6.4.0-150700.53.16.1', 2]]);
  assert.deepEqual(['kernel-default', 'kernel-livepatch-6_4_0-150700_53_16-default', 'dlm-kmp-default', 'kernel-firmware-all', 'gpg-pubkey'].map((name) => sp7.judge(pkg(name, '20250206-150700.1.7')).kind), ['kernel_part', 'kernel_part', 'kernel_part', 'judged', 'kernel_part']);

  // ---- Alpine
  const v320 = new ReleaseJudge(release('Alpine Linux 3.20'), await apk(['Alpine Linux 3.20'], [
    record('ALPINE-CVE-2026-0030', ['CVE-2026-0030'], [{ name: 'openssl', ecosystem: 'Alpine:v3.20', from: '3.3.2', fixed: '3.3.6-r0' }]),
    record('ALPINE-CVE-2026-0031', ['CVE-2026-0031'], [{ name: 'openssl', ecosystem: 'Alpine:v3.20', fixed: '3.3.5-r1' }]),
    record('ALPINE-CVE-2026-0032', ['CVE-2026-0032'], [{ name: 'nginx', ecosystem: 'Alpine:v3.20', fixed: '1.26.3-r0' }]),
    record('ALPINE-CVE-2026-0033', ['CVE-2026-0033'], [{ name: 'musl', ecosystem: 'Alpine:v3.20', fixed: ['1.2.4-r3', '1.2.5-r2'] }]),
    record('ALPINE-CVE-2026-0034', ['CVE-2026-0034'], [{ name: 'linux-lts', ecosystem: 'Alpine:v3.20', fixed: '6.6.1-r0' }]),
  ]));
  v320.addIndex([source('openssl', ['3.3.6-r0'], ['openssl', 'libssl3']), source('nginx', ['1.26.3-r0']), source('musl', ['1.2.5-r2']), source('linux-lts', ['6.6.142-r0'], ['linux-lts', 'linux-virt'])]);
  const alpine = (name: string, version: string) => said(v320.judge(pkg(name, version)));
  assert.deepEqual([alpine('libssl3', '3.3.3-r0').cves, alpine('libssl3', '3.3.3-r0').target], [['CVE-2026-0030', 'CVE-2026-0031'], '3.3.6-r0'], 'judged by its source');
  assert.deepEqual([alpine('openssl', '3.3.5-r1').cves, alpine('openssl', '3.3.6-r0')], [['CVE-2026-0030'], { target: null, cves: [], doubtful: [], reserved: [], reservedTarget: null, unfixed: [], reasons: [] }]);
  assert.deepEqual([alpine('openssl', '3.3.1-r0').cves, alpine('openssl', '3.3.1-r0').doubtful, alpine('openssl', '3.3.1-r0').reasons], [['CVE-2026-0031'], ['CVE-2026-0030'], ['later_versions']], 'under the first version named, it is never said to be free of the flaw');
  assert.deepEqual([alpine('musl', '1.2.4-r5').doubtful, alpine('musl', '1.2.4-r5').reasons], [['CVE-2026-0033'], ['several_fixes']]);
  // The image of nginx carries the package of its publisher, later than Alpine's: that Alpine fixed a flaw says nothing of it.
  for (const [name, version] of [['nginx', '1.27.3-r1'], ['nginx', '1.26.1'], ['nodejs-current', '22.1.0-r0']] as const) assert.deepEqual(v320.judge(pkg(name, version)), { kind: 'unrecognised' }, `${name} ${version}`);
  assert.equal(v320.judge(pkg('linux-virt', '6.6.0-r0')).kind, 'kernel_part');
  assert.equal(v320.judgeKernel('6.6.0-0-virt', [pkg('linux-virt', '6.6.0-r0')]), null, 'Alpine says next to nothing of its kernel');
  console.log('package-judge.spec: OK');
}
void main().catch((error) => { console.error(error); process.exit(1); });
