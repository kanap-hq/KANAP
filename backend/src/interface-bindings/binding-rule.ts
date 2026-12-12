import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { deploymentLabel, type DeploymentCompany, type DeploymentLabel } from '../app-instances/deployment-label';
import { deploymentLabelText } from '../app-instances/deployment-designation';

/**
 * Rule I3, the deployments of an interface's bindings, read by side: the deployment of the source
 * serves at least one of the interface's companies (its effective companies,
 * `interface_effective_company_ids`) among those of the source application, a shared deployment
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

export type RuleBinding = {
  id: string;
  interface_id: string;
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
export type RuleWorld = {
  interfaces: Map<string, RuleInterface>;
  applicationCompanies: Map<string, string[]>;
  deployments: Map<string, RuleDeployment>;
  bindings: RuleBinding[];
  companyNames: Map<string, string>;
};

/** Reads the `RuleWorld` of the interfaces `interfaceIds` (plus the deployments of the applications `extraApplicationIds`), in five statements. */
export async function readRuleWorld(mg: EntityManager, tenantId: string, interfaceIds: string[], extraApplicationIds: string[] = []): Promise<RuleWorld> {
  const ids = Array.from(new Set(interfaceIds));
  const interfaces: RuleInterface[] = ids.length === 0 ? [] : await mg.query(
    `SELECT i.id::text AS id, i.interface_reference AS reference, i.name,
            i.source_application_id::text AS source_application_id, i.target_application_id::text AS target_application_id,
            COALESCE((SELECT array_agg(r.company_id::text ORDER BY r.company_id) FROM interface_companies r
                       WHERE r.tenant_id = i.tenant_id AND r.interface_id = i.id), '{}'::text[]) AS restriction
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`,
    [tenantId, ids],
  );
  const bindings: RuleBinding[] = ids.length === 0 ? [] : await mg.query(
    `SELECT b.id::text AS id, b.interface_id::text AS interface_id, b.interface_leg_id::text AS interface_leg_id,
            l.leg_type, l.order_index, b.environment, l.from_role, l.to_role,
            b.source_instance_id::text AS source_instance_id, b.target_instance_id::text AS target_instance_id
       FROM interface_bindings b
       JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])
      ORDER BY b.interface_id, b.environment, l.order_index, b.id`,
    [tenantId, ids],
  );
  const appIds = Array.from(new Set([
    ...interfaces.flatMap((intf) => [intf.source_application_id, intf.target_application_id]),
    ...extraApplicationIds,
  ].filter((id): id is string => !!id)));
  const instanceIds = Array.from(new Set(bindings.flatMap((b) => [b.source_instance_id, b.target_instance_id])));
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
    [tenantId, appIds, instanceIds],
  );
  const allApps = Array.from(new Set([...appIds, ...deployments.map((d) => d.application_id)]));
  const held: Array<{ application_id: string; company_id: string }> = await mg.query(
    `SELECT application_id::text AS application_id, company_id::text AS company_id
       FROM application_companies WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])`,
    [tenantId, allApps],
  );
  const applicationCompanies = new Map<string, string[]>(allApps.map((id) => [id, []]));
  for (const row of held) applicationCompanies.get(row.application_id)?.push(row.company_id);
  const companyIds = Array.from(new Set([...held.map((row) => row.company_id), ...interfaces.flatMap((intf) => intf.restriction)]));
  const names: Array<{ id: string; name: string }> = await mg.query(
    `SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, companyIds],
  );
  return {
    interfaces: new Map(interfaces.map((intf) => [intf.id, { ...intf, restriction: intf.restriction ?? [] }])),
    applicationCompanies,
    deployments: new Map(deployments.map((d) => [d.id, { ...d, companies: d.companies ?? [] }])),
    bindings,
    companyNames: new Map(names.map((row) => [row.id, row.name])),
  };
}

/** A copy of `world` its caller may change (the state a removal would leave). */
export function cloneWorld(world: RuleWorld): RuleWorld {
  return {
    interfaces: new Map([...world.interfaces].map(([id, intf]) => [id, { ...intf, restriction: [...intf.restriction] }])),
    applicationCompanies: new Map([...world.applicationCompanies].map(([id, list]) => [id, [...list]])),
    deployments: new Map([...world.deployments].map(([id, d]) => [id, { ...d, companies: [...d.companies] }])),
    bindings: [...world.bindings],
    companyNames: world.companyNames,
  };
}

/** The effective companies of an interface of `world`. */
export function worldInterfaceCompanies(world: RuleWorld, intf: RuleInterface): string[] {
  const of = (appId: string | null) => (appId ? world.applicationCompanies.get(appId) ?? [] : []);
  return effectiveCompanyIds(intf.restriction, of(intf.source_application_id), of(intf.target_application_id));
}

export type SideBreak = { side: BindingSide; deployment_id: string; application_id: string; companies: string[] };

/**
 * The sides of `binding` that break rule I3 in `world`, each with the interface's companies its
 * deployment should serve one of. A deployment gone from `world` breaks nothing (the binding goes with it).
 */
export function bindingBreaks(world: RuleWorld, binding: RuleBinding): SideBreak[] {
  const intf = world.interfaces.get(binding.interface_id);
  if (!intf) return [];
  const effective = worldInterfaceCompanies(world, intf);
  const out: SideBreak[] = [];
  const ends: Array<[string, string]> = [[binding.from_role, binding.source_instance_id], [binding.to_role, binding.target_instance_id]];
  for (const [role, instanceId] of ends) {
    if (role !== 'source' && role !== 'target') continue;
    const appId = role === 'source' ? intf.source_application_id : intf.target_application_id;
    const deployment = world.deployments.get(instanceId);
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

/**
 * The deployments a binding of the interface may name, by environment and side: those of the source
 * and of the target that keep rule I3, and every deployment of its middleware applications
 * (`middlewareApplicationIds`, not constrained). One entry per environment where one of them has a
 * deployment, production first; each list sorted by label.
 */
export function bindingDeploymentChoices(world: RuleWorld, intf: RuleInterface, middlewareApplicationIds: string[]): BindingDeploymentChoices[] {
  const effective = worldInterfaceCompanies(world, intf);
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
  const environments = Array.from(new Set([...sides.source, ...sides.target, ...sides.middleware].map((d) => d.environment)))
    .sort((a, b) => environmentRank(a) - environmentRank(b) || a.localeCompare(b));
  const options = (list: RuleDeployment[], environment: string) => list
    .filter((d) => d.environment === environment)
    .map((d) => deploymentOption(world, d))
    .sort((a, b) => deploymentLabelText(a).localeCompare(deploymentLabelText(b), undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  return environments.map((environment) => ({
    environment,
    source: options(sides.source, environment),
    target: options(sides.target, environment),
    middleware: options(sides.middleware, environment),
  }));
}

/**
 * The locks of a binding's write, before rule I3 is read: the interface's source and target
 * applications `FOR KEY SHARE` (a removal of their companies, `FOR UPDATE`, waits or is read), the
 * deployments named `FOR SHARE` in id order (a change of their companies waits or is read), then the
 * interface `FOR SHARE` (a write of its restriction, `FOR UPDATE`, the same). The order of the guided
 * removal's locks: applications, deployments, interfaces.
 */
export async function lockBindingWrite(mg: EntityManager, tenantId: string, intf: { id: string; source_application_id: string | null; target_application_id: string | null }, instanceIds: string[]): Promise<void> {
  const apps = Array.from(new Set([intf.source_application_id, intf.target_application_id].filter((id): id is string => !!id)));
  if (apps.length > 0) await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR KEY SHARE`, [tenantId, apps]);
  await mg.query(`SELECT id FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR SHARE`, [tenantId, Array.from(new Set(instanceIds))]);
  await mg.query(`SELECT id FROM interfaces WHERE tenant_id = $1 AND id = $2 FOR SHARE`, [tenantId, intf.id]);
}

