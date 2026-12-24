import type { TFunction } from 'i18next';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabel } from '../../../../utils/deploymentLabel';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { pathsWithinDepth } from '../../../../components/map-graph/mapPaths';
import type { MapGraphLink, MapGraphNode } from '../InterfaceMapGraph';

/** One visible instance of an interface, as `GET /interfaces/map?view=usages` returns it. */
export type TargetMapInstance = {
  interface_instance_id: string;
  /** Its attachment. */
  environment: string;
  name: string | null;
  lifecycle: string | null;
  computed_lifecycle?: string | null;
  used_environments: string[];
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
  usage_count: number;
  continuity: 'continuous' | 'incomplete' | 'discontinuous';
  anomalies: string[];
};

/** What an instance carries through some of its outputs. */
export type TargetMapFlow = {
  messages: Array<{ id: string; name: string }>;
  /** Filled when a filter bears on them only; null when they cannot be read. */
  companies: Array<{ id: string; name: string }> | null;
};

export type TargetMapInterface = {
  id: string;
  interface_id: string | null;
  interface_reference: string;
  name: string;
  lifecycle: string;
  criticality: string | null;
  contains_pii: boolean;
  integration_route_type: string | null;
  /** Visible usages of its visible instances. */
  bindings_count: number;
  instances: TargetMapInstance[];
};

export type TargetMapApplication = {
  id: string;
  name: string;
  lifecycle: string;
  criticality: string | null;
  external_facing: boolean;
};

/** A visible usage (binding), as an edge or a deployment gives it. */
export type TargetMapUsage = Partial<TargetMapFlow> & {
  branch_indices?: number[];
  status?: string | null;
  id: string;
  interface_id: string;
  interface_instance_id: string;
  interface_instance_name: string | null;
  interface_leg_id: string | null;
  leg_type: string | null;
  /** The attachment of its instance. */
  environment: string;
  source_environment: string | null;
  target_environment: string | null;
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
  /** Its jobs, in order, with their addresses, one per line. */
  jobs?: Array<{ id: string; name: string; source_addresses: string | null; target_addresses: string | null }>;
};

/** A real deployment at one end of a visible usage. */
export type TargetMapDeployment = {
  id: string;
  application_id: string;
  application_name: string | null;
  name: string | null;
  environment: string;
  companies: Array<{ id: string; name: string }>;
  shared: boolean;
  alone: boolean;
  roles: Array<'source' | 'target' | 'middleware'>;
  /** Transformations from this deployment to itself: listed by its panel, never drawn. */
  internal_usages: TargetMapUsage[];
};

/** One usage between two different deployments; the edge has its id. */
export type TargetMapEdge = {
  id: string;
  source_deployment_id: string;
  target_deployment_id: string;
  source_environment: string | null;
  target_environment: string | null;
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
  usage: TargetMapUsage;
};

export type TargetMapResponse = {
  /** The attachment shown, `all` for every one. */
  environment: string;
  lifecycles: string[];
  companies: string[];
  /** The companies that make the whole group. */
  group_company_ids?: string[];
  nodes: TargetMapApplication[];
  interfaces: TargetMapInterface[];
  technical: { nodes: TargetMapDeployment[]; edges: TargetMapEdge[] };
};

/** The mapping of a message. */
export function mappingHref(intf: { id: string; interface_reference?: string | null }, messageId: string): string {
  return `/it/interfaces/${intf.interface_reference || intf.id}/data-mapping?message=${encodeURIComponent(messageId)}`;
}

/** Several flows as one. Companies are named when all of them are limited: one that serves everybody lifts the limit. */
export function mergeFlows(flows: ReadonlyArray<Partial<TargetMapFlow>>): TargetMapFlow {
  const once = (rows: Array<{ id: string; name: string }>) => [...new Map(rows.map((row) => [row.id, row])).values()];
  return {
    messages: once(flows.flatMap((flow) => flow.messages ?? [])),
    companies: flows.every((flow) => flow.companies?.length) ? once(flows.flatMap((flow) => flow.companies!)) : [],
  };
}

