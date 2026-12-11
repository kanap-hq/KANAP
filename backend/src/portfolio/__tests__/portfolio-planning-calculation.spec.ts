import * as assert from 'node:assert/strict';
import { PLANNING_HORIZON_WEEKS, PlanningItem, planPortfolio, weekFriday, weekIndex, weekMonday } from '../services/portfolio-planning-calculation';

// The core of the roadmap calculation, on the rules the reference engine does
// not cover. Every expected number below is worked out by hand in the comment
// beside it. Capacities are in days per week.

const plan = (items: PlanningItem[], cap: Record<string, number>, today = '2026-12-07', k = 1, allowPause = true, stalled?: string[]) =>
  planPortfolio(items, k, false, cap, today, { allowPause, stalled });

function theCrumbIsUnderATenthOfADay() {
  // 4.1 days at 2 a week: 0.1 day is left after week 1, a tenth, not less: a third week.
  assert.equal(plan([{ id: 'A', it: { X: 4.1 } }], { X: 2 }).projects.A.endWeek, 2);
  // 4.09 days: 0.09 left, finished in week 1.
  assert.equal(plan([{ id: 'A', it: { X: 4.09 } }], { X: 2 }).projects.A.endWeek, 1);
}

function weekZeroIsTheMondayOfTheGivenDay() {
  // Week 0 runs from Monday 7 to Sunday 13 December 2026, whatever the given day.
  for (const today of ['2026-12-07', '2026-12-09', '2026-12-13']) {
    assert.equal(weekMonday(0, today), '2026-12-07', today);
    assert.equal(weekFriday(0, today), '2026-12-11', today);
    assert.equal(weekIndex('2026-12-14', today), 1, today);
    // A starts no earlier than Monday 14: week 1, also on a Wednesday or a Sunday.
    const r = plan([{ id: 'A', it: { X: 2 }, notBefore: '2026-12-14' }], { X: 2 }, today);
    assert.equal(r.projects.A.startWeek, 1, today);
    assert.equal(r.projects.A.endWeek, 1, today);
  }
}

function aDeadlineHoldsWhenTheLastFridayIsNotAfterIt() {
  // 4 days at 2 days a week: weeks 0 and 1, so the work ends on Friday 18 December.
  const gap = (deadline: string) => plan([{ id: 'A', it: { X: 4 }, deadline }], { X: 2 }).projects.A;
  // Friday 18: holds.
  assert.equal(gap('2026-12-18').deadlineGapWeeks, 0);
  assert.equal(gap('2026-12-18').servedFirst, false);
  // Thursday 17: its own week is excluded, the last week allowed is week 0: missed by one week,
  // served first, and 2 days of X fall after it.
  const thursday = gap('2026-12-17');
  assert.equal(thursday.deadlineWeek, 0);
  assert.equal(thursday.deadlineGapWeeks, 1);
  assert.equal(thursday.servedFirst, true);
  assert.deepEqual(thursday.missing, [{ personId: 'X', days: 2 }]);
  // Every person with days after the deadline is named. A (X 4, Y 4; X 2 a week, Y 1) goes at
  // Y's pace, 2 days a week: weeks 0 to 3. Due Thursday 17 December, only week 0 is allowed:
  // 1 day each in week 0, then 3 of X's and 3 of Y's days after it (equal: name order).
  const two = plan([{ id: 'A', it: { X: 4, Y: 4 }, deadline: '2026-12-17' }], { X: 2, Y: 1 }).projects.A;
  assert.deepEqual(two.missing, [
    { personId: 'X', days: 3 },
    { personId: 'Y', days: 3 },
  ]);
  // Monday 21: week 2 is excluded, week 1 is allowed: holds.
  assert.equal(gap('2026-12-21').deadlineWeek, 1);
  assert.equal(gap('2026-12-21').deadlineGapWeeks, 0);
}

function twoDeadlinesServedFirstGoByDateThenRank() {
  // One at a time on X (2 days a week). A (rank 1) is due Monday 28 December, B Friday 25:
  // both allow week 2 at the latest. At their rank A is 0-2 and B 3-5: B misses; alone it
  // holds (0-2), so it goes first; then A is 3-5 and misses; alone it holds too. Both hold
  // alone: the nearer date wins, B before A. A misses by 3 weeks because of B.
  const r = plan(
    [
      { id: 'A', it: { X: 6 }, deadline: '2026-12-28' },
      { id: 'B', it: { X: 6 }, deadline: '2026-12-25' },
    ],
    { X: 2 },
  );
  assert.deepEqual([r.projects.B.startWeek, r.projects.B.endWeek, r.projects.B.deadlineGapWeeks], [0, 2, 0]);
  assert.deepEqual([r.projects.A.startWeek, r.projects.A.endWeek, r.projects.A.deadlineGapWeeks], [3, 5, 3]);
  assert.deepEqual(r.projects.A.lateBecause, ['B']);
  assert.deepEqual(r.projects.A.missing, []);
}

