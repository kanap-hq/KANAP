import * as assert from 'node:assert/strict';
import { EntityManager } from 'typeorm';
import { AllocationSplitError } from '../allocation-distribution';
import { AllocationCalculatorService } from '../allocation-calculator.service';
import { AllocationRule } from '../allocation-rule.entity';
import { SpendAllocation } from '../spend-allocation.entity';
import { Company } from '../../companies/company.entity';
import { CompanyMetric } from '../../companies/company-metric.entity';
import { Department } from '../../departments/department.entity';
import { DepartmentMetric } from '../../departments/department-metric.entity';

/**
 * The turnover driver weighs each company's turnover in the reporting currency, at the rates of
 * the allocated version (its frozen rate set, else the live rates of its year), as the version
 * amounts are converted. Fixture: 70 M EUR (Paris) and 35 M USD (New York), USD at 0.9 live and
 * 0.8 in the frozen set `set-1`.
 */

const TENANT = 't1';

/** The rows whose `key` is in the `In(...)` of `where[key]`, when the query names one. */
function byIds(list: any[], where: any, key: string) {
  const ids = where?.[key]?.value;
  return Array.isArray(ids) ? list.filter((row) => ids.includes(row[key])) : list;
}

/** The rows in the `order` of the find, the way PostgreSQL sorts them (each column in turn). */
function ordered(rows: any[], order?: Record<string, 'ASC' | 'DESC'>): any[] {
  if (!order) return rows;
  const keys = Object.keys(order);
  return [...rows].sort((a, b) => {
    for (const key of keys) {
      const left = a[key] ?? null;
      const right = b[key] ?? null;
      if (left === right) continue;
      const cmp = left == null ? 1 : right == null ? -1 : left < right ? -1 : 1;
      return order[key] === 'DESC' ? -cmp : cmp;
    }
    return 0;
  });
}

function fakeManager(rows: {
  companies: any[];
  metrics: any[];
  allocations?: any[];
  rules?: any[];
  departments?: any[];
  departmentMetrics?: any[];
}) {
  return {
    getRepository: (entity: unknown) => ({
      find: async (opts?: { where?: any; order?: Record<string, 'ASC' | 'DESC'> }) => {
        if (entity === Company) return ordered(byIds(rows.companies, opts?.where, 'id'), opts?.order);
        if (entity === CompanyMetric) return byIds(rows.metrics, opts?.where, 'company_id');
        if (entity === Department) return ordered(byIds(rows.departments ?? [], opts?.where, 'id'), opts?.order);
        if (entity === DepartmentMetric) return byIds(rows.departmentMetrics ?? [], opts?.where, 'department_id');
        if (entity === SpendAllocation) return rows.allocations ?? [];
        if (entity === AllocationRule) return rows.rules ?? [];
        throw new Error(`unexpected repository ${String((entity as any)?.name)}`);
      },
    }),
  } as unknown as EntityManager;
}

function fakeFx(reportingCurrency: string, rates: Record<string, number>) {
  const calls: any[] = [];
  return {
    calls,
    resolveRates: async (tenantId: string, lookups: any[]) => {
      calls.push({ tenantId, lookups });
      const map = new Map<string, any>();
      for (const l of lookups) {
        const currency = String(l.sourceCurrency).toUpperCase();
        const key = `${l.rateSetId || 'live'}:${l.fiscalYear}:${currency}`;
        const same = currency === reportingCurrency;
        const rate = same ? 1 : rates[key];
        map.set(key, {
          rate: rate ?? 1, rateSetId: l.rateSetId ?? null, fiscalYear: l.fiscalYear, reportingCurrency,
          source: same ? 'identity' : rate != null ? 'live' : 'missing', capturedAt: null,
        });
      }
      return { map, settings: { reportingCurrency } };
    },
  };
}

const companies = [
  { id: 'paris', name: 'Paris', tenant_id: TENANT, base_currency: 'EUR', disabled_at: null },
  { id: 'newyork', name: 'New York', tenant_id: TENANT, base_currency: 'USD', disabled_at: null },
];
const metrics = [
  { company_id: 'paris', fiscal_year: 2026, headcount: 100, it_users: 80, turnover: '70' },
  { company_id: 'newyork', fiscal_year: 2026, headcount: 100, it_users: 20, turnover: '35' },
];

