import { BadRequestException } from '@nestjs/common';
import type { CsvDateOrder, CsvLanguage, DecimalMark } from '../../common/csv-sheet';
import { knownTimeZone, readTimeZoneHeader } from '../../common/csv-sheet/date';
import { readImportCell } from '../../common/csv-sheet/clear';
import { classifyHeaders } from '../../common/csv-sheet/headers';
import { labelLists } from '../../common/csv-sheet/master-data';
import { looseKey } from '../../common/csv-sheet/text';
import { sheetCellText } from '../../common/csv-sheet/read';
import type { AiImportMappingPreviewDto } from '../ai.types';
import { clip, isBlank, TABLE_SUMMARY_MAX_COLUMNS, TableGrid } from '../attachments/table-attachment';
import { AI_IMPORT_CLEARING_RULE, type AiImportKey } from './ai-import-access';
import { AI_IMPORT_PER_ROW_COLUMNS, isImportMatchedColumn } from './ai-import-targets';
import { accentFreeKey, proposalFor } from '../../common/name-matching';
import type { CsvEntityConfig } from '../../common/csv/csv-field.types';
import { numberedListColumnOf, numberedListHeader } from '../../common/csv/csv-numbered-lists';
import { AiImportCellResult, AiImportColumnKind, AiImportColumnReadError, AiImportColumnRule, columnReader, holdNames, joinCells } from './ai-import-convert';

/** The first rows the card shows: rows the model already read in the file's summary. */
export const IMPORT_MAPPING_SAMPLE_ROWS = 5;
/** Values the card lists for a column, of those the import will not read. */
export const IMPORT_MAPPING_UNREAD_EXAMPLES = 5;
const UNREAD_EXAMPLE_LENGTH = 40;

/** A column of an import's template, as the mapping converts a cell for it. */
export interface AiImportTemplateColumn extends AiImportColumnRule {
  /** The column as the template writes it and the import reads it (`go_live_date`). */
  column: string;
  /** Its title in the person's language. */
  title: string;
  /** The titles the screen's import reads the column by, every language (`CsvReadSchema.fieldLabels`). */
  titles?: Readonly<Partial<Record<CsvLanguage, string>>>;
  required: boolean;
  /** How a catalog value is named in the person's language, by code, for the card. */
  displayName?: (code: string) => string;
}

export type AiImportConfidence = 'high' | 'medium' | 'low';

/** One template column of the mapping the model proposes. */
export interface AiImportColumnMappingInput {
  column: string;
  /** The column of the file (1-based position, as the summary numbers it); several for a `multi` column. */
  source?: number | number[] | null;
  /** A value for every row, when no column of the file holds it. */
  value?: string | null;
  confidence: AiImportConfidence;
  date_order?: CsvDateOrder;
  decimal_mark?: DecimalMark;
  values?: Record<string, string>;
  note?: string | null;
}

export interface AiImportMappingRequest {
  importKey: string;
  filename: string;
  columns: AiImportColumnMappingInput[];
  assumptions: string[];
  /** The file's columns the person asked to leave aside, by header: never read by their header alone. */
  leftAside?: string[];
  /**
   * The zone of the person who imports (lot I6c of 26.12.1): a date-time column whose header names no
   * zone is read in it, and the card says so. A header that names one (`Detected (Europe/Paris)`, as
   * the export writes it) keeps its own.
   */
  timeZone?: string | null;
}

/**
 * A cell of the file the import reads: the value as the template holds it, or the person's own text
 * when the mapping could not read it (`unread`), which the import then refuses with its own message.
 */
export type AiImportFileCell = string | { unread: string };

/** The file the import reads: the template columns the mapping fills, one row per data row of the person's file. */
export interface AiImportFileContent {
  /** `timeZone`: the zone a date-time column's cells are written in, which the file's header names. */
  columns: Array<{ column: string; kind: AiImportColumnKind; timeZone?: string }>;
  rows: AiImportFileCell[][];
  /**
   * The model's `values` for the columns its import finds by name (`isImportMatchedColumn`: a budget
   * file's supplier, company and dimensions, an application's supplier...), which the file keeps as
   * the person wrote them. The import accepts each one only when its record exists and the person
   * reads it (lots I1 and I3 of 26.11.9).
   */
  proposals?: Record<string, Record<string, string>>;
}

