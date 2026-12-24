import React from 'react';
import { Box } from '@mui/material';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  addComposerChild$,
  addNestedEditorChild$,
  addTableCellEditorChild$,
  ChangeCodeMirrorLanguage,
  editorInFocus$,
  realmPlugin,
  useCellValue,
} from '@mdxeditor/editor';
import { COMMAND_PRIORITY_BEFORE_EDITOR, KEY_ESCAPE_COMMAND } from 'lexical';
import { pageScrollerOf } from './appScroll';

/** Room left between the toolbar and what is brought under it. */
const REVEAL_GAP = 8;

/** Where the text comes into view: under the toolbar, which stays over it, or at the top of the page. */
export function textViewTop(frame: HTMLElement, scroller: Element): number {
  const toolbar = frame.querySelector('.kanap-mdx-toolbar');
  return toolbar ? toolbar.getBoundingClientRect().bottom : scroller.getBoundingClientRect().top;
}

/** The line the caret is on, null when it has none on screen. */
function caretLine(selection: Selection, content: Element): DOMRect | null {
  const { focusNode: node, focusOffset: offset } = selection;
  if (!node || node === content || !content.contains(node)) return null;
  const line = selection.getRangeAt(0).getBoundingClientRect();
  if (line.height) return line;
  // An empty line has no text to measure.
  const empty = node.childNodes[offset] ?? node;
  const box = (empty instanceof Element ? empty : empty.parentElement)?.getBoundingClientRect();
  return box?.height ? box : null;
}

/**
 * The page around an editor that takes the height of its text: a slot for the outline, and the
 * caret kept out from under the toolbar. The browser, the editor and its code blocks each bring the
 * caret into the scroller in their own way, and none of them knows of the bar that stays over it.
 */
export function MarkdownEditorPageFrame({
  outlineSlotRef,
  onLeaveText,
  children,
}: {
  outlineSlotRef: React.Ref<HTMLDivElement>;
  onLeaveText?: () => void;
  children: React.ReactNode;
}) {
  const frameRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const reveal = () => {
      const frame = frameRef.current;
      const selection = document.getSelection();
      const content = frame?.querySelector('.kanap-mdx-content');
      if (!frame || !content?.contains(document.activeElement) || !selection?.isCollapsed || !selection.rangeCount) return;
      const line = caretLine(selection, content);
      if (!line) return;
      const scroller = pageScrollerOf(frame);
      const hidden = textViewTop(frame, scroller) + REVEAL_GAP - line.top;
      // In view for them, under the bar for the person.
      if (hidden > 0 && line.bottom > scroller.getBoundingClientRect().top) scroller.scrollTop -= hidden;
    };
    document.addEventListener('selectionchange', reveal);
    return () => document.removeEventListener('selectionchange', reveal);
  }, []);

  return (
    <Box
      ref={frameRef}
      onKeyDownCapture={(event) => {
        // A code block keeps its keys to itself: its own lists and search come first.
        if (event.key !== 'Escape' || !onLeaveText) return;
        const code = (event.target as Element).closest('.cm-editor');
        if (!code || code.querySelector('.cm-tooltip-autocomplete, .cm-panel')) return;
        event.preventDefault();
        onLeaveText();
      }}
      sx={{ containerType: 'inline-size' }}
    >
      <Box sx={{ display: 'flex', alignItems: 'stretch' }}>
        <Box ref={outlineSlotRef} />
        {children}
      </Box>
    </Box>
  );
}

/**
 * Escape leaves the text, a table cell or a note included, once nothing in the editor (a menu, the
 * preview of a link, an image being resized) has taken it: just before the editor's own answer.
 */
export const leaveTextPlugin = realmPlugin<{ onLeaveTextRef: React.RefObject<(() => void) | undefined> }>({
  init(realm, params) {
    function LeaveText() {
      const [editor] = useLexicalComposerContext();
      React.useEffect(
        () => editor.registerCommand(KEY_ESCAPE_COMMAND, (event) => {
          const leave = params?.onLeaveTextRef.current;
          if (!leave) return false;
          event.preventDefault();
          leave();
          return true;
        }, COMMAND_PRIORITY_BEFORE_EDITOR),
        [editor],
      );
      return null;
    }
    realm.pubIn({
      [addComposerChild$]: LeaveText,
      [addNestedEditorChild$]: LeaveText,
      [addTableCellEditorChild$]: LeaveText,
    });
  },
});

/** The tools of the bar. In a code block its language takes their place, and the bar keeps its height. */
export function PageTools({ children }: { children: React.ReactNode }) {
  const inCodeBlock = useCellValue(editorInFocus$)?.editorType === 'codeblock';
  return (
    <>
      <Box className="kanap-mdx-tools" style={{ visibility: inCodeBlock ? 'hidden' : undefined }}>{children}</Box>
      {inCodeBlock && <Box className="kanap-mdx-code-tools"><ChangeCodeMirrorLanguage /></Box>}
    </>
  );
}
