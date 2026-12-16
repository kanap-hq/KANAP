import { Features } from '../../config/features';
import type { DeploymentOption } from '../../interface-bindings/binding-rule';
import { normalizeBindingLifecycle } from '../../interface-bindings/interface-bindings.service';
import type { InterfacesService } from '../../interfaces/services';
import type { AiExecutionContextWithManager } from '../ai.types';
import { AI_DEPLOYMENT_COMPANIES_WITHHELD, aiDeploymentLabel } from '../ai-deployment-read';
import type { AiPolicyService } from '../ai-policy.service';
import { unnamedInstanceText } from '../ai-write-texts';
import { readInterfaceInstanceTitles } from '../mutation/ai-interface-instance-titles';
import type { AiWithheldField } from './ai-filter.types';

/** The instances and bindings an interface's detail gives at most: the rest is counted (`*_not_shown`). */
export const AI_INTERFACE_DETAIL_INSTANCES = 25;
export const AI_INTERFACE_DETAIL_BINDINGS = 75;

export const AI_INTERFACE_DETAIL_NOTE = 'interface_instances lists the instances of the interface as its Environments tab orders them '
  + `(attachment, then name; "No name n" for an unnamed one), at most ${AI_INTERFACE_DETAIL_INSTANCES}; interface_instance_bindings their bindings, `
  + `one per leg, at most ${AI_INTERFACE_DETAIL_BINDINGS}, each with the label of its instance. A binding's environments are those of its deployments: `
  + 'outside_interface_instance_environment is true when a deployment is not in the instance\'s attachment, cross_environment when the binding '
  + 'goes from one environment to another (null: unknown). half_interface names the half-interface (shared leg) its leg uses; '
  + 'shared_configuration is true when it uses that half-interface\'s shared configuration. interface_instances_not_shown and '
  + 'interface_instance_bindings_not_shown count what the limits leave out: say the answer is partial, and point to the Environments tab of the '
  + 'interface page, which shows them all.';

export const AI_INTERFACE_INSTANCE_COMPANIES_WITHHELD: AiWithheldField = {
  field: 'interface_instances.companies',
  reason: 'The companies an interface instance runs for are read with the right on companies (Master data, reader level), and this person does not have it. '
    + 'Tell them the companies of the instances are not available to them, and never report an instance as running for no company.',
};

export const AI_INTERFACE_NETWORK_LINKS_WITHHELD: AiWithheldField = {
  field: 'interface_instance_bindings.network_links',
  reason: 'The network links of a binding (its connections) are read with the right on infrastructure (reader level), and this person does not have it. '
    + 'Tell them the network links are not available to them, and never say the interface has no network link.',
};

/**
 * The instances of an interface and their bindings as Kad and the MCP server read them, with the target model on
 * (null off): read by the service with the person's rights (a restricted Business Contributor is refused), by name
 * and business words only, never an id, an endpoint or a monitoring address. The companies of an instance and of a
 * deployment are named to a reader of companies (`readsCompanies`, as the interface's own), the network links to a
 * reader of infrastructure; otherwise null, with the reason in `fields_withheld`.
 */
export async function aiInterfaceInstancesDetail(
  context: AiExecutionContextWithManager,
  policy: AiPolicyService | undefined,
  interfaces: InterfacesService,
  interfaceId: string,
  readsCompanies: boolean,
): Promise<{ data: Record<string, unknown>; fields_withheld: AiWithheldField[] } | null> {
  if (!Features.INTERFACE_TARGET_MODEL) return null;
  if (!policy) throw new Error('AiPolicyService is needed to read the interface instances.');
  const usageReader = { tenantId: context.tenantId, userId: context.userId, ...(await policy.effectiveAccess(context, context.manager)) };
  const options = { manager: context.manager, usageReader };
  const detail: any = await interfaces.get(interfaceId, { include: 'instances' }, options);
  const links = await interfaces.listConnectionLinksForInterface(interfaceId, context.tenantId, {}, options);
  const titles = await readInterfaceInstanceTitles(context.manager, context.tenantId, [interfaceId]);

  const linksOf = new Map<string, Set<string>>();
  for (const link of links.items) {
    const name = [link.connection.connection_reference, link.connection.name].filter(Boolean).join(' ');
    for (const usage of link.usages) {
      const names = linksOf.get(usage.interface_binding_id) ?? linksOf.set(usage.interface_binding_id, new Set()).get(usage.interface_binding_id)!;
      names.add(name);
    }
  }
  const label = (instance: { id: string; environment: string; name: string | null }) => {
    const title = titles.get(instance.id);
    const unnamed = title?.unnamed === undefined ? null : unnamedInstanceText('en', title.unnamed);
    return [instance.environment, instance.name?.trim() || unnamed].filter(Boolean).join(' · ');
  };
  const deployment = (option: DeploymentOption | null) => (option ? aiDeploymentLabel(option, readsCompanies) : null);

  const all: any[] = detail.instances ?? [];
  const shown = all.slice(0, AI_INTERFACE_DETAIL_INSTANCES);
  const usages = shown.flatMap((instance) => instance.usages.map((usage: any) => ({ instance: label(instance), usage })))
    .slice(0, AI_INTERFACE_DETAIL_BINDINGS);
  const bindingsNotShown = all.reduce((sum, instance) => sum + instance.usages.length, 0) - usages.length;
  const unassigned = (detail.unassigned_bindings ?? []).length;
  const data: Record<string, unknown> = {
    interface_instances: shown.map((instance) => ({
      label: label(instance),
      environment: instance.environment,
      name: instance.name?.trim() || null,
      lifecycle: instance.lifecycle,
      companies: readsCompanies
        ? instance.effective_companies.map((company: { name: string }) => company.name).sort((a: string, b: string) => a.localeCompare(b)) : null,
      restricted_to_companies: readsCompanies ? instance.restriction.length > 0 : null,
      used_environments: instance.used_environments.join(', ') || null,
      binding_count: instance.usages.length,
    })),
    interface_instance_bindings: usages.map(({ instance, usage }) => ({
      instance,
      leg_type: usage.leg_type,
      source_application: usage.source_application_name,
      source_environment: usage.source_environment,
      source_deployment: deployment(usage.source_deployment),
      target_application: usage.target_application_name,
      target_environment: usage.target_environment,
      target_deployment: deployment(usage.target_deployment),
      outside_interface_instance_environment: usage.outside_interface_instance_environment,
      cross_environment: usage.cross_environment,
      half_interface: usage.shared_leg_name ?? null,
      shared_configuration: !!usage.shared_config_id,
      status: usage.status == null ? null : normalizeBindingLifecycle(usage.status),
      network_links: links.withheld ? null : [...(linksOf.get(usage.id) ?? [])],
    })),
    ...(all.length > shown.length ? { interface_instances_not_shown: all.length - shown.length } : {}),
    ...(bindingsNotShown > 0 ? { interface_instance_bindings_not_shown: bindingsNotShown } : {}),
    ...(unassigned ? { bindings_without_instance: unassigned } : {}),
    interface_instances_note: AI_INTERFACE_DETAIL_NOTE,
  };
  const withheld: AiWithheldField[] = [];
  if (!readsCompanies && all.length) withheld.push(AI_INTERFACE_INSTANCE_COMPANIES_WITHHELD, AI_DEPLOYMENT_COMPANIES_WITHHELD);
  if (links.withheld) withheld.push(AI_INTERFACE_NETWORK_LINKS_WITHHELD);
  return { data, fields_withheld: withheld };
}
