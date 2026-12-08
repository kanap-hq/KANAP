import * as assert from 'node:assert/strict';
import { toCount } from '../to-count';

// A count read out of a database row: a numeric column, a `bigint` that arrives as text, a
// setting that may be absent. Every value that is not a finite number gives 0, so a caller
// compares and adds without meeting a `NaN` that every later comparison calls false.

function testAbsentValuesGiveZero() {
  assert.equal(toCount(null), 0, 'a null column counts as nothing');
  assert.equal(toCount(undefined), 0, 'an absent row counts as nothing');
}

function testNumbersAreRead() {
  assert.equal(toCount('12'), 12, 'a count that arrives as text');
  assert.equal(toCount(3.5), 3.5, 'a fraction is kept, not rounded');
  assert.equal(toCount(0), 0);
}

function testValuesThatAreNotNumbersGiveZero() {
  assert.equal(toCount('abc'), 0, 'a text that is not a number');
  assert.equal(toCount(Number.NaN), 0, 'NaN is not finite');
  assert.equal(toCount(Number.POSITIVE_INFINITY), 0, 'Infinity is not finite');
  assert.equal(toCount(Number.NEGATIVE_INFINITY), 0, '-Infinity is not finite');
  // `Number('')` is 0, so the empty text reaches the number path and stays 0.
  assert.equal(toCount(''), 0);
}

function main() {
  testAbsentValuesGiveZero();
  testNumbersAreRead();
  testValuesThatAreNotNumbersGiveZero();
  console.log('to-count.spec: ok');
}

main();