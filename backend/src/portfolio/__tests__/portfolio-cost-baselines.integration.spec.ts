// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { RecordHistoryService } from '../../audit/record-history.service';
import { ItemNumberService } from '../../common/item-number.service';
import { closeMarkdownWorkers } from '../../common/markdown-worker';
import { managedDocumentServices } from '../../common/creation/__tests__/creation-cancel.fixtures';
import { applyDataAccess } from '../../data-access/data-access';
import { PortfolioProjectsCrudService } from '../services/portfolio-projects-crud.service';
import { PortfolioStatusService } from '../services/portfolio-status.service';
import { PortfolioCostBaselinesService, type ProjectCosts } from '../portfolio-cost-baselines.service';
import { costsService as realCostsService } from './costs.fixtures';

// The budget of a project and its variance, on a real database, every figure set by hand.
// One transaction, rolled back.
//
// Today is 2026-10-01; the project is planned from 2026-01-01 to 2026-12-31 (one fiscal year),
// progress 0. Rates: Internal 500, External 800. IT estimate 20 days, shared 50/50 by Alice
// (Internal) and Bob (External): 10 days each. Nothing logged.
//   time        Alice 10 d x 500 = 5 000     Bob 10 d x 800 = 8 000
//   line A      France, 2026: 10 000, linked, share 10 % -> 1 000 ("Software")
//   line B      Spain,  2026:  6 000, linked, share 50 % -> 3 000
//   entered     "Training", 2026: 1 200
//   budget      5 000 + 8 000 + 1 000 + 3 000 + 1 200 = 18 200
//
// Then: the Internal rate goes to 600, B's share to 60 %, an entered cost "Licences" 2 500 is added,
// A is unlinked. The budget stays 18 200 (E3-1). At completion (nothing logged, progress 0: the
// whole estimate remains, on 2026):
//   Alice 10 d x 600 = 6 000 (+1 000)   Bob 8 000 (0)   B 3 600 (+600)   A 0 (-1 000)
//   Training 1 200 (0)   Licences 2 500 (+2 500, appeared)
//   at completion 21 300; variance 21 300 - 18 200 = +3 100 = 2 500 + 1 000 - 1 000 + 600;
//   17.03 % of the budget (3 100 / 18 200 = 17.0329...).
//
// Lena reads the lines paid by the French company only (limited data access): B goes on the row
// outside her access, in the budget (3 000) as today (3 600): one cause of +600, "1 line".
// A deleted since the photo: outside her access too, the row then holds A and B: budget 4 000,
// today 3 600, a cause of -400 for 2 lines; a person with access to all data still sees A by name.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const TODAY = '2026-10-01';

/** The costs service on TODAY: a budget frozen by a move reads the clock, like the routes. */
function costsService(runner: QueryRunner) {
  const costs = realCostsService(runner);
  const whole = costs.wholeProjectCosts.bind(costs);
  costs.wholeProjectCosts = (tenantId, projectId, opts) => whole(tenantId, projectId, { today: TODAY, ...opts });
  return costs;
}

type World = {
  tenantId: string;
  project: string;
  lines: Record<'A' | 'B', string>;
  people: Record<'alice' | 'bob', string>;
  /** An organisation-wide person who moves the project. */
  ada: string;
  /** Limited to the French company, read and edit. */
  lena: string;
  internal: string;
  roleId: string;
  companies: Record<'fr' | 'es', string>;
};

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return row.id as string;
}

