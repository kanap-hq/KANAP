import type { EntityManager } from 'typeorm';
import type { DeploymentDesignation } from '../../app-instances/deployment-designation';
import type { ConnectionsService } from '../../connections/services';
import type { ConnectionLinkUsageItem } from '../../connections/services/connections-list.service';
import { readApplicationInterfaces, type ApplicationInterfaceEntry } from '../../interfaces/interface-application-read';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import { ENVIRONMENT_LABELS } from '../ai-code-names';
import { AI_DEPLOYMENT_COMPANIES_WITHHELD, aiDeploymentCardLabel } from '../ai-deployment-read';
import { AI_INTERFACE_DETAIL_CHARS, fitting } from './ai-interface-detail';
import type { AiWithheldField } from './ai-filter.types';

/**
 * The interfaces of an application by real deployment and those of a connection by usage, as Kad and the MCP server
 * read them through the services of the Interfaces tab (`readApplicationInterfaces`) and of
 * the connection's interface links (`listInterfaceLinks`), with the person's reader, never a query of their own.
 * Names and business references only. Each text is cut at `AI_TEXT_MAX` characters as serialized; the rows get what
 * the rest of the answer, measured as the tools render it, leaves under `AI_INTERFACE_DETAIL_CHARS` (`ai-interface-detail.ts`),
 * with a cap in rows, and what does not fit is counted with the way to read it.
 */
export const AI_TEXT_MAX = 100;
export const AI_APPLICATION_INTERFACE_ROWS = 30;
export const AI_CONNECTION_LINKS = 20;
export const AI_CONNECTION_USAGE_ROWS = 25;
export const AI_SHARED_LINK_USAGES = 5;
/** Per row, an estimate of the names the tools add to its codes; the answer itself is measured named. */
const ROW_NAMES = 150;

type Language = 'en' | 'fr' | 'de' | 'es';
/** The answer's size around a section's data, as the tools render it, the names of its codes included. */
export type AiSectionMeasure = (data: Record<string, unknown>) => number;

/** `value` cut so that its serialized form (escapes counted) holds `AI_TEXT_MAX` characters at most, never inside a pair. */
export function aiCutText(value: string | null | undefined): { text: string | null; cut: boolean } {
  const text = value?.trim() || null;
  if (!text || JSON.stringify(text).length - 2 <= AI_TEXT_MAX) return { text, cut: false };
  let used = 1;
  let kept = '';
  for (const character of text) {
    const weight = JSON.stringify(character).length - 2;
    if (used + weight > AI_TEXT_MAX) break;
    used += weight;
    kept += character;
  }
  return { text: `${kept}…`, cut: true };
}
const rank = (environment: string | null | undefined) => {
  const at = ENVIRONMENTS.findIndex((known) => known === environment);
  return at < 0 ? ENVIRONMENTS.length : at;
};

/** A row's texts, the cut ones counted. */
function texts() {
  const state = { cut: 0, take: (value: string | null | undefined) => {
    const { text, cut } = aiCutText(value);
    if (cut) state.cut += 1;
    return text;
  } };
  return state;
}
const budgetOf = (measure: AiSectionMeasure, data: Record<string, unknown>) => Math.max(0, AI_INTERFACE_DETAIL_CHARS - measure(data));
/** The rows kept: the estimate, then fewer while the answer as rendered passes the bound. */
function keptCount(estimate: number, fits: (count: number) => boolean) {
  let count = estimate;
  while (count > 0 && !fits(count)) count -= 1;
  return count;
}
const sizeOf = (rows: unknown[]) => rows.reduce<number>((sum, row) => sum + JSON.stringify(row).length + 1 + ROW_NAMES, 0);

const deploymentLabel = (deployment: DeploymentDesignation, readsCompanies: boolean, language: Language) => aiDeploymentCardLabel({
  ...deployment, companies: readsCompanies ? deployment.companies.map((company) => company.name) : null,
}, ENVIRONMENT_LABELS[language][deployment.environment] ?? deployment.environment, language);

const CUT_SENTENCE = 'A text ending with … is cut at 100 characters; texts_cut counts them.';

