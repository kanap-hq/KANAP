import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../../components/design';
import { createAppTheme } from '../../../config/ThemeContext';
import CostsTab from './CostsTab';
import StatusChangeDialog from '../components/StatusChangeDialog';
import type { CostCause, ProjectBudget, RecordCosts } from './costsTypes';

type TimeCosts = RecordCosts;
const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
const patch = vi.hoisted(() => vi.fn());
const del = vi.hoisted(() => vi.fn());
vi.mock('../../../api', () => ({ default: { get, post, put, patch, delete: del } }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options && typeof options === 'object' ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
const rights = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => {
      const rank: Record<string, number> = { reader: 1, contributor: 2, member: 3, manager: 4, admin: 5 };
      return (rank[rights.current[resource]] ?? 0) >= (rank[level] ?? 9);
    },
  }),
}));

const YEAR = new Date().getFullYear();
const TYPES = [{ id: 'internal', name: 'Internal team', is_system: false }, { id: 'external', name: 'Contractors', is_system: false }];
const figures = (estimate: number, actual: number, atCompletion: number) => [{ year: YEAR, estimate, actual, at_completion: atCompletion }];
const days = (estimate: number, actual: number, atCompletion: number) => [{ year: YEAR, estimate_days: estimate, actual_days: actual, at_completion_days: atCompletion }];

/** The budget lines and entered costs of a record without any. */
const NO_LINES: Pick<TimeCosts, 'budget_column' | 'nature_dimension' | 'lines' | 'hidden_lines' | 'items' | 'natures'> = {
  budget_column: { key: 'planned', label: 'Budget' },
  nature_dimension: null,
  lines: [],
  hidden_lines: null,
  items: [],
  natures: [],
};

const NOT_FROZEN: ProjectBudget = { state: 'not_frozen', can_freeze: false };

const READER: TimeCosts = {
  ...NO_LINES,
  budget: NOT_FROZEN,
  view: 'reader',
  currency: 'EUR',
  years: [YEAR],
  employment_types: TYPES,
  time_totals: figures(10000, 2100, 9600),
  blocks: [
    { employment_type_id: 'internal', years: figures(6000, 900, 5400) },
    { employment_type_id: 'external', years: figures(4000, 1200, 4200) },
  ],
  totals: figures(10000, 2100, 9600),
  unvalued: days(10, 2.5, 10),
};

const person = (id: string, first: string, rate: number | null, origin: 'contributor' | 'employment_type' | 'none', row: [number, number, number, number, number, number], contributor: string | null = `c-${id}`) => ({
  user_id: id,
  first_name: first,
  last_name: 'Doe',
  contributor_id: contributor,
  contributor_ref: contributor ? (id === 'a' ? 'MEM-1' : id === 'b2' ? 'MEM-2' : 'MEM-3') : undefined,
  daily_rate: rate,
  rate_origin: origin,
  years: [{ year: YEAR, estimate: row[0], actual: row[1], at_completion: row[2], estimate_days: row[3], actual_days: row[4], at_completion_days: row[5] }],
});

const DETAILED: TimeCosts = {
  ...READER,
  view: 'detailed',
  blocks: [
    { employment_type_id: 'internal', years: figures(6000, 900, 5400), people: [person('a', 'Alice', 600, 'contributor', [6000, 900, 5400, 10, 1.5, 9]), person('c', 'Carol', 0, 'contributor', [0, 0, 0, 5, 1, 4.75])] },
    { employment_type_id: 'external', years: figures(4000, 1200, 4200), people: [person('b', 'Bob', 800, 'employment_type', [4000, 1200, 4200, 5, 1.5, 3.75])] },
  ],
  unassigned: days(2, 1, 2.5),
};

// The three persons without a cost: no contributor page (a), a page without contract type nor
// cost (b), a contract type without a cost (c).
const MISSING: TimeCosts = {
  ...READER,
  view: 'detailed',
  blocks: [
    { employment_type_id: 'external', years: figures(0, 0, 0), people: [person('c3', 'Cyril', null, 'none', [0, 0, 0, 4, 1, 4])] },
    { employment_type_id: null, years: figures(0, 0, 0), people: [person('a1', 'Anna', null, 'none', [0, 0, 0, 0, 1, 1], null), person('b2', 'Ben', null, 'none', [0, 0, 0, 2, 0, 2])] },
  ],
  totals: figures(0, 0, 0),
  unvalued: days(6, 2, 7),
  unassigned: days(0, 0, 0),
};

const REQUEST: TimeCosts = {
  ...NO_LINES,
  time_totals: figures(10000, 0, 0),
  view: 'detailed',
  currency: 'EUR',
  years: [YEAR],
  employment_types: TYPES,
  blocks: [{ employment_type_id: 'internal', years: figures(10000, 0, 0), efforts: [{ category: 'it', days: 15, amount: 7500, daily_rate: 500 }, { category: 'business', days: 5, amount: 2500, daily_rate: 500 }] }],
  totals: figures(10000, 0, 0),
  unvalued: days(0, 0, 0),
};

const BUDGET_COLUMNS = {
  labels: { planned: null, committed: null, forecast: null, actual: null, expected_landing: null },
  enabled: { planned: true, committed: true, forecast: false, actual: true, expected_landing: true },
  group_spread: { planned: true, committed: true, forecast: true, actual: true, expected_landing: true },
  default_column: 'planned',
};

