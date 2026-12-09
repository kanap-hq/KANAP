import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { FxRateService } from '../currency/fx-rate.service';
import { readProjectBudgetColumn } from '../budget-columns/budget-columns.util';
import { loadVersionTotals, SUMMARY_COLUMNS, SUMMARY_SCOPES } from '../spend/spend-summary.builder';
import { BUDGET_NATURES, naturesAnd, type BudgetNature } from '../spend/budget-nature';
import { findRecommendedDimensions } from '../analytics/recommended-dimensions.seed';
import { normalizeReportTimeZone } from '../common/report-period';
import { todayIn } from './services/portfolio-flow-report.service';
import { withFullDataAccess } from '../data-access/full-data-access';
import { isLimitedTransaction } from '../data-access/line-write-checks';
import { findRateRow, nearestYear, readDayRows, storedRateRows, type RateRowChoice } from './portfolio-cost-rate-rows';
import {
  PortfolioTimeCostsService,
  round2,
  roundAmount,
  type CostFigures,
  type CostsReadOptions,
  type CostsView,
  type TimeCosts,
} from './portfolio-time-costs.service';

/** A project's or a request's costs: the record family and its tables. */
export type CostFamily = 'project' | 'request';

export const COST_OWNERS: Readonly<Record<CostFamily, { table: string; links: string; column: string; team: string }>> = {
  project: { table: 'portfolio_projects', links: 'portfolio_project_opex', column: 'project_id', team: 'portfolio_project_team' },
  request: { table: 'portfolio_requests', links: 'portfolio_request_opex', column: 'request_id', team: 'portfolio_request_team' },
};

/** The share of a line entered for one fiscal year (D2): a percentage or an amount, the last value entered. */
export type CostShare = { pct: number } | { amount: number };

/** An amount of one fiscal year, in whole units of the reporting currency. */
export type CostAmount = { year: number; amount: number };

export type CostLineYear = {
  year: number;
  /** The line's amount on the column the costs read, in the reporting currency; null without a version that year or without a rate. */
  line_amount: number | null;
  /** What was entered for the year; null when the whole line counts. */
  share: CostShare | null;
  /** The percentage and the amount shown together (D2): the one entered, the other worked out. */
  pct: number | null;
  /** The part of the line in the costs, rounded once to whole units. */
  amount: number;
  /** The line's version has amounts in a currency without a rate that year: its amount is not counted. */
  fx_missing?: true;
};

export type CostLine = {
  id: string;
  item_number: number | null;
  nature: BudgetNature;
  product_name: string;
  /** Only for a reader of the budget (`budget:reader`); null otherwise. */
  supplier_name: string | null;
  /**
   * `link`: linked to the project or the request; `budget_file`: the line names the project (the
   * budget file's project column), counted whole (E3-6).
   */
  source: 'link' | 'budget_file';
  /** The line's value of the cost nature dimension; null: unclassified. */
  category_id: string | null;
  /** The years the line counts: the years of the project or the request, and those a share was entered for. */
  years: CostLineYear[];
  /** `detailed` only, on a project's link: the team members the line covers (D9). */
  covered_user_ids?: string[];
  /**
   * `detailed` only, on a project's link: the row each covered member's time is valued at, by user
   * id (its key and its label when chosen); a member without one takes their contributor profile's.
   */
  covered_rate_rows?: Record<string, RateRowChoice>;
  /**
   * `detailed` only, on a project's link: the line's rows priced per day a member may be valued at,
   * those of the current fiscal year on the column read, else of the nearest year that has some;
   * the daily price in the reporting currency. Empty: the line has none.
   */
  day_rates?: CostDayRate[];
};

/** A row priced per day of a line: its key, its place, its label and its price per day. */
/** `daily_rate` null: the line's currency has no exchange rate that year (`fx_missing`). */
export type CostDayRate = { row_key: string; position: number; label: string; year: number; daily_rate: number | null };

