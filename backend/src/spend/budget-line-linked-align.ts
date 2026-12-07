import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  BULK_REFUSAL_NOT_FOUND,
  BulkEditList,
  BulkEditResult,
  parseBulkConfirmation,
  parseBulkSelection,
  runBulkEdit,
} from '../common/bulk-edit/bulk-edit';
import { UUID_RE } from '../common/relations/relation-target';
import type { LinkedFieldKind, LinkedRunBuild } from '../analytics/analytics-linked-values.service';
import {
  evaluateLinkedValues,
  loadLinkedValuesCatalog,
  type LinkedValueExpectation,
  type LinkedValuesCatalog,
} from '../analytics/linked-values';
import { lineAccessRefusal, reachBudgetLines, type BudgetLineBulkDeps, type BudgetLineBulkRow } from './budget-line-bulk-edit';
import type { BudgetNature } from './budget-nature';
import { lockTenantBudgetOperations } from './budget-locks';
import { ANALYTICS_VALUE_NOT_FOUND } from './item-analytics.util';
import { linkedTargetKey } from './item-linked-fill';
import { summaryTenantId } from './spend-summary.builder';

/**
 * "Align on linked values" of the budget lines list (lot B5 of 26.12.2): after a change of the
 * linked values (no line is written then, the lines show in the "Linked values" check), or for lines
 * created before the setting, the lines chosen take the value each of their linked fields expects.
 *
 * - The person ticks linked fields of the workspace (`fields`, their ids): only those are written.
 * - A field that expects a value takes it, whether it is empty or holds another value: that is the
 *   point of the action. A line whose value has no linked value for a field keeps the field as it is
 *   (nothing written, nothing emptied).
 * - The evaluator (`analytics/linked-values.ts`) leaves out a disabled linked value and a target
 *   dimension that is disabled or does not apply to the line's type: such a field is neither written
 *   nor counted, as everywhere else.
 * - Each line is written through the update of one line (`BudgetLinesService.updateLine`, the write
 *   gate `resolveItemWrite`): its row lock, its one audit row field by field, the rules of a limited
 *   person's data access. The gate fills nothing more (`mode: 'none'`): a value written here fills no
 *   other linked field.
 * - The common contract of the changes in bulk (`common/bulk-edit/bulk-edit.ts`): the same selection,
 *   the dry run then the write on its `as_of`, `expected_rows` and `fingerprint`, the same cap. The
 *   value written depends on the line: each line's change goes into the fingerprint
 *   (`BulkEditList.rowChange`), so a write whose lines would take another value than the one counted
 *   (the linked values changed since) is refused whole (409 `bulk_list_changed`).
 * - The linked values of the values the lines hold are read once for the batch, after the lines.
 * - Like the other bulk budget operations it takes the tenant's budget-operations lock first.
 *
 * A line left: counted per code (`refused`), and named with its code in the dry run's `left`: read
 * only for the person (`read_only`), outside their access (`placement`, `leaves_access`), a value
 * deleted since the count (`value_not_found`). A line gone since it was read, or that the person
 * cannot read, is counted `not_found` and never named.
 */

/** One linked field of a line, as the alignment changes it. */
export type LinkedAlignChange = {
  field_id: string;
  field: LinkedFieldKind;
  /** The dimension the field fills, and its name; null for Run or build. */
  target_axis_id: string | null;
  target_axis_name: string | null;
  /** What the line holds: `run`, `build`, a value id, or null; and the name of a value. */
  before: string | null;
  before_name: string | null;
  /** What the line takes: `run`, `build` or a value id; and the name of a value. */
  after: string;
  after_name: string | null;
};

export type LinkedAlignLine = { id: string; ref: string; name: string; nature: BudgetNature; changes: LinkedAlignChange[] };
export type LinkedAlignLeft = { id: string; ref: string; name: string; nature: BudgetNature; reason: string };
export type LinkedAlignKept = { id: string; ref: string; name: string; nature: BudgetNature };

