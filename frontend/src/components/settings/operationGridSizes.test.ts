import { describe, expect, it } from 'vitest';
import {
  operationColumnSizes,
  operationColumnWidths,
  operationGridMinWidth,
  operationGridWidth,
  twoLineWidth,
  type OperationColumnDef,
  type OperationMeasurer,
  type OperationTextMetrics,
} from './operationGridSizes';

/** A text's width: so many pixels a character, by font (figures in the tabular figures the amounts show). */
const PER_CHAR = { cell: 7, strong: 8, figures: 9, strongFigures: 10, header: 5, note: 6 } as const;
const measure: OperationMeasurer = (text, font) => text.length * PER_CHAR[font];
const metrics: OperationTextMetrics = { measure, sortIcon: 24 };
/** The 10 px of padding on each side, and 2 px of safety beyond every measured text. */
const AROUND = 22;

type Row = { name: string; nature: string; source: string; after: string; status: string; method: string; prorated?: boolean };

const name: OperationColumnDef<Row> = {
  field: 'name', headerName: 'Line', fit: { kind: 'name', min: 200, notes: (row) => (row.prorated ? ['Prorated'] : []) },
};
const nature: OperationColumnDef<Row> = { field: 'nature', headerName: 'Line type', fit: { kind: 'value' } };
const source: OperationColumnDef<Row> = { field: 'source', headerName: 'Source', initialSort: 'desc', fit: { kind: 'amount' } };
const after: OperationColumnDef<Row> = { field: 'after', headerName: 'After the copy', fit: { kind: 'amount', strong: true } };
const status: OperationColumnDef<Row> = { field: 'status', headerName: 'Status', fit: { kind: 'label', share: 'status', strong: true } };
const method: OperationColumnDef<Row> = { field: 'method', headerName: 'Source', fit: { kind: 'label', share: 'method' } };
const COLUMNS: OperationColumnDef<Row>[] = [name, nature, { headerName: 'Amounts', children: [source, after, status] }, { headerName: 'Allocations', children: [method] }];

const row = (over: Partial<Row>): Row => ({ name: 'Licences', nature: 'OPEX', source: '1 000', after: '1 000', status: 'To copy', method: 'Default', ...over });
const sizesOf = (rows: Row[], columns: OperationColumnDef<Row>[] = COLUMNS) => Object.fromEntries(operationColumnSizes(columns, rows, metrics).map((size) => [size.id, size]));

describe('twoLineWidth', () => {
  it('cuts a text at the space that leaves the narrowest of its two lines', () => {
    // "Manual by" (9) and "company" (7) beat "Manual" (6) and "by company" (10).
    expect(twoLineWidth('Manual by company', 'cell', measure)).toBe(9 * 7);
  });

  it('keeps a single word whole', () => {
    expect(twoLineWidth('Mitarbeiterzahl', 'cell', measure)).toBe(15 * 7);
  });

  it('breaks only at a plain space: a non-breaking space holds its words together', () => {
    // "Skipped" and its colon stay together on the first line.
    expect(twoLineWidth('Skipped : nothing', 'cell', measure)).toBe(9 * 7);
  });
});

describe('operationColumnSizes', () => {
  it('keeps on one line the label most rows carry, and every other label on two lines at most', () => {
    const rows = [row({ method: 'Default' }), row({ method: 'Default' }), row({ method: 'Manual by company' })];
    // "Default" on one line (7 characters) beats "Manual by / company" (9) here...
    expect(sizesOf(rows).method).toMatchObject({ min: 9 * 7 + AROUND, desired: 17 * 7 + AROUND, grows: 'method' });
    // ...and wins once it is the longer: "Por defecto" on one line, against "Manual / por empresa".
    const spanish = [row({ method: 'Por defecto' }), row({ method: 'Por defecto' }), row({ method: 'Manual por empresa' })];
    expect(sizesOf(spanish).method.min).toBe(11 * 7 + AROUND);
  });

  it('holds a long single word of a label on its line', () => {
    const { method: size } = sizesOf([row({ method: 'Mitarbeiterzahl' })]);
    expect(size).toMatchObject({ min: 15 * 7 + AROUND, desired: 15 * 7 + AROUND });
  });

  it('measures a strong label in the strong font', () => {
    const { status: size } = sizesOf([row({ status: 'To copy' }), row({ status: 'To copy' }), row({ status: 'Not valid in 2027' })]);
    // "To copy" on one line: 7 characters at 8 px; "Not valid / in 2027": 9.
    expect(size).toMatchObject({ min: 9 * 8 + AROUND, desired: 17 * 8 + AROUND, grows: 'status' });
  });

  it('keeps an amount on one line in the figures of its cell, its widest value and a safety margin setting its width', () => {
    const { source: size } = sizesOf([row({ source: '1 234 567 890,12' }), row({ source: '0' })]);
    expect(size).toMatchObject({ min: 16 * 9 + AROUND, desired: 16 * 9 + AROUND, grows: null });
  });

  it('measures a bold amount in bold figures, so the width always exceeds its widest value', () => {
    const { after: size } = sizesOf([row({ after: '243 646,50' })]);
    expect(size.min).toBe(10 * 10 + AROUND);
    expect(size.min - 20).toBeGreaterThan(measure('243 646,50', 'strongFigures'));
  });

  it('gives an amount at least 88 px', () => {
    expect(sizesOf([row({ source: '0' })]).source.min).toBe(88);
  });

  it('counts the sort arrow beside the title of every sortable column, sorted first or not', () => {
    const wide = { ...after, headerName: 'Budgetquellwerte' };
    const rows = [row({ after: '1' })];
    // 16 characters of title, then the arrow.
    expect(sizesOf(rows, [wide]).after.min).toBe(16 * 5 + 24 + AROUND);
    expect(sizesOf(rows, [{ ...wide, initialSort: 'desc' }]).after.min).toBe(16 * 5 + 24 + AROUND);
    expect(sizesOf(rows, [{ ...wide, sortable: false }]).after.min).toBe(16 * 5 + AROUND);
  });

  it('keeps a value on one line beside its title on two and the arrow', () => {
    // "CAPEX" (35 px) against "Line / type" (4 characters of title) and the arrow.
    expect(sizesOf([row({ nature: 'CAPEX' })]).nature).toMatchObject({ min: 4 * 5 + 24 + AROUND, grows: null });
    expect(sizesOf([row({ nature: 'CAPEXCAPEX' })]).nature.min).toBe(10 * 7 + AROUND);
  });

  it('gives the name its smallest width, and wants its widest name with its notes, up to 360 px', () => {
    expect(sizesOf([row({ name: 'Licences' })]).name).toMatchObject({ min: 200, desired: 200, grows: 'name' });
    // 30 characters, then the note "Prorated" after a 4 px gap.
    const prorated = sizesOf([row({ name: 'x'.repeat(30), prorated: true })]).name;
    expect(prorated.desired).toBe(30 * 7 + 4 + 8 * 6 + AROUND);
    expect(sizesOf([row({ name: 'x'.repeat(80) })]).name.desired).toBe(360);
  });

  it('reads every row, not only those on screen, through the column getters and formatters', () => {
    const rows = Array.from({ length: 500 }, (_, i) => row({ source: String(i) }));
    rows[499] = row({ source: '9'.repeat(20) });
    const formatted: OperationColumnDef<Row> = { ...source, valueGetter: (p) => p.data?.source, valueFormatter: (p) => `${p.value} EUR` };
    expect(sizesOf(rows, [formatted]).source.min).toBe(24 * 9 + AROUND);
  });
});

