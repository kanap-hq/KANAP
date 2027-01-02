import { visibleProject, visibleTask } from './budget-projects';
import { compileAgFilterCondition, createParamNameGenerator } from '../../common/ag-grid-filtering';
import type { FieldSql, ListConfig } from '../../common/list-engine/list-engine.types';
import { bindNamed, SqlStatement } from '../../common/list-engine/sql-statement';
import { decimal2ToFloat, fold, jsRound, jsTrim, sqlLiteral } from '../../common/list-engine/sql-fragments';
import type { LifecycleScope } from '../../common/status';
import { ACTIVE_TASK_STATUSES } from '../../tasks/task.entity';
import { parseAnalyticsFieldKey } from '../../analytics/analytics-axes.util';
import { formatAllocationMethodLabel } from '../allocation-utils';
import {
  FIXED_SLOTS,
  FIXED_SORT_ORDERS,
  type FteVariant,
  isMoneyVariant,
  type LineTotalVariant,
  resolveAmountField,
  resolveFteField,
  resolveFteVariantField,
  resolveHasVersionField,
  resolveLocalAmountField,
} from '../spend-summary.builder';
import { fxKeyCurrency, fxSetKeySql, fxTableSql } from './budget-fx-table';
import type { BudgetListRuntime, RuntimeNeeds } from './budget-list.runtime';
import { BUDGET_NATURES, lineNumberSql, natureAnd, naturesAnd } from '../budget-nature';
import { columnsToCheckSql, expectedAccountsSql, lineColumnsToCheckSql } from '../budget-line-entry-check';
import { BUDGET_LINE_CHECKS, type BudgetLineCheck, checksNamedByFilter, TO_CHECK_FIELD } from '../budget-line-checks';

/**
 * The OPEX and CAPEX lists as a list-engine config, built from the scope
 * config of `spend-summary.builder.ts` (tables, name field, link tables,
 * reference prefix). Every field reads what the row builder shows for it
 * (as the oracle reads a row, `__tests__/oracle/summary-field-value.oracle.ts`),
 * so sorts, filters, the quick search, the filter values and the aggregates
 * agree with the rows the page draws. Table and column names
 * come from the scope config only; every value from the request is bound.
 */

/** Allocation methods a version keeps as is; any other resolves through the year's rule. */
const OWN_METHODS = ['manual_pct', 'manual_company', 'manual_department', 'headcount', 'it_users', 'turnover'];

/** Item columns of the entity (what the row spreads), by kind. */
const ITEM_COLUMNS: Record<string, FieldSql['kind']> = {
  id: 'uuid',
  tenant_id: 'uuid',
  item_number: 'int',
  paying_company_id: 'uuid',
  supplier_id: 'uuid',
  account_id: 'uuid',
  currency: 'text',
  effective_start: 'day',
  status: 'enum',
  disabled_at: 'ts',
  owner_it_id: 'uuid',
  owner_business_id: 'uuid',
  project_id: 'uuid',
  cost_center_id: 'uuid',
  run_build: 'enum',
  notes: 'text',
  created_at: 'ts',
  updated_at: 'ts',
  description: 'text',
};

const OPEX_ONLY_COLUMNS: Record<string, FieldSql['kind']> = { product_name: 'text', contract_id: 'uuid' };

/** The separator of the entries the quick search reads as one text (U+001F), and its SQL literal. */
const SEP_CHAR = '\u001f';
const SEP = `E'\\x1f'`;

export class BudgetListConfig implements ListConfig {
  readonly alias = 'i';
  readonly from: string;
  readonly tieBreak = ['i.created_at DESC', 'i.id DESC'];
  readonly scopeFields = ['disabled_at'] as const;
  private readonly columns: Record<string, FieldSql['kind']>;
  /**
   * The lines the statement reads, when its caller names them (`budgetListLineChecksByIds`): the
   * `quantity_price` check then builds the columns to check of these lines only.
   */
  lineIds?: readonly string[];

  constructor(private readonly rt: BudgetListRuntime) {
    this.from = `${rt.scope.itemTable} i`;
    this.columns = { ...(rt.scope.scope === 'capex' ? { line_description: 'text' as const } : {}), ...(rt.scope.allNatures ? { nature: 'enum' as const } : {}), ...ITEM_COLUMNS, ...(rt.scope.scope !== 'capex' ? OPEX_ONLY_COLUMNS : {}) };
  }

  private get scope() {
    return this.rt.scope;
  }

  /**
   * The SQL of an item column field: the column the scope reads for it (`fieldColumns`: the CAPEX
   * title is `product_name`), the number the nature shows for `item_number` (a CAPEX line's CPX
   * number, `lineNumberSql`).
   */
  private columnSql(key: string): string {
    if (key === 'line_description' && this.scope.scope === 'capex') return 'i.description';
    if (key === 'item_number') return lineNumberSql('i', this.scope.nature);
    return `i.${this.scope.fieldColumns[key] ?? key}`;
  }

  /** The id statements return the number the nature shows (`budgetListIds`, neighbours). */
  selectColumn(column: string): string {
    return column === 'item_number' ? `${this.columnSql(column)} AS item_number` : `i.${column}`;
  }

  /** The tenant, and the nature of the scope's lines: every statement of the list carries both. */
  tenantWhere(stmt: SqlStatement): string {
    return `i.tenant_id = ${stmt.tenant}${natureAnd('i', this.scope.nature)}`;
  }

  /**
   * The lifecycle scope on `disabled_at`, AND the grid's date filter on that
   * column with every condition of a combined model (`disabledAtWhere`),
   * the day read in UTC. The service hands Enabled and Disabled over as the
   * year scopes (`budgetLifecycleScope`): `activeSince` and `endedBefore`
   * January 1 of the current year.
   */
  scopeWhere(stmt: SqlStatement, scope: LifecycleScope, filters: Record<string, any>): string | null {
    const parts: string[] = [];
    if (scope === 'active') parts.push('i.disabled_at IS NULL OR i.disabled_at > NOW()');
    else if (scope === 'inactive') parts.push('i.disabled_at IS NOT NULL AND i.disabled_at <= NOW()');
    else if (scope === 'none') parts.push('1 = 0');
    else if (scope && 'activeSince' in scope) parts.push(`i.disabled_at IS NULL OR i.disabled_at >= ${stmt.bind(scope.activeSince.toISOString(), 'timestamptz')}`);
    else if (scope && 'endedBefore' in scope) parts.push(`i.disabled_at IS NOT NULL AND i.disabled_at < ${stmt.bind(scope.endedBefore.toISOString(), 'timestamptz')}`);

    const raw = filters?.disabled_at;
    const combined = raw && typeof raw === 'object' && Array.isArray(raw.conditions) && raw.conditions.length > 0
      && (raw.operator === 'AND' || raw.operator === 'OR');
    const models: any[] = combined ? raw.conditions : [raw && typeof raw === 'object' && raw.operator && Array.isArray(raw.conditions) && raw.conditions.length > 0 ? raw.conditions[0] : raw];
    const nextParam = createParamNameGenerator('eov_');
    const compiled: string[] = [];
    for (const model of models) {
      if (!model || typeof model !== 'object' || model.filterType !== 'date') continue;
      const condition = compileAgFilterCondition(model, { expression: `(i.disabled_at AT TIME ZONE 'UTC')` }, nextParam);
      if (condition) compiled.push(bindNamed(stmt, condition.sql, condition.params));
    }
    if (compiled.length === 1) parts.push(compiled[0]);
    else if (compiled.length > 1) parts.push(compiled.map((part) => `(${part})`).join(raw.operator === 'OR' ? ' OR ' : ' AND '));
    return parts.length ? parts.map((part) => `(${part})`).join(' AND ') : null;
  }

  // ----- joins -----

