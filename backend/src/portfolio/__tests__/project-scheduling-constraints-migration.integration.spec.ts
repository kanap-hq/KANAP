import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { ProjectSchedulingConstraints1856560000000 as Migration } from '../../migrations/1856560000000-project-scheduling-constraints';

// Migration 1856560000000 (a project's deadline, its "not before" date, and the default scheduling
// mode `collaborative`), against a real database, in a transaction that is rolled back. The database
// is put back in the state before the migration (down), two tenants are seeded, then up() runs twice:
// - a project never set by a person moves from `independent` to `collaborative`, an update of another
//   field included, a project created `independent` (its `create` row is not a person's change)
//   and every project of a tenant without any audit row;
// - a project whose mode a person changed keeps its value, in both directions (to independent, and
//   to collaborative then back to independent), tenant by tenant: an audit row of another tenant
//   that names the project keeps nothing;
// - a mode outside the two values is repaired (the same word but for its case and spaces: that
//   word, else `collaborative`), then the check refuses another value;
// - the log counts as kept the projects left `independent` only;
// - the modification dates stay, and no audit row is written;
// - the column default is `collaborative`; the date trigger compares the two new columns;
// - a second run changes nothing: a project set to `independent` after the first run keeps it;
// - down() drops the two columns and puts the default back.

const migration = new Migration();
const UPDATED = '2026-01-01T00:00:00.000Z';

async function columns(runner: QueryRunner) {
  const rows: Array<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }> = await runner.query(
    `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'portfolio_projects'
        AND column_name IN ('deadline', 'not_before', 'scheduling_mode') ORDER BY column_name`,
  );
  return Object.fromEntries(rows.map((row) => [row.column_name, row]));
}

async function triggerComparesColumns(runner: QueryRunner): Promise<boolean> {
  const [row] = await runner.query(
    `SELECT pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE tgrelid = 'portfolio_projects'::regclass AND tgname = 'portfolio_projects_updated_at'`,
  );
  return /\bdeadline\b/.test(row.definition) && /\bnot_before\b/.test(row.definition);
}

async function seedTenant(runner: QueryRunner, label: string): Promise<string> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `l6-migration-${tenantId.slice(0, 8)}`, label],
  );
  return tenantId;
}

let itemNumber = 900;
async function seedProject(runner: QueryRunner, tenantId: string, mode: string): Promise<string> {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const [row] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, origin, status, scheduling_mode, updated_at)
     VALUES ($1, $2, $3, 'legacy', 'waiting_list', $4, $5) RETURNING id`,
    [tenantId, itemNumber, `Project ${itemNumber}`, mode, UPDATED],
  );
  itemNumber += 1;
  return row.id;
}

/** An update row of the project's history, the mode before and after (a person's change when they differ). */
async function seedUpdate(runner: QueryRunner, tenantId: string, projectId: string, before: object | null, after: object, action = 'update'): Promise<void> {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  await runner.query(
    `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, source)
     VALUES ($1, 'portfolio_projects', $2, $5, $3::jsonb, $4::jsonb, 'user')`,
    [tenantId, projectId, before ? JSON.stringify(before) : null, JSON.stringify(after), action],
  );
}

/** The counts the migration logs, read from its log line. */
async function loggedCounts(run: () => Promise<void>): Promise<{ repaired: number; kept: number | null }> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
  try {
    await run();
  } finally {
    console.log = original;
  }
  const text = lines.join('\n');
  const kept = /(\d+) kept independent/.exec(text);
  return { repaired: Number(/(\d+) project\(s\) with a mode outside/.exec(text)?.[1]), kept: kept ? Number(kept[1]) : null };
}

/** The projects left `independent` with a person's change of mode, in every tenant. */
async function keptEverywhere(runner: QueryRunner): Promise<number> {
  let total = 0;
  for (const { id } of await runner.query(`SELECT id FROM tenants`)) {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [id]);
    const [row] = await runner.query(
      `SELECT count(*)::int AS count FROM portfolio_projects p
        WHERE p.tenant_id = $1 AND p.scheduling_mode = 'independent'
          AND EXISTS (SELECT 1 FROM audit_log a WHERE a.tenant_id = $1 AND a.table_name = 'portfolio_projects' AND a.action = 'update'
                        AND a.record_id = p.id AND a.before_json->>'scheduling_mode' IS DISTINCT FROM a.after_json->>'scheduling_mode')`,
      [id],
    );
    total += row.count;
  }
  return total;
}

async function readProjects(runner: QueryRunner, tenantId: string, ids: string[]) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const rows: Array<{ id: string; scheduling_mode: string; updated_at: Date }> = await runner.query(
    `SELECT id, scheduling_mode, updated_at FROM portfolio_projects WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)!);
}

