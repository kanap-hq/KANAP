import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Box,
  Alert,
  Stack,
  TextField,
  Button,
  Popover,
  FormControlLabel,
  Checkbox,
  Typography,
  Divider,
  IconButton,
  RadioGroup,
  Radio,
  CircularProgress,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { AgGridReact } from 'ag-grid-react';
import type {
  ColDef,
  GridReadyEvent,
  IDatasource,
  IGetRowsParams,
  GetRowIdParams,
  SortModelItem,
  ColumnState,
} from 'ag-grid-community';
import { useTranslation } from 'react-i18next';
import useDebouncedValue from '../hooks/useDebouncedValue';
import ClearableColumnFloatingFilter from './ClearableColumnFloatingFilter';
import DateFloatingFilter from './DateFloatingFilter';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTenant } from '../tenant/TenantContext';
import { useThemeMode } from '../config/ThemeContext';
import GridFooter, { GRID_FOOTER_GAP, GRID_FOOTER_LINE_HEIGHT } from './grid/GridFooter';
import { useAgGridLocaleText } from './grid/useAgGridLocaleText';
import {
  StatusScopeColumnFilter,
  StatusScopeContext,
  StatusScopeFloatingFilter,
  columnFollowsStatusScope,
  scopeOfStatusModel,
} from './grid/statusScopeFilter';
import { STATUS_SCOPE_PARAM, statusScopeParams } from '../utils/statusScopeParams';
import {
  cachedListContextId,
  filtersNeedContext,
  getWithListContext,
  isListContextNotFound,
  listKeyOf,
  loadListContext,
  parseListFilters,
  saveListContext,
  setListFiltersParam,
  takeLostListFilters,
  withClearedDefaults,
} from '../lib/listContext';
import { getApiErrorMessage } from '../utils/apiErrorMessage';
import { foldText } from '../utils/foldText';
import { fieldResetSx } from '../theme/formSx';
import { GRID_DATE_COMPONENTS } from './GridDateField';
import { SampleDataWorkContext } from './onboarding/sampleDataWork';
import { subscribeStepLineHeight } from './onboarding/stepLineHeight';

// AG Grid merges a column's filterParams into defaultColDef's, so each set names its own default
// option: the text filters' `contains` is not a date or number operator. A filter reset (Clear, a
// model without this column, Reset columns) sets the operator back to the default; one it does not
// offer is ignored, the previous operator stays, and an operator without a value ("Blank") then
// stays applied: the filter could not be removed.
const DATE_FILTER_PARAMS = {
  suppressAndOrCondition: true,
  maxNumConditions: 1,
  buttons: ['clear'],
  filterOptions: ['equals', 'notEqual', 'lessThan', 'greaterThan', 'inRange', 'blank', 'notBlank'],
  defaultOption: 'equals',
};

const NUMBER_FILTER_PARAMS = {
  suppressAndOrCondition: true,
  maxNumConditions: 1,
  buttons: ['clear'],
  filterOptions: ['equals', 'notEqual', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual', 'inRange', 'blank', 'notBlank'],
  defaultOption: 'equals',
};

type ServerResponse<T> = { items: T[]; total: number; page: number; limit: number };
/** A list request without its paging, and the row count it answered. */
export type ListRequest = { params: Record<string, unknown>; total: number };

/** What the grid says over its body: an empty list, or a workspace being erased or loaded. */
const bodyNoteSx = {
  position: 'absolute',
  left: 0,
  right: 0,
  top: '50%',
  transform: 'translateY(-50%)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 0.5,
  px: 2,
  textAlign: 'center',
  pointerEvents: 'none',
  zIndex: 1,
} as const;

export type StatusScope = 'enabled' | 'disabled' | 'invited' | 'all';
const DEFAULT_STATUS_SCOPES: StatusScope[] = ['all', 'enabled', 'disabled'];

export type EnhancedColDef<T> = ColDef<T> & {
  required?: boolean; // cannot be hidden
  defaultHidden?: boolean; // hidden by default
  category?: string; // for grouping in chooser
  /**
   * The page has no use for this column now (the library of a list of one library): it leaves the
   * grid and the chooser, and comes back as the person had left it, shown or hidden. Not `hide`,
   * which would apply again each time the page hands its columns to the grid.
   */
  unused?: boolean;
  /**
   * The person does not read the names of this column, which the page neither filters nor sorts: a
   * filter on it in a link or a saved context is dropped, where it would empty the list unseen.
   */
  withheld?: boolean;
};

export type ServerDataGridProps<T> = {
  columns: EnhancedColDef<T>[];
  endpoint: string; // e.g., '/companies'
  queryKey: string; // kept for API parity with callers; not used internally now
  getRowId?: (row: T) => string | number;
  cacheBlockSize?: number; // how many rows per server request
  enableSearch?: boolean; // deprecated with floating filters; kept for compatibility
  defaultSort?: { field: string; direction: 'ASC' | 'DESC' };
  extraParams?: Record<string, any>;
  /**
   * The page narrows the list through `extraParams` (a control of its own, off its default value):
   * the list then counts as filtered, for the empty line and for "Reset filters".
   */
  extraNarrows?: boolean;
  /** Called by "Reset filters" and by the empty list's "Clear all": the page resets its own controls. */
  onResetFilters?: () => void;
  /** Parameters added to a request that carries a search, from its text (`q`). */
  searchParams?: (q: string) => Record<string, unknown>;
  refreshKey?: number | string; // bump to refresh grid after mutations
  initialFilterModel?: any; // deprecated: prefer `initialState`
  initialState?: any; // AG Grid initialState, applied once at grid creation
  /** The filters the page starts on without a link (open tasks, applications not retired): Reset filters goes back to them. */
  defaultFilterModel?: Record<string, unknown> | null;
  /**
   * Reset filters also puts the sort back to `defaultSort`. Off by default, so a list keeps the
   * sort the user chose.
   */
  resetSortOnReset?: boolean;
  enableColumnChooser?: boolean; // default: true
  requiredColumns?: string[]; // columns that cannot be hidden
  defaultHiddenColumns?: string[]; // columns hidden by default
  /** Shows the hidden columns the starting filters narrow (a link's filter on a column hidden by default). */
  showFilteredColumns?: boolean;
  /**
   * With `showFilteredColumns`: the column the shown ones go right after (the name column), so they
   * are on screen when the list opens; without it they keep their place in the layout.
   */
  filteredColumnsAfter?: string;
  columnPreferencesKey?: string; // localStorage key for persistence
  /**
   * Version of this grid's saved layout. A layout stored as a bare list, or under an older
   * version, is dropped once and the default layout returns. Grids that omit it keep the bare list.
   */
  columnLayoutVersion?: number;
  /**
   * What this grid's saved layout was made under (a setting its default columns come from),
   * stored next to the layout. A layout saved under another value goes through `migrate` when it
   * is loaded, with the value it was saved under (null: saved before the grid had a stamp).
   */
  columnLayoutStamp?: ColumnLayoutStamp;
  onColumnStateChange?: (columnState: ColumnState[]) => void; // callback for external state management
  onCellClicked?: (event: any) => void; // optional cell click handler
  onGridApiReady?: (gridApi: any) => void; // callback to provide grid API reference to parent
  onQueryStateChange?: (state: { sort: string; filterModel: any; q: string; statusScope?: StatusScope }) => void; // notify parent when sort/filter/search change
  /** The filtered row count from the latest page response. */
  onTotalChange?: (total: number) => void;
  /**
   * The list request behind the rows on screen (search, filters, Show scope, sort, extra and column
   * parameters; no paging) and its row count, after each first page loads: the CSV export follows it.
   */
  onListRequestChange?: (request: ListRequest) => void;
  /** The first page of the list answer, with its extra fields (counts, a flag for a column). */
  onListAnswer?: (answer: Record<string, unknown>) => void;
  pinnedBottomRowData?: any[]; // optional pinned totals row(s)
  enableRowSelection?: boolean; // enable multi-row selection with checkboxes (default: false)
  /** With row selection: the rows the person may act on. The others show no checkbox. Keep it stable. */
  isRowSelectable?: (row: T) => boolean;
  onSelectionChanged?: (selectedRows: T[]) => void; // callback when selection changes
  statusScopeConfig?: {
    columnField?: string;
    defaultScope?: StatusScope;
    scopes?: StatusScope[]; // radio options, in display order; default ['all', 'enabled', 'disabled']
  };
  enablePagination?: boolean;
  paginationPageSize?: number;
  toolbarExtras?: React.ReactNode;
  showRowCount?: boolean;
  /** With `showRowCount`: the total row's text from the list answer (its `total` and other counts). */
  rowCountText?: (answer: { total: number } & Record<string, unknown>) => string;
  /**
   * Parameters of the page requests only (not of the filter values or totals), computed from the
   * column state, e.g. the FTE columns shown. A change of their value reloads the rows.
   */
  pageParams?: (columnState: ColumnState[]) => Record<string, string | undefined>;
  /**
   * The list's endpoints honour a set filter in exclude mode (`mode: 'exclude'`, the values left
   * unticked from "All"). Off by default: a list whose set filter code reads `values` as the ticked
   * values answers 400 to it.
   */
  setFilterExcludeMode?: boolean;
  /**
   * What an empty list says when nothing narrows it beyond the filters the page opens on (one line,
   * with the page's create action when the user may create). Default: "No results". A search, a
   * filter other than those opening filters, or a Show scope other than the default keeps the
   * filtered message and its way out.
   */
  emptyState?: React.ReactNode;
  /** What a filtered empty list says when the page knows why, with its own way out. Default: the filtered message and Clear all. */
  filteredEmptyState?: React.ReactNode;
  /** A class for one row, from its data (a muted row when it stays out of the alerts). */
  getRowClass?: (params: { data?: T }) => string | string[] | undefined;
  /**
   * Under the grid, about its totals (amounts the totals leave out). It wraps, and the grid gives
   * it room within the viewport while it is set; without it the grid keeps its full height.
   */
  footer?: React.ReactNode;
  /**
   * What a failed read says in place of the general error line, from its error (a refusal the page
   * words itself, with its own way out). Null keeps the general line.
   */
  renderLoadError?: (error: Error) => React.ReactNode | null;
  /**
   * The `sort` the server gets for the grid's sort (`colId:DIR`), when a column sorts on another field
   * than its id. The address, the saved views and `onQueryStateChange` keep the column id.
   */
  serverSort?: (sort: string) => string;
};

function parseSortParam(sortModel: SortModelItem[] | undefined, fallback: { field: string; direction: 'ASC' | 'DESC' }) {
  if (sortModel && sortModel.length > 0) {
    const s = sortModel[0];
    return `${s.colId}:${(s.sort || 'desc').toUpperCase()}`;
  }
  return `${fallback.field}:${fallback.direction}`;
}

/**
 * The grid's sort, from the column state: the sorted columns by sort index. AG Grid 32 has no
 * public `getSortModel`, so reading the sort anywhere else returns nothing.
 */
export function gridSortModel(gridApi: { getColumnState?: () => ColumnState[] } | null | undefined): SortModelItem[] {
  const state = (gridApi?.getColumnState?.() ?? []) as ColumnState[];
  return state
    .filter((col) => !!col.colId && (col.sort === 'asc' || col.sort === 'desc'))
    .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
    .map((col) => ({ colId: col.colId, sort: col.sort as 'asc' | 'desc' }));
}

/** The grid's sort as the API's `sort` parameter (`field:ASC`), the fallback when nothing is sorted. */
export function gridSortParam(
  gridApi: { getColumnState?: () => ColumnState[] } | null | undefined,
  fallback: { field: string; direction: 'ASC' | 'DESC' },
): string {
  return parseSortParam(gridSortModel(gridApi), fallback);
}

function parseUrlSort(sortFromUrl: string | null | undefined, fallback: { field: string; direction: 'ASC' | 'DESC' }) {
  const raw = sortFromUrl || `${fallback.field}:${fallback.direction}`;
  const [field, dir] = String(raw).split(':');
  const sort = (dir ?? fallback.direction).toLowerCase() === 'asc' ? 'asc' : 'desc';
  return [{ colId: field, sort }] as SortModelItem[];
}

/**
 * Saved layout merged with the current columns: saved columns keep their saved order and settings,
 * columns the layout does not know yet go right after their nearest predecessor in the default
 * order (at the start when none precedes them), and columns that no longer exist are dropped.
 */
/**
 * Row selection for the infinite model. The header checkbox exists only for the client and server
 * models: leaving the default on prints a warning and draws nothing. Row checkboxes stay.
 */
export function gridRowSelection(enableRowSelection: boolean): {
  mode: 'singleRow' | 'multiRow';
  checkboxes: boolean;
  headerCheckbox?: boolean;
  enableClickSelection: boolean;
} {
  if (!enableRowSelection) {
    return { mode: 'singleRow', checkboxes: false, enableClickSelection: false };
  }
  return { mode: 'multiRow', checkboxes: true, headerCheckbox: false, enableClickSelection: false };
}

/** AG Grid's width for a column that declares neither `width` nor `flex`. */
const AG_GRID_DEFAULT_COLUMN_WIDTH = 200;

/** A flex column with no minimum of its own stays wide enough to read its header ("Nom", "Total"). */
export const FLEX_COLUMN_MIN_WIDTH = 160;

export function columnMinWidth(col: { minWidth?: number | null; flex?: number | null; width?: number | null }): number | undefined {
  if (typeof col.minWidth === 'number') return col.minWidth;
  if (typeof col.flex === 'number' && col.flex > 0) return FLEX_COLUMN_MIN_WIDTH;
  return undefined;
}

/** The least width a list gives a date column with a filter: "> 31 Dec 24" reads whole under its header. */
const DATE_FILTER_COLUMN_WIDTH = 160;

/** The width a column opens with. A width the person saved is theirs. */
function columnWidth(col: { width?: number | null; filter?: unknown }): number | undefined {
  if (!col.width) return undefined;
  return col.filter === 'agDateColumnFilter' ? Math.max(col.width, DATE_FILTER_COLUMN_WIDTH) : col.width;
}

/** A stored width below the column's minimum is lifted. Widths without a minimum stay as saved. */
export function floorSavedColumnWidths(
  state: ColumnState[],
  minWidthById: ReadonlyMap<string, number>,
): ColumnState[] {
  return state.map((col) => {
    const min = col.colId ? minWidthById.get(col.colId) : undefined;
    if (min == null || col.width == null || col.width >= min) return col;
    return { ...col, width: min };
  });
}

/** AG Grid's own id for a column: `colId` first. The layout, the chooser and the filters are keyed by it. */
function columnId(col: { colId?: string; field?: string }): string {
  return col.colId || col.field || '';
}

export function mergeSavedColumnState(savedState: ColumnState[], defaultState: ColumnState[]): ColumnState[] {
  const defaultById = new Map<string | null | undefined, ColumnState>();
  for (const d of defaultState) defaultById.set(d.colId, d);

  const merged: ColumnState[] = [];
  for (const s of savedState) {
    const d = defaultById.get(s.colId);
    if (d) merged.push({ ...d, ...s, hide: s.hide ?? d.hide });
  }

  const known = new Set(merged.map((c) => c.colId));
  let previous: string | null | undefined;
  for (const d of defaultState) {
    if (!known.has(d.colId)) {
      const at = previous === undefined ? 0 : merged.findIndex((c) => c.colId === previous) + 1;
      merged.splice(at, 0, d);
      known.add(d.colId);
    }
    previous = d.colId;
  }
  return merged;
}

/**
 * The filter model without the filters of the given columns, or null when none of them had one.
 * AG Grid keeps filtering on a hidden column: without this, a list stays narrowed by a filter
 * nobody can see, clear or link to anymore.
 */
export function withoutColumnFilters(
  model: Record<string, unknown> | null | undefined,
  colIds: readonly string[],
): Record<string, unknown> | null {
  const next = { ...(model ?? {}) };
  let changed = false;
  for (const colId of colIds) {
    if (colId && Object.prototype.hasOwnProperty.call(next, colId)) {
      delete next[colId];
      changed = true;
    }
  }
  return changed ? next : null;
}

/**
 * Frees AG Grid's request slot held by a superseded block request, without touching rows, row count
 * or error. AG Grid counts a block load as running until one of its callbacks is called, and the
 * grid allows one at a time (`maxConcurrentDatasourceRequests`), so a request answered by neither
 * would stop every later load. A superseded request always belongs to a block AG Grid has already
 * dropped (cache reset by a sort or filter, purge by the reset effect, grid destroyed): AG Grid 32
 * ignores the callback of such a block (`RowNodeBlock.isRequestMostRecentAndLive`) apart from
 * freeing the slot, so nothing shows as failed.
 */
function releaseSupersededBlock(params: IGetRowsParams) {
  params.failCallback();
}

/** The sort and filter a block request was asked with, comparable with the grid's current ones. */
function blockQueryKey(sortModel: SortModelItem[] | undefined, filterModel: unknown): string {
  return JSON.stringify([(sortModel ?? []).map((s) => [s.colId, s.sort]), filterModel ?? {}]);
}

/** A filter model as comparable text: keys sorted, and the values of a set filter in any order. */
function filterModelKey(model: unknown): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      const items = value.map(canonical);
      return items.every((item) => item === null || typeof item !== 'object') ? [...items].sort() : items;
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
    }
    return value;
  };
  return JSON.stringify(canonical(model ?? {}));
}

