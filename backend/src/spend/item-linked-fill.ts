import { EntityManager } from 'typeorm';
import type { LinkedRunBuild } from '../analytics/analytics-linked-values.service';
import {
  evaluateLinkedValues,
  loadLinkedValuesCatalog,
  type LinkedValueExpectation,
  type LinkedValuesCatalog,
} from '../analytics/linked-values';
import type { BudgetNature } from './budget-nature';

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
 * write gate would refuse; the gate checks and locks what is filled as values written by hand. Pure:
 * the gate (`item-write.util.ts`), the budget file's check and Kad's preview call it on the same inputs.
 */

/** `fill`: empty fields only (the rule); `replace`: also the fields that hold another value (the bulk change's "Update them"); `none`: nothing (a change of type, P8). */
export type LinkedFillMode = 'fill' | 'replace' | 'none';

/** How a write fills its linked fields: the mode, and the catalog a batch of lines reads once. */
export interface LinkedFillOptions {
  mode?: LinkedFillMode;
  catalog?: LinkedValuesCatalog;
  /** The line's values (dimension id → value id) its locked update already read (`updateItemUnderLock`). */
  stored?: Readonly<Record<string, string>>;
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
 * The write gate's part (`resolveItemAnalyticsChanges`, before its checks): the dimension values the
 * write's linked values fill, by `planLinkedFill`, which the gate then checks and locks as values
 * written by hand (the required dimensions, a value deleted meanwhile); `values.run_build` is set in
 * place. `written`: the dimensions the request names (null clears one), before their checks. Reads
 * nothing when no value the write sets carries a linked value; the line's stored values come from the
 * caller (`options.stored`, read under the line's lock), else from one read.
 */
export async function proposeLinkedFields(
  manager: EntityManager,
  nature: BudgetNature,
  tenantId: string,
  existing: Record<string, any> | null,
  values: Record<string, unknown>,
  written: ReadonlyMap<string, string | null>,
  options: LinkedFillOptions = {},
): Promise<Record<string, string>> {
  const mode = options.mode ?? 'fill';
  const sets = Array.from(new Set(Array.from(written.values()).filter((id): id is string => !!id)));
  if (mode === 'none' || sets.length === 0) return {};
  const catalog = options.catalog ?? await loadLinkedValuesCatalog(manager, tenantId, sets);
  // No value the write sets carries a linked value: nothing to fill, nothing more to read.
  const carried = new Set(sets);
  if (!catalog.values.some((value) => carried.has(value.category_id))) return {};
  let stored: LinkedFillState | null = null;
  if (existing) {
    const held = options.stored ?? Object.fromEntries((await manager.query(
      `SELECT axis_id::text AS axis_id, category_id::text AS category_id
         FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2`,
      [tenantId, String(existing.id)],
    ) as Array<{ axis_id: string; category_id: string }>).map((row) => [row.axis_id, row.category_id]));
    const runBuild = existing.run_build === 'run' || existing.run_build === 'build' ? existing.run_build : null;
    stored = { run_build: runBuild, values: held };
  }
  const plan = planLinkedFill(catalog, {
    nature,
    stored,
    written: {
      values: Object.fromEntries(written),
      ...('run_build' in values ? { run_build: values.run_build as LinkedRunBuild | null } : {}),
    },
  }, mode);
  const filled: Record<string, string> = {};
  for (const entry of plan.filled) {
    if (entry.field === 'run_build') values.run_build = entry.expected;
    else filled[entry.target_axis_id!] = entry.expected;
  }
  return filled;
}
