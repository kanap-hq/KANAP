import 'dotenv/config';
// @database-spec: opens the data-source through runSpecs, so it runs on a database lane.
import { QueryRunner } from 'typeorm';
import { CompaniesService } from '../companies.service';
import { Company } from '../company.entity';
import { CompanyMetric } from '../company-metric.entity';
import { CompanyMetricsService } from '../company-metrics.service';
import {
  assert,
  captureAudit,
  inRolledBackTransaction,
  realFreeze,
  runSpecs,
  seedTenant,
  setTenant,
} from '../../spend/__tests__/round-inputs.fixtures';

// The companies file, beyond the shared master-data layer: a new company
// needs a city, an empty city on an existing company is refused the same way
// as the other required columns, a frozen year is refused at the check, two
// rows cannot share a name, and a year block is optional.

const YEAR = 2026;
const BASE_HEADERS = [
  'name', 'country_iso', 'address1', 'address2', 'postal_code', 'city', 'state',
  'reg_number', 'vat_number', 'base_currency', 'status', 'disabled_at', 'notes',
];

type Report = {
  ok: boolean;
  dryRun?: boolean;
  inserted?: number;
  updated?: number;
  unchanged?: number;
  errors: Array<{ row: number; column?: string; message: string; code?: string; params?: Record<string, string | number> }>;
  ignoredColumns?: string[];
};

function yearHeaders(years: readonly number[]): string[] {
  return years.flatMap((year) => [`headcount_${year}`, `it_users_${year}`, `turnover_${year}`]);
}

const WINDOW = [YEAR - 1, YEAR, YEAR + 1];
const FULL_HEADERS = [...BASE_HEADERS, ...yearHeaders(WINDOW)];

function fileOf(rows: Array<Record<string, string>>, headers: readonly string[] = FULL_HEADERS): Express.Multer.File {
  const lines = [headers.join(','), ...rows.map((row) => headers.map((header) => row[header] ?? '').join(','))];
  return { buffer: Buffer.from(`${lines.join('\n')}\n`, 'utf8') } as Express.Multer.File;
}

function company(over: Record<string, string> = {}): Record<string, string> {
  return { name: 'QA-Faute', country_iso: 'FR', city: 'Paris', base_currency: 'EUR', status: 'enabled', ...over };
}

function service(runner: QueryRunner) {
  const audit = captureAudit() as any;
  const metrics = new CompanyMetricsService(runner.manager.getRepository(CompanyMetric), audit, realFreeze());
  return new CompaniesService(runner.manager.getRepository(Company), audit, metrics);
}

async function withCompanies(tag: string, fn: (runner: QueryRunner, tenantId: string, svc: CompaniesService) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, tag);
    await fn(runner, tenantId, service(runner));
  });
}

function importer(runner: QueryRunner, svc: CompaniesService) {
  return (rows: Array<Record<string, string>>, dryRun: boolean, headers?: readonly string[]) =>
    svc.importCsv(
      { file: fileOf(rows, headers), dryRun, userId: null, language: 'en', year: YEAR },
      { manager: runner.manager },
    ) as Promise<Report>;
}

async function storedCities(runner: QueryRunner, tenantId: string): Promise<Array<{ name: string; city: string }>> {
  return runner.query(`SELECT name, city FROM companies WHERE tenant_id = $1 ORDER BY name`, [tenantId]);
}

/** A blank city is refused at the check, for a new company and for an existing one, like name. */
async function testBlankCityRefused() {
  await withCompanies('city', async (runner, tenantId, svc) => {
    const run = importer(runner, svc);
    for (const dryRun of [true, false]) {
      const report = await run([company({ name: 'QA-Faute', city: '' })], dryRun);
      assert.equal(report.ok, false, `new company, dryRun=${dryRun}: ${JSON.stringify(report.errors)}`);
      assert.deepEqual(report.errors, [{
        row: 2, column: 'city', code: 'CSV_VALUE_REQUIRED', message: 'city is required',
      }]);
    }
    assert.deepEqual(await storedCities(runner, tenantId), [], 'a refused new company is not inserted');

    await svc.create({ name: 'Kept', country_iso: 'FR', city: 'Lyon', base_currency: 'EUR' }, undefined, { manager: runner.manager });
    await setTenant(runner, tenantId);
    for (const dryRun of [true, false]) {
      const report = await run([company({ name: 'Kept', city: '', notes: 'Changed' })], dryRun);
      assert.equal(report.ok, false, `existing company, dryRun=${dryRun}: ${JSON.stringify(report.errors)}`);
      assert.deepEqual(report.errors, [{
        row: 2, column: 'city', code: 'CSV_VALUE_REQUIRED', message: 'city is required',
      }]);
    }
    const rows = await runner.query(`SELECT name, city, notes FROM companies WHERE tenant_id = $1`, [tenantId]);
    assert.deepEqual(rows, [{ name: 'Kept', city: 'Lyon', notes: null }], 'the stored city stays');
  });
}

