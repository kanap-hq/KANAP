import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import ProjectWorkspacePage from './ProjectWorkspacePage';

const get = vi.hoisted(() => vi.fn());
const navParams = vi.hoisted(() => [] as Array<{ extraParams?: Record<string, string | undefined> }>);

const stableT = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
const hasLevel = vi.hoisted(() => vi.fn((_resource: string, _level: string) => true));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel, profile: { id: 'u-1' } }),
}));
vi.mock('./workspace/CostsTab', () => ({
  default: (props: { kind: string; id: string }) => <div data-testid="costs-tab">{`${props.kind}:${props.id}`}</div>,
}));
const patch = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
vi.mock('../../lib/viewerTimeZone', () => ({ viewerTimeZone: () => 'Pacific/Auckland' }));
vi.mock('../../api', () => ({ default: { get, post, patch, delete: vi.fn() } }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../hooks/useProjectNav', () => ({
  useProjectNav: (params: unknown) => {
    navParams.push(params as { extraParams?: Record<string, string | undefined> });
    return { total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null, nextId: null };
  },
}));
vi.mock('../../hooks/useClassificationDefaults', () => ({
  useClassificationDefaults: () => ({ data: null, isLoading: false }),
}));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));
vi.mock('./workspace/portfolioRelations', () => ({
  portfolioLinksKey: (entity: string, id: string) => ['portfolio-links', entity, id],
  usePortfolioRelationsBadge: () => 0,
}));
// The shell's layout is covered by its own tests: here it lays its slots out plainly.
vi.mock('./workspace/PortfolioDetailWorkspaceShell', () => ({
  default: (props: any) => (
    <div>
      <h1>{props.title || props.titleFallback}</h1>
      <div data-testid="workspace-notices">{props.notices}</div>
      <div data-testid="workspace-metadata">{props.metadata}</div>
      <div data-testid="workspace-actions">{props.actions}</div>
      <div role="tablist">
        {props.tabs.map((tab: any) => (
          <button key={tab.key} role="tab" disabled={tab.disabled} onClick={() => props.onTabChange(tab.key)}>{tab.label}</button>
        ))}
      </div>
      <main>{props.children}</main>
      <aside>{props.properties}</aside>
    </div>
  ),
}));
// The panel is a button that starts the project, for the costs read below.
vi.mock('./workspace/project/ProjectPropertyPanel', () => ({
  default: (props: { onStatusChange: (value: string) => void }) => (
    <button type="button" onClick={() => props.onStatusChange('in_progress')}>start</button>
  ),
}));
// The status dialog confirms at once: the status change, for the costs read below.
vi.mock('./components/StatusChangeDialog', () => ({
  default: (props: { open: boolean; onConfirm: (options: { isDecision: boolean }) => void }) => (
    props.open ? <button type="button" onClick={() => props.onConfirm({ isDecision: false })}>confirm status</button> : null
  ),
}));
vi.mock('./workspace/project/ProjectSummaryTab', () => ({
  default: (props: { canEditManagedDocs: boolean }) => (
    <div data-testid="project-summary" data-edit-docs={String(props.canEditManagedDocs)} />
  ),
}));
vi.mock('./editors/ProjectTasksPanel', () => ({
  default: (props: { disabled: boolean }) => <div data-testid="project-tasks" data-disabled={String(props.disabled)} />,
}));
// The Activity tab is a button that adds a decision carrying a new status.
const DECISION = { content: 'Go', context: null, is_decision: true, decision_outcome: 'go', new_status: 'in_progress' };
vi.mock('./workspace/project/ProjectActivityTab', () => ({
  default: (props: { onAddComment: (data: typeof DECISION) => Promise<void> }) => (
    <div data-testid="project-activity">
      <button type="button" onClick={() => { void props.onAddComment(DECISION); }}>decide</button>
    </div>
  ),
}));
vi.mock('../../components/workspace/SendLinkButton', () => ({ default: () => null }));
// A picker is a button that picks `u-2`: the header's IT lead change, for the effort reads below.
vi.mock('../../components/workspace/MetadataUserPicker', () => ({
  default: (props: { label: string; onChange: (value: string) => void }) => (
    <button type="button" onClick={() => props.onChange('u-2')}>{props.label}</button>
  ),
  formatMetadataUserName: () => '',
}));
vi.mock('./workspace/project/ProjectEffortTab', () => ({
  default: (props: { itAllocationData?: { version?: number } | null; projectId: string }) => (
    <div data-testid="project-effort" data-project={props.projectId} data-it-version={String(props.itAllocationData?.version ?? '')} />
  ),
}));
// The Timeline tab holds the project's dates: one button moves the planned end, another sets a
// deadline, and the tab shows the deadline it holds.
vi.mock('./workspace/project/ProjectTimelineTab', () => ({
  default: (props: { form: { deadline?: string | null }; onUpdate: (patch: Record<string, unknown>) => void; projectId: string }) => (
    <div data-testid="project-timeline" data-project={props.projectId}>
      <button type="button" onClick={() => props.onUpdate({ planned_end: '2027-06-30' })}>planned end</button>
      <button type="button" onClick={() => props.onUpdate({ deadline: '2026-01-15' })}>deadline</button>
      <span data-testid="timeline-deadline">{props.form?.deadline ?? ''}</span>
    </div>
  ),
}));
vi.mock('../../components/history/RecordHistoryTab', () => ({
  default: (props: { table: string; recordId: string }) => <div data-testid="record-history">{`${props.table}:${props.recordId}`}</div>,
}));

