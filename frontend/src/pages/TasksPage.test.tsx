import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createAppTheme } from '../config/ThemeContext';
import CheckboxSetFilter from '../components/CheckboxSetFilter';
import TasksPage from './TasksPage';
import { ACTIVE_TASK_STATUSES } from './tasks/task.constants';

const deleteButton = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
const grid = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
const auth = vi.hoisted(() => ({ write: true }));
const post = vi.hoisted(() => vi.fn());
const t = vi.hoisted(() => (key: string) => key);

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (_area: string, level: string) => level === 'reader' || auth.write,
    profile: null,
    user: null,
  }),
}));
vi.mock('../api', () => ({
  default: {
    get: vi.fn(async (url: string) => (
      url === '/portfolio/classification/task-types' ? { data: [] } : { data: { items: [] } }
    )),
    post,
  },
}));
vi.mock('../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'fromage' }) }));
vi.mock('../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../components/ServerDataGrid', () => ({
  default: (props: Record<string, any>) => {
    grid.props = props;
    return null;
  },
}));
vi.mock('../components/csv', () => ({ CsvExportDialogV2: () => null, CsvImportDialogV2: () => null }));
vi.mock('../components/PageHeader', () => ({ default: ({ actions }: { actions?: React.ReactNode }) => <div>{actions}</div> }));
vi.mock('../components/DeleteSelectedButton', () => ({
  default: (props: Record<string, any>) => {
    deleteButton.props = props;
    return null;
  },
}));

describe('TasksPage delete', () => {
  beforeEach(() => {
    auth.write = true;
    grid.props = null;
  });

  it('asks the delete check before its confirmation, and names the tasks in its words', async () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><TasksPage /></MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const props = deleteButton.props!;
    expect(props).not.toBeNull();
    const refused = [{ id: 'a', name: 'Origin', code: 'TASK_REQUEST_ORIGIN', usages: [], params: { reference: 'REQ-4' } }];
    post.mockResolvedValueOnce({ data: { refused } });
    expect(await props.checkDelete(['a', 'b'])).toEqual({ refused });
    expect(post).toHaveBeenCalledWith('/tasks/delete-check', { ids: ['a', 'b'] });
    expect(String(props.itemLabels.toDelete(2))).toBe('tasks.delete.toDelete');
    expect(String(props.itemLabels.kept(1))).toBe('tasks.delete.kept');
  });

  it('says the list is empty in one line, with the creation for someone who may create', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><TasksPage /></MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const emptyState = grid.props?.emptyState as React.ReactElement;
    render(<ThemeProvider theme={createAppTheme('light')}>{emptyState}</ThemeProvider>);
    const empty = screen.getByTestId('tasks-empty');
    expect(empty.textContent).toContain('tasks.empty');
    expect(empty.querySelector('button')?.textContent).toBe('tasks.actions.new');
  });

  it('names by their label the types and contexts a restored filter selects and no task has', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><TasksPage /></MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const column = (field: string) => (grid.props?.columns as Array<Record<string, any>>).find((c) => c.field === field)!;
    const context = column('related_object_type').filterParams.labelFormatter;
    expect(context('contract')).toBe('context.contract');
    expect(context(null)).toBe('tasks.values.standalone');
    // A budget line by its nature, in the words of the stored types of before.
    expect(context('opex')).toBe('context.spend_item');
    expect(context('capex')).toBe('context.capex_item');
    // The cell shows a budget line by its nature, from the row.
    const cell = (data: Record<string, unknown>) => {
      const view = render(<ThemeProvider theme={createAppTheme('light')}>{column('related_object_type').cellRenderer({ data, value: data.related_object_type })}</ThemeProvider>);
      const text = view.container.textContent;
      view.unmount();
      return text;
    };
    expect(cell({ related_object_type: 'spend_item', related_object_nature: 'capex' })).toBe('context.capex_item');
    expect(cell({ related_object_type: 'spend_item', related_object_nature: 'opex' })).toBe('context.spend_item');
    expect(cell({ related_object_type: 'contract' })).toBe('context.contract');
    expect(cell({ related_object_type: null })).toBe('tasks.values.standalone');
    const type = column('task_type_name').filterParams.labelFormatter;
    expect(type('Unknown type')).toBe('Unknown type');
    expect(type(null)).toBe('shared.blankValue');
  });

  it('opens a context filter kept from before on the natures it meant', () => {
    const filters = encodeURIComponent(JSON.stringify({ related_object_type: { filterType: 'set', values: ['capex_item', 'spend_item'] } }));
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[`/portfolio/tasks?filters=${filters}`]}><TasksPage /></MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const model = grid.props?.initialState?.filter?.filterModel;
    expect(model.related_object_type).toEqual({ filterType: 'set', values: ['capex', 'opex'] });
    expect(model.status).toEqual({ filterType: 'set', values: ACTIVE_TASK_STATUSES });
  });

  function statusCell(value: unknown) {
    const column = (grid.props?.columns as Array<Record<string, any>>).find((c) => c.field === 'status')!;
    const view = render(
      <ThemeProvider theme={createAppTheme('light')}>
        {column.cellRenderer({ value, data: value == null ? undefined : { id: 'row-1', status: value } })}
      </ThemeProvider>,
    );
    const result = { text: view.container.textContent ?? '', html: view.container.innerHTML };
    view.unmount();
    return result;
  }

  it('leaves the status cell empty when the row has no status', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><TasksPage /></MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    for (const value of [undefined, null, '']) {
      const cell = statusCell(value);
      expect(cell.text).toBe('');
      expect(cell.html).toBe('');
    }
    const open = statusCell('open');
    expect(open.text).toBe('statuses.task.open');
    expect(open.html).not.toBe('');
  });

  it('leaves the creation out of the empty list for a reader', () => {
    auth.write = false;
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><TasksPage /></MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const emptyState = grid.props?.emptyState as React.ReactElement;
    render(<ThemeProvider theme={createAppTheme('light')}>{emptyState}</ThemeProvider>);
    expect(screen.getByTestId('tasks-empty').textContent).toBe('tasks.empty');
    expect(screen.getByTestId('tasks-empty').querySelector('button')).toBeNull();
  });
});

