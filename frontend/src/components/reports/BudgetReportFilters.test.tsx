import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import type { CostCenterNode } from '../../services/costCenters';
import type { AnalyticsAxis } from '../../services/analytics';

vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => false }) }));
// The tree as each reader asks for it: a disabled read gets nothing (a tree never loaded) and every
// read's `enabled` is recorded; the count is the number of nodes.
const treeState = vi.hoisted(() => ({ nodes: [] as unknown[], ready: true, isError: false, requested: [] as boolean[], countRequested: [] as boolean[] }));
vi.mock('../../hooks/useCostCenterTree', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useCostCenterTree')>();
  return {
    ...actual,
    useCostCenterTree: (options?: { enabled?: boolean }) => {
      const enabled = options?.enabled ?? true;
      treeState.requested.push(enabled);
      if (!enabled) return actual.buildCostCenterTree([], false);
      return {
        ...actual.buildCostCenterTree(treeState.nodes as CostCenterNode[], treeState.ready),
        isError: treeState.isError,
      };
    },
    useCostCenterCount: (options?: { enabled?: boolean }) => {
      treeState.countRequested.push(options?.enabled ?? true);
      return options?.enabled === false
        ? { count: null, isError: false }
        : { count: treeState.isError ? null : treeState.nodes.length, isError: treeState.isError };
    },
  };
});

const axesState = vi.hoisted(() => ({ list: [] as unknown[], ready: true, isError: false }));
vi.mock('../../hooks/useAnalyticsAxes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useAnalyticsAxes')>();
  const { useMemo } = await import('react');
  const t = ((key: string) => (key === 'master-data:analytics.analyticsCategoryFallback' ? 'Analytics dimension' : key)) as unknown as TFunction;
  return {
    ...actual,
    useAnalyticsAxes: (options?: { scope?: 'opex' | 'capex' | null }) => {
      const { list, ready, isError } = axesState;
      const scope = options?.scope ?? null;
      return useMemo(() => actual.buildAnalyticsAxes(list as AnalyticsAxis[], t, ready, isError, undefined, scope), [list, ready, isError, scope]);
    },
  };
});

import api from '../../api';
import { BudgetReportFilters, parseAnalyticsParam, useBudgetReportFilters } from './BudgetReportFilters';
import { buildCostCenterTree } from '../../hooks/useCostCenterTree';
import { reportFilterModels, type ColumnFilters, type ReportFilterPicks } from '../../pages/reports/reportAggregates';
import { fakeAggregate } from '../../test/fakeBudgetAggregate';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;

function node(id: string, patch: Partial<CostCenterNode>): CostCenterNode {
  return {
    id,
    code: id.toUpperCase(),
    name: `Node ${id}`,
    kind: 'cost_center',
    parent_id: null,
    company_id: 'co-1',
    company_name: 'Company',
    owner_user_id: null,
    owner_name: null,
    status: 'enabled',
    disabled_at: null,
    sort_order: 0,
    depth: 0,
    path: `Node ${id}`,
    path_ids: [id],
    ...patch,
  };
}

// grp › (cc1, cc2 disabled, sub › cc3); out stands alone.
const NODES: CostCenterNode[] = [
  node('grp', { kind: 'group', company_id: null, name: 'IT department' }),
  node('cc1', { parent_id: 'grp', depth: 1, path_ids: ['grp', 'cc1'] }),
  node('cc2', { parent_id: 'grp', depth: 1, path_ids: ['grp', 'cc2'], status: 'disabled' }),
  node('sub', { kind: 'group', company_id: null, parent_id: 'grp', depth: 1, path_ids: ['grp', 'sub'] }),
  node('cc3', { parent_id: 'sub', depth: 2, path_ids: ['grp', 'sub', 'cc3'] }),
  node('out', {}),
];

function axis(id: string, patch: Partial<AnalyticsAxis>): AnalyticsAxis {
  return { id, code: id, name: null, description: null, sort_order: 0, is_default: false, applies_to: null, required: false, status: 'enabled', disabled_at: null, ...patch };
}

