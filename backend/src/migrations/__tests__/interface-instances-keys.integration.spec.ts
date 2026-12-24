// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { TENANT_RESET_PURGE_TABLES } from '../../admin/tenants/tenant-reset.inventory';
import { insert, PRIVATE_LINK, reject, seed, setTenant } from './interface-instances.fixtures';

const CELL = `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment,
  source_instance_id, target_instance_id, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'active')`;

async function prepare(runner: QueryRunner) {
  const w = await seed(runner);
  const one = (sql: string, ...args: unknown[]) => insert(runner, sql, [w.tenantId, ...args]);
  const prod = w.viaPath!, other = w.directPath!;
  await runner.query("UPDATE interface_instances SET lifecycle = 'active' WHERE tenant_id = $1", [w.tenantId]);
  const qa = await one("INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1,$2,'qa','active')", w.via);
  const company = await one("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1,'Site','FR','Quimper')");
  await runner.query('INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1,$2,$3)',
    [w.tenantId, prod, company]);
  return { ...w, prod, qa, other, company };
}

async function testKeys(runner: QueryRunner) {
  const a = await prepare(runner);
  const b = await prepare(runner);
  const tables = ['interface_instances', 'interface_instance_companies', 'interface_bindings', 'interface_connection_links'];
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
  await fail('UPDATE app_instances SET application_id = $2 WHERE tenant_id = $1 AND id = $3', b.source, a.sourceDeployment);
  await fail('UPDATE interfaces SET source_application_id = $2 WHERE tenant_id = $1 AND id = $3', b.source, a.direct);
  await fail(PRIVATE_LINK, a.first, b.network);
  await fail(PRIVATE_LINK, b.first, a.network);
  // A flow holds its own values and its own links: none of them can be left without an owner.
  await reject(runner, 'UPDATE interface_legs SET trigger_type = NULL WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.load], '23502');
  await reject(runner, 'UPDATE interface_bindings SET status = NULL WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.first], '23502');
  await reject(runner, 'UPDATE interface_connection_links SET interface_binding_id = NULL WHERE tenant_id = $1', [a.tenantId], '23502');
  await reject(runner, PRIVATE_LINK, [a.tenantId, a.first, a.network], '23505');

  const cell = [a.tenantId, a.via, a.qa, a.extract, 'qa', a.sourceDeployment, a.hubDeployment];
  const qaBinding = await insert(runner, CELL, cell);
  const secondProd = await insert(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
    VALUES ($1,$2,'prod','active')`, [a.tenantId, a.via]);
  const secondCell = [a.tenantId, a.via, secondProd, a.extract, 'prod', ...cell.slice(5)];
  // Distinct occurrences have distinct keys even in the same instance and leg.
  await runner.query('SAVEPOINT second_instance');
  const occurrence = await insert(runner, CELL, secondCell);
  assert.notEqual(await insert(runner, CELL, secondCell), occurrence);
  await runner.query('ROLLBACK TO SAVEPOINT second_instance');
  await reject(runner, CELL, [a.tenantId, a.via, null, a.transform, 'prod', ...cell.slice(5)], '23502');

  await runner.query("UPDATE interface_instances SET environment = 'dev' WHERE tenant_id = $1 AND id = $2", [a.tenantId, a.prod]);
  const read = () => runner.query(`SELECT id, interface_instance_id, environment, source_instance_id, target_instance_id
    FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY environment, interface_leg_id`, [a.tenantId, a.via]);
  const rows = await read();
  assert.equal(rows.length, 3);
  const row = (id: string) => rows.find((r: { id: string }) => r.id === id);
  assert.deepEqual(row(qaBinding), { id: qaBinding, interface_instance_id: a.qa, environment: 'qa',
    source_instance_id: a.sourceDeployment, target_instance_id: a.hubDeployment });
  // The attachment of an instance reaches its usages alone.
  assert.deepEqual(row(a.first), { id: a.first, interface_instance_id: a.prod, environment: 'dev',
    source_instance_id: a.sourceDeployment, target_instance_id: a.hubDeployment });
  assert.deepEqual(row(a.last), { id: a.last, interface_instance_id: a.prod, environment: 'dev',
    source_instance_id: a.hubDeployment, target_instance_id: a.targetDeployment });
  // A scoped rule must be removed or reassigned before its leg can disappear.
  await runner.query('DELETE FROM interface_mapping_rules WHERE tenant_id = $1 AND applies_to_leg_id = $2', [a.tenantId, a.extract]);
  await runner.query('DELETE FROM interface_legs WHERE tenant_id = $1 AND id = $2', [a.tenantId, a.extract]);
  assert.equal((await read()).length, 1, 'deleting a leg deletes its usages');
  assert.equal(await count('interface_connection_links'), 0, 'their links go with them');
  assert.equal(await count('connections'), 2);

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
