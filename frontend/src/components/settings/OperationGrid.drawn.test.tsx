import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
// The theme box, with the classes the grid gives it; AG Grid itself is the real one.
vi.mock('../AgGridBox', () => ({
  default: React.forwardRef<HTMLDivElement, { children?: React.ReactNode; className?: string }>(
    ({ children, className, ...rest }, ref) => <div ref={ref} className={className} {...rest}>{children}</div>,
  ),
}));

import type { GridApi } from 'ag-grid-community';
import OperationGrid from './OperationGrid';
import { OPERATION_DRAW_DIAGNOSIS_MS, operationGridShows } from './operationGridDrawn';
import type { OperationColumnDef } from './operationGridSizes';

type Row = { id: string; name: string; status: string; method?: string };
const COLUMNS: OperationColumnDef<Row>[] = [
  { field: 'name', headerName: 'Line', fit: { kind: 'name', min: 200 } },
  // A label wraps onto its second line: AG Grid sizes its row from its height.
  { field: 'status', headerName: 'Status', fit: { kind: 'label', share: 'status' } },
];
// A second part of the image: a group the page adds or takes away with an option.
const WITH_GROUP: OperationColumnDef<Row>[] = [
  ...COLUMNS,
  { headerName: 'Allocations', children: [{ field: 'method', headerName: 'Method', fit: { kind: 'label', share: 'method' } }] },
];
const rows = (...names: string[]): Row[] => names.map((name) => ({ id: name, name, status: `Status of ${name}`, method: 'Default' }));

/** The names in the grid's rows, as the page shows them. */
const shownNames = (container: HTMLElement) => [...container.querySelectorAll('.ag-center-cols-container .ag-row [col-id="name"]')]
  .map((cell) => cell.textContent);

function draw(rowData: Row[], drawKey: string | undefined, onDrawn: (key: string) => void, columns = COLUMNS) {
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <OperationGrid<Row> columns={columns} rowData={rowData} pinnedColumn="name" getRowId={(p) => p.data.id} drawKey={drawKey} onDrawn={onDrawn} />
    </ThemeProvider>
  );
}

/** The mark of the image each cell in the page was drawn for. */
const marks = () => [...document.querySelectorAll('.ag-cell[col-id]')]
  .map((cell) => cell.querySelector('[data-operation-draw]')?.getAttribute('data-operation-draw') ?? null);
/** The columns of each row in the page, and of the titles. */
const rowColumns = () => [...document.querySelectorAll('.ag-center-cols-container .ag-row')]
  .map((row) => [...row.querySelectorAll('.ag-cell[col-id]')].map((cell) => cell.getAttribute('col-id')));
const titleColumns = () => [...document.querySelectorAll('.ag-header-cell[col-id]')].map((title) => title.getAttribute('col-id'));
const groupTitles = () => [...document.querySelectorAll('.ag-header-group-text')].map((title) => title.textContent).filter(Boolean);

/** What the page shows each time the grid says an image drawn. */
function watch() {
  const seen: Array<{ key: string; marks: Array<string | null>; rows: Array<Array<string | null>>; titles: Array<string | null>; groups: Array<string | null>; heights: number[] }> = [];
  const onDrawn = vi.fn((key: string) => {
    seen.push({
      key,
      marks: marks(),
      rows: rowColumns(),
      titles: titleColumns(),
      groups: groupTitles(),
      heights: [...document.querySelectorAll<HTMLElement>('.ag-center-cols-container .ag-row')].map((row) => Number.parseFloat(row.style.height)),
    });
  });
  return { seen, onDrawn };
}

// jsdom's own `offsetHeight`, put back after a test that gives the cells a height.
const OFFSET_HEIGHT = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!;

/**
 * The browser's resize observer, which jsdom lacks: AG Grid sizes a row again when its content changes, and
 * reads its own width, on its reports. `report()` makes them, as the browser does after each layout.
 */
function observeSizes() {
  const watching = new Set<{ callback: ResizeObserverCallback; observer: ResizeObserver }>();
  class Observer {
    entry: { callback: ResizeObserverCallback; observer: ResizeObserver };
    constructor(callback: ResizeObserverCallback) { this.entry = { callback, observer: this as unknown as ResizeObserver }; }
    observe() { watching.add(this.entry); }
    unobserve() { watching.delete(this.entry); }
    disconnect() { watching.delete(this.entry); }
  }
  vi.stubGlobal('ResizeObserver', Observer);
  return () => act(() => { [...watching].forEach(({ callback, observer }) => callback([], observer)); });
}

