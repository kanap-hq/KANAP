import type { ColDef, ColGroupDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { createTextMeasurer } from '../../pages/reports/reportValueWidth';

/**
 * What a column of an operation grid shows, which sets its width (`operationColumnSizes`): the line's name
 * (with its `notes` after it, in a smaller font), amounts, or a short text. `strong` measures the texts in
 * the bold the cells give them.
 */
export type OperationFit<Row = any> =
  | { kind: 'name'; notes?: (row: Row) => string[] }
  | { kind: 'amount'; strong?: boolean }
  | { kind: 'text'; strong?: boolean };

/** A column of an operation grid, with what it shows (`fit`); a column without it keeps its own width. */
export type OperationColumn<Row = any> = ColDef<Row> & { fit?: OperationFit<Row> };
/** A column, or a group of columns under one title. */
export type OperationColumnDef<Row = any> = OperationColumn<Row> | (Omit<ColGroupDef<Row>, 'children'> & { children: OperationColumn<Row>[] });

/** The fonts of the grid's texts (`ag-grid-overrides.css`). */
export type OperationFont = 'cell' | 'strong' | 'figures' | 'strongFigures' | 'header' | 'note';
/** A text's width in pixels, in one of the grid's fonts. */
export type OperationMeasure = (text: string, font: OperationFont) => number;

/** Every row, a total, a title row and a group title row: one fixed height each, as the lists have. */
export const OPERATION_ROW_HEIGHT = 38;
export const OPERATION_HEADER_HEIGHT = 36;
/** A title row where some title takes two lines. */
export const OPERATION_TWO_LINE_HEADER_HEIGHT = 48;
export const OPERATION_GROUP_HEADER_HEIGHT = 32;
/** The band of the horizontal scroll bar, always kept (`OperationGrid`), and the grid's borders. */
export const OPERATION_SCROLL_BAR = 10;
const GRID_BORDERS = 2;
/** The cell padding on each side (`OperationGrid`). */
export const OPERATION_CELL_PADDING = 10;
/** The sort arrow a click may put beside a title, and pixels kept beyond each measured text. */
const SORT_ICON = 24;
const TEXT_SAFETY = 4;
/** An amount column is never narrower: a column of small figures stays a column. */
const AMOUNT_FLOOR = 88;
/** The name's width stays between these; a longer name is cut and reads whole in its tooltip. */
const NAME_MIN = 160;
const NAME_MAX = 280;
/** The gap between a name and its notes (`LinkCellRenderer`). */
const NOTE_GAP = 4;

/** The size of a note after a line's name. */
export const OPERATION_NOTE_FONT_SIZE = 12;

const FAMILY = "'Inter Variable', 'Inter', sans-serif";
const FONTS: Record<OperationFont, [weight: number, size: number]> = {
  cell: [400, 13], strong: [500, 13], figures: [400, 13], strongFigures: [500, 13], header: [500, 11], note: [400, OPERATION_NOTE_FONT_SIZE],
};

/**
 * The grid's measurer: each text measured once in its font, on a canvas (an estimate from the characters
 * without one). Amounts are shown in tabular figures, each as wide as a zero.
 */
export function createOperationMeasure(): OperationMeasure {
  const measurers = Object.fromEntries(Object.entries(FONTS).map(([font, [weight, size]]) => [font, createTextMeasurer(`${weight} ${size}px ${FAMILY}`, size)]));
  const known = new Map<string, number>();
  return (text, font) => {
    const shown = font === 'figures' || font === 'strongFigures' ? text.replace(/\d/g, '0') : text;
    const key = `${font}:${shown}`;
    if (!known.has(key)) known.set(key, measurers[font](shown));
    return known.get(key)!;
  };
}

const isGroup = <Row,>(col: OperationColumnDef<Row>): col is Extract<OperationColumnDef<Row>, { children: unknown }> => 'children' in col;
export const operationLeaves = <Row,>(columns: ReadonlyArray<OperationColumnDef<Row>>): OperationColumn<Row>[] => columns.flatMap((col) => (isGroup(col) ? col.children : [col]));
export const operationColumnId = (col: ColDef) => col.colId ?? col.field ?? '';

/** The width a title needs on two lines at most, cut at a plain space, a word never cut. */
export function twoLineWidth(text: string, font: OperationFont, measure: OperationMeasure): number {
  const words = text.split(' ').filter(Boolean);
  let best = measure(text, font);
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

const withPadding = (width: number) => Math.ceil(width) + TEXT_SAFETY + 2 * OPERATION_CELL_PADDING;

/** A column's width, and whether its title takes two lines at that width. */
export type OperationColumnSize = { id: string; width: number; twoLineTitle: boolean };

/**
 * Each column's width, from the texts of every row given (not only those on screen): its longest text on
 * one line, and its title on two lines at most beside the sort arrow. The name keeps between 160 and
 * 280 px; an amount takes at least 88 px.
 */
export function operationColumnSizes<Row>(columns: ReadonlyArray<OperationColumnDef<Row>>, rows: ReadonlyArray<Row>, measure: OperationMeasure, totals: ReadonlyArray<Row> = []): OperationColumnSize[] {
  return operationLeaves(columns).map((col) => {
    const id = operationColumnId(col);
    const { fit } = col;
    if (!fit) return { id, width: col.width ?? col.minWidth ?? 0, twoLineTitle: false };
    const title = col.headerName ?? '';
    const arrow = col.sortable === false ? 0 : SORT_ICON;
    // The totals at the foot are drawn in bold, whatever their column.
    const fontOf = (bold: boolean): OperationFont => (fit.kind === 'amount' ? (bold ? 'strongFigures' : 'figures') : bold ? 'strong' : 'cell');
    const strong = fit.kind !== 'name' && !!fit.strong;
    let longest = 0;
    for (const [list, bold] of [[rows, strong], [totals, true]] as const) {
      for (const row of list) {
        const notes = fit.kind === 'name' ? fit.notes?.(row) ?? [] : [];
        longest = Math.max(longest, measure(cellText(col, row), fontOf(bold)) + notes.reduce((sum, note) => sum + NOTE_GAP + measure(note, 'note'), 0));
      }
    }
    let width = withPadding(Math.max(longest, twoLineWidth(title, 'header', measure) + arrow));
    if (fit.kind === 'amount') width = Math.max(width, AMOUNT_FLOOR);
    if (fit.kind === 'name') width = Math.min(Math.max(width, NAME_MIN), NAME_MAX);
    return { id, width, twoLineTitle: withPadding(measure(title, 'header') + arrow) > width };
  });
}

/** The grid's width: its columns, its borders and the band of a vertical scroll bar. */
export function operationGridWidth(sizes: ReadonlyArray<OperationColumnSize>): number {
  return sizes.reduce((sum, size) => sum + size.width, 0) + GRID_BORDERS + OPERATION_SCROLL_BAR;
}

/**
 * The grid's height for its rows (lines and totals), its title rows and the band of its horizontal bar, which
 * is always there (`OperationGrid`). AG Grid gives the title rows one pixel more than their heights.
 */
export function operationGridHeight({ rows, groups, twoLineTitles }: { rows: number; groups: boolean; twoLineTitles: boolean }): number {
  return (groups ? OPERATION_GROUP_HEADER_HEIGHT : 0)
    + (twoLineTitles ? OPERATION_TWO_LINE_HEADER_HEIGHT : OPERATION_HEADER_HEIGHT) + 1
    + rows * OPERATION_ROW_HEIGHT + OPERATION_SCROLL_BAR + GRID_BORDERS;
}
