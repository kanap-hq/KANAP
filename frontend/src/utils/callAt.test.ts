import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callAt, LONG_WAIT_WAKE_MS, MAX_TIMER_DELAY_MS } from './callAt';

const DAY = 24 * 60 * 60_000;

describe('callAt', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-01T09:00:00Z'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('waits 30 days without any timer past the browser limit', () => {
    const delays: number[] = [];
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      delays.push(ms ?? 0);
      return real(fn, ms);
    }) as typeof setTimeout);
    const due = vi.fn();
    callAt(Date.now() + 30 * DAY, due);
    vi.advanceTimersByTime(30 * DAY - 1);
    expect(due).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(due).toHaveBeenCalledTimes(1);
    expect(Math.max(...delays)).toBeLessThanOrEqual(LONG_WAIT_WAKE_MS);
    expect(LONG_WAIT_WAKE_MS).toBeLessThan(MAX_TIMER_DELAY_MS);
  });

  it('reads the clock again at each wake: a machine asleep past the deadline ends it at the next wake', () => {
    const due = vi.fn();
    callAt(Date.now() + 3 * DAY, due);
    vi.setSystemTime(Date.now() + 5 * DAY);
    vi.advanceTimersByTime(LONG_WAIT_WAKE_MS);
    expect(due).toHaveBeenCalledTimes(1);
  });

  it('never calls before returning, and is cancelled', () => {
    const due = vi.fn();
    const cancel = callAt(Date.now() - 1, due);
    expect(due).not.toHaveBeenCalled();
    cancel();
    vi.advanceTimersByTime(DAY);
    expect(due).not.toHaveBeenCalled();
  });
});
