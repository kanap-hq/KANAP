import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { InstalledVersions1856840000000 as Migration } from '../1856840000000-installed-versions';

// Migration 1856840000000 (the exact number of a link, the numbers a vulnerability does not concern),
// against a real database, in a transaction that is rolled back: down() and up() leave the rows and
// their dates as they were, a second run changes nothing, a blank or too long number is refused, and
// the numbers the matching clears date no vulnerability.

const migration = new Migration();
const LINKS = ['asset_technologies', 'application_technologies'] as const;

const shape = async (runner: QueryRunner) => {
  const columns: Array<{ name: string; type: string; nullable: string }> = await runner.query(
    `SELECT table_name || '.' || column_name AS name, udt_name AS type, is_nullable AS nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name IN ('installed_version', 'cleared_versions') ORDER BY 1`);
  const checks: Array<{ name: string }> = await runner.query(
    `SELECT conname AS name FROM pg_constraint WHERE conname LIKE '%_installed_version_check' ORDER BY 1`);
  const triggers: unknown[] = await runner.query(
    `SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.technology_vulnerabilities'::regclass AND tgname = 'technology_vulnerabilities_updated_at'`);
  const security: Array<{ enabled: boolean; forced: boolean }> = await runner.query(
    `SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class
      WHERE oid = ANY(ARRAY['asset_technologies', 'application_technologies', 'technology_vulnerabilities']::regclass[])`);
  return {
    columns: columns.map((row) => `${row.name}:${row.type}:${row.nullable}`),
    checks: checks.map((row) => row.name),
    trigger: triggers.length,
    security: security.every((row) => row.enabled && row.forced),
  };
};
const BEFORE = { columns: [], checks: [], trigger: 1, security: true };
const MIGRATED = {
  columns: ['application_technologies.installed_version:text:YES', 'asset_technologies.installed_version:text:YES', 'technology_vulnerabilities.cleared_versions:_text:NO'],
  checks: ['application_technologies_installed_version_check', 'asset_technologies_installed_version_check'],
  trigger: 1,
  security: true,
};

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = await seedTenant(runner, 'installed-versions');
    await setCurrentTenant(runner, tenantId);
    const [technology] = await runner.query(
      `INSERT INTO technologies (tenant_id, name, family, item_number) VALUES ($1, 'Migrated database', 'database', 990001) RETURNING id`, [tenantId]);
    const [asset] = await runner.query(`INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'srv-migrated', 'vm', 'prod') RETURNING id`, [tenantId]);
    const [application] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Migrated application') RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, updated_at) VALUES ($1, $2, $3, '2026-01-01')`, [tenantId, asset.id, technology.id]);
    await runner.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id, updated_at) VALUES ($1, $2, $3, '2026-01-01')`, [tenantId, application.id, technology.id]);
    await runner.query(
      `INSERT INTO technology_vulnerabilities (tenant_id, technology_id, cve_id, match_basis, updated_at) VALUES ($1, $2, 'CVE-2026-0001', 'version_unknown', '2026-01-01')`,
      [tenantId, technology.id]);
    const dates = async () => {
      await setCurrentTenant(runner, tenantId);
      const out: string[] = [];
      for (const table of [...LINKS, 'technology_vulnerabilities']) {
        const [row] = await runner.query(`SELECT updated_at FROM ${table} WHERE tenant_id = $1 AND technology_id = $2`, [tenantId, technology.id]);
        out.push(row.updated_at.toISOString());
      }
      return out;
    };
    const stored = await dates();

    await migration.down(runner);
    assert.deepEqual(await shape(runner), BEFORE);
    // Twice, without a current tenant, as the migrations run.
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    for (const pass of ['first run', 'second run']) {
      await migration.up(runner);
      assert.deepEqual(await shape(runner), MIGRATED, pass);
    }
    assert.deepEqual(await dates(), stored, 'no row is dated');

    for (const table of LINKS) {
      for (const [value, refused] of [['13.2.9', false], ['9'.repeat(100), false], [' ', true], ['9'.repeat(101), true]] as const) {
        await runner.query('SAVEPOINT number');
        const write = runner.query(`UPDATE ${table} SET installed_version = $2 WHERE tenant_id = $1`, [tenantId, value]);
        if (refused) await assert.rejects(() => write, /_installed_version_check/, `${table}: ${value.length} characters`);
        else await write;
        await runner.query('ROLLBACK TO SAVEPOINT number');
      }
    }
    await runner.query(`UPDATE technology_vulnerabilities SET cleared_versions = '{13.2.9}' WHERE tenant_id = $1`, [tenantId]);
    assert.deepEqual(await dates(), stored, 'the matching dates no vulnerability with the numbers it clears');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

run()
  .then(() => console.log('installed versions migration tests passed'))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
