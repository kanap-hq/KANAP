import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CONTROLLED_TEXT_INSERTION_COMMAND, type LexicalEditor } from 'lexical';
import { caretOf, mountEditor, mountEditorPair } from './markdownEditorTestSupport';

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));

// jsdom gives a selection no rectangle to scroll to.
if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => new DOMRect();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t }),
}));

/** The editor's own texts, as the keys the test `t` returns (see `markdownEditorTranslation`). */
const IMAGE_BUTTON = 'markdownEditor.mdx.toolbar.image';
const DIALOG_TITLE = 'markdownEditor.mdx.uploadImage.dialogTitle';
const ADDRESS_FIELD = 'markdownEditor.mdx.uploadImage.addViaUrlInstructions';
const SAVE = 'markdownEditor.mdx.dialogControls.save';
const CANCEL = 'markdownEditor.mdx.dialogControls.cancel';
const UPLOAD = vi.fn<(file: File) => Promise<string>>(async () => '/api/uploadee.png');

/**
 * Where the page's caret sits: in the text of this editor, and at which offset. This is what the
 * browser shows and types at. jsdom moves no page focus when an editor takes its focus back, so
 * the page's own caret is what a test can read of that return.
 */
function pageCaretOf(content: HTMLElement) {
  const selection = document.getSelection();
  const node = selection?.anchorNode ?? null;
  return { inEditor: node !== null && content.contains(node), offset: selection?.anchorOffset ?? null };
}

/** A person's click on the image button of the `index`th editor on the page: its dialog opens. */
async function openImageDialog(index = 0) {
  fireEvent.click(screen.getAllByRole('button', { name: IMAGE_BUTTON })[index]);
  return screen.findByRole('dialog', { name: DIALOG_TITLE });
}

describe('MarkdownEditor: the dialog that inserts an image', () => {
  it('takes no caret and no focus when it opens a record', async () => {
    const editor = await mountEditor('un texte', { onImageUpload: UPLOAD });

    expect(caretOf(editor.content())).toBeNull();
    expect(pageCaretOf(editor.content()).inEditor).toBe(false);

    editor.unmount();
  });

  it('shows no image button when the record cannot upload an image', async () => {
    const editor = await mountEditor('un texte');

    expect(screen.queryByRole('button', { name: IMAGE_BUTTON })).toBeNull();

    editor.unmount();
  });

  it('gives the caret back to the text where it was when the dialog is dropped with Escape', async () => {
    const editor = await mountEditor('un texte', { onImageUpload: UPLOAD });
    await editor.placeCaret(2);
    const dialog = await openImageDialog();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(pageCaretOf(editor.content())).toEqual({ inEditor: true, offset: 2 }));

    // The caret sits where the click left it, not at the end of the text.
    expect(caretOf(editor.content())).toEqual({ text: 'un texte', offset: 2 });
    expect(editor.onChange).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('gives the caret back to the text where it was when the dialog is dropped with Cancel', async () => {
    const editor = await mountEditor('un texte', { onImageUpload: UPLOAD });
    await editor.placeCaret(2);
    const dialog = await openImageDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: CANCEL }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(pageCaretOf(editor.content())).toEqual({ inEditor: true, offset: 2 }));

    expect(caretOf(editor.content())).toEqual({ text: 'un texte', offset: 2 });
    expect(editor.onChange).not.toHaveBeenCalled();
    editor.unmount();
  });

  it('keeps the caret in the text after the image is saved by its address', async () => {
    const editor = await mountEditor('un texte', { onImageUpload: UPLOAD });
    await editor.placeCaret(2);
    const dialog = await openImageDialog();

    fireEvent.change(within(dialog).getByLabelText(ADDRESS_FIELD), { target: { value: '/api/image.png' } });
    fireEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(pageCaretOf(editor.content()).inEditor).toBe(true));

    await waitFor(() => expect(editor.lastChange()).toContain('/api/image.png'));
    editor.unmount();
  });

  it('gives the caret back to the editor whose dialog closed', async () => {
    const { editors, unmount } = await mountEditorPair(['un texte', 'un autre texte'], { onImageUpload: UPLOAD });
    const [first, second] = editors;
    await first.placeCaret(2);
    await second.placeCaret(3);
    const dialog = await openImageDialog();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(pageCaretOf(first.content())).toEqual({ inEditor: true, offset: 2 }));

    expect(pageCaretOf(second.content()).inEditor).toBe(false);
    expect(caretOf(first.content())).toEqual({ text: 'un texte', offset: 2 });
    expect(caretOf(second.content())).toEqual({ text: 'un autre texte', offset: 3 });
    unmount();
  });
});

