import * as assert from 'node:assert/strict';
import { recordHistoryEntry } from '../record-history.inventory';
import type { FamilyKey } from '../record-history/families';
import {
  presentItem,
  type AuditRow,
  type PageContext,
} from '../record-history/presenters';

// The history presenter of a budget line (issue 1150): a version is named by its year, and the
// dimensions of a creation carry no before. No database: the page context is given.

const LINE = 'aaaaaaaa-1111-4111-8111-111111111111';
const VERSION = 'bbbbbbbb-2222-4222-8222-222222222222';
const AXIS = 'cccccccc-3333-4333-8333-333333333333';
const CLOUD = 'dddddddd-4444-4444-8444-444444444444';
const ON_PREMISE = 'eeeeeeee-5555-4555-8555-555555555555';

function row(overrides: Partial<AuditRow>): AuditRow {
  return {
    id: 'audit-1',
    table_name: 'spend_versions',
    record_id: VERSION,
    action: 'create',
    before_json: null,
    after_json: null,
    user_id: null,
    source: 'system',
    created_at: '2026-10-15T12:34:00.000Z',
    created_at_text: '2026-10-15T12:34:00.000Z',
    ...overrides,
  };
}

function context(versions: PageContext['versions'] = new Map()): PageContext {
  return {
    entry: recordHistoryEntry('spend_items')!,
    recordId: LINE,
    users: new Map(),
    versions,
    references: new Map(),
    deleted: new Map(),
    readable: {} as Record<FamilyKey, boolean>,
    dimensions: new Map([[AXIS, 'Cost pool']]),
    categories: new Map([[CLOUD, 'Cloud'], [ON_PREMISE, 'On premise']]),
    entityLabels: new Map(),
  };
}

/** A container of an application is named by its image and its tag: two tags of one image are two lines. */
{
  const page = { ...context(), entry: recordHistoryEntry('applications')! };
  const image = { application_id: LINE, name: 'registry.example.test/app/postgres', version: '15' };
  const shown = (action: AuditRow['action'], before: unknown, after: unknown) => JSON.stringify(presentItem(row({ table_name: 'application_sboms', action, before_json: before, after_json: after } as Partial<AuditRow>), page.entry, page));
  assert.match(shown('create', null, image), /"registry\.example\.test\/app\/postgres:15"/);
  assert.match(shown('delete', image, null), /"registry\.example\.test\/app\/postgres:15"/);
  assert.match(shown('update', image, { ...image, version: '15.10' }), /"registry\.example\.test\/app\/postgres:15\.10"/);
  assert.match(shown('create', null, { ...image, version: null }), /"registry\.example\.test\/app\/postgres"/);
}

/** A vulnerability the matching puts back to review says which version did it. */
function testVulnerabilityBackToReview() {
  const back = (versions: unknown) => presentItem(row({
    table_name: 'technology_vulnerabilities',
    action: 'update',
    before_json: { cve_id: 'CVE-2026-1234', state: 'handled', note: 'Patched' },
    after_json: { cve_id: 'CVE-2026-1234', state: 'to_review', note: 'Patched', newly_concerned_versions: versions },
  }), recordHistoryEntry('technologies')!, context()).changes;
  const state = { field: 'vulnerability_state', before: 'handled', after: 'to_review' };
  assert.deepEqual(back(['13.2.3', '13.2.4']), [state, { field: 'newly_concerned_versions', after: ['13.2.3', '13.2.4'] }]);
  // A link without a number on a row without a version has no name to give.
  assert.deepEqual(back(['13.2.3', null]), [state, { field: 'newly_concerned_versions', after: ['13.2.3'] }]);
  assert.deepEqual(back([null]), [state]);
  assert.deepEqual(back(undefined), [state]);
}

function testVersionYear() {
  const loaded = new Map([[VERSION, { name: 'Y2027', year: 2027 }]]);
  const created = presentItem(row({
    after_json: { version_name: 'Y2027', budget_year: 2027 },
  }), recordHistoryEntry('spend_items')!, context(loaded));
  assert.equal(created.subject.kind, 'version');
  assert.equal(created.subject.label, '2027', 'the stored name Y2027 is not the label');
  assert.deepEqual(created.changes, [], 'a creation stays a title');

  const updated = presentItem(row({
    action: 'update',
    before_json: { version_name: 'Custom name', input_grain: 'monthly' },
    after_json: { version_name: 'Custom name', input_grain: 'annual' },
  }), recordHistoryEntry('spend_items')!, context(loaded));
  assert.equal(updated.subject.label, '2027', 'an update uses the year loaded with the version');

  const deleted = presentItem(row({
    action: 'delete',
    before_json: { version_name: 'Y2027', budget_year: '2027' },
    after_json: null,
  }), recordHistoryEntry('spend_items')!, context());
  assert.equal(deleted.subject.label, '2027', 'a deleted version keeps the year from its payload');

  const unnamed = presentItem(row({
    after_json: { version_name: 'Y2027' },
  }), recordHistoryEntry('spend_items')!, context());
  assert.equal(unnamed.subject.label, undefined, 'without a year the stored name is not shown');

  for (const table of ['spend_allocations', 'spend_amounts']) {
    const child = presentItem(row({ table_name: table, action: 'update' }), recordHistoryEntry('spend_items')!, context(loaded));
    assert.equal(child.subject.label, '2027', `${table}: named by the year too`);
  }
  console.log('  a version is named by its year: OK');
}

