// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { initializeInterfaceRoutes } from '../../common/interface-route-backfill';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import dataSource from '../../data-source';
import { InterfaceExchange1856690000000 } from '../1856690000000-interface-exchange';
import { InterfaceInstances1856600000000 } from '../1856600000000-interface-instances';
import { InterfaceInstancesRequired1856610000000 } from '../1856610000000-interface-instances-required';
import { insert, PRIVATE_LINK, reject, restoreSharedDefinitions, seed, setTenant, type World } from './interface-instances.fixtures';

const migration = new InterfaceInstances1856600000000();
const cutover = new InterfaceInstancesRequired1856610000000();

async function replay(runner: QueryRunner, step: { up(runner: QueryRunner): Promise<void> } = migration) {
  await runner.query('SET CONSTRAINTS ALL IMMEDIATE');
  await setTenant(runner, '');
  const lines: string[] = [];
  const log = console.log;
  console.log = (msg: string) => lines.push(msg);
  try {
    await step.up(runner);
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

async function schema(runner: QueryRunner) {
  const [row] = await runner.query(`SELECT
    (SELECT attnotnull FROM pg_attribute WHERE attrelid = 'interface_bindings'::regclass AND attname = 'interface_instance_id') AS required,
    to_regproc('detach_legacy_interface_binding') IS NOT NULL AS compatibility_function,
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'interface_bindings'::regclass
      AND tgname = 'interface_bindings_legacy_environment') AS compatibility_trigger,
    EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'interface_bindings'::regclass
      AND conname = 'uq_interface_binding_env_leg') AS former_key,
    EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'interface_bindings'::regclass
      AND conname = 'uq_interface_binding_cell' AND contype = 'u') AS cell_key`);
  return row;
}
const FINAL = { required: true, compatibility_function: false, compatibility_trigger: false, former_key: false, cell_key: true };

/** The lines the cutover logged for one tenant, without their prefix. */
const logged = (lines: string[], tenantId: string) => lines
  .filter((line) => line.startsWith(`[InterfaceInstancesRequired] ${tenantId}: `))
  .map((line) => line.slice(line.indexOf(': ') + 2));

async function testUpgrade(runner: QueryRunner) {
  // Exercise the first installation of the four tables and the nullable columns. In particular
  // a pre-upgrade single-column key could point to a real deployment in the other tenant.
  assert.deepEqual(await schema(runner), { ...FINAL, cell_key: false });
  await runner.query(`
    DROP TABLE interface_instance_exclusions, interface_binding_sources;
    ALTER TABLE interface_bindings ADD CONSTRAINT uq_interface_binding_env_leg UNIQUE (tenant_id, interface_leg_id, environment);
    ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_source;
    ALTER TABLE interface_bindings ADD CONSTRAINT old_source FOREIGN KEY (source_instance_id) REFERENCES app_instances(id) ON DELETE CASCADE;
    DROP TRIGGER IF EXISTS interface_bindings_legacy_environment ON interface_bindings;
    DROP TRIGGER interface_bindings_legacy_status ON interface_bindings;
    DROP TRIGGER interface_bindings_private ON interface_bindings;
    ALTER TABLE interface_connection_links DROP COLUMN private_binding, DROP COLUMN shared_config_id,
      ALTER COLUMN interface_binding_id SET NOT NULL;
    ALTER TABLE interface_bindings DROP COLUMN shared_config_id, DROP COLUMN shared_leg_id, DROP COLUMN is_private,
      DROP COLUMN interface_instance_id, ALTER COLUMN status SET NOT NULL;
    ALTER TABLE interface_legs DROP COLUMN shared_leg_id, ALTER COLUMN trigger_type SET NOT NULL,
      ALTER COLUMN integration_pattern SET NOT NULL, ALTER COLUMN data_format SET NOT NULL;
    DROP TABLE interface_instance_companies, interface_instances, interface_shared_configs, interface_shared_legs`);
  const a = await seed(runner, { legacy: true });
  const b = await seed(runner, { legacy: true });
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

  // Straight from the earlier version: the cutover keeps every identity, then requires the parent.
  // Replaying either migration afterwards brings back neither the trigger nor the former key.
  const cutoverLines = await replay(runner, cutover);
  assert.deepEqual([...logged(cutoverLines, a.tenantId), ...logged(cutoverLines, b.tenantId)], []);
  for (const step of [null, migration, cutover]) {
    if (step) await replay(runner, step);
    assert.deepEqual(await schema(runner), FINAL);
    assert.deepEqual(await identities(runner, a), reconciled);
    assert.deepEqual(await identities(runner, b), other);
    assert.deepEqual(await snapshot(runner, a), transition);
  }
  await assert.rejects(() => cutover.down(), /cannot be made optional/);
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

/**
 * A database left at the first migration, with rows the cutover must repair: unassigned bindings in an
 * attachment with two parents, a cell already held in the oldest, empty parents, keys still NOT VALID,
 * and bindings that can have no parent (a deleted tenant, an interface of another tenant).
 */
async function testCutover(runner: QueryRunner) {
  await runner.query(`ALTER TABLE interface_bindings ALTER COLUMN interface_instance_id DROP NOT NULL,
    ADD CONSTRAINT uq_interface_binding_env_leg UNIQUE (tenant_id, interface_leg_id, environment)`);
  await replay(runner);
  assert.deepEqual(await schema(runner), {
    required: false, compatibility_function: true, compatibility_trigger: true, former_key: true, cell_key: true,
  });
  const b = await seed(runner);
  const a = await seed(runner, { legacy: true });
  const gone = await seed(runner, { legacy: true });
  await runner.query('DELETE FROM tenants WHERE id = $1', [gone.tenantId]);

  await setTenant(runner, a.tenantId);
  const one = (sql: string, ...args: unknown[]) => insert(runner, sql, [a.tenantId, ...args]);
  const parent = (interfaceId: string, environment: string, createdAt: string, name: string | null = null) => one(
    `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle, name, created_at)
      VALUES ($1,$2,$3,'active',$5,$4)`, interfaceId, environment, createdAt, name);
  const oldest = await parent(a.via, 'prod', '2020-01-01');
  const newer = await parent(a.via, 'prod', '2021-01-01');
  const technical = await parent(a.via, 'qa', '2020-01-01');
  const named = await parent(a.via, 'test', '2020-01-01', 'Night run');
  const restricted = await parent(a.direct, 'dev', '2020-01-01');
  const company = await one("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1,'Site','FR','Quimper')");
  await runner.query('INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1,$2,$3)',
    [a.tenantId, restricted, company]);
  // Without the former key one attachment can use a leg twice, so the oldest cell can be taken.
  await runner.query('ALTER TABLE interface_bindings DROP CONSTRAINT uq_interface_binding_env_leg');
  const extract = (instance: string | null, createdAt: string) => one(`INSERT INTO interface_bindings (tenant_id, interface_id,
    interface_leg_id, environment, source_instance_id, target_instance_id, interface_instance_id, created_at)
    VALUES ($1,$2,$3,'prod',$4,$5,$6,$7)`, a.via, a.extract, a.sourceDeployment, a.hubDeployment, instance, createdAt);
  const held = await extract(oldest, '2001-01-01');
  await runner.query("UPDATE interface_bindings SET created_at = '2003-01-01' WHERE tenant_id = $1 AND id = $2", [a.tenantId, a.first]);
  const third = await extract(null, '2004-01-01');
  // Keys kept NOT VALID by the first migration: one names an interface of B, one a deployment of B.
  await runner.query(`ALTER TABLE interface_bindings DROP CONSTRAINT fk_interface_bindings_interface,
    DROP CONSTRAINT fk_interface_bindings_leg, DROP CONSTRAINT fk_interface_bindings_source`);
  const foreign = await one(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment,
    source_instance_id, target_instance_id) VALUES ($1,$2,$3,'prod',$4,$5)`, b.via, b.extract, a.sourceDeployment, a.hubDeployment);
  await runner.query(PRIVATE_LINK, [a.tenantId, foreign, a.network]);
  const isolated = await one(`INSERT INTO connections (tenant_id, name, topology, risk_mode)
    VALUES ($1,'Only orphan','server_to_server','derived')`);
  await runner.query(PRIVATE_LINK, [a.tenantId, foreign, isolated]);
  await runner.query("UPDATE connections SET risk_mode = 'derived' WHERE tenant_id = $1 AND id = $2", [a.tenantId, a.network]);
  // A row inserted by this transaction is checked again on any update: keep the orphan on a placed binding.
  await runner.query('UPDATE interface_bindings SET source_instance_id = $3 WHERE tenant_id = $1 AND id = $2',
    [a.tenantId, held, b.sourceDeployment]);
  await runner.query(`ALTER TABLE interface_bindings
    ADD CONSTRAINT fk_interface_bindings_interface FOREIGN KEY (tenant_id, interface_id)
      REFERENCES interfaces (tenant_id, id) ON DELETE CASCADE NOT VALID,
    ADD CONSTRAINT fk_interface_bindings_leg FOREIGN KEY (tenant_id, interface_leg_id, interface_id)
      REFERENCES interface_legs (tenant_id, id, interface_id) ON DELETE CASCADE NOT VALID,
    ADD CONSTRAINT fk_interface_bindings_source FOREIGN KEY (tenant_id, source_instance_id)
      REFERENCES app_instances (tenant_id, id) ON DELETE CASCADE NOT VALID`);

  const audit = async () => {
    const counts = [];
    for (const w of [a, b, gone]) {
      await setTenant(runner, w.tenantId);
      counts.push((await runner.query('SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1', [w.tenantId]))[0].n);
    }
    return counts;
  };
  const before = { audit: await audit(), b: await identities(runner, b), a: await snapshot(runner, a) };
  const lines = await replay(runner, cutover);
  assert.deepEqual(logged(lines, gone.tenantId), ['removed {"missing_tenant":3,"missing_interface":0,"network_links":2,"manual_risk":0}']);
  assert.deepEqual(logged(lines, a.tenantId), [
    'removed {"missing_tenant":0,"missing_interface":1,"network_links":2,"manual_risk":1}',
    '{"joined_oldest":1,"joined_later":1,"parents_created":1,"empty_parents_removed":1,"empty_parents_kept":2}',
    'fk_interface_bindings_source NOT VALID, retained 1 orphan reference(s)',
  ]);
  assert.deepEqual(logged(lines, b.tenantId), []);
  assert.deepEqual(await schema(runner), FINAL);
  assert.deepEqual(await runner.query(`SELECT conname, convalidated FROM pg_constraint WHERE conrelid = 'interface_bindings'::regclass
    AND conname = ANY($1) ORDER BY conname`, [['fk_interface_bindings_interface', 'fk_interface_bindings_leg', 'fk_interface_bindings_source']]), [
    { conname: 'fk_interface_bindings_interface', convalidated: true },
    { conname: 'fk_interface_bindings_leg', convalidated: true },
    { conname: 'fk_interface_bindings_source', convalidated: false },
  ]);

  // The healthy bindings stay as they were, each in its parent. The orphan never joins B's interface.
  const after = await snapshot(runner, a);
  assert.deepEqual(await runner.query(`SELECT risk_mode FROM connections
    WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id = $3`, [a.tenantId, [a.network, isolated], isolated]),
  [{ risk_mode: 'derived' }, { risk_mode: 'manual' }]);
  assert.deepEqual(after, { ...before.a, bindings: before.a.bindings.filter((row: { id: string }) => row.id !== foreign),
    links: before.a.links.filter((row: { interface_binding_id: string }) => row.interface_binding_id !== foreign) });
  const parentOf = new Map((await runner.query('SELECT id, interface_instance_id FROM interface_bindings WHERE tenant_id = $1',
    [a.tenantId])).map((row: { id: string; interface_instance_id: string }) => [row.id, row.interface_instance_id]));
  assert.equal(parentOf.get(a.last), oldest);
  assert.equal(parentOf.get(held), oldest);
  assert.equal(parentOf.get(a.first), newer);
  const created = parentOf.get(third) as string;
  assert.ok(![oldest, newer].includes(created));
  assert.deepEqual(await runner.query(`SELECT interface_id, environment, name, lifecycle FROM interface_instances
    WHERE tenant_id = $1 AND id = $2`, [a.tenantId, created]), [{ interface_id: a.via, environment: 'prod', name: null, lifecycle: 'old_lifecycle' }]);
  const parents = (await runner.query('SELECT id FROM interface_instances WHERE tenant_id = $1', [a.tenantId])).map((row: { id: string }) => row.id);
  assert.ok(!parents.includes(technical));
  assert.ok(parents.includes(named) && parents.includes(restricted));
  assert.deepEqual(await identities(runner, b), before.b);
  await setTenant(runner, gone.tenantId);
  const left = await runner.query(`SELECT (SELECT count(*)::int FROM interface_bindings WHERE tenant_id = $1) AS bindings,
    (SELECT count(*)::int FROM interface_connection_links WHERE tenant_id = $1) AS links,
    (SELECT count(*)::int FROM interfaces WHERE tenant_id = $1) AS interfaces`, [gone.tenantId]);
  assert.deepEqual(left, [{ bindings: 0, links: 0, interfaces: 3 }]);
  assert.deepEqual(await audit(), before.audit, 'the cutover writes and removes no history');

  const settled = await identities(runner, a);
  for (const step of [migration, cutover]) {
    const again = await replay(runner, step);
    assert.deepEqual(await schema(runner), FINAL);
    assert.deepEqual(await identities(runner, a), settled);
    if (step === cutover) assert.deepEqual(logged(again, a.tenantId), ['fk_interface_bindings_source NOT VALID, retained 1 orphan reference(s)']);
  }
  await setTenant(runner, a.tenantId);
  await reject(runner, `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment,
    source_instance_id, target_instance_id) VALUES ($1,$2,$3,'prod',$4,$5)`,
  [a.tenantId, a.via, a.transform, a.hubDeployment, a.hubDeployment], '23502');
}

async function repeatedLegs(runner: QueryRunner) {
  await runner.query('ALTER TABLE interface_bindings ALTER COLUMN interface_instance_id DROP NOT NULL');
  const worlds: World[] = [];
  for (const existing of [0, 1, 2]) {
    const w = await seed(runner, { legacy: true });
    worlds.push(w);
    await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      SELECT $1, $2, 'prod', 'active' FROM generate_series(1, $3::int)`, [w.tenantId, w.via, existing]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, environment, interface_leg_id,
        source_instance_id, target_instance_id)
      SELECT tenant_id, interface_id, environment, interface_leg_id, source_instance_id, target_instance_id
        FROM interface_bindings CROSS JOIN generate_series(1, 2)
       WHERE tenant_id = $1 AND interface_id = $2`, [w.tenantId, w.via]);
  }
  await replay(runner, cutover);
  for (const w of worlds) {
    await setTenant(runner, w.tenantId);
    const paths = await runner.query(`SELECT count(DISTINCT interface_leg_id)::int AS legs FROM interface_bindings
      WHERE tenant_id = $1 AND interface_id = $2 GROUP BY interface_instance_id`, [w.tenantId, w.via]);
    assert.deepEqual(paths, [{ legs: 2 }, { legs: 2 }, { legs: 2 }]);
  }
}

async function testExchange(runner: QueryRunner) {
  const opening = new InterfaceExchange1856690000000();
  const worlds = [await seed(runner), await seed(runner)];
  const before = [];
  for (const w of worlds) before.push(await snapshot(runner, w));
  await runner.query('SAVEPOINT before_opening');
  // Simulate an interrupted transaction after the schema change.
  await replay(runner, opening);
  await assert.rejects(runner.query('SELECT 1 / 0'), { code: '22012' });
  await runner.query('ROLLBACK TO SAVEPOINT before_opening');
  assert.deepEqual(await schema(runner), FINAL);
  for (let i = 0; i < 2; i++) {
    await replay(runner, opening);
    assert.deepEqual(await schema(runner), { ...FINAL, cell_key: false });
    for (const [index, w] of worlds.entries()) {
      assert.deepEqual(await snapshot(runner, w), before[index]);
      const rows = await runner.query(`SELECT id FROM interface_bindings
        WHERE tenant_id=$1 AND id=$2`, [worlds[1-index].tenantId, worlds[1-index].first]);
      assert.deepEqual(rows, []);
    }
  }
  for (const w of worlds) {
    await setTenant(runner, w.tenantId);
    await initializeInterfaceRoutes(runner.manager, w.tenantId, [w.via]);
    const ends = async () => runner.query(`SELECT source_application_id, target_application_id FROM interface_legs
      WHERE tenant_id=$1 AND interface_id=$2 AND leg_type IN ('extract','load') ORDER BY order_index`, [w.tenantId, w.via]);
    const expected = await ends();
    assert.equal(expected[0].source_application_id, w.source);
    assert.equal(expected[1].target_application_id, w.target);
    await runner.query('UPDATE interfaces SET source_application_id=NULL, target_application_id=NULL WHERE tenant_id=$1 AND id=$2',
      [w.tenantId, w.via]);
    assert.deepEqual(await ends(), expected, 'a mixed summary must not erase the old local endpoints');
  }
  await assert.rejects(opening.down(), /Reconcile/);
}

async function main() {
  const spec = 'interface-instances-migration';
  assertThrowawayDatabase(spec);
  await dataSource.initialize();
  await assertThrowawayConnection(dataSource, spec);
  const runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  try {
    // A previous spec may already have populated parallel paths or shared cells.
    await runner.query('DROP TABLE interface_message_links');
    await runner.query('TRUNCATE interface_job_messages, interface_binding_jobs, interface_jobs, interface_instance_exclusions, interface_mapping_fields, interface_binding_sources, interface_connection_links, interface_bindings, interface_mapping_rules, interface_leg_contributions, interface_delivery_steps, interface_legs');
    await restoreSharedDefinitions(runner);
    await testUpgrade(runner);
    await orphanedRestrictionsAndMappings(runner);
    await testCutover(runner);
    await repeatedLegs(runner);
    await testExchange(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('interface-instances-migration: ok');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
