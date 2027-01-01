// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { type RecordCosts } from '../portfolio-costs.service';
import { costsService } from './costs.fixtures';
import { applyDataAccess } from '../../data-access/data-access';

// The costs of a project beyond its time, on a real database, every figure set by hand.
// One transaction, rolled back.
//
// Today is 2026-10-01; the project is planned from 2026-01-01 to 2027-12-31: it spans 2026 and 2027
// (E3-9). Rates: Internal 500, External 800. IT estimate 20 days, shared 50/50 by Alice (Internal)
// and Bob (External): 10 days each, half on each year (365 + 365 days). Logged in 2026: Alice 8 h
// (1 d), Bob 16 h (2 d). The logged time uses up the estimate first, whatever the progress (P45,
// R29): Alice has 9 days left, Bob 8, spread from today to the end, 92 days of 457 in 2026.
//
// Expected landing (at_completion): Alice (1 + 9 x 92/457) x 500 = 1 406 / 9 x 365/457 x 500 = 3 594;
// Bob (2 + 8 x 92/457) x 800 = 2 888 / 8 x 365/457 x 800 = 5 112.
//
// Lines, on the planned column (the default), in EUR, the reporting currency:
//   A (France)   2026: 10 000, 2027: 12 000; linked, share 2026: 10 % -> 1 000, then 3 000 entered -> 30 %;
//                2027 without share -> the whole 12 000. Cost nature "Software".
//   B (France)   2026: 4 000; linked without share -> 4 000; no 2027 version -> 0. Covers Bob. Unclassified.
//   C (Spain)    2026: 2 000; names the project (budget file) -> 4 000 x 100 % = 2 000 (E3-6). "Services".
//   D (Spain)    2026: 6 000; linked, share 2026: 50 % -> 3 000. Unclassified.
// Entered costs: "Training", "Services", 2026: 1 200; "Travel", unclassified, 2027: 800.
//
// B covers Bob (D9). Bob has a daily cost (his contract type's, 800): he is valued on his own row,
// and B counts only the rest of its part (R27), what a year cannot take off coming off its other
// years (P44): estimate 4 000 + 4 000 and landing 2 888 + 5 112 against a part of 4 000: B counts 0.
//   time estimate        2026: 2 500 + 4 000 = 6 500     2027: 6 500
//   time actual          2026: 500 + 1 600 = 2 100       2027: 0
//   time landing         2026: 1 406 + 2 888 = 4 294     2027: 3 594 + 5 112 = 8 706
//   lines                2026: 3 000 + 0 + 2 000 + 3 000 = 8 000      2027: 12 000
//   entered costs        2026: 1 200                  2027: 800
//   total estimate       2026: 6 500 + 8 000 + 1 200 = 15 700    2027: 6 500 + 12 000 + 800 = 19 300
//   total actual         2026: 2 100                  2027: 0
//   total landing        2026: 4 294 + 8 000 + 1 200 = 13 494    2027: 8 706 + 12 800 = 21 506
//   by origin and nature: lines Software 3 000 / 12 000, Services 2 000 / 0, unclassified 3 000 / 0;
//   entered costs Services 1 200 / 0, unclassified 0 / 800.
//
// Lena reads the lines paid by the French company only (data access limited to it, E3-5): A and B
// are named; C (budget file) and D go on one row "2 lines outside your access", 2026: 2 000 + 3 000
// = 5 000, 2027: 0, without a name nor a reference. The totals stay whole; by nature she gets
// lines Software 3 000 / 12 000, unclassified (B) 0 / 0; entered costs Services 1 200 / 0,
// unclassified 0 / 800.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const TODAY = '2026-10-01';

type World = {
  tenantId: string;
  fr: string;
  es: string;
  project: string;
  request: string;
  lines: Record<'A' | 'B' | 'C' | 'D', string>;
  software: string;
  services: string;
  people: Record<'alice' | 'bob', string>;
  /** Limited to the French company, read and edit. */
  lena: string;
  external: string;
  internal: string;
  roleId: string;
};

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return row.id as string;
}

