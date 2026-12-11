import { EntityManager } from 'typeorm';
import { ICU_COLLATION } from '../common/list-engine/sql-fragments';
import { isActiveAt } from '../common/status';
import { toIsoOrNull } from '../common/to-iso-or-null';
import { AxisAppliesTo } from './analytics-axis.entity';

/**
 * Analytics dimensions ("axes" in code): the helpers shared by the dimension
 * and value services, the item write gate, the summary engine and the AI.
 * Every query carries an explicit tenant predicate besides RLS. A tenant
 * without dimensions is a normal state: it reads as "no dimensions".
 */

export interface AnalyticsAxisInfo {
  id: string;
  code: string;
  name: string;
  /** The budget lines it applies to: OPEX only, CAPEX only, or both (null). */
  applies_to: AxisAppliesTo | null;
  /** The setting; it applies only while the dimension is enabled, to the types it applies to (`axisRequiredFor`). */
  required: boolean;
  /** Anyone who may modify a line adds a value from the line or the budget file (spec §3.5 of planning/data-scoped-access). */
  open_values: boolean;
  /** The effective state: disabled once the end of validity has passed. */
  status: 'enabled' | 'disabled';
  disabled_at: string | null;
  sort_order: number;
}

/** Engine and grid field key prefix; the key is `analytics_<axis id>` (sort strings split on ':'). */
export const ANALYTICS_FIELD_PREFIX = 'analytics_';
/** CSV header and AI key prefix; the key is `analytics:<axis code>`. */
export const ANALYTICS_CSV_PREFIX = 'analytics:';
/** The values of the lines of each nature: one table since lot Z1 (a line's id says whose values they are). */
export const ANALYTICS_LINK_TABLES = {
  opex: 'spend_item_analytics_values',
  capex: 'spend_item_analytics_values',
} as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function analyticsFieldKey(axisId: string): string {
  return `${ANALYTICS_FIELD_PREFIX}${axisId}`;
}

/**
 * The order of a dimension's values everywhere they are offered (`c` is `analytics_categories`):
 * the manual position, then the name in ICU order (the pickers' and the list engine's text order,
 * whatever the database's own collation), then the id.
 */
export const ANALYTICS_VALUE_ORDER_SQL = `c.sort_order ASC, c.name COLLATE ${ICU_COLLATION} ASC, c.id ASC`;

/** The axis id when the field is `analytics_<uuid>`, else null. */
export function parseAnalyticsFieldKey(field: string): string | null {
  if (typeof field !== 'string' || !field.startsWith(ANALYTICS_FIELD_PREFIX)) return null;
  const id = field.slice(ANALYTICS_FIELD_PREFIX.length);
  return UUID_PATTERN.test(id) ? id : null;
}

/** Whether the dimension applies to the lines of `scope` (null: OPEX and CAPEX lines). */
export function axisAppliesTo(axis: { applies_to?: string | null }, scope: 'opex' | 'capex'): boolean {
  return axis.applies_to == null || axis.applies_to === scope;
}

/**
 * Whether a line of `scope` must hold a value on the dimension: required, enabled (effective
 * status) and applying to that type. A disabled dimension keeps its setting, ignored.
 */
export function axisRequiredFor(
  axis: { required?: boolean; status: string; applies_to?: string | null },
  scope: 'opex' | 'capex',
): boolean {
  return axis.required === true && axis.status === 'enabled' && axisAppliesTo(axis, scope);
}

/** Enabled and not past its end of validity. */
export function isAxisActive(
  axis: { status: string; disabled_at: string | Date | null },
  now: Date = new Date(),
): boolean {
  return String(axis.status ?? '').toLowerCase() !== 'disabled' && isActiveAt(axis.disabled_at, now);
}

/** The tenant's dimensions, disabled included, in display order. */
export async function loadAnalyticsAxes(manager: EntityManager, tenantId: string): Promise<AnalyticsAxisInfo[]> {
  const rows: Array<{
    id: string;
    code: string;
    name: string;
    applies_to: string | null;
    required: boolean;
    open_values: boolean;
    status: string;
    disabled_at: Date | string | null;
    sort_order: number | string;
  }> = await manager.query(
    `SELECT id, code, name, applies_to, required, open_values, status, disabled_at, sort_order
       FROM analytics_axes
      WHERE tenant_id = $1
      ORDER BY sort_order ASC, lower(name) ASC, code ASC, id ASC`,
    [tenantId],
  );
  const now = new Date();
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    applies_to: row.applies_to === 'opex' || row.applies_to === 'capex' ? row.applies_to : null,
    required: row.required === true,
    open_values: row.open_values === true,
    status: isAxisActive(row, now) ? 'enabled' : 'disabled',
    disabled_at: toIsoOrNull(row.disabled_at),
    sort_order: Number(row.sort_order ?? 0),
  }));
}

/** "the Nature dimension". */
export function analyticsAxisPhrase(axis: { name: string }): string {
  return `the ${axis.name} dimension`;
}

/** "The Nature dimension", to open a sentence. */
export function analyticsAxisSubject(axis: { name: string }): string {
  return `The ${axis.name} dimension`;
}
