import { describe, expect, it } from 'vitest';
import i18n from '../../../../i18n';
import type { InterfaceBinding, InterfaceMappingGroup } from '../../../../api/endpoints/interfaces';
import { defaultMappingLeg, matches, newRule, origins, path, ruleValues } from './mapping';
import type { Flow } from './flow';

const direct = {
  legs: [{ id: 'one', leg_type: 'direct', source_name: 'Shop', target_name: 'ERP' }],
  deliveries: [{ output_leg_id: 'one', input_leg_ids: ['one'], route: 'direct' }],
} as Flow;
const rules = Array.from({ length: 40 }, (_, i) => ({
  ...newRule([], direct, 'one', i % 2 ? 'items' : 'head', []),
  id: String(i), title: i === 9 ? 'Tax amount' : 'Field ' + i,
  source_bindings: [{ field: i < 2 ? 'head.devise' : (i % 2 ? 'lines[].' : 'head.') + i, meta: { precision: 3 } }],
  target_bindings: [{ path: (i % 2 ? 'items[].' : 'order.') + i }],
  middleware_rule_text: 'convert', condition_text: 'active', environment_scope: ['prod'],
}));

describe('mapping decisions', () => {
  it('finds the same field on both levels of a single direct, by group, title or either path', () => {
    const select = (query: string) => rules.filter(r => matches(i18n.t.bind(i18n), r,
      { title: r.group_id === 'items' ? 'Items' : 'Header' } as InterfaceMappingGroup, direct, query));
    expect(select('devise').map(r => r.group_id)).toEqual(['head', 'items']);
    expect(select('ITEMS devise')).toEqual([rules[1]]);
    expect(select('Tax')).toEqual([rules[9]]);
    expect(select('order.36')).toEqual([rules[36]]);
    expect(select('')).toHaveLength(40);
    expect(direct.deliveries).toHaveLength(1);
  });

  it('suggests roots only in a new rule, with no origin inferred from neighbouring destinations', () => {
    const draft = newRule(rules, direct, 'one', 'items', []);
    expect(path(draft.source_bindings[0])).toBe('lines[].');
    expect(path(draft.target_bindings[0])).toBe('items[].');
    expect(draft.field_legs).toEqual({ source: ['one'], target: ['one'], place: null });
    expect(path(newRule(rules, direct, 'other', 'items', []).source_bindings[0])).toBe('');
    expect(origins(direct, 'other')).toEqual([]);
  });

  it('keeps implementation notes, legacy field keys, extensions, conditions and scope when reclassifying', () => {
    const { source_bindings, target_bindings, middleware_rule_text, condition_text, environment_scope } = rules[1];
    const moved = ruleValues({ ...rules[1], group_id: null });
    expect(moved).toMatchObject({ group_id: null, source_bindings, target_bindings, middleware_rule_text, condition_text, environment_scope });
    expect(moved).not.toHaveProperty('field_legs');
    expect(moved).not.toHaveProperty('id');
  });

  it('suggests a single transformation only when it covers every relevant instance', () => {
    const graph = { ...direct, legs: [{ id: 't', leg_type: 'transform' }] } as Flow;
    const bindings = [{ interface_instance_id: 'p', interface_leg_id: 't', environment: 'prod' },
      { interface_instance_id: 'q', interface_leg_id: 'source', environment: 'qa' }] as InterfaceBinding[];
    expect(defaultMappingLeg(graph, bindings, [])).toBeNull();
    expect(defaultMappingLeg(graph, bindings, ['prod'])).toBe('t');
    expect(defaultMappingLeg({ ...graph, deliveries: [...graph.deliveries, ...graph.deliveries] }, bindings, ['prod'])).toBeNull();
  });
});
