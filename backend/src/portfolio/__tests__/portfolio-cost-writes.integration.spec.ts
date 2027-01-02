// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { applyDataAccess } from '../../data-access/data-access';
import { RecordHistoryService } from '../../audit/record-history.service';
import { hiddenLineCount } from '../../data-access/hidden-links';

// The writes of the costs of a project and of a request, through their routes' handlers, on a real
// database (one transaction, rolled back; each person's write under a savepoint). Line A is paid by
// the French company, line D by the Spanish one. Bob is in the project's team, Carol is not.
// - Mia (costs member, budget reader) links A, sets its 2026 share at 10 %, then at 3 000 (the
//   amount wins), marks Bob covered, enters, changes and deletes a cost; each refusal is coded.
// - Nora (costs member, no right on the budget) cannot link a line (403 on the budget).
// - Lena (costs member, budget reader, data access limited to the French company) cannot link D (it
//   reads as missing), nor set the share of D once linked by Mia: the link is not hers to see (404).
// - A request covers no team member (no route). The conversion of the request carries its shares
//   and entered costs to the project; by Lena, the link to D, which she does not read, stays behind (E3-8), as today.
// - The History of the project shows the shares and entered costs to a reader of the costs, the
//   covered members from the detailed level, and none of them without the costs right.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'portfolio-cost-writes-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; projects: any; requests: any; crud: any };

type World = {
  tenantId: string;
  project: string;
  request: string;
  lineA: string;
  lineD: string;
  software: string;
  foreignValue: string;
  people: Record<'mia' | 'nora' | 'lena' | 'bob' | 'carol', string>;
};

const MEMBER = { portfolio_costs: 'member', portfolio_projects: 'reader', portfolio_requests: 'reader', budget: 'reader' };
const RIGHTS: Record<'mia' | 'nora' | 'lena', Record<string, string>> = {
  mia: MEMBER,
  nora: { portfolio_costs: 'member', portfolio_projects: 'reader', portfolio_requests: 'reader' },
  lena: MEMBER,
};

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for portfolio-cost-writes.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { PortfolioProjectsController } = require('../portfolio-projects.controller');
  const { PortfolioRequestsController } = require('../portfolio-requests.controller');
  const { PortfolioProjectsCrudService } = require('../services/portfolio-projects-crud.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  // The request's purpose document is not seeded: the conversion skips its copy (as request-convert-once does).
  app.get(PortfolioProjectsCrudService).integratedDocuments = { createProjectPurposeFromRequest: async () => undefined };
  return {
    app,
    dataSource: app.get(DataSource),
    projects: app.get(PortfolioProjectsController),
    requests: app.get(PortfolioRequestsController),
    crud: app.get(PortfolioProjectsCrudService),
  };
}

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
    [tenantId, `cost-writes-${tag}`, `Cost writes ${tag}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const company = (name: string) => one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId, `${name} ${tag}`]);
  const fr = await company('France');
  const es = await company('Spain');
  const roleId = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Cost writes spec', 'spec') RETURNING id`, [tenantId]);
  const person = (first: string) => one(
    runner,
    `INSERT INTO users (tenant_id, email, role_id, status, first_name, last_name) VALUES ($1, $2, $3, 'enabled', $4, 'Spec') RETURNING id`,
    [tenantId, `${first.toLowerCase()}-${tag}@example.invalid`, roleId, first],
  );
  const people = { mia: await person('Mia'), nora: await person('Nora'), lena: await person('Lena'), bob: await person('Bob'), carol: await person('Carol') };
  await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE id = $1`, [people.lena]);
  await runner.query(`INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'edit')`, [tenantId, people.lena, fr]);

  const axis = await one(runner, `INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'cost_pool', 'Cost nature') RETURNING id`, [tenantId]);
  const software = await one(runner, `INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, 'Software') RETURNING id`, [tenantId, axis]);
  const otherAxis = await one(runner, `INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'other', 'Other') RETURNING id`, [tenantId]);
  const foreignValue = await one(runner, `INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, 'Elsewhere') RETURNING id`, [tenantId, otherAxis]);

  const project = await one(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name, planned_start, planned_end) VALUES ($1, 9001, 'Written project', '2026-01-01', '2026-12-31') RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [tenantId, project, people.bob]);
  const request = await one(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, 1, 'Written request', 'approved') RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO portfolio_request_team (tenant_id, request_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [tenantId, request, people.bob]);
  const line = async (name: string, companyId: string, number: number) => {
    const id = await one(
      runner,
      `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number, paying_company_id)
       VALUES ('opex', $1, $2, 'EUR', '2026-01-01', $3, $4) RETURNING id`,
      [tenantId, name, number, companyId],
    );
    const version = await one(runner, `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, 'Budget 2026', '2026-01-01', 2026) RETURNING id`, [tenantId, id]);
    await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, '2026-01-01', 10000)`, [tenantId, version]);
    return id;
  };
  return { tenantId, project, request, lineA: await line('Line A', fr, 1), lineD: await line('Line D', es, 2), software, foreignValue, people };
}

