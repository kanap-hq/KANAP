import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  BULK_MAX_ROWS,
  BULK_REFUSAL_NOT_FOUND,
  BulkEditField,
  BulkEditList,
  BulkEditOptions,
  BulkEditResult,
  BulkSelection,
  BulkToCheck,
  bulkTooMany,
  parseBulkChanges,
  parseBulkConfirmation,
  parseBulkSelection,
  runBulkEdit,
} from '../common/bulk-edit/bulk-edit';
import { DataAccessLimitedException, type DataAccessReason } from '../data-access/line-write-checks';
import { loadAnalyticsAxes } from '../analytics/analytics-axes.util';
import { BUDGET_NATURES, naturesAnd, type BudgetNature } from './budget-nature';
import { lockBudgetLinesOfBothNatures, lockTenantBudgetOperations } from './budget-locks';
import { summaryTenantId } from './spend-summary.builder';
import {
  ANALYTICS_VALUE_NOT_FOUND,
  notApplicableDimensionMessage,
  notApplicableValueMessage,
  requiredDimensionMessage,
} from './item-analytics.util';
import { ACCOUNT_CHART_REFUSAL, accountNatureRefusal, RUN_BUILD_VALUES } from './item-write.util';
import { loadLinkedValuesCatalog, type LinkedValuesCatalog } from '../analytics/linked-values';
import { planLinkedFill, type LinkedFillOptions } from './item-linked-fill';

/**
 * "Change the selection" of the budget lines list (lot F1 of 26.11.8): one change on many lines of
 * both natures, through the update of one line (`BudgetLinesService.updateLine`, the PATCH's), so
 * every rule of that update holds for each line: the data access of a limited person, the chart of
 * accounts of the paying company, the type of an account, a dimension or a value, a required
 * dimension, the cost center rules, the line's row lock, its audit row (its history) and the search
 * index its triggers maintain. The contract is the common one (`common/bulk-edit/bulk-edit.ts`).
 * Like the other bulk budget operations, it takes the tenant's budget-operations lock first
 * (`lockTenantBudgetOperations`), its count as its write: while a column copy, an import or another
 * change in bulk runs, it is refused at once (409 `operation_running`).
 *
 * The fields (rules of Fried, P10): cost center, account, paying company, supplier, IT owner,
 * business owner, run or build, dimension values. No amount. The paying company and the account
 * cannot be emptied (the line's screen requires both); the others can. A dimension may be emptied
 * in the body; a line holding a value on a dimension required for its type refuses it.
 *
 * Linked fields (lot B3 of 26.12.2): a dimension value set on a line fills its empty linked fields, as
 * the update of one line does (`item-linked-fill.ts`); the answer counts, per check (`run_build`, the
 * linked dimension values), the lines changed whose linked fields hold another value than the one the
 * new value expects (`linked_values`). With `update_linked_values: true` the write replaces those
 * values too. The linked values of the change's values are read once for all the lines.
 *
 * A refused line is counted under a stable code (`BUDGET_LINE_BULK_REFUSALS`) and left as it is.
 * A chosen line the person cannot read and a line that is gone are both `not_found`: the count says
 * nothing of the lines outside the person's access. An error that is not a refusal of the line (a
 * value that names nothing, a disabled cost center or value) fails the whole request with the
 * update's own 400.
 */

export const BUDGET_LINE_BULK_FIELDS: readonly BulkEditField[] = [
  { name: 'cost_center_id', value: 'id', optional: true },
  { name: 'account_id', value: 'id', optional: false },
  { name: 'paying_company_id', value: 'id', optional: false },
  { name: 'supplier_id', value: 'id', optional: true },
  { name: 'owner_it_id', value: 'id', optional: true },
  { name: 'owner_business_id', value: 'id', optional: true },
  { name: 'run_build', value: 'enum', values: RUN_BUILD_VALUES, optional: true },
  // { [dimension id]: value id | null }, the body of the line's update.
  { name: 'analytics_values', value: 'id_map', optional: true },
];

/** The columns of `spend_items` the plain fields write, as the update of one line names them. */
const COLUMNS = BUDGET_LINE_BULK_FIELDS.filter((field) => field.value !== 'id_map').map((field) => field.name);

