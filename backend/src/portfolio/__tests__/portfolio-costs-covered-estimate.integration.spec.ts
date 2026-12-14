// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { applyDataAccess } from '../../data-access/data-access';
import type { RecordCosts } from '../portfolio-costs.service';
import type { CostPerson } from '../portfolio-time-costs.service';
import { PortfolioCostBaselinesService } from '../portfolio-cost-baselines.service';
import { costsService } from './costs.fixtures';

// The estimate of a covered member read on their own row, the line counting the rest of its part
// (R27), on a real database; one transaction per test, rolled back. Today is 2026-12-09; the
// project is planned over 2026, progress 0, so the remaining work is the estimate.
//
// The example of the maintainer (PRJ-11 of the demo data): line BL-87, 89 380 in 2026, linked at
// 10 %: a part of 8 938. It covers Hugo and Amélie.
//   Hugo     6 days estimated, 2 logged, at 410 (the row "Consultant" of the line)
//            estimate 2 460, actual 820, expected landing 2 460: the 2 logged days use up the estimate first (P45)
//   Amélie   10.5 days estimated, at 410 (her own daily cost): 4 305 / 0 / 4 305
//   Clara    4.5 days, not covered, at 400 (her contract type): 1 800 / 0 / 1 800
//   BL-87    counts 8 938 - 2 460 - 4 305 = 2 173, in the estimate and the expected landing
//   entered  10 000
//   total    estimate 20 738, actual 820, at completion 20 738: as before, when the line carried them.

const TODAY = '2026-12-09';
const Y = 2026;

type World = {
  tenantId: string;
  project: string;
  line: string;
  other: string;
  people: { hugo: string; amelie: string; clara: string; lena: string };
  rowKey: string;
};

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return String(row.id);
}

