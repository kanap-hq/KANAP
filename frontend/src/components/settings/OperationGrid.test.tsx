import React from 'react';
import { act, render } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// The grid's options, kept for the tests that read them.
const grid = vi.hoisted(() => ({ props: undefined as any }));
vi.mock('ag-grid-react', () => ({
  AgGridReact: (props: unknown) => {
    grid.props = props;
    return <div data-testid="grid" />;
  },
}));
// The theme box, with the classes the page gives it.
vi.mock('../AgGridBox', () => ({
  default: React.forwardRef<HTMLDivElement, { children?: React.ReactNode; className?: string }>(
    ({ children, className, ...rest }, ref) => <div ref={ref} className={className} {...rest}>{children}</div>,
  ),
}));

import OperationGrid from './OperationGrid';
import { createOperationMeasure, operationColumnSizes, operationGridWidth, type OperationColumnDef } from './operationGridSizes';

type Row = { id: string; name: string; nature: string; source: number; status: string; method: string };

const COLUMNS: OperationColumnDef<Row>[] = [
  { field: 'name', headerName: 'Line', fit: { kind: 'name' } },
  { field: 'nature', headerName: 'Line type', fit: { kind: 'text' } },
  {
    headerName: 'Amounts',
    children: [
      { field: 'source', headerName: 'Budget 2026', valueFormatter: (p) => `${p.value} EUR`, fit: { kind: 'amount' } },
      { field: 'status', headerName: 'Status', fit: { kind: 'text', strong: true } },
    ],
  },
  { headerName: 'Allocations', children: [{ field: 'method', headerName: 'After the copy', fit: { kind: 'text' } }] },
];
const row = (id: number): Row => ({ id: String(id), name: `Line ${id}`, nature: 'OPEX', source: 650000, status: 'To copy', method: 'Manual by company' });
const rows = (count: number) => Array.from({ length: count }, (_, index) => row(index + 1));

const renderGrid = (lines: Row[], extra: Partial<React.ComponentProps<typeof OperationGrid<Row>>> = {}) => render(
  <ThemeProvider theme={createAppTheme('light')}>
    <OperationGrid<Row> columns={COLUMNS} rowData={lines} pinnedColumn="name" {...extra} />
  </ThemeProvider>,
);
/** The grid's leaf columns, groups opened. */
const leaves = (): any[] => grid.props.columnDefs.flatMap((col: any) => col.children ?? [col]);
const byField = () => Object.fromEntries(leaves().map((col) => [col.field, col]));

let restoreCanvas: () => void = () => {};
beforeEach(() => {
  // jsdom has no canvas: the grid falls back to its estimate from the characters.
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  restoreCanvas = () => getContext.mockRestore();
});
afterEach(() => restoreCanvas());

describe('OperationGrid', () => {
  it('draws every cell on one line at the fixed row height, in one layout, the name pinned with its tooltip', () => {
    renderGrid(rows(3));
    expect(leaves().some((col) => col.wrapText || col.autoHeight)).toBe(false);
    expect({ layout: grid.props.domLayout, row: grid.props.rowHeight, wrap: grid.props.defaultColDef.wrapText, autoHeader: grid.props.defaultColDef.autoHeaderHeight })
      .toEqual({ layout: 'normal', row: 38, wrap: undefined, autoHeader: undefined });
    expect(byField().name.pinned).toBe('left');
    expect(byField().name.tooltipValueGetter({ value: 'Line 1' })).toBe('Line 1');
    expect(leaves().filter((col) => col.pinned)).toHaveLength(1);
    expect({ mode: grid.props.tooltipShowMode, delay: grid.props.tooltipShowDelay }).toEqual({ mode: 'whenTruncated', delay: 100 });
  });

  it('sizes each column from the texts of every row and its totals, and the grid to its columns', () => {
    const footer = [{ ...row(0), id: 'total', source: 12345678 }];
    const view = renderGrid(rows(3), { pinnedBottomRowData: footer });
    const sizes = operationColumnSizes(COLUMNS, rows(3), createOperationMeasure(), footer);
    expect(leaves().map((col) => [col.field, col.width])).toEqual(sizes.map((size) => [size.id, size.width]));
    // The total's amount is wider than the lines' amounts: its column holds it.
    expect(byField().source.width).toBeGreaterThan(operationColumnSizes(COLUMNS, rows(3), createOperationMeasure())[2].width);
    const box = view.container.querySelector<HTMLElement>('[aria-busy], div')!;
    expect(getComputedStyle(box).maxWidth).toBe(`${operationGridWidth(sizes)}px`);
  });

  it('puts its filters above it, ending at its last column', () => {
    const view = renderGrid(rows(3), { filters: <div data-testid="filters" /> });
    const frame = view.getByTestId('filters').parentElement!;
    expect(frame.contains(view.getByTestId('grid'))).toBe(true);
    expect(getComputedStyle(frame).maxWidth).toBe(`${operationGridWidth(operationColumnSizes(COLUMNS, rows(3), createOperationMeasure()))}px`);
  });

  it('takes the height of its rows, title rows and bar, within 70 % of the window', () => {
    const heights = [3, 12, 500].map((count) => {
      renderGrid(rows(count));
      return grid.props.containerStyle.height;
    });
    // Two title rows (the groups, then the titles: "After the copy" on two lines) and the pixel AG Grid adds
    // to them, the band of the bar, the borders.
    const header = 32 + 48 + 1 + 10 + 2;
    expect(heights).toEqual([3, 12, 500].map((count) => `min(70vh, ${header + count * 38}px)`));
    expect({ head: grid.props.headerHeight, group: grid.props.groupHeaderHeight, bar: grid.props.scrollbarWidth }).toEqual({ head: 48, group: 32, bar: 10 });
    // The bands of both bars are always there: the frame counts them once.
    expect([grid.props.alwaysShowHorizontalScroll, grid.props.alwaysShowVerticalScroll]).toEqual([true, true]);
  });

  it('draws the arrow of a group title as an icon, keeps it for a screen reader and in the tooltip', () => {
    const title = 'Budget 2026 → 2027';
    renderGrid(rows(3), { columns: [COLUMNS[0], { headerName: title, children: [{ field: 'source', headerName: 'Amount', fit: { kind: 'amount' } }] }] });
    expect(grid.props.columnDefs.find((col: any) => col.children).headerTooltip).toBe(title);
    const Header = grid.props.components.agColumnGroupHeader;
    const header = render(<Header displayName={title} />);
    expect(header.container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(header.container.textContent).toBe(title);
  });

  it('measures its columns again once the page fonts are loaded', async () => {
    // A canvas whose letters widen once the page's font has replaced the fallback one.
    let letter = 5;
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(
      { font: '', measureText: (text: string) => ({ width: text.length * letter }) } as unknown as CanvasRenderingContext2D,
    );
    let loaded: () => void = () => {};
    const fonts = { status: 'loading', ready: new Promise<void>((resolve) => { loaded = resolve; }) };
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    try {
      renderGrid(rows(3));
      const before = byField().method.width;
      letter = 9;
      fonts.status = 'loaded';
      await act(async () => loaded());
      expect(byField().method.width).toBeGreaterThan(before);
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  it('veils its lines while it calculates, and marks itself busy', () => {
    const view = renderGrid(rows(3), { loading: true });
    expect(grid.props.loading).toBe(true);
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});
