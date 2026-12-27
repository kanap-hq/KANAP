import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { AuthService } from '../../auth/auth.service';
import { PasswordResetToken } from '../../auth/password-reset-token.entity';
import { PermissionGuard } from '../../auth/permission.guard';
import { RefreshToken } from '../../auth/refresh-token.entity';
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
// - a former main role an earlier import left behind goes when the file, or `role_id`, names the
//   main role again;
// - Contact is the absence of a role, never kept beside another one: its main role would refuse the
//   sign-in. A person imported without a role opens with none, and signs in once given one; a file
//   that says Contact takes every role away;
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
      await giveRoles(users, runner, s, person, [s.roles.budgetAdmin, s.roles.userAdmin]);
      assert.equal(await budgetAllowed(users, dataSource, runner, person, 'admin'), true, `${label}: budget administrator before`);
      const entries = await auditCount(runner, person, 'user_roles');

      await change(runner);

      assert.equal((await personState(runner, person)).role_id, s.roles.budgetReader, `${label}: main role`);
      assert.deepEqual(await heldRoles(runner, person), [
        { role_id: s.roles.budgetReader, is_primary: true },
        { role_id: s.roles.userAdmin, is_primary: false },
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
    await giveRoles(users, runner, s, person, [s.roles.budgetAdmin, s.roles.userAdmin]);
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

/** The whole path of a person imported without a role: their record, a role given on it, a new password, the sign-in. */
async function testAPersonImportedWithoutARoleSignsInOnceGivenOne(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const admin = req(runner, s, 'admin');
    const email = s.email('no-role');
    const result = await load(users, runner, s, `email,status\n${email},enabled\n`);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    const [person] = await runner.query(`SELECT id, email, tenant_id FROM users WHERE email = $1`, [email]);
    assert.deepEqual(await users.getUserRoles(person.id, admin), { items: [] }, 'the record opens without a role');

    // As the record sends it, Contact still in the list or not.
    await users.update(person.id, { role_ids: [s.roles.contact, s.roles.budgetReader] }, admin);
    assert.equal((await personState(runner, person.id)).role_id, s.roles.budgetReader, 'the role given is the main one');
    assert.deepEqual(await heldRoles(runner, person.id), [{ role_id: s.roles.budgetReader, is_primary: true }]);

    const auth = new AuthService(users.svc, runner.manager.getRepository(RefreshToken), runner.manager.getRepository(PasswordResetToken));
    const token = await auth.createPasswordResetToken(person, runner.manager);
    await auth.resetPasswordWithToken(token, 'a password for the import probe', { manager: runner.manager });
    assert.equal((await auth.validateUser(email, 'a password for the import probe', runner.manager)).id, person.id, 'they sign in');
  });
}

/** The state an import left before: the main role changed on `users.role_id`, the former one still the primary row. */
async function testAFormerMainRoleLeftBehindIsTakenAway(users: any, dataSource: DataSource, s: Seed) {
  const person = s.users.enabled;
  const file = `email,role\n${s.email('enabled')},Budget reader\n`;
  const repairs: Array<[string, (runner: QueryRunner) => Promise<unknown>]> = [
    ['import', async (runner) => {
      for (const dryRun of ['true', 'false']) {
        const result = await load(users, runner, s, file, dryRun);
        assert.deepEqual([result.ok, result.updated, result.unchanged], [true, 1, 0], `dryRun ${dryRun}: the row is a change`);
      }
      assert.equal((await load(users, runner, s, file)).unchanged, 1, 'once repaired, the same file changes nothing');
    }],
    ['PATCH role_id', (runner) => users.update(person, { role_id: s.roles.budgetReader }, req(runner, s, 'admin'))],
  ];
  for (const [label, repair] of repairs) {
    await inRequest(dataSource, s, async (runner) => {
      await giveRoles(users, runner, s, person, [s.roles.budgetAdmin, s.roles.userAdmin]);
      await runner.query(`UPDATE users SET role_id = $2 WHERE id = $1`, [person, s.roles.budgetReader]);
      assert.equal(await budgetAllowed(users, dataSource, runner, person, 'admin'), true, `${label}: the former role still counts`);
      await repair(runner);
      assert.deepEqual(await heldRoles(runner, person), [
        { role_id: s.roles.budgetReader, is_primary: true },
        { role_id: s.roles.userAdmin, is_primary: false },
      ], `${label}: the former role is gone, the additional one stays`);
    });
  }
}

async function testContactIsTheAbsenceOfARole(users: any, dataSource: DataSource, s: Seed) {
  const person = s.users.enabled;
  const file = `email,role\n${s.email('enabled')},Contact\n`;
  const none: Array<[string, (runner: QueryRunner) => Promise<unknown>]> = [
    ['import', (runner) => load(users, runner, s, file)],
    ['PATCH role_id', (runner) => users.update(person, { role_id: s.roles.contact }, req(runner, s, 'admin'))],
    ['PUT roles', (runner) => users.setUserRoles(person, { role_ids: [s.roles.contact] }, req(runner, s, 'admin'))],
  ];
  for (const [label, change] of none) {
    await inRequest(dataSource, s, async (runner) => {
      await giveRoles(users, runner, s, person, [s.roles.budgetReader, s.roles.administrator]);
      await change(runner);
      assert.equal((await personState(runner, person)).role_id, s.roles.contact, `${label}: Contact`);
      assert.deepEqual(await heldRoles(runner, person), [], `${label}: no role left beside it, Administrator included`);
      assert.equal((await load(users, runner, s, file)).unchanged, 1, `${label}: the same file changes nothing more`);
    });
  }
  // A Contact row stored beside the others goes with the next main role.
  await inRequest(dataSource, s, async (runner) => {
    await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, false)`, [s.tenantId, person, s.roles.contact]);
    await load(users, runner, s, `email,role\n${s.email('enabled')},Budget administrator\n`);
    assert.deepEqual(await heldRoles(runner, person), [{ role_id: s.roles.budgetAdmin, is_primary: true }]);
  });
}

/** As on the record: a person does not take away their own last role, by a check or a load. */
async function testNobodyTakesTheirOwnLastRoleAway(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    for (const dryRun of ['true', 'false']) {
      const result = await users.import(csv(`email,role\n${s.email('ua')},Contact\n`), dryRun, 'en', undefined, undefined, req(runner, s, 'ua'));
      assert.equal(result.ok, false, `dryRun ${dryRun}: refused`);
      assert.deepEqual(result.errors.map((error: any) => [error.row, error.column, error.code]), [[2, 'role', 'OWN_LAST_ROLE']]);
    }
    assert.deepEqual(await heldRoles(runner, s.users.ua), [{ role_id: s.roles.userAdmin, is_primary: true }]);
  });
}

withSeededWorkspace('users-import-held-roles.integration.spec', async (users, dataSource, s) => {
  await testAReducedRoleLosesItsRights(users, dataSource, s);
  await testAnAdditionalRoleBecomesTheMainOne(users, dataSource, s);
  await testAnExportImportedAgainChangesNothing(users, dataSource, s);
  await testACreatedPersonHoldsTheirRole(users, dataSource, s);
  await testAPersonWithoutARowKeepsTheirMainRole(users, dataSource, s);
  await testAPersonImportedWithoutARoleSignsInOnceGivenOne(users, dataSource, s);
  await testAFormerMainRoleLeftBehindIsTakenAway(users, dataSource, s);
  await testContactIsTheAbsenceOfARole(users, dataSource, s);
  await testNobodyTakesTheirOwnLastRoleAway(users, dataSource, s);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