/**
 * The page's layout as the table of shapes plays it, which jsdom does not do: the width the page gives the
 * grid, and the box's height (the one held on it, else the narrow grid's own, else its titles, the rows
 * AG Grid has put in the page and the totals). The observers hear it as they would from the browser.
 */
function layOut(available: number) {
  const watching = new Map<ResizeObserver, { callback: ResizeObserverCallback; targets: Set<Element> }>();
  class Observer {
    constructor(callback: ResizeObserverCallback) { watching.set(this as unknown as ResizeObserver, { callback, targets: new Set() }); }
    observe(target: Element) { watching.get(this as unknown as ResizeObserver)!.targets.add(target); }
    unobserve(target: Element) { watching.get(this as unknown as ResizeObserver)!.targets.delete(target); }
    disconnect() { watching.get(this as unknown as ResizeObserver)!.targets.clear(); }
  }
  vi.stubGlobal('ResizeObserver', Observer);
  let room = available;
  let box: HTMLElement | null = null;
  // The width AG Grid reads of its frame: the page's, up to the box's widest, inside the frame's borders.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      if (!this.classList.contains('ag-root-wrapper')) return 0;
      const widest = Number.parseFloat(getComputedStyle(this.closest('[aria-busy], .MuiBox-root') ?? box ?? this).maxWidth);
      return Math.min(room, Number.isFinite(widest) ? widest : room) - 2;
    },
  });
  const height = (element: HTMLElement) => {
    if (element.style.height) return Number.parseFloat(element.style.height);
    const grid = element.lastElementChild as HTMLElement | null;
    const narrow = grid?.style.height.match(/(\d+)px\)$/);
    if (narrow) return Number(narrow[1]);
    return 50 + 40 * element.querySelectorAll('.ag-center-cols-container .ag-row, .ag-floating-bottom .ag-row').length;
  };
  const entry = (target: Element): ResizeObserverEntry => {
    const blockSize = target === box ? height(target as HTMLElement) : 0;
    const inlineSize = target === box?.parentElement ? room : 0;
    return { target, contentRect: { width: inlineSize, height: blockSize }, borderBoxSize: [{ blockSize, inlineSize }] } as unknown as ResizeObserverEntry;
  };
  return {
    setRoom(width: number) { room = width; },
    /** The box's height now, and the grid's layout (`autoHeight` when wide). */
    look() {
      return { height: box ? height(box) : null, wide: !!document.querySelector('.ag-layout-auto-height') };
    },
    /** A layout of the browser: each observer hears of the page and the box it watches. */
    report() {
      act(() => {
        for (const [observer, { callback, targets }] of watching) {
          const page = [...targets].find((target) => [...targets].some((other) => other.parentElement === target));
          if (page) box = [...targets].find((target) => target.parentElement === page) as HTMLElement;
          const entries = [...targets].filter((target) => target === box || target === box?.parentElement).map(entry);
          callback(entries, observer);
        }
      });
    },
  };
}

