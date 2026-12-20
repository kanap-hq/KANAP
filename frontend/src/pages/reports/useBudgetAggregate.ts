import { useMemo, useRef } from 'react';
import { useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import api from '../../api';
import type { AggregateRequest, AggregateResult, BudgetScope } from './reportAggregates';
import { mergeFxMissing, type FxMissing } from '../../components/finance/fxMissing';

/** The aggregate route of each item type: CAPEX on the neutral route, its body naming the nature (`aggregateBody`). */
export const AGGREGATE_ENDPOINT: Record<BudgetScope, string> = {
  all: '/budget-lines/summary/aggregate',
  opex: '/spend-items/summary/aggregate',
  capex: '/budget-lines/summary/aggregate',
};

/** The body of an aggregate: `nature` goes in it on the neutral route, with the route's other options. */
export function aggregateBody(scope: BudgetScope, request: AggregateRequest): AggregateRequest & { nature?: 'capex' } {
  return scope === 'capex' ? { ...request, nature: 'capex' } : request;
}

/**
 * Query key prefix of each type's summary data: an import, a delete or a budget operation that
 * invalidates `['spend-items-summary']` (or CAPEX's) refreshes every aggregate of that type.
 */
export const SUMMARY_QUERY_KEY: Record<BudgetScope, string> = {
  all: 'budget-lines-summary',
  opex: 'spend-items-summary',
  capex: 'capex-items-summary',
};

export function aggregateQueryKey(scope: BudgetScope, request: AggregateRequest | null) {
  return [SUMMARY_QUERY_KEY[scope], 'aggregate', request] as const;
}

async function fetchAggregate(scope: BudgetScope, request: AggregateRequest, signal?: AbortSignal): Promise<AggregateResult> {
  const res = await api.post<AggregateResult>(AGGREGATE_ENDPOINT[scope], aggregateBody(scope, request), { signal });
  return res.data;
}

type Options = {
  enabled?: boolean;
  /**
   * While another state of the same type loads, keep showing the last answer dimmed (a filter or
   * an exclusion changed) instead of an empty report: only when it has the same measures and
   * the same group keys, so its numbers never sit under other labels. Never across item types.
   */
  keepPrevious?: boolean;
};

/** A stable output id such as "value" can represent different years or budget columns. */
function sameShape(a: AggregateRequest | null | undefined, b: AggregateRequest | null | undefined): boolean {
  if (!a || !b) return false;
  const { groupBy, measures } = a.spec;
  return groupBy.length === b.spec.groupBy.length && groupBy.every((key, i) => key === b.spec.groupBy[i])
    && measures.length === b.spec.measures.length && measures.every((measure, i) => {
      const next = b.spec.measures[i];
      return measure.id === next.id && measure.field === next.field && measure.fn === next.fn
        && measure.minus === next.minus && measure.part === next.part;
    });
}

function placeholder(scope: BudgetScope, request: AggregateRequest | null, keepPrevious?: boolean) {
  if (!keepPrevious) return undefined;
  return (previous: AggregateResult | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined) => (
    previousQuery?.queryKey[0] === SUMMARY_QUERY_KEY[scope] && sameShape(previousQuery.queryKey[2] as AggregateRequest | null, request) ? previous : undefined
  );
}

/**
 * One server aggregate of all budget lines, or of the chosen nature (`reportAggregates.ts` builds the request and
 * reads the answer). A null request asks nothing (the page waits for what the request needs).
 */
export function useBudgetAggregate(scope: BudgetScope, request: AggregateRequest | null, options: Options = {}): UseQueryResult<AggregateResult> {
  return useQuery({
    queryKey: aggregateQueryKey(scope, request),
    queryFn: ({ signal }) => fetchAggregate(scope, request as AggregateRequest, signal),
    enabled: request != null && options.enabled !== false,
    placeholderData: placeholder(scope, request, options.keepPrevious) as any,
  });
}

/**
 * Several aggregates of one type, asked together; `data` holds every answer once all are in, and
 * `fxMissing` what they leave out for lack of an exchange rate, merged.
 */
export function useBudgetAggregates(
  scope: BudgetScope,
  requests: readonly AggregateRequest[] | null,
  options: Options = {},
): { data: AggregateResult[] | undefined; fxMissing: FxMissing[]; isLoading: boolean; isPlaceholderData: boolean; isError: boolean; refetch: () => void } {
  const results = useQueries({
    queries: (requests ?? []).map((request) => ({
      queryKey: aggregateQueryKey(scope, request),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchAggregate(scope, request, signal),
      enabled: options.enabled !== false,
      placeholderData: placeholder(scope, request, options.keepPrevious) as any,
    })),
  });
  const data = requests != null && results.every((result) => result.data !== undefined) ? results.map((result) => result.data as AggregateResult) : undefined;
  const isLoading = requests != null && options.enabled !== false && results.some((result) => result.isLoading);
  const isError = results.some((result) => result.isError);
  const isPlaceholderData = results.some((result) => result.isPlaceholderData);
  // The same array while the answers do not change, so pages can memoize on it.
  const stable = useRef<AggregateResult[] | undefined>(undefined);
  const previous = stable.current;
  if (!data) stable.current = undefined;
  else if (!previous || previous.length !== data.length || data.some((answer, i) => answer !== previous[i])) stable.current = data;
  const answers = stable.current;
  const fxMissing = useMemo(() => mergeFxMissing(...(answers ?? []).map((answer) => answer.fxMissing)), [answers]);
  return {
    data: answers,
    fxMissing,
    isLoading,
    isPlaceholderData,
    isError,
    refetch: () => results.forEach((result) => { void result.refetch(); }),
  };
}

/** A collator for option lists, as `String.prototype.localeCompare` orders with the default locale. */
const collator = new Intl.Collator();
export const compareNames = (a: string, b: string): number => collator.compare(a, b);
