import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import CostsTab, { type TimeCosts } from './CostsTab';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../api', () => ({ default: { get } }));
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

const READER: TimeCosts = {
  view: 'reader',
  currency: 'EUR',
  years: [YEAR],
  employment_types: TYPES,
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
  view: 'detailed',
  currency: 'EUR',
  years: [YEAR],
  employment_types: TYPES,
  blocks: [{ employment_type_id: 'internal', years: figures(10000, 0, 0), efforts: [{ category: 'it', days: 15, amount: 7500, daily_rate: 500 }, { category: 'business', days: 5, amount: 2500, daily_rate: 500 }] }],
  totals: figures(10000, 0, 0),
  unvalued: days(0, 0, 0),
};

function renderTab(kind: 'projects' | 'requests', answer: TimeCosts, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  get.mockResolvedValue({ data: answer });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <CostsTab kind={kind} id="rec-1" />
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const rowOf = (text: string) => screen.getByText(text, { exact: false }).closest('tr') as HTMLElement;

describe('CostsTab', () => {
  beforeEach(() => {
    get.mockReset();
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
    // The whole project in the band.
    expect(screen.getByText('10,000 EUR')).toBeInTheDocument();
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
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['portfolio:workspace.costs.columns.type', 'portfolio:workspace.costs.figures.estimate']);
    expect(within(rowOf('effortTypes.it')).getAllByRole('cell').map((cell) => cell.textContent)[1]).toBe('7,500');
    expect(within(rowOf('effortTypes.business')).getAllByRole('cell').map((cell) => cell.textContent)[1]).toBe('2,500');
    expect(screen.queryByText('portfolio:workspace.costs.figures.actual')).toBeNull();
  });

  describe('with the app query defaults (30 s fresh, no refetch on focus)', () => {
    const appClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } });
    const LATER: TimeCosts = { ...READER, totals: figures(12000, 2100, 9600) };

    it('reads the costs again each time the tab opens, within the 30 seconds', async () => {
      const client = appClient();
      const { unmount } = renderTab('projects', READER, client);
      expect(await screen.findByText('10,000 EUR')).toBeInTheDocument();
      unmount();
      renderTab('projects', LATER, client);
      expect(await screen.findByText('12,000 EUR', undefined, { timeout: 2_000 })).toBeInTheDocument();
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('reads the costs again when the window regains focus, the old amounts shown until the new ones come', async () => {
      renderTab('projects', READER, appClient());
      expect(await screen.findByText('10,000 EUR')).toBeInTheDocument();
      let answer: (value: { data: TimeCosts }) => void = () => {};
      get.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
      try {
        act(() => { focusManager.setFocused(false); });
        act(() => { focusManager.setFocused(true); });
        await waitFor(() => expect(get).toHaveBeenCalledTimes(2), { timeout: 2_000 });
        expect(screen.getByText('10,000 EUR')).toBeInTheDocument();
        await act(async () => { answer({ data: LATER }); });
        expect(await screen.findByText('12,000 EUR')).toBeInTheDocument();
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
