import React from 'react';

/** The row in hand. `goTo` moves to a row and brings the focus and the view on it. */
export function useRowCursor() {
  const [current, setCurrent] = React.useState<string | null>(null);
  const focusNext = React.useRef(false);
  const goTo = React.useCallback((key: string | null) => { focusNext.current = key !== null; setCurrent(key); }, []);
  return { current, setCurrent, goTo, focusNext };
}

/** The row in hand among the rows on screen: the one that takes its place when it leaves, the next one, the one before. */
export function useCursorAmong({ current, setCurrent, goTo, focusNext }: ReturnType<typeof useRowCursor>, { rootRef, order, loading }: {
  rootRef: React.RefObject<HTMLElement | null>;
  order: readonly string[];
  loading: boolean;
}) {
  const place = React.useRef(0);
  React.useEffect(() => {
    if (current === null) return;
    const at = order.indexOf(current);
    if (at >= 0) place.current = at;
    else if (order.length > 0 && !loading) setCurrent(order[Math.min(place.current, order.length - 1)]);
  }, [current, loading, order, setCurrent]);

  React.useEffect(() => {
    if (!focusNext.current || current === null) return;
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(current)}"]`);
    if (!row) return;
    focusNext.current = false;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: 'nearest' });
  }, [current, focusNext, order, rootRef]);

  return {
    move: (step: 1 | -1) => {
      if (order.length === 0) return;
      const at = current === null ? -1 : order.indexOf(current);
      goTo(order[at < 0 ? 0 : Math.max(0, Math.min(order.length - 1, at + step))]);
    },
    /** These rows leave: the hand goes to the next one that stays. */
    leave: (keys: ReadonlySet<string>) => {
      if (current === null || !keys.has(current)) return;
      const at = order.indexOf(current);
      goTo(order.slice(at + 1).find((key) => !keys.has(key)) ?? order.slice(0, at).reverse().find((key) => !keys.has(key)) ?? null);
    },
  };
}
