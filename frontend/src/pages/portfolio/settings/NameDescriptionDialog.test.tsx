import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import ClassificationTab from './ClassificationTab';
import EmploymentTypesTab from './EmploymentTypesTab';
import { NameDescriptionDialog } from './NameDescriptionDialog';
import TeamsTab from './TeamsTab';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('react-i18next', () => {
  const t = (key: string, options?: Record<string, unknown>) => {
    const values = options ? Object.entries(options).filter(([name]) => name !== 'defaultValue') : [];
    return values.length ? `${key} ${JSON.stringify(Object.fromEntries(values))}` : key;
  };
  return {
    initReactI18next: { type: '3rdParty', init: () => undefined },
    useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  };
});
// An unscoped person: the classification deletes are offered.
// The contract types' daily costs have their own tests (EmploymentTypesTab.rates.test.tsx).
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (resource: string) => resource !== 'portfolio_costs' }) }));

const duplicate = { response: { status: 409, data: { statusCode: 409, code: 'duplicate', message: 'taken' } } };
const plainRefusal = { response: { status: 400, data: { statusCode: 400, message: 'name cannot be empty' } } };

function renderNode(node: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>{node}</KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const enter = (element: HTMLElement) => fireEvent.keyDown(element, { key: 'Enter' });

function openDialog(props: Partial<React.ComponentProps<typeof NameDescriptionDialog>> = {}) {
  const save = props.save ?? vi.fn().mockResolvedValue(undefined);
  const onClose = props.onClose ?? vi.fn();
  const onSaved = props.onSaved ?? vi.fn();
  renderNode(
    <NameDescriptionDialog
      open
      title="Create source"
      duplicateMessage="Another source already has this name."
      {...props}
      save={save}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  const dialog = screen.getByRole('dialog', { name: props.title ?? 'Create source' });
  return { dialog, save, onClose, onSaved, name: within(dialog).getByRole('textbox', { name: 'settings.fields.name' }) };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.post.mockResolvedValue({ data: {} });
  api.patch.mockResolvedValue({ data: {} });
});

describe('name and description dialog', () => {
  it('draws its labels above the fields, the name required', () => {
    const { dialog } = openDialog();
    for (const label of ['settings.fields.name', 'settings.fields.description']) {
      // A required label holds its text in a span, apart from the asterisk.
      expect(within(dialog).getByText(label, { selector: '.kanap-field-label, .kanap-field-label > span' })).toBeInTheDocument();
    }
    expect(dialog.querySelector('.MuiInputLabel-root')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'buttons.save' })).toBeDisabled();
  });

  it('opens with the values of the record edited', () => {
    const { dialog, name } = openDialog({ title: 'Edit source', initialName: 'Board', initialDescription: 'Steering board' });
    expect(name).toHaveValue('Board');
    expect(within(dialog).getByRole('textbox', { name: 'settings.fields.description' })).toHaveValue('Steering board');
  });

  it('saves on Enter from the name, never from the description', async () => {
    const { dialog, name, save, onSaved } = openDialog();
    fireEvent.change(name, { target: { value: 'Board' } });
    const description = within(dialog).getByRole('textbox', { name: 'settings.fields.description' });
    fireEvent.change(description, { target: { value: 'Line one' } });
    enter(description);
    expect(save).not.toHaveBeenCalled();
    enter(name);
    await waitFor(() => expect(save).toHaveBeenCalledWith('Board', 'Line one'));
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('says a taken name under the name field, and takes it away when the name changes', async () => {
    const { dialog, name } = openDialog({ save: vi.fn().mockRejectedValue(duplicate) });
    fireEvent.change(name, { target: { value: 'Board' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    expect(await within(dialog).findByText('Another source already has this name.')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    fireEvent.change(name, { target: { value: 'Board 2' } });
    expect(within(dialog).queryByText('Another source already has this name.')).toBeNull();
  });

  it('says any other refusal in the footer, translated, never the server sentence', async () => {
    const { dialog, name, onSaved } = openDialog({ save: vi.fn().mockRejectedValue(plainRefusal) });
    fireEvent.change(name, { target: { value: 'Board' } });
    enter(name);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('settings.messages.saveFailed');
    expect(within(dialog).queryByText('name cannot be empty')).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('cancels on Escape', () => {
    const { name, save, onClose } = openDialog();
    fireEvent.keyDown(name, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows the name alone for a contract type, with its hint while the name is the shipped one', () => {
    const { dialog, name } = openDialog({
      title: 'Edit contract type',
      initialName: 'Internal',
      withDescription: false,
      nameHint: (value) => (value === 'Internal' ? 'shipped hint' : undefined),
    });
    expect(within(dialog).queryByRole('textbox', { name: 'settings.fields.description' })).toBeNull();
    expect(within(dialog).getByText('shipped hint')).toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Staff' } });
    expect(within(dialog).queryByText('shipped hint')).toBeNull();
  });
});

const item = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, description: null, is_active: true, is_system: false, display_order: 0, ...extra,
});
const CLASSIFICATION = {
  sources: [item('s-1', 'Board', { is_system: true })],
  categories: [{ ...item('c-1', 'Growth'), streams: [{ ...item('st-1', 'Sales'), category_id: 'c-1' }] }],
  taskTypes: [item('tt-1', 'Task', { code: 'task', is_system: true })],
};

describe('classification tab', () => {
  beforeEach(() => api.get.mockResolvedValue({ data: CLASSIFICATION }));

  it('names the gestures of each value, and marks none', async () => {
    renderNode(<ClassificationTab canEdit />);
    for (const name of ['Board', 'Growth', 'Sales', 'Task']) {
      expect(await screen.findByRole('button', { name: `common:buttons.edit ${name}` })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `common:buttons.delete ${name}` })).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: `settings.labels.offer {"name":"${name}"}` })).toBeEnabled();
    }
    expect(screen.queryByText('settings.labels.system')).toBeNull();
    for (const add of ['addSource', 'addCategory', 'addStream', 'addTaskType']) {
      expect(screen.getByRole('button', { name: `settings.actions.${add}` })).toBeInTheDocument();
    }
  });

  it('gives the task type dialog its shipped name hint, and a taken name its sentence', async () => {
    api.patch.mockRejectedValue(duplicate);
    renderNode(<ClassificationTab canEdit />);
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.edit Task' }));
    const dialog = await screen.findByRole('dialog', { name: 'settings.classification.taskTypeDialog.editTitle' });
    expect(within(dialog).getByText('settings.classification.taskTypeDialog.shippedNameHint')).toBeInTheDocument();
    enter(within(dialog).getByRole('textbox', { name: 'settings.fields.name' }));
    expect(await within(dialog).findByText('settings.classification.messages.duplicateTaskType')).toBeInTheDocument();
    expect(api.patch).toHaveBeenCalledWith('/portfolio/classification/task-types/tt-1', { name: 'Task', description: '' });
  });

  it('creates a stream in its category, with the same body as before', async () => {
    renderNode(<ClassificationTab canEdit />);
    fireEvent.click(await screen.findByRole('button', { name: 'settings.actions.addStream' }));
    const dialog = await screen.findByRole('dialog', { name: 'settings.classification.streamDialog.createTitle' });
    const name = within(dialog).getByRole('textbox', { name: 'settings.fields.name' });
    fireEvent.change(name, { target: { value: 'Retail' } });
    enter(name);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/classification/streams', { category_id: 'c-1', name: 'Retail', description: '' }));
  });

  it('shows a reader the values without any gesture, the switches disabled', async () => {
    renderNode(<ClassificationTab canEdit={false} />);
    expect(await screen.findByText('Board')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /common:buttons\.(edit|delete)|settings\.actions\./ })).toHaveLength(0);
    for (const toggle of screen.getAllByRole('checkbox')) expect(toggle).toBeDisabled();
  });
});