  private join(stmt: SqlStatement, key: string, sql: string | (() => string), deps: string[] = []): string {
    return stmt.join(key, typeof sql === 'function' ? sql : () => sql, deps);
  }

  private version(stmt: SqlStatement, year: number): string {
    const s = this.scope;
    return this.join(
      stmt,
      `v${year}`,
      `LEFT JOIN ${s.versionTable} v${year} ON v${year}.tenant_id = ${stmt.tenant} AND v${year}.${s.versionItemFk} = i.id AND v${year}.budget_year = ${year}
        AND (i.disabled_at IS NULL OR ${year} <= extract(year FROM i.disabled_at AT TIME ZONE 'UTC'))`,
    );
  }

  /**
   * The converted cents of one measure of the version of `year` (0 without a
   * version or without amounts, or after the line's end of validity; null
   * when the version's currency has no rate that year, so the amount is left
   * out of every sum, sorts last and matches no amount filter); with
   * `local`, the cents in the line's own currency, not converted (a row's
   * `totals`).
   *
   * One derived table holds every amount the statement reads: the versions of
   * the years in play are read once, joined to their totals and FX rows (which
   * the planner hashes), each converted once (`OFFSET 0` keeps the conversion
   * from being repeated wherever a field appears), then one row per line with
   * a column per year and measure. A field reads a column, and an amount year
   * costs a few milliseconds more instead of three joins (with a version,
   * totals and FX join per year, the planner fell to nested loops from three
   * years on).
   */
  private amountCents(stmt: SqlStatement, year: number, measure: string, local = false): FieldSql {
    const wanted = stmt.once('amounts:wanted', () => new Map<number, Set<string>>());
    if (!wanted.has(year)) wanted.set(year, new Set());
    const column = local ? `${measure}_local` : measure;
    wanted.get(year)!.add(column);
    stmt.joinLazy('am', () => this.amountsJoinSql(stmt, wanted));
    const sql = local
      ? `coalesce(am.y${year}_${column}, 0::float8)`
      : `(CASE WHEN am.y${year}_fx_missing THEN NULL ELSE coalesce(am.y${year}_${column}, 0::float8) END)`;
    return { kind: 'money', sql, joins: ['am'] };
  }

  private amountsJoinSql(stmt: SqlStatement, wanted: Map<number, Set<string>>): string {
    const s = this.scope;
    const t = stmt.tenant;
    const fx = this.rt.fx;
    if (!fx) throw new Error('FX rates were not loaded for this statement');
    const years = Array.from(wanted.keys()).sort((a, b) => a - b);
    // Columns: a measure (converted) or `<measure>_local` (the line's own currency).
    const columns = Array.from(new Set(Array.from(wanted.values()).flatMap((set) => Array.from(set)))).sort();
    // The builder's chain, `Math.round(Number(formatCents(local)) * rate * 100)`: the product once per
    // version below, rounded once per line and year above (at most one version per line and year: `max`
    // picks it, and the rounding reads the one aggregate). A local column is the same chain at rate 1.
    // A version without a rate (null) converts to null, and `y<year>_fx_missing` says so for the year
    // (a year a line has no version in reads null there too, its amounts then 0).
    const converted = columns
      .map((column) => {
        const local = column.endsWith('_local');
        const measure = local ? column.slice(0, -'_local'.length) : column;
        return local
          ? `${decimal2ToFloat(`at.${measure}`)} * 100 AS ${column}`
          : `${decimal2ToFloat(`at.${measure}`)} * fx.rate * 100 AS ${column}`;
      })
      .join(',\n            ');
    const pivot = years
      .flatMap((year) => {
        const yearColumns = Array.from(wanted.get(year)!).sort();
        const flag = yearColumns.some((column) => !column.endsWith('_local'))
          ? [`bool_or(x.fx_missing) FILTER (WHERE x.yr = ${year}) AS y${year}_fx_missing`]
          : [];
        return [...yearColumns.map((column) => `${jsRound(`max(x.${column}) FILTER (WHERE x.yr = ${year})`)} AS y${year}_${column}`), ...flag];
      })
      .join(',\n          ');
    return `LEFT JOIN (
        SELECT x.item_id,
          ${pivot}
        FROM (
          SELECT av.${s.versionItemFk} AS item_id, av.budget_year AS yr, fx.rate IS NULL AS fx_missing,
            ${converted}
          FROM ${s.versionTable} av
          JOIN ${s.itemTable} ai ON ai.tenant_id = ${t} AND ai.id = av.${s.versionItemFk}${natureAnd('ai', s.nature)}
          JOIN ${s.totalsTable} at ON at.tenant_id = ${t} AND at.version_id = av.id
          LEFT JOIN ${fxTableSql(stmt, fx)} ON fx.yr = av.budget_year AND fx.cur = ${fxKeyCurrency('ai')} AND fx.set_key = ${fxSetKeySql(stmt, fx, 'av.fx_rate_set_id')}
          WHERE av.tenant_id = ${t} AND av.budget_year = ANY(${stmt.bind(years, 'int[]')})
            AND (ai.disabled_at IS NULL OR av.budget_year <= extract(year FROM ai.disabled_at AT TIME ZONE 'UTC'))
          OFFSET 0
        ) x
        GROUP BY x.item_id
      ) am ON am.item_id = i.id`;
  }

  /**
   * The yearly FTE of the round of `year` and `measure` (null without a
   * version or lines), or one of its report variants:
   * - `detached`: the FTE when the round's method is not `computed` (the
   *   amount no longer follows the lines);
   * - `month`: the FTE of one month, from the lines' result: the round's
   *   calculation when its kind is `computed`, else its `lines_result`
   *   (null without one);
   * - `nodetail`: the FTE when the round has neither, so a report counts
   *   what its months leave out;
   * - the line totals (`staff_cost`, `staff_fte`, `day_cost`, `days`, see
   *   `lineTotal`).
   * All read the one round join of that year and column.
   */
  private fte(stmt: SqlStatement, year: number, measure: string, variant?: FteVariant): FieldSql {
    const v = this.version(stmt, year);
    const key = `ri${year}_${measure}`;
    this.join(
      stmt,
      key,
      `LEFT JOIN ${this.scope.roundTable} ${key} ON ${key}.tenant_id = ${stmt.tenant} AND ${key}.version_id = ${v}.id AND ${key}.measure = '${measure}' AND ${key}.fte IS NOT NULL`,
      [v],
    );
    if (variant && variant.variant !== 'detached' && variant.variant !== 'month' && variant.variant !== 'nodetail') {
      return this.lineTotal(stmt, year, v, key, variant.variant);
    }
    if (variant?.variant === 'month' || variant?.variant === 'nodetail') {
      const join = this.fteMonths(stmt, key);
      const months = `${join}.fte_months`;
      // `->>` reads a month's decimal string (the array is 0-based); the month is an integer of the key, never a request value.
      const branch = variant.variant === 'month'
        ? `ELSE (${months}->>${variant.month - 1})::numeric`
        : `WHEN jsonb_typeof(${months}) IS DISTINCT FROM 'array' THEN ${key}.fte`;
      return { kind: 'fte', sql: `(CASE WHEN ${v}.id IS NULL THEN NULL ${branch} END)`, joins: [join] };
    }
    const sql = variant?.variant === 'detached'
      ? `(CASE WHEN ${v}.id IS NULL THEN NULL WHEN ${key}.method <> 'computed' THEN ${key}.fte END)`
      : `(CASE WHEN ${v}.id IS NULL THEN NULL ELSE ${key}.fte END)`;
    return { kind: 'fte', sql, joins: [key] };
  }

