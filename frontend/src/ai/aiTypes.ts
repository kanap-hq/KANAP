import type { CsvReportMessage } from '../components/csv/csvMessage';
import type { BudgetFileChoice, BudgetFileReport } from '../components/finance/budgetFile';
import type { CsvImportMatch, CsvImportRefusedProposal, CsvImportUpdate, ImportLookalikeChoice, ImportLookalikes } from '../components/csv/csv.types';

/**
 * A choice of the person on an import card: a budget file's, a match undone on any import, or a row
 * of an applications import that looks like an existing application. Sent whole to the choice route.
 */
export type AiImportChoice = BudgetFileChoice | ImportLookalikeChoice;

export type AiMutationWriteToolName =
  | 'import_ticket'
  | 'import_glpi_ticket'
  | 'create_task'
  | 'create_master_data_record'
  | 'create_business_record'
  | 'create_document'
  | 'write_financial_plan'
  | 'validate_roadmap'
  | 'set_cost_share'
  | 'adjust_funded_effort'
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

export type AiMutationPreviewStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'executed'
  | 'expired'
  | 'failed';

/** The amounts of a budget line for one year, as the server sends them for a preview card. */
export type AiPreviewAmounts = {
  year: number | null;
  /** The line's currency code; null when unknown. */
  currency: string | null;
  /** The names the tenant gave its columns, by measure; the others keep the screens' names. */
  column_names: Partial<Record<string, string>>;
  /** A total per column, by measure. */
  totals?: Partial<Record<string, number>>;
  /** Quarterly amounts of one column. */
  quarters?: { measure: string; values: Record<'Q1' | 'Q2' | 'Q3' | 'Q4', number> };
  /** Monthly amounts: the number of months written. */
  months?: number;
  /** One amount, without a column: a share of a line on a project's or a request's costs. */
  amount?: number;
  /** An amount per fiscal year, without a column: a cost entered by hand. */
  by_year?: Array<{ year: number; amount: number }>;
};

/** One item of a relation on a preview card, its role by code in the catalog of its kind (`text`: typed by a person). */
export type AiPreviewRelationItem = {
  name: string;
  role: { kind: 'owner' | 'contact' | 'asset_relation' | 'server_role' | 'text'; code: string } | null;
  environment?: string | null;
  /** The cluster that contains the asset, for a host link a cluster's write replaces. */
  host?: string | null;
  /** What goes with an interface a company removal deletes, counted per kind (`legs`, `bindings`, ...). */
  contents?: Record<string, number>;
};

/** How the columns of an attached spreadsheet map to an import's template (`prepare_import_mapping`). */
export type AiImportMapping = {
  import_key: string;
  filename: string;
  row_count: number;
  columns: Array<{
    column: string;
    title: string;
    required: boolean;
    kind: string;
    /** `more`: the other columns of a list the file spreads over several. */
    source: { position: number; header: string | null; more?: Array<{ position: number; header: string | null }> } | null;
    value: string | null;
    confidence: 'high' | 'medium' | 'low';
    filled: number;
    unread: number;
    /** `day-first`, `month-first`, `decimal-comma` or `decimal-point`. */
    read_as: string | null;
    note: string | null;
  }>;
  /** Some values the import will not read, by column; shown here only. */
  unread_values?: Record<string, string[]>;
  read_errors?: Record<string, 'mixed-date-orders' | 'mixed-decimal-marks' | 'reference-without-prefix' | 'names-not-emails'>;
  /** The titles of the columns the import matches that the mapping does not fill (an application's supplier found by its publisher). */
  matched_titles?: Record<string, string>;
  missing_required: Array<{ column: string; title: string }>;
  unplaced: Array<{ position: number; header: string | null }>;
  assumptions: string[];
  sample: { columns: string[]; rows: string[][]; unread?: boolean[][] };
  /** Rows whose required cell is blank. */
  rows_missing_required: number;
  /** Rows whose required cell holds a value not read; absent from a card made before it was counted apart. */
  rows_unread_required?: number;
  /** The import's check of the file built from the mapping (its dry run): approving runs the import. */
  validation?: AiImportRun | null;
  /** What the import did, once the card is approved. */
  result?: AiImportRun | null;
};

/** A message of an import's report, on the line of the person's file (0 for the file itself). */
export type AiImportReportMessage = CsvReportMessage;

/** What an import reported on the file Plaid built: its check (`dry_run`) or the import itself. */
/**
 * A site a servers import names (`LOC-n`): the label of its hosting type in the person's language,
 * its category in the catalog (null when the type has none), its provider (null when none).
 */
export type AiImportHostingSite = {
  ref: string;
  name: string;
  hostingType: string;
  label: string;
  category: 'on_prem' | 'cloud' | null;
  provider: string | null;
};

