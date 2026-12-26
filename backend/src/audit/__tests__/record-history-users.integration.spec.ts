// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { Company } from '../../companies/company.entity';
import { Department } from '../../departments/department.entity';
import { RolePermission } from '../../permissions/role-permission.entity';
import { Role } from '../../roles/role.entity';
import { RolesService } from '../../roles/roles.service';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { UserRole } from '../../users/user-role.entity';
import { User } from '../../users/user.entity';
import { UsersController } from '../../users/users.controller';
import { UsersService, userAuditSnapshot } from '../../users/users.service';
import { AuditLog } from '../audit.entity';
import { AuditService } from '../audit.service';
import {
  RecordHistoryService,
  type RecordHistoryContext,
  type RecordHistoryItem,
  type RecordHistoryPage,
} from '../record-history.service';
import { audit, seedPerson, seedRole, type Person } from './record-history.fixtures';

// A person's history (Administration › Users, the History tab of the user dialog): their own
// fields as the dialog shows them, their roles one by one and their data access, from the payloads
// each writer stores. Never a sign-in, the Microsoft identifier, a sign-in date or the two-step
// verification. The page needs users at admin level and access to all data: a users reader is
// refused with the module's code, a limited person with `DATA_ACCESS_LIMITED` before anything is
// read, and a person of another workspace is not found.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

type Seeded = {
  tenantId: string;
  roles: SeededRoles;
  /** People written by the real writers: created by the dialog, by an import, changed by `PATCH`. */
  createdWithTwoRoles: string;
  createdWithOneRole: string;
  imported: string;
  patched: string;
  patchedWithBoth: string;
  foreignTenantId: string;
  foreignPerson: string;
  target: string;
  other: string;
  company: string;
  department: string;
  admin: Person;
  usersReader: Person;
  limitedAdmin: Person;
};

type SeededRole = { id: string; name: string };
type SeededRoles = { contact: SeededRole; budgetAdmin: SeededRole; itReader: SeededRole; temporary: SeededRole };

/**
 * The writers of a person and of their roles, as the routes run them in the request's transaction:
 * the user dialog's creation and save (`POST /users`, `PATCH /users/:id`, `PUT /users/:id/roles`)
 * and the import of a file of people.
 */
function userWriters(manager: EntityManager, tenantId: string, actorId: string) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const roles = new RolesService(manager.getRepository(Role), manager.getRepository(RolePermission));
  const service = new UsersService(
    manager.getRepository(User), manager.getRepository(Company), manager.getRepository(Department), roles, {} as any, {} as any, audit,
  );
  const controller = new UsersController(
    service, {} as any, manager.getRepository(UserRole), manager.getRepository(Role), manager.getRepository(User), audit,
  );
  const req = { queryRunner: { manager }, user: { sub: actorId }, isAdmin: true, permissions: { users: 'admin' }, tenant: { id: tenantId } };
  return {
    create: async (body: Record<string, unknown>): Promise<string> => (await controller.create(body, req)).id as string,
    patch: (id: string, body: Record<string, unknown>) => controller.update(id, body, req),
    setRoles: (id: string, roleIds: string[]) => controller.setUserRoles(id, { role_ids: roleIds }, req),
    importCsv: async (rows: Array<{ email: string; role: string }>) => {
      const content = ['email,first_name,last_name,role', ...rows.map((row) => `${row.email},Ivan,Imported,${row.role}`)].join('\n');
      const result: any = await service.importCsv(
        { file: { buffer: Buffer.from(`${content}\n`, 'utf8') } as Express.Multer.File, dryRun: false, userId: actorId, language: 'en' },
        { manager },
      );
      assert.equal(result.ok, true, `the import is accepted: ${JSON.stringify(result.errors)}`);
    },
  };
}
type UserWriters = ReturnType<typeof userWriters>;

async function seedRoles(runner: QueryRunner, tenantId: string): Promise<SeededRoles> {
  const named = async (name: string, permissions: Record<string, 'reader' | 'member' | 'admin'>): Promise<SeededRole> => {
    const id = await seedRole(runner, tenantId, name, permissions);
    const [row] = await runner.query(`SELECT role_name FROM roles WHERE id = $1`, [id]);
    return { id, name: row.role_name as string };
  };
  return {
    contact: await named('Contact', {}),
    budgetAdmin: await named('Budget Administrator', { budget: 'admin' }),
    itReader: await named('IT Landscape Reader', { applications: 'reader' }),
    temporary: await named('Temporary', {}),
  };
}

