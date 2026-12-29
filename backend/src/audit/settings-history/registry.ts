import { AI_INSTALLATION_DOMAIN } from '../../installation/ai-installation-settings.domain';
import { EMAIL_INSTALLATION_DOMAIN } from '../../installation/email-installation-settings.domain';
import { ENTRA_INSTALLATION_DOMAIN } from '../../installation/entra-installation-settings.domain';
import { FEEDS_INSTALLATION_DOMAIN } from '../../installation/feeds-installation-settings.domain';
import type { InstallationDomain } from '../../installation/installation-settings';
import { SECURITY_INSTALLATION_DOMAIN } from '../../installation/security-installation-settings.domain';

/**
 * The history of a settings page: for each page of the settings page registry
 * (`frontend/src/settings/pages`, mirrored in `ai/ai-settings-pages.mirror.json`), the audit rows
 * that are changes of its settings, or the reason the page has no history.
 *
 * A source is one audit label with:
 * - `keys`: the allow-list of the payload's top-level keys the page shows. A row whose payload holds
 *   none of them is not a row of the page (the `tenants` label carries the settings of several
 *   pages), and a key absent here never leaves the server;
 * - `where`: a value of the payload the row must hold (a freeze of the budget, a PRTG connection),
 *   when a label serves several pages with the same keys;
 * - `card`: a setting key of the page whose card rule (`cards` of the page registry) also limits who
 *   reads the source (the GLPI and PRTG cards of the integrations page); with several, any of them
 *   opens it (the switch of the GLPI inventory concerns whoever runs the servers too);
 * - `installation`: a setting of the installation held on this organisation page, read on site by
 *   the installation operator only (`installationSettingKeys` of the page registry);
 * - `managed`: the kind of the row's record (a library) whose settings the screen shows only to
 *   whoever manages it, though the page opens to every reader of the module: a row of a record the
 *   reader does not manage, a deleted one included, is left out;
 * - `computed`: keys the server derives (the included model of the AI page). They show in an entry,
 *   and are never the reason a creation or a deletion is an entry of the page;
 * - `names`: for a page that holds a list (profiles, teams, rate sets), the keys among `keys` that
 *   name its row. An update shows them first, unchanged, so it says which row it changed;
 * - `requires`: a key the row must hold with a value, when one label serves two scopes (a daily
 *   rate: a contract type's, on the contract types page; a person's, on the contributor's page).
 *
 * A source whose label is closed by a right (`right-closed-labels.ts`: the daily rates) is read
 * only by whoever holds that right, whoever opens the page.
 *
 * Under a label several pages share (`SHARED_SETTINGS_LABELS`), a new row holds the values of all of
 * them: a creation or a deletion is an entry of a page only when it holds a value of the page, one
 * of its keys outside `computed` that is not empty (null, false, '', [], {}). A label of one page
 * keeps every creation and deletion.
 *
 * Who reads the history is who opens the page: the page's `open` rule, read from the mirror,
 * never written again here. `__tests__/settings-history-inventory.spec.ts` holds every page of the
 * mirror to a line here.
 */

export type SettingsHistorySource = {
  label: string;
  keys: readonly string[];
  where?: { key: string; values: readonly string[] };
  card?: string | readonly string[];
  installation?: true;
  managed?: 'document_library';
  computed?: readonly string[];
  names?: readonly string[];
  requires?: string;
};

export type SettingsHistoryPage =
  | { page: string; sources: readonly SettingsHistorySource[] }
  | { page: string; reason: string };

/** The keys an installation domain writes to its audit rows: its settings, a secret as its presence and its replacement. */
function installationKeys(domain: InstallationDomain): string[] {
  return domain.settings.flatMap((setting) => (setting.type === 'secret'
    ? [setting.auditKey, `${setting.auditKey.replace(/_set$/, '')}_replaced`]
    : [setting.key]));
}

const installation = (domain: InstallationDomain, extra: Partial<SettingsHistorySource> = {}): SettingsHistorySource => ({
  label: domain.table,
  keys: installationKeys(domain),
  ...extra,
});

/** The fields of a list's rows (a skill, a team): what the list screen edits. */
const LIST_ROW = ['name', 'description', 'is_active', 'display_order'] as const;
/** A row of a list is named by its name. */
const NAME = ['name'] as const;

const FREEZE = ['budget_year', 'scope', 'column', 'is_frozen'] as const;
/** A freeze: its year, its scope and its column. */
const FREEZE_NAMES = ['budget_year', 'scope', 'column'] as const;

