// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { AuditLog } from '../audit.entity';
import { AuditService } from '../audit.service';
import { AuditLogsService } from '../audit-logs.service';
import { Supplier } from '../../suppliers/supplier.entity';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { Role } from '../../roles/role.entity';
import { User } from '../../users/user.entity';
import { UserRole } from '../../users/user-role.entity';
import { UsersController } from '../../users/users.controller';
import { UsersService } from '../../users/users.service';
import { audit, seedHistoryData, seedPerson, seedRole, type HistorySeed, type Person } from './record-history.fixtures';

// On the migrated database: a supplier saved with the values it has writes no audit row, a changed
// value writes one; a changed password writes its row with `password_changed` and never the hash;
// the same roles with another main role write a row that names it;
// the detail of an entry (`GET /audit-logs/:id`) names the request and its sources, keeps
// "Identifier" for a family the reader does not read, and says a record was deleted; it names
// the people, the record a child row belongs to, a line's dimensions and a document's library.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

async function inTenant<T>(tenantId: string, fn: (runner: QueryRunner) => Promise<T>): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const result = await fn(runner);
    await runner.commitTransaction();
    return result;
  } catch (error) {
    if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
    throw error;
  } finally {
    await runner.release();
  }
}

async function auditRows(runner: QueryRunner, table: string, recordId: string) {
  return runner.query(
    `SELECT action, before_json, after_json FROM audit_log
      WHERE tenant_id = $1 AND table_name = $2 AND record_id = $3 ORDER BY created_at, id`,
    [await currentTenant(runner), table, recordId],
  );
}

async function currentTenant(runner: QueryRunner): Promise<string> {
  const [row] = await runner.query(`SELECT current_setting('app.current_tenant') AS id`);
  return row.id;
}

async function testSupplierSavedUnchanged(tenantId: string, data: HistorySeed) {
  const auditService = new AuditService(dataSource.getRepository(AuditLog));
  const suppliers = new SuppliersService(dataSource.getRepository(Supplier), auditService);
  await inTenant(tenantId, async (runner) => {
    const [current] = await runner.query(`SELECT name, notes FROM suppliers WHERE tenant_id = $1 AND id = $2`, [tenantId, data.supplier]);
    const before = (await auditRows(runner, 'suppliers', data.supplier)).length;
    await suppliers.update(data.supplier, { name: current.name, notes: current.notes ?? null } as any, undefined, { manager: runner.manager });
    assert.equal((await auditRows(runner, 'suppliers', data.supplier)).length, before, 'the same values write no row');
    await suppliers.update(data.supplier, { notes: 'Changed on purpose' } as any, undefined, { manager: runner.manager });
    const rows = await auditRows(runner, 'suppliers', data.supplier);
    assert.equal(rows.length, before + 1, 'a changed value writes one row');
    assert.equal(rows.at(-1).after_json.notes, 'Changed on purpose');
  });
}

async function testPasswordChange(tenantId: string, person: Person) {
  const auditService = new AuditService(dataSource.getRepository(AuditLog));
  const users = new UsersService(dataSource.getRepository(User), null as any, null as any, null as any, null as any, null as any, auditService);
  await inTenant(tenantId, async (runner) => {
    await users.updateUser(person.id, { password: 'A-new-password-0f-length' } as any, null, { manager: runner.manager });
    const rows = await auditRows(runner, 'users', person.id);
    assert.equal(rows.length, 1, 'the change of password keeps its row');
    assert.equal(rows[0].after_json.password_changed, true);
    assert.equal(rows[0].before_json.password_changed, undefined);
    const text = JSON.stringify(rows);
    assert.ok(!text.includes('password_hash') && !text.includes('$argon2'), 'never the hash');
    // The same person saved again with nothing changed: no row.
    await users.updateUser(person.id, {}, null, { manager: runner.manager });
    assert.equal((await auditRows(runner, 'users', person.id)).length, 1, 'a save that changes nothing writes nothing');
  });
}

/**
 * The same roles with another one as the main role: the row is written and names the main role
 * before and after; the same list saved again writes nothing.
 */
