import * as assert from 'node:assert/strict';
import { PlanningInput, PlanningProject, PlanningProjectStatus } from '../services/portfolio-planning-prepare';
import { computeRoadmap } from '../services/portfolio-planning-roadmap';

// The roadmap calculation under load: 200 projects, 60 persons, 40 deadlines,
// drawn from a fixed seed (with persons without availability, dependencies
// and loops). It must finish, and nobody may exceed her capacity.

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function portfolio(seed: number, nProjects: number, nPeople: number, nDeadlines: number): PlanningInput {
  const R = rng(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(R() * xs.length)];
  const day = (week: number) => new Date(Date.parse('2026-12-07T00:00:00Z') + Math.floor(week * 7) * 86_400_000).toISOString().slice(0, 10);
  const people = Array.from({ length: nPeople }, (_, i) => ({
    id: `W${i}`,
    firstName: `First${i}`,
    lastName: `Last${i}`,
    availabilityDaysPerMonth: R() < 0.05 ? null : pick([3, 5, 8, 10, 13, 15]),
  }));
  const ids = people.map((p) => p.id);
  const team = (n: number) => Array.from({ length: n }, () => pick(ids));
  const statuses: PlanningProjectStatus[] = ['waiting_list', 'planned', 'planned', 'in_progress', 'in_testing', 'on_hold'];
  const deadlines = new Set<number>();
  while (deadlines.size < nDeadlines) deadlines.add(Math.floor(R() * nProjects));
  const projects: PlanningProject[] = Array.from({ length: nProjects }, (_, i) => {
    const status = pick(statuses);
    const started = status === 'in_progress' || status === 'in_testing';
    const blockers = R() < 0.1 && i > 0 ? [`P${Math.floor(R() * nProjects)}`] : [];
    return {
      id: `P${i}`,
      itemNumber: i + 1,
      status,
      effortIt: 5 + Math.floor(R() * 56),
      effortBusiness: Math.floor(R() * 21),
      progress: started ? Math.floor(R() * 60) : 0,
      score: R() < 0.2 ? null : Math.round(R() * 1000) / 10,
      plannedStart: R() < 0.2 ? null : day(-10 + R() * 40),
      plannedEnd: null,
      actualStart: null,
      mode: R() < 0.3 ? 'independent' : 'collaborative',
      it: { leadId: pick(ids), memberIds: team(Math.floor(R() * 4)) },
      business: { leadId: R() < 0.8 ? pick(ids) : null, memberIds: team(Math.floor(R() * 3)) },
      blockers,
      notBefore: R() < 0.15 ? day(R() * 20) : null,
      deadline: deadlines.has(i) ? day(2 + R() * 38) : null,
    };
  });
  return {
    today: '2026-12-07',
    people,
    projects,
    settings: { maxParallel: 2, allowPause: true, countBusinessEffort: true },
    keptRank: null,
  };
}

const input = portfolio(20261211, 200, 60, 40);
const started = Date.now();
const r = computeRoadmap(input, 'propose');
const ms = Date.now() - started;

assert.equal(input.projects.filter((p) => p.deadline).length, 40);
assert.ok(r.projects.length > 150, `${r.projects.length} projects computed`);
assert.ok(r.projects.some((p) => p.reason?.code === 'no_availability'), 'persons without availability are drawn');
assert.ok(r.projects.filter((p) => p.end).length > 100, 'most projects get an end');
// A person never exceeds her capacity, give or take the crumb (under a tenth of a day per part).
for (const week of r.weeks) {
  for (const [personId, days] of Object.entries(week.days)) {
    const total = Object.values(days).reduce((a, b) => a + b, 0);
    assert.ok(total <= (r.capacity[personId] ?? 0) + 0.1 * input.settings.maxParallel + 1e-6, `${week.monday} ${personId}: ${total}`);
  }
}
// Wide bound: the measure is printed for the record.
assert.ok(ms < 60_000, `${ms} ms`);

// Validate, then reopen at once: no gap, deadlines served first included (the small
// hand cases cannot reach the parts that hold a place a week without work).
const validated = input.projects.map((p) => {
  const v = r.projects.find((x) => x.projectId === p.id)?.validation;
  return v ? { ...p, plannedStart: v.plannedStart, plannedEnd: v.plannedEnd ?? p.plannedEnd } : p;
});
const reopenedAt = Date.now();
const reopened = computeRoadmap({ ...input, projects: validated, keptRank: r.order }, 'open');
const msOpen = Date.now() - reopenedAt;
assert.deepEqual(reopened.order, r.order);
for (const p of r.projects) {
  const again = reopened.projects.find((x) => x.projectId === p.projectId)!;
  assert.deepEqual([again.start, again.end, again.partialEnd], [p.start, p.end, p.partialEnd], p.projectId);
  if (p.end) assert.deepEqual(again.againstCurrent, { code: 'holds', weeks: 0, personId: null }, p.projectId);
}
console.log(`portfolio-planning-load.spec: ok (${r.projects.length} projects, ${r.weeks.length} weeks, proposed in ${ms} ms, reopened in ${msOpen} ms)`);