const ctxOf = (w: World, runner: QueryRunner, who: 'mia' | 'nora' | 'lena') =>
  ({ tenantId: w.tenantId, userId: w.people[who], permissions: RIGHTS[who], isAdmin: false, manager: runner.manager });
const reqOf = (w: World, runner: QueryRunner, who: 'mia' | 'nora' | 'lena') =>
  ({ tenant: { id: w.tenantId }, user: { sub: w.people[who] }, permissions: RIGHTS[who], isAdmin: false, queryRunner: { manager: runner.manager } });

/**
 * Runs `work` as `who` in a savepoint: kept on success, rolled back on a refusal, which it returns.
 * Lena's work is always rolled back: the rollback is what gives the owner's role back (role changes
 * stay in the data-access code, `data-access-inventory.spec.ts`).
 */
async function as(runner: QueryRunner, w: World, who: 'mia' | 'nora' | 'lena', work: () => Promise<unknown>): Promise<{ value?: any; error?: any }> {
  await runner.query('SAVEPOINT cost_write');
  try {
    if (who === 'lena') await applyDataAccess(runner, w.people.lena);
    const value = await work();
    await runner.query(who === 'lena' ? 'ROLLBACK TO SAVEPOINT cost_write' : 'RELEASE SAVEPOINT cost_write');
    return { value };
  } catch (error) {
    await runner.query('ROLLBACK TO SAVEPOINT cost_write');
    return { error };
  }
}

function refused(result: { error?: any }, status: number, code: string, label: string) {
  assert.ok(result.error, `${label}: refused`);
  assert.equal(result.error.getStatus?.(), status, `${label}: ${result.error?.message}`);
  const body = result.error.getResponse?.();
  assert.equal(body?.code, code, `${label}: ${JSON.stringify(body)}`);
  return body;
}

async function link(runner: QueryRunner, w: World, ownerColumn: 'project_id' | 'request_id', ownerId: string, lineId: string) {
  const table = ownerColumn === 'project_id' ? 'portfolio_project_opex' : 'portfolio_request_opex';
  const columns = ownerColumn === 'project_id' ? 'shares, covered_user_ids' : 'shares';
  const [row] = await runner.query(`SELECT ${columns} FROM ${table} WHERE tenant_id = $1 AND ${ownerColumn} = $2 AND opex_id = $3`, [w.tenantId, ownerId, lineId]);
  return row ?? null;
}

async function auditRows(runner: QueryRunner, w: World, label: string, recordId: string) {
  return runner.query(
    `SELECT action, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = $2 AND record_id = $3 ORDER BY created_at, id`,
    [w.tenantId, label, recordId],
  );
}

