/**
 * The roadmap board's geometry and arithmetic, without React: one time axis in days shared by
 * the week and month views, the columns and month labels, the load band's figures, and the
 * runs of a project bar (waiting for a place, work, pause). Dates are read in UTC.
 */
import type { RoadmapProject, RoadmapResponse, RoadmapScale, RoadmapWeek, RoadmapWho } from './types';
import { formatDateInWords } from '../../../../lib/dateFormat';

const DAY_MS = 86_400_000;
/** Width of one week in the week view. */
export const WEEK_PX = 26;
const PX_PER_DAY: Record<RoadmapScale, number> = { week: WEEK_PX / 7, month: 2 };
/** Weeks drawn at least, and weeks drawn after the last end. */
const MIN_WEEKS = 26;
const MARGIN_WEEKS = 4;

/** Days since 1970-01-01 of a `YYYY-MM-DD` date, read in UTC. */
export function toDay(ymd: string): number {
  return Math.round(Date.parse(`${ymd}T00:00:00Z`) / DAY_MS);
}

function dayDate(day: number): Date {
  return new Date(day * DAY_MS);
}

function firstOfNextMonth(day: number): number {
  const d = dayDate(day);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / DAY_MS;
}

export interface Axis {
  scale: RoadmapScale;
  /** Monday of week 0. */
  origin: number;
  /** Weeks of the roadmap drawn. */
  weeks: number;
  /** First day after the axis (the end of the last month in the month view). */
  end: number;
  pxPerDay: number;
  width: number;
}

/** Weeks to draw: every computed week, every end and deadline, then a margin; no ceiling. */
export function horizonWeeks(roadmap: Pick<RoadmapResponse, 'weekZero' | 'weeks' | 'projects'>): number {
  const origin = toDay(roadmap.weekZero);
  let last = roadmap.weeks.length - 1;
  for (const p of roadmap.projects) {
    for (const date of [p.end, p.partialEnd, p.deadline]) {
      if (date) last = Math.max(last, Math.floor((toDay(date) - origin) / 7));
    }
  }
  return Math.max(MIN_WEEKS, last + 1) + MARGIN_WEEKS;
}

/**
 * The axis of `weeks` weeks from `weekZero`. The month view runs to the end of its last month and,
 * when `fillWidth` is given, widens its scale until it fills that width (never below 2 px a day).
 */
export function makeAxis(weekZero: string, weeks: number, scale: RoadmapScale, fillWidth = 0): Axis {
  const origin = toDay(weekZero);
  let end = origin + weeks * 7;
  if (scale === 'month') end = firstOfNextMonth(end - 1);
  const pxPerDay = scale === 'month' ? Math.max(PX_PER_DAY.month, (fillWidth - 1) / (end - origin)) : PX_PER_DAY.week;
  return { scale, origin, weeks, end, pxPerDay, width: Math.round((end - origin) * pxPerDay) };
}

/** Position of the start of a day, in whole CSS pixels, the same in both views. */
export function xOf(axis: Axis, day: number): number {
  const clamped = Math.min(Math.max(day, axis.origin), axis.end);
  return Math.round((clamped - axis.origin) * axis.pxPerDay);
}

/** Left edge and width of the days `[from, to)`. */
export function spanBox(axis: Axis, from: number, to: number, inset = 0, minWidth = 2): { left: number; width: number } {
  const left = xOf(axis, from);
  const right = xOf(axis, to);
  return { left: left + inset, width: Math.max(minWidth, right - left - 2 * inset) };
}

export interface Column {
  /** First day of the column. */
  start: number;
  /** First day after it. */
  end: number;
  left: number;
  width: number;
}

/** One column per week (week view) or per month (month view; the first and last cut at the axis). */
export function columnsOf(axis: Axis): Column[] {
  const columns: Column[] = [];
  let start = axis.origin;
  while (start < axis.end) {
    const end = axis.scale === 'week' ? start + 7 : Math.min(axis.end, firstOfNextMonth(start));
    const left = xOf(axis, start);
    columns.push({ start, end, left, width: xOf(axis, end) - left });
    start = end;
  }
  return columns;
}

