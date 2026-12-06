import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { touchUpdatedAt, touchUpdatedAtMany } from '../common/updated-at-trigger';
import { analyticsAxisLabel, analyticsAxisPhrase } from './analytics-axes.util';
import { AnalyticsContext, analyticsRefusal } from './analytics-context';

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
 * History: a field change is an `update` row of the dimension (`linked_run_build`,
 * `linked_dimensions`, by name); a linked value change is an `update` row of the value that carries
 * it (`run_build`, `linked_values` as "dimension: value" names), also when a delete elsewhere takes
 * it (a target value or dimension deleted, a field removed). The record's date follows.
 */

export const LINKED_FIELD_KINDS = ['run_build', 'dimension'] as const;
export type LinkedFieldKind = (typeof LINKED_FIELD_KINDS)[number];
export type LinkedRunBuild = 'run' | 'build';

/** A field a dimension fills, as the routes answer it. */
export interface LinkedFieldRow {
  id: string;
  /** The dimension that fills the field. */
  axis_id: string;
  axis_name: string | null;
  field: LinkedFieldKind;
  /** The dimension filled, for a `dimension` field. */
  target_axis_id: string | null;
  target_axis_name: string | null;
  /** The values of `axis_id` that hold a linked value for this field. */
  linked_value_count: number;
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
}

/** A value's linked values as its history reads them: names only. */
interface LinkedValueHistory {
  axis_id: string;
  run_build: LinkedRunBuild | null;
  linked_values: string[];
}

/** A dimension's linked fields as its history reads them: names only. */
interface LinkedFieldsHistory {
  linked_run_build: boolean;
  linked_dimensions: string[];
}

/** A refusal of a linked field declaration, with the code the screen translates (`errors:<code>`). */
function linkRefusal(code: string, message: string, params?: Record<string, string>): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code,
    message,
    field: 'linked_fields',
    ...(params ? { params } : {}),
  });
}

const fieldTaken = (holder: { name: string | null }) =>
  linkRefusal('ANALYTICS_LINK_FIELD_TAKEN', `This field is already filled by ${analyticsAxisLabel(holder)}. A field is filled by one dimension only.`, { dimension: analyticsAxisLabel(holder) });

const FIELDS_ORDER_SQL = `a.sort_order, lower(coalesce(a.name, '')), a.code, a.id,
  (f.field = 'dimension'), t.sort_order, lower(coalesce(t.name, '')), t.code, t.id`;

/** Run or build linked value of a body: `run` or `build`. */
function normalizeRunBuild(raw: unknown): LinkedRunBuild {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value !== 'run' && value !== 'build') throw analyticsRefusal("Run or build must be 'run' or 'build'.", 'run_build');
  return value;
}

// Reads shared with the values list, the deletes and the history ---------------

/** Each value's linked values, one row per field of its dimension; one query for every value. */
export async function linkedValuesOf(ctx: AnalyticsContext, valueIds: readonly string[]): Promise<Map<string, LinkedValueRow[]>> {
  const out = new Map<string, LinkedValueRow[]>();
  const ids = valueIds.filter((id) => isUUID(String(id)));
  if (ids.length === 0) return out;
  const rows: Array<LinkedValueRow & { category_id: string; target_axis_is_default: boolean | null }> = await ctx.manager.query(
    `SELECT c.id AS category_id, f.id AS field_id, f.field, f.target_axis_id, t.name AS target_axis_name,
            v.run_build, v.target_category_id, tc.name AS target_category_name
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
      linked_values: rows
        .filter((row) => row.target_category_id)
        .map((row) => `${analyticsAxisLabel({ name: row.target_axis_name })}: ${row.target_category_name}`),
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
): Promise<T> {
  const ids = Array.from(new Set(valueIds)).sort();
  const before = await valueHistories(ctx, ids);
  const result = await write();
  const after = await valueHistories(ctx, ids);
  const changed: string[] = [];
  for (const id of ids) {
    const was = before.get(id);
    const now = after.get(id);
    if (!was || !now || JSON.stringify(was) === JSON.stringify(now)) continue;
    changed.push(id);
    await audit.log(
      {
        table: 'analytics_categories',
        recordId: id,
        action: 'update',
        before: was,
        after: now,
        userId: ctx.userId ?? null,
        source: ctx.audit?.source,
        sourceRef: ctx.audit?.sourceRef ?? null,
      },
      { manager: ctx.manager },
    );
  }
  if (changed.length > 0) await touchUpdatedAtMany(ctx.manager, 'analytics_categories', changed);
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

async function fieldsHistories(ctx: AnalyticsContext, axisIds: readonly string[]): Promise<Map<string, LinkedFieldsHistory>> {
  const out = new Map<string, LinkedFieldsHistory>();
  if (axisIds.length === 0) return out;
  const axes: Array<{ id: string }> = await ctx.manager.query(
    `SELECT id FROM analytics_axes WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [ctx.tenantId, axisIds],
  );
  for (const axis of axes) out.set(axis.id, { linked_run_build: false, linked_dimensions: [] });
  const rows: Array<{ axis_id: string; field: LinkedFieldKind; target_axis_name: string | null }> = await ctx.manager.query(
    `SELECT f.axis_id, f.field, t.name AS target_axis_name
       FROM analytics_linked_fields f
       JOIN analytics_axes a ON a.tenant_id = f.tenant_id AND a.id = f.axis_id
       LEFT JOIN analytics_axes t ON t.tenant_id = f.tenant_id AND t.id = f.target_axis_id
      WHERE f.tenant_id = $1 AND f.axis_id = ANY($2::uuid[])
      ORDER BY ${FIELDS_ORDER_SQL}`,
    [ctx.tenantId, axisIds],
  );
  for (const row of rows) {
    const state = out.get(row.axis_id);
    if (!state) continue;
    if (row.field === 'run_build') state.linked_run_build = true;
    else state.linked_dimensions.push(analyticsAxisLabel({ name: row.target_axis_name }));
  }
  return out;
}

