import * as assert from 'node:assert/strict';
import {
  PlanningInput,
  PlanningPerson,
  PlanningProject,
  preparePlanning,
  rankProjects,
  weeklyCapacity,
} from '../services/portfolio-planning-prepare';

// Preparing the roadmap calculation: capacity, remaining days per person,
// what is not computed and why, signals, order. Every expected number is
// worked out by hand in the comment beside it.

const person = (id: string, availabilityDaysPerMonth: number | null = 13): PlanningPerson => ({
  id,
  firstName: id,
  lastName: 'Test',
  availabilityDaysPerMonth,
});

function project(id: string, over: Partial<PlanningProject> = {}): PlanningProject {
  return {
    id,
    itemNumber: Number(id.replace(/\D/g, '')) || 0,
    status: 'planned',
    effortIt: 10,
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
  people: ['Ann', 'Bob', 'Cid', 'Dan', 'Eve'].map((id) => person(id)),
  projects,
  settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
  keptRank: null,
  ...over,
});

const near = (a: number | undefined, b: number, msg?: string) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} != ${b}`);

function capacityPerWeek() {
  // 10 days a month: 10 x 12 / 52 = 2.3077 days a week.
  assert.equal(weeklyCapacity(10).toFixed(2), '2.31');
  near(weeklyCapacity(10), 120 / 52);
  // No card or 0: no availability.
  assert.equal(weeklyCapacity(null), 0);
  assert.equal(weeklyCapacity(0), 0);
  const prepared = preparePlanning(input([], { people: [person('Bob', 10), person('Ann', null)] }));
  // Keys in name order: Ann, then Bob.
  assert.deepEqual(Object.keys(prepared.capacity), ['Ann', 'Bob']);
  assert.equal(prepared.capacity.Ann, 0);
}

function remainingAndScope() {
  // IT 20 and business 10 at 25 %: 15 IT days and 7.5 business days remain.
  const p = project('PRJ-1', { effortIt: 20, effortBusiness: 10, progress: 25, business: { leadId: 'Bob', memberIds: [] } });
  const itOnly = preparePlanning(input([p])).items[0];
  assert.deepEqual(itOnly.it, { Ann: 15 });
  assert.deepEqual(itOnly.biz, {});
  const both = preparePlanning(input([p], { settings: { maxParallel: 2, allowPause: true, countBusinessEffort: true } })).items[0];
  assert.deepEqual(both.biz, { Bob: 7.5 });
  // Business effort only, not counted: out of scope. No effort: to enter. 100 %: nothing left.
  const out = preparePlanning(
    input([
      project('PRJ-2', { effortIt: 0, effortBusiness: 5 }),
      project('PRJ-3', { effortIt: null, effortBusiness: null }),
      project('PRJ-4', { progress: 100 }),
    ]),
  );
  assert.deepEqual(out.excluded, [
    { projectId: 'PRJ-2', code: 'out_of_scope' },
    { projectId: 'PRJ-3', code: 'effort_missing' },
    { projectId: 'PRJ-4', code: 'nothing_left' },
  ]);
  assert.equal(out.items.length, 0);
}

function splitBetweenThePersons() {
  const it = (side: PlanningProject['it'], effortIt = 20) =>
    preparePlanning(input([project('PRJ-1', { effortIt, it: side })])).items[0].it;
  // Lead 10 %, the rest in equal shares: 20 days give Ann 2, Bob, Cid and Dan 6 each.
  assert.deepEqual(it({ leadId: 'Ann', memberIds: ['Bob', 'Cid', 'Dan'] }), { Ann: 2, Bob: 6, Cid: 6, Dan: 6 });
  // A lead also named takes her share plus 10 %: 45 + 10 = 55 % for Ann, 45 % for Bob.
  assert.deepEqual(it({ leadId: 'Ann', memberIds: ['Ann', 'Bob'] }), { Ann: 11, Bob: 9 });
  // A lead alone takes everything.
  assert.deepEqual(it({ leadId: 'Ann', memberIds: [] }), { Ann: 20 });
  // Whole percentages, as on the Effort tab: 90 over four is 23, 23, 22, 22 in name order (100 days).
  assert.deepEqual(it({ leadId: 'Ann', memberIds: ['Eve', 'Dan', 'Cid', 'Bob'] }, 100), { Ann: 10, Bob: 23, Cid: 23, Dan: 22, Eve: 22 });

  // Shares entered by hand replace the split. 90 %: 2 of the 20 days are not allocated.
  const ninety = preparePlanning(
    input([project('PRJ-1', { effortIt: 20, it: { leadId: 'Ann', memberIds: ['Bob'], shares: [{ personId: 'Ann', pct: 40 }, { personId: 'Bob', pct: 50 }] } })]),
  );
  assert.deepEqual(ninety.items[0].it, { Ann: 8, Bob: 10 });
  assert.deepEqual(ninety.shareGaps, [{ projectId: 'PRJ-1', side: 'it', code: 'unallocated', totalPct: 90, days: 2 }]);
  // 150 %: the shares are planned as entered, 30 days, 10 beyond the remaining work.
  const over = preparePlanning(
    input([project('PRJ-1', { effortIt: 20, it: { leadId: 'Ann', memberIds: ['Bob'], shares: [{ personId: 'Ann', pct: 100 }, { personId: 'Bob', pct: 50 }] } })]),
  );
  assert.deepEqual(over.items[0].it, { Ann: 20, Bob: 10 });
  assert.deepEqual(over.shareGaps, [{ projectId: 'PRJ-1', side: 'it', code: 'over_allocated', totalPct: 150, days: 10 }]);
}

function whatIsNotComputedAndTheSignals() {
  const prepared = preparePlanning(
    input(
      [
        project('PRJ-1', { status: 'on_hold' }),
        project('PRJ-2', { status: 'done' }),
        project('PRJ-3', { it: { leadId: null, memberIds: [] } }),
        // In progress at 0 %, and all the load on its lead for lack of a named person.
        project('PRJ-4', { status: 'in_progress', it: { leadId: 'Eve', memberIds: [] } }),
        // Business counted: 10 business days and nobody on that side; IT is planned, the end is unknown.
        project('PRJ-5', { effortBusiness: 10, it: { leadId: 'Ann', memberIds: ['Bob'] } }),
      ],
      { people: [person('Ann'), person('Bob'), person('Eve', 5)], settings: { maxParallel: 2, allowPause: true, countBusinessEffort: true } },
    ),
  );
  // On hold is listed; done is not; nobody named is listed.
  assert.deepEqual(prepared.excluded, [
    { projectId: 'PRJ-1', code: 'on_hold' },
    { projectId: 'PRJ-3', code: 'nobody_named' },
  ]);
  assert.deepEqual(prepared.items.map((i) => i.id), ['PRJ-4', 'PRJ-5']);
  assert.deepEqual(prepared.signals, [
    { code: 'lead_only', projectId: 'PRJ-4', side: 'it' },
    { code: 'started_without_progress', projectId: 'PRJ-4' },
    // Eve is left at the default 5 days a month.
    { code: 'default_availability', personId: 'Eve' },
  ]);
  assert.deepEqual(prepared.items[1].unstaffed, { side: 'business', days: 10 });
  assert.deepEqual(prepared.items[1].it, { Ann: 1, Bob: 9 });
}

function blockersThatHoldNothingAndBlockersThatNeverFinish() {
  const prepared = preparePlanning(
    input([
      project('PRJ-1', { status: 'done' }),
      project('PRJ-2', { status: 'cancelled' }),
      project('PRJ-3', { progress: 100 }),
      project('PRJ-4', { effortIt: 0 }),
      project('PRJ-5', { status: 'on_hold' }),
      project('PRJ-6', { it: { leadId: null, memberIds: [] } }),
      project('PRJ-7'),
      project('PRJ-8', { blockers: ['PRJ-1', 'PRJ-2', 'PRJ-3', 'PRJ-4', 'PRJ-404'] }),
      project('PRJ-9', { blockers: ['PRJ-5', 'PRJ-6', 'PRJ-7'] }),
    ]),
  );
  const byId = Object.fromEntries(prepared.items.map((i) => [i.id, i]));
  // Done, cancelled, at 100 %, without effort or unknown: nothing to wait for.
  assert.equal(byId['PRJ-8'].after, undefined);
  // On hold and not computed never finish; a computed blocker is waited for.
  assert.deepEqual(byId['PRJ-9'].after, ['PRJ-5', 'PRJ-6', 'PRJ-7']);
  assert.deepEqual(prepared.stalled, ['PRJ-5', 'PRJ-6']);
}

function theOrder() {
  // Started first (in progress, or with progress, or with an actual start); then the highest
  // score, those without one after; then the earliest planned start; then the item number.
  const ps = [
    project('PRJ-1', { score: 90 }),
    project('PRJ-2', { score: 50, plannedStart: '2027-02-01' }),
    project('PRJ-3', { score: 50, plannedStart: '2027-01-01' }),
    project('PRJ-4', { score: null }),
    project('PRJ-5', { status: 'in_testing', score: 10 }),
    project('PRJ-6', { progress: 5 }),
    project('PRJ-7', { actualStart: '2026-11-02', score: 20 }),
    project('PRJ-8', { score: 50, plannedStart: '2027-01-01' }),
  ];
  const starting = ['PRJ-7', 'PRJ-5', 'PRJ-6', 'PRJ-1', 'PRJ-3', 'PRJ-8', 'PRJ-2', 'PRJ-4'];
  assert.deepEqual(rankProjects(ps, null), starting);
  // A kept rank is the order; projects gone from it are dropped.
  const kept = ['PRJ-4', 'PRJ-2', 'PRJ-99', 'PRJ-1', 'PRJ-3', 'PRJ-8', 'PRJ-7', 'PRJ-5', 'PRJ-6'];
  assert.deepEqual(rankProjects(ps, kept), kept.filter((id) => id !== 'PRJ-99'));
  // A new project enters just above the first project of the kept rank, read from the top,
  // that the starting order places after it. Starting order N (90), B (80), A (70); kept [A, B]:
  // A comes after N, so N enters above A.
  const nba = [project('PRJ-1', { score: 70 }), project('PRJ-2', { score: 80 }), project('PRJ-3', { score: 90 })];
  assert.deepEqual(rankProjects(nba, ['PRJ-1', 'PRJ-2']), ['PRJ-3', 'PRJ-1', 'PRJ-2']);
  // PRJ-9 (score 60) comes before PRJ-3 in the starting order; read from the top, the kept rank
  // starts with PRJ-4 (no score, after it): PRJ-9 enters first.
  const withNew = [...ps, project('PRJ-9', { score: 60 })];
  assert.deepEqual(rankProjects(withNew, kept.filter((id) => id !== 'PRJ-99')), [
    'PRJ-9',
    'PRJ-4',
    'PRJ-2',
    'PRJ-1',
    'PRJ-3',
    'PRJ-8',
    'PRJ-7',
    'PRJ-5',
    'PRJ-6',
  ]);
  // A new project the starting order places last goes at the end.
  assert.deepEqual(rankProjects([...ps, project('PRJ-10')], starting).slice(-1), ['PRJ-10']);
}

capacityPerWeek();
remainingAndScope();
splitBetweenThePersons();
whatIsNotComputedAndTheSignals();
blockersThatHoldNothingAndBlockersThatNeverFinish();
theOrder();
console.log('portfolio-planning-prepare.spec: ok');