async function seed(runner: QueryRunner): Promise<World> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `covered-estimate-${tag}`, `Covered estimate ${tag}`]);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const company = (name: string) => one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId, `${name} ${tag}`]);
  const fr = await company('France');
  const es = await company('Spain');
  const roleId = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Covered', 'spec') RETURNING id`, [tenantId]);
  const person = (first: string) => one(runner,
    `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name) VALUES ($1, $2, $3, 'enabled', $4, 'Spec') RETURNING id`,
    [tenantId, `${first.toLowerCase()}-${tag}@example.invalid`, roleId, first]);
  const people = { hugo: await person('Hugo'), amelie: await person('Amelie'), clara: await person('Clara'), lena: await person('Lena') };
  await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE id = $1`, [people.lena]);
  await runner.query(`INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'edit')`, [tenantId, people.lena, fr]);
  const external = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'External', 0, true) RETURNING id`, [tenantId]);
  const internal = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 1, true) RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, employment_type_id, daily_rate) VALUES ($1, $2, 400)`, [tenantId, internal]);
  await runner.query(
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, employment_type_id) VALUES ($1, $2, 1, $3), ($1, $4, 2, $3), ($1, $5, 3, $6)`,
    [tenantId, people.hugo, external, people.amelie, people.clara, internal]);
  await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, user_id, daily_rate) VALUES ($1, $2, 410)`, [tenantId, people.amelie]);
  const calendar = await one(runner, `INSERT INTO working_day_profiles (tenant_id, code, name) VALUES ($1, 'FR', 'France') RETURNING id`, [tenantId]);

  // IT 6 days, all Hugo's; business 15 days, 70 % Amélie (10.5), 30 % Clara (4.5).
  const project = await one(runner,
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, planned_start, planned_end, estimated_effort_it, estimated_effort_business,
       execution_progress, it_effort_allocation_mode, business_effort_allocation_mode)
     VALUES ($1, 11, 'Covered project', '2026-01-01', '2026-12-31', 6, 15, 0, 'manual', 'manual') RETURNING id`, [tenantId]);
  for (const [user, type, pct] of [[people.hugo, 'it', 100], [people.amelie, 'business', 70], [people.clara, 'business', 30]] as const) {
    await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team') ON CONFLICT DO NOTHING`, [tenantId, project, user]);
    await runner.query(`INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct) VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, project, user, type, pct]);
  }
  await runner.query(`INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, 16, '2026-03-02T10:00:00Z')`,
    [tenantId, project, people.hugo]);
  await runner.query(`INSERT INTO portfolio_cost_items (tenant_id, project_id, label, amounts) VALUES ($1, $2, 'Licences', '{"2026":10000}')`, [tenantId, project]);

  let number = 87;
  const budgetLine = async (name: string, companyId: string, amount: number) => {
    const id = await one(runner,
      `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number, paying_company_id)
       VALUES ('opex', $1, $2, 'EUR', '2026-01-01', $3, $4) RETURNING id`, [tenantId, name, number++, companyId]);
    const version = await one(runner,
      `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, 'Budget', '2026-01-01', 2026) RETURNING id`,
      [tenantId, id]);
    await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, '2026-01-01', $3)`, [tenantId, version, amount]);
    return { id, version };
  };
  // BL-87, paid by the Spanish company (Lena does not read it); BL-88, French, for the other cases.
  const line = await budgetLine('External labor', es, 89380);
  const other = await budgetLine('Second line', fr, 50000);
  const round = await one(runner,
    `INSERT INTO spend_round_inputs (tenant_id, version_id, measure, period_start, period_end, method, fte) VALUES ($1, $2, 'planned', '2026-01-01', '2026-12-31', 'manual', 1) RETURNING id`,
    [tenantId, line.version]);
  const rowKey = await one(runner,
    `INSERT INTO spend_round_input_lines (tenant_id, round_input_id, sort, label, quantity_unit, quantity, unit_price, price_basis, frequency, working_day_profile_id, period_start, period_end)
     VALUES ($1, $2, 1, 'Consultant', 'people', 1, 410, 'per_day', 'per_month', $3, '2026-01-01', '2026-12-31') RETURNING row_key AS id`,
    [tenantId, round, calendar]);
  await runner.query(
    `INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, shares, covered_user_ids, covered_rate_rows, created_at)
     VALUES ($1, $2, $3, '{"2026":{"pct":10}}', $4::jsonb, $5::jsonb, now() - interval '1 day')`,
    [tenantId, project, line.id, JSON.stringify([people.hugo, people.amelie]), JSON.stringify({ [people.hugo]: { row_key: rowKey, label: 'Consultant' } })]);
  return { tenantId, project, line: line.id, other: other.id, people, rowKey };
}

