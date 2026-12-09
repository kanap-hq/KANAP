import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { writeAuditLog, type AuditSourceOptions } from '../audit/audit.service';
import { displayName } from '../common/display-name';
import { withFullDataAccess } from '../data-access/full-data-access';
import { isLimitedTransaction } from '../data-access/line-write-checks';
import { BUDGET_NATURES, naturesAnd } from '../spend/budget-nature';
import {
  PortfolioCostsService,
  type CostAmount,
  type CostItem,
  type CostLine,
  type CostNatureGroup,
  type RecordCosts,
} from './portfolio-costs.service';
import { round2, type CostsReadOptions, type CostsView } from './portfolio-time-costs.service';
import { lockProject } from './project-budget-links.util';

/**
 * The budget of a project (D8, E3-11, E3-12): a photo of its costs, taken at its first move to In
 * progress, frozen by hand on a project already under way, or taken again by an administrator of
 * the costs. The latest photo is the budget; the variance is the cost at completion of today
 * against it, explained by causes.
 *
 * - The photo (`portfolio_project_cost_baselines`, added, never changed) keeps the whole
 *   calculation as amounts: the estimate of each person's time by contract type, each line with its
 *   share and the members it covers, each entered cost, by fiscal year. No rate and no day: a new
 *   rate moves the cost at completion, never the budget (E3-1). Its total is the sum of its detail.
 * - The photo reads every line, even when a person with limited data access moves the project: the
 *   calculation runs in the read-only window outside the limited role (`withFullDataAccess`), the
 *   row is written after it (E3-12). The detail names the lines by id in jsonb, without a key: the
 *   reading masks them, as the live costs do. The ids of the photo's lines are read again under the
 *   person's role; the lines they do not read, and a line deleted since, go on one row "n lines
 *   outside your access", with their amount, never a name nor a reference.
 * - A cause is a block of the calculation against itself in the photo: the time by contract type
 *   (by person from the detailed view), a line (named, or the row outside the reader's access), an
 *   entered cost; something that appeared or disappeared since. The causes add up to the variance
 *   and come by decreasing amount, in absolute value. The `reader` view names no person and no rate.
 * - A request has no budget. Taking a photo again changes neither the baseline dates nor the
 *   baseline effort of the project.
 * - A photo that could not count everything says so (P41): a line without an exchange rate, days
 *   without a daily cost (`incomplete`); the move to In progress is never refused for it.
 * - The photo keeps its currency. Once the reporting currency differs from it, the budget reads in
 *   its own currency and no variance is computed (P38).
 *
 * Audit rows `portfolio_project_cost_baselines`, `record_id` the project, `{ id, kind, total }`:
 * never the detail; closed to whoever lacks the costs right (`right-closed-labels.ts`).
 */

export const COST_BASELINES_TABLE = 'portfolio_project_cost_baselines';

/** `first`: the first move to In progress; `manual`: frozen by hand; `redone`: taken again. */
export type CostBaselineKind = 'first' | 'manual' | 'redone';

/** The statuses where a member of the costs freezes the budget, and an administrator takes it again (E3-11). */
export const BASELINE_GESTURE_STATUSES: ReadonlySet<string> = new Set(['in_progress', 'in_testing', 'on_hold']);

/** One person's time in the photo: the estimate of each fiscal year, as an amount. */
type StoredPerson = { user_id: string; covered?: true; years: CostAmount[] };
type StoredBlock = { employment_type_id: string | null; employment_type_name: string | null; people: StoredPerson[] };
type StoredLine = Omit<CostLine, 'supplier_name' | 'covered_rate_rows' | 'day_rates'>;

/** The stored detail of a photo (`detail`). */
export type CostBaselineDetail = {
  version: 1;
  /** The reporting currency of the moment: every amount is in it. */
  currency: string;
  /** The budget column the lines were read on. */
  budget_column: string;
  years: number[];
  time: StoredBlock[];
  lines: StoredLine[];
  items: CostItem[];
  /**
   * The estimated days counted 0 for want of a daily cost: a person without one (not covered by a
   * line), and the effort no one is allocated. Days, never a rate; absent from the first photos.
   */
  unrated_days?: number;
};

