import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { UserRole } from '../../users/user-role.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Role } from '../role.entity';
import { RolesController } from '../roles.controller';
import { RolesService } from '../roles.service';

// The refusals of the role writes, on a real database, each case in a rolled-back transaction.
// Each one carries a code the screen translates and writes nothing:
// - a system or built-in role is not renamed, described or given other rights, and a system role
//   is not duplicated (`ROLE_LOCKED`); a built-in role is still duplicated;
// - a role deleted meanwhile answers `ROLE_NOT_FOUND` (404) on every route of the role;
// - a new role named as an existing role is refused (`ROLE_NAME_TAKEN`), the existing role kept;
// - a person who administers users through a role does not take that right away from it while no
//   other of their roles gives it (`ROLE_OWN_USERS_ADMIN`); an administrator, a second role giving
//   the right, or a role the person does not hold let the change through.
// A change of one right, sent with the tasks right as shown, writes that right alone and one audit row.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

function controllerFor(runner: QueryRunner) {
  const manager = runner.manager;
  const roleRepo = manager.getRepository(Role);
  const rolePermRepo = manager.getRepository(RolePermission);
  return new RolesController(
    new RolesService(roleRepo, rolePermRepo),
    new PermissionsService(manager.getRepository(UserPageRole), rolePermRepo),
    roleRepo,
    rolePermRepo,
    manager.getRepository(UserRole),
    new AuditService(manager.getRepository(AuditLog)),
  );
}

async function role(runner: QueryRunner, tenantId: string, name: string, permissions: Record<string, string>, flags: { system?: boolean; builtIn?: boolean } = {}) {
  const id = (await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, $2, 'Stored description', $3, $4) RETURNING id`,
    [tenantId, name, !!flags.system, !!flags.builtIn],
  ))[0].id as string;
  for (const [resource, level] of Object.entries(permissions)) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, id, resource, level]);
  }
  return id;
}

async function person(runner: QueryRunner, tenantId: string, key: string, roleId: string, otherRoleIds: string[] = []) {
  const id = (await runner.query(
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Tester', $4, 'enabled') RETURNING id`,
    [tenantId, `${key}-${tenantId.slice(0, 8)}@example.test`, key, roleId],
  ))[0].id as string;
  for (const other of otherRoleIds) {
    await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`, [tenantId, id, other]);
  }
  return id;
}

async function permissionsOf(runner: QueryRunner, roleId: string): Promise<Record<string, string>> {
  const rows: Array<{ resource: string; level: string }> = await runner.query(`SELECT resource, level FROM role_permissions WHERE role_id = $1`, [roleId]);
  return Object.fromEntries(rows.map((row) => [row.resource, row.level]));
}

async function auditCount(runner: QueryRunner, roleId: string): Promise<number> {
  return (await runner.query(`SELECT count(*)::int AS count FROM audit_log WHERE table_name = 'roles' AND record_id = $1`, [roleId]))[0].count;
}

async function refusedWith(runner: QueryRunner, call: () => Promise<unknown>, code: string, status: number, label: string) {
  await assert.rejects(() => underSavepoint(runner, call), (error: unknown) => {
    assert.ok(error instanceof HttpException, `${label}: an HTTP refusal`);
    assert.equal(error.getStatus(), status, `${label}: status`);
    assert.equal((error.getResponse() as { code?: string }).code, code, `${label}: code`);
    return true;
  }, label);
}

async function testLockedRoles() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'role-locked');
    const controller = controllerFor(runner);
    const req = { queryRunner: runner, user: { sub: randomUUID() }, tenant: { id: tenantId }, isAdmin: true, permissions: {} };
    const administrator = await role(runner, tenantId, 'Administrator', { users: 'admin' }, { system: true });
    const builtIn = await role(runner, tenantId, 'Budget Reader', { budget: 'reader' }, { builtIn: true });
    for (const [id, kind] of [[administrator, 'system'], [builtIn, 'built-in']] as const) {
      await refusedWith(runner, () => controller.updateRole(id, { role_name: 'Renamed' }, req), 'ROLE_LOCKED', 400, `rename a ${kind} role`);
      await refusedWith(runner, () => controller.updateRole(id, { role_description: 'Changed' }, req), 'ROLE_LOCKED', 400, `describe a ${kind} role`);
      await refusedWith(runner, () => controller.setRolePermissions(id, { permissions: { budget: 'admin' } }, req), 'ROLE_LOCKED', 400, `rights of a ${kind} role`);
    }
    await refusedWith(runner, () => controller.duplicateRole(administrator, { role_name: 'Administrator copy' }, req), 'ROLE_LOCKED', 400, 'duplicate a system role');
    assert.deepEqual(await permissionsOf(runner, builtIn), { budget: 'reader' }, 'the built-in role keeps its rights');
    const [stored] = await runner.query(`SELECT role_name, role_description FROM roles WHERE id = $1`, [builtIn]);
    assert.deepEqual(stored, { role_name: 'Budget Reader', role_description: 'Stored description' });
    const copy = await controller.duplicateRole(builtIn, { role_name: 'Budget readers of the plant' }, req);
    assert.deepEqual(await permissionsOf(runner, copy.id), { budget: 'reader', tasks: 'reader' }, 'a built-in role is still duplicated');
  });
}

async function testMissingRole() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'role-missing');
    const controller = controllerFor(runner);
    const req = { queryRunner: runner, user: { sub: randomUUID() }, tenant: { id: tenantId }, isAdmin: true, permissions: {} };
    const gone = randomUUID();
    await refusedWith(runner, () => controller.updateRole(gone, { role_name: 'Renamed' }, req), 'ROLE_NOT_FOUND', 404, 'PUT /roles/:id');
    await refusedWith(runner, () => controller.deleteRole(gone, req), 'ROLE_NOT_FOUND', 404, 'DELETE /roles/:id');
    await refusedWith(runner, () => controller.duplicateRole(gone, { role_name: 'Copy' }, req), 'ROLE_NOT_FOUND', 404, 'POST /roles/:id/duplicate');
    await refusedWith(runner, () => controller.getRolePermissions(gone, req), 'ROLE_NOT_FOUND', 404, 'GET /roles/:id/permissions');
    await refusedWith(runner, () => controller.setRolePermissions(gone, { permissions: { budget: 'reader' } }, req), 'ROLE_NOT_FOUND', 404, 'PUT /roles/:id/permissions');
  });
}

async function testCreateWithTakenName() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'role-taken');
    const controller = controllerFor(runner);
    const req = { queryRunner: runner, user: { sub: randomUUID() }, tenant: { id: tenantId }, isAdmin: true, permissions: {} };
    const buyers = await role(runner, tenantId, 'Buyers', { budget: 'reader' });
    await refusedWith(runner, () => controller.createRole({ role_name: 'Buyers', role_description: 'Replaced' }, req), 'ROLE_NAME_TAKEN', 400, 'POST /roles with a taken name');
    const [stored] = await runner.query(`SELECT role_description FROM roles WHERE id = $1`, [buyers]);
    assert.equal(stored.role_description, 'Stored description', 'the existing role keeps its description');
    assert.equal(await auditCount(runner, buyers), 0, 'no audit row');
    assert.equal((await runner.query(`SELECT count(*)::int AS count FROM roles WHERE role_name = 'Buyers'`))[0].count, 1);
  });
}

async function testOwnUsersAdministration() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'role-own-users');
    const controller = controllerFor(runner);
    const desk = await role(runner, tenantId, 'Users desk', { users: 'admin', budget: 'reader' });
    const other = await role(runner, tenantId, 'Other users desk', { users: 'admin' });
    const spare = await role(runner, tenantId, 'Spare desk', { users: 'admin' });
    const alone = await person(runner, tenantId, 'alone', desk);
    const twice = await person(runner, tenantId, 'twice', desk, [other]);
    const actor = (userId: string, isAdmin = false) => ({
      queryRunner: runner, user: { sub: userId }, tenant: { id: tenantId }, isAdmin,
      permissions: isAdmin ? {} : { users: 'admin', budget: 'reader' },
    });

    for (const level of ['member', 'reader', null]) {
      await refusedWith(runner, () => controller.setRolePermissions(desk, { permissions: { users: level, tasks: null } }, actor(alone)), 'ROLE_OWN_USERS_ADMIN', 409, `users ${level} on the person's only users role`);
    }
    assert.deepEqual(await permissionsOf(runner, desk), { users: 'admin', budget: 'reader' }, 'the role keeps its rights');
    assert.equal(await auditCount(runner, desk), 0, 'no audit row');
    // Another right of the same role, and the users right of a role the person does not hold.
    await controller.setRolePermissions(desk, { permissions: { budget: null, tasks: null } }, actor(alone));
    await controller.setRolePermissions(spare, { permissions: { users: 'reader', tasks: null } }, actor(alone));
    assert.deepEqual(await permissionsOf(runner, spare), { users: 'reader' });
    // A second role gives the right: the change goes through.
    await controller.setRolePermissions(desk, { permissions: { users: 'reader', tasks: null } }, actor(twice));
    assert.deepEqual(await permissionsOf(runner, desk), { users: 'reader' });
    // An administrator changes every role.
    const administratorRole = await role(runner, tenantId, 'Administrator', {}, { system: true });
    const admin = await person(runner, tenantId, 'admin', other, [administratorRole]);
    await controller.setRolePermissions(other, { permissions: { users: 'member', tasks: null } }, actor(admin, true));
    assert.deepEqual(await permissionsOf(runner, other), { users: 'member' });
  });
}

