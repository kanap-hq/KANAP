import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from '../../auth/permission.guard';
import { PortfolioProjectsController } from '../portfolio-projects.controller';
import { PortfolioRequestsController } from '../portfolio-requests.controller';
import { costsViewOf, spreadOverYears } from '../portfolio-time-costs.service';

// The cost of a project's and a request's time, around its computation (the figures are in
// portfolio-time-costs.integration.spec.ts):
// - the two routes open from `portfolio_costs:reader`, on a project or request the person may open
//   (a 403 MODULE_RIGHT_REQUIRED that names the right missing otherwise);
// - the view: amounts by contract type for a reader, person by person from "Detailed reader";
// - what has no date spreads in equal parts per day from the later of today and the planned start
//   to the planned end, on the current year without dates;
// - nothing in `src/ai` imports the service: Kad and MCP never read a rate through it.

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

function contextFor(controller: any, req: any): ExecutionContext {
  return {
    getHandler: () => controller.prototype.getCosts,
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
  }
}

/** The handlers: the right on the record's module, the record opened, the view of the person. */
async function testTheHandlers() {
  const calls: unknown[] = [];
  const timeCosts = {
    projectCosts: async (...args: unknown[]) => { calls.push(['project', ...args.slice(0, 3)]); return {}; },
    requestCosts: async (...args: unknown[]) => { calls.push(['request', ...args.slice(0, 3)]); return {}; },
  };
  const none = undefined as any;
  const projects: any = new PortfolioProjectsController(none, none, none, none, none, none, none, none, timeCosts as any);
  const requests: any = new PortfolioRequestsController(none, none, none, none, none, none, none, none, none, timeCosts as any);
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
  await requests.getCosts('REQ-1', req({ portfolio_costs: 'member', portfolio_requests: 'reader' }));
  assert.deepEqual(opened, ['project PRJ-1 reader', 'project PRJ-1 reader', 'request REQ-1 reader', 'request REQ-1 reader']);
  assert.deepEqual(calls, [
    ['project', 't-1', 'p-1', 'reader'],
    ['project', 't-1', 'p-1', 'detailed'],
    ['request', 't-1', 'r-1', 'reader'],
    ['request', 't-1', 'r-1', 'detailed'],
  ]);
}

function testTheView() {
  assert.equal(costsViewOf({ permissions: { portfolio_costs: 'reader' } }), 'reader');
  for (const level of ['contributor', 'member', 'admin']) assert.equal(costsViewOf({ permissions: { portfolio_costs: level } }), 'detailed', level);
  assert.equal(costsViewOf({ isAdmin: true }), 'detailed', 'an Administrator');
}

function testTheSpread() {
  const spread = (days: number, today: string, start: string | null, end: string | null) => Object.fromEntries(spreadOverYears(days, { today, start, end }));
  // 92 days in 2026 (from today, after the start), 92 in 2027.
  assert.deepEqual(spread(10, '2026-10-01', '2026-01-01', '2027-04-02'), { 2026: 5, 2027: 5 });
  // A start after today: from the start. 2026-12-31 and 2027-01-01, one day each.
  assert.deepEqual(spread(4, '2026-03-01', '2026-12-31', '2027-01-01'), { 2026: 2, 2027: 2 });
  // No dates, or an end already passed: everything on the current year.
  assert.deepEqual(spread(6, '2026-03-01', null, null), { 2026: 6 });
  assert.deepEqual(spread(6, '2026-03-01', '2024-01-01', '2025-06-30'), { 2026: 6 });
  assert.deepEqual(spread(0, '2026-03-01', null, null), {});
}

/** Kad and MCP read nothing of the costs: no file of `src/ai` imports the service. */
function testNoAiImport() {
  const root = join(__dirname, '..', '..', 'ai');
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.ts') && readFileSync(path, 'utf8').includes('portfolio-time-costs')) offenders.push(path);
    }
  };
  walk(root);
  assert.deepEqual(offenders, []);
}

async function run() {
  await testTheGuard();
  await testTheHandlers();
  testTheView();
  testTheSpread();
  testNoAiImport();
  console.log('portfolio-time-costs.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