describe('teams and contract types tabs', () => {
  it('names the gestures of a team, a formerly shipped one unmarked', async () => {
    api.get.mockResolvedValue({ data: [item('t-1', 'Infrastructure', { is_system: true, member_count: 2, parent_id: null })] });
    renderNode(<TeamsTab canEdit />);
    expect(await screen.findByRole('button', { name: 'common:buttons.delete Infrastructure' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common:buttons.edit Infrastructure' })).toBeInTheDocument();
    expect(screen.queryByText('settings.labels.system')).toBeNull();
  });

  it('shows a reader the teams without any gesture', async () => {
    api.get.mockResolvedValue({ data: [item('t-1', 'Infrastructure', { member_count: 2, parent_id: null })] });
    renderNode(<TeamsTab canEdit={false} />);
    expect(await screen.findByText('Infrastructure')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByRole('checkbox', { name: 'settings.labels.offer {"name":"Infrastructure"}' })).toBeDisabled();
  });

  it('shows a reader the contract types without any gesture', async () => {
    api.get.mockResolvedValue({ data: [item('e-1', 'Internal', { is_system: true, usage_count: 3 })] });
    renderNode(<EmploymentTypesTab canEdit={false} />);
    expect(await screen.findByText('Internal')).toBeInTheDocument();
    expect(screen.getByText('settings.labels.system')).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('gives a built-in contract type its shipped name hint, and a new one the name alone', async () => {
    api.get.mockResolvedValue({ data: [item('e-1', 'Internal', { is_system: true, usage_count: 3 })] });
    renderNode(<EmploymentTypesTab canEdit />);
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.edit Internal' }));
    const dialog = await screen.findByRole('dialog', { name: 'settings.employmentTypes.dialog.editTitle' });
    expect(within(dialog).getByText('settings.employmentTypes.dialog.shippedNameHint')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: 'settings.fields.description' })).toBeNull();
    const name = within(dialog).getByRole('textbox', { name: 'settings.fields.name' });
    fireEvent.change(name, { target: { value: 'Staff' } });
    enter(name);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/portfolio/employment-types/e-1', { name: 'Staff' }));
  });

  it('shows the empty contract types list as one tertiary line', async () => {
    api.get.mockResolvedValue({ data: [] });
    renderNode(<EmploymentTypesTab canEdit />);
    expect(await screen.findByText('settings.employmentTypes.empty')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
