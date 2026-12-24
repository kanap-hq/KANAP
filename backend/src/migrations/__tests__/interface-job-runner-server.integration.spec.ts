import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import dataSource from '../../data-source';
import { seedApps, seedInterface, seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { InterfaceJobRunnerServer1856730000000 as Migration } from '../1856730000000-interface-job-runner-server';
import { restoreSharedDefinitions } from './interface-instances.fixtures';

// Migration 1856730000000 (a job runs on a deployment or on a server), against a real database, in a
// transaction that is rolled back: the label gives way to the server on both tables and is counted,
// the constraints and the index follow, a second run changes nothing, and down() refuses while
// a job runs on a server.

const migration = new Migration();
const TABLES = ['interface_bindings', 'interface_shared_configs'];

const shape = async (runner: QueryRunner) => {
  const found: Record<string, unknown> = {};
  for (const table of TABLES) {
    const [row] = await runner.query(`SELECT
      ARRAY(SELECT column_name::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
             AND column_name LIKE 'job_runner%' ORDER BY 1) AS columns,
      ARRAY(SELECT conname::text FROM pg_constraint WHERE conrelid = $1::regclass AND (conname LIKE '%runner%' OR conname LIKE 'ck%owner') ORDER BY 1) AS constraints,
      ARRAY(SELECT indexname::text FROM pg_indexes WHERE tablename = $1 AND indexname LIKE '%runner%' ORDER BY 1) AS indexes,
      (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = $1::regclass) AS protected`, [table]);
    found[table] = row;
  }
  return found;
};
const expected = (column: string, asset: boolean) => Object.fromEntries(TABLES.map((table) => [table, {
  columns: ['job_runner_instance_id', column].sort(),
  constraints: [`ck_${table}_runner`, ...(asset ? [`fk_${table}_runner_asset`] : []), `fk_${table}_runner`,
    ...(table === 'interface_bindings' ? ['ck_interface_bindings_owner'] : [])].sort(),
  indexes: [`ix_${table}_runner`, ...(asset ? [`ix_${table}_runner_asset`] : [])],
  protected: true,
}]));
const MIGRATED = expected('job_runner_asset_id', true);

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  const log = console.log;
  try {
    await restoreSharedDefinitions(runner);
    const seeded: Array<{ tenantId: string; id: string; deployment: string; server: string }> = [];
    for (const slug of ['runner-a', 'runner-b']) {
      const tenantId = await seedTenant(runner, slug);
      const apps = await seedApps(runner, tenantId);
      const { bindingId } = await seedInterface(runner, tenantId, apps, { name: 'Orders' });
      const [{ id: server }] = await runner.query(
        `INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'Batch', 'vm', 'prod') RETURNING id`, [tenantId]);
      seeded.push({ tenantId, id: bindingId, deployment: apps.sourceInstance, server });
    }
    const [a, b] = seeded;
    const set = (values: string, params: unknown[]) => runner.query(`UPDATE interface_bindings SET ${values} WHERE tenant_id = $1 AND id = $2`, params);
    const refused = (values: string, params: unknown[], code: string) =>
      assert.rejects(underSavepoint(runner, () => set(values, params)), (error: any) => (error.driverError ?? error).code === code, values);

    // The database of before: the label, and one in each tenant.
    await migration.down(runner);
    assert.deepEqual(await shape(runner), expected('job_runner_label', false));
    for (const one of seeded) {
      await setCurrentTenant(runner, one.tenantId);
      await set("job_runner_label = 'Cron'", [one.tenantId, one.id]);
      await refused('job_runner_instance_id = $3', [one.tenantId, one.id, one.deployment], '23514');
    }

    // Twice, without a current tenant, as the migrations run.
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    const said: string[] = [];
    console.log = (line: string) => said.push(line);
    for (const pass of ['first run', 'second run']) {
      await migration.up(runner);
      assert.deepEqual(await shape(runner), MIGRATED, pass);
    }
    console.log = log;
    assert.deepEqual(said, ['[Migration] InterfaceJobRunnerServer: 2 runner label(s) dropped from interface_bindings']);

    // A server of the same tenant, alone; it stays while a job runs on it.
    await setCurrentTenant(runner, a.tenantId);
    await refused('job_runner_asset_id = $3', [a.tenantId, a.id, b.server], '23503');
    await refused('job_runner_asset_id = $3, job_runner_instance_id = $4', [a.tenantId, a.id, a.server, a.deployment], '23514');
    await set('job_runner_asset_id = $3', [a.tenantId, a.id, a.server]);
    await assert.rejects(underSavepoint(runner, () => runner.query('DELETE FROM assets WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.server])),
      (error: any) => ['23001', '23503'].includes((error.driverError ?? error).code));

    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await assert.rejects(migration.down(runner), /1 job\(s\) run on a server/);
    assert.deepEqual(await shape(runner), MIGRATED, 'a refused down changes nothing');
  } finally {
    console.log = log;
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

run()
  .then(() => console.log('interface job runner server migration tests passed'))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
