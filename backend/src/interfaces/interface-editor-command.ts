import { z } from 'zod';
import { UUID_RE } from '../common/relations/relation-target';

const id = z.string().regex(UUID_RE);
const optional = z.string().nullable();
const title = z.string().trim().min(1);
const fields = z.array(z.record(z.string(), z.unknown()));
const rule = z.strictObject({
  title, rule_key: optional, group_id: id.nullable(), order_index: z.int().nonnegative(),
  lifecycle: z.enum(['active', 'proposed', 'deprecated', 'retired']),
  applies_to_leg_id: id.nullable(), environment_scope: z.array(title).nullable(),
  operation_kind: title, source_bindings: fields, target_bindings: fields,
  condition_text: optional, business_rule_text: optional, middleware_rule_text: optional,
  remarks: optional, example_input: optional, example_output: optional,
  implementation_status: optional, test_status: optional,
});
export const mappingEdit = z.strictObject({
  operation: z.literal('edit_mapping'), interface_id: id, mapping_set_id: id, rule_id: id.nullable(),
  revision: z.int(), value: rule.nullable(), same_inputs: z.literal(true).optional(),
  field_legs: z.strictObject({ source: z.array(id), target: z.array(id), place: id.nullable() }).optional(),
});
export type MappingEdit = z.infer<typeof mappingEdit>;

const specification = z.strictObject({
  trigger_type: title.optional(), integration_pattern: title.optional(), data_format: title.optional(), job_name: optional.optional(),
});
export const settingsEdit = z.strictObject({
  operation: z.literal('edit_flow'), interface_id: id, leg_id: id, settings: specification,
});
export type SettingsEdit = z.infer<typeof settingsEdit>;

export const flowEdit = z.strictObject({
  operation: z.literal('edit_flow'), interface_id: id, leg_id: id.nullable(),
  leg_type: z.enum(['extract', 'load', 'direct', 'transform']),
  flow_label: optional, source_application_id: id.nullable(), target_application_id: id.nullable(),
  from_relay_id: id.nullable(), to_relay_id: id.nullable(),
  // The loads an extraction feeds, or those a new processing step serves.
  input_ids: z.array(id), output_ids: z.array(id).optional(),
  ...specification.shape,
  // A new direct leg can come with others, one per pair, that share its label and settings.
  also: z.array(z.strictObject({ source_application_id: id.toLowerCase(), target_application_id: id.toLowerCase() })).min(1).max(50).optional(),
});
export type FlowEdit = z.infer<typeof flowEdit>;

/** An input or an output leaves the interface. */
export const legRemoval = z.strictObject({
  operation: z.literal('edit_flow'), interface_id: id, leg_id: id.toLowerCase(), remove: z.literal(true),
});
export type LegRemoval = z.infer<typeof legRemoval>;

const messageRoute = z.strictObject({ output_leg_id: id, interface_instance_id: id.nullable() });
export const messageEdit = z.strictObject({
  operation: z.literal('edit_message'), interface_id: id,
  change: z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('create'), name: title.max(160), route: messageRoute.optional() }),
    z.strictObject({ action: z.literal('rename'), name: title.max(160), message_id: id }),
    z.strictObject({ action: z.literal('link'), message_id: id, route: messageRoute }),
    z.strictObject({ action: z.literal('unlink'), message_id: id, route: messageRoute }),
    z.strictObject({ action: z.literal('inherit'), route: messageRoute }),
    z.strictObject({ action: z.literal('delete'), message_id: id }),
  ]),
});
export type MessageEdit = z.infer<typeof messageEdit>;

/** A job of the interface: `update` for every interface that has it; `rename` (name or place) from a flow of this one. */
export const jobEdit = z.strictObject({
  operation: z.literal('edit_job'), interface_id: id.toLowerCase(), job_id: id.toLowerCase(),
  change: z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('update'), fields: z.record(z.string(), z.unknown()) }),
    z.strictObject({ action: z.literal('rename'), fields: z.strictObject({
      name: title.optional(), runner_instance_id: id.nullable().optional(), runner_asset_id: id.nullable().optional() }) }),
    z.strictObject({ action: z.literal('link'), message_id: id.toLowerCase() }),
    z.strictObject({ action: z.literal('unlink'), message_id: id.toLowerCase() }),
  ]),
});
export type JobEdit = z.infer<typeof jobEdit>;

const usageKey = z.union([id, z.string().regex(/^new:\d+$/)]);
export const instanceEdit = z.strictObject({
  operation: z.literal('edit_instance'),
  change: z.record(z.string(), z.unknown()),
  scope: z.array(z.strictObject({ leg_id: id.toLowerCase(), excluded: z.boolean() })).optional(),
  sources: z.array(z.strictObject({ output_binding_id: usageKey, upstream_binding_id: usageKey })).default([]),
});
