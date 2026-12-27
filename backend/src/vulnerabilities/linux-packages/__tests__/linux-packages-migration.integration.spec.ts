// @database-spec
import 'dotenv/config';
import type { QueryRunner } from 'typeorm';
import { LinuxPackages1856870000000 as Migration } from '../../../migrations/1856870000000-linux-packages';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant, underSavepoint } from '../../../spend/__tests__/round-inputs.fixtures';
import { asset } from '../../../technologies/__tests__/technologies.fixtures';

// Migration 1856870000000 (the packages of the Linux servers), against a real database, rolled back at
// the end: replayed, it keeps what was judged; down() removes all of it and leaves the readings of the
// other sources; the next up() brings back the tables, the check of the sources and the row level security.

const migration = new Migration();
const noTenant = (runner: QueryRunner) => runner.query(`SELECT set_config('app.current_tenant', '', true)`);
const TABLES = ['distribution_packages', 'package_updates', 'package_update_counts'];
const present = async (runner: QueryRunner) => {
  const found: string[] = [];
  for (const name of TABLES) if ((await runner.query(`SELECT to_regclass($1)::text AS t`, [name]))[0].t) found.push(name);
  return found;
};
const columns = async (runner: QueryRunner) => (await runner.query(
  `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'asset_external_links' AND column_name IN ('package_check', 'packaged_link_ids')`))[0].n;

async function testReplayAndRollback() {
  await inRolledBackTransaction(async (runner) => {
    const seed = async (tag: string) => {
      const tenantId = await seedTenant(runner, tag);
      const server = await asset(runner, tenantId, 'srv');
      const [line] = await runner.query(
        `INSERT INTO package_updates (tenant_id, release, source, installed_version, packages, target_version, cves, asset_ids)
         VALUES ($1, 'Ubuntu 24.04', 'openssl', '1', '{openssl}', '2', '{CVE-2097-1}', ARRAY[$2]::uuid[]) RETURNING id`, [tenantId, server]);
      await runner.query(
        `INSERT INTO package_update_counts (tenant_id, update_ids, open, severe, critical, high, medium, low, "none", unknown, exploited_severe)
         VALUES ($1, ARRAY[$2]::uuid[], 1, 1, 1, 0, 0, 0, 0, 0, 0)`, [tenantId, line.id]);
      return tenantId;
    };
    const tenants = [await seed('packages-a'), await seed('packages-b')];
    await runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('ubuntu'), ('nvd') ON CONFLICT DO NOTHING`);
    const seen = async () => (await runner.query(`SELECT (SELECT count(*)::int FROM package_updates) AS lines, (SELECT count(*)::int FROM package_update_counts) AS counts`))[0];

    await noTenant(runner);
    await migration.up(runner);
    await setTenant(runner, tenants[0]);
    assert.deepEqual(await seen(), { lines: 1, counts: 1 }, 'a replay keeps the lines, and a workspace sees its own');
    await assert.rejects(underSavepoint(runner, () => runner.query(
      `INSERT INTO package_updates (tenant_id, release, source, installed_version, packages, cves, asset_ids) VALUES ($1, 'r', 's', '1', '{s}', '{CVE-2097-1}', ARRAY[gen_random_uuid()])`, [tenants[1]])), /row-level security/);

    await noTenant(runner);
    await migration.down(runner);
    assert.deepEqual([await present(runner), await columns(runner)], [[], 0]);
    assert.deepEqual((await runner.query(`SELECT source FROM vulnerability_feed_sources WHERE source IN ('ubuntu', 'nvd')`)).map((row: any) => row.source), ['nvd']);
    await assert.rejects(underSavepoint(runner, () => runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('debian')`)), /source_check/);

    await migration.up(runner);
    assert.deepEqual([await present(runner), await columns(runner)], [TABLES, 2]);
    await runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('ubuntu'), ('debian'), ('redhat'), ('almalinux') ON CONFLICT DO NOTHING`);
    for (const table of ['package_updates', 'package_update_counts']) {
      const [rls] = await runner.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = $1::regclass`, [table]);
      assert.deepEqual(rls, { enabled: true, forced: true }, table);
    }
    await setTenant(runner, tenants[0]);
    assert.deepEqual(await seen(), { lines: 0, counts: 0 });
  });
}

void runSpecs('linux packages migration', [['the packages replay, roll back and come back', testReplayAndRollback]]);
