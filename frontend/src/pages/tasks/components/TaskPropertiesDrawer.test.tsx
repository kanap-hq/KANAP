import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { ThemeModeProvider, createAppTheme } from '../../../config/ThemeContext';
import TaskPropertiesDrawer from './TaskPropertiesDrawer';

const TASK_TYPES = [
  { id: 'tt-task', name: 'Task', code: 'task', description: 'Standard task or work item', is_active: true, display_order: 0 },
  { id: 'tt-bug', name: 'Defect', code: 'bug', description: null, is_active: true, display_order: 1 },
  { id: 'tt-problem', name: 'Problem', code: 'problem', description: null, is_active: true, display_order: 2 },
  { id: 'tt-own', name: 'Change', code: null, description: null, is_active: true, display_order: 3 },
];

const LOOKUP_PEOPLE = [
  { id: 'u-camille', first_name: 'Camille', last_name: 'Bernard', email: 'camille.bernard@fromage-co.com', status: 'enabled' },
  { id: 'u-lea', first_name: 'Léa', last_name: 'Martin', email: null, status: 'enabled' },
];

// The phase list of a project task arrives after the first render on screen. The holder lets a
// test keep that query pending (`pending: true`) and settle it once; without it the query
// answers `[]`, as the fallback below already did.
const phasesState: { pending: boolean; data: Array<{ id: string; name: string }> } = { pending: false, data: [] };
let settlePhases: ((response: { data: Array<{ id: string; name: string }> }) => void) | null = null;

vi.mock('../../../api', () => ({
  default: {
    get: vi.fn((url: string) => {
      if (url === '/portfolio/classification/task-types') return Promise.resolve({ data: TASK_TYPES });
      if (url === '/users/lookup') return Promise.resolve({ data: { items: LOOKUP_PEOPLE, has_more: false } });
      if (url.endsWith('/phases')) {
        if (!phasesState.pending) return Promise.resolve({ data: phasesState.data });
        return new Promise<{ data: Array<{ id: string; name: string }> }>((resolve) => { settlePhases = resolve; });
      }
      return Promise.resolve({ data: [] });
    }),
  },
}));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('./DrawerKnowledgeSection', () => ({ default: () => null }));

import api from '../../../api';

const apiGet = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;

const task = (over: Record<string, unknown> = {}) => ({
  id: '',
  status: 'open',
  task_type_id: 'tt-task',
  task_type_name: 'Task',
  task_type_code: 'task',
  priority_level: 'normal',
  start_date: null,
  due_date: null,
  assignee_user_id: null,
  assignee_name: null,
  creator_id: null,
  creator_name: null,
  owner_ids: [],
  viewer_ids: [],
  labels: [],
  related_object_type: null,
  related_object_id: null,
  related_object_name: null,
  phase_id: null,
  phase_name: null,
  category_id: null,
  category_name: null,
  stream_id: null,
  stream_name: null,
  ...over,
});

function renderDrawer(props: { readOnly: boolean; task?: ReturnType<typeof task>; onPatch?: (patch: Record<string, unknown>) => void; onRelationChange?: () => void }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeModeProvider>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter>
            <TaskPropertiesDrawer task={props.task ?? task()} open onToggle={() => {}} onPatch={props.onPatch ?? (() => {})} readOnly={props.readOnly} onRelationChange={props.onRelationChange} isCreate />
          </MemoryRouter>
        </ThemeProvider>
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
}

/** The property row whose label is `label` (the label box is the direct parent of the text). */
function fieldRow(label: string): HTMLElement {
  const row = screen.getByText(label).parentElement;
  if (!row) throw new Error(`missing row for ${label}`);
  return row;
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('TaskPropertiesDrawer assets', () => {
  it('names the assets field with the family label', async () => {
    await i18n.changeLanguage('fr');
    renderDrawer({ readOnly: false, task: task({ assets: [], asset_ids: [] }) });
    expect(screen.getByText('Actifs')).toBeTruthy();
    expect(screen.queryByText('Assets')).toBeNull();
  });
});

describe('TaskPropertiesDrawer task type', () => {
  it('shows the shipped type of the record in the user\'s language', async () => {
    await i18n.changeLanguage('fr');
    renderDrawer({ readOnly: true });
    expect(await screen.findByText('Tâche')).toBeTruthy();
    expect(screen.queryByText('Task')).toBeNull();
  });

  it('offers the shipped types in the user\'s language, and the renamed and added ones as they are', async () => {
    await i18n.changeLanguage('fr');
    renderDrawer({ readOnly: false });
    await waitFor(() => expect(screen.getByText('Tâche')).toBeTruthy());
    fireEvent.mouseDown(screen.getByText('Tâche'));
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((node) => node.textContent)).toEqual(['—', 'Tâche', 'Defect', 'Problème', 'Change']);
  });
});

