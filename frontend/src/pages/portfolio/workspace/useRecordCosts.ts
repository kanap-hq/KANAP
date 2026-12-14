import { useQuery } from '@tanstack/react-query';
import api from '../../../api';
import { viewerTimeZone } from '../../../lib/viewerTimeZone';
import { COSTS_QUERY_KEY, type RecordCosts } from './costsTypes';

export function useRecordCosts(kind: 'projects' | 'requests', id?: string) {
  return useQuery<RecordCosts>({
    queryKey: [...COSTS_QUERY_KEY, kind, id],
    // The hours logged are dated in the reader's time zone, as on the time logged report.
    queryFn: async () => (await api.get(`/portfolio/${kind}/${id}/costs`, { params: { tz: viewerTimeZone() } })).data,
    enabled: !!id,
    retry: false,
    // A daily cost, a contract type, time, an estimate or a budget line changes elsewhere: read the
    // costs again each time the tab shows and when the window regains focus. The amounts shown stay
    // until then.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}
