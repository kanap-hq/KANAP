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

export type Header = { id: string; source_application_id: string | null; target_application_id: string | null; integration_route_type: string | null };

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

/** The business end of a few interfaces, or of an assistant group, including old rows without local ends (`readBusinessSides` for many). */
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

type BusinessSides = Record<'sources' | 'targets' | 'routes', Array<string | null>>;

/**
 * `businessEndSql` of both sides and `routeTypesSql` for the interfaces `headers`, their legs read once by ids: read for
 * each row, a planner with stale statistics reads the legs of the workspace each time.
 */
export async function readBusinessSides(mg: EntityManager, tenantId: string, headers: Header[]): Promise<Map<string, BusinessSides>> {
  const legs = groupBy(await mg.query<Array<{ interface_id: string; leg_type: string; source_application_id: string | null; target_application_id: string | null }>>(
    `SELECT l.interface_id, l.leg_type, l.source_application_id, l.target_application_id
       FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, [tenantId, headers.map((i) => i.id)]), (l) => l.interface_id);
  const or = (values: Array<string | null>, header: string | null) => {
    const present = [...new Set(values)].filter((value) => value !== null).sort();
    return present.length ? present : [header];
  };
  return new Map(headers.map((i) => {
    const local = legs.get(i.id) ?? [];
    return [i.id, {
      sources: or(local.map((l) => l.source_application_id), i.source_application_id),
      targets: or(local.map((l) => l.target_application_id), i.target_application_id),
      routes: or(local.map((l) => (!l.target_application_id || !['direct', 'load'].includes(l.leg_type) ? null
        : l.leg_type === 'direct' ? 'direct' : 'via_middleware')), i.integration_route_type),
    }];
  }));
}

/** The values of a column of the list, each one a filter reads, and the text the column sorts and searches on. */
type EndColumn = { values: Array<string | null>; text: string | null };
export const END_COLUMNS = ['source_application_name', 'target_application_name', 'integration_route_type'] as const;
export type EndColumns = Record<(typeof END_COLUMNS)[number], EndColumn>;

/** The names of the sources and targets (`endNamesSql`) and the routes of the interfaces of `sides`. */
export async function readEndColumns(mg: EntityManager, tenantId: string, sides: Map<string, BusinessSides>): Promise<Map<string, EndColumns>> {
  const wanted = [...new Set([...sides.values()].flatMap((side) => [...side.sources, ...side.targets]))].filter(Boolean);
  const applications: Array<{ id: string; name: string }> = wanted.length ? await mg.query(
    'SELECT a.id, a.name FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) ORDER BY a.name, a.id', [tenantId, wanted]) : [];
  const at = new Map(applications.map((application, i) => [application.id, i]));
  const named = (ids: Array<string | null>): EndColumn => {
    const known = ids.map((id) => at.get(id ?? '')).filter((i) => i !== undefined).sort((a, b) => a - b).map((i) => applications[i].name);
    return { values: ids.map((id) => applications[at.get(id ?? '') ?? -1]?.name ?? null), text: known.length ? known.join(', ') : null };
  };
  return new Map([...sides].map(([id, { sources, targets, routes }]) => [id, { source_application_name: named(sources),
    target_application_name: named(targets), integration_route_type: { values: routes, text: routes.filter(Boolean).join(',') } }]));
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
