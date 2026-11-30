import { useCallback, useEffect, useRef } from 'react';
import type { GridApi } from 'ag-grid-community';

/** What the page gave the grid for one image: the grid has drawn it once AG Grid shows these very options. */
export type OperationGridTarget = {
  key: string;
  rowData: unknown;
  columnDefs: unknown;
  pinnedBottomRowData: unknown;
  /** The grid's width the columns were sized for, as AG Grid last reported it (`null`: not yet). */
  width: number | null;
};

/** The attribute each cell's rendering sets to the key of the image it drew (`OperationGrid`). */
export const OPERATION_DRAW_MARK = 'data-operation-draw';

/** A row's position in the page, as AG Grid sets it: a translation, or a top. */
function rowTopInPage(row: HTMLElement): number | null {
  const moved = /translateY\((-?[\d.]+)px\)/.exec(row.style.transform);
  if (moved) return Number.parseFloat(moved[1]);
  return row.style.top ? Number.parseFloat(row.style.top) : null;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set([...a, ...b]).size === new Set(a).size;

/** A cell's padding and borders, as AG Grid adds them to its content's height (`CellCtrl.setupAutoHeight`). */
function cellExtraHeight(cell: HTMLElement): number {
  const style = getComputedStyle(cell);
  const px = (value: string) => Number.parseFloat(value) || 0;
  return px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth);
}

/**
 * Whether AG Grid shows `target`, and has nothing left to do on it:
 * - its options: the very lines, columns and totals of the image, sized for the grid's width as it is now
 *   (a width AG Grid has not reported yet would size the columns again);
 * - its columns in the page: each row and the titles hold the cells of the columns shown, those of the
 *   image, under their titles, and no other;
 * - its cells: every cell in the page carries the mark of the image, set by its own rendering, so a row
 *   kept from the former image counts only once its cells are drawn again;
 * - its rows: every line in the page, at its place, each as tall as its tallest cell that sizes it (the
 *   height AG Grid would give it, read now from the page), each starting where the one above ends, and no
 *   drawing of rows or cells still queued by AG Grid.
 * AG Grid sets a row's height from its cells after it drew them, then moves the rows below in a later pass:
 * until all is done, the rows on screen are not yet those of the image.
 */
