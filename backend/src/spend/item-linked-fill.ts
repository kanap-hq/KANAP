import { EntityManager } from 'typeorm';
import type { LinkedRunBuild } from '../analytics/analytics-linked-values.service';
import {
  evaluateLinkedValues,
  loadLinkedValuesCatalog,
  type LinkedValueExpectation,
  type LinkedValuesCatalog,
} from '../analytics/linked-values';
import type { BudgetNature } from './budget-nature';
import type { ItemAnalyticsChange } from './item-analytics.util';

/**
 * The linked fields a budget line write fills (lot B3 of 26.12.2). A linked value is a proposal: it
 * fills an empty field and never overwrites what the person gave.
 * - A new line: each linked field the write does not give (`run_build`, or a dimension it does not
 *   name) is filled from the values the write gives.
 * - An update: when the write sets a value that differs from the stored one, the linked fields of that
 *   value that are empty are filled; a field that holds another value stays as it is (`different`).
 * - A field the write gives itself (a value, or null) is never filled: the write's choice wins.
 * - One pass: a filled value fills nothing in turn, and when two values fill the same field, the first
 *   linked field of the workspace's order wins.
 * The evaluator (`analytics/linked-values.ts`) leaves out a disabled linked value and a target
 * dimension that is disabled or does not apply to the line's type, so nothing filled is a value the
 * write gate would refuse. Pure: the gate (`item-write.util.ts`), the budget file's check and Kad's
 * preview call it on the same inputs.
 */

/** `fill`: empty fields only (the rule); `replace`: also the fields that hold another value (the bulk change's "Update them"); `none`: nothing (a change of type, P8). */
export type LinkedFillMode = 'fill' | 'replace' | 'none';

/** How a write fills its linked fields: the mode, and the catalog a batch of lines reads once. */
export interface LinkedFillOptions {
  mode?: LinkedFillMode;
  catalog?: LinkedValuesCatalog;
}

/** A line's run or build and its value per dimension id. */
export interface LinkedFillState {
  run_build: LinkedRunBuild | null;
  values: Readonly<Record<string, string | null | undefined>>;
}

export interface LinkedFillInput {
  nature: BudgetNature;
  /** The line as stored, under its lock (an update); null for a new line. */
  stored: LinkedFillState | null;
  /** What the write gives: `run_build` when it names it, and the dimensions it names (null clears one). */
  written: { run_build?: LinkedRunBuild | null; values: Readonly<Record<string, string | null>> };
}

/** A linked field of a value the write sets, and what happens to it. */
export type LinkedFillEntry = LinkedValueExpectation & {
  /** The field the write gives itself (it keeps the write's value). */
  given: boolean;
};

export interface LinkedFillPlan {
  /** The fields filled, each with the value written (`expected`). */
  filled: LinkedFillEntry[];
  /** The fields that keep another value than the one a value of the write expects. */
  different: LinkedFillEntry[];
}

const EMPTY_PLAN: LinkedFillPlan = { filled: [], different: [] };

/** `run_build`, or the id of the dimension a linked field fills. */
export function linkedTargetKey(entry: Pick<LinkedValueExpectation, 'field' | 'target_axis_id'>): string {
  return entry.field === 'run_build' ? 'run_build' : entry.target_axis_id!;
}

/** The fields a write fills and those it leaves different, by the rule above. */
export function planLinkedFill(catalog: LinkedValuesCatalog, input: LinkedFillInput, mode: LinkedFillMode = 'fill'): LinkedFillPlan {
  if (mode === 'none' || catalog.fields.length === 0) return EMPTY_PLAN;
  const storedValues = input.stored?.values ?? {};
  // The values the write sets that differ from the stored ones: the only ones that fill.
  const changed = new Set(
    Object.entries(input.written.values)
      .filter(([axisId, categoryId]) => !!categoryId && categoryId !== (storedValues[axisId] ?? null))
      .map(([axisId]) => axisId),
  );
  if (changed.size === 0) return EMPTY_PLAN;
  const givesRunBuild = Object.prototype.hasOwnProperty.call(input.written, 'run_build') && input.written.run_build !== undefined;
  const given = (key: string) => (key === 'run_build' ? givesRunBuild : Object.prototype.hasOwnProperty.call(input.written.values, key));
  const runBuild = givesRunBuild ? input.written.run_build ?? null : input.stored?.run_build ?? null;
  const expectations = evaluateLinkedValues(catalog, {
    nature: input.nature,
    run_build: runBuild,
    values: { ...storedValues, ...input.written.values },
  });
  const plan: LinkedFillPlan = { filled: [], different: [] };
  const filledKeys = new Set<string>();
  for (const expectation of expectations) {
    if (!changed.has(expectation.source_axis_id) || expectation.state === 'match') continue;
    const key = linkedTargetKey(expectation);
    const entry: LinkedFillEntry = { ...expectation, given: given(key) };
    if (entry.given || filledKeys.has(key) || (expectation.state === 'different' && mode !== 'replace')) {
      if (expectation.state === 'different' && !filledKeys.has(key)) plan.different.push(entry);
      continue;
    }
    filledKeys.add(key);
    plan.filled.push(entry);
  }
  return plan;
}

/**
 * The write gate's part (`resolveItemWrite`): fills `values.run_build` and adds the dimension values
 * to `analytics`, in place, by `planLinkedFill`. Reads nothing when the write sets no dimension value
 * (no value can fill), else the linked values of the values it sets (or the batch's `catalog`) and,
 * for an update, the line's values, read under the line's lock by the caller.
 */
export async function fillLinkedFields(
  manager: EntityManager,
  nature: BudgetNature,
  tenantId: string,
  existing: Record<string, any> | null,
  values: Record<string, unknown>,
  analytics: ItemAnalyticsChange[],
  options: LinkedFillOptions = {},
): Promise<LinkedFillPlan> {
  const mode = options.mode ?? 'fill';
  const sets = analytics.filter((change) => !!change.category_id);
  if (mode === 'none' || sets.length === 0) return EMPTY_PLAN;
  const catalog = options.catalog ?? await loadLinkedValuesCatalog(manager, tenantId, sets.map((change) => change.category_id!));
  if (catalog.fields.length === 0) return EMPTY_PLAN;
  let stored: LinkedFillState | null = null;
  if (existing) {
    const rows: Array<{ axis_id: string; category_id: string }> = await manager.query(
      `SELECT axis_id::text AS axis_id, category_id::text AS category_id
         FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2`,
      [tenantId, String(existing.id)],
    );
    const runBuild = existing.run_build === 'run' || existing.run_build === 'build' ? existing.run_build : null;
    stored = { run_build: runBuild, values: Object.fromEntries(rows.map((row) => [row.axis_id, row.category_id])) };
  }
  const written: LinkedFillInput['written'] = {
    values: Object.fromEntries(analytics.map((change) => [change.axis_id, change.category_id])),
    ...('run_build' in values ? { run_build: values.run_build as LinkedRunBuild | null } : {}),
  };
  const plan = planLinkedFill(catalog, { nature, stored, written }, mode);
  for (const entry of plan.filled) {
    if (entry.field === 'run_build') values.run_build = entry.expected;
    else analytics.push({ axis_id: entry.target_axis_id!, category_id: entry.expected });
  }
  return plan;
}
