// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceTreatmentOwners1856660000000 } from '../1856660000000-interface-treatment-owners';
import { prepareSharing, reject, restoreSharedDefinitions, setTenant, SHARE, PRIVATE_LINK } from './interface-instances.fixtures';

const migration = new InterfaceTreatmentOwners1856660000000();
type World = Awaited<ReturnType<typeof prepareSharing>>;

async function shared(runner: QueryRunner) {
  const w = await prepareSharing(runner);
  await runner.query('UPDATE interface_connection_links SET interface_binding_id = NULL, shared_config_id = $2 WHERE tenant_id = $1',
    [w.tenantId, w.shared]);
  await runner.query(SHARE, [w.tenantId, w.first, w.leg, w.shared]);
  return w;
}

async function protect(runner: QueryRunner) {
  const [row] = await runner.query(`SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('interface_shared_configs','interface_bindings','interface_shared_legs') AND relrowsecurity AND relforcerowsecurity`);
  assert.equal(row.n, 3);
}

async function upgrade(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'treatment owners');
  await restoreSharedDefinitions(runner);
  const a = await shared(runner), b = await shared(runner);
  const old = async (w: World) => {
    await setTenant(runner, w.tenantId);
    return runner.query(`SELECT b.id, b.updated_at, b.status, b.interface_leg_id, b.interface_instance_id, c.id AS config,
        c.updated_at AS owner_date, c.source_endpoint, c.target_endpoint, c.env_notes,
        x.id AS link, x.connection_id, x.notes, coalesce(c.env_job_name, d.job_name) AS job, d.data_format
      FROM interface_bindings b JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
      JOIN interface_shared_legs d ON d.tenant_id = c.tenant_id AND d.id = c.shared_leg_id
      JOIN interface_connection_links x ON x.tenant_id = c.tenant_id AND x.shared_config_id = c.id
      WHERE b.tenant_id = $1 ORDER BY x.id`, [w.tenantId]);
  };
  // Return to the previous columns and initialize different defaults in two isolated tenants.
  await runner.query(`
    DROP TRIGGER interface_shared_configs_identity ON interface_shared_configs;
    DROP TRIGGER interface_treatment_defaults ON interface_shared_configs;
    ALTER TABLE interface_bindings DROP COLUMN config_leg_type, DROP COLUMN produced_format, DROP COLUMN result_name,
      DROP COLUMN job_runner_instance_id, DROP COLUMN job_runner_asset_id;
    ALTER TABLE interface_shared_configs DROP COLUMN leg_type, DROP COLUMN produced_format, DROP COLUMN result_name,
      DROP COLUMN job_runner_instance_id, DROP COLUMN job_runner_asset_id, ALTER COLUMN shared_leg_id SET NOT NULL`);
  const before = new Map();
  for (const w of [a, b]) {
    await setTenant(runner, w.tenantId);
    await runner.query("UPDATE interface_shared_legs SET job_name = 'Default', data_format = $2 WHERE tenant_id = $1",
      [w.tenantId, w === a ? 'csv' : 'legacy']);
    await runner.query(`UPDATE interface_shared_configs SET source_endpoint = '/in', target_endpoint = '/out',
      env_job_name = $2, env_notes = 'Preserve', updated_at = '2000-01-01' WHERE tenant_id = $1`, [w.tenantId, w === a ? null : 'Override']);
    before.set(w, await old(w));
    assert.equal(before.get(w).length, 2);
  }
  await setTenant(runner, '');
  await runner.query(`SAVEPOINT pre_upgrade;
    CREATE FUNCTION skip_owner() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER skip_owner BEFORE UPDATE ON interface_shared_configs FOR EACH ROW EXECUTE FUNCTION skip_owner()`);
  await assert.rejects(migration.up(runner), /Incomplete treatment backfill/);
  await protect(runner);
  await runner.query('ROLLBACK TO SAVEPOINT pre_upgrade');
  for (const w of [a, b]) assert.deepEqual(await old(w), before.get(w));
  for (let pass = 0; pass < 2; pass++) {
    await setTenant(runner, '');
    await migration.up(runner);
    await protect(runner);
    for (const w of [a, b]) {
      assert.deepEqual(await old(w), before.get(w));
      const [owner] = await runner.query(`SELECT leg_type, produced_format, env_job_name, job_runner_instance_id, job_runner_label, result_name
        FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.shared]);
      assert.deepEqual(owner, { leg_type: 'extract', produced_format: w === a ? 'csv' : 'legacy',
        env_job_name: w === a ? 'Default' : 'Override', job_runner_instance_id: null, job_runner_label: null, result_name: null });
      await runner.query("UPDATE interface_shared_legs SET job_name = 'Later' WHERE tenant_id = $1", [w.tenantId]);
    }
  }
  await assert.rejects(migration.down(), /backup/);
}

async function integrity(runner: QueryRunner) {
  await restoreSharedDefinitions(runner);
  const a = await shared(runner), b = await shared(runner);
  await setTenant(runner, a.tenantId);
  const ids = [a.tenantId, a.shared];
  const owner = 'UPDATE interface_shared_configs SET job_runner_instance_id = $3 WHERE tenant_id = $1 AND id = $2';
  await reject(runner, owner, [...ids, b.sourceDeployment]);
  await reject(runner, owner.replace('shared_configs', 'bindings'), [a.tenantId, a.last, b.sourceDeployment]);
  await runner.query(owner, [...ids, a.targetDeployment]);
  await reject(runner, "UPDATE interface_shared_configs SET job_runner_asset_id = gen_random_uuid() WHERE tenant_id = $1 AND id = $2", ids, '23514');
  await reject(runner, "UPDATE interface_bindings SET result_name = 'local' WHERE tenant_id = $1 AND id = $2",
    [a.tenantId, a.first], '23514');
  await reject(runner, PRIVATE_LINK, [a.tenantId, a.first, a.network]);
  await reject(runner, 'DELETE FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.leg]);
  // The local definition can go away while the shared treatment remains in use.
  await runner.query('UPDATE interface_bindings SET shared_leg_id = NULL WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.first]);
  const change = 'UPDATE interface_bindings SET shared_config_id = $3 WHERE tenant_id = $1 AND id = $2';
  await reject(runner, change, [a.tenantId, a.first, b.shared]);
  await reject(runner, 'UPDATE interface_bindings SET interface_leg_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.first, a.transform]);
  await reject(runner, 'UPDATE interface_bindings SET target_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.first, a.targetDeployment]);
  await runner.query(`UPDATE interface_legs SET shared_leg_id = NULL, trigger_type = 'local', integration_pattern = 'batch',
    data_format = 'local' WHERE tenant_id = $1 AND id = $2`, [a.tenantId, a.extract]);
  await runner.query('DELETE FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.leg]);
  const remove = 'DELETE FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2';
  await reject(runner, remove, ids);
  await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.first]);
  const count = async () => runner.query(`SELECT c.shared_leg_id, c.produced_format, count(*)::int AS links
    FROM interface_shared_configs c JOIN interface_connection_links x ON x.tenant_id = c.tenant_id AND x.shared_config_id = c.id
    WHERE c.tenant_id = $1 AND c.id = $2 GROUP BY c.id`, ids);
  assert.deepEqual(await count(), [{ shared_leg_id: null, produced_format: 'json', links: 2 }]);
  await setTenant(runner, b.tenantId);
  assert.deepEqual(await count(), []);
  await setTenant(runner, a.tenantId);
  await runner.query(remove, ids);
  assert.deepEqual(await count(), []);
}

assertThrowawayDatabase('treatment owners');
void runSpecs('Interface treatment owners', [
  ['backfill, failure, replay and protection of both tenants', () => inRolledBackTransaction(upgrade)],
  ['origin, role, owner, links and tenant isolation', () => inRolledBackTransaction(integrity)],
]);
