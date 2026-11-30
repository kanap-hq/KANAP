import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Box } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { AgGridReact, type AgGridReactProps, type CustomCellRendererProps } from 'ag-grid-react';
import type { ColDef, ColGroupDef, GridApi, GridReadyEvent, GridSizeChangedEvent, IHeaderGroupParams } from 'ag-grid-community';
import AgGridBox from '../AgGridBox';
import { visuallyHiddenSx } from '../design/FieldLabel';
import { useAgGridLocaleText } from '../grid/useAgGridLocaleText';
import { OPERATION_DRAW_MARK, useOperationGridDrawn } from './operationGridDrawn';
import { useOperationNameTooltip } from './operationNameTooltip';
import {
  createOperationTextMetrics,
  OPERATION_FONT_PROBES,
  OPERATION_FONTS,
  operationColumnId,
  operationColumnSizes,
  operationColumnWidths,
  operationGridMinWidth,
  operationGridRoom,
  operationGridWidth,
  operationTitleCuts,
  type OperationColumn,
  type OperationColumnSize,
  type OperationColumnDef,
  type OperationTextMetrics,
} from './operationGridSizes';

export type { OperationColumn, OperationColumnDef, OperationFit } from './operationGridSizes';

/** Headers wrap over two lines rather than widen their column. */
const DEFAULT_COL_DEF: ColDef = { sortable: true, resizable: true, wrapHeaderText: true, autoHeaderHeight: true };

/** A column title shown on the two lines of its line break (`operationTitleCuts`). */
const TITLE_CUT_CLASS = 'operation-title-cut';

/** The header in the narrow layout (a group title, then a column title on two lines), and a row on one or two lines. */
const NARROW_HEADER_HEIGHT = 88;
const NARROW_ROW_HEIGHT = 40;
/** The widest scroll bar a page has (a classic one; an overlay one takes none): its room is kept for it. */
const PAGE_SCROLL_BAR = 17;

/** The page's vertical scroll bars around an element now, which take their width from it. */
function scrollBarsAround(from: HTMLElement): number {
  let bars = 0;
  for (let element: HTMLElement | null = from; element && element !== document.documentElement; element = element.parentElement) {
    bars += Math.max(0, element.offsetWidth - element.clientWidth - 2 * element.clientLeft);
  }
  const page = document.documentElement;
  if (page.scrollHeight > page.clientHeight) bars += Math.max(0, window.innerWidth - page.clientWidth);
  return bars;
}

/** A token per set of lines given: the same image with other lines shown is drawn again. */
let linesGiven = 0;
const nextLines = () => String((linesGiven += 1));

/**
 * The list style, carried with the grid. Doubled (`&&`), it wins over the theme class on the same element
 * whatever order the style sheets load in. Every cell reads on 20 px lines with 8 px above and below: a
 * row on one line keeps its 38 px (1 + 8 + 20 + 8 + 1), and a cell on one line shares its first line with
 * a cell on two. A text breaks only between its words: the columns are wide enough for their longest word
 * (`operationColumnSizes`). Group titles take the look of the column titles, on one line.
 */
const LIST_SX = {
  '&&': {
    '--ag-cell-horizontal-padding': '10px',
    '& .ag-cell': { lineHeight: '20px', paddingTop: '8px', paddingBottom: '8px' },
    '& .ag-cell-wrap-text, & .ag-header-cell-wrap-text .ag-header-cell-text': { hyphens: 'none', overflowWrap: 'normal', wordBreak: 'normal' },
    '& .ag-header-group-text': { fontSize: '11px', fontWeight: 500, whiteSpace: 'nowrap' },
    [`& .${TITLE_CUT_CLASS} .ag-header-cell-text`]: { whiteSpace: 'pre-line' },
    // The rows of titles and of totals follow the lines' scroll, set by the grid, and never scroll by
    // themselves: a browser puts a box that scrolls by itself in the Tab order (a header a pixel too wide
    // is enough), and Tab from that box, which is no title, fails in AG Grid's header navigation.
    '& .ag-header-viewport, & .ag-floating-top-viewport, & .ag-floating-bottom-viewport': { overflowX: 'hidden' },
    // AG Grid's layer of the wait would lie over the titles and hide values under its word: the wait is a
    // veil on the lines (`WAIT_SX`), its word is written by the page, in the summary above the grid.
    '& .ag-overlay-loading-wrapper': { display: 'none' },
  },
} as const;

