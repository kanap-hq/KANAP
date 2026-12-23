import 'dotenv/config';
import { readXlsxGrid } from '../../common/xlsx/read';
import type { QueryRunner } from 'typeorm';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import type { CsvImportParams, CsvImportResult } from '../../common/csv';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../application.entity';
import { ApplicationsCsvService } from '../applications-csv.service';
import { ApplicationsCrudService } from '../services/applications-crud.service';
import { ApplicationsListService } from '../services/applications-list.service';
import { ApplicationsOwnersService } from '../services/applications-owners.service';

// The Companies and Departments columns of the applications file. The export writes the names,
// separated by `;`, a department with its company when the application has more than one, and the
// whole group by its reserved word `__ALL__`; imported back as it is, it changes nothing. The import
// reads names and references, keeps what a blank cell leaves (a new application: the whole group),
// refuses to empty the companies, and writes each row through the
// writer of the audience: a value it refuses (unknown, disabled and new, outside the companies,
// ambiguous) is an error of its row, the other rows read on.

type Ctx = {
  runner: QueryRunner;
  tenantId: string;
  csv: ApplicationsCsvService;
  owners: ApplicationsOwnersService;
  apps: Record<'alpha' | 'beta' | 'gamma' | 'delta', string>;
  companies: Record<'north' | 'south' | 'old', string>;
  departments: Record<'financeNorth' | 'salesNorth' | 'financeSouth' | 'opsSouth', string>;
};

async function inTenant(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'app-csv-companies');
    const manager = runner.manager;
    const audit = new AuditService(manager.getRepository(AuditLog));
    const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
    const resolver = new CsvResolverService();
    const repo = manager.getRepository(Application);
    const csv = new ApplicationsCsvService(
      repo, null as any, null as any,
      new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()), resolver, audit,
      new ApplicationsListService(repo), settings,
    );
    const crud = new ApplicationsCrudService(repo, audit, null as any, settings, null as any);
    const owners = new ApplicationsOwnersService(repo, audit);
    const company = async (name: string, status = 'enabled') => (await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city, status) VALUES ($1, $2, 'FR', 'Quimper', $3) RETURNING id::text AS id`,
      [tenantId, name, status],
    ))[0].id as string;
    const department = async (companyId: string, name: string) => (await runner.query(
      `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, $3) RETURNING id::text AS id`, [tenantId, companyId, name],
    ))[0].id as string;
    const companies = { north: await company('North'), south: await company('South'), old: await company('Old', 'disabled') };
    const departments = {
      financeNorth: await department(companies.north, 'Finance'),
      salesNorth: await department(companies.north, 'Sales'),
      financeSouth: await department(companies.south, 'Finance'),
      opsSouth: await department(companies.south, 'Ops'),
    };
    const app = async (name: string, audience?: { all_companies?: boolean; company_ids?: string[]; department_ids?: string[] }) => {
      const created = await crud.create({ name } as any, null, { manager });
      if (audience) await owners.replaceCompaniesAndDepartments(created.id, audience, null, { manager });
      return created.id as string;
    };
    const apps = {
      alpha: await app('Alpha', { company_ids: [companies.north, companies.south], department_ids: [departments.financeNorth, departments.opsSouth] }),
      beta: await app('Beta', { all_companies: true }),
      gamma: await app('Gamma', { company_ids: [companies.north], department_ids: [departments.salesNorth] }),
      delta: await app('Delta'),
    };
    await fn({ runner, tenantId, csv, owners, apps, companies, departments });
  });
}

function importCsv(ctx: Ctx, content: string | Buffer, params: Partial<CsvImportParams> = {}): Promise<CsvImportResult> {
  return ctx.csv.import(
    { buffer: Buffer.isBuffer(content) ? content : Buffer.from(content), originalname: Buffer.isBuffer(content) ? 'apps.xlsx' : 'apps.csv' } as Express.Multer.File,
    { dryRun: false, operation: 'upsert', ...params },
    { manager: ctx.runner.manager, tenantId: ctx.tenantId, access: { isAdmin: true, permissions: {} } },
  );
}

/** An application's audience: the flag, its companies and departments by id, sorted. */
async function audienceOf(ctx: Ctx, appId: string) {
  const [row] = await ctx.runner.query(`SELECT all_companies FROM applications WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, appId]);
  const ids = async (sql: string) => (await ctx.runner.query(sql, [ctx.tenantId, appId])).map((r: any) => r.id).sort();
  return {
    all: row.all_companies as boolean,
    companies: await ids(`SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2`),
    departments: await ids(`SELECT department_id::text AS id FROM application_departments WHERE tenant_id = $1 AND application_id = $2`),
  };
}

