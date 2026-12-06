// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditService } from '../../audit/audit.service';
import { AccountsService } from '../accounts.service';

// The quick search of the accounts list (`q`, the search box of the chart of accounts screen),
// against a real database, each test in a transaction that is rolled back:
// - a number is searched by its start: "62" finds 62, 621100 and 622100, never 162000 nor 706200;
//   a full number still finds that account alone;
// - a text is searched in what the name and the description contain, as before;
// - the quick search keeps the chart of accounts it is combined with;
// - another tenant's accounts are never read;
// - the consolidation number follows the same rule, and the consolidation status filter still
//   applies to it.

type Space = { tenantId: string; charts: { main: string; other: string }; consolidation: string };

async function inRolledBackTransaction(fn: (runner: QueryRunner) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await fn(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function asTenant(runner: QueryRunner, tenantId: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
}

/** A tenant with three charts: the two it works on, and one flagged as the consolidation chart. */
async function seedTenant(runner: QueryRunner, tag: string): Promise<Space> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `quick-search-${tag}-${tenantId.slice(0, 8)}`, `Account quick search ${tag}`],
  );
  await asTenant(runner, tenantId);
  const chart = async (code: string, consolidation: boolean) =>
    (await runner.query(
      `INSERT INTO chart_of_accounts (tenant_id, code, name, scope, is_consolidation) VALUES ($1, $2, $2, 'GLOBAL', $3) RETURNING id`,
      [tenantId, code, consolidation],
    ))[0].id;
  return {
    tenantId,
    charts: { main: await chart('FR-PCG', false), other: await chart('IFRS', false) },
    consolidation: await chart('CONS', true),
  };
}

type AccountSeed = {
  description?: string | null;
  consolidationNumber?: number | null;
};