async function inTransaction(fn: (runner: QueryRunner, w: World) => Promise<void>): Promise<void> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await fn(runner, await seed(runner));
  } finally {
    await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

const costs = (runner: QueryRunner, w: World, view: 'detailed' | 'reader' = 'detailed'): Promise<RecordCosts> =>
  costsService(runner).projectCosts(w.tenantId, w.project, view, { manager: runner.manager, today: TODAY });

function person(answer: RecordCosts, userId: string): CostPerson {
  const found = answer.blocks.flatMap((block) => block.people ?? []).find((entry) => entry.user_id === userId);
  assert.ok(found, `person ${userId}`);
  return found!;
}
const figuresOf = (entry: CostPerson) => entry.years.filter((year) => year.year === Y).map((year) => [year.estimate, year.actual, year.at_completion])[0];
const total = (answer: RecordCosts) => answer.totals.find((entry) => entry.year === Y);
const lineYear = (answer: RecordCosts, lineId: string) => answer.lines.find((line) => line.id === lineId)!.years.find((entry) => entry.year === Y)!;

async function testTheExample() {
  await inTransaction(async (runner, w) => {
    const answer = await costs(runner, w);
    assert.deepEqual(figuresOf(person(answer, w.people.hugo)), [2460, 820, 2460], 'Hugo on his row');
    assert.deepEqual(figuresOf(person(answer, w.people.amelie)), [4305, 0, 4305], 'Amélie on her row');
    assert.deepEqual(figuresOf(person(answer, w.people.clara)), [1800, 0, 1800]);
    const bl87 = lineYear(answer, w.line);
    assert.equal(bl87.amount, 8938, 'the Budget lines table keeps the whole part');
    assert.deepEqual(bl87.counted, { estimate: 2173, at_completion: 2173 }, 'the line counts the rest');
    assert.deepEqual(total(answer), { year: Y, estimate: 20738, actual: 820, at_completion: 20738 }, 'the total does not move');
    assert.deepEqual(answer.natures, [
      { origin: 'lines', category_id: null, years: [{ year: Y, amount: 2173 }] },
      { origin: 'items', category_id: null, years: [{ year: Y, amount: 10000 }] },
    ]);
    // The reader: the same totals, no person.
    const reader = await costs(runner, w, 'reader');
    assert.deepEqual(total(reader), total(answer));
    assert.ok(!JSON.stringify(reader).includes('Hugo'));
  });
  console.log('ok - the example: Hugo 2 460 / 820 / 2 460, Amélie 4 305, BL-87 counts 2 173, the total stays 20 738');
}

async function testAMemberWithoutARate() {
  await inTransaction(async (runner, w) => {
    await runner.query(`DELETE FROM portfolio_cost_rates WHERE tenant_id = $1 AND user_id = $2`, [w.tenantId, w.people.amelie]);
    const answer = await costs(runner, w);
    assert.deepEqual(figuresOf(person(answer, w.people.amelie)), [0, 0, 0], 'Amélie carried by the line, as before');
    assert.deepEqual(lineYear(answer, w.line).counted, { estimate: 8938 - 2460, at_completion: 8938 - 2460 }, 'only Hugo comes off');
    assert.equal(answer.unvalued.find((entry) => entry.year === Y)!.estimate_days, 0, 'her estimate is not "not valued"');
  });
  console.log('ok - a covered member without a daily cost: estimate and at completion carried by the line, nothing taken off');
}

async function testMembersAboveThePart() {
  await inTransaction(async (runner, w) => {
    await runner.query(`UPDATE portfolio_project_opex SET shares = '{"2026":{"pct":5}}' WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.line]);
    const answer = await costs(runner, w);
    // 5 %: 4 469, less than Hugo and Amélie's 6 765: the line counts 0, and the total goes up.
    assert.deepEqual(lineYear(answer, w.line).counted, { estimate: 0, at_completion: 0 });
    assert.deepEqual(total(answer), { year: Y, estimate: 1800 + 2460 + 4305 + 10000, actual: 820, at_completion: 1800 + 2460 + 4305 + 10000 });
  });
  console.log('ok - members above the part: the line counts 0, the total goes up');
}

async function testTwoLinesCoverOneMember() {
  await inTransaction(async (runner, w) => {
    // BL-88, linked after BL-87, also covers both: Amélie (no row) still comes off BL-87, the oldest.
    await runner.query(
      `INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, covered_user_ids) VALUES ($1, $2, $3, $4::jsonb)`,
      [w.tenantId, w.project, w.other, JSON.stringify([w.people.hugo, w.people.amelie])]);
    let answer = await costs(runner, w);
    assert.deepEqual(lineYear(answer, w.line).counted, { estimate: 2173, at_completion: 2173 });
    assert.equal(lineYear(answer, w.other).counted, undefined, 'BL-88 counts whole');
    // Hugo's row moved to BL-88 (the write allows one row per member): he comes off BL-88.
    await runner.query(`UPDATE portfolio_project_opex SET covered_rate_rows = '{}' WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.line]);
    await runner.query(`UPDATE portfolio_project_opex SET covered_rate_rows = $3::jsonb WHERE tenant_id = $1 AND opex_id = $2`,
      [w.tenantId, w.other, JSON.stringify({ [w.people.hugo]: { row_key: w.rowKey, label: 'Consultant' } })]);
    answer = await costs(runner, w);
    // The row is BL-87's, not found on BL-88: Hugo takes his contract type's cost (none): carried by a line.
    assert.deepEqual(figuresOf(person(answer, w.people.hugo)), [0, 0, 0]);
    assert.deepEqual(lineYear(answer, w.line).counted, { estimate: 8938 - 4305, at_completion: 8938 - 4305 }, 'only Amélie comes off BL-87');
    assert.equal(lineYear(answer, w.other).counted, undefined);
    // With a daily cost of his own, Hugo comes off BL-88, the line of his row.
    await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, user_id, daily_rate) VALUES ($1, $2, 410)`, [w.tenantId, w.people.hugo]);
    answer = await costs(runner, w);
    assert.deepEqual(lineYear(answer, w.other).counted, { estimate: 50000 - 2460, at_completion: 50000 - 2460 });
    assert.deepEqual(lineYear(answer, w.line).counted, { estimate: 8938 - 4305, at_completion: 8938 - 4305 });
  });
  console.log('ok - two lines cover one member: the line of the row, else the oldest link; one line each');
}

async function testTheLimitedReader() {
  await inTransaction(async (runner, w) => {
    const whole = await costs(runner, w);
    await runner.query('SAVEPOINT lena');
    assert.equal(await applyDataAccess(runner, w.people.lena), 'limited');
    const answer = await costs(runner, w);
    await runner.query('ROLLBACK TO SAVEPOINT lena');
    assert.deepEqual(answer.totals, whole.totals, 'the same totals');
    assert.deepEqual(answer.hidden_lines, { count: 1, years: [{ year: Y, amount: 8938, counted: { estimate: 2173, at_completion: 2173 } }], fx_missing: false });
    const hugo = person(answer, w.people.hugo);
    assert.deepEqual(figuresOf(hugo), [2460, 820, 2460], 'his amounts show');
    assert.equal(hugo.daily_rate, null, 'the price of a line she does not read stays hidden');
    assert.notEqual(hugo.rate_origin, 'line');
    // Amélie's own cost is not the line's: it shows.
    assert.equal(person(answer, w.people.amelie).daily_rate, 410);
    assert.ok(!JSON.stringify(answer).includes('External labor'));
  });
  console.log('ok - a limited reader: the same totals, the hidden row counts the rest, the row\'s price stays hidden');
}

async function testThePhoto() {
  await inTransaction(async (runner, w) => {
    const baselines = new PortfolioCostBaselinesService(costsService(runner));
    await runner.query(`UPDATE portfolio_projects SET status = 'in_progress' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
    const taken = await baselines.freeze(w.tenantId, w.project, { manager: runner.manager, userId: null });
    // A photo taken now keeps Hugo and Amélie on their rows and BL-87 for the rest: the same total.
    assert.equal(taken.total, 20738);
    const read = await baselines.projectCosts(w.tenantId, w.project, 'detailed', { manager: runner.manager, today: TODAY }, { member: true, admin: true });
    assert.equal(read.budget.state, 'frozen');
    const budget = read.budget as Extract<typeof read.budget, { state: 'frozen' }>;
    assert.deepEqual(budget.baseline.lines.map((line) => line.years.map((entry) => entry.amount)), [[2173]], 'the photo keeps what the line counted');
    assert.equal(budget.variance!.amount, 0);
    // Hugo's 2 logged days use up his estimate (P45): no cause.
    assert.deepEqual(budget.variance!.causes, []);
  });
  console.log('ok - a budget frozen now follows R27: the same total, the line kept for what it counted');
}

