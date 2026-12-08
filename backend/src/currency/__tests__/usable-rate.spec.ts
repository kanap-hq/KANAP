import * as assert from 'node:assert/strict';
import { isUsableRate } from '../usable-rate';

/**
 * The rule a cross rate has to pass before it is read anywhere: finite and strictly positive. It
 * was written three times over, in three files and in the same words, so its behaviour is pinned
 * here once.
 */
function testAcceptsAPositiveFiniteRate() {
  assert.equal(isUsableRate(1.2), true);
}

function testRejectsZeroAndNegatives() {
  assert.equal(isUsableRate(0), false);
  assert.equal(isUsableRate(-1), false);
}

function testRejectsNonFiniteNumbers() {
  assert.equal(isUsableRate(Number.NaN), false);
  assert.equal(isUsableRate(Number.POSITIVE_INFINITY), false);
}

function testRejectsNonNumbers() {
  for (const value of ['1', null, undefined]) {
    assert.equal(isUsableRate(value), false, `expected false for ${String(value)}`);
  }
}

function run() {
  testAcceptsAPositiveFiniteRate();
  testRejectsZeroAndNegatives();
  testRejectsNonFiniteNumbers();
  testRejectsNonNumbers();
}

void run();