import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { applicationFlows, buildTargetBusinessGraph, buildTargetTechnicalGraph, linkFlows, mergeFlows, technicalWithinDepth, type TargetMapEdge, type TargetMapResponse } from './targetMap';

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

describe('business contributions', () => {
  it('keeps only explicit pairs, including two paths with the same applications', () => {
    const data = { nodes: [A, B, C].map(id => ({ id, is_business: true })), interfaces: [
      { id: 'one', source_application_id: A, target_application_id: C, business_pairs: [] },
      { id: 'two', business_pairs: ['direct', 'via_middleware'].map((route, i) => ({
        route, source_application_id: A, target_application_id: B, input_leg_id: id(i), output_leg_id: id(3),
        instance_ids: [id(80)], binding_ids: [id(90 + i)],
      })) },
    ] } as unknown as TargetMapResponse;
    const { links } = buildTargetBusinessGraph(data);
    expect(new Set(links.map(l => l.id)).size).toBe(2);
    expect(links.map(l => [l.source, l.target, l.hasMiddleware, l.bindingIds])).toEqual([
      [A, B, false, [id(90)]], [A, B, true, [id(91)]],
    ]);
  });
});

describe('what travels', () => {
  const [orders, bills] = [{ id: id(700), name: 'Orders' }, { id: id(701), name: 'Bills' }];
  const [north, south] = [{ id: id(710), name: 'North' }, { id: id(711), name: 'South' }];
  const sides = (data: TargetMapResponse, node: string) => applicationFlows(data, node)
    .map(({ side, rows }) => [side, rows.map(({ intf, flow }) => [intf.id, flow.messages.map((m) => m.name), flow.companies?.map((c) => c.name)])]);

  it('joins the flows of an application by interface, and names companies when every flow is limited', () => {
    const pair = (n: number, source: string, target: string, flows: object[]) => ({ source_application_id: source, target_application_id: target,
      input_leg_id: id(n), output_leg_id: id(n), route: 'direct', instance_ids: [], binding_ids: [], flows });
    const data = { nodes: [], interfaces: [
      { id: 'one', business_pairs: [pair(1, A, B, [{ interface_instance_id: X1, messages: [orders], companies: [north] },
        { interface_instance_id: X2, messages: [orders, bills], companies: [south] }])] },
      { id: 'two', business_pairs: [pair(2, B, A, [{ interface_instance_id: X1, messages: [], companies: [] }])] },
    ] } as unknown as TargetMapResponse;
    expect(sides(data, A)).toEqual([['received', [['two', [], []]]], ['sent', [['one', ['Orders', 'Bills'], ['North', 'South']]]]]);
    expect(linkFlows(data.interfaces[0], `one:${id(1)}:${id(1)}`)).toHaveLength(2);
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
    interfaces: [{ id: id(900), interface_id: 'MOV-1', interface_reference: 'INT-1', name: 'Movements', source_application_id: null,
      target_application_id: null, lifecycle: 'active', criticality: 'high', contains_pii: false, integration_route_type: 'direct',
      bindings_count: 1, has_middleware: false, middleware_application_ids: [], instances: [] }],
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
