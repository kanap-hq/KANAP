// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceLegRoutes1856620000000 } from '../1856620000000-interface-leg-routes';
import { reject, seed, setTenant, type World } from './interface-instances.fixtures';

const migration = new InterfaceLegRoutes1856620000000();
const pair = 'INSERT INTO interface_leg_contributions (tenant_id, interface_id, input_leg_id, output_leg_id) VALUES ($1,$2,$3,$4)';
const step = 'INSERT INTO interface_delivery_steps (tenant_id, interface_id, step_leg_id, output_leg_id, position) VALUES ($1,$2,$3,$4,1)';
const tables = ['interface_leg_contributions', 'interface_delivery_steps'];

async function snapshot(runner: QueryRunner, tenantId: string) {
  await setTenant(runner, tenantId);
  const old = ['interfaces', 'interface_instances', 'interface_bindings', 'interface_connection_links', 'interface_mapping_rules', 'audit_log'];
  const keys = ['flow_label', 'source_application_id', 'target_application_id', 'from_relay_id', 'to_relay_id', 'sources_confirmed'];
  return runner.query([...old.map((table) => `SELECT '${table}' AS kind, to_jsonb(t) AS data FROM ${table} t WHERE tenant_id = $1`),
    "SELECT 'legs', to_jsonb(t) - $2::text[] FROM interface_legs t WHERE tenant_id = $1"].join(' UNION ALL ') +
    ' ORDER BY kind, data', [tenantId, keys]);
}

