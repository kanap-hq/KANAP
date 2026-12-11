import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { PlanningInput, PlanningProject } from '../services/portfolio-planning-prepare';
import { RoadmapResult, computeRoadmap } from '../services/portfolio-planning-roadmap';

// Opening or proposing the roadmap, and what the calculation returns. Ann, Bob
// and Cid have 13 days a month, 3 days a week; Zoe has no contributor card.
// Every expected date is worked out by hand in the comment beside it.

function project(id: string, over: Partial<PlanningProject> = {}): PlanningProject {
  return {
    id,
    itemNumber: Number(id.replace(/\D/g, '')),
    status: 'planned',
    effortIt: 6,
    effortBusiness: 0,
    progress: 0,
    score: null,
    plannedStart: null,
    plannedEnd: null,
    actualStart: null,
    mode: 'collaborative',
    it: { leadId: 'Ann', memberIds: [] },
    business: { leadId: null, memberIds: [] },
    blockers: [],
    notBefore: null,
    deadline: null,
    ...over,
  };
}

const input = (projects: PlanningProject[], over: Partial<PlanningInput> = {}): PlanningInput => ({
  today: '2026-12-07',
  people: [
    { id: 'Ann', firstName: 'Ann', lastName: 'Test', availabilityDaysPerMonth: 13 },
    { id: 'Bob', firstName: 'Bob', lastName: 'Test', availabilityDaysPerMonth: 13 },
    { id: 'Cid', firstName: 'Cid', lastName: 'Test', availabilityDaysPerMonth: 13 },
    { id: 'Zoe', firstName: 'Zoe', lastName: 'Test', availabilityDaysPerMonth: null },
  ],
  projects,
  settings: { maxParallel: 1, allowPause: true, countBusinessEffort: false },
  keptRank: null,
  ...over,
});

const get = (r: RoadmapResult, id: string) => r.projects.find((p) => p.projectId === id)!;

function startOnMondayEndOnFriday() {
  // 6 days at 3 a week: weeks 0 and 1, from Monday 7 to Friday 18 December, also on a Wednesday or a Sunday.
  for (const today of ['2026-12-07', '2026-12-09', '2026-12-13']) {
    const r = computeRoadmap(input([project('PRJ-1')], { today }), 'propose');
    assert.equal(r.weekZero, '2026-12-07', today);
    assert.equal(get(r, 'PRJ-1').start, '2026-12-07', today);
    assert.equal(get(r, 'PRJ-1').end, '2026-12-18', today);
    // Ann works 3 days on PRJ-1 each week.
    assert.deepEqual(r.weeks.map((w) => w.days), [{ Ann: { 'PRJ-1': 3 } }, { Ann: { 'PRJ-1': 3 } }]);
  }
}

function openingKeepsTheStartsInForceProposingFreesThem() {
  const ps = [
    // Not started, planned from Monday 4 January to Friday 15 January 2027 (weeks 4 and 5).
    project('PRJ-1', { plannedStart: '2027-01-04', plannedEnd: '2027-01-15' }),
    // Started: its planned start is kept by validation and holds nothing on opening.
    project('PRJ-2', { status: 'in_progress', progress: 50, plannedStart: '2026-11-02', plannedEnd: '2026-12-11', it: { leadId: 'Bob', memberIds: [] } }),
  ];
  const open = computeRoadmap(input(ps), 'open');
  assert.deepEqual([get(open, 'PRJ-1').start, get(open, 'PRJ-1').end], ['2027-01-04', '2027-01-15']);
  assert.deepEqual(get(open, 'PRJ-1').againstCurrent, { code: 'holds', weeks: 0, personId: null });
  // PRJ-2: 3 days left for Bob, week 0, ends Friday 11 December as in force.
  assert.deepEqual([get(open, 'PRJ-2').start, get(open, 'PRJ-2').end], ['2026-12-07', '2026-12-11']);
  assert.deepEqual(get(open, 'PRJ-2').validation, { plannedStart: '2026-11-02', plannedEnd: '2026-12-11' });
  // Proposing: PRJ-1 starts at once, weeks 0 and 1, four weeks early.
  const propose = computeRoadmap(input(ps), 'propose');
  assert.deepEqual([get(propose, 'PRJ-1').start, get(propose, 'PRJ-1').end], ['2026-12-07', '2026-12-18']);
  assert.deepEqual(get(propose, 'PRJ-1').againstCurrent, { code: 'holds', weeks: -4, personId: null });
  assert.deepEqual(get(propose, 'PRJ-1').validation, { plannedStart: '2026-12-07', plannedEnd: '2026-12-18' });
}

