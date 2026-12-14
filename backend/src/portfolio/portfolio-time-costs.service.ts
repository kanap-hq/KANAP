import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { readReportingCurrency } from '../currency/currency-settings.service';
import { PortfolioCriteriaService } from './portfolio-criteria.service';
import { readEffortAllocations } from './services/portfolio-effort-allocations';
import { HOURS_PER_DAY } from './utils/time-units';
import { hasLevel } from '../common/relations/relations-access';
import { normalizeReportTimeZone } from '../common/report-period';
import { todayIn } from './services/portfolio-flow-report.service';
import { nearestYear } from './portfolio-cost-rate-rows';

/**
 * Who reads the costs. `reader` (`portfolio_costs:reader`) receives amounts by contract type and
 * the days left unvalued, never a person, a name or a rate. `detailed` (`portfolio_costs:contributor`
 * and above) receives each person with the rate applied and where it comes from.
 */
export type CostsView = 'reader' | 'detailed';

/** The view of the person reading: the detailed one from the level the Roles screen names "Detailed reader". */
export function costsViewOf(ctx: { isAdmin?: boolean; permissions?: Record<string, string> }): CostsView {
  return hasLevel(ctx, 'portfolio_costs', 'contributor') ? 'detailed' : 'reader';
}

/** The amounts of one fiscal year, in the reporting currency. */
export type CostFigures = { year: number; estimate: number; actual: number; at_completion: number };
/**
 * A person's year: the daily rate their time of that year is valued at and where it comes from
 * (`day_rate`, `day_rate_origin`: the row of a line on some years, their own or their contract
 * type's on the others; the person's `daily_rate` is one of them); `fx_missing` when their time was
 * valued at a row of a line without an exchange rate that year.
 */
export type CostPersonYear = CostFigures & CostDays & { day_rate: number | null; day_rate_origin: RateOrigin; fx_missing?: true };
/** The days of one fiscal year behind the amounts. */
export type CostDays = { year: number; estimate_days: number; actual_days: number; at_completion_days: number };

/**
 * Where a person's daily rate comes from (D1): the row of a budget line that covers them (`line`),
 * their contributor card, their contract type, or nowhere.
 */
export type RateOrigin = 'line' | 'contributor' | 'employment_type' | 'none';

export type CostPerson = {
  user_id: string;
  first_name: string;
  last_name: string;
  contributor_id: string | null;
  contributor_ref?: string;
  daily_rate: number | null;
  rate_origin: RateOrigin;
  /**
   * A budget line linked to the project covers the person (D9). A year they have a daily rate, they
   * are valued here as anyone and the line counts the rest of its part (R27); a year without one,
   * their estimate and cost at completion are the line's (0 here); their actual stays.
   */
  covered?: true;
  /**
   * The person is covered by lines the reader does not read only (data-scoped access): their time
   * stays out for everyone, and the reader learns where the cover comes from, never which line.
   */
  covered_by_hidden?: true;
  /**
   * The years the person has planned or logged work while the row of the line chosen for them is not found there
   * (renamed nor kept, deleted, a year without it): that time takes the next rate of the order.
   */
  rate_row_missing_years?: number[];
  years: CostPersonYear[];
};

/** A request's effort of one kind (IT or business), valued at the first built-in contract type's rate. */
export type CostEffortLine = {
  category: 'it' | 'business';
  days: number;
  /** Days × rate, rounded once (`roundAmount`); the block is their sum. */
  amount: number;
  daily_rate: number | null;
  rate_origin: 'employment_type' | 'none';
};

export type CostEmploymentType = { id: string; name: string; is_system: boolean };

export type CostBlock = {
  /** The contract type; null for the persons without a contributor card or without a type. */
  employment_type_id: string | null;
  years: CostFigures[];
  /** `detailed` only. */
  people?: CostPerson[];
  /** `detailed` only, on a request. */
  efforts?: CostEffortLine[];
};

