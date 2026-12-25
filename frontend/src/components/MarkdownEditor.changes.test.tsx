import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  SKIP_SCROLL_INTO_VIEW_TAG,
  UNDO_COMMAND,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import { mountEditor } from './markdownEditorTestSupport';
import { sameButOwnLinks } from './markdownEditorChanges';
import { giveNestedText } from './markdownEditorNestedText';
import { insertTypedText } from './markdownEditorTypedText';

// Which changes of the text are a person's, and when the text of a cell or of a note is given.

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }));

// jsdom measures no range and has no resize observer: the editor and its code blocks read them.
if (!('getBoundingClientRect' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 0, 0) });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
}
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

afterEach(cleanup);

const lexicalOf = (element: Element) => (element as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
const pause = (ms = 60) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const QUIET = { tag: SKIP_SCROLL_INTO_VIEW_TAG };

/** The innermost editor that shows `word`. */
const editableWith = (content: HTMLElement, word: string) => (
  [content, ...Array.from(content.querySelectorAll<HTMLElement>('[contenteditable="true"]'))]
    .filter((element) => lexicalOf(element) && element.textContent?.includes(word)).pop()!
);

/** A click at the end of `word`: no more than a caret there. */
async function clickOn(content: HTMLElement, word: string) {
  const editable = editableWith(content, word);
  const find = (node: LexicalNode): LexicalNode | undefined => {
    if ($isTextNode(node)) return node.getTextContent().includes(word) ? node : undefined;
    return $isElementNode(node) ? node.getChildren().map(find).find(Boolean) : undefined;
  };
  await act(async () => {
    fireEvent.pointerDown(editable);
    editable.focus();
    fireEvent.click(editable);
  });
  await act(async () => {
    lexicalOf(editable).update(() => {
      const text = find($getRoot());
      if ($isTextNode(text)) text.selectEnd();
    }, QUIET);
  });
  await pause();
  return editable;
}

async function type(editable: HTMLElement, characters: string) {
  for (const character of characters) {
    await act(async () => { fireEvent.keyDown(editable, { key: character }); });
    await act(async () => {
      lexicalOf(editable).update(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) selection.insertText(character);
      }, QUIET);
    });
  }
  await pause();
}

const give = () => act(async () => { giveNestedText(); });

const NOTE_WITH_CODE = 'Avant\n\n:::note\nVoir https://erp.exemple.test/accueil puis :\n\n```bash\nls\n```\n:::\n\nFin';
const TABLE = '| Outil | Adresse |\n| - | - |\n| ERP | https://erp.exemple.test/a?b=1&c=2 |\n| Mail | contact@exemple.test |';

describe('MarkdownEditor: an address the editor makes a link by itself', () => {
  it('is no change in a note that also holds code, however long the text stays open', async () => {
    const editor = await mountEditor(NOTE_WITH_CODE, { page: true });
    await waitFor(() => expect(editor.container.querySelector('.cm-content')).not.toBeNull());
    expect(editor.content().querySelector('a')).not.toBeNull();
    await pause(400);
    await clickOn(editor.content(), 'Voir');
    await clickOn(editor.content(), 'Avant');
    await pause(400);
    expect(editor.onChange).not.toHaveBeenCalled();
  });

  it.each(['erp.exemple', 'contact@'])('is no change once the cell of %s is clicked and left', async (address) => {
    const editor = await mountEditor(`${TABLE}\n\nFin`, { page: true });
    const cell = await clickOn(editor.content(), address);
    await act(async () => { cell.blur(); });
    await clickOn(editor.content(), 'Fin');
    expect(editor.onChange).not.toHaveBeenCalled();
  });

  it('is no change either after a word was typed elsewhere', async () => {
    const editor = await mountEditor(`${TABLE}\n\nFin`, { page: true });
    await type(await clickOn(editor.content(), 'Fin'), '!');
    expect(editor.lastChange()).toContain('Fin!');
    const reported = editor.onChange.mock.calls.length;
    const cell = await clickOn(editor.content(), 'erp.exemple');
    await act(async () => { cell.blur(); });
    await pause();
    expect(editor.onChange).toHaveBeenCalledTimes(reported);
  });
});

describe('sameButOwnLinks', () => {
  it.each<[string, string, string, boolean]>([
    ['an address', 'voir https://a.test/x?b\\=1', 'voir [https://a.test/x?b\\=1](https://a.test/x?b=1)', true],
    ['an e-mail address', 'a jean@a.test', 'a [jean@a.test](mailto\\:jean@a.test)', true],
    ['a www address', 'www.a.test', '[www.a.test](https://www.a.test)', true],
    ['a link to another address', 'www.a.test', '[www.a.test](http://www.a.test)', false],
    ['an address and a word', 'https://a.test', '[https://a.test](https://a.test) !', false],
    ['a space before a bar', '```\na | b\n```', '```\na  | b\n```', false],
    ['a link given to a word', 'mot', '[mot](https://a.test)', false],
  ])('%s', (_name, a, b, same) => {
    expect(sameButOwnLinks(a, b)).toBe(same);
    expect(sameButOwnLinks(b, a)).toBe(same);
  });
});

