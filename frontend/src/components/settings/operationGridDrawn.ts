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
  /**
   * The layout the grid draws the image in (AG Grid's `domLayout`). The same image in another layout (the
   * page narrower or wider) is drawn again, and said drawn again.
   */
  layout?: 'normal' | 'autoHeight';
  /**
   * Which of the image's lines the grid shows (an effect's tab, say): the same image with other lines is
   * drawn again, and said drawn again.
   */
  lines?: string;
};

/** What one drawing is: an image, in its layout, with the lines shown. */
const drawing = (target: OperationGridTarget) => `${target.key}\u0001${target.layout ?? ''}\u0001${target.lines ?? ''}`;

/**
 * How long after an image was given a wait that has not ended stops: the image is said drawn anyway, and the
 * console says why (never in production).
 */
export const OPERATION_DRAW_DIAGNOSIS_MS = 5000;

/** The attribute each cell's rendering sets to the key of the image it drew (`OperationGrid`). */
export const OPERATION_DRAW_MARK = 'data-operation-draw';

/** A row's position in the page, as AG Grid sets it: a translation, or a top. */
function rowTopInPage(row: HTMLElement): number | null {
  const moved = /translateY\((-?[\d.]+)px\)/.exec(row.style.transform);
  if (moved) return Number.parseFloat(moved[1]);
  return row.style.top ? Number.parseFloat(row.style.top) : null;
}

/**
 * Whether a length read in the page (a row's style, an element's height) is the length AG Grid holds. The
 * page keeps six significant digits of a length it was given (AG Grid's 95.33333400000001 px reads 95.3333,
 * and 12345.666667 reads 12345.7), and on a screen at a fractional scale a 1 px border is 0.666667 px: the
 * two never meet exactly. Less than half a pixel apart, they draw on the same pixel: nothing on screen
 * differs. A row out of place or of the wrong height is a pixel or more away.
 */
export const samePlace = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) < 0.5;

const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set([...a, ...b]).size === new Set(a).size;
/** Whether `some` are all in `all`. */
const within = (some: Iterable<string>, all: Iterable<string>) => {
  const set = new Set(all);
  return [...some].every((one) => set.has(one));
};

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
 * - its columns in the page: each row and the titles hold the cells of the columns in view, under their
 *   titles, and no cell or title of a column the image does not show (AG Grid keeps a focused cell or
 *   title of a shown column out of view: it is no column of another image);
 * - its cells: every cell in the page carries the mark of the image, set by its own rendering, so a row
 *   kept from the former image counts only once its cells are drawn again;
 * - its rows: every line in the page, at its place, each as tall as its tallest cell that sizes it (the
 *   height AG Grid would give it, read now from the page), each starting where the one above ends, and no
 *   drawing of rows or cells still queued by AG Grid.
 * AG Grid sets a row's height from its cells after it drew them, then moves the rows below in a later pass:
 * until all is done, the rows on screen are not yet those of the image.
 */
export function operationGridShows(api: GridApi, root: HTMLElement, target: OperationGridTarget): boolean {
  return operationGridMismatch(api, root, target) === null;
}

/** A row of the grid by its `row-index`: a line (`3`), or a row pinned at the top (`t-0`) or bottom (`b-0`). */
function pinnedRow(api: GridApi, rowIndex: string) {
  const pinned = /^([tb])-(\d+)$/.exec(rowIndex);
  if (!pinned) return undefined;
  const index = Number(pinned[2]);
  return pinned[1] === 't' ? api.getPinnedTopRow(index) : api.getPinnedBottomRow(index);
}

/**
 * What `operationGridShows` finds the grid does not show yet, said with its values (for the diagnosis of
 * a wait that does not end), or `null` once it shows the image.
 */
