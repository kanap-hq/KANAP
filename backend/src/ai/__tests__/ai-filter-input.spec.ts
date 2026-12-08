import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { day, filterModels, finite } from '../query/ai-filter-input';

// The readers of a filter's input, shared by the vulnerabilities and the technologies queries: the
// filter models as the model sends them, a date cut to its day, a value that is a number. Each one
// refuses what it cannot read with the message the assistant shows.

function testFilterModels() {
  assert.deepEqual(filterModels(null), {});
  assert.deepEqual(filterModels(undefined), {});
  assert.deepEqual(filterModels(''), {});
  assert.deepEqual(filterModels('{"severity":{"filterType":"set"}}'), { severity: { filterType: 'set' } });
  const model = { severity: { filterType: 'set' } };
  assert.equal(filterModels(model), model);

  try {
    filterModels('{"severity":');
    assert.fail('a broken JSON string is refused');
  } catch (error) {
    assert.ok(error instanceof BadRequestException);
    assert.equal(error.message, 'filters must be valid JSON.');
  }
}

function testDay() {
  assert.equal(day('2026-03-15'), '2026-03-15');
  assert.equal(day('2026-03-15T10:30:00.000Z'), '2026-03-15');
  assert.equal(day('  2026-03-15  '), '2026-03-15');

  for (const value of ['2026-13-45x', 'not a date']) {
    try {
      day(value);
      assert.fail(`${value} is refused`);
    } catch (error) {
      assert.ok(error instanceof BadRequestException);
      assert.equal(error.message, `"${value}" is not a date (YYYY-MM-DD).`);
    }
  }
}

function testFinite() {
  assert.equal(finite('12'), 12);
  assert.equal(finite(3.5), 3.5);

  try {
    finite('abc');
    assert.fail('abc is refused');
  } catch (error) {
    assert.ok(error instanceof BadRequestException);
    assert.equal(error.message, '"abc" is not a number.');
  }
}

function run() {
  testFilterModels();
  testDay();
  testFinite();
  console.log('ai-filter-input.spec: ok');
}

run();