/** The veil on the lines and their totals while the operation calculates; the titles stay as they are. */
const WAIT_SX = { '& .ag-body, & .ag-floating-bottom': { opacity: 0.5, pointerEvents: 'none' } } as const;

/** The delay of the application's other tooltips (MUI's, which the theme keeps), not AG Grid's 2 s. */
const TOOLTIP_DELAY = 100;

/**
 * The arrow between two years of a group title, as the year tabs draw it: the font has no arrow glyph of
 * its own, and the browser's fallback one sits small and low. The icon's arrow is as tall as the figures
 * (0.73 em) and sits on their baseline.
 */
const GROUP_ARROW = '→';
const GROUP_ARROW_SX = { fontSize: '1.1em', verticalAlign: '-0.18em', mx: '0.1em' } as const;

/**
 * A group title, on one line. It takes the place of AG Grid's own group title (`agColumnGroupHeader`), so
 * the group's definition names no component of its own and AG Grid sets the tooltip itself when it draws
 * the cell: the group's `headerTooltip`, shown only when its `.ag-header-group-text` is cut short. The
 * title never sets it: from a React effect, it could reach a cell AG Grid has already drawn again (a column
 * added or removed rebuilds every group row), and AG Grid would fail on it.
 */
function OperationGroupHeader({ displayName }: Pick<IHeaderGroupParams, 'displayName'>) {
  // The padding above a column out of any group has no title: AG Grid gives it none (`null`).
  const title = displayName ?? '';
  return (
    <div className="ag-header-group-cell-label" role="presentation">
      <span className="ag-header-group-text" role="presentation">
        {title.split(GROUP_ARROW).map((part, index) => (
          <Fragment key={index}>
            {index > 0 && (
              <>
                <ArrowForwardIcon aria-hidden sx={GROUP_ARROW_SX} />
                <Box component="span" sx={visuallyHiddenSx}>{GROUP_ARROW}</Box>
              </>
            )}
            {part}
          </Fragment>
        ))}
      </span>
    </div>
  );
}

/** What a cell is given to draw: its own renderer, if any, the image it draws, and whether it is the line's name. */
type MarkedCellProps = CustomCellRendererProps & { drawKey?: string; inner?: ComponentType<CustomCellRendererProps>; lineName?: boolean };

/**
 * A cell as its column draws it (its renderer, else its value as AG Grid writes it), with the mark of the
 * image it was drawn for: the grid says an image drawn only once every cell in the page carries its mark,
 * so a row kept from the former image whose cells are not drawn again yet does not count.
 */
function MarkedCell({ drawKey, inner: Inner, lineName, ...params }: MarkedCellProps) {
  const value = params.valueFormatted ?? params.value;
  const text = value == null ? '' : String(value);
  // The line's name drawn as text reads whole in a tooltip when its cell cuts it; a renderer of the
  // page's own says its tooltip itself (`OperationLineCell`).
  useOperationNameTooltip(params, text, !!lineName && !Inner);
  return (
    <>
      {Inner ? <Inner {...params} /> : text}
      <span hidden {...{ [OPERATION_DRAW_MARK]: drawKey }} />
    </>
  );
}

/** The probe, inside the grid box: out of the flow and unseen, a span per font of the grid's texts. */
const PROBE_STYLE = { position: 'absolute', top: 0, left: 0, visibility: 'hidden', pointerEvents: 'none', whiteSpace: 'nowrap' } as const;
const PROBE_CELL_STYLE = { position: 'static', display: 'block', height: 'auto', padding: 0 } as const;

/**
 * The grid's measurer, on the probe once it is in the page, and made again once the page's fonts are
 * loaded: measured before, the texts would be in the fallback font.
 */
function useOperationTextMetrics(): [OperationTextMetrics | null, (probe: HTMLDivElement | null) => void] {
  const [probe, setProbe] = useState<HTMLDivElement | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState(0);
  useEffect(() => {
    const fonts = (document as { fonts?: FontFaceSet }).fonts;
    if (!fonts || fonts.status === 'loaded') return undefined;
    let live = true;
    fonts.ready.then(() => { if (live) setFontsLoaded((count) => count + 1); }, () => undefined);
    return () => { live = false; };
  }, []);
  // `fontsLoaded` only asks for a new measurer: the texts measure differently in the loaded fonts.
  const metrics = useMemo(() => (probe ? createOperationTextMetrics(probe) : null), [probe, fontsLoaded]);
  return [metrics, setProbe];
}

