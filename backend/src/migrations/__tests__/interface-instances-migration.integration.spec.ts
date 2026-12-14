// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { InterfaceInstances1856600000000 } from '../1856600000000-interface-instances';
import { insert, reject, seed, setTenant, type World } from './interface-instances.fixtures';

const migration = new InterfaceInstances1856600000000();

async function replay(runner: QueryRunner) {
  await runner.query('SET CONSTRAINTS ALL IMMEDIATE');
  await setTenant(runner, '');
  const lines: string[] = [];
  const log = console.log;
  console.log = (msg: string) => lines.push(msg);
  try {
    await migration.up(runner);
  } finally {
    console.log = log;
  }
  const [context] = await runner.query('SELECT app_current_tenant() AS tenant_id');
  assert.equal(context.tenant_id, null);
  return lines;
}

async function snapshot(runner: QueryRunner, w: World) {
  await setTenant(runner, w.tenantId);
  const rows = (sql: string) => runner.query(sql, [w.tenantId]);
  return {
    bindings: await rows(`SELECT id, interface_leg_id, source_instance_id, target_instance_id, environment, status, env_notes, updated_at
      FROM interface_bindings WHERE tenant_id = $1 ORDER BY id`),
    links: await rows('SELECT id, connection_id, interface_binding_id, notes FROM interface_connection_links WHERE tenant_id = $1 ORDER BY id'),
    rules: await rows('SELECT id, environment_scope, applies_to_leg_id FROM interface_mapping_rules WHERE tenant_id = $1 ORDER BY id'),
    legs: await rows('SELECT id, trigger_type, integration_pattern, data_format, job_name FROM interface_legs WHERE tenant_id = $1 ORDER BY id'),
    dates: await rows('SELECT id, updated_at FROM interfaces WHERE tenant_id = $1 ORDER BY id'),
  };
}

async function identities(runner: QueryRunner, w: World) {
  await setTenant(runner, w.tenantId);
  return runner.query(`SELECT p.id, p.interface_id, p.environment, p.name, p.lifecycle,
    array_agg(b.id ORDER BY b.id) AS bindings
    FROM interface_instances p LEFT JOIN interface_bindings b ON b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id
    WHERE p.tenant_id = $1 GROUP BY p.id ORDER BY p.environment`, [w.tenantId]);
}

