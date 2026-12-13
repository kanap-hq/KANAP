import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import portfolioEn from '../../../../locales/en/portfolio.json';
import type { RoadmapProject, RoadmapResponse, RoadmapWho } from './types';

function resolveKey(key: string): unknown {
  return key.split('.').reduce<any>((node, part) => (node == null ? undefined : node[part]), portfolioEn);
}
const translate = (key: string, opts?: Record<string, unknown>) => {
  const plural = opts?.count != null ? resolveKey(`${key}_${opts.count === 1 ? 'one' : 'other'}`) : undefined;
  const template = typeof plural === 'string' ? plural : resolveKey(key);
  if (typeof template !== 'string') return key;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(opts?.[name] ?? ''));
};
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));
const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../../../api', () => ({ default: api }));
const auth = vi.hoisted(() => ({ settings: true }));
vi.mock('../../../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string) => resource !== 'portfolio_settings' || auth.settings }),
}));

import RoadmapView from './RoadmapView';

const theme = createAppTheme('light');
const ada: RoadmapWho = { personId: 'u-ada', teamId: 't1', persons: 1 };

function project(key: string, rank: number, over: Partial<RoadmapProject> = {}): RoadmapProject {
  return {
    key, id: key, ref: `PRJ-${rank}`, name: `Project ${rank}`, score: null, started: false, status: 'planned', mode: 'collaborative',
    plannedStart: null, plannedEnd: null, blockers: [], deadline: null, rank,
    start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', partialEnd: null, noDates: false, reason: null,
    parts: [], heldBy: [ada], servedFirst: false, deadlineGapWeeks: null, deadlineMissing: [], deadlineLateBecause: [],
    againstCurrent: { code: 'holds', weeks: 0, who: null },
    ...over,
  };
}

const data: RoadmapResponse = {
  launch: 'open', today: '2026-12-09', weekZero: '2026-12-07',
  settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
  version: null, readsPersons: true,
  projects: [project('a', 12), project('hidden-1', 13, { id: null, ref: null, name: null })],
  onHold: [{ key: 'h', ref: 'PRJ-20', name: 'Paused' }],
  notCounted: { businessDays: 0 },
  missing: {
    excluded: [{ project: { key: 'x', ref: 'PRJ-21', name: 'No effort' }, code: 'effort_missing' }],
    signals: [], withoutCard: [], defaultAvailability: [ada],
  },
  capacity: [{ who: ada, daysPerWeek: 2.3 }],
  weeks: [{ monday: '2026-12-07', load: [{ who: ada, projectKey: 'a', days: 2 }] }],
  teams: [{ id: 't1', name: 'Applications' }],
  persons: [{ id: 'u-ada', firstName: 'Ada', lastName: 'Lovelace', ref: 'MEM-4', teamId: 't1' }],
};

function Location() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <RoadmapView />
          <Location />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  auth.settings = true;
  api.get.mockReset();
  api.get.mockResolvedValue({ data });
});