/** The codes of a refused line, which the screen and Kad word. */
export const BUDGET_LINE_BULK_REFUSALS = [
  BULK_REFUSAL_NOT_FOUND,
  'read_only',
  'placement',
  'leaves_access',
  'account_chart',
  'account_nature',
  'dimension_required',
  'dimension_not_applicable',
  'value_not_applicable',
  'value_not_found',
] as const;
export type BudgetLineBulkRefusal = (typeof BUDGET_LINE_BULK_REFUSALS)[number];

const DATA_ACCESS_REFUSALS: Partial<Record<DataAccessReason, BudgetLineBulkRefusal>> = {
  outside: 'read_only',
  readOnlyLine: 'read_only',
  placement: 'placement',
  leavesAccess: 'leaves_access',
};

/**
 * The refusal code of an error of the update of one line that the person's data access raises, or
 * that finds the line gone or hidden (`not_found`); null for any other error. Shared with the
 * alignment on linked values (`budget-line-linked-align.ts`).
 */
export function lineAccessRefusal(error: unknown): BudgetLineBulkRefusal | null {
  if (error instanceof DataAccessLimitedException) {
    const reason = (error.getResponse() as { reason?: DataAccessReason }).reason;
    return (reason && DATA_ACCESS_REFUSALS[reason]) || null;
  }
  // The line's lock found nothing: gone since it was reached, or hidden from the person.
  if (error instanceof NotFoundException) return BULK_REFUSAL_NOT_FOUND;
  return null;
}

/**
 * A line as the change reaches it: its columns and its dimension values before the change
 * (`changed_rows`, Kad's card), its number and its name (the alignment's preview).
 */
export type BudgetLineBulkRow = {
  id: string;
  nature: BudgetNature;
  item_number: number;
  title: string;
  values: Record<string, string | null>;
  dimensions: Map<string, string>;
};

/**
 * The lines a selection reaches, as every change in bulk of budget lines reads them (`reach` of the
 * common contract): the chosen ones, or those of the list's filters under the person's access less
 * the unticked ones (at most `BULK_MAX_ROWS`); locked in id order, the lock order of the budget
 * writers, before their values are read (a line the person only reads is not locked, and its update
 * refuses it); without the lines created after `asOf`. `axisIds`: the dimensions whose values are
 * read, every one when null.
 */
export async function reachBudgetLines(
  manager: EntityManager,
  tenantId: string,
  listIds: BudgetLineBulkDeps['listIds'],
  chosen: BulkSelection,
  asOf: string | null,
  axisIds: readonly string[] | null,
): Promise<BudgetLineBulkRow[]> {
  let ids = chosen.ids;
  if (chosen.all) {
    const excluded = new Set(chosen.excluded);
    ids = (await listIds(chosen.filters)).ids.filter((id) => !excluded.has(id.toLowerCase()));
    // Neither locked nor read past the cap.
    if (ids.length > BULK_MAX_ROWS) throw bulkTooMany(ids.length);
  }
  if (ids.length === 0) return [];
  await lockBudgetLinesOfBothNatures(manager, tenantId, ids);
  const params: unknown[] = [tenantId, ids];
  let created = '';
  if (asOf) {
    params.push(asOf);
    created = ` AND i.created_at <= $${params.length}::timestamptz`;
  }
  const rows: Array<Record<string, string | null> & { id: string; nature: BudgetNature; item_number: number; title: string | null }> = await manager.query(
    `SELECT i.id::text AS id, i.nature, i.item_number, i.product_name AS title, ${COLUMNS.map((column) => `i.${column}::text AS ${column}`).join(', ')}
       FROM spend_items i
      WHERE i.tenant_id = $1${naturesAnd('i', BUDGET_NATURES)} AND i.id = ANY($2::uuid[])${created}
      ORDER BY i.id`,
    params,
  );
  const held = new Map<string, Map<string, string>>();
  if ((axisIds === null || axisIds.length > 0) && rows.length > 0) {
    const values: Array<{ item_id: string; axis_id: string; category_id: string }> = await manager.query(
      `SELECT item_id::text AS item_id, axis_id::text AS axis_id, category_id::text AS category_id
         FROM spend_item_analytics_values
        WHERE tenant_id = $1 AND item_id = ANY($2::uuid[]) AND ($3::uuid[] IS NULL OR axis_id = ANY($3::uuid[]))`,
      [tenantId, rows.map((row) => row.id), axisIds],
    );
    for (const value of values) {
      const line = held.get(value.item_id) ?? new Map<string, string>();
      line.set(value.axis_id, value.category_id);
      held.set(value.item_id, line);
    }
  }
  return rows.map((row) => ({
    id: row.id,
    nature: row.nature,
    item_number: Number(row.item_number),
    title: row.title ?? '',
    values: Object.fromEntries(COLUMNS.map((column) => [column, row[column] ?? null])),
    dimensions: held.get(row.id) ?? new Map(),
  }));
}

