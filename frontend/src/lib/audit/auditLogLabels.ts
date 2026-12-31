import { foldText } from '../../utils/foldText';
import { namesInheritedMember, own } from './ownEntry';

/**
 * Plain-language labels of the audit log: the tables it names (`auditLogs.tableNames.<table>`)
 * and its sign-in, session, export and import rows (backend `audit/security-events.ts`). The codes stay
 * as stored; the page shows these labels (`admin` namespace, `auditLogs.*`), and an unknown code
 * shows as it is. Every audited table has a label (auditTableNames.test.ts).
 */

/** `table_name` of sign-in and session events. */
export const AUTH_EVENT_TABLE = 'auth';
/** `table_name` of exports. */
export const EXPORT_EVENT_TABLE = 'export';
/** `table_name` of the imports Plaid runs from a file attached to the chat. */
export const IMPORT_EVENT_TABLE = 'import';
/** `table_name` of a "Send link" (`POST <object>/:id/share`). */
export const SHARE_EVENT_TABLE = 'share';

/** The actions of sign-in, session, export, import and link send rows (`auditLogs.actions.<action>`). */
export const AUDIT_EVENT_ACTIONS = [
  'login',
  'login_failed',
  'logout',
  'refresh_denied',
  'password_reset_requested',
  'password_reset_completed',
  'password_changed',
  'password_change_failed',
  'sso_login',
  'sso_login_failed',
  'sso_link_requested',
  'mcp_connection_refused',
  'export',
  'import',
  'share',
] as const;

/** Why a sign-in or session request was refused, or how a sign-in was made (`source_ref` of `auth` rows). */
export const AUTH_EVENT_REASONS = [
  'bad_password',
  'unknown_user',
  'no_password',
  'disabled',
  'not_allowed',
  'invalid_token',
  'expired',
  'external_account',
  'email_not_sent',
  'tenant_mismatch',
  'sso_not_configured',
  'email_unverified',
  'invalid_state',
  'sso_failed',
  'provisioning',
  'too_many_attempts',
] as const;

/**
 * What an export row exported (`after_json.resource`), to its label key
 * (`auditLogs.exportResources.<key>`). One entry per export route of the API.
 */
export const EXPORT_RESOURCE_KEYS: Readonly<Record<string, string>> = {
  accounts: 'accounts',
  'admin/coa-templates': 'coaTemplates',
  'ai/conversations/previews/import-file': 'aiImportFile',
  'analytics-categories': 'analyticsCategories',
  applications: 'applications',
  assets: 'assets',
  'audit-logs': 'auditLog',
  'budget-lines/budget-file': 'budgetFile',
  'budget-lines/budget-operations/clear-column': 'columnResetPreview',
  'budget-lines/budget-operations/copy': 'budgetCopyPreview',
  'business-processes': 'businessProcesses',
  'capex-items/budget-file': 'capexBudgetFile',
  'chart-of-accounts/accounts': 'chartOfAccounts',
  companies: 'companies',
  contacts: 'contacts',
  contracts: 'contracts',
  'contracts/compliance-register': 'contractComplianceRegister',
  'cost-centers': 'costCenters',
  'data-access': 'dataAccess',
  departments: 'departments',
  document: 'document',
  incidents: 'incidents',
  'incidents/report': 'incidentReport',
  'interface-files': 'interfaceFiles',
  'inventory/file': 'softwareInventory',
  knowledge: 'knowledgeDocument',
  'master-data-operations/copy': 'masterDataCopyPreview',
  'portfolio/projects': 'projects',
  'portfolio/reports/capacity-heatmap': 'capacityHeatmapReport',
  'portfolio/reports/roadmap/occupation': 'roadmapOccupation',
  'portfolio/reports/time-logged': 'timeLoggedReport',
  'portfolio/reports/weekly': 'weeklyReport',
  'portfolio/requests': 'requests',
  'portfolio/team-members/skills-matrix': 'skillsMatrix',
  'reports/budget/analytics': 'analyticsReport',
  'reports/budget/columns-compare': 'budgetColumnsCompareReport',
  'reports/budget/comparison': 'budgetComparisonReport',
  'reports/budget/consolidation': 'consolidationReport',
  'reports/budget/cost-per-fte': 'costPerFteReport',
  'reports/budget/increases-decreases': 'increasesDecreasesReport',
  'reports/budget/staffing': 'staffingReport',
  'reports/budget/top-lines': 'topLinesReport',
  'reports/chargeback/company': 'companyChargebackReport',
  'reports/chargeback/global': 'globalChargebackReport',
  'spend-items/budget-file': 'opexBudgetFile',
  suppliers: 'suppliers',
  tasks: 'tasks',
  'technologies/application-links': 'technologyApplicationLinks',
  'technologies/applications': 'technologyApplications',
  'technologies/asset-links': 'technologyServerLinks',
  'technologies/reports/administration': 'administrationView',
  'technologies/reports/end-of-support': 'endOfSupportReport',
  users: 'users',
  utilities: 'utilities',
  vulnerabilities: 'vulnerabilities',
  'vulnerabilities/updates': 'vulnerabilityUpdates',
  'working-day-profiles': 'workingDayCalendars',
};

