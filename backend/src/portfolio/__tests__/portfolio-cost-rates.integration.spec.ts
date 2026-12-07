// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import dataSource from '../../data-source';
import { dropRaceTenant, seed } from '../../spend/__tests__/race-harness';
import { AuditService } from '../../audit/audit.service';
import { RecordHistoryService } from '../../audit/record-history.service';
import { SettingsHistoryService } from '../../audit/settings-history/settings-history.service';
import { PortfolioCostRatesService } from '../portfolio-cost-rates.service';
import { TeamMemberConfigService } from '../team-member-config.service';
import { PortfolioEmploymentTypesService } from '../portfolio-employment-types.service';
import { inTenant, PERSON_RIGHTS, seedCostRates, settingsPolicy, type CostRatesSeed } from './cost-rates.fixtures';

// The daily rates of the portfolio costs, through the service, on a real database:
// - a contract type's rate and a person's own rate are written, read back, replaced; zero is a
//   rate (the person's days are not valued) and stays distinct from no rate (the person takes
//   their type's); clearing a person's rate brings them back to their type's;
// - each write has its audit row under `portfolio_cost_rates`, `record_id` the type or the
//   contributor, the target and the rate only (a person's row never carries `employment_type_id`),
//   the value really replaced; a write that changes nothing writes no row;
// - refusals: a rate that is not an amount of 0 or more with two decimals (400
//   `COST_RATE_INVALID`), a type or a contributor of another organisation or not a uuid (404);
// - the delete of a contributor deletes their own rate, and the delete of a contract type its
//   rate, each with its audit row;
// - the contributor's History tab reads a rate set, changed and removed, and the contract types
//   page's history a type's rate changed.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const service = new PortfolioCostRatesService();

type AuditRow = { table_name: string; record_id: string; action: string; before_json: any; after_json: any };

async function auditRows(seeded: CostRatesSeed): Promise<AuditRow[]> {
  return inTenant(seeded.tenantId, (runner) => runner.query(
    `SELECT table_name, record_id::text AS record_id, action, before_json, after_json
       FROM audit_log WHERE tenant_id = $1 AND table_name = 'portfolio_cost_rates' ORDER BY created_at, id`,
    [seeded.tenantId],
  ));
}

function write<T>(seeded: CostRatesSeed, fn: (opts: { manager: any; userId: string }) => Promise<T>): Promise<T> {
  return seed(seeded.tenantId, (runner) => fn({ manager: runner.manager, userId: seeded.persons.costsAdmin.id }));
}

function list(seeded: CostRatesSeed) {
  return inTenant(seeded.tenantId, (runner) => service.list(seeded.tenantId, runner.manager));
}

async function refusal(work: () => Promise<unknown>): Promise<{ status: number; code?: string }> {
  try {
    await work();
  } catch (error: any) {
    const response = typeof error?.getResponse === 'function' ? error.getResponse() : null;
    return { status: typeof error?.getStatus === 'function' ? error.getStatus() : 0, code: response?.code };
  }
  return assert.fail('the write was refused');
}

