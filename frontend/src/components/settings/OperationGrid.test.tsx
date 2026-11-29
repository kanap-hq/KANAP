import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// The grid's options, kept for the tests that read its columns.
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

import sheet from '../../styles/ag-grid-overrides.css?raw';
import OperationGrid from './OperationGrid';
import { createOperationTextMetrics, operationColumnSizes, operationGridMinWidth, type OperationColumnDef } from './operationGridSizes';

type Row = { id: string; name: string; nature: string; source: number; status: string; method: string };

const COLUMNS: OperationColumnDef<Row>[] = [
  { field: 'name', headerName: 'Line', fit: { kind: 'name', min: 200 } },
  { field: 'nature', headerName: 'Line type', fit: { kind: 'value' } },
  {
    headerName: 'Amounts',
    children: [
      { field: 'source', headerName: 'Budget 2026', initialSort: 'desc', valueFormatter: (p) => `${p.value} EUR`, fit: { kind: 'amount' } },
      { field: 'status', headerName: 'Status', fit: { kind: 'status', strong: true } },
    ],
  },
  { headerName: 'Allocations', children: [{ field: 'method', headerName: 'Allocation 2027', fit: { kind: 'label', share: 'method' } }] },
];
const ROWS: Row[] = [
  { id: '1', name: 'Microsoft Enterprise (M365 + Azure)', nature: 'OPEX', source: 650000, status: 'To copy', method: 'Manual by company' },
  { id: '2', name: 'Datacenter', nature: 'CAPEX', source: 340080, status: 'Not valid in 2027', method: 'Default' },
];
/** What the columns need, measured as the rendered grid does, on its probe: without layout or canvas (jsdom), from the characters. */
const measured = () => {
  const probe = document.querySelector('[data-font="cell"]')!.parentElement!.parentElement as HTMLElement;
  const sizes = operationColumnSizes(COLUMNS, ROWS, createOperationTextMetrics(probe));
  return { min: operationGridMinWidth(sizes), size: Object.fromEntries(sizes.map((size) => [size.id, size])) };
};

const renderGrid = (columns: OperationColumnDef<Row>[] = COLUMNS, rows: Row[] = ROWS) => render(
  <ThemeProvider theme={createAppTheme('light')}>
    <OperationGrid<Row> columns={columns} rowData={rows} pinnedColumn="name" />
  </ThemeProvider>,
);
/** The grid's leaf columns, groups opened. */
const leaves = (): any[] => grid.props.columnDefs.flatMap((col: any) => col.children ?? [col]);
const byField = () => Object.fromEntries(leaves().map((col) => [col.field, col]));

let restoreCanvas: () => void = () => {};
beforeEach(() => {
  // jsdom has no canvas: the grid falls back to its estimate.
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  restoreCanvas = () => getContext.mockRestore();
});
afterEach(() => restoreCanvas());

