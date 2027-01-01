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
import { Asset } from '../../assets/asset.entity';
import { AssetsCsvService } from '../../assets/assets-csv.service';
import { AssetsListService } from '../../assets/services/assets-list.service';
import { BusinessProcessesService } from '../../business-processes/business-processes.service';
import { CompaniesService } from '../../companies/companies.service';
import { ContractsService } from '../../contracts/contracts.service';
import { CostCentersCsvService } from '../../cost-centers/cost-centers-csv.service';
import { CostCentersService } from '../../cost-centers/cost-centers.service';
import { DepartmentsService } from '../../departments/departments.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { PortfolioProjectsCsvService } from '../../portfolio/portfolio-projects-csv.service';
import { PortfolioRequestsCsvService } from '../../portfolio/portfolio-requests-csv.service';
import { seedCompany } from '../../spend/__tests__/cost-center.fixtures';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Supplier } from '../../suppliers/supplier.entity';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { TasksCsvService } from '../../tasks/tasks-csv.service';
import { Tenant } from '../../tenants/tenant.entity';
import { seedManagedDocsKnowledgeAssets } from '../../knowledge/integrated-document-seed';
import { managedDocumentServices } from '../creation/__tests__/creation-cancel.fixtures';
import { CsvExportService } from '../csv/csv-export.service';
import { CsvImportService } from '../csv/csv-import.service';
import { CsvJsonValidators } from '../csv/csv-json-validators';
import { CsvResolverService } from '../csv/csv-resolver.service';

// How a row finds the record it updates by its name, the same in every import:
// - a record written exactly as in the file is the one, whatever its variants;
// - else case and spaces are set aside (extra ones, non-breaking ones), and nothing else: `CO²` is not
//   `CO2`. The stored name stays, and the check says how the file writes it;
// - several records that may be meant, identical or variants: none is written, the refusal names them.
//   An import that only adds leaves the row aside.
// Two rows of the file that each name their own record are no duplicate. On the screens, a name that
// differs by its case or spaces alone is taken.

