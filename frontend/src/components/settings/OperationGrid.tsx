import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Box, Stack } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { AgGridReact, type AgGridReactProps } from 'ag-grid-react';
import type { ColDef, ColGroupDef, IHeaderGroupParams, ITooltipParams } from 'ag-grid-community';
import AgGridBox from '../AgGridBox';
import { visuallyHiddenSx } from '../design/FieldLabel';
import { useAgGridLocaleText } from '../grid/useAgGridLocaleText';
import {
  createOperationMeasure,
  OPERATION_CELL_PADDING,
  OPERATION_GROUP_HEADER_HEIGHT,
  OPERATION_HEADER_HEIGHT,
  OPERATION_ROW_HEIGHT,
  OPERATION_SCROLL_BAR,
  OPERATION_TWO_LINE_HEADER_HEIGHT,
  operationColumnId,
  operationColumnSizes,
  operationGridHeight,
  operationGridWidth,
  type OperationColumn,
  type OperationColumnDef,
} from './operationGridSizes';

export type { OperationColumn, OperationColumnDef, OperationFit } from './operationGridSizes';

/** A title may take two lines in the title row's fixed height; no cell does. */
const DEFAULT_COL_DEF: ColDef = { sortable: true, resizable: true, wrapHeaderText: true };

/**
 * The list style, carried with the grid. Doubled (`&&`), it wins over the theme class on the same element
 * whatever order the style sheets load in.
 */
const LIST_SX = {
  '&&': {
    '--ag-cell-horizontal-padding': `${OPERATION_CELL_PADDING}px`,
    '& .ag-header-cell-wrap-text .ag-header-cell-text': { hyphens: 'none', overflowWrap: 'normal', wordBreak: 'normal' },
    '& .ag-header-group-text': { fontSize: '11px', fontWeight: 500, whiteSpace: 'nowrap' },
    // The rows of titles and of totals follow the lines' scroll, set by the grid, and never scroll by
    // themselves: a browser puts a box that scrolls by itself in the Tab order, and Tab from that box,
    // which is no title, fails in AG Grid's header navigation.
    '& .ag-header-viewport, & .ag-floating-top-viewport, & .ag-floating-bottom-viewport': { overflowX: 'hidden' },
    // Both bars keep their bands: AG Grid lays an overlay bar over the content and, on a Mac, hides it until
    // it scrolls. Where the browser draws its bars by the theme's `::-webkit-scrollbar` rules, they draw every
    // box AG Grid makes scroll, its bars and its empty bands (under the pinned column, beside the totals):
    // a drawn bar is never an overlay one, and has no arrow buttons. The theme's `scrollbar-width` takes
    // precedence over those rules, so it goes back to `auto` there.
    '& .ag-body-horizontal-scroll.ag-scrollbar-invisible, & .ag-body-vertical-scroll.ag-scrollbar-invisible': {
      position: 'static',
      opacity: 1,
      visibility: 'visible',
    },
    '@supports selector(::-webkit-scrollbar)': {
      '& .ag-body-horizontal-scroll-viewport, & .ag-body-vertical-scroll-viewport, & .ag-horizontal-left-spacer, & .ag-horizontal-right-spacer, & .ag-floating-top, & .ag-floating-bottom': {
        scrollbarWidth: 'auto',
        scrollbarColor: 'auto',
      },
    },
    // AG Grid's layer of the wait would lie over the titles: the wait is a veil on the lines (`WAIT_SX`),
    // its word is written by the page, in the summary above the grid.
    '& .ag-overlay-loading-wrapper': { display: 'none' },
  },
} as const;

/** The veil on the lines and their totals while the operation calculates; the titles stay as they are. */
const WAIT_SX = { '& .ag-body, & .ag-floating-bottom': { opacity: 0.5, pointerEvents: 'none' } } as const;

/** The delay of the application's other tooltips (MUI's, which the theme keeps), not AG Grid's 2 s. */
const TOOLTIP_DELAY = 100;

/**
 * The arrow between two years of a group title, as the year tabs draw it: the font has no arrow glyph of
 * its own, and the browser's fallback one sits small and low.
 */
const GROUP_ARROW = '→';
const GROUP_ARROW_SX = { fontSize: '1.1em', verticalAlign: '-0.18em', mx: '0.1em' } as const;

/**
 * A group title, on one line, in place of AG Grid's own (`agColumnGroupHeader`): AG Grid still sets the
 * group's `headerTooltip`, shown only when the title is cut short.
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

const GRID_COMPONENTS = { agColumnGroupHeader: OperationGroupHeader };

/** The whole name of a line, as its cell writes it. */
const nameTooltip = (params: ITooltipParams) => params.valueFormatted ?? params.value;

