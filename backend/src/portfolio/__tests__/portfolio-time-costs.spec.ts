import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from '../../auth/permission.guard';
import { PortfolioProjectsController } from '../portfolio-projects.controller';
import { PortfolioRequestsController } from '../portfolio-requests.controller';
import { backendPath } from '../../common/__tests__/backend-root';
import { costsViewOf, remainingDays, spreadOverYears } from '../portfolio-time-costs.service';
import { AI_COST_IMPORTERS } from './ai-cost-importers';

// The cost of a project's and a request's time, around its computation (the figures are in
// portfolio-time-costs.integration.spec.ts):
// - the two routes open from `portfolio_costs:reader`, on a project or request the person may open
//   (a 403 MODULE_RIGHT_REQUIRED that names the right missing otherwise), without any right on the
//   budget: the lines come with their share to whoever reads the costs (E3-7); their writes from
//   `portfolio_costs:member`;
// - the view: amounts by contract type for a reader, person by person from "Detailed reader";
// - the estimate spreads in equal parts per day over the planned dates, from the planned start to
//   the planned end; the remaining work from the later of today and the planned start to the planned
//   end; without both dates (or an end before the start), both follow the second rule;
// - in `src/ai`, only the builder of the `cost` block and Kad's two cost writes import the services
//   of the costs, named one by one: Kad and MCP read the costs as the Costs tab gives them;
// - only the budget's service, its migration and the inventories name the table of its photos: their
//   detail is read only through the masking of `portfolio-cost-baselines.service.ts` (E3-12).

type Rights = Array<[string, string]>;

function guardFor(rights: Rights): PermissionGuard {
  const user = { id: 'u-1', status: 'enabled', role_id: 'r-1', role: { role_name: 'Custom' } };
  return new PermissionGuard(
    new Reflector(),
    { findById: async () => user } as any,
    { listForRoles: async () => new Map([['tasks', 'reader'], ...rights]) } as any,
    { manager: { getRepository: () => ({ find: async () => [] }) } } as any,
    { isConfigured: () => false } as any,
  );
}

function contextFor(controller: any, req: any, handler = 'getCosts'): ExecutionContext {
  return {
    getHandler: () => controller.prototype[handler],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}), getNext: () => undefined }),
  } as unknown as ExecutionContext;
}

async function refusal(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    assert.ok(error instanceof ForbiddenException, 'a 403');
    const body = error.getResponse() as any;
    assert.equal(body.code, 'MODULE_RIGHT_REQUIRED');
    return body.params;
  }
  return assert.fail('refused');
}

