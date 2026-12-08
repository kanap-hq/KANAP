import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PortfolioCosts1856500000000 as Migration } from '../../migrations/1856500000000-portfolio-costs';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { Role } from '../../roles/role.entity';
import { RolesService } from '../../roles/roles.service';
import { Tenant } from '../../tenants/tenant.entity';
import { TenantsService } from '../../tenants/tenants.service';

// Migration 1856500000000 (the portfolio costs), against a real database, each test in a
// transaction that is rolled back. The database is migrated already: each test first runs down()
// (as a database of before), then up(), and reads its own tenants only.
// - up(): the table `portfolio_cost_rates` with RLS enabled and forced, its isolation policy, its
//   constraints (one target exactly, a rate of 0 or more, one rate per target); the four shipped
//   roles in an existing organisation, each with the right at its level; a custom role of the same
//   name in another organisation stays custom, without the right;
// - a second up() writes nothing, down() removes the table and the roles, up() again puts them back;
// - a new organisation (`TenantsService.createTenant`) gets the same four roles.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const migration = new Migration();

const SHIPPED: Record<string, string> = {
  'Portfolio Costs Administrator': 'admin',
  'Portfolio Costs Member': 'member',
  'Portfolio Costs Detailed Reader': 'contributor',
  'Portfolio Costs Reader': 'reader',
};

async function inRolledBackTransaction(fn: (runner: QueryRunner) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await fn(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function quietly<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: any[]) => { lines.push(args.map(String).join(' ')); };
  try {
    return { result: await fn(), lines };
  } finally {
    console.log = original;
  }
}

async function asTenant(runner: QueryRunner, tenantId: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
}

/** A person of the tenant, with a role of their own (the column is required). */
async function seedUser(runner: QueryRunner, tenantId: string): Promise<{ id: string }> {
  await asTenant(runner, tenantId);
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, 'seeded') RETURNING id`,
    [tenantId, `Seeded ${randomUUID().slice(0, 8)}`],
  );
  const [user] = await runner.query(
    `INSERT INTO users (tenant_id, email, status, role_id) VALUES ($1, $2, 'enabled', $3) RETURNING id::text AS id`,
    [tenantId, `costs-${randomUUID().slice(0, 8)}@example.test`, role.id],
  );
  return user;
}

async function seedTenant(runner: QueryRunner, tag: string): Promise<string> {
  const id = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [id, `portfolio-costs-${tag}-${id.slice(0, 8)}`, `Portfolio costs ${tag}`],
  );
  return id;
}

/** The roles of a tenant named like a shipped one: `name → built-in?:level` (`-` without the right). */
async function costRoles(runner: QueryRunner, tenantId: string): Promise<Record<string, string>> {
  await asTenant(runner, tenantId);
  const rows: Array<{ role_name: string; is_built_in: boolean; level: string | null }> = await runner.query(
    `SELECT r.role_name, r.is_built_in, p.level
       FROM roles r
       LEFT JOIN role_permissions p ON p.role_id = r.id AND p.resource = 'portfolio_costs'
      WHERE r.tenant_id = $1 AND r.role_name = ANY($2::text[])`,
    [tenantId, Object.keys(SHIPPED)],
  );
  return Object.fromEntries(rows.map((row) => [row.role_name, `${row.is_built_in ? 'built-in' : 'custom'}:${row.level ?? '-'}`]));
}

const ALL_SHIPPED = Object.fromEntries(Object.entries(SHIPPED).map(([name, level]) => [name, `built-in:${level}`]));

async function tableState(runner: QueryRunner) {
  const [table] = await runner.query(
    `SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
            (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'portfolio_cost_rates_tenant_isolation' AND p.polroles = '{0}') AS policies
       FROM pg_class c WHERE c.relname = 'portfolio_cost_rates' AND c.relkind = 'r'`,
  );
  return table ?? null;
}

/** A role of the tenant (an Administrator or Contact when `system`), without any right. */
async function seedRole(runner: QueryRunner, tenantId: string, name: string, system = false): Promise<string> {
  await asTenant(runner, tenantId);
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system) VALUES ($1, $2, 'seeded', $3) RETURNING id::text AS id`,
    [tenantId, name, system],
  );
  return role.id;
}

