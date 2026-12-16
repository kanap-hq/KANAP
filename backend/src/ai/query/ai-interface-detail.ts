import { Features } from '../../config/features';
import type { DeploymentOption } from '../../interface-bindings/binding-rule';
import { normalizeBindingLifecycle } from '../../interface-bindings/interface-bindings.service';
import type { InterfacesService } from '../../interfaces/services';
import { publicLeg, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import type { AiExecutionContextWithManager } from '../ai.types';
import { ENVIRONMENT_LABELS } from '../ai-code-names';
import { AI_DEPLOYMENT_COMPANIES_WITHHELD, aiDeploymentCardLabel } from '../ai-deployment-read';
import type { AiPolicyService } from '../ai-policy.service';
import { readAiScreenLanguage } from '../ai-unread-families';
import { unnamedInstanceText } from '../ai-write-texts';
import { readInterfaceInstanceTitles } from '../mutation/ai-interface-instance-titles';
import type { AiWithheldField } from './ai-filter.types';

/** What an interface's detail gives at most: instances, bindings and network links of a binding by number, all by size. */
export const AI_INTERFACE_DETAIL_INSTANCES = 25;
export const AI_INTERFACE_DETAIL_BINDINGS = 35;
export const AI_INTERFACE_DETAIL_LINKS = 5;
/**
 * The characters of the whole answer: the instances and bindings get what the rest of the detail leaves, as rendered,
 * under the MCP server's 64,000 (`ai-mcp.controller.ts`), which would cut it and lose the counts. Each row counts its
 * code names (`ROW_NAMES`); `measure` gives the rest of the detail named as the tools render it, and `REST_NAMES` the
 * instances' withheld fields, added after.
 */
export const AI_INTERFACE_DETAIL_CHARS = 58_000;
const ROW_NAMES = 100;
const REST_NAMES = 1_500;

export const AI_INTERFACE_DETAIL_NOTE = 'interface_instances lists the instances of the interface as its Environments tab orders and titles them, '
  + 'interface_instance_bindings their bindings, one per leg, each with the title of its instance; the deployments are named as on the tab. '
  + 'A binding\'s environments are those of its deployments: outside_interface_instance_environment is true when a deployment is not in the '
  + 'instance\'s attachment, cross_environment when the binding goes from one environment to another (null: unknown). half_interface names '
  + 'the half-interface its leg uses; shared_configuration is true when it uses that half-interface\'s shared configuration. '
  + 'discontinuous_path is true when the instance\'s bindings do not chain from source to target; covered_legs of total_legs have a binding. '
  + 'restricted_to lists the companies an instance is restricted to (empty: it runs for every company of the interface); '
  + 'companies_provisional means its companies are not settled, and companies_out_of_rule that its bindings break the company rules. '
  + 'unknown_environment is true when an environment is outside the known list (the label then shows it as stored). '
  + 'bindings_without_instance counts older bindings attached to no instance, which the tab does not show. The lists are bounded by the size '
  + 'of the answer: interface_instances_not_shown, interface_instance_bindings_not_shown and each instance\'s bindings_not_shown count what '
  + 'they leave out and are the reference. Say the answer is partial, and point to the Environments tab of the interface page, which shows them all.';

export const AI_INTERFACE_INSTANCE_COMPANIES_WITHHELD: AiWithheldField = {
  field: 'interface_instances.companies',
  reason: 'The companies an interface instance runs for, its restriction and whether they are settled or out of rule are read with the right on '
    + 'companies (Master data, reader level), and this person does not have it. Tell them the companies of the instances are not available to them, '
    + 'and never report an instance as running for no company or as unrestricted.',
};

export const AI_INTERFACE_NETWORK_LINKS_WITHHELD: AiWithheldField = {
  field: 'interface_instance_bindings.network_links',
  reason: 'The network links of a binding (its connections) are read with the right on infrastructure (reader level), and this person does not have it. '
    + 'Tell them the network links are not available to them, and never say the interface has no network link.',
};

/**
 * The reader with which an interface's detail reads its instances: the person's rights as the service checks them
 * (a restricted Business Contributor is refused). Null with the target model off: the detail is today's.
 */
export async function aiInterfaceDetailReader(
  context: AiExecutionContextWithManager, policy: AiPolicyService | undefined,
): Promise<InterfaceUsageReader | null> {
  if (!Features.INTERFACE_TARGET_MODEL) return null;
  if (!policy) throw new Error('AiPolicyService is needed to read the interface instances.');
  return { tenantId: context.tenantId, userId: context.userId, ...(await policy.effectiveAccess(context, context.manager)) };
}

/** Keep the first items whose sizes fit in `budget`; the sizes are those of the compact JSON. */
export function fitting<T>(items: T[], budget: number, extra: number): T[] {
  let used = 0;
  const kept: T[] = [];
  for (const item of items) {
    used += JSON.stringify(item).length + 1 + extra;
    if (used > budget) break;
    kept.push(item);
  }
  return kept;
}

/**
 * An interface's detail read with `usageReader` (`include=instances`), as Kad and the MCP server read it: today's
 * legs, the counters of the list instead of the coverage by attachment, and its instances and bindings by name and
 * business words, never an id, an endpoint or a monitoring address, titled in the person's language. The companies are
 * named to a reader of companies (`readsCompanies`, as the interface's own), the network links to a reader of
 * infrastructure; otherwise null, with the reason in `fields_withheld`. `interfaceCompanies`: the interface's effective
 * companies, which name a restriction as the tab does.
 */
export async function aiInterfaceInstancesDetail(
  context: AiExecutionContextWithManager,
  interfaces: InterfacesService,
  usageReader: InterfaceUsageReader,
  row: any,
  interfaceCompanies: Array<{ id: string; name: string }>,
  readsCompanies: boolean,
  /** The characters of the answer around `detail`, as the tools render it. */
  measure: (detail: Record<string, unknown>) => number,
): Promise<{ detail: Record<string, unknown>; fields_withheld: AiWithheldField[] }> {
  const links = await interfaces.listConnectionLinksForInterface(row.id, context.tenantId, {}, { manager: context.manager, usageReader });
  const titles = await readInterfaceInstanceTitles(context.manager, context.tenantId, [row.id]);
  const language = (await readAiScreenLanguage(context.manager, context.tenantId, context.userId)) ?? 'en';

  const linksOf = new Map<string, string[]>();
  for (const link of links.items) {
    const name = [link.connection.connection_reference, link.connection.name].filter(Boolean).join(' ');
    for (const usage of link.usages) {
      const names = linksOf.get(usage.interface_binding_id) ?? linksOf.set(usage.interface_binding_id, []).get(usage.interface_binding_id)!;
      if (!names.includes(name)) names.push(name);
    }
  }
  const environmentName = (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
  const title = (instance: { id: string; environment: string; name: string | null }) => {
    const unnamed = titles.get(instance.id)?.unnamed;
    return [environmentName(instance.environment), instance.name?.trim() || (unnamed === undefined ? null : unnamedInstanceText(language, unnamed))]
      .filter(Boolean).join(' · ');
  };
  const deployment = (option: DeploymentOption | null) => (option ? aiDeploymentCardLabel({
    ...option, companies: readsCompanies ? option.companies.map((company) => company.name) : null,
  }, environmentName(option.environment), language) : null);
  const companyNames = new Map([...interfaceCompanies, ...(row.instances ?? []).flatMap((instance: any) => instance.effective_companies)]
    .map((company: { id: string; name: string }) => [company.id, company.name]));
  const byName = (a: string, b: string) => a.localeCompare(b);

  const all: any[] = row.instances ?? [];
  const instances = all.slice(0, AI_INTERFACE_DETAIL_INSTANCES).map((instance) => {
    const restricted = (instance.restriction as string[]).filter((id) => companyNames.has(id));
    return {
      label: title(instance),
      environment: instance.environment,
      name: instance.name?.trim() || null,
      lifecycle: instance.lifecycle,
      companies: readsCompanies ? instance.effective_companies.map((company: { name: string }) => company.name).sort(byName) : null,
      restricted_to: readsCompanies ? restricted.map((id) => companyNames.get(id)!).sort(byName) : null,
      ...(readsCompanies && instance.restriction.length > restricted.length
        ? { restricted_to_outside_interface: instance.restriction.length - restricted.length } : {}),
      companies_provisional: readsCompanies ? instance.provisional : null,
      companies_out_of_rule: readsCompanies ? instance.out_of_rule : null,
      used_environments: instance.used_environments.join(', ') || null,
      discontinuous_path: instance.continuity === 'discontinuous',
      covered_legs: instance.covered_legs,
      total_legs: instance.total_legs,
      binding_count: instance.usages.length,
      ...(instance.anomalies.includes('unknown_environment') ? { unknown_environment: true } : {}),
    };
  });
  const owners: number[] = [];
  const bindings = all.slice(0, instances.length).flatMap((instance, owner) => instance.usages.map((usage: any) => {
    owners.push(owner);
    const named = linksOf.get(usage.id) ?? [];
    return {
      instance: title(instance),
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
      network_links: links.withheld ? null : named.slice(0, AI_INTERFACE_DETAIL_LINKS),
      ...(!links.withheld && named.length > AI_INTERFACE_DETAIL_LINKS ? { network_links_not_shown: named.length - AI_INTERFACE_DETAIL_LINKS } : {}),
    };
  })).slice(0, AI_INTERFACE_DETAIL_BINDINGS);
  const bindingTotal = all.reduce((sum, instance) => sum + instance.usages.length, 0);
  const unassigned = (row.unassigned_bindings ?? []).length;
  const { instances: _instances, unassigned_bindings: _unassigned, environment_coverage: _coverage, configuration_count: _configurations, ...rest } = row;
  const detail = (shownInstances: unknown[], shownBindings: unknown[]): Record<string, unknown> => ({
    ...rest,
    ...(Array.isArray(row.legs) ? { legs: row.legs.map(publicLeg) } : {}),
    interface_instances: shownInstances,
    interface_instance_bindings: shownBindings,
    ...(all.length > shownInstances.length ? { interface_instances_not_shown: all.length - shownInstances.length } : {}),
    ...(bindingTotal > shownBindings.length ? { interface_instance_bindings_not_shown: bindingTotal - shownBindings.length } : {}),
    ...(unassigned ? { bindings_without_instance: unassigned } : {}),
    interface_instances_note: AI_INTERFACE_DETAIL_NOTE,
  });
  // What the rest of the answer leaves: a quarter at most for instances, from the start, then the bindings of the kept
  // ones, which come first in their order. Past the budget, the counts alone say what is left out.
  const budget = Math.max(0, AI_INTERFACE_DETAIL_CHARS - measure(detail([], [])) - REST_NAMES);
  const keptInstances = fitting(instances, budget / 4, ROW_NAMES);
  const reachable = all.slice(0, keptInstances.length).reduce((sum, instance) => sum + instance.usages.length, 0);
  const keptBindings = fitting(bindings.slice(0, reachable),
    budget - keptInstances.reduce((sum, instance) => sum + JSON.stringify(instance).length + 1 + ROW_NAMES, 0), ROW_NAMES);
  const shownOf = owners.slice(0, keptBindings.length).reduce((counts, owner) => counts.set(owner, (counts.get(owner) ?? 0) + 1), new Map<number, number>());
  const shown = keptInstances.map((instance, owner) => (instance.binding_count > (shownOf.get(owner) ?? 0)
    ? { ...instance, bindings_not_shown: instance.binding_count - (shownOf.get(owner) ?? 0) } : instance));
  const withheld: AiWithheldField[] = [];
  if (!readsCompanies && all.length) withheld.push(AI_INTERFACE_INSTANCE_COMPANIES_WITHHELD, AI_DEPLOYMENT_COMPANIES_WITHHELD);
  if (links.withheld) withheld.push(AI_INTERFACE_NETWORK_LINKS_WITHHELD);
  return { detail: detail(shown, keptBindings), fields_withheld: withheld };
}
