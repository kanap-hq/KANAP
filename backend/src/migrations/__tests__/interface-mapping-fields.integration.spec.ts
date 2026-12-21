// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assertThrowawayDatabase, assertThrowawayConnection } from '../../common/__tests__/throwaway-database';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { InterfaceMessages1856710000000 } from '../1856710000000-interface-messages';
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
  const messages = new InterfaceMessages1856710000000();
  await runner.query('DROP TABLE interface_message_links');
  // Tenant b, as a route written before this release: rules without field references, the empty
  // technical set of another interface, and two outputs on a third one.
  await setTenant(runner, b.tenantId);
  const set = (interfaceId: string, name: string, isDefault = false) => runner.query(`INSERT INTO interface_mapping_sets
    (tenant_id, interface_id, name, is_default) VALUES ($1,$2,$3,$4) RETURNING id`, [b.tenantId, interfaceId, name, isDefault]);
  await set(b.direct, 'Default', true);
  const [split] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id,
    target_application_id, data_category, integration_route_type, lifecycle)
    VALUES ($1,'Split','Two outputs',$2,$3,'reporting','direct','active') RETURNING id`, [b.tenantId, b.source, b.target]);
  for (const index of [0, 1]) await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role,
    trigger_type, integration_pattern, data_format, order_index) VALUES ($1,$2,'direct','source','target','t','p','f',$3)`,
  [b.tenantId, split.id, index]);
  await set(split.id, 'Orders');
  await setTenant(runner, '');
  await assert.rejects(underSavepoint(runner, async () => {
    await messages.up(runner);
    throw new Error('forced rollback');
  }), /forced rollback/);
  assert.equal((await runner.query("SELECT to_regclass('interface_message_links') AS rel"))[0].rel, null);
  await messages.up(runner);
  assert.equal((await runner.query('SELECT app_current_tenant() AS tenant'))[0].tenant, null);
  const links = () => runner.query(`SELECT output_leg_id FROM interface_message_links
    WHERE tenant_id=$1 AND interface_id=$2`, [a.tenantId, a.via]);
  await setTenant(runner, b.tenantId);
  assert.deepEqual(await links(), []);
  assert.deepEqual(await runner.query(`SELECT a.interface_id, a.output_leg_id, s.name FROM interface_message_links a
    JOIN interface_mapping_sets s ON s.tenant_id=a.tenant_id AND s.id=a.mapping_set_id WHERE a.tenant_id=$1`, [b.tenantId]),
  [{ interface_id: b.via, output_leg_id: b.load, name: 'Mapping' }],
  'a single output carries its messages; the empty technical set and an interface with two outputs are left alone');
  const add = `INSERT INTO interface_message_links(tenant_id,interface_id,output_leg_id,output_type,mapping_set_id)
    VALUES ($1,$2,$3,'load',$4)`;
  await reject(runner, add, [a.tenantId, a.via, a.load, a.extract], '42501');
  assert.deepEqual(await refs(), []);
  await reject(runner, insert, [...args, 'place', a.transform, 'transform'], '42501');
  await setTenant(runner, a.tenantId);
  assert.deepEqual(await refs(), [{ side: 'source' }, { side: 'target' }]);
  assert.deepEqual(await links(), [{ output_leg_id: a.load }]);
  const [{ mapping_set_id }] = await runner.query('SELECT mapping_set_id FROM interface_mapping_rules WHERE tenant_id=$1 AND id=$2',
    [a.tenantId, rule.id]);
  await reject(runner, add, [a.tenantId, a.via, b.load, mapping_set_id]);
  await reject(runner, add, [a.tenantId, a.via, a.extract, mapping_set_id]);
  await reject(runner, add, [a.tenantId, a.via, a.load, mapping_set_id], '23505');
  await runner.query('DELETE FROM interface_message_links WHERE tenant_id=$1 AND interface_id=$2', [a.tenantId, a.via]);
  await messages.up(runner);
  assert.deepEqual(await links(), [], 'a replay keeps an intentional unlink');
  await assert.rejects(messages.down(), /backup/);
  assert.deepEqual((await runner.query('SELECT source_bindings FROM interface_mapping_rules WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, rule.id]))[0].source_bindings, [field]);
  await runner.query('DELETE FROM interfaces WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.via]);
  assert.deepEqual(await refs(), []);
  await assert.rejects(migration.down(), /backup/);
}

assertThrowawayDatabase('mapping fields');
void runSpecs('Mapping references', [['upgrade, rollback, replay, tenant and parent keys', () => inRolledBackTransaction(upgrade)]]);
