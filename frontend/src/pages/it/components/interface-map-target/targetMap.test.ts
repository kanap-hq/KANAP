import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { buildTargetTechnicalGraph, technicalWithinDepth, type TargetMapEdge, type TargetMapResponse } from './targetMap';

const t = ((key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)) as unknown as TFunction;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// Deployments A, T (a relay), B, C, D, E.
const [A, T, B, C, D, E] = [1, 2, 3, 4, 5, 6].map(id);
const NAMES: Record<string, string> = { [A]: 'A', [T]: 'T', [B]: 'B', [C]: 'C', [D]: 'D', [E]: 'E' };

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

describe('technicalWithinDepth', () => {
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
