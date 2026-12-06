// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { DataSource, QueryRunner } from 'typeorm';
import appDataSource from '../../data-source';
import { AllocationCalculatorService } from '../allocation-calculator.service';
import { bulkUpsertAllocations } from '../allocation-save';
import { seedCompany } from './cost-center.fixtures';
import { captureAudit, seedItem, seedTenant, seedVersion } from './round-inputs.fixtures';

/**
 * A manual split is weighted in the reference order of its family (`inReferenceOrder`, the
 * reference then the id): the last company or the last department of that order takes the rounding
 * remainder. The same selection sent in two orders stores the same percentages, and what the
 * calculator computes afterwards equals what is stored, row by row.
 *
 * Three companies and three departments with one headcount each: 100/3 leaves 0.0001 to the last of
 * the order, so a split that followed the order of the request's rows would show it here.
 */

const dataSource = new DataSource({ ...(appDataSource.options as any), poolSize: 2 });
const YEAR = 2026;

type Keyed = { key: string; pct: number };

const keyed = (companyId: string, departmentId: string | null, pct: number): Keyed => ({ key: `${companyId}:${departmentId ?? ''}`, pct });
const byKey = (rows: Keyed[]): Record<string, number> => Object.fromEntries(rows.map((row) => [row.key, row.pct]));
const ordered = (rows: Keyed[]): Keyed[] => [...rows].sort((a, b) => a.key.localeCompare(b.key));

function calculator() {
  return new AllocationCalculatorService(undefined as any, undefined as any, undefined as any, undefined as any);
}

/** The rows the version holds, however they were stored. */
async function storedRows(runner: QueryRunner, tenantId: string, versionId: string): Promise<Keyed[]> {
  const rows = await runner.query(
    `SELECT company_id, department_id, allocation_pct::text AS pct FROM spend_allocations
      WHERE tenant_id = $1 AND version_id = $2`,
    [tenantId, versionId],
  );
  return ordered(rows.map((row: any) => keyed(row.company_id, row.department_id, Number(row.pct))));
}

/** What the calculator makes of the version, as the Allocations tab shows it. */
async function computedRows(runner: QueryRunner, tenantId: string, versionId: string): Promise<Keyed[]> {
  const [version] = await runner.query(
    `SELECT id, tenant_id, budget_year, allocation_method, fx_rate_set_id FROM spend_versions WHERE tenant_id = $1 AND id = $2`,
    [tenantId, versionId],
  );
  const computation = await calculator().computeForVersions([version as any], { manager: runner.manager, tenantId });
  const shares = computation.get(versionId)?.shares ?? [];
  return ordered(shares.map((share) => keyed(share.company_id, share.department_id, Number(share.allocation_pct))));
}

/** A version of an OPEX line, allocated by `method`. */
async function versionOf(runner: QueryRunner, tenantId: string, method: string, number: number): Promise<string> {
  const itemId = await seedItem(runner, 'opex', tenantId, number, `Split order ${method}`);
  const versionId = await seedVersion(runner, 'opex', tenantId, itemId, YEAR);
  await runner.query(`UPDATE spend_versions SET allocation_method = $2, allocation_driver = 'headcount' WHERE id = $1`, [versionId, method]);
  return versionId;
}

async function save(runner: QueryRunner, tenantId: string, versionId: string, rows: Array<{ company_id: string; department_id: string | null }>) {
  await bulkUpsertAllocations(
    { manager: runner.manager, audit: captureAudit() as any, calculator: calculator() as any },
    'opex' as any, tenantId, versionId, rows as any, null,
  );
}

/** The three companies of the tenant, in reference order, one headcount each for the year. */
async function seedCompanies(runner: QueryRunner, tenantId: string): Promise<string[]> {
  const ids: string[] = [];
  for (const name of ['Anvers', 'Bruxelles', 'Cambrage']) {
    const { companyId } = await seedCompany(runner, tenantId, name);
    ids.push(companyId);
    await runner.query(
      `INSERT INTO company_metrics (tenant_id, company_id, fiscal_year, headcount, it_users, turnover) VALUES ($1, $2, $3, 10, 10, 0)`,
      [tenantId, companyId, YEAR],
    );
  }
  return ids;
}

/** Three departments of the first company, in reference order, one headcount each for the year. */
async function seedDepartments(runner: QueryRunner, tenantId: string, companyId: string): Promise<string[]> {
  const ids: string[] = [];
  for (const name of ['Achats', 'Qualité', 'Douanes']) {
    const [department] = await runner.query(
      `INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $2, $3) RETURNING id`,
      [tenantId, companyId, name],
    );
    ids.push(String(department.id));
    await runner.query(
      `INSERT INTO department_metrics (tenant_id, department_id, fiscal_year, headcount) VALUES ($1, $2, $3, 10)`,
      [tenantId, department.id, YEAR],
    );
  }
  return ids;
}

/** One manual split stored twice, the second time with the same selection in another order. */
async function sameSplitInTwoOrders(runner: QueryRunner, tenantId: string, method: string, rows: Array<{ company_id: string; department_id: string | null }>) {
  const first = await versionOf(runner, tenantId, method, 1);
  const second = await versionOf(runner, tenantId, method, 2);
  await save(runner, tenantId, first, rows);
  await save(runner, tenantId, second, [...rows].reverse());

  const storedFirst = await storedRows(runner, tenantId, first);
  const storedSecond = await storedRows(runner, tenantId, second);
  assert.deepEqual(byKey(storedSecond), byKey(storedFirst), `the same ${method} selection stores the same percentages in another order`);
  for (const versionId of [first, second]) {
    assert.deepEqual(await computedRows(runner, tenantId, versionId), storedFirst, `what the calculator computes is what ${method} stores`);
  }
  return storedFirst;
}

async function testCompanySplit() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = await seedTenant(runner, 'split-order');
    const [anvers, bruxelles, cambrage] = await seedCompanies(runner, tenantId);
    // The request sends the selection out of reference order: the rest must still go to Cambrage (COMP-3).
    const stored = await sameSplitInTwoOrders(runner, tenantId, 'manual_company', [
      { company_id: cambrage, department_id: null },
      { company_id: anvers, department_id: null },
      { company_id: bruxelles, department_id: null },
    ]);
    assert.deepEqual(byKey(stored), { [`${anvers}:`]: 33.3333, [`${bruxelles}:`]: 33.3333, [`${cambrage}:`]: 33.3334 });
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function testDepartmentSplit() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = await seedTenant(runner, 'split-order-dept');
    const companies = await seedCompanies(runner, tenantId);
    const [achats, qualite, douanes] = await seedDepartments(runner, tenantId, companies[0]);
    const stored = await sameSplitInTwoOrders(runner, tenantId, 'manual_department', [
      { company_id: companies[0], department_id: douanes },
      { company_id: companies[0], department_id: achats },
      { company_id: companies[0], department_id: qualite },
    ]);
    assert.deepEqual(byKey(stored), {
      [`${companies[0]}:${achats}`]: 33.3333,
      [`${companies[0]}:${qualite}`]: 33.3333,
      [`${companies[0]}:${douanes}`]: 33.3334,
    });
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for allocation-split-order.integration.spec.ts.');
  await dataSource.initialize();
  try {
    await testCompanySplit();
    await testDepartmentSplit();
    console.log('allocation-split-order.integration.spec: ok');
  } finally {
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});