const monthFormats = new Map<string, Intl.DateTimeFormat>();

/** "Jan 2027", "déc.", in the reader's language: the year on January and on the first label. */
export function monthLabel(day: number, locale: string, withYear: boolean): string {
  const cacheKey = `${locale}|${withYear}`;
  let format = monthFormats.get(cacheKey);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
    monthFormats.set(cacheKey, format);
  }
  return format.format(dayDate(day));
}

/** Rough width of an 11 px label, its 4 px left padding included: enough to choose a shorter one. */
const labelWidth = (label: string) => label.length * 6.2 + 8;

/**
 * Month labels of the header: at the first week whose Monday is in the month (week view), at the
 * month (month view). Each has the width up to the next one; the year (in January and on the first
 * label) is dropped when the label would not fit, and what still does not fit is cut, never laid over.
 */
export function monthMarks(axis: Axis, columns: Column[], locale: string): Array<{ left: number; width: number; label: string }> {
  const starts: Array<{ left: number; day: number; withYear: boolean }> = [];
  let lastMonth = -1;
  columns.forEach((column, index) => {
    const month = dayDate(column.start).getUTCMonth();
    if (month === lastMonth) return;
    lastMonth = month;
    starts.push({ left: column.left, day: column.start, withYear: month === 0 || index === 0 });
  });
  return starts.map((mark, i) => {
    const width = (starts[i + 1]?.left ?? axis.width) - mark.left;
    const full = monthLabel(mark.day, locale, mark.withYear);
    const label = mark.withYear && labelWidth(full) > width ? monthLabel(mark.day, locale, false) : full;
    return { left: mark.left, width, label };
  });
}

/** Day of the month of a column's first day ("07"), under the month in the week view. */
export function dayOfMonth(day: number): string {
  return String(dayDate(day).getUTCDate()).padStart(2, '0');
}

/** A date in the reader's language ("18 Jan 2027"). */
export function formatDay(day: number, locale: string): string {
  return formatDateInWords(new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), dayDate(day), locale);
}

/** A month in the reader's language ("December 2026"). */
export function formatMonth(day: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dayDate(day));
}

/** Working days (Monday to Friday) of the week starting `monday` that fall in `[from, to)`. */
export function workingDaysIn(monday: number, from: number, to: number): number {
  let count = 0;
  for (let i = 0; i < 5; i += 1) if (monday + i >= from && monday + i < to) count += 1;
  return count;
}

/**
 * Days of load and of capacity per column. A week spread over two months is shared out at the
 * rate of its working days in each; only the weeks of the axis count.
 */
export function aggregateColumns(
  axis: Axis,
  columns: Column[],
  perWeek: ArrayLike<number> | undefined,
  daysPerWeek: number,
): Array<{ load: number; capacity: number }> {
  return columns.map((column) => {
    let load = 0;
    let capacity = 0;
    const firstWeek = Math.max(0, Math.floor((column.start - axis.origin) / 7));
    const lastWeek = Math.min(axis.weeks - 1, Math.floor((column.end - 1 - axis.origin) / 7));
    for (let w = firstWeek; w <= lastWeek; w += 1) {
      const share = workingDaysIn(axis.origin + w * 7, column.start, column.end) / 5;
      load += (perWeek?.[w] ?? 0) * share;
      capacity += daysPerWeek * share;
    }
    return { load, capacity };
  });
}

/** Load on capacity in percent; null without capacity. */
export function loadPercent(load: number, capacity: number): number | null {
  return capacity > 0 ? (load / capacity) * 100 : null;
}

/** Opacity of a load cell's ink: none under 0.5 %, then 3 % to 23 %, capped at 100 %. */
export function cellTint(percent: number | null): number | null {
  if (percent == null || percent < 0.5) return null;
  return (Math.min(percent, 100) / 100) * 0.2 + 0.03;
}

