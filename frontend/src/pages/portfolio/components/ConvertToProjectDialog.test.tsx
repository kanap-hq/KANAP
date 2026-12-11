import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import i18n from '../../../i18n';
import ConvertToProjectDialog from './ConvertToProjectDialog';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../../api', () => ({ default: api }));

function renderDialog(request: { target_delivery_date?: string | null } = {}) {
  const onSuccess = vi.fn();
  const onClose = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <ConvertToProjectDialog
        open
        onClose={onClose}
        onSuccess={onSuccess}
        request={{ id: 'req-1', name: 'Portail', ...request }}
      />
    </ThemeProvider>,
  );
  return { onSuccess, onClose };
}

describe('ConvertToProjectDialog effort', () => {
  beforeEach(async () => {
    api.get.mockReset();
    api.post.mockReset();
    api.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/estimated-effort')) return { data: { estimated_effort_it: null, estimated_effort_business: null } };
      return { data: { content_markdown: '' } };
    });
    api.post.mockResolvedValue({ data: { id: 'prj-1' } });
    await i18n.changeLanguage('fr');
  });

  it('sends 1.5 for each effort when French types 1,5', async () => {
    const { onSuccess } = renderDialog();
    const itEffort = await screen.findByRole('textbox', { name: 'Charge IT (JH)' });
    const businessEffort = screen.getByRole('textbox', { name: 'Charge métier (JH)' });

    fireEvent.change(itEffort, { target: { value: '1,5' } });
    fireEvent.change(businessEffort, { target: { value: '1,5' } });

    expect(itEffort).toHaveValue('1,5');
    expect(businessEffort).toHaveValue('1,5');
    fireEvent.click(screen.getByRole('button', { name: 'Créer le projet' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/requests/req-1/convert', {
      name: 'Portail',
      estimated_effort_it: 1.5,
      estimated_effort_business: 1.5,
    }));
    expect(onSuccess).toHaveBeenCalledWith('prj-1');
  });

  it('hands back the created project by its reference, so the page opens at PRJ-n', async () => {
    api.post.mockResolvedValue({ data: { id: 'prj-1', item_number: 12 } });
    const { onSuccess } = renderDialog();
    await screen.findByRole('textbox', { name: 'Charge IT (JH)' });
    fireEvent.click(screen.getByRole('button', { name: 'Créer le projet' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('PRJ-12'));
  });

  it('carries its title', async () => {
    renderDialog();
    expect(await screen.findByRole('dialog', { name: 'Convertir en projet' })).toBeTruthy();
  });

  it('closes on Escape without converting', async () => {
    const { onClose } = renderDialog();
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
  });
});

// The request's target delivery date is offered as the project's deadline, which may be changed or
// cleared; the server reads the dialog's value only.
describe('ConvertToProjectDialog deadline', () => {
  beforeEach(async () => {
    api.get.mockReset();
    api.post.mockReset();
    api.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/estimated-effort')) return { data: { estimated_effort_it: null, estimated_effort_business: null } };
      return { data: { content_markdown: '' } };
    });
    api.post.mockResolvedValue({ data: { id: 'prj-1' } });
    await i18n.changeLanguage('en');
  });

  /** The deadline's box: the field's visible label sits just before it. */
  const deadlineInput = async () => {
    const input = (await screen.findByText('Deadline')).parentElement?.querySelector('input');
    if (!input) throw new Error('missing deadline field');
    return input;
  };

  it('offers the target delivery date and sends it as the deadline', async () => {
    renderDialog({ target_delivery_date: '2026-09-30' });
    expect((await deadlineInput()).value).toMatch(/30.*2026/);
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/requests/req-1/convert', {
      name: 'Portail',
      deadline: '2026-09-30',
    }));
  });

  it('sends no deadline once it is cleared', async () => {
    renderDialog({ target_delivery_date: '2026-09-30' });
    const deadline = await deadlineInput();
    fireEvent.focus(deadline);
    fireEvent.change(deadline, { target: { value: '' } });
    fireEvent.blur(deadline);
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/requests/req-1/convert', { name: 'Portail' }));
  });

  it('leaves the deadline empty for a request without a target date', async () => {
    renderDialog();
    expect(await deadlineInput()).toHaveValue('');
  });
});
