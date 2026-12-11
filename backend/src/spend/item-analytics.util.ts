import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { isActiveAt } from '../common/status';
import {
  ANALYTICS_LINK_TABLES,
  AnalyticsAxisInfo,
  axisAppliesTo,
  axisRequiredFor,
  loadAnalyticsAxes,
} from '../analytics/analytics-axes.util';

/**
 * The analytics values of OPEX and CAPEX lines: one value per line and
 * dimension, stored in `spend_item_analytics_values` (both natures since lot
 * Z1; the line's id says whose).
 *
 * Resolution is called by the write gate (`item-write.util.ts`); the services
 * apply the resolved changes with `writeItemAnalyticsValues` after the line is
 * saved, in the request transaction. Every query carries its tenant predicate.
 */

export type ItemAnalyticsScope = 'opex' | 'capex';

/** One value of a line, as the detail and the create/update responses return it (dimension order). */
export interface ItemAnalyticsValue {
  axis_id: string;
  axis_code: string;
  axis_name: string;
  category_id: string;
  category_name: string;
}

/** A resolved change of one dimension of a line: a value to set, or null to clear it. */
export interface ItemAnalyticsChange {
  axis_id: string;
  category_id: string | null;
}

const ANALYTICS_VALUES_FIELD = 'analytics_values';

export const DISABLED_VALUE_MESSAGE = 'This value is disabled.';
/** A value named by the write that is not (or no longer) in the tenant. */
export const ANALYTICS_VALUE_NOT_FOUND = 'Analytics value not found.';

type ValueRow = {
  id: string;
  axis_id: string;
  name: string;
  applies_to: string | null;
  status: string;
  disabled_at: Date | string | null;
};

export function isValueActive(row: { status: string; disabled_at: Date | string | null }): boolean {
  return String(row.status ?? '').toLowerCase() !== 'disabled' && isActiveAt(row.disabled_at);
}

/** "the Nature dimension" (in-sentence form). */
export function dimensionPhrase(axis: { name: string }): string {
  return `the ${axis.name} dimension`;
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function disabledDimensionMessage(axis: { name: string }): string {
  return `${capitalized(dimensionPhrase(axis))} is disabled. Enable it or leave it out.`;
}

/** "The Recurrence dimension is for CAPEX lines only. Leave it out." (a dimension of the other line type). */
export function notApplicableDimensionMessage(axis: { name: string; applies_to: 'opex' | 'capex' | null }): string {
  return `${capitalized(dimensionPhrase(axis))} is for ${String(axis.applies_to).toUpperCase()} lines only. Leave it out.`;
}

/** "Abonnements SaaS is for OPEX lines only. Choose a value for CAPEX lines." (a value of the other line type). */
export function notApplicableValueMessage(value: { name: string; applies_to: string | null }, scope: ItemAnalyticsScope): string {
  return `${value.name} is for ${String(value.applies_to).toUpperCase()} lines only. Choose a value for ${scope.toUpperCase()} lines.`;
}

/** "The Menu dimension is required. Choose a value." (a new line without a value, or a held value cleared). */
export function requiredDimensionMessage(axis: { name: string }): string {
  return `${capitalized(dimensionPhrase(axis))} is required. Choose a value.`;
}

/**
 * The dimensions a line of `scope` must hold a value on (`axisRequiredFor`: required, enabled,
 * applying to the type) that have no non-null value in `values` (dimension id → value id), in
 * the order of `axes`. Pure: used by the write gate, the budget file preflight, the AI preview
 * and the line move.
 */
export function missingRequiredDimensions<A extends Pick<AnalyticsAxisInfo, 'id' | 'required' | 'status' | 'applies_to'>>(
  axes: A[],
  values: Map<string, string | null | undefined> | Record<string, string | null | undefined>,
  scope: ItemAnalyticsScope,
): A[] {
  const valueOf = (axisId: string) => (values instanceof Map ? values.get(axisId) : values[axisId]);
  return axes.filter((axis) => axisRequiredFor(axis, scope) && !valueOf(axis.id));
}

/** Whether a value may be chosen on the lines of `scope` (null: OPEX and CAPEX lines). */
export function valueAppliesTo(value: { applies_to?: string | null }, scope: ItemAnalyticsScope): boolean {
  return value.applies_to == null || value.applies_to === scope;
}

/** An id cell: null for null or blank, the lower-cased uuid otherwise; anything else names nothing. */
function idOrNull(value: unknown, notFound: string): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !isUuid(value)) throw new BadRequestException(notFound);
  return value.toLowerCase();
}

