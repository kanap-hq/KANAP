import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

// The language of the person, English unless a test says otherwise.
const language = vi.hoisted(() => ({ current: 'en' }));

// Texts come from the real English and French strings so the messages can be read.
vi.mock('react-i18next', async () => {
  const i18next = (await import('i18next')).default;
  const en = {
    knowledge: (await import('../../../locales/en/knowledge.json')).default,
    common: (await import('../../../locales/en/common.json')).default,
    errors: (await import('../../../locales/en/errors.json')).default,
  };
  const fr = {
    knowledge: (await import('../../../locales/fr/knowledge.json')).default,
    common: (await import('../../../locales/fr/common.json')).default,
    errors: (await import('../../../locales/fr/errors.json')).default,
  };
  const real = i18next.createInstance();
  await real.init({
    lng: 'en',
    resources: { en, fr },
    ns: ['knowledge', 'common', 'errors'], defaultNS: 'knowledge',
    interpolation: { escapeValue: false },
  });
  // One stable translation per language and namespace: the shared dialogs read `common`.
  const translations = new Map<string, unknown>();
  const translationOf = (ns?: string | string[]) => {
    const first = (Array.isArray(ns) ? ns[0] : ns) ?? 'knowledge';
    const key = `${language.current}:${first}`;
    if (!translations.has(key)) {
      const fixed = real.getFixedT(language.current, first);
      translations.set(key, {
        t: (name: string, options?: unknown) => fixed(name, options as Record<string, unknown>),
        i18n: { language: language.current, resolvedLanguage: language.current, exists: real.exists.bind(real) },
      });
    }
    return translations.get(key);
  };
  return { useTranslation: translationOf, initReactI18next: { type: '3rdParty', init: () => undefined } };
});
vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

import api from '../../../api';
import { KanapDialogProvider } from '../../../components/design';
import KnowledgeTypesManager from './KnowledgeTypesManager';

const mocked = api as unknown as Record<'get' | 'post' | 'patch' | 'delete', ReturnType<typeof vi.fn>>;

type Row = { id: string; name: string; description: string | null; is_active: boolean; is_system: boolean; is_default: boolean; display_order: number; system_key: string | null };
const type = (id: string, name: string, extra: Partial<Row> = {}): Row => ({
  id, name, description: null, is_active: true, is_system: false, is_default: false, display_order: 0, system_key: null, ...extra,
});
let stored: Row[];

const echoPatch = async (url: string, body: Partial<Row>) => {
  const id = url.split('/').pop();
  stored = stored.map((row) => (row.id === id ? { ...row, ...body } : row));
  return { data: stored.find((row) => row.id === id) };
};

