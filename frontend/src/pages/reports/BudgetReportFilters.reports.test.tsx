import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { AMOUNT_COLUMNS } from '../../components/finance/amountColumns';
import type { CostCenterNode } from '../../services/costCenters';
import type { AnalyticsAxis } from '../../services/analytics';
import { axis } from '../../test/analyticsAxis';

vi.mock('react-i18next', () => {
  const t = (key: string, options?: Record<string, unknown>) => {
    if (key === 'reports.analyticsCategory.hidden' && options) {
      const count = Number(options.count);
      return `and ${count} ${count === 1 ? 'line' : 'lines'} outside your access`;
    }
    return options ? `${key} ${JSON.stringify(options)}` : key;
  };
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../hooks/useBudgetColumns', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useBudgetColumns')>();
  const state = await import('./budgetColumnsTestState');
  return { ...actual, useBudgetColumns: () => state.mockedBudgetColumns(actual.resolveBudgetColumns) };
});
const tree = vi.hoisted(() => ({ nodes: [] as unknown[], ready: true }));
vi.mock('../../hooks/useCostCenterTree', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useCostCenterTree')>();
  return { ...actual, useCostCenterTree: () => actual.buildCostCenterTree(tree.nodes as CostCenterNode[], tree.ready) };
});
const axesState = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../../hooks/useAnalyticsAxes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useAnalyticsAxes')>();
  const { useMemo } = await import('react');
  return {
    ...actual,
    useAnalyticsAxes: (options?: { scope?: 'opex' | 'capex' | null }) => {
      const list = axesState.list;
      const scope = options?.scope ?? null;
      return useMemo(() => actual.buildAnalyticsAxes(list as AnalyticsAxis[], true, false, undefined, scope), [list, scope]);
    },
  };
});
vi.mock('../../components/reports/ReportLayout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/reports/ReportLayout')>()),
  default: ({ filters, children, busy }: { filters?: React.ReactNode; children?: React.ReactNode; busy?: boolean }) => (
    <div data-testid="layout" data-busy={busy ? 'true' : 'false'}>
      <div data-testid="filters">{filters}</div>
      {children}
    </div>
  ),
}));
const access = vi.hoisted(() => ({ limited: false, counts: {} as Record<string, number> }));
const chart = vi.hoisted(() => ({ options: null as any, height: null as number | null }));
vi.mock('../../components/reports/ChartCard', () => ({
  default: React.forwardRef(({ options, height }: { options: unknown; height?: number }, _ref) => {
    chart.options = options;
    chart.height = height ?? null;
    return null;
  }),
}));
const grid = vi.hoisted(() => ({ columns: [] as Array<{ headerName?: string }>, defaultColDef: null as any }));
vi.mock('../../components/reports/ReportGrid', () => ({
  default: ({ rowData, columnDefs, defaultColDef }: { rowData?: unknown[]; columnDefs?: Array<{ headerName?: string }>; defaultColDef?: unknown }) => {
    grid.columns = columnDefs ?? [];
    grid.defaultColDef = defaultColDef ?? null;
    return <pre data-testid="grid">{JSON.stringify(rowData ?? [])}</pre>;
  },
}));

import api from '../../api';
import { fakeAggregate, fakeFilterValues } from '../../test/fakeBudgetAggregate';
import { setBudgetColumns } from './budgetColumnsTestState';
import TopOpexReport from './TopOpexReport';
import OpexDeltaReport from './OpexDeltaReport';
import ComparisonReport from './ComparisonReport';
import BudgetColumnsCompareReport from './BudgetColumnsCompareReport';
import ConsolidationReport from './ConsolidationReport';
import AnalyticsCategoryReport from './AnalyticsCategoryReport';
import { horizontalBarChartHeight } from './reportMetrics';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
const Y = new Date().getFullYear();

function node(id: string, patch: Partial<CostCenterNode>): CostCenterNode {
  return {
    id, code: id.toUpperCase(), name: id, kind: 'cost_center', parent_id: null, company_id: 'co-1', company_name: 'Company',
    owner_user_id: null, owner_name: null, status: 'enabled', disabled_at: null, sort_order: 0, depth: 0, path: id, path_ids: [id],
    ...patch,
  };
}

// grp › (cc1, cc2 disabled, sub › cc3); out stands alone.
const NODES = [
  node('grp', { kind: 'group', company_id: null }),
  node('cc1', { parent_id: 'grp', depth: 1, path_ids: ['grp', 'cc1'] }),
  node('cc2', { parent_id: 'grp', depth: 1, path_ids: ['grp', 'cc2'], status: 'disabled' }),
  node('sub', { kind: 'group', company_id: null, parent_id: 'grp', depth: 1, path_ids: ['grp', 'sub'] }),
  node('cc3', { parent_id: 'sub', depth: 2, path_ids: ['grp', 'sub', 'cc3'] }),
  node('out', {}),
];

/** The same amount in every budget column, so the tests hold whatever column a report starts on. */
function slot(year: number, amount: number) {
  const columns = Object.fromEntries(AMOUNT_COLUMNS.map((column) => [column.key, amount]));
  return { year, totals: columns, reporting: { ...columns, currency: 'X', reporting_currency: 'X' } };
}

// The cost pool comes first in the dimension order.
const DEFAULT_AXIS = axis('ax-def', { name: 'Cost pool' });
const NATURE = axis('ax-nat', { name: 'Nature', sort_order: 1 });
const NATURE_VALUES: Record<string, [string, string]> = { a: ['n-hw', 'Hardware'], c: ['n-sw', 'Software'], d: ['n-hw', 'Hardware'] };

function line(id: string, costCenterId: string | null, runBuild: 'run' | 'build' | null, previous: number, current: number) {
  const nature = NATURE_VALUES[id];
  return {
    id,
    product_name: `Line ${id}`,
    description: `Line ${id}`,
    account_display: `Account ${id}`,
    analytics_value_ids: { 'ax-def': `cat-${id}`, ...(nature ? { 'ax-nat': nature[0] } : {}) } as Record<string, string>,
    'analytics_ax-def': `Category ${id}`,
    'analytics_ax-nat': nature ? nature[1] : null,
    cost_center_id: costCenterId,
    run_build: runBuild,
    versions: { yMinus1: slot(Y - 1, previous), y: slot(Y, current) } as Record<string, ReturnType<typeof slot>>,
  };
}

