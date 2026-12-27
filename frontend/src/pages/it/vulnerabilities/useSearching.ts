import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../../../api';

/** What the lists still wait for (`GET /vulnerabilities/searching`, and `searching` in their answers). */
export type Searching = { technologies: number };

const waits = (searching: Searching | undefined) => (searching?.technologies ?? 0) > 0;

/** Every 5 seconds for a minute (a number just changed), then every 30 (a large import). */
const delay = (reads: number) => (reads < 12 ? 5_000 : 30_000);

/**
 * The searches the list on screen lacks: from its answer (`noteAnswer`), then read again while one is
 * running, and only then. `null` when nothing waits. `onDone`: the last one ended, the list is to be
 * read again.
 */
export function useSearching(onDone: () => void) {
  const [answer, setAnswer] = useState<{ id: number; searching?: Searching }>({ id: 0 });
  const noteAnswer = useCallback((list: Record<string, unknown>) => {
    const searching = list.searching as Searching | undefined;
    setAnswer((last) => (waits(searching) || waits(last.searching) ? { id: last.id + 1, searching } : last));
  }, []);
  const { data } = useQuery({
    queryKey: ['vulnerabilities', 'searching', answer.id],
    queryFn: async () => (await api.get<Searching>('/vulnerabilities/searching')).data,
    enabled: waits(answer.searching),
    initialData: answer.searching,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchInterval: ({ state }) => (waits(state.data) ? delay(state.dataUpdateCount + state.errorUpdateCount) : false),
  });
  const done = waits(answer.searching) && !waits(data);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    if (done) onDoneRef.current();
  }, [done, answer.id]);
  return { searching: data && waits(data) ? data : null, noteAnswer };
}