/** Figure written in a load cell: from 10 %, rounded and capped at 100; null below. */
export function cellFigure(percent: number | null): number | null {
  if (percent == null || percent < 10) return null;
  return Math.round(Math.min(percent, 100));
}

export function whoKey(who: RoadmapWho): string {
  return who.personId ? `p:${who.personId}` : `t:${who.teamId ?? ''}`;
}

export interface LoadIndex {
  /** Days per week of a project, every person together. */
  byProject: Map<string, number[]>;
  /** Days per week of a project for one person or team (`projectKey|whoKey`). */
  byProjectWho: Map<string, number[]>;
  /** Days per week of one person or team, every project together. */
  byWho: Map<string, number[]>;
  /** Every person or team the load or the capacity names. */
  whos: Map<string, RoadmapWho>;
}

function addAt(map: Map<string, number[]>, key: string, size: number, week: number, days: number) {
  let row = map.get(key);
  if (!row) {
    row = new Array<number>(size).fill(0);
    map.set(key, row);
  }
  row[week] += days;
}

export function indexLoad(weeks: RoadmapWeek[], capacity: RoadmapResponse['capacity']): LoadIndex {
  const index: LoadIndex = { byProject: new Map(), byProjectWho: new Map(), byWho: new Map(), whos: new Map() };
  for (const entry of capacity) index.whos.set(whoKey(entry.who), entry.who);
  weeks.forEach((week, w) => {
    for (const entry of week.load) {
      if (!(entry.days > 0)) continue;
      const who = whoKey(entry.who);
      if (!index.whos.has(who)) index.whos.set(who, entry.who);
      addAt(index.byProject, entry.projectKey, weeks.length, w, entry.days);
      addAt(index.byProjectWho, `${entry.projectKey}|${who}`, weeks.length, w, entry.days);
      addAt(index.byWho, who, weeks.length, w, entry.days);
    }
  });
  return index;
}

function sumRows(rows: Array<number[] | undefined>): number[] | undefined {
  const present = rows.filter((row): row is number[] => !!row);
  if (present.length <= 1) return present[0];
  return present[0].map((_, w) => present.reduce((total, row) => total + row[w], 0));
}

export interface Run {
  /** Week indexes, `to` excluded. */
  from: number;
  to: number;
  kind: 'wait' | 'work' | 'pause';
}

/**
 * The runs of a bar in weeks, from its start (the first week it holds a place) to its end: a week
 * with days of work is work; a week without any is drawn thin, as waiting before the first week of
 * work and as a pause after it. Read from the load of each week, not from the wait and pause counts
 * (those count places lost, not weeks without work). Without any load, everything from the first
 * week of work on is work.
 */
export function barRuns(
  weekZero: number,
  dates: { start: string | null; firstWork: string | null; end: string | null },
  perWeek: number[] | undefined,
): Run[] {
  if (!dates.start || !dates.firstWork) return [];
  const week = (ymd: string) => Math.floor((toDay(ymd) - weekZero) / 7);
  const start = Math.min(week(dates.start), week(dates.firstWork));
  const firstWork = week(dates.firstWork);
  const end = dates.end ? Math.max(firstWork, week(dates.end)) : firstWork;
  const runs: Run[] = [];
  for (let w = start; w <= end; w += 1) {
    const worked = w === firstWork || w === end || (perWeek ? (perWeek[w] ?? 0) > 0 : w > firstWork);
    const kind = worked ? 'work' : w < firstWork ? 'wait' : 'pause';
    const last = runs[runs.length - 1];
    if (last && last.kind === kind && last.to === w) last.to = w + 1;
    else runs.push({ from: w, to: w + 1, kind });
  }
  return runs;
}

/** The runs of a whole project: its own dates, cut by the weeks where nobody works on it. */
export function projectRuns(project: RoadmapProject, weekZero: number, index: LoadIndex): Run[] {
  return barRuns(weekZero, { start: project.start, firstWork: project.firstWork, end: project.end ?? project.partialEnd }, index.byProject.get(project.key));
}

