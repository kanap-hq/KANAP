import { isUUID } from 'class-validator';
import { EntityManager } from 'typeorm';
import { BUDGET_NATURES, type BudgetNature } from '../spend/budget-nature';
import { isAxisActive } from './analytics-axes.util';
import type { AxisAppliesTo } from './analytics-axis.entity';
import type { LinkedFieldKind, LinkedRunBuild } from './analytics-linked-values.service';

/**
 * What the values of budget lines propose for their linked fields (`analytics-linked-values.service.ts`).
 * One rule, two forms: `evaluateLinkedValues`, pure, for a line described in memory (a line not
 * written yet included), and `evaluateLinkedValuesOfLines`, which reads a batch of stored lines in a
 * constant number of queries and applies it. Nothing here writes, and a linked value is a proposal:
 * the caller decides what to do with a line that differs.
 *
 * For each linked field of the workspace, a line expects the linked value of the value it holds on
 * the dimension that fills the field. Nothing is expected (no entry) when:
 * - the line holds no value on that dimension, or its value has no linked value for the field;
 * - the linked value is disabled;
 * - the target dimension is disabled, or it or the linked value does not apply to the line's type.
 * A disabled value still held by a line keeps its linked values, and so does a value of a disabled
 * dimension: the line holds it, so it is checked.
 */

export type LinkedValueState = 'match' | 'empty' | 'different';

/** A linked field of the workspace, with what the evaluation needs of its target dimension. */
export interface LinkedFieldRule {
  id: string;
  field: LinkedFieldKind;
  /** The dimension whose value fills the field. */
  axis_id: string;
  axis_name: string | null;
  /** The dimension filled (`dimension` fields); null for Run or build. */
  target_axis_id: string | null;
  target_axis_name: string | null;
  /** The line types the target dimension applies to (null: both, and always for Run or build). */
  target_axis_applies_to: AxisAppliesTo | null;
  /** The target dimension is enabled (true for Run or build). */
  target_axis_active: boolean;
}

/** One value's linked value for one field. */
export interface LinkedValueRule {
  field_id: string;
  /** The value of the filling dimension that carries the linked value. */
  category_id: string;
  category_name: string;
  run_build: LinkedRunBuild | null;
  target_category_id: string | null;
  target_category_name: string | null;
  /** The line types the linked value applies to (null: both, and always for Run or build). */
  target_category_applies_to: AxisAppliesTo | null;
  /** The linked value is enabled (true for Run or build). */
  target_category_active: boolean;
}

/** The linked fields and linked values of a workspace (or the part of them a batch of lines needs). */
export interface LinkedValuesCatalog {
  fields: readonly LinkedFieldRule[];
  values: readonly LinkedValueRule[];
}

/** A budget line as the evaluation reads it. */
export interface LinkedValuesLine {
  nature: BudgetNature;
  run_build: LinkedRunBuild | null;
  /** The line's value on each dimension: dimension id to value id (absent or null: no value). */
  values: Readonly<Record<string, string | null | undefined>>;
}

/** What one linked field of a line expects, and what the line holds. */
export interface LinkedValueExpectation {
  field_id: string;
  field: LinkedFieldKind;
  /** The dimension filled (`dimension` fields); null for Run or build. */
  target_axis_id: string | null;
  /** The dimension, and the line's value on it, that fill the field. */
  source_axis_id: string;
  source_category_id: string;
  source_category_name: string;
  /** `run` or `build` for Run or build, else the id of a value of the target dimension. */
  expected: string;
  /** The name of the expected value of a dimension; null for Run or build. */
  expected_name: string | null;
  /** What the line holds on the field (`run`, `build`, a value id), or null. */
  actual: string | null;
  /** `match`: the line holds the expected value; `empty`: it holds none; `different`: it holds another. */
  state: LinkedValueState;
}

const appliesTo = (scope: AxisAppliesTo | null, nature: BudgetNature) => scope === null || scope === nature;

const INDEXES = new WeakMap<LinkedValuesCatalog, Map<string, LinkedValueRule>>();