// Under grp: a, b (on a disabled cost center) and c (two levels down) = 123 in Y.
// Nature: a and d are Hardware (1 100 in Y), c is Software, b and e hold no Nature value.
const ROWS = [
  line('a', 'cc1', 'run', 10, 100),
  line('b', 'cc2', 'build', 5, 20),
  line('c', 'cc3', null, 1, 3),
  line('d', 'out', 'run', 0, 1000),
  line('e', null, 'build', 0, 7000),
];
// Only a line outside every filter below has a Y+1 amount: the Delta year pickers must still offer it.
ROWS[4].versions.yPlus1 = slot(Y + 1, 1);

/** The lines the server holds; the FTE tests swap in lines that declare FTE. */
let serverRows: typeof ROWS = ROWS;

function renderReport(element: React.ReactElement, path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const gridRows = (index = 0) => JSON.parse(screen.getAllByTestId('grid')[index].textContent || '[]') as Array<Record<string, any>>;

beforeEach(() => {
  serverRows = ROWS;
  setBudgetColumns();
  tree.nodes = NODES;
  tree.ready = true;
  axesState.list = [DEFAULT_AXIS, NATURE];
  chart.options = null;
  access.limited = false;
  access.counts = {};
  get.mockReset();
  get.mockImplementation(async (url: string, config?: { params?: Record<string, string> }) => {
    if (url.endsWith('/summary/filter-values')) return { data: fakeFilterValues(serverRows, String(config?.params?.fields ?? '').split(',')) };
    return { data: { items: [], total: 0 } };
  });
  // The server's aggregates, computed from the same lines.
  post.mockReset();
  post.mockImplementation(async (url: string, body: any) => {
    if (url === '/budget-lines/summary/hidden-by-value') return { data: { counts: access.counts } };
    if (url.endsWith('/summary/aggregate')) return { data: { ...fakeAggregate(serverRows, body), ...(access.limited ? { dataAccessLimited: true } : {}) } };
    throw new Error(`unexpected POST ${url}`);
  });
});

describe('Top items with a cost center group', () => {
  it('totals the lines of the group and every node below it, a disabled one included', async () => {
    renderReport(<TopOpexReport />, '/report?costCenter=grp');
    await waitFor(() => expect(gridRows().map((row) => [row.name, row.value])).toEqual([
      ['Line a', 100],
      ['Line b', 20],
      ['Line c', 3],
    ]));
    // The total the shares are taken on is the group's, 100 + 20 + 3.
    expect(chart.options.footnote.text).toMatch(/: 123$/);
    expect(gridRows()[0].pct_of_total).toBe(100 / 123);
  });

  it('keeps every line when nothing is picked', async () => {
    renderReport(<TopOpexReport />, '/report');
    await waitFor(() => expect(gridRows()).toHaveLength(5));
    expect(chart.options.footnote.text).toMatch(/: 8,123$/);
  });
});

describe('Top increase / decrease with a cost center group', () => {
  it('ranks the increases of the group lines only', async () => {
    renderReport(<OpexDeltaReport />, '/report?costCenter=grp');
    await waitFor(() => expect(gridRows().map((row) => [row.name, row.delta])).toEqual([
      ['Line a', 90],
      ['Line b', 15],
      ['Line c', 2],
    ]));
  });
});

describe('The count in the chart title', () => {
  it('Top items: the number of lines shown, and the number asked without any line', async () => {
    const { unmount } = renderReport(<TopOpexReport />, '/report');
    await waitFor(() => expect(gridRows()).toHaveLength(5));
    expect(chart.options.title.text).toContain('"count":5,');
    unmount();

    serverRows = [];
    renderReport(<TopOpexReport />, '/report');
    await waitFor(() => expect(gridRows()).toHaveLength(0));
    expect(chart.options.title.text).toContain('"count":10,');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.chartType' }));
    fireEvent.click(await screen.findByRole('option', { name: 'reports.filters.pieChart' }));
    await waitFor(() => expect(chart.options.subtitle.text).toContain('reports.topOpex.pieShareSubtitle'));
    expect(chart.options.subtitle.text).toContain('"count":10,');
  });

  // Without a line on the server, no year is offered; under the filter, the years are and no line is kept.
  it.each([
    ['no line on the server', [], '/report', 'reports.opexDelta.sourceColumn'],
    ['a filter that keeps no line', ROWS, '/report?costCenter=sub&runBuild=run', String(Y - 1)],
  ])('Top increase / decrease, %s: the number asked, in one direction and in both', async (_name, rows, path, source) => {
    serverRows = rows;
    renderReport(<OpexDeltaReport />, path);
    await waitFor(() => expect(chart.options.title.text).toContain(source));
    await waitFor(() => expect(screen.getByTestId('layout').dataset.busy).toBe('false'));
    expect(gridRows()).toHaveLength(0);
    expect(chart.options.title.text).toContain('"n":"10"');
    fireEvent.click(screen.getByRole('tab', { name: 'reports.opexDelta.both' }));
    await waitFor(() => expect(chart.options.title.text).toContain('reports.opexDelta.chartTitleChanges'));
    await waitFor(() => expect(screen.getByTestId('layout').dataset.busy).toBe('false'));
    expect(gridRows()).toHaveLength(0);
    expect(chart.options.title.text).toContain('"n":"10"');
  });
});

describe.each([
  ['OPEX trend', ComparisonReport],
])('%s with run only', (_name, Report) => {
  it('sums the run lines per year', async () => {
    renderReport(<Report />, '/report?runBuild=run');
    await waitFor(() => expect(gridRows()[0]?.[String(Y)]).toBe(1100));
    expect(gridRows()[0][String(Y - 1)]).toBe(10);
  });
});

describe('Budget column comparison with a group and build only', () => {
  it('sums the build lines of the group', async () => {
    renderReport(<BudgetColumnsCompareReport />, '/report?costCenter=grp&runBuild=build');
    await waitFor(() => expect(gridRows()[0]?.total).toBe(20));
    expect(gridRows()[0].year).toBe(Y);
  });
});

describe.each([
  ['Consolidation', ConsolidationReport],
  ['Analytics', AnalyticsCategoryReport],
])('%s with lines that say neither run nor build', (_name, Report) => {
  it('groups those lines only', async () => {
    renderReport(<Report />, '/report?runBuild=none');
    await waitFor(() => expect(gridRows().map((row) => row[String(Y)])).toEqual([3]));
  });
});

/** The options an autocomplete or select offers, read and closed again. */
async function optionsOf(name: string, open: 'keyDown' | 'mouseDown') {
  const control = screen.getByRole('combobox', { name });
  if (open === 'keyDown') fireEvent.keyDown(control, { key: 'ArrowDown' });
  else fireEvent.mouseDown(control);
  const listbox = await screen.findByRole('listbox');
  const options = within(listbox).getAllByRole('option').map((option) => option.textContent);
  // A multiple-choice field opened from the keyboard holds the focus in its search: Escape goes there.
  fireEvent.keyDown(open === 'keyDown' ? (document.activeElement as HTMLElement) : listbox, { key: 'Escape' });
  return options;
}

const EVERY_LINE = ['Line a', 'Line b', 'Line c', 'Line d', 'Line e'];
const EVERY_ACCOUNT = ['Account a', 'Account b', 'Account c', 'Account d', 'Account e'];

describe('Option lists under a filter', () => {
  // grp and run together keep line a only; every picker below must still list all five lines.
  const path = '/report?costCenter=grp&runBuild=run';

  it.each([
    ['Top items', TopOpexReport],
    ['Top increase / decrease', OpexDeltaReport],
  ])('%s: the item and account exclusions offer every line', async (_name, Report) => {
    renderReport(<Report />, path);
    await waitFor(() => expect(gridRows().map((row) => row.name)).toEqual(['Line a']));
    expect(await optionsOf('reports.filters.excludeItems', 'keyDown')).toEqual(EVERY_LINE);
    expect(await optionsOf('reports.filters.excludeAccounts', 'keyDown')).toEqual(EVERY_ACCOUNT);
  });

  it('Top increase / decrease: the year pickers offer the years of every line', async () => {
    renderReport(<OpexDeltaReport />, path);
    await waitFor(() => expect(gridRows().map((row) => row.name)).toEqual(['Line a']));
    const years = [String(Y - 1), String(Y), String(Y + 1)];
    expect(await optionsOf('reports.filters.sourceYear', 'mouseDown')).toEqual(years);
    expect(await optionsOf('reports.filters.destinationYear', 'mouseDown')).toEqual(years);
  });

  it('Analytics: the category exclusion offers "unassigned", then the categories of every line', async () => {
    renderReport(<AnalyticsCategoryReport />, path);
    await waitFor(() => expect(gridRows().map((row) => row[String(Y)])).toEqual([100]));
    expect(await optionsOf('reports.filters.excludeCategories', 'keyDown')).toEqual([
      'reports.analyticsCategory.unassigned', 'Category a', 'Category b', 'Category c', 'Category d', 'Category e',
    ]);
  });
});

describe('Reports with a dimension value picked', () => {
  it('Top items: totals and shares read the lines holding the value only', async () => {
    renderReport(<TopOpexReport />, '/report?analytics=ax-nat:n-hw');
    await waitFor(() => expect(gridRows().map((row) => [row.name, row.value])).toEqual([
      ['Line d', 1000],
      ['Line a', 100],
    ]));
    // The total the shares are taken on is the kept lines', 1 000 + 100.
    expect(chart.options.footnote.text).toMatch(/: 1,100$/);
    expect(gridRows()[0].pct_of_total).toBe(1000 / 1100);
  });

  it('Comparison on CAPEX: sums the lines holding no value on the dimension', async () => {
    renderReport(<ComparisonReport />, '/report?scope=capex&analytics=ax-nat:none');
    await waitFor(() => expect(gridRows()[0]?.[String(Y)]).toBe(7020));
    expect(gridRows()[0][String(Y - 1)]).toBe(5);
  });
});

describe('Analytics report dimensions', () => {
  const dimensionPicker = () => screen.queryByRole('combobox', { name: 'reports.filters.dimension' });
  const groups = () => gridRows().map((row) => [row.group, row[String(Y)]]);
  // The exclusion picker's catalogue (the values the report's lines may choose), not the dimension
  // order the filter selects read.
  const valueCalls = () => get.mock.calls
    .filter(([url, config]) => url === '/analytics-categories' && config?.params?.filters != null)
    .map(([, config]) => config?.params);
  /** The catalogue filter of the values the lines of a type may choose (theirs and those for both). */
  const forLines = (scope: 'opex' | 'capex' | 'all') => JSON.stringify({ applies_to: { filterType: 'set', values: scope === 'all' ? [null, 'opex', 'capex'] : [null, scope] } });

  async function exclude(option: string) {
    const input = screen.getByRole('combobox', { name: 'reports.filters.excludeCategories' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: option }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
  }
  const excluded = () => screen.getByRole('combobox', { name: 'reports.filters.excludeCategories' }).textContent;
  const NOTHING_EXCLUDED = 'reports.filters.excludeCategoriesPlaceholder';

  it('labels every filter above its field, none inside it', async () => {
    const { container } = renderReport(<AnalyticsCategoryReport />, '/report');
    await waitFor(() => expect(groups()).toHaveLength(5));
    for (const name of [
      'reports.filters.dimension',
      'reports.filters.startYear',
      'reports.filters.endYear',
      'reports.filters.metric',
      'reports.filters.chartType',
      'reports.filters.excludeCategories',
    ]) {
      expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    expect(container.querySelector('.MuiInputLabel-root')).toBeNull();
  });

  it('hides the picker with one enabled dimension and groups on it', async () => {
    axesState.list = [DEFAULT_AXIS, axis('ax-off', { name: 'Old split', sort_order: 2, status: 'disabled', disabled_at: '2020-01-01T00:00:00.000Z' })];
    renderReport(<AnalyticsCategoryReport />, '/report?axis=ax-off');
    await waitFor(() => expect(groups()).toHaveLength(5));
    expect(dimensionPicker()).toBeNull();
    expect(groups()[0]).toEqual(['Category e', 7000]);
    expect(chart.options.title.text).toContain('"dimension":"Cost pool"');
    expect(grid.columns[0].headerName).toBe('Cost pool');
  });

  it('groups an OPEX report on the first enabled dimension when the address names one for CAPEX lines only', async () => {
    axesState.list = [DEFAULT_AXIS, { ...NATURE, applies_to: 'capex' }];
    renderReport(<AnalyticsCategoryReport />, '/report?scope=opex&axis=ax-nat');
    await waitFor(() => expect(groups()).toHaveLength(5));
    expect(dimensionPicker()).toBeNull();
    expect(groups()[0]).toEqual(['Category e', 7000]);
    expect(grid.columns[0].headerName).toBe('Cost pool');
  });

  it('without a dimension in the address, groups on the first enabled dimension in the order', async () => {
    axesState.list = [
      { ...DEFAULT_AXIS, sort_order: 2 },
      NATURE,
      axis('ax-off', { name: 'Old split', sort_order: 0, status: 'disabled', disabled_at: '2020-01-01T00:00:00.000Z' }),
    ];
    renderReport(<AnalyticsCategoryReport />, '/report');
    await waitFor(() => expect(grid.columns[0].headerName).toBe('Nature'));
    expect(chart.options.title.text).toContain('"dimension":"Nature"');
    expect(post.mock.calls.some(([, body]) => (body as any).spec.groupBy[0] === 'analytics_id_ax-nat')).toBe(true);
    expect(await optionsOf('reports.filters.dimension', 'mouseDown')).toEqual(['Nature', 'Cost pool']);
  });

  it('asks nothing in a tenant without dimensions, and shows the empty state in place of the chart and the table', async () => {
    axesState.list = [];
    renderReport(<AnalyticsCategoryReport />, '/report');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(post.mock.calls.filter(([, body]) => (body as any).spec.groupBy.some((key: string) => key.startsWith('analytics_')))).toEqual([]);
    // In place of the chart and the table: one line, and New dimension for who may create one.
    const empty = screen.getByTestId('analytics-report-no-dimension');
    expect(empty).toHaveTextContent('reports.analyticsCategory.noDimension');
    expect(within(empty).getByRole('button', { name: 'master-data:analytics.newDimension' })).toBeInTheDocument();
    expect(screen.queryByTestId('grid')).toBeNull();
  });

  it('offers the enabled dimensions and groups on the picked one, lines without a value as unassigned', async () => {
    renderReport(<AnalyticsCategoryReport />, '/report');
    await waitFor(() => expect(groups()).toHaveLength(5));
    expect(await optionsOf('reports.filters.dimension', 'mouseDown')).toEqual(['Cost pool', 'Nature']);
    // The dimension's own values load with the exclusion picker, not with the report.
    expect(valueCalls()).toEqual([]);
    await optionsOf('reports.filters.excludeCategories', 'keyDown');
    expect(valueCalls()).toContainEqual({ axis_id: 'ax-def', limit: 1000, sort: 'sort_order:ASC', filters: forLines('all') });

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.dimension' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Nature' }));

    await waitFor(() => expect(groups()).toEqual([
      ['reports.analyticsCategory.unassigned', 7020],
      ['Hardware', 1100],
      ['Software', 3],
    ]));
    expect(chart.options.title.text).toContain('"dimension":"Nature"');
    await waitFor(() => expect(valueCalls()).toContainEqual({ axis_id: 'ax-nat', limit: 1000, sort: 'sort_order:ASC', filters: forLines('all') }));
  });

  it('offers the values the lines of the report may choose, and the values they hold', async () => {
    // Nature's values on the server: SaaS for OPEX lines only, Leasing and Hardware for CAPEX lines
    // only. OPEX lines still hold Hardware (a and d).
    const catalogue = [
      { id: 'n-saas', name: 'SaaS subscriptions', applies_to: 'opex' },
      { id: 'n-lease', name: 'Leasing', applies_to: 'capex' },
      { id: 'n-hw', name: 'Hardware', applies_to: 'capex' },
    ];
    get.mockImplementation(async (url: string, config?: { params?: Record<string, string> }) => {
      if (url.endsWith('/summary/filter-values')) return { data: fakeFilterValues(serverRows, String(config?.params?.fields ?? '').split(',')) };
      if (url === '/analytics-categories' && config?.params?.axis_id === 'ax-nat') {
        const allowed = JSON.parse(String(config.params.filters)).applies_to.values as Array<string | null>;
        const items = catalogue.filter((value) => allowed.includes(value.applies_to));
        return { data: { items, total: items.length } };
      }
      return { data: { items: [], total: 0 } };
    });
    renderReport(<AnalyticsCategoryReport />, '/report?scope=opex&axis=ax-nat');
    await waitFor(() => expect(groups()).toHaveLength(3));
    const options = await optionsOf('reports.filters.excludeCategories', 'keyDown');
    expect(valueCalls()).toContainEqual({ axis_id: 'ax-nat', limit: 1000, sort: 'sort_order:ASC', filters: forLines('opex') });
    expect(options).toContain('SaaS subscriptions');
    expect(options).toContain('Hardware');
    expect(options).not.toContain('Leasing');

    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'reports.filters.dimension' }).textContent).toBe('Nature'));
    await optionsOf('reports.filters.excludeCategories', 'keyDown');
    await waitFor(() => expect(valueCalls()).toContainEqual({ axis_id: 'ax-nat', limit: 1000, sort: 'sort_order:ASC', filters: forLines('capex') }));
  });

  it('opens on the dimension the address names', async () => {
    renderReport(<AnalyticsCategoryReport />, '/report?axis=ax-nat&costCenter=grp');
    // Under grp: a is Hardware (100), b has no Nature value (20), c is Software (3).
    await waitFor(() => expect(groups()).toEqual([
      ['Hardware', 100],
      ['reports.analyticsCategory.unassigned', 20],
      ['Software', 3],
    ]));
    expect(screen.getByRole('combobox', { name: 'reports.filters.dimension' }).textContent).toBe('Nature');
  });

  it('lists the lines of each value, with reference, nature and share, when the address asks for the detail', async () => {
    serverRows = ROWS.map((row, index) => ({ ...row, item_number: index + 1, nature: index === 4 ? 'capex' : 'opex' })) as typeof ROWS;
    renderReport(<AnalyticsCategoryReport />, '/report?axis=ax-nat&detail=lines');
    await waitFor(() => expect(gridRows().length).toBeGreaterThan(5));
    const rows = gridRows();
    const valueRows = rows.filter((row) => row.level === 0);
    const lineRows = rows.filter((row) => row.level === 1);
    expect(valueRows.map((row) => [row.group, row.count])).toEqual([
      ['reports.analyticsCategory.unassigned', 2],
      ['Hardware', 2],
      ['Software', 1],
    ]);
    expect(lineRows.map((row) => [row.group, row.reference, row.nature])).toEqual([
      ['Line e', 'BL-5', 'operations.scope.capex'],
      ['Line b', 'BL-2', 'operations.scope.opex'],
      ['Line d', 'BL-4', 'operations.scope.opex'],
      ['Line a', 'BL-1', 'operations.scope.opex'],
      ['Line c', 'BL-3', 'operations.scope.opex'],
    ]);
    expect(grid.columns.map((column) => column.headerName)).toEqual([
      'Nature',
      'reports.analyticsCategory.lines',
      'reports.analyticsCategory.level',
      'opex.columns.reference',
      'reports.analyticsCategory.nature',
      String(Y),
      'reports.columns.shareOfTotal ' + Y,
    ]);
    expect(valueRows.map((row) => row.levelLabel)).toEqual(['reports.analyticsCategory.levelValue', 'reports.analyticsCategory.levelValue', 'reports.analyticsCategory.levelValue']);
    expect(lineRows.map((row) => row.levelLabel)).toEqual(Array(5).fill('reports.analyticsCategory.levelLine'));
    const reference = grid.columns.find((column) => column.headerName === 'opex.columns.reference') as any;
    expect(reference.cellRendererParams.getHref({ id: 'd', itemNumber: 4 })).toBe('/ops/budget/BL-4');
    const share = grid.columns.find((column) => String(column.headerName).startsWith('reports.columns.shareOfTotal')) as any;
    expect(share.valueFormatter({ value: 1000 / 1100 })).toBe('90.9%');
    expect(rows.find((row) => row.group === 'Line a')![`share_${Y}`]).toBeCloseTo(100 / 1100, 10);
    expect(grid.defaultColDef?.sortable).toBe(false);
  });

  it('draws the lines in the chart with the detail, and fits the bars to their count', async () => {
    serverRows = ROWS.map((row, index) => ({ ...row, item_number: index + 1, nature: index === 4 ? 'capex' : 'opex' })) as typeof ROWS;
    renderReport(<AnalyticsCategoryReport />, '/report?axis=ax-nat&detail=lines');
    await waitFor(() => expect(chart.options.data).toHaveLength(5));
    expect(chart.options.data.map((datum: { label: string }) => datum.label)).toEqual([
      'BL-5 · Line e', 'BL-2 · Line b', 'BL-4 · Line d', 'BL-1 · Line a', 'BL-3 · Line c',
    ]);
    // The pie keeps its height; bars take one row each.
    expect(chart.height).toBe(520);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.chartType' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'reports.filters.horizontalBarChart' }));
    await waitFor(() => expect(chart.height).toBe(horizontalBarChartHeight(5)));
    fireEvent.click(screen.getByRole('checkbox', { name: 'reports.analyticsCategory.detail' }));
    await waitFor(() => expect(chart.options.data).toHaveLength(3));
    expect(chart.height).toBe(horizontalBarChartHeight(3));
  });

  it('adds the OPEX and CAPEX shares to the table and stacks them in the chart with the split', async () => {
    serverRows = ROWS.map((row, index) => ({ ...row, item_number: index + 1, nature: index === 4 ? 'capex' : 'opex' })) as typeof ROWS;
    renderReport(<AnalyticsCategoryReport />, '/report?axis=ax-nat&split=nature');
    await waitFor(() => expect(grid.columns.map((column) => column.headerName)).toContain(`reports.analyticsCategory.opexShare ${Y}`));
    expect(grid.columns.map((column) => column.headerName).slice(-2)).toEqual([
      `reports.analyticsCategory.opexShare ${Y}`,
      `reports.analyticsCategory.capexShare ${Y}`,
    ]);
    const nature = post.mock.calls.find(([, body]) => (body as any).spec.groupBy.includes('nature'));
    expect((nature![1] as any).spec.groupBy).toEqual(['analytics_id_ax-nat', 'nature']);
    await waitFor(() => expect(chart.options.series).toHaveLength(2));
    expect(chart.options.series.map((series: any) => [series.yKey, series.stacked, series.normalizedTo])).toEqual([['opex', true, 100], ['capex', true, 100]]);
    // The total first, then the values that carry an amount this year.
    expect(chart.options.data[0].label).toBe('reports.columns.total');
    expect(chart.options.data.length).toBeGreaterThan(2);
    expect(chart.height).toBe(horizontalBarChartHeight(chart.options.data.length) + 48);
    expect(screen.getByRole('checkbox', { name: 'reports.analyticsCategory.split' })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'reports.filters.chartType' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('offers no split on OPEX lines alone', async () => {
    renderReport(<AnalyticsCategoryReport />, '/report?scope=opex&axis=ax-nat&split=nature');
    await waitFor(() => expect(gridRows()).toHaveLength(3));
    expect(screen.getByRole('checkbox', { name: 'reports.analyticsCategory.split' })).toBeDisabled();
    expect(grid.columns.map((column) => column.headerName)).not.toContain(`reports.analyticsCategory.opexShare ${Y}`);
    expect(post.mock.calls.filter(([, body]) => (body as any).spec.groupBy.includes('nature'))).toEqual([]);
  });

  it('adds the hidden lines under each value for a limited person, singular and plural', async () => {
    access.limited = true;
    access.counts = { 'cat-e': 2, 'cat-a': 1 };
    renderReport(<AnalyticsCategoryReport />, '/report');
    await waitFor(() => expect(gridRows().some((row) => row.hiddenRow)).toBe(true));
    expect(gridRows().filter((row) => row.hiddenRow).map((row) => row.group)).toEqual([
      'and 2 lines outside your access',
      'and 1 line outside your access',
    ]);
    const [call] = post.mock.calls.filter(([url]) => url === '/budget-lines/summary/hidden-by-value');
    expect(call[1]).toEqual({ axis: 'ax-def', values: ['cat-e', 'cat-d', 'cat-a', 'cat-b', 'cat-c'], year: Y - 1, scope: 'all' });
  });

  it('keeps the hidden mention under a value, never under unassigned, after its lines, and leaves it off paper', async () => {
    access.limited = true;
    access.counts = { 'n-hw': 1 };
    const { setReportPrinting } = await import('../../components/reports/reportPrint');
    renderReport(<AnalyticsCategoryReport />, '/report?axis=ax-nat&detail=lines');
    await waitFor(() => expect(gridRows().filter((row) => row.hiddenRow).map((row) => row.group)).toEqual([
      'and 1 line outside your access',
    ]));
    const rows = gridRows();
    const unassigned = rows.find((row) => row.group === 'reports.analyticsCategory.unassigned');
    expect(unassigned?.hiddenRow).toBeUndefined();
    expect(rows.filter((row) => row.hiddenRow)).toHaveLength(1);
    const mention = rows.findIndex((row) => row.hiddenRow);
    const hardware = rows.findIndex((row) => row.group === 'Hardware' && row.level === 0);
    const software = rows.findIndex((row) => row.group === 'Software' && row.level === 0);
    expect(hardware).toBeGreaterThan(-1);
    expect(mention).toBeGreaterThan(hardware);
    expect(mention).toBeLessThan(software);
    expect(grid.defaultColDef?.sortable).toBe(false);
    const amountColumn = grid.columns.find((column) => column.headerName === String(Y)) as any;
    const shareColumn = grid.columns.find((column) => String(column.headerName).startsWith('reports.columns.shareOfTotal')) as any;
    expect(amountColumn.valueFormatter({ data: { hiddenRow: 'yes' }, value: undefined })).toBe('');
    expect(shareColumn.valueFormatter({ data: { hiddenRow: 'yes' }, value: undefined })).toBe('');
    expect(shareColumn.valueFormatter({ data: {}, value: null })).toBe('—');
    setReportPrinting(true);
    await waitFor(() => expect(gridRows().some((row) => row.hiddenRow)).toBe(false));
    setReportPrinting(false);
  });

  it('asks no hidden count outside limited mode', async () => {
    renderReport(<AnalyticsCategoryReport />, '/report');
    await waitFor(() => expect(gridRows()).toHaveLength(5));
    expect(post.mock.calls.filter(([url]) => url === '/budget-lines/summary/hidden-by-value')).toEqual([]);
  });

  it('does not ask for the lines while the detail is off, the setting default', async () => {
    renderReport(<AnalyticsCategoryReport />, '/report?axis=ax-nat');
    await waitFor(() => expect(gridRows()).toHaveLength(3));
    expect(gridRows().every((row) => row.level === 0)).toBe(true);
    expect(grid.columns.map((column) => column.headerName).slice(0, 2)).toEqual(['Nature', 'reports.analyticsCategory.lines']);
    expect(gridRows().map((row) => row.count)).toEqual([2, 2, 1]);
    expect(post.mock.calls.filter(([, body]) => (body as any).spec.groupBy.length > 2)).toEqual([]);
    expect(screen.getByRole('checkbox', { name: 'reports.analyticsCategory.detail' })).not.toBeChecked();
    expect(grid.defaultColDef?.sortable).toBe(true);
    const countColumn = grid.columns.find((column) => column.headerName === 'reports.analyticsCategory.lines') as any;
    expect(countColumn.valueFormatter({ data: {}, value: 12345 })).toBe('12,345');
  });

  it('drops the value exclusions when the dimension or the item type changes', async () => {
    renderReport(<AnalyticsCategoryReport />, '/report');
    await waitFor(() => expect(groups()).toHaveLength(5));

    await exclude('Category e');
    await waitFor(() => expect(groups()).toHaveLength(4));
    expect(excluded()).toBe('Category e');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.dimension' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Nature' }));
    await waitFor(() => expect(groups()).toHaveLength(3));
    expect(excluded()).toBe(NOTHING_EXCLUDED);

    await exclude('Hardware');
    await waitFor(() => expect(groups()).toHaveLength(2));
    expect(excluded()).toBe('Hardware');

    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
    await waitFor(() => expect(excluded()).toBe(NOTHING_EXCLUDED));
    await waitFor(() => expect(groups()).toHaveLength(3));
  });
});