  /**
   * The twelve monthly FTE of the round joined as `round` (a jsonb array of
   * decimal strings, null without detail): its calculation's `fte_months`
   * when its kind is `computed`, else its `lines_result`'s. Read once per
   * line on the round already joined (`OFFSET 0` keeps the planner from
   * copying the expression into every month and every aggregate of every
   * month, each of which would decompress the calculation again: 14 monthly
   * measures over 5,000 lines took 0.7 s that way, 60 ms this way). Returns
   * the join's key; its column is `fte_months`.
   */
  private fteMonths(stmt: SqlStatement, round: string): string {
    const key = `fm${round.slice('ri'.length)}`;
    const calc = `${round}.last_calculation`;
    this.join(
      stmt,
      key,
      `LEFT JOIN LATERAL (SELECT (CASE WHEN ${calc}->>'kind' = 'computed' THEN ${calc}->'fte_months' ELSE ${calc}->'lines_result'->'fte_months' END) AS fte_months OFFSET 0) ${key} ON true`,
      [round],
    );
    return key;
  }

  /**
   * A line total of the round joined as `round` (version `v` of `year`), from
   * its lines' result (its calculation's `lines` when its kind is
   * `computed`, else its `lines_result`'s), summed over its line results:
   * - `staff_cost`: the `total` of its people and days lines (pieces left
   *   out), in the line's currency, converted like the column's amount: the
   *   version's rate (its rate set, else `live`), `Math.round(local × rate ×
   *   100)` once per line and year, the chain of `amountsJoinSql`; 0 without
   *   detail; null when the version's currency has no rate that year;
   * - `staff_fte`: the lines' result's own `fte` (the column's full-year
   *   average, rounded once; pieces carry no FTE, so it is the FTE of the
   *   people and days lines), null without detail. Never the sum of the
   *   lines' `fte`, each rounded to 2 decimals: twelve one-month people lines
   *   would add up to 0.96 instead of 1.00;
   * - `day_cost`: the `total` of its per-day priced lines, converted the same way;
   * - `days`: the days those lines buy, null without detail or without a
   *   per-day line: a days line, its `quantity`; a person priced per day, its
   *   `quantity` × the days worked over its active months (`days_per_month`
   *   × their number, else the calendar's working days over them, the line's
   *   `total_days`). `total_days` alone is the calendar's days, whatever the
   *   quantity, so `day_cost ÷ days` is the unit price of a single line.
   * `staff_fte` and `days` are numerics of the engine's kind `fte` (its only
   * numeric kind: summed exactly, `unknown` counting the lines without one).
   */
  private lineTotal(stmt: SqlStatement, year: number, v: string, round: string, variant: LineTotalVariant): FieldSql {
    const join = this.lineTotals(stmt, round);
    switch (variant) {
      case 'staff_fte':
        return { kind: 'fte', sql: `(CASE WHEN ${join}.detail THEN ${join}.staff_fte END)`, joins: [join] };
      case 'days':
        return { kind: 'fte', sql: `${join}.days`, joins: [join] };
      default: {
        const fx = this.versionRate(stmt, year, v);
        const local = `${join}.${variant}`;
        // A version without a rate: null, as its column amounts (`amountCents`).
        return {
          kind: 'money',
          sql: `(CASE WHEN ${v}.id IS NOT NULL AND ${fx}.rate IS NULL THEN NULL ELSE coalesce(${jsRound(`${local} * ${fx}.rate * 100`)}, 0::float8) END)`,
          joins: [join, fx],
        };
      }
    }
  }

  /**
   * The four line totals of the round joined as `round`, in one lateral read
   * once per line, next to the months' (`fteMonths`). The lines' result (the
   * calculation when its kind is `computed`, else its `lines_result`) is
   * picked once, then its lines and its FTE read from it (`OFFSET 0` keeps
   * the planner from copying those expressions into each total: every read
   * of the stored calculation decompresses it again), each line result
   * parsed once into typed columns. `detail` is true when the round has a
   * lines' result, null otherwise; the amounts are the local totals as the
   * float the conversion multiplies (the `decimal2ToFloat` of
   * `amountsJoinSql`), so a field converts a float once, not a numeric in
   * each of the parts an aggregate reads. The four totals of one column
   * grouped by `id` over 20,000 lines: 255 ms in the database, against 185 ms
   * for 8 amounts and 298 ms for the staffing report's 14 monthly FTE.
   * Returns the join's key.
   */
  private lineTotals(stmt: SqlStatement, round: string): string {
    const key = `lt${round.slice('ri'.length)}`;
    const calc = `${round}.last_calculation`;
    const staff = `lt_line.quantity_unit IN ('people', 'days')`;
    const perDay = `lt_line.price_basis = 'per_day'`;
    this.join(
      stmt,
      key,
      `LEFT JOIN LATERAL (SELECT bool_or(jsonb_typeof(lt_detail.lines) = 'array') AS detail,
          ${decimal2ToFloat(`sum(lt_line.total) FILTER (WHERE ${staff})`)} AS staff_cost,
          max(lt_detail.fte) AS staff_fte,
          ${decimal2ToFloat(`sum(lt_line.total) FILTER (WHERE ${perDay})`)} AS day_cost,
          sum(CASE WHEN lt_line.quantity_unit = 'days' THEN lt_line.quantity
            ELSE lt_line.quantity * coalesce(lt_line.days_per_month * jsonb_array_length(lt_line.active_months), lt_line.total_days) END) FILTER (WHERE ${perDay}) AS days
        FROM (SELECT lt_doc.d->'lines' AS lines, (lt_doc.d->>'fte')::numeric AS fte
          FROM (SELECT (CASE WHEN ${calc}->>'kind' = 'computed' THEN ${calc} ELSE ${calc}->'lines_result' END) AS d OFFSET 0) lt_doc OFFSET 0) lt_detail
        LEFT JOIN LATERAL jsonb_to_recordset(CASE WHEN jsonb_typeof(lt_detail.lines) = 'array' THEN lt_detail.lines END)
          AS lt_line(quantity_unit text, price_basis text, quantity numeric, days_per_month numeric, active_months jsonb, total numeric, total_days numeric) ON true) ${key} ON true`,
      [round],
    );
    return key;
  }

  /**
   * The FX row of the version `v` of `year`: the rate `amountsJoinSql`
   * converts that version's amounts with (its rate set when the tenant has
   * it, else `live`; the line's stored currency). Returns the join's key.
   */
  private versionRate(stmt: SqlStatement, year: number, v: string): string {
    const fx = this.rt.fx;
    if (!fx) throw new Error('FX rates were not loaded for this statement');
    const key = `fxv${year}`;
    this.join(
      stmt,
      key,
      `LEFT JOIN ${fxTableSql(stmt, fx, key)} ON ${key}.yr = ${year} AND ${key}.cur = ${fxKeyCurrency('i')} AND ${key}.set_key = ${fxSetKeySql(stmt, fx, `${v}.fx_rate_set_id`)}`,
      [v],
    );
    return key;
  }

  /**
   * `has_fte`: 'yes' when the line has a round with an FTE in any version
   * (any year, any column), else null. Year-independent on purpose: a line
   * that declares staff in one year is a staffing line.
   */
  private hasFte(stmt: SqlStatement): FieldSql {
    const s = this.scope;
    const t = stmt.tenant;
    return {
      kind: 'text',
      sql: `(CASE WHEN EXISTS (SELECT 1 FROM ${s.versionTable} hfv
          JOIN ${s.roundTable} hfr ON hfr.tenant_id = ${t} AND hfr.version_id = hfv.id AND hfr.fte IS NOT NULL
          WHERE hfv.tenant_id = ${t} AND hfv.${s.versionItemFk} = i.id) THEN 'yes' END)`,
      joins: [],
    };
  }