async function testWrites(seeded: CostRatesSeed) {
  const { tenantId, internal, alice, bob } = seeded;
  assert.deepEqual(await list(seeded), { currency: 'EUR', employment_types: [], contributors: [] }, 'no rate yet');

  await write(seeded, (opts) => service.setEmploymentTypeRate(tenantId, internal, { daily_rate: 450 }, opts));
  await write(seeded, (opts) => service.setEmploymentTypeRate(tenantId, internal, { daily_rate: 450 }, opts));
  await write(seeded, (opts) => service.setEmploymentTypeRate(tenantId, internal, { daily_rate: 480.5 }, opts));
  // Zero for Alice (her days are not valued), nothing for Bob (he takes his type's rate).
  const zero = await write(seeded, (opts) => service.setContributorRate(tenantId, alice.contributor, { daily_rate: 0 }, opts));
  assert.deepEqual(zero, { contributor_id: alice.contributor, user_id: alice.user, daily_rate: 0 });
  assert.deepEqual(await list(seeded), {
    currency: 'EUR',
    employment_types: [{ employment_type_id: internal, daily_rate: 480.5 }],
    contributors: [{ contributor_id: alice.contributor, user_id: alice.user, daily_rate: 0 }],
  }, 'zero is a rate; Bob has none of his own');

  await write(seeded, (opts) => service.setContributorRate(tenantId, alice.contributor, { daily_rate: 700 }, opts));
  const cleared = await write(seeded, (opts) => service.clearContributorRate(tenantId, alice.contributor, opts));
  assert.deepEqual(cleared, { contributor_id: alice.contributor, user_id: alice.user, daily_rate: null });
  // Clearing a person without a rate of their own writes nothing.
  await write(seeded, (opts) => service.clearContributorRate(tenantId, bob.contributor, opts));
  assert.deepEqual((await list(seeded)).contributors, [], 'Alice takes her type\'s rate again');

  assert.deepEqual((await auditRows(seeded)).map((row) => [row.record_id, row.action, row.before_json, row.after_json]), [
    [internal, 'create', null, { employment_type_id: internal, daily_rate: 450 }],
    [internal, 'update', { employment_type_id: internal, daily_rate: 450 }, { employment_type_id: internal, daily_rate: 480.5 }],
    [alice.contributor, 'create', null, { user_id: alice.user, daily_rate: 0 }],
    [alice.contributor, 'update', { user_id: alice.user, daily_rate: 0 }, { user_id: alice.user, daily_rate: 700 }],
    [alice.contributor, 'delete', { user_id: alice.user, daily_rate: 700 }, null],
  ], 'one audit row per change, by type or contributor; none for a write that changes nothing');
}

/**
 * The histories read those rows as a value set, changed, then cleared: on Alice's History tab, her
 * rate set (its value), changed (before and after), removed (before, then empty); on the contract
 * types page, the type's rate changed (before and after).
 */
async function testHistories(seeded: CostRatesSeed) {
  const { tenantId, alice } = seeded;
  const reader = seeded.persons.costsAdmin.id;
  const record = await inTenant(tenantId, (runner) => new RecordHistoryService().list(
    { tenantId, userId: reader, isAdmin: false, permissions: PERSON_RIGHTS.costsAdmin, manager: runner.manager },
    'portfolio_team_member_configs',
    alice.contributor,
    { limit: '100' },
  ));
  assert.deepEqual(record.items.filter((item) => item.subject.kind === 'cost_rate').map((item) => [item.action, item.changes]), [
    ['delete', [{ field: 'daily_rate', before: 700, after: null }]],
    ['update', [{ field: 'daily_rate', before: 0, after: 700 }]],
    ['create', [{ field: 'daily_rate', after: 0 }]],
  ], 'the contributor\'s history: set, changed, removed');

  const settings = await inTenant(tenantId, (runner) => new SettingsHistoryService(settingsPolicy()).list(
    { tenantId, userId: reader, manager: runner.manager } as any,
    'portfolio.settings-contract-types',
    'organization',
    { limit: '100' },
  ));
  assert.deepEqual(settings.items.filter((item) => item.table === 'portfolio_cost_rates').map((item) => [item.action, item.before, item.after]), [
    ['update', { employment_type_id: seeded.internal, daily_rate: 450 }, { employment_type_id: seeded.internal, daily_rate: 480.5 }],
    ['create', null, { employment_type_id: seeded.internal, daily_rate: 450 }],
  ], 'the contract types page\'s history: the type\'s rate set, then changed');
}