function aStartInForceHoldsBackLikeNotBefore() {
  // One at a time on Ann (3 days a week). A (rank 1, 15 days) starts in force on Monday 15
  // February 2027, week 10: it takes no place before. B (15 days) takes Ann at once, weeks 0
  // to 4, without waiting; A is weeks 10 to 14. Nothing waits for a place: no idle capacity.
  const r = computeRoadmap(
    input([project('PRJ-1', { score: 90, effortIt: 15, plannedStart: '2027-02-15' }), project('PRJ-2', { score: 80, effortIt: 15 })]),
    'open',
  );
  assert.deepEqual([get(r, 'PRJ-2').start, get(r, 'PRJ-2').end, get(r, 'PRJ-2').parts[0].waitWeeks], ['2026-12-07', '2027-01-08', 0]);
  assert.deepEqual([get(r, 'PRJ-1').start, get(r, 'PRJ-1').end], ['2027-02-15', '2027-03-19']);
  assert.equal(r.idleTotal, 0);
}

function deadlinesOnOpeningWithTheStartsInForce() {
  // A (15 days) starts in force on Monday 4 January (week 4), due Friday 15 January (week 5).
  // With its start in force it is weeks 4 to 8: late, served first, and it cannot hold even
  // alone. 3 weeks late, 9 of Ann's days fall after the deadline (weeks 6 to 8).
  const one = get(computeRoadmap(input([project('PRJ-1', { effortIt: 15, plannedStart: '2027-01-04', deadline: '2027-01-15' })]), 'open'), 'PRJ-1');
  assert.deepEqual([one.start, one.end, one.servedFirst, one.deadlineGapWeeks], ['2027-01-04', '2027-02-05', true, 3]);
  assert.deepEqual(one.deadlineMissing, [{ personId: 'Ann', days: 9 }]);
  // B (rank 1, 9 days) starts in force on Monday 21 December (week 2); A (9 days) is due Friday
  // 15 January (week 5). A takes Ann in weeks 0 and 1 (6 days), gives the place back to B in
  // weeks 2 to 4, and does its last 3 days in week 5: it holds at its rank, not served first.
  const two = computeRoadmap(
    input([project('PRJ-1', { score: 90, effortIt: 9, plannedStart: '2026-12-21' }), project('PRJ-2', { score: 80, effortIt: 9, deadline: '2027-01-15' })]),
    'open',
  );
  assert.deepEqual([get(two, 'PRJ-1').start, get(two, 'PRJ-1').end], ['2026-12-21', '2027-01-08']);
  const a = get(two, 'PRJ-2');
  assert.deepEqual([a.start, a.end, a.servedFirst, a.deadlineGapWeeks], ['2026-12-07', '2027-01-15', false, 0]);
}

function aStartedProjectAheadOfADeadlineOnOpening() {
  // One at a time on Ann. D in progress (rank 1, 15 days); B (15 days) starts in force on Monday
  // 26 April 2027 (week 20); C (15 days) is due Friday 5 March (week 12). B takes no place before
  // week 20: D is weeks 0 to 4, C weeks 5 to 9 (ends Friday 12 February), in time at its rank:
  // nothing is served first. B is weeks 20 to 24.
  const ahead = computeRoadmap(
    input([
      project('PRJ-1', { status: 'in_progress', score: 90, effortIt: 15 }),
      project('PRJ-2', { score: 80, effortIt: 15, plannedStart: '2027-04-26' }),
      project('PRJ-3', { score: 70, effortIt: 15, deadline: '2027-03-05' }),
    ]),
    'open',
  );
  assert.deepEqual([get(ahead, 'PRJ-1').start, get(ahead, 'PRJ-1').end], ['2026-12-07', '2027-01-08']);
  assert.deepEqual([get(ahead, 'PRJ-3').start, get(ahead, 'PRJ-3').end, get(ahead, 'PRJ-3').servedFirst], ['2027-01-11', '2027-02-12', false]);
  assert.deepEqual([get(ahead, 'PRJ-2').start, get(ahead, 'PRJ-2').end], ['2027-04-26', '2027-05-28']);
  assert.deepEqual(ahead.validation.servedFirst, []);
  // D in progress (rank 1, 15 days); A (15 days) starts in force on Monday 21 December (week 2),
  // due Friday 8 January (week 4). At its rank A is weeks 5 to 9: late. Served alone from its
  // start, weeks 2 to 6, it still misses: 6 of Ann's days fall after (weeks 5 and 6). Served
  // first, A takes Ann from week 2; D does weeks 0 and 1, then 7 to 9.
  const late = computeRoadmap(
    input([
      project('PRJ-1', { status: 'in_progress', score: 90, effortIt: 15 }),
      project('PRJ-2', { score: 80, effortIt: 15, plannedStart: '2026-12-21', deadline: '2027-01-08' }),
    ]),
    'open',
  );
  const a = get(late, 'PRJ-2');
  assert.deepEqual([a.start, a.end, a.servedFirst, a.deadlineGapWeeks], ['2026-12-21', '2027-01-22', true, 2]);
  assert.deepEqual(a.deadlineMissing, [{ personId: 'Ann', days: 6 }]);
  assert.deepEqual(get(late, 'PRJ-1').end, '2027-02-12');
  assert.deepEqual(late.validation.servedFirst, [{ projectId: 'PRJ-2', personId: null }]);
}

