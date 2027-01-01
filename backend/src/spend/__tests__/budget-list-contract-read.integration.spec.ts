import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { AiAggregateExecutor } from '../../ai/query/ai-aggregate.executor';
import { AiQueryExecutor } from '../../ai/query/ai-query.executor';
import { BudgetLineContractsController } from '../../contracts/budget-line-contracts.controller';
import { readXlsxGrid } from '../../common/xlsx/read';
import { ContractsService } from '../../contracts/contracts.service';
import { SpendItemContractsController } from '../../contracts/spend-item-contracts.controller';
import { budgetListAccess } from '../budget-list/budget-list.runtime';
import { BudgetLinesController } from '../budget-lines.controller';
import { budgetFileService } from './budget-file.fixtures';
import { SpendItemsController } from '../spend-items.controller';
import { budgetReadService, budgetService } from './budget-lines.fixtures';
import { lineBody, refusal, seedCompany } from './cost-center.fixtures';
import { realAllocationCalculator } from './oracle/oracle-deps';
import { assert, inRolledBackTransaction, runSpecs, seedItem, seedTenant } from './round-inputs.fixtures';

// The Contract column of the budget list follows the right on the contracts, as the Relations tab
// of a line: the row, the sort, the filters, the values to filter on, the search, the line's
// contracts and the assistant. Three people read the same lines: with the right, without it, and an
// administrator.
// @database-spec: runSpecs opens the data-source, so run-ci-tests.js runs this file in its serial database lane.

process.env.JWT_SECRET ||= 'budget-list-contract-read-spec-secret';

const USER = '12345678-4321-1234-abcd-000000000001';
const PEOPLE = {
  reader: { isAdmin: false, userId: USER, permissions: { budget: 'reader', contracts: 'reader' } },
  administrator: { isAdmin: true, userId: USER, permissions: {} },
  none: { isAdmin: false, userId: USER, permissions: { budget: 'admin' } },
} as const;
type Person = (typeof PEOPLE)[keyof typeof PEOPLE];
const WITH_RIGHT: Array<keyof typeof PEOPLE> = ['reader', 'administrator'];

type Fixture = { tenantId: string; alpha: string; bravo: string; charlie: string; delta: string; zephyr: string; aurora: string };

/** Alpha linked to Zephyr, Bravo linked to Aurora, Charlie with a contract of its own only, Delta without any. */
async function seed(runner: QueryRunner): Promise<Fixture> {
  const tenantId = await seedTenant(runner, 'contract-read');
  const [company] = await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Company', 'FR', 'Lyon') RETURNING id`, [tenantId]);
  const [supplier] = await runner.query(`INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Supplier') RETURNING id`, [tenantId]);
  const contract = async (name: string) => (await runner.query(
    `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date) VALUES ($1, $2, $3, $4, '2024-01-01') RETURNING id`,
    [tenantId, name, company.id, supplier.id],
  ))[0].id as string;
  const fixture = {
    tenantId,
    alpha: await seedItem(runner, 'opex', tenantId, 901, 'Alpha'),
    bravo: await seedItem(runner, 'capex', tenantId, 902, 'Bravo'),
    charlie: await seedItem(runner, 'opex', tenantId, 903, 'Charlie'),
    delta: await seedItem(runner, 'opex', tenantId, 904, 'Delta'),
    zephyr: await contract('Zephyr agreement'),
    aurora: await contract('Aurora agreement'),
  };
  await runner.query(`INSERT INTO contract_spend_items (tenant_id, contract_id, spend_item_id) VALUES ($1, $2, $3), ($1, $4, $5)`,
    [tenantId, fixture.zephyr, fixture.alpha, fixture.aurora, fixture.bravo]);
  await runner.query(`UPDATE spend_items SET contract_id = $3 WHERE tenant_id = $1 AND id = $2 AND nature = 'opex'`, [tenantId, fixture.charlie, fixture.zephyr]);
  return fixture;
}

const withFixture = (fn: (runner: QueryRunner, fixture: Fixture) => Promise<void>) => () =>
  inRolledBackTransaction(async (runner) => fn(runner, await seed(runner)));