/** A budget line of 2026, on the budget column, paid by `companyId`. */
async function insertLine(runner: QueryRunner, tenantId: string, name: string, companyId: string, amount: number, itemNumber: number, currency = 'EUR'): Promise<string> {
  const id = await one(
    runner,
    `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number, paying_company_id)
     VALUES ('opex', $1, $2, $3, '2026-01-01', $4, $5) RETURNING id`,
    [tenantId, name, currency, itemNumber, companyId],
  );
  const version = await one(
    runner,
    `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, 'Budget 2026', '2026-01-01', 2026) RETURNING id`,
    [tenantId, id],
  );
  await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, '2026-01-01', $3)`, [tenantId, version, amount]);
  return id;
}

async function seedWorld(runner: QueryRunner): Promise<World> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `costs-baseline-${tag}`, `Costs baseline ${tag}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const company = (name: string) => one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId, `${name} ${tag}`]);
  const fr = await company('France');
  const es = await company('Spain');
  const roleId = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Baseline spec', 'spec') RETURNING id`, [tenantId]);
  const person = (first: string) => one(
    runner,
    `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name) VALUES ($1, $2, $3, 'enabled', $4, 'Spec') RETURNING id`,
    [tenantId, `${first.toLowerCase()}-${tag}@example.invalid`, roleId, first],
  );
  const people = { alice: await person('Alice'), bob: await person('Bob') };
  const ada = await person('Ada');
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
  const software = await one(runner, `INSERT INTO analytics_categories (tenant_id, axis_id, name, sort_order) VALUES ($1, $2, 'Software', 0) RETURNING id`, [tenantId, axis]);

  const project = await one(
    runner,
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_start, planned_end, estimated_effort_it, execution_progress, it_effort_allocation_mode)
     VALUES ($1, 1, 'Budgeted project', 'planned', '2026-01-01', '2026-12-31', 20, 0, 'manual') RETURNING id`,
    [tenantId],
  );
  for (const user of [people.alice, people.bob]) {
    await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [tenantId, project, user]);
    await runner.query(
      `INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct) VALUES ($1, $2, $3, 'it', 50)`,
      [tenantId, project, user],
    );
  }
  const lines = { A: await insertLine(runner, tenantId, 'Line A', fr, 10000, 1), B: await insertLine(runner, tenantId, 'Line B', es, 6000, 2) };
  await runner.query(`INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [tenantId, lines.A, axis, software]);
  await runner.query(
    `INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, shares) VALUES ($1, $2, $3, '{"2026":{"pct":10}}'), ($1, $2, $4, '{"2026":{"pct":50}}')`,
    [tenantId, project, lines.A, lines.B],
  );
  await runner.query(`INSERT INTO portfolio_cost_items (tenant_id, project_id, label, amounts) VALUES ($1, $2, 'Training', '{"2026":1200}')`, [tenantId, project]);
  return { tenantId, project, lines, people, ada, lena, internal, roleId, companies: { fr, es } };
}

const notifications = { getProjectRecipients: async () => [], notifyStatusChange: () => undefined, notifyComment: () => undefined, notifyTeamAdded: () => undefined } as any;

function crudFor(runner: QueryRunner, baselines = new PortfolioCostBaselinesService(costsService(runner))) {
  return new PortfolioProjectsCrudService(
    undefined as any,
    undefined as any,
    new AuditService(runner.manager.getRepository(AuditLog)),
    undefined as any,
    notifications,
    new ItemNumberService() as any,
    managedDocumentServices(runner.manager),
    baselines,
  );
}

function statusFor(runner: QueryRunner) {
  return new PortfolioStatusService(undefined as any, undefined as any, notifications, new AuditService(runner.manager.getRepository(AuditLog)), new PortfolioCostBaselinesService(costsService(runner)));
}

const baselines = (runner: QueryRunner) => new PortfolioCostBaselinesService(costsService(runner));
const ALL_RIGHTS = { member: true, admin: true };

function read(runner: QueryRunner, w: World, view: 'reader' | 'detailed', projectId = w.project, rights = ALL_RIGHTS): Promise<ProjectCosts> {
  return baselines(runner).projectCosts(w.tenantId, projectId, view, { manager: runner.manager, today: TODAY }, rights);
}

async function photos(runner: QueryRunner, w: World, projectId = w.project): Promise<Array<{ kind: string; total: number; created_by: string | null; detail: any }>> {
  return runner.query(
    `SELECT kind, total::float8 AS total, created_by::text AS created_by, detail FROM portfolio_project_cost_baselines
      WHERE tenant_id = $1 AND project_id = $2 ORDER BY created_at`,
    [w.tenantId, projectId],
  );
}

/**
 * Runs `work` as Lena, in a savepoint rolled back after it. The runner remembers the mode its last
 * `applyDataAccess` set until its transaction ends: Ada's access is applied again after.
 */
async function asLena<T>(runner: QueryRunner, w: World, work: () => Promise<T>): Promise<T> {
  await runner.query('SAVEPOINT as_lena');
  try {
    assert.equal(await applyDataAccess(runner, w.lena), 'limited');
    return await work();
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT as_lena');
    assert.equal(await applyDataAccess(runner, w.ada), 'all');
  }
}

