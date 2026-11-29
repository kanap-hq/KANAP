import { useCallback, useRef, useState } from 'react';

/**
 * A switch that saves at once: inactive from the click until `onToggle` settles (the save, then the
 * list read again), so a quick second click is never sent with the value of before.
 */
export function usePendingSwitch(onToggle: () => void | Promise<unknown>): [boolean, () => void] {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const toggle = useCallback(() => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const done = () => {
      pending.current = false;
      setBusy(false);
    };
    try {
      void Promise.resolve(onToggle()).catch(() => undefined).finally(done);
    } catch {
      done();
    }
  }, [onToggle]);
  return [busy, toggle];
}