describe('MarkdownEditor: what a person does to the text', () => {
  /** A change no key of the text announces, as the one a tool of the editor makes. */
  const change = (content: HTMLElement) => act(async () => {
    lexicalOf(content).update(() => { $getRoot().getLastChild()!.remove(); }, QUIET);
  });

  it.each<[string, boolean, (content: HTMLElement) => void]>([
    ['a click in the text', false, (content) => { fireEvent.pointerDown(content); fireEvent.click(content); }],
    ['an arrow', false, (content) => fireEvent.keyDown(content, { key: 'ArrowDown' })],
    ['a copy', false, (content) => { fireEvent.keyDown(content, { key: 'Control', ctrlKey: true }); fireEvent.keyDown(content, { key: 'c', ctrlKey: true }); }],
    ['a letter', true, (content) => fireEvent.keyDown(content, { key: 'p' })],
    ['a word dictated', true, (content) => fireEvent(content, new Event('beforeinput', { bubbles: true }))],
    ['a cut', true, (content) => fireEvent.cut(content)],
    ['a click on a box', true, (content) => fireEvent.click(content.querySelector('[role="checkbox"]')!)],
    ['a tool of the bar', true, (content) => fireEvent.click(content.closest('.kanap-mdx-root')!.querySelector('.kanap-mdx-toolbar button')!)],
    ['a button of a dialog the editor opens in the page body', true, () => {
      const dialog = document.body.appendChild(document.createElement('div'));
      dialog.setAttribute('role', 'dialog');
      fireEvent.click(dialog.appendChild(document.createElement('button')));
      dialog.remove();
    }],
  ])('counts from %s: %s', async (_name, counts, gesture) => {
    const editor = await mountEditor('* [ ] un\n\nDeux', { page: true });
    await pause(100);
    await act(async () => { gesture(editor.content()); });
    editor.onChange.mockClear();
    await change(editor.content());
    expect(editor.onChange.mock.calls.length > 0).toBe(counts);
  });
});

describe('MarkdownEditor on a page: typing in a cell or in a note', () => {
  it.each([
    ['a cell', '| a |\n| - |\n| mot |', '| a    |\n| ---- |\n| mot! |'],
    ['a note', ':::note\nmot\n:::', ':::note\nmot!\n:::'],
    ['a cell of a note', ':::note\n| a |\n| - |\n| mot |\n:::', ':::note\n| a    |\n| ---- |\n| mot! |\n:::'],
  ])('is told at once in %s, its text given when it is asked for, and the caret stays', async (_name, text, written) => {
    const onTyping = vi.fn();
    const editor = await mountEditor(`Avant\n\n${text}\n\nFin`, { page: true, onTyping });
    // The text around had the caret: it would take it back.
    await clickOn(editor.content(), 'Avant');
    const editable = await clickOn(editor.content(), 'mot');
    expect(onTyping).not.toHaveBeenCalled();
    await type(editable, '!');
    expect(onTyping).toHaveBeenCalledTimes(1);
    expect(editor.onChange).not.toHaveBeenCalled();
    await give();
    const squeeze = (markdown?: string) => markdown?.replace(/ +/g, ' ').replace(/-+/g, '-');
    expect(squeeze(editor.lastChange())).toBe(squeeze(`Avant\n\n${written}\n\nFin`));
    expect(document.activeElement).toBe(editable);
    expect(lexicalOf(editor.content()).getEditorState().read($getSelection)).toBeNull();
  });

  it('is told of a text the page types in a cell before the editor knows that the caret is there', async () => {
    const onTyping = vi.fn();
    const editor = await mountEditor('Avant\n\n| a |\n| - |\n| mot |\n\nFin', { page: true, onTyping });
    const cell = Array.from(editor.container.querySelectorAll<HTMLElement>('td [contenteditable="true"]')).find((element) => element.textContent === 'mot')!;
    await act(async () => {
      cell.focus();
      insertTypedText(cell, 'X');
    });
    expect(onTyping).toHaveBeenCalled();
    await give();
    expect(editor.onChange).toHaveBeenCalledTimes(1);
    expect(editor.onChange.mock.lastCall![0]).toContain('Xmot');
  });

  it('gives the text on screen after an undo', async () => {
    const onTyping = vi.fn();
    const editor = await mountEditor('Avant\n\n| a |\n| - |\n| mot |\n\nFin', { page: true, onTyping });
    const cell = await clickOn(editor.content(), 'mot');
    await type(cell, '!');
    await give();
    expect(editor.lastChange()).toContain('mot!');
    onTyping.mockClear();
    await act(async () => { fireEvent.keyDown(cell, { key: 'z', ctrlKey: true }); lexicalOf(cell).dispatchCommand(UNDO_COMMAND, undefined); });
    await pause();
    expect(cell.textContent).toBe('mot');
    expect(onTyping).toHaveBeenCalled();
    await give();
    expect(editor.lastChange()).not.toContain('mot!');
  });

  it('saves on Ctrl+S in a code block, which keeps its keys from the page', async () => {
    const onModSave = vi.fn();
    const editor = await mountEditor('```bash\nls\n```', { page: true, onModSave });
    await waitFor(() => expect(editor.container.querySelector('.cm-content')).not.toBeNull());
    fireEvent.keyDown(editor.container.querySelector('.cm-content')!, { key: 's', ctrlKey: true });
    expect(onModSave).toHaveBeenCalledTimes(1);
  });
});
