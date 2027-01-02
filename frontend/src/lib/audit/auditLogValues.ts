import type { TFunction } from 'i18next';
import { amountColumnHeader, fteColumnHeader, parseAmountField, parseFteField } from '../../components/finance/amountColumns';
import { activeMonths, isYmd, lineText, type Frequency, type PriceBasis, type QuantityUnit } from '../../components/finance/roundPeriod';
import { DASH } from '../../components/workspace/relations/helpers';
import { AGENT_NAME } from '../../config/product';
import { countryNameFor } from '../../i18n/countries';
import { AG_GRID_LOCALE_DE, AG_GRID_LOCALE_EN, AG_GRID_LOCALE_ES, AG_GRID_LOCALE_FR } from '@ag-grid-community/locale';
import { frenchSpacing } from '../../i18n/formatters';
import { formatShortDate, formatShortDateTime } from '../../lib/dateFormat';
import { formatItemRef } from '../../utils/item-ref';
import { allListIds } from '../../pages/it/settings/listsState';
import { roleLabel } from '../../utils/roleLabel';
import { taskTypeLabel } from '../../utils/taskTypeLocalization';
import type { CatalogLocale } from '../../services/itOpsSettings';
import { moduleRightLabel, RESOURCE_LABELS, rightLevelLabel } from '../../utils/permissionLabels';
import {
  auditTableFilterLabel, EXPORT_EVENT_TABLE, exportResourceKey, IMPORT_EVENT_TABLE, importListKey, providerValidationSentenceCode, type Translate,
} from './auditLogLabels';
import { auditIdentity } from './auditIdentity';
import AUDIT_DECIMAL_FIELDS from './audit-decimal-fields.json';
import AUDIT_REWRITTEN_LISTS from './audit-rewritten-lists.json';
import { namesInheritedMember, own } from './ownEntry';
import { deploymentLabelFull } from '../../utils/deploymentLabel';

/**
 * The readable face of an audit entry: the field rows the detail dialog shows, the reference of
 * the record it names, and the display text of a field value. Pure helpers, tested alone.
 */

export type AuditPayloadRow = {
  action?: string | null;
  table_name?: string | null;
  record_id?: string | null;
  before_json?: any;
  after_json?: any;
};

export type AuditFieldRow = {
  /** The stored key, or the path of a nested value (`labels.planned`, `entities[server].label`). */
  key: string;
  /** The field the value belongs to, when it is not `key` (a nested value): it reads the value. */
  field?: string;
  /** The segments of a nested value's label (`Labels › Budget`); absent for a top-level field. */
  path?: AuditPathSegment[];
  before?: unknown;
  after?: unknown;
  value?: unknown;
  /**
   * A flag of the writer (`protocols_changed: true`, `password_changed: true`) or a value that cannot
   * be shown (an object keyed by ids, changed): the row is its label alone, a sentence, no value.
   */
  flag?: true;
};

/** One segment of a nested row's label: a field, labelled like a top-level one, or a list element, named by itself. */
/** A segment of a nested row's label: a field, or an element of a list (by its name, or by its id and its position when it has none). */
export type AuditPathSegment = { field: string } | { item: string; position?: number };

export type AuditFields = {
  /** `change`: one row per changed field, two value columns. `single`: one value column. */
  mode: 'change' | 'single';
  rows: AuditFieldRow[];
  /** An update of a record with no name to show: the unchanged fields that say which one (`auditIdentity`). */
  identity?: AuditFieldRow[];
};

/** The text of a value cell, its full value for a tooltip, and whether it is a secondary label. */
/** A piece of a value's text: `raw` when it is shown as sent, in the technical style (a code the app has no label for). */
export type AuditTextPart = { text: string; raw?: boolean };

export type AuditValue = {
  text: string;
  title?: string;
  secondary?: boolean;
  /** The text in pieces, when some of it is shown as sent. */
  parts?: AuditTextPart[];
};

export type AuditValueContext = {
  locale: string;
  t: Translate;
  /** The payload around the value, to read a neighbouring label (`supplier_name` for `supplier_id`). */
  snapshot?: unknown;
  /** The names of the users the dialog read in one lookup. */
  users?: ReadonlyMap<string, string>;
  /** The calendar year of the entry: the year "Y" of an exported budget list. */
  year?: number;
  /** The audited table. `status` and `mode` name different lists on different tables. */
  table?: string;
  /**
   * The tenant's label of a catalog code, as the record's screen shows it, or null when the
   * tenant's catalog has no such code. The lists are the IT settings (`applicationCategories`,
   * `serverRoles`...) and the classification catalog (`businessCriticalityLevels`,
   * `cyberCriticalityLevels`, `recoveryWaves`). Without it, a code reads with the shipped label.
   */
  catalogLabel?: (list: AuditCatalogList, code: string) => string | null;
  /**
   * The records a budget line's link entry names, by id, as the audit detail returns them
   * (`linked_records`). An id it does not hold names a record that no longer exists.
   */
  linkedRecords?: Readonly<Record<string, AuditLinkedRecord>>;
  /**
   * The records the entry names, by id, as the audit detail returns them (`referenced_records`):
   * named under the reader's rights, or deleted. An id it does not hold reads "Identifier".
   */
  referencedRecords?: Readonly<Record<string, AuditReferencedRecord>>;
};

/**
 * A record a link entry names: its business reference when it has one, and its name, or its kind
 * alone when the reader may not read its module.
 */
export type AuditLinkedRecord = { ref: string | null; name: string } | { hidden: true; kind: string };

/** A record an entry names: its reference and name, or the word that it was deleted. */
/** `code`: a setting's code, which names a shipped one in the reader's language (a task type). */
export type AuditReferencedRecord = {
  ref: string | null;
  name: string | null;
  code?: string;
  /** A deployment whose environment holds several: the pieces of its label (the name names its application). */
  deployment?: { environment: string; name: string | null; companies: Array<{ id: string; name: string }> | null; shared: boolean };
} | { deleted: true } | { hidden: true; kind: string };

/**
 * The catalog lists an audit value may name with a tenant label: the IT settings
 * (`useLocalizedItOpsSettings`) and the classification catalog (`useApplicationClassificationCatalog`).
 */
export type AuditCatalogList =
  | 'applicationCategories'
  | 'accessMethods'
  | 'incidentCategories'
  | 'serverRoles'
  | 'serverKinds'
  | 'serverProviders'
  | 'hostingTypes'
  | 'entities'
  | 'pathHopFunctions'
  | 'connectionTypes'
  | 'interfaceTypes'
  | 'interfaceDataCategories'
  | 'interfaceTriggerTypes'
  | 'interfaceFormats'
  | 'interfacePatterns'
  | 'interfaceAuthModes'
  | 'adminZones'
  | 'domains'
  | 'businessCriticalityLevels'
  | 'cyberCriticalityLevels'
  | 'recoveryWaves';

/** The catalog list of a field, by table when the field name is shared. */
export function auditCatalogList(field: string, table: string | undefined): AuditCatalogList | null {
  if (field === 'category') {
    return table === 'applications' ? 'applicationCategories' : table === 'incidents' ? 'incidentCategories' : null;
  }
  if (field === 'access_methods') return 'accessMethods';
  if (field === 'server_role') return 'serverRoles';
  // A server of a deployment, by its role; a hop of a connection, by its function and protocols.
  if (field === 'role' && table === 'app_asset_assignments') return 'serverRoles';
  if (field === 'function_code') return 'pathHopFunctions';
  if (field === 'protocol_codes') return 'connectionTypes';
  // A connection's endpoints and a hop's equipment, as the IT settings name the entities.
  if (field === 'source_entity_code' || field === 'destination_entity_code' || field === 'equipment_entity_code') return 'entities';
  if (field === 'kind' && (table === 'assets' || table === 'inventory_servers')) return 'serverKinds';
  // The asset type a Netbox role imports as.
  if (field === 'role_map' && table === 'ai_adapter_configs') return 'serverKinds';
  if (field === 'provider' && (table === 'assets' || table === 'locations')) return 'serverProviders';
  if (field === 'hosting_type') return 'hostingTypes';
  if (field === 'interface_type' && table === 'interfaces') return 'interfaceTypes';
  if (field === 'data_category' && table === 'interfaces') return 'interfaceDataCategories';
  // The trigger, format and pattern of an interface leg or a job, their authentication: as the interface
  // screens name them. The two shared tables are gone; entries written until 26.12.3 still name them.
  const leg = table === 'interface_legs' || table === 'interface_shared_legs' || table === 'interface_jobs';
  if (field === 'trigger_type' && (leg || table === 'interface_bindings')) return 'interfaceTriggerTypes';
  if (field === 'data_format' && leg) return 'interfaceFormats';
  if (field === 'produced_format' && (table === 'interface_bindings' || table === 'interface_shared_configs')) return 'interfaceFormats';
  if (field === 'integration_pattern' && (leg || table === 'interface_bindings')) return 'interfacePatterns';
  if (field === 'authentication_mode' && (table === 'interface_bindings' || table === 'interface_jobs' || table === 'interface_shared_configs')) return 'interfaceAuthModes';
  // A server's and a technology's administration zone, a server's domain.
  if (field === 'admin_zone' && (table === 'assets' || table === 'technologies')) return 'adminZones';
  if (field === 'domain' && table === 'assets') return 'domains';
  // Business criticality, cyber criticality and the recovery wave: the classification catalog,
  // as the application, connection, interface and technology screens name them.
  if (field === 'criticality') return 'businessCriticalityLevels';
  if (field === 'cyber_criticality') return 'cyberCriticalityLevels';
  if (field === 'recovery_wave') return 'recoveryWaves';
  return null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const MIDNIGHT_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.\d+)?(?:Z|\+00:00)$/i;
const JSON_MAX_LENGTH = 120;

/** Fields that hold a person: resolved through the user lookup, never shown as an id. */
const USER_ID_FIELDS = new Set([
  'user_id',
  'updated_by',
  'owner_user_id',
  'created_by',
  'created_by_user_id',
  'creator_id',
  'reporter_user_id',
  'requestor_id',
  'revoked_by_user_id',
]);

/** Noise that stays in the raw JSON (created_at stays in a create, where it is the record's date). */
/** Never shown: the record's own ids, its date of change, and a person's sign-in secrets should an entry hold them. */
const OMITTED_FIELDS = new Set(['id', 'tenant_id', 'updated_at', 'password_hash', 'mfa_secret']);
/**
 * Derived or internal columns the table never shows; the raw JSON keeps them. `system_key` is the
 * code name of a built-in value, which the Built-in field already tells a reader.
 */
const NOISE_FIELDS = new Set(['search_vector', 'search_text', 'content_plain', 'system_key']);

/** Numeric identifiers a thousands separator would misread (an account number is not a quantity). */
const NUMBER_IDENTIFIER_FIELDS = new Set(['account_number', 'consolidation_account_number']);

/** Ids of another system, shaped as a UUID: the value itself, as its screen shows it, never a record of ours. */
const EXTERNAL_UUID_FIELDS = new Set(['tenants.entra_tenant_id', 'tenants.consented_directory', 'installation_entra_settings.client_id']);

/**
 * Tables whose old entries hold the record of another table, and read as that table's entries do: a
 * former task of a budget line or a contract is a task (its writers log under `tasks` now).
 */
const LEGACY_TABLE_READS: Readonly<Record<string, string>> = {
  spend_tasks: 'tasks',
  contract_tasks: 'tasks',
};

/** The table whose labels and values read an entry of `table`: itself, or the table its old entries hold. */
export function auditReadTable(table: string): string {
  return Object.prototype.hasOwnProperty.call(LEGACY_TABLE_READS, table) ? own(LEGACY_TABLE_READS, table) ?? table : table;
}

/** Tables whose record is named by `item_number`, and the reference prefix of each. */
const RECORD_ITEM_TYPES: Record<string, Parameters<typeof formatItemRef>[0]> = {
  documents: 'document',
  incidents: 'incident',
  portfolio_projects: 'project',
  portfolio_requests: 'request',
  portfolio_team_member_configs: 'contributor',
  spend_items: 'budget',
  tasks: 'task',
  technologies: 'technology',
};

/**
 * Tables whose reference is a text column that already holds it (`APP-12`, `AST-31`).
 * These tables have no `item_number`.
 */
const RECORD_TEXT_FIELDS: Record<string, string> = {
  applications: 'sequential_id',
  assets: 'asset_reference',
  locations: 'location_reference',
  connections: 'connection_reference',
  interfaces: 'interface_reference',
};

/**
 * Enumerations whose screen labels already exist. Status on an incident uses its own list
 * (`it:enums.incidentStatus`); every other status uses `common:statuses`, like `lifecycle`.
 * Codes with an underscore are stored in snake case and labelled in camelCase
 * (`on_premise` → `hostingModel.onPremise`, `pre_prod` → `environment.preProd`).
 */
const ENUM_GROUPS: Record<string, string> = {
  environment: 'it:enums.environment',
  // Fallback when the classification catalog has no such code (the screen does the same).
  criticality: 'it:enums.criticality',
  hosting_model: 'it:enums.hostingModel',
  severity: 'it:enums.incidentSeverity',
  // The IT landscape's fixed lists, named as their screens name them.
  topology: 'it:enums.topology',
  risk_mode: 'it:enums.riskMode',
  leg_type: 'it:enums.legType',
  config_leg_type: 'it:enums.legType',
  integration_route_type: 'it:enums.routeType',
  direction: 'auditLogs.values.direction',
  owner_type: 'auditLogs.values.ownerType',
  // An application server's role, named as the IT settings name the shipped roles.
  server_role: 'it:catalogDefaults.serverRoles',
  // An application's access methods, named as the IT settings name the shipped methods.
  access_methods: 'it:catalogDefaults.accessMethods',
  // How an application counts its users, as its Ownership section names the two methods.
  users_mode: 'auditLogs.values.usersMode',
  // The budget history's own enumerations, named as the line screens name them.
  input_grain: 'auditLogs.values.inputGrain',
  allocation_method: 'auditLogs.values.allocationMethod',
  allocation_driver: 'auditLogs.values.allocationDriver',
  method: 'auditLogs.values.roundInputMethod',
  nature: 'auditLogs.values.nature',
  // The two natures of a line moved between OPEX and CAPEX.
  from_nature: 'auditLogs.values.nature',
  to_nature: 'auditLogs.values.nature',
  run_build: 'auditLogs.values.runBuild',
  role: 'auditLogs.values.contactRole',
  // The contact's own field: the same roles as a link's `role`, under the screen's "Contact type".
  supplier_role: 'auditLogs.values.contactRole',
  origin: 'auditLogs.values.origin',
  applies_to: 'auditLogs.values.lineTypeUsage',
  vulnerability_state: 'auditLogs.values.vulnerabilityState',
  cyber_criticality: 'auditLogs.values.cyberCriticality',
  recovery_wave: 'auditLogs.values.recoveryWave',
  // The contract's own lists, named as its screens name them.
  billing_frequency: 'ops:contracts.billing',
  compliance_state: 'ops:contracts.compliance.states',
  // A task's priority, named as the task screen names it.
  priority_level: 'portfolio:priority',
  // The IT landscape's enum values the record history reaches: the data class uses the
  // classification catalog's own labels, the interface types, the data categories and the endpoint entity
  // codes the IT settings' shipped labels.
  data_class: 'classification-catalog:dataClasses',
  interface_type: 'it:catalogDefaults.interfaceTypes',
  data_category: 'it:catalogDefaults.interfaceDataCategories',
  source_entity_code: 'it:catalogDefaults.entities',
  destination_entity_code: 'it:catalogDefaults.entities',
  equipment_entity_code: 'it:catalogDefaults.entities',
  // The portfolio's own lists: a phase's and a milestone's status (renamed by the history so they
  // never read as the project's), the scheduling mode and the effort allocation modes.
  phase_status: 'portfolio:statuses.phase',
  milestone_status: 'portfolio:statuses.milestone',
  // The date of a piece of hardware an end of support names, as the report names it.
  asset_milestone: 'it:pages.endOfSupport.milestones',
  scheduling_mode: 'portfolio:workspace.project.schedulingModes',
  it_effort_allocation_mode: 'auditLogs.values.allocationMode',
  business_effort_allocation_mode: 'auditLogs.values.allocationMode',
  // The units an account expects its calculation lines in, named as the budget tab names them.
  expected_units: 'ops:budgetTab.lines.unitNames',
  // Why the assistant's model is incomplete (AI settings), named as the Kad page names them.
  provider_validation_codes: 'aiAdmin.provider.validationCodes',
};

/**
 * The fields a project names from its own list, where other tables use the same field name: its
 * status, its origin, and the effort type of a time entry (`category`), read in its history.
 */
const PROJECT_ENUM_GROUPS: Record<string, string> = {
  status: 'portfolio:statuses.project',
  origin: 'portfolio:origin',
  category: 'auditLogs.values.effortType',
};

/** A request's status, named from the request's own list (`portfolio:statuses.request`). */
const REQUEST_ENUM_GROUPS: Record<string, string> = {
  status: 'portfolio:statuses.request',
};

/** A freeze state's scope and column (`freeze_states`), named as the freeze pages name them. */
const FREEZE_SCOPE_LABEL_KEYS: Record<string, string> = {
  opex: 'ops:operations.scope.opex',
  capex: 'ops:operations.scope.capex',
  companies: 'master-data:admin.freeze.scopeCompanies',
  departments: 'master-data:admin.freeze.scopeDepartments',
};
const FREEZE_COLUMN_LABEL_KEYS: Record<string, string> = {
  budget: 'ops:operations.budgetColumns.budget',
  revision: 'ops:operations.budgetColumns.revision',
  forecast: 'ops:operations.budgetColumns.forecast',
  actual: 'ops:operations.budgetColumns.followUp',
  landing: 'ops:operations.budgetColumns.landing',
};

/** The tables of a budget line's own rows and month amounts, whose `source` is the writer's origin. */
const BUDGET_WRITE_TABLES = new Set(['spend_items', 'capex_items', 'spend_amounts', 'capex_amounts']);

/** A task's budget line: `spend_item`, and `capex_item` (a CAPEX line) in the rows written before migration 1856480000000. */
const TASK_LINE_TYPES = new Set(['spend_item', 'capex_item']);

/** The operation a budget write records (`operation`), named as the page or the file that ran it. */
const OPERATION_LABEL_KEYS: Record<string, string> = {
  budget_file_import: 'auditLogs.sources.budget_file',
  budget_column_copy: 'ops:operations.copyBudget.title',
  allocation_copy: 'ops:operations.copyBudget.title',
  budget_column_clear: 'ops:operations.columnReset.title',
  // A line moved between OPEX and CAPEX, as its dialog's button names it.
  change_type: 'ops:shared.changeType.save',
  analytics_dimension_delete: 'auditLogs.values.operation.analytics_dimension_delete',
  analytics_value_delete: 'auditLogs.values.operation.analytics_value_delete',
};

/** Where a link of a technology came from (`source`), when it is not an entry source of the log. */
const LINK_SOURCE_LABEL_KEYS: Record<string, string> = {
  manual: 'auditLogs.values.linkSource.manual',
  agent: 'auditLogs.values.linkSource.agent',
  ai: 'auditLogs.sources.ai_chat',
  netbox: 'it:pages.settings.tabs.netbox',
};

/** The tables whose `category` is the effort type of a time entry, as the work log names it. */
const TIME_ENTRY_TABLES = new Set(['portfolio_project_time_entries', 'task_time_entries']);

/** The tables whose `measure` is a budget column (a costed calculation of the line). */
const ROUND_INPUT_TABLES = new Set(['spend_round_inputs', 'capex_round_inputs']);

/** A team of a project or a request (`role`), named as the project's history names it. */
const TEAM_ROLE_LABEL_KEYS: Record<string, string> = {
  it_team: 'portfolio:activity.history.fields.itTeam',
  business_team: 'portfolio:activity.history.fields.businessTeam',
};
const TEAM_TABLES = new Set(['portfolio_project_team', 'portfolio_request_team']);

/** Where the model of the former AI settings came from (`provider_source`, rows written before the model registry). */
const PROVIDER_SOURCE_LABEL_KEYS: Record<string, string> = {
  builtin: 'admin:aiAdmin.provider.modelSelector.builtin',
  custom: 'auditLogs.values.providerSource.custom',
};

/** The choices of the first steps (`onboarding`), named as the first-open dialog offers them. */
function onboardingLabel(field: string, code: string, context: AuditValueContext): string | null {
  const snapshot = isPlainObject(context.snapshot) ? context.snapshot : {};
  // `previous` holds the former angle or mode, beside the one the entry chose.
  const kind = field === 'previous' ? ('angle' in snapshot ? 'angle' : 'mode' in snapshot ? 'mode' : null) : field;
  if (kind === 'angle') return screenLabel(context, `common:onboarding.angles.${code}`);
  if (kind === 'mode') return screenLabel(context, `common:onboarding.modes.${code}`);
  return null;
}

/** The days of the weekly review, by stored number, as the preferences screen offers them (0 is Sunday). */
const WEEKLY_REVIEW_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

/** The weekly review's day in words and its hour as `08:00`, as the notification preferences show them. */
function weeklyReviewText(value: unknown, field: string, context: AuditValueContext): AuditValue | null {
  if (context.table !== 'notification_preferences' || typeof value !== 'number' || !Number.isInteger(value)) return null;
  if (field === 'weekly_review_day' && value >= 0 && value < WEEKLY_REVIEW_DAYS.length) {
    const day = screenLabel(context, `settings:notifications.days.${own(WEEKLY_REVIEW_DAYS, value)}`);
    return day ? { text: day } : null;
  }
  if (field === 'weekly_review_hour' && value >= 0 && value < 24) return { text: `${String(value).padStart(2, '0')}:00` };
  return null;
}

/** `spread_profile_name` holds `flat` and `4-4-5`; its keys cannot use the stored code as is. A quarter's distribution holds `equal` and `445`. */
const SPREAD_PROFILE_KEYS: Record<string, string> = {
  flat: 'flat',
  '4-4-5': 'p445',
  equal: 'flat',
  '445': 'p445',
};

