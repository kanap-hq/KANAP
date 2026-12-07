import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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

const person = (id: string, first: string, rate: number | null, origin: 'contributor' | 'employment_type' | 'none', row: [number, number, number, number, number, number]) => ({
  user_id: id,
  first_name: first,
  last_name: 'Doe',
  contributor_id: `c-${id}`,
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

const REQUEST: TimeCosts = {
  view: 'detailed',
  currency: 'EUR',
  years: [YEAR],
  employment_types: TYPES,
  blocks: [{ employment_type_id: 'internal', years: figures(10000, 0, 0), efforts: [{ category: 'it', days: 15, amount: 7500, daily_rate: 500 }, { category: 'business', days: 5, amount: 2500, daily_rate: 500 }] }],
  totals: figures(10000, 0, 0),
  unvalued: days(0, 0, 0),
};

function renderTab(kind: 'projects' | 'requests', answer: TimeCosts) {
  get.mockResolvedValue({ data: answer });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <CostsTab kind={kind} id="rec-1" />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const rowOf = (text: string) => screen.getByText(text, { exact: false }).closest('tr') as HTMLElement;

describe('CostsTab', () => {
  beforeEach(() => get.mockReset());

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
    // The whole project in the band.
    expect(screen.getByText('10,000 EUR')).toBeInTheDocument();
  });

  it('shows the detailed view each person with their days and daily cost, and who holds the days not valued', async () => {
    renderTab('projects', DETAILED);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    const alice = rowOf('Alice Doe');
    // The daily cost sits inside the person's line (its quotes escaped by the test's t).
    expect(alice.textContent).toMatch(/amount\\*":\\*"600\\*",\\*"currency\\*":\\*"EUR/);
    expect(alice.textContent).toContain('rate.own');
    expect(within(alice).getAllByRole('cell').slice(1).map((cell) => cell.textContent)).toEqual(['6,000', '900', '5,400']);
    expect(rowOf('Bob Doe').textContent).toMatch(/amount\\*":\\*"800/);
    expect(rowOf('Bob Doe').textContent).not.toContain('rate.own');
    expect(rowOf('Carol Doe').textContent).toContain('portfolio:workspace.costs.rate.zero');
    expect(screen.getByRole('img', { name: /rows\.unvaluedWho .*Carol Doe, portfolio:workspace\.costs\.rows\.unassigned/ })).toBeInTheDocument();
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

  it('says in one line that a request has no estimate yet', async () => {
    renderTab('requests', { ...REQUEST, blocks: [], totals: figures(0, 0, 0) });
    expect(await screen.findByText('portfolio:workspace.costs.emptyRequest')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
