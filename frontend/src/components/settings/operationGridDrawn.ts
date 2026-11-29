import { useCallback, useEffect, useRef } from 'react';
import type { GridApi } from 'ag-grid-community';

/** What the page gave the grid for one image: the grid has drawn it once AG Grid shows these very options. */
export type OperationGridTarget = {
  key: string;
  rowData: unknown;
  columnDefs: unknown;
  pinnedBottomRowData: unknown;
};

/** A cell's padding and borders, as AG Grid adds them to its content's height (`CellCtrl.setupAutoHeight`). */
function cellExtraHeight(cell: HTMLElement): number {
  const style = getComputedStyle(cell);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth);
}

/**
 * Whether AG Grid shows `target`, its rows laid out: the grid holds the very lines, columns and totals of
 * the image, every line is in the page, each row is as tall as its tallest cell that sizes it (the height
 * AG Grid would give it, read now from the page), and each row starts where the one above it ends. AG Grid
 * sets a row's height from its cells after it drew them, then moves the rows below in a later pass: until
 * both are done, the rows on screen are not yet those of the image.
 */
export function operationGridShows(api: GridApi, root: HTMLElement, target: OperationGridTarget): boolean {
  if (api.isDestroyed()) return false;
  if (api.getGridOption('rowData') !== target.rowData) return false;
  if (api.getGridOption('columnDefs') !== target.columnDefs) return false;
  if ((api.getGridOption('pinnedBottomRowData') ?? null) !== (target.pinnedBottomRowData ?? null)) return false;
  const displayed = api.getDisplayedRowCount();
  const rendered = api.getRenderedNodes();
  // A grid as tall as its lines draws every one of them; a narrow one, those in view.
  if (api.getGridOption('domLayout') === 'autoHeight' && rendered.length !== displayed) return false;
  let next: number | null = null;
  for (let index = 0; index < displayed; index += 1) {
    const node = api.getDisplayedRowAtIndex(index);
    if (!node || node.rowTop == null || node.rowHeight == null) return false;
    if (next !== null && node.rowTop !== next) return false;
    next = node.rowTop + node.rowHeight;
  }
  // In the page, the lines of the image and no other: a line of the former image still there would show
  // beside them.
  const body = root.querySelector('.ag-center-cols-container');
  if (!body || body.querySelectorAll('.ag-row').length !== rendered.length) return false;
  for (const node of rendered) {
    if (!body.querySelector(`.ag-row[row-index="${node.rowIndex}"]`)) return false;
  }
  // Each row (its parts in every container: the pinned name, the centre) against its cells that size it.
  const least = api.getSizesForCurrentTheme().rowHeight;
  const rows = new Map<string, { height: number; needed: number }>();
  for (const row of root.querySelectorAll<HTMLElement>('.ag-row[row-index]')) {
    const id = `${row.closest('.ag-floating-bottom') ? 'bottom' : 'body'}:${row.getAttribute('row-index')}`;
    const entry = rows.get(id) ?? { height: Number.parseFloat(row.style.height), needed: 0 };
    for (const cell of row.querySelectorAll<HTMLElement>('.ag-cell-auto-height')) {
      const wrapper = cell.querySelector<HTMLElement>(':scope > .ag-cell-wrapper');
      if (wrapper) entry.needed = Math.max(entry.needed, wrapper.offsetHeight + cellExtraHeight(cell));
    }
    rows.set(id, entry);
  }
  for (const { height, needed } of rows.values()) {
    if (needed > 0 && height !== Math.max(needed, least)) return false;
  }
  return true;
}

/**
 * Says `onDrawn(key)` once the grid shows the image of `key`, its rows laid out (`operationGridShows`).
 * Looked at after each of AG Grid's events (they come after the work that raised them) and each change of
 * the grid's page, and as soon as the image is given: an image whose lines the grid already holds is drawn
 * at once. An image given meanwhile replaces the one awaited, so the lines of a former image never say the
 * new one drawn. Nothing waits on a clock.
 */
export function useOperationGridDrawn({ api, root, target, onDrawn }: {
  api: GridApi | null;
  root: HTMLElement | null;
  target: OperationGridTarget | null;
  onDrawn?: (key: string) => void;
}): void {
  const awaited = useRef<OperationGridTarget | null>(null);
  const said = useRef<string | null>(null);
  const onDrawnRef = useRef(onDrawn);
  onDrawnRef.current = onDrawn;
  const observerRef = useRef<MutationObserver | null>(null);

  const look = useCallback(() => {
    const image = awaited.current;
    if (!image || !api || !root) return;
    const shows = operationGridShows(api, root, image);
    // What reading the grid changed in its page (AG Grid measures its theme there) is no change of the grid.
    observerRef.current?.takeRecords();
    if (!shows) return;
    awaited.current = null;
    said.current = image.key;
    onDrawnRef.current?.(image.key);
  }, [api, root]);

  // After AG Grid's own effect, which hands it the new options (a child's effects run first).
  useEffect(() => {
    awaited.current = target && target.key !== said.current ? target : null;
    look();
  }, [target?.key, target?.rowData, target?.columnDefs, target?.pinnedBottomRowData, look]);

  useEffect(() => {
    if (!api || !root) return undefined;
    const listener = () => look();
    api.addGlobalListener(listener);
    const observer = new MutationObserver(listener);
    observerRef.current = observer;
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    // What happened before the grid could be watched.
    look();
    return () => {
      observer.disconnect();
      observerRef.current = null;
      if (!api.isDestroyed()) api.removeGlobalListener(listener);
    };
  }, [api, root, look]);
}

const imageKeys = new WeakMap<object, string>();
let lastImageKey = 0;

/** A key for one image of a page, the same for as long as the page holds that very image. */
export function operationImageKey(image: object | null | undefined): string | undefined {
  if (!image) return undefined;
  let key = imageKeys.get(image);
  if (!key) {
    lastImageKey += 1;
    key = `image-${lastImageKey}`;
    imageKeys.set(image, key);
  }
  return key;
}
