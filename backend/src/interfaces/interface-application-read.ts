import { interfacesAtApplication, businessEnds, businessBranches, only, readBusinessRoutes } from './interface-business';
import { readInterfaceUsage } from './interface-usage-read';
import { groupBy } from './interface-deliveries';
import { BadRequestException, NotFoundException } from '@nestjs/common';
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
  const configs = await rows<{ id: string }>(`SELECT c.id FROM interface_shared_configs c
    WHERE c.tenant_id = $1 AND c.integration_tool_application_id = ANY($2::uuid[])`, [appId]);
  const tooled: Array<{ id: string; interface_id: string; interface_leg_id: string }> = await mg.query(`SELECT b.id, b.interface_id, b.interface_leg_id
    FROM interface_bindings b WHERE b.tenant_id = $1 AND ((b.shared_config_id IS NULL AND b.integration_tool_application_id = $2)
      OR b.shared_config_id = ANY($3::uuid[]))`, [tenantId, appId, configs.map((c) => c.id)]);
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
    source_instance_id: string | null; target_instance_id: string | null; shared_config_id: string | null; integration_tool_application_id: string | null }>(
    `SELECT b.interface_id, b.interface_instance_id, b.environment, b.interface_leg_id, b.source_instance_id, b.target_instance_id,
            b.shared_config_id, b.integration_tool_application_id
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
  const configs = new Map((await rows<{ id: string; integration_tool_application_id: string | null }>(
    'SELECT c.id, c.integration_tool_application_id FROM interface_shared_configs c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])',
    mine.map((b) => b.shared_config_id))).map((c) => [c.id, c]));
  const toolOf = (b: (typeof mine)[number]) => (b.shared_config_id == null ? b.integration_tool_application_id
    : configs.get(b.shared_config_id)?.integration_tool_application_id ?? null);
  const tools = new Map((await rows<{ id: string; name: string }>('SELECT a.id, a.name FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])',
    mine.map(toolOf))).map((a) => [a.id, a]));
  return mine.flatMap((b) => {
    const path = paths.get(b.interface_instance_id);
    if (!path || (kept && !kept.has(path.id))) return [];
    const found = legs.get(b.interface_leg_id);
    const leg = found?.interface_id === b.interface_id ? found : undefined;
    const tool = tools.get(toolOf(b) ?? '');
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

export type InventoryInterface = { id: string; interface_reference: string | null; name: string };
/** A deployment of the inventory, with the name and the `APP-n` of its application. */
export type InventoryDeployment = DeploymentDesignation & { application_name: string; application_reference: string | null };
export type InventoryUsage = {
  status: string | null;
  interface_binding_id: string;
  interface: InventoryInterface;
  interface_instance_id: string;
  interface_instance_name: string | null;
  /** The attachment of the usage. */
  environment: string;
};
type Counts = { usage_count: number; interface_count: number; interface_instance_count: number };
export type InventoryCell = InventoryUsage & {
  scope: 'private';
  source_deployment: InventoryDeployment | null;
  target_deployment: InventoryDeployment | null;
};
export type InventoryConfiguration = Counts & {
  id: string;
  scope: 'shared';
  status: string;
  source_deployment: InventoryDeployment | null;
  target_deployment: InventoryDeployment | null;
  /** Empty for a configuration nobody uses: its ends are known, it has no attachment. */
  usages: InventoryUsage[];
};
export type MiddlewareLegLine = Counts & {
  /** A definition of this middleware, or a private local leg with the usages through this middleware. */
  kind: 'definition' | 'private_leg' | 'configuration';
  shared_leg_id: string | null;
  shared_leg_name: string | null;
  interface_leg_id: string | null;
  interface: InventoryInterface | null;
  side: 'source' | 'target';
  business_application: { id: string; name: string } | null;
  /** Local legs using the line: 0 is a definition without flow. */
  flow_count: number;
  /** Empty for a definition without configuration (unknown physical ends) and for a private leg. */
  configurations: InventoryConfiguration[];
  /** Empty for a private leg: not configured. */
  private_cells: InventoryCell[];
  /** Interfaces whose leg uses the definition without any usage yet. */
  unbound_interfaces: InventoryInterface[];
};
export type MiddlewareLegPage = { limit: number; offset: number };
/**
 * What the inventory keeps. An instance filter of `selection` keeps the usages of its instances, and only the lines,
 * configurations and cells with one of them (no interface without usage). `side`, the line's business application
 * and `q` (the definition's name, the reference and name of an interface, the business application's name) keep lines.
 */
export type MiddlewareLegFilters = {
  definitionId?: string;
  selection?: InterfaceInstanceSelection;
  side?: 'source' | 'target' | null;
  businessApplicationId?: string | null;
  q?: string | null;
};

function counted(usages: InventoryUsage[]): Counts {
  return {
    usage_count: new Set(usages.map((usage) => usage.interface_binding_id)).size,
    interface_count: new Set(usages.map((usage) => usage.interface.id)).size,
    interface_instance_count: new Set(usages.map((usage) => usage.interface_instance_id)).size,
  };
}

/**
 * The usages an instance selection keeps for a middleware's inventory (`bindingIds`: those of the kept instances, in
 * their attachment) and the lines they reach (`lineIds`: a definition, or a private extract or load leg whose
 * middleware end is a deployment of `appId`). Each read is of one table by ids, in a constant number of queries: joined,
 * a planner with stale statistics (a new workspace, a bulk import before the autoanalyze) scans a whole table per row.
 */
async function readKeptUsages(mg: EntityManager, tenantId: string, appId: string, selection: InterfaceInstanceSelection) {
  const instances = await readKeptInterfaceInstances(mg, tenantId, selection);
  if (!instances.length) return { bindingIds: [] as string[], lineIds: [] as string[] };
  const instanceOf = new Map(instances.map((row) => [row.id, row]));
  type Binding = { id: string; interface_id: string; interface_instance_id: string; environment: string;
    interface_leg_id: string; source_instance_id: string; target_instance_id: string };
  const bindings = (await mg.query(
    `SELECT b.id, b.interface_id, b.interface_instance_id, b.environment, b.interface_leg_id, b.source_instance_id, b.target_instance_id
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_instance_id = ANY($2::uuid[])`,
    [tenantId, [...instanceOf.keys()]]) as Binding[]).filter((row) => {
    const instance = instanceOf.get(row.interface_instance_id);
    return instance?.interface_id === row.interface_id && instance.environment === row.environment;
  });
  type Leg = { id: string; interface_id: string; shared_leg_id: string | null; leg_type: string };
  const legs: Leg[] = bindings.length ? await mg.query(
    'SELECT l.id, l.interface_id, l.shared_leg_id, l.leg_type FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
    [tenantId, [...new Set(bindings.map((row) => row.interface_leg_id))]]) : [];
  const legOf = new Map(legs.map((row) => [row.id, row]));
  const privateLeg = (leg: Leg | undefined) => !!leg && !leg.shared_leg_id && (leg.leg_type === 'extract' || leg.leg_type === 'load');
  const middlewareEnd = (row: Binding, leg: Leg) => (leg.leg_type === 'extract' ? row.target_instance_id : row.source_instance_id);
  const ends = bindings.flatMap((row) => {
    const leg = legOf.get(row.interface_leg_id);
    return leg && privateLeg(leg) ? [middlewareEnd(row, leg)] : [];
  });
  const deployments: Array<{ id: string; application_id: string }> = ends.length ? await mg.query(
    'SELECT s.id, s.application_id FROM app_instances s WHERE s.tenant_id = $1 AND s.id = ANY($2::uuid[])', [tenantId, [...new Set(ends)]]) : [];
  const applicationOf = new Map(deployments.map((row) => [row.id, row.application_id]));
  const lineIds = new Set<string>();
  const bindingIds: string[] = [];
  for (const row of bindings) {
    const leg = legOf.get(row.interface_leg_id);
    if (!leg || leg.interface_id !== row.interface_id) continue;
    bindingIds.push(row.id);
    if (leg.shared_leg_id) lineIds.add(leg.shared_leg_id);
    else if (privateLeg(leg) && applicationOf.get(middlewareEnd(row, leg)) === appId) lineIds.add(leg.id);
  }
  return { bindingIds, lineIds: [...lineIds] };
}

export async function readUsedConfigIds(mg: EntityManager, tenantId: string, configs: { id: string }[]) {
  return new Set<string>((configs.length ? await mg.query(
    'SELECT DISTINCT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = ANY($2::uuid[])',
    [tenantId, configs.map((c) => c.id)]) : []).map((b: { shared_config_id: string }) => b.shared_config_id));
}

/** A line of the inventory before its order: `key` is the definition or the private leg. */
type InventoryLine = { ownerId?: string; kind: MiddlewareLegLine['kind']; shared_leg_id: string | null; shared_leg_name: string | null; interface_leg_id: string | null;
  leg_type: 'extract' | 'load'; interface_id: string | null; interface_reference: string | null; interface_name: string | null;
  business_id: string | null; label: string; key: string };

/**
 * The private extract or load legs of the inventory of `appId`: a usage runs them through a deployment of it, or, without
 * any usage, their interface declares it alone. One table at a time by ids.
 */
async function readPrivateLegLines(mg: EntityManager, tenantId: string, appId: string): Promise<InventoryLine[]> {
  const deployments = new Set<string>((await mg.query('SELECT s.id FROM app_instances s WHERE s.tenant_id = $1 AND s.application_id = $2',
    [tenantId, appId])).map((row: { id: string }) => row.id));
  const through: Array<{ interface_id: string; interface_leg_id: string; source_instance_id: string; target_instance_id: string }> = deployments.size
    ? await mg.query(`SELECT b.interface_id, b.interface_leg_id, b.source_instance_id, b.target_instance_id FROM interface_bindings b
        WHERE b.tenant_id = $1 AND (b.source_instance_id = ANY($2::uuid[]) OR b.target_instance_id = ANY($2::uuid[]))`, [tenantId, [...deployments]]) : [];
  const declaring: string[] = (await mg.query('SELECT m.interface_id FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.application_id = $2',
    [tenantId, appId])).map((row: { interface_id: string }) => row.interface_id);
  const alone = new Set(declaring);
  for (const row of declaring.length ? await mg.query(`SELECT m.interface_id FROM interface_middleware_applications m
    WHERE m.tenant_id = $1 AND m.interface_id = ANY($2::uuid[]) AND m.application_id <> $3`, [tenantId, declaring, appId]) : []) alone.delete(row.interface_id);
  const legs: Array<{ id: string; interface_id: string; leg_type: 'extract' | 'load'; business: string | null; relay: string | null }> = await mg.query(
    `SELECT l.id, l.interface_id, l.leg_type, coalesce(l.source_application_id,l.target_application_id) AS business,
        coalesce(l.from_relay_id,l.to_relay_id) AS relay FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id IS NULL
        AND l.leg_type IN ('extract', 'load') AND (l.id = ANY($2::uuid[]) OR l.interface_id = ANY($3::uuid[])
          OR $4 IN (l.from_relay_id,l.to_relay_id))`,
    [tenantId, [...new Set(through.map((row) => row.interface_leg_id))], [...alone], appId]);
  const legOf = new Map(legs.map((leg) => [leg.id, leg]));
  const runs = new Set(through.filter((row) => {
    const leg = legOf.get(row.interface_leg_id);
    return leg?.interface_id === row.interface_id && deployments.has(leg.leg_type === 'extract' ? row.target_instance_id : row.source_instance_id);
  }).map((row) => row.interface_leg_id));
  const assigned = (leg: (typeof legs)[number]) => leg.relay ? leg.relay === appId : alone.has(leg.interface_id);
  const loose = legs.filter((leg) => !runs.has(leg.id) && assigned(leg)).map((leg) => leg.id);
  const bound = new Set((loose.length ? await mg.query(
    'SELECT b.interface_leg_id, b.interface_id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_leg_id = ANY($2::uuid[])', [tenantId, loose],
  ) : []).filter((row: { interface_leg_id: string; interface_id: string }) => legOf.get(row.interface_leg_id)?.interface_id === row.interface_id)
    .map((row: { interface_leg_id: string }) => row.interface_leg_id));
  const chosen = legs.filter((leg) => runs.has(leg.id) || (assigned(leg) && !bound.has(leg.id)));
  const interfaces = new Map<string, { id: string; interface_reference: string | null; name: string; source_application_id: string | null;
    target_application_id: string | null }>((chosen.length ? await mg.query(
    `SELECT i.id, i.interface_reference, i.name, i.source_application_id, i.target_application_id FROM interfaces i
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, [...new Set(chosen.map((leg) => leg.interface_id))]]) : [])
    .map((row: any) => [row.id, row]));
  return chosen.flatMap((leg) => {
    const intf = interfaces.get(leg.interface_id);
    return intf ? [{ kind: 'private_leg' as const, shared_leg_id: null, shared_leg_name: null, interface_leg_id: leg.id, leg_type: leg.leg_type,
      interface_id: intf.id, interface_reference: intf.interface_reference, interface_name: intf.name,
      business_id: leg.business ?? (leg.leg_type === 'extract' ? intf.source_application_id : intf.target_application_id), label: intf.name, key: leg.id }] : [];
  });
}

