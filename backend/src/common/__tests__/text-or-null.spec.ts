import * as assert from 'node:assert/strict';
import { textOrNull } from '../text-or-null';

/**
 * `textOrNull` was defined again in each module that reads a text out of an outside payload:
 * the Netbox client and the assistant's mutation support modules carried the same body. Its
 * behaviour is pinned here, one definition for the modules that now import it.
 */
function testAbsentValuesGiveNull() {
  assert.equal(textOrNull(null), null);
  assert.equal(textOrNull(undefined), null);
}

function testBlanksGiveNull() {
  assert.equal(textOrNull(''), null, 'an empty text is absent');
  assert.equal(textOrNull('  '), null, 'a blank is absent');
  assert.equal(textOrNull('\t\n '), null, 'any whitespace only text is absent');
}

function testATextIsTrimmed() {
  assert.equal(textOrNull(' a '), 'a');
  assert.equal(textOrNull('Fromage'), 'Fromage', 'a text without a blank around it is kept');
  assert.equal(textOrNull('  T-4  '), 'T-4');
}

function testANumberIsRendered() {
  // A count or an id arrives as a number more often than as a text. `0` is a value, not an
  // absence: only a blank is one.
  assert.equal(textOrNull(0), '0');
  assert.equal(textOrNull(18), '18');
  assert.equal(textOrNull(1.5), '1.5');
}

function testAValueThatIsNeitherTextNorNumber() {
  // The body renders whatever it is given with `String`, then trims it.
  assert.equal(textOrNull([]), null, 'an empty list renders no text');
  assert.equal(textOrNull(['a']), 'a');
  assert.equal(textOrNull({}), '[object Object]');
  assert.equal(textOrNull(true), 'true');
}

function run() {
  testAbsentValuesGiveNull();
  testBlanksGiveNull();
  testATextIsTrimmed();
  testANumberIsRendered();
  testAValueThatIsNeitherTextNorNumber();
}

void run();