/** The catalog's linked values by field and carrying value, built once per catalog. */
function indexOf(catalog: LinkedValuesCatalog): Map<string, LinkedValueRule> {
  let index = INDEXES.get(catalog);
  if (!index) {
    index = new Map(catalog.values.map((value) => [`${value.field_id}:${value.category_id}`, value]));
    INDEXES.set(catalog, index);
  }
  return index;
}

/**
 * The linked fields a line's values fill, in the catalog's field order: for each, the value that
 * fills it, the value expected, the line's own and the state. Fields that expect nothing (see the
 * module comment) are left out.
 */
export function evaluateLinkedValues(catalog: LinkedValuesCatalog, line: LinkedValuesLine): LinkedValueExpectation[] {
  const index = indexOf(catalog);
  const out: LinkedValueExpectation[] = [];
  for (const field of catalog.fields) {
    const dimension = field.field === 'dimension';
    if (dimension && (!field.target_axis_id || !field.target_axis_active || !appliesTo(field.target_axis_applies_to, line.nature))) continue;
    const source = line.values[field.axis_id];
    if (!source) continue;
    const linked = index.get(`${field.id}:${source}`);
    if (!linked) continue;
    if (dimension && (!linked.target_category_active || !appliesTo(linked.target_category_applies_to, line.nature))) continue;
    const expected = dimension ? linked.target_category_id : linked.run_build;
    if (!expected) continue;
    const actual = (dimension ? line.values[field.target_axis_id!] : line.run_build) ?? null;
    out.push({
      field_id: field.id,
      field: field.field,
      target_axis_id: field.target_axis_id,
      source_axis_id: field.axis_id,
      source_category_id: linked.category_id,
      source_category_name: linked.category_name,
      expected,
      expected_name: dimension ? linked.target_category_name : null,
      actual,
      state: actual === null ? 'empty' : actual === expected ? 'match' : 'different',
    });
  }
  return out;
}

/**
 * The linked fields of the workspace and the linked values of `categoryIds` (every linked value when
 * absent), in two queries. Enabled states are read at `now`.
 */
export async function loadLinkedValuesCatalog(
  manager: EntityManager,
  tenantId: string,
  categoryIds?: readonly string[],
  now: Date = new Date(),
): Promise<LinkedValuesCatalog> {
  const fields: Array<{
    id: string; field: LinkedFieldKind; axis_id: string; axis_name: string | null;
    target_axis_id: string | null; target_axis_name: string | null; target_applies_to: AxisAppliesTo | null;
    target_status: string | null; target_disabled_at: Date | null;
  }> = await manager.query(
    `SELECT f.id, f.field, f.axis_id, a.name AS axis_name, f.target_axis_id, t.name AS target_axis_name,
            t.applies_to AS target_applies_to, t.status AS target_status, t.disabled_at AS target_disabled_at
       FROM analytics_linked_fields f
       JOIN analytics_axes a ON a.tenant_id = f.tenant_id AND a.id = f.axis_id
       LEFT JOIN analytics_axes t ON t.tenant_id = f.tenant_id AND t.id = f.target_axis_id
      WHERE f.tenant_id = $1
      ORDER BY a.sort_order, lower(coalesce(a.name, '')), a.code, a.id,
               (f.field = 'dimension'), t.sort_order, lower(coalesce(t.name, '')), t.code, t.id`,
    [tenantId],
  );
  if (fields.length === 0 || (categoryIds && categoryIds.length === 0)) {
    return { fields: fields.map((row) => fieldRule(row, now)), values: [] };
  }
  const values: Array<{
    field_id: string; category_id: string; category_name: string; run_build: LinkedRunBuild | null;
    target_category_id: string | null; target_category_name: string | null; target_applies_to: AxisAppliesTo | null;
    target_status: string | null; target_disabled_at: Date | null;
  }> = await manager.query(
    `SELECT v.field_id, v.category_id, c.name AS category_name, v.run_build, v.target_category_id,
            tc.name AS target_category_name, tc.applies_to AS target_applies_to,
            tc.status AS target_status, tc.disabled_at AS target_disabled_at
       FROM analytics_linked_values v
       JOIN analytics_categories c ON c.tenant_id = v.tenant_id AND c.id = v.category_id
       LEFT JOIN analytics_categories tc ON tc.tenant_id = v.tenant_id AND tc.id = v.target_category_id
      WHERE v.tenant_id = $1 AND ($2::uuid[] IS NULL OR v.category_id = ANY($2::uuid[]))`,
    [tenantId, categoryIds ? Array.from(new Set(categoryIds)) : null],
  );
  return {
    fields: fields.map((row) => fieldRule(row, now)),
    values: values.map((row) => ({
      field_id: row.field_id,
      category_id: row.category_id,
      category_name: row.category_name,
      run_build: row.run_build ?? null,
      target_category_id: row.target_category_id ?? null,
      target_category_name: row.target_category_name ?? null,
      target_category_applies_to: row.target_applies_to ?? null,
      target_category_active: row.target_category_id ? isAxisActive({ status: row.target_status ?? '', disabled_at: row.target_disabled_at }, now) : true,
    })),
  };
}

