/**
 * Geometry of a project's schedule strip, on its Timeline tab: an axis in months bounded by the
 * project's dates with a margin, and the place of each mark on it, in percent of the strip's width.
 * A date that is not set draws nothing; a project without any date has no strip.
 */

const DAY_MS = 86_400_000;

export type ScheduleStripDates = {
  plannedStart?: string | null;
  plannedEnd?: string | null;
  baselineStart?: string | null;
  baselineEnd?: string | null;
  notBefore?: string | null;
  deadline?: string | null;
  actualStart?: string | null;
  /** Today, drawn only when it falls on the axis (it does not stretch it). */
  today: string;
};

export type StripSpan = { left: number; width: number };

export type ScheduleStripLayout = {
  /** First day of the axis and the day after its last one, as UTC day numbers. */
  start: number;
  end: number;
  /** The labelled months, at their first day. */
  months: Array<{ left: number; label: string }>;
  planned: StripSpan | null;
  baseline: StripSpan | null;
  notBefore: number | null;
  deadline: number | null;
  actualStart: number | null;
  today: number | null;
};

/** A day ("2027-03-08", or a timestamp of that day) as a UTC day number; null when unreadable. */
export function stripDay(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(time) ? Math.round(time / DAY_MS) : null;
}

function monthStart(day: number, offset = 0): number {
  const date = new Date(day * DAY_MS);
  return Math.round(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1) / DAY_MS);
}

/** Months between two labels: every month up to a year, then every second, every quarter, every year. */
function monthStep(monthCount: number): number {
  if (monthCount <= 12) return 1;
  if (monthCount <= 24) return 2;
  if (monthCount <= 48) return 3;
  return 12;
}

export function scheduleStripLayout(dates: ScheduleStripDates, locale: string): ScheduleStripLayout | null {
  const plannedStart = stripDay(dates.plannedStart);
  const plannedEnd = stripDay(dates.plannedEnd);
  const baselineStart = stripDay(dates.baselineStart);
  const baselineEnd = stripDay(dates.baselineEnd);
  const notBefore = stripDay(dates.notBefore);
  const deadline = stripDay(dates.deadline);
  const actualStart = stripDay(dates.actualStart);
  const present = [plannedStart, plannedEnd, baselineStart, baselineEnd, notBefore, deadline, actualStart]
    .filter((day): day is number => day != null);
  if (present.length === 0) return null;

  const first = Math.min(...present);
  const last = Math.max(...present);
  // The margin keeps a mark off the edges: 5 % of the span, at least half a month.
  const margin = Math.max(15, Math.round((last - first) * 0.05));
  const start = monthStart(first - margin);
  const end = monthStart(last + margin, 1);
  const length = end - start;
  const at = (day: number) => ((day - start) / length) * 100;
  const span = (from: number | null, to: number | null): StripSpan | null => (
    from != null && to != null && to >= from ? { left: at(from), width: at(to) - at(from) } : null
  );

  const monthDays: number[] = [];
  for (let day = start; day < end; day = monthStart(day, 1)) monthDays.push(day);
  const step = monthStep(monthDays.length);
  const short = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const withYear = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const months: ScheduleStripLayout['months'] = [];
  monthDays.forEach((day) => {
    const month = new Date(day * DAY_MS).getUTCMonth();
    if (month % step !== 0) return;
    const date = new Date(day * DAY_MS);
    // The year is written on the first label and in January.
    const label = (months.length === 0 || month === 0 ? withYear : short).format(date);
    months.push({ left: at(day), label });
  });

  const today = stripDay(dates.today);
  return {
    start,
    end,
    months,
    planned: span(plannedStart, plannedEnd),
    baseline: span(baselineStart, baselineEnd),
    notBefore: notBefore != null ? at(notBefore) : null,
    deadline: deadline != null ? at(deadline) : null,
    actualStart: actualStart != null ? at(actualStart) : null,
    today: today != null && today >= start && today < end ? at(today) : null,
  };
}
