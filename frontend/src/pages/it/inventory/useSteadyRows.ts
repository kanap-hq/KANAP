import React from 'react';

export type SteadyRow<T> = { row: T; settled: boolean };

/**
 * The rows of a list Kad empties while the person reads it. A row he settled keeps its place until
 * the list changes (`view`: another page, another sort): nothing moves under the pointer. The rows
 * the person decided (`mine`) leave at once.
 */
export function useSteadyRows<T extends { id: string }>(fresh: T[] | undefined, { hold, view, mine, full }: {
  hold: boolean;
  view: string;
  mine: { has: (id: string) => boolean };
  /** The page is as long as a page can be: a row missing after its last one has only moved to the next. */
  full: boolean;
}): SteadyRow<T>[] {
  const kept = React.useRef<{ view: string; rows: SteadyRow<T>[] }>({ view: '', rows: [] });
  return React.useMemo(() => {
    if (!fresh) return [];
    const next: SteadyRow<T>[] = fresh.map((row) => ({ row, settled: false }));
    const before = kept.current.view === view ? kept.current.rows : [];
    if (hold) {
      const ids = new Set(fresh.map(({ id }) => id));
      const last = full ? before.reduce((found, { row }, index) => (ids.has(row.id) ? index : found), -1) : before.length;
      before.forEach(({ row }, index) => {
        if (index > last || ids.has(row.id) || mine.has(row.id)) return;
        // Back after the row it followed.
        let at = 0;
        for (let previous = index - 1; previous >= 0; previous -= 1) {
          const found = next.findIndex((entry) => entry.row.id === before[previous].row.id);
          if (found >= 0) { at = found + 1; break; }
        }
        next.splice(at, 0, { row, settled: true });
      });
    }
    kept.current = { view, rows: next };
    return next;
  }, [fresh, full, hold, mine, view]);
}
