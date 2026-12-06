import * as assert from 'node:assert/strict';
import { evaluateLinkedValues, LinkedFieldRule, LinkedValueRule, LinkedValuesCatalog } from '../linked-values';

// The pure evaluation of linked values (`linked-values.ts`): the states, and what is neither expected
// nor reported (a disabled linked value; a target dimension disabled or not applying to the line's
// type; a linked value not applying to it). No database.

const ORDERS = 'a0000000-0000-4000-8000-000000000001';
const ACTIVITY = 'a0000000-0000-4000-8000-000000000002';
const ORDER = 'c0000000-0000-4000-8000-000000000001';
const PROJECTS = 'c0000000-0000-4000-8000-000000000002';
const OPERATIONS = 'c0000000-0000-4000-8000-000000000003';

const runBuildField: LinkedFieldRule = {
  id: 'f-run-build', field: 'run_build', axis_id: ORDERS, axis_name: 'Ordre',
  target_axis_id: null, target_axis_name: null, target_axis_applies_to: null, target_axis_active: true,
};
const activityField: LinkedFieldRule = {
  id: 'f-activity', field: 'dimension', axis_id: ORDERS, axis_name: 'Ordre',
  target_axis_id: ACTIVITY, target_axis_name: 'Activité', target_axis_applies_to: null, target_axis_active: true,
};
const runBuildValue: LinkedValueRule = {
  field_id: 'f-run-build', category_id: ORDER, category_name: 'OI-100', run_build: 'build',
  target_category_id: null, target_category_name: null, target_category_applies_to: null, target_category_active: true,
};
const activityValue: LinkedValueRule = {
  field_id: 'f-activity', category_id: ORDER, category_name: 'OI-100', run_build: null,
  target_category_id: PROJECTS, target_category_name: 'Projets', target_category_applies_to: null, target_category_active: true,
};

function catalog(overrides: { field?: Partial<LinkedFieldRule>; value?: Partial<LinkedValueRule> } = {}): LinkedValuesCatalog {
  return {
    fields: [runBuildField, { ...activityField, ...overrides.field }],
    values: [runBuildValue, { ...activityValue, ...overrides.value }],
  };
}

const states = (result: ReturnType<typeof evaluateLinkedValues>) => result.map((entry) => `${entry.field}:${entry.state}`);

function testStates() {
  const rules = catalog();
  const line = (runBuild: 'run' | 'build' | null, activity: string | null) =>
    evaluateLinkedValues(rules, { nature: 'opex', run_build: runBuild, values: { [ORDERS]: ORDER, [ACTIVITY]: activity } });
  assert.deepEqual(states(line('build', PROJECTS)), ['run_build:match', 'dimension:match']);
  assert.deepEqual(states(line(null, null)), ['run_build:empty', 'dimension:empty']);
  assert.deepEqual(states(line('run', OPERATIONS)), ['run_build:different', 'dimension:different']);
  const [entry] = line('run', OPERATIONS).slice(1);
  assert.deepEqual(
    [entry.source_axis_id, entry.source_category_id, entry.expected, entry.expected_name, entry.actual],
    [ORDERS, ORDER, PROJECTS, 'Projets', OPERATIONS],
  );
  // No value on the filling dimension, or a value without linked value: nothing expected.
  assert.deepEqual(evaluateLinkedValues(rules, { nature: 'opex', run_build: null, values: {} }), []);
  assert.deepEqual(evaluateLinkedValues(rules, { nature: 'capex', run_build: null, values: { [ORDERS]: OPERATIONS } }), []);
}

function testExclusions() {
  const line = { nature: 'capex' as const, run_build: 'run' as const, values: { [ORDERS]: ORDER, [ACTIVITY]: OPERATIONS } };
  const only = (rules: LinkedValuesCatalog) => states(evaluateLinkedValues(rules, line));
  // Each exclusion leaves out the activity field only; Run or build is still checked.
  assert.deepEqual(only(catalog({ value: { target_category_active: false } })), ['run_build:different'], 'a disabled linked value');
  assert.deepEqual(only(catalog({ field: { target_axis_active: false } })), ['run_build:different'], 'a disabled target dimension');
  assert.deepEqual(only(catalog({ field: { target_axis_applies_to: 'opex' } })), ['run_build:different'], 'a target dimension for OPEX lines');
  assert.deepEqual(only(catalog({ value: { target_category_applies_to: 'opex' } })), ['run_build:different'], 'a linked value for OPEX lines');
  // The same restrictions on the line's own type change nothing.
  assert.deepEqual(only(catalog({ field: { target_axis_applies_to: 'capex' }, value: { target_category_applies_to: 'capex' } })),
    ['run_build:different', 'dimension:different']);
}

testStates();
testExclusions();
console.log('linked-values.spec: ok');