export const AI_APPLICATION_INTERFACES_NOTE = 'interface_deployments lists the interfaces that run through each real deployment of the application, '
  + 'grouped by deployment as its Interfaces tab: one row per interface instance and deployment, with the instance (its name, else its '
  + 'attachment), the roles of the application on its usages, and outside_interface_instance_environment true when the deployment is not in '
  + 'the attachment of the instance (a QA instance that uses the Prod deployment). Rows with deployment null are the interfaces none of whose '
  + `usages reaches a deployment of the application. interface_count counts the distinct interfaces. ${CUT_SENTENCE} The rows are bounded `
  + 'by the size of the answer: interface_deployments_not_shown counts the others, and interface_deployments_next says how to read them.';

export const AI_APPLICATION_INTERFACES_WITHHELD: AiWithheldField = {
  field: 'interface_deployments',
  reason: 'The interfaces of an application by deployment are read by an Applications reader whose access is not limited to the applications '
    + 'they take part in, and this person\'s is. Tell them the interfaces of the application are not available to them, '
    + 'and never say the application has no interface.',
};

/** How to read past the cap: what the filters that exist find, the inventory for a middleware. */
function nextSentence(middleware: boolean) {
  return 'The Interfaces tab of the application page lists every row. query_entities on interfaces filtered on source_application or '
    + 'target_application (the application\'s name) or middleware (its APP reference), with used_environment for a deployment\'s environment, '
    + 'finds the interfaces it is the declared source, target or middleware of; an interface that only runs through one of its deployments '
    + 'or uses it as integration tool is not found by these filters. get_entity_detail on an interface gives its instances and bindings.'
    + (middleware ? ' The application is a middleware: query_entities on interface_shared_legs with inventory_of set to its APP reference lists '
      + 'its inventory, its half-interfaces and the private legs that run through it.' : '');
}

/** The roles its usages state, else those the interface declares, as the tab (`rolesOf`). */
function rolesOf(entry: ApplicationInterfaceEntry, applicationId: string): string[] {
  if (entry.roles.length) return entry.roles;
  const declared = (['source', 'middleware', 'target'] as const).filter((role) => (role === 'source' ? entry.source_application_id === applicationId
    : role === 'target' ? entry.target_application_id === applicationId : entry.middleware_application_ids.includes(applicationId)));
  return declared.length ? declared : ['middleware'];
}

/**
 * An application's interfaces by real deployment, read as its Interfaces tab with `view=usages`. A restricted Business
 * Contributor (`restricted`), whom the route refuses, gets the section withheld with the reason, never "none".
 * `measure`: the answer around the section's data.
 */
export async function aiApplicationInterfaces(
  manager: EntityManager, reader: InterfaceUsageReader, applicationId: string,
  options: { restricted: boolean; readsCompanies: boolean; language: Language }, measure: AiSectionMeasure,
): Promise<{ data: Record<string, unknown>; withheld: AiWithheldField[] }> {
  if (options.restricted) return { data: { interface_deployments: null }, withheld: [AI_APPLICATION_INTERFACES_WITHHELD] };
  const { items } = await readApplicationInterfaces(manager, reader.tenantId, reader, applicationId);
  const group = (entry: ApplicationInterfaceEntry) => (!entry.interface_instance_id ? 2 : entry.deployment ? 0 : 1);
  const environmentName = (code: string | null) => (code ? ENVIRONMENT_LABELS[options.language][code] ?? code : null);
  const labelled = items.map((entry) => ({ entry, label: entry.deployment ? deploymentLabel(entry.deployment, options.readsCompanies, options.language) : '' }));
  // By deployment as the tab groups them (environment, label, then the deployment itself when two read alike), then an
  // unknown deployment, then no instance; stable within.
  labelled.sort((a, b) => group(a.entry) - group(b.entry)
    || rank(a.entry.deployment?.environment) - rank(b.entry.deployment?.environment)
    || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    || (a.entry.deployment?.id ?? '').localeCompare(b.entry.deployment?.id ?? ''));
  const rows = labelled.slice(0, AI_APPLICATION_INTERFACE_ROWS).map(({ entry, label }) => {
    const t = texts();
    const row = {
      deployment: entry.interface_instance_id && entry.deployment ? t.take(label) : null,
      deployment_environment: entry.interface_instance_id ? entry.deployment?.environment ?? null : null,
      interface: entry.interface_reference,
      interface_name: t.take(entry.name),
      instance: entry.interface_instance_id ? t.take(entry.interface_instance_name || environmentName(entry.environment)) : null,
      instance_environment: entry.environment,
      roles: rolesOf(entry, applicationId).join(', '),
      ...(entry.counterparts && { counterparts: entry.counterparts.map(c => ({ name: t.take(c.name), routes: c.routes, roles: c.roles, middleware: c.middleware_names.map(name => t.take(name)) })) }),
      ...(entry.usages && { usages: entry.usages.map(u => ({ label: t.take(u.label), status: u.status })) }),
      outside_interface_instance_environment: entry.interface_instance_id && entry.deployment && entry.environment
        ? entry.deployment.environment !== entry.environment : null,
    };
    return { row, cut: t.cut };
  });
  const middleware = items.some((entry) => rolesOf(entry, applicationId).includes('middleware'));
  const data = (shown: typeof rows) => ({
    interface_deployments: shown.map((entry) => entry.row),
    interface_count: new Set(items.map((entry) => entry.id)).size,
    ...(items.length > shown.length
      ? { interface_deployments_not_shown: items.length - shown.length, interface_deployments_next: nextSentence(middleware) } : {}),
    ...(shown.some((entry) => entry.cut) ? { texts_cut: shown.reduce((sum, entry) => sum + entry.cut, 0) } : {}),
    interface_deployments_note: AI_APPLICATION_INTERFACES_NOTE,
  });
  // The rest of the answer, with the counts and sentence of a cut list, leaves the rows their budget.
  const estimate = fitting(rows.map((entry) => entry.row), budgetOf(measure, { ...data([]), texts_cut: rows.length }), ROW_NAMES).length;
  const count = keptCount(estimate, (n) => measure(data(rows.slice(0, n))) <= AI_INTERFACE_DETAIL_CHARS);
  return { data: data(rows.slice(0, count)), withheld: [] };
}

