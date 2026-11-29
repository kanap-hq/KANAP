import { useCallback, useMemo, useState } from 'react';
import { Box } from '@mui/material';
import { AgGridReact, type AgGridReactProps } from 'ag-grid-react';
import type { ColDef, ColGroupDef, GridSizeChangedEvent } from 'ag-grid-community';
import AgGridBox from '../AgGridBox';
import { useAgGridLocaleText } from '../grid/useAgGridLocaleText';

/**
 * A column of an operation grid. `room` shares the grid's width beyond the columns' smallest widths: each
 * column with it takes its `parts` of the room, up to its `max` width; a column without it keeps its own
 * `width` (or `flex`).
 */
export type OperationColumn<Row = any> = ColDef<Row> & { room?: { parts: number; max?: number } };
/** A column, or a group of columns under one title. */
export type OperationColumnDef<Row = any> = OperationColumn<Row> | (Omit<ColGroupDef<Row>, 'children'> & { children: OperationColumn<Row>[] });

const isGroup = <Row,>(col: OperationColumnDef<Row>): col is Extract<OperationColumnDef<Row>, { children: unknown }> => 'children' in col;
const leavesOf = <Row,>(columns: ReadonlyArray<OperationColumnDef<Row>>): OperationColumn<Row>[] => columns.flatMap((col) => (isGroup(col) ? col.children : [col]));
const idOf = (col: ColDef) => col.colId ?? col.field ?? '';
const smallestOf = (col: ColDef) => col.minWidth ?? col.width ?? 0;

/** The grid's left and right borders. */
const GRID_BORDERS = 2;

/** The smallest width the columns hold together: each column's `minWidth`, or its `width` when it is fixed. */
export function operationGridMinWidth(columns: ReadonlyArray<OperationColumnDef>): number {
  return leavesOf(columns).reduce((sum, col) => sum + smallestOf(col), 0) + GRID_BORDERS;
}

/** The page frame's width: a grid of few columns lines up with the options above it. */
const FRAME_WIDTH = 880;
/** The room the frame must leave the columns beyond their smallest widths, mostly for the name. */
const NAME_ROOM = 90;

/**
 * The widest the grid gets: the page frame's 880 px when its columns hold there (their smallest widths
 * and some room for the name), otherwise no limit: the grid takes the whole content area.
 */
export function operationGridWidth(columns: ReadonlyArray<OperationColumnDef>): number | undefined {
  return operationGridMinWidth(columns) + NAME_ROOM <= FRAME_WIDTH ? FRAME_WIDTH : undefined;
}

/**
 * The widths of the columns that share the room (`room`), by id, in a grid `gridWidth` wide (its smallest
 * widths before it is measured). Each takes its parts of the room beyond the smallest widths; one that
 * reaches its `max` stops there and leaves its parts to the others. Each share is rounded down and the
 * pixels left go to the first column without a `max` (the line), so the columns fill the grid exactly.
 */
export function operationColumnWidths(columns: ReadonlyArray<OperationColumnDef>, gridWidth: number | null): Record<string, number> {
  const sharing = leavesOf(columns).filter((col) => col.room);
  const widths: Record<string, number> = Object.fromEntries(sharing.map((col) => [idOf(col), smallestOf(col)]));
  let room = gridWidth == null ? 0 : gridWidth - operationGridMinWidth(columns);
  if (room <= 0) return widths;
  const total = room;
  let open = sharing;
  for (;;) {
    const parts = open.reduce((sum, col) => sum + col.room!.parts, 0);
    if (parts === 0) break;
    const capped = open.filter((col) => col.room!.max != null && smallestOf(col) + (room * col.room!.parts) / parts >= col.room!.max!);
    if (capped.length === 0) {
      for (const col of open) widths[idOf(col)] = Math.floor(smallestOf(col) + (room * col.room!.parts) / parts);
      break;
    }
    for (const col of capped) {
      widths[idOf(col)] = col.room!.max!;
      room -= col.room!.max! - smallestOf(col);
    }
    open = open.filter((col) => !capped.includes(col));
  }
  const given = sharing.reduce((sum, col) => sum + widths[idOf(col)] - smallestOf(col), 0);
  const line = sharing.find((col) => col.room!.max == null);
  if (line) widths[idOf(line)] += total - given;
  return widths;
}

