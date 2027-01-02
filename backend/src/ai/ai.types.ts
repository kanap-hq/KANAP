import { EntityManager } from 'typeorm';
import { z } from 'zod';
import type { TenantRun } from '../common/tenant-runner';
import type { BudgetFileChoice } from '../spend/budget-file/types';
import type { ImportLookalikes } from '../common/csv/csv-lookalikes';
import type { ImportUpdate } from '../common/csv-sheet/master-data';
import type { ImportNameMatch, ImportRefusedProposal } from '../common/name-matching';

export type AiSurface = 'chat' | 'mcp';
export type AiAuthMethod = 'jwt' | 'api_key' | 'oauth';
export type AiMutationWriteToolName =
  | 'import_ticket'
  | 'import_glpi_ticket'
  | 'create_task'
  | 'create_master_data_record'
  | 'create_business_record'
  | 'create_document'
  | 'write_financial_plan'
  | 'adjust_funded_effort'
  | 'validate_roadmap'
  | 'set_cost_share'
  | 'add_cost_item'
  | 'update_master_data_record'
  | 'update_business_record'
  | 'update_incident_links'
  | 'update_technology_links'
  | 'update_technology_versions'
  | 'update_technology_people'
  | 'update_technology_web_links'
  | 'set_technology_vulnerability_alerts'
  | 'change_software_type'
  | 'set_application_software'
  | 'update_end_of_support_actions'
  | 'change_vulnerability_state'
  | 'change_interface_instances'
  | 'change_interface_jobs'
  | 'change_interface_route'
  | 'bulk_update_budget_lines'
  | 'align_budget_lines_linked_values'
  | 'bulk_update_applications'
  | 'update_entity_relations'
  | 'update_document_content'
  | 'update_document_metadata'
  | 'update_document_relations'
  | 'publish_document'
  | 'update_task_fields'
  | 'update_task_status'
  | 'update_task_assignee'
  | 'add_incident_note'
  | 'change_incident_state'
  | 'set_incident_confidentiality'
  | 'add_task_comment'
  | 'delete_record'
  | 'prepare_import_mapping';
export type AiToolCategory = 'discovery' | 'authoritative' | 'inspection' | 'mutation';
export type AiToolName =
  | 'search_all'
  | 'describe_entity_filters'
  | 'query_entities'
  | 'aggregate_entities'
  | 'get_filter_values'
  | 'get_application_classification_catalog'
  | 'get_entity_detail'
  | 'get_entity_context'
  | 'get_entity_comments'
  | 'get_record_history'
  | 'get_roadmap'
  | 'search_knowledge'
  | 'get_document'
  | 'list_help_topics'
  | 'read_help_section'
  | 'find_setting'
  | 'search_cve_names'
  | 'get_software_inventory'
  | 'get_vulnerability_updates'
  | 'web_search'
  | 'describe_import_template'
  | AiMutationWriteToolName
  | 'update_task_assignees'
  | 'prepare_mutation_plan'
  | 'undo_preview';

/** The families the search index covers (`search_index_refresh_<type>`), which `search_all` searches. */
export const AI_SEARCH_ENTITY_TYPES = [
  'accounts',
  'analytics_categories',
  'applications',
  'assets',
  'budget_lines',
  'business_processes',
  'chart_of_accounts',
  'companies',
  'connections',
  'contacts',
  'contracts',
  'departments',
  'documents',
  'incidents',
  'interfaces',
  'locations',
  'projects',
  'requests',
  'suppliers',
  'tasks',
  'technologies',
  'users',
  'utilities',
] as const;

/**
 * The families query_entities, aggregate_entities and get_filter_values read: every searched
 * family, and the ones with no search index. `vulnerabilities` (the CVE rows of the technologies,
 * `query/ai-vulnerabilities.query.ts`) is listed only: `search_all` does not search it.
 * `technology_versions` (the versions of the technologies, `query/ai-technologies.query.ts`),
 * `support_gaps` and `support_deadlines` (the End of support report, `query/ai-support.query.ts`)
 * are listed only too: they have no record detail of their own. `roles` and `role_permissions`
 * (Admin › Roles, `query/ai-roles.query.ts`) are not searched either; a role has a detail (its
 * rights), a row of `role_permissions` none. `data_access` (Admin › Data access,
 * `query/ai-data-access.query.ts`) is listed only: a row names a person, whose access is in their
 * users detail. `chargeback` and `chargeback_lines` (Reporting › Global and Company chargeback,
 * `query/ai-chargeback.query.ts`) are listed only: their rows are computed by the report.
 * `cost_centers` (Master data › Cost centers, `query/ai-cost-centers.query.ts`),
 * `working_day_calendars` and `analytics_axes` have no search index: `search_all` searches them by
 * code and by name through their reads (`AI_SEARCH_REFERENCE_ENTITY_TYPES`); each has a detail.
 * `exchange_rates` (the rate matrix and the currency settings, `query/ai-exchange-rates.query.ts`)
 * is listed only: a rate is a cell of a year's set, not a record. `contributors` (Portfolio ›
 * Contributors, `query/ai-contributors.query.ts`) has no search index either: `search_all` searches
 * them by `MEM-n` and by name through their read; each has a detail.
 */
