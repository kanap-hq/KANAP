import { act, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionManager } from './SessionManager';

const navigateMock = vi.fn();

const authState = {
  token: 'access-token',
  tokenExpiresAt: Date.now() + 60_000,
  refreshAccessToken: vi.fn<() => Promise<'refreshed' | 'ended' | 'unavailable' | 'superseded'>>(),
  logout: vi.fn<() => Promise<void>>(),
};

vi.mock('./AuthContext', () => ({
  useAuth: () => authState,
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

function createStorageMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, String(value));
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SessionManager', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-01T09:00:00Z'));
    vi.clearAllMocks();

    authState.token = 'access-token';
    authState.tokenExpiresAt = Date.now() + 60_000;
    authState.refreshAccessToken.mockResolvedValue('refreshed');
    authState.logout.mockResolvedValue();

    const storage = createStorageMock({
      refresh_ttl_ms: String(4 * 60 * 60 * 1000),
    });
    vi.stubGlobal('localStorage', storage);
    Object.defineProperty(window, 'localStorage', {
      value: storage,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('refreshes instead of logging out when the access token expires', async () => {
    authState.tokenExpiresAt = Date.now() + 1_000;

    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_001);
    });

    expect(authState.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(authState.logout).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('does not log out while a refresh started by the warning timer is still in flight', async () => {
    const pendingRefresh = deferred<'refreshed'>();
    authState.tokenExpiresAt = Date.now() + 61_000;
    authState.refreshAccessToken.mockImplementation(() => pendingRefresh.promise);

    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });

    expect(authState.refreshAccessToken).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(authState.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(authState.logout).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();

    await act(async () => {
      pendingRefresh.resolve('refreshed');
      await pendingRefresh.promise;
    });

    expect(authState.logout).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('keeps the session when the refresh server is unreachable and tries again at expiry', async () => {
    authState.tokenExpiresAt = Date.now() + 61_000;
    authState.refreshAccessToken.mockResolvedValue('unavailable');

    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>,
    );

    // Warning timer (1 min before expiry).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(authState.refreshAccessToken).toHaveBeenCalledTimes(1);

    // Expiry timer tries again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(authState.refreshAccessToken).toHaveBeenCalledTimes(2);
    expect(authState.logout).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('logs out and redirects to login when the refresh ends the session', async () => {
    authState.tokenExpiresAt = Date.now() + 1_000;
    authState.refreshAccessToken.mockResolvedValue('ended');

    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_001);
    });

    expect(authState.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(authState.logout).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith('/login?sessionExpired=true', { replace: true });
  });

  it('leaves a session cleared during the refresh alone (no second logout, no expired notice)', async () => {
    authState.tokenExpiresAt = Date.now() + 1_000;
    authState.refreshAccessToken.mockResolvedValue('superseded');

    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_001);
    });

    expect(authState.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(authState.logout).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('redirects to login without remembering the current route after idle expiration', async () => {
    vi.useRealTimers();
    window.localStorage.setItem('last_activity_at', String(Date.now() - 5_000));
    window.localStorage.setItem('refresh_ttl_ms', '1000');

    render(
      <MemoryRouter initialEntries={['/portfolio/tasks/42?focus=activity#comments']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(authState.logout).toHaveBeenCalledTimes(1);
    });

    expect(navigateMock).toHaveBeenCalledWith('/login?sessionExpired=true', { replace: true });
  });

  /**
   * The shortest inactivity the installation offers (15 minutes) beside a 15-minute access token:
   * the server slides the session's expiry at each refresh, and the client refreshes a minute before
   * the access token ends, so a person at work keeps the session; a person away is signed out once
   * the inactivity has passed.
   */
  describe('with an inactivity as long as the access token (15 minutes)', () => {
    const FIFTEEN_MINUTES = 15 * 60_000;

    function serverOfSessions() {
      const server = { expiresAt: Date.now() + FIFTEEN_MINUTES, refreshes: 0, refused: 0 };
      authState.tokenExpiresAt = Date.now() + FIFTEEN_MINUTES;
      authState.refreshAccessToken.mockImplementation(async () => {
        if (Date.now() >= server.expiresAt) {
          server.refused += 1;
          return 'ended';
        }
        server.expiresAt = Date.now() + FIFTEEN_MINUTES;
        authState.tokenExpiresAt = Date.now() + FIFTEEN_MINUTES;
        server.refreshes += 1;
        return 'refreshed';
      });
      localStorage.setItem('refresh_ttl_ms', String(FIFTEEN_MINUTES));
      localStorage.setItem('last_activity_at', String(Date.now()));
      return server;
    }

    const view = () => (
      <MemoryRouter initialEntries={['/']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>
    );

    it('keeps the session of a person at work for two hours', async () => {
      const server = serverOfSessions();
      const { rerender } = render(view());
      for (let minute = 0; minute < 120; minute += 1) {
        await act(async () => {
          window.dispatchEvent(new Event('mousemove'));
          await vi.advanceTimersByTimeAsync(60_000);
        });
        // The access token's new expiry reaches the manager, as AuthContext renders it.
        rerender(view());
      }
      expect(server.refused).toBe(0);
      expect(server.refreshes).toBeGreaterThanOrEqual(8);
      expect(authState.logout).not.toHaveBeenCalled();
      expect(navigateMock).not.toHaveBeenCalled();
    });

    it('signs out a person away once the 15 minutes have passed', async () => {
      serverOfSessions();
      render(view());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(14 * 60_000);
      });
      expect(authState.logout).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000 + 1_000);
      });
      // The idle deadline and the expiry of the access token both end it (the real sign-out clears the token).
      expect(authState.logout).toHaveBeenCalled();
      expect(navigateMock).toHaveBeenCalledWith('/login?sessionExpired=true', { replace: true });
    });
  });

  /**
   * The longest inactivity the installation offers (30 days) is past what a browser timer holds
   * (2^31 − 1 ms, 24.8 days): a longer delay fires at once and signed everyone out at sign-in.
   * The wait goes in wakes of at most a day, each reading the clock again.
   */
  describe('with an inactivity of 30 days', () => {
    const DAY = 24 * 60 * 60_000;
    const view = () => (
      <MemoryRouter initialEntries={['/']}>
        <SessionManager>
          <div>Child</div>
        </SessionManager>
      </MemoryRouter>
    );

    beforeEach(() => {
      // An access token as long as the file may set it: its timers too are past the limit.
      authState.tokenExpiresAt = Date.now() + 60 * DAY;
      localStorage.setItem('refresh_ttl_ms', String(30 * DAY));
      localStorage.setItem('last_activity_at', String(Date.now()));
    });

    const advance = (ms: number) => act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

    it('keeps the session at sign-in, at 24 days and at 29 days 23 hours, and ends it at 30 days', async () => {
      render(view());
      await advance(1_000);
      expect(authState.logout).not.toHaveBeenCalled();
      expect(authState.refreshAccessToken).not.toHaveBeenCalled();
      await advance(24 * DAY - 1_000);
      expect(authState.logout).not.toHaveBeenCalled();
      await advance(5 * DAY + 23 * 60 * 60_000);
      expect(authState.logout).not.toHaveBeenCalled();
      await advance(60 * 60_000);
      expect(authState.logout).toHaveBeenCalledTimes(1);
      expect(navigateMock).toHaveBeenCalledWith('/login?sessionExpired=true', { replace: true });
    });

    it('moves the end 30 days past an activity on day 20', async () => {
      render(view());
      await advance(20 * DAY);
      await act(async () => {
        window.dispatchEvent(new Event('mousemove'));
        await vi.advanceTimersByTimeAsync(1_000);
      });
      await advance(15 * DAY);
      expect(authState.logout).not.toHaveBeenCalled();
      await advance(15 * DAY);
      expect(authState.logout).toHaveBeenCalledTimes(1);
    });
  });
});