async function protectedTables(runner: QueryRunner, names: string[]) {
  const rows = await runner.query(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname = ANY($1) AND relrowsecurity AND relforcerowsecurity ORDER BY 1`, [names]);
  assert.deepEqual(rows.map((row: any) => row.relname), [...names].sort());
}

async function upgraded(runner: QueryRunner, w: World) {
  await setTenant(runner, w.tenantId);
  const legs = await runner.query(`SELECT id, source_application_id AS source, target_application_id AS target,
      from_relay_id AS first, to_relay_id AS last, sources_confirmed AS complete
    FROM interface_legs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY id`,
  [w.tenantId, [w.direct, w.via]]);
  for (const l of legs) {
    assert.equal(l.source, [w.directLeg, w.extract].includes(l.id) ? w.source : null);
    assert.equal(l.target, [w.directLeg, w.load].includes(l.id) ? w.target : null);
    assert.equal(l.complete, l.id === w.load ? true : null);
    assert.deepEqual([l.first, l.last], [null, null]);
  }
  assert.equal(legs.length, 4);
  assert.deepEqual(await runner.query('SELECT input_leg_id, output_leg_id, historical FROM interface_leg_contributions WHERE tenant_id = $1',
    [w.tenantId]), [{ input_leg_id: w.extract, output_leg_id: w.load, historical: true }]);
  assert.deepEqual(await runner.query('SELECT step_leg_id, output_leg_id FROM interface_delivery_steps WHERE tenant_id = $1',
    [w.tenantId]), [{ step_leg_id: w.transform, output_leg_id: w.load }]);
}

async function upgrade(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'interface routes');
  await runner.query(`
    DROP TRIGGER sync_interface_legacy_ends ON interfaces;
    DROP TRIGGER retain_interface_relay ON applications;
    DROP TRIGGER review_interface_sources ON interface_legs;
    DROP TRIGGER check_interface_relay ON interface_legs;
    DROP TABLE interface_message_links, interface_mapping_fields, interface_leg_contributions, interface_delivery_steps;
    ALTER TABLE interface_legs DROP COLUMN source_application_id, DROP COLUMN target_application_id,
      DROP COLUMN from_relay_id, DROP COLUMN to_relay_id, DROP COLUMN sources_confirmed, DROP COLUMN flow_label;
    ALTER TABLE interface_bindings DROP CONSTRAINT IF EXISTS fk_interface_binding_role;
    DROP INDEX uq_interface_leg_role`);
  const a = await seed(runner);
  const b = await seed(runner);
  // A second extraction must never produce an arbitrary pair.
  await runner.query(`UPDATE interfaces SET integration_route_type = 'via_middleware' WHERE tenant_id = $1 AND id = $2`, [b.tenantId, b.empty]);
  await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role,
      trigger_type, integration_pattern, data_format, order_index)
    SELECT $1::uuid,$2::uuid,leg_type,from_role,to_role,trigger_type,integration_pattern,data_format,order_index
    FROM interface_legs WHERE tenant_id = $1 AND interface_id = $3
    UNION ALL SELECT $1::uuid,$2::uuid,'extract','source','middleware','daily','file','csv',0`, [b.tenantId, b.empty, b.via]);
  const before = [await snapshot(runner, a.tenantId), await snapshot(runner, b.tenantId)];
  await setTenant(runner, '');
  await runner.query('SAVEPOINT before_routes');
  await runner.query(`
    CREATE FUNCTION skip_leg() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER skip_leg BEFORE UPDATE ON interface_legs FOR EACH ROW EXECUTE FUNCTION skip_leg()`);
  await assert.rejects(migration.up(runner), /Incomplete interface route initialization/);
  await protectedTables(runner, ['interfaces', 'interface_legs', 'applications']);
  await runner.query('ROLLBACK TO SAVEPOINT before_routes');
  assert.equal((await runner.query("SELECT to_regclass('interface_leg_contributions') AS name"))[0].name, null);
  for (let pass = 0; pass < 2; pass++) {
    await setTenant(runner, '');
    await migration.up(runner);
    await protectedTables(runner, ['interfaces', 'interface_legs', 'applications', ...tables]);
    assert.deepEqual([await snapshot(runner, a.tenantId), await snapshot(runner, b.tenantId)], before);
    await upgraded(runner, a);
    await upgraded(runner, b);
  }

  const [{ bypass }] = await runner.query('SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user');
  assert.equal(bypass, false);
  for (const table of tables) {
    assert.deepEqual(await runner.query(`SELECT * FROM ${table} WHERE tenant_id = $1`, [a.tenantId]), []);
    await runner.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [a.tenantId]);
  }
  await reject(runner, pair, [a.tenantId, a.via, a.extract, a.load], '42501');
  await reject(runner, step, [a.tenantId, a.via, a.transform, a.load], '42501');
  await upgraded(runner, a);
  // The pre-upgrade writer only knows the header. Simulate it after the migration.
  await runner.query(`UPDATE interfaces SET source_application_id = $3, target_application_id = $4
    WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [a.tenantId, [a.direct, a.via], a.target, a.source]);
  await upgraded(runner, { ...a, source: a.target, target: a.source });
  await reject(runner, pair, [a.tenantId, a.via, a.extract, a.load], '23505');
  await reject(runner, pair, [a.tenantId, a.via, a.load, a.extract]);
  await reject(runner, pair, [a.tenantId, a.via, b.extract, a.load]);
  await reject(runner, pair, [a.tenantId, a.direct, a.extract, a.load]);
  await reject(runner, step, [a.tenantId, a.via, a.extract, a.load]);
  await reject(runner, step, [a.tenantId, a.via, b.transform, a.load]);
  await reject(runner, 'UPDATE interface_legs SET source_application_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.extract, b.source]);
  await reject(runner, "UPDATE interface_legs SET from_role = 'target' WHERE tenant_id = $1 AND id = $2",
    [a.tenantId, a.extract], '23514');
  // A scoped rule must be removed or reassigned before its leg can disappear.
  await runner.query('DELETE FROM interface_mapping_rules WHERE tenant_id = $1 AND applies_to_leg_id = $2', [a.tenantId, a.extract]);
  await runner.query('DELETE FROM interface_legs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.extract]);
  await setTenant(runner, '');
  await migration.up(runner);
  await setTenant(runner, a.tenantId);
  assert.deepEqual(await runner.query('SELECT * FROM interface_leg_contributions WHERE tenant_id = $1', [a.tenantId]), []);
  assert.equal((await runner.query('SELECT sources_confirmed FROM interface_legs WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.load]))[0].sources_confirmed, false);
  await upgraded(runner, b);
}

assertThrowawayDatabase('interface routes');
void runSpecs('Interface route migration', [
  ['failure, replay, integrity and tenant isolation', () => inRolledBackTransaction(upgrade)],
]);