describe('TaskPropertiesDrawer people', () => {
  const named = task({
    creator_id: 'u-camille',
    creator_name: 'Camille Bernard',
    assignee_user_id: 'u-marc',
    assignee_name: 'Marc Zola',
  });

  it('shows the requestor by name in the same control as the assignee, and never the email', async () => {
    apiGet.mockClear();
    renderDrawer({ readOnly: false, task: named });
    const requestor = within(fieldRow('Requestor')).getByRole('button', { name: 'Camille Bernard' });
    const assignee = within(fieldRow('Assignee')).getByRole('button', { name: 'Marc Zola' });
    expect(requestor.tagName).toBe(assignee.tagName);
    expect(within(fieldRow('Requestor')).queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('camille.bernard@fromage-co.com')).toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
    expect(apiGet.mock.calls.some((call) => call[0] === '/users/lookup')).toBe(false);
    expect(screen.queryByText('camille.bernard@fromage-co.com')).toBeNull();
  });

  it('uses the same empty placeholder style as the assignee', () => {
    renderDrawer({ readOnly: false });
    expect(within(fieldRow('Requestor')).getByRole('button', { name: 'Requestor missing' })).toBeEnabled();
    expect(within(fieldRow('Assignee')).getByRole('button', { name: 'Assignee missing' })).toBeEnabled();
  });

  it('patches creator_id from the anchored search', async () => {
    const onPatch = vi.fn();
    renderDrawer({ readOnly: false, onPatch, task: named });
    fireEvent.click(within(fieldRow('Requestor')).getByRole('button', { name: 'Camille Bernard' }));
    expect(await screen.findByPlaceholderText('Requestor')).toBeTruthy();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Léa Martin' }));
    expect(onPatch).toHaveBeenCalledWith({ creator_id: 'u-lea' });
  });

  it('shows the name without opening a control when read-only', () => {
    const onPatch = vi.fn();
    renderDrawer({ readOnly: true, onPatch, task: named });
    const requestor = within(fieldRow('Requestor')).getByRole('button', { name: 'Camille Bernard' });
    const assignee = within(fieldRow('Assignee')).getByRole('button', { name: 'Marc Zola' });
    expect(requestor).toBeDisabled();
    expect(assignee).toBeDisabled();
    fireEvent.click(requestor);
    expect(screen.queryByPlaceholderText('Requestor')).toBeNull();
    expect(onPatch).not.toHaveBeenCalled();
    expect(screen.queryByText('camille.bernard@fromage-co.com')).toBeNull();
  });
});

describe('TaskPropertiesDrawer linked records the person cannot read', () => {
  it('leaves out the applications, the assets and the object the task belongs to', () => {
    // The API sends no id and no name for a module the person does not read: the rows disappear.
    renderDrawer({
      readOnly: true,
      task: task({
        related_object_type: 'project',
        related_object_id: null,
        related_object_name: null,
        related_object_hidden: true,
        phase_name: 'Build',
        applications: null,
        application_ids: null,
        assets: null,
        asset_ids: null,
      }),
    });
    for (const label of ['Related to', 'Phase', 'Applications', 'Assets']) {
      expect(screen.queryByText(label)).toBeNull();
    }
    expect(screen.queryByText('Standalone task')).toBeNull();
  });

  it('shows them to a reader of their modules', () => {
    renderDrawer({
      readOnly: true,
      task: task({
        related_object_type: 'project',
        related_object_id: 'p-1',
        related_object_name: 'ERP rollout',
        phase_name: 'Build',
        applications: [{ id: 'a-1', name: 'CheeseTrack', sequential_id: 'APP-36' }],
        application_ids: ['a-1'],
        assets: [],
        asset_ids: [],
      }),
    });
    expect(within(fieldRow('Related to')).getByText('ERP rollout')).toBeTruthy();
    expect(within(fieldRow('Applications')).getByText('APP-36 CheeseTrack')).toBeTruthy();
    expect(screen.getByText('Assets')).toBeTruthy();
  });
});