/** Date columns: date models from both the filter menu and the box under the header. */
/**
 * The layout to save while some columns are shown for this visit only (a link's filters): those
 * columns stay hidden, at the place they had before (the visit moved them next to the name column).
 */
export function layoutWithoutRevealed(state: ColumnState[], revealed: ReadonlySet<string>, before: ColumnState[]): ColumnState[] {
  const kept = state.filter((col) => !col.colId || !revealed.has(col.colId));
  const result = [...kept];
  const beforeIds = before.map((col) => col.colId);
  for (const colId of beforeIds) {
    if (!colId || !revealed.has(colId)) continue;
    const current = state.find((col) => col.colId === colId);
    const entry = { ...(before.find((col) => col.colId === colId) ?? current ?? { colId }), ...(current ? { width: current.width } : {}), hide: true };
    // After the nearest column that came before it in the earlier layout and is still saved.
    const index = beforeIds.indexOf(colId);
    let at = 0;
    for (let i = index - 1; i >= 0; i -= 1) {
      const found = result.findIndex((col) => col.colId === beforeIds[i]);
      if (found >= 0) { at = found + 1; break; }
    }
    result.splice(at, 0, entry);
  }
  // A revealed column the earlier layout did not hold: hidden, where it is now.
  for (const col of state) {
    if (col.colId && revealed.has(col.colId) && !result.some((other) => other.colId === col.colId)) result.push({ ...col, hide: true });
  }
  return result;
}

/**
 * A date column filtered with date models (the menu's date filter). The box under the header shows
 * the filter in signs, every condition included, opens the menu on a click and clears in one click
 * (`DateFloatingFilter`). The grid gives a column with the bare `agDateColumnFilter` the same.
 */
export const DATE_COLUMN_FILTER = {
  filter: 'agDateColumnFilter',
  filterParams: DATE_FILTER_PARAMS,
  floatingFilterComponent: DateFloatingFilter,
} as const;

/**
 * A date column whose filter takes two conditions joined by AND or OR: End of validity on the budget
 * lists, which a report link narrows to "blank, or after 31 December" (the lines still active on
 * 1 January of the report's first year), and which the user can read and change in the filter.
 */
export const DATE_COLUMN_FILTER_TWO_CONDITIONS = {
  ...DATE_COLUMN_FILTER,
  filterParams: { ...DATE_FILTER_PARAMS, suppressAndOrCondition: false, maxNumConditions: 2 },
} as const;

export type ColumnLayoutStamp = {
  value: string;
  migrate: (saved: ColumnState[], savedStamp: string | null) => ColumnState[];
};

/**
 * The saved layout a grid should apply. Without a version, the bare list every grid stored.
 * With one, only `{ v, columns }` of that version: a bare list or an older version is dropped.
 */
function readSavedColumnState(raw: string, version: number | undefined): ColumnState[] | null {
  const parsed = JSON.parse(raw) as unknown;
  if (version == null) return Array.isArray(parsed) ? parsed as ColumnState[] : null;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const stored = parsed as { v?: unknown; columns?: unknown };
  return stored.v === version && Array.isArray(stored.columns) ? stored.columns as ColumnState[] : null;
}