export const AI_QUERY_ENTITY_TYPES = [
  ...AI_SEARCH_ENTITY_TYPES, 'vulnerabilities', 'technology_versions', 'support_gaps', 'support_deadlines', 'roles', 'role_permissions',
  'data_access',
  'chargeback', 'chargeback_lines',
  'cost_centers',
  'working_day_calendars', 'analytics_axes',
  'exchange_rates',
  'contributors',
] as const;

/**
 * The families get_entity_detail reads: every queried family but the ones with no record detail.
 * A version is a row of its technology's detail; the two report families are computed rows with
 * no page of their own.
 */
export const AI_DETAIL_ENTITY_TYPES = AI_QUERY_ENTITY_TYPES.filter(
  (type) => type !== 'technology_versions' && type !== 'support_gaps' && type !== 'support_deadlines' && type !== 'role_permissions'
    && type !== 'data_access'
    && type !== 'chargeback' && type !== 'chargeback_lines'
    && type !== 'exchange_rates',
) as [
  Exclude<(typeof AI_QUERY_ENTITY_TYPES)[number], 'technology_versions' | 'support_gaps' | 'support_deadlines' | 'role_permissions' | 'data_access' | 'chargeback' | 'chargeback_lines' | 'exchange_rates'>,
  ...Array<Exclude<(typeof AI_QUERY_ENTITY_TYPES)[number], 'technology_versions' | 'support_gaps' | 'support_deadlines' | 'role_permissions' | 'data_access' | 'chargeback' | 'chargeback_lines' | 'exchange_rates'>>,
];

export const AI_CONTEXT_ENTITY_TYPES = [
  'applications',
  'assets',
  'projects',
  'requests',
  'tasks',
  'technologies',
  'utilities',
  'contracts',
  'business_processes',
] as const;

/**
 * The `search_index.entity_type` values of the budget lines: the index keeps one type per nature
 * (they are baked into SQL functions, triggers and a RLS policy, `search_index`), and the AI
 * surface exposes the family `budget_lines` only. No migration.
 */
export const BUDGET_LINE_INDEX_ENTITY_TYPES = ['spend_items', 'capex_items'] as const;

/**
 * The index types a searched family reads on `search_index`: the budget lines read both natures,
 * every other family its own type.
 */
export function searchIndexEntityTypesFor(entityType: AiSearchEntityType): readonly string[] {
  return entityType === 'budget_lines' ? BUDGET_LINE_INDEX_ENTITY_TYPES : [entityType];
}

/** The AI family of an index row: a budget line of either nature reads `budget_lines`. */
export function aiSearchEntityTypeOfIndexRow(indexEntityType: string): AiSearchEntityType | null {
  if (indexEntityType === 'spend_items' || indexEntityType === 'capex_items') return 'budget_lines';
  return (AI_SEARCH_ENTITY_TYPES as readonly string[]).includes(indexEntityType)
    ? indexEntityType as AiSearchEntityType
    : null;
}

export const AiSearchEntityTypeSchema = z.enum(AI_SEARCH_ENTITY_TYPES);

/**
 * The reference data `search_all` searches without an index, by code and by name, through the
 * reads of their families (`AiQueryExecutor.searchReferenceData`): lists of a few dozen rows.
 * The exchange rates are cells of a year's set, not records: they are not searched.
 */
export const AI_SEARCH_REFERENCE_ENTITY_TYPES = ['cost_centers', 'working_day_calendars', 'analytics_axes', 'contributors'] as const;
export type AiSearchReferenceEntityType = (typeof AI_SEARCH_REFERENCE_ENTITY_TYPES)[number];

/** The families `search_all` takes in `entity_types`: the indexed ones and the reference data. */
export const AI_SEARCH_ALL_ENTITY_TYPES = [...AI_SEARCH_ENTITY_TYPES, ...AI_SEARCH_REFERENCE_ENTITY_TYPES] as const;
export const AiSearchAllEntityTypeSchema = z.enum(AI_SEARCH_ALL_ENTITY_TYPES);
export type AiSearchAllEntityType = z.infer<typeof AiSearchAllEntityTypeSchema>;

export const AiQueryEntityTypeSchema = z.enum(AI_QUERY_ENTITY_TYPES);
export const AiDetailEntityTypeSchema = z.enum(AI_DETAIL_ENTITY_TYPES);
export const AiQueryScopeSchema = z.enum(['me', 'my_team']);

export const AiContextEntityTypeSchema = z.enum(AI_CONTEXT_ENTITY_TYPES);

export type AiSearchEntityType = z.infer<typeof AiSearchEntityTypeSchema>;
export type AiContextEntityType = z.infer<typeof AiContextEntityTypeSchema>;
export type AiQueryEntityType = z.infer<typeof AiQueryEntityTypeSchema>;
export type AiDetailEntityType = z.infer<typeof AiDetailEntityTypeSchema>;
export type AiQueryScope = z.infer<typeof AiQueryScopeSchema>;

