import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../../components/design';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { confirmLeave } from '../../hooks/leaveGuard';
import TaskWorkspacePage from './TaskWorkspacePage';
import { reloadAsks } from '../../test/reloadPage';

const translationMock = vi.hoisted(() => {
  let revision = 0;
  const listeners = new Set<() => void>();

  return {
    reset() {
      revision = 0;
      listeners.clear();
    },
    emitLanguageChange() {
      revision += 1;
      listeners.forEach((listener) => listener());
    },
    getRevision() {
      return revision;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});

const queryClientMock = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  removeQueries: vi.fn(),
  setQueryData: vi.fn(),
  getQueryData: vi.fn(),
}));

const taskQueryMock = vi.hoisted(() => ({
  task: undefined as any,
  isLoading: false,
  refetch: vi.fn(async () => undefined),
  queryFn: null as null | (() => Promise<unknown>),
}));

vi.mock('react-i18next', async () => {
  const React = await import('react');
  const portfolioEn = (await import('../../locales/en/portfolio.json')).default as any;
  // The conversion tooltip that names the request reads the English text, so its placeholder is checked.
  const withReference = 'portfolio:workspace.task.actions.alreadyConvertedWithReference';

  return {
    initReactI18next: {
      type: '3rdParty',
      init: () => undefined,
    },
    useTranslation: () => {
      const [, forceRender] = React.useReducer((value: number) => value + 1, 0);
      React.useEffect(() => translationMock.subscribe(() => forceRender()), []);
      const revision = translationMock.getRevision();
      return {
        t: (key: string, options?: Record<string, unknown>) => (key === withReference
          ? String(portfolioEn.workspace.task.actions.alreadyConvertedWithReference)
            .replace(/\{\{(\w+)\}\}/g, (_: string, name: string) => String(options?.[name] ?? `{{${name}}}`))
          : `${key}__${revision}`),
        i18n: {
          language: 'en',
          resolvedLanguage: 'en',
        },
        ready: true,
      };
    },
  };
});

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey, queryFn }: { queryKey: unknown[]; queryFn?: () => Promise<unknown> }) => {
    if (Array.isArray(queryKey) && queryKey[0] === 'tasks' && queryKey.length === 2 && queryKey[1] !== 'new') {
      taskQueryMock.queryFn = queryFn ?? null;
      return {
        data: taskQueryMock.task,
        isLoading: taskQueryMock.isLoading,
        refetch: taskQueryMock.refetch,
      };
    }
    if (Array.isArray(queryKey) && queryKey[0] === 'portfolio-task-types') {
      return {
        data: [
          { id: 'task-type', name: 'Task', is_active: true },
        ],
        isLoading: false,
        refetch: vi.fn(),
      };
    }
    return {
      data: undefined,
      isLoading: false,
      refetch: vi.fn(),
    };
  },
  useQueryClient: () => queryClientMock,
}));

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: () => true,
    profile: { id: 'user-1' },
  }),
}));

vi.mock('../../tenant/TenantContext', () => ({
  useTenant: () => ({
    tenantSlug: 'tenant-a',
  }),
}));

vi.mock('../workspace/hooks/useRecentlyViewed', () => ({
  useRecentlyViewed: () => ({
    addToRecent: vi.fn(),
  }),
}));

vi.mock('../../hooks/useClassificationDefaults', () => ({
  useClassificationDefaults: () => ({
    data: null,
    isLoading: false,
  }),
}));

vi.mock('../../hooks/useTaskNav', () => ({
  useTaskNav: () => ({
    total: 0,
    index: 0,
    hasPrev: false,
    hasNext: false,
    prevId: null,
    nextId: null,
  }),
}));

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigateMock,
}));

