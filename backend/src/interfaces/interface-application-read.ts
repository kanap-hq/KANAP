import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { readDeploymentDesignations, type DeploymentDesignation } from '../app-instances/deployment-designation';
import { moduleRightRequired } from '../auth/module-right-required';
import {
  hasInterfaceInstanceFilter, interfaceInstanceSelectionSql, type InterfaceEndRole, type InterfaceInstanceSelection,
} from './interface-instance-selection';
import { effectiveBindingValue, sharedConfigJoin } from './interface-usage-read';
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
  const tool = effectiveBindingValue('integration_tool_application_id');
  const interfaces: Array<Omit<ApplicationInterfaceEntry, 'interface_instance_id' | 'interface_instance_name'
    | 'environment' | 'deployment' | 'roles' | 'integration_tools' | 'via_middleware'>
    & { route_via_middleware: boolean; is_middleware: boolean; is_integration_tool: boolean }> = await mg.query(
    `SELECT i.id, i.interface_reference, i.interface_id, i.name,
            sa.id AS source_application_id, sa.name AS source_application_name, sa.sequential_id AS source_application_reference,
            ta.id AS target_application_id, ta.name AS target_application_name, ta.sequential_id AS target_application_reference,
            ARRAY(SELECT mw.application_id::text FROM interface_middleware_applications mw
                    JOIN applications mwa ON mwa.tenant_id = mw.tenant_id AND mwa.id = mw.application_id
                   WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id ORDER BY mwa.name, mwa.id) AS middleware_application_ids,
            ARRAY(SELECT mwa.name FROM interface_middleware_applications mw
                    JOIN applications mwa ON mwa.tenant_id = mw.tenant_id AND mwa.id = mw.application_id
                   WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id ORDER BY mwa.name, mwa.id) AS middleware_application_names,
            i.integration_route_type = 'via_middleware' AS route_via_middleware,
            EXISTS (SELECT 1 FROM interface_middleware_applications mw
                     WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id AND mw.application_id = $2) AS is_middleware,
            EXISTS (SELECT 1 FROM interface_bindings b ${sharedConfigJoin}
                     WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id AND ${tool} = $2) AS is_integration_tool
       FROM interfaces i
       LEFT JOIN applications sa ON sa.tenant_id = i.tenant_id AND sa.id = i.source_application_id
       LEFT JOIN applications ta ON ta.tenant_id = i.tenant_id AND ta.id = i.target_application_id
      WHERE i.tenant_id = $1
        AND (i.source_application_id = $2 OR i.target_application_id = $2
          OR EXISTS (SELECT 1 FROM interface_bindings b
               JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
               LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
               LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
               ${sharedConfigJoin}
              WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id
                AND ($2 IN (s.application_id, t.application_id) OR ${tool} = $2
                  OR EXISTS (SELECT 1 FROM interface_middleware_applications mw
                              WHERE mw.tenant_id = i.tenant_id AND mw.interface_id = i.id AND mw.application_id = $2))))
      ORDER BY lower(i.name), i.id`,
    [tenantId, appId],
  );
  if (!interfaces.length) return { items: [] };

  const params: unknown[] = [tenantId, appId, interfaces.map((row) => row.id)];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const filtered = selection != null && hasInterfaceInstanceFilter(selection);
  const kept = filtered
    ? `AND p.id IN (SELECT kept.interface_instance_id FROM (${interfaceInstanceSelectionSql('$1', selection, bind, '$3')}) kept)`
    : '';
  const ends: Array<{ interface_id: string; interface_instance_id: string; interface_instance_name: string | null;
    environment: string; app_instance_id: string; role: InterfaceEndRole | null; tool_id: string | null; tool_name: string | null }> = await mg.query(
    `SELECT b.interface_id, p.id AS interface_instance_id, p.name AS interface_instance_name, p.environment,
            e.app_instance_id, e.role, tool.id AS tool_id, tool.name AS tool_name
       FROM interface_bindings b
       JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
             AND p.interface_id = b.interface_id AND p.environment = b.environment
       LEFT JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.interface_id = b.interface_id
       ${sharedConfigJoin}
       LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
       LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
       CROSS JOIN LATERAL (VALUES (s.id, s.application_id, l.from_role), (t.id, t.application_id, l.to_role))
             AS e(app_instance_id, application_id, role)
       LEFT JOIN applications tool ON tool.tenant_id = b.tenant_id AND tool.id = ${tool}
      WHERE b.tenant_id = $1 AND e.application_id = $2 AND b.interface_id = ANY($3::uuid[]) ${kept}`,
    params,
  );
  const designations = await readDeploymentDesignations(mg, tenantId, ends.map((end) => end.app_instance_id));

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
      ...base,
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
      items.push({ ...base, interface_instance_id: null, interface_instance_name: null, environment: null,
        deployment: null, roles: [], integration_tools: [] });
    }
  }
  return { items };
}

