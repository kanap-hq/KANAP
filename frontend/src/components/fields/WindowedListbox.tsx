import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useForkRef } from '@mui/material/utils';

/** Height of one option row in a windowed list: fixed, so a long list draws only the rows in view. */
export const WINDOW_ROW_HEIGHT = 32;
/** From this many rows the list draws a window of rows instead of every row. */
export const WINDOW_FROM = 100;
/** Rows drawn above and below the visible ones: more than a PageUp or PageDown step (5). */
const OVERSCAN = 12;
/** Visible height assumed before the list is measured (the list box is at most 40% of the viewport). */
const VIEWPORT = 800;

/**
 * The index (in the listed options) of the option the keyboard or the pointer highlights. Only the
 * list reads it: a move of the highlight redraws the drawn rows, not the field and its thousands
 * of options (a state of the field would cost a full render of every option on each arrow key).
 */
export type HighlightStore = {
  get: () => number | null;
  set: (index: number | null) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createHighlightStore(): HighlightStore {
  let current: number | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (index) => {
      if (index === current) return;
      current = index;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * What the windowed list knows of its rows besides their count. Each item of the list is one
 * option row of `WINDOW_ROW_HEIGHT`, with fixed-height decorations around it (a separator, a group
 * header): `before(i)` and `after(i)` give their heights in pixels, so the spacers hold the exact
 * height of the rows left out. `pinned()` gives how many items stay drawn at the head and at the
 * tail of the list: up to the first and from the last row the keyboard may reach, since the
 * autocomplete passes over a row that is not drawn as over an inactive one (Home, End).
 */
export type WindowedListLayout = {
  highlight: HighlightStore;
  before?: (index: number) => number;
  after?: (index: number) => number;
  pinned?: () => { head: number; tail: number };
};

const noLayout: WindowedListLayout = { highlight: createHighlightStore() };
export const WindowedListContext = createContext<WindowedListLayout>(noLayout);

/** The first item whose bottom is below `y` (`tops` holds each item's top, then the total height). */
function itemAt(tops: number[], y: number): number {
  let low = 0;
  let high = tops.length - 2;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (tops[mid + 1] <= y) low = mid + 1;
    else high = mid;
  }
  return Math.max(0, low);
}

/** Sorted ranges of drawn items, overlapping ones merged. */
function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  ranges
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0])
    .forEach(([from, to]) => {
      const previous = out[out.length - 1];
      if (previous && from <= previous[1]) previous[1] = Math.max(previous[1], to);
      else out.push([from, to]);
    });
  return out;
}

/**
 * A list box that, past `WINDOW_FROM` items, draws only the items in view (and a few around them)
 * between spacers holding the height of the others, plus the items at the head and the tail the
 * keyboard reaches with Home and End. The autocomplete only moves its highlight to a drawn option,
 * so the window follows the highlight: when it leaves the visible rows, the list scrolls to it at
 * once, and the next rows the arrow keys reach are drawn.
 */
const WindowedListbox = React.forwardRef<HTMLUListElement, React.HTMLAttributes<HTMLElement>>(function WindowedListbox(props, ref) {
  const { children, onScroll, ...other } = props;
  // The same items while only the highlight or the scroll moves: React then skips the items already drawn.
  const items = useMemo(() => React.Children.toArray(children), [children]);
  const listRef = useRef<HTMLUListElement | null>(null);
  const handleRef = useForkRef(ref, listRef);
  const { highlight, before, after, pinned } = useContext(WindowedListContext);
  const highlighted = useSyncExternalStore(highlight.subscribe, highlight.get, highlight.get);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(VIEWPORT);
  // The list's own top padding: the rows start below it, in the scrolled box.
  const [padding, setPadding] = useState(0);
  const count = items.length;
  const windowed = count > WINDOW_FROM;

  // Each item's top, then the height of the whole list: again whenever the rows change (a search,
  // a tick that moves a separator), since the decorations around them may change too.
  const tops = useMemo(() => {
    const out = new Array<number>(count + 1);
    let y = 0;
    for (let i = 0; i < count; i += 1) {
      out[i] = y;
      y += (before?.(i) ?? 0) + WINDOW_ROW_HEIGHT + (after?.(i) ?? 0);
    }
    out[count] = y;
    return out;
  }, [items, before, after]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = tops[count];

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const height = list.clientHeight;
    if (height && height !== viewport) setViewport(height);
    const top = parseFloat(getComputedStyle(list).paddingTop) || 0;
    if (top !== padding) setPadding(top);
  });

  // The highlight left the visible rows (arrow keys, Home, End, PageDown): scroll to it now.
  useLayoutEffect(() => {
    if (!windowed || highlighted == null || highlighted < 0 || highlighted >= count) return;
    const rowTop = padding + tops[highlighted] + (before?.(highlighted) ?? 0);
    let next = scrollTop;
    if (rowTop < scrollTop) next = rowTop;
    else if (rowTop + WINDOW_ROW_HEIGHT > scrollTop + viewport) next = rowTop + WINDOW_ROW_HEIGHT - viewport;
    if (next !== scrollTop) {
      if (listRef.current) listRef.current.scrollTop = next;
      setScrollTop(next);
    }
    // Only when the highlight moves: a scroll by the wheel keeps its place.
  }, [highlighted]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!windowed) {
    return (
      <ul {...other} ref={handleRef} onScroll={onScroll}>
        {items}
      </ul>
    );
  }

  // A search shortens the list: never start the window past its end.
  const top = Math.max(0, Math.min(scrollTop - padding, total - viewport));
  const first = Math.max(0, itemAt(tops, top) - OVERSCAN);
  const last = Math.min(count, itemAt(tops, top + viewport) + 1 + OVERSCAN);
  const pins = pinned?.() ?? { head: 1, tail: 1 };
  const ranges = mergeRanges([
    [0, Math.min(count, Math.max(1, pins.head))],
    [first, last],
    [Math.max(0, count - Math.max(1, pins.tail)), count],
  ]);
  const drawn: React.ReactNode[] = [];
  let end = 0;
  ranges.forEach(([from, to]) => {
    if (tops[from] > tops[end]) drawn.push(<li key={`gap-${end}`} aria-hidden style={{ height: tops[from] - tops[end] }} />);
    drawn.push(...items.slice(from, to));
    end = to;
  });
  return (
    <ul
      {...other}
      ref={handleRef}
      onScroll={(event) => {
        setScrollTop(event.currentTarget.scrollTop);
        onScroll?.(event);
      }}
    >
      {drawn}
    </ul>
  );
});

export default WindowedListbox;
