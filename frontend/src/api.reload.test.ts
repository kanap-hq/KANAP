import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a save sent as the page reloads', () => {
  it('leaves at once, without waiting for a cookie read the page would not see end', async () => {
    // Chromium's cookie store, whose answer comes after the page has gone.
    vi.stubGlobal('cookieStore', { get: () => new Promise(() => undefined) });
    const send = vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => undefined);
    void api.patch('/locations/loc-1', { additional_info: 'Rack 4' }, { baseURL: '/api' });
    // What a page leaving still runs: the microtasks of the event, no timer.
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
