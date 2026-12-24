import { only } from './interface-business';
import type { EntityManager } from 'typeorm';
import { moduleRightRequired } from '../auth/module-right-required';
import { readKeptInterfaceInstances, type InterfaceEndRole, type InterfaceInstanceSelection } from './interface-instance-selection';
import { groupBy } from './interface-deliveries';
import { readMapFlows, type InterfaceMapFlow } from './interface-map-flows';
import { interfaceLegRoles, readInterfaceUsage, type EffectiveBinding, type InterfacePath } from './interface-usage-read';
import {
  assertInterfaceUsageReader, usageResponse, type EnvironmentValue, type InterfaceUsageReader, type RouteType,
} from './services/interfaces-base.service';

/** The interfaces without a type, in the `interface_types` of the map: no code of the settings is written this way. */
export const NO_INTERFACE_TYPE = '-';

export type InterfaceMapOptions = {
  /** Built by the caller, which sets `prod` when no attachment is asked for (`all` gives a null environment). */
  selection: InterfaceInstanceSelection;
  /** Lifecycles of the interface kept, already checked against the tenant's settings. */
  lifecycles: string[];
  /** Types of the interface kept, `NO_INTERFACE_TYPE` for those without one; empty or absent keeps them all. */
  interfaceTypes?: string[];
};

/** A visible usage, as an edge or a deployment lists it. */
export type InterfaceMapUsage = Pick<EffectiveBinding,
  'id' | 'interface_id' | 'interface_instance_id' | 'interface_instance_name' | 'leg_type'
  | 'environment' | 'source_environment' | 'target_environment' | 'cross_environment'
  | 'outside_interface_instance_environment' | 'anomalies'
  // Its effective technical values (a shared configuration's for a shared usage), as the historical map gave them.
  | 'source_endpoint' | 'target_endpoint' | 'env_job_name' | 'status'> & InterfaceMapFlow & {
  branch_indices: number[];
  /** Null when its leg no longer resolves. */
  interface_leg_id: string | null;
};

export type InterfaceMapInstance = Pick<InterfacePath, 'environment' | 'name' | 'lifecycle' | 'used_environments'
  | 'cross_environment' | 'outside_interface_instance_environment' | 'usage_count' | 'continuity' | 'anomalies'>
  & { interface_instance_id: string; computed_lifecycle: string | null; excluded_leg_ids: string[] };

/** What both maps say of an interface. */
export type InterfaceMapRow = {
  id: string;
  interface_id: string;
  interface_reference: string;
  name: string;
  source_application_id: string | null;
  target_application_id: string | null;
  lifecycle: string;
  criticality: string | null;
  classification_incomplete: boolean;
  interface_type: string | null;
  data_category: string | null;
  contains_pii: boolean;
  integration_route_type: RouteType | null;
};

/** An interface with its visible instances. */
export type InterfaceMapInterface = InterfaceMapRow & {
  /** Visible usages of its visible instances. */
  bindings_count: number;
  instances: InterfaceMapInstance[];
};

export type InterfaceMapApplication = {
  id: string;
  name: string;
  lifecycle: string;
  criticality: string | null;
  external_facing: boolean;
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
  /** The types asked for; empty when every type is shown. */
  interface_types: string[];
  companies: string[];
  /** Every company in use of the workspace, when a flow names some: flows that hold them all serve the whole group. */
  group_company_ids: string[];
  nodes: InterfaceMapApplication[];
  interfaces: InterfaceMapInterface[];
  technical: { nodes: InterfaceMapDeployment[]; edges: InterfaceMapEdge[] };
};

/** The interfaces of these lifecycles and types, among `ids` when given, sorted by name. */
export async function readMapInterfaces(
  mg: EntityManager, tenantId: string, ids: string[] | null, lifecycles: string[], interfaceTypes: string[],
): Promise<InterfaceMapRow[]> {
  const rows: InterfaceMapRow[] = ids && !ids.length ? [] : await mg.query(
    `SELECT i.id, i.interface_id, i.interface_reference, i.name,
            i.source_application_id, i.target_application_id, i.lifecycle, i.criticality,
            COALESCE(i.classification_incomplete, false) AS classification_incomplete, i.interface_type, i.data_category,
            COALESCE(i.contains_pii, false) AS contains_pii, i.integration_route_type
       FROM interfaces i
      WHERE i.tenant_id = $1 AND i.lifecycle = ANY($2::text[])
        AND (cardinality($3::text[]) = 0 OR COALESCE(NULLIF(i.interface_type, ''), $4) = ANY($3::text[]))
        ${ids ? 'AND i.id = ANY($5::uuid[])' : ''}`,
    [tenantId, lifecycles, interfaceTypes, NO_INTERFACE_TYPE, ...(ids ? [ids] : [])],
  );
  return rows.sort(byName);
}

/** The applications of `ids` that still exist, sorted by name. */
export async function readMapApplications(mg: EntityManager, tenantId: string, ids: string[]): Promise<InterfaceMapApplication[]> {
  const rows: InterfaceMapApplication[] = ids.length ? await mg.query(
    `SELECT a.id, a.name, a.lifecycle, a.criticality, COALESCE(a.external_facing, false) AS external_facing
       FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`, [tenantId, [...new Set(ids)]]) : [];
  return rows.sort(byName);
}

const byName = (a: { id: string; name: string }, b: { id: string; name: string }) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);

