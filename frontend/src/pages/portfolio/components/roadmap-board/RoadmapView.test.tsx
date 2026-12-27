import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../../config/ThemeContext';
import errorsEn from '../../../../locales/en/errors.json';
import portfolioEn from '../../../../locales/en/portfolio.json';
import type { RoadmapProject, RoadmapResponse, RoadmapWho } from './types';

function resolveKey(key: string): unknown {
  if (key.startsWith('errors:')) return errorsEn[key.slice(7) as keyof typeof errorsEn];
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
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../../api', () => ({ default: api }));
const auth = vi.hoisted(() => ({ settings: true, admin: true, member: true, reports: true, requests: true }));
vi.mock('../../../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => {
    if (resource === 'portfolio_planning' && level === 'admin') return auth.admin;
    if (resource === 'portfolio_projects' && level === 'member') return auth.member;
    if (resource === 'portfolio_requests') return auth.requests;
    if (resource === 'portfolio_reports') return auth.reports;
    return resource !== 'portfolio_settings' || auth.settings;
  } }),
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
  idleTotal: 0, notCounted: { businessDays: 0 },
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

function renderAt(path: string, onRender?: React.ProfilerOnRenderCallback) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          {onRender ? <React.Profiler id="board" onRender={onRender}><RoadmapView /></React.Profiler> : <RoadmapView />}
          <Location />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  auth.settings = auth.admin = auth.member = auth.reports = auth.requests = true;
  api.post.mockReset();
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
    expect(within(panel).getByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute('href', '/portfolio/contributors/MEM-4/general');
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

describe('Roadmap exploration', () => {
  const opening = {
    ...data,
    projects: [
      project('a', 1, { againstCurrent: { code: 'holds', weeks: -2, who: null } }),
      project('b', 2, { deadline: '2026-12-28', deadlineGapWeeks: 0 }),
    ],
  };
  const proposal = { ...opening, launch: 'propose' as const };
  const path = '/portfolio/planning/roadmap';
  const button = (name: string) => screen.getByRole('button', { name });
  const row = (name: string) => screen.getByRole('option', { name: new RegExp(name) });
  const choose = (group: string, value: string) =>
    fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: value }));
  async function explore() {
    renderAt('/portfolio/planning');
    fireEvent.click(await screen.findByRole('button', { name: 'Simulation' }));
    await screen.findByText('Simulation · Nothing saved');
  }
  async function confirm() {
    fireEvent.click(button('Validate'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('update the planned dates');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Validate' }));
  }
  beforeEach(() => {
    api.get.mockResolvedValue({ data: opening });
    api.post.mockImplementation(async (_, body) => ({
      data: {
        ...proposal,
        settings: body.settings ?? opening.settings,
        excludedProjectIds: body.excludedProjectIds,
        projects: (body.rank ?? ['a', 'b']).filter((id: string) => !body.excludedProjectIds?.includes(id))
          .map((id: string, i: number) => ({ ...opening.projects.find((p) => p.id === id), rank: i + 1 })),
      },
    }));
  });

  const request = { name: 'Payroll', ref: 'REQ-3', effortIt: 15, effortBusiness: null, targetDeliveryDate: '2026-12-10', unreadable: [] };
  const simulation = {
    ...proposal, simulatedRequest: request,
    projects: [...proposal.projects, project(request.ref, 3, { ref: request.ref, name: request.name })],
  };

  const draft = { ...request, bands: { it: { min: 10, max: 20 } }, it: [
    { personId: 'marc', firstName: 'Marc', lastName: 'Petit', lead: true, pct: 100, availability: 10 },
  ], business: [] };

  it('leaves the opening untouched on cancel, including after clearing the team', async () => {
    api.get.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: draft });
    renderAt('/portfolio/planning?view=board&request=REQ-3');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Marc Petit' }));
    expect(screen.getByText(/No contributor assigned for these 15 MD/)).toBeVisible();
    expect(button('Add to simulation')).toBeEnabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('location')).not.toHaveTextContent('request=');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('shares days, keeps the edits on reopening, and resets to the request', async () => {
    api.get.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: draft });
    api.post.mockResolvedValueOnce({ data: simulation });
    renderAt('/portfolio/planning?view=board&request=REQ-3');
    const it = within(await screen.findByRole('group', { name: 'IT' }));
    fireEvent.change(it.getByLabelText('IT effort (MD)'), { target: { value: '35' } });
    fireEvent.click(it.getByRole('button', { name: 'Add contributor' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Ada Lovelace' }));
    fireEvent.change(it.getByLabelText('Share for Marc Petit in %'), { target: { value: '60' } });
    expect(it.getByText('21 MD')).toBeVisible();
    expect(it.getByText('14 MD')).toBeVisible();
    fireEvent.click(button('Add to simulation'));
    await screen.findByTestId('roadmap-panel');
    expect(api.post.mock.calls[0][1].request).toEqual({ ref: 'REQ-3', effortIt: 35, it: [
      { personId: 'marc', pct: 60 }, { personId: 'u-ada', pct: 40 },
    ] });
    api.get.mockResolvedValueOnce({ data: draft });
    fireEvent.click(button('Adjust effort'));
    expect(await screen.findByText('21 MD')).toBeVisible();
    fireEvent.click(button('Split equally'));
    expect(screen.getAllByText('17.5 MD')).toHaveLength(2);
    fireEvent.click(button('Reset'));
    expect(screen.getByText('15 MD')).toBeVisible();
    fireEvent.click(button('Remove Marc Petit'));
    fireEvent.click(button('Recalculate'));
    await waitFor(() => expect(api.post.mock.calls[1][1].request).toEqual({ ref: 'REQ-3', it: [] }));
  });

  it('keeps effort totals editable without showing a personal picker to readers of teams', async () => {
    api.get.mockResolvedValueOnce({ data: { ...data, readsPersons: false, persons: [] } })
      .mockResolvedValueOnce({ data: { ...request, bands: {} } });
    renderAt('/portfolio/planning?view=board&request=REQ-3');
    expect(await screen.findByLabelText('IT effort (MD)')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Add contributor' })).toBeNull();
  });

  it('simulates a request from its address and drops it before validating', async () => {
    api.post.mockResolvedValueOnce({ data: simulation });
    api.get.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: draft });
    renderAt('/portfolio/planning?view=board&request=REQ-3');
    const add = await screen.findByRole('button', { name: 'Add to simulation' });
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(add);
    const panel = await screen.findByTestId('roadmap-panel');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][1].request).toEqual({ ref: request.ref });
    expect(row('Payroll')).toHaveAccessibleName(/Simulated request/);
    expect(within(panel).getByRole('link')).toHaveAttribute('href', '/portfolio/requests/REQ-3');
    expect(panel).toHaveTextContent('Delivery after the target week');
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Remove request' }));
    expect(await screen.findByRole('button', { name: 'Validate' })).toBeEnabled();
    expect(api.post.mock.calls[1][1].request).toBeUndefined();
    expect(screen.queryByText(/Payroll/)).toBeNull();
  });

  it('selects an eligible request, corrects an unreadable estimate and keeps it across settings', async () => {
    await explore();
    api.get.mockResolvedValueOnce({ data: { items: [{ id: 'r', item_number: 3, name: request.name }] } });
    api.get.mockResolvedValueOnce({ data: { ...draft, effortIt: null, unreadable: ['it'] } });
    fireEvent.click(button('Simulate a request'));
    fireEvent.click(await screen.findByRole('option', { name: /Payroll/ }));
    const filter = JSON.parse(api.get.mock.calls.find(([url]) => url === '/portfolio/requests')![1].params.filters);
    expect(filter.status.values).toEqual(['pending_review', 'candidate', 'approved', 'on_hold']);
    await screen.findByRole('button', { name: 'Add to simulation' });
    fireEvent.change(screen.getByLabelText('IT effort (MD)'), { target: { value: '12.5' } });
    api.post.mockResolvedValue({ data: { ...simulation, simulatedRequest: { ...request, effortIt: 12.5 } } });
    fireEvent.click(button('Add to simulation'));
    await screen.findByTestId('roadmap-panel');
    choose('Simultaneous projects per person', '1');
    await waitFor(() => expect(api.post.mock.calls).toHaveLength(3));
    expect(api.post.mock.calls[api.post.mock.calls.length - 1][1].request).toEqual({ ref: 'REQ-3', effortIt: 12.5 });
  });

  it('does not open a request from its address without the right to read requests', async () => {
    auth.requests = false;
    api.get.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: draft });
    renderAt('/portfolio/planning?view=board&request=REQ-3');
    await screen.findByRole('button', { name: 'Simulation' });
    expect(screen.queryByRole('button', { name: 'Simulate a request' })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each(['masked', 'refused'])('clears the named board immediately on a %s draft', async (kind) => {
    api.get.mockResolvedValueOnce({ data: opening }).mockResolvedValueOnce({ data: draft });
    api.post.mockResolvedValueOnce({ data: simulation });
    renderAt('/portfolio/planning?view=board&request=REQ-3');
    fireEvent.click(await screen.findByRole('button', { name: 'Add to simulation' }));
    await screen.findByTestId('roadmap-panel');
    if (kind === 'masked') api.get.mockResolvedValueOnce({ data: { ...request, bands: {} } });
    else api.get.mockRejectedValueOnce({ response: { status: 403 } });
    api.get.mockResolvedValueOnce({ data: { ...opening, readsPersons: false, persons: [], capacity: [], weeks: [] } });
    fireEvent.click(button('Adjust effort'));
    expect(await screen.findByRole('alert')).toHaveTextContent('unavailable for simulation');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Payroll/)).toBeNull();
    expect(screen.queryByText(/Ada Lovelace/)).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('drops the previous request when the next calculation refuses access', async () => {
    api.post.mockResolvedValueOnce({ data: simulation });
    api.get.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: draft });
    renderAt('/portfolio/planning?view=board&request=REQ-3');
    fireEvent.click(await screen.findByRole('button', { name: 'Add to simulation' }));
    await screen.findByTestId('roadmap-panel');
    api.post.mockRejectedValueOnce({ response: { status: 404, data: { code: 'roadmap_request_unavailable' } } });
    choose('Simultaneous projects per person', '1');
    expect(await screen.findByRole('alert')).toHaveTextContent('unavailable for simulation');
    expect(screen.queryByText(/Payroll/)).toBeNull();
  });

  it('forgets previous search results when a comparison detects loss of request access', async () => {
    await explore();
    api.get.mockResolvedValueOnce({ data: { items: [{ id: 'r', item_number: 3, name: request.name }] } });
    api.get.mockResolvedValueOnce({ data: draft });
    api.post.mockResolvedValueOnce({ data: simulation });
    fireEvent.click(button('Simulate a request'));
    fireEvent.click(await screen.findByRole('option', { name: /Payroll/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add to simulation' }));
    await screen.findByTestId('roadmap-panel');
    api.post.mockRejectedValue({ response: { status: 404, data: { code: 'roadmap_request_unavailable' } } });
    fireEvent.click(button('Compare'));
    await screen.findByRole('button', { name: 'Simulation' });
    expect(screen.queryByText(/Payroll/)).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(4);
    api.post.mockResolvedValueOnce({ data: proposal });
    fireEvent.click(button('Simulation'));
    await screen.findByText('Simulation · Nothing saved');
    api.get.mockResolvedValueOnce({ data: { items: [{ id: 's', item_number: 4, name: 'Accounting' }] } });
    fireEvent.click(button('Simulate a request'));
    expect(await screen.findByRole('option', { name: /Accounting/ })).toBeVisible();
    expect(screen.queryByText(/Payroll/)).toBeNull();
  });

  it('tries a deadline on a real project and restores validation when it is cleared', async () => {
    await explore();
    fireEvent.click(row('Project 1'));
    const field = await screen.findByRole('textbox', { name: 'Test a deadline' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '17012027' } });
    fireEvent.blur(field);
    await screen.findByText(/PRJ-1 · Trial deadline/);
    expect(api.post.mock.calls[1][1].trialDeadline).toEqual({ projectId: 'a', date: '2027-01-17' });
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    fireEvent.click(button('Clear date'));
    await screen.findByRole('button', { name: 'Validate' });
    expect(api.post.mock.calls[2][1].trialDeadline).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Clear date' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Test a deadline' })).toHaveValue('');
  });

  it('reopens a personal simulation only from the checked server response', async () => {
    const trialDeadline = { projectId: 'b', date: '2027-01-18' };
    api.post.mockResolvedValueOnce({ data: { ...proposal, resumed: { trialDeadline, rank: ['b', 'a'] } } });
    renderAt('/portfolio/planning?view=board#simulation=personal');
    await screen.findByText(/PRJ-2 · Trial deadline/);
    expect(api.post.mock.calls[0][1]).toEqual({ resume: 'personal' });
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    fireEvent.click(button('Remove trial deadline'));
    await waitFor(() => expect(api.post.mock.calls[1][1].rank).toEqual(['b', 'a']));
  });

  it('reports an outdated simulation without proposing or validating a substitute', async () => {
    api.post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'roadmap_simulation_unavailable' } } });
    renderAt('/portfolio/planning?view=board#simulation=outdated');
    expect(await screen.findByText(/simulation is unavailable or has changed/)).toBeVisible();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
  });

  it('moves a rank with Alt and the arrows, keeps focus and validates only the confirmed dates and rank', async () => {
    await explore();
    expect(screen.getByText('1 earlier · 0 later')).toBeVisible();
    row('Project 2').focus();
    fireEvent.keyDown(row('Project 2'), { altKey: true, key: 'ArrowUp' });
    await waitFor(() => expect(row('Project 2')).toHaveAccessibleName(/rank 1/i));
    expect(row('Project 2')).toHaveFocus();
    expect(api.post).toHaveBeenCalledTimes(2);
    api.post.mockResolvedValueOnce({ data: { ...opening, version: { number: 1, validatedAt: '2026-12-10', validatedBy: null } } });
    await confirm();
    await screen.findByText(/Version in force: 1/);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenLastCalledWith(path + '/validate', {
      rank: ['b', 'a'], settings: opening.settings, excludedProjectIds: [], basedOnVersion: null, weekZero: opening.weekZero,
      proposal: ['b', 'a'].map((projectId) => ({ projectId, start: '2026-12-07', end: '2026-12-25' })),
    }, { params: { tz: expect.any(String) } });
  });

  it('drags a row and drops the exploration without writing', async () => {
    await explore();
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(row('Project 1'), { dataTransfer });
    fireEvent.dragOver(row('Project 2'), { dataTransfer });
    expect(row('Project 2')).toHaveClass('rb-drop-after');
    fireEvent.drop(row('Project 2'), { dataTransfer });
    fireEvent.dragEnd(row('Project 1'));
    expect(screen.queryByText('Remove from simulation')).toBeNull();
    await waitFor(() => expect(row('Project 1')).toHaveAccessibleName(/rank 2/i));
    fireEvent.click(button('Back to planned dates'));
    await waitFor(() => expect(row('Project 1')).toHaveAccessibleName(/rank 1/i));
    expect(row('Project 1')).toHaveAttribute('draggable', 'false');
    expect(api.post.mock.calls.map(([url]) => url)).toEqual([path + '/propose', path + '/propose']);
  });

  it('can drop the only readable project out of the exploration and restore it', async () => {
    auth.member = auth.reports = false;
    const restricted = { ...data, launch: 'propose', readsPersons: false, persons: [] };
    api.post.mockResolvedValueOnce({ data: restricted })
      .mockResolvedValueOnce({ data: { ...restricted, projects: [data.projects[1]], excludedProjectIds: ['a'] } })
      .mockResolvedValueOnce({ data: restricted });
    await explore();
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(row('cannot read'), { dataTransfer });
    expect(screen.queryByText('Remove from simulation')).toBeNull();
    const project = row('Project 12');
    expect(project).not.toHaveAttribute('aria-keyshortcuts');
    fireEvent.dragStart(project, { dataTransfer });
    const zone = screen.getByText('Remove from simulation');
    expect(zone).toBeVisible();
    fireEvent.dragOver(zone, { dataTransfer });
    expect(zone).toHaveClass('rb-remove-over');
    fireEvent.drop(zone, { dataTransfer });
    expect(screen.queryByText('Remove from simulation')).toBeNull();
    const restore = await screen.findByRole('button', { name: 'Restore PRJ-12 Project 12' });
    expect(api.post.mock.calls[1][1].excludedProjectIds).toEqual(['a']);
    fireEvent.click(restore);
    await screen.findByRole('option', { name: /Project 12/ });
    expect(api.post.mock.calls[2][1].excludedProjectIds).toEqual([]);
    expect(JSON.stringify(api.post.mock.calls)).not.toContain('hidden-1');
  });

  it('ignores links, leaving the target, cancelled drags and drops outside it', async () => {
    await explore();
    const dataTransfer = { setData: vi.fn() };
    const project = row('Project 1');
    fireEvent.dragStart(within(project).getByRole('link'), { dataTransfer });
    expect(screen.queryByText('Remove from simulation')).toBeNull();
    fireEvent.dragStart(project, { dataTransfer });
    const zone = screen.getByText('Remove from simulation');
    fireEvent.dragOver(zone, { dataTransfer });
    fireEvent.dragLeave(zone);
    expect(zone).not.toHaveClass('rb-remove-over');
    fireEvent.drop(document.body, { dataTransfer });
    fireEvent.dragEnd(project);
    expect(zone).not.toBeInTheDocument();
    fireEvent.dragStart(project, { dataTransfer });
    fireEvent.dragOver(screen.getByText('Remove from simulation'), { dataTransfer });
    fireEvent.keyDown(project, { key: 'Escape' });
    expect(screen.queryByText('Remove from simulation')).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('does not flash a formerly readable name while returning to planned dates', async () => {
    auth.member = auth.reports = false;
    const restricted = { ...data, readsPersons: false, persons: [] };
    api.post.mockResolvedValueOnce({ data: { ...restricted, launch: 'propose' } });
    // Record every commit, including one that might disappear before the spinner is drawn.
    const named: boolean[] = [];
    renderAt('/portfolio/planning', () => { named.push(document.body.textContent?.includes('Project 2') ?? false); });
    fireEvent.click(await screen.findByRole('button', { name: 'Simulation' }));
    await screen.findByRole('option', { name: /cannot read/ });
    expect(named).toContain(true);
    named.length = 0;
    let finish!: (value: unknown) => void;
    api.get.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('Back to planned dates'));
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Project 2')).toBeNull();
    await screen.findByRole('progressbar');
    expect(named).not.toContain(true);
    await act(async () => finish({ data: restricted }));
    await screen.findByRole('option', { name: /cannot read/ });
    expect(named).not.toContain(true);
  });

  it('requires every removed project back before validating', async () => {
    await explore();
    fireEvent.click(row('Project 1'));
    fireEvent.click(button('Remove from simulation'));
    const restore = await screen.findByRole('button', { name: 'Restore PRJ-1 Project 1' });
    expect(screen.getByText('Restore all removed projects before copying the link or validating.')).toBeVisible();
    expect(button('Copy link')).toBeDisabled();
    expect(button('Validate')).toBeDisabled();
    expect(api.post.mock.calls[1][1].excludedProjectIds).toEqual(['a']);
    fireEvent.click(restore);
    await waitFor(() => expect(button('Validate')).toBeEnabled());
    expect(api.post.mock.calls[2][1].excludedProjectIds).toEqual([]);
    expect(row('Project 1')).toBeVisible();
  });

  it.each(['admin', 'member'] as const)('explores without validation when missing %s', async (right) => {
    auth[right] = false;
    await explore();
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    expect(button('Compare')).toBeEnabled();
  });

  it('skips masked projects in the order and never offers to remove them', async () => {
    auth.member = auth.reports = false;
    const restricted = { ...proposal, readsPersons: false, persons: [], projects: [opening.projects[0], data.projects[1], opening.projects[1]] };
    api.get.mockResolvedValue({ data: { ...restricted, launch: 'open' } });
    api.post.mockResolvedValue({ data: restricted });
    await explore();
    fireEvent.click(row('cannot read'));
    expect(screen.queryByRole('button', { name: 'Remove from simulation' })).toBeNull();
    fireEvent.keyDown(row('Project 1'), { altKey: true, key: 'ArrowDown' });
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post.mock.calls[1][1].rank).toEqual(['b', 'a']);
    expect(JSON.stringify(api.post.mock.calls)).not.toContain('hidden-1');
  });

  it.each([
    ['roadmap_changed', 'Projects changed: 1 (PRJ-1)'],
    ['roadmap_version_moved', 'Another roadmap was validated'],
    ['roadmap_week_moved', 'A new week has started'],
  ])('explains %s and recalculates without resubmitting', async (code, message) => {
    await explore();
    api.post.mockRejectedValueOnce({ response: { status: 409, data: { code, params: { total: 1, projects: 'PRJ-1' } } } });
    await confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(button('Validate')).toBeDisabled();
    fireEvent.click(button('Run simulation again'));
    await waitFor(() => expect(button('Validate')).toBeEnabled());
    if (code === 'roadmap_version_moved') expect(api.post.mock.calls[2][1]).toEqual({});
    expect(api.post.mock.calls.map(([url]) => url)).toEqual([path + '/propose', path + '/validate', path + '/propose']);
  });

  it('compares one setting at a time on request, and stops comparing on a new gesture', async () => {
    await explore();
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(button('Compare'));
    const table = await screen.findByRole('table', { name: 'Simultaneous projects per person' });
    expect(within(table).getAllByText('1 of 1')).toHaveLength(3);
    expect(api.post.mock.calls.slice(1).map(([, body]) => body.settings)).toEqual([
      { ...opening.settings, maxParallel: 1 }, { ...opening.settings, maxParallel: 3 },
      { ...opening.settings, allowPause: false }, { ...opening.settings, countBusinessEffort: true }, opening.settings,
    ]);
    choose('Count business effort', 'Yes');
    await waitFor(() => expect(button('Compare')).toBeEnabled());
    expect(screen.queryByRole('table')).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(7);
  });

  it('starts on current settings and requires a fresh proposal when another version appears during a gesture', async () => {
    const version = { number: 2, validatedAt: '2026-12-10', validatedBy: null };
    await explore();
    expect(api.post.mock.calls[0][1]).toEqual({});
    api.post.mockResolvedValueOnce({ data: { ...proposal, version } });
    choose('Simultaneous projects per person', '1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Another roadmap was validated');
    expect(button('Validate')).toBeDisabled();
    expect(button('3')).toBeDisabled();
    api.post.mockResolvedValueOnce({ data: { ...proposal, version, settings: { ...opening.settings, maxParallel: 3 } } });
    fireEvent.click(button('Run simulation again'));
    await waitFor(() => expect(button('Validate')).toBeEnabled());
    expect(api.post.mock.calls[2][1]).toEqual({});
    expect(button('3')).toHaveAttribute('aria-pressed', 'true');
  });

  it('checks for portfolio changes after the last variant even when the version stays the same', async () => {
    await explore();
    let finish!: (value: unknown) => void;
    api.post.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button('Compare'));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(5));
    expect(api.post.mock.calls.slice(1).every(([, body]) => body.settings.maxParallel !== 2
      || !body.settings.allowPause || body.settings.countBusinessEffort)).toBe(true);
    api.post.mockResolvedValueOnce({ data: { ...proposal, idleTotal: 7 } });
    await act(async () => finish({ data: proposal }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The portfolio, week or version has changed');
    expect(screen.queryByRole('table')).toBeNull();
    expect(button('Validate')).toBeDisabled();
    fireEvent.click(button('Run simulation again'));
    await waitFor(() => expect(button('Validate')).toBeEnabled());
    expect(api.post.mock.calls[6][1]).toEqual({});
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops removed names immediately when Compare reveals a loss of access', async () => {
    auth.member = auth.reports = false;
    await explore();
    fireEvent.click(row('Project 2'));
    fireEvent.click(button('Remove from simulation'));
    await screen.findByRole('button', { name: 'Restore PRJ-2 Project 2' });
    api.post.mockResolvedValue({ data: { ...data, launch: 'propose', readsPersons: false, persons: [], excludedProjectIds: [] } });
    fireEvent.click(button('Compare'));
    await screen.findByRole('alert');
    expect(screen.queryByText(/Project 2/)).toBeNull();
    expect(button('Compare')).toBeDisabled();
  });

  it('preserves a removed slot even when the first move is made after the removal', async () => {
    const projects = ['a', 'b', 'c', 'd'].map((id, i) => project(id, i + 1));
    api.post.mockImplementation(async (_, body) => ({
      data: {
        ...proposal, excludedProjectIds: body.excludedProjectIds,
        projects: (body.rank ?? ['a', 'b', 'c', 'd']).filter((id: string) => !body.excludedProjectIds?.includes(id))
          .map((id: string, i: number) => ({ ...projects.find((p) => p.id === id), rank: i + 1 })),
      },
    }));
    await explore();
    fireEvent.click(row('Project 2'));
    fireEvent.click(button('Remove from simulation'));
    const restore = await screen.findByRole('button', { name: 'Restore PRJ-2 Project 2' });
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(row('Project 4'), { dataTransfer });
    fireEvent.dragOver(row('Project 1'), { dataTransfer });
    expect(row('Project 1')).toHaveClass('rb-drop');
    fireEvent.drop(row('Project 1'), { dataTransfer });
    await waitFor(() => expect(row('Project 4')).toHaveAccessibleName(/rank 1/i));
    fireEvent.click(restore);
    await waitFor(() => expect(button('Validate')).toBeEnabled());
    expect(api.post.mock.calls[3][1].rank).toEqual(['d', 'b', 'a', 'c']);
  });

  it('forgets a removed project after participation is lost, including in the next request', async () => {
    auth.member = auth.reports = false;
    await explore();
    fireEvent.keyDown(row('Project 2'), { altKey: true, key: 'ArrowUp' });
    await waitFor(() => expect(row('Project 2')).toHaveAccessibleName(/rank 1/i));
    fireEvent.click(row('Project 2'));
    fireEvent.click(button('Remove from simulation'));
    await screen.findByRole('button', { name: 'Restore PRJ-2 Project 2' });
    api.post.mockResolvedValue({ data: { ...data, launch: 'propose', readsPersons: false, persons: [], excludedProjectIds: [] } });
    choose('Simultaneous projects per person', '3');
    await screen.findByRole('option', { name: /cannot read/ });
    expect(screen.queryByText(/Project 2/)).toBeNull();
    choose('Count business effort', 'Yes');
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(5));
    expect(api.post.mock.calls[4][1]).toMatchObject({ rank: ['a'], excludedProjectIds: [] });
  });

  it('can retry a comparison failure without changing the displayed proposal', async () => {
    await explore();
    api.post.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(button('Compare'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not compare settings.');
    fireEvent.click(button('common:buttons.retry'));
    await screen.findByRole('table', { name: 'Count business effort' });
    expect(button('2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('clears a newly masked id from the order before comparing or changing settings', async () => {
    auth.member = auth.reports = false;
    await explore();
    api.post.mockResolvedValue({ data: { ...data, launch: 'propose', readsPersons: false, persons: [] } });
    fireEvent.keyDown(row('Project 1'), { altKey: true, key: 'ArrowDown' });
    await screen.findByRole('option', { name: /cannot read/ });
    fireEvent.click(button('Compare'));
    await screen.findByRole('table', { name: 'Count business effort' });
    for (const [, body] of api.post.mock.calls.slice(2)) expect(body.rank).toEqual(['a']);
  });

  it('confirms a cleared end and submits the actual week, version and null dates shown', async () => {
    const version = { number: 7, validatedAt: '2026-12-10', validatedBy: null };
    const plan = {
      ...proposal, version, weekZero: '2026-12-14',
      projects: [project('a', 1, { start: '2026-12-14', end: null }), project('b', 2, { start: null, end: null })],
    };
    api.post.mockResolvedValueOnce({ data: plan });
    await explore();
    fireEvent.click(button('Validate'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('The simulation will become the current roadmap.');
    expect(dialog).toHaveTextContent('its planned end will be cleared');
    expect(api.post).toHaveBeenCalledTimes(1);
    api.post.mockResolvedValueOnce({ data: opening });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Validate' }));
    await screen.findByRole('button', { name: 'Simulation' });
    expect(api.post.mock.calls[1][1]).toEqual({
      settings: proposal.settings, basedOnVersion: 7, weekZero: '2026-12-14', excludedProjectIds: [],
      proposal: [{ projectId: 'a', start: '2026-12-14', end: null }, { projectId: 'b', start: null, end: null }],
    });
  });

  it('keeps the most recent settings when responses arrive out of order', async () => {
    await explore();
    let finish!: (value: unknown) => void;
    api.post.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    choose('Simultaneous projects per person', '3');
    await waitFor(() => expect(button('Validate')).toBeDisabled());
    choose('Allow a project to be paused', 'No');
    await waitFor(() => expect(button('Validate')).toBeEnabled());
    await act(async () => finish({ data: proposal }));
    expect(button('3')).toHaveAttribute('aria-pressed', 'true');
    expect(api.post.mock.calls[2][1].settings).toEqual({ ...opening.settings, maxParallel: 3, allowPause: false });
  });

  it('keeps the last board on calculation failure and retries the failed change', async () => {
    await explore();
    api.post.mockRejectedValueOnce(new Error('offline'));
    choose('Simultaneous projects per person', '1');
    expect(await screen.findByRole('alert')).toHaveTextContent('The plan could not be calculated.');
    expect(button('Validate')).toBeDisabled();
    expect(button('2')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button('common:buttons.retry'));
    await waitFor(() => expect(button('Validate')).toBeEnabled());
    expect(button('1')).toHaveAttribute('aria-pressed', 'true');
  });

  it('reads a saved version, filters later finishes and simulates its full order without writing', async () => {
    const version = { number: 2, validatedAt: '2026-12-10', validatedBy: null };
    const settings = { ...opening.settings, maxParallel: 1 };
    const versions = [2, 1, 0].map((number) => ({ number, savedAt: '2026-12-10', author: null }));
    const projects = [
      { id: 'b', ref: 'PRJ-2', name: 'Moved', start: null, end: '2026-12-01', currentEnd: '2026-12-28' },
      { id: 'a', ref: 'PRJ-1', name: 'Unchanged', start: null, end: '2026-12-01', currentEnd: '2026-12-01' },
    ];
    api.get.mockResolvedValueOnce({ data: { ...opening, version } })
      .mockResolvedValueOnce({ data: { versions, snapshot: { number: 2, projects: [], settings } } })
      .mockResolvedValueOnce({ data: { versions, snapshot: { number: 1, projects, settings } } });
    api.post.mockResolvedValueOnce({ data: { ...proposal, version, settings } });
    renderAt('/portfolio/planning?view=board');
    fireEvent.click(await screen.findByRole('button', { name: 'Versions' }));
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Versions' }));
    fireEvent.click(await screen.findByRole('option', { name: /Version 1/ }));
    expect(await screen.findByText('PRJ-1 Unchanged')).toBeVisible();
    expect(api.get).toHaveBeenLastCalledWith(path + '/versions', expect.objectContaining({ params: { version: 1 } }));
    fireEvent.click(button('Later finishes (1)'));
    expect(screen.queryByText('PRJ-1 Unchanged')).toBeNull();
    expect(screen.getByText('PRJ-2 Moved')).toBeVisible();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(button('Simulate from this version'));
    expect(await screen.findByRole('button', { name: 'Validate' })).toBeEnabled();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0].slice(0, 2)).toEqual([path + '/propose', { settings, rank: ['b', 'a'], excludedProjectIds: [] }]);
  });
});
