import * as assert from 'node:assert/strict';
import { compareApkVersions, compareDebVersions, compareRpmVersions, parseDebVersion, parseRpmVersion, rpmvercmp } from '../package-version-order';

// The order of two versions of a package. The cases of the first lists are the publishers' own: dpkg's
// `scripts/t/Dpkg_Version.t` (1.23.12) and rpm's `tests/rpmvercmp.at`, one "left right expected" per line,
// and one pair of each form of apk's `test/unit/version.data`, as it writes them.

const DPKG_CASES = `
1.0-1 2.0-2 -1
2.2~rc-4 2.2-1 -1
2.2-1 2.2~rc-4 1
1.0000-1 1.0-1 0
1 0:1 0
0 0:0-0 0
2:2.5 1:7.5 1
1:0foo 0foo 1
0:0foo 0foo 0
0foo 0foo 0
0foo-0 0foo 0
0foo 0foo-0 0
0foo 0fo 1
0foo-0 0foo+ -1
0foo~1 0foo -1
0foo~foo+Bar 0foo~foo+bar -1
0foo~~ 0foo~ -1
1~ 1 -1
12345+that-really-is-some-ver-0 12345+that-really-is-some-ver-10 -1
0foo-0 0foo-01 -1
0foo.bar 0foobar 1
0foo.bar 0foo1bar 1
0foo.bar 0foo0bar 1
0foo1bar-1 0foobar-1 -1
0foo2.0 0foo2 1
0foo2.0.0 0foo2.10.0 -1
0foo2.0 0foo2.0.0 -1
0foo2.0 0foo2.10 -1
0foo2.1 0foo2.10 -1
1.09 1.9 0
1.0.8+nmu1 1.0.8 1
3.11 3.10+nmu1 1
0.9j-20080306-4 0.9i-20070324-2 1
1.2.0~b7-1 1.2.0~b6-1 1
1.011-1 1.06-2 1
0.0.9+dfsg1-1 0.0.8+dfsg1-3 1
4.6.99+svn6582-1 4.6.99+svn6496-1 1
53 52 1
0.9.9~pre122-1 0.9.9~pre111-1 1
2:2.3.2-2+lenny2 2:2.3.2-2 1
1:3.8.1-1 3.8.GA-1 1
1.0.1+gpl-1 1.0.1-2 1
1a 1000a -1
`;

const RPM_CASES = `
1.0 1.0 0
1.0 2.0 -1
2.0 1.0 1
2.0.1 2.0.1 0
2.0 2.0.1 -1
2.0.1 2.0 1
2.0.1a 2.0.1a 0
2.0.1a 2.0.1 1
2.0.1 2.0.1a -1
5.5p1 5.5p1 0
5.5p1 5.5p2 -1
5.5p2 5.5p1 1
5.5p10 5.5p10 0
5.5p1 5.5p10 -1
5.5p10 5.5p1 1
10xyz 10.1xyz -1
10.1xyz 10xyz 1
xyz10 xyz10 0
xyz10 xyz10.1 -1
xyz10.1 xyz10 1
xyz.4 xyz.4 0
xyz.4 8 -1
8 xyz.4 1
xyz.4 2 -1
2 xyz.4 1
5.5p2 5.6p1 -1
5.6p1 5.5p2 1
5.6p1 6.5p1 -1
6.5p1 5.6p1 1
6.0.rc1 6.0 1
6.0 6.0.rc1 -1
10b2 10a1 1
10a2 10b2 -1
1.0aa 1.0aa 0
1.0a 1.0aa -1
1.0aa 1.0a 1
10.0001 10.0001 0
10.0001 10.1 0
10.1 10.0001 0
10.0001 10.0039 -1
10.0039 10.0001 1
4.999.9 5.0 -1
5.0 4.999.9 1
20101121 20101121 0
20101121 20101122 -1
20101122 20101121 1
2_0 2_0 0
2.0 2_0 0
2_0 2.0 0
a a 0
a+ a+ 0
a+ a_ 0
a_ a+ 0
+a +a 0
+a _a 0
_a +a 0
+_ +_ 0
_+ +_ 0
_+ _+ 0
+ _ 0
_ + 0
1.0~rc1 1.0~rc1 0
1.0~rc1 1.0 -1
1.0 1.0~rc1 1
1.0~rc1 1.0~rc2 -1
1.0~rc2 1.0~rc1 1
1.0~rc1~git123 1.0~rc1~git123 0
1.0~rc1~git123 1.0~rc1 -1
1.0~rc1 1.0~rc1~git123 1
1.0^ 1.0^ 0
1.0^ 1.0 1
1.0 1.0^ -1
1.0^git1 1.0^git1 0
1.0^git1 1.0 1
1.0 1.0^git1 -1
1.0^git1 1.0^git2 -1
1.0^git2 1.0^git1 1
1.0^git1 1.01 -1
1.01 1.0^git1 1
1.0^20160101 1.0^20160101 0
1.0^20160101 1.0.1 -1
1.0.1 1.0^20160101 1
1.0^20160101^git1 1.0^20160101^git1 0
1.0^20160102 1.0^20160101^git1 1
1.0^20160101^git1 1.0^20160102 -1
1.0~rc1^git1 1.0~rc1^git1 0
1.0~rc1^git1 1.0~rc1 1
1.0~rc1 1.0~rc1^git1 -1
1.0^git1~pre 1.0^git1~pre 0
1.0^git1 1.0^git1~pre 1
1.0^git1~pre 1.0^git1 -1
`;