export function operationGridShows(api: GridApi, root: HTMLElement, target: OperationGridTarget): boolean {
  if (api.isDestroyed()) return false;
  if (api.getGridOption('rowData') !== target.rowData) return false;
  if (api.getGridOption('columnDefs') !== target.columnDefs) return false;
  if ((api.getGridOption('pinnedBottomRowData') ?? null) !== (target.pinnedBottomRowData ?? null)) return false;
  if (!api.isAnimationFrameQueueEmpty()) return false;
  // AG Grid reports its width through the browser's resize observer: without one, it never does.
  const host = root.querySelector<HTMLElement>('.ag-root-wrapper');
  if (!host) return false;
  if (typeof ResizeObserver !== 'undefined' && host.clientWidth !== target.width) return false;
  // The columns of the image, and in the page the cells and titles of those in view.
  const leafIds = (defs: unknown): string[] => (defs as Array<{ children?: unknown; colId?: string; field?: string }>)
    .flatMap((def) => (def.children ? leafIds(def.children) : [String(def.colId ?? def.field)]));
  const shownIds = api.getAllDisplayedColumns().map((column) => column.getColId());
  if (!sameSet(shownIds, leafIds(target.columnDefs))) return false;
  const inView = api.getAllDisplayedVirtualColumns();
  const inViewIds = inView.map((column) => column.getColId());
  const titles = [...root.querySelectorAll<HTMLElement>('.ag-header-cell[col-id]')];
  if (!sameSet(titles.map((title) => title.getAttribute('col-id')!), inViewIds)) return false;
  for (const column of inView) {
    const title = titles.find((one) => one.getAttribute('col-id') === column.getColId());
    const text = title?.querySelector('.ag-header-cell-text')?.textContent ?? '';
    if (text !== api.getDisplayNameForColumn(column, 'header')) return false;
  }
  const groups = new Set<string>();
  for (const column of inView) {
    const group = column.getParent();
    if (group && !group.isPadding()) groups.add(api.getDisplayNameForColumnGroup(group, 'header'));
  }
  const groupTitles = [...root.querySelectorAll('.ag-header-group-cell .ag-header-group-text')]
    .map((title) => title.textContent ?? '').filter((text) => text !== '');
  if (!sameSet(groupTitles, [...groups])) return false;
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
  // Each row (its parts in every container: the pinned name, the centre) against its cells that size it,
  // the cells of the columns in view, each drawn for the image.
  const least = api.getSizesForCurrentTheme().rowHeight;
  const rows = new Map<string, { height: number; needed: number; cells: string[] }>();
  for (const row of root.querySelectorAll<HTMLElement>('.ag-row[row-index]')) {
    const bottom = !!row.closest('.ag-floating-bottom');
    const index = Number(row.getAttribute('row-index'));
    if (!bottom) {
      const node = api.getDisplayedRowAtIndex(index);
      if (!node || rowTopInPage(row) !== node.rowTop) return false;
    }
    const id = `${bottom ? 'bottom' : 'body'}:${index}`;
    const entry = rows.get(id) ?? { height: Number.parseFloat(row.style.height), needed: 0, cells: [] };
    for (const cell of row.querySelectorAll<HTMLElement>('.ag-cell[col-id]')) {
      if (cell.querySelector(`[${OPERATION_DRAW_MARK}]`)?.getAttribute(OPERATION_DRAW_MARK) !== target.key) return false;
      entry.cells.push(cell.getAttribute('col-id')!);
    }
    for (const cell of row.querySelectorAll<HTMLElement>('.ag-cell-auto-height')) {
      const wrapper = cell.querySelector<HTMLElement>(':scope > .ag-cell-wrapper');
      if (wrapper) entry.needed = Math.max(entry.needed, wrapper.offsetHeight + cellExtraHeight(cell));
    }
    rows.set(id, entry);
  }
  for (const { height, needed, cells } of rows.values()) {
    if (!sameSet(cells, inViewIds)) return false;
    if (needed > 0 && height !== Math.max(needed, least)) return false;
  }
  return true;
}

/**
 * Says `onDrawn(key)` once the grid shows the image of `key`, its rows laid out (`operationGridShows`).
 * Looked at after each of AG Grid's events (they come after the work that raised them), each change of
 * the grid's page, after each frame in which AG Grid still had rows or cells to draw, and as soon as the
 * image is given: an image whose lines the grid already holds is drawn at once. An image given meanwhile
 * replaces the one awaited, so the lines of a former image never say the new one drawn. Nothing waits on a
 * clock.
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
  const frameRef = useRef<number | null>(null);

  const look = useCallback(() => {
    const image = awaited.current;
    if (!image || !api || !root) return;
    const shows = operationGridShows(api, root, image);
    // What reading the grid changed in its page (AG Grid measures its theme there) is no change of the grid.
    observerRef.current?.takeRecords();
    if (!shows) {
      // AG Grid still has rows or cells to draw in its next frames, and the last of them may change
      // nothing in the page: look again after the frame that does them.
      if (!api.isDestroyed() && !api.isAnimationFrameQueueEmpty() && frameRef.current === null) {
        frameRef.current = requestAnimationFrame(() => { frameRef.current = null; look(); });
      }
      return;
    }
    awaited.current = null;
    said.current = image.key;
    onDrawnRef.current?.(image.key);
  }, [api, root]);

  // After AG Grid's own effect, which hands it the new options (a child's effects run first).
  useEffect(() => {
    awaited.current = target && target.key !== said.current ? target : null;
    look();
  }, [target?.key, target?.rowData, target?.columnDefs, target?.pinnedBottomRowData, target?.width, look]);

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
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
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