type OperationGridProps<Row> = Omit<AgGridReactProps<Row>, 'columnDefs' | 'components' | 'containerStyle' | 'defaultColDef' | 'domLayout' | 'suppressHorizontalScroll' | 'onGridSizeChanged' | 'localeText' | 'tooltipShowMode' | 'tooltipShowDelay' | 'loading' | 'overlayLoadingTemplate' | 'animateRows'> & {
  columns: OperationColumnDef<Row>[];
  /**
   * The column that names the line (its `colId` or `field`), out of any group: kept in view when the
   * columns do not fit. A name cut short reads whole in a tooltip; a renderer of its own says it
   * (`useOperationNameTooltip`).
   */
  pinnedColumn: string;
  /** The operation is calculating its lines: a veil over them, which stay in place, and the grid busy. */
  loading?: boolean;
  /**
   * The image the page gives the grid (its lines, columns and totals): once the grid has drawn it, its rows
   * laid out, `onDrawn` says so with this key. The page keeps what lies outside the grid on the former
   * image until then.
   */
  drawKey?: string;
  onDrawn?: (key: string) => void;
};

/** Every group title of the grid, the padding above a column out of any group included. */
const GRID_COMPONENTS = { agColumnGroupHeader: OperationGroupHeader };

/**
 * The grid of every line under an operation panel. Its columns take their widths from the texts of every
 * row (`operationColumnSizes`, `operationColumnWidths`): no text breaks inside a word, nor runs over two
 * lines, and the room goes to the line's name first. The grid keeps to the frame when its columns hold
 * there, and takes the whole content area otherwise (`operationGridWidth`). A grid narrower than its
 * columns' smallest widths keeps the line's name pinned on the left and a height within the screen, so its
 * horizontal scrollbar is in view without going down to the last line. A name cut short reads whole in a
 * tooltip.
 */
