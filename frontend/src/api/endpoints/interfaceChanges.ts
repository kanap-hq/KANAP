import { api } from '../client';

/**
 * The commands of the interface model (`/interfaces/changes/*`): a preview that writes nothing,
 * then its application with the preview's fingerprint. Instances are written through these two
 * routes too (`create_instance`, `update_instance`, `delete_instance`). The types follow the
 * server's commands and previews field by field.
 */

/**
 * A refusal of the effect: a preview lists them. An apply answers 400 with the first one and
 * `blockers`, except a deployment's environment change: 409 `deployment_environment_taken`, without `blockers`.
 */
export type InterfaceChangeBlocker = { code: string; message: string; params: Record<string, unknown> };

/** What every preview carries. */
export type InterfaceChangePreviewBase = {
  blockers: InterfaceChangeBlocker[];
  requires_confirmation: boolean;
  fingerprint: string;
};

// ---- Instances and their private bindings

type BindingValueField = 'status' | 'source_endpoint' | 'target_endpoint' | 'trigger_details' | 'env_job_name'
  | 'authentication_mode' | 'monitoring_url' | 'env_notes' | 'integration_tool_application_id';
export type InterfaceBindingValues = Partial<Record<BindingValueField, string | null>>;
type BindingEnd = 'source_instance_id' | 'target_instance_id';
/** A private binding names its two deployments and its values; a binding on a shared configuration names it alone (400 otherwise). */
export type InterfaceBindingInput =
  | (InterfaceBindingValues & { interface_leg_id: string; source_instance_id: string; target_instance_id: string; shared_config_id?: never })
  | ({ interface_leg_id: string; shared_config_id: string } & Partial<Record<BindingValueField | BindingEnd, never>>);
export type InterfaceBindingEdit = InterfaceBindingValues & { interface_binding_id: string; source_instance_id?: string; target_instance_id?: string };

export type InterfaceInstanceCommand =
  | { operation: 'create_instance'; interface_id: string; environment: string; name?: string | null; lifecycle?: string;
      company_ids?: string[]; bindings: InterfaceBindingInput[] }
  | { operation: 'update_instance'; interface_instance_id: string; environment?: string; name?: string | null; company_ids?: string[] }
  | { operation: 'delete_instance'; interface_instance_id: string }
  | ({ operation: 'create_binding'; interface_instance_id: string; environment?: string } & InterfaceBindingInput)
  | { operation: 'create_bindings'; interface_instance_id: string; environment?: string; bindings: InterfaceBindingInput[] }
  | ({ operation: 'update_binding'; environment?: string } & InterfaceBindingEdit)
  | { operation: 'update_bindings'; interface_instance_id: string; environment?: string; bindings: InterfaceBindingEdit[] }
  | { operation: 'delete_binding'; interface_binding_id: string }
  | { operation: 'reclassify_instance'; interface_instance_id: string; environment: string; name?: string | null; company_ids?: string[] };

/** The environments of a binding and its two flags; null when an environment is unknown. */
export type PathBindingEnvironments = {
  id: string;
  interface_leg_id: string;
  source_instance_id: string;
  target_instance_id: string;
  source_environment: string | null;
  target_environment: string | null;
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
};
export type EnvironmentGap = {
  binding_id: string;
  change: 'created' | 'changed' | 'removed';
  before: PathBindingEnvironments | null;
  after: PathBindingEnvironments | null;
};
export type PathSignal =
  | { code: 'INTERFACE_PATH_MISSING_RELAY'; binding_ids: [extract: string, load: string] }
  | { code: 'INTERFACE_PATH_INCOMPLETE'; interface_leg_ids: string[] };
export type InterfaceInstanceLabelSignal = { code: 'INTERFACE_INSTANCE_LABEL_AMBIGUOUS'; interface_instance_ids: string[] };
export type MappingRuleScope = {
  id: string;
  interface_id: string;
  mapping_set_id: string;
  title: string;
  rule_key: string | null;
  applies_to_leg_id: string | null;
  environment_scope: string[] | null;
  updated_at: string;
};
export type InterfaceChangeItem = { table: 'interface_instances' | 'interface_bindings' | 'interface_connection_links'; id: string };