describe('OperationGrid, drawn', () => {
  afterEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', OFFSET_HEIGHT);
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    vi.unstubAllGlobals();
  });

  it('says an image drawn once its lines are in the grid, and only then', async () => {
    const seen: string[][] = [];
    const onDrawn = vi.fn((_key: string) => { seen.push(shownNames(document.body)); });
    render(draw(rows('Alpha', 'Beta'), 'a', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    expect(seen).toEqual([['Alpha', 'Beta']]);
    expect(onDrawn).toHaveBeenCalledTimes(1);
  });

  it('says an image without lines drawn', async () => {
    const onDrawn = vi.fn();
    render(draw([], 'empty', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('empty'));
  });

  it('says a new key drawn on the lines the grid already holds once their cells are drawn for it', async () => {
    const { seen, onDrawn } = watch();
    const same = rows('Alpha');
    const view = render(draw(same, 'a', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    view.rerender(draw(same, 'b', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('b'));
    // Never while a cell still carries the mark of the former image.
    expect(seen.map(({ key, marks: shown }) => [key, [...new Set(shown)]])).toEqual([['a', ['a']], ['b', ['b']]]);
  });

  it('says an image drawn once the columns in the page are its own: a group added, then taken away', async () => {
    const { seen, onDrawn } = watch();
    const lines = rows('Alpha', 'Beta');
    const view = render(draw(lines, 'a', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    view.rerender(draw(lines, 'b', onDrawn, WITH_GROUP));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('b'));
    view.rerender(draw(lines, 'c', onDrawn, COLUMNS));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('c'));
    const without = ['name', 'status'];
    const withGroup = ['name', 'status', 'method'];
    expect(seen.map(({ key, rows: cells, titles, groups, marks: shown }) => ({ key, cells, titles, groups, marks: [...new Set(shown)] }))).toEqual([
      { key: 'a', cells: [without, without], titles: without, groups: [], marks: ['a'] },
      { key: 'b', cells: [withGroup, withGroup], titles: withGroup, groups: ['Allocations'], marks: ['b'] },
      { key: 'c', cells: [without, without], titles: without, groups: [], marks: ['c'] },
    ]);
  });

  it('says an image drawn on lines it keeps once each row has the height of its new content', async () => {
    // A cell's content is 20 px tall a line: a status with a `|` takes two.
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        if (!this.classList.contains('ag-cell-wrapper')) return 0;
        return this.textContent?.includes('|') ? 40 : 20;
      },
    });
    const report = observeSizes();
    const { seen, onDrawn } = watch();
    const one = rows('Alpha', 'Beta');
    const view = render(draw(one, 'a', onDrawn));
    await waitFor(() => { report(); expect(onDrawn).toHaveBeenCalledWith('a'); }, { timeout: 2000 });
    // The same lines (the same ids, kept by AG Grid), the statuses now on two lines.
    const two = one.map((row) => ({ ...row, status: `Two|lines of ${row.name}` }));
    view.rerender(draw(two, 'b', onDrawn));
    await waitFor(() => { report(); expect(onDrawn).toHaveBeenCalledWith('b'); }, { timeout: 2000 });
    const [first, second] = seen;
    expect(first.key).toBe('a');
    expect(second.key).toBe('b');
    expect([...new Set(second.marks)]).toEqual(['b']);
    // Each row as tall as its two lines (and the cell's padding), never the height of the former one.
    for (const height of second.heights) expect(height).toBeGreaterThanOrEqual(40);
    for (const [index, height] of second.heights.entries()) expect(height).toBeGreaterThan(first.heights[index]);
  });

  it('never says a new image drawn on the lines of the former one', async () => {
    const shown: Array<[string, string[]]> = [];
    const onDrawn = vi.fn((key: string) => { shown.push([key, shownNames(document.body)]); });
    const view = render(draw(rows('Alpha'), 'a', onDrawn));
    // The next image is given before the first one is drawn: only its own lines say it drawn.
    view.rerender(draw(rows('Gamma', 'Delta'), 'b', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('b'));
    expect(shown.filter(([key]) => key === 'b')).toEqual([['b', ['Gamma', 'Delta']]]);
  });

  it('waits for the rows to take the height of their cells before it says the image drawn', async () => {
    // Every cell's content is 40 px tall: AG Grid sizes each row from it, after it drew the row.
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains('ag-cell-wrapper') ? 40 : 0; },
    });
    const heights: number[][] = [];
    const onDrawn = vi.fn(() => {
      heights.push([...document.querySelectorAll<HTMLElement>('.ag-center-cols-container .ag-row')].map((row) => Number.parseFloat(row.style.height)));
    });
    render(draw(rows('Alpha', 'Beta'), 'a', onDrawn));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'), { timeout: 2000 });
    // Drawn with the rows at the height of their content (40 px and the cell's padding), never before.
    expect(heights).toHaveLength(1);
    expect(heights[0]).toHaveLength(2);
    for (const height of heights[0]) expect(height).toBeGreaterThanOrEqual(40);
  });

  // The totals at the grid's foot, one row per currency: two rows pinned at the bottom, with and without a
  // group of columns.
  it.each([['without a group', COLUMNS], ['with a group', WITH_GROUP]] as const)('says an image drawn with two rows of totals at its foot, %s', async (_name, columns) => {
    const onDrawn = vi.fn();
    const totals: Row[] = [
      { id: 'total-eur', name: 'Total EUR', status: '', method: '' },
      { id: 'total-usd', name: 'Total USD', status: '', method: '' },
    ];
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={columns} rowData={rows('Alpha', 'Beta')} pinnedColumn="name" getRowId={(p) => p.data.id} pinnedBottomRowData={totals} drawKey="a" onDrawn={onDrawn} />
      </ThemeProvider>,
    );
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    // The rows of totals as AG Grid writes them in the page, each with the image's mark in every cell.
    const foot = [...document.querySelectorAll('.ag-floating-bottom .ag-row')];
    expect(foot.map((row) => row.getAttribute('row-index'))).toEqual(['b-0', 'b-1']);
    expect([...new Set(marks())]).toEqual(['a']);
  });

  // React draws a cell's content after AG Grid took the image, at a moment jsdom does not reproduce: the
  // check is read on the real grid's page, with one part of it from another image.
  it('never takes a page whose cells or columns belong to another image for the image', async () => {
    let api: GridApi | null = null;
    const onDrawn = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <OperationGrid<Row> columns={COLUMNS} rowData={rows('Alpha', 'Beta')} pinnedColumn="name" getRowId={(p) => p.data.id} drawKey="a" onDrawn={onDrawn} onGridReady={(event) => { api = event.api as GridApi; }} />
      </ThemeProvider>,
    );
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    const grid = api!;
    const target = {
      key: 'a',
      rowData: grid.getGridOption('rowData'),
      columnDefs: grid.getGridOption('columnDefs'),
      pinnedBottomRowData: grid.getGridOption('pinnedBottomRowData'),
      width: null,
    };
    const shows = () => operationGridShows(grid, document.body, target);
    expect(shows()).toBe(true);
    // A cell still drawn for another image.
    const mark = document.querySelector('.ag-cell[col-id="status"] [data-operation-draw]')!;
    mark.setAttribute('data-operation-draw', 'z');
    expect(shows()).toBe(false);
    mark.setAttribute('data-operation-draw', 'a');
    expect(shows()).toBe(true);
    // A row holding the cell of a column the image does not have.
    const row = document.querySelector('.ag-center-cols-container .ag-row')!;
    const stray = row.querySelector('.ag-cell[col-id="status"]')!.cloneNode(true) as HTMLElement;
    stray.setAttribute('col-id', 'method');
    row.appendChild(stray);
    expect(shows()).toBe(false);
    stray.remove();
    // A row missing one of the image's cells.
    const cell = row.querySelector('.ag-cell[col-id="status"]')!;
    cell.remove();
    expect(shows()).toBe(false);
    row.appendChild(cell);
    expect(shows()).toBe(true);
    // A title of another column, a group title of another image.
    const header = document.querySelector('.ag-header-cell[col-id="status"]')!;
    const strayTitle = header.cloneNode(true) as HTMLElement;
    strayTitle.setAttribute('col-id', 'method');
    header.parentElement!.appendChild(strayTitle);
    expect(shows()).toBe(false);
    strayTitle.remove();
    const group = document.createElement('div');
    group.className = 'ag-header-group-cell';
    group.innerHTML = '<span class="ag-header-group-text">Allocations</span>';
    header.parentElement!.appendChild(group);
    expect(shows()).toBe(false);
    group.remove();
    expect(shows()).toBe(true);
    // A focused cell and title AG Grid keeps in the page for a shown column out of view (narrow grid,
    // scrolled): the image is drawn all the same. One of a column the image does not show is not.
    const inView = grid.getAllDisplayedVirtualColumns.bind(grid);
    grid.getAllDisplayedVirtualColumns = () => inView().filter((column) => column.getColId() !== 'status');
    try {
      expect(shows()).toBe(true);
      row.appendChild(stray);
      expect(shows()).toBe(false);
      stray.remove();
    } finally {
      grid.getAllDisplayedVirtualColumns = inView;
    }
    expect(shows()).toBe(true);
  });

  it('shows a name whole in a tooltip from the first drawing, only when its cell cuts it, on a line and on a total', async () => {
    const onDrawn = vi.fn();
    const total: Row = { id: 'total', name: 'Total EUR', status: '', method: '' };
    const image = (names: string[], key: string) => (
      <ThemeProvider theme={createAppTheme('light')}>
        {/* jsdom lays nothing out: AG Grid places its tooltip against the page's box, which has a size. */}
        <OperationGrid<Row> columns={COLUMNS} rowData={rows(...names)} pinnedColumn="name" getRowId={(p) => p.data.id} pinnedBottomRowData={[total]} drawKey={key} onDrawn={onDrawn} popupParent={document.body} />
      </ThemeProvider>
    );
    const view = render(image(['Alpha', 'Beta'], 'a'));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('a'));
    const nameCell = (rowIndex: string) => document.querySelector<HTMLElement>(`.ag-row[row-index="${rowIndex}"] .ag-cell[col-id="name"]`)!;
    // The cell as the browser lays it out: as wide as its name, or narrower (the name cut).
    const lay = (cell: HTMLElement, cut: boolean) => {
      Object.defineProperty(cell, 'scrollWidth', { configurable: true, value: cut ? 160 : 100 });
      Object.defineProperty(cell, 'clientWidth', { configurable: true, value: 100 });
    };
    /** The tooltip the grid shows once the pointer has rested on the cell, then the pointer leaves. */
    const hover = async (cell: HTMLElement) => {
      fireEvent.mouseEnter(cell);
      fireEvent.mouseMove(cell);
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 250); }); });
      const shown = document.querySelector('.ag-tooltip')?.textContent ?? null;
      fireEvent.mouseLeave(cell);
      // Gone before the pointer reaches another cell.
      await waitFor(() => expect(document.querySelector('.ag-tooltip')).toBeNull());
      return shown;
    };
    lay(nameCell('0'), true);
    lay(nameCell('1'), false);
    lay(nameCell('b-0'), true);
    expect(await hover(nameCell('0'))).toBe('Alpha');
    expect(await hover(nameCell('1'))).toBeNull();
    expect(await hover(nameCell('b-0'))).toBe('Total EUR');
    // The next image (its columns given again, the rows kept): the names keep their tooltip.
    view.rerender(image(['Alpha', 'Beta', 'Gamma'], 'b'));
    await waitFor(() => expect(onDrawn).toHaveBeenCalledWith('b'));
    lay(nameCell('0'), true);
    lay(nameCell('2'), true);
    expect(await hover(nameCell('0'))).toBe('Alpha');
    expect(await hover(nameCell('2'))).toBe('Gamma');
  }, 15000);

  it('says once in the console, some seconds after, what the grid does not show of an image it cannot draw', async () => {
    // A browser that never reports the grid's width: the columns wait for it, the image is never drawn.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const onDrawn = vi.fn();
      render(draw(rows('Alpha'), 'a', onDrawn));
      await act(async () => { vi.advanceTimersByTime(OPERATION_DRAW_DIAGNOSIS_MS - 100); });
      expect(warn).not.toHaveBeenCalled();
      await act(async () => { vi.advanceTimersByTime(200); });
      expect(onDrawn).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/the image a is not drawn 5 s after it was given: the columns are sized for a width of null, the grid is 0 wide/);
      await act(async () => { vi.advanceTimersByTime(3 * OPERATION_DRAW_DIAGNOSIS_MS); });
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      warn.mockRestore();
    }
  });

  // Each change of shape an operation's options make, both ways, from a wide page and a narrow one: the
  // allocations group added to the amounts, alone, taken away; the page narrower than the columns, then
  // wide again; one then two rows of totals, and back; the lines gone, then back.
  it('keeps the box at the former image\'s height through each wait, then gives it the new one at the signal, and chooses the layout once', async () => {
    const WIDE = 2400;
    const NARROW = 150;
    const ONLY_GROUP: OperationColumnDef<Row>[] = [COLUMNS[0], WITH_GROUP[2]];
    // Allocations too wide for the frame the amounts keep to: the box takes the page's width.
    const MANY_GROUP: OperationColumnDef<Row>[] = [...COLUMNS, {
      headerName: 'Allocations',
      children: ['Method', 'Company', 'Department', 'Cost centre', 'Share'].map((headerName, index) => ({
        colId: `allocation-${index}`, field: 'method' as const, headerName, fit: { kind: 'label' as const, share: `allocation-${index}` },
      })),
    }];
    const total = (currency: string): Row => ({ id: `total-${currency}`, name: `Total ${currency}`, status: '', method: '' });
    type Shape = { name: string; columns: OperationColumnDef<Row>[]; room: number; totals: number; lines: number };
    const start: Shape = { name: 'amounts', columns: COLUMNS, room: WIDE, totals: 0, lines: 3 };
    const steps: Shape[] = [
      { ...start, name: 'amounts and allocations', columns: WITH_GROUP },
      { ...start, name: 'allocations', columns: ONLY_GROUP },
      { ...start, name: 'amounts and allocations, again', columns: WITH_GROUP },
      { ...start, name: 'amounts, again' },
      { ...start, name: 'amounts and allocations wider than the frame', columns: MANY_GROUP },
      { ...start, name: 'amounts in the frame again' },
      { ...start, name: 'narrow', room: NARROW },
      { ...start, name: 'narrow, allocations added', room: NARROW, columns: WITH_GROUP },
      { ...start, name: 'narrow, allocations taken away', room: NARROW },
      { ...start, name: 'wide' },
      { ...start, name: 'one total', totals: 1 },
      { ...start, name: 'two totals', totals: 2 },
      { ...start, name: 'two totals, allocations added', totals: 2, columns: WITH_GROUP },
      { ...start, name: 'one total, again', totals: 1 },
      { ...start, name: 'no total' },
      { ...start, name: 'no line', lines: 0 },
      { ...start, name: 'lines again' },
      { ...start, name: 'narrow, no line', room: NARROW, lines: 0 },
      { ...start, name: 'narrow, lines again', room: NARROW },
    ];
    const lines = ['Alpha', 'Beta', 'Gamma'];
    const page = layOut(start.room);
    (window as any).zzLog = [];
    const signals: Array<{ key: string; look: ReturnType<typeof page.look> }> = [];
    const onDrawn = vi.fn((key: string) => { signals.push({ key, look: page.look() }); });
    const draw2 = (shape: Shape, key: string, loading: boolean) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <div>
          <OperationGrid<Row>
            columns={shape.columns}
            rowData={rows(...lines.slice(0, shape.lines))}
            pinnedColumn="name"
            getRowId={(p) => p.data.id}
            pinnedBottomRowData={['EUR', 'USD'].slice(0, shape.totals).map(total)}
            loading={loading}
            drawKey={key}
            onDrawn={onDrawn}
          />
        </div>
      </ThemeProvider>
    );
    const view = render(draw2(start, 'k0', true));
    await waitFor(() => { page.report(); expect(onDrawn).toHaveBeenCalledWith('k0'); }, { timeout: 3000 });
    view.rerender(draw2(start, 'k0', false));
    page.report();

    const table: Array<{ name: string; heights: number[]; layouts: boolean[]; wide: boolean; drawn: boolean }> = [];
    for (const [index, shape] of steps.entries()) {
      const key = `k${index + 1}`;
      const before = page.look();
      const seen = [before];
      page.setRoom(shape.room);
      view.rerender(draw2(shape, key, true));
      seen.push(page.look());
      await waitFor(() => {
        page.report();
        if (!onDrawn.mock.calls.some(([drawn]) => drawn === key)) seen.push(page.look());
        expect(onDrawn).toHaveBeenCalledWith(key);
      }, { timeout: 3000 });
      seen.push(signals.find((signal) => signal.key === key)!.look);
      // The page leaves its wait at the signal; the browser lays the page out again, twice.
      view.rerender(draw2(shape, key, false));
      page.report();
      const after = page.look();
      page.report();
      seen.push(after, page.look());
      table.push({
        name: shape.name,
        // The heights the box took, in order, each once.
        heights: seen.map(({ height }) => height!).filter((height, at, all) => at === 0 || height !== all[at - 1]),
        // The layouts the grid took after the former image's, in order, each once.
        layouts: seen.slice(1).map(({ wide }) => wide).filter((wide, at, all) => at === 0 || wide !== all[at - 1]),
        wide: after.wide,
        drawn: true,
      });
    }
    // The box's height for an image: the narrow grid's own (its titles and lines), else its titles, lines and totals.
    const boxHeight = (shape: Shape) => (shape.room === NARROW ? 88 + 40 * shape.lines : 50 + 40 * (shape.lines + shape.totals));
    const once = <T,>(former: T, next: T) => (former === next ? [next] : [former, next]);
    expect(table).toEqual(steps.map((shape, index) => {
      const former = index === 0 ? start : steps[index - 1];
      return {
        name: shape.name,
        // From the former image's height straight to the new one's, at the signal.
        heights: once(boxHeight(former), boxHeight(shape)),
        // The former layout, then the new one, chosen once: never back and forth.
        layouts: once(former.room === WIDE, shape.room === WIDE),
        wide: shape.room === WIDE,
        drawn: true,
      };
    }));
    console.log('ZZ', JSON.stringify([...new Set((window as any).zzLog.map((x: unknown) => JSON.stringify(x)))]));
  }, 60000);

  it('says nothing once it is gone, even while an image waits', async () => {
    const onDrawn = vi.fn();
    const view = render(draw(rows('Alpha'), 'a', onDrawn));
    view.unmount();
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    expect(onDrawn).not.toHaveBeenCalled();
  });

  it('says nothing without a key', async () => {
    const onDrawn = vi.fn();
    render(draw(rows('Alpha'), undefined, onDrawn));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
    expect(onDrawn).not.toHaveBeenCalled();
  });
});