  /**
   * The `quantity_price` check: true when the line's account, or its consolidation account, expects
   * quantity and price and one of its columns is not built so (`budget-line-entry-check.ts`).
   * Its CTEs start from the accounts that set it; the shown and frozen columns were read once
   * (`loadBudgetRuntime`) and are bound. With every row readable, the columns to check of the whole
   * tenant are built once and joined; under data-scoped access they are probed line by line, only
   * for the lines the person sees on such an account, stopping at the first column to check, as
   * `has_fte` does (`lineColumnsToCheckSql` says why). Read whatever the caller's right on
   * accounts: the check names no account.
   */
  private quantityPriceCheck(stmt: SqlStatement): { sql: string; joins: string[] } {
    const settings = this.rt.entryCheck;
    if (!settings) throw new Error('The entry check settings were not loaded for this statement');
    stmt.cte('ec_accounts', () => expectedAccountsSql(stmt));
    // For an explicit selection, materialise its visible versions and totals once, even
    // under scoped access. A correlated probe can rescan both RLS policies for every
    // selected line when statistics predate a load. Keep the early exit for browsing.
    if (settings.lineByLine && !this.lineIds) {
      this.join(stmt, 'eca', 'LEFT JOIN ec_accounts eca ON eca.account_id = i.account_id');
      return { sql: `(eca.account_id IS NOT NULL AND EXISTS (${lineColumnsToCheckSql(stmt, 'i', settings, 'eca.units')}))`, joins: ['eca'] };
    }
    const s = this.scope;
    const natures = s.nature ? [s.nature] : BUDGET_NATURES;
    // Bounded to the lines asked for when the caller names them (`lineIds`): the columns of the whole
    // tenant otherwise, as the list needs them.
    stmt.cte('ec_columns', () => columnsToCheckSql(stmt, 'ec_accounts', settings, natures,
      this.lineIds ? stmt.bind(this.lineIds, 'uuid[]') : undefined));
    // Materialized: built once per statement whatever the statistics say (`SqlStatement.cte`).
    stmt.cte('ec_lines', () => 'SELECT DISTINCT item_id FROM ec_columns', { materialized: true });
    this.join(stmt, 'ecl', 'LEFT JOIN ec_lines ecl ON ecl.item_id = i.id');
    return { sql: '(ecl.item_id IS NOT NULL)', joins: ['ecl'] };
  }

  /** The `coa_mismatch` check: the line's account is in another chart of accounts than its paying company's. */
  private coaMismatchCheck(stmt: SqlStatement): { sql: string; joins: string[] } {
    const acc = this.account(stmt);
    const pc = this.payingCompany(stmt);
    return { sql: `(${acc}.coa_id IS NOT NULL AND ${pc}.coa_id IS NOT NULL AND ${acc}.coa_id <> ${pc}.coa_id)`, joins: [acc, pc] };
  }

  /**
   * The `run_build` and `linked_values` checks: a value the line holds carries a linked value of a
   * field (`analytics_linked_values`) and the line's Run or build, or its value on the target
   * dimension, is empty or another. The rule of `evaluateLinkedValues` (`analytics/linked-values.ts`),
   * line by line in one correlated probe: a linked value is read on the value the line holds, also a
   * disabled one or one of a disabled dimension; a target dimension disabled or not of the line's
   * type, or a linked value disabled or not of the line's type, expects nothing. Every table is read
   * on the tenant; under data-scoped access only the lines the person sees are probed.
   */
  private linkedValueCheck(stmt: SqlStatement, field: 'run_build' | 'dimension'): { sql: string; joins: string[] } {
    const t = stmt.tenant;
    const link = this.scope.analyticsLink.table;
    const active = (alias: string) => `${alias}.status <> 'disabled' AND (${alias}.disabled_at IS NULL OR ${alias}.disabled_at > now())`;
    const ofType = (alias: string) => `(${alias}.applies_to IS NULL OR ${alias}.applies_to = i.nature)`;
    const held = `JOIN ${link} lks ON lks.tenant_id = ${t} AND lks.item_id = i.id AND lks.axis_id = lkf.axis_id
          JOIN analytics_linked_values lkv ON lkv.tenant_id = ${t} AND lkv.field_id = lkf.id AND lkv.category_id = lks.category_id`;
    if (field === 'run_build') {
      return {
        sql: `EXISTS (SELECT 1 FROM analytics_linked_fields lkf
          ${held}
          WHERE lkf.tenant_id = ${t} AND lkf.field = 'run_build' AND i.run_build IS DISTINCT FROM lkv.run_build)`,
        joins: [],
      };
    }
    return {
      sql: `EXISTS (SELECT 1 FROM analytics_linked_fields lkf
          JOIN analytics_axes lka ON lka.tenant_id = ${t} AND lka.id = lkf.target_axis_id
          ${held}
          JOIN analytics_categories lkc ON lkc.tenant_id = ${t} AND lkc.id = lkv.target_category_id
          LEFT JOIN ${link} lkh ON lkh.tenant_id = ${t} AND lkh.item_id = i.id AND lkh.axis_id = lkf.target_axis_id
          WHERE lkf.tenant_id = ${t} AND lkf.field = 'dimension'
            AND ${active('lka')} AND ${ofType('lka')} AND ${active('lkc')} AND ${ofType('lkc')}
            AND lkh.category_id IS DISTINCT FROM lkv.target_category_id)`,
      joins: [],
    };
  }

  /** Each check of `budget-line-checks.ts` as a predicate on the line: one entry per check. */
  private readonly checkSql: Record<BudgetLineCheck, (stmt: SqlStatement) => { sql: string; joins: string[] }> = {
    quantity_price: (stmt) => this.quantityPriceCheck(stmt),
    coa_mismatch: (stmt) => this.coaMismatchCheck(stmt),
    run_build: (stmt) => this.linkedValueCheck(stmt, 'run_build'),
    linked_values: (stmt) => this.linkedValueCheck(stmt, 'dimension'),
  };

  /**
   * `to_check`: the names of the checks the line fails, in the table's order (a `multi` field: its
   * joined text sorts and groups, each name filters). Only the checks the runtime asks for
   * (`RuntimeNeeds.checks`): a filter on one check alone evaluates that one, as a plain text value
   * (the check's name or null), which filters as each check's own field did. Several checks are a
   * `multi` field; their names are computed once per line in a lateral (`OFFSET 0`) when a check
   * probes line by line (the linked value checks always do, `quantity_price` under data-scoped
   * access), so a statement that reads them as text and as names (the filter values) probes once.
   * Without a probe, the lateral would cost more than it saves.
   */
  private toCheck(stmt: SqlStatement): FieldSql {
    const checks = this.rt.checks ?? BUDGET_LINE_CHECKS;
    const parts = checks.map((check) => ({ check, ...this.checkSql[check](stmt) }));
    const joins = parts.flatMap((part) => part.joins);
    if (parts.length === 1) return { kind: 'text', sql: `(CASE WHEN ${parts[0].sql} THEN ${sqlLiteral(parts[0].check)} END)`, joins };
    const names = parts.length
      ? `array_remove(ARRAY[${parts.map((part) => `CASE WHEN ${part.sql} THEN ${sqlLiteral(part.check)} END`).join(', ')}]::text[], NULL)`
      : 'ARRAY[]::text[]';
    const probes = checks.includes('run_build') || checks.includes('linked_values')
      || (checks.includes('quantity_price') && !!this.rt.entryCheck?.lineByLine);
    if (!probes) {
      return { kind: 'multi', sql: `NULLIF(array_to_string(${names}, ', '), '')`, names, joins };
    }
    this.join(stmt, 'tck', `LEFT JOIN LATERAL (SELECT ${names} AS names OFFSET 0) tck ON true`, joins);
    return { kind: 'multi', sql: "NULLIF(array_to_string(tck.names, ', '), '')", names: 'tck.names', joins: ['tck'] };
  }

