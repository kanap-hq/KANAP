import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../config/ThemeContext';
import { ANALYTICS_LINKED_FIELDS_KEY } from '../services/analytics';

const axesState = vi.hoisted(() => ({ list: [] as unknown[], ready: true, isError: false }));
const grid = vi.hoisted(() => ({ props: null as null | Record<string, any>, mounts: [] as Array<Record<string, any>> }));
const levels = vi.hoisted(() => ({ value: 'admin' as 'reader' | 'member' | 'admin' | null }));
const navigateMock = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts && 'name' in opts ? `${key}:${opts.name}` : key),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_resource: string, level: string) => {
      const rank: Record<string, number> = { reader: 1, member: 2, manager: 3, admin: 4 };
      return levels.value != null && rank[levels.value] >= rank[level];
    },
  }),
}));
vi.mock('../api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../hooks/useAnalyticsAxes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useAnalyticsAxes')>();
  return {
    ...actual,
    useAnalyticsAxes: () => actual.buildAnalyticsAxes(
      axesState.list as any,
      axesState.ready,
      axesState.isError,
    ),
  };
});
vi.mock('../components/ServerDataGrid', () => ({
  default: function GridMock(props: Record<string, any>) {
    grid.props = props;
    // The props of each mount, in order: a grid keeps the column order it opened with.
    const mounted = React.useRef(false);
    if (!mounted.current) {
      mounted.current = true;
      grid.mounts.push(props);
    }
    return <div data-testid="grid" />;
  },
}));

import api from '../api';
import AnalyticsCategoriesPage from './AnalyticsCategoriesPage';

const apiGet = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
/** The dimension's values, disabled ones included, as the Reorder count reads them. */
const valueCount = vi.hoisted(() => ({ total: 0 }));

const DEFAULT = { id: 'ax-default', code: 'cost_pool', name: 'Cost pool', description: null, sort_order: 0, status: 'enabled', disabled_at: null };
const NATURE = { id: 'ax-nature', code: 'nature', name: 'Nature', description: null, sort_order: 1, status: 'enabled', disabled_at: null };
const ORDER = { id: 'ax-order', code: 'order', name: 'Internal order', description: null, sort_order: 2, status: 'disabled', disabled_at: '2026-01-01T00:00:00.000Z' };

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

