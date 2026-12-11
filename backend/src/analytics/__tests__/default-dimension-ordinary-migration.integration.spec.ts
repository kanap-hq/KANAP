// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AnalyticsDefaultDimensionOrdinary1856540000000 } from '../../migrations/1856540000000-analytics-default-dimension-ordinary';
import { syncUpdatedAtTrigger, dropUpdatedAtTriggers } from '../../common/updated-at-trigger';

/**
 * Migration 1856540000000 on a database of before it, in a rolled-back transaction: `is_default`
 * with its checks and one-per-tenant index, a nullable `name`, and the dormant
 * `spend_items.analytics_category_id` with its key, rebuilt; four tenants whose default dimension
 * stands in each case of the rule.
 *
 * The unnamed default takes the label of the tenant's language and a code drawn from it; one named
 * as the cost pool takes `cost_pool`, or a code from its name when another dimension holds
 * `cost_pool`; a code the tenant changed is kept. The dates stay, the column and the dormant line
 * column go, every dimension then needs a name and may be disabled or kept to one nature. Rerun, it
 * does nothing. down() refuses.
 */

type Seeded = { tenant: string; axis: string; updatedAt: string };

async function rebuildSchemaOfBefore(runner: QueryRunner) {
  await dropUpdatedAtTriggers(runner, ['analytics_axes', 'spend_items']);
  await runner.query(`ALTER TABLE analytics_axes ADD COLUMN is_default boolean NOT NULL DEFAULT false`);
  await runner.query(`ALTER TABLE analytics_axes ALTER COLUMN name DROP NOT NULL`);
  await runner.query(`ALTER TABLE analytics_axes ADD CONSTRAINT analytics_axes_name_required_check CHECK (name IS NOT NULL OR is_default)`);
  await runner.query(
    `ALTER TABLE analytics_axes ADD CONSTRAINT analytics_axes_default_enabled_check CHECK (NOT is_default OR (status = 'enabled' AND disabled_at IS NULL))`,
  );
  await runner.query(`ALTER TABLE analytics_axes ADD CONSTRAINT analytics_axes_default_applies_check CHECK (NOT is_default OR applies_to IS NULL)`);
  await runner.query(`CREATE UNIQUE INDEX uniq_analytics_axes_tenant_default ON analytics_axes (tenant_id) WHERE is_default`);
  await runner.query(
    `ALTER TABLE spend_items ADD COLUMN analytics_category_id uuid
       CONSTRAINT spend_items_analytics_category_fk REFERENCES analytics_categories(id) ON DELETE SET NULL`,
  );
  await runner.query(`CREATE INDEX idx_spend_items_tenant_category ON spend_items (tenant_id, analytics_category_id)`);
  await syncUpdatedAtTrigger(runner, 'analytics_axes');
  await syncUpdatedAtTrigger(runner, 'spend_items');
}

async function seedTenant(
  runner: QueryRunner,
  language: string,
  axis: { code: string; name: string | null },
  other?: { code: string; name: string },
): Promise<Seeded> {
  const tenant = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'DD', 'active', jsonb_build_object('language', $3::text), '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenant, `dd-${tenant.slice(0, 8)}`, language],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
  const [row] = await runner.query(
    `INSERT INTO analytics_axes (tenant_id, code, name, is_default, sort_order, updated_at)
     VALUES ($1, $2, $3, true, 0, '2026-01-02T03:04:05Z') RETURNING id::text AS id, updated_at`,
    [tenant, axis.code, axis.name],
  );
  if (other) {
    await runner.query(`INSERT INTO analytics_axes (tenant_id, code, name, sort_order) VALUES ($1, $2, $3, 1)`, [tenant, other.code, other.name]);
  }
  return { tenant, axis: row.id, updatedAt: new Date(row.updated_at).toISOString() };
}

async function axisOf(runner: QueryRunner, seeded: Seeded) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [seeded.tenant]);
  const [row] = await runner.query(
    `SELECT code, name, updated_at FROM analytics_axes WHERE tenant_id = $1 AND id = $2::uuid`,
    [seeded.tenant, seeded.axis],
  );
  return { code: row.code, name: row.name, updatedAt: new Date(row.updated_at).toISOString() };
}

async function run(runner: QueryRunner): Promise<string[]> {
  const logged: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => { logged.push(args.join(' ')); };
  try {
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await new AnalyticsDefaultDimensionOrdinary1856540000000().up(runner);
  } finally {
    console.log = log;
  }
  return logged;
}