const PROJECT = { id: 'proj-1', item_number: 7, name: 'Data platform', status: 'planned', origin: 'fast_track', activities: [] };

function Location() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function BackButton() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>step back</button>;
}

function renderPage(entry: string | string[], client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const entries = Array.isArray(entry) ? entry : [entry];
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
            <Location />
            <BackButton />
            <Routes>
              <Route path="/start" element={<div data-testid="start" />} />
              <Route path="/portfolio/projects/:id/:tab" element={<ProjectWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const location = () => screen.getByTestId('location').textContent;

describe('ProjectWorkspacePage history', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1' || url === '/portfolio/projects/PRJ-7') return { data: PROJECT };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  });

  it('puts the History tab last and renders the project history on it', async () => {
    renderPage('/portfolio/projects/proj-1/history');
    expect(await screen.findByTestId('record-history')).toHaveTextContent('portfolio_projects:proj-1');
    const tabs = screen.getAllByRole('tab');
    expect(tabs[tabs.length - 1]).toHaveTextContent('portfolio:labels.history');
    expect((tabs[tabs.length - 1] as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('project-summary')).toBeNull();
  });

  it('disables the History tab while the project is created, and shows no history', async () => {
    renderPage('/portfolio/projects/new/summary');
    expect(await screen.findByTestId('project-summary')).toBeInTheDocument();
    const history = screen.getByRole('tab', { name: 'portfolio:labels.history' }) as HTMLButtonElement;
    expect(history.disabled).toBe(true);
    expect(screen.queryByTestId('record-history')).toBeNull();
  });

  it('asks the neighbours of every status when opened from the list, as its status filter decides', async () => {
    navParams.length = 0;
    renderPage('/portfolio/projects/proj-1/history?projectScope=all&sort=name%3AASC');
    await screen.findByTestId('record-history');
    expect(navParams[navParams.length - 1].extraParams).toEqual({ status: 'all' });
  });

  it('keeps the server default for the neighbours when opened from elsewhere', async () => {
    navParams.length = 0;
    renderPage('/portfolio/projects/proj-1/history');
    await screen.findByTestId('record-history');
    expect(navParams[navParams.length - 1].extraParams).toBeUndefined();
  });
});

describe('ProjectWorkspacePage contribution', () => {
  const serve = (project: Record<string, unknown>) => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1' || url === '/portfolio/projects/PRJ-7') return { data: project };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  };

  // The person holds the contributor level (every level here) but the project read says the
  // server refuses their contributions to this project.
  it('offers no task and no managed document edit when the project read refuses contributions', async () => {
    serve({ ...PROJECT, can_contribute: false });
    renderPage('/portfolio/projects/proj-1/tasks');
    expect(await screen.findByTestId('project-tasks')).toHaveAttribute('data-disabled', 'true');
    serve({ ...PROJECT, can_contribute: false });
    renderPage('/portfolio/projects/proj-1/summary');
    expect(await screen.findByTestId('project-summary')).toHaveAttribute('data-edit-docs', 'false');
  });

  it('offers them when the project read allows contributions', async () => {
    serve({ ...PROJECT, can_contribute: true });
    renderPage('/portfolio/projects/proj-1/tasks');
    expect(await screen.findByTestId('project-tasks')).toHaveAttribute('data-disabled', 'false');
  });
});

// A project's address names it by its reference (`PRJ-7`): an address by uuid moves to it through
// the router, and stays there through a tab change and a step back.
describe('ProjectWorkspacePage, project that does not exist', () => {
  it('says so and leads back to the list, without an empty record', async () => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/PRJ-99') throw { response: { status: 404 } };
      return { data: {} };
    });
    renderPage('/portfolio/projects/PRJ-99/summary');
    expect(await screen.findByText('portfolio:workspace.project.messages.notFound')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'portfolio:projects.backToList' })).toHaveAttribute('href', '/portfolio/projects');
    expect(screen.queryByRole('tablist')).toBeNull();
  });
});