function version(id: string, extra: Record<string, unknown> = {}) {
  return { id, tenant_id: TENANT, budget_year: 2026, allocation_method: 'turnover', allocation_driver: 'turnover', fx_rate_set_id: null, ...extra } as any;
}

function calculator(fx: any) {
  return new AllocationCalculatorService(undefined as any, undefined as any, undefined as any, undefined as any, fx);
}

function pct(shares: Array<{ company_id: string; allocation_pct: number }>) {
  return Object.fromEntries(shares.map((s) => [s.company_id, s.allocation_pct]));
}

async function testTurnoverSharesUseTheReportingCurrency() {
  const fx = fakeFx('EUR', { 'live:2026:USD': 0.9, 'set-1:2026:USD': 0.8 });
  const result = await calculator(fx).computeForVersions(
    [version('live'), version('frozen', { fx_rate_set_id: 'set-1' })],
    { manager: fakeManager({ companies, metrics }), tenantId: TENANT },
  );
  const live = result.get('live')!;
  assert.equal(live.resolvedMethod, 'turnover');
  // Raw, 35 M USD weighed as 35 M EUR: 66.6667 / 33.3333. Converted: 70 / 101.5 and 31.5 / 101.5.
  assert.deepEqual(pct(live.shares), { paris: 68.9655, newyork: 31.0345 });
  assert.equal(live.warning, null);
  // The frozen version converts at its rate set: 35 × 0.8 = 28.
  assert.deepEqual(pct(result.get('frozen')!.shares), { paris: 71.4286, newyork: 28.5714 });
  // Rates read once per rate set and year, for the tenant of the call.
  assert.equal(fx.calls.length, 2);
  assert.ok(fx.calls.every((c) => c.tenantId === TENANT));
}

async function testManualCompanySelectionConvertsToo() {
  const fx = fakeFx('EUR', { 'live:2026:USD': 0.9 });
  const allocations = [
    { id: 'r1', tenant_id: TENANT, version_id: 'manual', company_id: 'paris', department_id: null, allocation_pct: '66.6667', is_system_generated: false },
    { id: 'r2', tenant_id: TENANT, version_id: 'manual', company_id: 'newyork', department_id: null, allocation_pct: '33.3333', is_system_generated: false },
  ];
  const result = await calculator(fx).computeForVersions(
    [version('manual', { allocation_method: 'manual_company', allocation_driver: 'turnover' })],
    { manager: fakeManager({ companies, metrics, allocations }), tenantId: TENANT },
  );
  assert.deepEqual(pct(result.get('manual')!.shares), { paris: 68.9655, newyork: 31.0345 });
}

async function testSameCurrencyNeedsNoRate() {
  const fx = fakeFx('EUR', {});
  const euroOnly = [companies[0], { ...companies[1], base_currency: 'EUR' }];
  const result = await calculator(fx).computeForVersions([version('v')], { manager: fakeManager({ companies: euroOnly, metrics }), tenantId: TENANT });
  assert.deepEqual(pct(result.get('v')!.shares), { paris: 66.6667, newyork: 33.3333 });
  assert.equal(result.get('v')!.warning, null);
}

async function testMissingRateLeavesTheCompanyOutWithAWarning() {
  const fx = fakeFx('EUR', {});
  const result = await calculator(fx).computeForVersions([version('v')], { manager: fakeManager({ companies, metrics }), tenantId: TENANT });
  const v = result.get('v')!;
  // Paris keeps the whole split. New York is left out, and the user is told.
  assert.deepEqual(pct(v.shares), { paris: 100 });
  assert.equal(v.error, null);
  assert.deepEqual(v.warning, {
    code: 'turnover_fx_missing',
    items: [{ companyId: 'newyork', companyName: 'New York', currency: 'USD', year: 2026 }],
    reportingCurrency: 'EUR',
  });
}

/** No company of the split has a rate: the driver total is 0, so the split is even, and the warning stays. */
async function testAllMissingRatesSplitEvenly() {
  const fx = fakeFx('EUR', {});
  const both = [
    { ...companies[0], base_currency: 'JPY' },
    companies[1],
  ];
  const result = await calculator(fx).computeForVersions([version('v')], { manager: fakeManager({ companies: both, metrics }), tenantId: TENANT });
  const v = result.get('v')!;
  assert.deepEqual(pct(v.shares), { paris: 50, newyork: 50 });
  assert.deepEqual(v.warning?.items.map((item) => [item.companyId, item.currency]), [['paris', 'JPY'], ['newyork', 'USD']]);
}