type OperationGridProps<Row> = Omit<AgGridReactProps<Row>, 'columnDefs' | 'components' | 'containerStyle' | 'defaultColDef' | 'domLayout' | 'rowHeight' | 'headerHeight' | 'groupHeaderHeight' | 'scrollbarWidth' | 'alwaysShowHorizontalScroll' | 'alwaysShowVerticalScroll' | 'localeText' | 'tooltipShowMode' | 'tooltipShowDelay' | 'loading' | 'animateRows'> & {
  columns: OperationColumnDef<Row>[];
  /**
   * The column that names the line (its `colId` or `field`), out of any group: always pinned on the left.
   * A name cut short reads whole in a tooltip; a renderer of its own says it (`useOperationNameTooltip`).
   */
  pinnedColumn: string;
  /** The operation is calculating its lines: a veil over them, which stay in place, and the grid busy. */
  loading?: boolean;
  /** The filters of the lines, above the grid and as wide as it. */
  filters?: ReactNode;
};

/**
 * The grid of every line under an operation panel, as the lists draw theirs: one line per cell at a fixed
 * row height, the line's name pinned on the left. Each column takes the width of its longest text
 * (`operationColumnSizes`), and the grid the width of its columns. Its height is that of its rows, within
 * 70 % of the window, and its lines scroll inside it under their titles and above their totals; a
 * horizontal bar is drawn under them when the columns are wider than the page.
 */
export default function OperationGrid<Row>({ columns, pinnedColumn, rowData, loading, filters, ...gridProps }: OperationGridProps<Row>) {
  const localeText = useAgGridLocaleText();
  const footer = gridProps.pinnedBottomRowData;
  // The texts are measured in the page's fonts: once they are loaded, measured again.
  const [fontsLoaded, setFontsLoaded] = useState(() => !document.fonts || document.fonts.status === 'loaded');
  useEffect(() => {
    if (fontsLoaded) return undefined;
    let live = true;
    document.fonts.ready.then(() => { if (live) setFontsLoaded(true); }, () => undefined);
    return () => { live = false; };
  }, [fontsLoaded]);
  // `fontsLoaded` only asks for a new measurer: the texts measure differently in the loaded fonts.
  const measure = useMemo(() => createOperationMeasure(), [fontsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const sizes = useMemo(
    () => operationColumnSizes(columns, rowData ?? [], measure, footer ?? []),
    [columns, rowData, footer, measure],
  );

  const columnDefs = useMemo(() => {
    const widths = Object.fromEntries(sizes.map((size) => [size.id, size.width]));
    const leaf = ({ fit, ...col }: OperationColumn<Row>): ColDef<Row> => {
      const sized: ColDef<Row> = fit ? { ...col, width: widths[operationColumnId(col)] } : col;
      if (operationColumnId(col) !== pinnedColumn) return sized;
      return { ...sized, pinned: 'left', ...(col.cellRenderer || col.tooltipValueGetter ? {} : { tooltipValueGetter: nameTooltip }) };
    };
    return columns.map((col): ColDef<Row> | ColGroupDef<Row> => ('children' in col
      ? { ...col, headerTooltip: col.headerTooltip ?? col.headerName, children: col.children.map(leaf) }
      : leaf(col)));
  }, [columns, sizes, pinnedColumn]);

  const groups = columns.some((col) => 'children' in col);
  const twoLineTitles = sizes.some((size) => size.twoLineTitle);
  const height = operationGridHeight({ rows: (rowData?.length ?? 0) + (footer?.length ?? 0), groups, twoLineTitles });
  const containerStyle = useMemo(() => ({ height: `min(70vh, ${height}px)` }), [height]);
  return (
    // The filters and the grid end at the grid's last column.
    <Stack spacing={1.5} sx={{ maxWidth: operationGridWidth(sizes) }}>
      {filters}
      <Box
        component={AgGridBox}
        sx={{
          ...LIST_SX,
          ...(loading ? WAIT_SX : {}),
          // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the page.
          position: 'relative',
        }}
        aria-busy={loading ? true : undefined}
      >
        <AgGridReact<Row>
          {...gridProps}
          rowData={rowData}
          localeText={localeText}
          columnDefs={columnDefs}
          components={GRID_COMPONENTS}
          defaultColDef={DEFAULT_COL_DEF}
          containerStyle={containerStyle}
          domLayout="normal"
          rowHeight={OPERATION_ROW_HEIGHT}
          headerHeight={twoLineTitles ? OPERATION_TWO_LINE_HEADER_HEIGHT : OPERATION_HEADER_HEIGHT}
          groupHeaderHeight={OPERATION_GROUP_HEADER_HEIGHT}
          // The band of the horizontal bar, whatever the browser says of its own bars (an overlay one is 0 px).
          scrollbarWidth={OPERATION_SCROLL_BAR}
          alwaysShowHorizontalScroll
          alwaysShowVerticalScroll
          suppressNoRowsOverlay
          tooltipShowMode="whenTruncated"
          tooltipShowDelay={TOOLTIP_DELAY}
          loading={!!loading}
          animateRows={false}
        />
      </Box>
    </Stack>
  );
}