/** The rows of a CSV export, by column. */
function rowsOf(content: string): Array<Record<string, string>> {
  const lines = content.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  // The separator of the file's language: `,` in English, `;` in French.
  const separator = (lines[0].match(/;/g) ?? []).length > (lines[0].match(/,/g) ?? []).length ? ';' : ',';
  const split = (line: string) => {
    const cells: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === separator) { cells.push(cell); cell = ''; } else cell += ch;
    }
    cells.push(cell);
    return cells;
  };
  const header = split(lines[0]);
  return lines.slice(1).map((line) => Object.fromEntries(split(line).map((cell, i) => [header[i], cell])));
}

async function testReadingCopy() {
  await inTenant(async (ctx) => {
    const options = { manager: ctx.runner.manager, tenantId: ctx.tenantId, preset: 'reading' };
    for (const [language, wholeGroup] of [['fr', 'Tout le groupe'], ['en', 'Whole group'], ['de', 'Gesamter Konzern'], ['es', 'Todo el grupo']] as const) {
      const file = await ctx.csv.export({ ...options, language, query: { q: 'Beta' } });
      const rows = rowsOf(file.content);
      assert.equal(rows.length, 1, 'the copy follows the list search');
      const cells = Object.values(rows[0]);
      assert.equal(cells.length, 5);
      assert.deepEqual(cells.slice(1, 3), ['Beta', wholeGroup]);
      const refused = await importCsv(ctx, file.content, { dryRun: true });
      assert.ok(refused.errors.some((error) => error.row === 0 && error.code === 'CSV_HEADER_MISSING_COLUMNS'), 'reading copy rejected before any row');
    }
    const workbook = await ctx.csv.export({ ...options, language: 'fr', format: 'xlsx' });
    const grid = readXlsxGrid(workbook.content);
    assert.ok(grid.rows.some((row) => row[2]?.kind === 'text' && row[2].value === 'Tout le groupe'));
    const refused = await importCsv(ctx, workbook.content, { dryRun: true });
    assert.ok(refused.errors.some((error) => error.row === 0 && error.code === 'CSV_HEADER_MISSING_COLUMNS'));
  });
}

async function testExportImportsBackUnchanged() {
  await inTenant(async (ctx) => {
    const before = await Promise.all(Object.values(ctx.apps).map((id) => audienceOf(ctx, id)));
    for (const language of ['en', 'fr'] as const) {
      const exported = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language, scope: 'data' });
      const rows = rowsOf(exported.content);
      const [companies, departments] = language === 'fr' ? ['Sociétés', 'Départements'] : ['Companies', 'Departments'];
      const byName = new Map(rows.map((row) => [row[language === 'fr' ? 'Nom' : 'Name'], row]));
      assert.equal(byName.get('Alpha')?.[companies], 'North; South', `${language}: the names, separated by ;`);
      assert.equal(byName.get('Alpha')?.[departments], 'Finance · North; Ops · South', `${language}: each department with its company`);
      assert.equal(byName.get('Beta')?.[companies], '__ALL__', `${language}: the whole group by its reserved word`);
      assert.equal(byName.get('Gamma')?.[departments], 'Sales', `${language}: one company, the name alone`);
      assert.equal(byName.get('Delta')?.[companies], '__ALL__', `${language}: created without a word on its companies, the whole group`);

      const check = await importCsv(ctx, exported.content, { dryRun: true });
      assert.deepEqual(check.errors, [], `${language}: the export imports back without an error`);
      assert.deepEqual([check.inserted, check.updated, check.unchanged, check.cleared], [0, 0, 4, 0], `${language}: nothing changes`);
      const load = await importCsv(ctx, exported.content);
      assert.equal(load.ok, true, JSON.stringify(load.errors));
      assert.deepEqual(await Promise.all(Object.values(ctx.apps).map((id) => audienceOf(ctx, id))), before, `${language}: the audiences stay`);
    }
  });
}

