import * as assert from 'node:assert/strict';
import type { PlanningRoadmapResponse } from '../dto/planning-roadmap.dto';
import { PlanningData, presentRoadmap } from '../services/portfolio-planning-present';
import { PlanningInput, PlanningProject } from '../services/portfolio-planning-prepare';
import { computeRoadmap } from '../services/portfolio-planning-roadmap';

// The mask of the roadmap, alone: a project the person may not read keeps its bars and its load
// under one opaque key; without the portfolio reports the persons become their teams. The total
// load of each week is the same before and after the mask. A hidden project has no score.

const ANNE = 'aaaaaaaa-0000-4000-8000-000000000001';
const BRUNO = 'aaaaaaaa-0000-4000-8000-000000000002';
const CLAIRE = 'aaaaaaaa-0000-4000-8000-000000000003'; // named, no contributor card
const OWN = 'bbbbbbbb-0000-4000-8000-000000000001';
const FOREIGN = 'bbbbbbbb-0000-4000-8000-000000000002';
const FOREIGN_BLOCKED = 'bbbbbbbb-0000-4000-8000-000000000003';
const ON_HOLD = 'bbbbbbbb-0000-4000-8000-000000000004';
const TEAM = 'cccccccc-0000-4000-8000-000000000001';

const project = (id: string, itemNumber: number, over: Partial<PlanningProject>): PlanningProject => ({
  id,
  itemNumber,
  status: 'planned',
  effortIt: 10,
  effortBusiness: null,
  progress: 0,
  score: null,
  plannedStart: null,
  plannedEnd: null,
  actualStart: null,
  mode: 'collaborative',
  it: { leadId: null, memberIds: [], shares: null },
  business: { leadId: null, memberIds: [], shares: null },
  blockers: [],
  notBefore: null,
  deadline: null,
  ...over,
});

const input: PlanningInput = {
  today: '2026-12-09',
  people: [
    { id: ANNE, firstName: 'Anne', lastName: 'Arzel', availabilityDaysPerMonth: 13 },
    { id: BRUNO, firstName: 'Bruno', lastName: 'Bihan', availabilityDaysPerMonth: 5 },
    { id: CLAIRE, firstName: 'Claire', lastName: 'Cozic', availabilityDaysPerMonth: null },
  ],
  projects: [
    project(OWN, 1, { it: { leadId: ANNE, memberIds: [BRUNO], shares: null }, plannedEnd: '2027-01-29' }),
    project(FOREIGN, 2, { mode: 'independent', it: { leadId: null, memberIds: [ANNE, CLAIRE], shares: null } }),
    project(FOREIGN_BLOCKED, 3, { it: { leadId: BRUNO, memberIds: [], shares: null }, blockers: [OWN, ON_HOLD] }),
    project(ON_HOLD, 4, { status: 'on_hold', it: { leadId: ANNE, memberIds: [], shares: null } }),
  ],
  settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
  keptRank: null,
  servedFirstInForce: null,
};

const data: PlanningData = {
  input,
  projectNames: { [OWN]: 'Own project', [FOREIGN]: 'Foreign project', [FOREIGN_BLOCKED]: 'Foreign blocked', [ON_HOLD]: 'Paused project' },
  cards: { [ANNE]: { ref: 7, teamId: TEAM, availability: 13 }, [BRUNO]: { ref: 8, teamId: TEAM, availability: 5 } },
  teams: [{ id: TEAM, name: 'Infrastructure' }],
  version: null,
};

const result = computeRoadmap(input, 'open');
const full = presentRoadmap(result, data, { readableProjectIds: new Set([OWN, FOREIGN, FOREIGN_BLOCKED, ON_HOLD]), readsPersons: true });
const masked = presentRoadmap(result, data, { readableProjectIds: new Set([OWN]), readsPersons: false });

const weekTotals = (r: PlanningRoadmapResponse) => r.weeks.map((w) => w.load.reduce((a, x) => a + x.days, 0));

function testTotalLoadUnchanged() {
  const before = result.weeks.map((w) => Object.values(w.days).flatMap((byProject) => Object.values(byProject)).reduce((a, b) => a + b, 0));
  assert.ok(before.some((d) => d > 0), 'the case has load');
  for (const [label, r] of [['full', full], ['masked', masked]] as const) {
    const after = weekTotals(r);
    assert.equal(after.length, before.length, `${label}: same weeks`);
    after.forEach((d, i) => assert.ok(Math.abs(d - before[i]) < 1e-9, `${label}: week ${i} total load`));
    const capacity = r.capacity.reduce((a, c) => a + c.daysPerWeek, 0);
    assert.ok(Math.abs(capacity - Object.values(result.capacity).reduce((a, b) => a + b, 0)) < 1e-9, `${label}: capacity`);
  }
}

