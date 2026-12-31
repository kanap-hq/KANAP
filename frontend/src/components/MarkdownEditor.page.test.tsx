import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  SKIP_SCROLL_INTO_VIEW_TAG,
  UNDO_COMMAND,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import { $createHeadingNode } from '@lexical/rich-text';
import { giveNestedText } from './markdownEditorNestedText';
import { caretOf, mountEditor } from './markdownEditorTestSupport';

const { t } = vi.hoisted(() => ({
  t: (key: string, values?: { level?: number }) => {
    const name = key.replace('markdownEditor.mdx.toolbar.', '');
    const names: Record<string, string> = { 'blockTypes.heading': `Titre ${values?.level}`, bulletedList: 'Liste à puces', admonition: 'Insérer un encadré' };
    return names[name] ?? key;
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t }),
}));

// jsdom measures no range and has no resize observer: the editor, its code blocks and its menu read them.
if (!('getBoundingClientRect' in Range.prototype)) {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 0, 0) });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
}
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView ??= () => undefined;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lexicalOf = (element: Element) => (element as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
const pause = (ms = 60) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** The caret at the end of the text that holds `word`, in the editor of that text; at the end of the text without one. */
async function caretAfter(content: HTMLElement, word?: string) {
  const editable = word
    ? Array.from(content.querySelectorAll<HTMLElement>('[contenteditable="true"]')).concat(content)
      .find((element) => lexicalOf(element) && element.textContent?.includes(word))!
    : content;
  const find = (node: LexicalNode): LexicalNode | undefined => {
    if ($isTextNode(node)) return node.getTextContent().includes(word!) ? node : undefined;
    return $isElementNode(node) ? node.getChildren().map(find).find(Boolean) : undefined;
  };
  await act(async () => { editable.focus(); });
  await act(async () => {
    lexicalOf(editable).update(() => {
      const text = word ? find($getRoot()) : undefined;
      if ($isTextNode(text)) text.selectEnd();
      else $getRoot().selectEnd();
    }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
  });
  await pause();
  return editable;
}

/** Characters typed one after the other. */
async function type(editable: HTMLElement, characters: string) {
  for (const character of characters) {
    await act(async () => { fireEvent.keyDown(editable, { key: character }); });
    await act(async () => {
      lexicalOf(editable).update(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) selection.insertText(character);
      }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
    });
  }
  await pause();
}

/** A key pressed on `target`; true when the editor held it. */
async function press(target: Element, key: string) {
  const event = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true });
  await act(async () => { target.dispatchEvent(event); });
  await pause();
  return event.defaultPrevented;
}

const choices = () => screen.queryAllByRole('option').map((option) => option.textContent);
const outline = (container: HTMLElement) => (
  Array.from(container.querySelectorAll('nav[aria-labelledby="document-outline"] button')).map((title) => title.textContent)
);

const RICH = [
  '# Titre',
  'Du **gras**, de l\'*italique*, du ~~barré~~, du ==surligné==, du `code` et un [lien](https://exemple.test/a).',
  '* un\n* deux\n  * trois',
  '## Suite',
  '* [ ] à faire\n* [x] fait',
  '| a | b |\n| - | - |\n| 1 | 2 |',
  ':::danger\nNe pas couper.\n:::',
  '```bash\nls -l\n```',
  '> citation',
  '***',
  '#### Fin',
].join('\n\n');

