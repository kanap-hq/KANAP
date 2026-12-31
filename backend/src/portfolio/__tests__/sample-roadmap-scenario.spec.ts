import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { backendPath } from '../../common/__tests__/backend-root';
import { parseEffortFromLabel } from '../services/request-conversion';
import { DEFAULT_PROJECT_SCHEDULING_MODE } from '../portfolio-project.entity';
import { NO_ROADMAP_IN_FORCE, READ_STATUSES } from '../services/portfolio-planning-reading';
import { PlanningInput, PlanningProject, PlanningSide } from '../services/portfolio-planning-prepare';
import { RoadmapResult, computeRoadmap } from '../services/portfolio-planning-roadmap';

// The sample portfolio (fixtures/fromage-co) tells the roadmap's story whatever the day it is
// loaded: its dates move by whole weeks from the week of the load (scripts/lib/fixture-csv.mjs).
// The input of the calculation is built here as the loader writes it and the roadmap reads it
// (portfolio-story.mjs, the CSV files, the converted cave project), on three simulated days, in
// January, June and December. The loader sets no scheduling mode: every project takes the default,
// "together" (collaborative); the settings are the default ones. AI Cheese Grading is simulated as
// the project it would become: effort from its two time estimations by the rule of the conversion,
// its leads and named people, no progress.

type Row = Record<string, string>;
type Sides = { it: string[]; business: string[] };
type Scored = { name: string; values: Record<string, string> };
type Criterion = { name: string; inverted: boolean; weight: number; values: string[] };
type CsvModule = {
  parseCsv: (content: string) => Row[];
  portfolioWeekShift: (loadDay: string) => number;
  shiftFixtureText: (name: string, content: string, shift: { years: number; weeks: number }) => string;
  shiftIsoDateByWeeks: (value: string, weeks: number) => string | null;
};
type StoryModule = {
  CONTRIBUTORS: Array<{ email: string; team: string | null; availability: number }>;
  PROJECT_TEAMS: Record<string, Sides>;
  REQUEST_TEAMS: Record<string, Sides>;
  PROJECT_SCORES: Scored[];
  PROJECT_DEPENDENCIES: Array<[string, string]>;
  portfolioTeams: (t: (text: string) => string) => Array<{ key: string }>;
};
type SampleModule = {
  CAVE_PROJECT: {
    planned_start: string;
    planned_end: string;
    actual_start: string;
    estimated_effort_it: number;
    estimated_effort_business: number;
    execution_progress: number;
  };
};
type ScoresModule = {
  DEFAULT_CRITERIA: Criterion[];
  DEMAND_SCORES: Scored[];
  demandScore: (criteria: unknown[], values: Record<string, string>) => number;
};

// The spec compiles to CommonJS. require() cannot load these ESM modules, so the import stays
// inside a string and Node loads it.
const importer = new Function('specifier', 'return import(specifier)') as <T>(specifier: string) => Promise<T>;
const load = <T>(...parts: string[]) => importer<T>(pathToFileURL(backendPath(...parts)).href);
const FIXTURES = backendPath('fixtures', 'fromage-co');
const PROJECT_FILES = ['16-portfolio-projects.csv', '16b-portfolio-projects-next.csv'];
const CAVE = 'Cave Climate Digital Twin';
const GRADING = 'AI Cheese Grading';

/** The days the spec loads the portfolio on: a Friday in January, a Thursday in June, a Monday in December. */
const DAYS = ['2027-01-15', '2027-06-10', '2027-12-06'];

/** The starting order: the eight started projects, then the others, each by score. */
const STARTED = ['PRJ-15', 'PRJ-4', 'PRJ-5', 'PRJ-16', 'PRJ-3', 'PRJ-14', 'PRJ-12', 'PRJ-10'];
const NOT_STARTED = ['PRJ-9', 'PRJ-13', 'PRJ-18', 'PRJ-11', 'PRJ-6', 'PRJ-7', 'PRJ-8', 'PRJ-17', 'PRJ-19', 'PRJ-20', 'PRJ-21'];

const SOPHIE = 'sophie.laurent@fromage-co.example';
const MARC = 'marc.petit@fromage-co.example';

interface Fixture {
  csv: CsvModule;
  story: StoryModule;
  sample: SampleModule;
  scores: ScoresModule;
}

