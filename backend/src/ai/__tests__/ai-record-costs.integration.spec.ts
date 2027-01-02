// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import * as express from 'express';
import { HttpException, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

process.env.STRIPE_SECRET_KEY = '';
process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_MCP_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-thirty-two-chars-min';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-record-costs-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

// The costs of a project and a request through Kad and the MCP server (lot E3c-2), on a real
// database, every figure set by hand. One transaction per test, rolled back.
//
// Year Y is the current year. Rates: Internal 500, External 800. PRJ-1 is planned over Y, IT
// estimate 20 days shared 50/50 by Alice (Internal) and Bob (External), nothing logged:
//   time   Alice 10 d x 500 = 5 000    Bob 10 d x 800 = 8 000
//   BL-1   "Line A", France, Y: 10 000, linked, 10 %  ->  1 000
//   BL-2   "Line B", Spain,  Y:  6 000, linked, 50 %  ->  3 000
//   entered "Training", Y: 1 200
//   budget frozen at 18 200; then B goes to 60 % (3 600): at completion 18 800, variance +600 (B).
// PRJ-2 has no frozen budget. REQ-1 (no effort): A linked for an amount of 2 000, B whole (6 000),
// entered "Study" 700: estimate 8 700.
// Five accounts, all reading projects and requests: a member of the costs, a detailed reader, a
// reader, one without the costs right, and a member limited to the French company (reads A, not B).

const Y = new Date().getUTCFullYear();

type Account = 'member' | 'detailed' | 'reader' | 'none' | 'limited';
type Seed = {
  tenantId: string;
  users: Record<Account, string>;
  permissions: Record<Account, Record<string, string>>;
  project: string;
  unfrozen: string;
  request: string;
  lines: { A: string; B: string };
  /**
   * Two Business Contributors outside PRJ-1's team: `bcReader` also reads every project and
   * modifies the costs through another role; `bcOnly` has no other role.
   */
  contributors: { bcReader: string; bcOnly: string };
  conversations: Record<string, string>;
};

let app: INestApplicationContext;
let dataSource: DataSource;
/** The real surface checks of the policy, which every test but the frozen workspace stubs. */
let realSurfaceAccess: (context: unknown, manager: unknown) => Promise<void>;

const RIGHTS: Record<Account, Record<string, string>> = {
  member: { portfolio_projects: 'reader', tasks: 'reader', portfolio_requests: 'reader', portfolio_costs: 'member', budget: 'reader', ai_chat: 'member' },
  detailed: { portfolio_projects: 'reader', tasks: 'reader', portfolio_requests: 'reader', portfolio_costs: 'contributor', ai_chat: 'member' },
  reader: { portfolio_projects: 'reader', tasks: 'reader', portfolio_requests: 'reader', portfolio_costs: 'reader', ai_chat: 'member' },
  none: { portfolio_projects: 'reader', tasks: 'reader', portfolio_requests: 'reader', ai_chat: 'member' },
  limited: { portfolio_projects: 'reader', tasks: 'reader', portfolio_requests: 'reader', portfolio_costs: 'member', budget: 'reader', ai_chat: 'member' },
};

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return String((await runner.query(sql, params))[0].id);
}