function testDimensionCreation() {
  const entry = recordHistoryEntry('spend_items')!;
  const created = presentItem(row({
    table_name: 'spend_items',
    record_id: LINE,
    action: 'create',
    after_json: { analytics_values: { [AXIS]: CLOUD }, product_name: 'Main line' },
  }), entry, context());
  const dimension = created.changes.find((change) => change.field === 'dimension');
  assert.ok(dimension, 'the creation names the dimension');
  assert.equal(Object.prototype.hasOwnProperty.call(dimension, 'before'), false, 'a creation has no before');
  assert.equal(dimension.dimension, 'Cost pool');
  assert.equal(dimension.after, 'Cloud');

  const updated = presentItem(row({
    table_name: 'spend_items',
    record_id: LINE,
    action: 'update',
    before_json: { analytics_values: { [AXIS]: CLOUD } },
    after_json: { analytics_values: { [AXIS]: ON_PREMISE } },
  }), entry, context());
  const changed = updated.changes.find((change) => change.field === 'dimension');
  assert.ok(changed, 'an update names the dimension');
  assert.equal(changed.before, 'Cloud');
  assert.equal(changed.after, 'On premise');
  console.log('  a creation names a dimension without a before: OK');
}

// H1 (26.12.1): a budget input names what changed in its costed lines, read from the JSON of the
// audit row at display time, so the entries written before the change read the same way.

const FRANCE = 'f1f1f1f1-1111-4111-8111-111111111111';
const GERMANY = 'f2f2f2f2-2222-4222-8222-222222222222';
const ROUND = 'a0a0a0a0-0000-4000-8000-000000000000';

/** A stored costed line as `readLines` returns it and the audit row carries it. */
function calcLine(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '00000000-0000-4000-8000-00000000000' + String(Math.floor(Math.random() * 10)),
    sort: 1,
    label: 'Consultant',
    quantity_unit: 'people',
    quantity: '1',
    unit_price: '400',
    price_basis: 'per_day',
    frequency: 'per_month',
    days_per_month: null,
    period_start: '2026-02-01',
    period_end: '2026-10-30',
    working_day_profile_id: FRANCE,
    working_day_profile_code: 'FR',
    working_day_profile_name: 'France',
    ...overrides,
  };
}

/** A line's calculation as `linesCalculation` stores it: the calendar's twelve days of the year. */
function calculatedLine(days: string[] | null, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const { id: _id, sort: _sort, working_day_profile_code: _code, working_day_profile_name: _name, ...line } = calcLine();
  return {
    ...line,
    working_day_profile_code: 'FR',
    working_day_profile_name: 'France',
    active_months: [2, 3, 4, 5, 6, 7, 8, 9, 10],
    day_counts: days,
    total_days: null,
    month_amounts: [],
    fte_months: [],
    fte: '0.75',
    fte_period: '1',
    total: '60000.00',
    ...overrides,
  };
}

/** The stored round input row as `saveRoundInput` audits it (`RETURNING` of its columns). */
function storedRound(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ROUND,
    tenant_id: 'eeeeeeee-0000-4000-8000-000000000000',
    version_id: VERSION,
    measure: 'planned',
    period_start: '2026-02-01',
    period_end: '2026-10-31',
    method: 'computed',
    spread_profile_name: null,
    last_calculation: { kind: 'computed', total: '60000.00', lines: [] },
    fte: '0.75',
    created_at: '2026-10-01T10:00:00.000Z',
    updated_at: '2026-10-01T10:00:00.000Z',
    updated_by: null,
    ...overrides,
  };
}

/** The audit row of a lines write, in the shape the writer uses today: `{ ...stored, lines }` on both sides. */
function linesRow(beforeLines: unknown[], afterLines: unknown[], overrides: Partial<AuditRow> = {}): AuditRow {
  return row({
    table_name: 'spend_round_inputs',
    record_id: ROUND,
    action: 'update',
    before_json: { ...storedRound(), lines: beforeLines },
    after_json: { ...storedRound({ updated_at: '2026-10-02T10:00:00.000Z' }), lines: afterLines },
    ...overrides,
  });
}

