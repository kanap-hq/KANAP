import { api } from '../client';

/**
 * Interface binding used to select mapping environments
 */
export interface InterfaceBinding {
  interface_instance_id?: string | null;
  interface_leg_id?: string | null;
  id: string;
  interface_id: string;
  environment: 'prod' | 'pre_prod' | 'qa' | 'test' | 'dev' | 'sandbox';
  source_instance_id?: string | null;
  target_instance_id?: string | null;
  status: string;
  endpoint_url?: string | null;
  authentication_method?: string | null;
  job_name?: string | null;
  schedule?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface InterfaceMappingSet {
  id: string;
  tenant_id: string;
  interface_id: string;
  name: string;
  description?: string | null;
  is_default: boolean;
  revision_number: number;
  created_at: string;
  updated_at: string;
}

export interface InterfaceMappingGroup {
  id: string;
  tenant_id: string;
  interface_id: string;
  mapping_set_id: string;
  title: string;
  description?: string | null;
  order_index: number;
  created_at: string;
  updated_at: string;
}

export interface InterfaceMappingRule {
  origin?: 'assigned' | 'suggested' | 'unresolved';
  field_legs?: { source: string[]; target: string[]; place: string | null } | null;
  id: string;
  tenant_id: string;
  interface_id: string;
  mapping_set_id: string;
  group_id?: string | null;
  rule_key?: string | null;
  title: string;
  order_index: number;
  applies_to_leg_id?: string | null;
  operation_kind: string;
  lifecycle: string;
  environment_scope?: string[] | null;
  source_bindings: Array<Record<string, unknown>>;
  target_bindings: Array<Record<string, unknown>>;
  condition_text?: string | null;
  business_rule_text?: string | null;
  middleware_rule_text?: string | null;
  remarks?: string | null;
  example_input?: string | null;
  example_output?: string | null;
  implementation_status?: string | null;
  test_status?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateInterfaceMappingGroupInput {
  title: string;
  description?: string | null;
  order_index?: number;
}

export type UpdateInterfaceMappingGroupInput = Partial<CreateInterfaceMappingGroupInput>;

export interface CreateInterfaceMappingRuleInput {
  group_id?: string | null;
  rule_key?: string | null;
  title: string;
  order_index?: number;
  applies_to_leg_id?: string | null;
  operation_kind?: string | null;
  lifecycle?: string | null;
  environment_scope?: string[] | null;
  source_bindings?: Array<Record<string, unknown>>;
  target_bindings?: Array<Record<string, unknown>>;
  condition_text?: string | null;
  business_rule_text?: string | null;
  middleware_rule_text?: string | null;
  remarks?: string | null;
  example_input?: string | null;
  example_output?: string | null;
  implementation_status?: string | null;
  test_status?: string | null;
}

export type UpdateInterfaceMappingRuleInput = Partial<CreateInterfaceMappingRuleInput>;

/**
 * Interfaces API endpoints
 */
export const interfacesApi = {
  /**
   * Mapping needs every occurrence, including repeated uses of a restored leg.
   */
  getBindings: (id: string): Promise<{ items: InterfaceBinding[] }> =>
    api.get<{ items: InterfaceBinding[] }>(`/interfaces/${id}/bindings`, { params: { view: 'usages' } }),

  /**
   * List mapping sets for an interface
   */
  listMappingSets: (interfaceId: string): Promise<{ items: InterfaceMappingSet[] }> =>
    api.get<{ items: InterfaceMappingSet[] }>(`/interfaces/${interfaceId}/mapping-sets`),

  /**
   * List mapping groups for a mapping set
   */
  listMappingGroups: (mappingSetId: string): Promise<{ items: InterfaceMappingGroup[] }> =>
    api.get<{ items: InterfaceMappingGroup[] }>(`/interfaces/mapping-sets/${mappingSetId}/groups`),

  /**
   * Create a mapping group
   */
  createMappingGroup: (mappingSetId: string, data: CreateInterfaceMappingGroupInput): Promise<InterfaceMappingGroup> =>
    api.post<InterfaceMappingGroup, CreateInterfaceMappingGroupInput>(`/interfaces/mapping-sets/${mappingSetId}/groups`, data),

  /**
   * Update a mapping group
   */
  updateMappingGroup: (groupId: string, data: UpdateInterfaceMappingGroupInput): Promise<InterfaceMappingGroup> =>
    api.patch<InterfaceMappingGroup, UpdateInterfaceMappingGroupInput>(`/interfaces/mapping-groups/${groupId}`, data),

  /**
   * Delete a mapping group
   */
  deleteMappingGroup: (groupId: string): Promise<{ deleted: boolean }> =>
    api.delete<{ deleted: boolean }>(`/interfaces/mapping-groups/${groupId}`),

  /**
   * List mapping rules for a mapping set
   */
  listMappingRules: (mappingSetId: string, groupId?: string | null): Promise<{ items: InterfaceMappingRule[] }> =>
    api.get<{ items: InterfaceMappingRule[] }>(`/interfaces/mapping-sets/${mappingSetId}/rules`, {
      params: groupId === undefined ? undefined : { group_id: groupId },
    }),

  getMappingRule: (id: string): Promise<InterfaceMappingRule> =>
    api.get<InterfaceMappingRule>(`/interfaces/mapping-rules/${id}`),

  /**
   * Create a mapping rule
   */
  createMappingRule: (mappingSetId: string, data: CreateInterfaceMappingRuleInput): Promise<InterfaceMappingRule> =>
    api.post<InterfaceMappingRule, CreateInterfaceMappingRuleInput>(`/interfaces/mapping-sets/${mappingSetId}/rules`, data),

  /**
   * Update a mapping rule
   */
  updateMappingRule: (ruleId: string, data: UpdateInterfaceMappingRuleInput): Promise<InterfaceMappingRule> =>
    api.patch<InterfaceMappingRule, UpdateInterfaceMappingRuleInput>(`/interfaces/mapping-rules/${ruleId}`, data),

  /**
   * Delete a mapping rule
   */
  deleteMappingRule: (ruleId: string): Promise<{ deleted: boolean }> =>
    api.delete<{ deleted: boolean }>(`/interfaces/mapping-rules/${ruleId}`),
};