export type BaselinePerson = {
  user_id: string;
  /** Null once the person is deleted (`gone`). */
  first_name: string | null;
  last_name: string | null;
  /** The person was deleted since the photo: the photo keeps their amounts, as a trace. */
  gone?: true;
  covered?: true;
  /** Covered only by lines outside the reader's access, as the live costs say it. */
  covered_by_hidden?: true;
  years: CostAmount[];
};

export type BaselineBlock = {
  employment_type_id: string | null;
  employment_type_name: string | null;
  years: CostAmount[];
  /** `detailed` only. */
  people?: BaselinePerson[];
};

/** The photo as the reader may see it, masked as the live costs are. */
export type ProjectCostBaseline = {
  kind: CostBaselineKind;
  taken_at: string;
  /** The author's name; null once the person is gone. */
  taken_by: string | null;
  currency: string;
  budget_column: string;
  /** The budget: the photo's total, whole. */
  total: number;
  years: CostAmount[];
  blocks: BaselineBlock[];
  lines: StoredLine[];
  /**
   * The photo's lines outside the reader's access (deleted ones included): how many, their amounts,
   * and whether one of them lacked an exchange rate, as the live costs say it.
   */
  hidden_lines: { count: number; years: CostAmount[]; fx_missing: boolean } | null;
  items: CostItem[];
  natures: CostNatureGroup[];
};

type CauseChange = 'changed' | 'appeared' | 'disappeared';
type CauseFigures = { change: CauseChange; budget: number; at_completion: number; amount: number };

export type CostCause = CauseFigures & (
  | { kind: 'time'; employment_type_id: string | null; employment_type_name: string | null }
  | { kind: 'person'; user_id: string; first_name: string | null; last_name: string | null; gone?: true; employment_type_id: string | null }
  | { kind: 'line'; line_id: string; item_number: number | null; nature: string; product_name: string }
  | { kind: 'hidden_lines'; count: number }
  | { kind: 'item'; item_id: string; label: string }
);

export type CostVariance = {
  budget: number;
  at_completion: number;
  /** The cost at completion less the budget. */
  amount: number;
  /** The amount against the budget, in percent; null on a budget of 0. */
  pct: number | null;
  causes: CostCause[];
};

/**
 * Why a photo is incomplete (P41): a line counted 0 for want of an exchange rate, days counted 0 for
 * want of a daily cost. The same for every reader: no line nor person is named.
 */
export type BaselineIncomplete = { fx_missing: boolean; unrated_days: number };

export type ProjectBudget =
  | { state: 'not_frozen'; can_freeze: boolean }
  | {
    state: 'frozen';
    can_redo: boolean;
    /** Null when the photo counted everything. */
    incomplete: BaselineIncomplete | null;
    /**
     * The reporting currency is no longer the photo's (P38): the budget stays in its own currency,
     * and no variance is computed (`variance: null`).
     */
    currency_changed: boolean;
    baseline: ProjectCostBaseline;
    variance: CostVariance | null;
  };

export type ProjectCosts = RecordCosts & { budget: ProjectBudget };

/** What the person may do with the budget: the costs right, member and administrator. */
export type BaselineRights = { member: boolean; admin: boolean };

type BaselineRow = {
  id: string;
  kind: CostBaselineKind;
  taken_at: string;
  total: number;
  detail: CostBaselineDetail;
  first_name: string | null;
  last_name: string | null;
};

type WriteOpts = { manager: EntityManager; userId: string | null; audit?: AuditSourceOptions };

/**
 * The refusals of the gestures (409, `code` and `params`); their sentences are in `errors.json`,
 * English for now in the four locales.
 */
// E3c-1: locale
const BASELINE_EXISTS = { code: 'COST_BASELINE_EXISTS', message: 'The budget of this project is already frozen.' };
// E3c-1: locale
const BASELINE_MISSING = { code: 'COST_BASELINE_MISSING', message: 'This project has no frozen budget to take again.' };
// E3c-1: locale
const BASELINE_STATUS = { code: 'COST_BASELINE_STATUS', message: 'The budget is frozen on a project in progress, in testing or on hold only.' };
const refused = (refusal: { code: string; message: string }, params: Record<string, unknown> = {}) => new ConflictException({ ...refusal, params });

