import { describe, expect, it } from 'vitest';
import { localTodayYmd } from './datetime';

describe('localTodayYmd', () => {
  it('writes the local day of a date as YYYY-MM-DD, month and day on two digits', () => {
    expect(localTodayYmd(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});