// The default dimension has no name of its own; Activity is enabled but no line holds a value on it.
const AXES: AnalyticsAxis[] = [
  axis('ax-nat', { name: 'Nature', sort_order: 1 }),
  axis('ax-def', { is_default: true, sort_order: 0 }),
  axis('ax-off', { name: 'Old split', sort_order: 2, status: 'disabled', disabled_at: '2020-01-01T00:00:00.000Z' }),
  axis('ax-idle', { name: 'Activity', sort_order: 3 }),
];

type Row = { id: string; cost_center_id?: string | null; run_build?: string | null; analytics_value_ids?: Record<string, string> } & Record<string, unknown>;

/** A line's values as the summary sends them: ids by dimension, and each value's name under its field. */
function values(pairs: Record<string, [string, string]>) {
  const out: Record<string, unknown> = { analytics_value_ids: {} };
  for (const [axisId, [id, name]] of Object.entries(pairs)) {
    (out.analytics_value_ids as Record<string, string>)[axisId] = id;
    out[`analytics_${axisId}`] = name;
  }
  return out;
}

const ROWS: Row[] = [
  { id: 'a', cost_center_id: 'cc1', run_build: 'run', ...values({ 'ax-def': ['v-lic', 'Licences'], 'ax-nat': ['n-hw', 'Hardware'], 'ax-off': ['o-1', 'Old'] }) },
  { id: 'b', cost_center_id: 'cc2', run_build: 'build', ...values({ 'ax-def': ['v-lic', 'Licences'] }) },
  { id: 'c', cost_center_id: 'cc3', run_build: null, ...values({ 'ax-def': ['v-srv', 'Services'], 'ax-nat': ['n-sw', 'Software'] }) },
  { id: 'd', cost_center_id: 'out', run_build: 'run', analytics_value_ids: {} },
  { id: 'e', cost_center_id: null, run_build: 'build', ...values({ 'ax-nat': ['n-hw', 'Hardware'] }) },
  { id: 'f' },
];

const ids = (rows: Row[] | undefined) => (rows ?? []).map((row) => row.id);

/** The lines the server keeps under column filters (the stand-in of the aggregate). */
const kept = (rows: Row[], filters: ColumnFilters | null) => (filters == null
  ? []
  : fakeAggregate(rows, { query: { filters }, spec: { groupBy: ['id'], measures: [], order: [{ by: 'key', index: 0, dir: 'ASC' }] } }).groups.map((group) => group.keys[0] as string));
const keptBy = (rows: Row[], picks: Partial<ReportFilterPicks>) => kept(rows, reportFilterModels({ costCenterIds: null, runBuild: [], analytics: [], ...picks }));
/** The lines the bar's picks keep, in id order. */
const sorted = (list: string[]) => [...list].sort();

