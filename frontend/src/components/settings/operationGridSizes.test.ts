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

/** A text's width: so many pixels a character, by font. */
const PER_CHAR = { cell: 7, strong: 8, header: 5, note: 6 } as const;
const measure: OperationMeasurer = (text, font) => text.length * PER_CHAR[font];
const metrics: OperationTextMetrics = { measure, sortIcon: 24 };

type Row = { name: string; nature: string; source: string; after: string; status: string; method: string; prorated?: boolean };

const name: OperationColumnDef<Row> = {
  field: 'name', headerName: 'Line', fit: { kind: 'name', min: 200, notes: (row) => (row.prorated ? ['Prorated'] : []) },
};
const nature: OperationColumnDef<Row> = { field: 'nature', headerName: 'Line type', fit: { kind: 'value' } };
const source: OperationColumnDef<Row> = { field: 'source', headerName: 'Budget 2026', initialSort: 'desc', fit: { kind: 'amount' } };
const after: OperationColumnDef<Row> = { field: 'after', headerName: 'Budget 2027, after the copy', fit: { kind: 'amount', strong: true } };
const status: OperationColumnDef<Row> = { field: 'status', headerName: 'Status', fit: { kind: 'label', share: 'status', strong: true } };
const method: OperationColumnDef<Row> = { field: 'method', headerName: 'Allocation 2027', fit: { kind: 'label', share: 'method' } };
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
    expect(twoLineWidth('Skipped\u00a0: nothing', 'cell', measure)).toBe(9 * 7);
  });
});

describe('operationColumnSizes', () => {
  it('gives a label the width of its longest label on two lines, and wants it on one', () => {
    const { method: size } = sizesOf([row({ method: 'Manual by company' }), row({ method: 'Default' })]);
    // "Manual by / company": 9 characters, then the 10 px of padding on each side.
    expect(size).toMatchObject({ min: 9 * 7 + 20, desired: 17 * 7 + 20, grows: 'method' });
  });

  it('holds a long single word of a label on its line', () => {
    const { method: size } = sizesOf([row({ method: 'Mitarbeiterzahl' })]);
    expect(size).toMatchObject({ min: 15 * 7 + 20, desired: 15 * 7 + 20 });
  });

  it('measures a strong label in the strong font', () => {
    const { status: size } = sizesOf([row({ status: 'Not valid in 2027' })]);
    // "Not valid / in 2027": 9 characters at 8 px.
    expect(size).toMatchObject({ min: 9 * 8 + 20, desired: 17 * 8 + 20, grows: 'status' });
  });

  it('keeps an amount on one line, its widest value setting its width', () => {
    const { source: size } = sizesOf([row({ source: '1 234 567 890,12' }), row({ source: '0' })]);
    expect(size).toMatchObject({ min: 16 * 7 + 20, desired: 16 * 7 + 20, grows: null });
  });

  it('gives an amount at least 88 px, and its header on two lines', () => {
    expect(sizesOf([row({ source: '0' })]).source.min).toBe(88);
    // "Budget 2027, / after the copy": 14 characters of header, wider than its values.
    expect(sizesOf([row({ after: '1' })]).after.min).toBe(Math.max(88, 14 * 5 + 20));
  });

  it('counts the sort arrow beside the header of the sorted column', () => {
    const wide = { ...source, headerName: 'Budgetquellwerte' };
    const sorted = sizesOf([row({ source: '1' })], [wide]).source;
    const plain = sizesOf([row({ source: '1' })], [{ ...wide, initialSort: undefined }]).source;
    expect(sorted.min).toBe(16 * 5 + 24 + 20);
    expect(plain.min).toBe(16 * 5 + 20);
  });

  it('keeps a value on one line beside its header on two', () => {
    // "CAPEX" (35 px) against "Line / type" (4 characters of header).
    expect(sizesOf([row({ nature: 'CAPEX' })]).nature).toMatchObject({ min: 5 * 7 + 20, grows: null });
    expect(sizesOf([row({ nature: 'X' })]).nature.min).toBe(4 * 5 + 20);
  });

  it('gives the name its smallest width, and wants its widest name with its notes, up to 360 px', () => {
    expect(sizesOf([row({ name: 'Licences' })]).name).toMatchObject({ min: 200, desired: 200, grows: 'name' });
    // 30 characters, then the note "Prorated" after a 4 px gap.
    const prorated = sizesOf([row({ name: 'x'.repeat(30), prorated: true })]).name;
    expect(prorated.desired).toBe(30 * 7 + 4 + 8 * 6 + 20);
    expect(sizesOf([row({ name: 'x'.repeat(80) })]).name.desired).toBe(360);
  });

  it('reads every row, not only those on screen, through the column getters and formatters', () => {
    const rows = Array.from({ length: 500 }, (_, i) => row({ source: String(i) }));
    rows[499] = row({ source: '9'.repeat(20) });
    const formatted: OperationColumnDef<Row> = { ...source, valueGetter: (p) => p.data?.source, valueFormatter: (p) => `${p.value} EUR` };
    expect(sizesOf(rows, [formatted]).source.min).toBe(24 * 7 + 20);
  });
});

describe('operationColumnWidths', () => {
  const rows = [
    row({ name: 'x'.repeat(40), source: '220 049,20', after: '220 049,20', status: 'Not valid in 2027', method: 'Manual by company' }),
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
    const both = operationColumnSizes(twoStatuses, [row({ status: 'Not valid in 2027', method: 'Not valid in 2027' })], metrics);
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
