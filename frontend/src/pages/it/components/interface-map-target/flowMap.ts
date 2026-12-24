import type { TFunction } from 'i18next';
import { pathsWithinDepth, type MapPath } from '../../../../components/map-graph/mapPaths';
import type { MapGraphLink, MapGraphNode } from '../InterfaceMapGraph';
import { flowSides, type FlowSides, type TargetMapApplication, type TargetMapFlow } from './targetMap';

/** A described flow, deployed or not, as `GET /interfaces/map?view=flows` returns it. */
export type FlowMapFlow = TargetMapFlow & {
  source_application_id: string;
  target_application_id: string;
  input_leg_id: string;
  output_leg_id: string;
  route: string;
  /** The middleware it goes through, in order; empty when the flow does not say which. */
  relay_application_ids: string[];
};

export type FlowMapInterface = {
  id: string;
  interface_id: string | null;
  interface_reference: string;
  name: string;
  lifecycle: string;
  criticality: string | null;
  contains_pii: boolean;
  source_application_ids: string[];
  target_application_ids: string[];
  flows: FlowMapFlow[];
  instance_count: number;
  instance_environments: string[];
};

export type FlowMapResponse = {
  lifecycles: string[];
  companies: string[];
  group_company_ids?: string[];
  nodes: TargetMapApplication[];
  interfaces: FlowMapInterface[];
};

/** The map by flow, and the path of each flow through its applications. */
export type FlowGraph = { nodes: MapGraphNode[]; links: MapGraphLink[]; paths: Map<string, MapPath> };

export const flowId = (intf: { id: string }, flow: Pick<FlowMapFlow, 'input_leg_id' | 'output_leg_id'>) => `${intf.id}:${flow.input_leg_id}:${flow.output_leg_id}`;

/** The flows a link draws. */
export const linkFlows = (intf: FlowMapInterface, link: MapGraphLink) => intf.flows.filter((flow) => link.paths?.includes(flowId(intf, flow)));

/**
 * One link per flow between its two applications. With `showMiddleware`, a flow goes through its middleware: flows of
 * one interface share the part they have in common, and a flow that does not say its middleware is marked.
 */
export function buildFlowGraph(t: TFunction, data: FlowMapResponse, showMiddleware: boolean): FlowGraph {
  const ends = new Map<string, Set<string>>();
  const relays = new Map<string, Set<string>>();
  const count = (map: typeof ends, app: string, intf: string) => map.set(app, (map.get(app) ?? new Set()).add(intf));
  const links = new Map<string, MapGraphLink & { paths: string[] }>();
  const paths = new Map<string, MapPath>();
  for (const intf of data.interfaces) {
    for (const app of [...intf.source_application_ids, ...intf.target_application_ids]) count(ends, app, intf.id);
    for (const flow of intf.flows) {
      const path = flowId(intf, flow);
      const via = showMiddleware ? flow.relay_application_ids : [];
      for (const app of via) count(relays, app, intf.id);
      const stops = [flow.source_application_id, ...via, flow.target_application_id].filter((app, i, all) => i === 0 || app !== all[i - 1]);
      paths.set(path, { nodes: stops, ends: new Set([flow.source_application_id, flow.target_application_id]) });
      stops.slice(1).forEach((target, i) => {
        const id = stops.length === 2 ? path : `${intf.id}:${stops[i]}>${target}`;
        const drawn = links.get(id);
        if (drawn) {
          if (!drawn.paths.includes(path)) drawn.paths.push(path);
          return;
        }
        links.set(id, {
          id,
          interfaceDbId: intf.id,
          interfaceCode: intf.interface_id || null,
          interfaceReference: intf.interface_reference || null,
          interfaceName: intf.name || null,
          source: stops[i], target,
          lifecycle: intf.lifecycle,
          criticality: intf.criticality ?? '',
          containsPii: intf.contains_pii,
          hasMiddleware: flow.route === 'via_middleware',
          integrationRouteType: flow.route,
          bindingsCount: 0,
          paths: [path],
          labelDetail: showMiddleware && flow.route === 'via_middleware' && !via.length ? t('it:enums.routeType.viaMiddleware') : null,
        });
      });
    }
  }
  const nodes = data.nodes.filter((app) => ends.has(app.id) || relays.has(app.id)).map((app): MapGraphNode => ({
    id: app.id,
    name: app.name,
    lifecycle: app.lifecycle,
    criticality: app.criticality ?? '',
    externalFacing: app.external_facing,
    // An application that also relays another flow stays an application.
    isMiddleware: !ends.has(app.id),
    totalInterfaces: new Set([...(ends.get(app.id) ?? []), ...(relays.get(app.id) ?? [])]).size,
    inDegree: 0,
    outDegree: 0,
  }));
  return { nodes, links: [...links.values()], paths };
}

/** The part of the map within `limit` steps of `roots`, along whole flows: a middleware counts no step. */
export function flowsWithinDepth(graph: FlowGraph, roots: string[], limit: number): FlowGraph {
  const known = new Set(graph.nodes.map((node) => node.id));
  const shown = pathsWithinDepth(graph.paths, roots.filter((id) => known.has(id)), limit);
  return {
    nodes: graph.nodes.filter((node) => shown.nodes.has(node.id)),
    links: graph.links.flatMap((link) => {
      const paths = link.paths!.filter((path) => shown.paths.has(path));
      return paths.length ? [{ ...link, paths }] : [];
    }),
    paths: graph.paths,
  };
}

/** What an application receives, sends and relays, by interface. */
export function applicationFlows(data: FlowMapResponse, appId: string): FlowSides<FlowMapInterface> {
  return flowSides(data.interfaces, (add) => {
    for (const intf of data.interfaces) {
      for (const flow of intf.flows) {
        if (flow.target_application_id === appId) add('received', intf.id, flow);
        if (flow.source_application_id === appId) add('sent', intf.id, flow);
        if (flow.relay_application_ids.includes(appId)) add('relayed', intf.id, flow);
      }
    }
  });
}