/** The level of `portfolio_costs` a role holds, or null. */
async function costRight(runner: QueryRunner, tenantId: string, roleId: string): Promise<string | null> {
  await asTenant(runner, tenantId);
  const [row] = await runner.query(`SELECT level FROM role_permissions WHERE role_id = $1 AND resource = 'portfolio_costs'`, [roleId]);
  return row?.level ?? null;
}

/** The SQLSTATE of a statement run under a savepoint, or null when it succeeds. */
async function failureOf(runner: QueryRunner, sql: string, params: unknown[]): Promise<string | null> {
  await runner.query('SAVEPOINT attempt');
  try {
    await runner.query(sql, params);
    await runner.query('RELEASE SAVEPOINT attempt');
    return null;
  } catch (error) {
    await runner.query('ROLLBACK TO SAVEPOINT attempt');
    return (error as { code?: string }).code ?? 'unknown';
  }
}

async function testUpDownUp() {
  await inRolledBackTransaction(async (runner) => {
    await quietly(() => migration.down(runner));
    assert.equal(await tableState(runner), null, 'down(): no table');
    const existing = await seedTenant(runner, 'existing');
    const other = await seedTenant(runner, 'other');
    await asTenant(runner, other);
    await runner.query(
      `INSERT INTO roles (tenant_id, role_name, role_description, is_built_in, is_system) VALUES ($1, 'Portfolio Costs Reader', 'Ours', false, false)`,
      [other],
    );
    const administrator = await seedRole(runner, existing, 'Administrator', true);
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);

    const first = await quietly(() => migration.up(runner));
    assert.equal(await costRight(runner, existing, administrator), 'admin', 'the Administrator role of an existing organisation holds the right');
    assert.deepEqual(await tableState(runner), { enabled: true, forced: true, policies: 1 }, 'RLS enabled, forced, one isolation policy');
    assert.deepEqual(await costRoles(runner, existing), ALL_SHIPPED, 'an existing organisation: the four roles, each at its level');
    assert.deepEqual(await costRoles(runner, other), {
      ...ALL_SHIPPED,
      'Portfolio Costs Reader': 'custom:-',
    }, 'a custom role of the same name stays custom, without the right');
    assert.match(first.lines.join('\n'), /portfolio_cost_rates ready, \d+ shipped role\(s\) added, \d+ portfolio_costs right\(s\) written, \d+ Administrator role\(s\) given portfolio_costs:admin/);

    const second = await quietly(() => migration.up(runner));
    assert.match(second.lines.join('\n'), /: portfolio_cost_rates ready, 0 shipped role\(s\) added, 0 portfolio_costs right\(s\) written, 0 Administrator role\(s\) given portfolio_costs:admin$/, 'a second run writes nothing');
    assert.deepEqual(await costRoles(runner, existing), ALL_SHIPPED);

    await quietly(() => migration.down(runner));
    assert.equal(await tableState(runner), null, 'down(): the table is dropped');
    assert.deepEqual(await costRoles(runner, existing), {}, 'down(): the shipped roles are removed');
    assert.deepEqual(await costRoles(runner, other), { 'Portfolio Costs Reader': 'custom:-' }, 'down(): a custom role is kept');
    assert.equal(await costRight(runner, existing, administrator), null, 'down(): the Administrator loses the row of the right');

    await quietly(() => migration.up(runner));
    assert.deepEqual(await tableState(runner), { enabled: true, forced: true, policies: 1 });
    assert.deepEqual(await costRoles(runner, existing), ALL_SHIPPED, 'up() again');
  });
}

