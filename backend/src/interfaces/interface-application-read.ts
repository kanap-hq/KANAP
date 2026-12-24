import { interfacesAtApplication, businessEnds, businessBranches, only, readBusinessRoutes } from './interface-business';
import { readInterfaceUsage } from './interface-usage-read';
import { groupBy } from './interface-deliveries';
import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { readDeploymentDesignations, type DeploymentDesignation } from '../app-instances/deployment-designation';
import { moduleRightRequired } from '../auth/module-right-required';
import {
  hasInterfaceInstanceFilter, readKeptInterfaceInstances, type InterfaceEndRole, type InterfaceInstanceSelection,
} from './interface-instance-selection';
import { assertInterfaceUsageReader, ENVIRONMENTS, type InterfaceUsageReader } from './services/interfaces-base.service';

/** The reader may read applications, and the application exists in its tenant. */
async function openApplication(mg: EntityManager, tenantId: string, reader: InterfaceUsageReader, applicationId: string) {
  if (reader.tenantId !== tenantId) throw moduleRightRequired('applications', 'reader');
  await assertInterfaceUsageReader(mg, reader);
  const id = String(applicationId ?? '').trim().toLowerCase();
  const found = isUuid(id) ? await mg.query('SELECT 1 FROM applications WHERE tenant_id = $1 AND id = $2', [tenantId, id]) : [];
  if (!found.length) throw new NotFoundException('Application not found');
  return id;
}

const rank = (environment: string | null) => {
  const at = ENVIRONMENTS.findIndex((known) => known === environment);
  return at < 0 ? ENVIRONMENTS.length : at;
};
const ROLE_ORDER: InterfaceEndRole[] = ['source', 'middleware', 'target'];

export type ApplicationInterfaceEntry = {
  id: string;
  interface_reference: string | null;
  interface_id: string | null;
  name: string;
  source_application_id: string | null;
  source_application_name: string | null;
  source_application_reference: string | null;
  target_application_id: string | null;
  target_application_name: string | null;
  target_application_reference: string | null;
  middleware_application_ids: string[];
  middleware_application_names: string[];
  via_middleware: boolean;
  counterparts?: Array<{ id: string; name: string; sequential_id: string | null; routes: string[]; roles: InterfaceEndRole[]; middleware_names: string[] }>;
  usages?: Array<{ id: string; status: string | null; label: string | null }>;
  /** Null when no deployment of the application is an end of a usage of this interface (or of the instances kept). */
  interface_instance_id: string | null;
  interface_instance_name: string | null;
  /** The attachment of the interface instance. */
  environment: string | null;
  /** The application's deployment that is an end of the instance's usages. */
  deployment: DeploymentDesignation | null;
  /** Its roles on those usages, as their local legs state them. */
  roles: InterfaceEndRole[];
  /** The effective integration tools of those usages. */
  integration_tools: Array<{ id: string; name: string }>;
};

type Lookup = { rows: <T>(sql: string, ids: Iterable<string | null | undefined>, ...more: unknown[]) => Promise<T[]> };
/** `SELECT ... WHERE tenant_id = $1 AND ... = ANY($2)` for the ids given, none read without one. */
function lookup(mg: EntityManager, tenantId: string): Lookup {
  return {
    rows: async (sql, ids, ...more) => {
      const wanted = [...new Set([...ids].filter((id): id is string => !!id))];
      return wanted.length ? mg.query(sql, [tenantId, wanted, ...more]) : [];
    },
  };
}
type InterfaceRow = Omit<ApplicationInterfaceEntry, 'interface_instance_id' | 'interface_instance_name' | 'environment' | 'deployment' | 'roles'
  | 'integration_tools' | 'via_middleware'> & { route_via_middleware: boolean; is_middleware: boolean; is_integration_tool: boolean };
