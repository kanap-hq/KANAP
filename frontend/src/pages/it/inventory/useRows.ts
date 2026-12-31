import React from 'react';
import { keepPreviousData, useInfiniteQuery, type QueryKey } from '@tanstack/react-query';

export const ROWS_LIMIT = 50;

/** A list read part by part, the next one on demand. A row that slid from a part to the next is shown once. */
export function useRows<T>(queryKey: QueryKey, read: (page: { page: number; limit: number }) => Promise<{ items: T[]; total: number }>, idOf: (row: T) => string, enabled: boolean) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => read({ page: pageParam, limit: ROWS_LIMIT }),
    initialPageParam: 1,
    getNextPageParam: ({ total }, _pages, page) => (page * ROWS_LIMIT < total ? page + 1 : undefined),
    enabled,
    placeholderData: keepPreviousData,
  });
  const pages = enabled ? query.data?.pages : undefined;
  const rows = React.useMemo(() => Array.from(new Map((pages ?? []).flatMap(({ items }) => items).map((row) => [idOf(row), row])).values()), [idOf, pages]);
  return {
    rows, total: pages?.[pages.length - 1]?.total ?? 0, ready: !enabled || !!query.data, failed: enabled && query.isError,
    more: { onMore: () => { void query.fetchNextPage(); }, loading: query.isFetchingNextPage },
  };
}
