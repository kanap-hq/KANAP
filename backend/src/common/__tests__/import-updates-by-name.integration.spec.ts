import 'dotenv/config';
import type { QueryRunner } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { AnalyticsCategoriesCsvService } from '../../analytics/analytics-categories-csv.service';
import { AnalyticsCategoriesService } from '../../analytics/analytics-categories.service';
import { AnalyticsCategory } from '../../analytics/analytics-category.entity';
import { AnalyticsLinkedValuesService } from '../../analytics/analytics-linked-values.service';
import { seedAxis } from '../../analytics/__tests__/analytics-test-helpers';
import { Application } from '../../applications/application.entity';
import { ApplicationsCsvService } from '../../applications/applications-csv.service';
import { ApplicationsCrudService } from '../../applications/services/applications-crud.service';
import { ApplicationsListService } from '../../applications/services/applications-list.service';
import { BusinessProcessesService } from '../../business-processes/business-processes.service';
import { CompaniesService } from '../../companies/companies.service';
import { ContractsService } from '../../contracts/contracts.service';
import { DepartmentsService } from '../../departments/departments.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { seedCompany } from '../../spend/__tests__/cost-center.fixtures';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Supplier } from '../../suppliers/supplier.entity';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { Tenant } from '../../tenants/tenant.entity';
import { CsvExportService } from '../csv/csv-export.service';
import { CsvImportService } from '../csv/csv-import.service';
import { CsvJsonValidators } from '../csv/csv-json-validators';
import { CsvResolverService } from '../csv/csv-resolver.service';

// A row finds the record it updates by its name as a reference finds one: case aside, a run of inner
// spaces being one space. `Atlas  CRM` updates `Atlas CRM`, which keeps its name, and the check says it;
// a name two stored records share is refused; two rows of one name are a duplicate. On the screens, a
// name that differs by its spaces alone is taken.

type Report = { ok: boolean; inserted: number; updated: number; errors: any[]; warnings?: any[] };
type Family = {
  label: string;
  table: string;
  /** The records have a reference a refusal names. */
  numbered: boolean;
  seed(name: string): Promise<unknown>;
  header: string;
  row(name: string, change: string): string;
  load(file: Express.Multer.File, dryRun: boolean): Promise<Report>;
  /** The code of a row that repeats a name of the file. */
  duplicate?: string;
  create?(name: string): Promise<unknown>;
  /** The status of a taken name on the screen: 409, but on a dimension value. */
  taken?: number;
};

const upload = (lines: string[]) => ({ buffer: Buffer.from(lines.join('\n') + '\n', 'utf8'), originalname: 'import.csv' }) as Express.Multer.File;