async function testOneRightOneRow() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'role-one-right');
    const controller = controllerFor(runner);
    const req = { queryRunner: runner, user: { sub: randomUUID() }, tenant: { id: tenantId }, isAdmin: true, permissions: {} };
    const buyers = await role(runner, tenantId, 'Buyers', { suppliers: 'reader', contracts: 'reader', tasks: 'reader' });
    // Another administrator raised contracts meanwhile: the screen still shows reader.
    await runner.query(`UPDATE role_permissions SET level = 'admin' WHERE role_id = $1 AND resource = 'contracts'`, [buyers]);
    const after = await controller.setRolePermissions(buyers, { permissions: { budget: 'member', tasks: 'reader' } }, req);
    assert.deepEqual(after, { budget: 'member', contracts: 'admin', suppliers: 'reader', tasks: 'reader' }, 'the answer: the stored rights, without null');
    assert.deepEqual(await permissionsOf(runner, buyers), { budget: 'member', contracts: 'admin', suppliers: 'reader', tasks: 'reader' });
    const rows = await runner.query(`SELECT before_json, after_json FROM audit_log WHERE table_name = 'roles' AND record_id = $1`, [buyers]);
    assert.equal(rows.length, 1, 'one audit row');
    assert.equal(rows[0].before_json.permissions.budget, undefined);
    assert.equal(rows[0].after_json.permissions.budget, 'member');
  });
}

runSpecs('role write refusals', [
  ['a system or built-in role is not changed, a system role is not duplicated', testLockedRoles],
  ['a role deleted meanwhile answers ROLE_NOT_FOUND on every route', testMissingRole],
  ['a new role does not take the name of an existing one', testCreateWithTakenName],
  ['a person does not take the users administration away from themselves', testOwnUsersAdministration],
  ['one right changed writes that right and one audit row', testOneRightOneRow],
]);
