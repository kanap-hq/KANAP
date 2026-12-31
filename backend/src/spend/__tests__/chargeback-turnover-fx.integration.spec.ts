import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { companyChargebackExport, globalChargebackExport } from '../chargeback-report.export';
import { ChargebackReportService } from '../chargeback-report.service';
import { seedCompany } from './cost-center.fixtures';
import {
  assert,
  inRolledBackTransaction,
  repeat,
  runSpecs,
  seedLine,
  seedTenant,
} from './round-inputs.fixtures';

// The chargeback's turnover indicators are in the reporting currency: each company's turnover,
// entered in millions of its base currency, is converted at the year's rates with the rule of
// the report's amounts (the versions' frozen rate set, else the live rates of the year), so the
// IT costs vs turnover ratio and the global turnover never mix currencies.
// Fixture: Paris 0.07 M EUR, New York 0.035 M USD (USD at 0.9 live, 0.8 in the frozen set); one
// EUR line of 1,200 split 50/50.

const YEAR = 2034;

type Seed = { tenantId: string; paris: string; newYork: string; versionId: string };

async function seed(runner: QueryRunner): Promise<Seed> {
  const [{ current }] = await runner.query(`SELECT current_database() AS current`);
  assert.notEqual(current, 'appdb', 'this spec must not write the dev database');
  const tenantId = await seedTenant(runner, 'chargeback-fx');
  const { companyId: paris } = await seedCompany(runner, tenantId, 'Paris');
  const { companyId: newYork } = await seedCompany(runner, tenantId, 'New York');
  await runner.query(`UPDATE companies SET base_currency = 'EUR' WHERE id = $1`, [paris]);
  await runner.query(`UPDATE companies SET base_currency = 'USD' WHERE id = $1`, [newYork]);
  for (const [companyId, turnover] of [[paris, '0.07'], [newYork, '0.035']]) {
    await runner.query(
      `INSERT INTO company_metrics (tenant_id, company_id, fiscal_year, headcount, turnover) VALUES ($1, $2, $3, 10, $4)`,
      [tenantId, companyId, YEAR, turnover],
    );
  }
  const { itemId, versionId } = await seedLine(runner, 'opex', tenantId, YEAR, { planned: repeat('100', 12) });
  await runner.query(`UPDATE spend_items SET paying_company_id = $2 WHERE id = $1`, [itemId, paris]);
  return { tenantId, paris, newYork, versionId };
}

/** `rates`: `<rate set or live>:<year>:<currency>` to the rate into EUR; anything else is missing (rate 1). */
function fakeFx(rates: Record<string, number>) {
  return {
    resolveRates: async (_tenantId: string, lookups: any[]) => {
      const map = new Map<string, any>();
      for (const l of lookups) {
        const currency = String(l.sourceCurrency).toUpperCase();
        const key = `${l.rateSetId || 'live'}:${l.fiscalYear}:${currency}`;
        const rate = currency === 'EUR' ? 1 : rates[key];
        map.set(key, {
          rate: rate ?? 1, rateSetId: l.rateSetId ?? null, fiscalYear: l.fiscalYear, reportingCurrency: 'EUR',
          source: currency === 'EUR' ? 'identity' : rate != null ? 'live' : 'missing', capturedAt: null,
        });
      }
      return { settings: { reportingCurrency: 'EUR' }, map };
    },
    convertValue: (value: number, rate: number) => Math.round(value * rate * 100) / 100,
  };
}

/** Every version split 50/50 between Paris and New York. */
function service(seeded: Seed, rates: Record<string, number>) {
  const calculator = {
    computeForVersions: async (versions: Array<{ id: string }>) => new Map(versions.map((v) => [
      v.id,
      {
        resolvedMethod: 'manual_company',
        shares: [
          { company_id: seeded.paris, department_id: null, allocation_pct: 50 },
          { company_id: seeded.newYork, department_id: null, allocation_pct: 50 },
        ],
      },
    ])),
  };
  return new ChargebackReportService(undefined as any, calculator as any, fakeFx(rates) as any);
}

