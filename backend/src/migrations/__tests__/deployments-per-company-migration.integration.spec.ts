// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { DeploymentsPerCompany1856580000000 } from '../1856580000000-deployments-per-company';

/**
 * Migration 1856580000000, in a rolled-back transaction: replayed on a database where each
 * application has one deployment per environment, it passes (both keys `''`), and again; then two
 * productions of different companies pass, two of the same companies without a name are refused,
 * with two names accepted; the trigger keeps the companies' key (an md5 of the sorted ids, on insert,
 * update and delete); a name beyond its bound is refused; a company a deployment names
 * cannot leave the application; a deployment's companies go with it; nothing leaves the tenant.
 */

const migration = new DeploymentsPerCompany1856580000000();

async function seedTenant(runner: QueryRunner, label: string): Promise<string> {
  const tenant = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenant, `depco-${tenant.slice(0, 8)}`, label],
  );
  return tenant;
}

/** The key the trigger stores for a set of companies: the md5 of the sorted ids joined by `,`, `''` for none. */
const setKey = (ids: string[]) => (ids.length === 0 ? '' : createHash('md5').update([...ids].sort().join(',')).digest('hex'));

const inTenant = (runner: QueryRunner, tenant: string) => runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
const id = async (runner: QueryRunner, sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);

/** Runs `sql` under a savepoint and returns the PostgreSQL error code it fails with, or null. */
async function failure(runner: QueryRunner, sql: string, params: unknown[] = []): Promise<string | null> {
  await runner.query('SAVEPOINT spec_try');
  try {
    await runner.query(sql, params);
    await runner.query('SET CONSTRAINTS ALL IMMEDIATE');
    await runner.query('SET CONSTRAINTS ALL DEFERRED');
    await runner.query('RELEASE SAVEPOINT spec_try');
    return null;
  } catch (error: any) {
    await runner.query('ROLLBACK TO SAVEPOINT spec_try');
    return String(error?.code ?? error?.driverError?.code ?? error?.message);
  }
}

async function quietly(fn: () => Promise<void>) {
  const log = console.log;
  console.log = () => undefined;
  try {
    await fn();
  } finally {
    console.log = log;
  }
}

async function withRollback(fn: (runner: QueryRunner) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await fn(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

type World = { tenant: string; app: string; A: string; B: string };

async function seedWorld(runner: QueryRunner, label: string): Promise<World> {
  const tenant = await seedTenant(runner, label);
  await inTenant(runner, tenant);
  const company = (name: string) => id(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Quimper') RETURNING id`, [tenant, name]);
  const A = await company('A');
  const B = await company('B');
  const app = await id(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenant, `App ${label}`]);
  await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)`, [tenant, app, A, B]);
  return { tenant, app, A, B };
}

const deployment = (runner: QueryRunner, w: World, environment: string, name: string | null = null) =>
  id(runner, `INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id`, [w.tenant, w.app, environment, name]);
const serve = (runner: QueryRunner, w: World, instance: string, companies: string[]) =>
  runner.query(
    `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) SELECT $1, $2, $3, unnest($4::uuid[])`,
    [w.tenant, w.app, instance, companies],
  );

async function testReplayOnAPopulatedDatabase() {
  await withRollback(async (runner) => {
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await quietly(() => migration.down(runner));
    const tenant = await seedTenant(runner, 'Replay');
    await inTenant(runner, tenant);
    const app = await id(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, 'Replayed') RETURNING id`, [tenant]);
    for (const environment of ['prod', 'qa', 'dev']) {
      await runner.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3)`, [tenant, app, environment]);
    }
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await quietly(() => migration.up(runner));
    await quietly(() => migration.up(runner));
    await inTenant(runner, tenant);
    const rows = await runner.query(`SELECT name, name_key, company_set_key FROM app_instances WHERE tenant_id = $1 AND application_id = $2`, [tenant, app]);
    assert.equal(rows.length, 3);
    for (const row of rows) assert.deepEqual(row, { name: null, name_key: '', company_set_key: '' });
    const [{ old }] = await runner.query(`SELECT count(*)::int AS old FROM pg_constraint WHERE conname = 'uq_app_instances_env'`);
    assert.equal(old, 0, 'the former key is gone');
    // The new key states the former rule on these rows.
    assert.equal(await failure(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod')`, [tenant, app]), '23505');
    const [security] = await runner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'app_instance_companies'::regclass`);
    assert.deepEqual(security, { relrowsecurity: true, relforcerowsecurity: true });
  });
}

async function testKeysAndTrigger() {
  await withRollback(async (runner) => {
    const w = await seedWorld(runner, 'Keys');
    const europe = await deployment(runner, w, 'prod');
    await serve(runner, w, europe, [w.B, w.A]);
    const [{ key }] = await runner.query(`SELECT company_set_key AS key FROM app_instances WHERE id = $1`, [europe]);
    assert.equal(key, setKey([w.A, w.B]), 'the trigger keeps the md5 of the sorted ids');

    // Two productions of different companies.
    const north = await deployment(runner, w, 'prod');
    await serve(runner, w, north, [w.A]);
    assert.equal(await failure(runner, 'SELECT 1'), null);
    // Two productions of the same companies without a name: refused; with two names: accepted.
    const twin = await deployment(runner, w, 'prod');
    assert.equal(await failure(runner, `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [w.tenant, w.app, twin, w.A]), '23505');
    await runner.query(`UPDATE app_instances SET name = '  Nord ' WHERE id = $1`, [north]);
    await serve(runner, w, twin, [w.A]);
    await runner.query(`UPDATE app_instances SET name = 'Sud' WHERE id = $1`, [twin]);
    assert.equal(await failure(runner, 'SELECT 1'), null);
    const [{ name_key }] = await runner.query(`SELECT name_key FROM app_instances WHERE id = $1`, [north]);
    assert.equal(name_key, 'nord');
    assert.equal(await failure(runner, `UPDATE app_instances SET name = repeat('n', 201) WHERE id = $1`, [north]), '23514', 'a name beyond 200 characters');
    assert.equal(await failure(runner, `UPDATE app_instances SET name = 'NORD' WHERE id = $1`, [twin]), '23505', 'names compare without case and spaces');

    // Deleting a company row moves the key; the last one leaves it empty (shared).
    await runner.query(`DELETE FROM app_instance_companies WHERE app_instance_id = $1 AND company_id = $2`, [europe, w.B]);
    assert.equal((await runner.query(`SELECT company_set_key AS key FROM app_instances WHERE id = $1`, [europe]))[0].key, setKey([w.A]));
    // An update of a company row moves the key too.
    await runner.query(`UPDATE app_instance_companies SET company_id = $2 WHERE app_instance_id = $1`, [europe, w.B]);
    assert.equal((await runner.query(`SELECT company_set_key AS key FROM app_instances WHERE id = $1`, [europe]))[0].key, setKey([w.B]));
    await runner.query(`UPDATE app_instance_companies SET company_id = $2 WHERE app_instance_id = $1`, [europe, w.A]);
    assert.equal(await failure(runner, 'SELECT 1'), null, 'A alone without a name: no other deployment holds it');
    await runner.query(`DELETE FROM app_instance_companies WHERE app_instance_id = $1`, [europe]);
    assert.equal((await runner.query(`SELECT company_set_key AS key FROM app_instances WHERE id = $1`, [europe]))[0].key, '');
  });
}