async function refusedCode(work: () => Promise<unknown>): Promise<{ code: string; params: unknown }> {
  try {
    await work();
  } catch (error) {
    assert.ok(error instanceof ConflictException, `a 409, got ${error}`);
    const body = error.getResponse() as any;
    return { code: body.code, params: body.params };
  }
  return assert.fail('refused');
}

/** A calculation that fails undoes the move: the error reaches the request, which rolls back. */
async function testAFailureUndoesTheMove(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT failing');
  const failing = new PortfolioCostBaselinesService({ wholeProjectCosts: async () => { throw new Error('the calculation failed'); } } as any);
  await assert.rejects(() => crudFor(runner, failing).update(w.project, { status: 'in_progress' } as any, w.tenantId, w.ada, { manager: runner.manager }), /the calculation failed/);
  await runner.query('ROLLBACK TO SAVEPOINT failing');
  const [project] = await runner.query(`SELECT status, baseline_start_date FROM portfolio_projects WHERE id = $1`, [w.project]);
  assert.deepEqual([project.status, project.baseline_start_date], ['planned', null]);
  assert.equal((await photos(runner, w)).length, 0);
}

/**
 * Lena moves the project (E3-12): the photo holds every line, B included, though her transaction
 * reads only the French company's; she reads it masked, as the live costs.
 */
async function testTheLimitedPersonTakesAWholePhoto(runner: QueryRunner, w: World) {
  await asLena(runner, w, async () => {
    await crudFor(runner).update(w.project, { status: 'in_progress' } as any, w.tenantId, w.lena, { manager: runner.manager });
    const [photo] = await photos(runner, w);
    assert.equal(photo.total, 18200, 'the whole budget');
    assert.deepEqual(photo.detail.lines.map((line: any) => line.product_name), ['Line A', 'Line B'], 'B is in the photo');
    assert.equal(photo.created_by, w.lena);
    const answer = await read(runner, w, 'detailed');
    assert.equal(answer.budget.state, 'frozen');
    if (answer.budget.state !== 'frozen') return;
    assert.equal(answer.budget.baseline.total, 18200);
    assert.deepEqual(answer.budget.baseline.lines.map((line) => line.product_name), ['Line A']);
    assert.deepEqual(answer.budget.baseline.hidden_lines, { count: 1, years: [{ year: 2026, amount: 3000 }], fx_missing: false });
    assert.deepEqual(answer.budget.baseline.years, [{ year: 2026, amount: 18200 }], 'the budget stays whole');
    const text = JSON.stringify(answer.budget);
    for (const value of [w.lines.B, 'Line B', '"item_number":2']) assert.ok(!text.includes(value), `never ${value}`);
  });
}

/** One photo, and one only, at the first move to In progress, by either status write. */
async function testOnePhotoAtTheFirstMove(runner: QueryRunner, w: World) {
  const crud = crudFor(runner);
  assert.equal((await read(runner, w, 'detailed')).budget.state, 'not_frozen');
  await crud.update(w.project, { status: 'in_progress' } as any, w.tenantId, w.ada, { manager: runner.manager });
  const status = statusFor(runner);
  const decide = (newStatus: string) => status.addComment(w.project, 'Decision', null, w.tenantId, w.ada, { manager: runner.manager, isDecision: true, newStatus });
  await decide('on_hold');
  await decide('in_progress');
  await crud.update(w.project, { status: 'in_testing' } as any, w.tenantId, w.ada, { manager: runner.manager });
  await crud.update(w.project, { status: 'in_progress' } as any, w.tenantId, w.ada, { manager: runner.manager });
  const stored = await photos(runner, w);
  assert.deepEqual(stored.map((photo) => [photo.kind, photo.total, photo.created_by]), [['first', 18200, w.ada]]);
  // Amounts only: no rate, no person's day; the days without a rate as one total (P41).
  const { unrated_days: unrated, ...rest } = stored[0].detail;
  assert.equal(unrated, 0);
  const detail = JSON.stringify(rest);
  for (const key of ['daily_rate', 'rate_origin', '_days', 'supplier_name']) assert.ok(!detail.includes(key), `the photo holds no ${key}`);

  // The decision path alone: a project of its own, moved by a decision.
  await runner.query('SAVEPOINT by_decision');
  try {
    await runner.query(`DELETE FROM portfolio_project_cost_baselines WHERE tenant_id = $1`, [w.tenantId]);
    await runner.query(`UPDATE portfolio_projects SET status = 'planned', baseline_start_date = NULL, baseline_end_date = NULL WHERE id = $1`, [w.project]);
    await decide('in_progress');
    assert.deepEqual((await photos(runner, w)).map((photo) => photo.kind), ['first']);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT by_decision');
  }
}