export function operationGridMismatch(api: GridApi, root: HTMLElement, target: OperationGridTarget): string | null {
  if (api.isDestroyed()) return 'the grid is gone';
  if (api.getGridOption('rowData') !== target.rowData) return 'the grid holds other lines';
  if (api.getGridOption('columnDefs') !== target.columnDefs) return 'the grid holds other columns';
  if ((api.getGridOption('pinnedBottomRowData') ?? null) !== (target.pinnedBottomRowData ?? null)) return 'the grid holds other totals';
  if (target.layout && (api.getGridOption('domLayout') ?? 'normal') !== target.layout) return `the grid is not laid out ${target.layout} yet`;
  if (!api.isAnimationFrameQueueEmpty()) return 'AG Grid still has rows or cells to draw';
  // AG Grid reports its width through the browser's resize observer: without one, it never does.
  const host = root.querySelector<HTMLElement>('.ag-root-wrapper');
  if (!host) return 'the grid is not in the page';
  if (typeof ResizeObserver !== 'undefined' && host.clientWidth !== target.width) {
    return `the columns are sized for a width of ${target.width}, the grid is ${host.clientWidth} wide`;
  }
  // The columns of the image, and in the page the cells and titles of those in view.
  const leafIds = (defs: unknown): string[] => (defs as Array<{ children?: unknown; colId?: string; field?: string }>)
    .flatMap((def) => (def.children ? leafIds(def.children) : [String(def.colId ?? def.field)]));
  const shownIds = api.getAllDisplayedColumns().map((column) => column.getColId());
  const imageIds = leafIds(target.columnDefs);
  if (!sameSet(shownIds, imageIds)) return `the grid shows the columns [${shownIds}], the image has [${imageIds}]`;
  const inView = api.getAllDisplayedVirtualColumns();
  const inViewIds = inView.map((column) => column.getColId());
  const titles = [...root.querySelectorAll<HTMLElement>('.ag-header-cell[col-id]')];
  const titleIds = titles.map((title) => title.getAttribute('col-id')!);
  if (!within(inViewIds, titleIds) || !within(titleIds, shownIds)) {
    return `the titles in the page are [${titleIds}], the columns in view [${inViewIds}], those shown [${shownIds}]`;
  }
  for (const column of inView) {
    const title = titles.find((one) => one.getAttribute('col-id') === column.getColId());
    const text = title?.querySelector('.ag-header-cell-text')?.textContent ?? '';
    const name = api.getDisplayNameForColumn(column, 'header');
    if (text !== name) return `the title of ${column.getColId()} reads ${JSON.stringify(text)}, not ${JSON.stringify(name)}`;
  }
  const groupsOf = (columns: typeof inView) => new Set(columns.flatMap((column) => {
    const group = column.getParent();
    return group && !group.isPadding() ? [api.getDisplayNameForColumnGroup(group, 'header')] : [];
  }));
  const groupsInView = groupsOf(inView);
  const groupsShown = groupsOf(api.getAllDisplayedColumns());
  const groupTitles = [...root.querySelectorAll('.ag-header-group-cell .ag-header-group-text')]
    .map((title) => title.textContent ?? '').filter((text) => text !== '');
  if (!within(groupsInView, groupTitles) || !within(groupTitles, groupsShown)) {
    return `the group titles in the page are ${JSON.stringify(groupTitles)}, the groups in view ${JSON.stringify([...groupsInView])}`;
  }
  // The lines (the rendered nodes are those of the body: the pinned rows are apart).
  const displayed = api.getDisplayedRowCount();
  const rendered = api.getRenderedNodes();
  // A grid as tall as its lines draws every one of them; a narrow one, those in view.
  if (api.getGridOption('domLayout') === 'autoHeight' && rendered.length !== displayed) {
    return `${rendered.length} lines drawn of ${displayed}`;
  }
  let next: number | null = null;
  for (let index = 0; index < displayed; index += 1) {
    const node = api.getDisplayedRowAtIndex(index);
    if (!node || node.rowTop == null || node.rowHeight == null) return `line ${index} has no place yet`;
    if (next !== null && !samePlace(node.rowTop, next)) return `line ${index} starts at ${node.rowTop}, the line above ends at ${next}`;
    next = node.rowTop + node.rowHeight;
  }
  // In the page, the lines of the image and no other: a line of the former image still there would show
  // beside them.
  const body = root.querySelector('.ag-center-cols-container');
  if (!body) return 'the grid has no body in the page';
  const bodyRows = body.querySelectorAll('.ag-row').length;
  if (bodyRows !== rendered.length) return `${bodyRows} line rows in the page, ${rendered.length} drawn`;
  for (const node of rendered) {
    if (!body.querySelector(`.ag-row[row-index="${node.rowIndex}"]`)) return `line ${node.rowIndex} is not in the page`;
  }
  // The rows pinned at the top and bottom (the totals): each in the page, and no other.
  const pinnedExpected = [
    ...Array.from({ length: api.getPinnedTopRowCount() }, (_, index) => `t-${index}`),
    ...Array.from({ length: api.getPinnedBottomRowCount() }, (_, index) => `b-${index}`),
  ];
  const pinnedInPage = [...new Set([...root.querySelectorAll('.ag-floating-top .ag-row[row-index], .ag-floating-bottom .ag-row[row-index]')]
    .map((row) => row.getAttribute('row-index')!))];
  if (!sameSet(pinnedInPage, pinnedExpected)) return `the pinned rows in the page are [${pinnedInPage}], the grid has [${pinnedExpected}]`;
  // Each row by its own `row-index` (its parts in every container: the pinned name, the centre): at its place,
  // against its cells that size it, the cells of the columns in view, each drawn for the image.
  const least = api.getSizesForCurrentTheme().rowHeight;
  const shown = new Set(shownIds);
  const rows = new Map<string, { height: number; needed: number; cells: string[] }>();
  for (const row of root.querySelectorAll<HTMLElement>('.ag-row[row-index]')) {
    const rowIndex = row.getAttribute('row-index')!;
    const node = pinnedRow(api, rowIndex) ?? (/^\d+$/.test(rowIndex) ? api.getDisplayedRowAtIndex(Number(rowIndex)) : undefined);
    if (!node) return `row ${rowIndex} in the page is no row of the grid`;
    const top = rowTopInPage(row);
    if (!samePlace(top, node.rowTop)) return `row ${rowIndex} sits at ${top}, its place is ${node.rowTop}`;
    const entry = rows.get(rowIndex) ?? { height: Number.parseFloat(row.style.height), needed: 0, cells: [] };
    // One pass over the row's cells: each of a shown column, drawn for the image, and those that size the row.
    for (const cell of row.querySelectorAll<HTMLElement>('.ag-cell[col-id]')) {
      const id = cell.getAttribute('col-id')!;
      if (!shown.has(id)) return `row ${rowIndex} holds a cell of ${id}, a column the image does not show`;
      const mark = cell.querySelector(`[${OPERATION_DRAW_MARK}]`)?.getAttribute(OPERATION_DRAW_MARK) ?? null;
      if (mark !== target.key) return `the cell ${id} of row ${rowIndex} is drawn for ${mark}, not ${target.key}`;
      entry.cells.push(id);
      if (cell.classList.contains('ag-cell-auto-height')) {
        const wrapper = cell.querySelector<HTMLElement>(':scope > .ag-cell-wrapper');
        if (wrapper) entry.needed = Math.max(entry.needed, wrapper.offsetHeight + cellExtraHeight(cell));
      }
    }
    rows.set(rowIndex, entry);
  }
  for (const [rowIndex, { height, needed, cells }] of rows) {
    if (!within(inViewIds, cells)) return `row ${rowIndex} holds the cells [${cells}], the columns in view are [${inViewIds}]`;
    if (needed > 0 && !samePlace(height, Math.max(needed, least))) return `row ${rowIndex} is ${height} tall, its cells need ${Math.max(needed, least)}`;
  }
  return null;
}

