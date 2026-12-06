// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager, QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { BudgetLinesService } from '../budget-lines.service';
import { CapexItemsService, SpendItemsService } from '../spend-items.service';
import { FIXED_SLOTS } from '../spend-summary.builder';
import { realSummaryDeps } from './oracle/oracle-deps';
import { seedListFixture } from './oracle/budget-list.fixture';
// The very functions the screen runs (pure, without an import): what the report asks, how it reads.
import * as R from '../../../../frontend/src/pages/reports/reportAggregates';

/**
 * The total of the "Analytics dimensions" report is the total of the lines it counts.
 *
 * The report (`frontend/src/pages/reports/AnalyticsCategoryReport.tsx`) groups the budget lines by
 * their value on one dimension and sums a budget column per year, and a person reads their result by
 * activity in it. Four readings of the same amounts, on one seeded space, at the same window and the
 * same filters, compared to the cent:
 * - the `totals` the screen reads (`readAnalytics` on the aggregate grouped by the dimension);
 * - the sum of its groups, "Unassigned" included;
 * - the same aggregate without any group;
 * - the amounts the list of lines shows for them (`GET …/summary`, the rows the grid draws) and the
 *   list's own footer (`GET …/summary/totals`), on the window of the report and as the list a report
 *   row opens: every status, End of validity blank or after 31 December of the year before its first
 *   year (`windowModel` below).
 *
 * Every line is in one group and one only, proved by the detail aggregate (`analyticsLinesRequest`):
 * each line once, under the value of the report's group, and the lines of a value summing to its row.
 * The last check names what the report reads and the default list does not: the budget list shows the
 * Enabled lines (1 January of this year), the report the lines still active on 1 January of its first
 * year, so their totals differ by the lines that ended in the year before.
 *
 * The space is the list engine's fixture (`oracle/budget-list.fixture.ts`), seeded in a rolled-back
 * transaction: OPEX and CAPEX lines, three enabled dimensions and one disabled, values switched off
 * still on their lines, lines without a value, ends of validity before the window, in the middle of
 * the displayed year and in the future, and amounts in EUR, USD, GBP, CHF and JPY (no rate: left out
 * of every reading, as `fxMissing` names them).
 *
 * Local: DATABASE_URL=postgres://app:app@localhost:5432/appdb_<lot> npx ts-node
 *   src/spend/__tests__/analytics-report-total-invariant.integration.spec.ts
 * Options: ANALYTICS_TOTAL_SEED, ANALYTICS_TOTAL_SCOPES (`opex,capex,all` by default).
 */

type Row = Record<string, any>;
type Scope = 'opex' | 'capex' | 'all';

const Y = new Date().getFullYear();
const SEED = Number(process.env.ANALYTICS_TOTAL_SEED ?? 20261206);
const SCOPES: Scope[] = (process.env.ANALYTICS_TOTAL_SCOPES ?? 'opex,capex,all').split(',').map((scope) => scope.trim()) as Scope[];
/** Every budget column the report can read. */
const METRICS: R.MetricKey[] = ['budget', 'revision', 'forecast', 'follow_up', 'landing'];
const LABELS = { unassigned: 'Unassigned', unnamed: 'Unnamed' };

/**
 * The report's year range. The screen sends the filters only and lets its years name the columns, so
 * its window is 1 January of the year before this one (`windowScope`); a request naming years moves
 * the window to 1 January of its first year. Both are read here, the list legs on the same query.
 */
const YEAR_SETS: Array<{ years: number[]; inQuery: boolean }> = [
  { years: [Y], inQuery: false },
  { years: [Y - 1, Y, Y + 1], inQuery: false },
  { years: [Y + 1], inQuery: true },
];

const failures: string[] = [];
let checks = 0;
const startedAt = Date.now();

/** Two amounts equal to the cent (each side summed in cents, never as a float). */
function same(label: string, left: number, right: number) {
  checks += 1;
  if (Math.round(left * 100) !== Math.round(right * 100)) failures.push(`${label}: ${left} against ${right}`);
}