async function line(runner: QueryRunner, tenantId: string, name: string, companyId: string, amount: number, itemNumber: number): Promise<string> {
  const id = await one(runner,
    `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number, paying_company_id)
     VALUES ('opex', $1, $2, 'EUR', $3, $4, $5) RETURNING id`, [tenantId, name, `${Y}-01-01`, itemNumber, companyId]);
  const version = await one(runner,
    `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, 'Budget', $3, $4) RETURNING id`,
    [tenantId, id, `${Y}-01-01`, Y]);
  await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, $3, $4)`, [tenantId, version, `${Y}-01-01`, amount]);
  return id;
}

async function seed(runner: QueryRunner): Promise<Seed> {
  const [{ current }] = await runner.query(`SELECT current_database() AS current`);
  assert.notEqual(current, 'appdb', 'this spec does not write the dev database');
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{"reporting_currency":"EUR"}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `ai-costs-${tag}`, `AI costs ${tag}`]);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const company = (name: string) => one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId, name]);
  const fr = await company('France');
  const es = await company('Spain');
  const person = async (first: string, roleId: string, mode: 'all' | 'limited' = 'all') => one(runner,
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status, locale, data_access_mode)
     VALUES ($1, $2, $3, 'Spec', $4, 'enabled', 'en', $5) RETURNING id`,
    [tenantId, `${first.toLowerCase()}-${tag}@example.invalid`, first, roleId, mode]);
  const users = {} as Record<Account, string>;
  for (const account of Object.keys(RIGHTS) as Account[]) {
    const role = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, 'spec') RETURNING id`, [tenantId, `Costs ${account}`]);
    for (const [resource, level] of Object.entries(RIGHTS[account])) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, role, resource, level]);
    }
    users[account] = await person(`Account${account}`, role, account === 'limited' ? 'limited' : 'all');
  }
  await runner.query(`INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'edit')`, [tenantId, users.limited, fr]);

  const teamRole = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Team', 'spec') RETURNING id`, [tenantId]);
  const alice = await person('Alice', teamRole);
  const bob = await person('Bob', teamRole);
  const internal = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 0, true) RETURNING id`, [tenantId]);
  const external = await one(runner, `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'External', 1, true) RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO portfolio_cost_rates (tenant_id, employment_type_id, daily_rate) VALUES ($1, $2, 500), ($1, $3, 800)`, [tenantId, internal, external]);
  await runner.query(`INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, employment_type_id) VALUES ($1, $2, 1, $3), ($1, $4, 2, $5)`, [tenantId, alice, internal, bob, external]);
  const axis = await one(runner, `INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'cost_pool', 'Cost nature') RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO analytics_categories (tenant_id, axis_id, name, sort_order) VALUES ($1, $2, 'Software', 0)`, [tenantId, axis]);

  const project = await one(runner,
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_start, planned_end, estimated_effort_it, execution_progress, it_effort_allocation_mode)
     VALUES ($1, 1, 'Budgeted project', 'in_progress', $2, $3, 20, 0, 'manual') RETURNING id`, [tenantId, `${Y}-01-01`, `${Y}-12-31`]);
  const unfrozen = await one(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, 2, 'Open project', 'planned') RETURNING id`, [tenantId]);
  // PRJ-3 started and PRJ-4 ended without a frozen budget (a project imported or created so).
  await runner.query(`INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, 3, 'Started project', 'in_progress'), ($1, 4, 'Ended project', 'done')`, [tenantId]);
  for (const user of [alice, bob]) {
    await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [tenantId, project, user]);
    await runner.query(`INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct) VALUES ($1, $2, $3, 'it', 50)`, [tenantId, project, user]);
  }
  const lines = { A: await line(runner, tenantId, 'Line A', fr, 10000, 1), B: await line(runner, tenantId, 'Line B', es, 6000, 2) };
  await runner.query(
    `INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id, shares) VALUES ($1, $2, $3, $5::jsonb), ($1, $2, $4, $6::jsonb)`,
    [tenantId, project, lines.A, lines.B, JSON.stringify({ [Y]: { pct: 10 } }), JSON.stringify({ [Y]: { pct: 50 } })]);
  await runner.query(`INSERT INTO portfolio_cost_items (tenant_id, project_id, label, amounts) VALUES ($1, $2, 'Training', $3::jsonb)`, [tenantId, project, JSON.stringify({ [Y]: 1200 })]);

  const request = await one(runner, `INSERT INTO portfolio_requests (tenant_id, name, item_number, status) VALUES ($1, 'Costed request', 1, 'approved') RETURNING id`, [tenantId]);
  await runner.query(
    `INSERT INTO portfolio_request_opex (tenant_id, request_id, opex_id, shares) VALUES ($1, $2, $3, $5::jsonb), ($1, $2, $4, '{}'::jsonb)`,
    [tenantId, request, lines.A, lines.B, JSON.stringify({ [Y]: { amount: 2000 } })]);
  await runner.query(`INSERT INTO portfolio_cost_items (tenant_id, request_id, label, amounts) VALUES ($1, $2, 'Study', $3::jsonb)`, [tenantId, request, JSON.stringify({ [Y]: 700 })]);

  const role = async (name: string, rights: Record<string, string>) => {
    const id = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, 'spec') RETURNING id`, [tenantId, name]);
    for (const [resource, level] of Object.entries(rights)) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, id, resource, level]);
    }
    return id;
  };
  const businessContributor = await role('Business Contributor', {
    portfolio_projects: 'contributor', portfolio_requests: 'contributor', portfolio_costs: 'member', ai_chat: 'member',
  });
  const projectsAndCosts = await role('Projects reader and costs member', { portfolio_projects: 'reader', portfolio_requests: 'reader', portfolio_costs: 'member' });
  const contributors = { bcReader: await person('Bcreader', businessContributor), bcOnly: await person('Bconly', businessContributor) };
  await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`, [tenantId, contributors.bcReader, projectsAndCosts]);

  // The budget of PRJ-1, frozen by the member (all data), then B's share moves to 60 %.
  const { applyDataAccess } = require('../../data-access/data-access');
  const { PortfolioCostBaselinesService } = require('../../portfolio/portfolio-cost-baselines.service');
  assert.equal(await applyDataAccess(runner, users.member), 'all');
  await app.get(PortfolioCostBaselinesService).freeze(tenantId, project, { manager: runner.manager, userId: users.member });
  await runner.query(`UPDATE portfolio_project_opex SET shares = $3::jsonb WHERE tenant_id = $1 AND opex_id = $2 AND project_id = $4`,
    [tenantId, lines.B, JSON.stringify({ [Y]: { pct: 60 } }), project]);
  return { tenantId, users, permissions: RIGHTS, project, unfrozen, request, lines, contributors, conversations: {} };
}

async function inTransaction(fn: (runner: QueryRunner, s: Seed) => Promise<void>): Promise<void> {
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

/** Runs `work` as `account` with their data access, in a savepoint rolled back after it. */
async function as<T>(runner: QueryRunner, s: Seed, account: Account, work: () => Promise<T>): Promise<T> {
  const { applyDataAccess } = require('../../data-access/data-access');
  await runner.query('SAVEPOINT as_account');
  try {
    assert.equal(await applyDataAccess(runner, s.users[account]), account === 'limited' ? 'limited' : 'all');
    return await work();
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT as_account');
    await applyDataAccess(runner, s.users.member);
  }
}

function aiContext(runner: QueryRunner, s: Seed, account: Account | 'bcReader' | 'bcOnly', surface: 'chat' | 'mcp' = 'chat') {
  const key = `${account}:${surface}`;
  s.conversations[key] ||= randomUUID();
  const userId = account === 'bcReader' || account === 'bcOnly' ? s.contributors[account] : s.users[account];
  return {
    tenantId: s.tenantId, userId, isPlatformHost: false, surface,
    authMethod: surface === 'chat' ? 'jwt' as const : 'api_key' as const, conversationId: s.conversations[key], manager: runner.manager,
  };
}

/** What `GET /portfolio/{projects,requests}/:id/costs` returns to the account, through the real controller. */
async function routeCosts(runner: QueryRunner, s: Seed, account: Account, family: 'projects' | 'requests', id: string, tz?: string): Promise<unknown> {
  const { PortfolioProjectsController } = require('../../portfolio/portfolio-projects.controller');
  const { PortfolioRequestsController } = require('../../portfolio/portfolio-requests.controller');
  const permissions = s.permissions[account];
  if (family === 'projects') {
    return app.get(PortfolioProjectsController).getCosts(id, {
      tenantId: s.tenantId, userId: s.users[account], userRoles: [], isAdmin: false, permissions, queryRunner: runner, manager: runner.manager,
    }, tz);
  }
  return app.get(PortfolioRequestsController).getCosts(id, {
    isAdmin: false, permissions, tenant: { id: s.tenantId }, queryRunner: runner, user: { sub: s.users[account] },
  }, tz);
}

const json = (value: unknown) => JSON.parse(JSON.stringify(value));

/**
 * The keys of Kad's block that the Costs tab's route names otherwise (block key -> route key):
 * renamed so that the model reads every figure in its unit; the figures are the route's.
 */
const BLOCK_TO_ROUTE_KEYS: Readonly<Record<string, string>> = {
  time_by_contract_type: 'blocks',
  estimate_amount: 'estimate',
  actual_amount: 'actual',
  at_completion_amount: 'at_completion',
  budget_amount: 'budget',
  days_not_costed: 'unvalued',
  days_without_person: 'unassigned',
};

/**
 * Every figure says its unit: the reporting currency first in the block, an amount never under a
 * bare `estimate`, `actual`, `at_completion` or `budget`, the days under `..._days`.
 */
function assertUnitsReadable(block: any, where: string): void {
  assert.equal(Object.keys(block)[0], 'currency', `${where}: the currency first`);
  const bare = new Set(['estimate', 'actual', 'at_completion', 'budget']);
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((entry, index) => walk(entry, `${path}.${index}`));
    else if (value && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) {
        assert.ok(!(bare.has(key) && typeof entry === 'number'), `${where}: ${path}.${key} is an amount without its unit`);
        walk(entry, `${path}.${key}`);
      }
    }
  };
  walk(block, 'cost');
  assert.equal('blocks' in block, false, `${where}: the time by contract type is named so`);
  // The days whose cost is not counted, all contract types together: a row of its own name.
  assert.equal('unvalued' in block || 'unassigned' in block, false, `${where}: the days without a cost are named so`);
  assert.ok(Array.isArray(block.days_not_costed), `${where}: days_not_costed`);
}

/** Every amount and every number of days of Kad's block is the route's, at the same place. */
function assertSameFigures(block: unknown, route: unknown, where: string): void {
  let compared = 0;
  const walk = (value: unknown, path: Array<string | number>) => {
    if (typeof value === 'number') {
      let found: any = route;
      for (const step of path) found = found?.[typeof step === 'string' ? (BLOCK_TO_ROUTE_KEYS[step] ?? step) : step];
      assert.equal(found, value, `${where}: ${path.join('.')} is the route's`);
      compared += 1;
    } else if (Array.isArray(value)) {
      value.forEach((entry, index) => walk(entry, [...path, index]));
    } else if (value && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) walk(entry, [...path, key]);
    }
  };
  walk(json(block), []);
  assert.ok(compared >= 10, `${where}: ${compared} figures compared`);
}

/** No figure of the screen's buttons in Kad's block: the model reads them as the person's rights. */
function assertNoScreenFlags(block: unknown, where: string): void {
  assert.ok(!/can_freeze|can_redo/.test(JSON.stringify(block)), `${where}: no can_freeze nor can_redo`);
}
const withheld = (result: any) => (result.fields_withheld ?? []).map((entry: any) => entry.field);