function thePartsServedFirstInForce() {
  // One at a time on Ann. A (rank 1, 6 days), B (6 days, due Friday 26 February 2027, week 11).
  // At its rank B is weeks 2 and 3, in time. The roadmap in force served B first: on opening it
  // is served first again without being judged anew, weeks 0 and 1; A is weeks 2 and 3. A part
  // of a project without a deadline, or of a project gone, is ignored.
  const ps = [project('PRJ-1', { score: 90 }), project('PRJ-2', { score: 80, deadline: '2027-02-26' })];
  const kept = [
    { projectId: 'PRJ-1', personId: null },
    { projectId: 'PRJ-9', personId: null },
    { projectId: 'PRJ-2', personId: null },
  ];
  const open = computeRoadmap(input(ps, { servedFirstInForce: kept }), 'open');
  assert.deepEqual([get(open, 'PRJ-2').start, get(open, 'PRJ-2').end, get(open, 'PRJ-2').servedFirst], ['2026-12-07', '2026-12-18', true]);
  assert.deepEqual([get(open, 'PRJ-1').start, get(open, 'PRJ-1').end, get(open, 'PRJ-1').servedFirst], ['2026-12-21', '2027-01-01', false]);
  assert.deepEqual(open.validation.servedFirst, [{ projectId: 'PRJ-2', personId: null }]);
  // Proposing judges everything anew: B holds at its rank, nothing is served first.
  const propose = computeRoadmap(input(ps, { servedFirstInForce: kept }), 'propose');
  assert.deepEqual([get(propose, 'PRJ-2').start, get(propose, 'PRJ-2').servedFirst], ['2026-12-21', false]);
  assert.deepEqual(propose.validation.servedFirst, []);
}

function aWaitBeforeTheStartInForce() {
  // W1 5 days a month (1.15 a week), W3 without availability, W4 15 days a month (3.46 a week);
  // one at a time. PRJ-1 (rank 1, independent, 24 days: W1 10 %, W3 and W4 45 %): W4's part,
  // 10.8 days, is weeks 0 to 3 (3 x 3.46 = 10.38, then 0.42). PRJ-2 (W4, 14 days) waits four
  // weeks behind it and starts in week 4; W4's 3.46 - 0.42 = 3.05 free days of week 3 are idle.
  const people = [
    { id: 'W1', firstName: 'W1', lastName: 'Test', availabilityDaysPerMonth: 5 },
    { id: 'W3', firstName: 'W3', lastName: 'Test', availabilityDaysPerMonth: 0 },
    { id: 'W4', firstName: 'W4', lastName: 'Test', availabilityDaysPerMonth: 15 },
  ];
  const ps = [
    project('PRJ-1', { score: 90, mode: 'independent', effortIt: 24, it: { leadId: 'W1', memberIds: ['W3', 'W4'] }, deadline: '2027-02-08' }),
    project('PRJ-2', { score: 80, effortIt: 14, it: { leadId: 'W4', memberIds: [] } }),
  ];
  const proposal = computeRoadmap(input(ps, { people }), 'propose');
  const waited = (r: RoadmapResult) => get(r, 'PRJ-2').parts[0];
  assert.equal(get(proposal, 'PRJ-2').start, '2027-01-04');
  assert.deepEqual([waited(proposal).waitWeeks, waited(proposal).waitHolders], [4, [{ projectId: 'PRJ-1', personId: 'W4', weeks: 4 }]]);
  assert.ok(Math.abs(proposal.idleTotal - (4 * 180) / 52 + 10.8) < 1e-9, String(proposal.idleTotal));
  // Validated, then reopened: PRJ-2 starts in force in week 4. Before it, one of its persons has
  // no free place: it still waits four weeks behind PRJ-1, and no capacity counts as idle.
  const validated = ps.map((p) => {
    const v = get(proposal, p.id).validation;
    return v ? { ...p, plannedStart: v.plannedStart, plannedEnd: v.plannedEnd } : p;
  });
  const reopened = computeRoadmap(input(validated, { people, keptRank: proposal.order, servedFirstInForce: proposal.validation.servedFirst }), 'open');
  assert.equal(get(reopened, 'PRJ-2').start, '2027-01-04');
  assert.deepEqual([waited(reopened).waitWeeks, waited(reopened).waitHolders], [4, [{ projectId: 'PRJ-1', personId: 'W4', weeks: 4 }]]);
  assert.equal(reopened.idleTotal, 0);
}