/** Names holding `;` and `\`: escaped by the export, imported back unchanged. */
async function testReservedCharactersInNames() {
  await inTenant(async (ctx) => {
    const [odd] = await ctx.runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Nord; Est \\ SA', 'FR', 'Quimper') RETURNING id::text AS id`, [ctx.tenantId]);
    const [rnd] = await ctx.runner.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'R;D') RETURNING id::text AS id`, [ctx.tenantId, odd.id]);
    const [lab] = await ctx.runner.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Lab;1') RETURNING id::text AS id`, [ctx.tenantId, ctx.companies.north]);
    await ctx.owners.replaceCompaniesAndDepartments(ctx.apps.delta, { company_ids: [odd.id], department_ids: [rnd.id] }, null, { manager: ctx.runner.manager });
    await ctx.runner.query(`INSERT INTO application_departments (tenant_id, application_id, department_id) VALUES ($1, $2, $3)`, [ctx.tenantId, ctx.apps.gamma, lab.id]);
    const before = await Promise.all(Object.values(ctx.apps).map((id) => audienceOf(ctx, id)));
    const exported = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language: 'en', scope: 'data' });
    const copy = await ctx.csv.export({ manager: ctx.runner.manager, tenantId: ctx.tenantId, language: 'en', preset: 'reading' });
    const delta = rowsOf(copy.content).find((row) => row['Application (read only)'] === 'Delta');
    assert.equal(delta?.Companies, 'Nord; Est \\ SA');
    assert.equal(delta?.Departments, 'R;D · Nord; Est \\ SA');
    const byName = new Map(rowsOf(exported.content).map((row) => [row.Name, row]));
    assert.equal(byName.get('Delta')?.Companies, 'Nord\\; Est \\\\ SA', 'its ; and \\ escaped');
    assert.equal(byName.get('Delta')?.Departments, 'R\\;D', 'a department\'s ; escaped');
    assert.equal(byName.get('Gamma')?.Departments, 'Lab\\;1; Sales', 'beside another department');
    const check = await importCsv(ctx, exported.content, { dryRun: true });
    assert.deepEqual(check.errors, [], 'the export imports back without an error');
    assert.deepEqual([check.inserted, check.updated, check.unchanged], [0, 0, 4], 'nothing changes');
    const load = await importCsv(ctx, exported.content);
    assert.equal(load.ok, true, JSON.stringify(load.errors));
    assert.deepEqual(await Promise.all(Object.values(ctx.apps).map((id) => audienceOf(ctx, id))), before, 'the audiences stay');
  });
}

