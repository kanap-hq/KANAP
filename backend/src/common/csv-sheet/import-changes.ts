import { formatCsvBoolean } from './boolean';
import { formatCsvDate } from './date';
import { csvProfile } from './language';
import { readImportCell } from './clear';
import { localDay, sameStoredValue } from './unchanged';
import type { CsvDataRow, CsvLanguage } from './types';

/**
 * A value a row of the file changes on the record it updates: the template column, what the record holds
 * (null when empty, absent when the import does not say it) and what the row writes (null when it clears it).
 */
export interface ImportFieldChange {
  column: string;
  before?: string | null;
  after: string | null;
}

/** The changes listed per row; a long text is cut. */
export const CHANGES_PER_ROW = 12;
const TEXT_MAX = 120;

const cut = (text: string) => (text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).trimEnd()}…` : text);

/** A value of a change on one line, cut when long; null when empty. */
export function changeText(value: string | null | undefined): string | null {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  return text ? cut(text) : null;
}

/** A stored value as an export writes it in the language. */
function storedText(value: unknown, language: CsvLanguage): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return formatCsvBoolean(value, language);
  const day = value instanceof Date ? localDay(value) : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  if (day) return formatCsvDate(day, language);
  if (Array.isArray(value)) return changeText(value.map((item) => String(item)).join(', '));
  if (typeof value === 'object') return null;
  const text = String(value);
  return /^-?\d+\.\d+$/.test(text) && csvProfile(language).decimal === ',' ? text.replace('.', ',') : changeText(text);
}

/**
 * The values a row changes on its stored record, for the imports that read their file themselves
 * (`readMasterDataFile`). `next` holds what the row writes; `columnOf` the columns whose name is not the
 * property's. A property in `untold` (a link or a code, whose stored text is not what the file reads) says its
 * column and its new value. `also` names the columns whose change the import found outside the record.
 */
export function rowChanges(
  row: CsvDataRow,
  stored: object,
  next: object,
  language: CsvLanguage,
  options: { columnOf?: Readonly<Record<string, string>>; untold?: readonly string[]; also?: readonly string[] } = {},
): ImportFieldChange[] {
  const held = stored as Record<string, unknown>;
  const written = (column: string) => {
    const cell = readImportCell(row.cells[column]);
    return cell.kind === 'value' ? changeText(cell.text) : null;
  };
  const changes = Object.entries(next).flatMap(([property, value]): ImportFieldChange[] => {
    const column = options.columnOf?.[property] ?? property;
    if (value === undefined || !(column in row.cells) || sameStoredValue(held[property], value)) return [];
    const after = written(column);
    const empty = held[property] === null || held[property] === undefined || held[property] === '';
    if (empty) return after === null ? [] : [{ column, before: null, after }];
    if (options.untold?.includes(property)) return [{ column, after }];
    return [{ column, before: storedText(held[property], language), after }];
  });
  const told = new Set(changes.map((change) => change.column));
  const also = (options.also ?? []).filter((column) => !told.has(column) && readImportCell(row.cells[column]).kind !== 'blank');
  return [...changes, ...also.map((column) => ({ column, after: written(column) }))];
}