async function testCompanyKeysAndCascade() {
  await withRollback(async (runner) => {
    const w = await seedWorld(runner, 'Company key');
    const prod = await deployment(runner, w, 'prod');
    await serve(runner, w, prod, [w.A]);
    // A company the application does not hold, and the removal of a company a deployment names.
    const C = await id(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'C', 'FR', 'Quimper') RETURNING id`, [w.tenant]);
    assert.equal(await failure(runner, `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [w.tenant, w.app, prod, C]), '23503');
    assert.equal(await failure(runner, `DELETE FROM application_companies WHERE tenant_id = $1 AND application_id = $2 AND company_id = $3`, [w.tenant, w.app, w.A]), '23503');
    assert.equal(await failure(runner, `DELETE FROM application_companies WHERE tenant_id = $1 AND application_id = $2 AND company_id = $3`, [w.tenant, w.app, w.B]), null);
    // A deployment of another application cannot be named with this one.
    const other = await id(runner, `INSERT INTO applications (tenant_id, name) VALUES ($1, 'Other') RETURNING id`, [w.tenant]);
    const otherProd = await id(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [w.tenant, other]);
    assert.equal(await failure(runner, `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [w.tenant, w.app, otherProd, w.A]), '23503');
    // The deployment deleted, its companies go with it, and the company may leave.
    await runner.query(`DELETE FROM app_instances WHERE id = $1`, [prod]);
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM app_instance_companies WHERE tenant_id = $1`, [w.tenant]);
    assert.equal(n, 0);
    assert.equal(await failure(runner, `DELETE FROM application_companies WHERE tenant_id = $1 AND application_id = $2 AND company_id = $3`, [w.tenant, w.app, w.A]), null);
  });
}

async function testNothingLeavesTheTenant() {
  await withRollback(async (runner) => {
    const mine = await seedWorld(runner, 'Mine');
    const prod = await deployment(runner, mine, 'prod');
    await serve(runner, mine, prod, [mine.A]);
    const theirs = await seedWorld(runner, 'Theirs');
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM app_instance_companies`);
    assert.equal(n, 0, 'another tenant reads none of them');
    assert.equal(
      await failure(runner, `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [mine.tenant, mine.app, prod, mine.A]),
      '42501',
      'nor writes one for another tenant',
    );
    // The trigger runs under the writer's policies: another tenant's deployment keeps its key.
    await inTenant(runner, mine.tenant);
    const [{ key }] = await runner.query(`SELECT company_set_key AS key FROM app_instances WHERE id = $1`, [prod]);
    assert.equal(key, setKey([mine.A]));
    void theirs;
  });
}

/** down() logs what it deletes: the company rows of deployments (made shared) and their names. */
async function testDownCountsWhatItDrops() {
  await withRollback(async (runner) => {
    const w = await seedWorld(runner, 'Down');
    const prod = await deployment(runner, w, 'prod', 'Nord');
    await serve(runner, w, prod, [w.A, w.B]);
    // The deferred keys checked, as at a commit: a table with pending checks cannot be dropped.
    await runner.query('SET CONSTRAINTS ALL IMMEDIATE');
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    const lines: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => { lines.push(args.map(String).join(' ')); };
    try {
      await migration.down(runner);
    } finally {
      console.log = log;
    }
    const counted = lines.join('\n').match(/(\d+) deployment\(s\) lose their (\d+) company row\(s\) and become shared; (\d+) deployment name\(s\) dropped/);
    assert.ok(counted && Number(counted[1]) >= 1 && Number(counted[2]) >= 2 && Number(counted[3]) >= 1, `what goes is counted: ${lines.join(' | ')}`);
  });
}

async function main() {
  await dataSource.initialize();
  try {
    await testReplayOnAPopulatedDatabase();
    await testKeysAndTrigger();
    await testCompanyKeysAndCascade();
    await testNothingLeavesTheTenant();
    await testDownCountsWhatItDrops();
    console.log('deployments-per-company-migration: ok');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