async function testTurnoverIndicatorsAreInTheReportingCurrency() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const svc = service(seeded, { [`live:${YEAR}:USD`]: 0.9 });
    const opts = { manager: runner.manager };

    const global = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, opts);
    const kpi = new Map(global.kpis.map((row) => [row.companyId, row]));
    assert.equal(kpi.get(seeded.paris)!.turnover, 70000);
    assert.equal(kpi.get(seeded.paris)!.costVsTurnoverPct, 0.86, '600 / 70,000');
    // 35,000 USD at 0.9: 31,500 EUR. Unconverted it read 600 / 35,000 = 1.71 %.
    assert.equal(kpi.get(seeded.newYork)!.turnover, 31500);
    assert.equal(kpi.get(seeded.newYork)!.turnoverRaw, 35000, 'the raw turnover stays in the base currency');
    assert.equal(kpi.get(seeded.newYork)!.costVsTurnoverPct, 1.9, '600 / 31,500');
    assert.deepEqual(global.warnings, []);

    const company = await svc.generateCompany(YEAR, 'budget', seeded.newYork, seeded.tenantId, opts);
    assert.equal(company.company.turnover, 31500);
    assert.equal(company.company.costVsTurnoverPct, 1.9);
    assert.equal(company.kpis[0].costVsTurnoverPct, 1.9);
    // The global turnover adds EUR to EUR: 70,000 + 31,500, not 70,000 + 35,000.
    assert.equal(company.globalKpi!.turnover, 101500);
    assert.equal(company.globalKpi!.costVsTurnoverPct, 1.18, '1,200 / 101,500');
  });
}

async function testFrozenVersionsConvertAtTheirRateSet() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const [set] = await runner.query(
      `INSERT INTO currency_rate_sets (tenant_id, fiscal_year, base_currency, rates) VALUES ($1, $2, 'EUR', '{"USD": 0.8}'::jsonb) RETURNING id`,
      [seeded.tenantId, YEAR],
    );
    await runner.query(`UPDATE spend_versions SET fx_rate_set_id = $2 WHERE id = $1`, [seeded.versionId, set.id]);
    const svc = service(seeded, { [`live:${YEAR}:USD`]: 0.9, [`${set.id}:${YEAR}:USD`]: 0.8 });

    const company = await svc.generateCompany(YEAR, 'budget', seeded.newYork, seeded.tenantId, { manager: runner.manager });
    assert.equal(company.company.turnover, 28000, '35,000 USD at the frozen 0.8');
    assert.equal(company.company.costVsTurnoverPct, 2.14, '600 / 28,000');
    assert.equal(company.globalKpi!.turnover, 98000);
  });
}

async function testMissingRateIsLeftOutWithAWarning() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const svc = service(seeded, {});
    const global = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, { manager: runner.manager });
    const newYork = global.kpis.find((row) => row.companyId === seeded.newYork)!;
    const paris = global.kpis.find((row) => row.companyId === seeded.paris)!;
    assert.equal(newYork.turnover, null, 'no rate: left out of the reporting-currency turnover');
    assert.equal(newYork.turnoverRaw, 35000, 'the raw turnover stays in the base currency');
    assert.equal(newYork.costVsTurnoverPct, null);
    assert.equal(paris.turnover, 70000);
    // The totals row follows the company report's group totals: Paris cost against Paris turnover.
    assert.equal(global.kpiTotals!.amount, 1200, 'the total cost keeps every company');
    assert.equal(Math.round(global.kpiTotals!.costVsTurnoverPct! * 100) / 100, 0.86, '600 / 70,000, not 1,200 / 70,000');
    assert.equal(newYork.amount, 600, 'New York receives its share of the costs');
    const ratioMissing = [{
      code: 'turnover_ratio_fx_missing',
      items: [{ companyId: seeded.newYork, companyName: 'New York', currency: 'USD', year: YEAR }],
      reportingCurrency: 'EUR',
    }];
    assert.deepEqual(global.warnings, ratioMissing, 'only the ratio is missing: no company is left out of a split');
    const company = await svc.generateCompany(YEAR, 'budget', seeded.newYork, seeded.tenantId, { manager: runner.manager });
    assert.equal(company.company.turnover, null);
    assert.equal(company.globalKpi!.turnover, 70000, 'the global turnover leaves out the company without a rate');
    assert.equal(company.globalKpi!.amount, 1200, 'the global cost keeps every company');
    assert.equal(company.globalKpi!.costVsTurnoverPct, 0.86, 'the ratio sets Paris cost (600) against Paris turnover (70,000) alone');
    assert.equal(company.company.total, 600);
    assert.deepEqual(company.warnings, ratioMissing, 'the company report: the same warning, once');
  });
}

