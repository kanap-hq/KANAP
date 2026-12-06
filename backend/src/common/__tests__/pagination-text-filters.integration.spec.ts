import 'dotenv/config';
import * as assert from 'node:assert/strict';
import dataSource from '../../data-source';
import { AccountsService } from '../../accounts/accounts.service';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';

// The column filters the grids hand to TypeORM (`buildWhereFromAgFilters` in
// `backend/src/common/pagination.ts`, the lists of suppliers, accounts, chart of accounts,
// contacts, locations, spend items and audit logs), read against a real database. The typed
// value is read as it is: `\`, `%` and `_` are characters of the value, escaped with the
// escape character LIKE uses by default, so they never act as wildcards.

/** Names holding every character at stake: `%`, `_` and `\`, next to their plain twin. */
const NAMES = ['50% off', '50x off', 'a_b', 'a\\b', 'axb'];

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = await seedTenant(runner, 'literal-text');
    for (const name of NAMES) {
      await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]);
    }
    // Another tenant, with a name the same filters would match: the reads stay scoped to it.
    const otherId = await seedTenant(runner, 'literal-text-other');
    await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Other 50% off')`, [otherId]);
    await setCurrentTenant(runner, tenantId);

    const suppliers = new SuppliersService(undefined as any, { log: async () => undefined } as any);
    const opts = { manager: runner.manager };
    const names = async (type: string, filter: string) => {
      const list = await suppliers.list(
        {
          filters: JSON.stringify({ name: { filterType: 'text', type, filter } }),
          sort: 'name:ASC',
          limit: 100,
          includeDisabled: 'true',
        },
        opts,
      );
      assert.equal(list.total, list.items.length, `one page holds the whole list (${type} "${filter}")`);
      return list.items.map((item: any) => item.name).sort();
    };
    // A value with a wildcard: the rows it matches are the ones that hold it.
    assert.deepEqual(await names('startsWith', '50%'), ['50% off'], 'starts with "50%"');
    assert.deepEqual(await names('endsWith', 'a_b'), ['a_b'], 'ends with "a_b"');
    assert.deepEqual(await names('notContains', 'a_'), ['50% off', '50x off', 'a\\b', 'axb'], 'does not contain "a_"');
    assert.deepEqual(await names('notContains', '0%'), ['50x off', 'a\\b', 'a_b', 'axb'], 'does not contain "0%"');
    assert.deepEqual(await names('contains', '50%'), ['50% off'], 'contains "50%"');

    // A value with the escape character itself: it stays a character of the value.
    assert.deepEqual(await names('contains', 'a\\b'), ['a\\b'], 'contains "a\\b"');
    assert.deepEqual(await names('contains', '\\'), ['a\\b'], 'contains a backslash');
    assert.deepEqual(await names('startsWith', 'a\\'), ['a\\b'], 'starts with "a\\"');

    // A value with no wildcard reads the same as before.
    assert.deepEqual(await names('startsWith', '50'), ['50% off', '50x off'], 'starts with "50"');
    assert.deepEqual(await names('endsWith', 'b'), ['a\\b', 'a_b', 'axb'], 'ends with "b"');
    assert.deepEqual(await names('contains', 'off'), ['50% off', '50x off'], 'contains "off"');
    assert.deepEqual(await names('notContains', 'x'), ['50% off', 'a\\b', 'a_b'], 'does not contain "x"');

    // The exact cases never read the value as a pattern, and the other tenant stays out.
    assert.deepEqual(await names('equals', '50% off'), ['50% off'], 'equals "50% off"');
    assert.deepEqual(await names('equals', 'a_b'), ['a_b'], 'equals "a_b"');
    assert.deepEqual(await names('notEqual', '50% off'), ['50x off', 'a\\b', 'a_b', 'axb'], 'not equal "50% off"');

    // The chart code filter of the accounts list: "equals" is a comparison without case, so `_`
    // and `%` in the value are characters of the code, not wildcards.
    const accountsTenantId = await seedTenant(runner, 'literal-text-accounts');
    await setCurrentTenant(runner, accountsTenantId);
    const codes = ['FR_PCG', 'FR-PCG'];
    for (const [index, code] of codes.entries()) {
      const [chart] = await runner.query(
        `INSERT INTO chart_of_accounts (tenant_id, code, name, scope) VALUES ($1, $2, $2, 'GLOBAL') RETURNING id`,
        [accountsTenantId, code],
      );
      await runner.query(
        `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name) VALUES ($1, $2, $3, $4)`,
        [accountsTenantId, chart.id, 6100 + index, `Account of ${code}`],
      );
    }
    const accounts = new AccountsService(undefined as any, { log: async () => undefined } as any);
    const accountNames = async (type: string, filter: string) => {
      const list = await accounts.list(
        { filters: JSON.stringify({ coa_code: { filterType: 'text', type, filter } }), limit: 100 },
        opts,
      );
      assert.equal(list.total, list.items.length, `one page holds the whole list (coa_code ${type} "${filter}")`);
      return list.items.map((item: any) => item.account_name).sort();
    };
    assert.deepEqual(await accountNames('equals', 'FR_PCG'), ['Account of FR_PCG'], 'chart code equals "FR_PCG"');
    assert.deepEqual(await accountNames('equals', 'fr_pcg'), ['Account of FR_PCG'], 'chart code equals "fr_pcg" (no case)');
    assert.deepEqual(await accountNames('equals', 'FR-PCG'), ['Account of FR-PCG'], 'chart code equals "FR-PCG"');
    assert.deepEqual(await accountNames('equals', 'FR%'), [], 'chart code equals "FR%"');
    assert.deepEqual(await accountNames('contains', 'R_P'), ['Account of FR_PCG'], 'chart code contains "R_P"');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log('pagination-text-filters.integration.spec: ok');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});