async function testManualSelectionDropsTheCompanyWithoutARate() {
  const fx = fakeFx('EUR', {});
  const allocations = [
    { id: 'r1', tenant_id: TENANT, version_id: 'manual', company_id: 'paris', department_id: null, allocation_pct: '50', is_system_generated: false },
    { id: 'r2', tenant_id: TENANT, version_id: 'manual', company_id: 'newyork', department_id: null, allocation_pct: '50', is_system_generated: false },
  ];
  const result = await calculator(fx).computeForVersions(
    [version('manual', { allocation_method: 'manual_company', allocation_driver: 'turnover' })],
    { manager: fakeManager({ companies, metrics, allocations }), tenantId: TENANT },
  );
  assert.deepEqual(pct(result.get('manual')!.shares), { paris: 100, newyork: 0 });
  assert.equal(result.get('manual')!.warning?.items[0].companyId, 'newyork');

  const bothUsd = companies.map((company) => ({ ...company, base_currency: 'USD' }));
  await assert.rejects(
    () => calculator(fx).computeForVersions(
      [version('manual', { allocation_method: 'manual_company', allocation_driver: 'turnover' })],
      { manager: fakeManager({ companies: bothUsd, metrics, allocations }), tenantId: TENANT },
    ),
    (err: unknown) => err instanceof AllocationSplitError
      && (err.getResponse() as { code?: string }).code === 'turnover_fx_missing_all'
      && /No exchange rate from USD to EUR/.test(err.message)
      && err.warning.items.length === 2,
  );
  const suppressed = await calculator(fx).computeForVersions(
    [version('manual', { allocation_method: 'manual_company', allocation_driver: 'turnover' })],
    { manager: fakeManager({ companies: bothUsd, metrics, allocations }), tenantId: TENANT, suppressErrors: true },
  );
  assert.match(suppressed.get('manual')!.error ?? '', /No exchange rate from USD to EUR/);
  assert.equal(suppressed.get('manual')!.warning?.items.length, 2);
}

async function testOtherDriversReadNoRate() {
  const fx = fakeFx('EUR', {});
  const result = await calculator(fx).computeForVersions(
    [version('v', { allocation_method: 'it_users' })],
    { manager: fakeManager({ companies, metrics }), tenantId: TENANT },
  );
  assert.deepEqual(pct(result.get('v')!.shares), { paris: 80, newyork: 20 });
  assert.equal(fx.calls.length, 0);
}

async function testRatesAreReadOncePerRateSetAndYear() {
  const fx = fakeFx('EUR', { 'live:2026:USD': 0.9 });
  const tokyo = { id: 'tokyo', tenant_id: TENANT, base_currency: 'JPY', disabled_at: null };
  const rows = (versionId: string, companyIds: string[]) => companyIds.map((companyId, i) => ({
    id: `${versionId}-${i}`, tenant_id: TENANT, version_id: versionId, company_id: companyId, department_id: null, allocation_pct: '50', is_system_generated: false,
  }));
  const manual = { allocation_method: 'manual_company', allocation_driver: 'turnover' };
  const result = await calculator(fx).computeForVersions(
    [
      version('auto'),
      version('a', manual),
      version('b', manual),
      version('default', { allocation_method: 'default' }),
    ],
    {
      manager: fakeManager({
        companies: [...companies, tokyo],
        metrics: [...metrics, { company_id: 'tokyo', fiscal_year: 2026, headcount: 10, it_users: 5, turnover: '1000' }],
        allocations: [...rows('a', ['paris', 'newyork']), ...rows('b', ['newyork', 'tokyo'])],
        rules: [{ tenant_id: TENANT, fiscal_year: 2026, mode: 'manual_company', method: 'turnover', company_ids: ['paris', 'tokyo'] }],
      }),
      tenantId: TENANT,
    },
  );
  assert.equal(result.size, 4);
  assert.deepEqual(pct(result.get('a')!.shares), { paris: 68.9655, newyork: 31.0345 });
  // Two selections, the default selection and the automatic split of one (rate set, year): one read.
  assert.equal(fx.calls.length, 1);
  assert.deepEqual(fx.calls[0].lookups.map((l: any) => l.sourceCurrency).sort(), ['EUR', 'JPY', 'USD']);
}

