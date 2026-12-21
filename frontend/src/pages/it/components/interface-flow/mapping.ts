import type { TFunction } from 'i18next';
import type { InterfaceBinding, InterfaceMappingRule as Rule, InterfaceMappingGroup as Group } from '../../../../api/endpoints/interfaces';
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

export function defaultMappingLeg(graph: Flow, bindings: InterfaceBinding[], environments: string[]) {
  const transforms = graph.legs.filter(l => l.leg_type === 'transform');
  if (transforms.length !== 1 || graph.deliveries.length !== 1) return null;
  const id = transforms[0].id;
  const scoped = bindings.filter(b => !environments.length || environments.includes(b.environment));
  const covered = new Set(scoped.filter(b => b.interface_leg_id === id).map(b => b.interface_instance_id));
  return scoped.length && scoped.every(b => b.interface_instance_id && covered.has(b.interface_instance_id)) ? id : null;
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
    if (rule.group_id !== group || rule.field_legs?.target[0] !== target) continue;
    for (const field of rule[`${side}_bindings`]) {
      const root = path(field).match(/^[^.]+\./)?.[0];
      if (root) counts.set(root, (counts.get(root) ?? 0) + 1);
    }
  }
  const ranked = [...counts].sort((a,b) => b[1] - a[1]);
  return ranked[0]?.[1] > (ranked[1]?.[1] ?? 0) ? ranked[0][0] : '';
}

export function newRule(rules: Rule[], graph: Flow, target: string, group: string | null, bindings: InterfaceBinding[]): Rule {
  const options = origins(graph, target);
  return {
    id: '', interface_id: '', tenant_id: '', mapping_set_id: '', created_at: '', updated_at: '',
    title: '', rule_key: null, operation_kind: 'direct', lifecycle: 'active', group_id: group,
    order_index: Math.max(0, ...rules.filter(r => r.group_id === group).map(r => r.order_index)) + 1,
    environment_scope: null, applies_to_leg_id: defaultMappingLeg(graph, bindings, []),
    source_bindings: [{ path: prefix(rules, target, group, 'source') }],
    target_bindings: [{ path: prefix(rules, target, group, 'target') }],
    field_legs: { source: [options.length === 1 ? options[0].id : ''], target: [target], place: null },
    condition_text: null, business_rule_text: null, middleware_rule_text: null, remarks: null,
    example_input: null, example_output: null, implementation_status: null, test_status: null,
  };
}

export function ruleValues(rule: Rule) {
  const { id, tenant_id, interface_id, mapping_set_id, created_at, updated_at, field_legs, origin, ...value } = rule;
  return value;
}