/**
 * The starting company of a workspace has no city: its own export loads back in both modes, and a
 * blank city beside another change leaves it empty.
 */
async function testCompanyWithoutCityLoadsBack() {
  await withCompanies('no-city', async (runner, tenantId, svc) => {
    const opts = { manager: runner.manager };
    const start = await svc.create({ name: 'Start', country_iso: 'FR', base_currency: 'EUR' }, undefined, { ...opts, startingCompany: true });
    await setTenant(runner, tenantId);
    const exported = await svc.exportCsv('data', { ...opts, language: 'en', year: YEAR });
    const load = (file: Express.Multer.File, mode: 'enrich' | 'replace', dryRun: boolean) =>
      svc.importCsv({ file, dryRun, userId: null, language: 'en', year: YEAR, mode }, opts) as Promise<Report>;
    for (const mode of ['replace', 'enrich'] as const) {
      const same = await load({ buffer: Buffer.from(exported.content) } as Express.Multer.File, mode, false);
      assert.equal(same.ok, true, `${mode}: ${JSON.stringify(same.errors)}`);
      assert.deepEqual([same.updated, same.unchanged], [0, 1], `${mode}: the export changes nothing`);
      for (const dryRun of [true, false]) {
        const changed = await load(fileOf([company({ name: 'Start', city: '', notes: `By ${mode}` })]), mode, dryRun);
        assert.equal(changed.ok, true, `${mode}, dryRun=${dryRun}: ${JSON.stringify(changed.errors)}`);
        assert.equal(changed.updated, 1, mode);
      }
      const rows = await runner.query(`SELECT city, notes FROM companies WHERE id = $1`, [start.id]);
      assert.deepEqual(rows, [{ city: '', notes: `By ${mode}` }], `${mode}: the other change is written`);
    }
    // Once it has a city, a blank one is refused again when replacing.
    await svc.update(start.id, { city: 'Lyon' }, undefined, opts);
    const refused = await load(fileOf([company({ name: 'Start', city: '' })]), 'replace', false);
    assert.deepEqual(refused.errors.map((error) => error.message), ['city is required']);
  });
}

/** Metrics for a frozen year are refused at the check; a row that does not set them still loads. */
async function testFrozenYearRefusedAtCheck() {
  await withCompanies('frozen', async (runner, tenantId, svc) => {
    const frozenYear = YEAR + 1;
    await runner.query(
      `INSERT INTO freeze_states (tenant_id, budget_year, scope, column_key, is_frozen) VALUES ($1, $2, 'companies', '__all__', true)`,
      [tenantId, frozenYear],
    );
    await setTenant(runner, tenantId);
    const run = importer(runner, svc);
    const frozenRow = company({
      name: 'Frozen metrics',
      [`headcount_${frozenYear}`]: '12',
      [`it_users_${frozenYear}`]: '4',
      [`turnover_${frozenYear}`]: '3.5',
    });
    for (const dryRun of [true, false]) {
      const report = await run([frozenRow], dryRun);
      assert.equal(report.ok, false, `dryRun=${dryRun}: ${JSON.stringify(report.errors ?? report)}`);
      assert.deepEqual(report.errors, [{
        row: 2,
        message: `Metrics for ${frozenYear} are frozen. A budget administrator can unfreeze them.`,
        code: 'CSV_COMPANY_METRICS_FROZEN',
        params: { year: frozenYear },
      }]);
    }
    assert.deepEqual(await storedCities(runner, tenantId), [], 'the frozen row is not loaded');

    const openRow = company({
      name: 'Open year',
      [`headcount_${YEAR}`]: '8',
      [`turnover_${YEAR}`]: '1',
    });
    const preview = await run([openRow], true);
    assert.equal(preview.ok, true, JSON.stringify(preview.errors));
    assert.equal(preview.inserted, 1);
    const loaded = await run([openRow], false);
    assert.equal(loaded.ok, true, JSON.stringify(loaded.errors));
    const metrics = await runner.query(
      `SELECT c.name, m.fiscal_year, m.headcount FROM companies c
         LEFT JOIN company_metrics m ON m.company_id = c.id
        WHERE c.tenant_id = $1 ORDER BY c.name, m.fiscal_year`,
      [tenantId],
    );
    assert.deepEqual(metrics, [{ name: 'Open year', fiscal_year: YEAR, headcount: 8 }]);

    const untouched = await run([company({ name: 'No metrics' })], false);
    assert.equal(untouched.ok, true, JSON.stringify(untouched.errors));
    assert.equal(untouched.inserted, 1);
  });
}

