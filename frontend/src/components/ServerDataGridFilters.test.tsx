import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubOffsetParent } from '../test/jsdomOffsetParent';

// The real AG Grid (reactive custom components) through ServerDataGrid: how the column filters
// follow the models the grid hands them.
vi.mock('react-i18next', () => {
  const translation = {
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en', getResourceBundle: () => ({}) },
  };
  return { useTranslation: () => translation };
});
vi.mock('../api', () => ({ default: { get: vi.fn() } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, profile: { id: 'u-1' } }) }));
vi.mock('../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'test' }) }));
vi.mock('../config/ThemeContext', () => ({ useThemeMode: () => ({ resolvedMode: 'light' }) }));
vi.mock('../i18n/useLocale', () => ({ useLocale: () => 'en' }));

import api from '../api';
import ServerDataGrid, { DATE_COLUMN_FILTER } from './ServerDataGrid';
import CheckboxSetFilter from './CheckboxSetFilter';
import CheckboxSetFloatingFilter from './CheckboxSetFloatingFilter';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const VALUES = ['Alpha', 'Bravo', 'Charlie'];
const quiet = (ms = 400) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

type GridProps = {
  onGridApiReady?: (api: any) => void;
  initialFilterModel?: any;
  initialState?: any;
  getValues?: (ctx: unknown) => Promise<Array<{ value: string }>>;
  refreshKey?: number;
  queryClient: QueryClient;
  onQueryStateChange?: (state: any) => void;
  onSearchChange?: (search: string) => void;
  defaultHiddenColumns?: string[];
  columnPreferencesKey?: string;
  /** Adds a column kept out of the chooser, the way a list carries a link filter. */
  withSuppressedColumn?: boolean;
  showFilteredColumns?: boolean;
  filteredColumnsAfter?: string;
  /** Adds a column hidden by default whose rows hold several values, as the budget list's "To check". */
  withChecksColumn?: boolean;
  /** Adds a date column with the grid's date filter. */
  withDateColumn?: boolean;
  /** That date column uses the date menu under the header, as the asset list does. */
  withDateMenu?: boolean;
  /** The page has no use for the Status column now. */
  statusUnused?: boolean;
};

type Row = { id: string; name: string; other: string; status: string; secret?: string };

/** The grid's columns: two text ones and a set filter that remembers its values. */
function columns(withSuppressedColumn: boolean, getValues?: (ctx: unknown) => Promise<Array<{ value: string }>>) {
  const base = [
    { field: 'name', headerName: 'Name' },
    { field: 'other', headerName: 'Other' },
    {
      field: 'status',
      headerName: 'Status',
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: getValues
        ? { getValues, searchable: false }
        : { values: VALUES.map((value) => ({ value })), searchable: false },
    } as any,
  ];
  if (!withSuppressedColumn) return base;
  // Hidden and out of the chooser on purpose: it only exists to carry a filter coming from a link.
  return [...base, { field: 'secret', headerName: 'Secret', hide: true, defaultHidden: true, suppressColumnsToolPanel: true } as any];
}

/** Writes the address of the page into a box the test reads. */
function SearchSpy({ onChange }: { onChange: (search: string) => void }) {
  const location = useLocation();
  useEffect(() => { onChange(location.search); }, [location.search, onChange]);
  return null;
}

const DATE_COLUMN = { field: 'due', headerName: 'Due', width: 120, filter: 'agDateColumnFilter' } as any;
const DATE_MENU_COLUMN = { field: 'due', headerName: 'Due', width: 170, ...DATE_COLUMN_FILTER } as any;

/** Shaped as the budget list's "To check" column: hidden by default, one box per check, several per row. */
const CHECKS_COLUMN = {
  colId: 'to_check',
  headerName: 'To check',
  defaultHidden: true,
  filter: CheckboxSetFilter,
  floatingFilterComponent: CheckboxSetFloatingFilter,
  filterParams: { values: [{ value: 'quantity_price', label: 'Quantity and price' }, { value: 'coa_mismatch', label: 'Account outside the chart' }, { value: null }], searchable: false },
  valueGetter: (p: any) => (p.data?.to_check ?? []).join(', '),
} as any;

function Grid({ queryClient, getValues, withSuppressedColumn, withDateColumn, withDateMenu, withChecksColumn, statusUnused, onSearchChange, ...props }: GridProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        {onSearchChange && <SearchSpy onChange={onSearchChange} />}
        <ServerDataGrid<Row>
          columns={[...columns(!!withSuppressedColumn, getValues).map((col) => (statusUnused !== undefined && col.field === 'status' ? { ...col, unused: statusUnused } : col)), ...(withDateColumn ? [withDateMenu ? DATE_MENU_COLUMN : DATE_COLUMN] : []), ...(withChecksColumn ? [CHECKS_COLUMN] : [])]}
          endpoint="/things"
          queryKey="things"
          defaultSort={{ field: 'name', direction: 'ASC' }}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function floatingFilterCell(colId: string): HTMLElement {
  const index = document.querySelector(`.ag-header-cell[col-id="${colId}"]`)!.getAttribute('aria-colindex');
  return document.querySelector(`.ag-floating-filter[aria-colindex="${index}"]`) as HTMLElement;
}

function checkbox(label: string): HTMLInputElement | null {
  const el = Array.from(document.querySelectorAll('.ag-popup label')).find((l) => l.textContent === label);
  return (el?.querySelector('input') as HTMLInputElement) ?? null;
}

const checked = () => VALUES.map((value) => `${value}=${checkbox(value)?.checked}`).join(' ');

async function openStatusFilter() {
  fireEvent.click(floatingFilterCell('status').querySelector('button')!);
  await waitFor(() => expect(checkbox('Bravo')).not.toBeNull());
}

async function closeStatusFilter() {
  // AG Grid listens for a click outside the popup from the tick after it opened.
  await quiet(20);
  fireEvent.mouseDown(document.body);
  await waitFor(() => expect(document.querySelector('.ag-popup label')).toBeNull());
}

/** The filters of the grid's last page request, or null when that request carried none. */
function lastRequestFilters(): unknown {
  const call = get.mock.calls[get.mock.calls.length - 1] as any[] | undefined;
  const params = (call?.[1]?.params ?? {}) as Record<string, unknown>;
  return 'filters' in params ? params.filters : null;
}

/** The column chooser's row for a header name, when the popover is open. */
function chooserRow(headerName: string): HTMLElement | null {
  return Array.from(document.querySelectorAll('.MuiPopover-root label'))
    .find((label) => label.textContent === headerName) as HTMLElement ?? null;
}

/** Unticks or ticks a column in the chooser, opening the popover when it is closed. */
async function toggleInChooser(headerName: string) {
  if (!chooserRow(headerName)) {
    fireEvent.click(screen.getByText('common:buttons.chooseColumns'));
    await waitFor(() => expect(chooserRow(headerName)).not.toBeNull());
  }
  fireEvent.click(chooserRow(headerName)!.querySelector('input')!);
  await quiet();
}

async function mount(props: Omit<GridProps, 'queryClient' | 'onGridApiReady'> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let gridApi: any = null;
  const view = render(<Grid queryClient={queryClient} onGridApiReady={(a) => { gridApi = a; }} {...props} />);
  await waitFor(() => expect(gridApi).not.toBeNull());
  await waitFor(() => expect(get).toHaveBeenCalled());
  await quiet();
  const rerender = (next: Omit<GridProps, 'queryClient'>) => view.rerender(
    <Grid queryClient={queryClient} onGridApiReady={(a) => { gridApi = a; }} {...props} {...next} />,
  );
  return { api: () => gridApi, rerender };
}

describe('ServerDataGrid column filters follow the grid model', () => {
  beforeEach(() => {
    stubOffsetParent();
    get.mockReset();
    get.mockImplementation(async () => ({ data: { items: [{ id: '1', name: 'one', other: 'x', status: 'Alpha' }], total: 1 } }));
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
      removeItem: (key: string) => { stored.delete(key); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const layoutPopups = () => {
    // jsdom lays nothing out: AG Grid closes a popup whose anchor has an empty box.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 10, left: 10, right: 110, bottom: 30, width: 100, height: 20, x: 10, y: 10, toJSON: () => ({}) } as DOMRect);
  };

  it('set filter: after the column cross, every box is ticked again and the next click starts from all values', async () => {
    const grid = await mount();
    layoutPopups();
    await openStatusFilter();
    fireEvent.click(checkbox('Bravo')!);
    await waitFor(() => expect(grid.api().getFilterModel()).toEqual({ status: { filterType: 'set', values: ['Alpha', 'Charlie'] } }));
    await closeStatusFilter();

    fireEvent.click(floatingFilterCell('status').querySelector('button[aria-label="filters.clearFilter"]')!);
    await waitFor(() => expect(grid.api().getFilterModel()).toEqual({}));
    await openStatusFilter();
    expect(checked()).toBe('Alpha=true Bravo=true Charlie=true');

    fireEvent.click(checkbox('Charlie')!);
    await waitFor(() => expect(grid.api().getFilterModel()).toEqual({ status: { filterType: 'set', values: ['Alpha', 'Bravo'] } }));
  }, 30_000);

  it('set filter: a reset of every filter ticks every box again', async () => {
    const grid = await mount();
    layoutPopups();
    await openStatusFilter();
    fireEvent.click(checkbox('Bravo')!);
    await waitFor(() => expect(grid.api().getFilterModel().status).toBeDefined());
    await closeStatusFilter();
    await act(async () => { grid.api().setFilterModel({}); });
    await openStatusFilter();
    expect(checked()).toBe('Alpha=true Bravo=true Charlie=true');
  }, 30_000);

  it('set filter: after a refresh (a delete, an import) the next opening asks the values again', async () => {
    const getValues = vi.fn(async () => VALUES.map((value) => ({ value })));
    const grid = await mount({ getValues, refreshKey: 0 });
    layoutPopups();
    await openStatusFilter();
    expect(getValues).toHaveBeenCalledTimes(1);
    await closeStatusFilter();

    // Opened again on the same list: the values are still fresh.
    await openStatusFilter();
    await quiet(50);
    expect(getValues).toHaveBeenCalledTimes(1);
    await closeStatusFilter();

    grid.rerender({ getValues, refreshKey: 1 });
    await openStatusFilter();
    await waitFor(() => expect(getValues).toHaveBeenCalledTimes(2));
  }, 30_000);

  it('text box: shows the model the list starts with, and its cross', async () => {
    await mount({ initialFilterModel: { name: { filterType: 'text', type: 'contains', filter: 'abc' } } });
    const cell = floatingFilterCell('name');
    expect((cell.querySelector('input') as HTMLInputElement).value).toBe('abc');
    const cross = cell.querySelector('button[aria-label="filters.clearFilter"]') as HTMLElement;
    expect(getComputedStyle(cross).visibility).toBe('visible');
  }, 30_000);

  it('text box: shows a model set from outside, and an empty box after a reset', async () => {
    const grid = await mount();
    const input = floatingFilterCell('name').querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('');
    await act(async () => { grid.api().setFilterModel({ name: { filterType: 'text', type: 'contains', filter: 'xyz' } }); });
    await waitFor(() => expect(input.value).toBe('xyz'));
    await act(async () => { grid.api().setFilterModel({}); });
    await waitFor(() => expect(input.value).toBe(''));
  }, 30_000);

  it('text box: text being typed is not overwritten by another column change, and keeps its spaces once applied', async () => {
    const grid = await mount({ initialFilterModel: { name: { filterType: 'text', type: 'contains', filter: 'abc' } } });
    const input = floatingFilterCell('name').querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'abcd' } });
    await act(async () => {
      grid.api().setFilterModel({ ...grid.api().getFilterModel(), other: { filterType: 'text', type: 'contains', filter: 'x' } });
    });
    expect(input.value).toBe('abcd');
    await waitFor(() => expect(grid.api().getFilterModel().name).toMatchObject({ filter: 'abcd' }));
    expect(input.value).toBe('abcd');

    // Applied trimmed, the text in the box keeps its trailing space for the next word.
    fireEvent.change(input, { target: { value: 'abcd ' } });
    await quiet();
    expect(grid.api().getFilterModel().name).toMatchObject({ filter: 'abcd' });
    expect(input.value).toBe('abcd ');
  }, 30_000);

  it('text box: the cross keeps the focus in the box, so the typed text is not applied before the clear', async () => {
    const grid = await mount();
    const cell = floatingFilterCell('name');
    const input = cell.querySelector('input') as HTMLInputElement;
    const changes = vi.fn();
    grid.api().addEventListener('filterChanged', changes);
    fireEvent.change(input, { target: { value: 'abc' } });
    const cross = cell.querySelector('button[aria-label="filters.clearFilter"]') as HTMLElement;
    // Default prevented: the box does not lose the focus (no blur, no apply).
    expect(fireEvent.mouseDown(cross)).toBe(false);
    fireEvent.click(cross);
    await quiet();
    expect(changes).not.toHaveBeenCalled();
    expect(input.value).toBe('');
    expect(grid.api().getFilterModel()).toEqual({});
  }, 30_000);

  /*
   * A column leaving the view takes its filter with it: AG Grid keeps filtering on a hidden column,
   * so the list would stay narrowed by a filter nobody can see, clear or link to anymore. A filter
   * on a column that was already hidden (a link filtered by a column out of the chooser) stays.
   */

  it('unticking a filtered column drops its filter, and the list reloads without it', async () => {
    const queryStates: any[] = [];
    const search = { current: '' };
    const grid = await mount({
      onQueryStateChange: (state: any) => queryStates.push(state),
      onSearchChange: (next: string) => { search.current = next; },
    });
    await act(async () => {
      grid.api().setFilterModel({ status: { filterType: 'set', values: ['Alpha'] } });
    });
    await quiet();
    await waitFor(() => expect(String(lastRequestFilters())).toContain('status'));
    await waitFor(() => expect(search.current).toContain('filters'));

    queryStates.length = 0;
    await toggleInChooser('Status');

    expect(grid.api().getColumn('status').isVisible()).toBe(false);
    expect(grid.api().getFilterModel()).toEqual({});
    await waitFor(() => expect(lastRequestFilters()).toBeNull());
    expect(queryStates[queryStates.length - 1]?.filterModel).toEqual({});
    await waitFor(() => expect(search.current).not.toContain('filters'));
  }, 30_000);

  it('a column unticked and ticked back shows an empty filter box', async () => {
    const grid = await mount();
    await act(async () => {
      grid.api().setFilterModel({ status: { filterType: 'set', values: ['Alpha'] } });
    });
    await quiet();

    await toggleInChooser('Status');
    expect(grid.api().getColumn('status').isVisible()).toBe(false);
    await toggleInChooser('Status');
    expect(grid.api().getColumn('status').isVisible()).toBe(true);

    const cell = floatingFilterCell('status');
    await waitFor(() => expect(cell.querySelector('button[aria-label="filters.clearFilter"]')).toBeNull());
    expect(cell.textContent).toContain('labels.all');
  }, 30_000);

  it('Reset columns sending a filtered column back to hidden clears its filter', async () => {
    const grid = await mount({ defaultHiddenColumns: ['status'], columnPreferencesKey: 'things' });
    expect(grid.api().getColumn('status').isVisible()).toBe(false);

    await toggleInChooser('Status');
    expect(grid.api().getColumn('status').isVisible()).toBe(true);
    await act(async () => {
      grid.api().setFilterModel({ status: { filterType: 'set', values: ['Alpha'] } });
    });
    await quiet();

    fireEvent.click(screen.getByText('common:buttons.resetColumns'));
    await quiet();

    expect(grid.api().getColumn('status').isVisible()).toBe(false);
    expect(grid.api().getFilterModel()).toEqual({});
    await waitFor(() => expect(lastRequestFilters()).toBeNull());
  }, 30_000);

  it('a filter on an already hidden column survives another column being hidden and a reset', async () => {
    const grid = await mount({
      initialState: { filter: { filterModel: { status: { filterType: 'set', values: ['Alpha'] } } } },
      defaultHiddenColumns: ['status'],
      columnPreferencesKey: 'things',
    });
    await quiet();
    expect(grid.api().getColumn('status').isVisible()).toBe(false);
    expect(grid.api().getFilterModel()).toHaveProperty('status');

    await toggleInChooser('Other');
    expect(grid.api().getColumn('other').isVisible()).toBe(false);
    expect(grid.api().getFilterModel()).toHaveProperty('status');

    fireEvent.click(screen.getByText('common:buttons.resetColumns'));
    await quiet();
    expect(grid.api().getFilterModel()).toHaveProperty('status');
    await waitFor(() => expect(String(lastRequestFilters())).toContain('status'));
  }, 30_000);

  it('only the filter of the column leaving the view is dropped', async () => {
    const grid = await mount();
    await act(async () => {
      grid.api().setFilterModel({
        status: { filterType: 'set', values: ['Alpha'] },
        other: { filterType: 'text', type: 'contains', filter: 'x' },
      });
    });
    await quiet();

    await toggleInChooser('Status');

    expect(grid.api().getFilterModel()).toEqual({ other: { filterType: 'text', type: 'contains', filter: 'x' } });
    await waitFor(() => expect(String(lastRequestFilters())).toContain('other'));
    expect(String(lastRequestFilters())).not.toContain('status');
  }, 30_000);

  const savedHide = (colId: string) => (JSON.parse(localStorage.getItem('grid-columns:test:u-1:things') ?? '[]') as Array<{ colId: string; hide?: boolean }>)
    .find((state) => state.colId === colId)?.hide;

  it('with showFilteredColumns, a starting filter on a hidden column shows that column for this visit, not in the saved layout', async () => {
    const grid = await mount({
      initialState: { filter: { filterModel: { status: { filterType: 'set', values: [null] } } } },
      defaultHiddenColumns: ['status'],
      columnPreferencesKey: 'things',
      showFilteredColumns: true,
    });
    await quiet();
    expect(grid.api().getColumn('status').isVisible()).toBe(true);
    expect(grid.api().getFilterModel()).toEqual({ status: { filterType: 'set', values: [null] } });
    // The filter shows in its box, with the cross that clears it.
    await waitFor(() => expect(floatingFilterCell('status').querySelector('button[aria-label="filters.clearFilter"]')).not.toBeNull());
    expect(String(lastRequestFilters())).toContain('status');
    expect(savedHide('status')).not.toBe(false);

    // Another layout change is saved, the column shown for the visit still is not.
    await toggleInChooser('Other');
    expect(grid.api().getColumn('status').isVisible()).toBe(true);
    expect(savedHide('other')).toBe(true);
    expect(savedHide('status')).toBe(true);
  }, 30_000);

  it('with showFilteredColumns, a column shown for the visit is saved once the user shows it in the chooser', async () => {
    const grid = await mount({
      initialState: { filter: { filterModel: { status: { filterType: 'set', values: ['Alpha'] } } } },
      defaultHiddenColumns: ['status'],
      columnPreferencesKey: 'things',
      showFilteredColumns: true,
    });
    await quiet();
    expect(grid.api().getColumn('status').isVisible()).toBe(true);
    await toggleInChooser('Status');
    expect(grid.api().getColumn('status').isVisible()).toBe(false);
    await toggleInChooser('Status');
    expect(grid.api().getColumn('status').isVisible()).toBe(true);
    expect(savedHide('status')).toBe(false);
  }, 30_000);

  it('with showFilteredColumns, a link\'s filter on one check of a column hidden by default shows it right after the name, for the visit only (D12)', async () => {
    const filter = { to_check: { filterType: 'set', values: ['quantity_price'] } };
    const grid = await mount({
      withChecksColumn: true,
      initialState: { filter: { filterModel: filter } },
      columnPreferencesKey: 'things',
      showFilteredColumns: true,
      filteredColumnsAfter: 'name',
    });
    await quiet();
    expect(grid.api().getColumn('to_check').isVisible()).toBe(true);
    expect((grid.api().getColumnState() as Array<{ colId: string }>).map((c) => c.colId).slice(0, 2)).toEqual(['name', 'to_check']);
    expect(grid.api().getFilterModel()).toEqual(filter);
    expect(JSON.parse(String(lastRequestFilters()))).toEqual(filter);
    expect(savedHide('to_check')).not.toBe(false);
  }, 30_000);

  it('with showFilteredColumns, a column kept out of the chooser stays hidden with its filter', async () => {
    const grid = await mount({
      withSuppressedColumn: true,
      columnPreferencesKey: 'things',
      initialFilterModel: { secret: { filterType: 'text', type: 'contains', filter: 'abc' } },
      showFilteredColumns: true,
    });
    await quiet();
    expect(grid.api().getColumn('secret').isVisible()).toBe(false);
    expect(grid.api().getFilterModel()).toHaveProperty('secret');
  }, 30_000);

  it('a column the page stops using leaves the grid and the chooser, and comes back as the person left it', async () => {
    const grid = await mount({ columnPreferencesKey: 'things', statusUnused: false });
    const visible = () => grid.api().getColumn('status').isVisible();
    const unused = async (statusUnused: boolean) => { grid.rerender({ statusUnused }); await quiet(); };
    expect(visible()).toBe(true);
    await unused(true);
    expect(visible()).toBe(false);
    // Another column hidden meanwhile saves the layout, with the choice the person made for this one.
    await toggleInChooser('Other');
    expect(chooserRow('Status')).toBeNull();
    expect(savedHide('other')).toBe(true);
    expect(savedHide('status')).toBe(false);
    await unused(false);
    expect(visible()).toBe(true);
    expect(grid.api().getColumn('other').isVisible()).toBe(false);

    // Hidden by the person: it stays hidden through new columns and after another place.
    await toggleInChooser('Status');
    await unused(false);
    expect(visible()).toBe(false);
    await unused(true);
    await unused(false);
    expect(visible()).toBe(false);
    expect(savedHide('status')).toBe(true);
  }, 30_000);

  it('a column used again before the grid is ready still leaves it the next time', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let api: any = null;
    const grid = (statusUnused: boolean) => (
      <Grid queryClient={queryClient} onGridApiReady={(a) => { api = a; }} columnPreferencesKey="things" statusUnused={statusUnused} />
    );
    const view = render(grid(true));
    expect(api).toBeNull();
    view.rerender(grid(false));
    await waitFor(() => expect(api).not.toBeNull());
    await quiet();
    expect(api.getColumn('status').isVisible()).toBe(true);
    view.rerender(grid(true));
    await quiet();
    expect(api.getColumn('status').isVisible()).toBe(false);
  }, 30_000);

  it('a saved layout opened while the page does not use a column gives it back as saved', async () => {
    localStorage.setItem('grid-columns:test:u-1:things', JSON.stringify([{ colId: 'name', hide: false }, { colId: 'status', hide: false }]));
    const grid = await mount({ columnPreferencesKey: 'things', statusUnused: true });
    expect(grid.api().getColumn('status').isVisible()).toBe(false);
    expect(savedHide('status')).toBe(false);
    grid.rerender({ statusUnused: false });
    await quiet();
    expect(grid.api().getColumn('status').isVisible()).toBe(true);
  }, 30_000);

  it('date filter: the floating cell opens the date menu and keeps no text box', async () => {
    // A date column used to inherit the text box. Typing a date there wrote a text model the date
    // filter dropped, so the list and the address stayed unchanged. The cell now opens the menu.
    layoutPopups();
    await mount({ withDateColumn: true, withDateMenu: true });
    const cell = floatingFilterCell('due');
    expect(cell.querySelector('input')).toBeNull();
    fireEvent.click(cell.querySelector('button')!);
    await waitFor(() => expect(document.querySelector('.ag-popup input[inputmode="numeric"]')).not.toBeNull());
  }, 30_000);

  it('date filter: Escape closes the menu opened from the cell, whose date field has the focus', async () => {
    layoutPopups();
    await mount({ withDateColumn: true, withDateMenu: true });
    const button = floatingFilterCell('due').querySelector('button')!;
    // The first opening builds the filter, the next one shows it again.
    for (const opening of ['first', 'second']) {
      button.focus();
      fireEvent.click(button);
      const input = await waitFor(() => {
        const field = document.querySelector('.ag-popup .ag-filter-date-from input');
        expect(field, opening).not.toBeNull();
        return field!;
      });
      await waitFor(() => expect(document.activeElement, opening).toBe(input));
      await quiet();
      fireEvent.keyDown(input, { key: 'Escape' });
      await waitFor(() => expect(document.querySelector('.ag-popup'), opening).toBeNull());
    }
  }, 30_000);

  /** What a page does when it builds its columns at each render: the grid gets new ones after each filter. */
  const rebuildColumns = (api: () => any) => act(() => { api().setGridOption('columnDefs', api().getColumnDefs().map((col: object) => ({ ...col }))); });

  it('date filter: a page that rebuilds its columns under the open menu keeps the filter and the field', async () => {
    layoutPopups();
    const { api } = await mount({ withDateColumn: true, withDateMenu: true });
    fireEvent.click(floatingFilterCell('due').querySelector('button')!);
    const field = () => document.querySelector('.ag-popup .ag-filter-date-from input') as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(field()));
    fireEvent.change(field(), { target: { value: '02012025' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    await waitFor(() => expect(api().getFilterModel().due?.dateFrom).toBe('2025-01-02 00:00:00'));
    const before = field();
    rebuildColumns(api);
    await quiet();
    // The very same field: a calendar opened from it stays.
    expect(field()).toBe(before);
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('02/01/2025');
    act(() => field().blur());
    await quiet();
    expect(api().getFilterModel().due?.dateFrom).toBe('2025-01-02 00:00:00');
  }, 30_000);

  it('date filter: "Between" chosen over another condition stays when the page rebuilds its columns', async () => {
    layoutPopups();
    const { api } = await mount({ withDateColumn: true, withDateMenu: true, initialFilterModel: { due: { filterType: 'date', type: 'greaterThan', dateFrom: '2025-01-01 00:00:00', dateTo: null } } });
    fireEvent.click(floatingFilterCell('due').querySelector('button')!);
    const picker = () => document.querySelector('.ag-popup .ag-filter-select .ag-picker-field-wrapper') as HTMLElement;
    await waitFor(() => expect(picker()?.textContent).toMatch(/after|greater/i));
    await quiet();
    const chosen = () => picker().textContent;
    fireEvent.mouseDown(picker());
    fireEvent.click(picker());
    const between = await waitFor(() => {
      const item = Array.from(document.querySelectorAll('.ag-select-list-item')).find((el) => /between|range/i.test(el.textContent ?? ''));
      expect(item).toBeTruthy();
      return item!;
    });
    fireEvent.mouseDown(between);
    await waitFor(() => expect(chosen()).toMatch(/between|range/i));
    // One date of two filters nothing: the filter leaves, and the page renders without it.
    await waitFor(() => expect(api().getFilterModel()).toEqual({}));
    rebuildColumns(api);
    await quiet();
    expect(chosen()).toMatch(/between|range/i);
    const [from, to] = ['from', 'to'].map((end) => document.querySelector(`.ag-popup .ag-filter-date-${end} input`) as HTMLInputElement);
    fireEvent.focus(from);
    expect(from.value).toBe('01/01/2025');
    fireEvent.focus(to);
    fireEvent.change(to, { target: { value: '30062025' } });
    fireEvent.keyDown(to, { key: 'Enter' });
    await waitFor(() => expect(api().getFilterModel().due).toMatchObject({ type: 'inRange', dateFrom: '2025-01-01 00:00:00', dateTo: '2025-06-30 00:00:00' }));
  }, 30_000);

  it('date filter: Escape closes the menu on a condition that takes no date', async () => {
    layoutPopups();
    await mount({ withDateColumn: true, withDateMenu: true, initialFilterModel: { due: { filterType: 'date', type: 'blank', dateFrom: null, dateTo: null } } });
    fireEvent.click(floatingFilterCell('due').querySelector('button')!);
    await waitFor(() => expect(document.querySelector('.ag-popup')?.contains(document.activeElement)).toBe(true));
    await quiet();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(document.querySelector('.ag-popup')).toBeNull());
  }, 30_000);

  it('a date column opens wide enough for its filter, and keeps the width the person saved', async () => {
    const first = await mount({ withDateColumn: true, columnPreferencesKey: 'things' });
    expect(first.api().getColumn('due').getActualWidth()).toBe(160);
    cleanup();
    localStorage.setItem('grid-columns:test:u-1:things', JSON.stringify([{ colId: 'name', hide: false }, { colId: 'due', hide: false, width: 110 }]));
    const saved = await mount({ withDateColumn: true, columnPreferencesKey: 'things' });
    expect(saved.api().getColumn('due').getActualWidth()).toBe(110);
  }, 30_000);

  it('date filter: a plain date column writes its filter in signs under the header, and sends the very model it was given', async () => {
    const due = { filterType: 'date', type: 'greaterThan', dateFrom: '2026-12-31 00:00:00', dateTo: null };
    const search = { current: '' };
    const states: any[] = [];
    const grid = await mount({
      withDateColumn: true,
      initialFilterModel: { due },
      onSearchChange: (next) => { search.current = next; },
      onQueryStateChange: (state) => states.push(state),
    });
    const cell = floatingFilterCell('due');
    await waitFor(() => expect(cell.textContent).toBe('> 31 Dec 26'));
    expect(cell.querySelector('input')).toBeNull();

    // The view, the server and the address keep the model as it was written.
    expect(grid.api().getFilterModel()).toEqual({ due });
    expect(JSON.parse(String(lastRequestFilters()))).toEqual({ due });
    expect(states[states.length - 1].filterModel).toEqual({ due });
    const range = { filterType: 'date', type: 'inRange', dateFrom: '2026-01-01 00:00:00', dateTo: '2026-03-31 00:00:00' };
    await act(async () => { grid.api().setFilterModel({ due: range }); });
    await quiet();
    expect(cell.textContent).toBe('01/01/26\u00a0– 31/03/26');
    expect(JSON.parse(String(lastRequestFilters()))).toEqual({ due: range });
    expect(JSON.parse(new URLSearchParams(search.current).get('filters')!)).toEqual({ due: range });

    fireEvent.click(cell.querySelector('button[aria-label="filters.clearFilter"]')!);
    await waitFor(() => expect(lastRequestFilters()).toBeNull());
    expect(cell.textContent).toBe('');
  }, 30_000);

  it("date filter: the app's date field in place of the browser picker, and the server gets an ISO date", async () => {
    layoutPopups();
    const grid = await mount({ withDateColumn: true });
    act(() => { grid.api().showColumnFilter('due'); });
    await waitFor(() => expect(document.querySelector('.ag-popup input[inputmode="numeric"]')).not.toBeNull());
    expect(document.querySelector('.ag-root-wrapper input[type="date"], .ag-popup input[type="date"]')).toBeNull();
    const input = document.querySelector('.ag-popup input[inputmode="numeric"]') as HTMLInputElement;
    expect(input.placeholder).toBe('labels.datePlaceholder');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '15102026' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await quiet();
    expect(grid.api().getFilterModel().due).toMatchObject({ filterType: 'date', type: 'equals', dateFrom: '2026-10-15 00:00:00' });
    expect(JSON.parse(String(lastRequestFilters())).due).toMatchObject({ dateFrom: '2026-10-15 00:00:00' });
  }, 30_000);

  it('a column kept out of the chooser keeps its filter when a saved layout and a reset hide it', async () => {
    // A saved layout can show a column the chooser never lists; the reset sends it back to hidden.
    localStorage.setItem('grid-columns:test:u-1:things', JSON.stringify([{ colId: 'secret', hide: false }]));
    const grid = await mount({
      withSuppressedColumn: true,
      columnPreferencesKey: 'things',
      initialFilterModel: { secret: { filterType: 'text', type: 'contains', filter: 'abc' } },
    });
    await quiet();
    expect(grid.api().getColumn('secret').isVisible()).toBe(true);
    expect(grid.api().getFilterModel()).toHaveProperty('secret');

    fireEvent.click(screen.getByText('common:buttons.resetColumns'));
    await quiet();

    expect(grid.api().getColumn('secret').isVisible()).toBe(false);
    expect(grid.api().getFilterModel()).toHaveProperty('secret');
  }, 30_000);
});