/** A conversion of the whole file: the card's preview, and the rows of the file the import reads. */
export interface AiImportMappingResult {
  preview: AiImportMappingPreviewDto;
  file: AiImportFileContent;
}

function refusal(message: string): BadRequestException {
  return new BadRequestException(message);
}

/** The file's columns the summary describes to the model: a mapping reads no other. */
function describedWidth(grid: TableGrid): number {
  return Math.min(grid.width, TABLE_SUMMARY_MAX_COLUMNS);
}

/** The file columns an entry reads, in the file's order: none for a value given for every row. */
function sourcesOf(entry: AiImportColumnMappingInput): number[] {
  if (entry.source === undefined || entry.source === null) return [];
  return [...new Set([entry.source].flat())].sort((a, b) => a - b);
}

/** Checks the mapping against the template and the file before any cell is read. */
function assertMappingShape(request: AiImportMappingRequest, template: AiImportTemplateColumn[], grid: TableGrid): void {
  const known = new Set(template.map((column) => column.column));
  const lists = new Set(template.filter((column) => column.multi).map((column) => column.column));
  const seen = new Set<string>();
  const unknown = request.columns.map((entry) => entry.column).filter((name) => !known.has(name));
  if (unknown.length > 0) {
    throw refusal(
      `Unknown column${unknown.length > 1 ? 's' : ''} for this import: ${unknown.join(', ')}. `
      + `The template's columns are: ${template.map((column) => column.column).join(', ')}.`,
    );
  }
  for (const entry of request.columns) {
    if (seen.has(entry.column)) throw refusal(`The column ${entry.column} is mapped twice: map each template column once.`);
    seen.add(entry.column);
    const sources = sourcesOf(entry);
    const hasSource = sources.length > 0;
    const hasValue = entry.value !== undefined && entry.value !== null && String(entry.value).trim() !== '';
    if (hasSource === hasValue) {
      throw refusal(`The column ${entry.column} needs either a source column of the file or a value for every row, not both.`);
    }
    const outside = sources.find((source) => !Number.isInteger(source) || source < 1 || source > describedWidth(grid));
    if (outside !== undefined) {
      throw refusal(`The source of ${entry.column} is column ${outside}; the summary describes columns 1 to ${describedWidth(grid)}.`);
    }
    if (sources.length > 1 && !lists.has(entry.column)) {
      throw refusal(
        `The column ${entry.column} takes one value per row: give it a single source column. `
        + (lists.size > 0 ? `Only ${[...lists].join(', ')} can read several.` : 'No column of this import can read several.'),
      );
    }
  }
}

function headerText(grid: TableGrid, position: number): string {
  const cell = grid.header[position - 1];
  return isBlank(cell) ? '' : sheetCellText(cell!);
}

/**
 * Refuses one value for every row on a column the file gives row by row (`AI_IMPORT_PER_ROW_COLUMNS`,
 * the servers' type): the mapping reads the file's column, and `values` says what its values stand for,
 * all the same one when the person wants it. A column without a value, mapped elsewhere or left aside
 * at the person's request, gives nothing.
 */
function assertNoValueOverFileColumn(request: AiImportMappingRequest, template: AiImportTemplateColumn[], grid: TableGrid): void {
  const perRow = AI_IMPORT_PER_ROW_COLUMNS[request.importKey as AiImportKey] ?? {};
  const used = new Set(request.columns.flatMap(sourcesOf));
  const aside = new Set((request.leftAside ?? []).map((name) => looseKey(String(name))));
  for (const entry of request.columns) {
    if (sourcesOf(entry).length > 0 || !Object.hasOwn(perRow, entry.column)) continue;
    const titles = Object.values(template.find((column) => column.column === entry.column)?.titles ?? {});
    // A spreadsheet writes "Type d'actif" with either apostrophe.
    const nameKey = (name: string) => looseKey(name.replace(/’/g, "'"));
    const names = new Set([entry.column, ...titles, ...perRow[entry.column]].map(nameKey));
    for (let position = 1; position <= describedWidth(grid); position += 1) {
      const header = headerText(grid, position);
      if (!names.has(nameKey(header)) || used.has(position) || aside.has(looseKey(header))) continue;
      const blanks = grid.rows.filter((row) => isBlank(row[position - 1])).length;
      if (blanks === grid.rows.length) continue;
      throw refusal(
        `Column ${position} of the file, "${clip(header)}", gives ${entry.column} row by row: one value for every row would replace it. `
        + `Map ${entry.column} with source ${position}, and say in values what each value of that column stands for: `
        + 'an answer of the person about some rows changes the value of those rows only. '
        + 'When the person wants the same one for every row, map each value of the column to it'
        + `${blanks > 0 ? '; since some of its cells are blank, name the column in left_aside instead, and give the value again' : ''}.`,
      );
    }
  }
}

