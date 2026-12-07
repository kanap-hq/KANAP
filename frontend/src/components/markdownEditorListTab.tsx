import React from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { addComposerChild$, addNestedEditorChild$, realmPlugin } from '@mdxeditor/editor';
import {
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  INDENT_CONTENT_COMMAND,
  KEY_TAB_COMMAND,
  OUTDENT_CONTENT_COMMAND,
  type LexicalNode,
} from 'lexical';

const $isInListItem = (node: LexicalNode) =>
  node.getType() === 'listitem' || node.getParents().some((parent) => parent.getType() === 'listitem');

function ListTab() {
  const [editor] = useLexicalComposerContext();
  React.useEffect(
    () =>
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (event, fromEditor) => {
          // Each editor answers for its own text: a nested editor's Tab also reaches its parents.
          if (fromEditor !== editor) return false;
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) return false;
          if (!$isInListItem(selection.anchor.getNode()) && !$isInListItem(selection.focus.getNode())) return false;
          event.preventDefault();
          editor.dispatchCommand(event.shiftKey ? OUTDENT_CONTENT_COMMAND : INDENT_CONTENT_COMMAND, undefined);
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
    [editor],
  );
  return null;
}

/**
 * In a list item, Tab nests the item and Shift+Tab brings it back, wherever the caret is in it.
 * The lists module does so only from the start of the item, and writes a tab character anywhere
 * else. Outside a list, Tab is left to the lists module.
 */
export const listTabPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addComposerChild$]: ListTab,
      [addNestedEditorChild$]: ListTab,
    });
  },
});