describe('reportFilterModels', () => {
  const tree = buildCostCenterTree(NODES);
  const under = (id: string) => Array.from(tree.descendantIds(id));

  it('keeps the lines of a group and of every node below it, disabled ones included', async () => {
    expect(keptBy(ROWS, { costCenterIds: under('grp') })).toEqual(['a', 'b', 'c']);
    expect(keptBy(ROWS, { costCenterIds: under('sub') })).toEqual(['c']);
    expect(keptBy(ROWS, { costCenterIds: under('cc2') })).toEqual(['b']);
    expect(reportFilterModels({ costCenterIds: under('sub'), runBuild: [], analytics: [] })).toEqual({
      cost_center_id: { filterType: 'set', values: ['sub', 'cc3'] },
    });
  });

  it('reads run, build and not set, alone, together or with a node', async () => {
    expect(keptBy(ROWS, { runBuild: ['run'] })).toEqual(['a', 'd']);
    expect(keptBy(ROWS, { runBuild: ['build'] })).toEqual(['b', 'e']);
    expect(keptBy(ROWS, { runBuild: ['none'] })).toEqual(['c', 'f']);
    expect(keptBy(ROWS, { runBuild: ['run', 'none'] })).toEqual(['a', 'c', 'd', 'f']);
    expect(keptBy(ROWS, { costCenterIds: under('grp'), runBuild: ['none'] })).toEqual(['c']);
    expect(reportFilterModels({ costCenterIds: null, runBuild: ['none'], analytics: [] })).toEqual({ run_build: { filterType: 'set', values: [null] } });
    expect(reportFilterModels({ costCenterIds: null, runBuild: ['build', 'none'], analytics: [] })).toEqual({ run_build: { filterType: 'set', values: ['build', null] } });
  });

  it('filters nothing when nothing is picked', async () => {
    expect(reportFilterModels({ costCenterIds: null, runBuild: [], analytics: [] })).toEqual({});
    expect(reportFilterModels({ costCenterIds: null, runBuild: [], analytics: [['ax-nat', []]] })).toEqual({});
    expect(keptBy(ROWS, {})).toEqual(ids(ROWS));
  });

  it('keeps the lines holding a picked value, or no value, on each picked dimension', async () => {
    expect(keptBy(ROWS, { analytics: [['ax-nat', ['n-hw']]] })).toEqual(['a', 'e']);
    expect(keptBy(ROWS, { analytics: [['ax-nat', ['none']]] })).toEqual(['b', 'd', 'f']);
    expect(keptBy(ROWS, { analytics: [['ax-nat', ['n-sw', 'none']]] })).toEqual(['b', 'c', 'd', 'f']);
    expect(keptBy(ROWS, { analytics: [['ax-def', ['v-lic']], ['ax-nat', ['none']]] })).toEqual(['b']);
    expect(keptBy(ROWS, { analytics: [['ax-def', ['v-lic', 'v-srv']], ['ax-nat', ['n-sw']]] })).toEqual(['c']);
    expect(keptBy(ROWS, { runBuild: ['run'], analytics: [['ax-def', ['v-lic']]] })).toEqual(['a']);
    expect(reportFilterModels({ costCenterIds: null, runBuild: [], analytics: [['ax-nat', ['none']], ['ax-def', ['v-lic', 'v-srv']]] })).toEqual({
      'analytics_id_ax-nat': { filterType: 'set', values: [null] },
      'analytics_id_ax-def': { filterType: 'set', values: ['v-lic', 'v-srv'] },
    });
  });
});

describe('parseAnalyticsParam', () => {
  it('reads dimension and value pairs by dimension, skips malformed ones and keeps a repeated pair once', async () => {
    expect(Array.from(parseAnalyticsParam('a:v1,b:none,:x,c:,d,a:v2,a:v1'))).toEqual([['a', ['v1', 'v2']], ['b', ['none']]]);
    expect(parseAnalyticsParam(null).size).toBe(0);
  });
});

const seen = vi.hoisted(() => ({ search: '', kept: [] as string[], navigation: '' }));
/** The report's line type. */
const report = vi.hoisted(() => ({ scope: 'opex' as 'opex' | 'capex' | 'all' }));

/** The lines the server holds: the bar's options come from them, and the picks keep some of them. */
const server = vi.hoisted(() => ({ rows: [] as unknown[] }));

function Harness({ rows }: { rows: Row[] }) {
  const filters = useBudgetReportFilters({ scope: report.scope });
  const location = useLocation();
  seen.search = location.search;
  seen.navigation = useNavigationType();
  seen.kept = sorted(kept(rows, filters.queryFilters));
  return (
    <div data-testid="bar">
      <BudgetReportFilters filters={filters} />
    </div>
  );
}

/** Renders the bar and waits for its options (the server's aggregates). */
async function renderBar(path: string, rows: Row[] = ROWS) {
  server.rows = rows;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter initialEntries={[path]}>
          <Harness rows={rows} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return view;
}

const costCenterInput = () => within(screen.getByTestId('bar')).queryByRole('combobox', { name: 'Cost center' });
/** Closes the open list (Escape in its search field). */
const closeList = () => fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
const optionNames = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
const costCenterParam = () => new URLSearchParams(seen.search).get('costCenter');
const runBuildSelect = () => screen.queryByRole('combobox', { name: 'Run or build' });
const DIMENSION_NAMES = /^(Analytics dimension|Nature|Old split|Activity)$/;
const dimensionSelects = () => screen.queryAllByRole('combobox', { name: DIMENSION_NAMES }).map((el) => el.getAttribute('aria-label'));
const dimensionSelect = (name: string) => screen.getByRole('combobox', { name });
const analyticsParam = () => new URLSearchParams(seen.search).get('analytics');