export type AiExecutionContext = {
  tenantId: string;
  userId: string;
  isPlatformHost: boolean;
  surface: AiSurface;
  authMethod: AiAuthMethod;
  conversationId?: string | null;
  /** Personal simulation tokens from pasted links, server results this turn or the preceding answer. */
  roadmapLinks?: string[];
  /** Display only. The approval takes the actual ranks from the verified proposal. */
  roadmapRankRefs?: string[];
  requestId?: string | null;
  aiApiKeyId?: string | null;
  // Agent definition driving this execution, when the context belongs to an
  // agent run. Lets the LLM client resolve the agent's assigned registry model
  // without threading the definition through every stage service.
  agentId?: string | null;
  /**
   * The language of the screen the request comes from (`screenLanguageOf` of its `Accept-Language`):
   * the person's language when their profile sets none, as the screen then follows the browser.
   */
  screenLanguage?: string | null;
  /**
   * The zone the assistant reads and writes date-times in, for a turn of the chat: the browser's,
   * else the person's own, else UTC (`timeZoneOf`). Absent on the other requests.
   */
  timeZone?: string | null;
};

export type AiExecutionContextWithManager = AiExecutionContext & {
  manager: EntityManager;
};

/**
 * The context of work that calls an outside server while a person waits: it holds no connection,
 * and takes one for each read or write (`inTenant`, execution/ai-tenant-execution.service.ts).
 */
export type AiExecutionContextWithRun = AiExecutionContext & {
  tenantRun: TenantRun;
};

export type AiEntityMetadataScalar = string | number | boolean | null;
export type AiEntityMetadataObject = Record<string, AiEntityMetadataScalar>;
export type AiEntityMetadataValue =
  | AiEntityMetadataScalar
  | AiEntityMetadataObject
  | AiEntityMetadataObject[]
  // A list of names or codes (a budget line's `to_check` and `to_check_names`).
  | string[];
export type AiEntityMetadata = Record<string, AiEntityMetadataValue>;

export type AiEntitySummaryDto = {
  type: AiQueryEntityType | AiContextEntityType;
  id: string;
  ref: string | null;
  label: string;
  status: string | null;
  summary: string | null;
  created_at?: string | null;
  updated_at: string | null;
  match_context?: string | null;
  metadata?: AiEntityMetadata | null;
  /** The record's page, for a family without a business reference the user may open (`ai-page-urls.ts`). */
  page_url?: string;
};

export type AiEntityRelationshipGroupDto = {
  relation: string;
  label: string;
  items: AiEntitySummaryDto[];
  /** Bounded groups (`AI_CONTEXT_GROUP_ITEM_LIMIT`): every linked record, and whether `items` holds fewer. */
  total?: number;
  truncated?: boolean;
};

export type AiKnowledgeContextSourceDto = {
  entity_type: string;
  entity_id: string;
  ref: string | null;
  label: string;
  status: string | null;
};

export type AiKnowledgeContextItemDto = {
  id: string;
  ref: string | null;
  title: string;
  summary: string | null;
  status: string;
  updated_at: string | null;
  created_at: string | null;
  provenance: AiKnowledgeContextSourceDto[];
};

export type AiKnowledgeContextGroupDto = {
  key: string;
  label: string;
  linked_via_label: string;
  total: number;
  items: AiKnowledgeContextItemDto[];
};

export type AiKnowledgeContextDto = {
  access: 'granted' | 'restricted';
  total: number;
  groups: AiKnowledgeContextGroupDto[];
};

export type AiEntityContextPayloadDto = {
  entity: Omit<AiEntitySummaryDto, 'metadata'> & {
    metadata: AiEntityMetadata;
  };
  related: AiEntityRelationshipGroupDto[];
  knowledge: AiKnowledgeContextDto | null;
  /** A linked record the person does not read, which the answer must not turn into "none", and why. */
  fields_withheld?: Array<{ field: string; reason: string }>;
  /** A group that holds only the records the person takes part in (Business Contributor), and why. */
  fields_partial?: Array<{ field: string; reason: string }>;
  /** A project's or a request's costs as its Costs tab gives them to the person (`ai-record-costs.service.ts`). */
  cost?: Record<string, unknown>;
};

export type AiEntityContextDto = AiEntityContextPayloadDto & {
  /** The entity carries an extract of its fields: get_entity_detail gives them all. */
  fields_note?: string;
  total: number;
  returned: number;
  truncated: boolean;
  complete: boolean;
};

export type AiEntityCommentDto = {
  author: string | null;
  content: string | null;
  created_at: string | null;
  updated_at: string | null;
  edited: boolean;
};

export type AiEntityCommentsDto = {
  entity: {
    type: Extract<AiContextEntityType, 'projects' | 'tasks'>;
    id: string;
    ref: string | null;
    label: string;
  };
  items: AiEntityCommentDto[];
  total: number;
  offset: number;
  limit: number;
  returned: number;
  truncated: boolean;
  complete: boolean;
};

