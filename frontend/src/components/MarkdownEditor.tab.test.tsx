import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import {
  $getRoot,
  $isElementNode,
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