function renderManager(onClose = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter>
            <KnowledgeTypesManager open onClose={onClose} />
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return onClose;
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const refused = (message: string, status = 400, data: Record<string, unknown> = {}) =>
  Object.assign(new Error(message), { isAxiosError: true, response: { status, data: { message, ...data } } });

describe('KnowledgeTypesManager', () => {
  beforeEach(() => {
    stored = [
      type('doc', 'Document', { is_system: true, is_default: true }),
      type('policy', 'Policy', { description: 'Rules' }),
      type('runbook', 'Runbook', { display_order: 2 }),
    ];
    mocked.get.mockImplementation(async () => ({ data: stored }));
    mocked.patch.mockImplementation(echoPatch);
    mocked.post.mockImplementation(async (_url: string, body: Partial<Row>) => {
      const created = type('created', String(body.name));
      stored = [...stored, created];
      return { data: created };
    });
    mocked.delete.mockImplementation(async (url: string) => {
      stored = stored.filter((row) => !url.endsWith(row.id));
      return { data: { ok: true } };
    });
  });
  afterEach(() => {
    vi.clearAllMocks();
    language.current = 'en';
  });

  it('shows a built-in type as text, the default type marked, without delete or Stop offering', async () => {
    renderManager();
    const builtIn = (await screen.findByText('Document')).closest('tr') as HTMLElement;
    expect(within(builtIn).getByText('Built-in')).toBeTruthy();
    expect(within(builtIn).getByText('Default')).toBeTruthy();
    expect(within(builtIn).queryByRole('textbox', { name: /^Name of/ })).toBeNull();
    expect(within(builtIn).queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(within(builtIn).queryByLabelText('Stop offering Document')).toBeNull();
    // Its description stays editable.
    expect(within(builtIn).getByLabelText('Description of Document')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete Policy' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('adds a type at the bottom, the cursor in its name, created when the name is saved; empty, it is never sent', async () => {
    renderManager();
    await screen.findByText('Document');
    fireEvent.click(screen.getByRole('button', { name: 'Add a type' }));
    const name = field('Name of the new type');
    await waitFor(() => expect(document.activeElement).toBe(name));
    fireEvent.blur(name);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mocked.post).not.toHaveBeenCalled();

    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Checklist ' } });
    fireEvent.blur(name);
    await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
    expect(mocked.post).toHaveBeenCalledWith('/knowledge-types', { name: 'Checklist' });
    // The row stays at the bottom, now a stored type: its other fields open.
    await waitFor(() => expect(field('Description of Checklist').disabled).toBe(false));
    const rows = screen.getAllByRole('row');
    expect(within(rows[rows.length - 1]).getByDisplayValue('Checklist')).toBeTruthy();

    fireEvent.change(field('Name of Checklist'), { target: { value: 'Check list' } });
    fireEvent.blur(field('Name of Checklist'));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/created', { name: 'Check list' }));
    expect(mocked.post).toHaveBeenCalledTimes(1);
  });

  it('refuses a name another type has, whatever its case, without sending it', async () => {
    renderManager();
    const name = await screen.findByLabelText('Name of Policy');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'runbook' } });
    fireEvent.blur(name);
    expect(await screen.findByText('This name already exists')).toBeTruthy();
    expect(name.getAttribute('aria-invalid')).toBe('true');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 800)); });
    expect(mocked.patch).not.toHaveBeenCalled();
  });

  it('keeps what is typed in a row when the server answers for another one', async () => {
    let release: () => void = () => undefined;
    mocked.patch.mockImplementationOnce((url: string, body: Partial<Row>) => new Promise((resolve) => {
      release = () => { void echoPatch(url, body).then(resolve); };
    }));
    renderManager();
    const policy = await screen.findByLabelText('Description of Policy');
    fireEvent.focus(policy);
    fireEvent.change(policy, { target: { value: 'House rules' } });
    fireEvent.blur(policy);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));

    const runbook = field('Description of Runbook');
    fireEvent.focus(runbook);
    fireEvent.change(runbook, { target: { value: 'Night steps' } });
    await act(async () => { release(); });
    await waitFor(() => expect(field('Description of Policy').value).toBe('House rules'));
    expect(field('Description of Runbook').value).toBe('Night steps');
    fireEvent.blur(runbook);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2));
    expect(mocked.patch).toHaveBeenLastCalledWith('/knowledge-types/runbook', { description: 'Night steps' });
    expect(field('Description of Runbook').value).toBe('Night steps');
  });

  it('shows the stored value again when the server refuses a change, the refusal under the field', async () => {
    mocked.patch.mockRejectedValueOnce(refused('Order refused by the server.'));
    renderManager();
    const order = await screen.findByLabelText('Order of Runbook');
    fireEvent.focus(order);
    fireEvent.change(order, { target: { value: '5' } });
    fireEvent.blur(order);
    expect(await screen.findByText('Order refused by the server.')).toBeTruthy();
    expect(field('Order of Runbook').value).toBe('2');
    expect(screen.getByText('Not saved')).toBeTruthy();
  });

  it('still says Not saved after another type is saved, while the refusal stays under its field', async () => {
    mocked.patch.mockRejectedValueOnce(refused('Order refused by the server.'));
    renderManager();
    const order = await screen.findByLabelText('Order of Runbook');
    fireEvent.focus(order);
    fireEvent.change(order, { target: { value: '5' } });
    fireEvent.blur(order);
    expect(await screen.findByText('Order refused by the server.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Stop offering Policy'));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/policy', { is_active: false }));
    await waitFor(() => expect(screen.queryByText('Saving…')).toBeNull());
    expect(screen.getByText('Order refused by the server.')).toBeTruthy();
    expect(screen.getByText('Not saved')).toBeTruthy();
  });

  it('shows the stored name again when the server refuses a name sent after its pause, the field still focused', async () => {
    mocked.patch.mockRejectedValueOnce(refused('Name refused by the server.'));
    renderManager();
    const name = await screen.findByLabelText('Name of Policy');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Guide' } });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 800)); });
    expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/policy', { name: 'Guide' });
    expect(await screen.findByText('Name refused by the server.')).toBeTruthy();
    expect(field('Name of Policy').value).toBe('Policy');
  });

  it('shows on leaving the field the name as stored once a name typed with a trailing space is saved', async () => {
    renderManager();
    const name = await screen.findByLabelText('Name of Policy');
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Guide ' } });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 800)); });
    expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/policy', { name: 'Guide' });
    await waitFor(() => expect(screen.getByLabelText('Name of Guide')).toBeTruthy());
    fireEvent.blur(field('Name of Guide'));
    expect(field('Name of Guide').value).toBe('Guide');
    expect(mocked.patch).toHaveBeenCalledTimes(1);
  });

  it('sends the stored description again when it is typed back while the one before is on its way', async () => {
    let release: () => void = () => undefined;
    mocked.patch.mockImplementationOnce((url: string, body: Partial<Row>) => new Promise((resolve) => {
      release = () => { void echoPatch(url, body).then(resolve); };
    }));
    renderManager();
    const description = await screen.findByLabelText('Description of Policy');
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'House rules' } });
    fireEvent.blur(description);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1));
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'Rules' } });
    fireEvent.blur(description);
    await act(async () => { release(); });
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2));
    expect(mocked.patch).toHaveBeenLastCalledWith('/knowledge-types/policy', { description: 'Rules' });
    expect(field('Description of Policy').value).toBe('Rules');
  });

  it('shows the shipped description of a built-in type in the language of the person while it is untouched', async () => {
    language.current = 'fr';
    stored = [
      type('doc', 'Document', { is_system: true, is_default: true, description: 'Default fallback document type' }),
      type('overview', 'Application Overview', {
        is_system: true, system_key: 'application-overview', description: 'Managed document type for application overview descriptions',
      }),
      type('purpose', 'Project Purpose', { is_system: true, system_key: 'integrated_project_purpose', description: 'Our own words' }),
      type('policy', 'Policy', { description: 'Default fallback document type' }),
    ];
    renderManager();
    const overview = await screen.findByLabelText('Description de Application Overview') as HTMLInputElement;
    expect(field('Description de Document').value).toBe('Type de document utilisé par défaut');
    expect(overview.value).toBe('Type de document géré pour la présentation des applications');
    // Rewritten by the organisation, or a type of its own: its text as stored.
    expect(field('Description de Project Purpose').value).toBe('Our own words');
    expect(field('Description de Policy').value).toBe('Default fallback document type');

    // Left as it is, nothing is sent.
    fireEvent.focus(overview);
    fireEvent.blur(overview);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mocked.patch).not.toHaveBeenCalled();

    // Retyped, the text typed is stored; typing the shipped text back gives the type its shipped description.
    fireEvent.focus(overview);
    fireEvent.change(overview, { target: { value: 'Fiche de présentation' } });
    fireEvent.blur(overview);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/overview', { description: 'Fiche de présentation' }));
    const purpose = field('Description de Project Purpose');
    fireEvent.focus(purpose);
    fireEvent.change(purpose, { target: { value: "Type de document géré pour l'objectif des projets" } });
    fireEvent.blur(purpose);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/purpose', {
      description: 'Managed document type for project purpose integrated docs',
    }));
  });

  it('shows the shipped description of a built-in type in English as shipped', async () => {
    stored = [type('doc', 'Document', { is_system: true, is_default: true, description: 'Default fallback document type' })];
    renderManager();
    expect((await screen.findByLabelText('Description of Document') as HTMLInputElement).value).toBe('Default fallback document type');
  });

  it('offers no Stop offering on a built-in type; one already retired shows it ticked until offered again', async () => {
    stored = [
      type('doc', 'Document', { is_system: true, is_default: true }),
      type('overview', 'Application Overview', { is_system: true, system_key: 'application-overview' }),
      type('spec', 'Interface Specification', { is_system: true, system_key: 'integrated_interface_specification', is_active: false }),
      type('runbook', 'Runbook'),
    ];
    renderManager();
    await screen.findByText('Application Overview');
    expect(screen.queryByLabelText('Stop offering Application Overview')).toBeNull();
    // A type the organisation added keeps its box.
    expect((field('Stop offering Runbook') as HTMLInputElement).checked).toBe(false);

    const retired = field('Stop offering Interface Specification');
    expect(retired.checked).toBe(true);
    fireEvent.click(retired);
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/spec', { is_active: true }));
    await waitFor(() => expect(screen.queryByLabelText('Stop offering Interface Specification')).toBeNull());
  });

  it('saves Stop offering at once', async () => {
    renderManager();
    fireEvent.click(await screen.findByLabelText('Stop offering Runbook'));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/runbook', { is_active: false }));
    expect((field('Stop offering Runbook') as HTMLInputElement).checked).toBe(true);
  });

  it('no longer says Not saved once the type whose refusal showed is deleted', async () => {
    mocked.patch.mockRejectedValueOnce(refused('Order refused by the server.'));
    renderManager();
    const order = await screen.findByLabelText('Order of Runbook');
    fireEvent.focus(order);
    fireEvent.change(order, { target: { value: '5' } });
    fireEvent.blur(order);
    expect(await screen.findByText('Order refused by the server.')).toBeTruthy();
    expect(screen.getByText('Not saved')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Runbook' }));
    await waitFor(() => expect(screen.queryByLabelText('Name of Runbook')).toBeNull());
    expect(screen.queryByText('Order refused by the server.')).toBeNull();
    expect(screen.queryByText('Not saved')).toBeNull();
  });

  it('deletes a free type without a dialog, and offers Stop offering for a type documents use', async () => {
    mocked.delete.mockImplementation(async (url: string) => {
      if (url.endsWith('/policy')) throw refused('Cannot delete document type in use.', 409, { code: 'RECORD_USED_BY', usages: [{ type: 'documents', total: 3 }] });
      stored = stored.filter((row) => !url.endsWith(row.id));
      return { data: { ok: true } };
    });
    renderManager();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Runbook' }));
    await waitFor(() => expect(screen.queryByLabelText('Name of Runbook')).toBeNull());
    expect(mocked.delete).toHaveBeenCalledWith('/knowledge-types/runbook');
    expect(screen.queryByText('Value still in use')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Policy' }));
    expect(await screen.findByText('Value still in use')).toBeTruthy();
    expect(screen.getByText('3 documents')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop offering' }));
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/policy', { is_active: false }));
    expect(screen.getByLabelText('Name of Policy')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Value still in use')).toBeNull());
  });

  it('sends what waits on Close, then closes; a refusal keeps the dialog open', async () => {
    const onClose = renderManager();
    const description = await screen.findByLabelText('Description of Runbook');
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: 'Steps' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mocked.patch).toHaveBeenCalledWith('/knowledge-types/runbook', { description: 'Steps' });

    mocked.patch.mockRejectedValueOnce(refused('Description refused.'));
    fireEvent.change(field('Description of Policy'), { target: { value: 'Other' } });
    fireEvent.keyDown(field('Description of Policy'), { key: 'Escape' });
    expect(await screen.findByText('Description refused.')).toBeTruthy();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
