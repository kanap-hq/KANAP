import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('react-i18next', () => {
  const t = (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key);
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const readable: Record<string, boolean> = { budget: true };
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string) => readable[resource] ?? true }),
}));
vi.mock('../../hooks/useBudgetColumns', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useBudgetColumns')>();
  const state = await import('./budgetColumnsTestState');
  return { ...actual, useBudgetColumns: () => state.mockedBudgetColumns(actual.resolveBudgetColumns) };
});
// The report filter bar reads the dimensions: one here, the analytics report groups on it.
vi.mock('../../hooks/useAnalyticsAxes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks/useAnalyticsAxes')>();
  return { ...actual, useAnalyticsAxes: () => actual.buildAnalyticsAxes([
    { id: 'ax-pool', code: 'cost_pool', name: 'Cost pool', description: null, sort_order: 0, applies_to: null, required: false, status: 'enabled', disabled_at: null },
  ]) };
});
// The real ReportLayout module is loaded for its filter helpers; its locale hook would load i18n.
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../components/reports/ReportLayout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/reports/ReportLayout')>()),
  default: ({ title, subtitle, filters, children }: { title: string; subtitle?: React.ReactNode; filters?: React.ReactNode; children?: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      <p data-testid="subtitle">{subtitle}</p>
      <div data-testid="filters">{filters}</div>
      {children}
    </div>
  ),
}));
vi.mock('../../components/reports/ChartCard', () => ({
  default: React.forwardRef(({ options }: { options: { title?: { text?: string } } }, _ref) => (
    <div data-testid="chart-title">{options?.title?.text}</div>
  )),
}));
vi.mock('../../components/reports/ReportGrid', () => ({
  default: ({ rowData }: { rowData: Array<{ id?: string; name?: string; group?: string }> }) => (
    <ul data-testid="grid">{rowData.map((r, i) => <li key={r.id ?? i}>{r.name ?? r.group}</li>)}</ul>
  ),
}));

import api from '../../api';
import { budgetRoute, fakeAggregate, fakeFilterValues } from '../../test/fakeBudgetAggregate';
import { setBudgetColumns } from './budgetColumnsTestState';
import TopOpexReport from './TopOpexReport';
import OpexDeltaReport from './OpexDeltaReport';
import ConsolidationReport from './ConsolidationReport';
import AnalyticsCategoryReport from './AnalyticsCategoryReport';
import ComparisonReport from './ComparisonReport';
import BudgetColumnsCompareReport from './BudgetColumnsCompareReport';

const get = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
const OPEX_AGGREGATE = '/spend-items/summary/aggregate';
const ALL_AGGREGATE = '/budget-lines/summary/aggregate';
const CAPEX_AGGREGATE = '/budget-lines/summary/aggregate?nature=capex';
const Y = new Date().getFullYear();

/** A year slot whose reporting block also carries the currency and rate keys the summary sends. */
function slot(year: number, budget: number) {
  const columns = { budget, revision: 0, forecast: 0, follow_up: 0, landing: 0 };
  return {
    year,
    totals: columns,
    reporting: { ...columns, currency: 'X', reporting_currency: 'X', fx_rate: 1, fx_source: 'manual', fx_rate_set_id: null },
  };
}

const opexRows = [
  { id: 'o1', product_name: 'Opex line', account_display: '1 - Account', versions: { yMinus1: slot(Y - 1, 100), y: slot(Y, 150) } },
];
const capexRows = [
  { id: 'c1', description: 'Capex growth', account_display: '1 - Account', versions: { yMinus1: slot(Y - 1, 50), y: slot(Y, 300) } },
  { id: 'c2', description: 'Capex cut', versions: { yMinus1: slot(Y - 1, 400), y: slot(Y, 100) } },
];

const allRows = [...opexRows, ...capexRows.map((row, i) => ({ ...row, product_name: row.description, item_number: 119 + i }))];

function renderReport(element: React.ReactElement, path = '/report?scope=opex') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const calledUrls = () => [...get.mock.calls, ...post.mock.calls].map(([url, arg]) => budgetRoute(url as string, arg));

beforeEach(() => {
  setBudgetColumns();
  readable.budget = true;
  get.mockReset();
  get.mockImplementation(async (path: string, config?: { params?: Record<string, string> }) => {
    const url = budgetRoute(path, config);
    const fields = String(config?.params?.fields ?? '').split(',');
    if (url === '/budget-lines/summary/filter-values') return { data: fakeFilterValues(allRows, fields) };
    if (url === '/spend-items/summary/filter-values') return { data: fakeFilterValues(opexRows, fields) };
    if (url === '/budget-lines/summary/filter-values?nature=capex') return { data: fakeFilterValues(capexRows, fields) };
    return { data: { items: [], total: 0 } };
  });
  post.mockReset();
  post.mockImplementation(async (path: string, body: any) => {
    const url = budgetRoute(path, body);
    if (url === ALL_AGGREGATE) return { data: fakeAggregate(allRows, body) };
    if (url === OPEX_AGGREGATE) return { data: fakeAggregate(opexRows, body) };
    if (url === CAPEX_AGGREGATE) return { data: fakeAggregate(capexRows, body) };
    throw new Error(`unexpected POST ${url}`);
  });
});