/**
 * The "Legs" inventory of a middleware application: one line per definition of this middleware, with or without
 * flow or configuration, and one line per private extract or load leg that a usage runs through a deployment of this
 * middleware (or, without any usage, whose interface declares this middleware alone). Lines are paged, in a stable
 * order, before their configurations and cells are read. With `definitionId`, only the line of that definition.
 * `filters` narrow it (`MiddlewareLegFilters`); the deployments carry their application's name and reference.
 */
export async function readMiddlewareLegInventory(
  mg: EntityManager, tenantId: string, reader: InterfaceUsageReader, applicationId: string, page: MiddlewareLegPage,
  filters: MiddlewareLegFilters = {},
): Promise<{ items: MiddlewareLegLine[]; total: number }> {
  const appId = await openApplication(mg, tenantId, reader, applicationId);
  const { limit, offset } = page ?? {};
  if (!Number.isInteger(limit) || limit < 1 || limit > 500 || !Number.isInteger(offset) || offset < 0) {
    throw new BadRequestException('A page needs a limit from 1 to 500 and an offset from 0.');
  }
  const filtered = filters.selection != null && hasInterfaceInstanceFilter(filters.selection);
  const kept = filtered ? await readKeptUsages(mg, tenantId, appId, filters.selection!) : null;
  if (kept && !kept.lineIds.length) return { items: [], total: 0 };
  // The lines, one table at a time by ids, put together here; their search and their order in SQL on their values (the
  // database's lower() and collation): joined, a planner with stale statistics reads the interfaces for each leg.
  const definitions: Array<{ id: string; name: string; leg_type: 'extract' | 'load'; business_application_id: string }> = await mg.query(
    `SELECT sl.id, sl.name, sl.leg_type, sl.business_application_id FROM interface_shared_legs sl
      WHERE sl.tenant_id = $1 AND sl.middleware_application_id = $2 AND ($3::uuid IS NULL OR sl.id = $3)`, [tenantId, appId, filters.definitionId ?? null]);
  const candidates: InventoryLine[] = definitions.map((row) => ({ kind: 'definition', shared_leg_id: row.id, shared_leg_name: row.name,
    interface_leg_id: null, leg_type: row.leg_type, interface_id: null, interface_reference: null, interface_name: null,
    business_id: row.business_application_id, label: row.name, key: row.id }));
  if (!filters.definitionId) candidates.push(...await readPrivateLegLines(mg, tenantId, appId));
  if (!filters.definitionId && !kept) {
    // When the origin is gone, used treatments appear on their local legs. Keep the others
    // accessible by their actual relay, without inventing a definition or an interface.
    const orphaned: Array<{ id: string; leg_type: 'extract' | 'load'; business_id: string }> = await mg.query(`
      SELECT c.id, c.leg_type, business.application_id AS business_id FROM interface_shared_configs c
        JOIN app_instances relay ON relay.tenant_id = c.tenant_id
          AND relay.id = CASE c.leg_type WHEN 'extract' THEN c.target_instance_id ELSE c.source_instance_id END
        JOIN app_instances business ON business.tenant_id = c.tenant_id
          AND business.id = CASE c.leg_type WHEN 'extract' THEN c.source_instance_id ELSE c.target_instance_id END
       WHERE c.tenant_id = $1 AND c.shared_leg_id IS NULL AND c.leg_type IN ('extract','load') AND relay.application_id = $2`,
    [tenantId, appId]);
    const used = await readUsedConfigIds(mg, tenantId, orphaned);
    for (const row of orphaned) if (!used.has(row.id)) candidates.push({
      key: row.id, ownerId: row.id, label: '', kind: 'configuration', leg_type: row.leg_type, business_id: row.business_id,
      shared_leg_id: null, shared_leg_name: null, interface_leg_id: null, interface_id: null, interface_reference: null, interface_name: null,
    });
  }
  const businessIds = [...new Set(candidates.flatMap((line) => line.business_id ?? []))];
  const businessOf = new Map<string, { id: string; name: string }>((businessIds.length ? await mg.query(
    'SELECT a.id, a.name FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])', [tenantId, businessIds]) : [])
    .map((row: { id: string; name: string }) => [row.id, row]));
  const legType = filters.side ? (filters.side === 'source' ? 'extract' : 'load') : null;
  const keptLines = kept ? new Set(kept.lineIds) : null;
  let chosen = candidates.filter((line) => (!legType || line.leg_type === legType)
    && (!filters.businessApplicationId || line.business_id === filters.businessApplicationId) && (!keptLines || keptLines.has(line.key)));
  const q = filters.q?.trim().toLowerCase() || null;
  if (q && chosen.length) {
    // The line's text, or for a definition the reference and name of an interface whose leg uses it.
    const texts: Array<[string, string]> = chosen.map((line) => [line.key, [line.label, line.interface_reference, line.interface_name,
      businessOf.get(line.business_id ?? '')?.name].filter((part) => part != null).join(' ')]);
    const used = chosen.flatMap((line) => line.shared_leg_id ?? []);
    const legs: Array<{ shared_leg_id: string; interface_id: string }> = used.length ? await mg.query(
      'SELECT l.shared_leg_id, l.interface_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id = ANY($2::uuid[])', [tenantId, used]) : [];
    const interfaces = new Map<string, { interface_reference: string | null; name: string }>((legs.length ? await mg.query(
      'SELECT i.id, i.interface_reference, i.name FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])',
      [tenantId, [...new Set(legs.map((leg) => leg.interface_id))]]) : []).map((row: any) => [row.id, row]));
    for (const leg of legs) {
      const intf = interfaces.get(leg.interface_id);
      if (intf) texts.push([leg.shared_leg_id, [intf.interface_reference, intf.name].filter((part) => part != null).join(' ')]);
    }
    const matched = new Set((await mg.query('SELECT DISTINCT x.k FROM unnest($1::text[], $2::text[]) x(k, t) WHERE strpos(lower(x.t), $3) > 0',
      [texts.map(([key]) => key), texts.map(([, text]) => text), q])).map((row: { k: string }) => row.k));
    chosen = chosen.filter((line) => matched.has(line.key));
  }
  const total = chosen.length;
  const byKey = new Map(chosen.map((line) => [line.key, line]));
  const app = (line: InventoryLine) => businessOf.get(line.business_id ?? '') ?? null;
  const lines: Array<Omit<InventoryLine, 'business_id' | 'label' | 'key'> & { business_application_id: string | null;
    business_application_name: string | null }> = total ? (await mg.query(
    `SELECT x.k FROM unnest($1::text[], $2::text[], $3::uuid[], $4::text[], $5::text[], $6::text[]) x(k, app_name, app_id, leg_type, label, kind)
      ORDER BY lower(x.app_name) NULLS LAST, x.app_id, x.leg_type, lower(x.label), x.kind, x.k::uuid LIMIT $7 OFFSET $8`,
    [chosen.map((line) => line.key), chosen.map((line) => app(line)?.name ?? null), chosen.map((line) => app(line)?.id ?? null),
      chosen.map((line) => line.leg_type), chosen.map((line) => line.label), chosen.map((line) => line.kind), limit, offset],
  )).map(({ k }: { k: string }) => {
    const { business_id: _business, label: _label, key: _key, ...line } = byKey.get(k)!;
    const application = app(byKey.get(k)!);
    return { ...line, business_application_id: application?.id ?? null, business_application_name: application?.name ?? null };
  }) : [];
  if (!lines.length) return { items: [], total };

  const definitionIds = lines.flatMap((line) => line.shared_leg_id ?? []);
  const privateLegIds = lines.flatMap((line) => line.interface_leg_id ?? []);
  // The usages of the lines, one table at a time by ids, put together here: joined, a planner with stale statistics (a
  // bulk import read at once) scans a whole table for each row.
  const legs: Array<{ id: string; interface_id: string; shared_leg_id: string | null; leg_type: string }> = await mg.query(
    `SELECT l.id, l.interface_id, l.shared_leg_id, l.leg_type FROM interface_legs l
      WHERE l.tenant_id = $1 AND (l.shared_leg_id = ANY($2::uuid[]) OR (l.shared_leg_id IS NULL AND l.id = ANY($3::uuid[])))`,
    [tenantId, definitionIds, privateLegIds]);
  const legOf = new Map(legs.map((row) => [row.id, row]));
  const bindings: Array<{ id: string; interface_id: string; interface_leg_id: string; interface_instance_id: string; environment: string;
    shared_config_id: string | null; source_instance_id: string; target_instance_id: string; status: string | null;
    environment_rank: string; position: string }> = (legs.length ? await mg.query(
    `SELECT b.id, b.interface_id, b.interface_leg_id, b.interface_instance_id, b.environment, b.shared_config_id, b.source_instance_id,
            b.target_instance_id, b.status, row_number() OVER (ORDER BY b.created_at, b.id) AS position,
            dense_rank() OVER (ORDER BY array_position($3::text[], b.environment::text) NULLS LAST, b.environment) AS environment_rank
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_leg_id = ANY($2::uuid[])`,
    [tenantId, [...legOf.keys()], [...ENVIRONMENTS]]) : []).filter((row: any) => legOf.get(row.interface_leg_id)!.interface_id === row.interface_id);
  const endOf = (row: (typeof bindings)[number]) =>
    (legOf.get(row.interface_leg_id)!.leg_type === 'extract' ? row.target_instance_id : row.source_instance_id);
  const privateEnds = [...new Set(bindings.filter((row) => !legOf.get(row.interface_leg_id)!.shared_leg_id).map(endOf))];
  const endApplication = new Map((privateEnds.length ? await mg.query(
    'SELECT s.id, s.application_id FROM app_instances s WHERE s.tenant_id = $1 AND s.id = ANY($2::uuid[])', [tenantId, privateEnds],
  ) : []).map((row: { id: string; application_id: string }) => [row.id, row.application_id]));
  const keptBindings = kept ? new Set(kept.bindingIds) : null;
  // Under an instance filter, only the kept usages (none without instance).
  const own = bindings.filter((row) => (legOf.get(row.interface_leg_id)!.shared_leg_id || endApplication.get(endOf(row)) === appId)
    && (!keptBindings || keptBindings.has(row.id)));
  const usedConfigs = [...new Set(own.flatMap((row) => row.shared_config_id ?? []))];
  usedConfigs.push(...lines.flatMap((line) => line.ownerId ?? []));
  const configs: Array<{ id: string; shared_leg_id: string | null; source_instance_id: string; target_instance_id: string;
    status: string }> = definitionIds.length || usedConfigs.length ? await mg.query(
    `SELECT sc.id, sc.shared_leg_id, sc.source_instance_id, sc.target_instance_id, sc.status
       FROM interface_shared_configs sc
      WHERE sc.tenant_id = $1 AND (sc.shared_leg_id = ANY($2::uuid[]) OR sc.id = ANY($3::uuid[]))
      ORDER BY sc.created_at, sc.id`,
    [tenantId, definitionIds, usedConfigs],
  ) : [];
  // A usage belongs to its local line, irrespective of where its treatment started.
  const interfaceIds = [...new Set(legs.map((row) => row.interface_id))];
  const interfaces: Array<{ id: string; interface_reference: string | null; name: string }> = interfaceIds.length ? await mg.query(
    'SELECT i.id, i.interface_reference, i.name FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) ORDER BY lower(i.name), i.id',
    [tenantId, interfaceIds]) : [];
  const interfaceAt = new Map(interfaces.map((row, at) => [row.id, { ...row, at }]));
  const instanceIds = [...new Set(own.map((row) => row.interface_instance_id))];
  type Path = { id: string; interface_id: string; environment: string; name: string | null; name_rank: string };
  const instanceOf = new Map<string, Path>((instanceIds.length ? await mg.query(
    `SELECT p.id, p.interface_id, p.environment, p.name, dense_rank() OVER (ORDER BY lower(p.name)) AS name_rank
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])`, [tenantId, instanceIds],
  ) : []).map((row: Path) => [row.id, row]));
  const ordered = <T>(rows: Array<{ row: T; keys: number[] }>) => rows
    .sort((a, b) => a.keys.reduce((order, key, i) => order || key - b.keys[i], 0)).map(({ row }) => row);
  const bound = new Set(bindings.map((row) => row.interface_leg_id));
  const flows = ordered(legs.filter((leg) => leg.shared_leg_id && interfaceAt.has(leg.interface_id)).sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((leg, at) => {
      const intf = interfaceAt.get(leg.interface_id)!;
      return { row: { shared_leg_id: leg.shared_leg_id!, interface_id: intf.id, interface_reference: intf.interface_reference,
        interface_name: intf.name, bound: bound.has(leg.id) }, keys: [intf.at, at] };
    }));
  const usages = ordered(own.filter((row) => interfaceAt.has(row.interface_id)).map((row) => {
    const intf = interfaceAt.get(row.interface_id)!;
    const path = instanceOf.get(row.interface_instance_id);
    return { row: { id: row.id, shared_config_id: row.shared_config_id, leg_shared_leg_id: legOf.get(row.interface_leg_id)!.shared_leg_id,
      interface_leg_id: row.interface_leg_id, interface_id: intf.id, interface_reference: intf.interface_reference, interface_name: intf.name,
      interface_instance_id: row.interface_instance_id, interface_instance_name: path?.name ?? null, environment: row.environment,
      source_instance_id: row.source_instance_id, target_instance_id: row.target_instance_id,
      status: row.status },
    keys: [intf.at, Number(row.environment_rank), path?.name != null ? Number(path.name_rank) : 0, Number(row.position)] };
  }));
  const designations = await readDeploymentDesignations(mg, tenantId,
    [...configs, ...usages].flatMap((row) => [row.source_instance_id, row.target_instance_id]));
  const applications: Array<{ id: string; name: string; reference: string | null }> = designations.size ? await mg.query(
    'SELECT a.id::text AS id, a.name, a.sequential_id AS reference FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])',
    [tenantId, [...new Set([...designations.values()].map((row) => row.application_id))]],
  ) : [];
  const applicationOf = new Map(applications.map((row) => [row.id.toLowerCase(), row]));
  const deployment = (id: string): InventoryDeployment | null => {
    const designation = designations.get(id.toLowerCase());
    if (!designation) return null;
    const application = applicationOf.get(designation.application_id.toLowerCase());
    return { ...designation, application_name: application?.name ?? '', application_reference: application?.reference ?? null };
  };

  const usage = (row: (typeof usages)[number]): InventoryUsage => ({
    interface_binding_id: row.id,
    interface: { id: row.interface_id, interface_reference: row.interface_reference, name: row.interface_name },
    interface_instance_id: row.interface_instance_id, interface_instance_name: row.interface_instance_name,
    environment: row.environment, status: row.status,
  });
  const cell = (row: (typeof usages)[number]): InventoryCell => ({
    ...usage(row), scope: 'private',
    source_deployment: deployment(row.source_instance_id), target_deployment: deployment(row.target_instance_id),
  });

  const usedAnywhere = await readUsedConfigIds(mg, tenantId, configs);
  const items = lines.map((line): MiddlewareLegLine => {
    const shared = line.shared_leg_id;
    const own = usages.filter((row) => (shared ? row.leg_shared_leg_id === shared : row.interface_leg_id === line.interface_leg_id));
    const referenced = new Set(own.map((row) => row.shared_config_id));
    const configurations = configs.filter((config) => config.id === line.ownerId || referenced.has(config.id)
      || (shared && config.shared_leg_id === shared && !usedAnywhere.has(config.id))).map((config) => {
      const served = own.filter((row) => row.shared_config_id === config.id).map(usage);
      return { id: config.id, scope: 'shared' as const, status: config.status,
        source_deployment: deployment(config.source_instance_id), target_deployment: deployment(config.target_instance_id),
        usages: served, ...counted(served) };
    }).filter((config) => !filtered || config.usages.length > 0);
    const privateRows = own.filter((row) => !row.shared_config_id);
    const legFlows = shared ? flows.filter((flow) => flow.shared_leg_id === shared) : [];
    const unbound = new Map<string, InventoryInterface>();
    for (const flow of legFlows) {
      if (!flow.bound && !filtered) unbound.set(flow.interface_id, { id: flow.interface_id, interface_reference: flow.interface_reference, name: flow.interface_name });
    }
    return {
      kind: line.kind,
      shared_leg_id: shared,
      shared_leg_name: line.shared_leg_name,
      interface_leg_id: line.interface_leg_id,
      interface: line.interface_id
        ? { id: line.interface_id, interface_reference: line.interface_reference, name: line.interface_name ?? '' } : null,
      side: line.leg_type === 'extract' ? 'source' : 'target',
      business_application: line.business_application_id
        ? { id: line.business_application_id, name: line.business_application_name ?? '' } : null,
      // Under an instance filter, the local legs with a kept usage, as the other counts.
      flow_count: line.ownerId ? 0 : !shared ? 1 : filtered ? new Set(own.map((row) => row.interface_leg_id)).size : legFlows.length,
      configurations,
      private_cells: privateRows.map(cell),
      unbound_interfaces: [...unbound.values()],
      ...counted([...configurations.flatMap((config) => config.usages), ...privateRows.map(usage)]),
    };
  });
  return { items, total };
}