type ApplicationEnd = { interface_id: string; interface_instance_id: string; interface_instance_name: string | null; environment: string;
  app_instance_id: string; role: InterfaceEndRole | null; tool_id: string | null; tool_name: string | null };

/**
 * The interfaces an application's tab lists, by name: those of its business ends, and those with a usage (on an existing
 * leg) that names one of its deployments, has it as integration tool, or belongs to an interface declaring it as middleware.
 * One table at a time by ids: joined, a planner with stale statistics scans the usages of the workspace for each interface.
 */
export async function readApplicationInterfaceRows(mg: EntityManager, tenantId: string, appId: string): Promise<InterfaceRow[]> {
  const { rows } = lookup(mg, tenantId);
  const deployments = await rows<{ id: string }>('SELECT s.id FROM app_instances s WHERE s.tenant_id = $1 AND s.application_id = ANY($2::uuid[])', [appId]);
  const ends = await rows<{ id: string; interface_id: string; interface_leg_id: string }>(`SELECT b.id, b.interface_id, b.interface_leg_id
    FROM interface_bindings b WHERE b.tenant_id = $1 AND (b.source_instance_id = ANY($2::uuid[]) OR b.target_instance_id = ANY($2::uuid[]))`,
  deployments.map((d) => d.id));
  const tooled = await rows<{ id: string; interface_id: string; interface_leg_id: string }>(`SELECT b.id, b.interface_id, b.interface_leg_id
    FROM interface_bindings b WHERE b.tenant_id = $1 AND b.integration_tool_application_id = ANY($2::uuid[])`, [appId]);
  const declaring = new Set((await rows<{ interface_id: string }>(`SELECT m.interface_id FROM interface_middleware_applications m
    WHERE m.tenant_id = $1 AND m.application_id = ANY($2::uuid[])`, [appId])).map((m) => m.interface_id));
  const ofDeclaring = await rows<{ id: string; interface_id: string; interface_leg_id: string }>(`SELECT b.id, b.interface_id, b.interface_leg_id
    FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`, declaring);
  const usages = [...ends, ...tooled, ...ofDeclaring];
  const legs = new Set((await rows<{ id: string }>('SELECT l.id FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
    usages.map((b) => b.interface_leg_id))).map((l) => l.id));
  const byUsage = new Set(usages.filter((b) => legs.has(b.interface_leg_id)).map((b) => b.interface_id));
  const business = await mg.query<Array<{id: string}>>(interfacesAtApplication, [tenantId, appId]);
  const found = await rows<{ id: string; interface_reference: string | null; interface_id: string | null; name: string;
    source_application_id: string | null; target_application_id: string | null; integration_route_type: string }>(`SELECT i.id, i.interface_reference,
      i.interface_id, i.name, i.source_application_id, i.target_application_id, i.integration_route_type
    FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) ORDER BY lower(i.name), i.id`, [...business.map((i) => i.id), ...byUsage]);
  const links = await rows<{ interface_id: string; application_id: string }>(`SELECT m.interface_id, m.application_id
    FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.interface_id = ANY($2::uuid[])`, found.map((i) => i.id));
  const routes = await readBusinessRoutes(mg, tenantId, found);
  const applications = await rows<{ id: string; name: string; sequential_id: string | null }>(`SELECT a.id, a.name, a.sequential_id
    FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) ORDER BY a.name, a.id`,
  [...[...routes.values()].flatMap(r => [...r.sources, ...r.targets]), ...links.map((m) => m.application_id)]);
  const at = new Map(applications.map((a, i) => [a.id, { ...a, at: i }]));
  const tools = new Set(tooled.map((b) => b.interface_id));
  const linked = new Map<string, Array<{ id: string; name: string; at: number }>>();
  for (const m of links) {
    const application = at.get(m.application_id);
    if (!application) continue;
    if (!linked.has(m.interface_id)) linked.set(m.interface_id, []);
    linked.get(m.interface_id)!.push(application);
  }
  return found.map((i) => {
    const route = routes.get(i.id)!;
    const [sa, ta] = [at.get(only(route.sources) ?? ''), at.get(only(route.targets) ?? '')];
    const names = (ids: string[]) => ids.map(id => at.get(id)?.name).filter(Boolean).sort().join(', ') || null;
    const middleware = (linked.get(i.id) ?? []).sort((a, b) => a.at - b.at);
    return {
      id: i.id, interface_reference: i.interface_reference, interface_id: i.interface_id, name: i.name,
      source_application_id: sa?.id ?? null, source_application_name: names(route.sources), source_application_reference: sa?.sequential_id ?? null,
      target_application_id: ta?.id ?? null, target_application_name: names(route.targets), target_application_reference: ta?.sequential_id ?? null,
      middleware_application_ids: middleware.map((a) => a.id), middleware_application_names: middleware.map((a) => a.name),
      route_via_middleware: route.routes.includes('via_middleware'), is_middleware: declaring.has(i.id), is_integration_tool: tools.has(i.id),
    };
  });
}