/** Two rows with the same name, whatever the case, are refused at the check. The second used to be dropped. */
async function testDuplicateNameInFile() {
  await withCompanies('dup', async (runner, tenantId, svc) => {
    const run = importer(runner, svc);
    const rows = [
      company({ name: 'QA-Faute', city: 'Paris' }),
      company({ name: 'Other', city: 'Lyon' }),
      company({ name: 'qa-faute', city: 'Lyon' }),
    ];
    for (const dryRun of [true, false]) {
      const report = await run(rows, dryRun);
      assert.equal(report.ok, false, `dryRun=${dryRun}: ${JSON.stringify(report.errors)}`);
      assert.deepEqual(report.errors, [{
        row: 4,
        column: 'name',
        message: "'qa-faute' is already on row 2. Keep one row per company.",
        code: 'CSV_COMPANY_NAME_DUPLICATE',
        params: { name: 'qa-faute', firstRow: 2 },
      }]);
    }
    assert.deepEqual(await storedCities(runner, tenantId), [], 'nothing is written');
  });
}

/** Each year block is optional. A year missing from the file leaves stored metrics. A year outside the window is ignored. */
async function testOptionalYearColumns() {
  await withCompanies('years', async (runner, tenantId, svc) => {
    const run = importer(runner, svc);
    const bare = await run([company({ name: 'Bare' })], true, BASE_HEADERS);
    assert.equal(bare.ok, true, `no metric columns: ${JSON.stringify(bare.errors)}`);
    assert.equal(bare.inserted, 1);

    const oneYearHeaders = [...BASE_HEADERS, ...yearHeaders([YEAR])];
    const loaded = await run([company({
      name: 'One year',
      [`headcount_${YEAR}`]: '8',
      [`it_users_${YEAR}`]: '2',
      [`turnover_${YEAR}`]: '1.5',
    })], false, oneYearHeaders);
    assert.equal(loaded.ok, true, `one year: ${JSON.stringify(loaded.errors)}`);
    assert.equal(loaded.inserted, 1);
    const written = await runner.query(
      `SELECT m.fiscal_year, m.headcount, m.it_users
         FROM companies c JOIN company_metrics m ON m.company_id = c.id
        WHERE c.tenant_id = $1 AND c.name = 'One year'`,
      [tenantId],
    );
    assert.deepEqual(written, [{ fiscal_year: YEAR, headcount: 8, it_users: 2 }]);

    // A year of metrics alone changes: an update, so Kad's card is never "nothing to import" for it
    // (lot I2 of 26.11.9); the same year again is unchanged.
    const year = (headcount: string) => company({
      name: 'One year', [`headcount_${YEAR}`]: headcount, [`it_users_${YEAR}`]: '2', [`turnover_${YEAR}`]: '1.5',
    });
    const metricOnly = await run([year('9')], true, oneYearHeaders);
    assert.deepEqual([metricOnly.ok, metricOnly.inserted, metricOnly.updated, metricOnly.unchanged], [true, 0, 1, 0], JSON.stringify(metricOnly.errors));
    const sameYear = await run([year('8')], true, oneYearHeaders);
    assert.deepEqual([sameYear.ok, sameYear.inserted, sameYear.updated, sameYear.unchanged], [true, 0, 0, 1], JSON.stringify(sameYear.errors));

    const again = await run([company({ name: 'One year', notes: 'Later' })], false, BASE_HEADERS);
    assert.equal(again.ok, true, `year absent on update: ${JSON.stringify(again.errors)}`);
    assert.equal(again.updated, 1);
    const still = await runner.query(
      `SELECT m.fiscal_year, m.headcount FROM companies c JOIN company_metrics m ON m.company_id = c.id
        WHERE c.tenant_id = $1 AND c.name = 'One year'`,
      [tenantId],
    );
    assert.deepEqual(still, [{ fiscal_year: YEAR, headcount: 8 }], 'an absent year leaves the stored metric');

    const extraHeaders = [...BASE_HEADERS, 'headcount_2031', 'turnover_2031'];
    const extra = await run([company({ name: 'Outside', headcount_2031: '9', turnover_2031: '3' })], true, extraHeaders);
    assert.equal(extra.ok, true, `outside window: ${JSON.stringify(extra.errors)}`);
    assert.deepEqual([...(extra.ignoredColumns ?? [])].sort(), ['headcount_2031', 'turnover_2031']);

    const partial = await run(
      [company({ name: 'Partial', [`headcount_${YEAR}`]: '1' })],
      true,
      [...BASE_HEADERS, `headcount_${YEAR}`],
    );
    // A year's columns may come one at a time (lot I4 of 26.11.9): the absent ones are never written.
    assert.equal(partial.ok, true, `a partial year block loads: ${JSON.stringify(partial.errors)}`);
    const headcountOnly = await run([company({ name: 'One year', [`headcount_${YEAR}`]: '10' })], false, [...BASE_HEADERS, `headcount_${YEAR}`]);
    assert.equal(headcountOnly.ok, true, JSON.stringify(headcountOnly.errors));
    const kept = await runner.query(
      `SELECT m.headcount, m.it_users, m.turnover::float AS turnover FROM companies c JOIN company_metrics m ON m.company_id = c.id
        WHERE c.tenant_id = $1 AND c.name = 'One year'`,
      [tenantId],
    );
    assert.deepEqual(kept, [{ headcount: 10, it_users: 2, turnover: 1.5 }], 'the absent columns of a year keep the stored values');

    const missingName = await run([company({ name: 'X' })], true, BASE_HEADERS.filter((header) => header !== 'name'));
    assert.equal(missingName.ok, false);
    assert.equal(missingName.errors[0]?.code, 'CSV_HEADER_MISSING_COLUMNS');
    assert.match(missingName.errors[0]?.message ?? '', /name/);
  });
}