  /** The allocation label of the version of `year` ('' without one): its own method, else the year's rule. */
  private allocationLabelSql(versionAlias: string, year: number): string {
    const ruleLabel = this.rt.ruleLabels?.get(year);
    if (ruleLabel == null) throw new Error(`Allocation rule of ${year} was not loaded for this statement`);
    const cases = OWN_METHODS.map((method) => `WHEN ${sqlLiteral(method)} THEN ${sqlLiteral(formatAllocationMethodLabel(method))}`).join(' ');
    // The rule's label is one of the calculator's fixed labels: a constant of the engine, not a request value.
    return `(CASE ${versionAlias}.allocation_method ${cases} ELSE ${sqlLiteral(ruleLabel)} END)`;
  }

  private allocationLabel(stmt: SqlStatement, year: number): FieldSql {
    const v = this.version(stmt, year);
    return { kind: 'text', sql: `(CASE WHEN ${v}.id IS NULL THEN NULL ELSE ${this.allocationLabelSql(v, year)} END)`, joins: [v] };
  }

  private supplier(stmt: SqlStatement): string {
    return this.join(stmt, 'sup', `LEFT JOIN suppliers sup ON sup.tenant_id = ${stmt.tenant} AND sup.id = i.supplier_id`);
  }

  private payingCompany(stmt: SqlStatement): string {
    return this.join(stmt, 'pc', `LEFT JOIN companies pc ON pc.tenant_id = ${stmt.tenant} AND pc.id = i.paying_company_id`);
  }

  private account(stmt: SqlStatement): string {
    return this.join(stmt, 'acc', `LEFT JOIN accounts acc ON acc.tenant_id = ${stmt.tenant} AND acc.id = i.account_id`);
  }

  private owner(stmt: SqlStatement, column: 'owner_it_id' | 'owner_business_id'): FieldSql {
    const alias = column === 'owner_it_id' ? 'uit' : 'ubiz';
    this.join(stmt, alias, `LEFT JOIN users ${alias} ON ${alias}.tenant_id = ${stmt.tenant} AND ${alias}.id = i.${column}`);
    return { kind: 'text', sql: `(CASE WHEN ${alias}.id IS NULL THEN NULL ELSE NULLIF(${displayNameSql(alias)}, '') END)`, joins: [alias] };
  }

  private costCenter(stmt: SqlStatement): string {
    const nodes = this.rt.costCenters;
    if (!nodes) throw new Error('Cost centres were not loaded for this statement');
    stmt.cte('cc_nodes', () => `SELECT * FROM unnest(${stmt.bind(nodes.map((n) => n.id), 'uuid[]')}, ${stmt.bind(nodes.map((n) => n.code), 'text[]')}, ${stmt.bind(nodes.map((n) => n.name), 'text[]')}, ${stmt.bind(nodes.map((n) => n.path), 'text[]')}, ${stmt.bind(nodes.map((n) => n.holder_id), 'uuid[]')}, ${stmt.bind(nodes.map((n) => n.holder_name), 'text[]')}) AS t(id, code, name, path, holder_id, holder_name)`);
    return this.join(stmt, 'cc', `LEFT JOIN cc_nodes cc ON cc.id = i.cost_center_id`);
  }

  private latestContract(stmt: SqlStatement): string {
    const link = this.scope.contractLink;
    stmt.cte('lc', () => `SELECT DISTINCT ON (l.${link.itemColumn}) l.${link.itemColumn} AS item_id, c.id AS contract_id, c.name AS contract_name
      FROM ${link.table} l JOIN contracts c ON c.id = l.contract_id AND c.tenant_id = l.tenant_id
      WHERE l.tenant_id = ${stmt.tenant}
      ORDER BY l.${link.itemColumn}, l.created_at DESC, l.id DESC`);
    return this.join(stmt, 'lc', `LEFT JOIN lc ON lc.item_id = i.id`);
  }

  private projectsCte(stmt: SqlStatement): string {
    const s = this.scope;
    return stmt.cte('proj', () => `SELECT l.item_id,
        string_agg(p.name, ', ' ORDER BY p.name COLLATE "und-x-icu") AS project_name,
        array_agg(p.name ORDER BY p.name COLLATE "und-x-icu") AS project_names,
        string_agg(DISTINCT st.name COLLATE "und-x-icu", ', ' ORDER BY st.name COLLATE "und-x-icu") FILTER (WHERE st.name <> '') AS project_stream_name,
        array_agg(DISTINCT st.name COLLATE "und-x-icu" ORDER BY st.name COLLATE "und-x-icu") FILTER (WHERE st.name <> '') AS project_stream_names,
        string_agg(DISTINCT pc.name COLLATE "und-x-icu", ', ' ORDER BY pc.name COLLATE "und-x-icu") FILTER (WHERE pc.name <> '') AS project_category_name,
        array_agg(DISTINCT pc.name COLLATE "und-x-icu" ORDER BY pc.name COLLATE "und-x-icu") FILTER (WHERE pc.name <> '') AS project_category_names
      FROM (
        SELECT pl.${s.projectLink.itemColumn} AS item_id, pl.project_id FROM ${s.projectLink.table} pl WHERE pl.tenant_id = ${stmt.tenant}
        UNION
        SELECT i2.id, i2.project_id FROM ${s.itemTable} i2 WHERE i2.tenant_id = ${stmt.tenant}${natureAnd('i2', s.nature)} AND i2.project_id IS NOT NULL
      ) l
      JOIN portfolio_projects p ON p.id = l.project_id AND p.tenant_id = ${stmt.tenant}
      LEFT JOIN portfolio_streams st ON st.id = p.stream_id AND st.tenant_id = p.tenant_id
      LEFT JOIN portfolio_categories pc ON pc.id = p.category_id AND pc.tenant_id = p.tenant_id
      WHERE ${visibleProject(this.rt.projects, id => stmt.bind(id, 'uuid'))}
      GROUP BY l.item_id`);
  }

  private projects(stmt: SqlStatement): string {
    this.projectsCte(stmt);
    return this.join(stmt, 'proj', `LEFT JOIN proj ON proj.item_id = i.id`);
  }

  private latestTask(stmt: SqlStatement): string {
    stmt.cte('ltask', () => `SELECT DISTINCT ON (t.related_object_id) t.related_object_id AS item_id, t.title
      FROM tasks t
      WHERE t.tenant_id = ${stmt.tenant} AND t.related_object_type = ANY(${stmt.bind([this.scope.taskObjectType], 'text[]')})
        AND t.status = ANY(${stmt.bind(ACTIVE_TASK_STATUSES, 'text[]')})
        AND ${visibleTask(this.rt.tasks, id => stmt.bind(id, 'uuid'))}
      ORDER BY t.related_object_id, t.created_at DESC, t.id DESC`);
    return this.join(stmt, 'ltask', `LEFT JOIN ltask ON ltask.item_id = i.id`);
  }

  private axisValue(stmt: SqlStatement, axisId: string): FieldSql {
    const axes = this.rt.axes;
    if (!axes) throw new Error('Analytics dimensions were not loaded for this statement');
    const index = axes.ids.indexOf(axisId);
    // A key naming no dimension of the tenant: the rows have no such key.
    if (index < 0) return { kind: 'text', sql: 'NULL::text', joins: [] };
    const link = this.axisLink(stmt, index);
    const category = `axc${index}`;
    this.join(stmt, category, `LEFT JOIN analytics_categories ${category} ON ${category}.tenant_id = ${stmt.tenant} AND ${category}.id = ${link}.category_id`, [link]);
    // Sorted in the dimension's order (D3; lot C1, decision 2): the value's position, then its name.
    return { kind: 'text', sql: `${category}.name`, joins: [category], position: `${category}.sort_order` };
  }

