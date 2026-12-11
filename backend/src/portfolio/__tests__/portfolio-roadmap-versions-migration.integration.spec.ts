import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PortfolioRoadmapVersions1856570000000 as Migration } from '../../migrations/1856570000000-portfolio-roadmap-versions';

// Migration 1856570000000 (the versions of a roadmap), against a real database, each test in a
// transaction that is rolled back. The database is migrated already: each test first runs down()
// (as a database of before), then up(), and reads its own tenants only.
// - up(): both tables with RLS enabled and forced and their isolation policy; a second up() writes
//   nothing and keeps the rows; down() removes the tables and the audit rows of the validations;
// - the constraints: one number per workspace, 1 to 3 projects at once, `served_first` an array,
//   the detail of a version and a project of the same workspace only;
// - another workspace reads no row and writes none under this one; deleting a project or a version
//   deletes its rows, deleting the author keeps the version without an author.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const migration = new Migration();
const TABLES = ['portfolio_roadmap_versions', 'portfolio_roadmap_version_projects'];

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

async function seedTenant(runner: QueryRunner, tag: string): Promise<string> {
  const id = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [id, `roadmap-versions-${tag}-${id.slice(0, 8)}`, `Roadmap versions ${tag}`],
  );
  return id;
}

/** A person and a project of the tenant. */
async function seedPeople(runner: QueryRunner, tenantId: string): Promise<{ user: string; project: string }> {
  await asTenant(runner, tenantId);
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, 'seeded') RETURNING id`,
    [tenantId, `Seeded ${randomUUID().slice(0, 8)}`],
  );
  const [user] = await runner.query(
    `INSERT INTO users (tenant_id, email, status, role_id) VALUES ($1, $2, 'enabled', $3) RETURNING id::text AS id`,
    [tenantId, `versions-${randomUUID().slice(0, 8)}@example.test`, role.id],
  );
  const [project] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, 1, 'Projet') RETURNING id::text AS id`,
    [tenantId],
  );
  return { user: user.id, project: project.id };
}

async function tableStates(runner: QueryRunner) {
  const rows: Array<{ name: string; enabled: boolean; forced: boolean; policies: number }> = await runner.query(
    `SELECT c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
            (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = c.relname || '_tenant_isolation' AND p.polroles = '{0}') AS policies
       FROM pg_class c WHERE c.relname = ANY($1::text[]) AND c.relkind = 'r' ORDER BY c.relname`,
    [TABLES],
  );
  return rows;
}

const READY = [
  { name: 'portfolio_roadmap_version_projects', enabled: true, forced: true, policies: 1 },
  { name: 'portfolio_roadmap_versions', enabled: true, forced: true, policies: 1 },
];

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

const insertVersion = `INSERT INTO portfolio_roadmap_versions (tenant_id, number, created_by, max_parallel, allow_pause, count_business_effort, served_first)
  VALUES ($1, $2, $3, $4, true, false, $5::jsonb) RETURNING id::text AS id`;
const insertDetail = `INSERT INTO portfolio_roadmap_version_projects (tenant_id, version_id, project_id, rank, planned_start, planned_end) VALUES ($1, $2, $3, $4, '2027-01-04', '2027-02-26')`;

async function count(runner: QueryRunner, table: string, tenantId: string): Promise<number> {
  const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [tenantId]);
  return n;
}