const filters = (model: Record<string, unknown>) => ({ filters: JSON.stringify(model) });
const as = (runner: QueryRunner, person: Person) => ({ manager: runner.manager, access: budgetListAccess(person) });
const NAMES = /Zephyr|Aurora/;

async function testRows(runner: QueryRunner, f: Fixture) {
  const svc = budgetReadService() as any;
  for (const shape of ['grid', undefined]) {
    for (const who of WITH_RIGHT) {
      const { items } = await svc.summary({ shape, sort: 'contract_name:ASC', limit: 100 }, as(runner, PEOPLE[who]));
      const shown = items.map((row: any) => [row.id, row.latest_contract_name, row.latest_contract_id, row.contract_hidden]);
      assert.deepEqual(shown.slice(0, 2), [
        [f.bravo, 'Aurora agreement', f.aurora, undefined],
        [f.alpha, 'Zephyr agreement', f.zephyr, undefined],
      ], `${who}, ${shape ?? 'full'}: names, in their order`);
      assert.deepEqual(shown.slice(2).sort(), [f.charlie, f.delta].sort().map((id) => [id, '', null, undefined]), `${who}: then the lines without a linked contract`);
    }
    const { items } = await svc.summary({ shape, sort: 'item_number:ASC', limit: 100 }, as(runner, PEOPLE.none));
    const row = new Map<string, any>(items.map((item: any) => [item.id, item]));
    for (const id of [f.alpha, f.bravo, f.charlie]) {
      assert.equal(row.get(id).contract_hidden, true, `${shape ?? 'full'}: a line with a contract says it has one the person does not read`);
    }
    assert.equal(row.get(f.delta).contract_hidden, undefined, `${shape ?? 'full'}: a line without a contract does not`);
    const text = JSON.stringify(items);
    assert.doesNotMatch(text, NAMES);
    assert.ok(!text.includes(f.zephyr) && !text.includes(f.aurora), 'no contract id either');
  }
}

async function testSortFilterValuesAndSearch(runner: QueryRunner, f: Fixture) {
  const svc = budgetReadService() as any;
  const ids = async (person: Person, query: Record<string, unknown>) => (await svc.summaryIds({ sort: 'item_number:ASC', ...query }, as(runner, person))).ids as string[];
  const named: Array<[string, Record<string, unknown>, string[]]> = [
    ['a value', filters({ contract_name: { filterType: 'set', values: ['Zephyr agreement'] } }), [f.alpha]],
    ['a text', filters({ contract_name: { filterType: 'text', type: 'contains', filter: 'auro' } }), [f.bravo]],
    ['the latest name', filters({ latest_contract_name: { filterType: 'text', type: 'contains', filter: 'agreement' } }), [f.alpha, f.bravo]],
    ['the latest id', filters({ latest_contract_id: { filterType: 'set', values: [f.zephyr] } }), [f.alpha]],
    ["the line's own contract", filters({ contract_id: { filterType: 'set', values: [f.zephyr] } }), [f.charlie]],
    ['the search', { q: 'zephyr' }, [f.alpha]],
  ];
  for (const [label, query, expected] of named) {
    for (const who of WITH_RIGHT) assert.deepEqual((await ids(PEOPLE[who], query)).sort(), [...expected].sort(), `${who}: ${label}`);
    assert.deepEqual(await ids(PEOPLE.none, query), [], `without the right, ${label} finds nothing`);
  }
  // A filter that excludes a name cannot be used to guess it either: it answers the same for every name.
  const without = (name: string) => filters({ contract_name: { filterType: 'text', type: 'notContains', filter: name } });
  assert.deepEqual(await ids(PEOPLE.none, without('Zephyr')), await ids(PEOPLE.none, without('Nobody')));
  // The sort falls to the tie-break: both directions give the same order.
  for (const field of ['contract_name', 'latest_contract_name', 'contract_id']) {
    assert.deepEqual(await ids(PEOPLE.none, { sort: `${field}:ASC` }), await ids(PEOPLE.none, { sort: `${field}:DESC` }), `sort on ${field}`);
  }
  const values = async (person: Person) => (await svc.summaryFilterValues({ fields: 'contract_name' }, as(runner, person))).contract_name;
  for (const who of WITH_RIGHT) assert.deepEqual(await values(PEOPLE[who]), ['Aurora agreement', 'Zephyr agreement', null]);
  assert.deepEqual(await values(PEOPLE.none), [null]);
}