async function seedWorld(runner: QueryRunner): Promise<World> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `costs-lines-${tag}`, `Costs lines ${tag}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const company = (name: string) => one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId, `${name} ${tag}`]);
  const fr = await company('France');
  const es = await company('Spain');
  const roleId = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Costs spec', 'spec') RETURNING id`, [tenantId]);
  const person = (first: string) => one(
    runner,
    `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name) VALUES ($1, $2, $3, 'enabled', $4, 'Spec') RETURNING id`,
    [tenantId, `${first.toLowerCase()}-${tag}@example.invalid`, roleId, first],
  );
  const people = { alice: await person('Alice'), bob: await person('Bob') };
  const lena = await person('Lena');
  await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE id = $1`, [lena]);
  await runner.query(
    `INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'edit')`,
    [tenantId, lena, fr],
  );
  const internal = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 0, true) RETURNING id`, [tenantId]);
  const external = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'External', 1, true) RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, employment_type_id, daily_rate) VALUES ($1, $2, 500), ($1, $3, 800)`, [tenantId, internal, external]);
  await runner.query(
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, employment_type_id) VALUES ($1, $2, 1, $3), ($1, $4, 2, $5)`,
    [tenantId, people.alice, internal, people.bob, external],
  );

  const axis = await one(runner, `INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'cost_pool', 'Cost nature') RETURNING id`, [tenantId]);
  const value = (name: string, order: number) => one(runner, `INSERT INTO analytics_categories (tenant_id, axis_id, name, sort_order) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, axis, name, order]);
  const software = await value('Software', 0);
  const services = await value('Services', 1);

  const project = await one(
    runner,
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, planned_start, planned_end, estimated_effort_it, execution_progress, it_effort_allocation_mode)
     VALUES ($1, 1, 'Costed project', '2026-01-01', '2027-12-31', 20, 100, 'manual') RETURNING id`,
    [tenantId],
  );
  for (const user of [people.alice, people.bob]) {
    await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [tenantId, project, user]);
    await runner.query(
      `INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct) VALUES ($1, $2, $3, 'it', 50)`,
      [tenantId, project, user],
    );
  }
  for (const [user, hours] of [[people.alice, 8], [people.bob, 16]] as const) {
    await runner.query(
      `INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, $4, '2026-03-02T10:00:00Z')`,
      [tenantId, project, user, hours],
    );
  }
  const request = await one(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name) VALUES ($1, 1, 'Costed request') RETURNING id`, [tenantId]);

  let number = 1;
  const supplier = await one(runner, `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Acme Supplies') RETURNING id`, [tenantId]);
  const line = async (name: string, companyId: string, amounts: Record<number, number>, categoryId: string | null, projectId: string | null) => {
    const id = await one(
      runner,
      `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number, paying_company_id, project_id, supplier_id)
       VALUES ('opex', $1, $2, 'EUR', '2026-01-01', $3, $4, $5, $6) RETURNING id`,
      [tenantId, name, number++, companyId, projectId, name === 'Line A' ? supplier : null],
    );
    for (const [year, amount] of Object.entries(amounts)) {
      const version = await one(
        runner,
        `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, id, `Budget ${year}`, `${year}-01-01`, Number(year)],
      );
      await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned, committed) VALUES ($1, $2, $3, $4, $5)`, [tenantId, version, `${year}-01-01`, amount, amount / 2]);
    }
    if (categoryId) {
      await runner.query(`INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [tenantId, id, axis, categoryId]);
    }
    return id;
  };
  const lines = {
    A: await line('Line A', fr, { 2026: 10000, 2027: 12000 }, software, null),
    B: await line('Line B', fr, { 2026: 4000 }, null, null),
    C: await line('Line C', es, { 2026: 2000 }, services, project),
    D: await line('Line D', es, { 2026: 6000 }, null, null),
  };
  const link = (lineId: string, shares: object, covered: string[]) => runner.query(
    `INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, shares, covered_user_ids) VALUES ($1, $2, $3, $4, $5)`,
    [tenantId, project, lineId, JSON.stringify(shares), JSON.stringify(covered)],
  );
  await link(lines.A, { 2026: { pct: 10 } }, []);
  await link(lines.B, {}, [people.bob]);
  await link(lines.D, { 2026: { pct: 50 } }, []);
  await runner.query(
    `INSERT INTO portfolio_cost_items (tenant_id, project_id, label, category_id, amounts) VALUES ($1, $2, 'Training', $3, '{"2026":1200}'), ($1, $2, 'Travel', NULL, '{"2027":800}')`,
    [tenantId, project, services],
  );
  return { tenantId, fr, es, project, request, lines, software, services, people, lena, external, internal, roleId };
}

const service = costsService;

const figures = (rows: Array<[number, number, number, number]>) => rows.map(([year, estimate, actual, at_completion]) => ({ year, estimate, actual, at_completion }));
const amounts = (rows: Array<[number, number]>) => rows.map(([year, amount]) => ({ year, amount }));

function projectCosts(runner: QueryRunner, w: World, view: 'reader' | 'detailed'): Promise<RecordCosts> {
  return service(runner).projectCosts(w.tenantId, w.project, view, { manager: runner.manager, today: TODAY });
}

/** The figures of the header, with every line read (a person with access to all data). */
async function testTheFigures(runner: QueryRunner, w: World) {
  // The share of A in 2026 entered as an amount after the percentage: the amount wins (D2).
  await runner.query(`UPDATE portfolio_project_opex SET shares = '{"2026":{"amount":3000}}' WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lines.A]);
  const answer = await projectCosts(runner, w, 'detailed');
  assert.deepEqual(answer.years, [2026, 2027]);
  assert.deepEqual(answer.budget_column, { key: 'planned', label: 'Budget' });
  const byName = new Map(answer.lines.map((line) => [line.product_name, line]));
  assert.deepEqual([...byName.keys()], ['Line A', 'Line B', 'Line C', 'Line D']);
  assert.deepEqual(byName.get('Line A')!.years, [
    // 3 000 of 10 000 entered: 30 %.
    { year: 2026, line_amount: 10000, share: { amount: 3000 }, pct: 30, amount: 3000 },
    // No share: the whole line.
    { year: 2027, line_amount: 12000, share: null, pct: 100, amount: 12000 },
  ]);
  // B's part stays whole; it counts its part less Bob's estimate, and less his cost at completion (R27).
  assert.deepEqual(byName.get('Line B')!.years, [
    { year: 2026, line_amount: 4000, share: null, pct: 100, amount: 4000, counted: { estimate: 0, at_completion: 0 } },
    { year: 2027, line_amount: null, share: null, pct: 100, amount: 0, counted: { estimate: 0, at_completion: 0 } },
  ]);
  assert.equal(byName.get('Line C')!.source, 'budget_file', 'C names the project');
  assert.deepEqual(byName.get('Line C')!.years.map((entry) => entry.amount), [2000, 0], 'C counted whole (E3-6)');
  assert.deepEqual(byName.get('Line D')!.years[0], { year: 2026, line_amount: 6000, share: { pct: 50 }, pct: 50, amount: 3000 });
  assert.deepEqual([...byName.values()].map((line) => line.category_id), [w.software, null, w.services, null]);
  assert.deepEqual(byName.get('Line B')!.covered_user_ids, [w.people.bob]);
  assert.equal(byName.get('Line C')!.covered_user_ids, undefined, 'a line of the budget file covers no one');

  assert.deepEqual(answer.items.map((item) => [item.label, item.category_id, item.years]), [
    ['Training', w.services, amounts([[2026, 1200]])],
    ['Travel', null, amounts([[2027, 800]])],
  ]);
  // Bob covered, with a daily cost: valued on his own row (R27).
  const bob = answer.blocks.flatMap((block) => block.people ?? []).find((person) => person.user_id === w.people.bob)!;
  assert.equal(bob.covered, true);
  assert.deepEqual(bob.years.map((entry) => [entry.year, entry.estimate, entry.actual, entry.at_completion]), [[2026, 4000, 1600, 2888], [2027, 4000, 0, 5112]]);
  assert.deepEqual(answer.time_totals, figures([[2026, 6500, 2100, 4294], [2027, 6500, 0, 8706]]));
  assert.deepEqual(answer.totals, figures([[2026, 15700, 2100, 13494], [2027, 19300, 0, 21506]]));
  // The lines and the entered costs apart, each by cost nature.
  assert.deepEqual(answer.natures, [
    { origin: 'lines', category_id: w.software, years: amounts([[2026, 3000], [2027, 12000]]) },
    { origin: 'lines', category_id: w.services, years: amounts([[2026, 2000], [2027, 0]]) },
    { origin: 'lines', category_id: null, years: amounts([[2026, 3000], [2027, 0]]) },
    { origin: 'items', category_id: w.services, years: amounts([[2026, 1200], [2027, 0]]) },
    { origin: 'items', category_id: null, years: amounts([[2026, 0], [2027, 800]]) },
  ]);
  assert.deepEqual(answer.nature_dimension?.values.map((value) => value.name), ['Software', 'Services']);
  assert.equal(answer.hidden_lines, null, 'nothing hidden from a person with access to all data');
  assert.deepEqual(answer.team?.map((member) => member.first_name), ['Alice', 'Bob']);
}

