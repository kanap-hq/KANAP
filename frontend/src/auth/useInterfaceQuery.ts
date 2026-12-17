import { useLayoutEffect, useState } from 'react';
import { hashKey, useQuery, type UseQueryOptions } from '@tanstack/react-query';

/** These reads can combine Applications and Infrastructure. AuthProvider resets only the
 * marked queries when the same person's access changes, including in-flight requests. */
export const interfaceAccessMeta = { interfaceAccess: true };

export function accessRefused(error: unknown) {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 401 || status === 403 || status === 404;
}

/**
 * React Query retains the last success on refetch errors. A new panel or selection must
 * first receive its own response. On a background refresh, keep the current form mounted
 * through a transient failure, but never render a previously authorised value after refusal.
 */
export function useInterfaceQuery<T>(options: UseQueryOptions<T>, protect = true) {
  const query = useQuery<T>(protect ? {
    ...options, meta: interfaceAccessMeta, refetchOnMount: 'always', staleTime: 0,
  } : options);
  // A later outage must not reveal the cached value again after a refusal.
  // Remember only the current authorised selection, never the data itself.
  const key = hashKey(options.queryKey);
  const [confirmed, setConfirmed] = useState<string>();
  const refused = accessRefused(query.error) || accessRefused(query.failureReason);
  const fresh = query.isSuccess && query.fetchStatus === 'idle' && !query.isPlaceholderData;
  const visible = !protect || (query.isEnabled && !refused && (fresh || confirmed === key));
  useLayoutEffect(() => {
    setConfirmed(protect && visible && query.data !== undefined ? key : undefined);
  }, [key, visible, protect, query.data]);
  return { ...query, data: visible ? query.data : undefined, isLoading: query.isLoading || (!visible && query.isFetching) };
}
