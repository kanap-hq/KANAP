import type { ColDef, ColGroupDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { createTextMeasurer } from '../../pages/reports/reportValueWidth';

/**
 * How a column of an operation grid takes its width from the texts it shows (`operationColumnSizes`):
 * - `name`: the line's name, on one line, cut when it runs out of room; its `notes` follow it in a smaller
 *   font. It takes the room first, up to its widest name, and what is left at the end.
 * - `amount`: figures, each on one line; it never grows.
 * - `value`: a short word (the line's type), on one line; it never grows.
 * - `label`: a status or a method, on two lines at most, and on one when the room allows: the statuses
 *   take the room after the name, then the methods.
 * `strong` measures the texts in the bold the cells give them.
 */
export type OperationFit<Row = any> =
  | { kind: 'name'; min: number; notes?: (row: Row) => string[] }
  | { kind: 'amount'; strong?: boolean }
  | { kind: 'value' }
  | { kind: 'label'; share: 'status' | 'method'; strong?: boolean };

/** A column of an operation grid, with what it shows (`fit`); a column without it keeps its own width. */
export type OperationColumn<Row = any> = ColDef<Row> & { fit?: OperationFit<Row> };
/** A column, or a group of columns under one title. */
export type OperationColumnDef<Row = any> = OperationColumn<Row> | (Omit<ColGroupDef<Row>, 'children'> & { children: OperationColumn<Row>[] });

/** The fonts of the grid's texts: a cell, a bold cell, a column title, a note after a name. */
export type OperationFont = 'cell' | 'strong' | 'header' | 'note';
/** A text's width in pixels, in one of the grid's fonts. */
export type OperationMeasurer = (text: string, font: OperationFont) => number;
/** The measurer, and the width of the sort arrow beside a column title. */
export type OperationTextMetrics = { measure: OperationMeasurer; sortIcon: number };

/** What a column needs (`min`, its texts whole) and wants (`desired`), and the room it takes in turn. */
export type OperationColumnSize = { id: string; min: number; desired: number; grows: 'name' | 'status' | 'method' | null };

/** The cell padding on each side, borders included: the grid sets it (`OperationGrid`). */
export const OPERATION_CELL_PADDING = 10;
/** The size of a note after a line's name. */
export const OPERATION_NOTE_FONT_SIZE = 12;
/** The grid's left and right borders. */
const GRID_BORDERS = 2;
/** An amount column is never narrower: a column of small figures stays a column. */
const AMOUNT_FLOOR = 88;
/** The widest the name wants to be before the statuses and the methods take their room. */
const NAME_WANTS_AT_MOST = 360;
/** The gap between a name and its notes (`LinkCellRenderer`). */
const NOTE_GAP = 4;
/** The page frame's width: a grid of few columns lines up with the options above it. */
const FRAME_WIDTH = 880;
/** The room the frame must leave the columns beyond their smallest widths, mostly for the name. */
const NAME_ROOM = 90;

const isGroup = <Row,>(col: OperationColumnDef<Row>): col is Extract<OperationColumnDef<Row>, { children: unknown }> => 'children' in col;
export const operationLeaves = <Row,>(columns: ReadonlyArray<OperationColumnDef<Row>>): OperationColumn<Row>[] => columns.flatMap((col) => (isGroup(col) ? col.children : [col]));
export const operationColumnId = (col: ColDef) => col.colId ?? col.field ?? '';

/**
 * The width a text needs on two lines at most: cut at the plain space that leaves the narrowest longer
 * line. A non-breaking space keeps its words together, and a word is never cut.
 */
export function twoLineWidth(text: string, font: OperationFont, measure: OperationMeasurer): number {
  const words = text.split(' ').filter(Boolean);
  if (words.length <= 1) return words.length ? measure(words[0], font) : 0;
  let best = Infinity;
  for (let cut = 1; cut < words.length; cut += 1) {
    best = Math.min(best, Math.max(measure(words.slice(0, cut).join(' '), font), measure(words.slice(cut).join(' '), font)));
  }
  return best;
}

/** The text a cell shows: its value (field or getter), through its formatter. */
function cellText<Row>(col: ColDef<Row>, row: Row): string {
  const value = typeof col.valueGetter === 'function'
    ? col.valueGetter({ data: row, colDef: col } as ValueGetterParams<Row>)
    : col.field ? (row as Record<string, unknown>)[col.field] : undefined;
  const shown = typeof col.valueFormatter === 'function'
    ? col.valueFormatter({ value, data: row, colDef: col } as ValueFormatterParams<Row>)
    : value;
  return shown == null ? '' : String(shown);
}

const widest = (texts: Iterable<string>, width: (text: string) => number) => {
  let most = 0;
  for (const text of texts) if (text) most = Math.max(most, width(text));
  return most;
};
const withPadding = (width: number) => Math.ceil(width) + 2 * OPERATION_CELL_PADDING;

function columnSize<Row>(col: OperationColumn<Row>, rows: ReadonlyArray<Row>, { measure, sortIcon }: OperationTextMetrics): OperationColumnSize {
  const id = operationColumnId(col);
  const { fit } = col;
  if (!fit) {
    const width = col.minWidth ?? col.width ?? 0;
    return { id, min: width, desired: width, grows: null };
  }
  // The title on two lines at most, beside the arrow of the sorted column.
  const header = twoLineWidth(col.headerName ?? '', 'header', measure) + (col.sort || col.initialSort ? sortIcon : 0);
  if (fit.kind === 'name') {
    let longest = 0;
    for (const row of rows) {
      const notes = fit.notes?.(row) ?? [];
      longest = Math.max(longest, measure(cellText(col, row), 'cell') + notes.reduce((sum, note) => sum + NOTE_GAP + measure(note, 'note'), 0));
    }
    const min = Math.max(fit.min, withPadding(header));
    return { id, min, desired: Math.max(min, Math.min(withPadding(longest), NAME_WANTS_AT_MOST)), grows: 'name' };
  }
  const texts = new Set(rows.map((row) => cellText(col, row)));
  const font: OperationFont = fit.kind !== 'value' && fit.strong ? 'strong' : 'cell';
  const oneLine = widest(texts, (text) => measure(text, font));
  if (fit.kind === 'label') {
    const min = withPadding(Math.max(header, widest(texts, (text) => twoLineWidth(text, font, measure))));
    return { id, min, desired: Math.max(min, withPadding(oneLine)), grows: fit.share };
  }
  const min = Math.max(fit.kind === 'amount' ? AMOUNT_FLOOR : 0, withPadding(Math.max(header, oneLine)));
  return { id, min, desired: min, grows: null };
}

/**
 * What each column needs and wants, from the texts of every row of the list (not only those on screen),
 * measured in the grid's fonts. A column needs its texts whole: an amount or a type on one line, a status
 * or a method on two lines at most, a title on two lines at most, each cut only between words, and the
 * cell padding. A status or a method wants its longest text on one line; the name wants its widest name,
 * with its notes, up to 360 px.
 */
export function operationColumnSizes<Row>(columns: ReadonlyArray<OperationColumnDef<Row>>, rows: ReadonlyArray<Row>, metrics: OperationTextMetrics): OperationColumnSize[] {
  return operationLeaves(columns).map((col) => columnSize(col, rows, metrics));
}

/** The smallest width the columns hold together, with the grid's borders: below it, the grid scrolls sideways. */
export function operationGridMinWidth(sizes: ReadonlyArray<OperationColumnSize>): number {
  return sizes.reduce((sum, size) => sum + size.min, 0) + GRID_BORDERS;
}

/**
 * The widest the grid gets: the page frame's 880 px when its columns hold there (their smallest widths
 * and some room for the name), otherwise no limit: the grid takes the whole content area.
 */
export function operationGridWidth(minWidth: number): number | undefined {
  return minWidth + NAME_ROOM <= FRAME_WIDTH ? FRAME_WIDTH : undefined;
}

/**
 * The columns' widths, by id, in a grid `gridWidth` wide (their smallest widths before it is measured, or
 * when it is narrower). The room beyond the smallest widths goes to the name up to its widest name, then
 * to the statuses, then to the methods, in equal parts up to their longest text on one line, and what is
 * left to the name. An amount or a type keeps its width. Each part is rounded down and the pixels left go
 * to the name, so the columns fill the grid exactly.
 */
export function operationColumnWidths(sizes: ReadonlyArray<OperationColumnSize>, gridWidth: number | null): Record<string, number> {
  const widths: Record<string, number> = Object.fromEntries(sizes.map((size) => [size.id, size.min]));
  let room = gridWidth == null ? 0 : gridWidth - operationGridMinWidth(sizes);
  if (room <= 0) return widths;
  for (const turn of ['name', 'status', 'method'] as const) {
    let open = sizes.filter((size) => size.grows === turn && size.desired > widths[size.id]);
    while (open.length > 0 && room > 0) {
      const share = room / open.length;
      const filled = open.filter((size) => size.desired - widths[size.id] <= share);
      if (filled.length === 0) {
        for (const size of open) {
          widths[size.id] += Math.floor(share);
          room -= Math.floor(share);
        }
        break;
      }
      for (const size of filled) {
        room -= size.desired - widths[size.id];
        widths[size.id] = size.desired;
      }
      open = open.filter((size) => !filled.includes(size));
    }
  }
  const rest = sizes.find((size) => size.grows === 'name') ?? sizes.find((size) => size.grows);
  if (rest) widths[rest.id] += room;
  return widths;
}

/** The grid's fonts and the sort arrow's width, read from the theme on a hidden probe carrying its classes. */
function readOperationFonts(doc: Document) {
  const probe = doc.createElement('div');
  probe.className = 'ag-theme-quartz';
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  const title = doc.createElement('span');
  title.className = 'ag-header-cell-text';
  probe.appendChild(title);
  doc.body.appendChild(probe);
  try {
    const box = doc.defaultView?.getComputedStyle(probe);
    const head = doc.defaultView?.getComputedStyle(title);
    const number = (value: string | undefined, fallback: number) => {
      const parsed = parseFloat(value ?? '');
      return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
    };
    const family = box?.getPropertyValue('--ag-font-family').trim() || box?.fontFamily || 'sans-serif';
    return {
      family,
      size: number(box?.getPropertyValue('--ag-font-size'), 13),
      headerFamily: head?.fontFamily || family,
      headerSize: number(head?.fontSize, 11),
      headerWeight: head?.fontWeight || '500',
      sortIcon: number(box?.getPropertyValue('--ag-icon-size'), 16) + number(box?.getPropertyValue('--ag-grid-size'), 8),
    };
  } finally {
    probe.remove();
  }
}

/**
 * The grid's measurer: a canvas in each of the grid's fonts, read from the theme, every digit measured as
 * a tabular `0` (`createTextMeasurer`). Without a canvas (jsdom), an estimate from the character count.
 * Each text is measured once.
 */
export function createOperationTextMetrics(doc: Document = document): OperationTextMetrics {
  const fonts = readOperationFonts(doc);
  const measurers: Record<OperationFont, (text: string) => number> = {
    cell: createTextMeasurer(`400 ${fonts.size}px ${fonts.family}`, fonts.size),
    strong: createTextMeasurer(`500 ${fonts.size}px ${fonts.family}`, fonts.size),
    header: createTextMeasurer(`${fonts.headerWeight} ${fonts.headerSize}px ${fonts.headerFamily}`, fonts.headerSize),
    note: createTextMeasurer(`400 ${OPERATION_NOTE_FONT_SIZE}px ${fonts.family}`, OPERATION_NOTE_FONT_SIZE),
  };
  const known = new Map<string, number>();
  const measure: OperationMeasurer = (text, font) => {
    const key = `${font}:${text}`;
    let width = known.get(key);
    if (width === undefined) {
      width = measurers[font](text);
      known.set(key, width);
    }
    return width;
  };
  return { measure, sortIcon: fonts.sortIcon };
}
