import { expect } from 'vitest';

/**
 * One part of an operation page as a test's mocks see it drawn: the panel (its action), the export, the
 * filters by effect, the grid. React draws them in this order, the panel first.
 */
export type OperationJournalEntry =
  | { kind: 'panel'; disabled?: boolean }
  | { kind: 'export'; disabled?: boolean }
  | { kind: 'filters'; disabled: boolean; effects: string[] }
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

/**
 * The page waited from the first drawing after the change (`start`, an index in the journal) until its
 * answer: every drawing in between keeps the last complete image drawn before (`before`) whole under the
 * wait (its lines with their values and statuses, every cell as it reads, its totals, its titles, its filters in place, inactive,
 * with their counts, every column at least as wide), with the action and the export off when the journal
 * holds them. An answer the page cannot have in its cache comes after one drawing under the wait at least;
 * `fromCache` names the case whose answer is all read already, which may show from the first drawing.
 * Returns how many drawings waited.
 */
export function expectStillWhileWaiting(
  entries: OperationJournalEntry[],
  start: number,
  before: OperationDrawing,
  { fromCache = false }: { fromCache?: boolean } = {},
): number {
  const widths = gridLeafWidths(before.grid!.props);
  const after = operationDrawings(entries, start);
  const end = after.findIndex((drawing) => drawing.grid && !drawing.grid.props.loading);
  // The first drawing that does not wait shows the answer of the options chosen, its filters active.
  if (fromCache) expect(end).toBeGreaterThanOrEqual(0);
  else expect(end).toBeGreaterThan(0);
  expect(after[end].filters?.disabled).toBe(false);
  for (const drawing of after.slice(0, end)) {
    expect(drawing.grid?.props.loading).toBe(true);
    expect(drawing.grid!.props.rowData).toEqual(before.grid!.props.rowData);
    expect(drawing.grid!.props.pinnedBottomRowData).toEqual(before.grid!.props.pinnedBottomRowData);
    // Every cell reads as before, each column through its own getter: none follows what is read meanwhile.
    expect(gridCells(drawing.grid!.props)).toEqual(gridCells(before.grid!.props));
    expect(gridTitles(drawing.grid!.props)).toEqual(gridTitles(before.grid!.props));
    expect(drawing.filters).toMatchObject({ disabled: true, effects: before.filters!.effects });
    if (drawing.panel) expect(drawing.panel.disabled).toBe(true);
    if (drawing.export) expect(drawing.export.disabled).toBe(true);
    for (const [id, width] of Object.entries(gridLeafWidths(drawing.grid!.props))) {
      if (widths[id] !== undefined) expect(width).toBeGreaterThanOrEqual(widths[id]);
    }
  }
  return end;
}

/**
 * After a failure the page holds nothing: from the first drawing after the change (`start`) until its
 * answer, the grid is empty under the wait (no line, no total, no filter counted), with the action and the
 * export off. Returns how many drawings waited.
 */
export function expectEmptyWhileWaiting(entries: OperationJournalEntry[], start: number): number {
  const after = operationDrawings(entries, start);
  const end = after.findIndex((drawing) => drawing.grid && !drawing.grid.props.loading);
  expect(end).toBeGreaterThan(0);
  expect(after[end].filters?.disabled).toBe(false);
  for (const drawing of after.slice(0, end)) {
    expect(drawing.grid?.props.loading).toBe(true);
    expect(drawing.grid!.props.rowData).toEqual([]);
    expect(drawing.grid!.props.pinnedBottomRowData ?? []).toEqual([]);
    if (drawing.filters) expect(drawing.filters).toMatchObject({ disabled: true, effects: [] });
    if (drawing.panel) expect(drawing.panel.disabled).toBe(true);
    if (drawing.export) expect(drawing.export.disabled).toBe(true);
  }
  return end;
}
