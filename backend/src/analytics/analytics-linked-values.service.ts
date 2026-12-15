import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { type AuditEntry, AuditService } from '../audit/audit.service';
import { analyticsAxisPhrase, isAxisActive } from './analytics-axes.util';
import { AnalyticsContext, analyticsRefusal } from './analytics-context';
import type { AxisAppliesTo } from './analytics-axis.entity';
import { BUDGET_NATURES, type BudgetNature } from '../spend/budget-nature';

/**
 * Linked values of a dimension (migration 1856450000000): a dimension declares the fields it fills
 * (`analytics_linked_fields`: the line's Run or build, or another dimension), and each of its values
 * holds at most one linked value per field (`analytics_linked_values`). Nothing here writes a budget
 * line: the linked value is proposed and checked (`linked-values.ts`), never imposed.
 *
 * Rules kept here, under the locks of the dimensions involved: a field is filled by one dimension
 * (also a unique key), a dimension never fills itself (also a CHECK), and a dimension filled by
 * another fills no field in turn. Every check of a declaration involves its two dimensions, which
 * are locked FOR UPDATE in id order, as a dimension update locks its own row: two declarations that
 * would build a chain or a double link share a dimension, so the second sees the first.
 *
 * History: a field change is an `update` row of the dimension, one per field (`linked_run_build`,
 * or `linked_dimensions` naming the target dimension by id, which the history names); a linked value
 * change is an `update` row of the value that carries it (`run_build`, and `analytics_values` by
 * dimension and value ids as a budget line's row holds them, which the history names), also when a delete elsewhere takes it (a target value or
 * dimension deleted, a field removed). The record's date follows.
 *
 * Every id that comes in is lower-cased first: the stored ids are, and the rules compare them.
 */

export const LINKED_FIELD_KINDS = ['run_build', 'dimension'] as const;
export type LinkedFieldKind = (typeof LINKED_FIELD_KINDS)[number];
export type LinkedRunBuild = 'run' | 'build';

/** A field a dimension fills, as the routes answer it. */
export interface LinkedFieldRow {
  id: string;
  /** The dimension that fills the field. */
  axis_id: string;
  axis_name: string;
  field: LinkedFieldKind;
  /** The dimension filled, for a `dimension` field. */
  target_axis_id: string | null;
  target_axis_name: string | null;
  /** The values of `axis_id` that hold a linked value for this field. */
  linked_value_count: number;
  /** The dimension filled is enabled (true for Run or build): a disabled one is neither written nor flagged. */
  target_axis_active: boolean;
}

/** One field of a value's dimension and the value's linked value for it (both null: no linked value). */
export interface LinkedValueRow {
  field_id: string;
  field: LinkedFieldKind;
  target_axis_id: string | null;
  target_axis_name: string | null;
  run_build: LinkedRunBuild | null;
  target_category_id: string | null;
  target_category_name: string | null;
  /**
   * The linked value is active today (enabled, its end of validity not passed), as the evaluation
   * reads it (`linked-values.ts`); null for Run or build and when no linked value is set.
   */
  target_category_active: boolean | null;
  /**
   * The line types that can hold the value and to which the linked value is never proposed, because
   * it or its dimension is for the other type only (`linked-values.ts` leaves it out there); empty
   * when it is proposed wherever the value goes, null for Run or build and when no linked value is set.
   */
  not_proposed_to: BudgetNature[] | null;
}

/** A value's linked values as its history reads them (`analytics_values`: target dimension id → value id). */
interface LinkedValueHistory {
  axis_id: string;
  run_build: LinkedRunBuild | null;
  analytics_values: Record<string, string>;
}

/** A dimension's linked fields: whether it fills Run or build, and the dimensions it fills. */
interface LinkedFieldsState {
  runBuild: boolean;
  targets: Set<string>;
}

/** A lower-cased id from a route or a body (the stored ids are lower case). */
const normalizeId = (raw: unknown): string => String(raw ?? '').trim().toLowerCase();

/** A refusal with the code the screen translates (`errors:<code>`). A dimension it names goes in `params.dimension`. */
function linkRefusal(code: string, message: string, options: { dimension?: { name: string }; field?: string } = {}): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code,
    message,
    field: options.field ?? 'linked_fields',
    ...(options.dimension ? { params: { dimension: options.dimension.name } } : {}),
  });
}