// One line split by turnover leaves New York out, another gives it its share: two facts, two warnings.
async function testASplitAndARatioWithoutARate() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const { itemId, versionId: byTurnover } = await seedLine(runner, 'opex', seeded.tenantId, YEAR, { planned: repeat('10', 12) }, 2);
    await runner.query(`UPDATE spend_items SET paying_company_id = $2 WHERE id = $1`, [itemId, seeded.paris]);
    const items = [{ companyId: seeded.newYork, companyName: 'New York', currency: 'USD', year: YEAR }];
    const leftOut = { code: 'turnover_fx_missing' as const, items, reportingCurrency: 'EUR' };
    const share = (company_id: string, allocation_pct: number) => ({ company_id, department_id: null, allocation_pct });
    const svc = new ChargebackReportService(undefined as any, {
      computeForVersions: async (versions: Array<{ id: string }>) => new Map(versions.map((v) => [
        v.id,
        v.id === byTurnover
          ? { resolvedMethod: 'turnover', shares: [share(seeded.paris, 100)], warning: leftOut }
          : { resolvedMethod: 'manual_company', shares: [share(seeded.paris, 50), share(seeded.newYork, 50)] },
      ])),
    } as any, fakeFx({}) as any);
    const expected = [leftOut, { ...leftOut, code: 'turnover_ratio_fx_missing' }];
    const opts = { manager: runner.manager };
    const global = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, opts);
    assert.equal(global.companies.find((row) => row.companyId === seeded.newYork)!.amount, 600);
    assert.deepEqual(global.warnings, expected, 'the global report');
    const company = await svc.generateCompany(YEAR, 'budget', seeded.newYork, seeded.tenantId, opts);
    assert.deepEqual(company.warnings, expected, 'the company report');
  });
}

// A company without a cost has no ratio to miss: neither the one that pays, nor one the report does not name.
async function testACompanyWithoutACostGivesNoRatioWarning() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const svc = service(seeded, { [`live:${YEAR}:USD`]: 0.9 });
    const opts = { manager: runner.manager };
    const { companyId: holding } = await seedCompany(runner, seeded.tenantId, 'Holding');
    await runner.query(`UPDATE companies SET base_currency = 'JPY' WHERE id = $1`, [holding]);
    await runner.query(
      `INSERT INTO company_metrics (tenant_id, company_id, fiscal_year, headcount, turnover) VALUES ($1, $2, $3, 5, 0.1)`,
      [seeded.tenantId, holding, YEAR],
    );
    assert.deepEqual((await svc.generateCompany(YEAR, 'budget', holding, seeded.tenantId, opts)).warnings, [], 'a company outside the report');

    await runner.query(`UPDATE spend_items SET paying_company_id = $2 WHERE tenant_id = $1`, [seeded.tenantId, holding]);
    const global = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, opts);
    assert.equal(global.companies.find((row) => row.companyId === holding)!.paid, 1200);
    assert.deepEqual(global.warnings, [], 'the global report');
    const company = await svc.generateCompany(YEAR, 'budget', holding, seeded.tenantId, opts);
    assert.equal(company.company.turnover, null);
    assert.deepEqual(company.warnings, [], 'its own report');
  });
}