const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const value of values) total += value;
  return total;
};
const yearsSum = (years: ReadonlyArray<{ amount: number }>) => sum(years.map((entry) => entry.amount));

function addYears(map: Map<number, number>, years: ReadonlyArray<{ year: number; amount: number }>) {
  for (const entry of years) map.set(entry.year, (map.get(entry.year) ?? 0) + entry.amount);
}

const asAmounts = (map: Map<number, number>, years: readonly number[]): CostAmount[] => years.map((year) => ({ year, amount: map.get(year) ?? 0 }));

/** The photo's detail from the whole calculation: amounts only, every year of each element. */
export function baselineDetail(costs: RecordCosts): CostBaselineDetail {
  const typeNames = new Map(costs.employment_types.map((type) => [type.id, type.name]));
  return {
    version: 1,
    currency: costs.currency,
    budget_column: costs.budget_column.key,
    years: costs.years,
    time: costs.blocks.map((block) => ({
      employment_type_id: block.employment_type_id,
      employment_type_name: block.employment_type_id ? typeNames.get(block.employment_type_id) ?? null : null,
      people: (block.people ?? []).map((person) => ({
        user_id: person.user_id,
        ...(person.covered ? { covered: true as const } : {}),
        years: person.years.filter((entry) => entry.estimate !== 0).map((entry) => ({ year: entry.year, amount: entry.estimate })),
      })),
    })),
    // No rate in the photo: neither the rows of a line nor the row chosen for a member. A line keeps
    // what it counts in the estimate: its part less the members it covers valued on their own (R27).
    lines: costs.lines.map(({ supplier_name: _supplier, covered_rate_rows: _rows, day_rates: _rates, ...line }) => ({
      ...line,
      years: line.years.map(({ counted, ...entry }) => (counted ? { ...entry, amount: counted.estimate } : entry)),
    })),
    items: costs.items,
    unrated_days: unratedDays(costs),
  };
}

/** The estimated days without a daily cost: the persons without one (a covered person's are the line's), and no one's. */
function unratedDays(costs: RecordCosts): number {
  const people = costs.blocks.flatMap((block) => block.people ?? []).filter((person) => person.daily_rate == null && !person.covered);
  return round2(sum(people.flatMap((person) => person.years.map((entry) => entry.estimate_days)))
    + sum((costs.unassigned ?? []).map((entry) => entry.estimate_days)));
}

/** What the photo could not count (P41), whoever reads it; null when it counted everything. */
function incompleteOf(detail: CostBaselineDetail): BaselineIncomplete | null {
  const fxMissing = detail.lines.some((line) => line.years.some((entry) => entry.fx_missing));
  const unrated = detail.unrated_days ?? 0;
  return fxMissing || unrated > 0 ? { fx_missing: fxMissing, unrated_days: unrated } : null;
}

/** The sum of the detail: the photo's total. */
export function baselineTotal(detail: CostBaselineDetail): number {
  return sum(detail.time.flatMap((block) => block.people.map((person) => yearsSum(person.years))))
    + sum(detail.lines.map((line) => yearsSum(line.years)))
    + sum(detail.items.map((item) => yearsSum(item.years)));
}

@Injectable()
export class PortfolioCostBaselinesService {
  constructor(private readonly costs: PortfolioCostsService) {}

  /**
   * The photo taken at a move to In progress of a project without one (P42), by the two status
   * writes (`crud.update`, `status.addComment`), after the project is saved, in the same
   * transaction: a calculation that fails undoes the move. Nothing when a photo already exists.
   */
  async captureFirst(tenantId: string, projectId: string, opts: WriteOpts): Promise<boolean> {
    if (!(await lockProject(opts.manager, tenantId, projectId))) throw new NotFoundException('Project not found');
    if (await this.latestId(opts.manager, tenantId, projectId)) return false;
    await this.capture(tenantId, projectId, 'first', opts);
    return true;
  }

  /** Freezes the budget of a project under way without one (E3-11, `portfolio_costs:member`). */
  async freeze(tenantId: string, projectId: string, opts: WriteOpts) {
    await this.lockForGesture(opts.manager, tenantId, projectId);
    if (await this.latestId(opts.manager, tenantId, projectId)) {
      throw refused(BASELINE_EXISTS);
    }
    return this.capture(tenantId, projectId, 'manual', opts);
  }