const fieldTaken = (holder: { name: string }) =>
  linkRefusal('ANALYTICS_LINK_FIELD_TAKEN', `This field is already filled by ${holder.name}. A field is filled by one dimension only.`, { dimension: holder });

const FIELDS_ORDER_SQL = `a.sort_order, lower(coalesce(a.name, '')), a.code, a.id,
  (f.field = 'dimension'), t.sort_order, lower(coalesce(t.name, '')), t.code, t.id`;

/** A Run or build linked value as written (a body, a file cell): `run` or `build` in any case, else null. */
export function parseLinkedRunBuild(raw: unknown): LinkedRunBuild | null {
  const value = String(raw ?? '').trim().toLowerCase();
  return value === 'run' || value === 'build' ? value : null;
}

/** Run or build linked value of a body: `run` or `build`. */
function normalizeRunBuild(raw: unknown): LinkedRunBuild {
  const value = parseLinkedRunBuild(raw);
  if (!value) throw analyticsRefusal("Run or build must be 'run' or 'build'.", 'run_build');
  return value;
}

/**
 * Why `target` cannot be the linked value of a dimension field: absent or a value of another
 * dimension (`other_dimension`), or not active today (`inactive`: disabled, or its end of validity
 * passed); null when it can. The rule of every write of a linked value: the routes, the values
 * file (checked before its load) and Kad.
 */
export function linkedTargetProblem(
  field: { target_axis_id: string | null },
  target: { axis_id: string; status: string; disabled_at: Date | string | null } | null | undefined,
  now: Date = new Date(),
): 'other_dimension' | 'inactive' | null {
  if (!target || !field.target_axis_id || target.axis_id !== field.target_axis_id) return 'other_dimension';
  return isAxisActive(target, now) ? null : 'inactive';
}

// Reads shared with the values list, the deletes and the history ---------------

const appliesTo = (scope: AxisAppliesTo | null, nature: BudgetNature) => !scope || scope === nature;

/** Each value's linked values, one row per field of its dimension; one query for every value. */
export async function linkedValuesOf(ctx: AnalyticsContext, valueIds: readonly string[]): Promise<Map<string, LinkedValueRow[]>> {
  const out = new Map<string, LinkedValueRow[]>();
  const ids = valueIds.filter((id) => isUUID(String(id)));
  if (ids.length === 0) return out;
  const rows: Array<Omit<LinkedValueRow, 'not_proposed_to'> & {
    category_id: string; target_status: string | null; target_disabled_at: Date | null;
    value_applies_to: AxisAppliesTo | null; axis_applies_to: AxisAppliesTo | null;
    target_axis_applies_to: AxisAppliesTo | null; target_value_applies_to: AxisAppliesTo | null;
  }> = await ctx.manager.query(
    `SELECT c.id AS category_id, f.id AS field_id, f.field, f.target_axis_id, t.name AS target_axis_name,
            v.run_build, v.target_category_id, tc.name AS target_category_name,
            tc.status AS target_status, tc.disabled_at AS target_disabled_at,
            c.applies_to AS value_applies_to, a.applies_to AS axis_applies_to,
            t.applies_to AS target_axis_applies_to, tc.applies_to AS target_value_applies_to
       FROM analytics_categories c
       JOIN analytics_linked_fields f ON f.tenant_id = c.tenant_id AND f.axis_id = c.axis_id
       JOIN analytics_axes a ON a.tenant_id = f.tenant_id AND a.id = f.axis_id
       LEFT JOIN analytics_axes t ON t.tenant_id = f.tenant_id AND t.id = f.target_axis_id
       LEFT JOIN analytics_linked_values v ON v.tenant_id = c.tenant_id AND v.field_id = f.id AND v.category_id = c.id
       LEFT JOIN analytics_categories tc ON tc.tenant_id = v.tenant_id AND tc.id = v.target_category_id
      WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])
      ORDER BY c.id, ${FIELDS_ORDER_SQL}`,
    [ctx.tenantId, ids],
  );
  const now = new Date();
  for (const row of rows) {
    const list = out.get(row.category_id) ?? [];
    list.push({
      field_id: row.field_id,
      field: row.field,
      target_axis_id: row.target_axis_id ?? null,
      target_axis_name: row.target_axis_name ?? null,
      run_build: row.run_build ?? null,
      target_category_id: row.target_category_id ?? null,
      target_category_name: row.target_category_name ?? null,
      target_category_active: row.target_category_id
        ? isAxisActive({ status: row.target_status ?? '', disabled_at: row.target_disabled_at }, now)
        : null,
      not_proposed_to: row.target_category_id
        ? BUDGET_NATURES.filter((nature) => [row.axis_applies_to, row.value_applies_to].every((scope) => appliesTo(scope, nature))
          && ![row.target_axis_applies_to, row.target_value_applies_to].every((scope) => appliesTo(scope, nature)))
        : null,
    });
    out.set(row.category_id, list);
  }
  return out;
}