async function testRefusals(seeded: CostRatesSeed) {
  const { tenantId, internal, alice, foreign } = seeded;
  const before = (await auditRows(seeded)).length;
  const rates = await list(seeded);
  for (const body of [{ daily_rate: -1 }, { daily_rate: 1.234 }, { daily_rate: '400' }, { daily_rate: null }, {}, null, { daily_rate: Number.NaN }, { daily_rate: 1e13 }, { daily_rate: 1e-10 }, { daily_rate: 0.004 }]) {
    assert.deepEqual(await refusal(() => write(seeded, (opts) => service.setEmploymentTypeRate(tenantId, internal, body, opts))), { status: 400, code: 'COST_RATE_INVALID' }, `type: ${JSON.stringify(body)}`);
    assert.deepEqual(await refusal(() => write(seeded, (opts) => service.setContributorRate(tenantId, alice.contributor, body, opts))), { status: 400, code: 'COST_RATE_INVALID' }, `person: ${JSON.stringify(body)}`);
  }
  // Another organisation's type and contributor, under this organisation, and ids that are not uuids: not found.
  for (const id of [foreign.type, 'not-a-uuid']) {
    assert.equal((await refusal(() => write(seeded, (opts) => service.setEmploymentTypeRate(tenantId, id, { daily_rate: 1 }, opts)))).status, 404, `type ${id}`);
  }
  for (const id of [foreign.contributor, 'not-a-uuid']) {
    assert.equal((await refusal(() => write(seeded, (opts) => service.setContributorRate(tenantId, id, { daily_rate: 1 }, opts)))).status, 404, `contributor ${id}`);
    assert.equal((await refusal(() => write(seeded, (opts) => service.clearContributorRate(tenantId, id, opts)))).status, 404, `clear ${id}`);
  }
  // Nothing was written by the refusals.
  assert.equal((await auditRows(seeded)).length, before, 'no audit row');
  assert.deepEqual(await list(seeded), rates, 'no rate changed');
}

async function testContributorDelete(seeded: CostRatesSeed) {
  const { tenantId, bob } = seeded;
  await write(seeded, (opts) => service.setContributorRate(tenantId, bob.contributor, { daily_rate: 321 }, opts));
  const contributors = new TeamMemberConfigService(null as any, new AuditService(null as any), null as any, null as any);
  await seed(tenantId, (runner) => contributors.delete(bob.contributor, seeded.persons.portfolioAdmin.id, { manager: runner.manager }));
  const [{ n }] = await inTenant(tenantId, (runner) => runner.query(`SELECT count(*)::int AS n FROM portfolio_cost_rates WHERE tenant_id = $1 AND user_id = $2`, [tenantId, bob.user]));
  assert.equal(n, 0, 'the rate goes with its contributor');
  const last = (await auditRows(seeded)).at(-1);
  assert.deepEqual([last?.record_id, last?.action, last?.before_json, last?.after_json], [bob.contributor, 'delete', { user_id: bob.user, daily_rate: 321 }, null]);
}

/** Clearing a contract type's rate deletes it with its audit row; once gone, a clear writes nothing. */
async function testEmploymentTypeClear(seeded: CostRatesSeed) {
  const { tenantId, external, foreign } = seeded;
  await write(seeded, (opts) => service.setEmploymentTypeRate(tenantId, external, { daily_rate: 300 }, opts));
  const cleared = await write(seeded, (opts) => service.clearEmploymentTypeRate(tenantId, external, opts));
  assert.deepEqual(cleared, { employment_type_id: external, daily_rate: null });
  await write(seeded, (opts) => service.clearEmploymentTypeRate(tenantId, external, opts));
  assert.ok(!(await list(seeded)).employment_types.some((row) => row.employment_type_id === external), 'External has no rate');
  assert.deepEqual((await auditRows(seeded)).filter((row) => row.record_id === external).map((row) => [row.action, row.before_json, row.after_json]), [
    ['create', null, { employment_type_id: external, daily_rate: 300 }],
    ['delete', { employment_type_id: external, daily_rate: 300 }, null],
  ]);
  for (const id of [foreign.type, 'not-a-uuid']) {
    assert.equal((await refusal(() => write(seeded, (opts) => service.clearEmploymentTypeRate(tenantId, id, opts)))).status, 404, `clear type ${id}`);
  }
}

async function testEmploymentTypeDelete(seeded: CostRatesSeed) {
  const { tenantId } = seeded;
  const [{ id: freelance }] = await seed(tenantId, (runner) => runner.query(
    `INSERT INTO portfolio_employment_types (tenant_id, name, display_order) VALUES ($1, 'Freelance', 9) RETURNING id::text AS id`,
    [tenantId],
  ));
  await write(seeded, (opts) => service.setEmploymentTypeRate(tenantId, freelance, { daily_rate: 555 }, opts));
  await seed(tenantId, (runner) => new PortfolioEmploymentTypesService(null as any).delete(freelance, tenantId, { manager: runner.manager, userId: seeded.persons.portfolioAdmin.id }));
  assert.ok(!(await list(seeded)).employment_types.some((rate) => rate.employment_type_id === freelance), 'the rate goes with its type');
  const last = (await auditRows(seeded)).at(-1);
  assert.deepEqual([last?.record_id, last?.action, last?.before_json, last?.after_json], [freelance, 'delete', { employment_type_id: freelance, daily_rate: 555 }, null]);
}