describe('A report while new numbers load', () => {
  const busy = () => screen.getByTestId('layout').getAttribute('data-busy');
  /** Every later aggregate stays pending: the report shows what it shows while it loads. */
  const holdAnswers = () => post.mockImplementation(() => new Promise(() => undefined));

  it('keeps the last answer, dimmed and marked loading, when the measures are the same (top count)', async () => {
    renderReport(<TopOpexReport />, '/report');
    await waitFor(() => expect(gridRows()).toHaveLength(5));
    expect(busy()).toBe('false');
    holdAnswers();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'reports.filters.topCount' }), { target: { value: '2' } });
    await waitFor(() => expect(busy()).toBe('true'));
    expect(screen.getByText('ops:reports.shared.loadingData')).toBeInTheDocument();
    // The last answer stays on screen (same measure, same keys), dimmed by the layout.
    expect(gridRows()).toHaveLength(5);
  });

  it('clears the previous top lines while a different budget column loads under the same measure id', async () => {
    renderReport(<TopOpexReport />, '/report');
    await waitFor(() => expect(gridRows()).toHaveLength(5));
    holdAnswers();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.metric' }));
    const choices = within(await screen.findByRole('listbox')).getAllByRole('option');
    fireEvent.click(choices.find(option => option.getAttribute('aria-selected') !== 'true')!);
    await waitFor(() => expect(busy()).toBe('true'));
    expect(screen.queryByTestId('grid')).not.toBeInTheDocument();
    expect(screen.queryByText(/reports.topOpex.totalMetric/)).not.toBeInTheDocument();
    expect(screen.getByText('ops:reports.shared.loadingData')).toBeInTheDocument();
  });

  it('shows no last answer under new columns when the measures change (a year added)', async () => {
    renderReport(<ConsolidationReport />, '/report');
    await waitFor(() => expect(gridRows().map((row) => row[String(Y)])).toEqual([8123]));
    holdAnswers();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.endYear' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: String(Y + 1) }));
    await waitFor(() => expect(busy()).toBe('true'));
    expect(screen.getByText('ops:reports.shared.loadingData')).toBeInTheDocument();
    // No group of the former answer sits under the Y and Y+1 columns.
    expect(gridRows()).toEqual([]);
  });

  it('says it loads while the filter bar still reads its address (cost center tree not loaded)', async () => {
    tree.ready = false;
    renderReport(<TopOpexReport />, '/report?costCenter=grp');
    expect(busy()).toBe('true');
    expect(screen.getByText('ops:reports.shared.loadingData')).toBeInTheDocument();
    expect(post.mock.calls.some(([, body]) => body.spec.groupBy[0] === 'id' && body.spec.measures.length === 1)).toBe(false);
  });
});

