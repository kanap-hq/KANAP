import React from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { addComposerChild$, addNestedEditorChild$, realmPlugin } from '@mdxeditor/editor';
import {
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  KEY_TAB_COMMAND,
  type LexicalNode,
} from 'lexical';

const $isInListItem = (node: LexicalNode) =>
  node.getType() === 'listitem' || node.getParents().some((parent) => parent.getType() === 'listitem');

function TabLeavesTextOutsideLists() {
  const [editor] = useLexicalComposerContext();
  React.useEffect(
    () =>
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (_event, fromEditor) => {
          // Each editor answers for its own text: a nested editor's Tab also reaches its parents.
          if (fromEditor !== editor) return false;
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) return false;
          if ($isInListItem(selection.anchor.getNode()) || $isInListItem(selection.focus.getNode())) return false;
          // Handled without holding the event: the browser moves the focus to the next or previous field.
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
    [editor],
  );
  return null;
}

/**
 * Tab and Shift+Tab leave the text outside a list, as in any other field: the lists module puts a
 * handler on the editor and its nested editors that holds every Tab and indents the block or inserts
 * a tab character, so a person at the keyboard could not leave the field.
 *
 * In a list item, Tab and Shift+Tab still indent and outdent the item. A table cell keeps its own
 * handler (Tab goes to the next cell) and a code block its own (CodeMirror indents the line).
 */
export const tabFocusPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addComposerChild$]: TabLeavesTextOutsideLists,
      [addNestedEditorChild$]: TabLeavesTextOutsideLists,
    });
  },
});
