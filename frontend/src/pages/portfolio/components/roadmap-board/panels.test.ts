import { describe, expect, it } from 'vitest';
import { arrivalOf, completionHref, personLoad, projectsWithout, toCompleteLines, whyDate } from './panels';
import type { RoadmapProject, RoadmapResponse, RoadmapWho } from './types';

const ada: RoadmapWho = { personId: 'u-ada', teamId: 't1', persons: 1 };
const linus: RoadmapWho = { personId: 'u-linus', teamId: 't2', persons: 1 };
const apps: RoadmapWho = { personId: null, teamId: 't1', persons: 2 };

function project(key: string, rank: number, over: Partial<RoadmapProject> = {}): RoadmapProject {
  return {
    key, id: key, ref: `PRJ-${rank}`, name: `Project ${rank}`, score: 40, started: false, status: 'planned', mode: 'collaborative',
    plannedStart: null, plannedEnd: null, blockers: [], deadline: null, rank,
    start: '2026-12-07', firstWork: '2026-12-07', end: '2026-12-25', partialEnd: null, noDates: false, reason: null,
    parts: [], heldBy: [], servedFirst: false, deadlineGapWeeks: null, deadlineMissing: [], deadlineLateBecause: [],
    againstCurrent: { code: 'holds', weeks: 0, who: null },
    ...over,
  };
}

function roadmap(over: Partial<RoadmapResponse> = {}): RoadmapResponse {
  return {
    launch: 'open', today: '2026-12-09', weekZero: '2026-12-07',
    settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
    version: null, readsPersons: true, projects: [], onHold: [], idleTotal: 0, notCounted: { businessDays: 0 },
    missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [] },
    capacity: [{ who: ada, daysPerWeek: 2.3 }, { who: linus, daysPerWeek: 4 }],
    weeks: [], teams: [{ id: 't1', name: 'Applications' }],
    persons: [
      { id: 'u-ada', firstName: 'Ada', lastName: 'Lovelace', ref: 'MEM-4', teamId: 't1' },
      { id: 'u-linus', firstName: 'Linus', lastName: 'Torvalds', ref: null, teamId: 't2' },
    ],
    ...over,
  };
}

describe('whyDate', () => {
  const data = roadmap({
    projects: [
      project('a', 1, {
        start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-15', plannedEnd: '2026-12-31',
        heldBy: [ada],
        parts: [{
          who: [ada], start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-15', waitWeeks: 2, pausedWeeks: 1,
          waitHolders: [{ projectKey: 'hidden-1', who: ada, weeks: 2 }, { projectKey: 'b', who: ada, weeks: 1 }, { projectKey: 'hidden-1', who: ada, weeks: 1 }],
          pauseHolders: [{ projectKey: 'b', who: ada, weeks: 1 }],
        }],
        deadline: '2027-01-01', deadlineGapWeeks: 2, deadlineMissing: [{ who: ada, days: 3.5 }], deadlineLateBecause: ['b'],
        blockers: ['hidden-1'],
        againstCurrent: { code: 'late', weeks: 2, who: ada },
      }),
      project('b', 2),
      project('hidden-1', 3, { id: null, ref: null, name: null, score: null }),
    ],
    weeks: [
      { monday: '2026-12-21', load: [{ who: ada, projectKey: 'a', days: 2.3 }, { who: linus, projectKey: 'a', days: 1 }] },
      { monday: '2026-12-28', load: [{ who: ada, projectKey: 'a', days: 2 }] },
    ],
  });

  it('says who holds the date, with her days left on it and her days a week', () => {
    const why = whyDate(data, 'a')!;
    expect(why.heldBy).toEqual([{ who: ada, days: 4.3, perWeek: 2.3 }]);
    expect(why.load.map((line) => [line.who.personId, line.days, line.from, line.to])).toEqual([
      ['u-ada', 4.3, '2026-12-21', '2026-12-28'],
      ['u-linus', 1, '2026-12-21', '2026-12-21'],
    ]);
  });

  it('counts the weeks between the start and the first week of work', () => {
    expect(whyDate(data, 'a')!.waitBeforeWork).toBe(2);
  });

  it('names the projects that held the places, a hidden one without a name, the longest first', () => {
    const why = whyDate(data, 'a')!;
    expect(why.waited.weeks).toBe(2);
    expect(why.waited.holders.map((h) => [h.project.name, h.weeks])).toEqual([[null, 2], ['Project 2', 1]]);
    expect(why.paused).toEqual({ weeks: 1, holders: [{ project: { key: 'b', ref: 'PRJ-2', name: 'Project 2' }, who: ada, weeks: 1 }] });
    expect(why.blockers).toEqual([{ key: 'hidden-1', ref: null, name: null }]);
  });

  it('says the deadline missed, what it lacks and what was served before, and the gap with the end in force', () => {
    const why = whyDate(data, 'a')!;
    expect(why.deadline).toEqual({
      date: '2027-01-01', state: 'missed', missedBy: { unit: 'weeks', count: 2 }, missing: [{ who: ada, days: 3.5 }],
      servedBefore: [{ key: 'b', ref: 'PRJ-2', name: 'Project 2' }],
    });
    expect(why.inForce).toEqual({ date: '2026-12-31', code: 'late', weeks: 2 });
  });

  it('holds a deadline only with a calculated end on or before it', () => {
    const at = (over: Partial<RoadmapProject>) => whyDate(roadmap({ projects: [project('a', 1, { deadline: '2027-01-01', ...over })] }), 'a')!.deadline!.state;
    expect(at({ deadlineGapWeeks: 0 })).toBe('held');
    expect(at({ deadlineGapWeeks: -2 })).toBe('held');
    expect(at({ deadlineGapWeeks: 1 })).toBe('missed');
    expect(at({ start: null, firstWork: null, end: null, deadlineGapWeeks: null })).toBe('unscheduled');
  });

  it('gives no days to a team holding the date (without the portfolio reports)', () => {
    const teams = roadmap({ readsPersons: false, persons: [], projects: [project('a', 1, { heldBy: [apps] })] });
    expect(whyDate(teams, 'a')!.heldBy).toEqual([{ who: apps, days: null, perWeek: null }]);
  });

  it('groups the projects that cannot be read, held with the same team, into one mention', () => {
    const teams = roadmap({
      readsPersons: false, persons: [],
      projects: [
        project('a', 1, {
          parts: [{
            who: [apps], start: '2026-12-07', firstWork: '2026-12-21', end: '2027-01-15', waitWeeks: 3, pausedWeeks: 0,
            waitHolders: [{ projectKey: 'hidden-1', who: apps, weeks: 2 }, { projectKey: 'hidden-2', who: apps, weeks: 1 }, { projectKey: 'b', who: apps, weeks: 1 }],
            pauseHolders: [],
          }],
        }),
        project('b', 2),
        project('hidden-1', 3, { id: null, ref: null, name: null }),
        project('hidden-2', 4, { id: null, ref: null, name: null }),
      ],
    });
    expect(whyDate(teams, 'a')!.waited.holders.map((h) => [h.project.name, h.hiddenCount ?? 0, h.weeks])).toEqual([[null, 2, 2], ['Project 2', 0, 1]]);
  });

  it('knows a hidden project as hidden, and nothing of a key it does not compute', () => {
    expect(whyDate(data, 'hidden-1')!.hidden).toBe(true);
    expect(whyDate(data, 'zzz')).toBeNull();
  });
});