/**
 * The files of the list, CSV and Excel, on the filter and the sort an address or the tab keeps. The
 * file has no contract column: the lines it holds and their order could tell a name.
 */
async function testExports(runner: QueryRunner, f: Fixture) {
  const routes: BudgetLinesController = new (BudgetLinesController as any)(budgetReadService(), budgetFileService(), {});
  const lines = async (person: Person, format: string, query: Record<string, string>) => {
    let body: any = null;
    const res = { setHeader: () => undefined, send: (sent: unknown) => { body = sent; } };
    await routes.exportBudgetFile({ language: 'en', format, ...query }, undefined, res as any, { ...person, tenantId: f.tenantId, manager: runner.manager } as any);
    const text = format === 'xlsx' ? JSON.stringify(readXlsxGrid(body)) : String(body);
    assert.doesNotMatch(text, NAMES, `${format}: no contract name in the file`);
    return [...new Set(text.match(/\b(Alpha|Bravo|Charlie|Delta)\b/g) ?? [])];
  };
  const named = filters({ contract_name: { filterType: 'set', values: ['Zephyr agreement'] } });
  for (const format of ['csv', 'xlsx']) {
    for (const who of WITH_RIGHT) assert.deepEqual(await lines(PEOPLE[who], format, named), ['Alpha'], `${who}, ${format}: the filter`);
    assert.deepEqual(await lines(PEOPLE.none, format, named), [], `${format}: a filter on a name tells nothing`);
    assert.deepEqual(await lines(PEOPLE.none, format, { sort: 'contract_name:ASC' }), await lines(PEOPLE.none, format, { sort: 'contract_name:DESC' }), `${format}: nor does a sort`);
    assert.equal((await lines(PEOPLE.none, format, { sort: 'contract_name:ASC' })).length, 4);
  }
}

/** The routes of a line, on the services that write, as `person` calls them. */
function lineRoutes(runner: QueryRunner, f: Fixture) {
  const service = budgetService(runner) as any;
  const neutral: any = new (BudgetLinesController as any)(service, {}, {});
  const opex: any = new (SpendItemsController as any)(service.opexItems);
  const ctx = (who: keyof typeof PEOPLE) => ({ ...PEOPLE[who], tenantId: f.tenantId, manager: runner.manager }) as any;
  return { neutral, opex, ctx };
}

/** Charlie holds a contract of its own, Delta none. */
async function testLineDetailAndPlainList(runner: QueryRunner, f: Fixture) {
  const { neutral, opex, ctx } = lineRoutes(runner, f);
  const reads: Array<[string, (id: string, who: keyof typeof PEOPLE) => Promise<any>]> = [
    ['GET /budget-lines/:id', (id, who) => neutral.get(id, ctx(who))],
    ['GET /spend-items/:id', (id, who) => opex.get(id, ctx(who))],
    ['PATCH /budget-lines/:id', (id, who) => neutral.update(id, { notes: who }, ctx(who))],
    ['PATCH /spend-items/:id', (id, who) => opex.update(id, { notes: who }, ctx(who))],
    ['GET /spend-items', async (id, who) => (await opex.list({ limit: 100 }, ctx(who))).items.find((row: any) => row.id === id)],
  ];
  for (const [route, read] of reads) {
    for (const who of WITH_RIGHT) {
      const line = await read(f.charlie, who);
      assert.deepEqual([line.contract_id, line.contract_hidden], [f.zephyr, undefined], `${who}: ${route}`);
    }
    const line = await read(f.charlie, 'none');
    assert.deepEqual([line.contract_id, line.contract_hidden], [null, true], route);
    assert.ok(!JSON.stringify(line).includes(f.zephyr), `${route}: no id anywhere`);
    const without = await read(f.delta, 'none');
    assert.deepEqual([without.contract_id, without.contract_hidden], [null, undefined], `${route}: a line without a contract`);
  }
  const names = async (who: keyof typeof PEOPLE, query: Record<string, unknown>) => (await opex.list({ limit: 100, ...query }, ctx(who))).items.map((row: any) => row.product_name);
  for (const model of [{ filterType: 'set', values: [f.zephyr] }, { type: 'equals', filter: f.zephyr }]) {
    const named = filters({ contract_id: model });
    for (const who of WITH_RIGHT) assert.deepEqual(await names(who, named), ['Charlie'], who);
    assert.deepEqual(await names('none', named), [], 'a filter on a contract finds nothing');
  }
  assert.deepEqual(await names('none', { sort: 'contract_id:ASC' }), await names('none', { sort: 'created_at:ASC' }), 'the sort falls to the default field');
}