/** The line's current value ids on the given dimensions (dimension id → value id). */
async function currentItemValues(
  manager: EntityManager,
  scope: ItemAnalyticsScope,
  tenantId: string,
  itemId: string,
  axisIds: string[],
): Promise<Map<string, string>> {
  const current = new Map<string, string>();
  if (axisIds.length === 0) return current;
  const rows: Array<{ axis_id: string; category_id: string }> = await manager.query(
    `SELECT axis_id::text AS axis_id, category_id::text AS category_id
       FROM ${ANALYTICS_LINK_TABLES[scope]}
      WHERE tenant_id = $1 AND item_id = $2 AND axis_id = ANY($3::uuid[])`,
    [tenantId, itemId, axisIds],
  );
  for (const row of rows) current.set(row.axis_id, row.category_id);
  return current;
}

/**
 * The link changes an item body asks for, checked in the tenant:
 * - `analytics_values: { [axis_id]: category_id | null }`: omitted dimensions
 *   are untouched, null clears one;
 * - a dimension must be the tenant's, enabled and apply to the line's type
 *   (on a disabled one or one of the other type, the line's unchanged value,
 *   or null where it has none, passes as a no-op; the other-type message wins);
 *   a value must be the tenant's and belong to that dimension; a disabled
 *   value, or one restricted to the other line type, is refused unless it is
 *   the line's current one;
 * - a dimension required for the line's type (`axisRequiredFor`): a new line must end with a
 *   value on it, the body naming no dimension included; an existing line may not clear a value
 *   it holds (null where it holds none stays a no-op, and a line lacking a value is never
 *   refused for it on any other change).
 * - `propose` (the write gate's linked values, `item-linked-fill.ts`): given the dimensions the body
 *   names, the values to add on dimensions it does not name. They go through every check above, the
 *   required dimensions and the lock of the values included, as values written by hand.
 * Returns [] when the body names no dimension (a create still checks the required dimensions).
 * Throws a 400 on the first problem.
 */