function sameCount(label: string, left: number, right: number) {
  checks += 1;
  if (left !== right) failures.push(`${label}: ${left} against ${right}`);
}

function fail(label: string, message: string) {
  failures.push(`${label}: ${message}`);
}

/** The cents of an amount a reading shows (null: nothing to sum). */
const cents = (value: number | null | undefined) => (value == null ? 0 : Math.round(value * 100));
function sumCents(values: Array<number | null | undefined>): number {
  let total = 0;
  for (const value of values) total += cents(value);
  return total;
}

/**
 * The report's window as a list filter: End of validity blank, or after 31 December of the year
 * before the report's first year. The model `windowFilter` of
 * `frontend/src/pages/reports/reportListLink.ts` builds for the list a report row opens; that module
 * is not imported here (it reaches a `.tsx` file), the model is written as it is.
 */
function windowModel(firstYear: number): R.FilterModel {
  return {
    filterType: 'date',
    operator: 'OR',
    conditions: [
      { filterType: 'date', type: 'blank', dateFrom: null, dateTo: null },
      { filterType: 'date', type: 'greaterThan', dateFrom: `${firstYear - 1}-12-31 00:00:00`, dateTo: null },
    ],
  };
}

// ----- the space -----

async function seedSpace(runner: QueryRunner): Promise<{ tenantId: string; axes: string[]; value: string }> {
  const { tenantId } = await seedListFixture(runner, SEED);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  // The dimensions the report can group on: the enabled ones, in the screen's order.
  const axes = (await runner.query(
    `SELECT id FROM analytics_axes WHERE tenant_id = $1 AND status <> 'disabled' AND (disabled_at IS NULL OR disabled_at > now())
      ORDER BY sort_order, id`,
    [tenantId],
  ) as Array<{ id: string }>).map((row) => row.id);
  if (axes.length < 2) throw new Error(`The fixture holds ${axes.length} enabled dimensions, the invariant needs two.`);
  const pick = async (nature: string, offset: number) =>
    ((await runner.query(`SELECT id FROM spend_items WHERE tenant_id = $1 AND nature = $2 ORDER BY item_number OFFSET $3 LIMIT 1`, [tenantId, nature, offset])) as Array<{ id: string }>)[0];

  // The shapes the invariant needs, whatever the seed drew. Ends of validity: one line of each nature
  // ended in the middle of the displayed year (inside the window), one before it (outside).
  for (const [item, disabledAt] of [
    [await pick('opex', 0), `${Y}-06-30T12:00:00.000Z`],
    [await pick('capex', 0), `${Y}-06-30T12:00:00.000Z`],
    [await pick('opex', 1), `${Y - 2}-02-15T12:00:00.000Z`],
    [await pick('capex', 1), `${Y - 2}-02-15T12:00:00.000Z`],
  ] as Array<[any, string]>) {
    if (!item) throw new Error('The fixture holds no line of one nature to end.');
    await runner.query(`UPDATE spend_items SET disabled_at = $2 WHERE tenant_id = $1 AND id = $3`, [tenantId, disabledAt, item.id]);
  }
  // A dimension value switched off, still on its lines (the report keeps a group for it), and one line
  // left without a value on the first dimension.
  const value = ((await runner.query(
    `SELECT id FROM analytics_categories WHERE tenant_id = $1 AND axis_id = $2 ORDER BY sort_order, name LIMIT 1`, [tenantId, axes[0]],
  )) as Array<{ id: string }>)[0];
  await runner.query(
    `UPDATE analytics_categories SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`,
    [tenantId, value.id],
  );
  const held = Number(((await runner.query(
    `SELECT count(*)::int AS n FROM spend_item_analytics_values WHERE tenant_id = $1 AND axis_id = $2 AND category_id = $3`,
    [tenantId, axes[0], value.id],
  )) as Array<{ n: number }>)[0].n);
  if (!held) {
    const line = await pick('opex', 0);
    await runner.query(
      `INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`,
      [tenantId, line.id, axes[0], value.id],
    );
  }
  const withoutValue = await pick('capex', 2);
  await runner.query(
    `DELETE FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2 AND axis_id = $3`, [tenantId, withoutValue.id, axes[0]],
  );
  return { tenantId, axes, value: value.id };
}