export type BudgetLineBulkDeps = {
  manager: EntityManager;
  /** The ids of the list's filters, with the person's access (`BudgetLinesService.summaryIds`). */
  listIds: (filters: Record<string, unknown>) => Promise<{ ids: string[] }>;
  /** The update of one line (the PATCH's), on the request's manager; `linked`, how it fills the linked fields. */
  updateLine: (line: { id: string; nature: BudgetNature }, body: Record<string, unknown>, linked: LinkedFillOptions) => Promise<void>;
  /** Options of the common contract (Kad's card asks the ids of the lines that would change). */
  options?: BulkEditOptions;
  /**
   * The checks each line fails, as the list's "To check" column reads them, under the person's access
   * (`budgetListLineChecksByIds`): the answer counts the lines written that are to check.
   */
  lineChecks?: (ids: string[]) => Promise<Map<string, readonly string[]>>;
};

/** The lines changed whose linked fields hold another value than the change's values expect, per check. */
export type BudgetLineLinkedCounts = { run_build: number; linked_values: number };

/**
 * The body of `POST /budget-lines/bulk-update`: the selection (`ids`, or `all` with `filters` and
 * `exclude_ids`), `changes`, `update_linked_values`, and `dry_run`, or the `as_of` and
 * `expected_rows` of the dry run.
 */
export async function bulkUpdateBudgetLines(
  body: unknown,
  deps: BudgetLineBulkDeps,
): Promise<BulkEditResult<BudgetLineBulkRow> & { linked_values?: BudgetLineLinkedCounts }> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('A body is required.');
  const input = body as Record<string, unknown>;
  const selection = parseBulkSelection(input);
  const changes = parseBulkChanges(input.changes, BUDGET_LINE_BULK_FIELDS);
  const confirmation = parseBulkConfirmation(input, selection.all);
  if (input.update_linked_values !== undefined && input.update_linked_values !== null && typeof input.update_linked_values !== 'boolean') {
    throw new BadRequestException('update_linked_values must be true or false.');
  }
  const { manager } = deps;
  const tenantId = await summaryTenantId(manager);
  // Before any line is locked (the lock order of `budget-locks.ts`): the count plays the writes too.
  await lockTenantBudgetOperations(manager, tenantId);
  const columns = COLUMNS.filter((column) => column in changes);
  const dimensions = (changes.analytics_values ?? {}) as Record<string, string | null>;
  const axisIds = Object.keys(dimensions);
  const refusals = await refusalMessages(manager, tenantId, dimensions);
  // The linked values of the values the change sets, read once: the only ones that fill.
  const setValues = Object.values(dimensions).filter((id): id is string => !!id);
  const catalog: LinkedValuesCatalog | null = setValues.length > 0 ? await loadLinkedValuesCatalog(manager, tenantId, setValues) : null;
  const linked: LinkedFillOptions = { catalog: catalog ?? { fields: [], values: [] }, mode: input.update_linked_values === true ? 'replace' : 'fill' };
  // The dimensions the change's dimensions fill: their values are read with the lines.
  const readAxisIds = Array.from(new Set([
    ...axisIds,
    ...(catalog?.fields ?? []).filter((field) => axisIds.includes(field.axis_id) && field.target_axis_id).map((field) => field.target_axis_id!),
  ]));
  const linkedCounts: BudgetLineLinkedCounts = { run_build: 0, linked_values: 0 };

  const list: BulkEditList<BudgetLineBulkRow> = {
    reach: (chosen, asOf) => reachBudgetLines(manager, tenantId, deps.listIds, chosen, asOf, readAxisIds),

    async apply(line) {
      const same = columns.every((column) => line.values[column] === changes[column])
        && axisIds.every((axisId) => (line.dimensions.get(axisId) ?? null) === dimensions[axisId]);
      if (same) return 'unchanged';
      const update: Record<string, unknown> = {};
      for (const column of columns) update[column] = changes[column];
      if (axisIds.length > 0) update.analytics_values = dimensions;
      // What the line's linked fields will hold against the change's values, whatever the mode: the
      // count is the same in the dry run and in the write that replaces them.
      const plan = catalog
        ? planLinkedFill(catalog, {
          nature: line.nature,
          stored: { run_build: (line.values.run_build as 'run' | 'build' | null) ?? null, values: Object.fromEntries(line.dimensions) },
          written: { values: dimensions, ...(columns.includes('run_build') ? { run_build: changes.run_build as 'run' | 'build' | null } : {}) },
        })
        : null;
      await deps.updateLine(line, update, linked);
      const kept = (plan?.different ?? []).filter((entry) => !entry.given);
      if (kept.some((entry) => entry.field === 'run_build')) linkedCounts.run_build += 1;
      if (kept.some((entry) => entry.field === 'dimension')) linkedCounts.linked_values += 1;
      return 'changed';
    },

    refusal(error, line) {
      if (error instanceof DataAccessLimitedException || error instanceof NotFoundException) return lineAccessRefusal(error);
      if (!(error instanceof BadRequestException)) return null;
      const message = (error as HttpException).message;
      if (message === ACCOUNT_CHART_REFUSAL) return 'account_chart';
      if (message === accountNatureRefusal(line.nature)) return 'account_nature';
      if (refusals.required.has(message)) return 'dimension_required';
      if (refusals.dimensionNotApplicable.has(message)) return 'dimension_not_applicable';
      if (refusals.valueNotApplicable.has(message)) return 'value_not_applicable';
      // A value deleted since the count: the change's own, or one its linked fields fill (lot B3).
      if (message === ANALYTICS_VALUE_NOT_FOUND) return 'value_not_found';
      return null;
    },

    // The lines written that the list's "To check" column will show: every check, those
    // the change caused (an account whose chart is not the company's, or that expects quantity and
    // price) and those the lines already failed.
    ...(deps.lineChecks ? { toCheck: (ids: string[]) => countLinesToCheck(ids, deps.lineChecks!) } : {}),
  };
  const result = await runBulkEdit(manager, list, selection, confirmation, changes, deps.options);
  return linkedCounts.run_build + linkedCounts.linked_values > 0 ? { ...result, linked_values: linkedCounts } : result;
}