/** The reader of the costs: lines, shares and entered costs, never a person (no team, no covered members). */
async function testTheReader(runner: QueryRunner, w: World) {
  const answer = await projectCosts(runner, w, 'reader');
  assert.deepEqual(answer.totals, figures([[2026, 15700, 2100, 13494], [2027, 19300, 0, 21506]]));
  const text = JSON.stringify(answer);
  for (const value of [w.people.alice, w.people.bob, 'Alice', 'Bob', 'covered_user_ids', '"team"', 'people']) {
    assert.ok(!text.includes(value), `the reader's answer never holds ${value}`);
  }
}

/** A covered person who leaves the team counts again (X5b §5). */
async function testCoveredLeavesTheTeam(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT left_team');
  await runner.query(`DELETE FROM portfolio_project_team WHERE tenant_id = $1 AND project_id = $2 AND user_id = $3`, [w.tenantId, w.project, w.people.bob]);
  const answer = await projectCosts(runner, w, 'detailed');
  // Bob's time stays on his row; B no longer gives up anything for him.
  assert.deepEqual(answer.time_totals, figures([[2026, 6500, 2100, 4294], [2027, 6500, 0, 8706]]));
  const b = answer.lines.find((line) => line.id === w.lines.B)!;
  assert.deepEqual(b.covered_user_ids, [], 'the stored id no longer counts');
  assert.ok(b.years.every((entry) => entry.counted === undefined), 'B counts whole');
  await runner.query('ROLLBACK TO SAVEPOINT left_team');
}

