import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { applicationFlows, buildFlowGraph, flowId, flowsWithinDepth, linkFlows, type FlowMapResponse } from './flowMap';
import { buildTargetTechnicalGraph, deploymentFlows, mergeFlows, technicalWithinDepth, type TargetMapEdge, type TargetMapResponse } from './targetMap';

const t = ((key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)) as unknown as TFunction;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// Deployments A, T (a relay), B, C, D, E.
const [A, T, B, C, D, E] = [1, 2, 3, 4, 5, 6].map(id);
const NAMES: Record<string, string> = { [A]: 'A', [T]: 'T', [B]: 'B', [C]: 'C', [D]: 'D', [E]: 'E' };

const [X1, X2] = [id(1001), id(1002)];

let next = 100;
/** A private edge of one usage of `instance` on a leg, as the server writes it. */
function edge(from: string, to: string, instance: string, legType: string, extra: Partial<TargetMapEdge['usages'][number]> = {}): TargetMapEdge {
  const usageId = id(next += 1);
  return {
    id: `private:${usageId}`, provenance: 'private', shared_config_id: null, shared_leg_name: null,
    source_deployment_id: from, target_deployment_id: to, source_environment: 'prod', target_environment: 'prod',
    cross_environment: false, outside_interface_instance_environment: false, usage_count: 1,
    usages: [{ id: usageId, interface_id: id(900), interface_instance_id: instance, interface_instance_name: null, interface_leg_id: id(800),
      leg_type: legType, environment: 'prod', source_environment: 'prod', target_environment: 'prod', cross_environment: false,
      outside_interface_instance_environment: false, source_endpoint: null, target_endpoint: null, env_job_name: null, ...extra }],
  };
}
const graph = (edges: TargetMapEdge[]) => ({
  nodes: Object.keys(NAMES).map((nodeId) => ({ id: nodeId, name: NAMES[nodeId] })),
  links: edges.map((e) => ({ id: e.id })),
}) as unknown as Parameters<typeof technicalWithinDepth>[0];
const drawn = (edges: TargetMapEdge[], roots: string[], limit: number) => {
  const part = technicalWithinDepth(graph(edges), edges, roots, limit);
  const named = new Map(edges.map((e) => [e.id, `${NAMES[e.source_deployment_id]}>${NAMES[e.target_deployment_id]}`]));
  return { nodes: part.nodes.map((node) => node.name).sort(), links: part.links.map((link) => named.get(link.id)).sort() };
};