function mapUsage(row: EffectiveBinding, branch_indices: number[], flow: InterfaceMapFlow): InterfaceMapUsage {
  const safe = usageResponse(row);
  return {
    id: safe.id, interface_id: safe.interface_id, interface_instance_id: safe.interface_instance_id,
    interface_instance_name: safe.interface_instance_name, interface_leg_id: safe.interface_leg_id, leg_type: safe.leg_type,
    environment: safe.environment, source_environment: safe.source_environment, target_environment: safe.target_environment,
    cross_environment: safe.cross_environment, outside_interface_instance_environment: safe.outside_interface_instance_environment,
    anomalies: safe.anomalies, branch_indices, ...flow,
    status: safe.status, source_endpoint: safe.source_endpoint, target_endpoint: safe.target_endpoint, env_job_name: safe.env_job_name,
  };
}

const anyTrue = (flags: (boolean | null)[]) => (flags.includes(true) ? true : flags.includes(null) ? null : false);

/** The map by instance: nodes are deployments, edges the visible configurations between two of them. */
function technicalView(paths: InterfacePath[], flowOf: Awaited<ReturnType<typeof readMapFlows>>['flowOf']) {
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
    const membership = new Map<string, number[]>();
    path.branches.forEach((branch, index) => {
      for (const id of new Set([branch.input_binding_id, ...branch.step_binding_ids, branch.output_binding_id])) {
        if (id) {
          if (!membership.has(id)) membership.set(id, []);
          membership.get(id)!.push(index);
        }
      }
    });
    for (const row of path.usages) {
      const safe = usageResponse(row);
      // A missing end is reported by the path (continuity, anomalies), never drawn.
      if (!safe.source_deployment || !safe.target_deployment) continue;
      const roles = row.leg_type && Object.hasOwn(interfaceLegRoles, row.leg_type) ? interfaceLegRoles[row.leg_type] : [null, null];
      const source = node(safe.source_deployment, row.source_application_name, roles[0]);
      node(safe.target_deployment, row.target_application_name, roles[1]);
      // An output carries its own messages, what comes before it those of the outputs it feeds.
      const own = row.leg_type === 'direct' || row.leg_type === 'load';
      const usage = mapUsage(row, membership.get(row.id) ?? [], flowOf(path, own ? [{ leg: row.interface_leg_id, binding: row.id }]
        : (membership.get(row.id) ?? []).map((at) => path.branches[at]).map((b) => ({ leg: b.output_leg_id, binding: b.output_binding_id ?? undefined }))));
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
      if (edge.shared_leg_name !== row.shared_leg_name) edge.shared_leg_name = null;
      edge.usages.push(usage);
      edge.usage_count = edge.usages.length;
      edge.outside_interface_instance_environment = anyTrue(edge.usages.map((u) => u.outside_interface_instance_environment));
    }
  }
  const byApplication = (a: InterfaceMapDeployment, b: InterfaceMapDeployment) =>
    (a.application_name ?? '').localeCompare(b.application_name ?? '', undefined, { sensitivity: 'base' })
    || a.environment.localeCompare(b.environment) || (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id);
  return { nodes: [...nodes.values()].sort(byApplication), edges: [...edges.values()] };
}

/**
 * The interface map by instance: the deployments, and the legs configured between them. Instances are selected first
 * (attachment, used deployments, companies), then the lifecycle and the type of their interface; the rest is read from
 * these instances and their usages. The map by flow is `readInterfaceFlowMap`.
 */
export async function readInterfaceMap(
  mg: EntityManager, tenantId: string, reader: InterfaceUsageReader, options: InterfaceMapOptions,
): Promise<InterfaceMap> {
  if (reader.tenantId !== tenantId) throw moduleRightRequired('applications', 'reader');
  await assertInterfaceUsageReader(mg, reader);
  const { selection, lifecycles, interfaceTypes = [] } = options;
  // The kept instances read once by id (`readKeptInterfaceInstances`), then their interfaces by id.
  const selected = await readKeptInterfaceInstances(mg, tenantId, selection);
  const rows = await readMapInterfaces(mg, tenantId, [...new Set(selected.map((row) => row.interface_id))], lifecycles, interfaceTypes);
  const visible = new Set(selected.map((row) => row.id));
  const { paths: all } = await readInterfaceUsage(mg, tenantId, rows.map((row) => row.id), { coverage: true });
  // An interface is present through the usages of a visible instance.
  const paths = all.filter((path) => visible.has(path.id));
  const { flowOf, group } = await readMapFlows(mg, reader, paths, selection.companyIds);
  const byInterface = groupBy(paths, (path) => path.interface_id);
  const technical = technicalView(paths, flowOf);

  const interfaces: InterfaceMapInterface[] = rows.flatMap((row) => {
    const instances = byInterface.get(row.id);
    return !instances ? [] : [{
      ...row,
      integration_route_type: only(instances.flatMap((path) => path.deliveries.map((delivery) => delivery.route))),
      bindings_count: instances.reduce((sum, path) => sum + path.usage_count, 0),
      instances: instances.map((path) => ({
        interface_instance_id: path.id, environment: path.environment, name: path.name, lifecycle: path.lifecycle,
        computed_lifecycle: path.lifecycle,
        excluded_leg_ids: path.excluded_leg_ids ?? [],
        used_environments: path.used_environments, cross_environment: path.cross_environment,
        outside_interface_instance_environment: path.outside_interface_instance_environment,
        usage_count: path.usage_count, continuity: path.continuity, anomalies: path.anomalies,
      })),
    }];
  });

  return {
    environment: selection.environment ?? 'all',
    lifecycles,
    interface_types: interfaceTypes,
    companies: selection.companyIds, group_company_ids: group,
    nodes: await readMapApplications(mg, tenantId, technical.nodes.map((node) => node.application_id)),
    interfaces,
    technical,
  };
}