async function seedAccount(
  runner: QueryRunner,
  space: Space,
  chartId: string,
  number: number,
  name: string,
  seed: AccountSeed = {},
): Promise<string> {
  await asTenant(runner, space.tenantId);
  return (await runner.query(
    `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name, description, consolidation_account_number)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [space.tenantId, chartId, number, name, seed.description ?? null, seed.consolidationNumber ?? null],
  ))[0].id;
}

function service() {
  return new AccountsService(undefined as any, new AuditService(undefined as any));
}

/** The numbers the list answers, with `listIds` agreeing on the count (the grid reads both). */
async function numbersFound(accounts: AccountsService, opts: { manager: QueryRunner['manager'] }, query: Record<string, unknown>) {
  const page = await accounts.list({ sort: 'account_number:ASC', limit: 50, ...query }, opts);
  const ids = await accounts.listIds({ sort: 'account_number:ASC', ...query }, opts);
  assert.equal(ids.total, page.total, `listIds agrees with list for ${JSON.stringify(query)}`);
  return page.items.map((item: any) => Number(item.account_number));
}

async function testNumberStartsWith() {
  await inRolledBackTransaction(async (runner) => {
    const space = await seedTenant(runner, 'number');
    await seedAccount(runner, space, space.charts.main, 62, 'Purchases on stock');
    await seedAccount(runner, space, space.charts.main, 621100, 'Subcontracting');
    await seedAccount(runner, space, space.charts.main, 622100, 'Other external services');
    await seedAccount(runner, space, space.charts.main, 162000, 'Financial charges');
    await seedAccount(runner, space, space.charts.main, 706200, 'Other purchases');
    await asTenant(runner, space.tenantId);
    const accounts = service();
    const opts = { manager: runner.manager };
    const query = { coaId: space.charts.main };

    assert.deepEqual(
      await numbersFound(accounts, opts, { ...query, q: '62' }),
      [62, 621100, 622100],
      'a number is searched by its start',
    );
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: '6211' }), [621100]);
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: '622100' }), [622100], 'a full number finds that account');
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: '7062' }), [706200]);
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: '062' }), [62, 621100, 622100], 'typed leading zeros are dropped, as the reader of the number does');
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: 'abc' }), [], 'text that is no name and no number');
  });
}

async function testTextStillContains() {
  await inRolledBackTransaction(async (runner) => {
    const space = await seedTenant(runner, 'text');
    await seedAccount(runner, space, space.charts.main, 601100, 'Purchases of raw materials', { description: 'Stock purchases' });
    await seedAccount(runner, space, space.charts.main, 612000, 'Services rendered', { description: 'Maintenance and repairs' });
    await seedAccount(runner, space, space.charts.main, 613000, 'Consulting', { description: 'Fees of external consultants' });
    await seedAccount(runner, space, space.charts.main, 162000, 'Financial charges');
    await asTenant(runner, space.tenantId);
    const accounts = service();
    const opts = { manager: runner.manager };
    const query = { coaId: space.charts.main };

    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: 'raw' }), [601100], 'the name that contains the text');
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: 'ervices' }), [612000], 'a part of the name');
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: 'consultants' }), [613000], 'the description that contains the text');
    assert.deepEqual(await numbersFound(accounts, opts, { ...query, q: 'charges' }), [162000]);
  });
}

async function testChartFilterKept() {
  await inRolledBackTransaction(async (runner) => {
    const space = await seedTenant(runner, 'chart');
    const inOther: string[] = [];
    for (const chartId of [space.charts.main, space.charts.other]) {
      for (const [number, name] of [[62, 'Purchases on stock'], [621100, 'Subcontracting'], [162000, 'Financial charges']] as const) {
        const id = await seedAccount(runner, space, chartId, number, name);
        if (chartId === space.charts.other) inOther.push(id);
      }
    }
    await asTenant(runner, space.tenantId);
    const accounts = service();
    const opts = { manager: runner.manager };

    const page = await accounts.list({ q: '62', coaId: space.charts.other, sort: 'account_number:ASC', limit: 50 }, opts);
    assert.deepEqual(
      page.items.map((item: any) => item.id).sort(),
      inOther.slice(0, 2).sort(),
      'only the accounts of the chart the search is combined with',
    );
    const all = await accounts.list({ q: '62', sort: 'account_number:ASC', limit: 50 }, opts);
    assert.equal(all.total, 4, 'without the chart, both charts answer');
  });
}

async function testOtherTenantNeverRead() {
  await inRolledBackTransaction(async (runner) => {
    const mine = await seedTenant(runner, 'isolation');
    const other = await seedTenant(runner, 'isolation-other');
    await seedAccount(runner, mine, mine.charts.main, 621100, 'Subcontracting');
    await seedAccount(runner, other, other.charts.main, 62, 'Purchases on stock');
    await seedAccount(runner, other, other.charts.main, 621100, 'Subcontracting');
    await asTenant(runner, mine.tenantId);
    const accounts = service();
    const found = await numbersFound(accounts, { manager: runner.manager }, { q: '62' });
    assert.deepEqual(found, [621100], "another tenant's accounts are never read");
  });
}

async function testConsolidationNumber() {
  await inRolledBackTransaction(async (runner) => {
    const space = await seedTenant(runner, 'consolidation');
    // The consolidation chart holds 62 and 621100, so 621200 is outside it.
    await seedAccount(runner, space, space.consolidation, 62, 'Group purchases');
    await seedAccount(runner, space, space.consolidation, 621100, 'Group services');
    await seedAccount(runner, space, space.charts.main, 1000, 'Local purchases', { consolidationNumber: 62 });
    await seedAccount(runner, space, space.charts.main, 1001, 'Local services', { consolidationNumber: 621100 });
    await seedAccount(runner, space, space.charts.main, 1002, 'Outside the group', { consolidationNumber: 621200 });
    await seedAccount(runner, space, space.charts.main, 1003, 'Unlinked', { consolidationNumber: null });
    await asTenant(runner, space.tenantId);
    const accounts = service();
    const opts = { manager: runner.manager };
    // The chart of accounts the screen lists, so the consolidation chart's own accounts stay out.
    const query = { coaId: space.charts.main };

    assert.deepEqual(
      await numbersFound(accounts, opts, { ...query, q: '62' }),
      [1000, 1001, 1002],
      'the consolidation number is searched by its start',
    );
    assert.deepEqual(
      await numbersFound(accounts, opts, { ...query, q: '62', consolidationStatus: 'mapped' }),
      [1000, 1001],
      'the consolidation status filter still applies to the number the search matched',
    );
    assert.deepEqual(
      await numbersFound(accounts, opts, { ...query, q: '6212' }),
      [1002],
      'a longer number finds the account it opens on',
    );
  });
}

async function main() {
  await dataSource.initialize();
  const failures: string[] = [];
  try {
    for (const test of [testNumberStartsWith, testTextStillContains, testChartFilterKept, testOtherTenantNeverRead, testConsolidationNumber]) {
      try {
        await test();
        console.log(`ok - ${test.name}`);
      } catch (err) {
        console.error(err);
        failures.push(`${test.name}: ${(err as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    await dataSource.destroy();
  }
  if (failures.length) {
    throw new Error(`account-quick-search.integration.spec: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  }
  console.log('account-quick-search.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});