describe('the map by flow', () => {
  const flow = (input: number, output: number, source: string, target: string, relays: string[] = [], route = relays.length ? 'via_middleware' : 'direct') => ({
    input_leg_id: id(input), output_leg_id: id(output), source_application_id: source, target_application_id: target,
    relay_application_ids: relays, route, messages: [], companies: [],
  });
  const flows = (...interfaces: Array<[string, ReturnType<typeof flow>[]]>): FlowMapResponse => ({
    lifecycles: ['active'], companies: [],
    nodes: Object.entries(NAMES).map(([nodeId, name]) => ({ id: nodeId, name, lifecycle: 'active', criticality: null, external_facing: false })),
    interfaces: interfaces.map(([key, list]) => ({
      id: key, interface_id: null, interface_reference: key, name: key, lifecycle: 'active', criticality: null, contains_pii: false,
      source_application_ids: [...new Set(list.map((f) => f.source_application_id))], target_application_ids: [...new Set(list.map((f) => f.target_application_id))],
      flows: list, instance_count: 0, instance_environments: [],
    })),
  });
  const shown = (part: { nodes: Array<{ name: string }>; links: Array<{ source: unknown; target: unknown }> }) => [
    part.nodes.map((node) => node.name).sort().join(''), part.links.map((link) => `${NAMES[String(link.source)]}>${NAMES[String(link.target)]}`).sort().join(' ')];

  it('draws one link per flow between its applications, two flows of the same pair apart', () => {
    const built = buildFlowGraph(t, flows(['one', [flow(1, 1, A, B), flow(2, 3, A, B, [T])]], ['two', []]), false);
    expect(shown(built)).toEqual(['AB', 'A>B A>B']);
    expect(new Set(built.links.map((link) => link.id)).size).toBe(2);
    expect(built.links.map((link) => link.labelDetail)).toEqual([null, null]);
    expect(built.nodes.map((node) => node.totalInterfaces)).toEqual([1, 1]);
  });

  it('goes through the middleware when shown, the common part of an interface once, and marks a flow that does not name it', () => {
    const data = flows(['one', [flow(1, 2, A, B, [T]), flow(1, 3, A, C, [T])]], ['two', [flow(4, 5, D, E, [], 'via_middleware')]]);
    const built = buildFlowGraph(t, data, true);
    expect(shown(built)).toEqual(['ABCDET', 'A>T D>E T>B T>C']);
    expect(built.nodes.filter((node) => node.isMiddleware).map((node) => node.name)).toEqual(['T']);
    const entry = built.links.find((link) => link.target === T)!;
    expect(entry.paths).toEqual(data.interfaces[0].flows.map((f) => flowId({ id: 'one' }, f)));
    expect(linkFlows(data.interfaces[0], entry)).toHaveLength(2);
    expect(built.links.map((link) => link.labelDetail).filter(Boolean)).toEqual(['it:enums.routeType.viaMiddleware']);
  });

  it('keeps an application that also relays, and goes through several middleware in order', () => {
    const built = buildFlowGraph(t, flows(['one', [flow(1, 2, A, C, [T, B])]], ['two', [flow(3, 3, B, D)]]), true);
    expect(shown(built)).toEqual(['ABCDT', 'A>T B>C B>D T>B']);
    expect(built.nodes.find((node) => node.name === 'B')).toMatchObject({ isMiddleware: false, totalInterfaces: 2 });
  });

  it('counts no step for a middleware, and does not cross from one flow to another through it', () => {
    const built = buildFlowGraph(t, flows(['one', [flow(1, 2, A, B, [T])]], ['two', [flow(3, 4, C, D, [T])]], ['three', [flow(5, 5, B, E)]]), true);
    expect(shown(flowsWithinDepth(built, [A], 1))).toEqual(['ABT', 'A>T T>B']);
    expect(shown(flowsWithinDepth(built, [A], 2))).toEqual(['ABET', 'A>T B>E T>B']);
    expect(shown(flowsWithinDepth(built, [T], 1))).toEqual(['ABCDT', 'A>T C>T T>B T>D']);
  });

  it('says what an application receives, sends and relays', () => {
    const data = flows(['one', [flow(1, 2, A, B, [T])]], ['two', [flow(3, 3, B, A)]]);
    const sides = (node: string) => applicationFlows(data, node).map(({ side, rows }) => [side, rows.map(({ intf }) => intf.id)]);
    expect(sides(A)).toEqual([['received', ['two']], ['sent', ['one']]]);
    expect(sides(T)).toEqual([['relayed', ['one']]]);
  });
});

describe('what travels', () => {
  const [orders, bills] = [{ id: id(700), name: 'Orders' }, { id: id(701), name: 'Bills' }];
  const [north, south] = [{ id: id(710), name: 'North' }, { id: id(711), name: 'South' }];
  const sides = (data: TargetMapResponse, node: string) => deploymentFlows(data, node)
    .map(({ side, rows }) => [side, rows.map(({ intf, flow }) => [intf.id, flow.messages.map((m) => m.name), flow.companies?.map((c) => c.name)])]);

  it('joins flows, and names companies when every one is limited', () => {
    expect(mergeFlows([{ messages: [orders], companies: [north] }, { messages: [orders, bills], companies: [south] }])).toEqual({ messages: [orders, bills], companies: [north, south] });
    expect(mergeFlows([{ messages: [orders], companies: [north] }, { messages: [orders], companies: [] }])).toEqual({ messages: [orders], companies: [] });
  });

  it('says what a deployment relays apart from what it receives and sends', () => {
    const flow = { messages: [orders], companies: [north] };
    const edges = [edge(A, T, X1, 'extract', flow), edge(T, B, X1, 'load', flow), edge(T, C, X2, 'direct', { messages: [bills], companies: [] })];
    const data = { nodes: [], interfaces: [{ id: id(900) }], technical: { nodes: [A, T, B, C].map((node) => ({ id: node })), edges } } as unknown as TargetMapResponse;
    expect(sides(data, T)).toEqual([['sent', [[id(900), ['Bills'], []]]], ['relayed', [[id(900), ['Orders'], ['North']]]]]);
    expect(sides(data, B)).toEqual([['received', [[id(900), ['Orders'], ['North']]]]]);
  });
});