export type InterfaceInstanceChangePreview = InterfaceChangePreviewBase & {
  command: InterfaceInstanceCommand;
  creates: InterfaceChangeItem[];
  removes: InterfaceChangeItem[];
  usages: PathBindingEnvironments[];
  signals: Array<PathSignal | InterfaceInstanceLabelSignal>;
  gaps: { created: EnvironmentGap[]; changed: EnvironmentGap[]; removed: EnvironmentGap[] };
  /** `reclassify_instance` only. */
  mapping_rules?: { applicable: MappingRuleScope[]; inapplicable: MappingRuleScope[] };
};

/** The instance an instance command answers (null once removed); the reads of the model type the rest. */
export type InterfaceInstanceResult = {
  id: string; interface_id: string; name: string | null; environment: string; lifecycle: string | null;
} | null;

// ---- Shared definitions and configurations

type ConfigurationValues = InterfaceBindingValues;
type LegProperty = 'trigger_type' | 'integration_pattern' | 'data_format' | 'job_name';

export type InterfaceSharingCommand =
  | { operation: 'create_shared_leg'; name: string; leg_type: 'extract' | 'load'; business_application_id: string;
      middleware_application_id: string; trigger_type: string; integration_pattern: string; data_format: string; job_name?: string | null }
  | ({ operation: 'create_shared_config'; shared_leg_id: string; source_instance_id: string; target_instance_id: string } & ConfigurationValues)
  | { operation: 'promote_leg'; interface_leg_id: string; name?: string | null; binding_ids?: string[] }
  | { operation: 'attach_leg'; interface_leg_id: string; shared_leg_id: string }
  /** A stored cell, or an empty cell named by its instance and its leg. */
  | { operation: 'attach_binding'; shared_config_id: string; interface_binding_id: string; interface_instance_id?: never; interface_leg_id?: never }
  | { operation: 'attach_binding'; shared_config_id: string; interface_instance_id: string; interface_leg_id: string; interface_binding_id?: never }
  | { operation: 'promote_binding'; interface_binding_id: string }
  | { operation: 'detach_binding'; interface_binding_id: string }
  | { operation: 'detach_leg'; interface_leg_id: string }
  | { operation: 'delete_shared_config'; shared_config_id: string }
  | { operation: 'delete_shared_leg'; shared_leg_id: string }
  | ({ operation: 'update_shared_leg'; shared_leg_id: string } & Partial<Record<'name' | LegProperty, string | null>>)
  | ({ operation: 'update_shared_config'; shared_config_id: string; source_instance_id?: string; target_instance_id?: string } & ConfigurationValues)
  | { operation: 'create_shared_link'; shared_config_id: string; connection_id: string; notes?: string | null }
  | { operation: 'delete_shared_link'; interface_connection_link_id: string };

export type InterfaceSharingItem = {
  table: 'interface_shared_legs' | 'interface_shared_configs' | 'interface_legs' | 'interface_bindings' | 'interface_connection_links';
  id: string;
};
export type InterfaceSharingChangePreview = InterfaceChangePreviewBase & {
  command: InterfaceSharingCommand;
  creates: InterfaceSharingItem[];
  updates: InterfaceSharingItem[];
  removes: InterfaceSharingItem[];
  scope: {
    interface_ids: string[];
    interface_instances: Array<{ id: string; interface_id: string; environment: string }>;
    environments: string[];
    interface_count: number;
    interface_instance_count: number;
    environment_count: number;
  };
  differences: Array<{ table: 'interface_legs' | 'interface_bindings'; id: string; field: string; before: string | null; after: string | null }>;
  /** What a replacement drops; `connection_ids` only for an Infrastructure reader. */
  losses: Array<{ interface_binding_id: string; fields: Array<BindingValueField | 'job_runner'>; connection_ids: string[] | null; connection_count: number }>;
  gaps: Array<{ interface_instance_id: string; gaps: EnvironmentGap[] }>;
  links_to_check: Array<{ table: 'interface_connection_links'; id: string }>;
};
export type InterfaceSharingResult = Pick<InterfaceSharingChangePreview, 'creates' | 'updates' | 'removes'>;

// ---- Route of an interface

