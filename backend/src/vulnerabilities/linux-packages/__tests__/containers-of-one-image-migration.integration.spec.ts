// @database-spec
import 'dotenv/config';
import { ContainersOfOneImage1856900000000 as Migration } from '../../../migrations/1856900000000-containers-of-one-image';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant, underSavepoint } from '../../../spend/__tests__/round-inputs.fixtures';

// Migration 1856900000000 (several containers of one image), against a real database, rolled back at the end:
// replayed, it keeps them all; down() keeps the last file of each image in every workspace.

const migration = new Migration();

async function testReplayAndRollback() {
  await inRolledBackTransaction(async (runner) => {
    const put = (tenantId: string, app: string, name: string, version: string, at: string) => runner.query(
      `INSERT INTO application_sboms (tenant_id, application_id, name, version, file_name, imported_at) VALUES ($1, $2, $3, $4, 'x.json', $5)`, [tenantId, app, name, version, at]);
    const seed = async (tag: string) => {
      const tenantId = await seedTenant(runner, tag);
      const [app] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Shop') RETURNING id`, [tenantId]);
      await put(tenantId, app.id, 'postgres', '16', '2026-12-20');
      await put(tenantId, app.id, 'postgres', '15', '2026-12-03');
      await put(tenantId, app.id, 'redis', '7', '2026-12-03');
      return { tenantId, app: app.id };
    };
    const seeded = [await seed('one-image-a'), await seed('one-image-b')];
    const held = async () => {
      const found: string[][] = [];
      for (const { tenantId } of seeded) {
        await setTenant(runner, tenantId);
        found.push((await runner.query(`SELECT name || ':' || version AS one FROM application_sboms ORDER BY 1`)).map((row: any) => row.one));
      }
      await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
      return found;
    };
    const all = ['postgres:15', 'postgres:16', 'redis:7'];
    await migration.up(runner);
    assert.deepEqual(await held(), [all, all], 'a replay keeps everything');
    await migration.down(runner);
    assert.deepEqual(await held(), [['postgres:16', 'redis:7'], ['postgres:16', 'redis:7']]);
    await setTenant(runner, seeded[0].tenantId);
    await assert.rejects(underSavepoint(runner, () => put(seeded[0].tenantId, seeded[0].app, 'postgres', '15', '2026-12-03')), /name_key/);
    const [rls] = await runner.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = 'application_sboms'::regclass`);
    assert.deepEqual(rls, { enabled: true, forced: true });
    await migration.up(runner);
    await put(seeded[0].tenantId, seeded[0].app, 'postgres', '15', '2026-12-03');
  });
}

void runSpecs('containers of one image migration', [['several containers of one image replay, roll back and come back', testReplayAndRollback]]);
