// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { Application } from '../application.entity';
import { ApplicationsOwnersService } from '../services/applications-owners.service';
import { ApplicationsLifecycleService } from '../services/applications-lifecycle.service';
import { ApplicationsCrudService } from '../services/applications-crud.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';

/**
 * The companies and departments of an application, written by `ApplicationsOwnersService` alone
 * (`PUT :id/companies-and-departments` and the two former routes), in rolled-back transactions:
 * - by difference: the rows kept keep their id and date;
 * - a department of a company not chosen is refused (`APPLICATION_DEPARTMENT_OUTSIDE_COMPANIES`);
 * - the whole group holds one row per company; turned off, the companies of the body stay;
 * - a disabled company already chosen stays accepted, a new one is refused;
 * - the former departments route adds the missing companies, the former companies route takes the
 *   departments of a company removed with it;
 * - a new version copies the whole group, the companies and the departments through the same writer
 *   (departments copied alone bring their companies, disabled ones are carried), and so does a copy;
 * - an application is used by the whole group (every creation) or by one company at least: a body
 *   that leaves it none is refused (`APPLICATION_COMPANY_REQUIRED`), whatever the route;
 * - the application's read gives the whole group, the companies and each department with its company;
 * - each set that changed leaves one audit row, in the History's form (the sorted ids).
 */

type Seed = {
  tenant: string;
  app: string;
  north: string;
  south: string;
  east: string;
  sales: string;
  finance: string;
  plant: string;
};

type Logged = { table: string; before: unknown; after: unknown; source?: string };

async function withSeed(fn: (runner: QueryRunner, seed: Seed, svc: ApplicationsOwnersService, logged: Logged[]) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenant = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Audience', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenant, `audience-${tenant.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
    const id = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
    const company = (name: string) => id(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Quimper') RETURNING id`, [tenant, name]);
    const department = (companyId: string, name: string) => id(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, $3) RETURNING id`, [tenant, companyId, name]);
    const north = await company('North');
    const south = await company('South');
    const east = await company('East');
    const seed: Seed = {
      tenant,
      app: await id(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Audience app') RETURNING id`, [tenant]),
      north,
      south,
      east,
      sales: await department(north, 'Sales'),
      finance: await department(north, 'Finance'),
      plant: await department(south, 'Plant'),
    };
    const logged: Logged[] = [];
    const audit = { log: async (entry: Logged) => { logged.push(entry); } } as any;
    const svc = new ApplicationsOwnersService(runner.manager.getRepository(Application), audit);
    await fn(runner, seed, svc, logged);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function rows(runner: QueryRunner, table: 'application_companies' | 'application_departments', seed: Seed) {
  const column = table === 'application_companies' ? 'company_id' : 'department_id';
  const found: Array<{ id: string; target: string; created_at: Date }> = await runner.query(
    `SELECT id::text AS id, ${column}::text AS target, created_at FROM ${table} WHERE tenant_id = $1 AND application_id = $2 ORDER BY ${column}`,
    [seed.tenant, seed.app],
  );
  return found;
}

const targets = async (runner: QueryRunner, table: 'application_companies' | 'application_departments', seed: Seed) =>
  (await rows(runner, table, seed)).map((row) => row.target).sort();

async function refusedWith(run: () => Promise<unknown>, code: string) {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof BadRequestException, `a 400, got ${(error as Error)?.message}`);
    assert.equal((error.getResponse() as { code?: string }).code, code);
    return true;
  });
}

async function testWritesByDifference() {
  await withSeed(async (runner, seed, svc, logged) => {
    const manager = runner.manager;
    const first = await svc.replaceCompaniesAndDepartments(seed.app, { all_companies: false, company_ids: [seed.north, seed.south], department_ids: [seed.sales] }, null, { manager });
    assert.equal(first.all_companies, false);
    assert.deepEqual(first.departments.map((row) => [row.department_id, row.company_id]), [[seed.sales, seed.north]], 'each department with its company');
    const keptCompany = (await rows(runner, 'application_companies', seed)).find((row) => row.target === seed.north)!;
    const keptDepartment = (await rows(runner, 'application_departments', seed)).find((row) => row.target === seed.sales)!;

    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north.toUpperCase(), seed.east], department_ids: [seed.sales, seed.finance] }, null, { manager });
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.north, seed.east].sort());
    assert.deepEqual(await targets(runner, 'application_departments', seed), [seed.sales, seed.finance].sort());
    const north = (await rows(runner, 'application_companies', seed)).find((row) => row.target === seed.north)!;
    const sales = (await rows(runner, 'application_departments', seed)).find((row) => row.target === seed.sales)!;
    assert.deepEqual([north.id, north.created_at.toISOString()], [keptCompany.id, keptCompany.created_at.toISOString()], 'a company kept keeps its row');
    assert.deepEqual([sales.id, sales.created_at.toISOString()], [keptDepartment.id, keptDepartment.created_at.toISOString()], 'a department kept keeps its row');

    const companySets = logged.filter((entry) => entry.table === 'application_companies');
    assert.deepEqual(companySets.at(-1), {
      table: 'application_companies', recordId: seed.app, action: 'update', userId: null,
      before: [seed.north, seed.south].sort(), after: [seed.north, seed.east].sort(),
    });
    // The same body again writes and logs nothing.
    const before = logged.length;
    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north, seed.east], department_ids: [seed.finance, seed.sales] }, null, { manager });
    assert.equal(logged.length, before);
  });
}