export type InterfaceRouteChangeCommand = {
  operation: 'change_interface_route';
  interface_id: string;
  integration_route_type?: 'direct' | 'via_middleware';
  source_application_id?: string;
  target_application_id?: string;
  middleware_application_ids?: string[];
  /** Mapping rule id: type of the leg of the new route it moves to. */
  mapping_rule_legs?: Record<string, string>;
};
export type InterfaceRouteChangeItem = {
  table: 'interface_instances' | 'interface_bindings' | 'interface_connection_links' | 'interface_mapping_rules' | 'interface_legs';
  id: string;
  shared?: boolean;
  leg_type?: string;
};
export type InterfaceRouteChangePreview = InterfaceChangePreviewBase & {
  /** The server's copy of the command, without `operation`. */
  command: Omit<InterfaceRouteChangeCommand, 'operation'>;
  route_changed: boolean;
  removes: InterfaceRouteChangeItem[];
  updates: InterfaceRouteChangeItem[];
  /** `ids` only for an Infrastructure reader. */
  connections_unlinked: { ids: string[] | null; count: number };
};
export type InterfaceRouteChangeResult = { creates: InterfaceRouteChangeItem[]; updates: InterfaceRouteChangeItem[]; removes: InterfaceRouteChangeItem[] };

// ---- Environment of a deployment

export type DeploymentEnvironmentCommand = { operation: 'change_deployment_environment'; app_instance_id: string; environment: string };
export type DeploymentEnvironmentChangePreview = InterfaceChangePreviewBase & {
  command: DeploymentEnvironmentCommand;
  deployment: { id: string; application_id: string; environment: { before: string; after: string } };
  usages: Array<{
    interface_binding_id: string;
    interface_id: string;
    interface_instance_id: string;
    environment: string;
    shared_config_id: string | null;
    before: PathBindingEnvironments;
    after: PathBindingEnvironments;
    gap: EnvironmentGap['change'] | null;
  }>;
  configurations: Array<{
    id: string; shared_leg_id: string; source_instance_id: string; target_instance_id: string;
    environments: { before: Array<string | null>; after: Array<string | null> };
    usage_count: number;
  }>;
  links_to_check: Array<{ table: 'interface_connection_links'; id: string }>;
};
/** The deployment the command answers; the deployment reads type the rest. */
export type DeploymentEnvironmentResult = { id: string; application_id: string; environment: string; name: string | null };

// ---- Series of interfaces from a model

type Ends = { source_instance_id: string; target_instance_id: string };
/** Its two deployments, a shared configuration, or a binding of the model whose configuration it uses. */
export type InterfaceSeriesBinding = { leg_type: 'direct' | 'extract' | 'transform' | 'load' }
  & (Ends | { shared_config_id: string } | { model_binding_id: string });
/** A new instance (its environment), or an existing instance of the row's interface to complete. */
export type InterfaceSeriesInstance =
  | { environment: string; name?: string | null; lifecycle?: string; bindings: InterfaceSeriesBinding[] }
  | { interface_instance_id: string; bindings: InterfaceSeriesBinding[] };
/** An interface to complete (`interface_id`), or a new one with its name and an optional business code. */
export type InterfaceSeriesRow = { source_application_id: string; target_application_id: string; instances?: InterfaceSeriesInstance[] }
  & ({ interface_id: string } | { name: string; business_code?: string });
