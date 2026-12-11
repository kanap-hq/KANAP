// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { buildDerivedUsersByApp, derivedTotalUsersSql } from '../services/derived-users';

/**
 * The two writings of the derived users (`buildDerivedUsersByApp` for the pages,
 * `derivedTotalUsersSql` for the list's filter) give the same totals, in `headcount` and `it_users`
 * modes, on every shape of an audience: a whole company, a company by its departments, both mixed,
 * the whole group, no company. In a rolled-back transaction.
 */

const YEAR = 2031;

async function testBothWritingsAgree() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenant = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Derived users', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenant, `derived-${tenant.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant]);
    const id = async (sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);
    const company = async (name: string, headcount: number, itUsers: number | null) => {
      const companyId = await id(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Morlaix') RETURNING id`, [tenant, name]);
      await runner.query(`INSERT INTO company_metrics (tenant_id, company_id, fiscal_year, headcount, it_users) VALUES ($1, $2, $3, $4, $5)`, [tenant, companyId, YEAR, headcount, itUsers]);
      return companyId;
    };
    const department = async (companyId: string, name: string, headcount: number) => {
      const departmentId = await id(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, $3) RETURNING id`, [tenant, companyId, name]);
      await runner.query(`INSERT INTO department_metrics (tenant_id, department_id, fiscal_year, headcount) VALUES ($1, $2, $3, $4)`, [tenant, departmentId, YEAR, headcount]);
      return departmentId;
    };
    const alpha = await company('Alpha', 100, 80);
    const beta = await company('Beta', 200, 150);
    const gamma = await company('Gamma', 50, null);
    const betaSales = await department(beta, 'Sales', 30);
    const betaPlant = await department(beta, 'Plant', 70);
    await department(alpha, 'Unused', 10);

    const application = async (name: string, allCompanies: boolean, companies: string[], departments: string[]) => {
      const appId = await id(`INSERT INTO applications (tenant_id, name, all_companies) VALUES ($1, $2, $3) RETURNING id`, [tenant, name, allCompanies]);
      for (const companyId of companies) {
        await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenant, appId, companyId]);
      }
      for (const departmentId of departments) {
        await runner.query(`INSERT INTO application_departments (tenant_id, application_id, department_id) VALUES ($1, $2, $3)`, [tenant, appId, departmentId]);
      }
      return appId;
    };
    const apps = {
      whole: await application('Whole company', false, [alpha], []),
      byDepartments: await application('By departments', false, [beta], [betaSales, betaPlant]),
      mixed: await application('Mixed', false, [alpha, beta], [betaSales]),
      group: await application('Whole group', true, [alpha, beta, gamma], []),
      none: await application('No company', false, [], []),
    };
    // Alpha 100 / 80 IT users, Beta 200 / 150 (Sales 30, Plant 70), Gamma 50 / no IT users.
    const expected = {
      headcount: { whole: 100, byDepartments: 100, mixed: 130, group: 350, none: 0 },
      it_users: { whole: 80, byDepartments: 100, mixed: 110, group: 280, none: 0 },
    };

    for (const mode of ['headcount', 'it_users'] as const) {
      await runner.query(`UPDATE applications SET users_mode = $2 WHERE tenant_id = $1`, [tenant, mode]);
      const ids = Object.values(apps);
      const inPages = await buildDerivedUsersByApp(ids.map((appId) => ({ id: appId, users_mode: mode, users_override: null })), runner.manager, YEAR);
      const rows: Array<{ id: string; total: number }> = await runner.query(
        `SELECT a.id::text AS id, ${derivedTotalUsersSql('a', YEAR)}::int AS total FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
        [tenant, ids],
      );
      const inSql = Object.fromEntries(rows.map((row) => [row.id, Number(row.total)]));
      for (const [shape, appId] of Object.entries(apps) as Array<[keyof typeof apps, string]>) {
        assert.equal(inPages[appId], expected[mode][shape], `${mode}, ${shape}: the pages' total`);
        assert.equal(inSql[appId], inPages[appId], `${mode}, ${shape}: the filter's total is the pages'`);
      }
    }
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function main() {
  await dataSource.initialize();
  try {
    await testBothWritingsAgree();
    console.log('derived-users-rule: ok');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
