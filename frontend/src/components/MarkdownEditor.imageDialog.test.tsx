import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { caretOf, mountEditor, mountEditorPair } from './markdownEditorTestSupport';

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));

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
    // Longer than the five seconds of the suite: a caret that never comes back then reports where
    // it stayed, instead of a bare timeout.
  }, 15_000);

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
  }, 15_000);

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
  }, 15_000);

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
  }, 15_000);
});