const IT_LANDSCAPE_LISTS = [
  'applicationCategories', 'dataClasses', 'networkSegments', 'entities', 'serverKinds', 'serverProviders',
  'serverRoles', 'hostingTypes', 'lifecycleStates', 'interfaceProtocols', 'interfaceTypes', 'interfaceDataCategories',
  'interfaceTriggerTypes', 'interfacePatterns', 'interfaceFormats', 'interfaceAuthModes', 'connectionTypes',
  'subnets', 'domains', 'ipAddressTypes', 'accessMethods', 'pathHopFunctions', 'incidentCategories',
  'technologyFamilies', 'adminZones', 'businessCriticalityLevels', 'cyberCriticalityLevels', 'recoveryWaves',
] as const;

const NETBOX_MAPPINGS = [
  'role_map', 'site_map', 'os_map', 'cluster_map', 'cluster_names',
  'declined_roles', 'declined_sites', 'declined_operating_systems', 'declined_clusters',
] as const;
const CONNECTION = ['enabled', 'environment', 'base_url', 'server_timezone', 'request_timeout_seconds', 'credential', 'secret_replaced', 'insecure_tls', 'auto_sync', 'default_environment'] as const;
const GLPI_INVENTORY = ['glpi_inventory_enabled', 'glpi_inventory_auto_sync'] as const;
const GLPI = ['glpi_enabled', 'glpi_url', 'has_glpi_user_token', 'has_glpi_app_token', 'glpi_user_token_replaced', 'glpi_app_token_replaced'] as const;
const BILLING = [
  'billing_customer_info', 'billing_invoice_info', 'billing_email', 'billing_company_name', 'billing_phone',
  'billing_tax_id', 'billing_address', 'terms_acceptance',
] as const;

const reason = (page: string, why: string): SettingsHistoryPage => ({ page, reason: why });

const PERSON = 'A setting of the person (My account), not of the organisation.';
const OPERATION = 'An operation: each record it changes has its own history and its audit entry.';
const RECORDS = 'Each record of the list has its own history.';
const READ_ONLY = 'Read only: no setting.';