const MICROSOFT_ID = 'entra-oid-4f1c9a';
const SIGN_IN_ADDRESS = '203.0.113.47';
const SIGN_IN_BROWSER = 'History spec browser';

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return row.id as string;
}

async function readPage(person: Person, tenantId: string, table: string, id: string, permissions: Record<string, string>, limited = false): Promise<RecordHistoryPage> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    if (limited) {
      const rows: Array<{ mode: string }> = await runner.query(`SELECT data_access_apply($1) AS mode`, [person.id]);
      assert.equal(rows[0]?.mode, 'limited', 'the transaction takes the limited role');
    }
    const ctx: RecordHistoryContext = { tenantId, userId: person.id, isAdmin: false, permissions, manager: runner.manager };
    return await new RecordHistoryService().list(ctx, table, id, { limit: '100' });
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
    await runner.release();
  }
}

async function refusal(work: Promise<unknown>): Promise<{ status: number; code?: string }> {
  try {
    await work;
  } catch (error: any) {
    const response = typeof error?.getResponse === 'function' ? error.getResponse() : null;
    return { status: typeof error?.getStatus === 'function' ? error.getStatus() : 0, code: response?.code };
  }
  assert.fail('the read was refused');
}

/** An entry as `field event before → after` lines, sorted (a payload keeps its keys in its own order). */
function lines(item: RecordHistoryItem): string[] {
  return item.changes.map((change) => {
    const value = (side: unknown) => {
      if (side && typeof side === 'object') {
        const reference = side as { hidden?: boolean; deleted?: boolean; kind?: string; label?: unknown };
        if (reference.hidden) return reference.deleted ? `(deleted ${reference.kind})` : `(hidden ${reference.kind})`;
        if (typeof reference.label === 'string') return reference.label;
        return JSON.stringify(side);
      }
      return String(side);
    };
    const parts = [change.field];
    if (change.resource) parts.push(change.resource);
    if (change.node) parts.push(`${change.node.type}:${change.node.code ?? change.node.name ?? ''}`);
    if (change.event) parts.push(change.event);
    if (change.access) parts.push(change.access);
    if ('before' in change && 'after' in change) parts.push(`${value(change.before)} -> ${value(change.after)}`);
    else if ('after' in change) parts.push(value(change.after));
    else if ('before' in change) parts.push(value(change.before));
    return parts.join(' ');
  }).sort();
}

async function storedUser(runner: QueryRunner, id: string): Promise<Record<string, unknown>> {
  const [row] = await runner.query(`SELECT to_jsonb(u) AS row FROM users u WHERE u.id = $1`, [id]);
  return row.row as Record<string, unknown>;
}

async function seedTarget(runner: QueryRunner, tenantId: string, contactRole: string) {
  const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, 'Alpha Co', 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId]);
  const department = await one(runner, `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Finance') RETURNING id`, [tenantId, company]);
  const target = await one(
    runner,
    `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, job_title, mobile_phone, status, company_id, department_id,
                        external_subject, last_login_at, mfa_enabled)
     VALUES ($1, $2, 'Isabelle', 'Moreau', 'isabelle.moreau@example.invalid', 'Analyst', '+33 6 00 00 00 01', 'invited', $3, $4,
             NULL, now(), false)
     RETURNING id`,
    [tenantId, contactRole, company, department],
  );
  return { company, department, target };
}

