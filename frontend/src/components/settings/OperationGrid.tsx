import { useCallback, useMemo, useState } from 'react';
import { Box } from '@mui/material';
import { AgGridReact, type AgGridReactProps } from 'ag-grid-react';
import type { ColDef, GridSizeChangedEvent } from 'ag-grid-community';
import AgGridBox from '../AgGridBox';
import { useAgGridLocaleText } from '../grid/useAgGridLocaleText';

/** The grid's left and right borders. */
const GRID_BORDERS = 2;

/** The smallest width the columns hold together: each column's `minWidth`, or its `width` when it is fixed. */
export function operationGridMinWidth(columns: ReadonlyArray<ColDef>): number {
  return columns.reduce((sum, col) => sum + (col.minWidth ?? col.width ?? 0), 0) + GRID_BORDERS;
}

/** The page frame's width: a grid of few columns lines up with the options above it. */
const FRAME_WIDTH = 880;
/** The room the frame must leave the columns beyond their smallest widths, mostly for the name. */
const NAME_ROOM = 90;

/**
 * The widest the grid gets: the page frame's 880 px when its columns hold there (their smallest widths
 * and some room for the name), otherwise no limit: the grid takes the whole content area.
 */
export function operationGridWidth(columns: ReadonlyArray<ColDef>): number | undefined {
  return operationGridMinWidth(columns) + NAME_ROOM <= FRAME_WIDTH ? FRAME_WIDTH : undefined;
}

/** Headers wrap over several lines rather than widen their column. */
const DEFAULT_COL_DEF: ColDef = { sortable: true, resizable: true, wrapHeaderText: true, autoHeaderHeight: true };

type OperationGridProps<Row> = Omit<AgGridReactProps<Row>, 'columnDefs' | 'defaultColDef' | 'domLayout' | 'onGridSizeChanged' | 'localeText'> & {
  columns: ColDef<Row>[];
  /** The column that names the line (its `colId` or `field`): kept in view when the columns do not fit. */
  pinnedColumn: string;
};

/**
 * The grid of every line under an operation panel. Its columns give their smallest widths and their texts
 * wrap (`kanap-operation-grid`), so they hold within the page; the grid keeps to the frame when they hold
 * there, and takes the whole content area otherwise (`operationGridWidth`). A grid narrower than those widths together
 * keeps the line's name pinned on the left and a height within the screen, so its horizontal scrollbar is
 * in view without going down to the last line.
 */
export default function OperationGrid<Row>({ columns, pinnedColumn, rowData, ...gridProps }: OperationGridProps<Row>) {
  const localeText = useAgGridLocaleText();
  const [gridWidth, setGridWidth] = useState<number | null>(null);
  const onGridSizeChanged = useCallback((event: Pick<GridSizeChangedEvent, 'clientWidth'>) => setGridWidth(event.clientWidth), []);
  const narrow = gridWidth != null && gridWidth < operationGridMinWidth(columns);

  // A pinned column no longer flexes: with no room left, it keeps its smallest width. `null` unpins it,
  // as AG Grid keeps a stateful attribute left undefined.
  const columnDefs = useMemo(() => columns.map((col): ColDef<Row> => {
    if ((col.colId ?? col.field) !== pinnedColumn) return col;
    return { ...col, pinned: narrow ? 'left' : null };
  }), [columns, pinnedColumn, narrow]);

  const rows = rowData?.length ?? 0;
  return (
    <Box
      component={AgGridBox}
      className="kanap-operation-grid"
      sx={{
        // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the
        // page and lengthen it.
        position: 'relative',
        maxWidth: operationGridWidth(columns) ?? 'none',
        // About two lines a row under a wrapped header, never taller than most of the screen.
        ...(narrow ? { height: `min(70vh, ${96 + rows * 56}px)` } : {}),
      }}
    >
      <AgGridReact<Row>
        {...gridProps}
        rowData={rowData}
        localeText={localeText}
        columnDefs={columnDefs}
        defaultColDef={DEFAULT_COL_DEF}
        domLayout={narrow ? 'normal' : 'autoHeight'}
        onGridSizeChanged={onGridSizeChanged}
      />
    </Box>
  );
}