async function testUpgrade(runner: QueryRunner) {
  // Exercise the first installation of the four tables and the nullable columns. In particular
  // a pre-upgrade single-column key could point to a real deployment in the other tenant.
  await runner.query(`
    ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_source;
    ALTER TABLE interface_bindings ADD CONSTRAINT old_source FOREIGN KEY (source_instance_id) REFERENCES app_instances(id) ON DELETE CASCADE;
    DROP TRIGGER interface_bindings_legacy_environment ON interface_bindings;
    DROP TRIGGER interface_bindings_private ON interface_bindings;
    ALTER TABLE interface_connection_links DROP COLUMN private_binding, DROP COLUMN shared_config_id,
      ALTER COLUMN interface_binding_id SET NOT NULL;
    ALTER TABLE interface_bindings DROP COLUMN shared_config_id, DROP COLUMN shared_leg_id, DROP COLUMN is_private,
      DROP COLUMN interface_instance_id, ALTER COLUMN status SET NOT NULL;
    ALTER TABLE interface_legs DROP COLUMN shared_leg_id, ALTER COLUMN trigger_type SET NOT NULL,
      ALTER COLUMN integration_pattern SET NOT NULL, ALTER COLUMN data_format SET NOT NULL;
    DROP TABLE interface_instance_companies, interface_instances, interface_shared_configs, interface_shared_legs`);
  const a = await seed(runner);
  const b = await seed(runner);
  const foreign = await insert(runner, `INSERT INTO app_instances (tenant_id, application_id, environment)
    VALUES ($1,$2,'test')`, [b.tenantId, b.source]);
  await setTenant(runner, a.tenantId);
  await runner.query('UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.directBinding, foreign]);
  const before = [await snapshot(runner, a), await snapshot(runner, b)];

  // Force a real unexpected side effect during attachment. The postcondition must abort the
  // migration, including all DDL and the suspension of RLS.
  await runner.query('SAVEPOINT before_failure');
  await runner.query(`
    CREATE FUNCTION break_attachment() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.env_notes := 'broken'; RETURN NEW; END $$;
    CREATE TRIGGER break_attachment BEFORE UPDATE ON interface_bindings FOR EACH ROW EXECUTE FUNCTION break_attachment()`);
  await assert.rejects(() => replay(runner), /changed a binding/);
  await runner.query('ROLLBACK TO SAVEPOINT before_failure');
  const [state] = await runner.query(`SELECT to_regclass('interface_instances') AS created, relrowsecurity, relforcerowsecurity
    FROM pg_class WHERE oid = 'interface_bindings'::regclass`);
  assert.deepEqual(state, { created: null, relrowsecurity: true, relforcerowsecurity: true });
  assert.deepEqual(await snapshot(runner, a), before[0]);

  const lines = await replay(runner);
  for (const [index, w] of [a, b].entries()) {
    const line = lines.find((line) => line.startsWith(`[InterfaceInstances] ${w.tenantId}: {`));
    assert.ok(line);
    const counts = JSON.parse(line.slice(line.indexOf('{')));
    assert.equal(counts.unbound_interfaces, 1);
    assert.equal(counts.partial_paths, 1);
    assert.equal(counts.physical_mismatch, 3);
    assert.equal(counts.mixed_deployments, 2);
    assert.equal(counts.missing_deployments, index === 0 ? 1 : 0);
    assert.equal(counts.unknown_environment, 1);
    assert.equal(counts.unknown_lifecycle, 3);
    assert.equal(counts.unknown_status, 3);
    assert.equal(counts.unknown_trigger, 4);
    assert.equal(counts.unknown_pattern, 4);
    assert.equal(counts.unknown_format, 4);
    assert.equal(counts.network_links, 2);
    assert.equal(counts.targeted_mappings, 1);
    assert.equal(counts.parents_created, 2);
    assert.equal(counts.attached, 3);
    assert.equal(counts.unassigned + counts.duplicate_cells + counts.empty_parents, 0);
    assert.deepEqual(await snapshot(runner, w), before[index]);
    const parents = await identities(runner, w);
    assert.deepEqual(parents.map(({ id, ...rest }: { id: string }) => rest), [
      { interface_id: w.direct, environment: 'old_env', name: null, lifecycle: 'old_lifecycle', bindings: [w.directBinding] },
      { interface_id: w.via, environment: 'prod', name: null, lifecycle: 'old_lifecycle', bindings: [w.first, w.last].sort() },
    ]);
    const [privateOnly] = await runner.query(`
      SELECT (SELECT count(*) FROM interface_shared_legs WHERE tenant_id = $1)
        + (SELECT count(*) FROM interface_shared_configs WHERE tenant_id = $1)
        + (SELECT count(*) FROM interface_instance_companies WHERE tenant_id = $1) AS n`, [w.tenantId]);
    assert.equal(Number(privateOnly.n), 0);
  }
  assert.ok(lines.some((line) => line.includes(a.tenantId) && line.includes('fk_interface_bindings_source NOT VALID')));
  const sourceKey = async () => (await runner.query(`SELECT convalidated FROM pg_constraint
    WHERE conrelid = 'interface_bindings'::regclass AND conname = 'fk_interface_bindings_source'`))[0].convalidated;
  assert.equal(await sourceKey(), false);
  await setTenant(runner, b.tenantId);
  await runner.query('DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2', [b.tenantId, foreign]);
  assert.deepEqual(await snapshot(runner, a), before[0], 'an orphan no longer cascades from the other tenant');
  await reject(runner, 'UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.directBinding, b.sourceDeployment]);
  await runner.query('UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.directBinding, a.sourceDeployment]);
  await runner.query("UPDATE interfaces SET lifecycle = 'active' WHERE tenant_id = $1", [a.tenantId]);
  const initial = await identities(runner, a);
  const other = await identities(runner, b);
  await replay(runner);
  assert.equal(await sourceKey(), true);
  assert.deepEqual(await identities(runner, a), initial, 'the copied lifecycle and parent identities are stable');
  assert.deepEqual(await identities(runner, b), other);

  // The earlier writer moves one private cell, then adds a raw cell to the original path.
  await setTenant(runner, a.tenantId);
  await runner.query("UPDATE interface_bindings SET environment = 'qa' WHERE tenant_id = $1 AND id = $2", [a.tenantId, a.first]);
  const [moved] = await runner.query('SELECT interface_instance_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, a.first]);
  assert.equal(moved.interface_instance_id, null);
  const newCell = await insert(runner, `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id,
    environment, source_instance_id, target_instance_id) VALUES ($1,$2,$3,'prod',$4,$4)`,
    [a.tenantId, a.via, a.transform, a.hubDeployment]);
  const transition = await snapshot(runner, a);
  await replay(runner);
  const reconciled = await identities(runner, a);
  assert.equal(reconciled.length, 3);
  assert.equal(reconciled[1].id, initial[1].id);
  assert.deepEqual(reconciled[1].bindings, [a.last, newCell].sort());
  assert.deepEqual(reconciled[2].bindings, [a.first]);
  assert.equal(reconciled[2].lifecycle, 'active');
  assert.deepEqual(await snapshot(runner, a), transition);
  await replay(runner);
  assert.deepEqual(await identities(runner, a), reconciled);
  assert.deepEqual(await identities(runner, b), other);
  await assert.rejects(() => migration.down(), /cannot be removed safely/);
}

async function orphanedRestrictionsAndMappings(runner: QueryRunner) {
  // The earlier keys allowed tenant A to use real parents of B. Restore them to
  // verify that B's deletion can neither remove A's restrictions nor widen a rule.
  await runner.query(`
    ALTER TABLE interface_mapping_sets DROP CONSTRAINT fk_interface_mapping_sets_interface,
      ADD FOREIGN KEY (interface_id) REFERENCES interfaces(id) ON DELETE CASCADE;
    ALTER TABLE interface_mapping_rules DROP CONSTRAINT fk_interface_mapping_rules_set,
      ADD FOREIGN KEY (mapping_set_id) REFERENCES interface_mapping_sets(id) ON DELETE CASCADE;
    ALTER TABLE interface_companies DROP CONSTRAINT fk_interface_companies_interface,
      ADD FOREIGN KEY (interface_id) REFERENCES interfaces(id) ON DELETE CASCADE;
    ALTER TABLE application_companies DROP CONSTRAINT fk_app_companies_app,
      ADD FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;
    ALTER TABLE app_instance_companies DROP CONSTRAINT fk_app_instance_companies_instance,
      ADD FOREIGN KEY (app_instance_id, application_id) REFERENCES app_instances(id, application_id) ON DELETE CASCADE`);
  const a = await seed(runner);
  const b = await seed(runner);
  await setTenant(runner, a.tenantId);
  const company = await insert(runner,
    "INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1,'Site','FR','Quimper')", [a.tenantId]);
  await runner.query('UPDATE interface_mapping_rules SET mapping_set_id = $2 WHERE tenant_id = $1', [a.tenantId, b.mapping]);
  await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1,$2,$3)',
    [a.tenantId, b.via, company]);
  await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1,$2,$3)',
    [a.tenantId, b.source, company]);
  await runner.query('INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id) VALUES ($1,$2,$3,$4)',
    [a.tenantId, b.sourceDeployment, b.source, company]);
  const read = async () => {
    await setTenant(runner, a.tenantId);
    const rows = (sql: string) => runner.query(sql, [a.tenantId]);
    return [
      await rows('SELECT * FROM interface_companies WHERE tenant_id = $1'),
      await rows('SELECT * FROM application_companies WHERE tenant_id = $1'),
      await rows('SELECT * FROM app_instance_companies WHERE tenant_id = $1'),
      await rows('SELECT * FROM interface_mapping_rules WHERE tenant_id = $1'),
    ];
  };
  const before = await read();
  // This older table has no FK to tenants. Even an absent tenant must be counted.
  const missing = randomUUID();
  await setTenant(runner, missing);
  const orphanSet = await insert(runner, "INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1,$2,'Orphan')",
    [missing, b.via]);
  const lines = await replay(runner);
  assert.ok(lines.some((line) => line.includes(missing) && line.includes('fk_interface_mapping_sets_interface NOT VALID, retained 1 orphan')));
  for (const key of ['fk_interface_mapping_rules_set', 'fk_interface_companies_interface',
    'fk_app_companies_app', 'fk_app_instance_companies_instance']) {
    assert.ok(lines.some((line) => line.includes(a.tenantId) && line.includes(`${key} NOT VALID, retained 1 orphan`)), key);
  }
  await setTenant(runner, b.tenantId);
  await runner.query('DELETE FROM applications WHERE tenant_id = $1 AND id = $2', [b.tenantId, b.source]);
  assert.deepEqual(await runner.query('SELECT id FROM interface_mapping_sets WHERE tenant_id = $1', [b.tenantId]), []);
  await setTenant(runner, missing);
  assert.deepEqual(await runner.query('SELECT id FROM interface_mapping_sets WHERE tenant_id = $1', [missing]), [{ id: orphanSet }]);
  assert.deepEqual(await read(), before);
}

async function main() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  try {
    await testUpgrade(runner);
    await orphanedRestrictionsAndMappings(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('interface-instances-migration: ok');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
