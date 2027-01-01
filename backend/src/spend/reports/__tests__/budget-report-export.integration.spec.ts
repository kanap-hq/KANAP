// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import AdmZip = require('adm-zip');
import { lastValueFrom, from } from 'rxjs';
import { DataSource, EntityManager, QueryRunner } from 'typeorm';
import appDataSource from '../../../data-source';
import { ExportEventsInterceptor } from '../../../audit/export-events.interceptor';
import { applyDataAccess, DATA_ACCESS_HEADER } from '../../../data-access/data-access';
import { LIMITED_ROLE, PgClient, roleExists } from '../../../data-access/__tests__/data-access-test-helpers';
import { Seed, seed } from '../../../data-access/__tests__/data-access-line-seed';
import { budgetListAccess } from '../../budget-list/budget-list.runtime';
import { BudgetLinesService } from '../../budget-lines.service';
import { CapexItemsService, SpendItemsService } from '../../spend-items.service';
import { computeColumn, type CostLine } from '../../costing.util';
import { linesCalculation } from '../../round-inputs.util';
import { realSummaryDeps } from '../../__tests__/oracle/oracle-deps';
import { BudgetReportExportController } from '../budget-report-export.controller';
import { BUDGET_REPORT_EXPORT_LABELS } from '../budget-report-export.labels';
import { BudgetReportExportService } from '../budget-report-export.service';
import { parseBudgetReportParams } from '../budget-report-params';
// The screens' own code: the requests they send and the tables they show.
import * as R from '../../../../../frontend/src/pages/reports/reportAggregates';
import * as T from '../../../../../frontend/src/pages/reports/reportTables';

/**
 * The budget report exports against what the screens compute, on the data-scoped access reference
 * example (`data-access-line-seed.ts`) with amounts for two years, people priced per day on three lines
 * (their FTE, months, staff cost and days; two of them the year before too) and a dimension value on
 * those three, in one rolled-back transaction, each person in a savepoint after `applyDataAccess`.
 *
 * For each case, the expected table is the frontend files' (`frontend/src/pages/reports/`, imported
 * here) applied to the aggregate route's answer for the request the screen sends: the filter bar's
 * models built from the cost center subtree expanded as the browser does (a walk of the parent links),
 * independently of the server's recursive read. The file's sheet holds the same headers and rows, cells
 * as the file writes them, the totals as a footer row that each amount column adds up to. Then a person under data-scoped access (their lines only, the access line,
 * the header), refused requests, and the audit row with the row count.
 *
 * Needs the role kanap_data_limited (CI installs it); skipped without it, failed in CI.
 */

const dataSource = new DataSource({ ...(appDataSource.options as any), poolSize: 2 });
const Y = new Date().getFullYear();
const L = BUDGET_REPORT_EXPORT_LABELS.en;
const COLUMN_NAMES: Record<R.MetricKey, string> = { budget: 'Budget', revision: 'Revision', forecast: 'Forecast', follow_up: 'Actuals', landing: 'Expected landing' };
/** The collator the server gives the tables of an English export, as an English screen does. */
const COMPARE = new Intl.Collator('en').compare;
const CALENDAR_ID = '55555555-5555-4555-8555-555555555555';
const CALENDARS = new Map([[CALENDAR_ID, { name: 'Twenty', code: 'T20', days: Array(12).fill('20') as string[] }]]);

/**
 * A round of people priced per day on a 20-day calendar, from the real costing: `people` from month
 * `from` to December of `year`, at `dayPrice` a day. Its FTE (the year's average), its stored calculation.
 */
function staffRound(year: number, people: string, dayPrice: string, from = 1, to = 12) {
  const lines: CostLine[] = [{
    label: `${people} people`,
    quantity_unit: 'people',
    quantity: people,
    unit_price: dayPrice,
    price_basis: 'per_day',
    frequency: 'per_month',
    days_per_month: null,
    period_start: `${year}-${String(from).padStart(2, '0')}-01`,
    period_end: `${year}-${String(to).padStart(2, '0')}-${new Date(Date.UTC(year, to, 0)).getUTCDate()}`,
    working_day_profile_id: CALENDAR_ID,
  }];
  const result = computeColumn(lines, year, CALENDARS);
  return { fte: result.fte, calc: linesCalculation(lines, CALENDARS, result) };
}

/**
 * The staff of L1 to L3 in Y (the FTE 0.5, 1 and 1.5 every other case reads; L1 one person from January
 * to June), and of L1 and L2 in Y-1.
 */
const STAFF: Record<number, Array<ReturnType<typeof staffRound>>> = {
  [Y]: [staffRound(Y, '1', '400', 1, 6), staffRound(Y, '1', '500'), staffRound(Y, '1.5', '600')],
  [Y - 1]: [staffRound(Y - 1, '1', '300'), staffRound(Y - 1, '0.5', '450')],
};

const LABELS: T.ReportTableLabels = {
  columnNames: COLUMN_NAMES,
  columnFte: (column) => L.columnFte.replace('{{column}}', column),
  metric: L.metric,
  year: L.year,
  column: L.column,
  selection: L.selection,
  total: L.total,
  totalFte: L.totalFte,
  item: L.item,
  reference: L.reference,
  shareOfTotal: L.shareOfTotal,
  delta: L.delta,
  pctIncrease: L.pctIncrease,
  consolidationAccount: L.consolidationAccount,
  consolidationUnassigned: L.consolidationUnassigned,
  consolidationTotal: (metric) => L.consolidationTotal.replace('{{metric}}', metric),
  analyticsUnassigned: L.analyticsUnassigned,
  analyticsUnnamed: L.analyticsUnnamed,
  analyticsTotal: (metric) => L.analyticsTotal.replace('{{metric}}', metric),
  analyticsLines: L.analyticsLines,
  analyticsNature: L.analyticsNature,
  analyticsOpexShare: L.analyticsOpexShare,
  analyticsCapexShare: L.analyticsCapexShare,
  analyticsLevel: L.analyticsLevel,
  analyticsLevelValue: L.analyticsLevelValue,
  analyticsLevelLine: L.analyticsLevelLine,
  natureOpex: L.scope_opex,
  natureCapex: L.scope_capex,
  monthNames: T.shortMonthNames('en'),
  average: L.average,
  peak: L.peak,
  fte: L.measure_fte,
  staffCost: L.staffCost,
  costPerFte: L.costPerFte,
  days: L.days,
  dayCost: L.dayCost,
  dailyRate: L.dailyRate,
};

type Fixture = Seed & {
  axis2Name: string;
  category2Name: string;
  /** The seed's first dimension and its value, held by every line. */
  axis1: string;
  category1: string;
  /** Hosting (L1, L2; consolidation line 60 Software) and Support (L3; 61 Services). */
  accounts: { hosting: string; support: string };
  costCenters: Array<{ id: string; parent_id: string | null }>;
};
/** `permissions` as `PermissionGuard` sets them; none: no accounts page, so no consolidation line. */
type Person = { id: string; isAdmin: boolean; permissions?: Record<string, string> };

function clientOf(runner: QueryRunner): PgClient {
  return { query: async (sql: string, params?: unknown[]) => ({ rows: await runner.query(sql, params as any[]) }) } as unknown as PgClient;
}

function services() {
  const deps = realSummaryDeps({ scope: 'opex' });
  const item = (Service: any) => {
    const args: any[] = Array.from({ length: 11 }, () => undefined);
    args[4] = deps.allocationCalculator;
    args[6] = deps.fxRates;
    return new Service(...args);
  };
  const opex: SpendItemsService = item(SpendItemsService);
  const capex: CapexItemsService = item(CapexItemsService);
  const lines: BudgetLinesService = new (BudgetLinesService as any)(deps.allocationCalculator, deps.fxRates, undefined, undefined, opex, capex, undefined);
  return { opex, capex, lines, controller: new BudgetReportExportController(new BudgetReportExportService(opex, capex, lines)) };
}

async function as<T>(runner: QueryRunner, person: string, fn: (m: EntityManager) => Promise<T>): Promise<T> {
  await runner.query('SAVEPOINT person');
  try {
    await applyDataAccess(runner, person);
    return await fn(runner.manager);
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT person');
  }
}

