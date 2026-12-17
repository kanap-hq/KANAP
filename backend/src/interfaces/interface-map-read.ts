import type { EntityManager } from 'typeorm';
import { moduleRightRequired } from '../auth/module-right-required';
import { readKeptInterfaceInstances, type InterfaceEndRole, type InterfaceInstanceSelection } from './interface-instance-selection';
import { readDeclaredMiddleware } from './interface-middleware';
import { interfaceLegRoles, readInterfaceUsage, type EffectiveBinding, type InterfacePath } from './interface-usage-read';
import {
  assertInterfaceUsageReader, usageResponse, type EnvironmentValue, type InterfaceUsageReader, type RouteType,
} from './services/interfaces-base.service';

export type InterfaceMapOptions = {
  /** Built by the caller, which sets `prod` when no attachment is asked for (`all` gives a null environment). */
  selection: InterfaceInstanceSelection;
  /** Lifecycles of the interface kept, already checked against the tenant's settings. */
  lifecycles: string[];
  /** Without it, the technical view is left out. */
  includeBindings: boolean;
};

/** A visible usage, as an edge or a deployment lists it. */
export type InterfaceMapUsage = Pick<EffectiveBinding,
  'id' | 'interface_id' | 'interface_instance_id' | 'interface_instance_name' | 'leg_type'
  | 'environment' | 'source_environment' | 'target_environment' | 'cross_environment'
  | 'outside_interface_instance_environment' | 'anomalies'
  // Its effective technical values (a shared configuration's for a shared usage), as the historical map gave them.
  | 'source_endpoint' | 'target_endpoint' | 'env_job_name'> & {
  /** Null when its leg no longer resolves. */
  interface_leg_id: string | null;
};

export type InterfaceMapInstance = Pick<InterfacePath, 'environment' | 'name' | 'lifecycle' | 'used_environments'
  | 'cross_environment' | 'outside_interface_instance_environment' | 'usage_count' | 'continuity' | 'anomalies'>
  & { interface_instance_id: string };

/** One business relation: an interface with its visible instances. */
export type InterfaceMapInterface = {
  id: string;
  interface_id: string;
  interface_reference: string;
  name: string;
  source_application_id: string | null;
  target_application_id: string | null;
  lifecycle: string;
  criticality: string | null;
  classification_incomplete: boolean;
  data_category: string;
  contains_pii: boolean;
  integration_route_type: RouteType;
  /** Visible usages of its visible instances. */
  bindings_count: number;
  has_middleware: boolean;
  /** The middleware applications it declares, sorted by name, used or not. */
  middleware_application_ids: string[];
  instances: InterfaceMapInstance[];
};

export type InterfaceMapApplication = {
  id: string;
  name: string;
  lifecycle: string;
  criticality: string | null;
  external_facing: boolean;
  /** Source or target of a visible interface: the business view shows it, even when it relays another route. */
  is_business: boolean;
  /** Declared middleware of a visible interface. */
  is_middleware: boolean;
  in_degree: number;
  out_degree: number;
  total_interfaces: number;
};

/** A real deployment at one end of a visible usage. */
export type InterfaceMapDeployment = {
  id: string;
  application_id: string;
  application_name: string | null;
  name: string | null;
  environment: string;
  companies: Array<{ id: string; name: string }>;
  shared: boolean;
  alone: boolean;
  /** Roles it plays in the visible usages. */
  roles: InterfaceEndRole[];
  /** Transformations from this deployment to itself: read in the detail, never drawn. */
  internal_usages: InterfaceMapUsage[];
};

/** One shared configuration, or one private usage, between two different deployments. */
export type InterfaceMapEdge = {
  id: `shared:${string}` | `private:${string}`;
  provenance: 'shared' | 'private';
  shared_config_id: string | null;
  /** Name of the half-interface, for a shared configuration. */
  shared_leg_name: string | null;
  source_deployment_id: string;
  target_deployment_id: string;
  source_environment: string | null;
  target_environment: string | null;
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
  usage_count: number;
  usages: InterfaceMapUsage[];
};

export type InterfaceMap = {
  /** Attachment shown, `all` for every attachment. */
  environment: EnvironmentValue | 'all';
  lifecycles: string[];
  companies: string[];
  nodes: InterfaceMapApplication[];
  interfaces: InterfaceMapInterface[];
  technical?: { nodes: InterfaceMapDeployment[]; edges: InterfaceMapEdge[] };
};

