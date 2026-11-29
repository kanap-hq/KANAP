import { expect } from 'vitest';

/**
 * One part of an operation page as a test's mocks see it drawn: the panel (its action), the export, the
 * filters by effect, the grid. React draws them in this order, the panel first.
 */
export type OperationJournalEntry =
  | { kind: 'panel'; disabled?: boolean; summary?: string; result?: string }
  | { kind: 'export'; disabled?: boolean }
  | { kind: 'filters'; disabled: boolean; effects: string[]; value?: string }
  | { kind: 'grid'; props: any };

export type OperationDrawing = {
  panel?: Extract<OperationJournalEntry, { kind: 'panel' }>;
  export?: Extract<OperationJournalEntry, { kind: 'export' }>;
  filters?: Extract<OperationJournalEntry, { kind: 'filters' }>;
  grid?: Extract<OperationJournalEntry, { kind: 'grid' }>;
};

/** The page's drawings since an entry of the journal, each from its panel on. */
export function operationDrawings(entries: OperationJournalEntry[], from = 0): OperationDrawing[] {
  const list: OperationDrawing[] = [];
  for (const entry of entries.slice(from)) {
    if (entry.kind === 'panel' || list.length === 0) list.push({});
    (list[list.length - 1] as Record<string, OperationJournalEntry>)[entry.kind] = entry;
  }
  return list;
}

/** The page's last drawing. */
export function lastDrawing(entries: OperationJournalEntry[]): OperationDrawing {
  const list = operationDrawings(entries);
  return list[list.length - 1];
}

/** The width of each of the grid's columns, by id. */
export function gridLeafWidths(props: any): Record<string, number> {
  return Object.fromEntries(props.columnDefs
    .flatMap((col: any) => col.children ?? [col])
    .map((col: any) => [col.colId ?? col.field, col.width]));
}

/** The filters the page shows, by effect with their counts, as the journal writes them. */
export function journalFilters(effects: Array<{ id: string; count: number }>): string[] {
  return effects.filter((effect) => effect.count > 0).map((effect) => `${effect.id} ${effect.count}`);
}

/** A panel's summary as the journal writes it: its text, or `[node]` for a sentence with a link. */
export function journalSummary(summary: unknown): string {
  if (summary == null) return '';
  return typeof summary === 'string' ? summary : '[node]';
}

/** The grid's titles, groups and columns, in their order. */
function gridTitles(props: any): string[] {
  return props.columnDefs.flatMap((col: any) => [col.headerName, ...(col.children ?? []).map((child: any) => child.headerName)]);
}

/**
 * Every cell of the grid as it reads, line by line and column by column (its value through the column's
 * getter and formatter), the totals at its foot included.
 */
export function gridCells(props: any): string[][] {
  const leaves = props.columnDefs.flatMap((col: any) => col.children ?? [col]);
  const line = (row: any, node: any) => leaves.map((col: any) => {
    const value = col.valueGetter ? col.valueGetter({ data: row, node, colDef: col }) : row[col.field];
    const shown = col.valueFormatter ? col.valueFormatter({ value, data: row, node, colDef: col }) : value;
    return `${col.colId ?? col.field}=${String(shown ?? '')}`;
  });
  return [
    ...(props.rowData ?? []).map((row: any) => line(row, {})),
    ...(props.pinnedBottomRowData ?? []).map((row: any) => line(row, { rowPinned: 'bottom' })),
  ];
}

/** The image a grid shows: its lines, totals, cells as they read and titles. */
function gridImage(props: any): string {
  return JSON.stringify([props.rowData, props.pinnedBottomRowData ?? [], gridCells(props), gridTitles(props)]);
}

/** What lies outside the grid in a drawing: the filters, the panel's action, summary and result, the export. */
function outside(drawing: OperationDrawing) {
  return {
    filters: drawing.filters && { disabled: drawing.filters.disabled, effects: drawing.filters.effects, value: drawing.filters.value },
    panel: drawing.panel && { disabled: drawing.panel.disabled, summary: drawing.panel.summary, result: drawing.panel.result },
    export: drawing.export && { disabled: drawing.export.disabled },
  };
}

/**
 * The drawings of a wait (`waiting`, before the first one that does not wait, `answer`): the grid under the
 * wait shows `held` (a former image, or no line), then, once the page has given it the next image and
 * until the grid has drawn it, that image (`answer`'s); nothing outside the grid moves meanwhile, its
 * filters inactive, the action and the export off, the summary saying the wait. Returns how many drawings
 * showed the next image under the wait.
 */