async function testRefusesADepartmentOutsideTheCompanies() {
  await withSeed(async (runner, seed, svc) => {
    await refusedWith(
      () => svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north], department_ids: [seed.sales, seed.plant] }, null, { manager: runner.manager }),
      'APPLICATION_DEPARTMENT_OUTSIDE_COMPANIES',
    );
    await refusedWith(
      () => svc.replaceCompaniesAndDepartments(seed.app, { company_ids: 'north' }, null, { manager: runner.manager }),
      'APPLICATION_AUDIENCE_INVALID',
    );
    await refusedWith(
      () => svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [randomUUID()] }, null, { manager: runner.manager }),
      'APPLICATION_COMPANY_NOT_FOUND',
    );
  });
}

async function testTheWholeGroup() {
  await withSeed(async (runner, seed, svc, logged) => {
    const manager = runner.manager;
    const all = await svc.replaceCompaniesAndDepartments(seed.app, { all_companies: true, company_ids: [seed.north], department_ids: [seed.plant] }, null, { manager });
    assert.equal(all.all_companies, true);
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.north, seed.south, seed.east].sort(), 'one row per company of the tenant');
    assert.deepEqual(await targets(runner, 'application_departments', seed), [seed.plant]);
    const flag = logged.find((entry) => entry.table === 'applications');
    assert.deepEqual([(flag?.before as any)?.all_companies, (flag?.after as any)?.all_companies], [false, true], 'the flag change is in the History');

    const off = await svc.replaceCompaniesAndDepartments(seed.app, { all_companies: false, company_ids: [seed.south, seed.east], department_ids: [seed.plant] }, null, { manager });
    assert.equal(off.all_companies, false);
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.south, seed.east].sort(), 'turned off, the companies of the body stay');
  });
}