/** Runs `write`, then logs one `update` row per dimension of `axisIds` whose linked fields changed, and dates it. */
export async function withLinkedFieldsAudit<T>(
  ctx: AnalyticsContext,
  audit: AuditService,
  axisIds: readonly string[],
  write: () => Promise<T>,
): Promise<T> {
  const ids = Array.from(new Set(axisIds)).sort();
  const before = await fieldsHistories(ctx, ids);
  const result = await write();
  const after = await fieldsHistories(ctx, ids);
  for (const id of ids) {
    const was = before.get(id);
    const now = after.get(id);
    if (!was || !now || JSON.stringify(was) === JSON.stringify(now)) continue;
    await audit.log(
      {
        table: 'analytics_axes',
        recordId: id,
        action: 'update',
        before: was,
        after: now,
        userId: ctx.userId ?? null,
        source: ctx.audit?.source,
        sourceRef: ctx.audit?.sourceRef ?? null,
      },
      { manager: ctx.manager },
    );
    await touchUpdatedAt(ctx.manager, 'analytics_axes', id);
  }
  return result;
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
  async addField(axisId: string, body: { field?: unknown; target_axis_id?: unknown }, ctx: AnalyticsContext): Promise<LinkedFieldRow> {
    const field = String(body?.field ?? '').trim();
    if (!(LINKED_FIELD_KINDS as readonly string[]).includes(field)) {
      throw analyticsRefusal("Field must be 'run_build' or 'dimension'.", 'field');
    }
    let targetId: string | null = null;
    if (field === 'dimension') {
      targetId = String(body?.target_axis_id ?? '').trim().toLowerCase();
      if (!isUUID(targetId)) throw analyticsRefusal('Dimension not found.', 'target_axis_id');
      if (targetId === axisId.toLowerCase()) {
        throw linkRefusal('ANALYTICS_LINK_SELF', 'A dimension cannot fill itself.');
      }
    }
    const ids = targetId ? [axisId, targetId] : [axisId];
    const locked: Array<{ id: string; name: string | null }> = await ctx.manager.query(
      `SELECT id, name FROM analytics_axes WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [ctx.tenantId, ids],
    );
    const source = locked.find((axis) => axis.id === axisId.toLowerCase());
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
      const name = analyticsAxisLabel({ name: filledBy.axis_name });
      throw linkRefusal('ANALYTICS_LINK_SOURCE_FILLED', `This dimension is filled by ${name}, so it cannot fill another field.`, { dimension: name });
    }
    if (target && existing.some((row) => row.axis_id === target.id)) {
      const name = analyticsAxisLabel(target);
      throw linkRefusal('ANALYTICS_LINK_TARGET_FILLS', `${name} fills other fields, so it cannot be filled by another dimension.`, { dimension: name });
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
      throw fieldTaken({ name: taken?.axis_name ?? null });
    }
    const saved = (await this.fields(ctx)).find((row) => row.id === id);
    if (!saved) throw new NotFoundException('Linked field not found.');
    return saved;
  }

  /** What a removal of the field would delete, asked before the confirmation. Nothing is written. */
  async removalCheck(axisId: string, fieldId: string, ctx: AnalyticsContext): Promise<{ linked_values: number }> {
    const field = await this.findField(ctx, axisId, fieldId);
    return { linked_values: field.linked_value_count };
  }

  /** Removes the field and its linked values; no budget line changes. Answers how many linked values went. */
  async removeField(axisId: string, fieldId: string, ctx: AnalyticsContext): Promise<{ linked_values: number }> {
    const [locked] = await ctx.manager.query(
      `SELECT id FROM analytics_axes WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
      [ctx.tenantId, axisId],
    );
    if (!locked) throw new NotFoundException('Dimension not found.');
    await this.findField(ctx, axisId, fieldId);
    // Read under the dimension's lock; a linked value written meanwhile waits for the delete, then fails its key.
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
    const [value] = await ctx.manager.query(
      `SELECT id FROM analytics_categories WHERE tenant_id = $1 AND id = $2::uuid`,
      [ctx.tenantId, valueId],
    );
    if (!value) throw new NotFoundException('Analytics value not found.');
    return { items: (await linkedValuesOf(ctx, [value.id])).get(value.id) ?? [] };
  }

  /**
   * Sets the value's linked value for one field of its dimension: `run_build` (`run` or `build`) for
   * Run or build, `target_category_id` (a value of the target dimension) for a dimension. Replaces
   * the one it held. No budget line changes.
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
      const raw = String(body?.target_category_id ?? '').trim();
      const [target] = isUUID(raw)
        ? await ctx.manager.query(`SELECT id, axis_id FROM analytics_categories WHERE tenant_id = $1 AND id = $2::uuid`, [ctx.tenantId, raw])
        : [];
      if (!target || target.axis_id !== field.target_axis_id) {
        throw analyticsRefusal(`Choose a value of ${analyticsAxisPhrase({ name: field.target_axis_name })}.`, 'target_category_id');
      }
      targetId = target.id;
    }
    await withLinkedValuesAudit(ctx, this.audit, [value.id], () => this.write(() => ctx.manager.query(
      `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, category_id, run_build, target_axis_id, target_category_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (tenant_id, field_id, axis_id, category_id)
       DO UPDATE SET run_build = EXCLUDED.run_build, target_axis_id = EXCLUDED.target_axis_id, target_category_id = EXCLUDED.target_category_id`,
      [ctx.tenantId, field.id, value.axis_id, value.id, runBuild, runBuild ? null : field.target_axis_id, targetId],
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

  private async fields(ctx: AnalyticsContext): Promise<LinkedFieldRow[]> {
    const rows: LinkedFieldRow[] = await ctx.manager.query(
      `SELECT f.id, f.axis_id, a.name AS axis_name, f.field, f.target_axis_id, t.name AS target_axis_name,
              (SELECT count(*)::int FROM analytics_linked_values v WHERE v.tenant_id = f.tenant_id AND v.field_id = f.id) AS linked_value_count
         FROM analytics_linked_fields f
         JOIN analytics_axes a ON a.tenant_id = f.tenant_id AND a.id = f.axis_id
         LEFT JOIN analytics_axes t ON t.tenant_id = f.tenant_id AND t.id = f.target_axis_id
        WHERE f.tenant_id = $1
        ORDER BY ${FIELDS_ORDER_SQL}`,
      [ctx.tenantId],
    );
    return rows.map((row) => ({
      ...row,
      target_axis_id: row.target_axis_id ?? null,
      target_axis_name: row.target_axis_name ?? null,
      linked_value_count: Number(row.linked_value_count ?? 0),
    }));
  }

  private async findField(ctx: AnalyticsContext, axisId: string, fieldId: string): Promise<LinkedFieldRow> {
    const field = (await this.fields(ctx)).find((row) => row.id === fieldId.toLowerCase() && row.axis_id === axisId.toLowerCase());
    if (!field) throw new NotFoundException('Linked field not found.');
    return field;
  }

  /** The value FOR UPDATE (as a value update locks it) and a field of its dimension. */
  private async lockValueAndField(ctx: AnalyticsContext, valueId: string, fieldId: string) {
    const [value]: Array<{ id: string; axis_id: string }> = await ctx.manager.query(
      `SELECT id, axis_id FROM analytics_categories WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
      [ctx.tenantId, valueId],
    );
    if (!value) throw new NotFoundException('Analytics value not found.');
    const field = (await this.fields(ctx)).find((row) => row.id === String(fieldId).toLowerCase() && row.axis_id === value.axis_id);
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