describe('personLoad', () => {
  const data = roadmap({
    projects: [
      project('a', 1, { heldBy: [ada], againstCurrent: { code: 'late', weeks: 3, who: ada } }),
      project('hidden-1', 2, { id: null, ref: null, name: null, heldBy: [ada], againstCurrent: { code: 'late', weeks: 1, who: ada } }),
      project('c', 3, { heldBy: [ada] }),
    ],
    weeks: [
      { monday: '2026-12-07', load: [{ who: ada, projectKey: 'a', days: 2 }, { who: ada, projectKey: 'hidden-1', days: 0.3 }] },
      { monday: '2026-12-14', load: [{ who: ada, projectKey: 'a', days: 1.2 }] },
      { monday: '2026-12-21', load: [{ who: ada, projectKey: 'hidden-1', days: 1 }] },
    ],
    missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [ada] },
  });

  it('lists her projects with their days and the Friday of her last week on each', () => {
    const person = personLoad(data, 'u-ada')!;
    expect(person.projects.map((p) => [p.project.key, p.days, p.until])).toEqual([['a', 3.2, '2026-12-18'], ['hidden-1', 1.3, '2026-12-25']]);
    expect(person.daysPerWeek).toBe(2.3);
    expect(person.defaultAvailability).toBe(true);
  });

  it('finds the week after which she keeps more than half of her availability', () => {
    // 2.3 then 1.2 (over 1.15) then 1 (under): half free from the week of 21 December.
    expect(personLoad(data, 'u-ada')!.halfFreeFrom).toBe('2026-12-21');
    expect(personLoad(roadmap({ weeks: [{ monday: '2026-12-07', load: [{ who: ada, projectKey: 'a', days: 1 }] }] }), 'u-ada')!.halfFreeFrom).toBeNull();
    expect(personLoad(data, 'u-ada')!.busyToHorizon).toBe(false);
  });

  it('frees her the week after the last week of the answer, unless one of her projects has no end', () => {
    const weeks = [{ monday: '2026-12-07', load: [{ who: ada, projectKey: 'a', days: 2 }] }];
    const ends = personLoad(roadmap({ weeks, projects: [project('a', 1)] }), 'u-ada')!;
    expect(ends.busyToHorizon).toBe(false);
    expect(ends.halfFreeFrom).toBe('2026-12-14');
    expect(personLoad(roadmap({ weeks, projects: [project('a', 1, { end: null, partialEnd: '2027-06-04' })] }), 'u-ada')!.busyToHorizon).toBe(true);
  });

  it('names every project whose date she holds, the late ones marked, a hidden one without its name', () => {
    expect(personLoad(data, 'u-ada')!.holds).toEqual([
      { key: 'a', ref: 'PRJ-1', name: 'Project 1', late: true },
      { key: 'hidden-1', ref: null, name: null, late: true },
      { key: 'c', ref: 'PRJ-3', name: 'Project 3', late: false },
    ]);
  });

  it('answers nothing without the persons named', () => {
    expect(personLoad(roadmap({ readsPersons: false, persons: [] }), 'u-ada')).toBeNull();
  });

  it('dims the projects she does not work on', () => {
    expect([...projectsWithout(data, 'u-ada')]).toEqual(['c']);
  });
});

