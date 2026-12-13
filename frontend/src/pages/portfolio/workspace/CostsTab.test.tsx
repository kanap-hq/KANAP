import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../../components/design';
import { createAppTheme } from '../../../config/ThemeContext';
import CostsTab from './CostsTab';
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
      const rank: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };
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
    // The daily cost sits inside the person's line (its quotes escaped by the test's t).
    expect(alice.textContent).toMatch(/amount\\*":\\*"600\\*",\\*"currency\\*":\\*"EUR/);
    // A cost of their own reads as any other: the amount per day, no mention.
    expect(within(alice).getAllByRole('cell')[0].textContent).toMatch(/ · portfolio:workspace\.costs\.rate\.perDay \{"amount":"600","currency":"EUR"\}$/);
    expect(within(alice).getAllByRole('cell').slice(1).map((cell) => cell.textContent)).toEqual(['6,000', '900', '5,400']);
    expect(rowOf('Bob Doe').textContent).toMatch(/amount\\*":\\*"800/);
    expect(rowOf('Carol Doe').textContent).toContain('portfolio:workspace.costs.rate.zero');
    // A cost of zero is a choice: no warning.
    expect(within(rowOf('Carol Doe')).queryByTestId('WarningAmberOutlinedIcon')).toBeNull();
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
      // No text after the days: the warning stands alone.
      expect(within(row).getAllByRole('cell')[0].textContent).toMatch(/ · $/);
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

  it('opens a contributor page from the name, only for a person who has one and a reader who may open it', async () => {
    const { unmount } = renderTab('projects', { ...DETAILED, blocks: [...DETAILED.blocks, ...MISSING.blocks] });
    expect(await screen.findByRole('link', { name: 'Alice Doe' })).toHaveAttribute('href', '/portfolio/contributors/c-a');
    expect(screen.getByRole('link', { name: 'Ben Doe' })).toHaveAttribute('href', '/portfolio/contributors/c-b2');
    // No contributor page: the name stays a text.
    expect(screen.queryByRole('link', { name: /Anna/ })).toBeNull();
    expect(rowOf('Anna Doe')).toBeInTheDocument();
    unmount();

    rights.current = {};
    renderTab('projects', DETAILED);
    expect(await screen.findByRole('table')).toBeInTheDocument();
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

  it('shows a reader the lines with their share, the entered costs, the natures and the totals, and no write', async () => {
    rights.current = { portfolio_costs: 'reader', budget: 'reader' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    // The column read, said once in the header of the line's amount.
    expect(screen.getByRole('columnheader', { name: `portfolio:workspace.costs.lines.columns.line {"column":"ops:operations.budgetColumns.budget","year":${YEAR}}` })).toBeInTheDocument();
    const staffing = within(lineRow('IT staffing')).getAllByRole('cell').map((cell) => cell.textContent);
    expect(staffing).toEqual(expect.arrayContaining(['BL-7', '400,000', '10%', '40,000']));
    expect(lineRow('Workday licence').textContent).toContain('Workday Inc');
    // The natures, then the lines outside the reader's access, then the total.
    expect(within(rowOf('Software')).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Software', '200,000', '—', '200,000']);
    expect(rowOf('portfolio:workspace.costs.rows.unclassified')).toBeInTheDocument();
    expect(within(rowOf('Team training')).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(expect.arrayContaining(['Team training', 'Services', '12,000']));
    for (const label of ['lines.link', 'items.add']) expect(screen.queryByRole('button', { name: `portfolio:workspace.costs.${label}` })).toBeNull();
    expect(screen.queryByRole('button', { name: /lines\.edit|lines\.unlink|items\.edit|items\.delete/ })).toBeNull();
    // A reader of the costs sees no person: no covered member, no team.
    expect(screen.queryByText(/Alice|lines\.covers/)).toBeNull();
  });

  it('puts the lines outside the reader\'s access on one row, with their amount and no name', async () => {
    rights.current = { portfolio_costs: 'reader' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    const rows = screen.getAllByText('portfolio:workspace.costs.rows.hiddenLines {"count":2}').map((cell) => cell.closest('tr') as HTMLElement);
    // In the lines and in the summary, so each adds up.
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.textContent).toContain('30,000');
    expect(rows[1].textContent).not.toMatch(/BL-/);
  });

  it('keeps the budget lines and the entered costs apart in the summary, each by cost nature under its own total', async () => {
    rights.current = { portfolio_costs: 'reader' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').map((row) => within(row).queryAllByRole('cell').map((cell) => cell.textContent));
    const at = (label: string) => rows.findIndex((cells) => cells[0] === label);
    // Lines: Software 200 000 + unclassified 40 000 + 30 000 outside the access; entered costs: Services 12 000.
    const lines = at('portfolio:workspace.costs.lines.title');
    expect(rows[lines]).toEqual(['portfolio:workspace.costs.lines.title', '270,000', '—', '270,000']);
    expect(rows.slice(lines + 1, lines + 4).map((cells) => cells[0])).toEqual([
      'Software', 'portfolio:workspace.costs.rows.unclassified', 'portfolio:workspace.costs.rows.hiddenLines {"count":2}',
    ]);
    const items = at('portfolio:workspace.costs.items.title');
    expect(rows[items]).toEqual(['portfolio:workspace.costs.items.title', '12,000', '—', '12,000']);
    expect(rows[items + 1]).toEqual(['Services', '12,000', '—', '12,000']);
  });

  it('shows the two totals alone without the cost nature dimension', async () => {
    rights.current = { portfolio_costs: 'reader' };
    renderTab('projects', { ...WITH_LINES, nature_dimension: null, hidden_lines: null });
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').map((row) => within(row).queryAllByRole('cell').map((cell) => cell.textContent));
    const lines = rows.findIndex((cells) => cells[0] === 'portfolio:workspace.costs.lines.title');
    expect(rows[lines + 1][0]).toBe('portfolio:workspace.costs.items.title');
    expect(rows.some((cells) => cells[0] === 'portfolio:workspace.costs.rows.unclassified')).toBe(false);
  });

  it('counts in the summary what the lines keep once their covered members are valued, the lines table keeping the whole part', async () => {
    rights.current = { portfolio_costs: 'reader' };
    renderTab('projects', {
      ...WITH_LINES,
      hidden_lines: { count: 2, years: [{ year: YEAR, amount: 30000, counted: { estimate: 21000, at_completion: 25000 } }], fx_missing: false },
      natures: [
        { origin: 'lines', category_id: 'soft', years: [{ year: YEAR, amount: 150000, at_completion: 170000 }] },
        { origin: 'lines', category_id: null, years: [{ year: YEAR, amount: 40000 }] },
        { origin: 'items', category_id: 'serv', years: [{ year: YEAR, amount: 12000 }] },
      ],
    });
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    const rowOf = (text: string) => screen.getAllByText(text).map((cell) => cell.closest('tr') as HTMLElement);
    expect(within(rowOf('Software')[0]).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Software', '150,000', '—', '170,000']);
    const [inSummary, inLines] = rowOf('portfolio:workspace.costs.rows.hiddenLines {"count":2}');
    expect(inLines.textContent).toContain('30,000');
    expect(within(inSummary).getAllByRole('cell').map((cell) => cell.textContent).slice(1)).toEqual(['21,000', '—', '25,000']);
  });

  it('opens a line from its reference and its name with a read of the budget, never the row outside the access', async () => {
    rights.current = { portfolio_costs: 'reader', budget: 'reader' };
    const { unmount } = renderTab('projects', WITH_LINES);
    expect(await screen.findByRole('link', { name: 'IT staffing' })).toHaveAttribute('href', '/ops/budget/BL-7');
    expect(screen.getByRole('link', { name: 'BL-7' })).toHaveAttribute('href', '/ops/budget/BL-7');
    // A line the budget file attaches opens as well.
    expect(screen.getByRole('link', { name: 'Hosting' })).toHaveAttribute('href', '/ops/budget/BL-9');
    for (const node of screen.getAllByText('portfolio:workspace.costs.rows.hiddenLines {"count":2}')) {
      expect(within(node.closest('tr') as HTMLElement).queryByRole('link')).toBeNull();
    }
    unmount();

    // The costs right alone: the line is named, not opened.
    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('IT staffing')).toBeInTheDocument();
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
    expect(within(fromFile).queryByRole('button')).toBeNull();
  });

  it('offers to link and unlink a line only with a read of the budget', async () => {
    rights.current = { portfolio_costs: 'member', budget: 'reader' };
    const { unmount } = renderTab('projects', WITH_LINES);
    expect(await screen.findByRole('button', { name: 'portfolio:workspace.costs.lines.link' })).toBeInTheDocument();
    fireEvent.click(within(lineRow('IT staffing')).getByRole('button', { name: 'portfolio:workspace.costs.lines.unlink {"name":"IT staffing"}' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l2'));
    unmount();

    rights.current = { portfolio_costs: 'member' };
    renderTab('projects', WITH_LINES);
    expect(await screen.findByText('IT staffing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'portfolio:workspace.costs.lines.link' })).toBeNull();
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
    await waitFor(() => expect(put).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l1/shares', { year: YEAR, pct: 40 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    put.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'portfolio:workspace.costs.lines.edit {"name":"Workday licence"}' }));
    const again = await screen.findByRole('dialog');
    typeInto(within(again).getByRole('textbox', { name: /lineDialog\.pctOf/ }), '25');
    typeInto(within(again).getByRole('textbox', { name: /lineDialog\.amountOf/ }), '1 234');
    expect(within(again).getByRole('textbox', { name: /lineDialog\.pctOf/ })).toHaveValue('0.62');
    fireEvent.click(within(again).getByRole('button', { name: 'buttons.save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/portfolio/projects/rec-1/costs/lines/l1/shares', { year: YEAR, amount: 1234 }));
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('marks a person covered by a line the reader reads with its reference, and one covered out of view without a name', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', DETAILED_LINES);
    expect(await screen.findByText('Workday licence')).toBeInTheDocument();
    // The person's row in the time (the line's row names them too).
    const personRow = (name: string) => screen.getAllByText(name, { exact: false }).find((node) => node.tagName === 'TD')!.closest('tr') as HTMLElement;
    expect(personRow('Alice Doe').textContent).toContain('portfolio:workspace.costs.rows.coveredBy {"lines":"BL-3"}');
    expect(personRow('Bob Doe').textContent).toContain('portfolio:workspace.costs.rows.coveredByHidden');
    expect(personRow('Bob Doe').textContent).not.toMatch(/BL-/);
    // The detailed reader reads whom a line covers, and changes nothing.
    expect(screen.getByText('portfolio:workspace.costs.lines.covers {"names":"Alice Doe"}')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /lines\.edit/ })).toBeNull();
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
    const personRow = async (name: string) => (await screen.findAllByText(name, { exact: false })).find((node) => node.tagName === 'TD')!.closest('tr') as HTMLElement;
    const bob = await personRow('Bob Doe');
    expect(within(bob).queryByRole('img')).toBeNull();
    const alice = await personRow('Alice Doe');
    expect(within(alice).getAllByRole('img', { name: /lines\.fxMissing/ }).length).toBe(2);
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
    const cell = (await screen.findAllByText('Alice Doe', { exact: false })).find((node) => node.tagName === 'TD')!;
    // The person's rate of another year (850) never shows on this one, valued at 650.
    expect(cell.textContent).toContain('"amount":"650"');
    expect(cell.textContent).not.toContain('"amount":"850"');
  });

  it('says on a line that covers members valued on their own what it counts in the totals', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', {
      ...DETAILED_LINES,
      lines: DETAILED_LINES.lines.map((line) => (line.id === 'l1'
        ? { ...line, years: line.years.map((entry) => ({ ...entry, counted: { estimate: 2173, at_completion: 1353 } })) }
        : line)),
    });
    const hint = await screen.findByRole('img', { name: /lines\.counted/ });
    expect(hint.getAttribute('aria-label')).toContain('"estimate":"2,173"');
    expect(hint.getAttribute('aria-label')).toContain('"atCompletion":"1,353"');
    // Only on the line that covers: one icon.
    expect(screen.getAllByRole('img', { name: /lines\.counted/ })).toHaveLength(1);
  });

  it('warns on a person whose chosen row is not found this year', async () => {
    rights.current = { portfolio_costs: 'contributor' };
    renderTab('projects', {
      ...DETAILED_LINES,
      blocks: DETAILED_LINES.blocks.map((block) => ({
        ...block,
        people: block.people?.map((entry) => (entry.user_id === 'a' ? { ...entry, rate_row_missing_years: [YEAR] } : entry)),
      })),
    });
    expect(await screen.findByRole('img', { name: `portfolio:workspace.costs.rate.rowMissingHint {"year":${YEAR}}` })).toBeInTheDocument();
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
    fireEvent.click(await screen.findByRole('button', { name: 'portfolio:workspace.costs.items.add' }));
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
  const band = () => screen.getByText('portfolio:workspace.costs.budget.label').closest('.kanap-effort-overview') as HTMLElement;
  const withBudget = (budget: ProjectBudget): TimeCosts => ({ ...READER, budget, totals: figures(10000, 2100, 21300) });

  it('shows the frozen budget, its photo in a tooltip, the variance and one link to its causes, and no gesture', async () => {
    renderTab('projects', withBudget(frozen()));
    expect(await screen.findByText('18,200 EUR')).toBeInTheDocument();
    expect(within(band()).getByRole('img', { name: /^portfolio:workspace\.costs\.budget\.photo \{"kind":"portfolio:workspace\.costs\.budget\.kinds\.first","date":"14 Apr 2026","name":"Ada Spec"\}$/ })).toBeInTheDocument();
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
      expect(within(band()).queryByText('portfolio:workspace.costs.budget.variance')).toBeNull();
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
    expect(screen.queryByText('portfolio:workspace.costs.budget.label')).toBeNull();
    expect(screen.queryByText('18,200 EUR')).toBeNull();
  });
});