export type LinkedAlignResult = BulkEditResult & {
  /** Per linked field (its id), the lines whose field would change (the dry run) or changed (the write). */
  fields: Record<string, number>;
  /** The dry run's: the lines that would change, by reference, each change with its value before and after. */
  lines?: LinkedAlignLine[];
  /** The dry run's: the lines reached and left, by reference, with the code of the reason. */
  left?: LinkedAlignLeft[];
  /** The dry run's: the lines reached that do not change (aligned already, or no linked value for the fields), by reference. */
  unchanged_lines?: LinkedAlignKept[];
};

export type LinkedAlignDeps = Pick<BudgetLineBulkDeps, 'manager' | 'listIds' | 'updateLine' | 'options'>;

type AlignRow = BudgetLineBulkRow & { plan: LinkedValueExpectation[] };

/** `fields`: one linked field at least, by id; lower case, without repeats, sorted. */
function parseFieldIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new BadRequestException('fields must name at least one linked field.');
  const ids = Array.from(new Set(raw.map((value) => String(value ?? '').trim().toLowerCase())));
  if (ids.some((id) => !UUID_RE.test(id))) throw new BadRequestException('fields must be ids of linked fields.');
  return ids.sort();
}

/**
 * What a line's ticked fields take: the fields its values expect another value for (empty or
 * different), in the workspace's order of the linked fields; one entry per field filled.
 */
export function linkedAlignPlan(catalog: LinkedValuesCatalog, row: BudgetLineBulkRow, ticked: ReadonlySet<string>): LinkedValueExpectation[] {
  const runBuild = row.values.run_build === 'run' || row.values.run_build === 'build' ? row.values.run_build as LinkedRunBuild : null;
  const expectations = evaluateLinkedValues(catalog, { nature: row.nature, run_build: runBuild, values: Object.fromEntries(row.dimensions) });
  const seen = new Set<string>();
  const plan: LinkedValueExpectation[] = [];
  for (const expectation of expectations) {
    const key = linkedTargetKey(expectation);
    if (seen.has(key)) continue;
    seen.add(key);
    if (ticked.has(expectation.field_id) && expectation.state !== 'match') plan.push(expectation);
  }
  return plan;
}

/**
 * The body of `POST /budget-lines/align-linked-values`: the selection (`ids`, or `all` with `filters`
 * and `exclude_ids`), `fields` (ids of linked fields), and `dry_run`, or the `as_of`,
 * `expected_rows` and `fingerprint` of the dry run.
 */
export async function alignBudgetLinesOnLinkedValues(body: unknown, deps: LinkedAlignDeps): Promise<LinkedAlignResult> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('A body is required.');
  const input = body as Record<string, unknown>;
  const selection = parseBulkSelection(input);
  const fieldIds = parseFieldIds(input.fields);
  const confirmation = parseBulkConfirmation(input, selection.all);
  const { manager } = deps;
  const tenantId = await summaryTenantId(manager);
  // Before any line is locked (the lock order of `budget-locks.ts`): the count plays the writes too.
  await lockTenantBudgetOperations(manager, tenantId);
  await assertLinkedFields(manager, tenantId, fieldIds);
  const ticked = new Set(fieldIds);
  let catalog: LinkedValuesCatalog = { fields: [], values: [] };
  const changed: AlignRow[] = [];
  const left: Array<{ row: AlignRow; reason: string }> = [];
  const kept: AlignRow[] = [];
  const byField: Record<string, number> = {};

  const list: BulkEditList<AlignRow> = {
    async reach(chosen, asOf) {
      const rows = await reachBudgetLines(manager, tenantId, deps.listIds, chosen, asOf, null);
      // The linked values of the values the lines hold, read once for the batch.
      const held = Array.from(new Set(rows.flatMap((row) => Array.from(row.dimensions.values()))));
      catalog = held.length > 0 ? await loadLinkedValuesCatalog(manager, tenantId, held) : { fields: [], values: [] };
      return rows.map((row) => ({ ...row, plan: linkedAlignPlan(catalog, row, ticked) }));
    },

    // The values the line holds and takes, by field: what the count confirms besides the lines (a
    // value put on the line since the count, and never shown, is not overwritten).
    rowChange: (row) => JSON.stringify(row.plan.map((entry) => [linkedTargetKey(entry), entry.actual, entry.expected])),

    async apply(row) {
      if (row.plan.length === 0) {
        kept.push(row);
        return 'unchanged';
      }
      const update: Record<string, unknown> = {};
      const dimensions: Record<string, string> = {};
      for (const entry of row.plan) {
        if (entry.field === 'run_build') update.run_build = entry.expected;
        else dimensions[entry.target_axis_id!] = entry.expected;
      }
      if (Object.keys(dimensions).length > 0) update.analytics_values = dimensions;
      // Only the ticked fields: the values written fill no other linked field.
      await deps.updateLine(row, update, { mode: 'none' });
      changed.push(row);
      for (const entry of row.plan) byField[entry.field_id] = (byField[entry.field_id] ?? 0) + 1;
      return 'changed';
    },

    refusal(error, row) {
      const code = lineAccessRefusal(error)
        // A value the line would take, deleted since the linked values were read.
        ?? (error instanceof BadRequestException && error.message === ANALYTICS_VALUE_NOT_FOUND ? 'value_not_found' : null);
      // A line the update does not find (gone, or hidden from the person) is counted, never named.
      if (code && code !== BULK_REFUSAL_NOT_FOUND) left.push({ row, reason: code });
      return code;
    },
  };
  const result = await runBulkEdit(manager, list, selection, confirmation, { fields: fieldIds }, deps.options);
  if (!result.dry_run) return { ...result, fields: byField };
  return { ...result, fields: byField, ...(await describe(manager, tenantId, catalog, changed, left, kept)) };
}