export async function resolveItemAnalyticsChanges(
  manager: EntityManager,
  scope: ItemAnalyticsScope,
  tenantId: string,
  input: Record<string, unknown>,
  existingItemId: string | null,
  propose?: (written: ReadonlyMap<string, string | null>) => Promise<Record<string, string>>,
): Promise<ItemAnalyticsChange[]> {
  const supplied = (key: string) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;
  const valuesSupplied = supplied(ANALYTICS_VALUES_FIELD);
  const creating = !existingItemId;
  // An update naming no dimension changes none; a create still checks the required ones.
  if (!valuesSupplied && !creating) return [];

  // axis id → requested value.
  const requested = new Map<string, { categoryId: string | null }>();
  if (valuesSupplied) {
    const raw = input[ANALYTICS_VALUES_FIELD];
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BadRequestException('Analytics values must map each dimension to a value or null.');
    }
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (value === undefined) continue;
      const axisId = idOrNull(key, 'Analytics dimension not found.');
      if (!axisId) throw new BadRequestException('Analytics dimension not found.');
      requested.set(axisId, { categoryId: idOrNull(value, 'Analytics value not found.') });
    }
  }

  const axes: AnalyticsAxisInfo[] = await loadAnalyticsAxes(manager, tenantId);
  // A new line must end with a value on every required dimension (the resolved changes are its values).
  const checked = (changes: ItemAnalyticsChange[]): ItemAnalyticsChange[] => {
    if (creating) {
      const values = new Map(changes.map((change) => [change.axis_id, change.category_id]));
      const [missing] = missingRequiredDimensions(axes, values, scope);
      if (missing) throw new BadRequestException(requiredDimensionMessage(missing));
    }
    return changes;
  };
  if (propose && requested.size > 0) {
    const proposed = await propose(new Map(Array.from(requested, ([axisId, request]) => [axisId, request.categoryId])));
    for (const [axisId, categoryId] of Object.entries(proposed)) {
      if (!requested.has(axisId)) requested.set(axisId, { categoryId });
    }
  }
  if (requested.size === 0) return checked([]);

  const axisById = new Map(axes.map((axis) => [axis.id, axis]));
  // Dimensions the line may not change: disabled, or for the other line type.
  const lockedAxisIds: string[] = [];
  for (const axisId of requested.keys()) {
    const axis = axisById.get(axisId);
    if (!axis) throw new BadRequestException('Analytics dimension not found.');
    if (axis.status !== 'enabled' || !axisAppliesTo(axis, scope)) lockedAxisIds.push(axisId);
  }
  if (lockedAxisIds.length > 0) {
    // A client echoing the line's values may name such a dimension: only a real change is refused.
    const current = existingItemId
      ? await currentItemValues(manager, scope, tenantId, existingItemId, lockedAxisIds)
      : new Map<string, string>();
    for (const axisId of lockedAxisIds) {
      if ((current.get(axisId) ?? null) !== requested.get(axisId)!.categoryId) {
        const axis = axisById.get(axisId)!;
        throw new BadRequestException(
          axisAppliesTo(axis, scope) ? disabledDimensionMessage(axis) : notApplicableDimensionMessage(axis),
        );
      }
      requested.delete(axisId);
    }
    if (requested.size === 0) return checked([]);
  }

  if (existingItemId) {
    // A required dimension (never a locked one) cannot lose the value the line holds.
    const clearedRequired = axes.filter((axis) => requested.get(axis.id)?.categoryId === null && axisRequiredFor(axis, scope));
    if (clearedRequired.length > 0) {
      const held = await currentItemValues(manager, scope, tenantId, existingItemId, clearedRequired.map((axis) => axis.id));
      const lost = clearedRequired.find((axis) => held.has(axis.id));
      if (lost) throw new BadRequestException(requiredDimensionMessage(lost));
    }
  }

  const categoryIds = Array.from(new Set(Array.from(requested.values()).map((r) => r.categoryId).filter((id): id is string => !!id)));
  const found = new Map<string, ValueRow & { is_current: boolean }>();
  if (categoryIds.length > 0) {
    // Table names come from ANALYTICS_LINK_TABLES only. FOR KEY SHARE: a value deleted meanwhile
    // makes this read wait, then find nothing (a 400), instead of failing the link insert later.
    const rows: Array<ValueRow & { is_current: boolean }> = await manager.query(
      `SELECT c.id::text AS id, c.axis_id::text AS axis_id, c.name, c.applies_to, c.status::text AS status, c.disabled_at,
              EXISTS (
                SELECT 1 FROM ${ANALYTICS_LINK_TABLES[scope]} v
                 WHERE v.tenant_id = c.tenant_id AND v.item_id = $3::uuid AND v.axis_id = c.axis_id AND v.category_id = c.id
              ) AS is_current
         FROM analytics_categories c
        WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])
          FOR KEY SHARE OF c`,
      [tenantId, categoryIds, existingItemId],
    );
    for (const row of rows) found.set(row.id, row);
  }

  const changes: ItemAnalyticsChange[] = [];
  for (const axis of axes) {
    const request = requested.get(axis.id);
    if (!request) continue;
    if (!request.categoryId) {
      changes.push({ axis_id: axis.id, category_id: null });
      continue;
    }
    const value = found.get(request.categoryId);
    if (!value) throw new BadRequestException(ANALYTICS_VALUE_NOT_FOUND);
    if (value.axis_id !== axis.id) throw new BadRequestException(`${value.name} is not a value of ${dimensionPhrase(axis)}.`);
    if (!value.is_current && !isValueActive(value)) throw new BadRequestException(DISABLED_VALUE_MESSAGE);
    if (!value.is_current && !valueAppliesTo(value, scope)) throw new BadRequestException(notApplicableValueMessage(value, scope));
    changes.push({ axis_id: axis.id, category_id: value.id });
  }
  return checked(changes);
}

