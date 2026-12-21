import type { EntityManager } from 'typeorm';

/**
 * The mapping rules that apply to an interface instance. A rule applies to the instances of its INT
 * whose attachment environment is in its `environment_scope` (null: every environment) and, when it
 * names a leg (`applies_to_leg_id`), to those with a binding on that leg. The rules are read in one
 * set; the rest is computed in memory. Nothing here writes the mappings.
 */

export type MappingRuleScope = {
  id: string;
  interface_id: string;
  mapping_set_id: string;
  title: string;
  rule_key: string | null;
  applies_to_leg_id: string | null;
  environment_scope: string[] | null;
  updated_at: Date;
};

/** For a change of attachment: the rules that apply after and not before, and those that cease to apply. */
export type MappingScopeChange = { applicable: MappingRuleScope[]; inapplicable: MappingRuleScope[] };

/** The instance as the scope reads it: its INT and the legs its bindings use. */
export type MappingScopeInstance = { interface_id: string; leg_ids: readonly string[] };

export async function readMappingRuleScopes(mg: EntityManager, tenantId: string, interfaceIds: readonly string[]): Promise<MappingRuleScope[]> {
  if (!interfaceIds.length) return [];
  return mg.query(
    `SELECT id, interface_id, mapping_set_id, title, rule_key, applies_to_leg_id, environment_scope, updated_at
       FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
      ORDER BY interface_id, mapping_set_id, order_index, id`, [tenantId, interfaceIds],
  );
}

/** The rules that apply to `instance` attached to `environment`. */
export function mappingRulesApplying<T extends Pick<MappingRuleScope, 'interface_id' | 'environment_scope' | 'applies_to_leg_id'>>(
  rules: readonly T[], instance: MappingScopeInstance, environment: string,
): T[] {
  const legs = new Set(instance.leg_ids);
  return rules.filter((rule) => rule.interface_id === instance.interface_id
    && (!rule.environment_scope || rule.environment_scope.includes(environment))
    && (!rule.applies_to_leg_id || legs.has(rule.applies_to_leg_id)));
}

/** The rules a move of `instance` from the attachment `before` to `after` makes applicable, and those it makes inapplicable. */
export function mappingScopeChange(
  rules: readonly MappingRuleScope[], instance: MappingScopeInstance, before: string, after: string,
): MappingScopeChange {
  const was = new Set(mappingRulesApplying(rules, instance, before).map((rule) => rule.id));
  const now = new Set(mappingRulesApplying(rules, instance, after).map((rule) => rule.id));
  return {
    applicable: rules.filter((rule) => now.has(rule.id) && !was.has(rule.id)),
    inapplicable: rules.filter((rule) => was.has(rule.id) && !now.has(rule.id)),
  };
}