describe('ProjectWorkspacePage address', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1' || url === '/portfolio/projects/PRJ-7') return { data: PROJECT };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  });

  it('moves an address by uuid to the reference, keeping its tab and its query', async () => {
    renderPage(['/start', '/portfolio/projects/proj-1/summary?projectScope=all&sort=name%3AASC']);
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-7/summary?projectScope=all&sort=name%3AASC'));
    expect(screen.getByTestId('project-summary')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'portfolio:labels.history' }));
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-7/history?projectScope=all&sort=name%3AASC'));
    expect(await screen.findByTestId('record-history')).toHaveTextContent('portfolio_projects:proj-1');
    fireEvent.click(screen.getByRole('button', { name: 'step back' }));
    await waitFor(() => expect(location()).toBe('/portfolio/projects/PRJ-7/summary?projectScope=all&sort=name%3AASC'));
    // The step back reaches the page before the project, never its uuid address.
    fireEvent.click(screen.getByRole('button', { name: 'step back' }));
    await waitFor(() => expect(location()).toBe('/start'));
  });

  it('leaves an address by reference as it is', async () => {
    renderPage('/portfolio/projects/PRJ-7/summary');
    expect(await screen.findByTestId('project-summary')).toBeInTheDocument();
    expect(location()).toBe('/portfolio/projects/PRJ-7/summary');
    expect(get).not.toHaveBeenCalledWith('/portfolio/projects/proj-1', expect.anything());
  });
});

