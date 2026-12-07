import { afterEach, describe, expect, it, vi } from 'vitest';
import { viewerTimeZone } from './viewerTimeZone';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('viewerTimeZone', () => {
  it('returns the zone the browser reports', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () => ({ resolvedOptions: () => ({ timeZone: 'Europe/Paris' }) }) as unknown as typeof Intl.DateTimeFormat,
    );

    expect(viewerTimeZone()).toBe('Europe/Paris');
  });

  it('falls back to UTC when the browser throws', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('Intl.DateTimeFormat is unavailable');
    });

    expect(viewerTimeZone()).toBe('UTC');
  });
});