async function testTheGuard() {
  for (const controller of [PortfolioProjectsController, PortfolioRequestsController]) {
    const req = () => ({ user: { sub: 'u-1' }, method: 'GET' });
    const without = await refusal(() => guardFor([['portfolio_projects', 'admin'], ['portfolio_requests', 'admin']]).canActivate(contextFor(controller, req())) as Promise<boolean>);
    assert.deepEqual(without, { resource: 'portfolio_costs', level: 'reader' }, `${controller.name}: the costs right is needed`);
    assert.equal(await guardFor([['portfolio_costs', 'reader']]).canActivate(contextFor(controller, req())), true, `${controller.name}: a reader of the costs passes the guard`);
    // The writes of the costs (links, shares, covered members, entered costs): the member level (D7).
    // A request covers no one: no `setCostsCovered` there.
    const writes = ['linkCostsLine', 'unlinkCostsLine', 'setCostsShare', 'createCostsItem', 'updateCostsItem', 'deleteCostsItem',
      ...(controller === PortfolioProjectsController ? ['setCostsCovered'] : [])];
    if (controller === PortfolioRequestsController) assert.equal((controller.prototype as any).setCostsCovered, undefined);
    for (const handler of writes) {
      const post = () => ({ user: { sub: 'u-1' }, method: 'POST' });
      const reader = await refusal(() => guardFor([['portfolio_costs', 'contributor']]).canActivate(contextFor(controller, post(), handler)) as Promise<boolean>);
      assert.deepEqual(reader, { resource: 'portfolio_costs', level: 'member' }, `${controller.name}.${handler}: the member level is needed`);
      assert.equal(await guardFor([['portfolio_costs', 'member']]).canActivate(contextFor(controller, post(), handler)), true, `${controller.name}.${handler}: a member passes`);
    }
  }
  // The budget of a project (E3-11): frozen by a member of the costs, taken again by an administrator.
  // A request has no budget.
  const post = () => ({ user: { sub: 'u-1' }, method: 'POST' });
  const freeze = (rights: Rights) => guardFor(rights).canActivate(contextFor(PortfolioProjectsController, post(), 'freezeCostsBaseline')) as Promise<boolean>;
  const redo = (rights: Rights) => guardFor(rights).canActivate(contextFor(PortfolioProjectsController, post(), 'redoCostsBaseline')) as Promise<boolean>;
  assert.deepEqual(await refusal(() => freeze([['portfolio_costs', 'contributor']])), { resource: 'portfolio_costs', level: 'member' });
  assert.equal(await freeze([['portfolio_costs', 'member']]), true);
  assert.deepEqual(await refusal(() => redo([['portfolio_costs', 'member']])), { resource: 'portfolio_costs', level: 'admin' });
  assert.equal(await redo([['portfolio_costs', 'admin']]), true);
  assert.equal((PortfolioRequestsController.prototype as any).freezeCostsBaseline, undefined);
}

/** The handlers: the right on the record's module, the record opened, the view of the person. */
async function testTheHandlers() {
  const calls: unknown[] = [];
  const timeCosts = {
    projectCosts: async (...args: any[]) => { calls.push(['project', ...args.slice(0, 3), args[3].readsBudget]); return {}; },
    requestCosts: async (...args: any[]) => { calls.push(['request', ...args.slice(0, 3), args[3].readsBudget]); return {}; },
  };
  const none = undefined as any;
  // A project's costs come with its budget (`PortfolioCostBaselinesService`), which reads them.
  const projects: any = new PortfolioProjectsController(none, none, none, none, none, none, none, none, none, none, timeCosts as any);
  const requests: any = new PortfolioRequestsController(none, none, none, none, none, none, none, none, none, timeCosts as any, none);
  const opened: string[] = [];
  projects.resolveForAccess = async (ref: string, _ctx: unknown, level: string) => { opened.push(`project ${ref} ${level}`); return { id: 'p-1' }; };
  requests.resolveForAccess = async (ref: string, _req: unknown, level: string) => { opened.push(`request ${ref} ${level}`); return { id: 'r-1' }; };
  const manager = {};
  const ctx = (permissions: Record<string, string>) => ({ tenantId: 't-1', manager, permissions, isAdmin: false });
  const req = (permissions: Record<string, string>) => ({ tenant: { id: 't-1' }, queryRunner: { manager }, permissions, isAdmin: false });

  assert.deepEqual(await refusal(() => projects.getCosts('PRJ-1', ctx({ portfolio_costs: 'admin' }))), { resource: 'portfolio_projects', level: 'reader' });
  assert.deepEqual(await refusal(() => requests.getCosts('REQ-1', req({ portfolio_costs: 'admin' }))), { resource: 'portfolio_requests', level: 'reader' });
  assert.deepEqual(opened, [], 'no record opened without its module');

  await projects.getCosts('PRJ-1', ctx({ portfolio_costs: 'reader', portfolio_projects: 'reader' }));
  await projects.getCosts('PRJ-1', ctx({ portfolio_costs: 'contributor', portfolio_projects: 'reader' }));
  await requests.getCosts('REQ-1', req({ portfolio_costs: 'reader', portfolio_requests: 'reader' }));
  await requests.getCosts('REQ-1', req({ portfolio_costs: 'member', portfolio_requests: 'reader', budget: 'reader' }));
  assert.deepEqual(opened, ['project PRJ-1 reader', 'project PRJ-1 reader', 'request REQ-1 reader', 'request REQ-1 reader']);
  // The supplier of a line only for a reader of the budget (C9).
  assert.deepEqual(calls, [
    ['project', 't-1', 'p-1', 'reader', false],
    ['project', 't-1', 'p-1', 'detailed', false],
    ['request', 't-1', 'r-1', 'reader', false],
    ['request', 't-1', 'r-1', 'detailed', true],
  ]);
}