// The grid opens once the fields the dimension fills are known: they are known at once here, unless
// a test loads them (`loadLinkedFields`).
function renderPage(path = '/master-data/analytics', { loadLinkedFields = false } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (!loadLinkedFields) queryClient.setQueryData(ANALYTICS_LINKED_FIELDS_KEY, []);
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter initialEntries={[path]}>
          <AnalyticsCategoriesPage />
          <LocationProbe />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function chips(): HTMLElement[] {
  return within(screen.getByRole('group', { name: 'analytics.dimensionsLabel' }))
    .getAllByRole('button')
    .filter((el) => el.hasAttribute('aria-pressed'));
}

describe('AnalyticsCategoriesPage', () => {
  beforeEach(() => {
    axesState.list = [DEFAULT, NATURE, ORDER];
    axesState.ready = true;
    axesState.isError = false;
    levels.value = 'admin';
    grid.props = null;
    navigateMock.mockReset();
    valueCount.total = 0;
    apiGet.mockReset();
    apiGet.mockImplementation(async () => ({ data: { items: [], total: valueCount.total } }));
  });

  it('shows one chip per dimension in order, a disabled one marked', () => {
    renderPage();
    expect(chips().map((c) => c.textContent)).toEqual(['Cost pool', 'Nature', 'Internal orderanalytics.disabledMark']);
    // The accessible name separates the mark from the name.
    expect(screen.getByRole('button', { name: 'analytics.markedDimension:Internal order' })).toBe(chips()[2]);
    expect(screen.getByRole('button', { name: 'Nature' })).toBe(chips()[1]);
  });

  it('marks a dimension used for one type of line only, next to a disabled mark', () => {
    axesState.list = [DEFAULT, { ...NATURE, applies_to: 'capex' }, { ...ORDER, applies_to: 'opex' }];
    renderPage();
    expect(chips().map((c) => c.textContent)).toEqual([
      'Cost pool',
      'Naturemaster-data:shared.lineTypeUsage.capex',
      'Internal orderanalytics.disabledMark · master-data:shared.lineTypeUsage.opex',
    ]);
    expect(screen.getByRole('button', { name: 'analytics.markedDimension:Nature' })).toBe(chips()[1]);
  });

  it('disables New value on a disabled dimension, with the reason', () => {
    const first = renderPage('/master-data/analytics?axis=ax-order');
    expect(screen.getByRole('button', { name: 'analytics.newValue' })).toBeDisabled();
    expect(screen.getByLabelText('analytics.enableToAddValues')).toContainElement(screen.getByRole('button', { name: 'analytics.newValue' }));
    first.unmount();
    renderPage('/master-data/analytics?axis=ax-nature');
    expect(screen.getByRole('button', { name: 'analytics.newValue' })).toBeEnabled();
    expect(screen.queryByLabelText('analytics.enableToAddValues')).toBeNull();
  });

  it('offers a new value in the middle of an empty dimension, except on a disabled one or to a reader', () => {
    const emptyButton = () => {
      const view = render(<ThemeProvider theme={createAppTheme('light')}>{grid.props?.emptyState}</ThemeProvider>);
      const empty = view.getByTestId('analytics-values-empty');
      expect(empty).toHaveTextContent('analytics.empty');
      const button = empty.querySelector('button');
      view.unmount();
      return button?.textContent ?? null;
    };
    const first = renderPage('/master-data/analytics?axis=ax-nature');
    expect(emptyButton()).toBe('analytics.newValue');
    first.unmount();
    const second = renderPage('/master-data/analytics?axis=ax-order');
    expect(emptyButton()).toBeNull();
    second.unmount();
    levels.value = 'reader';
    renderPage('/master-data/analytics?axis=ax-nature');
    expect(emptyButton()).toBeNull();
  });

  it('lists the first enabled dimension values when the URL names none', () => {
    renderPage();
    expect(chips()[0]).toHaveAttribute('aria-pressed', 'true');
    expect(grid.props?.endpoint).toBe('/analytics-categories');
    expect(grid.props?.extraParams).toEqual({ axis_id: 'ax-default' });
    expect(grid.props?.columnPreferencesKey).toBe('analytics-values');
    expect(grid.props?.statusScopeConfig).toEqual({ defaultScope: 'enabled' });
    expect((grid.props?.columns as Array<{ field: string }>).map((c) => c.field)).toEqual(['sort_order', 'name', 'description', 'status', 'applies_to', 'updated_at']);
  });

  it('lists the values in the dimension\'s order by default, with a narrow sortable Order column', () => {
    renderPage();
    expect(grid.props?.defaultSort).toEqual({ field: 'sort_order', direction: 'ASC' });
    const column = (grid.props?.columns as Array<any>).find((col) => col.field === 'sort_order');
    expect(column.headerName).toBe('analytics.fields.order');
    expect(column.width).toBeLessThanOrEqual(100);
    expect(column.sortable).not.toBe(false);
    // The workspace opened from a row walks the list in the same order.
    const href = column.cellRenderer({ data: { id: 'v-1' } }).props.getHref({ id: 'v-1' });
    expect(new URLSearchParams(href.split('?')[1]).get('sort')).toBe('sort_order:ASC');
  });

  it('offers Reorder to members on the context line, once the dimension holds two values, and opens the dialog', async () => {
    valueCount.total = 1;
    const first = renderPage('/master-data/analytics?axis=ax-nature');
    const reorder = within(screen.getByTestId('analytics-context')).getByRole('button', { name: 'analytics.reorder.action' });
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/analytics-categories', {
      params: { axis_id: 'ax-nature', includeDisabled: '1', limit: 1 },
    }));
    expect(reorder).toBeDisabled();
    first.unmount();

    valueCount.total = 2;
    levels.value = 'member';
    renderPage('/master-data/analytics?axis=ax-nature');
    await waitFor(() => expect(screen.getByRole('button', { name: 'analytics.reorder.action' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'analytics.reorder.action' }));
    expect(await screen.findByText('analytics.reorder.title:Nature')).toBeInTheDocument();
  });

  it('hides Reorder from readers', () => {
    valueCount.total = 3;
    levels.value = 'reader';
    renderPage();
    expect(screen.queryByRole('button', { name: 'analytics.reorder.action' })).toBeNull();
    expect(apiGet).not.toHaveBeenCalledWith('/analytics-categories', expect.anything());
  });

  it('shows which lines may use each value, with a set filter on the three choices', () => {
    renderPage();
    const column = (grid.props?.columns as Array<any>).find((col) => col.field === 'applies_to');
    expect(column.headerName).toBe('shared.lineTypeUsage.label');
    expect(column.defaultHidden).toBeFalsy();
    // The blank value is the default: a value for OPEX and CAPEX lines.
    expect(column.filterParams).toEqual({
      values: [
        { value: null, label: 'master-data:shared.lineTypeUsage.both' },
        { value: 'opex', label: 'master-data:shared.lineTypeUsage.opex' },
        { value: 'capex', label: 'master-data:shared.lineTypeUsage.capex' },
      ],
      searchable: false,
    });
    expect([null, 'opex', 'capex'].map((value) => column.valueFormatter({ value }))).toEqual([
      'master-data:shared.lineTypeUsage.both',
      'master-data:shared.lineTypeUsage.opex',
      'master-data:shared.lineTypeUsage.capex',
    ]);
  });

  it('lists the dimension named by ?axis=, and writes the chosen chip into the URL', () => {
    renderPage('/master-data/analytics?axis=ax-nature&sort=name%3AASC');
    expect(grid.props?.extraParams).toEqual({ axis_id: 'ax-nature' });
    expect(chips()[1]).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chips()[2]);
    expect(screen.getByTestId('location').textContent).toContain('axis=ax-order');
    expect(screen.getByTestId('location').textContent).toContain('sort=name%3AASC');
    expect(grid.props?.extraParams).toEqual({ axis_id: 'ax-order' });
  });

  it('falls back to the default dimension for an unknown ?axis=', () => {
    renderPage('/master-data/analytics?axis=nope');
    expect(grid.props?.extraParams).toEqual({ axis_id: 'ax-default' });
  });

  // Changing the dimension opens the grid again: the one it held is already destroyed by then.
  it('leaves the selection of a grid the dimension change destroyed alone', () => {
    renderPage('/master-data/analytics?axis=ax-nature');
    const deselectAll = vi.fn();
    grid.props?.onGridApiReady({ isDestroyed: () => true, deselectAll });
    fireEvent.click(chips()[2]);
    expect(grid.props?.extraParams).toEqual({ axis_id: 'ax-order' });
    expect(deselectAll).not.toHaveBeenCalled();
  });

  it('clears the selection of a grid still there when the dimension changes', () => {
    renderPage('/master-data/analytics?axis=ax-nature');
    const deselectAll = vi.fn();
    grid.props?.onGridApiReady({ isDestroyed: () => false, deselectAll });
    fireEvent.click(chips()[2]);
    expect(deselectAll).toHaveBeenCalledTimes(1);
  });

  it('opens the selected dimension from its edit button, and a new value inside it', () => {
    renderPage('/master-data/analytics?axis=ax-nature');
    const edit = screen.getByRole('button', { name: 'analytics.editDimension:Nature' });
    // One Edit button on the right of the band acts on the selected dimension, outside the toggles.
    expect(edit).toHaveTextContent('common:buttons.edit');
    expect(chips()).not.toContain(edit);
    expect(screen.queryByRole('button', { name: /analytics\.(edit|open)Dimension:(Cost pool|Internal order)/ })).toBeNull();
    fireEvent.click(edit);
    expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics/dimensions/ax-nature/overview');
    fireEvent.click(screen.getByRole('button', { name: 'analytics.newValue' }));
    const target = navigateMock.mock.calls[1][0] as string;
    expect(target.startsWith('/master-data/analytics/new/overview?')).toBe(true);
    expect(new URLSearchParams(target.split('?')[1]).get('axis')).toBe('ax-nature');
    // The rows open the value with the same dimension in the list context.
    const href = (grid.props?.columns as Array<any>)[0].cellRenderer({ data: { id: 'v-1' } }).props.getHref({ id: 'v-1' });
    expect(href).toMatch(/^\/master-data\/analytics\/v-1\/overview\?/);
    expect(new URLSearchParams(href.split('?')[1]).get('axis')).toBe('ax-nature');
  });

  it('without any dimension, offers no new value: the empty state asks for a dimension first and offers one', () => {
    axesState.list = [];
    renderPage();
    expect(screen.queryByRole('button', { name: 'analytics.newValue' })).toBeNull();
    const view = render(<ThemeProvider theme={createAppTheme('light')}>{grid.props?.emptyState}</ThemeProvider>);
    const empty = view.getByTestId('analytics-values-empty');
    expect(empty).toHaveTextContent('analytics.noDimension');
    fireEvent.click(within(empty).getByRole('button', { name: 'analytics.newDimension' }));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics/dimensions/new/overview');
  });

  it('without a dimension in the URL, skips a disabled first dimension for the first enabled one', () => {
    axesState.list = [{ ...DEFAULT, status: 'disabled', disabled_at: '2026-01-01T00:00:00.000Z' }, NATURE];
    renderPage();
    expect(grid.props?.extraParams).toEqual({ axis_id: 'ax-nature' });
  });

  it('with one dimension, shows today\'s page plus its chip', () => {
    axesState.list = [DEFAULT];
    renderPage();
    expect(chips()).toHaveLength(1);
    expect(grid.props?.extraParams).toEqual({ axis_id: 'ax-default' });
  });

  it('offers New value and New dimension to members, CSV and delete to admins only', () => {
    levels.value = 'reader';
    const first = renderPage();
    expect(screen.queryByRole('button', { name: 'analytics.newValue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'analytics.newDimension' })).toBeNull();
    // Readers only open the dimension, and the button says so.
    expect(screen.getByRole('button', { name: 'analytics.openDimension:Cost pool' })).toHaveTextContent('common:buttons.open');
    expect(screen.queryByRole('button', { name: 'analytics.editDimension:Cost pool' })).toBeNull();
    first.unmount();

    levels.value = 'member';
    const second = renderPage();
    expect(screen.getByRole('button', { name: 'analytics.newValue' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'analytics.newDimension' })).toHaveTextContent('coa.chipBar.newChip');
    fireEvent.click(screen.getByRole('button', { name: 'analytics.newDimension' }));
    expect(navigateMock).toHaveBeenCalledWith('/master-data/analytics/dimensions/new/overview');
    expect(screen.queryByRole('button', { name: 'shared.labels.importCsv' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'common:export.button' })).toBeNull();
    expect(grid.props?.enableRowSelection).toBe(false);
    second.unmount();

    levels.value = 'admin';
    renderPage();
    // The actions on the values sit on the context line under the band, after the dimension's name.
    const context = screen.getByTestId('analytics-context');
    expect(context).toHaveTextContent('Cost pool');
    expect(within(context).getByRole('button', { name: 'analytics.newValue' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'shared.labels.importCsv' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common:export.button' })).toBeInTheDocument();
    expect(grid.props?.enableRowSelection).toBe(true);
  });

  it('asks "Delete anyway" and forces the bulk delete when a selected value is used by lines', async () => {
    const apiDelete = (api as unknown as { delete: ReturnType<typeof vi.fn> }).delete;
    apiDelete.mockReset();
    apiDelete.mockResolvedValue({ data: { deleted: ['v-used', 'v-free'], failed: [] } });
    renderPage('/master-data/analytics?axis=ax-nature');
    // The list rows carry their line counts.
    act(() => grid.props?.onSelectionChanged([
      { id: 'v-used', name: 'Licenses', opex_count: 2, capex_count: 1 },
      { id: 'v-free', name: 'Spare', opex_count: 0, capex_count: 0 },
    ]));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.deleteSelected (2)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('analytics.forceDelete.valuesUsed')).toBeInTheDocument();
    // The dialog names values, not items.
    expect(within(dialog).getByText('analytics.delete.title')).toBeInTheDocument();
    expect(within(dialog).getByText('analytics.delete.toDelete')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'analytics.forceDelete.confirmAnyway' }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/analytics-categories/bulk', { data: { ids: ['v-used', 'v-free'], force: true } }));
  });

  it('asks the server which values lines use before the confirmation, and forces on its answer', async () => {
    const apiDelete = (api as unknown as { delete: ReturnType<typeof vi.fn> }).delete;
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiDelete.mockReset();
    apiDelete.mockResolvedValue({ data: { deleted: ['v-free'], failed: [] } });
    // The row says unused (stale), the check says a line took it since.
    apiPost.mockResolvedValueOnce({ data: { refused: [], forced: [
      { id: 'v-free', name: 'Spare', code: 'ANALYTICS_VALUE_IN_USE', usages: [{ type: 'opex_lines', total: 1 }] },
    ] } });
    renderPage('/master-data/analytics?axis=ax-nature');
    act(() => grid.props?.onSelectionChanged([{ id: 'v-free', name: 'Spare', opex_count: 0, capex_count: 0 }]));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.deleteSelected (1)' }));
    const dialog = await screen.findByRole('dialog');
    expect(apiPost).toHaveBeenCalledWith('/analytics-categories/delete-check', { ids: ['v-free'] });
    expect(within(dialog).getByText('analytics.forceDelete.valuesUsed')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'analytics.forceDelete.confirmAnyway' }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/analytics-categories/bulk', { data: { ids: ['v-free'], force: true } }));
  });

  it('keeps the plain bulk delete when no selected value is used', async () => {
    const apiDelete = (api as unknown as { delete: ReturnType<typeof vi.fn> }).delete;
    apiDelete.mockReset();
    apiDelete.mockResolvedValue({ data: { deleted: ['v-free'], failed: [] } });
    renderPage('/master-data/analytics?axis=ax-nature');
    act(() => grid.props?.onSelectionChanged([{ id: 'v-free', name: 'Spare', opex_count: 0, capex_count: 0 }]));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.deleteSelected (1)' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('analytics.forceDelete.valuesUsed')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.delete' }));
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/analytics-categories/bulk', { data: { ids: ['v-free'] } }));
  });

  it('waits for the dimensions before listing, and says when they failed to load', () => {
    axesState.ready = false;
    const first = renderPage();
    expect(screen.queryByTestId('grid')).toBeNull();
    first.unmount();
    axesState.ready = true;
    axesState.isError = true;
    axesState.list = [];
    renderPage();
    expect(screen.queryByTestId('grid')).toBeNull();
    expect(screen.getByText('analytics.messages.dimensionsLoadFailed')).toBeInTheDocument();
  });

  it('refuses users without access', () => {
    levels.value = null;
    renderPage();
    expect(screen.queryByTestId('grid')).toBeNull();
  });
});

