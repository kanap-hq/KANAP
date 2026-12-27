import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { $getRoot, $getSelection, $isElementNode, $isRangeSelection, $isTextNode, SKIP_SCROLL_INTO_VIEW_TAG, type LexicalEditor, type LexicalNode } from 'lexical';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { NotifyProvider } from '../../components/notify/NotifyProvider';
import { createAppTheme } from '../../config/ThemeContext';
import { confirmLeave, isLeaveGuarded } from '../../hooks/leaveGuard';
import { stateOf } from './documentTestSupport';
import KnowledgeWorkspacePage from './KnowledgeWorkspacePage';

// Writing in the real editor of the page: in a cell, a note or a code block, and while the document
// changes elsewhere.

const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
vi.mock('react-i18next', () => ({ useTranslation: () => translation, initReactI18next: { type: '3rdParty', init: () => undefined } }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' } }) }));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({ useRecentlyViewed: () => ({ addToRecent: () => undefined }) }));

if (!('getBoundingClientRect' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 0, 0) });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
}
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const mocked = vi.mocked(api);
const DOC_URL = '/knowledge/DOC-9';
const CONFLICT = { response: { status: 409, data: { code: 'document_revision_conflict' } } };
const TEXT = 'Avant\n\n| a |\n| - |\n| cellule |\n\n:::note\nencadre\n:::\n\n```bash\nls\n```\n\nFin';
let stored: Record<string, unknown>;

const content = () => document.querySelector<HTMLElement>('.kanap-mdx-content')!;
const lexicalOf = (element: Element) => (element as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
const pause = (ms = 60) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const saves = () => mocked.patch.mock.calls.map(([, body]) => body as Record<string, unknown>);
const locks = () => mocked.post.mock.calls.filter(([url]) => String(url).endsWith('/locks'));

/** The caret at the end of `word`, in the innermost editor that shows it. */
async function clickOn(word: string) {
  const editable = [content(), ...Array.from(content().querySelectorAll<HTMLElement>('[contenteditable="true"]'))]
    .filter((element) => lexicalOf(element) && element.textContent?.includes(word)).pop()!;
  const find = (node: LexicalNode): LexicalNode | undefined => {
    if ($isTextNode(node)) return node.getTextContent().includes(word) ? node : undefined;
    return $isElementNode(node) ? node.getChildren().map(find).find(Boolean) : undefined;
  };
  // The page may put another editor in its place as soon as the text has the focus.
  const lexical = lexicalOf(editable);
  await act(async () => { fireEvent.pointerDown(editable); editable.focus(); fireEvent.click(editable); });
  await act(async () => {
    lexical.update(() => {
      const text = find($getRoot());
      if ($isTextNode(text)) text.selectEnd();
    }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
  });
  await pause();
  return editable;
}

/** Types letter by letter; as in a browser, a letter the page holds does not reach the text. */
async function type(editable: HTMLElement, characters: string) {
  for (const character of characters) {
    const target = editable.isConnected ? editable : document.activeElement as HTMLElement;
    await act(async () => { fireEvent.keyDown(target, { key: character }); });
    if (!fireEvent(target, new InputEvent('beforeinput', { data: character, inputType: 'insertText', bubbles: true, cancelable: true }))) continue;
    await act(async () => {
      lexicalOf(target).update(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) selection.insertText(character);
      }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
    });
  }
}

async function openDocument(text = TEXT, overrides: Record<string, unknown> = {}) {
  stored = { ...stored, content_markdown: text, ...overrides };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotifyProvider>
          <KanapDialogProvider>
            <MemoryRouter initialEntries={[DOC_URL]}>
              <Routes>
                <Route path="/knowledge/:id" element={<KnowledgeWorkspacePage />} />
                <Route path="/knowledge/:id/:tab" element={<KnowledgeWorkspacePage />} />
              </Routes>
            </MemoryRouter>
          </KanapDialogProvider>
        </NotifyProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(content()).toHaveTextContent('Fin'), { timeout: 8000 });
  await pause();
}

/** Written by Kad or another window of the same person, which takes the lock over. */
function changeElsewhere(text: string) {
  stored = { ...stored, content_markdown: text, revision: Number(stored.revision) + 5 };
}

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 20));
});

beforeEach(() => {
  vi.clearAllMocks();
  stored = {
    id: 'doc-9', item_number: 9, item_ref: 'DOC-9', title: 'Runbook', summary: 'Short', content_markdown: '', revision: 14, status: 'draft',
    can_write: true, edit_lock: null, relations: {}, classifications: [], contributors: [], workflow: null,
  };
  mocked.get.mockImplementation(async (url: string) => ({ data: url === DOC_URL ? stored : url === `${DOC_URL}/state` ? stateOf(stored) : [] }) as never);
  mocked.post.mockImplementation(async (url: string) => (
    { data: url.endsWith('/locks') ? { lock_token: 'tok-1', expires_at: '2099-01-01T00:00:00Z' } : stored }
  ) as never);
  mocked.patch.mockImplementation((async (_url: string, body: any) => {
    if (body.revision !== stored.revision) throw CONFLICT;
    stored = { ...stored, ...body, revision: Number(stored.revision) + 1 };
    return { data: stored };
  }) as never);
  mocked.delete.mockResolvedValue({ data: undefined } as never);
});

