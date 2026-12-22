import { instanceLifecycles } from './usage-lifecycle';
import { treatmentFields } from './interface-treatment';
import { scopedProofs, describeDeliveries, groupBy, isSinglePath, readDeliveryRoutes, type LocalLeg, type Delivery } from './interface-deliveries';
import { instanceRoutes } from '../interface-bindings/interface-instance-scope';
import { deliveryPaths, pathBinding, readBindingSources } from '../interface-bindings/interface-delivery-paths';
import type { EntityManager } from 'typeorm';
import {
  bindingsOutOfRule, deploymentOption, readInterfaceInstanceCompanies, readRuleWorld,
  type BindingSide, type DeploymentOption, type InterfaceInstanceCompanies,
} from '../interface-bindings/binding-rule';
import type { InterfaceBinding } from '../interface-bindings/interface-binding.entity';
import type { InterfaceInstance } from './interface-instance.entity';
import type { InterfaceLeg } from './interface-leg.entity';
import { ENVIRONMENTS, type EnvironmentValue, type RouteType } from './services/interfaces-base.service';

type Provenance = 'shared' | 'private';

export type EffectiveLeg = InterfaceLeg & {
  provenance: Provenance;
  shared_leg_name: string | null;
  business_application_id: string | null;
  middleware_application_id: string | null;
};

type EnvironmentFlags = {
  cross_environment: boolean | null;
  outside_interface_instance_environment: boolean | null;
};

type BindingRow = Omit<InterfaceBinding, 'tenant_id' | 'is_private' | 'job_runner_asset_id'> & {
  /** Left out, with `job_runner_withheld`, for a person who does not read the infrastructure (`withholdServer`). */
  job_runner_asset_id?: string | null;
  job_runner_withheld?: true;
  interface_instance_name: string | null;
  interface_instance_lifecycle: string | null;
  interface_lifecycle: string | null;
  leg_shared_leg_id: string | null;
  shared_leg_name: string | null;
  leg_type: InterfaceLeg['leg_type'] | null;
  order_index: number | null;
  from_role: string | null;
  to_role: string | null;
  source_application_id: string | null;
  target_application_id: string | null;
  source_application_name: string | null;
  target_application_name: string | null;
  source_environment: string | null;
  target_environment: string | null;
  integration_tool_application_name: string | null;
};

export type EffectiveBinding = BindingRow & EnvironmentFlags & {
  provenance: Provenance;
  configuration_key: `shared:${string}` | `private:${string}`;
  source_deployment: DeploymentOption | null;
  target_deployment: DeploymentOption | null;
  /** Rule I3 for this usage alone: one of its business-side deployments serves none of the requested companies. */
  out_of_rule: boolean;
  out_of_rule_sides: BindingSide[];
  anomalies: string[];
};

/**
 * `out_of_rule` (from `InterfaceInstanceCompanies`) concerns the whole path: rule I2 (including a local restriction
 * outside the interface's companies) and rule I3 on its business ends. A usage's own I3 flag is `usages[].out_of_rule`.
 */
export type InterfacePath = Pick<InterfaceInstance, 'id' | 'interface_id' | 'name' | 'environment'>
  & InterfaceInstanceCompanies & EnvironmentFlags & {
    lifecycle: string | null;
    interface_lifecycle: string | null;
    deliveries: Delivery[];
    branches: ReturnType<typeof deliveryPaths>['branches'];
    usages: EffectiveBinding[];
    usage_count: number;
    covered_legs: number;
    total_legs: number;
    configuration_count: number;
    used_environments: EnvironmentValue[];
    continuity: 'continuous' | 'incomplete' | 'discontinuous';
    anomalies: string[];
  };

// Choose the owner first. Even a null job or endpoint belongs to that owner.
export const sharedLegJoin = 'LEFT JOIN interface_shared_legs sl ON sl.tenant_id = l.tenant_id AND sl.id = l.shared_leg_id';
/** The properties a leg takes from its definition when it has one. */
const EFFECTIVE_LEG_FIELDS = ['trigger_type', 'integration_pattern', 'data_format', 'job_name'] as const;
export function effectiveLegValue(field: (typeof EFFECTIVE_LEG_FIELDS)[number]) {
  return `CASE WHEN l.shared_leg_id IS NULL THEN l.${field} ELSE sl.${field} END`;
}