async function testLinks(h: Harness, runner: QueryRunner, w: World) {
  // Nora reads the costs, not the budget: no line to attach (D7).
  const nora = await as(runner, w, 'nora', () => h.projects.linkCostsLine(w.project, { id: w.lineA }, ctxOf(w, runner, 'nora')));
  assert.deepEqual(refused(nora, 403, 'MODULE_RIGHT_REQUIRED', 'Nora links').params, { resource: 'budget', level: 'reader' });
  // Lena does not read D: it reads as missing.
  const lena = await as(runner, w, 'lena', () => h.projects.linkCostsLine(w.project, { id: w.lineD }, ctxOf(w, runner, 'lena')));
  assert.equal(lena.error?.getStatus?.(), 400, 'Lena cannot link D');
  assert.equal(await link(runner, w, 'project_id', w.project, w.lineD), null);
  // Mia links A and D; A with the Relations tab's audit row.
  for (const line of [w.lineA, w.lineD]) {
    const mia = await as(runner, w, 'mia', () => h.projects.linkCostsLine(w.project, { id: line }, ctxOf(w, runner, 'mia')));
    assert.deepEqual(mia.value, { ok: true, changed: true }, String(mia.error?.message ?? ''));
  }
  assert.deepEqual(await link(runner, w, 'project_id', w.project, w.lineA), { shares: {}, covered_user_ids: [] });
}

async function testShares(h: Harness, runner: QueryRunner, w: World) {
  const share = (who: 'mia' | 'lena', line: string, body: unknown) =>
    as(runner, w, who, () => h.projects.setCostsShare(w.project, line, body, ctxOf(w, runner, who)));
  assert.deepEqual((await share('mia', w.lineA, { year: 2026, pct: 10 })).value, { line_id: w.lineA, shares: { 2026: { pct: 10 } } });
  // The amount entered after the percentage replaces it (D2).
  assert.deepEqual((await share('mia', w.lineA, { year: 2026, amount: 3000 })).value, { line_id: w.lineA, shares: { 2026: { amount: 3000 } } });
  assert.deepEqual((await link(runner, w, 'project_id', w.project, w.lineA)).shares, { 2026: { amount: 3000 } });
  const rows = await auditRows(runner, w, 'portfolio_cost_shares', w.project);
  assert.deepEqual(rows.map((row: any) => [row.action, row.before_json.shares, row.after_json.shares]), [
    ['update', {}, { 2026: { pct: 10 } }],
    ['update', { 2026: { pct: 10 } }, { 2026: { amount: 3000 } }],
  ]);
  // The same value again writes nothing.
  await share('mia', w.lineA, { year: 2026, amount: 3000 });
  assert.equal((await auditRows(runner, w, 'portfolio_cost_shares', w.project)).length, 2);
  for (const body of [{ year: 2026, pct: 120 }, { year: 2026, pct: 10, amount: 5 }, { year: 1999, pct: 5 }, { year: 2026, amount: -1 }, { year: 2026, pct: 1.234 }]) {
    refused(await share('mia', w.lineA, body), 400, 'COST_SHARE_INVALID', JSON.stringify(body));
  }
  // B is not linked; D is linked, but not to be seen by Lena.
  refused(await share('mia', randomUUID(), { year: 2026, pct: 5 }), 404, 'COST_LINE_NOT_LINKED', 'a line not linked');
  refused(await share('lena', w.lineD, { year: 2026, pct: 5 }), 404, 'COST_LINE_NOT_LINKED', 'Lena on D');
  assert.deepEqual((await link(runner, w, 'project_id', w.project, w.lineD)).shares, {}, 'nothing written on D');
  // Clearing the only year of D leaves no share.
  assert.deepEqual((await share('mia', w.lineD, { year: 2026, pct: 50 })).value?.shares, { 2026: { pct: 50 } });
  assert.deepEqual((await share('mia', w.lineD, { year: 2026 })).value?.shares, {});
}

/**
 * An amount changes its year only: the first later year of the record that took the percentage it
 * replaces receives it, in the same write. Nothing is written outside the record's years.
 */