export type AiImportRun = {
  ok: boolean;
  /** A check that passed with nothing to create or update: the card says "Nothing to import" and cannot be approved. */
  nothing_to_import?: true;
  dry_run: boolean;
  total: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /** A row import's check: the stored values its rows clear with `-` (the card says it when there are some). */
  cleared?: number;
  skipped: number;
  error_count: number;
  warning_count: number;
  /** The budget file: the suppliers its load creates. */
  new_suppliers?: number;
  /**
   * The budget file: the rows that look like a stored line (`looks_like`) or an earlier row
   * (`looks_like_file_line`); `skipped` counts the rows left out. The card reads `report.file.lookalikes`.
   */
  similar_lines?: {
    count: number;
    ignored?: number;
    created_anyway?: number;
    updated?: number;
    first: Array<{ file_line: number; looks_like?: string; reason?: string; outcome?: string; looks_like_file_line?: number }>;
  };
  /** The budget file's matching as the model reads it; the card reads `report.file.matching` (full lists). */
  matching?: {
    choices: BudgetFileChoice[];
    create_suppliers: { allowed: boolean; value: boolean };
  };
  report:
    /**
     * A row import: its first messages, the names it found beyond case and Kad's proposals it refused
     * (lines of the person's file), each absent when none.
     */
    | {
      kind: 'rows'; errors: AiImportReportMessage[]; warnings: AiImportReportMessage[];
      matches?: CsvImportMatch[]; matchesTotal?: number;
      refusedProposals?: CsvImportRefusedProposal[]; refusedProposalsTotal?: number;
      /** The matches the person undid on the card, absent when none: Undo sends them all with the new one. */
      undone?: Array<{ column: string; value: string }>;
      /** A servers import: how each site the file names hosts its servers, absent when none. */
      hosting?: AiImportHostingSite[];
      /** An applications import: the rows that look like an existing application, absent when none. */
      lookalikes?: ImportLookalikes;
      /**
       * The rows that update a stored record, the first ones, and their total; absent when none. Each
       * carries the address of the record's page (`page_url`), absent when the record has no page.
       */
      updates?: Array<CsvImportUpdate & { page_url?: string }>;
      updatesTotal?: number;
    }
    | { kind: 'budget_file'; file: BudgetFileReport | null };
};

/** A record of a change in bulk on its card: `before` in the person's language ("Empty", "Hidden" by `before_state`). */
export type AiBulkEditRow = {
  id: string;
  ref: string;
  title: string;
  before: string;
  before_state: 'value' | 'empty' | 'hidden';
  kept: boolean;
  /** Once approved: whether the change was written on this record. */
  changed?: boolean;
};

/** The list of a change in bulk: the field, the value after, the records, how many are kept and left out. */
export type AiBulkEditPreview = {
  field: string;
  after: string;
  after_empty: boolean;
  rows: AiBulkEditRow[];
  kept: number;
  excluded: number;
};

export type AiMutationPreview = {
  preview_id: string;
  tool_name: AiMutationWriteToolName;
  status: AiMutationPreviewStatus;
  target: {
    page_url?: string;
    entity_type: string;
    entity_id: string | null;
    ref: string | null;
    title: string | null;
  };
  changes: Record<string, {
    label?: string | null;
    from: string | null;
    to: string | null;
    format?: 'text' | 'markdown';
    /** Budget amounts as numbers, written by the card; `from` and `to` hold an English text of them. */
    amounts?: { from: AiPreviewAmounts | null; to: AiPreviewAmounts | null };
    /** A classification level by its code in the tenant's catalog; `from` and `to` hold the catalog's base label. */
    classification?: {
      catalog: 'businessCriticalityLevels' | 'cyberCriticalityLevels' | 'dataClasses' | 'recoveryWaves';
      from: string | null;
      to: string | null;
    };
    /** The items of a relation with their role by code; `from` and `to` hold an English text of them. */
    relation_items?: { from: AiPreviewRelationItem[]; to: AiPreviewRelationItem[] };
  }>;
  requires_confirmation: boolean;
  actions: Array<'approve' | 'reject'>;
  summary: string;
  error_message: string | null;
  /** A failure of the service: the card says the change was not made, with `error_message` as its detail. */
  error_is_technical?: boolean;
  /** The column mapping of an import (`prepare_import_mapping`), drawn in place of the changes. */
  import_mapping?: AiImportMapping;
  /**
   * The records a change in bulk changes, up to 200, each with its value before (lot K2e of
   * 26.12.1): a box per record, sent whole to `POST …/previews/:previewId/bulk-exclusions`.
   */
  bulk_edit?: AiBulkEditPreview;
  /** What the assistant is told about the card (a change in bulk of more than 200 records, not listed). */
  assistant_note?: string;
  conversation_id: string | null;
  /**
   * A card made by a choice of the person on an import card, or by a box of a change in bulk: the id
   * of the card the conversation shows (the first of the chain). The conversation draws the newest
   * card of a chain in its place.
   */
  replaces_preview_id?: string;
  created_at: string;
  expires_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  executed_at: string | null;
};