// The effort and timeline reads are keyed by the project's uuid: the gestures that change them
// (a lead, the team, a task moved) invalidate them by the uuid, while the address is `PRJ-7`.
describe('ProjectWorkspacePage reads under the address PRJ-7', () => {
  let itVersion = 0;
  beforeEach(() => {
    itVersion = 0;
    get.mockReset();
    patch.mockReset();
    patch.mockResolvedValue({ data: {} });
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1' || url === '/portfolio/projects/PRJ-7') return { data: PROJECT };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      if (url.endsWith('/effort-allocations/it')) {
        itVersion += 1;
        return { data: { version: itVersion, url } };
      }
      return { data: {} };
    });
  });

  it('reads the effort of the project by its uuid, and reads it again when the IT lead changes', async () => {
    renderPage('/portfolio/projects/PRJ-7/effort');
    const effort = await screen.findByTestId('project-effort');
    await waitFor(() => expect(effort).toHaveAttribute('data-it-version', '1'));
    fireEvent.click(screen.getByRole('button', { name: 'portfolio:workspace.project.fields.itLead' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/portfolio/projects/PRJ-7', { it_lead_id: 'u-2' }));
    await waitFor(() => expect(screen.getByTestId('project-effort')).toHaveAttribute('data-it-version', '2'));
    expect(screen.getByTestId('project-effort')).toHaveAttribute('data-project', 'proj-1');
    expect(get).toHaveBeenCalledWith('/portfolio/projects/proj-1/effort-allocations/it');
  });

  it('hands the timeline the project uuid', async () => {
    renderPage('/portfolio/projects/PRJ-7/timeline');
    expect(await screen.findByTestId('project-timeline')).toHaveAttribute('data-project', 'proj-1');
  });
});

describe('ProjectWorkspacePage schedule dates', () => {
  beforeEach(() => {
    hasLevel.mockImplementation(() => true);
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1' || url === '/portfolio/projects/PRJ-7') return { data: { ...PROJECT, not_before: '2026-03-01', deadline: '2026-06-30' } };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  });

  // The server reads the project the same after the refusal: the tab still goes back to it.
  it('shows the refusal of a deadline before the not-before date, and puts the stored deadline back', async () => {
    patch.mockReset();
    patch.mockRejectedValue({ response: { status: 400, data: { code: 'not_before_after_deadline', message: 'refused' } } });
    renderPage('/portfolio/projects/proj-1/timeline');
    await waitFor(() => expect(screen.getByTestId('timeline-deadline')).toHaveTextContent('2026-06-30'));
    fireEvent.click(screen.getByRole('button', { name: 'deadline' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith(expect.any(String), { deadline: '2026-01-15' }));
    expect(await screen.findByTestId('workspace-notices')).toHaveTextContent('errors:not_before_after_deadline');
    await waitFor(() => expect(screen.getByTestId('timeline-deadline')).toHaveTextContent('2026-06-30'));
  });
});

describe('ProjectWorkspacePage costs', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1') return { data: PROJECT };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  });

  it('shows the Costs tab after Effort to whoever holds the costs right', async () => {
    hasLevel.mockImplementation(() => true);
    renderPage('/portfolio/projects/proj-1/costs');
    expect(await screen.findByTestId('costs-tab')).toHaveTextContent('projects:proj-1');
    const names = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(names.indexOf('portfolio:labels.costs')).toBe(names.indexOf('portfolio:labels.progress') + 1);
  });

  it('hides the tab without the right, and leads its address to the summary', async () => {
    hasLevel.mockImplementation((resource: string) => resource !== 'portfolio_costs');
    renderPage('/portfolio/projects/proj-1/costs');
    await waitFor(() => expect(location()).toBe('/portfolio/projects/proj-1/summary'));
    expect(screen.queryByRole('tab', { name: 'portfolio:labels.costs' })).toBeNull();
    expect(screen.queryByTestId('costs-tab')).toBeNull();
    hasLevel.mockImplementation(() => true);
  });

  it('reads the costs again when the planned end is saved on the Timeline tab', async () => {
    hasLevel.mockImplementation(() => true);
    patch.mockReset();
    patch.mockResolvedValue({ data: {} });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderPage('/portfolio/projects/proj-1/timeline', client);
    await screen.findByTestId('project-timeline');
    fireEvent.click(screen.getByRole('button', { name: 'planned end' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith(expect.any(String), { planned_end: '2027-06-30' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['portfolio-costs'] }), { timeout: 2_000 });
  });

  it('reads the costs and the History again after a status change, which may freeze the budget', async () => {
    hasLevel.mockImplementation(() => true);
    patch.mockReset();
    patch.mockResolvedValue({ data: {} });
    // The page reads the project by its address, the uuid then the reference.
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1' || url === '/portfolio/projects/PRJ-7') return { data: PROJECT };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderPage('/portfolio/projects/proj-1/costs', client);
    await screen.findByTestId('costs-tab');
    fireEvent.click(screen.getByRole('button', { name: 'start' }));
    fireEvent.click(await screen.findByRole('button', { name: 'confirm status' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ status: 'in_progress' }), expect.anything()));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['portfolio-costs'] }), { timeout: 2_000 });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['record-history', 'portfolio_projects', 'proj-1'] });
    // The actual start is the day of the person: the browser's zone goes with the status.
    expect(patch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ status: 'in_progress' }),
      { params: { tz: 'Pacific/Auckland' } },
    );
  });

  it('sends the zone of the browser with a decision that carries a new status', async () => {
    hasLevel.mockImplementation(() => true);
    post.mockReset();
    post.mockResolvedValue({ data: {} });
    // Opened by its reference: the address does not change under the click.
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/PRJ-7') return { data: PROJECT };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
    renderPage('/portfolio/projects/PRJ-7/summary');
    fireEvent.click(await screen.findByRole('button', { name: 'decide' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith(
      '/portfolio/projects/PRJ-7/comments',
      DECISION,
      { params: { tz: 'Pacific/Auckland' } },
    ));
  });
});

