import React from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { addComposerChild$, addNestedEditorChild$, realmPlugin } from '@mdxeditor/editor';
import {
  $getSelection,
  $isRangeSelection,
  $isRootNode,
  COMMAND_PRIORITY_LOW,
  CONTROLLED_TEXT_INSERTION_COMMAND,
} from 'lexical';

/** Typing over a selection that ends between two blocks removes what it holds, and only that. */
function ReplaceSelectedBlock() {
  const [editor] = useLexicalComposerContext();
  React.useEffect(
    () => editor.registerCommand(CONTROLLED_TEXT_INSERTION_COMMAND, () => {
      const selection = $getSelection();
      if (
        $isRangeSelection(selection) && !selection.isCollapsed()
        && [selection.anchor, selection.focus].some((point) => $isRootNode(point.getNode()))
      ) selection.removeText();
      return false;
    }, COMMAND_PRIORITY_LOW),
    [editor],
  );
  return null;
}

/**
 * Shift and an arrow select a whole table, code block, note or rule: the selection then ends in the
 * document itself, beside the block. The editor takes the document for the last paragraph of such a
 * selection, and joins all that follows to the first one. The selected text goes first, as with
 * Delete, and what is typed is written at the caret left there.
 */
export const selectedBlockPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addComposerChild$]: ReplaceSelectedBlock,
      [addNestedEditorChild$]: ReplaceSelectedBlock,
    });
  },
});