function aLatePartAlwaysHasItsCause() {
  const cases = JSON.parse(
    readFileSync(backendPath('src', 'portfolio', '__tests__', 'fixtures', 'planning-calculation-review-cases.json'), 'utf8'),
  ) as Record<'seed340' | 'seed77097', PlanningInput>;
  // First opening. P6 (independent: W1 8.25 days, W2 6.75) starts in force on Wednesday 21 April
  // 2027, after its deadline (Wednesday 27 January): even served alone from its start, all the
  // days of both parts fall after it. Both persons are named.
  const p6 = get(computeRoadmap(cases.seed340, 'open'), 'P6');
  assert.equal(p6.servedFirst, true);
  assert.deepEqual(
    p6.deadlineMissing.map((m) => [m.personId, Math.round(m.days * 100) / 100]),
    [
      ['W1', 8.25],
      ['W2', 6.75],
    ],
  );
  // Opened a week after its proposal was validated: P0 is 15 weeks late. Served alone from its
  // start it still misses a few hours of W0 and W1, and P5, served before it, takes W1: both
  // causes are given.
  const p0 = get(computeRoadmap(cases.seed77097, 'open'), 'P0');
  assert.equal(p0.deadlineGapWeeks, 15);
  assert.deepEqual(p0.deadlineMissing.map((m) => m.personId), ['W0', 'W1']);
  assert.deepEqual(p0.deadlineLateBecause, ['P5']);
}

function lateAgainstTheEndInForceAndProjectsWithoutDates() {
  const r = computeRoadmap(
    input([
      // Ends in force on Thursday 10 December: week 0 is excluded, the last week allowed is the
      // week before. Cid alone works weeks 0 and 1: two weeks late, because of Cid.
      project('PRJ-1', { plannedStart: '2026-12-07', plannedEnd: '2026-12-10', it: { leadId: 'Cid', memberIds: [] } }),
      // No dates: computed at its rank (after PRJ-1 by item number), weeks 0 and 1 for Ann.
      project('PRJ-2'),
    ]),
    'open',
  );
  assert.deepEqual(get(r, 'PRJ-1').againstCurrent, { code: 'late', weeks: 2, personId: 'Cid' });
  assert.equal(get(r, 'PRJ-1').noDates, false);
  assert.equal(get(r, 'PRJ-2').noDates, true);
  assert.deepEqual(get(r, 'PRJ-2').againstCurrent, { code: 'no_end_in_force', weeks: null, personId: null });
  assert.deepEqual([get(r, 'PRJ-2').rank, get(r, 'PRJ-2').start, get(r, 'PRJ-2').end], [2, '2026-12-07', '2026-12-18']);
}

