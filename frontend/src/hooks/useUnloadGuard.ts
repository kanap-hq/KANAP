import { useEffect, useRef } from 'react';

/**
 * A reload or a closed tab ends the page before a deferred save can run. While `isBusy`, the
 * browser asks for confirmation, and `flush` sends what waits at once: it may still reach the
 * server while the person answers.
 */
export function useUnloadGuard(isBusy: () => boolean, flush?: () => void) {
  const latest = useRef({ isBusy, flush });
  latest.current = { isBusy, flush };
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!latest.current.isBusy()) return;
      latest.current.flush?.();
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);
}