/** The constraints: exactly one target, a rate of 0 or more, one rate per target, the tenant's persons only. */
async function testConstraints() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'constraints');
    const otherId = await seedTenant(runner, 'constraints-other');
    await asTenant(runner, tenantId);
    const [type] = await runner.query(
      `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 0, true) RETURNING id::text AS id`,
      [tenantId],
    );
    const user = await seedUser(runner, tenantId);
    const stranger = await seedUser(runner, otherId);
    await asTenant(runner, otherId);
    const [strangerType] = await runner.query(
      `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, 'Internal', 0, true) RETURNING id::text AS id`,
      [otherId],
    );
    await asTenant(runner, tenantId);
    const insert = `INSERT INTO portfolio_cost_rates (tenant_id, employment_type_id, user_id, daily_rate) VALUES ($1, $2, $3, $4)`;
    assert.equal(await failureOf(runner, insert, [tenantId, null, null, 100]), '23514', 'no target: refused');
    assert.equal(await failureOf(runner, insert, [tenantId, type.id, user.id, 100]), '23514', 'two targets: refused');
    assert.equal(await failureOf(runner, insert, [tenantId, type.id, null, -1]), '23514', 'a negative rate: refused');
    assert.equal(await failureOf(runner, insert, [tenantId, type.id, null, 400]), null, 'a type rate');
    assert.equal(await failureOf(runner, insert, [tenantId, type.id, null, 500]), '23505', 'one rate per type');
    assert.equal(await failureOf(runner, insert, [tenantId, null, user.id, 0]), null, 'a person rate of 0');
    assert.equal(await failureOf(runner, insert, [tenantId, null, user.id, 10]), '23505', 'one rate per person');
    assert.equal(await failureOf(runner, insert, [tenantId, null, stranger.id, 10]), '23503', 'a person of another organisation: refused');
    assert.equal(await failureOf(runner, insert, [tenantId, strangerType.id, null, 10]), '23503', 'a contract type of another organisation: refused');
    // Another organisation reads none of these rows, and cannot write one under this tenant.
    await asTenant(runner, otherId);
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM portfolio_cost_rates`);
    assert.equal(n, 0, 'RLS: another organisation reads no rate');
    assert.equal(await failureOf(runner, insert, [tenantId, type.id, null, 1]), '42501', 'RLS: no write under another tenant');
    // Deleting the person or the type deletes the rate.
    await asTenant(runner, tenantId);
    await runner.query(`DELETE FROM users WHERE id = $1`, [user.id]);
    await runner.query(`DELETE FROM portfolio_employment_types WHERE id = $1`, [type.id]);
    const [{ left }] = await runner.query(`SELECT count(*)::int AS left FROM portfolio_cost_rates WHERE tenant_id = $1`, [tenantId]);
    assert.equal(left, 0, 'the rates go with their targets');
  });
}

/** A new organisation gets the four roles, each with the right at its level. */
async function testNewTenant() {
  await inRolledBackTransaction(async (runner) => {
    const manager = runner.manager;
    const tenants = new TenantsService(
      manager.getRepository(Tenant),
      new RolesService(manager.getRepository(Role), manager.getRepository(RolePermission)),
      new PermissionsService(manager.getRepository(UserPageRole), manager.getRepository(RolePermission)),
    );
    const tenant = await quietly(() => tenants.createTenant({ slug: `costs-new-${randomUUID().slice(0, 8)}`, name: 'Costs new' }, { manager }));
    assert.deepEqual(await costRoles(runner, tenant.result.id), ALL_SHIPPED, 'a new organisation: the four roles');
    await asTenant(runner, tenant.result.id);
    const [administrator] = await runner.query(`SELECT id::text AS id FROM roles WHERE tenant_id = $1 AND role_name = 'Administrator'`, [tenant.result.id]);
    assert.equal(await costRight(runner, tenant.result.id, administrator.id), 'admin', 'a new organisation: the Administrator holds the right');
  });
}

/**
 * down() on an organisation where people hold the costs roles: the one whose main role is a costs
 * role and who holds another takes that one, the one who holds only a costs role takes the Contact
 * role; an extra costs role goes with the role; the audit rows of the rates are deleted.
 */
async function testDownWithPeople() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'down-people');
    await quietly(() => migration.up(runner));
    const contact = await seedRole(runner, tenantId, 'Contact', true);
    const budget = await seedRole(runner, tenantId, 'Budget people');
    await asTenant(runner, tenantId);
    const [costsReader] = await runner.query(`SELECT id::text AS id FROM roles WHERE tenant_id = $1 AND role_name = 'Portfolio Costs Reader'`, [tenantId]);
    const [costsAdmin] = await runner.query(`SELECT id::text AS id FROM roles WHERE tenant_id = $1 AND role_name = 'Portfolio Costs Administrator'`, [tenantId]);
    const person = async (main: string, extra: string[]) => {
      const [user] = await runner.query(
        `INSERT INTO users (tenant_id, email, status, role_id) VALUES ($1, $2, 'enabled', $3) RETURNING id::text AS id`,
        [tenantId, `costs-${randomUUID().slice(0, 8)}@example.test`, main],
      );
      await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`, [tenantId, user.id, main]);
      for (const role of extra) await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`, [tenantId, user.id, role]);
      return user.id as string;
    };
    const withOther = await person(costsReader.id, [budget]);
    const costsOnly = await person(costsAdmin.id, []);
    const extraOnly = await person(budget, [costsReader.id]);
    await runner.query(
      `INSERT INTO audit_log (tenant_id, table_name, record_id, action, after_json) VALUES ($1, 'portfolio_cost_rates', $2, 'create', '{"daily_rate": 612.34}')`,
      [tenantId, randomUUID()],
    );
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);

    const { lines } = await quietly(() => migration.down(runner));
    assert.match(lines.join('\n'), /down: [1-9]\d* person\(s\) moved to another role of theirs, [1-9]\d* to the Contact role, \d+ portfolio_costs right\(s\) and \d+ shipped role\(s\) deleted, [1-9]\d* audit row\(s\) of the daily rates deleted/);
    await asTenant(runner, tenantId);
    const roles: Array<{ id: string; role_id: string; roles: string[]; primary: string[] }> = await runner.query(
      `SELECT u.id::text AS id, u.role_id::text AS role_id,
              array(SELECT ur.role_id::text FROM user_roles ur WHERE ur.user_id = u.id ORDER BY 1) AS roles,
              array(SELECT ur.role_id::text FROM user_roles ur WHERE ur.user_id = u.id AND ur.is_primary ORDER BY 1) AS primary
         FROM users u WHERE u.id = ANY($1::uuid[])`,
      [[withOther, costsOnly, extraOnly]],
    );
    const of = (id: string) => roles.find((row) => row.id === id);
    assert.deepEqual(of(withOther), { id: withOther, role_id: budget, roles: [budget], primary: [budget] }, 'another role of theirs becomes the main role');
    assert.deepEqual(of(costsOnly), { id: costsOnly, role_id: contact, roles: [contact], primary: [contact] }, 'no other role: the Contact role');
    assert.deepEqual(of(extraOnly), { id: extraOnly, role_id: budget, roles: [budget], primary: [budget] }, 'an extra costs role goes with the role');
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'portfolio_cost_rates'`, [tenantId]);
    assert.equal(n, 0, 'the audit rows of the rates are deleted');
  });
}

async function run() {
  await dataSource.initialize();
  const failures: string[] = [];
  try {
    for (const test of [testUpDownUp, testConstraints, testNewTenant, testDownWithPeople]) {
      try {
        await test();
        console.log(`  ok ${test.name}`);
      } catch (error) {
        failures.push(`${test.name}: ${(error as Error).message}`);
      }
    }
  } finally {
    await dataSource.destroy();
  }
  if (failures.length) throw new Error(`portfolio-costs-migration.integration.spec: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  console.log('portfolio-costs-migration.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
