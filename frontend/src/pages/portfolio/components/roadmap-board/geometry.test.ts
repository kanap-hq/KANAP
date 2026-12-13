import { describe, expect, it } from 'vitest';
import {
  aggregateColumns,
  barRuns,
  buildBand,
  cellFigure,
  cellTint,
  columnsOf,
  gapOf,
  horizonWeeks,
  indexLoad,
  loadPercent,
  makeAxis,
  monthMarks,
  toDay,
  WEEK_PX,
  xOf,
} from './geometry';
import type { RoadmapProject, RoadmapWeek } from './types';

const project = (over: Partial<RoadmapProject>): RoadmapProject => ({
  key: 'p1', id: 'p1', ref: 'PRJ-1', name: 'One', score: null, started: false, status: 'planned', mode: 'collaborative', blockers: [],
  plannedStart: null, plannedEnd: null, deadline: null, rank: 1,
  start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', partialEnd: null, noDates: false, reason: null,
  parts: [], heldBy: [], servedFirst: false, deadlineGapWeeks: null, deadlineMissing: [], deadlineLateBecause: [], againstCurrent: { code: 'holds', weeks: 0, who: null },
  ...over,
});

describe('the time axis', () => {
  it('places a date at the same day in both views, in whole pixels', () => {
    const week = makeAxis('2026-12-07', 30, 'week');
    const month = makeAxis('2026-12-07', 30, 'month');
    expect(xOf(week, toDay('2026-12-14'))).toBe(WEEK_PX);
    expect(xOf(week, toDay('2027-01-04'))).toBe(4 * WEEK_PX);
    expect(xOf(month, toDay('2026-12-14'))).toBe(14);
    expect(Number.isInteger(xOf(week, toDay('2026-12-09')))).toBe(true);
    // The month view runs to the end of the month of the last week.
    expect(month.end).toBe(toDay('2027-08-01'));
  });

  it('draws every computed week, every end and a margin, without a ceiling', () => {
    const weeks = Array.from({ length: 150 }, () => ({ monday: '2026-12-07', load: [] })) as RoadmapWeek[];
    expect(horizonWeeks({ weekZero: '2026-12-07', weeks, projects: [] })).toBe(154);
    expect(horizonWeeks({ weekZero: '2026-12-07', weeks: [], projects: [project({ end: '2027-12-31' })] })).toBe(60);
  });

  it('cuts the month view at the month edges, February included', () => {
    const axis = makeAxis('2025-12-29', 6, 'month');
    const columns = columnsOf(axis);
    expect(columns.map((c) => c.end - c.start)).toEqual([3, 31, 28]);
    expect(columns.map((c) => c.width)).toEqual([6, 62, 56]);
    // Three days of December leave no room for its year: the label is shortened, never laid over January.
    expect(monthMarks(axis, columns, 'en').map((m) => [m.label, m.width])).toEqual([['Dec', 6], ['Jan 2026', 62], ['Feb', 56]]);
  });

  it('widens the month view to the width it is given, and only the month view', () => {
    const month = makeAxis('2026-12-07', 30, 'month', 1201);
    expect(month.width).toBe(1200);
    expect(xOf(month, toDay('2027-01-01'))).toBe(Math.round(25 * month.pxPerDay));
    expect(makeAxis('2026-12-07', 30, 'month', 200).pxPerDay).toBe(2);
    expect(makeAxis('2026-12-07', 30, 'week', 5000).width).toBe(30 * WEEK_PX);
  });

  it('labels the months of the week view by Intl, in the reader language', () => {
    const axis = makeAxis('2026-12-07', 9, 'week');
    expect(monthMarks(axis, columnsOf(axis), 'fr').map((m) => m.label)).toEqual(['déc. 2026', 'janv. 2027', 'févr.']);
  });
});