function testTheView() {
  assert.equal(costsViewOf({ permissions: { portfolio_costs: 'reader' } }), 'reader');
  for (const level of ['contributor', 'member', 'admin']) assert.equal(costsViewOf({ permissions: { portfolio_costs: level } }), 'detailed', level);
  assert.equal(costsViewOf({ isAdmin: true }), 'detailed', 'an Administrator');
}

/**
 * P45, R29: the logged time uses up the estimate first, whatever the progress. Six days estimated at
 * 410: the expected landing is (logged + remaining) x 410, the larger of the estimate and the actual.
 */
function testTheRemainingDays() {
  const landing = (logged: number) => (logged + remainingDays(6, logged)) * 410;
  assert.equal(landing(2), 2460, '2 days logged: the estimate');
  assert.equal(landing(7), 2870, 'logged beyond the estimate: the actual');
  assert.equal(landing(5), 2460, '5 logged (at 50 % or any progress): the estimate');
  assert.equal(landing(4), 2460, '4 logged (at 100 % or any progress): the estimate');
}

function testTheSpread() {
  type What = 'estimate' | 'remaining';
  const spread = (days: number, today: string, start: string | null, end: string | null, what: What = 'remaining') =>
    Object.fromEntries(spreadOverYears(days, { today, start, end }, what));
  const both = (days: number, today: string, start: string | null, end: string | null) =>
    ({ estimate: spread(days, today, start, end, 'estimate'), remaining: spread(days, today, start, end, 'remaining') });

  // The remaining work. 92 days in 2026 (from today, after the start), 92 in 2027.
  assert.deepEqual(spread(10, '2026-10-01', '2026-01-01', '2027-04-02'), { 2026: 5, 2027: 5 });
  // No dates, or an end already passed: everything on the current year.
  assert.deepEqual(spread(6, '2026-03-01', null, null), { 2026: 6 });
  assert.deepEqual(spread(6, '2026-03-01', '2024-01-01', '2025-06-30'), { 2026: 6 });
  assert.deepEqual(spread(0, '2026-03-01', null, null), {});

  // A project under way, 2025-04-01 to 2027-03-31, read on 2026-12-07. The estimate over the planned
  // dates: 275 days in 2025, 365 in 2026, 90 in 2027 (730). The remaining work from today: 25 days
  // in 2026, 90 in 2027 (115).
  assert.deepEqual(spread(730, '2026-12-07', '2025-04-01', '2027-03-31', 'estimate'), { 2025: 275, 2026: 365, 2027: 90 });
  assert.deepEqual(spread(115, '2026-12-07', '2025-04-01', '2027-03-31', 'remaining'), { 2026: 25, 2027: 90 });
  // Read on another day, the estimate gives the same figures.
  for (const today of ['2024-06-01', '2025-04-01', '2027-03-31', '2028-01-01']) {
    assert.deepEqual(spread(730, today, '2025-04-01', '2027-03-31', 'estimate'), { 2025: 275, 2026: 365, 2027: 90 }, today);
  }
  // An end already passed: the estimate stays on its planned years (366 days in 2024, 181 in 2025),
  // the remaining work goes on the current year.
  assert.deepEqual(spread(547, '2026-03-01', '2024-01-01', '2025-06-30', 'estimate'), { 2024: 366, 2025: 181 });
  assert.deepEqual(spread(6, '2026-03-01', '2024-01-01', '2025-06-30', 'remaining'), { 2026: 6 });
  // A project to come: the same window for both. 2026-12-31 and 2027-01-01, one day each.
  assert.deepEqual(both(4, '2026-03-01', '2026-12-31', '2027-01-01'), { estimate: { 2026: 2, 2027: 2 }, remaining: { 2026: 2, 2027: 2 } });
  // A single date, or an end before the start: the estimate follows the remaining work's rule.
  assert.deepEqual(both(6, '2026-03-01', null, null), { estimate: { 2026: 6 }, remaining: { 2026: 6 } });
  assert.deepEqual(both(6, '2026-03-01', '2025-01-01', null), { estimate: { 2026: 6 }, remaining: { 2026: 6 } });
  // Only an end: from today, 30 days in 2026 and 30 in 2027.
  assert.deepEqual(both(6, '2026-12-02', null, '2027-01-30'), { estimate: { 2026: 3, 2027: 3 }, remaining: { 2026: 3, 2027: 3 } });
  // An end before the start: everything on the start's day.
  assert.deepEqual(both(6, '2026-03-01', '2027-02-01', '2026-05-01'), { estimate: { 2027: 6 }, remaining: { 2027: 6 } });
}