vi.mock('./components/TaskDetailHeader', () => ({
  default: ({
    onClose,
    saveStatus,
    onOriginClick,
    onParentClick,
    onNavigateToProject,
    onDelete,
    canDelete,
    canManage,
    projectId,
    crumbs,
    tabs,
    activeTab,
    onTabChange,
    hasConvertedRequest,
    convertDisabledTitle,
    isProjectTask,
  }: {
    saveStatus?: string;
    isProjectTask?: boolean;
    hasConvertedRequest?: boolean;
    convertDisabledTitle?: string;
    tabs?: Array<{ key: string; label: string }>;
    activeTab?: string;
    onTabChange?: (next: string) => void;
    onClose?: () => void;
    onOriginClick?: () => void;
    onParentClick?: (href: string) => void;
    onNavigateToProject?: (projectId: string) => void;
    onDelete?: () => void;
    canDelete?: boolean;
    canManage?: boolean;
    projectId?: string | null;
    crumbs?: Array<{ key: string; href: string }>;
  }) => {
    const parent = crumbs?.find((crumb) => crumb.key === 'parent');
    return (
      <div
        data-testid="task-detail-header"
        data-save={saveStatus}
        data-can-manage={String(!!canManage)}
        data-project-task={isProjectTask ? 'true' : 'false'}
        data-converted={hasConvertedRequest ? 'true' : 'false'}
        data-convert-title={convertDisabledTitle ?? ''}
      >
        <button type="button" onClick={() => onClose?.()}>close-task</button>
        <button type="button" onClick={() => onOriginClick?.()}>back-task</button>
        {canDelete ? <button type="button" onClick={() => onDelete?.()}>delete-task</button> : null}
        {parent ? (
          <button type="button" onClick={() => onParentClick?.(parent.href)}>parent-breadcrumb</button>
        ) : null}
        {projectId && onNavigateToProject ? (
          <button type="button" onClick={() => onNavigateToProject(projectId)}>project-link</button>
        ) : null}
        <div role="tablist">
          {tabs?.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={tab.key === activeTab}
              onClick={() => onTabChange?.(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
    );
  },
}));

vi.mock('./components/TaskPropertiesDrawer', () => ({
  default: ({ onRelationChange, onPatch, readOnly }: { onRelationChange?: (params: any) => void; onPatch?: (patch: any) => void; readOnly?: boolean }) => (
    <div data-testid="task-properties-drawer" data-read-only={String(!!readOnly)}>
      <button type="button" onClick={() => onPatch?.({ assignee_user_id: 'user-2' })}>Hand over</button>
      <button
        type="button"
        onClick={() => onRelationChange?.({ type: 'project', id: 'project-b', name: 'Project B' })}
      >
        Move to project B
      </button>
      <button
        type="button"
        onClick={() => onRelationChange?.({ type: null, id: null, name: null })}
      >
        Make standalone
      </button>
    </div>
  ),
}));

vi.mock('../../components/ShareDialog', () => ({
  default: () => null,
}));

vi.mock('./components/ConvertToRequestDialog', () => ({
  default: () => null,
}));

vi.mock('./components/TaskActivity', () => ({
  default: ({ readOnly }: { readOnly?: boolean }) => <div data-testid="task-activity" data-read-only={String(!!readOnly)} />,
}));

vi.mock('../../components/history/RecordHistoryTab', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => (
    <div data-testid="record-history-tab" data-table={table} data-record={recordId} />
  ),
}));

vi.mock('./components/TaskAttachments', () => ({
  default: () => null,
}));

vi.mock('../../components/MarkdownEditor', () => ({
  default: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
  }) => (
    <textarea
      aria-label="Task description"
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

function createLocalStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, String(value));
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
  };
}

// The address the screen writes: the task's reference (an address by id moves to it).
function renderEditPage(initialEntry = '/portfolio/tasks/T-1/overview') {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/portfolio/tasks/:id/:tab" element={<TaskWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

function renderTaskAddress(entry: string) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialogProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/portfolio/tasks/:id" element={<TaskWorkspacePage />} />
            <Route path="/portfolio/tasks/:id/:tab" element={<TaskWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </KanapDialogProvider>
    </ThemeProvider>,
  );
}

