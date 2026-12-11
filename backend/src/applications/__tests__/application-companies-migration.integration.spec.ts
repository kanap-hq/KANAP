// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { ApplicationCompaniesAndDepartments1856550000000 } from '../../migrations/1856550000000-application-companies-and-departments';

/**
 * Migration 1856550000000, in a rolled-back transaction: the company of each chosen department
 * joins the application's companies, once (rerun, it adds nothing and logs nothing); the column
 * "whole group" and its trigger: a new company joins the applications of its own tenant that are
 * used by the whole group, never another tenant's.
 */

async function seedTenant(runner: QueryRunner, label: string): Promise<string> {
  const tenant = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenant, `appco-${tenant.slice(0, 8)}`, label],
  );
  return tenant;
}

async function inTenant(runner: QueryRunner, tenant: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
}

async function id(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return String((await runner.query(sql, params))[0].id);
}

const company = (runner: QueryRunner, tenant: string, name: string) =>
  id(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenant, name]);
const application = (runner: QueryRunner, tenant: string, name: string, allCompanies = false) =>
  id(runner, `INSERT INTO applications (tenant_id, name, all_companies) VALUES ($1, $2, $3) RETURNING id`, [tenant, name, allCompanies]);

async function companiesOf(runner: QueryRunner, tenant: string, app: string): Promise<string[]> {
  await inTenant(runner, tenant);
  const rows: Array<{ company_id: string }> = await runner.query(
    `SELECT company_id::text AS company_id FROM application_companies WHERE tenant_id = $1 AND application_id = $2 ORDER BY company_id`,
    [tenant, app],
  );
  return rows.map((row) => row.company_id);
}

async function run(runner: QueryRunner): Promise<string[]> {
  const logged: string[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => { logged.push(args.join(' ')); };
  try {
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    await new ApplicationCompaniesAndDepartments1856550000000().up(runner);
  } finally {
    console.log = log;
  }
  return logged.filter((line) => line.includes('ApplicationCompaniesAndDepartments'));
}

async function testBackfillsTheCompaniesOfChosenDepartments() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenant = await seedTenant(runner, 'Backfill');
    await inTenant(runner, tenant);
    const north = await company(runner, tenant, 'North');
    const south = await company(runner, tenant, 'South');
    const kept = await company(runner, tenant, 'Kept whole');
    const sales = await id(runner, `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Sales') RETURNING id`, [tenant, north]);
    const finance = await id(runner, `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Finance') RETURNING id`, [tenant, north]);
    const plant = await id(runner, `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Plant') RETURNING id`, [tenant, south]);
    const app = await application(runner, tenant, 'Backfilled');
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)`, [tenant, app, south, kept]);
    await runner.query(
      `INSERT INTO application_departments (tenant_id, application_id, department_id) VALUES ($1, $2, $3), ($1, $2, $4), ($1, $2, $5)`,
      [tenant, app, sales, finance, plant],
    );

    const logged = await run(runner);
    assert.deepEqual(await companiesOf(runner, tenant, app), [north, south, kept].sort(), 'North joins once, South and the whole company stay');
    assert.ok(logged.some((line) => /[1-9]\d* company link\(s\) added from the chosen departments/.test(line)), logged.join('\n'));
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM application_departments WHERE tenant_id = $1 AND application_id = $2`, [tenant, app]);
    assert.equal(n, 3, 'no department is removed');

    // Rerun: nothing to add, nothing logged.
    assert.deepEqual(await run(runner), []);
    assert.deepEqual(await companiesOf(runner, tenant, app), [north, south, kept].sort());
    const security = await runner.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE oid IN ('application_companies'::regclass, 'application_departments'::regclass, 'departments'::regclass) ORDER BY relname`,
    );
    for (const row of security) assert.ok(row.relrowsecurity && row.relforcerowsecurity, `${row.relname}: RLS back on and forced`);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function testANewCompanyJoinsTheWholeGroupOfItsTenantOnly() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await run(runner);
    const mine = await seedTenant(runner, 'Whole group');
    const other = await seedTenant(runner, 'Other group');
    await inTenant(runner, other);
    const otherFirst = await company(runner, other, 'Other first');
    const otherGroup = await application(runner, other, 'Other intranet', true);
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [other, otherGroup, otherFirst]);

    await inTenant(runner, mine);
    const first = await company(runner, mine, 'First');
    const group = await application(runner, mine, 'Intranet', true);
    const chosen = await application(runner, mine, 'Chosen by hand');
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3), ($1, $4, $3)`, [mine, group, first, chosen]);
    const added = await company(runner, mine, 'Added later');

    assert.deepEqual(await companiesOf(runner, mine, group), [first, added].sort(), 'the new company joins the whole group');
    assert.deepEqual(await companiesOf(runner, mine, chosen), [first], 'an application chosen by hand stays as chosen');
    assert.deepEqual(await companiesOf(runner, other, otherGroup), [otherFirst], 'another tenant is never reached');
    // Without a tenant in the session, the policies hide every row: nothing leaks either way.
    await runner.query(`SELECT set_config('app.current_tenant', '', true)`);
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM application_companies WHERE company_id = $1`, [added]);
    assert.equal(n, 0);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function main() {
  await dataSource.initialize();
  try {
    await testBackfillsTheCompaniesOfChosenDepartments();
    await testANewCompanyJoinsTheWholeGroupOfItsTenantOnly();
    console.log('application-companies-migration: ok');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
