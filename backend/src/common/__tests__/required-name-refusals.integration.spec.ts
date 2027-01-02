import 'dotenv/config';
// @database-spec: opens the data-source through runSpecs, so it runs on a database lane.
import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AccountsService } from '../../accounts/accounts.service';
import { ChartOfAccountsService } from '../../accounts/chart-of-accounts.service';
import { AdminCoaTemplatesService } from '../../admin/coa-templates/admin-coa-templates.service';
import { AnalyticsAxesService } from '../../analytics/analytics-axes.service';
import { AnalyticsCategoriesService } from '../../analytics/analytics-categories.service';
import { AnalyticsCategory } from '../../analytics/analytics-category.entity';
import { CompaniesService } from '../../companies/companies.service';
import { ContractsService } from '../../contracts/contracts.service';
import { CostCentersService } from '../../cost-centers/cost-centers.service';
import { DepartmentsService } from '../../departments/departments.service';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { WorkingDayProfilesService } from '../../working-day-profiles/working-day-profiles.service';
import {
  assert,
  captureAudit,
  inRolledBackTransaction,
  runSpecs,
  seedTenant,
  underSavepoint,
} from '../../spend/__tests__/round-inputs.fixtures';

// A record of the reference lists, a contract or a chart template always has a name: an empty one (spaces only included) is refused
// on create and on update with a 400 that names the field and carries the code the screens word in
// the person's language (`errors:name_required`). An update that does not send the name keeps it.
// The code of a dimension, a cost center or a calendar is refused the same way (`errors:code_required`).

type Body = Record<string, unknown>;
type Family = {
  table: string;
  field: string;
  /** A complete body, its name included. */
  body: Body;
  /** A change that leaves the name out. */
  other: Body;
  create: (body: Body) => Promise<{ id: string }>;
  update: (id: string, body: Body) => Promise<unknown>;
};

