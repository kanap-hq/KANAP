import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { deploymentOfCompany } from '../app-instances/deployment-label';
import { deploymentOption, readRuleWorld, type DeploymentOption, type RuleBinding, type RuleWorld } from '../interface-bindings/binding-rule';
import { assertRestrictionAdds, interfaceBadRequest } from './interface-companies';

/**
 * Duplicating an interface for a company (`POST /interfaces/:id/duplicate` with `company_id`): the
 * copy is restricted to that company, and each binding copied is moved, side by side, onto "the
 * deployment of that company" in the environment of the deployment that side names today
 * (`deploymentOfCompany`: among the deployments that serve it, the one whose set is the smallest). A
 * binding of a QA flow that reads a production source looks for the source in production and the
 * target in QA, never elsewhere. A side whose application does not hold the company keeps its
 * deployment (rule I3 leaves it free), as do the middleware's ends. A side with several such
 * deployments of the same size (`tie`) or none (`no_deployment`) leaves the binding out of the copy.
 * The plan lists every flow of the interface with its outcome: a flow none of whose bindings is
 * copied is not created. `interface_instance_ids` limits the copy to the flows it names. The preview
 * (`…/duplicate/preview`) and the copy read the same plan.
 */

export type CopyForCompanyBinding = {
  binding_id: string;
  /** Its flow (null for a row an earlier writer left without one). */
  interface_instance_id: string | null;
  environment: string;
  leg_type: string;
  order_index: number;
  copied: boolean;
  /** Why it is not copied, and the side that stops it (none when its flow is not selected). */
  reason: 'tie' | 'no_deployment' | 'not_selected' | null;
  side: 'source' | 'target' | null;
  /** The deployments the copy names (null on the side that stops it). */
  source: DeploymentOption | null;
  target: DeploymentOption | null;
  /** The deployments of the same size that serve the company, on a tie. */
  candidates: DeploymentOption[];
};

/** A flow of the source and its outcome: `copied` when at least one of its bindings is. */
export type CopyForCompanyInstance = { id: string; name: string | null; environment: string; selected: boolean; copied: boolean };

export type CopyForCompanyPlan = {
  company: { id: string; name: string };
  interface_instances: CopyForCompanyInstance[];
  bindings: CopyForCompanyBinding[];
};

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
 * The plan of the bindings of `interfaceId` copied for `companyId` (checked by `checkCopyCompany`).
 * `selection`: the flows to copy (`interface_instance_ids`), all of them when absent; anything but
 * a list of flows of this interface is refused (400 `INTERFACE_INSTANCE_SELECTION_INVALID`).
 */
export async function planCopyForCompany(
  mg: EntityManager, tenantId: string, interfaceId: string, companyId: string, selection?: unknown,
): Promise<CopyForCompanyPlan> {
  const world = await readRuleWorld(mg, tenantId, [interfaceId]);
  const [company] = await mg.query(`SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = $2`, [tenantId, companyId]);
  const flows: Array<{ id: string; name: string | null; environment: string }> = await mg.query(
    `SELECT id::text AS id, name, environment FROM interface_instances
      WHERE tenant_id = $1 AND interface_id = $2 ORDER BY environment, lower(name) NULLS FIRST, id`,
    [tenantId, interfaceId],
  );
  const selected = selectedFlows(selection, flows.map((flow) => flow.id));
  const bindings = world.bindings.map((binding) => (selected && !selected.has(binding.interface_instance_id ?? '')
    ? notSelected(binding)
    : planBinding(world, binding, companyId)));
  const copied = new Set(bindings.filter((entry) => entry.copied).map((entry) => entry.interface_instance_id));
  return {
    company: { id: company?.id ?? companyId, name: company?.name ?? '' },
    interface_instances: flows.map((flow) => ({
      ...flow, selected: !selected || selected.has(flow.id), copied: copied.has(flow.id),
    })),
    bindings,
  };
}

function selectedFlows(value: unknown, ids: string[]): Set<string> | null {
  if (value === undefined || value === null) return null;
  const known = new Set(ids);
  const wanted = Array.isArray(value) ? value.map((id) => String(id ?? '').trim().toLowerCase()) : [];
  if (!wanted.length || wanted.some((id) => !known.has(id))) {
    throw interfaceBadRequest('INTERFACE_INSTANCE_SELECTION_INVALID', 'interface_instance_ids must list flows of this interface.',
      { field: 'interface_instance_ids' });
  }
  return new Set(wanted);
}

function entryOf(binding: RuleBinding): CopyForCompanyBinding {
  return {
    binding_id: binding.id, interface_instance_id: binding.interface_instance_id, environment: binding.environment,
    leg_type: binding.leg_type, order_index: binding.order_index,
    copied: true, reason: null, side: null, source: null, target: null, candidates: [],
  };
}

function notSelected(binding: RuleBinding): CopyForCompanyBinding {
  return { ...entryOf(binding), copied: false, reason: 'not_selected' };
}

function planBinding(world: RuleWorld, binding: RuleBinding, companyId: string): CopyForCompanyBinding {
  const intf = world.interfaces.get(binding.interface_id)!;
  const out = entryOf(binding);
  const ends: Array<['source' | 'target', string, string]> = [['source', binding.from_role, binding.source_instance_id], ['target', binding.to_role, binding.target_instance_id]];
  for (const [end, role, instanceId] of ends) {
    const kept = world.deployments.get(instanceId);
    let chosen = kept ? deploymentOption(world, kept) : null;
    const appId = role === 'source' ? intf.source_application_id : role === 'target' ? intf.target_application_id : null;
    const appCompanies = appId ? world.applicationCompanies.get(appId) ?? [] : [];
    if (appId && appCompanies.includes(companyId)) {
      const deployments = [...world.deployments.values()].filter((d) => d.application_id === appId);
      // The environment this side really uses, which a binding across environments does not share with its flow.
      const environment = kept?.environment ?? binding.environment;
      const found = deploymentOfCompany(deployments, { environment, companyId, applicationCompanyIds: appCompanies });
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