/** The column designated for the projects is read instead of the default one (D6); a hidden one is not. */
async function testTheProjectColumn(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT project_column');
  await runner.query(`UPDATE tenants SET metadata = jsonb_set(metadata, '{budget_columns}', '{"project_column":"committed"}') WHERE id = $1`, [w.tenantId]);
  let answer = await projectCosts(runner, w, 'detailed');
  assert.equal(answer.budget_column.key, 'committed');
  // The committed column holds half of each line: A 2027 is 6 000, its 2026 share stays 3 000 (an amount).
  const a = answer.lines.find((line) => line.id === w.lines.A)!;
  assert.deepEqual(a.years.map((entry) => [entry.line_amount, entry.pct, entry.amount]), [[5000, 60, 3000], [6000, 100, 6000]]);
  await runner.query(
    `UPDATE tenants SET metadata = jsonb_set(metadata, '{budget_columns}', '{"project_column":"forecast"}') WHERE id = $1`,
    [w.tenantId],
  );
  answer = await projectCosts(runner, w, 'detailed');
  assert.equal(answer.budget_column.key, 'planned', 'a hidden column falls back to the default one');
  await runner.query('ROLLBACK TO SAVEPOINT project_column');
}

/** The supplier of a line goes only to a reader of the budget (C9); the reference, the name and the share stay. */
async function testTheSupplier(runner: QueryRunner, w: World) {
  const read = (readsBudget: boolean) => service(runner).projectCosts(w.tenantId, w.project, 'detailed', { manager: runner.manager, today: TODAY, readsBudget });
  const a = (answer: RecordCosts) => answer.lines.find((line) => line.id === w.lines.A)!;
  assert.equal(a(await read(true)).supplier_name, 'Acme Supplies');
  const without = await read(false);
  assert.deepEqual([a(without).supplier_name, a(without).item_number, a(without).product_name, a(without).years[0].amount], [null, 1, 'Line A', 3000]);
  assert.ok(!JSON.stringify(without).includes('Acme'), 'no supplier anywhere');
}

