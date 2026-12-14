// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { PortfolioTimeCostsService, type TimeCosts } from '../portfolio-time-costs.service';
import { PortfolioCriteriaService } from '../portfolio-criteria.service';
import { inTenant } from './cost-rates.fixtures';

// The cost of the time of a project and of a request, on a real database, every figure set by hand.
//
// Rates: Internal 500, External 800. Alice (Internal) has her own 600, Bob (External) takes 800,
// Carol (Internal) has her own 0 (her days are counted, not valued), Dan has no contributor card
// (his rate row of 999 values nothing). Today is 2026-10-01; the project is planned from
// 2026-01-01 to 2027-04-02. The estimate spreads over the planned dates: 365 days in 2026, 92 in
// 2027 (457), so 365/457 and 92/457 of it. The remaining work spreads from today to the end: 92
// days in 2026, 92 in 2027, half on each year. Estimate: IT 40 days shared 50/25/25 by Alice, Bob
// and Carol (20, 10, 10), business 10 days of which Dan holds 60 % (6) and nobody 40 % (4).
// Progress 25 %: the remaining work is the larger of 75 % of the estimate and what the logged time
// has not used of it (P45): Alice max(15, 20 - 3.5) = 16.5 d, Bob max(7.5, 8.5) = 8.5 d, Carol
// max(7.5, 9) = 9 d, Dan max(4.5, 5.5) = 5.5 d, nobody max(3, 4 - 1) = 3 d.
//
// Logged: Alice 16 h on the project in 2025 (2 d) and 12 h on a task in 2026 (1.5 d), Bob 12 h on a
// task in 2026 (1.5 d), Carol 8 h (1 d), Dan 4 h (0.5 d) and 8 h without a person (1 d) in 2026.
//
//            estimate 2026 / 2027 (days x 365/457, x 92/457)     actual 2025 / 2026      at completion 2025 / 2026 / 2027
// Alice      20 d: 15.97 d x 600 = 9 584 / 4.03 d x 600 = 2 416   2 d = 1 200 / 1.5 d = 900   1 200 / 900 + 8.25 x 600 = 5 850 / 4 950
// Bob        10 d: 7.99 d x 800 = 6 389 / 2.01 d x 800 = 1 611    - / 1.5 d = 1 200            - / 1 200 + 4.25 x 800 = 4 600 / 3 400
// Carol      10 d: 7.99 d / 2.01 d (unvalued)                     - / 1 d (unvalued)           - / 5.5 d / 4.5 d (unvalued)
// Dan         6 d: 4.79 d / 1.21 d (unvalued)                     - / 0.5 d (unvalued)         - / 3.25 d / 2.75 d (unvalued)
// nobody      4 d: 3.19 d / 0.81 d (unvalued)                     - / 1 d (unvalued)           - / 2.5 d / 1.5 d (unvalued)
// Alice: 12 000 x 365/457 = 9 584.25 and 12 000 x 92/457 = 2 415.75; Bob: 8 000 x 365/457 = 6 389.50
// and 8 000 x 92/457 = 1 610.50, each rounded to whole units (exactly 6 389.4967 and 1 610.5033).
//
// The reader of the costs receives the same amounts by contract type, and nothing that names a
// person or holds a rate: checked on the whole answer.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const TODAY = '2026-10-01';

type Seeded = {
  tenantId: string;
  internal: string;
  external: string;
  project: string;
  request: string;
  emptyRequest: string;
  people: Record<'alice' | 'bob' | 'carol' | 'dan', { user: string; contributor: string | null }>;
};

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return row.id as string;
}