function calcChanges(item: ReturnType<typeof presentItem>) {
  return item.changes.filter((change) => change.field.startsWith('line_') || change.field === 'calendar_days');
}

function testCalcLineProperties() {
  const entry = recordHistoryEntry('spend_items')!;
  const calendar = presentItem(linesRow(
    [calcLine()],
    [calcLine({ working_day_profile_id: GERMANY, working_day_profile_code: 'DE', working_day_profile_name: 'Germany' })],
  ), entry, context());
  assert.equal(calendar.subject.kind, 'round_input');
  assert.deepEqual(calcChanges(calendar), [
    { field: 'line_calendar', line: 'Consultant', lineNumber: 1, before: 'France', after: 'Germany' },
  ], 'a calendar change names the line and both calendars');

  const none = presentItem(linesRow(
    [calcLine({ quantity_unit: 'pieces', price_basis: 'per_piece', working_day_profile_id: null, working_day_profile_code: null, working_day_profile_name: null })],
    [calcLine()],
  ), entry, context());
  const noneCalendar = calcChanges(none).find((change) => change.field === 'line_calendar');
  assert.ok(noneCalendar, 'a calendar set on a line without one is a change');
  assert.equal(noneCalendar.before, null, 'no calendar before is null, which the screen says in words');

  const every = presentItem(linesRow(
    [calcLine()],
    [calcLine({
      quantity: '2', unit_price: '450.5', price_basis: 'per_month', days_per_month: '5',
      period_start: '2026-03-01', period_end: '2026-12-31',
    })],
  ), entry, context());
  assert.deepEqual(calcChanges(every), [
    { field: 'line_quantity', line: 'Consultant', lineNumber: 1, before: '1', after: '2' },
    { field: 'line_unit_price', line: 'Consultant', lineNumber: 1, before: '400', after: '450.5' },
    { field: 'line_price_basis', line: 'Consultant', lineNumber: 1, before: 'per_day', after: 'per_month' },
    { field: 'line_days_per_month', line: 'Consultant', lineNumber: 1, before: null, after: '5' },
    {
      field: 'line_period', line: 'Consultant', lineNumber: 1,
      before: { start: '2026-02-01', end: '2026-10-30' }, after: { start: '2026-03-01', end: '2026-12-31' },
    },
  ], 'one change per property, in a fixed order');

  const units = presentItem(linesRow(
    [calcLine({ quantity_unit: 'pieces', price_basis: 'per_piece', frequency: 'per_month', working_day_profile_id: null })],
    [calcLine({ quantity_unit: 'pieces', price_basis: 'per_piece', frequency: 'once', working_day_profile_id: null })],
  ), entry, context());
  assert.deepEqual(calcChanges(units).map((change) => [change.field, change.before, change.after]), [
    ['line_frequency', 'per_month', 'once'],
  ]);
  const unit = presentItem(linesRow(
    [calcLine({ quantity_unit: 'days' })],
    [calcLine({ quantity_unit: 'people' })],
  ), entry, context());
  assert.deepEqual(calcChanges(unit).map((change) => [change.field, change.before, change.after]), [['line_unit', 'days', 'people']]);

  const equalDecimals = presentItem(linesRow([calcLine({ quantity: '1.000' })], [calcLine({ quantity: '1' })]), entry, context());
  assert.deepEqual(calcChanges(equalDecimals), [], 'the same decimal written two ways is no change');
  console.log('  a costed line change names each property that moved: OK');
}