async function seedAudits(runner: QueryRunner, target: string, other: string, roles: SeededRoles, writers: UserWriters) {
  const created = userAuditSnapshot(await storedUser(runner, target) as any);
  assert.ok(!('password_hash' in created) && !('mfa_secret' in created), 'the writer leaves the secrets out');
  await audit(runner, { table: 'users', recordId: target, action: 'create', before: null, after: created });

  // The dialog's save: the job title, the mobile and the status, beside fields the history never
  // shows (a sign-in date, two-step verification, the directory refresh) and the flag of a new password.
  const edited = {
    ...created,
    job_title: 'Head of finance',
    mobile_phone: '+33 6 00 00 00 02',
    status: 'enabled',
    last_login_at: '2026-11-20T08:00:00.000Z',
    mfa_enabled: true,
    external_synced_at: '2026-11-20T08:00:00.000Z',
    locale: 'fr',
  };
  await audit(runner, { table: 'users', recordId: target, action: 'update', before: created, after: { ...edited, password_changed: true } });
  // A new password alone, and a sign-in date alone: no entry.
  await audit(runner, { table: 'users', recordId: target, action: 'update', before: edited, after: { ...edited, password_changed: true } });
  await audit(runner, { table: 'users', recordId: target, action: 'update', before: edited, after: { ...edited, last_login_at: '2026-11-21T08:00:00.000Z', mfa_enabled: false } });

  // The Microsoft link writes the provider and the identifier, and the address it already had.
  await audit(runner, {
    table: 'users',
    recordId: target,
    action: 'update',
    before: { external_auth_provider: null, external_subject: null },
    after: { external_auth_provider: 'entra', external_subject: MICROSOFT_ID, email: 'isabelle.moreau@example.invalid' },
    userId: target,
    source: 'system',
    sourceRef: 'entra-link-confirmed',
  });

  // The roles, by the dialog's writer (`PUT /users/:id/roles`, as `PATCH /users/:id` with
  // `role_ids`): the first role is the main one, the person's own `role_id`.
  await writers.setRoles(target, [roles.budgetAdmin.id]);
  await writers.setRoles(target, [roles.itReader.id, roles.budgetAdmin.id]);
  // The same roles in another order: only the main role changes.
  await writers.setRoles(target, [roles.budgetAdmin.id, roles.itReader.id]);
  // One role removed: its name as stored then.
  await writers.setRoles(target, [roles.itReader.id]);
  // The same roles saved again: no entry.
  await writers.setRoles(target, [roles.itReader.id]);

  // The data access: limited to a company and a cost center, then the company read only.
  await audit(runner, {
    table: 'user_data_access', recordId: target, action: 'update',
    before: { mode: 'all', nodes: [] },
    after: {
      mode: 'limited',
      nodes: [
        { type: 'company', name: 'Alpha Co', access: 'edit' },
        { type: 'cost_center', code: 'FR-600', name: 'Security', access: 'read' },
      ],
    },
  });
  await audit(runner, {
    table: 'user_data_access', recordId: target, action: 'update',
    before: { mode: 'limited', nodes: [{ type: 'company', name: 'Alpha Co', access: 'edit' }, { type: 'cost_center', code: 'FR-600', name: 'Security', access: 'read' }] },
    after: { mode: 'limited', nodes: [{ type: 'company', name: 'Alpha Co', access: 'read' }] },
  });

  // A sign-in names the account in record_id: never a row of the history.
  await audit(runner, {
    table: 'auth', recordId: target, action: 'login', before: null,
    after: { ip: SIGN_IN_ADDRESS, user_agent: SIGN_IN_BROWSER }, userId: target, source: 'user',
  });
  // Another person's change is not this person's history.
  await audit(runner, {
    table: 'users', recordId: other, action: 'update',
    before: { job_title: 'Clerk' }, after: { job_title: 'Other person title' },
  });
}

async function testEntries(seeded: Seeded) {
  const page = await readPage(seeded.admin, seeded.tenantId, 'users', seeded.target, { users: 'admin', companies: 'reader', departments: 'reader' });
  const entries = page.items.slice(0, -1).map((item) => ({ action: item.action, subject: item.subject.kind, lines: lines(item) }));
  const { contact, budgetAdmin, itReader } = seeded.roles;
  // Newest first; the creation, last, is read below. Each save of the roles is one entry for the
  // roles added or removed and one for the main role when it changed, never two for the main role.
  assert.deepEqual(entries, [
    { action: 'update', subject: 'set', lines: ['data_access_node company:Alpha Co edit -> read', 'data_access_node cost_center:FR-600 removed read'] },
    {
      action: 'update',
      subject: 'set',
      lines: ['data_access_mode all -> limited', 'data_access_node company:Alpha Co added edit', 'data_access_node cost_center:FR-600 added read'],
    },
    { action: 'update', subject: 'set', lines: [`role removed ${budgetAdmin.name}`] },
    { action: 'update', subject: 'record', lines: [`primary_role ${budgetAdmin.name} -> ${itReader.name}`] },
    { action: 'update', subject: 'record', lines: [`primary_role ${itReader.name} -> ${budgetAdmin.name}`] },
    { action: 'update', subject: 'set', lines: [`role added ${itReader.name}`] },
    { action: 'update', subject: 'record', lines: [`primary_role ${budgetAdmin.name} -> ${itReader.name}`] },
    // The person had no role row: the role they lose is their main one.
    { action: 'update', subject: 'set', lines: [`role added ${budgetAdmin.name}`, `role removed ${contact.name}`] },
    { action: 'update', subject: 'record', lines: [`primary_role ${contact.name} -> ${budgetAdmin.name}`] },
    { action: 'update', subject: 'record', lines: ['external_auth_provider null -> entra'] },
    {
      action: 'update',
      subject: 'record',
      lines: ['job_title Analyst -> Head of finance', 'mobile_phone +33 6 00 00 00 01 -> +33 6 00 00 00 02', 'status invited -> enabled'],
    },
  ]);
  const creation = page.items.at(-1)!;
  assert.equal(creation.action, 'create', 'the oldest entry is the creation');
  const fields = creation.changes.map((change) => change.field).sort();
  assert.deepEqual(
    fields,
    ['company_id', 'department_id', 'email', 'first_name', 'job_title', 'last_name', 'mobile_phone', 'primary_role', 'status'],
    'the creation shows what the dialog shows, the role it gives included',
  );
  const company = creation.changes.find((change) => change.field === 'company_id')!.after as any;
  assert.equal(company.label, 'Alpha Co', 'the company is named');
  const department = creation.changes.find((change) => change.field === 'department_id')!.after as any;
  assert.equal(department.label, 'Finance', 'the department is named');

  const serialized = JSON.stringify(page);
  for (const absent of [
    MICROSOFT_ID, SIGN_IN_ADDRESS, SIGN_IN_BROWSER, 'Other person title', 'external_subject', 'last_login_at', 'mfa_enabled',
    'mfa_secret', 'password', 'external_synced_at', 'locale', 'role_id', '"login"',
  ]) {
    assert.ok(!serialized.includes(absent), `never in a person's history: ${absent}`);
  }
  console.log('  fields, roles, main role and data access in entries; no sign-in, identifier or secret: OK');
}

