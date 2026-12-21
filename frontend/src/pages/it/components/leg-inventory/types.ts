import type { DeploymentLabelPieces } from '../../../../utils/deploymentLabel';

/**
 * The shapes of `GET /interface-shared-legs/inventory` (`readMiddlewareLegInventory` on the server): one line per
 * half-interface of the middleware or private leg running through it, a page at a time.
 */
export type InventoryInterface = { id: string; interface_reference: string | null; name: string };
export type InventoryDeployment = DeploymentLabelPieces & {
  id: string;
  application_id: string;
  application_name: string;
  application_reference: string | null;
};
export type InventoryUsage = {
  status?: string | null;
  interface_binding_id: string;
  interface: InventoryInterface;
  interface_instance_id: string;
  interface_instance_name: string | null;
  /** The attachment of the usage's instance. */
  environment: string;
};
type Counts = { usage_count: number; interface_count: number; interface_instance_count: number };
export type InventoryCell = InventoryUsage & {
  scope: 'private';
  source_deployment: InventoryDeployment | null;
  target_deployment: InventoryDeployment | null;
  status: string | null;
};
export type InventoryConfiguration = Counts & {
  id: string;
  scope: 'shared';
  status: string;
  source_deployment: InventoryDeployment | null;
  target_deployment: InventoryDeployment | null;
  usages: InventoryUsage[];
};
export type LegLine = Counts & {
  kind: 'definition' | 'private_leg' | 'configuration';
  shared_leg_id: string | null;
  shared_leg_name: string | null;
  interface_leg_id: string | null;
  interface: InventoryInterface | null;
  side: 'source' | 'target';
  business_application: { id: string; name: string } | null;
  flow_count: number;
  configurations: InventoryConfiguration[];
  private_cells: InventoryCell[];
  unbound_interfaces: InventoryInterface[];
};
export type LegInventoryPage = { items: LegLine[]; total: number; limit: number; offset: number };