/** A project with an end and no start spans from today's year to its end's (E3-9 is the case without any date). */
async function testOnlyAnEnd(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT only_end');
  await runner.query(`UPDATE portfolio_projects SET planned_start = NULL WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
  const answer = await projectCosts(runner, w, 'detailed');
  // A counts in 2026 (its 3 000) and in 2027 (the whole 12 000), as with both dates.
  const a = answer.lines.find((line) => line.id === w.lines.A)!;
  assert.deepEqual(a.years.map((entry) => [entry.year, entry.amount]), [[2026, 3000], [2027, 12000]]);
  await runner.query('ROLLBACK TO SAVEPOINT only_end');
}

/** Without the cost nature dimension, everything is unclassified. */
async function testNoNatureDimension(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT nature');
  await runner.query(`UPDATE analytics_axes SET code = 'other' WHERE tenant_id = $1 AND code = 'cost_pool'`, [w.tenantId]);
  const answer = await projectCosts(runner, w, 'detailed');
  assert.equal(answer.nature_dimension, null);
  assert.deepEqual(answer.natures.map((group) => [group.origin, group.category_id]), [['lines', null], ['items', null]]);
  assert.deepEqual(answer.natures.map((group) => group.years), [amounts([[2026, 8000], [2027, 12000]]), amounts([[2026, 1200], [2027, 800]])]);
  await runner.query('ROLLBACK TO SAVEPOINT nature');
}

/**
 * A person limited to the French company (E3-5): the total stays whole, the lines outside her access
 * go on one row with their amount, and nothing in the answer names them.
 */
async function testTheLimitedPerson(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT limited');
  try {
    assert.equal(await applyDataAccess(runner, w.lena), 'limited');
    const answer = await projectCosts(runner, w, 'detailed');
    assert.deepEqual(answer.lines.map((line) => line.product_name), ['Line A', 'Line B']);
    assert.deepEqual(answer.hidden_lines, { count: 2, years: amounts([[2026, 5000], [2027, 0]]), fx_missing: false });
    assert.deepEqual(answer.totals, figures([[2026, 15700, 2100, 13494], [2027, 19300, 0, 21506]]), 'the total stays whole');
    assert.deepEqual(answer.natures, [
      { origin: 'lines', category_id: w.software, years: amounts([[2026, 3000], [2027, 12000]]) },
      { origin: 'lines', category_id: null, years: amounts([[2026, 0], [2027, 0]]) },
      { origin: 'items', category_id: w.services, years: amounts([[2026, 1200], [2027, 0]]) },
      { origin: 'items', category_id: null, years: amounts([[2026, 0], [2027, 800]]) },
    ]);
    const text = JSON.stringify(answer);
    for (const value of [w.lines.C, w.lines.D, 'Line C', 'Line D', '"item_number":3', '"item_number":4']) {
      assert.ok(!text.includes(value), `the answer never names a hidden line (${value})`);
    }
    // Her role is back: a line outside her access stays unreadable after the read.
    const [row] = await runner.query(`SELECT count(*)::int AS n FROM spend_items WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [w.tenantId, [w.lines.C, w.lines.D]]);
    assert.equal(row.n, 0);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT limited');
  }
}

