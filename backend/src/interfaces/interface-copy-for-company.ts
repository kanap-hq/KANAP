import { businessEnds } from './interface-business';
import type { LocalLeg } from './interface-deliveries';
import { copyChanged } from './interface-copy';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { deploymentOfCompany } from '../app-instances/deployment-label';
import { deploymentOption, readRuleWorld, type DeploymentOption, type RuleBinding, type RuleWorld } from '../interface-bindings/binding-rule';
import { assertRestrictionAdds, effectiveCompanyIdsSql, interfaceBadRequest } from './interface-companies';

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
  /** Its flow. */
  interface_instance_id: string;
  environment: string;
  /** Its leg, which a new instance built from the plan names. */
  interface_leg_id: string;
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
  fingerprint?: string;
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
  value: unknown, localApps?: string[],
): Promise<string> {
  const companyId = String(value ?? '').trim().toLowerCase();
  if (!isUuid(companyId)) throw interfaceBadRequest('INTERFACE_COMPANY_INVALID', 'company_id must be a company id.');
  await assertRestrictionAdds(mg, tenantId, apps, [companyId], localApps);
  return companyId;
}

/**
 * The plan of the bindings of `interfaceId` copied for `companyId` (checked by `checkCopyCompany`).
 * `selection`: the flows to copy (`interface_instance_ids`), all of them when absent; anything but
 * a list of flows of this interface is refused (400 `INTERFACE_INSTANCE_SELECTION_INVALID`).
 */
export async function planCopyForCompany(
  mg: EntityManager, tenantId: string, interfaceId: string, companyId: string, selection?: unknown, legs?: LocalLeg[],
): Promise<CopyForCompanyPlan> {
  const world = await readRuleWorld(mg, tenantId, [interfaceId]);
  const [company] = await mg.query(`SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = $2`, [tenantId, companyId]);
  const flows = await readCopyFlows(mg, tenantId, [interfaceId]);
  const selected = selectedFlows(selection, flows.map((flow) => flow.id));
  const ends = legs && businessEnds(world.interfaces.get(interfaceId)!, legs);
  const bindings = world.bindings.map((binding) => (selected && !selected.has(binding.interface_instance_id)
    ? notSelected(binding) : planBinding(world, binding, companyId, ends)));
  const copied = new Set(bindings.filter((entry) => entry.copied).map((entry) => entry.interface_instance_id));
  return {
    company: { id: company?.id ?? companyId, name: company?.name ?? '' },
    interface_instances: flows.map(({ id, name, environment }) => ({
      id, name, environment, selected: !selected || selected.has(id), copied: copied.has(id),
    })),
    bindings,
  };
}

/** A flow of an interface as a copy reads it: attachment, name and own companies. */
export type CopyFlow = { id: string; interface_id: string; environment: string; name: string | null; company_ids: string[]; lifecycle?: string };

/** The flows of `interfaceIds` with their own companies, by interface, attachment and name. */
export async function readCopyFlows(mg: EntityManager, tenantId: string, interfaceIds: string[]): Promise<CopyFlow[]> {
  return mg.query(
    `SELECT p.id::text AS id, p.interface_id::text AS interface_id, p.environment, p.name, p.lifecycle,
            coalesce(array_agg(c.company_id::text ORDER BY c.company_id) FILTER (WHERE c.company_id IS NOT NULL), '{}') AS company_ids
       FROM interface_instances p
       LEFT JOIN interface_instance_companies c ON c.tenant_id = p.tenant_id AND c.interface_instance_id = p.id
      WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])
      GROUP BY p.id
      ORDER BY p.interface_id, p.environment, lower(p.name) NULLS FIRST, p.id`,
    [tenantId, interfaceIds],
  );
}

/**
 * Writes the flows of copied interfaces (`interface_id`: the copy), with their interface's lifecycle. A
 * flow's own companies stay within the companies of its copied interface (rule I2): it keeps those, and
 * a flow that would keep none is not created, since it would serve more companies. Returns the ids of
 * the flows written: the caller leaves out the bindings of the others.
 */
export async function insertCopiedFlows(mg: EntityManager, tenantId: string, flows: CopyFlow[], exact = false): Promise<Set<string>> {
  const restricted = flows.filter((flow) => flow.company_ids.length > 0);
  const companies = new Map(flows.map((flow) => [flow.id, flow.company_ids]));
  if (restricted.length) {
    const scopes: Array<{ id: string; company_ids: string[] }> = await mg.query(
      `SELECT i.id::text AS id, ${effectiveCompanyIdsSql('i')}::text[] AS company_ids
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`,
      [tenantId, [...new Set(restricted.map((flow) => flow.interface_id))]],
    );
    const scope = new Map(scopes.map((row) => [row.id, new Set(row.company_ids)]));
    for (const flow of restricted) {
      const kept = flow.company_ids.filter((id) => scope.get(flow.interface_id.toLowerCase())?.has(id));
      if (exact && kept.length !== flow.company_ids.length) throw copyChanged();
      if (kept.length) companies.set(flow.id, kept);
      else companies.delete(flow.id);
    }
  }
  const written = flows.filter((flow) => companies.has(flow.id));
  if (!written.length) return new Set();
  await mg.query(
    `INSERT INTO interface_instances (id, tenant_id, interface_id, environment, name, lifecycle)
     SELECT g.id, i.tenant_id, i.id, g.environment, g.name, coalesce(g.lifecycle,i.lifecycle)
       FROM unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[], $6::text[]) AS g(id, interface_id, environment, name, lifecycle)
       JOIN interfaces i ON i.tenant_id = $1 AND i.id = g.interface_id`,
    [tenantId, written.map((flow) => flow.id), written.map((flow) => flow.interface_id),
      written.map((flow) => flow.environment), written.map((flow) => flow.name), written.map(flow => exact ? flow.lifecycle : null)],
  );
  const links = written.flatMap((flow) => companies.get(flow.id)!.map((companyId) => [flow.id, companyId]));
  if (links.length) {
    await mg.query(
      `INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id)
       SELECT $1, l.flow_id, l.company_id FROM unnest($2::uuid[], $3::uuid[]) AS l(flow_id, company_id)`,
      [tenantId, links.map(([flowId]) => flowId), links.map(([, companyId]) => companyId)],
    );
  }
  return new Set(written.map((flow) => flow.id));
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
    interface_leg_id: binding.interface_leg_id, leg_type: binding.leg_type, order_index: binding.order_index,
    copied: true, reason: null, side: null, source: null, target: null, candidates: [],
  };
}

function notSelected(binding: RuleBinding): CopyForCompanyBinding {
  return { ...entryOf(binding), copied: false, reason: 'not_selected' };
}

function planBinding(world: RuleWorld, binding: RuleBinding, companyId: string, local?: ReturnType<typeof businessEnds>): CopyForCompanyBinding {
  const intf = world.interfaces.get(binding.interface_id)!;
  const out = entryOf(binding);
  const ends: Array<['source' | 'target', string, string]> = [['source', binding.from_role, binding.source_instance_id], ['target', binding.to_role, binding.target_instance_id]];
  for (const [end, role, instanceId] of ends) {
    const kept = world.deployments.get(instanceId);
    let chosen = kept ? deploymentOption(world, kept) : null;
    const appId = role === 'source' ? (local ? local.sources.get(binding.interface_leg_id) : intf.source_application_id)
      : role === 'target' ? (local ? local.targets.get(binding.interface_leg_id) : intf.target_application_id) : null;
    if (!kept || (role !== 'middleware' && (!appId || kept.application_id !== appId))) throw copyChanged();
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
