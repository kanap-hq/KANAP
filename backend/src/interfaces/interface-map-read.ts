import { businessEnds, businessPairs, deployedPairs, only, type BusinessPair } from './interface-business';
import type { EntityManager } from 'typeorm';
import { moduleRightRequired } from '../auth/module-right-required';
import { readKeptInterfaceInstances, type InterfaceEndRole, type InterfaceInstanceSelection } from './interface-instance-selection';
import { readMapFlows, type InterfaceMapFlow } from './interface-map-flows';
import { readDeclaredMiddleware } from './interface-middleware';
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
  /** Without it, the technical view is left out. */
  includeBindings: boolean;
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
  interface_type: string | null;
  data_category: string | null;
  contains_pii: boolean;
  integration_route_type: RouteType | null;
  /** `flows`: what each visible instance carries between the two applications. */
  business_pairs: Array<BusinessPair & { instance_ids: string[]; binding_ids: string[]; flows: Array<InterfaceMapFlow & { interface_instance_id: string }> }>;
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
  /** The types asked for; empty when every type is shown. */
  interface_types: string[];
  companies: string[];
  /** Every company in use of the workspace, when a flow names some: flows that hold them all serve the whole group. */
  group_company_ids: string[];
  nodes: InterfaceMapApplication[];
  interfaces: InterfaceMapInterface[];
  technical?: { nodes: InterfaceMapDeployment[]; edges: InterfaceMapEdge[] };
};

type InterfaceRow = Omit<InterfaceMapInterface, 'bindings_count' | 'has_middleware' | 'instances' | 'business_pairs'>
  & { interface_instance_id: string };

type ApplicationRow = Pick<InterfaceMapApplication, 'id' | 'name' | 'lifecycle' | 'criticality' | 'external_facing'>;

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

