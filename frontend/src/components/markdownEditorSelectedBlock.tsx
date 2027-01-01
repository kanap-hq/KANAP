import React from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { addComposerChild$, addNestedEditorChild$, addTableCellEditorChild$, realmPlugin } from '@mdxeditor/editor';
import {
  $getSelection,
  $isDecoratorNode,
  $isNodeSelection,
  $isRangeSelection,
  $isRootNode,
  COMMAND_PRIORITY_LOW,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  KEY_DOWN_COMMAND,
  type LexicalNode,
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

/** A key that writes: a character, a new line, the start of a composed character, or a paste. */
function writes(event: KeyboardEvent): boolean {
  if (event.metaKey || (event.ctrlKey && !event.getModifierState('AltGraph'))) return event.key.toLowerCase() === 'v';
  return event.key.length === 1 || ['Enter', 'Dead', 'Process', 'Unidentified'].includes(event.key);
}

/**
 * What is typed on a selected image or rule goes right after it. The editor shows no caret for such
 * a selection: the browser writes at the top of the text, each character before the last one.
 */
function TypeAfterSelected() {
  const [editor] = useLexicalComposerContext();
  React.useEffect(
    () => editor.registerCommand(KEY_DOWN_COMMAND, (event) => {
      const selection = $getSelection();
      // The buttons over an image keep their keys.
      if (event.target !== editor.getRootElement() || !$isNodeSelection(selection) || !writes(event)) return false;
      let last: LexicalNode = selection.getNodes().slice(-1)[0];
      if (!$isDecoratorNode(last)) return false;
      // After the link an image ends, not in its address.
      for (let parent = last.getParent(); parent?.isInline() && !last.getNextSibling(); parent = last.getParent()) last = parent;
      const after = last.getIndexWithinParent() + 1;
      last.getParentOrThrow().select(after, after);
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
      [addComposerChild$]: [ReplaceSelectedBlock, TypeAfterSelected],
      [addNestedEditorChild$]: [ReplaceSelectedBlock, TypeAfterSelected],
      [addTableCellEditorChild$]: TypeAfterSelected,
    });
  },
});