beforeEach(() => {
  treeState.nodes = NODES;
  treeState.ready = true;
  treeState.isError = false;
  treeState.requested = [];
  treeState.countRequested = [];
  axesState.list = AXES;
  axesState.ready = true;
  axesState.isError = false;
  report.scope = 'opex';
  get.mockReset();
  post.mockReset();
  post.mockImplementation(async (_url: string, body: any) => ({ data: fakeAggregate(server.rows as Row[], body) }));
  seen.search = '';
  seen.kept = [];
  seen.navigation = '';
});

describe('BudgetReportFilters', () => {
  it('renders nothing when the tenant has no node and no line says run or build', async () => {
    treeState.nodes = [];
    await renderBar('/report', [{ id: 'x', cost_center_id: null, run_build: null }]);
    expect(screen.getByTestId('bar')).toBeEmptyDOMElement();
    expect(seen.kept).toEqual(['x']);
  });

  it('shows the run or build picker without nodes when a line has a value, or when the address asks', async () => {
    treeState.nodes = [];
    const view = await renderBar('/report', [{ id: 'x', run_build: 'build' }]);
    expect(runBuildSelect()).toBeInTheDocument();
    expect(costCenterInput()).toBeNull();
    view.unmount();

    await renderBar('/report?runBuild=none', [{ id: 'x', run_build: null }]);
    expect(runBuildSelect()?.textContent).toBe('Not set');
  });

  it('shows the node picker, and not the run or build one, when no line has a value', async () => {
    await renderBar('/report', [{ id: 'x', cost_center_id: 'cc1', run_build: null }]);
    expect(costCenterInput()).toBeInTheDocument();
    expect(runBuildSelect()).toBeNull();
  });

  it('shows the node picker from the count, and asks for the tree only for an address naming a node', async () => {
    const view = await renderBar('/report');
    expect(costCenterInput()).toBeInTheDocument();
    expect(treeState.requested.length).toBeGreaterThan(0);
    expect(treeState.requested.every((enabled) => !enabled)).toBe(true);
    expect(treeState.countRequested).toContain(true);
    view.unmount();

    treeState.requested = [];
    treeState.countRequested = [];
    await renderBar('/report?costCenter=grp');
    expect(treeState.requested).toContain(true);
    // The tree says whether the tenant has a node: no count then.
    expect(treeState.countRequested.every((enabled) => !enabled)).toBe(true);
    expect(costCenterInput()).toBeInTheDocument();
  });

  it('reads a group from the address and keeps the lines below it', async () => {
    await renderBar('/report?costCenter=grp');
    expect(costCenterInput()?.textContent).toBe('GRP · IT department');
    expect(seen.kept).toEqual(['a', 'b', 'c']);
  });

  it('reads several nodes from the address and keeps the lines below any of them', async () => {
    await renderBar('/report?costCenter=sub,out');
    expect(costCenterInput()?.textContent).toBe('SUB · Node sub, OUT · Node out');
    expect(seen.kept).toEqual(['c', 'd']);
  });

  it('shows a ticked group with every node below it ticked and inactive', async () => {
    await renderBar('/report?costCenter=sub');
    fireEvent.mouseDown(costCenterInput() as HTMLElement);
    const row = (id: string) => screen.getByTestId(`cost-center-option-${id}`).closest('li') as HTMLElement;
    expect(row('sub')).toHaveAttribute('aria-selected', 'true');
    expect(row('sub')).not.toHaveAttribute('aria-disabled', 'true');
    expect(row('cc3')).toHaveAttribute('aria-selected', 'true');
    expect(row('cc3')).toHaveAttribute('aria-disabled', 'true');
    expect(row('cc1')).toHaveAttribute('aria-selected', 'false');
    // Ticking the group above drops the node below it from the address.
    fireEvent.click(screen.getByTestId('cost-center-option-grp'));
    expect(costCenterParam()).toBe('grp');
    expect(seen.kept).toEqual(['a', 'b', 'c']);
  });

  it('shows no line until the tree is loaded', async () => {
    treeState.ready = false;
    await renderBar('/report?costCenter=grp');
    expect(seen.kept).toEqual([]);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows no line and says why for a node the tree does not hold, and clears it', async () => {
    await renderBar('/report?costCenter=sub,gone&scope=capex');
    expect(costCenterInput()?.textContent).toBe('SUB · Node sub, Value no longer available');
    expect(seen.kept).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain('This cost center no longer exists or could not be loaded.');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Clear filter' })); });
    expect(new URLSearchParams(seen.search).has('costCenter')).toBe(false);
    expect(new URLSearchParams(seen.search).get('scope')).toBe('capex');
    expect(seen.navigation).toBe('REPLACE');
    expect(seen.kept).toEqual(ids(ROWS));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('unticks a node the tree does not hold in the field and keeps the others', async () => {
    await renderBar('/report?costCenter=sub,gone');
    fireEvent.mouseDown(costCenterInput() as HTMLElement);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Value no longer available' }));
    expect(costCenterParam()).toBe('sub');
    expect(seen.kept).toEqual(['c']);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows no line and says why when the tree failed to load, even with nothing else to show', async () => {
    treeState.nodes = [];
    treeState.isError = true;
    await renderBar('/report?costCenter=grp', [{ id: 'x', cost_center_id: 'cc1', run_build: null }]);
    expect(seen.kept).toEqual([]);
    expect(costCenterInput()).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('This cost center no longer exists or could not be loaded.');
  });

  it('does not filter or complain about a failed tree when the address names no node', async () => {
    treeState.nodes = [];
    treeState.isError = true;
    await renderBar('/report', [{ id: 'x', cost_center_id: 'cc1', run_build: null }]);
    expect(seen.kept).toEqual(['x']);
    expect(screen.getByTestId('bar')).toBeEmptyDOMElement();
  });

  it('writes both picks to the address and clears them', async () => {
    await renderBar('/report?scope=capex');

    fireEvent.mouseDown(costCenterInput() as HTMLElement);
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'cc3' } });
    // A group is a pick in a report; the search keeps its ancestors so the list still reads as a tree.
    const rows = within(screen.getByRole('listbox')).getAllByRole('option');
    // Each row: its code and name, indented by depth, its path as a hint below the top level.
    expect(rows.map((row) => row.querySelector('[data-testid^="cost-center-option-"]')?.textContent)).toEqual(['GRP · IT department', 'SUB · Node sub', 'CC3 · Node cc3']);
    expect(rows.map((row) => row.querySelector('span[hidden]')?.textContent ?? null)).toEqual([null, 'Node sub', 'Node cc3']);
    fireEvent.click(await screen.findByTestId('cost-center-option-sub'));
    expect(costCenterParam()).toBe('sub');
    // Filter changes replace the entry: Back leaves the report instead of stepping through picks.
    expect(seen.navigation).toBe('REPLACE');
    expect(new URLSearchParams(seen.search).get('scope')).toBe('capex');
    expect(seen.kept).toEqual(['c']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('cost-center-option-out'));
    expect(costCenterParam()).toBe('sub,out');
    expect(seen.kept).toEqual(['c', 'd']);
    closeList();
    expect(costCenterInput()?.textContent).toBe('SUB · Node sub, OUT · Node out');

    fireEvent.mouseDown(runBuildSelect() as HTMLElement);
    expect(optionNames()).toEqual(['All', 'Run', 'Build', 'Not set']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Not set' }));
    expect(new URLSearchParams(seen.search).get('runBuild')).toBe('none');
    expect(seen.navigation).toBe('REPLACE');
    expect(seen.kept).toEqual(['c']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Run' }));
    expect(new URLSearchParams(seen.search).get('runBuild')).toBe('none,run');
    expect(seen.kept).toEqual(['c', 'd']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'All' }));
    expect(new URLSearchParams(seen.search).has('runBuild')).toBe(false);
    closeList();
    expect(runBuildSelect()?.textContent).toBe('All');

    fireEvent.mouseDown(costCenterInput() as HTMLElement);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'All cost centers' }));
    expect(new URLSearchParams(seen.search).has('costCenter')).toBe(false);
    expect(seen.kept).toEqual(ids(ROWS));
  });

  it('reads every kind of spend ticked as all of them, and an address of one value as before', async () => {
    const view = await renderBar('/report?runBuild=run,build,none');
    expect(runBuildSelect()?.textContent).toBe('All');
    expect(seen.kept).toEqual(ids(ROWS));
    view.unmount();

    await renderBar('/report?runBuild=build');
    expect(runBuildSelect()?.textContent).toBe('Build');
    expect(seen.kept).toEqual(['b', 'e']);
  });

  it('lists a disabled node and lets a report pick it', async () => {
    await renderBar('/report');
    fireEvent.mouseDown(costCenterInput() as HTMLElement);
    const option = await screen.findByTestId('cost-center-option-cc2');
    expect(option.closest('li')).not.toHaveAttribute('aria-disabled', 'true');
    expect(option.closest('li')).toHaveTextContent('Disabled');
    fireEvent.click(option);
    expect(new URLSearchParams(seen.search).get('costCenter')).toBe('cc2');
    expect(seen.kept).toEqual(['b']);
  });
});

