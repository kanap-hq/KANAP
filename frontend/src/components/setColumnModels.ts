import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getWithListContext } from '../lib/listContext';
import { useUrlFilterModel } from '../hooks/useListContextSearch';

/**
 * The columns of a list that offered a text filter before they offered their values:
 * `singleValue`, those whose cell holds one value (a supplier, a priority), where a text filter
 * "equal to" a value reads as that value.
 */
export type SetColumnsOnceText = { columns: readonly string[]; singleValue: readonly string[] };

/** The applications list: a supplier is one value per application, owners and countries several. */
export const APPLICATION_SET_COLUMNS_ONCE_TEXT: SetColumnsOnceText = {
  columns: ['supplier_name', 'owners_business', 'owners_it', 'data_residency'],
  singleValue: ['supplier_name'],
};

/** The tasks list: one priority, phase, assignee and requestor per task. */
export const TASK_SET_COLUMNS_ONCE_TEXT: SetColumnsOnceText = {
  columns: ['priority_level', 'phase_name', 'assignee_name', 'creator_name'],
  singleValue: ['priority_level', 'phase_name', 'assignee_name', 'creator_name'],
};

type FilterModel = Record<string, unknown> | null | undefined;

/** The one value of a text model "equal to", or undefined. */
function equalsValue(entry: unknown): string | undefined {
  if (!entry || typeof entry !== 'object') return undefined;
  const model = entry as { filterType?: unknown; type?: unknown; filter?: unknown; conditions?: unknown };
  if (model.filterType !== undefined && model.filterType !== 'text') return undefined;
  if (model.conditions !== undefined || model.type !== 'equals') return undefined;
  return typeof model.filter === 'string' && model.filter !== '' ? model.filter : undefined;
}

const isSetModel = (entry: unknown) => !!entry && typeof entry === 'object' && (entry as { filterType?: unknown }).filterType === 'set';

/** The single-value columns of `model` holding a text model "equal to": their values decide. */
export function setColumnValuesToCheck(model: FilterModel, rule: SetColumnsOnceText): string[] {
  if (!model || typeof model !== 'object') return [];
  return rule.singleValue.filter((column) => equalsValue(model[column]) !== undefined);
}

/**
 * The filters a list applies when it opens (its address, a saved context), as `rule.columns` now
 * read them. A text model "equal to" a value on a single-value column becomes the set of that one
 * value when `values` (the column's values, as its check boxes list them) hold it exactly, case
 * included: the stored value, never a translated label. Every other model of these columns that is
 * not a set model goes, so the column opens without a filter. The saved filters keep the text model
 * until they are next saved, and the server still reads it (an export, the assistant). Returns
 * `model` itself when nothing changes.
 */
export function restoreSetColumnModels<M extends FilterModel>(
  model: M,
  rule: SetColumnsOnceText,
  values: Record<string, ReadonlyArray<unknown> | undefined>,
): M {
  if (!model || typeof model !== 'object') return model;
  const changed = rule.columns.filter((column) => Object.prototype.hasOwnProperty.call(model, column) && !isSetModel(model[column]));
  if (changed.length === 0) return model;
  const restored: Record<string, unknown> = { ...model };
  for (const column of changed) {
    const value = rule.singleValue.includes(column) ? equalsValue(model[column]) : undefined;
    if (value !== undefined && (values[column] ?? []).includes(value)) {
      restored[column] = { filterType: 'set', values: [value] };
    } else {
      delete restored[column];
    }
  }
  return restored as M;
}

/**
 * The filters the column values are read under: those of `model` the list keeps as they are (every
 * column but `rule.columns`, and their set models), plus `extraFilters`. The server then applies
 * the same defaults as on the list (retired or done records hidden unless a filter names them).
 */
export function setColumnValuesFilters(
  model: FilterModel,
  rule: SetColumnsOnceText,
  extraFilters?: Record<string, unknown> | null,
): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const [column, entry] of Object.entries(model ?? {})) {
    if (!rule.columns.includes(column) || isSetModel(entry)) kept[column] = entry;
  }
  return { ...kept, ...(extraFilters ?? {}) };
}

/**
 * `restoreSetColumnModels` on the filters a page opens with. When one of them is "equal to" a value
 * on a single-value column, the values of those columns are read once from `valuesEndpoint`, under
 * the other filters the list opens with (`setColumnValuesFilters`; `extraFilters`, those the
 * address adds outside `filters`); `ready` stays false until then. Values that cannot be read
 * leave those filters out.
 */
export function useRestoredSetColumnModels<M extends FilterModel>(
  model: M,
  rule: SetColumnsOnceText,
  valuesEndpoint: string,
  extraFilters?: Record<string, unknown> | null,
): { ready: boolean; model: M } {
  const fields = setColumnValuesToCheck(model, rule);
  const others = fields.length > 0 ? setColumnValuesFilters(model, rule, extraFilters) : {};
  const othersJson = Object.keys(others).length > 0 ? JSON.stringify(others) : '';
  const values = useQuery({
    queryKey: ['set-column-restore', valuesEndpoint, fields.join(','), othersJson],
    queryFn: async () => {
      const params: Record<string, unknown> = { fields: fields.join(',') };
      if (othersJson) params.filters = othersJson;
      return (await getWithListContext<Record<string, unknown[]>>(valuesEndpoint, params)).data ?? {};
    },
    enabled: fields.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  const waiting = fields.length > 0 && values.isPending;
  // `rule` is a constant of the page: the result keeps its identity while the inputs do.
  const restored = useMemo(
    () => (waiting ? model : restoreSetColumnModels(model, rule, values.data ?? {})),
    [waiting, model, rule, values.data],
  );
  return { ready: !waiting, model: restored };
}

/**
 * The previous / next of a record reads the list's filters from the record's address (inline, or
 * the saved context `ctx`), as the list does when it opens (`useRestoredSetColumnModels`): the id
 * list then holds the records "Back to the list" shows. Filters left as they were go as given; the
 * id list waits while the column values are read.
 */
export function useRestoredNavParams<P extends { filters?: string | null; enabled?: boolean }>(
  params: P,
  listEndpoint: string,
  rule: SetColumnsOnceText,
  valuesEndpoint: string,
): P {
  const location = useLocation();
  const search = params.filters ? `?filters=${encodeURIComponent(params.filters)}` : location.search;
  const saved = useUrlFilterModel(search, listEndpoint);
  const restored = useRestoredSetColumnModels(saved.model, rule, valuesEndpoint);
  const changed = restored.model !== saved.model;
  return {
    ...params,
    filters: changed ? JSON.stringify(restored.model ?? {}) : params.filters,
    enabled: (params.enabled ?? true) && saved.ready && restored.ready,
  };
}
