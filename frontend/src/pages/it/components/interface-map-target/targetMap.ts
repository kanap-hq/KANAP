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
  /** Null when the application cannot be read. */
  source_application_id: string | null;
  target_application_id: string | null;
  lifecycle: string;
  criticality: string | null;
  contains_pii: boolean;
  integration_route_type: string | null;
  business_pairs?: Array<{
    input_leg_id: string; output_leg_id: string;
    source_application_id: string; target_application_id: string;
    route: string; instance_ids: string[]; binding_ids: string[];
    flows?: Array<TargetMapFlow & { interface_instance_id: string }>;
  }>;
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

/** A visible usage (binding), as an edge or a deployment lists it. */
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
  /** Its effective values: a shared configuration's for a shared usage. */
  source_endpoint: string | null;
  target_endpoint: string | null;
  env_job_name: string | null;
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

/** One shared configuration, or one private usage, between two different deployments. */
export type TargetMapEdge = {
  id: string;
  provenance: 'shared' | 'private';
  shared_config_id: string | null;
  shared_leg_name: string | null;
  source_deployment_id: string;
  target_deployment_id: string;
  source_environment: string | null;
  target_environment: string | null;
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
  usage_count: number;
  usages: TargetMapUsage[];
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
  /** With `includeBindings` only. */
  technical?: { nodes: TargetMapDeployment[]; edges: TargetMapEdge[] };
};

/** The link of the business view that draws a pair of applications of an interface. */
const pairId = (intf: { id: string }, pair: { input_leg_id: string; output_leg_id: string }) => `${intf.id}:${pair.input_leg_id}:${pair.output_leg_id}`;

/** What each instance carries on a link of the business view. */
export const linkFlows = (intf: TargetMapInterface, linkId: string) => intf.business_pairs?.find((pair) => pairId(intf, pair) === linkId)?.flows ?? [];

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

/** What a node receives, sends and relays, by interface: from its usages for a deployment, else from the pairs of its application. */
export function applicationFlows(data: TargetMapResponse, nodeId: string): Array<{ side: FlowSide; rows: Array<{ intf: TargetMapInterface; flow: TargetMapFlow }> }> {
  const found: Record<FlowSide, Map<string, Partial<TargetMapFlow>[]>> = { received: new Map(), sent: new Map(), relayed: new Map() };
  const add = (side: FlowSide, id: string, flows: Partial<TargetMapFlow>[]) => found[side].set(id, [...(found[side].get(id) ?? []), ...flows]);
  if (data.technical?.nodes.some((node) => node.id === nodeId)) {
    for (const edge of data.technical.edges) {
      for (const usage of edge.usages) {
        // The middleware end of a leg relays it.
        if (edge.target_deployment_id === nodeId) add(['extract', 'transform'].includes(usage.leg_type ?? '') ? 'relayed' : 'received', usage.interface_id, [usage]);
        if (edge.source_deployment_id === nodeId) add(['load', 'transform'].includes(usage.leg_type ?? '') ? 'relayed' : 'sent', usage.interface_id, [usage]);
      }
    }
  } else {
    for (const intf of data.interfaces) {
      for (const pair of intf.business_pairs ?? []) {
        if (pair.target_application_id === nodeId) add('received', intf.id, pair.flows ?? []);
        if (pair.source_application_id === nodeId) add('sent', intf.id, pair.flows ?? []);
      }
    }
  }
  return (['received', 'sent', 'relayed'] as const).flatMap((side) => {
    const rows = data.interfaces.flatMap((intf) => (found[side].has(intf.id) ? [{ intf, flow: mergeFlows(found[side].get(intf.id)!) }] : []));
    return rows.length ? [{ side, rows }] : [];
  });
}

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
  const links: MapGraphLink[] = [];
  for (const intf of data.interfaces) {
    // Older responses have a single header. An empty set in the current response means no proven pair.
    for (const pair of intf.business_pairs ?? [null]) {
      const source = pair ? pair.source_application_id : intf.source_application_id;
      const target = pair ? pair.target_application_id : intf.target_application_id;
      if (!source || !target || !ids.has(source) || !ids.has(target)) continue;
      links.push({
        id: pair ? pairId(intf, pair) : intf.id,
        interfaceDbId: intf.id,
        interfaceCode: intf.interface_id || null,
        interfaceReference: intf.interface_reference || null,
        interfaceName: intf.name || null,
        source, target,
        lifecycle: intf.lifecycle,
        criticality: intf.criticality ?? '',
        containsPii: !!intf.contains_pii,
        hasMiddleware: pair ? pair.route === 'via_middleware' : !!intf.has_middleware,
        integrationRouteType: pair?.route ?? intf.integration_route_type ?? '',
        bindingsCount: pair?.binding_ids.length ?? intf.bindings_count,
        bindingIds: pair?.binding_ids,
        instanceIds: pair?.instance_ids,
      });
    }
  }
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

const tech = 'pages.interfaceMap.technical';

/** What designates a deployment, as the Environments tab writes it; its application's name when it is readable. */
export function deploymentNames(t: TFunction, deployment: TargetMapDeployment) {
  const label = deploymentLabel(t, deployment).text;
  return { name: deployment.application_name?.trim() || label, detail: deployment.application_name?.trim() ? label : null };
}