describe('MarkdownEditor on a page: the bar of tools', () => {
  it('is in view before the text is clicked, and is not there when the text is only read', async () => {
    const editor = await mountEditor('Un texte', { page: true });
    const bar = editor.container.querySelector<HTMLElement>('.kanap-mdx-toolbar')!;
    expect(document.activeElement).toBe(document.body);
    expect(bar).toBeVisible();
    editor.unmount();

    const read = await mountEditor('Un texte', { page: true, disabled: true });
    expect(read.container.querySelector('.kanap-mdx-toolbar')).toBeNull();
  });

  it('gives the text its own height: nothing scrolls inside the sheet', async () => {
    const editor = await mountEditor('Un texte', { page: true });
    const { maxHeight, overflowY } = getComputedStyle(editor.content());
    expect([maxHeight, overflowY]).toEqual(['none', 'visible']);
    // Chrome moves the focus to the text on a click outside of it when its parent is a flex container.
    expect(getComputedStyle(editor.content().parentElement!).display).not.toBe('flex');
  });

  it('keeps its tools in place, out of reach, while its language is the only tool of a code block', async () => {
    const editor = await mountEditor('```bash\nls\n```', { page: true });
    const tools = editor.container.querySelector<HTMLElement>('.kanap-mdx-tools')!;
    await waitFor(() => expect(editor.container.querySelector('.cm-content')).not.toBeNull());
    // The editor listens to its code blocks a moment after they open.
    await pause(350);
    await act(async () => { fireEvent.focus(editor.container.querySelector('.cm-content')!); });
    await waitFor(() => expect(getComputedStyle(tools).visibility).toBe('hidden'));
    expect(editor.container.querySelector('.kanap-mdx-code-tools')).not.toBeNull();
    expect(tools.querySelectorAll('button').length).toBeGreaterThan(10);
  });
});

describe('MarkdownEditor on a page: a rich text', () => {
  it('reports nothing when it is opened, and writes it back as it was with what is added', async () => {
    const editor = await mountEditor(RICH, { page: true });
    await caretAfter(editor.content(), 'citation');
    await pause(400);
    expect(editor.onChange).not.toHaveBeenCalled();
    await editor.appendParagraph('Ajout');
    expect(editor.lastChange()).toBe(`${RICH}\n\nAjout`);
  });
});

