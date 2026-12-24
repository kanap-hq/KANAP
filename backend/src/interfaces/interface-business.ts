import type { EntityManager } from 'typeorm';
import { groupBy, type Delivery, type LocalLeg } from './interface-deliveries';

export type BusinessPair = {
  source_application_id: string;
  target_application_id: string;
  input_leg_id: string;
  output_leg_id: string;
  route: Delivery['route'];
};

/** Resolve each side independently. An old binary may have written a bare leg.
 * Once the side has local ends, a missing one is unknown, even with a header. */
export function businessEnds(
  header: { source_application_id: string | null; target_application_id: string | null },
  legs: Pick<LocalLeg, 'id' | 'source_application_id' | 'target_application_id' | 'from_role' | 'to_role'>[], excluded: string[] = [],
) {
  function side(role: 'source' | 'target') {
    const field = role === 'source' ? 'source_application_id' : 'target_application_id';
    const local = legs.filter(l => role === 'source' ? l.from_role === role : l.to_role === role);
    const fallback = local.some(l => l[field]) ? null : header[field];
    return new Map(local.filter(l => !excluded.includes(l.id)).map(l => [l.id, l[field] ?? fallback]));
  }
  return { sources: side('source'), targets: side('target') };
}

/** A common deployment is never proof of a business dependency. */
export function businessPairs(ends: ReturnType<typeof businessEnds>, deliveries: Delivery[]): BusinessPair[] {
  return deliveries.flatMap(d => {
    const target = ends.targets.get(d.output_leg_id);
    return d.input_leg_ids.flatMap(input => {
      const source = ends.sources.get(input);
      return source && target ? [{ source_application_id: source, target_application_id: target,
        input_leg_id: input, output_leg_id: d.output_leg_id, route: d.route }] : [];
    });
  });
}

/**
 * The flows an instance deploys: a flow described and deployed nowhere is not drawn. One whose other end is still to
 * complete is, unless that end already belongs to a flow deployed on both sides. `legs`: those a drawn end comes from.
 */
export function deployedPairs(all: BusinessPair[], usages: { interface_leg_id: string }[]) {
  const used = new Set(usages.map((usage) => usage.interface_leg_id));
  const whole = all.filter((pair) => used.has(pair.input_leg_id) && used.has(pair.output_leg_id));
  const settled = new Set(whole.flatMap((pair) => [pair.input_leg_id, pair.output_leg_id]));
  const pairs = all.filter((pair) => whole.includes(pair)
    || [pair.input_leg_id, pair.output_leg_id].some((leg) => used.has(leg) && !settled.has(leg)));
  return { pairs, legs: new Set([...used, ...pairs.flatMap((pair) => [pair.input_leg_id, pair.output_leg_id])]) };
}

/** Resolve each occurrence separately, including unresolved upstream choices. */
export function businessBranches(
  ends: ReturnType<typeof businessEnds>, path: Pick<import('./interface-usage-read').InterfacePath, 'deliveries' | 'branches'>,
) {
  const pairs = new Map(businessPairs(ends, path.deliveries).map(pair => [pair.input_leg_id + ':' + pair.output_leg_id, pair]));
  return path.branches.flatMap(branch => {
    const pair = pairs.get(branch.input_leg_id + ':' + branch.output_leg_id);
    const ids = [branch.input_binding_id, ...branch.step_binding_ids, branch.output_binding_id].filter((id): id is string => !!id);
    return pair ? [{ pair, ids }] : [];
  });
}

export function only<T>(values: Iterable<T>) {
  const unique = new Set(values);
  return unique.size === 1 ? [...unique][0] : null;
}

type Header = { id: string; source_application_id: string | null; target_application_id: string | null; integration_route_type: string | null };

/** Functional view, before any selection. Query count independent of the number of deliveries. */
export async function readBusinessRoutes(mg: EntityManager, tenant: string, rows: Header[]) {
  const ids = rows.map(r => r.id);
  if (!ids.length) return new Map<string, ReturnType<typeof summarize>>();
  const legs = groupBy(await mg.query<LocalLeg[]>(`
    SELECT id, interface_id, from_role, to_role, leg_type, source_application_id, target_application_id
    FROM interface_legs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`, [tenant, ids]), l => l.interface_id);
  function summarize(row: Header) {
    const local = legs.get(row.id) ?? [];
    const ends = businessEnds(row, local);
    const routes = local.flatMap(l => l.leg_type === 'load' && l.target_application_id ? ['via_middleware']
      : l.leg_type === 'direct' && l.target_application_id ? ['direct'] : []);
    const present = (values: Iterable<string | null>) => [...new Set(values)].filter((id): id is string => !!id);
    return {
      sources: present(local.length ? ends.sources.values() : [row.source_application_id]),
      targets: present(local.length ? ends.targets.values() : [row.target_application_id]),
      routes: routes.length ? [...new Set(routes)].sort() : row.integration_route_type ? [row.integration_route_type] : [],
    };
  }
  return new Map(rows.map(row => [row.id, summarize(row)]));
}

/** The same set semantics in grid filters and assistant groups, including old rows without local ends. */
export function businessEndSql(role: 'source' | 'target', alias = 'i') {
  const field = role === 'source' ? 'source_application_id' : 'target_application_id';
  return `COALESCE((SELECT array_agg(DISTINCT e.${field}) FROM interface_legs e
    WHERE e.tenant_id = ${alias}.tenant_id AND e.interface_id = ${alias}.id AND e.${field} IS NOT NULL), ARRAY[${alias}.${field}])`;
}

export const routeTypesSql = `COALESCE((SELECT array_agg(DISTINCT CASE e.leg_type WHEN 'direct' THEN 'direct' ELSE 'via_middleware' END)
  FROM interface_legs e WHERE e.tenant_id = i.tenant_id AND e.interface_id = i.id AND e.leg_type IN ('direct','load') AND e.target_application_id IS NOT NULL),
  ARRAY[i.integration_route_type::text])`;

export function endNamesSql(role: 'source' | 'target') {
  return `(SELECT string_agg(ae.name, ', ' ORDER BY ae.name, ae.id) FROM applications ae
    WHERE ae.tenant_id = i.tenant_id AND ae.id = ANY((${businessEndSql(role)})::uuid[]))`;
}

/** Include the historical header only on a side with no local business end. */
export const interfacesAtApplication = `
  SELECT l.interface_id AS id FROM interface_legs l
   WHERE l.tenant_id = $1 AND $2 IN (l.source_application_id, l.target_application_id)
  UNION SELECT i.id FROM interfaces i WHERE i.tenant_id = $1 AND (
    (i.source_application_id = $2 AND i.id NOT IN (SELECT interface_id FROM interface_legs
      WHERE tenant_id = $1 AND source_application_id IS NOT NULL))
    OR (i.target_application_id = $2 AND i.id NOT IN (SELECT interface_id FROM interface_legs
      WHERE tenant_id = $1 AND target_application_id IS NOT NULL)))`;