export type TimeCosts = {
  view: CostsView;
  /** The reporting currency: every rate and amount is in it, never converted (P23). */
  currency: string;
  years: number[];
  /** The tenant's contract types, for their names (none of them carries a rate). */
  employment_types: CostEmploymentType[];
  blocks: CostBlock[];
  totals: CostFigures[];
  /** The days whose cost is not counted: a rate of zero, no rate, or no person. */
  unvalued: CostDays[];
  /** `detailed` only: the days that belong to no person (hours logged without one, effort no one is allocated). */
  unassigned?: CostDays[];
};

type YearMap = Map<number, number>;

/**
 * `timeZone`: the reader's (`?tz=`, as the time logged report takes it), which dates the hours logged
 * and today; UTC when absent or unknown. `today` (`YYYY-MM-DD`) replaces today for a spec.
 */
export type CostsReadOptions = {
  manager: EntityManager;
  timeZone?: string | null;
  today?: string;
  /** Years the answer covers besides those of the time (the years of the lines and of the entered costs). */
  years?: readonly number[];
  /**
   * The persons a budget line of the project covers (D9): a year without a daily rate, their time adds
   * nothing to the estimate nor to the cost at completion, which count the line instead; a year with
   * one, they are valued here (R27) and `coveredAmounts` says how much. Their actual stays.
   */
  covered?: ReadonlySet<string>;
  /**
   * The daily rate of each covered person's chosen row, by fiscal year, in the reporting currency
   * (`PortfolioCostsService`): it values their time of that year before their own rate (D1).
   */
  lineRates?: ReadonlyMap<string, ReadonlyMap<number, number | null>>;
  /** The covered persons who have a row chosen, found or not. */
  chosen?: ReadonlySet<string>;
  /**
   * Filled here: the estimate and cost at completion of each covered person on each year they are
   * valued on their own (a daily rate above 0), which the costs service takes off the line that
   * covers them (R27). Never in the answer.
   */
  coveredAmounts?: Map<string, Map<number, { estimate: number; at_completion: number }>>;
  /**
   * The reader may save the dialog of a project's link (`portfolio_costs:member`, the right of its
   * write, E3b): the lines carry their rows priced per day and the rows chosen (absent: not).
   */
  writesCosts?: boolean;
  /** The reader has `budget:reader`: the lines carry their supplier (the costs service; absent: not). */
  readsBudget?: boolean;
  readsContributors?: boolean;
};

type PersonWork = {
  estimate: YearMap;
  actual: YearMap;
  remaining: YearMap;
};

type PersonRateRow = {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  contributor_id: string | null;
  contributor_number: number | null;
  employment_type_id: string | null;
  own_rate: string | null;
  type_rate: string | null;
};

const DAY_MS = 86_400_000;