// ----- the four readings -----

type Env = {
  scope: Scope;
  /** `POST …/summary/aggregate`, as the screen posts it. */
  agg: (request: R.AggregateRequest) => Promise<R.AggregateResult>;
  /** Every line of the list on a query, in pages as the grid downloads them. */
  list: (query: Record<string, unknown>) => Promise<Row[]>;
  /** The list's footer totals on a query. */
  totals: (query: Record<string, unknown>, amounts: string[]) => Promise<Record<string, any>>;
};

function serviceOf(scope: Scope): any {
  const deps = realSummaryDeps({ scope: 'opex' });
  if (scope === 'all') {
    return new (BudgetLinesService as any)(deps.allocationCalculator, deps.fxRates, undefined, undefined, undefined, undefined, undefined);
  }
  // One constructor for both natures: the CAPEX service is the OPEX one's subclass.
  const args: any[] = Array.from({ length: 11 }, () => undefined);
  args[4] = deps.allocationCalculator;
  args[6] = deps.fxRates;
  return scope === 'opex' ? new (SpendItemsService as any)(...args) : new (CapexItemsService as any)(...args);
}

async function loadEnv(scope: Scope, manager: EntityManager): Promise<Env> {
  const svc = serviceOf(scope);
  const lists = new Map<string, Promise<Row[]>>();
  const footers = new Map<string, Promise<Record<string, any>>>();
  // Through JSON, as the request and the answer travel.
  const agg = async (request: R.AggregateRequest): Promise<R.AggregateResult> =>
    JSON.parse(JSON.stringify(await svc.summaryAggregateRequest(JSON.parse(JSON.stringify(request)), { manager })));
  return {
    scope,
    agg,
    list: (query) => {
      const key = JSON.stringify(query);
      if (!lists.has(key)) lists.set(key, download(svc, query, manager));
      return lists.get(key)!;
    },
    totals: (query, amounts) => {
      const key = JSON.stringify([query, amounts]);
      if (!footers.has(key)) footers.set(key, svc.summaryTotals({ ...query, amounts: amounts.join(',') }, { manager }));
      return footers.get(key)!;
    },
  };
}

async function download(svc: any, query: Record<string, unknown>, manager: EntityManager): Promise<Row[]> {
  const rows: Row[] = [];
  let page = 1;
  let total = 0;
  for (;;) {
    const answer = await svc.summary({ ...query, page, limit: 500, sort: 'created_at:DESC' }, { manager });
    const items: Row[] = answer.items ?? [];
    rows.push(...items);
    total = answer.total ?? rows.length;
    if (!items.length || rows.length >= total) break;
    page += 1;
  }
  return rows;
}

/** The amount of a year and column the list shows for a line: null when it has no version or no rate. */
function listedAmount(row: Row, year: number, metric: R.MetricKey): number | null {
  const versions = row.versions ?? {};
  const fixed = FIXED_SLOTS.find((slot) => slot.offset === year - Y)?.key;
  const slot = versions[`y${year}`] ?? (fixed ? versions[fixed] : undefined);
  return slot?.reporting?.[metric] ?? null;
}

// ----- the cases -----