type Report = { ok: boolean; inserted: number; updated: number; errors: any[]; warnings?: any[] };
type Family = {
  label: string;
  table: string;
  /** The column of the record's name, when it is not `name`. */
  named?: string;
  /** The records have a reference a refusal names. */
  numbered: boolean;
  seed(name: string): Promise<unknown>;
  header: string;
  row(name: string, change: string): string;
  load(file: Express.Multer.File, dryRun: boolean, operation?: 'insert_only' | 'update_only'): Promise<Report>;
  /** The database refuses two records of one name, case aside. */
  unique?: boolean;
  /** A new record that looks like a stored one (accents, compatibility forms) waits for the person's choice. */
  lookalikes?: boolean;
  /** The file's `id` column and its operations (the shared import). */
  shared?: boolean;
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
  const exporter = new CsvExportService(resolver);
  const importer = new CsvImportService(resolver, new CsvJsonValidators());
  const applicationsCsv = new ApplicationsCsvService(
    manager.getRepository(Application), null as any, null as any, exporter, importer, resolver, audit,
    new ApplicationsListService(manager.getRepository(Application)), settings,
  );
  const applications = new ApplicationsCrudService(manager.getRepository(Application), audit, null as any, settings, null as any);
  const technologies = { labelsOf: async () => new Map(), previewFor: async () => null, preview: async () => new Map(), applyImported: async () => undefined };
  const assets = new AssetsCsvService(exporter, importer, settings, technologies as any, new AssetsListService(manager.getRepository(Asset)));
  const documents = managedDocumentServices(manager);
  await runner.query(`INSERT INTO locations (tenant_id, location_reference, name, hosting_type) VALUES ($1, 'LOC-1', 'Paris', 'on_prem')`, [tenantId]);
  let number = 900; // Beside the numbers an import gives.
  const opts = { manager };
  const ctx = { manager, tenantId, userId: null };
  const shared = (service: any) => ({
    shared: true,
    load: (file: Express.Multer.File, dryRun: boolean, operation = 'upsert') => service.import(
      file, { dryRun, operation }, { manager, tenantId, userId: null, language: 'en', isAdmin: true, access: { isAdmin: true, permissions: {} } },
    ) as Promise<Report>,
  });
  return [
    {
      label: 'companies', table: 'companies', numbered: true, unique: true, duplicate: 'CSV_COMPANY_NAME_DUPLICATE',
      seed: (name) => runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city, base_currency) VALUES ($1, $2, 'FR', 'Lyon', 'EUR')`, [tenantId, name]),
      header: 'name;country_iso;city;base_currency', row: (name, change) => `${name};FR;${change};EUR`,
      load: (file, dryRun) => companies.importCsv({ file, dryRun, userId: null }, opts) as Promise<any>,
      create: (name) => companies.create({ name, country_iso: 'FR', city: 'Lyon', base_currency: 'EUR' } as any, undefined, opts),
    },
    {
      label: 'suppliers', table: 'suppliers', numbered: true, unique: true, duplicate: 'CSV_SUPPLIER_NAME_DUPLICATE',
      seed: (name) => runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]),
      header: 'name;notes', row: (name, change) => `${name};${change}`,
      load: (file, dryRun) => suppliers.importCsv({ file, dryRun, userId: null }, opts) as Promise<any>,
      create: (name) => suppliers.create({ name } as any, undefined, opts),
    },
    {
      label: 'departments', table: 'departments', numbered: true, unique: true,
      seed: (name) => runner.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, $3)`, [tenantId, companyId, name]),
      // The company is found by the same rule.
      header: 'company_name;name;description', row: (name, change) => `Fromage  Co;${name};${change}`,
      load: (file, dryRun) => departments.importCsv({ file, dryRun, userId: null, access: { isAdmin: true } } as any, opts) as Promise<any>,
      create: (name) => departments.create({ company_id: companyId, name } as any, undefined, opts),
    },
    {
      label: 'business processes', table: 'business_processes', numbered: false, unique: true,
      seed: (name) => runner.query(`INSERT INTO business_processes (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]),
      header: 'name;process_type;parent_name;description;notes;status', row: (name, change) => `${name};;;${change};;enabled`,
      load: (file, dryRun) => processes.importCsv({ file, dryRun, userId: null } as any, opts) as Promise<any>,
      create: (name) => processes.create({ name } as any, null, opts),
    },
    {
      label: 'dimension values', table: 'analytics_categories', numbered: false, unique: true, taken: 400,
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
      ...shared(applicationsCsv), lookalikes: true,
      create: (name) => applications.create({ name } as any, null, opts),
    },
    {
      label: 'assets', table: 'assets', numbered: true,
      seed: (name) => runner.query(
        `INSERT INTO assets (tenant_id, name, kind, provider, environment, status, location_id) SELECT $1, $2, 'virtual_machine', 'other', 'prod', 'active', id FROM locations WHERE tenant_id = $1`,
        [tenantId, name],
      ),
      header: 'name;kind;environment;status;location_reference;notes', row: (name, change) => `${name};virtual_machine;prod;active;LOC-1;${change}`,
      ...shared(assets),
    },
    {
      label: 'tasks', table: 'tasks', named: 'title', numbered: true,
      seed: (name) => runner.query(`INSERT INTO tasks (tenant_id, item_number, title, status, viewer_ids, owner_ids) VALUES ($1, $2, $3, 'open', '[]'::jsonb, '[]'::jsonb)`, [tenantId, number += 1, name]),
      header: 'title;labels', row: (name, change) => `${name};${change}`,
      ...shared(new TasksCsvService(null as any, exporter, importer)),
    },
    {
      label: 'requests', table: 'portfolio_requests', numbered: true,
      seed: (name) => runner.query(`INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, $2, $3, 'pending_review')`, [tenantId, number += 1, name]),
      header: 'name;override_justification', row: (name, change) => `${name};${change}`,
      ...shared(new (PortfolioRequestsCsvService as any)(null, exporter, importer, documents)),
    },
    {
      label: 'projects', table: 'portfolio_projects', numbered: true,
      seed: (name) => runner.query(`INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, $2, $3, 'in_progress')`, [tenantId, number += 1, name]),
      header: 'name;override_justification', row: (name, change) => `${name};${change}`,
      ...shared(new (PortfolioProjectsCsvService as any)(null, exporter, importer, documents)),
    },
  ];
}

const costCentersOf = (runner: QueryRunner) => (
  new CostCentersCsvService(new CostCentersService(new AuditService(runner.manager.getRepository(AuditLog)))));

async function eachFamily(test: (family: Family, runner: QueryRunner, tenantId: string) => Promise<void>) {
  const failures: string[] = [];
  for (let i = 0; ; i += 1) {
    let more = true;
    await inRolledBackTransaction(async (runner) => {
      const tenantId = await seedTenant(runner, `by-name-${i}`);
      const all = await families(runner, tenantId);
      more = i + 1 < all.length;
      // The requests and the projects an import writes have their texts in documents.
      if (all[i].table.startsWith('portfolio_')) await seedManagedDocsKnowledgeAssets(runner.manager as any, tenantId);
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
  await runner.query(`SELECT ${family.named ?? 'name'} AS name FROM ${family.table} WHERE tenant_id = $1 AND ${family.named ?? 'name'} ILIKE 'atlas%' ORDER BY 1`, [tenantId])
).map((row: { name: string }) => row.name);

/** The column of the name in a file and a report. */
const columnOf = (family: Family) => family.named ?? 'name';
const problems = (result: Report) => result.errors.map((e) => [e.row, e.column, e.code === 'CSV_IMPORT_FAILED' ? e.message : e.code]);

async function testSpacesUpdate() {
  await eachFamily(async (family, runner, tenantId) => {
    await family.seed('Atlas CRM');
    for (const [name, code] of [['Atlas  CRM', 'CSV_NAME_MATCHED_SPACES'], ['Atlas\u00a0CRM', 'CSV_NAME_MATCHED_SPACES'], ['atlas   crm', 'CSV_NAME_MATCHED_SPACES_CASE']]) {
      for (const dryRun of [true, false]) {
        const result = await family.load(upload([family.header, family.row(name, `Changed ${code}${name.length}`)]), dryRun);
        assert.deepEqual(problems(result), []);
        assert.deepEqual([result.inserted, result.updated], [0, 1]);
        assert.deepEqual((result.warnings ?? []).map((w) => [w.row, w.column, w.code, w.params]), [[2, columnOf(family), code, { stored: 'Atlas CRM' }]]);
        // The same words for a row that changes nothing: the name is matched and kept.
        assert.match(result.warnings![0].message, /^The row matches "Atlas CRM", which keeps its name/);
      }
    }
    if (family.shared) {
      // An import that only adds leaves the row aside: nothing to say of its name.
      for (const name of ['atlas crm', 'Atlas  CRM']) {
        const added = await family.load(upload([family.header, family.row(name, 'Other')]), true, 'insert_only');
        assert.deepEqual([problems(added), added.warnings ?? [], added.inserted], [[], [], 0]);
      }
    }
    assert.deepEqual(await namesOf(runner, family, tenantId), ['Atlas CRM'], 'the stored name stays');
  });
}

/** Another case alone: the stored name stays too, and the check says it. */
async function testCaseKeepsTheName() {
  await eachFamily(async (family, runner, tenantId) => {
    await family.seed('Atlas CRM');
    for (const dryRun of [true, false]) {
      const result = await family.load(upload([family.header, family.row('atlas crm', 'Changed')]), dryRun);
      assert.deepEqual([problems(result), result.inserted, result.updated], [[], 0, 1]);
      assert.deepEqual((result.warnings ?? []).map((w) => [w.row, w.column, w.code, w.params]), [[2, columnOf(family), 'CSV_NAME_MATCHED_CASE', { name: 'atlas crm', stored: 'Atlas CRM' }]]);
    }
    assert.deepEqual(await namesOf(runner, family, tenantId), ['Atlas CRM']);
    if (!family.shared) return;
    // Found by its id, the record takes the name of the file.
    const [{ id }] = await runner.query(`SELECT id FROM ${family.table} WHERE tenant_id = $1`, [tenantId]);
    const renamed = await family.load(upload([`id;${family.header}`, `${id};${family.row('atlas crm', 'Changed')}`]), false);
    assert.deepEqual([problems(renamed), renamed.warnings], [[], []]);
    assert.deepEqual(await namesOf(runner, family, tenantId), ['atlas crm']);
  });
}

async function testExactSpellingWins() {
  await eachFamily(async (family, runner, tenantId) => {
    for (const name of ['Atlas CRM', 'Atlas  CRM']) await family.seed(name);
    const file = upload([family.header, family.row('Atlas CRM', 'One'), family.row('Atlas  CRM', 'Two')]);
    for (const dryRun of [true, false]) {
      const result = await family.load(file, dryRun);
      assert.deepEqual([problems(result), result.warnings ?? [], result.inserted, result.updated], [[], [], 0, 2]);
    }
    assert.deepEqual(await namesOf(runner, family, tenantId), (await runner.query(`SELECT n FROM unnest($1::text[]) n ORDER BY 1`, [['Atlas CRM', 'Atlas  CRM']])).map((row: any) => row.n));
    for (const [change, name] of [['One', 'Atlas CRM'], ['Two', 'Atlas  CRM']]) {
      const changed = await runner.query(`SELECT ${columnOf(family)} AS name FROM ${family.table} r WHERE tenant_id = $1 AND to_jsonb(r)::text LIKE $2`, [tenantId, `%"${change}"%`]);
      assert.deepEqual(changed, [{ name }]);
    }
  });
}

async function testSeveralRecordsRefused() {
  await eachFamily(async (family, runner, tenantId) => {
    const refused = async (names: string[], file: string) => {
      await runner.query(`SAVEPOINT several`);
      for (const name of names) await family.seed(name);
      const text = upload([family.header, family.row(file, 'Changed')]);
      const result = await family.load(text, true);
      assert.deepEqual(problems(result), [[2, columnOf(family), family.numbered ? 'CSV_UPDATE_TARGET_SHARED' : 'CSV_UPDATE_TARGET_SHARED_UNNUMBERED']], file);
      if (family.numbered) {
        assert.match(result.errors[0].params.names, /^[A-Z]+-\d+, [A-Z]+-\d+$/);
        // The refusal names the column this import reads to choose a record.
        const column = family.shared ? 'id' : 'reference';
        assert.equal(result.errors[0].params.columns, column);
        assert.ok(result.errors[0].message.includes(`Fill in the ${column} column as the export writes it`), result.errors[0].message);
      }
      else assert.equal(result.errors[0].params.total, 2);
      if (family.shared) {
        // An import that only adds leaves the row aside, in the check and the load.
        for (const dryRun of [true, false]) {
          const added = await family.load(text, dryRun, 'insert_only');
          assert.deepEqual([added.ok, added.errors, added.inserted, added.updated], [true, [], 0, 0]);
        }
      }
      assert.equal((await namesOf(runner, family, tenantId)).length, 2);
      await runner.query(`ROLLBACK TO SAVEPOINT several`);
    };
    await refused(['Atlas CRM', 'Atlas  CRM'], 'atlas crm');
    if (!family.unique) await refused(['Atlas CRM', 'Atlas CRM'], 'Atlas CRM');
  });
}

async function testNothingElseIsSetAside() {
  await eachFamily(async (family, runner, tenantId) => {
    await family.seed('Atlas CO2');
    for (const dryRun of [true, false]) {
      const result = await family.load(upload([family.header, family.row('Atlas CO2', 'One'), family.row('Atlas CO\u00b2', 'Two')]), dryRun);
      assert.deepEqual([problems(result), result.warnings ?? [], result.inserted, result.updated], [[], [], family.lookalikes ? 0 : 1, 1]);
    }
    assert.equal((await namesOf(runner, family, tenantId)).length, family.lookalikes ? 1 : 2);
    if (family.create) await family.create('Atlas CO\u2082');
  });
}

async function testTwoSpellingsInTheFile() {
  await eachFamily(async (family) => {
    const result = await family.load(upload([family.header, family.row('Atlas CRM', 'One'), family.row('Atlas  CRM', 'Two')]), true);
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors.map((e) => [e.row, e.code, e.params?.firstRow]), [[3, family.duplicate ?? 'CSV_DUPLICATE_KEY', 2]]);
  });
}

/** An `id` of no record, beside a name one record has: the row updates that record, which keeps its own id. */
async function testUnknownIdKeepsTheRecord() {
  await eachFamily(async (family, runner, tenantId) => {
    if (!family.shared) return;
    await family.seed('Atlas CRM');
    const [before] = await runner.query(`SELECT id FROM ${family.table} WHERE tenant_id = $1`, [tenantId]);
    const file = upload([`id;${family.header}`, `7a1b7f0e-6f0f-4a53-9c1e-0a4a4b9d1c11;${family.row('Atlas CRM', 'Changed')}`]);
    for (const dryRun of [true, false]) {
      const result = await family.load(file, dryRun);
      assert.deepEqual([problems(result), result.inserted, result.updated], [[], 0, 1]);
    }
    assert.deepEqual(await runner.query(`SELECT id FROM ${family.table} WHERE tenant_id = $1`, [tenantId]), [before]);
  });
}

/** A new record takes an id of its own, whatever the file writes: the id may be another workspace's record. */
async function testNewRecordTakesItsOwnId() {
  await eachFamily(async (family, runner, tenantId) => {
    if (!family.shared) return;
    const id = '7a1b7f0e-6f0f-4a53-9c1e-0a4a4b9d1c12';
    const file = upload([`id;${family.header}`, `${id};${family.row('Atlas CRM', 'Changed')}`]);
    for (const dryRun of [true, false]) {
      const result = await family.load(file, dryRun);
      assert.deepEqual([problems(result), result.inserted, result.updated], [[], 1, 0]);
    }
    assert.deepEqual(await runner.query(`SELECT id = $2 AS filed FROM ${family.table} WHERE tenant_id = $1`, [tenantId, id]), [{ filed: false }]);
  });
}

async function testScreenRefusesTheName() {
  await eachFamily(async (family) => {
    if (!family.create) return;
    await family.seed('Atlas CRM');
    for (const name of ['Atlas  CRM', 'Atlas\u00a0CRM']) {
      const status: unknown = await Promise.resolve(family.create(name)).then(() => 201, (error) => error.getStatus?.() ?? String(error));
      assert.equal(status, family.taken ?? 409);
    }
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
    assert.deepEqual(renamed.errors.map((e) => [e.row, e.code]), [[3, 'CSV_SUPPLIER_NAME_DUPLICATE']]);
    const apps = await runner.query(`SELECT id, name FROM applications WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
    const byId = await applications.load(upload(['id;name;editor', ...apps.map((row: any) => `${row.id};${row.name};Changed`)]), true);
    assert.deepEqual(byId.errors.map((e) => e.code), []);
    assert.equal(byId.updated, 2);
  });
}