describe('MarkdownEditor: the size of an image', () => {
  const EDIT_IMAGE = 'markdownEditor.mdx.imageEditor.editImage';
  const ALT_FIELD = 'markdownEditor.mdx.uploadImage.alt';
  const WIDTH_FIELD = 'markdownEditor.mdx.uploadImage.width';
  const HEIGHT_FIELD = 'markdownEditor.mdx.uploadImage.height';

  beforeEach(() => {
    // jsdom loads no picture, and the editor shows one only once it is loaded.
    vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function load(this: HTMLImageElement, address) {
      this.setAttribute('src', address);
      queueMicrotask(() => this.dispatchEvent(new Event('load')));
    });
    // jsdom lays nothing out: every element measures 800 by 400.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 400));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The picture the editor shows, once it is loaded. */
  function pictureOf(content: HTMLElement) {
    return waitFor(() => {
      const picture = content.querySelector('img');
      if (!picture) throw new Error('The editor shows no picture');
      return picture;
    });
  }

  /** The size the picture is drawn at; empty when it takes its natural size. */
  const sizeOf = (picture: HTMLImageElement) => ({ width: picture.style.width, height: picture.style.height });

  /** A person selects the picture, then drags its bottom right corner to the left. */
  async function dragCorner(content: HTMLElement, picture: HTMLImageElement, distance: number) {
    await act(async () => {
      content.focus();
    });
    fireEvent.click(picture);
    const corner = await waitFor(() => {
      const handle = content.querySelector('[class*="imageResizerSe"]');
      if (!handle) throw new Error('The picture shows no corner to drag');
      return handle;
    });
    await act(async () => {
      corner.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 800 }));
      document.dispatchEvent(new MouseEvent('pointermove', { clientX: 800 - distance }));
      document.dispatchEvent(new MouseEvent('pointerup', { clientX: 800 - distance }));
    });
  }

  it('gives the picture its previous size on undo and the new one on redo', async () => {
    const editor = await mountEditor('![vue](/api/undo.png)', { onImageUpload: UPLOAD });
    const picture = await pictureOf(editor.content());
    expect(sizeOf(picture)).toEqual({ width: '', height: '' });

    await dragCorner(editor.content(), picture, 400);
    expect(sizeOf(picture)).toEqual({ width: '400px', height: '200px' });
    await waitFor(() => expect(editor.lastChange()).toMatch(/width="400"/));
    expect(editor.lastChange()).toMatch(/height="200"/);

    fireEvent.keyDown(editor.content(), { key: 'z', ctrlKey: true });
    await waitFor(() => expect(editor.lastChange()).toBe('![vue](/api/undo.png)'));
    await waitFor(() => expect(sizeOf(picture)).toEqual({ width: '', height: '' }));

    fireEvent.keyDown(editor.content(), { key: 'y', ctrlKey: true });
    await waitFor(() => expect(editor.lastChange()).toMatch(/width="400"/));
    expect(editor.lastChange()).toMatch(/height="200"/);
    await waitFor(() => expect(sizeOf(picture)).toEqual({ width: '400px', height: '200px' }));
    editor.unmount();
  });

  it.each([
    ['an image alone on its line', 'Avant\n\n![](/api/a.png)\n\nSuite', '12', 'Avant\n\n![](/api/a.png)12\n\nSuite'],
    ['an image in a line', 'Avant ![](/api/a.png) après', '12', 'Avant ![](/api/a.png)12 après'],
    ['an image that is a link', 'Avant\n\n[![](/api/a.png)](https://kadratis.example)', '12', 'Avant\n\n[![](/api/a.png)](https://kadratis.example)12'],
    ['an image, after Enter', 'Avant\n\n![](/api/a.png)\n\nSuite', '\n12', 'Avant\n\n![](/api/a.png)\n\n12\n\nSuite'],
  ])('writes what is typed on a selected picture right after it, in order: %s', async (_name, text, typed, expected) => {
    const editor = await mountEditor(text, { onImageUpload: UPLOAD });
    const content = editor.content();
    const picture = await pictureOf(content);
    await act(async () => { content.focus(); });
    fireEvent.click(picture);
    await waitFor(() => expect(picture.className).toMatch(/focusedImage/));
    const lexical = (content as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    for (const character of typed) {
      await act(async () => {
        fireEvent.keyDown(content, { key: character === '\n' ? 'Enter' : character });
        if (character !== '\n') lexical.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, character);
      });
    }
    await waitFor(() => expect(editor.lastChange()).toBe(expected));

    for (let step = 0; step < typed.length; step += 1) fireEvent.keyDown(content, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(editor.lastChange()).toBe(text));
    editor.unmount();
  });

  it('keeps the size of an image whose alternative text alone changes', async () => {
    const editor = await mountEditor('<img src="/api/alt.png" alt="vue" width="300" height="150" />', { onImageUpload: UPLOAD });
    await pictureOf(editor.content());

    fireEvent.click(screen.getByRole('button', { name: EDIT_IMAGE }));
    const dialog = await screen.findByRole('dialog', { name: DIALOG_TITLE });
    await waitFor(() => expect(within(dialog).getByLabelText(WIDTH_FIELD)).toHaveValue(300));
    expect(within(dialog).getByLabelText(HEIGHT_FIELD)).toHaveValue(150);
    fireEvent.change(within(dialog).getByLabelText(ALT_FIELD), { target: { value: 'vue du site' } });
    fireEvent.click(within(dialog).getByRole('button', { name: SAVE }));

    await waitFor(() => expect(editor.lastChange()).toContain('alt="vue du site"'));
    expect(editor.lastChange()).toMatch(/width="300"/);
    expect(editor.lastChange()).toMatch(/height="150"/);
    editor.unmount();
  });
});