describe('MarkdownEditor on a page: the outline', () => {
  it('lists the titles of the first three levels', async () => {
    const editor = await mountEditor('# Un\n\n## Deux\n\ntexte\n\n### Trois\n\n#### Quatre', { page: true });
    expect(outline(editor.container)).toEqual(['Un', 'Deux', 'Trois']);
  });

  it('is there for a reader too, and not for a single title', async () => {
    const editor = await mountEditor('# Un\n\n## Deux', { page: true, disabled: true });
    expect(outline(editor.container)).toEqual(['Un', 'Deux']);
    editor.unmount();
    const single = await mountEditor('# Un\n\ntexte', { page: true });
    expect(single.container.querySelector('nav')).toBeNull();
  });

  it('follows the typing: a title that changes, one more, one less', async () => {
    const editor = await mountEditor('# Un\n\n## Deux', { page: true });
    const editable = await caretAfter(editor.content(), 'Deux');
    await type(editable, ' bis');
    await waitFor(() => expect(outline(editor.container)).toEqual(['Un', 'Deux bis']));
    await act(async () => {
      lexicalOf(editable).update(() => {
        $getRoot().append($createHeadingNode('h2').append($createTextNode('Trois')), $createParagraphNode());
        $getRoot().getFirstChild()!.remove();
      }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
    });
    await waitFor(() => expect(outline(editor.container)).toEqual(['Deux bis', 'Trois']));
  });

  it('is there on a screen of 1280 with the properties open, which leaves it 904', async () => {
    await mountEditor('# Un\n\n## Deux', { page: true });
    const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules)).map(({ cssText }) => cssText).join('\n')
      + Array.from(document.querySelectorAll('style')).map(({ textContent }) => textContent).join('\n');
    const [, width] = /@container \(min-width:\s*(\d+)px\)/.exec(rules) ?? [];
    expect(Number(width)).toBe(904);
  });

  it('is one stop for Tab, and the arrows go from title to title', async () => {
    const editor = await mountEditor('# Un\n\n## Deux\n\n## Trois', { page: true });
    const titles = Array.from(editor.container.querySelectorAll<HTMLElement>('nav button'));
    expect(titles.map(({ tabIndex }) => tabIndex)).toEqual([0, -1, -1]);
    // The page is as wide as the outline asks for: jsdom reads no container query.
    editor.container.querySelector('nav')!.style.display = 'block';
    titles[0].focus();
    fireEvent.keyDown(titles[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(titles[1]);
    fireEvent.keyDown(titles[1], { key: 'End' });
    expect(document.activeElement).toBe(titles[2]);
    fireEvent.keyDown(titles[2], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(titles[1]);
  });
});

describe('MarkdownEditor on a page: "/" in an empty block', () => {
  it.each([
    ['titre 1', '# mot'],
    ['titre 2', '## mot'],
    ['titre 3', '### mot'],
    ['puces', '* mot'],
    ['numberedList', '1. mot'],
    ['checkList', '* [ ] mot'],
  ])('"/%s" and Enter give the block its kind, and the caret stays in it', async (query, written) => {
    const editor = await mountEditor('', { page: true });
    const editable = await caretAfter(editor.content());
    await type(editable, `/${query}`);
    expect(choices()).toHaveLength(1);
    expect(await press(editable, 'Enter')).toBe(true);
    expect(choices()).toEqual([]);
    await type(editable, 'mot');
    expect(editor.lastChange()).toBe(written);
  });

  it.each([
    ['toolbar.table', '[data-active="true"]', /^\|(\s+\|){3}\n\| - \| - \| - \|\n\|(\s+\|){3}\n\|(\s+\|){3}$/],
    ['encadre', '[class*="_admonitionNote_"] [contenteditable]', /^:::note\n:::$/],
    ['codeBlock', '.cm-content', /^```txt\n+```$/],
  ])('"/%s" and Tab put the block in place of the line, with the caret in it', async (query, block, written) => {
    const editor = await mountEditor('', { page: true });
    const editable = await caretAfter(editor.content());
    // The names of the blocks the test does not translate are their keys.
    await type(editable, query === 'toolbar.table' ? '/table' : `/${query}`);
    expect(await press(editable, 'Tab')).toBe(true);
    await waitFor(() => expect(editor.container.querySelector(block) === null).toBe(false));
    await pause(250);
    // jsdom does not follow the caret from one editor to another: the text no longer has it.
    expect(lexicalOf(editable).getEditorState().read($getSelection)).toBeNull();
    expect(editor.lastChange()).toMatch(written);
  });

  it('is filtered by what is typed, accents or not, and the arrows choose', async () => {
    const editor = await mountEditor('', { page: true });
    const editable = await caretAfter(editor.content());
    await type(editable, '/');
    expect(choices()).toHaveLength(9);
    await type(editable, 'tit');
    expect(choices()).toEqual(['Titre 1', 'Titre 2', 'Titre 3']);
    await press(editable, 'ArrowDown');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Titre 2');
    await press(editable, 'ArrowUp');
    await press(editable, 'ArrowUp');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Titre 3');
    fireEvent.click(screen.getByRole('option', { name: 'Titre 2' }));
    await pause();
    await type(editable, 'mot');
    expect(editor.lastChange()).toBe('## mot');
  });

  it('is closed by Escape, which leaves "/" in the text and the caret in place, until the block is empty again', async () => {
    const onLeaveText = vi.fn();
    const editor = await mountEditor('', { page: true, onLeaveText });
    const editable = await caretAfter(editor.content());
    await type(editable, '/');
    await press(editable, 'Escape');
    await type(editable, 'tit');
    expect(choices()).toEqual([]);
    expect(onLeaveText).not.toHaveBeenCalled();
    expect(editor.lastChange()).toBe('/tit');
    await act(async () => { lexicalOf(editable).update(() => { $getRoot().clear().append($createParagraphNode()).selectEnd(); }); });
    await type(editable, '/');
    expect(choices()).toHaveLength(9);
  });

  it.each([
    ['after a word', 'mot', 'mot'],
    ['in a list', '* mot', 'mot'],
    ['in a title', '# mot', 'mot'],
    ['in a table cell', '| mot |\n| - |\n| b |', 'mot'],
    ['in a note', ':::note\nmot\n:::', 'mot'],
  ])('is a character %s', async (_name, text, word) => {
    const editor = await mountEditor(text, { page: true });
    const editable = await caretAfter(editor.content(), word);
    // The word goes: the block is empty, as the menu asks for.
    if (text !== 'mot') await act(async () => { lexicalOf(editable).update(() => { const s = $getSelection(); if ($isRangeSelection(s)) { const node = s.anchor.getNode(); if ($isTextNode(node)) node.setTextContent('').select(0, 0); } }); });
    await type(editable, '/');
    expect(choices()).toEqual([]);
    expect(editable.textContent).toContain('/');
  });

  it('is a character without the page mode', async () => {
    const editor = await mountEditor('');
    const editable = await caretAfter(editor.content());
    await type(editable, '/');
    expect(choices()).toEqual([]);
  });
});

describe('MarkdownEditor on a page: the keyboard', () => {
  it.each([['in a paragraph', 'Un mot', 'mot'], ['in a title', '# Un mot', 'mot'], ['in a note', ':::note\nUn mot\n:::', 'mot']])(
    'Tab moves neither the text nor the focus %s',
    async (_name, text, word) => {
      const editor = await mountEditor(text, { page: true });
      const editable = await caretAfter(editor.content(), word);
      const before = editable.innerHTML;
      expect(await press(editable, 'Tab')).toBe(true);
      expect(editable.innerHTML).toBe(before);
      expect(document.activeElement).toBe(editable);
      expect(editor.onChange).not.toHaveBeenCalled();
    },
  );

  it('Tab still nests a list item, and goes from cell to cell in a table', async () => {
    const list = await mountEditor('* un\n* deux', { page: true });
    await press(await caretAfter(list.content(), 'deux'), 'Tab');
    expect(list.lastChange()).toBe('* un\n  * deux');
    list.unmount();

    const table = await mountEditor('| a | b |\n| - | - |\n| 1 | 2 |', { page: true });
    await press(await caretAfter(table.content(), 'a'), 'Tab');
    expect(table.container.querySelector('[data-active="true"]')?.textContent).toBe('b');
  });

  it.each([
    ['a paragraph', 'Un mot', 'mot'],
    ['a list', '* mot', 'mot'],
    ['a table cell', '| mot |\n| - |\n| b |', 'mot'],
    ['a note', ':::note\nmot\n:::', 'mot'],
  ])('Escape leaves the text from %s', async (_name, text, word) => {
    const onLeaveText = vi.fn();
    const editor = await mountEditor(text, { page: true, onLeaveText });
    const editable = await caretAfter(editor.content(), word);
    expect(await press(editable, 'Escape')).toBe(true);
    expect(onLeaveText).toHaveBeenCalledTimes(1);
  });

  it('Escape leaves a code block, once its own search is closed', async () => {
    const onLeaveText = vi.fn();
    const editor = await mountEditor('```bash\nls\n```', { page: true, onLeaveText });
    await waitFor(() => expect(editor.container.querySelector('.cm-content')).not.toBeNull());
    const code = editor.container.querySelector<HTMLElement>('.cm-content')!;
    const search = document.createElement('div');
    search.className = 'cm-panel';
    code.closest('.cm-editor')!.append(search);
    await press(code, 'Escape');
    expect(onLeaveText).not.toHaveBeenCalled();
    search.remove();
    await press(code, 'Escape');
    expect(onLeaveText).toHaveBeenCalledTimes(1);
  });
});

describe('MarkdownEditor on a page: Left and Right beside a block', () => {
  /** The key pressed at one end of the block `from` of the text; whether the editor held it, and where the caret is. */
  async function pressAt(text: string, from: number, end: 'selectStart' | 'selectEnd', key: string) {
    const editor = await mountEditor(text, { page: true });
    const content = await caretAfter(editor.content());
    await act(async () => {
      lexicalOf(content).update(() => {
        const block = $getRoot().getChildAtIndex(from);
        if ($isElementNode(block)) block[end]();
      }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
    });
    const held = await press(content, key);
    const caret = lexicalOf(content).getEditorState().read(() => {
      const selection = $getSelection();
      return $isRangeSelection(selection)
        ? { block: selection.focus.getNode().getTopLevelElementOrThrow().getIndexWithinParent(), offset: selection.focus.offset }
        : null;
    });
    return { held, caret };
  }

  it.each([
    ['a table', '| a | b |\n| - | - |\n| 1 | 2 |'],
    ['a note', ':::note\nmot\n:::'],
    ['a code block', '```bash\nls\n```'],
  ])('leaves it to the browser to go into %s', async (_name, block) => {
    const text = `Avant\n\n${block}\n\nSuite`;
    expect(await pressAt(text, 0, 'selectEnd', 'ArrowRight')).toEqual({ held: false, caret: { block: 0, offset: 5 } });
    cleanup();
    expect(await pressAt(text, 2, 'selectStart', 'ArrowLeft')).toEqual({ held: false, caret: { block: 2, offset: 0 } });
  });

  it('goes past a rule, and past an image', async () => {
    expect((await pressAt('Avant\n\n***\n\nSuite', 0, 'selectEnd', 'ArrowRight')).caret).toEqual({ block: 2, offset: 0 });
    cleanup();
    expect((await pressAt('Avant\n\n***\n\nSuite', 2, 'selectStart', 'ArrowLeft')).caret?.block).toBe(0);
    cleanup();
    expect((await pressAt('Avant\n\n![](/a.png)\n\nSuite', 1, 'selectStart', 'ArrowRight')).caret).toEqual({ block: 1, offset: 1 });
    cleanup();
    expect((await pressAt('Avant\n\n![](/a.png)\n\nSuite', 1, 'selectEnd', 'ArrowLeft')).caret).toEqual({ block: 1, offset: 0 });
  });

  it.each([
    ['the text', 'Avant![](/a.png)suite'],
    ['a note', ':::note\nAvant![](/a.png)suite\n:::'],
  ])('goes past an image in a line of %s, no further', async (_name, text) => {
    const editor = await mountEditor(text, { page: true });
    const editable = await caretAfter(editor.content(), 'Avant');
    await press(editable, 'ArrowRight');
    await type(editable, 'x');
    expect(editable.querySelector('p')?.textContent).toBe('Avantxsuite');
  });
});

describe('a block selected with Shift and an arrow', () => {
  const BLOCKS: Array<[string, string]> = [
    ['a table', '| a | b |\n| - | - |\n| 1 | 2 |'],
    ['a note', ':::note\nmot\n:::'],
    ['a code block', '```bash\nls\n```'],
    ['a rule', '***'],
  ];

  /** Selects from the text at `from` to the place `offset` of the document, as Shift and an arrow do, then types. */
  async function typeOver(block: string, page: boolean, from: number, offset: number) {
    const editor = await mountEditor(`Avant\n\n${block}\n\nSuite\n\nFin`, { page });
    const content = await caretAfter(editor.content());
    await act(async () => {
      lexicalOf(content).update(() => {
        const text = $getRoot().getChildAtIndex(from);
        if (!$isElementNode(text)) return;
        const selection = from ? text.selectStart() : text.selectEnd();
        selection.focus.set('root', offset, 'element');
      }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
    });
    for (const character of 'xy') {
      await act(async () => { lexicalOf(content).dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, character); });
    }
    return lexicalOf(content).getEditorState().read(() => $getRoot().getChildren().map((node) => node.getTextContent()));
  }

  it.each(BLOCKS.flatMap(([name, block]) => [[name, 'a page', block, true], [name, 'a field', block, false]] as const))(
    'is replaced by what is typed, and the text after it stays: %s in %s',
    async (_name, _where, block, page) => {
      expect(await typeOver(block, page, 0, 2)).toEqual(['Avantxy', 'Suite', 'Fin']);
      cleanup();
      expect((await typeOver(block, page, 2, 1)).filter(Boolean)).toEqual(['Avant', 'xySuite', 'Fin']);
    },
  );
});

describe('a block just inserted', () => {
  const CODE = '.cm-content';
  const NOTE = '[class*="_admonitionNote_"] [contenteditable]';
  const focusIn = (container: HTMLElement, block: string) => !!container.querySelector(block)?.contains(document.activeElement);

  it.each([['a page', true], ['a field', false]])('takes the caret: a code block started with backticks, in %s', async (_where, page) => {
    const editor = await mountEditor('', { page });
    const editable = await caretAfter(editor.content());
    await type(editable, '``` ');
    await waitFor(() => expect(focusIn(editor.container, CODE)).toBe(true));
  });

  it('takes the caret: a note of the bar', async () => {
    // A browser gives the focus to the text a selection is put in; jsdom does not.
    const place = Selection.prototype.setBaseAndExtent;
    vi.spyOn(Selection.prototype, 'setBaseAndExtent').mockImplementation(function put(this: Selection, ...range) {
      place.apply(this, range);
      (range[0] instanceof Element ? range[0] : range[0].parentElement)?.closest<HTMLElement>('[contenteditable="true"]')?.focus();
    });
    const editor = await mountEditor('', { page: true });
    await caretAfter(editor.content());
    await act(async () => { fireEvent.keyDown(editor.container.querySelector('[role="combobox"][aria-label="Insérer un encadré"]')!, { key: 'Enter' }); });
    const note = Array.from(document.querySelectorAll('[role="option"]')).find((option) => /note/i.test(option.textContent ?? ''))!;
    await act(async () => { fireEvent.keyDown(note, { key: 'Enter' }); });
    await waitFor(() => expect(focusIn(editor.container, NOTE)).toBe(true));
  });

  it('leaves the caret where it is when it comes with its text, by a paste', async () => {
    const editor = await mountEditor('Avant', { page: true });
    const editable = await caretAfter(editor.content(), 'Avant');
    await editor.pasteEditorNodes([{ type: 'codeblock', code: 'ls -l', language: 'bash', meta: '', version: 1 }]);
    await pause(250);
    expect(editor.container.querySelector(CODE)?.textContent).toBe('ls -l');
    expect(document.activeElement).toBe(editable);
  });

  it('leaves the caret where it is when the document opens with it, or is read again', async () => {
    const text = 'Avant\n\n```txt\n\n```';
    const editor = await mountEditor(text, { page: true });
    await pause(250);
    expect(editor.container.querySelector(CODE)).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
    const editable = await caretAfter(editor.content(), 'Avant');
    await editor.setValue(text, { refresh: true });
    await pause(250);
    expect(document.activeElement).toBe(editable);
  });

  it('leaves the caret where it is when an undo brings it back', async () => {
    const editor = await mountEditor('Avant\n\n```txt\n\n```', { page: true });
    const editable = await caretAfter(editor.content(), 'Avant');
    await act(async () => {
      lexicalOf(editable).update(() => { $getRoot().getChildAtIndex(1)?.remove(); }, { tag: 'history-push' });
    });
    await pause();
    expect(editor.container.querySelector(CODE)).toBeNull();
    await act(async () => { lexicalOf(editable).dispatchCommand(UNDO_COMMAND, undefined); });
    await pause(250);
    expect(editor.container.querySelector(CODE)).not.toBeNull();
    expect(document.activeElement).toBe(editable);
  });
});

describe('the text of a cell asked for by a save (`giveNestedText`)', () => {
  /** Types in a cell of a table under a paragraph. */
  async function typeInCell() {
    const editor = await mountEditor('Avant\n\n| a |\n| - |\n| b |', { page: true });
    const cell = await caretAfter(editor.content(), 'b');
    await type(cell, 'xy');
    return { editor, cell };
  }

  it('leaves the caret in the paragraph it went to', async () => {
    const { editor } = await typeInCell();
    const text = await caretAfter(editor.content(), 'Avant');
    await act(async () => { giveNestedText(); });
    await pause();
    expect(caretOf(text)).toEqual({ text: 'Avant', offset: 5 });
    expect(editor.lastChange()).toContain('bxy');
  });

  it('hands the text over with the caret still in the cell', async () => {
    const { editor, cell } = await typeInCell();
    await act(async () => { giveNestedText(); });
    await pause();
    expect(editor.lastChange()).toContain('bxy');
    expect(document.activeElement).toBe(cell);
    expect(caretOf(cell)).toEqual({ text: 'bxy', offset: 3 });
    expect(lexicalOf(editor.content()).getEditorState().read($getSelection)).toBeNull();
  });
});
