// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { createRaceTenant, dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import {
  RecordHistoryService,
  type RecordHistoryContext,
  type RecordHistoryItem,
  type RecordHistoryPage,
} from '../record-history.service';
import { audit, seedPerson, type Person } from './record-history.fixtures';

// A role's history (Administration › Roles, the History button of its card): its creation, its
// renaming, its rights one by one with the levels the roles screen reads, and the role a copy was
// made from. A deleted role has no page left; a shipped role nobody changed has an empty history.
// The page needs users at admin level and access to all data, like the person's history.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

type Seeded = {
  tenantId: string;
  foreignRole: string;
  custom: string;
  copy: string;
  shipped: string;
  admin: Person;
  usersReader: Person;
  limitedAdmin: Person;
};

const ADMIN_PERMISSIONS = { users: 'admin' } as const;

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const [row] = await runner.query(sql, params);
  return row.id as string;
}

async function readPage(person: Person, tenantId: string, id: string, permissions: Record<string, string>, limited = false): Promise<RecordHistoryPage> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    if (limited) await runner.query(`SELECT data_access_apply($1)`, [person.id]);
    const ctx: RecordHistoryContext = { tenantId, userId: person.id, isAdmin: false, permissions, manager: runner.manager };
    return await new RecordHistoryService().list(ctx, 'roles', id, { limit: '100' });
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

function lines(item: RecordHistoryItem): string[] {
  return item.changes.map((change) => {
    const parts = [change.field];
    if (change.resource) parts.push(change.resource);
    if (change.event) parts.push(change.event);
    if ('before' in change && 'after' in change) parts.push(`${String(change.before)} -> ${String(change.after)}`);
    else if ('after' in change) parts.push(String(change.after));
    else if ('before' in change) parts.push(String(change.before));
    return parts.join(' ');
  }).sort();
}