/** A transaction of the tenant left open, for the races. */
async function openTransaction(tenantId: string) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return runner;
}

/**
 * A rate written while its target is deleted, on two connections: the delete waits for the write,
 * then deletes the rate with its audit row. No rate outlives its contributor or its type, and none
 * goes without an audit row.
 */
async function testRacesWithDeletes(seeded: CostRatesSeed) {
  const { tenantId } = seeded;
  const ids = await seed(tenantId, async (runner) => {
    const [user] = await runner.query(`SELECT id::text AS id FROM users WHERE id = $1`, [seeded.persons.costsMember.id]);
    const [contributor] = await runner.query(
      `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, item_number) VALUES ($1, $2, 90) RETURNING id::text AS id`,
      [tenantId, user.id],
    );
    const [type] = await runner.query(
      `INSERT INTO portfolio_employment_types (tenant_id, name, display_order) VALUES ($1, 'Race', 90) RETURNING id::text AS id`,
      [tenantId],
    );
    return { user: user.id as string, contributor: contributor.id as string, type: type.id as string };
  });
  const races: Array<[string, (manager: any) => Promise<unknown>, (manager: any) => Promise<unknown>, string]> = [
    [
      'contributor',
      (manager) => service.setContributorRate(tenantId, ids.contributor, { daily_rate: 777 }, { manager, userId: null }),
      (manager) => new TeamMemberConfigService(null as any, new AuditService(null as any), null as any, null as any).delete(ids.contributor, null, { manager }),
      ids.contributor,
    ],
    [
      'contract type',
      (manager) => service.setEmploymentTypeRate(tenantId, ids.type, { daily_rate: 555 }, { manager, userId: null }),
      (manager) => new PortfolioEmploymentTypesService(null as any).delete(ids.type, tenantId, { manager, userId: null }),
      ids.type,
    ],
  ];
  for (const [what, setRate, deleteTarget, recordId] of races) {
    const writer = await openTransaction(tenantId);
    const deleter = await openTransaction(tenantId);
    try {
      await setRate(writer.manager);
      const deleting = deleteTarget(deleter.manager).then(() => deleter.commitTransaction());
      await new Promise((resolve) => setTimeout(resolve, 300));
      await writer.commitTransaction();
      await deleting;
    } finally {
      if (writer.isTransactionActive) await writer.rollbackTransaction();
      if (deleter.isTransactionActive) await deleter.rollbackTransaction();
      await writer.release();
      await deleter.release();
    }
    const [{ n }] = await inTenant(tenantId, (runner) => runner.query(
      `SELECT count(*)::int AS n FROM portfolio_cost_rates WHERE tenant_id = $1 AND (user_id = $2 OR employment_type_id = $3)`,
      [tenantId, ids.user, ids.type],
    ));
    assert.equal(n, 0, `${what}: no rate outlives its target`);
    const rows = (await auditRows(seeded)).filter((row) => row.record_id === recordId).map((row) => row.action);
    assert.deepEqual(rows, ['create', 'delete'], `${what}: the rate's creation and deletion are audited`);
  }
}

async function run() {
  await dataSource.initialize();
  let seeded: CostRatesSeed | null = null;
  try {
    seeded = await seedCostRates('cost-rates');
    await testWrites(seeded);
    await testHistories(seeded);
    await testRefusals(seeded);
    await testContributorDelete(seeded);
    await testEmploymentTypeClear(seeded);
    await testEmploymentTypeDelete(seeded);
    await testRacesWithDeletes(seeded);
    console.log('portfolio-cost-rates.integration.spec: ok');
  } finally {
    if (seeded) {
      await dropRaceTenant(seeded.tenantId);
      await dropRaceTenant(seeded.foreignTenantId);
    }
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
