import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { seedApps, seedInterface, seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { InterfaceType1856720000000 as Migration } from '../1856720000000-interface-type';

// Migration 1856720000000 (the interface type, an optional data category), against a real database,
// in a transaction that is rolled back: a blank category becomes null in every tenant without dating
// its interface, the date trigger compares the new column, a second run changes nothing, and down()
// refuses while an interface has no category.

const migration = new Migration();

const shape = async (runner: QueryRunner) => {
  const columns = await runner.query(`SELECT column_name AS name, is_nullable AS nullable FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'interfaces' AND column_name IN ('interface_type', 'data_category') ORDER BY 1`);
  const [trigger] = await runner.query(`SELECT pg_get_triggerdef(oid) AS definition FROM pg_trigger
    WHERE tgrelid = 'public.interfaces'::regclass AND tgname = 'interfaces_updated_at'`);
  const [security] = await runner.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = 'public.interfaces'::regclass`);
  return {
    columns: columns.map((row: any) => `${row.name}:${row.nullable}`),
    compared: /\binterface_type\b/.test(trigger.definition),
    security: { ...security },
  };
};
const MIGRATED = { columns: ['data_category:YES', 'interface_type:YES'], compared: true, security: { enabled: true, forced: true } };

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const seeded: Array<{ tenantId: string; id: string }> = [];
    for (const slug of ['itype-a', 'itype-b']) {
      const tenantId = await seedTenant(runner, slug);
      const { id } = await seedInterface(runner, tenantId, await seedApps(runner, tenantId), { name: 'Orders', data_category: 'master_data' });
      await runner.query(`UPDATE interfaces SET data_category = ' ', updated_at = '2026-01-01' WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
      seeded.push({ tenantId, id });
    }
    const read = async ({ tenantId, id }: { tenantId: string; id: string }) => {
      await setCurrentTenant(runner, tenantId);
      const [row] = await runner.query('SELECT data_category, updated_at FROM interfaces WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return [row.data_category, row.updated_at.toISOString()];
    };
    const before: string[] = [];
    for (const one of seeded) before.push((await read(one))[1]);

    // The database of before: a required category, no type.
    await migration.down(runner);
    assert.deepEqual(await shape(runner), { columns: ['data_category:NO'], compared: false, security: { enabled: true, forced: true } });

    // Twice, without a current tenant, as the migrations run.
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    for (const pass of ['first run', 'second run']) {
      await migration.up(runner);
      assert.deepEqual(await shape(runner), MIGRATED, pass);
    }
    const after: unknown[] = [];
    for (const one of seeded) after.push(await read(one));
    assert.deepEqual(after, before.map((date) => [null, date]), 'null in both tenants, the dates kept');

    await assert.rejects(() => migration.down(runner), /2 interface\(s\) have no data category/);
    assert.deepEqual(await shape(runner), MIGRATED, 'a refused down changes nothing');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

run()
  .then(() => console.log('interface type migration tests passed'))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