/** The entries of one person, newest first, as `action: lines`. */
async function personEntries(seeded: Seeded, id: string): Promise<string[]> {
  const page = await readPage(seeded.admin, seeded.tenantId, 'users', id, { users: 'admin' });
  return page.items.map((item) => `${item.action}: ${lines(item).filter((line) => /^(primary_role|role) /.test(line)).join(' | ')}`);
}

/**
 * The role that gives a person rights reads in their history whatever wrote it: a creation by the
 * dialog with one role or with two, an import that creates a person and then changes their main
 * role, `PATCH /users/:id` with `role_id`, and `role_id` beside `role_ids` (one change, said once).
 * A role deleted since reads as a deleted role.
 */
async function testEveryWriterOfTheRoles(seeded: Seeded) {
  const { budgetAdmin, itReader, temporary } = seeded.roles;
  assert.deepEqual(await personEntries(seeded, seeded.createdWithTwoRoles), [
    `update: role added ${itReader.name}`,
    `create: primary_role ${budgetAdmin.name}`,
  ], 'created by the dialog with two roles');
  assert.deepEqual(await personEntries(seeded, seeded.createdWithOneRole), [
    `create: primary_role ${budgetAdmin.name}`,
  ], 'created by the dialog with one role');
  assert.deepEqual(await personEntries(seeded, seeded.imported), [
    `update: role added ${budgetAdmin.name} | role removed ${itReader.name}`,
    `update: primary_role ${itReader.name} -> ${budgetAdmin.name}`,
    `create: primary_role ${itReader.name}`,
  ], 'created by an import, then given a stronger main role by another');
  assert.deepEqual(await personEntries(seeded, seeded.patched), [
    `update: role added ${budgetAdmin.name} | role removed ${temporary.name}`,
    `update: primary_role (deleted role) -> ${budgetAdmin.name}`,
    `update: role added ${temporary.name} | role removed ${itReader.name}`,
    `update: primary_role ${itReader.name} -> (deleted role)`,
    `create: primary_role ${itReader.name}`,
  ], 'changed by PATCH with role_id, through a role deleted since');
  assert.deepEqual(await personEntries(seeded, seeded.patchedWithBoth), [
    `update: role added ${budgetAdmin.name}`,
    `create: primary_role ${itReader.name}`,
  ], 'role_id beside role_ids: the main role stays the first of role_ids, no line for it');
  console.log('  the main role from the dialog, an import and PATCH, once per change; a deleted role: OK');
}

