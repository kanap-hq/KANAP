import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { ThemeModeProvider, createAppTheme } from '../../config/ThemeContext';
import CapacityHeatmapReport from './CapacityHeatmapReport';

/** This jsdom build ships no Storage. The page guards against that; the specs need one. */
if (!window.localStorage) {
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      get length() { return store.size; },
    },
  });
}

const get = vi.fn();
vi.mock('../../api', () => ({ default: { get: (...args: any[]) => get(...args) } }));
vi.mock('../../components/reports/ReportGrid', () => ({ default: () => <div data-testid="grid" /> }));

const TEAMS = [{ id: 'team-1', name: 'Cheese makers' }, { id: 'team-2', name: 'Infrastructure' }];

function renderReport() {
  get.mockImplementation(async (url: string) => {
    if (url === '/portfolio/teams') return { data: TEAMS };
    return { data: { contributors: [], teams: [], unassigned: [] } };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter>
            <CapacityHeatmapReport />
          </MemoryRouter>
        </ThemeProvider>
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
}

const heatmapParams = () => get.mock.calls.filter(([url]) => url === '/portfolio/reports/capacity-heatmap').map(([, config]) => config.params);
const lastParams = () => heatmapParams()[heatmapParams().length - 1];
const field = (key: string) => screen.getByRole('combobox', { name: i18n.t(`portfolio:reports.capacityHeatmap.filters.${key}`), hidden: true });
const search = () => screen.getByRole('combobox', { name: i18n.t('common:selects.multiChoiceSearch') });

describe('CapacityHeatmapReport filters', () => {
  beforeEach(() => get.mockReset());

  it('reads every team while all are ticked, narrows on an untick, and ticks them all again when the last one goes', async () => {
    renderReport();
    await waitFor(() => expect(lastParams()).toBeTruthy());
    expect(field('teams').textContent).toBe(i18n.t('portfolio:reports.capacityHeatmap.filters.allTeams'));
    expect(lastParams().teamIds).toBeUndefined();
    // The teams arrive after the first request.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    fireEvent.mouseDown(field('teams'));
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').every((option) => option.getAttribute('aria-selected') === 'true')).toBe(true);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Infrastructure' }));
    await waitFor(() => expect(lastParams().teamIds).toBe(`team-1,${'no-team'}`));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Cheese makers' }));
    await waitFor(() => expect(lastParams().teamIds).toBe('no-team'));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: i18n.t('portfolio:reports.capacityHeatmap.values.noTeam') }));
    await waitFor(() => expect(lastParams().teamIds).toBeUndefined());
    fireEvent.keyDown(search(), { key: 'Escape' });
    expect(field('teams').textContent).toBe(i18n.t('portfolio:reports.capacityHeatmap.filters.allTeams'));
  });

  it('sends the statuses ticked, and falls back on the default ones when none is left', async () => {
    renderReport();
    await waitFor(() => expect(lastParams()).toBeTruthy());
    const defaults = 'waiting_list,planned,in_progress,in_testing,on_hold';
    expect(lastParams().statuses).toBe(defaults);
    expect(field('status').textContent).toBe(['waiting_list', 'planned', 'in_progress', 'in_testing', 'on_hold'].map((value) => i18n.t(`portfolio:statuses.project.${value}`)).join(', '));

    fireEvent.mouseDown(field('status'));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: i18n.t('portfolio:statuses.project.done') }));
    await waitFor(() => expect(lastParams().statuses).toBe(`${defaults},done`));
    for (const value of ['waiting_list', 'planned', 'in_progress', 'in_testing', 'on_hold', 'done']) {
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: i18n.t(`portfolio:statuses.project.${value}`) }));
    }
    await waitFor(() => expect(lastParams().statuses).toBe(defaults));
  });
});
