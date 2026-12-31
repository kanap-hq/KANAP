import { parseDay } from './list-engine/list-filter-compiler';
import { compareText } from './list-sort';

/**
 * The filters, the order and the pages of a list whose rows are already in memory, with the meaning the
 * lists compiled in SQL give the same grid models (`list-engine/list-filter-compiler.ts`): a text
 * compares without case nor accents, a missing number or date matches no comparison ("not equal"
 * included), only a "blank" filter. A number filter without its number filters nothing; a date
 * filter without its date, or a range without its end, matches nothing.
 */

type Model = any;

/** A condition alone, or several of one column (`operator` + `conditions`). */
export function eachCondition(model: Model, matches: (condition: Model) => boolean): boolean {
  if (!model?.operator || !Array.isArray(model.conditions) || model.conditions.length === 0) return matches(model);
  return model.operator === 'OR' ? model.conditions.some(matches) : model.conditions.every(matches);
}

/** A set filter: include, or exclude with `mode: 'exclude'`. A row may hold several values: one that is ticked is enough, either way. */
export function setMatch(value: string | null | readonly (string | null)[], model: Model): boolean {
  if (!model || model.filterType !== 'set' || !Array.isArray(model.values)) return true;
  const values = new Set(model.values.map((entry: unknown) => entry ?? null));
  return (Array.isArray(value) ? value : [value]).some((entry) => values.has(entry) !== (model.mode === 'exclude'));
}

const folded = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const TEXT: Record<string, (value: string, needle: string) => boolean> = {
  contains: (value, needle) => value.includes(needle),
  notContains: (value, needle) => !value.includes(needle),
  equals: (value, needle) => value === needle,
  notEqual: (value, needle) => value !== needle,
  startsWith: (value, needle) => value.startsWith(needle),
  endsWith: (value, needle) => value.endsWith(needle),
};

/** A text filter ("contains" unless it says otherwise); a blank value counts as an empty text. */
export function textMatch(value: string | null, model: Model): boolean {
  return eachCondition(model, (one) => {
    if (one?.type === 'blank') return !value;
    if (one?.type === 'notBlank') return !!value;
    const needle = folded(String(one?.filter ?? '').trim());
    return !needle || TEXT[Object.hasOwn(TEXT, one.type) ? one.type : 'contains'](folded(value ?? ''), needle);
  });
}

/** A number, or a day as a number, against the bounds of a filter; `NaN`: a bound that is no number, or not given. */
function compares(value: number | null, type: string, from: number, to: number): boolean {
  if (value === null || !Number.isFinite(from)) return false;
  switch (type) {
    case 'equals': return value === from;
    case 'notEqual': return value !== from;
    case 'lessThan': return value < from;
    case 'lessThanOrEqual': return value <= from;
    case 'greaterThan': return value > from;
    case 'greaterThanOrEqual': return value >= from;
    case 'inRange': return value >= from && value <= to;
    default: return true;
  }
}

/** A number filter, against a count that may be missing. */
export function numberMatch(value: number | null, model: Model): boolean {
  const read = value == null || !Number.isFinite(Number(value)) ? null : Number(value);
  return eachCondition(model, (one) => {
    if (one?.filterType !== 'number') return true;
    if (one.type === 'blank' || one.type === 'notBlank') return (read === null) === (one.type === 'blank');
    if (one.filter == null || one.filter === '') return true;
    return compares(read, one.type, Number(one.filter), Number(one.filterTo ?? NaN));
  });
}

/** A date filter, by day. */
export function dateMatch(value: string | null, model: Model): boolean {
  return eachCondition(model, (one) => {
    if (one?.filterType !== 'date') return true;
    if (one.type === 'blank' || one.type === 'notBlank') return !value === (one.type === 'blank');
    return compares(parseDay(value), one.type, parseDay(one.dateFrom) ?? NaN, parseDay(one.dateTo) ?? NaN);
  });
}

/** One field of a list in memory: what its filter and its sort read of a row. */
export type RowField<T> = {
  match: (row: T, model: Model) => boolean;
  sort?: (row: T) => string | number | null;
};

/** The rows every filter keeps, a field the list does not have filtering nothing. */
export function filterRows<T>(rows: readonly T[], fields: Record<string, RowField<T>>, filters: Record<string, Model> | null | undefined): T[] {
  const asked = Object.entries(filters ?? {}).filter(([name, model]) => model && Object.hasOwn(fields, name));
  return rows.filter((row) => asked.every(([name, model]) => fields[name].match(row, model)));
}

/** The rows in the order of `sort` (`field:direction`), what is missing last; ties, and a field nothing sorts on, keep the order given. */
export function sortRows<T>(rows: readonly T[], fields: Record<string, RowField<T>>, sort: unknown): T[] {
  const [name, direction] = String(sort ?? '').split(':');
  const valueOf = Object.hasOwn(fields, name) ? fields[name].sort : undefined;
  if (!valueOf) return [...rows];
  const sign = String(direction ?? '').toUpperCase() === 'DESC' ? -1 : 1;
  const compare = (a: string | number | null, b: string | number | null) => {
    const [noA, noB] = [a === null || a === '', b === null || b === ''];
    if (noA || noB) return Number(noA) - Number(noB);
    return sign * (typeof a === 'number' && typeof b === 'number' ? a - b : compareText(String(a), String(b)));
  };
  return rows.map((row) => ({ row, value: valueOf(row) })).sort((a, b) => compare(a.value, b.value)).map(({ row }) => row);
}

/** One page of the rows, 500 at most; `all`: every row, for an aggregate or an export. */
export function paged<T>(rows: T[], query: Record<string, any>, all = false): { items: T[]; total: number; page: number; limit: number } {
  if (all) return { items: rows, total: rows.length, page: 1, limit: Math.max(rows.length, 1) };
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 500);
  const offset = (page - 1) * limit;
  return { items: rows.slice(offset, offset + limit), total: rows.length, page, limit };
}
