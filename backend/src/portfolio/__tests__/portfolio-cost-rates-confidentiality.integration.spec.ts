// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EntityManager } from 'typeorm';
import dataSource from '../../data-source';
import { backendPath } from '../../common/__tests__/backend-root';
import { dropRaceTenant } from '../../spend/__tests__/race-harness';
import { readContributors } from '../../ai/query/ai-contributors.query';
import { AuditLog } from '../../audit/audit.entity';
import { AuditLogsService } from '../../audit/audit-logs.service';
import { AuditService } from '../../audit/audit.service';
import { RecordHistoryService } from '../../audit/record-history.service';
import { SettingsHistoryService } from '../../audit/settings-history/settings-history.service';
import { PortfolioEmploymentTypesService } from '../portfolio-employment-types.service';
import { TeamMemberConfigService } from '../team-member-config.service';
import { AI_COST_IMPORTERS } from './ai-cost-importers';
import { ALICE_RATE, INTERNAL_RATE, inTenant, PERSON_RIGHTS, seedCostRates, settingsPolicy, writeRates, type CostRatesSeed } from './cost-rates.fixtures';

// A daily rate is payroll data: only `portfolio_costs:contributor` and above read it. Two rates are
// written (a contract type's, 612.34; Alice's own, 987.65) and every output is read as persons with
// and without the right:
// - Admin › Audit log, its four reads (list, filter values, export, detail): an organization
//   reader without the costs right gets no row of `portfolio_cost_rates`, no value of its filter,
//   no line of the file, a 404 on the row; neither does a call without a reader. With the right,
//   the rows are there;
// - a contributor's History tab: the daily rate entries only with the right, whatever right opens
//   the page (the portfolio settings at reader, at admin with the costs reader);
// - the contract types page's history: the type's rate only with the right, never a person's;
// - the contributor list and detail (the skills matrix export reads the list), the contract types,
//   the assistant's contributors (Kad and the MCP server), the search index: no rate at all, to
//   anyone; no assistant or MCP source names the table or imports the rates' service, and only the
//   cost block's builder and Kad's two cost writes import the other services of the costs;
// - writing a person's rate leaves the date of their contributor, which everyone reads.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const RATE_TEXTS = [String(INTERNAL_RATE), String(ALICE_RATE)];

/** No rate in an answer: neither value, nor the table, nor a rate field. */
function assertNoRate(value: unknown, where: string) {
  const text = JSON.stringify(value);
  for (const rate of RATE_TEXTS) assert.ok(!text.includes(rate), `${where}: holds the rate ${rate}`);
  assert.ok(!text.includes('portfolio_cost_rates'), `${where}: names the rates table`);
  assert.ok(!text.includes('daily_rate'), `${where}: names a daily rate`);
}

type Rights = Record<string, string>;
const reader = (permissions: Rights) => ({ isAdmin: false, permissions });
const ORGANIZATION_ONLY = { organization: 'reader' };
const ORGANIZATION_AND_COSTS = { organization: 'reader', portfolio_costs: 'contributor' };
const ORGANIZATION_AND_COSTS_READER = { organization: 'reader', portfolio_costs: 'reader' };

function auditLogs(manager: EntityManager) {
  return new AuditLogsService(manager.getRepository(AuditLog));
}

async function rateRowIds(seeded: CostRatesSeed): Promise<string[]> {
  const rows: Array<{ id: string }> = await inTenant(seeded.tenantId, (runner) => runner.query(
    `SELECT id::text AS id FROM audit_log WHERE tenant_id = $1 AND table_name = 'portfolio_cost_rates' ORDER BY created_at`,
    [seeded.tenantId],
  ));
  assert.equal(rows.length, 2, 'the two writes are audited');
  return rows.map((row) => row.id);
}

async function exportRows(seeded: CostRatesSeed, permissions: Rights | null): Promise<number> {
  return inTenant(seeded.tenantId, async (runner) => (await auditLogs(runner.manager).exportXlsx({ table_name: 'portfolio_cost_rates' }, {
    manager: runner.manager,
    tenantId: seeded.tenantId,
    ...(permissions ? { reader: reader(permissions) } : {}),
  })).rows);
}

async function exportText(seeded: CostRatesSeed, permissions: Rights | null): Promise<string> {
  return inTenant(seeded.tenantId, async (runner) => {
    const file = await auditLogs(runner.manager).exportCsv({}, {
      manager: runner.manager,
      tenantId: seeded.tenantId,
      ...(permissions ? { reader: reader(permissions) } : {}),
    });
    let text = '';
    for await (const part of file.chunks) text += part;
    return text;
  });
}

async function status(work: Promise<unknown>): Promise<number> {
  try {
    await work;
    return 200;
  } catch (error: any) {
    return typeof error?.getStatus === 'function' ? error.getStatus() : 0;
  }
}