export async function readEffectiveLegs(
  mg: EntityManager, tenantId: string, interfaceIds: string[], local = false,
): Promise<LocalLeg[]> {
  if (!interfaceIds.length) return [];
  // The legs, then their definitions by ids, put together here: joined, a planner with stale statistics reads the
  // workspace's half-interfaces for each leg. Ordered by interface, leg order, creation, then id.
  const legs: Array<Record<string, any>> = await mg.query(
    `SELECT l.id, l.tenant_id, l.interface_id, l.shared_leg_id, l.leg_type, l.from_role, l.to_role,
            ${local ? 'l.flow_label, l.source_application_id, l.target_application_id, l.from_relay_id, l.to_relay_id, l.sources_confirmed,' : ''}
            l.order_index, l.created_at, l.updated_at, ${EFFECTIVE_LEG_FIELDS.map((field) => `l.${field}`).join(', ')}
       FROM interface_legs l
      WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])
      ORDER BY l.interface_id, l.order_index, l.created_at, l.id`,
    [tenantId, interfaceIds],
  );
  const wanted = [...new Set(legs.map((leg) => leg.shared_leg_id).filter(Boolean))];
  const definitions = new Map<string, Record<string, any>>((wanted.length ? await mg.query(
    `SELECT sl.id, sl.name, sl.business_application_id, sl.middleware_application_id, ${EFFECTIVE_LEG_FIELDS.map((field) => `sl.${field}`).join(', ')}
       FROM interface_shared_legs sl WHERE sl.tenant_id = $1 AND sl.id = ANY($2::uuid[])`, [tenantId, wanted]) : [])
    .map((row: Record<string, any>) => [row.id, row]));
  return legs.map(({ trigger_type, integration_pattern, data_format, job_name, ...leg }) => {
    const own: Record<string, unknown> = { trigger_type, integration_pattern, data_format, job_name };
    // Choose the owner first. Even a null job belongs to that owner.
    const sl = leg.shared_leg_id == null ? undefined : definitions.get(leg.shared_leg_id);
    return {
      ...leg, shared_leg_name: sl?.name ?? null,
      business_application_id: sl?.business_application_id ?? null, middleware_application_id: sl?.middleware_application_id ?? null,
      provenance: leg.shared_leg_id == null ? 'private' : 'shared',
      ...Object.fromEntries(EFFECTIVE_LEG_FIELDS.map((field) => [field, leg.shared_leg_id == null ? own[field] : sl?.[field] ?? null])),
    } as EffectiveLeg;
  });
}

const technicalFields = [
  ...treatmentFields,
  'source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name',
  'authentication_mode', 'monitoring_url', 'env_notes', 'integration_tool_application_id',
] as const;

export const sharedConfigJoin = 'LEFT JOIN interface_shared_configs sc ON sc.tenant_id = b.tenant_id AND sc.id = b.shared_config_id';
export function effectiveBindingValue(field: 'status' | typeof technicalFields[number]) {
  if (field === 'status') return 'b.status';
  return `CASE WHEN b.shared_config_id IS NULL THEN b.${field} ELSE sc.${field} END`;
}

export type CheckedRow = BindingRow & {
  missing_config?: boolean;
  route: RouteType | null;
  expected_source: string | null;
  expected_target: string | null;
  source_middleware: boolean;
  target_middleware: boolean;
  business_application_id: string | null;
  middleware_application_id: string | null;
};

export const interfaceLegRoles = {
  direct: ['source', 'target'],
  extract: ['source', 'middleware'],
  transform: ['middleware', 'middleware'],
  load: ['middleware', 'target'],
} as const;

