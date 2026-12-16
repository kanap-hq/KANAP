import type { InterfaceBindingValues } from '../../../../api/endpoints/interfaceChanges';
import type { DeploymentLabelPieces } from '../../../../utils/deploymentLabel';
import type { InterfaceDetail, InterfaceLeg } from '../interface-workspace/types';

/** A deployment a usage names, with the pieces of its label. */
export type UsageDeployment = DeploymentLabelPieces & { id: string; application_id: string };

/** One usage (binding) of `GET /interfaces/:id?include=instances`, the fields the screen reads (its values are the effective ones). */
export type InstanceUsage = InterfaceBindingValues & {
  id: string;
  interface_instance_id: string | null;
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
  id: string;
  name: string | null;
  environment: string;
  lifecycle: string;
  usages: InstanceUsage[];
  covered_legs: number;
  total_legs: number;
  continuity: 'continuous' | 'incomplete' | 'discontinuous';
  restriction: string[];
  effective_companies: Array<{ id: string; name: string }>;
};

/** The interface read with `include=instances,legs`. */
export type InterfaceInstancesRead = InterfaceDetail & {
  legs: Array<InterfaceLeg & { provenance?: 'shared' | 'private'; shared_leg_id?: string | null; shared_leg_name?: string | null }>;
  instances: InterfaceInstanceRow[];
  unassigned_bindings: InstanceUsage[];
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