async function seedProject(tenantId: string): Promise<Seeded> {
  return seed(tenantId, async (runner) => {
    const internal = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 0, true) RETURNING id`, [tenantId]);
    const external = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'External', 1, true) RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, employment_type_id, daily_rate) VALUES ($1, $2, 500), ($1, $3, 800)`, [tenantId, internal, external]);

    const person = async (first: string, last: string, number: number | null, type: string | null, rate: number | null) => {
      const user = (await seedPerson(runner, tenantId, { first, last }, { tasks: 'reader' })).id;
      const contributor = number == null ? null : await one(
        runner,
        `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, employment_type_id) VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenantId, user, number, type],
      );
      if (rate != null) await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, user_id, daily_rate) VALUES ($1, $2, $3)`, [tenantId, user, rate]);
      return { user, contributor };
    };
    const people = {
      alice: await person('Alice', 'Martin', 1, internal, 600),
      bob: await person('Bob', 'Durand', 2, external, null),
      carol: await person('Carol', 'Petit', 3, internal, 0),
      dan: await person('Dan', 'Moreau', null, null, 999),
    };

    const project = await one(
      runner,
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, planned_start, planned_end, estimated_effort_it, estimated_effort_business,
                                       execution_progress, it_effort_allocation_mode, business_effort_allocation_mode)
       VALUES ($1, 1, 'Costed project', '2026-01-01', '2027-04-02', 40, 10, 25, 'manual', 'manual') RETURNING id`,
      [tenantId],
    );
    for (const [user, type, pct] of [[people.alice.user, 'it', 50], [people.bob.user, 'it', 25], [people.carol.user, 'it', 25], [people.dan.user, 'business', 60]] as const) {
      await runner.query(
        `INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct) VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, project, user, type, pct],
      );
    }
    const task = await one(
      runner,
      `INSERT INTO tasks (tenant_id, item_number, title, related_object_type, related_object_id) VALUES ($1, 1, 'Costed task', 'project', $2) RETURNING id`,
      [tenantId, project],
    );
    const projectHours: Array<[string | null, number, string]> = [
      [people.alice.user, 16, '2025-11-15T10:00:00Z'],
      [people.carol.user, 8, '2026-02-01T10:00:00Z'],
      [people.dan.user, 4, '2026-02-02T10:00:00Z'],
      [null, 8, '2026-02-03T10:00:00Z'],
    ];
    for (const [user, hours, at] of projectHours) {
      await runner.query(
        `INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, $4, $5)`,
        [tenantId, project, user, hours, at],
      );
    }
    for (const [user, hours, at] of [[people.alice.user, 12, '2026-03-10T10:00:00Z'], [people.bob.user, 12, '2026-05-05T10:00:00Z']] as const) {
      await runner.query(
        `INSERT INTO task_time_entries (tenant_id, task_id, user_id, hours, category, logged_at) VALUES ($1, $2, $3, $4, 'it', $5)`,
        [tenantId, task, user, hours, at],
      );
    }

    // A request whose evaluation estimates 10-20 days of IT (15) and 0-10 of business (5).
    const values: Record<string, string> = {};
    for (const [key, label] of [['time_estimation_it', '10-20 MD'], ['time_estimation_business', '0-10 MD']]) {
      const criterion = await one(runner, `INSERT INTO portfolio_criteria (tenant_id, name, system_key) VALUES ($1, $2, $2) RETURNING id`, [tenantId, key]);
      values[criterion] = await one(
        runner,
        `INSERT INTO portfolio_criterion_values (tenant_id, criterion_id, label, position) VALUES ($1, $2, $3, 0) RETURNING id`,
        [tenantId, criterion, label],
      );
    }
    const request = await one(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name, criteria_values) VALUES ($1, 1, 'Costed request', $2) RETURNING id`, [tenantId, values]);
    const emptyRequest = await one(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name) VALUES ($1, 2, 'Unestimated request') RETURNING id`, [tenantId]);
    return { tenantId, internal, external, project, request, emptyRequest, people };
  });
}

function service(): PortfolioTimeCostsService {
  // The real effort allocation and criteria reads: no third copy of their rules.
  return new PortfolioTimeCostsService(new PortfolioCriteriaService(undefined as any, undefined as any, undefined as any, undefined as any, undefined as any));
}