/** A `YYYY-MM-DD` date as a UTC day number. */
function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date.slice(0, 10)}T00:00:00.000Z`) / DAY_MS);
}

function yearOfDay(day: number): number {
  return new Date(day * DAY_MS).getUTCFullYear();
}

/**
 * Spreads days that carry no date over the fiscal years, in equal parts per calendar day (P21; a
 * fiscal year is a calendar year).
 *
 * - The estimate (`what = 'estimate'`) spreads over the planned dates, from the planned start to the
 *   planned end, whatever the day: it moves only when the dates or the effort change.
 * - The remaining work (`what = 'remaining'`) spreads from the later of today and the planned start to
 *   the planned end: it is work to come.
 *
 * Without both planned dates, or with an end before the start, the estimate follows the remaining
 * work's rule. There, with no planned end the window is its first day; an end before that day leaves
 * everything on it too: no dates at all means the current year.
 */
export function spreadOverYears(
  days: number,
  window: { today: string; start: string | null; end: string | null },
  what: 'estimate' | 'remaining',
): YearMap {
  const out: YearMap = new Map();
  if (!days) return out;
  const today = dayNumber(window.today);
  const start = window.start ? dayNumber(window.start) : null;
  const end = window.end ? dayNumber(window.end) : null;
  const planned = what === 'estimate' && start != null && end != null && end >= start;
  const from = planned ? start! : Math.max(today, start ?? today);
  const to = planned ? end! : Math.max(from, end ?? from);
  const total = to - from + 1;
  for (let year = yearOfDay(from); year <= yearOfDay(to); year += 1) {
    const first = Math.max(from, Math.floor(Date.UTC(year, 0, 1) / DAY_MS));
    const last = Math.min(to, Math.floor(Date.UTC(year, 11, 31) / DAY_MS));
    out.set(year, (days * (last - first + 1)) / total);
  }
  return out;
}

const add = (map: YearMap, year: number, value: number) => map.set(year, (map.get(year) ?? 0) + value);
const total = (map: YearMap) => [...map.values()].reduce((sum, value) => sum + value, 0);

/**
 * The days left to do of a person (P45, R29), over all years: what their logged days `actual` have
 * not used of their estimated days `estimate`. The logged time uses up the estimate first; the
 * expected landing (logged + left) is the larger of the estimate and the actual. The project's
 * progress plays no part.
 */
export function remainingDays(estimate: number, actual: number): number {
  return Math.max(0, estimate - actual);
}
const at = (map: YearMap, year: number) => map.get(year) ?? 0;
export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
/**
 * An amount in whole units of the currency, rounded once (half up), on a person's figure of a year or
 * a request's IT or business line: blocks and totals are sums of these, so the lines a screen shows
 * add up to the total it shows. Whole units, as the Costs tab shows them: the days behind an amount
 * are an estimate or a share of a day, so its cents say nothing.
 */
export const roundAmount = (value: number) => Math.round(Number(value.toFixed(6)));

function rateOf(row: PersonRateRow | undefined): { rate: number | null; origin: RateOrigin } {
  // A rate counts only for a person with a contributor card: their own first, zero included (D1).
  if (!row?.contributor_id) return { rate: null, origin: 'none' };
  if (row.own_rate != null) return { rate: Number(row.own_rate), origin: 'contributor' };
  if (row.type_rate != null) return { rate: Number(row.type_rate), origin: 'employment_type' };
  return { rate: null, origin: 'none' };
}

/**
 * The cost of the time of a project or a request (D1, D8, P20 to P23), recomputed at each read:
 * nothing is stored. Three figures per fiscal year:
 *
 * - estimate: the estimated effort, shared among the people as the Effort tab shares it
 *   (`readEffortAllocations`), times each person's rate;
 * - actual: the hours logged on the project and on its tasks, as days (`HOURS_PER_DAY`), times the
 *   rate of whoever logged them; hours without a person are not valued;
 * - expected landing (`at_completion`): the actual, plus the remaining work times the rate. The
 *   logged time uses up the estimate first (P45, R29, `remainingDays`), per person over all years,
 *   whatever the project's progress; the time logged beyond a person's estimate (and all the time of
 *   someone without a share) uses up the effort no one is allocated first.
 *
 * The rates are read here, for the people concerned only, and leave this service only in the
 * `detailed` view. Reads run on the request's manager (its data scope applies) and name the tenant.
 * Nothing in `src/ai` imports this service (`portfolio-time-costs.spec.ts`).
 */
@Injectable()
export class PortfolioTimeCostsService {
  // No service of the projects here: their status writes freeze the budget through this calculation
  // (`portfolio-cost-baselines.service.ts`), and the Effort tab's shares are read from a file of
  // their own (`readEffortAllocations`).
  constructor(private readonly criteria: PortfolioCriteriaService) {}

  async projectCosts(
    tenantId: string,
    projectId: string,
    view: CostsView,
    opts: CostsReadOptions,
  ): Promise<TimeCosts> {
    const { manager } = opts;
    const timeZone = normalizeReportTimeZone(opts.timeZone);
    const today = opts.today ?? todayIn(timeZone);
    const [project] = await manager.query(
      `SELECT estimated_effort_it, estimated_effort_business,
              planned_start::text AS planned_start, planned_end::text AS planned_end
         FROM portfolio_projects WHERE tenant_id = $1 AND id = $2`,
      [tenantId, projectId],
    );
    if (!project) throw new NotFoundException('Project not found');

    const window = { today, start: project.planned_start ?? null, end: project.planned_end ?? null };
    const work = new Map<string, PersonWork>();
    const unassigned: PersonWork = { estimate: new Map(), actual: new Map(), remaining: new Map() };
    const workOf = (userId: string | null) => {
      if (!userId) return unassigned;
      let entry = work.get(userId);
      if (!entry) work.set(userId, (entry = { estimate: new Map(), actual: new Map(), remaining: new Map() }));
      return entry;
    };

    // The estimate, shared as the Effort tab shares it; what no one is allocated belongs to no one.
    for (const kind of ['it', 'business'] as const) {
      const estimated = Number(kind === 'it' ? project.estimated_effort_it : project.estimated_effort_business) || 0;
      if (estimated <= 0) continue;
      const allocation = await readEffortAllocations(manager, projectId, kind);
      let allocated = 0;
      for (const row of allocation.allocations as Array<{ user_id: string; allocation_pct: number | string; allocation_days?: number }>) {
        const pct = Number(row.allocation_pct) || 0;
        if (pct <= 0 && !row.allocation_days) continue;
        allocated += pct;
        this.addEstimate(workOf(String(row.user_id)), row.allocation_days ?? (estimated * pct) / 100, window);
      }
      if (allocated < 100) this.addEstimate(unassigned, (estimated * (100 - allocated)) / 100, window);
    }

    // The hours logged on the project and on its tasks, by person and year: the year of the day in the
    // reader's time zone, as the time logged report counts it.
    const hours: Array<{ user_id: string | null; year: number; hours: number }> = await manager.query(
      `SELECT user_id::text AS user_id, EXTRACT(YEAR FROM logged_at AT TIME ZONE $3)::int AS year, SUM(hours)::float8 AS hours
         FROM portfolio_project_time_entries
        WHERE tenant_id = $1 AND project_id = $2
        GROUP BY 1, 2
       UNION ALL
       SELECT tte.user_id::text, EXTRACT(YEAR FROM tte.logged_at AT TIME ZONE $3)::int, SUM(tte.hours)::float8
         FROM task_time_entries tte
         JOIN tasks t ON t.id = tte.task_id AND t.tenant_id = tte.tenant_id
        WHERE tte.tenant_id = $1 AND t.related_object_type = 'project' AND t.related_object_id = $2
        GROUP BY 1, 2`,
      [tenantId, projectId, timeZone],
    );
    for (const row of hours) add(workOf(row.user_id).actual, Number(row.year), Number(row.hours) / HOURS_PER_DAY);

    // The remaining work, spread from today to the planned end (P45): each person's logged time uses
    // up their estimate first; what goes beyond it uses up the effort no one is allocated.
    let beyond = 0;
    for (const entry of work.values()) {
      const estimate = total(entry.estimate);
      const actual = total(entry.actual);
      beyond += Math.max(0, actual - estimate);
      this.addRemaining(entry, remainingDays(estimate, actual), window);
    }
    this.addRemaining(unassigned, remainingDays(total(unassigned.estimate), total(unassigned.actual) + beyond), window);

    const rates = await this.personRates(manager, tenantId, [...work.keys()]);
    return this.assemble(manager, tenantId, view, today, work, unassigned, rates, {
      years: opts.years ?? [],
      covered: opts.covered ?? new Set(),
      lineRates: opts.lineRates ?? new Map(),
      readsContributors: opts.readsContributors === true,
      chosen: opts.chosen ?? new Set(),
      coveredAmounts: opts.coveredAmounts ?? new Map(),
    });
  }

  /**
   * A request's estimate: its effort from the evaluation (`calculateEffortFromCriteria`) times the rate
   * of the first built-in active contract type ("Internal" unless renamed), on the current fiscal year.
   * Nothing when no time estimation is chosen.
   */
  async requestCosts(
    tenantId: string,
    requestId: string,
    view: CostsView,
    opts: CostsReadOptions,
  ): Promise<TimeCosts> {
    const { manager } = opts;
    const today = opts.today ?? todayIn(normalizeReportTimeZone(opts.timeZone));
    const year = Number(today.slice(0, 4));
    const years = [...new Set([year, ...(opts.years ?? [])])].sort((a, b) => a - b);
    const [request] = await manager.query(
      `SELECT criteria_values FROM portfolio_requests WHERE tenant_id = $1 AND id = $2`,
      [tenantId, requestId],
    );
    if (!request) throw new NotFoundException('Request not found');
    const effort = await this.criteria.calculateEffortFromCriteria(request.criteria_values || {}, tenantId, { manager });
    const [type] = await manager.query(
      `SELECT et.id::text AS id, r.daily_rate
         FROM portfolio_employment_types et
         LEFT JOIN portfolio_cost_rates r ON r.tenant_id = et.tenant_id AND r.employment_type_id = et.id
        WHERE et.tenant_id = $1 AND et.is_system = true AND et.is_active = true
        ORDER BY et.display_order ASC, et.created_at ASC, et.id ASC LIMIT 1`,
      [tenantId],
    );
    const rate = type?.daily_rate != null ? Number(type.daily_rate) : null;
    const efforts: CostEffortLine[] = [];
    for (const category of ['it', 'business'] as const) {
      const days = Number(category === 'it' ? effort.estimated_effort_it : effort.estimated_effort_business);
      if (!Number.isFinite(days) || days <= 0) continue;
      efforts.push({ category, days, amount: roundAmount(days * (rate ?? 0)), daily_rate: rate, rate_origin: rate == null ? 'none' : 'employment_type' });
    }
    const days = efforts.reduce((sum, line) => sum + line.days, 0);
    const amount = efforts.reduce((sum, line) => sum + line.amount, 0);
    const valued = rate != null && rate > 0;
    // The effort sits on the current year; the other years the answer covers hold nothing of it.
    const figures = (estimate: number): CostFigures[] => years.map((y) => ({ year: y, estimate: y === year ? estimate : 0, actual: 0, at_completion: 0 }));
    const blocks: CostBlock[] = efforts.length
      ? [{ employment_type_id: type?.id ?? null, years: figures(amount), ...(view === 'detailed' ? { efforts } : {}) }]
      : [];
    return {
      view,
      currency: await readReportingCurrency(manager, tenantId),
      years,
      employment_types: await this.employmentTypes(manager, tenantId),
      blocks,
      totals: figures(amount),
      unvalued: years.map((y) => ({ year: y, estimate_days: y === year ? round2(valued ? 0 : days) : 0, actual_days: 0, at_completion_days: 0 })),
    };
  }

  private addEstimate(target: PersonWork, days: number, window: { today: string; start: string | null; end: string | null }) {
    for (const [year, value] of spreadOverYears(days, window, 'estimate')) add(target.estimate, year, value);
  }

  private addRemaining(target: PersonWork, days: number, window: { today: string; start: string | null; end: string | null }) {
    for (const [year, value] of spreadOverYears(days, window, 'remaining')) add(target.remaining, year, value);
  }

  /**
   * The rate of each person, read for the costs only: never returned as such. A rate counts only
   * with a contributor card (a person's rate row without one values nothing).
   */
  private async personRates(manager: EntityManager, tenantId: string, userIds: string[]): Promise<Map<string, PersonRateRow>> {
    if (!userIds.length) return new Map();
    const rows: PersonRateRow[] = await manager.query(
      `SELECT u.id::text AS user_id, u.first_name, u.last_name,
              tmc.id::text AS contributor_id, tmc.item_number AS contributor_number, tmc.employment_type_id::text AS employment_type_id,
              own.daily_rate AS own_rate, tr.daily_rate AS type_rate
         FROM users u
         LEFT JOIN portfolio_team_member_configs tmc ON tmc.tenant_id = $1 AND tmc.user_id = u.id
         LEFT JOIN portfolio_cost_rates own ON own.tenant_id = $1 AND own.user_id = tmc.user_id
         LEFT JOIN portfolio_cost_rates tr ON tr.tenant_id = $1 AND tr.employment_type_id = tmc.employment_type_id
        WHERE u.tenant_id = $1 AND u.id = ANY($2::uuid[])`,
      [tenantId, userIds],
    );
    return new Map(rows.map((row) => [row.user_id, row]));
  }

  private employmentTypes(manager: EntityManager, tenantId: string): Promise<CostEmploymentType[]> {
    return manager.query(
      `SELECT id::text AS id, name, is_system FROM portfolio_employment_types
        WHERE tenant_id = $1 ORDER BY display_order ASC, name ASC`,
      [tenantId],
    );
  }

  private async assemble(
    manager: EntityManager,
    tenantId: string,
    view: CostsView,
    today: string,
    work: Map<string, PersonWork>,
    unassigned: PersonWork,
    rates: Map<string, PersonRateRow>,
    extra: {
      years: readonly number[];
      covered: ReadonlySet<string>;
      lineRates: ReadonlyMap<string, ReadonlyMap<number, number | null>>;
      readsContributors: boolean;
      chosen: ReadonlySet<string>;
      coveredAmounts: Map<string, Map<number, { estimate: number; at_completion: number }>>;
    },
  ): Promise<TimeCosts> {
    const yearSet = new Set<number>([Number(today.slice(0, 4)), ...extra.years]);
    for (const entry of [...work.values(), unassigned]) {
      for (const map of [entry.estimate, entry.actual, entry.remaining]) for (const year of map.keys()) yearSet.add(year);
    }
    const years = [...yearSet].sort((a, b) => a - b);

    const blocks = new Map<string | null, { amounts: YearMap[]; people: CostPerson[] }>();
    const totals = [new Map(), new Map(), new Map()] as YearMap[];
    const unvalued = [new Map(), new Map(), new Map()] as YearMap[];

    const daysOf = (entry: PersonWork, year: number) => {
      const estimate = at(entry.estimate, year);
      const actual = at(entry.actual, year);
      return [estimate, actual, actual + at(entry.remaining, year)];
    };

    const currentYear = Number(today.slice(0, 4));
    for (const [userId, entry] of work) {
      const row = rates.get(userId);
      const own = rateOf(row);
      // The row chosen on a line that covers the person, on each year it is found; else their own.
      // A row found without an exchange rate values nothing (null): no fall back to the person's own.
      const byLine = extra.lineRates.get(userId);
      const rateIn = (year: number) => (byLine?.has(year) ? byLine.get(year) ?? null : own.rate);
      // The rate shown: the row's of the current year, else of the nearest year it is found with a rate.
      const priced = [...(byLine ?? [])].flatMap(([year, value]) => (value == null ? [] : [year]));
      const shownYear = priced.length ? nearestYear(priced, currentYear) : null;
      const rate = shownYear != null ? byLine!.get(shownYear)! : byLine?.size ? null : own.rate;
      const origin: RateOrigin = byLine?.size ? 'line' : own.origin;
      const missing: number[] = [];
      const covered = extra.covered.has(userId);
      const typeId = row?.contributor_id ? row.employment_type_id ?? null : null;
      let block = blocks.get(typeId);
      if (!block) blocks.set(typeId, (block = { amounts: [new Map(), new Map(), new Map()], people: [] }));
      const personYears: CostPersonYear[] = [];
      for (const year of years) {
        const days = daysOf(entry, year);
        const yearRate = rateIn(year);
        if (extra.chosen.has(userId) && days.some(day => day > 0) && !byLine?.has(year)) missing.push(year);
        // Each amount of the person rounded once; the block and the totals add these. A covered person
        // with a daily rate that year is valued as any other, and the line gives up as much (R27);
        // without one, their estimate and cost at completion are the line's (D9): nothing here, nor unvalued.
        const byTheLine = covered && !yearRate;
        const amounts = days.map((value, index) => (byTheLine && index !== 1 ? 0 : roundAmount(value * (yearRate ?? 0))));
        amounts.forEach((value, index) => {
          add(block!.amounts[index], year, value);
          add(totals[index], year, value);
        });
        if (!yearRate) days.forEach((value, index) => { if (!byTheLine || index === 1) add(unvalued[index], year, value); });
        if (covered && yearRate) {
          let valued = extra.coveredAmounts.get(userId);
          if (!valued) extra.coveredAmounts.set(userId, (valued = new Map()));
          valued.set(year, { estimate: amounts[0], at_completion: amounts[2] });
        }
        personYears.push({
          year,
          estimate: amounts[0],
          actual: amounts[1],
          at_completion: amounts[2],
          estimate_days: round2(days[0]),
          actual_days: round2(days[1]),
          at_completion_days: round2(days[2]),
          day_rate: yearRate,
          day_rate_origin: byLine?.has(year) ? 'line' : yearRate == null ? 'none' : own.origin,
          ...(byLine?.has(year) && yearRate == null && days[1] > 0 ? { fx_missing: true as const } : {}),
        });
      }
      block.people.push({
        user_id: userId,
        first_name: row?.first_name ?? '',
        last_name: row?.last_name ?? '',
        contributor_id: row?.contributor_id ?? null,
        ...(extra.readsContributors && row?.contributor_number ? { contributor_ref: `MEM-${row.contributor_number}` } : {}),
        daily_rate: rate,
        rate_origin: origin,
        ...(covered ? { covered: true as const } : {}),
        ...(missing.length ? { rate_row_missing_years: missing } : {}),
        years: personYears,
      });
    }
    for (const year of years) daysOf(unassigned, year).forEach((value, index) => add(unvalued[index], year, value));

    const figures = (maps: YearMap[]): CostFigures[] => years.map((year) => ({
      year,
      // Sums of whole amounts: exact.
      estimate: at(maps[0], year),
      actual: at(maps[1], year),
      at_completion: at(maps[2], year),
    }));
    const days = (maps: YearMap[]): CostDays[] => years.map((year) => ({
      year,
      estimate_days: round2(at(maps[0], year)),
      actual_days: round2(at(maps[1], year)),
      at_completion_days: round2(at(maps[2], year)),
    }));

    const types = await this.employmentTypes(manager, tenantId);
    const order = new Map(types.map((type, index) => [type.id, index]));
    const rank = (id: string | null) => (id == null ? types.length : order.get(id) ?? types.length);
    const fullName = (person: CostPerson) => `${person.first_name} ${person.last_name}`.trim();
    const answer: TimeCosts = {
      view,
      currency: await readReportingCurrency(manager, tenantId),
      years,
      employment_types: types,
      blocks: [...blocks.entries()]
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([typeId, block]) => ({
          employment_type_id: typeId,
          years: figures(block.amounts),
          // The persons, their names and their rates leave only in the detailed view.
          ...(view === 'detailed' ? { people: block.people.sort((a, b) => fullName(a).localeCompare(fullName(b))) } : {}),
        })),
      totals: figures(totals),
      unvalued: days(unvalued),
    };
    if (view === 'detailed') {
      const atCompletion: YearMap = new Map(years.map((year) => [year, daysOf(unassigned, year)[2]]));
      answer.unassigned = days([unassigned.estimate, unassigned.actual, atCompletion]);
    }
    return answer;
  }
}
