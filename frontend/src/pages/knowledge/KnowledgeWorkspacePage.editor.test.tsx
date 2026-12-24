import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { $createParagraphNode, $createTextNode, $getRoot, type LexicalEditor } from 'lexical';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { NotifyProvider } from '../../components/notify/NotifyProvider';
import { createAppTheme } from '../../config/ThemeContext';
import { TITLE_FIELD } from '../../test/titleField';
import KnowledgeWorkspacePage from './KnowledgeWorkspacePage';

// The page with its real editor, which reads its text again each time it is mounted: what was
// written stays on screen whatever happens to its save.

const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' } }) }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));

// jsdom measures no range; the editor reads the place of its cursor.
if (!('getBoundingClientRect' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 0, 0) });
}

const mocked = vi.mocked(api);
const DOC_URL = '/knowledge/DOC-9';
const REFUSED = { response: { status: 409, data: { code: 'document_revision_conflict' } } };
const detail = {
  id: 'doc-9', item_number: 9, item_ref: 'DOC-9', title: 'Runbook', content_markdown: 'Body', revision: 14, status: 'published',
  can_write: true, edit_lock: null, relations: {}, classifications: [], contributors: [], workflow: null,
};
let stored: Record<string, unknown>;

const content = () => document.querySelector<HTMLElement>('.kanap-mdx-content');
const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** Adds a paragraph to the text, as a person typing it does. */
async function add(words: string) {
  await waitFor(() => expect(content()).toHaveAttribute('contenteditable', 'true'));
  const { __lexicalEditor: lexical } = content() as unknown as { __lexicalEditor: LexicalEditor };
  await act(async () => { content()!.focus(); });
  await act(async () => {
    lexical.update(() => { $getRoot().append($createParagraphNode().append($createTextNode(words))); });
  });
}

async function openDocument() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotifyProvider>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={[DOC_URL]}>
              <Routes><Route path="/knowledge/:id" element={<KnowledgeWorkspacePage />} /></Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </NotifyProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(content()).toHaveTextContent('Body'), { timeout: 8000 });
}
async function writeDocument() {
  await openDocument();
  fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.edit' }));
  await screen.findByRole('button', { name: 'workspace.actions.done' });
}
const done = () => fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.done' }));

beforeEach(() => {
  vi.clearAllMocks();
  stored = { ...detail };
  mocked.get.mockImplementation(async (url: string) => ({ data: url === DOC_URL ? stored : [] }) as never);
  mocked.post.mockImplementation(async (url: string) => {
    if (url.endsWith('/publish')) {
      stored = { ...stored, ...(stored.draft as object | null), draft: null, status: 'published', revision: Number(stored.revision) + 1 };
      return { data: stored } as never;
    }
    if (url.endsWith('/revert/2')) {
      stored = { ...stored, draft: { title: 'Runbook', summary: '', content_markdown: 'Restored', revision: 900 } };
      return { data: stored } as never;
    }
    return { data: { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } } as never;
  });
  mocked.patch.mockImplementation(async (_url: string, body: any) => {
    const draft = stored.draft as { revision: number } | null | undefined;
    stored = draft
      ? { ...stored, draft: { ...draft, content_markdown: body.content_markdown, revision: draft.revision + 1 } }
      : { ...stored, ...body, revision: Number(stored.revision) + 1 };
    return { data: stored } as never;
  });
  mocked.delete.mockImplementation(async (url: string) => {
    if (url.endsWith('/draft')) stored = { ...stored, draft: null };
    return { data: stored } as never;
  });
});

describe('Document page, with its editor', () => {
  it('keeps the title and the text on screen when their save is refused', async () => {
    await writeDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.editTitle' }));
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Caramel' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    await add('Heat');
    mocked.patch.mockRejectedValue(REFUSED);
    done();
    expect(await screen.findByText('errors:document_revision_conflict')).toBeInTheDocument();
    await waitFor(() => expect(content()).toHaveAttribute('contenteditable', 'true'));
    expect(content()!.textContent).toBe('BodyHeat');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Caramel');
  }, 20000);

  it('keeps on screen, then saves, what is typed while a save is on its way', async () => {
    await writeDocument();
    let answer: () => void = () => undefined;
    mocked.patch.mockImplementationOnce(((_url: string, body: any) => new Promise((resolve) => {
      answer = () => { stored = { ...stored, ...body, revision: 15 }; resolve({ data: stored }); };
    })) as never);
    await add('Heat');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(1), { timeout: 4000 });
    await add('Stir');
    await act(async () => { answer(); });
    await pause(50);
    expect(content()!.textContent).toBe('BodyHeatStir');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2), { timeout: 4000 });
    expect(mocked.patch.mock.calls[1][1]).toMatchObject({ revision: 15, content_markdown: expect.stringMatching(/^Body\s+Heat\s+Stir$/) });
  }, 20000);

  it('keeps on screen what is typed while it publishes, and saves it as the next draft', async () => {
    stored = { ...detail, status: 'draft' };
    await writeDocument();
    const post = mocked.post.getMockImplementation()!;
    let answer: () => void = () => undefined;
    mocked.post.mockImplementation((async (url: string) => {
      const result = await post(url);
      if (url.endsWith('/publish')) await new Promise<void>((resolve) => { answer = resolve; });
      return result;
    }) as never);
    await add('Heat');
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.publish' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/publish`, { revision: 15, draft_revision: null }));
    await add('Stir');
    await act(async () => { answer(); });
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2), { timeout: 4000 });
    expect(content()!.textContent).toBe('BodyHeatStir');
    const second = mocked.patch.mock.calls[1][1] as Record<string, unknown>;
    expect(second).toMatchObject({ revision: 16, content_markdown: expect.stringMatching(/^Body\s+Heat\s+Stir$/) });
    expect(second).not.toHaveProperty('status');
  }, 20000);

  it.each([
    ['the published text', () => {
      fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.backToPublished' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'workspace.actions.backToPublished' }));
    }, 'Body'],
    ['a version restored', () => {
      fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.history' }));
      fireEvent.click(screen.getByRole('button', { name: 'sidebar.versions.actions.revert' }));
      fireEvent.click(screen.getByRole('tab', { name: 'shared.document' }));
    }, 'Restored'],
  ])('shows %s in place of the draft, and goes on from it', async (_name, replace, text) => {
    const get = mocked.get.getMockImplementation()!;
    mocked.get.mockImplementation((async (url: string) => (url.endsWith('/versions') ? { data: [{ id: 'v-2', version_number: 2 }] } : get(url))) as never);
    stored = { ...detail, draft: { title: 'Runbook', summary: '', content_markdown: 'Body\n\nDraft', revision: 700 } };
    await writeDocument();
    await add('Heat');
    replace();
    await waitFor(() => expect(content()!.textContent).toBe(text));
    expect(mocked.patch).toHaveBeenCalledTimes(1);
    await add('Pour');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2), { timeout: 4000 });
    expect(mocked.patch.mock.calls[1][1]).toMatchObject({ content_markdown: expect.stringMatching(new RegExp(`^${text}\\s+Pour$`)) });
  }, 20000);

  it('opens no draft when a text the editor rewrites is only opened for writing', async () => {
    // The editor puts the fence on its own line.
    stored = { ...detail, content_markdown: 'Body ```\ncode\n```' };
    await writeDocument();
    await pause(2200);
    expect(mocked.patch).not.toHaveBeenCalled();
  }, 20000);
});
