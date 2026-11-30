import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Box } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { AgGridReact, type AgGridReactProps, type CustomCellRendererProps } from 'ag-grid-react';
import type { ColDef, ColGroupDef, GridApi, GridReadyEvent, GridSizeChangedEvent, IHeaderGroupParams, ITooltipParams } from 'ag-grid-community';
import AgGridBox from '../AgGridBox';
import { visuallyHiddenSx } from '../design/FieldLabel';
import { useAgGridLocaleText } from '../grid/useAgGridLocaleText';
import { OPERATION_DRAW_MARK, useOperationGridDrawn } from './operationGridDrawn';
import {
  createOperationTextMetrics,
  OPERATION_FONT_PROBES,
  OPERATION_FONTS,
  operationColumnId,
  operationColumnSizes,
  operationColumnWidths,
  operationGridMinWidth,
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

/** The whole name, for the tooltip of a name cut short. */
const nameTooltip = (params: ITooltipParams) => String(params.valueFormatted ?? params.value ?? '');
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

/** What a cell is given to draw: its own renderer, if any, and the image it draws. */
type MarkedCellProps = CustomCellRendererProps & { drawKey?: string; inner?: ComponentType<CustomCellRendererProps> };

/**
 * A cell as its column draws it (its renderer, else its value as AG Grid writes it), with the mark of the
 * image it was drawn for: the grid says an image drawn only once every cell in the page carries its mark,
 * so a row kept from the former image whose cells are not drawn again yet does not count.
 */
function MarkedCell({ drawKey, inner: Inner, ...params }: MarkedCellProps) {
  const value = params.valueFormatted ?? params.value;
  return (
    <>
      {Inner ? <Inner {...params} /> : (value == null ? '' : String(value))}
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

type OperationGridProps<Row> = Omit<AgGridReactProps<Row>, 'columnDefs' | 'components' | 'defaultColDef' | 'domLayout' | 'onGridSizeChanged' | 'localeText' | 'tooltipShowMode' | 'tooltipShowDelay' | 'loading' | 'overlayLoadingTemplate' | 'animateRows'> & {
  columns: OperationColumnDef<Row>[];
  /** The column that names the line (its `colId` or `field`), out of any group: kept in view when the columns do not fit. */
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
  const narrow = gridWidth != null && gridWidth < minWidth;

  // AG Grid gets plain columns: their widths set from the texts, and the line pinned when the columns do
  // not fit (a pinned column keeps its smallest width; `null` unpins it, as AG Grid keeps a stateful
  // attribute left undefined).
  // A name in a cell AG Grid draws as text shows whole in a tooltip only when it is cut, as AG Grid's
  // `whenTruncated` does for such a cell (`CellCtrl.enableTooltipFeature`); every cell now has a renderer
  // (`MarkedCell`), which AG Grid would always give its tooltip. A name drawn by the page's own renderer
  // keeps the tooltip AG Grid gives it.
  const rootRef = useRef<HTMLElement | null>(null);
  const cutNameTooltip = useCallback((params: ITooltipParams) => {
    const text = nameTooltip(params);
    const { node } = params;
    const column = params.column as { getColId?: () => string } | undefined;
    if (!rootRef.current || !node || node.rowIndex == null || !column?.getColId) return text;
    const rowIndex = node.rowPinned === 'bottom' ? `b-${node.rowIndex}` : node.rowPinned === 'top' ? `t-${node.rowIndex}` : String(node.rowIndex);
    const cell = rootRef.current.querySelector<HTMLElement>(`.ag-row[row-index="${rowIndex}"] .ag-cell[col-id="${column.getColId()}"]`);
    const value = cell?.querySelector<HTMLElement>('.ag-cell-value') ?? cell;
    if (!value) return text;
    return value.scrollWidth > value.clientWidth ? text : undefined;
  }, []);

  const columnDefs = useMemo(() => {
    const widths = operationColumnWidths(sizes, narrow ? null : gridWidth);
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
        cellRendererParams: { ...(col.cellRendererParams as object | undefined), drawKey, inner: col.cellRenderer },
      };
      const sized: ColDef<Row> = fit ? { ...marked, ...wraps, ...title, width: widths[id], minWidth: smallest[id] } : marked;
      return id === pinnedColumn
        ? { ...sized, pinned: narrow ? 'left' : null, tooltipValueGetter: col.cellRenderer ? nameTooltip : cutNameTooltip }
        : sized;
    };
    return columns.map((col): ColDef<Row> | ColGroupDef<Row> => ('children' in col
      ? {
        ...col,
        headerTooltip: col.headerTooltip ?? col.headerName,
        children: col.children.map(leaf),
      }
      : leaf(col)));
  }, [columns, sizes, pinnedColumn, narrow, gridWidth, drawKey, cutNameTooltip]);

  // Whether the grid shows the image it was given, said once per image.
  const [api, setApi] = useState<GridApi | null>(null);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  rootRef.current = root;
  const { onGridReady } = gridProps;
  const handleGridReady = useCallback((event: GridReadyEvent<Row>) => {
    setApi(event.api as GridApi);
    onGridReady?.(event);
  }, [onGridReady]);
  const drawTarget = useMemo(
    () => (drawKey ? { key: drawKey, rowData, columnDefs, pinnedBottomRowData: footer, width: gridWidth } : null),
    [drawKey, rowData, columnDefs, footer, gridWidth],
  );
  useOperationGridDrawn({ api, root, target: drawTarget, onDrawn });

  const rows = rowData?.length ?? 0;
  return (
    <Box
      ref={setRoot}
      component={AgGridBox}
      sx={{
        ...LIST_SX,
        ...(loading ? WAIT_SX : {}),
        // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the
        // page and lengthen it.
        position: 'relative',
        maxWidth: operationGridWidth(minWidth) ?? 'none',
        ...(narrow ? { height: `min(70vh, ${NARROW_HEADER_HEIGHT + rows * NARROW_ROW_HEIGHT}px)` } : {}),
      }}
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
          domLayout={narrow ? 'normal' : 'autoHeight'}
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