export const AI_CONNECTION_INTERFACES_NOTE = 'interface_links lists the private links of the connection, one usage each: the interface, its instance '
  + '(its name, else its attachment), the leg and both deployments. shared_configuration_links lists the links set on a shared configuration '
  + '(S1, S2...) with its half-interface, its leg and its two deployments, which every usage of that configuration takes; '
  + 'shared_configuration_usages names those usages, each with its configuration. unused is true for a configuration nobody uses. '
  + `The derived counts are those of the connection page. ${CUT_SENTENCE} The links are bounded by the size of the answer: `
  + 'interface_links_not_shown and shared_configuration_links_not_shown count the others, and interface_links_next says how to read them.';

const CONNECTION_NEXT = 'The interfaces section of the connection page lists every link. get_entity_detail on an interface names the network '
  + 'links of each of its bindings (network_links).';

export const AI_CONNECTION_INTERFACES_WITHHELD: AiWithheldField = {
  field: 'interface_links',
  reason: 'The interfaces linked to a connection and their counts are read by an Applications reader whose access is not limited to the '
    + 'applications they take part in, and this person is not one. Tell them the linked interfaces are not available to them, and never say '
    + 'the connection carries no interface or report a count of zero.',
};

type NamedDeployment = DeploymentDesignation & { application_name: string | null };

/**
 * A connection's interface links by usage, read as its page with `view=usages`, with the four derived counts of the
 * connection. Without the right on applications the service withholds them: the section and counts are null, with
 * the reason. Without the right on companies, the deployments are named without them, and that is said.
 */
