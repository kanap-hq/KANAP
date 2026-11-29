import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PortfolioOrdinaryValues1856380000000 } from '../../migrations/1856380000000-portfolio-ordinary-values';

// Migration 1856380000000 against a seeded dirty database, in one transaction rolled back at the
// end. Two tenants hold marked (`is_system`) sources, categories, task types and teams, some used
// by records and some free, next to unmarked values and the four built-in contract types. After it:
// - the four lists hold no marked value, used or free, and nothing else changed on those rows;
// - the contract types keep their mark;
// - one log line per tenant and table, with the exact count;
// - RLS is put back as found, and a rerun repairs nothing.

const TABLES = ['portfolio_sources', 'portfolio_categories', 'portfolio_task_types', 'portfolio_teams'] as const;

async function setTenant(runner: QueryRunner, tenantId: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
}

async function inRollback(fn: (runner: QueryRunner) => Promise<void>) {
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

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(sql, params))[0].id as string;
}

let itemNumber = 870_000;

/** A tenant with `marked` marked values per list (the first one used by a record), one unmarked value per list, and the built-in contract types. */
async function seedTenant(runner: QueryRunner, tag: string, marked: number) {
  const tenantId = randomUUID();
  const slug = `${tag}-${tenantId.slice(0, 8)}`;
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'Ordinary values', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, slug],
  );
  await setTenant(runner, tenantId);
  const ids: Record<(typeof TABLES)[number], string[]> = { portfolio_sources: [], portfolio_categories: [], portfolio_task_types: [], portfolio_teams: [] };
  for (const table of TABLES) {
    for (let i = 0; i < marked; i += 1) {
      ids[table].push(await one(runner, `INSERT INTO ${table} (tenant_id, name, is_system) VALUES ($1, $2, true) RETURNING id`, [tenantId, `Marked ${i}`]));
    }
    await one(runner, `INSERT INTO ${table} (tenant_id, name) VALUES ($1, 'Own') RETURNING id`, [tenantId]);
  }
  // The first marked value of each list is used.
  await runner.query(
    `INSERT INTO tasks (tenant_id, title, item_number, source_id, category_id, task_type_id) VALUES ($1, 'Task', $2, $3, $4, $5)`,
    [tenantId, (itemNumber += 1), ids.portfolio_sources[0], ids.portfolio_categories[0], ids.portfolio_task_types[0]],
  );
  const role = await one(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Member') RETURNING id`, [tenantId]);
  const user = await one(runner, `INSERT INTO users (tenant_id, email, role_id) VALUES ($1, $2, $3) RETURNING id`, [tenantId, `${slug}@example.test`, role]);
  for (const [order, name] of ['Internal', 'External', 'Apprentice', 'Other'].entries()) {
    await runner.query(
      `INSERT INTO portfolio_employment_types (tenant_id, name, display_order, is_system) VALUES ($1, $2, $3, true)`,
      [tenantId, name, order],
    );
  }
  await runner.query(
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number, team_id) VALUES ($1, $2, $3, $4)`,
    [tenantId, user, (itemNumber += 1), ids.portfolio_teams[0]],
  );
  await setTenant(runner, '');
  return { tenantId, slug, ids };
}

/** Per list, the names of the tenant's values still marked, and the snapshot of its rows other than the mark. */
async function stateOf(runner: QueryRunner, tenantId: string) {
  await setTenant(runner, tenantId);
  const marked: Record<string, string[]> = {};
  const rows: Record<string, unknown[]> = {};
  for (const table of [...TABLES, 'portfolio_employment_types']) {
    const all: Array<{ name: string; is_system: boolean; updated_at: Date }> = await runner.query(
      `SELECT name, is_system, updated_at FROM ${table} WHERE tenant_id = $1 ORDER BY name`,
      [tenantId],
    );
    marked[table] = all.filter((row) => row.is_system).map((row) => row.name);
    rows[table] = all.map((row) => [row.name, row.updated_at.toISOString()]);
  }
  const [{ n: tasks }] = await runner.query(
    `SELECT count(*)::int AS n FROM tasks WHERE tenant_id = $1 AND source_id IS NOT NULL AND category_id IS NOT NULL AND task_type_id IS NOT NULL`,
    [tenantId],
  );
  await setTenant(runner, '');
  return { marked, rows, tasks };
}

async function rlsStates(runner: QueryRunner) {
  return runner.query(
    `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relrowsecurity ORDER BY relname`,
  );
}

/** Runs `fn` and returns what it logged. */
async function logged(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    await fn();
  } finally {
    console.log = original;
  }
  return lines;
}

const SHIPPED_CONTRACT_TYPES = ['Apprentice', 'External', 'Internal', 'Other'];

async function testRepair() {
  await inRollback(async (runner) => {
    const migration = new PortfolioOrdinaryValues1856380000000();
    const rlsBefore = await rlsStates(runner);
    const a = await seedTenant(runner, 'ordinary-a', 2);
    const b = await seedTenant(runner, 'ordinary-b', 1);
    const before = { a: await stateOf(runner, a.tenantId), b: await stateOf(runner, b.tenantId) };
    assert.deepEqual(before.a.marked.portfolio_teams, ['Marked 0', 'Marked 1'], 'seeded marked');

    const log = await logged(() => migration.up(runner));

    for (const [tenant, state, previous] of [
      [a, await stateOf(runner, a.tenantId), before.a],
      [b, await stateOf(runner, b.tenantId), before.b],
    ] as const) {
      for (const table of TABLES) assert.deepEqual(state.marked[table], [], `${tenant.slug} ${table}: no marked value left`);
      assert.deepEqual(state.marked.portfolio_employment_types, SHIPPED_CONTRACT_TYPES, `${tenant.slug}: contract types stay built in`);
      assert.deepEqual(state.rows, previous.rows, `${tenant.slug}: the same rows, updated_at untouched`);
      assert.equal(state.tasks, 1, `${tenant.slug}: the task keeps its values`);
    }
    assert.deepEqual(await rlsStates(runner), rlsBefore, 'RLS is put back as found');

    const ours = log.filter((line) => line.includes(a.tenantId) || line.includes(b.tenantId));
    assert.deepEqual([...ours].sort(), [
      ...TABLES.map((table) => `[Migration] PortfolioOrdinaryValues: tenant ${a.slug} (${a.tenantId}): 2 ${table}`),
      ...TABLES.map((table) => `[Migration] PortfolioOrdinaryValues: tenant ${b.slug} (${b.tenantId}): 1 ${table}`),
    ].sort(), 'one line per tenant and table, with its count');
    assert.ok(!log.some((line) => line.includes('nothing to repair')), 'no "nothing to repair" when something was repaired');
    for (const tenant of [a, b]) {
      await setTenant(runner, tenant.tenantId);
      const [{ n: audits }] = await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1`, [tenant.tenantId]);
      assert.equal(audits, 0, `${tenant.slug}: no audit row`);
    }
    await setTenant(runner, '');

    const rerun = await logged(() => migration.up(runner));
    assert.deepEqual(rerun, ['[Migration] PortfolioOrdinaryValues: nothing to repair'], 'a rerun repairs nothing');
    assert.deepEqual(await rlsStates(runner), rlsBefore, 'RLS is put back as found after a rerun');
  });
}

async function main() {
  await dataSource.initialize();
  const failures: string[] = [];
  try {
    for (const test of [testRepair]) {
      try {
        await test();
        console.log(`  ok ${test.name}`);
      } catch (err) {
        failures.push(`${test.name}: ${(err as Error).message.split('\n').slice(0, 8).join(' | ')}`);
      }
    }
  } finally {
    await dataSource.destroy();
  }
  if (failures.length) {
    throw new Error(`portfolio-ordinary-values.migration.integration.spec: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  }
  console.log('portfolio-ordinary-values.migration.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