/**
 * P44: the project planned over 2026 and 2027, BL-87 holds 2026 only. Hugo's and Amélie's days spread
 * over both years; 2027 cannot take their 2027 amounts off (its part is 0): they come off 2026. Over
 * both years, the total is the one of the members carried by the line, as long as they fit its part.
 * Hugo, with a daily cost of his own of 400, is valued at his row (410) in 2026, at 400 in 2027.
 */
async function testTheDeductionCarriesOver() {
  await inTransaction(async (runner, w) => {
    await runner.query(`UPDATE portfolio_projects SET planned_end = '2027-12-31' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
    await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, user_id, daily_rate) VALUES ($1, $2, 400)`, [w.tenantId, w.people.hugo]);
    const sum = (answer: RecordCosts, key: 'estimate' | 'at_completion') => answer.totals.reduce((acc, entry) => acc + entry[key], 0);
    const valued = await costs(runner, w);
    const bl87 = valued.lines.find((line) => line.id === w.line)!;
    const members = [w.people.hugo, w.people.amelie].map((id) => person(valued, id));
    const membersSum = (key: 'estimate' | 'at_completion') => members.reduce((acc, entry) => acc + entry.years.reduce((inner, year) => inner + year[key], 0), 0);
    // 2027 takes nothing off (no part); 2026 takes off both years of both members.
    assert.deepEqual(bl87.years.map((entry) => [entry.year, entry.amount, entry.counted?.estimate]), [[2026, 8938, 8938 - membersSum('estimate')], [2027, 0, 0]]);
    assert.equal(bl87.years[0].counted!.at_completion, 8938 - membersSum('at_completion'));
    // Per year, the rate the year is valued at: the row in 2026, his own (400) in 2027.
    const hugo = person(valued, w.people.hugo);
    assert.deepEqual(hugo.rate_row_missing_years, [2027], 'planned days need the fallback signal before anyone logs time');
    assert.deepEqual(hugo.years.map((entry) => [entry.year, entry.day_rate, entry.day_rate_origin]), [[2026, 410, 'line'], [2027, 400, 'contributor']]);
    // Carried by the line instead (no daily cost for either): the same totals over the two years.
    await runner.query(`DELETE FROM portfolio_cost_rates WHERE tenant_id = $1 AND user_id = ANY($2::uuid[])`, [w.tenantId, [w.people.hugo, w.people.amelie]]);
    await runner.query(`UPDATE portfolio_project_opex SET covered_rate_rows = '{}' WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.line]);
    const carried = await costs(runner, w);
    assert.equal(sum(valued, 'estimate'), sum(carried, 'estimate'), 'the estimate over both years does not move');
    assert.equal(sum(valued, 'at_completion'), sum(carried, 'at_completion'), 'nor the cost at completion');
  });
  console.log('ok - P44: what a year cannot take off comes off the line\'s other years; the total over the years does not move; the rate of each year');
}

/** Members above the sum of the parts: every year of the line counts 0, and the total goes up by the excess. */
async function testATrueExcess() {
  await inTransaction(async (runner, w) => {
    await runner.query(`UPDATE portfolio_projects SET planned_end = '2027-12-31' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
    await runner.query(`UPDATE portfolio_project_opex SET shares = '{"2026":{"pct":5}}' WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.line]);
    const sum = (answer: RecordCosts) => answer.totals.reduce((acc, entry) => acc + entry.estimate, 0);
    const valued = await costs(runner, w);
    assert.ok(valued.lines.find((line) => line.id === w.line)!.years.every((entry) => entry.counted?.estimate === 0), 'the line counts 0 every year');
    const membersEstimate = [w.people.hugo, w.people.amelie].map((id) => person(valued, id))
      .reduce((acc, entry) => acc + entry.years.reduce((inner, year) => inner + year.estimate, 0), 0);
    await runner.query(`DELETE FROM portfolio_cost_rates WHERE tenant_id = $1 AND user_id = $2`, [w.tenantId, w.people.amelie]);
    await runner.query(`UPDATE portfolio_project_opex SET covered_rate_rows = '{}' WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.line]);
    const carried = await costs(runner, w);
    assert.equal(sum(valued) - sum(carried), membersEstimate - 4469, 'the total goes up by the excess');
  });
  console.log('ok - a true excess: the line counts 0 every year, the total goes up by the excess');
}

