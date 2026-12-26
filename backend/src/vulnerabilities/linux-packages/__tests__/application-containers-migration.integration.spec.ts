// @database-spec
import 'dotenv/config';
import type { QueryRunner } from 'typeorm';
import { ApplicationContainers1856880000000 as Migration } from '../../../migrations/1856880000000-application-containers';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant, underSavepoint } from '../../../spend/__tests__/round-inputs.fixtures';
import { asset } from '../../../technologies/__tests__/technologies.fixtures';

// Migration 1856880000000 (the containers of the applications), against a real database, rolled back at
// the end: replayed, it keeps the containers and what was judged; down() removes them with the lines that
// only they have, in every workspace, and leaves those of the servers; the next up() brings it all back.

const migration = new Migration();
const noTenant = (runner: QueryRunner) => runner.query(`SELECT set_config('app.current_tenant', '', true)`);
const line = (runner: QueryRunner, tenantId: string, source: string, assets: string[], containers: string[] | null) => runner.query(
  `INSERT INTO package_updates (tenant_id, release, source, installed_version, packages, cves, asset_ids${containers ? ', sbom_ids' : ''})
   VALUES ($1, 'Alpine Linux 3.20', $2, '1-r0', '{x}', '{CVE-2097-1}', $3::uuid[]${containers ? ', $4::uuid[]' : ''})`, [tenantId, source, assets, ...(containers ? [containers] : [])]);

async function testReplayAndRollback() {
  await inRolledBackTransaction(async (runner) => {
    const seed = async (tag: string) => {
      const tenantId = await seedTenant(runner, tag);
      const [app] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Shop') RETURNING id`, [tenantId]);
      const [sbom] = await runner.query(`INSERT INTO application_sboms (tenant_id, application_id, name, file_name, packages) VALUES ($1, $2, 'web', 'web.json', '[["musl","1.2.5-r0"]]') RETURNING id`, [tenantId, app.id]);
      await line(runner, tenantId, 'openssl', [await asset(runner, tenantId, 'srv')], [sbom.id]);
      await line(runner, tenantId, 'musl', [], [sbom.id]);
      return { tenantId, app: app.id, sbom: sbom.id };
    };
    const [one, two] = [await seed('containers-a'), await seed('containers-b')];
    await runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('alpine'), ('nvd') ON CONFLICT DO NOTHING`);
    const sources = async () => (await runner.query(`SELECT array_agg(source ORDER BY source) AS s FROM package_updates`))[0].s;

    await noTenant(runner);
    await migration.up(runner);
    await setTenant(runner, one.tenantId);
    assert.deepEqual([await sources(), (await runner.query(`SELECT id FROM application_sboms`)).map((row: any) => row.id)], [['musl', 'openssl'], [one.sbom]], 'a replay keeps everything, and a workspace sees its own');
    await assert.rejects(underSavepoint(runner, () => runner.query(`INSERT INTO application_sboms (tenant_id, application_id, name, file_name) VALUES ($1, $2, 'x', 'x.json')`, [two.tenantId, two.app])), /row-level security/);
    await assert.rejects(underSavepoint(runner, () => runner.query(`INSERT INTO application_sboms (tenant_id, application_id, name, file_name) VALUES ($1, $2, 'x', 'x.json')`, [one.tenantId, two.app])), /foreign key/, 'nor on the application of another workspace');
    await assert.rejects(underSavepoint(runner, () => runner.query(`INSERT INTO application_sboms (tenant_id, application_id, name, file_name) VALUES ($1, $2, 'web', 'x.json')`, [one.tenantId, one.app])), /name_key/);
    await assert.rejects(underSavepoint(runner, () => line(runner, one.tenantId, 'none', [], [])), /assets_check/, 'a line has a server or a container');

    await noTenant(runner);
    await migration.down(runner);
    assert.equal((await runner.query(`SELECT to_regclass('application_sboms')::text AS t`))[0].t, null);
    for (const { tenantId } of [one, two]) {
      await setTenant(runner, tenantId);
      assert.deepEqual(await sources(), ['openssl'], 'the line of a server stays, those of containers alone are gone in every workspace');
      await assert.rejects(underSavepoint(runner, () => line(runner, tenantId, 'none', [], null)), /assets_check/);
    }
    const [rls] = await runner.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = 'package_updates'::regclass`);
    assert.deepEqual(rls, { enabled: true, forced: true });
    await assert.rejects(underSavepoint(runner, () => runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('alpine')`)), /source_check/);
    await runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('almalinux') ON CONFLICT DO NOTHING`);

    await noTenant(runner);
    await migration.up(runner);
    await runner.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ('alpine') ON CONFLICT DO NOTHING`);
    await setTenant(runner, one.tenantId);
    assert.deepEqual((await runner.query(`SELECT sbom_ids FROM package_updates`)).map((row: any) => row.sbom_ids), [[]]);
    const [again] = await runner.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = 'application_sboms'::regclass`);
    assert.deepEqual(again, { enabled: true, forced: true });
  });
}

void runSpecs('application containers migration', [['the containers replay, roll back and come back', testReplayAndRollback]]);