/**
 * The template's lists written in numbered columns (`business_owner_email_1` to `_4`), as a config the
 * screen's import reads their further columns by (`numberedListColumnOf`): each list's base, and the
 * titles of its first column.
 */
function numberedListsOf(template: AiImportTemplateColumn[]): CsvEntityConfig {
  const names = new Set(template.map((column) => column.column));
  const firsts = template.filter((column) => /_1$/.test(column.column) && names.has(column.column.replace(/_1$/, '_2')));
  return {
    fields: [],
    numberedLists: firsts.map((column) => ({ base: column.column.replace(/_1$/, ''), values: () => [] })),
    headerLabels: Object.fromEntries(firsts.map((column) => [column.column, column.titles ?? {}])),
  } as unknown as CsvEntityConfig;
}

/**
 * The file's columns the screen's import would read and the model's mapping leaves out, under the
 * clearing rule (D21 of 26.11.9): a header that names a template column the mapping does not fill,
 * by its key or one of its titles, recognised as the screen's import recognises them
 * (`classifyHeaders`). Each one is read as a column of high confidence, with no value map, unless the
 * person asked to leave it aside (`leftAside`). A numbered column beyond the template's
 * (`business_owner_email_5`, `Business owner 5 email`) is read too, as the screen reads it (lot I6 of
 * 26.11.9, pass F): the template gains it, as its list's first column numbered again (`columns`).
 */
function screenNamedColumns(
  grid: TableGrid,
  template: AiImportTemplateColumn[],
  request: AiImportMappingRequest,
  language: CsvLanguage,
): { entries: AiImportColumnMappingInput[]; columns: AiImportTemplateColumn[] } {
  if (!AI_IMPORT_CLEARING_RULE.has(request.importKey as AiImportKey)) return { entries: [], columns: [] };
  const width = describedWidth(grid);
  const headers = Array.from({ length: width }, (_, index) => headerText(grid, index + 1));
  const headerKeys = new Set(headers.map(looseKey).filter((key) => key !== ''));
  const aside = new Set<string>();
  for (const name of request.leftAside ?? []) {
    const key = looseKey(String(name));
    if (!headerKeys.has(key)) {
      throw refusal(`left_aside names ${clip(String(name))}, which is not a column of the file. Name a column by its header, as the summary writes it.`);
    }
    aside.add(key);
  }
  const filled = new Set(request.columns.map((entry) => entry.column));
  const used = new Set(request.columns.flatMap(sourcesOf));
  const titles = Object.fromEntries(template.filter((column) => column.titles).map((column) => [column.column, column.titles!]));
  const { slots } = classifyHeaders(headers, { fields: template.map((column) => column.column), fieldLabels: labelLists(titles), language });
  const added: AiImportColumnMappingInput[] = [];
  const columns: AiImportTemplateColumn[] = [];
  const known = new Set(template.map((column) => column.column));
  const lists = numberedListsOf(template);
  const several = new Set(template.filter((column) => column.multi).map((column) => column.column));
  slots.forEach((slot, index) => {
    const position = index + 1;
    if (used.has(position) || aside.has(looseKey(headers[index]))) return;
    if (slot?.kind === 'field') {
      if (filled.has(slot.id)) return;
      filled.add(slot.id);
      // A list the file spreads over columns of the same name: all of them.
      const same = several.has(slot.id)
        ? headers.flatMap((header, at) => (looseKey(header) === looseKey(headers[index]) && !used.has(at + 1) ? [at + 1] : []))
        : [position];
      added.push({ column: slot.id, source: same.length > 1 ? same : position, confidence: 'high' });
      return;
    }
    const numbered = headers[index] ? numberedListColumnOf(lists, headers[index]) : undefined;
    if (!numbered || known.has(numbered) || filled.has(numbered)) return;
    const base = numbered.replace(/_\d+$/, '');
    const n = Number(numbered.slice(base.length + 1));
    const first = template.find((column) => column.column === `${base}_1`)!;
    const titles = Object.fromEntries((['en', 'fr', 'de', 'es'] as const).map((lang) => [lang, numberedListHeader(lists, base, n, lang)]));
    columns.push({ ...first, column: numbered, title: numberedListHeader(lists, base, n, language), titles });
    filled.add(numbered);
    added.push({ column: numbered, source: position, confidence: 'high' });
  });
  return { entries: added, columns };
}

