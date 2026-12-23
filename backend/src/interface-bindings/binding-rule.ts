import { scopedProofs, type Declaration, type DeliveryStep, type Proof, describeDeliveries, groupBy, readDeliveryRoutes, type LocalLeg } from '../interfaces/interface-deliveries';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { deploymentLabel, deploymentOfCompany, type DeploymentCompany, type DeploymentLabel } from '../app-instances/deployment-label';
import { interfaceBadRequest, lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import { deploymentLabelText } from '../app-instances/deployment-designation';

export { interfaceInstanceCompaniesSql, readInterfaceInstanceCompanies, type InterfaceInstanceCompanies } from './interface-instance-companies';

/**
 * Rule I3, the deployments of an interface's bindings, read by side: the deployment of the source
 * serves at least one of the requested companies (the interface instance's restriction, defaulting
 * to `interface_effective_company_ids`) among those of the source application, a shared deployment
 * serving them all; the same for the target. A side whose application holds none of the interface's
 * companies is not constrained, nor are the deployments of the middleware.
 *
 * The writers of a binding check it when they name its deployments (`assertBindingInRule`); a binding
 * stored before the rule may break it: it is flagged (`out_of_rule`), never changed. The guided
 * removal of a company (`application-company-removal.ts`) computes the rule on the state it would
 * leave (`RuleWorld`, changed in memory) and deletes the bindings it would break.
 */

export type BindingSide = 'source' | 'target';

/** I3 for one end: the companies of its deployment (none: shared), of the interface, of its application. */
export function servesInterface(deploymentCompanyIds: readonly string[], interfaceCompanyIds: readonly string[], applicationCompanyIds: readonly string[]): boolean {
  const relevant = relevantCompanyIds(interfaceCompanyIds, applicationCompanyIds);
  if (relevant.length === 0 || deploymentCompanyIds.length === 0) return true;
  return deploymentCompanyIds.some((id) => relevant.includes(id));
}

/** The interface's companies its application holds: those a deployment of that side must serve one of. */
export function relevantCompanyIds(interfaceCompanyIds: readonly string[], applicationCompanyIds: readonly string[]): string[] {
  const held = new Set(applicationCompanyIds);
  return interfaceCompanyIds.filter((id) => held.has(id));
}

/**
 * The effective companies of an interface, as `interface_effective_company_ids` computes them: its
 * restriction; else the companies common to its applications; else the companies of both.
 */
export function effectiveCompanyIds(restriction: readonly string[], source: readonly string[], target: readonly string[]): string[] {
  if (restriction.length > 0) return Array.from(new Set(restriction));
  const inTarget = new Set(target);
  const common = source.filter((id) => inTarget.has(id));
  return Array.from(new Set(common.length > 0 ? common : [...source, ...target]));
}

export type RuleInterface = {
  id: string;
  reference: string | null;
  name: string;
  source_application_id: string | null;
  target_application_id: string | null;
  restriction: string[];
};

export type RuleDeployment = { id: string; application_id: string; environment: string; name: string | null; companies: DeploymentCompany[] };

export type RuleInterfaceInstance = { id: string; interface_id: string; environment: string; restriction: string[] };

export type RuleBinding = {
  id: string;
  interface_id: string;
  interface_instance_id: string;
  interface_leg_id: string;
  leg_type: string;
  order_index: number;
  environment: string;
  from_role: string;
  to_role: string;
  source_instance_id: string;
  target_instance_id: string;
};

/**
 * What rule I3 reads for a set of interfaces: the interfaces and their restriction, their bindings,
 * the companies of their applications, every deployment of their source and target applications and
 * the deployments their bindings name (the middleware's), each with its companies, and the names of
 * the companies.
 */
export type BusinessEnd = {
  simple: boolean;
  interface_id: string; output_id: string; leg_id: string | null; application_id: string | null; destination: boolean;
};
export type RuleWorld = {
  instanceEnds?: Map<string, BusinessEnd[]>;
  businessEnds?: Map<string, BusinessEnd[]>;
  localEnds?: Map<string, BusinessEnd[]>;
  interfaces: Map<string, RuleInterface>;
  interfaceInstances: Map<string, RuleInterfaceInstance>;
  applicationCompanies: Map<string, string[]>;
  deployments: Map<string, RuleDeployment>;
  bindings: RuleBinding[];
  companyNames: Map<string, string>;
};

type FlowHeader = Pick<RuleInterface, 'id' | 'source_application_id' | 'target_application_id'> & { route: string | null };

/** The business ends of each delivery of an interface: its target and the source of each input that feeds it. */
export function flowEnds(header: FlowHeader, rows: LocalLeg[], declared: Declaration[], steps: DeliveryStep[], pairs: Proof[]) {
  const { deliveries } = describeDeliveries(header, rows, declared, steps, [], [], pairs);
  const legs = new Map(rows.map((leg) => [leg.id, leg]));
  const simple = deliveries.length <= 1 && rows.filter((l) => l.leg_type === 'extract').length <= 1;
  const ends: BusinessEnd[] = [];
  // Keep an incomplete historical header visible with provisional coverage.
  for (const output of deliveries.length ? deliveries : [null]) {
    const output_id = output?.output_leg_id ?? '';
    const base = { interface_id: header.id, output_id, simple };
    ends.push({ ...base, leg_id: output_id, destination: true,
      application_id: legs.get(output_id)?.target_application_id ?? header.target_application_id });
    for (const leg_id of output?.input_leg_ids.length ? output.input_leg_ids : [null]) {
      const source = leg_id ? legs.get(leg_id)?.source_application_id : null;
      ends.push({ ...base, leg_id, destination: false,
        application_id: source ?? (!output || output.route === 'direct' || output.historical ? header.source_application_id : null) });
    }
  }
  return { ends, simple };
}

/** Reads the `RuleWorld` of the interfaces `interfaceIds` (plus the deployments of the applications `extraApplicationIds`), in batches. */
export async function readRuleWorld(mg: EntityManager, tenantId: string, interfaceIds: string[], extraApplicationIds: string[] = []): Promise<RuleWorld> {
  const ids = Array.from(new Set(interfaceIds));
  // The interfaces, their restriction, their instances and theirs, one table at a time: read for each row, a planner with
  // stale statistics scans the restrictions of every workspace for each interface.
  const read = async (sql: string, list: string[]) => (list.length ? mg.query(sql, [tenantId, list]) : []);
  const ofOwner = (rows: Array<{ owner: string; company_id: string }>) => {
    const out = new Map<string, string[]>();
    for (const row of rows) {
      if (!out.has(row.owner)) out.set(row.owner, []);
      out.get(row.owner)!.push(row.company_id);
    }
    return out;
  };
  const headers: Array<Omit<RuleInterface, 'restriction'> & {route: string}> = await read(`SELECT i.id::text AS id, i.interface_reference AS reference, i.name, i.integration_route_type AS route,
      i.source_application_id::text AS source_application_id, i.target_application_id::text AS target_application_id
    FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, ids);
  const found = headers.map(({ route, ...header }) => header);
  const restrictionOf = ofOwner(await read(`SELECT r.interface_id::text AS owner, r.company_id::text AS company_id FROM interface_companies r
    WHERE r.tenant_id = $1 AND r.interface_id = ANY($2::uuid[]) ORDER BY r.company_id`, found.map((row) => row.id)));
  const pathRows: Array<{ id: string; interface_id: string; environment: string }> = await read(`SELECT p.id::text AS id,
      p.interface_id::text AS interface_id, p.environment FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])`,
  found.map((row) => row.id));
  const pathRestrictionOf = ofOwner(await read(`SELECT r.interface_instance_id::text AS owner, r.company_id::text AS company_id
    FROM interface_instance_companies r WHERE r.tenant_id = $1 AND r.interface_instance_id = ANY($2::uuid[]) ORDER BY r.company_id`,
  pathRows.map((row) => row.id)));
  const pathsOf = new Map<string, RuleInterfaceInstance[]>();
  for (const path of pathRows) {
    if (!pathsOf.has(path.interface_id)) pathsOf.set(path.interface_id, []);
    pathsOf.get(path.interface_id)!.push({ id: path.id, environment: path.environment, restriction: pathRestrictionOf.get(path.id) ?? [],
      interface_id: path.interface_id } as RuleInterfaceInstance);
  }
  const interfaces: Array<RuleInterface & { paths: RuleInterfaceInstance[] }> = found.map((row) => ({
    ...row, restriction: restrictionOf.get(row.id) ?? [], paths: pathsOf.get(row.id) ?? [] }));
  // The bindings, then their legs: joined, a planner with stale statistics scans the legs for each binding.
  const usages: Array<Omit<RuleBinding, 'leg_type' | 'order_index' | 'from_role' | 'to_role'> & { attachment_rank: string }> = ids.length === 0
    ? [] : await mg.query(
      `SELECT b.id::text AS id, b.interface_id::text AS interface_id, b.interface_leg_id::text AS interface_leg_id, b.interface_instance_id,
              b.environment, b.source_instance_id::text AS source_instance_id, b.target_instance_id::text AS target_instance_id,
              dense_rank() OVER (ORDER BY b.interface_id, b.environment) AS attachment_rank
         FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`,
      [tenantId, ids]);
  const legRows: LocalLeg[] = await read(`SELECT l.id, l.interface_id, l.leg_type, l.order_index, l.from_role, l.to_role,
    l.source_application_id, l.target_application_id, l.from_relay_id, l.to_relay_id, l.flow_label, l.sources_confirmed
    FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, ids);
  const legs = new Map(legRows.map((leg) => [leg.id, leg]));
  const bindings: RuleBinding[] = usages.flatMap((b) => {
    const leg = legs.get(b.interface_leg_id);
    return leg?.interface_id === b.interface_id ? [{ row: { id: b.id, interface_id: b.interface_id, interface_leg_id: b.interface_leg_id,
      interface_instance_id: b.interface_instance_id, leg_type: leg.leg_type, order_index: leg.order_index, environment: b.environment,
      from_role: leg.from_role, to_role: leg.to_role, source_instance_id: b.source_instance_id, target_instance_id: b.target_instance_id },
    keys: [Number(b.attachment_rank), leg.order_index ?? Number.MAX_SAFE_INTEGER, b.id] as const }] : [];
  }).sort((x, y) => x.keys[0] - y.keys[0] || x.keys[1] - y.keys[1] || (x.keys[2] < y.keys[2] ? -1 : 1)).map(({ row }) => row);
  const instanceEnds = new Map<string, BusinessEnd[]>();
  const businessEnds = new Map<string, BusinessEnd[]>();
  const localEnds = new Map<string, BusinessEnd[]>();
  const routes = await readDeliveryRoutes(mg, tenantId, ids);
  const byInterface = (r: { interface_id: string }) => r.interface_id;
  const byFlow = groupBy(legRows, byInterface);
  const declared = groupBy(routes.declarations, byInterface), steps = groupBy(routes.steps, byInterface);
  const evidence = groupBy(routes.proofs, byInterface);
  const cells = groupBy(bindings, b => b.interface_instance_id);
  for (const header of headers) {
    const id = header.id;
    const rows = byFlow.get(id) ?? [];
    const proofs = evidence.get(id) ?? [];
    const resolve = (pairs: Proof[]) => flowEnds(header, rows, declared.get(id) ?? [], steps.get(id) ?? [], pairs);
    const { ends, simple } = resolve(proofs);
    if (proofs.length) for (const parent of pathsOf.get(id) ?? []) {
      const pairs = scopedProofs(proofs, id, parent.environment, cells.get(parent.id) ?? [], parent.id);
      instanceEnds.set(parent.id, resolve(pairs).ends);
    }
    businessEnds.set(id, ends);
    if (!simple || ends.some((e) => e.application_id !== (e.destination ? header.target_application_id : header.source_application_id))) {
      localEnds.set(id, ends);
    }
  }
  const appIds = Array.from(new Set([
    ...[...businessEnds.values()].flat().map((e) => e.application_id),
    ...interfaces.flatMap((intf) => [intf.source_application_id, intf.target_application_id]),
    ...extraApplicationIds,
  ].filter((id): id is string => !!id)));
  const appInstanceIds = Array.from(new Set(bindings.flatMap((b) => [b.source_instance_id, b.target_instance_id])));
  // Its companies subquery runs once per deployment of the applications involved (a few each), not per interface or usage.
  const deployments: Array<RuleDeployment & { companies: DeploymentCompany[] | null }> = await mg.query(
    `SELECT s.id::text AS id, s.application_id::text AS application_id, s.environment, s.name,
            (SELECT jsonb_agg(jsonb_build_object('id', c.id::text, 'name', c.name) ORDER BY lower(c.name), c.id)
               FROM app_instance_companies l JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
              WHERE l.tenant_id = s.tenant_id AND l.app_instance_id = s.id) AS companies
       FROM app_instances s
      WHERE s.tenant_id = $1
        AND (s.application_id = ANY($2::uuid[])
             OR s.application_id IN (SELECT w.application_id FROM app_instances w WHERE w.tenant_id = $1 AND w.id = ANY($3::uuid[])))
      ORDER BY s.application_id, s.environment, s.id`,
    [tenantId, appIds, appInstanceIds],
  );
  const allApps = Array.from(new Set([...appIds, ...deployments.map((d) => d.application_id)]));
  const held: Array<{ application_id: string; company_id: string }> = await mg.query(
    `SELECT application_id::text AS application_id, company_id::text AS company_id
       FROM application_companies WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])`,
    [tenantId, allApps],
  );
  const applicationCompanies = new Map<string, string[]>(allApps.map((id) => [id, []]));
  for (const row of held) applicationCompanies.get(row.application_id)?.push(row.company_id);
  const companyIds = Array.from(new Set([...held.map((row) => row.company_id), ...interfaces.flatMap((intf) => intf.restriction),
    ...interfaces.flatMap((intf) => intf.paths.flatMap((path) => path.restriction))]));
  const names: Array<{ id: string; name: string }> = await mg.query(
    `SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, companyIds],
  );
  return {
    interfaces: new Map(interfaces.map(({ paths, ...intf }) => [intf.id, intf])),
    interfaceInstances: new Map(interfaces.flatMap((intf) => intf.paths).map((path) => [path.id, path])),
    instanceEnds, businessEnds, localEnds, applicationCompanies,
    deployments: new Map(deployments.map((d) => [d.id, { ...d, companies: d.companies ?? [] }])),
    bindings,
    companyNames: new Map(names.map((row) => [row.id, row.name])),
  };
}

/** A copy of `world` its caller may change (the state a removal would leave). */
export function cloneWorld(world: RuleWorld): RuleWorld {
  return {
    instanceEnds: world.instanceEnds, businessEnds: world.businessEnds, localEnds: world.localEnds,
    interfaces: new Map([...world.interfaces].map(([id, intf]) => [id, { ...intf, restriction: [...intf.restriction] }])),
    interfaceInstances: new Map([...world.interfaceInstances].map(([id, path]) => [id, { ...path, restriction: [...path.restriction] }])),
    applicationCompanies: new Map([...world.applicationCompanies].map(([id, list]) => [id, [...list]])),
    deployments: new Map([...world.deployments].map(([id, d]) => [id, { ...d, companies: [...d.companies] }])),
    bindings: [...world.bindings],
    companyNames: world.companyNames,
  };
}

/** The effective companies of an interface of `world`. */
export function worldInterfaceCompanies(world: RuleWorld, intf: RuleInterface, legId?: string, instanceId?: string): string[] {
  const local = world.instanceEnds?.get(instanceId ?? '') ?? world.localEnds?.get(intf.id);
  if (local && !intf.restriction.length) {
    const outputs = new Set(local.filter((e) => !legId || e.leg_id === legId).map((e) => e.output_id));
    const companies = new Set<string>();
    for (const output of outputs) {
      const sets = local.filter((e) => e.output_id === output).map((e) => world.applicationCompanies.get(e.application_id ?? '') ?? []);
      const common = sets[0].filter((id) => sets.every((set) => set.includes(id)));
      for (const id of common.length ? common : sets.flat()) companies.add(id);
    }
    return [...companies];
  }
  const of = (appId: string | null) => (appId ? world.applicationCompanies.get(appId) ?? [] : []);
  return effectiveCompanyIds(intf.restriction, of(intf.source_application_id), of(intf.target_application_id));
}

/** Keep even an obsolete local restriction. Removing it would silently widen the path. */
function requestedCompanies(world: RuleWorld, intf: RuleInterface, path?: RuleInterfaceInstance): string[] {
  return path?.restriction.length ? path.restriction : worldInterfaceCompanies(world, intf);
}

export type SideBreak = { side: BindingSide; deployment_id: string; application_id: string; companies: string[] };

/**
 * The sides of `binding` that break rule I3 in `world`, each with the interface's companies its
 * deployment should serve one of. A deployment gone from `world` breaks nothing (the binding goes with it).
 * A binding not written yet may have no instance.
 */
export function bindingBreaks(
  world: RuleWorld, binding: Omit<RuleBinding, 'interface_instance_id'> & { interface_instance_id: string | null },
): SideBreak[] {
  const intf = world.interfaces.get(binding.interface_id);
  if (!intf) return [];
  const path = binding.interface_instance_id ? world.interfaceInstances.get(binding.interface_instance_id) : undefined;
  const local = world.instanceEnds?.get(path?.id ?? '') ?? world.localEnds?.get(intf.id);
  const effective = path?.restriction.length ? path.restriction : worldInterfaceCompanies(world, intf, binding.interface_leg_id, path?.id);
  const out: SideBreak[] = [];
  const ends: Array<[string, string]> = [[binding.from_role, binding.source_instance_id], [binding.to_role, binding.target_instance_id]];
  for (const [role, appInstanceId] of ends) {
    if (role !== 'source' && role !== 'target') continue;
    const appId = local ? local.find((e) => e.leg_id === binding.interface_leg_id && e.destination === (role === 'target'))?.application_id
      : role === 'source' ? intf.source_application_id : intf.target_application_id;
    const deployment = world.deployments.get(appInstanceId);
    if (!appId || !deployment) continue;
    const appCompanies = world.applicationCompanies.get(appId) ?? [];
    if (servesInterface(deployment.companies.map((c) => c.id), effective, appCompanies)) continue;
    out.push({ side: role, deployment_id: deployment.id, application_id: appId, companies: relevantCompanyIds(effective, appCompanies) });
  }
  return out;
}

/** A deployment with its id, its application and the pieces of its label among the deployments of its application in `world`. */
export type DeploymentOption = DeploymentLabel & { id: string; application_id: string };

export function deploymentOption(world: RuleWorld, deployment: RuleDeployment): DeploymentOption {
  const siblings = [...world.deployments.values()].filter((other) => other.application_id === deployment.application_id);
  return { id: deployment.id, application_id: deployment.application_id, ...deploymentLabel(deployment, siblings) };
}

const ENVIRONMENT_ORDER = ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'];
const environmentRank = (environment: string) => {
  const at = ENVIRONMENT_ORDER.indexOf(environment);
  return at < 0 ? ENVIRONMENT_ORDER.length : at;
};

export type BindingDeploymentChoices = {
  environment: string;
  source: DeploymentOption[];
  target: DeploymentOption[];
  middleware: DeploymentOption[];
};

export type BindingDeploymentContext = {
  interface_instance_id?: string | null;
  environment: string;
  company_id?: string | null;
  from_role: string;
  to_role: string;
  source_environment?: string;
  target_environment?: string;
};

/** Source and target here are positions on the selected leg, including a middleware position. */
export type ContextualBindingDeploymentChoices = {
  source: DeploymentOption[];
  target: DeploymentOption[];
  suggested_source_deployment_id: string | null;
  suggested_target_deployment_id: string | null;
};

function suggestedDeployment(world: RuleWorld, choices: DeploymentOption[], companyId?: string): string | null {
  const first = choices[0];
  if (!first || choices.some((d) => d.application_id !== first.application_id || d.environment !== first.environment)) return null;
  const applicationCompanyIds = world.applicationCompanies.get(first.application_id) ?? [];
  if (!companyId || !applicationCompanyIds.includes(companyId)) return choices.length === 1 ? first.id : null;
  const best = deploymentOfCompany(choices, { environment: first.environment, companyId, applicationCompanyIds });
  return best.kind === 'one' ? best.deployment.id : null;
}

/**
 * The deployments a binding of the interface may name, by environment and side: those of the source
 * and of the target that keep rule I3, and every deployment of its middleware applications
 * (`middlewareApplicationIds`, not constrained). One entry per environment where one of them has a
 * deployment, production first; each list sorted by label. With a leg context, filter each end
 * independently. Company guides a suggestion within I3, it does not narrow the requested scope.
 */
export function bindingDeploymentChoices(
  world: RuleWorld, intf: RuleInterface, middlewareApplicationIds: string[],
): BindingDeploymentChoices[];
export function bindingDeploymentChoices(
  world: RuleWorld, intf: RuleInterface, middlewareApplicationIds: string[], context: BindingDeploymentContext,
): ContextualBindingDeploymentChoices;
export function bindingDeploymentChoices(
  world: RuleWorld, intf: RuleInterface, middlewareApplicationIds: string[], context?: BindingDeploymentContext,
): BindingDeploymentChoices[] | ContextualBindingDeploymentChoices {
  const path = context?.interface_instance_id != null ? world.interfaceInstances.get(context.interface_instance_id.toLowerCase()) : undefined;
  if (context?.interface_instance_id != null && path?.interface_id !== intf.id) throw new NotFoundException('Interface instance not found');
  if (path && path.environment !== context?.environment) throw new BadRequestException('Interface instance environment mismatch');
  const effective = requestedCompanies(world, intf, path);
  const sideOf = (appId: string | null) => {
    if (!appId) return [];
    const appCompanies = world.applicationCompanies.get(appId) ?? [];
    return [...world.deployments.values()].filter((d) => d.application_id === appId
      && servesInterface(d.companies.map((c) => c.id), effective, appCompanies));
  };
  const middleware = new Set(middlewareApplicationIds);
  const sides = {
    source: sideOf(intf.source_application_id),
    target: sideOf(intf.target_application_id),
    middleware: [...world.deployments.values()].filter((d) => middleware.has(d.application_id)),
  };
  const options = (list: RuleDeployment[], environment: string) => list
    .filter((d) => d.environment === environment || (context && environment === 'all'))
    .map((d) => deploymentOption(world, d))
    .sort((a, b) => environmentRank(a.environment) - environmentRank(b.environment)
      || deploymentLabelText(a).localeCompare(deploymentLabelText(b), undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  if (context) {
    const companyId = context.company_id?.toLowerCase() ?? (effective.length === 1 ? effective[0] : undefined);
    if (context.company_id != null && (!companyId || !effective.includes(companyId) || !world.companyNames.has(companyId))) {
      throw new NotFoundException('Interface company not found');
    }
    const forRole = (role: string, environment = context.environment) => {
      if (role !== 'source' && role !== 'target' && role !== 'middleware') throw new BadRequestException('Invalid binding role');
      return options(sides[role], environment);
    };
    const source = forRole(context.from_role, context.source_environment);
    const target = forRole(context.to_role, context.target_environment);
    return {
      source, target,
      suggested_source_deployment_id: suggestedDeployment(world, source, companyId),
      suggested_target_deployment_id: suggestedDeployment(world, target, companyId),
    };
  }
  const environments = Array.from(new Set([...sides.source, ...sides.target, ...sides.middleware].map((d) => d.environment)))
    .sort((a, b) => environmentRank(a) - environmentRank(b) || a.localeCompare(b));
  return environments.map((environment) => ({
    environment,
    source: options(sides.source, environment),
    target: options(sides.target, environment),
    middleware: options(sides.middleware, environment),
  }));
}

/**
 * Lock both the old and requested ends before reading the binding and applying rule I3. A new binding names
 * its cell by environment and leg: it needs one usage per cell. A stored one is named by its id.
 */
export async function lockBindingWrite(
  mg: EntityManager, tenantId: string, interfaceId: string, bindingId: string | null,
  payload: { source_instance_id?: string; target_instance_id?: string; integration_tool_application_id?: string } = {},
) {
  const found = await lockInterfaceWriteScope(mg, tenantId, [interfaceId], {
    bindingId,
    deploymentIds: [payload.source_instance_id, payload.target_instance_id].filter((id): id is string => !!id),
    applicationIds: [payload.integration_tool_application_id],
  });
  if (!found) throw new NotFoundException('Interface not found');
  return lockInterfaceInstances(mg, tenantId, [interfaceId], { checkDuplicates: true, occurrences: bindingId !== null });
}

/** The instance a binding is written into: an existing one (its stored restriction) or one to create (its proposed restriction). */
export type BindingRulePath = { interface_instance_id: string } | { restriction: readonly string[] };

const PROPOSED_INSTANCE = 'proposed';

/**
 * Rule I3 for a binding written with the deployments `sourceInstanceId` and `targetInstanceId` on the
 * leg `leg` of the interface `interfaceId`, under its locks (`lockBindingWrite`): a side that breaks
 * it is refused (400 `INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE`), naming the deployment (its label's
 * pieces and text) and the interface's companies it serves none of.
 *
 * With `path`, `ends.environment` is the instance's attachment. A non-empty restriction of the instance
 * replaces the interface's companies for I3; it must lie within them (rule I2), else 400
 * `INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE`, even for a restriction stored before.
 */
export async function assertBindingInRule(
  mg: EntityManager,
  tenantId: string,
  interfaceId: string,
  leg: { id: string; leg_type: string; order_index: number; from_role: string; to_role: string },
  ends: { source_instance_id: string; target_instance_id: string; environment: string },
  path?: BindingRulePath,
): Promise<void> {
  const world = await readRuleWorld(mg, tenantId, [interfaceId]);
  const instanceId = path ? pathInRule(world, interfaceId, ends.environment, path) : null;
  const missing = [ends.source_instance_id, ends.target_instance_id].filter((id) => !world.deployments.has(id));
  if (missing.length > 0) {
    // A deployment of an application that is neither the source nor the target (the middleware's).
    const extra = await readRuleWorld(mg, tenantId, [], await applicationsOf(mg, tenantId, missing));
    for (const [id, deployment] of extra.deployments) world.deployments.set(id, deployment);
    // Deleted while the write waited for its locks (a guided removal): refused as an unknown one.
    if (missing.some((id) => !world.deployments.has(id))) throw new BadRequestException('App instance not found');
  }
  const [broken] = bindingBreaks(world, {
    id: '', interface_id: interfaceId, interface_instance_id: instanceId, interface_leg_id: leg.id, leg_type: leg.leg_type, order_index: leg.order_index,
    environment: ends.environment, from_role: leg.from_role, to_role: leg.to_role,
    source_instance_id: ends.source_instance_id, target_instance_id: ends.target_instance_id,
  });
  if (!broken) return;
  const deployment = deploymentOption(world, world.deployments.get(broken.deployment_id)!);
  const companies = broken.companies.map((id) => ({ id, name: world.companyNames.get(id) ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  const label = deploymentLabelText(deployment);
  const names = companies.map((company) => company.name).join(', ');
  throw new BadRequestException({
    code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE',
    message: `The ${broken.side} deployment "${label}" serves none of the companies of this interface (${names}). Choose a deployment that serves one of them.`,
    params: { side: broken.side, deployment: label, companies: names },
    side: broken.side,
    deployment,
    companies,
  });
}

/** Check the instance's restriction against rule I2 and put it in `world`; returns the instance key `bindingBreaks` reads. */
function pathInRule(world: RuleWorld, interfaceId: string, environment: string, path: BindingRulePath): string {
  const intf = world.interfaces.get(interfaceId);
  if (!intf) throw new NotFoundException('Interface not found');
  let instance: RuleInterfaceInstance | undefined;
  if ('interface_instance_id' in path) {
    instance = world.interfaceInstances.get(path.interface_instance_id.toLowerCase());
    if (instance?.interface_id !== interfaceId) throw new NotFoundException('Interface instance not found');
    if (instance.environment !== environment) {
      throw interfaceBadRequest('INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', 'The environment does not match the flow.', { environment });
    }
  } else {
    instance = { id: PROPOSED_INSTANCE, interface_id: interfaceId, environment, restriction: Array.from(new Set(path.restriction)) };
    world.interfaceInstances.set(PROPOSED_INSTANCE, instance);
  }
  const scope = new Set(worldInterfaceCompanies(world, intf));
  if (instance.restriction.some((id) => !scope.has(id))) {
    // No company named: nothing revealed of a company the author may not read.
    throw interfaceBadRequest('INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', 'The companies of this flow must be among the companies of its interface.', {});
  }
  return instance.id;
}

async function applicationsOf(mg: EntityManager, tenantId: string, instanceIds: string[]): Promise<string[]> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT DISTINCT application_id::text AS id FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, instanceIds],
  );
  return rows.map((row) => row.id);
}

/** The bindings of `world` that break rule I3, by id, with their broken sides. */
export function bindingsOutOfRule(world: RuleWorld): Map<string, SideBreak[]> {
  const out = new Map<string, SideBreak[]>();
  for (const binding of world.bindings) {
    const breaks = bindingBreaks(world, binding);
    if (breaks.length > 0) out.set(binding.id, breaks);
  }
  return out;
}
