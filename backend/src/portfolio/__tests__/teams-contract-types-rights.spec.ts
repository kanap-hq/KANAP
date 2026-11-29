import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { PermissionGuard } from '../../auth/permission.guard';
import { PortfolioEmploymentTypesController } from '../portfolio-employment-types.controller';
import { PortfolioTeamsController } from '../portfolio-teams.controller';

// The teams and the contract types are read by the portfolio pages (portfolio requests, Reader)
// and by the portfolio settings page (portfolio settings, Reader): either level opens the list and
// a record. The list of the teams also opens to a portfolio reports Reader (the capacity heatmap
// filters by team). Creating, changing, deleting, checking a delete and adding the default values
// stay with the portfolio settings administrators.

function guardFor(levels: Record<string, string>): PermissionGuard {
  const user = { id: 'u-1', status: 'enabled', role_id: 'r-1', role: { role_name: 'Portfolio settings' } };
  const manager = { getRepository: () => ({ find: async () => [] }) };
  return new PermissionGuard(
    new Reflector(),
    { findById: async () => user } as any,
    { listForRoles: async () => new Map(Object.entries(levels)) } as any,
    { manager } as any,
    { isConfigured: () => false } as any,
  );
}

const METHODS: Record<string, string> = {
  list: 'GET', get: 'GET', create: 'POST', update: 'PATCH', delete: 'DELETE', deleteCheck: 'POST', seedDefaults: 'POST',
};

type Controller = typeof PortfolioTeamsController | typeof PortfolioEmploymentTypesController;

function context(controller: Controller, route: string): ExecutionContext {
  const req = { user: { sub: 'u-1' }, method: METHODS[route] };
  return {
    getHandler: () => (controller.prototype as any)[route],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}), getNext: () => undefined }),
  } as unknown as ExecutionContext;
}

async function allowed(controller: Controller, levels: Record<string, string>, route: string): Promise<boolean> {
  try {
    return await guardFor(levels).canActivate(context(controller, route));
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

async function run() {
  for (const [label, controller] of [['teams', PortfolioTeamsController], ['contract types', PortfolioEmploymentTypesController]] as const) {
    for (const route of ['list', 'get']) {
      const what = `${label} ${route}`;
      assert.equal(await allowed(controller, { portfolio_settings: 'reader' }, route), true, `${what}: a portfolio settings reader`);
      assert.equal(await allowed(controller, { portfolio_requests: 'reader' }, route), true, `${what}: a portfolio requests reader`);
      assert.equal(await allowed(controller, { portfolio_projects: 'admin', tasks: 'admin' }, route), false, `${what}: neither level`);
    }
    for (const route of ['create', 'update', 'delete', 'deleteCheck', 'seedDefaults']) {
      const what = `${label} ${route}`;
      assert.equal(await allowed(controller, { portfolio_settings: 'admin' }, route), true, `${what}: a portfolio settings administrator`);
      assert.equal(await allowed(controller, { portfolio_settings: 'member', portfolio_requests: 'admin', portfolio_reports: 'admin' }, route), false,
        `${what}: below the settings administrator`);
    }
  }
  // The capacity heatmap reads the list of the teams with the portfolio reports Reader level.
  assert.equal(await allowed(PortfolioTeamsController, { portfolio_reports: 'reader' }, 'list'), true, 'teams list: a portfolio reports reader');
  assert.equal(await allowed(PortfolioTeamsController, { portfolio_reports: 'reader' }, 'get'), false, 'a team: not for a portfolio reports reader alone');
  assert.equal(await allowed(PortfolioEmploymentTypesController, { portfolio_reports: 'reader' }, 'list'), false, 'contract types: not for a portfolio reports reader alone');
  console.log('teams-contract-types-rights.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
