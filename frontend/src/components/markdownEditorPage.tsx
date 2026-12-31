import React from 'react';
import { Box } from '@mui/material';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  activeEditor$,
  addComposerChild$,
  addNestedEditorChild$,
  addTableCellEditorChild$,
  $isTableNode,
  ChangeCodeMirrorLanguage,
  editorInFocus$,
  NESTED_EDITOR_UPDATED_COMMAND,
  realmPlugin,
  useCellValue,
} from '@mdxeditor/editor';
import {
  $createParagraphNode,
  $createRangeSelectionFromDom,
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isDecoratorNode,
  $isNodeSelection,
  $isParagraphNode,
  $isRangeSelection,
  $onUpdate,
  $setSelection,
  COMMAND_PRIORITY_BEFORE_EDITOR,
  COMMAND_PRIORITY_LOW,
  CONTROLLED_TEXT_INSERTION_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_RIGHT_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ESCAPE_COMMAND,
  getNearestEditorFromDOMNode,
  type LexicalEditor,
} from 'lexical';
import { $shouldOverrideDefaultCharacterSelection } from '@lexical/selection';
import { pageScrollerOf } from './appScroll';
import { forgetNestedTyping, noteNestedTyping } from './markdownEditorNestedText';
import { registerCodeBlocks, registerTypedText, type CodeView } from './markdownEditorTypedText';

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

/**
 * An arrow from the line or the character next to a table, a note or a code block goes into it, and
 * past a rule or an image: the editor only selects it, which shows no caret, and what is typed next
 * goes to the first line.
 */
export const arrowIntoBlockPlugin = realmPlugin({
  init(realm) {
    function ArrowIntoBlock() {
      const [editor] = useLexicalComposerContext();
      React.useEffect(() => {
        const enter = (key: string, back: boolean) => editor.update(() => {
          const selection = $getSelection();
          // The caret went to another place of the text.
          if ($isRangeSelection(selection)) return;
          const block = $isNodeSelection(selection) ? selection.getNodes()[0] : $getNodeByKey(key);
          if (!$isDecoratorNode(block)) return;
          const lastRow = $isTableNode(block) && back ? block.getRowCount() - 1 : 0;
          if ('select' in block) {
            $setSelection(null);
            // Its own editor takes the focus once this one has let it go.
            $onUpdate(() => (block.select as (cell: [number, number]) => void)([0, lastRow]));
          } else if (block.isInline()) {
            const beside = block.getIndexWithinParent() + (back ? 0 : 1);
            block.getParentOrThrow().select(beside, beside);
          } else if (back) block.selectPrevious();
          else block.selectNext();
        });
        const arrows = [KEY_ARROW_UP_COMMAND, KEY_ARROW_DOWN_COMMAND, KEY_ARROW_LEFT_COMMAND, KEY_ARROW_RIGHT_COMMAND];
        const stops = arrows.map((command) => editor.registerCommand(command, (event) => {
          const back = command === KEY_ARROW_UP_COMMAND || command === KEY_ARROW_LEFT_COMMAND;
          const byCharacter = command === KEY_ARROW_LEFT_COMMAND || command === KEY_ARROW_RIGHT_COMMAND;
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) return false;
          const line = selection.focus.getNode().getTopLevelElement();
          const block = back ? line?.getPreviousSibling() : line?.getNextSibling();
          // The browser goes into a block by itself, on the side the caret comes from.
          if (byCharacter && !event.shiftKey && selection.isCollapsed() && $isDecoratorNode(block) && 'select' in block
            && $shouldOverrideDefaultCharacterSelection(selection, back)) return true;
          // Once the editor has answered the key.
          queueMicrotask(() => enter(block?.getKey() ?? '', back));
          return false;
        }, COMMAND_PRIORITY_LOW));
        return () => stops.forEach((stop) => stop());
      }, [editor]);
      return null;
    }
    realm.pubIn({
      [addComposerChild$]: ArrowIntoBlock,
      [addNestedEditorChild$]: ArrowIntoBlock,
      [addTableCellEditorChild$]: ArrowIntoBlock,
    });
  },
});

