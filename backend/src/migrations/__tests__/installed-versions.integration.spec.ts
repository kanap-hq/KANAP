import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { InstalledVersions1856840000000 as Migration } from '../1856840000000-installed-versions';

// Migration 1856840000000 (the exact number of a link, what the matching reads from it, and whether a
// person set the alerts of a technology), against a real database, in a transaction that is rolled
// back: down() and up() leave the rows and their dates as they were, a second run changes nothing, a
// blank or too long number is refused, and the numbers the matching writes date no vulnerability. The
// history says who chose the alerts, tenant by tenant, and never dates a technology.

const migration = new Migration();
const LINKS = ['asset_technologies', 'application_technologies'] as const;
const TABLES = [...LINKS, 'technology_vulnerabilities', 'technologies'];

const shape = async (runner: QueryRunner) => {
  const columns: Array<{ name: string; type: string; nullable: string }> = await runner.query(
    `SELECT table_name || '.' || column_name AS name, udt_name AS type, is_nullable AS nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY($1) AND column_name IN ('installed_version', 'cleared_versions', 'alerting_versions', 'vulnerability_alerts_chosen') ORDER BY 1`, [TABLES]);
  const checks: Array<{ name: string }> = await runner.query(
    `SELECT conname AS name FROM pg_constraint WHERE conrelid = ANY($1::regclass[]) AND conname LIKE '%_installed_version_check' ORDER BY 1`, [TABLES]);
  const triggers: unknown[] = await runner.query(
    `SELECT 1 FROM pg_trigger WHERE tgname IN ('technology_vulnerabilities_updated_at', 'technologies_updated_at')`);
  const security: Array<{ enabled: boolean; forced: boolean }> = await runner.query(
    `SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class
      WHERE oid = ANY($1::regclass[])`, [TABLES]);
  return {
    columns: columns.map((row) => `${row.name}:${row.type}:${row.nullable}`),
    checks: checks.map((row) => row.name),
    trigger: triggers.length,
    security: security.every((row) => row.enabled && row.forced),
  };
};
const BEFORE = { columns: [], checks: [], trigger: 2, security: true };
const MIGRATED = {
  columns: [
    'application_technologies.installed_version:text:YES', 'asset_technologies.installed_version:text:YES', 'technologies.vulnerability_alerts_chosen:bool:NO',
    'technology_vulnerabilities.alerting_versions:_text:NO', 'technology_vulnerabilities.cleared_versions:_text:NO',
  ],
  checks: ['application_technologies_installed_version_check', 'asset_technologies_installed_version_check'],
  trigger: 2,
  security: true,
};

const ALERTS = { on: { vulnerability_alerts: true, catalog_key: null }, off: { vulnerability_alerts: false, catalog_key: null } };
/** What the history of a technology says, and whether a person chose its alerts. */
type Entry = [action: string, before: object | null, after: object | null];
const ADOPTED: Entry = ['update', ALERTS.on, { vulnerability_alerts: false, catalog_key: 'debian' }];
const HISTORIES: Array<[name: string, entries: Entry[], chosen: boolean]> = [
  ['switched off by a person', [['update', ALERTS.on, ALERTS.off]], true],
  ['only renamed', [['update', { ...ALERTS.off, name: 'A' }, { ...ALERTS.off, name: 'B' }]], false],
  ['created', [['create', null, ALERTS.off]], false],
  ['switched off by its catalog entry', [ADOPTED], false],
  ['an entry from before the setting', [['update', { name: 'A' }, ALERTS.off]], false],
  // The last change decides: the "no" there is now is the catalog's, or a person's.
  ['switched on by a person, then off by its catalog entry', [['update', ALERTS.off, ALERTS.on], ADOPTED], false],
  ['switched off by its catalog entry, then on and off by a person', [ADOPTED, ['update', ALERTS.off, ALERTS.on], ['update', ALERTS.on, ALERTS.off], ['update', { ...ALERTS.off, name: 'A' }, { ...ALERTS.off, name: 'B' }]], true],
];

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
    // The same names in another tenant, whose history says the opposite: each reads its own.
    const other = await seedTenant(runner, 'installed-versions-other');
    const histories: Array<{ tenant: string; id: string; name: string; chosen: boolean }> = [];
    for (const [tenant, base] of [[tenantId, 990010], [other, 990020]] as const) {
      await setCurrentTenant(runner, tenant);
      for (const [index, [name, entries, chosen]] of HISTORIES.entries()) {
        const [row] = await runner.query(
          `INSERT INTO technologies (tenant_id, name, family, item_number, vulnerability_alerts, updated_at) VALUES ($1, $2, 'operating_system', $3, false, '2026-01-01') RETURNING id`,
          [tenant, name, base + index]);
        histories.push({ tenant, id: row.id, name, chosen: tenant === tenantId && chosen });
        if (tenant !== tenantId) continue;
        for (const [day, [action, before, after]] of entries.entries()) {
          await runner.query(
            `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, source, created_at)
             VALUES ($1, 'technologies', $2, $3, $4, $5, 'user', '2026-11-01'::date + $6::int)`,
            [tenant, row.id, action, before && JSON.stringify(before), after && JSON.stringify(after), day]);
        }
      }
    }
    const choices = async () => {
      for (const { tenant, id, name, chosen } of histories) {
        await setCurrentTenant(runner, tenant);
        const [row] = await runner.query(`SELECT vulnerability_alerts_chosen AS chosen, updated_at::date::text AS day FROM technologies WHERE tenant_id = $1 AND id = $2`, [tenant, id]);
        assert.deepEqual([row.chosen, row.day], [chosen, '2026-01-01'], `${name}, ${tenant === tenantId ? 'its own history' : 'the other tenant'}`);
      }
    };
    await setCurrentTenant(runner, tenantId);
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
      await choices();
      // Later choices are not read again from the history.
      await setCurrentTenant(runner, tenantId);
      await runner.query(`UPDATE technologies SET vulnerability_alerts_chosen = false WHERE id = $1`, [histories[0].id]);
      histories[0].chosen = false;
      await runner.query(`UPDATE technologies SET updated_at = '2026-01-01' WHERE id = $1`, [histories[0].id]);
      await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    }
    await choices();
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
    await runner.query(`UPDATE technology_vulnerabilities SET cleared_versions = '{13.2.9}', alerting_versions = '{13.2.1}' WHERE tenant_id = $1`, [tenantId]);
    assert.deepEqual(await dates(), stored, 'the matching dates no vulnerability with the numbers it writes');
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
