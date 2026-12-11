import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { analyticsFieldKey, getAnalyticsAxes, isAnalyticsActive, type AnalyticsAxis } from '../services/analytics';
import { usageAllowsLineType, type LineType } from '../constants/lineTypeUsage';

export const ANALYTICS_AXES_QUERY_KEY = ['analytics-axes'] as const;
/** The axes query, shared by the hook and the pages that wait for it before showing (BudgetLineRoute). */
export const analyticsAxesQuery = { queryKey: ANALYTICS_AXES_QUERY_KEY, queryFn: getAnalyticsAxes, staleTime: 5 * 60_000 };

export type AnalyticsAxes = {
  /** False until the dimensions are loaded (or while the hook is disabled). */
  ready: boolean;
  /** The last load failed: `axes` is then empty and says nothing about the tenant. */
  isError: boolean;
  /** Every dimension, disabled ones included, in order: sort order, then name, then code. */
  axes: AnalyticsAxis[];
  /**
   * Dimensions enabled now, in order. Forms, lists, filters and reports show these only. With a
   * scope, only those that apply to its lines.
   */
  enabled: AnalyticsAxis[];
  byId: Map<string, AnalyticsAxis>;
};

/**
 * The dimension applies to lines of `scope`: used for both types (null), or for that one. A value a
 * line holds on a dimension that does not apply to its type stays stored and is never shown.
 */
export function axisAppliesTo(axis: Pick<AnalyticsAxis, 'applies_to'>, scope: LineType): boolean {
  return usageAllowsLineType(axis.applies_to, scope);
}

/**
 * Lines of `scope` must hold a value on the dimension: it is required, enabled now and applies to
 * them. The server's rule; a disabled dimension keeps its setting, ignored.
 */
export function axisRequiredFor(
  axis: Pick<AnalyticsAxis, 'required' | 'applies_to' | 'status' | 'disabled_at'>,
  scope: LineType,
): boolean {
  return !!axis.required && isAnalyticsActive(axis) && axisAppliesTo(axis, scope);
}

/**
 * A known dimension the screen shows no field for: disabled, or (with a scope) not applying to its
 * lines. A write leaves its value out. An unknown id (dimensions not loaded) is not hidden: the
 * server decides.
 */
export function isHiddenAxis(axes: Pick<AnalyticsAxes, 'byId' | 'enabled'>, axisId: string): boolean {
  return axes.byId.has(axisId) && !axes.enabled.some((axis) => axis.id === axisId);
}

// The server's order (sort order, then lower(name), then code), repeated so a screen never depends
// on the response order.
function compareAxes(a: AnalyticsAxis, b: AnalyticsAxis): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  const an = a.name.toLowerCase();
  const bn = b.name.toLowerCase();
  if (an !== bn) return an < bn ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return 0;
}

/**
 * Pure core of the hook, exported for tests and callers that already hold the dimensions. `scope`
 * narrows `enabled` only: `axes` and `byId` stay complete, for the names of held values and edit
 * conflicts.
 */
export function buildAnalyticsAxes(
  list: AnalyticsAxis[],
  ready = true,
  isError = false,
  asOf: Date = new Date(),
  scope?: LineType | null,
): AnalyticsAxes {
  const axes = [...list].sort(compareAxes);
  const byId = new Map<string, AnalyticsAxis>();
  for (const axis of axes) byId.set(axis.id, axis);
  return {
    ready,
    isError,
    axes,
    enabled: axes.filter((axis) => isAnalyticsActive(axis, asOf) && (!scope || axisAppliesTo(axis, scope))),
    byId,
  };
}

/**
 * The dimension columns of the OPEX and CAPEX lists: one per enabled dimension (`analytics_<id>`), in
 * dimension order. `required`: the dimension is required for the lines of `scope` (`axisRequiredFor`); the lists show
 * those columns by default (lot C1, decision 3). Without a scope, required dimensions of either
 * nature are shown (the unified budget list).
 */
export function analyticsListColumns(
  axes: Pick<AnalyticsAxes, 'enabled'>,
  scope?: LineType,
): Array<{ field: string; label: string; required: boolean }> {
  const required = (axis: AnalyticsAxis) => scope ? axisRequiredFor(axis, scope) : !!axis.required && isAnalyticsActive(axis);
  return axes.enabled.map((axis) => ({ field: analyticsFieldKey(axis.id), label: axis.name, required: required(axis) }));
}

const EMPTY: AnalyticsAxis[] = [];

/**
 * The tenant's dimensions. Pass the line type (`scope`) wherever the list belongs to OPEX or CAPEX
 * lines: `enabled` then holds only the dimensions that apply to it. Admin screens pass none.
 */
export function useAnalyticsAxes(options?: { enabled?: boolean; scope?: LineType | null }): AnalyticsAxes {
  const enabled = options?.enabled ?? true;
  const scope = options?.scope ?? null;
  const query = useQuery({ ...analyticsAxesQuery, enabled });
  const list = query.data ?? EMPTY;
  const ready = enabled && (query.isSuccess || query.isError);
  const isError = enabled && query.isError;
  return useMemo(() => buildAnalyticsAxes(list, ready, isError, undefined, scope), [list, ready, isError, scope]);
}