describe('BudgetReportFilters options that failed to load', () => {
  it('says so with a retry instead of hiding the selects, and shows them once read', async () => {
    treeState.nodes = [];
    let fail = true;
    post.mockImplementation(async (_url: string, body: any) => {
      if (fail) throw Object.assign(new Error('Server busy'), { response: { status: 503 } });
      return { data: fakeAggregate(server.rows as Row[], body) };
    });
    await renderBar('/report');
    expect(screen.getByRole('status').textContent).toContain('Failed to load data');
    expect(runBuildSelect()).toBeNull();

    fail = false;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.queryByRole('status')).toBeNull();
    expect(runBuildSelect()).toBeInTheDocument();
    expect(dimensionSelects()).toEqual(['Analytics dimension', 'Nature']);
  });
});

describe('BudgetReportFilters dimensions', () => {
  it('shows one select per enabled dimension a line holds a value on, in dimension order, named after it', async () => {
    await renderBar('/report');
    // The default dimension has no name: it reads as the translated default label. Old split is
    // disabled, and no line holds an Activity value.
    expect(dimensionSelects()).toEqual(['Analytics dimension', 'Nature']);
    expect(dimensionSelect('Nature').textContent).toBe('All');
  });

  it('offers the values the lines hold, by name, then no value', async () => {
    await renderBar('/report', ROWS.filter((row) => row.id !== 'e'));
    fireEvent.mouseDown(dimensionSelect('Nature'));
    expect(optionNames()).toEqual(['All', 'Hardware', 'Software', 'No value']);
  });

  it('offers the values in the dimension order, a value the order does not list last', async () => {
    // Nature's order lists Software first; Hardware is not in it (a value the list could not return).
    get.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url !== '/analytics-categories') return { data: {} };
      const items = config?.params?.axis_id === 'ax-nat' ? [{ id: 'n-sw', name: 'Software' }] : [];
      return { data: { items, total: items.length } };
    });
    await renderBar('/report', ROWS.filter((row) => row.id !== 'e'));
    expect(get).toHaveBeenCalledWith('/analytics-categories', expect.objectContaining({
      params: expect.objectContaining({ axis_id: 'ax-nat', sort: 'sort_order:ASC', includeDisabled: '1' }),
    }));
    fireEvent.mouseDown(dimensionSelect('Nature'));
    expect(optionNames()).toEqual(['All', 'Software', 'Hardware', 'No value']);
  });

  it('shows a dimension the address names although no line holds a value on it', async () => {
    await renderBar('/report?analytics=ax-idle:none');
    expect(dimensionSelects()).toEqual(['Analytics dimension', 'Nature', 'Activity']);
    expect(dimensionSelect('Activity').textContent).toBe('No value');
    expect(seen.kept).toEqual(ids(ROWS));
  });

  it('writes each pick to the address, replacing the entry, and clears them', async () => {
    await renderBar('/report?scope=capex');
    const tick = (name: string) => fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name }));

    fireEvent.mouseDown(dimensionSelect('Nature'));
    tick('Hardware');
    expect(analyticsParam()).toBe('ax-nat:n-hw');
    expect(seen.navigation).toBe('REPLACE');
    expect(new URLSearchParams(seen.search).get('scope')).toBe('capex');
    expect(seen.kept).toEqual(['a', 'e']);
    closeList();

    fireEvent.mouseDown(dimensionSelect('Analytics dimension'));
    tick('Licences');
    expect(analyticsParam()).toBe('ax-nat:n-hw,ax-def:v-lic');
    expect(seen.kept).toEqual(['a']);
    closeList();

    // Two values of a dimension: the pair repeats it, and the lines hold either.
    fireEvent.mouseDown(dimensionSelect('Nature'));
    tick('No value');
    expect(analyticsParam()).toBe('ax-nat:n-hw,ax-nat:none,ax-def:v-lic');
    expect(seen.kept).toEqual(['a', 'b']);
    tick('Hardware');
    expect(analyticsParam()).toBe('ax-nat:none,ax-def:v-lic');
    expect(seen.kept).toEqual(['b']);
    tick('All');
    expect(analyticsParam()).toBe('ax-def:v-lic');
    expect(seen.kept).toEqual(['a', 'b']);
    closeList();
    expect(dimensionSelect('Nature').textContent).toBe('All');

    fireEvent.mouseDown(dimensionSelect('Analytics dimension'));
    tick('All');
    expect(new URLSearchParams(seen.search).has('analytics')).toBe(false);
    expect(seen.navigation).toBe('REPLACE');
    expect(seen.kept).toEqual(ids(ROWS));
  });

  it('reads two values of a dimension from the address and shows them', async () => {
    await renderBar('/report?analytics=ax-nat:n-sw,ax-nat:n-hw');
    expect(dimensionSelect('Nature').textContent).toBe('Software, Hardware');
    expect(seen.kept).toEqual(['a', 'c', 'e']);
  });

  it('reads the picks from the address and ignores a pair naming an unknown or disabled dimension', async () => {
    // No line holds x1 on Old split: applied, the pair would keep nothing.
    await renderBar('/report?analytics=ax-off:x1,gone:v-1,ax-nat:none');
    expect(seen.kept).toEqual(['b', 'd', 'f']);
    expect(dimensionSelects()).toEqual(['Analytics dimension', 'Nature']);
    expect(dimensionSelect('Nature').textContent).toBe('No value');
  });

  it('follows the report type: a dimension for the other type has no select and its pair is ignored', async () => {
    axesState.list = [...AXES, axis('ax-cap', { name: 'Investment', sort_order: 4, applies_to: 'capex' })];
    const rows: Row[] = ROWS.map((row) => (row.id === 'a'
      ? { ...row, analytics_value_ids: { ...row.analytics_value_ids, 'ax-cap': 'i-new' }, 'analytics_ax-cap': 'New' }
      : row));
    const capexSelect = () => screen.queryByRole('combobox', { name: 'Investment' });
    const view = await renderBar('/report?analytics=ax-cap:i-new', rows);
    // OPEX report: no select, and the pair keeps every line.
    expect(capexSelect()).toBeNull();
    expect(seen.kept).toEqual(ids(rows));
    view.unmount();

    report.scope = 'capex';
    await renderBar('/report?analytics=ax-cap:i-new', rows);
    expect(capexSelect()).not.toBeNull();
    expect(seen.kept).toEqual(['a']);
  });

  it('shows no line until the dimensions are loaded when the address names one', async () => {
    axesState.ready = false;
    axesState.list = [];
    const view = await renderBar('/report?analytics=ax-nat:n-hw');
    expect(seen.kept).toEqual([]);
    expect(dimensionSelects()).toEqual([]);
    view.unmount();

    await renderBar('/report');
    expect(seen.kept).toEqual(ids(ROWS));
  });

  it('shows no line and says why when the dimensions failed to load, and clears the picks', async () => {
    axesState.list = [];
    axesState.isError = true;
    await renderBar('/report?analytics=ax-nat:n-hw,ax-def:none&scope=capex');
    expect(seen.kept).toEqual([]);
    expect(dimensionSelects()).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain('The analytics filter could not be applied. Clear it or try again.');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Clear filter' })); });
    expect(new URLSearchParams(seen.search).has('analytics')).toBe(false);
    expect(new URLSearchParams(seen.search).get('scope')).toBe('capex');
    expect(seen.navigation).toBe('REPLACE');
    expect(seen.kept).toEqual(ids(ROWS));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says why even with nothing else to show, and stays quiet when the address names no value', async () => {
    treeState.nodes = [];
    axesState.list = [];
    axesState.isError = true;
    const plain = [{ id: 'x', cost_center_id: null, run_build: null }];
    const view = await renderBar('/report?analytics=ax-nat:n-hw', plain);
    expect(seen.kept).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain('The analytics filter could not be applied.');
    view.unmount();

    await renderBar('/report', plain);
    expect(seen.kept).toEqual(['x']);
    expect(screen.getByTestId('bar')).toBeEmptyDOMElement();
  });

  it('names a picked value that no line holds from the value itself', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/analytics-categories/n-gone') return { data: { id: 'n-gone', axis_id: 'ax-nat', name: 'Travel' } };
      if (url === '/analytics-categories/n-deleted') throw Object.assign(new Error('Not found'), { response: { status: 404 } });
      return { data: {} };
    });
    await renderBar('/report?analytics=ax-nat:n-hw,ax-nat:n-gone,ax-nat:n-deleted');
    expect(seen.kept).toEqual(['a', 'e']);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(dimensionSelect('Nature').textContent).toBe('Hardware, Travel, Value no longer available');
    expect(get).toHaveBeenCalledWith('/analytics-categories/n-gone');
  });
});