function makeTask(overrides: Record<string, any> = {}) {
  return {
    id: 'task-1',
    item_number: 1,
    title: 'Move me',
    description: null,
    status: 'open',
    task_type_id: null,
    task_type_name: null,
    priority_level: 'normal',
    priority_score: 0,
    start_date: null,
    due_date: null,
    assignee_user_id: null,
    assignee_name: null,
    creator_id: null,
    creator_name: null,
    owner_ids: [],
    viewer_ids: [],
    labels: [],
    application_ids: [],
    asset_ids: [],
    related_object_type: 'project',
    related_object_id: 'project-a',
    related_object_name: 'Project A',
    phase_id: 'phase-a',
    phase_name: 'Phase A',
    source_id: null,
    source_name: null,
    category_id: null,
    category_name: null,
    stream_id: null,
    stream_name: null,
    company_id: null,
    company_name: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

/** Same prefix match as `invalidateQueries`: a filter of `['tasks']` hits `['tasks', id]`. */
function invalidateWouldRefetch(
  filters: { queryKey?: readonly unknown[]; exact?: boolean; predicate?: (query: { queryKey: readonly unknown[] }) => boolean } | undefined,
  recordKey: string,
): boolean {
  const recordKeyParts = ['tasks', recordKey] as const;
  const key = filters?.queryKey;
  if (key) {
    if (filters?.exact) {
      if (key.length !== recordKeyParts.length || key.some((part, index) => part !== recordKeyParts[index])) return false;
    } else if (key.some((part, index) => part !== recordKeyParts[index])) {
      return false;
    }
  }
  if (typeof filters?.predicate === 'function' && !filters.predicate({ queryKey: recordKeyParts })) return false;
  return true;
}

describe('TaskWorkspacePage delete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    translationMock.reset();
    taskQueryMock.task = makeTask({ id: 'task-uuid', item_number: 1, title: 'Close the gate' });
    taskQueryMock.isLoading = false;
    taskQueryMock.queryFn = null;
    taskQueryMock.refetch.mockReset();
    taskQueryMock.refetch.mockResolvedValue(undefined);
    vi.mocked(api.delete).mockResolvedValue({ data: { deleted: ['task-uuid'], failed: [] } } as any);

    const localStorageMock = createLocalStorageMock();
    vi.stubGlobal('localStorage', localStorageMock);
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      configurable: true,
    });

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    queryClientMock.invalidateQueries.mockReset();
    queryClientMock.removeQueries.mockReset();
  });

  it('does not request the deleted task again', async () => {
    const routeRef = 'T-1';
    // react-query refetches an active query whose key the invalidation matches.
    queryClientMock.invalidateQueries.mockImplementation((filters) => {
      if (invalidateWouldRefetch(filters, routeRef) || invalidateWouldRefetch(filters, 'task-uuid')) {
        return taskQueryMock.queryFn?.();
      }
      return undefined;
    });
    renderEditPage(`/portfolio/tasks/${routeRef}/overview`);
    await screen.findByLabelText('Task description');
    const loadsBefore = vi.mocked(api.get).mock.calls.filter(([url]) => url === `/tasks/${routeRef}` || url === '/tasks/task-uuid').length;

    fireEvent.click(screen.getByRole('button', { name: 'delete-task' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:buttons.delete__0' }));

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/tasks/bulk', { data: { ids: ['task-uuid'] } }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/portfolio/tasks'));
    expect(queryClientMock.removeQueries).toHaveBeenCalledWith({ queryKey: ['tasks', routeRef], exact: true });
    expect(vi.mocked(api.get).mock.calls.filter(([url]) => url === `/tasks/${routeRef}` || url === '/tasks/task-uuid')).toHaveLength(loadsBefore);

    const listQuery = { queryKey: ['tasks', 'list'] as const };
    const listsRefreshed = queryClientMock.invalidateQueries.mock.calls.some(([filters]) => {
      const key = filters?.queryKey as readonly unknown[] | undefined;
      if (!key || key[0] !== 'tasks') return false;
      if (key.length >= 2 && key[1] !== 'list') return false;
      return typeof filters?.predicate !== 'function' || filters.predicate(listQuery);
    });
    expect(listsRefreshed).toBe(true);
  });
});