async function testDisabledCompanies() {
  await withSeed(async (runner, seed, svc) => {
    const manager = runner.manager;
    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north] }, null, { manager });
    await runner.query(`UPDATE companies SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [seed.tenant, [seed.north, seed.south]]);
    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north, seed.east] }, null, { manager });
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.north, seed.east].sort(), 'a disabled company already chosen stays');
    await refusedWith(
      () => svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north, seed.south] }, null, { manager }),
      'APPLICATION_COMPANY_INACTIVE',
    );
    // A copy carries its source's disabled companies (`held`).
    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.south] }, null, { manager, held: { companyIds: [seed.south], departmentIds: [] } });
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.south]);
  });
}

async function testTheFormerRoutesKeepTheRule() {
  await withSeed(async (runner, seed, svc, logged) => {
    const manager = runner.manager;
    // An open page on the former screen posts departments alone: their companies join.
    const departments = await svc.bulkReplaceDepartments(seed.app, [seed.sales, seed.plant], null, { manager });
    assert.deepEqual(departments.map((row) => row.department_id).sort(), [seed.sales, seed.plant].sort());
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.north, seed.south].sort());
    assert.ok(logged.some((entry) => entry.table === 'application_companies'), 'the companies added are in the History');

    // Then the companies alone, without South: Plant goes with it, Sales stays.
    await svc.bulkReplaceCompanies(seed.app, [seed.north, seed.east], null, { manager });
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.north, seed.east].sort());
    assert.deepEqual(await targets(runner, 'application_departments', seed), [seed.sales]);

    // The whole group, then a former companies list that leaves one out: the group is turned off.
    await svc.replaceCompaniesAndDepartments(seed.app, { all_companies: true, department_ids: [seed.sales] }, null, { manager });
    await svc.bulkReplaceCompanies(seed.app, [seed.north, seed.south, seed.east], null, { manager });
    const [{ all_companies: kept }] = await runner.query(`SELECT all_companies FROM applications WHERE id = $1`, [seed.app]);
    assert.equal(kept, true, 'the same set keeps the whole group');
    await svc.bulkReplaceCompanies(seed.app, [seed.north], null, { manager });
    const [{ all_companies: dropped }] = await runner.query(`SELECT all_companies FROM applications WHERE id = $1`, [seed.app]);
    assert.equal(dropped, false);
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.north]);
  });
}

async function testNeverWithoutACompany() {
  await withSeed(async (runner, seed, svc, logged) => {
    const manager = runner.manager;
    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north], department_ids: [seed.sales] }, null, { manager });
    const before = logged.length;
    for (const body of [{ company_ids: [] }, { all_companies: false }, { all_companies: false, company_ids: [], department_ids: [] }]) {
      await refusedWith(() => svc.replaceCompaniesAndDepartments(seed.app, body, null, { manager }), 'APPLICATION_COMPANY_REQUIRED');
    }
    await refusedWith(() => svc.bulkReplaceCompanies(seed.app, [], null, { manager }), 'APPLICATION_COMPANY_REQUIRED');
    await svc.replaceCompaniesAndDepartments(seed.app, { all_companies: true }, null, { manager });
    await refusedWith(() => svc.replaceCompaniesAndDepartments(seed.app, { all_companies: false }, null, { manager }), 'APPLICATION_COMPANY_REQUIRED');
    const [{ all_companies }] = await runner.query(`SELECT all_companies FROM applications WHERE id = $1`, [seed.app]);
    assert.equal(all_companies, true, 'the refusal leaves the whole group');
    assert.ok(logged.length > before);
    // A department unticked never empties the companies.
    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north], department_ids: [seed.sales] }, null, { manager });
    await svc.bulkReplaceDepartments(seed.app, [], null, { manager });
    assert.deepEqual(await targets(runner, 'application_companies', seed), [seed.north]);
  });
}

async function testTheNewVersionAndTheCopy() {
  await withSeed(async (runner, seed, svc) => {
    const manager = runner.manager;
    const audit = { log: async () => undefined } as any;
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const lifecycle = new ApplicationsLifecycleService(manager.getRepository(Application), audit, null as any, settings);
    const crud = new ApplicationsCrudService(manager.getRepository(Application), audit, null as any, settings, null as any);
    await svc.replaceCompaniesAndDepartments(seed.app, { all_companies: true, department_ids: [seed.sales] }, null, { manager });
    await runner.query(`UPDATE companies SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [seed.tenant, seed.east]);
    await runner.query(`UPDATE departments SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [seed.tenant, seed.sales]);
    const audience = async (appId: string) => {
      const [{ all_companies }] = await runner.query(`SELECT all_companies FROM applications WHERE id = $1`, [appId]);
      return { all: all_companies, ...{ companies: await targets(runner, 'application_companies', { ...seed, app: appId }), departments: await targets(runner, 'application_departments', { ...seed, app: appId }) } };
    };

    const version = await lifecycle.createVersion(seed.app, { name: 'Audience app 2' } as any, null, { manager });
    assert.deepEqual(await audience(version.id), { all: true, companies: [seed.north, seed.south, seed.east].sort(), departments: [seed.sales] }, 'the whole audience, disabled rows carried');

    // The application's read gives the whole group, the companies and each department with its company.
    const read = await crud.get(version.id, { manager });
    assert.equal(read.all_companies, true);
    assert.deepEqual((read.companies as any[]).map((row) => row.company_id).sort(), [seed.north, seed.south, seed.east].sort());
    assert.deepEqual((read.departments as any[]).map((row) => [row.department_id, row.company_id]), [[seed.sales, seed.north]]);

    const departmentsOnly = await lifecycle.createVersion(seed.app, { name: 'Audience app 3', copyCompanies: false } as any, null, { manager });
    assert.deepEqual(await audience(departmentsOnly.id), { all: false, companies: [seed.north], departments: [seed.sales] }, 'the departments bring their company');

    const nothing = await lifecycle.createVersion(seed.app, { name: 'Audience app 4', copyCompanies: false, copyDepartments: false } as any, null, { manager });
    const everyCompany = [seed.north, seed.south, seed.east].sort();
    assert.deepEqual(await audience(nothing.id), { all: true, companies: everyCompany, departments: [] }, 'nothing copied: the whole group, as a new application');
    const created = await crud.create({ name: 'Audience app 5' } as any, null, { manager });
    assert.deepEqual(await audience(created.id), { all: true, companies: everyCompany, departments: [] }, 'a new application: the whole group');

    const copy = await crud.copyApplication(seed.app, '', null, { manager });
    assert.deepEqual(await audience(copy.id), { all: true, companies: everyCompany, departments: [seed.sales] }, 'a copy carries the audience, disabled rows too');
    await svc.replaceCompaniesAndDepartments(seed.app, { company_ids: [seed.north], department_ids: [seed.sales] }, null, { manager });
    const second = await crud.copyApplication(seed.app, 'Audience copy 2', null, { manager });
    assert.deepEqual(await audience(second.id), { all: false, companies: [seed.north], departments: [seed.sales] });
    // A source from before the rule, without a company: its copy and its new version are of the whole group.
    await runner.query(`DELETE FROM application_departments WHERE application_id = $1`, [seed.app]);
    await runner.query(`DELETE FROM application_companies WHERE application_id = $1`, [seed.app]);
    const third = await crud.copyApplication(seed.app, 'Audience copy 3', null, { manager });
    assert.deepEqual(await audience(third.id), { all: true, companies: everyCompany, departments: [] });
    const fourth = await lifecycle.createVersion(seed.app, { name: 'Audience app 6' } as any, null, { manager });
    assert.deepEqual(await audience(fourth.id), { all: true, companies: everyCompany, departments: [] });
  });
}

async function main() {
  await dataSource.initialize();
  try {
    await testWritesByDifference();
    await testRefusesADepartmentOutsideTheCompanies();
    await testTheWholeGroup();
    await testDisabledCompanies();
    await testTheFormerRoutesKeepTheRule();
    await testNeverWithoutACompany();
    await testTheNewVersionAndTheCopy();
    console.log('application-audience: ok');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
