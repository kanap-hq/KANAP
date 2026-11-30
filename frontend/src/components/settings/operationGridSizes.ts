import type { ColDef, ColGroupDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { createTextMeasurer } from '../../pages/reports/reportValueWidth';

/**
 * How a column of an operation grid takes its width from the texts it shows (`operationColumnSizes`):
 * - `name`: the line's name, on one line, cut when it runs out of room; its `notes` follow it in a smaller
 *   font. It takes the room first, up to 280 px, and again up to its widest name once the labels have theirs.
 * - `amount`: figures, each on one line.
 * - `value`: a short word (the line's type), on one line.
 * - `status`: a short word or two, each on one line.
 * - `label`: a method, on two lines at most, and on one when the room allows. Labels of one `share` take
 *   one width: the widest their texts want.
 * `strong` measures the texts in the bold the cells give them. A column other than the name grows beyond
 * its smallest width only to hold its title on one line (`operationColumnWidths`).
 */
export type OperationFit<Row = any> =
  | { kind: 'name'; min: number; notes?: (row: Row) => string[] }
  | { kind: 'amount'; strong?: boolean }
  | { kind: 'value' }
  | { kind: 'status'; strong?: boolean }
  | { kind: 'label'; share?: string; strong?: boolean };

/** A column of an operation grid, with what it shows (`fit`); a column without it keeps its own width. */
export type OperationColumn<Row = any> = ColDef<Row> & { fit?: OperationFit<Row> };
/** A column, or a group of columns under one title. */
export type OperationColumnDef<Row = any> = OperationColumn<Row> | (Omit<ColGroupDef<Row>, 'children'> & { children: OperationColumn<Row>[] });

/**
 * The fonts of the grid's texts: a cell, a bold cell, an amount's cell and a bold one (tabular figures,
 * wider than the figures of text), a column title, a note after a name.
 */
export type OperationFont = 'cell' | 'strong' | 'figures' | 'strongFigures' | 'header' | 'note';
/** Every font, in the order of the grid's probe. */
export const OPERATION_FONTS: readonly OperationFont[] = ['cell', 'strong', 'figures', 'strongFigures', 'header', 'note'];
/** A text's width in pixels, in one of the grid's fonts. */
export type OperationMeasurer = (text: string, font: OperationFont) => number;
/** The measurer, and the width of the sort arrow beside a column title. */
export type OperationTextMetrics = { measure: OperationMeasurer; sortIcon: number };

/**
 * What a column needs (`min`, its texts whole) and wants (`desired`), the room it takes in turn (`grows`,
 * with the labels of its `share`), and its title: the width that holds it on one line beside the sort
 * arrow (`titleOneLine`), and its two lines when it has two (`titleCut`, cut by a line break).
 */
export type OperationColumnSize = {
  id: string;
  min: number;
  desired: number;
  grows: 'name' | 'label' | null;
  share?: string;
  title: string;
  titleOneLine: number;
  titleCut: string | null;
};

/** The cell padding on each side, borders included: the grid sets it (`OperationGrid`). */
export const OPERATION_CELL_PADDING = 10;
/** The size of a note after a line's name. */
export const OPERATION_NOTE_FONT_SIZE = 12;
/**
 * Pixels kept beyond every measured text: the measure and the page round differently by a pixel or so
 * (subpixel text, a display scale of 1.5, a browser zoom), and a value one pixel short is cut.
 */
const TEXT_SAFETY = 2;
/** The grid's left and right borders. */
const GRID_BORDERS = 2;
/** An amount column is never narrower: a column of small figures stays a column. */
const AMOUNT_FLOOR = 88;
/** The width the name takes before the labels take theirs. */
const NAME_FIRST = 280;
/** The widest the name wants to be: beyond, the titles take their room, then the name the rest. */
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
 * A text on two lines at most: cut at the plain space that leaves the narrowest longer line, its width and
 * its two lines (`null` for a single word). A non-breaking space keeps its words together, and a word is
 * never cut.
 */
function twoLines(text: string, font: OperationFont, measure: OperationMeasurer): { width: number; lines: [string, string] | null } {
  const words = text.split(' ').filter(Boolean);
  if (words.length <= 1) return { width: words.length ? measure(words[0], font) : 0, lines: null };
  let best = { width: Infinity, lines: null as [string, string] | null };
  for (let cut = 1; cut < words.length; cut += 1) {
    const lines: [string, string] = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    const width = Math.max(measure(lines[0], font), measure(lines[1], font));
    if (width < best.width) best = { width, lines };
  }
  return best;
}

/** The width a text needs on two lines at most (`twoLines`). */
export function twoLineWidth(text: string, font: OperationFont, measure: OperationMeasurer): number {
  return twoLines(text, font, measure).width;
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
const withPadding = (width: number) => Math.ceil(width) + TEXT_SAFETY + 2 * OPERATION_CELL_PADDING;

function columnSize<Row>(col: OperationColumn<Row>, rows: ReadonlyArray<Row>, { measure, sortIcon }: OperationTextMetrics): OperationColumnSize {
  const id = operationColumnId(col);
  const { fit } = col;
  const title = col.headerName ?? '';
  if (!fit) {
    const width = col.minWidth ?? col.width ?? 0;
    return { id, min: width, desired: width, grows: null, title, titleOneLine: width, titleCut: null };
  }
  // The title on two lines at most, beside the arrow a click may put there: sorting a column changes
  // neither a width nor the header's height.
  const arrow = col.sortable === false ? 0 : sortIcon;
  const titleLines = twoLines(title, 'header', measure);
  const header = titleLines.width + arrow;
  const titled = { title, titleOneLine: withPadding(measure(title, 'header') + arrow), titleCut: titleLines.lines ? titleLines.lines.join('\n') : null };
  if (fit.kind === 'name') {
    let longest = 0;
    for (const row of rows) {
      const notes = fit.notes?.(row) ?? [];
      longest = Math.max(longest, measure(cellText(col, row), 'cell') + notes.reduce((sum, note) => sum + NOTE_GAP + measure(note, 'note'), 0));
    }
    const min = Math.max(fit.min, withPadding(header));
    return { id, min, desired: Math.max(min, Math.min(withPadding(longest), NAME_WANTS_AT_MOST)), grows: 'name', ...titled };
  }
  // How many rows carry each text.
  const counts = new Map<string, number>();
  for (const row of rows) {
    const text = cellText(col, row);
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const texts = [...counts.keys()];
  const strong = fit.kind !== 'value' && fit.strong;
  const font: OperationFont = fit.kind === 'amount' ? (strong ? 'strongFigures' : 'figures') : strong ? 'strong' : 'cell';
  const oneLine = widest(texts, (text) => measure(text, font));
  if (fit.kind === 'label') {
    // The label most rows carry holds on one line, so most rows keep one line; every other on two at most.
    // Between labels as frequent, the narrowest.
    let usual = '';
    for (const [text, count] of counts) {
      const most = counts.get(usual) ?? 0;
      if (count > most || (count === most && measure(text, font) < measure(usual, font))) usual = text;
    }
    const min = withPadding(Math.max(header, usual ? measure(usual, font) : 0, widest(texts, (text) => twoLineWidth(text, font, measure))));
    return { id, min, desired: Math.max(min, withPadding(oneLine)), grows: 'label', share: fit.share ?? id, ...titled };
  }
  const min = Math.max(fit.kind === 'amount' ? AMOUNT_FLOOR : 0, withPadding(Math.max(header, oneLine)));
  return { id, min, desired: min, grows: null, ...titled };
}

/**
 * What each column needs and wants, from the texts of every row of the list (not only those on screen),
 * measured in the grid's fonts. A column needs its texts whole: an amount, a type or a status on one line,
 * a method on two lines at most, a title on two lines at most, each cut only between words, and the cell
 * padding. A method wants its longest text on one line; the name wants its widest name, with its notes,
 * up to 360 px.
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
 * The width AG Grid reports for the grid (inside its borders) in a page that gives it `available` px:
 * the grid keeps to the frame or takes the content area by its columns (`operationGridWidth`).
 */
export function operationGridRoom(available: number, minWidth: number): number {
  return Math.min(available, operationGridWidth(minWidth) ?? Number.POSITIVE_INFINITY) - GRID_BORDERS;
}

/** The columns of each title shown more than once (two groups name their columns alike), by title. */
function sharedTitles(sizes: ReadonlyArray<OperationColumnSize>): OperationColumnSize[][] {
  const byTitle = new Map<string, OperationColumnSize[]>();
  for (const size of sizes) {
    if (size.grows === 'name' || !size.title) continue;
    byTitle.set(size.title, [...(byTitle.get(size.title) ?? []), size]);
  }
  return [...byTitle.values()].filter((set) => set.length > 1);
}

/**
 * The columns' widths, by id, in a grid `gridWidth` wide (their smallest widths before it is measured, or
 * when it is narrower). The room beyond the smallest widths goes, in turn:
 * 1. to the name, up to 280 px (or its widest name, when narrower);
 * 2. to the labels of a share, all at once and at one width, the widest their texts want on one line,
 *    when the room holds it; otherwise they keep their smallest widths;
 * 3. to a title shown in two columns, for both to hold it on one line when one of them does already and
 *    the room holds it;
 * 4. to the name, up to its widest name (360 px at most);
 * 5. to the titles still on two lines, each one whole, the cheapest first;
 * 6. and what is left to the name.
 * Each part is a whole pixel, and the pixels left go to the name, so the columns fill the grid exactly.
 */
export function operationColumnWidths(sizes: ReadonlyArray<OperationColumnSize>, gridWidth: number | null): Record<string, number> {
  const widths: Record<string, number> = Object.fromEntries(sizes.map((size) => [size.id, size.min]));
  let room = gridWidth == null ? 0 : gridWidth - operationGridMinWidth(sizes);
  if (room <= 0) return widths;
  const nameSize = sizes.find((size) => size.grows === 'name');
  const growName = (upTo: number) => {
    if (!nameSize) return;
    const step = Math.max(0, Math.min(room, upTo - widths[nameSize.id]));
    widths[nameSize.id] += step;
    room -= step;
  };
  growName(Math.min(nameSize?.desired ?? 0, NAME_FIRST));

  // The labels of a share take the widest their texts want, all of them or none: a label still on two
  // lines gains nothing from the room it would take from the name.
  const shares = new Map<string, OperationColumnSize[]>();
  for (const size of sizes) {
    if (size.grows !== 'label') continue;
    const share = size.share ?? size.id;
    shares.set(share, [...(shares.get(share) ?? []), size]);
  }
  const reach = (set: OperationColumnSize[]) => Math.max(...set.map((size) => size.desired));
  const cost = (set: OperationColumnSize[]) => set.reduce((sum, size) => sum + Math.max(0, reach(set) - widths[size.id]), 0);
  for (const set of [...shares.values()].sort((one, other) => cost(one) - cost(other))) {
    if (cost(set) === 0 || cost(set) > room) continue;
    room -= cost(set);
    for (const size of set) widths[size.id] = Math.max(widths[size.id], reach(set));
  }

  // A title on one line in some of its columns: the others follow when the room allows.
  const lift = (set: OperationColumnSize[]) => set.reduce((sum, size) => sum + Math.max(0, size.titleOneLine - widths[size.id]), 0);
  const raise = (set: OperationColumnSize[]) => {
    room -= lift(set);
    for (const size of set) widths[size.id] = Math.max(widths[size.id], size.titleOneLine);
  };
  const shared = sharedTitles(sizes);
  const mixed = shared.filter((set) => set.some((size) => widths[size.id] >= size.titleOneLine) && lift(set) > 0);
  for (const set of mixed.sort((a, b) => lift(a) - lift(b))) if (lift(set) <= room) raise(set);

  growName(nameSize?.desired ?? 0);

  // Then every title whole, its columns together, the cheapest first.
  const inShared = new Set(shared.flat().map((size) => size.id));
  const titles = [
    ...shared,
    ...sizes.filter((size) => size.grows !== 'name' && !inShared.has(size.id)).map((size) => [size]),
  ].filter((set) => lift(set) > 0);
  for (const set of titles.sort((a, b) => lift(a) - lift(b))) if (lift(set) <= room) raise(set);

  const rest = nameSize ?? sizes.find((size) => size.grows);
  if (rest) widths[rest.id] += room;
  return widths;
}

/**
 * The titles to show on their two lines, by column id: a title shown in two columns that does not hold on
 * one line in both, cut at the same place in each, so both take as many lines.
 */
export function operationTitleCuts(sizes: ReadonlyArray<OperationColumnSize>, widths: Record<string, number>): Record<string, string> {
  const cuts: Record<string, string> = {};
  for (const set of sharedTitles(sizes)) {
    if (set.every((size) => widths[size.id] >= size.titleOneLine)) continue;
    for (const size of set) if (size.titleCut) cuts[size.id] = size.titleCut;
  }
  return cuts;
}

/**
 * Where each font is read on the grid's probe (`OperationGrid`): a span inside the grid box, in a cell
 * of the class and weight the column's cells have. An amount's cell is right-aligned, which gives its
 * tabular figures (`ag-grid-overrides.css`).
 */
export const OPERATION_FONT_PROBES: Record<OperationFont, { className: string; style?: Record<string, string | number> }> = {
  cell: { className: 'ag-cell' },
  strong: { className: 'ag-cell', style: { fontWeight: 500 } },
  figures: { className: 'ag-cell ag-right-aligned-cell' },
  strongFigures: { className: 'ag-cell ag-right-aligned-cell', style: { fontWeight: 500 } },
  header: { className: 'ag-header-cell-text' },
  note: { className: 'ag-cell', style: { fontSize: OPERATION_NOTE_FONT_SIZE } },
};

const number = (value: string | undefined, fallback: number) => {
  const parsed = parseFloat(value ?? '');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/** Without layout (jsdom): a canvas in each font the probe computes, or an estimate from the characters. */
function canvasMeasurers(probe: HTMLElement | null): Record<OperationFont, (text: string) => number> {
  const view = probe?.ownerDocument.defaultView;
  const fontOf = (font: OperationFont, size: number, weight: number) => {
    const span = probe?.querySelector<HTMLElement>(`[data-font="${font}"]`);
    const style = span && view ? view.getComputedStyle(span) : null;
    const px = number(style?.fontSize, size);
    return createTextMeasurer(`${style?.fontWeight || weight} ${px}px ${style?.fontFamily || 'sans-serif'}`, px);
  };
  return {
    cell: fontOf('cell', 13, 400),
    strong: fontOf('strong', 13, 500),
    figures: fontOf('figures', 13, 400),
    strongFigures: fontOf('strongFigures', 13, 500),
    header: fontOf('header', 11, 500),
    note: fontOf('note', OPERATION_NOTE_FONT_SIZE, 400),
  };
}

/** On the page: each text laid out in its cell's span, as wide as the page draws it; `null` without layout. */
function layoutMeasurers(probe: HTMLElement | null): Record<OperationFont, (text: string) => number> | null {
  if (!probe) return null;
  const spans = Object.fromEntries(OPERATION_FONTS.map((font) => [font, probe.querySelector<HTMLElement>(`[data-font="${font}"]`)]));
  if (OPERATION_FONTS.some((font) => !spans[font])) return null;
  const measureIn = (span: HTMLElement) => (text: string) => {
    span.textContent = text;
    return span.getBoundingClientRect().width;
  };
  if (!(measureIn(spans.cell!)('0') > 0)) return null;
  return Object.fromEntries(OPERATION_FONTS.map((font) => [font, measureIn(spans[font]!)])) as Record<OperationFont, (text: string) => number>;
}

/**
 * The grid's measurer, on its probe: each text laid out in the font of its cell (family, size, weight,
 * tabular figures, and whatever else the theme sets), so the measure is the page's. Without layout
 * (jsdom), a canvas, or an estimate from the characters. Each text is measured once. The sort arrow's
 * width is the theme's icon and its gap.
 */
export function createOperationTextMetrics(probe: HTMLElement | null = null): OperationTextMetrics {
  const measurers = layoutMeasurers(probe) ?? canvasMeasurers(probe);
  const style = probe?.ownerDocument.defaultView?.getComputedStyle(probe);
  const sortIcon = number(style?.getPropertyValue('--ag-icon-size'), 16) + number(style?.getPropertyValue('--ag-grid-size'), 8);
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
  return { measure, sortIcon };
}