function whoHoldsTheDateOfACollaborativeProject() {
  // Xavier and Yann at 5 days a month: 60/52 = 1.154 days a week. Two at once. PRJ-1 (Yann,
  // 3 days) and PRJ-2 (Xavier and Yann, 12 days each, half each). Yann's slice for PRJ-2 is a
  // third, 0.385, so 0.769 days of PRJ-2 a week (Xavier's allows 2.31): Yann sets the pace.
  // PRJ-1 takes 0.769 a week: 2.31 after three weeks, its last 0.692 in week 3, where PRJ-2
  // also gets Yann's surplus, 0.154: 42/13 days done after week 3. Then PRJ-2 alone, both tied
  // at 2.31 a week: 270/13 days left, nine weeks, 4 to 12. Yann: 4 + 9 weeks, Xavier: 9.
  // End in force Friday 29 January (week 7): five weeks late, because of Yann.
  const r = computeRoadmap(
    input(
      [
        project('PRJ-1', { score: 90, effortIt: 3, it: { leadId: 'Yann', memberIds: [] } }),
        project('PRJ-2', { score: 80, effortIt: 24, plannedEnd: '2027-01-29', it: { leadId: null, memberIds: ['Xavier', 'Yann'] } }),
      ],
      {
        people: [
          { id: 'Xavier', firstName: 'Xavier', lastName: 'Test', availabilityDaysPerMonth: 5 },
          { id: 'Yann', firstName: 'Yann', lastName: 'Test', availabilityDaysPerMonth: 5 },
        ],
        settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
      },
    ),
    'open',
  );
  assert.equal(get(r, 'PRJ-2').end, '2027-03-05');
  assert.deepEqual(get(r, 'PRJ-2').heldBy, ['Yann']);
  assert.deepEqual(get(r, 'PRJ-2').againstCurrent, { code: 'late', weeks: 5, personId: 'Yann' });
}

function aPersonWithoutAvailability() {
  const r = computeRoadmap(
    input(
      [
        // Collaborative with Zoe: not scheduled, takes no place; Ann is free for PRJ-2 at once.
        project('PRJ-1', { it: { leadId: 'Ann', memberIds: ['Zoe'] } }),
        project('PRJ-2'),
        // Independent with Zoe: Bob's part (90 % of 10 days = 9, three weeks) goes on; the end is unknown.
        project('PRJ-3', { mode: 'independent', effortIt: 10, it: { leadId: 'Zoe', memberIds: ['Bob'] } }),
      ],
      { settings: { maxParallel: 1, allowPause: true, countBusinessEffort: false } },
    ),
    'propose',
  );
  assert.deepEqual(get(r, 'PRJ-1').reason, { code: 'no_availability', persons: ['Zoe'] });
  assert.equal(get(r, 'PRJ-1').start, null);
  assert.deepEqual(get(r, 'PRJ-1').againstCurrent, { code: 'not_scheduled', weeks: null, personId: null });
  assert.equal(get(r, 'PRJ-1').validation, null);
  assert.equal(get(r, 'PRJ-2').start, '2026-12-07');
  assert.deepEqual(get(r, 'PRJ-3').reason, { code: 'no_availability', persons: ['Zoe'] });
  assert.equal(get(r, 'PRJ-3').end, null);
  assert.equal(get(r, 'PRJ-3').partialEnd, '2026-12-25');
}

function aSideCountedWithNobody() {
  // Business counted. PRJ-1: 6 IT days for Ann, weeks 0 and 1; 30 business days and nobody on
  // that side. The IT side is planned, the end is unknown: 30 days are not planned. PRJ-2 waits
  // for PRJ-1, which never finishes: not scheduled.
  const r = computeRoadmap(
    input([project('PRJ-1', { effortBusiness: 30 }), project('PRJ-2', { blockers: ['PRJ-1'], it: { leadId: 'Bob', memberIds: [] } })], {
      settings: { maxParallel: 1, allowPause: true, countBusinessEffort: true },
    }),
    'propose',
  );
  const p = get(r, 'PRJ-1');
  assert.deepEqual([p.start, p.end, p.partialEnd], ['2026-12-07', null, '2026-12-18']);
  assert.deepEqual(p.reason, { code: 'unstaffed_side', side: 'business', days: 30 });
  assert.deepEqual(p.validation, { plannedStart: '2026-12-07', plannedEnd: null });
  assert.deepEqual(get(r, 'PRJ-2').reason, { code: 'blocked', blockers: ['PRJ-1'] });
}

