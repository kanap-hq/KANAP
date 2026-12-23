import type { TFunction } from 'i18next';
import type { InterfaceMappingRule as Rule, InterfaceMappingGroup as Group } from '../../../../api/endpoints/interfaces';
import { foldText } from '../../../../utils/foldText';
import { editor, legName, type Flow } from './flow';

export const mapping = 'it:workspace.interface.mapping.';
export const operations = ['direct', 'transform', 'lookup', 'split', 'merge', 'filter', 'default'];
export const operationName = (t: TFunction, op: string) => operations.includes(op) ? t(mapping + 'operations.' + op) : op;
export const groupName = (t: TFunction, group?: Group) => {
  const title = group?.title.trim().toLowerCase();
  return !group ? t(mapping + 'ungrouped') : title === 'head' || title === 'item' ? t(editor + title) : group.title;
};
export const isDefault = (group: Group) => ['head', 'item'].includes(group.title.trim().toLowerCase());
export const pathKeys = ['path', 'field', 'name', 'key', 'label', 'source', 'target'];
export const typeKeys = ['type', 'data_type', 'datatype'];
type Field = Record<string, unknown>;
export const fieldKey = (f: Field, keys: string[]) => keys.find(k => typeof f[k] === 'string' && String(f[k]).trim()) || keys[0];
export const path = (f: Field) => String(f[fieldKey(f, pathKeys)] ?? '');
export function matches(t: TFunction, rule: Rule, group: Group | undefined, graph: Flow, search: string) {
  const names = [...rule.field_legs?.source ?? [], ...rule.field_legs?.target ?? []]
    .map(id => legName(t, graph.legs.find(l => l.id === id)));
  const text = foldText([rule.title, group?.title, groupName(t, group), rule.rule_key, operationName(t, rule.operation_kind),
    rule.remarks, rule.condition_text, ...names, ...rule.source_bindings.map(path), ...rule.target_bindings.map(path)].join(' '));
  return foldText(search.trim()).split(/\s+/).every(word => text.includes(word));
}

export type Side = 'source' | 'target';
export function origins(graph: Flow, target: string) {
  return graph.legs.filter(l => l.leg_type === 'direct' && l.id === target
    || l.leg_type === 'extract' && graph.legs.some(o => o.id === target && o.leg_type === 'load'));
}

// Suggest the most frequent collection or root in this group and destination.
// A move or duplicate never goes through this function.
export function prefix(rules: Rule[], target: string, group: string | null, side: Side) {
  const counts = new Map<string, number>();
  for (const rule of rules) {
    if (rule.group_id !== group || (rule.field_legs?.target[0] ?? '') !== target) continue;
    for (const field of rule[`${side}_bindings`]) {
      const root = path(field).match(/^[^.]+\./)?.[0];
      if (root) counts.set(root, (counts.get(root) ?? 0) + 1);
    }
  }
  const ranked = [...counts].sort((a,b) => b[1] - a[1]);
  return ranked[0]?.[1] > (ranked[1]?.[1] ?? 0) ? ranked[0][0] : '';
}

export function newRule(rules: Rule[], graph: Flow, target: string, group: string | null): Rule {
  const options = origins(graph, target);
  const inputIds = graph.deliveries.find(d => d.output_leg_id === target)?.input_leg_ids ?? [];
  const sources = options.filter(l => inputIds.includes(l.id));
  return {
    id: '', interface_id: '', tenant_id: '', mapping_set_id: '', created_at: '', updated_at: '',
    title: '', rule_key: null, operation_kind: 'direct', lifecycle: 'active', group_id: group,
    order_index: Math.max(0, ...rules.filter(r => r.group_id === group).map(r => r.order_index)) + 1,
    environment_scope: null, applies_to_leg_id: null,
    source_bindings: [{ path: prefix(rules, target, group, 'source') }],
    target_bindings: [{ path: prefix(rules, target, group, 'target') }],
    field_legs: { source: [sources.length === 1 ? sources[0].id : ''], target: [sources.length ? target : ''], place: null },
    condition_text: null, business_rule_text: null, middleware_rule_text: null, remarks: null,
    example_input: null, example_output: null, implementation_status: null, test_status: null,
  };
}

export function ruleValues(rule: Rule) {
  const { id, tenant_id, interface_id, mapping_set_id, created_at, updated_at, field_legs, origin, ...value } = rule;
  return value;
}