/** The contract of a line is set, replaced and cleared by a reader of the contracts; the refusal says nothing of the id. */
async function testWritesOfALineContract(runner: QueryRunner, f: Fixture) {
  const { neutral, opex, ctx } = lineRoutes(runner, f);
  const stored = async (id: string) => (await runner.query(`SELECT contract_id AS id FROM spend_items WHERE tenant_id = $1 AND id = $2 AND nature = 'opex'`, [f.tenantId, id]))[0].id;
  const { companyId, accountId } = await seedCompany(runner, f.tenantId, 'Creation');
  const body = (contractId?: unknown) => ({ nature: 'opex', ...lineBody('opex', 'Echo', { paying_company_id: companyId, account_id: accountId }), ...(contractId === undefined ? {} : { contract_id: contractId }) });
  const unknown = randomUUID();
  const answers: string[] = [];
  const refused = async (label: string, write: () => Promise<unknown>) => {
    const error = await refusal(runner, write) as any;
    assert.equal(error.getStatus?.(), 403, `${label}: ${error.message}`);
    answers.push(JSON.stringify(error.getResponse()));
  };
  for (const [route, controller] of [['/budget-lines', neutral], ['/spend-items', opex]] as const) {
    for (const id of [f.charlie, f.delta]) {
      for (const next of [null, f.zephyr, f.aurora, unknown]) {
        await refused(`PATCH ${route} ${next}`, async () => controller.update(id, { contract_id: next }, ctx('none')));
        // With a base that differs from the stored value: no conflict answer, which would hold it.
        await refused(`PATCH ${route} ${next}, with a base`, async () => controller.update(id, { contract_id: next, base: { contract_id: f.aurora } }, ctx('none')));
      }
    }
    for (const next of [f.zephyr, unknown]) await refused(`POST ${route} ${next}`, async () => controller.create(body(next), ctx('none')));
    for (const next of [null, undefined]) {
      const line = await controller.create(body(next), ctx('none'));
      assert.deepEqual([line.contract_id, line.contract_hidden], [null, undefined], `POST ${route} ${next}`);
    }
    assert.equal(await stored(f.charlie), f.zephyr, 'the contract is kept');

    for (const next of [f.aurora, null, f.zephyr]) {
      const line = await controller.update(f.charlie, { contract_id: next }, ctx('reader'));
      assert.deepEqual([line.contract_id, await stored(f.charlie)], [next, next], `PATCH ${route}`);
    }
    assert.equal((await controller.create(body(f.zephyr), ctx('reader'))).contract_id, f.zephyr, `POST ${route}`);
  }
  assert.equal(new Set(answers).size, 1, 'the same answer for every id');
  assert.equal(JSON.parse(answers[0]).code, 'LINKED_MODULE_NOT_READABLE');
}

async function testContractsOfALine(runner: QueryRunner, f: Fixture) {
  const contracts: ContractsService = Object.create(ContractsService.prototype);
  const read = (controller: any, id: string, person: Person) => controller.list(id, { ...person, tenant: { id: f.tenantId }, queryRunner: runner });
  const routes: Array<[string, any, string]> = [
    ['/budget-lines/:id/contracts', new BudgetLineContractsController(contracts), f.alpha],
    ['/budget-lines/:id/contracts, CAPEX', new BudgetLineContractsController(contracts), f.bravo],
    ['/spend-items/:id/contracts', new SpendItemContractsController(contracts), f.alpha],
  ];
  for (const [route, controller, id] of routes) {
    for (const who of WITH_RIGHT) assert.match(JSON.stringify(await read(controller, id, PEOPLE[who])), NAMES, `${who}: ${route}`);
    assert.deepEqual(await read(controller, id, PEOPLE.none), { items: null }, `${route}: not read, which is not "none"`);
  }
}