async function columnCount(runner: QueryRunner, table: string, column: string): Promise<number> {
  const [{ n }] = await runner.query(
    `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
    [table, column],
  );
  return n;
}

async function testMakesTheDefaultDimensionOrdinary() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await rebuildSchemaOfBefore(runner);
    const unnamed = await seedTenant(runner, 'fr-FR', { code: 'default', name: null });
    const costPool = await seedTenant(runner, 'en', { code: 'default', name: 'Cost pool' });
    const taken = await seedTenant(runner, 'fr', { code: 'default', name: 'Nature de coût' }, { code: 'cost_pool', name: 'Nature de coût (2)' });
    const changed = await seedTenant(runner, 'de', { code: 'kostenart-it', name: 'Kostenart' });
    // The label is already another dimension's name, and the code drawn from it too.
    const labelTaken = await seedTenant(runner, 'es', { code: 'default', name: null }, { code: 'dimension-analitica', name: 'Dimensión analítica' });
    // A name longer than a code: the code is cut to 40 characters, and its suffix stays within them.
    const longName = 'A very long dimension name that goes well beyond forty characters';
    const long = await seedTenant(runner, 'en', { code: 'default', name: longName }, { code: 'a-very-long-dimension-name-that-goes-wel', name: 'Taken' });
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [costPool.tenant]);
    const [value] = await runner.query(
      `INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2::uuid, 'Hardware') RETURNING id`,
      [costPool.tenant, costPool.axis],
    );
    await runner.query(
      `INSERT INTO spend_items (tenant_id, nature, product_name, currency, effective_start, item_number, analytics_category_id)
       VALUES ($1, 'opex', 'Licences', 'EUR', '2031-01-01', 1, $2)`,
      [costPool.tenant, value.id],
    );

    const logged = await run(runner);

    assert.deepEqual(await axisOf(runner, unnamed), { code: 'dimension-analytique', name: 'Dimension analytique', updatedAt: unnamed.updatedAt });
    assert.deepEqual(await axisOf(runner, costPool), { code: 'cost_pool', name: 'Cost pool', updatedAt: costPool.updatedAt });
    assert.deepEqual(await axisOf(runner, taken), { code: 'nature-de-cout', name: 'Nature de coût', updatedAt: taken.updatedAt });
    assert.deepEqual(await axisOf(runner, changed), { code: 'kostenart-it', name: 'Kostenart', updatedAt: changed.updatedAt });
    const relabelled = await axisOf(runner, labelTaken);
    assert.equal(relabelled.name, 'Dimensión analítica (2)');
    assert.match(relabelled.code, /^dimension-analitica-\d+$/);
    const cut = await axisOf(runner, long);
    assert.equal(cut.name, longName);
    assert.ok(cut.code.length <= 40 && cut.code !== 'a-very-long-dimension-name-that-goes-wel', cut.code);
    assert.match(cut.code, /^a-very-long-[a-z0-9-]*-\d+$/);
    // Counts of every tenant of the database (the test database may hold others): present, never a tenant's name.
    assert.ok(logged.some((line) => /default dimension\(s\): \d+ named, \d+ coded cost_pool, \d+ coded from their name/.test(line)), logged.join('\n'));
    assert.ok(logged.some((line) => /analytics_category_id: [1-9]\d* non-empty cell\(s\) dropped/.test(line)), logged.join('\n'));

    assert.equal(await columnCount(runner, 'analytics_axes', 'is_default'), 0);
    assert.equal(await columnCount(runner, 'spend_items', 'analytics_category_id'), 0);
    const [objects] = await runner.query(
      `SELECT
         (SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'analytics_axes'::regclass AND conname LIKE 'analytics_axes_default%') AS checks,
         (SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('uniq_analytics_axes_tenant_default', 'idx_spend_items_tenant_category')) AS indexes,
         (SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('analytics_axes_updated_at', 'spend_items_updated_at')) AS triggers,
         (SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'analytics_axes' AND column_name = 'name') AS name_nullable`,
    );
    assert.deepEqual(objects, { checks: 0, indexes: 0, triggers: 2, name_nullable: 'NO' });
    const security = await runner.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE oid IN ('analytics_axes'::regclass, 'spend_items'::regclass) ORDER BY relname`,
    );
    assert.deepEqual(security, [
      { relname: 'analytics_axes', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'spend_items', relrowsecurity: true, relforcerowsecurity: true },
    ]);

    // The former default is a dimension like any other: disabled and kept to CAPEX lines, it saves.
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [costPool.tenant]);
    await runner.query(
      `UPDATE analytics_axes SET status = 'disabled', disabled_at = now(), applies_to = 'capex' WHERE tenant_id = $1 AND id = $2::uuid`,
      [costPool.tenant, costPool.axis],
    );
    await runner.query('SAVEPOINT unnamed');
    await assert.rejects(
      runner.query(`INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'nameless', NULL)`, [costPool.tenant]),
      (error: any) => error.code === '23502',
    );
    await runner.query('ROLLBACK TO SAVEPOINT unnamed');

    // Rerun: nothing left to do, nothing logged about dimensions.
    const again = await run(runner);
    assert.deepEqual(again, []);
    await assert.rejects(new AnalyticsDefaultDimensionOrdinary1856540000000().down(), /cannot be reverted/);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function main() {
  await dataSource.initialize();
  try {
    await testMakesTheDefaultDimensionOrdinary();
    console.log('default-dimension-ordinary-migration: ok');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
