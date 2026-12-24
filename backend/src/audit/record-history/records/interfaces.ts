import type { AuditParentRule } from '../../audit-parent-rules';
import type { RecordHistoryRecord } from '../../record-history.inventory';
import type { HistoryFields } from '../field-rules';
import { hidden, hiddenChanged, listChanged, shown } from '../field-rules';

/**
 * The interface (lot 2, family C): its page, the sets its writers replace as a whole, the rows
 * whose own id is `record_id`, its bindings, mapping sets and attachments, and the allow-list of
 * every label.
 *
 * Two shapes of child:
 * - the sets (`interface_legs`, `interface_owners`, `interface_companies`,
 *   `interface_dependencies`, `interface_key_identifiers`, `interface_data_residency`) and the
 *   whole-set replacement of `interface_links` keep the interface in `record_id`: `childReads`
 *   declares `record`. The single-row link writes keep the link id in `record_id` and name the
 *   interface in their payload: the parent rule reads `interface_id`, and the label is also
 *   declared `record`.
 * - `interface_bindings`, `interface_mapping_sets`, `interface_mapping_groups`,
 *   `interface_mapping_rules` and `interface_attachments` keep their own id in `record_id` and
 *   name the interface in their payload; the parent rule reads `interface_id`.
 * - `interface_jobs` and `interface_job_messages`: one entry in each interface that uses the job, the parent given by the writer.
 * - `interface_instances` and the network links of a binding (`interface_connection_links`) keep their own id in `record_id`: their writer hands the interface
 *   as an explicit parent.
 *
 * The page is closed to a Business Contributor whose applications access is limited: the reference
 * family carries that rule (`closedToScope`), so the record check answers 404 as the page does.
 */
export const interfacesRecord = {
  table: 'interfaces',
  module: 'applications',
  level: 'reader',
  auditLabels: ['interfaces'],
  family: 'interface',
  children: {
    interface_legs: 'set',
    interface_owners: 'set',
    interface_companies: 'set',
    interface_dependencies: 'set',
    interface_key_identifiers: 'set',
    interface_data_residency: 'set',
    interface_links: 'set',
    interface_bindings: 'binding',
    interface_instances: 'interface_instance',
    interface_jobs: 'interface_job',
    interface_job_messages: 'interface_job',
    interface_connection_links: 'link',
    interface_mapping_sets: 'set',
    interface_mapping_groups: 'set',
    interface_mapping_rules: 'set',
    interface_attachments: 'attachment',
  },
  childReads: {
    interface_legs: 'record',
    interface_owners: 'record',
    interface_companies: 'record',
    interface_dependencies: 'record',
    interface_key_identifiers: 'record',
    interface_data_residency: 'record',
    // The whole-set replacement names the interface in `record_id`; the single-row writes name it
    // in the payload and are read by their parent columns.
    interface_links: 'record',
  },
  childRights: { interface_connection_links: { resource: 'infrastructure', level: 'reader' } },
  explicitParentLabels: ['interface_instances', 'interface_connection_links', 'interface_jobs', 'interface_job_messages'],
  exclusions: [
    { table: 'interface_binding_jobs', reason: 'the jobs of a flow are audited with it (jobs)' },
    { table: 'interface_binding_sources', reason: 'upstream choices are audited with the delivery binding' },
    { table: 'interface_message_links', reason: 'message selections are audited on their mapping set' },
    { table: 'interface_mapping_fields', reason: 'positions and application place are audited on their mapping rule' },
    { table: 'interface_leg_contributions', reason: 'internal projection of the audited interface route, no independent public writer' },
    { table: 'interface_delivery_steps', reason: 'internal projection of the audited interface route, no independent public writer' },
    { table: 'interface_instance_companies', reason: 'a local company restriction is written with its interface instance (company_ids)' },
    { table: 'interface_instance_exclusions', reason: 'leg exclusions are audited with the instance' },
  ],
} as const satisfies RecordHistoryRecord;

/**
 * An interface, as its screen names it. The long free-text blocks (rules, use cases, typical data,
 * security notes) stay out: they change rarely and would put a page of prose in one history line.
 * The `*_name` keys beside an id are never copied: the id resolves with the reader's rights.
 */