export type TokenUsage = {
  input_tokens: number;
  output_tokens: number;
};

export type BuiltinUsage = {
  count: number;
  limit: number;
  year_month: string;
  reset_date: string;
};

export type ChatActivityPhase =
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

export type ChatActivityStatus = 'running' | 'completed' | 'failed';

export type ChatActivityEntry = {
  phase: ChatActivityPhase;
  status: ChatActivityStatus;
  tool_name?: string | null;
  created_at?: string;
};

export type ChatContextItem = {
  kind: 'mention' | 'attachment' | 'entity' | 'document' | 'preview' | 'artifact' | 'tool';
  label: string;
  detail?: string | null;
  entity_type?: string | null;
  ref?: string | null;
  status?: string | null;
  count?: number | null;
};

export type ChatContextBudget = {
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

export type ChatTimings = {
  started_at?: string;
  completed_at?: string;
  preparation_ms?: number;
  first_token_ms?: number;
  total_ms?: number;
  provider_stream_ms?: number;
  tool_execution_ms?: number;
  iterations?: number;
};

export type ChatDebugTraceName =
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

export type ChatDebugTraceEntry = {
  name: ChatDebugTraceName;
  elapsed_ms: number;
  iteration?: number | null;
  tool_name?: string | null;
  created_at?: string;
};

export type ChatContextSummary = {
  mentions?: ChatContextItem[];
  attachments?: ChatContextItem[];
  injected?: ChatContextItem[];
  previews?: ChatContextItem[];
  artifacts?: ChatContextItem[];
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
  budget?: ChatContextBudget | null;
  timings?: ChatTimings | null;
};

export type ChatStreamEvent =
  | { type: 'conversation'; id: string; title: string }
  | { type: 'activity'; phase: ChatActivityPhase; status: ChatActivityStatus; tool_name?: string | null }
  | { type: 'context'; context: ChatContextSummary }
  | ({ type: 'debug_trace' } & Omit<ChatDebugTraceEntry, 'created_at'>)
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; id: string; name: string; arguments: Record<string, unknown> }
  /** `repairs`: the earlier failed calls of the same tool that this call repaired, as the server decides. */
  | { type: 'tool_result'; id: string; name: string; result: unknown; repairs?: string[] }
  | ({ type: 'preview' } & AiMutationPreview)
  | ({ type: 'preview_result' } & AiMutationPreview)
  | { type: 'done'; usage?: TokenUsage; last_usage?: TokenUsage; conversation_usage?: TokenUsage; builtin_usage?: BuiltinUsage }
  | { type: 'error'; message: string; last_usage?: TokenUsage; conversation_usage?: TokenUsage; builtin_usage?: BuiltinUsage };

export type ChatAttachment = {
  id: string;
  mime_type: string;
  size: number;
  kind: 'image' | 'table' | string;
  /** The uploaded file's name, shown for a spreadsheet. */
  original_filename?: string | null;
  /** Only present right after upload — used to render thumbnails before sending. */
  preview_url?: string | null;
};

export type StoredChatMessage = {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }> | null;
  usage_json?: TokenUsage | null;
  created_at?: string;
  attachments?: ChatAttachment[];
};

export type ConversationMessagesResponse = {
  messages: StoredChatMessage[];
  conversation_usage: TokenUsage;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
  toolResults?: Array<{ id: string; name: string; result: unknown; repairs?: string[] }>;
  usage?: TokenUsage;
  isStreaming?: boolean;
  hidden?: boolean;
  attachments?: ChatAttachment[];
  previewIds?: string[];
  activity?: ChatActivityEntry[];
  context?: ChatContextSummary;
  debugTrace?: ChatDebugTraceEntry[];
};

export type ChatConversation = {
  id: string;
  title: string | null;
  provider?: string | null;
  model?: string | null;
  created_at: string;
  updated_at: string;
};

export type AiApiKeyRecord = {
  id: string;
  tenant_id: string;
  user_id: string;
  key_prefix: string;
  label: string;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  revoked_by_user_id: string | null;
  revocation_reason: string | null;
  created_at: string;
  created_by_user_id: string;
  /** `api_key` for a key made by hand, `oauth` for a connection approved on the consent page. */
  credential_kind?: 'api_key' | 'oauth' | string;
  oauth_client_id?: string | null;
  /** Chosen by the client itself: shown as text, next to the host it returns to. */
  oauth_client_name?: string | null;
  oauth_redirect_host?: string | null;
  /** The owner's name, in the administration list only. */
  user_name?: string | null;
};