async function testMainRoleSwap(tenantId: string, person: Person, secondRole: string, actor: Person) {
  const auditService = new AuditService(dataSource.getRepository(AuditLog));
  const users = new UsersService(dataSource.getRepository(User), null as any, null as any, null as any, null as any, null as any, auditService);
  const controller = new UsersController(
    users,
    null as any,
    dataSource.getRepository(UserRole),
    dataSource.getRepository(Role),
    dataSource.getRepository(User),
    auditService,
  );
  await inTenant(tenantId, async (runner) => {
    const req = { queryRunner: runner, user: { sub: actor.id }, tenant: { id: tenantId }, isAdmin: true, permissionLevel: 'admin', permissions: {} };
    const [{ role_id: firstRole }] = await runner.query(`SELECT role_id FROM users WHERE tenant_id = $1 AND id = $2`, [tenantId, person.id]);
    const names: Record<string, string> = Object.fromEntries(
      (await runner.query(`SELECT id, role_name FROM roles WHERE tenant_id = $1 AND id = ANY($2)`, [tenantId, [firstRole, secondRole]]))
        .map((row: { id: string; role_name: string }) => [row.id, row.role_name]),
    );
    await controller.setUserRoles(person.id, { role_ids: [firstRole, secondRole] }, req);
    const before = (await auditRows(runner, 'user_roles', person.id)).length;

    await controller.setUserRoles(person.id, { role_ids: [secondRole, firstRole] }, req);
    const rows = await auditRows(runner, 'user_roles', person.id);
    assert.equal(rows.length, before + 1, 'a change of the main role alone writes its row');
    assert.equal(rows.at(-1).before_json.primary_role, names[firstRole], 'the main role before, by its name');
    assert.equal(rows.at(-1).after_json.primary_role, names[secondRole], 'the main role after, by its name');

    await controller.setUserRoles(person.id, { role_ids: [secondRole, firstRole] }, req);
    assert.equal((await auditRows(runner, 'user_roles', person.id)).length, before + 1, 'the same roles saved again write nothing');
  });
}

async function testDetailNamesReferences(tenantId: string, data: HistorySeed, readers: { all: Person; noCompanies: Person }) {
  const ids = await inTenant(tenantId, async (runner) => {
    const [source] = await runner.query(
      `INSERT INTO portfolio_sources (tenant_id, name) VALUES ($1, 'Business request') RETURNING id`,
      [tenantId],
    );
    const goneSource = randomUUID();
    const entryId = await audit(runner, {
      table: 'portfolio_requests',
      recordId: data.request,
      action: 'update',
      before: { source_id: source.id, company_id: data.companyA },
      after: { source_id: goneSource, company_id: data.companyB },
    });
    return { entryId, source: source.id as string, goneSource };
  });
  const service = new AuditLogsService(dataSource.getRepository(AuditLog));
  const detail = (person: Person, permissions: Record<string, string>) => inTenant(tenantId, (runner) => service.getById(ids.entryId, {
    manager: runner.manager,
    tenantId,
    reader: { userId: person.id, isAdmin: false, permissions },
  }));

  const all = await detail(readers.all, { organization: 'reader', portfolio_requests: 'reader', companies: 'reader' });
  const named = all.referenced_records ?? {};
  assert.deepEqual(named[data.request.toLowerCase()], { ref: 'REQ-11', name: 'Request Alpha' }, 'the request itself');
  assert.deepEqual(named[ids.source.toLowerCase()], { ref: null, name: 'Business request' }, 'the source before');
  assert.deepEqual(named[ids.goneSource.toLowerCase()], { deleted: true }, 'a source that no longer exists');
  assert.equal((named[data.companyA.toLowerCase()] as any)?.name != null, true, 'a company, for a reader of companies');

  const limited = await detail(readers.noCompanies, { organization: 'reader', portfolio_requests: 'reader' });
  const limitedNames = limited.referenced_records ?? {};
  assert.equal(limitedNames[data.companyA.toLowerCase()], undefined, 'a company stays "Identifier" for a reader without companies');
  assert.equal(limitedNames[data.companyB.toLowerCase()], undefined);
  assert.deepEqual(limitedNames[ids.source.toLowerCase()], { ref: null, name: 'Business request' }, 'the sources are open to every reader');

  const anonymous = await inTenant(tenantId, (runner) => service.getById(ids.entryId, { manager: runner.manager, tenantId }));
  assert.equal(anonymous.referenced_records, undefined, 'without a reader, no name is read');
}

/**
 * The detail names the people an entry holds for any reader of the log (the person family is open
 * to everyone, as in the record history), the record a child row belongs to under the reader's
 * rights, a line's dimensions, and a document's library through the Knowledge check.
 */