const INTERFACE_FIELDS: HistoryFields = {
  interface_reference: shown(),
  interface_id: shown(),
  name: shown(),
  business_process_id: shown('business_process'),
  business_purpose: shown(),
  source_application_id: shown('application'),
  target_application_id: shown('application'),
  interface_type: shown(),
  data_category: shown(),
  integration_route_type: shown(),
  lifecycle: shown(),
  criticality: shown(),
  data_class: shown(),
  contains_pii: shown(),
  classification_incomplete: shown(),
  // An id list written by older writers; presented as added or removed applications.
  middleware_application_ids: shown('application'),
  // The flag of a save that changed the middleware applications, rows of their own.
  middleware_applications_changed: listChanged(),
  overview_notes: hidden('long free text, read on the overview'),
  impact_of_failure: hidden('long free text, read on the overview'),
  business_objects: hidden('structured list, read on the overview'),
  main_use_cases: hidden('long free text, read on the overview'),
  functional_rules: hidden('long free text, read on the overview'),
  core_transformations_summary: hidden('long free text, read on the overview'),
  error_handling_summary: hidden('long free text, read on the overview'),
  pii_description: hidden('long free text, read on the overview'),
  typical_data: hidden('long free text, read on the overview'),
  audit_logging: hidden('long free text, read on the overview'),
  security_controls_summary: hidden('long free text, read on the overview'),
  // The names beside the ids: the reference resolves with the reader's rights, never a copy.
  source_application_name: hidden('neighbour name of an id: the reference resolves with the reader\'s rights'),
  target_application_name: hidden('neighbour name of an id: the reference resolves with the reader\'s rights'),
  business_process_name: hidden('neighbour name of an id: the reference resolves with the reader\'s rights'),
  middleware_application_names: hidden('neighbour name of an id: the reference resolves with the reader\'s rights'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** A flow leg, changed through the whole-set replacement of the Flow tab. */
const INTERFACE_LEG_FIELDS: HistoryFields = {
  sources_confirmed: shown(),
  flow_label: shown(),
  flow_inputs: shown(),
  flow_steps: shown(),
  source_application_id: shown('application'),
  target_application_id: shown('application'),
  from_relay_id: shown('application'),
  to_relay_id: shown('application'),
  leg_type: shown(),
  from_role: shown(),
  to_role: shown(),
  trigger_type: shown(),
  integration_pattern: shown(),
  data_format: shown(),
  job_name: shown(),
  order_index: shown(),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** An owner: a named person of the tenant, with the role they hold on the interface. */
const INTERFACE_OWNER_FIELDS: HistoryFields = {
  user_id: shown('user'),
  owner_type: shown(),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
};

/** A company the interface serves. */
const INTERFACE_COMPANY_FIELDS: HistoryFields = {
  company_id: shown('company'),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
};

/** An upstream or downstream interface. */
const INTERFACE_DEPENDENCY_FIELDS: HistoryFields = {
  related_interface_id: shown('interface'),
  direction: shown(),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
};

/** A key identifier pair of the data mapping. */
const INTERFACE_KEY_IDENTIFIER_FIELDS: HistoryFields = {
  source_identifier: shown(),
  destination_identifier: shown(),
  identifier_notes: shown(),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
};

/** A country where the interface's data resides. */
const INTERFACE_DATA_RESIDENCY_FIELDS: HistoryFields = {
  country_iso: shown(),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
};

/** A web link of the interface. */
const INTERFACE_LINK_FIELDS: HistoryFields = {
  kind: shown(),
  description: shown(),
  url: shown(),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
};

/** A job, as its window shows it. An entry is written in each interface that uses it. */
const INTERFACE_JOB_FIELDS: HistoryFields = {
  name: shown(),
  roles: shown(),
  runner_instance_id: shown(),
  runner_asset_id: shown('asset'),
  trigger_type: shown(),
  trigger_details: shown(),
  integration_pattern: shown(),
  data_format: shown(),
  authentication_mode: shown(),
  monitoring_url: shown(),
  source_addresses: shown(),
  target_addresses: shown(),
  notes: shown(),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** A message linked to a job in this interface. Its names make the entry; the ids are links. */
const INTERFACE_JOB_MESSAGE_FIELDS: HistoryFields = {
  job_name: hidden('names the entry'),
  message_name: hidden('presented as the message linked or removed'),
  job_id: hidden('job link'),
  mapping_set_id: hidden('mapping set link'),
  interface_id: hidden('interface link', 'interface'),
  tenant_id: hidden('tenancy'),
};

/**
 * A binding of one flow leg to one environment: its status and its jobs. The endpoints, triggers, job name,
 * authentication, monitoring address and notes are those of the entries written before the jobs carried them;
 * the leg and instance ids are technical links the screen names by their own labels.
 */
const INTERFACE_BINDING_FIELDS: HistoryFields = {
  upstream_sources: hiddenChanged('internal upstream usage references', 'upstreamSourcesChanged'),
  interface_instance_id: hidden('technical parent link, described by the environment'),
  environment: shown(),
  status: shown(),
  jobs: shown(),
  source_endpoint: shown(),
  target_endpoint: shown(),
  trigger_type: shown(),
  integration_pattern: shown(),
  trigger_details: shown(),
  env_job_name: shown(),
  config_leg_type: hidden('role checked against the local leg'),
  produced_format: hidden('technical output snapshot'),
  result_name: hidden('internal treatment result'),
  job_runner_instance_id: shown(),
  job_runner_asset_id: shown('asset'),
  authentication_mode: shown(),
  monitoring_url: shown(),
  env_notes: shown(),
  integration_tool_application_id: shown('application'),
  interface_leg_id: hidden('leg link, named by the Environments screen'),
  source_instance_id: hidden('deployment link, named by the Environments screen'),
  target_instance_id: hidden('deployment link, named by the Environments screen'),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/**
 * A network link of a binding: added or removed as its connection, an update as its note. The
 * binding id is a technical link the screens name.
 */
const INTERFACE_CONNECTION_LINK_FIELDS: HistoryFields = {
  connection_id: shown('connection'),
  notes: shown(),
  interface_binding_id: hidden('binding link, named by the Environments screen'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** An instance of the interface in one attachment: its name, lifecycle and companies. The writer supplies the parent explicitly. */
const INTERFACE_INSTANCE_FIELDS: HistoryFields = {
  message_routes: hiddenChanged('output and instance selection', 'messageRoutesChanged'),
  environment: shown(),
  name: shown(),
  lifecycle: shown(),
  company_ids: shown('company'),
  excluded_leg_ids: hiddenChanged('internal leg references', 'instanceScopeChanged'),
  cause: hidden('operation recorded with the removal'),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** A data-mapping set, switched as a whole from the Data mapping tab. */
const INTERFACE_MAPPING_SET_FIELDS: HistoryFields = {
  name: shown(),
  description: shown(),
  is_default: shown(),
  revision_number: hidden('revision counter'),
  message_routes: hiddenChanged('output and instance selection', 'messageRoutesChanged'),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/**
 * A mapping group of a set. Its title, description and position are the screen's columns; the
 * set and the interface are links. A creation or a removal reads as the group itself.
 */
const INTERFACE_MAPPING_GROUP_FIELDS: HistoryFields = {
  title: shown(),
  description: shown(),
  order_index: shown(),
  mapping_set_id: hidden('mapping set link'),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/**
 * A mapping rule. The short columns of the mapping screen come out as values. The long texts and
 * the structured field lists say that they changed and never copy their content. The group, the
 * leg, the set and the interface are links the screen names itself.
 */
const INTERFACE_MAPPING_RULE_FIELDS: HistoryFields = {
  title: shown(),
  rule_key: shown(),
  order_index: shown(),
  operation_kind: shown(),
  lifecycle: shown(),
  environment_scope: shown(),
  implementation_status: shown(),
  test_status: shown(),
  condition_text: hiddenChanged('mapping rule condition: long text', 'conditionChanged'),
  business_rule_text: hiddenChanged('mapping rule business text: long text', 'businessRuleChanged'),
  middleware_rule_text: hiddenChanged('mapping rule middleware text: long text', 'middlewareRuleChanged'),
  remarks: hiddenChanged('mapping rule remarks: long text', 'remarksChanged'),
  example_input: hiddenChanged('mapping rule example: long text', 'exampleInputChanged'),
  example_output: hiddenChanged('mapping rule example: long text', 'exampleOutputChanged'),
  field_legs: hiddenChanged('field origins, targets and application place', 'fieldAssignmentsChanged'),
  source_bindings: hiddenChanged('structured source fields, read on the mapping screen', 'sourceBindingsChanged'),
  target_bindings: hiddenChanged('structured target fields, read on the mapping screen', 'targetBindingsChanged'),
  group_id: hidden('group link, named by the mapping screen'),
  applies_to_leg_id: hiddenChanged('leg link, named by the mapping screen', 'fieldAssignmentsChanged'),
  mapping_set_id: hidden('mapping set link'),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** An attachment: its name, type and size; its storage keys never come out. */
const INTERFACE_ATTACHMENT_FIELDS: HistoryFields = {
  kind: shown(),
  original_filename: shown(),
  mime_type: shown(),
  size: shown(),
  uploaded_at: hidden('timestamp'),
  stored_filename: hidden('storage detail'),
  storage_path: hidden('storage detail'),
  interface_id: hidden('interface link', 'interface'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
};

/** The allow-lists of the interface's audit labels. */
export const interfacesFields: Readonly<Record<string, HistoryFields>> = {
  interfaces: INTERFACE_FIELDS,
  interface_legs: INTERFACE_LEG_FIELDS,
  interface_owners: INTERFACE_OWNER_FIELDS,
  interface_companies: INTERFACE_COMPANY_FIELDS,
  interface_dependencies: INTERFACE_DEPENDENCY_FIELDS,
  interface_key_identifiers: INTERFACE_KEY_IDENTIFIER_FIELDS,
  interface_data_residency: INTERFACE_DATA_RESIDENCY_FIELDS,
  interface_links: INTERFACE_LINK_FIELDS,
  interface_bindings: INTERFACE_BINDING_FIELDS,
  interface_instances: INTERFACE_INSTANCE_FIELDS,
  interface_jobs: INTERFACE_JOB_FIELDS,
  interface_job_messages: INTERFACE_JOB_MESSAGE_FIELDS,
  interface_connection_links: INTERFACE_CONNECTION_LINK_FIELDS,
  interface_mapping_sets: INTERFACE_MAPPING_SET_FIELDS,
  interface_mapping_groups: INTERFACE_MAPPING_GROUP_FIELDS,
  interface_mapping_rules: INTERFACE_MAPPING_RULE_FIELDS,
  interface_attachments: INTERFACE_ATTACHMENT_FIELDS,
};

/**
 * The audit labels that carry an interface. The migration `1855720000000` copies these labels in
 * SQL on purpose: a migration is frozen and must not import this module
 * (`__tests__/record-history-family-c-migration.integration.spec.ts` compares them).
 *
 * The set labels have no rule: they name the interface in `record_id`. `interface_links` carries
 * the link in `record_id` for a whole-set replacement and the interface in its payload for a
 * single-row write, so the rule only fills the latter.
 *
 * Mapping groups and rules joined the history later. They stay out of `interfacesParentRules`:
 * that object is the frozen copy of `1855720000000`. `interfaceMappingDetailParentRules` is the
 * copy of `1855960000000-audit-log-parent-interface-mappings.ts`.
 */
export const interfacesParentRules: Readonly<Record<string, AuditParentRule>> = {
  interface_links: { parentTable: 'interfaces', from: 'payload', keys: ['interface_id'] },
  interface_bindings: { parentTable: 'interfaces', from: 'payload', keys: ['interface_id'] },
  interface_mapping_sets: { parentTable: 'interfaces', from: 'payload', keys: ['interface_id'] },
  interface_attachments: { parentTable: 'interfaces', from: 'payload', keys: ['interface_id'] },
};

/** Mapping groups and rules: the payload names the interface in `interface_id`. */
export const interfaceMappingDetailParentRules: Readonly<Record<string, AuditParentRule>> = {
  interface_mapping_groups: { parentTable: 'interfaces', from: 'payload', keys: ['interface_id'] },
  interface_mapping_rules: { parentTable: 'interfaces', from: 'payload', keys: ['interface_id'] },
};