/**
 * The list an import row filled (`after_json.list`: the import of backend `ai/import/ai-import-access.ts`,
 * or one of `SCREEN_IMPORT_LISTS`, `audit/security-events.ts`), to the label key of its export
 * (`auditLogs.exportResources.<key>`): the same list.
 */
export const IMPORT_LIST_KEYS: Readonly<Record<string, string>> = {
  applications: 'applications',
  assets: 'assets',
  portfolio_projects: 'projects',
  portfolio_requests: 'requests',
  tasks: 'tasks',
  incidents: 'incidents',
  budget_lines: 'budgetFile',
  contracts: 'contracts',
  suppliers: 'suppliers',
  contacts: 'contacts',
  companies: 'companies',
  departments: 'departments',
  cost_centers: 'costCenters',
  accounts: 'accounts',
  analytics_categories: 'analyticsCategories',
  business_processes: 'businessProcesses',
  working_day_calendars: 'workingDayCalendars',
  technology_asset_links: 'technologyServerLinks',
  technology_application_links: 'technologyApplicationLinks',
  // The imports of a screen alone.
  users: 'users',
  data_access: 'dataAccess',
  incident_journal: 'incidentJournal',
  interface_files: 'interfaceFiles',
  software_inventory: 'softwareInventory',
};

/** The label key of an import row's list, or null for a list without one. */
export function importListKey(list: unknown): string | null {
  if (typeof list !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(IMPORT_LIST_KEYS, list) ? own(IMPORT_LIST_KEYS, list) ?? null : null;
}

/** The label key of an export row's resource, or null for a resource without one. */
export function exportResourceKey(resource: unknown): string | null {
  if (typeof resource !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(EXPORT_RESOURCE_KEYS, resource) ? own(EXPORT_RESOURCE_KEYS, resource) ?? null : null;
}

/**
 * The causes of an incomplete AI provider as the AI settings rows stored them before they kept
 * codes (`provider_validation_errors`: the server's English sentences), with their code
 * (`aiAdmin.provider.validationCodes.<code>`). The confirmation sentence named the product, the
 * agent and the menu differently over time. Every sentence the server writes today is here
 * (backend `provider-validation-sentences.spec.ts`).
 */
const PROVIDER_VALIDATION_SENTENCES: ReadonlyArray<readonly [string | RegExp, string]> = [
  ['No AI model is configured: assign a model or define a default in the AI models registry.', 'no_model_available'],
  ['Built-in AI provider is not configured.', 'builtin_not_configured'],
  [/^The (KANAP|Kadratis) included model needs an administrator's confirmation in (Admin|Administration) > (Plaid|Kad)\.$/, 'builtin_not_accepted'],
  ['API key is required.', 'api_key_required'],
  ['Model is required.', 'model_required'],
  ['Endpoint URL is required.', 'endpoint_required'],
  ['Provider is required.', 'provider_required'],
  ['Unknown provider.', 'unknown_provider'],
];

/** The code of a stored provider cause; null for a sentence of no known cause. */
export function providerValidationSentenceCode(sentence: unknown): string | null {
  if (typeof sentence !== 'string') return null;
  const text = sentence.trim();
  for (const [match, code] of PROVIDER_VALIDATION_SENTENCES) {
    if (typeof match === 'string' ? match === text : match.test(text)) return code;
  }
  return null;
}

export type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The search parameter carrying the table codes whose label matches the search (backend `parseSearchTables`). */
export const SEARCH_TABLES_PARAM = 'q_tables';

/**
 * The tables whose label, in the reader's language, holds the searched text ("fournisseur" →
 * `supplier_contacts`, `suppliers`), accents and case aside, as the server folds a search. The
 * server matches the stored codes only: the page sends these codes with the search. Nothing for a
 * text under two characters, which the codes already match.
 */
export function auditTablesMatchingSearch(q: string | null | undefined, t: Translate): string[] {
  const text = foldText(String(q ?? '').trim());
  if (text.length < 2) return [];
  const labels = (t as unknown as (key: string, options: { returnObjects: true }) => unknown)('auditLogs.tableNames', { returnObjects: true });
  if (!labels || typeof labels !== 'object') return [];
  return Object.entries(labels as Record<string, unknown>)
    .filter(([, label]) => typeof label === 'string' && foldText(label).includes(text))
    .map(([code]) => code)
    .sort();
}

/** The search parameters of a text: the codes of the matching tables, when there are some. */
export function auditSearchParams(q: string | null | undefined, t: Translate): Record<string, string> {
  const codes = auditTablesMatchingSearch(q, t);
  return codes.length > 0 ? { [SEARCH_TABLES_PARAM]: codes.join(',') } : {};
}

/** The fields of an audit row the labels read. */
export type AuditRowLike = {
  table_name?: string | null;
  user_id?: string | null;
  user_name?: string | null;
  user_email?: string | null;
  source?: string | null;
  source_ref?: string | null;
  after_json?: any;
};

/** The person of a row: their name (their address only when they have no name), else who or what wrote it. */
export function auditUserLabel(row: AuditRowLike | null | undefined, t: Translate): string {
  if (!row) return '';
  if (row.user_name) return row.user_name;
  if (row.user_email) return row.user_email;
  if (row.user_id) {
    const id = String(row.user_id).slice(0, 8);
    return t('auditLogs.values.unknownUser', { id, defaultValue: `Unknown (${id}...)` });
  }
  // A sign-in attempt that named no account of the workspace.
  if (row.table_name === AUTH_EVENT_TABLE) return t('auditLogs.values.unknownAccount');
  if (String(row.source || '').toLowerCase() === 'webhook') return t('auditLogs.sources.webhook');
  return t('auditLogs.sources.system');
}

/** The table cell: what an export exported or an import filled, else the table's label. */
export function auditTableLabel(row: AuditRowLike | null | undefined, t: Translate): string {
  return auditDataListLabel(row, t) || auditTableFilterLabel(row?.table_name || '', t);
}

/** The value of the table filter that stands for every table a settings page writes (server side, `audit-logs.service.ts`). */
export const SETTINGS_TABLE_FILTER = '@settings';

/** A table in the reader's language (the table filter, the detail): its label, else the stored name. */
export function auditTableFilterLabel(table: string | null, t: Translate): string {
  if (!table) return t('auditLogs.shared.empty');
  if (table === SETTINGS_TABLE_FILTER) return t('auditLogs.shared.settingsPages');
  return namesInheritedMember(table) ? table : t(`auditLogs.tableNames.${table}`, { defaultValue: table });
}

/** The list an export wrote or an import filled, in the reader's language; empty for a list without a name. */
export function auditDataListLabel(row: AuditRowLike | null | undefined, t: Translate): string {
  const key = row?.table_name === EXPORT_EVENT_TABLE
    ? exportResourceKey(row.after_json?.resource)
    : row?.table_name === IMPORT_EVENT_TABLE ? importListKey(row.after_json?.list) : null;
  return key ? t(`auditLogs.exportResources.${key}`) : '';
}

const ORIGIN_KEYS: Record<string, string> = {
  netbox: 'netbox',
  'glpi-inventory': 'glpi',
  'technology-catalog': 'technologyCatalog',
  'software-type-change': 'softwareType',
  'entra-sync': 'directory',
};

/**
 * What wrote the row, in plain language, when its technical reference says it: an inventory, the
 * catalog, the directory. Empty for any other reference (an identifier, a code of the application).
 */
export function auditOriginLabel(row: AuditRowLike | null | undefined, t: Translate): string {
  const origin = String(row?.source_ref ?? '').split(':')[0];
  return Object.prototype.hasOwnProperty.call(ORIGIN_KEYS, origin) ? t(`auditLogs.origins.${ORIGIN_KEYS[origin]}`) : '';
}

/**
 * What the source reference of a row says to a person: the reason of a sign-in or session event, or
 * where the change came from (`auditOriginLabel`). The reference itself stays in the export.
 */
export function auditReasonLabel(row: AuditRowLike | null | undefined, t: Translate): string {
  const ref = row?.source_ref ?? '';
  if (!ref) return '';
  if (row?.table_name !== AUTH_EVENT_TABLE) return auditOriginLabel(row, t);
  return namesInheritedMember(ref) ? ref : t(`auditLogs.reasons.${ref}`, { defaultValue: ref });
}
