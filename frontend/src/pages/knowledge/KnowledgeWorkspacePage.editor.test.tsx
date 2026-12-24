import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isRangeSelection, UNDO_COMMAND, type LexicalEditor } from 'lexical';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const editor = () => (content() as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;

/** Adds a paragraph to the text, as a person typing it does. */
async function add(words: string) {
  await waitFor(() => expect(content()).toHaveAttribute('contenteditable', 'true'));
  const lexical = editor();
  await act(async () => { content()!.focus(); fireEvent.keyDown(content()!, { key: words[0] }); });
  await act(async () => {
    lexical.update(() => { $getRoot().append($createParagraphNode().append($createTextNode(words))); });
  });
}

/** The menu of the application: a way out the page does not hold. */
function Leave() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/knowledge')}>menu</button>;
}

async function openDocument() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotifyProvider>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={[DOC_URL]}>
              <Leave />
              <Routes>
                <Route path="/knowledge" element={<div data-testid="document-list" />} />
                <Route path="/knowledge/:id" element={<KnowledgeWorkspacePage />} />
                <Route path="/knowledge/:id/:tab" element={<KnowledgeWorkspacePage />} />
              </Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </NotifyProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(content()).toHaveTextContent('Body'), { timeout: 8000 });
}

// The page saves and gives its lock back as it goes: not in the next test.
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 20));
});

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
    await openDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.editTitle' }));
    const title = screen.getByRole('textbox', { name: TITLE_FIELD });
    fireEvent.change(title, { target: { value: 'Caramel' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    await add('Heat');
    mocked.patch.mockRejectedValue(REFUSED);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByText('workspace.messages.changedWhileWriting')).toBeInTheDocument();
    await waitFor(() => expect(content()).toHaveAttribute('contenteditable', 'true'));
    expect(content()!.textContent).toBe('BodyHeat');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Caramel');
  }, 20000);

  it('keeps on screen, then saves, what is typed while a save is on its way', async () => {
    await openDocument();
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
    await openDocument();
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
    await openDocument();
    await add('Heat');
    replace();
    await waitFor(() => expect(content()!.textContent).toBe(text));
    expect(mocked.patch).toHaveBeenCalledTimes(1);
    await add('Pour');
    await waitFor(() => expect(mocked.patch).toHaveBeenCalledTimes(2), { timeout: 4000 });
    expect(mocked.patch.mock.calls[1][1]).toMatchObject({ content_markdown: expect.stringMatching(new RegExp(`^${text}\\s+Pour$`)) });
  }, 20000);

  // What the editor writes its own way: a fence on its own line, a table realigned, another bullet, an escape.
  const REWRITTEN = 'Body ```\ncode\n```\n\n|a|b|\n|-|:-:|\n|1|2|\n\n* one\n* two\n\n__bold__ and 1 * 2_x\n\n***\n\nhttps://acme.test/a\n\n![x](/x.png)';

  it('writes nothing when a text the editor rewrites is only opened, clicked and selected', async () => {
    stored = { ...detail, content_markdown: REWRITTEN };
    await openDocument();
    await act(async () => { fireEvent.click(content()!); content()!.focus(); });
    // A rewrite of its own, as a click beside a table or a rule makes one.
    await act(async () => { editor().update(() => { $getRoot().append($createParagraphNode()); }); });
    await act(async () => { editor().update(() => { $getRoot().selectStart(); }); });
    await act(async () => { editor().update(() => { $getRoot().select(0, 2); }); });
    await act(async () => { content()!.blur(); });
    await pause(2200);
    expect(mocked.post).not.toHaveBeenCalled();
    expect(mocked.patch).not.toHaveBeenCalled();
    expect(document.querySelector('[data-save-status]')!.firstChild!.textContent).toBe('');
  }, 20000);

  it('writes nothing once the change is undone, though the editor writes the text its own way', async () => {
    stored = { ...detail, content_markdown: REWRITTEN };
    await openDocument();
    await add('Heat');
    await act(async () => { editor().dispatchCommand(UNDO_COMMAND, undefined); });
    expect(content()!.textContent).not.toContain('Heat');
    await pause(2200);
    expect(mocked.patch).not.toHaveBeenCalled();
  }, 20000);

  /** Where the cursor is: its text and its offset. */
  const cursor = () => editor().getEditorState().read(() => {
    const selection = $getSelection();
    return $isRangeSelection(selection) ? [selection.anchor.getNode().getTextContent(), selection.anchor.offset] : null;
  });

  it('is the same editor, its cursor in place, through the lock, a save, a publication, a rest and the other tabs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stored = { ...detail, status: 'draft' };
      await openDocument();
      const opened = content();
      // The server trims what it stores: its answer is not another text.
      mocked.patch.mockImplementation(async (_url: string, body: any) => {
        stored = { ...stored, ...body, content_markdown: `${body.content_markdown.trim()}\n`, revision: Number(stored.revision) + 1 };
        return { data: stored } as never;
      });
      await add('Heat');
      await act(async () => { editor().update(() => { $getRoot().getLastChild()!.selectStart(); }); });
      const place = cursor();
      expect(place).toEqual(['Heat', 0]);
      const same = () => {
        expect(content()).toBe(opened);
        expect(content()!.textContent).toBe('BodyHeat');
        expect(cursor()).toEqual(place);
      };
      await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/locks`));
      await pause(20);
      same();
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(mocked.patch).toHaveBeenCalledTimes(1);
      same();
      fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.publish' }));
      await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/publish`, expect.anything()));
      await pause(20);
      same();
      fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.comments' }));
      await pause(20);
      fireEvent.click(screen.getByRole('tab', { name: 'shared.document' }));
      await pause(20);
      same();
      await act(async () => { await vi.advanceTimersByTimeAsync(121_000); });
      expect(mocked.delete).toHaveBeenCalledWith(`${DOC_URL}/locks`, expect.anything());
      same();
      // Taken again for the next change, which is still undone step by step.
      await add('Stir');
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(mocked.patch).toHaveBeenCalledTimes(2);
      expect(content()).toBe(opened);
      await act(async () => { editor().dispatchCommand(UNDO_COMMAND, undefined); });
      expect(content()!.textContent).toBe('BodyHeat');
    } finally {
      vi.useRealTimers();
    }
  }, 20000);

  it.each([
    ['another person writes', () => {
      const lock = { holder_user_id: 'user-2', holder_name: 'Paul', expires_at: '2099-01-01T00:00:00Z' };
      mocked.post.mockRejectedValue({ response: { status: 423, data: { lock } } });
    }, 'Body', 'false', 'workspace.messages.lockedByUser'],
    ['the document changed since', () => {
      stored = { ...stored, content_markdown: 'Written by Paul', revision: 15 };
    }, 'Written by Paul', 'true', 'workspace.messages.textReplaced'],
  ])('takes back the first word typed when %s', async (_name, meanwhile, text, editable, message) => {
    await openDocument();
    // The cursor in the text reads the document again: the change comes after.
    await act(async () => { content()!.focus(); });
    await pause(50);
    meanwhile();
    await add('Heat');
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(content()!.textContent).toBe(text));
    expect(content()).toHaveAttribute('contenteditable', editable);
    await pause(2000);
    expect(mocked.patch).not.toHaveBeenCalled();
  }, 20000);

  it('saves the word typed just before the menu of the application is used, then gives the lock back', async () => {
    await openDocument();
    await add('Heat');
    fireEvent.click(screen.getByRole('button', { name: 'menu' }));
    expect(await screen.findByTestId('document-list')).toBeInTheDocument();
    await waitFor(() => expect(mocked.delete).toHaveBeenCalledWith(`${DOC_URL}/locks`, { headers: { 'X-Lock-Token': 'tok-1' } }));
    expect(mocked.patch).toHaveBeenCalledTimes(1);
    expect(mocked.patch.mock.calls[0][1]).toMatchObject({ content_markdown: expect.stringMatching(/^Body\s+Heat$/) });
  }, 20000);

  it('gives the keyboard to the first action of the page on Escape in the text, and leaves the page on a second one', async () => {
    await openDocument();
    fireEvent.pointerDown(content()!);
    await act(async () => { content()!.focus(); });
    await act(async () => { editor().update(() => { $getRoot().selectEnd(); }); });
    fireEvent.keyDown(content()!, { key: 'Escape' });
    const action = document.querySelector('header button')!;
    await waitFor(() => expect(document.activeElement === action).toBe(true));
    expect(screen.queryByTestId('document-list')).toBeNull();
    fireEvent.keyDown(action, { key: 'Escape' });
    expect(await screen.findByTestId('document-list')).toBeInTheDocument();
    expect(mocked.post).not.toHaveBeenCalled();
  }, 20000);

  it('opens another tab at its top, and brings the text back where it was read', async () => {
    await openDocument();
    const column = document.querySelector<HTMLElement>('[data-primary-scroll]')!;
    column.scrollTop = 700;
    fireEvent.click(screen.getByRole('tab', { name: 'sidebar.tabs.comments' }));
    await waitFor(() => expect(column.scrollTop).toBe(0));
    fireEvent.click(screen.getByRole('tab', { name: 'shared.document' }));
    await waitFor(() => expect(column.scrollTop).toBe(700));
  }, 20000);
});
