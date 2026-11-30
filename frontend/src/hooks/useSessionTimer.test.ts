import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionTimer } from './useSessionTimer';

const DAY = 24 * 60 * 60_000;

// The access token's lifetime comes from the configuration file: one past 24.8 days must not end
// at once, as a single browser timer would.
describe('useSessionTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-01T09:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('warns a minute before and expires at the end of a 30-day token, not at once', () => {
    const onExpiringSoon = vi.fn();
    const onExpired = vi.fn();
    renderHook(() => useSessionTimer({ tokenExpiresAt: Date.now() + 30 * DAY, onExpiringSoon, onExpired }));
    vi.advanceTimersByTime(1_000);
    expect(onExpiringSoon).not.toHaveBeenCalled();
    expect(onExpired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30 * DAY - 61_000);
    expect(onExpiringSoon).toHaveBeenCalledTimes(1);
    expect(onExpired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(onExpired).toHaveBeenCalledTimes(1);
  });
});