describe('TaskPropertiesDrawer applications read in part', () => {
  it('keeps the field with the applications the API sends, and nothing about the others', () => {
    // A Business Contributor gets the applications of their participation only: the field shows
    // them (here none), with no count or mention of the applications they do not read.
    renderDrawer({
      readOnly: true,
      task: task({ applications: [], application_ids: [] }),
    });
    const row = fieldRow('Applications');
    expect(row).toBeTruthy();
    expect(row.textContent).not.toMatch(/\d|other|more/i);
  });
});

describe('TaskPropertiesDrawer labels', () => {
  it('adds and removes a label through onPatch', async () => {
    const user = userEvent.setup();
    const onPatch = vi.fn();
    renderDrawer({ readOnly: false, onPatch, task: task({ labels: ['alpha'] }) });
    const field = within(fieldRow('Labels')).getByRole('combobox', { name: 'Labels' });
    expect(field.textContent).toBe('alpha');
    fireEvent.mouseDown(field);
    const search = screen.getByRole('combobox', { name: 'e.g., urgent' });
    await user.type(search, ' beta');
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Add “beta”' })).toBeTruthy();
    await user.keyboard('{Enter}');
    expect(onPatch).toHaveBeenCalledWith({ labels: ['alpha', 'beta'] });
    await user.clear(search);
    await user.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'alpha' }));
    expect(onPatch).toHaveBeenLastCalledWith({ labels: [] });
  });

  it('shows the labels as text to a reader', () => {
    const { container } = renderDrawer({ readOnly: true, task: task({ labels: ['alpha', 'beta'] }) });
    const row = fieldRow('Labels');
    expect(within(row).getByText('alpha, beta')).toBeTruthy();
    expect(within(row).queryByRole('combobox')).toBeNull();
    expect(container.querySelector('.MuiChip-root')).toBeNull();
  });
});

describe('TaskPropertiesDrawer phase while its list loads', () => {
  // MUI writes its out-of-range warning through console.warn (SelectInput); both channels are
  // watched so the check holds whichever one the installed version uses.
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  const outOfRange = () => [...warn.mock.calls, ...error.mock.calls]
    .map((call) => String(call[0]))
    .filter((text) => text.includes('out-of-range'));

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
    phasesState.pending = false;
    phasesState.data = [];
    settlePhases = null;
  });

  const projectTask = task({
    related_object_type: 'project',
    related_object_id: 'p-1',
    related_object_name: 'ERP rollout',
    phase_id: 'ph-1',
    phase_name: 'Build',
  });

  it('keeps the held phase in the field while the list is empty, and warns nothing', async () => {
    phasesState.pending = true;
    const onPatch = vi.fn();
    renderDrawer({ readOnly: false, onPatch, task: projectTask });

    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('Phase')).getByRole('combobox')).toHaveTextContent('Build');
    expect(onPatch).not.toHaveBeenCalled();

    // The list arrives with the phase the record holds: the field keeps its name, the value stays selected.
    await act(async () => {
      phasesState.data = [{ id: 'ph-1', name: 'Build' }, { id: 'ph-2', name: 'Verify' }];
      settlePhases?.({ data: phasesState.data });
    });
    expect(outOfRange()).toEqual([]);
    expect(onPatch).not.toHaveBeenCalled();

    fireEvent.mouseDown(within(fieldRow('Phase')).getByRole('combobox'));
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual(['Project-level', 'Build', 'Verify']);
    expect(within(listbox).getByRole('option', { name: 'Build' })).toHaveAttribute('aria-selected', 'true');
    expect(onPatch).not.toHaveBeenCalled();
  });

  it('keeps a phase the list does not hold in the field and out of the list', async () => {
    phasesState.data = [{ id: 'ph-2', name: 'Verify' }];
    renderDrawer({ readOnly: false, task: projectTask });

    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('Phase')).getByRole('combobox')).toHaveTextContent('Build');

    fireEvent.mouseDown(within(fieldRow('Phase')).getByRole('combobox'));
    const listbox = await screen.findByRole('listbox');
    await waitFor(() => expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual(['Project-level', 'Verify']));
    expect(within(listbox).queryByText('Build')).toBeNull();
  });
});

describe('TaskPropertiesDrawer field names', () => {
  it('names each field after its property row', () => {
    renderDrawer({ readOnly: false, onRelationChange: () => {}, task: task({ assets: [], asset_ids: [] }) });
    for (const name of ['Company', 'Viewers', 'Assets', 'Related to']) {
      expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
    }
    for (const name of ['Start date', 'Due date']) {
      expect(screen.getByRole('textbox', { name })).toBeInTheDocument();
    }
  });
});
