import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box } from '@mui/material';
import { AgGridReact, type AgGridReactProps } from 'ag-grid-react';
import type { ColDef, ColGroupDef, GridSizeChangedEvent, ITooltipParams } from 'ag-grid-community';
import AgGridBox from '../AgGridBox';
import { useAgGridLocaleText } from '../grid/useAgGridLocaleText';
import {
  createOperationTextMetrics,
  operationColumnId,
  operationColumnSizes,
  operationColumnWidths,
  operationGridMinWidth,
  operationGridWidth,
  type OperationColumn,
  type OperationColumnDef,
  type OperationTextMetrics,
} from './operationGridSizes';

export type { OperationColumn, OperationColumnDef, OperationFit } from './operationGridSizes';

/** Headers wrap over two lines rather than widen their column. */
const DEFAULT_COL_DEF: ColDef = { sortable: true, resizable: true, wrapHeaderText: true, autoHeaderHeight: true };

/** The header in the narrow layout (a group title, then a column title on two lines), and a row on one or two lines. */
const NARROW_HEADER_HEIGHT = 88;
const NARROW_ROW_HEIGHT = 40;

/**
 * The list style, carried with the grid. Doubled (`&&`), it wins over the theme class on the same element
 * whatever order the style sheets load in. Every cell reads on 20 px lines with 8 px above and below: a
 * row on one line keeps its 38 px (1 + 8 + 20 + 8 + 1), and a cell on one line shares its first line with
 * a cell on two. A text breaks only between its words: the columns are wide enough for their longest word
 * (`operationColumnSizes`). Group titles take the look of the column titles.
 */
const LIST_SX = {
  '&&': {
    '--ag-cell-horizontal-padding': '10px',
    '& .ag-cell': { lineHeight: '20px', paddingTop: '8px', paddingBottom: '8px' },
    '& .ag-cell-wrap-text, & .ag-header-cell-wrap-text .ag-header-cell-text': { hyphens: 'none', overflowWrap: 'normal', wordBreak: 'normal' },
    '& .ag-header-group-text': { fontSize: '11px', fontWeight: 500 },
  },
} as const;

/** The whole name, for the tooltip of a name cut short. */
const nameTooltip = (params: ITooltipParams) => String(params.valueFormatted ?? params.value ?? '');

/**
 * The grid's measurer, made again once the page's fonts are loaded: measured before, the texts would be
 * in the fallback font.
 */
function useOperationTextMetrics(): OperationTextMetrics {
  const [metrics, setMetrics] = useState(createOperationTextMetrics);
  useEffect(() => {
    const fonts = (document as { fonts?: FontFaceSet }).fonts;
    if (!fonts || fonts.status === 'loaded') return undefined;
    let live = true;
    fonts.ready.then(() => { if (live) setMetrics(createOperationTextMetrics()); }, () => undefined);
    return () => { live = false; };
  }, []);
  return metrics;
}

type OperationGridProps<Row> = Omit<AgGridReactProps<Row>, 'columnDefs' | 'defaultColDef' | 'domLayout' | 'onGridSizeChanged' | 'localeText' | 'tooltipShowMode'> & {
  columns: OperationColumnDef<Row>[];
  /** The column that names the line (its `colId` or `field`), out of any group: kept in view when the columns do not fit. */
  pinnedColumn: string;
};

/**
 * The grid of every line under an operation panel. Its columns take their widths from the texts of every
 * row (`operationColumnSizes`, `operationColumnWidths`): no text breaks inside a word, nor runs over two
 * lines, and the room goes to the line's name first. The grid keeps to the frame when its columns hold
 * there, and takes the whole content area otherwise (`operationGridWidth`). A grid narrower than its
 * columns' smallest widths keeps the line's name pinned on the left and a height within the screen, so its
 * horizontal scrollbar is in view without going down to the last line. A name cut short reads whole in a
 * tooltip.
 */
export default function OperationGrid<Row>({ columns, pinnedColumn, rowData, ...gridProps }: OperationGridProps<Row>) {
  const localeText = useAgGridLocaleText();
  const metrics = useOperationTextMetrics();
  const [gridWidth, setGridWidth] = useState<number | null>(null);
  const onGridSizeChanged = useCallback((event: Pick<GridSizeChangedEvent, 'clientWidth'>) => setGridWidth(event.clientWidth), []);

  // Measured once per list, language and font: never while scrolling.
  const sizes = useMemo(() => operationColumnSizes(columns, rowData ?? [], metrics), [columns, rowData, metrics]);
  const minWidth = operationGridMinWidth(sizes);
  const narrow = gridWidth != null && gridWidth < minWidth;

  // AG Grid gets plain columns: their widths set from the texts, and the line pinned when the columns do
  // not fit (a pinned column keeps its smallest width; `null` unpins it, as AG Grid keeps a stateful
  // attribute left undefined).
  const columnDefs = useMemo(() => {
    const widths = operationColumnWidths(sizes, narrow ? null : gridWidth);
    const smallest = Object.fromEntries(sizes.map((size) => [size.id, size.min]));
    const leaf = ({ fit, ...col }: OperationColumn<Row>): ColDef<Row> => {
      const id = operationColumnId(col);
      // A status or a method wraps onto its second line; the other texts hold on one.
      const wraps = fit?.kind === 'label' ? { wrapText: true, autoHeight: true } : {};
      const sized: ColDef<Row> = fit ? { ...col, ...wraps, width: widths[id], minWidth: smallest[id] } : col;
      return id === pinnedColumn ? { ...sized, pinned: narrow ? 'left' : null, tooltipValueGetter: nameTooltip } : sized;
    };
    return columns.map((col): ColDef<Row> | ColGroupDef<Row> => ('children' in col ? { ...col, children: col.children.map(leaf) } : leaf(col)));
  }, [columns, sizes, pinnedColumn, narrow, gridWidth]);

  const rows = rowData?.length ?? 0;
  return (
    <Box
      component={AgGridBox}
      sx={{
        ...LIST_SX,
        // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the
        // page and lengthen it.
        position: 'relative',
        maxWidth: operationGridWidth(minWidth) ?? 'none',
        ...(narrow ? { height: `min(70vh, ${NARROW_HEADER_HEIGHT + rows * NARROW_ROW_HEIGHT}px)` } : {}),
      }}
    >
      <AgGridReact<Row>
        {...gridProps}
        rowData={rowData}
        localeText={localeText}
        columnDefs={columnDefs}
        defaultColDef={DEFAULT_COL_DEF}
        domLayout={narrow ? 'normal' : 'autoHeight'}
        tooltipShowMode="whenTruncated"
        onGridSizeChanged={onGridSizeChanged}
      />
    </Box>
  );
}