/**
 * The technical view of the interface model: one node per real deployment, one link per edge of the server (a shared
 * configuration or a private usage), never one rebuilt here. One usage keeps the label of its interface and its leg;
 * several name the half-interface and count them. The environments crossed and a usage outside its instance's
 * environment are written on the link.
 */
export function buildTargetTechnicalGraph(t: TFunction, data: TargetMapResponse): { nodes: MapGraphNode[]; links: MapGraphLink[] } {
  const { nodes: deployments = [], edges = [] } = data.technical ?? {};
  const applications = new Map(data.nodes.map((app) => [app.id, app]));
  const interfaces = new Map(data.interfaces.map((intf) => [intf.id, intf]));
  const routes = new Map<string, Set<string>>();
  for (const edge of edges) {
    for (const end of [edge.source_deployment_id, edge.target_deployment_id]) {
      const ids = routes.get(end) ?? new Set<string>();
      for (const usage of edge.usages) ids.add(usage.interface_id);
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
  const single = (edge: TargetMapEdge) => (edge.usage_count === 1 && edge.usages[0]
    ? `${edge.source_deployment_id}|${edge.target_deployment_id}|${edge.usages[0].interface_id}|${edge.usages[0].leg_type}` : null);
  const twins = new Map<string, number>();
  for (const edge of edges) { const key = single(edge); if (key) twins.set(key, (twins.get(key) ?? 0) + 1); }
  const links: MapGraphLink[] = edges.map((edge) => {
    const first = edge.usages.length === 1 ? edge.usages[0] : undefined;
    const owners = new Set(edge.usages.map(usage => usage.interface_id));
    const intf = owners.size === 1 ? interfaces.get([...owners][0]) : undefined;
    const several = edge.usage_count > 1;
    const twin = (twins.get(single(edge) ?? '') ?? 0) > 1;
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
      hasMiddleware: !!intf?.has_middleware,
      integrationRouteType: intf?.integration_route_type ?? '',
      bindingsCount: edge.usage_count,
      paths: usagePaths(edge.usages),
      fixedLabel: several ? [edge.shared_leg_name?.trim(), t(`${tech}.instances`, { count: edgeInstances(edge) })].filter(Boolean).join(' · ') : null,
      labelDetail: [
        twin && first ? first.interface_instance_name?.trim() || env(first.environment) : null,
        !several && first ? legTypeLabel(t, first.leg_type) : null,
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

/** How many instances run through a link. */
export const edgeInstances = (edge: Pick<TargetMapEdge, 'usages'>) => new Set(edge.usages.map((usage) => usage.interface_instance_id)).size;

/** The paths of a link that carries these usages. */
export const usagePaths = (usages: readonly TargetMapUsage[]) => [...new Set(usages.flatMap(pathsOf))];

/**
 * The part of the technical view within `limit` business steps of `roots`, along the declared paths of the interface
 * instances: a step to a source or a target costs one, a step to a relay nothing. A link stays when the whole path of
 * one of its instances is within reach.
 */
export function technicalWithinDepth(
  graph: { nodes: MapGraphNode[]; links: MapGraphLink[] }, edges: TargetMapEdge[], roots: string[], limit: number,
) {
  const known = new Set(graph.nodes.map((node) => node.id));
  const paths = new Map<string, { nodes: string[]; ends: Set<string> }>();
  for (const edge of edges) {
    for (const usage of edge.usages) {
      const roles = LEG_ROLES[usage.leg_type ?? ''] ?? [];
      for (const key of pathsOf(usage)) {
        const path = paths.get(key) ?? { nodes: [], ends: new Set<string>() };
        paths.set(key, path);
        [edge.source_deployment_id, edge.target_deployment_id].forEach((end, side) => {
          path.nodes.push(end);
          if (roles[side] === 'source' || roles[side] === 'target') path.ends.add(end);
        });
      }
    }
  }
  const shown = pathsWithinDepth(paths, roots.filter((id) => known.has(id)), limit);
  const edgeOf = new Map(edges.map((edge) => [edge.id, edge]));
  return {
    nodes: graph.nodes.filter((node) => shown.nodes.has(node.id)),
    links: graph.links.flatMap((link) => {
      const usages = edgeOf.get(link.id)?.usages.filter((usage) => pathsOf(usage).some((path) => shown.paths.has(path)));
      return usages?.length ? [{
        ...link, bindingIds: usages.map((usage) => usage.id), bindingsCount: usages.length,
        paths: usagePaths(usages).filter((path) => shown.paths.has(path)),
      }] : [];
    }),
  };
}

/** The part of the business view within `limit` steps of `roots`: each link is a path of its own. */
export function businessWithinDepth(graph: { nodes: MapGraphNode[]; links: MapGraphLink[] }, roots: string[], limit: number) {
  const known = new Set(graph.nodes.map((node) => node.id));
  const ends = (link: MapGraphLink) => [link.source, link.target].map((end) => (typeof end === 'string' ? end : end.id));
  const shown = pathsWithinDepth(new Map(graph.links.map((link) => [link.id, { nodes: ends(link), ends: new Set(ends(link)) }])), roots.filter((id) => known.has(id)), limit);
  return { nodes: graph.nodes.filter((node) => shown.nodes.has(node.id)), links: graph.links.filter((link) => shown.paths.has(link.id)) };
}