  /**
   * The line's link on the tenant's dimension of that index (one row at most: the link's primary
   * key). In the all-natures scope, a dimension that applies to one nature only links the lines of
   * that nature: the field stays blank for the other nature (a stale value is never read).
   */
  private axisLink(stmt: SqlStatement, index: number): string {
    const link = `ax${index}`;
    const appliesTo = this.rt.axes!.appliesTo[index];
    const nature = this.scope.allNatures && appliesTo ? ` AND i.nature = ${sqlLiteral(appliesTo)}` : '';
    // The axis id is one of the tenant's dimension ids read from the database (a validated uuid), not request text.
    return this.join(stmt, link, `LEFT JOIN ${this.scope.analyticsLink.table} ${link} ON ${link}.tenant_id = ${stmt.tenant} AND ${link}.item_id = i.id AND ${link}.axis_id = ${sqlLiteral(this.rt.axes!.ids[index])}::uuid${nature}`);
  }

  /**
   * `analytics_id_<axis id>`: the id of the line's value on that dimension
   * (null without one), what a row holds in `analytics_value_ids[<axis id>]`.
   * The reports filter and group on it (a value's name need not be unique).
   */
  private axisValueId(stmt: SqlStatement, axisId: string): FieldSql {
    const axes = this.rt.axes;
    if (!axes) throw new Error('Analytics dimensions were not loaded for this statement');
    const index = axes.ids.indexOf(axisId);
    if (index < 0) return { kind: 'uuid', sql: 'NULL::text', joins: [] };
    const link = this.axisLink(stmt, index);
    return { kind: 'uuid', sql: `${link}.category_id::text`, joins: [link] };
  }

  /**
   * The consolidation line of the line's account (Consolidation report): the
   * key and the label the report showed, `c_<consolidation number>`, else
   * `c_<consolidation name as a slug>`, else null ("Unassigned").
   *
   * The label is a function of the key, read from one row per key over the
   * accounts the list's lines use (`min(label)` in the ICU order), never from
   * the line's own account: accounts sharing a consolidation number may carry
   * different names, and grouping by the key and a per-account label would
   * split one consolidation line in two.
   *
   * Both read as null for a caller who cannot read the accounts page
   * (`BudgetListRuntime.canReadAccounts`): every line is "Unassigned" for him,
   * and a filter or a sort on them sees no value (the engine's unknown-field
   * rule: a set of values keeps no line, a blank filter every line, a sort
   * falls to the tie-break). No consolidation number or name reaches him.
   */
  private consolidationKey(stmt: SqlStatement): FieldSql {
    // A caller who cannot read the accounts page sees no consolidation line (null), as before.
    if (!this.rt.canReadAccounts) return { kind: 'text', sql: 'NULL::text', joins: [] };
    const acc = this.account(stmt);
    return { kind: 'text', sql: consolidationKeySql(acc), joins: [acc] };
  }

  private consolidationLabel(stmt: SqlStatement): FieldSql {
    if (!this.rt.canReadAccounts) return { kind: 'text', sql: 'NULL::text', joins: [] };
    const acc = this.account(stmt);
    const s = this.scope;
    // The labels of the accounts the list's lines use (any line of the type, whatever its state):
    // never a name only an account without a line carries.
    stmt.cte('cons_labels', () => `SELECT k.key, min(k.label COLLATE "und-x-icu") AS label
      FROM (SELECT ${consolidationKeySql('ca')} AS key, ${consolidationLabelSql('ca')} AS label FROM accounts ca
        WHERE ca.tenant_id = ${stmt.tenant}
          AND EXISTS (SELECT 1 FROM ${s.itemTable} li WHERE li.tenant_id = ${stmt.tenant}${natureAnd('li', s.nature)} AND li.account_id = ca.id)) k
      WHERE k.key IS NOT NULL
      GROUP BY k.key`);
    this.join(stmt, 'consl', `LEFT JOIN cons_labels consl ON consl.key = ${consolidationKeySql(acc)}`, [acc]);
    return { kind: 'text', sql: 'consl.label', joins: ['consl'] };
  }

  // ----- fields -----