/** Applies resolved changes to one line: one upsert for the values set, one delete for the dimensions cleared. */
export async function writeItemAnalyticsValues(
  manager: EntityManager,
  scope: ItemAnalyticsScope,
  tenantId: string,
  itemId: string,
  changes: ItemAnalyticsChange[],
): Promise<void> {
  const table = ANALYTICS_LINK_TABLES[scope];
  const sets = changes.filter((change) => !!change.category_id);
  const clears = changes.filter((change) => !change.category_id).map((change) => change.axis_id);
  if (sets.length > 0) {
    await manager.query(
      `INSERT INTO ${table} (tenant_id, item_id, axis_id, category_id)
       SELECT $1, $2, x.axis_id, x.category_id
         FROM unnest($3::uuid[], $4::uuid[]) AS x(axis_id, category_id)
       ON CONFLICT (tenant_id, item_id, axis_id)
       DO UPDATE SET category_id = EXCLUDED.category_id, updated_at = now()
       WHERE ${table}.category_id IS DISTINCT FROM EXCLUDED.category_id`,
      [tenantId, itemId, sets.map((change) => change.axis_id), sets.map((change) => change.category_id)],
    );
  }
  if (clears.length > 0) {
    await manager.query(
      `DELETE FROM ${table} WHERE tenant_id = $1 AND item_id = $2 AND axis_id = ANY($3::uuid[])`,
      [tenantId, itemId, clears],
    );
  }
}

/** The values of the given lines (every dimension holding one, disabled ones included), in dimension order. */
export async function loadItemAnalyticsValues(
  manager: EntityManager,
  scope: ItemAnalyticsScope,
  tenantId: string,
  itemIds: string[],
): Promise<Map<string, ItemAnalyticsValue[]>> {
  const result = new Map<string, ItemAnalyticsValue[]>();
  const ids = Array.from(new Set(itemIds.filter(Boolean)));
  if (ids.length === 0) return result;
  const rows: Array<ItemAnalyticsValue & { item_id: string }> = await manager.query(
    `SELECT v.item_id::text AS item_id, v.axis_id::text AS axis_id, ax.code AS axis_code, ax.name AS axis_name,
            v.category_id::text AS category_id, c.name AS category_name
       FROM ${ANALYTICS_LINK_TABLES[scope]} v
       JOIN analytics_axes ax ON ax.tenant_id = v.tenant_id AND ax.id = v.axis_id
       JOIN analytics_categories c ON c.tenant_id = v.tenant_id AND c.id = v.category_id
      WHERE v.tenant_id = $1 AND v.item_id = ANY($2::uuid[])
      ORDER BY ax.sort_order ASC, lower(ax.name) ASC, ax.code ASC, ax.id ASC`,
    [tenantId, ids],
  );
  for (const { item_id, ...value } of rows) {
    const list = result.get(item_id) ?? [];
    list.push(value);
    result.set(item_id, list);
  }
  return result;
}

/** The analytics fields of an audit snapshot: values by dimension id. */
export function itemAnalyticsAuditFields(values: ItemAnalyticsValue[]) {
  return {
    analytics_values: Object.fromEntries(values.map((value) => [value.axis_id, value.category_id])),
  };
}