export const SETTINGS_HISTORY: readonly SettingsHistoryPage[] = [
  reason('account.profile', PERSON),
  reason('account.security', PERSON),
  reason('account.notifications', PERSON),
  reason('account.appearance', PERSON),
  reason('account.connected-apps', PERSON),
  reason('home.personalize', PERSON),
  reason('budget.settings-home', 'The home of the budget settings: no setting of its own.'),
  { page: 'budget.currency', sources: [
    { label: 'tenants', keys: ['reportingCurrency', 'defaultSpendCurrency', 'allowedCurrencies'] },
    { label: 'currency_rate_sets', keys: ['fiscal_year', 'currency', 'rate', 'source'], names: ['fiscal_year', 'currency'] },
  ] },
  { page: 'budget.columns', sources: [{ label: 'tenants', keys: ['labels', 'enabled', 'group_spread', 'default_column', 'project_column'] }] },
  { page: 'budget.allocation-default', sources: [{ label: 'allocation_rules', keys: ['fiscal_year', 'mode', 'method', 'company_ids', 'status'], names: ['fiscal_year'] }] },
  { page: 'budget.freeze', sources: [
    { label: 'freeze_states', keys: FREEZE, where: { key: 'scope', values: ['opex', 'capex'] }, names: FREEZE_NAMES },
  ] },
  reason('budget.copy-budget', OPERATION),
  reason('budget.column-reset', OPERATION),
  { page: 'budget.master-data-freeze', sources: [
    { label: 'freeze_states', keys: FREEZE, where: { key: 'scope', values: ['companies', 'departments'] }, names: FREEZE_NAMES },
  ] },
  reason('budget.metrics-copy', OPERATION),
  { page: 'contracts.decision-window', sources: [{ label: 'tenants', keys: ['contracts'] }] },
  { page: 'it.settings-lists', sources: [{ label: 'tenants', keys: IT_LANDSCAPE_LISTS }] },
  { page: 'it.settings-vulnerabilities', sources: [{ label: 'tenants', keys: ['vulnerabilities'] }] },
  { page: 'it.settings-netbox', sources: [{ label: 'ai_adapter_configs', keys: NETBOX_MAPPINGS }] },
  { page: 'it.settings-glpi', sources: [{ label: 'ai_adapter_configs', keys: ['glpi_site_map'] }] },
  { page: 'portfolio.settings-criteria', sources: [{ label: 'portfolio_criteria', keys: ['name', 'enabled', 'inverted', 'weight', 'display_order', 'values'], names: NAME }] },
  { page: 'portfolio.settings-skills', sources: [{ label: 'portfolio_skills', keys: ['category', 'name', 'enabled', 'display_order'], names: ['category', 'name'] }] },
  { page: 'portfolio.settings-phase-templates', sources: [{ label: 'portfolio_phase_templates', keys: ['name', 'sequence', 'items'], names: NAME }] },
  { page: 'portfolio.settings-classification', sources: [
    { label: 'portfolio_sources', keys: LIST_ROW, names: NAME },
    { label: 'portfolio_categories', keys: LIST_ROW, names: NAME },
    { label: 'portfolio_streams', keys: LIST_ROW, names: NAME },
    { label: 'portfolio_task_types', keys: ['code', ...LIST_ROW], names: NAME },
  ] },
  { page: 'portfolio.settings-teams', sources: [{ label: 'portfolio_teams', keys: LIST_ROW, names: NAME }] },
  { page: 'portfolio.settings-contract-types', sources: [
    { label: 'portfolio_employment_types', keys: ['name', 'is_active', 'display_order'], names: NAME },
    // The daily rate of a contract type (a person's rate shows on their contributor page).
    { label: 'portfolio_cost_rates', keys: ['employment_type_id', 'daily_rate'], names: ['employment_type_id'], requires: 'employment_type_id', card: 'portfolio:settings.employmentTypes.dailyCostColumn' },
  ] },
  { page: 'agents.shared-context', sources: [{ label: 'ai_shared_context_profiles', keys: ['name', 'description', 'lines', 'status'], names: NAME }] },
  reason('agents.agent-settings', 'Its changes go to the agent\'s own journal (ai_agent_audit_events), with their difference; its eight policy objects hold about eighty nested keys the audit log has no words for.'),
  { page: 'knowledge.types', sources: [
    { label: 'document_types', keys: ['name', 'description', 'template_content', 'is_active', 'is_default', 'display_order'], names: NAME },
  ] },
  { page: 'knowledge.library', sources: [{
    label: 'document_libraries',
    keys: ['name', 'owner_user_id', 'restricted_access', 'reader_user_ids', 'writer_user_ids'],
    managed: 'document_library',
    names: NAME,
  }] },
  reason('org.users', RECORDS),
  reason('org.roles', RECORDS),
  reason('org.data-access', 'The data access of a person is in that person\'s history.'),
  reason('org.audit-logs', READ_ONLY),
  { page: 'org.billing', sources: [
    { label: 'tenants', keys: BILLING },
    { label: 'subscriptions', keys: ['plan_name', 'subscription_type', 'payment_mode', 'collection_method', 'status', 'currency', 'amount', 'trial_end', 'cancel_at', 'scheduled_change'] },
  ] },
  { page: 'org.auth', sources: [
    {
      label: 'tenants',
      keys: ['sso_provider', 'sso_enabled', 'entra_tenant_id', 'directory_sync_consent', 'consented_directory', 'accounts_made_local', 'own_password_set', 'directory_sync_enabled'],
    },
    { label: 'tenant_oidc_settings', keys: ['display_name', 'issuer', 'client_id', 'client_secret_replaced', 'scopes', 'email_claim', 'require_verified_email'] },
    // The Microsoft application of the installation, set on site by its operator on this page.
    installation(ENTRA_INSTALLATION_DOMAIN, { installation: true }),
  ] },
  { page: 'org.branding', sources: [{
    label: 'tenants',
    keys: ['name', 'primary_color_light', 'primary_color_dark', 'use_logo_in_dark', 'use_workspace_name', 'has_logo', 'has_dark_logo', 'logo_replaced', 'dark_logo_replaced'],
  }] },
  reason('org.sample-data', OPERATION),
  { page: 'org.ai-models', sources: [{
    label: 'ai_model_configs',
    keys: ['name', 'provider', 'model', 'endpoint_url', 'has_api_key', 'api_key_replaced', 'supports_vision', 'price_input_eur_per_mtok', 'price_output_eur_per_mtok', 'price_cache_read_eur_per_mtok', 'reasoning_effort', 'llm_timeout_ms', 'status', 'is_default'],
    names: NAME,
  }] },
  { page: 'org.ai', sources: [
    {
      label: 'ai_settings',
      keys: ['chat_enabled', 'mcp_enabled', 'chat_model_config_id', 'mcp_key_max_lifetime_days', 'conversation_retention_days', 'web_search_enabled', 'builtin_provider'],
      computed: ['builtin_provider'],
    },
    installation(AI_INSTALLATION_DOMAIN, { installation: true }),
  ] },
  reason('org.ai-usage', READ_ONLY),
  { page: 'org.integrations', sources: [
    { label: 'ai_settings', keys: GLPI, card: 'admin:aiAdmin.glpi.title' },
    { label: 'ai_adapter_configs', keys: GLPI_INVENTORY, where: { key: 'provider_key', values: ['glpi'] }, card: ['admin:aiAdmin.glpi.title', 'admin:integrations.netbox.title'] },
    { label: 'ai_adapter_configs', keys: CONNECTION, where: { key: 'provider_key', values: ['prtg'] }, card: 'admin:aiAdmin.prtg.title' },
    { label: 'ai_adapter_configs', keys: CONNECTION, where: { key: 'provider_key', values: ['netbox'] }, card: 'admin:integrations.netbox.title' },
  ] },
  { page: 'ops.email', sources: [installation(EMAIL_INSTALLATION_DOMAIN)] },
  { page: 'ops.security', sources: [installation(SECURITY_INSTALLATION_DOMAIN)] },
  { page: 'ops.feeds', sources: [installation(FEEDS_INSTALLATION_DOMAIN)] },
  { page: 'ops.scheduled-tasks', sources: [{ label: 'scheduled_tasks', keys: ['name', 'cron_expression', 'enabled'], names: NAME }] },
  reason('ops.configuration-file', READ_ONLY),
  reason('platform.tenants', 'Its entries are written in the log of each organisation, which no history of the platform host reads.'),
  reason('platform.trials', 'The follow-up note of a trial: no setting, no audit entry.'),
  { page: 'platform.coa-templates', sources: [{
    label: 'coa_templates', keys: ['country_iso', 'template_code', 'template_name', 'version', 'is_global', 'loaded_by_default'],
    names: ['template_name', 'version'],
  }] },
  { page: 'platform.standard-accounts', sources: [{
    label: 'coa_template_accounts',
    keys: ['account_number', 'account_name', 'native_name', 'description', 'consolidation_account_number', 'consolidation_account_name', 'consolidation_account_description', 'status', 'nature'],
    names: ['account_number', 'account_name'],
  }] },
  { page: 'platform.platform-ai', sources: [
    { label: 'platform_ai_config', keys: ['provider', 'model', 'endpoint_url', 'rate_limit_tenant_per_minute', 'rate_limit_user_per_hour', 'has_api_key', 'api_key_replaced', 'disclosure_name', 'disclosure_location', 'llm_provider', 'llm_model'] },
    { label: 'platform_ai_plan_limits', keys: ['monthly_message_limit'] },
    installation(AI_INSTALLATION_DOMAIN),
  ] },
  reason('platform.ops-dashboard', READ_ONLY),
];

