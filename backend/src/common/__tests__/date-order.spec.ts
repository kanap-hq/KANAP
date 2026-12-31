import * as assert from 'node:assert/strict';
import { assertDateOrder, INCIDENT_DATES, PLANNED_DATES, refuseWrongDateOrder, TASK_DATES } from '../date-order';

const refusal = (run: () => void) => {
  try {
    run();
  } catch (error: any) {
    return error.getResponse().code as string;
  }
  return null;
};

// The end before the start is refused, on the resulting dates; the same day is accepted.
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, { planned_start: '2026-12-21', planned_end: '2020-01-01' })), 'planned_end_before_start');
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, { planned_start: '2026-12-21', planned_end: '2026-12-21' })), null);
assert.equal(refusal(() => assertDateOrder(TASK_DATES, { start_date: '2027-06-01', due_date: '2027-01-22' }, { start_date: null, due_date: '2027-01-22' })), 'task_due_before_start');
assert.equal(refusal(() => assertDateOrder(TASK_DATES, { start_date: '2027-06-01', due_date: null })), null);

// A record stored in the wrong order keeps its other fields editable; moving a date is judged.
const stored = { start_date: '2027-06-01', due_date: '2027-01-22' };
assert.equal(refusal(() => assertDateOrder(TASK_DATES, { ...stored, title: 'x' }, stored)), null);
assert.equal(refusal(() => assertDateOrder(TASK_DATES, { ...stored, due_date: '2027-02-01' }, stored)), 'task_due_before_start');
assert.equal(refusal(() => assertDateOrder(TASK_DATES, { ...stored, due_date: '2027-07-01' }, stored)), null);

// The screen gives the minute only: resolved in the minute of the detection is accepted.
const detected_at = new Date('2026-12-26T10:05:30Z');
assert.equal(refusal(() => assertDateOrder(INCIDENT_DATES, { detected_at, resolved_at: '2026-12-26T10:05:00.000Z' })), null);
assert.equal(refusal(() => assertDateOrder(INCIDENT_DATES, { detected_at, resolved_at: '2026-12-26T10:04:00.000Z' })), 'incident_resolved_before_detected');

// A resolution ahead of now is refused; the clocks may differ by a few minutes, and a stored one keeps the record editable.
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const ahead = { detected_at, resolved_at: inMinutes(600) };
assert.equal(refusal(() => assertDateOrder(INCIDENT_DATES, ahead)), 'incident_resolved_in_future');
assert.equal(refusal(() => assertDateOrder(INCIDENT_DATES, { detected_at: inMinutes(-5), resolved_at: inMinutes(2) })), null);
assert.equal(refusal(() => assertDateOrder(INCIDENT_DATES, { ...ahead, title: 'x' }, ahead)), null);
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, { planned_start: '2026-12-21', planned_end: '2090-01-01' })), null);

// Imports: the resulting values of each row, on the column the file gives.
const row = (raw: Record<string, string>, parsed: Record<string, unknown>, existingEntity: Record<string, unknown> | null) =>
  ({ rowNumber: 2, raw, parsed, existingEntity, isInsert: !existingEntity, errors: [] as any[] }) as any;
const wrong = row({ start_date: '', due_date: '2027-01-01' }, { due_date: '2027-01-01' }, { start_date: '2027-06-01', due_date: null });
const cleared = row({ start_date: '-', due_date: '2027-01-01' }, { due_date: '2027-01-01' }, { start_date: '2027-06-01', due_date: null });
const unchanged = row({ start_date: '2027-06-01', due_date: '2027-01-22' }, { ...stored }, { ...stored });
const skipped = row({ start_date: '2027-06-01', due_date: '2027-01-01' }, { start_date: '2027-06-01', due_date: '2027-01-01' }, null);
refuseWrongDateOrder(TASK_DATES, [wrong, cleared, unchanged], 'upsert' as any);
refuseWrongDateOrder(TASK_DATES, [skipped], 'update_only' as any);
assert.deepEqual(wrong.errors.map((error: any) => [error.column, error.code]), [['due_date', 'task_due_before_start']]);
assert.deepEqual([cleared.errors, unchanged.errors, skipped.errors], [[], [], []]);

const future = row({ resolved_at: ahead.resolved_at }, { resolved_at: ahead.resolved_at }, { detected_at, resolved_at: null });
refuseWrongDateOrder(INCIDENT_DATES, [future], 'upsert' as any);
assert.deepEqual(future.errors.map((error: any) => [error.column, error.code]), [['resolved_at', 'incident_resolved_in_future']]);

// The planned dates of a project or a phase stay in the years its costs are counted for; a stored date outside them is kept.
const far = { planned_start: '2026-01-01', planned_end: '9999-12-31' };
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, far)), 'YEAR_OUT_OF_RANGE');
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, { planned_start: '0202-01-01', planned_end: null })), 'YEAR_OUT_OF_RANGE');
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, { planned_start: '1998-01-01', planned_end: '2199-12-31' })), null);
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, { ...far, planned_start: '2027-01-01' }, far)), null);
assert.equal(refusal(() => assertDateOrder(PLANNED_DATES, { ...far, planned_end: '9998-12-31' }, far)), 'YEAR_OUT_OF_RANGE');
const farRow = row({ planned_end: far.planned_end }, { planned_end: far.planned_end }, null);
const keptRow = row({ planned_end: far.planned_end }, { planned_end: far.planned_end }, { ...far });
refuseWrongDateOrder(PLANNED_DATES, [farRow, keptRow], 'upsert' as any);
assert.deepEqual(farRow.errors.map((error: any) => [error.column, error.code]), [['planned_end', 'YEAR_OUT_OF_RANGE']]);
assert.deepEqual(keptRow.errors, []);

console.log('date-order.spec: ok');
