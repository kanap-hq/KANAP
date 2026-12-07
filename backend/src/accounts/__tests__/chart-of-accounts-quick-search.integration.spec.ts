// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { ChartOfAccountsService } from '../chart-of-accounts.service';
import { inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The charts list's quick search, read against a real database, each test in a transaction that
// is rolled back: the search finds a chart whose **code or name** holds the typed text, and the
// column filters of the grid (a filter on the code included) stay applied to both of its branches.
// The list and its "select all" ids (`listIds`) answer the same charts for the same query. The
// typed value is read as it is: `\`, `%` and `_` are characters of it (`escapeLikePattern`).

const CHARTS: Array<[code: string, name: string]> = [
  ['FR-PCG', 'Plan comptable général'],
  ['NL-RGS', 'Rekeningschema'],
  ['PLAN-X', 'Autre'],
];

/** The charts of the test tenant, in the order given; their ids by code. */
async function seedCharts(runner: any, tenantId: string, charts: Array<[string, string]>) {
  const ids = new Map<string, string>();
  for (const [code, name] of charts) {
    const [row] = await runner.query(
      `INSERT INTO chart_of_accounts (tenant_id, code, name, scope, country_iso) VALUES ($1, $2, $3, 'COUNTRY', 'FR') RETURNING id`,
      [tenantId, code, name],
    );
    ids.set(code, row.id);
  }
  return ids;
}

async function testSearchReadsCodeOrName() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'coa-search');
    const ids = await seedCharts(runner, tenantId, CHARTS);
    const charts = new ChartOfAccountsService(undefined as any, undefined as any, undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager };
    const codesOf = async (query: Record<string, unknown>) => {
      const list = await charts.list({ limit: '100', ...query }, opts);
      assert.equal(list.total, list.items.length, `one page holds the whole list (${JSON.stringify(query)})`);
      return list.items.map((chart: any) => chart.code);
    };
    const idListOf = async (query: Record<string, unknown>) => {
      const answer = await charts.listIds({ limit: '100', ...query }, opts);
      return answer.ids.slice().sort();
    };
    const sameIds = async (query: Record<string, unknown>, codes: string[]) => {
      assert.deepEqual(await idListOf(query), codes.map((code) => ids.get(code)).sort(), `the ids answer the same charts as the list (${JSON.stringify(query)})`);
    };

    // The name alone finds the chart whose code does not hold the text.
    assert.deepEqual((await codesOf({ q: 'plan' })).sort(), ['FR-PCG', 'PLAN-X'], 'the search of "plan" finds the plan by its name and by its code');
    await sameIds({ q: 'plan' }, ['FR-PCG', 'PLAN-X']);
    assert.deepEqual(await codesOf({ q: 'reken' }), ['NL-RGS'], 'the search of "reken" finds the chart by its name');
    await sameIds({ q: 'reken' }, ['NL-RGS']);

    // A column filter stays applied to both branches of the search.
    const filtered = { q: 'plan', filters: JSON.stringify({ code: { filterType: 'text', type: 'contains', filter: 'FR' } }) };
    assert.deepEqual(await codesOf(filtered), ['FR-PCG'], 'the search of "plan" keeps the filter on the code');
    await sameIds(filtered, ['FR-PCG']);
  });
}

/** Two charts whose code differs by one wildcard character. */
async function testSearchReadsTheTypedTextAsItIs() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'coa-literal');
    await seedCharts(runner, tenantId, [['TVA-50%', 'Remise normale'], ['TVA-50x', 'Remise speciale']]);
    const charts = new ChartOfAccountsService(undefined as any, undefined as any, undefined as any, undefined as any, undefined as any);
    const codesOf = async (q: string) => {
      const list = await charts.list({ q, limit: '100' }, { manager: runner.manager });
      return list.items.map((chart: any) => chart.code).sort();
    };
    assert.deepEqual(await codesOf('50%'), ['TVA-50%'], 'the search of "50%" finds the code that holds it');
    assert.deepEqual(await codesOf('50'), ['TVA-50%', 'TVA-50x'], 'the search of "50" is unchanged');
  });
}

void runSpecs('chart-of-accounts-quick-search.integration.spec', [
  ['the search finds a chart by its code or its name, and keeps the column filters', testSearchReadsCodeOrName],
  ['the search reads the typed text as it is', testSearchReadsTheTypedTextAsItIs],
]);