import * as assert from 'node:assert/strict';
import { parseFilters } from '../parse-filters';

/**
 * The filter values of a list reach the service as a JSON string from the query string or as an
 * object already parsed by the body parser. `parseFilters` was redefined inside four
 * `listFilterValues` before moving here, and the body is kept as it was: an unparsable text, an
 * empty one and a value that is not an object all give no filter, and an object gives a copy the
 * caller may drop a key from.
 */
function testEmptyValuesGiveNoFilter() {
  assert.deepEqual(parseFilters(undefined), {});
  assert.deepEqual(parseFilters(''), {});
}

function testJsonTextGivesTheObjectItHolds() {
  assert.deepEqual(parseFilters('{"a":1}'), { a: 1 });
}

function testBrokenJsonGivesNoFilter() {
  assert.deepEqual(parseFilters('{oops'), {});
}

function testAnObjectIsCopiedNotShared() {
  const filters = { a: 1 };
  const parsed = parseFilters(filters);
  assert.deepEqual(parsed, filters);
  assert.notEqual(parsed, filters, 'the caller drops a key from its copy');
}

function testAValueThatIsNotAnObjectGivesNoFilter() {
  assert.deepEqual(parseFilters(5), {});
}

function run() {
  testEmptyValuesGiveNoFilter();
  testJsonTextGivesTheObjectItHolds();
  testBrokenJsonGivesNoFilter();
  testAnObjectIsCopiedNotShared();
  testAValueThatIsNotAnObjectGivesNoFilter();
}

void run();