function checkRoute(row: CheckedRow): string[] {
  const issues: string[] = [];
  if (!row.source_application_id) issues.push('missing_source_deployment');
  if (!row.target_application_id) issues.push('missing_target_deployment');
  const type = row.leg_type;
  if (!type || !Object.hasOwn(interfaceLegRoles, type)) return [...issues, 'missing_leg'];
  const [from, to] = interfaceLegRoles[type];
  // Several routes in one interface: the header names none, and each leg follows its own.
  if (row.from_role !== from || row.to_role !== to || (row.route && row.route !== (type === 'direct' ? 'direct' : 'via_middleware'))) {
    issues.push('invalid_roles');
  }
  if (row.source_application_id && (from === 'source' ? row.source_application_id !== row.expected_source : !row.source_middleware)) {
    issues.push('invalid_source_application');
  }
  if (row.target_application_id && (to === 'target' ? row.target_application_id !== row.expected_target : !row.target_middleware)) {
    issues.push('invalid_target_application');
  }
  if (row.leg_shared_leg_id) {
    const business = type === 'extract' ? row.source_application_id : row.target_application_id;
    const middleware = type === 'extract' ? row.target_application_id : row.source_application_id;
    if ((business && business !== row.business_application_id) || (middleware && middleware !== row.middleware_application_id)) {
      issues.push('invalid_definition');
    }
  }
  return issues;
}

function known(value: string | null): value is EnvironmentValue {
  return ENVIRONMENTS.some((environment) => environment === value);
}

// SQL OR semantics: one confirmed difference is enough, unknown is never evidence of equality.
export function anyTrue(flags: (boolean | null)[]) {
  return flags.includes(true) ? true : flags.includes(null) ? null : false;
}

export function differs(a: string | null, b: string | null) {
  return known(a) && known(b) ? a !== b : null;
}