  /** Takes the budget again (E3-11, `portfolio_costs:admin`): neither the baseline dates nor the effort move. */
  async redo(tenantId: string, projectId: string, opts: WriteOpts) {
    await this.lockForGesture(opts.manager, tenantId, projectId);
    if (!(await this.latestId(opts.manager, tenantId, projectId))) {
      throw refused(BASELINE_MISSING);
    }
    return this.capture(tenantId, projectId, 'redone', opts);
  }

  /** A project's costs (`PortfolioCostsService`) with its budget and the variance. */
  async projectCosts(tenantId: string, projectId: string, view: CostsView, opts: CostsReadOptions, rights: BaselineRights): Promise<ProjectCosts> {
    const { costs, hiddenLineIds } = await this.costs.projectCostsWithHiddenLines(tenantId, projectId, view, opts);
    const { manager } = opts;
    const gesture = BASELINE_GESTURE_STATUSES.has(await this.statusOf(manager, tenantId, projectId));
    const photo = await this.latest(manager, tenantId, projectId);
    if (!photo) return { ...costs, budget: { state: 'not_frozen', can_freeze: rights.member && gesture } };
    const baseline = await this.masked(manager, tenantId, photo, view, costs);
    // Two currencies are never compared: no variance once the reporting currency changed (P38).
    const currencyChanged = photo.detail.currency !== costs.currency;
    const variance = currencyChanged ? null : this.variance(photo.detail, baseline, costs, hiddenLineIds, view);
    return {
      ...costs,
      budget: {
        state: 'frozen',
        can_redo: rights.admin && gesture,
        incomplete: incompleteOf(photo.detail),
        currency_changed: currencyChanged,
        baseline: baseline.view,
        variance,
      },
    };
  }

  private async capture(tenantId: string, projectId: string, kind: CostBaselineKind, opts: WriteOpts) {
    const { manager } = opts;
    // Every line, whoever moves the project: read-only window outside a limited role (E3-12).
    const costs = await readEveryLine(manager, (full) => this.costs.wholeProjectCosts(tenantId, projectId, { manager: full }));
    const detail = baselineDetail(costs);
    const total = baselineTotal(detail);
    const [row]: Array<{ id: string; taken_at: string }> = await manager.query(
      `INSERT INTO ${COST_BASELINES_TABLE} (tenant_id, project_id, kind, created_by, total, detail)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING id::text AS id, created_at AS taken_at`,
      [tenantId, projectId, kind, opts.userId, total, JSON.stringify(detail)],
    );
    await writeAuditLog(manager, {
      table: COST_BASELINES_TABLE,
      recordId: projectId,
      action: 'create',
      before: null,
      after: { id: row.id, kind, total },
      userId: opts.userId,
      ...(opts.audit ?? {}),
    });
    return { kind, taken_at: row.taken_at, total };
  }

  /** Locks the project and refuses a gesture outside In progress, In testing and On hold. */
  private async lockForGesture(manager: EntityManager, tenantId: string, projectId: string): Promise<void> {
    if (!(await lockProject(manager, tenantId, projectId))) throw new NotFoundException('Project not found');
    const status = await this.statusOf(manager, tenantId, projectId);
    if (!BASELINE_GESTURE_STATUSES.has(status)) {
      throw refused(BASELINE_STATUS, { status });
    }
  }

  private async statusOf(manager: EntityManager, tenantId: string, projectId: string): Promise<string> {
    const [row] = await manager.query(`SELECT status FROM portfolio_projects WHERE tenant_id = $1 AND id = $2`, [tenantId, projectId]);
    if (!row) throw new NotFoundException('Project not found');
    return String(row.status);
  }

  private async latestId(manager: EntityManager, tenantId: string, projectId: string): Promise<string | null> {
    const [row] = await manager.query(
      `SELECT id::text AS id FROM ${COST_BASELINES_TABLE} WHERE tenant_id = $1 AND project_id = $2 LIMIT 1`,
      [tenantId, projectId],
    );
    return row?.id ?? null;
  }