describe('TaskWorkspacePage relation changes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    translationMock.reset();
    taskQueryMock.task = makeTask();
    taskQueryMock.isLoading = false;
    taskQueryMock.refetch.mockReset();
    taskQueryMock.refetch.mockResolvedValue(undefined);
    vi.mocked(api.patch).mockResolvedValue({ data: {} } as any);

    const localStorageMock = createLocalStorageMock();
    vi.stubGlobal('localStorage', localStorageMock);
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      configurable: true,
    });
    window.localStorage.setItem('kanap.taskDetail.drawerOpen', 'true');

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('offers no conversion of a task converted into a request the person does not read, and names none', async () => {
    taskQueryMock.task = { ...makeTask(), converted_request_id: null, converted_request_item_number: null, converted_request_hidden: true };
    renderEditPage();
    const header = await screen.findByTestId('task-detail-header');
    expect(header).toHaveAttribute('data-converted', 'true');
    expect(header).toHaveAttribute('data-convert-title', expect.stringMatching(/^portfolio:workspace\.task\.actions\.alreadyConverted(__\d+)?$/));
  });

  it.each([[false, 'true'], [true, 'false'], [undefined, 'false']] as const)(
    'follows the project on who changes its task (can_contribute %s): read only %s',
    async (canContribute, readOnly) => {
      taskQueryMock.task = { ...makeTask(), related_object_type: 'project', related_object_id: 'project-a', related_object_name: 'Project A', can_contribute: canContribute };
      renderEditPage();
      expect(await screen.findByTestId('task-properties-drawer')).toHaveAttribute('data-read-only', readOnly);
      expect(screen.getByTestId('task-activity')).toHaveAttribute('data-read-only', readOnly);
      expect(screen.getByTestId('task-detail-header')).toHaveAttribute('data-can-manage', String(readOnly === 'false'));
      // A patch that reaches the page all the same is not sent.
      fireEvent.click(screen.getByText('Hand over'));
      await waitFor(() => expect(vi.mocked(api.patch).mock.calls.length).toBe(readOnly === 'true' ? 0 : 1));
    },
  );

  it('names the request a task was converted into in the conversion tooltip', async () => {
    taskQueryMock.task = { ...makeTask(), converted_request_id: 'request-7', converted_request_item_number: 7 };
    renderEditPage();
    const header = await screen.findByTestId('task-detail-header');
    expect(header).toHaveAttribute('data-convert-title', 'Already converted (REQ-7)');
  });

  it('keeps the task indicator busy through the queue and withholds success after a refusal', async () => {
    let done!: () => void;
    let fail!: (error: Error) => void;
    vi.mocked(api.patch).mockImplementationOnce(() => new Promise<any>((resolve) => { done = () => resolve({ data: {} }); }))
      .mockImplementationOnce(() => new Promise<any>((_resolve, reject) => { fail = reject; }));
    renderEditPage();
    fireEvent.click(await screen.findByText('Hand over'));
    fireEvent.click(screen.getByText('Move to project B'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    const header = screen.getByTestId('task-detail-header');
    expect(header).toHaveAttribute('data-save', 'saving');
    await act(async () => { done(); });
    expect(header).toHaveAttribute('data-save', 'saving');
    await act(async () => { fail(new Error('Refused')); });
    expect(header).toHaveAttribute('data-save', 'idle');
  });

  it('shows a project priority only once the project is chosen', async () => {
    const { unmount } = renderEditPage();
    expect(await screen.findByTestId('task-detail-header')).toHaveAttribute('data-project-task', 'true');
    unmount();
    taskQueryMock.task = makeTask({ related_object_id: null, related_object_name: null, phase_id: null, phase_name: null, priority_score: 70 });
    renderEditPage();
    expect(await screen.findByTestId('task-detail-header')).toHaveAttribute('data-project-task', 'false');
  });

  it('uses the global move endpoint when moving a task into another project', async () => {
    renderEditPage();

    fireEvent.click(await screen.findByText('Move to project B'));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/tasks/task-1/move', {
        related_object_type: 'project',
        related_object_id: 'project-b',
        phase_id: null,
      });
    });
    expect(api.patch).not.toHaveBeenCalledWith('/portfolio/projects/project-b/tasks/task-1', expect.anything());
  });

  it('says the person still follows a task they handed over without reading its line', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { id: 'task-1', stillFollowing: true } } as any);
    renderEditPage();
    fireEvent.click(await screen.findByText('Hand over'));
    expect(await screen.findByTestId('task-still-following')).toHaveTextContent('portfolio:workspace.task.messages.stillFollowing');
  });

  it('says nothing more after an ordinary hand over', async () => {
    renderEditPage();
    fireEvent.click(await screen.findByText('Hand over'));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(screen.queryByTestId('task-still-following')).toBeNull();
  });

  it('saves a task whose budget line the person cannot read, which comes without its id', async () => {
    taskQueryMock.task = makeTask({
      related_object_type: 'spend_item',
      related_object_id: null,
      related_object_name: 'BL-12',
      related_object_hidden: true,
      phase_id: null,
      phase_name: null,
    });
    renderEditPage();
    fireEvent.click(await screen.findByText('Hand over'));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/tasks/task-1', { assignee_user_id: 'user-2' });
    });
    expect(screen.queryByText(/relatedItemRequired/)).toBeNull();
  });

  it('uses the global move endpoint when making a project task standalone', async () => {
    renderEditPage();

    fireEvent.click(await screen.findByText('Make standalone'));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/tasks/task-1/move', {
        related_object_type: null,
        related_object_id: null,
        phase_id: null,
      });
    });
  });

  it('keeps the current workspace rendered while the next task is loading', async () => {
    taskQueryMock.task = makeTask({ id: 'task-1', item_number: 1, title: 'Previous task' });
    taskQueryMock.isLoading = true;

    renderEditPage('/portfolio/tasks/T-2/overview');

    expect(screen.queryByText('portfolio:workspace.task.messages.loading__0')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByText('Move to project B'));
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('TaskWorkspacePage unsaved close', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    translationMock.reset();
    taskQueryMock.task = makeTask();
    taskQueryMock.isLoading = false;
    taskQueryMock.refetch.mockReset();
    taskQueryMock.refetch.mockResolvedValue(undefined);
    vi.mocked(api.patch).mockResolvedValue({ data: {} } as any);

    const localStorageMock = createLocalStorageMock();
    vi.stubGlobal('localStorage', localStorageMock);
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      configurable: true,
    });

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  async function dirtyDescription() {
    renderEditPage();
    const field = await screen.findByLabelText('Task description');
    fireEvent.change(field, { target: { value: 'Updated description' } });
    return field;
  }

  it('closes a clean task without asking', async () => {
    renderEditPage();
    await screen.findByLabelText('Task description');
    fireEvent.click(screen.getByRole('button', { name: 'close-task' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/portfolio/tasks'));
  });

  it('closes without asking once the description has saved itself', async () => {
    await dirtyDescription();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/portfolio/projects/project-a/tasks/task-1',
      { description: 'Updated description' },
    ), { timeout: 4000 });
    fireEvent.click(screen.getByRole('button', { name: 'close-task' }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/portfolio/tasks'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before a reload, and saves the description at once, while it waits for its delay', async () => {
    await dirtyDescription();
    expect(reloadAsks()).toBe(true);
    expect(api.patch).toHaveBeenCalledWith(
      '/portfolio/projects/project-a/tasks/task-1',
      { description: 'Updated description' },
    );
    await waitFor(() => expect(reloadAsks()).toBe(false));
  });

  it('asks before closing a dirty task, and Stay keeps the description and its autosave', async () => {
    const field = await dirtyDescription();
    fireEvent.click(screen.getByRole('button', { name: 'close-task' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('common:unsaved.saveAndLeave.message__0')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'common:unsaved.saveAndLeave.confirm__0' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'common:unsaved.saveAndLeave.cancel__0' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:unsaved.leaveWithoutSaving.cancel__0' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(navigateMock).not.toHaveBeenCalled();
    expect(field).toHaveValue('Updated description');
    expect(api.patch).not.toHaveBeenCalled();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/portfolio/projects/project-a/tasks/task-1',
      { description: 'Updated description' },
    ), { timeout: 4000 });
  });

  it('asks the same question from the back link, and leaving drops the description', async () => {
    const field = await dirtyDescription();
    fireEvent.click(screen.getByRole('button', { name: 'back-task' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:unsaved.saveAndLeave.cancel__0' }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/portfolio/tasks'));
    expect(field).toHaveValue('');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('saves and then closes', async () => {
    await dirtyDescription();
    fireEvent.click(screen.getByRole('button', { name: 'close-task' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:unsaved.saveAndLeave.confirm__0' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/portfolio/projects/project-a/tasks/task-1',
      // The changed field alone: neither the title, the status or the dates another person may have
      // changed since, nor the linked applications and assets the person may not read.
      { description: 'Updated description' },
    ));
    expect(navigateMock).toHaveBeenCalledWith('/portfolio/tasks');
  });

  it('follows the parent breadcrumb of a clean task without asking', async () => {
    renderEditPage();
    await screen.findByLabelText('Task description');
    fireEvent.click(screen.getByRole('button', { name: 'parent-breadcrumb' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/portfolio/projects/project-a'));
  });

  it('asks before the parent breadcrumb leaves a dirty task, and Stay keeps the description', async () => {
    const field = await dirtyDescription();
    fireEvent.click(screen.getByRole('button', { name: 'parent-breadcrumb' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('common:unsaved.saveAndLeave.message__0')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'common:unsaved.saveAndLeave.confirm__0' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'common:unsaved.saveAndLeave.cancel__0' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:unsaved.leaveWithoutSaving.cancel__0' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(navigateMock).not.toHaveBeenCalled();
    expect(field).toHaveValue('Updated description');
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/portfolio/projects/project-a/tasks/task-1',
      { description: 'Updated description' },
    ), { timeout: 4000 });
  });

  it('asks before the project link leaves a dirty task, and leaving drops the description', async () => {
    const field = await dirtyDescription();
    fireEvent.click(screen.getByRole('button', { name: 'project-link' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('common:unsaved.saveAndLeave.message__0')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:unsaved.saveAndLeave.cancel__0' }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/portfolio/projects/project-a'));
    expect(field).toHaveValue('');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('asks the same question before a menu link leaves a dirty task', async () => {
    await dirtyDescription();
    let answer!: Promise<boolean>;
    await act(async () => { answer = confirmLeave(); });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('common:unsaved.saveAndLeave.message__0')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'common:unsaved.leaveWithoutSaving.cancel__0' }));
    await expect(answer).resolves.toBe(false);
    expect(navigateMock).not.toHaveBeenCalled();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(
      '/portfolio/projects/project-a/tasks/task-1',
      { description: 'Updated description' },
    ), { timeout: 4000 });
  });
});

describe('TaskWorkspacePage tabs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    translationMock.reset();
    taskQueryMock.task = makeTask();
    taskQueryMock.isLoading = false;
    taskQueryMock.refetch.mockReset();
    taskQueryMock.refetch.mockResolvedValue(undefined);
    vi.mocked(api.patch).mockResolvedValue({ data: {} } as any);

    const localStorageMock = createLocalStorageMock();
    vi.stubGlobal('localStorage', localStorageMock);
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      configurable: true,
    });
    window.localStorage.setItem('kanap.taskDetail.drawerOpen', 'true');

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('draws an Overview and a History tab, History last', async () => {
    renderTaskAddress('/portfolio/tasks/task-1/overview');
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'portfolio:workspace.task.tabs.overview__0',
      'portfolio:workspace.task.tabs.history__0',
    ]);
  });

  it('opens Overview from an address without a tab', async () => {
    renderTaskAddress('/portfolio/tasks/task-1');
    expect(await screen.findByLabelText('Task description')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'portfolio:workspace.task.tabs.overview__0' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('record-history-tab')).toBeNull();
  });

  it('opens the task history from the history address and keeps the properties panel', async () => {
    renderTaskAddress('/portfolio/tasks/task-1/history');
    const history = await screen.findByTestId('record-history-tab');
    expect(history).toHaveAttribute('data-table', 'tasks');
    expect(history).toHaveAttribute('data-record', 'task-1');
    expect(screen.getByRole('tab', { name: 'portfolio:workspace.task.tabs.history__0' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByLabelText('Task description')).toBeNull();
    expect(screen.getByTestId('task-properties-drawer')).toBeInTheDocument();
  });

  it('puts the tab in the address and keeps the list context', async () => {
    renderTaskAddress('/portfolio/tasks/task-1/overview?projectId=project-a&projectTab=tasks');
    fireEvent.click(await screen.findByRole('tab', { name: 'portfolio:workspace.task.tabs.history__0' }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/portfolio/tasks/task-1/history?projectId=project-a&projectTab=tasks'));
  });
});

// The task panel has its own layout, with the same edge as the other records' panels and its own
// width (fried, 20/11).
describe('TaskWorkspacePage panel width', () => {
  const panelEdge = () => screen.getByRole('separator', { name: 'portfolio:workspace.resizeProperties__0' });
  const panelWidth = () => screen.getByTestId('properties-panel-frame').style.getPropertyValue('--properties-panel-width');

  function setUp({ narrow = false, stored = {} as Record<string, string> } = {}) {
    vi.clearAllMocks();
    translationMock.reset();
    taskQueryMock.task = makeTask();
    taskQueryMock.isLoading = false;
    taskQueryMock.refetch.mockReset();
    taskQueryMock.refetch.mockResolvedValue(undefined);

    const localStorageMock = createLocalStorageMock();
    vi.stubGlobal('localStorage', localStorageMock);
    Object.defineProperty(window, 'localStorage', { value: localStorageMock, configurable: true });
    window.localStorage.setItem('kanap.taskDetail.drawerOpen', 'true');
    Object.entries(stored).forEach(([key, value]) => window.localStorage.setItem(key, value));
    Object.defineProperty(window, 'innerWidth', { value: 1400, configurable: true, writable: true });

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: narrow,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true, writable: true });
  });

  it('widens the panel from its edge, within 280px and 520px, and keeps the width for tasks', async () => {
    setUp();
    renderTaskAddress('/portfolio/tasks/task-1/overview');
    await screen.findByTestId('task-properties-drawer');

    expect(panelWidth()).toBe('280px');
    fireEvent.pointerDown(panelEdge(), { button: 0, pointerId: 1, clientX: 1000 });
    fireEvent.pointerMove(panelEdge(), { pointerId: 1, clientX: 880 });
    expect(panelWidth()).toBe('400px');
    fireEvent.pointerMove(panelEdge(), { pointerId: 1, clientX: 300 });
    expect(panelWidth()).toBe('520px');
    fireEvent.pointerMove(panelEdge(), { pointerId: 1, clientX: 1300 });
    expect(panelWidth()).toBe('280px');
    fireEvent.pointerMove(panelEdge(), { pointerId: 1, clientX: 900 });
    fireEvent.pointerUp(panelEdge(), { pointerId: 1, clientX: 900 });
    expect(panelWidth()).toBe('380px');
    expect(window.localStorage.getItem('kanap.taskDetail.drawerWidth')).toBe('380');
  });

  it('takes the stored width back, and returns to 280px on a double-click, an arrow key and Enter', async () => {
    setUp({ stored: { 'kanap.taskDetail.drawerWidth': '440' } });
    renderTaskAddress('/portfolio/tasks/task-1/overview');
    await screen.findByTestId('task-properties-drawer');

    expect(panelWidth()).toBe('440px');
    fireEvent.doubleClick(panelEdge());
    expect(panelWidth()).toBe('280px');
    fireEvent.keyDown(panelEdge(), { key: 'ArrowLeft' });
    expect(panelWidth()).toBe('296px');
    fireEvent.keyDown(panelEdge(), { key: 'Enter' });
    expect(panelWidth()).toBe('280px');
    expect(window.localStorage.getItem('kanap.taskDetail.drawerWidth')).toBe('280');
  });

  it('draws no edge below md, and keeps the stored width', async () => {
    setUp({ narrow: true, stored: { 'kanap.taskDetail.drawerWidth': '440' } });
    renderTaskAddress('/portfolio/tasks/task-1/overview');
    await screen.findByTestId('task-properties-drawer');

    expect(screen.queryByRole('separator', { name: 'portfolio:workspace.resizeProperties__0' })).toBeNull();
    expect(screen.queryByTestId('properties-panel-frame')).toBeNull();
    expect(window.localStorage.getItem('kanap.taskDetail.drawerWidth')).toBe('440');
  });
});
