import { describe, expect, it } from 'vitest';
import { deadlineMiss, lateEnds, lateHolders, proposalFacts, roadmapEnd, toComplete } from './facts';
import type { RoadmapProject, RoadmapResponse, RoadmapWho } from './types';

const ada: RoadmapWho = { personId: 'u-ada', teamId: 't1', persons: 1 };
const linus: RoadmapWho = { personId: 'u-linus', teamId: 't2', persons: 1 };
const team1: RoadmapWho = { personId: null, teamId: 't1', persons: 1 };

function project(key: string, rank: number, over: Partial<RoadmapProject> = {}): RoadmapProject {
  return {
    key, id: key, ref: `PRJ-${rank}`, name: `Project ${rank}`, score: null, started: false, status: 'planned', mode: 'collaborative', blockers: [],
    plannedStart: null, plannedEnd: '2026-12-31', deadline: null, rank,
    start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', partialEnd: null, noDates: false, reason: null,
    parts: [], heldBy: [], servedFirst: false, deadlineGapWeeks: null, deadlineMissing: [], deadlineLateBecause: [], againstCurrent: { code: 'holds', weeks: 0, who: null },
    ...over,
  };
}

const late = (weeks: number, who: RoadmapWho | null) => ({ againstCurrent: { code: 'late' as const, weeks, who } });

function roadmap(projects: RoadmapProject[], over: Partial<RoadmapResponse> = {}): RoadmapResponse {
  return {
    launch: 'open', today: '2026-12-09', weekZero: '2026-12-07',
    settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false }, version: null,
    readsPersons: true, projects, onHold: [], idleTotal: 0, notCounted: { businessDays: 0 },
    missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [] },
    capacity: [], weeks: [], teams: [], persons: [],
    ...over,
  };
}

describe('the four facts', () => {
  it('counts no late end over the projects that have an end', () => {
    const r = roadmap([project('a', 1), project('b', 2), project('c', 3, { end: null, againstCurrent: { code: 'not_scheduled', weeks: null, who: null } })]);
    expect(lateEnds(r)).toEqual({ late: 0, withEnd: 2, latest: null });
    expect(lateHolders(r)).toEqual([]);
  });

  it('counts a late hidden project without naming it, and picks the latest end', () => {
    const r = roadmap([
      project('a', 1, { end: '2027-01-15', ...late(2, ada) }),
      project('hidden-1', 2, { id: null, ref: null, name: null, end: '2027-03-05', ...late(9, ada) }),
      project('c', 3, { end: '2027-02-05', ...late(5, linus) }),
      project('d', 4),
    ]);
    expect(lateEnds(r)).toEqual({ late: 3, withEnd: 4, latest: { name: null, weeks: 9 } });
    // Ada holds two ends, Linus one: most ends first.
    expect(lateHolders(r)).toEqual([{ who: ada, projects: 2 }, { who: linus, projects: 1 }]);
  });

  it('groups by team without the portfolio reports, never by a number of persons', () => {
    const r = roadmap([
      project('a', 1, { end: '2027-01-15', ...late(2, team1) }),
      project('b', 2, { end: '2027-01-22', ...late(3, { personId: null, teamId: 't1', persons: 3 }) }),
    ], { readsPersons: false });
    expect(lateHolders(r)).toEqual([{ who: team1, projects: 2 }]);
  });

  it('reads the end of the roadmap and the deadlines that do not hold', () => {
    const r = roadmap([
      project('a', 1, { end: '2027-03-26', deadline: '2027-03-01', deadlineGapWeeks: 4 }),
      project('hidden-1', 2, { id: null, ref: null, name: null, end: '2027-01-08', deadline: '2027-02-01', deadlineGapWeeks: 0 }),
      project('c', 3, { end: null, partialEnd: '2027-06-04' }),
      // A deadline without a calculated end does not hold.
      project('d', 4, { start: null, firstWork: null, end: null, deadline: '2027-04-01', deadlineGapWeeks: null }),
    ]);
    expect(roadmapEnd(r)).toEqual({ end: '2027-03-26', deadlinesMissed: [{ key: 'a', name: 'Project 1' }, { key: 'd', name: 'Project 4' }] });
  });

  it('says a missed deadline in days under a week, in weeks from there', () => {
    const miss = (deadline: string, end: string | null, deadlineGapWeeks: number) => deadlineMiss(project('a', 1, { deadline, end, deadlineGapWeeks }));
    expect(miss('2027-01-14', '2027-01-15', 1)).toEqual({ unit: 'days', count: 1 });
    expect(miss('2027-01-09', '2027-01-15', 1)).toEqual({ unit: 'days', count: 6 });
    expect(miss('2027-01-08', '2027-01-15', 1)).toEqual({ unit: 'weeks', count: 1 });
    expect(miss('2026-12-31', '2027-01-15', 3)).toEqual({ unit: 'weeks', count: 3 });
  });

  it('says nothing on an empty roadmap', () => {
    const r = roadmap([]);
    expect(lateEnds(r)).toEqual({ late: 0, withEnd: 0, latest: null });
    expect(roadmapEnd(r)).toEqual({ end: null, deadlinesMissed: [] });
    expect(toComplete(r)).toEqual({ effortMissing: 0, withoutCard: 0, defaultAvailability: 0, leadOnly: 0, nobodyNamed: 0 });
  });

  it('counts what to complete by code, nothing left aside', () => {
    const header = (key: string) => ({ key, ref: null, name: null });
    const r = roadmap([], {
      missing: {
        excluded: [
          { project: header('x'), code: 'effort_missing' },
          { project: header('y'), code: 'effort_missing' },
          { project: header('z'), code: 'nobody_named' },
          { project: header('w'), code: 'nothing_left' },
          { project: header('v'), code: 'out_of_scope' },
        ],
        signals: [
          { code: 'lead_only', projectKey: 'a' },
          { code: 'lead_only', projectKey: 'a' },
          { code: 'lead_only', projectKey: 'hidden-1' },
          { code: 'started_without_progress', projectKey: 'b' },
        ],
        withoutCard: [{ personId: null, teamId: null, persons: 2 }],
        defaultAvailability: [ada, linus],
      },
    });
    expect(toComplete(r)).toEqual({ effortMissing: 2, withoutCard: 2, defaultAvailability: 2, leadOnly: 2, nobodyNamed: 1 });
  });
});

describe('comparison figures', () => {
  it('counts each paused project once, only known durations and only deadlines met', () => {
    const part = {
      who: [ada], start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25',
      waitWeeks: 0, pausedWeeks: 1, waitHolders: [], pauseHolders: [],
    };
    const plan = roadmap([
      project('a', 1, { parts: [part, part], deadline: '2026-12-31', deadlineGapWeeks: -1 }),
      project('b', 2, { end: '2026-12-11', deadline: '2026-12-04', deadlineGapWeeks: 1 }),
      project('c', 3, { end: null, deadline: '2026-12-31', deadlineGapWeeks: null }),
    ], { idleTotal: 7.5 });
    expect(proposalFacts(plan)).toMatchObject({ end: '2026-12-25', weeks: 2, held: 1, deadlines: 3, paused: 1, idle: 7.5 });
  });

  it('has no end or average duration when there is no end in the result', () => {
    expect(proposalFacts(roadmap([project('a', 1, { end: null })]))).toMatchObject({ end: null, weeks: null });
  });
});