/** How many of `ids` fail a check, and how many fail each one. */
export async function countLinesToCheck(ids: string[], lineChecks: NonNullable<BudgetLineBulkDeps['lineChecks']>): Promise<BulkToCheck> {
  const failed = ids.length > 0 ? await lineChecks(ids) : new Map<string, readonly string[]>();
  const checks: Record<string, number> = {};
  let rows = 0;
  for (const id of ids) {
    const names = failed.get(id) ?? [];
    if (names.length === 0) continue;
    rows += 1;
    for (const name of names) checks[name] = (checks[name] ?? 0) + 1;
  }
  return { rows, checks };
}

/**
 * The messages of the update of one line that refuse a line for a dimension of the change, as that
 * update words them (`item-analytics.util.ts`): a required dimension emptied, a dimension or a value
 * of the other type of line.
 */
async function refusalMessages(manager: EntityManager, tenantId: string, dimensions: Record<string, string | null>) {
  const required = new Set<string>();
  const dimensionNotApplicable = new Set<string>();
  const valueNotApplicable = new Set<string>();
  const axisIds = Object.keys(dimensions);
  if (axisIds.length > 0) {
    for (const axis of (await loadAnalyticsAxes(manager, tenantId)).filter((a) => axisIds.includes(a.id))) {
      required.add(requiredDimensionMessage(axis));
      if (axis.applies_to) dimensionNotApplicable.add(notApplicableDimensionMessage(axis));
    }
    const valueIds = Object.values(dimensions).filter((id): id is string => !!id);
    if (valueIds.length > 0) {
      const values: Array<{ name: string; applies_to: string | null }> = await manager.query(
        `SELECT name, applies_to FROM analytics_categories WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, valueIds],
      );
      for (const value of values.filter((v) => v.applies_to)) {
        for (const nature of BUDGET_NATURES) valueNotApplicable.add(notApplicableValueMessage(value, nature));
      }
    }
  }
  return { required, dimensionNotApplicable, valueNotApplicable };
}