export type SeriesCopies = {
  operation: 'create_interface_series'; interface_id: string; side: 'sources' | 'targets'; model_leg_id: string;
  rows: Array<{ application_id: string; name: string; deployments: Array<{ from: string; to: string }> }>;
};
export type InterfaceSeriesCommand = SeriesCopies | SimpleSeriesCommand;
export type SimpleSeriesCommand = {
  operation: 'create_interface_series'; interface_id: string; side: 'sources' | 'targets'; share_leg?: boolean; rows: InterfaceSeriesRow[];
};
type SeriesInstanceRef = { id: string; environment: string };
/** One row as the preview shows it (what the series creates has no id yet) and the confirmation returns it. */
export type InterfaceSeriesRowOutcome = {
  row: number;
  interface: { id: string | null; interface_reference: string | null; created: boolean };
  instances: Array<{
    id: string | null; environment: string; name: string | null; created: boolean; signals: string[]; excluded?: string[];
    bindings: Array<{
      treatment?: string | null; leg_type: string | null; shared_config_id: string | null; shared: boolean; source_environment: string | null; target_environment: string | null;
      source_application_name: string | null; target_application_name: string | null;
      cross_environment: boolean | null; outside_interface_instance_environment: boolean | null;
    }>;
  }>;
  /** A completed interface whose kept leg becomes shared: the values it takes and every instance of it. */
  shared_leg_change: { differences: Array<{ field: string; before: string | null; after: string | null }>; interface_instances: SeriesInstanceRef[] } | null;
  /** `environment` null: a leg of a new interface to describe; else a leg to bind in that instance (`interface_instance_id` null for one the series creates). */
  to_complete: Array<{ interface_instance_id: string | null; environment: string | null; leg_type: string }>;
  not_copied: string[];
};
export type InterfaceSeriesPreview = InterfaceChangePreviewBase & {
  command: InterfaceSeriesCommand;
  /** With `share_leg`: the model's kept leg, promoted by this series or already shared, and what the promotion reaches. */
  shared_leg: {
    id: string | null; promoted: boolean; model_binding_ids: string[]; interface_instances: SeriesInstanceRef[];
    links_moved: Array<{ model_binding_id: string; link_count: number }>;
  } | null;
  rows: InterfaceSeriesRowOutcome[];
};
export type InterfaceSeriesResult = { shared_leg_id: string | null; rows: InterfaceSeriesRowOutcome[] };

// ---- One command, its preview and its result

export type InterfaceChangeCommand =
  InterfaceInstanceCommand | InterfaceSharingCommand | InterfaceRouteChangeCommand | DeploymentEnvironmentCommand | InterfaceSeriesCommand;

export type InterfaceChangePreviewOf<C extends InterfaceChangeCommand> =
  C extends InterfaceInstanceCommand ? InterfaceInstanceChangePreview
    : C extends InterfaceSharingCommand ? InterfaceSharingChangePreview
      : C extends InterfaceRouteChangeCommand ? InterfaceRouteChangePreview
        : C extends InterfaceSeriesCommand ? InterfaceSeriesPreview
          : DeploymentEnvironmentChangePreview;

export type InterfaceChangeResultOf<C extends InterfaceChangeCommand> =
  C extends InterfaceInstanceCommand ? InterfaceInstanceResult
    : C extends InterfaceSharingCommand ? InterfaceSharingResult
      : C extends InterfaceRouteChangeCommand ? InterfaceRouteChangeResult
        : C extends InterfaceSeriesCommand ? InterfaceSeriesResult
          : DeploymentEnvironmentResult;

/** The 409 codes whose body carries the new preview. */
export const INTERFACE_CHANGE_CONFIRMATION_REQUIRED = 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED';
export const INTERFACE_CHANGE_PREVIEW_CHANGED = 'INTERFACE_CHANGE_PREVIEW_CHANGED';

type CallOptions = { signal?: AbortSignal };
/** A series' confirmation carries its idempotency key (a UUID): the same key and command answer the first result. */
type ApplyOptions = CallOptions & { idempotencyKey?: string };

/** A command with no fingerprint key at all when none is given (the server reads `null` the same). */
const withFingerprint = <T extends object>(body: T, fingerprint?: string | null) => (fingerprint ? { ...body, fingerprint } : body);

/** An answer with an empty body (an instance gone) reads as null. */
const orNull = <T>(data: T | ''): T | null => (data === '' ? null : data);

export function previewInterfaceChange<C extends InterfaceChangeCommand>(command: C, options?: CallOptions): Promise<InterfaceChangePreviewOf<C>> {
  return api.post<InterfaceChangePreviewOf<C>>('/interfaces/changes/preview', { command }, options);
}

export async function applyInterfaceChange<C extends InterfaceChangeCommand>(
  command: C, fingerprint?: string | null, options?: ApplyOptions,
): Promise<InterfaceChangeResultOf<C>> {
  const { idempotencyKey, ...call } = options ?? {};
  const body = withFingerprint({ command, ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}) }, fingerprint);
  const data = await api.post<InterfaceChangeResultOf<C> | ''>('/interfaces/changes/apply', body, options ? call : undefined);
  return orNull(data) as InterfaceChangeResultOf<C>;
}