async function seedRoles(runner: QueryRunner, tenantId: string) {
  const custom = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'RP Role') RETURNING id`, [tenantId]);
  const shipped = await one(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, 'Budget Reader', 'Read-only access to budget data and reports') RETURNING id`, [tenantId]);
  const snapshot = (name: string, description: string | null, permissions?: Record<string, string>) => ({
    role_name: name,
    role_description: description,
    ...(permissions ? { permissions } : {}),
  });
  // `POST /roles`, then a rename and a description, then the rights from the editor.
  await audit(runner, { table: 'roles', recordId: custom, action: 'create', before: null, after: snapshot('RP Role', null) });
  await audit(runner, { table: 'roles', recordId: custom, action: 'update', before: snapshot('RP Role', null), after: snapshot('RP Role renamed', 'Budget follow-up') });
  await audit(runner, {
    table: 'roles', recordId: custom, action: 'update',
    before: snapshot('RP Role renamed', 'Budget follow-up', { budget: 'reader', tasks: 'reader', settings: 'member' }),
    after: snapshot('RP Role renamed', 'Budget follow-up', { budget: 'member', tasks: 'reader', settings: 'reader', contracts: 'reader' }),
  });
  await audit(runner, {
    table: 'roles', recordId: custom, action: 'update',
    before: snapshot('RP Role renamed', 'Budget follow-up', { budget: 'member', tasks: 'reader', settings: 'reader', contracts: 'reader' }),
    after: snapshot('RP Role renamed', 'Budget follow-up', { budget: 'member', settings: 'reader', contracts: 'reader' }),
  });
  // A copy: created with the source's rights and the name the source had then.
  const copy = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'RP Role renamed (copy)') RETURNING id`, [tenantId]);
  await audit(runner, {
    table: 'roles', recordId: copy, action: 'create', before: null,
    after: {
      ...snapshot('RP Role renamed (copy)', 'Budget follow-up', { budget: 'member', contracts: 'reader' }),
      duplicated_from: { id: custom, role_name: 'RP Role renamed' },
    },
  });
  return { custom, copy, shipped };
}

async function testEntries(seeded: Seeded) {
  const page = await readPage(seeded.admin, seeded.tenantId, seeded.custom, ADMIN_PERMISSIONS);
  assert.deepEqual(page.items.map((item) => ({ action: item.action, lines: lines(item) })), [
    { action: 'update', lines: ['permission tasks removed reader'] },
    // `settings` stored at member reads as reader on the roles screen: no change of it.
    { action: 'update', lines: ['permission budget reader -> member', 'permission contracts added reader'] },
    { action: 'update', lines: ['role_description null -> Budget follow-up', 'role_name RP Role -> RP Role renamed'] },
    { action: 'create', lines: ['role_name RP Role'] },
  ]);

  const copy = await readPage(seeded.admin, seeded.tenantId, seeded.copy, ADMIN_PERMISSIONS);
  assert.deepEqual(copy.items.map((item) => ({ action: item.action, lines: lines(item) })), [
    {
      action: 'create',
      lines: [
        'duplicated_from RP Role renamed',
        'permission budget added member',
        'permission contracts added reader',
        'role_description Budget follow-up',
        'role_name RP Role renamed (copy)',
      ],
    },
  ]);
  assert.ok(!JSON.stringify(copy).includes(seeded.custom), 'the source role is named, never by its id');

  const shipped = await readPage(seeded.admin, seeded.tenantId, seeded.shipped, ADMIN_PERMISSIONS);
  assert.deepEqual(shipped.items, [], 'a shipped role nobody changed has an empty history');
  console.log('  creation, rename, rights by level, copy and an untouched shipped role: OK');
}

async function testDeletedRole(seeded: Seeded) {
  await seed(seeded.tenantId, async (runner) => {
    const [before] = await runner.query(`SELECT role_name FROM roles WHERE id = $1`, [seeded.copy]);
    await runner.query(`DELETE FROM roles WHERE tenant_id = $1 AND id = $2`, [seeded.tenantId, seeded.copy]);
    await audit(runner, { table: 'roles', recordId: seeded.copy, action: 'delete', before: { role_name: before.role_name, role_description: null }, after: null });
  });
  const deleted = await refusal(readPage(seeded.admin, seeded.tenantId, seeded.copy, ADMIN_PERMISSIONS));
  assert.equal(deleted.status, 404, 'a deleted role has no history page: its deletion is in the audit log');
  console.log('  a deleted role is not found: OK');
}

async function testRefusals(seeded: Seeded) {
  assert.deepEqual(
    await refusal(readPage(seeded.usersReader, seeded.tenantId, seeded.custom, { users: 'reader' })),
    { status: 403, code: 'MODULE_RIGHT_REQUIRED' },
    'a users reader does not read a role\'s history',
  );
  assert.deepEqual(
    await refusal(readPage(seeded.limitedAdmin, seeded.tenantId, seeded.custom, ADMIN_PERMISSIONS, true)),
    { status: 403, code: 'DATA_ACCESS_LIMITED' },
    'a limited administrator of the users is refused',
  );
  assert.equal((await refusal(readPage(seeded.admin, seeded.tenantId, seeded.foreignRole, ADMIN_PERMISSIONS))).status, 404, 'a role of another workspace is not found');
  console.log('  users reader 403, limited 403 DATA_ACCESS_LIMITED, other workspace 404: OK');
}

async function run() {
  await dataSource.initialize();
  const tenantId = await createRaceTenant('record-history-roles');
  const foreignTenantId = await createRaceTenant('record-history-roles-foreign');
  try {
    const foreignRole = await seed(foreignTenantId, (runner) => one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Far role') RETURNING id`, [foreignTenantId]));
    const seeded = await seed(tenantId, async (runner): Promise<Seeded> => {
      const roles = await seedRoles(runner, tenantId);
      const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, 'Alpha Co', 'FR', 'Lyon', 'enabled') RETURNING id`, [tenantId]);
      const admin = await seedPerson(runner, tenantId, { first: 'Thomas', last: 'Admin' }, ADMIN_PERMISSIONS);
      const usersReader = await seedPerson(runner, tenantId, { first: 'Rita', last: 'Reader' }, { users: 'reader' });
      const limitedAdmin = await seedPerson(runner, tenantId, { first: 'Lila', last: 'Limited' }, ADMIN_PERMISSIONS, { mode: 'limited', nodeCompanyId: company });
      return { tenantId, foreignRole, ...roles, admin, usersReader, limitedAdmin };
    });
    console.log('record history of a role');
    await testEntries(seeded);
    await testRefusals(seeded);
    await testDeletedRole(seeded);
    console.log('record-history-roles.integration.spec: ok');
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