async function testAuditLog(seeded: CostRatesSeed) {
  const { tenantId } = seeded;
  const ids = await rateRowIds(seeded);
  const read = (permissions: Rights | null) => inTenant(tenantId, async (runner) => {
    const opts = {
      manager: runner.manager,
      tenantId,
      ...(permissions ? { reader: { userId: seeded.persons.organizationReader.id, ...reader(permissions) } } : {}),
    };
    const svc = auditLogs(runner.manager);
    return {
      list: await svc.list({ limit: '500' }, opts),
      filtered: await svc.list({ table_name: 'portfolio_cost_rates' }, opts),
      searched: await svc.list({ q: 'cost_rates', q_tables: JSON.stringify(['portfolio_cost_rates']) }, opts),
      values: await svc.listFilterValues({ fields: 'table_name' }, opts),
      details: await Promise.all(ids.map((id) => status(svc.getById(id, opts)))),
    };
  });

  for (const [who, permissions] of [
    ['organization reader', ORGANIZATION_ONLY],
    ['organization reader with the costs reader', ORGANIZATION_AND_COSTS_READER],
    ['no reader given', null],
  ] as const) {
    const seen = await read(permissions);
    assert.equal(seen.list.items.filter((item) => item.table_name === 'portfolio_cost_rates').length, 0, `${who}: list`);
    assertNoRate(seen.list.items, `${who}: list`);
    assert.equal(seen.filtered.total, 0, `${who}: list filtered on the label`);
    assert.equal(seen.searched.total, 0, `${who}: list searched on the label`);
    assert.ok(!seen.values.table_name?.includes('portfolio_cost_rates'), `${who}: filter values`);
    assert.deepEqual(seen.details, [404, 404], `${who}: detail`);
    const text = await exportText(seeded, permissions);
    for (const rate of RATE_TEXTS) assert.ok(!text.includes(rate), `${who}: export holds ${rate}`);
    assert.ok(!text.includes('portfolio_cost_rates'), `${who}: export names the label`);
    assert.equal(await exportRows(seeded, permissions), 0, `${who}: workbook export`);
  }

  const allowed = await read(ORGANIZATION_AND_COSTS);
  assert.equal(allowed.filtered.total, 2, 'with the right: the two rows');
  assert.ok(allowed.values.table_name?.includes('portfolio_cost_rates'), 'with the right: the filter value');
  assert.deepEqual(allowed.details, [200, 200], 'with the right: the detail');
  const text = await exportText(seeded, ORGANIZATION_AND_COSTS);
  assert.ok(text.includes('portfolio_cost_rates'), 'with the right: the export');
  assert.equal(await exportRows(seeded, ORGANIZATION_AND_COSTS), 2, 'with the right: the workbook export');
}

async function testRecordHistory(seeded: CostRatesSeed) {
  const page = (rights: Rights, userId: string) => inTenant(seeded.tenantId, (runner) => new RecordHistoryService().list(
    { tenantId: seeded.tenantId, userId, isAdmin: false, permissions: rights, manager: runner.manager },
    'portfolio_team_member_configs',
    seeded.alice.contributor,
    { limit: '100' },
  ));
  for (const key of ['settingsReader', 'costsReader'] as const) {
    const seen = await page(PERSON_RIGHTS[key], seeded.persons[key].id);
    assert.equal(seen.items.filter((item) => item.subject.kind === 'cost_rate').length, 0, `${key}: no daily rate entry`);
    assertNoRate(seen, `${key}: contributor history`);
  }
  for (const key of ['costsDetailed', 'costsAdmin'] as const) {
    const seen = await page(PERSON_RIGHTS[key], seeded.persons[key].id);
    const rates = seen.items.filter((item) => item.subject.kind === 'cost_rate');
    assert.deepEqual(rates.map((item) => [item.action, item.changes]), [['create', [{ field: 'daily_rate', after: ALICE_RATE }]]], `${key}: the daily rate entry`);
  }
}

async function testSettingsHistory(seeded: CostRatesSeed) {
  const page = (userId: string) => inTenant(seeded.tenantId, (runner) => new SettingsHistoryService(settingsPolicy()).list(
    { tenantId: seeded.tenantId, userId, manager: runner.manager } as any,
    'portfolio.settings-contract-types',
    'organization',
    { limit: '100' },
  ));
  for (const key of ['settingsReader', 'costsReader'] as const) {
    const seen = await page(seeded.persons[key].id);
    assertNoRate(seen, `${key}: contract types history`);
  }
  for (const key of ['costsDetailed', 'costsAdmin'] as const) {
    const seen = await page(seeded.persons[key].id);
    const rates = seen.items.filter((item) => item.table === 'portfolio_cost_rates');
    assert.deepEqual(rates.map((item) => [item.action, item.after]), [
      ['create', { employment_type_id: seeded.internal, daily_rate: INTERNAL_RATE }],
    ], `${key}: the type's rate, never a person's`);
    assert.ok(!JSON.stringify(seen).includes(String(ALICE_RATE)), `${key}: no person's rate on the types page`);
  }
}

