import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from '../../auth/permission.guard';
import { PortfolioCostRatesController } from '../portfolio-cost-rates.controller';

// The routes of the daily rates through the real PermissionGuard and the real route metadata: the
// rates are read from `portfolio_costs:contributor` ("Detailed reader") and written at `admin`.
// Below the level, a 403 `MODULE_RIGHT_REQUIRED` that names the right and the level missing; the
// portfolio's own rights, the administrator of the portfolio settings included, open none of them.

type Kind = 'read' | 'write';

const ROUTES: Array<[string, string, Kind]> = [
  ['GET portfolio/cost-rates', 'list', 'read'],
  ['PUT portfolio/cost-rates/employment-types/:id', 'setEmploymentTypeRate', 'write'],
  ['DELETE portfolio/cost-rates/employment-types/:id', 'clearEmploymentTypeRate', 'write'],
  ['PUT portfolio/cost-rates/contributors/:id', 'setContributorRate', 'write'],
  ['DELETE portfolio/cost-rates/contributors/:id', 'clearContributorRate', 'write'],
];

type Rights = Array<[string, string]>;
const READ_REFUSED: [string, string] = ['portfolio_costs', 'contributor'];
const WRITE_REFUSED: [string, string] = ['portfolio_costs', 'admin'];

const PERSONS: Array<{ name: string; rights: Rights; administrator?: boolean; opens: Record<Kind, true | [string, string]> }> = [
  {
    name: 'the portfolio without the costs',
    rights: [['portfolio_settings', 'admin'], ['portfolio_projects', 'admin'], ['portfolio_requests', 'admin'], ['organization', 'admin'], ['users', 'admin']],
    opens: { read: READ_REFUSED, write: WRITE_REFUSED },
  },
  { name: 'portfolio_costs:reader', rights: [['portfolio_costs', 'reader']], opens: { read: READ_REFUSED, write: WRITE_REFUSED } },
  { name: 'portfolio_costs:contributor', rights: [['portfolio_costs', 'contributor']], opens: { read: true, write: WRITE_REFUSED } },
  { name: 'portfolio_costs:member', rights: [['portfolio_costs', 'member']], opens: { read: true, write: WRITE_REFUSED } },
  { name: 'portfolio_costs:admin', rights: [['portfolio_costs', 'admin']], opens: { read: true, write: true } },
  { name: 'Administrator', rights: [], administrator: true, opens: { read: true, write: true } },
];

function guardFor(rights: Rights, administrator = false): PermissionGuard {
  const user = { id: 'u-1', status: 'enabled', role_id: 'r-1', role: { role_name: administrator ? 'Administrator' : 'Custom' } };
  const manager = { getRepository: () => ({ find: async () => [] }) };
  return new PermissionGuard(
    new Reflector(),
    { findById: async () => user } as any,
    // Something else the role gives, so that no person reads as "no access at all".
    { listForRoles: async () => new Map([['tasks', 'reader'], ...rights]) } as any,
    { manager } as any,
    { isConfigured: () => false } as any,
  );
}

function contextFor(method: string, req: any): ExecutionContext {
  const handler = (PortfolioCostRatesController.prototype as any)[method];
  assert.equal(typeof handler, 'function', `${method} exists`);
  return {
    getHandler: () => handler,
    getClass: () => PortfolioCostRatesController,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}), getNext: () => undefined }),
  } as unknown as ExecutionContext;
}

async function testTheMatrix() {
  for (const person of PERSONS) {
    for (const [route, method, kind] of ROUTES) {
      const expected = person.opens[kind];
      const req = { user: { sub: 'u-1' }, method: route.split(' ')[0] };
      const attempt = guardFor(person.rights, person.administrator).canActivate(contextFor(method, req));
      if (expected === true) {
        assert.equal(await attempt, true, `${person.name}: ${route} opens`);
      } else {
        await assert.rejects(attempt, (error: unknown) => {
          assert.ok(error instanceof ForbiddenException, `${person.name}: ${route}: a 403`);
          const body = (error as ForbiddenException).getResponse() as any;
          assert.equal(body.code, 'MODULE_RIGHT_REQUIRED', `${person.name}: ${route}: the module right refusal`);
          assert.deepEqual(body.params, { resource: expected[0], level: expected[1] }, `${person.name}: ${route}: names the right missing`);
          return true;
        }, `${person.name}: ${route} refused`);
      }
    }
  }
}

/** Every route of the controller is in the matrix, on the costs right alone. */
function testEveryRouteIsListed() {
  const methods = Object.getOwnPropertyNames(PortfolioCostRatesController.prototype).filter((name) => name !== 'constructor');
  assert.deepEqual(methods.sort(), ROUTES.map(([, method]) => method).sort());
  for (const [route, method] of ROUTES) {
    const meta = Reflect.getMetadata('require_level', (PortfolioCostRatesController.prototype as any)[method]);
    assert.equal(meta?.resource, 'portfolio_costs', `${route}: @RequireLevel names portfolio_costs`);
  }
}

async function run() {
  testEveryRouteIsListed();
  await testTheMatrix();
  console.log(`portfolio-cost-rates-routes.spec: ${ROUTES.length} routes x ${PERSONS.length} persons: ok`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
