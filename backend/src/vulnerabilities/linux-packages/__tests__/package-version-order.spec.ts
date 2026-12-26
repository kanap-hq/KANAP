import * as assert from 'node:assert/strict';
import { compareDebVersions, compareRpmVersions, parseDebVersion, parseRpmVersion, rpmvercmp } from '../package-version-order';

// The order of two versions of a package. The cases of the first two lists are the publishers' own:
// dpkg's `scripts/t/Dpkg_Version.t` (1.23.12) and rpm's `tests/rpmvercmp.at`, one "left right expected" per line.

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

// The versions the distributions publish.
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