describe('BudgetReportFilters items with FTE', () => {
  const Y = new Date().getFullYear();
  const fteSelect = () => screen.queryByRole('combobox', { name: 'Lines' });
  // x and z declare FTE (z in last year only); y declares none.
  const FTE_ROWS: Row[] = [
    { id: 'x', versions: { y: { year: Y, fte: { budget: 1.5 } } } },
    { id: 'y', versions: { y: { year: Y, fte: { budget: null } } } },
    { id: 'z', versions: { yMinus1: { year: Y - 1, fte: { landing: 0.5 } } } },
  ];

  it('shows once a line of the window declares FTE, and stays hidden otherwise', async () => {
    treeState.nodes = [];
    const view = await renderBar('/report', FTE_ROWS);
    expect(fteSelect()?.textContent).toBe('All lines');
    expect(seen.kept).toEqual(['x', 'y', 'z']);
    view.unmount();

    await renderBar('/report', [{ id: 'y', versions: { y: { year: Y, fte: { budget: null } } } }]);
    expect(fteSelect()).toBeNull();
    expect(screen.getByTestId('bar')).toBeEmptyDOMElement();
  });

  it('reads the address, even when no line declares FTE, and keeps the lines that declare some', async () => {
    treeState.nodes = [];
    const view = await renderBar('/report?fte=with', FTE_ROWS);
    expect(fteSelect()?.textContent).toBe('Lines with FTE');
    expect(seen.kept).toEqual(['x', 'z']);
    view.unmount();

    await renderBar('/report?fte=with', [{ id: 'y' }]);
    expect(fteSelect()?.textContent).toBe('Lines with FTE');
    expect(seen.kept).toEqual([]);
  });

  it('writes the pick to the address, replacing the entry, with the other picks', async () => {
    await renderBar('/report?scope=capex&runBuild=none', FTE_ROWS);
    fireEvent.mouseDown(fteSelect() as HTMLElement);
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((o) => o.textContent)).toEqual(['All lines', 'Lines with FTE']);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Lines with FTE' }));
    expect(new URLSearchParams(seen.search).get('fte')).toBe('with');
    expect(new URLSearchParams(seen.search).get('scope')).toBe('capex');
    expect(seen.navigation).toBe('REPLACE');
    expect(seen.kept).toEqual(['x', 'z']);

    fireEvent.mouseDown(fteSelect() as HTMLElement);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'All lines' }));
    expect(new URLSearchParams(seen.search).has('fte')).toBe(false);
    expect(seen.kept).toEqual(['x', 'y', 'z']);
  });
});


it('All offers dimensions for both natures and keeps their picks on the unified endpoint', async () => {
  report.scope = 'all';
  axesState.list = [AXES[1], { ...AXES[0], applies_to: 'opex' }, { ...AXES[3], applies_to: 'capex' }];
  const rows = [...ROWS, { id: 'cap', ...values({ 'ax-idle': ['v-project', 'Project'] }) }];
  await renderBar('/report?analytics=ax-idle:v-project', rows);
  expect(dimensionSelects()).toEqual(['Analytics dimension', 'Nature', 'Activity']);
  expect(dimensionSelect('Activity').textContent).toBe('Project');
  expect(seen.kept).toEqual(['cap']);
  expect(post.mock.calls.every(([url]) => url === '/budget-lines/summary/aggregate')).toBe(true);
});