describe('AnalyticsCategoriesPage linked value columns', () => {
  const FIELDS = [
    { id: 'lf-rb', axis_id: 'ax-nature', axis_name: 'Nature', field: 'run_build', target_axis_id: null, target_axis_name: null, linked_value_count: 1 },
    { id: 'lf-o', axis_id: 'ax-nature', axis_name: 'Nature', field: 'dimension', target_axis_id: 'ax-order', target_axis_name: 'Internal order', linked_value_count: 1 },
    { id: 'lf-d', axis_id: 'ax-default', axis_name: 'Cost pool', field: 'dimension', target_axis_id: 'ax-activity', target_axis_name: 'Activity', linked_value_count: 0 },
  ];
  const ROW = {
    id: 'v-1',
    name: 'Licenses',
    linked_values: [
      { field_id: 'lf-rb', field: 'run_build', target_axis_id: null, target_axis_name: null, run_build: 'build', target_category_id: null, target_category_name: null },
      { field_id: 'lf-o', field: 'dimension', target_axis_id: 'ax-order', target_axis_name: 'Internal order', run_build: null, target_category_id: null, target_category_name: null },
    ],
  };
  const fields = () => (grid.props?.columns ?? []).map((column: any) => column.field ?? column.colId);

  beforeEach(() => {
    axesState.list = [DEFAULT, NATURE, ORDER];
    levels.value = 'admin';
    grid.props = null;
    grid.mounts = [];
    apiGet.mockReset();
    apiGet.mockImplementation(async (url: string) => (url === '/analytics-axes/linked-fields'
      ? { data: { items: FIELDS } }
      : { data: { items: [], total: 0 } }));
  });

  it('adds one column per field the dimension fills, after the description, showing each linked value by name', async () => {
    renderPage('/master-data/analytics?axis=ax-nature', { loadLinkedFields: true });
    await waitFor(() => expect(fields()).toEqual(['sort_order', 'name', 'description', 'linked_lf-rb', 'linked_lf-o', 'status', 'applies_to', 'updated_at']));
    // The grid opens with them: it never receives them after its first columns.
    expect(grid.mounts.map((props) => props.columns.length)).toEqual([8]);
    const [runBuild, order] = grid.props!.columns.slice(3, 5);
    expect(runBuild.headerName).toBe('ops:opex.fields.runBuild');
    expect(order.headerName).toBe('Internal order');
    expect([runBuild.sortable, runBuild.filter, order.sortable, order.filter]).toEqual([false, false, false, false]);
    expect(runBuild.valueGetter({ data: ROW })).toBe('ops:opex.runBuild.build');
    expect(order.valueGetter({ data: { ...ROW, linked_values: [{ ...ROW.linked_values[1], target_category_id: 'v-9', target_category_name: 'Build' }] } })).toBe('Build');
    // No linked value: the grey dash of empty cells.
    const empty = order.valueGetter({ data: ROW });
    expect(empty).toBe('');
    render(<MemoryRouter>{order.cellRenderer({ value: empty, data: ROW, colDef: order })}</MemoryRouter>);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('adds no column for a dimension that fills no field', async () => {
    axesState.list = [DEFAULT, NATURE, { ...ORDER, status: 'enabled', disabled_at: null }];
    renderPage('/master-data/analytics?axis=ax-order', { loadLinkedFields: true });
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/analytics-axes/linked-fields'));
    await waitFor(() => expect(grid.props).not.toBeNull());
    expect(fields()).toEqual(['sort_order', 'name', 'description', 'status', 'applies_to', 'updated_at']);
  });
});
