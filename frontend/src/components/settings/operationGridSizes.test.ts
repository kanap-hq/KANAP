import { describe, expect, it } from 'vitest';
import { operationColumnSizes, operationGridHeight, operationGridWidth, twoLineWidth, type OperationColumnDef, type OperationMeasure } from './operationGridSizes';

/** Ten pixels a character, thirteen in bold, eight in a title: widths easy to read. */
const measure: OperationMeasure = (text, font) => text.length * (font === 'strong' || font === 'strongFigures' ? 13 : font === 'header' ? 8 : 10);
// Each width: the text, 4 px of safety, 10 px of padding on each side.
const padded = (width: number) => width + 24;

describe('twoLineWidth', () => {
  it('cuts a title at the space that leaves the narrowest of its two lines, and keeps a word whole', () => {
    expect(twoLineWidth('After the copy', 'header', measure)).toBe('the copy'.length * 8);
    expect(twoLineWidth('Allocation', 'header', measure)).toBe(80);
  });
});

describe('operationColumnSizes', () => {
  type Row = { name: string; amount: number; method: string; status: string };
  const columns: OperationColumnDef<Row>[] = [
    { field: 'name', headerName: 'Line', fit: { kind: 'name' } },
    { headerName: 'Group', children: [{ field: 'amount', headerName: 'Total', sortable: false, fit: { kind: 'amount' } }] },
    { field: 'method', headerName: 'After the copy', sortable: false, fit: { kind: 'text' } },
    { field: 'status', headerName: 'Status', sortable: false, fit: { kind: 'text', strong: true } },
  ];
  const sized = (rows: Row[]) => Object.fromEntries(operationColumnSizes(columns, rows, measure).map((size) => [size.id, size]));

  it('gives each column its longest text on one line, the status in bold', () => {
    const sizes = sized([
      { name: 'Hosting', amount: 1, method: 'Manual by company', status: 'To copy' },
      { name: 'Network', amount: 2, method: 'Default', status: 'Not copied' },
    ]);
    expect(sizes.method.width).toBe(padded('Manual by company'.length * 10));
    expect(sizes.status.width).toBe(padded('Not copied'.length * 13));
  });

  it('holds a title on two lines when its texts are narrower, and says so', () => {
    const sizes = sized([{ name: 'Hosting', amount: 1, method: 'Copy', status: 'To copy' }]);
    expect(sizes.method).toEqual({ id: 'method', width: padded('the copy'.length * 8), twoLineTitle: true });
    expect(sizes.status.twoLineTitle).toBe(false);
  });

  it('gives an amount at least 88 px, and the name between 160 and 280 px', () => {
    expect(sized([{ name: 'A', amount: 1, method: '', status: '' }]).amount.width).toBe(88);
    expect(sized([{ name: 'A', amount: 1, method: '', status: '' }]).name.width).toBe(160);
    expect(sized([{ name: 'x'.repeat(100), amount: 1, method: '', status: '' }]).name.width).toBe(280);
  });

  it('measures the totals in bold, as they are drawn', () => {
    const line = { name: 'Hosting', amount: 1, method: 'Default', status: 'To copy' };
    const total = { name: 'Total', amount: 1234567, method: 'Manual by company', status: '' };
    const sizes = Object.fromEntries(operationColumnSizes(columns, [line], measure, [total]).map((size) => [size.id, size]));
    expect({ amount: sizes.amount.width, method: sizes.method.width })
      .toEqual({ amount: padded('1234567'.length * 13), method: padded('Manual by company'.length * 13) });
  });

  it('leaves the sort arrow room beside a sortable title', () => {
    const [name] = operationColumnSizes<{ name: string }>([{ field: 'name', headerName: 'x'.repeat(30), fit: { kind: 'text' } }], [], measure);
    expect(name.width).toBe(padded(30 * 8 + 24));
  });
});

describe('the grid', () => {
  it('is as wide as its columns, its borders and the band of a vertical bar', () => {
    expect(operationGridWidth([{ id: 'a', width: 100, twoLineTitle: false }, { id: 'b', width: 50, twoLineTitle: false }])).toBe(162);
  });

  it('is as tall as its title rows, its rows and the band of its horizontal bar', () => {
    // AG Grid gives its title rows one pixel more than their heights.
    expect(operationGridHeight({ rows: 3, groups: false, twoLineTitles: false })).toBe(36 + 1 + 3 * 38 + 10 + 2);
    expect(operationGridHeight({ rows: 3, groups: true, twoLineTitles: true })).toBe(32 + 48 + 1 + 3 * 38 + 10 + 2);
  });
});