async function fixture(): Promise<Fixture> {
  return {
    csv: await load<CsvModule>('scripts', 'lib', 'fixture-csv.mjs'),
    story: await load<StoryModule>('fixtures', 'fromage-co', 'portfolio-story.mjs'),
    sample: await load<SampleModule>('fixtures', 'fromage-co', 'sample-story.mjs'),
    scores: await load<ScoresModule>('fixtures', 'fromage-co', 'demand-scores.mjs'),
  };
}

/** The score the engine stores for these criteria labels (demand-scores.mjs, demandScore). */
function scoreOf(f: Fixture, values: Record<string, string>): number {
  const ids = (name: string) => f.scores.DEFAULT_CRITERIA.findIndex((c) => c.name === name);
  const criteria = f.scores.DEFAULT_CRITERIA.map((c, i) => ({
    id: `c${i}`,
    name: c.name,
    inverted: c.inverted,
    weight: c.weight,
    values: c.values.map((label, position) => ({ id: `c${i}v${position}`, label, position })),
  }));
  const selected: Record<string, string> = {};
  for (const [name, label] of Object.entries(values)) {
    const i = ids(name);
    assert.ok(i >= 0 && f.scores.DEFAULT_CRITERIA[i].values.includes(label), `${name}: ${label}`);
    selected[`c${i}`] = `c${i}v${f.scores.DEFAULT_CRITERIA[i].values.indexOf(label)}`;
  }
  return f.scores.demandScore(criteria, selected);
}

/**
 * The input of the roadmap for a load on `loadDay`, read on `viewedOn` (the day of the load by
 * default); with the simulated request on demand.
 */
function scenario(f: Fixture, loadDay: string, withRequest = false, viewedOn = loadDay): PlanningInput {
  const weeks = f.csv.portfolioWeekShift(loadDay);
  const rows = (name: string) =>
    f.csv.parseCsv(f.csv.shiftFixtureText(name, readFileSync(path.join(FIXTURES, name), 'utf8'), { years: 0, weeks }));
  const date = (value: string) => f.csv.shiftIsoDateByWeeks(value, weeks);
  const teams = (name: string): Sides => f.story.PROJECT_TEAMS[name] ?? { it: [], business: [] };
  const side = (lead: string, members: string[]): PlanningSide => ({ leadId: lead || null, memberIds: members });

  // The references follow the loader: the first file, the converted cave demand, the second file.
  const first = rows('16-portfolio-projects.csv');
  const numbered = [
    ...first.map((row, i) => ({ row, number: i + 1 })),
    ...rows('16b-portfolio-projects-next.csv').map((row, i) => ({ row, number: first.length + 2 + i })),
  ];
  const idByName = new Map(numbered.map(({ row, number }) => [row.name, `PRJ-${number}`]));
  idByName.set(CAVE, `PRJ-${first.length + 1}`);
  const blockers = (name: string) =>
    f.story.PROJECT_DEPENDENCIES.filter(([waiting]) => waiting === name).map(([, blocker]) => idByName.get(blocker) as string);
  const scored = (name: string) => f.story.PROJECT_SCORES.find((s) => s.name === name);
  const base = { mode: DEFAULT_PROJECT_SCHEDULING_MODE, notBefore: null, deadline: null };

  const projects: PlanningProject[] = numbered.map(({ row: r, number }) => ({
    ...base,
    id: `PRJ-${number}`,
    itemNumber: number,
    status: r.status as PlanningProject['status'],
    effortIt: Number(r.estimated_effort_it),
    effortBusiness: Number(r.estimated_effort_business),
    progress: Number(r.execution_progress),
    score: scored(r.name) ? scoreOf(f, (scored(r.name) as Scored).values) : null,
    plannedStart: r.planned_start || null,
    plannedEnd: r.planned_end || null,
    actualStart: r.actual_start || null,
    it: side(r.it_lead_email, teams(r.name).it),
    business: side(r.business_lead_email, teams(r.name).business),
    blockers: blockers(r.name),
    deadline: r.deadline || null,
    notBefore: r.not_before || null,
  }));

  // The cave demand, converted by the loader: its leads, its score, the project's own dates and effort.
  const requests = rows('17-portfolio-requests.csv');
  const demand = (name: string) => {
    const row = requests.find((r) => r.name === name) as Row;
    const scores = (f.scores.DEMAND_SCORES.find((d) => d.name === name) as Scored).values;
    return { row, scores };
  };
  const cave = demand(CAVE);
  const c = f.sample.CAVE_PROJECT;
  projects.push({
    ...base,
    id: idByName.get(CAVE) as string,
    itemNumber: first.length + 1,
    status: 'in_progress',
    effortIt: c.estimated_effort_it,
    effortBusiness: c.estimated_effort_business,
    progress: c.execution_progress,
    score: scoreOf(f, cave.scores),
    plannedStart: date(c.planned_start),
    plannedEnd: date(c.planned_end),
    actualStart: date(c.actual_start),
    it: side(cave.row.it_lead_email, teams(CAVE).it),
    business: side(cave.row.business_lead_email, teams(CAVE).business),
    blockers: blockers(CAVE),
  });

  if (withRequest) {
    const grading = demand(GRADING);
    projects.push({
      ...base,
      id: 'REQ-1',
      itemNumber: numbered.length + 2,
      status: 'planned',
      effortIt: parseEffortFromLabel(grading.scores['Time estimation IT']),
      effortBusiness: parseEffortFromLabel(grading.scores['Time estimation Business']),
      progress: 0,
      score: scoreOf(f, grading.scores),
      plannedStart: null,
      plannedEnd: null,
      actualStart: null,
      it: side(grading.row.it_lead_email, f.story.REQUEST_TEAMS[GRADING].it),
      business: side(grading.row.business_lead_email, f.story.REQUEST_TEAMS[GRADING].business),
      blockers: [],
    });
  }

  // As the roadmap reads them: the open projects; every contributor card and every person named.
  const read = projects.filter((p) => READ_STATUSES.includes(p.status));
  const availability = new Map(f.story.CONTRIBUTORS.map((card) => [card.email, card.availability]));
  const people = new Set(availability.keys());
  for (const p of read) {
    for (const s of [p.it, p.business]) {
      if (s.leadId) people.add(s.leadId);
      s.memberIds.forEach((id) => people.add(id));
    }
  }
  return {
    today: viewedOn,
    people: [...people].map((id) => ({ id, availabilityDaysPerMonth: availability.get(id) ?? null })),
    projects: read,
    settings: NO_ROADMAP_IN_FORCE.settings,
    keptRank: null,
  };
}