function renderTasks(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/tasks${search}`]}><TasksPage /></MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

/** The filters of the address a task's link opens, once the list has reported `filterModel`. */
function taskLinkFilters(filterModel: Record<string, unknown>) {
  act(() => grid.props!.onQueryStateChange({ sort: 'priority_score:DESC', q: '', filterModel }));
  const column = (grid.props!.columns as Array<Record<string, any>>).find((c) => c.field === 'item_number')!;
  const view = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        {column.cellRenderer({
          value: 4,
          valueFormatted: 'T-4',
          data: { id: 'row-1', item_number: 4, title: 'Origin' },
        })}
      </MemoryRouter>
    </ThemeProvider>,
  );
  const href = view.getByRole('link', { name: 'T-4' }).getAttribute('href')!;
  view.unmount();
  const filters = new URLSearchParams(href.split('?')[1] ?? '').get('filters');
  return filters ? JSON.parse(filters) : null;
}

describe('TasksPage default status filter', () => {
  beforeEach(() => {
    grid.props = null;
  });

  it('opens on the active statuses when the address names none', () => {
    const view = renderTasks();
    expect(grid.props!.initialState.filter.filterModel.status.values).toEqual(ACTIVE_TASK_STATUSES);
    view.unmount();
  });

  it('keeps a cleared status filter cleared when the address says so', () => {
    const view = renderTasks(`?filters=${encodeURIComponent(JSON.stringify({ status: null }))}`);
    expect(grid.props!.initialState.filter.filterModel.status).toBeNull();
    view.unmount();
  });

  it('opens a task with the status filter cleared, so the list comes back without it', () => {
    const view = renderTasks();
    expect(taskLinkFilters({})).toEqual({ status: null });
    view.unmount();
  });

  it('opens a task with the status filter the person chose, including every status and none', () => {
    const view = renderTasks();
    const chosen = { filterType: 'set', values: ['done'] };
    expect(taskLinkFilters({ status: chosen }).status).toEqual(chosen);
    const every = { filterType: 'set', values: ['open', 'in_progress', 'pending', 'in_testing', 'done', 'cancelled'] };
    expect(taskLinkFilters({ status: every }).status).toEqual(every);
    const none = { filterType: 'set', values: [] as string[] };
    expect(taskLinkFilters({ status: none }).status).toEqual(none);
    view.unmount();
  });

  it('names a selected status the list does not return, including pending and in testing', async () => {
    const view = renderTasks();
    const column = (grid.props!.columns as Array<Record<string, any>>).find((c) => c.field === 'status')!;
    const filterRef = React.createRef<any>();
    const model = { status: { filterType: 'set', values: ['open', 'pending', 'in_testing'] } };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const filter = render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <CheckboxSetFilter
            ref={filterRef}
            {...({
              api: { getFilterModel: () => model, setFilterModel: vi.fn() },
              column: { getColId: () => 'status' },
              colDef: { field: 'status' },
              context: { getQueryState: () => ({}) },
              ...column.filterParams,
              getValues: async () => [{ value: 'open', label: 'statuses.task.open' }],
            } as any)}
          />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    act(() => { filterRef.current.afterGuiAttached(); });
    expect(await screen.findByRole('checkbox', { name: 'statuses.task.open' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'pending' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'in_testing' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'statuses.task.pending' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'statuses.task.in_testing' })).toBeInTheDocument();
    filter.unmount();
    view.unmount();
  });
});

describe('TasksPage priority, phase, assignee and requestor columns', () => {
  beforeEach(() => {
    grid.props = null;
  });

  const column = (field: string) => (grid.props!.columns as Array<Record<string, any>>).find((c) => c.field === field)!;

  // The context column is filtered and sorted by the server on the row's field
  // `related_object_type` (its context: `TASK_CONTEXT_SQL`): the grid sends its model under that
  // key, and its values come from the server, a budget line by its nature.
  it('keep the context column on the field the server filters and sorts', async () => {
    const view = renderTasks();
    const context = column('related_object_type');
    expect(context.colId ?? context.field).toBe('related_object_type');
    expect(context.valueGetter).toBeUndefined();
    expect(context.filter).toBe(CheckboxSetFilter);
    expect(context.sortable).not.toBe(false);
    const { default: api } = await import('../api');
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { related_object_type: ['contract', 'opex', null, 'capex', 'project'] } }) as any);
    const options = await context.filterParams.getValues({ context: { getQueryState: () => ({}) } });
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/tasks/filter-values', expect.objectContaining({ params: expect.objectContaining({ fields: 'related_object_type' }) }));
    expect(options.map((option: { value: string | null }) => option.value)).toEqual([null, 'project', 'opex', 'capex', 'contract']);
    expect(options.find((option: { value: string | null }) => option.value === 'capex')?.label).toBe('context.capex_item');
    view.unmount();
  });

  it('offer their values with check boxes, the priorities by their label and in their order', async () => {
    const view = renderTasks();
    for (const field of ['priority_level', 'phase_name', 'assignee_name', 'creator_name']) {
      expect(column(field).filter).toBe(CheckboxSetFilter);
    }
    const { default: api } = await import('../api');
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { priority_level: ['low', null, 'blocker', 'normal'] } }) as any);
    const options = await column('priority_level').filterParams.getValues({ context: { getQueryState: () => ({}) } });
    expect(vi.mocked(api.get)).toHaveBeenLastCalledWith('/tasks/filter-values', expect.objectContaining({ params: expect.objectContaining({ fields: 'priority_level' }) }));
    expect(options).toEqual([
      { value: 'blocker', label: 'priority.blocker' },
      { value: 'normal', label: 'priority.normal' },
      { value: 'low', label: 'priority.low' },
      { value: null, label: 'shared.blankValue' },
    ]);
    expect(column('priority_level').filterParams.labelFormatter('high')).toBe('priority.high');
    // A task without a phase reads "Project-level", in the filter as in the list.
    expect(column('phase_name').filterParams.labelFormatter(null)).toBe('tasks.values.projectLevel');
    vi.mocked(api.get).mockImplementationOnce(async () => ({ data: { phase_name: ['Design', null] } }) as any);
    expect(await column('phase_name').filterParams.getValues({ context: { getQueryState: () => ({}) } })).toEqual([
      { value: 'Design', label: 'Design' },
      { value: null, label: 'tasks.values.projectLevel' },
    ]);
    view.unmount();
  });

  it('opens a column without the text filter a saved address gave it, and keeps every other filter', () => {
    const filters = {
      assignee_name: { filterType: 'text', type: 'contains', filter: 'ana' },
      priority_level: { filterType: 'set', values: ['high'] },
      title: { filterType: 'text', type: 'contains', filter: 'audit' },
      status: { filterType: 'set', values: ['open'] },
    };
    const view = renderTasks(`?filters=${encodeURIComponent(JSON.stringify(filters))}`);
    expect(grid.props!.initialState.filter.filterModel).toEqual({
      priority_level: { filterType: 'set', values: ['high'] },
      title: { filterType: 'text', type: 'contains', filter: 'audit' },
      status: { filterType: 'set', values: ['open'] },
    });
    view.unmount();
  });

  it('opens an "equal to" of a saved address on that one value when the column lists it as such', async () => {
    const { default: api } = await import('../api');
    const previous = vi.mocked(api.get).getMockImplementation();
    onTestFinished(() => { vi.mocked(api.get).mockImplementation(previous as any); });
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => {
      if (url === '/tasks/filter-values') {
        expect(config?.params).toEqual({
          fields: 'priority_level,assignee_name',
          filters: JSON.stringify({ status: { filterType: 'set', values: ['open'] } }),
        });
        return { data: { priority_level: ['high', 'low'], assignee_name: ['Ana Martin', null] } } as any;
      }
      return (previous as any)(url, config);
    });
    const filters = {
      // The stored value: kept as its value.
      assignee_name: { filterType: 'text', type: 'equals', filter: 'Ana Martin' },
      // A translated label, which the server never matched: left out.
      priority_level: { filterType: 'text', type: 'equals', filter: 'Haute' },
      status: { filterType: 'set', values: ['open'] },
    };
    const view = renderTasks(`?filters=${encodeURIComponent(JSON.stringify(filters))}`);
    await waitFor(() => expect(grid.props?.initialState?.filter?.filterModel).toBeTruthy());
    expect(grid.props!.initialState.filter.filterModel).toEqual({
      assignee_name: { filterType: 'set', values: ['Ana Martin'] },
      status: { filterType: 'set', values: ['open'] },
    });
    view.unmount();
  });

  it('reads the values under the other filters of the address, as the list opens them', async () => {
    const { default: api } = await import('../api');
    const previous = vi.mocked(api.get).getMockImplementation();
    onTestFinished(() => { vi.mocked(api.get).mockImplementation(previous as any); });
    vi.mocked(api.get).mockImplementation(async (url: string, config?: any) => {
      if (url === '/tasks/filter-values') {
        // Without a status filter the server leaves done tasks out, and their assignee with them.
        const doneShown = String(config?.params?.filters ?? '').includes('"done"');
        return { data: { assignee_name: doneShown ? ['Ana Martin', 'Old Hand'] : ['Ana Martin'] } } as any;
      }
      return (previous as any)(url, config);
    });
    const filters = {
      assignee_name: { filterType: 'text', type: 'equals', filter: 'Old Hand' },
      status: { filterType: 'set', values: ['done'] },
    };
    const view = renderTasks(`?filters=${encodeURIComponent(JSON.stringify(filters))}`);
    await waitFor(() => expect(grid.props?.initialState?.filter?.filterModel).toBeTruthy());
    expect(grid.props!.initialState.filter.filterModel).toEqual({
      assignee_name: { filterType: 'set', values: ['Old Hand'] },
      status: { filterType: 'set', values: ['done'] },
    });
    view.unmount();
  });
});