async function valueHistories(ctx: AnalyticsContext, valueIds: readonly string[]): Promise<Map<string, LinkedValueHistory>> {
  const out = new Map<string, LinkedValueHistory>();
  if (valueIds.length === 0) return out;
  const values: Array<{ id: string; axis_id: string }> = await ctx.manager.query(
    `SELECT id, axis_id FROM analytics_categories WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [ctx.tenantId, valueIds],
  );
  const links = await linkedValuesOf(ctx, values.map((value) => value.id));
  for (const value of values) {
    const rows = links.get(value.id) ?? [];
    out.set(value.id, {
      axis_id: value.axis_id,
      run_build: rows.find((row) => row.field === 'run_build')?.run_build ?? null,
      analytics_values: Object.fromEntries(rows
        .filter((row) => row.target_axis_id && row.target_category_id)
        .map((row) => [row.target_axis_id!, row.target_category_id!])),
    });
  }
  return out;
}

/**
 * Runs `write`, then logs one `update` row per value of `valueIds` whose linked values changed (a
 * value deleted meanwhile has its own row) and dates it.
 */
export async function withLinkedValuesAudit<T>(
  ctx: AnalyticsContext,
  audit: AuditService,
  valueIds: readonly string[],
  write: () => Promise<T>,
  deletedTargets?: readonly string[],
): Promise<T> {
  const ids = Array.from(new Set(valueIds.map(normalizeId))).sort();
  const removed = deletedTargets && new Set(deletedTargets.map(normalizeId));
  const before = await valueHistories(ctx, ids);
  const result = await write();
  const after = await valueHistories(ctx, ids);
  const entries: AuditEntry[] = [];
  for (const id of ids) {
    const was = before.get(id);
    const now = after.get(id);
    if (!was || !now) continue;
    // A concurrent delete can also change the same source. Only restore links to
    // this operation's targets when constructing its before image.
    let previous = was;
    if (removed) {
      previous = { ...now, analytics_values: { ...now.analytics_values } };
      for (const [axis, value] of Object.entries(was.analytics_values)) {
        if (removed.has(value) && !now.analytics_values[axis]) previous.analytics_values[axis] = value;
      }
    }
    if (JSON.stringify(previous) === JSON.stringify(now)) continue;
    entries.push({
      table: 'analytics_categories',
      recordId: id,
      action: 'update',
      before: previous,
      after: now,
      userId: ctx.userId ?? null,
      source: ctx.audit?.source,
      sourceRef: ctx.audit?.sourceRef ?? null,
    });
  }
  await audit.logMany(entries, { manager: ctx.manager });
  return result;
}

/** The values outside `valueIds` whose linked values point to one of them: a delete of `valueIds` takes those links. */
export async function valuesLinkedTo(ctx: AnalyticsContext, valueIds: readonly string[]): Promise<string[]> {
  const ids = valueIds.filter((id) => isUUID(String(id)));
  if (ids.length === 0) return [];
  const rows: Array<{ id: string }> = await ctx.manager.query(
    `SELECT DISTINCT category_id::text AS id FROM analytics_linked_values
      WHERE tenant_id = $1 AND target_category_id = ANY($2::uuid[]) AND NOT (category_id = ANY($2::uuid[]))`,
    [ctx.tenantId, ids],
  );
  return rows.map((row) => row.id);
}

/** The linked values a delete of `valueIds` takes, those they carry and those that point to them. */
export async function countLinkedValuesOfValues(ctx: AnalyticsContext, valueIds: readonly string[]): Promise<number> {
  const ids = valueIds.filter((id) => isUUID(String(id)));
  if (ids.length === 0) return 0;
  const [row] = await ctx.manager.query(
    `SELECT count(*)::int AS n FROM analytics_linked_values
      WHERE tenant_id = $1 AND (category_id = ANY($2::uuid[]) OR target_category_id = ANY($2::uuid[]))`,
    [ctx.tenantId, ids],
  );
  return Number(row?.n ?? 0);
}

async function fieldsStates(ctx: AnalyticsContext, axisIds: readonly string[]): Promise<Map<string, LinkedFieldsState>> {
  const out = new Map<string, LinkedFieldsState>();
  if (axisIds.length === 0) return out;
  const axes: Array<{ id: string }> = await ctx.manager.query(
    `SELECT id FROM analytics_axes WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [ctx.tenantId, axisIds],
  );
  for (const axis of axes) out.set(axis.id, { runBuild: false, targets: new Set() });
  const rows: Array<{ axis_id: string; field: LinkedFieldKind; target_axis_id: string | null }> = await ctx.manager.query(
    `SELECT axis_id, field, target_axis_id FROM analytics_linked_fields WHERE tenant_id = $1 AND axis_id = ANY($2::uuid[])`,
    [ctx.tenantId, axisIds],
  );
  for (const row of rows) {
    const state = out.get(row.axis_id);
    if (!state) continue;
    if (row.field === 'run_build') state.runBuild = true;
    else if (row.target_axis_id) state.targets.add(row.target_axis_id);
  }
  return out;
}