function readAsOf(settled: { dateOrder?: CsvDateOrder; decimalMark?: DecimalMark }): string | null {
  if (settled.dateOrder) return settled.dateOrder;
  if (settled.decimalMark) return settled.decimalMark === ',' ? 'decimal-comma' : 'decimal-point';
  return null;
}

function headerOf(grid: TableGrid, position: number): string | null {
  const cell = grid.header[position - 1];
  return isBlank(cell) ? null : clip(sheetCellText(cell!));
}

/**
 * A row named by its number, in the four languages (`ligne 2`, `lignes 2 et 3`, `row #2`, `Zeile Nr. 2`,
 * `fila 2`, `línea n° 2`): a word for a row followed by a number, nothing else (`2 lignes` counts rows,
 * `ligne d'en-tête` names none).
 */
const ROW_NUMBER = /(?<![\p{L}\p{N}])(?:lines?|rows?|lignes?|zeilen?|filas?|l[ií]neas?)\s*(?:(?:n[°º]|no\.|nr\.|#)\s*)?\d/iu;

/**
 * An assumption that names a row of the file (lot I6a of 26.12.1): the card leaves it out. Assumptions
 * speak of the whole file; what a row does is the check's, which the card shows. The input keeps it.
 */
export function namesARow(assumption: string): boolean {
  return ROW_NUMBER.test(assumption);
}

/** A time zone, by its word in the four languages or by its name (`Europe/Paris`, `UTC`). */
const TIME_ZONE_WORD = /fuseau|time ?zone|zeitzone|zona horaria|(?<![\p{L}])(?:utc|gmt)(?![\p{L}])/iu;
const TIME_ZONE_NAME = /(?<![\p{L}])(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[A-Z][A-Za-z_]+/u;

/**
 * An assumption of the model about time zones (lot I6c of 26.12.1): the card leaves it out, as it says
 * itself how it reads the times, and only when it reads some in the person's zone.
 */
export function namesATimeZone(assumption: string): boolean {
  return TIME_ZONE_WORD.test(assumption) || TIME_ZONE_NAME.test(assumption);
}

/** What the card supposes of the times a file writes without a zone (lot I6c of 26.12.1), in the person's language. */
function zoneAssumption(timeZone: string, language: CsvLanguage): string {
  switch (language) {
    case 'fr': return `Les heures sans fuseau horaire sont lues dans votre fuseau, ${timeZone}.`;
    case 'de': return `Uhrzeiten ohne Zeitzone werden in Ihrer Zeitzone gelesen, ${timeZone}.`;
    case 'es': return `Las horas sin zona horaria se leen en su zona horaria, ${timeZone}.`;
    default: return `Times without a time zone are read in your time zone, ${timeZone}.`;
  }
}

/** The zone a date-time column's header names (`Detected (Europe/Paris)`), when it is one; null otherwise. */
function headerZone(header: string | null): string | null {
  const named = header ? readTimeZoneHeader(header) : null;
  return named ? knownTimeZone(named.zone) : null;
}

/** The header words that say a column holds an address or belongs to the task: they name nobody's role. */
const HEADER_FILLERS = new Set(['e', 'mail', 'email', 'courriel', 'correo', 'electronico', 'address', 'adresse', 'the', 'of', 'du', 'de', 'la', 'del', 'des', 'der', 'l', 'r', 'task', 'tache', 'tarea', 'aufgabe']);
/** The person in charge of a task, in the four languages: one person, so the task's assignee. */
const IN_CHARGE = new Set(['owner', 'responsible', 'person responsible', 'responsible person', 'person in charge', 'responsable', 'verantwortlich', 'verantwortliche', 'verantwortlicher', 'verantwortlichen']);
const ASSIGNED_TO = new Set([
  'assignee', 'assigned', 'assigned to', 'assigne', 'assigne a', 'attribue a', 'affecte a',
  'zugewiesen', 'zugewiesen an', 'zustandig', 'zustandige', 'zustandiger', 'zustandigen', 'asignado', 'asignado a', 'asignada a',
]);

/** A header's role words (`E-mail du responsable` gives `responsable`); a numbered one (`Responsable 2`) names a list. */
function roleOf(header: string): string {
  return /\d/.test(header) ? '' : accentFreeKey(header).split(/[^a-z]+/).filter((word) => word && !HEADER_FILLERS.has(word)).join(' ');
}

/**
 * A task file's only "Responsable" column (Owner, Verantwortlich...) is its assignee: the task page shows
 * no owner, and the person would not find the name again. The mapping stands when the file also has an
 * "Assigned to" column, or when the assignee is already given.
 */
function personInChargeAsAssignee(request: AiImportMappingRequest, grid: TableGrid): AiImportMappingRequest {
  if (request.importKey !== 'tasks' || request.columns.some((entry) => entry.column === 'assignee_email')) return request;
  const roles = Array.from({ length: describedWidth(grid) }, (_, index) => roleOf(headerText(grid, index + 1)));
  if (roles.some((role) => ASSIGNED_TO.has(role))) return request;
  const inCharge = request.columns.filter((entry) => {
    const sources = sourcesOf(entry);
    return /^owner_email_\d+$/.test(entry.column) && sources.length === 1 && IN_CHARGE.has(roles[sources[0] - 1]);
  });
  if (inCharge.length !== 1) return request;
  return { ...request, columns: request.columns.map((entry) => (entry === inCharge[0] ? { ...entry, column: 'assignee_email' } : entry)) };
}

/** The model's own words on the card, on one line: the input schema bounds their length. */
function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** A converted value as the card writes it: a catalog entry by its name, the rest as the template holds it. */
function displayValue(column: AiImportTemplateColumn, value: string): string {
  if (!column.displayName) return value;
  return column.multi
    ? value.split(', ').map((code) => column.displayName!(code)).join(', ')
    : column.displayName(value);
}

/**
 * Converts every row of the file with the mapping, and sums it up for the preview card: per template
 * column, the values read and not read; the template's required columns nothing fills; the file's
 * columns left unused; the first rows as the template will hold them. The model's input errors (an
 * unknown column, a source outside the file, a value the column does not take) are refusals it repairs.
 */
export function buildImportMapping(
  grid: TableGrid,
  template: AiImportTemplateColumn[],
  request: AiImportMappingRequest,
  language: CsvLanguage,
): AiImportMappingResult {
  assertMappingShape(request, template, grid);
  request = personInChargeAsAssignee(request, grid);
  assertNoValueOverFileColumn(request, template, grid);
  const named = screenNamedColumns(grid, template, request, language);
  template = [...template, ...named.columns];
  const mappedColumns = [...request.columns, ...named.entries];
  const entries = new Map(mappedColumns.map((entry) => [entry.column, entry]));
  const mapped = template.filter((column) => entries.has(column.column));
  const sampleCount = Math.min(IMPORT_MAPPING_SAMPLE_ROWS, grid.rows.length);

  const columns: AiImportMappingPreviewDto['columns'] = [];
  const unreadValues: Record<string, string[]> = {};
  const readErrors: Record<string, AiImportColumnReadError> = {};
  const sampleRows: string[][] = Array.from({ length: sampleCount }, () => []);
  const sampleUnread: boolean[][] = Array.from({ length: sampleCount }, () => []);
  // A required cell left blank, and one whose value is not read: two things the card says apart.
  const rowLacksRequired = new Set<number>();
  const rowUnreadRequired = new Set<number>();
  const fileRows: AiImportFileCell[][] = grid.rows.map(() => []);
  const proposals: Record<string, Record<string, string>> = {};
  // The zone of each date-time column the file fills: its header's, else the person's.
  const zones = new Map<string, string>();
  let personZoneRead = false;

  // The person's `-` reaches every import as the clearing mark, in every kind of column: the row imports
  // and the budget file, which reads it by its own reader (lot I6 of 26.11.9, pass F).
  const clearMark = AI_IMPORT_CLEARING_RULE.has(request.importKey as AiImportKey) || request.importKey === 'budget_lines';
  for (const column of mapped) {
    const entry = entries.get(column.column)!;
    const sources = sourcesOf(entry);
    // A name of a record the model proposes (a budget file's supplier or dimension value, an
    // application's supplier...): the import matches it to an existing record, or refuses the
    // proposal; the cell keeps the person's text. "" still leaves the cell blank, and, under the
    // clearing rule, `-` clears (never a record named "-" to propose). A fixed list, a catalog, a
    // code or an e-mail reads the model's values as before.
    // In the servers' type column (D31 of 26.11.9), only a hosting word is a proposal, checked against
    // the type catalog; the column's reader never converts one, and the other values convert as in
    // any catalog column.
    const staysInCell = (to: string) => String(to).trim() === '' || (clearMark && readImportCell(String(to)).kind === 'clear');
    const hosting = column.asWritten ? new Set(column.asWritten.map(accentFreeKey)) : null;
    const proposes = ([from, to]: [string, string]) => !staysInCell(to) && (!hosting || hosting.has(accentFreeKey(from)));
    let values = entry.values;
    if (sources.length > 0 && values && isImportMatchedColumn(request.importKey, column.column)) {
      const proposed = Object.entries(values).filter(proposes);
      if (proposed.length > 0) proposals[column.column] = Object.fromEntries(proposed);
      values = Object.fromEntries(Object.entries(values).filter((pair) => !proposes(pair)));
    }
    const hints = { dateOrder: entry.date_order, decimalMark: entry.decimal_mark, values, clearMark };
    const note = entry.note ? oneLine(entry.note) || null : null;
    let inPersonZone = false;
    if (column.kind === 'datetime' && request.timeZone) {
      const own = sources.length > 0 ? headerZone(headerText(grid, sources[0])) : null;
      zones.set(column.column, own ?? request.timeZone);
      inPersonZone = !own;
    }

    if (sources.length === 0) {
      // A value for every row: it must be one the column takes.
      const raw = String(entry.value).trim();
      const result = columnReader(column, [{ kind: 'text', value: raw }], hints, language).read({ kind: 'text', value: raw });
      if (result.status !== 'converted') {
        throw refusal(`The value "${clip(raw)}" given for ${column.column} is not one this column takes${describeAccepted(column)}.`);
      }
      const shown = displayValue(column, result.value);
      columns.push({
        column: column.column, title: column.title, required: column.required, kind: column.kind,
        source: null, value: shown, confidence: entry.confidence,
        filled: grid.rows.length, unread: 0, read_as: null, note,
      });
      for (let index = 0; index < sampleCount; index += 1) {
        sampleRows[index].push(shown);
        sampleUnread[index].push(false);
      }
      for (const row of fileRows) row.push(result.value);
      if (inPersonZone && grid.rows.length > 0) personZoneRead = true;
      continue;
    }

    const reader = columnReader(column, grid.rows.flatMap((row) => sources.map((source) => row[source - 1])), hints, language);
    let filled = 0;
    let unread = 0;
    const examples: string[] = [];
    const results: AiImportCellResult[] = grid.rows.map((row, index) => {
      const reads = sources.map((source): AiImportCellResult => {
        const read = reader.read(row[source - 1]);
        // A value the column does not read and Kad proposes a target for: the person's text, for the check.
        return read.status === 'unread' && proposalFor(proposals, column.column, read.raw) !== undefined
          ? { status: 'converted', value: read.raw }
          : read;
      });
      const result = reads.length === 1 ? reads[0] : joinCells(column, reads);
      if (result.status !== 'blank') filled += 1;
      if (result.status === 'unread') unread += 1;
      for (const read of reads) {
        if (read.status !== 'unread') continue;
        const example = read.raw.length > UNREAD_EXAMPLE_LENGTH ? `${read.raw.slice(0, UNREAD_EXAMPLE_LENGTH - 1)}…` : read.raw;
        if (examples.length < IMPORT_MAPPING_UNREAD_EXAMPLES && !examples.includes(example)) examples.push(example);
      }
      if (column.required && result.status !== 'converted') (result.status === 'unread' ? rowUnreadRequired : rowLacksRequired).add(index);
      fileRows[index].push(result.status === 'converted' ? result.value : result.status === 'unread' ? { unread: result.raw } : '');
      return result;
    });
    if (examples.length > 0) unreadValues[column.column] = examples;
    if (inPersonZone && filled > 0) personZoneRead = true;
    if (reader.error) readErrors[column.column] = reader.error;
    else if (column.kind === 'email' && holdNames(results)) {
      readErrors[column.column] = 'names-not-emails';
    }
    columns.push({
      column: column.column, title: column.title, required: column.required, kind: column.kind,
      source: {
        position: sources[0], header: headerOf(grid, sources[0]),
        ...(sources.length > 1 ? { more: sources.slice(1).map((position) => ({ position, header: headerOf(grid, position) })) } : {}),
      },
      value: null, confidence: entry.confidence,
      filled, unread, read_as: reader.error ? null : readAsOf(reader.settled), note,
    });
    for (let index = 0; index < sampleCount; index += 1) {
      const result = results[index];
      sampleRows[index].push(
        result.status === 'converted' ? displayValue(column, result.value)
          : result.status === 'unread' ? clip(result.raw)
            : '',
      );
      sampleUnread[index].push(result.status === 'unread');
    }
  }

  const usedPositions = new Set(mappedColumns.flatMap(sourcesOf));
  const unplaced: AiImportMappingPreviewDto['unplaced'] = [];
  for (let position = 1; position <= describedWidth(grid); position += 1) {
    if (usedPositions.has(position)) continue;
    // A column with neither a header nor a value is not a column the person wrote.
    const header = headerOf(grid, position);
    if (header === null && grid.rows.every((row) => isBlank(row[position - 1]))) continue;
    unplaced.push({ position, header });
  }

  // A column the import matches without the file mapping it (an application's supplier found by its publisher).
  const matchedTitles = Object.fromEntries(template
    .filter((column) => !entries.has(column.column) && !column.asWritten && isImportMatchedColumn(request.importKey, column.column))
    .map((column) => [column.column, column.title]));
  return {
    preview: {
      import_key: request.importKey,
      filename: request.filename,
      row_count: grid.rows.length,
      columns,
      unread_values: unreadValues,
      read_errors: readErrors,
      ...(Object.keys(matchedTitles).length > 0 ? { matched_titles: matchedTitles } : {}),
      missing_required: template
        .filter((column) => column.required && !entries.has(column.column))
        .map((column) => ({ column: column.column, title: column.title })),
      unplaced,
      // The server's supposition first: it says the card's state, whatever the model wrote.
      assumptions: [
        ...(personZoneRead ? [zoneAssumption(request.timeZone!, language)] : []),
        ...request.assumptions.map(oneLine).filter((assumption) => assumption !== '' && !namesARow(assumption) && !namesATimeZone(assumption)),
      ],
      sample: { columns: mapped.map((column) => column.column), rows: sampleRows, unread: sampleUnread },
      rows_missing_required: rowLacksRequired.size,
      rows_unread_required: rowUnreadRequired.size,
    },
    file: {
      columns: mapped.map((column) => ({
        column: column.column, kind: column.kind, ...(zones.has(column.column) ? { timeZone: zones.get(column.column)! } : {}),
      })),
      rows: fileRows,
      ...(Object.keys(proposals).length > 0 ? { proposals } : {}),
    },
  };
}

function describeAccepted(column: {
  kind: AiImportColumnKind;
  codes?: readonly string[];
  options?: readonly { code: string; label?: string | null }[];
  displayName?: (code: string) => string;
}): string {
  // A code with the name the screens show, which the model names it by.
  if (column.kind === 'codes' && column.codes?.length) {
    return ` (one of ${column.codes.map((code) => (column.displayName ? `${column.displayName(code)} (${code})` : code)).join(', ')})`;
  }
  if (column.kind === 'catalog' && column.options?.length) {
    return ` (one of ${column.options.map((option) => option.label || option.code).join(', ')})`;
  }
  return '';
}
