import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

const auth = vi.hoisted(() => ({ contributor: true, projects: true, reports: true }));
const navigate = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
}));
const gantt = vi.hoisted(() => ({
  readonly: undefined as boolean | undefined,
  onUpdateTask: undefined as undefined | ((ev: unknown) => Promise<void> | void),
  onShowEditor: undefined as undefined | ((ev: { id?: string }) => boolean),
}));

vi.mock('../../api', () => ({ default: api }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => {
      if (resource === 'portfolio_projects') return level === 'reader' ? auth.projects : level === 'contributor' && auth.contributor;
      if (resource === 'portfolio_reports') return level === 'reader' && auth.reports;
      return resource === 'portfolio_planning' && level === 'reader';
    },
  }),
}));
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});
vi.mock('@svar-ui/react-gantt/style.css', () => ({}));
vi.mock('@svar-ui/react-gantt', () => ({
  registerScaleUnit: () => undefined,
  Gantt: (props: { readonly?: boolean; init?: (api: unknown) => void }) => {
    gantt.readonly = props.readonly;
    const chart = {
      exec: () => undefined,
      getState: () => ({ _scales: { width: 0 } }),
      on: (event: string, handler: (ev: unknown) => Promise<void> | void) => {
        if (event === 'update-task') gantt.onUpdateTask = handler;
      },
      intercept: (event: string, handler: (ev: { id?: string }) => boolean) => {
        if (event === 'show-editor') gantt.onShowEditor = handler;
      },
    };
    props.init?.(chart);
    return (
      <div data-testid="gantt" data-readonly={String(!!props.readonly)}>
        <div data-testid="gantt-bar" data-id=":prj-1" />
      </div>
    );
  },
}));

import PlanningPage from './PlanningPage';
import { exportProjectTimelineGanttAsPng } from './components/project-timeline-png';

vi.mock('./components/project-timeline-png', () => ({ exportProjectTimelineGanttAsPng: vi.fn() }));

const timeline = {
  projects: [{
    id: 'prj-1',
    name: 'Cheese track',
    status: 'planned',
    category_id: null,
    planned_start: '2026-03-02',
    planned_end: '2026-06-30',
    execution_progress: 0,
  }],
  dependencies: [],
  milestones: [],
  viewStart: '2026-03-01',
};

const emptyRoadmap = {
  launch: 'open', today: '2026-12-09', weekZero: '2026-12-07',
  settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false }, version: null,
  readsPersons: true, projects: [], onHold: [], notCounted: { businessDays: 0 },
  missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [] },
  capacity: [], weeks: [], teams: [], persons: [],
};

// The existing tests are the timeline's: they open its view.
function renderPage(path = '/portfolio/planning?view=timeline', staleTime = 0) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <PlanningPage />
          </MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

async function dragBar() {
  await act(async () => {
    await gantt.onUpdateTask?.({
      id: 'prj-1',
      inProgress: false,
      // The chart gives an exclusive end: the last day of this bar is 10 April.
      task: { start: new Date(2026, 2, 2), end: new Date(2026, 3, 11) },
    });
  });
}

