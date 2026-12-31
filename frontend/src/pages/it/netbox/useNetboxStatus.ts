import { useQuery } from '@tanstack/react-query';
import { netboxApi } from '../../../api/endpoints/netbox';

const POLL_MS = 3000;

/** The connection and its last synchronisation, followed while one runs. */
export function useNetboxStatus({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['netbox-status'],
    queryFn: () => netboxApi.getStatus(),
    enabled,
    refetchInterval: (query) => (query.state.data?.sync.status === 'running' ? POLL_MS : false),
  });
}