function blockersOfEachKind() {
  const r = computeRoadmap(
    input(
      [
        project('PRJ-1', { status: 'done' }),
        project('PRJ-2', { status: 'cancelled' }),
        project('PRJ-3', { progress: 100 }),
        project('PRJ-4', { effortIt: 0 }),
        project('PRJ-5', { status: 'on_hold' }),
        project('PRJ-6', { it: { leadId: null, memberIds: [] } }),
        project('PRJ-7', { it: { leadId: 'Zoe', memberIds: [] } }),
        project('PRJ-8', { blockers: ['PRJ-9'], it: { leadId: 'Cid', memberIds: [] } }),
        project('PRJ-9', { blockers: ['PRJ-8'], it: { leadId: 'Cid', memberIds: [] } }),
        // Waits for nothing: weeks 0 and 1.
        project('PRJ-11', { blockers: ['PRJ-1', 'PRJ-2', 'PRJ-3', 'PRJ-4'] }),
        project('PRJ-12', { blockers: ['PRJ-5'], it: { leadId: 'Bob', memberIds: [] } }),
        project('PRJ-13', { blockers: ['PRJ-6'], it: { leadId: 'Bob', memberIds: [] } }),
        project('PRJ-14', { blockers: ['PRJ-7'], it: { leadId: 'Bob', memberIds: [] } }),
        // Waits for PRJ-11 (weeks 0 and 1): weeks 2 and 3.
        project('PRJ-15', { blockers: ['PRJ-11'], it: { leadId: 'Bob', memberIds: [] } }),
      ],
      { settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false } },
    ),
    'propose',
  );
  assert.deepEqual([get(r, 'PRJ-11').start, get(r, 'PRJ-11').end], ['2026-12-07', '2026-12-18']);
  assert.deepEqual(get(r, 'PRJ-12').reason, { code: 'blocked', blockers: ['PRJ-5'] });
  assert.deepEqual(get(r, 'PRJ-13').reason, { code: 'blocked', blockers: ['PRJ-6'] });
  assert.deepEqual(get(r, 'PRJ-14').reason, { code: 'blocked', blockers: ['PRJ-7'] });
  assert.deepEqual(get(r, 'PRJ-8').reason, { code: 'loop', blockers: ['PRJ-9'] });
  assert.deepEqual(get(r, 'PRJ-9').reason, { code: 'loop', blockers: ['PRJ-8'] });
  assert.deepEqual([get(r, 'PRJ-15').start, get(r, 'PRJ-15').end], ['2026-12-21', '2027-01-01']);
}

function validateThenReopenShowsNoGap() {
  // One project at a time on Ann; PRJ-4 (Bob) is due Thursday 17 December and is served first.
  const ps = [
    project('PRJ-1', { score: 90 }),
    project('PRJ-2', { score: 80, effortIt: 3 }),
    project('PRJ-3', { score: 70, status: 'in_progress', progress: 50, plannedStart: '2026-10-05', it: { leadId: 'Ann', memberIds: ['Bob'] } }),
    project('PRJ-4', { score: 60, deadline: '2026-12-17', it: { leadId: 'Bob', memberIds: [] } }),
    project('PRJ-5', { score: 50, it: { leadId: 'Bob', memberIds: ['Cid'] }, notBefore: '2026-12-21' }),
  ];
  const proposal = computeRoadmap(input(ps), 'propose');
  const validated = ps.map((p) => {
    const v = get(proposal, p.id).validation;
    return v ? { ...p, plannedStart: v.plannedStart, plannedEnd: v.plannedEnd } : p;
  });
  const reopened = computeRoadmap(input(validated, { keptRank: proposal.order }), 'open');
  assert.deepEqual(reopened.order, proposal.order);
  for (const p of proposal.projects) {
    const again = get(reopened, p.projectId);
    assert.deepEqual([again.start, again.end], [p.start, p.end], p.projectId);
    assert.deepEqual(again.againstCurrent, { code: 'holds', weeks: 0, personId: null }, p.projectId);
  }
  // The started project keeps its start.
  assert.equal(get(proposal, 'PRJ-3').validation?.plannedStart, '2026-10-05');
  assert.equal(get(proposal, 'PRJ-4').servedFirst, true);
}

startOnMondayEndOnFriday();
openingKeepsTheStartsInForceProposingFreesThem();
aStartInForceHoldsBackLikeNotBefore();
deadlinesOnOpeningWithTheStartsInForce();
aStartedProjectAheadOfADeadlineOnOpening();
aWaitBeforeTheStartInForce();
aLatePartAlwaysHasItsCause();
thePartsServedFirstInForce();
lateAgainstTheEndInForceAndProjectsWithoutDates();
whoHoldsTheDateOfACollaborativeProject();
aPersonWithoutAvailability();
aSideCountedWithNobody();
blockersOfEachKind();
validateThenReopenShowsNoGap();
console.log('portfolio-planning-roadmap.spec: ok');