/** The kind of a column's last calculation (`last_calculation.kind`). */
const CALCULATION_KIND_KEYS: Record<string, string> = {
  annual: 'ops:budgetTab.chip.spread',
  quarterly: 'ops:budgetTab.chip.spreadQuarterly',
  copy: 'ops:budgetTab.chip.copiedPlain',
  computed: 'auditLogs.values.roundInputMethod.computed',
};

/**
 * `mode` follows the table. Data access is also named from its snapshot, earlier in
 * `formatAuditValue`, because that payload carries the nodes next to the mode.
 */
const MODE_LABEL_KEYS: Record<string, Record<string, string>> = {
  user_data_access: {
    all: 'auditLogs.dataAccess.allData',
    limited: 'auditLogs.dataAccess.limitedTo',
  },
  allocation_rules: {
    auto: 'ops:operations.allocationDefault.modeAuto',
    manual_company: 'ops:operations.allocationDefault.modeManual',
  },
};

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Portfolio values that are all ordinary now: their stored `is_system` (an older version's mark)
 * means nothing to a reader, old entries included. Contract types keep theirs: they are built in.
 */
const ORDINARY_VALUE_TABLES = new Set(['portfolio_sources', 'portfolio_categories', 'portfolio_task_types', 'portfolio_teams']);

/**
 * Lines left out (`<table>.<path>`): the key of the built-in AI provider, the server's join of the
 * provider, its host, its name and its location, each shown on a line of its own; the allocation
 * rule and the rate set a version or an allocation was computed with, rows no screen opens or
 * names (the version's method and currency read on rows of their own).
 */
const OMITTED_PATHS = new Set([
  'ai_settings.builtin_provider.key', 'platform_ai_config.disclosure_key',
  // Interface environments are named by the environment itself, as on the History tab.
  'interface_bindings.interface_instance_id', 'interface_bindings.shared_config_id', 'interface_bindings.shared_leg_id',
  'interface_bindings.is_private', 'interface_legs.shared_leg_id', 'interface_instances.cause',
  // A message linked to a job is said by the two names beside the ids.
  'interface_job_messages.job_id', 'interface_job_messages.mapping_set_id',
  // The entries written until 26.12.3, when configurations could be shared; a network link is named by the record whose history reads it.
  'interface_shared_configs.shared_leg_id', 'interface_connection_links.interface_binding_id',
  'interface_connection_links.shared_config_id', 'interface_connection_links.private_binding',
  'spend_allocations.rule_id', 'capex_allocations.rule_id', 'spend_versions.fx_rate_set_id', 'capex_versions.fx_rate_set_id',
]);

/** The fields of a costed line its calendar's name already says: the calendar's id and code. */
const ROUND_LINE_OMITTED_FIELDS = new Set(['working_day_profile_id', 'working_day_profile_code']);

function omittedPath(row: AuditFieldRow, table: string): boolean {
  const path = row.path ? row.path.map((segment) => ('field' in segment ? segment.field : segment.item)).join('.') : row.key;
  if (OMITTED_PATHS.has(`${table}.${path}`)) return true;
  // The same value stored flat, as one text (the joined key itself).
  const flat = row.before ?? row.after ?? row.value;
  if (typeof flat === 'string' && [...OMITTED_PATHS].some((omittedOne) => omittedOne.startsWith(`${table}.${path}.`))) return true;
  return ROUND_INPUT_TABLES.has(table) && !!row.path?.some((segment) => 'item' in segment) && ROUND_LINE_OMITTED_FIELDS.has(row.field ?? '');
}

function omitted(key: string, action: string, table: string): boolean {
  if (OMITTED_FIELDS.has(key) || NOISE_FIELDS.has(key) || key.startsWith('__')) return true;
  // The History tab summarizes upstream choices without exposing their internal usage ids.
  if (table === 'interface_bindings' && key === 'upstream_sources') return true;
  if (table === 'interface_instances' && key === 'excluded_leg_ids') return true;
  if ((table === 'interface_mapping_sets' || table === 'interface_instances') && key === 'message_routes') return true;
  if (table === 'interface_mapping_rules' && key === 'field_legs') return true;
  if (key === 'is_system' && ORDINARY_VALUE_TABLES.has(table)) return true;
  if (key === 'created_at' && action !== 'create') return true;
  // The route of an export stays in the raw JSON, under "View raw data".
  return table === EXPORT_EVENT_TABLE && key === 'path';
}

function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (isPlainObject(value)) return Object.keys(value).length === 0;
  return Array.isArray(value) && value.length === 0;
}

function isYearField(field: string): boolean {
  return field === 'year' || field.endsWith('_year') || field.endsWith('Year');
}

function changedKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Array.from(keys).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
}

/** Nested values read as lines down to this many label segments; deeper, the value reads as JSON. */
const MAX_PATH_DEPTH = 3;
/** The keys that identify an element of a list of objects, in the order they are tried. */
const STABLE_ITEM_KEYS = ['code', 'id', 'key'] as const;
/** The keys of an element that is nothing but a name (a role `{ id, name }`): its list reads as names. */
const NAME_ITEM_KEYS = new Set<string>([...STABLE_ITEM_KEYS, 'label', 'name']);
/** A writer's flag that says something changed or was replaced, without a before and an after. */
const FLAG_FIELD_PATTERN = /_(changed|replaced)$/;
/** Objects `formatAuditValue` presents as one value: they are never split into lines. */
const WHOLE_OBJECT_FIELDS = new Set(['credential', 'query']);

/**
 * One line of a nested value: its path key, its label segments, the field that reads it, its value.
 * `ids` holds an object keyed by ids (`criteria_values`) that is not split: `value` is its count.
 */
type AuditLeaf = { key: string; path: AuditPathSegment[]; field: string; value: unknown; ids?: Record<string, unknown> };

/** Whether a key has the form of an id: it is never a label. */
function isIdKey(key: string): boolean {
  return UUID_PATTERN.test(key);
}

/** An object whose keys are ids (a project's criteria, a line's dimensions): never lines labelled by its ids. */
function isIdKeyed(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && Object.keys(value).some(isIdKey);
}

/**
 * The objects keyed by ids the API names: a line's dimensions (`analytics_values`, the dimension
 * by its id, its value by the category's). Each one is a line, labelled by the dimension's name.
 */
const NAMED_ID_KEYED_FIELDS = new Set(['analytics_values']);

/** A list of elements that are only a name (`{ id, name }`), as the list of their names; else null. */
function nameList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const keyName = stableItemKey(value);
  if (!keyName) return null;
  const items = value as Record<string, unknown>[];
  if (!items.every((item) => Object.keys(item).every((key) => NAME_ITEM_KEYS.has(key)))) return null;
  if (!items.every((item) => ['label', 'name'].some((key) => typeof item[key] === 'string' && (item[key] as string).trim()))) return null;
  return items.map((item) => itemName(item, keyName));
}

/** The value a line shows: a list of names as names (before → after, the whole list), anything else as stored. */
function lineValue(value: unknown): unknown {
  return nameList(value) ?? value;
}

/** Whether a field is a writer's flag set on this side: its row is a sentence (the History tab's too). */
export function isFlag(key: string, value: unknown): boolean {
  return value === true && FLAG_FIELD_PATTERN.test(key);
}

/** The key that identifies every element of a list of objects, unique across it, or null. */
function stableItemKey(list: unknown[]): string | null {
  if (list.length === 0 || !list.every(isPlainObject)) return null;
  for (const name of STABLE_ITEM_KEYS) {
    const values = (list as Record<string, unknown>[]).map((item) => item[name]);
    if (!values.every((value) => (typeof value === 'string' && value.trim() !== '') || typeof value === 'number')) continue;
    if (new Set(values.map(String)).size === values.length) return name;
  }
  return null;
}