export type InventoryInterface = { id: string; interface_reference: string | null; name: string };
/** A deployment of the inventory, with the name and the `APP-n` of its application. */
export type InventoryDeployment = DeploymentDesignation & { application_name: string; application_reference: string | null };
export type InventoryUsage = {
  interface_binding_id: string;
  interface: InventoryInterface;
  /** Null for a historical usage still missing its parent. */
  interface_instance_id: string | null;
  interface_instance_name: string | null;
  /** The attachment of the usage. */
  environment: string;
};
type Counts = { usage_count: number; interface_count: number; interface_instance_count: number };
export type InventoryCell = InventoryUsage & {
  scope: 'private';
  source_deployment: InventoryDeployment | null;
  target_deployment: InventoryDeployment | null;
  status: string | null;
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
  kind: 'definition' | 'private_leg';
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
    interface_instance_count: new Set(usages.flatMap((usage) => usage.interface_instance_id ?? [])).size,
  };
}

/**
 * The usages an instance selection keeps for a middleware's inventory (`bindingIds`: those of the kept instances, in
 * their attachment) and the lines they reach (`lineIds`: a definition, or a private extract or load leg whose
 * middleware end is a deployment of `appId`). Each read is of one table by ids, in a constant number of queries: joined,
 * a planner with stale statistics (a new workspace, a bulk import before the autoanalyze) scans a whole table per row.
 */