describe('Document page: typing in a cell or in a note', () => {
  it.each(['cellule', 'encadre'])('takes the lock and says so at the first letter, and saves without leaving "%s"', async (word) => {
    await openDocument();
    const editable = await clickOn(word);
    expect(mocked.post).not.toHaveBeenCalled();
    await type(editable, 'XY');
    await waitFor(() => expect(locks()).toHaveLength(1));
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 4000 });
    expect(saves()[0].content_markdown).toContain(`${word}XY`);
    await pause();
    expect(document.activeElement).toBe(editable);
    await type(editable, 'Z');
    fireEvent.keyDown(editable, { key: 's', ctrlKey: true });
    await waitFor(() => expect(saves()).toHaveLength(2), { timeout: 1000 });
    expect(saves()[1].content_markdown).toContain(`${word}XYZ`);
  }, 20000);

  it('publishes what was just typed there', async () => {
    await openDocument();
    await type(await clickOn('cellule'), 'X');
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.publish' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith(`${DOC_URL}/publish`, { revision: 15, draft_revision: null }));
    expect(saves()[0].content_markdown).toContain('celluleX');
  }, 20000);

  it('saves on Ctrl+S in a code block', async () => {
    await openDocument();
    await type(await clickOn('Fin'), 'X');
    await waitFor(() => expect(content().querySelector('.cm-content')).not.toBeNull());
    fireEvent.keyDown(content().querySelector('.cm-content')!, { key: 's', ctrlKey: true });
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 1000 });
  }, 20000);
});

describe('Document page: a document that changes elsewhere', () => {
  /** Types and saves: the page holds the lock, and nothing is pending. */
  async function writeThenWait() {
    await openDocument('Avant\n\nFin');
    const editable = await clickOn('Fin');
    await type(editable, '!');
    fireEvent.keyDown(editable, { key: 's', ctrlKey: true });
    await waitFor(() => expect(saves()).toHaveLength(1));
    await pause();
  }
  const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')); });

  it('is read again as the person comes back, though the page holds the lock, and says so', async () => {
    await writeThenWait();
    changeElsewhere('Avant\n\nFin!\n\nSection de Kad');
    await comeBack();
    await waitFor(() => expect(content()).toHaveTextContent('Section de Kad'));
    expect(screen.getByText('workspace.messages.textRefreshed')).toBeInTheDocument();
    await type(await clickOn('Section'), ' suite');
    await waitFor(() => expect(saves()).toHaveLength(2), { timeout: 4000 });
    expect(stored.content_markdown).toBe('Avant\n\nFin!\n\nSection de Kad suite');
  }, 20000);

  it('is read again on a click in the text, the cursor already in it', async () => {
    await writeThenWait();
    changeElsewhere('Avant\n\nFin!\n\nSection de Kad');
    await clickOn('Avant');
    await waitFor(() => expect(content()).toHaveTextContent('Section de Kad'));
  }, 20000);

  it('is read again once the heartbeat finds the lock lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await writeThenWait();
      const post = mocked.post.getMockImplementation()!;
      mocked.post.mockImplementation((async (url: string) => {
        if (url.endsWith('/heartbeat')) throw { response: { status: 410, data: {} } };
        return post(url);
      }) as never);
      changeElsewhere('Avant\n\nFin!\n\nSection de Kad');
      await act(async () => { await vi.advanceTimersByTimeAsync(46_000); });
      await waitFor(() => expect(content()).toHaveTextContent('Section de Kad'));
    } finally {
      vi.useRealTimers();
    }
  }, 20000);

  it('keeps what was being typed, says what to do, and writes over nothing', async () => {
    await writeThenWait();
    changeElsewhere('Avant\n\nFin!\n\nSection de Kad');
    mocked.patch.mockRejectedValueOnce({ response: { status: 410, data: {} } });
    await type(content(), '?');
    await comeBack();
    expect(await screen.findByText('workspace.messages.changedWhileWriting', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(content().textContent).toBe('AvantFin!?');
    expect(stored.content_markdown).toBe('Avant\n\nFin!\n\nSection de Kad');
  }, 20000);

  it('keeps the caret at the same place of the text that takes its place', async () => {
    await openDocument('Avant\n\nmilieu\n\nFin');
    const former = await clickOn('milieu');
    changeElsewhere('Un\n\nAvant\n\nmilieu\n\nFin');
    await comeBack();
    await waitFor(() => expect(content()).toHaveTextContent('Un'));
    await pause(300);
    expect(content()).not.toBe(former);
    expect(document.activeElement).toBe(content());
    const { focusNode, focusOffset } = document.getSelection()!;
    expect([focusNode?.textContent, focusOffset]).toEqual(['milieu', 6]);
  }, 20000);

  it('goes to the end of its block when its words changed', async () => {
    await openDocument('Avant\n\nmilieu\n\nFin');
    await clickOn('milieu');
    changeElsewhere('Avant\n\nautre\n\nFin');
    await comeBack();
    await waitFor(() => expect(content()).toHaveTextContent('autre'));
    await pause(300);
    const { focusNode, focusOffset } = document.getSelection()!;
    expect([focusNode?.textContent, focusOffset]).toEqual(['autre', 5]);
  }, 20000);

  it('gives no letter to the shortcuts of the page once another person holds the text', async () => {
    await openDocument('Avant\n\nFin');
    await clickOn('Fin');
    stored = { ...stored, edit_lock: { holder_user_id: 'user-2', holder_name: 'Paul', expires_at: '2099-01-01T00:00:00Z' } };
    await comeBack();
    await waitFor(() => expect(content()).toHaveAttribute('contenteditable', 'false'));
    const onKey = vi.fn();
    window.addEventListener('keydown', onKey);
    fireEvent.keyDown(document.activeElement!, { key: 'p' });
    window.removeEventListener('keydown', onKey);
    expect(onKey).not.toHaveBeenCalled();
    expect(screen.getByRole('complementary')).toBeInTheDocument();
  }, 20000);
});