describe('the load by month', () => {
  it('shares the week of 29 December to 2 January by its working days', () => {
    const axis = makeAxis('2025-12-29', 2, 'month');
    const [december, january] = aggregateColumns(axis, columnsOf(axis), [5, 4], 5);
    expect(december).toEqual({ load: 3, capacity: 3 });
    expect(january.load).toBeCloseTo(2 + 4);
    expect(january.capacity).toBeCloseTo(2 + 5);
  });

  it('shares a week across February and March of a leap year', () => {
    // Monday 28 February 2028: two working days in February, three in March.
    const axis = makeAxis('2028-02-28', 1, 'month');
    const [february, march] = aggregateColumns(axis, columnsOf(axis), [10], 2);
    expect(february.load).toBeCloseTo(4);
    expect(march.load).toBeCloseTo(6);
    expect(february.capacity + march.capacity).toBeCloseTo(2);
  });

  it('turns days on capacity into a capped percent and an ink', () => {
    expect(loadPercent(3, 0)).toBeNull();
    expect(loadPercent(1, 4)).toBe(25);
    expect(cellTint(0.4)).toBeNull();
    expect(cellTint(100)).toBeCloseTo(0.23);
    expect(cellTint(250)).toBeCloseTo(0.23);
    expect(cellFigure(9.9)).toBeNull();
    expect(cellFigure(10)).toBe(10);
    expect(cellFigure(180)).toBe(100);
  });
});

describe('the runs of a bar', () => {
  const zero = toDay('2026-12-07');

  it('draws the wait apart from the work', () => {
    expect(barRuns(zero, { start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-08' }, undefined)).toEqual([
      { from: 0, to: 2, kind: 'wait' },
      { from: 2, to: 5, kind: 'work' },
    ]);
  });

  it('draws thin every week without a day of work, whatever the pause count says', () => {
    // The answer counts no pause (no place lost), but the project has no day in weeks 1 and 2.
    expect(barRuns(zero, { start: '2026-12-07', firstWork: '2026-12-07', end: '2027-01-08' }, [2, 0, 0, 1, 1])).toEqual([
      { from: 0, to: 1, kind: 'work' },
      { from: 1, to: 3, kind: 'pause' },
      { from: 3, to: 5, kind: 'work' },
    ]);
  });

  it('draws nothing for a project not scheduled', () => {
    expect(barRuns(zero, { start: null, firstWork: null, end: null }, undefined)).toEqual([]);
  });
});

describe('the gap with the end in force', () => {
  it('says late, early, equal, unknown end and not scheduled', () => {
    expect(gapOf(project({ againstCurrent: { code: 'late', weeks: 3, who: null } }))).toEqual({ kind: 'late', weeks: 3 });
    expect(gapOf(project({ againstCurrent: { code: 'holds', weeks: -2, who: null } }))).toEqual({ kind: 'early', weeks: 2 });
    expect(gapOf(project({}))).toEqual({ kind: 'same', weeks: 0 });
    expect(gapOf(project({ end: null, partialEnd: '2026-12-18' })).kind).toBe('unknownEnd');
    expect(gapOf(project({ start: null, firstWork: null, end: null })).kind).toBe('unscheduled');
  });
});

describe('the load band', () => {
  it('keeps the teams alone when no person is named', () => {
    const who = { personId: null, teamId: 't1', persons: 3 };
    const weeks: RoadmapWeek[] = [{ monday: '2026-12-07', load: [{ who, projectKey: 'p1', days: 4 }] }];
    const index = indexLoad(weeks, [{ who, daysPerWeek: 6.9 }]);
    const band = buildBand({ capacity: [{ who, daysPerWeek: 6.9 }], teams: [{ id: 't1', name: 'Infra' }], persons: [], readsPersons: false }, index);
    expect(band).toHaveLength(1);
    expect(band[0].team).toMatchObject({ name: 'Infra', persons: 3, daysPerWeek: 6.9, perWeek: [4] });
    expect(band[0].members).toEqual([]);
  });
});