// Column state management hook
function useColumnState(
  key: string | undefined,
  columns: EnhancedColDef<any>[],
  requiredColumns: string[] = [],
  defaultHiddenColumns: string[] = [],
  tenantSlug?: string,
  userId?: string,
  layoutVersion?: number,
  stamp?: ColumnLayoutStamp,
) {
  const legacyKey = key ? `grid-columns-${key}` : null;
  const scopedKey = key && tenantSlug && userId
    ? `grid-columns:${tenantSlug}:${userId}:${key}`
    : null;

  // One-time migration: copy legacy key → scoped key, then delete legacy
  if (scopedKey && legacyKey) {
    try {
      if (!localStorage.getItem(scopedKey) && localStorage.getItem(legacyKey)) {
        localStorage.setItem(scopedKey, localStorage.getItem(legacyKey)!);
        localStorage.removeItem(legacyKey);
      }
    } catch { /* ignore */ }
  }

  const getStorageKey = () => scopedKey ?? legacyKey;
  // The person's own choice for each column, hidden or not: what an `unused` column, hidden by the
  // page, is saved as and comes back to.
  const hiddenByChoiceRef = useRef(new Map<string, boolean>());
  const isUnused = (colId: string | null | undefined) => columns.some((col) => col.unused && columnId(col) === colId);
  /** The person's layout as the grid shows it: the unused columns hidden. */
  const shownLayout = (layout: ColumnState[]): ColumnState[] => {
    hiddenByChoiceRef.current = new Map(layout.map((col) => [String(col.colId), !!col.hide]));
    return layout.map((col) => (isUnused(col.colId) ? { ...col, hide: true } : col));
  };
  // The stamp the layout in the grid was loaded under: a save writes that one, so a stamp that
  // changes while the grid is open still finds a layout to migrate.
  const loadedStampRef = useRef<string | null>(stamp?.value ?? null);

  const getDefaultColumnState = useCallback((): ColumnState[] => {
    return columns.map(col => {
      const id = columnId(col);
      const named = [id, col.field || id];
      const isRequired = col.required || named.some((name) => requiredColumns.includes(name));
      const isDefaultHidden = col.defaultHidden || named.some((name) => defaultHiddenColumns.includes(name));
      
      return {
        colId: id,
        hide: isRequired ? false : isDefaultHidden,
        pinned: col.pinned || undefined,
        // The width AG Grid gives a column that declares none, so a reset undoes a resize there too.
        width: columnWidth(col) || (col.flex ? undefined : AG_GRID_DEFAULT_COLUMN_WIDTH),
        // Gives a flex column its share again after the user resized it (AG Grid then drops its flex).
        flex: col.flex ?? null,
      };
    });
  }, [columns, requiredColumns, defaultHiddenColumns]);

  const readLayout = useCallback((): ColumnState[] => {
    const storageKey = getStorageKey();
    if (!storageKey) return getDefaultColumnState();
    // Every caller applies what this returns to the grid: the layout there is under this stamp.
    if (stamp) loadedStampRef.current = stamp.value;

    try {
      const saved = localStorage.getItem(storageKey);
      if (!saved) return getDefaultColumnState();

      const savedState = readSavedColumnState(saved, layoutVersion);
      if (!savedState) {
        // An older layout is ignored once: the key goes, and the default layout returns.
        if (layoutVersion != null) localStorage.removeItem(storageKey);
        return getDefaultColumnState();
      }
      const defaultState = getDefaultColumnState();
      let layout = savedState;
      if (stamp) {
        const savedStamp = localStorage.getItem(`${storageKey}:stamp`);
        if (savedStamp !== stamp.value) layout = stamp.migrate(savedState, savedStamp);
      }

      // Helper to compute hide respecting required columns
      const applyRequired = (col: ColumnState): ColumnState => {
        const field = col.colId || '';
        const isRequired = columns.find(c => columnId(c) === field)?.required || requiredColumns.includes(field);
        return {
          ...col,
          hide: isRequired ? false : col.hide,
        };
      };

      const minWidthById = new Map<string, number>();
      for (const column of columns) {
        const id = columnId(column);
        const min = columnMinWidth(column);
        if (id && min != null) minWidthById.set(id, min);
      }
      return floorSavedColumnWidths(mergeSavedColumnState(layout, defaultState).map(applyRequired), minWidthById);
    } catch (e) {
      console.warn('Failed to load column state from localStorage:', e);
      return getDefaultColumnState();
    }
  }, [getStorageKey, getDefaultColumnState, columns, requiredColumns, layoutVersion, stamp]);

  const loadColumnState = () => shownLayout(readLayout());

  const saveColumnState = useCallback((shown: ColumnState[]) => {
    const storageKey = getStorageKey();
    if (!storageKey) return;
    
    try {
      const state = shown.map((col) => (isUnused(col.colId) ? { ...col, hide: hiddenByChoiceRef.current.get(String(col.colId)) } : col));
      hiddenByChoiceRef.current = new Map(state.map((col) => [String(col.colId), !!col.hide]));
      const payload = layoutVersion == null ? state : { v: layoutVersion, columns: state };
      localStorage.setItem(storageKey, JSON.stringify(payload));
      if (loadedStampRef.current != null) localStorage.setItem(`${storageKey}:stamp`, loadedStampRef.current);
    } catch (e) {
      console.warn('Failed to save column state to localStorage:', e);
    }
  }, [getStorageKey, layoutVersion, columns]);

  const resetColumnState = useCallback(() => {
    const storageKey = getStorageKey();
    if (storageKey) {
      try {
        localStorage.removeItem(storageKey);
      } catch (e) {
        console.warn('Failed to remove column state from localStorage:', e);
      }
    }
    return shownLayout(getDefaultColumnState());
  }, [getStorageKey, getDefaultColumnState, columns]);

  return {
    isHidden: (colId: string) => isUnused(colId) || !!hiddenByChoiceRef.current.get(colId),
    loadColumnState,
    saveColumnState,
    resetColumnState,
    getDefaultColumnState,
  };
}