/** Amounts for Y and Y+1 on every line, declared FTE on three of them, a value of the second dimension on L1 to L3. */
async function enrich(runner: QueryRunner, s: Seed): Promise<Fixture> {
  const q = (sql: string, params: unknown[]) => runner.query(sql, params);
  const labels = Object.keys(s.lines) as Array<keyof Seed['lines']>;
  for (const [index, label] of labels.entries()) {
    const line = s.lines[label];
    for (const year of [Y, Y + 1]) {
      let version: string | undefined = (await q(`SELECT id FROM spend_versions WHERE tenant_id = $1 AND spend_item_id = $2 AND budget_year = $3`, [s.tenantId, line, year]))[0]?.id;
      if (!version) {
        version = (await q(
          `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [s.tenantId, line, `Budget ${year}`, `${year}-01-01`, year],
        ))[0].id as string;
      }
      await q(`DELETE FROM spend_amounts WHERE tenant_id = $1 AND version_id = $2`, [s.tenantId, version]);
      // Distinct values with cents, so an order or a rounding slip shows.
      const planned = year === Y ? 100 * (index + 1) + 0.25 : 50 * (7 - index) + 0.5;
      await q(`INSERT INTO spend_amounts (tenant_id, version_id, period, planned) VALUES ($1, $2, $3, $4)`, [s.tenantId, version, `${year}-01-01`, planned]);
      if (year === Y && index < 3) await staff(q, s, version, year, STAFF[Y][index]);
    }
    if (index < 2) {
      // The year before: a version without amounts, its people only (the cost per FTE's first pair).
      const year = Y - 1;
      const version: string = (await q(`SELECT id FROM spend_versions WHERE tenant_id = $1 AND spend_item_id = $2 AND budget_year = $3`, [s.tenantId, line, year]))[0]?.id
        ?? (await q(
          `INSERT INTO spend_versions (tenant_id, spend_item_id, version_name, as_of_date, budget_year) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [s.tenantId, line, `Budget ${year}`, `${year}-01-01`, year],
        ))[0].id;
      await staff(q, s, version, year, STAFF[year][index]);
    }
    if (index < 3) {
      await q(`INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [s.tenantId, line, s.axis2, s.category2]);
    }
  }
  const axis2Name = (await q(`SELECT name FROM analytics_axes WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.axis2]))[0].name as string;
  const category2Name = (await q(`SELECT name FROM analytics_categories WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.category2]))[0].name as string;
  const costCenters = await q(`SELECT id, parent_id FROM cost_centers WHERE tenant_id = $1`, [s.tenantId]);
  const first = (await q(
    `SELECT axis_id, category_id FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2 AND axis_id <> $3`,
    [s.tenantId, s.lines.L1, s.axis2],
  ))[0];
  const chart = (await q(`INSERT INTO chart_of_accounts (tenant_id, code, name, country_iso) VALUES ($1, 'XR', 'Export chart', 'FR') RETURNING id`, [s.tenantId]))[0].id;
  const account = async (number: number, name: string, consolidation: number, consolidationName: string) => (await q(
    `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name, consolidation_account_number, consolidation_account_name)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [s.tenantId, chart, number, name, consolidation, consolidationName],
  ))[0].id as string;
  const accounts = { hosting: await account(7011, 'Hosting', 60, 'Software'), support: await account(7020, 'Support', 61, 'Services') };
  await q(`UPDATE spend_items SET account_id = $3 WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [s.tenantId, [s.lines.L1, s.lines.L2], accounts.hosting]);
  await q(`UPDATE spend_items SET account_id = $3 WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.lines.L3, accounts.support]);
  return { ...s, axis2Name, category2Name, axis1: first.axis_id, category1: first.category_id, accounts, costCenters };
}

/** A version's Budget round: computed from its people lines (FTE, months, staff cost, days). */
async function staff(q: (sql: string, params: unknown[]) => Promise<any>, s: Seed, version: string, year: number, round: ReturnType<typeof staffRound>): Promise<void> {
  const existing = (await q(`SELECT id FROM spend_round_inputs WHERE tenant_id = $1 AND version_id = $2 AND measure = 'planned'`, [s.tenantId, version]))[0]?.id;
  if (existing) {
    await q(`UPDATE spend_round_inputs SET method = 'computed', fte = $3, last_calculation = $4::jsonb WHERE tenant_id = $1 AND id = $2`, [s.tenantId, existing, round.fte, JSON.stringify(round.calc)]);
    return;
  }
  await q(
    `INSERT INTO spend_round_inputs (tenant_id, version_id, measure, period_start, period_end, method, fte, last_calculation)
     VALUES ($1, $2, 'planned', $3, $4, 'computed', $5, $6::jsonb)`,
    [s.tenantId, version, `${year}-01-01`, `${year}-12-31`, round.fte, JSON.stringify(round.calc)],
  );
}

/** The browser's subtree (`useCostCenterTree.descendantIds`): the node and every node below it. */
function browserSubtree(f: Fixture, id: string): string[] {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    if (out.has(current)) continue;
    out.add(current);
    for (const node of f.costCenters) if (node.parent_id === current) stack.push(node.id);
  }
  return [...out];
}

function ctxOf(m: EntityManager, f: Fixture, person: Person) {
  return { tenantId: f.tenantId, userId: person.id, userRoles: [], isAdmin: person.isAdmin, permissions: person.permissions ?? {}, manager: m };
}

function response(req: unknown) {
  const headers: Record<string, string> = {};
  let body: Buffer | null = null;
  const res: any = {
    req,
    headersSent: false,
    setHeader: (name: string, value: string) => { headers[name] = value; },
    getHeader: (name: string) => headers[name],
    send: (value: Buffer) => { body = value; res.headersSent = true; },
  };
  return { res, headers, body: () => body! };
}

type Report = 'comparison' | 'columns-compare' | 'top-lines' | 'increases-decreases' | 'consolidation' | 'analytics' | 'staffing' | 'cost-per-fte';
const HANDLER = {
  comparison: 'comparison',
  'columns-compare': 'columnsCompare',
  'top-lines': 'topLines',
  'increases-decreases': 'increasesDecreases',
  consolidation: 'consolidation',
  analytics: 'analytics',
  staffing: 'staffing',
  'cost-per-fte': 'costPerFte',
} as const;

function requestOf(m: EntityManager, f: Fixture, person: Person, report: Report, query: Record<string, unknown>) {
  return { queryRunner: { manager: m, isReleased: false }, tenant: { id: f.tenantId }, user: { sub: person.id }, query, path: `/reports/budget/${report}/export` };
}

async function exportFile(c: BudgetReportExportController, m: EntityManager, f: Fixture, person: Person, report: Report, query: Record<string, unknown>) {
  const out = response(requestOf(m, f, person, report, query));
  await (c as any)[HANDLER[report]](query, ctxOf(m, f, person), out.res);
  return out;
}

const unescape = (text: string) => text.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const columnIndex = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The sheets of a workbook by name, each as rows of cell texts ('' for an empty cell). */
function workbook(buffer: Buffer): Map<string, string[][]> {
  const zip = new AdmZip(buffer);
  const names = [...zip.readAsText('xl/workbook.xml').matchAll(/<sheet name="([^"]*)"/g)].map((m) => unescape(m[1]));
  const sheets = new Map<string, string[][]>();
  names.forEach((name, index) => {
    const xml = zip.readAsText(`xl/worksheets/sheet${index + 1}.xml`);
    const rows = [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/gs)].map((row) => {
      const cells: string[] = [];
      for (const m of row[1].matchAll(/<c r="([A-Z]+)\d+"[^>]*>(?:<is><t xml:space="preserve">([^<]*)<\/t><\/is>|<v>([^<]*)<\/v>)<\/c>/g)) {
        cells[columnIndex(m[1])] = unescape(m[2] ?? m[3]);
      }
      return Array.from(cells, (cell) => cell ?? '');
    });
    sheets.set(name, rows);
  });
  return sheets;
}

/** The style index of a cell of the first sheet (`B2`), '' when it has none. */
function styleOf(buffer: Buffer, ref: string): string {
  const xml = new AdmZip(buffer).readAsText('xl/worksheets/sheet1.xml');
  const cell = new RegExp(`<c r="${ref}"([^>]*)>`).exec(xml);
  assert.ok(cell, `cell ${ref} written`);
  return / s="(\d+)"/.exec(cell[1])?.[1] ?? '';
}

const trim = (row: string[]): string[] => {
  const out = [...row];
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out;
};

/** A table as the file writes it: headers, then each row's cells by column kind, then the footer unless limited. */
function written(table: T.ReportTableData, limited = false): string[][] {
  const cell = (kind: T.ReportTableColumnKind, value: unknown): string => {
    if (value === null || value === undefined) return '';
    if (kind === 'amount') return (Math.round((value as number) * 100) / 100).toFixed(2);
    return String(value);
  };
  const line = (row: T.ReportTableRow) => trim(table.columns.map((column) => cell(column.kind, row[column.key])));
  return [table.columns.map((column) => column.header), ...table.rows.map(line), ...(limited ? [] : table.footer.map(line))];
}

/** The data sheet of a one-table workbook (its name is the report title, cut and cleaned for Excel), then Parameters. */
function dataSheet(sheets: Map<string, string[][]>): string[][] {
  const names = [...sheets.keys()];
  assert.equal(names.length, 2, 'one table, then Parameters');
  assert.equal(names[1], 'Parameters');
  return sheets.get(names[0])!.map(trim);
}

/** Each amount column of the data rows adds up to the footer (the screen's total), to the cent. */
function assertColumnsAddUp(table: T.ReportTableData, what: string): void {
  assert.equal(table.footer.length, 1, `${what}: one total row`);
  for (const column of table.columns.filter((c) => c.kind === 'amount')) {
    const sum = table.rows.reduce((acc, row) => acc + Math.round(((row[column.key] as number | null) ?? 0) * 100), 0);
    assert.equal(sum, Math.round(((table.footer[0][column.key] as number | null) ?? 0) * 100), `${what}: column ${column.header} adds up to the total`);
  }
}

/** What the screen shows for a request: the aggregate route's answer (its service call), read by the frontend files. */
async function screenAnswer(svc: ReturnType<typeof services>, m: EntityManager, f: Fixture, person: Person, scope: R.BudgetScope, request: R.AggregateRequest) {
  const opts = { manager: m, access: budgetListAccess(ctxOf(m, f, person)) };
  const answer = scope === 'all'
    ? await svc.lines.summaryAggregateRequest(request, opts)
    : await (scope === 'capex' ? svc.capex : svc.opex).summaryAggregateRequest(request, opts);
  return answer as unknown as R.AggregateResult & { dataAccessLimited?: true };
}

