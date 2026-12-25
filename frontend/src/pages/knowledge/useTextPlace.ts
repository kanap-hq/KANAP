import React from 'react';
import { pageScrollerOf } from '../../components/appScroll';
import { contentOf, nextFrame, type Typing } from './typedKeys';

/** The editor draws its text, then its tables, notes and code blocks: the text is there once its height holds this long. */
const DRAWN_MS = 150;
const MAX_MS = 4000;

type Place = {
  height: number;
  scrollTop: number;
  /** The first block in view, and where: null when the text starts in view. */
  reading: { text: string; index: number; top: number } | null;
  /** The focus was in the text. */
  focused: boolean;
  /** The text was behind another tab. */
  hidden: boolean;
};

const blocksOf = (box: HTMLElement) => Array.from(contentOf(box)?.children ?? []) as HTMLElement[];

function placeIn(box: HTMLElement): Place {
  if (box.hidden) return { height: 0, scrollTop: 0, reading: null, focused: false, hidden: true };
  const scroller = pageScrollerOf(box);
  const viewTop = scroller.getBoundingClientRect().top;
  const blocks = blocksOf(box);
  const first = blocks.findIndex((block) => block.getBoundingClientRect().bottom > viewTop);
  const top = blocks[first]?.getBoundingClientRect().top ?? 0;
  const reading = first > 0 || (first === 0 && top < viewTop) ? { text: blocks[first].textContent ?? '', index: first, top } : null;
  return { height: box.offsetHeight, scrollTop: scroller.scrollTop, reading, focused: box.contains(document.activeElement), hidden: false };
}

/** The nearest to `index` of the blocks that are the same. */
function nearest(blocks: HTMLElement[], index: number, isSame: (block: HTMLElement) => boolean): HTMLElement | undefined {
  return blocks.filter(isSame).reduce<HTMLElement | undefined>((best, block) => (
    best && Math.abs(blocks.indexOf(best) - index) <= Math.abs(blocks.indexOf(block) - index) ? best : block
  ), undefined);
}

/**
 * Keeps the page as it was while the new text is drawn, then what was read where it was. The caret
 * goes back to its place, with what was typed meanwhile (`typing`).
 */
function keepPlace(box: HTMLElement, place: Place, typing: Typing, onDone: () => void): () => void {
  const scroller = pageScrollerOf(box);
  const start = performance.now();
  let steadySince = start;
  let height = 0;
  let scrollTop = 0;
  let stopped = false;
  // Until the text has the focus again, a letter is not a shortcut of the page.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target === box && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();
  };
  const letGo = () => {
    box.removeEventListener('keydown', onKeyDown);
    box.removeAttribute('tabindex');
  };

  // An editor that is not drawn takes no letter: behind another tab, it is drawn out of sight.
  if (place.hidden) Object.assign(box.style, { display: 'block', position: 'fixed', left: '-200vw', width: '100vw' });
  else {
    box.style.minHeight = `${place.height}px`;
    scroller.scrollTop = place.scrollTop;
  }
  scrollTop = scroller.scrollTop;
  if (place.focused) typing.catchKeys();

  const align = () => {
    const { reading } = place;
    if (place.hidden) return;
    const block = reading?.text && nearest(blocksOf(box), reading.index, ({ textContent }) => textContent === reading.text);
    // Scrolled by the person meanwhile, the page is where they want it.
    if (!block || Math.abs(scroller.scrollTop - scrollTop) > 1) return;
    scroller.scrollTop += block.getBoundingClientRect().top - reading.top;
    scrollTop = scroller.scrollTop;
  };
  const showAgain = () => {
    if (place.hidden) Object.assign(box.style, { display: '', position: '', left: '', width: '' });
  };
  /** Once the text is drawn: whether it may be written. */
  const drawn = async (): Promise<boolean> => {
    for (;;) {
      const now = performance.now();
      align();
      const content = contentOf(box);
      const drawnHeight = content?.childElementCount ? content.offsetHeight : -1;
      if (drawnHeight < 0 || drawnHeight !== height) steadySince = now;
      height = drawnHeight;
      const editable = content?.getAttribute('contenteditable');
      if (editable && (now - steadySince >= DRAWN_MS || now - start >= MAX_MS)) return editable === 'true';
      // Letters wait for their text as long as it takes.
      if (now - start >= MAX_MS && !typing.isHeld()) return false;
      await nextFrame();
      if (stopped) return false;
    }
  };
  void (async () => {
    const editable = await drawn();
    if (stopped) return;
    box.style.minHeight = '';
    if (editable) await typing.replay();
    showAgain();
    if (stopped) return;
    if (!editable) {
      // A text that is only read takes no focus: the page keeps it for the person until they go elsewhere.
      if (place.focused && (document.activeElement === document.body || box.contains(document.activeElement))) {
        box.tabIndex = -1;
        box.addEventListener('keydown', onKeyDown);
        box.focus({ preventScroll: true });
        box.addEventListener('blur', letGo, { once: true });
      }
      typing.drop();
    }
    onDone();
  })();
  return () => {
    stopped = true;
    showAgain();
    if (document.activeElement !== box) letGo();
  };
}

/**
 * Another text, or the right to write it, brings another editor in `boxRef` each time `shown`
 * changes: what was being read stays where it was, and so do the focus, the caret and what was
 * typed. `isSafe`: the text on screen is known to be the last one, and nobody else may write it.
 */
export function useTextPlace(boxRef: React.RefObject<HTMLElement>, shown: string, typing: Typing, isSafe: () => boolean) {
  const shownRef = React.useRef(shown);
  const placeRef = React.useRef<Place | null>(null);
  if (shownRef.current !== shown) {
    shownRef.current = shown;
    // The former text is still on screen; one replaced before it was drawn has no place of its own.
    if (boxRef.current) {
      typing.hold();
      if (!boxRef.current.hidden || typing.hasTyped()) placeRef.current ??= placeIn(boxRef.current);
    }
  }
  React.useLayoutEffect(() => (boxRef.current ? typing.watch(boxRef.current, isSafe) : undefined), [boxRef, isSafe, shown, typing]);
  React.useLayoutEffect(() => {
    if (!boxRef.current || !placeRef.current) {
      typing.drop();
      return undefined;
    }
    return keepPlace(boxRef.current, placeRef.current, typing, () => { placeRef.current = null; });
  }, [boxRef, shown, typing]);
  React.useLayoutEffect(() => {
    typing.enter();
    return typing.leave;
  }, [typing]);
}
