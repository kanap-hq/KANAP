import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AiBusinessRecordMutationSupportService } from '../mutation/ai-business-record-mutation-support.service';
import { AiMasterDataMutationSupportService } from '../mutation/ai-master-data-mutation-support.service';
import { AiExecutionContextWithManager } from '../ai.types';
import { AiQueryExecutor } from '../query/ai-query.executor';
import { AccountsService } from '../../accounts/accounts.service';
import { inRolledBackTransaction, Kind, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { itemService, seedCompany } from '../../spend/__tests__/cost-center.fixtures';

// The AI resolves an account reference by number, name, "number - name" or
// id. `accounts.account_number` is an integer: compared to the text reference
// without a cast, the lookup failed in SQL, and with it every AI OPEX or CAPEX
// write naming an account (an id included). Both mutation services are
// covered: the OPEX and CAPEX line fields, and the master-data record lookup.
// The accounts list (the chart of accounts grid, and the AI account queries
// that go through it) filters the number as text: "contains 60" used to fail
// in SQL (ILIKE on an integer), and so did a quick search such as "6000.5".
// The read side is covered too: the quick search reads a number by its start,
// so a whole number comes back with every account opening on those digits, and
// `resolveDetailEntityId` (get_entity_detail, get_record_history) still has to
// name the one account that carries that number.

const KINDS: Kind[] = ['opex', 'capex'];
const ENTITY: Record<Kind, 'budget_lines'> = { opex: 'budget_lines', capex: 'budget_lines' };
const COMPANY = 'AI account company';
const ACCOUNT_NAME = `${COMPANY} account`;

function businessRecordSupport(): any {
  return new AiBusinessRecordMutationSupportService(
    {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
    {} as any,
    {} as any,
    {} as any
  );
}

function masterDataSupport(): any {
  const args: any[] = Array.from({ length: 12 }, () => ({}));
  // An id is read through the accounts service.
  args[0] = new AccountsService(undefined as any, { log: async () => undefined } as any);
  return new (AiMasterDataMutationSupportService as any)(...args);
}

function context(runner: QueryRunner, tenantId: string): AiExecutionContextWithManager {
  return {
    tenantId,
    userId: null as any,
    isPlatformHost: false,
    surface: 'chat',
    authMethod: 'jwt',
    conversationId: 'account-reference-spec',
    manager: runner.manager,
  } as AiExecutionContextWithManager;
}

function createFields(kind: Kind, account: string) {
  return {
    nature: kind,
    product_name: 'AI line',
    paying_company: COMPANY,
    currency: 'EUR',
    effective_start: '2026-01-01',
    account,
  };
}

async function testAccountReferences() {
  await inRolledBackTransaction(async (runner) => {
    // Another tenant's account with the same number never matches.
    const other = await seedTenant(runner, 'ai-account-other');
    await seedCompany(runner, other, COMPANY);

    const tenantId = await seedTenant(runner, 'ai-account');
    await setTenant(runner, tenantId);
    const { accountId } = await seedCompany(runner, tenantId, COMPANY);
    // Account 60000 must not match "6000".
    const [{ coa_id: chartId }] = await runner.query(`SELECT coa_id FROM accounts WHERE id = $1`, [accountId]);
    await runner.query(`INSERT INTO accounts (tenant_id, coa_id, account_number, account_name) VALUES ($1, $2, 60000, 'Other account')`, [tenantId, chartId]);

    const ctx = context(runner, tenantId);
    const refs = ['6000', ACCOUNT_NAME, `6000 - ${ACCOUNT_NAME}`, accountId];

    const business = businessRecordSupport();
    for (const kind of KINDS) {
      for (const ref of refs) {
        const prepared = await business.prepareCreatePreview(ctx, { entity_type: ENTITY[kind], fields: createFields(kind, ref) });
        assert.equal((prepared.mutationInput.fields as any).account_id, accountId, `${kind}: account "${ref}" resolves`);
      }
    }

    const masterData = masterDataSupport();
    for (const ref of refs) {
      const resolved = await masterData['resolveRecordReference'](ctx, 'accounts', ref);
      assert.equal(resolved.id, accountId, `master data: account "${ref}" resolves`);
    }
  });
}

async function testAccountNumberTextFilter() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-account-filter');
    await setTenant(runner, tenantId);
    const { chartId } = await seedCompany(runner, tenantId, COMPANY);
    for (const [number, name] of [[60000, 'Sixty thousand'], [7000, 'Seven thousand']] as const) {
      await runner.query(`INSERT INTO accounts (tenant_id, coa_id, account_number, account_name) VALUES ($1, $2, $3, $4)`, [tenantId, chartId, number, name]);
    }
    const svc = new AccountsService(undefined as any, { log: async () => undefined } as any);
    const opts = { manager: runner.manager };
    const numbers = async (query: any) => {
      const page = await svc.list(query, opts);
      const ids = await svc.listIds(query, opts);
      assert.equal(ids.total, page.total, `ids and list agree (${JSON.stringify(query)})`);
      return page.items.map((item: any) => Number(item.account_number)).sort((a: number, b: number) => a - b);
    };
    const filter = (model: unknown) => ({ filters: JSON.stringify({ account_number: model }) });
    assert.deepEqual(await numbers(filter({ filterType: 'text', type: 'contains', filter: '60' })), [6000, 60000], 'contains');
    assert.deepEqual(await numbers(filter({ filterType: 'text', type: 'equals', filter: '7000' })), [7000], 'equals');
    assert.deepEqual(await numbers(filter({ filterType: 'text', type: 'startsWith', filter: '6' })), [6000, 60000], 'starts with');
    assert.deepEqual(
      await numbers(filter({ operator: 'OR', conditions: [{ filterType: 'text', type: 'equals', filter: '7000' }, { filterType: 'text', type: 'endsWith', filter: '0000' }] })),
      [7000, 60000],
      'two conditions',
    );
    assert.deepEqual(await numbers({ q: '6000.5' }), [], 'a decimal quick search matches no number');
    assert.deepEqual(await numbers({ q: '7000' }), [7000], 'an integer quick search matches the number');
  });
}