export type FlowSide = 'received' | 'sent' | 'relayed';

export type FlowSides<I> = Array<{ side: FlowSide; rows: Array<{ intf: I; flow: TargetMapFlow }> }>;

/** What `collect` finds on each side of a node, one row per interface. */
export function flowSides<I extends { id: string }>(
  interfaces: readonly I[], collect: (add: (side: FlowSide, interfaceId: string, flow: Partial<TargetMapFlow>) => void) => void,
): FlowSides<I> {
  const found: Record<FlowSide, Map<string, Partial<TargetMapFlow>[]>> = { received: new Map(), sent: new Map(), relayed: new Map() };
  collect((side, id, flow) => found[side].set(id, [...(found[side].get(id) ?? []), flow]));
  return (['received', 'sent', 'relayed'] as const).flatMap((side) => {
    const rows = interfaces.flatMap((intf) => (found[side].has(intf.id) ? [{ intf, flow: mergeFlows(found[side].get(intf.id)!) }] : []));
    return rows.length ? [{ side, rows }] : [];
  });
}

/** What a deployment receives, sends and relays, by interface. */
export function deploymentFlows(data: TargetMapResponse, deploymentId: string): FlowSides<TargetMapInterface> {
  return flowSides(data.interfaces, (add) => {
    for (const { usage, source_deployment_id: source, target_deployment_id: target } of data.technical.edges) {
      // The middleware end of a leg relays it.
      if (target === deploymentId) add(['extract', 'transform'].includes(usage.leg_type ?? '') ? 'relayed' : 'received', usage.interface_id, usage);
      if (source === deploymentId) add(['load', 'transform'].includes(usage.leg_type ?? '') ? 'relayed' : 'sent', usage.interface_id, usage);
    }
  });
}

/** The address of an instance: its interface's Environments tab, opened on it. */
export function instanceHref(intf: { id: string; interface_reference?: string | null }, instanceId: string): string {
  return `/it/interfaces/${intf.interface_reference || intf.id}/environments?instance=${encodeURIComponent(instanceId)}`;
}

const tech = 'pages.interfaceMap.technical';

/** What designates a deployment, as the Environments tab writes it; its application's name when it is readable. */
export function deploymentNames(t: TFunction, deployment: TargetMapDeployment) {
  const label = deploymentLabel(t, deployment).text;
  return { name: deployment.application_name?.trim() || label, detail: deployment.application_name?.trim() ? label : null };
}

/**
 * The map by instance: one node per real deployment, one link per edge of the server (a usage), never one rebuilt
 * here, labelled by its interface and its leg. The environments crossed and a usage outside its instance's
 * environment are written on the link.
 */