describe('toCompleteLines', () => {
  const data = roadmap({
    projects: [project('a', 1), project('hidden-2', 2, { id: null, ref: null, name: null })],
    missing: {
      excluded: [
        { project: { key: 'x', ref: 'PRJ-7', name: 'No effort' }, code: 'effort_missing' },
        { project: { key: 'hidden-1', ref: null, name: null }, code: 'effort_missing' },
        { project: { key: 'w', ref: 'PRJ-8', name: 'Done work' }, code: 'nothing_left' },
        { project: { key: 'z', ref: 'PRJ-9', name: 'Nobody' }, code: 'nobody_named' },
      ],
      signals: [
        { code: 'lead_only', projectKey: 'a' }, { code: 'lead_only', projectKey: 'a' },
        { code: 'lead_only', projectKey: 'hidden-2' }, { code: 'started_without_progress', projectKey: 'a' },
      ],
      withoutCard: [linus],
      defaultAvailability: [ada],
    },
  });

  it('gives one line per code, hidden projects counted without a name, nothing left to do left out', () => {
    expect(toCompleteLines(data).map((line) => [line.code, line.projects.map((p) => p.ref), line.hiddenProjects, line.persons.map((p) => p.ref)])).toEqual([
      ['effortMissing', ['PRJ-7'], 1, []],
      ['leadOnly', ['PRJ-1'], 1, []],
      ['nobodyNamed', ['PRJ-9'], 0, []],
      ['withoutCard', [], 0, [null]],
      ['defaultAvailability', [], 0, ['MEM-4']],
    ]);
  });

  it('leads to the effort or team tab of a project, and to a contributor page only with the right', () => {
    expect(completionHref('effort', 'PRJ-7', false)).toBe('/portfolio/projects/PRJ-7/effort');
    expect(completionHref('team', 'PRJ-1', false)).toBe('/portfolio/projects/PRJ-1/team');
    expect(completionHref('contributor', 'MEM-4', true)).toBe('/portfolio/contributors/MEM-4/general');
    expect(completionHref('contributor', 'MEM-4', false)).toBeNull();
    expect(completionHref('effort', null, true)).toBeNull();
    expect(completionHref(null, 'MEM-4', true)).toBeNull();
  });
});

describe('arrivalOf', () => {
  const data = roadmap({
    projects: [project('a', 12), project('hidden-1', 13, { id: null, ref: null, name: null })],
    onHold: [{ key: 'h', ref: 'PRJ-20', name: 'Paused' }],
    missing: {
      excluded: [{ project: { key: 'x', ref: 'PRJ-21', name: 'No effort' }, code: 'effort_missing' }],
      signals: [], withoutCard: [], defaultAvailability: [],
    },
  });
  const at = (project: string | null, contributor: string | null = null, r = data) => arrivalOf(r, { project, contributor });

  it('selects a project or a person found by reference', () => {
    expect(at('PRJ-12')).toEqual({ selection: { kind: 'project', key: 'a' } });
    expect(at('prj-12')).toEqual({ selection: { kind: 'project', key: 'a' } });
    expect(at(null, 'MEM-4')).toEqual({ selection: { kind: 'person', key: 'u-ada' } });
  });

  it('says the same for an unknown project, a hidden one and a malformed reference', () => {
    expect(at('PRJ-99')).toEqual({ miss: { kind: 'project', code: 'unknown' } });
    expect(at('PRJ-13')).toEqual({ miss: { kind: 'project', code: 'unknown' } });
    expect(at('hidden-1')).toEqual({ miss: { kind: 'project', code: 'unknown' } });
  });

  it('says why a project is not computed or on hold', () => {
    expect(at('PRJ-20')).toEqual({ miss: { kind: 'project', code: 'on_hold' } });
    expect(at('PRJ-21')).toEqual({ miss: { kind: 'project', code: 'effort_missing' } });
  });

  it('finds no contributor without the persons named', () => {
    expect(at(null, 'MEM-4', roadmap({ readsPersons: false, persons: [] }))).toEqual({ miss: { kind: 'contributor', code: 'unknown' } });
    expect(at(null, 'MEM-99')).toEqual({ miss: { kind: 'contributor', code: 'unknown' } });
  });

  it('does nothing without a reference asked', () => {
    expect(at(null)).toBeNull();
  });
});