function testNothingForeignLeaks() {
  const text = JSON.stringify(masked);
  for (const secret of [FOREIGN, FOREIGN_BLOCKED, ON_HOLD, 'Foreign project', 'Foreign blocked', 'Paused project', 'PRJ-2', 'PRJ-3', 'PRJ-4']) {
    assert.ok(!text.includes(secret), `masked response holds ${secret}`);
  }
  for (const secret of [ANNE, BRUNO, CLAIRE, 'Anne', 'Bruno', 'Claire', 'Arzel', 'MEM-7']) {
    assert.ok(!text.includes(secret), `masked response holds the person ${secret}`);
  }
  assert.deepEqual(masked.persons, []);
  assert.equal(masked.readsPersons, false);
  // The readable project keeps its id, reference and name.
  const own = masked.projects.find((p) => p.key === OWN);
  assert.deepEqual([own?.id, own?.ref, own?.name], [OWN, 'PRJ-1', 'Own project']);
  // The full view names everything.
  const fullText = JSON.stringify(full);
  for (const shown of [FOREIGN, 'Foreign project', 'PRJ-2', ANNE, 'Anne', 'MEM-7']) assert.ok(fullText.includes(shown), `full view shows ${shown}`);
}

function testOneOpaqueKeyPerProject() {
  const foreign = masked.projects.find((p) => p.rank === full.projects.find((x) => x.key === FOREIGN)?.rank);
  const blocked = masked.projects.find((p) => p.rank === full.projects.find((x) => x.key === FOREIGN_BLOCKED)?.rank);
  assert.ok(foreign && blocked && foreign.key !== blocked.key);
  assert.match(foreign.key, /^hidden-\d+$/);
  assert.deepEqual([foreign.id, foreign.ref, foreign.name], [null, null, null]);
  // The same key in the load, in the blockers and for the project on hold.
  const loadKeys = new Set(masked.weeks.flatMap((w) => w.load.map((l) => l.projectKey)));
  assert.ok(loadKeys.has(foreign.key) && loadKeys.has(OWN), 'load by project key');
  assert.equal(masked.onHold.length, 1);
  assert.deepEqual(blocked.blockers, [OWN, masked.onHold[0].key]);
  assert.match(masked.onHold[0].key, /^hidden-\d+$/);
  // Its bars stay.
  assert.equal(foreign.end, full.projects.find((x) => x.key === FOREIGN)?.end);
}

function testPersonsBecomeTeams() {
  // Anne and Bruno are one team; Claire, without a card, is without a team.
  const capacity = masked.capacity.map((c) => [c.who.teamId, c.who.persons, c.who.personId]);
  assert.deepEqual(capacity.sort(), [[TEAM, 2, null], [null, 1, null]].sort());
  const own = masked.projects.find((p) => p.key === OWN);
  assert.deepEqual(own?.parts[0].who, [{ personId: null, teamId: TEAM, persons: 2 }]);
  assert.deepEqual(masked.missing.withoutCard, [{ personId: null, teamId: null, persons: 1 }]);
  assert.deepEqual(masked.missing.defaultAvailability, [{ personId: null, teamId: TEAM, persons: 1 }]);
  // Named with the reports.
  assert.deepEqual(full.missing.withoutCard, [{ personId: CLAIRE, teamId: null, persons: 1 }]);
  assert.deepEqual(full.missing.defaultAvailability, [{ personId: BRUNO, teamId: TEAM, persons: 1 }]);
  assert.deepEqual(full.persons.map((p) => [p.firstName, p.ref, p.teamId]), [['Anne', 'MEM-7', TEAM], ['Bruno', 'MEM-8', TEAM], ['Claire', null, null]]);
  assert.deepEqual(masked.teams, [{ id: TEAM, name: 'Infrastructure' }]);
}

