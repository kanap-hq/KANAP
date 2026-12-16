import type { MapGraphLink, MapGraphNode } from '../InterfaceMapGraph';

/** One visible instance of an interface, as `GET /interfaces/map?view=usages` returns it. */
export type TargetMapInstance = {
  interface_instance_id: string;
  /** Its attachment. */
  environment: string;
  name: string | null;
  lifecycle: string;
  used_environments: string[];
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
  usage_count: number;
  continuity: 'continuous' | 'incomplete' | 'discontinuous';
  anomalies: string[];
};

export type TargetMapInterface = {
  id: string;
  interface_id: string | null;
  interface_reference: string;
  name: string;
  /** Null when the application cannot be read. */
  source_application_id: string | null;
  target_application_id: string | null;
  lifecycle: string;
  criticality: string | null;
  contains_pii: boolean;
  integration_route_type: string;
  /** Visible usages of its visible instances. */
  bindings_count: number;
  has_middleware: boolean;
  middleware_application_ids: string[];
  instances: TargetMapInstance[];
};

export type TargetMapApplication = {
  id: string;
  name: string;
  lifecycle: string;
  criticality: string | null;
  external_facing: boolean;
  /** Source or target of a visible interface: a business node, even when it also relays another route. */
  is_business: boolean;
  is_middleware: boolean;
  in_degree: number;
  out_degree: number;
  total_interfaces: number;
};

export type TargetMapResponse = {
  /** The attachment shown, `all` for every one. */
  environment: string;
  lifecycles: string[];
  companies: string[];
  nodes: TargetMapApplication[];
  interfaces: TargetMapInterface[];
};

/**
 * The business view of the interface model: the business applications, and one link per interface between its
 * two applications. The middlewares an interface declares (and their order) draw nothing here.
 */
export function buildTargetBusinessGraph(data: TargetMapResponse): { nodes: MapGraphNode[]; links: MapGraphLink[] } {
  const nodes: MapGraphNode[] = data.nodes.filter((node) => node.is_business).map((node) => ({
    id: node.id,
    name: node.name,
    lifecycle: node.lifecycle,
    criticality: node.criticality ?? '',
    externalFacing: node.external_facing,
    isMiddleware: false,
    totalInterfaces: node.total_interfaces,
    inDegree: node.in_degree,
    outDegree: node.out_degree,
  }));
  const ids = new Set(nodes.map((node) => node.id));
  const links: MapGraphLink[] = data.interfaces
    .filter((intf) => !!intf.source_application_id && !!intf.target_application_id
      && ids.has(intf.source_application_id) && ids.has(intf.target_application_id))
    .map((intf) => ({
      id: intf.id,
      interfaceDbId: intf.id,
      interfaceCode: intf.interface_id || null,
      interfaceReference: intf.interface_reference || null,
      interfaceName: intf.name || null,
      source: intf.source_application_id!,
      target: intf.target_application_id!,
      lifecycle: intf.lifecycle,
      criticality: intf.criticality ?? '',
      containsPii: !!intf.contains_pii,
      hasMiddleware: !!intf.has_middleware,
      integrationRouteType: intf.integration_route_type,
      bindingsCount: intf.bindings_count,
    }));
  return { nodes, links };
}

export type InstanceGapKey = 'crossEnvironment' | 'outsideInstance' | 'productionOutsideProduction';

/** The environment gaps of an instance, by the names of the path labels (`components.interfacePath.gaps`). */
export function instanceGapKeys(instance: TargetMapInstance): InstanceGapKey[] {
  return ([
    instance.cross_environment && 'crossEnvironment',
    instance.outside_interface_instance_environment && 'outsideInstance',
    instance.environment !== 'prod' && instance.used_environments.includes('prod') && 'productionOutsideProduction',
  ] as const).filter((key): key is InstanceGapKey => !!key);
}

/** The address of an instance: its interface's Environments tab, opened on it. */
export function instanceHref(intf: { id: string; interface_reference?: string | null }, instanceId: string): string {
  return `/it/interfaces/${intf.interface_reference || intf.id}/environments?instance=${encodeURIComponent(instanceId)}`;
}