export type CostItem = {
  id: string;
  label: string;
  /** A value of the cost nature dimension; null: unclassified. */
  category_id: string | null;
  years: CostAmount[];
};

/** The lines and entered costs by value of the cost nature dimension (`category_id` null: unclassified). */
export type CostNatureGroup = { category_id: string | null; years: CostAmount[] };

export type CostTeamMember = { user_id: string; first_name: string; last_name: string; employment_type_id: string | null };

export type RecordCosts = TimeCosts & {
  /** The budget column the lines are read on (D6). */
  budget_column: { key: string; label: string };
  /** The cost nature dimension (`findRecommendedDimensions`) and its values; null when the organisation has none. */
  nature_dimension: { id: string; name: string | null; values: Array<{ id: string; name: string; status: string }> } | null;
  lines: CostLine[];
  /** The linked lines outside the reader's data access (E3-5): how many, and their amounts. Never a name nor a reference. */
  hidden_lines: { count: number; years: CostAmount[]; fx_missing: boolean } | null;
  items: CostItem[];
  natures: CostNatureGroup[];
  /** The cost of the time alone (the blocks); `totals` adds the lines and the entered costs to it. */
  time_totals: CostFigures[];
  /** `detailed` only, on a project: the team, whom a line may cover (E3-10). */
  team?: CostTeamMember[];
};

type YearMap = Map<number, number>;
const add = (map: YearMap, year: number, value: number) => map.set(year, (map.get(year) ?? 0) + value);
const asAmounts = (map: YearMap, years: readonly number[]): CostAmount[] => years.map((year) => ({ year, amount: map.get(year) ?? 0 }));

/** A stored share as the costs read it; anything else counts the whole line. */
export function storedShare(value: unknown): CostShare | null {
  if (!value || typeof value !== 'object') return null;
  const share = value as Record<string, unknown>;
  if (typeof share.amount === 'number' && Number.isFinite(share.amount)) return { amount: share.amount };
  if (typeof share.pct === 'number' && Number.isFinite(share.pct)) return { pct: share.pct };
  return null;
}

/**
 * One year of a line: a percentage applies to the line's amount (it follows the revisions of the
 * line); an amount stays as entered, its percentage worked out from the line (D2). No share: the
 * whole line. The part is rounded once, to whole units, as the time's amounts are.
 *
 * A year the line has no version counts 0, whatever the share: after a change of type from a later
 * year, the link stays on the old line and is copied to the new one, which holds the year.
 */
export function costLineYear(year: number, lineAmount: number | null, share: CostShare | null, fxMissing: boolean): CostLineYear {
  const base = { year, line_amount: lineAmount, share, ...(fxMissing ? { fx_missing: true as const } : {}) };
  if (share && 'amount' in share) {
    const noVersion = lineAmount == null && !fxMissing;
    return { ...base, pct: lineAmount ? round2((share.amount / lineAmount) * 100) : null, amount: noVersion ? 0 : roundAmount(share.amount) };
  }
  const pct = share ? share.pct : 100;
  return { ...base, pct, amount: lineAmount == null ? 0 : roundAmount((lineAmount * pct) / 100) };
}

/** The years of a stored `{ "2026": ... }` object, as numbers. */
function yearKeys(value: unknown): number[] {
  if (!value || typeof value !== 'object') return [];
  return Object.keys(value).map(Number).filter((year) => Number.isInteger(year));
}

/** Every line of the owner, before the reader's access splits them. */
type OwnerLine = {
  id: string;
  item_number: number | null;
  nature: BudgetNature;
  product_name: string;
  supplier_name: string | null;
  currency: string | null;
  linked: boolean;
  shares: Record<string, unknown>;
  covered_user_ids: string[];
  covered_rate_rows: Record<string, unknown>;
};

/**
 * The lines, the members they cover, and the daily rate the rows chosen give each covered member by
 * fiscal year (the first line in order whose row is found that year), with the members who have a
 * choice.
 */