describe('Planning timeline dates', () => {
  beforeEach(async () => {
    auth.contributor = true;
    navigate.mockReset();
    api.patch.mockReset();
    api.patch.mockResolvedValue({ data: {} });
    api.get.mockImplementation(async (url: string) => {
      if (String(url).includes('/planning/timeline')) return { data: timeline };
      return { data: [] };
    });
    gantt.readonly = undefined;
    gantt.onUpdateTask = undefined;
    gantt.onShowEditor = undefined;
    await i18n.loadNamespaces(['portfolio', 'errors']);
    await i18n.changeLanguage('en');
  });

  it('exports the filtered timeline and groups milestones with their project for a reader', async () => {
    auth.contributor = false;
    api.get.mockImplementation(async (url: string) => {
      if (!String(url).includes('/planning/timeline')) return { data: [] };
      return { data: {
        ...timeline,
        projects: [...timeline.projects, { ...timeline.projects[0], id: 'prj-2', name: 'Cellar' }],
        dependencies: [{ id: 'a', depends_on_project_id: 'prj-1', project_id: 'prj-2', dependency_type: 'blocks' }],
        milestones: [{ id: 'm', project_id: 'prj-1', name: 'Opening', target_date: '2026-03-16', status: 'pending' }],
      } };
    });
    renderPage();
    await screen.findByTestId('gantt');
    const toggle = screen.getByRole('checkbox', { name: i18n.t('portfolio:planning.filters.milestones') });
    if (!(toggle as HTMLInputElement).checked) fireEvent.click(toggle);
    const button = screen.getByRole('button', { name: 'Export as image' });
    fireEvent.click(button);
    const calls = vi.mocked(exportProjectTimelineGanttAsPng).mock.calls;
    expect(calls[0][0].rows.map((row) => row.text)).toEqual(['Cheese track', 'Opening', 'Cellar']);
    expect(calls[0][0].links).toEqual([expect.objectContaining({ source: 'prj-1', target: 'prj-2' })]);
    fireEvent.click(toggle);
    fireEvent.click(button);
    expect(calls[1][0].rows.map((row) => row.text)).toEqual(['Cheese track', 'Cellar']);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('locks the chart for a reader and still opens the project', async () => {
    auth.contributor = false;
    renderPage();
    expect(await screen.findByTestId('gantt')).toHaveAttribute('data-readonly', 'true');
    expect(gantt.readonly).toBe(true);

    await dragBar();
    expect(api.patch).not.toHaveBeenCalled();

    // A read-only chart sends no show-editor: the container handles the double-click.
    fireEvent.doubleClick(screen.getByTestId('gantt-bar'));
    expect(navigate).toHaveBeenCalledWith('/portfolio/projects/prj-1');
  });

  it('keeps dragging and opening for a contributor', async () => {
    renderPage();
    expect(await screen.findByTestId('gantt')).toHaveAttribute('data-readonly', 'false');
    expect(gantt.readonly).toBe(false);

    await dragBar();
    expect(api.patch).toHaveBeenCalledWith('/portfolio/projects/prj-1', {
      planned_start: '2026-03-02',
      planned_end: '2026-04-10',
    });

    gantt.onShowEditor?.({ id: 'prj-1' });
    expect(navigate).toHaveBeenCalledWith('/portfolio/projects/prj-1');
  });
});

describe('Planning status filter', () => {
  beforeEach(async () => {
    auth.contributor = true;
    api.get.mockReset();
    api.get.mockImplementation(async (url: string) => {
      if (String(url).includes('/planning/timeline')) return { data: timeline };
      return { data: [] };
    });
    await i18n.loadNamespaces(['portfolio', 'errors']);
    await i18n.changeLanguage('en');
  });

  const timelineStatuses = () => {
    const calls = api.get.mock.calls.filter(([url]) => String(url).includes('/planning/timeline'));
    return new URLSearchParams(String(calls[calls.length - 1][0]).split('?')[1]).getAll('status');
  };
  const field = () => screen.getByRole('combobox', { name: i18n.t('portfolio:planning.filters.status'), hidden: true });
  const label = (status: string) => i18n.t(`portfolio:statuses.project.${status}`);

  it('reads the statuses as text, sends those ticked, and sends none once every one is unticked', async () => {
    renderPage();
    await screen.findByTestId('gantt');
    expect(timelineStatuses()).toEqual(['planned', 'in_progress', 'in_testing']);
    expect(field().textContent).toBe(['planned', 'in_progress', 'in_testing'].map(label).join(', '));

    fireEvent.mouseDown(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: label('done') }));
    await waitFor(() => expect(timelineStatuses()).toEqual(['planned', 'in_progress', 'in_testing', 'done']));
    for (const status of ['planned', 'in_progress', 'in_testing', 'done']) {
      fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: label(status) }));
    }
    await waitFor(() => expect(timelineStatuses()).toEqual([]));
  });

  it('reads every category when none is ticked, and sends those ticked comma separated', async () => {
    api.get.mockImplementation(async (url: string) => {
      if (String(url).includes('/planning/timeline')) return { data: timeline };
      if (String(url).includes('/portfolio/classification/categories')) return { data: [{ id: 'cat-infra', name: 'Infrastructure' }, { id: 'cat-apps', name: 'Applications' }] };
      return { data: [] };
    });
    const lastTimeline = () => {
      const calls = api.get.mock.calls.filter(([url]) => String(url).includes('/planning/timeline'));
      return new URLSearchParams(String(calls[calls.length - 1][0]).split('?')[1]);
    };
    renderPage();
    await screen.findByTestId('gantt');
    const category = () => screen.getByRole('combobox', { name: i18n.t('portfolio:planning.filters.category'), hidden: true });
    expect(category().textContent).toBe(i18n.t('portfolio:planning.filters.allCategories'));
    expect(lastTimeline().has('category')).toBe(false);

    fireEvent.mouseDown(category());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Infrastructure' }));
    await waitFor(() => expect(lastTimeline().get('category')).toBe('cat-infra'));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Applications' }));
    await waitFor(() => expect(lastTimeline().get('category')).toBe('cat-infra,cat-apps'));
    // The statuses keep their repeated keys.
    expect(lastTimeline().getAll('status')).toEqual(['planned', 'in_progress', 'in_testing']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: i18n.t('portfolio:planning.filters.allCategories') }));
    await waitFor(() => expect(lastTimeline().has('category')).toBe(false));
  });
});