describe('Top items report', () => {
  it('opens on OPEX and switches to CAPEX: CAPEX data, names from the description, type in the titles', async () => {
    renderReport(<TopOpexReport />);
    expect(await screen.findByText('Opex line')).toBeInTheDocument();
    expect(calledUrls()).not.toContain(CAPEX_AGGREGATE);

    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));

    expect(await screen.findByText('Capex growth')).toBeInTheDocument();
    expect(within(screen.getByTestId('grid')).getByText('Capex cut')).toBeInTheDocument();
    expect(calledUrls()).toContain(CAPEX_AGGREGATE);
    // The title stands alone; the chart title names the type.
    expect(screen.getByTestId('subtitle').textContent).toBe('');
    expect(screen.getByTestId('chart-title').textContent).toContain('"type":"operations.scope.capex"');
  });

  it('on All asks the sentences written for both types', async () => {
    renderReport(<TopOpexReport />, '/report?scope=all');
    expect(await screen.findByText('Opex line')).toBeInTheDocument();
    expect(screen.getByTestId('chart-title').textContent).toContain('"context":"all"');
  });

  it('opens on CAPEX from ?scope=capex', async () => {
    renderReport(<TopOpexReport />, '/report?scope=capex');
    expect(await screen.findByText('Capex growth')).toBeInTheDocument();
    expect(calledUrls()).not.toContain(OPEX_AGGREGATE);
    expect(screen.getByRole('tab', { name: 'operations.scope.capex' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Top increase / decrease report', () => {
  it('offers only the shown budget columns in the metric pickers, fixed order, no currency or rate keys', async () => {
    renderReport(<OpexDeltaReport />);
    await waitFor(() => expect(screen.getByTestId('grid').textContent).toContain('Opex line'));

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'reports.filters.sourceMetric' }));
    const options = within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual([
      'ops:operations.budgetColumns.budget',
      'ops:operations.budgetColumns.revision',
      'ops:operations.budgetColumns.followUp',
      'ops:operations.budgetColumns.landing',
    ]);
  });

  it('on CAPEX lists the CAPEX increases by description with the type in the titles', async () => {
    renderReport(<OpexDeltaReport />, '/report?scope=capex');
    await waitFor(() => expect(screen.getByTestId('grid').textContent).toContain('Capex growth'));
    expect(screen.getByTestId('grid').textContent).not.toContain('Capex cut');
    expect(calledUrls()).not.toContain(OPEX_AGGREGATE);
    expect(screen.getByTestId('chart-title').textContent).toContain('"type":"operations.scope.capex"');

    fireEvent.click(screen.getByRole('tab', { name: 'reports.opexDelta.decreases' }));
    await waitFor(() => expect(screen.getByTestId('grid').textContent).toContain('Capex cut'));
    expect(screen.getByTestId('grid').textContent).not.toContain('Capex growth');
  });
});

describe('Ranking totals', () => {
  /** The CAPEX list answers these lines instead of the usual ones. */
  function serveCapex(rows: typeof capexRows) {
    post.mockImplementation(async (path: string, body: any) => {
      expect(budgetRoute(path, body)).toBe(CAPEX_AGGREGATE);
      return { data: fakeAggregate(rows, body) };
    });
  }
  const cut = capexRows[1];

  it('Top lines: the total and its share show under a ranking with lines', async () => {
    renderReport(<TopOpexReport />, '/report?scope=capex');
    expect(await screen.findByText('Capex growth')).toBeInTheDocument();
    const total = screen.getByText('reports.topOpex.topTotal {"count":2}');
    expect(total.parentElement).toHaveTextContent('reports.topOpex.ofFilteredMetric {"pct":100}');
  });

  it('Top lines: no total under an empty ranking', async () => {
    serveCapex([]);
    renderReport(<TopOpexReport />, '/report?scope=capex');
    expect(await screen.findByTestId('grid')).toBeEmptyDOMElement();
    expect(screen.queryByText(/reports\.topOpex\.topTotal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^reports\.topOpex\.totalMetric/)).not.toBeInTheDocument();
  });

  it('Top increase / decrease: the total and its two sides show under a ranking with lines', async () => {
    renderReport(<OpexDeltaReport />, '/report?scope=capex');
    const total = await screen.findByText('reports.opexDelta.topTotalIncrease {"count":1}');
    expect(total.parentElement).toHaveTextContent('reports.opexDelta.sourceDestinationTotals {"source":"50","destination":"300"}');
    expect(screen.getByText('reports.opexDelta.grossIncrease').parentElement).toHaveTextContent('100');
  });

  it('Top increase / decrease: no total under an empty ranking, the totals of all the lines stay', async () => {
    // The only line goes down: nothing ranks among the increases.
    serveCapex([cut]);
    renderReport(<OpexDeltaReport />, '/report?scope=capex');
    const net = await screen.findByText('-300');
    expect(net).toBeInTheDocument();
    expect(screen.getByTestId('grid')).toBeEmptyDOMElement();
    expect(screen.queryByText(/reports\.opexDelta\.topTotal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/reports\.opexDelta\.sourceDestinationTotals/)).not.toBeInTheDocument();
    expect(screen.getByText('reports.opexDelta.grossIncrease')).toBeInTheDocument();
  });

  it('Top increase / decrease: both directions keep their total with decreases and no increase', async () => {
    serveCapex([cut]);
    renderReport(<OpexDeltaReport />, '/report?scope=capex');
    fireEvent.click(await screen.findByRole('tab', { name: 'reports.opexDelta.both' }));
    expect(await screen.findByText('reports.opexDelta.topSelectionTotals {"inc":0,"dec":1}')).toBeInTheDocument();
  });
});