/**
 * The outputs that never carry a rate, to anyone: the contributors, the contract types, the
 * assistant's contributors, the search. The assistant and the MCP server read neither the rates
 * table nor the rates' service: they give a project's and a request's cost through the services of
 * the costs, as the Costs tab gives it to the same person (`AI_COST_IMPORTERS`).
 */
async function testNoOtherOutput(seeded: CostRatesSeed) {
  const { tenantId } = seeded;
  await inTenant(tenantId, async (runner) => {
    const opts = { manager: runner.manager };
    const members = new TeamMemberConfigService(null as any, new AuditService(null as any), null as any, null as any);
    assertNoRate(await members.list(tenantId, opts), 'contributor list (and the skills matrix export)');
    assertNoRate(await members.get(seeded.alice.contributor, opts), 'contributor detail');
    assertNoRate(await members.getMe(seeded.alice.user, tenantId, opts), 'own contributor');
    const types = new PortfolioEmploymentTypesService(null as any);
    assertNoRate(await types.list(tenantId, opts), 'contract types');
    assertNoRate(await types.get(seeded.internal, tenantId, opts), 'contract type');
    const rows = await readContributors({
      members,
      skills: { list: async () => ({ items: [] }) } as any,
      classification: { getAll: async () => ({ sources: [], categories: [], streams: [] }) } as any,
    }, { manager: runner.manager, tenantId, language: 'en', readsCompanies: true });
    assert.equal(rows.length, 2, 'the assistant reads both contributors');
    assertNoRate(rows, 'assistant and MCP contributors');
    const indexed = await runner.query(`SELECT label, summary, extra_json FROM search_index WHERE tenant_id = $1`, [tenantId]);
    assertNoRate(indexed, 'search index');
  });
  // No source of the assistant or of the MCP server reads the table or the rates' service; the
  // other services of the costs are imported by the files of `AI_COST_IMPORTERS` only, whose test
  // is ai-record-costs.integration.spec.ts. A new importer comes with a test.
  const aiRoot = backendPath('src', 'ai');
  const readers: string[] = [];
  const importers: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') walk(file);
      } else if (entry.name.endsWith('.ts')) {
        const source = fs.readFileSync(file, 'utf8');
        const rel = path.relative(aiRoot, file).split(path.sep).join('/');
        // The table by its name, or the rates' service by an import (`portfolio-cost-rates*`).
        if (source.includes('portfolio_cost_rates') || /(?:from|import|require)\s*\(?\s*['"][^'"]*portfolio-cost-rates[^'"]*['"]/.test(source)) {
          readers.push(rel);
        } else if (/(?:from|import|require)\s*\(?\s*['"][^'"]*portfolio-(?:time-)?costs?[-.][^'"]*['"]/.test(source)) {
          importers.push(`ai/${rel}`);
        }
      }
    }
  };
  walk(aiRoot);
  assert.deepEqual(readers, [], 'assistant and MCP sources that name portfolio_cost_rates or import the rates\' service');
  assert.deepEqual(importers.sort(), [...AI_COST_IMPORTERS], 'assistant and MCP sources that import the services of the costs');
}

async function run() {
  await dataSource.initialize();
  let seeded: CostRatesSeed | null = null;
  try {
    seeded = await seedCostRates('cost-confidential');
    const dated = () => inTenant(seeded!.tenantId, (runner) => runner.query(
      `SELECT updated_at::text AS at FROM portfolio_team_member_configs WHERE id = $1`, [seeded!.alice.contributor],
    ));
    const before = await dated();
    await writeRates(seeded, seeded.persons.costsAdmin.id);
    // The contributor's date, read by the list, the page and the assistant, does not tell of the rate.
    assert.deepEqual(await dated(), before, 'writing a person\'s rate leaves their contributor\'s date');
    const failures: string[] = [];
    for (const test of [testAuditLog, testRecordHistory, testSettingsHistory, testNoOtherOutput]) {
      try {
        await test(seeded);
        console.log(`  ok ${test.name}`);
      } catch (error) {
        failures.push(`${test.name}: ${(error as Error).message}`);
      }
    }
    if (failures.length) throw new Error(`${failures.length} failing\n  ${failures.join('\n  ')}`);
    console.log('portfolio-cost-rates-confidentiality.integration.spec: ok');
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
