import React from 'react';
import { pageScrollerOf } from '../../components/appScroll';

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
  /** What was before and after the caret in its block; the start of the block being read without one. */
  caret: { index: number; before: string; after: string } | null;
};

const contentOf = (box: HTMLElement) => box.querySelector<HTMLElement>('.kanap-mdx-content');
const blocksOf = (box: HTMLElement) => Array.from(contentOf(box)?.children ?? []) as HTMLElement[];
/** The texts of a block a person types in, without its tools. */
function typedNodes(block: HTMLElement): Text[] {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest('[contenteditable]')?.getAttribute('contenteditable') === 'true') nodes.push(node);
  }
  return nodes;
}

const typedText = (nodes: Text[]) => nodes.map(({ data }) => data).join('');

function caretIn(block: HTMLElement, node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  const nodes = typedNodes(block);
  const before = typedText(nodes.filter((text) => text !== node && range.comparePoint(text, 0) < 0))
    + (node instanceof Text ? node.data.slice(0, offset) : '');
  return { before, after: typedText(nodes).slice(before.length) };
}

/** Where the caret was, in a block with this text, the letters just typed there taken back or not; -1 when it is not the same place. */
function sameOffset(text: string, { before, after }: { before: string; after: string }): number {
  let at = 0;
  while (at < before.length && text[at] === before[at]) at += 1;
  return text.slice(at) === after ? at : -1;
}

function placeIn(box: HTMLElement): Place | null {
  if (box.hidden) return null;
  const scroller = pageScrollerOf(box);
  const viewTop = scroller.getBoundingClientRect().top;
  const blocks = blocksOf(box);
  const first = blocks.findIndex((block) => block.getBoundingClientRect().bottom > viewTop);
  const top = blocks[first]?.getBoundingClientRect().top ?? 0;
  const reading = first > 0 || (first === 0 && top < viewTop) ? { text: blocks[first].textContent ?? '', index: first, top } : null;
  const { focusNode, focusOffset } = document.getSelection() ?? { focusNode: null, focusOffset: 0 };
  const at = focusNode ? blocks.findIndex((block) => block.contains(focusNode)) : -1;
  return {
    height: box.offsetHeight,
    scrollTop: scroller.scrollTop,
    reading,
    focused: box.contains(document.activeElement),
    caret: focusNode && at >= 0
      ? { index: at, ...caretIn(blocks[at], focusNode, focusOffset) }
      : reading && { index: reading.index, before: '', after: '' },
  };
}

/** The nearest to `index` of the blocks that are the same. */
function nearest(blocks: HTMLElement[], index: number, isSame: (block: HTMLElement) => boolean): HTMLElement | undefined {
  return blocks.filter(isSame).reduce<HTMLElement | undefined>((best, block) => (
    best && Math.abs(blocks.indexOf(best) - index) <= Math.abs(blocks.indexOf(block) - index) ? best : block
  ), undefined);
}

/**
 * Puts the caret back where it was; once the text is `drawn`, at the start of the nearest block when
 * that place is gone. True once it is there.
 */
function putCaret(box: HTMLElement, caret: Place['caret'], drawn: boolean): boolean {
  const content = contentOf(box);
  const blocks = blocksOf(box);
  if (content?.getAttribute('contenteditable') !== 'true' || blocks.length === 0) return false;
  const { index, ...place } = caret ?? { index: 0, before: '', after: '' };
  const known = place.before || place.after
    ? nearest(blocks, index, (candidate) => sameOffset(typedText(typedNodes(candidate)), place) >= 0)
    : undefined;
  if (!known && !drawn) return false;
  const block = known ?? blocks[Math.min(index, blocks.length - 1)];
  const nodes = typedNodes(block);
  const text = typedText(nodes);
  let offset = known ? sameOffset(text, place) : 0;
  if (!known && text.startsWith(place.before)) offset = place.before.length;
  const node = nodes.find(({ data }) => {
    if (offset <= data.length) return true;
    offset -= data.length;
    return false;
  });
  if (!node) offset = 0;
  const editable = node?.parentElement?.closest<HTMLElement>('[contenteditable="true"]') ?? content;
  const selection = document.getSelection();
  if (editable === document.activeElement && selection?.focusNode === (node ?? block) && selection.focusOffset === offset) return true;
  // A cell, once it has the focus, moves the caret in its turn: it is put back at the next one.
  editable.focus({ preventScroll: true });
  selection?.collapse(node ?? block, offset);
  return false;
}