async function families(runner: QueryRunner, tenantId: string): Promise<Family[]> {
  const { manager } = runner;
  const audit = new AuditService(manager.getRepository(AuditLog));
  const { companyId } = await seedCompany(runner, tenantId, 'Fromage Co');
  const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Dell') RETURNING id`, [tenantId]);
  const axisId = await seedAxis(runner, tenantId, 'pool', 'Pool');
  const companies = new CompaniesService(undefined as any, audit, { list: async () => ({ items: [] }) } as any);
  const suppliers = new SuppliersService(manager.getRepository(Supplier), audit);
  const departments = new DepartmentsService(undefined as any, undefined as any, audit);
  const processes = new BusinessProcessesService(undefined as any, undefined as any, audit);
  const values = new AnalyticsCategoriesService(manager.getRepository(AnalyticsCategory), audit);
  const valuesCsv = new AnalyticsCategoriesCsvService(values, new AnalyticsLinkedValuesService(audit));
  const contractArgs: any[] = Array.from({ length: 9 }, () => undefined);
  contractArgs[4] = audit;
  contractArgs[7] = { syncFromSupplier: async () => undefined };
  const contracts = new (ContractsService as any)(...contractArgs);
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const resolver = new CsvResolverService();
  const applicationsCsv = new ApplicationsCsvService(
    manager.getRepository(Application), null as any, null as any,
    new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()), resolver, audit,
    new ApplicationsListService(manager.getRepository(Application)), settings,
  );
  const applications = new ApplicationsCrudService(manager.getRepository(Application), audit, null as any, settings, null as any);
  const opts = { manager };
  const ctx = { manager, tenantId, userId: null };
  return [
    {
      label: 'companies', table: 'companies', numbered: true, duplicate: 'CSV_COMPANY_NAME_DUPLICATE',
      seed: (name) => runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city, base_currency) VALUES ($1, $2, 'FR', 'Lyon', 'EUR')`, [tenantId, name]),
      header: 'name;country_iso;city;base_currency', row: (name, change) => `${name};FR;${change};EUR`,
      load: (file, dryRun) => companies.importCsv({ file, dryRun, userId: null }, opts) as Promise<any>,
      create: (name) => companies.create({ name, country_iso: 'FR', city: 'Lyon', base_currency: 'EUR' } as any, undefined, opts),
    },
    {
      label: 'suppliers', table: 'suppliers', numbered: true, duplicate: 'CSV_SUPPLIER_NAME_DUPLICATE',
      seed: (name) => runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]),
      header: 'name;notes', row: (name, change) => `${name};${change}`,
      load: (file, dryRun) => suppliers.importCsv({ file, dryRun, userId: null }, opts) as Promise<any>,
      create: (name) => suppliers.create({ name } as any, undefined, opts),
    },
    {
      label: 'departments', table: 'departments', numbered: true,
      seed: (name) => runner.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, $3)`, [tenantId, companyId, name]),
      // The company is found by the same rule.
      header: 'company_name;name;description', row: (name, change) => `Fromage  Co;${name};${change}`,
      load: (file, dryRun) => departments.importCsv({ file, dryRun, userId: null }, opts) as Promise<any>,
      create: (name) => departments.create({ company_id: companyId, name } as any, undefined, opts),
    },
    {
      label: 'business processes', table: 'business_processes', numbered: false,
      seed: (name) => runner.query(`INSERT INTO business_processes (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]),
      header: 'name;process_type;parent_name;description;notes;status', row: (name, change) => `${name};;;${change};;enabled`,
      load: (file, dryRun) => processes.importCsv({ file, dryRun, userId: null } as any, opts) as Promise<any>,
      create: (name) => processes.create({ name } as any, null, opts),
    },
    {
      label: 'dimension values', table: 'analytics_categories', numbered: false, taken: 400,
      seed: (name) => runner.query(`INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, $3)`, [tenantId, axisId, name]),
      header: 'axis_code;name;description', row: (name, change) => `pool;${name};${change}`,
      load: (file, dryRun) => valuesCsv.importCsv({ file, dryRun }, ctx) as Promise<any>,
      create: (name) => values.create({ axis_id: axisId, name } as any, null, ctx as any),
    },
    {
      label: 'contracts', table: 'contracts', numbered: true,
      seed: (name) => runner.query(
        `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date, currency, billing_frequency) VALUES ($1, $2, $3, $4, '2024-01-15', 'EUR', 'annual')`,
        [tenantId, name, companyId, supplier.id],
      ),
      header: 'name;company_name;supplier_name;start_date;notes', row: (name, change) => `${name};Fromage Co;Dell;2024-01-15;${change}`,
      load: (file, dryRun) => contracts.importCsv({ file, dryRun }, opts),
    },
    {
      label: 'applications', table: 'applications', numbered: true,
      seed: (name) => runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]),
      header: 'name;editor', row: (name, change) => `${name};${change}`,
      load: (file, dryRun) => applicationsCsv.import(file, { dryRun, operation: 'upsert' }, { manager, tenantId, access: { isAdmin: true, permissions: {} } } as any) as Promise<any>,
      create: (name) => applications.create({ name } as any, null, opts),
    },
  ];
}

async function eachFamily(test: (family: Family, runner: QueryRunner, tenantId: string) => Promise<void>) {
  const failures: string[] = [];
  for (let i = 0; ; i += 1) {
    let more = true;
    await inRolledBackTransaction(async (runner) => {
      const tenantId = await seedTenant(runner, `by-name-${i}`);
      const all = await families(runner, tenantId);
      more = i + 1 < all.length;
      try {
        await test(all[i], runner, tenantId);
      } catch (error) {
        const answer = (error as any).getResponse?.();
        failures.push(`${all[i].label}: ${answer ? JSON.stringify(answer) : (error as Error).message}`);
      }
    });
    if (!more) break;
  }
  if (failures.length) throw new Error(failures.join('\n    '));
}

const namesOf = async (runner: QueryRunner, family: Family, tenantId: string): Promise<string[]> => (
  await runner.query(`SELECT name FROM ${family.table} WHERE tenant_id = $1 AND name ILIKE 'atlas%' ORDER BY name`, [tenantId])
).map((row: { name: string }) => row.name);

async function testSpacesUpdate() {
  await eachFamily(async (family, runner, tenantId) => {
    await family.seed('Atlas CRM');
    const file = upload([family.header, family.row('atlas   crm', 'Changed')]);
    for (const dryRun of [true, false]) {
      const result = await family.load(file, dryRun);
      assert.equal(result.ok, true, JSON.stringify(result.errors));
      assert.deepEqual([result.inserted, result.updated], [0, 1]);
      assert.deepEqual((result.warnings ?? []).map((w) => [w.row, w.column, w.code, w.params]), [[2, 'name', 'CSV_NAME_MATCHED_SPACES', { stored: 'Atlas CRM' }]]);
    }
    assert.deepEqual(await namesOf(runner, family, tenantId), ['Atlas CRM'], 'the stored name stays');
  });
}

async function testSharedNameRefused() {
  await eachFamily(async (family, runner, tenantId) => {
    await family.seed('Atlas CRM');
    await family.seed('Atlas  CRM');
    for (const name of ['Atlas CRM', 'Atlas  CRM']) {
      const result = await family.load(upload([family.header, family.row(name, 'Changed')]), true);
      assert.deepEqual(result.errors.map((e) => [e.row, e.column, e.code]),
        [[2, 'name', family.numbered ? 'CSV_UPDATE_TARGET_SHARED' : 'CSV_UPDATE_TARGET_SHARED_UNNUMBERED']]);
      if (family.numbered) assert.match(result.errors[0].params.names, /^[A-Z]+-\d+, [A-Z]+-\d+$/);
      else assert.equal(result.errors[0].params.total, 2);
    }
    assert.equal((await namesOf(runner, family, tenantId)).length, 2);
  });
}

async function testTwoSpellingsInTheFile() {
  await eachFamily(async (family) => {
    const result = await family.load(upload([family.header, family.row('Atlas CRM', 'One'), family.row('Atlas  CRM', 'Two')]), true);
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors.map((e) => [e.row, e.code, e.params?.firstRow]), [[3, family.duplicate ?? 'CSV_DUPLICATE_KEY', 2]]);
  });
}

async function testScreenRefusesTheName() {
  await eachFamily(async (family) => {
    if (!family.create) return;
    await family.seed('Atlas CRM');
    const status = await Promise.resolve(family.create('Atlas  CRM')).then(() => 201, (error) => error.getStatus?.() ?? String(error));
    assert.equal(status, family.taken ?? 409);
  });
}

/** An export of a workspace that holds both spellings reads back: each row names its record by its reference. */
async function testReferencesTellThemApart() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'by-name-refs');
    const all = await families(runner, tenantId);
    const suppliers = all.find((family) => family.label === 'suppliers')!;
    const applications = all.find((family) => family.label === 'applications')!;
    for (const family of [suppliers, applications]) for (const name of ['Atlas CRM', 'Atlas  CRM']) await family.seed(name);
    const stored = await runner.query(`SELECT name, item_number FROM suppliers WHERE tenant_id = $1 AND name LIKE 'Atlas%' ORDER BY name`, [tenantId]);
    const bySupplier = await suppliers.load(upload(['reference;name;notes', ...stored.map((row: any) => `SUP-${row.item_number};${row.name};Changed`)]), true);
    assert.deepEqual(bySupplier.errors.map((e) => e.code), []);
    assert.equal(bySupplier.updated, 2);
    // A rename onto the name of another row, spaces aside, stays a duplicate.
    await suppliers.seed('Nova');
    const [nova] = await runner.query(`SELECT item_number FROM suppliers WHERE tenant_id = $1 AND name = 'Nova'`, [tenantId]);
    const renamed = await suppliers.load(upload(['reference;name', `SUP-${stored[0].item_number};Orion  X`, `SUP-${nova.item_number};Orion X`]), true);
    assert.deepEqual(renamed.errors.map((e) => [e.row, e.code]), [[2, 'CSV_SUPPLIER_NAME_DUPLICATE'], [3, 'CSV_SUPPLIER_NAME_DUPLICATE']]);
    const apps = await runner.query(`SELECT id, name FROM applications WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
    const byId = await applications.load(upload(['id;name;editor', ...apps.map((row: any) => `${row.id};${row.name};Changed`)]), true);
    assert.deepEqual(byId.errors.map((e) => e.code), []);
    assert.equal(byId.updated, 2);
  });
}

void runSpecs('import-updates-by-name', [
  ['other spaces update the stored record', testSpacesUpdate],
  ['a name two records share is refused', testSharedNameRefused],
  ['two spellings in one file are a duplicate', testTwoSpellingsInTheFile],
  ['a screen refuses the name', testScreenRefusesTheName],
  ['the references tell two spellings apart', testReferencesTellThemApart],
]);
