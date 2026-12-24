import React from 'react';
import { Box, MenuItem, Paper, Popper } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { LexicalTypeaheadMenuPlugin, MenuOption } from '@lexical/react/LexicalTypeaheadMenuPlugin';
import { $createHeadingNode } from '@lexical/rich-text';
import {
  $createCodeBlockNode,
  $createDirectiveNode,
  $createTableNode,
  addComposerChild$,
  applyListType$,
  defaultCodeBlockLanguage$,
  realmPlugin,
  useRealm,
} from '@mdxeditor/editor';
import {
  $getNodeByKey,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isRootNode,
  $onUpdate,
  BLUR_COMMAND,
  COMMAND_PRIORITY_BEFORE_HIGH,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  FOCUS_COMMAND,
  KEY_ESCAPE_COMMAND,
  type LexicalNode,
  type ParagraphNode,
  type TextNode,
} from 'lexical';

class BlockOption extends MenuOption {
  /** `$put` gives the block its new kind, or puts another in its place, and the caret in it. */
  constructor(key: string, readonly label: string, readonly $put: (block: ParagraphNode) => void) {
    super(key);
  }
}

/** Letters alone: "é" is found by "e", and a capital by its small letter. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Three rows of three cells, as the tool of the bar. */
const emptyTable = (): Parameters<typeof $createTableNode>[0] => ({
  type: 'table',
  children: Array.from({ length: 3 }, () => ({
    type: 'tableRow',
    children: Array.from({ length: 3 }, () => ({ type: 'tableCell', children: [] })),
  })),
});

/** The paragraph of the text that holds nothing but `typed`, the text before the caret. */
function $paragraphHolding(typed: string) {
  const selection = $getSelection();
  const block = $isRangeSelection(selection) ? selection.anchor.getNode().getParent() : null;
  return $isParagraphNode(block) && $isRootNode(block.getParent()) && block.getTextContent() === typed ? block : null;
}

