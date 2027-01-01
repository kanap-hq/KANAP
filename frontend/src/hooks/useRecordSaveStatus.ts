import React from 'react';
import type { AutosaveStatus } from './useAutosave';
import { useUnloadGuard } from './useUnloadGuard';

const SAVED_LINGER_MS = 1500;

/** Observe the page's own queue. A burst is saved only when every edit succeeded. */
export function useRecordSaveStatus(record: string) {
  const [status, setStatus] = React.useState<AutosaveStatus>('idle');
  const batch = React.useMemo(() => ({ pending: 0, failed: false }), [record]);
  const active = React.useRef(batch);
  React.useLayoutEffect(() => {
    active.current = batch;
    setStatus('idle');
  }, [batch]);

  React.useEffect(() => {
    if (status !== 'saved') return;
    const timer = window.setTimeout(() => setStatus('idle'), SAVED_LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [status, batch]);

  const track = React.useCallback(<T>(work: Promise<T>): Promise<T> => {
    if (active.current !== batch) return work;
    if (batch.pending === 0) batch.failed = false;
    batch.pending += 1;
    setStatus('saving');
    const settle = (ok: boolean) => {
      if (active.current !== batch) return;
      if (!ok) batch.failed = true;
      batch.pending -= 1;
      if (batch.pending === 0) setStatus(batch.failed ? 'idle' : 'saved');
    };
    void work.then((value) => settle(value !== false), () => settle(false));
    return work;
  }, [batch]);

  // A save already sent is lost if the page goes before it lands.
  useUnloadGuard(() => batch.pending > 0);

  return { status, track };
}