  private async latest(manager: EntityManager, tenantId: string, projectId: string): Promise<BaselineRow | null> {
    const [row] = await manager.query(
      `SELECT b.id::text AS id, b.kind, b.created_at AS taken_at, b.total::float8 AS total, b.detail, u.first_name, u.last_name
         FROM ${COST_BASELINES_TABLE} b
         LEFT JOIN users u ON u.tenant_id = b.tenant_id AND u.id = b.created_by
        WHERE b.tenant_id = $1 AND b.project_id = $2
        ORDER BY b.created_at DESC, b.id DESC
        LIMIT 1`,
      [tenantId, projectId],
    );
    return row ?? null;
  }

  /**
   * The photo as the person may see it: the lines they read by name, the others on one row; the
   * persons, from the detailed view only, named as they are today.
   */
  private async masked(manager: EntityManager, tenantId: string, photo: BaselineRow, view: CostsView, live: RecordCosts) {
    const detail = photo.detail;
    const readable = await readableLines(manager, tenantId, detail.lines.map((line) => line.id));
    const named = detail.lines.filter((line) => !readable || readable.has(line.id));
    const outside = detail.lines.filter((line) => readable && !readable.has(line.id));
    const detailed = view === 'detailed';
    const names = detailed ? await personNames(manager, tenantId, detail.time.flatMap((block) => block.people.map((person) => person.user_id))) : new Map();
    // A person covered only by lines the reader does not read: said as the live costs say it.
    const coveredByNamed = new Set(named.flatMap((line) => line.covered_user_ids ?? []));

    const totals = new Map<number, number>();
    const blocks: BaselineBlock[] = detail.time.map((block) => {
      const byYear = new Map<number, number>();
      for (const person of block.people) addYears(byYear, person.years);
      addYears(totals, [...byYear].map(([year, amount]) => ({ year, amount })));
      return {
        employment_type_id: block.employment_type_id,
        employment_type_name: block.employment_type_name,
        years: asAmounts(byYear, detail.years),
        ...(detailed
          ? {
            people: block.people.map((person): BaselinePerson => ({
              user_id: person.user_id,
              ...nameOf(names, person.user_id),
              ...(person.covered ? { covered: true as const } : {}),
              ...(person.covered && !coveredByNamed.has(person.user_id) ? { covered_by_hidden: true as const } : {}),
              years: asAmounts(new Map(person.years.map((entry) => [entry.year, entry.amount])), detail.years),
            })),
          }
          : {}),
      };
    });
    // The lines and the entered costs apart, each by value of the cost nature dimension.
    const natures = { lines: new Map<string | null, Map<number, number>>(), items: new Map<string | null, Map<number, number>>() };
    const natureOf = (origin: 'lines' | 'items', id: string | null) => {
      let map = natures[origin].get(id);
      if (!map) natures[origin].set(id, (map = new Map()));
      return map;
    };
    for (const line of named) {
      addYears(totals, line.years);
      addYears(natureOf('lines', line.category_id), line.years);
    }
    const hiddenYears = new Map<number, number>();
    for (const line of outside) addYears(hiddenYears, line.years);
    addYears(totals, [...hiddenYears].map(([year, amount]) => ({ year, amount })));
    for (const item of detail.items) {
      addYears(totals, item.years);
      addYears(natureOf('items', item.category_id), item.years);
    }
    const order = new Map((live.nature_dimension?.values ?? []).map((value, index) => [value.id, index]));
    const rank = (id: string | null) => (id == null ? Number.MAX_SAFE_INTEGER : order.get(id) ?? Number.MAX_SAFE_INTEGER - 1);

    const masked: ProjectCostBaseline = {
      kind: photo.kind,
      taken_at: new Date(photo.taken_at).toISOString(),
      taken_by: displayName(photo, '') || null,
      currency: detail.currency,
      budget_column: detail.budget_column,
      total: Number(photo.total),
      years: asAmounts(totals, detail.years),
      blocks,
      // The members a line covers are persons: from the detailed view only.
      lines: named.map((line) => (detailed ? line : (({ covered_user_ids: _covered, ...rest }) => rest)(line))),
      hidden_lines: outside.length
        ? {
          count: outside.length,
          years: asAmounts(hiddenYears, detail.years),
          fx_missing: outside.some((line) => line.years.some((entry) => entry.fx_missing)),
        }
        : null,
      items: detail.items,
      natures: (['lines', 'items'] as const).flatMap((origin) => [...natures[origin].entries()]
        .sort(([a], [b]) => rank(a) - rank(b))
        .map(([categoryId, map]) => ({ origin, category_id: categoryId, years: asAmounts(map, detail.years) }))),
    };
    return { view: masked, outsideIds: outside.map((line) => line.id), names };
  }