describe('ProjectWorkspacePage without the tasks right', () => {
  it('hides the Tasks tab, leads its address to the summary and asks for no task', async () => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1' || url === '/portfolio/projects/PRJ-7') return { data: PROJECT };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
    hasLevel.mockImplementation((resource: string) => resource !== 'tasks');
    const view = renderPage('/portfolio/projects/proj-1/tasks');
    await waitFor(() => expect(location()).toMatch(/\/summary$/));
    expect(screen.queryByRole('tab', { name: 'portfolio:labels.tasks' })).toBeNull();
    view.unmount();
    renderPage('/portfolio/projects/proj-1/effort');
    expect(await screen.findByTestId('project-effort')).toBeInTheDocument();
    await waitFor(() => expect(get).toHaveBeenCalledWith('/portfolio/projects/proj-1/effort-allocations/it'));
    expect(get.mock.calls.map(([url]) => String(url)).filter((url) => /\/tasks(\/|$)/.test(url))).toEqual([]);
    hasLevel.mockImplementation(() => true);
  });
});

describe('ProjectWorkspacePage, see in the roadmap', () => {
  const serve = (project: Record<string, unknown>) => {
    get.mockReset();
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/projects/proj-1') return { data: project };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], streams: [] } };
      return { data: {} };
    });
  };
  const roadmapLink = () => within(screen.getByTestId('workspace-actions')).queryByRole('link', { name: 'planning.board.seeInRoadmap' });

  it('leads to the roadmap with the project selected, by its reference', async () => {
    hasLevel.mockImplementation(() => true);
    serve(PROJECT);
    renderPage('/portfolio/projects/proj-1/summary');
    await waitFor(() => expect(roadmapLink()).toHaveAttribute('href', '/portfolio/planning?view=board&project=PRJ-7'));
  });

  it('is not offered for a project the roadmap does not read, nor without the planning', async () => {
    hasLevel.mockImplementation(() => true);
    serve({ ...PROJECT, status: 'done' });
    const view = renderPage('/portfolio/projects/proj-1/summary');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/portfolio/projects/proj-1', expect.anything()));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(roadmapLink()).toBeNull();
    view.unmount();
    hasLevel.mockImplementation((resource: string) => resource !== 'portfolio_planning');
    serve(PROJECT);
    renderPage('/portfolio/projects/proj-1/summary');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/portfolio/projects/proj-1', expect.anything()));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(roadmapLink()).toBeNull();
    hasLevel.mockImplementation(() => true);
  });
});