/** The records of two companies whose names differ by their spaces alone read back: each row's company is written exactly. */
async function testTwinCompanies() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'by-name-twins');
    const all = await families(runner, tenantId);
    const [companies, departments, contracts] = ['companies', 'departments', 'contracts'].map((label) => all.find((family) => family.label === label)!);
    for (const name of ['Acme X', 'Acme  X']) {
      await companies.seed(name);
      const [{ id }] = await runner.query(`SELECT id FROM companies WHERE tenant_id = $1 AND name = $2`, [tenantId, name]);
      await runner.query(`INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, 'Finance')`, [tenantId, id]);
      await runner.query(`INSERT INTO cost_centers (tenant_id, code, name, kind, company_id) VALUES ($1, $2, 'Center', 'cost_center', $3)`, [tenantId, `CC${name.length}`, id]);
    }
    const read = async (family: Pick<Family, 'load'>, ...lines: string[]) => {
      const result = await family.load(upload(lines), true);
      return [problems(result), result.inserted, result.updated];
    };
    assert.deepEqual(await read(departments, 'company_name;name;description', 'Acme X;Finance;', 'Acme  X;Finance;'), [[], 0, 0], 'departments');
    assert.deepEqual(await read(departments, 'company_name;name;description', 'acme x;Finance;'), [[[2, 'company_name', 'CSV_NAME_AMBIGUOUS_AMONG']], 0, 0], 'a variant');
    const reader = new DepartmentsService(undefined as any, undefined as any, new AuditService(runner.manager.getRepository(AuditLog)));
    const unread = await reader.importCsv({
      file: upload(['company_name;name', 'acme x;Finance']), dryRun: true, userId: null, access: { isAdmin: false, permissions: { departments: 'admin' } },
    } as any, { manager: runner.manager });
    assert.deepEqual(unread.errors.map(({ code, params }) => [code, params]), [['CSV_NAME_AMBIGUOUS', { value: 'acme x' }]], 'companies the person does not read');
    const centers = { load: (file: Express.Multer.File) => costCentersOf(runner).importCsv({ file, dryRun: true, language: 'en', access: { isAdmin: true, permissions: {} } } as any, { manager: runner.manager, tenantId, userId: null } as any) as Promise<any> };
    assert.deepEqual(await read(centers, 'code;name;kind;company_name', 'CC6;Center;cost_center;Acme X', 'CC7;Center;cost_center;Acme  X'), [[], 0, 0], 'cost centers');
    assert.deepEqual(await read(contracts, 'name;company_name;supplier_name;start_date', 'C;Acme  X;Dell;2024-01-15'), [[], 1, 0], 'contracts');
  });
}

