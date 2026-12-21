// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceMappingFields1856670000000 } from '../1856670000000-interface-mapping-fields';
import { reject, seed, setTenant } from './interface-instances.fixtures';

const migration = new InterfaceMappingFields1856670000000();
const insert = `INSERT INTO interface_mapping_fields(tenant_id, interface_id, rule_id, side, position, leg_id, leg_type)
                VALUES ($1,$2,$3,$4,0,$5,$6)`;
async function upgrade(runner: QueryRunner) {
  await assertThrowawayConnection(runner.connection, 'mapping fields');
  const a = await seed(runner);
  const b = await seed(runner);
  await setTenant(runner, a.tenantId);
  const field = { leg_id: b.extract, path: 'input', vendor: { untouched: true } };
  const [rule] = await runner.query(`WITH changed AS (UPDATE interface_mapping_rules
    SET source_bindings = $2, target_bindings = '[{"path":"output"}]'
    WHERE tenant_id = $1 RETURNING id) SELECT * FROM changed`, [a.tenantId, JSON.stringify([field])]);
  await runner.query('DROP TABLE interface_mapping_fields');
  await setTenant(runner, '');
  await assert.rejects(underSavepoint(runner, async () => {
    await migration.up(runner);
    throw new Error('forced rollback');
  }), /forced rollback/);
  assert.equal((await runner.query("SELECT to_regclass('interface_mapping_fields') AS rel"))[0].rel, null);
  await migration.up(runner);
  await setTenant(runner, a.tenantId);
  await reject(runner, 'DELETE FROM interface_legs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.extract]);
  const refs = () => runner.query('SELECT side FROM interface_mapping_fields WHERE tenant_id = $1 ORDER BY side', [a.tenantId]);
  assert.deepEqual(await refs(), []);
  const args = [a.tenantId, a.via, rule.id];
  await reject(runner, insert, [...args, 'source', b.extract, 'extract']);
  await reject(runner, insert, [...args, 'source', a.directLeg, 'direct']);
  await reject(runner, insert, [...args, 'source', a.load, 'load'], '23514');
  await reject(runner, insert, [...args, 'target', a.extract, 'load']);
  await runner.query(insert, [...args, 'source', a.extract, 'extract']);
  await runner.query(insert, [...args, 'target', a.load, 'load']);
  await reject(runner, 'DELETE FROM interface_legs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.load]);
  await setTenant(runner, '');
  await migration.up(runner);
  const [state] = await runner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class
    WHERE oid = 'interface_mapping_fields'::regclass`);
  assert.ok(state.relrowsecurity && state.relforcerowsecurity);
  await setTenant(runner, b.tenantId);
  assert.deepEqual(await refs(), []);
  await reject(runner, insert, [...args, 'place', a.transform, 'transform'], '42501');
  await setTenant(runner, a.tenantId);
  assert.deepEqual(await refs(), [{ side: 'source' }, { side: 'target' }]);
  assert.deepEqual((await runner.query('SELECT source_bindings FROM interface_mapping_rules WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, rule.id]))[0].source_bindings, [field]);
  await runner.query('DELETE FROM interfaces WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.via]);
  assert.deepEqual(await refs(), []);
  await assert.rejects(migration.down(), /backup/);
}

assertThrowawayDatabase('mapping fields');
void runSpecs('Mapping references', [['upgrade, rollback, replay, tenant and parent keys', () => inRolledBackTransaction(upgrade)]]);
