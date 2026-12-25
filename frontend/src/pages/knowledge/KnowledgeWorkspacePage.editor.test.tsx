import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

async function writeDocument() {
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
  fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.edit' }));
  await screen.findByRole('button', { name: 'workspace.actions.done' });
}
const done = () => fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.done' }));

beforeEach(() => {
  vi.clearAllMocks();
  stored = { ...detail };
  mocked.get.mockImplementation(async (url: string) => ({ data: url === DOC_URL ? stored : [] }) as never);
  mocked.post.mockResolvedValue({ data: { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } } as never);
  mocked.patch.mockImplementation(async (_url: string, body: any) => {
    stored = { ...stored, ...body, revision: Number(stored.revision) + 1 };
    return { data: stored } as never;
  });
  mocked.delete.mockResolvedValue({ data: undefined } as never);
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
});