async function testTheBlockForFiveAccounts(): Promise<void> {
  const { AiEntityService } = require('../ai-entity.service');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  await inTransaction(async (runner, s) => {
    for (const account of Object.keys(RIGHTS) as Account[]) {
      await as(runner, s, account, async () => {
        const ctx = aiContext(runner, s, account, 'mcp');
        for (const [family, id, ref] of [['projects', s.project, 'PRJ-1'], ['requests', s.request, 'REQ-1']] as const) {
          const context = await app.get(AiEntityService).getEntityContext(ctx, { entity_type: family, entity_id: ref });
          const detail = await app.get(AiQueryExecutor).executeDetail(ctx, { entity_type: family, entity_id: ref });
          const where = `${account}, ${family}`;
          if (account === 'none') {
            for (const result of [context, detail]) {
              assert.equal('cost' in result, false, `${where}: no cost block`);
              assert.match(result.fields_withheld.find((entry: any) => entry.field === 'cost').reason, /not readable with your rights.*not mean it is zero/, where);
            }
            if (family === 'projects') assert.equal(Number(detail.data.estimated_effort_it), 20, `${where}: the days stay readable`);
            continue;
          }
          const screen = json(await routeCosts(runner, s, account, family, id));
          assertSameFigures(context.cost, screen, `${where}, context`);
          assertSameFigures(detail.cost, screen, `${where}, detail`);
          assertNoScreenFlags(context.cost, `${where}, context`);
          assertNoScreenFlags(detail.cost, `${where}, detail`);
          assertUnitsReadable(context.cost, `${where}, context`);
          // The reasons speak of the Costs tab and the rights, never of a tool: Kad repeats them.
          for (const entry of [...(context.fields_withheld ?? []), ...(context.fields_partial ?? [])]) {
            assert.doesNotMatch(entry.reason, /\btools?\b/i, `${where}: ${entry.field}`);
          }
          assert.deepEqual(withheld(context), withheld(detail), `${where}: the same notes`);
          const cost: any = context.cost;
          const total = (cost.totals as any[]).find((entry) => entry.year === Y);
          assert.equal(total.estimate_amount, family === 'projects' ? 18800 : 8700, `${where}: the estimate`);
          if (family === 'projects') {
            assert.equal(total.at_completion_amount, 18800, `${where}: at completion`);
            assert.equal(cost.budget.state, 'frozen');
            assert.equal(cost.budget.baseline.total, 18200, `${where}: the frozen budget`);
            assert.equal(cost.budget.variance.amount, 600, `${where}: the variance`);
          } else {
            // A request has an estimate only, as its Costs tab: no actual, no cost at completion, no budget.
            const keys: string[] = JSON.stringify(cost).match(/"[a-z_]+":/g) ?? [];
            for (const key of ['"budget":', '"actual_amount":', '"at_completion_amount":', '"actual_days":', '"at_completion_days":', '"actual":', '"at_completion":']) {
              assert.ok(!keys.includes(key), `${where}: a request has an estimate only, no ${key}`);
            }
          }
          const text = JSON.stringify(context);
          const costText = JSON.stringify({ cost: context.cost, withheld: context.fields_withheld, detail: detail.cost });
          if (account === 'reader') {
            assert.ok(withheld(context).includes('cost.people'), `${where}: the detail by person is withheld`);
            assert.match(context.fields_withheld.find((entry: any) => entry.field === 'cost.people').reason, /Detailed reader/);
            // `budget.baseline.taken_by` names who froze the budget, as the Costs tab shows it to a
            // reader: a name, not a cost by person; the seed's member froze it, Alice and Bob did not.
            for (const forbidden of ['Alice', 'Bob', 'daily_rate', 'day_rate', 'rate_origin', '"people"', '"team"']) assert.ok(!costText.includes(forbidden), `${where}: no ${forbidden}`);
            if (family === 'projects') {
              assert.deepEqual(cost.time_by_contract_type.map((block: any) => [block.contract_type, block.years.find((e: any) => e.year === Y).estimate_amount]),
                [['Internal', 5000], ['External', 8000]], `${where}: each contract type named, with its amount`);
            }
          } else if (family === 'projects') {
            const rates = cost.time_by_contract_type.flatMap((block: any) => block.people ?? []).map((p: any) => [p.first_name, p.daily_rate]).sort();
            // A person's year holds amounts, days and the rate used.
            assert.deepEqual(Object.keys(cost.time_by_contract_type[0].people[0].years[0]).sort(),
              ['actual_amount', 'actual_days', 'at_completion_amount', 'at_completion_days', 'day_rate', 'day_rate_origin', 'estimate_amount', 'estimate_days', 'year'], `${where}: units`);
            assert.deepEqual(rates, [['Alice', 500], ['Bob', 800]], `${where}: each person with the rate the Costs tab shows`);
          }
          if (account === 'limited') {
            assert.deepEqual(cost.lines.map((entry: any) => entry.product_name), ['Line A'], `${where}: the line read by name`);
            assert.deepEqual(cost.hidden_lines, { count: 1, years: [{ year: Y, amount: family === 'projects' ? 3600 : 6000 }], fx_missing: false }, `${where}: one row outside the access`);
            assert.ok(!text.includes('Line B') && !text.includes('BL-2') && !text.includes(s.lines.B), `${where}: B is never named`);
            assert.deepEqual(context.fields_partial.map((entry: any) => entry.field), ['cost.lines']);
            if (family === 'projects') assert.deepEqual(cost.budget.variance.causes.map((c: any) => [c.kind, c.amount]), [['hidden_lines', 600]]);
          } else {
            assert.deepEqual(cost.lines.map((entry: any) => entry.product_name).sort(), ['Line A', 'Line B'], `${where}: both lines`);
            assert.equal(cost.hidden_lines, null);
          }
        }
      });
    }
    // A project without a frozen budget: the state and the screen's reason for its status, never a
    // budget of 0, never the screen's button; Kad never freezes it.
    for (const [ref, why] of [
      ['PRJ-2', /not frozen yet: it is frozen when the project moves to In progress/],
      ['PRJ-3', /not frozen when the project started.*Freeze the budget button of the project's Costs tab/],
      ['PRJ-4', /project ended without a frozen budget/],
    ] as const) {
      const open = await app.get(AiQueryExecutor).executeDetail(aiContext(runner, s, 'member'), { entity_type: 'projects', entity_id: ref });
      assert.deepEqual((open.cost as any).budget, { state: 'not_frozen' }, `${ref}: not frozen, no button`);
      const reason = open.fields_withheld!.find((entry: any) => entry.field === 'cost.budget')!.reason;
      assert.match(reason, why, ref);
      assert.match(reason, /not a budget of 0.*Kad does not freeze the budget/, ref);
    }
  });
  console.log('ok - the cost block of five accounts, context and detail, project and request, as the screen');
}

/**
 * The person's time zone, as the Costs tab sends it (`?tz=`): 8 hours Alice logged on 31 December
 * of Y-1 at 23:30 UTC are 1 January of Y in Paris, so the actual (8 h = 1 day x 500) counts in Y.
 */
async function testTheTimeZoneOfThePerson(): Promise<void> {
  const { AiEntityService } = require('../ai-entity.service');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  await inTransaction(async (runner, s) => {
    const [alice] = await runner.query(`SELECT id FROM users WHERE tenant_id = $1 AND first_name = 'Alice'`, [s.tenantId]);
    await runner.query(`INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, 8, $4)`,
      [s.tenantId, s.project, alice.id, `${Y - 1}-12-31T23:30:00Z`]);
    const ctx = { ...aiContext(runner, s, 'member', 'mcp'), timeZone: 'Europe/Paris' };
    const screen: any = json(await routeCosts(runner, s, 'member', 'projects', s.project, 'Europe/Paris'));
    const detail = await app.get(AiQueryExecutor).executeDetail(ctx, { entity_type: 'projects', entity_id: 'PRJ-1' });
    const context = await app.get(AiEntityService).getEntityContext(ctx, { entity_type: 'projects', entity_id: 'PRJ-1' });
    // Paris may already be in the year after Y (UTC): that year then shows too, without any hours.
    const worked = screen.totals.filter((entry: any) => entry.actual !== 0);
    assert.deepEqual(worked.map((entry: any) => [entry.year, entry.actual]), [[Y, 500]], 'the screen counts the hours in Y');
    assertSameFigures(detail.cost, screen, 'the detail in the person\'s time zone');
    assertSameFigures(context.cost, screen, 'the context in the person\'s time zone');
  });
  console.log('ok - the cost block reads in the person\'s time zone, as the Costs tab');
}

/**
 * Bob (External, 800 a day), covered by line B on the row "Senior consultant" priced 1 000 a day,
 * logs a day in Y and 7 hours in Y+1. Only the first year has a price on the line.
 */
async function testTheRowOfACoveredMember(): Promise<void> {
  const { AiEntityService } = require('../ai-entity.service');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  await inTransaction(async (runner, s) => {
    const [bob] = await runner.query(`SELECT id::text AS id FROM users WHERE tenant_id = $1 AND first_name = 'Bob'`, [s.tenantId]);
    const [version] = await runner.query(`SELECT id::text AS id FROM spend_versions WHERE tenant_id = $1 AND spend_item_id = $2`, [s.tenantId, s.lines.B]);
    const calendar = await one(runner, `INSERT INTO working_day_profiles (tenant_id, code, name) VALUES ($1, 'FR', 'France') RETURNING id`, [s.tenantId]);
    const round = await one(runner,
      `INSERT INTO spend_round_inputs (tenant_id, version_id, measure, period_start, period_end, method, fte) VALUES ($1, $2, 'planned', $3, $4, 'manual', 1) RETURNING id`,
      [s.tenantId, version.id, `${Y}-01-01`, `${Y}-12-31`]);
    const key = await one(runner,
      `INSERT INTO spend_round_input_lines (tenant_id, round_input_id, sort, label, quantity_unit, quantity, unit_price, price_basis, frequency, working_day_profile_id, period_start, period_end)
       VALUES ($1, $2, 1, 'Senior consultant', 'people', 1, 1000, 'per_day', 'per_month', $3, $4, $5) RETURNING row_key AS id`,
      [s.tenantId, round, calendar, `${Y}-01-01`, `${Y}-12-31`]);
    await runner.query(`UPDATE portfolio_project_opex SET covered_user_ids = $3::jsonb, covered_rate_rows = $4::jsonb WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $5`,
      [s.tenantId, s.project, JSON.stringify([bob.id]), JSON.stringify({ [bob.id]: { row_key: key, label: 'Senior consultant' } }), s.lines.B]);
    await runner.query(`INSERT INTO portfolio_project_time_entries (tenant_id, project_id, category, user_id, hours, logged_at) VALUES ($1, $2, 'it', $3, 8, $4), ($1, $2, 'it', $3, 7, $5)`,
      [s.tenantId, s.project, bob.id, `${Y}-03-02T10:00:00Z`, `${Y + 1}-03-02T10:00:00Z`]);
    for (const surface of ['chat', 'mcp'] as const) {
      const ctx = aiContext(runner, s, 'member', surface);
      const input = { entity_type: 'projects', entity_id: 'PRJ-1' } as const;
      const context = await app.get(AiEntityService).getEntityContext(ctx, input);
      const detail = await app.get(AiQueryExecutor).executeDetail(ctx, input);
      for (const { cost } of [context, detail]) {
        const people = (cost.time_by_contract_type as any[]).flatMap((block) => block.people ?? []);
        const person = people.find((entry: any) => entry.user_id === bob.id);
        assert.equal(person.rate_origin, 'line');
        assert.equal(person.daily_rate, 1000);
        const first = person.years.find((entry: any) => entry.year === Y);
        const next = person.years.find((entry: any) => entry.year === Y + 1);
        assert.deepEqual([first.day_rate, first.day_rate_origin, first.actual_amount], [1000, 'line', 1000], `${surface}: line price`);
        // 7 hours = 0.875 days. The amount uses the full precision even though the tab shows 0.88.
        assert.equal(next.actual_days, 0.88);
        assert.deepEqual([next.day_rate, next.day_rate_origin, next.actual_amount], [800, 'employment_type', 700], `${surface}: contract rate next year`);
        assert.equal(first.estimate_amount, 10000, `${surface}: his estimate on his row`);
      }
      const lineB = (context.cost.lines as any[]).find((line) => line.product_name === 'Line B');
      assert.deepEqual(lineB.years.find((entry: any) => entry.year === Y).counted, { estimate_amount: 0, at_completion_amount: 0 }, `${surface}: line B counts the rest`);
      assertSameFigures(context.cost, json(await routeCosts(runner, s, 'member', 'projects', s.project)), `${surface}: the Costs tab's figures`);
    }
    // Neither the rows of a line, nor the row chosen for a member, nor a row's key: at no level.
    for (const account of ['member', 'detailed', 'reader', 'limited'] as const) {
      await as(runner, s, account, async () => {
        for (const surface of ['chat', 'mcp'] as const) {
          const context = await app.get(AiEntityService).getEntityContext(aiContext(runner, s, account, surface), { entity_type: 'projects', entity_id: 'PRJ-1' });
          if (account === 'limited') {
            const people = (context.cost.time_by_contract_type as any[]).flatMap((block) => block.people ?? []);
            const person = people.find((entry: any) => entry.user_id === bob.id);
            const first = person.years.find((entry: any) => entry.year === Y);
            assert.deepEqual([first.day_rate, first.day_rate_origin, first.actual_amount], [null, 'none', 1000], `${surface}: restricted price, visible total`);
            assert.equal(person.rate_row_missing_years, undefined);
          }
          assert.ok(!/row_key|day_rates|covered_rate_rows/.test(JSON.stringify(context.cost)), `${account}, ${surface}: no row of the line in the block`);
          assert.ok(!JSON.stringify(context.cost).includes(key), `${account}, ${surface}: no key of a row`);
        }
      });
    }
  });
  console.log('ok - the actual of a covered member valued at the row of the line, as the Costs tab');
}

async function testUncostedDaysSinceFreeze(): Promise<void> {
  const { PortfolioCostBaselinesService } = require('../../portfolio/portfolio-cost-baselines.service');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  await inTransaction(async (runner, s) => {
    // All 50 days are unassigned at freeze. Then 35 move to the IT team with known rates.
    const effort = (it: number) => runner.query(
      `UPDATE portfolio_projects SET estimated_effort_it = $3, estimated_effort_business = $4
        WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.project, it, 50 - it]);
    await effort(0);
    await app.get(PortfolioCostBaselinesService).redo(s.tenantId, s.project, { manager: runner.manager, userId: s.users.member });
    await effort(35);
    for (const surface of ['chat', 'mcp'] as const) {
      const ctx = aiContext(runner, s, 'member', surface);
      const { cost } = await app.get(AiQueryExecutor).executeDetail(ctx, { entity_type: 'projects', entity_id: 'PRJ-1' });
      assert.equal(cost.budget.incomplete.unrated_days, 50, `${surface}: at freeze`);
      assert.equal(cost.days_not_costed.reduce((sum: number, row: any) => sum + row.estimate_days, 0), 15, `${surface}: current estimate`);
    }
  });
}

/**
 * A person who reads in French: the reasons stay English sentences, with the right and its level
 * named as the Roles screen names them in their language.
 */
async function testTheRightInThePersonsLanguage(): Promise<void> {
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  await inTransaction(async (runner, s) => {
    await runner.query(`UPDATE users SET locale = 'fr' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [s.tenantId, [s.users.none, s.users.reader, s.users.member]]);
    const reason = async (account: Account, ref: string, field: string) => {
      const detail = await app.get(AiQueryExecutor).executeDetail(aiContext(runner, s, account), { entity_type: 'projects', entity_id: ref });
      return detail.fields_withheld!.find((entry: any) => entry.field === field)!.reason;
    };
    const none = await reason('none', 'PRJ-1', 'cost');
    assert.match(none, /"Coûts du portefeuille" right at the "Lecteur" level/);
    assert.doesNotMatch(none, /Portfolio costs/);
    assert.match(await reason('reader', 'PRJ-1', 'cost.people'), /"Lecteur détaillé" level of the "Coûts du portefeuille" right/);
    assert.match(await reason('member', 'PRJ-3', 'cost.budget'), /"Membre" level of the "Coûts du portefeuille" right/);
    // A built-in contract type is stored in English and named as the Costs tab names it.
    const { cost } = (await app.get(AiQueryExecutor).executeDetail(aiContext(runner, s, 'reader'), { entity_type: 'projects', entity_id: 'PRJ-1' })) as any;
    assert.deepEqual(cost.time_by_contract_type.map((block: any) => block.contract_type), ['Interne', 'Externe']);
  });
  console.log('ok - the reasons name the right and its level in the person\'s language');
}

/** What Kad says it does not do speaks of the Costs tab and the rights, not of its tools. */
function testTheLimitsSpeakOfTheTab(): void {
  const { AI_COST_BLOCK_SENTENCE } = require('../ai-tool.registry');
  for (const label of ['Forecast final cost', 'Coût final prévu', 'Erwartete Gesamtkosten', 'Coste final previsto']) {
    assert.ok(AI_COST_BLOCK_SENTENCE.includes(label), `Missing Costs tab label: ${label}`);
  }
  const { AI_COST_WRITES_LIMITS } = require('../mutation/operations/set-cost-share.ai-mutation-operation');
  assert.doesNotMatch(AI_COST_WRITES_LIMITS, /\btools?\b/i);
  assert.match(AI_COST_WRITES_LIMITS, /Costs tab/);
}

async function card(ctx: any, tool: string, input: Record<string, unknown>): Promise<any> {
  const { AiToolRegistry } = require('../ai-tool.registry');
  await ctx.manager.query(
    `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'AI costs', 'custom', 'costs-model', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`,
    [ctx.conversationId, ctx.tenantId, ctx.userId]);
  return app.get(AiToolRegistry).execute(ctx, tool, input);
}

async function refusal(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
  } catch (error: any) {
    return String(error?.response?.message ?? error?.message ?? error);
  }
  return assert.fail('refused');
}

