import React from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $isCodeBlockNode,
  $isDirectiveNode,
  addComposerChild$,
  addNestedEditorChild$,
  CodeBlockNode,
  DirectiveNode,
  realmPlugin,
} from '@mdxeditor/editor';
import { $getNodeByKey, HISTORIC_TAG, type LexicalEditor, type LexicalNode, type NodeMutation } from 'lexical';

/** Puts the caret in a block just inserted: its own editor takes it once it is ready, a few turns after it is drawn. */
export function enterBlock(editor: LexicalEditor, key: string): void {
  const enter = (tries: number) => {
    if (!tries || editor.getElementByKey(key)?.contains(document.activeElement)) return;
    editor.update(() => { ($getNodeByKey(key) as (LexicalNode & { select: () => unknown }) | null)?.select(); });
    window.setTimeout(enter, 16, tries - 1);
  };
  window.setTimeout(enter, 0, 12);
}

function $isEmptyBlock(key: string): boolean {
  const block = $getNodeByKey(key);
  if ($isCodeBlockNode(block)) return !block.getCode();
  if (!$isDirectiveNode(block)) return false;
  const { children } = block.getMdastNode();
  return children.length === 0;
}

function EnterInsertedBlock() {
  const [editor] = useLexicalComposerContext();
  React.useEffect(() => {
    const onMutation = (mutations: Map<string, NodeMutation>, { updateTags }: { updateTags: Set<string> }) => {
      // A text read again in place destroys its blocks and creates them anew.
      const [first, ...others] = [...mutations].filter(([, mutation]) => mutation !== 'updated');
      if (first?.[1] !== 'created' || others.length || updateTags.has(HISTORIC_TAG)) return;
      if (editor.getRootElement() !== document.activeElement) return;
      const [key] = first;
      if (editor.getEditorState().read(() => $isEmptyBlock(key))) enterBlock(editor, key);
    };
    const stops = [CodeBlockNode, DirectiveNode].map((block) => (
      editor.registerMutationListener(block, onMutation, { skipInitialization: true })
    ));
    return () => stops.forEach((stop) => stop());
  }, [editor]);
  return null;
}

/**
 * An empty code block or note a person inserts takes the caret, whatever the way it came: the
 * library selects it before the editor of the block listens. A block that comes with its text (a
 * paste), or back by an undo, leaves the caret where it is.
 */
export const enterInsertedBlockPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addComposerChild$]: EnterInsertedBlock,
      [addNestedEditorChild$]: EnterInsertedBlock,
    });
  },
});
