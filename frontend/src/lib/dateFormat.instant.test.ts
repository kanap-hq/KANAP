// The reader's time zone is fixed before the first formatter is built (the formatters are cached).
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'Europe/Paris';

import { describe, expect, it } from 'vitest';
import { formatShortDate, formatShortInstantDate } from './dateFormat';

describe('formatShortInstantDate', () => {
  it('shows the local day of an instant, the one the History tab shows', () => {
    // 00:46 on 24 November in Paris.
    expect(formatShortInstantDate('2026-11-23T23:46:56.750Z', 'fr')).toBe('24 nov. 26');
    expect(formatShortInstantDate('2026-11-23T23:46:56.750Z', 'en')).toBe('24 Nov 26');
    expect(formatShortInstantDate('2026-11-23T23:46:56.750Z', 'de')).toBe('24. Nov. 26');
    expect(formatShortInstantDate(new Date('2026-11-23T23:46:56.750Z'), 'es')).toBe('24 nov 26');
  });

  it('gives the empty text for a missing or unreadable instant', () => {
    expect(formatShortInstantDate(null, 'en', { empty: '-' })).toBe('-');
    expect(formatShortInstantDate('', 'en', { empty: '-' })).toBe('-');
    expect(formatShortInstantDate('not a date', 'en', { empty: '-' })).toBe('-');
  });

  it('leaves a calendar date on its day with formatShortDate', () => {
    expect(formatShortDate('2026-11-23', 'en')).toBe('23 Nov 26');
    // A date-only value read as an instant would shift: that is why calendar fields keep formatShortDate.
    expect(formatShortDate('2026-11-23T23:46:56.750Z', 'en')).toBe('23 Nov 26');
  });
});
