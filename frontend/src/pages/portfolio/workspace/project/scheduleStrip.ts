/**
 * Geometry of a project's schedule strip, on its Timeline tab: an axis in months bounded by the
 * dates the strip draws, with a margin, and the place of each mark on it, in percent of the strip's
 * width. The bar is the project as it stands: its planned dates until it starts, then its actual
 * start to its actual end, or to its planned end while it runs. Every drawn date that is set draws
 * something; a project without any has no strip.
 */

const DAY_MS = 86_400_000;

/** Room a month label needs, at 11px, its year included ("Sept. 2026" is 57px), with its padding. */
const LABEL_SPACING_PX = 66;
/** Widths of a label with its year and without, to drop one the right edge would cut. */
const LABEL_WITH_YEAR_PX = 62;
const LABEL_SHORT_PX = 34;
/** Width the strip is laid out for until it is measured. */
const DEFAULT_WIDTH_PX = 800;

export type ScheduleStripDates = {
  plannedStart?: string | null;
  plannedEnd?: string | null;
  baselineStart?: string | null;
  baselineEnd?: string | null;
  notBefore?: string | null;
  deadline?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  /** Today, drawn only when it falls on the axis (it does not stretch it). */
  today: string;
};

export type StripSpan = { left: number; width: number };

/**
 * A pair of dates: a bar from the first day to the end of the last one when both are set in order,
 * otherwise a mark on each date that is set (a start alone, an end alone, an end before the start).
 */
export type StripRange = { span: StripSpan | null; start: number | null; end: number | null };

/** What the bar shows: the planned dates, the actual start then the planned end, or the actual dates. */
export type StripBarKind = 'planned' | 'actualThenPlanned' | 'actual';

export type ScheduleStripLayout = {
  /** First day of the axis and the day after its last one, as UTC day numbers. */
  start: number;
  end: number;
  /** The labelled months, at their first day. */
  months: Array<{ left: number; label: string }>;
  bar: StripRange;
  barKind: StripBarKind;
  /**
   * Where the part of the bar after the deadline starts, in percent of the bar's own width (0 when
   * the whole bar is after it); null when the bar ends on or before the deadline.
   */
  lateFrom: number | null;
  baseline: StripRange;
  notBefore: number | null;
  deadline: number | null;
  /** The bar ends after the deadline. */
  deadlineMissed: boolean;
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

/**
 * Months between two labels, so that labels never meet at this width: every month, every 2, 3 or 6,
 * then whole years.
 */
export function monthStep(monthWidthPx: number): number {
  const needed = Math.ceil(LABEL_SPACING_PX / Math.max(monthWidthPx, 0.001));
  const step = [1, 2, 3, 6, 12].find((candidate) => candidate >= needed);
  return step ?? Math.ceil(needed / 12) * 12;
}

export function scheduleStripLayout(
  dates: ScheduleStripDates,
  locale: string,
  widthPx: number = DEFAULT_WIDTH_PX,
): ScheduleStripLayout | null {
  const plannedStart = stripDay(dates.plannedStart);
  const plannedEnd = stripDay(dates.plannedEnd);
  const baselineStart = stripDay(dates.baselineStart);
  const baselineEnd = stripDay(dates.baselineEnd);
  const notBefore = stripDay(dates.notBefore);
  const deadline = stripDay(dates.deadline);
  const actualStart = stripDay(dates.actualStart);
  const actualEnd = actualStart != null ? stripDay(dates.actualEnd) : null;
  // A project that has started shows its actual start; its end once it has one, its planned end until then.
  const barKind: StripBarKind = actualStart == null ? 'planned' : actualEnd == null ? 'actualThenPlanned' : 'actual';
  const barStart = actualStart ?? plannedStart;
  const barEnd = barKind === 'actual' ? actualEnd : plannedEnd;
  const present = [barStart, barEnd, baselineStart, baselineEnd, notBefore, deadline]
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
  // A bar covers its last day: a one-day project is one day wide (and at least 2px, on screen).
  const range = (from: number | null, to: number | null): StripRange => (
    from != null && to != null && to >= from
      ? { span: { left: at(from), width: at(to + 1) - at(from) }, start: null, end: null }
      : { span: null, start: from != null ? at(from) : null, end: to != null ? at(to) : null }
  );

  const width = widthPx > 0 ? widthPx : DEFAULT_WIDTH_PX;
  const monthDays: number[] = [];
  for (let day = start; day < end; day = monthStart(day, 1)) monthDays.push(day);
  // Measured on the shortest month (28 days), so February's label too keeps its room.
  const step = monthStep((width * 28) / length);
  const short = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const withYear = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const months: ScheduleStripLayout['months'] = [];
  monthDays.forEach((day) => {
    const date = new Date(day * DAY_MS);
    const month = date.getUTCMonth();
    // With whole years, a label every `step / 12` years, counted from the year.
    const onStep = step <= 12 ? month % step === 0 : month === 0 && date.getUTCFullYear() % (step / 12) === 0;
    if (!onStep) return;
    // The year is written on the first label and in January.
    const yearShown = months.length === 0 || month === 0;
    const left = at(day);
    // A label the right edge would cut is left out.
    if ((left / 100) * width + (yearShown ? LABEL_WITH_YEAR_PX : LABEL_SHORT_PX) > width) return;
    months.push({ left, label: (yearShown ? withYear : short).format(date) });
  });

  const bar = range(barStart, barEnd);
  // The bar is late from the day after the deadline; the deadline is missed when it ends after it.
  const deadlineMissed = deadline != null && barEnd != null && barEnd > deadline;
  let lateFrom: number | null = null;
  if (bar.span && deadlineMissed && barStart != null && barEnd != null) {
    lateFrom = Math.max(0, ((deadline + 1 - barStart) / (barEnd + 1 - barStart)) * 100);
  }
  const today = stripDay(dates.today);
  return {
    start,
    end,
    months,
    bar,
    barKind,
    lateFrom,
    baseline: range(baselineStart, baselineEnd),
    notBefore: notBefore != null ? at(notBefore) : null,
    deadline: deadline != null ? at(deadline) : null,
    deadlineMissed,
    today: today != null && today >= start && today < end ? at(today) : null,
  };
}