/** Hands the text of a cell or of a note to the text around it, the caret where it is. */
function giveTo(editor: LexicalEditor) {
  const holdsFocus = editor.getRootElement()?.contains(document.activeElement);
  for (let around = holdsFocus ? editor._parentEditor : null; around; around = around._parentEditor) {
    // A text around that keeps a caret of its own would take the focus with it.
    if (around.getEditorState().read($getSelection)) around.update(() => { $setSelection(null); }, { discrete: true });
  }
  editor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
}

/** Tells of the typing in a cell or in a note as it goes, for its text to be asked for (`giveNestedText`). */
export const nestedTypingPlugin = realmPlugin<{ onTypingRef: React.RefObject<(() => void) | undefined> }>({
  init(realm, params) {
    function NestedTyping() {
      const [editor] = useLexicalComposerContext();
      React.useEffect(() => {
        const stop = editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, prevEditorState }) => {
          // An editor just made reads its text, and makes links of the addresses it holds.
          if ((!dirtyElements.size && !dirtyLeaves.size) || prevEditorState.isEmpty()) return;
          // The library learns a moment after the focus came which editor has it.
          if (realm.getValue(activeEditor$) !== editor && editor.getRootElement() !== document.activeElement) return;
          noteNestedTyping(editor, () => giveTo(editor));
          params?.onTypingRef.current?.();
        });
        return () => {
          stop();
          forgetNestedTyping(editor);
        };
      }, [editor]);
      return null;
    }
    realm.pubIn({ [addNestedEditorChild$]: NestedTyping, [addTableCellEditorChild$]: NestedTyping });
  },
});

/** Lets the page type in the text, in a cell or in a note what was typed before they were on screen (`insertTypedText`). */
export const typedTextPlugin = realmPlugin<{ onTypedText: () => void }>({
  init(realm, params) {
    function TypedText() {
      const [editor] = useLexicalComposerContext();
      React.useEffect(() => editor.registerRootListener((root) => {
        if (!root) return;
        registerTypedText(root, {
          readCaret: () => editor.update(() => {
            const caret = $createRangeSelectionFromDom(document.getSelection(), editor);
            if (caret) $setSelection(caret);
          }, { discrete: true }),
          insert: (text) => {
            params?.onTypedText();
            editor.update(() => {
              if (!$getSelection()) $getRoot().selectEnd();
              editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, text);
            }, { discrete: true });
          },
          addParagraph: (after) => {
            let key = '';
            editor.update(() => {
              const block = after && $getNearestNodeFromDOMNode(after)?.getTopLevelElement();
              const next = block ? block.getNextSibling() : $getRoot().getFirstChild();
              const empty = [block, next].find((node) => $isParagraphNode(node) && node.isEmpty());
              const paragraph = empty ?? $createParagraphNode();
              if (!empty) $getRoot().splice(block ? block.getIndexWithinParent() + 1 : 0, 0, [paragraph]);
              key = paragraph.getKey();
            }, { discrete: true });
            return editor.getElementByKey(key);
          },
        });
      }), [editor]);
      return null;
    }
    realm.pubIn({
      [addComposerChild$]: TypedText,
      [addNestedEditorChild$]: TypedText,
      [addTableCellEditorChild$]: TypedText,
    });
    registerCodeBlocks({
      inFocus: () => {
        const inFocus = realm.getValue(editorInFocus$);
        if (inFocus?.editorType !== 'codeblock') return null;
        return (inFocus.editorRef as { getCodemirror: () => CodeView | null } | null)?.getCodemirror() ?? null;
      },
      focus: (code) => {
        // A block just drawn does not tell of its focus yet, unless its node gives it.
        getNearestEditorFromDOMNode(code)?.update(() => {
          ($getNearestNodeFromDOMNode(code) as { select?: () => void } | null)?.select?.();
        });
      },
      onTypedText: () => params?.onTypedText(),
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