/** Headers wrap over several lines rather than widen their column. */
const DEFAULT_COL_DEF: ColDef = { sortable: true, resizable: true, wrapHeaderText: true, autoHeaderHeight: true };

/** The header in the narrow layout (a group title, then a column title on two lines), and a row on one or two lines. */
const NARROW_HEADER_HEIGHT = 88;
const NARROW_ROW_HEIGHT = 40;

/**
 * The list style, carried with the grid. Doubled (`&&`), it wins over the theme class on the same element
 * whatever order the style sheets load in. Every cell reads on 20 px lines with 8 px above and below: a
 * row on one line keeps its 38 px (1 + 8 + 20 + 8 + 1), and a cell on one line shares its first line with
 * a cell on several. A word longer than its column is hyphenated in the page's language, then broken,
 * rather than cut. Group titles take the look of the column titles.
 */
const LIST_SX = {
  '&&': {
    '--ag-cell-horizontal-padding': '10px',
    '& .ag-cell': { lineHeight: '20px', paddingTop: '8px', paddingBottom: '8px' },
    '& .ag-cell-wrap-text, & .ag-header-cell-wrap-text .ag-header-cell-text': { hyphens: 'auto', overflowWrap: 'anywhere' },
    '& .ag-header-group-text': { fontSize: '11px', fontWeight: 500 },
  },
} as const;

type OperationGridProps<Row> = Omit<AgGridReactProps<Row>, 'columnDefs' | 'defaultColDef' | 'domLayout' | 'onGridSizeChanged' | 'localeText'> & {
  columns: OperationColumnDef<Row>[];
  /** The column that names the line (its `colId` or `field`), out of any group: kept in view when the columns do not fit. */
  pinnedColumn: string;
};

/**
 * The grid of every line under an operation panel. Its columns give their smallest widths and share the
 * room beyond them (`operationColumnWidths`); their texts wrap, so they hold within the page. The grid
 * keeps to the frame when they hold there, and takes the whole content area otherwise
 * (`operationGridWidth`). A grid narrower than its columns' smallest widths keeps the line's name pinned
 * on the left and a height within the screen, so its horizontal scrollbar is in view without going down
 * to the last line.
 */
export default function OperationGrid<Row>({ columns, pinnedColumn, rowData, ...gridProps }: OperationGridProps<Row>) {
  const localeText = useAgGridLocaleText();
  const [gridWidth, setGridWidth] = useState<number | null>(null);
  const onGridSizeChanged = useCallback((event: Pick<GridSizeChangedEvent, 'clientWidth'>) => setGridWidth(event.clientWidth), []);
  const narrow = gridWidth != null && gridWidth < operationGridMinWidth(columns);

  // AG Grid gets plain columns: their widths set from the room, and the line pinned when the columns do
  // not fit (a pinned column keeps its smallest width; `null` unpins it, as AG Grid keeps a stateful
  // attribute left undefined).
  const columnDefs = useMemo(() => {
    const widths = operationColumnWidths(columns, narrow ? null : gridWidth);
    const leaf = ({ room, ...col }: OperationColumn<Row>): ColDef<Row> => {
      const sized = room ? { ...col, width: widths[idOf(col)] } : col;
      return idOf(col) === pinnedColumn ? { ...sized, pinned: narrow ? 'left' : null } : sized;
    };
    return columns.map((col): ColDef<Row> | ColGroupDef<Row> => (isGroup(col) ? { ...col, children: col.children.map(leaf) } : leaf(col)));
  }, [columns, pinnedColumn, narrow, gridWidth]);

  const rows = rowData?.length ?? 0;
  return (
    <Box
      component={AgGridBox}
      sx={{
        ...LIST_SX,
        // AG Grid places its screen reader helpers against this box: unpositioned, they sit under the
        // page and lengthen it.
        position: 'relative',
        maxWidth: operationGridWidth(columns) ?? 'none',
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
        onGridSizeChanged={onGridSizeChanged}
      />
    </Box>
  );
}
