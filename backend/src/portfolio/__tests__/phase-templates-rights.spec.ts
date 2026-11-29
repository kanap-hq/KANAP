import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { PermissionGuard } from '../../auth/permission.guard';
import { PortfolioPhaseTemplatesController } from '../portfolio-phase-templates.controller';

// The phase templates are read by the project pages (portfolio projects, Reader) and by the
// portfolio settings page (portfolio settings, Reader): either level opens the list and a template.
// Creating, changing and deleting a template stays with the portfolio settings administrators.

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

const METHODS: Record<string, string> = { list: 'GET', get: 'GET', create: 'POST', update: 'PATCH', delete: 'DELETE' };

function context(route: string): ExecutionContext {
  const req = { user: { sub: 'u-1' }, method: METHODS[route] };
  return {
    getHandler: () => (PortfolioPhaseTemplatesController.prototype as any)[route],
    getClass: () => PortfolioPhaseTemplatesController,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}), getNext: () => undefined }),
  } as unknown as ExecutionContext;
}

async function allowed(levels: Record<string, string>, route: string): Promise<boolean> {
  try {
    return await guardFor(levels).canActivate(context(route));
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

async function run() {
  for (const route of ['list', 'get']) {
    assert.equal(await allowed({ portfolio_settings: 'reader' }, route), true, `${route}: a portfolio settings reader`);
    assert.equal(await allowed({ portfolio_projects: 'reader' }, route), true, `${route}: a portfolio projects reader`);
    assert.equal(await allowed({ portfolio_requests: 'admin' }, route), false, `${route}: neither level`);
  }
  for (const route of ['create', 'update', 'delete']) {
    assert.equal(await allowed({ portfolio_settings: 'admin' }, route), true, `${route}: a portfolio settings administrator`);
    assert.equal(await allowed({ portfolio_settings: 'member', portfolio_projects: 'admin' }, route), false, `${route}: below the settings administrator`);
  }
  console.log('phase-templates-rights.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