function executors(person: Person) {
  const policy = {
    canReadEntityType: async (_context: unknown, entityType: string) => person.isAdmin || entityType === 'budget_lines' || !!(person.permissions as any)[entityType],
    effectiveAccess: async () => ({ isAdmin: person.isAdmin, permissions: person.permissions }),
  };
  const args = (length: number) => Array.from({ length }, () => ({})) as any[];
  const query = args(25);
  query[1] = budgetReadService();
  query[22] = realAllocationCalculator();
  query[23] = policy;
  const aggregate = args(23);
  aggregate[1] = budgetReadService();
  aggregate[21] = policy;
  return { query: new (AiQueryExecutor as any)(...query) as AiQueryExecutor, aggregate: new (AiAggregateExecutor as any)(...aggregate) as AiAggregateExecutor };
}

async function testAssistant(runner: QueryRunner, f: Fixture) {
  const context = () => ({ tenantId: f.tenantId, userId: USER, manager: runner.manager, isPlatformHost: false, surface: 'chat', authMethod: 'jwt', conversationId: randomUUID() }) as any;
  const list = (person: Person, input: Record<string, unknown> = {}) => executors(person).query.execute(context(), { entity_type: 'budget_lines', ...input } as any) as Promise<any>;
  for (const who of WITH_RIGHT) {
    const all = await list(PEOPLE[who]);
    assert.deepEqual(new Map(all.items.map((item: any) => [item.label, item.metadata.contract])).get('Alpha'), 'Zephyr agreement', who);
    assert.ok(!(all.fields_withheld ?? []).some((entry: any) => entry.field === 'contract'), who);
    const kept = await list(PEOPLE[who], { filters: { contract: ['Zephyr agreement'] } });
    assert.deepEqual(kept.items.map((item: any) => item.label), ['Alpha'], who);
  }
  const blind = await list(PEOPLE.none);
  assert.equal(blind.items.length, 4);
  assert.doesNotMatch(JSON.stringify(blind), NAMES);
  assert.ok(blind.items.every((item: any) => !('contract' in item.metadata)), 'no empty contract, which would read as "none"');
  assert.ok(blind.fields_withheld.some((entry: any) => entry.field === 'contract' && /does not mean/.test(entry.reason)), 'the list says the contracts are not read');
  const filtered = await list(PEOPLE.none, { filters: { contract: ['Zephyr agreement'] } });
  assert.deepEqual([filtered.status, filtered.total, filtered.filters_ignored], ['invalid_filter', 0, ['contract']], 'a filter on a name tells nothing');
  const sorted = await list(PEOPLE.none, { sort: { field: 'contract', direction: 'asc' } });
  assert.deepEqual(sorted.sort_ignored, ['contract']);
  const values = (person: Person) => executors(person).query.executeFilterValues(context(), { entity_type: 'budget_lines', fields: ['contract'] } as any).catch((error: unknown) => String(error)) as Promise<any>;
  for (const who of WITH_RIGHT) assert.match(JSON.stringify(await values(PEOPLE[who])), NAMES, who);
  assert.doesNotMatch(JSON.stringify(await values(PEOPLE.none)), NAMES);
}

void runSpecs('budget-list-contract-read', [
  ['the rows name a contract to its readers, and say when one is not read', withFixture(testRows)],
  ['sort, filters, values and search', withFixture(testSortFilterValuesAndSearch)],
  ['the CSV and Excel files', withFixture(testExports)],
  ['a line and the plain OPEX list', withFixture(testLineDetailAndPlainList)],
  ['the writes of the contract of a line', withFixture(testWritesOfALineContract)],
  ['the contracts of a line', withFixture(testContractsOfALine)],
  ['the assistant', withFixture(testAssistant)],
]);