function testCalcLinePairing() {
  const entry = recordHistoryEntry('spend_items')!;
  // By description: the lines swapped places, the one whose price moved is named by its new place.
  const swapped = presentItem(linesRow(
    [calcLine({ label: 'Architect' }), calcLine({ label: 'Developer', sort: 2 })],
    [calcLine({ label: 'Developer', unit_price: '500' }), calcLine({ label: 'Architect', sort: 2 })],
  ), entry, context());
  assert.deepEqual(calcChanges(swapped), [
    { field: 'line_unit_price', line: 'Developer', lineNumber: 1, before: '400', after: '500' },
  ], 'paired by description, never by place, when the description is unique');
  assert.ok(swapped.changes.some((change) => change.field === 'lines' && change.changed), 'the new order still reads as today');

  // By rank: two lines share a description, two have none.
  const twins = presentItem(linesRow(
    [calcLine({ label: 'Developer' }), calcLine({ label: 'Developer', sort: 2 })],
    [calcLine({ label: 'Developer' }), calcLine({ label: 'Developer', sort: 2, quantity: '3' })],
  ), entry, context());
  assert.deepEqual(calcChanges(twins), [
    { field: 'line_quantity', line: 'Developer', lineNumber: 2, before: '1', after: '3' },
  ], 'a shared description pairs the lines by their rank');
  const blank = presentItem(linesRow(
    [calcLine({ label: '' }), calcLine({ label: '', sort: 2 })],
    [calcLine({ label: '', working_day_profile_id: GERMANY, working_day_profile_name: 'Germany' }), calcLine({ label: '', sort: 2 })],
  ), entry, context());
  assert.deepEqual(calcChanges(blank), [
    { field: 'line_calendar', lineNumber: 1, before: 'France', after: 'Germany' },
  ], 'a line without a description is named by its place');

  // Added and removed lines read as today, with no property change.
  const added = presentItem(linesRow([calcLine({ label: 'A' })], [calcLine({ label: 'A' }), calcLine({ label: 'B', sort: 2 })]), entry, context());
  assert.deepEqual(added.changes, [{ field: 'line', event: 'added', after: 'B' }]);
  const removed = presentItem(linesRow([calcLine({ label: 'A' }), calcLine({ label: 'B', sort: 2 })], [calcLine({ label: 'A' })]), entry, context());
  assert.deepEqual(removed.changes, [{ field: 'line', event: 'removed', before: 'B' }]);
  console.log('  lines paired by unique description, else by rank; added and removed lines unchanged: OK');
}

// A renamed row of the grid: the audit row holds no key that survives a save (a new `id` each
// time), so a rename is read only when a removed and an added line at the same place differ, the
// description aside, by at most the quantity or the unit price.
function testCalcLineRename() {
  const entry = recordHistoryEntry('spend_items')!;
  const renamed = presentItem(linesRow(
    [calcLine({ label: 'Consultant' })],
    [calcLine({ label: 'Senior consultant' })],
  ), entry, context());
  assert.deepEqual(renamed.changes, [
    { field: 'description', line: 'Senior consultant', lineNumber: 1, before: 'Consultant', after: 'Senior consultant' },
  ], 'a renamed line is one changed line: nothing added, removed or redistributed');

  for (const [key, field, before, after] of [
    ['unit_price', 'line_unit_price', '400', '450'],
    ['quantity', 'line_quantity', '1', '2'],
  ]) {
    const moved = presentItem(linesRow(
      [calcLine({ label: 'Architect' }), calcLine({ label: 'Consultant', sort: 2 })],
      [calcLine({ label: 'Architect' }), calcLine({ label: 'Senior consultant', sort: 2, [key]: after })],
    ), entry, context());
    assert.deepEqual(moved.changes, [
      { field: 'description', line: 'Senior consultant', lineNumber: 2, before: 'Consultant', after: 'Senior consultant' },
      { field, line: 'Senior consultant', lineNumber: 2, before, after },
    ], `a rename with a changed ${key} is one changed line`);
  }

  const appended = presentItem(linesRow(
    [calcLine({ label: 'Consultant' })],
    [calcLine({ label: 'Senior consultant' }), calcLine({ label: 'Tester', sort: 2 })],
  ), entry, context());
  assert.deepEqual(appended.changes, [
    { field: 'line', event: 'added', after: 'Tester' },
    { field: 'description', line: 'Senior consultant', lineNumber: 1, before: 'Consultant', after: 'Senior consultant' },
  ], 'a rename beside an added line');

  const replaced = (next: Record<string, unknown>) => presentItem(linesRow(
    [calcLine({ label: 'Architect' }), calcLine({ label: 'Developer', sort: 2 })],
    [calcLine({ label: 'Architect' }), calcLine({ sort: 2, ...next })],
  ), entry, context()).changes;
  const twoEvents = [
    { field: 'line', event: 'added', after: 'Tester' },
    { field: 'line', event: 'removed', before: 'Developer' },
  ];
  assert.deepEqual(replaced({ label: 'Tester', quantity: '2', unit_price: '350' }), twoEvents,
    'quantity and price both differ: a removal and an addition');
  assert.deepEqual(replaced({ label: 'Tester', period_end: '2026-12-31' }), twoEvents,
    'another period: a removal and an addition');

  const elsewhere = presentItem(linesRow(
    [calcLine({ label: 'Developer' }), calcLine({ label: 'Architect', sort: 2 })],
    [calcLine({ label: 'Architect' }), calcLine({ label: 'Tester', sort: 2 })],
  ), entry, context());
  assert.deepEqual(elsewhere.changes.filter((change) => change.field !== 'lines'), [
    { field: 'line', event: 'added', after: 'Tester' },
    { field: 'line', event: 'removed', before: 'Developer' },
  ], 'the same values at another place: a removal and an addition');
  console.log('  a renamed line reads as one changed line; a removal and an addition stay two: OK');
}