/** The same FTE in every budget column, so the tests hold whatever column a report starts on. */
const everyColumn = <T,>(value: T) => Object.fromEntries(AMOUNT_COLUMNS.map((column) => [column.key, value]));

/**
 * The lines with declared FTE: a (2 in Y-1, 2.5 in Y), b (1.25 in Y, its amount spread since, so no
 * longer following its lines) and d (0.5 in Y). c and e declare none, and nobody declares any in Y+1.
 */
function fteRows() {
  const rows = ROWS.map((row) => ({ ...row, versions: { ...row.versions } as Record<string, any> }));
  const declare = (id: string, slotKey: string, value: number, method?: string) => {
    const row = rows.find((candidate) => candidate.id === id)!;
    row.versions[slotKey] = { ...row.versions[slotKey], fte: everyColumn(value), ...(method ? { method: everyColumn(method) } : {}) };
  };
  declare('a', 'yMinus1', 2);
  declare('a', 'y', 2.5);
  declare('b', 'y', 1.25, 'spread');
  declare('d', 'y', 0.5);
  return rows as typeof ROWS;
}

describe('Reports with the FTE measure', () => {
  const note = () => screen.queryByRole('note')?.textContent ?? null;
  const format = (column: number, value: unknown) => (grid.columns[column] as any).valueFormatter({ value });

  beforeEach(() => {
    serverRows = fteRows();
  });

  it('Top items: ranks the declared FTE, shares of the FTE total, and names the lines whose amount left their lines', async () => {
    renderReport(<TopOpexReport />, '/report?measure=fte');
    await waitFor(() => expect(gridRows().map((row) => [row.name, row.value])).toEqual([
      ['Line a', 2.5],
      ['Line b', 1.25],
      ['Line d', 0.5],
    ]));
    expect(gridRows()[0].pct_of_total).toBe(2.5 / 4.25);
    expect(chart.options.footnote.text).toMatch(/: 4\.25$/);
    expect(grid.columns[2].headerName).toContain('reports.measure.columnFte');
    expect(format(2, 1.5)).toBe('1.50');
    expect(format(2, null)).toBe('');
    expect(chart.options.title.text).toContain('reports.measure.columnFte');
    // b's FTE is declared, but its amount was spread since.
    await waitFor(() => expect(note()).toContain('reports.measure.detachedSingle'));
    expect(note()).toContain('"count":1');
    expect(note()).toContain('"fte":"1.25"');
  });

  it('Top items: the measure select switches amounts to FTE', async () => {
    renderReport(<TopOpexReport />, '/report');
    await waitFor(() => expect(gridRows()).toHaveLength(5));
    expect(note()).toBeNull();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.measure.label' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'reports.measure.fte' }));
    await waitFor(() => expect(gridRows().map((row) => row.value)).toEqual([2.5, 1.25, 0.5]));
    expect(post.mock.calls.some(([, body]) => body.spec.measures.some((m: any) => m.field.startsWith('fte_')))).toBe(true);
  });

  it('Top increase / decrease: FTE changes, a side nobody declares blank, the notice naming the column concerned', async () => {
    renderReport(<OpexDeltaReport />, '/report?measure=fte');
    // Y-1 to Y: b goes from nothing declared to 1.25, a from 2 to 2.5, d from nothing to 0.5.
    await waitFor(() => expect(gridRows().map((row) => [row.name, row.previous, row.current, row.delta])).toEqual([
      ['Line b', null, 1.25, 1.25],
      ['Line a', 2, 2.5, 0.5],
      ['Line d', null, 0.5, 0.5],
    ]));
    expect(grid.columns[1].headerName).toContain('reports.measure.columnFte');
    expect(format(3, 0.5)).toBe('0.50');
    await waitFor(() => expect(note()).toContain('reports.measure.detachedList'));
    // Only Y is concerned: nobody's Y-1 FTE left its lines.
    expect(note()).toContain(` ${Y}`);
    expect(note()).not.toContain(String(Y - 1));
  });

  it.each([
    ['OPEX trend', ComparisonReport],
  ])('%s: FTE per year, a year nobody declares empty, no point for it', async (_name, Report) => {
    renderReport(<Report />, '/report?measure=fte');
    await waitFor(() => expect(gridRows()[0]?.[String(Y)]).toBe(4.25));
    expect(gridRows()[0][String(Y - 1)]).toBe(2);
    expect(gridRows()[0][String(Y + 1)]).toBeNull();
    expect(gridRows()[0].metric).toContain('reports.measure.columnFte');
    expect(chart.options.title.text).toContain('reports.measure.chartTitleFte');
    const point = chart.options.data.find((datum: any) => datum.year === Y + 1);
    expect(Object.entries(point).filter(([key]) => key !== 'year').every(([, value]) => value == null)).toBe(true);
    expect(format(1, 4.25)).toBe('4.25');
    await waitFor(() => expect(note()).toContain('reports.measure.detachedList'));
  });

  it('Top items: no total under the table, and a blank one on the chart, when no shown line declares FTE', async () => {
    // Only c says neither run nor build, and it declares no FTE.
    renderReport(<TopOpexReport />, '/report?measure=fte&runBuild=none');
    await waitFor(() => expect(post.mock.calls.some(([, body]) => body.query.filters?.run_build && body.spec.measures[0]?.field?.startsWith('fte_'))).toBe(true));
    await waitFor(() => expect(screen.getByTestId('layout').getAttribute('data-busy')).toBe('false'));
    expect(gridRows()).toEqual([]);
    expect(screen.queryByText(/reports\.topOpex\.topTotal/)).not.toBeInTheDocument();
    expect(chart.options.footnote.text).toMatch(/: $/);
  });

  it('Top increase / decrease: the source sum is blank when no shown line declares FTE in the source column', async () => {
    // build keeps b (nothing in Y-1, 1.25 in Y) and e (nothing declared).
    renderReport(<OpexDeltaReport />, '/report?measure=fte&runBuild=build');
    await waitFor(() => expect(gridRows().map((row) => [row.name, row.previous, row.delta])).toEqual([['Line b', null, 1.25]]));
    expect(screen.getByText('reports.opexDelta.sourceDestinationTotals {"source":"","destination":"1.25"}')).toBeInTheDocument();
  });

  it.each([
    ['Consolidation', ConsolidationReport],
    ['Analytics', AnalyticsCategoryReport],
  ])('%s: over several years, the line tooltip reads FTE and names it; amounts are grouped in the tooltip too', async (_name, Report) => {
    const view = renderReport(<Report />, '/report?measure=fte');
    await waitFor(() => expect(gridRows().length).toBeGreaterThan(0));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.endYear' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: String(Y + 1) }));
    await waitFor(() => expect(chart.options.series?.length).toBeGreaterThan(0));
    const series = chart.options.series[0];
    const tip = series.tooltip.renderer({ datum: { year: Y, [series.yKey]: 2.5 }, yKey: series.yKey });
    expect(tip.title).toBe(series.yName);
    expect(tip.data).toEqual([{ label: expect.stringContaining('reports.measure.columnFte'), value: '2.50' }]);
    expect(tip.data[0].label).toContain(`(${Y})`);
    view.unmount();

    serverRows = ROWS;
    renderReport(<Report />, '/report');
    await waitFor(() => expect(gridRows().length).toBeGreaterThan(0));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.endYear' }));
    fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: String(Y + 1) }));
    await waitFor(() => expect(chart.options.series?.length).toBeGreaterThan(0));
    const amountSeries = chart.options.series[0];
    const amountTip = amountSeries.tooltip.renderer({ datum: { year: Y, [amountSeries.yKey]: 1234567 }, yKey: amountSeries.yKey });
    expect(amountTip.data[0].value).toBe('1,234,567');
    expect(amountTip.content).toContain('1,234,567');
  });

  it('Budget column comparison: FTE per selection, a selection nobody declares empty', async () => {
    renderReport(<BudgetColumnsCompareReport />, '/report?measure=fte');
    await waitFor(() => expect(gridRows().map((row) => row.total)).toEqual([4.25, null]));
    expect(grid.columns[3].headerName).toBe('reports.measure.totalFte');
    expect(format(3, null)).toBe('');
  });

  it('Analytics: only the values that declare FTE, largest first', async () => {
    renderReport(<AnalyticsCategoryReport />, '/report?measure=fte');
    await waitFor(() => expect(gridRows().map((row) => [row.group, row[String(Y)]])).toEqual([
      ['Category a', 2.5],
      ['Category b', 1.25],
      ['Category d', 0.5],
    ]));
    expect(chart.options.title.text).toContain('reports.measure.chartTitleFte');
    expect(chart.options.data.map((datum: any) => datum.value)).toEqual([2.5, 1.25, 0.5]);
  });

  it('Consolidation: the FTE total of the lines without a consolidation line', async () => {
    renderReport(<ConsolidationReport />, '/report?measure=fte');
    await waitFor(() => expect(gridRows().map((row) => row[String(Y)])).toEqual([4.25]));
    await waitFor(() => expect(note()).toContain('reports.measure.detachedSingle'));
  });

  it('Items with FTE: an amount report keeps the lines that declare FTE', async () => {
    renderReport(<TopOpexReport />, '/report?fte=with');
    await waitFor(() => expect(gridRows().map((row) => [row.name, row.value])).toEqual([
      ['Line d', 1000],
      ['Line a', 100],
      ['Line b', 20],
    ]));
    expect(screen.getByRole('combobox', { name: 'reports.filters.fteItems' }).textContent).toBe('reports.filters.fteItemsWith');
    expect(note()).toBeNull();
  });
});

it('All dimensions offer values for both natures from the unified request', async () => {
  axesState.list = [DEFAULT_AXIS, { ...NATURE, applies_to: 'capex' }];
  renderReport(<AnalyticsCategoryReport />, '/report?scope=all&axis=ax-nat');
  await waitFor(() => expect(gridRows().map((row) => row.group)).toContain('Hardware'));
  expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
  expect(post.mock.calls.every(([url]) => url === '/budget-lines/summary/aggregate')).toBe(true);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'reports.filters.excludeCategories' }), { key: 'ArrowDown' });
  await screen.findByRole('listbox');
  await waitFor(() => expect(get.mock.calls.some(([url, config]) => url === '/analytics-categories' && config?.params?.filters === JSON.stringify({ applies_to: { filterType: 'set', values: [null, 'opex', 'capex'] } }))).toBe(true));
});