/** The parent of a process, written exactly: the one of two that differ by their spaces alone; another spelling is refused. */
async function testTwinParents() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'by-name-parents');
    const processes = (await families(runner, tenantId)).find((family) => family.label === 'business processes')!;
    for (const name of ['Atlas CRM', 'Atlas  CRM', 'Child']) await processes.seed(name);
    const [twin] = await runner.query(`SELECT id FROM business_processes WHERE tenant_id = $1 AND name = 'Atlas  CRM'`, [tenantId]);
    const file = (parent: string) => upload([processes.header, `Child;;${parent};;;enabled`]);
    assert.deepEqual(problems(await processes.load(file('Atlas  CRM'), false)), []);
    assert.deepEqual(await runner.query(`SELECT parent_id FROM business_processes WHERE tenant_id = $1 AND name = 'Child'`, [tenantId]), [{ parent_id: twin.id }]);
    assert.deepEqual(problems(await processes.load(file('atlas crm'), true)), [[2, 'parent_name', 'CSV_NAME_AMBIGUOUS_AMONG']]);
  });
}

void runSpecs('import-updates-by-name', [
  ['other spaces update the stored record', testSpacesUpdate],
  ['another case keeps the stored name', testCaseKeepsTheName],
  ['the exact spelling wins', testExactSpellingWins],
  ['several records of a name are refused', testSeveralRecordsRefused],
  ['nothing but case and spaces is set aside', testNothingElseIsSetAside],
  ['an unknown id keeps the record', testUnknownIdKeepsTheRecord],
  ['a new record takes an id of its own', testNewRecordTakesItsOwnId],
  ['records of twin companies read back', testTwinCompanies],
  ['a process under one of two twins', testTwinParents],
  ['two spellings in one file are a duplicate', testTwoSpellingsInTheFile],
  ['a screen refuses the name', testScreenRefusesTheName],
  ['the references tell two spellings apart', testReferencesTellThemApart],
]);