export async function aiConnectionInterfaceLinks(
  connections: ConnectionsService, manager: EntityManager, reader: InterfaceUsageReader, connectionId: string,
  options: { readsCompanies: boolean; language: Language }, measure: AiSectionMeasure,
): Promise<{ data: Record<string, unknown>; withheld: AiWithheldField[] }> {
  const links = await connections.listInterfaceLinks(connectionId, reader.tenantId, { manager, usageReader: reader });
  if (links.withheld) {
    return { data: { interface_links: null, shared_configuration_links: null, shared_configuration_usages: null }, withheld: [AI_CONNECTION_INTERFACES_WITHHELD] };
  }
  const environmentName = (code: string | null) => (code ? ENVIRONMENT_LABELS[options.language][code] ?? code : null);
  let configurations = 0;
  // One entry per link in the order of the page: a private link's row, or a shared configuration and its first usages.
  const entries = links.items.map((link) => {
    const t = texts();
    const deployment = (value: NamedDeployment | null) => (value
      ? t.take([value.application_name, deploymentLabel(value, options.readsCompanies, options.language)].filter(Boolean).join(' · ')) : null);
    const usage = (u: ConnectionLinkUsageItem) => ({
      interface: u.interface_reference,
      interface_name: t.take(u.interface_name),
      instance: t.take(u.interface_instance_name || environmentName(u.environment)),
      environment: u.environment,
      leg_type: u.leg_type,
      status: u.binding_status,
    });
    if (link.owner === 'binding') {
      const rows = link.usages.map((u) => ({ ...usage(u), source_deployment: deployment(u.source_deployment), target_deployment: deployment(u.target_deployment) }));
      return { shared: false, rows, header: null, usages: [] as unknown[], cut: t.cut };
    }
    const configuration = `S${configurations += 1}`;
    const want = Math.min(link.usages.length, AI_SHARED_LINK_USAGES);
    const header = {
      configuration,
      half_interface: t.take(link.shared_leg_name),
      leg_type: link.shared_leg_type ?? link.usages[0]?.leg_type ?? null,
      source_deployment: deployment(link.source_deployment),
      target_deployment: deployment(link.target_deployment),
      usage_count: link.usage_count,
      unused: link.usage_count === 0,
      ...(link.usage_count > want ? { usages_not_shown: link.usage_count - want } : {}),
    };
    const usages = link.usages.slice(0, want).map((u) => ({ configuration, ...usage(u) }));
    return { shared: true, rows: [] as unknown[], header, usages, cut: t.cut };
  });
  type Entry = (typeof entries)[number];
  const data = (shown: Entry[]) => {
    const notShown = entries.slice(shown.length);
    const privateLeft = notShown.filter((entry) => !entry.shared).length;
    const sharedLeft = notShown.length - privateLeft;
    return {
      interface_links: shown.flatMap((entry) => entry.rows),
      shared_configuration_links: shown.flatMap((entry) => (entry.header ? [entry.header] : [])),
      shared_configuration_usages: shown.flatMap((entry) => entry.usages),
      ...(privateLeft ? { interface_links_not_shown: privateLeft } : {}),
      ...(sharedLeft ? { shared_configuration_links_not_shown: sharedLeft } : {}),
      ...(notShown.length ? { interface_links_next: CONNECTION_NEXT } : {}),
      ...(shown.some((entry) => entry.cut) ? { texts_cut: shown.reduce((sum, entry) => sum + entry.cut, 0) } : {}),
      interface_links_note: AI_CONNECTION_INTERFACES_NOTE,
    };
  };
  // The links in order while they fit the caps and what the rest of the answer leaves.
  let budget = budgetOf(measure, { ...data([]), interface_links_not_shown: entries.length, shared_configuration_links_not_shown: entries.length,
    texts_cut: entries.length });
  let rows = 0;
  const shown: Entry[] = [];
  for (const entry of entries) {
    const count = entry.rows.length + entry.usages.length;
    const size = sizeOf([...entry.rows, ...(entry.header ? [entry.header] : []), ...entry.usages]);
    if (shown.length >= AI_CONNECTION_LINKS || rows + count > AI_CONNECTION_USAGE_ROWS || size > budget) break;
    shown.push(entry);
    rows += count;
    budget -= size;
  }
  const kept = keptCount(shown.length, (n) => measure(data(shown.slice(0, n))) <= AI_INTERFACE_DETAIL_CHARS);
  return {
    data: data(shown.slice(0, kept)),
    withheld: !options.readsCompanies && entries.length ? [AI_DEPLOYMENT_COMPANIES_WITHHELD] : [],
  };
}

/** The four derived counts of the connection page, read with the reader: null when withheld, never 0. */
export function aiConnectionCounts(row: Record<string, any>) {
  if (!('derived_counts_withheld' in row)) return null;
  return {
    derived_interface_count: row.derived_interface_count ?? null,
    derived_interface_instance_count: row.derived_interface_instance_count ?? null,
    derived_usage_count: row.derived_usage_count ?? null,
    derived_link_count: row.derived_link_count ?? null,
  };
}

export const AI_CONNECTION_COUNTS_WITHHELD: AiWithheldField = {
  field: 'derived_interface_count',
  reason: 'The interface counts of a connection (interfaces, instances, usages, links) are read by an Applications reader whose access is not '
    + 'limited to the applications they take part in, and this person is not one. Tell them these counts are not available to them, '
    + 'and never report a connection as carrying no interface.',
};