async function runCase(env: Env, axisId: string, set: { years: number[]; inQuery: boolean }) {
  const base: R.AnalyticsParams = { axisId, years: set.years, metric: 'budget', excludedIds: [], filters: {}, measure: 'amount' };
  const withYears = (request: R.AggregateRequest) => {
    if (set.inQuery) request.query.years = set.years.join(',');
    return request;
  };
  const request = withYears(R.analyticsRequest(base));
  const query = JSON.parse(JSON.stringify(request.query)) as Record<string, unknown>;
  const firstYear = R.requestFirstYear(request, Y);
  const label = `${env.scope} ${axisId.slice(0, 8)} ${set.years.join('-')}${set.inQuery ? ', years named' : ''}`;

  const rows = await env.list(query);
  // The list on the report's window, as its row opens it: every status and the window in a filter.
  const footer = await env.totals(
    { ...query, includeDisabled: '1', filters: { ...((query.filters ?? {}) as Record<string, unknown>), disabled_at: windowModel(firstYear) } },
    set.years.flatMap((year) => METRICS.map((metric) => R.amountField(year, metric))),
  );

  const answers = new Map<R.MetricKey, { result: R.AggregateResult; read: R.YearGroups; plain: R.AggregateRow }>();
  for (const metric of METRICS) {
    const one = withYears(R.analyticsRequest({ ...base, metric }));
    const result = await env.agg(one);
    answers.set(metric, { result, read: R.readAnalytics(set.years, result, LABELS), plain: (await env.agg({ query: one.query, spec: { ...one.spec, groupBy: [] } })).total });
  }

  // The lines, once for every column: the same count from the readings.
  const { read } = answers.get('budget')!;
  sameCount(`${label}: lines of the aggregate`, answers.get('budget')!.result.total.count, rows.length);
  sameCount(`${label}: lines of the groups`, read.lineCount ?? 0, rows.length);
  const unassigned = read.groups.find((group) => group.id == null);
  sameCount(`${label}: lines without a value`, unassigned?.count ?? 0, rows.filter((row) => !row.analytics_value_ids?.[axisId]).length);

  for (const metric of METRICS) {
    const { read: each, plain } = answers.get(metric)!;
    for (const year of set.years) {
      const total = each.totals[year] ?? 0;
      const groups = sumCents(each.groups.map((group) => group.values[year])) / 100;
      const listed = sumCents(rows.map((row) => listedAmount(row, year, metric))) / 100;
      const footerTotal = Number(footer[R.amountField(year, metric)] ?? 0);
      const name = `${label} ${year} ${metric}`;
      same(`${name}: total against the sum of the groups`, total, groups);
      same(`${name}: total against the aggregate without a group`, total, plain.values[`y${year}`] ?? 0);
      same(`${name}: total against the listed lines`, total, listed);
      same(`${name}: total against the list footer`, total, footerTotal);
      console.log(`  ${name.padEnd(38)} ${String(total).padStart(15)}  ${String(each.lineCount ?? 0).padStart(5)} lines, ${each.groups.length} groups`);
    }
  }

  // One line, one group: the detail aggregate lists every line under the value of the report.
  const detail = R.readAnalyticsLines(env.scope, set.years, await env.agg(withYears(R.analyticsLinesRequest({ ...base, scope: env.scope }))));
  const seen = new Set<string>();
  let twice = 0;
  for (const lines of detail.values()) {
    for (const line of lines) {
      if (seen.has(line.id)) twice += 1;
      seen.add(line.id);
    }
  }
  sameCount(`${label}: lines of the detail`, seen.size, rows.length);
  sameCount(`${label}: lines under two values`, twice, 0);
  sameCount(`${label}: lines of the detail the list holds`, Array.from(seen).filter((id) => rows.some((row) => row.id === id)).length, rows.length);
  const byValue = new Map(read.groups.map((group) => [group.id ?? '', group]));
  for (const [valueId, lines] of detail) {
    const group = byValue.get(valueId);
    if (!group) {
      fail(`${label}: value ${valueId || 'none'} of the detail`, 'no group of the report');
      continue;
    }
    for (const year of set.years) {
      same(`${label} ${valueId.slice(0, 8) || 'none'} ${year}: its lines against its group`, sumCents(lines.map((line) => line.values[year])) / 100, group.values[year] ?? 0);
    }
  }
  for (const group of read.groups) {
    if (!detail.has(group.id ?? '')) fail(`${label}: group ${group.id ?? 'none'}`, 'no line of the detail');
  }
}