describe.each([
  ['Consolidation', ConsolidationReport],
  ['Analytics', AnalyticsCategoryReport],
])('%s report', (_name, Report) => {
  it('switches to CAPEX data with the type in the chart title', async () => {
    renderReport(<Report />);
    await waitFor(() => expect(calledUrls()).toContain(OPEX_AGGREGATE));
    expect(screen.getByTestId('chart-title').textContent).toContain('"type":"operations.scope.opex"');

    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));

    await waitFor(() => expect(calledUrls()).toContain(CAPEX_AGGREGATE));
    await waitFor(() => expect(screen.getByTestId('chart-title').textContent).toContain('"type":"operations.scope.capex"'));
  });

  it('opens on CAPEX from ?scope=capex', async () => {
    renderReport(<Report />, '/report?scope=capex');
    await waitFor(() => expect(calledUrls()).toContain(CAPEX_AGGREGATE));
    expect(calledUrls()).not.toContain(OPEX_AGGREGATE);
  });
});

describe('Report type from the address', () => {
  it('falls back to All when ?scope=capex is asked without the budget right', async () => {
    readable.budget = false;
    renderReport(<TopOpexReport />, '/report?scope=capex');
    expect(await screen.findByText('Opex line')).toBeInTheDocument();
    expect(calledUrls()).not.toContain(CAPEX_AGGREGATE);
    expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'operations.scope.capex' })).toBeDisabled();
  });

  it('falls back to the default type for an unknown ?scope=', async () => {
    renderReport(<OpexDeltaReport />, '/report?scope=assets');
    await waitFor(() => expect(screen.getByTestId('grid').textContent).toContain('Opex line'));
    expect(calledUrls()).not.toContain(CAPEX_AGGREGATE);
    expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe.each([
  ['Top items', TopOpexReport],
  ['Top increase / decrease', OpexDeltaReport],
])('%s exclusions', (_name, Report) => {
  async function exclude(label: string, option: string) {
    const input = screen.getByRole('combobox', { name: label });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: option }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
  }
  const field = (label: string) => screen.getByRole('combobox', { name: label }).textContent;

  it('drops the item and account exclusions when the type changes', async () => {
    renderReport(<Report />);
    await waitFor(() => expect(screen.getByTestId('grid').textContent).toContain('Opex line'));
    await exclude('reports.filters.excludeItems', 'Opex line');
    await exclude('reports.filters.excludeAccounts', '1 - Account');
    expect(field('reports.filters.excludeItems')).toBe('Opex line');
    expect(field('reports.filters.excludeAccounts')).toBe('1 - Account');

    fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));

    await waitFor(() => expect(screen.getByTestId('grid').textContent).toContain('Capex growth'));
    expect(field('reports.filters.excludeItems')).toBe('reports.filters.excludeItemsPlaceholder');
    expect(field('reports.filters.excludeAccounts')).toBe('reports.filters.excludeAccountsPlaceholder');
  });
});

describe.each([
  ['Top items', TopOpexReport],
  ['Variation', OpexDeltaReport],
  ['Consolidation', ConsolidationReport],
  ['Dimensions', AnalyticsCategoryReport],
])('%s unified scope', (_name, Report) => {
  it('defaults to All and reads the unified server aggregate without calling either alias', async () => {
    renderReport(<Report />, '/report');
    await waitFor(() => expect(calledUrls()).toContain(ALL_AGGREGATE));
    expect(screen.getAllByRole('tab').slice(0, 3).map((tab) => tab.textContent))
      .toEqual(['operations.scope.all', 'operations.scope.opex', 'operations.scope.capex']);
    expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
    expect(calledUrls()).not.toContain(OPEX_AGGREGATE);
    expect(calledUrls()).not.toContain(CAPEX_AGGREGATE);
    await waitFor(() => expect(post.mock.calls.filter(([, body]) => body.spec.measures.length > 0)).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('chart-title').textContent).toContain('"type":"operations.scope.all"'));
  });
});