type ComputedLines = {
  lines: CostLine[];
  covered: Set<string>;
  /** By member and year: the price of the row found (null: found, without an exchange rate). */
  lineRates: Map<string, Map<number, number | null>>;
  chosen: Set<string>;
  /** The line each member's row comes from. */
  rateLine: Map<string, string>;
};

/** What leaves the window of a limited person: the lines they read, one aggregate of the others, the covered members. */
type SplitLines = {
  lines: CostLine[];
  hidden: { count: number; years: YearMap; fxMissing: boolean } | null;
  /** The members every line covers, hidden lines included. */
  covered: Set<string>;
  /** The members the lines the reader reads cover. */
  coveredVisible: Set<string>;
  /** The ids of the lines outside the reader's access: never in an answer, only for the baseline's causes. */
  hiddenIds: string[];
  /** The rates of the rows chosen, by member and year, every line counted (hidden ones included). */
  lineRates: Map<string, Map<number, number | null>>;
  chosen: Set<string>;
  rateLine: Map<string, string>;
};

/** A read of the costs and the ids of the lines it left on the row outside the reader's access. */
export type CostsWithHiddenLines = { costs: RecordCosts; hiddenLineIds: string[] };

/**
 * The costs of a project or a request (D8): the cost of its time (`PortfolioTimeCostsService`), its
 * budget lines with their share (D2, E3-6) and the costs entered by hand, by fiscal year, in the
 * reporting currency, recomputed at each read.
 *
 * - The lines: those linked to the record and, on a project, those that name it (`spend_items.project_id`,
 *   the budget file), counted whole. Each counts on the years of the record (its planned dates, else
 *   the current year, E3-9) and on the years a share was entered for, on the budget column of the
 *   projects (`readProjectBudgetColumn`, D6), converted as the budget list converts (`loadVersionTotals`).
 * - The team members a line covers (D9) add no estimate nor cost at completion of their time: the
 *   line counts instead; their logged time stays in the actual. A covered person who left the team
 *   counts again.
 * - Lines and entered costs are grouped by their value of the cost nature dimension
 *   (`findRecommendedDimensions`), unclassified without it.
 * - `totals`: estimate = time estimate + lines + entered costs; actual = the time's (the purchases
 *   are not followed, D8); at completion = time at completion + lines + entered costs.
 *
 * The `reader` view receives neither a person nor a rate: no covered members, no team.
 */
@Injectable()
export class PortfolioCostsService {
  constructor(
    private readonly time: PortfolioTimeCostsService,
    private readonly fxRates: FxRateService,
  ) {}

  async projectCosts(tenantId: string, projectId: string, view: CostsView, opts: CostsReadOptions): Promise<RecordCosts> {
    return (await this.read('project', tenantId, projectId, view, opts)).costs;
  }

  async requestCosts(tenantId: string, requestId: string, view: CostsView, opts: CostsReadOptions): Promise<RecordCosts> {
    return (await this.read('request', tenantId, requestId, view, opts)).costs;
  }

  /**
   * A project's costs as the reader may see them, with the ids of the lines left on the row outside
   * their access: the baseline compares that row with its own (`portfolio-cost-baselines.service.ts`).
   * The ids never leave the server.
   */
  projectCostsWithHiddenLines(tenantId: string, projectId: string, view: CostsView, opts: CostsReadOptions): Promise<CostsWithHiddenLines> {
    return this.read('project', tenantId, projectId, view, opts);
  }

  /**
   * The whole calculation of a project, every line named and no supplier, for its baseline: the
   * caller runs it where every line is read (`withFullDataAccess`), so the lines are not split.
   */
  async wholeProjectCosts(tenantId: string, projectId: string, opts: CostsReadOptions): Promise<RecordCosts> {
    return (await this.read('project', tenantId, projectId, 'detailed', { ...opts, readsBudget: false }, true)).costs;
  }