/** Keeps the page as it was while the new text is drawn, then what was read and the caret where they were. */
function keepPlace(box: HTMLElement, place: Place, onDone: () => void): () => void {
  const scroller = pageScrollerOf(box);
  const start = performance.now();
  let steadySince = start;
  let height = 0;
  let scrollTop = 0;
  let frame = 0;
  let caretIsTheirs = !place.focused;
  // The person goes on: the caret is theirs again.
  const onPerson = (event: Event) => {
    if (event.type === 'pointerdown' || event.target !== box) caretIsTheirs = true;
  };
  // Until the text has the focus again, a letter is not a shortcut of the page.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target === box && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();
  };
  const letGo = () => {
    box.removeEventListener('keydown', onKeyDown);
    box.removeAttribute('tabindex');
  };

  box.style.minHeight = `${place.height}px`;
  scroller.scrollTop = place.scrollTop;
  scrollTop = scroller.scrollTop;
  if (place.focused) {
    box.tabIndex = -1;
    box.addEventListener('keydown', onKeyDown);
    box.focus({ preventScroll: true });
  }

  const align = () => {
    const { reading } = place;
    const block = reading?.text && nearest(blocksOf(box), reading.index, ({ textContent }) => textContent === reading.text);
    // Scrolled by the person meanwhile, the page is where they want it.
    if (!block || Math.abs(scroller.scrollTop - scrollTop) > 1) return;
    scroller.scrollTop += block.getBoundingClientRect().top - reading.top;
    scrollTop = scroller.scrollTop;
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('keydown', onPerson, true);
    document.removeEventListener('pointerdown', onPerson, true);
  };
  const follow = () => {
    const now = performance.now();
    align();
    const content = contentOf(box);
    const drawnHeight = content?.childElementCount ? content.offsetHeight : -1;
    if (drawnHeight < 0 || drawnHeight !== height) steadySince = now;
    height = drawnHeight;
    const drawn = now - steadySince >= DRAWN_MS;
    const placed = caretIsTheirs || putCaret(box, place.caret, drawn) || content?.getAttribute('contenteditable') === 'false';
    if (!(drawn && placed) && now - start < MAX_MS) {
      frame = requestAnimationFrame(follow);
      return;
    }
    stop();
    box.style.minHeight = '';
    // A text that is only read takes no focus: the page keeps it for the person until they go elsewhere.
    if (document.activeElement === box) box.addEventListener('blur', letGo, { once: true });
    else letGo();
    onDone();
  };
  document.addEventListener('keydown', onPerson, true);
  document.addEventListener('pointerdown', onPerson, true);
  follow();
  return () => {
    stop();
    box.removeEventListener('keydown', onKeyDown);
  };
}

/**
 * Another text, or the right to write it, brings another editor in `boxRef` each time `shown`
 * changes: what was being read stays where it was, and so do the focus and the caret.
 */
export function useTextPlace(boxRef: React.RefObject<HTMLElement>, shown: string) {
  const shownRef = React.useRef(shown);
  const placeRef = React.useRef<Place | null>(null);
  if (shownRef.current !== shown) {
    shownRef.current = shown;
    // The former text is still on screen; one replaced before it was drawn has no place of its own.
    if (boxRef.current) placeRef.current ??= placeIn(boxRef.current);
  }
  React.useLayoutEffect(() => {
    if (!boxRef.current || !placeRef.current) return undefined;
    return keepPlace(boxRef.current, placeRef.current, () => { placeRef.current = null; });
  }, [boxRef, shown]);
}