// The reference of a record is never a change: old audit rows of a CAPEX line carry the number it
// had before the lines took one numbering.
function testBusinessReference() {
  for (const [table, label] of [['spend_items', 'spend_items'], ['spend_items', 'capex_items'], ['technologies', 'technologies']]) {
    const entry = recordHistoryEntry(table)!;
    const item = presentItem(row({
      table_name: label,
      record_id: LINE,
      action: 'update',
      before_json: { item_number: 136, notes: 'Old' },
      after_json: { item_number: 16, notes: 'New' },
    }), entry, { ...context(), entry });
    assert.deepEqual(item.changes, [{ field: 'notes', before: 'Old', after: 'New' }], `${label}: no reference change`);
  }
  console.log('  a record\'s reference is never a change: OK');
}

function testCalendarDaysRecomputed() {
  const entry = recordHistoryEntry('spend_items')!;
  const before = ['18', '18', '20', '20', '15', '20', '15', '16', '20', '19', '18', '19'];
  const after = ['18', '18', '20', '20', '15', '20', '15', '16', '20', '19', '18', '18'];
  const pieces = calculatedLine(null, { label: 'Licences', quantity_unit: 'pieces', price_basis: 'per_piece', working_day_profile_id: null });
  // "Use the lines again" after a calendar edit: the lines are the same, so the row carries none;
  // the calculation carries the calendar's days of the year.
  const recomputed = presentItem(row({
    table_name: 'spend_round_inputs',
    record_id: ROUND,
    action: 'update',
    before_json: storedRound({ last_calculation: { kind: 'computed', total: '60000.00', lines: [calculatedLine(before), pieces] } }),
    after_json: storedRound({ last_calculation: { kind: 'computed', total: '59600.00', lines: [calculatedLine(after), pieces] } }),
  }), entry, context());
  assert.deepEqual(recomputed.changes, [
    { field: 'calendar_days', calendar: 'France', year: 2026, before: '218', after: '217' },
  ], 'the calendar\'s working days of the year, before and after');

  // A spread keeps the result of the lines: the same days read no change.
  const spread = presentItem(row({
    table_name: 'spend_round_inputs',
    record_id: ROUND,
    action: 'update',
    before_json: storedRound({ last_calculation: { kind: 'computed', total: '60000.00', lines: [calculatedLine(before)] } }),
    after_json: storedRound({
      method: 'spread', spread_profile_name: 'flat',
      last_calculation: { kind: 'annual', total: '60000.00', profile: 'flat', active_months: [], weights: [], lines_result: { lines: [calculatedLine(before)] } },
    }),
  }), entry, context());
  assert.deepEqual(spread.changes.map((change) => change.field), ['method', 'spread_profile_name'], 'a column made a spread reads as today');
  console.log('  lines used again after a calendar edit: the days of the year per calendar: OK');
}

function testColumnCopyCalendarIssues() {
  const entry = recordHistoryEntry('spend_items')!;
  const copied = presentItem(row({
    table_name: 'spend_items',
    record_id: LINE,
    action: 'update',
    before_json: { planned: 1000 },
    after_json: {
      planned: 1200, operation: 'budget_column_copy', sourceYear: 2026, sourceColumn: 'planned', destinationYear: 2027,
      destinationColumn: 'planned', percentageIncrease: '0', from_lines: true,
      calendar_issues: [
        { line: 'Consultant', lineNumber: 1, calendar: 'France', kind: 'fallback', fallback: 'France standard' },
        { line: 'Line 2', lineNumber: 2, calendar: 'Old', kind: 'disabled' },
      ],
    },
  }), entry, context());
  assert.deepEqual(copied.changes, [
    { field: 'planned', before: 1000, after: 1200, year: 2027, sourceYear: 2026, sourceColumn: 'planned', percentageIncrease: '0' },
    { field: 'line_calendar_replaced', line: 'Consultant', lineNumber: 1, year: 2027, before: 'France', after: 'France standard' },
    { field: 'line_calendar_disabled', lineNumber: 2, after: 'Old' },
  ], 'the copy says which calendar replaced which, the server\'s "Line 2" read as a place');
  const reference = presentItem(row({
    table_name: 'capex_items',
    record_id: LINE,
    action: 'update',
    before_json: { planned: 0 },
    after_json: {
      planned: 500, operation: 'budget_column_copy', sourceYear: 2026, sourceColumn: 'planned', destinationYear: 2027,
      destinationColumn: 'planned', percentageIncrease: '0',
      calendar_issues: [{ line: 'Consultant', lineNumber: 1, calendar: 'France', kind: 'missing' }],
    },
  }), entry, context());
  assert.deepEqual(reference.changes.slice(1), [
    { field: 'line_calendar_missing', line: 'Consultant', lineNumber: 1, year: 2027, before: 'France' },
  ], 'a CAPEX line copied the old way says which calendar had no days');
  console.log('  a column copy names the calendars it replaced: OK');
}