// A holding that pays the line and consumes nothing is in the companies table, so the nets add up to
// zero; the indicators keep the companies that consume, the same totals in both reports.
async function testACompanyThatOnlyPays() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const opts = { manager: runner.manager };
    const svc = service(seeded, { [`live:${YEAR}:USD`]: 0.9 });
    const before = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, opts);
    const { companyId: holding } = await seedCompany(runner, seeded.tenantId, 'Holding');
    await runner.query(
      `INSERT INTO company_metrics (tenant_id, company_id, fiscal_year, headcount, it_users, turnover) VALUES ($1, $2, $3, 5, 5, 0.1)`,
      [seeded.tenantId, holding, YEAR],
    );
    await runner.query(`UPDATE spend_items SET paying_company_id = $2 WHERE tenant_id = $1`, [seeded.tenantId, holding]);

    const global = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, opts);
    const row = global.companies.find((entry) => entry.companyId === holding);
    assert.deepEqual([row?.companyName, row?.amount, row?.paid, row?.net, row?.share], ['Holding', 0, 1200, -1200, 0]);
    assert.equal(global.companies.reduce((sum, entry) => sum + entry.net, 0), 0, 'the nets add up to zero');
    assert.deepEqual(global.kpis, before.kpis, 'the indicators keep the companies that consume');
    assert.deepEqual(global.kpiTotals, before.kpiTotals);
    const { globalKpi } = await svc.generateCompany(YEAR, 'budget', seeded.paris, seeded.tenantId, opts);
    assert.deepEqual(
      [globalKpi!.amount, globalKpi!.headcount, globalKpi!.itUsers, globalKpi!.turnover, globalKpi!.costPerUser, globalKpi!.costVsTurnoverPct],
      [1200, 20, null, 101500, 60, 1.18],
      'the company report: the same group totals',
    );
  });
}

// New York has no IT users, then no headcount: its cost (600) leaves that ratio only. The global report,
// the group figures of the company report and the last row of both exported tables give the same value.
async function testACompanyWithoutAFigureLeavesItsRatio() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const svc = service(seeded, { [`live:${YEAR}:USD`]: 0.9 });
    const opts = { manager: runner.manager };
    const metrics = (companyId: string, headcount: number, itUsers: number | null) => runner.query(
      `UPDATE company_metrics SET headcount = $3, it_users = $4 WHERE tenant_id = $1 AND company_id = $2`,
      [seeded.tenantId, companyId, headcount, itUsers],
    );
    await metrics(seeded.paris, 10, 5);
    for (const [who, headcount, itUsers, costPerUser, costPerItUser] of [
      ['no IT users', 10, null, 60, 120],
      ['zero IT users', 10, 0, 60, 120],
      ['no headcount', 0, 5, 60, 120],
    ] as const) {
      await metrics(seeded.newYork, headcount, itUsers);
      const expected = [1200, costPerUser, costPerItUser];
      const global = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, opts);
      const totals = global.kpiTotals!;
      assert.deepEqual([totals.amount, totals.costPerUser, totals.costPerItUser], expected, `${who}: the global report`);
      const company = await svc.generateCompany(YEAR, 'budget', seeded.paris, seeded.tenantId, opts);
      const group = company.globalKpi!;
      assert.deepEqual([group.amount, group.costPerUser, group.costPerItUser], expected, `${who}: the group figures of the company report`);
      const options = { language: 'en' as const, columnName: 'Budget', limited: false };
      for (const file of [globalChargebackExport(global, options), companyChargebackExport(company, options)]) {
        const [footer] = file.tables.find((table) => table.key === 'kpis')!.footer!;
        assert.deepEqual([footer[1], footer[6], footer[7]].map((cell: any) => Number(cell?.value)), expected, `${who}: the exported table of ${file.fileBase}`);
      }
    }
  });
}