describe('technicalWithinDepth', () => {
  it('does not cross from one input to the unrelated delivery in the same instance and relay', () => {
    const instance = id(1010);
    const edges = [edge(A, T, instance, 'extract', { branch_indices: [0] }), edge(T, B, instance, 'load', { branch_indices: [0] }),
      edge(C, T, instance, 'extract', { branch_indices: [1] }), edge(T, D, instance, 'load', { branch_indices: [1] })];
    expect(drawn(edges, [A], 1)).toEqual({ nodes: ['A', 'B', 'T'], links: ['A>T', 'T>B'] });
  });

  it('gives each link the paths it carries, those out of reach left out', () => {
    // One entry delivered to B and to D: its link belongs to both paths, until the depth leaves D out.
    const instance = id(1011);
    const other = id(1012);
    const edges = [edge(A, T, instance, 'extract', { branch_indices: [0, 1] }), edge(T, B, instance, 'load', { branch_indices: [0] }),
      edge(T, D, instance, 'load', { branch_indices: [1] }), edge(D, E, other, 'direct', { branch_indices: [] })];
    const technical = { nodes: [], edges };
    const built = buildTargetTechnicalGraph(t, { nodes: [], interfaces: [], technical } as unknown as TargetMapResponse);
    expect(built.links.map((link) => link.paths)).toEqual([[`${instance}:0`, `${instance}:1`], [`${instance}:0`], [`${instance}:1`], [edges[3].usages[0].id]]);
    const near = technicalWithinDepth({ ...graph(edges), links: built.links }, edges, [B], 1);
    expect(near.links.map((link) => link.paths)).toEqual([[`${instance}:0`], [`${instance}:0`]]);
  });

  const [X, Y, Z] = [id(11), id(12), id(13)];

  it('draws a link only when the whole path of one of its instances is within reach', () => {
    // X = A → T → B, Y = A → T → D; from B at depth 1, Y reaches D at depth 2.
    const edges = [edge(A, T, X, 'extract'), edge(T, B, X, 'load'), edge(A, T, Y, 'extract'), edge(T, D, Y, 'load')];
    expect(drawn(edges, [B], 1)).toEqual({ nodes: ['A', 'B', 'T'], links: ['A>T', 'T>B'] });
  });

  it('opens from a deployment only the instances where it is a source or a target, whatever its other roles', () => {
    // X = A → T → B, Y = C → T → D, and T is the source of Z = T → E.
    const edges = [edge(A, T, X, 'extract'), edge(T, B, X, 'load'), edge(C, T, Y, 'extract'), edge(T, D, Y, 'load'), edge(T, E, Z, 'direct')];
    expect(drawn(edges, [A], 2)).toEqual({ nodes: ['A', 'B', 'T'], links: ['A>T', 'T>B'] });
    // A root opens every instance that uses it.
    expect(drawn(edges, [T], 1)).toEqual({ nodes: ['A', 'B', 'C', 'D', 'E', 'T'], links: ['A>T', 'C>T', 'T>B', 'T>D', 'T>E'] });
  });
});

describe('buildTargetTechnicalGraph', () => {
  const data = (edges: TargetMapEdge[]): TargetMapResponse => ({
    environment: 'prod', lifecycles: ['active'], companies: [], nodes: [],
    interfaces: [{ id: id(900), interface_id: 'MOV-1', interface_reference: 'INT-1', name: 'Movements', lifecycle: 'active', criticality: 'high', contains_pii: false, integration_route_type: 'direct',
      bindings_count: 1, instances: [] }],
    technical: { nodes: [], edges },
  });
  const labels = (edges: TargetMapEdge[]) => buildTargetTechnicalGraph(t, data(edges)).links.map((link) => link.labelDetail);

  it('writes no gap when the server cannot tell', () => {
    const unknown = edge(A, B, id(11), 'direct', { cross_environment: null, outside_interface_instance_environment: null });
    expect(labels([{ ...unknown, cross_environment: null, outside_interface_instance_environment: null }]))
      .toEqual(['it:enums.legType.direct {"defaultValue":"direct"}']);
  });

  it('names the instance of two links of one usage between the same deployments, and only then', () => {
    const north = edge(A, B, id(11), 'direct', { interface_instance_name: 'North' });
    const unnamed = edge(A, B, id(12), 'direct');
    const alone = edge(A, C, id(13), 'direct', { interface_instance_name: 'South' });
    expect(labels([north, unnamed, alone])).toEqual([
      'North · it:enums.legType.direct {"defaultValue":"direct"}',
      'enums.environment.prod · it:enums.legType.direct {"defaultValue":"direct"}',
      'it:enums.legType.direct {"defaultValue":"direct"}',
    ]);
  });
});