/**
 * Says `onDrawn(key)` once the grid shows the image of `key`, its rows laid out (`operationGridShows`).
 * Looked at after each of AG Grid's events (they come after the work that raised them), each change of
 * the grid's page, after each frame in which AG Grid still had rows or cells to draw, and as soon as the
 * image is given: an image whose lines the grid already holds is drawn at once. An image given meanwhile
 * replaces the one awaited, so the lines of a former image never say the new one drawn. The wait is a care
 * of the display and never holds the operation: an image still not shown `OPERATION_DRAW_DIAGNOSIS_MS`
 * after it was given is said drawn anyway.
 */
export function useOperationGridDrawn({ api, root, target, onDrawn }: {
  api: GridApi | null;
  root: HTMLElement | null;
  target: OperationGridTarget | null;
  onDrawn?: (key: string, layout?: OperationGridTarget['layout'], lines?: string) => void;
}): void {
  const awaited = useRef<OperationGridTarget | null>(null);
  const said = useRef<string | null>(null);
  const onDrawnRef = useRef(onDrawn);
  onDrawnRef.current = onDrawn;
  const observerRef = useRef<MutationObserver | null>(null);
  const frameRef = useRef<number | null>(null);
  const grid = useRef({ api, root });
  grid.current = { api, root };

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
    said.current = drawing(image);
    onDrawnRef.current?.(image.key, image.layout, image.lines);
  }, [api, root]);

  // After AG Grid's own effect, which hands it the new options (a child's effects run first).
  useEffect(() => {
    awaited.current = target && drawing(target) !== said.current ? target : null;
    look();
  }, [target?.key, target?.layout, target?.lines, target?.rowData, target?.columnDefs, target?.pinnedBottomRowData, target?.width, look]);

  // An image still not drawn some seconds after it was given is said drawn anyway, in every build: the page
  // lets its frame go and its operation runs. Outside production, the console says what the grid did not
  // show. An image given meanwhile replaces the one awaited, and its own delay starts.
  useEffect(() => {
    if (!target || drawing(target) === said.current) return undefined;
    const awaitedDrawing = drawing(target);
    const timer = setTimeout(() => {
      const image = awaited.current;
      if (!image || drawing(image) !== awaitedDrawing) return;
      if (!import.meta.env.PROD) {
        const { api: shown, root: page } = grid.current;
        const why = shown && page ? operationGridMismatch(shown, page, image) : 'the grid is not ready';
        console.warn(`OperationGrid: the image ${image.key} is not drawn ${OPERATION_DRAW_DIAGNOSIS_MS / 1000} s after it was given, said drawn anyway: ${why}`);
      }
      awaited.current = null;
      said.current = awaitedDrawing;
      onDrawnRef.current?.(image.key, image.layout, image.lines);
    }, OPERATION_DRAW_DIAGNOSIS_MS);
    return () => clearTimeout(timer);
  }, [target?.key, target?.layout, target?.lines, target?.rowData, target?.columnDefs, target?.pinnedBottomRowData, target?.width]);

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
