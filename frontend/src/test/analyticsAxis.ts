import type { AnalyticsAxis } from '../services/analytics';

/**
 * A dimension of a test's analytics list: named by its id, at the first position of the order, enabled and
 * applying to both line natures. `patch` replaces any of those fields.
 */
export function axis(id: string, patch: Partial<AnalyticsAxis>): AnalyticsAxis {
  return { id, code: id, name: id, description: null, sort_order: 0, applies_to: null, required: false, status: 'enabled', disabled_at: null, ...patch };
}