/**
 * Runs `write`, then logs one `update` row per linked field that changed on a dimension of `axisIds`
 * (`linked_run_build` before and after, or `linked_dimensions`: the target dimension's id on the side
 * that has it, null on the other), and dates the dimension.
 */
export async function withLinkedFieldsAudit<T>(
  ctx: AnalyticsContext,
  audit: AuditService,
  axisIds: readonly string[],
  write: () => Promise<T>,
  deletedTarget?: string,
): Promise<T> {
  const ids = Array.from(new Set(axisIds.map(normalizeId))).sort();
  const before = await fieldsStates(ctx, ids);
  const result = await write();
  const after = await fieldsStates(ctx, ids);
  const entries: AuditEntry[] = [];
  for (const id of ids) {
    const was = before.get(id);
    const now = after.get(id);
    if (!was || !now) continue;
    const changes: Array<[Record<string, unknown>, Record<string, unknown>]> = [];
    if (!deletedTarget && was.runBuild !== now.runBuild) changes.push([{ linked_run_build: was.runBuild }, { linked_run_build: now.runBuild }]);
    for (const target of [...was.targets].filter((target) => !now.targets.has(target)).sort()) {
      if (deletedTarget && target !== normalizeId(deletedTarget)) continue;
      changes.push([{ linked_dimensions: target }, { linked_dimensions: null }]);
    }
    for (const target of [...now.targets].filter((target) => !was.targets.has(target)).sort()) {
      if (deletedTarget) continue;
      changes.push([{ linked_dimensions: null }, { linked_dimensions: target }]);
    }
    for (const [beforePayload, afterPayload] of changes) {
      entries.push({
        table: 'analytics_axes',
        recordId: id,
        action: 'update',
        before: beforePayload,
        after: afterPayload,
        userId: ctx.userId ?? null,
        source: ctx.audit?.source,
        sourceRef: ctx.audit?.sourceRef ?? null,
      });
    }
  }
  await audit.logMany(entries, { manager: ctx.manager });
  return result;
}

/** Every linked field of the tenant, in the order of the dimensions that fill them (Run or build first). */
export async function listLinkedFields(ctx: Pick<AnalyticsContext, 'manager' | 'tenantId'>): Promise<LinkedFieldRow[]> {
  const rows: Array<Omit<LinkedFieldRow, 'target_axis_active'> & { target_status: string | null; target_disabled_at: Date | null }> = await ctx.manager.query(
    `SELECT f.id, f.axis_id, a.name AS axis_name, f.field, f.target_axis_id, t.name AS target_axis_name,
            t.status AS target_status, t.disabled_at AS target_disabled_at,
            (SELECT count(*)::int FROM analytics_linked_values v WHERE v.tenant_id = f.tenant_id AND v.field_id = f.id) AS linked_value_count
       FROM analytics_linked_fields f
       JOIN analytics_axes a ON a.tenant_id = f.tenant_id AND a.id = f.axis_id
       LEFT JOIN analytics_axes t ON t.tenant_id = f.tenant_id AND t.id = f.target_axis_id
      WHERE f.tenant_id = $1
      ORDER BY ${FIELDS_ORDER_SQL}`,
    [ctx.tenantId],
  );
  const now = new Date();
  return rows.map(({ target_status, target_disabled_at, ...row }) => ({
    ...row,
    target_axis_id: row.target_axis_id ?? null,
    target_axis_name: row.target_axis_name ?? null,
    linked_value_count: Number(row.linked_value_count ?? 0),
    target_axis_active: row.target_axis_id ? isAxisActive({ status: target_status ?? '', disabled_at: target_disabled_at }, now) : true,
  }));
}