async function testDetailNamesPeopleAndParents(
  tenantId: string,
  data: HistorySeed,
  people: { all: Person; noCompanies: Person; roleOwner: Person },
) {
  const ids = await inTenant(tenantId, async (runner) => {
    const [library] = await runner.query(
      `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Procedures', 'procedures-audit') RETURNING id`,
      [tenantId],
    );
    return {
      roles: await audit(runner, {
        table: 'user_roles', recordId: people.roleOwner.id, action: 'update',
        before: { roles: [], primary_role: null }, after: { roles: [{ id: data.contractA, name: 'Budget Reader' }], primary_role: 'Budget Reader' },
      }),
      task: await audit(runner, {
        table: 'tasks', recordId: data.task, action: 'create', after: { title: 'Call back', assignee_user_id: people.all.id },
      }),
      line: await audit(runner, {
        table: 'spend_items', recordId: data.opexLine, action: 'create',
        after: { product_name: 'Licences', owner_it_id: data.owner, analytics_values: { [data.axis]: data.categoryA } },
      }),
      phase: await audit(runner, {
        table: 'portfolio_project_phases', recordId: randomUUID(), action: 'update',
        before: { project_id: data.project, name: 'Build', planned_end: '2026-03-01' },
        after: { project_id: data.project, name: 'Build', planned_end: '2026-04-01' },
      }),
      document: await audit(runner, {
        table: 'documents', recordId: randomUUID(), action: 'update',
        before: { title: 'Runbook', library_id: null }, after: { title: 'Runbook', library_id: library.id },
      }),
      library: library.id as string,
    };
  });
  const readAll = { libraries: [] as string[] };
  const knowledge = {
    readableDocumentIds: async (_m: unknown, _t: unknown, _u: unknown, wanted: readonly string[]) => new Set(wanted),
    readableFolderIds: async (_m: unknown, _t: unknown, _u: unknown, wanted: readonly string[]) => new Set(wanted),
    readableLibraryIds: async (_m: unknown, _t: unknown, _u: unknown, wanted: readonly string[]) => {
      readAll.libraries.push(...wanted);
      return new Set(wanted);
    },
  };
  const service = new AuditLogsService(dataSource.getRepository(AuditLog), { get: () => knowledge } as any);
  const detail = (entryId: string, person: Person, permissions: Record<string, string>) => inTenant(tenantId, (runner) => service.getById(entryId, {
    manager: runner.manager,
    tenantId,
    reader: { userId: person.id, isAdmin: false, permissions },
  }));
  const organizationOnly = { organization: 'reader' };

  const roles = await detail(ids.roles, people.noCompanies, organizationOnly);
  assert.deepEqual(roles.record_parent, { ref: null, name: 'Rosa Roles' }, 'a person\'s roles name the person, for any reader of the log');

  const task = await detail(ids.task, people.noCompanies, organizationOnly);
  assert.deepEqual(task.referenced_records?.[people.all.id.toLowerCase()], { ref: null, name: 'Alba All' }, 'an assignee is named by the server');

  const line = await detail(ids.line, people.all, { ...organizationOnly, budget: 'reader', analytics: 'reader' });
  const lineNames = line.referenced_records ?? {};
  assert.equal((lineNames[data.owner.toLowerCase()] as any)?.name != null, true, 'a line\'s IT owner, a person, is named');
  assert.equal((lineNames[data.axis.toLowerCase()] as any)?.name != null, true, 'the dimension, for a reader of the dimensions');
  assert.equal((lineNames[data.categoryA.toLowerCase()] as any)?.name != null, true, 'its value');
  const lineLimited = await detail(ids.line, people.noCompanies, { ...organizationOnly, budget: 'reader' });
  assert.equal(lineLimited.referenced_records?.[data.axis.toLowerCase()], undefined, 'no dimension name without the dimensions');

  const phase = await detail(ids.phase, people.all, { ...organizationOnly, portfolio_projects: 'reader' });
  assert.equal((phase.record_parent as any)?.ref?.startsWith('PRJ-'), true, 'a phase names its project');
  assert.equal((phase.referenced_records?.[data.project.toLowerCase()] as any)?.ref?.startsWith('PRJ-'), true, 'and its project field');
  const phaseLimited = await detail(ids.phase, people.noCompanies, organizationOnly);
  assert.equal(phaseLimited.record_parent, undefined, 'no project name without the portfolio');

  const document = await detail(ids.document, people.all, { ...organizationOnly, knowledge: 'reader' });
  assert.deepEqual(document.referenced_records?.[ids.library.toLowerCase()], { ref: null, name: 'Procedures' }, 'a library, through the Knowledge check');
  assert.deepEqual(readAll.libraries, [ids.library.toLowerCase()]);
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('audit-unchanged-guard');
  try {
    const seeded = await seed(tenantId, async (runner) => {
      const data = await seedHistoryData(runner, tenantId);
      const all = await seedPerson(runner, tenantId, { first: 'Alba', last: 'All' }, { portfolio_requests: 'reader', companies: 'reader' });
      const noCompanies = await seedPerson(runner, tenantId, { first: 'Nino', last: 'Companies' }, { portfolio_requests: 'reader' });
      const passwordOwner = await seedPerson(runner, tenantId, { first: 'Paula', last: 'Password' }, { portfolio_requests: 'reader' });
      const roleOwner = await seedPerson(runner, tenantId, { first: 'Rosa', last: 'Roles' }, { portfolio_requests: 'reader' });
      const secondRole = await seedRole(runner, tenantId, 'Second role', { companies: 'reader' });
      return { data, all, noCompanies, passwordOwner, roleOwner, secondRole };
    });
    await testSupplierSavedUnchanged(tenantId, seeded.data);
    await testPasswordChange(tenantId, seeded.passwordOwner);
    await testMainRoleSwap(tenantId, seeded.roleOwner, seeded.secondRole, seeded.all);
    await testDetailNamesReferences(tenantId, seeded.data, { all: seeded.all, noCompanies: seeded.noCompanies });
    await testDetailNamesPeopleAndParents(tenantId, seeded.data, { all: seeded.all, noCompanies: seeded.noCompanies, roleOwner: seeded.roleOwner });
    console.log('audit-unchanged-guard.integration.spec: ok');
  } finally {
    await dropRaceTenant(tenantId);
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
