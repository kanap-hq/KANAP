import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

type WeekUnit = {
  start: (date: Date) => Date;
  end: (date: Date) => Date;
  isSame: (a: Date, b: Date) => boolean;
  add: (date: Date, weeks: number) => Date;
};
const units = vi.hoisted(() => ({} as Record<string, unknown>));
vi.mock('@svar-ui/react-gantt', () => ({
  registerScaleUnit: (unit: string, config: unknown) => { units[unit] = config; },
}));

import { localTodayYmd } from './datetime';
import { ganttDay, lastDayOf, todayRatio } from './ganttDates';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const initialZone = env.TZ;
const week = () => units.week as WeekUnit;

describe.each(['America/New_York', 'Europe/Paris'])('Gantt days in %s', (zone) => {
  beforeAll(() => { env.TZ = zone; });
  afterAll(() => {
    if (initialZone === undefined) delete env.TZ;
    else env.TZ = initialZone;
  });

  it('runs in the time zone', () => {
    expect(new Date(2026, 11, 14).getTimezoneOffset()).toBe(zone === 'Europe/Paris' ? -60 : 300);
  });

  it('reads a calendar day at local midnight', () => {
    expect(ganttDay('2026-12-14')).toEqual(new Date(2026, 11, 14));
    expect(ganttDay('2026-12-14T00:00:00.000Z')).toEqual(new Date(2026, 11, 14));
    expect(ganttDay('2026-12-31', 1)).toEqual(new Date(2027, 0, 1));
  });

  // The clocks change on 8 March and 1 November in New York, on 29 March and 25 October in Paris.
  it.each(['2026-12-14', '2026-03-08', '2026-11-01', '2026-03-29', '2026-10-25'])('gives the last day back for %s', (day) => {
    expect(lastDayOf(ganttDay(day, 1))).toBe(day);
    expect(localTodayYmd(ganttDay(day))).toBe(day);
  });

  it('registers a week from Monday to Sunday', () => {
    const monday = new Date(2026, 11, 28);
    expect(week().start(new Date(2026, 11, 31))).toEqual(monday);
    expect(week().start(new Date(2027, 0, 3, 23, 30))).toEqual(monday);
    expect(week().end(monday)).toEqual(new Date(2027, 0, 3, 23, 59, 59, 999));
    expect(week().isSame(monday, new Date(2027, 0, 3))).toBe(true);
    expect(week().isSame(monday, new Date(2027, 0, 4))).toBe(false);
    // Over a clock change, a week later is still midnight.
    expect(week().add(new Date(2026, 9, 19), 2)).toEqual(new Date(2026, 10, 2));
  });

  it('places today in the range the chart draws, else in the range asked for', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 31, 15) });
    try {
      const start = new Date(2026, 11, 1);
      const end = new Date(2027, 0, 1);
      expect(todayRatio(undefined, start, end)).toBeCloseTo(30 / 31);
      // The drawn weeks run from 30 November to 3 January: 31 days out of 35.
      const days = (to: Date, from: Date) => Math.round((to.getTime() - from.getTime()) / 86400000);
      const drawn = { start: new Date(2026, 10, 30), end: new Date(2027, 0, 4), lengthUnit: 'day', diff: days };
      expect(todayRatio(drawn as unknown as Parameters<typeof todayRatio>[0], start, end)).toBeCloseTo(31 / 35);
      expect(todayRatio(undefined, start, new Date(2026, 11, 31))).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