/** The other dimensions that fill `axisId`: a delete of `axisId` takes their field. */
export async function dimensionsFilling(ctx: AnalyticsContext, axisId: string): Promise<string[]> {
  const rows: Array<{ axis_id: string }> = await ctx.manager.query(
    `SELECT axis_id::text AS axis_id FROM analytics_linked_fields WHERE tenant_id = $1 AND target_axis_id = $2::uuid`,
    [ctx.tenantId, axisId],
  );
  return rows.map((row) => row.axis_id);
}

// The routes ---------------------------------------------------------------------

@Injectable()
export class AnalyticsLinkedValuesService {
  constructor(private readonly audit: AuditService) {}

  /** Every linked field of the tenant, in the order of the dimensions that fill them (Run or build first). */
  async listFields(ctx: AnalyticsContext): Promise<{ items: LinkedFieldRow[] }> {
    return { items: await this.fields(ctx) };
  }

  /**
   * Declares that `axisId` fills `field` (`run_build`, or `dimension` with `target_axis_id`). Already
   * declared: answered as it is. Refused (400, coded): the dimension itself, a field another
   * dimension fills, a dimension filled by another, a target that fills fields of its own.
   */
  async addField(axisIdRaw: string, body: { field?: unknown; target_axis_id?: unknown }, ctx: AnalyticsContext): Promise<LinkedFieldRow> {
    const axisId = normalizeId(axisIdRaw);
    const field = String(body?.field ?? '').trim();
    if (!(LINKED_FIELD_KINDS as readonly string[]).includes(field)) {
      throw analyticsRefusal("Field must be 'run_build' or 'dimension'.", 'field');
    }
    let targetId: string | null = null;
    if (field === 'dimension') {
      targetId = normalizeId(body?.target_axis_id);
      if (!isUUID(targetId)) throw analyticsRefusal('Dimension not found.', 'target_axis_id');
      if (targetId === axisId) throw linkRefusal('ANALYTICS_LINK_SELF', 'A dimension cannot fill itself.');
    }
    const ids = targetId ? [axisId, targetId] : [axisId];
    const locked = await this.lockAxes(ctx, ids);
    const source = locked.find((axis) => axis.id === axisId);
    if (!source) throw new NotFoundException('Dimension not found.');
    const target = targetId ? locked.find((axis) => axis.id === targetId) : null;
    if (targetId && !target) throw analyticsRefusal('Dimension not found.', 'target_axis_id');

    const existing = (await this.fields(ctx)).filter((row) =>
      row.field === 'run_build' || [row.axis_id, row.target_axis_id].some((id) => id && ids.includes(id)));
    const same = existing.find((row) => row.axis_id === source.id && row.field === field && row.target_axis_id === targetId);
    if (same) return same;
    const holder = existing.find((row) => (field === 'run_build' ? row.field === 'run_build' : row.target_axis_id === targetId));
    if (holder) throw fieldTaken({ name: holder.axis_name });
    const filledBy = existing.find((row) => row.target_axis_id === source.id);
    if (filledBy) {
      const by = { name: filledBy.axis_name };
      throw linkRefusal('ANALYTICS_LINK_SOURCE_FILLED',
        `This dimension is filled by ${by.name}, so it cannot fill another field.`, { dimension: by });
    }
    if (target && existing.some((row) => row.axis_id === target.id)) {
      throw linkRefusal('ANALYTICS_LINK_TARGET_FILLS',
        `${target.name} fills other fields, so it cannot be filled by another dimension.`, { dimension: target });
    }

    const id = await withLinkedFieldsAudit(ctx, this.audit, [source.id], async () => {
      // Run or build is held by no dimension lock: a concurrent declaration ends here, and is named below.
      const inserted: Array<{ id: string }> = await ctx.manager.query(
        `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING RETURNING id`,
        [ctx.tenantId, source.id, field, targetId],
      );
      return inserted[0]?.id ?? null;
    });
    if (!id) {
      const taken = (await this.fields(ctx)).find((row) => (field === 'run_build' ? row.field === 'run_build' : row.target_axis_id === targetId));
      throw fieldTaken({ name: taken?.axis_name ?? 'another dimension' });
    }
    const saved = (await this.fields(ctx)).find((row) => row.id === id);
    if (!saved) throw new NotFoundException('Linked field not found.');
    return saved;
  }