/**
 * Alice covered by D, which Lena does not read (C8): the total still leaves Alice's time out for
 * everyone, and Lena's answer says the cover comes from a line she does not see; Bob, covered by B,
 * which she reads, does not. A person with access to all data sees no such mark.
 */
async function testCoveredByAHiddenLine(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT covered_hidden');
  try {
    await runner.query(`UPDATE portfolio_project_opex SET covered_user_ids = $3 WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lines.D, JSON.stringify([w.people.alice])]);
    const covers = async () => (await projectCosts(runner, w, 'detailed')).blocks.flatMap((block) => block.people ?? [])
      .map((person) => [person.first_name, person.covered ?? false, person.covered_by_hidden ?? false]);
    assert.deepEqual(await covers(), [['Alice', true, false], ['Bob', true, false]]);
    await applyDataAccess(runner, w.lena);
    assert.deepEqual(await covers(), [['Alice', true, true], ['Bob', true, false]]);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT covered_hidden');
  }
}

/**
 * A year without a share takes the last percentage entered for an earlier year. Line A, over 2026 to
 * 2029: 10 000, 12 000, 20 000, no version in 2029. Bob (4 000 estimated in 2026) is covered by A only.
 */
async function testTheShareCarriedOver(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT carried');
  await runner.query(`UPDATE portfolio_projects SET planned_end = '2029-12-31' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project]);
  const version = await one(runner,
    `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, 'Budget 2028', '2028-01-01', 2028) RETURNING id`, [w.tenantId, w.lines.A]);
  await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, '2028-01-01', 20000)`, [w.tenantId, version]);
  await runner.query(`UPDATE portfolio_project_opex SET covered_user_ids = '[]' WHERE tenant_id = $1`, [w.tenantId]);
  const lineA = async (shares: object) => {
    await runner.query(`UPDATE portfolio_project_opex SET shares = $3 WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lines.A, JSON.stringify(shares)]);
    const answer = await projectCosts(runner, w, 'detailed');
    return answer.lines.find((line) => line.product_name === 'Line A')!.years;
  };
  const read = async (shares: object) => (await lineA(shares)).map((entry) => [entry.year, entry.amount, entry.pct, entry.share_from ?? null]);

  assert.deepEqual(await read({ 2026: { pct: 5 } }), [[2026, 500, 5, null], [2027, 600, 5, 2026], [2028, 1000, 5, 2026], [2029, 0, 5, 2026]],
    'the percentage of 2026 counts for the years after it; a year without a version counts 0');
  assert.deepEqual(await read({ 2026: { pct: 5 }, 2027: { amount: 3000 } }), [[2026, 500, 5, null], [2027, 3000, 25, null], [2028, 1000, 5, 2026], [2029, 0, 5, 2026]],
    'an amount counts for its year only: the year after it goes back to the percentage before it');
  assert.deepEqual(await read({ 2026: { pct: 5 }, 2027: { pct: 100 } }), [[2026, 500, 5, null], [2027, 12000, 100, null], [2028, 20000, 100, 2027], [2029, 0, 100, 2027]],
    '100 % counts the whole line again, from its year on');
  assert.deepEqual(await read({ 2028: { pct: 25 } }), [[2026, 10000, 100, null], [2027, 12000, 100, null], [2028, 5000, 25, null], [2029, 0, 25, 2028]],
    'the years before the first share count the whole line');
  assert.deepEqual(await read({ 2026: { amount: 3000 } }), [[2026, 3000, 30, null], [2027, 12000, 100, null], [2028, 20000, 100, null], [2029, 0, 100, null]],
    'an amount alone is carried nowhere');
  assert.deepEqual((await lineA({ 2026: { pct: 5 } }))[1], { year: 2027, line_amount: 12000, share: { pct: 5 }, share_from: 2026, pct: 5, amount: 600 });
  // A share of a year before the project counts for the project's years.
  assert.deepEqual((await read({ 2024: { pct: 10 } })).slice(1, 3), [[2026, 1000, 10, 2024], [2027, 1200, 10, 2024]]);

  // A covered member's time comes off the part carried over: 50 % of 12 000, less Bob's 2027 estimate.
  await runner.query(`UPDATE portfolio_project_opex SET covered_user_ids = $3 WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lines.A, JSON.stringify([w.people.bob])]);
  const covered = await lineA({ 2026: { pct: 50 } });
  const bob = (await projectCosts(runner, w, 'detailed')).blocks.flatMap((block) => block.people ?? []).find((person) => person.user_id === w.people.bob)!;
  const estimate = bob.years.find((entry) => entry.year === 2027)!.estimate;
  assert.ok(estimate > 0);
  assert.equal(covered[1].amount, 6000);
  assert.equal(covered[1].counted?.estimate, 6000 - estimate);
  await runner.query('ROLLBACK TO SAVEPOINT carried');

  // A request: the share of last year counts for the current one.
  await runner.query('SAVEPOINT carried_request');
  await runner.query(`INSERT INTO portfolio_request_opex (tenant_id, request_id, opex_id, shares) VALUES ($1, $2, $3, '{"2025":{"pct":5}}')`, [w.tenantId, w.request, w.lines.A]);
  const request = await service(runner).requestCosts(w.tenantId, w.request, 'detailed', { manager: runner.manager, today: TODAY });
  assert.deepEqual(request.lines[0].years.map((entry) => [entry.year, entry.amount, entry.share_from ?? null]), [[2025, 0, null], [2026, 500, 2025]]);
  await runner.query('ROLLBACK TO SAVEPOINT carried_request');
}

/** A request: its lines and entered costs on the current year and on the years entered by hand. */
async function testTheRequest(runner: QueryRunner, w: World) {
  await runner.query(`INSERT INTO portfolio_request_opex (tenant_id, request_id, opex_id, shares) VALUES ($1, $2, $3, '{"2027":{"pct":25}}')`, [w.tenantId, w.request, w.lines.A]);
  await runner.query(`INSERT INTO portfolio_cost_items (tenant_id, request_id, label, amounts) VALUES ($1, $2, 'Licences', '{"2028":500}')`, [w.tenantId, w.request]);
  const answer = await service(runner).requestCosts(w.tenantId, w.request, 'detailed', { manager: runner.manager, today: TODAY });
  // 2026: A whole (10 000); 2027 entered: 25 % of 12 000 = 3 000; 2028: the entered cost.
  assert.deepEqual(answer.years, [2026, 2027, 2028]);
  assert.deepEqual(answer.lines.map((line) => line.years.map((entry) => [entry.year, entry.amount])), [[[2026, 10000], [2027, 3000]]]);
  assert.deepEqual(answer.totals, figures([[2026, 10000, 0, 10000], [2027, 3000, 0, 3000], [2028, 500, 0, 500]]));
}

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const w = await seedWorld(runner);
    await testTheFigures(runner, w);
    await testTheReader(runner, w);
    await testCoveredLeavesTheTeam(runner, w);
    await testTheProjectColumn(runner, w);
    await testNoNatureDimension(runner, w);
    await testOnlyAnEnd(runner, w);
    await testTheSupplier(runner, w);
    await testTheLimitedPerson(runner, w);
    await testCoveredByAHiddenLine(runner, w);
    await testTheShareCarriedOver(runner, w);
    await testTheRequest(runner, w);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('portfolio-costs-lines.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
