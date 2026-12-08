import * as assert from 'node:assert/strict';
import {
  comparableValues,
  dateMs,
  intersectValues,
  numericValue,
} from '../control-plane/agent/targeting-values';

function numericValueReadsNumbersAndCommaDecimals() {
  assert.equal(numericValue('1,5'), 1.5);
  assert.equal(numericValue('1.5'), 1.5);
  assert.equal(numericValue(' 42 '), 42);
  assert.equal(numericValue(7), 7);
  assert.equal(numericValue(''), null);
  assert.equal(numericValue('abc'), null);
  assert.equal(numericValue(null), null);
  assert.equal(numericValue(Number.NaN), null);
  assert.equal(numericValue(Number.POSITIVE_INFINITY), null);
  assert.equal(numericValue([]), null);
  assert.equal(numericValue({ relative_hours: 3 }), null);
}

function comparableValuesLowercasesAndTrims() {
  assert.deepEqual(comparableValues(' A '), ['a']);
  assert.deepEqual(comparableValues([' Down ', 'HIGH', '', '  ']), ['down', 'high']);
  assert.deepEqual(comparableValues(['A', 2]), ['a', '2']);
  assert.deepEqual(comparableValues(''), []);
  assert.deepEqual(comparableValues(null), []);
  assert.deepEqual(comparableValues([]), []);
  assert.deepEqual(comparableValues('A B'), ['a b']);
}

function dateMsReadsDatesAndIsoStrings() {
  const valid = new Date('2026-05-26T10:15:00.000Z');
  assert.equal(dateMs(valid), valid.getTime());
  assert.equal(dateMs('2026-05-26T10:15:00.000Z'), valid.getTime());
  assert.equal(dateMs('x'), null);
  assert.equal(dateMs(''), null);
  assert.equal(dateMs(new Date('not a date')), null);
  assert.equal(dateMs(null), null);
  assert.equal(dateMs(1779790500000), null);
}

function intersectValuesKeepsTheLeftOrder() {
  assert.deepEqual(intersectValues(['a', 'b', 'c'], ['c', 'a']), ['a', 'c']);
  assert.deepEqual(intersectValues(['a'], ['b']), []);
  assert.deepEqual(intersectValues([], ['a']), []);
  assert.deepEqual(intersectValues(['a'], []), []);
}

numericValueReadsNumbersAndCommaDecimals();
comparableValuesLowercasesAndTrims();
dateMsReadsDatesAndIsoStrings();
intersectValuesKeepsTheLeftOrder();