async function testUpDownUp() {
  await inRolledBackTransaction(async (runner) => {
    await quietly(() => migration.down(runner));
    assert.deepEqual(await tableStates(runner), [], 'down(): no table');
    const first = await seedTenant(runner, 'first');
    const second = await seedTenant(runner, 'second');
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);

    const up = await quietly(() => migration.up(runner));
    assert.deepEqual(await tableStates(runner), READY, 'RLS enabled, forced, one isolation policy on each table');
    assert.match(up.lines.join('\n'), /portfolio_roadmap_versions and portfolio_roadmap_version_projects ready$/);

    // A version in each workspace, then a second up(): nothing written, nothing lost.
    const rows: Record<string, string> = {};
    for (const tenantId of [first, second]) {
      const { user, project } = await seedPeople(runner, tenantId);
      const [v] = await runner.query(insertVersion, [tenantId, 1, user, 2, '[]']);
      await runner.query(insertDetail, [tenantId, v.id, project, 1]);
      rows[tenantId] = v.id;
    }
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await quietly(() => migration.up(runner));
    assert.deepEqual(await tableStates(runner), READY, 'a second up() keeps the tables as they are');
    for (const tenantId of [first, second]) {
      await asTenant(runner, tenantId);
      assert.equal(await count(runner, 'portfolio_roadmap_versions', tenantId), 1, 'a second up() keeps the versions');
      assert.equal(await count(runner, 'portfolio_roadmap_version_projects', tenantId), 1, 'a second up() keeps the detail');
      await runner.query(
        `INSERT INTO audit_log (tenant_id, table_name, record_id, action, after_json) VALUES ($1, 'portfolio_roadmap_versions', $2, 'create', '{"number": 1}')`,
        [tenantId, rows[tenantId]],
      );
    }
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);

    const down = await quietly(() => migration.down(runner));
    assert.deepEqual(await tableStates(runner), [], 'down(): the tables are dropped');
    // Counts over the whole database: at least this test's two of each.
    const counts = down.lines.join('\n').match(/down: (\d+) audit row\(s\) of the validations deleted, (\d+) project row\(s\) and (\d+) version\(s\) dropped/);
    assert.ok(counts && counts.slice(1).every((n) => Number(n) >= 2), `down(): the counts logged (${down.lines.join(' ')})`);
    for (const tenantId of [first, second]) {
      await asTenant(runner, tenantId);
      const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'portfolio_roadmap_versions'`, [tenantId]);
      assert.equal(n, 0, 'down(): the audit rows of the validations are deleted');
    }

    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await quietly(() => migration.up(runner));
    assert.deepEqual(await tableStates(runner), READY, 'up() again');
  });
}

async function testConstraintsAndIsolation() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'constraints');
    const otherId = await seedTenant(runner, 'constraints-other');
    const mine = await seedPeople(runner, tenantId);
    const theirs = await seedPeople(runner, otherId);
    await asTenant(runner, tenantId);
    assert.equal(await failureOf(runner, insertVersion, [tenantId, 1, mine.user, 4, '[]']), '23514', '4 projects at once: refused');
    assert.equal(await failureOf(runner, insertVersion, [tenantId, 1, mine.user, 2, '{}']), '23514', 'served_first not an array: refused');
    assert.equal(await failureOf(runner, insertVersion, [tenantId, -1, mine.user, 2, '[]']), '23514', 'a negative number: refused');
    const [v0] = await runner.query(insertVersion, [tenantId, 0, mine.user, 2, '[]']);
    const [v1] = await runner.query(insertVersion, [tenantId, 1, mine.user, 3, '[{"projectId":"x","personId":null}]']);
    assert.equal(await failureOf(runner, insertVersion, [tenantId, 1, mine.user, 2, '[]']), '23505', 'one version per number');
    assert.equal(await failureOf(runner, insertDetail, [tenantId, v1.id, mine.project, 0]), '23514', 'a rank of 0: refused');
    assert.equal(await failureOf(runner, insertDetail, [tenantId, v1.id, theirs.project, 1]), '23503', 'a project of another workspace: refused');
    await runner.query(insertDetail, [tenantId, v0.id, mine.project, 1]);
    await runner.query(insertDetail, [tenantId, v1.id, mine.project, 1]);
    assert.equal(await failureOf(runner, insertDetail, [tenantId, v1.id, mine.project, 2]), '23505', 'a project once per version');

    // Another workspace reads none of these rows, and cannot write one under this tenant.
    await asTenant(runner, otherId);
    for (const table of TABLES) {
      const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(n, 0, `RLS: another workspace reads nothing of ${table}`);
    }
    assert.equal(await failureOf(runner, insertVersion, [tenantId, 7, null, 2, '[]']), '42501', 'RLS: no version under another tenant');
    assert.equal(await failureOf(runner, insertDetail, [tenantId, v1.id, mine.project, 3]), '42501', 'RLS: no detail under another tenant');

    // Deleting the author keeps the versions; deleting a version, then the project, deletes their rows.
    await asTenant(runner, tenantId);
    await runner.query(`DELETE FROM users WHERE id = $1`, [mine.user]);
    const authors = await runner.query(`SELECT created_by FROM portfolio_roadmap_versions WHERE tenant_id = $1`, [tenantId]);
    assert.deepEqual(authors, [{ created_by: null }, { created_by: null }], 'the versions stay without an author');
    await runner.query(`DELETE FROM portfolio_roadmap_versions WHERE id = $1`, [v0.id]);
    assert.equal(await count(runner, 'portfolio_roadmap_version_projects', tenantId), 1, 'the rows of a deleted version go with it');
    await runner.query(`DELETE FROM portfolio_projects WHERE id = $1`, [mine.project]);
    assert.equal(await count(runner, 'portfolio_roadmap_version_projects', tenantId), 0, 'the rows of a deleted project go with it');
    assert.equal(await count(runner, 'portfolio_roadmap_versions', tenantId), 1, 'the version stays');
  });
}

async function run() {
  await dataSource.initialize();
  const failures: string[] = [];
  try {
    for (const test of [testUpDownUp, testConstraintsAndIsolation]) {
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
  if (failures.length) throw new Error(`portfolio-roadmap-versions-migration.integration.spec: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  console.log('portfolio-roadmap-versions-migration.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