const late = (r: RoadmapResult) =>
  r.projects
    .filter((p) => p.againstCurrent.code === 'late')
    .map((p) => ({ project: p.projectId, weeks: p.againstCurrent.weeks, heldBy: p.againstCurrent.personId }));

const get = (r: RoadmapResult, id: string) => {
  const found = r.projects.find((p) => p.projectId === id);
  assert.ok(found, id);
  return found;
};

/** The Monday after a Friday. */
const mondayAfter = (friday: string) => new Date(Date.parse(`${friday}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);

async function theScoresGiveTheOrder(f: Fixture) {
  for (const day of DAYS) {
    const input = scenario(f, day);
    assert.equal(input.projects.length, 19, 'nineteen open projects');
    const unscored = input.projects.filter((p) => p.score == null).map((p) => p.id);
    assert.deepEqual(unscored, [], `${day}: every open project has a score`);
    assert.deepEqual(computeRoadmap(input, 'open').order, [...STARTED, ...NOT_STARTED], day);
    // The simulated request enters above every project not started.
    const withRequest = computeRoadmap(scenario(f, day, true), 'open').order;
    assert.deepEqual(withRequest, [...STARTED, 'REQ-1', ...NOT_STARTED], day);
  }
  const csvProjects = PROJECT_FILES.flatMap((name) => f.csv.parseCsv(readFileSync(path.join(FIXTURES, name), 'utf8')));
  const open = csvProjects.filter((r) => r.status !== 'done' && r.status !== 'cancelled').map((r) => r.name).sort();
  assert.deepEqual(f.story.PROJECT_SCORES.map((s) => s.name).sort(), open, 'a score for every open project of the files');
}

/** The share of the capacity in use, in percent: everyone by four weeks, and each person over the first quarter. */
function occupation(r: RoadmapResult) {
  const capacity = Object.values(r.capacity).reduce((sum, days) => sum + days, 0);
  const periods: number[] = [];
  const quarter: Record<string, number> = Object.fromEntries(Object.keys(r.capacity).map((id) => [id, 0]));
  r.weeks.forEach((week, i) => {
    for (const [person, projects] of Object.entries(week.days)) {
      const days = Object.values(projects).reduce((sum, d) => sum + d, 0);
      const period = Math.floor(i / 4);
      periods[period] = (periods[period] ?? 0) + (days / (capacity * 4)) * 100;
      if (i < 13) quarter[person] += (days / (r.capacity[person] * 13)) * 100;
    }
  });
  return { periods, quarter };
}

async function theLoadLooksLikeARealOne(f: Fixture) {
  for (const day of DAYS) {
    const { periods, quarter } = occupation(computeRoadmap(scenario(f, day), 'open'));
    const shown = `${day}: ${periods.map((p) => Math.round(p)).join(' ')}`;
    assert.ok(periods.slice(0, 3).every((p) => p >= 80 && p <= 90), `the first three months are full: ${shown}`);
    assert.ok(periods.slice(3, 9).every((p) => p >= 65 && p <= 80), `then work is planned for most of the time: ${shown}`);
    // The starts are the calculated ones, so two months can swap places: the load goes down by quarter.
    const quarterly = [6, 9, 12].map((from) => periods.slice(from, from + 3).reduce((sum, p) => sum + p, 0) / 3);
    assert.ok(periods.slice(9).every((p) => p < 65), `then the load goes down: ${shown}`);
    assert.ok(quarterly[1] < quarterly[0] && quarterly[2] < quarterly[1], `a lighter quarter after another: ${shown}`);
    assert.ok(periods[14] > 0, `there is work fifteen months ahead: ${shown}`);
    assert.equal(Object.keys(quarter).length, f.story.CONTRIBUTORS.length, 'every contributor is on the roadmap');
    // Catherine Blanc's one IT project, Digital Cheese Passport, starts in the fourth month: Marc Petit is busy before.
    const idle = Object.entries(quarter).filter(([, p]) => p < 50).map(([person]) => person);
    assert.deepEqual(idle, ['catherine.blanc@fromage-co.example'], `${day}: nobody else is idle ${JSON.stringify(quarter)}`);
    assert.ok(quarter[SOPHIE] >= 95 && quarter[MARC] >= 90, `${day}: Sophie Laurent and Marc Petit are the critical resources`);
  }
}

/** The two ends the story keeps earlier than the version in force: what was promised, against what the teams can do. */
const PROMISED_ENDS = [
  { project: 'PRJ-15', weeks: 3, heldBy: SOPHIE },
  { project: 'PRJ-14', weeks: 5, heldBy: 'lucas.bernard@fromage-co.example' },
];

/**
 * The loader validates the version in force with the default settings, then writes the dates of the
 * files again. So the files hold the dates of that version, but for the two promised ends: the
 * board, the version and a simulation nobody changed say the same.
 */
async function theFilesHoldTheVersionInForce(f: Fixture) {
  const promised = PROMISED_ENDS.map((p) => p.project);
  for (const day of DAYS) {
    const input = scenario(f, day);
    const opened = computeRoadmap(input, 'open');
    const proposed = computeRoadmap(input, 'propose');
    assert.deepEqual(late(opened), PROMISED_ENDS, day);
    for (const p of input.projects) {
      const version = get(proposed, p.id).validation;
      assert.equal(p.plannedStart, version?.plannedStart, `${day}: ${p.id} starts as in the version in force`);
      if (!promised.includes(p.id)) assert.equal(p.plannedEnd, version?.plannedEnd, `${day}: ${p.id} ends as in the version in force`);
      assert.equal(get(opened, p.id).end, get(proposed, p.id).end, `${day}: ${p.id} ends the same on the board and in a simulation`);
    }
  }
}

/** The page simulates with the starts of the projects freed: without the request, the same projects are late. */
async function simulatingTheRequestPushesProjects(f: Fixture) {
  for (const day of DAYS) {
    const opened = late(computeRoadmap(scenario(f, day), 'open')).map((l) => [l.project, l.weeks]);
    const before = late(computeRoadmap(scenario(f, day), 'propose')).map((l) => [l.project, l.weeks]);
    assert.deepEqual(before, opened, `${day}: a simulation without the request moves no end past its planned one`);
    // Marc Petit leads the request, PostgreSQL 13 Retirement and Digital Cheese Passport. Clara Dupont works on
    // the request and on SAP Cheddar Migration, which two other projects wait for.
    const after = late(computeRoadmap(scenario(f, day, true), 'propose')).map((l) => [l.project, l.weeks]);
    assert.deepEqual(after, [...before, ['PRJ-18', 19], ['PRJ-6', 2], ['PRJ-7', 15], ['PRJ-8', 2], ['PRJ-21', 2]], day);
  }
}

async function fourProjectsFollowTheirPredecessor(f: Fixture) {
  for (const day of DAYS) {
    const input = scenario(f, day);
    const r = computeRoadmap(input, 'open');
    // Without the links, in a simulation: on the board the starts in force already hold them.
    const free = computeRoadmap({ ...input, projects: input.projects.map((p) => ({ ...p, blockers: [] })) }, 'propose');
    const waiting = input.projects.filter((p) => p.blockers.length > 0);
    assert.deepEqual(waiting.map((p) => [p.id, p.blockers]), [
      ['PRJ-8', ['PRJ-6']], ['PRJ-9', ['PRJ-12']], ['PRJ-19', ['PRJ-11']], ['PRJ-21', ['PRJ-6']],
    ], day);
    for (const p of waiting) {
      const blockerEnd = get(r, p.blockers[0]).end as string;
      assert.equal(get(r, p.id).firstWork, mondayAfter(blockerEnd), `${day}: ${p.id} starts the week after ${p.blockers[0]} ends`);
    }
    // The people of the two others are busy until then anyway.
    for (const id of ['PRJ-8', 'PRJ-9']) {
      assert.ok((get(free, id).firstWork as string) < (get(r, id).firstWork as string), `${day}: ${id} would start earlier`);
    }
  }
}

async function theLoaderLeavesTheModeToTheDefault() {
  assert.equal(DEFAULT_PROJECT_SCHEDULING_MODE, 'collaborative');
  for (const name of PROJECT_FILES) {
    const header = readFileSync(path.join(FIXTURES, name), 'utf8').split(/\r?\n/)[0].split(';');
    assert.ok(!header.includes('scheduling_mode'), `${name} sets no mode`);
    assert.ok(header.includes('deadline') && header.includes('not_before'), name);
  }
}

async function theDeadlinesAndTheNotBefore(f: Fixture) {
  for (const day of DAYS) {
    const input = scenario(f, day);
    const weeks = f.csv.portfolioWeekShift(day);
    const anchorDay = (value: string) => f.csv.shiftIsoDateByWeeks(value, weeks);
    const dated = input.projects.filter((p) => p.deadline || p.notBefore).map((p) => [p.id, p.deadline, p.notBefore]);
    assert.deepEqual(dated, [
      ['PRJ-5', anchorDay('2027-02-12'), null],
      ['PRJ-13', null, anchorDay('2027-02-22')],
      ['PRJ-15', anchorDay('2026-12-31'), null],
    ], day);
    const r = computeRoadmap(input, 'open');
    // Both deadlines are served first and still do not hold: Sophie Laurent carries both.
    const missed = ['PRJ-5', 'PRJ-15'].map((id) => {
      const p = get(r, id);
      return [id, p.servedFirst, p.deadlineGapWeeks, p.deadlineMissing.map((m) => m.personId).includes(SOPHIE)];
    });
    assert.deepEqual(missed, [['PRJ-5', true, 5, true], ['PRJ-15', true, 2, true]], day);
    // Branch Network Segmentation starts the week of its "not before", later than it could.
    const free = computeRoadmap({ ...input, projects: input.projects.map((p) => ({ ...p, notBefore: null })) }, 'propose');
    assert.equal(get(r, 'PRJ-13').firstWork, anchorDay('2027-02-22'), day);
    assert.ok((get(free, 'PRJ-13').firstWork as string) < (get(r, 'PRJ-13').firstWork as string), `${day}: PRJ-13 would start earlier`);
  }
}

/** One project has nobody but its lead: the roadmap says so, and says it of no other. */
async function oneProjectRestsOnItsLeadAlone(f: Fixture) {
  for (const day of DAYS) {
    const signals = computeRoadmap(scenario(f, day), 'open').signals.filter((s) => s.code === 'lead_only');
    assert.deepEqual(signals.map((s) => s.projectId), ['PRJ-9'], day);
  }
}

async function oneAvailabilityNeverEnteredAndEveryoneElseInATeam(f: Fixture) {
  const atDefault = f.story.CONTRIBUTORS.filter((card) => card.availability === 5);
  assert.deepEqual(atDefault.map((card) => card.email), ['enora.lefloch@fromage-co.example']);
  const withoutTeam = f.story.CONTRIBUTORS.filter((card) => card.team == null);
  assert.deepEqual(withoutTeam.map((card) => card.email), ['enora.lefloch@fromage-co.example']);
  const keys = new Set(f.story.portfolioTeams((text) => text).map((team) => team.key));
  for (const card of f.story.CONTRIBUTORS) assert.ok(card.team == null || keys.has(card.team), card.email);
  assert.ok(f.story.CONTRIBUTORS.some((card) => card.availability > 10), 'some availabilities above 10 days');
  // Every person named on a project or on a request has a contributor card.
  const cards = new Set(f.story.CONTRIBUTORS.map((card) => card.email));
  const input = scenario(f, DAYS[0], true);
  const named = input.people.filter((p) => !cards.has(p.id)).map((p) => p.id);
  assert.deepEqual(named, [], 'everyone named has a card');
  const enora = input.projects.find((p) => p.id === 'PRJ-4') as PlanningProject;
  assert.deepEqual(enora.business.memberIds, ['enora.lefloch@fromage-co.example'], 'Enora works on Zero Trust Fromage');
  // She carries IT work on Cave Climate Digital Twin and Project Fondue: with the default settings (business effort not
  // counted), the roadmap names her availability as never entered, and her alone.
  for (const day of DAYS) {
    const signals = computeRoadmap(scenario(f, day), 'open').signals.filter((s) => s.code === 'default_availability');
    assert.deepEqual(signals.map((s) => s.personId), ['enora.lefloch@fromage-co.example'], day);
  }
}

/** The two time estimations of each project score are the ranges its effort falls in. */
async function theTimeEstimationsFollowTheEffort(f: Fixture) {
  const rows = PROJECT_FILES.flatMap((name) => f.csv.parseCsv(readFileSync(path.join(FIXTURES, name), 'utf8')));
  const inRange = (days: number, label: string) => {
    const open = /^>(\d+)/.exec(label);
    if (open) return days > Number(open[1]);
    const range = /^(\d+)-(\d+)/.exec(label) as RegExpExecArray;
    return days >= Number(range[1]) && days <= Number(range[2]);
  };
  for (const scored of f.story.PROJECT_SCORES) {
    const row = rows.find((r) => r.name === scored.name) as Row;
    assert.ok(inRange(Number(row.estimated_effort_it), scored.values['Time estimation IT']), `${scored.name}: IT`);
    assert.ok(inRange(Number(row.estimated_effort_business), scored.values['Time estimation Business']), `${scored.name}: business`);
  }
}

/**
 * Seen a week after the load, the progress has not moved: every gap grows by a week, and the ends of the
 * version in force, which leave no margin, slip by one. Two projects do not: Branch Network Segmentation
 * waits for its "not before", and SQL Server Consolidation for its people.
 */
async function aWeekAfterTheLoadEveryGapGrowsByAWeek(f: Fixture) {
  for (const day of DAYS) {
    const weekLater = new Date(Date.parse(`${day}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    const r = computeRoadmap(scenario(f, day, false, weekLater), 'open');
    const slipped = [...STARTED, ...NOT_STARTED].filter((id) => !['PRJ-13', 'PRJ-20'].includes(id));
    const gap = (id: string) => (PROMISED_ENDS.find((p) => p.project === id)?.weeks ?? 0) + 1;
    assert.deepEqual(late(r).map((l) => [l.project, l.weeks]), slipped.map((id) => [id, gap(id)]), day);
    assert.deepEqual(['PRJ-5', 'PRJ-15'].map((id) => get(r, id).deadlineGapWeeks), [6, 3], day);
  }
}

async function main() {
  const f = await fixture();
  await theScoresGiveTheOrder(f);
  await theLoadLooksLikeARealOne(f);
  await theFilesHoldTheVersionInForce(f);
  await simulatingTheRequestPushesProjects(f);
  await fourProjectsFollowTheirPredecessor(f);
  await theLoaderLeavesTheModeToTheDefault();
  await theDeadlinesAndTheNotBefore(f);
  await theTimeEstimationsFollowTheEffort(f);
  await oneProjectRestsOnItsLeadAlone(f);
  await aWeekAfterTheLoadEveryGapGrowsByAWeek(f);
  await oneAvailabilityNeverEnteredAndEveryoneElseInATeam(f);
  console.log('sample-roadmap-scenario.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
