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

function TabLeavesTextOutsideLists() {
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
          if ($isInListItem(selection.anchor.getNode()) || $isInListItem(selection.focus.getNode())) {
            // The lists module nests the item from its start only, and writes a tab character
            // anywhere else: the item is nested or brought back wherever the caret is.
            event.preventDefault();
            editor.dispatchCommand(event.shiftKey ? OUTDENT_CONTENT_COMMAND : INDENT_CONTENT_COMMAND, undefined);
            return true;
          }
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
 * In a list item, Tab and Shift+Tab indent and outdent the item wherever the caret is in it, and
 * never write a tab character. A table cell keeps its own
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

/**
 * Shift+Tab from a control of the toolbar leaves the toolbar. The toolbar is a stop of its own that
 * hands the focus to its current button, and its buttons step over that stop on Shift+Tab; its
 * other controls (the block style, the drop-down menus) did not, so Shift+Tab from one of them landed
 * on the toolbar, which sent the focus back to its current button, and so on round the toolbar.
 * The toolbar leaves the order of the focus while the browser moves it.
 */
export function stepOverToolbarOnShiftTab(event: React.KeyboardEvent) {
  if (event.key !== 'Tab' || !event.shiftKey || !(event.target instanceof Element)) return;
  const toolbar = event.target.closest('[role="toolbar"]');
  if (!(toolbar instanceof HTMLElement) || toolbar === event.target || toolbar.tabIndex < 0) return;
  toolbar.tabIndex = -1;
  window.setTimeout(() => {
    toolbar.tabIndex = 0;
  });
}
