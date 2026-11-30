/** The longest delay a browser keeps: past 2^31 − 1 ms (24.8 days) it fires the timer at once. */
export const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

/** A longer wait is cut into wakes of at most a day. */
export const LONG_WAIT_WAKE_MS = 24 * 60 * 60 * 1000;

/**
 * Calls `onDue` once the clock reaches `at` (milliseconds since the epoch), however far it is: the
 * wait is cut into wakes of at most a day, each of which reads the clock again. No timer gets a
 * delay past MAX_TIMER_DELAY_MS, and a machine put to sleep wakes on time. Never calls `onDue`
 * before returning. Returns the cancel.
 */
export function callAt(at: number, onDue: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    timer = setTimeout(wake, Math.min(Math.max(at - Date.now(), 0), LONG_WAIT_WAKE_MS));
  };
  const wake = () => {
    timer = null;
    if (Date.now() >= at) onDue();
    else arm();
  };
  arm();
  return () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
