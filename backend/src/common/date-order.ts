import { BadRequestException } from '@nestjs/common';
import { applicationDayOf } from '../applications/application-rules';
import type { CsvImportParams, CsvImportRow } from './csv';
import { importCell } from './csv/csv-import-cells';
import { isYearBetween, yearRefusal } from './year-range';

/** Two dates of a record, the second never before the first. */
export type DateOrder = {
  /** The code of the refusal, translated by the screen (`errors.json`) and by the import report. */
  code: string;
  first: string;
  last: string;
  /** A date as text that compares in order; null when there is none. */
  read: (value: unknown) => string | null;
  message: (first: string, last: string) => string;
  /** The last date tells what happened: it cannot be ahead of now. Same shape of refusal as the order. */
  ahead?: { code: string; message: (last: string) => string };
  /** The years both dates may be in: the costs and the planning count the years between them one by one. */
  years?: { min: number; max: number };
};

/** The minute of an instant: the screen's fields hold no seconds, a stamp of the server does. */
function minuteOf(value: unknown): string | null {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 16);
}

/** Of a project and of its phases. */
export const PLANNED_DATES: DateOrder = {
  code: 'planned_end_before_start',
  first: 'planned_start',
  last: 'planned_end',
  read: applicationDayOf,
  message: (first, last) => `The planned end (${last}) cannot come before the planned start (${first}).`,
  years: { min: 1900, max: 2199 },
};

export const TASK_DATES: DateOrder = {
  code: 'task_due_before_start',
  first: 'start_date',
  last: 'due_date',
  read: applicationDayOf,
  message: (first, last) => `The due date (${last}) cannot come before the start date (${first}).`,
};

export const INCIDENT_DATES: DateOrder = {
  code: 'incident_resolved_before_detected',
  first: 'detected_at',
  last: 'resolved_at',
  read: minuteOf,
  message: (first, last) => `The incident cannot be resolved (${last} UTC) before it is detected (${first} UTC).`,
  ahead: {
    code: 'incident_resolved_in_future',
    message: (last) => `The incident cannot be resolved in the future (${last} UTC).`,
  },
};

type Dated = Record<string, unknown> | object | null | undefined;

/**
 * The two dates when a write puts them in the wrong order. `stored` is the record before the write:
 * a write that changes neither date passes, so a record stored in the wrong order before the rule
 * can still be edited.
 */
function wrongOrder(order: DateOrder, next: Dated, stored?: Dated): { first: string; last: string } | null {
  const day = (record: Dated, field: string) => order.read((record as Record<string, unknown> | null | undefined)?.[field]);
  const first = day(next, order.first);
  const last = day(next, order.last);
  if (!first || !last || last >= first) return null;
  if (stored && first === day(stored, order.first) && last === day(stored, order.last)) return null;
  return { first, last };
}

/** The clocks of a browser and of the server may differ by this much. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;

/** The last date when a write puts it ahead of now; as above, a date the write leaves as stored passes. */
function aheadOfNow(order: DateOrder, next: Dated, stored?: Dated): string | null {
  if (!order.ahead) return null;
  const read = (record: Dated) => order.read((record as Record<string, unknown> | null | undefined)?.[order.last]);
  const last = read(next);
  if (!last || last <= order.read(new Date(Date.now() + CLOCK_TOLERANCE_MS))!) return null;
  return stored && last === read(stored) ? null : last;
}

/** The first date a write puts outside the order's years; as above, a date the write leaves as stored passes. */
function yearOutside(order: DateOrder, next: Dated, stored?: Dated): { field: string; refusal: ReturnType<typeof yearRefusal> } | null {
  if (!order.years) return null;
  const { min, max } = order.years;
  for (const field of [order.first, order.last]) {
    const [value, before] = [next, stored].map((record) => order.read((record as Record<string, unknown> | null | undefined)?.[field]));
    if (value && value !== before && !isYearBetween(Number(value.slice(0, 4)), min, max)) return { field, refusal: yearRefusal(value.slice(0, 4), min, max) };
  }
  return null;
}

/** 400 with the order's code when the record's resulting dates are in the wrong order. */
export function assertDateOrder(order: DateOrder, next: Dated, stored?: Dated): void {
  const outside = yearOutside(order, next, stored);
  if (outside) throw new BadRequestException(outside.refusal);
  const dates = wrongOrder(order, next, stored);
  if (dates) throw new BadRequestException({ code: order.code, message: order.message(dates.first, dates.last), params: dates });
  const ahead = aheadOfNow(order, next, stored);
  if (ahead) throw new BadRequestException({ code: order.ahead!.code, message: order.ahead!.message(ahead), params: { last: ahead } });
}

/**
 * The same rule on the rows of an import, on their resulting values: a blank cell keeps the stored
 * date, `-` clears it. The imports write the records themselves, without the services' check.
 */
export function refuseWrongDateOrder(order: DateOrder, rows: CsvImportRow[], operation: CsvImportParams['operation']): void {
  for (const row of rows) {
    if (row.errors.length > 0) continue;
    if (row.isInsert ? operation === 'update_only' : operation === 'insert_only') continue;
    const resulting = (field: string) => {
      if (importCell(row.raw, field).kind === 'clear') return null;
      const value = row.parsed[field];
      return value == null || value === '' ? row.existingEntity?.[field] ?? null : value;
    };
    const next = { [order.first]: resulting(order.first), [order.last]: resulting(order.last) };
    const outside = yearOutside(order, next, row.existingEntity);
    if (outside) {
      row.errors.push({ row: row.rowNumber, column: outside.field, ...outside.refusal });
      continue;
    }
    const dates = wrongOrder(order, next, row.existingEntity);
    const ahead = dates ? null : aheadOfNow(order, next, row.existingEntity);
    if (ahead) row.errors.push({ row: row.rowNumber, column: order.last, message: order.ahead!.message(ahead), code: order.ahead!.code });
    if (!dates) continue;
    row.errors.push({
      row: row.rowNumber,
      column: importCell(row.raw, order.last).kind === 'value' ? order.last : order.first,
      message: order.message(dates.first, dates.last),
      code: order.code,
    });
  }
}