function testRestoreAndCapex() {
  const entry = recordHistoryEntry('spend_items')!;
  const restored = presentItem(linesRow([calcLine({ quantity: '2' })], [calcLine()], { action: 'restored' }), entry, context());
  assert.equal(restored.action, 'restored');
  assert.deepEqual(calcChanges(restored), [
    { field: 'line_quantity', line: 'Consultant', lineNumber: 1, before: '2', after: '1' },
  ], 'a restored column reads its lines the same way');
  const capex = presentItem(linesRow(
    [calcLine()],
    [calcLine({ working_day_profile_id: GERMANY, working_day_profile_name: 'Germany' })],
    { table_name: 'capex_round_inputs' },
  ), entry, context());
  assert.equal(capex.subject.kind, 'round_input');
  assert.deepEqual(calcChanges(capex).map((change) => [change.field, change.before, change.after]), [['line_calendar', 'France', 'Germany']]);
  console.log('  a restore and a CAPEX line read the same: OK');
}

function testEntryWrittenBeforeTheFix() {
  // The JSON of an audit row as `saveRoundInput` writes it on main before this change, verbatim.
  const entry = recordHistoryEntry('spend_items')!;
  const stored = {
    id: ROUND, tenant_id: 'eeeeeeee-0000-4000-8000-000000000000', version_id: VERSION, measure: 'planned',
    period_start: '2026-02-01', period_end: '2026-10-31', method: 'computed', spread_profile_name: null,
    last_calculation: { kind: 'computed', total: '60000.00', fte: '0.75', fte_period: '1', month_amounts: [], fte_months: [], active_months: [2, 3, 4, 5, 6, 7, 8, 9, 10], lines: [] },
    fte: '0.75', created_at: '2026-10-01T10:00:00.000Z', updated_at: '2026-10-01T10:00:00.000Z', updated_by: null,
  };
  const line = {
    id: '11111111-0000-4000-8000-000000000001', sort: 1, label: 'Consultant', quantity_unit: 'people', quantity: '1', unit_price: '400',
    price_basis: 'per_day', frequency: 'per_month', days_per_month: null, period_start: '2026-02-01', period_end: '2026-10-30',
    working_day_profile_id: FRANCE, working_day_profile_code: 'FR', working_day_profile_name: 'France',
  };
  const old = presentItem(row({
    table_name: 'spend_round_inputs', record_id: ROUND, action: 'update',
    before_json: { ...stored, lines: [line] },
    after_json: {
      ...stored, updated_at: '2026-10-02T10:00:00.000Z',
      lines: [{ ...line, id: '11111111-0000-4000-8000-000000000002', working_day_profile_id: GERMANY, working_day_profile_code: 'DE', working_day_profile_name: 'Germany' }],
    },
  }), entry, context());
  assert.deepEqual(old.changes, [
    { field: 'line_calendar', line: 'Consultant', lineNumber: 1, before: 'France', after: 'Germany' },
  ], 'an entry written before the change shows its cause');
  console.log('  an entry written before the change shows its cause: OK');
}

function testFteFromNoneToZero() {
  const entry = recordHistoryEntry('spend_items')!;
  const pieces = calcLine({ quantity_unit: 'pieces', price_basis: 'per_unit', frequency: 'once', working_day_profile_id: null, working_day_profile_code: null, working_day_profile_name: null });
  const fte = (item: ReturnType<typeof presentItem>) => item.changes.filter((change) => change.field === 'fte');
  for (const table of ['spend_round_inputs', 'capex_round_inputs']) {
    const toLines = presentItem(row({
      table_name: table, record_id: ROUND, action: 'update',
      before_json: { ...storedRound({ fte: null, method: 'manual' }), lines: [] },
      after_json: { ...storedRound({ fte: '0', updated_at: '2026-10-02T10:00:00.000Z' }), lines: [pieces] },
    }), entry, context());
    assert.deepEqual(fte(toLines), [], `${table}: no FTE change from none to zero (lines without people)`);
    assert.ok(toLines.changes.some((change) => change.field === 'method'), `${table}: the other changes of the entry stay`);
    const back = presentItem(row({
      table_name: table, record_id: ROUND, action: 'update',
      before_json: { ...storedRound({ fte: '0.00' }), lines: [pieces] },
      after_json: { ...storedRound({ fte: null, updated_at: '2026-10-02T10:00:00.000Z' }), lines: [] },
    }), entry, context());
    assert.deepEqual(fte(back), [], `${table}: no FTE change from zero to none`);
    const created = presentItem(row({
      table_name: table, record_id: ROUND, action: 'create',
      before_json: null,
      after_json: { ...storedRound({ fte: '0' }), lines: [pieces] },
    }), entry, context());
    assert.deepEqual(fte(created), [], `${table}: a creation with zero FTE names no FTE`);
  }
  const people = presentItem(linesRow([], [calcLine()], {
    before_json: { ...storedRound({ fte: null }), lines: [] },
  }), entry, context());
  assert.deepEqual(fte(people), [{ field: 'fte', before: null, after: '0.75' }], 'an FTE that becomes non-zero shows');
  const gone = presentItem(linesRow([calcLine()], [pieces], {
    after_json: { ...storedRound({ fte: '0', updated_at: '2026-10-02T10:00:00.000Z' }), lines: [pieces] },
  }), entry, context());
  assert.deepEqual(fte(gone), [{ field: 'fte', before: '0.75', after: '0' }], 'an FTE that comes back to zero shows');
  console.log('  an FTE from none to zero, or back, is no change: OK');
}