async function previews(runner: QueryRunner, s: Seed): Promise<number> {
  return Number((await runner.query(`SELECT count(*)::int AS n FROM ai_mutation_previews WHERE tenant_id = $1`, [s.tenantId]))[0].n);
}

async function testTheTwoWrites(): Promise<void> {
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  await inTransaction(async (runner, s) => {
    const ctx = aiContext(runner, s, 'member');
    const share = await card(ctx, 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y, pct: 30 });
    assert.equal(share.status, 'pending');
    assert.equal(share.summary, `Set the share of BL-1 "Line A" for ${Y} on PRJ-1 "Budgeted project": 10 % → 30 %.`);
    assert.deepEqual(share.changes.cost_share, { label: `Share ${Y}`, from: '10 %', to: '30 %', format: 'text' });
    const executed = await app.get(AiMutationPreviewService).executePreview(ctx, share.preview_id);
    assert.equal(executed.status, 'executed', executed.error_message);
    const [link] = await runner.query(`SELECT shares FROM portfolio_project_opex WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3`, [s.tenantId, s.project, s.lines.A]);
    assert.deepEqual(link.shares, { [Y]: { pct: 30 } }, 'the share as the screen stores it');
    const after: any = await routeCosts(runner, s, 'member', 'projects', s.project);
    assert.equal(after.lines.find((entry: any) => entry.product_name === 'Line A').years.find((e: any) => e.year === Y).amount, 3000);
    const [shareAudit] = await runner.query(
      `SELECT source, source_ref::text AS source_ref, after_json FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND table_name = 'portfolio_cost_shares'`,
      [s.tenantId, s.project]);
    assert.deepEqual([shareAudit.source, shareAudit.source_ref], ['ai_chat', share.preview_id], 'History: a change by Kad');

    // The whole line again, asked by name; a share the model forgot to give clears nothing.
    assert.match(await refusal(() => card(ctx, 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y })), /one of the four/);
    const whole = await card(ctx, 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y, whole_line: true });
    assert.deepEqual(whole.changes.cost_share, { label: `Share ${Y}`, from: '30 %', to: 'Whole line', format: 'text' });
    const reset = await app.get(AiMutationPreviewService).executePreview(ctx, whole.preview_id);
    assert.equal(reset.status, 'executed', reset.error_message);
    const [{ shares: cleared }] = await runner.query(`SELECT shares FROM portfolio_project_opex WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3`, [s.tenantId, s.project, s.lines.A]);
    assert.deepEqual(cleared, {}, 'the share as the screen clears it');
    const [resetAudit] = await runner.query(
      `SELECT source, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND table_name = 'portfolio_cost_shares' AND source_ref = $3`,
      [s.tenantId, s.project, whole.preview_id]);
    assert.deepEqual([resetAudit.source, resetAudit.before_json.shares, resetAudit.after_json.shares], ['ai_chat', { [Y]: { pct: 30 } }, {}], 'History: the whole line again, by Kad');
    await runner.query(`UPDATE portfolio_project_opex SET shares = $4::jsonb WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3`,
      [s.tenantId, s.project, s.lines.A, JSON.stringify({ [Y]: { pct: 30 } })]);

    const item = await card(ctx, 'add_cost_item', { entity_type: 'requests', ref: 'REQ-1', label: 'Licences', cost_nature: 'software', amounts: { [Y]: 2500 } });
    assert.equal(item.summary, `Add the entered cost "Licences" to REQ-1 "Costed request": ${Y}: 2500 EUR.`);
    assert.deepEqual(Object.keys(item.changes), ['cost_item', 'cost_nature', 'cost_amounts']);
    assert.equal(item.changes.cost_nature.to, 'Software');
    const added = await app.get(AiMutationPreviewService).executePreview(ctx, item.preview_id);
    assert.equal(added.status, 'executed', added.error_message);
    const [row] = await runner.query(
      `SELECT i.label, i.amounts, c.name AS nature FROM portfolio_cost_items i LEFT JOIN analytics_categories c ON c.id = i.category_id
        WHERE i.tenant_id = $1 AND i.request_id = $2 AND i.label = 'Licences'`, [s.tenantId, s.request]);
    assert.deepEqual([row.amounts, row.nature], [{ [Y]: 2500 }, 'Software']);
    const [itemAudit] = await runner.query(
      `SELECT source FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND table_name = 'portfolio_cost_items' AND action = 'create'`, [s.tenantId, s.request]);
    assert.equal(itemAudit.source, 'ai_chat');

    // Without the member level of the costs: the tools are not offered, and an approval after the
    // right went down is refused, in words.
    const pending = await card(ctx, 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y, pct: 40 });
    await runner.query(`UPDATE role_permissions SET level = 'contributor' WHERE tenant_id = $1 AND resource = 'portfolio_costs' AND level = 'member'`, [s.tenantId]);
    assert.match(await refusal(() => app.get(AiMutationPreviewService).executePreview(ctx, pending.preview_id)), /right to modify the costs of projects and requests/);
    await runner.query(`UPDATE role_permissions SET level = 'member' WHERE tenant_id = $1 AND resource = 'portfolio_costs' AND level = 'contributor' AND role_id IN (SELECT role_id FROM users WHERE id = ANY($2::uuid[]))`, [s.tenantId, [s.users.member, s.users.limited]]);
    const [{ shares }] = await runner.query(`SELECT shares FROM portfolio_project_opex WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3`, [s.tenantId, s.project, s.lines.A]);
    assert.deepEqual(shares, { [Y]: { pct: 30 } }, 'the refused approval wrote nothing');
    const count = await previews(runner, s);
    assert.equal(await refusal(() => card(aiContext(runner, s, 'detailed'), 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y, pct: 40 })), 'AI tool is not available.');
    // MCP writes nothing.
    assert.ok((await refusal(() => card(aiContext(runner, s, 'member', 'mcp'), 'add_cost_item', { entity_type: 'projects', ref: 'PRJ-1', label: 'X', amounts: { [Y]: 1 } }))).length > 0);
    // A line outside the person's access: the screen's words, never a card.
    await as(runner, s, 'limited', async () => {
      const hidden = await refusal(() => card(aiContext(runner, s, 'limited'), 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-2', year: Y, pct: 20 }));
      assert.equal(hidden, 'This budget line is not linked here.');
    });
    assert.equal(await previews(runner, s), count, 'no card for a refused write');
  });
  console.log('ok - the share and the entered cost under approval, as the screen, from ai_chat; refusals');
}

