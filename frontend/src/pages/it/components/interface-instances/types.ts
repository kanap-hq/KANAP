import type { InterfaceBindingValues } from '../../../../api/endpoints/interfaceChanges';
import type { DeploymentLabelPieces } from '../../../../utils/deploymentLabel';
import type { InterfaceDetail, InterfaceLeg } from '../interface-workspace/types';

/** A deployment a usage names, with the pieces of its label. */
export type UsageDeployment = DeploymentLabelPieces & { id: string; application_id: string };

/** One usage (binding) of `GET /interfaces/:id?include=instances`, the fields the screen reads (its values are the effective ones). */
export type InstanceUsage = InterfaceBindingValues & {
  trigger_type?: string | null; integration_pattern?: string | null;
  effective_job_name?: string; data_format?: string; result_name?: string; produced_format?: string;
  job_runner_instance_id?: string | null; job_runner_asset_id?: string | null;
  /** The job runs on a server that the person may not read. */
  job_runner_withheld?: boolean;
  id: string;
  interface_instance_id: string;
  interface_leg_id: string | null;
  environment: string;
  status: string | null;
  shared_config_id: string | null;
  shared_leg_name: string | null;
  leg_type: InterfaceLeg['leg_type'] | null;
  source_application_name: string | null;
  target_application_name: string | null;
  source_environment: string | null;
  target_environment: string | null;
  source_deployment: UsageDeployment | null;
  target_deployment: UsageDeployment | null;
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
  integration_tool_application_name?: string | null;
  /** A business-side deployment of the usage serves none of the interface's companies, and on which sides. */
  out_of_rule?: boolean;
  out_of_rule_sides?: Array<'source' | 'target'>;
};

/** One interface instance of the same read. */
export type InterfaceInstanceRow = {
  auto_name?: string; flow_number?: number; provisional?: boolean; out_of_rule?: boolean;
  excluded_leg_ids?: string[];
  branches?: Branch[]; deliveries?: Delivery[];
  coverage?: Array<{ output_binding_id: string; provisional: boolean; companies: Array<{ name: string }> }>;
  id: string;
  name: string | null;
  environment: string;
  lifecycle: string | null;
  usages: InstanceUsage[];
  covered_legs: number;
  total_legs: number;
  continuity: 'continuous' | 'incomplete' | 'discontinuous';
  restriction: string[];
  effective_companies: Array<{ id: string; name: string }>;
};

/** The interface read with `include=instances,legs`. */
export type InterfaceInstancesRead = Omit<InterfaceDetail, 'legs'> & {
  legs: Array<InterfaceLeg & { flow_label?: string; source_application_id?: string; target_application_id?: string; provenance?: 'shared' | 'private'; shared_leg_id?: string | null; shared_leg_name?: string | null }>;
  instances: InterfaceInstanceRow[];
};

/** One end of a binding, named: its deployment and the name of its application. */
export type BindingEnd = UsageDeployment & { application_name: string | null };
export type BindingEnds = { source: BindingEnd | null; target: BindingEnd | null };

/**
 * `GET /interfaces/:id/binding-deployments` with a cell's context: the deployments each end of the leg
 * may name, the server's suggestion for each, and why an end has none. The shared configurations it
 * also lists are read by the sharing screens.
 */
export type LegDeploymentChoices = {
  environment: string;
  interface_leg_id: string;
  from_role: string;
  to_role: string;
  source: Array<BindingEnd & { application_name: string; application_reference: string }>;
  target: Array<BindingEnd & { application_name: string; application_reference: string }>;
  suggested_source_deployment_id: string | null;
  suggested_target_deployment_id: string | null;
  conflicts: Array<{ side: 'source' | 'target'; code: 'path_conflict' | 'no_deployment' }>;
};

export type InterfaceLegRow = InterfaceInstancesRead['legs'][number];
export type Stage = InterfaceLegRow & {
  source: string[]; target: string[]; source_name?: string; target_name?: string; flow_label?: string;
};
export type Branch = {
  output_binding_id: string | null; output_leg_id: string; input_leg_id: string | null; input_binding_id: string | null;
  step_binding_ids: (string | null)[]; continuity: InterfaceInstanceRow['continuity'];
};
export type Origin = {
  id: string; interface_id: string; interface_reference: string; interface_name: string; environment: string;
  instance_name: string | null; interface_instance_id: string; status: string | null; leg_label: string | null;
};
export type Runner =
  | { kind: 'deployment'; application_name: string; environment: string; name?: string | null }
  | { kind: 'server'; name?: string; withheld?: boolean };
/** Where a job runs, named: a deployment of an application, or a server. */
export type Place = { kind: 'deployment' | 'server'; id: string; name: string };
export type Treatment = InterfaceBindingValues & {
  shared_config_id: string | null; source_binding_id: string | null; leg_type: string;
  source_instance_id: string; target_instance_id: string; result_name?: string; produced_format?: string;
  runner?: Runner | null;
  usages: Origin[]; connections: Array<{ connection_reference: string; name: string; notes?: string }> | null;
};
export type Delivery = import('../interface-flow/flow').Delivery & { historical?: boolean };
export type DiagramData = Omit<InterfaceInstancesRead, 'legs'> & {
  messages?: import('../interface-flow/flow').Messages;
  legs: Stage[]; deployments: BindingEnd[]; treatments: Treatment[];
  companies_withheld: boolean; network_withheld: boolean; deliveries: Delivery[]; unassigned_count: number;
  middleware: { id: string; name: string }[];
};
export type SourceChoice = { output_binding_id: string; upstream_binding_id: string };
export type Edit = { operation: string; [field: string]: unknown };
export type ScopeChange = { leg_id: string; excluded: boolean };
export type Submit = (change: Edit, sources?: SourceChoice[], connection?: string, scope?: ScopeChange[]) => void;
/** `job`: the direct transfers drawn with `usage`; the same window edits each of them. */
export type Cell = { instance: InterfaceInstanceRow; leg: Stage; usage: InstanceUsage | null; job?: InstanceUsage[]; among?: Stage[] };