/** Freeze by hand and take again, by status and by level (E3-11). */
async function testTheGestures(runner: QueryRunner, w: World) {
  // A project under way from the import: baseline dates and effort, no photo.
  const [imported] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_start, planned_end, estimated_effort_it, baseline_start_date, baseline_end_date, baseline_effort_it)
     VALUES ($1, 2, 'Imported project', 'in_progress', '2026-01-01', '2026-12-31', 0, '2025-06-01', '2025-12-31', 7) RETURNING id`,
    [w.tenantId],
  );
  const [closed] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, 3, 'Closed project', 'done') RETURNING id`,
    [w.tenantId],
  );
  const service = baselines(runner);
  const opts = { manager: runner.manager, userId: w.ada };
  const budget = async (projectId: string, rights: { member: boolean; admin: boolean }) => (await read(runner, w, 'reader', projectId, rights)).budget;

  assert.deepEqual(await budget(imported.id, { member: true, admin: false }), { state: 'not_frozen', can_freeze: true });
  assert.deepEqual(await budget(imported.id, { member: false, admin: false }), { state: 'not_frozen', can_freeze: false }, 'a reader of the costs has no gesture');
  assert.deepEqual(await budget(closed.id, { member: true, admin: true }), { state: 'not_frozen', can_freeze: false }, 'no gesture on a project done');
  assert.deepEqual(await refusedCode(() => service.freeze(w.tenantId, closed.id, opts)), { code: 'COST_BASELINE_STATUS', params: { status: 'done' } });
  assert.deepEqual(await refusedCode(() => service.redo(w.tenantId, imported.id, opts)), { code: 'COST_BASELINE_MISSING', params: {} });

  const frozen = await service.freeze(w.tenantId, imported.id, opts);
  assert.deepEqual([frozen.kind, frozen.total], ['manual', 0]);
  assert.deepEqual(await refusedCode(() => service.freeze(w.tenantId, imported.id, opts)), { code: 'COST_BASELINE_EXISTS', params: {} });
  let state = await budget(imported.id, { member: true, admin: false });
  assert.equal(state.state === 'frozen' && state.can_redo, false, 'only an administrator takes it again');
  state = await budget(imported.id, { member: true, admin: true });
  assert.ok(state.state === 'frozen' && state.can_redo);
  // A budget of 0: no percentage.
  assert.ok(state.state === 'frozen' && state.variance?.pct === null && state.variance.amount === 0);

  await runner.query(`UPDATE portfolio_projects SET estimated_effort_it = 4, it_lead_id = $2 WHERE id = $1`, [imported.id, w.people.alice]);
  const redone = await service.redo(w.tenantId, imported.id, opts);
  // Alice leads: the whole 4 days x 500.
  assert.deepEqual([redone.kind, redone.total], ['redone', 2000]);
  const [kept] = await runner.query(`SELECT baseline_start_date::text AS start, baseline_end_date::text AS "end", baseline_effort_it::float8 AS effort FROM portfolio_projects WHERE id = $1`, [imported.id]);
  assert.deepEqual(kept, { start: '2025-06-01', end: '2025-12-31', effort: 7 }, 'neither the baseline dates nor the effort move');
  state = await budget(imported.id, { member: true, admin: true });
  assert.ok(state.state === 'frozen' && state.baseline.kind === 'redone' && state.baseline.total === 2000, 'the latest photo is the budget');
  assert.deepEqual((await photos(runner, w, imported.id)).map((photo) => photo.kind), ['manual', 'redone'], 'the earlier photo stays');

  // Imported under way without a baseline, frozen by hand, then paused and resumed: the move stores the
  // baseline dates, and the photo frozen by hand stays the only one.
  const [bare] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_start, planned_end, estimated_effort_it)
     VALUES ($1, 4, 'Imported without baseline', 'in_progress', '2026-01-01', '2026-12-31', 0) RETURNING id`,
    [w.tenantId],
  );
  await service.freeze(w.tenantId, bare.id, opts);
  const crud = crudFor(runner);
  await crud.update(bare.id, { status: 'on_hold' } as any, w.tenantId, w.ada, { manager: runner.manager });
  await crud.update(bare.id, { status: 'in_progress' } as any, w.tenantId, w.ada, { manager: runner.manager });
  const [resumed] = await runner.query(`SELECT baseline_start_date::text AS start FROM portfolio_projects WHERE id = $1`, [bare.id]);
  assert.equal(resumed.start, '2026-01-01', 'the move stored the baseline dates');
  assert.deepEqual((await photos(runner, w, bare.id)).map((photo) => photo.kind), ['manual'], 'no second photo');

  await runner.query(`UPDATE portfolio_projects SET status = 'cancelled' WHERE id = $1`, [imported.id]);
  assert.deepEqual(await refusedCode(() => service.redo(w.tenantId, imported.id, opts)), { code: 'COST_BASELINE_STATUS', params: { status: 'cancelled' } });
  state = await budget(imported.id, { member: true, admin: true });
  assert.ok(state.state === 'frozen' && !state.can_redo);
}

/** The variance and its causes after a rate, a share, an entered cost and an unlinked line. */
async function testTheVariance(runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT variance');
  try {
    await runner.query(`UPDATE portfolio_cost_rates SET daily_rate = 600 WHERE tenant_id = $1 AND employment_type_id = $2`, [w.tenantId, w.internal]);
    await runner.query(`UPDATE portfolio_project_opex SET shares = '{"2026":{"pct":60}}' WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lines.B]);
    const [licences] = await runner.query(`INSERT INTO portfolio_cost_items (tenant_id, project_id, label, amounts) VALUES ($1, $2, 'Licences', '{"2026":2500}') RETURNING id::text AS id`, [w.tenantId, w.project]);
    await runner.query(`DELETE FROM portfolio_project_opex WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lines.A]);

    const detailed = await read(runner, w, 'detailed');
    assert.ok(detailed.budget.state === 'frozen');
    if (detailed.budget.state !== 'frozen') return;
    assert.equal(detailed.budget.baseline.total, 18200, 'a new rate does not move the budget (E3-1)');
    const { causes, ...figures } = detailed.budget.variance!;
    assert.deepEqual(figures, { budget: 18200, at_completion: 21300, amount: 3100, pct: 17.03 });
    assert.deepEqual(causes, [
      { kind: 'item', item_id: licences.id, label: 'Licences', change: 'appeared', budget: 0, at_completion: 2500, amount: 2500 },
      { kind: 'line', line_id: w.lines.A, item_number: 1, nature: 'opex', product_name: 'Line A', change: 'disappeared', budget: 1000, at_completion: 0, amount: -1000 },
      { kind: 'person', user_id: w.people.alice, first_name: 'Alice', last_name: 'Spec', employment_type_id: w.internal, change: 'changed', budget: 5000, at_completion: 6000, amount: 1000 },
      { kind: 'line', line_id: w.lines.B, item_number: 2, nature: 'opex', product_name: 'Line B', change: 'changed', budget: 3000, at_completion: 3600, amount: 600 },
    ]);
    assert.equal(causes.reduce((sum, cause) => sum + cause.amount, 0), 3100, 'the causes add up to the variance');

    // The reader: the time by contract type, never a person nor a rate.
    const reader = await read(runner, w, 'reader');
    assert.ok(reader.budget.state === 'frozen');
    if (reader.budget.state !== 'frozen') return;
    assert.deepEqual(reader.budget.variance!.causes.map((cause) => [cause.kind, cause.amount]), [['item', 2500], ['line', -1000], ['time', 1000], ['line', 600]]);
    assert.deepEqual(reader.budget.variance!.causes[2], { kind: 'time', employment_type_id: w.internal, employment_type_name: 'Internal', change: 'changed', budget: 5000, at_completion: 6000, amount: 1000 });
    const text = JSON.stringify(reader.budget);
    for (const value of [w.people.alice, w.people.bob, 'Alice', 'Bob', 'people', 'user_id', 'covered_user_ids', 'rate']) {
      assert.ok(!text.includes(value), `the reader's budget never holds ${value}`);
    }
    assert.deepEqual(reader.budget.baseline.blocks.map((block) => [block.employment_type_name, block.years]), [
      ['Internal', [{ year: 2026, amount: 5000 }]],
      ['External', [{ year: 2026, amount: 8000 }]],
    ]);

    // Lena: B on the row outside her access, in the budget as today.
    await asLena(runner, w, async () => {
      const limited = await read(runner, w, 'detailed');
      assert.ok(limited.budget.state === 'frozen');
      if (limited.budget.state !== 'frozen') return;
      assert.deepEqual(limited.budget.variance!.causes.map((cause) => [cause.kind, cause.amount]), [['item', 2500], ['line', -1000], ['person', 1000], ['hidden_lines', 600]]);
      assert.deepEqual(limited.budget.variance!.causes[3], { kind: 'hidden_lines', count: 1, change: 'changed', budget: 3000, at_completion: 3600, amount: 600 });
      assert.equal(limited.budget.variance!.amount, 3100);
      const hidden = JSON.stringify(limited.budget);
      for (const value of [w.lines.B, 'Line B']) assert.ok(!hidden.includes(value), `never ${value}`);
    });

    // A deleted since the photo: outside Lena's access; named for a person with access to all data.
    await runner.query(`DELETE FROM spend_items WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.lines.A]);
    const whole = await read(runner, w, 'detailed');
    assert.ok(whole.budget.state === 'frozen' && whole.budget.variance!.causes.some((cause) => cause.kind === 'line' && cause.product_name === 'Line A' && cause.amount === -1000));
    await asLena(runner, w, async () => {
      const limited = await read(runner, w, 'detailed');
      assert.ok(limited.budget.state === 'frozen');
      if (limited.budget.state !== 'frozen') return;
      assert.deepEqual(limited.budget.baseline.hidden_lines, { count: 2, years: [{ year: 2026, amount: 4000 }], fx_missing: false });
      assert.deepEqual(limited.budget.variance!.causes.map((cause) => [cause.kind, cause.amount]), [['item', 2500], ['person', 1000], ['hidden_lines', -400]]);
      assert.equal((limited.budget.variance!.causes[2] as any).count, 2);
      assert.ok(!JSON.stringify(limited.budget).includes('Line A'));
    });
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT variance');
  }
}

/**
 * The reporting currency changed since the photo (P38): the budget keeps its own currency and no
 * variance is computed, amounts in two currencies being never compared.
 */
async function testACurrencyChangedSinceThePhoto(runner: QueryRunner, w: World) {
  const before = await read(runner, w, 'reader');
  assert.ok(before.budget.state === 'frozen' && before.budget.currency_changed === false && before.budget.variance !== null);
  await runner.query('SAVEPOINT currency');
  try {
    await runner.query(`UPDATE tenants SET metadata = jsonb_set(metadata, '{reporting_currency}', '"USD"') WHERE id = $1`, [w.tenantId]);
    const after = await read(runner, w, 'detailed');
    assert.equal(after.currency, 'USD');
    assert.ok(after.budget.state === 'frozen');
    if (after.budget.state !== 'frozen') return;
    assert.equal(after.budget.currency_changed, true);
    assert.equal(after.budget.variance, null, 'no variance across two currencies');
    assert.deepEqual([after.budget.baseline.currency, after.budget.baseline.total], ['EUR', 18200], 'the budget keeps its currency');
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT currency');
  }
}

async function inSavepoint(runner: QueryRunner, name: string, work: () => Promise<void>) {
  await runner.query(`SAVEPOINT ${name}`);
  try {
    await work();
  } finally {
    await runner.query(`ROLLBACK TO SAVEPOINT ${name}`);
  }
}

/** Takes the project's photo again from scratch, frozen by hand by Ada. */
async function freezeAfresh(runner: QueryRunner, w: World) {
  await runner.query(`DELETE FROM portfolio_project_cost_baselines WHERE tenant_id = $1 AND project_id = $2`, [w.tenantId, w.project]);
  await baselines(runner).freeze(w.tenantId, w.project, { manager: runner.manager, userId: w.ada });
}

const frozenBudget = (answer: ProjectCosts) => {
  assert.equal(answer.budget.state, 'frozen');
  return answer.budget as Extract<ProjectCosts['budget'], { state: 'frozen' }>;
};

/**
 * An incomplete photo (P41): a line in a currency without an exchange rate counts 0, the days of a
 * person without a daily cost too. The budget says so, at the same grain for every level; the row
 * outside a limited person's access carries the missing rate as the live costs do.
 */
async function testAnIncompletePhoto(runner: QueryRunner, w: World) {
  assert.equal(frozenBudget(await read(runner, w, 'reader')).incomplete, null, 'a complete photo');
  await inSavepoint(runner, 'incomplete', async () => {
    const usd = await insertLine(runner, w.tenantId, 'Line C', w.companies.es, 3000, 3, 'USD');
    await runner.query(`INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, shares) VALUES ($1, $2, $3, '{}')`, [w.tenantId, w.project, usd]);
    const carl = await one(
      runner,
      `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name) VALUES ($1, $2, $3, 'enabled', 'Carl', 'Spec') RETURNING id`,
      [w.tenantId, `carl-${w.tenantId.slice(0, 8)}@example.invalid`, w.roleId],
    );
    await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [w.tenantId, w.project, carl]);
    await runner.query(`UPDATE portfolio_project_effort_allocations SET allocation_pct = 40 WHERE tenant_id = $1 AND project_id = $2`, [w.tenantId, w.project]);
    await runner.query(
      `INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct) VALUES ($1, $2, $3, 'it', 20)`,
      [w.tenantId, w.project, carl],
    );
    await freezeAfresh(runner, w);
    // Carl: 20 % of 20 days, without a daily cost.
    const incomplete = { fx_missing: true, unrated_days: 4 };
    assert.deepEqual(frozenBudget(await read(runner, w, 'reader')).incomplete, incomplete);
    await asLena(runner, w, async () => {
      const limited = frozenBudget(await read(runner, w, 'detailed'));
      assert.deepEqual(limited.incomplete, incomplete, 'the same grain for every reader');
      assert.deepEqual(limited.baseline.hidden_lines, { count: 2, years: [{ year: 2026, amount: 3000 }], fx_missing: true });
    });
  });
}

/** A person deleted since the photo: marked gone, without a name, in the photo and in the causes. */
async function testADeletedPerson(runner: QueryRunner, w: World) {
  await inSavepoint(runner, 'gone', async () => {
    await runner.query(`DELETE FROM users WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.people.bob]);
    const budget = frozenBudget(await read(runner, w, 'detailed'));
    const person = budget.baseline.blocks.flatMap((block) => block.people ?? []).find((one) => one.user_id === w.people.bob)!;
    assert.deepEqual([person.gone, person.first_name, person.last_name], [true, null, null]);
    const cause = budget.variance!.causes.find((one) => one.kind === 'person' && one.user_id === w.people.bob) as any;
    assert.deepEqual([cause.gone, cause.first_name, cause.last_name, cause.change], [true, null, null, 'disappeared']);
    const alice = budget.baseline.blocks.flatMap((block) => block.people ?? []).find((one) => one.user_id === w.people.alice)!;
    assert.equal(alice.gone, undefined);
  });
}