/**
 * A Business Contributor outside the project's team: with another role that reads every project and
 * modifies the costs, Kad writes what the Costs tab's route writes (it opens the project at reader
 * level); without it, the project is not read: no card, no cost block, no reason that confirms it.
 */
async function testTheBusinessContributors(): Promise<void> {
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { AiEntityService } = require('../ai-entity.service');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  const { PortfolioProjectsController } = require('../../portfolio/portfolio-projects.controller');
  await inTransaction(async (runner, s) => {
    const route = { tenantId: s.tenantId, userId: s.contributors.bcReader, userRoles: [], isAdmin: false, queryRunner: runner, manager: runner.manager,
      permissions: { portfolio_projects: 'reader', portfolio_requests: 'reader', portfolio_costs: 'member', ai_chat: 'member' } };
    await app.get(PortfolioProjectsController).setCostsShare('PRJ-1', s.lines.A, { year: Y, pct: 20 }, route);
    const ctx = aiContext(runner, s, 'bcReader');
    const share = await card(ctx, 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y, pct: 25 });
    const executed = await app.get(AiMutationPreviewService).executePreview(ctx, share.preview_id);
    assert.equal(executed.status, 'executed', executed.error_message);
    const [link] = await runner.query(`SELECT shares FROM portfolio_project_opex WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3`, [s.tenantId, s.project, s.lines.A]);
    assert.deepEqual(link.shares, { [Y]: { pct: 25 } }, 'the route wrote, Kad writes the same');

    const count = await previews(runner, s);
    const only = aiContext(runner, s, 'bcOnly');
    assert.equal(await refusal(() => card(only, 'set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y, pct: 30 })), 'Project not found.');
    assert.equal(await previews(runner, s), count, 'no card on a project the person does not read');
    for (const read of [
      () => app.get(AiEntityService).getEntityContext(only, { entity_type: 'projects', entity_id: 'PRJ-1' }),
      () => app.get(AiQueryExecutor).executeDetail(only, { entity_type: 'projects', entity_id: 'PRJ-1' }),
    ]) {
      const refused = await refusal(read);
      assert.match(refused, /not found/i);
      assert.ok(!/Budgeted project|cost|18200/i.test(refused), `nothing of the project: ${refused}`);
    }
  });
  console.log('ok - a Business Contributor writes as the route; a project they do not read gives nothing');
}

/** The real MCP controller, dispatcher and tools, on the transaction, with the person's data access. */
async function mcp(runner: QueryRunner, s: Seed, account: Account) {
  const { AiMcpController } = require('../ai-mcp.controller');
  const { AiCapabilityDispatcherService } = require('../control-plane/dispatcher/ai-capability-dispatcher.service');
  const { AiMcpExposureService } = require('../control-plane/mcp/ai-mcp-exposure.service');
  const { AiMcpAuditService } = require('../control-plane/mcp/ai-mcp-audit.service');
  const { applyDataAccess } = require('../../data-access/data-access');
  const userId = s.users[account];
  const controller = new AiMcpController(
    app.get(AiCapabilityDispatcherService), app.get(AiMcpExposureService), app.get(AiMcpAuditService),
    { assertAllowed: () => undefined },
    {
      runWithContext: async (context: any, fn: (ctx: any) => Promise<unknown>) => {
        await applyDataAccess(runner.manager, userId);
        return fn({ ...context, manager: runner.manager });
      },
    },
  );
  const server = express();
  server.use(express.json());
  server.post('/ai/mcp', (req: any, res, next) => {
    req.tenant = { id: s.tenantId };
    req.user = { sub: userId, aiApiKeyId: null };
    req.aiApiKey = {
      id: null, tenant_id: s.tenantId, user_id: userId,
      mcp_scopes: ['mcp:tools:list', 'mcp:tools:execute'], mcp_allowed_capabilities: ['kanap.read.core'],
      mcp_denied_capabilities: [], mcp_max_effect: 'read', mcp_rate_limit_per_minute: 600,
    };
    controller.handlePost(req, res).catch(next);
  });
  server.use((error: any, _req: any, res: any, _next: any) => {
    res.status(error instanceof HttpException ? error.getStatus() : 500).json({ message: String(error?.message ?? error) });
  });
  const listener = server.listen(0);
  await new Promise((resolve) => listener.once('listening', resolve));
  const url = `http://127.0.0.1:${(listener.address() as AddressInfo).port}/ai/mcp`;
  const call = async (name: string, args: any): Promise<{ isError: boolean; text: string; json?: any }> => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    const text = await response.text();
    const data = text.split('\n').find((entry) => entry.startsWith('data: '));
    const reply = JSON.parse(data ? data.slice('data: '.length) : text);
    if (reply.error) return { isError: true, text: `RPC ${reply.error.code}: ${reply.error.message}` };
    if (!reply.result) return { isError: true, text };
    const content = reply.result.content[0].text;
    return reply.result.isError ? { isError: true, text: content } : { isError: false, text: content, json: JSON.parse(content) };
  };
  return { call, close: () => new Promise((resolve) => listener.close(resolve)) };
}

async function testTheMcpServer(): Promise<void> {
  await inTransaction(async (runner, s) => {
    for (const account of ['member', 'reader', 'none'] as const) {
      await runner.query('SAVEPOINT mcp_account');
      const server = await mcp(runner, s, account);
      try {
        const detail = await server.call('get_entity_detail', { entity_type: 'projects', entity_id: 'PRJ-1' });
        assert.equal(detail.isError, false, detail.text);
        if (account === 'none') {
          assert.equal(detail.json.cost, undefined, 'none: no cost');
          assert.ok(withheld(detail.json).includes('cost'));
        } else {
          assert.equal(detail.json.cost.budget.baseline.total, 18200, `${account}: the budget`);
          assert.equal(/"daily_rate"/.test(detail.text), account === 'member', `${account}: rates only from the detailed view`);
        }
        const context = await server.call('get_entity_context', { entity_type: 'requests', entity_id: 'REQ-1' });
        assert.equal(context.isError, false, context.text);
        assert.equal(context.json.cost?.totals?.[0]?.estimate_amount, account === 'none' ? undefined : 8700, `${account}: the request's estimate`);
      } finally {
        await server.close();
        await runner.query('ROLLBACK TO SAVEPOINT mcp_account');
      }
    }

    // The MCP server writes nothing: the real controller refuses both writes, no card is made.
    const count = await previews(runner, s);
    const server = await mcp(runner, s, 'member');
    try {
      for (const [tool, args] of [
        ['adjust_funded_effort', { ref: 'PRJ-1', line: 'BL-1', person: 'Bob Spec', target_days: 11, effort_type: 'it' }],
        ['set_cost_share', { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: Y, pct: 30 }],
        ['add_cost_item', { entity_type: 'projects', ref: 'PRJ-1', label: 'X', amounts: { [Y]: 1 } }],
      ] as const) {
        const refused = await server.call(tool, args);
        assert.equal(refused.isError, true, `${tool} is refused`);
        assert.match(refused.text, /read only/, refused.text);
      }
    } finally {
      await server.close();
    }
    assert.equal(await previews(runner, s), count, 'no card through MCP');
  });
  console.log('ok - the MCP server reads the block by account and writes nothing');
}

/**
 * A frozen workspace and an expired trial, through the real surface checks (cloud billing on): the
 * cost block is read neither by Kad nor by MCP, no cost card is made, and a card made before is not
 * approved. The same calls pass while the subscription is active.
 */
async function testAFrozenWorkspaceOrAnExpiredTrial(): Promise<void> {
  const { AiPolicyService } = require('../ai-policy.service');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const policy = app.get(AiPolicyService);
  await inTransaction(async (runner, s) => {
    const model = await one(runner,
      `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
       VALUES ($1, 'costs-model', 'custom', 'costs-model', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`, [s.tenantId]);
    await runner.query(
      `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
       VALUES ($1, true, true, false, false, $2, now(), now())`, [s.tenantId, model]);
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) SELECT tenant_id, role_id, 'ai_mcp', 'reader' FROM users WHERE id = $1`, [s.users.member]);
    await runner.query(
      `INSERT INTO subscriptions (tenant_id, status, stripe_subscription_id, stripe_customer_id, plan_name, seat_limit, active_seats,
                                  collection_method, latest_invoice_status, latest_invoice_created)
       VALUES ($1, 'active', $2, $3, 'Kadratis Cloud', NULL, 1, 'charge_automatically', 'paid', now() - interval '10 days')`,
      [s.tenantId, `sub_${s.tenantId.slice(0, 8)}`, `cus_${s.tenantId.slice(0, 8)}`]);
    const stubbed = policy.assertSurfaceAccess;
    const configured = policy.stripeConfig.isConfigured;
    policy.assertSurfaceAccess = realSurfaceAccess;
    policy.stripeConfig.isConfigured = () => true;
    const server = await mcp(runner, s, 'member');
    try {
      const chat = aiContext(runner, s, 'member');
      const tools = app.get(AiToolRegistry);
      const read = () => tools.execute(chat, 'get_entity_detail', { entity_type: 'projects', entity_id: 'PRJ-1' });
      const write = () => card(chat, 'add_cost_item', { entity_type: 'projects', ref: 'PRJ-1', label: 'Frozen', amounts: { [Y]: 1 } });
      // Active: the real checks pass.
      assert.equal(((await read()) as any).cost.budget.baseline.total, 18200, 'active: Kad reads the cost');
      assert.equal((await server.call('get_entity_detail', { entity_type: 'projects', entity_id: 'PRJ-1' })).json?.cost?.budget?.baseline?.total, 18200, 'active: MCP reads the cost');
      const pending = await write();
      assert.equal(pending.status, 'pending');

      for (const [state, sql, reason] of [
        ['frozen', `UPDATE subscriptions SET status = 'past_due', latest_invoice_status = 'open', latest_invoice_created = now() - interval '60 days' WHERE tenant_id = $1`, 'SUBSCRIPTION_FROZEN'],
        ['trial expired', `UPDATE subscriptions SET status = 'trialing', trial_end = now() - interval '1 day', stripe_subscription_id = NULL WHERE tenant_id = $1`, 'TRIAL_EXPIRED'],
      ] as const) {
        await runner.query(sql, [s.tenantId]);
        const refused = (error: any) => error?.getResponse?.()?.error === reason;
        await assert.rejects(read(), refused, `${state}: Kad reads no cost`);
        await assert.rejects(write(), refused, `${state}: no cost card`);
        await assert.rejects(app.get(AiMutationPreviewService).executePreview(chat, pending.preview_id), refused, `${state}: the card made before is not approved`);
        const mcpRead = await server.call('get_entity_detail', { entity_type: 'projects', entity_id: 'PRJ-1' });
        assert.equal(mcpRead.isError, true, `${state}: MCP reads nothing`);
        assert.ok(!mcpRead.text.includes('18200') && !mcpRead.text.includes('Line A'), `${state}: no cost leaves`);
      }
    } finally {
      await server.close();
      policy.assertSurfaceAccess = stubbed;
      policy.stripeConfig.isConfigured = configured;
    }
  });
  console.log('ok - a frozen workspace and an expired trial: no cost read by Kad or MCP, no cost card, through the real checks');
}


async function testFundedEffort() {
  const { PortfolioProjectsController } = require('../../portfolio/portfolio-projects.controller');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const http = app.get(PortfolioProjectsController);
  await inTransaction(async (runner, s) => {
    const { tenantId, project, lines } = s;
    const user_id = await one(runner, "SELECT id FROM users WHERE tenant_id = $1 AND first_name = 'Bob'", [tenantId]);
    await runner.query("UPDATE role_permissions rp SET level = 'member' FROM users u WHERE u.tenant_id = $1 AND u.id = $2 AND rp.tenant_id = u.tenant_id AND rp.role_id = u.role_id AND rp.resource = 'portfolio_projects'", [tenantId, s.users.member]);
    await runner.query('UPDATE portfolio_project_opex SET covered_user_ids = $3 WHERE tenant_id = $1 AND project_id = $2',
      [tenantId, project, JSON.stringify([user_id])]);
    await runner.query('INSERT INTO portfolio_project_opex (tenant_id, project_id, opex_id) VALUES ($1, $2, $3)', [tenantId, s.unfrozen, lines.A]);
    const args = { user_id, target_days: 14.11, effort_type: 'it' };
    const caller = (account: Account) => ({ ...aiContext(runner, s, account), permissions: { ...s.permissions[account], portfolio_projects: 'member' } });
    const ctx = caller('member');
    const before = await http.compareFundedEffort('PRJ-1', lines.A, args, ctx);
    assert.deepEqual(before.blockers, []);
    assert.deepEqual(before.other_projects.map((p: any) => p.id), [s.unfrozen]);
    assert.ok(before.warnings.includes('multiple_lines'));
    assert.equal(before.target_days, 14.11);
    assert.equal(before.after_days, 24.11);
    assert.equal(before.members.find((m: any) => m.user_id === user_id).after_days, 14.11);
    assert.equal(before.years[0].reason, 'no_days');
    const reader = { ...ctx, permissions: { ...ctx.permissions, portfolio_projects: 'reader' } };
    assert.deepEqual((await http.compareFundedEffort(project, lines.A, args, reader)).blockers, ['read_only']);
    await assert.rejects(http.adjustFundedEffort(project, lines.A, { ...args, revision: before.revision }, reader), { status: 403 });
    for (const account of ['reader', 'detailed'] as const) {
      await assert.rejects(http.compareFundedEffort(project, lines.A, args, caller(account)), { status: 403 });
    }
    await runner.query("UPDATE user_data_access_nodes SET access = 'read' WHERE tenant_id = $1 AND user_id = $2", [tenantId, s.users.limited]);
    await as(runner, s, 'limited', async () => {
      const limited = caller('limited');
      await assert.rejects(http.compareFundedEffort(project, lines.B, args, limited), { status: 404 });
      const visible = await http.compareFundedEffort(project, lines.A, args, limited);
      assert.ok(!visible.warnings.includes('multiple_lines'));
      assert.ok(!JSON.stringify(visible).includes(lines.B));
      assert.ok((await http.adjustFundedEffort(project, lines.A, { ...args, revision: visible.revision }, limited)).applied);
    });
    const participant = { ...ctx, userId: s.contributors.bcOnly };
    await assert.rejects(http.compareFundedEffort(project, lines.A, args, participant), { status: 404 });
    await runner.query("INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'business_team')", [tenantId, project, participant.userId]);
    const scoped = await http.compareFundedEffort(project, lines.A, args, participant);
    assert.deepEqual(scoped.other_projects, []);
    assert.ok(!JSON.stringify(scoped).includes(s.unfrozen));
    const input = { line: 'BL-1', person: 'Bob Spec', target_days: 14.11, effort_type: 'it' };
    const server = await mcp(runner, s, 'member');
    try {
      const reply = await server.call('get_entity_detail', { entity_type: 'projects', entity_id: 'PRJ-1', funded_effort: input });
      assert.equal(reply.isError, false, reply.text);
      assert.equal(reply.json.data.funded_effort.after_days, before.after_days);
      assert.deepEqual(reply.json.data.funded_effort.members, before.members);
    } finally { await server.close(); }
    const kad = aiContext(runner, s, 'member');
    const preview = await card(kad, 'adjust_funded_effort', { ...input, ref: 'PRJ-1' });
    assert.equal(preview.status, 'pending');
    assert.match(preview.summary, /Bob Spec/);
    assert.match(preview.summary, /Funded days unknown/);
    assert.match(preview.summary, /Partial or uncertain coverage/);
    const bob = before.members.find((m: any) => m.user_id === user_id);
    assert.equal(bob.remaining_delta_days, 4.11);
    assert.match(JSON.stringify(preview.changes), /Change in remaining work \+4\.11 days/);
    const original = await http.compareFundedEffort(project, lines.A, args, ctx);
    assert.equal(original.before_days, 20);
    await runner.query('UPDATE portfolio_project_opex SET shares = $4 WHERE tenant_id = $1 AND project_id = $2 AND opex_id = $3',
      [tenantId, project, lines.A, JSON.stringify({ [Y]: { pct: 5 } })]);
    const stale = await http.adjustFundedEffort(project, lines.A, { ...args, revision: original.revision }, ctx);
    assert.equal(stale.applied, false);
    assert.ok(stale.blockers.includes('stale'));
    const cards = app.get(AiMutationPreviewService);
    const refused = await cards.executePreview(kad, preview.preview_id);
    assert.equal(refused.status, 'failed');
    assert.match(refused.error_message, /changed/);
    const fresh = await card(kad, 'adjust_funded_effort', { ...input, ref: 'PRJ-1' });
    const result = await cards.executePreview(kad, fresh.preview_id);
    assert.equal(result.status, 'executed', result.error_message);
    const replay = await http.compareFundedEffort(project, lines.A, args, ctx);
    assert.equal(replay.before_days, 24.11);
    assert.equal(replay.after_days, replay.before_days);
    assert.deepEqual(replay.blockers, ['no_change']);
    const log = await runner.query("SELECT after_json FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND source_ref = $3", [tenantId, project, fresh.preview_id]);
    assert.equal(log.length, 2);
    assert.doesNotMatch(JSON.stringify(log), /currency|rate|line_id|unit_price|shares/);
    assert.equal((await routeCosts(runner, s, 'member', 'projects', project) as any).budget.baseline.total, 18200);
  });
}
/** A year that takes the percentage of an earlier one: the same figure in Kad and on the tab, and its writes. */
async function testTheShareCarriedOver(): Promise<void> {
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { AiRecordCostsService } = require('../ai-record-costs.service');
  await inTransaction(async (runner, s) => {
    const ctx = aiContext(runner, s, 'member');
    const next = Y + 1;
    await runner.query(`UPDATE portfolio_projects SET planned_end = $3 WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.project, `${next}-12-31`]);
    const version = await one(runner,
      `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, 'Next', $3, $4) RETURNING id`, [s.tenantId, s.lines.A, `${next}-01-01`, next]);
    await runner.query(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, $3, 20000)`, [s.tenantId, version, `${next}-01-01`]);
    const stored = async (table = 'portfolio_project_opex') => (await runner.query(`SELECT shares FROM ${table} WHERE tenant_id = $1 AND opex_id = $2`, [s.tenantId, s.lines.A]))[0].shares;
    const change = { entity_type: 'projects', ref: 'PRJ-1', line: 'BL-1', year: next };
    const approve = async (preview: any) => {
      const executed = await app.get(AiMutationPreviewService).executePreview(ctx, preview.preview_id);
      assert.equal(executed.status, 'executed', executed.error_message);
    };

    const route: any = await routeCosts(runner, s, 'member', 'projects', s.project);
    const { cost } = await app.get(AiRecordCostsService).costBlock(ctx, 'projects', s.project);
    assertSameFigures(cost, route, 'a share carried over');
    const entry = (cost as any).lines.find((line: any) => line.product_name === 'Line A').years.find((year: any) => year.year === next);
    assert.deepEqual([entry.amount, entry.share, entry.share_from], [2000, { pct: 10 }, Y]);

    assert.match(await refusal(() => card(ctx, 'set_cost_share', { ...change, carry_over: true })), new RegExp(`already 10 % \\(carried over from ${Y}\\)`));
    const whole = await card(ctx, 'set_cost_share', { ...change, whole_line: true });
    assert.deepEqual(whole.changes.cost_share, { label: `Share ${next}`, from: `10 % (carried over from ${Y})`, to: '100 %', format: 'text' });
    await approve(whole);
    assert.deepEqual(await stored(), { [Y]: { pct: 10 }, [next]: { pct: 100 } });

    const clear = await card(ctx, 'set_cost_share', { ...change, carry_over: true });
    assert.deepEqual(clear.changes.cost_share, { label: `Share ${next}`, from: '100 %', to: `10 % (carried over from ${Y})`, format: 'text' });
    // The percentage the card promises changes before the approval: refused.
    await runner.query('SAVEPOINT moved');
    await runner.query(`UPDATE portfolio_project_opex SET shares = jsonb_set(shares, ARRAY[$3], '{"pct":20}') WHERE tenant_id = $1 AND opex_id = $2`, [s.tenantId, s.lines.A, String(Y)]);
    const refused = await app.get(AiMutationPreviewService).executePreview(ctx, clear.preview_id);
    assert.equal(refused.status, 'failed');
    assert.match(refused.error_message, /changed after the preview/);
    await runner.query('ROLLBACK TO SAVEPOINT moved');
    await approve(clear);
    assert.deepEqual(await stored(), { [Y]: { pct: 10 } });

    // An amount on the first year: the next one keeps its 10 %, as by the window.
    await approve(await card(ctx, 'set_cost_share', { ...change, year: Y, amount: 2500 }));
    assert.deepEqual(await stored(), { [Y]: { amount: 2500 }, [next]: { pct: 10 } });

    // A request, on a year its tab does not show yet.
    await runner.query(`UPDATE portfolio_request_opex SET shares = $3 WHERE tenant_id = $1 AND opex_id = $2`, [s.tenantId, s.lines.A, JSON.stringify({ [Y]: { pct: 25 } })]);
    const request = await card(ctx, 'set_cost_share', { ...change, entity_type: 'requests', ref: 'REQ-1', whole_line: true });
    assert.deepEqual([request.changes.cost_share.from, request.changes.cost_share.to], [`25 % (carried over from ${Y})`, '100 %']);
    await approve(request);
    assert.deepEqual(await stored('portfolio_request_opex'), { [Y]: { pct: 25 }, [next]: { pct: 100 } });
  });
  console.log('ok - a share carried over: the same figure for Kad and the tab, 100 % for the whole line, and back');
}

async function run(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-record-costs.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  dataSource = app.get(DataSource);
  const { AiPolicyService } = require('../ai-policy.service');
  // The surface checks (tenant AI settings, provider) are tested by the frozen workspace only.
  const policy = app.get(AiPolicyService);
  realSurfaceAccess = policy.assertSurfaceAccess.bind(policy);
  policy.assertSurfaceAccess = async () => undefined;
  const failures: string[] = [];
  try {
    for (const [name, test] of [
      ['five accounts', testTheBlockForFiveAccounts],
      ['time zone', testTheTimeZoneOfThePerson],
      ['row of a covered member', testTheRowOfACoveredMember],
      ['uncosted days since freeze', testUncostedDaysSinceFreeze],
      ['language', testTheRightInThePersonsLanguage],
      ['limits', async () => testTheLimitsSpeakOfTheTab()],
      ['two writes', testTheTwoWrites],
      ['share carried over', testTheShareCarriedOver],
      ['funded effort', testFundedEffort],
      ['business contributors', testTheBusinessContributors],
      ['mcp', testTheMcpServer],
      ['frozen', testAFrozenWorkspaceOrAnExpiredTrial],
    ] as Array<[string, () => Promise<void>]>) {
      try {
        await test();
      } catch (error: any) {
        failures.push(`${name}: ${error?.stack ?? error}`);
      }
    }
  } finally {
    await app.close();
  }
  if (failures.length) {
    console.error(failures.join('\n\n'));
    process.exit(1);
  }
  console.log('ai-record-costs.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack ?? error);
  process.exit(1);
});
