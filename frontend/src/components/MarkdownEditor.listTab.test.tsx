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

describe('MarkdownEditor: Tab in a list indents the item', () => {
  // The lists module nested an item only from its start, and wrote a tab character anywhere else.
  for (const { name, text, nested, word, offset } of [
    { name: 'at the start of the second item', text: '* premier\n* second', nested: '* premier\n  * second', word: 'second', offset: 0 },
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

describe('MarkdownEditor: Tab outside a list is left to the lists module', () => {
  // As on the main branch: the editor holds the key, so the focus stays in the text.
  it('writes a tab character on Tab in the middle of a paragraph', async () => {
    const editor = await mountEditor('Un paragraphe');
    const editable = await placeCaretIn(editor.content(), 'paragraphe', 3);

    expect(await pressTab(editable)).toBe(true);
    expect(editor.lastChange()).toBe('Un par\tagraphe');
    editor.unmount();
  });

  it('shows the paragraph one level in on Tab at its start, without changing its text', async () => {
    const editor = await mountEditor('Un paragraphe');
    const editable = await placeCaretIn(editor.content(), 'Un', 0);

    expect(await pressTab(editable)).toBe(true);
    expect(editor.content().querySelector('p')?.style.paddingInlineStart).toContain('1 *');
    expect(editor.onChange).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('writes a tab character on Shift+Tab in the middle of a paragraph too', async () => {
    const editor = await mountEditor('Un paragraphe');
    const editable = await placeCaretIn(editor.content(), 'paragraphe', 3);

    expect(await pressTab(editable, { shift: true })).toBe(true);
    expect(editor.lastChange()).toBe('Un par\tagraphe');
    editor.unmount();
  });
});