type InterfaceRow = Omit<InterfaceMapInterface, 'bindings_count' | 'has_middleware' | 'instances'>
  & { interface_instance_id: string };

type ApplicationRow = Pick<InterfaceMapApplication, 'id' | 'name' | 'lifecycle' | 'criticality' | 'external_facing'>;

function mapUsage(row: EffectiveBinding): InterfaceMapUsage {
  const safe = usageResponse(row);
  return {
    id: safe.id, interface_id: safe.interface_id, interface_instance_id: safe.interface_instance_id,
    interface_instance_name: safe.interface_instance_name, interface_leg_id: safe.interface_leg_id, leg_type: safe.leg_type,
    environment: safe.environment, source_environment: safe.source_environment, target_environment: safe.target_environment,
    cross_environment: safe.cross_environment, outside_interface_instance_environment: safe.outside_interface_instance_environment,
    anomalies: safe.anomalies,
    source_endpoint: safe.source_endpoint, target_endpoint: safe.target_endpoint, env_job_name: safe.env_job_name,
  };
}

const anyTrue = (flags: (boolean | null)[]) => (flags.includes(true) ? true : flags.includes(null) ? null : false);

/** The technical view: nodes are deployments, edges the visible configurations between two of them. */
function technicalView(paths: InterfacePath[]) {
  const nodes = new Map<string, InterfaceMapDeployment>();
  const edges = new Map<string, InterfaceMapEdge>();
  const node = (deployment: NonNullable<ReturnType<typeof usageResponse>['source_deployment']>,
    applicationName: string | null, role: InterfaceEndRole | null) => {
    let found = nodes.get(deployment.id);
    if (!found) {
      found = { id: deployment.id, application_id: deployment.application_id, application_name: applicationName,
        name: deployment.name, environment: deployment.environment, companies: deployment.companies,
        shared: deployment.shared, alone: deployment.alone, roles: [], internal_usages: [] };
      nodes.set(deployment.id, found);
    }
    if (role && !found.roles.includes(role)) found.roles.push(role);
    return found;
  };
  for (const path of paths) {
    for (const row of path.usages) {
      const safe = usageResponse(row);
      // A missing end is reported by the path (continuity, anomalies), never drawn.
      if (!safe.source_deployment || !safe.target_deployment) continue;
      const roles = row.leg_type && Object.hasOwn(interfaceLegRoles, row.leg_type) ? interfaceLegRoles[row.leg_type] : [null, null];
      const source = node(safe.source_deployment, row.source_application_name, roles[0]);
      node(safe.target_deployment, row.target_application_name, roles[1]);
      const usage = mapUsage(row);
      if (safe.source_deployment.id === safe.target_deployment.id) {
        source.internal_usages.push(usage);
        continue;
      }
      let edge = edges.get(row.configuration_key);
      if (!edge) {
        edge = { id: row.configuration_key, provenance: row.provenance,
          shared_config_id: row.provenance === 'shared' ? row.shared_config_id : null,
          shared_leg_name: row.provenance === 'shared' ? row.shared_leg_name : null,
          source_deployment_id: safe.source_deployment.id, target_deployment_id: safe.target_deployment.id,
          source_environment: row.source_environment, target_environment: row.target_environment,
          cross_environment: row.cross_environment, outside_interface_instance_environment: false,
          usage_count: 0, usages: [] };
        edges.set(row.configuration_key, edge);
      }
      edge.usages.push(usage);
      edge.usage_count = edge.usages.length;
      edge.outside_interface_instance_environment = anyTrue(edge.usages.map((u) => u.outside_interface_instance_environment));
    }
  }
  const byName = (a: InterfaceMapDeployment, b: InterfaceMapDeployment) =>
    (a.application_name ?? '').localeCompare(b.application_name ?? '', undefined, { sensitivity: 'base' })
    || a.environment.localeCompare(b.environment) || (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id);
  return { nodes: [...nodes.values()].sort(byName), edges: [...edges.values()] };
}

/**
 * The target projection of the interface map. Instances are selected first (attachment, used deployments,
 * companies), then the lifecycle of their interface; the rest is read from these instances and their usages.
 */