async function testAYearWithoutALineReadsInTheReportingCurrency() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    const fx = { ...fakeFx({}), resolveRates: async () => ({ settings: { reportingCurrency: 'CHF' }, map: new Map() }) };
    const svc = new ChargebackReportService(undefined as any, undefined as any, fx as any);
    const opts = { manager: runner.manager };
    assert.equal((await svc.generateGlobal(YEAR + 1, 'budget', seeded.tenantId, opts)).reportingCurrency, 'CHF');
    assert.equal((await svc.generateCompany(YEAR + 1, 'budget', seeded.paris, seeded.tenantId, opts)).reportingCurrency, 'CHF');
  });
}

async function testAVersionNotCountedGivesNoWarning() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seed(runner);
    // A second line with nothing in the year: the report does not count it.
    const { versionId: empty } = await seedLine(runner, 'opex', seeded.tenantId, YEAR, {}, 2);
    const jpy = {
      code: 'turnover_fx_missing' as const,
      items: [{ companyId: 'osaka', companyName: 'Osaka', currency: 'JPY', year: YEAR }],
      reportingCurrency: 'EUR',
    };
    const shares = [{ company_id: seeded.paris, department_id: null, allocation_pct: 100 }];
    const svc = new ChargebackReportService(undefined as any, {
      computeForVersions: async (versions: Array<{ id: string }>) => new Map(versions.map((v) => [
        v.id,
        // Only the empty line's split counted a turnover without a rate.
        { resolvedMethod: 'turnover', shares, warning: v.id === empty ? jpy : null },
      ])),
    } as any, fakeFx({ [`live:${YEAR}:USD`]: 0.9 }) as any);
    const global = await svc.generateGlobal(YEAR, 'budget', seeded.tenantId, { manager: runner.manager });
    assert.equal(global.total, 1200);
    assert.deepEqual(global.warnings, [], 'the warning of a version the report does not count is not shown');

    const counted = new ChargebackReportService(undefined as any, {
      computeForVersions: async (versions: Array<{ id: string }>) => new Map(versions.map((v) => [
        v.id,
        { resolvedMethod: 'turnover', shares, warning: v.id === seeded.versionId ? jpy : null },
      ])),
    } as any, fakeFx({ [`live:${YEAR}:USD`]: 0.9 }) as any);
    const report = await counted.generateGlobal(YEAR, 'budget', seeded.tenantId, { manager: runner.manager });
    assert.deepEqual(report.warnings, [jpy], 'the warning of a counted version is shown');
  });
}

void runSpecs('chargeback-turnover-fx.integration.spec', [
  ['testACompanyThatOnlyPays', testACompanyThatOnlyPays],
  ['testACompanyWithoutAFigureLeavesItsRatio', testACompanyWithoutAFigureLeavesItsRatio],
  ['testAYearWithoutALineReadsInTheReportingCurrency', testAYearWithoutALineReadsInTheReportingCurrency],
  ['testAVersionNotCountedGivesNoWarning', testAVersionNotCountedGivesNoWarning],
  ['testTurnoverIndicatorsAreInTheReportingCurrency', testTurnoverIndicatorsAreInTheReportingCurrency],
  ['testFrozenVersionsConvertAtTheirRateSet', testFrozenVersionsConvertAtTheirRateSet],
  ['testMissingRateIsLeftOutWithAWarning', testMissingRateIsLeftOutWithAWarning],
  ['testASplitAndARatioWithoutARate', testASplitAndARatioWithoutARate],
  ['testACompanyWithoutACostGivesNoRatioWarning', testACompanyWithoutACostGivesNoRatioWarning],
]);

// `dataSource` is imported so the CI runner schedules this spec on the database lane.
void dataSource;
