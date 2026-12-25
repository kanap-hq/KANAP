import React from 'react';
import { createPortal } from 'react-dom';
import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $isHeadingNode } from '@lexical/rich-text';
import { addComposerChild$, realmPlugin, useCellValue, viewMode$ } from '@mdxeditor/editor';
import { $getRoot, type EditorState } from 'lexical';
import { pageScrollerOf } from './appScroll';
import { textViewTop } from './markdownEditorPage';

/** The outline follows the typing at this pace. */
const FOLLOW_MS = 250;
/** Room above the title the page is brought to. */
const TITLE_GAP = 16;
const MAX_LEVEL = 3;

type Title = { key: string; level: number; text: string };

function titlesOf(state: EditorState): Title[] {
  return state.read(() => $getRoot().getChildren().flatMap((node) => {
    if (!$isHeadingNode(node)) return [];
    const level = Number(node.getTag().slice(1));
    const text = node.getTextContent().trim();
    return text && level <= MAX_LEVEL ? [{ key: node.getKey(), level, text }] : [];
  }));
}

const sameTitles = (a: Title[], b: Title[]) => (
  a.length === b.length && a.every(({ key, level, text }, i) => key === b[i].key && level === b[i].level && text === b[i].text)
);

/** The titles of the text, read from the nodes the editor holds: its Markdown is not read for them. */
function useTitles(): Title[] {
  const [editor] = useLexicalComposerContext();
  const [titles, setTitles] = React.useState<Title[]>([]);
  React.useEffect(() => {
    let timer: number | undefined;
    const read = () => {
      timer = undefined;
      const next = titlesOf(editor.getEditorState());
      setTitles((shown) => (sameTitles(shown, next) ? shown : next));
    };
    read();
    const stop = editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size || dirtyLeaves.size) timer ??= window.setTimeout(read, FOLLOW_MS);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [editor]);
  return titles;
}

function Outline({ titles, frame }: { titles: Title[]; frame: HTMLElement }) {
  const { t } = useTranslation('common');
  const [editor] = useLexicalComposerContext();
  const [current, setCurrent] = React.useState<string | null>(null);
  const navRef = React.useRef<HTMLElement>(null);
  // The title gone to last: near the end of the page it cannot come up to the top.
  const chosenRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    let next = 0;
    const follow = () => {
      next = 0;
      const nav = navRef.current;
      // Drawn on a wide page only.
      if (!nav?.offsetParent) return;
      const scroller = pageScrollerOf(frame);
      const topOf = (key: string) => editor.getElementByKey(key)?.getBoundingClientRect().top ?? Infinity;
      const line = textViewTop(frame, scroller) + TITLE_GAP + 8;
      let reading: string | null = null;
      for (const { key } of titles) {
        if (topOf(key) > line) break;
        reading = key;
      }
      const atEnd = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      if (atEnd) {
        const chosen = chosenRef.current;
        reading = chosen && topOf(chosen) > line && topOf(chosen) < window.innerHeight ? chosen : titles[titles.length - 1].key;
      }
      setCurrent(reading);
    };
    const onScroll = () => { next ||= requestAnimationFrame(follow); };
    follow();
    // The page's scroller is not the same on a wide and on a narrow screen.
    const options = { capture: true, passive: true };
    document.addEventListener('scroll', onScroll, options);
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(next);
      document.removeEventListener('scroll', onScroll, options);
      window.removeEventListener('resize', onScroll);
    };
  }, [editor, frame, titles]);

  // A long outline follows the reading: it has no scroll bar of its own.
  React.useEffect(() => {
    const nav = navRef.current;
    const entry = nav?.querySelector<HTMLElement>('[aria-current]');
    if (!nav || !entry) return;
    nav.scrollTop = Math.min(Math.max(nav.scrollTop, entry.offsetTop + entry.offsetHeight - nav.clientHeight + 24), entry.offsetTop - 24);
  }, [current]);

  const goTo = (key: string) => {
    const title = editor.getElementByKey(key);
    if (!title) return;
    const scroller = pageScrollerOf(frame);
    chosenRef.current = key;
    scroller.scrollTop += title.getBoundingClientRect().top - textViewTop(frame, scroller) - TITLE_GAP;
  };

  // One stop for Tab, then the arrows.
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const entries = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button'));
    const at = entries.indexOf(event.target as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: entries.length - 1 }[event.key];
    if (at < 0 || next === undefined) return;
    event.preventDefault();
    entries[next]?.focus();
  };

  const topLevel = Math.min(...titles.map(({ level }) => level));
  const stop = titles.some(({ key }) => key === current) ? current : titles[0].key;
  return (
    <Box
      component="nav"
      ref={navRef}
      aria-labelledby="document-outline"
      onKeyDown={onKeyDown}
      sx={{
        display: 'none',
        // 184 + 24 beside a sheet that keeps 598 of text, its margins (96) and its border (2): the
        // width left on a screen of 1280 with the properties open.
        '@container (min-width: 904px)': { display: 'block' },
        width: 184,
        mr: '24px',
        position: 'sticky',
        top: 'var(--page-sticky-top, 0px)',
        maxHeight: 'calc(100dvh - 120px)',
        pt: '12px',
        pb: '12px',
        overflowY: 'auto',
        scrollbarWidth: 'none',
        '&::-webkit-scrollbar': { display: 'none' },
      }}
    >
      <Box id="document-outline" sx={{ fontSize: 11, color: 'kanap.text.tertiary', pl: '10px', mb: '6px' }}>
        {t('markdownEditor.outline')}
      </Box>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {titles.map(({ key, level, text }) => (
          <li key={key}>
            <Box
              component="button"
              type="button"
              tabIndex={key === stop ? 0 : -1}
              aria-current={key === current ? 'location' : undefined}
              onClick={() => goTo(key)}
              sx={{
                display: 'block',
                width: '100%',
                border: 0,
                borderLeft: '2px solid',
                borderColor: key === current ? 'kanap.teal' : 'transparent',
                bgcolor: 'transparent',
                font: 'inherit',
                fontSize: 12.5,
                lineHeight: 1.4,
                fontWeight: key === current ? 500 : 400,
                color: key === current ? 'kanap.text.primary' : 'kanap.text.secondary',
                textAlign: 'left',
                overflowWrap: 'anywhere',
                py: '4px',
                pr: '4px',
                cursor: 'pointer',
                '&:hover': { color: 'kanap.text.primary' },
                '&:focus-visible': { outline: '2px solid', outlineColor: 'kanap.teal', outlineOffset: -2, borderRadius: '4px' },
              }}
              style={{ paddingLeft: 8 + (level - topLevel) * 12 }}
            >
              {text}
            </Box>
          </li>
        ))}
      </Box>
    </Box>
  );
}

/** The outline of the text beside it, from two titles on. The source of the text has none. */
export const outlinePlugin = realmPlugin<{ slotRef: React.RefObject<HTMLElement> }>({
  init(realm, params) {
    realm.pub(addComposerChild$, function OutlineSlot() {
      const titles = useTitles();
      const richText = useCellValue(viewMode$) === 'rich-text';
      const slot = params?.slotRef.current;
      if (!slot?.parentElement || !richText || titles.length < 2) return null;
      return createPortal(<Outline titles={titles} frame={slot.parentElement} />, slot);
    });
  },
});