/**
 * The last company of the split takes the rounding remainder, so the companies must be read in a
 * fixed order (their reference, then their id): the same companies, given in two orders, split the
 * same way company by company, and their percentages add up to 100.
 */
async function testTheSplitDoesNotFollowTheOrderOfTheRead() {
  const fx = fakeFx('EUR', {});
  // One headcount each: 100/3 rounds to 33.3333, so one company keeps the 0.0001 left.
  const three = [
    { id: 'cambrage', item_number: 3 },
    { id: 'anvers', item_number: 1 },
    { id: 'bruxelles', item_number: 2 },
  ].map((company) => ({ ...company, name: company.id, tenant_id: TENANT, base_currency: 'EUR', disabled_at: null }));
  const split = async (companies: any[]) => pct((await calculator(fx).computeForVersions(
    [version('v', { allocation_method: 'headcount' })],
    { manager: fakeManager({ companies, metrics: companies.map((c) => ({ company_id: c.id, fiscal_year: 2026, headcount: 10, it_users: 10, turnover: '1' })) }), tenantId: TENANT },
  )).get('v')!.shares);

  const forward = await split(three);
  const reversed = await split([...three].reverse());
  // Read in reference order: Anvers (1), Bruxelles (2), Cambrage (3), the last taking the rest.
  assert.deepEqual(forward, { anvers: 33.3333, bruxelles: 33.3333, cambrage: 33.3334 });
  assert.deepEqual(reversed, forward);
  const sum = Object.values(forward).reduce((acc, value) => acc + value, 0);
  assert.equal(Math.round(sum * 10000) / 10000, 100);
}

/**
 * The same for the departments of a manual split, whose weights followed the order of the
 * version's stored rows: the split is weighted in the order of the departments the read returns.
 */
async function testTheDepartmentSplitDoesNotFollowTheOrderOfTheRows() {
  const fx = fakeFx('EUR', {});
  const departments = [
    { id: 'douane', item_number: 3, company_id: 'paris' },
    { id: 'achat', item_number: 1, company_id: 'paris' },
    { id: 'qualite', item_number: 2, company_id: 'paris' },
  ];
  const split = async (order: string[]) => {
    const rows = order.map((departmentId, i) => ({
      id: `row-${i}`, tenant_id: TENANT, version_id: 'manual', company_id: 'paris',
      department_id: departmentId, allocation_pct: '33.3333', is_system_generated: false,
    }));
    const shares = (await calculator(fx).computeForVersions(
      [version('manual', { allocation_method: 'manual_department' })],
      {
        manager: fakeManager({
          companies: [companies[0]],
          metrics: [],
          departments,
          departmentMetrics: order.map((departmentId) => ({ department_id: departmentId, fiscal_year: 2026, headcount: 10 })),
          allocations: rows,
        }),
        tenantId: TENANT,
      },
    )).get('manual')!.shares;
    return Object.fromEntries(shares.map((share) => [share.department_id, share.allocation_pct]));
  };

  const forward = await split(['douane', 'achat', 'qualite']);
  // Douane holds reference 3, so it is last in the read and takes the rest, whichever order the
  // version's rows come in.
  assert.deepEqual(forward, { achat: 33.3333, qualite: 33.3333, douane: 33.3334 });
  assert.deepEqual(await split(['qualite', 'douane', 'achat']), forward);
}

Promise.resolve()
  .then(testTheSplitDoesNotFollowTheOrderOfTheRead)
  .then(testTheDepartmentSplitDoesNotFollowTheOrderOfTheRows)
  .then(testRatesAreReadOncePerRateSetAndYear)
  .then(testTurnoverSharesUseTheReportingCurrency)
  .then(testManualCompanySelectionConvertsToo)
  .then(testSameCurrencyNeedsNoRate)
  .then(testMissingRateLeavesTheCompanyOutWithAWarning)
  .then(testAllMissingRatesSplitEvenly)
  .then(testManualSelectionDropsTheCompanyWithoutARate)
  .then(testOtherDriversReadNoRate)
  .then(() => console.log('allocation-calculator-turnover-fx: ok'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
