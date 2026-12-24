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

function useListTab(holdsTab: boolean) {
  const [editor] = useLexicalComposerContext();
  React.useEffect(
    () =>
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (event, fromEditor) => {
          // Each editor answers for its own text: a nested editor's Tab also reaches its parents.
          if (fromEditor !== editor) return false;
          const selection = $getSelection();
          const inList = $isRangeSelection(selection)
            && ($isInListItem(selection.anchor.getNode()) || $isInListItem(selection.focus.getNode()));
          if (!inList) {
            // A button of a table or of an image, inside the text, leaves the key to the browser.
            if (!holdsTab || event.target !== editor.getRootElement()) return false;
            event.preventDefault();
            return true;
          }
          event.preventDefault();
          editor.dispatchCommand(event.shiftKey ? OUTDENT_CONTENT_COMMAND : INDENT_CONTENT_COMMAND, undefined);
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
    [editor, holdsTab],
  );
  return null;
}

const ListTab = () => useListTab(false);
const ListTabOnly = () => useListTab(true);

/**
 * In a list item, Tab nests the item and Shift+Tab brings it back, wherever the caret is in it.
 * The lists module does so only from the start of the item, and writes a tab character anywhere
 * else. Outside a list, Tab is left to the lists module, or with `listsOnly` does nothing: neither
 * the text nor the focus moves.
 */
export const listTabPlugin = realmPlugin<{ listsOnly: boolean }>({
  init(realm, params) {
    const child = params?.listsOnly ? ListTabOnly : ListTab;
    realm.pubIn({
      [addComposerChild$]: child,
      [addNestedEditorChild$]: child,
    });
  },
});