/**
 * Rule I3 for a binding written with the deployments `sourceInstanceId` and `targetInstanceId` on the
 * leg `leg` of the interface `interfaceId`, under its locks (`lockBindingWrite`): a side that breaks
 * it is refused (400 `INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE`), naming the deployment (its label's
 * pieces and text) and the interface's companies it serves none of.
 */
export async function assertBindingInRule(
  mg: EntityManager,
  tenantId: string,
  interfaceId: string,
  leg: { id: string; leg_type: string; order_index: number; from_role: string; to_role: string },
  ends: { source_instance_id: string; target_instance_id: string; environment: string },
): Promise<void> {
  const world = await readRuleWorld(mg, tenantId, [interfaceId]);
  const missing = [ends.source_instance_id, ends.target_instance_id].filter((id) => !world.deployments.has(id));
  if (missing.length > 0) {
    // A deployment of an application that is neither the source nor the target (the middleware's).
    const extra = await readRuleWorld(mg, tenantId, [], await applicationsOf(mg, tenantId, missing));
    for (const [id, deployment] of extra.deployments) world.deployments.set(id, deployment);
    // Deleted while the write waited for its locks (a guided removal): refused as an unknown one.
    if (missing.some((id) => !world.deployments.has(id))) throw new BadRequestException('App instance not found');
  }
  const [broken] = bindingBreaks(world, {
    id: '', interface_id: interfaceId, interface_leg_id: leg.id, leg_type: leg.leg_type, order_index: leg.order_index,
    environment: ends.environment, from_role: leg.from_role, to_role: leg.to_role,
    source_instance_id: ends.source_instance_id, target_instance_id: ends.target_instance_id,
  });
  if (!broken) return;
  const deployment = deploymentOption(world, world.deployments.get(broken.deployment_id)!);
  const companies = broken.companies.map((id) => ({ id, name: world.companyNames.get(id) ?? id }))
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