async function testAnAmountKeepsTheLaterYears(h: Harness, runner: QueryRunner, w: World) {
  await runner.query('SAVEPOINT later_years');
  const five = { pct: 5 };
  const amount = { amount: 3000 };
  /** The shares after `bodies`, sent one after the other, on a project that ends in `end`. */
  const write = async (end: number, shares: object, ...bodies: object[]) => {
    await runner.query(`UPDATE portfolio_projects SET planned_end = $3 WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.project, `${end}-12-31`]);
    await runner.query(`UPDATE portfolio_project_opex SET shares = $3 WHERE tenant_id = $1 AND opex_id = $2`, [w.tenantId, w.lineA, JSON.stringify(shares)]);
    let result: any;
    for (const body of bodies) result = await as(runner, w, 'mia', () => h.projects.setCostsShare(w.project, w.lineA, body, ctxOf(w, runner, 'mia')));
    assert.equal(result.error, undefined);
    assert.deepEqual((await link(runner, w, 'project_id', w.project, w.lineA)).shares, result.value.shares);
    return result.value.shares;
  };
  const before = (await auditRows(runner, w, 'portfolio_cost_shares', w.project)).length;
  assert.deepEqual(await write(2028, { 2026: five }, { year: 2026, ...amount }), { 2026: amount, 2027: five });
  const rows = await auditRows(runner, w, 'portfolio_cost_shares', w.project);
  assert.equal(rows.length, before + 1, 'one entry for the write');
  assert.ok(rows.some((row: any) => JSON.stringify(row.after_json.shares) === JSON.stringify({ 2026: amount, 2027: five })), 'which holds the two years');
  const page = await new RecordHistoryService().list(
    { tenantId: w.tenantId, userId: w.people.mia, isAdmin: false, permissions: MEMBER, manager: runner.manager } as any, 'portfolio_projects', w.project, { limit: '100' });
  assert.ok(page.items.some((item: any) => item.changes.map((change: any) => change.year).join() === '2026,2027'), 'History shows the two years in one entry');

  assert.deepEqual(await write(2028, { 2025: { pct: 3 }, 2026: five }, { year: 2026, ...amount }), { 2025: { pct: 3 }, 2026: amount, 2027: five }, 'not the older percentage');
  assert.deepEqual(await write(2028, { 2026: five, 2027: { amount: 50 } }, { year: 2026, ...amount }), { 2026: amount, 2027: { amount: 50 }, 2028: five });
  assert.deepEqual(await write(2026, { 2026: five }, { year: 2026, ...amount }), { 2026: amount }, 'no year after the end of the project');
  assert.deepEqual(await write(2028, { 2025: five }, { year: 2026, ...amount }), { 2025: five, 2026: amount }, 'the year after still takes 2025');
  assert.deepEqual(await write(2028, { 2026: five, 2027: { pct: 20 } }, { year: 2026, ...amount }), { 2026: amount, 2027: { pct: 20 } });
  // A new percentage and a cleared year still reach the later years.
  assert.deepEqual(await write(2028, { 2026: five }, { year: 2026, pct: 8 }), { 2026: { pct: 8 } });
  assert.deepEqual(await write(2028, { 2026: five }, { year: 2026 }), {});
  // The window sends the emptied years first.
  assert.deepEqual(await write(2028, { 2026: five, 2027: { pct: 100 } }, { year: 2027 }, { year: 2026, ...amount }), { 2026: amount, 2027: five });

  // A request counts on the current year.
  const now = new Date().getUTCFullYear();
  await runner.query(`INSERT INTO portfolio_request_opex (tenant_id, request_id, opex_id, shares) VALUES ($1, $2, $3, $4)`, [w.tenantId, w.request, w.lineA, JSON.stringify({ [now - 1]: five })]);
  const request = async (year: number) => (await as(runner, w, 'mia', () => h.requests.setCostsShare(w.request, w.lineA, { year, ...amount }, reqOf(w, runner, 'mia')))).value?.shares;
  assert.deepEqual(await request(now - 1), { [now - 1]: amount, [now]: five });
  assert.deepEqual(await request(now), { [now - 1]: amount, [now]: amount }, 'nothing on the year after');
  await runner.query('ROLLBACK TO SAVEPOINT later_years');
}

async function testCovered(h: Harness, runner: QueryRunner, w: World) {
  const cover = (ids: string[]) => as(runner, w, 'mia', () => h.projects.setCostsCovered(w.project, w.lineA, { user_ids: ids }, ctxOf(w, runner, 'mia')));
  assert.deepEqual((await cover([w.people.bob])).value, { line_id: w.lineA, covered_user_ids: [w.people.bob], covered_rate_rows: {} });
  assert.deepEqual(refused(await cover([w.people.bob, w.people.carol]), 400, 'COST_COVERED_NOT_IN_TEAM', 'Carol').params, { count: 1 });
  refused(await cover(['not-an-id']), 400, 'COST_COVERED_INVALID', 'not an id');
  assert.deepEqual((await link(runner, w, 'project_id', w.project, w.lineA)).covered_user_ids, [w.people.bob]);
  const rows = await auditRows(runner, w, 'portfolio_cost_coverage', w.project);
  assert.deepEqual(rows.map((row: any) => row.after_json), [{ opex_id: w.lineA, covered_user_ids: [w.people.bob], covered_rate_rows: {} }]);
}

async function testItems(h: Harness, runner: QueryRunner, w: World) {
  const ctx = ctxOf(w, runner, 'mia');
  const created = await as(runner, w, 'mia', () => h.projects.createCostsItem(w.project, { label: ' Training ', category_id: w.software, amounts: { 2026: 1200 } }, ctx));
  const item = created.value as any;
  assert.deepEqual({ ...item, id: undefined }, { id: undefined, label: 'Training', category_id: w.software, amounts: { 2026: 1200 } });
  refused(await as(runner, w, 'mia', () => h.projects.createCostsItem(w.project, { label: '  ', amounts: {} }, ctx)), 400, 'COST_ITEM_LABEL_INVALID', 'no label');
  refused(await as(runner, w, 'mia', () => h.projects.createCostsItem(w.project, { label: 'X', category_id: w.foreignValue }, ctx)), 400, 'COST_NATURE_INVALID', 'another dimension');
  refused(await as(runner, w, 'mia', () => h.projects.createCostsItem(w.project, { label: 'X', amounts: { 2026: -5 } }, ctx)), 400, 'COST_AMOUNTS_INVALID', 'a negative amount');
  const updated = await as(runner, w, 'mia', () => h.projects.updateCostsItem(w.project, item.id, { category_id: null, amounts: { 2026: 1000, 2027: 500 } }, ctx));
  assert.deepEqual(updated.value, { id: item.id, label: 'Training', category_id: null, amounts: { 2026: 1000, 2027: 500 } });
  // An item of another record is not found from this one.
  refused(await as(runner, w, 'mia', () => h.requests.deleteCostsItem(w.request, item.id, reqOf(w, runner, 'mia'))), 404, 'COST_ITEM_NOT_FOUND', 'from the request');
  assert.deepEqual((await as(runner, w, 'mia', () => h.projects.deleteCostsItem(w.project, item.id, ctx))).value, { ok: true });
  refused(await as(runner, w, 'mia', () => h.projects.deleteCostsItem(w.project, item.id, ctx)), 404, 'COST_ITEM_NOT_FOUND', 'deleted twice');
  const rows = await auditRows(runner, w, 'portfolio_cost_items', w.project);
  assert.deepEqual(rows.map((row: any) => row.action), ['create', 'update', 'delete']);
  // A second cost stays for the History.
  await as(runner, w, 'mia', () => h.projects.createCostsItem(w.project, { label: 'Travel', amounts: { 2026: 400 } }, ctx));
}

/** The request's routes write the same way. */
async function testTheRequest(h: Harness, runner: QueryRunner, w: World) {
  const req = reqOf(w, runner, 'mia');
  assert.deepEqual((await as(runner, w, 'mia', () => h.requests.linkCostsLine(w.request, { id: w.lineA }, req))).value, { ok: true, changed: true });
  assert.deepEqual((await as(runner, w, 'mia', () => h.requests.setCostsShare(w.request, w.lineA, { year: 2026, pct: 25 }, req))).value?.shares, { 2026: { pct: 25 } });
  // A request's effort is valued at one rate: a line covers no one there (D9, D11).
  assert.equal(h.requests.setCostsCovered, undefined, 'no covered members on a request');
  const item = (await as(runner, w, 'mia', () => h.requests.createCostsItem(w.request, { label: 'Study', amounts: { 2026: 700 } }, req))).value as any;
  assert.equal(item.label, 'Study');
}

/**
 * Converts the request as `who`, checks the project it gives with `check` (still as `who`: Lena reads
 * only her lines, and counts the others through `data_access_hidden_count`), then undoes the conversion.
 */
async function convertAs(h: Harness, runner: QueryRunner, w: World, who: 'mia' | 'lena', check: (projectId: string) => Promise<void>) {
  await runner.query('SAVEPOINT conversion');
  try {
    if (who === 'lena') await applyDataAccess(runner, w.people.lena);
    const project = await h.crud.convertFromRequest(w.request, {}, w.tenantId, w.people[who], { manager: runner.manager });
    await check(project.id);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT conversion');
  }
}

/** The conversion: the request's shares and entered costs follow (E3-8 for a limited person). */
async function testTheConversion(h: Harness, runner: QueryRunner, w: World) {
  // The request has A (25 % in 2026) and D (Mia's, 40 % in 2026), and one entered cost.
  await as(runner, w, 'mia', () => h.requests.linkCostsLine(w.request, { id: w.lineD }, reqOf(w, runner, 'mia')));
  await as(runner, w, 'mia', () => h.requests.setCostsShare(w.request, w.lineD, { year: 2026, pct: 40 }, reqOf(w, runner, 'mia')));
  const projectLinks = async (projectId: string) => runner.query(
    `SELECT opex_id::text AS opex_id, shares, covered_user_ids FROM portfolio_project_opex WHERE tenant_id = $1 AND project_id = $2 ORDER BY opex_id = $3 DESC`,
    [w.tenantId, projectId, w.lineA],
  );
  const projectItems = async (projectId: string) => runner.query(
    `SELECT label, amounts FROM portfolio_cost_items WHERE tenant_id = $1 AND project_id = $2`,
    [w.tenantId, projectId],
  );
  await convertAs(h, runner, w, 'mia', async (projectId) => {
    assert.deepEqual(await projectLinks(projectId), [
      { opex_id: w.lineA, shares: { 2026: { pct: 25 } }, covered_user_ids: [] },
      { opex_id: w.lineD, shares: { 2026: { pct: 40 } }, covered_user_ids: [] },
    ]);
    assert.deepEqual(await projectItems(projectId), [{ label: 'Study', amounts: { 2026: 700 } }]);
    // The project's History tells what came: the share of each line and the entered cost.
    assert.equal((await auditRows(runner, w, 'portfolio_cost_shares', projectId)).length, 2);
    assert.deepEqual(await auditRows(runner, w, 'portfolio_cost_coverage', projectId), []);
    assert.deepEqual((await auditRows(runner, w, 'portfolio_cost_items', projectId)).map((row: any) => [row.action, row.after_json.label]), [['create', 'Study']]);
    const [request] = await runner.query(`SELECT count(*)::int AS n FROM portfolio_cost_items WHERE tenant_id = $1 AND request_id = $2`, [w.tenantId, w.request]);
    assert.equal(request.n, 1, 'the request keeps its own');
  });
  await convertAs(h, runner, w, 'lena', async (projectId) => {
    assert.deepEqual(await projectLinks(projectId), [{ opex_id: w.lineA, shares: { 2026: { pct: 25 } }, covered_user_ids: [] }]);
    assert.equal(await hiddenLineCount(runner.manager, 'project', projectId), 0, 'D stays behind: no hidden link on the project');
    assert.deepEqual(await projectItems(projectId), [{ label: 'Study', amounts: { 2026: 700 } }]);
  });
}

/** The History of the project: the costs rows open with the costs right, the covered members from the detailed level. */
async function testTheHistory(runner: QueryRunner, w: World) {
  const kinds = async (permissions: Record<string, string>) => {
    const page = await new RecordHistoryService().list(
      { tenantId: w.tenantId, userId: w.people.mia, isAdmin: false, permissions, manager: runner.manager } as any,
      'portfolio_projects', w.project, { limit: '100' },
    );
    return page.items.map((item: any) => item.subject.kind).filter((kind: string) => kind.startsWith('cost_')).sort();
  };
  const base = { portfolio_projects: 'reader', budget: 'reader' };
  assert.deepEqual(await kinds(base), [], 'nothing of the costs without the right');
  // Reader: four shares (A twice, D twice) and four rows of entered costs (Training x3, Travel).
  assert.deepEqual(await kinds({ ...base, portfolio_costs: 'reader' }), [...Array(4).fill('cost_item'), ...Array(4).fill('cost_share')]);
  assert.deepEqual(await kinds({ ...base, portfolio_costs: 'contributor' }), [...Array(4).fill('cost_item'), ...Array(5).fill('cost_share')], 'and the covered members');
  const page = await new RecordHistoryService().list(
    { tenantId: w.tenantId, userId: w.people.mia, isAdmin: false, permissions: { ...base, portfolio_costs: 'contributor' }, manager: runner.manager } as any,
    'portfolio_projects', w.project, { limit: '100' },
  );
  const shares = page.items.filter((item: any) => item.subject.kind === 'cost_share');
  assert.ok(shares.some((item: any) => item.changes.some((change: any) => change.field === 'cost_share' && change.year === 2026
    && JSON.stringify(change.before) === '{"pct":10}' && JSON.stringify(change.after) === '{"amount":3000}')), 'the share changed from 10 % to 3 000');
  assert.ok(shares.some((item: any) => item.changes.some((change: any) => change.field === 'covered_member' && change.event === 'added')), 'Bob covered');
}

/**
 * The History for Lena (limited to the French company), detailed reader of the costs, with and
 * without the budget right: the decision is her data access (C2). The entries of A, which she
 * reads, name it by reference and name; those of D, paid by the Spanish company, never come out.
 */
async function testTheLimitedHistory(runner: QueryRunner, w: World) {
  for (const budget of [{}, { budget: 'reader' }]) {
    const permissions = { portfolio_projects: 'reader', portfolio_requests: 'reader', portfolio_costs: 'contributor', ...budget };
    await runner.query('SAVEPOINT limited_history');
    try {
      await applyDataAccess(runner, w.people.lena);
      for (const [table, recordId, expected] of [
        // A: 10 %, then 3 000, then Bob covered.
        ['portfolio_projects', w.project, ['BL-1: Line A', 'BL-1: Line A', 'BL-1: Line A']],
        // A: 25 % (D's 40 % is hers to not see).
        ['portfolio_requests', w.request, ['BL-1: Line A']],
      ] as const) {
        const page = await new RecordHistoryService().list(
          { tenantId: w.tenantId, userId: w.people.lena, isAdmin: false, permissions, manager: runner.manager } as any,
          table, recordId, { limit: '100' },
        );
        const shares = page.items.filter((item: any) => item.subject.kind === 'cost_share');
        assert.deepEqual(shares.map((item: any) => item.subject.label), expected, `${table}, ${JSON.stringify(budget)}`);
        const text = JSON.stringify(page);
        assert.ok(!text.includes(w.lineD) && !text.includes('Line D'), `${table}: D never named`);
      }
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT limited_history');
    }
  }
}

async function testUnlink(h: Harness, runner: QueryRunner, w: World) {
  const result = await as(runner, w, 'mia', () => h.projects.unlinkCostsLine(w.project, w.lineA, ctxOf(w, runner, 'mia')));
  assert.deepEqual(result.value, { ok: true, changed: true });
  assert.equal(await link(runner, w, 'project_id', w.project, w.lineA), null, 'the link goes with its share and covered members');
}

/**
 * The links of the budget lines in the History, read by Lena (limited to the French company), after
 * Mia linked A and D to the project and the request and unlinked A from the project (N3). A reader of
 * the costs reads the lines under her own data access, whatever her right on the budget, as the
 * costs rows (C2): A by its reference, D counted, never named. Without the costs right the budget
 * right decides, as before: without it, every line is counted.
 */
async function testTheLimitedLinkHistory(runner: QueryRunner, w: World) {
  const links = async (permissions: Record<string, string>, table: string, recordId: string) => {
    await runner.query('SAVEPOINT limited_links');
    try {
      await applyDataAccess(runner, w.people.lena);
      const page = await new RecordHistoryService().list(
        { tenantId: w.tenantId, userId: w.people.lena, isAdmin: false, permissions, manager: runner.manager } as any,
        table, recordId, { limit: '100' },
      );
      const text = JSON.stringify(page);
      assert.ok(!text.includes(w.lineD) && !text.includes('Line D'), `${table}, ${JSON.stringify(permissions)}: D never named`);
      // Newest first: the change, then the line's reference, or the count of the lines outside.
      return page.items.flatMap((item: any) => item.changes)
        .filter((change: any) => change.field === 'budget_line' || change.field === 'budget_lines_outside')
        .map((change: any) => (change.field === 'budget_lines_outside'
          ? `${change.event} outside ${change.after ?? change.before}`
          : `${change.event} ${(change.after ?? change.before)?.reference ?? 'hidden'}`));
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT limited_links');
    }
  };
  const base = { portfolio_projects: 'reader', portfolio_requests: 'reader' };
  const named = { project: ['removed BL-1', 'added outside 1', 'added BL-1'], request: ['added outside 1', 'added BL-1'] };
  for (const costs of ['reader', 'contributor']) {
    const permissions = { ...base, portfolio_costs: costs };
    assert.deepEqual(await links(permissions, 'portfolio_projects', w.project), named.project, `project, costs ${costs}`);
    assert.deepEqual(await links(permissions, 'portfolio_requests', w.request), named.request, `request, costs ${costs}`);
  }
  // Without the costs right nor the budget right: every line counted, as before.
  assert.deepEqual(await links(base, 'portfolio_projects', w.project), ['removed outside 1', 'added outside 1', 'added outside 1']);
  assert.deepEqual(await links(base, 'portfolio_requests', w.request), ['added outside 1', 'added outside 1']);
  // A reader of the budget without the costs right: unchanged, her data access decides.
  assert.deepEqual(await links({ ...base, budget: 'reader' }, 'portfolio_projects', w.project), named.project);
  assert.deepEqual(await links({ ...base, budget: 'reader' }, 'portfolio_requests', w.request), named.request);
}

async function run() {
  const h = await createHarness();
  try {
    const runner = h.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const w = await seedWorld(runner);
      await testLinks(h, runner, w);
      await testShares(h, runner, w);
      await testAnAmountKeepsTheLaterYears(h, runner, w);
      await testCovered(h, runner, w);
      await testItems(h, runner, w);
      await testTheRequest(h, runner, w);
      await testTheConversion(h, runner, w);
      await testTheHistory(runner, w);
      await testTheLimitedHistory(runner, w);
      await testUnlink(h, runner, w);
      await testTheLimitedLinkHistory(runner, w);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  } finally {
    await h.app.close();
  }
  console.log('portfolio-cost-writes.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