const APK_CASES = `
2.34 > 0.1.0_alpha
0.1.3_alpha > 0.1.0_alpha
0.1.0_alpha2 > 0.1.0_alpha
0.1.0_alpha < 2.2.39-r1
1.0.4-r3 < 1.0.4-r4
1.6 > 1.0.2
1.0.2 > 0.7-r1
0.7-r1 < 1.0.0
1.2.1 > 1.2
1.2 < 1.3_alpha
0.8_beta1 < 0.8_beta2
4.8-r1 > 3.10.18-r1
2.3.0b-r1 < 2.3.0b-r2
0.13_beta5 > 0.9.12
0.9.13 > 0.9.12
0.6 < 2.1.13-r3
2.1.13-r3 < 2.1.15-r2
2.1.15-r3 > 1.2.11
1.2.13 < 1.2.14-r1
1.2.1 > 0.7-r1
0.7-r1 < 2.4.32
2.4.32 < 2.8-r4
2.8-r4 > 0.9.6
006 > 1.0.0
0.9-r1 > 0.8-r1
0.8-r1 < 1.0.6-r3
1.2.2.1 < 1.4.1-r1
1.2.2 < 1.3
20050718-r1 < 20050718-r2
3.9.8-r5 > 2.01.01_alpha10
0.94 < 1.0
0.99.3.20040818 > 0.7
0.7 < 1.21-r1
1.21-r1 > 0.13
5.94-r1 < 6.4
1.3.4-r3 < 2.2
4.2.52_p2-r1 < 4.2.52_p4-r2
2.8.7-r1 > 1.0.5
8 < 9
9 > 2.18.3-r10
1.05-r18 < 1.05-r19
2.38 < 20050405
20050405 > 1.8
3.6.8-r2 > 1.39
1.0.0 < 10-r1
10-r1 > 4
1.0.0 = 1.0.0
2.1.10-r2 > 0.7.18-r2
4.1.4 > 1.2.10-r5
2.5.1-r8 < 2.5.1a-r1
2.5.1a-r1 > 1.19.2-r1
1.2.10 < 20040923-r2
2.0.0_rc3-r1 > 1.5
20020207-r2 > 1.31-r2
2.6.15.20060110 < 2.6.16.20060323
3.9_pre20060124 > 0.01
6b-r7 > 1.12-r7
0.10.0 < 0.10.1_rc1
2.0.2 > 1.1a
1.0-r1 > 0.15.1b
1.06-r2 > 0.15.1b-r2
0.15.1b-r2 > 0.15.1b
1.1.2.1-r1 > 0.0.31
22.7 > 2.1_pre20
2.1_pre26 > 0.2.3-r2
2.10.1 > 02.08.01b
02.08.01b < 4.77
2.02-r1 > 1.5.0-r1
20030215 > 3.80-r4
3.81 > 1.6d
1.6d > 1.2.07.8
1.2.07.8 < 1.2.12.04
1.2.12.05 < 1.3.3
20061003 > 0.1_pre20060810
0.1_pre20060817 < 1.0.3
0.59s-r11 < 0.65
0.26.1-r1 < 5.2.1.2-r1
0.20070118 < 0.20070207_rc1
0.20070207_rc1 < 1.0
3.7_p1 > 1.3
0.10.1 < 4.3_p2-r1
4.3_p2-r1 < 4.3_p2-r5
013 < 014-r1
5b-r9 > 2.2.10
2.04 < 2.4.3-r1
1.7b < 1.8.4-r3
1.4.9-r2 < 2.9.11_pre20051101-r2
2.9.11_pre20051101-r2 < 2.9.11_pre20051101-r3
2.9.11_pre20051101-r3 > 2.9.11_pre20051101
2.9.11_pre20051101 < 2.9.11_pre20061021-r1
2.6.1.2 < 2.6.1.3-r1
2.6.1.3-r1 > 2.6.1.3
1.6.8_p9-r2 > 1.3.0-r1
0.40-r1 < 2.25b-r5
2.25b-r5 < 2.25b-r6
2.25b-r6 > 1.0.4
1.0.5 < 1.4_p12-r2
1.4_p12-r5 > 1.1
0.9.28.1 < 087-r1
104-r11 > 104-r9
1.2.5_rc2 > 0.1
1.1.1-r3 > 0.3.4_pre20061029
0.3.4_pre20061029 < 0.4.0
28 > 0.99.4
1.2.9.1 < 2.31-r1
1.3_pre1-r1 < 1.3.2
0.1.0_alpha_pre2 < 0.1.0_alpha
6.0_pre1 < 6.0
6.1_pre1 < 6.1
18446744073709551615 > 1
`;
const APK_REFUSED = ['0.1bc', '0.1bc1', '0.1a1', '0.1a.1', '0.1_pre2~', '0.1_pre2~1234xbcd', '0.1_pre2~1234abcd_pre1', '0.1_pre2-r1~1234xbcd', '0.1_foobar', '0.1_foobar1', '0.1-pre1.1', '0.1-r', '0.1-r2_pre1', '0.1-r2_p3_pre1', '0.1-r2-r3', '0.1-r2.1', '.1', 'a', '_pre1', '-r1', '0.1_', '0.1_-r0', '0.1__alpha', '0.1_1_alpha', '18446744073709551616', '1.18446744073709551617'];