/** The template carries one fictional company, enabled, with metrics for the list year only. */
async function testTemplateExampleRow() {
  await withCompanies('template', async (runner, _tenantId, svc) => {
    const english = await svc.exportCsv('template', { manager: runner.manager, language: 'en', year: YEAR });
    const lines = english.content.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    assert.equal(lines.length, 2, english.content);
    const headers = lines[0].split(',');
    const cells = lines[1].split(',');
    const at = (column: string) => cells[headers.indexOf(column)];
    assert.equal(at('name'), 'Example Company');
    assert.equal(at('country_iso'), 'FR');
    assert.equal(at('city'), 'Paris');
    assert.equal(at('base_currency'), 'EUR');
    assert.equal(at('status'), 'enabled');
    assert.equal(at(`headcount_${YEAR}`), '120');
    assert.equal(at(`it_users_${YEAR}`), '40');
    assert.equal(at(`turnover_${YEAR}`), '12.5');
    assert.equal(at(`headcount_${YEAR - 1}`), '');
    assert.equal(at(`turnover_${YEAR + 1}`), '');

    const french = await svc.exportCsv('template', { manager: runner.manager, language: 'fr', year: YEAR });
    assert.match(french.content, /Example Company;FR;/);
    assert.match(french.content, /;enabled;/);
    assert.match(french.content, /;12,5(;|$)/);
  });
}

void runSpecs('companies csv import', [
  ['a blank city is refused at the check, like the other required columns', testBlankCityRefused],
  ['a company without a city loads back from its export', testCompanyWithoutCityLoadsBack],
  ['metrics for a frozen year are refused at the check', testFrozenYearRefusedAtCheck],
  ['two rows with the same name are refused at the check', testDuplicateNameInFile],
  ['metric year columns are optional and a year outside the window is ignored', testOptionalYearColumns],
  ['the template has one example company', testTemplateExampleRow],
]);