function blockersThatNeverFinishAndBlockersWithoutWork() {
  // A has no work in scope: it holds nothing back, B starts at once.
  // C waits for H, a project on hold that is not computed: C is not scheduled.
  const r = plan(
    [
      { id: 'A', it: {} },
      { id: 'B', it: { X: 2 }, after: ['A'] },
      { id: 'C', it: { X: 2 }, after: ['H'] },
    ],
    { X: 2 },
    '2026-12-07',
    1,
    true,
    ['H'],
  );
  assert.equal(r.projects.B.startWeek, 0);
  assert.equal(r.projects.B.endWeek, 0);
  assert.deepEqual(r.projects.C.reason, { code: 'blocked', blockers: ['H'] });
  assert.equal(r.projects.C.startWeek, null);
  assert.equal(r.weeks, 1);
}

function theTightestPersonHoldsTheDateOfACollaborativeProject() {
  // X carries a quarter of A (2 of 8 days), Y three quarters. X's 2 days allow 8 days a week,
  // Y's 2 days allow 2.67: Y sets the pace every week and holds the date.
  const r = plan([{ id: 'A', it: { X: 2, Y: 6 } }], { X: 2, Y: 2 });
  assert.deepEqual(r.projects.A.heldBy, ['Y']);
  assert.equal(r.projects.A.endWeek, 2);
  // Even split, equal capacities, nothing else: a tie every week, counted for both, equal
  // loads (4 days at 2 a week each): the first in name order holds the date.
  const tie = plan([{ id: 'A', it: { Y: 4, X: 4 } }], { X: 2, Y: 2 });
  assert.deepEqual(tie.projects.A.heldBy, ['X']);
  // The same tie, but Y also carries B (10 days, waiting for her place): Y has 14 days for 2 a
  // week, X 4 days. Equal weeks (2 each), Y is the more loaded: Y holds the date.
  const loaded = plan([{ id: 'A', it: { Y: 4, X: 4 } }, { id: 'B', it: { Y: 10 } }], { X: 2, Y: 2 });
  assert.deepEqual(loaded.projects.A.heldBy, ['Y']);
  // Two at once. A (Y 4) and B (X 10, Y 10). B's tightest is Y: a third of 2 days, 0.67, for
  // half of B, so 1.33 days of B a week, X allowing 4; A takes 1.33 a week, weeks 0 to 2. B has
  // 4 days done, then 16 days at 4 a week, X and Y tied, weeks 3 to 6. Y: 3 + 4 weeks, X: 4.
  const both = plan([{ id: 'A', it: { Y: 4 } }, { id: 'B', it: { X: 10, Y: 10 } }], { X: 2, Y: 2 }, '2026-12-07', 2);
  assert.deepEqual([both.projects.B.endWeek, both.projects.B.heldBy], [6, ['Y']]);
}

function idleCapacityCountsOnlyWhileWorkWaitsForAPlace() {
  // One project at a time. P1 (X 2, Y 8) goes at Y's pace, 2.5 days a week, 0.5 of them X's:
  // weeks 0 to 3. P2's parts are free to start but have no place: X's 1.5 free days count,
  // four weeks: 6. Y is fully used.
  const r = plan(
    [
      { id: 'P1', it: { X: 2, Y: 8 } },
      { id: 'P2', it: { X: 4, Y: 2 }, mode: 'independent' },
    ],
    { X: 2, Y: 2 },
  );
  assert.ok(Math.abs(r.idleTotal - 6) < 1e-9, String(r.idleTotal));
  assert.ok(Math.abs(r.idle[0].X - 1.5) < 1e-9);
  assert.equal(r.idle[0].Y, undefined);
  const x = r.projects.P2.parts.find((p) => p.persons[0] === 'X');
  assert.equal(x?.waitWeeks, 4);
  assert.deepEqual(x?.waitHolders, [{ projectId: 'P1', personId: 'X', weeks: 4 }]);
  // A dependency is not a lack of place: B waits for A while Y stays free, nothing counts.
  const chain = plan(
    [
      { id: 'A', it: { X: 4 } },
      { id: 'B', it: { Y: 2 }, after: ['A'] },
    ],
    { X: 2, Y: 2 },
    '2026-12-07',
    2,
  );
  assert.equal(chain.idleTotal, 0);
}

function aPartWaitsUntilItsFirstWeekOfWork() {
  // Two at once on X (2 days a week). C (rank 1, 2 days) not before Monday 14 December (week 1);
  // B (rank 2, 2 days); A (rank 3, 4 days) due Friday 18 December (week 1). At its rank A misses
  // it (week 1 goes to C and B); alone it holds: served first. Week 0: A and B hold X, A takes all
  // 2 days, B none. Week 1: A and C hold X (A first, C better ranked), A takes all; B has no place.
  // Week 2: C two thirds (1.33), B one third (0.67). Week 3: C its last 0.67, B the rest (1.33).
  // B starts in week 0 (a place), works from week 2: its week 1 is a wait, behind A and C, not
  // an interruption. C starts in week 1, works from week 2.
  const r = plan(
    [
      { id: 'C', it: { X: 2 }, notBefore: '2026-12-14' },
      { id: 'B', it: { X: 2 } },
      { id: 'A', it: { X: 4 }, deadline: '2026-12-18' },
    ],
    { X: 2 },
    '2026-12-07',
    2,
  );
  const b = r.projects.B;
  assert.deepEqual([b.startWeek, b.firstWorkWeek, b.endWeek], [0, 2, 3]);
  assert.deepEqual([b.parts[0].waitWeeks, b.parts[0].pausedWeeks], [1, 0]);
  assert.deepEqual(b.parts[0].waitHolders, [
    { projectId: 'A', personId: 'X', weeks: 1 },
    { projectId: 'C', personId: 'X', weeks: 1 },
  ]);
  assert.deepEqual([r.projects.C.startWeek, r.projects.C.firstWorkWeek, r.projects.C.endWeek], [1, 2, 3]);
  assert.equal(r.projects.A.servedFirst, true);
}