async function families(manager: EntityManager, tenantId: string): Promise<Family[]> {
  const audit = captureAudit() as any;
  const id = async (sql: string) => (await manager.query(sql, [tenantId]))[0].id as string;
  const companyId = await id(`INSERT INTO companies (tenant_id, name, country_iso, city, base_currency) VALUES ($1, 'Alpha', 'FR', 'Lyon', 'EUR') RETURNING id`);
  const chartId = await id(`INSERT INTO chart_of_accounts (tenant_id, code, name, scope, country_iso) VALUES ($1, 'FR', 'France', 'COUNTRY', 'FR') RETURNING id`);
  const axisId = await id(`INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'nature', 'Nature') RETURNING id`);
  const supplierId = await id(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Vendor') RETURNING id`);
  const opts = { manager };
  const ctx = { manager, tenantId, userId: null };

  const suppliers = new SuppliersService(undefined as any, audit);
  const departments = new DepartmentsService(undefined as any, undefined as any, audit);
  const accounts = new AccountsService(undefined as any, audit);
  const companies = new CompaniesService(undefined as any, audit, undefined as any);
  const values = new AnalyticsCategoriesService(manager.getRepository(AnalyticsCategory), audit);
  const axes = new AnalyticsAxesService(audit);
  const costCenters = new CostCentersService(audit);
  const calendars = new WorkingDayProfilesService(audit);
  const charts = new ChartOfAccountsService(undefined as any, audit, accounts);
  const templates = new AdminCoaTemplatesService(undefined as any, audit);
  const none = undefined as any;
  const contracts = new ContractsService(none, none, none, none, audit, none, none, none, none, none);
  return [
    {
      table: 'suppliers', field: 'name', body: { name: 'Sage' }, other: { notes: 'Payroll' },
      create: (body) => suppliers.create(body, undefined, opts), update: (row, body) => suppliers.update(row, body, undefined, opts),
    },
    {
      table: 'departments', field: 'name', body: { name: 'Finance', company_id: companyId }, other: { description: 'Head office' },
      create: (body) => departments.create(body, undefined, opts), update: (row, body) => departments.update(row, body, undefined, opts),
    },
    {
      table: 'accounts', field: 'account_name', body: { account_name: 'Licences', account_number: '6510', coa_id: chartId }, other: { description: 'Software' },
      create: (body) => accounts.create(body, undefined, opts), update: (row, body) => accounts.update(row, body, undefined, opts),
    },
    {
      table: 'companies', field: 'name', body: { name: 'Beta', country_iso: 'FR', city: 'Lyon', base_currency: 'EUR' }, other: { notes: 'Holding' },
      create: (body) => companies.create(body, undefined, opts), update: (row, body) => companies.update(row, body, undefined, opts),
    },
    {
      table: 'analytics_categories', field: 'name', body: { name: 'Run', axis_id: axisId }, other: { description: 'Run costs' },
      create: (body) => values.create(body, null, ctx), update: (row, body) => values.update(row, body, null, ctx),
    },
    {
      table: 'analytics_axes', field: 'name', body: { name: 'Project', code: 'project' }, other: { description: 'By project' },
      create: (body) => axes.create(body, ctx), update: (row, body) => axes.update(row, body, ctx),
    },
    {
      table: 'cost_centers', field: 'name', body: { name: 'IT', code: 'IT', kind: 'cost_center', company_id: companyId }, other: { description: 'IT team' },
      create: (body) => costCenters.create(body, ctx), update: (row, body) => costCenters.update(row, body, ctx),
    },
    {
      table: 'working_day_profiles', field: 'name', body: { name: 'Office', code: 'OFF' }, other: { description: 'Office staff' },
      create: (body) => calendars.create(body, ctx), update: (row, body) => calendars.update(row, body, ctx),
    },
    {
      table: 'chart_of_accounts', field: 'name', body: { name: 'Germany', code: 'DE', scope: 'COUNTRY', country_iso: 'DE' }, other: { code: 'DE-2' },
      create: (body) => charts.create(body, null, opts), update: (row, body) => charts.update(row, body, null, opts),
    },
    {
      table: 'coa_templates', field: 'template_name', body: { template_name: 'Spec', template_code: 'SPEC-NAME', version: '1', country_iso: 'FR' }, other: { version: '2' },
      create: (body) => templates.create(body, null, opts), update: (row, body) => templates.update(row, body, null, opts),
    },
    {
      table: 'contracts', field: 'name', body: { name: 'Hosting', company_id: companyId, supplier_id: supplierId, start_date: '2027-01-01' }, other: { currency: 'USD' },
      create: (body) => contracts.create(body, undefined, opts), update: (row, body) => contracts.update(row, body, undefined, opts),
    },
  ];
}

async function expectRequired(said: string, code: string, field: string, fn: () => Promise<unknown>) {
  const caught = await fn().then(() => null, (error: unknown) => error);
  assert.ok(caught instanceof BadRequestException, `${said}: expected a 400, got ${String(caught)}`);
  const body = (caught as BadRequestException).getResponse() as Body;
  assert.deepStrictEqual([body.statusCode, body.code, body.field], [400, code, field], said);
}

const expectNameRequired = (said: string, field: string, fn: () => Promise<unknown>) => expectRequired(said, 'name_required', field, fn);

const TABLES = ['suppliers', 'departments', 'accounts', 'companies', 'analytics_categories', 'analytics_axes', 'cost_centers', 'working_day_profiles',
  'chart_of_accounts', 'coa_templates', 'contracts'];
const CODED_TABLES = ['analytics_axes', 'cost_centers', 'working_day_profiles'];

void runSpecs('required name refusals', [...TABLES.map((table): [string, () => Promise<void>] => [
  `${table}: create and update refuse an empty name, an update without it keeps it`,
  () => inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'required-name');
    const family = (await families(runner.manager, tenantId)).find((candidate) => candidate.table === table)!;
    const { field, body } = family;
    const { [field]: name, ...unnamed } = body;
    const blanks = [null, '', '   '];
    await underSavepoint(runner, () => expectNameRequired('create without a name', field, () => family.create(unnamed)));
    for (const blank of blanks) {
      await underSavepoint(runner, () => expectNameRequired(`create ${JSON.stringify(blank)}`, field, () => family.create({ ...body, [field]: blank })));
    }
    const created = await family.create(body);
    for (const blank of blanks) {
      await underSavepoint(runner, () => expectNameRequired(`update ${JSON.stringify(blank)}`, field, () => family.update(created.id, { [field]: blank })));
    }
    await family.update(created.id, family.other);
    const [stored] = await runner.query(`SELECT * FROM ${table} WHERE id = $1`, [created.id]);
    const [[column, value]] = Object.entries(family.other);
    assert.deepStrictEqual([stored[field], stored[column]], [name, value]);
  }),
]), ...CODED_TABLES.map((table): [string, () => Promise<void>] => [
  `${table}: create and update refuse an empty code`,
  () => inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'required-code');
    const { body, create, update } = (await families(runner.manager, tenantId)).find((candidate) => candidate.table === table)!;
    const created = await create(body);
    for (const code of ['', '   ']) {
      await underSavepoint(runner, () => expectRequired(`create "${code}"`, 'code_required', 'code', () => create({ ...body, code })));
      await underSavepoint(runner, () => expectRequired(`update "${code}"`, 'code_required', 'code', () => update(created.id, { code })));
    }
  }),
])]);