describe('Document page: typing on a text that changed elsewhere', () => {
  /** The editor aligns the columns of a table. */
  const unaligned = (text: unknown) => String(text).replace(/ +\|/g, ' |').replace(/-+/g, '-');
  const notice = () => screen.queryByText('workspace.messages.textMerged');

  // In each block, the letters go after the same words, else at the end of the block, else at the end of the nearest one.
  it.each([
    ['a paragraph, another one changed', 'milieu', TEXT.replace('Avant', 'Avant\n\nmilieu'), (text: string) => `Ajout\n\n${text}`, 'milieuabcdef'],
    ['a paragraph that goes on otherwise', 'milieu', TEXT.replace('Avant', 'Avant\n\nmilieu'), (text: string) => text.replace('milieu', 'milieu du jour'), 'milieuabcdef du jour'],
    ['a paragraph written anew', 'milieu', TEXT.replace('Avant', 'Avant\n\nmilieu'), (text: string) => text.replace('milieu', 'autre chose'), 'autre choseabcdef'],
    ['a paragraph taken away', 'milieu', TEXT.replace('Avant', 'Avant\n\nmilieu'), (text: string) => text.replace('milieu\n\n', ''), 'Avantabcdef\n'],
    ['a cell, a row added above', 'cellule', TEXT, (text: string) => text.replace('| cellule', '| neuve |\n| cellule'), 'celluleabcdef |'],
    ['a cell that changed', 'cellule', TEXT, (text: string) => text.replace('cellule', 'case'), 'caseabcdef'],
    ['a note', 'encadre', TEXT, (text: string) => text.replace('Avant', 'Avant tout'), 'encadreabcdef'],
    ['a note that changed', 'encadre', TEXT, (text: string) => text.replace('encadre', 'autre note'), 'autre noteabcdef'],
  ])('keeps every letter, in order, in %s', async (_name, word, text, change, expected) => {
    await openDocument(text);
    const editable = await clickOn(word);
    const post = mocked.post.getMockImplementation()!;
    let answer: () => void = () => undefined;
    mocked.post.mockImplementationOnce((async (url: string) => {
      await new Promise<void>((resolve) => { answer = resolve; });
      return post(url);
    }) as never);
    changeElsewhere(change(text));
    // Before the lock answers, while the new text comes on screen, and after.
    await type(editable, 'ab');
    await act(async () => { answer(); });
    await waitFor(() => expect(editable.isConnected).toBe(false));
    await type(document.activeElement as HTMLElement, 'cd');
    await waitFor(() => expect(content().textContent).toContain('abcd'), { timeout: 4000 });
    await type(document.activeElement as HTMLElement, 'ef');
    expect(notice()).toBeInTheDocument();
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 4000 });
    expect(unaligned(stored.content_markdown)).toContain(expected);
    expect(unaligned(stored.content_markdown).replace('abcdef', '')).toBe(change(text));
    // Still said once it is saved.
    await pause();
    expect(notice()).toBeInTheDocument();
  }, 20000);

  it('keeps the letters typed as a text just read again comes on screen', async () => {
    await openDocument('Avant\n\nmilieu\n\nFin');
    const editable = await clickOn('milieu');
    changeElsewhere('Ajout\n\nAvant\n\nmilieu\n\nFin');
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(editable.isConnected).toBe(false));
    await type(document.activeElement as HTMLElement, 'abc');
    // The browser asks before it closes a page that holds letters.
    expect(content().textContent).not.toContain('abc');
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 4000 });
    expect(stored.content_markdown).toBe('Ajout\n\nAvant\n\nmilieuabc\n\nFin');
  }, 20000);

  it('saves what was typed there before the page is left', async () => {
    await openDocument('Avant\n\nFin');
    const editable = await clickOn('Fin');
    changeElsewhere('Ajout\n\nAvant\n\nFin');
    await type(editable, 'ab');
    await waitFor(() => expect(editable.isConnected).toBe(false));
    await act(async () => { await confirmLeave(); });
    expect(stored.content_markdown).toBe('Ajout\n\nAvant\n\nFinab');
    expect(mocked.delete).toHaveBeenCalledWith(`${DOC_URL}/locks`, expect.anything());
  }, 20000);

  it('publishes nothing the person has not read', async () => {
    await openDocument('Avant\n\nFin');
    const editable = await clickOn('Fin');
    changeElsewhere('Ajout\n\nAvant\n\nFin');
    await type(editable, 'ab');
    fireEvent.click(screen.getByRole('button', { name: 'workspace.actions.publish' }));
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 4000 });
    await pause();
    expect(stored.content_markdown).toBe('Ajout\n\nAvant\n\nFinab');
    expect(mocked.post).not.toHaveBeenCalledWith(`${DOC_URL}/publish`, expect.anything());
    expect(notice()).toBeInTheDocument();
  }, 20000);
});