  private async read(
    family: CostFamily,
    tenantId: string,
    ownerId: string,
    view: CostsView,
    opts: CostsReadOptions,
    whole = false,
  ): Promise<CostsWithHiddenLines> {
    const { manager } = opts;
    const today = opts.today ?? todayIn(normalizeReportTimeZone(opts.timeZone));
    const currentYear = Number(today.slice(0, 4));
    const ownerYears = await this.ownerYears(family, manager, tenantId, ownerId, currentYear);
    const column = await readProjectBudgetColumn(manager, tenantId);
    const natureDimension = await this.natureDimension(manager, tenantId);
    const natureValues = new Set((natureDimension?.values ?? []).map((value) => value.id));
    const team = await this.team(family, manager, tenantId, ownerId);
    const inTeam = new Set(team.map((member) => member.user_id));

    const computed = await this.splitLines(family, manager, tenantId, ownerId, ownerYears, currentYear, column.key, natureDimension?.id ?? null, whole);
    const items = await this.readItems(family, manager, tenantId, ownerId, natureValues);
    // A covered person counts only while in the team (X5b §5).
    const covered = new Set([...computed.covered].filter((userId) => inTeam.has(userId)));
    // The row chosen counts for a covered member of the team only (the order of D1 otherwise).
    const lineRates = new Map([...computed.lineRates].filter(([userId]) => covered.has(userId)));
    const chosen = new Set([...computed.chosen].filter((userId) => covered.has(userId)));

    const extraYears = [
      ...ownerYears,
      ...computed.lines.flatMap((line) => line.years.map((entry) => entry.year)),
      ...(computed.hidden ? computed.hidden.years.keys() : []),
      ...items.flatMap((item) => item.years.map((entry) => entry.year)),
    ];
    const timeOpts = { ...opts, today, years: extraYears, covered, lineRates, chosen };
    const time = family === 'project'
      ? await this.time.projectCosts(tenantId, ownerId, view, timeOpts)
      : await this.time.requestCosts(tenantId, ownerId, view, timeOpts);
    const years = time.years;

    const linesByYear: YearMap = new Map();
    const natures = new Map<string | null, YearMap>();
    const natureOf = (categoryId: string | null) => {
      let map = natures.get(categoryId);
      if (!map) natures.set(categoryId, (map = new Map()));
      return map;
    };
    for (const line of computed.lines) {
      for (const entry of line.years) {
        add(linesByYear, entry.year, entry.amount);
        add(natureOf(line.category_id), entry.year, entry.amount);
      }
    }
    for (const [year, amount] of computed.hidden?.years ?? []) add(linesByYear, year, amount);
    const itemsByYear: YearMap = new Map();
    for (const item of items) {
      for (const entry of item.years) {
        add(itemsByYear, entry.year, entry.amount);
        add(natureOf(item.category_id), entry.year, entry.amount);
      }
    }
    const totals: CostFigures[] = time.totals.map((figures) => {
      const others = (linesByYear.get(figures.year) ?? 0) + (itemsByYear.get(figures.year) ?? 0);
      return { year: figures.year, estimate: figures.estimate + others, actual: figures.actual, at_completion: figures.at_completion + others };
    });
    const valueOrder = new Map((natureDimension?.values ?? []).map((value, index) => [value.id, index]));
    const rank = (id: string | null) => (id == null ? Number.MAX_SAFE_INTEGER : valueOrder.get(id) ?? Number.MAX_SAFE_INTEGER - 1);

    const detailed = view === 'detailed';
    const namedLines = new Set(computed.lines.map((line) => line.id));
    // The rows of a line and the choices are for the link's dialog only: whoever may save it (E3b).
    const dialog = detailed && opts.writesCosts === true;
    // A person covered only by lines the reader does not read says so (C8), and nothing more.
    for (const block of time.blocks) {
      for (const person of block.people ?? []) {
        if (person.covered && !computed.coveredVisible.has(person.user_id)) person.covered_by_hidden = true;
        // C8: a row of a line the reader does not read gives neither its price nor where it comes from;
        // the time stays valued at it, as the totals are the same for every reader.
        const rateLine = computed.rateLine.get(person.user_id);
        if (rateLine && !namedLines.has(rateLine) && person.rate_origin === 'line') {
          person.daily_rate = null;
          person.rate_origin = 'none';
          delete person.rate_row_missing_years;
          for (const entry of person.years) delete entry.fx_missing;
        }
      }
    }
    const costs: RecordCosts = {
      ...time,
      budget_column: column,
      nature_dimension: natureDimension,
      lines: computed.lines
        // The supplier is budget data: only a reader of the budget gets it; the line's reference,
        // name and share go to every reader of the costs (E3-7).
        .map((line) => (opts.readsBudget ? line : { ...line, supplier_name: null }))
        .map(({ covered_user_ids: coveredIds, covered_rate_rows: rateRows, day_rates: dayRates, ...line }) => (detailed && coveredIds
          ? {
            ...line,
            covered_user_ids: coveredIds.filter((userId) => inTeam.has(userId)),
            ...(dialog
              ? { covered_rate_rows: Object.fromEntries(Object.entries(rateRows ?? {}).filter(([userId]) => inTeam.has(userId))), day_rates: dayRates }
              : {}),
          }
          : line)),
      hidden_lines: computed.hidden
        ? { count: computed.hidden.count, years: asAmounts(computed.hidden.years, years), fx_missing: computed.hidden.fxMissing }
        : null,
      items,
      natures: [...natures.entries()]
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([categoryId, map]) => ({ category_id: categoryId, years: asAmounts(map, years) })),
      time_totals: time.totals,
      totals,
      ...(detailed && family === 'project' ? { team } : {}),
    };
    return { costs, hiddenLineIds: computed.hiddenIds };
  }

  /**
   * The years the record spans: a project's, from its planned start (else today) to its planned end
   * (else its start, else today), as the time spreads (E3-9 is the case without any date: the
   * current year); an end before the start, the start's year. A request: the current year.
   */
  private async ownerYears(family: CostFamily, manager: EntityManager, tenantId: string, ownerId: string, current: number): Promise<number[]> {
    const owner = COST_OWNERS[family];
    const [row] = await manager.query(
      family === 'project'
        ? `SELECT planned_start::text AS start, planned_end::text AS "end" FROM portfolio_projects WHERE tenant_id = $1 AND id = $2`
        : `SELECT NULL AS start, NULL AS "end" FROM ${owner.table} WHERE tenant_id = $1 AND id = $2`,
      [tenantId, ownerId],
    );
    if (!row) throw new NotFoundException(family === 'project' ? 'Project not found' : 'Request not found');
    const start = row.start ? Number(String(row.start).slice(0, 4)) : current;
    const end = Math.max(start, row.end ? Number(String(row.end).slice(0, 4)) : start);
    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  }

  private async natureDimension(manager: EntityManager, tenantId: string): Promise<RecordCosts['nature_dimension']> {
    const found = (await findRecommendedDimensions(manager, tenantId)).find((entry) => entry.key === 'cost_pool')?.axis ?? null;
    if (!found) return null;
    const values: Array<{ id: string; name: string; status: string }> = await manager.query(
      `SELECT id::text AS id, name, status::text AS status FROM analytics_categories
        WHERE tenant_id = $1 AND axis_id = $2 ORDER BY sort_order ASC, lower(name) ASC, id ASC`,
      [tenantId, found.id],
    );
    return { id: found.id, name: found.name, values };
  }

  /** The record's team: its leads and its team members, whom a line may cover (E3-10). */
  private team(family: CostFamily, manager: EntityManager, tenantId: string, ownerId: string): Promise<CostTeamMember[]> {
    const owner = COST_OWNERS[family];
    return manager.query(
      `WITH members AS (
         SELECT user_id FROM ${owner.team} WHERE tenant_id = $1 AND ${owner.column} = $2
         UNION SELECT it_lead_id FROM ${owner.table} WHERE tenant_id = $1 AND id = $2
         UNION SELECT business_lead_id FROM ${owner.table} WHERE tenant_id = $1 AND id = $2
       )
       SELECT u.id::text AS user_id, coalesce(u.first_name, '') AS first_name, coalesce(u.last_name, '') AS last_name,
              tmc.employment_type_id::text AS employment_type_id
         FROM users u
         JOIN members m ON m.user_id = u.id
         LEFT JOIN portfolio_team_member_configs tmc ON tmc.tenant_id = u.tenant_id AND tmc.user_id = u.id
        WHERE u.tenant_id = $1
        ORDER BY lower(coalesce(u.first_name, '')), lower(coalesce(u.last_name, '')), u.id`,
      [tenantId, ownerId],
    );
  }

  /**
   * The lines of the record as the reader may see them (E3-5). A person with access to all data reads
   * them all. A limited person: the ids of the lines they read first, under their access; then every
   * line of the record, its links and the lines of the budget file included, in one read-only window
   * outside the limited role (`withFullDataAccess`, as the contract coverage reads its lines). Only
   * the lines they read leave the window by name; the others leave as one count and one amount per
   * year, with the members they cover (who then count no time), never an id, a name or a reference.
   */
  private async splitLines(
    family: CostFamily,
    manager: EntityManager,
    tenantId: string,
    ownerId: string,
    ownerYears: number[],
    currentYear: number,
    measure: string,
    natureAxisId: string | null,
    whole: boolean,
  ): Promise<SplitLines> {
    if (whole || !(await isLimitedTransaction(manager))) {
      const all = await this.computeLines(family, manager, tenantId, ownerId, ownerYears, currentYear, measure, natureAxisId);
      return { lines: all.lines, hidden: null, covered: all.covered, coveredVisible: all.covered, hiddenIds: [], lineRates: all.lineRates, chosen: all.chosen, rateLine: all.rateLine };
    }
    const owner = COST_OWNERS[family];
    const readable: Array<{ id: string }> = await manager.query(
      `SELECT l.opex_id::text AS id FROM ${owner.links} l
         JOIN spend_items i ON i.tenant_id = l.tenant_id AND i.id = l.opex_id
        WHERE l.tenant_id = $1 AND l.${owner.column} = $2${naturesAnd('i', BUDGET_NATURES)}
       ${family === 'project' ? `UNION SELECT id::text FROM spend_items WHERE tenant_id = $1 AND project_id = $2${naturesAnd(null, BUDGET_NATURES)}` : ''}`,
      [tenantId, ownerId],
    );
    const visible = new Set(readable.map((row) => row.id));
    return withFullDataAccess(manager, async (full) => {
      const all = await this.computeLines(family, full, tenantId, ownerId, ownerYears, currentYear, measure, natureAxisId);
      const outside = all.lines.filter((line) => !visible.has(line.id));
      const named = all.lines.filter((line) => visible.has(line.id));
      const years: YearMap = new Map();
      for (const line of outside) for (const entry of line.years) add(years, entry.year, entry.amount);
      return {
        lines: named,
        hidden: outside.length === 0
          ? null
          : { count: outside.length, years, fxMissing: outside.some((line) => line.years.some((entry) => entry.fx_missing)) },
        covered: all.covered,
        coveredVisible: new Set(named.flatMap((line) => line.covered_user_ids ?? [])),
        hiddenIds: outside.map((line) => line.id),
        lineRates: all.lineRates,
        chosen: all.chosen,
        rateLine: all.rateLine,
      };
    });
  }

  /** The lines of the record and their parts, computed on `manager`. */
  private async computeLines(
    family: CostFamily,
    manager: EntityManager,
    tenantId: string,
    ownerId: string,
    ownerYears: number[],
    currentYear: number,
    measure: string,
    natureAxisId: string | null,
  ): Promise<ComputedLines> {
    const owner = COST_OWNERS[family];
    // A line linked and naming the project is one line, with its link's share.
    const rows: OwnerLine[] = await manager.query(
      `SELECT i.id::text AS id, i.item_number, i.nature, i.product_name, s.name AS supplier_name, i.currency,
              (l.id IS NOT NULL) AS linked, coalesce(l.shares, '{}'::jsonb) AS shares,
              ${family === 'project' ? "coalesce(l.covered_user_ids, '[]'::jsonb)" : "'[]'::jsonb"} AS covered_user_ids,
              ${family === 'project' ? "coalesce(l.covered_rate_rows, '{}'::jsonb)" : "'{}'::jsonb"} AS covered_rate_rows
         FROM spend_items i
         LEFT JOIN ${owner.links} l ON l.tenant_id = i.tenant_id AND l.opex_id = i.id AND l.${owner.column} = $2
         LEFT JOIN suppliers s ON s.tenant_id = i.tenant_id AND s.id = i.supplier_id
        WHERE i.tenant_id = $1${naturesAnd('i', BUDGET_NATURES)}
          AND (l.id IS NOT NULL${family === 'project' ? ' OR i.project_id = $2' : ''})
        ORDER BY lower(i.product_name), i.id`,
      [tenantId, ownerId],
    );
    if (rows.length === 0) return { lines: [], covered: new Set(), lineRates: new Map(), chosen: new Set(), rateLine: new Map() };

    const yearsOf = (row: OwnerLine) => [...new Set([...ownerYears, ...(row.linked ? yearKeys(row.shares) : [])])].sort((a, b) => a - b);
    const allYears = [...new Set(rows.flatMap(yearsOf))];
    const totals = await loadVersionTotals(SUMMARY_SCOPES.all, { fxRates: this.fxRates }, manager, tenantId, rows, allYears, { reporting: true });
    const key = SUMMARY_COLUMNS.find((column) => column.measure === measure)!.key;
    const categories = new Map<string, string>();
    if (natureAxisId) {
      const values: Array<{ item_id: string; category_id: string }> = await manager.query(
        `SELECT item_id::text AS item_id, category_id::text AS category_id FROM spend_item_analytics_values
          WHERE tenant_id = $1 AND axis_id = $2 AND item_id = ANY($3::uuid[])`,
        [tenantId, natureAxisId, rows.map((row) => row.id)],
      );
      for (const value of values) categories.set(value.item_id, value.category_id);
    }

    // The rows priced per day of the lines a project links, every year, priced in the reporting
    // currency as the line's amount is converted (no rate: the row is not counted).
    const coverable = (row: OwnerLine) => row.linked && family === 'project';
    const dayRates = await this.dayRates(manager, tenantId, rows.filter(coverable), measure);
    const lineRates = new Map<string, Map<number, number | null>>();
    const chosen = new Set<string>();
    const rateLine = new Map<string, string>();

    const covered = new Set<string>();
    const lines = rows.map((row): CostLine => {
      const shares = row.linked && row.shares && typeof row.shares === 'object' ? row.shares : {};
      const years = yearsOf(row).map((year) => {
        const version = totals.versionsByItemYear.get(row.id)?.get(year);
        const reporting = version ? totals.reporting.get(version.id) : undefined;
        // A version whose totals row is missing holds nothing: 0, as the Relations tab reads it.
        const lineAmount = !version ? null : reporting ? (reporting.cents ? Number(reporting.cents[key as keyof typeof reporting.cents]) / 100 : null) : 0;
        const fxMissing = !!version && !!reporting && !reporting.cents;
        return costLineYear(year, lineAmount, storedShare(shares[String(year)]), fxMissing);
      });
      const coveredIds = row.linked && Array.isArray(row.covered_user_ids) ? row.covered_user_ids.map(String) : [];
      for (const userId of coveredIds) covered.add(userId);
      // Only a project's link covers anyone (D9): a request has no time per person.
      const canCover = coverable(row);
      const byYear = dayRates.get(row.id) ?? new Map<number, CostDayRate[]>();
      const choices = canCover ? storedRateRows(row.covered_rate_rows) : {};
      for (const userId of coveredIds) {
        const choice = choices[userId];
        // One row per member and project (the write refuses a second one): a second is left out.
        if (!choice || rateLine.has(userId)) continue;
        chosen.add(userId);
        rateLine.set(userId, row.id);
        let rates = lineRates.get(userId);
        for (const [year, yearRows] of byYear) {
          const found = findRateRow(yearRows, choice);
          if (!found || rates?.has(year)) continue;
          if (!rates) lineRates.set(userId, (rates = new Map()));
          rates.set(year, found.daily_rate);
        }
      }
      const proposedYear = nearestYear(byYear.keys(), currentYear);
      return {
        id: row.id,
        item_number: row.item_number ?? null,
        nature: row.nature,
        product_name: row.product_name,
        supplier_name: row.supplier_name ?? null,
        source: row.linked ? 'link' : 'budget_file',
        category_id: categories.get(row.id) ?? null,
        years,
        ...(canCover
          ? {
            covered_user_ids: coveredIds,
            covered_rate_rows: Object.fromEntries(coveredIds.flatMap((userId) => (choices[userId] ? [[userId, choices[userId]]] : []))),
            day_rates: proposedYear == null ? [] : byYear.get(proposedYear)!,
          }
          : {}),
      };
    });
    return { lines, covered, lineRates, chosen, rateLine };
  }

  /**
   * The rows priced per day of each line, by fiscal year, on the column read (`readDayRows`, one
   * read), each price converted to the reporting currency as `loadVersionTotals` converts the line:
   * the rate of its version's set and year for the line's currency; null without one.
   */
  private async dayRates(manager: EntityManager, tenantId: string, lines: OwnerLine[], measure: string): Promise<Map<string, Map<number, CostDayRate[]>>> {
    const out = new Map<string, Map<number, CostDayRate[]>>();
    const read = await readDayRows(manager, tenantId, lines.map((line) => line.id), measure);
    if (read.size === 0) return out;
    const currencyOf = new Map(lines.map((line) => [line.id, String(line.currency || 'EUR').trim().toUpperCase()]));
    const lookups = [...read].flatMap(([itemId, years]) => [...years].map(([year, entry]) => ({
      key: '', rateSetId: entry.fx_rate_set_id ?? null, fiscalYear: year, sourceCurrency: currencyOf.get(itemId)!,
    })));
    const fx = await this.fxRates.resolveRates(tenantId, lookups, { manager });
    for (const [itemId, years] of read) {
      const priced = new Map<number, CostDayRate[]>();
      for (const [year, entry] of years) {
        const rate = fx.map.get(`${entry.fx_rate_set_id || 'live'}:${year}:${currencyOf.get(itemId)}`);
        // As the line's amount: a missing rate counts nothing (null); a test double that answers none converts at 1.
        const fxRate = rate?.source === 'missing' ? null : rate?.rate ?? 1;
        priced.set(year, entry.rows.map((row) => ({
          row_key: row.row_key, position: row.position, label: row.label, year,
          daily_rate: fxRate == null ? null : this.fxRates.convertValue(Number(row.unit_price), fxRate),
        })));
      }
      if (priced.size) out.set(itemId, priced);
    }
    return out;
  }

  /** The costs entered by hand; a value that is not of the cost nature dimension reads as unclassified. */
  private async readItems(family: CostFamily, manager: EntityManager, tenantId: string, ownerId: string, natureValues: Set<string>): Promise<CostItem[]> {
    const rows: Array<{ id: string; label: string; category_id: string | null; amounts: Record<string, unknown> }> = await manager.query(
      `SELECT id::text AS id, label, category_id::text AS category_id, amounts FROM portfolio_cost_items
        WHERE tenant_id = $1 AND ${COST_OWNERS[family].column} = $2 ORDER BY created_at ASC, lower(label) ASC, id ASC`,
      [tenantId, ownerId],
    );
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      category_id: row.category_id && natureValues.has(row.category_id) ? row.category_id : null,
      years: yearKeys(row.amounts).sort((a, b) => a - b).map((year) => ({ year, amount: roundAmount(Number(row.amounts[String(year)]) || 0) })),
    }));
  }
}
