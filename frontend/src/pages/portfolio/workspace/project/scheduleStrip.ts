/**
 * Geometry of a project's schedule strip, on its Timeline tab: an axis in months bounded by the
 * dates the strip draws, with a margin, and the place of each mark on it, in percent of the strip's
 * width. The bar is the project as it stands: its planned dates until it starts; once started, its
 * actual part (actual start to today, or to its actual end once finished) then its planned part (to
 * the planned end, when that is still ahead). Every drawn date that is set draws something; a
 * project without any has no strip.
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

/** A part of the bar: lived (from the actual start) or planned. */
export type StripPartKind = 'actual' | 'planned';

/**
 * One part of the bar, its first and last days included. `lateFrom` is where its part after the
 * deadline starts, in percent of the part's own width (0 when it is all after it), null when none is.
 */
export type StripPart = { kind: StripPartKind; from: number; to: number; span: StripSpan; lateFrom: number | null };

/**
 * The bar: its parts, in order; or, when its dates do not make a bar (a date alone, an end before
 * its start), a mark on each date, of the kind of that date.
 */
export type StripBar = {
  parts: StripPart[];
  start: { left: number; kind: StripPartKind } | null;
  end: { left: number; kind: StripPartKind } | null;
};

export type ScheduleStripLayout = {
  /** First day of the axis and the day after its last one, as UTC day numbers. */
  start: number;
  end: number;
  /** The labelled months, at their first day. */
  months: Array<{ left: number; label: string }>;
  bar: StripBar;
  /**
   * A started project still running whose planned end is behind (or before its actual start): that
   * end keeps a mark of its own, at the end of its day.
   */
  plannedEnd: number | null;
  /** The project has started, and has finished. */
  started: boolean;
  finished: boolean;
  baseline: StripRange;
  notBefore: number | null;
  /** At the end of the deadline's day, as on the portfolio roadmap board. */
  deadline: number | null;
  /** The bar ends after the deadline. */
  deadlineMissed: boolean;
  endBasis: 'planned' | 'actual' | 'today' | 'start' | null;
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
  const today = stripDay(dates.today);
  const started = actualStart != null;
  const actualEnd = started ? stripDay(dates.actualEnd) : null;
  const finished = actualEnd != null;
  // The bar's actual and planned days. Started and running: lived up to today, then planned up to the
  // planned end when it is still ahead; a planned end already behind (or missing) leaves it all lived.
  let actualFrom: number | null = null;
  let actualTo: number | null = null;
  let plannedFrom: number | null = null;
  let plannedTo: number | null = null;
  if (!started) {
    plannedFrom = plannedStart;
    plannedTo = plannedEnd;
  } else if (finished) {
    actualFrom = actualStart;
    actualTo = actualEnd;
  } else {
    actualFrom = actualStart;
    actualTo = today != null ? Math.max(actualStart, today) : actualStart;
    if (plannedEnd != null && plannedEnd > actualTo) {
      plannedFrom = actualTo + 1;
      plannedTo = plannedEnd;
    }
  }
  const barStart = actualFrom ?? plannedFrom;
  const barEnd = plannedTo ?? actualTo;
  // Started and running, its planned end already behind: the bar no longer shows it, a mark does.
  const plannedEndBehind = started && !finished && plannedEnd != null && plannedTo == null ? plannedEnd : null;
  const present = [barStart, barEnd, plannedEndBehind, baselineStart, baselineEnd, notBefore, deadline]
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

  // The bar is late from the day after the deadline; the deadline is missed when it ends after it.
  const deadlineMissed = deadline != null && barEnd != null && barEnd > deadline;
  const part = (kind: StripPartKind, from: number, to: number): StripPart => ({
    kind,
    from,
    to,
    span: { left: at(from), width: at(to + 1) - at(from) },
    lateFrom: deadline != null && to > deadline ? Math.max(0, ((deadline + 1 - from) / (to + 1 - from)) * 100) : null,
  });
  const bar: StripBar = { parts: [], start: null, end: null };
  if (barStart != null && barEnd != null && barEnd >= barStart) {
    if (actualFrom != null && actualTo != null) bar.parts.push(part('actual', actualFrom, actualTo));
    if (plannedFrom != null && plannedTo != null) bar.parts.push(part('planned', plannedFrom, plannedTo));
  } else {
    if (barStart != null) bar.start = { left: at(barStart), kind: started ? 'actual' : 'planned' };
    if (barEnd != null) bar.end = { left: at(barEnd), kind: finished ? 'actual' : 'planned' };
  }
  return {
    start,
    end,
    months,
    bar,
    plannedEnd: plannedEndBehind != null ? at(plannedEndBehind + 1) : null,
    started,
    finished,
    baseline: range(baselineStart, baselineEnd),
    notBefore: notBefore != null ? at(notBefore) : null,
    deadline: deadline != null ? at(deadline + 1) : null,
    deadlineMissed,
    endBasis: barEnd == null ? null : plannedTo != null ? 'planned'
      : finished ? 'actual' : actualTo === today ? 'today' : 'start',
    today: today != null && today >= start && today < end ? at(today) : null,
  };
}