export default function ServerDataGrid<T extends { id?: string | number }>({
  columns,
  endpoint,
  queryKey: _queryKey,
  getRowId,
  cacheBlockSize = 50,
  enableSearch = true,
  defaultSort = { field: 'created_at', direction: 'DESC' },
  extraParams = {},
  searchParams,
  refreshKey,
  initialFilterModel,
  initialState,
  defaultFilterModel,
  resetSortOnReset = false,
  enableColumnChooser = true,
  requiredColumns = [],
  defaultHiddenColumns = [],
  showFilteredColumns = false,
  filteredColumnsAfter,
  columnPreferencesKey,
  columnLayoutVersion,
  columnLayoutStamp,
  onColumnStateChange,
  onCellClicked,
  onGridApiReady,
  onQueryStateChange,
  onTotalChange,
  onListRequestChange,
  onListAnswer,
  pinnedBottomRowData,
  enableRowSelection = false,
  isRowSelectable,
  onSelectionChanged,
  statusScopeConfig,
  enablePagination = false,
  paginationPageSize,
  toolbarExtras,
  showRowCount,
  rowCountText,
  pageParams,
  setFilterExcludeMode = false,
  emptyState,
  filteredEmptyState,
  footer,
  renderLoadError,
  serverSort,
  getRowClass,
  extraNarrows = false,
  onResetFilters,
}: ServerDataGridProps<T>) {
  const { t } = useTranslation(['common', 'grid']);
  const { profile } = useAuth();
  const { tenantSlug } = useTenant();
  const { resolvedMode } = useThemeMode();
  // The workspace is being erased or loaded: the rows on screen, or their absence, mean nothing.
  const sampleDataWork = useContext(SampleDataWorkContext);
  const waiting = sampleDataWork !== false;

  // Column state management
  const columnStateManager = useColumnState(columnPreferencesKey, columns, requiredColumns, defaultHiddenColumns, tenantSlug ?? undefined, profile?.id, columnLayoutVersion, columnLayoutStamp);
  const [currentColumnState, setCurrentColumnState] = useState<ColumnState[]>(() => columnStateManager.loadColumnState());

  // Determine which column gets the row-count label (first column on screen with a field and without a
  // valueFormatter: a column without a field, a box column, would show no value)
  // The page's own pinned totals (per column): the total label then keeps to its column.
  const hasPinnedTotals = !!pinnedBottomRowData && pinnedBottomRowData.length > 0;
  const rowCountField = useMemo(() => {
    if (!showRowCount) return '';
    const shown = currentColumnState.map(({ colId, hide }) => (hide ? undefined : columns.find(c => columnId(c) === colId)));
    const col = shown.find(c => c?.field && !c.valueFormatter) || columns[0];
    return col?.field || col?.colId || '';
  }, [showRowCount, columns, currentColumnState]);

  const localeText = useAgGridLocaleText();

  // The status column of a list with a Show scope shows that scope as its filter (one value for
  // both), when every status its filter offers is a scope of the list.
  const offeredScopesKey = (statusScopeConfig?.scopes ?? DEFAULT_STATUS_SCOPES).join(',');
  const scopeColumnField = useMemo(() => {
    if (!statusScopeConfig) return null;
    const field = statusScopeConfig.columnField ?? 'status';
    const column = columns.find((col) => (col.field || col.colId) === field);
    return column && columnFollowsStatusScope(column.filterParams, offeredScopesKey.split(',') as StatusScope[]) ? field : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!statusScopeConfig, statusScopeConfig?.columnField, offeredScopesKey, columns]);

  // Process columns to move custom properties to context to avoid AG Grid warnings
  const processedColumns = useMemo(() => {
    return columns.map(col => {
      const { required, defaultHidden, category, unused, withheld, ...agGridCol } = col;

      const field = col.field || col.colId || '';

      if (field === scopeColumnField) {
        agGridCol.filter = StatusScopeColumnFilter;
        agGridCol.floatingFilterComponent = StatusScopeFloatingFilter;
        delete agGridCol.filterParams;
      }

      // AG Grid replaces (does not merge) defaultColDef.filterParams with the column's own, so a date or
      // number column without filterParams would inherit the text options above ("contains"…): the
      // floating filter would offer nonsense operators and a deep-linked date model would be rewritten
      // to `contains` and silently ignored by the API. Give those columns their own operator set.
      if (!agGridCol.filterParams) {
        if (agGridCol.filter === 'agDateColumnFilter') agGridCol.filterParams = DATE_FILTER_PARAMS;
        else if (agGridCol.filter === 'agNumberColumnFilter') agGridCol.filterParams = NUMBER_FILTER_PARAMS;
      }
      // The box under a date column says its filter: the text box of the other columns can
      // neither show nor write a date model.
      if (agGridCol.filter === 'agDateColumnFilter') agGridCol.floatingFilterComponent ??= DateFloatingFilter;

      // Pinned rows (totals) use the default renderer so numeric columns keep
      // AG Grid's right alignment. Custom React renderers wrap content in a
      // flex box that ignores text-align, which shifts totals vs body values.
      // A loading row of the infinite model has no data yet, so its value is
      // undefined. A custom renderer would turn that into a label (the status
      // column shows a raw translation key). The default renderer leaves the
      // cell empty. AG Grid asks again once setDataAndId fills the row.
      if (agGridCol.cellRenderer) {
        const orig = agGridCol.cellRenderer;
        agGridCol.cellRendererSelector = (params: any) => {
          const row = params.data ?? params.node?.data;
          if (params.node?.rowPinned || row == null) return undefined;
          return { component: orig };
        };
        delete agGridCol.cellRenderer;
      }

      // The total row's label spans the row from its column (when the page has no totals of its
      // own there): its text never depends on that column's width. Found among the columns on screen
      // (as `rowCountField` is): the grid asks again as soon as one is hidden or moved.
      if (showRowCount && !hasPinnedTotals) {
        const origSpan = agGridCol.colSpan;
        agGridCol.colSpan = (params: any) => {
          if (params.node?.rowPinned === 'bottom') {
            const shown = params.api?.getAllDisplayedColumns?.() ?? [];
            const at = shown.findIndex((column: any) => column.getColDef().field && !column.getColDef().valueFormatter);
            return at >= 0 && shown[at] === params.column ? shown.length - at : 1;
          }
          return typeof origSpan === 'function' ? origSpan(params) : 1;
        };
      }

      // When showRowCount is enabled, suppress formatters for pinned
      // bottom rows on every column except the one carrying the label.
      if (showRowCount && field !== rowCountField && agGridCol.valueFormatter) {
        const origFmt = agGridCol.valueFormatter;
        agGridCol.valueFormatter = (params: any) => {
          if (params.node?.rowPinned) return '';
          return typeof origFmt === 'function' ? origFmt(params) : params.value;
        };
      }

      if (agGridCol.minWidth == null && typeof agGridCol.flex === 'number' && agGridCol.flex > 0) {
        agGridCol.minWidth = FLEX_COLUMN_MIN_WIDTH;
      }

      // AG Grid applies `width` and `flex` again to the columns it has each time a page hands new
      // column definitions (its labels, data it loaded): a width the user set by hand, or restored
      // from the saved layout, would be lost. As initial values they size a new column only.
      if (agGridCol.width !== undefined) {
        agGridCol.initialWidth ??= columnWidth(agGridCol);
        delete agGridCol.width;
      }
      if (agGridCol.flex !== undefined) {
        agGridCol.initialFlex ??= agGridCol.flex;
        delete agGridCol.flex;
      }

      return {
        ...agGridCol,
        context: {
          ...agGridCol.context,
          required,
          defaultHidden,
          category,
        },
      };
    });
  }, [columns, showRowCount, rowCountField, scopeColumnField, hasPinnedTotals]);
  const navigate = useNavigate();
  const location = useLocation();
  const urlParams = new URLSearchParams(location.search);

  const sortFromUrl = urlParams.get('sort') || `${defaultSort.field}:${defaultSort.direction}`;
  const qFromUrl = urlParams.get('q') || '';
  // The filters of the address (a reload, a link opened in a new tab, back from a workspace): inline
  // `filters`, or a saved context (`ctx`, filters too long for a URL). Restored when the grid starts,
  // unless the page hands its own initial filters.
  const filtersFromUrlRef = useRef(parseListFilters(urlParams.get('filters')));
  const ctxFromUrlRef = useRef(urlParams.get('ctx'));
  // The address of the page now, for callbacks created once (the filters follow it, see below).
  const locationSearchRef = useRef(location.search);
  locationSearchRef.current = location.search;
  // The filters of the link could not be read (the saved filters are gone): one line says so above
  // the list, shown unfiltered, until the next filter change or a click on its close button.
  const [linkFiltersLost, setLinkFiltersLost] = useState(false);
  useEffect(() => {
    if (takeLostListFilters(endpoint)) setLinkFiltersLost(true);
    // Once, when the grid mounts: the page read its address before mounting it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [search, setSearch] = useState(qFromUrl);
  const debouncedSearch = useDebouncedValue(search, 400);
  const [loadError, setLoadError] = useState<Error | undefined>();
  const [totalRowCount, setTotalRowCount] = useState<number | null>(null);
  // The latest list answer without its rows, for `rowCountText`.
  const [rowCountAnswer, setRowCountAnswer] = useState<Record<string, unknown> | null>(null);
  // Set once the first page of the current query came back empty: 'filtered' when a search, a filter
  // other than the page's opening filters, or a Show scope other than the default narrows it.
  // An empty page that carries only the opening filters asks once, without them, whether any row
  // exists: a row means those filters hide it. Never while loading or after an error.
  const [emptyResult, setEmptyResult] = useState<null | 'empty' | 'filtered'>(null);
  // The last loaded list had a search, filters other than the page's default or a Show scope other than the default.
  const [offDefault, setOffDefault] = useState(false);
  const defaultFilterKeyRef = useRef(filterModelKey(defaultFilterModel));
  defaultFilterKeyRef.current = filterModelKey(defaultFilterModel);
  // The address sync is created once. The page's default filter arrives with the props (applications: after the catalog loads).
  const defaultFilterModelRef = useRef(defaultFilterModel);
  defaultFilterModelRef.current = defaultFilterModel;
  // The datasource is created once. These follow the props, for the "off the opening state" check.
  const defaultSortRef = useRef(defaultSort);
  defaultSortRef.current = defaultSort;
  const resetSortOnResetRef = useRef(resetSortOnReset);
  resetSortOnResetRef.current = resetSortOnReset;

  const gridApiRef = useRef<any>(null);
  const gridDivRef = useRef<HTMLDivElement | null>(null);
  const appliedInitialSortRef = useRef(false);
  const appliedInitialColumnStateRef = useRef(false);
  const [containerHeight, setContainerHeight] = useState<number>(480);
  const [footerHeight, setFooterHeight] = useState(GRID_FOOTER_LINE_HEIGHT);
  const onFooterHeight = useCallback((height: number) => {
    setFooterHeight((prev) => (prev === height ? prev : height));
  }, []);

  const initialSortModel = useMemo(() => parseUrlSort(sortFromUrl, defaultSort), [sortFromUrl, defaultSort]);
  const [sortModel, setSortModel] = useState<SortModelItem[]>(initialSortModel);
  const filterModelRef = useRef<any>({});
  const appliedInitialFilterRef = useRef(false);

  // `?statusScope=all` (a report row opening the list on every line of its window): the Show scope the
  // list starts on, when it is one this list offers; written back when the user changes it.
  const defaultStatusScope: StatusScope = statusScopeConfig?.defaultScope ?? 'enabled';
  const offeredScopes = statusScopeConfig?.scopes ?? DEFAULT_STATUS_SCOPES;
  const urlStatusScope = urlParams.get(STATUS_SCOPE_PARAM) as StatusScope | null;
  const [statusScope, setStatusScope] = useState<StatusScope>(
    statusScopeConfig && urlStatusScope && offeredScopes.includes(urlStatusScope) ? urlStatusScope : defaultStatusScope,
  );
  const statusScopeRef = useRef<StatusScope>(statusScope);
  useEffect(() => {
    statusScopeRef.current = statusScope;
  }, [statusScope]);
  const scopeNarrowsRef = useRef<() => boolean>(() => false);
  scopeNarrowsRef.current = () => (!!statusScopeConfig && statusScopeRef.current !== defaultStatusScope) || extraNarrows;
  const renderLoadErrorRef = useRef(renderLoadError);
  renderLoadErrorRef.current = renderLoadError;
  const serverSortRef = useRef(serverSort);
  serverSortRef.current = serverSort;
  const onResetFiltersRef = useRef(onResetFilters);
  onResetFiltersRef.current = onResetFilters;

  // Set once the page requests' column parameters can be compared (see pageParams).
  const pageParamsChangedRef = useRef<() => void>(() => undefined);

  // Columns shown for this visit only, because a link's filter narrows them (`showFilteredColumns`):
  // the saved layout keeps them hidden until the user shows one in the chooser.
  const revealedColumnsRef = useRef<Set<string>>(new Set());
  // The layout before they were shown (and moved next to the name column): where they go back to.
  const layoutBeforeRevealRef = useRef<ColumnState[]>([]);
  const saveLayout = useCallback((state: ColumnState[]) => {
    if (!columnPreferencesKey) return;
    const revealed = revealedColumnsRef.current;
    columnStateManager.saveColumnState(revealed.size === 0 ? state : layoutWithoutRevealed(state, revealed, layoutBeforeRevealRef.current));
  }, [columnPreferencesKey, columnStateManager]);
  const initializedRef = useRef<boolean>(false);

  // Re-apply column state when tenant/user changes (scoped key changes), or the layout's stamp
  const scopedColumnKey = columnPreferencesKey && tenantSlug && profile?.id
    ? `grid-columns:${tenantSlug}:${profile.id}:${columnPreferencesKey}`
    : null;
  useEffect(() => {
    if (gridApiRef.current && scopedColumnKey) {
      const newState = columnStateManager.loadColumnState();
      (gridApiRef.current as any).applyColumnState?.({ state: newState, applyOrder: true });
      setCurrentColumnState(newState);
      appliedInitialColumnStateRef.current = false;
    }
  }, [scopedColumnKey, columnLayoutStamp?.value]); // eslint-disable-line react-hooks/exhaustive-deps

  // A column the page stops using leaves the grid; one it uses again comes back as the person left it.
  const unusedColumnsKey = columns.filter((col) => col.unused).map(columnId).join(',');
  const appliedUnusedRef = useRef(unusedColumnsKey);
  useEffect(() => {
    const changed = new Set(`${appliedUnusedRef.current},${unusedColumnsKey}`.split(',').filter(Boolean));
    const api = gridApiRef.current;
    if (appliedUnusedRef.current === unusedColumnsKey) return;
    // Before the grid is ready too: it then opens on the layout of the columns in use.
    appliedUnusedRef.current = unusedColumnsKey;
    if (!api) return;
    api.applyColumnState?.({ state: Array.from(changed, (colId) => ({ colId, hide: columnStateManager.isHidden(colId) })) });
    setCurrentColumnState((api.getColumnState?.() ?? []) as ColumnState[]);
  }, [unusedColumnsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Column state change handler
  const onColumnStateChanged = useCallback((e: any) => {
    const api = e?.api ?? gridApiRef.current;
    if (!api) return;
    
    try {
      const newColumnState = (api.getColumnState?.() ?? []) as ColumnState[];
      setCurrentColumnState(newColumnState);
      
      // Save to localStorage if enabled (the columns shown for this visit stay hidden there)
      saveLayout(newColumnState);
      
      // Call external callback if provided
      if (onColumnStateChange) {
        onColumnStateChange(newColumnState);
      }
      pageParamsChangedRef.current();
    } catch (e) {
      console.warn('Failed to handle column state change:', e);
    }
  }, [saveLayout, onColumnStateChange]);

  // Custom column chooser state (Community Edition compatible)
  const [columnChooserAnchor, setColumnChooserAnchor] = useState<HTMLElement | null>(null);
  const columnChooserOpen = Boolean(columnChooserAnchor);
  // What the chooser's search box holds. It filters the list on screen and is never saved.
  const [columnSearch, setColumnSearch] = useState('');
  const columnListRef = useRef<HTMLDivElement | null>(null);

  // Column chooser handlers. The search starts empty on every opening.
  const handleShowColumnChooser = useCallback((event: React.MouseEvent<HTMLElement>) => {
    setColumnSearch('');
    setColumnChooserAnchor(event.currentTarget);
  }, []);

  const handleCloseColumnChooser = useCallback(() => {
    setColumnChooserAnchor(null);
    setColumnSearch('');
  }, []);

  // A search lists its matches from the top, never from the scroll position of the longer list before.
  const applyColumnSearch = useCallback((next: string) => {
    setColumnSearch(next);
    if (columnListRef.current) columnListRef.current.scrollTop = 0;
  }, []);

  // A column the chooser cannot show exists to carry a filter coming from a link: nothing may take
  // that filter away, whatever the saved layout says.
  const filterMayBeDropped = useCallback((columnKey: string) => {
    const col = columns.find((c) => columnId(c) === columnKey);
    return !col?.suppressColumnsToolPanel;
  }, [columns]);

  /**
   * Drops the filters of columns that just left the view. Filters are keyed by column id while the
   * chooser names a column by its field or id, so the ids are resolved first.
   */
  const clearFiltersOfHiddenColumns = useCallback((api: any, columnKeys: readonly string[]) => {
    const keys = columnKeys.filter((key) => filterMayBeDropped(key));
    if (keys.length === 0) return;

    const colIds = keys.map((key) => api.getColumn?.(key)?.getColId?.() ?? key);
    const next = withoutColumnFilters(api.getFilterModel?.() ?? {}, colIds);
    if (next) api.setFilterModel?.(next);
  }, [filterMayBeDropped]);

  /**
   * With `showFilteredColumns`: shows the hidden columns the starting filters narrow (a link from
   * the overview to the lines without an IT owner, a report row opening the filtered list), so the
   * list does not open narrowed by a filter nobody can see or clear. Shown for this visit only: the
   * saved layout keeps them hidden (`saveLayout`), unless the user shows one in the chooser.
   * Columns kept out of the chooser only carry a link's filter and stay hidden.
   *
   * With `filteredColumnsAfter`, they move right after that column for the visit: in their layout
   * place (often far right) they opened off screen and the list looked narrowed for no reason.
   *
   * The starting model is the one this grid applied (`filterModelRef`) as well as `getFilterModel()`:
   * filters read from a `ctx` are set after the grid starts, and the grid only reports a filter's model
   * once its component exists.
   */
  const revealFilteredColumns = useCallback((api: any) => {
    if (!showFilteredColumns) return;
    const model = { ...(filterModelRef.current ?? {}), ...(api?.getFilterModel?.() ?? {}) } as Record<string, unknown>;
    const hidden = Object.keys(model).filter((colId) => {
      const column = api.getColumn?.(colId);
      return !!column && column.isVisible?.() === false && filterMayBeDropped(colId);
    });
    if (hidden.length === 0) return;
    try {
      // Before showing them: the grid's own column event saves the layout at once.
      if (revealedColumnsRef.current.size === 0) layoutBeforeRevealRef.current = (api.getColumnState?.() ?? []) as ColumnState[];
      for (const colId of hidden) revealedColumnsRef.current.add(colId);
      api.setColumnsVisible?.(hidden, true);
      if (filteredColumnsAfter) {
        const order = ((api.getColumnState?.() ?? []) as ColumnState[]).map((col) => col.colId).filter((colId) => !hidden.includes(String(colId)));
        const at = order.indexOf(filteredColumnsAfter);
        if (at >= 0) api.moveColumns?.(hidden, at + 1);
      }
      const newColumnState = (api.getColumnState?.() ?? []) as ColumnState[];
      setCurrentColumnState(newColumnState);
      onColumnStateChange?.(newColumnState);
    } catch (e) {
      console.warn('Failed to show the filtered columns:', e);
    }
  }, [showFilteredColumns, filteredColumnsAfter, filterMayBeDropped, onColumnStateChange]);

  const handleColumnToggle = useCallback((field: string, visible: boolean) => {
    const api = gridApiRef.current;
    if (!api) return;

    try {
      // A column leaving the view takes its filter with it (see clearFiltersOfHiddenColumns).
      if (!visible) clearFiltersOfHiddenColumns(api, [field]);

      // The user's own choice: a column shown for this visit is saved like any other from now on.
      revealedColumnsRef.current.delete(api.getColumn?.(field)?.getColId?.() ?? field);

      // Update column visibility
      (api as any).setColumnsVisible?.([field], visible);
      
      // Trigger column state change to save preferences
      const newColumnState = (api.getColumnState?.() ?? []) as ColumnState[];
      setCurrentColumnState(newColumnState);
      
      saveLayout(newColumnState);
      
      if (onColumnStateChange) {
        onColumnStateChange(newColumnState);
      }
      pageParamsChangedRef.current();
    } catch (e) {
      console.warn('Failed to toggle column visibility:', e);
    }
  }, [clearFiltersOfHiddenColumns, saveLayout, onColumnStateChange]);

  // Get visible columns for the chooser. A column the caller keeps out of the tool panel only
  // exists to carry a filter coming from a link, so it never shows up in the list either.
  const visibleColumns = useMemo(() => {
    return columns.filter(col => !col.suppressColumnsToolPanel && !col.unused).map(col => {
      const field = columnId(col);
      const columnState = currentColumnState.find(state => state.colId === field);
      const isRequired = col.required || requiredColumns.includes(field);
      
      return {
        field,
        headerName: col.headerName || field,
        visible: columnState ? !columnState.hide : true,
        required: isRequired,
      };
    });
  }, [columns, currentColumnState, requiredColumns]);

  // The search box filters the list by the label shown, folded like every other search box of the
  // app: "remuneration" finds "Rémunération". A column without a header name shows its field.
  const searchedColumns = useMemo(() => {
    const needle = foldText(columnSearch.trim());
    if (!needle) return visibleColumns;
    return visibleColumns.filter((col) => foldText(col.headerName).includes(needle));
  }, [visibleColumns, columnSearch]);

  const handleResetColumns = useCallback(() => {
    const api = gridApiRef.current;
    if (!api) return;
    
    try {
      // The columns this reset sends from visible back to hidden lose their filters too: same rule
      // as the chooser, so the list is never narrowed by a filter nobody can see.
      const hiddenBefore = new Set<string>();
      for (const state of (api.getColumnState?.() ?? []) as ColumnState[]) {
        if (state.colId && state.hide) hiddenBefore.add(state.colId);
      }
      const defaultState = columnStateManager.resetColumnState();
      revealedColumnsRef.current.clear();
      layoutBeforeRevealRef.current = [];
      clearFiltersOfHiddenColumns(
        api,
        defaultState.filter((state) => state.hide && state.colId && !hiddenBefore.has(state.colId))
          .map((state) => String(state.colId)),
      );

      (api as any).applyColumnState?.({
        state: defaultState,
        applyOrder: true,
      });
      setCurrentColumnState(defaultState);
      
      // Call external callback if provided
      if (onColumnStateChange) {
        onColumnStateChange(defaultState);
      }
      pageParamsChangedRef.current();
    } catch (e) {
      console.warn('Failed to reset columns:', e);
    }
  }, [clearFiltersOfHiddenColumns, columnStateManager, onColumnStateChange]);

  // Sync URL when sort/search change (no page/limit with infinite model)
  useEffect(() => {
    const sort = parseSortParam(sortModel, defaultSort);
    const next = new URLSearchParams(location.search);
    next.set('sort', sort);
    if (enableSearch) {
      if (debouncedSearch) next.set('q', debouncedSearch); else next.delete('q');
    }
    const current = new URLSearchParams(location.search).toString();
    const nextStr = next.toString();
    if (nextStr !== current) {
      navigate({ search: nextStr }, { replace: true });
    }
    // Inform parent of current query state
    try {
      if (onQueryStateChange) {
        onQueryStateChange({ sort, filterModel: filterModelRef.current, q: debouncedSearch, statusScope: statusScopeRef.current });
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortModel, debouncedSearch]);

  const sortParam = useMemo(() => parseSortParam(sortModel, defaultSort), [sortModel, defaultSort]);
  const sortParamRef = useRef(sortParam);
  useEffect(() => { sortParamRef.current = sortParam; }, [sortParam]);

  const searchRef = useRef(debouncedSearch);
  useEffect(() => { searchRef.current = debouncedSearch; }, [debouncedSearch]);

  // The Show scope changes the rows, so the parent hears about it like a sort, filter or
  // search change (the OPEX/CAPEX footers key their totals on it).
  const handleStatusScopeChange = useCallback((next: StatusScope) => {
    statusScopeRef.current = next;
    setStatusScope(next);
    const params = new URLSearchParams(locationSearchRef.current);
    if (next === defaultStatusScope) params.delete(STATUS_SCOPE_PARAM); else params.set(STATUS_SCOPE_PARAM, next);
    if (params.toString() !== new URLSearchParams(locationSearchRef.current).toString()) navigate({ search: params.toString() }, { replace: true });
    try {
      onQueryStateChange?.({ sort: sortParamRef.current, filterModel: filterModelRef.current, q: searchRef.current, statusScope: next });
    } catch {}
  }, [onQueryStateChange, defaultStatusScope, navigate]);

  /**
   * A status filter in a starting model (an address written before the status column followed the
   * Show scope) becomes the scope; the model goes on without it, and without the filters of the
   * withheld columns. Other models pass unchanged.
   */
  const withheldColumnsKey = columns.filter((col) => col.withheld).map(columnId).join(',');
  const adoptStatusFilter = useCallback(<M,>(given: M): M => {
    const withheld = withheldColumnsKey.split(',');
    const model = given && typeof given === 'object' && withheld.some((colId) => colId in given)
      ? Object.fromEntries(Object.entries(given).filter(([colId]) => !withheld.includes(colId))) as M : given;
    const filters = model as Record<string, unknown> | null | undefined;
    if (!scopeColumnField || !filters || typeof filters !== 'object' || !(scopeColumnField in filters)) return model;
    const { [scopeColumnField]: statusModel, ...rest } = filters;
    const scope = scopeOfStatusModel(statusModel, offeredScopesKey.split(',') as StatusScope[]);
    if (scope && scope !== statusScopeRef.current) handleStatusScopeChange(scope);
    return rest as M;
  }, [scopeColumnField, offeredScopesKey, handleStatusScopeChange, withheldColumnsKey]);

  const statusScopeState = useMemo(
    () => ({ scope: statusScope, scopes: offeredScopes, setScope: handleStatusScopeChange }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [statusScope, offeredScopesKey, handleStatusScopeChange],
  );

  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const extraParamsRef = useRef(extraParams);
  const extraParamsKey = useMemo(() => JSON.stringify(extraParams ?? {}), [extraParams]);
  useEffect(() => { extraParamsRef.current = extraParams; }, [extraParamsKey]);

  // Keep endpoint current inside datasource without recreating it
  const endpointRef = useRef<string>(endpoint);
  useEffect(() => { endpointRef.current = endpoint; }, [endpoint]);
  const refreshKeyRef = useRef(refreshKey);
  useEffect(() => { refreshKeyRef.current = refreshKey; }, [refreshKey]);
  const pageParamsRef = useRef(pageParams);
  pageParamsRef.current = pageParams;
  const rowCountTextRef = useRef(rowCountText);
  rowCountTextRef.current = rowCountText;
  const onTotalChangeRef = useRef(onTotalChange);
  onTotalChangeRef.current = onTotalChange;
  const onListRequestChangeRef = useRef(onListRequestChange);
  onListRequestChangeRef.current = onListRequestChange;
  const onListAnswerRef = useRef(onListAnswer);
  onListAnswerRef.current = onListAnswer;
  // The page parameters the last block request was sent with: a column change that changes them
  // reloads the rows (see pageParamsChangedRef).
  const pageParamsKeyRef = useRef<string | undefined>(undefined);
  const currentPageParams = useCallback((): Record<string, string> => {
    const compute = pageParamsRef.current;
    if (!compute) return {};
    const state = (gridApiRef.current?.getColumnState?.() ?? []) as ColumnState[];
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(compute(state) ?? {})) {
      if (value != null && value !== '') params[key] = value;
    }
    return params;
  }, []);

  // Block requests in flight, with the sort and filter each was asked with, and the query generation
  // they belong to. A sort or filter change aborts the requests asked with another sort or filter
  // (AG Grid then starts a new cache); a search, extra parameters, refresh, endpoint or status scope
  // change (the reset effect below) and an unmount abort them all. A late answer of a superseded
  // request is dropped: no rows, no row count, no error.
  const generationRef = useRef(0);
  const inFlightRef = useRef(new Map<AbortController, string>());
  // AG Grid hands every block of one cache the same filter model object: a block request carrying
  // another one comes from a new cache, made by a sort or filter change.
  const cacheTokenRef = useRef<unknown>(undefined);
  const supersedeRequests = useCallback(() => {
    generationRef.current += 1;
    inFlightRef.current.forEach((_query, controller) => controller.abort());
    inFlightRef.current.clear();
  }, []);
  useEffect(() => supersedeRequests, [supersedeRequests]);
  // Showing or hiding a column the page requests depend on (pageParams) reloads the rows. Before
  // the first request nothing is compared: that request reads the column state itself.
  pageParamsChangedRef.current = () => {
    if (!pageParamsRef.current || pageParamsKeyRef.current === undefined) return;
    const key = JSON.stringify(currentPageParams());
    if (key === pageParamsKeyRef.current) return;
    pageParamsKeyRef.current = key;
    supersedeRequests();
    try {
      gridApiRef.current?.purgeInfiniteCache?.();
    } catch {}
  };
  // Called once AG Grid has applied a sort or filter change. The requests of the new cache carry the
  // grid's current sort and filter, so they are kept even when they already started.
  const abortOtherQueries = useCallback((gridApi: any) => {
    const current = blockQueryKey(gridSortModel(gridApi), gridApi?.getFilterModel?.() ?? {});
    inFlightRef.current.forEach((query, controller) => {
      if (query === current) return;
      controller.abort();
      inFlightRef.current.delete(controller);
    });
  }, []);

  const dataSourceRef = useRef<IDatasource>({
    getRows: async (params: IGetRowsParams) => {
      const cacheToken = (params as any).filterModel;
      if (cacheToken !== cacheTokenRef.current) {
        if (cacheTokenRef.current !== undefined) supersedeRequests();
        cacheTokenRef.current = cacheToken;
      }
      const generation = generationRef.current;
      const controller = new AbortController();
      inFlightRef.current.set(controller, blockQueryKey((params as any).sortModel, (params as any).filterModel));
      const superseded = () => controller.signal.aborted || generation !== generationRef.current;
      try {
        setLoadError(undefined);
        const startRow = params.startRow ?? 0;
        if (startRow === 0) setEmptyResult(null);
        const limit = cacheBlockSize;
        const page = Math.floor(startRow / limit) + 1;
        const columnParams = currentPageParams();
        pageParamsKeyRef.current = JSON.stringify(columnParams);
        const reqParams: any = {
          page,
          limit,
          // use AG's live sort model for accuracy
          sort: (serverSortRef.current ?? String)(parseSortParam((params as any).sortModel, defaultSortRef.current)),
          ...extraParamsRef.current,
          ...columnParams,
        };
        // include AG filter model for server-side filtering
        const fmFromParams = (params as any).filterModel;
        const fm = fmFromParams && Object.keys(fmFromParams).length > 0 ? fmFromParams : filterModelRef.current;

        if (fm && Object.keys(fm).length > 0) reqParams.filters = JSON.stringify(fm);

        if (statusScopeConfig) {
          Object.assign(reqParams, statusScopeParams(statusScopeRef.current));
        }
        // include global quick search (server-side)
        const q = searchRef.current;
        if (enableSearch && q) {
          reqParams.q = q;
          Object.assign(reqParams, searchParamsRef.current?.(q));
        }
        // Filters too long for a URL go as a saved list context (`ctx`), saved again if the server
        // no longer has it.
        const res = await getWithListContext<ServerResponse<T>>(endpointRef.current, reqParams, { signal: controller.signal });
        if (superseded()) {
          releaseSupersededBlock(params);
          return;
        }
        const rows = (res.data?.items ?? []) as any[];
        const total = res.data?.total ?? rows.length;
        setTotalRowCount(total);
        if (rowCountTextRef.current) {
          const { items: _items, ...answer } = (res.data ?? {}) as Record<string, unknown>;
          setRowCountAnswer(answer);
        }
        if (startRow === 0) {
          // The filters a page opens on are not a narrowing the user chose. An empty first page
          // under them asks once, without those filters, whether any row exists: one row means
          // they hide it, and the list says so. No row means the list is empty.
          const filtersOffDefault = filterModelKey(fm) !== defaultFilterKeyRef.current;
          const narrowed = !!reqParams.q || filtersOffDefault || scopeNarrowsRef.current();
          let empty: null | 'empty' | 'filtered' = total === 0 ? (narrowed ? 'filtered' : 'empty') : null;
          if (empty === 'empty' && reqParams.filters) {
            const probeParams = { ...reqParams, page: 1, limit: 1 };
            delete probeParams.filters;
            try {
              const probe = await getWithListContext<ServerResponse<T>>(endpointRef.current, probeParams, { signal: controller.signal });
              if (superseded()) {
                releaseSupersededBlock(params);
                return;
              }
              const probeRows = (probe?.data?.items ?? []) as unknown[];
              if ((probe?.data?.total ?? probeRows.length) > 0) empty = 'filtered';
            } catch {
              if (superseded()) {
                releaseSupersededBlock(params);
                return;
              }
            }
          }
          setEmptyResult(empty);
          const openingSort = `${defaultSortRef.current.field}:${defaultSortRef.current.direction}`;
          const sortOff = resetSortOnResetRef.current
            && parseSortParam((params as any).sortModel, defaultSortRef.current) !== openingSort;
          setOffDefault(!!reqParams.q || scopeNarrowsRef.current() || filtersOffDefault || sortOff);
        }
        onTotalChangeRef.current?.(total);
        if (startRow === 0) onListAnswerRef.current?.((res.data ?? {}) as Record<string, unknown>);
        if (startRow === 0 && onListRequestChangeRef.current) {
          const { page: _page, limit: _limit, ...listParams } = reqParams;
          onListRequestChangeRef.current({ params: listParams, total });
        }
        params.successCallback(rows, total);
      } catch (e: any) {
        if (superseded()) {
          releaseSupersededBlock(params);
          return;
        }
        const error = e instanceof Error ? e : new Error('Failed to load data');
        setLoadError(error);
        // A failure the page words itself shows no row: AG Grid draws a failed block as an empty row.
        if (renderLoadErrorRef.current?.(error) != null) {
          setTotalRowCount(null);
          params.successCallback([], 0);
        } else {
          params.failCallback();
        }
      } finally {
        inFlightRef.current.delete(controller);
      }
    },
  });


  const onGridReady = useCallback((event: GridReadyEvent) => {
    gridApiRef.current = event.api as any;
    
    // Apply initial column state if enabled and not already applied
    if (!appliedInitialColumnStateRef.current && columnPreferencesKey) {
      try {
        const initialColumnState = columnStateManager.loadColumnState();
        (event.api as any).applyColumnState?.({
          state: initialColumnState,
          applyOrder: true,
        });
        setCurrentColumnState(initialColumnState);
        appliedInitialColumnStateRef.current = true;
      } catch (e) {
        console.warn('Failed to apply initial column state:', e);
      }
    }
    
    // If initialState provided, apply the filter model
    if (!appliedInitialFilterRef.current && initialState?.filter?.filterModel) {
      try {
        const targetFilterModel = adoptStatusFilter(initialState.filter.filterModel);
        (event.api as any).setFilterModel?.(targetFilterModel);
        filterModelRef.current = targetFilterModel;
        appliedInitialFilterRef.current = true;
      } catch (e) {
        console.warn('Failed to apply initial filter model:', e);
      }
    }

    // Legacy path: apply explicit initialFilterModel BEFORE setting datasource
    if (!appliedInitialFilterRef.current && initialFilterModel && !initialState) {
      try {
        const startingModel = adoptStatusFilter(initialFilterModel);
        (event.api as any).setFilterModel?.(startingModel);
        filterModelRef.current = startingModel;
        appliedInitialFilterRef.current = true;
      } catch {}
    }
    
    // set initial sort so UI shows sort icons, only once to avoid loops
    if (!appliedInitialSortRef.current) {
      try {
        // v32+: use column state to set sort
        (event.api as any).applyColumnState?.({
          defaultState: { sort: null },
          state: sortModel.map(s => ({ colId: s.colId, sort: s.sort }))
        });
        appliedInitialSortRef.current = true;
      } catch {}
    }
    
    const start = () => {
      if ((event.api as any).isDestroyed?.()) return;
      revealFilteredColumns(event.api);
      // finally, provide datasource once
      (event.api as any).setGridOption?.('datasource', dataSourceRef.current);

      // Call parent callback after initial state has been applied
      if (onGridApiReady) {
        onGridApiReady(event.api);
      }

      // Notify parent of initial state (no explicit filter-change trigger; datasource will load with current models)
      setTimeout(() => {
        try {
          if (onQueryStateChange) {
            const sort = gridSortParam(event.api as any, defaultSort);
            const fm = (event.api as any).getFilterModel?.() ?? filterModelRef.current;
            onQueryStateChange({ sort, filterModel: fm, q: searchRef.current, statusScope: statusScopeRef.current });
          }
        } catch {}
      }, 0);
    };

    // Filters of the address, when the page hands none: inline ones at once.
    const urlFilters = adoptStatusFilter(filtersFromUrlRef.current);
    if (!appliedInitialFilterRef.current && urlFilters) {
      appliedInitialFilterRef.current = true;
      try {
        (event.api as any).setFilterModel?.(urlFilters);
        filterModelRef.current = urlFilters;
      } catch {}
    }

    // Filters saved as a context (reload, link opened in a new tab): read them before the first
    // request, so the list loads once, filtered. Only a context of this list applies. One the
    // server no longer has: the list loads unfiltered, a line says so, and the address drops it.
    const ctxId = ctxFromUrlRef.current;
    if (!appliedInitialFilterRef.current && ctxId) {
      appliedInitialFilterRef.current = true;
      loadListContext(ctxId)
        .then(({ list, filters }) => {
          if (!filters || list !== listKeyOf(endpointRef.current) || (event.api as any).isDestroyed?.()) return;
          const startingModel = adoptStatusFilter(filters);
          (event.api as any).setFilterModel?.(startingModel);
          filterModelRef.current = startingModel;
        })
        .catch((error) => {
          if (!isListContextNotFound(error) || (event.api as any).isDestroyed?.()) return;
          setLinkFiltersLost(true);
          const next = new URLSearchParams(locationSearchRef.current);
          next.delete('ctx');
          navigate({ search: next.toString() }, { replace: true });
        })
        .finally(start);
      return;
    }
    start();
  }, [sortModel, initialState, initialFilterModel, columnStateManager, columnPreferencesKey, onGridApiReady, onQueryStateChange, revealFilteredColumns, adoptStatusFilter]);

  const onSortChanged = useCallback((e: any) => {
    const api = e?.api ?? gridApiRef.current;
    const model = gridSortModel(api);
    // AG Grid reloads the rows on a sort change by itself; the state only feeds the URL.
    const isSame = model.length === sortModel.length
      && model.every((m, i) => m.colId === sortModel[i].colId && m.sort === sortModel[i].sort);
    if (!isSame) setSortModel(model);
    abortOtherQueries(api);
    try {
      if (onQueryStateChange) {
        const sort = parseSortParam(model, defaultSort);
        onQueryStateChange({ sort, filterModel: filterModelRef.current, q: searchRef.current, statusScope: statusScopeRef.current });
      }
    } catch {}
  }, [abortOtherQueries, defaultSort, onQueryStateChange, sortModel]);

  // The address follows the filters (history replaced, like the sort and the search): inline
  // `filters`, or `ctx` once filters too long for a URL are saved (the page request saves them too,
  // one request for both). A reload or a copied address then shows the latest filters.
  const filtersUrlTokenRef = useRef(0);
  const syncFiltersInUrl = useCallback((model: Record<string, unknown>) => {
    // A default column the person cleared is absent from the grid model. Write it null, same as a record link, so a reload stays cleared.
    const defaults = defaultFilterModelRef.current;
    const forAddress = defaults ? withClearedDefaults(model, defaults) : model;
    const token = ++filtersUrlTokenRef.current;
    const write = () => {
      if (token !== filtersUrlTokenRef.current) return;
      const current = new URLSearchParams(locationSearchRef.current);
      const next = new URLSearchParams(current);
      setListFiltersParam(next, endpointRef.current, forAddress);
      if (next.toString() !== current.toString()) navigate({ search: next.toString() }, { replace: true });
    };
    if (filtersNeedContext(forAddress) && !cachedListContextId(endpointRef.current, forAddress)) {
      saveListContext(endpointRef.current, forAddress).then(write, () => undefined);
      return;
    }
    write();
  }, [navigate]);

  const onFilterChanged = useCallback((e: any) => {
    const api = e?.api ?? gridApiRef.current;
    const fm = api?.getFilterModel?.() ?? {};
    // A status model set from code: the Show scope takes it, and the grid reloads without it.
    const adopted = adoptStatusFilter(fm);
    if (adopted !== fm) {
      api?.setFilterModel?.(adopted);
      return;
    }
    filterModelRef.current = fm;
    setLinkFiltersLost(false);
    setEmptyResult(null);
    // AG Grid reloads the rows on a filter change by itself: no purge here, which would load them twice.
    abortOtherQueries(api);
    try {
      if (enablePagination) {
        (api as any)?.paginationGoToFirstPage?.();
      }
      if (api?.ensureIndexVisible) api.ensureIndexVisible(0, 'top');
    } catch {}
    // Inform parent immediately
    try {
      if (onQueryStateChange) {
        const sort = gridSortParam(api, defaultSort);
        onQueryStateChange({ sort, filterModel: fm, q: searchRef.current, statusScope: statusScopeRef.current });
      }
    } catch {}
    // After the parent: a page that fills its address from its stored list state reads the new one.
    syncFiltersInUrl(fm);
  }, [abortOtherQueries, adoptStatusFilter, defaultSort, enablePagination, onQueryStateChange, syncFiltersInUrl]);


  // The page's own controls first (`onResetFilters`), rendered at once: a page that keeps them in the
  // address has written it before the grid writes its scope and filters there from `location`.
  const resetPageControls = useCallback(() => {
    if (onResetFiltersRef.current) flushSync(() => onResetFiltersRef.current?.());
  }, []);

  // The empty list's one-click way out: no search, no column filter, the default Show scope.
  const clearSearchAndFilters = useCallback(() => {
    resetPageControls();
    setSearch('');
    searchRef.current = '';
    if (statusScopeConfig && statusScopeRef.current !== defaultStatusScope) handleStatusScopeChange(defaultStatusScope);
    gridApiRef.current?.setFilterModel?.(null);
  }, [statusScopeConfig, defaultStatusScope, handleStatusScopeChange, resetPageControls]);

  // Reset filters: the list as the page opens it (no search, its default filters, the default Show scope).
  // The sort stays, unless the page asks to put it back to `defaultSort` (`resetSortOnReset`).
  const resetFilters = useCallback(() => {
    resetPageControls();
    setSearch('');
    searchRef.current = '';
    if (statusScopeConfig && statusScopeRef.current !== defaultStatusScope) handleStatusScopeChange(defaultStatusScope);
    const api = gridApiRef.current;
    if (resetSortOnReset) {
      api?.applyColumnState?.({
        defaultState: { sort: null },
        state: [{ colId: defaultSort.field, sort: defaultSort.direction.toLowerCase() as 'asc' | 'desc' }],
      });
    }
    api?.setFilterModel?.(defaultFilterModel ?? null);
  }, [statusScopeConfig, defaultStatusScope, handleStatusScopeChange, defaultFilterModel, resetPageControls, resetSortOnReset, defaultSort]);

  // Reload when the search, extra params, refreshKey, endpoint or status scope change: AG Grid does
  // not see those. It reloads on a sort or filter change by itself.
  // The end of the erasure or of the load of the workspace reloads too, from the first page; until
  // then nothing is asked again.
  const reloadQueryRef = useRef<string | undefined>(undefined);
  const waitedRef = useRef(waiting);
  useEffect(() => {
    const query = JSON.stringify([debouncedSearch, extraParamsKey, endpoint, statusScope, enablePagination]);
    const sameQuery = reloadQueryRef.current === query;
    reloadQueryRef.current = query;
    const waited = waitedRef.current;
    waitedRef.current = waiting;
    // Skip first run to avoid double-fetch on mount
    if (!initializedRef.current) {
      initializedRef.current = true;
      return;
    }
    if (waiting) return;
    const api = gridApiRef.current;
    supersedeRequests();
    if (sameQuery && !waited) {
      // A refresh alone (after a delete, an import, an edit): the same rows asked again, the ones on
      // screen kept until the new ones arrive, at the same place. No empty grid meanwhile.
      try {
        (api as any)?.refreshInfiniteCache?.();
      } catch {}
      return;
    }
    // update URL handled in other effect; here we simply purge cache to refetch with new params
    setEmptyResult(null);
    try {
      if (enablePagination) {
        (api as any)?.paginationGoToFirstPage?.();
      }
      (api as any)?.purgeInfiniteCache?.();
      if (api?.ensureIndexVisible) api.ensureIndexVisible(0, 'top');
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, extraParamsKey, refreshKey, endpoint, statusScope, enablePagination, waiting]);

  const agGetRowId = useCallback((params: GetRowIdParams<T>) => {
    if (getRowId) return String(getRowId(params.data));
    const row: any = params.data as any;
    return row?.id != null ? String(row.id) : String(params.data as any);
  }, [getRowId]);

  // Stabilize grid option objects to avoid unnecessary grid reconfigurations
  const defaultColDef = useMemo(() => ({
    sortable: true,
    filter: true,
    floatingFilter: true,
    floatingFilterComponent: ClearableColumnFloatingFilter,
    suppressMovable: false,
    resizable: true,
    filterParams: {
      suppressAndOrCondition: true,
      maxNumConditions: 1,
      filterOptions: [
        'contains',
        'notContains',
        'equals',
        'notEqual',
        'startsWith',
        'endsWith',
        'blank',
        'notBlank',
      ],
      defaultOption: 'contains',
    },
  }), []);

  const rowSelection = useMemo(() => {
    const selection = gridRowSelection(enableRowSelection);
    if (!enableRowSelection || !isRowSelectable) return selection;
    return { ...selection, isRowSelectable: (node: { data?: T }) => !!node.data && isRowSelectable(node.data) };
  }, [enableRowSelection, isRowSelectable]);

  const gridContext = useMemo(() => ({
    // Read by the set filters: whether "All" then untick may send an exclude model.
    setFilterExcludeMode,
    getQueryState: () => ({
      q: searchRef.current || '',
      filters: filterModelRef.current || {},
      extraParams: extraParamsRef.current || {},
      statusScope: statusScopeRef.current,
      // Keys the set filters' value cache per list, and again after a delete or an import.
      endpoint: endpointRef.current,
      refreshKey: refreshKeyRef.current ?? null,
    }),
  }), [setFilterExcludeMode]);

  const handleSelectionChanged = useCallback((event: any) => {
    if (!enableRowSelection || !onSelectionChanged) return;
    const api = event?.api ?? gridApiRef.current;
    if (!api) return;

    try {
      const selectedNodes = api.getSelectedNodes?.() ?? [];
      const selectedRows = selectedNodes.map((node: any) => node.data).filter(Boolean);
      onSelectionChanged(selectedRows);
    } catch (e) {
      console.warn('Failed to get selected rows:', e);
    }
  }, [enableRowSelection, onSelectionChanged]);

  // Sticky top horizontal scrollbar synced with grid (for wide tables)
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const [topScrollContentWidth, setTopScrollContentWidth] = useState<number>(0);
  const [showTopScroll, setShowTopScroll] = useState<boolean>(false);
  const syncingRef = useRef(false);
  const lastShowRef = useRef<boolean>(false);
  const measureRafRef = useRef<number | null>(null);

  const recalcTopScrollWidth = useCallback(() => {
    if (measureRafRef.current != null) return; // throttle to next animation frame
    measureRafRef.current = window.requestAnimationFrame(() => {
      measureRafRef.current = null;
      const gridDiv = gridDivRef.current;
      if (!gridDiv) return;
      // Prefer DOM measurement for center viewport scroll width
      const centerViewport = gridDiv.querySelector('.ag-center-cols-viewport') as HTMLDivElement | null;
      const containerWidth = gridDiv.clientWidth || 0;
      let contentWidth = 0;
      if (centerViewport) {
        contentWidth = centerViewport.scrollWidth || 0;
      } else if (gridApiRef.current?.getDisplayedCenterColumns) {
        try {
          const cols = gridApiRef.current.getDisplayedCenterColumns();
          contentWidth = cols.reduce((acc: number, c: any) => acc + (c.getActualWidth?.() ?? c.actualWidth ?? 0), 0);
        } catch {}
      }
      if (!contentWidth) contentWidth = containerWidth;

      // Update width only when it meaningfully changes
      setTopScrollContentWidth((prev) => Math.abs(prev - contentWidth) > 2 ? contentWidth : prev);

      // Hysteresis to avoid flicker around threshold
      const overflow = contentWidth - containerWidth;
      const shouldShow = overflow > 8; // show when > 8px overflow
      const shouldHide = overflow < -8; // hide when container much wider
      setShowTopScroll((prev) => {
        const curr = prev;
        let next = curr;
        if (!curr && shouldShow) next = true;
        else if (curr && shouldHide) next = false;
        lastShowRef.current = next;
        return next;
      });
    });
  }, []);

  // Measure available height so the grid fits within the viewport
  const measureContainerHeight = useCallback(() => {
    if (!gridDivRef.current) return;
    const rect = gridDivRef.current.getBoundingClientRect();
    // Leave a small bottom padding (matches main container padding ~16px)
    const bottomPad = 16;
    const next = Math.max(200, Math.floor(window.innerHeight - rect.top - bottomPad));
    setContainerHeight(next);
  }, []);

  // Again after every render: what loads above the grid (a band, a context line) moves it down
  // after the first measure. No dependency array on purpose; the value converges at once.
  useEffect(() => { measureContainerHeight(); });

  useEffect(() => {
    // Initial measure, on resize/orientation changes, and when the first-steps line above the
    // page appears, changes height or goes.
    const onResize = () => {
      measureContainerHeight();
      // recalc horizontal scrollbar width after height changes
      recalcTopScrollWidth();
    };
    onResize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize as any);
    const unsubscribeStepLine = subscribeStepLineHeight(onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize as any);
      unsubscribeStepLine();
    };
  }, [measureContainerHeight, recalcTopScrollWidth]);

  const syncTopToGrid = useCallback((left: number) => {
    const top = topScrollRef.current;
    if (!top) return;
    if (Math.abs((top.scrollLeft || 0) - left) < 1) return;
    syncingRef.current = true;
    top.scrollLeft = left;
    // release lock soon
    window.requestAnimationFrame(() => { syncingRef.current = false; });
  }, []);

  const syncGridToTop = useCallback(() => {
    if (!gridDivRef.current || !topScrollRef.current) return;
    const bottomViewport = gridDivRef.current.querySelector('.ag-body-horizontal-scroll-viewport') as HTMLDivElement | null;
    if (!bottomViewport) return;
    if (syncingRef.current) return;
    syncingRef.current = true;
    bottomViewport.scrollLeft = topScrollRef.current.scrollLeft;
    window.requestAnimationFrame(() => { syncingRef.current = false; });
  }, []);

  // Observe container size to recompute when window resizes
  useEffect(() => {
    if (!gridDivRef.current) return;
    const obs = new ResizeObserver(() => recalcTopScrollWidth());
    obs.observe(gridDivRef.current);
    return () => obs.disconnect();
  }, [recalcTopScrollWidth]);

  const mergedPinnedBottomRowData = useMemo(() => {
    const rows: any[] = [];
    if (showRowCount && totalRowCount !== null && rowCountField) {
      const label = rowCountText
        ? rowCountText({ ...(rowCountAnswer ?? {}), total: totalRowCount })
        : t('common:labels.totalWithCount', { count: totalRowCount });
      rows.push({ [rowCountField]: label });
    }
    if (pinnedBottomRowData) {
      rows.push(...pinnedBottomRowData);
    }
    return rows.length > 0 ? rows : undefined;
  }, [showRowCount, totalRowCount, rowCountField, rowCountText, rowCountAnswer, pinnedBottomRowData, t]);

  const showAuxHorizontalScrollbar = showTopScroll && !enablePagination;
  // Pages with their own count (a totals row, a footer fed by onTotalChange) do not get a second one.
  const showResultCount = !showRowCount && !onTotalChange && totalRowCount !== null && !loadError && !waiting;

  return (
    // No percentage height: list pages render the grid as a direct child of the bounded page
    // scroller, where `height: 100%` would add the page header on top of a full viewport and
    // scroll the page. The grid div below sizes itself to the viewport instead.
    <Box sx={{ width: '100%', minWidth: 0, overflowX: 'hidden' }}>
      <Stack spacing={1} sx={{ mb: 1 }}>
        <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
          {enableSearch && (
            <TextField
              size="small"
              placeholder={t('common:filters.quickFilter')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              InputProps={{
                endAdornment: search ? (
                  <IconButton
                    size="small"
                    aria-label={t('common:filters.clearQuickFilter')}
                    onClick={() => setSearch('')}
                    edge="end"
                  >
                    <CloseIcon fontSize="small" />
                  </IconButton>
                ) : undefined,
              }}
            />
          )}
          {statusScopeConfig && (
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Typography variant="body2">{t('common:labels.showColon')}</Typography>
              <RadioGroup
                row
                value={statusScope}
                onChange={(event) => handleStatusScopeChange(event.target.value as StatusScope)}
                sx={{ '& .MuiFormControlLabel-root': { mr: 1 } }}
              >
                {offeredScopes.map((scope) => (
                  <FormControlLabel
                    key={scope}
                    value={scope}
                    control={<Radio size="small" />}
                    label={t(`common:labels.${scope}`)}
                  />
                ))}
              </RadioGroup>
            </Stack>
          )}
          {toolbarExtras}
        </Stack>
        {linkFiltersLost && (
          <Alert severity="info" onClose={() => setLinkFiltersLost(false)} sx={{ py: 0 }}>
            {t('common:filters.linkFiltersLost')}
          </Alert>
        )}
        {!!loadError && !waiting && (renderLoadError?.(loadError)
          ?? <Alert severity="error">{getApiErrorMessage(loadError, t, t('common:messages.loadFailed'))}</Alert>)}
        {(enableColumnChooser || showResultCount || offDefault) && (
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
            {enableColumnChooser && (
              <>
                <Button size="small" onClick={handleShowColumnChooser}>
                  {t('common:buttons.chooseColumns')}
                </Button>
                <Button size="small" onClick={handleResetColumns}>
                  {t('common:buttons.resetColumns')}
                </Button>
              </>
            )}
            {offDefault && (
              <Button size="small" onClick={resetFilters}>
                {t('common:buttons.resetFilters')}
              </Button>
            )}
            {showResultCount && (
              <Typography sx={{ ml: 'auto', fontSize: 12, color: 'kanap.text.tertiary', fontVariantNumeric: 'tabular-nums' }}>
                {t('common:filters.resultCount', { count: totalRowCount ?? 0 })}
              </Typography>
            )}
          </Stack>
        )}
      </Stack>
      <Box
        // The rows leave the screen, the keyboard and the screen readers while the workspace changes.
        sx={waiting ? { '& .ag-row': { visibility: 'hidden' } } : undefined}
        style={{
          height: footer ? Math.max(200, containerHeight - footerHeight - GRID_FOOTER_GAP) : containerHeight,
          width: '100%',
          position: 'relative',
          overflow: 'hidden', // contain grid overflow; grid manages its own scrollbars
          paddingBottom: showAuxHorizontalScrollbar ? 14 : 0, // reserve space only when sticky aux scroller is shown
        }}
        className={resolvedMode === 'dark' ? 'ag-theme-quartz-dark' : 'ag-theme-quartz'}
        ref={gridDivRef}
      >
        <StatusScopeContext.Provider value={statusScopeConfig ? statusScopeState : null}>
        <AgGridReact<T>
          columnDefs={processedColumns}
          rowModelType="infinite"
          pagination={enablePagination}
          paginationPageSize={paginationPageSize ?? cacheBlockSize}
          initialState={initialState}
          defaultColDef={defaultColDef}
          context={gridContext}
          localeText={localeText}
          // Date filters type and pick dates in the app's language, not the browser's.
          components={GRID_DATE_COMPONENTS}
          pinnedBottomRowData={mergedPinnedBottomRowData}
          cacheBlockSize={cacheBlockSize}
          maxConcurrentDatasourceRequests={1}
          // Rows scrolled past quickly are not asked for, and a change of query starts one request.
          blockLoadDebounceMillis={150}
          getRowId={agGetRowId}
          getRowClass={getRowClass}
          onGridReady={(e) => {
            onGridReady(e);
            gridApiRef.current = e.api;
            // Initial sizing after first render
            setTimeout(() => { measureContainerHeight(); recalcTopScrollWidth(); }, 0);
          }}
          onSortChanged={onSortChanged}
          onFilterChanged={onFilterChanged}
          onColumnVisible={(ev) => { onColumnStateChanged(ev); recalcTopScrollWidth(); }}
          onColumnPinned={(ev) => { onColumnStateChanged(ev); recalcTopScrollWidth(); }}
          onColumnResized={(ev) => { onColumnStateChanged(ev); recalcTopScrollWidth(); }}
          onColumnMoved={(ev) => { onColumnStateChanged(ev); recalcTopScrollWidth(); }}
          onDisplayedColumnsChanged={() => recalcTopScrollWidth()}
          onBodyScroll={(p: any) => {
            // Sync grid horizontal scroll to top scroller only; avoid layout thrash
            try {
              if (p?.direction === 'horizontal' || (typeof p?.left === 'number')) {
                syncTopToGrid(Number(p.left || 0));
              }
            } catch {}
          }}
          rowSelection={rowSelection}
        onSelectionChanged={handleSelectionChanged}
        onCellClicked={onCellClicked as any}
        // Explicitly allow column moving at the grid level
        suppressMovableColumns={false}
        // Dragging a header out of the grid does not hide its column: the chooser is the only way
        // to hide one, so a filter never disappears along with a column dragged back in.
        suppressDragLeaveHidesColumns
        // Preserve user order when column defs update between renders
        maintainColumnOrder
      />
        </StatusScopeContext.Provider>

        {/* AG Grid shows no "no rows" overlay with the infinite row model: the empty list says so here. */}
        {emptyResult && !loadError && !waiting && (
          <Box
            role="status"
            sx={bodyNoteSx}
          >
            {(emptyResult === 'empty' ? emptyState : filteredEmptyState) ? (
              <Box sx={{ pointerEvents: 'auto' }}>{emptyResult === 'empty' ? emptyState : filteredEmptyState}</Box>
            ) : (
              <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
                {t(emptyResult === 'filtered' ? 'common:filters.noResultsFiltered' : 'common:filters.noResults')}
              </Typography>
            )}
            {emptyResult === 'filtered' && !filteredEmptyState && (
              <Button size="small" onClick={clearSearchAndFilters} sx={{ pointerEvents: 'auto' }}>
                {t('common:filters.clearAll')}
              </Button>
            )}
          </Box>
        )}

        {sampleDataWork && (
          <Box sx={[bodyNoteSx, { gap: 1.5 }]}>
            <CircularProgress size={24} aria-hidden />
            <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
              {t(sampleDataWork === 'resetting' ? 'admin:sampleData.resetting' : 'admin:sampleData.banner.loadingNoStep')}
            </Typography>
          </Box>
        )}

        {/* Sticky bottom horizontal scrollbar for wide tables */}
        {showAuxHorizontalScrollbar && (
          <div
            ref={topScrollRef}
            onScroll={syncGridToTop}
            style={{
              position: 'sticky',
              bottom: 0,
              zIndex: 2,
              height: 14,
              overflowX: 'auto',
              overflowY: 'hidden',
              background: 'transparent',
            }}
          >
            <div style={{ width: Math.max(topScrollContentWidth, 0), height: 1 }} />
          </div>
        )}
      </Box>
      {footer && <GridFooter onHeight={onFooterHeight}>{footer}</GridFooter>}

      {/* Custom Column Chooser Popover (Community Edition Compatible) */}
      <Popover
        open={columnChooserOpen}
        anchorEl={columnChooserAnchor}
        onClose={handleCloseColumnChooser}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'left',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'left',
        }}
      >
        <Box sx={{ p: 2, width: 300 }}>
          <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 500 }}>
            {t('common:buttons.chooseColumns')}
          </Typography>
          <TextField
            autoFocus
            fullWidth
            size="small"
            variant="standard"
            value={columnSearch}
            onChange={(event) => applyColumnSearch(event.target.value)}
            placeholder={t('common:columnChooser.searchPlaceholder')}
            inputProps={{ 'aria-label': t('common:columnChooser.searchPlaceholder') }}
            InputProps={{
              endAdornment: (
                <IconButton
                  size="small"
                  // Keeps the focus in the box while clearing it.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyColumnSearch('')}
                  aria-label={t('common:columnChooser.clearSearch')}
                  sx={{ visibility: columnSearch ? 'visible' : 'hidden' }}
                >
                  <CloseIcon fontSize="inherit" />
                </IconButton>
              ),
            }}
            sx={[fieldResetSx, {
              mb: 1,
              px: 0.75,
              py: 0.375,
              borderRadius: 0.75,
              bgcolor: 'kanap.bg.hover',
              '& input': { fontSize: 13, py: 0.25 },
            }]}
          />
          <Divider sx={{ mb: 1 }} />
          <Stack ref={columnListRef} spacing={0.5} sx={{ maxHeight: 300, overflowY: 'auto' }}>
            {searchedColumns.map((col) => (
              <FormControlLabel
                key={col.field}
                control={
                  <Checkbox
                    size="small"
                    checked={col.visible}
                    disabled={col.required}
                    onChange={(e) => handleColumnToggle(col.field, e.target.checked)}
                  />
                }
                label={
                  <Typography variant="body2" sx={{ fontSize: '0.875rem' }}>
                    {col.headerName}
                    {col.required && (
                      <Typography component="span" variant="caption" sx={{ ml: 1, color: 'text.secondary' }}>
                        {t('common:labels.requiredTag')}
                      </Typography>
                    )}
                  </Typography>
                }
                sx={{ 
                  ml: 0, 
                  mr: 0,
                  '& .MuiFormControlLabel-label': { 
                    flex: 1,
                    opacity: col.required ? 0.7 : 1,
                  }
                }}
              />
            ))}
            {searchedColumns.length === 0 && (
              <Typography sx={{ py: 1, fontSize: 13, color: 'kanap.text.secondary' }}>
                {t('common:columnChooser.noMatch')}
              </Typography>
            )}
          </Stack>
          <Divider sx={{ my: 1 }} />
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button size="small" onClick={handleResetColumns}>
              {t('common:buttons.reset')}
            </Button>
            <Button size="small" variant="contained" onClick={handleCloseColumnChooser}>
              {t('common:buttons.done')}
            </Button>
          </Stack>
        </Box>
      </Popover>
    </Box>
  );
}