  field(stmt: SqlStatement, key: string): FieldSql {
    const s = this.scope;
    const Y = this.rt.currentYear;

    const amount = resolveAmountField(key);
    if (amount) {
      const year = amount.year ?? Y + FIXED_SLOTS.find((slot) => slot.key === amount.slot)!.offset;
      return this.amountCents(stmt, year, amount.column.measure);
    }
    // The longer prefixes first: `fte_detached_…`, `fte_month_<MM>_…` and `fte_nodetail_…` are not `fte_…` keys
    // (the line totals, `staff_cost_…`, `staff_fte_…`, `day_cost_…`, `days_…`, resolve here too).
    const variant = resolveFteVariantField(key);
    if (variant) {
      const year = variant.year ?? Y + FIXED_SLOTS.find((slot) => slot.key === variant.slot)!.offset;
      return this.fte(stmt, year, variant.column.measure, variant);
    }
    const fte = resolveFteField(key);
    if (fte) {
      const year = fte.year ?? Y + FIXED_SLOTS.find((slot) => slot.key === fte.slot)!.offset;
      return this.fte(stmt, year, fte.column.measure);
    }
    const local = resolveLocalAmountField(key);
    if (local) {
      const year = local.year ?? Y + FIXED_SLOTS.find((slot) => slot.key === local.slot)!.offset;
      return this.amountCents(stmt, year, local.column.measure, true);
    }
    const hasVersion = resolveHasVersionField(key);
    if (hasVersion) {
      const v = this.version(stmt, hasVersion.year ?? Y + FIXED_SLOTS.find((slot) => slot.key === hasVersion.slot)!.offset);
      return { kind: 'text', sql: `(CASE WHEN ${v}.id IS NULL THEN NULL ELSE 'yes' END)`, joins: [v] };
    }
    const axisId = parseAnalyticsFieldKey(key);
    if (axisId) return this.axisValue(stmt, axisId);
    const valueAxisId = parseAnalyticsIdFieldKey(key);
    if (valueAxisId) return this.axisValueId(stmt, valueAxisId);

    // Own keys only: a request key such as `constructor` or `__proto__` names no column.
    if (Object.prototype.hasOwnProperty.call(this.columns, key)) {
      const kind = this.columns[key];
      // A caller who does not read the contracts filters and sorts on none.
      if (key === 'contract_id' && !this.rt.canReadContracts) return { kind, sql: 'NULL::text', joins: [] };
      const column = key === 'project_id'
        ? `(SELECT p.id FROM portfolio_projects p WHERE p.tenant_id = ${stmt.tenant} AND p.id = i.project_id
              AND ${visibleProject(this.rt.projects, id => stmt.bind(id, 'uuid'))})`
        : this.columnSql(key);
      switch (kind) {
        case 'uuid':
        case 'enum':
        case 'text':
          return {
            kind,
            sql: `${column}::text`,
            joins: [],
            ...(Object.prototype.hasOwnProperty.call(FIXED_SORT_ORDERS, key) ? { rank: FIXED_SORT_ORDERS[key] } : {}),
          };
        case 'int':
          return {
            kind,
            sql: column,
            joins: [],
            ...(key === 'item_number' ? { textCandidates: (text: string) => [`${sqlLiteral(`${s.refPrefix}-`)} || ${text}`] } : {}),
          };
        default:
          return { kind, sql: column, joins: [] };
      }
    }

    switch (key) {
      // The line's own number, its BL-n reference, in every scope: the CAPEX shape's `item_number` is
      // the CPX number (`lineNumberSql`). The reports link the lines of one nature with it.
      case 'line_number':
        return { kind: 'int', sql: 'i.item_number', joins: [] };
      case 'supplier_name': {
        const sup = this.supplier(stmt);
        return { kind: 'text', sql: `${sup}.name`, joins: [sup] };
      }
      case 'paying_company_name':
      case 'company_name': {
        const pc = this.payingCompany(stmt);
        return { kind: 'text', sql: `${pc}.name`, joins: [pc] };
      }
      case 'account_display': {
        const acc = this.account(stmt);
        // `accountDisplayText`: the number alone when the account has no name.
        return {
          kind: 'text',
          sql: `(CASE WHEN ${acc}.id IS NULL THEN NULL WHEN ${acc}.account_name = '' THEN ${acc}.account_number::text ELSE concat(${acc}.account_number::text, ' - ', ${acc}.account_name) END)`,
          joins: [acc],
        };
      }
      case 'account_name': {
        const acc = this.account(stmt);
        return { kind: 'text', sql: `${acc}.account_name`, joins: [acc] };
      }
      case 'account_number': {
        const acc = this.account(stmt);
        return { kind: 'int', sql: `${acc}.account_number`, joins: [acc] };
      }
      case 'account_consolidation_key':
        return this.consolidationKey(stmt);
      case 'account_consolidation_label':
        return this.consolidationLabel(stmt);
      // The `coa_mismatch` check alone, the field the list had before `to_check`: kept for the API's readers.
      case 'account_warning': {
        const check = this.coaMismatchCheck(stmt);
        return { kind: 'text', sql: `(CASE WHEN ${check.sql} THEN 'coa_mismatch' END)`, joins: check.joins };
      }
      case 'owner_it_name':
        return this.owner(stmt, 'owner_it_id');
      case 'owner_business_name':
        return this.owner(stmt, 'owner_business_id');
      case 'cost_center_code':
      case 'cost_center_name':
      case 'cost_center_path': {
        const cc = this.costCenter(stmt);
        return { kind: 'text', sql: `${cc}.${key.replace('cost_center_', '')}`, joins: [cc] };
      }
      case 'cost_center_label': {
        const cc = this.costCenter(stmt);
        return { kind: 'text', sql: `(CASE WHEN ${cc}.id IS NULL THEN NULL ELSE ${cc}.code || ' · ' || ${cc}.name END)`, joins: [cc] };
      }
      case 'budget_holder_id': {
        const cc = this.costCenter(stmt);
        return { kind: 'uuid', sql: `${cc}.holder_id::text`, joins: [cc] };
      }
      case 'budget_holder_name': {
        const cc = this.costCenter(stmt);
        return { kind: 'text', sql: `${cc}.holder_name`, joins: [cc] };
      }
      case 'latest_contract_id': {
        if (!this.rt.canReadContracts) return { kind: 'uuid', sql: 'NULL::text', joins: [] };
        const lc = this.latestContract(stmt);
        return { kind: 'uuid', sql: `${lc}.contract_id::text`, joins: [lc] };
      }
      case 'latest_contract_name':
      case 'contract_name': {
        if (!this.rt.canReadContracts) return { kind: 'text', sql: 'NULL::text', joins: [] };
        const lc = this.latestContract(stmt);
        return { kind: 'text', sql: `${lc}.contract_name`, joins: [lc] };
      }
      case 'project_name':
      case 'project_stream_name':
      case 'project_category_name': {
        const proj = this.projects(stmt);
        return { kind: 'multi', sql: `${proj}.${key}`, names: `${proj}.${key.replace(/_name$/, '_names')}`, joins: [proj] };
      }
      case 'latest_task_text': {
        const lt = this.latestTask(stmt);
        return { kind: 'text', sql: `${lt}.title`, joins: [lt] };
      }
      case 'allocation_label':
      case 'allocation_method_label':
        return this.allocationLabel(stmt, Y);
      case 'next_year_allocation_method_label':
        return this.allocationLabel(stmt, Y + 1);
      case 'has_fte':
        return this.hasFte(stmt);
      case TO_CHECK_FIELD:
        return this.toCheck(stmt);
      case 'spread_mode_for_y': {
        const v = this.version(stmt, Y);
        return { kind: 'text', sql: `(CASE WHEN ${v}.id IS NULL THEN NULL WHEN ${v}.input_grain::text = 'annual' THEN 'flat' ELSE 'manual' END)`, joins: [v] };
      }
      default:
        // Object keys (versions, supplier, account, latest_task, analytics_value_ids,
        // main_recipient), the computed allocation warning and any other key: no SQL value.
        return { kind: 'unknown', sql: 'NULL::text', joins: [] };
    }
  }

  // ----- quick search -----

  /**
   * The quick search bag of the builder, dimension first: small tables are
   * matched once per request, a line matches when any one of its entries
   * contains the needle (accents and case folded, Q2). The raw status code is
   * not in the bag (Q2); the joined project strings and the cost centre path
   * are, as on the rows.
   */
  quickSearch(stmt: SqlStatement, q: string): string {
    const s = this.scope;
    const t = stmt.tenant;
    stmt.cte('qs_needle', () => `SELECT ${fold(stmt.bind(q, 'text'))} AS n`);
    const N = `(SELECT n FROM qs_needle)`;
    const match = (expr: string) => `strpos(${fold(expr)}, ${N}) > 0`;
    // Several entries are read as one text joined by U+001F (one fold, one strpos). A needle holding
    // U+001F would match across two entries there, so it reads them one by one, like the bag of the rows.
    const separatorInNeedle = q.includes(SEP_CHAR);
    const matchAny = (entries: string[]) => (separatorInNeedle
      ? `(${entries.map((entry) => `COALESCE(${match(entry)}, FALSE)`).join(' OR ')})`
      : match(`concat_ws(${SEP}, ${entries.join(', ')})`));
    const Y = this.rt.currentYear;

    stmt.cte('qs_sup', () => `SELECT x.id FROM suppliers x WHERE x.tenant_id = ${t} AND ${match('x.name')}`);
    stmt.cte('qs_comp', () => `SELECT x.id FROM companies x WHERE x.tenant_id = ${t} AND ${match('x.name')}`);
    stmt.cte('qs_acc', () => `SELECT x.id FROM accounts x WHERE x.tenant_id = ${t} AND ${match(`concat(x.account_number::text, ' - ', x.account_name)`)}`);
    stmt.cte('qs_user', () => `SELECT x.id FROM users x WHERE x.tenant_id = ${t} AND ${match(displayNameSql('x'))}`);
    this.costCenter(stmt);
    stmt.cte('qs_cc', () => `SELECT x.id FROM cc_nodes x WHERE ${matchAny(['x.code', 'x.name', 'x.path', 'x.holder_name'])}`);
    this.projectsCte(stmt);
    if (this.rt.canReadContracts) this.latestContract(stmt);
    const axes = this.rt.axes;
    if (!axes) throw new Error('Analytics dimensions were not loaded for this statement');
    // A dimension that applies to one nature only links the lines of that nature (`axisLink`): the
    // quick search reads the same link, so a stale value of the other nature never matches its line.
    const natureLists = { opex: [] as string[], capex: [] as string[], both: [] as string[] };
    axes.ids.forEach((id, index) => {
      const applies = axes.appliesTo[index];
      (applies === 'opex' ? natureLists.opex : applies === 'capex' ? natureLists.capex : natureLists.both).push(id);
    });
    const axisNatures = s.allNatures
      ? ` JOIN spend_items li ON li.tenant_id = a.tenant_id AND li.id = a.item_id${naturesAnd('li', BUDGET_NATURES)}
        AND (a.axis_id = ANY(${stmt.bind(natureLists.both, 'uuid[]')})
          OR (li.nature = 'opex' AND a.axis_id = ANY(${stmt.bind(natureLists.opex, 'uuid[]')}))
          OR (li.nature = 'capex' AND a.axis_id = ANY(${stmt.bind(natureLists.capex, 'uuid[]')})))`
      : '';
    stmt.cte('qs_items', () => `SELECT x.item_id FROM proj x WHERE ${matchAny(['x.project_name', 'x.project_stream_name', 'x.project_category_name'])}${this.rt.canReadContracts ? `
      UNION SELECT x.item_id FROM lc x WHERE ${match('x.contract_name')}` : ''}
      UNION SELECT a.item_id FROM ${s.analyticsLink.table} a${axisNatures}
        WHERE a.tenant_id = ${t} AND a.axis_id = ANY(${stmt.bind(axes.ids, 'uuid[]')})
          AND a.category_id IN (SELECT c.id FROM analytics_categories c WHERE c.tenant_id = ${t} AND ${match('c.name')})`);
    stmt.cte('qs_alloc', () => `SELECT v.${s.versionItemFk} AS item_id FROM ${s.versionTable} v
      WHERE v.tenant_id = ${t} AND v.budget_year = ${Y} AND ${match(this.allocationLabelSql('v', Y))}`);

    const own = Array.from(new Set([
      `${this.columnSql('item_number')}::text`,
      `${sqlLiteral(`${s.refPrefix}-`)} || ${this.columnSql('item_number')}::text`,
      `i.${s.nameField}`,
      'i.description',
      ...(s.allNatures ? ['i.legacy_number'] : []),
      'i.notes',
      'i.currency::text',
      ...s.extraFields.map((field) => `i.${field}::text`),
    ]));
    // The dimension matches first: hashed lookups, cheaper than folding the line's own text.
    return `(i.supplier_id IN (SELECT id FROM qs_sup)
      OR i.paying_company_id IN (SELECT id FROM qs_comp)
      OR i.account_id IN (SELECT id FROM qs_acc)
      OR i.owner_it_id IN (SELECT id FROM qs_user)
      OR i.owner_business_id IN (SELECT id FROM qs_user)
      OR i.cost_center_id IN (SELECT id FROM qs_cc)
      OR i.id IN (SELECT item_id FROM qs_items)
      OR ((i.disabled_at IS NULL OR ${Y} <= extract(year FROM i.disabled_at AT TIME ZONE 'UTC')) AND i.id IN (SELECT item_id FROM qs_alloc))
      OR ${matchAny(own)})`;
  }
}