export function buildTargetTechnicalGraph(t: TFunction, data: TargetMapResponse): { nodes: MapGraphNode[]; links: MapGraphLink[] } {
  const { nodes: deployments, edges } = data.technical;
  const applications = new Map(data.nodes.map((app) => [app.id, app]));
  const interfaces = new Map(data.interfaces.map((intf) => [intf.id, intf]));
  const routes = new Map<string, Set<string>>();
  for (const edge of edges) {
    for (const end of [edge.source_deployment_id, edge.target_deployment_id]) {
      const ids = routes.get(end) ?? new Set<string>();
      ids.add(edge.usage.interface_id);
      routes.set(end, ids);
    }
  }
  const nodes: MapGraphNode[] = deployments.map((deployment) => {
    const app = applications.get(deployment.application_id);
    const relayOnly = deployment.roles.length > 0 && deployment.roles.every((role) => role === 'middleware');
    return {
      id: deployment.id,
      applicationId: deployment.application_id,
      ...deploymentNames(t, deployment),
      lifecycle: app?.lifecycle ?? '',
      criticality: app?.criticality ?? '',
      externalFacing: !!app?.external_facing,
      isMiddleware: relayOnly,
      totalInterfaces: routes.get(deployment.id)?.size ?? 0,
      inDegree: 0,
      outDegree: 0,
    };
  });
  const env = (code: string | null) => environmentLabel(t, code);
  // One usage of the same interface and leg between the same two deployments, more than once (two instances): each
  // link says its instance.
  const alike = ({ source_deployment_id: source, target_deployment_id: target, usage }: TargetMapEdge) =>
    `${source}|${target}|${usage.interface_id}|${usage.leg_type}`;
  const twins = new Map<string, number>();
  for (const edge of edges) twins.set(alike(edge), (twins.get(alike(edge)) ?? 0) + 1);
  const links: MapGraphLink[] = edges.map((edge) => {
    const { usage } = edge;
    const intf = interfaces.get(usage.interface_id);
    const twin = twins.get(alike(edge))! > 1;
    return {
      id: edge.id,
      interfaceDbId: intf?.id ?? edge.id,
      interfaceCode: intf?.interface_id || null,
      interfaceReference: intf?.interface_reference || null,
      interfaceName: intf?.name || null,
      source: edge.source_deployment_id,
      target: edge.target_deployment_id,
      lifecycle: intf?.lifecycle ?? '',
      criticality: intf?.criticality ?? '',
      containsPii: !!intf?.contains_pii,
      hasMiddleware: intf?.integration_route_type === 'via_middleware',
      integrationRouteType: intf?.integration_route_type ?? '',
      paths: usagePaths(usage),
      whole: usage.interface_id,
      labelDetail: [
        twin ? usage.interface_instance_name?.trim() || env(usage.environment) : null,
        legTypeLabel(t, usage.leg_type),
        edge.cross_environment ? `${env(edge.source_environment)} → ${env(edge.target_environment)}` : null,
        edge.outside_interface_instance_environment ? t(`${tech}.outside`) : null,
      ].filter(Boolean).join(' · ') || null,
    };
  });
  return { nodes, links };
}

/** The roles of the two ends of a leg, as the server reads them (`interfaceLegRoles`). */
const LEG_ROLES: Record<string, [string, string]> = {
  direct: ['source', 'target'], extract: ['source', 'middleware'], transform: ['middleware', 'middleware'], load: ['middleware', 'target'],
};

/** The declared paths of a usage. A legacy response names only an instance; a usage without proven upstream choices stays by itself. */
const pathsOf = (usage: TargetMapUsage) => usage.branch_indices === undefined
  ? [usage.interface_instance_id]
  : usage.branch_indices.length ? usage.branch_indices.map((index) => `${usage.interface_instance_id}:${index}`) : [usage.id];

/** The paths of a usage. */
export const usagePaths = (usage: TargetMapUsage) => [...new Set(pathsOf(usage))];

/**
 * The part of the map by instance within `limit` business steps of `roots`, along the declared paths of the interface
 * instances: a step to a source or a target costs one, a step to a relay nothing. A link stays when the whole path of
 * one of its instances is within reach.
 */
export function technicalWithinDepth(
  graph: { nodes: MapGraphNode[]; links: MapGraphLink[] }, edges: TargetMapEdge[], roots: string[], limit: number,
) {
  const known = new Set(graph.nodes.map((node) => node.id));
  const paths = new Map<string, { nodes: string[]; ends: Set<string> }>();
  for (const { usage, source_deployment_id: source, target_deployment_id: target } of edges) {
    const roles = LEG_ROLES[usage.leg_type ?? ''] ?? [];
    for (const key of pathsOf(usage)) {
      const path = paths.get(key) ?? { nodes: [], ends: new Set<string>() };
      paths.set(key, path);
      [source, target].forEach((end, side) => {
        path.nodes.push(end);
        if (roles[side] === 'source' || roles[side] === 'target') path.ends.add(end);
      });
    }
  }
  const shown = pathsWithinDepth(paths, roots.filter((id) => known.has(id)), limit);
  return {
    nodes: graph.nodes.filter((node) => shown.nodes.has(node.id)),
    links: graph.links.flatMap((link) => {
      const paths = link.paths?.filter((path) => shown.paths.has(path));
      return paths?.length ? [{ ...link, paths }] : [];
    }),
  };
}