/**
 * The ends of the usages of `interfaceIds` that are deployments of the application: the usage's instance in its
 * attachment, the deployment, its role on the local leg, the effective integration tool; under a selection, only the
 * instances `kept`. One table at a time by ids.
 */
export async function readApplicationEnds(
  mg: EntityManager, tenantId: string, appId: string, interfaceIds: string[], kept: Set<string> | null,
): Promise<ApplicationEnd[]> {
  const { rows } = lookup(mg, tenantId);
  const usages = await rows<{ interface_id: string; interface_instance_id: string; environment: string; interface_leg_id: string;
    source_instance_id: string | null; target_instance_id: string | null; integration_tool_application_id: string | null }>(
    `SELECT b.interface_id, b.interface_instance_id, b.environment, b.interface_leg_id, b.source_instance_id, b.target_instance_id,
            b.integration_tool_application_id
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`, interfaceIds);
  const deployments = new Map((await rows<{ id: string; application_id: string }>(
    'SELECT s.id, s.application_id FROM app_instances s WHERE s.tenant_id = $1 AND s.id = ANY($2::uuid[])',
    usages.flatMap((b) => [b.source_instance_id, b.target_instance_id]))).map((d) => [d.id, d]));
  const mine = usages.filter((b) => [b.source_instance_id, b.target_instance_id].some((id) => deployments.get(id ?? '')?.application_id === appId));
  const paths = new Map((await rows<{ id: string; interface_id: string; environment: string; name: string | null }>(
    'SELECT p.id, p.interface_id, p.environment, p.name FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])',
    mine.map((b) => b.interface_instance_id))).map((p) => [p.id, p]));
  const legs = new Map((await rows<{ id: string; interface_id: string; from_role: InterfaceEndRole; to_role: InterfaceEndRole }>(
    'SELECT l.id, l.interface_id, l.from_role, l.to_role FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
    mine.map((b) => b.interface_leg_id))).map((l) => [l.id, l]));
  const tools = new Map((await rows<{ id: string; name: string }>('SELECT a.id, a.name FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])',
    mine.map((b) => b.integration_tool_application_id))).map((a) => [a.id, a]));
  return mine.flatMap((b) => {
    const path = paths.get(b.interface_instance_id);
    if (!path || (kept && !kept.has(path.id))) return [];
    const found = legs.get(b.interface_leg_id);
    const leg = found?.interface_id === b.interface_id ? found : undefined;
    const tool = tools.get(b.integration_tool_application_id ?? '');
    return ([[b.source_instance_id, leg?.from_role], [b.target_instance_id, leg?.to_role]] as const).flatMap(([id, role]) => {
      const d = deployments.get(id ?? '');
      return d?.application_id === appId ? [{ interface_id: b.interface_id, interface_instance_id: path.id, interface_instance_name: path.name,
        environment: path.environment, app_instance_id: d.id, role: role ?? null, tool_id: tool?.id ?? null, tool_name: tool?.name ?? null }] : [];
    });
  });
}