/** The builder's `displayName`: trimmed first and last name joined by one space, else the email, else ''. */
function displayNameSql(alias: string): string {
  return `coalesce(NULLIF(concat_ws(' ', NULLIF(${jsTrim(`${alias}.first_name`)}, ''), NULLIF(${jsTrim(`${alias}.last_name`)}, '')), ''), ${alias}.email, '')`;
}

/** `analytics_id_<uuid>`: the dimension whose value id the field reads, else null. */
export const ANALYTICS_ID_FIELD_PREFIX = 'analytics_id_';
const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAnalyticsIdFieldKey(field: string): string | null {
  if (typeof field !== 'string' || !field.startsWith(ANALYTICS_ID_FIELD_PREFIX)) return null;
  const id = field.slice(ANALYTICS_ID_FIELD_PREFIX.length);
  return UUID_TEXT.test(id) ? id : null;
}

/**
 * Decision pending with fried (PR E, lot 2D): a line on an account that is no
 * longer active (`disabled_at` passed) goes to its account's consolidation
 * line. The report read the accounts from `GET /accounts` (the 1,000 newest
 * active ones), so such a line, or a line on an account past those 1,000, fell
 * into "Unassigned". `false` restores the "Unassigned" rule for inactive
 * accounts (the 1,000-account cap is not reproduced: it was an accident of
 * the page size). This constant is the only place the rule lives.
 */
export const CONSOLIDATION_COUNTS_INACTIVE_ACCOUNTS = true;

/** Whether an account (alias) names its consolidation line. */
function consolidationAccountCounts(alias: string): string {
  return CONSOLIDATION_COUNTS_INACTIVE_ACCOUNTS ? `${alias}.id IS NOT NULL` : `(${alias}.id IS NOT NULL AND (${alias}.disabled_at IS NULL OR ${alias}.disabled_at > NOW()))`;
}

/**
 * The report's `makeKey` (JavaScript): `c_<number>`, else `c_` and the trimmed
 * name with every UTF-16 code unit outside [A-Za-z0-9] as `_`, lowercased
 * (a character outside the BMP, two code units in JavaScript, gives `__`);
 * null without a number and a name.
 */
function consolidationKeySql(alias: string): string {
  const name = `NULLIF(${jsTrim(`${alias}.consolidation_account_name`)}, '')`;
  const slug = `lower(regexp_replace(regexp_replace(${name}, '[\\U00010000-\\U0010FFFF]', '__', 'g'), '[^A-Za-z0-9]', '_', 'g'))`;
  return `(CASE WHEN NOT ${consolidationAccountCounts(alias)} THEN NULL
    WHEN ${alias}.consolidation_account_number IS NOT NULL THEN 'c_' || ${alias}.consolidation_account_number::text
    WHEN ${name} IS NOT NULL THEN 'c_' || ${slug} END)`;
}

/** The report's label of an account's consolidation line: `[number] name`, `[number]` or the name (trimmed). */
function consolidationLabelSql(alias: string): string {
  const name = `NULLIF(${jsTrim(`${alias}.consolidation_account_name`)}, '')`;
  const number = `${alias}.consolidation_account_number`;
  return `(CASE WHEN ${number} IS NOT NULL AND ${name} IS NOT NULL THEN '[' || ${number}::text || '] ' || ${name}
    WHEN ${name} IS NOT NULL THEN ${name}
    WHEN ${number} IS NOT NULL THEN '[' || ${number}::text || ']' END)`;
}

/**
 * The runtime pre-reads the fields of a request need. `keys`: every key the statement reads, its
 * filters' included; `filters`: the request's filter models, when `keys` holds their keys. A
 * `to_check` read by its filter alone evaluates the checks that filter names (`checksNamedByFilter`);
 * read otherwise too (a sort, a group, the filter values), every check.
 */
export function budgetRuntimeNeeds(currentYear: number, keys: string[], hasQuickSearch: boolean, filters?: Record<string, unknown>): RuntimeNeeds {
  const fxYears = new Set<number>();
  const ruleYears = new Set<number>();
  let axes = hasQuickSearch;
  let costCenters = hasQuickSearch;
  let checks: readonly BudgetLineCheck[] | undefined;
  const checkUses = keys.filter((key) => key === TO_CHECK_FIELD).length;
  if (checkUses > 0) {
    const filterOnly = checkUses === 1 && filters != null && Object.prototype.hasOwnProperty.call(filters, TO_CHECK_FIELD);
    checks = (filterOnly ? checksNamedByFilter(filters[TO_CHECK_FIELD]) : null) ?? BUDGET_LINE_CHECKS;
  }
  if (hasQuickSearch) ruleYears.add(currentYear);
  for (const key of keys) {
    const amount = resolveAmountField(key) ?? resolveLocalAmountField(key);
    if (amount) {
      fxYears.add(amount.year ?? currentYear + FIXED_SLOTS.find((slot) => slot.key === amount.slot)!.offset);
      continue;
    }
    // The line totals that are amounts (`staff_cost_…`, `day_cost_…`) convert with the year's rates.
    const lineCost = resolveFteVariantField(key);
    if (lineCost && isMoneyVariant(lineCost)) {
      fxYears.add(lineCost.year ?? currentYear + FIXED_SLOTS.find((slot) => slot.key === lineCost.slot)!.offset);
      continue;
    }
    if (parseAnalyticsFieldKey(key) || parseAnalyticsIdFieldKey(key)) axes = true;
    if (['cost_center_code', 'cost_center_name', 'cost_center_path', 'cost_center_label', 'budget_holder_id', 'budget_holder_name'].includes(key)) costCenters = true;
    if (key === 'allocation_label' || key === 'allocation_method_label') ruleYears.add(currentYear);
    if (key === 'next_year_allocation_method_label') ruleYears.add(currentYear + 1);
  }
  return { fxYears: Array.from(fxYears), ruleYears: Array.from(ruleYears), axes, costCenters, ...(checks ? { checks } : {}) };
}