export default function OperationGrid<Row>({ columns, pinnedColumn, rowData, loading, drawKey, onDrawn, ...gridProps }: OperationGridProps<Row>) {
  const localeText = useAgGridLocaleText();
  const [metrics, setProbe] = useOperationTextMetrics();
  const [gridWidth, setGridWidth] = useState<number | null>(null);
  const onGridSizeChanged = useCallback((event: Pick<GridSizeChangedEvent, 'clientWidth'>) => setGridWidth(event.clientWidth), []);

  // Measured once per list, language and font: never while scrolling. The totals at the grid's foot
  // are measured with the lines. The sizes are those of the image given, whether the page waits or not:
  // under a wait the page keeps its former image, and the end of the wait moves no column.
  const footer = gridProps.pinnedBottomRowData;
  const sizes = useMemo<OperationColumnSize[]>(
    () => (metrics ? operationColumnSizes(columns, [...(rowData ?? []), ...(footer ?? [])], metrics) : []),
    [columns, rowData, footer, metrics],
  );
  const minWidth = operationGridMinWidth(sizes);
  const widest = operationGridWidth(minWidth);

  // What the grid shows: the image it last said drawn, in its layout. Until the image given is drawn in the
  // layout chosen for it, the box keeps the frame and the height it had (`holding`).
  const [shown, setShown] = useState<{ key: string; layout?: string; lines?: string } | null>(null);
  const lines = useMemo(() => nextLines(), [rowData, footer]);
  const shownWidest = useRef<number | undefined>(widest);

  // The width the grid gets for these columns, from the room its page gives it: the box keeps to the frame
  // or takes the content area by its columns, so the width AG Grid last reported, measured for the former
  // columns, would size the next ones and choose their layout wrongly, then again once reported. AG Grid's
  // report, when it measured the box as it is, gives the exact width; it moves by what the frame moves.
  // Without the browser's resize observer, the width AG Grid reports.
  const [available, setAvailable] = useState<number | null>(null);
  // The scroll bars the page has now: the layout is chosen on the room without them, less the room of one,
  // so the page's scroll bar, which comes or goes with the grid's height, never changes it.
  const [bars, setBars] = useState(0);
  const boxWidest = (held: boolean) => (held && (shownWidest.current ?? Infinity) > (widest ?? Infinity) ? shownWidest.current : widest);
  const roomFor = (boxed: number | undefined) => (available != null ? operationGridRoom(available, boxed) : null);
  const imageRoom = roomFor(widest);
  const decide = (boxRoom: number | null) => {
    if (imageRoom == null) return gridWidth;
    return gridWidth != null && boxRoom != null && Math.abs(gridWidth - boxRoom) <= 1 ? gridWidth + imageRoom - boxRoom : imageRoom;
  };
  const imageHeld = !!drawKey && shown?.key !== drawKey;
  const room = decide(roomFor(boxWidest(imageHeld)));
  const layoutRoom = available != null && room != null && imageRoom != null
    ? operationGridRoom(available + bars - PAGE_SCROLL_BAR, widest) + room - imageRoom
    : room;
  // One threshold, whatever the way the page came to its width.
  const narrow = layoutRoom != null && layoutRoom < minWidth;
  const layout = narrow ? 'normal' : 'autoHeight';
  const holding = !!drawKey && (imageHeld || shown?.layout !== layout || shown?.lines !== lines);

  // AG Grid gets plain columns: their widths set from the texts, and the line pinned when the columns do
  // not fit (a pinned column keeps its smallest width; `null` unpins it, as AG Grid keeps a stateful
  // attribute left undefined).
  const columnDefs = useMemo(() => {
    const widths = operationColumnWidths(sizes, narrow ? null : room);
    const cuts = operationTitleCuts(sizes, widths);
    const smallest = Object.fromEntries(sizes.map((size) => [size.id, size.min]));
    const leaf = ({ fit, ...col }: OperationColumn<Row>): ColDef<Row> => {
      const id = operationColumnId(col);
      // A method wraps onto its second line; the other texts hold on one.
      const wraps = fit?.kind === 'label' ? { wrapText: true, autoHeight: true } : {};
      // A title shown in two columns takes as many lines in both.
      const title = cuts[id] ? { headerName: cuts[id], headerClass: TITLE_CUT_CLASS } : {};
      // Every cell drawn with the mark of the image (`MarkedCell`).
      const marked: ColDef<Row> = {
        ...col,
        cellRenderer: MarkedCell,
        cellRendererParams: { ...(col.cellRendererParams as object | undefined), drawKey, inner: col.cellRenderer, lineName: id === pinnedColumn },
      };
      const sized: ColDef<Row> = fit ? { ...marked, ...wraps, ...title, width: widths[id], minWidth: smallest[id] } : marked;
      return id === pinnedColumn ? { ...sized, pinned: narrow ? 'left' : null } : sized;
    };
    return columns.map((col): ColDef<Row> | ColGroupDef<Row> => ('children' in col
      ? {
        ...col,
        headerTooltip: col.headerTooltip ?? col.headerName,
        children: col.children.map(leaf),
      }
      : leaf(col)));
  }, [columns, sizes, pinnedColumn, narrow, room, drawKey]);

  // Whether the grid shows the image it was given, said once per image.
  const [api, setApi] = useState<GridApi | null>(null);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  // The page's width read once the box is in it, before AG Grid is made: the layout of the first drawing
  // is the one the page's width gives, not a wide one until the page's observer reports. A page that is
  // not laid out (no width) waits for that report.
  const attachRoot = useCallback((element: HTMLElement | null) => {
    setRoot(element);
    const page = element?.parentElement;
    if (!page || typeof ResizeObserver === 'undefined' || page.clientWidth === 0) return;
    const style = getComputedStyle(page);
    setAvailable(Math.round(page.clientWidth - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0)));
    setBars(scrollBarsAround(page));
  }, []);
  const { onGridReady } = gridProps;
  const handleGridReady = useCallback((event: GridReadyEvent<Row>) => {
    setApi(event.api as GridApi);
    onGridReady?.(event);
  }, [onGridReady]);
  const drawTarget = useMemo(
    () => (drawKey ? { key: drawKey, rowData, columnDefs, pinnedBottomRowData: footer, width: gridWidth, layout, lines } as const : null),
    [drawKey, rowData, columnDefs, footer, gridWidth, layout, lines],
  );
  // The page hears of each image once: the same image drawn again in another layout is no new image.
  const announced = useRef<string | null>(null);
  const handleDrawn = useCallback((key: string, drawnLayout?: string, drawnLines?: string) => {
    setShown({ key, layout: drawnLayout, lines: drawnLines });
    if (announced.current === key) return;
    announced.current = key;
    onDrawn?.(key);
  }, [onDrawn]);
  useOperationGridDrawn({ api, root, target: drawTarget, onDrawn: handleDrawn });

  // Until the grid has drawn the image it was given, in the layout chosen for it, its box keeps the frame
  // and the height it had with the image before (or with no image), whatever moved them (an option, the
  // window, a side panel): AG Grid lays the next one out in steps, the narrow layout's height goes before
  // AG Grid leaves it, and the page around the grid would follow each step. At the signal the box takes the
  // new image's frame, layout and height at once.
  const holdingRef = useRef(holding);
  holdingRef.current = holding;
  const heldHeight = useRef<number | null>(null);
  useEffect(() => {
    if (holding) return;
    shownWidest.current = widest;
  });
  // The height the box takes when it is let go, before the browser reports it: the next image may come first.
  useLayoutEffect(() => {
    // Without the browser's resize observer, nothing is held (`holding` finds no height).
    if (!holding && root && typeof ResizeObserver !== 'undefined') heldHeight.current = root.getBoundingClientRect().height;
  }, [holding, root]);
  useEffect(() => {
    if (!root || typeof ResizeObserver === 'undefined') return undefined;
    const page = root.parentElement;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === page) {
          setAvailable(Math.round(entry.contentRect.width));
          setBars(scrollBarsAround(page));
        }
        else if (entry.target === root && !holdingRef.current) heldHeight.current = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
      }
    });
    if (page) observer.observe(page);
    observer.observe(root);
    return () => observer.disconnect();
  }, [root]);
  const held = holding ? heldHeight.current : null;

  // The narrow grid's own height, on AG Grid's element: under a held box the grid already lays out at the
  // height it will show, so letting the box go reveals lines already drawn.
  const rows = rowData?.length ?? 0;
  const narrowHeight = narrow ? `min(70vh, ${NARROW_HEADER_HEIGHT + rows * NARROW_ROW_HEIGHT}px)` : null;
  const containerStyle = useMemo(() => (narrowHeight ? { height: narrowHeight } : undefined), [narrowHeight]);
  return (
    <Box
      ref={attachRoot}
      component={AgGridBox}
      sx={{
        ...LIST_SX,
        ...(loading ? WAIT_SX : {}),
        // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the
        // page and lengthen it.
        position: 'relative',
        maxWidth: boxWidest(holding) ?? 'none',
      }}
      // A height of the moment, so on the element itself rather than one more class per height.
      style={held != null ? { height: held, overflow: 'hidden' } : undefined}
      aria-busy={loading ? true : undefined}
    >
      <div ref={setProbe} aria-hidden style={PROBE_STYLE}>
        {OPERATION_FONTS.map((font) => (
          <div key={font} className={OPERATION_FONT_PROBES[font].className} style={PROBE_CELL_STYLE}>
            <span data-font={font} style={OPERATION_FONT_PROBES[font].style} />
          </div>
        ))}
      </div>
      {metrics && (
        <AgGridReact<Row>
          {...gridProps}
          rowData={rowData}
          localeText={localeText}
          columnDefs={columnDefs}
          components={GRID_COMPONENTS}
          defaultColDef={DEFAULT_COL_DEF}
          containerStyle={containerStyle}
          domLayout={layout}
          // The wide layout's columns fit the grid by construction: no horizontal bar there, not even for the
          // moment an image waits in the former one's frame (it would show, then take the page's height).
          suppressHorizontalScroll={!narrow}
          tooltipShowMode="whenTruncated"
          tooltipShowDelay={TOOLTIP_DELAY}
          loading={!!loading}
          // An image takes the place of the former one at once: no line fades out or slides beside the new ones.
          animateRows={false}
          onGridSizeChanged={onGridSizeChanged}
          onGridReady={handleGridReady}
        />
      )}
    </Box>
  );
}