async function testImportRefusesRowByRow() {
  await inTenant(async (ctx) => {
    const lines = [
      'name,companies,departments',
      'Alpha,North,',
      'Delta,__ALL__,Ops',
      'Gamma,Old,',
      'Epsilon,South,Sales',
      'Zeta,Société inconnue SA,',
      'Eta,COMP-1; South,Finance',
      'Beta,-,',
      'Theta,North,Support',
      'Iota,North,Finance · West',
    ];
    const check = await importCsv(ctx, lines.join('\n') + '\n', { dryRun: true });
    assert.equal(check.ok, false);
    const errors = check.errors.map((error) => `${error.row} ${error.column} ${error.code}`).sort();
    assert.deepEqual(errors, [
      '4 companies APPLICATION_COMPANY_INACTIVE',
      '5 departments APPLICATION_DEPARTMENT_OUTSIDE_COMPANIES',
      '6 companies APPLICATION_COMPANY_NOT_FOUND',
      '7 departments APPLICATION_DEPARTMENT_AMBIGUOUS',
      '8 companies APPLICATION_COMPANY_REQUIRED',
      '9 departments APPLICATION_DEPARTMENT_NOT_FOUND',
      '10 departments APPLICATION_COMPANY_NOT_FOUND',
    ].sort(), 'each refusal for its row, coded as the writer\'s, the other rows read on');
    assert.equal(check.errors.find((error) => error.row === 6)?.params?.name, 'Société inconnue SA');
    assert.equal(check.errors.find((error) => error.row === 9)?.params?.name, 'Support');
    assert.equal(check.errors.find((error) => error.row === 10)?.params?.name, 'West');
    assert.equal(check.errors.find((error) => error.row === 4)?.params?.name, 'Old', 'the refusal names the company');
    assert.deepEqual(await audienceOf(ctx, ctx.apps.alpha), {
      all: false, companies: [ctx.companies.north, ctx.companies.south].sort(), departments: [ctx.departments.financeNorth, ctx.departments.opsSouth].sort(),
    }, 'a check writes nothing');

    // The rows without an error: the check counts what they remove, the load writes them.
    const good = [lines[0], lines[1], lines[2], 'Beta,,', 'Kappa,,', 'Lambda,-,', 'Mu,North,'].join('\n') + '\n';
    const second = await importCsv(ctx, good, { dryRun: true });
    assert.deepEqual(second.errors, []);
    assert.deepEqual([second.inserted, second.updated, second.unchanged, second.cleared], [3, 2, 1, 2], 'Alpha leaves South and Ops, Beta keeps its companies');
    const load = await importCsv(ctx, good);
    assert.equal(load.ok, true, JSON.stringify(load.errors));
    assert.deepEqual(await audienceOf(ctx, ctx.apps.alpha), { all: false, companies: [ctx.companies.north], departments: [ctx.departments.financeNorth] },
      'new companies, the departments of the companies kept stay');
    assert.deepEqual(await audienceOf(ctx, ctx.apps.delta), {
      all: true, companies: Object.values(ctx.companies).sort(), departments: [ctx.departments.opsSouth],
    }, 'the whole group, and a department found by its name');
    const everyCompany = { all: true, companies: Object.values(ctx.companies).sort(), departments: [] };
    assert.deepEqual(await audienceOf(ctx, ctx.apps.beta), everyCompany, 'a blank cell keeps the companies');
    const created = async (name: string) => audienceOf(ctx, (await ctx.runner.query(`SELECT id FROM applications WHERE tenant_id = $1 AND name = $2`, [ctx.tenantId, name]))[0].id);
    assert.deepEqual(await created('Kappa'), everyCompany, 'a new application without a word on its companies: the whole group');
    assert.deepEqual(await created('Lambda'), everyCompany, '- reads as blank on a new application');
    assert.deepEqual(await created('Mu'), { all: false, companies: [ctx.companies.north], departments: [] }, 'a new application by the companies named');
    const history = await ctx.runner.query(
      `SELECT table_name FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND table_name IN ('application_companies', 'application_departments')`,
      [ctx.tenantId, ctx.apps.alpha],
    );
    assert.ok(history.length >= 2, 'the writer\'s audit rows, for the History');
  });
}

runSpecs('application-csv-companies.integration.spec', [
  ['reading copy', testReadingCopy],
  ['export imports back unchanged', testExportImportsBackUnchanged],
  ['reserved characters in names', testReservedCharactersInNames],
  ['import refuses row by row', testImportRefusesRowByRow],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
