import type { EntityManager } from 'typeorm';
import type { DeploymentDesignation } from '../../app-instances/deployment-designation';
import type { ConnectionsService } from '../../connections/services';
import type { ConnectionLinkUsageItem } from '../../connections/services/connections-list.service';
import { readApplicationInterfaces, type ApplicationInterfaceEntry } from '../../interfaces/interface-application-read';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';
import { ENVIRONMENT_LABELS } from '../ai-code-names';
import { aiDeploymentCardLabel } from '../ai-deployment-read';
import type { AiWithheldField } from './ai-filter.types';

/**
 * The interfaces of an application by real deployment and those of a connection by usage, as Kad and the MCP server
 * read them with the target model on: through the services of the Interfaces tab (`readApplicationInterfaces`) and of
 * the connection's interface links (`listInterfaceLinks`), with the person's reader, never a query of their own.
 * Names and business references only; each text cut at `AI_TEXT_MAX` characters and the lists capped, so that the
 * worst case stays far under the MCP server's 64,000 characters, whatever the rest of the detail.
 */
export const AI_TEXT_MAX = 100;
export const AI_APPLICATION_INTERFACE_ROWS = 30;
export const AI_CONNECTION_LINKS = 20;
export const AI_CONNECTION_USAGE_ROWS = 25;
export const AI_SHARED_LINK_USAGES = 5;

type Language = 'en' | 'fr' | 'de' | 'es';
const cut = (text: string | null | undefined) => {
  const value = text?.trim() || null;
  return value && value.length > AI_TEXT_MAX ? { text: `${value.slice(0, AI_TEXT_MAX - 1)}…`, cut: true } : { text: value, cut: false };
};
const rank = (environment: string | null | undefined) => {
  const at = ENVIRONMENTS.findIndex((known) => known === environment);
  return at < 0 ? ENVIRONMENTS.length : at;
};

/** Texts of the answer, counted when cut. */
function texts() {
  let count = 0;
  return {
    get count() { return count; },
    take(value: string | null | undefined) {
      const { text, cut: shortened } = cut(value);
      if (shortened) count += 1;
      return text;
    },
  };
}

const deploymentLabel = (deployment: DeploymentDesignation, readsCompanies: boolean, language: Language) => aiDeploymentCardLabel({
  ...deployment, companies: readsCompanies ? deployment.companies.map((company) => company.name) : null,
}, ENVIRONMENT_LABELS[language][deployment.environment] ?? deployment.environment, language);

const CUT_SENTENCE = 'A text ending with … is cut at 100 characters; texts_cut counts them.';

export const AI_APPLICATION_INTERFACES_NOTE = 'interface_deployments lists the interfaces that run through each real deployment of the application, '
  + 'grouped by deployment as its Interfaces tab: one row per interface instance and deployment, with the instance (its name, else its '
  + 'attachment), the roles of the application on its usages, and outside_interface_instance_environment true when the deployment is not in '
  + 'the attachment of the instance (a QA instance that uses the Prod deployment). Rows with deployment null are the interfaces none of whose '
  + `usages reaches a deployment of the application. interface_count counts the distinct interfaces. ${CUT_SENTENCE}`;

export const AI_APPLICATION_INTERFACES_WITHHELD: AiWithheldField = {
  field: 'interface_deployments',
  reason: 'The interfaces of an application by deployment are read by an Applications reader whose access is not limited to the applications '
    + 'they take part in, and this person\'s is. Tell them the interfaces of the application are not available to them, '
    + 'and never say the application has no interface.',
};