function renderTab(kind: 'projects' | 'requests', answer: TimeCosts, client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), status = 'in_progress') {
  // The budget columns name the column read; every other read is the costs.
  get.mockImplementation(async (url: string) => (url === '/budget-columns' ? { data: BUDGET_COLUMNS } : { data: answer }));
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <CostsTab kind={kind} id="rec-1" status={status} />
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** The reads of the costs, the budget columns' aside. */
const costsReads = () => get.mock.calls.filter(([url]) => url !== '/budget-columns').length;

const rowOf = (text: string) => screen.getByText(text, { exact: false }).closest('tr') as HTMLElement;

describe('CostsTab', () => {
  beforeEach(() => {
    for (const mock of [get, post, put, patch, del]) mock.mockReset();
    for (const mock of [post, put, patch, del]) mock.mockResolvedValue({ data: {} });
    rights.current = { portfolio_settings: 'reader' };
  });

  it('shows a reader the amounts by contract type, the days not valued and the total, and no person', async () => {
    renderTab('projects', READER);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs', { params: { tz: expect.any(String) } });
    expect(within(rowOf('Internal team')).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Internal team', '6,000', '900', '5,400']);
    expect(within(rowOf('Contractors')).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Contractors', '4,000', '1,200', '4,200']);
    expect(rowOf('portfolio:workspace.costs.rows.unvalued').textContent).toContain('"value":"2.5"');
    expect(within(rowOf('portfolio:workspace.costs.rows.total')).getAllByRole('cell').slice(1).map((cell) => cell.textContent)).toEqual(['10,000', '2,100', '9,600']);
    expect(screen.getByRole('img', { name: 'portfolio:workspace.costs.rows.unvaluedHint' })).toBeInTheDocument();
    expect(screen.queryByText(/Alice|Bob|Carol|perDay/)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByTestId('WarningAmberOutlinedIcon')).toBeNull();
    // The whole project in the band: the actual and the cost at completion.
    expect(screen.getByText('2,100 EUR')).toBeInTheDocument();
    expect(screen.getByText('9,600 EUR')).toBeInTheDocument();
  });

  it('shows the detailed view each person with their days and daily cost, and who holds the days not valued', async () => {
    renderTab('projects', DETAILED);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    const alice = rowOf('Alice Doe');
    expect(alice).not.toHaveTextContent('rate.perDay');
    expect(within(alice).getAllByRole('cell').slice(2).map((cell) => cell.textContent)).toEqual(['6,000', '900', '5,400']);
    for (const name of ['Alice Doe', 'Bob Doe', 'Carol Doe']) fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByText(/rate.perDay .*"amount":"600"/)).toBeInTheDocument();
    expect(screen.getByText(/rate.perDay .*"amount":"800"/)).toBeInTheDocument();
    expect(screen.getByText('portfolio:workspace.costs.rate.zero')).toBeInTheDocument();
    expect(screen.getAllByText(/personDays/)).toHaveLength(3);
    // A cost of zero is a choice: no warning.
    expect(within(screen.getByRole('button', { name: 'Carol Doe' }).closest('tr')!).queryByTestId('WarningAmberOutlinedIcon')).toBeNull();
    expect(screen.getByRole('img', { name: /rows\.unvaluedWho .*Carol Doe, portfolio:workspace\.costs\.rows\.unassigned/ })).toBeInTheDocument();
  });

  it('marks a person without a cost with a warning alone, whose name and tooltip say what is missing', async () => {
    renderTab('projects', MISSING);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    const cases: Array<[string, string]> = [
      ['Anna Doe', 'portfolio:workspace.costs.rate.notContributorHint'],
      ['Ben Doe', 'portfolio:workspace.costs.rate.noTypeHint'],
      ['Cyril Doe', 'portfolio:workspace.costs.rate.typeWithoutCostHint {"type":"Contractors"}'],
    ];
    for (const [name, hint] of cases) {
      const row = rowOf(name);
      expect(row).not.toHaveTextContent('rate.none');
      const mark = within(row).getByRole('img', { name: hint });
      expect(mark).toHaveAttribute('data-testid', 'WarningAmberOutlinedIcon');
      expect(mark).toHaveAttribute('tabindex', '0');
      fireEvent.keyDown(document.body, { key: 'Tab' });
      act(() => mark.focus());
      expect(await screen.findByRole('tooltip')).toHaveTextContent(hint);
      act(() => mark.blur());
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    }
    expect(screen.queryByText(/rate\.(none|toSet|notContributor$)/)).toBeNull();
  });

  it('offers the right correction for unvalued days, within the reader’s access', async () => {
    rights.current = { portfolio_settings: 'member' };
    const { unmount } = renderTab('projects', MISSING);
    const expand = async () => fireEvent.click(await screen.findByRole('button', { name: /rows.unvalued$/ }));
    await expand();
    expect(screen.getByRole('link', { name: /addContributor/ })).toHaveAttribute('href', '/portfolio/contributors');
    expect(screen.getByRole('link', { name: 'Ben Doe' })).toHaveAttribute('href', '/portfolio/contributors/MEM-2');
    expect(screen.getByRole('link', { name: /employmentTypes/ })).toHaveAttribute('href', '/portfolio/settings/contract-types');
    expect(screen.getByText(/rate.noTypeHint/)).toBeInTheDocument();
    unmount();

    rights.current = {};
    const second = renderTab('projects', MISSING);
    await expand();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/rate.notContributorHint/)).toBeInTheDocument();
    second.unmount();

    renderTab('projects', DETAILED);
    await expand();
    expect(rowOf('rate.explicitZero').children[1]).toHaveTextContent('"value":"5"');
    expect(rowOf('rows.unassignedHint').children[1]).toHaveTextContent('"value":"2"');
    expect(screen.getByRole('link', { name: /labels.progress/ })).toHaveAttribute('href', '/effort');
  });

  it('offers a new line in another tab only on an empty list, not an empty search or a denied read', async () => {
    rights.current = { budget: 'manager', portfolio_costs: 'member' };
    const pick = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.add' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: /lines.link/ }));
    };
    const { unmount } = renderTab('projects', DETAILED);
    await screen.findByRole('table');
    get.mockResolvedValue({ data: { items: [] } });
    await pick();
    expect(await screen.findByText(/lines.noneAvailable/)).toBeInTheDocument();
    for (const nature of ['opex', 'capex']) {
      const link = screen.getByRole('link', { name: 'ops:budget.' + nature });
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('href', `/ops/budget/new?nature=${nature}&link=project-costs%3Arec-1`);
    }
    fireEvent.change(screen.getByPlaceholderText('common:selects.searchBudgetLines'), { target: { value: 'absent' } });
    expect(await screen.findByText(/filters.noResults/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /ops:budget/ })).toBeNull();
    unmount();
    renderTab('projects', DETAILED);
    await screen.findByRole('table');
    get.mockRejectedValue({ response: { status: 403 } });
    await pick();
    expect(await screen.findByRole('alert')).toHaveTextContent('lines.denied');
    expect(screen.queryByRole('link', { name: /ops:budget/ })).toBeNull();
  });

  it('warns before a first freeze only, including estimates without a rate', async () => {
    const show = (id?: string) => render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider theme={createAppTheme('light')}>
          <KanapDialogProvider>
            <StatusChangeDialog open currentStatus="on_hold" newStatus="in_progress" costProjectId={id}
              onConfirm={vi.fn()} onCancel={vi.fn()} />
          </KanapDialogProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    show().unmount();
    expect(get).not.toHaveBeenCalled();
    get.mockResolvedValueOnce({ data: READER });
    const first = show('rec-1');
    expect(await screen.findByText(/statusChange.freezeBudget/)).toHaveTextContent('statusChange.zeroDays');
    first.unmount();
    get.mockResolvedValueOnce({ data: { ...READER, budget: { state: 'frozen' } } });
    show('rec-2');
    await waitFor(() => expect(screen.getByRole('button', { name: /actions.confirm/ })).toBeEnabled());
    expect(screen.queryByText(/statusChange.freezeBudget/)).toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
    expect(post).not.toHaveBeenCalled();
  });

  it('opens a contributor page from the name, only for a person who has one and a reader who may open it', async () => {
    const { unmount } = renderTab('projects', { ...DETAILED, blocks: [...DETAILED.blocks, ...MISSING.blocks] });
    for (const name of ['Alice Doe', 'Ben Doe', 'Anna Doe']) fireEvent.click(await screen.findByRole('button', { name }));
    expect(await screen.findByRole('link', { name: 'Alice Doe' })).toHaveAttribute('href', '/portfolio/contributors/MEM-1');
    expect(screen.getByRole('link', { name: 'Ben Doe' })).toHaveAttribute('href', '/portfolio/contributors/MEM-2');
    // No contributor page: the name stays a text.
    expect(screen.queryByRole('link', { name: /Anna/ })).toBeNull();
    expect(rowOf('Anna Doe')).toBeInTheDocument();
    unmount();

    rights.current = {};
    renderTab('projects', DETAILED);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Alice Doe' }));
    expect(screen.queryByRole('link')).toBeNull();
    expect(rowOf('Alice Doe')).toBeInTheDocument();
  });

  it('shows a request its estimate only, its IT and business days at the daily cost for the detailed view', async () => {
    renderTab('requests', REQUEST);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/portfolio/requests/rec-1/costs', { params: { tz: expect.any(String) } });
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['portfolio:workspace.costs.columns.nature', 'portfolio:workspace.costs.figures.estimate']);
    expect(within(rowOf('effortTypes.it')).getAllByRole('cell').map((cell) => cell.textContent)[1]).toBe('7,500');
    expect(within(rowOf('effortTypes.business')).getAllByRole('cell').map((cell) => cell.textContent)[1]).toBe('2,500');
    expect(screen.queryByText('portfolio:workspace.costs.figures.actual')).toBeNull();
  });

  describe('with the app query defaults (30 s fresh, no refetch on focus)', () => {
    const appClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } });
    const LATER: TimeCosts = { ...READER, totals: figures(10000, 2100, 9900) };

    it('reads the costs again each time the tab opens, within the 30 seconds', async () => {
      const client = appClient();
      const { unmount } = renderTab('projects', READER, client);
      expect(await screen.findByText('9,600 EUR')).toBeInTheDocument();
      unmount();
      renderTab('projects', LATER, client);
      expect(await screen.findByText('9,900 EUR', undefined, { timeout: 2_000 })).toBeInTheDocument();
      expect(costsReads()).toBe(2);
    });

    it('reads the costs again when the window regains focus, the old amounts shown until the new ones come', async () => {
      renderTab('projects', READER, appClient());
      expect(await screen.findByText('9,600 EUR')).toBeInTheDocument();
      let answer: (value: { data: TimeCosts }) => void = () => {};
      get.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
      try {
        act(() => { focusManager.setFocused(false); });
        act(() => { focusManager.setFocused(true); });
        await waitFor(() => expect(costsReads()).toBe(2), { timeout: 2_000 });
        expect(screen.getByText('9,600 EUR')).toBeInTheDocument();
        await act(async () => { answer({ data: LATER }); });
        expect(await screen.findByText('9,900 EUR')).toBeInTheDocument();
      } finally {
        focusManager.setFocused(undefined);
      }
    });
  });

  it('says in one line that a request has no estimate yet', async () => {
    renderTab('requests', { ...REQUEST, blocks: [], totals: figures(0, 0, 0) });
    expect(await screen.findByText('portfolio:workspace.costs.emptyRequest')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('CostsTab: budget lines, covered members and entered costs', () => {
  const NATURES = { id: 'dim', name: 'Cost nature', values: [{ id: 'soft', name: 'Software', status: 'enabled' }, { id: 'serv', name: 'Services', status: 'enabled' }] };
  const lineYear = (lineAmount: number | null, share: { pct: number } | { amount: number } | null, pct: number | null, amount: number, fxMissing = false) => ({
    year: YEAR, line_amount: lineAmount, share, pct, amount, ...(fxMissing ? { fx_missing: true as const } : {}),
  });
  const LINES = [
    { id: 'l1', item_number: 3, nature: 'opex' as const, product_name: 'Workday licence', supplier_name: 'Workday Inc', source: 'link' as const, category_id: 'soft', years: [lineYear(200000, null, 100, 200000)] },
    { id: 'l2', item_number: 7, nature: 'opex' as const, product_name: 'IT staffing', supplier_name: null, source: 'link' as const, category_id: null, years: [lineYear(400000, { pct: 10 }, 10, 40000)] },
    { id: 'l3', item_number: 9, nature: 'capex' as const, product_name: 'Hosting', supplier_name: null, source: 'budget_file' as const, category_id: null, years: [lineYear(null, null, 100, 0, true)] },
  ];
  const WITH_LINES: TimeCosts = {
    ...READER,
    nature_dimension: NATURES,
    lines: LINES,
    hidden_lines: { count: 2, years: [{ year: YEAR, amount: 30000 }], fx_missing: false },
    items: [{ id: 'i1', label: 'Team training', category_id: 'serv', years: [{ year: YEAR, amount: 12000 }] }],
    natures: [
      { origin: 'lines', category_id: 'soft', years: [{ year: YEAR, amount: 200000 }] },
      { origin: 'lines', category_id: null, years: [{ year: YEAR, amount: 40000 }] },
      { origin: 'items', category_id: 'serv', years: [{ year: YEAR, amount: 12000 }] },
    ],
    totals: figures(292000, 2100, 291600),
  };
  const TEAM = [
    { user_id: 'a', first_name: 'Alice', last_name: 'Doe', employment_type_id: 'external' },
    { user_id: 'b', first_name: 'Bob', last_name: 'Doe', employment_type_id: 'internal' },
  ];
  const DETAILED_LINES: TimeCosts = {
    ...WITH_LINES,
    view: 'detailed',
    lines: LINES.map((line) => (line.source === 'link' ? { ...line, covered_user_ids: line.id === 'l1' ? ['a'] : [] } : line)),
    team: TEAM,
    blocks: [
      { employment_type_id: 'external', years: figures(0, 900, 900), people: [{ ...person('a', 'Alice', 600, 'contributor', [0, 900, 900, 0, 1.5, 1.5]), covered: true as const }] },
      { employment_type_id: 'internal', years: figures(0, 1200, 1200), people: [{ ...person('b', 'Bob', 800, 'employment_type', [0, 1200, 1200, 0, 1.5, 1.5]), covered: true as const, covered_by_hidden: true as const }] },
    ],
    unassigned: days(0, 0, 0),
  };
  const lineRow = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;
  const typeInto = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

  const comparison = {
    revision: 'r1', applied: false, can_apply: true, effort_type: 'it', effort_types: ['it'], mode: 'auto',
    planned_days: 9, logged_days: 3, funded_days: 14, target_days: 14, before_days: 30, after_days: 35,
    members: [
      { user_id: 'a', name: 'Alice Doe', before_days: 9, after_days: 14, remaining_delta_days: 3.5, before_pct: 30, after_pct: 40, logged_days: 3 },
      { user_id: 'b', name: 'Bob Doe', before_days: 21, after_days: 21, remaining_delta_days: 0, before_pct: 70, after_pct: 60, logged_days: 0 },
    ],
    years: [{ year: YEAR, share: { pct: 50 }, basis: 'once', purchased_days: 28, funded_days: 14, months: [] }],
    annual: [
      { year: YEAR - 1, planned: 5, actual: 0, funded: 8, options: null, amount: 7040 },
      { year: YEAR, planned: 4, actual: 3, funded: 6, options: { planned: 3520, actual: 2640, available: 6000 }, amount: 5280 },
    ],
    warnings: ['manual'], blockers: [], other_projects: [],
  };
  async function compare() {
    rights.current = { portfolio_costs: 'contributor', budget: 'reader' };
    renderTab('projects', DETAILED_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'BL-3' }));
    await within(screen.getByRole('dialog')).findByRole('columnheader', { name: 'days' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(within(screen.getByRole('dialog')).queryByText(/Bob Doe/)).toBeNull();
  }

  it('shows annual gaps and a single-person preview before changing the project total', async () => {
    post.mockResolvedValueOnce({ data: comparison }).mockResolvedValueOnce({ data: { ...comparison, applied: true } });
    await compare();
    const modal = within(screen.getByRole('dialog'));
    expect(modal.getByText('-8')).toBeInTheDocument();
    expect(modal.getByText('-11')).toBeInTheDocument();
    expect(modal.queryByRole('textbox')).toBeNull();
    fireEvent.click(modal.getByRole('button', { name: 'changeDays' }));
    expect(modal.getByText(/impact.*Alice Doe.*30.*35/)).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(modal.getByRole('button', { name: 'saveDays' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).toHaveBeenLastCalledWith('/portfolio/projects/rec-1/costs/lines/l1/effort/apply',
      { user_id: 'a', effort_type: 'it', target_days: 14, revision: 'r1' }, expect.anything());
  });

  it('shows an already aligned share without a false difference and keeps cents when changing basis', async () => {
    rights.current = { portfolio_costs: 'member', budget: 'reader' };
    post.mockResolvedValueOnce({ data: {
      ...comparison, years: [{ ...comparison.years[0], share: { amount: 6723.2 } }],
      annual: [{ ...comparison.annual[1], planned: 7.64, funded: 7.64, amount: 6723,
        options: { planned: 6723.2, actual: 2640, available: 8000 } }],
    } });
    renderTab('projects', DETAILED_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'BL-3' }));
    const modal = within(screen.getByRole('dialog'));
    fireEvent.click(await modal.findByRole('button', { name: 'changeShare' }));
    expect(modal.getByText('no_change')).toBeInTheDocument();
    expect(modal.getByRole('img', { name: 'onlyShare' })).toBeInTheDocument();
    expect(modal.getByRole('button', { name: 'saveShare' })).toBeDisabled();
    fireEvent.click(modal.getByRole('button', { name: /actual.*3/ }));
    expect(modal.getByText(/shareImpact.*6,723\.2.*2,640/)).toBeInTheDocument();
    expect(modal.getByRole('img', { name: 'onlyShare' })).toBeInTheDocument();
  });

  it('only confirms the selected year and basis, and refuses a price over the available amount', async () => {
    rights.current = { portfolio_costs: 'member', budget: 'reader' };
    post.mockResolvedValueOnce({ data: { ...comparison, annual: [{ ...comparison.annual[1],
      options: { planned: null, actual: 2640, available: 3000 } }] } }).mockResolvedValueOnce({ data: {} });
    renderTab('projects', DETAILED_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'BL-3' }));
    const modal = within(screen.getByRole('dialog'));
    fireEvent.click(await modal.findByRole('button', { name: 'changeShare' }));
    const save = modal.getByRole('button', { name: 'saveShare' });
    expect(save).toBeDisabled();
    expect(modal.getByText(/limit.*3,000/)).toBeInTheDocument();
    fireEvent.click(modal.getByRole('button', { name: /actual.*3/ }));
    expect(modal.getByText(/shareImpact.*5,280.*2,640/)).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).toHaveBeenLastCalledWith('/portfolio/projects/rec-1/costs/lines/l1/effort/align-budget',
      { user_id: 'a', year: YEAR, basis: 'actual', amount: 2640, revision: 'r1' }, expect.anything());
  });

  it('requires an explicit target on partial funding and a new preview after concurrent changes', async () => {
    post.mockResolvedValueOnce({ data: { ...comparison, target_days: null, can_apply: false, blockers: ['target_required'], warnings: ['partial'] } })
      .mockResolvedValueOnce({ data: comparison })
      .mockResolvedValueOnce({ data: { ...comparison, can_apply: false, blockers: ['stale'] } });
    await compare();
    fireEvent.click(screen.getByRole('button', { name: 'changeDays' }));
    const save = () => screen.getByRole('button', { name: 'saveDays' });
    expect(save()).toBeDisabled();
    expect(screen.getByRole('textbox')).toHaveValue('');
    typeInto(screen.getByRole('textbox'), '14');
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    expect(await screen.findByText('failed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'saveDays' })).toBeNull();
    expect(screen.getByRole('button', { name: 'refresh' })).toBeEnabled();
  });

  it('keeps the comparison read only when project editing is unavailable', async () => {
    post.mockResolvedValueOnce({ data: { ...comparison, can_apply: false, blockers: ['read_only'] } });
    await compare();
    expect(screen.queryByRole('button', { name: 'changeDays' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('shows a reader the lines with their share, the entered costs, the natures and the totals, and no write', async () => {
    rights.current = { portfolio_costs: 'reader', budget: 'reader' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(lineRow('IT staffing')).toHaveTextContent('40,000');
    expect(lineRow('Team training')).toHaveTextContent('Services');
    expect(lineRow('Team training')).toHaveTextContent('12,000');
    fireEvent.click(screen.getByRole('button', { name: 'BL-7' }));
    const detail = within(screen.getByRole('dialog'));
    expect(detail.getByRole('columnheader', { name: 'ops:operations.budgetColumns.budget' })).toBeInTheDocument();
    expect(detail.getByText(String(YEAR))).toBeInTheDocument();
    expect(detail.getByText(/10%/)).toBeInTheDocument();
    expect(detail.getByText('400,000')).toBeInTheDocument();
    expect(detail.getByText(/rows.unclassified/)).toBeInTheDocument();
    fireEvent.click(detail.getByRole('button', { name: 'buttons.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'BL-3' }));
    expect(screen.getByText(/Workday Inc.*Software/)).toBeInTheDocument();
    expect(screen.getByText(/breakdown.implicit/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'buttons.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    for (const label of ['lines.link', 'items.add']) expect(screen.queryByRole('button', { name: `portfolio:workspace.costs.${label}` })).toBeNull();
    expect(screen.queryByRole('button', { name: /lines\.edit|lines\.unlink|items\.edit|items\.delete/ })).toBeNull();
    // A reader of the costs sees no person: no covered member, no team.
    expect(screen.queryByText(/Alice|lines\.covers/)).toBeNull();
  });

  it('says beside a line that shows 0 that it has no amount in the years counted, on a project and on a request', async () => {
    const lines = [LINES[0], { ...LINES[1], years: [lineYear(null, null, null, 0)] }];
    const hint = `portfolio:workspace.costs.lines.noAmount {"years":"${YEAR}"}`;
    const { unmount } = renderTab('projects', { ...WITH_LINES, lines });
    const row = (await screen.findByText('IT staffing')).closest('tr')!;
    expect(within(row).getByRole('img', { name: hint })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: hint })).toHaveLength(1);
    unmount();
    renderTab('requests', { ...REQUEST, lines });
    expect(await screen.findByRole('img', { name: hint })).toBeInTheDocument();
  });

  it('puts the lines outside the reader\'s access on one row, with their amount and no name', async () => {
    rights.current = { portfolio_costs: 'reader' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    const rows = screen.getAllByText('portfolio:workspace.costs.rows.hiddenLines {"count":2}').map((cell) => cell.closest('tr') as HTMLElement);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('30,000');
    expect(rows[0]).not.toHaveTextContent(/BL-/);
  });

  it('combines other expenses and lets the reader fold the group independently', async () => {
    renderTab('projects', WITH_LINES);
    const group = await screen.findByRole('button', { name: /breakdown.expenses/ });
    expect(within(group.closest('tr')!).getAllByRole('cell').slice(1).map(cell => cell.textContent)).toEqual(['282,000', '—', '282,000']);
    fireEvent.click(group);
    expect(screen.queryByText('Team training')).toBeNull();
    expect(screen.queryByText('IT staffing')).toBeNull();
    expect(screen.getByText('Internal team')).toBeInTheDocument();
    expect(rowOf('rows.total')).toHaveTextContent('292,000');
    fireEvent.click(group);
    expect(screen.getByText('IT staffing')).toBeInTheDocument();
  });

  it('identifies direct costs when there is no nature dimension', async () => {
    renderTab('projects', { ...WITH_LINES, nature_dimension: null, hidden_lines: null });
    await screen.findByText('Workday licence');
    expect(lineRow('Team training')).toHaveTextContent('breakdown.direct');
    expect(screen.queryByText(/rows.unclassified/)).toBeNull();
  });

  it('counts hidden and visible line balances once using separate estimates and forecasts', async () => {
    renderTab('projects', {
      ...WITH_LINES,
      lines: LINES.map(line => line.id !== 'l1' ? line : { ...line,
        years: line.years.map(entry => ({ ...entry, counted: { estimate: 150000, at_completion: 170000 } })) }),
      hidden_lines: { count: 2, years: [{ year: YEAR, amount: 30000, counted: { estimate: 21000, at_completion: 25000 } }], fx_missing: false },
      totals: figures(233000, 2100, 256600),
    });
    await screen.findByText('Workday licence');
    const amounts = (label: string) => within(rowOf(label)).getAllByRole('cell').slice(-3).map(c => c.textContent);
    expect(amounts('Workday licence')).toEqual(['150,000', '—', '170,000']);
    expect(amounts('rows.hiddenLines')).toEqual(['21,000', '—', '25,000']);
    expect(amounts('breakdown.expenses')).toEqual(['223,000', '—', '247,000']);
  });

  it('opens a line from its reference and its name with a read of the budget, never the row outside the access', async () => {
    rights.current = { portfolio_costs: 'reader', budget: 'reader' };
    const { unmount } = renderTab('projects', WITH_LINES);
    expect(await screen.findByRole('link', { name: 'IT staffing' })).toHaveAttribute('href', '/ops/budget/BL-7');

    // A line the budget file attaches opens as well.
    expect(screen.getByRole('link', { name: 'Hosting' })).toHaveAttribute('href', '/ops/budget/BL-9');
    for (const node of screen.getAllByText('portfolio:workspace.costs.rows.hiddenLines {"count":2}')) {
      expect(within(node.closest('tr') as HTMLElement).queryByRole('link')).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: 'BL-7' }));
    expect(screen.getByRole('link', { name: /open.*BL-7/ })).toHaveAttribute('href', '/ops/budget/BL-7');
    unmount();

    // Opening the breakdown never grants access to the budget.
    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('IT staffing')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'BL-7' }));
    expect(screen.queryByRole('link', { name: /IT staffing|BL-7/ })).toBeNull();
  });

  it('shows no supplier when the answer has none, and a line of the budget file without a gesture', async () => {
    rights.current = { portfolio_costs: 'member', budget: 'reader' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('IT staffing')).toBeInTheDocument();
    expect(lineRow('IT staffing').textContent).not.toMatch(/·|null|—\s*$/);
    const fromFile = lineRow('Hosting');
    expect(within(fromFile).getByRole('img', { name: 'portfolio:workspace.costs.lines.fromBudgetFile' })).toBeInTheDocument();
    expect(within(fromFile).getByRole('img', { name: `portfolio:workspace.costs.lines.fxMissing {"year":${YEAR}}` })).toBeInTheDocument();
    expect(within(fromFile).queryByRole('button', { name: /lines.edit|lines.unlink/ })).toBeNull();
  });

  it('offers to link and unlink a line only with a read of the budget', async () => {
    rights.current = { portfolio_costs: 'member', budget: 'reader' };
    const { unmount } = renderTab('projects', WITH_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.add' }));
    const offer = await screen.findByRole('menuitem', { name: 'portfolio:workspace.costs.lines.link' });
    fireEvent.keyDown(offer, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    fireEvent.click(within(lineRow('IT staffing')).getByRole('button', { name: 'portfolio:workspace.costs.lines.unlink {"name":"IT staffing"}' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l2'));
    unmount();

    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('IT staffing')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.add' }));
    expect(screen.queryByRole('menuitem', { name: /lines.link/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.queryByRole('button', { name: /lines\.unlink/ })).toBeNull();
    // The share stays a gesture of the member of the costs.
    expect(within(lineRow('IT staffing')).getByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"IT staffing"}' })).toBeInTheDocument();
  });

  it('sends the share in percent, then in amount: the value entered last', async () => {
    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', WITH_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    const pct = within(dialog).getByRole('textbox', { name: `portfolio:workspace.costs.lineDialog.pctOf {"year":${YEAR}}` });
    const amount = within(dialog).getByRole('textbox', { name: `portfolio:workspace.costs.lineDialog.amountOf {"year":${YEAR},"currency":"EUR"}` });
    typeInto(pct, '40');
    // One recomputes the other.
    expect(amount).toHaveValue('80,000');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l1/shares', { year: YEAR, pct: 40 }, expect.anything()));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    put.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const again = await screen.findByRole('dialog');
    typeInto(within(again).getByRole('textbox', { name: /lineDialog\.pctOf/ }), '25');
    typeInto(within(again).getByRole('textbox', { name: /lineDialog\.amountOf/ }), '1 234');
    expect(within(again).getByRole('textbox', { name: /lineDialog\.pctOf/ })).toHaveValue('0.62');
    fireEvent.click(within(again).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l1/shares', { year: YEAR, amount: 1234 }, expect.anything()));
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('shows the percentage a year takes from an earlier one in its empty fields, and follows what is typed', async () => {
    rights.current = { portfolio_costs: 'member' };
    const [next, last] = [YEAR + 1, YEAR + 2];
    renderTab('projects', { ...WITH_LINES, lines: [{ ...LINES[0], years: [
      lineYear(10000, { pct: 5 }, 5, 500),
      { ...lineYear(12000, { pct: 5 }, 5, 600), year: next, share_from: YEAR },
      { ...lineYear(20000, { pct: 5 }, 5, 1000), year: last, share_from: YEAR },
    ] }] });
    fireEvent.click(await screen.findByRole('button', { name: /lines\.edit/ }));
    const dialog = within(await screen.findByRole('dialog'));
    const pct = (year: number) => dialog.getByRole('textbox', { name: `portfolio:workspace.costs.lineDialog.pctOf {"year":${year}}` });
    const amount = (year: number) => dialog.getByRole('textbox', { name: `portfolio:workspace.costs.lineDialog.amountOf {"year":${year},"currency":"EUR"}` });
    const hints = (from: number) => dialog.queryAllByLabelText(`portfolio:workspace.costs.lineDialog.carriedOver {"year":${from}}`).length;
    const taken = (year: number) => [pct(year).getAttribute('placeholder'), amount(year).getAttribute('placeholder')];
    expect(pct(YEAR)).toHaveValue('5');
    expect(pct(next)).toHaveValue('');
    expect([taken(next), taken(last), hints(YEAR)]).toEqual([['5', '600'], ['5', '1,000'], 2]);
    // An amount counts for its year only: the year after it keeps the percentage before it.
    typeInto(amount(next), '3000');
    expect([taken(last), hints(YEAR)]).toEqual([['5', '1,000'], 1]);
    typeInto(pct(next), '100');
    expect([taken(last), hints(next)]).toEqual([['100', '20,000'], 1]);
    // Emptied, the year takes the percentage before it again.
    typeInto(pct(next), '');
    expect([taken(next), taken(last)]).toEqual([['5', '600'], ['5', '1,000']]);
    // Nothing before it: the whole line.
    typeInto(pct(YEAR), '');
    expect([taken(YEAR), taken(next), hints(YEAR)]).toEqual([['100', '10,000'], ['100', '12,000'], 0]);
    typeInto(pct(YEAR), '20');
    fireEvent.click(dialog.getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put.mock.calls.map(([, body]) => body)).toEqual([{ year: next }, { year: YEAR, pct: 20 }]));
  });

  it('keeps the percentage of the later years when an amount replaces it, and saves the emptied years first', async () => {
    rights.current = { portfolio_costs: 'member' };
    const next = YEAR + 1;
    renderTab('projects', { ...WITH_LINES, lines: [{ ...LINES[0], years: [
      lineYear(10000, { pct: 5 }, 5, 500),
      { ...lineYear(12000, { pct: 100 }, 100, 12000), year: next },
    ] }] });
    fireEvent.click(await screen.findByRole('button', { name: /lines\.edit/ }));
    const dialog = within(await screen.findByRole('dialog'));
    const field = (name: string, year: number) => dialog.getByRole('textbox', { name: new RegExp(`lineDialog\\.${name} .*"year":${year}`) });
    typeInto(field('amountOf', YEAR), '3000');
    typeInto(field('pctOf', next), '');
    expect([field('pctOf', next).getAttribute('placeholder'), field('amountOf', next).getAttribute('placeholder')]).toEqual(['5', '600']);
    fireEvent.click(dialog.getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put.mock.calls.map(([, body]) => body)).toEqual([{ year: next }, { year: YEAR, amount: 3000 }]));
    expect(put.mock.calls[0][2]).toEqual({ params: { tz: expect.any(String) } });
  });

  it('marks a person covered by a line the reader reads with its reference, and one covered out of view without a name', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', DETAILED_LINES);
    await screen.findByText('Alice Doe');
    expect(rowOf('Alice Doe')).toHaveTextContent('BL-3');
    expect(rowOf('Bob Doe')).toHaveTextContent('rows.coveredByHidden');
    expect(rowOf('Bob Doe')).not.toHaveTextContent(/BL-/);
    expect(screen.queryByText('Workday licence')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'BL-3' }));
    expect(within(screen.getByRole('dialog')).getByText(/Alice Doe.*BL-3/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /lines\.edit/ })).toBeNull();
  });

  it('shows a single project row for an individual contract and its deductions across years', async () => {
    const next = YEAR + 1;
    const time = person('a', 'Alice', 880, 'contributor', [4321, 2640, 4730, 4.91, 3, 5.38]);
    time.years.push({ year: next, estimate: 343, actual: 0, at_completion: 3190, estimate_days: 0.39, actual_days: 0, at_completion_days: 3.63 });
    renderTab('projects', {
      ...DETAILED, years: [YEAR, next], unvalued: [], unassigned: [],
      blocks: [{ employment_type_id: 'external', years: time.years, people: [time] }],
      lines: [{ ...LINES[0], covered_user_ids: ['a'], years: [
        { ...lineYear(191840, { pct: 100 }, 100, 191840), counted: { estimate: 187176, at_completion: 183920 } },
        { ...lineYear(null, null, null, 0), year: next },
      ] }],
      totals: [...figures(191497, 2640, 188650), time.years[1]],
    });
    const row = await screen.findByRole('button', { name: 'Alice Doe' });
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(rowOf('Alice Doe')).toHaveTextContent('191,840');
    fireEvent.click(screen.getByRole('button', { name: String(YEAR) }));
    expect(rowOf('Alice Doe')).toHaveTextContent('191,497');
    expect(rowOf('Alice Doe')).toHaveTextContent('188,650');
    expect(screen.getAllByText('191,840 EUR')).toHaveLength(2);
    fireEvent.click(row);
    expect(rowOf('breakdown.included')).toHaveTextContent('4,321');
    expect(rowOf('breakdown.net')).toHaveTextContent('187,176');
    fireEvent.click(screen.getByRole('button', { name: 'BL-3' }));
    const modal = within(screen.getByRole('dialog'));
    expect(modal.getByText('4,664')).toBeInTheDocument();
    expect(modal.getByText('187,176')).toBeInTheDocument();
    expect(modal.queryByText('-4,664')).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  it('lets a member tick the team members a project\'s line covers, with their contract type', async () => {
    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', DETAILED_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    const alice = within(dialog).getByRole('checkbox', { name: /Alice Doe/ });
    expect(alice).toBeChecked();
    expect(within(dialog).getByText('Contractors')).toBeInTheDocument();
    fireEvent.click(alice);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Bob Doe/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l1/covered', { user_ids: ['b'], rate_rows: { b: null } }));
    // No share changed: none sent.
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('keeps the price of a row whole beside a long label, in the value and in the choices', async () => {
    rights.current = { portfolio_costs: 'member' };
    const long = 'Consultant SAP senior '.repeat(10).slice(0, 200);
    renderTab('projects', {
      ...DETAILED_LINES,
      lines: DETAILED_LINES.lines.map((line) => (line.id === 'l1'
        ? {
          ...line,
          covered_rate_rows: { a: { row_key: 'k1', label: long } },
          day_rates: [{ row_key: 'k1', position: 1, label: long, year: YEAR, daily_rate: 850 }],
        }
        : line)),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    const value = within(dialog).getByRole('combobox', { name: /Alice Doe/ });
    const check = (scope: HTMLElement) => {
      const label = within(scope).getByText(long.trim());
      const price = within(scope).getByText(/rate\.perDay/);
      // The label alone is clipped; the price is beside it, outside it, whole.
      expect(getComputedStyle(label).textOverflow).toBe('ellipsis');
      expect(label.contains(price)).toBe(false);
      expect(getComputedStyle(price).flexShrink).toBe('0');
      // The whole text stays in the DOM, for the accessible name and a screen reader.
      expect(scope.textContent).toContain(long.trim());
      expect(scope.textContent).toMatch(/rate\.perDay.*850/);
    };
    check(value);
    fireEvent.mouseDown(value);
    check((await screen.findAllByRole('option'))[1]);
  });

  it('offers each ticked member the rate of the profile or a row priced per day of the line, and sends the choices', async () => {
    rights.current = { portfolio_costs: 'member' };
    const rated = {
      ...DETAILED_LINES,
      lines: DETAILED_LINES.lines.map((line) => (line.id === 'l1'
        ? {
          ...line,
          covered_rate_rows: { a: { row_key: 'k1', label: 'Senior consultant' } },
          day_rates: [
            { row_key: 'k1', position: 1, label: 'Senior consultant', year: YEAR, daily_rate: 600 },
            { row_key: 'k3', position: 3, label: '', year: YEAR, daily_rate: 450 },
          ],
        }
        : { ...line, day_rates: [] })),
    };
    renderTab('projects', rated);
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    const aliceRate = within(dialog).getByRole('combobox', { name: 'portfolio:workspace.costs.lineDialog.rateOf {"name":"Alice Doe"}' });
    expect(aliceRate.textContent).toContain('Senior consultant');
    // Bob unticked: no list; ticked, the list opens on the profile's cost.
    expect(within(dialog).queryByRole('combobox', { name: /Bob Doe/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Bob Doe/ }));
    const bobRate = within(dialog).getByRole('combobox', { name: 'portfolio:workspace.costs.lineDialog.rateOf {"name":"Bob Doe"}' });
    expect(bobRate.textContent).toContain('portfolio:workspace.costs.lineDialog.cardRate');
    fireEvent.mouseDown(bobRate);
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'portfolio:workspace.costs.lineDialog.cardRate',
      expect.stringContaining('Senior consultant'),
      // A row without a label is named by its place.
      expect.stringMatching(/lineDialog\.rateRow .*position.*3/),
    ]);
    fireEvent.click(options[2]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l1/covered', {
      user_ids: ['a', 'b'], rate_rows: { a: { row_key: 'k1' }, b: { row_key: 'k3' } },
    }));
  });

  it('shows no rate list on a line without a row priced per day, and a choice whose row is gone by its label', async () => {
    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', {
      ...DETAILED_LINES,
      lines: DETAILED_LINES.lines.map((line) => (line.id === 'l1'
        ? { ...line, covered_user_ids: ['a', 'b'], covered_rate_rows: { b: { row_key: 'gone', label: 'Architect' } }, day_rates: [] }
        : line)),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('combobox', { name: /Alice Doe/ })).toBeNull();
    expect(within(dialog).getByRole('combobox', { name: /Bob Doe/ }).textContent).toContain('lineDialog.rateMissing {"label":"Architect"}');
  });

  it('forgets the row of a member unticked: ticked again, the member starts from the profile\'s cost', async () => {
    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', {
      ...DETAILED_LINES,
      lines: DETAILED_LINES.lines.map((line) => (line.id === 'l1'
        ? {
          ...line,
          covered_rate_rows: { a: { row_key: 'k1', label: 'Senior consultant' } },
          day_rates: [{ row_key: 'k1', position: 1, label: 'Senior consultant', year: YEAR, daily_rate: 600 }],
        }
        : line)),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    const alice = within(dialog).getByRole('checkbox', { name: /Alice Doe/ });
    fireEvent.click(alice);
    fireEvent.click(alice);
    expect(within(dialog).getByRole('combobox', { name: /Alice Doe/ }).textContent).toContain('lineDialog.cardRate');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l1/covered', { user_ids: ['a'], rate_rows: { a: null } }));
  });

  it('shows no rate nor warning for a person valued at a line out of view, and the exchange rate mark of a row without one', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', {
      ...DETAILED_LINES,
      blocks: DETAILED_LINES.blocks.map((block) => ({
        ...block,
        people: block.people?.map((entry) => (entry.user_id === 'b'
          ? { ...entry, daily_rate: null, rate_origin: 'none' as const }
          : { ...entry, daily_rate: null, rate_origin: 'line' as const, years: entry.years.map((y) => ({ ...y, actual: 0, fx_missing: true as const })) })),
      })),
    });
    await screen.findByText('Bob Doe');
    expect(within(rowOf('Bob Doe')).queryByRole('img')).toBeNull();
    expect(within(rowOf('Alice Doe')).getByRole('img', { name: /lines.fxMissing/ })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Bob Doe'));
    expect(screen.queryByText(/rate.perDay/)).toBeNull();
  });

  it('shows the rate of the year looked at', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', {
      ...DETAILED_LINES,
      blocks: DETAILED_LINES.blocks.map((block) => ({
        ...block,
        people: block.people?.map((entry) => (entry.user_id === 'a'
          ? { ...entry, daily_rate: 850, rate_origin: 'line' as const, years: entry.years.map((y) => ({ ...y, day_rate: 650, day_rate_origin: 'employment_type' as const })) }
          : entry)),
      })),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Alice Doe' }));
    expect(screen.getByText(/rate.perDay/)).toHaveTextContent('"amount":"650"');
    expect(screen.queryByText(/"amount":"850"/)).toBeNull();
  });

  it('says on a line that covers members valued on their own what it counts in the totals', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', {
      ...DETAILED_LINES,
      lines: DETAILED_LINES.lines.map((line) => (line.id === 'l1'
        ? { ...line, years: line.years.map((entry) => ({ ...entry, counted: { estimate: 2173, at_completion: 1353 } })) }
        : line)),
    });
    const toggle = await screen.findByRole('button', { name: 'Alice Doe' });
    expect(rowOf('Alice Doe')).toHaveTextContent('2,173');
    expect(rowOf('Alice Doe')).toHaveTextContent('2,253');
    fireEvent.click(toggle);
    expect(rowOf('breakdown.net')).toHaveTextContent('1,353');
    expect(rowOf('breakdown.included')).toHaveTextContent('900');
    fireEvent.click(screen.getByRole('button', { name: /breakdown.calculation/ }));
    const modal = within(screen.getByRole('dialog'));
    expect(modal.getByText('2,173')).toBeInTheDocument();
    expect(modal.getByText('197,827')).toBeInTheDocument();
  });

  it('warns on a person whose chosen row is not found this year', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', {
      ...DETAILED_LINES,
      blocks: DETAILED_LINES.blocks.map((block) => ({
        ...block,
        people: block.people?.map((entry) => (entry.user_id === 'a' ? { ...entry, years: entry.years.map(y => ({ ...y, day_rate: 730 })), rate_row_missing_years: [YEAR] } : entry)),
      })),
    });
    expect(await screen.findByRole('img', { name: /rowMissingHint .*730/ })).toBeInTheDocument();
  });

  it('has no covered member on a request', async () => {
    rights.current = { portfolio_costs: 'member' };
    renderTab('requests', { ...REQUEST, ...WITH_LINES, view: 'detailed', blocks: REQUEST.blocks });
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: /lineDialog\.pctOf/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).queryByText('portfolio:workspace.costs.lineDialog.covered')).toBeNull();
  });

  it('adds, changes and deletes an entered cost', async () => {
    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', WITH_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.add' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'portfolio:workspace.costs.items.add' }));
    let dialog = await screen.findByRole('dialog');
    typeInto(within(dialog).getByRole('textbox', { name: 'portfolio:workspace.costs.itemDialog.label' }), 'Licences');
    typeInto(within(dialog).getByRole('textbox', { name: `portfolio:workspace.costs.itemDialog.amountOf {"year":${YEAR}}` }), '500');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/items', { label: 'Licences', category_id: null, amounts: { [YEAR]: 500 } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(within(rowOf('Team training')).getByRole('button', { name: 'portfolio:workspace.costs.items.edit {"name":"Team training"}' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'portfolio:workspace.costs.itemDialog.label' })).toHaveValue('Team training');
    typeInto(within(dialog).getByRole('textbox', { name: /itemDialog\.amountOf/ }), '15000');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/items/i1', { label: 'Team training', category_id: 'serv', amounts: { [YEAR]: 15000 } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const reads = costsReads();
    fireEvent.click(within(rowOf('Team training')).getByRole('button', { name: 'portfolio:workspace.costs.items.delete {"name":"Team training"}' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/items/i1'));
    // Every write reads the costs again.
    await waitFor(() => expect(costsReads()).toBeGreaterThan(reads));
  });

  it('says a refusal in plain words', async () => {
    rights.current = { portfolio_costs: 'member' };
    put.mockRejectedValueOnce({ response: { status: 400, data: { code: 'COST_SHARE_INVALID', message: 'A share is ...' } } });
    renderTab('projects', WITH_LINES);
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const dialog = await screen.findByRole('dialog');
    typeInto(within(dialog).getByRole('textbox', { name: /lineDialog\.pctOf/ }), '40');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('COST_SHARE_INVALID');
  });
});

describe('CostsTab: the budget band of a project', () => {
  const cause = (identity: Record<string, unknown>, change: CostCause['change'], budget: number, atCompletion: number) => (
    { ...identity, change, budget, at_completion: atCompletion, amount: atCompletion - budget } as CostCause
  );
  const CAUSES: CostCause[] = [
    cause({ kind: 'item', item_id: 'i9', label: 'Licences' }, 'appeared', 0, 2500),
    cause({ kind: 'line', line_id: 'l9', item_number: 1, nature: 'opex', product_name: 'Line A' }, 'disappeared', 1000, 0),
    cause({ kind: 'time', employment_type_id: 'internal', employment_type_name: 'Internal' }, 'changed', 5000, 6000),
    cause({ kind: 'time', employment_type_id: 'gone', employment_type_name: 'Interns' }, 'changed', 1000, 1600),
  ];
  const frozen = (over: Partial<Extract<ProjectBudget, { state: 'frozen' }>> = {}): ProjectBudget => ({
    state: 'frozen',
    can_redo: false,
    incomplete: null,
    currency_changed: false,
    baseline: { kind: 'first', taken_at: '2026-04-14T09:00:00Z', taken_by: 'Ada Spec', currency: 'EUR', total: 18200 },
    variance: { budget: 18200, at_completion: 21300, amount: 3100, pct: 17.03, causes: CAUSES },
    ...over,
  });
  const band = () => screen.getByText('portfolio:workspace.costs.breakdown.baseline').closest('.kanap-effort-overview') as HTMLElement;
  const withBudget = (budget: ProjectBudget): TimeCosts => ({ ...READER, budget, totals: figures(10000, 2100, 21300) });

  it('shows the frozen budget, its photo in a tooltip, the variance and one link to its causes, and no gesture', async () => {
    renderTab('projects', withBudget(frozen()));
    expect(await screen.findByText('18,200 EUR')).toBeInTheDocument();
    expect(within(band()).getByRole('img', { name: /^portfolio:workspace\.costs\.budget\.photo \{"kind":"portfolio:workspace\.costs\.budget\.kinds\.first","date":"14 Apr 26","name":"Ada Spec"\}$/ })).toBeInTheDocument();
    expect(within(band()).getByText('+3,100 EUR (+17%)')).toHaveClass('kanap-variance-over');
    expect(within(band()).getByRole('button', { name: 'portfolio:workspace.costs.budget.causes {"total":4}' })).toBeInTheDocument();
    // No cause in the band itself.
    expect(band().textContent).not.toMatch(/Licences|Line A|Internal team|causeAppeared/);
    expect(within(band()).queryByRole('button', { name: /budget\.(freeze|redo)/ })).toBeNull();
  });

  it('opens every cause from the link, a contract type deleted since under its own name', async () => {
    renderTab('projects', withBudget(frozen()));
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.budget.causes {"total":4}' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['portfolio:workspace.costs.budget.causeAppeared {"name":"Licences"}', '0', '2,500', '+2,500'],
      ['portfolio:workspace.costs.budget.causeDisappeared {"name":"BL-1 Line A"}', '1,000', '0', '-1,000'],
      ['Internal team', '5,000', '6,000', '+1,000'],
      ['Interns', '1,000', '1,600', '+600'],
    ]);
  });

  it('groups only changes below 0.1% of their own budget, replacing the sums with their details on expansion', async () => {
    const causes = [
      CAUSES[0], // New cost.
      cause({ kind: 'time', employment_type_id: 'external' }, 'changed', 4000, 3997),
      cause({ kind: 'hidden_lines', count: 2 }, 'changed', 3000, 3002),
      cause({ kind: 'time', employment_type_id: 'internal' }, 'changed', 1000, 999), // Exactly 0.1%.
      cause({ kind: 'item', item_id: 'i8', label: 'Travel' }, 'changed', 0, 1),
    ];
    renderTab('projects', withBudget(frozen({ variance: { budget: 18200, at_completion: 20699, amount: 2499, pct: 13.73, causes } })));
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.budget.causes {"total":4}' }));
    const dialog = within(await screen.findByRole('dialog'));
    const other = dialog.getByRole('button', { name: 'portfolio:workspace.costs.budget.otherVariances {"total":2}', expanded: false });
    expect(dialog.getByText('Internal team')).toBeInTheDocument();
    expect(dialog.getByText('Travel')).toBeInTheDocument();
    expect(dialog.queryByText('Contractors')).toBeNull();
    expect(within(other.closest('tr')!).getAllByRole('cell').slice(1).map((cell) => cell.textContent)).toEqual(['7,000', '6,999', '-1']);
    fireEvent.click(other);
    expect(other).toHaveAttribute('aria-expanded', 'true');
    expect(dialog.queryByText('6,999')).toBeNull();
    expect(dialog.getByText('Contractors')).toBeInTheDocument();
    expect(dialog.getByText('portfolio:workspace.costs.rows.hiddenLines {"count":2}')).toBeInTheDocument();
    expect(dialog.getByText('-3')).toBeInTheDocument();
    expect(dialog.getByText('+2')).toBeInTheDocument();
    fireEvent.click(other);
    expect(dialog.queryByText('Contractors')).toBeNull();
  });

  it('keeps the details accessible when all causes are small and their changes cancel out', async () => {
    const causes = [
      cause({ kind: 'time', employment_type_id: 'internal' }, 'changed', 2000, 2001),
      cause({ kind: 'time', employment_type_id: 'external' }, 'changed', 2000, 1999),
    ];
    renderTab('projects', withBudget(frozen({ variance: { budget: 18200, at_completion: 18200, amount: 0, pct: 0, causes } })));
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.budget.causes {"total":1}' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('0')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: /otherVariances/ }));
    expect(dialog.getByText('+1')).toBeInTheDocument();
    expect(dialog.getByText('-1')).toBeInTheDocument();
  });

  it('names no person at the reader level: the time by contract type', async () => {
    renderTab('projects', withBudget(frozen({ variance: { budget: 18200, at_completion: 17200, amount: -1000, pct: -5.49, causes: [CAUSES[2], CAUSES[3]].map((one) => ({ ...one, amount: -one.amount })) } })));
    expect(await screen.findByText('-1,000 EUR (-5.5%)')).toHaveClass('kanap-variance-under');
    fireEvent.click(within(band()).getByRole('button', { name: 'portfolio:workspace.costs.budget.causes {"total":2}' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Internal team');
    expect(dialog.textContent).not.toMatch(/Alice|Bob|Carol|Doe/);
  });

  it('reads the lines outside the person\'s access as a count with their amount', async () => {
    renderTab('projects', withBudget(frozen({ variance: { budget: 18200, at_completion: 18800, amount: 600, pct: 3.3, causes: [cause({ kind: 'hidden_lines', count: 2 }, 'changed', 3000, 3600)] } })));
    // One cause: the link already opens the window.
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.budget.causes {"total":1}' }));
    const row = within(await screen.findByRole('dialog')).getByText('portfolio:workspace.costs.rows.hiddenLines {"count":2}').closest('tr') as HTMLElement;
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['portfolio:workspace.costs.rows.hiddenLines {"count":2}', '3,000', '3,600', '+600']);
    expect(row.textContent).not.toMatch(/BL-/);
  });

  it('names a person deleted since "Deleted person"', async () => {
    const gone = cause({ kind: 'person', user_id: 'u9', first_name: null, last_name: null, gone: true, employment_type_id: 'internal' }, 'disappeared', 800, 0);
    renderTab('projects', { ...withBudget(frozen({ variance: { budget: 18200, at_completion: 17400, amount: -800, pct: -4.4, causes: [gone] } })), view: 'detailed' });
    fireEvent.click(await screen.findByRole('button', { name: /budget\.causes/ }));
    expect(await screen.findByText('portfolio:workspace.costs.budget.causeDisappeared {"name":"portfolio:workspace.costs.budget.deletedPerson"}')).toBeInTheDocument();
  });

  it('marks an incomplete budget with a warning whose tooltip gives each reason', async () => {
    const { unmount } = renderTab('projects', withBudget(frozen({ incomplete: { fx_missing: true, unrated_days: 4.5 } })));
    expect(await screen.findByText('18,200 EUR')).toBeInTheDocument();
    const mark = within(band()).getByRole('img', { name: 'portfolio:workspace.costs.budget.incompleteFx portfolio:workspace.costs.budget.incompleteDays {"days":"4.5"}' });
    expect(mark).toHaveAttribute('data-testid', 'WarningAmberOutlinedIcon');
    unmount();
    renderTab('projects', withBudget(frozen()));
    expect(await screen.findByText('18,200 EUR')).toBeInTheDocument();
    expect(within(band()).queryByTestId('WarningAmberOutlinedIcon')).toBeNull();
  });

  it('keeps the budget in its own currency and shows no variance once the reporting currency changed', async () => {
    renderTab('projects', withBudget(frozen({ currency_changed: true, variance: null, baseline: { kind: 'manual', taken_at: '2026-04-14T09:00:00Z', taken_by: null, currency: 'USD', total: 18200 } })));
    expect(await screen.findByText('18,200 USD')).toBeInTheDocument();
    expect(within(band()).getByRole('img', { name: 'portfolio:workspace.costs.budget.currencyChanged' })).toBeInTheDocument();
    expect(within(band()).getByRole('img', { name: /budget\.photoNoName .*kinds\.manual/ })).toBeInTheDocument();
    expect(within(band()).queryByText(/^[+-]\d/)).toBeNull();
  });

  it('shows the estimate "(not frozen)" with why in a tooltip, the gesture for a member on a project under way, no variance', async () => {
    const notFrozenBand = async (status: string, canFreeze: boolean) => {
      const view = renderTab('projects', withBudget({ state: 'not_frozen', can_freeze: canFreeze }), undefined, status);
      expect(await screen.findByText('10,000 EUR')).toBeInTheDocument();
      expect(within(band()).getByText('portfolio:workspace.costs.budget.notFrozenMark')).toBeInTheDocument();
      expect(within(band()).queryByText('portfolio:workspace.costs.breakdown.variance')).toBeNull();
      const why = within(band()).getByRole('img', { name: /budget\.notFrozenWhy\./ }).getAttribute('aria-label');
      const button = !!within(band()).queryByRole('button', { name: 'portfolio:workspace.costs.budget.freeze' });
      view.unmount();
      return [why, button];
    };
    expect(await notFrozenBand('planned', false)).toEqual(['portfolio:workspace.costs.budget.notFrozenWhy.notStarted', false]);
    expect(await notFrozenBand('in_progress', true)).toEqual(['portfolio:workspace.costs.budget.notFrozenWhy.startedCanFreeze', true]);
    expect(await notFrozenBand('on_hold', false)).toEqual(['portfolio:workspace.costs.budget.notFrozenWhy.started', false]);
    expect(await notFrozenBand('done', false)).toEqual(['portfolio:workspace.costs.budget.notFrozenWhy.ended', false]);
  });

  it('freezes the budget at once, and reads the costs and the History again', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderTab('projects', withBudget({ state: 'not_frozen', can_freeze: true }), client);
    expect(await screen.findByText('portfolio:workspace.costs.budget.notFrozenMark')).toBeInTheDocument();
    const reads = costsReads();
    fireEvent.click(screen.getByRole('button', { name: 'portfolio:workspace.costs.budget.freeze' }));
    // No confirmation: nothing is lost.
    await waitFor(() => expect(post).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/baseline'));
    await waitFor(() => expect(costsReads()).toBeGreaterThan(reads));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['record-history', 'portfolio_projects', 'rec-1'] });
  });

  it('says a refusal of the gesture by its sentence', async () => {
    post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'COST_BASELINE_EXISTS', message: 'The budget of this project is already frozen.' } } });
    renderTab('projects', withBudget({ state: 'not_frozen', can_freeze: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.budget.freeze' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('COST_BASELINE_EXISTS');
  });

  it('takes the budget again after a short confirmation, which Escape closes as Cancel', async () => {
    renderTab('projects', withBudget(frozen({ can_redo: true })));
    const redo = await screen.findByRole('button', { name: 'portfolio:workspace.costs.budget.redo' });
    fireEvent.click(redo);
    let dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('portfolio:workspace.costs.budget.redoBody');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).not.toHaveBeenCalled();

    fireEvent.click(redo);
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'portfolio:workspace.costs.budget.redoConfirm' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/baseline/redo'));
  });

  it('leaves a request\'s band as it was: its estimate, no budget', async () => {
    renderTab('requests', { ...REQUEST, budget: frozen() });
    expect(await screen.findByText('10,000 EUR')).toBeInTheDocument();
    expect(screen.queryByText('portfolio:workspace.costs.breakdown.baseline')).toBeNull();
    expect(screen.queryByText('18,200 EUR')).toBeNull();
  });
});