/**
 * The runs of each part of a project worked each on their own, cut by its persons' weeks without
 * a day. When persons are put together by team, two parts of one team share their days.
 */
export function partRuns(project: RoadmapProject, weekZero: number, index: LoadIndex): Run[][] {
  return project.parts.map((part) => {
    const perWeek = sumRows(part.who.map((who) => index.byProjectWho.get(`${project.key}|${whoKey(who)}`)));
    return barRuns(weekZero, part, perWeek);
  });
}

/** Weeks of a kind in runs. */
export function weeksOf(runs: Run[], kind: Run['kind']): number {
  return runs.reduce((total, run) => total + (run.kind === kind ? run.to - run.from : 0), 0);
}

export type GapKind = 'late' | 'early' | 'same' | 'none' | 'unknownEnd' | 'unscheduled';

/** The calculated end against the end in force, as the gap column says it. */
export function gapOf(project: RoadmapProject): { kind: GapKind; weeks: number } {
  if (!project.start) return { kind: 'unscheduled', weeks: 0 };
  if (!project.end) return { kind: 'unknownEnd', weeks: 0 };
  const { code, weeks } = project.againstCurrent;
  if (code === 'late') return { kind: 'late', weeks: weeks ?? 0 };
  if (code === 'holds') return weeks ? { kind: 'early', weeks: Math.abs(weeks) } : { kind: 'same', weeks: 0 };
  return { kind: 'none', weeks: 0 };
}

export interface BandRowModel {
  key: string;
  kind: 'team' | 'person';
  teamId: string | null;
  /** Team or person name; null for the persons without a team. */
  name: string | null;
  persons: number;
  daysPerWeek: number;
  perWeek: number[] | undefined;
}

export interface BandTeam {
  team: BandRowModel;
  members: BandRowModel[];
}

/**
 * The load band: one row per team (its persons' days on their capacity), then, when the answer
 * names persons, one row per person. A team without anyone is left out, as are the persons
 * without a team when they carry no load.
 */
export function buildBand(roadmap: Pick<RoadmapResponse, 'capacity' | 'teams' | 'persons' | 'readsPersons'>, index: LoadIndex): BandTeam[] {
  const capacityOf = new Map(roadmap.capacity.map((entry) => [whoKey(entry.who), entry.daysPerWeek]));
  const personById = new Map(roadmap.persons.map((person) => [person.id, person]));
  const teamIds: Array<string | null> = [...roadmap.teams.map((team) => team.id), null];
  const teamName = new Map(roadmap.teams.map((team) => [team.id, team.name]));
  const band: BandTeam[] = [];
  for (const teamId of teamIds) {
    const whos = [...index.whos.entries()].filter(([, who]) => who.teamId === teamId);
    if (whos.length === 0) continue;
    const perWeek = sumRows(whos.map(([key]) => index.byWho.get(key)));
    if (teamId === null && !perWeek) continue;
    const members: BandRowModel[] = roadmap.readsPersons
      ? whos
        .filter(([, who]) => who.personId)
        .map(([key, who]) => {
          const person = personById.get(who.personId!);
          const name = person ? [person.firstName, person.lastName].filter(Boolean).join(' ') : '';
          return { key, kind: 'person' as const, teamId, name, persons: 1, daysPerWeek: capacityOf.get(key) ?? 0, perWeek: index.byWho.get(key) };
        })
        .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
      : [];
    band.push({
      team: {
        key: `team:${teamId ?? ''}`,
        kind: 'team',
        teamId,
        name: teamId ? (teamName.get(teamId) ?? null) : null,
        persons: whos.reduce((total, [, who]) => total + (who.personId ? 1 : who.persons), 0),
        daysPerWeek: whos.reduce((total, [key]) => total + (capacityOf.get(key) ?? 0), 0),
        perWeek,
      },
      members,
    });
  }
  return band;
}