export type AiEntityDetailDto = {
  entity: AiEntitySummaryDto;
  data: Record<string, unknown>;
  /** The currency of the amounts, on the families that carry some (`ai-amounts-currency.util.ts`). */
  amounts_currency?: string | null;
  amounts_currency_note?: string;
  /** The line counts of the detail are narrowed by the person's data access (`aiDataAccessCountsNote`). */
  data_access?: 'limited';
  data_access_note?: string;
  /** A linked list the person does not read (null) or reads in part, and why. */
  fields_withheld?: Array<{ field: string; reason: string }>;
  fields_partial?: Array<{ field: string; reason: string }>;
  /** A project's or a request's costs as its Costs tab gives them to the person (`ai-record-costs.service.ts`). */
  cost?: Record<string, unknown>;
  total: number;
  returned: number;
  truncated: boolean;
  complete: boolean;
};

export type AiKnowledgeSearchResultDto = {
  id: string;
  ref: string;
  /** The address of its page: a path in the chat, absolute over MCP. An agent's own reads carry none. */
  page_url?: string | null;
  title: string;
  summary: string | null;
  status: string;
  snippet: string | null;
  score: number | null;
  /** Found by one whole word of the query only (the main search found nothing): a lead, not a source. */
  fallback: boolean;
  library: {
    id: string | null;
    name: string | null;
  };
  updated_at: string | null;
};

export type AiDocumentDto = {
  id: string;
  ref: string;
  /** The address of its page: a path in the chat, absolute over MCP. An agent's own reads carry none. */
  page_url?: string | null;
  title: string;
  summary: string | null;
  status: string;
  content_markdown: string;
  updated_at: string | null;
  /** Unpublished changes, for a person who can write the document; the fields above are the published ones. */
  draft?: { title: string; summary: string | null; content_markdown: string; updated_at: string; updated_by: string | null };
  library: {
    id: string | null;
    name: string | null;
    slug: string | null;
  };
  folder: {
    id: string | null;
    name: string | null;
  };
  document_type: {
    id: string | null;
    name: string | null;
  };
  relations: Record<string, AiEntitySummaryDto[]>;
  contributors: Array<{
    name: string;
    role: string;
    is_primary: boolean;
  }>;
  total: number;
  returned: number;
  truncated: boolean;
  complete: boolean;
};

export type AiToolDefinition<TInput = unknown, TResult = unknown> = {
  name: AiToolName;
  category: AiToolCategory;
  description: string;
  inputSchema: z.ZodType<TInput>;
  inputSummary: Record<string, string>;
  surfaces: AiSurface[];
  readOnly: boolean;
  writePreview?: AiWritePreviewCapabilityDto;
  execute: (
    context: AiExecutionContextWithManager,
    input: TInput,
  ) => Promise<TResult>;
};

export type AiWritePreviewCapabilityDto = {
  entity_type: string;
  fields: string[];
  reversible: boolean;
  prompt_hint: string;
};

export type AiToolListItemDto = {
  name: AiToolName;
  category: AiToolCategory;
  description: string;
  input_summary: Record<string, string>;
  read_only: boolean;
  surfaces: AiSurface[];
  write_preview?: AiWritePreviewCapabilityDto;
};

export type AiMutationPreviewStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'executed'
  | 'expired'
  | 'failed';

/** A budget column, by the measure it stores (`spend/amounts-write.util.ts`). */
type AiPreviewAmountMeasure = 'planned' | 'committed' | 'forecast' | 'actual' | 'expected_landing';

/**
 * The amounts of a budget line for one year, as numbers: the card writes them in the person's
 * language and the line's currency, under the column names of the budget screens.
 */
export type AiPreviewAmounts = {
  year: number | null;
  /** The line's currency code; null when unknown. */
  currency: string | null;
  /** The names the tenant gave its columns; a column missing here keeps the screens' name. */
  column_names: Partial<Record<AiPreviewAmountMeasure, string>>;
  /** A total per column, in the fixed column order. */
  totals?: Partial<Record<AiPreviewAmountMeasure, number>>;
  /** Quarterly amounts of one column. */
  quarters?: { measure: AiPreviewAmountMeasure; values: Record<'Q1' | 'Q2' | 'Q3' | 'Q4', number> };
  /** Monthly amounts: the number of months written. */
  months?: number;
  /** One amount, without a column: a share of a line on a project's or a request's costs. */
  amount?: number;
  /** An amount per fiscal year, without a column: a cost entered by hand. */
  by_year?: Array<{ year: number; amount: number }>;
};

export type AiMutationPreviewChangeDto = {
  label?: string | null;
  from: string | null;
  to: string | null;
  format?: 'text' | 'markdown';
  /** Budget amounts, formatted by the card; `from` and `to` keep an English text of them. */
  amounts?: { from: AiPreviewAmounts | null; to: AiPreviewAmounts | null };
  /** A classification level by its code in the tenant's catalog, named by the card as the screens name it; `from` and `to` keep the catalog's base label. */
  classification?: { catalog: AiPreviewClassificationCatalog; from: string | null; to: string | null };
  /** The items of a relation with their role by code, named by the card as the screens name them; `from` and `to` keep an English text of them. */
  relation_items?: { from: AiPreviewRelationItem[]; to: AiPreviewRelationItem[] };
};

/**
 * The catalog of a relation item's role: an application owner (`business`, `it`), a supplier contact
 * role (`commercial`, `technical`, `support`, `other`), an asset relation (`contains`, `depends_on`),
 * a server role of an asset assignment, or a role typed by a person (`text`, shown as typed).
 */