describe('Planning page views', () => {
  const urls = () => api.get.mock.calls.map(([url]) => String(url));
  const viewButton = (name: string) => screen.queryByRole('button', { name });

  beforeEach(async () => {
    auth.contributor = true;
    auth.projects = true;
    auth.reports = true;
    api.patch.mockReset();
    api.patch.mockResolvedValue({ data: {} });
    api.get.mockReset();
    api.get.mockImplementation(async (url: string) => {
      if (String(url) === '/portfolio/planning/roadmap') return { data: emptyRoadmap };
      if (String(url).includes('/planning/timeline')) return { data: timeline };
      return { data: [] };
    });
    await i18n.loadNamespaces(['portfolio', 'errors', 'admin']);
    await i18n.changeLanguage('en');
  });

  it('opens on the roadmap and asks for nothing of the timeline', async () => {
    renderPage('/portfolio/planning');
    expect(await screen.findByText(i18n.t('portfolio:planning.board.facts.lateEnds.title'))).toBeInTheDocument();
    expect(viewButton(i18n.t('portfolio:planning.board.title'))).toHaveAttribute('aria-pressed', 'true');
    expect(urls()).toEqual(['/portfolio/planning/roadmap']);
    expect(screen.queryByTestId('gantt')).toBeNull();
  });

  it('opens the roadmap for a view it does not know', async () => {
    renderPage('/portfolio/planning?view=elsewhere');
    expect(await screen.findByText(i18n.t('portfolio:planning.board.facts.lateEnds.title'))).toBeInTheDocument();
    expect(urls()).toEqual(['/portfolio/planning/roadmap']);
  });

  it('opens the roadmap for a bookmark to the retired generator', async () => {
    renderPage('/portfolio/planning?view=generator');
    await screen.findByText(i18n.t('portfolio:planning.board.facts.lateEnds.title'));
    expect(viewButton(i18n.t('portfolio:planning.views.timeline'))).toBeInTheDocument();
  }, 10000);

  // The app keeps answers 30 s: only an invalidation makes the roadmap read the dates again.
  const roadmapCalls = () => urls().filter((url) => url === '/portfolio/planning/roadmap').length;
  const openView = (key: string) => fireEvent.click(viewButton(i18n.t(key)) as HTMLElement);

  it('reloads the roadmap after dates moved on the timeline', async () => {
    renderPage('/portfolio/planning', 30_000);
    await screen.findByText(i18n.t('portfolio:planning.board.facts.lateEnds.title'));
    openView('portfolio:planning.views.timeline');
    await screen.findByTestId('gantt');
    await dragBar();
    expect(api.patch).toHaveBeenCalled();
    openView('portfolio:planning.board.title');
    await waitFor(() => expect(roadmapCalls()).toBe(2));
  });

  it('steps through the history between views, and writes the view it serves for an unknown one', async () => {
    const router = createMemoryRouter([{ path: '/portfolio/planning', element: <PlanningPage /> }], { initialEntries: ['/portfolio/planning?view=elsewhere'] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <KanapDialogProvider>
            <RouterProvider router={router} />
          </KanapDialogProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    await screen.findByText(i18n.t('portfolio:planning.board.facts.lateEnds.title'));
    await waitFor(() => expect(router.state.location.search).toBe('?view=board'));
    openView('portfolio:planning.views.timeline');
    await waitFor(() => expect(router.state.location.search).toBe('?view=timeline'));
    await act(async () => { await router.navigate(-1); });
    await waitFor(() => expect(router.state.location.search).toBe('?view=board'));
    expect(viewButton(i18n.t('portfolio:planning.board.title'))).toHaveAttribute('aria-pressed', 'true');
  });

  it('forgets the record asked by the address when the view changes', async () => {
    const router = createMemoryRouter([{ path: '/portfolio/planning', element: <PlanningPage /> }], { initialEntries: ['/portfolio/planning?view=board&project=PRJ-1&contributor=MEM-2'] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <KanapDialogProvider>
            <RouterProvider router={router} />
          </KanapDialogProvider>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    await screen.findByText(i18n.t('portfolio:planning.board.facts.lateEnds.title'));
    openView('portfolio:planning.views.timeline');
    await waitFor(() => expect(router.state.location.search).toBe('?view=timeline'));
  });

  it('says the right missing without the projects, and sends nothing', async () => {
    auth.projects = false;
    auth.contributor = false;
    auth.reports = false;
    renderPage('/portfolio/planning');
    expect(screen.getByRole('alert').textContent).toContain(i18n.t('admin:roles.resources.portfolio_projects'));
    expect(viewButton(i18n.t('portfolio:planning.board.title'))).toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(api.get).not.toHaveBeenCalled();
  });
});