/**
 * The interfaces of an application: one entry per interface, interface instance and deployment of the application
 * that is an end of one of the instance's usages. An interface the historical tab lists without such a usage (an
 * unbound interface of its business ends, a declared middleware or an integration tool) keeps one entry without
 * instance, so every interface of `listByApplication` is listed. One more is listed: an interface whose usage runs
 * through a deployment of the application, though the application is no longer declared as its middleware. A
 * deployment that does not resolve leaves the known end of its usage. A selection with an instance filter keeps only
 * the entries of its instances.
 */
export async function readApplicationInterfaces(
  mg: EntityManager, tenantId: string, reader: InterfaceUsageReader, applicationId: string,
  selection?: InterfaceInstanceSelection,
): Promise<{ items: ApplicationInterfaceEntry[] }> {
  const appId = await openApplication(mg, tenantId, reader, applicationId);
  const interfaces = await readApplicationInterfaceRows(mg, tenantId, appId);
  if (!interfaces.length) return { items: [] };
  const filtered = selection != null && hasInterfaceInstanceFilter(selection);
  const kept = filtered ? new Set((await readKeptInterfaceInstances(mg, tenantId, selection!, interfaces.map((row) => row.id))).map((row) => row.id)) : null;
  const ends = await readApplicationEnds(mg, tenantId, appId, interfaces.map((row) => row.id), kept);
  const designations = await readDeploymentDesignations(mg, tenantId, ends.map((end) => end.app_instance_id));
  const usage = await readInterfaceUsage(mg, tenantId, interfaces.map(i => i.id));
  const paths = new Map(usage.paths.map(p => [p.id, p]));
  const legs = groupBy(usage.local ?? [], l => l.interface_id);
  const local = new Map((usage.local ?? []).map(l => [l.id, l]));
  const apps = await lookup(mg, tenantId).rows<{ id: string; name: string; sequential_id: string | null }>(
    'SELECT id, name, sequential_id FROM applications WHERE tenant_id=$1 AND id=ANY($2::uuid[]) ORDER BY name,id',
    [...local.values()].flatMap(l => [l.source_application_id, l.target_application_id])
      .concat(interfaces.flatMap(i => [i.source_application_id, i.target_application_id])));
  function details(row: InterfaceRow | Omit<InterfaceRow, 'route_via_middleware' | 'is_middleware' | 'is_integration_tool'>,
    instance: string, deployment: string) {
    const path = paths.get(instance);
    if (!path) return {};
    const own = path.usages.filter(u => u.source_instance_id === deployment || u.target_instance_id === deployment);
    const ids = new Set(own.map(u => u.id));
    const peers = new Map<string, { routes: Set<string>; roles: Set<InterfaceEndRole>; middleware: Set<string> }>();
    const byId = new Map(path.usages.map(u => [u.id, u]));
    const middlewares = new Map<string, string>();
    const relays = (bindingIds: Iterable<string | null>) => {
      const names = new Set<string>();
      for (const id of bindingIds) {
        const u = id && byId.get(id);
        if (!u) continue;
        for (const side of ['source', 'target'] as const) {
          if ((side === 'source' ? u.from_role : u.to_role) !== 'middleware') continue;
          const app = u[`${side}_application_id`], name = u[`${side}_application_name`];
          if (app && name) {
            middlewares.set(app, name);
            if (app !== appId) names.add(name);
          }
        }
      }
      return names;
    };
    relays(ids);
    const ends = businessEnds(row, legs.get(row.id) ?? [], path.excluded_leg_ids);
    for (const { pair, ids: bindings } of businessBranches(ends, path)) {
      if (!bindings.some(id => ids.has(id))) continue;
      const via = relays(bindings);
      for (const id of [pair.source_application_id, pair.target_application_id]) {
        if (id === appId) continue;
        const peer = peers.get(id) ?? { routes: new Set<string>(), roles: new Set<InterfaceEndRole>(), middleware: new Set<string>() };
        via.forEach(name => peer.middleware.add(name));
        peer.routes.add(pair.route);
        peer.roles.add(id === pair.source_application_id ? 'source' : 'target');
        peers.set(id, peer);
      }
    }
    return {
      usages: own.map(u => ({ id: u.id, status: u.status, label: local.get(u.interface_leg_id)?.flow_label ?? null })),
      counterparts: apps.filter(a => peers.has(a.id)).map(a => {
        const peer = peers.get(a.id)!;
        return { ...a, routes: [...peer.routes].sort(), roles: [...peer.roles].sort(), middleware_names: [...peer.middleware].sort() };
      }),
      middleware_application_ids: [...middlewares.keys()], middleware_application_names: [...middlewares.values()],
      via_middleware: own.some(u => u.leg_type !== 'direct'),
    };
  }

  type Found = (typeof ends)[number] & { roles: Set<InterfaceEndRole>; tools: Map<string, string> };
  const found = new Map<string, Found>();
  for (const end of ends) {
    const key = `${end.interface_instance_id}:${end.app_instance_id}`;
    const entry = found.get(key) ?? { ...end, roles: new Set(), tools: new Map() };
    if (end.role && ROLE_ORDER.includes(end.role)) entry.roles.add(end.role);
    if (end.tool_id) entry.tools.set(end.tool_id, end.tool_name ?? '');
    found.set(key, entry);
  }
  const byInterface = new Map<string, Found[]>();
  for (const entry of found.values()) byInterface.set(entry.interface_id, [...(byInterface.get(entry.interface_id) ?? []), entry]);

  const items: ApplicationInterfaceEntry[] = [];
  for (const { route_via_middleware, is_middleware, is_integration_tool, ...row } of interfaces) {
    const base = { ...row, middleware_application_ids: row.middleware_application_ids ?? [],
      middleware_application_names: row.middleware_application_names ?? [],
      via_middleware: route_via_middleware || is_middleware || is_integration_tool };
    const entries = (byInterface.get(row.id) ?? []).map((entry) => ({
      ...base, ...details(row, entry.interface_instance_id, entry.app_instance_id),
      interface_instance_id: entry.interface_instance_id,
      interface_instance_name: entry.interface_instance_name,
      environment: entry.environment,
      deployment: designations.get(entry.app_instance_id.toLowerCase()) ?? null,
      roles: ROLE_ORDER.filter((role) => entry.roles.has(role)),
      integration_tools: [...entry.tools].map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    })).sort((a, b) => rank(a.environment) - rank(b.environment)
      || (a.interface_instance_name ?? '').localeCompare(b.interface_instance_name ?? '', undefined, { sensitivity: 'base' })
      || a.interface_instance_id.localeCompare(b.interface_instance_id)
      || rank(a.deployment?.environment ?? null) - rank(b.deployment?.environment ?? null)
      || (a.deployment?.id ?? '').localeCompare(b.deployment?.id ?? ''));
    if (entries.length) items.push(...entries);
    else if (!filtered) {
      const definitions = legs.get(row.id) ?? [];
      const ambiguous = !row.source_application_id || !row.target_application_id
        || definitions.some(l => l.leg_type === 'direct') && definitions.some(l => l.leg_type === 'load');
      const roles = ambiguous ? ROLE_ORDER.filter(role => role === 'middleware' ? is_middleware
        : definitions.some(l => (role === 'source' ? l.source_application_id : l.target_application_id) === appId)) : [];
      items.push({ ...base, interface_instance_id: null, interface_instance_name: null, environment: null,
        deployment: null, roles, integration_tools: [], ...(ambiguous && { counterparts: [], via_middleware: false }) });
    }
  }
  return { items };
}