function anInterruptionNamesWhatTookThePlace() {
  // Pause allowed, one at a time: P2's X part starts in week 0; P1 may start in week 2 and,
  // better ranked, takes X back that week: P2 is interrupted one week, by P1.
  const r = plan(
    [
      { id: 'P1', it: { X: 2 }, notBefore: '2026-12-21' },
      { id: 'P2', it: { X: 8, Y: 2 }, mode: 'independent' },
    ],
    { X: 2, Y: 2 },
  );
  const x = r.projects.P2.parts.find((p) => p.persons[0] === 'X');
  assert.equal(x?.pausedWeeks, 1);
  assert.equal(x?.waitWeeks, 0);
  assert.deepEqual(x?.pauseHolders, [{ projectId: 'P1', personId: 'X', weeks: 1 }]);
  assert.equal(r.projects.P2.endWeek, 4);
  // The weekly load: X works 2 days on P1 in week 2.
  assert.deepEqual(r.load[2].X, { P1: 2 });
}

function theCalculationAlwaysFinishes() {
  assert.equal(PLANNING_HORIZON_WEEKS, 520);
  // 0.1 day a month, the smallest availability, is 1.2/52 = 0.023 day a week: 40 days would
  // take 1,733 weeks. Computed up to the horizon, end unknown. Due Friday 18 December (week 1),
  // it is served first; after week 1 fall 40 - 2 x 1.2/52 = 39.954 of X's days.
  const slow = plan([{ id: 'A', it: { X: 40 }, deadline: '2026-12-18' }], { X: 1.2 / 52 });
  assert.deepEqual([slow.projects.A.startWeek, slow.projects.A.endWeek, slow.projects.A.reason], [0, null, { code: 'beyond_horizon' }]);
  assert.equal(slow.weeks, 520);
  assert.equal(slow.projects.A.servedFirst, true);
  assert.equal(slow.projects.A.missing[0].personId, 'X');
  assert.ok(Math.abs(slow.projects.A.missing[0].days - (40 - 2.4 / 52)) < 1e-6, String(slow.projects.A.missing[0].days));
  // Not before 2206: no place, no start, end unknown; B is week 0 and no empty week follows.
  // C waits for A: beyond the horizon too, and it names A.
  const far = plan([{ id: 'A', it: { X: 2 }, notBefore: '2206-03-01' }, { id: 'B', it: { X: 2 } }, { id: 'C', it: { X: 2 }, after: ['A'] }], { X: 2 });
  assert.deepEqual(far.projects.C.reason, { code: 'beyond_horizon', blockers: ['A'] });
  assert.deepEqual([far.projects.A.startWeek, far.projects.A.endWeek, far.projects.A.reason], [null, null, { code: 'beyond_horizon' }]);
  assert.deepEqual([far.projects.B.endWeek, far.weeks], [0, 1]);
  // A capacity of 1.2e-6 day a week advances by less than the rounding: end unknown, at once.
  const tiny = plan([{ id: 'A', it: { X: 5 } }], { X: 1.2e-6 });
  assert.deepEqual([tiny.projects.A.endWeek, tiny.projects.A.reason], [null, { code: 'beyond_horizon' }]);
  // Projects led at once: 1 to 3, anything else counts as 2. Two projects of 2 days on X
  // (2 a week) then share week 0 and 1 (two thirds, one third, then the rest): both at once.
  for (const k of [0, 4, 1.5, NaN]) {
    const r = plan([{ id: 'A', it: { X: 2 } }, { id: 'B', it: { X: 2 } }], { X: 2 }, '2026-12-07', k);
    assert.equal(r.maxFront, 2, String(k));
  }
}

weekZeroIsTheMondayOfTheGivenDay();
theCrumbIsUnderATenthOfADay();
theCalculationAlwaysFinishes();
aDeadlineHoldsWhenTheLastFridayIsNotAfterIt();
twoDeadlinesServedFirstGoByDateThenRank();
blockersThatNeverFinishAndBlockersWithoutWork();
theTightestPersonHoldsTheDateOfACollaborativeProject();
idleCapacityCountsOnlyWhileWorkWaitsForAPlace();
aPartWaitsUntilItsFirstWeekOfWork();
anInterruptionNamesWhatTookThePlace();
console.log('portfolio-planning-calculation.spec: ok');
