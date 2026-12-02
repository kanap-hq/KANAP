import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

const auth = vi.hoisted(() => ({ contributor: true }));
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
    hasLevel: (resource: string, level: string) =>
      resource === 'portfolio_projects' && level === 'contributor' && auth.contributor,
  }),
}));
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});
vi.mock('@svar-ui/react-gantt/style.css', () => ({}));
vi.mock('@svar-ui/react-gantt', () => ({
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

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <KanapDialogProvider>
          <MemoryRouter>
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
      task: { start: new Date(2026, 2, 2), end: new Date(2026, 3, 10) },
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

  it('locks the chart for a reader and still opens the project', async () => {
    auth.contributor = false;
    renderPage();
    expect(await screen.findByTestId('gantt')).toHaveAttribute('data-readonly', 'true');
    expect(gantt.readonly).toBe(true);

    await dragBar();
    expect(api.patch).not.toHaveBeenCalled();

    // A read-only chart sends no show-editor: the container handles the double-click.
    fireEvent.doubleClick(screen.getByTestId('gantt-bar'));
    expect(navigate).toHaveBeenCalledWith('/portfolio/projects/prj-1/summary');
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
    expect(navigate).toHaveBeenCalledWith('/portfolio/projects/prj-1/summary');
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