const figures = (rows: Array<[number, number, number, number]>) => rows.map(([year, estimate, actual, at_completion]) => ({ year, estimate, actual, at_completion }));
const days = (rows: Array<[number, number, number, number]>) => rows.map(([year, estimate_days, actual_days, at_completion_days]) => ({ year, estimate_days, actual_days, at_completion_days }));

async function projectCosts(seeded: Seeded, view: 'reader' | 'detailed'): Promise<TimeCosts> {
  return inTenant(seeded.tenantId, (runner) => service().projectCosts(seeded.tenantId, seeded.project, view, { manager: runner.manager, today: TODAY }));
}

async function testProjectReader(seeded: Seeded) {
  const answer = await projectCosts(seeded, 'reader');
  assert.equal(answer.view, 'reader');
  assert.equal(answer.currency, 'EUR');
  assert.deepEqual(answer.years, [2025, 2026, 2027]);
  assert.deepEqual(answer.blocks, [
    // Alice and Carol: estimate 12 000 x 365/457 = 9 584.25 -> 9 584, 12 000 x 92/457 = 2 415.75 -> 2 416.
    { employment_type_id: seeded.internal, years: figures([[2025, 0, 1200, 1200], [2026, 9584, 900, 5850], [2027, 2416, 0, 4950]]) },
    // Bob: estimate 8 000 x 365/457 = 6 389.4967 -> 6 389, 8 000 x 92/457 = 1 610.5033 -> 1 611.
    { employment_type_id: seeded.external, years: figures([[2025, 0, 0, 0], [2026, 6389, 1200, 4600], [2027, 1611, 0, 3400]]) },
    // Dan, without a contributor card: his rate row values nothing.
    { employment_type_id: null, years: figures([[2025, 0, 0, 0], [2026, 0, 0, 0], [2027, 0, 0, 0]]) },
  ]);
  // Estimate 9 584 + 6 389 = 15 973 and 2 416 + 1 611 = 4 027.
  assert.deepEqual(answer.totals, figures([[2025, 0, 1200, 1200], [2026, 15973, 2100, 10450], [2027, 4027, 0, 8350]]));
  // Carol (rate 0), Dan (no rate) and the days of nobody: estimate (10 + 6 + 4) x 365/457 = 15.97 and
  // 20 x 92/457 = 4.03 days.
  assert.deepEqual(answer.unvalued, days([[2025, 0, 0, 0], [2026, 15.97, 2.5, 11.25], [2027, 4.03, 0, 8.75]]));
  assert.equal(answer.unassigned, undefined);
  assertNothingPersonal(answer, seeded);
}

/** The whole answer of a reader: no person, no name, no rate, wherever they would hide. */
function assertNothingPersonal(answer: TimeCosts, seeded: Seeded) {
  const text = JSON.stringify(answer);
  const forbiddenStrings = [
    ...Object.values(seeded.people).flatMap((person) => [person.user, person.contributor].filter((id): id is string => !!id)),
    'Alice', 'Martin', 'Bob', 'Durand', 'Carol', 'Petit', 'Dan', 'Moreau',
  ];
  for (const value of forbiddenStrings) assert.ok(!text.includes(value), `the reader's answer never holds ${value}`);
  const forbiddenKeys = new Set(['people', 'efforts', 'unassigned', 'daily_rate', 'rate_origin', 'user_id', 'contributor_id', 'contributor_ref', 'first_name', 'last_name']);
  const rates = new Set([500, 600, 800, 999]);
  const walk = (value: unknown, path: string) => {
    if (typeof value === 'number') assert.ok(!rates.has(value), `${path}: ${value} is a rate`);
    if (Array.isArray(value)) value.forEach((item, index) => walk(item, `${path}[${index}]`));
    else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        assert.ok(!forbiddenKeys.has(key), `${path}.${key} is not for a reader`);
        walk(inner, `${path}.${key}`);
      }
    }
  };
  walk(answer, 'answer');
}