/** The line of a page, or undefined for an id outside the registry (never a prototype key). */
export function settingsHistoryPage(pageId: string): SettingsHistoryPage | undefined {
  return SETTINGS_HISTORY.find((entry) => entry.page === pageId);
}

/** The sources of a page with a history, or null for a page without one. */
export function settingsHistorySources(pageId: string): readonly SettingsHistorySource[] | null {
  const entry = settingsHistoryPage(pageId);
  return entry && 'sources' in entry ? entry.sources : null;
}

/**
 * The audit labels of the organisation's configuration: every label a page history reads, the
 * `Settings` filter of the audit log. Sorted, each once.
 */
export function settingsHistoryLabels(): string[] {
  return Array.from(new Set(SETTINGS_HISTORY.flatMap((entry) => ('sources' in entry ? entry.sources.map((source) => source.label) : [])))).sort();
}

/** The audit labels the sources of more than one page read (`tenants`, `ai_settings`, `freeze_states`...). */
export const SHARED_SETTINGS_LABELS: ReadonlySet<string> = (() => {
  const pagesOf = new Map<string, Set<string>>();
  for (const entry of SETTINGS_HISTORY) {
    if (!('sources' in entry)) continue;
    for (const source of entry.sources) pagesOf.set(source.label, (pagesOf.get(source.label) ?? new Set<string>()).add(entry.page));
  }
  return new Set([...pagesOf].filter(([, pages]) => pages.size > 1).map(([label]) => label));
})();