function SlashMenu() {
  const { t } = useTranslation('common');
  const realm = useRealm();
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = React.useState('');
  const [focused, setFocused] = React.useState(true);
  const blockKeyRef = React.useRef('');
  // Escape closed the menu: what is typed next in the block is text.
  const dismissedRef = React.useRef(false);
  // The library places its own box in the page body, a list for a screen reader even when closed:
  // it stays out of the page, and the menu is placed under the block instead.
  const [libraryAnchor] = React.useState(() => document.createElement('div'));

  const blocks = React.useMemo(() => {
    const name = (key: string, values?: Record<string, unknown>) => t(`markdownEditor.mdx.${key}`, values);
    const heading = (level: 1 | 2 | 3) => new BlockOption(`h${level}`, name('toolbar.blockTypes.heading', { level }), (block) => {
      block.replace($createHeadingNode(`h${level}`)).select();
    });
    const list = (type: 'bullet' | 'number' | 'check', label: string) => new BlockOption(type, name(label), () => {
      // The tool of the bar, which acts on the block once it is empty.
      $onUpdate(() => realm.pub(applyListType$, type));
    });
    const editorOf = (key: string, label: string, $create: () => LexicalNode & { select: () => unknown }) => (
      new BlockOption(key, name(label), (block) => {
        const key = block.replace($create()).getKey();
        // Its own editor takes the caret once it is ready, a few turns after it is drawn.
        const enter = (tries: number) => {
          if (!tries || editor.getElementByKey(key)?.contains(document.activeElement)) return;
          editor.update(() => { ($getNodeByKey(key) as ReturnType<typeof $create> | null)?.select(); });
          window.setTimeout(enter, 16, tries - 1);
        };
        window.setTimeout(enter, 0, 12);
      })
    );
    return [
      heading(1),
      heading(2),
      heading(3),
      list('bullet', 'toolbar.bulletedList'),
      list('number', 'toolbar.numberedList'),
      list('check', 'toolbar.checkList'),
      editorOf('table', 'toolbar.table', () => $createTableNode(emptyTable())),
      editorOf('note', 'toolbar.admonition', () => $createDirectiveNode({ type: 'containerDirective', name: 'note', children: [] })),
      editorOf('code', 'toolbar.codeBlock', () => $createCodeBlockNode({ language: realm.getValue(defaultCodeBlockLanguage$) })),
    ];
  }, [editor, realm, t]);
  const options = React.useMemo(() => blocks.filter(({ label }) => plain(label).includes(plain(query))), [blocks, query]);

  React.useEffect(() => {
    const stops = [
      // The block emptied, or the caret in another one: "/" opens the menu again.
      editor.registerUpdateListener(({ editorState }) => {
        if (!dismissedRef.current) return;
        const selection = editorState.read($getSelection);
        if (!$isRangeSelection(selection)) return;
        dismissedRef.current = editorState.read(() => selection.anchor.getNode().getTextContent().startsWith('/'));
      }),
      editor.registerCommand(KEY_ESCAPE_COMMAND, () => {
        dismissedRef.current = true;
        return false;
      }, COMMAND_PRIORITY_BEFORE_HIGH),
      editor.registerCommand(FOCUS_COMMAND, () => {
        setFocused(true);
        return false;
      }, COMMAND_PRIORITY_LOW),
      editor.registerCommand(BLUR_COMMAND, () => {
        setFocused(false);
        return false;
      }, COMMAND_PRIORITY_LOW),
    ];
    return () => stops.forEach((stop) => stop());
  }, [editor]);

  const triggerFn = React.useCallback((typed: string) => {
    const block = typed.startsWith('/') ? $paragraphHolding(typed) : null;
    if (!block || dismissedRef.current) return null;
    blockKeyRef.current = block.getKey();
    return { leadOffset: 0, matchingString: typed.slice(1), replaceableString: typed };
  }, []);

  const onSelectOption = React.useCallback((option: BlockOption, typed: TextNode | null, close: () => void) => {
    const block = typed?.getParent();
    close();
    if (!typed || !$isParagraphNode(block)) return;
    typed.remove();
    option.$put(block);
  }, []);

  return (
    <LexicalTypeaheadMenuPlugin<BlockOption>
      options={options}
      triggerFn={triggerFn}
      onQueryChange={(typed) => setQuery(typed ?? '')}
      onSelectOption={onSelectOption}
      parent={libraryAnchor}
      // Before the other uses of Tab, Enter and Escape in the text.
      commandPriority={COMMAND_PRIORITY_HIGH}
      menuRenderFn={(_anchor, { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }) => {
        const block = editor.getElementByKey(blockKeyRef.current);
        if (!focused || !block || options.length === 0) return null;
        return (
          <Popper
            open
            anchorEl={block}
            placement="bottom-start"
            sx={{ zIndex: (theme) => theme.zIndex.modal + 2 }}
            modifiers={[{ name: 'offset', options: { offset: [0, 4] } }]}
          >
            <Paper elevation={2} sx={{ border: 1, borderColor: 'kanap.border.default', borderRadius: 1, overflow: 'hidden' }}>
              {/* The library knows its list and its choices by these ids: it names them on the text for a screen reader, and scrolls to the choice. */}
              <Box
                component="ul"
                id="typeahead-menu"
                role="listbox"
                aria-label={t('markdownEditor.mdx.toolbar.blockTypeSelect.placeholder')}
                // The text keeps the caret.
                onMouseDown={(event) => event.preventDefault()}
                sx={{ m: 0, p: '4px 0', minWidth: 200, maxHeight: 'min(50vh, 320px)', overflowY: 'auto' }}
              >
                {options.map((option, index) => (
                  <MenuItem
                    key={option.key}
                    ref={option.setRefElement}
                    id={`typeahead-item-${index}`}
                    role="option"
                    tabIndex={-1}
                    selected={index === selectedIndex}
                    aria-selected={index === selectedIndex}
                    onMouseMove={() => setHighlightedIndex(index)}
                    onClick={() => selectOptionAndCleanUp(option)}
                    sx={{ fontSize: 13, minHeight: { xs: 28 }, py: '4px' }}
                  >
                    {option.label}
                  </MenuItem>
                ))}
              </Box>
            </Paper>
          </Popper>
        );
      }}
    />
  );
}

/** "/" typed in an empty paragraph of the text lists the blocks to put in its place. */
export const slashMenuPlugin = realmPlugin({
  init(realm) {
    realm.pub(addComposerChild$, SlashMenu);
  },
});