/** The usages of `interfaceIds` with what their checks read. */
export async function readBindingRows(mg: EntityManager, tenantId: string, interfaceIds: string[]): Promise<CheckedRow[]> {
  // One table at a time by ids, put together here: joined, a planner with stale statistics (a bulk import read at once)
  // scans a whole table for each usage. Ordered by interface, attachment, leg order, then creation.
  const bindings: Array<Record<string, any>> = await mg.query(
    `SELECT b.id, b.interface_id, b.interface_instance_id, b.interface_leg_id, b.environment, b.shared_config_id, b.shared_leg_id,
            b.created_at, b.updated_at, b.status, b.trigger_type, b.integration_pattern, b.source_instance_id, b.target_instance_id, ${technicalFields.map((field) => `b.${field}`).join(', ')},
            dense_rank() OVER (ORDER BY b.interface_id, b.environment) AS attachment_rank, row_number() OVER (ORDER BY b.created_at, b.id) AS position
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`,
    [tenantId, interfaceIds],
  );
  const byId = async (sql: string, ids: Array<string | null>) => {
    const wanted = [...new Set(ids.filter(Boolean))];
    return new Map<string, Record<string, any>>((wanted.length ? await mg.query(sql, [tenantId, wanted]) : []).map((row: any) => [row.id, row]));
  };
  const intfs = await byId(`SELECT i.id, i.lifecycle, i.integration_route_type, i.source_application_id, i.target_application_id
    FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, bindings.map((b) => b.interface_id));
  const paths = await byId(`SELECT p.id, p.interface_id, p.environment, p.name FROM interface_instances p
    WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])`, bindings.map((b) => b.interface_instance_id));
  const lifecycles = await instanceLifecycles(mg, tenantId, bindings.map(b => ({ interface_instance_id: b.interface_instance_id, status: b.status })));
  const legs = await byId(`SELECT l.id, l.interface_id, l.leg_type, l.from_role, l.to_role, l.order_index, l.shared_leg_id FROM interface_legs l
    WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])`, bindings.map((b) => b.interface_leg_id));
  const definitions = await byId(`SELECT sl.id, sl.name, sl.business_application_id, sl.middleware_application_id FROM interface_shared_legs sl
    WHERE sl.tenant_id = $1 AND sl.id = ANY($2::uuid[])`, [...legs.values()].map((l) => l.shared_leg_id));
  const configs = await byId(`SELECT sc.id, ${technicalFields.map((field) => `sc.${field}`).join(', ')} FROM interface_shared_configs sc
    WHERE sc.tenant_id = $1 AND sc.id = ANY($2::uuid[])`, bindings.map((b) => b.shared_config_id));
  const deployments = await byId('SELECT s.id, s.application_id, s.environment FROM app_instances s WHERE s.tenant_id = $1 AND s.id = ANY($2::uuid[])',
    bindings.flatMap((b) => [b.source_instance_id, b.target_instance_id]));
  const effective = (b: Record<string, any>, field: string) => (b.shared_config_id == null ? b[field] : configs.get(b.shared_config_id)?.[field] ?? null);
  const applications = await byId('SELECT a.id, a.name FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])',
    [...[...deployments.values()].map((d) => d.application_id), ...bindings.map((b) => effective(b, 'integration_tool_application_id'))]);
  const declared = new Set((await mg.query(`SELECT m.interface_id, m.application_id FROM interface_middleware_applications m
    WHERE m.tenant_id = $1 AND m.interface_id = ANY($2::uuid[])`, [tenantId, interfaceIds]))
    .map((m: { interface_id: string; application_id: string }) => `${m.interface_id}:${m.application_id}`));
  return bindings.map((b) => {
    const { attachment_rank, position, ...binding } = b;
    const i = intfs.get(b.interface_id);
    const p = paths.get(b.interface_instance_id);
    const found_leg = legs.get(b.interface_leg_id);
    const l = found_leg && found_leg.interface_id === b.interface_id ? found_leg : undefined;
    const sl = l?.shared_leg_id ? definitions.get(l.shared_leg_id) : undefined;
    const [s, t] = [deployments.get(b.source_instance_id), deployments.get(b.target_instance_id)];
    const tool = effective(b, 'integration_tool_application_id');
    return { row: {
      ...binding, ...(b.shared_config_id != null && !configs.has(b.shared_config_id) ? { missing_config: true } : {}),
      ...Object.fromEntries(technicalFields.map((field) => [field, effective(b, field)])),
      interface_instance_name: p?.name ?? null, interface_instance_lifecycle: lifecycles.get(p?.id) ?? null,
      interface_lifecycle: i?.lifecycle ?? null, route: i?.integration_route_type ?? null,
      expected_source: i?.source_application_id ?? null, expected_target: i?.target_application_id ?? null,
      leg_type: l?.leg_type ?? null, from_role: l?.from_role ?? null, to_role: l?.to_role ?? null, order_index: l?.order_index ?? null,
      leg_shared_leg_id: l?.shared_leg_id ?? null, shared_leg_name: sl?.name ?? null,
      business_application_id: sl?.business_application_id ?? null, middleware_application_id: sl?.middleware_application_id ?? null,
      source_application_id: s?.application_id ?? null, target_application_id: t?.application_id ?? null,
      source_environment: s?.environment ?? null, target_environment: t?.environment ?? null,
      source_application_name: (s && applications.get(s.application_id)?.name) ?? null,
      target_application_name: (t && applications.get(t.application_id)?.name) ?? null,
      integration_tool_application_name: (tool && applications.get(tool)?.name) ?? null,
      source_middleware: !!s && declared.has(`${b.interface_id}:${s.application_id}`),
      target_middleware: !!t && declared.has(`${b.interface_id}:${t.application_id}`),
    } as CheckedRow, keys: [Number(attachment_rank), l?.order_index ?? Number.MAX_SAFE_INTEGER, Number(position)] };
  }).sort((a, b) => a.keys.reduce((order, key, at) => order || key - b.keys[at], 0)).map(({ row }) => row);
}

/** One row per usage, including historical bindings still missing a deployment. */
export async function readEffectiveBindings(
  mg: EntityManager, tenantId: string, interfaceIds: string[], local?: ReadonlyMap<string, LocalLeg>,
): Promise<EffectiveBinding[]> {
  if (!interfaceIds.length) return [];
  const rows = await readBindingRows(mg, tenantId, interfaceIds);
  if (!rows.length) return [];
  // RuleWorld normally finds middleware through local legs. Keep the known ends of a broken leg as well.
  const extraApps = rows.filter((row) => !row.leg_type)
    .flatMap((row) => [row.source_application_id, row.target_application_id]).filter((id): id is string => !!id);
  const world = await readRuleWorld(mg, tenantId, interfaceIds, extraApps);
  const violations = bindingsOutOfRule(world);
  const labels = new Map<string, DeploymentOption>();
  function named(id: string) {
    const deployment = world.deployments.get(id);
    if (!deployment) return null;
    if (!labels.has(id)) labels.set(id, deploymentOption(world, deployment));
    return labels.get(id)!;
  }
  return rows.map((row) => {
    const { route, expected_source, expected_target, source_middleware, target_middleware,
      business_application_id, middleware_application_id, missing_config, ...binding } = row;
    const { environment, source_environment: source, target_environment: target } = row;
    const leg = local?.get(row.interface_leg_id);
    // A malformed historical route still needs its original header diagnostics.
    const described = leg && (leg.source_application_id || leg.target_application_id || leg.from_relay_id || leg.to_relay_id || leg.flow_label);
    const anomalies = checkRoute(described ? {
      ...row, route: leg.leg_type === 'direct' ? 'direct' : 'via_middleware',
      expected_source: leg.source_application_id ?? row.expected_source,
      expected_target: leg.target_application_id ?? row.expected_target,
      source_middleware: row.source_middleware && (!leg.from_relay_id || leg.from_relay_id === row.source_application_id),
      target_middleware: row.target_middleware && (!leg.to_relay_id || leg.to_relay_id === row.target_application_id),
    } : row);
    if (missing_config) anomalies.push('missing_shared_config');
    if (!known(environment) || !known(source) || !known(target)) anomalies.push('unknown_environment');
    const sides = (violations.get(row.id) ?? []).map((entry) => entry.side);
    return {
      ...binding,
      provenance: row.shared_config_id ? 'shared' : 'private',
      configuration_key: row.shared_config_id ? `shared:${row.shared_config_id}` : `private:${row.id}`,
      source_deployment: named(row.source_instance_id),
      target_deployment: named(row.target_instance_id),
      cross_environment: differs(source, target),
      outside_interface_instance_environment: anyTrue([differs(source, environment), differs(target, environment)]),
      out_of_rule: sides.length > 0,
      out_of_rule_sides: sides,
      anomalies,
    };
  });
}

/** Continuity concerns actual deployments. A relay needs no transformation on the same deployment. */
export function continuity(usages: readonly EffectiveBinding[]): InterfacePath['continuity'] {
  if (!usages.length) return 'incomplete';
  if (usages.some((u) => u.anomalies.includes('missing_leg') || !u.source_application_id || !u.target_application_id)) return 'incomplete';
  if (usages.some((u) => u.anomalies.some((code) => code.startsWith('invalid_')))) return 'discontinuous';
  if (usages.some((u) => u.leg_type === 'direct')) return usages.length === 1 ? 'continuous' : 'discontinuous';
  const steps = ['extract', 'transform', 'load'];
  for (let i = 1; i < usages.length; i++) {
    const previous = usages[i - 1];
    const next = usages[i];
    if (previous.order_index === next.order_index || steps.indexOf(previous.leg_type!) >= steps.indexOf(next.leg_type!)
        || previous.target_instance_id !== next.source_instance_id) return 'discontinuous';
  }
  return usages[0].leg_type === 'extract' && usages[usages.length - 1].leg_type === 'load'
    ? 'continuous' : 'incomplete';
}

/** Read the three related projections together for details which need the local legs too. */
export async function readInterfaceUsage(mg: EntityManager, tenantId: string, interfaceIds: string[]) {
  const local = await readEffectiveLegs(mg, tenantId, interfaceIds, true);
  const legs = local.map(({ flow_label, source_application_id, target_application_id, from_relay_id, to_relay_id, sources_confirmed, ...leg }) => leg);
  const bindings = await readEffectiveBindings(mg, tenantId, interfaceIds, new Map(local.map((leg) => [leg.id, leg])));
  const byInterfaceInstance = new Map<string, EffectiveBinding[]>();
  for (const binding of bindings) {
    const parent = binding.interface_instance_id;
    // Keep an unassigned row in bindings without giving it a path by guessing from its environment.
    if (!parent) continue;
    const usages = byInterfaceInstance.get(parent) ?? [];
    usages.push(binding);
    byInterfaceInstance.set(parent, usages);
  }
  const paths: InterfacePath[] = [];
  if (!byInterfaceInstance.size) return { legs, bindings, paths, ...(local.length ? { local } : {}) };
  const companies = await readInterfaceInstanceCompanies(mg, tenantId, interfaceIds);
  const sources = await readBindingSources(mg, tenantId, interfaceIds);
  const byInstance = groupBy(sources, (row) => row.interface_instance_id);
  const { declarations, steps, proofs } = await readDeliveryRoutes(mg, tenantId, interfaceIds);
  const headers = await mg.query<Array<{ id: string; route: string }>>(
    'SELECT id, integration_route_type AS route FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, interfaceIds]);
  const of = <T extends { interface_id: string }>(rows: T[]) => groupBy(rows, (row) => row.interface_id);
  const definitions = of(local), pairs = of(declarations), via = of(steps), all = of(bindings), selected = of(sources);
  const routes = new Map(headers.map(header => [header.id, header]));
  const evidence = of(proofs);
  for (const [id, usages] of byInterfaceInstance) {
    const first = usages[0];
    const used = new Set(usages.flatMap((u) => [u.source_environment, u.target_environment]));
    const scope = companies.get(id);
    const header = routes.get(first.interface_id);
    const route = header && describeDeliveries(header, definitions.get(header.id) ?? [],
      pairs.get(header.id) ?? [], via.get(header.id) ?? [], all.get(header.id) ?? [], selected.get(header.id),
      scopedProofs(evidence.get(header.id) ?? [], header.id, first.environment, usages, id));
    const choices = byInstance.get(id) ?? [];
    const excluded = scope?.excluded_leg_ids ?? [];
    const deliveries = instanceRoutes(route?.deliveries ?? [], excluded);
    // A missing step used only by excluded destinations is not expected here.
    const unusedSteps = new Set(excluded.length ? route?.deliveries.flatMap(d => d.step_leg_ids) : []);
    if (unusedSteps.size) {
      for (const delivery of deliveries) for (const id of delivery.step_leg_ids) unusedSteps.delete(id);
      for (const usage of usages) unusedSteps.delete(usage.interface_leg_id);
    }
    const occurrences = deliveryPaths({
      deliveries, choices,
    }, groupBy(usages.map(pathBinding), (b) => b.interface_leg_id), [], []);
    paths.push({
      id, interface_id: first.interface_id, name: first.interface_instance_name, environment: first.environment,
      lifecycle: first.interface_instance_lifecycle, interface_lifecycle: first.interface_lifecycle,
      usages, usage_count: usages.length,
      covered_legs: new Set(usages.filter((u) => u.leg_type).map((u) => u.interface_leg_id)).size,
      total_legs: (definitions.get(first.interface_id)?.length ?? 0) - excluded.length - unusedSteps.size,
      configuration_count: new Set(usages.map((u) => u.configuration_key)).size,
      used_environments: ENVIRONMENTS.filter((environment) => used.has(environment)),
      cross_environment: anyTrue(usages.map((u) => u.cross_environment)),
      outside_interface_instance_environment: anyTrue(usages.map((u) => u.outside_interface_instance_environment)),
      deliveries, branches: occurrences.branches,
      continuity: route && (excluded.length || !isSinglePath(route.singlePath, usages, choices))
        ? occurrences.continuity : continuity(usages),
      anomalies: [...new Set(usages.flatMap((u) => u.anomalies))],
      ...(scope ?? { effective_company_ids: [], restriction: [], provisional: true, out_of_rule: true }),
    });
  }
  const rank = (environment: string) => {
    const at = ENVIRONMENTS.findIndex((known) => known === environment);
    return at < 0 ? ENVIRONMENTS.length : at;
  };
  paths.sort((a, b) => a.interface_id.localeCompare(b.interface_id) || rank(a.environment) - rank(b.environment)
    || (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  return { legs, bindings, paths, ...(local.length ? { local } : {}) };
}

export async function readInterfacePaths(
  mg: EntityManager, tenantId: string, interfaceIds: string[],
): Promise<InterfacePath[]> {
  return (await readInterfaceUsage(mg, tenantId, interfaceIds)).paths;
}
