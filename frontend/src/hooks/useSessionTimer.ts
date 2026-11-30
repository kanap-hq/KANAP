import { useEffect, useRef, useCallback } from 'react';
import { callAt } from '../utils/callAt';

interface UseSessionTimerOptions {
  tokenExpiresAt: number | null;
  onExpiringSoon?: () => void;
  onExpired?: () => void;
  warningBufferMs?: number;
}

/**
 * Hook to track token expiration and trigger callbacks when the session
 * is about to expire or has expired.
 */
export function useSessionTimer({
  tokenExpiresAt,
  onExpiringSoon,
  onExpired,
  warningBufferMs = 60000, // 1 minute before expiry
}: UseSessionTimerOptions) {
  // The access token's lifetime comes from the configuration file and may be longer than a browser
  // timer holds: `callAt` waits in wakes of at most a day.
  const cancelExpiryRef = useRef<(() => void) | null>(null);
  const cancelWarningRef = useRef<(() => void) | null>(null);

  const clearTimers = useCallback(() => {
    cancelExpiryRef.current?.();
    cancelExpiryRef.current = null;
    cancelWarningRef.current?.();
    cancelWarningRef.current = null;
  }, []);

  useEffect(() => {
    clearTimers();

    if (!tokenExpiresAt) {
      return;
    }

    const now = Date.now();
    const timeUntilExpiry = tokenExpiresAt - now;
    const timeUntilWarning = timeUntilExpiry - warningBufferMs;

    // Already expired
    if (timeUntilExpiry <= 0) {
      onExpired?.();
      return;
    }

    // Set up warning timer
    if (timeUntilWarning > 0 && onExpiringSoon) {
      cancelWarningRef.current = callAt(tokenExpiresAt - warningBufferMs, () => {
        onExpiringSoon();
      });
    }

    // Set up expiry timer
    cancelExpiryRef.current = callAt(tokenExpiresAt, () => {
      onExpired?.();
    });

    return () => {
      clearTimers();
    };
  }, [tokenExpiresAt, onExpiringSoon, onExpired, warningBufferMs, clearTimers]);

  return {
    clearTimers,
    isExpired: tokenExpiresAt ? Date.now() >= tokenExpiresAt : false,
    timeUntilExpiry: tokenExpiresAt ? Math.max(0, tokenExpiresAt - Date.now()) : null,
  };
}