const cases = (text: string) => text.trim().split('\n').map((line) => line.split(' '));

for (const [left, right, expected] of cases(DPKG_CASES)) {
  assert.equal(compareDebVersions(left, right), Number(expected), `dpkg: ${left} and ${right}`);
  assert.equal(compareDebVersions(right, left), 0 - Number(expected), `dpkg: ${right} and ${left}`);
}
assert.equal(cases(RPM_CASES).length, 91);
for (const [left, right, expected] of cases(RPM_CASES)) assert.equal(rpmvercmp(left, right), Number(expected), `rpm: ${left} and ${right}`);

// What dpkg's `t-version.c` reads, and what it refuses: a refused version has no order.
assert.deepEqual(parseDebVersion('0:0:0-0:0-0'), { epoch: 0, upstream: '0:0-0:0', revision: '0' });
assert.deepEqual(parseDebVersion('0:09azAZ.-+~:-0'), { epoch: 0, upstream: '09azAZ.-+~:', revision: '0' });
assert.deepEqual(parseDebVersion('  0:0-azAZ09.+~  '), { epoch: 0, upstream: '0', revision: 'azAZ09.+~' });
for (const refused of ['', '  ', '0:', ':1.0', '1.0-', '0:0 0-1', '-1:0-1', '999999999999999999999999:0-1', 'a:0-0', '-0', '0:-0', '0:abc3-0', '0:0-0:0', '0:0_-0', '0:0-0_']) {
  assert.equal(parseDebVersion(refused), null, `"${refused}" is no deb version`);
  assert.equal(compareDebVersions(refused, '1.0-1'), null);
}

for (const [left, sign, right] of cases(APK_CASES)) {
  const expected = { '<': -1, '>': 1, '=': 0 }[sign]!;
  assert.equal(compareApkVersions(left, right), expected, `apk: ${left} ${sign} ${right}`);
  assert.equal(compareApkVersions(right, left), 0 - expected, `apk: ${right} and ${left}`);
}
for (const refused of APK_REFUSED) assert.equal(compareApkVersions(refused, '1.0-r0'), null, `"${refused}" is no apk version`);

// The versions the distributions publish.
assert.equal(compareApkVersions('3.3.2-r0', '3.3.2-r1'), -1);
assert.equal(compareApkVersions('1.36.1-r29', '1.36.1-r9'), 1);
assert.equal(compareDebVersions('3.0.13-0ubuntu3.4', '3.0.13-0ubuntu3.18'), -1);
assert.equal(compareDebVersions('1:9.6p1-3ubuntu13.5', '9.9p1-1'), 1, 'the epoch decides first');
assert.equal(compareDebVersions('1.2.3-1+b2', '1.2.3-1'), 1);
assert.equal(compareDebVersions('6.1.119-1', '6.1.119-1~deb12u1'), 1);
assert.equal(compareRpmVersions('3.0.7-27.el9', '1:3.0.7-28.el9_4'), -1, 'no epoch in an inventory: the rest decides');
assert.equal(compareRpmVersions('1:1.0-1.el9', '2:0.9-1.el9'), -1, 'both epochs known: they decide');
assert.equal(compareRpmVersions('5.14.0-503.11.1.el9_5', '5.14.0-70.13.1.el9_0'), 1);
assert.equal(parseRpmVersion('3.0.7'), null, 'no release: not the version of a package');
assert.equal(compareRpmVersions('3.0.7', '3.0.7-1.el9'), null);
console.log('package-version-order.spec: OK');