async function testProjectDetailed(seeded: Seeded) {
  const answer = await projectCosts(seeded, 'detailed');
  assert.equal(answer.view, 'detailed');
  // The same amounts as the reader's.
  const reader = await projectCosts(seeded, 'reader');
  assert.deepEqual(answer.totals, reader.totals);
  assert.deepEqual(answer.unvalued, reader.unvalued);
  assert.deepEqual(answer.blocks.map((block) => block.years), reader.blocks.map((block) => block.years));

  const people = Object.fromEntries(answer.blocks.flatMap((block) => (block.people ?? []).map((person) => [person.first_name, { block: block.employment_type_id, ...person }])));
  const { alice, bob, carol, dan } = seeded.people;
  assert.deepEqual(
    Object.entries(people).map(([name, person]) => [name, person.block, person.user_id, person.contributor_id, person.daily_rate, person.rate_origin]),
    [
      ['Alice', seeded.internal, alice.user, alice.contributor, 600, 'contributor'],
      ['Carol', seeded.internal, carol.user, carol.contributor, 0, 'contributor'],
      ['Bob', seeded.external, bob.user, bob.contributor, 800, 'employment_type'],
      ['Dan', null, dan.user, null, null, 'none'],
    ],
  );
  assert.ok(Object.values(people).every(person => !('contributor_ref' in person)));
  const linked = await inTenant(seeded.tenantId, (runner) => service().projectCosts(seeded.tenantId, seeded.project,
    'detailed', { manager: runner.manager, today: TODAY, readsContributors: true }));
  assert.deepEqual(linked.blocks.flatMap(block => block.people ?? []).map(person => person.contributor_ref),
    ['MEM-1', 'MEM-3', 'MEM-2', undefined]);
  const row = (name: string, year: number) => people[name].years.find((entry) => entry.year === year);
  // Alice: 20 x 365/457 = 15.97 days, x 600 = 9 584.
  assert.deepEqual(row('Alice', 2026), { year: 2026, estimate: 9584, actual: 900, at_completion: 5850, estimate_days: 15.97, actual_days: 1.5, at_completion_days: 9.75, day_rate: 600, day_rate_origin: 'contributor' });
  assert.deepEqual(row('Alice', 2025), { year: 2025, estimate: 0, actual: 1200, at_completion: 1200, estimate_days: 0, actual_days: 2, at_completion_days: 2, day_rate: 600, day_rate_origin: 'contributor' });
  // Bob: 10 x 92/457 = 2.01 days, x 800 = 1 611. Carol: 10 x 365/457 = 7.99 days. Dan: 6 x 365/457 = 4.79 days.
  assert.deepEqual(row('Bob', 2027), { year: 2027, estimate: 1611, actual: 0, at_completion: 3400, estimate_days: 2.01, actual_days: 0, at_completion_days: 4.25, day_rate: 800, day_rate_origin: 'employment_type' });
  assert.deepEqual(row('Carol', 2026), { year: 2026, estimate: 0, actual: 0, at_completion: 0, estimate_days: 7.99, actual_days: 1, at_completion_days: 5.5, day_rate: 0, day_rate_origin: 'contributor' });
  assert.deepEqual(row('Dan', 2026), { year: 2026, estimate: 0, actual: 0, at_completion: 0, estimate_days: 4.79, actual_days: 0.5, at_completion_days: 3.25, day_rate: null, day_rate_origin: 'none' });
  // Nobody: 4 x 365/457 = 3.19 and 4 x 92/457 = 0.81 days.
  assert.deepEqual(answer.unassigned, days([[2025, 0, 0, 0], [2026, 3.19, 1, 2.5], [2027, 0.81, 0, 1.5]]));
}