/** The linked fields named are the workspace's: else a 400, nothing counted. */
async function assertLinkedFields(manager: EntityManager, tenantId: string, fieldIds: string[]): Promise<void> {
  const found: Array<{ id: string }> = await manager.query(
    `SELECT id::text AS id FROM analytics_linked_fields WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, fieldIds],
  );
  // Coded: a field removed while the person's dialog was open is said in plain words there.
  if (found.length !== fieldIds.length) {
    throw new BadRequestException({ code: 'linked_fields_changed', message: 'fields must name linked fields of this workspace.' });
  }
}

/** The dry run's lines, by reference: each change named (one read of the values held), and the lines left. */
async function describe(
  manager: EntityManager,
  tenantId: string,
  catalog: LinkedValuesCatalog,
  changed: AlignRow[],
  left: Array<{ row: AlignRow; reason: string }>,
  kept: AlignRow[],
): Promise<{ lines: LinkedAlignLine[]; left: LinkedAlignLeft[]; unchanged_lines: LinkedAlignKept[] }> {
  const heldIds = Array.from(new Set(changed.flatMap((row) => row.plan.filter((entry) => entry.field === 'dimension' && entry.actual).map((entry) => entry.actual!))));
  const names = new Map<string, string>();
  if (heldIds.length > 0) {
    const rows: Array<{ id: string; name: string }> = await manager.query(
      `SELECT id::text AS id, name FROM analytics_categories WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, heldIds],
    );
    for (const row of rows) names.set(row.id, row.name);
  }
  const fieldNames = new Map(catalog.fields.map((field) => [field.id, field.target_axis_name]));
  const byNumber = (a: { row: BudgetLineBulkRow }, b: { row: BudgetLineBulkRow }) => a.row.item_number - b.row.item_number;
  const named = (row: BudgetLineBulkRow) => ({ id: row.id, ref: `BL-${row.item_number}`, name: row.title, nature: row.nature });
  return {
    lines: changed.map((row) => ({ row })).sort(byNumber).map(({ row }) => ({
      ...named(row),
      changes: row.plan.map((entry) => ({
        field_id: entry.field_id,
        field: entry.field,
        target_axis_id: entry.target_axis_id,
        target_axis_name: entry.field === 'dimension' ? fieldNames.get(entry.field_id) ?? null : null,
        before: entry.actual,
        before_name: entry.field === 'dimension' && entry.actual ? names.get(entry.actual) ?? null : null,
        after: entry.expected,
        after_name: entry.expected_name,
      })),
    })),
    left: [...left].sort(byNumber).map(({ row, reason }) => ({ ...named(row), reason })),
    unchanged_lines: kept.map((row) => ({ row })).sort(byNumber).map(({ row }) => named(row)),
  };
}