/** A person covered in the photo only by a line outside the reader's access reads `covered_by_hidden`, as live. */
async function testCoveredByAHiddenLine(runner: QueryRunner, w: World) {
  await inSavepoint(runner, 'covered', async () => {
    await runner.query(
      `UPDATE portfolio_project_opex SET covered_user_ids = jsonb_build_array($3::text) WHERE tenant_id = $1 AND opex_id = $2`,
      [w.tenantId, w.lines.B, w.people.bob],
    );
    await freezeAfresh(runner, w);
    const bobOf = (budget: ReturnType<typeof frozenBudget>) => budget.baseline.blocks.flatMap((block) => block.people ?? []).find((one) => one.user_id === w.people.bob)!;
    const whole = bobOf(frozenBudget(await read(runner, w, 'detailed')));
    assert.deepEqual([whole.covered, whole.covered_by_hidden], [true, undefined]);
    await asLena(runner, w, async () => {
      const limited = bobOf(frozenBudget(await read(runner, w, 'detailed')));
      assert.deepEqual([limited.covered, limited.covered_by_hidden], [true, true]);
    });
  });
}

/** A hidden line replaced by another: one line on each side, so the cause counts 1, never 2. */
async function testAHiddenLineReplaced(runner: QueryRunner, w: World) {
  await inSavepoint(runner, 'replaced', async () => {
    const c = await insertLine(runner, w.tenantId, 'Line C', w.companies.es, 6000, 3);
    await runner.query(`INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, shares) VALUES ($1, $2, $3, '{"2026":{"pct":60}}')`, [w.tenantId, w.project, c]);
    await runner.query(`DELETE FROM portfolio_project_opex WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lines.B]);
    await asLena(runner, w, async () => {
      const hidden = frozenBudget(await read(runner, w, 'detailed')).variance!.causes.find((one) => one.kind === 'hidden_lines');
      assert.deepEqual(hidden, { kind: 'hidden_lines', count: 1, change: 'changed', budget: 3000, at_completion: 3600, amount: 600 });
    });
  });
}

/**
 * P42: any move to In progress of a project without a photo takes it, whether the baseline dates were
 * just stored or already there; a project with a photo never takes another by a status change.
 */
async function testAnyMoveWithoutAPhoto(runner: QueryRunner, w: World) {
  const crud = crudFor(runner);
  const move = (id: string, status: string) => crud.update(id, { status } as any, w.tenantId, w.ada, { manager: runner.manager });
  const [planned] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_start, planned_end, estimated_effort_it, baseline_start_date, baseline_end_date, baseline_effort_it)
     VALUES ($1, 5, 'Imported planned with a baseline', 'planned', '2026-01-01', '2026-12-31', 0, '2025-06-01', '2025-12-31', 7) RETURNING id`,
    [w.tenantId],
  );
  await move(planned.id, 'in_progress');
  assert.deepEqual((await photos(runner, w, planned.id)).map((photo) => photo.kind), ['first'], 'the baseline dates were already there');

  const [under] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_start, planned_end, estimated_effort_it, baseline_start_date, baseline_end_date)
     VALUES ($1, 6, 'Imported in progress', 'in_progress', '2026-01-01', '2026-12-31', 0, '2025-06-01', '2025-12-31') RETURNING id`,
    [w.tenantId],
  );
  assert.equal((await read(runner, w, 'reader', under.id)).budget.state, 'not_frozen', 'imported under way: not frozen');
  await move(under.id, 'on_hold');
  assert.equal((await photos(runner, w, under.id)).length, 0);
  await move(under.id, 'in_progress');
  await move(under.id, 'on_hold');
  await move(under.id, 'in_progress');
  assert.deepEqual((await photos(runner, w, under.id)).map((photo) => photo.kind), ['first'], 'one photo, at the resumption');
}

/** Deleting the person who froze the budget is never refused: the budget stays, without an author. */
async function testTheAuthorDeleted(runner: QueryRunner, w: World) {
  await inSavepoint(runner, 'author', async () => {
    await freezeAfresh(runner, w);
    await runner.query(`DELETE FROM users WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.ada]);
    assert.deepEqual((await photos(runner, w)).map((photo) => [photo.kind, photo.total, photo.created_by]), [['manual', 18200, null]]);
    const budget = frozenBudget(await read(runner, w, 'reader'));
    assert.deepEqual([budget.baseline.taken_by, budget.baseline.total], [null, 18200]);
  });
}

