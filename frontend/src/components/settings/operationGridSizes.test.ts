import { describe, expect, it } from 'vitest';
import deOps from '../../locales/de/ops.json';
import enOps from '../../locales/en/ops.json';
import esOps from '../../locales/es/ops.json';
import frOps from '../../locales/fr/ops.json';
import {
  operationColumnSizes,
  operationColumnWidths,
  operationGridMinWidth,
  operationGridWidth,
  operationTitleCuts,
  twoLineWidth,
  type OperationColumnDef,
  type OperationColumnSize,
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
const status: OperationColumnDef<Row> = { field: 'status', headerName: 'Status', fit: { kind: 'status', strong: true } };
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
    expect(sizesOf(rows).method).toMatchObject({ min: 9 * 7 + AROUND, desired: 17 * 7 + AROUND, grows: 'label', share: 'method' });
    // ...and wins once it is the longer: "Por defecto" on one line, against "Manual / por empresa".
    const spanish = [row({ method: 'Por defecto' }), row({ method: 'Por defecto' }), row({ method: 'Manual por empresa' })];
    expect(sizesOf(spanish).method.min).toBe(11 * 7 + AROUND);
  });

  it('holds a long single word of a label on its line', () => {
    const { method: size } = sizesOf([row({ method: 'Mitarbeiterzahl' })]);
    expect(size).toMatchObject({ min: 15 * 7 + AROUND, desired: 15 * 7 + AROUND });
  });

  it('keeps every status on one line, in the strong font, its title and the arrow included, and never widens it', () => {
    const { status: size } = sizesOf([row({ status: 'To copy' }), row({ status: 'To copy' }), row({ status: 'Not valid' })]);
    // "Not valid": 9 characters at 8 px, on one line.
    expect(size).toMatchObject({ min: 9 * 8 + AROUND, desired: 9 * 8 + AROUND, grows: null });
    const titled = { ...status, headerName: 'Statusinformation' };
    expect(sizesOf([row({ status: 'To copy' })], [titled]).status.min).toBe(17 * 5 + 24 + AROUND);
  });

  it('knows the width that holds a title on one line, beside the arrow, and the cut of its two lines', () => {
    // "After the copy": 14 characters; on two lines, "After" and "the copy" beat "After the" and "copy".
    expect(sizesOf([row({})]).after).toMatchObject({ title: 'After the copy', titleOneLine: 14 * 5 + 24 + AROUND, titleCut: 'After\nthe copy' });
    expect(sizesOf([row({})]).source).toMatchObject({ title: 'Source', titleOneLine: 6 * 5 + 24 + AROUND, titleCut: null });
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
  // The copy grid: the amounts and their status, then the methods, the last one titled as an amount.
  const methodOf = (field: 'method' | 'nature', colId: string, headerName: string): OperationColumnDef<Row> => ({
    field, colId, headerName, fit: { kind: 'label', share: 'method' },
  });
  const GRID: OperationColumnDef<Row>[] = [
    name, nature,
    { headerName: 'Amounts', children: [source, after, status] },
    { headerName: 'Allocations', children: [methodOf('method', 'methodSource', 'Before the copy'), methodOf('nature', 'methodAfter', 'After the copy')] },
  ];
  const rows = [
    row({ name: 'x'.repeat(40), source: '220 049,20', after: '220 049,20', status: 'Not valid', method: 'Manual by company', nature: 'Default' }),
    row({ method: 'Default', nature: 'Default' }),
    row({ method: 'Default', nature: 'Default' }),
  ];
  const sizes = operationColumnSizes(GRID, rows, metrics);
  const min = operationGridMinWidth(sizes);
  const mins = Object.fromEntries(sizes.map((size) => [size.id, size.min]));
  const wants = Object.fromEntries(sizes.map((size) => [size.id, size.desired]));
  // The room the name takes up to 280 px, and the methods up to the longest method on one line.
  const toName = 280 - mins.name;
  const methodsLine = 17 * 7 + AROUND;
  const toMethods = (methodsLine - mins.methodSource) + (methodsLine - mins.methodAfter);

  it('adds the smallest widths and the grid borders', () => {
    expect(min).toBe(sizes.reduce((sum, size) => sum + size.min, 0) + 2);
  });

  it('keeps every column to its smallest width without room', () => {
    expect(operationColumnWidths(sizes, null)).toEqual(mins);
    expect(operationColumnWidths(sizes, min - 10)).toEqual(mins);
  });

  it('gives the room to the name first, up to 280 px', () => {
    expect(operationColumnWidths(sizes, min + 50)).toEqual({ ...mins, name: mins.name + 50 });
    expect(operationColumnWidths(sizes, min + toName).name).toBe(280);
  });

  it('then to the methods together, at one width, only when the room holds the longest method on one line in all', () => {
    // Short of it, the methods keep their smallest widths and the name takes the room.
    expect(operationColumnWidths(sizes, min + toName + 10)).toEqual({ ...mins, name: 290 });
    // A pixel short, the name reaches its widest name; the methods grow only for their titles.
    const short = operationColumnWidths(sizes, min + toName + toMethods - 1);
    expect(short.name).toBeGreaterThanOrEqual(wants.name);
    expect(Math.max(short.methodSource, short.methodAfter)).toBeLessThan(methodsLine);
    // Both reach the longest method, also the column whose own methods are shorter.
    const full = operationColumnWidths(sizes, min + toName + toMethods);
    expect(full).toMatchObject({ name: 280, methodSource: methodsLine, methodAfter: methodsLine });
  });

  it('gives the French list of the replay its methods on one line at 1,338 px, and their room to the name below', () => {
    // The smallest widths the replay measured in French, the longest method ("Manuel par société") at 140 px.
    const at = (id: string, min: number, title: string, titleOneLine = 70, more: Partial<OperationColumnSize> = {}): OperationColumnSize => ({
      id, min, desired: min, grows: null, title, titleOneLine, titleCut: null, ...more,
    });
    const method = { grows: 'label' as const, share: 'method', desired: 140 };
    const french = [
      at('name', 200, 'Ligne', 70, { grows: 'name', desired: 360 }), at('nature', 73, 'Type'),
      at('sourceValue', 88, 'Source'), at('destinationValue', 97, 'Actuel'), at('afterValue', 97, 'Après la copie', 121), at('amountsStatus', 89, 'Statut'),
      at('allocationSource', 91, 'Source', 70, method), at('allocationCurrent', 91, 'Actuelle', 70, method),
      at('allocationAfter', 91, 'Après la copie', 121, method), at('allocationsStatus', 89, 'Statut'),
    ];
    const narrow = operationColumnWidths(french, 1118);
    expect(narrow.name).toBeGreaterThanOrEqual(304);
    expect([narrow.allocationSource, narrow.allocationCurrent, narrow.allocationAfter]).toEqual([91, 91, 91]);
    const wide = operationColumnWidths(french, 1338);
    expect([wide.allocationSource, wide.allocationCurrent, wide.allocationAfter]).toEqual([140, 140, 140]);
    // "Après la copie" then on one line in both groups.
    expect(operationTitleCuts(french, wide)).toEqual({});
  });

  it('holds the full copy grid at 1,380 px in French, English and Spanish; German keeps the narrow mode', () => {
    // This test replays its own estimate (6.9 px a bold character), no rendering: what the shorter statuses
    // save on the sums the page measured. A 1,380 px window leaves the grid 1,116 px within its borders.
    // The sums of the columns' smallest widths measured on the page at 1,380 px, and the widest status of
    // each status column then.
    const measured = {
      fr: { sum: 1114, amounts: 'Déjà un montant', allocations: 'Rien en 2027' },
      en: { sum: 1129, amounts: 'Already an amount', allocations: 'Already entered' },
      es: { sum: 1118, amounts: 'Ya tiene importe', allocations: 'Ya introducida' },
      de: { sum: 1153, amounts: 'Schon ein Betrag', allocations: 'Nichts in 2027' },
    };
    // The statuses each column may show (`copyBudgetRows.ts`; the amounts column adds "Replaces").
    const AMOUNTS = ['toCopy', 'copied', 'replaces', 'replaced', 'notValid', 'noSource', 'sourceEmpty', 'destinationFilled'];
    const ALLOCATIONS = ['toCopy', 'copied', 'replaces', 'replaced', 'notValid', 'error', 'noSource', 'noSourceAllocation', 'destinationAllocation'];
    const bold: OperationTextMetrics = { measure: (text) => text.length * 6.9, sortIcon: 24 };
    const widest = (words: string[]) => operationColumnSizes([status], words.map((text) => row({ status: text })), bold)[0].min;
    const fits: Record<string, boolean> = {};
    for (const [lang, ops] of Object.entries({ fr: frOps, en: enOps, de: deOps, es: esOps })) {
      const words = ops.operations.copyBudget.gridStatus as Record<string, string>;
      const now = (keys: string[]) => widest(keys.map((key) => words[key].replace('{{year}}', '2027')));
      const then = measured[lang as keyof typeof measured];
      const sum = then.sum - (widest([then.amounts]) - now(AMOUNTS)) - (widest([then.allocations]) - now(ALLOCATIONS));
      fits[lang] = sum <= 1116;
    }
    expect(fits).toEqual({ fr: true, en: true, es: true, de: false });
  });

  it('then to the name up to its widest name, up to 360 px; a status, an amount or a type does not grow', () => {
    const widths = operationColumnWidths(sizes, min + toName + toMethods + 10);
    expect(widths).toMatchObject({ name: 290, status: mins.status, source: mins.source, after: mins.after, nature: mins.nature });
  });

  it('holds a title shared by two columns on as many lines in both: on one when the room allows', () => {
    // The amount after the copy holds its title on one line at its smallest width, the method not.
    expect(mins.after).toBeGreaterThanOrEqual(14 * 5 + 24 + AROUND);
    expect(mins.methodAfter).toBeLessThan(14 * 5 + 24 + AROUND);
    const full = operationColumnWidths(sizes, min + toName + toMethods);
    expect(operationTitleCuts(sizes, full)).toEqual({});
    // Short of it, both on two lines, cut at the same place.
    const short = operationColumnWidths(sizes, min + toName + 10);
    expect(operationTitleCuts(sizes, short)).toEqual({ after: 'After\nthe copy', methodAfter: 'After\nthe copy' });
  });

  it('widens a column to hold a shared title on one line in both, before the name passes 280 px', () => {
    // Methods that hold on one line at their smallest width: the method titled as an amount takes what the title needs.
    const plain = rows.map((one) => ({ ...one, method: 'Default' }));
    const fit = operationColumnSizes(GRID, plain, metrics);
    const base = Object.fromEntries(fit.map((size) => [size.id, size.min]));
    const lift = 14 * 5 + 24 + AROUND - base.methodAfter;
    const widths = operationColumnWidths(fit, operationGridMinWidth(fit) + (280 - base.name) + lift + 10);
    expect(widths).toMatchObject({ name: 290, methodAfter: 14 * 5 + 24 + AROUND });
    expect(operationTitleCuts(fit, widths)).toEqual({});
  });

  it('holds a title on one line once the name has its widest name, before the rest goes to the name', () => {
    // A grid without groups: the line and one amount whose title takes two lines at its smallest width.
    const current: OperationColumnDef<Row> = { field: 'source', headerName: 'Budget 2027, current', fit: { kind: 'amount' } };
    const reset = operationColumnSizes([name, current], [row({ name: 'Licences', source: '1' })], metrics);
    const base = operationGridMinWidth(reset);
    const lift = 20 * 5 + 24 + AROUND - reset[1].min;
    expect(lift).toBeGreaterThan(0);
    // The name has its widest name already (200 px): the title takes its line, then the name the rest.
    expect(operationColumnWidths(reset, base + lift - 1)).toEqual({ name: 200 + lift - 1, source: reset[1].min });
    expect(operationColumnWidths(reset, base + lift + 30)).toEqual({ name: 230, source: 20 * 5 + 24 + AROUND });
  });

  it('gives the rest to the name, and fills the grid to the pixel', () => {
    const widths = operationColumnWidths(sizes, min + 1000 + 3);
    expect(Object.values(widths).reduce((sum, width) => sum + width, 0) + 2).toBe(min + 1003);
    expect(widths.name).toBeGreaterThan(wants.name);
    expect(widths.status).toBe(mins.status);
  });
});

describe('operationGridWidth', () => {
  it('keeps to the 880 px frame the columns that hold there with room for the name', () => {
    expect(operationGridWidth(790)).toBe(880);
    expect(operationGridWidth(791)).toBeUndefined();
  });
});
