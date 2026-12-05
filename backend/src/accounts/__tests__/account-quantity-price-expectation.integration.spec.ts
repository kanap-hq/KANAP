import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditService } from '../../audit/audit.service';
import { AccountsService } from '../accounts.service';
import { AiQueryExecutor } from '../../ai/query/ai-query.executor';

// What the quantity and price rule says of one account, on the account's read
// (`GET /accounts/:id`, `getWithConsolidationStatus`, field `quantity_price_expectation`) and on
// Kad's detail of an account, against a real database, each test in a transaction rolled back.
// The rule itself lives in `budget-line-entry-check.ts` (`readAccountExpectations`):
// - an account mapped to a ticked account of the consolidation chart takes it: level
//   `consolidation`, that account's units, that account named by number and name;
// - an account ticked itself keeps its own setting: level `account`, its own units, no account named;
// - only a same-number, same-name account of a local chart is ticked: the mapped account takes
//   nothing (the rule reads the consolidation chart only);
// - without a consolidation chart, a mapped account takes nothing;
// - Kad's detail of an account carries the same value.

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

type Seed = { tenantId: string; consolidationChart: string; ids: Record<string, string> };

async function seed(runner: QueryRunner): Promise<Seed> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'Inherited entry', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `qp-inherit-${tenantId.slice(0, 8)}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const chart = async (code: string, consolidation: boolean): Promise<string> => {
    const [row] = await runner.query(
      `INSERT INTO chart_of_accounts (tenant_id, code, name, scope, is_consolidation) VALUES ($1, $2, $2, 'GLOBAL', $3) RETURNING id`,
      [tenantId, code, consolidation],
    );
    return row.id;
  };
  const consolidationChart = await chart('GROUP', true);
  const local = await chart('LOCAL', false);
  const account = async (coa: string, number: number, name: string, expected: boolean, units: string[] | null, consolidation: number | null) => {
    const [row] = await runner.query(
      `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name, quantity_price_expected, expected_units, consolidation_account_number)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [tenantId, coa, number, name, expected ? true : null, units, consolidation],
    );
    return row.id as string;
  };
  const ids = {
    // The consolidation chart: 2400 is ticked with units; 2600 is not.
    group2400: await account(consolidationChart, 2400, 'External services', true, ['people', 'days'], null),
    group2600: await account(consolidationChart, 2600, 'Shared services', false, null, null),
    // A local account with the same number and name as 2600, ticked: the reported case.
    local2600: await account(local, 2600, 'Shared services', true, null, 2600),
    mapped: await account(local, 622100, 'Fees', false, null, 2400),
    ownSetting: await account(local, 622200, 'Commissions', true, ['pieces'], 2400),
    mappedToHomonym: await account(local, 626000, 'Shared costs', false, null, 2600),
  };
  return { tenantId, consolidationChart, ids };
}

function service() {
  return new AccountsService(undefined as any, new AuditService(undefined as any));
}

async function expectationOf(runner: QueryRunner, id: string) {
  return (await service().getWithConsolidationStatus(id, { manager: runner.manager })).quantity_price_expectation;
}

async function testMappedAccountTakesIt() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner);
    assert.deepEqual(await expectationOf(runner, s.ids.mapped), {
      level: 'consolidation',
      units: ['people', 'days'],
      consolidation_account: { number: 2400, name: 'External services' },
    }, 'a mapped account takes the consolidation account\'s setting and units');
    assert.deepEqual(await expectationOf(runner, s.ids.ownSetting), { level: 'account', units: ['pieces'], consolidation_account: null },
      'an account ticked itself keeps its own setting, as a block');
    assert.deepEqual(await expectationOf(runner, s.ids.group2400), { level: 'account', units: ['people', 'days'], consolidation_account: null },
      'the consolidation account itself');
  });
}

async function testLocalHomonymGivesNothing() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner);
    assert.equal(await expectationOf(runner, s.ids.mappedToHomonym), null,
      'only the local account of the same number and name is ticked: the mapped account takes nothing');
    assert.equal(await expectationOf(runner, s.ids.group2600), null, 'the consolidation account of that number is not ticked');
    assert.deepEqual(await expectationOf(runner, s.ids.local2600), { level: 'account', units: null, consolidation_account: null },
      'the local account keeps its own setting for its own lines');
  });
}

async function testNoConsolidationChart() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner);
    await runner.query(`UPDATE chart_of_accounts SET is_consolidation = false WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.consolidationChart]);
    assert.equal(await expectationOf(runner, s.ids.mapped), null, 'without a consolidation chart, nothing is taken');
    assert.deepEqual(await expectationOf(runner, s.ids.ownSetting), { level: 'account', units: ['pieces'], consolidation_account: null },
      'an account ticked itself still expects it');
  });
}

async function testKadDetail() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner);
    const args: any[] = Array.from({ length: 25 }, () => undefined);
    args[13] = service();
    const executor = new AiQueryExecutor(...(args as ConstructorParameters<typeof AiQueryExecutor>));
    const context = {
      tenantId: s.tenantId,
      userId: randomUUID(),
      isPlatformHost: false,
      surface: 'mcp' as const,
      authMethod: 'api_key' as const,
      manager: runner.manager,
    };
    for (const key of ['mapped', 'mappedToHomonym', 'ownSetting'] as const) {
      const detail = await executor.executeDetail(context as any, { entity_type: 'accounts', entity_id: s.ids[key] });
      assert.deepEqual(detail.data.quantity_price_expectation, await expectationOf(runner, s.ids[key]), `${key}: Kad reads what the page reads`);
    }
  });
}

async function main() {
  await dataSource.initialize();
  const failures: string[] = [];
  try {
    for (const test of [testMappedAccountTakesIt, testLocalHomonymGivesNothing, testNoConsolidationChart, testKadDetail]) {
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
    throw new Error(`account-quantity-price-expectation.integration.spec: ${failures.length} failing\n  ${failures.join('\n  ')}`);
  }
  console.log('account-quantity-price-expectation.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
