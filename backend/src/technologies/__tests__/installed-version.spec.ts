import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ofAnotherVersion as pickerOfAnotherVersion } from '../../../../frontend/src/pages/it/components/installedVersionFit';
import { installedVersionFits, installedVersionOf, ofAnotherVersion } from '../installed-version';

// The exact number of a link: what a cell or a body gives, and whether it is a number of a version.

const version = (label: string, cpe_version: string | null = null, build_prefixes: string[] = []) => ({ label, cpe_version, build_prefixes });

assert.equal(installedVersionOf(undefined), null);
assert.equal(installedVersionOf(null), null);
assert.equal(installedVersionOf('   '), null);
assert.equal(installedVersionOf(' 15.0  CU12 '), '15.0 CU12');
assert.equal(installedVersionOf('9'.repeat(100)), '9'.repeat(100));
assert.throws(() => installedVersionOf('9'.repeat(101)), /Exact version/);

const cases: Array<[string, ReturnType<typeof version>, boolean]> = [
  ['13.2.9', version('13.2'), true],
  ['13.2', version('13.2'), true],
  ['13.20.1', version('13.2'), false],
  ['14.0.1', version('13.2'), false],
  // The first word of a label, the CPE version, whatever the case.
  ['22.04.3', version('22.04 LTS'), true],
  ['r81.20 take 45', version('Quantum R81.20', 'R81.20'), true],
  ['8u412', version('8'), true],
  // Java up to 8 also gives its number as 1.8.0: the release is the second number.
  ['1.8.0_412-b08', version('8'), true],
  ['1.8.0.412.b08-1.el9', version('8'), true],
  ['1.8.0_412', version('1.8'), true],
  ['1.8.0_412', version('1'), true],
  ['1.8.0', version('8'), false],
  ['1.8.1', version('8'), false],
  // The number of a Debian or RPM package, with its epoch.
  ['1:2.4.57-2', version('2.4'), true],
  ['1:2.4.57-2', version('1'), false],
  // The build prefixes decide alone when there are some: 15.6 is SP6 of SUSE 15, not SP5.
  ['15.0.4430.1', version('2019', null, ['15.0']), true],
  ['2019 CU4', version('2019', null, ['15.0']), false],
  ['15.6', version('15 SP5', '15', ['15.5']), false],
  ['15.5', version('15 SP5', '15', ['15.5']), true],
];
for (const [number, of, expected] of cases) {
  assert.equal(installedVersionFits(number, of), expected, `${number} on ${of.label}`);
}
// Whether a number reads as one of another version. The screens' version picker holds a copy of the
// rule (`installedVersionFit.ts`): the same cases run on both.
const windows2019 = version('2019', null, ['10.0.17763']);
const others: Array<[number: string, of: ReturnType<typeof version>, expected: boolean]> = [
  ['17.2', version('16'), true],
  ['17', version('16'), true],
  ['16.4', version('16'), false],
  ['13.20.1', version('13.2'), true],
  ['10.0.20348.2113', windows2019, true],
  ['20348.2113', windows2019, true],
  ['17763.5329', windows2019, false],
  ['10.0.17763.5329', windows2019, false],
  // Less precise than the version, it says nothing against it.
  ['13', version('13.2'), false],
  ['10.0', windows2019, false],
  // The way a tool writes it: a "v", the epoch of a package, a zero, the first part of Java 8.
  ['v7.4.5', version('7.4'), false],
  ['1:2.4.57-2', version('2.4'), false],
  ['15.02.2562.017', version('Subscription Edition SU11', '15.2'), false],
  ['1.8.0_412', version('8'), false],
  // A service pack has its own prefix; other levels of a version do not.
  ['15.6', version('15 SP5', '15', ['15.5']), true],
  ['4.1.0.9', version('4.1.0 LTS2025', '4.1.0', ['4.1.0.1', '4.1.0.2']), false],
  // The name of the version, and the numbers that do not compare with it.
  ['2019 CU4', version('2019', null, ['15.0']), false],
  ['16.0.1000.6', version('2019', null, ['15.0']), true],
  ['15.2.1544.4', version('2019 CU15 SU5', '2019', ['2019']), false],
  ['7300-02-01', version('7.3'), false],
  ['10.0.26100.2894', version('24H2'), false],
  ['10.0.26100.2894', version('11 24H2'), false],
  ['R82', version('Quantum R81.20', 'R81.20'), false],
  ['latest', version('16'), false],
];
for (const [number, of, expected] of others) {
  assert.equal(ofAnotherVersion(number, of), expected, `server: ${number} on ${of.label}`);
  assert.equal(pickerOfAnotherVersion(number, of), expected, `version picker: ${number} on ${of.label}`);
}
// No version of the shipped catalog finds its own numbers strange.
const catalog: { products: Array<{ key: string; versions: Array<ReturnType<typeof version>> }> } = JSON.parse(readFileSync(join(__dirname, '../catalog/technologies.catalog.json'), 'utf8'));
for (const product of catalog.products) {
  for (const of of product.versions) {
    for (const start of of.build_prefixes.length ? of.build_prefixes : [of.cpe_version ?? of.label]) {
      assert.equal(ofAnotherVersion(start, of), false, `${product.key}: ${start} on ${of.label}`);
      assert.equal(ofAnotherVersion(`${start}.7`, of), false, `${product.key}: ${start}.7 on ${of.label}`);
    }
  }
}
console.log('installed version tests passed');