export async function readInterfaceMap(
  mg: EntityManager, tenantId: string, reader: InterfaceUsageReader, options: InterfaceMapOptions,
): Promise<InterfaceMap> {
  if (reader.tenantId !== tenantId) throw moduleRightRequired('applications', 'reader');
  await assertInterfaceUsageReader(mg, reader);
  const { selection, lifecycles, includeBindings } = options;
  // The kept instances read once by id (`readKeptInterfaceInstances`), then their interfaces by id.
  const selected = await readKeptInterfaceInstances(mg, tenantId, selection);
  const interfaceRows: Array<Omit<InterfaceRow, 'interface_instance_id'>> = !selected.length ? [] : await mg.query(
    `SELECT i.id, i.interface_id, i.interface_reference, i.name,
            i.source_application_id, i.target_application_id, i.lifecycle, i.criticality,
            COALESCE(i.classification_incomplete, false) AS classification_incomplete, i.data_category,
            COALESCE(i.contains_pii, false) AS contains_pii, i.integration_route_type
       FROM interfaces i
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND i.lifecycle = ANY($3::text[])`,
    [tenantId, [...new Set(selected.map((row) => row.interface_id))], lifecycles],
  );
  const declared = await readDeclaredMiddleware(mg, tenantId, interfaceRows.map((row) => row.id), 'lower(a.name), a.id');
  for (const row of interfaceRows) row.middleware_application_ids = (declared.get(row.id) ?? []).map((application) => application.id);
  const interfaceOf = new Map(interfaceRows.map((row) => [row.id, row]));
  const rows: InterfaceRow[] = selected.flatMap((instance) => {
    const row = interfaceOf.get(instance.interface_id);
    return row ? [{ interface_instance_id: instance.id, ...row }] : [];
  });
  const visible = new Set(rows.map((row) => row.interface_instance_id));
  const { paths: all } = await readInterfaceUsage(mg, tenantId, [...new Set(rows.map((row) => row.id))]);
  // A relation is present through the usages of a visible instance.
  const paths = all.filter((path) => visible.has(path.id));
  const byInterface = new Map<string, InterfacePath[]>();
  for (const path of paths) byInterface.set(path.interface_id, [...(byInterface.get(path.interface_id) ?? []), path]);

  const kept = new Map<string, InterfaceRow>();
  for (const row of rows) if (byInterface.has(row.id)) kept.set(row.id, row);
  const businessIds = new Set([...kept.values()].flatMap((row) => [row.source_application_id, row.target_application_id]));
  const middlewareIds = new Set([...kept.values()].flatMap((row) => row.middleware_application_ids));
  const applicationIds = [...new Set([...businessIds, ...middlewareIds])].filter((id): id is string => !!id);
  const applications: ApplicationRow[] = applicationIds.length ? await mg.query(
    `SELECT a.id, a.name, a.lifecycle, a.criticality, COALESCE(a.external_facing, false) AS external_facing
       FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
    [tenantId, applicationIds],
  ) : [];
  const found = new Set(applications.map((app) => app.id));
  const known = (id: string | null) => (id && found.has(id) ? id : null);

  const interfaces: InterfaceMapInterface[] = [...kept.values()].map(({ interface_instance_id: _, ...row }) => {
    const instances = byInterface.get(row.id)!;
    return {
      ...row,
      source_application_id: known(row.source_application_id),
      target_application_id: known(row.target_application_id),
      bindings_count: instances.reduce((sum, path) => sum + path.usage_count, 0),
      has_middleware: row.middleware_application_ids.length > 0,
      instances: instances.map((path) => ({
        interface_instance_id: path.id, environment: path.environment, name: path.name, lifecycle: path.lifecycle,
        used_environments: path.used_environments, cross_environment: path.cross_environment,
        outside_interface_instance_environment: path.outside_interface_instance_environment,
        usage_count: path.usage_count, continuity: path.continuity, anomalies: path.anomalies,
      })),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));

  const degree = new Map<string, { in: number; out: number }>();
  const count = (id: string | null, side: 'in' | 'out') => {
    if (!id) return;
    const entry = degree.get(id) ?? { in: 0, out: 0 };
    entry[side] += 1;
    degree.set(id, entry);
  };
  for (const intf of interfaces) {
    count(intf.source_application_id, 'out');
    count(intf.target_application_id, 'in');
  }
  const nodes: InterfaceMapApplication[] = applications.map((app) => {
    const { in: inDegree, out } = degree.get(app.id) ?? { in: 0, out: 0 };
    return { ...app, is_business: businessIds.has(app.id), is_middleware: middlewareIds.has(app.id),
      in_degree: inDegree, out_degree: out, total_interfaces: inDegree + out };
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));

  return {
    environment: selection.environment ?? 'all',
    lifecycles,
    companies: selection.companyIds,
    nodes,
    interfaces,
    ...(includeBindings ? { technical: technicalView(paths) } : {}),
  };
}