async function testRequest(seeded: Seeded) {
  const run = (id: string, view: 'reader' | 'detailed') => inTenant(seeded.tenantId, (runner) => service().requestCosts(seeded.tenantId, id, view, { manager: runner.manager, today: TODAY }));
  const reader = await run(seeded.request, 'reader');
  // (15 + 5) days x 500, the rate of Internal, the first built-in type; on the current year.
  assert.deepEqual(reader.blocks, [{ employment_type_id: seeded.internal, years: figures([[2026, 10000, 0, 0]]) }]);
  assert.deepEqual(reader.totals, figures([[2026, 10000, 0, 0]]));
  assert.deepEqual(reader.unvalued, days([[2026, 0, 0, 0]]));
  assertNothingPersonal(reader, seeded);

  const detailed = await run(seeded.request, 'detailed');
  assert.deepEqual(detailed.blocks[0].efforts, [
    { category: 'it', days: 15, amount: 7500, daily_rate: 500, rate_origin: 'employment_type' },
    { category: 'business', days: 5, amount: 2500, daily_rate: 500, rate_origin: 'employment_type' },
  ]);

  const empty = await run(seeded.emptyRequest, 'detailed');
  assert.deepEqual(empty.blocks, [], 'no time estimation chosen: nothing');
  assert.deepEqual(empty.totals, figures([[2026, 0, 0, 0]]));

  // Two built-in types in the same place: the one created first, then the smaller id (a stable choice).
  const internalRate = async () => (await run(seeded.request, 'detailed')).blocks[0].employment_type_id;
  await seed(seeded.tenantId, async (runner) => {
    await runner.query(`UPDATE portfolio_cost_rates SET daily_rate = 700 WHERE tenant_id = $1 AND employment_type_id = $2`, [seeded.tenantId, seeded.external]);
    await runner.query(
      `UPDATE portfolio_employment_types SET display_order = 0, created_at = created_at - interval '1 day' WHERE tenant_id = $1 AND id = $2`,
      [seeded.tenantId, seeded.external],
    );
  });
  assert.equal(await internalRate(), seeded.external, 'the type created first');
  await seed(seeded.tenantId, (runner) => runner.query(
    `UPDATE portfolio_employment_types SET created_at = (SELECT created_at FROM portfolio_employment_types WHERE id = $2) WHERE tenant_id = $1 AND id = $3`,
    [seeded.tenantId, seeded.internal, seeded.external],
  ));
  assert.equal(await internalRate(), [seeded.internal, seeded.external].sort()[0], 'then the smaller id');
  await seed(seeded.tenantId, (runner) => runner.query(
    `UPDATE portfolio_employment_types SET display_order = 1 WHERE tenant_id = $1 AND id = $2`,
    [seeded.tenantId, seeded.external],
  ));
  await seed(seeded.tenantId, (runner) => runner.query(
    `UPDATE portfolio_cost_rates SET daily_rate = 800 WHERE tenant_id = $1 AND employment_type_id = $2`,
    [seeded.tenantId, seeded.external],
  ));

  // A rate change shows at the next read: nothing is stored.
  await seed(seeded.tenantId, (runner) => runner.query(
    `UPDATE portfolio_cost_rates SET daily_rate = 450 WHERE tenant_id = $1 AND employment_type_id = $2`,
    [seeded.tenantId, seeded.internal],
  ));
  assert.deepEqual((await run(seeded.request, 'reader')).totals, figures([[2026, 9000, 0, 0]]));
}

/**
 * Each person's amount of a year is rounded once, to whole units; blocks and totals add them, so the
 * lines add up to the total. Hours logged in 2026, nothing estimated.
 * - At 100.05 a day: 4 h (0.5 d) = 50.025, shown 50; 1 h (0.125 d) = 12.50625, shown 13; total 63.
 * - Two halves: 4 h each at 125 = 62.5 + 62.5, each 63; total 126 (never 125).
 */