export type AiPreviewRelationRoleKind = 'owner' | 'contact' | 'asset_relation' | 'server_role' | 'text';

/** One item of a relation on a preview card. */
export type AiPreviewRelationItem = {
  name: string;
  role: { kind: AiPreviewRelationRoleKind; code: string } | null;
  /** The environment of an asset assignment, by code. */
  environment?: string | null;
  /** The cluster that contains the asset, for a host link a cluster's write replaces. */
  host?: string | null;
  /** What goes with an interface a company removal deletes, counted per kind (`legs`, `bindings`, ...), above zero only. */
  contents?: Record<string, number>;
};

/** The list of the application classification catalog a level belongs to. */
export type AiPreviewClassificationCatalog = 'businessCriticalityLevels' | 'cyberCriticalityLevels' | 'dataClasses' | 'recoveryWaves';

/** How the columns of an attached spreadsheet map to an import's template, shown on the preview card. */
export type AiImportMappingPreviewDto = {
  /**
   * The check, in one sentence the model reads first: what the approval creates and updates, in
   * counts, or that there is nothing to import; for the budget file, the lines, suppliers and
   * dimension values by name and what the check matched to existing values (lot I2 of 26.11.9).
   */
  on_approval?: string;
  /** The import, by its key (`applications`, `budget_lines`, ...). */
  import_key: string;
  filename: string;
  /** Data rows of the file. */
  row_count: number;
  /** The template's columns that receive a value, in the template's order. */
  columns: Array<{
    column: string;
    /** The column's title in the person's language. */
    title: string;
    required: boolean;
    kind: string;
    /**
     * The column of the file it is read from (1-based), or null for a value given for every row. `more`:
     * the other columns of a list the file spreads over several.
     */
    source: { position: number; header: string | null; more?: Array<{ position: number; header: string | null }> } | null;
    /** The value written in every row, when the column comes from no column of the file. */
    value: string | null;
    confidence: 'high' | 'medium' | 'low';
    /** Data rows with a value in the source column. */
    filled: number;
    /** Of those, the values the import will not read as they are. */
    unread: number;
    /** The date order or decimal mark the column was read with. */
    read_as: string | null;
    note: string | null;
  }>;
  /** Some values the import will not read, by column (the model reads them too: it may map them with `values`). */
  unread_values: Record<string, string[]>;
  /**
   * Why a column reads no cell at all, by column: its dates use both orders, its numbers both decimal
   * marks, or a column of references holds a value without the family's prefix. `names-not-emails`: a
   * column of e-mails holds people's names; `unread` counts them and its addresses are read.
   */
  read_errors: Record<string, 'mixed-date-orders' | 'mixed-decimal-marks' | 'reference-without-prefix' | 'names-not-emails'>;
  /**
   * The titles of the columns the import matches that the mapping does not fill (an application's
   * supplier found by its publisher), by column: the card names every column by its title. Absent when none.
   */
  matched_titles?: Record<string, string>;
  /** Required columns of the template no column of the file fills. */
  missing_required: Array<{ column: string; title: string }>;
  /** Columns of the file the mapping does not use. */
  unplaced: Array<{ position: number; header: string | null }>;
  /** What the mapping supposes, in the person's words. */
  assumptions: string[];
  /**
   * The first rows as the import will hold them, by template column. A catalog value is named as the
   * screens name it, and so is a value the check matched. `unread` marks the cells the import will
   * not read, shown as the file writes them. The model reads them too.
   */
  sample: { columns: string[]; rows: string[][]; unread: boolean[][] };
  /** Rows a required column leaves blank: the import will refuse them. */
  rows_missing_required: number;
  /** Rows whose required cell holds a value not read (`unread_values` quotes it): the import will refuse them too. */
  rows_unread_required: number;
  /** The import's own check of the file the mapping builds (its dry run), when the card was prepared. */
  validation?: AiImportRunDto | null;
  /** The import itself, once the card is approved. */
  result?: AiImportRunDto | null;
};

/** A message of an import's report: its row is the line of the person's file (0 for the file itself). */
export type AiImportReportMessage = {
  row: number;
  column?: string;
  message: string;
  /** The code the interface translates, with the values its sentence names, as on the import's screen. */
  code?: string;
  params?: Record<string, string | number>;
  /** What still uses the record, counted per kind (`{{usages}}` in the sentence of `code`), as the import's screen shows them. */
  usages?: Array<{ type: string; total: number }>;
};

/**
 * What an import reported on the file Plaid built: its check (dry run) or the import. The counts and
 * `issues` reach the model, with the budget file's `matching`; `report` holds the messages, written for the person, for the card.
 */
/**
 * A site a servers import names (`LOC-n`), with its hosting: the label of its hosting type in the
 * person's language, its category in the catalog (`on_prem`, `cloud`, null when the type has none)
 * and its provider (null when none).
 */
export type AiImportHostingSite = {
  ref: string;
  name: string;
  hostingType: string;
  label: string;
  category: 'on_prem' | 'cloud' | null;
  provider: string | null;
};