describe('RoadmapView, the address and the panel', () => {
  it('opens no panel by default', async () => {
    renderAt('/portfolio/planning?view=board');
    await screen.findByRole('listbox', { name: 'Projects of the roadmap' });
    expect(screen.queryByTestId('roadmap-panel')).toBeNull();
  });

  it('selects the project of the address and opens why its date', async () => {
    renderAt('/portfolio/planning?view=board&project=PRJ-12');
    const panel = await screen.findByTestId('roadmap-panel');
    expect(panel).toHaveAccessibleName('Why this date');
    expect(screen.getAllByRole('option').find((row) => row.getAttribute('data-row') === 'a')).toHaveAttribute('aria-selected', 'true');
  });

  it('says the same for an unknown and a hidden project, and why one on hold or without effort is not there', async () => {
    const { unmount } = renderAt('/portfolio/planning?view=board&project=PRJ-99');
    expect(await screen.findByRole('status')).toHaveTextContent('This project is not in the roadmap.');
    unmount();
    const second = renderAt('/portfolio/planning?view=board&project=PRJ-13');
    expect(await screen.findByRole('status')).toHaveTextContent('This project is not in the roadmap.');
    second.unmount();
    const third = renderAt('/portfolio/planning?view=board&project=PRJ-20');
    expect(await screen.findByRole('status')).toHaveTextContent('This project is not in the roadmap: it is on hold.');
    third.unmount();
    renderAt('/portfolio/planning?view=board&project=PRJ-21');
    expect(await screen.findByRole('status')).toHaveTextContent('This project is not in the roadmap: no effort entered.');
    expect(screen.queryByTestId('roadmap-panel')).toBeNull();
  });

  it('selects the contributor of the address, or says she is not there', async () => {
    const { unmount } = renderAt('/portfolio/planning?view=board&contributor=MEM-4');
    expect(await screen.findByTestId('roadmap-panel')).toHaveAccessibleName('Person');
    unmount();
    renderAt('/portfolio/planning?view=board&contributor=MEM-9');
    expect(await screen.findByRole('status')).toHaveTextContent('This person is not in the roadmap.');
  });

  it('opens what to complete from its fact, and closes it with Escape and with its cross', async () => {
    renderAt('/portfolio/planning?view=board');
    const fact = await screen.findByRole('button', { name: /To complete/ });
    fireEvent.click(fact);
    const panel = screen.getByTestId('roadmap-panel');
    expect(fact).toHaveAttribute('aria-expanded', 'true');
    expect(within(panel).getByRole('link', { name: 'PRJ-21No effort' })).toHaveAttribute('href', '/portfolio/projects/PRJ-21/effort');
    expect(within(panel).getByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute('href', '/portfolio/contributors/MEM-4');
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(screen.queryByTestId('roadmap-panel')).toBeNull();
    fireEvent.click(fact);
    fireEvent.click(within(screen.getByTestId('roadmap-panel')).getByRole('button', { name: 'common:buttons.close' }));
    expect(screen.queryByTestId('roadmap-panel')).toBeNull();
  });

  it('links no contributor page without the portfolio settings in read', async () => {
    auth.settings = false;
    renderAt('/portfolio/planning?view=board');
    fireEvent.click(await screen.findByRole('button', { name: /To complete/ }));
    expect(within(screen.getByTestId('roadmap-panel')).queryByRole('link', { name: 'Ada Lovelace' })).toBeNull();
  });
});

describe('RoadmapView, the focus and the address on closing', () => {
  it('gives the focus to a panel opened by the address, and Escape closes it and clears the address', async () => {
    renderAt('/portfolio/planning?view=board&project=PRJ-12');
    const panel = await screen.findByTestId('roadmap-panel');
    expect(document.activeElement).toBe(panel);
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(screen.queryByTestId('roadmap-panel')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('/portfolio/planning?view=board');
    expect(document.activeElement?.getAttribute('data-row')).toBe('a');
  });

  it('brings the focus back to the "to complete" fact when Escape is pressed on the panel cross', async () => {
    renderAt('/portfolio/planning?view=board');
    const fact = await screen.findByRole('button', { name: /To complete/ });
    fireEvent.click(fact);
    const cross = within(screen.getByTestId('roadmap-panel')).getByRole('button', { name: 'common:buttons.close' });
    cross.focus();
    fireEvent.keyDown(cross, { key: 'Escape' });
    expect(screen.queryByTestId('roadmap-panel')).toBeNull();
    expect(document.activeElement).toBe(fact);
  });

  it('brings the focus back to the selected row when the panel of a row is closed', async () => {
    renderAt('/portfolio/planning?view=board');
    await screen.findByRole('listbox', { name: 'Projects of the roadmap' });
    const row = screen.getAllByRole('option').find((option) => option.getAttribute('data-row') === 'a')!;
    fireEvent.click(row);
    const cross = within(screen.getByTestId('roadmap-panel')).getByRole('button', { name: 'common:buttons.close' });
    cross.focus();
    fireEvent.click(cross);
    expect(document.activeElement).toBe(row);
  });
});

describe('RoadmapView, the properties panel of the record pages', () => {
  it('opens a column beside the board on a selection, resizable, closed by its tab', async () => {
    window.localStorage.removeItem('kanap.planning.drawerWidth');
    renderAt('/portfolio/planning?view=board');
    await screen.findByRole('listbox', { name: 'Projects of the roadmap' });
    expect(screen.queryByTestId('roadmap-panel-column')).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
    fireEvent.click(screen.getAllByRole('option').find((option) => option.getAttribute('data-row') === 'a')!);
    const column = screen.getByTestId('roadmap-panel-column');
    expect(column.style.width).toBe('280px');
    const handle = screen.getByRole('separator', { name: 'Resize properties' });
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(column.style.width).toBe('296px');
    expect(window.localStorage.getItem('kanap.planning.drawerWidth')).toBe('296');
    fireEvent.click(screen.getByRole('button', { name: 'Close properties' }));
    expect(screen.queryByTestId('roadmap-panel-column')).toBeNull();
    window.localStorage.removeItem('kanap.planning.drawerWidth');
  });
});

describe('RoadmapView, a critical resource', () => {
  it('opens the panel of the person named in the fact, her row selected in the load band', async () => {
    api.get.mockResolvedValue({ data: { ...data, projects: [project('a', 12, { againstCurrent: { code: 'late', weeks: 2, who: ada } })] } });
    renderAt('/portfolio/planning?view=board');
    fireEvent.click(await screen.findByRole('button', { name: 'Ada Lovelace' }));
    expect(screen.getByTestId('roadmap-panel')).toHaveAccessibleName('Person');
    const band = screen.getByRole('listbox', { name: 'Load by team and person' });
    expect(within(band).getAllByRole('option').find((row) => row.getAttribute('data-row') === 'p:u-ada')).toHaveAttribute('aria-selected', 'true');
  });
});
