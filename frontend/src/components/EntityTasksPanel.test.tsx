import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../config/ThemeContext';
import i18n from '../i18n';
import { formatShortDate } from '../lib/dateFormat';
import EntityTasksPanel from './EntityTasksPanel';
import EntityTasksSection from './EntityTasksSection';

const auth = vi.hoisted(() => ({ tasksReader: true, tasksMember: false, tasksAdmin: false }));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => resource === 'tasks' && (
      (level === 'reader' && auth.tasksReader) || (level === 'member' && auth.tasksMember) || (level === 'admin' && auth.tasksAdmin)
    ),
  }),
}));

const get = vi.hoisted(() => vi.fn());
vi.mock('../api', () => ({ default: { get, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

vi.mock('./design', () => ({
  StatusDot: () => null,
  useKanapDialogs: () => ({ confirm: vi.fn(async () => true), alert: vi.fn() }),
}));

const TASK = {
  id: 'task-1',
  item_number: 4,
  title: 'Relire le contrat',
  description: null,
  status: 'open',
  due_date: null,
  start_date: null,
  priority_level: 'normal',
  assignee_user_id: null,
  phase_id: null,
};

function renderPanel(overrides: { due_date?: string | null } = {}) {
  get.mockResolvedValue({ data: [{ ...TASK, ...overrides }] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <EntityTasksPanel entityType="contract" entityId="contract-1" />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('EntityTasksPanel task creation', () => {
  beforeEach(async () => {
    get.mockReset();
    auth.tasksMember = false;
    auth.tasksAdmin = false;
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('fr');
  });

  it('lists the tasks without offering to create one without the tasks member right', async () => {
    auth.tasksMember = false;
    renderPanel();

    expect(await screen.findByText('Relire le contrat')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add task' })).toBeNull();
  });

  it.each([['panel', EntityTasksPanel], ['section', EntityTasksSection]] as const)('shows nothing and asks nothing without the tasks right (%s)', async (_name, Tasks) => {
    auth.tasksReader = false;
    try {
      const { container } = render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ThemeProvider theme={createAppTheme('light')}>
            <MemoryRouter>
              <Tasks entityType="contract" entityId="contract-1" />
            </MemoryRouter>
          </ThemeProvider>
        </QueryClientProvider>,
      );
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      expect(container).toBeEmptyDOMElement();
      expect(get).not.toHaveBeenCalled();
    } finally {
      auth.tasksReader = true;
    }
  });

  it('offers to create a task with the tasks member right', async () => {
    auth.tasksMember = true;
    renderPanel();

    expect(await screen.findByText('Relire le contrat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add task' })).toBeInTheDocument();
  });

  it('hides task deletion without the tasks admin right', async () => {
    auth.tasksMember = true;
    auth.tasksAdmin = false;
    renderPanel();

    expect(await screen.findByText('Relire le contrat')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete task' })).toBeNull();
  });

  it('offers task deletion with the tasks admin right', async () => {
    auth.tasksMember = true;
    auth.tasksAdmin = true;
    renderPanel();

    expect(await screen.findByText('Relire le contrat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete task' })).toBeInTheDocument();
  });

  it('renders a due date in the short French format', async () => {
    await i18n.changeLanguage('fr');
    const dueDate = '2026-04-30';
    renderPanel({ due_date: dueDate });

    const frenchDate = formatShortDate(dueDate, 'fr', { empty: '-' });
    expect(frenchDate).toMatch(/avr/i);
    expect(await screen.findByText(frenchDate)).toBeInTheDocument();
    expect(screen.queryByText('4/30/2026')).toBeNull();
  });

  it('opens a task by its reference', async () => {
    get.mockResolvedValue({ data: [TASK] });
    function Location() {
      const location = useLocation();
      return <div data-testid="location">{location.pathname}</div>;
    }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter initialEntries={['/ops/contracts/contract-1/overview']}>
            <Location />
            <Routes>
              <Route path="/ops/contracts/:id/:tab" element={<EntityTasksPanel entityType="contract" entityId="contract-1" />} />
              <Route path="/portfolio/tasks/:id" element={null} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByText('Relire le contrat'));
    expect(screen.getByTestId('location')).toHaveTextContent('/portfolio/tasks/T-4');
  });
});

describe('the address of a task opened from its record', () => {
  function LocationWithSearch() {
    const location = useLocation();
    return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
  }

  function renderAt(path: string, route: string, element: React.ReactElement) {
    get.mockResolvedValue({ data: [TASK] });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter initialEntries={[path]}>
            <LocationWithSearch />
            <Routes>
              <Route path={route} element={element} />
              <Route path="/portfolio/tasks/:id/:tab" element={null} />
              <Route path="/portfolio/tasks/:id" element={null} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  beforeEach(async () => {
    get.mockReset();
    auth.tasksMember = true;
    auth.tasksAdmin = false;
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('fr');
  });

  it.each([
    ['project', 'project-uuid', 'PRJ-3', '/portfolio/projects/PRJ-3/tasks', '/portfolio/projects/:id/:tab', '/portfolio/projects/project-uuid/tasks', 'projectId=PRJ-3&projectTab=tasks'],
    ['incident', 'incident-uuid', 'INC-3', '/it/incidents/INC-3/relations', '/it/incidents/:id/:tab', '/incidents/incident-uuid/tasks', 'incidentId=INC-3&originTab=relations'],
    ['spend_item', 'line-uuid', 'BL-8', '/ops/budget/BL-8/overview', '/ops/budget/:ref/:tab', '/budget-lines/line-uuid/tasks', 'spendItemId=BL-8&originTab=overview'],
  ] as const)('names the %s by its reference, and reads its tasks by its uuid', async (type, id, reference, path, route, endpoint, query) => {
    renderAt(path, route, <EntityTasksPanel entityType={type} entityId={id} entityAddress={reference} />);
    fireEvent.click(await screen.findByText('Relire le contrat'));
    expect(screen.getByTestId('location')).toHaveTextContent(`/portfolio/tasks/T-4?${query}`);
    expect(get).toHaveBeenCalledWith(endpoint);
  });

  it('names the contract by its reference from its overview, opening a task or creating one', async () => {
    renderAt('/ops/contracts/CTR-2/overview', '/ops/contracts/:id/:tab', <EntityTasksSection entityType="contract" entityId="contract-uuid" entityAddress="CTR-2" />);
    fireEvent.click(await screen.findByText('Relire le contrat'));
    expect(screen.getByTestId('location')).toHaveTextContent('/portfolio/tasks/T-4?contractId=CTR-2&originTab=overview');
    expect(get).toHaveBeenCalledWith('/contracts/contract-uuid/tasks');
  });

  it('creates a task with the record named by its reference', async () => {
    renderAt('/ops/contracts/CTR-2/overview', '/ops/contracts/:id/:tab', <EntityTasksSection entityType="contract" entityId="contract-uuid" entityAddress="CTR-2" />);
    await screen.findByText('Relire le contrat');
    fireEvent.click(screen.getAllByRole('button', { name: /new task|add task/i })[0]);
    expect(screen.getByTestId('location')).toHaveTextContent('/portfolio/tasks/new/overview?contractId=CTR-2&originTab=overview');
  });

  it('keeps the uuid of a record without a reference', async () => {
    renderAt('/ops/contracts/contract-uuid/overview', '/ops/contracts/:id/:tab', <EntityTasksPanel entityType="contract" entityId="contract-uuid" />);
    fireEvent.click(await screen.findByText('Relire le contrat'));
    expect(screen.getByTestId('location')).toHaveTextContent('/portfolio/tasks/T-4?contractId=contract-uuid&originTab=overview');
  });
});

describe('the status and phase filters of the tasks tab', () => {
  const PROJECT_TASKS = [
    { ...TASK, id: 't-open', item_number: 1, title: 'Open task', status: 'open', phase_id: null },
    { ...TASK, id: 't-progress', item_number: 2, title: 'Task in progress', status: 'in_progress', phase_id: 'phase-1' },
    { ...TASK, id: 't-done', item_number: 3, title: 'Done task', status: 'done', phase_id: 'phase-1' },
    { ...TASK, id: 't-cancelled', item_number: 4, title: 'Cancelled task', status: 'cancelled', phase_id: 'phase-2' },
  ];
  const PHASES = [{ id: 'phase-1', name: 'Design' }, { id: 'phase-2', name: 'Build' }];

  function SearchProbe() {
    return <div data-testid="search">{useLocation().search}</div>;
  }

  function renderProject(path: string) {
    get.mockResolvedValue({ data: PROJECT_TASKS });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter initialEntries={[path]}>
            <SearchProbe />
            <Routes>
              <Route path="/portfolio/projects/:id/:tab" element={<EntityTasksPanel entityType="project" entityId="prj-1" phases={PHASES} />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  const field = (name: string) => screen.getByRole('combobox', { name, hidden: true });
  const search = () => new URLSearchParams(screen.getByTestId('search').textContent || '');
  const shown = () => ['Open task', 'Task in progress', 'Done task', 'Cancelled task'].filter((title) => screen.queryByText(title));
  const open = (name: string) => {
    fireEvent.mouseDown(field(name));
    return screen.getByRole('listbox');
  };
  const option = (listbox: HTMLElement, name: string) => within(listbox).getByRole('option', { name });
  const close = async (listbox: HTMLElement) => {
    fireEvent.keyDown(listbox, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  };

  beforeEach(async () => {
    get.mockReset();
    auth.tasksMember = false;
    auth.tasksAdmin = false;
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage('fr');
  });

  it('reads every status and phase while nothing is ticked, and writes the values ticked comma separated', async () => {
    renderProject('/portfolio/projects/PRJ-1/tasks');
    await screen.findByText('Open task');
    expect(field('Status').textContent).toBe('All statuses');
    expect(field('Phase').textContent).toBe('All phases');

    let listbox = open('Status');
    fireEvent.click(option(listbox, 'Open'));
    fireEvent.click(option(listbox, 'Done'));
    await waitFor(() => expect(search().get('taskStatus')).toBe('open,done'));
    await close(listbox);
    expect(shown()).toEqual(['Open task', 'Done task']);
    expect(field('Status').textContent).toContain('Open');

    listbox = open('Phase');
    fireEvent.click(option(listbox, 'Design'));
    fireEvent.click(option(listbox, 'Project-level'));
    await waitFor(() => expect(search().get('taskPhase')).toBe('phase-1,project-level'));
    await close(listbox);
    expect(shown()).toEqual(['Open task', 'Done task']);

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(search().toString()).toBe(''));
    expect(shown()).toEqual(['Open task', 'Task in progress', 'Done task', 'Cancelled task']);
  });

  it('opens an address of one status, and of one phase, as before', async () => {
    renderProject('/portfolio/projects/PRJ-1/tasks?taskStatus=done&taskPhase=phase-1');
    await screen.findByText('Done task');
    expect(shown()).toEqual(['Done task']);
    expect(field('Status').textContent).toBe('Done');
    expect(field('Phase').textContent).toBe('Design');
  });

  it('opens taskStatus=active on the four active statuses, which the head row ticks and unticks at once', async () => {
    renderProject('/portfolio/projects/PRJ-1/tasks?taskStatus=active');
    await screen.findByText('Open task');
    expect(shown()).toEqual(['Open task', 'Task in progress']);
    // The closed field says it once: the head row, not the four statuses after it.
    expect(field('Status').textContent).toBe('Active (not done)');

    let listbox = open('Status');
    expect(option(listbox, 'Active (not done)')).toHaveAttribute('aria-selected', 'true');
    // The four read ticked through the head row, and change with it.
    for (const name of ['Open', 'In progress', 'Pending', 'In testing']) {
      expect(option(listbox, name)).toHaveAttribute('aria-selected', 'true');
      expect(option(listbox, name)).toHaveAttribute('aria-disabled', 'true');
    }
    expect(option(listbox, 'Done')).toHaveAttribute('aria-selected', 'false');

    // A status besides them is ticked as usual.
    fireEvent.click(option(listbox, 'Done'));
    await waitFor(() => expect(search().get('taskStatus')).toBe('open,in_progress,pending,in_testing,done'));
    await close(listbox);
    expect(field('Status').textContent).toBe('Active (not done), Done');

    // Unticking the head row unticks the four at once.
    listbox = open('Status');
    fireEvent.click(option(listbox, 'Active (not done)'));
    await waitFor(() => expect(search().get('taskStatus')).toBe('done'));
    expect(shown()).toEqual(['Done task']);
    expect(option(listbox, 'Active (not done)')).toHaveAttribute('aria-selected', 'false');

    // The four ticked one by one read as the head row again.
    for (const name of ['Open', 'In progress', 'Pending', 'In testing']) fireEvent.click(option(listbox, name));
    await waitFor(() => expect(search().get('taskStatus')).toBe('open,in_progress,pending,in_testing,done'));
    await close(listbox);
    expect(field('Status').textContent).toBe('Active (not done), Done');
  });

  it('names a phase the project no longer has', async () => {
    renderProject('/portfolio/projects/PRJ-1/tasks?taskPhase=phase-gone,phase-2');
    await screen.findByText('Cancelled task');
    expect(shown()).toEqual(['Cancelled task']);
    expect(field('Phase').textContent).toContain('Build');
    expect(field('Phase').textContent).toContain('Value no longer available');
  });
});