describe('Document page: leaving the application, and the connection', () => {
  it('saves, then gives the lock back, before the session ends', async () => {
    await openDocument('Fin');
    expect(isLeaveGuarded()).toBe(false);
    await type(await clickOn('Fin'), 'X');
    expect(isLeaveGuarded()).toBe(true);
    let left: boolean | undefined;
    await act(async () => { left = await confirmLeave(); });
    expect(left).toBe(true);
    expect(saves()).toHaveLength(1);
    expect(mocked.delete).toHaveBeenCalledWith(`${DOC_URL}/locks`, { headers: { 'X-Lock-Token': 'tok-1' } });
    expect(isLeaveGuarded()).toBe(false);
  }, 20000);

  it('holds the end of the session when the save is refused, and says why', async () => {
    await openDocument('Fin');
    mocked.patch.mockRejectedValue(CONFLICT);
    await type(await clickOn('Fin'), 'X');
    let left: boolean | undefined;
    await act(async () => { left = await confirmLeave(); });
    expect(left).toBe(false);
    expect(screen.getByText('workspace.messages.changedWhileWriting')).toBeInTheDocument();
  }, 20000);

  it.each(['online', 'focus'])('saves by itself on "%s" what got no answer for long', async (event) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openDocument('Fin');
      const patch = mocked.patch.getMockImplementation()!;
      mocked.patch.mockRejectedValue({ isAxiosError: true });
      await type(await clickOn('Fin'), 'X');
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      const tried = saves().length;
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(saves()).toHaveLength(tried);
      mocked.patch.mockImplementation(patch);
      await act(async () => { window.dispatchEvent(new Event(event)); });
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(stored.content_markdown).toBe('FinX');
    } finally {
      vi.useRealTimers();
    }
  }, 20000);
});

describe('Document page: an archived or obsolete document', () => {
  it.each(['archived', 'obsolete'])('is only read, its status aside, until it leaves "%s"', async (closed) => {
    await openDocument('Fin', { status: closed });
    expect(content()).toHaveAttribute('contenteditable', 'false');
    expect(screen.queryByRole('button', { name: 'common:buttons.editTitle' })).toBeNull();
    expect(screen.queryByPlaceholderText('sidebar.fields.summary')).toBeNull();
    expect(screen.getByText('Short')).toBeInTheDocument();
    const row = screen.getByText('sidebar.fields.status').parentElement!;
    fireEvent.mouseDown(row.querySelector('[role="combobox"]')!);
    fireEvent.click(screen.getByRole('option', { name: /published/ }));
    await waitFor(() => expect(content()).toHaveAttribute('contenteditable', 'true'));
    expect(screen.getByRole('button', { name: 'common:buttons.editTitle' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('sidebar.fields.summary')).toBeInTheDocument();
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 4000 });
    expect(saves()[0]).toMatchObject({ status: 'published' });
    expect(saves()[0]).not.toHaveProperty('content_markdown');
  }, 20000);
});