export type AiImportRunDto = {
  /** The check's facts of the approval, in one sentence (`approvalFacts`, `rowsApprovalFacts`); moved to the mapping. */
  on_approval?: string;
  ok: boolean;
  /**
   * A check that passed with nothing to create or update (lot I2 of 26.11.9): the card says "Nothing
   * to import" and cannot be approved. Absent otherwise.
   */
  nothing_to_import?: true;
  dry_run: boolean;
  total: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /**
   * A row import: the stored values the rows clear with `-` (D21 of 26.11.9), counted by the imports
   * that follow the clearing rule, 0 for the others. The card says it when there are some.
   */
  cleared?: number;
  skipped: number;
  error_count: number;
  warning_count: number;
  /**
   * How many messages of each code and column the report holds, and `file_lines`: the lines of the
   * person's file they are on, header counted, as the card numbers them (the first ones).
   */
  issues: Array<{ level: 'error' | 'warning'; code: string | null; column: string | null; count: number; file_lines?: number[] }>;
  /** The budget file: the suppliers its load creates, which the card lists (the person may create suppliers). */
  new_suppliers?: number;
  /** The budget file's check: the dimension values its load creates, over all dimensions, which the card lists. */
  new_dimension_values?: number;
  /**
   * The budget file's load: it created suppliers, dimension values. The approval analyses their
   * tables with the lines' after a large load, as the import dialog does (`importAnalyzeTables`).
   */
  created_suppliers?: boolean;
  created_dimension_values?: boolean;
  /**
   * The budget file's check: the new rows that look like a line the person reads (`looks_like`, its
   * reference, the `reason` and what the check does with the row, `outcome`) or an earlier row of the
   * file (`looks_like_file_line`), on the lines of the person's file. Present when there are some;
   * `first` holds the first ones. A row that looks like a stored line is left out unless the person
   * chose otherwise (lot I2 of 26.11.9): `ignored`, `created_anyway`, `updated` count them, and
   * `card_choices` gives the card's words for each choice, by outcome, in the person's language.
   */
  similar_lines?: {
    count: number;
    ignored?: number;
    created_anyway?: number;
    updated?: number;
    card_choices?: { ignored: string; created: string; updated: string };
    first: Array<{
      file_line: number;
      looks_like?: string;
      reason?: 'title_supplier' | 'amounts' | 'close_title' | 'name_accents' | 'close_name';
      outcome?: 'ignored' | 'created' | 'updated';
      looks_like_file_line?: number;
    }>;
    note: string;
  };
  /**
   * The budget file's check (lot I1 of 26.11.9): the values it matched beyond case, the model's
   * refused proposals, the values nothing matched with their closest names, the person's choices
   * and the "Create missing suppliers" box. On the person's lines. The card reads the full lists in
   * `report.file.matching`.
   */
  matching?: {
    matches: Array<{ column: string; dimension?: string; value: string; target: string; origin: 'server' | 'model' | 'editor'; count: number; file_lines: number[] }>;
    refused_proposals: Array<{ column: string; dimension?: string; value: string; target: string; reason: 'missing' | 'disabled' | 'shared'; count: number; file_lines: number[] }>;
    candidates: Array<{
      column: string; dimension?: string; value: string; outcome: 'create' | 'refused'; count: number; file_lines: number[];
      candidates: Array<{ name: string; score: number }>;
      /** A dimension value to create: the enabled values of its dimension, the first ones (the template's list). */
      dimension_values?: string[];
    }>;
    choices: BudgetFileChoice[];
    create_suppliers: { allowed: boolean; value: boolean };
    /** A list cut to its first entries: how many entries it has. Absent when no list is cut. */
    totals?: { matches: number; refused_proposals: number; candidates: number };
    note: string;
  };
  report:
    /**
     * The messages of a row import, the first ones, as its dialog lists them; the names it found
     * beyond case (`matches`, on the person's lines, the first ones, and `matchesTotal`) and Kad's
     * proposals it refused (`refusedProposals`, likewise), each absent when none (lot I3 of 26.11.9).
     */
    | {
      kind: 'rows'; errors: AiImportReportMessage[]; warnings: AiImportReportMessage[];
      matches?: ImportNameMatch[]; matchesTotal?: number;
      refusedProposals?: ImportRefusedProposal[]; refusedProposalsTotal?: number;
      /** The matches the person undid on the card (its choices `unmatch`), absent when none: the card sends them all with the next one. */
      undone?: Array<{ column: string; value: string }>;
      /** A servers import: how each site the file names hosts its servers (lot I3 of 26.11.9, T-I3f); absent when none. */
      hosting?: AiImportHostingSite[];
      /**
       * The applications import: the rows that would create an application and look like one the person reads, on the
       * person's lines, with the choices the check followed (lot I3 of 26.11.9, T-I3d); absent when none.
       */
      lookalikes?: ImportLookalikes;
      /**
       * The rows that update a stored record (Q1 of 26.11.9), the first ones: the line of the person's
       * file, the record's reference (null when its family has none) and its name; `updatesTotal` counts
       * them all. Absent when none. The card lists them, and the model names the updates from them,
       * each linked to `page_url`, the address of its page, when its family has one (`rowsCard`).
       */
      updates?: Array<ImportUpdate & { page_url?: string }>;
      updatesTotal?: number;
    }
    /** The budget file's check, as its dialog shows it (`BudgetFileReport` without its snapshot). */
    | { kind: 'budget_file'; file: Record<string, unknown> | null };
};