async function runScope(env: Env, axes: string[], shapes: Record<string, number>) {
  const before = { checks, failures: failures.length };
  let cases = 0;
  for (const axisId of axes) {
    for (const set of YEAR_SETS) {
      cases += 1;
      await runCase(env, axisId, set);
    }
  }

  // What the report reads and the default list does not, and why their totals differ: the budget list
  // shows the Enabled lines (1 January of this year), the report the lines still active on 1 January
  // of its first year (the year before this one by default). The report's window holds the list's.
  const window = `${env.scope}: the window`;
  const reported = await env.list({});
  const enabled = await env.list({ status: 'enabled' });
  const read = new Set(reported.map((row) => row.id));
  const shown = new Set(enabled.map((row) => row.id));
  sameCount(`${window}: every line the Enabled list reads`, enabled.filter((row) => !read.has(row.id)).length, 0);
  const from = Date.UTC(Y - 1, 0, 1);
  const to = Date.UTC(Y, 0, 1);
  const gap = reported.filter((row) => !shown.has(row.id));
  sameCount(
    `${window}: the lines it holds and the list does not ended in the year before`,
    gap.filter((row) => {
      const at = row.disabled_at == null ? NaN : new Date(row.disabled_at).getTime();
      return !(at >= from && at < to);
    }).length,
    0,
  );
  console.log(
    `  ${env.scope}: the report's window holds ${reported.length} lines, the Enabled list ${enabled.length};` +
      ` the ${gap.length} in between ended between ${Y - 1}-01-01 and ${Y}-01-01`,
  );

  console.log(
    `analytics report total invariant (${env.scope}): ${cases} cases, ${checks - before.checks} checks, ${failures.length - before.failures} differences` +
      `, a space of ${shapes.lines} lines, ${shapes.values} without a value on the first dimension, ${shapes.disabled} on the switched off value,` +
      ` ${shapes.currencies} currencies outside the reporting one, ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
}

async function main() {
  await dataSource.initialize();
  const runner: QueryRunner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const { tenantId, axes, value } = await seedSpace(runner);
    const count = async (sql: string, params: unknown[]) => Number(((await runner.query(sql, params)) as Array<{ n: number }>)[0].n);
    const shapes = {
      lines: await count(`SELECT count(*)::int AS n FROM spend_items WHERE tenant_id = $1`, [tenantId]),
      values: await count(
        `SELECT count(*)::int AS n FROM spend_items i WHERE i.tenant_id = $1 AND i.nature = 'opex'
           AND NOT EXISTS (SELECT 1 FROM spend_item_analytics_values v WHERE v.tenant_id = i.tenant_id AND v.item_id = i.id AND v.axis_id = $2::uuid)`,
        [tenantId, axes[0]],
      ),
      disabled: await count(
        `SELECT count(*)::int AS n FROM spend_item_analytics_values v WHERE v.tenant_id = $1 AND v.category_id = $2::uuid`, [tenantId, value],
      ),
      currencies: await count(`SELECT count(DISTINCT currency)::int AS n FROM spend_items WHERE tenant_id = $1 AND currency <> 'EUR'`, [tenantId]),
    };
    if (shapes.values < 1) fail('seed', 'no line without a value on the first dimension');
    if (shapes.disabled < 1) fail('seed', 'no line left on the switched off value');
    if (shapes.currencies < 1) fail('seed', 'no line outside the reporting currency');
    for (const scope of SCOPES) await runScope(await loadEnv(scope, runner.manager), axes, shapes);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  if (failures.length) {
    console.error(`analytics-report-total-invariant: ${failures.length} differences\n  ${failures.slice(0, 40).join('\n  ')}`);
    process.exit(1);
  }
  console.log(`analytics-report-total-invariant.integration.spec: ok (${checks} checks, ${((Date.now() - startedAt) / 1000).toFixed(1)}s)`);
}

main().catch((err) => {
  console.error(err instanceof Error ? `${err.message}\n${err.stack?.split('\n').slice(1, 8).join('\n')}` : err);
  process.exit(1);
});