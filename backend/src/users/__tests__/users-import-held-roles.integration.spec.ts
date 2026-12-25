import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { PermissionGuard } from '../../auth/permission.guard';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { heldRoles, inRequest, personState, req, Seed, withSeededWorkspace } from './person-create.fixture';

// The role of a people file is the main role, and a person's rights add up the main role and the
// rows of `user_roles`:
// - an import that changes the main role takes the former one away, so its rights go, and keeps the
//   additional roles, which the file does not carry; `role_id` alone on `PATCH /users/:id` does the same;
// - an export imported again as it is changes nothing for a person with several roles;
// - a person the import creates holds their role as a person created on the screen does;
// - a person imported before that, with no row, is read with their main role, and keeps it.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'users-import-held-roles-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const HEADERS = 'email,first_name,last_name,role,company_name,department_name,status';

function csv(content: string): Express.Multer.File {
  return { buffer: Buffer.from(content, 'utf8'), originalname: 'users.csv' } as Express.Multer.File;
}

function load(users: any, runner: QueryRunner, s: Seed, content: string, dryRun = 'false') {
  return users.import(csv(content), dryRun, 'en', undefined, undefined, req(runner, s, 'admin'));
}

/** Whether `PermissionGuard` lets the person through a route that asks for `level` on the budget. */
async function budgetAllowed(users: any, dataSource: DataSource, runner: QueryRunner, userId: string, level: string): Promise<boolean> {
  const handler = () => undefined;
  Reflect.defineMetadata(REQUIRE_LEVEL_KEY, { resource: 'budget', level }, handler);
  const guard = new PermissionGuard(
    new Reflector(),
    users.svc,
    new PermissionsService({} as any, runner.manager.getRepository(RolePermission)),
    dataSource,
    { isConfigured: () => false } as any,
  );
  const request = { user: { sub: userId }, queryRunner: runner, method: 'GET' };
  try {
    return await guard.canActivate({
      switchToHttp: () => ({ getRequest: () => request }), getHandler: () => handler, getClass: () => class {},
    } as any);
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

async function auditCount(runner: QueryRunner, userId: string, table: string): Promise<number> {
  const [row] = await runner.query(
    `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = app_current_tenant() AND record_id = $1 AND table_name = $2`,
    [userId, table],
  );
  return row.n;
}

/** A person whose main role is Budget administrator, with Budget reader's and the given additional roles. */
async function giveRoles(users: any, runner: QueryRunner, s: Seed, userId: string, roleIds: string[]) {
  await users.setUserRoles(userId, { role_ids: roleIds }, req(runner, s, 'admin'));
}

async function testAReducedRoleLosesItsRights(users: any, dataSource: DataSource, s: Seed) {
  const changes: Array<[string, (runner: QueryRunner) => Promise<unknown>]> = [
    ['import', async (runner) => {
      const result = await load(users, runner, s, `email,role\n${s.email('enabled')},Budget reader\n`);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
      assert.equal(result.updated, 1);
    }],
    ['PATCH role_id', (runner) => users.update(s.users.enabled, { role_id: s.roles.budgetReader }, req(runner, s, 'admin'))],
  ];
  for (const [label, change] of changes) {
    await inRequest(dataSource, s, async (runner) => {
      const person = s.users.enabled;
      await giveRoles(users, runner, s, person, [s.roles.budgetAdmin, s.roles.contact]);
      assert.equal(await budgetAllowed(users, dataSource, runner, person, 'admin'), true, `${label}: budget administrator before`);
      const entries = await auditCount(runner, person, 'user_roles');

      await change(runner);

      assert.equal((await personState(runner, person)).role_id, s.roles.budgetReader, `${label}: main role`);
      assert.deepEqual(await heldRoles(runner, person), [
        { role_id: s.roles.budgetReader, is_primary: true },
        { role_id: s.roles.contact, is_primary: false },
      ], `${label}: the former main role is gone, the additional one stays`);
      assert.equal(await budgetAllowed(users, dataSource, runner, person, 'admin'), false, `${label}: the guard refuses budget admin`);
      assert.equal(await budgetAllowed(users, dataSource, runner, person, 'reader'), true, `${label}: the guard reads the new role`);
      assert.equal(await auditCount(runner, person, 'user_roles'), entries + 1, `${label}: the history says the roles changed`);
    });
  }
}

async function testAnAdditionalRoleBecomesTheMainOne(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const person = s.users.enabled;
    await giveRoles(users, runner, s, person, [s.roles.budgetAdmin, s.roles.budgetReader]);
    const result = await load(users, runner, s, `email,role\n${s.email('enabled')},Budget reader\n`);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(await heldRoles(runner, person), [{ role_id: s.roles.budgetReader, is_primary: true }]);
  });
}

async function testAnExportImportedAgainChangesNothing(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const person = s.users.enabled;
    await giveRoles(users, runner, s, person, [s.roles.budgetAdmin, s.roles.contact]);
    const before = await heldRoles(runner, person);
    const entries = [await auditCount(runner, person, 'users'), await auditCount(runner, person, 'user_roles')];
    const file = await users.svc.exportCsv('data', { manager: runner.manager });
    const result = await load(users, runner, s, file.content);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual([result.inserted, result.updated, result.unchanged], [0, 0, result.total]);
    assert.deepEqual(await heldRoles(runner, person), before);
    assert.deepEqual([await auditCount(runner, person, 'users'), await auditCount(runner, person, 'user_roles')], entries);
  });
}

async function testACreatedPersonHoldsTheirRole(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const result = await load(users, runner, s, `${HEADERS}\n${s.email('imported')},Ada,Imported,Budget reader,,,enabled\n`);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    const [created] = await runner.query(`SELECT id FROM users WHERE email = $1`, [s.email('imported')]);
    assert.deepEqual(await heldRoles(runner, created.id), [{ role_id: s.roles.budgetReader, is_primary: true }]);
  });
}

async function testAPersonWithoutARowKeepsTheirMainRole(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const person = s.users.enabled;
    const admin = req(runner, s, 'admin');
    await runner.query(`DELETE FROM user_roles WHERE user_id = $1`, [person]);
    assert.deepEqual(await users.getUserRoles(person, admin), {
      items: [{ id: s.roles.budgetReader, name: 'Budget reader', is_primary: true }],
    }, 'the record reads the main role');

    // Another role given on the record: the history says which role the person had.
    await users.update(person, { role_ids: [s.roles.budgetReader, s.roles.budgetAdmin] }, admin);
    const [entry] = await runner.query(
      `SELECT before_json->>'primary_role' AS main FROM audit_log WHERE record_id = $1 AND table_name = 'user_roles' ORDER BY created_at DESC LIMIT 1`,
      [person],
    );
    assert.equal(entry.main, 'Budget reader');

    // Contact without a row is a person without a role: the record says so, as before.
    await users.setUserRoles(person, { role_ids: [] }, admin);
    assert.equal((await personState(runner, person)).role_id, s.roles.contact);
    assert.deepEqual(await users.getUserRoles(person, admin), { items: [] });
  });
}

withSeededWorkspace('users-import-held-roles.integration.spec', async (users, dataSource, s) => {
  await testAReducedRoleLosesItsRights(users, dataSource, s);
  await testAnAdditionalRoleBecomesTheMainOne(users, dataSource, s);
  await testAnExportImportedAgainChangesNothing(users, dataSource, s);
  await testACreatedPersonHoldsTheirRole(users, dataSource, s);
  await testAPersonWithoutARowKeepsTheirMainRole(users, dataSource, s);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
