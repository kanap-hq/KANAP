import * as assert from 'node:assert/strict';
import { PlanningInput, PlanningProject, PlanningProjectStatus, isStarted } from '../services/portfolio-planning-prepare';
import { RoadmapResult, computeRoadmap } from '../services/portfolio-planning-roadmap';

// The roadmap calculation under load: 200 projects, 60 persons, 40 deadlines,
// drawn from a fixed seed (with persons without availability, dependencies
// and loops). It must finish, and nobody may exceed her capacity. Then 400
// smaller portfolios, all settings mixed: validate, then reopen at once, twice, shows
// no gap.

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

/** The paths where two results differ, every field compared. */
function differences(a: unknown, b: unknown, path = ''): string[] {
  if (a === b) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    return [...keys].flatMap((key) => differences((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`));
  }
  return [`${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`];
}

/** What validating writes (dates, rank, parts served first), on the input it came from. */
function validated(result: RoadmapResult, from: PlanningInput): PlanningInput {
  const projects = from.projects.map((p) => {
    const v = result.projects.find((x) => x.projectId === p.id)?.validation;
    return v ? { ...p, plannedStart: v.plannedStart, plannedEnd: v.plannedEnd ?? p.plannedEnd } : p;
  });
  return { ...from, projects, keptRank: result.order, servedFirstInForce: result.validation.servedFirst };
}

/**
 * Propose, validate, reopen: every field returned is the same, but the comparison with the end
 * in force, which now holds; validate and reopen again: every field is the same.
 */
function reopenGaps(proposal: RoadmapResult, from: PlanningInput): string[] {
  const first = validated(proposal, from);
  const once = computeRoadmap(first, 'open');
  // Not compared on the first reopening: dates now written (noDates), waits and idle capacity before a start in force, and a cause judged from the start in force.
  const forget = (x: RoadmapResult) => ({
    ...x,
    launch: null,
    idleTotal: null,
    weeks: x.weeks.map((w) => ({ ...w, idle: null })),
    projects: x.projects.map((p) => ({
      ...p,
      noDates: null,
      againstCurrent: null,
      deadlineMissing: null,
      parts: p.parts.map((part) => ({ ...part, waitWeeks: null, waitHolders: null })),
    })),
  });
  const gaps = differences(forget(proposal), forget(once));
  for (const p of once.projects) {
    if (p.end) assert.deepEqual(p.againstCurrent, { code: 'holds', weeks: 0, personId: null }, p.projectId);
  }
  const twice = computeRoadmap(validated(once, first), 'open');
  return [...gaps, ...differences(once, twice).map((d) => `again ${d}`)];
}

/** Opening without parts served first in force is the calculation where each start in force is a "not before". */
function pureGaps(from: PlanningInput): string[] {
  const open = computeRoadmap(from, 'open');
  const projects = from.projects.map((p) => {
    if (isStarted(p) || !p.plannedStart) return p;
    return { ...p, notBefore: p.notBefore && p.notBefore > p.plannedStart ? p.notBefore : p.plannedStart };
  });
  const pure = computeRoadmap({ ...from, projects }, 'propose');
  // Not compared: the wait for a place before a start in force, counted on opening only.
  const forget = (x: RoadmapResult) => ({
    ...x,
    launch: null,
    projects: x.projects.map((p) => ({ ...p, parts: p.parts.map((part) => ({ ...part, waitWeeks: null, waitHolders: null })) })),
  });
  return differences(forget(open), forget(pure));
}

const reopenedAt = Date.now();
const loadGaps = reopenGaps(r, input);
const msOpen = Date.now() - reopenedAt;
const loadPure = pureGaps(input);

/** A small portfolio with every setting and constraint mixed: deadlines, dependencies, loops, modes, starts in force. */
function mixed(seed: number): PlanningInput {
  const R = rng(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(R() * xs.length)];
  const today = pick(['2026-12-07', '2026-12-09', '2026-12-13', '2026-12-30', '2027-03-28']);
  const day = (week: number) => new Date(Date.parse(`${today}T00:00:00Z`) + Math.floor(week * 7) * 86_400_000).toISOString().slice(0, 10);
  const people = Array.from({ length: 2 + Math.floor(R() * 7) }, (_, i) => ({
    id: `W${i}`,
    firstName: `First${i}`,
    lastName: `Last${i}`,
    availabilityDaysPerMonth: pick([null, 3, 5, 5, 8, 10, 13, 15, 20]),
  }));
  const ids = people.map((p) => p.id);
  const team = (n: number) => Array.from({ length: n }, () => pick(ids));
  const n = 2 + Math.floor(R() * 13);
  const statuses: PlanningProjectStatus[] = ['waiting_list', 'planned', 'planned', 'planned', 'in_progress', 'in_testing', 'on_hold'];
  const projects: PlanningProject[] = Array.from({ length: n }, (_, i) => {
    const status = pick(statuses);
    const started = status === 'in_progress' || status === 'in_testing';
    const plannedStart = R() < 0.3 ? null : day(-6 + R() * 26);
    return {
      id: `P${i}`,
      itemNumber: i + 1,
      status,
      effortIt: 2 + Math.floor(R() * 30),
      effortBusiness: Math.floor(R() * 12),
      progress: started ? pick([0, 10, 40, 80]) : 0,
      score: R() < 0.3 ? null : Math.round(R() * 100),
      plannedStart,
      plannedEnd: plannedStart && R() < 0.7 ? day(4 + R() * 30) : null,
      actualStart: null,
      mode: R() < 0.35 ? 'independent' : 'collaborative',
      it: { leadId: pick(ids), memberIds: team(Math.floor(R() * 3)) },
      business: { leadId: R() < 0.7 ? pick(ids) : null, memberIds: team(Math.floor(R() * 3)) },
      blockers: R() < 0.25 ? [`P${Math.floor(R() * n)}`] : [],
      notBefore: R() < 0.15 ? day(R() * 16) : null,
      deadline: R() < 0.35 ? day(1 + R() * 24) : null,
    };
  });
  return {
    today,
    people,
    projects,
    settings: { maxParallel: pick([1, 2, 2, 3]), allowPause: R() < 0.6, countBusinessEffort: R() < 0.5 },
    keptRank: null,
  };
}

let reopenCount = 0;
let pureCount = 0;
let smallest: { seed: number; size: number; gaps: string[] } | null = null;
let servedFirst = 0;
let startBeforeWork = 0;
for (let seed = 1; seed <= 400; seed++) {
  const from = mixed(seed);
  const proposal = computeRoadmap(from, 'propose');
  servedFirst += proposal.projects.filter((p) => p.servedFirst).length;
  // Projects holding a place before their first week of work: the case the definition of the start settles.
  const firstWork: Record<string, string> = {};
  for (const w of proposal.weeks) {
    for (const days of Object.values(w.days)) for (const id of Object.keys(days)) if (!firstWork[id] || w.monday < firstWork[id]) firstWork[id] = w.monday;
  }
  startBeforeWork += proposal.projects.filter((p) => p.start && firstWork[p.projectId] && p.start < firstWork[p.projectId]).length;
  const gaps = reopenGaps(proposal, from);
  const pure = pureGaps(from);
  reopenCount += gaps.length;
  pureCount += pure.length;
  const all = [...gaps, ...pure.map((d) => `pure ${d}`)];
  if (all.length && (!smallest || from.projects.length < smallest.size)) smallest = { seed, size: from.projects.length, gaps: all };
}
console.log(
  `reopen: load case ${loadGaps.length} gaps, pure ${loadPure.length}; 400 portfolios: reopen ${reopenCount} gaps, pure ${pureCount}; ` +
    `${servedFirst} projects served first, ${startBeforeWork} holding a place before their first week of work`,
);
if (smallest) console.log(`smallest: seed ${smallest.seed}, ${smallest.size} projects: ${smallest.gaps.slice(0, 12).join('; ')}`);
if (loadGaps.length) console.log(`load case: ${loadGaps.slice(0, 5).join('; ')}`);
// The properties reach the case they are about: projects holding a place a week without work.
assert.ok(startBeforeWork > 0);
assert.deepEqual([loadGaps, loadPure], [[], []]);
assert.deepEqual([reopenCount, pureCount], [0, 0]);
console.log(`portfolio-planning-load.spec: ok (${r.projects.length} projects, ${r.weeks.length} weeks, proposed in ${ms} ms, reopened twice in ${msOpen} ms)`);