/** The people of `testEveryWriterOfTheRoles`, written by the writers in one transaction. */
async function seedWrittenPeople(runner: QueryRunner, roles: SeededRoles, writers: UserWriters) {
  const address = (name: string) => `${name}-${randomUUID().slice(0, 8)}@example.invalid`;
  const createdWithTwoRoles = await writers.create({ email: address('two-roles'), first_name: 'Two', last_name: 'Roles', role_ids: [roles.budgetAdmin.id, roles.itReader.id] });
  const createdWithOneRole = await writers.create({ email: address('one-role'), first_name: 'One', last_name: 'Role', role_ids: [roles.budgetAdmin.id] });

  const importedEmail = address('imported');
  await writers.importCsv([{ email: importedEmail, role: roles.itReader.name }]);
  await writers.importCsv([{ email: importedEmail, role: roles.budgetAdmin.name }]);
  const [imported] = await runner.query(`SELECT id FROM users WHERE lower(email) = lower($1)`, [importedEmail]);

  const patched = await writers.create({ email: address('patched'), first_name: 'Pat', last_name: 'Ched', role_id: roles.itReader.id });
  await writers.patch(patched, { role_id: roles.temporary.id });
  await writers.patch(patched, { role_id: roles.budgetAdmin.id });
  await runner.query(`DELETE FROM roles WHERE id = $1`, [roles.temporary.id]);

  const patchedWithBoth = await writers.create({ email: address('both'), first_name: 'Both', last_name: 'Keys', role_ids: [roles.itReader.id] });
  await writers.patch(patchedWithBoth, { role_id: roles.budgetAdmin.id, role_ids: [roles.itReader.id, roles.budgetAdmin.id] });
  const [stored] = await runner.query(`SELECT role_id FROM users WHERE id = $1`, [patchedWithBoth]);
  assert.equal(stored.role_id, roles.itReader.id, 'the main role is the first of role_ids');
  return { createdWithTwoRoles, createdWithOneRole, imported: imported.id as string, patched, patchedWithBoth };
}

async function testRefusals(seeded: Seeded) {
  const reader = await refusal(readPage(seeded.usersReader, seeded.tenantId, 'users', seeded.target, { users: 'reader' }));
  assert.deepEqual(reader, { status: 403, code: 'MODULE_RIGHT_REQUIRED' }, 'a users reader does not read a person\'s history');

  const limited = await refusal(readPage(seeded.limitedAdmin, seeded.tenantId, 'users', seeded.target, { users: 'admin' }, true));
  assert.deepEqual(limited, { status: 403, code: 'DATA_ACCESS_LIMITED' }, 'a limited administrator of the users is refused');
  // Refused before the record is read: an id that names no one answers the same.
  const before = await refusal(readPage(seeded.limitedAdmin, seeded.tenantId, 'users', randomUUID(), { users: 'admin' }, true));
  assert.deepEqual(before, { status: 403, code: 'DATA_ACCESS_LIMITED' }, 'refused before the record is read');

  const foreign = await refusal(readPage(seeded.admin, seeded.tenantId, 'users', seeded.foreignPerson, { users: 'admin' }));
  assert.equal(foreign.status, 404, 'a person of another workspace is not found');
  console.log('  users reader 403 MODULE_RIGHT_REQUIRED, limited 403 DATA_ACCESS_LIMITED, other workspace 404: OK');
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('record-history-users');
  const foreignTenantId = await createRaceTenant('record-history-users-foreign');
  try {
    const foreign = await seed(foreignTenantId, (runner) => seedPerson(runner, foreignTenantId, { first: 'Far', last: 'Away' }, { users: 'admin' }));
    const seeded = await seed(tenantId, async (runner): Promise<Seeded> => {
      const roles = await seedRoles(runner, tenantId);
      const { company, department, target } = await seedTarget(runner, tenantId, roles.contact.id);
      const other = await seedPerson(runner, tenantId, { first: 'Oscar', last: 'Other' }, {});
      const admin = await seedPerson(runner, tenantId, { first: 'Thomas', last: 'Admin' }, { users: 'admin', companies: 'reader', departments: 'reader' });
      const writers = userWriters(runner.manager, tenantId, admin.id);
      await seedAudits(runner, target, other.id, roles, writers);
      const written = await seedWrittenPeople(runner, roles, writers);
      const usersReader = await seedPerson(runner, tenantId, { first: 'Rita', last: 'Reader' }, { users: 'reader' });
      const limitedAdmin = await seedPerson(runner, tenantId, { first: 'Lila', last: 'Limited' }, { users: 'admin' }, { mode: 'limited', nodeCompanyId: company });
      return {
        tenantId, roles, ...written, foreignTenantId, foreignPerson: foreign.id, target, other: other.id, company, department, admin, usersReader, limitedAdmin,
      };
    });
    console.log('record history of a person');
    await testEntries(seeded);
    await testEveryWriterOfTheRoles(seeded);
    await testRefusals(seeded);
    console.log('record-history-users.integration.spec: ok');
  } finally {
    await dropRaceTenant(tenantId);
    await dropRaceTenant(foreignTenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
