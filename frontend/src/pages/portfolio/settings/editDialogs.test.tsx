import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import { CriterionEditDialog } from './CriterionEditDialog';
import PhaseTemplatesTab from './PhaseTemplatesTab';
import ScoringTab from './ScoringTab';
import SkillsTab from './SkillsTab';
import { PhaseTemplateEditDialog } from './PhaseTemplateEditDialog';
import { SkillEditDialog } from './SkillEditDialog';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() }));

vi.mock('../../../api', () => ({ default: api }));
vi.mock('react-i18next', () => {
  const t = (key: string) => key;
  return {
    initReactI18next: { type: '3rdParty', init: () => undefined },
    useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  };
});

const duplicate = { response: { status: 409, data: { statusCode: 409, code: 'duplicate', message: 'taken' } } };

function renderDialog(node: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>{node}</KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

const enter = (element: HTMLElement) => fireEvent.keyDown(element, { key: 'Enter' });

/** The label is drawn above the field, outside it: no floating label. */
function expectLabelAbove(dialog: HTMLElement, label: string) {
  // A required label holds its text in a span, apart from the asterisk.
  const text = within(dialog).getByText(label, { selector: '.kanap-field-label, .kanap-field-label > span' });
  expect(text).toBeInTheDocument();
  expect(dialog.querySelector('.MuiInputLabel-root')).toBeNull();
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.post.mockResolvedValue({ data: {} });
  api.patch.mockResolvedValue({ data: {} });
});