/** How to read past the cap: the filters and families that exist, the half-interfaces for a middleware. */
function nextSentence(middleware: boolean) {
  return 'query_entities on interfaces filtered on source_application or target_application (the application\'s name) or middleware '
    + '(its APP reference), with used_environment for a deployment\'s environment, lists them all; get_entity_detail on an interface gives '
    + 'its instances and bindings.'
    + (middleware ? ' The application is a middleware: query_entities on interface_shared_legs filtered on middleware lists its half-interfaces.' : '');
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
 */
export async function aiApplicationInterfaces(
  manager: EntityManager, reader: InterfaceUsageReader, applicationId: string,
  options: { restricted: boolean; readsCompanies: boolean; language: Language },
): Promise<{ data: Record<string, unknown>; withheld: AiWithheldField[] }> {
  if (options.restricted) return { data: { interface_deployments: null }, withheld: [AI_APPLICATION_INTERFACES_WITHHELD] };
  const { items } = await readApplicationInterfaces(manager, reader.tenantId, reader, applicationId);
  const group = (entry: ApplicationInterfaceEntry) => (!entry.interface_instance_id ? 2 : entry.deployment ? 0 : 1);
  const environmentName = (code: string | null) => (code ? ENVIRONMENT_LABELS[options.language][code] ?? code : null);
  const labelled = items.map((entry) => ({ entry, label: entry.deployment ? deploymentLabel(entry.deployment, options.readsCompanies, options.language) : '' }));
  // By deployment as the tab groups them (environment, then label), then an unknown deployment, then no instance; stable within.
  labelled.sort((a, b) => group(a.entry) - group(b.entry)
    || rank(a.entry.deployment?.environment) - rank(b.entry.deployment?.environment)
    || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  const t = texts();
  const rows = labelled.slice(0, AI_APPLICATION_INTERFACE_ROWS).map(({ entry, label }) => ({
    deployment: entry.interface_instance_id && entry.deployment ? t.take(label) : null,
    deployment_environment: entry.interface_instance_id ? entry.deployment?.environment ?? null : null,
    interface: entry.interface_reference,
    interface_name: t.take(entry.name),
    instance: entry.interface_instance_id ? t.take(entry.interface_instance_name || environmentName(entry.environment)) : null,
    instance_environment: entry.environment,
    roles: rolesOf(entry, applicationId).join(', '),
    outside_interface_instance_environment: entry.interface_instance_id && entry.deployment && entry.environment
      ? entry.deployment.environment !== entry.environment : null,
  }));
  const middleware = items.some((entry) => rolesOf(entry, applicationId).includes('middleware'));
  return {
    data: {
      interface_deployments: rows,
      interface_count: new Set(items.map((entry) => entry.id)).size,
      ...(items.length > rows.length
        ? { interface_deployments_not_shown: items.length - rows.length, interface_deployments_next: nextSentence(middleware) } : {}),
      ...(t.count ? { texts_cut: t.count } : {}),
      interface_deployments_note: AI_APPLICATION_INTERFACES_NOTE,
    },
    withheld: [],
  };
}

export const AI_CONNECTION_INTERFACES_NOTE = 'interface_links lists the private links of the connection, one usage each: the interface, its instance '
  + '(its name, else its attachment), the leg and both deployments. shared_configuration_links lists the links set on a shared configuration '
  + '(S1, S2...), which every usage of that configuration takes; shared_configuration_usages names those usages, each with its configuration. '
  + 'unused is true for a configuration nobody uses: its deployments are then unknown here. The half-interface of a shared configuration is not '
  + 'named by this read: get_entity_detail on one of its interfaces names it (half_interface). The derived counts are those of the connection '
  + `page. ${CUT_SENTENCE}`;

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
 * the reason.
 */
export async function aiConnectionInterfaceLinks(
  connections: ConnectionsService, manager: EntityManager, reader: InterfaceUsageReader, connectionId: string,
  options: { readsCompanies: boolean; language: Language },
): Promise<{ data: Record<string, unknown>; withheld: AiWithheldField[] }> {
  const links = await connections.listInterfaceLinks(connectionId, reader.tenantId, { manager, usageReader: reader });
  if (links.withheld) {
    return { data: { interface_links: null, shared_configuration_links: null, shared_configuration_usages: null }, withheld: [AI_CONNECTION_INTERFACES_WITHHELD] };
  }
  const t = texts();
  const environmentName = (code: string | null) => (code ? ENVIRONMENT_LABELS[options.language][code] ?? code : null);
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
  const privateLinks: unknown[] = [];
  const sharedLinks: unknown[] = [];
  const sharedUsages: unknown[] = [];
  let rows = 0;
  let shown = 0;
  for (const link of links.items) {
    const want = link.owner === 'binding' ? link.usages.length : Math.min(link.usages.length, AI_SHARED_LINK_USAGES);
    if (shown >= AI_CONNECTION_LINKS || rows + want > AI_CONNECTION_USAGE_ROWS) break;
    shown += 1;
    rows += want;
    const [first] = link.usages;
    if (link.owner === 'binding') {
      for (const u of link.usages) {
        privateLinks.push({ ...usage(u), source_deployment: deployment(u.source_deployment), target_deployment: deployment(u.target_deployment) });
      }
      continue;
    }
    const configuration = `S${sharedLinks.length + 1}`;
    sharedLinks.push({
      configuration,
      source_deployment: first ? deployment(first.source_deployment) : null,
      target_deployment: first ? deployment(first.target_deployment) : null,
      leg_type: first?.leg_type ?? null,
      usage_count: link.usage_count,
      unused: link.usage_count === 0,
      ...(link.usage_count > want ? { usages_not_shown: link.usage_count - want } : {}),
    });
    for (const u of link.usages.slice(0, want)) sharedUsages.push({ configuration, ...usage(u) });
  }
  return {
    data: {
      interface_links: privateLinks,
      shared_configuration_links: sharedLinks,
      shared_configuration_usages: sharedUsages,
      ...(links.items.length > shown ? { interface_links_not_shown: links.items.length - shown } : {}),
      ...(t.count ? { texts_cut: t.count } : {}),
      interface_links_note: AI_CONNECTION_INTERFACES_NOTE,
    },
    withheld: [],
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