async function testTheLimitedReaderAfterTheCarry() {
  await inTransaction(async (runner, w) => {
    await runner.query(`UPDATE portfolio_projects SET planned_end = '2027-12-31' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
    const whole = await costs(runner, w);
    await runner.query('SAVEPOINT lena');
    assert.equal(await applyDataAccess(runner, w.people.lena), 'limited');
    const answer = await costs(runner, w);
    await runner.query('ROLLBACK TO SAVEPOINT lena');
    assert.deepEqual(answer.totals, whole.totals, 'the same totals');
    const counted = whole.lines.find((line) => line.id === w.line)!.years[0].counted;
    assert.deepEqual(answer.hidden_lines!.years[0], { year: 2026, amount: 8938, counted }, 'the hidden row counts the line after the carry');
    // C8, year by year: the row's price stays out.
    const hugo = person(answer, w.people.hugo);
    assert.deepEqual(hugo.years.map((entry) => [entry.day_rate, entry.day_rate_origin]), [[null, 'none'], [null, 'none']]);
    // The photo taken now: no variance.
    const baselines = new PortfolioCostBaselinesService(costsService(runner));
    await runner.query(`UPDATE portfolio_projects SET status = 'in_progress' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
    await baselines.freeze(w.tenantId, w.project, { manager: runner.manager, userId: null });
    const read = await baselines.projectCosts(w.tenantId, w.project, 'detailed', { manager: runner.manager, today: TODAY }, { member: true, admin: true });
    const budget = read.budget as Extract<typeof read.budget, { state: 'frozen' }>;
    assert.equal(budget.variance!.amount, 0);
    assert.equal(budget.baseline.total, whole.totals.reduce((acc, entry) => acc + entry.estimate, 0));
  });
  console.log('ok - after the carry: a limited reader gets the same totals and the hidden row counts the line; a photo taken now has no variance');
}

/**
 * P45 for the effort no one is allocated: a project of 20 days no one holds, where Amélie and Clara
 * log 3 days each (and Hugo his 2), progress 0: their time uses up that effort first, and the
 * project lands at 20 days, not 28.
 */
async function testTheEffortOfNobody() {
  await inTransaction(async (runner, w) => {
    await runner.query(`UPDATE portfolio_projects SET estimated_effort_it = 20, estimated_effort_business = 0 WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
    await runner.query(`DELETE FROM portfolio_project_effort_allocations WHERE tenant_id = $1 AND project_id = $2`, [w.tenantId, w.project]);
    for (const user of [w.people.amelie, w.people.clara]) {
      await runner.query(`INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, 24, '2026-04-01T10:00:00Z')`,
        [w.tenantId, w.project, user]);
    }
    const answer = await costs(runner, w);
    const people = answer.blocks.flatMap((block) => block.people ?? []).reduce((acc, entry) => acc + entry.years.reduce((inner, year) => inner + year.at_completion_days, 0), 0);
    const nobody = (answer.unassigned ?? []).reduce((acc, entry) => acc + entry.at_completion_days, 0);
    assert.equal(people, 8, 'each lands at the time logged');
    assert.equal(people + nobody, 20, 'the project lands at its 20 days');
  });
  console.log('ok - the effort no one holds is used up first by the time logged beyond each one\'s estimate');
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for portfolio-costs-covered-estimate.integration.spec.ts.');
  await dataSource.initialize();
  try {
    await testTheExample();
    await testAMemberWithoutARate();
    await testMembersAboveThePart();
    await testTwoLinesCoverOneMember();
    await testTheLimitedReader();
    await testThePhoto();
    await testTheDeductionCarriesOver();
    await testATrueExcess();
    await testTheLimitedReaderAfterTheCarry();
    await testTheEffortOfNobody();
  } finally {
    await dataSource.destroy();
  }
  console.log('portfolio-costs-covered-estimate.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
