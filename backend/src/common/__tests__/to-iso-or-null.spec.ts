import * as assert from 'node:assert/strict';
import { toIsoOrNull } from '../to-iso-or-null';

// The end of validity of a tree node (an analytics dimension, a business process, a cost centre) is
// stored as a date or as text, and a row leaves it absent or empty. The ISO text, or `null`: a text
// that is not a date and an invalid `Date` never reach the answer as a `NaN`.

function testAbsentValuesAreNull() {
  assert.equal(toIsoOrNull(null), null);
  // The guard reads `== null`, so a column the driver leaves absent reads as `null` too. The
  // parameter type is the one of the three trees, so `undefined` reaches it through a cast.
  assert.equal(toIsoOrNull(undefined as unknown as Date), null, 'an absent column reads as null');
  assert.equal(toIsoOrNull(''), null, 'an empty column reads as null');
}

function testADateGivesItsIsoText() {
  assert.equal(toIsoOrNull(new Date('2026-01-02T03:04:05.000Z')), '2026-01-02T03:04:05.000Z');
  // A `Date` is not read as text again: the instant it holds is the one rendered.
  assert.equal(toIsoOrNull(new Date(Date.UTC(2026, 0, 2, 3, 4, 5))), '2026-01-02T03:04:05.000Z');
}

function testTextGivesItsIsoText() {
  assert.equal(toIsoOrNull('2026-01-02T03:04:05Z'), '2026-01-02T03:04:05.000Z');
}

function testWhatIsNotADateIsNull() {
  assert.equal(toIsoOrNull('not a date'), null);
  assert.equal(toIsoOrNull(new Date(NaN)), null);
}

function main() {
  testAbsentValuesAreNull();
  testADateGivesItsIsoText();
  testTextGivesItsIsoText();
  testWhatIsNotADateIsNull();
  console.log('to-iso-or-null.spec: ok');
}

main();