  /**
   * The variance and its causes: each block of today's cost at completion against the same block in
   * the photo, the lines outside the reader's access on one cause, in both.
   */
  private variance(
    detail: CostBaselineDetail,
    baseline: { view: ProjectCostBaseline; outsideIds: string[]; names: Map<string, { first_name: string; last_name: string }> },
    live: RecordCosts,
    liveHiddenIds: string[],
    view: CostsView,
  ): CostVariance {
    type Entry = { identity: Record<string, unknown>; budget: number; at_completion: number; inBudget: boolean; inLive: boolean };
    const entries = new Map<string, Entry>();
    const entry = (key: string, identity: Record<string, unknown>) => {
      let found = entries.get(key);
      if (!found) entries.set(key, (found = { identity, budget: 0, at_completion: 0, inBudget: false, inLive: false }));
      return found;
    };
    const inBudget = (key: string, identity: Record<string, unknown>, amount: number) => {
      const found = entry(key, identity);
      found.budget += amount;
      found.inBudget = true;
    };
    const inLive = (key: string, identity: Record<string, unknown>, amount: number) => {
      const found = entry(key, identity);
      // Today's names win over the photo's.
      found.identity = { ...found.identity, ...identity };
      found.at_completion += amount;
      found.inLive = true;
    };

    const typeNames = new Map(live.employment_types.map((type) => [type.id, type.name]));
    if (view === 'detailed') {
      // By person: their contract type today, else the photo's.
      const photoOnly: string[] = [];
      for (const block of detail.time) {
        for (const person of block.people) {
          inBudget(`person:${person.user_id}`, { kind: 'person', user_id: person.user_id, employment_type_id: block.employment_type_id }, yearsSum(person.years));
          photoOnly.push(person.user_id);
        }
      }
      for (const block of live.blocks) {
        for (const person of block.people ?? []) {
          inLive(
            `person:${person.user_id}`,
            { kind: 'person', user_id: person.user_id, first_name: person.first_name, last_name: person.last_name, employment_type_id: block.employment_type_id },
            sum(person.years.map((year) => year.at_completion)),
          );
        }
      }
      for (const userId of photoOnly) {
        const found = entries.get(`person:${userId}`)!;
        if (found.identity.first_name === undefined) found.identity = { ...found.identity, ...nameOf(baseline.names, userId) };
      }
    } else {
      // By contract type: never a person (E3-3).
      for (const block of detail.time) {
        const key = `time:${block.employment_type_id ?? ''}`;
        inBudget(key, { kind: 'time', employment_type_id: block.employment_type_id, employment_type_name: block.employment_type_name }, sum(block.people.map((person) => yearsSum(person.years))));
      }
      for (const block of live.blocks) {
        const key = `time:${block.employment_type_id ?? ''}`;
        const name = block.employment_type_id ? typeNames.get(block.employment_type_id) ?? null : null;
        inLive(key, { kind: 'time', employment_type_id: block.employment_type_id, ...(name ? { employment_type_name: name } : {}) }, sum(block.years.map((year) => year.at_completion)));
      }
      for (const found of entries.values()) {
        if (found.identity.kind === 'time' && found.identity.employment_type_name === undefined) found.identity.employment_type_name = null;
      }
    }

    // Lines: by name where the reader reads them, the others on one cause.
    const lineIdentity = (line: Pick<CostLine, 'id' | 'item_number' | 'nature' | 'product_name'>) => ({
      kind: 'line', line_id: line.id, item_number: line.item_number, nature: line.nature, product_name: line.product_name,
    });
    for (const line of baseline.view.lines) inBudget(`line:${line.id}`, lineIdentity(line), yearsSum(line.years));
    // Today's line counts its part less the members it covers valued on their own (R27).
    const atCompletionOf = (years: ReadonlyArray<{ amount: number; counted?: { at_completion: number } }>) =>
      sum(years.map((entry) => entry.counted?.at_completion ?? entry.amount));
    for (const line of live.lines) inLive(`line:${line.id}`, lineIdentity(line), atCompletionOf(line.years));
    const outsidePhoto = new Set(baseline.outsideIds);
    // The larger of the two rows: a hidden line replaced by another stays one line (never "2").
    const hiddenCount = Math.max(outsidePhoto.size, liveHiddenIds.length);
    if (outsidePhoto.size > 0) inBudget('hidden', { kind: 'hidden_lines', count: hiddenCount }, yearsSum(baseline.view.hidden_lines?.years ?? []));
    if (live.hidden_lines) inLive('hidden', { kind: 'hidden_lines', count: hiddenCount }, atCompletionOf(live.hidden_lines.years));

    for (const item of detail.items) inBudget(`item:${item.id}`, { kind: 'item', item_id: item.id, label: item.label }, yearsSum(item.years));
    for (const item of live.items) inLive(`item:${item.id}`, { kind: 'item', item_id: item.id, label: item.label }, yearsSum(item.years));

    const causes = [...entries.entries()]
      .map(([key, found]) => ({ key, cause: {
        ...found.identity,
        change: (found.inBudget && found.inLive ? 'changed' : found.inLive ? 'appeared' : 'disappeared') as CauseChange,
        budget: found.budget,
        at_completion: found.at_completion,
        amount: found.at_completion - found.budget,
      } as CostCause }))
      .filter(({ cause }) => cause.amount !== 0)
      .sort((a, b) => Math.abs(b.cause.amount) - Math.abs(a.cause.amount) || a.key.localeCompare(b.key))
      .map(({ cause }) => cause);

    const budget = baseline.view.total;
    const atCompletion = sum(live.totals.map((year) => year.at_completion));
    const amount = atCompletion - budget;
    return { budget, at_completion: atCompletion, amount, pct: budget ? round2((amount / budget) * 100) : null, causes };
  }
}