async function auditCount(runner: QueryRunner, tenantId: string, ids: string[]): Promise<number> {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const [row] = await runner.query(`SELECT count(*)::int AS count FROM audit_log WHERE tenant_id = $1 AND record_id = ANY($2::uuid[])`, [tenantId, ids]);
  return row.count;
}

async function testMigration() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await migration.down(runner);
    const before = await columns(runner);
    assert.equal(before.deadline, undefined, 'down() drops deadline');
    assert.equal(before.not_before, undefined, 'down() drops not_before');
    assert.match(before.scheduling_mode.column_default ?? '', /^'independent'/, 'down() puts the old default back');

    const first = await seedTenant(runner, 'L6 migration one');
    const second = await seedTenant(runner, 'L6 migration two');
    const third = await seedTenant(runner, 'L6 migration three');
    const one = {
      never: await seedProject(runner, first, 'independent'),
      otherField: await seedProject(runner, first, 'independent'),
      toIndependent: await seedProject(runner, first, 'independent'),
      backAndForth: await seedProject(runner, first, 'independent'),
      toCollaborative: await seedProject(runner, first, 'collaborative'),
      created: await seedProject(runner, first, 'independent'),
      upperCase: await seedProject(runner, first, ' Independent '),
      manual: await seedProject(runner, first, 'manual'),
      upperNever: await seedProject(runner, first, 'COLLABORATIVE'),
      namedElsewhere: await seedProject(runner, first, 'independent'),
    };
    await seedUpdate(runner, first, one.created, null, { name: 'Created', scheduling_mode: 'independent' }, 'create');
    await seedUpdate(runner, first, one.upperCase, { scheduling_mode: 'collaborative' }, { scheduling_mode: ' Independent ' });
    await seedUpdate(runner, first, one.manual, { scheduling_mode: 'independent' }, { scheduling_mode: 'manual' });
    // Another tenant's row naming the project: it keeps nothing.
    await seedUpdate(runner, second, one.namedElsewhere, { scheduling_mode: 'collaborative' }, { scheduling_mode: 'independent' });
    await seedUpdate(runner, first, one.otherField, { name: 'A', scheduling_mode: 'independent' }, { name: 'B', scheduling_mode: 'independent' });
    await seedUpdate(runner, first, one.toIndependent, { scheduling_mode: 'collaborative' }, { scheduling_mode: 'independent' });
    await seedUpdate(runner, first, one.backAndForth, { scheduling_mode: 'independent' }, { scheduling_mode: 'collaborative' });
    await seedUpdate(runner, first, one.backAndForth, { scheduling_mode: 'collaborative' }, { scheduling_mode: 'independent' });
    await seedUpdate(runner, first, one.toCollaborative, { scheduling_mode: 'independent' }, { scheduling_mode: 'collaborative' });
    const two = {
      never: await seedProject(runner, second, 'independent'),
      set: await seedProject(runner, second, 'independent'),
    };
    await seedUpdate(runner, second, two.set, { scheduling_mode: 'collaborative' }, { scheduling_mode: 'independent' });
    const silent = await seedProject(runner, third, 'independent');
    const firstIds = Object.values(one);
    const secondIds = Object.values(two);
    const audits = [await auditCount(runner, first, firstIds), await auditCount(runner, second, secondIds), await auditCount(runner, third, [silent])];

    let later: string | null = null;
    for (const pass of [1, 2]) {
      const logged = await loggedCounts(() => migration.up(runner));
      if (pass === 1) {
        assert.ok(logged.repaired >= 3, `pass 1: the modes outside the two values are repaired (${logged.repaired})`);
        assert.equal(logged.kept, await keptEverywhere(runner), 'pass 1: the log counts the projects left independent only');
      } else {
        assert.deepEqual(logged, { repaired: 0, kept: null }, 'pass 2: nothing to repair, nothing moved');
      }
      const cols = await columns(runner);
      assert.deepEqual([cols.deadline?.data_type, cols.deadline?.is_nullable], ['date', 'YES'], `pass ${pass}: deadline date NULL`);
      assert.deepEqual([cols.not_before?.data_type, cols.not_before?.is_nullable], ['date', 'YES'], `pass ${pass}: not_before date NULL`);
      assert.match(cols.scheduling_mode.column_default ?? '', /^'collaborative'/, `pass ${pass}: the default is collaborative`);
      assert.equal(await triggerComparesColumns(runner), true, `pass ${pass}: the date trigger compares the new columns`);

      const rowsOne = await readProjects(runner, first, firstIds);
      assert.deepEqual(rowsOne.map((row) => row.scheduling_mode), [
        'collaborative', 'collaborative', 'independent', 'independent', 'collaborative',
        'collaborative', 'independent', 'collaborative', 'collaborative', 'collaborative',
      ], `pass ${pass}: first tenant`);
      const rowsTwo = await readProjects(runner, second, secondIds);
      assert.deepEqual(rowsTwo.map((row) => row.scheduling_mode), ['collaborative', 'independent'], `pass ${pass}: second tenant`);
      const rowsThree = await readProjects(runner, third, [silent]);
      assert.deepEqual(rowsThree.map((row) => row.scheduling_mode), ['collaborative'], `pass ${pass}: a tenant without audit rows`);
      for (const row of [...rowsOne, ...rowsTwo, ...rowsThree]) assert.equal(new Date(row.updated_at).toISOString(), UPDATED, `pass ${pass}: the date stays`);
      assert.deepEqual(
        [await auditCount(runner, first, firstIds), await auditCount(runner, second, secondIds), await auditCount(runner, third, [silent])],
        audits,
        `pass ${pass}: no audit row`,
      );
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [first]);
      await runner.query('SAVEPOINT refused');
      await assert.rejects(
        runner.query(`UPDATE portfolio_projects SET scheduling_mode = 'manual' WHERE tenant_id = $1 AND id = $2`, [first, one.never]),
        (error: any) => error?.code === '23514',
        `pass ${pass}: the check refuses another mode`,
      );
      await runner.query('ROLLBACK TO SAVEPOINT refused');

      if (pass === 1) later = await seedProject(runner, first, 'independent');
      else assert.equal((await readProjects(runner, first, [later!]))[0].scheduling_mode, 'independent', 'a second run changes nothing');
    }

    // The new columns date the project (the database's own date, the transaction's now()).
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [first]);
    await runner.query(`UPDATE portfolio_projects SET deadline = '2027-03-31' WHERE tenant_id = $1 AND id = $2`, [first, one.never]);
    const [dated] = await runner.query(`SELECT updated_at = now() AS dated FROM portfolio_projects WHERE tenant_id = $1 AND id = $2`, [first, one.never]);
    assert.equal(dated.dated, true, 'a change of the deadline dates the project');

    await migration.down(runner);
    const after = await columns(runner);
    assert.deepEqual([after.deadline, after.not_before], [undefined, undefined], 'down() drops the columns');
    assert.match(after.scheduling_mode.column_default ?? '', /^'independent'/, 'down() puts the old default back');
    const [check] = await runner.query(`SELECT 1 FROM pg_constraint WHERE conrelid = 'portfolio_projects'::regclass AND conname = 'portfolio_projects_scheduling_mode_check'`);
    assert.equal(check, undefined, 'down() drops the check');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function main() {
  await dataSource.initialize();
  try {
    await testMigration();
    console.log('ok - testMigration');
  } finally {
    await dataSource.destroy();
  }
  console.log('project-scheduling-constraints-migration.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