/** An element's own name: its label or name, else null. */
function ownName(item: Record<string, unknown>): string | null {
  for (const name of ['label', 'name']) {
    const value = item[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** An element's name: its label or name, else its key. */
function itemName(item: Record<string, unknown>, keyName: string): string {
  return ownName(item) ?? String(item[keyName]);
}

/** Whether a value splits into lines: an object with keys, or a list of objects with a stable key that are more than names. */
function nested(value: unknown): boolean {
  return (isPlainObject(value) && Object.keys(value).length > 0)
    || (Array.isArray(value) && stableItemKey(value) !== null && nameList(value) === null);
}

/**
 * The lines of a nested value: a leaf per line, the segments of its label down to three; a list of
 * objects with a stable key (`code`, `id`, `key`) gives an element per line, named by its label or
 * name, else its key, and the changed fields of an element under it. Deeper, or a list without a
 * stable key: the value stays whole (one-line JSON).
 */
function leavesOf(
  key: string, path: AuditPathSegment[], field: string, value: unknown, out: Map<string, AuditLeaf>, places: ReadonlyMap<string, string[]> = new Map(),
) {
  if (isIdKeyed(value)) {
    // Keyed by ids: a line per id the API names (labelled by its name), else one line, its count.
    if (NAMED_ID_KEYED_FIELDS.has(field) && path.length < MAX_PATH_DEPTH) {
      for (const [id, item] of Object.entries(value)) {
        out.set(`${key}.${id}`, { key: `${key}.${id}`, path: [...path, { item: id }], field, value: lineValue(item) });
      }
      return;
    }
    out.set(key, { key, path, field, value: Object.keys(value).length, ids: value });
    return;
  }
  if (path.length < MAX_PATH_DEPTH && isPlainObject(value) && Object.keys(value).length > 0) {
    for (const [child, item] of Object.entries(value)) {
      leavesOf(`${key}.${child}`, [...path, { field: child }], child, item, out, places);
    }
    return;
  }
  // An element's fields sit two segments below its list: the list splits only if they fit.
  const keyName = path.length + 2 <= MAX_PATH_DEPTH && Array.isArray(value) && nameList(value) === null ? stableItemKey(value) : null;
  if (keyName) {
    const placed = places.get(key);
    (value as Record<string, unknown>[]).forEach((item, index) => {
      // A list its writer rewrote with new ids: its elements match as `rewrittenPlaces` paired them.
      const itemKey = placed ? `${key}${placed[index]}` : `${key}[${String(item[keyName])}]`;
      const name = ownName(item);
      // Without a name, an element keyed by an id is named by the record the id names, else by its position.
      const segment: AuditPathSegment = name ? { item: name }
        : placed ? { item: '', position: index + 1 }
          : isIdKey(String(item[keyName])) ? { item: String(item[keyName]), position: index + 1 } : { item: String(item[keyName]) };
      // The element itself: its name, so that an added or removed element reads the empty-cell glyph
      // on one side; without a name, the element as its list reads it (a list of one).
      out.set(itemKey, { key: itemKey, path, field, value: name ?? ('position' in segment ? [item] : segment.item) });
      for (const [child, inner] of Object.entries(item)) {
        // What the writer renews at each write (the id, the order) is never a change of the element.
        if (placed && RENEWED_ITEM_KEYS.has(child)) continue;
        leavesOf(`${itemKey}.${child}`, [...path, segment, { field: child }], child, inner, out, places);
      }
    });
    return;
  }
  out.set(key, { key, path, field, value: lineValue(value) });
}

/** Whether a top-level field of the entry is split into lines. */
function splits(key: string, table: string, before: unknown, after: unknown): boolean {
  if (WHOLE_OBJECT_FIELDS.has(key) || table === EXPORT_EVENT_TABLE || table === IMPORT_EVENT_TABLE) return false;
  // A person's data access reads as one value: its mode, then its nodes with their access.
  if (table === 'user_data_access') return false;
  return nested(before) || nested(after);
}

/** The line of a top-level field, as before: its key, no path; a list of names reads as names. */
function topRow(key: string, sides: Pick<AuditFieldRow, 'before' | 'after' | 'value'>): AuditFieldRow {
  return Object.fromEntries([
    ['key', key],
    ...Object.entries(sides).map(([side, value]) => [side, lineValue(value)]),
  ]) as AuditFieldRow;
}

/**
 * The lists the server declares its writer writes again whole, with new ids (`<table>.<path>`: a
 * column's costed lines), from `audit-rewritten-lists.json`, which `audit-server-reads.spec.ts`
 * writes from the writer's own declaration. Any other list reads by its ids: an element whose id
 * is on one side only was added or removed, even when every id changed.
 */
const REWRITTEN_LISTS: ReadonlySet<string> = new Set(AUDIT_REWRITTEN_LISTS as string[]);

/** The keys a rewritten list's writer renews at each write: an element's id, tenant, dates and order. */
const RENEWED_ITEM_KEYS = new Set(['id', 'tenant_id', 'created_at', 'updated_at', 'sort']);

/**
 * How the elements of each declared rewritten list pair, as the suffix of their key on each side.
 * First the elements identical but for what the writer renews (unchanged: no line); then those of
 * the same name when that name is unique on each side (read field by field); every other element
 * was removed or added.
 */
function rewrittenPlaces(table: string, key: string, before: unknown, after: unknown, out = { before: new Map<string, string[]>(), after: new Map<string, string[]>() }) {
  if (Array.isArray(before) && Array.isArray(after)) {
    if (REWRITTEN_LISTS.has(`${table}.${key}`) && before.every(isPlainObject) && after.every(isPlainObject)) {
      const content = (item: Record<string, unknown>) => JSON.stringify(Object.entries(item)
        .filter(([name]) => !RENEWED_ITEM_KEYS.has(name)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
      const from = before as Record<string, unknown>[];
      const to = after as Record<string, unknown>[];
      const fromKeys: Array<string | null> = from.map(() => null);
      const toKeys: Array<string | null> = to.map(() => null);
      let pairs = 0;
      const fromContent = from.map(content);
      to.forEach((item, j) => {
        const i = fromContent.findIndex((text, index) => fromKeys[index] === null && text === content(item));
        if (i >= 0) fromKeys[i] = toKeys[j] = `[=${++pairs}]`;
      });
      // Among the elements still unpaired only: an identical twin already paired does not count.
      const free = (list: Record<string, unknown>[], keys: Array<string | null>, name: string) =>
        list.map((item, index) => index).filter((index) => keys[index] === null && ownName(list[index]) === name);
      to.forEach((item, j) => {
        const name = ownName(item);
        if (toKeys[j] !== null || !name) return;
        const toFree = free(to, toKeys, name);
        const fromFree = free(from, fromKeys, name);
        if (toFree.length !== 1 || fromFree.length !== 1) return;
        fromKeys[fromFree[0]] = toKeys[j] = `[=${++pairs}]`;
      });
      out.before.set(key, fromKeys.map((value, index) => value ?? `[-${index + 1}]`));
      out.after.set(key, toKeys.map((value, index) => value ?? `[+${index + 1}]`));
    }
    return out;
  }
  if (isPlainObject(before) && isPlainObject(after)) {
    for (const child of Object.keys(after)) {
      if (Object.prototype.hasOwnProperty.call(before, child)) rewrittenPlaces(table, `${key}.${child}`, before[child], after[child], out);
    }
  }
  return out;
}

/** The changed lines of a nested field: a leaf of either side whose value differs. */
function changedNestedRows(table: string, key: string, before: unknown, after: unknown): AuditFieldRow[] {
  const beforeLeaves = new Map<string, AuditLeaf>();
  const afterLeaves = new Map<string, AuditLeaf>();
  const places = rewrittenPlaces(table, key, before, after);
  leavesOf(key, [{ field: key }], key, before, beforeLeaves, places.before);
  leavesOf(key, [{ field: key }], key, after, afterLeaves, places.after);
  const rows: AuditFieldRow[] = [];
  for (const leafKey of new Set([...beforeLeaves.keys(), ...afterLeaves.keys()])) {
    const from = beforeLeaves.get(leafKey);
    const to = afterLeaves.get(leafKey);
    // Within an element that is on both sides, its name line only changes with its name: the field below says it.
    if (from && to && from.path.length === to.path.length && leafKey.endsWith(']')) continue;
    if (from?.ids || to?.ids) {
      // Keyed by ids and not named: the line says the value changed, never how.
      if (JSON.stringify(from?.ids ?? null) === JSON.stringify(to?.ids ?? null)) continue;
      const leaf = (to ?? from)!;
      rows.push({ key: leafKey, field: leaf.field, path: leaf.path, flag: true });
      continue;
    }
    if (JSON.stringify(from?.value) === JSON.stringify(to?.value)) continue;
    if (isEmptyValue(from?.value) && isEmptyValue(to?.value)) continue;
    // An element added or removed is its name line alone, never the fields under it.
    const elementKey = leafKey.slice(0, leafKey.lastIndexOf('].') + 1);
    if (elementKey && (!beforeLeaves.has(elementKey) || !afterLeaves.has(elementKey))) continue;
    const leaf = (to ?? from)!;
    // An element's own id, tenant and date of change are never a line (a rewritten list renews its ids).
    if (leaf.path.some((segment) => 'item' in segment) && omitted(leaf.field, 'update', '')) continue;
    rows.push({ key: leafKey, field: leaf.field, path: leaf.path, before: from?.value, after: to?.value });
  }
  return rows;
}

/** The lines of a nested field on the one side present. */
function singleNestedRows(key: string, value: unknown): AuditFieldRow[] {
  const leaves = new Map<string, AuditLeaf>();
  leavesOf(key, [{ field: key }], key, value, leaves);
  return Array.from(leaves.values())
    // An element is its name line: the fields under it would repeat it, line by line.
    .filter((leaf) => !leaf.path.slice(0, -1).some((segment) => 'item' in segment))
    .map((leaf) => ({ key: leaf.key, field: leaf.field, path: leaf.path, value: leaf.value }));
}

/**
 * The links of a budget line to applications and technologies, written from either side as a bare
 * array of ids. The detail reads them as one row, the linked records, named by the API.
 */
const LINK_ID_TABLES = new Set(['application_spend_items', 'application_capex_items', 'technology_spend_items']);
/** The one row of a link entry. */
export const LINKED_RECORDS_FIELD = 'linked_records';

/**
 * What a dated change of a line's type copied to the new line (`copied`: per family, its count and
 * its items, each with its record's id and name): a row per family, the family's own field
 * (`copied_contacts`), whose value is the list itself. The kind each family reads as when the reader
 * may not read it, as the API names its ids (`COPIED_LINK_FAMILIES` of `audit-references.ts`).
 */
const COPIED_LINK_TABLES = new Set(['spend_items', 'capex_items']);
const COPIED_LINK_KINDS: Readonly<Record<string, string>> = {
  copied_contacts: 'contact',
  copied_applications: 'application',
  copied_assets: 'asset',
  copied_technologies: 'technology',
  copied_contracts: 'contract',
  copied_projects: 'project',
  copied_requests: 'request',
};

function copiedItems(side: unknown, family: string): unknown[] | undefined {
  const copied = isPlainObject(side) ? side[family] : undefined;
  return isPlainObject(copied) && Array.isArray(copied.items) ? copied.items : undefined;
}

/** The rows of what was copied: a row per family, before and after, or the one side present. */
function copiedRows(before: unknown, after: unknown, single: boolean): AuditFieldRow[] {
  const families = new Set([before, after].flatMap((side) => (isPlainObject(side) ? Object.keys(side) : [])));
  return [...families].flatMap((family): AuditFieldRow[] => {
    const field = `copied_${family}`;
    const row: AuditFieldRow = { key: `copied.${family}`, field, path: [{ field: 'copied' }, { field }] };
    const from = copiedItems(before, family);
    const to = copiedItems(after, family);
    if (single) return to === undefined ? [] : [{ ...row, value: to }];
    return JSON.stringify(from ?? null) === JSON.stringify(to ?? null) ? [] : [{ ...row, before: from, after: to }];
  });
}

/**
 * The records a family's copied links name: their names as the entry kept them, when the API says
 * the reader may read them (or that they are gone); else how many, by kind ("3 contacts").
 */
function copiedLinksText(items: unknown[], kind: string, context: AuditValueContext): AuditValue {
  const names: string[] = [];
  let withheld = 0;
  for (const item of items) {
    const id = isPlainObject(item) && typeof item.id === 'string' ? item.id.toLowerCase() : null;
    const record = id ? context.referencedRecords?.[id] : undefined;
    const name = isPlainObject(item) ? ownName(item) : null;
    if (!record || 'hidden' in record || !name) withheld += 1;
    else names.push(name);
  }
  if (withheld > 0) names.push(context.t(`auditLogs.values.copiedCount.${kind}`, { count: withheld }));
  if (names.length === 0) return { text: DASH };
  return { text: names.join('\n'), title: names.join(', ') };
}

function isLinkIdsEntry(row: AuditPayloadRow): boolean {
  return LINK_ID_TABLES.has(String(row.table_name || ''))
    && (row.before_json == null || Array.isArray(row.before_json))
    && (row.after_json == null || Array.isArray(row.after_json));
}

/** The field of the lines of a chart template's accounts deletion, one per account removed. */
const REMOVED_ACCOUNTS_FIELD = 'removed_accounts';

/** A deletion of a chart template's accounts: `before` lists the rows removed, each with its number. */
function isRemovedAccountsEntry(row: AuditPayloadRow): boolean {
  return row.table_name === 'coa_template_accounts' && row.after_json == null && Array.isArray(row.before_json)
    && row.before_json.length > 0
    && row.before_json.every((account) => isPlainObject(account) && ['string', 'number'].includes(typeof account.account_number));
}

/** The accounts a template deletion removed, a line each: its number and name, as an element of a list reads. */
function removedAccountRows(accounts: Record<string, unknown>[]): AuditFieldRow[] {
  return accounts.map((account) => ({
    key: `${REMOVED_ACCOUNTS_FIELD}[${String(account.account_number)}]`,
    path: [{ field: REMOVED_ACCOUNTS_FIELD }],
    field: REMOVED_ACCOUNTS_FIELD,
    value: [account.account_number, account.account_name]
      .filter((part) => (typeof part === 'string' && part.trim()) || typeof part === 'number')
      .map((part) => String(part).trim())
      .join(' '),
  }));
}

/** A payload that is not an object (an array, a string…) cannot be read as fields. */
export function auditHasNonObjectPayload(row: AuditPayloadRow | null | undefined): boolean {
  if (!row) return false;
  if (isLinkIdsEntry(row) || isRemovedAccountsEntry(row)) return false;
  return (row.before_json != null && !isPlainObject(row.before_json))
    || (row.after_json != null && !isPlainObject(row.after_json));
}

/**
 * A row a "Copy budget columns" run wrote says which run it was (`budgetCopy`: its line type, the
 * nature of the line, the parts it copied): read as rows of their own, as the copy screen names them.
 */
function copyTagged(side: Record<string, unknown>): Record<string, unknown> {
  if (!isPlainObject(side.budgetCopy)) return side;
  const { budgetCopy, ...rest } = side;
  const tag = budgetCopy as Record<string, unknown>;
  return { ...rest, copy_scope: tag.scope, copy_nature: tag.nature, copy_parts: tag.parts };
}

/** The rows of the field table: the changed keys of an update or a restore, else the fields of the one side present. */
export function auditFields(row: AuditPayloadRow | null | undefined): AuditFields {
  if (!row) return { mode: 'single', rows: [] };
  if (isLinkIdsEntry(row)) {
    return { mode: 'change', rows: [{ key: LINKED_RECORDS_FIELD, before: row.before_json ?? [], after: row.after_json ?? [] }] };
  }
  if (isRemovedAccountsEntry(row)) return { mode: 'single', rows: removedAccountRows(row.before_json as Record<string, unknown>[]) };
  const action = String(row.action || '').toLowerCase();
  const table = auditReadTable(String(row.table_name || ''));
  const before = copyTagged(isPlainObject(row.before_json) ? row.before_json : {});
  const after = copyTagged(isPlainObject(row.after_json) ? row.after_json : {});

  // A restore puts back stored values: it reads as the change it made, before and after.
  if (action === 'update' || action === 'restored') {
    return {
      mode: 'change',
      ...auditIdentity(table, before, after),
      rows: changedKeys(before, after)
        .filter((key) => !omitted(key, action, table))
        .filter((key) => !isEmptyValue(before[key]) || !isEmptyValue(after[key]))
        .flatMap((key) => (isFlag(key, after[key]) ? [{ key, flag: true as const }]
          : key === 'copied' && COPIED_LINK_TABLES.has(table) ? copiedRows(before[key], after[key], false)
          : splits(key, table, before[key], after[key])
          ? changedNestedRows(table, key, before[key], after[key])
          : [topRow(key, { before: before[key], after: after[key] })]))
        .filter((row) => !omittedPath(row, table))
        .reduce<AuditFieldRow[]>((rows, row, _, all) => dataKeyedRows(rows, row, all, table, [after, before]), []),
    };
  }

  const source = action === 'delete'
    ? before
    : (Object.keys(after).length > 0 ? after : before);
  return {
    mode: 'single',
    rows: Object.keys(source)
      .filter((key) => !omitted(key, action, table))
      .flatMap((key) => (isFlag(key, source[key]) ? [{ key, flag: true as const }]
        : key === 'copied' && COPIED_LINK_TABLES.has(table) ? copiedRows(undefined, source[key], true)
        : splits(key, table, source[key], undefined)
        ? singleNestedRows(key, source[key])
        : [topRow(key, { value: source[key] })]))
      .filter((row) => !omittedPath(row, table))
      .reduce<AuditFieldRow[]>((rows, row, _, all) => dataKeyedRows(rows, row, all, table, [source]), []),
  };
}

/**
 * The label of a field: its screen name, or the stored key when it has none. A few fields read
 * differently on one record's own screen, and the audit log detail and the record's History tab
 * name them the same way: an account's nature is its "Used for", a cost center's owner its "Budget
 * holder", a process's parent its parent process, a person's job title the user form's word (a
 * contact's keeps the contact form's), a task's creator its requestor, and the data class and data
 * category of the IT screens their own labels.
 */
export function auditFieldLabel(key: string, t: Translate, table?: string): string {
  const screen = own(TABLE_FIELD_LABEL_KEYS, `${table ? auditReadTable(table) : ''}.${key}`);
  const ownLabel = () => t(`auditLogs.fields.${key}`, { defaultValue: key });
  // A list of the IT landscape settings (kept on the tenant), titled as its screen titles it.
  const itList = table && auditReadTable(table) === 'tenants' && (allListIds as readonly string[]).includes(key);
  const label = screen
    ? t(screen.key, { defaultValue: screen.fallback, ...screen.values })
    : itList ? t(`it:pages.settings.lists.${key}.title`, { defaultValue: ownLabel() })
      : namesInheritedMember(key) ? key : ownLabel();
  return typeof label === 'string' && label.trim() ? label : key;
}

/** The labels of a field on one table (`<table>.<field>`), and their text when the key is missing. */
const TABLE_FIELD_LABEL_KEYS: Readonly<Record<string, { key: string; fallback: string; values?: Record<string, string> }>> = {
  // The fields of a job, as its window names them.
  'interface_jobs.name': { key: 'auditLogs.fields.job_name', fallback: 'Job name' },
  'interface_jobs.roles': { key: 'it:workspace.interface.instances.editor.roles', fallback: 'Role' },
  'interface_jobs.data_format': { key: 'auditLogs.fields.produced_format', fallback: 'Output format' },
  // A project's schedule constraints and its mode, as its property panel names them (another table's `deadline` is a decision's).
  'portfolio_projects.deadline': { key: 'portfolio:workspace.project.fields.deadline', fallback: 'Deadline' },
  'portfolio_projects.not_before': { key: 'portfolio:workspace.project.fields.notBefore', fallback: 'Not before' },
  'portfolio_projects.scheduling_mode': { key: 'portfolio:workspace.project.fields.schedulingMode', fallback: 'Teamwork' },
  // The fields of a costed line, as the lines editor names them; the fields the record history declares.
  'spend_round_inputs.quantity_unit': { key: 'ops:budgetTab.lines.unit', fallback: 'Unit' },
  'spend_round_inputs.unit_price': { key: 'ops:budgetTab.lines.unitPrice', fallback: 'Unit price' },
  'spend_round_inputs.price_basis': { key: 'ops:budgetTab.lines.priceFor', fallback: 'Price per' },
  'spend_round_inputs.frequency': { key: 'ops:budgetTab.lines.howOften', fallback: 'How often' },
  'spend_round_inputs.working_day_profile_name': { key: 'ops:budgetTab.lines.calendar', fallback: 'Calendar' },
  'spend_round_inputs.label': { key: 'ops:budgetTab.lines.description', fallback: 'Description' },
  'spend_round_inputs.sort': { key: 'auditLogs.fields.sort_order', fallback: 'Order' },
  'capex_round_inputs.quantity_unit': { key: 'ops:budgetTab.lines.unit', fallback: 'Unit' },
  'capex_round_inputs.unit_price': { key: 'ops:budgetTab.lines.unitPrice', fallback: 'Unit price' },
  'capex_round_inputs.price_basis': { key: 'ops:budgetTab.lines.priceFor', fallback: 'Price per' },
  'capex_round_inputs.frequency': { key: 'ops:budgetTab.lines.howOften', fallback: 'How often' },
  'capex_round_inputs.working_day_profile_name': { key: 'ops:budgetTab.lines.calendar', fallback: 'Calendar' },
  'capex_round_inputs.label': { key: 'ops:budgetTab.lines.description', fallback: 'Description' },
  'capex_round_inputs.sort': { key: 'auditLogs.fields.sort_order', fallback: 'Order' },
  // The budget operations, as the copy and the clearing screens name them.
  'spend_items.prorated': { key: 'ops:operations.copyBudget.prorated', fallback: 'Prorated' },
  'spend_items.from_lines': { key: 'auditLogs.fields.from_lines', fallback: 'Copied with its costed lines' },
  'spend_items.calendar_issues': { key: 'ops:operations.copyBudget.calendarNote', fallback: 'Calendar' },
  'capex_items.prorated': { key: 'ops:operations.copyBudget.prorated', fallback: 'Prorated' },
  'capex_items.from_lines': { key: 'auditLogs.fields.from_lines', fallback: 'Copied with its costed lines' },
  'capex_items.calendar_issues': { key: 'ops:operations.copyBudget.calendarNote', fallback: 'Calendar' },
  'spend_items.follow_up': { key: 'ops:operations.budgetColumns.followUp', fallback: 'Actuals' },
  'spend_items.landing': { key: 'ops:operations.budgetColumns.landing', fallback: 'Expected landing' },
  'capex_items.follow_up': { key: 'ops:operations.budgetColumns.followUp', fallback: 'Actuals' },
  'capex_items.landing': { key: 'ops:operations.budgetColumns.landing', fallback: 'Expected landing' },
  // The operation details every budget table declares (`OPERATION_FIELDS` of the record history).
  ...Object.fromEntries(['spend_items', 'capex_items', 'spend_versions', 'capex_versions', 'spend_allocations', 'capex_allocations'].flatMap((table) => [
    [`${table}.overwrite`, { key: 'ops:operations.copyBudget.overwrite', fallback: 'Overwrite existing data' }],
    [`${table}.copied`, { key: 'auditLogs.fields.copied_links', fallback: 'Copied to the new line' }],
    [`${table}.copy_scope`, { key: 'ops:operations.scope.label', fallback: 'Line type' }],
    [`${table}.copy_nature`, { key: 'auditLogs.fields.nature', fallback: 'Nature' }],
    [`${table}.copy_parts`, { key: 'ops:operations.copyBudget.partsLabel', fallback: 'To copy' }],
  ])),
  // What a dated type change copied to the new line, family by family.
  ...Object.fromEntries(['spend_items', 'capex_items'].flatMap((table) => [
    ['contacts', 'contacts', 'Contacts'], ['applications', 'applications', 'Applications'], ['assets', 'assets', 'Assets'],
    ['technologies', 'technologies', 'Technologies'], ['contracts', 'contracts', 'Contracts'],
    ['projects', 'portfolio_projects', 'Projects'], ['requests', 'portfolio_requests', 'Requests'],
  ].map(([family, name, fallback]) => [`${table}.copied_${family}`, { key: `auditLogs.tableNames.${name}`, fallback }]))),
  // A shared context profile and a library, as their settings dialogs name their fields.
  'ai_shared_context_profiles.lines': { key: 'agents:settings.sharedContextDialog.lines', fallback: 'Context lines' },
  'document_libraries.restricted_access': { key: 'knowledge:libraries.restrictedAccess', fallback: 'Restricted access' },
  'document_libraries.reader_user_ids': { key: 'knowledge:dialogs.editLibrary.fields.readers', fallback: 'Readers' },
  'document_libraries.writer_user_ids': { key: 'knowledge:dialogs.editLibrary.fields.writers', fallback: 'Writers' },
  'tenants.cidr': { key: 'it:pages.settings.columns.cidr', fallback: 'CIDR' },
  'tenants.vlan_number': { key: 'it:pages.settings.columns.vlan', fallback: 'VLAN' },
  'tenants.network_zone': { key: 'it:pages.settings.columns.networkZone', fallback: 'Network zone' },
  'technologies.vendor': { key: 'auditLogs.fields.vendor_id', fallback: 'Vendor' },
  // An asset's provider holds its hosting type (on premises, a cloud...), as the asset page labels it.
  'assets.provider': { key: 'it:workspace.asset.overview.hostingType', fallback: 'Hosting type' },
  // An asset and its hardware and support sheets, as the asset page labels their fields.
  'assets.kind': { key: 'it:workspace.asset.overview.assetType', fallback: 'Asset type' },
  'assets.is_cluster': { key: 'it:workspace.asset.meta.cluster', fallback: 'Cluster' },
  'assets.status': { key: 'it:workspace.asset.overview.lifecycle', fallback: 'Lifecycle' },
  'assets.notes': { key: 'it:workspace.asset.overview.description', fallback: 'Description' },
  'assets.location_id': { key: 'it:workspace.asset.overview.location', fallback: 'Location' },
  'assets.sub_location_id': { key: 'it:workspace.asset.overview.subLocation', fallback: 'Sub-location' },
  'assets.hostname': { key: 'it:workspace.asset.technical.hostname', fallback: 'Hostname' },
  'assets.go_live_date': { key: 'it:workspace.asset.overview.goLiveDate', fallback: 'Go-live date' },
  'assets.end_of_life_date': { key: 'it:workspace.asset.overview.endOfLifeDate', fallback: 'End-of-life date' },
  'asset_hardware_info.rack_location': { key: 'it:workspace.asset.hardware.rackLocation', fallback: 'Rack location' },
  'asset_hardware_info.rack_unit': { key: 'it:workspace.asset.hardware.rackUnit', fallback: 'Rack unit' },
  'asset_support_info.vendor_id': { key: 'it:workspace.asset.support.vendor', fallback: 'Vendor' },
  'asset_support_info.support_contract_id': { key: 'it:workspace.asset.support.supportContract', fallback: 'Support contract' },
  'asset_support_info.support_tier': { key: 'it:workspace.asset.support.supportTier', fallback: 'Support tier' },
  'asset_support_info.support_expiry': { key: 'it:workspace.asset.support.supportExpiry', fallback: 'Support expiry' },
  'installation_email_settings.provider': { key: 'admin:emailSettings.choice.label', fallback: 'Send through' },
  'scheduled_tasks.name': { key: 'admin:scheduledTasks.columns.name', fallback: 'Name' },
  'scheduled_tasks.cron_expression': { key: 'admin:scheduledTasks.columns.schedule', fallback: 'Schedule' },
  'portfolio_criteria.values': { key: 'portfolio:settings.scoring.dialog.scaleValues', fallback: 'Scale values (in order)' },
  // A validated roadmap version: its number, the planner's settings, its projects and the dates it changed.
  'portfolio_roadmap_versions.number': { key: 'auditLogs.fields.version', fallback: 'Version' },
  'portfolio_roadmap_versions.settings': { key: 'auditLogs.fields.roadmap_settings', fallback: 'Planning settings' },
  'portfolio_roadmap_versions.maxParallel': { key: 'auditLogs.fields.roadmap_max_parallel', fallback: 'Projects led at once per person' },
  'portfolio_roadmap_versions.allowPause': { key: 'auditLogs.fields.roadmap_allow_pause', fallback: 'Pause allowed to respect priorities' },
  'portfolio_roadmap_versions.countBusinessEffort': { key: 'auditLogs.fields.roadmap_count_business_effort', fallback: 'Business effort counted' },
  'portfolio_roadmap_versions.projects': { key: 'auditLogs.fields.roadmap_projects', fallback: 'Projects in the version' },
  'portfolio_roadmap_versions.changed': { key: 'auditLogs.fields.roadmap_dates_changed', fallback: 'Projects whose dates changed' },
  // An application, as its page labels its fields.
  'applications.criticality': { key: 'it:classification.business_criticality', fallback: 'Business criticality' },
  'applications.classification_justification': { key: 'it:classification.justification', fallback: 'Justification' },
  'applications.in_house': { key: 'it:applicationSoftware.markInHouse', fallback: 'Developed in house' },
  'applications.is_suite': { key: 'it:workspace.application.overview.canHaveChildApps', fallback: 'Can have child apps' },
  'applications.access_methods': { key: 'it:workspace.application.technical.accessMethods', fallback: 'Access methods' },
  'applications.go_live_date': { key: 'it:workspace.application.overview.goLiveDate', fallback: 'Go live date' },
  'applications.end_of_support_date': { key: 'it:workspace.application.overview.endOfSupport', fallback: 'End of support' },
  'applications.retired_date': { key: 'it:workspace.application.overview.retiredDate', fallback: 'Retired date' },
  'applications.predecessor_id': { key: 'it:workspace.application.overview.previousVersion', fallback: 'Previous version' },
  'applications.owners': { key: 'auditLogs.fields.owner_ids', fallback: 'Owners' },
  'applications.companies': { key: 'auditLogs.fields.company_ids', fallback: 'Companies' },
  'applications.departments': { key: 'auditLogs.tableNames.departments', fallback: 'Departments' },
  'interfaces.source_application_name': { key: 'auditLogs.fields.source_application_id', fallback: 'Source application' },
  'interfaces.target_application_name': { key: 'auditLogs.fields.target_application_id', fallback: 'Target application' },
  'interfaces.business_process_name': { key: 'auditLogs.fields.business_process_id', fallback: 'Business process' },
  'interfaces.middleware_application_names': { key: 'auditLogs.fields.middleware_application_ids', fallback: 'Middleware applications' },
  'portfolio_requests.origin_task': { key: 'auditLogs.fields.origin_task_id', fallback: 'Created from task' },
  'roles.is_built_in': { key: 'auditLogs.fields.system', fallback: 'Built-in' },
  'users.department': { key: 'auditLogs.fields.department_id', fallback: 'Department' },
  'users.data_access_mode': { key: 'admin:dataAccess.title', fallback: 'Data access' },
  // A line's own id in its legacy payload, a task's conversion, a sub-location order: the words the detail already uses.
  'spend_items.item_id': { key: 'auditLogs.fields.spend_item_id', fallback: 'Budget line' },
  'capex_items.item_id': { key: 'auditLogs.fields.spend_item_id', fallback: 'Budget line' },
  'tasks.converted_to_request_id': { key: 'auditLogs.fields.converted_to_request', fallback: 'Converted to request' },
  'location_sub_items.ordered_ids': { key: 'auditLogs.fields.order', fallback: 'Order' },
  // An AI model, as its dialog and the models list label it (`AdminAiModelsPage`).
  'ai_model_configs.endpoint_url': { key: 'admin:aiModels.dialog.endpoint', fallback: 'Server address' },
  'ai_model_configs.llm_timeout_ms': { key: 'admin:aiModels.dialog.timeout', fallback: 'Timeout (seconds)' },
  'ai_model_configs.price_input_eur_per_mtok': { key: 'admin:aiModels.dialog.priceInput', fallback: 'Cost input' },
  'ai_model_configs.price_output_eur_per_mtok': { key: 'admin:aiModels.dialog.priceOutput', fallback: 'Cost output' },
  'ai_model_configs.price_cache_read_eur_per_mtok': { key: 'admin:aiModels.dialog.priceCacheRead', fallback: 'Cache read cost' },
  'ai_model_configs.supports_vision': { key: 'admin:aiModels.dialog.visionLabel', fallback: 'Understands images' },
  'ai_model_configs.used_by': { key: 'admin:aiModels.columns.usedBy', fallback: 'Used by' },
  'ai_model_configs.chat': { key: 'admin:aiModels.usedByChat', fallback: AGENT_NAME, values: { agent: AGENT_NAME } },
  'ai_model_configs.validation_errors': { key: 'auditLogs.fields.provider_validation_codes', fallback: 'Provider validation errors' },
  // The built-in AI provider, as the platform page labels it (`PlatformAiPage`).
  'platform_ai_config.endpoint_url': { key: 'admin:platformAi.fields.endpointUrl', fallback: 'Endpoint URL' },
  'platform_ai_config.disclosure_name': { key: 'admin:platformAi.fields.disclosureName', fallback: 'Provider name shown to customers' },
  'platform_ai_config.disclosure_location': { key: 'admin:platformAi.fields.disclosureLocation', fallback: 'Where data is processed' },
  'platform_ai_config.rate_limit_tenant_per_minute': { key: 'admin:platformAi.fields.tenantRateLimit', fallback: 'Rate limit per organization / minute' },
  // The installation's AI limits, as their screen labels them (`AiInstallationBlocks`).
  'installation_ai_settings.chat_max_tokens': {
    key: 'admin:aiAdmin.limits.chatMaxTokens', fallback: 'Maximum length of an answer (tokens)', values: { agent: AGENT_NAME },
  },
  'installation_ai_settings.ticket_max_image_bytes': { key: 'admin:aiAdmin.limits.ticketMaxImageMb', fallback: 'Maximum size of a ticket image (MB)' },
  'accounts.nature': { key: 'auditLogs.fields.accountNature', fallback: 'Used for' },
  // The interface and connection pages both label it `workspace.connection.compliance.dataClass`.
  'interfaces.data_class': { key: 'it:workspace.connection.compliance.dataClass', fallback: 'Data class' },
  'connections.data_class': { key: 'it:workspace.connection.compliance.dataClass', fallback: 'Data class' },
  'interfaces.interface_type': { key: 'it:workspace.interface.fields.interfaceType', fallback: 'Interface type' },
  'interfaces.data_category': { key: 'it:workspace.interface.fields.dataCategory', fallback: 'Data category' },
  'cost_centers.owner_user_id': { key: 'auditLogs.fields.costCenterOwner', fallback: 'Budget holder' },
  'business_processes.parent_id': { key: 'master-data:businessProcesses.fields.parent', fallback: 'Parent process' },
  'users.job_title': { key: 'admin:userForm.fields.jobTitle', fallback: 'Job title' },
  'tasks.creator_id': { key: 'portfolio:workspace.task.sidebar.fields.requestor', fallback: 'Requestor' },
  // The fields of the settings and administration tables, named as the screen that edits them.
  'notification_preferences.timezone': { key: 'settings:notifications.weeklyReview.timezone', fallback: 'Timezone' },
  'ai_model_configs.reasoning_effort': { key: 'admin:aiModels.dialog.reasoningEffort', fallback: 'Reasoning effort' },
  'coa_templates.template_code': { key: 'admin:coaTemplates.columns.code', fallback: 'Code' },
  'coa_templates.template_name': { key: 'admin:coaTemplates.columns.name', fallback: 'Name' },
  'coa_templates.loaded_by_default': { key: 'admin:coaTemplates.columns.loadedByDefault', fallback: 'Loaded by default' },
  'coa_templates.is_global': { key: 'admin:coaTemplates.dialog.fields.allCountries', fallback: 'All countries' },
  'installation_ai_settings.ticket_max_images': { key: 'admin:aiAdmin.limits.ticketMaxImages', fallback: 'Images analysed per ticket' },
  'platform_ai_config.rate_limit_user_per_hour': { key: 'admin:platformAi.fields.userRateLimit', fallback: 'Rate limit per person / hour' },
  'platform_ai_plan_limits.monthly_message_limit': {
    key: 'admin:platformAi.planLimits.monthlyLimit', fallback: 'Monthly messages included per organization',
  },
  'portfolio_activities.decision_outcome': { key: 'portfolio:activity.form.fields.decisionOutcome', fallback: 'Decision outcome' },
  'portfolio_activities.context': { key: 'portfolio:activity.form.fields.contextMeeting', fallback: 'Context / meeting' },
  'portfolio_criteria.weight': { key: 'portfolio:settings.scoring.dialog.weight', fallback: 'Weight' },
  'portfolio_criteria.inverted': { key: 'portfolio:settings.scoring.chips.inverted', fallback: 'Inverted' },
  'portfolio_criteria.triggers_mandatory_bypass': { key: 'portfolio:settings.scoring.dialog.mandatory', fallback: 'Mandatory' },
  'portfolio_phase_templates.items': { key: 'portfolio:settings.phaseTemplates.dialog.phases', fallback: 'Phases' },
  'portfolio_phase_templates.has_milestone': { key: 'portfolio:settings.phaseTemplates.dialog.milestone', fallback: 'Milestone' },
  'portfolio_phase_templates.milestone_name': {
    key: 'portfolio:settings.phaseTemplates.dialog.milestoneNamePlaceholder', fallback: 'Milestone name',
  },
  'tenants.entra_tenant_id': { key: 'admin:auth.entra.tenantId', fallback: 'Directory (tenant) ID' },
  // The workspace's OpenID Connect settings, named as their card names them.
  'tenant_oidc_settings.display_name': { key: 'admin:auth.oidc.displayName', fallback: 'Name shown on the button' },
  'tenant_oidc_settings.issuer': { key: 'admin:auth.oidc.issuer', fallback: 'Server address' },
  'tenant_oidc_settings.client_id': { key: 'admin:auth.oidc.clientId', fallback: 'Client ID' },
  'tenant_oidc_settings.scopes': { key: 'admin:auth.oidc.scopes', fallback: 'Scopes' },
  'tenant_oidc_settings.email_claim': { key: 'admin:auth.oidc.emailClaim', fallback: 'Email field' },
  'tenant_oidc_settings.require_verified_email': { key: 'admin:auth.oidc.requireVerifiedEmail', fallback: 'Accept verified email addresses only' },
  // The installation's Microsoft application, named as its card on the Authentication page names it.
  'installation_entra_settings.client_id': { key: 'admin:auth.application.clientId', fallback: 'Application (client) ID' },
  'installation_entra_settings.authority': { key: 'admin:auth.application.authority', fallback: 'Authority' },
  'installation_entra_settings.redirect_uri': { key: 'admin:auth.application.redirectUri', fallback: 'Redirect URI' },
  // The Netbox matches, named as the Netbox page names its sections, and the places of GLPI as its card does.
  'ai_adapter_configs.role_map': { key: 'it:pages.netbox.mappings.roles', fallback: 'Netbox roles' },
  'ai_adapter_configs.site_map': { key: 'it:pages.netbox.mappings.sites', fallback: 'Netbox sites' },
  'ai_adapter_configs.glpi_site_map': { key: 'it:pages.settings.glpi.places', fallback: 'Locations in GLPI' },
  'ai_adapter_configs.os_map': { key: 'it:pages.netbox.mappings.operatingSystems', fallback: 'Operating systems' },
  'ai_adapter_configs.cluster_map': { key: 'it:pages.netbox.mappings.clusters', fallback: 'Clusters' },
  'ai_adapter_configs.cluster_names': { key: 'it:pages.netbox.mappings.columns.netboxCluster', fallback: 'Netbox cluster' },
  'ai_adapter_configs.declined_roles': { key: 'it:pages.netbox.mappings.declinedRoles', fallback: 'Roles not imported' },
  'ai_adapter_configs.declined_sites': { key: 'it:pages.netbox.mappings.declinedSites', fallback: 'Sites not imported' },
  'ai_adapter_configs.declined_operating_systems': { key: 'it:pages.netbox.mappings.declinedOperatingSystems', fallback: 'Operating systems not matched' },
  'ai_adapter_configs.declined_clusters': { key: 'it:pages.netbox.mappings.declinedClusters', fallback: 'Clusters not matched' },
};

/** The fields whose keys are table names (`<table>.<field>`): a workspace reset's count of rows per table emptied. */
const TABLE_KEYED_FIELDS = new Set(['tenants_admin.purged_tables']);

/**
 * The maps keyed by another system's data (`<table>.<field>`): the Netbox matches, keyed by the
 * names Netbox gives its roles, sites, platforms and clusters. A line keeps that name for label,
 * and its value reads as the map's field (an asset type for a role).
 */
const DATA_KEYED_FIELDS = new Set(['role_map', 'site_map', 'glpi_site_map', 'os_map', 'cluster_map', 'cluster_names'].map((field) => `ai_adapter_configs.${field}`));

/** The map that names the keys of a map keyed by data: the Netbox name of each matched cluster. */
const DATA_KEY_NAMES: Readonly<Record<string, string>> = { 'ai_adapter_configs.cluster_map': 'cluster_names' };

/** The key of a line of a map keyed by data (`cluster_map › 12`), when the row is one. */
function dataKeyOf(row: AuditFieldRow, table: string, field: string): string | null {
  const [first, key] = row.path ?? [];
  return first && 'field' in first && first.field === field && key && 'field' in key && DATA_KEYED_FIELDS.has(`${table}.${field}`) ? key.field : null;
}

/**
 * The lines of a map keyed by data: a value reads as the map's own field, and a key by the name the
 * payload gives it elsewhere with its own number (a cluster: "Prod cluster (12)"), else as stored.
 * A line of the names that only repeats a matched cluster's name is left out; a renamed one stays.
 */
function dataKeyedRows(
  rows: AuditFieldRow[], row: AuditFieldRow, all: AuditFieldRow[], table: string, payloads: Record<string, unknown>[],
): AuditFieldRow[] {
  const first = row.path?.[0];
  if (!first || !('field' in first) || !row.path?.[1] || !DATA_KEYED_FIELDS.has(`${table}.${first.field}`)) return [...rows, row];
  // A line of the names map: the map whose keys it names.
  const mapField = Object.entries(DATA_KEY_NAMES).find(([map, names]) => map.startsWith(`${table}.`) && names === first.field)?.[0].slice(table.length + 1);
  if (mapField) {
    const key = dataKeyOf(row, table, first.field);
    const renamed = row.before != null && row.after != null;
    if (key && !renamed && all.some((other) => dataKeyOf(other, table, mapField) === key)) return rows;
    return [...rows, { ...row, field: first.field }];
  }
  const key = dataKeyOf(row, table, first.field);
  const namesField = own(DATA_KEY_NAMES, `${table}.${first.field}`);
  const name = key && namesField
    ? payloads.map((payload) => payload[namesField]).map((names) => (isPlainObject(names) && typeof names[key] === 'string' ? names[key].trim() : '')).find(Boolean)
    : '';
  const [, , ...rest] = row.path;
  return [...rows, { ...row, field: first.field, ...(name ? { path: [first, { item: `${name} (${key})` }, ...rest] } : {}) }];
}

/** The separator of a nested row's label segments. */
export const AUDIT_PATH_SEPARATOR = ' › ';

/**
 * The label of a row: its field's label, or the segments of a nested value joined (`Labels › Budget`).
 * A segment that is an id is never shown: the record the API names (`referencedRecords`), else "Identifier".
 */
/** An object keyed by ids that changed, read as the sentence its History tab says (`criteria_values`). */
const ID_KEYED_CHANGED_TEXTS: Readonly<Record<string, string>> = { criteria_values: 'auditLogs.history.texts.criteriaValuesChanged' };

export function auditRowLabel(
  row: Pick<AuditFieldRow, 'key' | 'path'> & { flag?: boolean },
  t: Translate,
  referencedRecords?: AuditValueContext['referencedRecords'],
  table?: string,
): string {
  const changedText = row.flag && row.path?.length === 1 && 'field' in row.path[0] ? own(ID_KEYED_CHANGED_TEXTS, row.path[0].field) : undefined;
  if (changedText) return t(changedText);
  if (!row.path) return auditFieldLabel(row.key, t, table);
  const right = roleRightOfPath(row.path);
  if (right) return moduleRightLabel(t as unknown as TFunction, right);
  const path = row.path;
  // A record a path names: its reference and name, its kind when the reader may not name it (as its
  // value reads), the word that it was deleted; never "Identifier" when the API answered for it.
  const pathRecordText = (id: string, fallback: string): string => {
    const record = referencedRecords?.[id.toLowerCase()];
    if (record && 'hidden' in record) {
      return t(`auditLogs.history.unnamed.${record.kind}`, { defaultValue: t('auditLogs.history.unnamed.record') });
    }
    if (record && 'deleted' in record) return t('auditLogs.values.deletedRecord');
    const name = record && 'name' in record ? [record.ref, record.name].filter(Boolean).join(' ') : '';
    return name || fallback || t('auditLogs.values.identifier');
  };
  return path
    .map((segment, index) => {
      const parent = index > 0 ? path[index - 1] : undefined;
      // A map keyed by table names (the tables a workspace reset emptied): each table as the log names it.
      if ('field' in segment && parent && 'field' in parent && TABLE_KEYED_FIELDS.has(`${table ?? ''}.${parent.field}`)) {
        return auditTableFilterLabel(segment.field, t);
      }
      if ('field' in segment && parent && 'field' in parent && DATA_KEYED_FIELDS.has(`${table ?? ''}.${parent.field}`)) return segment.field;
      if ('field' in segment) return isIdKey(segment.field) ? pathRecordText(segment.field, '') : auditFieldLabel(segment.field, t, table);
      const lineNumber = segment.position ? t('ops:operations.copyBudget.lineNumber', { n: segment.position }) : '';
      if (!isIdKey(segment.item)) return segment.item || lineNumber;
      return pathRecordText(segment.item, lineNumber);
    })
    .join(AUDIT_PATH_SEPARATOR);
}

/** The field that reads a row's value: a nested value's own field, else the row's key. */
export function auditRowField(row: Pick<AuditFieldRow, 'key' | 'field'>): string {
  return row.field ?? row.key;
}

/**
 * The order of an entry's fields, in the audit log and in a record's History alike: alphabetical on
 * their label, in the reader's language. Accents and case do not change it, and two fields of one
 * label follow their key.
 */
export function sortByFieldLabel<T>(items: readonly T[], locale: string, read: (item: T) => { label: string; key: string }): T[] {
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return items
    .map((item) => ({ item, ...read(item) }))
    .sort((a, b) => collator.compare(a.label, b.label) || a.key.localeCompare(b.key))
    .map(({ item }) => item);
}

export function sortAuditFields(fields: AuditFields, t: Translate, locale: string, table?: string): AuditFields {
  return { ...fields, rows: sortByFieldLabel(fields.rows, locale, (row) => ({ label: auditRowLabel(row, t, undefined, table), key: row.key })) };
}

/**
 * The ids of a link entry's row are records: named by reference and name, a withheld one by its
 * kind (the History tab's word, "a technology"), a missing one as deleted.
 */
function linkedRecordsText(ids: unknown[], context: AuditValueContext): AuditValue {
  if (ids.length === 0) return { text: DASH };
  const texts = ids.map((id) => {
    const record = typeof id === 'string' ? context.linkedRecords?.[id.toLowerCase()] : undefined;
    if (!record) return context.t('auditLogs.values.deletedRecord');
    if ('hidden' in record) {
      return context.t(`auditLogs.history.unnamed.${record.kind}`, { defaultValue: context.t('auditLogs.history.unnamed.record') });
    }
    return [record.ref, record.name].filter(Boolean).join(' ') || context.t('auditLogs.values.deletedRecord');
  });
  const text = texts.join('\n');
  return { text, title: texts.join(', ') };
}

/** The payload the detail reads around a value: the after side wins, the before side fills what it no longer holds. */
export function auditSnapshot(row: AuditPayloadRow | null | undefined): Record<string, unknown> {
  const before = isPlainObject(row?.before_json) ? row.before_json : {};
  const after = isPlainObject(row?.after_json) ? row.after_json : {};
  return { ...before, ...after };
}

export function isUserIdField(field: string): boolean {
  return USER_ID_FIELDS.has(field) || field.endsWith('_user_id') || field.endsWith('_user_ids');
}

function storedTextRef(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text || null;
}

/** The business reference of the audited record (T-4, APP-12, AST-31…), when the payload has one. */
export function auditRecordRef(row: AuditPayloadRow | null | undefined): string | null {
  if (!row) return null;
  const table = auditReadTable(String(row.table_name || ''));
  const type = own(RECORD_ITEM_TYPES, table);
  const textField = own(RECORD_TEXT_FIELDS, table);
  for (const snapshot of [row.after_json, row.before_json]) {
    if (!isPlainObject(snapshot)) continue;
    const itemNumber = snapshot.item_number;
    if (type && (typeof itemNumber === 'number' || typeof itemNumber === 'string') && itemNumber !== '' && Number.isFinite(Number(itemNumber))) {
      return formatItemRef(type, Number(itemNumber));
    }
    const ref = textField ? storedTextRef(snapshot[textField]) : null;
    if (ref) return ref;
  }
  return null;
}

/** The fields that name a record in its own payload, in the order they are tried. */
const RECORD_NAME_FIELDS = ['name', 'product_name', 'title', 'label', 'display_name'] as const;

/** The AI providers, by the names the models dialog gives them (`label` of each provider adapter). */
const AI_PROVIDER_NAMES: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI', ollama: 'Ollama' };

/** The card networks, by their own names. */
const CARD_BRAND_NAMES: Record<string, string> = {
  visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', cartes_bancaires: 'Cartes Bancaires', discover: 'Discover', jcb: 'JCB', unionpay: 'UnionPay', diners: 'Diners Club',
};

/** The system an integration connection links to, as its connection card names it (`provider_key`). */
const CONNECTED_SYSTEM_NAMES: Record<string, string> = { glpi: 'GLPI', prtg: 'PRTG', netbox: 'Netbox' };

function trimmedText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** The record's name as its own payload holds it: a name field, a person's name, or the connected system. */
function payloadRecordName(row: AuditPayloadRow): string | null {
  // An entry about the workspace itself names no record, as its settings entries do: its name,
  // when the entry changes it, is a field of the detail.
  if (row.table_name === 'tenants') return null;
  for (const snapshot of [row.after_json, row.before_json]) {
    if (!isPlainObject(snapshot)) continue;
    for (const field of RECORD_NAME_FIELDS) {
      const text = trimmedText(snapshot[field]);
      if (text && !UUID_PATTERN.test(text)) return text;
    }
    if (row.table_name === 'users') {
      const person = [trimmedText(snapshot.first_name), trimmedText(snapshot.last_name)].filter(Boolean).join(' ');
      if (person) return person;
      const email = trimmedText(snapshot.email);
      if (email) return email;
    }
    const system = trimmedText(snapshot.provider_key);
    if (system) return own(CONNECTED_SYSTEM_NAMES, system.toLowerCase()) ?? system;
  }
  return null;
}

/**
 * The record header: the business reference, else the record's name (its payload, or the API's
 * `referenced_records`), else nothing. The id stays in the raw data.
 */
export function auditRecordLabel(
  row: (AuditPayloadRow & {
    referenced_records?: Readonly<Record<string, AuditReferencedRecord>>;
    record_parent?: AuditReferencedRecord;
  }) | null | undefined,
  t: Translate,
): { text: string } | null {
  if (!row) return null;
  // A child row (a person's roles, a project's phase) is about the record it belongs to.
  const parent = row.record_parent;
  if (parent && 'ref' in parent) {
    const text = [parent.ref, parent.name].filter(Boolean).join(' ');
    if (text) return { text };
  }
  const served = row.record_id ? row.referenced_records?.[row.record_id.toLowerCase()] : undefined;
  const named = served && 'ref' in served ? served : undefined;
  // The reference and the name, as a link value reads (`SUP-36 Orange Business`): the payload's own
  // first, read by every reader of the log; the API's under the reader's rights.
  const text = [auditRecordRef(row) ?? named?.ref, payloadRecordName(row) ?? named?.name].filter(Boolean).join(' ');
  if (text) return { text };
  if ((served && 'deleted' in served) || (parent && 'deleted' in parent)) return { text: t('auditLogs.values.deletedRecord') };
  return null;
}

/** An id the API named for this entry: its reference and name, or the word that it was deleted. */
function referencedText(context: AuditValueContext, id: string): AuditValue | null {
  const record = context.referencedRecords?.[id.toLowerCase()];
  if (!record) return null;
  if ('deleted' in record) return { text: context.t('auditLogs.values.deletedRecord'), secondary: true };
  // A record the reader may not name: its kind, as the linked records and the history name it.
  if ('hidden' in record) {
    return { text: context.t(`auditLogs.history.unnamed.${record.kind}`, { defaultValue: context.t('auditLogs.history.unnamed.record') }), secondary: true };
  }
  // A task type that keeps its shipped name reads in the reader's language, as the task screens show it.
  const name = record.code && record.name ? taskTypeLabel(record.name, record.code, context.locale.slice(0, 2) as CatalogLocale) : record.name;
  const text = [record.ref, name].filter(Boolean).join(' ');
  // A deployment among several of its environment: its application, then its label.
  if (record.deployment) {
    return { text: [text, deploymentLabelFull(context.t, { ...record.deployment, alone: false })].filter(Boolean).join(' · ') };
  }
  return text ? { text } : null;
}

function identifier(context: AuditValueContext, id: string): AuditValue {
  return { text: context.t('auditLogs.values.identifier'), title: id, secondary: true };
}

/**
 * A readable neighbour of an id in the same payload (`supplier_id` → `supplier_name`), if any, or
 * the name the entry kept hidden beside it (`__category_name`, for a record deleted with it).
 */
function neighbourName(snapshot: unknown, field: string): string | null {
  if (!isPlainObject(snapshot) || !field.endsWith('_id')) return null;
  const base = field.slice(0, -3);
  for (const key of [`__${base}_name`, ...['_name', '_label', '_title', '_ref', '_reference', ''].map((suffix) => `${base}${suffix}`)]) {
    const value = snapshot[key];
    if (typeof value === 'string' && value.trim() && !UUID_PATTERN.test(value.trim())) return value.trim();
  }
  return null;
}

function dateText(value: string, locale: string): string | null {
  if (DATE_ONLY_PATTERN.test(value)) return formatShortDate(value, locale) || null;
  // A UTC midnight is a date, not a time that shifts with the reader's timezone.
  if (MIDNIGHT_UTC_PATTERN.test(value)) {
    return formatShortDate(value.slice(0, 10), locale) || null;
  }
  if (DATE_TIME_PATTERN.test(value)) return formatShortDateTime(value, locale) || null;
  return null;
}

function screenLabel(context: AuditValueContext, key: string): string | null {
  // A key built from the data never reaches a member every object inherits (`constructor`, `__proto__`).
  if (namesInheritedMember(key)) return null;
  const value = context.t(key, { defaultValue: '' });
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text === key) return null;
  return text;
}

/**
 * Snake case as stored, camelCase as the IT enum keys name it. Status keys stay snake case, and so
 * do the catalog lists whose locale keys are the stored codes (`interface_type`, `data_category`, entity codes) and
 * the classification catalog's `{ label, description }` rows (`data_class`).
 */
function enumerationCode(field: string, code: string): string {
  if (field === 'status' || field === 'lifecycle' || field === 'vulnerability_state'
    || field === 'data_class' || field === 'interface_type' || field === 'data_category' || field === 'compliance_state'
    || field === 'source_entity_code' || field === 'destination_entity_code' || field === 'equipment_entity_code'
    || field === 'access_methods' || field === 'phase_status' || field === 'milestone_status'
    || field === 'provider_validation_codes') return code;
  return code.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

/**
 * The values of one table's field (`<table>.<field>`), named as the screen that shows them: a key
 * prefix the code completes (as stored, then in camelCase; `{code}` stands for it inside a key), or
 * the key of each code. A code it does not name goes on to the shared enumerations.
 */
const TABLE_FIELD_ENUM_KEYS: Readonly<Record<string, string | Readonly<Record<string, string>>>> = {
  // The vulnerability settings of the IT settings, in the words of their tab.
  'tenants.operating_systems': { when_known: 'it:pages.settings.vulnerabilities.operatingSystemsOptions.when_known', always: 'it:pages.settings.vulnerabilities.operatingSystemsOptions.always', never: 'it:pages.settings.vulnerabilities.operatingSystemsOptions.never' },
  'tenants.mail_min_severity': 'it:pages.vulnerabilities.severities',
  // A costed line's unit, price basis and frequency, in the words of the lines editor.
  'spend_round_inputs.quantity_unit': 'ops:budgetTab.lines.unitNames',
  'spend_round_inputs.price_basis': 'ops:budgetTab.lines.basis',
  'spend_round_inputs.frequency': 'ops:budgetTab.lines.frequency',
  'capex_round_inputs.quantity_unit': 'ops:budgetTab.lines.unitNames',
  'capex_round_inputs.price_basis': 'ops:budgetTab.lines.basis',
  'capex_round_inputs.frequency': 'ops:budgetTab.lines.frequency',
  // The ends of an interface leg, as its Flow tab names them, and the shipped labels of the leg's
  // and the binding's catalog codes (the workspace's own label first, through the catalog).
  'interface_legs.from_role': { source: 'it:workspace.interface.flow.source', target: 'it:workspace.interface.flow.target', middleware: 'it:workspace.interface.flow.middleware' },
  'interface_legs.to_role': { source: 'it:workspace.interface.flow.source', target: 'it:workspace.interface.flow.target', middleware: 'it:workspace.interface.flow.middleware' },
  'interface_legs.trigger_type': 'it:catalogDefaults.interfaceTriggerTypes',
  'interface_bindings.trigger_type': 'it:catalogDefaults.interfaceTriggerTypes',
  'interface_jobs.trigger_type': 'it:catalogDefaults.interfaceTriggerTypes',
  'interface_jobs.data_format': 'it:catalogDefaults.interfaceFormats',
  'interface_jobs.integration_pattern': 'it:catalogDefaults.interfacePatterns',
  'interface_jobs.authentication_mode': 'it:catalogDefaults.interfaceAuthModes',
  'interface_jobs.roles': { extract: 'it:enums.legType.extract', transform: 'it:enums.legType.transform', load: 'it:enums.legType.load' },
  'interface_legs.data_format': 'it:catalogDefaults.interfaceFormats',
  'interface_bindings.produced_format': 'it:catalogDefaults.interfaceFormats',
  'interface_shared_configs.produced_format': 'it:catalogDefaults.interfaceFormats',
  'interface_legs.integration_pattern': 'it:catalogDefaults.interfacePatterns',
  'interface_bindings.integration_pattern': 'it:catalogDefaults.interfacePatterns',
  'interface_bindings.authentication_mode': 'it:catalogDefaults.interfaceAuthModes',
  'interface_shared_legs.trigger_type': 'it:catalogDefaults.interfaceTriggerTypes',
  'interface_shared_legs.data_format': 'it:catalogDefaults.interfaceFormats',
  'interface_shared_legs.integration_pattern': 'it:catalogDefaults.interfacePatterns',
  'interface_shared_configs.authentication_mode': 'it:catalogDefaults.interfaceAuthModes',
  // A project's phases and milestones, named as the project's timeline names them.
  'portfolio_project_phases.status': 'portfolio:statuses.phase',
  'portfolio_project_milestones.status': 'portfolio:statuses.milestone',
  'assets.admin_zone': 'it:catalogDefaults.adminZones',
  'technologies.admin_zone': 'it:catalogDefaults.adminZones',
  'assets.domain': 'it:catalogDefaults.domains',
  // A contract's requirement and its state, as its Requirements section names them.
  'contract_compliance_items.requirement': 'ops:contracts.compliance.requirements',
  'contract_compliance_items.state': 'ops:contracts.compliance.states',
  // A person's account type, as the users list names it.
  // A person's account type and status, as the users grid names them.
  'users.external_auth_provider': 'users.accountType',
  'users.status': 'users.status',
  'asset_relations.relation_type': { contains: 'it:workspace.asset.relations.contains', depends_on: 'it:workspace.asset.relations.dependsOn' },
  'ai_adapter_configs.default_environment': 'it:enums.environment',
  // The run of "Copy budget columns" that wrote a budget row: its line type, the nature, the parts.
  ...Object.fromEntries(['spend_items', 'capex_items', 'spend_versions', 'capex_versions', 'spend_allocations', 'capex_allocations'].flatMap((table) => [
    [`${table}.copy_scope`, 'ops:operations.scope'],
    [`${table}.copy_nature`, 'auditLogs.values.nature'],
    [`${table}.copy_parts`, { amounts: 'ops:operations.copyBudget.amounts', allocations: 'ops:operations.copyBudget.allocations' }],
  ])),
  // A line's former CAPEX fields, kept by its older entries.
  'spend_items.ppe_type': 'auditLogs.values.ppeType',
  'capex_items.ppe_type': 'auditLogs.values.ppeType',
  'spend_items.investment_type': 'auditLogs.values.investmentType',
  'capex_items.investment_type': 'auditLogs.values.investmentType',
  'spend_items.priority': 'auditLogs.values.capexPriority',
  'capex_items.priority': 'auditLogs.values.capexPriority',
  'application_links.purpose': 'auditLogs.values.linkPurpose',
  'technology_vulnerabilities.state': 'auditLogs.values.vulnerabilityState',
  'inventory_software.decision_maker': 'auditLogs.values.inventoryDecider',
  'inventory_software.state': 'auditLogs.values.inventoryState',
  'inventory_servers.decision_maker': 'auditLogs.values.inventoryDecider',
  'inventory_servers.state': 'auditLogs.values.inventoryState',
  'inventory_differences.difference': 'auditLogs.values.inventoryDifference',
  'inventory_differences.answer': 'auditLogs.values.inventoryAnswer',
  'inventory_differences.environment': 'it:enums.environment',
  'technology_vulnerabilities.match_basis': 'auditLogs.values.matchBasis',
  'technology_vulnerabilities.verdict_source': 'it:pages.vulnerabilities.feeds.badge',
  'users.data_access_mode': { all: 'auditLogs.dataAccess.allData', limited: 'auditLogs.dataAccess.limitedTo' },
  'ai_api_keys.credential_kind': 'admin:aiAdmin.keys.kinds',
  'ai_api_keys.mcp_max_effect': 'auditLogs.values.mcpMaxEffect',
  'ai_api_keys.revocation_reason': 'auditLogs.values.revocationReason',
  'ai_api_keys.authentication': 'auditLogs.values.authentication',
  'ai_api_keys.reason': 'auditLogs.values.keyRefusal',
  'ai_api_keys.oauth': 'auditLogs.values.oauthGrant',
  'ai_model_configs.reasoning_effort': 'admin:aiModels.dialog.reasoningEffortValues',
  'ai_model_configs.validation_errors': 'admin:aiAdmin.provider.validationCodes',
  // The scope of a chart, as the charts page shows its coverage: all countries, or its country.
  'chart_of_accounts.scope': { GLOBAL: 'master-data:coa.coverage.allCountries', COUNTRY: 'auditLogs.fields.country' },
  // How a plan is paid, as the billing page names it: by card, or by bank transfer on an invoice.
  'subscriptions.payment_mode': 'admin:billing.subscription.values',
  'subscriptions.subscription_type': 'admin:billing.subscription.values',
  'subscriptions.collection_method': { charge_automatically: 'admin:billing.subscription.values.card', send_invoice: 'admin:billing.subscription.values.bankTransfer' },
  'tenants_plan.payment_mode': 'admin:billing.subscription.values',
  'tenants_plan.subscription_type': 'admin:billing.subscription.values',
  'tenants_plan.collection_method': { charge_automatically: 'admin:billing.subscription.values.card', send_invoice: 'admin:billing.subscription.values.bankTransfer' },
  'ai_model_configs.status': { archived: 'admin:aiModels.archivedChip' },
  'ai_shared_context_profiles.status': { archived: 'agents:sharedContext.archived' },
  'allocation_rules.method': 'auditLogs.values.allocationMethod',
  // The rate sources, as the currency page names them under each rate.
  'currency_rate_sets.source': {
    'exchangerateapi-spot': 'ops:operations.currency.liveSpot',
    'world-bank-quarterly': 'ops:operations.currency.quarterlyAvg',
    'world-bank-forward': 'ops:operations.currency.forwardEstimate',
    'world-bank-annual': 'ops:operations.currency.annualAvg',
  },
  'onboarding.step_key': 'common:onboarding.firstSteps.steps.{code}.title',
  'portfolio_activities.type': 'portfolio:activity.labels',
  'portfolio_activities.decision_outcome': 'portfolio:statuses.decisionOutcome',
  'portfolio_team_member_configs.manager_source': {
    manual: 'auditLogs.values.managerSource.manual',
    entra: 'portfolio:workspace.contributor.values.fromEntra',
  },
  'subscriptions.status': 'admin:billing.statuses',
  'subscriptions.latest_invoice_status': 'admin:billing.invoiceStatuses',
  'subscriptions.payment': 'admin:billing.invoiceStatuses',
  'subscriptions.interval': 'admin:billing.subscription.values',
  'tenants_plan.status': 'admin:billing.statuses',
  'tenants_plan.latest_invoice_status': 'admin:billing.invoiceStatuses',
  'tenants.interval': 'admin:billing.subscription.values',
  'tenants.payment_path': { card: 'admin:billing.subscription.values.card', transfer: 'admin:billing.subscription.values.bankTransfer' },
  'tenants.sso_provider': { entra: 'admin:auth.entra.title', oidc: 'admin:auth.oidc.title', none: 'auditLogs.values.ssoProvider.none' },
  'tenants_admin.status': 'admin:tenants.statuses',
  'ai_adapter_configs.role_map': 'auditLogs.values.assetKind',
  // What a workspace reset did with the default chart of accounts.
  'tenants_admin.chart_of_accounts': 'auditLogs.values.defaultChart',
};

function tableEnumLabel(keys: string | Readonly<Record<string, string>>, code: string, context: AuditValueContext): string | null {
  if (typeof keys !== 'string') return Object.prototype.hasOwnProperty.call(keys, code) ? screenLabel(context, keys[code]) : null;
  if (keys.includes('{code}')) return screenLabel(context, keys.replace('{code}', code));
  const camel = code.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
  return screenLabel(context, `${keys}.${code}`) ?? (camel === code ? null : screenLabel(context, `${keys}.${camel}`));
}

/** The numbers a screen shows in another unit than stored (`<table>.<field>`): the ticket image size in MB. */
const SHOWN_SCALES: Readonly<Record<string, number>> = {
  'installation_ai_settings.ticket_max_image_bytes': 1024 * 1024,
  // A model's timeout, stored in milliseconds, entered in seconds.
  'ai_model_configs.llm_timeout_ms': 1000,
};

/** The numbers a screen shows with their unit (`<table>.<field>`): the key that writes the figure with it, as `count`. */
const SHOWN_UNITS: Readonly<Record<string, string>> = {
  // A contributor's project availability, in days per month ("7.5 d/mo").
  'portfolio_team_member_configs.project_availability': 'portfolio:workspace.contributor.values.daysPerMonthShort',
};

/** A figure with the unit its screen shows it with, when it has one. */
function withShownUnit(text: string, field: string, context: Pick<AuditValueContext, 't' | 'table'>): string {
  const key = own(SHOWN_UNITS, `${context.table ? auditReadTable(context.table) : ''}.${field}`);
  if (!key) return text;
  const shown = context.t(key, { count: text, defaultValue: '' });
  return typeof shown === 'string' && shown.trim() && shown !== key ? shown : text;
}

/** The durations stored in seconds that a screen shows in its largest whole unit: 7200 is "2 hours". */
const SHOWN_DURATIONS = new Set(['session_idle_seconds', 'password_reset_link_seconds', 'invitation_link_seconds'].map((field) => `installation_security_settings.${field}`));
const DURATION_UNIT_SECONDS = [['days', 86_400], ['hours', 3600], ['minutes', 60], ['seconds', 1]] as const;

/** The fields whose stored integer is a code (the weekly review's day, `<table>.<field>`). */
const INTEGER_CODE_FIELDS = new Set(['notification_preferences.weekly_review_day']);

/**
 * Whether a field's value is a code the detail names (a catalog, a table's or a shared enumeration,
 * an integer code): the audit detail coverage test checks that every such value reads in words.
 */
export function auditEnumeratedField(field: string, table: string | undefined): boolean {
  const read = table ? auditReadTable(table) : '';
  return auditCatalogList(field, read || undefined) !== null
    || Object.prototype.hasOwnProperty.call(TABLE_FIELD_ENUM_KEYS, `${read}.${field}`)
    || Object.prototype.hasOwnProperty.call(ENUM_GROUPS, field)
    || INTEGER_CODE_FIELDS.has(`${read}.${field}`);
}

/** The columns a budget operation names on a line (`sourceColumn`, `destinationColumn`, `column`), as the operations screens name them. */
const OPERATION_COLUMN_FIELDS = new Set(['sourceColumn', 'destinationColumn', 'column']);
const BUDGET_LINE_AUDIT_TABLES = new Set(['spend_items', 'capex_items']);

/** Codes of a list the same settings hold (`<table>.<field>` to the list): a subnet's network zone, by the IT settings' zones. */
const SNAPSHOT_LIST_CODES: Readonly<Record<string, string>> = { 'tenants.network_zone': 'networkSegments' };

/** The label of a code in the list of the entry's own settings that holds it, or null. */
function snapshotListLabel(field: string, code: string, context: AuditValueContext): string | null {
  const name = own(SNAPSHOT_LIST_CODES, `${context.table ?? ''}.${field}`);
  const list = name && isPlainObject(context.snapshot) ? context.snapshot[name] : undefined;
  if (!Array.isArray(list)) return null;
  const found = list.find((option) => isPlainObject(option) && option.code === code) as Record<string, unknown> | undefined;
  return found ? trimmedText(found.label) || null : null;
}

/** The screen label of a known enumeration, or null so an unknown code stays as stored. */
function enumerationLabel(field: string, code: string, context: AuditValueContext): string | null {
  const listed = snapshotListLabel(field, code, context);
  if (listed) return listed;
  if (OPERATION_COLUMN_FIELDS.has(field) && BUDGET_LINE_AUDIT_TABLES.has(context.table ?? '')) {
    const key = own(EXPORT_COLUMN_LABEL_KEYS, code);
    return key ? screenLabel(context, key) : null;
  }
  // A tenant catalog code: the tenant's own label first, as the screen shows it, then the shipped one.
  const catalog = auditCatalogList(field, context.table);
  const tenantLabel = catalog ? context.catalogLabel?.(catalog, code) : null;
  if (tenantLabel) return tenantLabel;
  const tableEnum = own(TABLE_FIELD_ENUM_KEYS, `${context.table ?? ''}.${field}`);
  if (tableEnum) {
    const label = tableEnumLabel(tableEnum, code, context);
    if (label) return label;
  }
  // The classification catalog nests each code under `label`/`description`; the other groups map
  // the code straight to the label.
  if (field === 'data_class') {
    return screenLabel(context, `classification-catalog:dataClasses.${code}.label`);
  }
  if (field === 'provider' && context.table === 'assets') {
    // The asset's provider is a hosting type when set, a server provider otherwise.
    return screenLabel(context, `it:catalogDefaults.hostingTypes.${code}`)
      ?? screenLabel(context, `it:catalogDefaults.serverProviders.${code}`);
  }
  // A person's roles: a shipped role in the reader's language, as the roles screen names it.
  if (context.table === 'user_roles' && (field === 'roles' || field === 'primary_role')) {
    return roleLabel({ name: code }, context.t as unknown as Parameters<typeof roleLabel>[1]);
  }
  // A provider cause stored as the server's English sentence (rows written before the codes).
  if (field === 'provider_validation_errors') {
    const cause = providerValidationSentenceCode(code);
    return cause ? screenLabel(context, `${ENUM_GROUPS.provider_validation_codes}.${cause}`) : null;
  }
  // The default budget column and the projects' one, named as the column is (`planned` → "Budget").
  if (field === 'default_column' || field === 'project_column') return screenLabel(context, `auditLogs.fields.${code}`);
  // The shipped labels of the IT settings lists the workspace catalog did not name.
  if (field === 'role' && context.table === 'app_asset_assignments') {
    return screenLabel(context, `it:catalogDefaults.serverRoles.${code}`);
  }
  if (field === 'function_code') return screenLabel(context, `it:catalogDefaults.pathHopFunctions.${code}`);
  if (field === 'protocol_codes') return screenLabel(context, `it:catalogDefaults.connectionTypes.${code}`);
  if (field === 'provider' && context.table === 'locations') {
    return screenLabel(context, `it:catalogDefaults.serverProviders.${code}`);
  }
  if (field === 'role' && TEAM_TABLES.has(context.table ?? '')) {
    const key = own(TEAM_ROLE_LABEL_KEYS, code);
    return key ? screenLabel(context, key) : null;
  }
  if (field === 'operation') {
    const key = own(OPERATION_LABEL_KEYS, code);
    return key ? screenLabel(context, key) : null;
  }
  // The origin of a budget write, as the log names its sources; a technology link's, as its provenance.
  if (field === 'source' && BUDGET_WRITE_TABLES.has(context.table ?? '')) return screenLabel(context, `auditLogs.sources.${code}`);
  if (field === 'source') {
    const key = own(LINK_SOURCE_LABEL_KEYS, code) ?? `auditLogs.sources.${code}`;
    return screenLabel(context, key);
  }
  if ((field === 'measure' || field === 'source_measure') && ROUND_INPUT_TABLES.has(context.table ?? '')) {
    const key = own(EXPORT_COLUMN_LABEL_KEYS, code);
    return key ? screenLabel(context, key) : null;
  }
  // The last calculation of a column, in the words of the budget tab's chip (`roundPeriod.ts`).
  if (ROUND_INPUT_TABLES.has(context.table ?? '')) {
    const key = field === 'kind' ? own(CALCULATION_KIND_KEYS, code)
      : field === 'profile' || field === 'distribution' ? (own(SPREAD_PROFILE_KEYS, code) ? `auditLogs.values.spreadProfile.${own(SPREAD_PROFILE_KEYS, code)}` : undefined)
        : field === 'source_method' ? `auditLogs.values.roundInputMethod.${code}` : undefined;
    if (key) return screenLabel(context, key);
  }
  if (field === 'category' && TIME_ENTRY_TABLES.has(context.table ?? '')) {
    return screenLabel(context, `portfolio:dialogs.logTime.categories.${code}`);
  }
  // The record a task belongs to, by its type, as the task list names its context: a budget line
  // of either nature as its record on a task, as the column ("Budget") in an export's filter.
  if (field === 'related_object_type' && (context.table === 'tasks' || context.table === EXPORT_EVENT_TABLE)) {
    if (TASK_LINE_TYPES.has(code)) return screenLabel(context, context.table === 'tasks' ? 'auditLogs.fields.spend_item_id' : 'portfolio:context.spend_item');
    return screenLabel(context, `portfolio:context.${code}`);
  }
  if (context.table === 'onboarding' && (field === 'angle' || field === 'mode' || field === 'previous')) {
    return onboardingLabel(field, code, context);
  }
  // A person's language, in its own name, as the profile offers it.
  if (field === 'locale' && context.table === 'users') return own(EXPORT_LANGUAGE_NAMES, code.toLowerCase()) ?? null;
  // An AI provider and a connected system, by their own names.
  if (field === 'provider' && (context.table === 'ai_model_configs' || context.table === 'platform_ai_config')) {
    if (code === 'custom') return screenLabel(context, 'auditLogs.values.providerSource.custom');
    return own(AI_PROVIDER_NAMES, code) ?? null;
  }
  if (context.table === 'ai_adapter_configs' && (field === 'provider_key' || field === 'implementation')) {
    return own(CONNECTED_SYSTEM_NAMES, code.split('_')[0].toLowerCase()) ?? null;
  }
  if (field === 'default_payment_method_brand') return own(CARD_BRAND_NAMES, code.toLowerCase()) ?? null;
  if (field === 'provider_source') {
    const key = own(PROVIDER_SOURCE_LABEL_KEYS, code);
    return key ? screenLabel(context, key) : null;
  }
  if (field === 'spread_profile_name') {
    const key = own(SPREAD_PROFILE_KEYS, code);
    return key ? screenLabel(context, `auditLogs.values.spreadProfile.${key}`) : null;
  }
  if (context.table === 'freeze_states' && (field === 'scope' || field === 'column')) {
    const key = (field === 'scope' ? FREEZE_SCOPE_LABEL_KEYS : FREEZE_COLUMN_LABEL_KEYS)[code];
    return key ? screenLabel(context, key) : null;
  }
  if (field === 'mode') {
    const key = own(own(MODE_LABEL_KEYS, context.table ?? ''), code);
    return key ? screenLabel(context, key) : null;
  }
  // The account "nature" is its "Used for" (OPEX only, CAPEX only), not the line's own nature;
  // the cost-center kind is its "Type", with the stored snake-case code as the locale key.
  if (field === 'kind' && context.table === 'cost_centers') {
    return screenLabel(context, `auditLogs.values.costCenterKind.${code}`);
  }
  // A process's ISO 9001 type, as its properties panel names it.
  if (field === 'process_type' && context.table === 'business_processes') {
    return screenLabel(context, `master-data:businessProcesses.types.${code}`);
  }
  // What a software is: a change of type is a line of either record.
  if (field === 'kind' && (context.table === 'technologies' || context.table === 'applications')) {
    return screenLabel(context, `it:softwareType.types.${code}`);
  }
  if (field === 'kind' && context.table === 'assets') {
    return screenLabel(context, `auditLogs.values.assetKind.${code}`);
  }
  if (field === 'family') {
    return screenLabel(context, `auditLogs.values.technologyFamily.${code}`);
  }
  // An incident's category: the shipped categories of the IT settings, as the register names them.
  if (field === 'category' && context.table === 'incidents') {
    return screenLabel(context, `it:catalogDefaults.incidentCategories.${code}`);
  }
  // An application's category: the shipped categories of the IT settings, keyed by the stored code.
  if (field === 'category' && context.table === 'applications') {
    return screenLabel(context, `it:catalogDefaults.applicationCategories.${code}`);
  }
  // A project's status, origin and time entry effort type, with their stored snake-case codes.
  if (context.table === 'portfolio_projects' && own(PROJECT_ENUM_GROUPS, field)) {
    return screenLabel(context, `${own(PROJECT_ENUM_GROUPS, field)}.${code}`);
  }
  if (context.table === 'portfolio_requests' && own(REQUEST_ENUM_GROUPS, field)) {
    return screenLabel(context, `${own(REQUEST_ENUM_GROUPS, field)}.${code}`);
  }
  if (field === 'hosting_type') {
    // A technology's former code (`saas`) is a hosting model of the IT screens.
    return screenLabel(context, `auditLogs.values.hostingType.${code}`)
      ?? screenLabel(context, `it:enums.hostingModel.${enumerationCode(field, code)}`);
  }
  // The installation's e-mail provider, named as its Email page names the choice.
  if (field === 'provider' && context.table === 'installation_email_settings') {
    return screenLabel(context, `emailSettings.choice.${code}`);
  }
  // A task's time entry: IT or business time, named as the work log names it.
  if (field === 'category' && context.table === 'tasks') {
    return screenLabel(context, `portfolio:dialogs.logTime.categories.${code}`);
  }
  const group = field === 'status'
    ? (context.table === 'incidents'
      ? 'it:enums.incidentStatus'
      : context.table === 'documents'
        ? 'knowledge:statuses'
        : context.table === 'tasks' ? 'portfolio:statuses.task' : 'common:statuses')
    : field === 'lifecycle'
      ? 'common:statuses'
      : field === 'nature' && context.table === 'accounts'
        ? 'auditLogs.values.accountNature'
        : own(ENUM_GROUPS, field);
  if (!group) return null;
  return screenLabel(context, `${group}.${enumerationCode(field, code)}`);
}

/** The country fields the screens show as "France (FR)", name then code. */
const COUNTRY_FIELDS = new Set(['country_iso', 'country']);

function countryText(field: string, value: string, locale: string): string | null {
  if (!COUNTRY_FIELDS.has(field) || !/^[A-Za-z]{2}$/.test(value.trim())) return null;
  const code = value.trim().toUpperCase();
  const name = countryNameFor(locale)(code);
  return name && name !== code ? `${name} (${code})` : null;
}

/**
 * The fields an entry stores as decimal strings (`<table>.<field>`), as the server declares them
 * (`audit-decimal-fields.json`, written by `audit-server-reads.spec.ts` from the schema's numeric
 * columns and the calculation of a round input). Any other text stays as written, even when it
 * looks like a number (a version `4.10`, a firmware, a reference).
 */
const DECIMAL_FIELDS: ReadonlySet<string> = new Set(AUDIT_DECIMAL_FIELDS as string[]);

/**
 * A decimal field as stored (`12740.00`, `1.50`): as the detail's other numbers read, in the
 * reader's language, without trailing zeros (`12,740`, `1.5`).
 */
function decimalText(field: string, text: string, context: Pick<AuditValueContext, 'locale' | 'table'>): string | null {
  const match = /^-?\d+\.(\d+)$/.exec(text);
  if (!match || !DECIMAL_FIELDS.has(`${context.table ?? ''}.${field}`)) return null;
  const locale = context.locale;
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return value.toLocaleString(locale, { maximumFractionDigits: Math.min(match[1].length, 20) });
}

function scalarText(value: unknown, field: string, context: AuditValueContext): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value === 'boolean') {
    return context.t(value ? 'auditLogs.values.yes' : 'auditLogs.values.no');
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toLocaleString(context.locale) : String(value);
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return DASH;
    return countryText(field, text, context.locale)
      ?? dateText(text, context.locale)
      ?? enumerationLabel(field, text, context)
      ?? decimalText(field, text, context)
      ?? value;
  }
  return String(value);
}

function compactJson(value: unknown): string {
  try {
    const text = JSON.stringify(value);
    return typeof text === 'string' ? text : String(value);
  } catch {
    return String(value);
  }
}

function jsonValue(value: unknown): AuditValue {
  const text = compactJson(value);
  if (text.length <= JSON_MAX_LENGTH) return { text };
  return { text: `${text.slice(0, JSON_MAX_LENGTH - 1)}…`, title: text };
}

/** The before/after of a `user_data_access` entry: `{ mode, nodes: [{ type, name, code, access }] }`. */
function isDataAccessSnapshot(snapshot: unknown): snapshot is { mode?: unknown; nodes?: unknown } {
  return isPlainObject(snapshot)
    && (snapshot.mode === 'all' || snapshot.mode === 'limited')
    && Array.isArray(snapshot.nodes);
}

function dataAccessModeText(value: unknown, context: AuditValueContext): AuditValue | null {
  if (value === 'all') return { text: context.t('auditLogs.dataAccess.allData') };
  if (value === 'limited') return { text: context.t('auditLogs.dataAccess.limitedTo') };
  return null;
}

function dataAccessNodeText(value: unknown, context: AuditValueContext): string | null {
  if (!isPlainObject(value)) return null;
  const access = value.access === 'edit'
    ? context.t('auditLogs.dataAccess.edit')
    : context.t('auditLogs.dataAccess.read');
  if (value.type === 'all') {
    return context.t('auditLogs.dataAccess.node', {
      name: context.t('auditLogs.dataAccess.everything'),
      access,
    });
  }
  const name = typeof value.name === 'string' && value.name.trim()
    ? value.name
    : (typeof value.code === 'string' ? value.code : '');
  if (!name) return null;
  return context.t('auditLogs.dataAccess.node', { name, access });
}

function dataAccessNodesText(value: unknown[], context: AuditValueContext): AuditValue {
  const texts = value.map((node) => dataAccessNodeText(node, context)).filter((text): text is string => !!text);
  if (texts.length === 0) return { text: context.t('auditLogs.dataAccess.noNodes') };
  return { text: texts.join(', ') };
}

/** The roles of a usage end of an interface. */
const INTERFACE_END_ROLES = Object.fromEntries(['source', 'target', 'middleware'].map((role) => [role, `it:workspace.interface.flow.${role}`]));

/** Parameter names that already have a screen label outside `auditLogs.fields`. */
const EXPORT_PARAM_LABEL_KEYS: Record<string, string> = {
  companies: 'auditLogs.fields.company_ids',
  all: 'ops:operations.budgetFile.allLines',
  // The operations' previews: a column copy and a metrics copy, named as their pages name them.
  amounts: 'ops:operations.copyBudget.amounts',
  allocations: 'ops:operations.copyBudget.allocations',
  overwrite: 'ops:operations.copyBudget.overwrite',
  includeCompanies: 'master-data:admin.freeze.scopeCompanies',
  includeDepartments: 'master-data:admin.freeze.scopeDepartments',
  companyMetrics: 'master-data:admin.copy.companyMetrics',
  amountYears: 'ops:operations.budgetFile.years',
  analytics: 'ops:reports.filters.dimension',
  axis: 'ops:reports.filters.dimension',
  columns: 'ops:operations.budgetFile.columns',
  costCenter: 'ops:reports.filters.costCenter',
  detail: 'ops:operations.budgetFile.detail',
  excludeAccounts: 'ops:reports.filters.excludeAccounts',
  endYear: 'ops:reports.filters.endYear',
  excludeIds: 'ops:reports.filters.excludeItems',
  file_version: 'auditLogs.exportParams.fileVersion',
  fields: 'auditLogs.exportParams.fields',
  filters: 'auditLogs.exportParams.filters',
  fte: 'ops:reports.filters.fteItems',
  includeDisabled: 'auditLogs.exportParams.includeDisabled',
  language: 'settings:profile.fields.language',
  measure: 'ops:reports.measure.label',
  metric: 'ops:reports.filters.metric',
  q: 'auditLogs.exportParams.q',
  runBuild: 'ops:reports.filters.runBuild',
  scope: 'auditLogs.exportParams.scope',
  nature: 'ops:operations.scope.label',
  sort: 'auditLogs.exportParams.sort',
  startYear: 'ops:reports.filters.startYear',
  table: 'auditLogs.exportParams.table',
  top: 'ops:reports.filters.topCount',
  tz: 'auditLogs.exportParams.tz',
  yearGrouping: 'ops:reports.filters.yearGrouping',
  // The reports' pickers of records and settings, named as their filters name them.
  excludeValues: 'ops:reports.filters.excludeCategories',
  group: 'ops:reports.staffing.groupBy',
  sourceMetric: 'ops:reports.filters.sourceMetric',
  destinationMetric: 'ops:reports.filters.destinationMetric',
  direction: 'ops:reports.opexDelta.directionToggle',
  teamIds: 'portfolio:reports.capacityHeatmap.filters.teams',
  projectIds: 'portfolio:reports.weekly.filters.project',
  sourceIds: 'portfolio:reports.weekly.filters.source',
  categoryIds: 'portfolio:reports.weekly.filters.category',
  streamIds: 'portfolio:reports.weekly.filters.stream',
  taskTypeIds: 'portfolio:reports.weekly.filters.taskTypes',
  // The portfolio and IT reports, named as their pages name their choices.
  capacityMode: 'auditLogs.exportParams.capacityMode',
  groupBy: 'ops:reports.staffing.groupBy',
  statuses: 'portfolio:reports.capacityHeatmap.filters.status',
  months: 'portfolio:reports.timeLogged.horizon',
  orientation: 'portfolio:contributors.matrix.orientation.label',
  showUnused: 'portfolio:contributors.matrix.showUnused',
  hiddenCategories: 'auditLogs.exportParams.hiddenCategories',
  horizon_months: 'it:pages.endOfSupport.filters.horizon',
  handling: 'it:pages.endOfSupport.columns.handling',
  entities: 'auditLogs.exportParams.entities',
  view: 'ops:reports.costPerFte.show',
  split: 'auditLogs.exportParams.split',
  metrics: 'ops:reports.filters.metrics',
  selections: 'ops:reports.costPerFte.columns',
  pairs: 'ops:reports.costPerFte.columns',
  lang: 'settings:profile.fields.language',
  timeZone: 'auditLogs.exportParams.tz',
  preset: 'auditLogs.exportParams.preset',
  access: 'auditLogs.exportParams.access',
  id: 'auditLogs.exportParams.line',
  line: 'auditLogs.exportParams.line',
  // The lists' own parameters, as the services the export routes hand their query to read them.
  page: 'auditLogs.exportParams.page',
  limit: 'auditLogs.exportParams.limit',
  offset: 'auditLogs.exportParams.offset',
  years: 'ops:operations.budgetFile.years',
  include_inactive: 'auditLogs.exportParams.includeInactive',
  include: 'auditLogs.exportParams.include',
  consolidationStatus: 'master-data:accounts.sections.consolidation',
  budget_column: 'auditLogs.exportParams.budgetColumn',
  q_tables: 'auditLogs.exportParams.qTables',
  table_name: 'auditLogs.columns.table',
  action: 'auditLogs.columns.action',
  from: 'auditLogs.exportParams.from',
  to: 'auditLogs.exportParams.to',
  involvedUserId: 'auditLogs.exportParams.involvedUser',
  involvedTeamId: 'auditLogs.exportParams.involvedTeam',
  ownerTeamId: 'auditLogs.exportParams.ownerTeam',
  // The vulnerabilities list's choices and columns, as the page names them.
  alerts: 'it:pages.vulnerabilities.alerts.label',
  exploited: 'it:pages.vulnerabilities.shortcut.exploitedOnly',
  application_marks: 'it:pages.vulnerabilities.applicationMarks.label',
  estate: 'it:pages.vulnerabilities.estateFilter.label',
  digest: 'it:pages.vulnerabilities.digestFilter.label',
  outcome: 'it:pages.vulnerabilities.updates.tab',
  epss: 'it:pages.vulnerabilities.columns.epss',
  technology: 'it:pages.vulnerabilities.columns.technology',
  kind: 'it:pages.vulnerabilities.columns.kind',
  asset: 'it:pages.vulnerabilities.columns.servers',
  application: 'it:pages.vulnerabilities.columns.applications',
};

/** A parameter one list names differently: the vulnerabilities' state is a review state, the audit log's source its own. */
const EXPORT_FAMILY_PARAM_LABEL_KEYS: Readonly<Record<string, Record<string, string>>> = {
  vulnerabilities: {
    state: 'it:pages.vulnerabilities.columns.state',
    severity: 'it:pages.vulnerabilities.columns.severity',
  },
  'audit-logs': {
    source: 'auditLogs.columns.source',
    user_id: 'auditLogs.columns.user',
  },
};

/** Parameters whose values are audited tables, named as the audit log names them. */
const EXPORT_TABLE_PARAMS = new Set(['q_tables', 'table_name']);

/** Budget-file and report column codes, to the label the budget screens use. */
const EXPORT_COLUMN_LABEL_KEYS: Record<string, string> = {
  budget: 'ops:operations.budgetColumns.budget',
  planned: 'ops:operations.budgetColumns.budget',
  revision: 'ops:operations.budgetColumns.revision',
  committed: 'ops:operations.budgetColumns.revision',
  forecast: 'ops:operations.budgetColumns.forecast',
  actual: 'ops:operations.budgetColumns.followUp',
  follow_up: 'ops:operations.budgetColumns.followUp',
  landing: 'ops:operations.budgetColumns.landing',
  expected_landing: 'ops:operations.budgetColumns.landing',
};

/** Parameter values whose screen label is not the field's own enumeration. */
const EXPORT_VALUE_LABEL_KEYS: Record<string, Record<string, string>> = {
  // The interface file: the role of a usage end, named as the interface page names it.
  file_version: {
    '1': 'auditLogs.exportParams.originalFile',
    '2': 'auditLogs.exportParams.extendedFile',
    auto: 'auditLogs.exportParams.automaticFile',
  },
  app_instance_role: INTERFACE_END_ROLES,
  application_role: INTERFACE_END_ROLES,
  detail: {
    yearly: 'ops:operations.budgetFile.yearly',
    months: 'ops:operations.budgetFile.months',
    // The analytics report's "Detail by line" box, ticked or not.
    lines: 'auditLogs.values.yes',
    values: 'auditLogs.values.no',
  },
  format: {
    csv: 'ops:reports.shared.exportCsv',
    xlsx: 'ops:reports.shared.exportXlsx',
    // The audit log's own export.
    zip: 'auditLogs.export.zippedCsv',
  },
  measure: {
    amount: 'ops:reports.measure.amount',
    amounts: 'ops:reports.measure.amount',
    fte: 'ops:reports.measure.fte',
  },
  nature: {
    opex: 'ops:operations.scope.opex',
    capex: 'ops:operations.scope.capex',
  },
  scope: {
    all: 'ops:operations.scope.all',
    opex: 'ops:operations.scope.opex',
    capex: 'ops:operations.scope.capex',
    // The export dialog's two buttons: the data, or the empty file to fill in.
    data: 'common:csv.exportData',
    template: 'common:csv.downloadTemplate',
  },
  // The export dialog's choice of rows.
  rows: {
    list: 'common:csv.exportScopeList',
    all: 'common:csv.exportScopeAll',
  },
  runBuild: {
    run: 'ops:reports.filters.runBuildRun',
    build: 'ops:reports.filters.runBuildBuild',
    none: 'ops:reports.filters.runBuildNone',
  },
  fte: {
    with: 'ops:reports.filters.fteItemsWith',
  },
  capacityMode: {
    historical: 'portfolio:reports.capacityHeatmap.values.historical',
    theoretical: 'portfolio:reports.capacityHeatmap.values.theoretical',
  },
  groupBy: {
    contributor: 'portfolio:reports.capacityHeatmap.filters.contributors',
    team: 'portfolio:reports.capacityHeatmap.filters.teamsGroup',
    person: 'portfolio:reports.capacityHeatmap.filters.contributors',
    type: 'portfolio:reports.weekly.filters.type',
  },
  orientation: {
    contributors: 'portfolio:contributors.matrix.orientation.contributors',
    skills: 'portfolio:contributors.matrix.orientation.skills',
  },
  entities: {
    request: 'auditLogs.tableNames.portfolio_requests',
    project: 'auditLogs.tableNames.portfolio_projects',
    task: 'auditLogs.tableNames.tasks',
  },
  view: {
    fte: 'ops:reports.costPerFte.costPerFte',
    rate: 'ops:reports.costPerFte.dailyRate',
  },
  split: {
    none: 'auditLogs.values.no',
    nature: 'auditLogs.values.yes',
  },
  list: {
    deadlines: 'it:pages.endOfSupport.tabs.deadlines',
    gaps: 'it:pages.endOfSupport.tabs.gaps',
  },
  type: {
    technology: 'it:pages.endOfSupport.types.technology',
    operating_system: 'it:pages.endOfSupport.types.operating_system',
    application: 'it:pages.endOfSupport.types.application',
    hardware: 'it:pages.endOfSupport.types.hardware',
  },
  handling: {
    none: 'it:pages.endOfSupport.actionStates.none',
    requested: 'it:pages.endOfSupport.actionStates.requested',
    late: 'it:pages.endOfSupport.actionStates.late',
    uncovered: 'it:pages.endOfSupport.actionStates.uncovered',
  },
  // A portfolio list's status scope: every status.
  status: {
    all: 'common:labels.all',
  },
  // A report's CSV table, named as the report names it.
  table: {
    detailed: 'ops:reports.globalChargeback.detailedAllocations',
    teams: 'portfolio:planning.workload.teams',
  },
  // A budget report's grouping: the cost center, the line or the supplier.
  group: {
    costCenter: 'ops:reports.filters.costCenter',
    item: 'auditLogs.fields.spend_item_id',
    supplier: 'auditLogs.fields.supplier_id',
  },
  consolidationStatus: {
    mapped: 'auditLogs.exportParams.consolidation.mapped',
    outside: 'auditLogs.exportParams.consolidation.outside',
    unmapped: 'auditLogs.exportParams.consolidation.unmapped',
  },
  alerts: {
    included: 'it:pages.vulnerabilities.alerts.included',
    excluded: 'it:pages.vulnerabilities.alerts.excluded',
    all: 'it:pages.vulnerabilities.alerts.all',
  },
  outcome: {
    partly_closed: 'it:pages.vulnerabilities.outcomeFilter.partly_closed.label',
    out_of_alerts: 'it:pages.vulnerabilities.outcomeFilter.out_of_alerts.label',
    not_closed: 'it:pages.vulnerabilities.outcomeFilter.not_closed.label',
  },
  exploited: {
    yes: 'auditLogs.values.yes',
    no: 'auditLogs.values.no',
  },
  application_marks: {
    critical: 'it:pages.vulnerabilities.severities.critical',
    external_facing: 'it:pages.vulnerabilities.internetFacing',
  },
  state: {
    to_review: 'it:pages.vulnerabilities.states.to_review',
    handled: 'it:pages.vulnerabilities.states.handled',
    not_affected: 'it:pages.vulnerabilities.states.not_affected',
  },
  action: Object.fromEntries(['create', 'update', 'delete', 'export', 'import', 'login', 'logout'].map((code) => [code, `auditLogs.actions.${code}`])),
  // The audit log's sources.
  source: Object.fromEntries(['ai_chat', 'budget_file', 'import', 'screen', 'system', 'user', 'webhook'].map((code) => [code, `auditLogs.sources.${code}`])),
  // The increases and decreases report's toggle.
  direction: {
    increase: 'ops:reports.opexDelta.increases',
    decrease: 'ops:reports.opexDelta.decreases',
    both: 'ops:reports.opexDelta.both',
  },
};

/** Parameters sent as `true` or `false` (a checkbox of the page): Yes or No. */
const EXPORT_FLAG_PARAMS = new Set(['all', 'includeDisabled', 'amounts', 'allocations', 'overwrite', 'includeCompanies', 'includeDepartments', 'yearGrouping', 'showUnused', 'estate', 'active', 'include_inactive',
  'cross_environment', 'outside_interface_instance_environment']);

/** Parameters whose values are budget columns or metrics, named as the budget screens name them. */
const EXPORT_COLUMN_PARAMS = new Set(['columns', 'metric', 'metrics', 'sourceColumn', 'destinationColumn', 'column', 'companyMetrics', 'sourceMetric', 'destinationMetric', 'budget_column']);

/** Parameters whose values are a year and a budget column (`2026:budget`): the year, then the column as the budget screens name it. */
const EXPORT_YEAR_COLUMN_PARAMS = new Set(['selections', 'pairs']);

/** The portfolio statuses a report filters on: a project's, else a request's, as the portfolio screens name them. */
function portfolioStatusLabel(code: string, context: AuditValueContext): string | null {
  return screenLabel(context, `portfolio:statuses.project.${code}`) ?? screenLabel(context, `portfolio:statuses.request.${code}`);
}

/** A file language, in its own name: the code is what the export stored. */
const EXPORT_LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
};

/**
 * A piece of an export's detail: plain text in the reader's language, and the parts shown as sent
 * (`raw`: a parameter or a value the app has no label for, in the technical style).
 */
type ExportPiece = { parts: AuditTextPart[]; title?: string };

function plainPiece(text: string, title?: string): ExportPiece {
  return { parts: text ? [{ text }] : [], title };
}

function pieceText(piece: ExportPiece): string {
  return piece.parts.map((part) => part.text).join('');
}

/** Pieces one after the other, with a plain separator, their tooltips kept. Null when none carries text. */
function joinPieces(pieces: ExportPiece[], separator = ', '): ExportPiece | null {
  const kept = pieces.filter((piece) => pieceText(piece).trim() !== '');
  if (kept.length === 0) return null;
  const parts: AuditTextPart[] = [];
  kept.forEach((piece, index) => {
    if (index > 0) parts.push({ text: separator });
    parts.push(...piece.parts);
  });
  const titles = kept.flatMap((piece) => (piece.title ? piece.title.split('\n') : []));
  return { parts, title: titles.length > 0 ? titles.join('\n') : undefined };
}

function isFrenchLocale(locale: string): boolean {
  return locale.toLowerCase().split('-')[0] === 'fr';
}

function exportPair(name: string, value: string, locale: string): string {
  return isFrenchLocale(locale) ? `${name} : ${value}` : `${name}: ${value}`;
}

/** "Name: value" with pieces: the name plain or as sent, the value as its pieces say. */
function pairPiece(name: ExportPiece, value: ExportPiece, locale: string): ExportPiece {
  return joinPieces([name, value], isFrenchLocale(locale) ? ' : ' : ': ') ?? name;
}

function splitComma(text: string): string[] {
  return text.split(',').map((part) => part.trim()).filter((part) => part.length > 0);
}

function enumFieldName(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function parseObject(value: unknown): Record<string, unknown> | null {
  if (isPlainObject(value)) return value;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** A JSON list, or a list the export stored as an array. A plain string stays one value. */
function asItemList(value: unknown): string[] | null {
  if (Array.isArray(value)) return value.map((item) => (item == null ? '' : String(item)));
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.map((item) => (item == null ? '' : String(item)));
  } catch {
    return null;
  }
}

const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * A parameter's text, each id in it named as the API named it for this entry (`referenced_records`:
 * a record by its reference and name, its kind alone for a reader who may not read its family);
 * an id the API did not name reads "Identifier", the id in the tooltip. The text around the ids is
 * plain, or shown as sent when `raw`.
 */
function maskUuids(text: string, context: AuditValueContext, raw = false): ExportPiece {
  const titles: string[] = [];
  const parts: AuditTextPart[] = [];
  let last = 0;
  const around = (chunk: string) => {
    if (chunk) parts.push(raw ? { text: chunk, raw: true } : { text: chunk });
  };
  for (const match of text.matchAll(UUID_IN_TEXT)) {
    around(text.slice(last, match.index));
    const named = referencedText(context, match[0]);
    if (named) parts.push({ text: named.text });
    else {
      titles.push(match[0]);
      parts.push({ text: context.t('auditLogs.values.identifier') });
    }
    last = (match.index ?? 0) + match[0].length;
  }
  around(text.slice(last));
  return { parts, title: titles.length > 0 ? titles.join('\n') : undefined };
}

/** A value shown as sent, in the technical style: a code the app has no label for. */
function rawValue(code: string, context: AuditValueContext): ExportPiece {
  return maskUuids(code, context, true);
}

/**
 * A value the person typed or picked rather than a code: a number, a year, a date, ids. Read as it
 * is, in plain text; any other value without a label is shown as sent.
 */
function isFreeValue(code: string): boolean {
  const text = code.trim();
  if (/^-?\d+(\.\d+)?$/.test(text)) return true;
  if (/^\d{4}-\d{2}(-\d{2})?([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(text)) return true;
  return text.replace(UUID_IN_TEXT, '').replace(/[\s,]/g, '') === '' && text !== '';
}

/**
 * Whether a parameter or a column has a closed list of values, wherever the list comes from: its
 * values read in words and any other value as sent, whatever its form (a number included). Only a
 * value of a parameter or a column without one is free (`isFreeValue`): read as it is.
 */
function hasClosedList(key: string, context: AuditValueContext): boolean {
  if (EXPORT_FLAG_PARAMS.has(key) || key === 'digest' || own(EXPORT_VALUE_LABEL_KEYS, key) || EXPORT_COLUMN_PARAMS.has(key) || EXPORT_YEAR_COLUMN_PARAMS.has(key) || EXPORT_TABLE_PARAMS.has(key)) return true;
  // The file language, the portfolio statuses, the family of a linked record: lists of their own.
  if (['language', 'lang', 'statuses', 'related_object_type'].includes(key)) return true;
  const field = enumFieldName(key);
  return auditEnumeratedField(field, familyContext(context).table) || auditEnumeratedField(field, context.table);
}

/** Parameters whose values are the person's own text: a search, a time zone. */
const EXPORT_FREE_TEXT_PARAMS = new Set(['q', 'tz', 'timeZone']);

const WHOLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A report's pick of a dimension and its value (`analytics=<dimension id>:<value id or none>`) and
 * the dimension a report groups by (`group=axis:<dimension id>`), as the report's filters name them.
 * Null for any other form: the value then reads as any other (`hasClosedList`).
 */
function exportPairToken(key: string, code: string, context: AuditValueContext): ExportPiece | null {
  if (key === 'group') {
    const [first, second, ...rest] = code.split(':').map((part) => part.trim());
    return rest.length === 0 && first === 'axis' && second !== undefined && WHOLE_ID.test(second) ? maskUuids(second, context) : null;
  }
  const pick = key === 'analytics' ? analyticsPick(code, context) : null;
  return pick ? pairPiece(maskUuids(pick.dimension, context), pick.value, context.locale) : null;
}

/** One `<dimension id>:<value id or none>` of a report's `analytics`: the dimension's id and the value's piece. Null for any other form. */
function analyticsPick(code: string, context: AuditValueContext): { dimension: string; value: ExportPiece } | null {
  const [first, second, ...rest] = code.split(':').map((part) => part.trim());
  if (rest.length > 0 || second === undefined || !WHOLE_ID.test(first) || !(second === 'none' || WHOLE_ID.test(second))) return null;
  const value = second === 'none'
    ? plainPiece(screenLabel(context, 'ops:reports.filters.analyticsNone') ?? second)
    : maskUuids(second, context);
  return { dimension: first, value };
}

/**
 * A report's picks of dimension values, as the export's Parameters sheet writes them: each
 * dimension named once, then its values (`IT tower: Network, Compute; Priority: High`). Any other
 * form reads as a parameter value does.
 */
function analyticsTokens(parts: string[], context: AuditValueContext): ExportPiece | null {
  const entries: Array<{ dimension: string | null; values: ExportPiece[] }> = [];
  for (const part of parts) {
    const pick = analyticsPick(part.trim(), context);
    const entry = pick ? entries.find((candidate) => candidate.dimension === pick.dimension) : undefined;
    if (!pick) entries.push({ dimension: null, values: [oneParamToken('analytics', part, context)] });
    else if (entry) entry.values.push(pick.value);
    else entries.push({ dimension: pick.dimension, values: [pick.value] });
  }
  return joinPieces(entries.map(({ dimension, values }) => (dimension === null
    ? values[0]
    : pairPiece(maskUuids(dimension, context), joinPieces(values) ?? plainPiece(''), context.locale))), '; ');
}

function storedFieldLabel(field: string, context: AuditValueContext): string | null {
  return screenLabel(context, `auditLogs.fields.${field}`);
}

/** A budget column code, else the audit field label of the same name, when one exists. */
function columnLabel(code: string, context: AuditValueContext): string | null {
  const folded = code.trim().toLowerCase();
  const mapped = own(EXPORT_COLUMN_LABEL_KEYS, folded);
  if (mapped) {
    const label = screenLabel(context, mapped);
    if (label) return label;
  }
  return storedFieldLabel(folded, context) ?? storedFieldLabel(code.trim(), context);
}

/**
 * The audited table of the list an export holds (`resource`): its columns and codes are read as
 * that list's. A report or an operation has none.
 */
const EXPORT_RESOURCE_TABLES: Readonly<Record<string, string>> = {
  accounts: 'accounts',
  'chart-of-accounts/accounts': 'accounts',
  'analytics-categories': 'analytics_categories',
  applications: 'applications',
  assets: 'assets',
  'audit-logs': 'audit_log',
  'business-processes': 'business_processes',
  companies: 'companies',
  contacts: 'contacts',
  contracts: 'contracts',
  'contracts/compliance-register': 'contracts',
  'cost-centers': 'cost_centers',
  departments: 'departments',
  incidents: 'incidents',
  'portfolio/projects': 'portfolio_projects',
  'portfolio/requests': 'portfolio_requests',
  suppliers: 'suppliers',
  tasks: 'tasks',
  users: 'users',
  vulnerabilities: 'technology_vulnerabilities',
};

/** The columns of a list export as the list's CSV names them (`common:csv.fields.<list>.<field>`), and the list's own column labels. */
const EXPORT_RESOURCE_CSV_FIELDS: Readonly<Record<string, string>> = {
  'portfolio/projects': 'portfolio_projects',
  'portfolio/requests': 'portfolio_requests',
  'technologies/application-links': 'technologies_application-links',
  'technologies/asset-links': 'technologies_asset-links',
};
/** The budget list, exported whole or its OPEX lines alone. Its amount columns are read by `amountColumnName`. */
const BUDGET_LIST_COLUMN_KEYS: Record<string, string> = {
  account_display: 'ops:opex.columns.account',
  allocation_label: 'ops:opex.columns.allocation',
  budget_holder_name: 'ops:opex.columns.budgetHolder',
  cost_center_label: 'ops:opex.columns.costCenter',
  has_fte: 'ops:shared.fteDeclared',
  latest_task_text: 'ops:opex.columns.task',
  to_check: 'ops:shared.toCheck',
  updated_at: 'ops:opex.columns.updated',
};
export const EXPORT_RESOURCE_COLUMN_KEYS: Readonly<Record<string, Record<string, string>>> = {
  'analytics-categories': { updated_at: 'master-data:shared.columns.updated' },
  applications: {
    suites_count: 'it:pages.applications.columns.suites',
    spend_count: 'it:pages.applications.columns.opexItems',
    capex_count: 'it:pages.applications.columns.capexItems',
    contracts_count: 'it:pages.applications.columns.contracts',
    components_count: 'it:pages.applications.columns.components',
  },
  assets: { network_segment: 'it:pages.assets.columns.networkZone' },
  'audit-logs': {
    created_at: 'auditLogs.columns.date',
    table_name: 'auditLogs.columns.table',
    action: 'auditLogs.columns.action',
    source: 'auditLogs.columns.source',
    record_id: 'auditLogs.columns.recordId',
    user_email: 'auditLogs.columns.user',
    user_id: 'auditLogs.columns.userId',
    user_name: 'auditLogs.columns.userName',
    source_ref: 'auditLogs.columns.sourceRef',
    tenant_id: 'auditLogs.columns.tenantId',
  },
  'budget-lines/budget-file': BUDGET_LIST_COLUMN_KEYS,
  'spend-items/budget-file': BUDGET_LIST_COLUMN_KEYS,
  'business-processes': {
    owner_name: 'master-data:businessProcesses.columns.processOwner',
    updated_at: 'master-data:shared.columns.updated',
  },
  // The header of a yearly figure holds the year of the screen: the same figure is named without it.
  companies: { headcount_year: 'auditLogs.fields.headcount', it_users_year: 'auditLogs.fields.it_users', turnover_year: 'auditLogs.fields.turnover' },
  contracts: {
    next_due_date: 'ops:contracts.columns.nextDue',
    budget_committed: 'ops:contracts.budget.coverage.columns.committed',
    budget_linked: 'ops:contracts.tabs.budget',
    budget_gap: 'ops:contracts.columns.gap',
    budget_state: 'ops:contracts.columns.budgetState',
    cancellation_deadline: 'ops:contracts.columns.cancelBy',
    term_state: 'ops:contracts.columns.state',
  },
  'cost-centers': { owner_name: 'master-data:costCenters.columns.owner' },
  departments: { headcount_year: 'auditLogs.fields.headcount' },
  incidents: { owner_name: 'it:pages.incidents.columns.owner' },
  'interface-files': {
    environment_coverage: 'it:pages.interfaces.columns.envCoverage',
    bindings_count: 'it:pages.interfaces.columns.bindings',
    interface_instance_count: 'it:pages.interfaces.columns.instances',
  },
  'portfolio/projects': {
    priority_score: 'portfolio:projects.columns.priority',
    involved_team_id: 'portfolio:reports.weekly.filters.team',
    updated_at: 'portfolio:projects.columns.lastChanged',
  },
  'portfolio/requests': {
    priority_score: 'portfolio:requests.columns.priority',
    involved_team_id: 'portfolio:reports.weekly.filters.team',
    linked_project_id: 'portfolio:reports.weekly.filters.project',
    updated_at: 'portfolio:requests.columns.lastChanged',
  },
  tasks: {
    assignee_name: 'portfolio:tasks.columns.assignee',
    assignee_team_id: 'portfolio:reports.weekly.filters.team',
    updated_at: 'portfolio:tasks.columns.lastChanged',
  },
  users: { account_type: 'admin:users.columns.accountType', data_access: 'admin:users.columns.dataAccess' },
  vulnerabilities: {
    cvss_score: 'it:pages.vulnerabilities.columns.score',
    epss: 'it:pages.vulnerabilities.columns.epss',
    technology: 'it:pages.vulnerabilities.columns.technology',
  },
  'working-day-profiles': { updated_at: 'master-data:workingDayCalendars.columns.updated' },
  'technologies/reports/end-of-support': {
    subject_type: 'it:pages.endOfSupport.columns.type',
    subject_name: 'it:pages.endOfSupport.columns.item',
    version: 'it:pages.endOfSupport.columns.version',
    date: 'it:pages.endOfSupport.columns.date',
    state: 'it:pages.endOfSupport.columns.state',
    action_state: 'it:pages.endOfSupport.columns.handling',
    server_count: 'it:pages.endOfSupport.columns.servers',
    application_count: 'it:pages.endOfSupport.columns.applications',
    extended_support_end: 'it:pages.endOfSupport.columns.extendedEnd',
    servers: 'it:pages.endOfSupport.columns.serverNames',
    applications: 'it:pages.endOfSupport.columns.applicationNames',
    action_end: 'it:pages.endOfSupport.columns.latestEnd',
    uncovered_servers: 'it:pages.endOfSupport.actionStates.uncovered',
    gap: 'it:pages.endOfSupport.columns.missing',
    related: 'it:pages.endOfSupport.columns.linkedTo',
  },
};

/** The choices of a column filter such a list has of its own: the texts they are named in, or the text of one choice (`field.value`). */
const EXPORT_RESOURCE_VALUE_KEYS: Readonly<Record<string, Record<string, string>>> = {
  'technologies/reports/end-of-support': {
    subject_type: 'it:pages.endOfSupport.types',
    'subject_type.asset': 'it:workspace.application.relations.types.asset',
    state: 'it:pages.endOfSupport.states',
    action_state: 'it:pages.endOfSupport.actionStates',
    gap: 'it:pages.endOfSupport.gaps',
  },
};

/** The export's context with the table of the list it holds, when it holds one. */
function familyContext(context: AuditValueContext): AuditValueContext {
  const resource = isPlainObject(context.snapshot) ? context.snapshot.resource : undefined;
  const table = typeof resource === 'string' ? own(EXPORT_RESOURCE_TABLES, resource) : undefined;
  return table ? { ...context, table } : context;
}

/** An amount column of the budget list (`yBudget`), or its FTE, as the list heads it: with its year when the entry's is known. */
function amountColumnName(field: string, context: AuditValueContext): string | null {
  const amount = parseAmountField(field);
  const parsed = amount ?? parseFteField(field);
  const name = parsed ? screenLabel(context, parsed.column.labelKey) : null;
  if (!parsed || !name || context.year === undefined) return name;
  return (amount ? amountColumnHeader : fteColumnHeader)(context.t as TFunction, parsed.slot, name, context.year);
}

/**
 * The label of a list's column (a filter, a sort), or of a column of its file (`inFile`), from the
 * list's own field labels. Null when the app has none.
 */
function columnName(field: string, context: AuditValueContext, inFile = false): string | null {
  const amount = amountColumnName(field, context);
  if (amount) return amount;
  const resource = isPlainObject(context.snapshot) && typeof context.snapshot.resource === 'string' ? context.snapshot.resource : null;
  if (resource) {
    const named = own(own(EXPORT_RESOURCE_COLUMN_KEYS, resource), field);
    const inList = named ? screenLabel(context, named) : null;
    const label = (inFile ? null : inList)
      ?? screenLabel(context, `common:csv.fields.${own(EXPORT_RESOURCE_CSV_FIELDS, resource) ?? resource}.${field}`)
      ?? inList;
    if (label) return label;
  }
  const family = familyContext(context);
  if (family.table && family.table !== context.table) {
    const label = auditFieldLabel(field, context.t, family.table);
    if (label !== field) return label;
  }
  const label = storedFieldLabel(field, context) ?? columnLabel(field, context);
  if (label) return label;
  // A dimension's own column (`analytics_<dimension id>`).
  if (field.startsWith('analytics_') && isFreeValue(field.slice('analytics_'.length))) return screenLabel(context, 'ops:reports.filters.dimension');
  // The row's own id, and the name a list shows for a linked record (`supplier_name`, `task_type_name`): the record's label.
  if (field === 'id') return screenLabel(context, 'auditLogs.exportParams.idColumn');
  const linked = /^(.+)_name$/.exec(field);
  return linked ? columnName(`${linked[1]}_id`, context) : null;
}

function filterName(field: string, context: AuditValueContext, inFile = false): ExportPiece {
  const label = columnName(field, context, inFile);
  return label ? plainPiece(label) : rawValue(field, context);
}

/** The label of a parameter the app knows. Null for any other: it goes to "Other parameters". */
function paramLabel(key: string, context: AuditValueContext): string | null {
  const resource = isPlainObject(context.snapshot) ? context.snapshot.resource : undefined;
  const familyKey = typeof resource === 'string' ? own(own(EXPORT_FAMILY_PARAM_LABEL_KEYS, resource), key) : undefined;
  const ownLabel = familyKey ? screenLabel(context, familyKey) : null;
  if (ownLabel) return ownLabel;
  const mapped = own(EXPORT_PARAM_LABEL_KEYS, key);
  if (mapped) {
    const label = screenLabel(context, mapped);
    if (label) return label;
  }
  return storedFieldLabel(key, context) ?? storedFieldLabel(enumFieldName(key), context);
}

function flagText(code: string, context: AuditValueContext): string | null {
  if (code === 'true' || code === '1') return context.t('auditLogs.values.yes');
  if (code === 'false' || code === '0') return context.t('auditLogs.values.no');
  return null;
}

/**
 * One parameter token: its screen label when one exists; a value the person typed or picked as it
 * is; any other value shown as sent, in the technical style.
 */
function oneParamToken(key: string, part: string, context: AuditValueContext): ExportPiece {
  const code = part.trim();
  if (!code) return plainPiece('');
  // The list of one email (`digest`, its id): an id says nothing to the reader, so the line says Yes.
  if (EXPORT_FLAG_PARAMS.has(key) || key === 'digest') {
    const flag = flagText(key === 'digest' ? '1' : code, context);
    if (flag) return plainPiece(flag);
  }
  if (key === 'statuses') {
    const status = portfolioStatusLabel(code, context);
    if (status) return plainPiece(status);
  }
  const yearColumn = EXPORT_YEAR_COLUMN_PARAMS.has(key) ? /^(\d{4}):(.+)$/.exec(code) : null;
  if (yearColumn) {
    const column = columnLabel(yearColumn[2], context);
    return column ? plainPiece(`${yearColumn[1]} ${column}`) : joinPieces([plainPiece(yearColumn[1]), rawValue(yearColumn[2], context)], ' ')!;
  }
  if (key === 'language' || key === 'lang') {
    const name = own(EXPORT_LANGUAGE_NAMES, code.toLowerCase());
    if (name) return plainPiece(name);
  }
  if (EXPORT_COLUMN_PARAMS.has(key)) {
    const label = columnLabel(code, context);
    if (label) return plainPiece(label);
  }
  // The tables an audit log search or list names, as the audit log names them.
  if (EXPORT_TABLE_PARAMS.has(key)) {
    const label = screenLabel(context, `auditLogs.tableNames.${code}`);
    if (label) return plainPiece(label);
  }
  // The choice of columns of an export dialog, named as the dialog names it.
  if (key === 'preset') {
    const resource = isPlainObject(context.snapshot) && typeof context.snapshot.resource === 'string' ? context.snapshot.resource : '';
    const label = screenLabel(context, `common:csv.presets.${own(EXPORT_RESOURCE_CSV_FIELDS, resource) ?? resource}.${code}`);
    if (label) return plainPiece(label);
  }
  // The columns a list export holds, named as the list names them.
  if (key === 'fields') return filterName(code, context, true);
  // A sort: its column and its direction (`created_at:DESC`), or its column alone.
  if (key === 'sort') {
    const sort = /^(.+?)(?::(asc|desc))?$/i.exec(code)!;
    const column = filterName(sort[1], context);
    if (!sort[2]) return column;
    const direction = screenLabel(context, `auditLogs.values.sortDirection.${sort[2].toLowerCase()}`);
    return joinPieces([column, direction ? plainPiece(direction) : rawValue(sort[2], context)])!;
  }
  const mapped = own(own(EXPORT_VALUE_LABEL_KEYS, key), code) ?? own(own(EXPORT_VALUE_LABEL_KEYS, key), code.toLowerCase());
  if (mapped) {
    const label = screenLabel(context, mapped);
    if (label) return plainPiece(label);
  }
  const pair = exportPairToken(key, code, context);
  if (pair) return pair;
  if (EXPORT_FREE_TEXT_PARAMS.has(key)) return maskUuids(code, context);
  if (key !== 'amountYears') {
    // A code of the list the export holds, else of the field's own list.
    const enumerated = enumerationLabel(enumFieldName(key), code, familyContext(context)) ?? enumerationLabel(enumFieldName(key), code, context);
    if (enumerated) return plainPiece(enumerated);
  }
  return isFreeValue(code) && !hasClosedList(key, context) ? maskUuids(code, context) : rawValue(code, context);
}

function paramTokens(key: string, value: unknown, context: AuditValueContext): ExportPiece | null {
  if (typeof value === 'boolean') {
    return plainPiece(context.t(value ? 'auditLogs.values.yes' : 'auditLogs.values.no'));
  }
  if (value === null || value === undefined) return null;
  const items = asItemList(value);
  const parts = items ?? (typeof value === 'string' || typeof value === 'number' ? splitComma(String(value)) : null);
  if (parts && key === 'analytics') return analyticsTokens(parts, context);
  if (parts) return joinPieces(parts.map((part) => oneParamToken(key, part, context)));
  return rawValue(compactJson(value), context);
}

/**
 * One value of a column filter: its label in the list the export holds; on a column without a
 * closed list, the name or text as it is; any other value of a column with one, as sent
 * (`hasClosedList`, as for the parameters).
 */
function filterToken(field: string, value: string, context: AuditValueContext): ExportPiece {
  const resource = isPlainObject(context.snapshot) && typeof context.snapshot.resource === 'string' ? context.snapshot.resource : '';
  const choices = own(EXPORT_RESOURCE_VALUE_KEYS, resource);
  const choiceKey = own(choices, `${field}.${value}`) ?? (own(choices, field) && `${own(choices, field)}.${value}`);
  const choice = choiceKey ? screenLabel(context, choiceKey) : null;
  if (choice) return plainPiece(choice);
  const family = familyContext(context);
  const label = enumerationLabel(field, value, family) ?? enumerationLabel(field, value, context);
  if (label) return plainPiece(label);
  return hasClosedList(field, context) ? rawValue(value, context) : maskUuids(value, context);
}

/** The kind of a value a filter form holds: a text, a number, a date of the grid, or null. */
type FilterFieldKind = 'text' | 'number' | 'date' | 'null';

/**
 * A column filter in the grammar of the grid (the models AG Grid writes and the person saw on
 * screen): the detail says what was asked, not what a list's own reader did with it. The fields of the model besides `filterType` and `type`, each with its kind, and how the detail
 * says it: a sign before the value, a word of the grid, or a range "from – to".
 */
type FilterForm = { fields: Readonly<Record<string, FilterFieldKind>>; sign?: string; word?: string; range?: true };

const FILTER_FORMS: Readonly<Record<string, FilterForm>> = (() => {
  const forms: Record<string, FilterForm> = {};
  const signs: Record<string, string> = { equals: '=', notEqual: '\u2260', lessThan: '<', lessThanOrEqual: '\u2264', greaterThan: '>', greaterThanOrEqual: '\u2265' };
  for (const [type, sign] of Object.entries(signs)) {
    // A text compares only by equality: any other comparison is the server's default, `contains`.
    if (type === 'equals' || type === 'notEqual') forms[`text:${type}`] = { fields: { filter: 'text' }, sign };
    forms[`number:${type}`] = { fields: { filter: 'number' }, sign };
    forms[`date:${type}`] = { fields: { dateFrom: 'date', dateTo: 'null' }, sign };
  }
  for (const type of ['contains', 'notContains', 'startsWith', 'endsWith']) forms[`text:${type}`] = { fields: { filter: 'text' }, word: type };
  forms['number:inRange'] = { fields: { filter: 'number', filterTo: 'number' }, range: true };
  forms['date:inRange'] = { fields: { dateFrom: 'date', dateTo: 'date' }, range: true };
  for (const type of ['blank', 'notBlank']) {
    forms[`text:${type}`] = { fields: {}, word: type };
    forms[`number:${type}`] = { fields: {}, word: type };
  }
  // A date filter holds both its dates, null when unused; only a date reads `empty` and `notEmpty`.
  for (const [type, word] of [['blank', 'blank'], ['notBlank', 'notBlank'], ['empty', 'blank'], ['notEmpty', 'notBlank']]) {
    forms[`date:${type}`] = { fields: { dateFrom: 'null', dateTo: 'null' }, word };
  }
  return forms;
})();

const GRID_PACKAGE_TEXTS: Readonly<Record<string, Record<string, string>>> = {
  en: AG_GRID_LOCALE_EN,
  fr: AG_GRID_LOCALE_FR,
  de: AG_GRID_LOCALE_DE,
  es: AG_GRID_LOCALE_ES,
};

/** A word of the grid's filters in the reader's language: the app's own wording first (`grid`), else AG Grid's. */
function gridWord(context: AuditValueContext, key: string): string | null {
  return screenLabel(context, `grid:${key}`) ?? own(own(GRID_PACKAGE_TEXTS, context.locale.toLowerCase().split('-')[0]), key) ?? null;
}

/** A text as the grid sends it: not empty, no space around. */
function isCleanText(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value === value.trim();
}

/** One field of a filter form, said in the reader's format; null when its value is not of the form's kind. */
function filterField(field: string, kind: FilterFieldKind, value: unknown, context: AuditValueContext): ExportPiece | null {
  if (kind === 'number') {
    // A number written in plain decimals, said in the reader's format only when that keeps every digit.
    // Beyond the safe integers, the number already lost digits when the screen read it.
    if (typeof value !== 'number' || Math.abs(value) > Number.MAX_SAFE_INTEGER || !/^-?\d+(\.\d+)?$/.test(String(value))) return null;
    const parts = new Intl.NumberFormat(context.locale, { maximumFractionDigits: 20 }).formatToParts(value);
    const digits = parts.map((part) => (part.type === 'group' ? '' : part.type === 'decimal' ? '.' : part.type === 'minusSign' ? '-' : part.value)).join('');
    return digits === String(value) ? plainPiece(parts.map((part) => part.value).join('')) : null;
  }
  if (kind === 'date') {
    // The grid's date (`2026-01-31 00:00:00`), a day of the calendar: the server compares by day.
    const day = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?: 00:00:00)?$/.exec(value) : null;
    if (!day) return null;
    const date = new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])));
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${day[1]}-${day[2]}-${day[3]}`) return null;
    const said = dateText(`${day[1]}-${day[2]}-${day[3]}`, context.locale);
    return said ? plainPiece(said) : null;
  }
  return isCleanText(value) ? filterToken(field, value, context) : null;
}

/**
 * One column filter read in words, or null unless its model is exactly one of the forms the
 * grid writes (`FILTER_FORMS`, a set of texts): its type said, its operator one of the
 * type's, no field besides the form's, each value of the form's kind.
 */
function readFilterModel(field: string, model: Record<string, unknown>, context: AuditValueContext): ExportPiece | null {
  const keys = Object.keys(model).sort().join(',');
  if (model.filterType === 'set') {
    const exclude = keys === 'filterType,mode,values' && model.mode === 'exclude';
    if (keys !== 'filterType,values' && !exclude) return null;
    if (!Array.isArray(model.values) || model.values.length === 0 || !model.values.every(isCleanText)) return null;
    const values = joinPieces(model.values.map((value) => filterToken(field, value, context)));
    if (!values) return null;
    // Every value but these ("all but"): the sign of a difference before the list.
    return exclude ? joinPieces([plainPiece('\u2260'), values], ' ') : values;
  }
  const name = `${String(model.filterType)}:${String(model.type)}`;
  const form = Object.prototype.hasOwnProperty.call(FILTER_FORMS, name) ? own(FILTER_FORMS, name) : undefined;
  if (!form || keys !== ['filterType', 'type', ...Object.keys(form.fields)].sort().join(',')) return null;
  const said: ExportPiece[] = [];
  for (const [key, kind] of Object.entries(form.fields)) {
    if (kind === 'null') {
      if (model[key] !== null) return null;
      continue;
    }
    const piece = filterField(field, kind, model[key], context);
    if (!piece) return null;
    said.push(piece);
  }
  if (form.range) return joinPieces(said, ' \u2013 ');
  const head = form.sign ?? (form.word ? gridWord(context, form.word) : null);
  return head ? joinPieces([plainPiece(head), ...said], ' ') : null;
}

/**
 * One column filter: read in words when it is one of the forms the grid writes, else as sent
 * (compact JSON). The reader's three silences (`formatExportQuery`): the grid's "no filter",
 * `filters` with no column and a column whose model is exactly null, and a parameter "all" a
 * filter on the column of the same name narrows.
 */
function filterPiece(field: string, filter: unknown, context: AuditValueContext): ExportPiece {
  const read = isPlainObject(filter) ? readFilterModel(field, filter, context) : null;
  return read ?? rawValue(compactJson(filter), context);
}

/** A parameter the app has no label for, as sent (`key=value`): ids still named. */
function otherParamPiece(key: string, value: unknown, context: AuditValueContext): ExportPiece {
  // A text or a list of texts as the address sends it (`a,b`); anything else, an empty or blank
  // text included, as compact JSON, so that nothing sent reads as nothing.
  const sent = typeof value === 'string' && value.trim() !== ''
    ? value
    : Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && item.trim() !== '')
      ? value.join(',')
      : compactJson(value);
  return joinPieces([rawValue(`${key}=`, context), rawValue(sent, context)], '') ?? rawValue(`${key}=`, context);
}

/** French spacing on the plain parts: the parts shown as sent stay as sent. */
function spacedParts(parts: AuditTextPart[], locale: string): AuditTextPart[] {
  if (!isFrenchLocale(locale)) return parts;
  return parts.map((part) => (part.raw ? part : { text: frenchSpacing(part.text) }));
}

/**
 * An export's parameters as "name: value" lines. Column and filter names use their screen label
 * when one exists. The parameters the app has no label for close the list on one "Other
 * parameters" line, as sent, with every parameter the detail does not read: an empty value, the
 * export's own `ctx` and `truncated`. A value without a label is shown as sent after its parameter's name.
 */
function formatExportQuery(query: Record<string, unknown>, context: AuditValueContext): AuditValue {
  const lines: ExportPiece[] = [];
  const others: ExportPiece[] = [];
  const columns = parseObject(query.filters);
  for (const [key, value] of Object.entries(query)) {
    // The third silence: a parameter "all" narrowed by a filter on the column of the same name says
    // nothing the filter does not (`status=all` with a filter on `status`).
    if (value === 'all' && columns && own(columns, key) != null) continue;
    if (key === 'filters') {
      const model = parseObject(value);
      // An object of column filters, one line per column. Two of the reader's three silences, both the
      // grid's way of saying "no filter": an object with no column (`{}`), and a column whose model
      // is exactly null. Any other form of `filters` stays among the other parameters, as sent.
      if (model) {
        for (const [field, filter] of Object.entries(model)) {
          if (filter === null) continue;
          // A column with no name: its name shown as sent, so the filter never reads without its column.
          const name = field.trim() ? filterName(field, context) : rawValue(compactJson(field), context);
          lines.push(pairPiece(name, filterPiece(field, filter, context), context.locale));
        }
        continue;
      }
    }
    const label = paramLabel(key, context);
    const piece = label ? paramTokens(key, value, context) : null;
    if (label && piece) lines.push(pairPiece(plainPiece(label), piece, context.locale));
    else others.push(otherParamPiece(key, value, context));
  }
  const other = joinPieces(others);
  if (other) lines.push(pairPiece(plainPiece(context.t('auditLogs.exportParams.others')), other, context.locale));
  const all = joinPieces(lines, '\n');
  if (!all) return { text: DASH };
  const parts = spacedParts(all.parts, context.locale);
  return {
    text: parts.map((part) => part.text).join(''),
    title: all.title,
    ...(parts.some((part) => part.raw) ? { parts } : {}),
  };
}

/** The resource, the file format and the parameters of an export, the list of an import. Null for any other field. */
function formatExportValue(value: unknown, field: string, context: AuditValueContext): AuditValue | null {
  if (context.table === IMPORT_EVENT_TABLE && field === 'list' && typeof value === 'string') {
    const key = importListKey(value);
    return { text: (key ? screenLabel(context, `auditLogs.exportResources.${key}`) : null) ?? (value.trim() || DASH) };
  }
  if (context.table !== EXPORT_EVENT_TABLE) return null;
  if (field === 'resource' && typeof value === 'string') {
    const key = exportResourceKey(value);
    const label = key ? screenLabel(context, `auditLogs.exportResources.${key}`) : null;
    const text = value.trim();
    return { text: label ?? (text || DASH) };
  }
  if (field === 'format' && (typeof value === 'string' || typeof value === 'number')) {
    const label = pieceText(oneParamToken('format', String(value), context));
    const stored = String(value).trim();
    if (label && label !== stored) return { text: label };
    return null;
  }
  if (field === 'query') {
    const query = parseObject(value);
    if (query) return formatExportQuery(query, context);
  }
  return null;
}

/**
 * The text of a value cell: empty marker, yes/no, short dates, locale numbers, scalar lists,
 * one-line JSON for objects, the name of a person or a readable neighbour instead of an id,
 * and the screen label of a known enumeration. An export names its resource, its file format
 * and its parameters. A code with no label stays as stored.
 */
export function formatAuditValue(value: unknown, field: string, given: AuditValueContext): AuditValue {
  const context = given.table && auditReadTable(given.table) !== given.table ? { ...given, table: auditReadTable(given.table) } : given;
  const level = roleRightLevelText(value, field, context);
  if (level) return level;
  if (value === null || value === undefined) return { text: DASH };
  const exported = formatExportValue(value, field, context);
  if (exported) return exported;
  const weeklyReview = weeklyReviewText(value, field, context);
  if (weeklyReview) return weeklyReview;
  if (field === LINKED_RECORDS_FIELD && Array.isArray(value)) return linkedRecordsText(value, context);
  const copiedKind = own(COPIED_LINK_KINDS, field);
  if (copiedKind && Array.isArray(value)) return copiedLinksText(value, copiedKind, context);
  if (field === 'mode' && isDataAccessSnapshot(context.snapshot)) {
    const mode = dataAccessModeText(value, context);
    if (mode) return mode;
  }
  if (field === 'nodes' && Array.isArray(value) && isDataAccessSnapshot(context.snapshot)) {
    return dataAccessNodesText(value, context);
  }
  // The secret of a connection is kept as its presence (`{ present, shape }`): the row says
  // whether one is set, never how it is built.
  if (field === 'credential' && isPlainObject(value) && typeof value.present === 'boolean') {
    return { text: context.t(value.present ? 'auditLogs.values.yes' : 'auditLogs.values.no') };
  }
  if (typeof value === 'boolean') return { text: context.t(value ? 'auditLogs.values.yes' : 'auditLogs.values.no') };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { text: String(value) };
    const scale = own(SHOWN_SCALES, `${context.table ? auditReadTable(context.table) : ''}.${field}`);
    // A number its screen shows in another unit: as the screen shows it, whole or with one decimal.
    if (scale) return { text: new Intl.NumberFormat(context.locale, { maximumFractionDigits: 1, useGrouping: false }).format(value / scale) };
    if (Number.isInteger(value) && SHOWN_DURATIONS.has(`${context.table ? auditReadTable(context.table) : ''}.${field}`)) {
      const [unit, size] = DURATION_UNIT_SECONDS.find(([, seconds]) => value % seconds === 0)!;
      return { text: `${(value / size).toLocaleString(context.locale)} ${context.t(`common:durationField.units.${unit}`, { count: value / size })}` };
    }
    // A year or an account number is a label, not a quantity: 2026 and 1300, never 2,026 or 1,300.
    return {
      text: isYearField(field) || NUMBER_IDENTIFIER_FIELDS.has(field)
        ? String(value)
        : withShownUnit(value.toLocaleString(context.locale), field, context),
    };
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return { text: DASH };
    if (isUserIdField(field)) {
      const neighbour = neighbourName(context.snapshot, field);
      if (neighbour) return { text: neighbour };
      const served = referencedText(context, text);
      if (served) return served;
      const name = context.users?.get(text);
      return name ? { text: name } : identifier(context, text);
    }
    const country = countryText(field, text, context.locale);
    if (country) return { text: country };
    const date = dateText(text, context.locale);
    if (date) return { text: date };
    if (UUID_PATTERN.test(text)) {
      if (EXTERNAL_UUID_FIELDS.has(`${context.table ? auditReadTable(context.table) : ''}.${field}`)) return { text };
      const served = referencedText(context, text);
      if (served) return served;
      const neighbour = neighbourName(context.snapshot, field);
      return neighbour ? { text: neighbour } : identifier(context, text);
    }
    const label = enumerationLabel(field, text, context);
    if (label) return { text: label };
    const decimal = decimalText(field, text, context);
    if (decimal) return { text: withShownUnit(decimal, field, context) };
    return { text: value };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return { text: DASH };
    const scalars = value.every((item) => item === null || item === undefined || ['string', 'number', 'boolean'].includes(typeof item));
    // A list of ids: each the record the API names (its name, its kind, "deleted", else
    // "Identifier"), one per line as the linked records read.
    if (scalars && value.some(isIdText)) {
      const texts = value.map((item) => formatAuditValue(item, field, context).text);
      return { text: texts.join('\n'), title: texts.join(', ') };
    }
    if (scalars) return { text: value.map((item) => scalarText(item, field, context)).join(', ') };
    // A list of objects: one line per element, its name, else its values in words.
    if (value.every(isPlainObject)) {
      const texts = value.map((item) => elementText(item as Record<string, unknown>, context));
      return { text: texts.join('\n'), title: texts.join(', ') };
    }
    return jsonValue(namedIds(value, context));
  }
  // An empty object holds nothing to show.
  if (isPlainObject(value) && Object.keys(value).length === 0) return { text: DASH };
  if (typeof value === 'object') return jsonValue(namedIds(value, context));
  return { text: String(value) };
}

/**
 * One element of a list of objects: a costed line in the words of the lines editor; an element with
 * a name, by its name; any other, field by field, each by its label and its value in words.
 */
function elementText(item: Record<string, unknown>, context: AuditValueContext): string {
  const costed = costedLineText(item, context);
  if (costed) return costed;
  const calendarIssue = calendarIssueText(item, context);
  if (calendarIssue) return calendarIssue;
  const name = RECORD_NAME_FIELDS.map((key) => trimmedText(item[key])).find(Boolean);
  if (name) return name;
  return fieldsText(item, context) || DASH;
}

/**
 * The fields of an object, each as "label: value", joined: never a hidden, noise or empty field. A
 * nested object reads the same way in parentheses, never as JSON. In an object, only the fields of
 * an id are ids: a description that reads as one stays as written.
 */
function fieldsText(item: Record<string, unknown>, context: AuditValueContext): string {
  const table = context.table ?? '';
  return Object.entries(item)
    .filter(([key, part]) => !isEmptyValue(part) && !omitted(key, 'create', table))
    .map(([key, part]) => {
      const text = isIdText(part) && !isNestedIdKey(key) ? part
        : isPlainObject(part) ? `(${fieldsText(part, context) || DASH})`
          : Array.isArray(part) && part.length > 0 && part.every(isPlainObject)
            ? part.map((inner) => `(${elementText(inner as Record<string, unknown>, context)})`).join(', ')
            : formatAuditValue(part, key, context).text;
      return exportPair(auditFieldLabel(key, context.t, table), text, context.locale);
    })
    .join(' · ');
}

/** A calendar a column copy could not keep, in the words of the copy preview; null for any other element. */
function calendarIssueText(item: Record<string, unknown>, context: AuditValueContext): string | null {
  if (!BUDGET_LINE_AUDIT_TABLES.has(context.table ?? '') || typeof item.kind !== 'string') return null;
  if (!['fallback', 'missing', 'disabled'].includes(item.kind) || typeof item.calendar !== 'string') return null;
  const line = trimmedText(item.line) || context.t('ops:operations.copyBudget.lineNumber', { n: item.lineNumber ?? '' });
  const year = isPlainObject(context.snapshot) ? context.snapshot.destinationYear : undefined;
  return context.t(`ops:operations.copyBudget.calendarIssue.${item.kind}`, {
    line, year: year ?? '', calendar: item.calendar, fallback: trimmedText(item.fallback) || '',
  });
}

const LINE_UNITS = new Set(['people', 'days', 'pieces']);
const LINE_BASES = new Set(['per_day', 'per_month', 'per_piece']);
const LINE_FREQUENCIES = new Set(['per_month', 'once']);

/**
 * A line of a column's calculation, as the budget tab's lines editor writes it (`lineText`); null
 * for any other element, and for a line the editor cannot write (an unknown unit, a period with no
 * month), which then reads field by field.
 */
function costedLineText(item: Record<string, unknown>, context: AuditValueContext): string | null {
  if (!ROUND_INPUT_TABLES.has(context.table ?? '')) return null;
  const { quantity_unit: unit, price_basis: basis, frequency, period_start: start, period_end: end } = item;
  if (!LINE_UNITS.has(String(unit)) || !LINE_BASES.has(String(basis)) || !LINE_FREQUENCIES.has(String(frequency))) return null;
  if (!isYmd(start as string) || !isYmd(end as string)) return null;
  const once = frequency === 'once' && start === end;
  if (!once && activeMonths(Number(String(start).slice(0, 4)), start as string, end as string).length === 0) return null;
  if (item.quantity == null || item.unit_price == null) return null;
  const t = ((key: string, options?: Record<string, unknown>) => context.t(`ops:${key}`, options)) as unknown as TFunction;
  return lineText(t, context.locale, {
    label: typeof item.label === 'string' ? item.label : '',
    quantity_unit: unit as QuantityUnit,
    quantity: String(item.quantity),
    unit_price: String(item.unit_price),
    price_basis: basis as PriceBasis,
    frequency: frequency as Frequency,
    days_per_month: item.days_per_month == null ? null : String(item.days_per_month),
    period_start: start as string,
    period_end: end as string,
  });
}

function isIdText(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

/** A key of a nested object that holds an id (`id`, `location_id`, `owner_ids`): any other text stays as written. */
export function isNestedIdKey(key: string): boolean {
  return key === 'id' || /_ids?$/.test(key);
}

/**
 * A value kept whole (a list of objects), each id it holds replaced by the record the API names. In
 * an object, only the fields of an id are ids: a description that reads as one stays as written.
 */
function namedIds(value: unknown, context: AuditValueContext, idPlace = true): unknown {
  if (isIdText(value)) return idPlace ? (referencedText(context, value.trim()) ?? identifier(context, value)).text : value;
  if (Array.isArray(value)) return value.map((item) => namedIds(item, context, idPlace));
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, namedIds(item, context, isNestedIdKey(key))]));
  return value;
}

// The rights of a role (`roles`, `permissions.<right>`): the module alone, its level, and "None"
// for no right, as the roles screen and the role's history name them (`utils/permissionLabels.ts`).

function isRoleRight(resource: string): boolean {
  return Object.prototype.hasOwnProperty.call(RESOURCE_LABELS, resource);
}

/** The right a row's path names (`permissions › <right>`), else null. */
function roleRightOfPath(path: AuditPathSegment[]): string | null {
  const [parent, segment] = path;
  if (path.length !== 2 || !('field' in parent) || parent.field !== 'permissions' || !('field' in segment)) return null;
  return isRoleRight(segment.field) ? segment.field : null;
}

/** The level of a right of a role, "None" when it has none, on the roles table only. */
function roleRightLevelText(value: unknown, field: string, context: AuditValueContext): AuditValue | null {
  if (context.table !== 'roles' || !isRoleRight(field)) return null;
  const level = typeof value === 'string' && value.trim() ? value.trim() : value == null || value === '' ? 'none' : null;
  return level ? { text: rightLevelLabel(context.t as unknown as TFunction, level, field) } : null;
}