/**
 * Runs `read` where every line is read: the read-only window outside a limited role, inside a
 * transaction; outside one, no session is limited (`data_access_apply` only acts in a transaction).
 */
function readEveryLine<T>(manager: EntityManager, read: (manager: EntityManager) => Promise<T>): Promise<T> {
  return manager.queryRunner?.isTransactionActive ? withFullDataAccess(manager, read) : read(manager);
}

/**
 * The photo's lines the person reads, read again under their role (E3-12); null: all of them (a
 * person with access to all data reads every line, a deleted one named by the photo). A line
 * deleted since is outside a limited person's access.
 */
async function readableLines(manager: EntityManager, tenantId: string, ids: string[]): Promise<Set<string> | null> {
  if (!(await isLimitedTransaction(manager))) return null;
  if (ids.length === 0) return new Set();
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT id::text AS id FROM spend_items WHERE tenant_id = $1 AND id = ANY($2::uuid[])${naturesAnd(null, BUDGET_NATURES)}`,
    [tenantId, ids],
  );
  return new Set(rows.map((row) => row.id));
}

/** A person of the photo named as today, or marked gone, without a name, once deleted. */
function nameOf(names: Map<string, { first_name: string; last_name: string }>, userId: string) {
  const name = names.get(userId);
  return name ? { first_name: name.first_name, last_name: name.last_name } : { first_name: null, last_name: null, gone: true as const };
}

/** The persons of the photo, named as they are today; a person gone has no row. */
async function personNames(manager: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, { first_name: string; last_name: string }>> {
  if (ids.length === 0) return new Map();
  const rows: Array<{ id: string; first_name: string | null; last_name: string | null }> = await manager.query(
    `SELECT id::text AS id, first_name, last_name FROM users WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, [...new Set(ids)]],
  );
  return new Map(rows.map((row) => [row.id, { first_name: row.first_name ?? '', last_name: row.last_name ?? '' }]));
}