/**
 * A record the card of a change in bulk lists (lot K2e of 26.12.1): its reference and name, its
 * value before in the person's language (`before_state` says whether it is a value, empty, or hidden
 * from the person), and whether it is kept. A record left out stays listed, unticked.
 */
export type AiBulkEditRowDto = {
  /** The record's id: the screen sends it back to leave the record out; never shown. */
  id: string;
  ref: string;
  title: string;
  before: string;
  before_state: 'value' | 'empty' | 'hidden';
  kept: boolean;
  /** Once approved: whether the approval changed this record. */
  changed?: boolean;
};

/**
 * The list of a card of a change in bulk, for the screen only (the model reads the counts of the
 * card's change, never this list: `MODEL_HIDDEN_OUTPUT_FIELDS`). Present when the card changes up
 * to `AI_BULK_EDIT_LIST_MAX` records.
 */
export type AiBulkEditPreviewDto = {
  /** The field changed and its new value, in the person's language. */
  field: string;
  after: string;
  after_empty: boolean;
  /** Every record the card changes, and those left out, by reference. */
  rows: AiBulkEditRowDto[];
  kept: number;
  excluded: number;
};

/**
 * The lines of a count by outcome, as the model may name them (`align_budget_lines_linked_values`):
 * the references of the first lines of each outcome, in the order of the list, and how many more
 * there are. Only lines the person reads: those the count reached.
 */
export type AiLinesByOutcomeDto = {
  changing: string[];
  changing_not_listed: number;
  without_change: string[];
  without_change_not_listed: number;
  left: Array<{ ref: string; reason: string }>;
  left_not_listed: number;
};

export type AiMutationPreviewDto = {
  preview_id: string;
  tool_name: AiMutationWriteToolName;
  status: AiMutationPreviewStatus;
  target: {
    entity_type: string;
    entity_id: string | null;
    ref: string | null;
    title: string | null;
    /** The page of the existing record, by its reference where its page opens by it. */
    page_url?: string;
  };
  changes: Record<string, AiMutationPreviewChangeDto>;
  /** The column mapping of an import, for the `prepare_import_mapping` card. */
  import_mapping?: AiImportMappingPreviewDto;
  /** The records a change in bulk lists, for the screen only. */
  bulk_edit?: AiBulkEditPreviewDto;
  /** What the model is told to do next about this card (a change in bulk too long to list, the records left out of an approved one); the screen ignores it. */
  assistant_note?: string;
  /** The lines of a pending alignment's count, by outcome, for the model's answer; the screen ignores it. */
  lines_by_outcome?: AiLinesByOutcomeDto;
  requires_confirmation: boolean;
  actions: Array<'approve' | 'reject'>;
  summary: string;
  error_message: string | null;
  /** A failure of the service (not a refused right): the card says the change was not made, with `error_message` as its detail. */
  error_is_technical?: boolean;
  conversation_id: string | null;
  /**
   * A card made by a choice of the person on an import card, or by a record left out of a change in
   * bulk: the id of the card the conversation shows (the first of the chain), which this one stands in for.
   */
  replaces_preview_id?: string;
  created_at: string;
  expires_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  executed_at: string | null;
};

export type AiMutationPlanStepDto = {
  id: string;
  step_key: string;
  label: string | null;
  tool_name: AiMutationWriteToolName;
  status: 'waiting_dependency' | 'preview_ready' | 'executed' | 'failed' | 'blocked';
  preview_id: string | null;
  depends_on: string[];
  error_message: string | null;
};

export type AiMutationPlanDto = {
  plan_id: string;
  summary: string | null;
  status: 'active' | 'completed' | 'failed';
  steps: AiMutationPlanStepDto[];
};

export type AiBulkMutationExclusionDto = {
  ref: string;
  reason: string;
};

export type AiMutationPlanPrepareResultDto = {
  plan: AiMutationPlanDto;
  previews: AiMutationPreviewDto[];
  errors: Array<{
    index: number;
    step_key: string;
    label: string | null;
    tool_name: string;
    /** The ref the failed step targets: a handled target, which the bulk completeness guard counts. */
    ref: string | null;
    message: string;
  }>;
  deferred: AiMutationPlanStepDto[];
  total: number;
  created: number;
  failed: number;
  deferred_count: number;
  target_set_label?: string | null;
  expected_count?: number | null;
  expected_refs?: string[];
  covered_refs?: string[];
  missing_refs?: string[];
  excluded?: AiBulkMutationExclusionDto[];
  complete: boolean;
};

export type AiTokenUsage = {
  input_tokens: number;
  output_tokens: number;
  /** Part of input_tokens read from the provider's cache, when reported. */
  cache_read_input_tokens?: number;
  /** Part of input_tokens written to the provider's cache, when reported. */
  cache_write_input_tokens?: number;
};

