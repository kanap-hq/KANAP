import * as assert from 'node:assert/strict';
import { installedVersionFits, installedVersionOf } from '../installed-version';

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
  // The build prefixes decide alone when there are some: 15.6 is SP6 of SUSE 15, not SP5.
  ['15.0.4430.1', version('2019', null, ['15.0']), true],
  ['2019 CU4', version('2019', null, ['15.0']), false],
  ['15.6', version('15 SP5', '15', ['15.5']), false],
  ['15.5', version('15 SP5', '15', ['15.5']), true],
];
for (const [number, of, expected] of cases) {
  assert.equal(installedVersionFits(number, of), expected, `${number} on ${of.label}`);
}
console.log('installed version tests passed');
