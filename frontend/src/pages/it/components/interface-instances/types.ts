import type { DeploymentLabelPieces } from '../../../../utils/deploymentLabel';
import type { InterfaceDetail, InterfaceLeg } from '../interface-workspace/types';

/** A deployment a usage names, with the pieces of its label. */
export type UsageDeployment = DeploymentLabelPieces & { id: string; application_id: string };

/** One usage (binding) of `GET /interfaces/:id?include=instances`, the fields the screen reads. */
export type InstanceUsage = {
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
  legs: Array<InterfaceLeg & { provenance?: 'shared' | 'private'; shared_leg_name?: string | null }>;
  instances: InterfaceInstanceRow[];
  unassigned_bindings: InstanceUsage[];
};