export type AiBuiltinUsageDto = {
  count: number;
  limit: number;
  year_month: string;
  reset_date: string;
};

export type AiChatActivityPhase =
  | 'analyzing'
  | 'preparing_context'
  | 'searching_entities'
  | 'reading_context'
  | 'searching_knowledge'
  | 'reading_document'
  | 'searching_web'
  | 'preparing_change'
  | 'using_tool'
  | 'generating_response'
  | 'finalizing';

export type AiChatActivityStatus = 'running' | 'completed' | 'failed';

export type AiChatContextItemDto = {
  kind: 'mention' | 'attachment' | 'entity' | 'document' | 'preview' | 'artifact' | 'tool';
  label: string;
  detail?: string | null;
  entity_type?: string | null;
  ref?: string | null;
  status?: string | null;
  count?: number | null;
};

export type AiChatContextBudgetDto = {
  estimated_request_size: number;
  budget: number | null;
  compacted: boolean;
  over_budget_after_compaction: boolean;
  breakdown?: {
    unit?: 'estimated_tokens';
    total: number;
    system_prompt: number;
    system_prompt_sections?: Array<{
      key: string;
      label: string;
      size: number;
    }>;
    messages: number;
    message_roles: {
      user: number;
      assistant: number;
      tool: number;
      other: number;
    };
    tool_call_metadata: number;
    protocol_overhead: number;
    tool_schemas?: {
      total: number;
      count: number;
      tools: Array<{
        name: string;
        size: number;
      }>;
    };
    total_with_tools?: number;
  } | null;
};

export type AiChatTimingDto = {
  started_at?: string;
  completed_at?: string;
  preparation_ms?: number;
  first_token_ms?: number;
  total_ms?: number;
  provider_stream_ms?: number;
  tool_execution_ms?: number;
  iterations?: number;
};

export type AiChatDebugTraceName =
  | 'context_prepared'
  | 'provider_request_started'
  | 'provider_stream_opened'
  | 'provider_first_raw_chunk'
  | 'provider_first_text_delta'
  | 'provider_first_tool_delta'
  | 'provider_tool_call_completed'
  | 'assistant_text_started'
  | 'tool_call_ready'
  | 'tool_execution_started'
  | 'tool_execution_completed'
  | 'turn_completed';

export type AiChatDebugTraceDto = {
  name: AiChatDebugTraceName;
  elapsed_ms: number;
  iteration?: number | null;
  tool_name?: string | null;
};

export type AiChatContextSummaryDto = {
  mentions?: AiChatContextItemDto[];
  attachments?: AiChatContextItemDto[];
  injected?: AiChatContextItemDto[];
  previews?: AiChatContextItemDto[];
  artifacts?: AiChatContextItemDto[];
  history?: {
    message_count: number;
    attachment_count: number;
    tool_result_count: number;
  };
  tools?: {
    available_count: number;
    selected_count?: number;
    writable_count: number;
    readable_entity_types: string[];
    context_profile?: string | null;
  };
  budget?: AiChatContextBudgetDto | null;
  timings?: AiChatTimingDto | null;
};

export type ChatStreamEvent =
  | { type: 'conversation'; id: string; title: string }
  | { type: 'activity'; phase: AiChatActivityPhase; status: AiChatActivityStatus; tool_name?: string | null }
  | { type: 'context'; context: AiChatContextSummaryDto }
  | ({ type: 'debug_trace' } & AiChatDebugTraceDto)
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; id: string; name: string; arguments: Record<string, unknown> }
  /** `repairs`: the ids of the earlier failed calls of the same tool this call repaired (`ai-tool-repairs.ts`). */
  | { type: 'tool_result'; id: string; name: string; result: unknown; repairs?: string[] }
  | ({ type: 'preview' } & AiMutationPreviewDto)
  | ({ type: 'preview_result' } & AiMutationPreviewDto)
  | { type: 'done'; usage?: AiTokenUsage; last_usage?: AiTokenUsage; conversation_usage?: AiTokenUsage; builtin_usage?: AiBuiltinUsageDto }
  | { type: 'error'; message: string; last_usage?: AiTokenUsage; conversation_usage?: AiTokenUsage; builtin_usage?: AiBuiltinUsageDto };

export type AiSurfaceCapabilityDto = {
  feature_enabled: boolean;
  tenant_enabled: boolean;
  permission_granted: boolean;
  provider_ready: boolean;
  available: boolean;
  reasons: string[];
};

export type AiSettingsCapabilityDto = {
  feature_enabled: boolean;
  permission_granted: boolean;
  available: boolean;
  reasons: string[];
};

export type AiCapabilitiesDto = {
  instance_features: {
    ai_chat: boolean;
    ai_mcp: boolean;
    ai_settings: boolean;
    ai_web_search: boolean;
  };
  surfaces: {
    chat: AiSurfaceCapabilityDto;
    mcp: AiSurfaceCapabilityDto;
    settings: AiSettingsCapabilityDto;
  };
  // At least one enabled agent runs on the workspace's fallback model, the KANAP included
  // model, and no administrator has confirmed it: those agents are paused.
  builtin_confirmation_needed: boolean;
};