function expectWait(waiting: OperationDrawing[], answer: OperationDrawing, held: (drawing: OperationDrawing) => void): number {
  const next = gridImage(answer.grid!.props);
  let painted = 0;
  for (const drawing of waiting) {
    expect(drawing.grid?.props.loading).toBe(true);
    if (painted === 0 && gridImage(drawing.grid!.props) !== next) held(drawing);
    else {
      expect(gridImage(drawing.grid!.props)).toBe(next);
      painted += 1;
    }
    expect(outside(drawing)).toEqual(outside(waiting[0]));
    if (drawing.filters) expect(drawing.filters.disabled).toBe(true);
    if (drawing.panel) {
      expect(drawing.panel.disabled).toBe(true);
      expect(drawing.panel.summary).toMatch(/operations\.calculating$/);
    }
    if (drawing.export) expect(drawing.export.disabled).toBe(true);
  }
  return painted;
}

/**
 * The first drawing that does not wait (`end`) shows the page's last image, its filters active, and no
 * drawing after it waits again: a drawing that ends the wait on another image is no answer.
 */
function expectAnswer(after: OperationDrawing[], end: number): void {
  const last = [...after].reverse().find((drawing) => drawing.grid)!;
  expect(after[end].filters?.disabled).toBe(false);
  expect(gridImage(after[end].grid!.props)).toBe(gridImage(last.grid!.props));
  for (const drawing of after.slice(end + 1)) {
    if (drawing.grid) expect(drawing.grid.props.loading).toBe(false);
    if (drawing.filters) expect(drawing.filters.disabled).toBe(false);
  }
}

/**
 * The page waited from the first drawing after the change (`start`, an index in the journal) until its
 * answer: every drawing in between keeps the last complete image drawn before (`before`) whole under the
 * wait (its lines with their values and statuses, every cell as it reads, its totals, its titles, its filters in place, inactive,
 * with their counts, every column at least as wide), with the action and the export off when the journal
 * holds them; then, until the grid has drawn the next image, that image in the grid and nothing outside
 * it moved (`expectWait`; `drawnLate` asks for one drawing of it at least). An answer the page cannot have in its cache comes after one drawing under the wait at least;
 * `fromCache` names the case whose answer is all read already, which may show from the first drawing.
 * Returns how many drawings waited.
 */
export function expectStillWhileWaiting(
  entries: OperationJournalEntry[],
  start: number,
  before: OperationDrawing,
  { fromCache = false, drawnLate = false }: { fromCache?: boolean; drawnLate?: boolean } = {},
): number {
  const widths = gridLeafWidths(before.grid!.props);
  const after = operationDrawings(entries, start);
  const end = after.findIndex((drawing) => drawing.grid && !drawing.grid.props.loading);
  // The first drawing that does not wait shows the answer of the options chosen, its filters active.
  if (fromCache) expect(end).toBeGreaterThanOrEqual(0);
  else expect(end).toBeGreaterThan(0);
  expectAnswer(after, end);
  if (end > 0) expect(after[0].filters).toMatchObject({ effects: before.filters!.effects, value: before.filters!.value });
  const painted = expectWait(after.slice(0, end), after[end], (drawing) => {
    expect(drawing.grid!.props.rowData).toEqual(before.grid!.props.rowData);
    expect(drawing.grid!.props.pinnedBottomRowData).toEqual(before.grid!.props.pinnedBottomRowData);
    // Every cell reads as before, each column through its own getter: none follows what is read meanwhile.
    expect(gridCells(drawing.grid!.props)).toEqual(gridCells(before.grid!.props));
    expect(gridTitles(drawing.grid!.props)).toEqual(gridTitles(before.grid!.props));
  });
  for (const drawing of after.slice(0, end)) {
    for (const [id, width] of Object.entries(gridLeafWidths(drawing.grid!.props))) {
      if (widths[id] !== undefined) expect(width).toBeGreaterThanOrEqual(widths[id]);
    }
  }
  if (drawnLate) expect(painted).toBeGreaterThan(0);
  return end;
}

/**
 * After a failure the page holds nothing: from the first drawing after the change (`start`) until its
 * answer, the grid is empty under the wait (no line, no total, no filter counted), with the action and the
 * export off, then shows the next image until it has drawn it, nothing outside it moved. Returns how many drawings waited.
 */
export function expectEmptyWhileWaiting(entries: OperationJournalEntry[], start: number): number {
  const after = operationDrawings(entries, start);
  const end = after.findIndex((drawing) => drawing.grid && !drawing.grid.props.loading);
  expect(end).toBeGreaterThan(0);
  expectAnswer(after, end);
  if (end > 0 && after[0].filters) expect(after[0].filters.effects).toEqual([]);
  expectWait(after.slice(0, end), after[end], (drawing) => {
    expect(drawing.grid!.props.rowData).toEqual([]);
    expect(drawing.grid!.props.pinnedBottomRowData ?? []).toEqual([]);
  });
  return end;
}