/**
 * A person's and a role's entries: the roles by id with the name stored then, the main role only
 * among several roles, the data access by node, a role's rights at the level the roles screen reads,
 * and a writer that names a few fields of the person.
 */
function testPeopleAndRoles() {
  const PERSON = 'ffffffff-6666-4666-8666-666666666666';
  const A = { id: '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Budget Reader' };
  const B = { id: '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Tasks Member' };
  const users = recordHistoryEntry('users')!;
  const people = { ...context(), entry: users, recordId: PERSON };
  const changes = (table: string, before: unknown, after: unknown, action = 'update', entry = users, ctx = people) =>
    presentItem(row({ table_name: table, record_id: PERSON, action, before_json: before, after_json: after }), entry, ctx).changes;

  // A role renamed since is the same role: no line; a single role replaced names no main role.
  assert.deepEqual(changes('user_roles', { roles: [A] }, { roles: [{ ...A, name: 'Budget readers' }] }), []);
  assert.deepEqual(changes('user_roles', { roles: [A], primary_role: A.name }, { roles: [B], primary_role: B.name }), [
    { field: 'role', event: 'added', after: 'Tasks Member' },
    { field: 'role', event: 'removed', before: 'Budget Reader' },
  ]);
  // The main role is the person's own `role_id`: a roles entry that names it makes no second line.
  assert.deepEqual(changes('user_roles', { roles: [A], primary_role: A.name }, { roles: [A, B], primary_role: B.name }), [
    { field: 'role', event: 'added', after: 'Tasks Member' },
  ]);
  const ROLE_RECORD_A = { id: A.id, label: 'Budget Reader' };
  const ROLE_RECORD_B = { id: B.id, label: 'Tasks Member' };
  const named = {
    ...people,
    readable: { role: true } as Record<FamilyKey, boolean>,
    references: new Map([['role' as FamilyKey, new Map([[A.id, ROLE_RECORD_A], [B.id, ROLE_RECORD_B]])]]),
  };
  assert.deepEqual(changes('users', { role_id: A.id }, { role_id: B.id }, 'update', users, named), [
    { field: 'primary_role', before: { kind: 'role', ...ROLE_RECORD_A }, after: { kind: 'role', ...ROLE_RECORD_B } },
  ], 'the main role of the person, by the role it names');
  assert.deepEqual(changes('users', null, { email: 'ada@example.invalid', role_id: A.id }, 'create', users, named), [
    { field: 'email', after: 'ada@example.invalid' },
    { field: 'primary_role', after: { kind: 'role', ...ROLE_RECORD_A } },
  ], 'a creation names the role it gives');
  // The data access: back to all data, the "everything" node named by its type.
  assert.deepEqual(changes('user_data_access', { mode: 'limited', nodes: [{ type: 'all', name: null, access: 'read' }] }, { mode: 'all', nodes: [] }), [
    { field: 'data_access_mode', before: 'limited', after: 'all' },
    { field: 'data_access_node', event: 'removed', node: { type: 'all', name: null }, access: 'read' },
  ]);
  // A person created by the Microsoft sign-in: the account type and the address, never the identifier.
  assert.deepEqual(changes('users', null, { external_auth_provider: 'entra', external_subject: 'oid-x', email: 'ada@example.invalid' }), [
    { field: 'external_auth_provider', after: 'entra' },
    { field: 'email', after: 'ada@example.invalid' },
  ]);

  const roles = recordHistoryEntry('roles')!;
  const roleCtx = { ...context(), entry: roles, recordId: PERSON };
  // Levels stored before the two-level rights read as the roles screen reads them: no change.
  assert.deepEqual(changes('roles', { role_name: 'R', permissions: { knowledge: 'contributor', organization: 'member' } }, { role_name: 'R', permissions: { knowledge: 'reader', organization: 'reader' } }, 'update', roles, roleCtx), []);
  // The two rights of before the budget right fold on it at the higher level, whatever their order,
  // as the rights service reads them.
  assert.deepEqual(changes('roles', { role_name: 'R', permissions: { budget: 'reader' } }, { role_name: 'R', permissions: { opex: 'admin', capex: 'reader' } }, 'update', roles, roleCtx), [
    { field: 'permission', resource: 'budget', before: 'reader', after: 'admin' },
  ]);
  assert.deepEqual(changes('roles', { role_name: 'R', permissions: { capex: 'member', opex: 'reader' } }, { role_name: 'R', permissions: { budget: 'member' } }, 'update', roles, roleCtx), []);
  // A rename writes no rights: none is removed.
  assert.deepEqual(changes('roles', { role_name: 'R', role_description: null }, { role_name: 'S', role_description: null }, 'update', roles, roleCtx), [
    { field: 'role_name', before: 'R', after: 'S' },
  ]);
  // A deletion is the entry itself.
  assert.deepEqual(changes('roles', { role_name: 'S', permissions: { budget: 'reader' } }, null, 'delete', roles, roleCtx), [
    { field: 'role_name', before: 'S' },
  ]);
  console.log('  a person\'s roles, main role and data access, a role\'s rights and a Microsoft creation: OK');
}