async function readKeptUsages(mg: EntityManager, tenantId: string, appId: string, selection: InterfaceInstanceSelection) {
  const params: unknown[] = [tenantId];
  const selected = interfaceInstanceSelectionSql('$1', selection, (value) => `$${params.push(value)}`);
  // ARRAY(...) is computed once, before the instances are read by id.
  const instances: Array<{ id: string; interface_id: string; environment: string }> = await mg.query(
    `SELECT p.id, p.interface_id, p.environment FROM interface_instances p
      WHERE p.tenant_id = $1 AND p.id = ANY(ARRAY(SELECT k.interface_instance_id FROM (${selected}) k))`, params);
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
  const middlewareEnd = "CASE l.leg_type WHEN 'extract' THEN b.target_instance_id ELSE b.source_instance_id END";
  const legBinding = 'b.tenant_id = l.tenant_id AND b.interface_id = l.interface_id AND b.interface_leg_id = l.id';
  const declared = (condition: string) => `EXISTS (SELECT 1 FROM interface_middleware_applications mw
    WHERE mw.tenant_id = l.tenant_id AND mw.interface_id = l.interface_id AND ${condition})`;
  const filtered = filters.selection != null && hasInterfaceInstanceFilter(filters.selection);
  const kept = filtered ? await readKeptUsages(mg, tenantId, appId, filters.selection!) : null;
  if (kept && !kept.lineIds.length) return { items: [], total: 0 };
  const params: unknown[] = [tenantId, appId, limit, offset, filters.definitionId ?? null,
    filters.side ? (filters.side === 'source' ? 'extract' : 'load') : null, filters.businessApplicationId ?? null,
    filters.q?.trim().toLowerCase() || null, kept?.lineIds ?? null];
  const found = (text: string) => `strpos(lower(${text}), $8) > 0`;
  const [{ total, lines }]: Array<{ total: number; lines: Array<{
    kind: MiddlewareLegLine['kind']; shared_leg_id: string | null; shared_leg_name: string | null;
    interface_leg_id: string | null; leg_type: 'extract' | 'load'; interface_id: string | null;
    interface_reference: string | null; interface_name: string | null;
    business_application_id: string | null; business_application_name: string | null }> }> = await mg.query(
    `WITH line AS (
       SELECT 'definition' AS kind, sl.id AS shared_leg_id, sl.name AS shared_leg_name, NULL::uuid AS interface_leg_id,
              NULL::uuid AS interface_id, sl.leg_type, sl.business_application_id AS business_id, sl.name AS label
         FROM interface_shared_legs sl
        WHERE sl.tenant_id = $1 AND sl.middleware_application_id = $2 AND ($5::uuid IS NULL OR sl.id = $5)
       UNION ALL
       SELECT 'private_leg', NULL, NULL, l.id, i.id, l.leg_type,
              CASE l.leg_type WHEN 'extract' THEN i.source_application_id ELSE i.target_application_id END, i.name
         FROM interface_legs l
         JOIN interfaces i ON i.tenant_id = l.tenant_id AND i.id = l.interface_id
        WHERE l.tenant_id = $1 AND l.shared_leg_id IS NULL AND l.leg_type IN ('extract', 'load') AND $5::uuid IS NULL
          AND (EXISTS (SELECT 1 FROM interface_bindings b
                 JOIN app_instances m ON m.tenant_id = b.tenant_id AND m.id = ${middlewareEnd}
                WHERE ${legBinding} AND m.application_id = $2)
            OR (NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE ${legBinding})
              AND ${declared('mw.application_id = $2')} AND NOT ${declared('mw.application_id <> $2')}))
     ), ordered AS (
       SELECT line.kind, line.shared_leg_id, line.shared_leg_name, line.interface_leg_id, line.leg_type, line.interface_id,
              i.interface_reference, i.name AS interface_name, a.id AS business_application_id, a.name AS business_application_name,
              row_number() OVER (ORDER BY lower(a.name) NULLS LAST, a.id, line.leg_type, lower(line.label), line.kind,
                COALESCE(line.shared_leg_id, line.interface_leg_id)) AS position
         FROM line
         LEFT JOIN applications a ON a.tenant_id = $1 AND a.id = line.business_id
         LEFT JOIN interfaces i ON i.tenant_id = $1 AND i.id = line.interface_id
        WHERE ($6::text IS NULL OR line.leg_type = $6) AND ($7::uuid IS NULL OR line.business_id = $7)
          AND ($8::text IS NULL OR ${found("concat_ws(' ', line.label, i.interface_reference, i.name, a.name)")}
            OR EXISTS (SELECT 1 FROM interface_legs ql JOIN interfaces qi ON qi.tenant_id = ql.tenant_id AND qi.id = ql.interface_id
                        WHERE ql.tenant_id = $1 AND ql.shared_leg_id = line.shared_leg_id
                          AND ${found("concat_ws(' ', qi.interface_reference, qi.name)")}))
          AND ($9::uuid[] IS NULL OR COALESCE(line.shared_leg_id, line.interface_leg_id) = ANY($9::uuid[]))
     )
     SELECT (SELECT count(*)::int FROM ordered) AS total,
            COALESCE((SELECT json_agg(o ORDER BY o.position) FROM (
              SELECT * FROM ordered ORDER BY position LIMIT $3 OFFSET $4) o), '[]'::json) AS lines`,
    params,
  );
  if (!lines.length) return { items: [], total };

  const definitionIds = lines.flatMap((line) => line.shared_leg_id ?? []);
  const privateLegIds = lines.flatMap((line) => line.interface_leg_id ?? []);
  const configs: Array<{ id: string; shared_leg_id: string; source_instance_id: string; target_instance_id: string;
    status: string }> = definitionIds.length ? await mg.query(
    `SELECT sc.id, sc.shared_leg_id, sc.source_instance_id, sc.target_instance_id, sc.status
       FROM interface_shared_configs sc
      WHERE sc.tenant_id = $1 AND sc.shared_leg_id = ANY($2::uuid[])
      ORDER BY sc.created_at, sc.id`,
    [tenantId, definitionIds],
  ) : [];
  const flows: Array<{ shared_leg_id: string; interface_id: string; interface_reference: string | null;
    interface_name: string; bound: boolean }> = definitionIds.length ? await mg.query(
    `SELECT l.shared_leg_id, i.id AS interface_id, i.interface_reference, i.name AS interface_name,
            EXISTS (SELECT 1 FROM interface_bindings b WHERE ${legBinding}) AS bound
       FROM interface_legs l
       JOIN interfaces i ON i.tenant_id = l.tenant_id AND i.id = l.interface_id
      WHERE l.tenant_id = $1 AND l.shared_leg_id = ANY($2::uuid[])
      ORDER BY lower(i.name), i.id, l.id`,
    [tenantId, definitionIds],
  ) : [];
  const usageParams: unknown[] = [tenantId, definitionIds, privateLegIds, appId, [...ENVIRONMENTS], kept?.bindingIds ?? null];
  const usages: Array<{ id: string; shared_config_id: string | null; leg_shared_leg_id: string | null;
    interface_leg_id: string; interface_id: string; interface_reference: string | null; interface_name: string;
    interface_instance_id: string | null; interface_instance_name: string | null; environment: string;
    source_instance_id: string; target_instance_id: string; status: string | null }> = await mg.query(
    // Under an instance filter, only the kept usages (none without instance).
    `SELECT b.id, b.shared_config_id, l.shared_leg_id AS leg_shared_leg_id, l.id AS interface_leg_id,
            i.id AS interface_id, i.interface_reference, i.name AS interface_name,
            p.id AS interface_instance_id, p.name AS interface_instance_name, b.environment,
            b.source_instance_id, b.target_instance_id, ${effectiveBindingValue('status')} AS status
       FROM interface_bindings b
       JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id AND l.interface_id = b.interface_id
       JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
       LEFT JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
             AND p.interface_id = b.interface_id AND p.environment = b.environment
       ${sharedConfigJoin}
       LEFT JOIN app_instances m ON m.tenant_id = b.tenant_id AND m.id = ${middlewareEnd}
      WHERE b.tenant_id = $1 AND (l.shared_leg_id = ANY($2::uuid[])
        OR (l.shared_leg_id IS NULL AND l.id = ANY($3::uuid[]) AND m.application_id = $4)) AND ($6::uuid[] IS NULL OR b.id = ANY($6::uuid[]))
      ORDER BY lower(i.name), i.id, array_position($5::text[], b.environment::text) NULLS LAST, b.environment,
               lower(p.name) NULLS FIRST, b.created_at, b.id`,
    usageParams,
  );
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
    environment: row.environment,
  });
  const cell = (row: (typeof usages)[number]): InventoryCell => ({
    ...usage(row), scope: 'private', status: row.status,
    source_deployment: deployment(row.source_instance_id), target_deployment: deployment(row.target_instance_id),
  });

  const items = lines.map((line): MiddlewareLegLine => {
    const shared = line.shared_leg_id;
    const own = usages.filter((row) => (shared ? row.leg_shared_leg_id === shared : row.interface_leg_id === line.interface_leg_id));
    const configurations = configs.filter((config) => shared && config.shared_leg_id === shared).map((config) => {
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
      flow_count: !shared ? 1 : filtered ? new Set(own.map((row) => row.interface_leg_id)).size : legFlows.length,
      configurations,
      private_cells: privateRows.map(cell),
      unbound_interfaces: [...unbound.values()],
      ...counted([...configurations.flatMap((config) => config.usages), ...privateRows.map(usage)]),
    };
  });
  return { items, total };
}