async function testRounding(seeded: Seeded) {
  const { tenantId, internal, external } = seeded;
  const ids = await seed(tenantId, async (runner) => {
    const contributor = async (first: string, number: number, type: string, rate: number) => {
      const user = (await seedPerson(runner, tenantId, { first, last: 'Round' }, { tasks: 'reader' })).id;
      await runner.query(`INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, employment_type_id) VALUES ($1, $2, $3, $4)`, [tenantId, user, number, type]);
      await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, user_id, daily_rate) VALUES ($1, $2, $3)`, [tenantId, user, rate]);
      return user;
    };
    const project = async (number: number, hours: Array<[string, number]>) => {
      const id = await one(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, $2, $3) RETURNING id`, [tenantId, number, `Rounded ${number}`]);
      for (const [user, count] of hours) {
        await runner.query(
          `INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, $4, '2026-02-10T10:00:00Z')`,
          [tenantId, id, user, count],
        );
      }
      return id;
    };
    const eve = await contributor('Eve', 11, internal, 100.05);
    const gus = await contributor('Gus', 12, external, 100.05);
    const hal = await contributor('Hal', 13, internal, 125);
    const ivy = await contributor('Ivy', 14, external, 125);
    return { odd: await project(11, [[eve, 4], [gus, 1]]), halves: await project(12, [[hal, 4], [ivy, 4]]) };
  });
  const actual2026 = async (projectId: string, view: 'reader' | 'detailed') => {
    const answer = await inTenant(tenantId, (runner) => service().projectCosts(tenantId, projectId, view, { manager: runner.manager, today: TODAY }));
    const of = (rows: Array<{ year: number; actual: number }>) => rows.find((row) => row.year === 2026)!.actual;
    return {
      blocks: answer.blocks.map((block) => of(block.years)),
      people: answer.blocks.flatMap((block) => (block.people ?? []).map((person) => of(person.years))),
      total: of(answer.totals),
    };
  };
  assert.deepEqual(await actual2026(ids.odd, 'detailed'), { blocks: [50, 13], people: [50, 13], total: 63 });
  assert.deepEqual(await actual2026(ids.odd, 'reader'), { blocks: [50, 13], people: [], total: 63 });
  assert.deepEqual(await actual2026(ids.halves, 'detailed'), { blocks: [63, 63], people: [63, 63], total: 126 });
  assert.deepEqual(await actual2026(ids.halves, 'reader'), { blocks: [63, 63], people: [], total: 126 });
}

/**
 * The year of an hour logged is the year of its day in the reader's time zone, as on the time logged
 * report: 2025-12-31 23:30 UTC is 2026-01-01 00:30 in Paris.
 */
async function testTimeZone(seeded: Seeded) {
  const { tenantId } = seeded;
  const project = await seed(tenantId, async (runner) => {
    const id = await one(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, 13, 'New year') RETURNING id`, [tenantId]);
    await runner.query(
      `INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, 8, '2025-12-31T23:30:00Z')`,
      [tenantId, id, seeded.people.alice.user],
    );
    return id;
  });
  const actualByYear = async (timeZone?: string) => {
    const answer = await inTenant(tenantId, (runner) => service().projectCosts(tenantId, project, 'reader', { manager: runner.manager, today: TODAY, timeZone }));
    return Object.fromEntries(answer.totals.filter((row) => row.actual).map((row) => [row.year, row.actual]));
  };
  assert.deepEqual(await actualByYear('Europe/Paris'), { 2026: 600 }, 'Paris: New Year\'s Day');
  assert.deepEqual(await actualByYear('UTC'), { 2025: 600 });
  assert.deepEqual(await actualByYear(undefined), { 2025: 600 }, 'no zone: UTC');
  assert.deepEqual(await actualByYear('Not/AZone'), { 2025: 600 }, 'an unknown zone: UTC');
}

async function run() {
  await dataSource.initialize();
  let tenantId: string | null = null;
  try {
    tenantId = await createRaceTenant('time-costs');
    const seeded = await seedProject(tenantId);
    await testProjectReader(seeded);
    await testProjectDetailed(seeded);
    await testRequest(seeded);
    await testRounding(seeded);
    await testTimeZone(seeded);
    console.log('portfolio-time-costs.integration.spec: ok');
  } finally {
    if (tenantId) await dropRaceTenant(tenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
