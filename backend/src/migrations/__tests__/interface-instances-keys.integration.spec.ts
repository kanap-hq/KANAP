// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { TENANT_RESET_PURGE_TABLES } from '../../admin/tenants/tenant-reset.inventory';
import { insert, prepareSharing, PRIVATE_LINK, reject, setTenant, SHARE } from './interface-instances.fixtures';

const CELL = `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment,
  source_instance_id, target_instance_id, shared_leg_id, shared_config_id, status)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL)`;

async function testKeys(runner: QueryRunner) {
  const a = await prepareSharing(runner);
  const b = await prepareSharing(runner);
  const tables = ['interface_instances', 'interface_instance_companies', 'interface_shared_legs', 'interface_shared_configs'];
  const [{ bypass }] = await runner.query(`SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`);
  assert.equal(bypass, false);
  for (const table of tables) {
    const rows = await runner.query(`SELECT id FROM ${table} WHERE tenant_id = $1`, [a.tenantId]);
    assert.deepEqual(rows, [], 'tenant B cannot read A');
  }
  await reject(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    VALUES ($1,$2,'test','active')`, [a.tenantId, a.via], '42501');
  await setTenant(runner, a.tenantId);
  const count = async (table: string) => Number((await runner.query(`SELECT count(*) AS n FROM ${table}
    WHERE tenant_id = $1`, [a.tenantId]))[0].n);
  for (const table of tables) assert.ok(await count(table) > 0);
  const fail = (sql: string, ...args: unknown[]) => reject(runner, sql, [a.tenantId, ...args]);
  const update = (patch: string, ...args: unknown[]) => fail(`UPDATE interface_bindings SET ${patch} WHERE tenant_id = $1 AND id = $2`, a.first, ...args);
  await update('interface_instance_id = $3', b.prod);
  await update('interface_instance_id = $3', a.qa);
  await update('interface_instance_id = $3', a.other);
  await update('interface_leg_id = $3', a.directLeg);
  await update('source_instance_id = $3', b.sourceDeployment);
  await update('target_instance_id = $3', b.hubDeployment);
  await update('integration_tool_application_id = $3', b.target);
  await fail('UPDATE interface_instance_companies SET company_id = $2 WHERE tenant_id = $1', b.company);
  for (const [table, column, local, foreign] of [
    ['application_companies', 'application_id', a.source, b.source],
    ['interface_companies', 'interface_id', a.via, b.via],
  ]) {
    const sql = `INSERT INTO ${table} (tenant_id, ${column}, company_id) VALUES ($1,$2,$3)`;
    await fail(sql, foreign, a.company);
    await fail(sql, local, b.company);
    await runner.query(sql, [a.tenantId, local, a.company]);
  }
  await fail('INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id) VALUES ($1,$2,$3,$4)',
    b.sourceDeployment, b.source, a.company);
  await fail("INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1,$2,'Foreign')", b.via);
  const groupSql = "INSERT INTO interface_mapping_groups (tenant_id, interface_id, mapping_set_id, title) VALUES ($1,$2,$3,'Group')";
  await fail(groupSql, a.via, b.mapping);
  await fail(groupSql, b.via, b.mapping);
  await fail(groupSql, a.direct, a.mapping);
  const group = await insert(runner, groupSql, [a.tenantId, a.via, a.mapping]);
  const secondSet = await insert(runner, "INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1,$2,'Second')",
    [a.tenantId, a.via]);
  const secondGroup = await insert(runner, groupSql, [a.tenantId, a.via, secondSet]);
  await setTenant(runner, b.tenantId);
  const foreignGroup = await insert(runner, groupSql, [b.tenantId, b.via, b.mapping]);
  await setTenant(runner, a.tenantId);
  await fail('UPDATE interface_mapping_rules SET mapping_set_id = $2 WHERE tenant_id = $1', b.mapping);
  await fail('UPDATE interface_mapping_rules SET group_id = $2 WHERE tenant_id = $1', foreignGroup);
  await fail('UPDATE interface_mapping_rules SET group_id = $2 WHERE tenant_id = $1', secondGroup);
  await runner.query('UPDATE interface_mapping_rules SET group_id = $2 WHERE tenant_id = $1', [a.tenantId, group]);
  await runner.query('DELETE FROM interface_mapping_groups WHERE tenant_id = $1 AND id = $2', [a.tenantId, group]);
  assert.deepEqual(await runner.query(
    'SELECT group_id, mapping_set_id, interface_id, applies_to_leg_id, environment_scope FROM interface_mapping_rules WHERE tenant_id = $1',
    [a.tenantId]), [{ group_id: null, mapping_set_id: a.mapping, interface_id: a.via, applies_to_leg_id: a.extract, environment_scope: ['prod'] }]);
  await reject(runner, 'UPDATE interface_instances SET interface_id = $2 WHERE tenant_id = $1 AND id = $3',
    [a.tenantId, a.direct, a.prod], '23514');
  await fail('UPDATE interface_shared_configs SET target_instance_id = $2 WHERE tenant_id = $1', b.hubDeployment);
  await fail('UPDATE interface_shared_legs SET business_application_id = $2 WHERE tenant_id = $1', b.source);
  await fail('UPDATE app_instances SET application_id = $2 WHERE tenant_id = $1 AND id = $3', b.source, a.sourceDeployment);
  await fail('UPDATE interfaces SET source_application_id = $2 WHERE tenant_id = $1 AND id = $3', b.source, a.direct);
  await fail(PRIVATE_LINK, a.first, b.network);
  await fail(PRIVATE_LINK, b.first, a.network);
  await reject(runner, 'UPDATE interface_shared_configs SET shared_leg_id = $2 WHERE tenant_id = $1 AND id = $3',
    [a.tenantId, a.alternative, a.shared], '23514');
  await reject(runner, 'UPDATE interface_legs SET job_name = $2 WHERE tenant_id = $1 AND id = $3',
    [a.tenantId, 'Old', a.extract], '23514');
  await reject(runner, 'UPDATE interface_legs SET trigger_type = NULL WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.load], '23514');
  await reject(runner, 'UPDATE interface_bindings SET status = NULL WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.first], '23514');
  await reject(runner, 'UPDATE interface_bindings SET shared_leg_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.first, a.leg], '23514');

  // A private binding may use a shared definition. Its links must move before sharing it.
  await fail(SHARE, a.first, a.leg, a.shared);
  await reject(runner, 'UPDATE interface_connection_links SET shared_config_id = $2 WHERE tenant_id = $1',
    [a.tenantId, a.shared], '23514');
  await reject(runner, 'UPDATE interface_connection_links SET interface_binding_id = NULL WHERE tenant_id = $1',
    [a.tenantId], '23514');
  await runner.query('UPDATE interface_connection_links SET interface_binding_id = NULL, shared_config_id = $2 WHERE tenant_id = $1',
    [a.tenantId, a.shared]);
  const link = 'INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id) VALUES ($1,$2,$3)';
  await reject(runner, link, [a.tenantId, a.shared, a.network], '23505');
  await runner.query(link, [a.tenantId, a.parallel, a.network]);
  await fail(SHARE, a.first, a.alternative, a.otherConfig);
  await fail(SHARE, a.first, a.leg, a.otherConfig);
  // A compatible technical owner with a different origin uses no legacy definition marker.
  await runner.query(SHARE, [a.tenantId, a.first, null, a.otherConfig]);
  await fail(SHARE, a.first, a.leg, b.shared);
  await reject(runner, SHARE.replace('env_notes = NULL', "env_notes = 'Old'"), [a.tenantId, a.first, a.leg, a.shared], '23514');
  await runner.query(SHARE, [a.tenantId, a.first, a.leg, a.shared]);
  await fail(PRIVATE_LINK, a.first, a.network);
  await reject(runner, `INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id, private_binding)
    VALUES ($1,$2,$3,false)`, [a.tenantId, a.first, a.network], '23514');
  await update("environment = 'test'");
  await update('target_instance_id = $3', a.targetDeployment);
  await fail('UPDATE interface_legs SET shared_leg_id = $3 WHERE tenant_id = $1 AND id = $2', a.extract, a.alternative);
  await fail('DELETE FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', a.shared);

  const cell = [a.tenantId, a.via, a.qa, a.extract, 'qa', a.sourceDeployment, a.hubDeployment, a.leg, a.shared];
  const qaBinding = await insert(runner, CELL, cell);
  await reject(runner, CELL, cell, '23505');
  const secondProd = await insert(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    VALUES ($1,$2,'prod','active')`, [a.tenantId, a.via]);
  const secondCell = [a.tenantId, a.via, secondProd, a.extract, 'prod', ...cell.slice(5)];
  // Two instances of one attachment use the same leg; each cell once, and never without an instance.
  await runner.query('SAVEPOINT second_instance');
  await runner.query(CELL, secondCell);
  await reject(runner, CELL, secondCell, '23505');
  await runner.query('ROLLBACK TO SAVEPOINT second_instance');
  await reject(runner, CELL, [a.tenantId, a.via, null, a.transform, 'prod', ...cell.slice(5)], '23502');

  const source = await insert(runner, `INSERT INTO app_instances (tenant_id, application_id, environment)
    VALUES ($1,$2,'qa')`, [a.tenantId, a.source]);
  const hub = await insert(runner, `INSERT INTO app_instances (tenant_id, application_id, environment)
    VALUES ($1,$2,'prod')`, [a.tenantId, a.hub]);
  await runner.query(`UPDATE interface_shared_configs SET source_instance_id = $3, target_instance_id = $4
    WHERE tenant_id = $1 AND id = $2`, [a.tenantId, a.shared, source, hub]);
  await runner.query("UPDATE interface_instances SET environment = 'dev' WHERE tenant_id = $1 AND id = $2", [a.tenantId, a.prod]);
  await runner.query("UPDATE app_instances SET environment = 'sandbox' WHERE tenant_id = $1 AND id = $2", [a.tenantId, hub]);
  const read = () => runner.query(`SELECT id, interface_instance_id, environment, source_instance_id, target_instance_id
    FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY environment, interface_leg_id`, [a.tenantId, a.via]);
  const rows = await read();
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.find((r: any) => r.id === qaBinding), {
    id: qaBinding, interface_instance_id: a.qa, environment: 'qa', source_instance_id: source, target_instance_id: hub,
  });
  assert.deepEqual(rows.find((r: any) => r.id === a.first), {
    id: a.first, interface_instance_id: a.prod, environment: 'dev', source_instance_id: source, target_instance_id: hub,
  });
  assert.deepEqual(rows.find((r: any) => r.id === a.last), {
    id: a.last, interface_instance_id: a.prod, environment: 'dev', source_instance_id: a.hubDeployment, target_instance_id: a.targetDeployment,
  });
  await fail('DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2', hub);
  assert.deepEqual(await read(), rows);
  // A scoped rule must be removed or reassigned before its leg can disappear.
  await runner.query('DELETE FROM interface_mapping_rules WHERE tenant_id = $1 AND applies_to_leg_id = $2', [a.tenantId, a.extract]);
  await runner.query('DELETE FROM interface_legs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.extract]);
  assert.equal((await read()).length, 1, 'deleting a leg deletes its usages');
  assert.equal(await count('interface_connection_links'), 3, 'shared links survive');
  await fail('DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2', source);
  await runner.query('DELETE FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.shared]);
  assert.equal(await count('interface_connection_links'), 1);
  assert.equal(await count('connections'), 2);
  await runner.query('DELETE FROM connections WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.network]);
  assert.equal(await count('interface_connection_links'), 0);

  for (const table of TENANT_RESET_PURGE_TABLES.filter((name) => name.startsWith('interface'))) {
    await runner.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [a.tenantId]);
  }
  for (const table of tables) assert.equal(await count(table), 0);
  await setTenant(runner, b.tenantId);
  const [unaffected] = await runner.query(`SELECT count(*)::int AS n FROM interface_connection_links
    WHERE tenant_id = $1 AND interface_binding_id = $2`, [b.tenantId, b.first]);
  assert.equal(unaffected.n, 2);
}

async function main() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  try {
    await testKeys(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('interface-instances-keys: ok');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