/**
 * The `.ts` sources under `src/<dir>`, test folders left out, read from the backend directory: under
 * ts-node as from the compiled suite (`ci-dist/`, where no `.ts` file is copied). Fails when it read
 * none, so that a guard never passes on an empty tree.
 */
function sourcesUnder(dir: string): Array<{ rel: string; text: string }> {
  const src = backendPath('src');
  const files: Array<{ rel: string; text: string }> = [];
  const walk = (path: string) => {
    for (const name of readdirSync(path)) {
      const child = join(path, name);
      if (statSync(child).isDirectory()) {
        if (name !== '__tests__') walk(child);
      } else if (name.endsWith('.ts')) {
        files.push({ rel: relative(src, child).split(sep).join('/'), text: readFileSync(child, 'utf8') });
      }
    }
  };
  walk(join(src, dir));
  assert.ok(files.length > 0, `no source read under src/${dir}`);
  return files;
}

/**
 * Kad and MCP read the costs through one builder, the `cost` block, and Kad writes them through two
 * operations under approval: no other file of `src/ai` imports the services of the costs.
 */

function testNoAiImport() {
  const importers = sourcesUnder('ai')
    .filter((file) => /portfolio-(?:time-)?costs|portfolio-cost-(?:writes|baselines|rates)/.test(file.text))
    .map((file) => file.rel);
  assert.deepEqual(importers.sort(), [...AI_COST_IMPORTERS]);
}

/**
 * The photos of a project's budget keep every line, whoever may read it: only their service reads
 * them, masked for the reader. Anything else naming the table (a query of Kad or MCP, a report) would
 * read the detail whole. The tests are left out.
 */
const BASELINE_TABLE_NAMED_BY = [
  'admin/tenants/tenant-purge.inventory.ts',
  'audit/record-history/records/portfolio_projects.ts',
  'audit/right-closed-labels.ts',
  'common/tenant-isolation.inventory.ts',
  'migrations/1856520000000-portfolio-project-cost-baselines.ts',
  'portfolio/portfolio-cost-baselines.service.ts',
];

function testTheBaselineTableIsNamedByItsOwnersOnly() {
  const naming = sourcesUnder('').filter((file) => file.text.includes('portfolio_project_cost_baselines')).map((file) => file.rel);
  assert.deepEqual(naming.sort(), BASELINE_TABLE_NAMED_BY);
}

async function run() {
  await testTheGuard();
  await testTheHandlers();
  testTheView();
  testTheSpread();
  testTheRemainingDays();
  testNoAiImport();
  testTheBaselineTableIsNamedByItsOwnersOnly();
  console.log('portfolio-time-costs.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