describe('OperationGrid', () => {
  it('sizes the columns from the texts of every row, inside their groups, and hands AG Grid no option of its own', () => {
    renderGrid();
    const { min, size } = measured();
    // The longest name wants more than its smallest width.
    expect(size.name.desired).toBeGreaterThan(240);
    act(() => grid.props.onGridSizeChanged({ clientWidth: min + 40, clientHeight: 0 }));
    expect(grid.props.columnDefs.map((col: any) => col.headerName)).toEqual(['Line', 'Line type', 'Amounts', 'Allocations']);
    // The 40 px of room go to the name first: its longest name wants more.
    expect(byField().name).toMatchObject({ width: 240, minWidth: 200, pinned: null });
    expect(byField().source).toMatchObject({ width: size.source.min, minWidth: size.source.min });
    expect(byField().method).toMatchObject({ width: size.method.min, wrapText: true, autoHeight: true });
    // A status holds on one line.
    expect(byField().status.wrapText).toBeUndefined();
    expect(byField().nature.wrapText).toBeUndefined();
    for (const col of leaves()) {
      expect(col.fit).toBeUndefined();
      expect(col.flex).toBeUndefined();
    }
  });

  it('pins the name when the grid is narrower than the smallest widths the texts need', () => {
    renderGrid();
    const { min } = measured();
    act(() => grid.props.onGridSizeChanged({ clientWidth: min, clientHeight: 0 }));
    expect(grid.props.domLayout).toBe('autoHeight');
    act(() => grid.props.onGridSizeChanged({ clientWidth: min - 1, clientHeight: 0 }));
    expect(grid.props.columnDefs[0]).toMatchObject({ field: 'name', pinned: 'left', width: 200 });
    expect(grid.props.domLayout).toBe('normal');
  });

  it('shows a cut name or group title whole in a tooltip, only when it is cut, after the delay of the other tooltips', () => {
    renderGrid();
    expect(grid.props.tooltipShowMode).toBe('whenTruncated');
    // MUI's tooltips open after 100 ms (the theme keeps that delay); AG Grid's own would wait 2 s.
    expect(grid.props.tooltipShowDelay).toBe(100);
    expect(byField().name.tooltipValueGetter({ value: 'Datacenter', valueFormatted: null })).toBe('Datacenter');
    expect(byField().source.tooltipValueGetter).toBeUndefined();
    expect(grid.props.columnDefs.filter((col: any) => col.children).map((col: any) => col.headerTooltip)).toEqual(['Amounts', 'Allocations']);
  });

  it('cuts a title shared by two columns at the same place in both when one of them cannot hold it on one line', () => {
    const shared: OperationColumnDef<Row>[] = [
      COLUMNS[0],
      { headerName: 'Amounts', children: [{ field: 'source', headerName: 'After the copy', fit: { kind: 'amount' } }] },
      { headerName: 'Allocations', children: [{ field: 'method', headerName: 'After the copy', fit: { kind: 'label', share: 'method' } }] },
    ];
    renderGrid(shared, [{ ...ROWS[0], source: 650000000000000000 }, ROWS[1]]);
    // Without room, the amount holds the title on one line and the method not: both take the same two lines.
    act(() => grid.props.onGridSizeChanged({ clientWidth: 2000, clientHeight: 0 }));
    const wide = byField();
    act(() => grid.props.onGridSizeChanged({ clientWidth: 10, clientHeight: 0 }));
    expect(byField().source).toMatchObject({ headerName: 'After\nthe copy', headerClass: 'operation-title-cut' });
    expect(byField().method).toMatchObject({ headerName: 'After\nthe copy', headerClass: 'operation-title-cut' });
    // With room, both on one line, as written.
    expect(wide.source).toMatchObject({ headerName: 'After the copy' });
    expect(wide.method.headerClass).toBeUndefined();
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n');
    expect(css).toMatch(/\.operation-title-cut \.ag-header-cell-text\{[^}]*white-space:pre-line/);
  });

  it('draws the arrow of a group title at the height of its figures, and reads the title whole when cut', () => {
    renderGrid([COLUMNS[0], { headerName: 'Amounts: 2026 → 2027', children: (COLUMNS[2] as { children: OperationColumnDef<Row>[] }).children as any }]);
    const group = grid.props.columnDefs[1];
    // AG Grid shows the tooltip itself, when the title's text is cut: the group names no component of its own.
    expect(group.headerTooltip).toBe('Amounts: 2026 → 2027');
    expect(group.headerGroupComponent).toBeUndefined();
    const Header = grid.props.components.agColumnGroupHeader;
    const setTooltip = vi.fn();
    const { container } = render(<ThemeProvider theme={createAppTheme('light')}><Header displayName="Amounts: 2026 → 2027" setTooltip={setTooltip} /></ThemeProvider>);
    const text = container.querySelector('.ag-header-group-text')!;
    // The years around an arrow drawn as an icon, and the arrow kept for a screen reader.
    expect(text.textContent).toBe('Amounts: 2026 → 2027');
    expect(text.querySelector('svg')).not.toBeNull();
    expect(setTooltip).not.toHaveBeenCalled();
  });

  it('says it is calculating over its lines, and sizes its columns for the totals at its foot', () => {
    const total = { id: 'total', name: 'Total EUR', nature: '', source: 99999999999999, status: '', method: '' };
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={COLUMNS} rowData={ROWS} pinnedColumn="name" pinnedBottomRowData={[total]} loading loadingText="Calculating…" />
      </ThemeProvider>,
    );
    expect(grid.props.loading).toBe(true);
    expect(grid.props.overlayLoadingTemplate).toContain('Calculating…');
    expect(grid.props.pinnedBottomRowData).toEqual([total]);
    const probe = document.querySelector('[data-font="cell"]')!.parentElement!.parentElement as HTMLElement;
    const withTotal = operationColumnSizes(COLUMNS, [...ROWS, total], createOperationTextMetrics(probe));
    expect(byField().source.minWidth).toBe(withTotal.find((size) => size.id === 'source')!.min);
    expect(byField().source.minWidth).toBeGreaterThan(measured().size.source.min);
  });

  it('keeps every column at its width while it calculates, whatever texts its lines lose meanwhile', () => {
    const draw = (rows: Row[], loading: boolean) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={COLUMNS} rowData={rows} pinnedColumn="name" loading={loading} loadingText="Calculating…" />
      </ThemeProvider>
    );
    const view = render(draw(ROWS, false));
    act(() => grid.props.onGridSizeChanged({ clientWidth: 1100, clientHeight: 0 }));
    const widths = () => Object.fromEntries(leaves().map((col) => [col.field, [col.width, col.minWidth]]));
    const before = widths();
    // Calculating: the statuses and methods are empty until the answer; no column moves.
    const waiting = ROWS.map((row) => ({ ...row, status: '', method: '' }));
    view.rerender(draw(waiting, true));
    expect(widths()).toEqual(before);
    // The answer: the columns take the widths of its texts.
    view.rerender(draw(waiting, false));
    expect(widths().status).not.toEqual(before.status);
  });

  it('tells a screen reader once, through a live region, that it calculates, and that the grid is busy meanwhile', () => {
    const draw = (loading: boolean) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={COLUMNS} rowData={ROWS} pinnedColumn="name" loading={loading} loadingText="Calculating…" />
      </ThemeProvider>
    );
    const view = render(draw(false));
    const box = screen.getByTestId('grid').parentElement!;
    const live = () => box.querySelector('[aria-live="polite"]')!;
    // There before the wait, so the word is announced when it is written.
    expect(live().textContent).toBe('');
    expect(box).not.toHaveAttribute('aria-busy');
    view.rerender(draw(true));
    expect(live().textContent).toBe('Calculating…');
    expect(live()).toHaveAttribute('aria-atomic', 'true');
    expect(box).toHaveAttribute('aria-busy', 'true');
    // Hidden from the eye: the word on screen is the grid's, hidden from screen readers so it is said once.
    expect(getComputedStyle(live())).toMatchObject({ position: 'absolute', width: '1px', height: '1px' });
    expect(grid.props.overlayLoadingTemplate).toContain('aria-hidden="true"');
    expect(grid.props.overlayLoadingTemplate).toContain('Calculating…');
    view.rerender(draw(false));
    expect(live().textContent).toBe('');
    expect(box).not.toHaveAttribute('aria-busy');
  });

  it('puts its word of the wait under the column titles, over the lines only', () => {
    const draw = (loading: boolean) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={COLUMNS} rowData={ROWS} pinnedColumn="name" loading={loading} loadingText="Calculating…" />
      </ThemeProvider>
    );
    const view = render(draw(false));
    const box = screen.getByTestId('grid').parentElement!;
    // The grid's titles, two rows of them.
    const header = document.createElement('div');
    header.className = 'ag-header';
    header.getBoundingClientRect = () => ({ height: 64 } as DOMRect);
    box.appendChild(header);
    view.rerender(draw(true));
    expect(box.style.getPropertyValue('--operation-header-height')).toBe('64px');
    const own = [...box.classList].find((name) => name.startsWith('css-'))!;
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n');
    // The layer of the wait starts under the titles and keeps to the lines.
    expect(css).toMatch(new RegExp(`\\.${own}\\.${own} \\.ag-overlay\\{[^}]*top:var\\(--operation-header-height, 0px\\)`));
    expect(css).toMatch(new RegExp(`\\.${own}\\.${own} \\.ag-overlay\\{[^}]*height:calc\\(100% - var\\(--operation-header-height, 0px\\)\\)`));
  });

  it('says it is calculating at the top of the lines in view, however long the grid', () => {
    renderGrid();
    const box = screen.getByTestId('grid').parentElement!;
    const own = [...box.classList].find((name) => name.startsWith('css-'))!;
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n');
    const twice = `.${own}.${own}`;
    // The word sits at the top of the lines and follows the scroll of the page; the grid's frames clip without
    // scrolling, so the page's scroll is the one it follows.
    expect(css).toMatch(new RegExp(`${twice} \\.ag-overlay-loading-wrapper\\{[^}]*align-items:flex-start`));
    expect(css).toMatch(new RegExp(`${twice} \\.ag-overlay-loading-center\\{[^}]*position:sticky;[^}]*top:`));
    expect(css).toMatch(new RegExp(`${twice} \\.ag-root-wrapper,${twice} \\.ag-root\\{[^}]*overflow:clip`));
  });

  it('measures each text in the real font of its cell, on a probe inside the grid box', () => {
    // The probe's spans lay out: each font gives its own width per character.
    const PER_CHAR: Record<string, number> = { cell: 7, strong: 8, figures: 9, strongFigures: 10, header: 5, note: 6 };
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const font = this.dataset.font;
      return { width: font ? (this.textContent ?? '').length * PER_CHAR[font] : 0 } as DOMRect;
    });
    try {
      const strong: OperationColumnDef<Row>[] = [
        COLUMNS[0],
        { field: 'source', headerName: 'After', valueFormatter: (p) => `${p.value} EUR`, fit: { kind: 'amount', strong: true } },
      ];
      renderGrid(strong);
      const box = screen.getByTestId('grid').parentElement!;
      const probe = box.querySelector('[data-font="strongFigures"]')!;
      // Inside the grid box: the theme's fonts, the bold of the cell, the tabular figures of an amount.
      expect(probe.closest('.ag-right-aligned-cell')).not.toBeNull();
      expect((probe as HTMLElement).style.fontWeight).toBe('500');
      // "650000 EUR": 10 characters at 10 px, then the padding and the safety margin.
      expect(byField().source.minWidth).toBe(10 * 10 + 22);
    } finally {
      rect.mockRestore();
    }
  });

  it('measures again once the fonts are loaded', async () => {
    let loaded: () => void = () => {};
    const ready = new Promise<void>((resolve) => { loaded = resolve; });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loading', ready } });
    try {
      renderGrid();
      const before = vi.mocked(HTMLCanvasElement.prototype.getContext).mock.calls.length;
      await act(async () => { loaded(); await ready; });
      expect(vi.mocked(HTMLCanvasElement.prototype.getContext).mock.calls.length).toBeGreaterThan(before);
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  it('takes the whole content area for columns wider than the frame, in a positioned box', () => {
    renderGrid();
    const { min } = measured();
    const box = screen.getByTestId('grid').parentElement!;
    // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the page and lengthen it.
    expect(getComputedStyle(box).position).toBe('relative');
    expect(getComputedStyle(box).maxWidth).toBe(min + 90 <= 880 ? '880px' : 'none');
  });

  it('lines a grid of few columns up with the page frame', () => {
    renderGrid(COLUMNS.slice(0, 2));
    expect(getComputedStyle(screen.getByTestId('grid').parentElement!).maxWidth).toBe('880px');
  });

  it('carries its own list style, and breaks a text only between its words', () => {
    renderGrid();
    const box = screen.getByTestId('grid').parentElement!;
    const own = [...box.classList].find((name) => name.startsWith('css-'))!;
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n');
    const twice = `.${own}.${own}`;
    // The cell padding, on two classes: the theme sets it on one, on the same element.
    expect(css).toMatch(new RegExp(`${twice}\\{[^}]*--ag-cell-horizontal-padding:10px`));
    // Every cell reads on 20 px lines, 8 px above and below: a cell on one line and a cell on several share their first line.
    expect(css).toMatch(new RegExp(`${twice} \\.ag-cell\\{[^}]*line-height:20px;[^}]*padding-top:8px;[^}]*padding-bottom:8px`));
    expect(css).toMatch(new RegExp(`${twice} \\.ag-cell-wrap-text[^{]*\\{[^}]*hyphens:none;[^}]*overflow-wrap:normal;[^}]*word-break:normal`));
    const ownRules = css.split('}').filter((rule) => rule.includes(twice)).join('}');
    expect(ownRules).not.toMatch(/hyphens:auto|overflow-wrap:anywhere|overflow-wrap:break-word|word-break:break-/);
    // A group title holds on one line, cut short with an ellipsis (and read whole in its tooltip).
    expect(css).toMatch(new RegExp(`${twice} \\.ag-header-group-text\\{[^}]*font-size:11px;[^}]*font-weight:500;[^}]*white-space:nowrap`));
    // The shared style sheet no longer holds them.
    expect(sheet).not.toContain('kanap-operation-grid');
  });
});
