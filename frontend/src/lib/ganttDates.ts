import { registerScaleUnit } from '@svar-ui/react-gantt';
import type { IApi } from '@svar-ui/react-gantt';
import { localTodayYmd } from './datetime';

// The Gantt library reads local dates and an exclusive end, our records hold calendar days with
// the last day included. Both Gantt charts convert here.

const shiftDays = (date: Date, days: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** Local midnight of a calendar day (`YYYY-MM-DD`), moved by `offset` days. */
export function ganttDay(ymd: string, offset = 0): Date {
  const [year, month, day] = ymd.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day + offset);
}

/** Last day (`YYYY-MM-DD`) of a bar that stops at an exclusive end. */
export function lastDayOf(end: Date): string {
  return localTodayYmd(shiftDays(end, -1));
}

/** Local midnight of the Monday of the week that holds the date. */
export function startOfWeekMonday(date: Date): Date {
  return shiftDays(date, -((date.getDay() + 6) % 7));
}

// The library starts its weeks on Sunday, our labels are ISO weeks.
registerScaleUnit('week', {
  start: startOfWeekMonday,
  end: (date) => new Date(shiftDays(startOfWeekMonday(date), 7).getTime() - 1),
  isSame: (a, b) => startOfWeekMonday(a).getTime() === startOfWeekMonday(b).getTime(),
  add: (date, weeks) => {
    const moved = new Date(date);
    moved.setDate(moved.getDate() + weeks * 7);
    return moved;
  },
});

/**
 * Where today stands in the range the chart draws: 0 on its first day, 1 at its exclusive end.
 * The chart rounds the requested range (`start` to `end`, exclusive) to whole cells, and gives
 * every month the same width: its own scale measures today as it measures the bars.
 */
export function todayRatio(
  scales: ReturnType<IApi['getState']>['_scales'] | undefined,
  start: Date,
  end: Date,
): number {
  const today = shiftDays(new Date(), 0);
  const from = scales?.start ?? start;
  const to = scales?.end ?? end;
  const ratio = (today.getTime() - from.getTime()) / (to.getTime() - from.getTime());
  if (!scales?.diff || !(ratio >= 0 && ratio < 1)) return ratio;
  return scales.diff(today, from, scales.lengthUnit) / scales.diff(to, from);
}
