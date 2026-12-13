import React from 'react';
import type { AutosaveStatus } from '../../hooks/useAutosave';

/** How long "Saved" stays before the top bar goes quiet again, the delay the other record pages use. */
const SAVED_LINGER_MS = 1500;

/**
 * The save state a cartography record gives to its top bar (`PortfolioDetailWorkspaceShell`
 * `saveStatus`), as a supplier does: "Saving…" while a save the page started is on its way or waits
 * for its turn, then "Saved", then nothing.
 *
 * `track` runs the save the page wrote and follows it: the promise comes back as it is, the state
 * only reads it. It says "Saved" once the save landed, and nothing after a save that rejected or
 * that resolved to `false` (a page that reports its own refusal, a save it held back), so a refusal
 * keeps its own report and never turns into a success. A save started while "Saved" shows takes it
 * back at once.
 */
export function useRecordSaveStatus() {
  const [waiting, setWaiting] = React.useState(0);
  const [saved, setSaved] = React.useState(false);
  const savedTimerRef = React.useRef<number | null>(null);
  React.useEffect(() => () => {
    if (savedTimerRef.current != null) window.clearTimeout(savedTimerRef.current);
  }, []);

  /** Runs the save the page wrote and follows it: the promise comes back as it is, the state only reads it. */
  const track = React.useCallback(<T>(run: () => Promise<T>): Promise<T> => {
    if (savedTimerRef.current != null) {
      window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setSaved(false);
    setWaiting((count) => count + 1);
    return run().then(
      (value) => {
        setWaiting((count) => count - 1);
        // `false`: the save did not go, the page says why. Nothing to say here.
        if (value !== false) {
          setSaved(true);
          savedTimerRef.current = window.setTimeout(() => {
            savedTimerRef.current = null;
            setSaved(false);
          }, SAVED_LINGER_MS);
        }
        return value;
      },
      (error: unknown) => {
        setWaiting((count) => count - 1);
        throw error;
      },
    );
  }, []);

  const status: AutosaveStatus = waiting > 0 ? 'saving' : saved ? 'saved' : 'idle';
  return { status, track };
}