it('All top items use native CAPEX titles and mixed account options', async () => {
  renderReport(<TopOpexReport />, '/report?scope=all');
  expect(await screen.findByText('Capex growth')).toBeInTheDocument();
  expect(within(screen.getByTestId('grid')).getByText('Opex line')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'reports.filters.excludeAccounts' }), { key: 'ArrowDown' });
  expect(await screen.findByRole('option', { name: '1 - Account' })).toBeInTheDocument();
  expect(calledUrls()).toContain('/budget-lines/summary/filter-values');
  expect(calledUrls().filter((url) => url.includes('/summary'))).toEqual(expect.arrayContaining([ALL_AGGREGATE]));
  expect(calledUrls()).not.toContain(OPEX_AGGREGATE);
  expect(calledUrls()).not.toContain(CAPEX_AGGREGATE);
});

it('Comparison defaults to All and switches its aggregate to CAPEX', async () => {
  renderReport(<ComparisonReport />, '/report');
  await waitFor(() => expect(calledUrls()).toContain(ALL_AGGREGATE));
  expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
  expect(calledUrls()).not.toContain(OPEX_AGGREGATE);
  expect(calledUrls()).not.toContain(CAPEX_AGGREGATE);
  fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
  await waitFor(() => expect(calledUrls()).toContain(CAPEX_AGGREGATE));
});

it('Comparison sends the columns ticked, read as text, and falls back on the default column', async () => {
  renderReport(<ComparisonReport />, '/report');
  await waitFor(() => expect(calledUrls()).toContain(ALL_AGGREGATE));
  /** The columns of the last trend request: its measures are `<column>_<year>`. */
  const columns = () => {
    const bodies = post.mock.calls.filter(([url, body]) => url === ALL_AGGREGATE && (body as any).spec.groupBy.length === 0);
    const measures = (bodies[bodies.length - 1][1] as any).spec.measures as Array<{ id: string }>;
    return Array.from(new Set(measures.map((measure) => measure.id.replace(/_\d+$/, ''))));
  };
  const field = () => screen.getByRole('combobox', { name: 'reports.filters.metrics', hidden: true });
  const before = columns();
  expect(before.length).toBeGreaterThan(0);
  expect(document.querySelector('.MuiChip-root')).toBeNull();

  fireEvent.mouseDown(field());
  const listbox = screen.getByRole('listbox');
  const unticked = within(listbox).getAllByRole('option').find((option) => option.getAttribute('aria-selected') === 'false')!;
  fireEvent.click(unticked);
  await waitFor(() => expect(columns().length).toBe(before.length + 1));
  // Every column unticked: the report falls back on the default column.
  within(screen.getByRole('listbox')).getAllByRole('option')
    .filter((option) => option.getAttribute('aria-selected') === 'true')
    .forEach((option) => fireEvent.click(option));
  await waitFor(() => expect(columns()).toHaveLength(1));
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
  expect(field().textContent).not.toBe('');
});

it('Compared columns default to All and switch their aggregate to CAPEX with the type tabs', async () => {
  renderReport(<BudgetColumnsCompareReport />, '/report');
  await waitFor(() => expect(calledUrls()).toContain(ALL_AGGREGATE));
  expect(screen.getAllByRole('tab').slice(0, 3).map((tab) => tab.textContent))
    .toEqual(['operations.scope.all', 'operations.scope.opex', 'operations.scope.capex']);
  expect(screen.getByRole('tab', { name: 'operations.scope.all' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.capex' }));
  await waitFor(() => expect(calledUrls()).toContain(CAPEX_AGGREGATE));
  expect(screen.getByRole('tab', { name: 'operations.scope.capex' })).toHaveAttribute('aria-selected', 'true');
});

it('Compared columns keep the type in the address', async () => {
  let search = '';
  function LocationProbe() {
    search = useLocation().search;
    return null;
  }
  renderReport(<><BudgetColumnsCompareReport /><LocationProbe /></>, '/report?scope=capex');
  await waitFor(() => expect(calledUrls()).toContain(CAPEX_AGGREGATE));
  expect(calledUrls()).not.toContain(ALL_AGGREGATE);
  expect(screen.getByRole('tab', { name: 'operations.scope.capex' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: 'operations.scope.opex' }));
  await waitFor(() => expect(new URLSearchParams(search).get('scope')).toBe('opex'));
});