  /** What a removal of the field would delete, asked before the confirmation. Nothing is written. */
  async removalCheck(axisId: string, fieldId: string, ctx: AnalyticsContext): Promise<{ linked_values: number }> {
    const field = await this.findField(ctx, normalizeId(axisId), normalizeId(fieldId));
    return { linked_values: field.linked_value_count };
  }

  /**
   * Removes the field and its linked values; no budget line changes. Answers how many linked values
   * went. Locks both dimensions of the field FOR UPDATE in id order, as a declaration does: a linked
   * value write (which holds its dimension FOR SHARE) and a delete of the target dimension either
   * end before or wait, so the carriers read below are all of them and the history is written once.
   */
  async removeField(axisIdRaw: string, fieldIdRaw: string, ctx: AnalyticsContext): Promise<{ linked_values: number }> {
    const axisId = normalizeId(axisIdRaw);
    const fieldId = normalizeId(fieldIdRaw);
    const found = await this.findField(ctx, axisId, fieldId);
    const locked = await this.lockAxes(ctx, found.target_axis_id ? [axisId, found.target_axis_id] : [axisId]);
    if (!locked.some((axis) => axis.id === axisId)) throw new NotFoundException('Dimension not found.');
    // Read again under the locks: the target's delete may have taken the field meanwhile.
    await this.findField(ctx, axisId, fieldId);
    const carriers: Array<{ id: string }> = await ctx.manager.query(
      `SELECT category_id::text AS id FROM analytics_linked_values WHERE tenant_id = $1 AND field_id = $2`,
      [ctx.tenantId, fieldId],
    );
    await withLinkedFieldsAudit(ctx, this.audit, [axisId], () =>
      withLinkedValuesAudit(ctx, this.audit, carriers.map((row) => row.id), () =>
        ctx.manager.query(`DELETE FROM analytics_linked_fields WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, fieldId])));
    return { linked_values: carriers.length };
  }

  /** The value's linked value for each field of its dimension. */
  async valueLinks(valueId: string, ctx: AnalyticsContext): Promise<{ items: LinkedValueRow[] }> {
    const id = normalizeId(valueId);
    const [value] = isUUID(id)
      ? await ctx.manager.query(`SELECT id FROM analytics_categories WHERE tenant_id = $1 AND id = $2::uuid`, [ctx.tenantId, id])
      : [];
    if (!value) throw new NotFoundException('Analytics value not found.');
    return { items: (await linkedValuesOf(ctx, [value.id])).get(value.id) ?? [] };
  }

  /**
   * Sets the value's linked value for one field of its dimension: `run_build` (`run` or `build`) for
   * Run or build, `target_category_id` (an active value of the target dimension: enabled, its end of
   * validity not passed) for a dimension. Replaces the one it held. No budget line changes.
   */
  async setValueLink(
    valueId: string,
    fieldId: string,
    body: { run_build?: unknown; target_category_id?: unknown },
    ctx: AnalyticsContext,
  ): Promise<{ items: LinkedValueRow[] }> {
    const { value, field } = await this.lockValueAndField(ctx, valueId, fieldId);
    let runBuild: LinkedRunBuild | null = null;
    let targetId: string | null = null;
    if (field.field === 'run_build') runBuild = normalizeRunBuild(body?.run_build);
    else {
      const raw = normalizeId(body?.target_category_id);
      const [target]: Array<{ id: string; axis_id: string; status: string; disabled_at: Date | null }> = isUUID(raw)
        ? await ctx.manager.query(
          // FOR KEY SHARE before the write: a delete of the value in progress is waited for here, before
          // the insert holds the field's key (that order deadlocked with a delete of the target dimension).
          `SELECT id, axis_id, status, disabled_at FROM analytics_categories WHERE tenant_id = $1 AND id = $2::uuid FOR KEY SHARE`,
          [ctx.tenantId, raw],
        )
        : [];
      const problem = linkedTargetProblem(field, target);
      if (problem === 'other_dimension') {
        throw analyticsRefusal(`Choose a value of ${analyticsAxisPhrase({ name: field.target_axis_name! })}.`, 'target_category_id');
      }
      if (problem === 'inactive') {
        throw linkRefusal('ANALYTICS_LINK_VALUE_INACTIVE', 'This value is disabled. Choose an active value.', { field: 'target_category_id' });
      }
      targetId = target!.id;
    }
    await withLinkedValuesAudit(ctx, this.audit, [value.id], () => this.write(() => ctx.manager.query(
      `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, run_build, target_axis_id, target_category_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (tenant_id, field_id, axis_id, field, category_id)
       DO UPDATE SET run_build = EXCLUDED.run_build, target_axis_id = EXCLUDED.target_axis_id, target_category_id = EXCLUDED.target_category_id`,
      [ctx.tenantId, field.id, value.axis_id, field.field, value.id, runBuild, runBuild ? null : field.target_axis_id, targetId],
    )));
    return this.valueLinks(value.id, ctx);
  }

  /** The value holds no linked value for the field any more. No budget line changes. */
  async clearValueLink(valueId: string, fieldId: string, ctx: AnalyticsContext): Promise<{ items: LinkedValueRow[] }> {
    const { value, field } = await this.lockValueAndField(ctx, valueId, fieldId);
    await withLinkedValuesAudit(ctx, this.audit, [value.id], () => ctx.manager.query(
      `DELETE FROM analytics_linked_values WHERE tenant_id = $1 AND field_id = $2 AND category_id = $3`,
      [ctx.tenantId, field.id, value.id],
    ));
    return this.valueLinks(value.id, ctx);
  }

  // Internals ----------------------------------------------------------------------

  private fields(ctx: AnalyticsContext): Promise<LinkedFieldRow[]> {
    return listLinkedFields(ctx);
  }

  private async findField(ctx: AnalyticsContext, axisId: string, fieldId: string): Promise<LinkedFieldRow> {
    const field = (await this.fields(ctx)).find((row) => row.id === fieldId && row.axis_id === axisId);
    if (!field) throw new NotFoundException('Linked field not found.');
    return field;
  }

  /** Dimensions FOR UPDATE in id order (as a dimension update locks its row); unknown ids are absent. */
  private async lockAxes(ctx: AnalyticsContext, ids: string[]): Promise<Array<{ id: string; name: string }>> {
    const valid = ids.filter((id) => isUUID(id));
    if (valid.length === 0) return [];
    return ctx.manager.query(
      `SELECT id, name FROM analytics_axes WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [ctx.tenantId, valid],
    );
  }

  /**
   * The value FOR UPDATE (as a value update locks it), then its dimension FOR SHARE (as a value write
   * takes it, values before their dimension), and a field of that dimension. The share lock waits
   * for a field removal in progress, and makes a removal wait for this write.
   */
  private async lockValueAndField(ctx: AnalyticsContext, valueIdRaw: string, fieldIdRaw: string) {
    const valueId = normalizeId(valueIdRaw);
    const fieldId = normalizeId(fieldIdRaw);
    const [value]: Array<{ id: string; axis_id: string }> = isUUID(valueId)
      ? await ctx.manager.query(
        `SELECT id, axis_id FROM analytics_categories WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
        [ctx.tenantId, valueId],
      )
      : [];
    if (!value) throw new NotFoundException('Analytics value not found.');
    await ctx.manager.query(`SELECT id FROM analytics_axes WHERE tenant_id = $1 AND id = $2 FOR SHARE`, [ctx.tenantId, value.axis_id]);
    const field = (await this.fields(ctx)).find((row) => row.id === fieldId && row.axis_id === value.axis_id);
    if (!field) throw new NotFoundException('Linked field not found.');
    return { value, field };
  }

  /** A field or a target value deleted meanwhile (its key fails): answered as not found. */
  private async write<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err: any) {
      if (err?.code === '23503') throw new NotFoundException('Linked field or value not found.');
      throw err;
    }
  }
}
