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
 * The page waited from the first drawing after the change (`start`, an index in the journal) until its
 * answer: every drawing in between keeps the last complete image drawn before (`before`) whole under the
 * wait (its lines with their values and statuses, its totals, its titles, its filters in place, inactive,
 * with their counts, every column at least as wide), with the action and the export off when the journal
 * holds them. Returns how many drawings waited.
 */
export function expectStillWhileWaiting(entries: OperationJournalEntry[], start: number, before: OperationDrawing): number {
  const widths = gridLeafWidths(before.grid!.props);
  const after = operationDrawings(entries, start);
  const end = after.findIndex((drawing) => drawing.grid && !drawing.grid.props.loading);
  // The first drawing that does not wait shows the answer of the options chosen, its filters active: an
  // answer already read (lines and preview in the cache) shows from the first drawing.
  expect(end).toBeGreaterThanOrEqual(0);
  expect(after[end].filters?.disabled).toBe(false);
  for (const drawing of after.slice(0, end)) {
    expect(drawing.grid?.props.loading).toBe(true);
    expect(drawing.grid!.props.rowData).toEqual(before.grid!.props.rowData);
    expect(drawing.grid!.props.pinnedBottomRowData).toEqual(before.grid!.props.pinnedBottomRowData);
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