/** The query executor over a real accounts service; no other family is read here. */
function accountsExecutor(): AiQueryExecutor {
  const services: any[] = Array.from({ length: 23 }, () => ({}));
  // The accounts service is the executor's fourteenth argument.
  services[13] = new AccountsService(undefined as any, { log: async () => undefined } as any);
  return new (AiQueryExecutor as any)(...services);
}

async function seedAccountNumber(
  runner: QueryRunner,
  tenantId: string,
  chartId: string,
  number: number,
  name: string,
  consolidationNumber?: number,
) {
  const [row] = await runner.query(
    `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name, consolidation_account_number)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [tenantId, chartId, number, name, consolidationNumber ?? null],
  );
  return row.id as string;
}

async function testDetailResolvesTheAccountAWholeNumberNames() {
  await inRolledBackTransaction(async (runner) => {
    // Another space holds a 606 as well: the row below is not it.
    const elsewhere = await seedTenant(runner, 'ai-account-detail-elsewhere');
    await seedCompany(runner, elsewhere, 'Elsewhere company', 606);

    const tenantId = await seedTenant(runner, 'ai-account-detail');
    await setTenant(runner, tenantId);
    const { chartId } = await seedCompany(runner, tenantId, COMPANY);
    const ids: Record<string, string> = { '606': await seedAccountNumber(runner, tenantId, chartId, 606, 'Six hundred six') };
    // Six more accounts open on those digits: the search answers seven, and its page holds five.
    for (const number of [6061, 6062, 6063, 6064, 6065, 6066]) {
      ids[String(number)] = await seedAccountNumber(runner, tenantId, chartId, number, `Account ${number}`);
    }
    const executor = accountsExecutor();
    const ctx = context(runner, tenantId);

    assert.equal(
      await (executor as any).resolveDetailEntityId(ctx, 'accounts', '606'),
      ids['606'],
      'a whole number names that account, whatever the accounts opening on its digits',
    );
    assert.equal(
      await (executor as any).resolveDetailEntityId(ctx, 'accounts', '6063'),
      ids['6063'],
      'another number of the same spread',
    );
    assert.equal(
      await (executor as any).resolveDetailEntityId(ctx, 'accounts', '0606'),
      ids['606'],
      'the zeros typed before a number are dropped, as the search drops them',
    );
    await assert.rejects(
      () => (executor as any).resolveDetailEntityId(ctx, 'accounts', '60'),
      NotFoundException,
      "a number that is nobody's, and opens on several accounts, names none",
    );
  });
}

async function testDetailResolvesTheAccountAConsolidationNumberNames() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-account-detail-consolidation');
    await setTenant(runner, tenantId);
    const { chartId } = await seedCompany(runner, tenantId, COMPANY);
    // 606 is nobody's number here: it is the consolidation number of one account alone, while two
    // accounts answer to 620. 6061 opens on those digits, so the search answers two accounts.
    const alone = await seedAccountNumber(runner, tenantId, chartId, 1000, 'Mapped to 606', 606);
    await seedAccountNumber(runner, tenantId, chartId, 6061, 'Account 6061');
    await seedAccountNumber(runner, tenantId, chartId, 1001, 'Mapped to 620', 620);
    await seedAccountNumber(runner, tenantId, chartId, 1002, 'Mapped to 620 as well', 620);
    const executor = accountsExecutor();
    const ctx = context(runner, tenantId);

    assert.equal(
      await (executor as any).resolveDetailEntityId(ctx, 'accounts', '606'),
      alone,
      'a whole number that is one account\'s consolidation number names that account',
    );
    await assert.rejects(
      () => (executor as any).resolveDetailEntityId(ctx, 'accounts', '620'),
      NotFoundException,
      'a consolidation number two accounts answer to names none',
    );
  });
}

async function testDetailLeavesANumberTwoChartsHoldAlone() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-account-detail-charts');
    await setTenant(runner, tenantId);
    const { chartId } = await seedCompany(runner, tenantId, COMPANY);
    const [other] = await runner.query(
      `INSERT INTO chart_of_accounts (tenant_id, code, name, country_iso) VALUES ($1, 'IFRS', 'IFRS', 'FR') RETURNING id`,
      [tenantId],
    );
    await seedAccountNumber(runner, tenantId, chartId, 606, 'Six hundred six');
    await seedAccountNumber(runner, tenantId, other.id, 606, 'Six hundred six');

    await assert.rejects(
      () => (accountsExecutor() as any).resolveDetailEntityId(context(runner, tenantId), 'accounts', '606'),
      NotFoundException,
      'the same number in two charts names no account, as it did before the search read a number by its start',
    );
  });
}

async function main() {
  await dataSource.initialize();
  try {
    await testAccountReferences();
    await testAccountNumberTextFilter();
    await testDetailResolvesTheAccountAWholeNumberNames();
    await testDetailResolvesTheAccountAConsolidationNumberNames();
    await testDetailLeavesANumberTwoChartsHoldAlone();
  } finally {
    await dataSource.destroy();
  }
  console.log('ai-account-reference.integration.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