describe('operationColumnWidths', () => {
  const rows = [
    row({ name: 'x'.repeat(40), source: '220 049,20', after: '220 049,20', status: 'Not valid in 2027', method: 'Manual by company' }),
    row({}),
    row({}),
  ];
  const sizes = operationColumnSizes(COLUMNS, rows, metrics);
  const min = operationGridMinWidth(sizes);
  const mins = Object.fromEntries(sizes.map((size) => [size.id, size.min]));
  const wants = Object.fromEntries(sizes.map((size) => [size.id, size.desired]));

  it('adds the smallest widths and the grid borders', () => {
    expect(min).toBe(sizes.reduce((sum, size) => sum + size.min, 0) + 2);
  });

  it('keeps every column to its smallest width without room', () => {
    expect(operationColumnWidths(sizes, null)).toEqual(mins);
    expect(operationColumnWidths(sizes, min - 10)).toEqual(mins);
  });

  it('gives the room to the name first, up to its widest name', () => {
    const widths = operationColumnWidths(sizes, min + 50);
    expect(widths).toEqual({ ...mins, name: mins.name + 50 });
    expect(operationColumnWidths(sizes, min + wants.name - mins.name).name).toBe(wants.name);
  });

  it('then to the statuses, then to the methods, each up to its longest label on one line', () => {
    const nameFull = min + wants.name - mins.name;
    expect(operationColumnWidths(sizes, nameFull + 10)).toEqual({ ...mins, name: wants.name, status: mins.status + 10 });
    const statusFull = nameFull + wants.status - mins.status;
    expect(operationColumnWidths(sizes, statusFull + 10)).toEqual({ ...mins, name: wants.name, status: wants.status, method: mins.method + 10 });
  });

  it('gives the rest to the name; an amount or a type never grows', () => {
    const all = min + (wants.name - mins.name) + (wants.status - mins.status) + (wants.method - mins.method);
    const widths = operationColumnWidths(sizes, all + 300);
    expect(widths).toEqual({ ...wants, name: wants.name + 300 });
    expect(widths.source).toBe(mins.source);
    expect(widths.nature).toBe(mins.nature);
  });

  it('shares the room equally between columns of a kind, and fills the grid to the pixel', () => {
    const twoStatuses: OperationColumnDef<Row>[] = [name, status, { ...status, field: 'method', colId: 'other' }];
    const usual = row({ status: 'To copy', method: 'To copy' });
    const both = operationColumnSizes(twoStatuses, [usual, usual, row({ status: 'Not valid in 2027', method: 'Not valid in 2027' })], metrics);
    const base = operationGridMinWidth(both);
    const widths = operationColumnWidths(both, base + 7);
    expect(widths.status).toBe(widths.other);
    expect(widths.status - both[1].min).toBe(3);
    expect(Object.values(widths).reduce((sum, width) => sum + width, 0) + 2).toBe(base + 7);
  });
});

describe('operationGridWidth', () => {
  it('keeps to the 880 px frame the columns that hold there with room for the name', () => {
    expect(operationGridWidth(790)).toBe(880);
    expect(operationGridWidth(791)).toBeUndefined();
  });
});
