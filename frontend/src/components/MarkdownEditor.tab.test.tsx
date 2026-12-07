import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  SKIP_SCROLL_INTO_VIEW_TAG,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import { mountEditor } from './markdownEditorTestSupport';

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t }),
}));

// jsdom gives a range no rectangle; the editor scrolls the caret into view after a key.
const rangeHadRect = 'getBoundingClientRect' in Range.prototype;
beforeAll(() => {
  if (!rangeHadRect) {
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(0, 0, 0, 0),
    });
  }
});
afterAll(() => {
  if (!rangeHadRect) delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
});

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

/** A person's click in the text that holds `word`, at `offset`: in the editor of that text, nested or not. */
async function placeCaretIn(content: HTMLElement, word: string, offset: number) {
  const editable = Array.from(content.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .concat(content)
    .find((element) => {
      const lexical = (element as unknown as { __lexicalEditor?: LexicalEditor }).__lexicalEditor;
      return lexical && element.textContent?.includes(word);
    });
  if (!editable) throw new Error(`No editor shows "${word}"`);
  const editor = (editable as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
  await act(async () => {
    editable.focus();
  });
  await act(async () => {
    editor.update(() => {
      const find = (node: LexicalNode): LexicalNode | null => {
        if ($isTextNode(node) && node.getTextContent().includes(word)) return node;
        if (!$isElementNode(node)) return null;
        for (const child of node.getChildren()) {
          const found = find(child);
          if (found) return found;
        }
        return null;
      };
      const text = find($getRoot());
      if (!$isTextNode(text)) throw new Error(`The editor shows no text "${word}"`);
      const at = text.getTextContent().indexOf(word) + offset;
      text.select(at, at);
    }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
  });
  await settle();
  return editable;
}

/** Tab (or Shift+Tab) pressed where the focus is; true when the editor held the key. */
async function pressTab(target: HTMLElement, { shift = false } = {}) {
  const event = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', shiftKey: shift, bubbles: true, cancelable: true });
  await act(async () => {
    target.dispatchEvent(event);
  });
  await settle();
  return event.defaultPrevented;
}

describe('MarkdownEditor: Tab outside a list leaves the text', () => {
  const CASES: Array<{ name: string; text: string; word: string; offset: number }> = [
    { name: 'in a paragraph', text: 'Un paragraphe', word: 'paragraphe', offset: 3 },
    { name: 'at the start of a paragraph', text: 'Un paragraphe', word: 'Un', offset: 0 },
    { name: 'in a heading', text: '## Un titre', word: 'titre', offset: 2 },
    { name: 'in a quote', text: '> Une citation', word: 'citation', offset: 2 },
    { name: 'in a note', text: ':::note\nUne remarque\n:::', word: 'remarque', offset: 2 },
  ];

  for (const { name, text, word, offset } of CASES) {
    for (const shift of [false, true]) {
      it(`${shift ? 'Shift+Tab' : 'Tab'} ${name} changes nothing and lets the browser move the focus`, async () => {
        const editor = await mountEditor(text);
        const editable = await placeCaretIn(editor.content(), word, offset);
        const before = editor.content().innerHTML;

        const held = await pressTab(editable, { shift });

        expect(editor.content().textContent).not.toContain('\t');
        expect(editor.content().innerHTML).toBe(before);
        expect(editor.onChange).not.toHaveBeenCalled();
        expect(held).toBe(false);
        editor.unmount();
      });
    }
  }
});

describe('MarkdownEditor: Tab in a list indents the item', () => {
  for (const { name, text, nested } of [
    { name: 'a bulleted list', text: '* premier\n* second', nested: '* premier\n  * second' },
    { name: 'a numbered list', text: '1. premier\n2. second', nested: '1. premier\n   1. second' },
    { name: 'a task list', text: '* [ ] premier\n* [ ] second', nested: '* [ ] premier\n  * [ ] second' },
  ]) {
    it(`nests the second item of ${name} under the first, and Shift+Tab brings it back`, async () => {
      const editor = await mountEditor(text);
      const editable = await placeCaretIn(editor.content(), 'second', 0);

      expect(await pressTab(editable)).toBe(true);
      expect(editor.lastChange()).toBe(nested);

      expect(await pressTab(editable, { shift: true })).toBe(true);
      expect(editor.lastChange()).toBe(text);
      editor.unmount();
    });
  }

  // The lists module nested an item only from its start, and wrote a tab character anywhere else.
  for (const { name, text, nested, word, offset } of [
    { name: 'in the middle of the second item', text: '* premier\n* second', nested: '* premier\n  * second', word: 'second', offset: 3 },
    { name: 'at the end of the second item', text: '* premier\n* second', nested: '* premier\n  * second', word: 'second', offset: 6 },
    { name: 'in the middle of the second item of a numbered list', text: '1. premier\n2. second', nested: '1. premier\n   1. second', word: 'second', offset: 3 },
    { name: 'in the middle of the second item of a task list', text: '* [ ] premier\n* [ ] second', nested: '* [ ] premier\n  * [ ] second', word: 'second', offset: 3 },
  ]) {
    it(`nests the item ${name} without writing a tab, and Shift+Tab brings it back`, async () => {
      const editor = await mountEditor(text);
      const editable = await placeCaretIn(editor.content(), word, offset);

      expect(await pressTab(editable)).toBe(true);
      expect(editor.lastChange()).toBe(nested);
      expect(editor.content().textContent).not.toContain('\t');

      expect(await pressTab(editable, { shift: true })).toBe(true);
      expect(editor.lastChange()).toBe(text);
      editor.unmount();
    });
  }

  for (const { name, word, offset } of [
    { name: 'at the start', word: 'premier', offset: 0 },
    { name: 'in the middle', word: 'premier', offset: 3 },
  ]) {
    it(`writes nothing on Tab ${name} of the first item, and keeps the focus in the text`, async () => {
      const editor = await mountEditor('* premier\n* second');
      const editable = await placeCaretIn(editor.content(), word, offset);

      // The first item has no item above it to go under: the lists module shows it one level down,
      // under an empty item, and the text it writes does not change.
      expect(await pressTab(editable)).toBe(true);
      expect(editor.content().querySelector('li ul li')?.textContent).toBe('premier');
      expect(editor.content().textContent).not.toContain('\t');
      expect(editor.onChange).not.toHaveBeenCalled();
      editor.unmount();
    });
  }

  it('keeps Shift+Tab in the editor on an item of the first level, which has nothing to outdent', async () => {
    const editor = await mountEditor('* premier\n* second');
    const editable = await placeCaretIn(editor.content(), 'premier', 0);
    const before = editor.content().innerHTML;

    expect(await pressTab(editable, { shift: true })).toBe(true);
    expect(editor.content().innerHTML).toBe(before);
    editor.unmount();
  });
});

describe('MarkdownEditor: Tab in a table and in a code block', () => {
  it('goes from a table cell to the next cell', async () => {
    const editor = await mountEditor('| a1 | b1 |\n| - | - |\n| c1 | d1 |');
    const cell = await placeCaretIn(editor.content(), 'a1', 1);

    expect(await pressTab(cell)).toBe(true);
    // The table marks the cell it moves to; jsdom does not move the focus with the caret.
    const active = Array.from(editor.content().querySelectorAll('table [data-active="true"]'));
    expect(active.map((element) => element.textContent)).toEqual(['b1']);
    expect(editor.content().textContent).not.toContain('\t');
    editor.unmount();
  });

  it('indents the line of a code block', async () => {
    const editor = await mountEditor('Avant\n\n```js\nconst a = 1;\n```\n\nAprès');
    const code = editor.content().querySelector<HTMLElement>('.cm-content');
    if (!code) throw new Error('The editor shows no code block');
    await act(async () => {
      code.focus();
    });

    expect(await pressTab(code)).toBe(true);
    expect(editor.lastChange()).toBe('Avant\n\n```js\n  const a = 1;\n```\n\nAprès');
    editor.unmount();
  });
});

const PARAGRAPH = 'markdownEditor.mdx.toolbar.blockTypes.paragraph';
const BOLD = 'markdownEditor.mdx.toolbar.bold';
const EMOJI = 'markdownEditor.insertEmoji';
const ADMONITION = 'markdownEditor.mdx.toolbar.admonition';

function toolbarControl(name: string) {
  const control = Array.from(document.querySelectorAll<HTMLElement>('[role="toolbar"] button'))
    .find((button) => (button.getAttribute('aria-label') || button.textContent?.trim()) === name);
  if (!control) throw new Error(`The toolbar shows no control "${name}"`);
  return control;
}

/** The editor after a field of the page, as on a record page: the caret in its text. */
async function mountAfterField({ fullToolbar = false } = {}) {
  const editor = await mountEditor('Un paragraphe', { fullToolbar });
  const field = document.createElement('input');
  field.setAttribute('aria-label', 'field before');
  editor.container.before(field);
  const editable = await placeCaretIn(editor.content(), 'paragraphe', 3);
  return {
    editor,
    field,
    editable,
    unmount: () => {
      field.remove();
      editor.unmount();
    },
  };
}

/** What has the focus: the field before the editor, the text, or a control of the toolbar by its name. */
function focused(editable: HTMLElement) {
  const active = document.activeElement as HTMLElement | null;
  if (!active) return 'nothing';
  if (active === editable) return 'text';
  if (active.tagName === 'BUTTON') return active.getAttribute('aria-label') || active.textContent?.trim() || 'button';
  return active.getAttribute('aria-label') || active.getAttribute('role') || `${active.tagName.toLowerCase()}.${active.className}`;
}

/** Shift+Tab until the focus reaches the field before the editor, six times at most: the stops on the way. */
async function shiftTabStops(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, editable: HTMLElement) {
  const stops: string[] = [];
  for (let press = 0; press < 6 && document.activeElement !== field; press += 1) {
    await user.tab({ shift: true });
    stops.push(focused(editable));
  }
  return stops;
}

/** A letter typed at the caret: the toolbar can then undo it. */
async function typeLetter(editable: HTMLElement) {
  const lexical = (editable as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
  await act(async () => {
    lexical.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) selection.insertText('x');
    }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
  });
  await settle();
}

// The toolbar shown on focus only (`hideToolbarUntilFocus`) is left to the browser: jsdom hides it as
// soon as the text loses the focus, and drops the focus it then gives to one of its controls.
describe('MarkdownEditor: Shift+Tab leaves the toolbar for the field before the editor', () => {
  it('goes from the text to the block style, then out, with nothing to undo', async () => {
    const user = userEvent.setup();
    const { field, editable, unmount } = await mountAfterField();
    expect(document.querySelector<HTMLButtonElement>('[role="toolbar"] button[disabled]')).not.toBeNull();

    expect(await shiftTabStops(user, field, editable)).toEqual([PARAGRAPH, 'field before']);
    unmount();
  });

  it('goes from the text to the block style, then out, with a letter to undo', async () => {
    const user = userEvent.setup();
    const { field, editable, unmount } = await mountAfterField();
    await typeLetter(editable);

    expect(await shiftTabStops(user, field, editable)).toEqual([PARAGRAPH, 'field before']);
    unmount();
  });

  it('goes from the text to the last button used, to the block style, then out', async () => {
    const user = userEvent.setup();
    const { editor, field, unmount } = await mountAfterField();
    // A button of the toolbar the person used last is the toolbar's own stop.
    await act(async () => {
      toolbarControl(BOLD).focus();
    });
    const editable = await placeCaretIn(editor.content(), 'paragraphe', 3);

    expect(await shiftTabStops(user, field, editable)).toEqual([BOLD, PARAGRAPH, 'field before']);
    unmount();
  });

  it('goes through the controls of the full toolbar once, then out, with or without a letter to undo', async () => {
    const user = userEvent.setup();
    const { field, editable, unmount } = await mountAfterField({ fullToolbar: true });

    // The block style and the two drop-down menus are stops of their own, beside the toolbar's.
    const stops = [ADMONITION, EMOJI, PARAGRAPH, 'field before'];
    expect(await shiftTabStops(user, field, editable)).toEqual(stops);

    await act(async () => {
      editable.focus();
    });
    await typeLetter(editable);
    expect(await shiftTabStops(user, field, editable)).toEqual(stops);
    unmount();
  });

  it('goes forward from each stop of the toolbar to the text with Tab', async () => {
    const user = userEvent.setup();
    const { editor, field, unmount } = await mountAfterField();
    await act(async () => {
      toolbarControl(BOLD).focus();
    });
    const editable = await placeCaretIn(editor.content(), 'paragraphe', 3);
    const stops = (await shiftTabStops(user, field, editable)).slice(0, -1);
    expect(stops).toEqual([BOLD, PARAGRAPH]);

    // The block style is a stop of its own, before the button used last: Tab passes by that button.
    for (const [stop, path] of [[BOLD, ['text']], [PARAGRAPH, [BOLD, 'text']]] as const) {
      await act(async () => {
        toolbarControl(stop).focus();
      });
      const forward: string[] = [];
      for (const _ of path) {
        await user.tab();
        forward.push(focused(editable));
      }
      expect(forward).toEqual(path);
    }
    unmount();
  });
});