/** The History: one entry per photo, its kind and total, never its detail; closed without the costs right. */
async function testTheHistory(runner: QueryRunner, w: World) {
  const entries = async (permissions: Record<string, string>) => {
    const page = await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: w.ada, isAdmin: false, permissions, manager: runner.manager } as any,
      'portfolio_projects', w.project, { limit: '100' },
    );
    return page.items.filter((item: any) => item.subject.kind === 'cost_baseline');
  };
  assert.deepEqual(await entries({ portfolio_projects: 'reader' }), [], 'nothing without the costs right');
  const shown = await entries({ portfolio_projects: 'reader', portfolio_costs: 'reader' });
  assert.equal(shown.length, 1);
  assert.deepEqual(shown[0].changes.map((change: any) => [change.field, change.after]), [['cost_baseline_kind', 'first'], ['cost_baseline_total', 18200]]);
  const [row] = await runner.query(
    `SELECT after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'portfolio_project_cost_baselines' AND record_id = $2`,
    [w.tenantId, w.project],
  );
  assert.deepEqual(Object.keys(row.after_json).sort(), ['id', 'kind', 'total'], 'never the detail');
}

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const w = await seedWorld(runner);
    await testAFailureUndoesTheMove(runner, w);
    await testTheLimitedPersonTakesAWholePhoto(runner, w);
    await testOnePhotoAtTheFirstMove(runner, w);
    await testTheGestures(runner, w);
    await testTheVariance(runner, w);
    await testACurrencyChangedSinceThePhoto(runner, w);
    await testAnIncompletePhoto(runner, w);
    await testADeletedPerson(runner, w);
    await testCoveredByAHiddenLine(runner, w);
    await testAHiddenLineReplaced(runner, w);
    await testAnyMoveWithoutAPhoto(runner, w);
    await testTheAuthorDeleted(runner, w);
    await testTheHistory(runner, w);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
    await closeMarkdownWorkers();
  }
  console.log('portfolio-cost-baselines.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
