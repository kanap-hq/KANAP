import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { REQUIRE_ANY_LEVEL_KEY, REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { PermissionGuard } from '../../auth/permission.guard';
import { RolesController } from '../roles.controller';

// Admin › Roles is read by a person who administers users, and, read-only, by a person who reads
// the organization: the two reads (the list and a role's rights) let both through and refuse a
// person with neither right (403 `MODULE_RIGHT_REQUIRED` naming the users administration). The
// organization reader is served only with access to all data (403 `DATA_ACCESS_LIMITED` otherwise);
// the users administrator reads them whatever their access, as before. Every write of a role stays
// with the users administration.

const READS = ['getRoles', 'getRolePermissions'] as const;
const WRITES = ['createRole', 'updateRole', 'deleteRole', 'duplicateRole', 'setRolePermissions'] as const;

function guardFor(permissions: Array<[string, string]>): PermissionGuard {
  const user = { id: 'u-1', status: 'enabled', role_id: 'r-1', role: { role_name: 'Custom' } };
  const manager = { getRepository: () => ({ find: async () => [] }) };
  return new PermissionGuard(
    new Reflector(),
    { findById: async () => user } as any,
    { listForRoles: async () => new Map(permissions) } as any,
    { manager } as any,
    { isConfigured: () => false } as any,
  );
}

function context(route: string, req: any = { user: { sub: 'u-1' }, method: 'GET' }): ExecutionContext {
  return {
    getHandler: () => (RolesController.prototype as any)[route],
    getClass: () => RolesController,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}), getNext: () => undefined }),
  } as unknown as ExecutionContext;
}

/** The controller on stubs: one custom role with no right. */
function controller(): RolesController {
  const role = { id: 'r-9', role_name: 'Buyers', is_system: false, is_built_in: false };
  const manager = {
    getRepository: () => ({ findOne: async () => role }),
    query: async () => [],
  };
  return new RolesController(
    { list: async () => [role], userCounts: async () => new Map([['r-9', 2]]) } as any,
    { getRolePermissionMatrix: async () => ({ budget: 'reader' }) } as any,
    { manager } as any,
    {} as any,
    { manager } as any,
    {} as any,
  );
}

/** The guard, then the handler, on one request whose data access the tenant interceptor set. */
async function read(route: (typeof READS)[number], permissions: Array<[string, string]>, mode: 'all' | 'limited') {
  const req: any = { user: { sub: 'u-1' }, method: 'GET', queryRunner: { manager: { getRepository: () => ({ find: async () => [], findOne: async () => ({ id: 'r-9' }) }), query: async () => [] } } };
  await guardFor(permissions).canActivate(context(route, req));
  req.dataAccessMode = mode;
  const roles = controller() as any;
  return route === 'getRoles' ? roles.getRoles(req) : roles.getRolePermissions('r-9', req);
}

async function refusedLimited(promise: Promise<unknown>, label: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof ForbiddenException, `${label}: ${String(error)}`);
    assert.equal((error.getResponse() as { code?: string }).code, 'DATA_ACCESS_LIMITED', label);
    return true;
  });
}

async function run() {
  const proto = RolesController.prototype as any;
  for (const route of READS) {
    assert.equal(await guardFor([['users', 'admin']]).canActivate(context(route)), true, `${route}: users administrator`);
    assert.equal(await guardFor([['organization', 'reader']]).canActivate(context(route)), true, `${route}: organization reader`);
    assert.equal(await guardFor([['organization', 'admin']]).canActivate(context(route)), true, `${route}: organization administrator`);
    for (const permissions of [[['billing', 'reader']], [['users', 'reader']], [['users', 'member']]] as Array<Array<[string, string]>>) {
      await assert.rejects(
        () => guardFor(permissions).canActivate(context(route)),
        (error: unknown) => {
          assert.ok(error instanceof ForbiddenException, `${route}: ${permissions[0].join(':')}`);
          const response = error.getResponse() as { code?: string; params?: unknown };
          assert.equal(response.code, 'MODULE_RIGHT_REQUIRED');
          assert.deepEqual(response.params, { resource: 'users', level: 'admin' });
          return true;
        },
      );
    }
  }
  for (const route of READS) {
    await refusedLimited(read(route, [['organization', 'reader']], 'limited'), `${route}: limited organization reader`);
    await refusedLimited(read(route, [['organization', 'admin']], 'limited'), `${route}: limited organization administrator`);
    assert.ok(await read(route, [['organization', 'reader']], 'all'), `${route}: organization reader with access to all data`);
    assert.ok(await read(route, [['users', 'admin']], 'limited'), `${route}: limited users administrator`);
    assert.ok(await read(route, [['users', 'admin'], ['organization', 'reader']], 'limited'), `${route}: limited users administrator who reads the organization`);
  }
  assert.deepEqual((await read('getRoles', [['organization', 'reader']], 'all')).items.map((r: any) => [r.role_name, r.user_count]), [['Buyers', 2]]);
  assert.deepEqual(await read('getRolePermissions', [['organization', 'reader']], 'all'), { budget: 'reader' });
  for (const route of WRITES) {
    assert.deepEqual(Reflect.getMetadata(REQUIRE_LEVEL_KEY, proto[route]), { resource: 'users', level: 'admin' }, route);
    assert.equal(Reflect.getMetadata(REQUIRE_ANY_LEVEL_KEY, proto[route]), undefined, `${route}: one right only`);
  }
  console.log('roles-read-rights.spec: ok');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
