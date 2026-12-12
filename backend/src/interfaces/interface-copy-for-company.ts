import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { deploymentOfCompany } from '../app-instances/deployment-label';
import { deploymentOption, readRuleWorld, type DeploymentOption, type RuleBinding, type RuleWorld } from '../interface-bindings/binding-rule';
import { assertRestrictionAdds, interfaceBadRequest } from './interface-companies';

/**
 * Duplicating an interface for a company (`POST /interfaces/:id/duplicate` with `company_id`): the
 * copy is restricted to that company, and each binding copied is moved, side by side, onto "the
 * deployment of that company" in the same environment (`deploymentOfCompany`: among the deployments
 * that serve it, the one whose set is the smallest). A side whose application does not hold the
 * company keeps its deployment (rule I3 leaves it free), as do the middleware's ends. A side with
 * several such deployments of the same size (`tie`) or none (`no_deployment`) leaves the binding out
 * of the copy. The preview (`…/duplicate/preview`) and the copy read the same plan.
 */

export type CopyForCompanyBinding = {
  binding_id: string;
  environment: string;
  leg_type: string;
  order_index: number;
  copied: boolean;
  /** Why it is not copied, and the side that stops it. */
  reason: 'tie' | 'no_deployment' | null;
  side: 'source' | 'target' | null;
  /** The deployments the copy names (null on the side that stops it). */
  source: DeploymentOption | null;
  target: DeploymentOption | null;
  /** The deployments of the same size that serve the company, on a tie. */
  candidates: DeploymentOption[];
};

export type CopyForCompanyPlan = { company: { id: string; name: string }; bindings: CopyForCompanyBinding[] };

/**
 * The company asked for, checked: an id (400 `INTERFACE_COMPANY_INVALID`), a company of the workspace
 * (400 `INTERFACE_COMPANY_NOT_FOUND`) of the source or the target (400
 * `INTERFACE_COMPANY_OUTSIDE_APPLICATIONS`, rule I2).
 */
export async function checkCopyCompany(
  mg: EntityManager,
  tenantId: string,
  apps: { source_application_id: string | null; target_application_id: string | null },
  value: unknown,
): Promise<string> {
  const companyId = String(value ?? '').trim().toLowerCase();
  if (!isUuid(companyId)) throw interfaceBadRequest('INTERFACE_COMPANY_INVALID', 'company_id must be a company id.');
  await assertRestrictionAdds(mg, tenantId, apps, [companyId]);
  return companyId;
}

/**
 * The deployments of the interface's source and target applications, `FOR SHARE` in id order, before
 * the plan reads them: a change of their companies waits for the copy, or the copy reads it.
 */
export async function lockCopyDeployments(mg: EntityManager, tenantId: string, apps: Array<string | null>): Promise<void> {
  const ids = apps.filter((id): id is string => !!id);
  if (ids.length === 0) return;
  await mg.query(`SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = ANY($2::uuid[]) ORDER BY id FOR SHARE`, [tenantId, ids]);
}

/** The plan of the bindings of `interfaceId` copied for `companyId` (checked by `checkCopyCompany`). */
export async function planCopyForCompany(mg: EntityManager, tenantId: string, interfaceId: string, companyId: string): Promise<CopyForCompanyPlan> {
  const world = await readRuleWorld(mg, tenantId, [interfaceId]);
  const [company] = await mg.query(`SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = $2`, [tenantId, companyId]);
  return {
    company: { id: company?.id ?? companyId, name: company?.name ?? '' },
    bindings: world.bindings.map((binding) => planBinding(world, binding, companyId)),
  };
}

function planBinding(world: RuleWorld, binding: RuleBinding, companyId: string): CopyForCompanyBinding {
  const intf = world.interfaces.get(binding.interface_id)!;
  const out: CopyForCompanyBinding = {
    binding_id: binding.id, environment: binding.environment, leg_type: binding.leg_type, order_index: binding.order_index,
    copied: true, reason: null, side: null, source: null, target: null, candidates: [],
  };
  const ends: Array<['source' | 'target', string, string]> = [['source', binding.from_role, binding.source_instance_id], ['target', binding.to_role, binding.target_instance_id]];
  for (const [end, role, instanceId] of ends) {
    const kept = world.deployments.get(instanceId);
    let chosen = kept ? deploymentOption(world, kept) : null;
    const appId = role === 'source' ? intf.source_application_id : role === 'target' ? intf.target_application_id : null;
    const appCompanies = appId ? world.applicationCompanies.get(appId) ?? [] : [];
    if (appId && appCompanies.includes(companyId)) {
      const deployments = [...world.deployments.values()].filter((d) => d.application_id === appId);
      const found = deploymentOfCompany(deployments, { environment: binding.environment, companyId, applicationCompanyIds: appCompanies });
      if (found.kind === 'one') {
        chosen = deploymentOption(world, found.deployment);
      } else if (out.copied) {
        out.copied = false;
        out.reason = found.kind === 'tie' ? 'tie' : 'no_deployment';
        out.side = end;
        out.candidates = found.kind === 'tie' ? found.candidates.map((d) => deploymentOption(world, d)) : [];
        chosen = null;
      } else {
        chosen = null;
      }
    }
    out[end] = chosen;
  }
  return out;
}