/** Deadlines under the mask: who misses days becomes a team, the deadline served first an opaque key. */
function testDeadlinesUnderTheMask() {
  const LONG = 'dddddddd-0000-4000-8000-000000000001';
  const SHORT = 'dddddddd-0000-4000-8000-000000000002'; // foreign
  const lead = (id: string, n: number, effort: number, deadline: string) =>
    project(id, n, { effortIt: effort, deadline, it: { leadId: ANNE, memberIds: [], shares: null } });
  const deadlines: PlanningInput = { ...input, people: [input.people[0]], projects: [lead(LONG, 1, 20, '2026-12-18'), lead(SHORT, 2, 3, '2026-12-25')] };
  const r = computeRoadmap(deadlines, 'open');
  const named = presentRoadmap(r, { ...data, input: deadlines }, { readableProjectIds: new Set([LONG, SHORT]), readsPersons: true });
  const hiddenView = presentRoadmap(r, { ...data, input: deadlines }, { readableProjectIds: new Set([LONG]), readsPersons: false });
  const longNamed = named.projects.find((p) => p.key === LONG);
  assert.deepEqual(longNamed?.deadlineLateBecause, [SHORT], 'the case: SHORT served before LONG');
  assert.deepEqual(longNamed?.deadlineMissing.map((m) => m.who.personId), [ANNE], 'the case: Anne misses days');
  const long = hiddenView.projects.find((p) => p.key === LONG);
  const short = hiddenView.projects.find((p) => p.key !== LONG);
  assert.match(short?.key ?? '', /^hidden-\d+$/);
  assert.deepEqual(long?.deadlineLateBecause, [short?.key], 'late because of the foreign deadline, by its key');
  assert.deepEqual(long?.deadlineMissing, [{ who: { personId: null, teamId: TEAM, persons: 1 }, days: longNamed?.deadlineMissing[0].days }]);
  const text = JSON.stringify(hiddenView);
  for (const secret of [SHORT, ANNE, 'Anne', 'Arzel', 'MEM-7']) assert.ok(!text.includes(secret), `deadlines: no ${secret}`);
}

/** The score beside the rank (none for a hidden project), started, and the business days not counted. */
function testScoreStartedNotCounted() {
  const A = 'eeeeeeee-0000-4000-8000-000000000001'; // read
  const B = 'eeeeeeee-0000-4000-8000-000000000002'; // foreign, business effort only
  const C = 'eeeeeeee-0000-4000-8000-000000000003'; // foreign
  const D = 'eeeeeeee-0000-4000-8000-000000000004'; // on hold: not counted anywhere
  const lead = { leadId: ANNE, memberIds: [], shares: null };
  const scored: PlanningInput = {
    ...input,
    people: [input.people[0]],
    projects: [
      project(A, 1, { status: 'in_progress', score: 43.96, effortIt: 10, effortBusiness: 4, progress: 25, it: lead }),
      project(B, 2, { score: 12, effortIt: null, effortBusiness: 6 }),
      project(C, 3, { score: 30, effortIt: 5, effortBusiness: 2, it: lead }),
      project(D, 4, { status: 'on_hold', effortBusiness: 100, it: lead }),
    ],
  };
  const sData = { ...data, input: scored };
  const r = computeRoadmap(scored, 'open');
  const named = presentRoadmap(r, sData, { readableProjectIds: new Set([A, B, C, D]), readsPersons: true });
  const hiddenView = presentRoadmap(r, sData, { readableProjectIds: new Set([A]), readsPersons: false });

  // 4 days left at 75 % on A, 6 on B (business only, listed out of scope), 2 on C; D on hold is not read.
  assert.equal(named.notCounted.businessDays, 4 * 0.75 + 6 + 2);
  assert.deepEqual(hiddenView.notCounted, named.notCounted, 'the mask changes no number');
  // One decimal: 10 days at 33 % give 6.7, not 6.700000000000001.
  const third: PlanningInput = { ...scored, projects: [project(A, 1, { effortIt: 1, effortBusiness: 10, progress: 33, it: lead })] };
  assert.equal(computeRoadmap(third, 'open').notCounted.businessDays, 6.7);
  const counted = { ...scored, settings: { ...scored.settings, countBusinessEffort: true } };
  assert.equal(presentRoadmap(computeRoadmap(counted, 'open'), { ...data, input: counted }, { readableProjectIds: new Set([A]), readsPersons: false }).notCounted.businessDays, 0);

  const byKey = (resp: PlanningRoadmapResponse, key: string) => resp.projects.find((p) => p.key === key);
  assert.deepEqual([byKey(named, A)?.score, byKey(named, C)?.score], [43.96, 30]);
  assert.deepEqual([byKey(named, A)?.started, byKey(named, C)?.started], [true, false]);
  assert.equal(named.missing.excluded.find((e) => e.project.key === B)?.project.score, 12);
  // Hidden: no score, started kept (its status is shown already).
  const hiddenC = hiddenView.projects.find((p) => p.key !== A);
  assert.match(hiddenC?.key ?? '', /^hidden-\d+$/);
  assert.deepEqual([hiddenC?.score, hiddenC?.started], [null, false]);
  assert.equal(byKey(hiddenView, A)?.score, 43.96);
  assert.deepEqual(hiddenView.missing.excluded.map((e) => [e.code, e.project.score]), [['out_of_scope', null]]);
  assert.ok(hiddenView.onHold.every((p) => p.score === null), 'on hold and hidden: no score');
}

testTotalLoadUnchanged();
testNothingForeignLeaks();
testOneOpaqueKeyPerProject();
testPersonsBecomeTeams();
testDeadlinesUnderTheMask();
testScoreStartedNotCounted();
console.log('portfolio-planning-present.spec: ok');
