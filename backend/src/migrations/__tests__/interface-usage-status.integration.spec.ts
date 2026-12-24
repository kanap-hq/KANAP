// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceUsageStatus1856630000000 } from '../1856630000000-interface-usage-status';
import { prepareSharing, reject, restoreSharedDefinitions, setTenant, SHARE } from './interface-instances.fixtures';

const migration = new InterfaceUsageStatus1856630000000();
const tables = ['interface_bindings', 'interface_shared_configs'];

async function protect(runner: QueryRunner) {
  const rows = await runner.query(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname = ANY($1) AND relrowsecurity AND relforcerowsecurity ORDER BY 1`, [tables]);
  assert.deepEqual(rows.map((r: any) => r.relname), tables);
}

async function snapshot(runner: QueryRunner, tenant: string) {
  await setTenant(runner, tenant);
  const related = ['interfaces', 'interface_instances', 'interface_instance_companies', 'interface_connection_links',
    'interface_shared_configs', 'interface_shared_legs', 'interface_legs', 'interface_mapping_rules', 'audit_log'];
  return runner.query([...related.map((table) => `SELECT '${table}' AS kind, to_jsonb(t) AS data FROM ${table} t WHERE tenant_id = $1`),
    `SELECT 'bindings', to_jsonb(t) - 'status' FROM interface_bindings t WHERE tenant_id = $1`].join(' UNION ALL ') +
    ' ORDER BY kind, data', [tenant]);
}

async function upgrade(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'usage status');
  await restoreSharedDefinitions(runner);
  await runner.query(`
    DROP TRIGGER interface_bindings_legacy_status ON interface_bindings;
    DROP TRIGGER interface_shared_configs_legacy_status ON interface_shared_configs;
    ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_config, DROP CONSTRAINT fk_interface_bindings_config_role;
    ALTER TABLE interface_bindings DROP CONSTRAINT ck_interface_bindings_owner;
    ALTER TABLE interface_bindings ADD CONSTRAINT ck_interface_bindings_owner CHECK (is_private = (status IS NOT NULL)) NOT VALID`);
  const seed = async (value: string) => {
    const w = await prepareSharing(runner);
    await runner.query('UPDATE interface_shared_configs SET status = $3 WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.shared, value]);
    await runner.query('UPDATE interface_connection_links SET interface_binding_id = NULL, shared_config_id = $2 WHERE tenant_id = $1',
      [w.tenantId, w.shared]);
    await runner.query(SHARE, [w.tenantId, w.first, w.leg, w.shared]);
    return w;
  };
  const a = await seed('paused'), b = await seed(' '), c = await seed('pilot');
  const status = (w: typeof a) => runner.query('SELECT status FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.first]);
  // A dangling historical key points at a real configuration, but in another tenant.
  await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
    environment, source_instance_id, target_instance_id, shared_leg_id, shared_config_id, status)
    VALUES ($1,$2,$3,$4,'qa',$5,$6,$7,$8,NULL)`, [c.tenantId, c.via, c.qa, c.extract, c.sourceDeployment, c.hubDeployment, c.leg, a.shared]);
  const before = new Map();
  for (const w of [a, b, c]) before.set(w, await snapshot(runner, w.tenantId));
  await setTenant(runner, '');
  await runner.query(`SAVEPOINT pre_status;
    CREATE FUNCTION skip_copy() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER skip_copy BEFORE UPDATE ON interface_bindings FOR EACH ROW EXECUTE FUNCTION skip_copy()`);
  await assert.rejects(migration.up(runner), /Incomplete interface usage status backfill/);
  await protect(runner);
  await runner.query('ROLLBACK TO SAVEPOINT pre_status');
  await setTenant(runner, a.tenantId);
  assert.deepEqual(await status(a), [{ status: null }]);
  for (const expected of ['paused', 'retired']) {
    await setTenant(runner, '');
    await migration.up(runner);
    await protect(runner);
    assert.deepEqual(await status(a), []);
    for (const w of [a, b, c]) {
      assert.deepEqual(await snapshot(runner, w.tenantId), before.get(w));
      assert.deepEqual(await status(w), [{ status: w === a ? expected : w === b ? ' ' : 'pilot' }]);
      assert.deepEqual(await runner.query('SELECT DISTINCT status FROM interface_bindings WHERE tenant_id = $1 AND is_private',
        [w.tenantId]), [{ status: 'old_status' }]);
    }
    assert.deepEqual(await runner.query('SELECT status FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = $2',
      [c.tenantId, a.shared]), [{ status: null }]);
    assert.deepEqual(await status(a), []);
    await reject(runner, 'UPDATE interface_bindings SET tenant_id = $2 WHERE tenant_id = $1 AND id = $3',
      [c.tenantId, a.tenantId, c.first], '42501');
    await setTenant(runner, a.tenantId);
    await runner.query("UPDATE interface_bindings SET status = 'retired' WHERE tenant_id = $1 AND id = $2", [a.tenantId, a.first]);
  }
  await reject(runner, "UPDATE interface_shared_configs SET status = 'active' WHERE tenant_id = $1 AND id = $2",
    [a.tenantId, a.shared], '40001');
  await reject(runner, "UPDATE interface_bindings SET env_notes = 'private' WHERE tenant_id = $1 AND id = $2",
    [a.tenantId, a.first], '23514');
  // A previous server detaches using the configuration status. A local exception survives.
  await runner.query(`UPDATE interface_bindings SET shared_config_id = NULL, shared_leg_id = NULL, status = 'paused'
    WHERE tenant_id = $1 AND id = $2`, [a.tenantId, a.first]);
  assert.deepEqual(await status(a), [{ status: 'retired' }]);
  await runner.query(SHARE, [a.tenantId, a.first, a.leg, a.shared]);
  assert.deepEqual(await status(a), [{ status: 'paused' }]);
  await runner.query("UPDATE interface_shared_configs SET status = 'active' WHERE tenant_id = $1 AND id = $2", [a.tenantId, a.shared]);
  assert.deepEqual(await status(a), [{ status: 'active' }]);
  await assert.rejects(migration.down(), /backup/);
}

assertThrowawayDatabase('usage status');
void runSpecs('Interface usage status migration', [
  ['rollback, raw values, replay, tenant isolation and legacy writes', () => inRolledBackTransaction(upgrade)],
]);
