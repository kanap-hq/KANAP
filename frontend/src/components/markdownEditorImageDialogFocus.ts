import { activeEditor$, imageDialogState$, realmPlugin } from '@mdxeditor/editor';

/**
 * Brings the caret back into the text when the dialog that inserts an image closes, on every way
 * out of it: Escape, Cancel, a click outside, a save, an upload the record drops. All of them end
 * on the same signal, `imageDialogState$` going back to `inactive`.
 *
 * That dialog is the editor's own and has no trigger to give the focus back to, so once it is gone
 * nothing takes the caret back and the next keystroke goes nowhere. The editor does the same for
 * its link dialog when that one is cancelled: one `focus()` on the editor of the realm
 * (`cancelLinkEdit$`, in the library's link dialog plugin).
 *
 * The focus is handed over on the next turn of the loop, once the dialog has left the page: while it
 * is still there, its focus scope pulls back any focus it finds outside of it. The caret comes back
 * where the person left it and not at the end of the text: `LexicalEditor.focus()` marks the
 * selection the editor already holds as dirty and puts it back.
 */
export const imageDialogFocusPlugin = realmPlugin({
  init(realm) {
    let dialogWasOpen = false;
    realm.sub(imageDialogState$, (state) => {
      const wasOpen = dialogWasOpen;
      dialogWasOpen = state.type !== 'inactive';
      if (!wasOpen || dialogWasOpen) return;

      const editor = realm.getValue(activeEditor$);
      setTimeout(() => editor?.focus());
    });
  },
});