/** A write that stores the twelve months for one changed names the month changed, beside the totals of the year. */
function testAmountMonths() {
  const months = (january: string, other: string) => Array.from({ length: 12 }, (_, i) => (
    { period: `2027-${String(i + 1).padStart(2, '0')}-01`, planned: i === 0 ? january : other }
  ));
  const planned = (before: unknown, after: unknown) => presentItem(
    row({ table_name: 'spend_amounts', action: 'update', before_json: before, after_json: after }), recordHistoryEntry('spend_items')!, context(new Map([[VERSION, { name: 'Y2027', year: 2027 }]]) as any),
  ).changes.filter((change) => change.field === 'planned')
    .map(({ before: from, after: to, months: named, wholeYear, monthlyOnly }) => ({ from, to, named, wholeYear, monthlyOnly }));
  const none = { wholeYear: undefined, monthlyOnly: undefined };
  // 12 x 100 once, on 1 January.
  assert.deepEqual(planned([], months('1200.00', '0.00')), [{ from: '0.00', to: '1200.00', named: ['2027-01'], ...none }]);
  assert.deepEqual(planned(months('0', '0'), months('1200', '0')), [{ from: '0.00', to: '1200.00', named: ['2027-01'], ...none }]);
  // The other months keep their amounts: they count in the totals of the year and are not named.
  assert.deepEqual(planned(months('100', '100'), months('250', '100')), [{ from: '1200.00', to: '1350.00', named: ['2027-01'], ...none }]);
  // Every month changed: the whole year. Nothing changed: no entry.
  const whole = planned(months('0', '0'), months('100', '100'));
  assert.deepEqual([whole.length, whole[0]?.to, whole[0]?.wholeYear], [1, '1200.00', true]);
  assert.deepEqual(planned(months('100', '100'), months('100', '100')), []);
  // Moved from one month to another at the same total.
  const [moved] = planned([{ period: '2027-01-01', planned: '100' }, { period: '2027-02-01', planned: '0' }, { period: '2027-03-01', planned: '5' }],
    [{ period: '2027-01-01', planned: '0' }, { period: '2027-02-01', planned: '100' }, { period: '2027-03-01', planned: '5' }]);
  assert.deepEqual([moved.monthlyOnly, moved.named, moved.from], [true, ['2027-01', '2027-02'], '105.00']);
  console.log('  an amount names the months it changes: OK');
}

function run() {
  console.log('record history presenters');
  testPeopleAndRoles();
  testVulnerabilityBackToReview();
  testVersionYear();
  testAmountMonths();
  testDimensionCreation();
  testCalcLineProperties();
  testCalcLinePairing();
  testBusinessReference();
  testCalcLineRename();
  testCalendarDaysRecomputed();
  testColumnCopyCalendarIssues();
  testRestoreAndCapex();
  testEntryWrittenBeforeTheFix();
  testFteFromNoneToZero();
  console.log('record-history-presenters.spec: ok');
}

try {
  run();
} catch (error) {
  console.error(error);
  process.exit(1);
}