describe('criterion dialog', () => {
  const open = (onClose = vi.fn(), onSave = vi.fn()) => {
    renderDialog(<CriterionEditDialog open criterion={null} onClose={onClose} onSave={onSave} />);
    return screen.getByRole('dialog', { name: 'settings.scoring.dialog.createTitle' });
  };

  it('draws its labels above the fields, the mandatory column with its hint', () => {
    const dialog = open();
    expectLabelAbove(dialog, 'settings.fields.name');
    expectLabelAbove(dialog, 'settings.scoring.dialog.weight');
    expectLabelAbove(dialog, 'settings.scoring.dialog.mandatory');
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('saves on Enter from the name, never from a scale value', async () => {
    const onSave = vi.fn();
    const dialog = open(vi.fn(), onSave);
    enter(within(dialog).getByRole('textbox', { name: 'settings.scoring.dialog.valueLabelPlaceholder 1' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'settings.fields.name' }), { target: { value: 'Impact' } });
    enter(within(dialog).getByRole('textbox', { name: 'settings.scoring.dialog.valueLabelPlaceholder 2' }));
    expect(api.post).not.toHaveBeenCalled();

    enter(within(dialog).getByRole('textbox', { name: 'settings.fields.name' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/criteria', expect.objectContaining({ name: 'Impact' })));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('says a taken name under the name field', async () => {
    api.post.mockRejectedValue(duplicate);
    const dialog = open();
    const name = within(dialog).getByRole('textbox', { name: 'settings.fields.name' });
    fireEvent.change(name, { target: { value: 'Impact' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.save' }));
    expect(await within(dialog).findByText('settings.scoring.messages.duplicateName')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    // Typing again takes the refusal away.
    fireEvent.change(name, { target: { value: 'Impact 2' } });
    expect(within(dialog).queryByText('settings.scoring.messages.duplicateName')).toBeNull();
  });

  it('sends no weight of 0 or below, and says so under the weight', () => {
    const dialog = open();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'settings.fields.name' }), { target: { value: 'Impact' } });
    const weight = within(dialog).getByRole('textbox', { name: 'settings.scoring.dialog.weight' });
    fireEvent.change(weight, { target: { value: '0' } });
    expect(within(dialog).getByText('settings.scoring.dialog.weightPositive')).toBeInTheDocument();
    expect(weight).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByRole('button', { name: 'buttons.save' })).toBeDisabled();
    enter(within(dialog).getByRole('textbox', { name: 'settings.fields.name' }));
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each([
    ['a plain server sentence', { response: { status: 400, data: { statusCode: 400, error: 'Bad Request', message: 'Weight must be positive' } } }],
    ['a network failure', { message: 'Network Error' }],
  ])('shows %s as the translated sentence in the footer, never under the name', async (_label, refusal) => {
    api.post.mockRejectedValue(refusal);
    const dialog = open();
    const name = within(dialog).getByRole('textbox', { name: 'settings.fields.name' });
    fireEvent.change(name, { target: { value: 'Impact' } });
    enter(name);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('settings.messages.saveFailed');
    expect(within(dialog).queryByText('Weight must be positive')).toBeNull();
    expect(name).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('cancels on Escape', () => {
    const onClose = vi.fn();
    const dialog = open(onClose);
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'settings.fields.name' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('skill dialog', () => {
  const open = (onClose = vi.fn()) => {
    renderDialog(<SkillEditDialog open skill={null} existingCategories={['Data', 'Web']} onClose={onClose} onSave={vi.fn()} />);
    return screen.getByRole('dialog', { name: 'settings.skills.dialog.createTitle' });
  };

  it('draws its labels above the fields', () => {
    const dialog = open();
    expectLabelAbove(dialog, 'settings.skills.dialog.category');
    expectLabelAbove(dialog, 'settings.skills.dialog.name');
  });

  it('picks the category option on Enter without saving, and saves on Enter from the name', async () => {
    const dialog = open();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'settings.skills.dialog.name' }), { target: { value: 'SQL' } });
    const category = within(dialog).getByRole('combobox', { name: 'settings.skills.dialog.category' });
    fireEvent.change(category, { target: { value: 'Da' } });
    fireEvent.keyDown(category, { key: 'ArrowDown' });
    enter(category);
    expect(category).toHaveValue('Data');
    expect(api.post).not.toHaveBeenCalled();

    enter(within(dialog).getByRole('textbox', { name: 'settings.skills.dialog.name' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/skills', { category: 'Data', name: 'SQL' }));
  });

  it('says a taken name under the name field', async () => {
    api.post.mockRejectedValue(duplicate);
    const dialog = open();
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'settings.skills.dialog.category' }), { target: { value: 'Data' } });
    const name = within(dialog).getByRole('textbox', { name: 'settings.skills.dialog.name' });
    fireEvent.change(name, { target: { value: 'SQL' } });
    enter(name);
    expect(await within(dialog).findByText('settings.skills.messages.duplicateName')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
  });

  it('cancels on Escape', () => {
    const onClose = vi.fn();
    const dialog = open(onClose);
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'settings.skills.dialog.name' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

const plainRefusal = { response: { status: 400, data: { statusCode: 400, error: 'Bad Request', message: 'name cannot be empty' } } };

describe('refusals that are not a taken name', () => {
  it('shows the skill dialog its translated sentence in the footer', async () => {
    api.post.mockRejectedValue(plainRefusal);
    renderDialog(<SkillEditDialog open skill={null} existingCategories={[]} onClose={vi.fn()} onSave={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'settings.skills.dialog.createTitle' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'settings.skills.dialog.category' }), { target: { value: 'Data' } });
    const name = within(dialog).getByRole('textbox', { name: 'settings.skills.dialog.name' });
    fireEvent.change(name, { target: { value: 'SQL' } });
    enter(name);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('settings.messages.saveFailed');
    expect(within(dialog).queryByText('name cannot be empty')).toBeNull();
  });

  it('shows the phase template dialog its translated sentence in the footer', async () => {
    api.post.mockRejectedValue(plainRefusal);
    renderDialog(<PhaseTemplateEditDialog open template={null} onClose={vi.fn()} onSave={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'settings.phaseTemplates.dialog.createTitle' });
    const name = within(dialog).getByRole('textbox', { name: 'settings.phaseTemplates.dialog.templateName' });
    fireEvent.change(name, { target: { value: 'Agile' } });
    enter(name);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('settings.messages.saveFailed');
    expect(within(dialog).queryByText('name cannot be empty')).toBeNull();
  });
});

describe('phase template dialog', () => {
  const open = (onClose = vi.fn()) => {
    renderDialog(<PhaseTemplateEditDialog open template={null} onClose={onClose} onSave={vi.fn()} />);
    return screen.getByRole('dialog', { name: 'settings.phaseTemplates.dialog.createTitle' });
  };

  it('draws its labels above the fields', () => {
    const dialog = open();
    expectLabelAbove(dialog, 'settings.phaseTemplates.dialog.templateName');
    expectLabelAbove(dialog, 'settings.phaseTemplates.dialog.phases');
  });

  it('saves on Enter from the name, never from a phase or a milestone', async () => {
    const dialog = open();
    const name = within(dialog).getByRole('textbox', { name: 'settings.phaseTemplates.dialog.templateName' });
    fireEvent.change(name, { target: { value: 'Agile' } });
    enter(within(dialog).getByRole('textbox', { name: 'settings.phaseTemplates.dialog.phaseNamePlaceholder 1' }));
    enter(within(dialog).getByRole('textbox', { name: 'settings.phaseTemplates.dialog.milestoneNamePlaceholder 1' }));
    expect(api.post).not.toHaveBeenCalled();
    enter(name);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/phase-templates', expect.objectContaining({ name: 'Agile' })));
  });

  it('says a taken name under the name field', async () => {
    api.post.mockRejectedValue(duplicate);
    const dialog = open();
    const name = within(dialog).getByRole('textbox', { name: 'settings.phaseTemplates.dialog.templateName' });
    fireEvent.change(name, { target: { value: 'Agile' } });
    enter(name);
    expect(await within(dialog).findByText('settings.phaseTemplates.messages.duplicateName')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
  });

  it('cancels on Escape', () => {
    const onClose = vi.fn();
    const dialog = open(onClose);
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'settings.phaseTemplates.dialog.templateName' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('phase templates tab', () => {
  it('shows a shipped template as any other, without a mark', async () => {
    api.get.mockResolvedValue({ data: [{ id: 't-1', name: 'Standard', is_system: true, sequence: 0, items: [] }] });
    renderDialog(<PhaseTemplatesTab canEdit />);
    expect(await screen.findByText('Standard')).toBeInTheDocument();
    expect(screen.queryByText('settings.labels.system')).toBeNull();
  });

  it('separates its phases and names its icon buttons', async () => {
    const items = ['Build', 'Handover'].map((name, index) => ({ id: `i-${index}`, name, has_milestone: false, milestone_name: null }));
    api.get.mockResolvedValue({ data: [{ id: 't-1', name: 'Standard', is_system: false, sequence: 0, items }] });
    renderDialog(<PhaseTemplatesTab canEdit />);
    const card = (await screen.findByText('Standard')).closest('.MuiCard-root') as HTMLElement;
    expect(card.textContent).toContain('Build·Handover');
    expect(within(card).getByRole('button', { name: 'common:buttons.edit Standard' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'common:buttons.delete Standard' })).toBeInTheDocument();
  });
});

describe('criteria tab', () => {
  const stored = {
    id: 'c-1', name: 'Impact', enabled: true, inverted: false, weight: '1.00', display_order: 0,
    values: [
      { id: 'v-1', label: 'Low', position: 0, triggers_mandatory_bypass: false },
      { id: 'v-2', label: 'High', position: 1, triggers_mandatory_bypass: false },
    ],
  };
  const open = async (canEdit: boolean) => {
    api.get.mockImplementation(async (url: string) => (
      url === '/portfolio/settings' ? { data: { mandatory_bypass_enabled: false } } : { data: [stored] }
    ));
    renderDialog(<ScoringTab canEdit={canEdit} />);
    return (await screen.findByText('Impact')).closest('.MuiCard-root') as HTMLElement;
  };

  it('shows the grip and the named icon buttons to whoever can edit', async () => {
    const card = await open(true);
    expect(within(card).getByLabelText('settings.scoring.dragToReorder')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'common:buttons.edit Impact' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'common:buttons.delete Impact' })).toBeInTheDocument();
    expect(card.textContent).toContain('Low·High');
    expect(screen.getByLabelText('settings.scoring.reorderHint')).toBeInTheDocument();
  });

  it('shows a reader neither the grip nor the icon buttons', async () => {
    const card = await open(false);
    expect(within(card).queryByLabelText('settings.scoring.dragToReorder')).toBeNull();
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByLabelText('settings.scoring.reorderHint')).toBeNull();
    expect(screen.getByLabelText('settings.scoring.orderHint')).toBeInTheDocument();
  });
});

describe('skills tab', () => {
  it('names the icon buttons of each skill', async () => {
    const skill = { id: 's-1', category: 'Data', name: 'SQL', enabled: true, display_order: 0 };
    api.get.mockResolvedValue({ data: { items: [skill], grouped: { Data: [skill] } } });
    renderDialog(<SkillsTab canEdit />);
    expect(await screen.findByRole('button', { name: 'common:buttons.edit SQL' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common:buttons.delete SQL' })).toBeInTheDocument();
  });
});