/** The technical view: nodes are deployments, edges the visible configurations between two of them. */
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
  const { selection, lifecycles, interfaceTypes = [], includeBindings } = options;
  // The kept instances read once by id (`readKeptInterfaceInstances`), then their interfaces by id.
  const selected = await readKeptInterfaceInstances(mg, tenantId, selection);
  const interfaceRows: Array<Omit<InterfaceRow, 'interface_instance_id'>> = !selected.length ? [] : await mg.query(
    `SELECT i.id, i.interface_id, i.interface_reference, i.name,
            i.source_application_id, i.target_application_id, i.lifecycle, i.criticality,
            COALESCE(i.classification_incomplete, false) AS classification_incomplete, i.interface_type, i.data_category,
            COALESCE(i.contains_pii, false) AS contains_pii, i.integration_route_type
       FROM interfaces i
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) AND i.lifecycle = ANY($3::text[])
        AND (cardinality($4::text[]) = 0 OR COALESCE(NULLIF(i.interface_type, ''), $5) = ANY($4::text[]))`,
    [tenantId, [...new Set(selected.map((row) => row.interface_id))], lifecycles, interfaceTypes, NO_INTERFACE_TYPE],
  );
  const declared = await readDeclaredMiddleware(mg, tenantId, interfaceRows.map((row) => row.id), 'lower(a.name), a.id');
  for (const row of interfaceRows) row.middleware_application_ids = (declared.get(row.id) ?? []).map((application) => application.id);
  const interfaceOf = new Map(interfaceRows.map((row) => [row.id, row]));
  const rows: InterfaceRow[] = selected.flatMap((instance) => {
    const row = interfaceOf.get(instance.interface_id);
    return row ? [{ interface_instance_id: instance.id, ...row }] : [];
  });
  const visible = new Set(rows.map((row) => row.interface_instance_id));
  const { paths: all, local } = await readInterfaceUsage(mg, tenantId, [...new Set(rows.map((row) => row.id))], { coverage: true });
  // A relation is present through the usages of a visible instance.
  const paths = all.filter((path) => visible.has(path.id));
  const { flowOf, group } = await readMapFlows(mg, reader, paths, selection.companyIds);
  const byInterface = new Map<string, InterfacePath[]>();
  for (const path of paths) byInterface.set(path.interface_id, [...(byInterface.get(path.interface_id) ?? []), path]);

  const kept = new Map<string, InterfaceRow>();
  for (const row of rows) if (byInterface.has(row.id)) kept.set(row.id, row);
  const definitions = new Map<string, NonNullable<typeof local>>();
  for (const leg of local ?? []) {
    if (!definitions.has(leg.interface_id)) definitions.set(leg.interface_id, []);
    definitions.get(leg.interface_id)!.push(leg);
  }
  const businessIds = new Set<string>();
  const summary = new Map([...kept.values()].map(row => {
    const pairs = new Map<string, BusinessPair & { instances: Set<string>; bindings: Set<string> }>();
    const sources = new Set<string>(), targets = new Set<string>(), routes = new Set<RouteType>();
    for (const instance of byInterface.get(row.id)!) {
      const ends = businessEnds(row, definitions.get(row.id) ?? [], instance.excluded_leg_ids);
      const drawn = deployedPairs(businessPairs(ends, instance.deliveries), instance.usages);
      for (const [leg, id] of ends.sources) if (id && drawn.legs.has(leg)) sources.add(id);
      for (const [leg, id] of ends.targets) if (id && drawn.legs.has(leg)) targets.add(id);
      for (const d of instance.deliveries) routes.add(d.route);
      for (const pair of drawn.pairs) {
        const key = pair.input_leg_id + ':' + pair.output_leg_id;
        const entry = pairs.get(key) ?? { ...pair, instances: new Set<string>(), bindings: new Set<string>() };
        entry.instances.add(instance.id);
        for (const b of instance.branches) {
          if (b.input_leg_id !== pair.input_leg_id || b.output_leg_id !== pair.output_leg_id) continue;
          for (const id of [b.input_binding_id, ...b.step_binding_ids, b.output_binding_id]) if (id) entry.bindings.add(id);
        }
        pairs.set(key, entry);
      }
    }
    for (const id of [...sources, ...targets]) businessIds.add(id);
    return [row.id, { sources, targets, routes, pairs }];
  }));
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
      source_application_id: known(only(summary.get(row.id)!.sources)),
      target_application_id: known(only(summary.get(row.id)!.targets)),
      integration_route_type: only(summary.get(row.id)!.routes),
      business_pairs: [...summary.get(row.id)!.pairs.values()]
        .filter(p => found.has(p.source_application_id) && found.has(p.target_application_id))
        .map(({ instances: ids, bindings, ...pair }) => ({ ...pair, instance_ids: [...ids], binding_ids: [...bindings],
          flows: instances.filter((path) => ids.has(path.id))
            .map((path) => ({ interface_instance_id: path.id, ...flowOf(path, [{ leg: pair.output_leg_id }]) })) })),
      bindings_count: instances.reduce((sum, path) => sum + path.usage_count, 0),
      has_middleware: row.middleware_application_ids.length > 0,
      instances: instances.map((path) => ({
        interface_instance_id: path.id, environment: path.environment, name: path.name, lifecycle: path.lifecycle,
        computed_lifecycle: path.lifecycle,
        excluded_leg_ids: path.excluded_leg_ids ?? [],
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
    for (const id of summary.get(intf.id)!.sources) count(id, 'out');
    for (const id of summary.get(intf.id)!.targets) count(id, 'in');
  }
  const nodes: InterfaceMapApplication[] = applications.map((app) => {
    const { in: inDegree, out } = degree.get(app.id) ?? { in: 0, out: 0 };
    return { ...app, is_business: businessIds.has(app.id), is_middleware: middlewareIds.has(app.id),
      in_degree: inDegree, out_degree: out, total_interfaces: inDegree + out };
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));

  return {
    environment: selection.environment ?? 'all',
    lifecycles,
    interface_types: interfaceTypes,
    companies: selection.companyIds, group_company_ids: group,
    nodes,
    interfaces,
    ...(includeBindings ? { technical: technicalView(paths, flowOf) } : {}),
  };
}