function fieldRule(
  row: {
    id: string; field: LinkedFieldKind; axis_id: string; axis_name: string | null; target_axis_id: string | null;
    target_axis_name: string | null; target_applies_to: AxisAppliesTo | null; target_status: string | null; target_disabled_at: Date | null;
  },
  now: Date,
): LinkedFieldRule {
  const dimension = row.field === 'dimension';
  return {
    id: row.id,
    field: row.field,
    axis_id: row.axis_id,
    axis_name: row.axis_name ?? null,
    target_axis_id: row.target_axis_id ?? null,
    target_axis_name: row.target_axis_name ?? null,
    target_axis_applies_to: dimension ? row.target_applies_to ?? null : null,
    target_axis_active: dimension ? isAxisActive({ status: row.target_status ?? '', disabled_at: row.target_disabled_at }, now) : true,
  };
}

/** The lines a batch reads at once: a larger batch is read in slices of this size. */
const LINES_PER_SLICE = 1000;

/**
 * `evaluateLinkedValues` for stored lines of both natures, in three queries per slice of 1 000 lines
 * whatever their number: the lines with their values, the linked fields, the linked values of the
 * values they hold. Every line asked for that exists in the tenant has an entry (empty when nothing
 * is expected); an unknown id, or one that is not an id, has none.
 */
export async function evaluateLinkedValuesOfLines(
  manager: EntityManager,
  tenantId: string,
  lineIds: readonly string[],
  now: Date = new Date(),
): Promise<Map<string, LinkedValueExpectation[]>> {
  const out = new Map<string, LinkedValueExpectation[]>();
  const ids = Array.from(new Set(lineIds.map((id) => String(id ?? '').trim().toLowerCase()).filter((id) => isUUID(id))));
  for (let start = 0; start < ids.length; start += LINES_PER_SLICE) {
    const slice = ids.slice(start, start + LINES_PER_SLICE);
    const lines: Array<{ id: string; nature: BudgetNature; run_build: LinkedRunBuild | null; held_values: Record<string, string> }> = await manager.query(
      `SELECT si.id, si.nature, si.run_build,
              coalesce(jsonb_object_agg(v.axis_id, v.category_id) FILTER (WHERE v.axis_id IS NOT NULL), '{}'::jsonb) AS held_values
         FROM spend_items si
         LEFT JOIN spend_item_analytics_values v ON v.tenant_id = si.tenant_id AND v.item_id = si.id
        WHERE si.tenant_id = $1 AND si.id = ANY($2::uuid[]) AND si.nature = ANY($3::text[])
        GROUP BY si.id, si.nature, si.run_build`,
      [tenantId, slice, BUDGET_NATURES],
    );
    if (lines.length === 0) continue;
    const held = Array.from(new Set(lines.flatMap((line) => Object.values(line.held_values ?? {}))));
    const catalog = await loadLinkedValuesCatalog(manager, tenantId, held, now);
    for (const line of lines) {
      out.set(line.id, evaluateLinkedValues(catalog, { nature: line.nature, run_build: line.run_build ?? null, values: line.held_values ?? {} }));
    }
  }
  return out;
}