async function testTables(runner: QueryRunner, f: Fixture): Promise<void> {
  const svc = services();
  const admin: Person = { id: f.persons.admin, isAdmin: true };
  await as(runner, admin.id, async (m) => {
    const inf = browserSubtree(f, f.inf);
    assert.equal(inf.length, 3, 'INF and its two centres');
    const filters = R.reportFilterModels({ costCenterIds: inf, runBuild: [], analytics: [[f.axis2, [f.category2]]], withFte: false });
    const address = { costCenter: f.inf, analytics: `${f.axis2}:${f.category2}` };

    // Comparison, every line type, cost center and dimension filters: L1 to L3.
    const years = [Y, Y + 1];
    const comparisonAnswer = await screenAnswer(svc, m, f, admin, 'all', R.trendRequest({ years, metrics: ['budget', 'revision'], windowYears: [Y - 2, Y - 1, Y, Y + 1, Y + 2], filters, measure: 'amount' }));
    const comparison = T.comparisonTable({ years, metrics: ['budget', 'revision'], measure: 'amount' }, comparisonAnswer, LABELS);
    const comparisonFile = await exportFile(svc.controller, m, f, admin, 'comparison', { ...address, startYear: String(Y), endYear: String(Y + 1), metrics: 'budget,revision', format: 'xlsx', language: 'en' });
    const comparisonSheets = workbook(comparisonFile.body());
    assert.deepEqual([...comparisonSheets.keys()], [L.comparisonSheet, 'Parameters']);
    assert.deepEqual(comparisonSheets.get(L.comparisonSheet)!.map(trim), written(comparison), 'comparison = the screen table');
    assert.equal(comparison.rows[0][String(Y)], (100.25 + 200.25 + 300.25), 'the filters keep L1 to L3');
    const parameters = comparisonSheets.get('Parameters')!.map(trim);
    assert.deepEqual(parameters.slice(1, 9), [
      ['Line type', 'All'],
      ['Measure', 'Amount'],
      ['Cost center', 'INF · INF'],
      [f.axis2Name, f.category2Name],
      ['Reporting currency', 'EUR'],
      ['Start year', String(Y)],
      ['End year', String(Y + 1)],
      ['Metrics', 'Budget, Revision'],
    ], 'the parameters in words');
    assert.match(comparisonFile.headers['Content-Disposition'], new RegExp(`filename="comparison-all-${Y}-${Y + 1}-\\d{4}-\\d{2}-\\d{2}\\.xlsx"`));

    // Columns compare, year-grouped (a pair picked twice adds up), then flat in FTE on INF-FR.
    const picked: T.ColumnSelection[] = [{ year: Y + 1, metric: 'budget' }, { year: Y, metric: 'budget' }, { year: Y, metric: 'budget' }];
    const sorted = T.sortColumnSelections(picked);
    const groupedAnswer = await screenAnswer(svc, m, f, admin, 'opex', R.columnsCompareRequest({ selections: sorted, filters, measure: 'amount' }));
    const grouped = T.columnsCompareTable({ selections: sorted, measure: 'amount', yearGrouping: true }, groupedAnswer, LABELS);
    assert.equal(grouped.grouped, true);
    const groupedFile = await exportFile(svc.controller, m, f, admin, 'columns-compare', {
      ...address, scope: 'opex', selections: picked.map((p) => `${p.year}:${p.metric}`).join(','), yearGrouping: 'true', format: 'xlsx', language: 'en',
    });
    const groupedSheets = workbook(groupedFile.body());
    assert.deepEqual(groupedSheets.get(L.columnsCompareSheet)!.map(trim), written(grouped), 'year-grouped = the screen table');
    assert.ok(groupedSheets.get('Parameters')!.some((row) => row[0] === 'Year grouping' && row[1] === 'Yes'));

    const infFr = browserSubtree(f, f.infFr);
    const fteFilters = R.reportFilterModels({ costCenterIds: infFr, runBuild: [], analytics: [], withFte: false });
    const flatPicked: T.ColumnSelection[] = [{ year: Y, metric: 'budget' }, { year: Y + 1, metric: 'budget' }];
    const fteAnswer = await screenAnswer(svc, m, f, admin, 'all', R.columnsCompareRequest({ selections: flatPicked, filters: fteFilters, measure: 'fte' }));
    const flat = T.columnsCompareTable({ selections: flatPicked, measure: 'fte', yearGrouping: false }, fteAnswer, LABELS);
    assert.equal(flat.rows[0].total, 0.5 + 1.5, 'the FTE declared on L1 and L3 (INF-FR)');
    assert.equal(flat.rows[1].total, null, 'nobody declares FTE in Y+1: blank');
    const flatFile = await exportFile(svc.controller, m, f, admin, 'columns-compare', {
      costCenter: f.infFr, measure: 'fte', selections: `${Y}:budget,${Y + 1}:budget`, format: 'xlsx', language: 'en',
    });
    assert.deepEqual(workbook(flatFile.body()).get(L.columnsCompareSheet)!.map(trim), written(flat), 'flat FTE = the screen table');
    assert.match(flatFile.headers['Content-Disposition'], /filename="budget-columns-compare-all-fte-/);

    // Top lines, OPEX, one line excluded, then the FTE top.
    const topAnswer = await screenAnswer(svc, m, f, admin, 'opex', R.topItemsRequest({
      scope: 'opex', year: Y, metric: 'budget', topCount: 3, excludedIds: [f.lines.L7], excludedAccounts: [], filters: {}, measure: 'amount',
    }));
    const top = T.topLinesTable({ year: Y, metric: 'budget', measure: 'amount' }, topAnswer, LABELS);
    assert.deepEqual(top.rows.map((row) => row.id), [f.lines.L6, f.lines.L5, f.lines.L4], 'largest first, L7 excluded');
    const topFile = await exportFile(svc.controller, m, f, admin, 'top-lines', {
      scope: 'opex', year: String(Y), metric: 'budget', top: '3', excludeIds: f.lines.L7, format: 'xlsx', language: 'en',
    });
    const topSheets = workbook(topFile.body());
    assert.deepEqual(topSheets.get(L.topLinesSheet)!.map(trim), written(top), 'top lines = the screen table, shares as fractions');
    const l7 = (await m.query(`SELECT item_number, product_name FROM spend_items WHERE tenant_id = $1 AND id = $2`, [f.tenantId, f.lines.L7]))[0];
    assert.ok(topSheets.get('Parameters')!.some((row) => row[0] === 'Exclude lines' && row[1] === `BL-${l7.item_number} ${l7.product_name}`), 'the excluded line by reference and name');

    const fteTopAnswer = await screenAnswer(svc, m, f, admin, 'all', R.topItemsRequest({
      scope: 'all', year: Y, metric: 'budget', topCount: 10, excludedIds: [], excludedAccounts: [], filters: {}, measure: 'fte',
    }));
    const fteTop = T.topLinesTable({ year: Y, metric: 'budget', measure: 'fte' }, fteTopAnswer, LABELS);
    assert.equal(fteTop.rows.length, 3, 'the lines declaring FTE only');
    const fteTopFile = await exportFile(svc.controller, m, f, admin, 'top-lines', { measure: 'fte', year: String(Y), metric: 'budget', top: '10', format: 'csv', language: 'en' });
    const csv = fteTopFile.body().toString('utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
    assert.equal(csv.length, 1 + fteTop.rows.length, 'CSV: header and the three lines');
    assert.equal(csv[0], 'Ref,Line,Budget FTE (' + Y + '),Share of total');
    assert.match(fteTopFile.headers['Content-Disposition'], new RegExp(`filename="top3-all-${Y}-budget-fte-`), 'named after the lines written');

    // Every line left out: the file is named after the number asked.
    const none = { excludeIds: Object.values(f.lines).join(','), top: '10', format: 'csv', language: 'en' };
    const emptyTop = await exportFile(svc.controller, m, f, admin, 'top-lines', { ...none, year: String(Y), metric: 'budget' });
    assert.match(emptyTop.headers['Content-Disposition'], new RegExp(`filename="top10-all-${Y}-budget-`));
    for (const direction of ['increase', 'both']) {
      const emptyDelta = await exportFile(svc.controller, m, f, admin, 'increases-decreases', {
        ...none, sourceYear: String(Y), sourceMetric: 'budget', destinationYear: String(Y + 1), destinationMetric: 'budget', direction,
      });
      assert.match(emptyDelta.headers['Content-Disposition'], new RegExp(`filename="top10-all-delta-${Y}-budget-to-`), `no line, ${direction}`);
    }
  });
  console.log('  comparison, columns compare (grouped, flat FTE) and top lines (amount, FTE) equal the screen tables: OK');
}

/** Increases and decreases, consolidation and analytics, each with a cost center and a dimension filter; increases and decreases in FTE too. */
async function testDeltaGroupTables(runner: QueryRunner, f: Fixture): Promise<void> {
  const svc = services();
  const admin: Person = { id: f.persons.admin, isAdmin: true };
  await as(runner, admin.id, async (m) => {
    const inf = browserSubtree(f, f.inf);
    const filters = R.reportFilterModels({ costCenterIds: inf, runBuild: [], analytics: [[f.axis2, [f.category2]]], withFte: false });
    const address = { costCenter: f.inf, analytics: `${f.axis2}:${f.category2}` };
    const source = { year: Y, metric: 'budget' as const };
    const destination = { year: Y + 1, metric: 'budget' as const };

    // Both directions: L1 and L2 rise, L3 falls; two requests, increases first.
    const modes: R.DeltaMode[] = ['increase', 'decrease'];
    const deltaAnswers = [];
    for (const request of R.deltaRequests({ scope: 'all', source, destination, modes, topCount: 10, excludedIds: [], excludedAccounts: [], filters, measure: 'amount' })) {
      deltaAnswers.push(await screenAnswer(svc, m, f, admin, 'all', request));
    }
    const delta = T.deltaTable({ source, destination, modes, measure: 'amount' }, deltaAnswers, LABELS);
    assert.deepEqual(delta.rows.map((row) => [row.id, row.direction]), [[f.lines.L1, 'increase'], [f.lines.L2, 'increase'], [f.lines.L3, 'decrease']]);
    assert.equal(delta.rows[0].pct_increase, (350.5 - 100.25) / 100.25, 'the change as a fraction of the source');
    const deltaFile = await exportFile(svc.controller, m, f, admin, 'increases-decreases', {
      ...address, sourceYear: String(Y), sourceMetric: 'budget', destinationYear: String(Y + 1), destinationMetric: 'budget', direction: 'both', top: '10', format: 'xlsx', language: 'en',
    });
    const deltaSheets = workbook(deltaFile.body());
    assert.deepEqual(dataSheet(deltaSheets), written(delta), 'increases and decreases = the screen table');
    const deltaParameters = deltaSheets.get('Parameters')!.map(trim);
    for (const pair of [['Source year', String(Y)], ['Source metric', 'Budget'], ['Destination year', String(Y + 1)], ['Destination metric', 'Budget'], ['Increase or decrease', 'Both'], ['Lines shown', '10']]) {
      assert.ok(deltaParameters.some((row) => row[0] === pair[0] && row[1] === pair[1]), `parameter ${pair.join(': ')}`);
    }
    assert.match(deltaFile.headers['Content-Disposition'], new RegExp(`filename="top2-1-all-delta-${Y}-budget-to-${Y + 1}-budget-decrease-increase-`));

    // FTE, OPEX, decreases: L2 left out by id, L1 by its account label; the FTE of Y+1 nobody declares.
    const fteAnswer = await screenAnswer(svc, m, f, admin, 'opex', R.deltaRequests({
      scope: 'opex', source, destination, modes: ['decrease'], topCount: 10, excludedIds: [f.lines.L2], excludedAccounts: ['7011 - Hosting'], filters: {}, measure: 'fte',
    })[0]);
    const fteDelta = T.deltaTable({ source, destination, modes: ['decrease'], measure: 'fte' }, [fteAnswer], LABELS);
    assert.deepEqual(fteDelta.rows.map((row) => [row.id, row.previous, row.current, row.delta]), [[f.lines.L3, 1.5, null, -1.5]]);
    const fteFile = await exportFile(svc.controller, m, f, admin, 'increases-decreases', {
      scope: 'opex', measure: 'fte', sourceYear: String(Y), sourceMetric: 'budget', destinationYear: String(Y + 1), destinationMetric: 'budget', direction: 'decrease', top: '10',
      excludeIds: f.lines.L2, excludeAccounts: '["7011 - Hosting"]', format: 'xlsx', language: 'en',
    });
    const fteSheets = workbook(fteFile.body());
    assert.deepEqual(dataSheet(fteSheets), written(fteDelta), 'FTE decreases = the screen table');
    assert.ok(fteSheets.get('Parameters')!.some((row) => row[0] === 'Exclude accounts' && row[1] === '7011 - Hosting'));

    // Consolidation: L1 and L2 on Software, L3 on Services; then Services and the unassigned lines left out.
    const years = [Y, Y + 1];
    const consolidationAnswer = await screenAnswer(svc, m, f, admin, 'all', R.consolidationRequest({ years, metric: 'budget', excludedAccountIds: [], filters, measure: 'amount' }));
    const consolidation = T.consolidationTable({ years, metric: 'budget', measure: 'amount' }, consolidationAnswer, LABELS);
    assert.deepEqual(consolidation.rows.map((row) => row.group), ['[60] Software', '[61] Services'], 'the first year\'s largest first');
    assertColumnsAddUp(consolidation, 'consolidation');
    const consolidationFile = await exportFile(svc.controller, m, f, admin, 'consolidation', {
      ...address, startYear: String(Y), endYear: String(Y + 1), metric: 'budget', format: 'xlsx', language: 'en',
    });
    assert.deepEqual(dataSheet(workbook(consolidationFile.body())), written(consolidation), 'consolidation = the screen table, the total last');
    const keptAnswer = await screenAnswer(svc, m, f, admin, 'all', R.consolidationRequest({ years, metric: 'budget', excludedAccountIds: [f.accounts.support, R.NO_CONSOLIDATION_LINE], filters: {}, measure: 'amount' }));
    const kept = T.consolidationTable({ years, metric: 'budget', measure: 'amount' }, keptAnswer, LABELS);
    assert.deepEqual(kept.rows.map((row) => row.group), ['[60] Software']);
    const keptFile = await exportFile(svc.controller, m, f, admin, 'consolidation', {
      startYear: String(Y), endYear: String(Y + 1), metric: 'budget', excludeAccounts: `${f.accounts.support},none`, format: 'xlsx', language: 'en',
    });
    const keptSheets = workbook(keptFile.body());
    assert.deepEqual(dataSheet(keptSheets), written(kept));
    assert.ok(keptSheets.get('Parameters')!.some((row) => row[0] === 'Exclude accounts' && row[1] === '[7020] Support, Unassigned'), 'the excluded accounts by label');

    // Analytics on the second dimension, filtered on the first: L1 to L3 hold its value, the other INF lines none.
    const analyticsFilters = R.reportFilterModels({ costCenterIds: inf, runBuild: [], analytics: [[f.axis1, [f.category1]]], withFte: false });
    const analyticsAnswer = await screenAnswer(svc, m, f, admin, 'all', R.analyticsRequest({ axisId: f.axis2, years, metric: 'budget', excludedIds: [], filters: analyticsFilters, measure: 'amount' }));
    const analytics = T.analyticsTable({ scope: 'all', years, metric: 'budget', measure: 'amount', dimension: f.axis2Name }, analyticsAnswer, LABELS);
    assert.deepEqual(new Set(analytics.rows.map((row) => row.group)), new Set([f.category2Name, L.analyticsUnassigned]));
    assertColumnsAddUp(analytics, 'analytics');
    const analyticsFile = await exportFile(svc.controller, m, f, admin, 'analytics', {
      costCenter: f.inf, analytics: `${f.axis1}:${f.category1}`, axis: f.axis2, startYear: String(Y), endYear: String(Y + 1), metric: 'budget', format: 'xlsx', language: 'en',
    });
    const analyticsSheets = workbook(analyticsFile.body());
    assert.deepEqual(dataSheet(analyticsSheets), written(analytics), 'analytics = the screen table, headed by the dimension');
    assert.ok(analyticsSheets.get('Parameters')!.some((row) => row[0] === 'Dimension' && row[1] === f.axis2Name));
    const valuedAnswer = await screenAnswer(svc, m, f, admin, 'all', R.analyticsRequest({ axisId: f.axis2, years, metric: 'budget', excludedIds: [R.NO_ANALYTICS_VALUE], filters: analyticsFilters, measure: 'amount' }));
    const valued = T.analyticsTable({ scope: 'all', years, metric: 'budget', measure: 'amount', dimension: f.axis2Name }, valuedAnswer, LABELS);
    const valuedFile = await exportFile(svc.controller, m, f, admin, 'analytics', {
      costCenter: f.inf, analytics: `${f.axis1}:${f.category1}`, axis: f.axis2, startYear: String(Y), endYear: String(Y + 1), metric: 'budget', excludeValues: 'none', format: 'csv', language: 'en',
    });
    const csv = valuedFile.body().toString('utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
    assert.equal(csv.length, 1 + valued.rows.length + 1, 'CSV: header, the valued group, the total');
    assert.equal(csv[0], `${f.axis2Name},${L.analyticsLines},${Y},${Y + 1}`);
  });

  // A person who cannot read the accounts page: every line unassigned, on the screen and in the file.
  const noAccounts: Person = { id: f.persons.admin, isAdmin: false };
  await as(runner, noAccounts.id, async (m) => {
    const years = [Y];
    const answer = await screenAnswer(svc, m, f, noAccounts, 'all', R.consolidationRequest({ years, metric: 'budget', excludedAccountIds: [], filters: {}, measure: 'amount' }));
    const expected = T.consolidationTable({ years, metric: 'budget', measure: 'amount' }, answer, LABELS);
    assert.deepEqual(expected.rows.map((row) => row.group), [L.consolidationUnassigned], 'no consolidation line without the accounts page');
    const file = await exportFile(svc.controller, m, f, noAccounts, 'consolidation', { startYear: String(Y), endYear: String(Y), metric: 'budget', format: 'xlsx', language: 'en' });
    assert.deepEqual(dataSheet(workbook(file.body())), written(expected), 'what the route gives them');
    const reader: Person = { ...noAccounts, permissions: { accounts: 'reader' } };
    const readerAnswer = await screenAnswer(svc, m, f, reader, 'all', R.consolidationRequest({ years, metric: 'budget', excludedAccountIds: [], filters: {}, measure: 'amount' }));
    const readerTable = T.consolidationTable({ years, metric: 'budget', measure: 'amount' }, readerAnswer, LABELS);
    assert.ok(readerTable.rows.some((row) => row.group === '[60] Software'), 'an accounts reader sees the consolidation lines');
    const readerFile = await exportFile(svc.controller, m, f, reader, 'consolidation', { startYear: String(Y), endYear: String(Y), metric: 'budget', format: 'xlsx', language: 'en' });
    assert.deepEqual(dataSheet(workbook(readerFile.body())), written(readerTable));
  });
  console.log('  increases and decreases (both, FTE), consolidation (exclusions, without the accounts page) and analytics equal the screen tables: OK');
}

const MONTH_KEYS = Array.from({ length: 12 }, (_, i) => T.staffingMonthKey(i + 1));

/**
 * The footer against the data rows: each additive column (FTE, costs, days) is the rows' sum, to the
 * cent, blank when no row has a value; each ratio is the ratio of the footer's totals.
 */
function assertFooter(table: T.ReportTableData, what: string, additive: string[], ratios: Array<[string, string, string]> = []): void {
  assert.equal(table.footer.length, 1, `${what}: one total row`);
  const footer = table.footer[0];
  for (const key of additive) {
    const values = table.rows.map((row) => row[key]).filter((value): value is number => typeof value === 'number');
    const total = footer[key];
    if (!values.length) assert.equal(total ?? null, null, `${what}: ${key} blank as every row`);
    else assert.equal(Math.round((total as number) * 100), values.reduce((sum, value) => sum + Math.round(value * 100), 0), `${what}: ${key} adds up`);
  }
  for (const [key, numerator, denominator] of ratios) {
    const den = footer[denominator] as number | null;
    if (den == null || den === 0) assert.equal(footer[key] ?? null, null, `${what}: ${key} blank without ${denominator}`);
    else assert.equal(footer[key], (footer[numerator] as number) / den, `${what}: ${key} is ${numerator} / ${denominator} of the totals`);
  }
}

/** Every pair's additive values and ratio in a cost per FTE or daily rate table. */
function assertPairFooter(table: T.ReportTableData, what: string, view: T.CostPerFteView, pairs: number): void {
  const [count, cost, ratio] = T.PAIR_VALUES[view];
  const additive: string[] = [];
  const ratios: Array<[string, string, string]> = [];
  for (let index = 0; index < pairs; index += 1) {
    additive.push(T.pairValueKey(index, count), T.pairValueKey(index, cost));
    ratios.push([T.pairValueKey(index, ratio), T.pairValueKey(index, cost), T.pairValueKey(index, count)]);
  }
  assertFooter(table, what, additive, ratios);
}

/** Staffing by month and cost per FTE (both views), each against the screen's table, with a cost center or a dimension. */
async function testFteTables(runner: QueryRunner, f: Fixture): Promise<void> {
  const svc = services();
  const admin: Person = { id: f.persons.admin, isAdmin: true };
  await as(runner, admin.id, async (m) => {
    const byCostCenter = { groupHeader: L.group_costCenter, groupLabels: { none: L.none_costCenter, unnamed: L.analyticsUnnamed }, compare: COMPARE };

    // Staffing by cost center, every line: INF-FR (L1 half a year, L3) and INF-ES (L2).
    const staffingAnswer = await screenAnswer(svc, m, f, admin, 'all', R.staffingRequest({ scope: 'all', year: Y, metric: 'budget', group: { kind: 'costCenter' }, filters: {} }));
    const staffing = T.staffingTable(byCostCenter, staffingAnswer, LABELS);
    assert.deepEqual(staffing.rows.map((row) => [row.groupKey, row.average, row.peak]), [[f.infFr, 2, 2.5], [f.infEs, 1, 1]], 'largest average first; L1 in the first half only');
    assertFooter(staffing, 'staffing', [...MONTH_KEYS, 'average']);
    const staffingFile = await exportFile(svc.controller, m, f, admin, 'staffing', { year: String(Y), metric: 'budget', format: 'xlsx', language: 'en' });
    const staffingSheets = workbook(staffingFile.body());
    assert.deepEqual([...staffingSheets.keys()], [L.staffingSheet, 'Parameters']);
    assert.deepEqual(staffingSheets.get(L.staffingSheet)!.map(trim), written(staffing), 'staffing = the screen table, months in English');
    assert.deepEqual(staffing.columns.slice(1, 4).map((column) => column.header), ['Jan', 'Feb', 'Mar']);
    // FTE show two decimals (`0.00`, style 8; 9 in bold on the total row), the value kept whole.
    assert.deepEqual([styleOf(staffingFile.body(), 'B2'), styleOf(staffingFile.body(), 'N2'), styleOf(staffingFile.body(), 'B4')], ['8', '8', '9'], 'staffing FTE in 0.00');
    const staffingParameters = staffingSheets.get('Parameters')!.map(trim);
    assert.deepEqual(staffingParameters.slice(1, 5), [['Line type', 'All'], ['Group by', 'Cost center'], ['Year', String(Y)], ['Column', 'Budget']], 'no measure, no currency: FTE only');
    assert.match(staffingFile.headers['Content-Disposition'], new RegExp(`filename="staffing-all-${Y}-budget-cost-center-`));

    // Staffing on the second dimension, under INF and with FTE: L1 to L3 hold its value. In French: the months too.
    const inf = browserSubtree(f, f.inf);
    const axisFilters = R.reportFilterModels({ costCenterIds: inf, runBuild: [], analytics: [], withFte: true });
    const axisAnswer = await screenAnswer(svc, m, f, admin, 'opex', R.staffingRequest({ scope: 'opex', year: Y, metric: 'budget', group: { kind: 'axis', axisId: f.axis2 }, filters: axisFilters }));
    const byAxis = { groupHeader: f.axis2Name, groupLabels: { none: L.none_axis, unnamed: L.analyticsUnnamed }, compare: COMPARE };
    const axisTable = T.staffingTable(byAxis, axisAnswer, LABELS);
    assert.deepEqual(axisTable.rows.map((row) => [row.group, row.average]), [[f.category2Name, 3]]);
    assertFooter(axisTable, 'staffing by dimension', [...MONTH_KEYS, 'average']);
    const axisQuery = { scope: 'opex', costCenter: f.inf, fte: 'with', group: `axis:${f.axis2}`, year: String(Y), metric: 'budget' };
    const axisFile = await exportFile(svc.controller, m, f, admin, 'staffing', { ...axisQuery, format: 'xlsx', language: 'en' });
    const axisSheets = workbook(axisFile.body());
    assert.deepEqual(dataSheet(axisSheets), written(axisTable), 'staffing by dimension = the screen table, headed by the dimension');
    assert.ok(axisSheets.get('Parameters')!.some((row) => row[0] === 'Group by' && row[1] === f.axis2Name));
    const french = (await exportFile(svc.controller, m, f, admin, 'staffing', { ...axisQuery, format: 'csv', language: 'fr' })).body().toString('utf8').replace(/^﻿/, '').split(/\r?\n/)[0];
    for (const word of [f.axis2Name, ...T.shortMonthNames('fr'), BUDGET_REPORT_EXPORT_LABELS.fr.average, BUDGET_REPORT_EXPORT_LABELS.fr.peak]) {
      assert.ok(french.includes(word), `French CSV header holds ${word}`);
    }

    // Cost per FTE, the screen's default pairs (Y-1 and Y), under INF: one request per pair.
    const pairs = T.distinctColumns([{ year: Y, metric: 'budget' }, { year: Y - 1, metric: 'budget' }]);
    const infFilters = R.reportFilterModels({ costCenterIds: inf, runBuild: [], analytics: [], withFte: false });
    const costAnswers = [];
    for (const request of R.costPerFteRequests({ scope: 'all', columns: pairs, group: { kind: 'costCenter' }, filters: infFilters })) {
      costAnswers.push(await screenAnswer(svc, m, f, admin, 'all', request));
    }
    const cost = T.costPerFteTable({ ...byCostCenter, view: 'fte', columns: pairs }, costAnswers, LABELS);
    assert.deepEqual(cost.columns.slice(1, 4).map((column) => [column.header, column.kind]), [
      [`FTE (Budget ${Y - 1})`, 'number'], [`Staff cost (Budget ${Y - 1})`, 'amount'], [`Cost per FTE (Budget ${Y - 1})`, 'amount'],
    ]);
    assert.deepEqual(cost.rows.map((row) => [row.groupKey, row.c0_fte, row.c1_fte]), [[f.infFr, 1, 2], [f.infEs, 0.5, 1]], 'by the FTE of the first pair');
    assertPairFooter(cost, 'cost per FTE', 'fte', 2);
    const costFile = await exportFile(svc.controller, m, f, admin, 'cost-per-fte', { costCenter: f.inf, pairs: `${Y - 1}:budget,${Y}:budget`, format: 'xlsx', language: 'en' });
    const costSheets = workbook(costFile.body());
    assert.deepEqual([...costSheets.keys()], [L.costPerFteSheet, 'Parameters']);
    assert.deepEqual(costSheets.get(L.costPerFteSheet)!.map(trim), written(cost), 'cost per FTE = the screen table, one header row');
    assert.deepEqual([styleOf(costFile.body(), 'B2'), styleOf(costFile.body(), 'C2')], ['8', '3'], 'FTE in 0.00, the cost an amount');
    const costParameters = costSheets.get('Parameters')!.map(trim);
    for (const pair of [['Group by', 'Cost center'], ['Show', 'Cost per FTE'], ['Columns', `Budget ${Y - 1}, Budget ${Y}`], ['Reporting currency', 'EUR']]) {
      assert.ok(costParameters.some((row) => row[0] === pair[0] && row[1] === pair[1]), `parameter ${pair.join(': ')}`);
    }
    assert.ok(!costParameters.some((row) => row[0] === 'Measure'), 'no measure picker');
    assert.match(costFile.headers['Content-Disposition'], new RegExp(`filename="cost-per-fte-all-cost-center-${Y - 1}-budget-`));

    // Daily rate by line, OPEX, the same pairs.
    const rateAnswers = [];
    for (const request of R.dailyRateRequests({ scope: 'opex', columns: pairs, group: { kind: 'item' }, filters: {} })) {
      rateAnswers.push(await screenAnswer(svc, m, f, admin, 'opex', request));
    }
    const rate = T.costPerFteTable({ groupHeader: L.group_item, groupLabels: { none: '', unnamed: L.analyticsUnnamed }, compare: COMPARE, view: 'rate', columns: pairs }, rateAnswers, LABELS);
    const lineOf = (row: T.ReportTableRow) => /DA line (L\d)/.exec(String(row.group))?.[1];
    assert.deepEqual(rate.rows.map((row) => [lineOf(row), row.c1_days, row.c1_rate]), [['L1', 120, 400], ['L2', 240, 500], ['L3', 360, 600]], 'by the days of the first pair; L1 half a year');
    assert.deepEqual(rate.rows.map((row) => row.c0_rate), [300, 450, null], 'a day costs its price; L3 had no staff the year before');
    assertPairFooter(rate, 'daily rate', 'rate', 2);
    const rateFile = await exportFile(svc.controller, m, f, admin, 'cost-per-fte', { scope: 'opex', group: 'item', view: 'rate', pairs: `${Y - 1}:budget,${Y}:budget`, format: 'xlsx', language: 'en' });
    const rateSheets = workbook(rateFile.body());
    assert.deepEqual(dataSheet(rateSheets), written(rate), 'daily rate = the screen table');
    assert.equal(styleOf(rateFile.body(), 'B2'), '8', 'days in 0.00');
    assert.deepEqual(rate.columns.slice(1, 4).map((column) => column.header), [`Days (Budget ${Y - 1})`, `Day cost (Budget ${Y - 1})`, `Daily rate (Budget ${Y - 1})`]);
    assert.ok(rateSheets.get('Parameters')!.some((row) => row[0] === 'Show' && row[1] === 'Daily rate'));
    assert.match(rateFile.headers['Content-Disposition'], new RegExp(`filename="daily-rate-opex-item-${Y - 1}-budget-`));
  });
  console.log('  staffing (cost center, dimension, French months) and cost per FTE (two pairs, daily rate) equal the screen tables, totals add up: OK');
}

/**
 * Several values per filter: the union of the picked nodes' subtrees, any of the kinds of spend, any
 * of a dimension's values (and every filter at once); one Parameters row per filter, its values
 * joined in the address order. L1 and L4 are run, L2 build; L4 holds a third value of the second
 * dimension, L1 to L3 its first.
 */
async function testSeveralValues(runner: QueryRunner, f: Fixture): Promise<void> {
  const svc = services();
  const admin: Person = { id: f.persons.admin, isAdmin: true };
  const q = (sql: string, params: unknown[]) => runner.query(sql, params);
  await runner.query('SAVEPOINT several');
  try {
    await q(`UPDATE spend_items SET run_build = 'run' WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [f.tenantId, [f.lines.L1, f.lines.L4]]);
    await q(`UPDATE spend_items SET run_build = 'build' WHERE tenant_id = $1 AND id = $2`, [f.tenantId, f.lines.L2]);
    const category3 = (await q(`INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, 'Third value') RETURNING id`, [f.tenantId, f.axis2]))[0].id as string;
    await q(`INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [f.tenantId, f.lines.L4, f.axis2, category3]);
    const budget = (label: keyof Fixture['lines']) => 100 * (['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'].indexOf(label) + 1) + 0.25;
    const sum = (...labels: Array<keyof Fixture['lines']>) => Math.round(labels.reduce((acc, label) => acc + budget(label) * 100, 0)) / 100;
    const allLines = (await q(`SELECT id FROM spend_items WHERE tenant_id = $1`, [f.tenantId])).length;
    assert.equal(allLines, 7, 'seven lines');

    await as(runner, admin.id, async (m) => {
      const years = [Y];
      // The file against the screen's table for the same picks, and the lines it keeps.
      const check = async (address: Record<string, string>, picks: R.ReportFilterPicks, expected: number, what: string) => {
        const answer = await screenAnswer(svc, m, f, admin, 'all', R.trendRequest({
          years, metrics: ['budget'], windowYears: [Y - 2, Y - 1, Y, Y + 1, Y + 2], filters: R.reportFilterModels(picks), measure: 'amount',
        }));
        const table = T.comparisonTable({ years, metrics: ['budget'], measure: 'amount' }, answer, LABELS);
        assert.equal(table.rows[0][String(Y)], expected, `${what}: the lines kept`);
        const file = await exportFile(svc.controller, m, f, admin, 'comparison', {
          ...address, startYear: String(Y), endYear: String(Y), metrics: 'budget', format: 'xlsx', language: 'en',
        });
        const sheets = workbook(file.body());
        assert.deepEqual(sheets.get(L.comparisonSheet)!.map(trim), written(table), `${what}: the file = the screen table`);
        assert.match(file.headers['Content-Disposition'], new RegExp(`filename="comparison-all-${Y}-${Y}-\\d{4}-\\d{2}-\\d{2}\\.xlsx"`), `${what}: the file name names no filter`);
        return sheets.get('Parameters')!.map(trim);
      };
      const inf = browserSubtree(f, f.inf);

      // A node and a node under it: the union is the group's subtree, each node named once in the address order.
      let parameters = await check({ costCenter: `${f.infFr},${f.inf}` }, { costCenterIds: inf, runBuild: [], analytics: [] }, sum('L1', 'L2', 'L3', 'L4'), 'nested nodes');
      assert.ok(parameters.some((row) => row[0] === 'Cost center' && row[1] === 'INF-FR · INF-FR, INF · INF'), 'the nodes joined');
      // Two sibling nodes: their two subtrees.
      const siblings = [...browserSubtree(f, f.infFr), ...browserSubtree(f, f.infEs)];
      await check({ costCenter: `${f.infFr},${f.infEs}` }, { costCenterIds: siblings, runBuild: [], analytics: [] }, sum('L1', 'L2', 'L3', 'L4'), 'sibling nodes');

      // Run and build: L1, L2, L4; build and not set: the others.
      parameters = await check({ runBuild: 'run,build' }, { costCenterIds: null, runBuild: ['run', 'build'], analytics: [] }, sum('L1', 'L2', 'L4'), 'run, build');
      assert.ok(parameters.some((row) => row[0] === 'Run or build' && row[1] === 'Run, Build'), 'the kinds of spend joined');
      parameters = await check({ runBuild: 'build,none' }, { costCenterIds: null, runBuild: ['build', 'none'], analytics: [] }, sum('L2', 'L3', 'L5', 'L6', 'L7'), 'build, not set');
      assert.ok(parameters.some((row) => row[0] === 'Run or build' && row[1] === 'Build, Not set'));

      // Two values of a dimension (the pair repeats the dimension): L1 to L4; with a value of none: every line.
      const twoValues = { analytics: `${f.axis2}:${category3},${f.axis2}:${f.category2}` };
      parameters = await check(twoValues, { costCenterIds: null, runBuild: [], analytics: [[f.axis2, [category3, f.category2]]] }, sum('L1', 'L2', 'L3', 'L4'), 'two values');
      assert.ok(parameters.some((row) => row[0] === f.axis2Name && row[1] === `Third value, ${f.category2Name}`), 'the values joined');
      parameters = await check(
        { analytics: `${f.axis2}:${category3},${f.axis2}:none` },
        { costCenterIds: null, runBuild: [], analytics: [[f.axis2, [category3, 'none']]] },
        sum('L4', 'L5', 'L6', 'L7'),
        'a value and no value',
      );
      assert.ok(parameters.some((row) => row[0] === f.axis2Name && row[1] === 'Third value, No value'));

      // Every filter at once: each applies (L1 and L4 are run, under INF, on the two values).
      parameters = await check(
        { costCenter: `${f.inf},${f.infEs}`, runBuild: 'run', ...twoValues },
        { costCenterIds: inf, runBuild: ['run'], analytics: [[f.axis2, [category3, f.category2]]] },
        sum('L1', 'L4'),
        'every filter',
      );
      assert.deepEqual(parameters.slice(1, 6), [
        ['Line type', 'All'],
        ['Measure', 'Amount'],
        ['Cost center', 'INF · INF, INF-ES · INF-ES'],
        ['Run or build', 'Run'],
        [f.axis2Name, `Third value, ${f.category2Name}`],
      ], 'one row per filter');
    });
  } finally {
    await runner.query('ROLLBACK TO SAVEPOINT several');
  }
  console.log('  several values per filter: union of subtrees, any kind of spend, any value of a dimension, every filter at once, one Parameters row per filter: OK');
}

async function testLimited(runner: QueryRunner, f: Fixture): Promise<void> {
  const svc = services();
  const marta: Person = { id: f.persons.marta, isAdmin: false };
  await as(runner, marta.id, async (m) => {
    const answer = await screenAnswer(svc, m, f, marta, 'all', R.topItemsRequest({
      scope: 'all', year: Y, metric: 'budget', topCount: 10, excludedIds: [], excludedAccounts: [], filters: {}, measure: 'amount',
    }));
    assert.equal(answer.dataAccessLimited, true);
    const expected = T.topLinesTable({ year: Y, metric: 'budget', measure: 'amount' }, answer, LABELS);
    assert.deepEqual(new Set(expected.rows.map((row) => row.id)), new Set([f.lines.L2, f.lines.L3, f.lines.L4, f.lines.L5]), 'her lines only');
    const file = await exportFile(svc.controller, m, f, marta, 'top-lines', { year: String(Y), metric: 'budget', top: '10', format: 'xlsx', language: 'en' });
    const sheets = workbook(file.body());
    assert.deepEqual(sheets.get(L.topLinesSheet)!.map(trim), written(expected), 'the screen table on her lines');
    assert.ok(sheets.get('Parameters')!.some((row) => row[0] === 'Computed on your access'), 'the access line');
    assert.equal(file.headers[DATA_ACCESS_HEADER], 'limited');
    await assert.rejects(
      () => exportFile(svc.controller, m, f, marta, 'top-lines', { year: String(Y), metric: 'budget', top: '10', excludeIds: f.lines.L1 }),
      (error: any) => error.getStatus?.() === 400 && /is not a line of this report/.test(error.message),
      'a line she cannot read cannot be excluded',
    );

    // Consolidation and increases and decreases on her lines: no total row.
    const years = [Y, Y + 1];
    const consolidation = T.consolidationTable({ years, metric: 'budget', measure: 'amount' }, await screenAnswer(svc, m, f, marta, 'all', R.consolidationRequest({
      years, metric: 'budget', excludedAccountIds: [], filters: {}, measure: 'amount',
    })), LABELS);
    const consolidationFile = await exportFile(svc.controller, m, f, marta, 'consolidation', { startYear: String(Y), endYear: String(Y + 1), metric: 'budget', format: 'xlsx', language: 'en' });
    const consolidationSheets = workbook(consolidationFile.body());
    assert.deepEqual(dataSheet(consolidationSheets), written(consolidation, true), 'consolidation on her lines, no total');
    assert.ok(consolidationSheets.get('Parameters')!.some((row) => row[0] === 'Computed on your access'));
    const source = { year: Y, metric: 'budget' as const };
    const destination = { year: Y + 1, metric: 'budget' as const };
    const answers = [];
    for (const request of R.deltaRequests({ scope: 'all', source, destination, modes: ['increase', 'decrease'], topCount: 10, excludedIds: [], excludedAccounts: [], filters: {}, measure: 'amount' })) {
      answers.push(await screenAnswer(svc, m, f, marta, 'all', request));
    }
    const delta = T.deltaTable({ source, destination, modes: ['increase', 'decrease'], measure: 'amount' }, answers, LABELS);
    assert.deepEqual(new Set(delta.rows.map((row) => row.id)), new Set([f.lines.L2, f.lines.L3, f.lines.L4, f.lines.L5]), 'her lines only');
    const deltaFile = await exportFile(svc.controller, m, f, marta, 'increases-decreases', {
      sourceYear: String(Y), sourceMetric: 'budget', destinationYear: String(Y + 1), destinationMetric: 'budget', direction: 'both', top: '10', format: 'xlsx', language: 'en',
    });
    assert.deepEqual(dataSheet(workbook(deltaFile.body())), written(delta));
    assert.equal(deltaFile.headers[DATA_ACCESS_HEADER], 'limited');

    // Staffing and cost per FTE on her lines: L3 (INF-FR) and L2 (INF-ES); no total row.
    const byCostCenter = { groupHeader: L.group_costCenter, groupLabels: { none: L.none_costCenter, unnamed: L.analyticsUnnamed }, compare: COMPARE };
    const staffingAnswer = await screenAnswer(svc, m, f, marta, 'all', R.staffingRequest({ scope: 'all', year: Y, metric: 'budget', group: { kind: 'costCenter' }, filters: {} }));
    assert.equal(staffingAnswer.dataAccessLimited, true);
    const staffing = T.staffingTable(byCostCenter, staffingAnswer, LABELS);
    assert.deepEqual(staffing.rows.map((row) => [row.groupKey, row.average]), [[f.infFr, 1.5], [f.infEs, 1]], 'her lines only');
    const staffingFile = await exportFile(svc.controller, m, f, marta, 'staffing', { year: String(Y), metric: 'budget', format: 'xlsx', language: 'en' });
    const staffingSheets = workbook(staffingFile.body());
    assert.deepEqual(dataSheet(staffingSheets), written(staffing, true), 'staffing on her lines, no total');
    assert.ok(staffingSheets.get('Parameters')!.some((row) => row[0] === 'Computed on your access'));
    assert.equal(staffingFile.headers[DATA_ACCESS_HEADER], 'limited');
    const pairs = [{ year: Y - 1, metric: 'budget' as const }, { year: Y, metric: 'budget' as const }];
    const costAnswers = [];
    for (const request of R.costPerFteRequests({ scope: 'all', columns: pairs, group: { kind: 'costCenter' }, filters: {} })) {
      costAnswers.push(await screenAnswer(svc, m, f, marta, 'all', request));
    }
    const cost = T.costPerFteTable({ ...byCostCenter, view: 'fte', columns: pairs }, costAnswers, LABELS);
    assert.deepEqual(cost.rows.map((row) => [row.groupKey, row.c0_fte, row.c1_fte]), [[f.infEs, 0.5, 1], [f.infFr, null, 1.5]]);
    const costFile = await exportFile(svc.controller, m, f, marta, 'cost-per-fte', { pairs: `${Y - 1}:budget,${Y}:budget`, format: 'xlsx', language: 'en' });
    assert.deepEqual(dataSheet(workbook(costFile.body())), written(cost, true), 'cost per FTE on her lines, no total');
    assert.equal(costFile.headers[DATA_ACCESS_HEADER], 'limited');
  });
  console.log('  limited: her lines only, the access line and header: OK');
}

async function testRefused(runner: QueryRunner, f: Fixture): Promise<void> {
  const svc = services();
  const admin: Person = { id: f.persons.admin, isAdmin: true };
  const missing = '00000000-0000-4000-8000-000000000000';
  const top = { year: String(Y), metric: 'budget', top: '10' };
  const comparison = { startYear: String(Y), endYear: String(Y + 1), metrics: 'budget' };
  const delta = { sourceYear: String(Y), sourceMetric: 'budget', destinationYear: String(Y + 1), destinationMetric: 'budget', direction: 'increase', top: '10' };
  const range = { startYear: String(Y), endYear: String(Y + 1), metric: 'budget' };
  const staffing = { year: String(Y), metric: 'budget' };
  const costPerFte = { pairs: `${Y - 1}:budget,${Y}:budget` };
  const cases: Array<[Report, Record<string, unknown>, RegExp]> = [
    ['comparison', { ...comparison, sort: 'name' }, /Unknown parameter: sort/],
    ['comparison', { endYear: String(Y), metrics: 'budget' }, /startYear is required/],
    ['comparison', { ...comparison, startYear: String(Y - 3) }, /startYear must be between/],
    ['comparison', { ...comparison, startYear: String(Y + 1), endYear: String(Y) }, /startYear must not be after endYear/],
    ['comparison', { ...comparison, metrics: 'budget,budget' }, /names a column twice/],
    ['comparison', { ...comparison, metrics: 'forecast' }, /the column forecast is hidden/],
    ['comparison', { ...comparison, metrics: 'actuals' }, /unknown column actuals/],
    ['comparison', { ...comparison, scope: 'opex,capex' }, /scope must be all, opex or capex/],
    ['comparison', { ...comparison, measure: 'days' }, /measure must be amount or fte/],
    ['comparison', { ...comparison, costCenter: missing }, /no such cost center/],
    ['comparison', { ...comparison, costCenter: `${f.inf},${missing}` }, /no such cost center/],
    ['comparison', { ...comparison, costCenter: 'INF' }, /costCenter must be cost center ids/],
    ['comparison', { ...comparison, costCenter: `${f.inf},${f.inf}` }, /costCenter names a value twice/],
    ['comparison', { ...comparison, costCenter: [f.inf, f.infFr] }, /costCenter must be given once/],
    ['comparison', { ...comparison, runBuild: 'both' }, /runBuild must be run, build or none/],
    ['comparison', { ...comparison, runBuild: 'run,both' }, /runBuild must be run, build or none/],
    ['comparison', { ...comparison, runBuild: 'run,none,run' }, /runBuild names a value twice/],
    ['comparison', { ...comparison, fte: 'without' }, /fte must be with/],
    ['comparison', { ...comparison, analytics: f.axis2 }, /analytics must read/],
    ['comparison', { ...comparison, analytics: `${missing}:none` }, /is not an enabled dimension/],
    ['comparison', { ...comparison, analytics: `${f.axis2}:${missing}` }, /is not a value of the dimension/],
    ['comparison', { ...comparison, analytics: `${f.axis2}:none,${f.axis2}:none` }, /analytics names a value twice/],
    ['comparison', { ...comparison, analytics: `${f.axis2}:${f.category2},${f.axis2}:${f.category2.toUpperCase()}` }, /analytics names a value twice/],
    ['comparison', { ...comparison, analytics: `${f.axis2}:${f.category2},${f.axis2}:${missing}` }, /is not a value of the dimension/],
    ['columns-compare', { selections: `${Y}-budget` }, /selections must read/],
    ['columns-compare', { selections: Array.from({ length: 11 }, () => `${Y}:budget`).join(',') }, /10 pairs at most/],
    ['columns-compare', { selections: `${Y}:budget`, yearGrouping: 'yes' }, /yearGrouping must be true or false/],
    ['top-lines', { ...top, year: String(Y + 2) }, /year must be between/],
    ['top-lines', { ...top, top: '0' }, /top must be a whole number/],
    ['top-lines', { ...top, excludeIds: 'L1' }, /excludeIds must be line ids/],
    ['top-lines', { ...top, excludeIds: missing }, /is not a line of this report/],
    ['top-lines', { ...top, excludeAccounts: 'Licences' }, /excludeAccounts must be a JSON list/],
    ['top-lines', { ...top, excludeAccounts: '["6011 Licences"]' }, /no line holds the account 6011 Licences/],
    ['top-lines', { ...top, format: 'pdf' }, /format must be csv or xlsx/],
    ['increases-decreases', { ...delta, sourceYear: undefined }, /sourceYear is required/],
    ['increases-decreases', { ...delta, sourceYear: String(Y - 3) }, /sourceYear must be between/],
    ['increases-decreases', { ...delta, destinationYear: String(Y + 3) }, /destinationYear must be between/],
    ['increases-decreases', { ...delta, sourceMetric: 'actuals' }, /sourceMetric: unknown column actuals/],
    ['increases-decreases', { ...delta, destinationMetric: 'forecast' }, /destinationMetric: the column forecast is hidden/],
    ['increases-decreases', { ...delta, direction: 'up' }, /direction must be increase, decrease or both/],
    ['increases-decreases', { ...delta, direction: undefined }, /direction is required/],
    ['increases-decreases', { ...delta, top: 'ten' }, /top must be a whole number/],
    ['increases-decreases', { ...delta, excludeIds: missing }, /is not a line of this report/],
    ['increases-decreases', { ...delta, excludeAccounts: '["6011 Licences"]' }, /no line holds the account 6011 Licences/],
    ['increases-decreases', { ...delta, year: String(Y) }, /Unknown parameter: year/],
    ['consolidation', { ...range, startYear: String(Y - 2) }, /startYear must be between/],
    ['consolidation', { ...range, endYear: String(Y + 2) }, /endYear must be between/],
    ['consolidation', { ...range, metric: undefined }, /metric is required/],
    ['consolidation', { ...range, excludeAccounts: '7011' }, /excludeAccounts must be account ids or none/],
    ['consolidation', { ...range, excludeAccounts: missing }, /is not an account of this report/],
    ['consolidation', { ...range, excludeAccounts: 'none,none' }, /names a value twice/],
    ['consolidation', { ...range, excludeAccounts: '["7011 - Hosting"]' }, /excludeAccounts must be account ids or none/],
    ['analytics', { ...range, axis: 'default' }, /axis must be a dimension id/],
    ['analytics', { ...range, axis: missing }, /is not an enabled dimension of these lines/],
    ['analytics', { ...range, axis: f.axis2, excludeValues: 'Cloud' }, /excludeValues must be value ids or none/],
    ['analytics', { ...range, axis: f.axis1, excludeValues: f.category2 }, /is not a value of this dimension/],
    ['analytics', { ...range, axis: f.axis2, excludeAccounts: 'none' }, /Unknown parameter: excludeAccounts/],
    ['staffing', { ...staffing, group: 'department' }, /group must be costCenter, item, supplier or axis/],
    ['staffing', { ...staffing, group: 'axis:default' }, /group must be costCenter, item, supplier or axis/],
    ['staffing', { ...staffing, group: `axis:${missing}` }, /is not an enabled dimension of these lines/],
    ['staffing', { ...staffing, year: undefined }, /year is required/],
    ['staffing', { ...staffing, year: String(Y + 2) }, /year must be between/],
    ['staffing', { ...staffing, metric: 'forecast' }, /metric: the column forecast is hidden/],
    ['staffing', { ...staffing, measure: 'fte' }, /Unknown parameter: measure/],
    ['staffing', { ...staffing, costCenter: missing }, /no such cost center/],
    ['cost-per-fte', { ...costPerFte, view: 'days' }, /view must be fte or rate/],
    ['cost-per-fte', { ...costPerFte, pairs: undefined }, /pairs is required/],
    ['cost-per-fte', { ...costPerFte, pairs: `${Y}-budget` }, /pairs must read/],
    ['cost-per-fte', { ...costPerFte, pairs: `${Y}:budget:x` }, /pairs must read/],
    ['cost-per-fte', { ...costPerFte, pairs: [Y - 2, Y - 1, Y, Y + 1, Y + 2].map((y) => `${y}:budget`).join(',') }, /4 pairs at most/],
    ['cost-per-fte', { ...costPerFte, pairs: `${Y}:budget,${Y - 1}:budget,${Y}:budget` }, /names a pair twice/],
    ['cost-per-fte', { ...costPerFte, pairs: `${Y - 3}:budget` }, /pairs must be between/],
    ['cost-per-fte', { ...costPerFte, pairs: `${Y}:actuals` }, /pairs: unknown column actuals/],
    ['cost-per-fte', { ...costPerFte, pairs: `${Y}:forecast` }, /pairs: the column forecast is hidden/],
    ['cost-per-fte', { ...costPerFte, group: 'project' }, /group must be costCenter, item, supplier or axis/],
    ['cost-per-fte', { ...costPerFte, year: String(Y) }, /Unknown parameter: year/],
  ];
  await as(runner, admin.id, async (m) => {
    for (const [report, query, message] of cases) {
      await assert.rejects(
        () => exportFile(svc.controller, m, f, admin, report, query),
        (error: any) => error.getStatus?.() === 400 && message.test(error.message),
        `${report} ${JSON.stringify(query)}`,
      );
    }
  });
  console.log(`  refused: ${cases.length} invalid requests, each a 400: OK`);
}

/**
 * The analytics report without `axis` groups on the first enabled dimension, in the dimensions' order
 * (none stands apart); without an enabled dimension it is refused with a 400.
 */
async function testAnalyticsAxisChosen(runner: QueryRunner, f: Fixture): Promise<void> {
  const range = { startYear: String(Y), endYear: String(Y + 1), metric: 'budget' };
  const parse = (m: EntityManager) => parseBudgetReportParams('analytics', { ...range }, { manager: m, tenantId: f.tenantId, currentYear: Y });
  const axisOf = async (m: EntityManager) => {
    const params = await parse(m);
    return params.report === 'analytics' ? params.axis.id : null;
  };
  await as(runner, f.persons.admin, async (m) => {
    const enabled: Array<{ id: string }> = await m.query(
      `SELECT id FROM analytics_axes
        WHERE tenant_id = $1 AND status::text = 'enabled' AND (disabled_at IS NULL OR disabled_at > now())
        ORDER BY sort_order, lower(name), code, id`,
      [f.tenantId],
    );
    assert.ok(enabled.length >= 2, 'the fixture has two enabled dimensions');
    assert.equal(await axisOf(m), enabled[0].id, 'no axis: the first enabled dimension');
    await m.query(`UPDATE analytics_axes SET status = 'disabled', disabled_at = now() WHERE tenant_id = $1 AND id = $2`, [f.tenantId, enabled[0].id]);
    assert.equal(await axisOf(m), enabled[1].id, 'the first one disabled: the next one');
    await m.query(`UPDATE analytics_axes SET status = 'disabled', disabled_at = now() WHERE tenant_id = $1`, [f.tenantId]);
    await assert.rejects(
      () => parse(m),
      (error: any) => error.getStatus?.() === 400 && /There is no enabled dimension for these lines\./.test(error.message),
      'no enabled dimension: a 400',
    );
  });
  console.log('  analytics without axis: the first enabled dimension, none enabled a 400: OK');
}

/** The audit row the export interceptor writes, completed with the format and the data row count. */
async function testAudit(runner: QueryRunner, f: Fixture): Promise<void> {
  const svc = services();
  const admin: Person = { id: f.persons.admin, isAdmin: true };
  // The total rows are not counted: consolidation (Software, Services and the unassigned lines),
  // staffing (INF-FR, INF-ES), cost per FTE by line (L1 to L3).
  const cases: Array<[Report, Record<string, unknown>, number]> = [
    ['staffing', { year: String(Y), metric: 'budget', format: 'xlsx', language: 'en' }, 2],
    ['cost-per-fte', { group: 'item', pairs: `${Y - 1}:budget,${Y}:budget`, format: 'csv', language: 'en' }, 3],
    ['top-lines', { scope: 'opex', year: String(Y), metric: 'budget', top: '4', format: 'xlsx', language: 'en' }, 4],
    ['consolidation', { startYear: String(Y), endYear: String(Y), metric: 'budget', format: 'xlsx', language: 'en' }, 3],
    ['increases-decreases', {
      sourceYear: String(Y), sourceMetric: 'budget', destinationYear: String(Y + 1), destinationMetric: 'budget', direction: 'both', top: '2', format: 'csv', language: 'en',
    }, 4],
  ];
  await as(runner, admin.id, async (m) => {
    for (const [report, query, count] of cases) {
      const req = requestOf(m, f, admin, report, query);
      const out = response(req);
      const handler = (BudgetReportExportController.prototype as any)[HANDLER[report]];
      const context: any = {
        getType: () => 'http',
        getClass: () => BudgetReportExportController,
        getHandler: () => handler,
        switchToHttp: () => ({ getRequest: () => req, getResponse: () => out.res }),
      };
      const call = () => from((svc.controller as any)[HANDLER[report]](query, ctxOf(m, f, admin), out.res) as Promise<void>);
      await lastValueFrom(new ExportEventsInterceptor().intercept(context, { handle: call }), { defaultValue: undefined });
      const rows: Array<{ after: any }> = await m.query(
        `SELECT after_json AS after FROM audit_log WHERE tenant_id = $1 AND table_name = 'export' AND after_json->>'path' = $2`,
        [f.tenantId, `/reports/budget/${report}/export`],
      );
      assert.equal(rows.length, 1, `${report}: one export row`);
      assert.deepEqual(
        { resource: rows[0].after.resource, format: rows[0].after.format, rows: rows[0].after.rows },
        { resource: `reports/budget/${report}`, format: query.format, rows: count },
        report,
      );
    }
  });
  console.log('  audit: the export row carries the format and the row count: OK');
}

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    if (!(await roleExists(clientOf(runner)))) {
      if (process.env.CI) assert.fail(`CI installs ${LIMITED_ROLE} before the migrations (infra/scripts/data-access-role.sql)`);
      console.log(`budget report export: ${LIMITED_ROLE} not installed, skipped`);
      return;
    }
    console.log('budget report exports against the screen tables');
    await runner.startTransaction();
    try {
      const f = await enrich(runner, await seed(clientOf(runner)));
      await testTables(runner, f);
      await testDeltaGroupTables(runner, f);
      await testFteTables(runner, f);
      await testSeveralValues(runner, f);
      await testLimited(runner, f);
      await testRefused(runner, f);
      await testAnalyticsAxisChosen(runner, f);
      await testAudit(runner, f);
    } finally {
      await runner.rollbackTransaction();
    }
  } finally {
    await runner.release();
    await dataSource.destroy();
  }
  console.log('budget-report-export.integration.spec: OK');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
