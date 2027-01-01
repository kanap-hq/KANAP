import { groupBy } from '../../interfaces/interface-deliveries';
import { bindingPath, bindingType, mappingFields, readFieldReferences } from '../../interfaces/interface-mapping-fields';
import type { InterfaceMappingRule } from '../../interfaces/interface-mapping-rule.entity';
import { messagesFor } from '../../interfaces/interface-messages';
import { readFlow } from '../../interfaces/interface-flow-editor';
import type { DeploymentOption } from '../../interface-bindings/binding-rule';
import { normalizeBindingLifecycle } from '../../interface-bindings/interface-bindings.service';
import type { InterfacesService } from '../../interfaces/services';
import { publicLeg, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import type { AiExecutionContextWithManager } from '../ai.types';
import { aiNamesLanguage, ENVIRONMENT_LABELS, MAPPING_GROUP_LABELS } from '../ai-code-names';
import { AI_DEPLOYMENT_COMPANIES_WITHHELD, aiDeploymentCardLabel } from '../ai-deployment-read';
import type { AiPolicyService } from '../ai-policy.service';
import { readAiScreenLanguage } from '../ai-unread-families';
import { unnamedInstanceText } from '../ai-write-texts';
import { computedLifecycle } from '../../interfaces/interface-exchange';
import { readInterfaceInstanceTitles } from '../mutation/ai-interface-instance-titles';
import type { AiWithheldField } from './ai-filter.types';
import { PROCESS_OF_INTERFACES_WITHHELD } from './registries';
import { readJobMessages } from '../../interface-bindings/interface-job-writes';
import { nameJobs, treatmentAccess } from '../../interface-bindings/interface-treatments';
import type { InterfaceJob } from '../../interfaces/interface-jobs';
import { AI_JOBS_NOTE, aiJob, cutText, filledTexts } from './ai-interface-jobs';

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
/** The codes a job names on top of those of every row, when it has them. */
const JOB_CODES = ['trigger_type', 'integration_pattern', 'data_format', 'authentication_mode'];
const jobNames = (row: Record<string, unknown>) => ROW_NAMES + 50 * JOB_CODES.filter((key) => row[key]).length;
const REST_NAMES = 1_500;
/** The characters a text of a mapping rule keeps, and the fields listed on each side: a rule always fits in an answer. */
const RULE_TEXT = 1_000;
const RULE_FIELDS = 40;

const AI_INTERFACE_MAPPING_NOTE = 'A mapping set is a message. '
  + 'Mapping rules follow attachment environments and require a binding on requires_leg when set. Only active rules with assigned '
  + 'origins establish contributions. Suggested origins are unconfirmed. '
  + 'A text a rule does not carry (condition, business_rule, middleware_rule, remarks, examples, statuses) is empty on the Mapping tab; texts_cut names the texts shortened here. '
  + 'When mapping_rules_not_shown is present, the list is partial: get_entity_detail with mapping_rules_from set to mapping_rules_next reads the following rules. '
  + 'Read them before any answer about every rule. ';

export const AI_INTERFACE_DETAIL_NOTE = 'A binding is one flow set up in one instance: to the person, say flow (flux, Fluss, flujo), never leg, binding or liaison. '
  + 'instances_without_usage counts additional instances with no binding. unassigned_usage_count counts bindings without an instance. interface_instances lists the bound instances with the attachment and the name or sequence number. computed_lifecycle is calculated from local usage statuses as on the Instances tab. lifecycle has the same calculated value, '
  + 'interface_instance_bindings their bindings, including repeated uses of a flow, each with the title of its instance; the deployments are named as on the tab. '
  + 'A binding\'s environments are those of its deployments: outside_interface_instance_environment is true when a deployment is not in the '
  + 'instance\'s attachment, cross_environment when the binding goes from one environment to another (null: unknown). '
  + 'discontinuous_path is true when the instance\'s bindings do not chain from source to target; covered_legs of total_legs have a binding. '
  + AI_JOBS_NOTE
  + 'out_of_scope names explicitly excluded flows. They are outside total_legs and need no binding. '
  + 'companies are those the interface serves: the ones its instances run for, every environment together. companies_in_scope are those it could '
  + 'serve, as the Companies field of its page shows them: a company named there alone is served by no instance yet. '
  + 'restricted_to lists the companies an instance is restricted to (empty: it runs for every company of the scope its deployments serve); '
  + 'companies_provisional means its companies are not settled, and companies_out_of_rule that its bindings break the company rules. '
  + 'unknown_environment is true when an environment is outside the known list (the label then shows it as stored). '
  + 'flow_deliveries shows functional routes across scopes. delivery_paths uses local usage numbers for each instance. A null endpoint is unknown. Each direct has one source. Incomplete inputs are unknown. '
  + 'Report partial flows when flow_deliveries_not_shown is present. '
  + 'message_overrides replaces flow messages per output (empty means none). '
  + AI_INTERFACE_MAPPING_NOTE
  + 'The lists are bounded by the size '
  + 'of the answer: interface_instances_not_shown, interface_jobs_not_shown, interface_instance_bindings_not_shown and each instance\'s bindings_not_shown count what '
  + 'they leave out and are the reference. Say the answer is partial, and point to the Instances tab of the interface page, which shows them all.';

export const AI_INTERFACE_INSTANCE_COMPANIES_WITHHELD: AiWithheldField = {
  field: 'interface_instances.companies',
  reason: 'The companies an interface instance runs for, its restriction and whether they are settled or out of rule are read with the right on '
    + 'companies at reader level, and this person does not have it. Tell them the companies of the instances are not available to them, '
    + 'and never report an instance as running for no company or as unrestricted.',
};

export const AI_INTERFACE_NETWORK_LINKS_WITHHELD: AiWithheldField = {
  field: 'interface_instance_bindings.network_links',
  reason: 'The network links of a binding (its connections) are read with the right on infrastructure (reader level), and this person does not have it. '
    + 'Tell them the network links are not available to them, and never say the interface has no network link.',
};

export const AI_INTERFACE_JOB_SERVER_WITHHELD: AiWithheldField = {
  field: 'interface_jobs.runs_on',
  reason: 'Where runs_on is null, the job runs on a server: servers are read with the right on infrastructure (reader level), and this person does not have it. '
    + 'Tell them the job runs on a server that is not available to them, and never say that where it runs is not recorded.',
};

/**
 * The reader with which an interface's detail reads its instances: the person's rights as the service checks them
 * (a restricted Business Contributor is refused).
 */
export async function aiInterfaceDetailReader(
  context: AiExecutionContextWithManager, policy: AiPolicyService | undefined,
): Promise<InterfaceUsageReader> {
  if (!policy) throw new Error('AiPolicyService is needed to read the interface instances.');
  return { tenantId: context.tenantId, userId: context.userId, ...(await policy.effectiveAccess(context, context.manager)) };
}

/** Keep the first items whose sizes fit in `budget`; the sizes are those of the compact JSON. */
export function fitting<T>(items: T[], budget: number, extra: number | ((item: T) => number)): T[] {
  let used = 0;
  const kept: T[] = [];
  for (const item of items) {
    used += JSON.stringify(item).length + 1 + (typeof extra === 'number' ? extra : extra(item));
    if (used > budget) break;
    kept.push(item);
  }
  return kept;
}

type FunctionalFlow = Awaited<ReturnType<typeof readFlow>>;

function messageNames(graph: FunctionalFlow, output: string, instance: string | null) {
  const selected = new Set(messagesFor(graph.messages.links, output, instance));
  return graph.messages.items.filter(m => selected.has(m.id)).map(m => m.name);
}

function deliveryDetail(graph: FunctionalFlow) {
  const legs = new Map(graph.legs.map(l => [l.id, l]));
  const relay = (id?: string | null) => graph.middleware.find(m => m.id === id)?.name ?? null;
  const describe = (id: string) => {
    const leg = legs.get(id)!;
    return {
      label: leg.flow_label, source: leg.source_name, target: leg.target_name,
      from_middleware: relay(leg.from_relay_id), to_middleware: relay(leg.to_relay_id),
    };
  };
  return graph.deliveries.map(d => ({
    route: d.route, output: describe(d.output_leg_id), messages: messageNames(graph, d.output_leg_id, null),
    inputs: d.input_leg_ids.map(describe), steps: d.step_leg_ids.map(describe),
  }));
}

/**
 * The rules as the Mapping tab shows them, with its application permission, the two starting groups (Head, Item) by
 * the tab's words. Of a field, its path, its type and its leg:
 * the extensions an import may have left on it are not on the screen and stay out.
 */
async function mappingDetail(context: AiExecutionContextWithManager, id: string, legs: FunctionalFlow['legs']) {
  const { manager, tenantId } = context;
  const rules = await manager.query<Array<InterfaceMappingRule & { set_name: string; group_name: string | null }>>(`
    SELECT r.id, r.interface_id, r.title, r.operation_kind, r.lifecycle, r.applies_to_leg_id, r.environment_scope,
           r.source_bindings, r.target_bindings, r.rule_key, r.condition_text, r.business_rule_text, r.middleware_rule_text, r.remarks,
           r.example_input, r.example_output, r.implementation_status, r.test_status, s.name AS set_name, g.title AS group_name
      FROM interface_mapping_rules r
      JOIN interface_mapping_sets s ON s.tenant_id = r.tenant_id AND s.id = r.mapping_set_id
      LEFT JOIN interface_mapping_groups g ON g.tenant_id = r.tenant_id AND g.id = r.group_id
     WHERE r.tenant_id = $1 AND r.interface_id = $2 ORDER BY s.name, g.order_index, r.order_index, r.id`, [tenantId, id]);
  if (!rules.length) return [];
  const refs = groupBy(await readFieldReferences(manager, tenantId, [id]), f => f.rule_id);
  const groupNames = MAPPING_GROUP_LABELS[await aiNamesLanguage(manager, tenantId, context.userId, context.screenLanguage)];
  const groupName = (title: string | null) => {
    const key = title?.trim().toLowerCase() ?? '';
    return Object.hasOwn(groupNames, key) ? groupNames[key] : title;
  };
  const labels = new Map(legs.map(l => [l.id, l.flow_label || l.leg_type]));
  const label = (key?: string | null) => key ? labels.get(key) ?? null : null;
  return rules.map(rule => {
    const { field_legs, origin } = mappingFields(rule, refs.get(rule.id), legs);
    const fields = (side: 'source' | 'target') => {
      const items = rule[`${side}_bindings`];
      return Array.isArray(items) ? items.slice(0, RULE_FIELDS).map((item, index) => {
        const type = cutText(bindingType(item), 60).text;
        return { path: cutText(bindingPath(item)).text, ...(type && { type }), leg: cutText(label(field_legs?.[side][index]), 100).text };
      }) : null;
    };
    const left = (side: 'source' | 'target') => Math.max(0, (rule[`${side}_bindings`]?.length ?? 0) - RULE_FIELDS);
    return { title: cutText(rule.title).text, set: cutText(rule.set_name).text, group: cutText(groupName(rule.group_name)).text, operation: rule.operation_kind,
      lifecycle: rule.lifecycle, attachment_environments: rule.environment_scope, requires_leg: label(rule.applies_to_leg_id),
      field_origin: origin, sources: fields('source'), targets: fields('target'), applied_at: label(field_legs?.place),
      ...(left('source') && { sources_not_shown: left('source') }), ...(left('target') && { targets_not_shown: left('target') }),
      ...filledTexts({
        rule_key: rule.rule_key, condition: rule.condition_text, business_rule: rule.business_rule_text,
        middleware_rule: rule.middleware_rule_text, remarks: rule.remarks, example_input: rule.example_input,
        example_output: rule.example_output, implementation_status: rule.implementation_status, test_status: rule.test_status,
      }, RULE_TEXT) };
  });
}

/** What an answer says of the rules it gives, `from` (the first is 1) on. */
function mappingPage(total: number, from: number, shown: unknown[]) {
  const next = from + shown.length;
  return {
    mapping_rule_count: total, mapping_rules: shown,
    ...(total >= next ? { mapping_rules_not_shown: total - next + 1, mapping_rules_next: next } : {}),
  };
}

/** The mapping rules of an interface from a position on, alone: what the detail of a long mapping leaves out. */
export async function aiInterfaceMappingRules(
  context: AiExecutionContextWithManager, usageReader: InterfaceUsageReader, row: { id: string }, from: number,
  measure: (detail: Record<string, unknown>) => number,
): Promise<{ detail: Record<string, unknown>; partial: boolean }> {
  const graph = await readFlow(context.manager, usageReader, row.id);
  const rules = await mappingDetail(context, row.id, graph.legs);
  const detail = (shown: unknown[]) => ({ ...mappingPage(rules.length, from, shown), mapping_rules_note: AI_INTERFACE_MAPPING_NOTE });
  const shown = fitting(rules.slice(from - 1), AI_INTERFACE_DETAIL_CHARS - measure(detail([])), ROW_NAMES);
  return { detail: detail(shown), partial: rules.length >= from + shown.length };
}

/**
 * An interface's detail read with `usageReader` (`include=instances`), as Kad and the MCP server read it: today's
 * legs, the counters of the list instead of the coverage by attachment, and its instances and bindings by name and
 * business words, never an id, an endpoint or a monitoring address (the note says so), titled in the person's language. The companies are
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
  codes: ReadonlySet<string> = new Set(),
): Promise<{ detail: Record<string, unknown>; fields_withheld: AiWithheldField[] }> {
  const links = await interfaces.listConnectionLinksForInterface(row.id, context.tenantId, {}, { manager: context.manager, usageReader });
  const titles = await readInterfaceInstanceTitles(context.manager, context.tenantId, [row.id]);
  const language = (await readAiScreenLanguage(context.manager, context.tenantId, context.userId)) ?? 'en';

  const linksOf = new Map<string, string[]>();
  for (const link of links.items) {
    const name = [link.connection.connection_reference, link.connection.name].filter(Boolean).join(' ');
    const binding = link.usage.interface_binding_id;
    const names = linksOf.get(binding) ?? linksOf.set(binding, []).get(binding)!;
    if (!names.includes(name)) names.push(name);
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

  const graph = await readFlow(context.manager, usageReader, row.id);
  const all: any[] = row.instances ?? [];
  const legNames = new Map(graph.legs.map(l => [l.id, l.flow_label || l.leg_type]));
  const numberOf = new Map(all.flatMap(p => p.usages.map((u: any, i: number) => [u.id, i + 1] as const)));
  // Each job once, in the order the flows first name it; the flows cite it by its number.
  const used = [...new Map(all.flatMap((instance) => instance.usages.flatMap((usage: { jobs: InterfaceJob[] }) => usage.jobs))
    .map((job: InterfaceJob): [string, InterfaceJob] => [job.id, job])).values()];
  const jobNumber = new Map(used.map((job, i) => [job.id, i + 1]));
  const jobMessages = used.length ? await readJobMessages(context.manager, context.tenantId, [row.id]) : [];
  const jobs = (used.length ? await nameJobs(context.manager, context.tenantId, used, await treatmentAccess(context.manager, usageReader, false)) : [])
    .map((job): Record<string, unknown> => ({ number: jobNumber.get(job.id), ...aiJob(job, row.id, jobMessages.filter((link) => link.job_id === job.id).map((link) => link.name), environmentName) }));
  const instances = all.slice(0, AI_INTERFACE_DETAIL_INSTANCES).map((instance) => {
    const lifecycle = instance.computed_lifecycle === undefined
      ? computedLifecycle(instance.usages.map((usage: any) => usage.status), codes) : instance.computed_lifecycle;
    const restricted = (instance.restriction as string[]).filter((id) => companyNames.has(id));
    return {
      label: title(instance),
      ...(graph.messages.links.some(l => l.interface_instance_id === instance.id) && {
        message_overrides: graph.deliveries.flatMap(d => graph.messages.links.some(l =>
          l.interface_instance_id === instance.id && l.output_leg_id === d.output_leg_id) ? [{
            output: legNames.get(d.output_leg_id), messages: messageNames(graph, d.output_leg_id, instance.id),
          }] : []),
      }),
      environment: instance.environment,
      name: instance.name?.trim() || null,
      lifecycle, computed_lifecycle: lifecycle,
      ...(instance.branches && { delivery_paths: instance.branches.map((b: any) => ({
        input: legNames.get(b.input_leg_id) ?? null, output: legNames.get(b.output_leg_id) ?? null,
        input_usage: numberOf.get(b.input_binding_id) ?? null, output_usage: numberOf.get(b.output_binding_id) ?? null,
        steps: b.step_binding_ids.map((id: string) => numberOf.get(id) ?? null), continuity: b.continuity,
      })) }),
      companies: readsCompanies ? instance.effective_companies.map((company: { name: string }) => company.name).sort(byName) : null,
      restricted_to: readsCompanies ? restricted.map((id) => companyNames.get(id)!).sort(byName) : null,
      ...(readsCompanies && instance.restriction.length > restricted.length
        ? { restricted_to_outside_interface: instance.restriction.length - restricted.length } : {}),
      companies_provisional: readsCompanies ? instance.provisional : null,
      companies_out_of_rule: readsCompanies ? instance.out_of_rule : null,
      used_environments: instance.used_environments.join(', ') || null,
      discontinuous_path: instance.continuity === 'discontinuous',
      ...(instance.excluded_leg_ids?.length && {
        out_of_scope: graph.legs.filter(l => instance.excluded_leg_ids.includes(l.id))
          .map(l => ({ role: l.leg_type, label: l.flow_label, source: l.source_name, destination: l.target_name })),
      }),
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
      usage_number: numberOf.get(usage.id), leg: legNames.get(usage.interface_leg_id) ?? null,
      leg_type: usage.leg_type,
      source_application: usage.source_application_name,
      source_environment: usage.source_environment,
      source_deployment: deployment(usage.source_deployment),
      target_application: usage.target_application_name,
      target_environment: usage.target_environment,
      target_deployment: deployment(usage.target_deployment),
      outside_interface_instance_environment: usage.outside_interface_instance_environment,
      cross_environment: usage.cross_environment,
      status: usage.status == null ? null : normalizeBindingLifecycle(usage.status),
      ...(usage.jobs.length && { jobs: usage.jobs.map((job: InterfaceJob) => `${jobNumber.get(job.id)}. ${cutText(job.name).text}`) }),
      network_links: links.withheld ? null : named.slice(0, AI_INTERFACE_DETAIL_LINKS),
      ...(!links.withheld && named.length > AI_INTERFACE_DETAIL_LINKS ? { network_links_not_shown: named.length - AI_INTERFACE_DETAIL_LINKS } : {}),
    };
  })).slice(0, AI_INTERFACE_DETAIL_BINDINGS);
  const bindingTotal = all.reduce((sum, instance) => sum + instance.usages.length, 0);
  const { instances: _instances, environment_coverage: _coverage, ...rest } = row;
  const routes = deliveryDetail(graph);
  let shownRoutes: typeof routes = [];
  const mappings = await mappingDetail(context, row.id, graph.legs);
  let shownRules: typeof mappings = [];
  let shownJobs: typeof jobs = [];
  const detail = (shownInstances: unknown[], shownBindings: unknown[]): Record<string, unknown> => ({
    ...rest,
    ...(Array.isArray(row.legs) ? { legs: row.legs.map(publicLeg) } : {}),
    flow_deliveries: shownRoutes,
    ...(routes.length > shownRoutes.length ? { flow_deliveries_not_shown: routes.length - shownRoutes.length } : {}),
    ...mappingPage(mappings.length, 1, shownRules),
    interface_instances: shownInstances,
    interface_jobs: shownJobs,
    ...(jobs.length > shownJobs.length ? { interface_jobs_not_shown: jobs.length - shownJobs.length } : {}),
    interface_instance_bindings: shownBindings,
    ...(all.length > shownInstances.length ? { interface_instances_not_shown: all.length - shownInstances.length } : {}),
    ...(bindingTotal > shownBindings.length ? { interface_instance_bindings_not_shown: bindingTotal - shownBindings.length } : {}),
    interface_instances_note: AI_INTERFACE_DETAIL_NOTE,
  });
  // What the rest of the answer leaves: a quarter at most for instances, from the start, then the bindings of the kept
  // ones, which come first in their order. Past the budget, the counts alone say what is left out.
  shownRoutes = fitting(routes, Math.max(0, AI_INTERFACE_DETAIL_CHARS - measure(detail([], [])) - REST_NAMES) / 5, ROW_NAMES);
  shownRules = fitting(mappings, Math.max(0, AI_INTERFACE_DETAIL_CHARS - measure(detail([], [])) - REST_NAMES) / 4, ROW_NAMES);
  shownJobs = fitting(jobs, Math.max(0, AI_INTERFACE_DETAIL_CHARS - measure(detail([], [])) - REST_NAMES) / 3, jobNames);
  const budget = Math.max(0, AI_INTERFACE_DETAIL_CHARS - measure(detail([], [])) - REST_NAMES);
  const keptInstances = fitting(instances, budget / 4, ROW_NAMES);
  const reachable = all.slice(0, keptInstances.length).reduce((sum, instance) => sum + instance.usages.length, 0);
  const keptBindings = fitting(bindings.slice(0, reachable),
    budget - keptInstances.reduce((sum, instance) => sum + JSON.stringify(instance).length + 1 + ROW_NAMES, 0), ROW_NAMES);
  const shownOf = owners.slice(0, keptBindings.length).reduce((counts, owner) => counts.set(owner, (counts.get(owner) ?? 0) + 1), new Map<number, number>());
  const shown = keptInstances.map((instance, owner) => (instance.binding_count > (shownOf.get(owner) ?? 0)
    ? { ...instance, bindings_not_shown: instance.binding_count - (shownOf.get(owner) ?? 0) } : instance));
  const withheld: AiWithheldField[] = [];
  if (row.business_process_hidden) withheld.push({ field: 'business_process', reason: PROCESS_OF_INTERFACES_WITHHELD });
  if (!readsCompanies && all.length) withheld.push(AI_INTERFACE_INSTANCE_COMPANIES_WITHHELD, AI_DEPLOYMENT_COMPANIES_WITHHELD);
  if (links.withheld) withheld.push(AI_INTERFACE_NETWORK_LINKS_WITHHELD);
  if (shownJobs.some((job) => job.runs_on === null)) withheld.push(AI_INTERFACE_JOB_SERVER_WITHHELD);
  return { detail: detail(shown, keptBindings), fields_withheld: withheld };
}
