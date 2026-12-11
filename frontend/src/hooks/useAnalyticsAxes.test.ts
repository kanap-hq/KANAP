import { describe, expect, it } from 'vitest';
import { analyticsListColumns, axisAppliesTo, axisRequiredFor, buildAnalyticsAxes, isHiddenAxis } from './useAnalyticsAxes';
import { analyticsFieldKey, type AnalyticsAxis } from '../services/analytics';

function axis(partial: Partial<AnalyticsAxis> & Pick<AnalyticsAxis, 'id' | 'code'>): AnalyticsAxis {
  return {
    name: partial.code,
    description: null,
    sort_order: 0,
    applies_to: null,
    required: false,
    status: 'enabled',
    disabled_at: null,
    ...partial,
  };
}

const POOL = axis({ id: 'ax-pool', code: 'cost_pool', name: 'Cost pool', sort_order: 5 });
const NATURE = axis({ id: 'ax-nature', code: 'nature', name: 'Nature', sort_order: 1 });
const ACTIVITY = axis({ id: 'ax-activity', code: 'activity', name: 'activity', sort_order: 5 });
const ORDER = axis({ id: 'ax-order', code: 'order', name: 'Internal order', sort_order: 9, status: 'disabled', disabled_at: '2026-01-01T00:00:00.000Z' });
const LATER = axis({ id: 'ax-later', code: 'later', name: 'Later', sort_order: 9, disabled_at: '2999-01-01T00:00:00.000Z' });

describe('buildAnalyticsAxes', () => {
  it('orders by sort order, then name, then code, whatever the response order', () => {
    const axes = buildAnalyticsAxes([ORDER, ACTIVITY, LATER, POOL, NATURE]);
    expect(axes.axes.map((a) => a.id)).toEqual(['ax-nature', 'ax-activity', 'ax-pool', 'ax-order', 'ax-later']);
  });

  it('keeps the dimensions enabled now in order, a future disable date included', () => {
    const axes = buildAnalyticsAxes([ORDER, ACTIVITY, LATER, POOL, NATURE]);
    expect(axes.enabled.map((a) => a.id)).toEqual(['ax-nature', 'ax-activity', 'ax-pool', 'ax-later']);
    expect(axes.byId.get('ax-order')).toBe(ORDER);
  });

  it('gives the lists one column per enabled dimension, by its id and name, and none of its own', () => {
    const axes = buildAnalyticsAxes([POOL, NATURE, ORDER]);
    expect(analyticsListColumns(axes)).toEqual([
      { field: 'analytics_ax-nature', label: 'Nature', required: false },
      { field: 'analytics_ax-pool', label: 'Cost pool', required: false },
    ]);
    // A tenant without dimensions: no dimension column at all.
    expect(analyticsListColumns(buildAnalyticsAxes([]))).toEqual([]);
  });

  it('carries the load state', () => {
    const loading = buildAnalyticsAxes([], false, false);
    expect(loading.ready).toBe(false);
    const failed = buildAnalyticsAxes([], true, true);
    expect(failed.ready).toBe(true);
    expect(failed.isError).toBe(true);
    expect(failed.axes).toEqual([]);
  });

  it('keeps, with a scope, only the enabled dimensions that apply to its lines, and the full list beside', () => {
    const OPEX_ONLY = axis({ id: 'ax-opex', code: 'opex-only', name: 'Opex only', sort_order: 2, applies_to: 'opex' });
    const CAPEX_ONLY = axis({ id: 'ax-capex', code: 'capex-only', name: 'Capex only', sort_order: 3, applies_to: 'capex' });
    const list = [ORDER, CAPEX_ONLY, ACTIVITY, OPEX_ONLY, POOL, NATURE];
    const opex = buildAnalyticsAxes(list, true, false, undefined, 'opex');
    expect(opex.enabled.map((a) => a.id)).toEqual(['ax-nature', 'ax-opex', 'ax-activity', 'ax-pool']);
    const capex = buildAnalyticsAxes(list, true, false, undefined, 'capex');
    expect(capex.enabled.map((a) => a.id)).toEqual(['ax-nature', 'ax-capex', 'ax-activity', 'ax-pool']);
    // Labels of held values and edit conflicts still find every dimension.
    expect(opex.axes).toHaveLength(6);
    expect(opex.byId.get('ax-capex')).toBe(CAPEX_ONLY);
    // No scope: every enabled dimension, as before.
    expect(buildAnalyticsAxes(list).enabled.map((a) => a.id)).toEqual(['ax-nature', 'ax-opex', 'ax-capex', 'ax-activity', 'ax-pool']);
  });

  it('tells which dimensions apply to a type of line, and which a screen hides', () => {
    expect(axisAppliesTo({ applies_to: null }, 'opex')).toBe(true);
    expect(axisAppliesTo({ applies_to: null }, 'capex')).toBe(true);
    expect(axisAppliesTo({ applies_to: 'opex' }, 'opex')).toBe(true);
    expect(axisAppliesTo({ applies_to: 'opex' }, 'capex')).toBe(false);
    expect(axisAppliesTo({ applies_to: 'capex' }, 'opex')).toBe(false);
    const capex = axis({ id: 'ax-capex', code: 'capex-only', applies_to: 'capex' });
    const opex = buildAnalyticsAxes([POOL, NATURE, ORDER, capex], true, false, undefined, 'opex');
    expect(isHiddenAxis(opex, 'ax-capex')).toBe(true);
    expect(isHiddenAxis(opex, 'ax-order')).toBe(true);
    expect(isHiddenAxis(opex, 'ax-nature')).toBe(false);
    // Unknown (dimensions not loaded): the server decides.
    expect(isHiddenAxis(opex, 'ax-unknown')).toBe(false);
  });

  it('requires a value only on a required dimension, enabled now, for the types it applies to', () => {
    const required = axis({ id: 'ax-req', code: 'req', required: true });
    expect(axisRequiredFor(required, 'opex')).toBe(true);
    expect(axisRequiredFor(required, 'capex')).toBe(true);
    expect(axisRequiredFor({ ...required, required: false }, 'opex')).toBe(false);
    // Another type: not required for it.
    expect(axisRequiredFor({ ...required, applies_to: 'capex' }, 'opex')).toBe(false);
    expect(axisRequiredFor({ ...required, applies_to: 'capex' }, 'capex')).toBe(true);
    // Disabled: the setting stays, ignored; a future disable date still counts as enabled.
    expect(axisRequiredFor({ ...required, status: 'disabled', disabled_at: '2026-01-01T00:00:00.000Z' }, 'opex')).toBe(false);
    expect(axisRequiredFor({ ...required, disabled_at: '2999-01-01T00:00:00.000Z' }, 'opex')).toBe(true);
  });

  it('builds the list field key of a dimension without a colon', () => {
    expect(analyticsFieldKey('ax-nature')).toBe('analytics_ax-nature');
  });
});
