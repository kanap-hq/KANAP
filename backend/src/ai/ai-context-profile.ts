import type { AiQueryEntityType, AiToolListItemDto, AiToolName } from './ai.types';
import type { AiProviderToolDef } from './providers/ai-provider.types';
import { trailingRun, wordsInOrder } from '../common/text-scan';

export type AiContextProfileName =
  | 'minimal'
  | 'read_query'
  | 'knowledge'
  | 'entity_inspection'
  | 'write_task'
  | 'write_document'
  | 'write_business'
  | 'write_master_data'
  | 'write_financial'
  | 'write_relation'
  | 'write_general'
  | 'web';

export type AiContextPromptMode = 'minimal' | 'read' | 'knowledge' | 'entity' | 'write' | 'web';

export type AiContextProfile = {
  name: AiContextProfileName;
  promptMode: AiContextPromptMode;
  reason: string;
  toolNames: AiToolName[];
  includeDomainVocabulary: boolean;
  includeReadableEntityTypes: boolean;
  includeToolGuidelines: boolean;
  includeWriteGuidelines: boolean;
  includeWritableFields: boolean;
  includeWebGuidelines: boolean;
};

export type AiContextProfileTurnMessage = {
  role: 'user' | 'assistant' | 'tool';
  content: string;
};

type ClassifiedContextProfile = {
  profile: AiContextProfile;
  explicitIntent: boolean;
};

const COMMON_READ_TOOLS: AiToolName[] = [
  'search_all',
  'describe_entity_filters',
  'query_entities',
  'aggregate_entities',
  'get_filter_values',
  'get_entity_detail',
  // The related records of one record (what runs on a server, which applications use a
  // technology), for a question that names it without a reference.
  'get_entity_context',
  // Who changed a record and when ("Qui a modifié AST-3 ?"), from its History tab.
  'get_record_history',
  'get_roadmap',
  // The products published on CVE.org, for one the technology catalog does not have.
  'search_cve_names',
  // What the inventories found on the servers and what waits for a person.
  'get_software_inventory',
  // "What should we update first?", in general or on one server.
  'get_vulnerability_updates',
];

const ENTITY_INSPECTION_TOOLS: AiToolName[] = [
  'search_all',
  'describe_entity_filters',
  'query_entities',
  'get_filter_values',
  'get_entity_detail',
  'get_entity_context',
  'get_entity_comments',
  'get_record_history',
  'get_roadmap',
  'get_vulnerability_updates',
  'search_knowledge',
  'get_document',
];

const KNOWLEDGE_TOOLS: AiToolName[] = [
  'search_knowledge',
  'get_document',
  'describe_entity_filters',
  'query_entities',
  'get_entity_detail',
];

const TASK_WRITE_TOOLS: AiToolName[] = [
  'search_all',
  'describe_entity_filters',
  'query_entities',
  'get_filter_values',
  'get_entity_detail',
  'get_entity_context',
  'get_entity_comments',
  'prepare_mutation_plan',
  'import_ticket',
  'create_task',
  'update_task_fields',
  'update_task_status',
  'update_task_assignees',
  'update_task_assignee',
  'add_task_comment',
  'delete_record',
  'undo_preview',
];

const DOCUMENT_WRITE_TOOLS: AiToolName[] = [
  'search_knowledge',
  'get_document',
  'search_all',
  'query_entities',
  'get_entity_detail',
  'get_entity_context',
  'get_entity_comments',
  'prepare_mutation_plan',
  'create_document',
  'update_document_content',
  'update_document_metadata',
  'update_document_relations',
  'publish_document',
  'delete_record',
  'undo_preview',
];

const BUSINESS_WRITE_TOOLS: AiToolName[] = [
  'search_all',
  'search_cve_names',
  'describe_entity_filters',
  'query_entities',
  'get_filter_values',
  'get_entity_detail',
  'get_entity_context',
  'prepare_mutation_plan',
  'create_business_record',
  'update_business_record',
  'add_incident_note',
  'update_incident_links',
  'update_technology_links',
  'update_technology_versions',
  'update_technology_people',
  'update_technology_web_links',
  'set_technology_vulnerability_alerts',
  'change_software_type',
  'set_application_software',
  'update_end_of_support_actions',
  'change_vulnerability_state',
  'change_interface_instances',
  'change_interface_jobs',
  'change_interface_route',
  'bulk_update_budget_lines',
  'align_budget_lines_linked_values',
  'bulk_update_applications',
  'change_incident_state',
  'set_incident_confidentiality',
  'update_entity_relations',
  'delete_record',
  'undo_preview',
];

const MASTER_DATA_WRITE_TOOLS: AiToolName[] = [
  'search_all',
  'describe_entity_filters',
  'query_entities',
  'get_filter_values',
  'get_entity_detail',
  'prepare_mutation_plan',
  'create_master_data_record',
  'update_master_data_record',
  'update_entity_relations',
  'delete_record',
  'undo_preview',
];

const FINANCIAL_WRITE_TOOLS: AiToolName[] = [
  'search_all',
  'describe_entity_filters',
  'query_entities',
  'aggregate_entities',
  'get_filter_values',
  'get_entity_detail',
  'prepare_mutation_plan',
  'write_financial_plan',
  // A project's or a request's costs: the share of a linked line, a cost entered by hand.
  'adjust_funded_effort',
  'set_cost_share',
  'add_cost_item',
  'bulk_update_budget_lines',
  'align_budget_lines_linked_values',
  'delete_record',
  'undo_preview',
];

const RELATION_WRITE_TOOLS: AiToolName[] = [
  'search_all',
  'query_entities',
  'describe_entity_filters',
  'get_filter_values',
  'get_entity_detail',
  'get_entity_context',
  'prepare_mutation_plan',
  'update_entity_relations',
  'update_document_relations',
  'publish_document',
  'update_incident_links',
  'update_technology_links',
  'update_technology_web_links',
  'update_end_of_support_actions',
  'undo_preview',
];

/** The import of an attached spreadsheet: its template, then its column mapping. */
const IMPORT_WRITE_TOOLS: AiToolName[] = [
  'describe_import_template',
  'prepare_import_mapping',
];

function uniqueToolNames(groups: AiToolName[][]): AiToolName[] {
  const seen = new Set<AiToolName>();
  const result: AiToolName[] = [];
  for (const group of groups) {
    for (const name of group) {
      if (seen.has(name)) continue;
      seen.add(name);
      result.push(name);
    }
  }
  return result;
}

const GENERAL_WRITE_TOOLS = uniqueToolNames([
  COMMON_READ_TOOLS,
  ENTITY_INSPECTION_TOOLS,
  TASK_WRITE_TOOLS,
  DOCUMENT_WRITE_TOOLS,
  BUSINESS_WRITE_TOOLS,
  MASTER_DATA_WRITE_TOOLS,
  FINANCIAL_WRITE_TOOLS,
  RELATION_WRITE_TOOLS,
  IMPORT_WRITE_TOOLS,
]);

function buildProfile(
  name: AiContextProfileName,
  promptMode: AiContextPromptMode,
  reason: string,
  toolNames: AiToolName[],
  overrides: Partial<Omit<AiContextProfile, 'name' | 'promptMode' | 'reason' | 'toolNames'>> = {},
): AiContextProfile {
  return {
    name,
    promptMode,
    reason,
    toolNames,
    includeDomainVocabulary: promptMode !== 'minimal' && promptMode !== 'web',
    includeReadableEntityTypes: promptMode !== 'minimal' && promptMode !== 'web',
    includeToolGuidelines: promptMode !== 'minimal',
    includeWriteGuidelines: promptMode === 'write',
    includeWritableFields: promptMode === 'write',
    includeWebGuidelines: promptMode === 'web',
    ...overrides,
  };
}

const PROFILES: Record<AiContextProfileName, AiContextProfile> = {
  minimal: buildProfile('minimal', 'minimal', 'low-context direct answer', [], {
    includeDomainVocabulary: false,
    includeReadableEntityTypes: false,
    includeToolGuidelines: false,
    includeWriteGuidelines: false,
    includeWritableFields: false,
    includeWebGuidelines: false,
  }),
  // Where a setting is set (find_setting) comes first in the reads and the knowledge requests.
  read_query: buildProfile('read_query', 'read', 'structured read/query request', ['find_setting', ...COMMON_READ_TOOLS]),
  knowledge: buildProfile('knowledge', 'knowledge', 'knowledge/document retrieval request', ['find_setting', ...KNOWLEDGE_TOOLS]),
  entity_inspection: buildProfile('entity_inspection', 'entity', 'specific entity inspection request', ENTITY_INSPECTION_TOOLS),
  write_task: buildProfile('write_task', 'write', 'task write-preview request', TASK_WRITE_TOOLS),
  write_document: buildProfile('write_document', 'write', 'document write-preview request', DOCUMENT_WRITE_TOOLS),
  write_business: buildProfile('write_business', 'write', 'business object write-preview request', BUSINESS_WRITE_TOOLS),
  write_master_data: buildProfile('write_master_data', 'write', 'master-data write-preview request', MASTER_DATA_WRITE_TOOLS),
  write_financial: buildProfile('write_financial', 'write', 'financial write-preview request', FINANCIAL_WRITE_TOOLS),
  write_relation: buildProfile('write_relation', 'write', 'relationship write-preview request', RELATION_WRITE_TOOLS),
  write_general: buildProfile('write_general', 'write', 'generic write-preview request', GENERAL_WRITE_TOOLS),
  // Where a setting is set (find_setting) is offered in every profile that offers tools.
  web: buildProfile('web', 'web', 'web/current-information request', ['web_search', 'find_setting'], {
    includeDomainVocabulary: false,
    includeReadableEntityTypes: false,
  }),
};

function normalizeText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function containsAny(text: string, patterns: Array<{ test(text: string): boolean }>): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

const CANONICAL_REF_ENTITY_TYPES: Array<{ pattern: RegExp; entityType: AiQueryEntityType }> = [
  { pattern: /\bAPP-\d+\b/i, entityType: 'applications' },
  { pattern: /\bAST-\d+\b/i, entityType: 'assets' },
  { pattern: /\bPRJ-\d+\b/i, entityType: 'projects' },
  { pattern: /\bREQ-\d+\b/i, entityType: 'requests' },
  { pattern: /\bT-\d+\b/i, entityType: 'tasks' },
  { pattern: /\bDOC-\d+\b/i, entityType: 'documents' },
  { pattern: /\bINC-\d+\b/i, entityType: 'incidents' },
  // The budget line references the screens show. `BL-n` alone is ambiguous ("bon de livraison"),
  // so it is read as a budget line only with a budget word in the phrase (see below).
  { pattern: /\b(?:OPEX|OPX|CPX)-\d+\b/i, entityType: 'budget_lines' },
  { pattern: /\bTEC-\d+\b/i, entityType: 'technologies' },
  { pattern: /\bUTI-\d+\b/i, entityType: 'utilities' },
  // A CVE id names the vulnerability rows of that CVE.
  { pattern: /\bCVE-\d{4}-\d{4,}\b/i, entityType: 'vulnerabilities' },
];

const URL_ENTITY_TYPES: Array<{ pattern: RegExp; entityType: AiQueryEntityType }> = [
  { pattern: /\/knowledge\//i, entityType: 'documents' },
  { pattern: /\/portfolio\/tasks\//i, entityType: 'tasks' },
  { pattern: /\/portfolio\/projects\//i, entityType: 'projects' },
  { pattern: /\/portfolio\/requests\//i, entityType: 'requests' },
  { pattern: /\/it\/applications\//i, entityType: 'applications' },
  { pattern: /\/it\/assets\//i, entityType: 'assets' },
  { pattern: /\/it\/incidents\//i, entityType: 'incidents' },
  { pattern: /\/it\/connections\//i, entityType: 'connections' },
  { pattern: /\/it\/interfaces\//i, entityType: 'interfaces' },
  { pattern: /\/it\/locations\//i, entityType: 'locations' },
  { pattern: /\/it\/technologies\//i, entityType: 'technologies' },
  { pattern: /\/it\/utilities\//i, entityType: 'utilities' },
  { pattern: /\/it\/vulnerabilities\b/i, entityType: 'vulnerabilities' },
  { pattern: /\/ops\/contracts\//i, entityType: 'contracts' },
  // The neutral path and the two legacy paths: one family, both natures.
  { pattern: /\/ops\/(?:budget|opex|capex)\/[^/?#]+/i, entityType: 'budget_lines' },
  { pattern: /\/master-data\/companies\//i, entityType: 'companies' },
  { pattern: /\/master-data\/contacts\//i, entityType: 'contacts' },
  { pattern: /\/master-data\/departments\//i, entityType: 'departments' },
  { pattern: /\/master-data\/suppliers\//i, entityType: 'suppliers' },
  { pattern: /\/master-data\/business-processes\//i, entityType: 'business_processes' },
  // The reference data pages (Plaid L9). Their families have no write tool: they stay out of
  // MASTER_DATA_ENTITY_TYPES, which routes the writes.
  { pattern: /\/master-data\/cost-centers\//i, entityType: 'cost_centers' },
  { pattern: /\/master-data\/working-day-calendars\//i, entityType: 'working_day_calendars' },
  { pattern: /\/master-data\/analytics\/dimensions\//i, entityType: 'analytics_axes' },
  // Portfolio › Contributors, read only: no write tool routes it.
  { pattern: /\/portfolio\/contributors\//i, entityType: 'contributors' },
];

const TASK_ENTITY_TYPES = new Set<AiQueryEntityType>(['tasks']);
const DOCUMENT_ENTITY_TYPES = new Set<AiQueryEntityType>(['documents']);
const BUSINESS_ENTITY_TYPES = new Set<AiQueryEntityType>([
  'applications',
  'assets',
  'incidents',
  'connections',
  'contracts',
  'interfaces',
  'technologies',
  'utilities',
  'locations',
  'projects',
  'requests',
  'vulnerabilities',
]);
const MASTER_DATA_ENTITY_TYPES = new Set<AiQueryEntityType>([
  'accounts',
  'analytics_categories',
  'business_processes',
  'chart_of_accounts',
  'companies',
  'contacts',
  'departments',
  'suppliers',
  'users',
]);
const FINANCIAL_ENTITY_TYPES = new Set<AiQueryEntityType>(['budget_lines']);

/** The words that disambiguate a `BL-n` from a delivery note ("bon de livraison"). */
const BUDGET_WORD_RE = /\b(?:budget|budgets|ligne|lignes|line|lines|opex|capex)\b/i;

function extractReferencedEntityTypes(rawText: string): Set<AiQueryEntityType> {
  const referenced = new Set<AiQueryEntityType>();
  for (const entry of CANONICAL_REF_ENTITY_TYPES) {
    if (entry.pattern.test(rawText)) {
      referenced.add(entry.entityType);
    }
  }
  // A legacy BL reference names a budget line only when the phrase talks about the budget too.
  if (/\bBL-\d+\b/i.test(rawText) && BUDGET_WORD_RE.test(rawText)) {
    referenced.add('budget_lines');
  }
  for (const entry of URL_ENTITY_TYPES) {
    if (entry.pattern.test(rawText)) {
      referenced.add(entry.entityType);
    }
  }
  return referenced;
}

function hasReferenceInGroup(referencedTypes: Set<AiQueryEntityType>, group: Set<AiQueryEntityType>): boolean {
  for (const entityType of referencedTypes) {
    if (group.has(entityType)) return true;
  }
  return false;
}

function hasEntityReference(text: string): boolean {
  return /\b[A-Z]{1,6}-\d+\b/.test(text) || /\/(?:portfolio|it|ops|knowledge|master-data)\//i.test(text);
}

/**
 * Business references the inspection branch keeps. A cost center code is not one of these:
 * the segment TRV-600 inside FR-TRV-600 is not a record.
 */
const RECORD_REFERENCE_RE = /\b(?:APP|AST|BL|BP|COMP|CONN|CON|CPX|CTCT|CTR|CVE|DEPT|DOC|INC|INT|LOC|MEM|OPEX|OPX|PRJ|REQ|SI|SUP|TEC|UTI|T)-\d+\b/i;

/**
 * Count words, accents already removed: French and English as the list branch below,
 * plus German (wie viele, Anzahl) and Spanish (cuántas, cantidad).
 */
const COST_CENTER_COUNT_WORD_RE = /\b(?:how many|combien|count|nombre|wie viele|wieviel(?:e)?|anzahl|cuant[oa]s?|cantidad)\b/;

/**
 * A count that names a cost center by its code: "Combien de lignes sur FR-TRV-600 ?",
 * "How many lines on FR-TRV-600?", "Wie viele Zeilen auf FR-TRV-600?",
 * "¿Cuántas líneas en FR-TRV-600?". The code carries a segment such as TRV-600, which
 * hasEntityReference reads as a record, so the inspection branch would take the phrase
 * before the count words, and that profile has no aggregate_entities. A bare code has
 * no count word and stays an inspection. A business reference (APP-3, T-4) stays on
 * its own branch ("Combien de tâches sur APP-3 ?").
 */
/** The inspection words of the branch below: that profile holds the comments and the history. */
const INSPECTION_WORD_RE = /\b(?:summarize|resume|resumer|detail|details|context|contexte|commentaires?|comments?|history|historique)\b/;

function isCostCenterCodeCount(rawText: string, text: string): boolean {
  if (!COST_CENTER_COUNT_WORD_RE.test(text) || INSPECTION_WORD_RE.test(text)) return false;
  const tokens = rawText.match(/\b[A-Z]{1,6}-\d+\b/g);
  if (tokens == null) return false;
  return tokens.every((token) => !RECORD_REFERENCE_RE.test(token));
}

function withWebCapability(profile: AiContextProfile, needsWeb: boolean): AiContextProfile {
  if (!needsWeb || profile.toolNames.includes('web_search')) {
    return profile;
  }
  return {
    ...profile,
    reason: `${profile.reason}; current/web lookup requested`,
    toolNames: [...profile.toolNames, 'web_search'],
    includeWebGuidelines: true,
  };
}

/** The import verbs of the four languages, accents already removed. */
const FILE_IMPORT_RE = /\b(?:import|imports|importe|importes|importer|importez|importons|importing|importiere|importieren|importa|importar)\b/;
const TICKET_IMPORT_RE = /\b(?:ticket|tickets|glpi)\b/;
const HOW_TO_RE = /\b(?:comment|how|wie|como)\b/;
/** "N'importe quel", "peu importe", "no importa": the idioms import nothing. */
const IMPORT_IDIOM_RE = /\bn['’]\s*importe\b|\bpeu importe\b|\bno importa\b/g;

/** "import" as an English verb ("Import these servers", "can you import"); after any other word it is the noun. */
const IMPORT_BARE_VERB_RE = /(?:^|[,;:.!?]\s*|\b(?:to|you|please|pls|and|then|or|we|i|lets|let['’]s|hello|hi|hey|stp|svp)\s+)imports?\b/;
const IMPORT_CONJUGATED_RE = /\b(?:importe|importes|importer|importez|importons|importing|importiere|importieren|importa|importar)\b/;
/** What asks to run an import named by the noun: "Fais l'import", "Can you run the import?", a file given. */
const IMPORT_RUN_RE = /\b(?:fais|faites|faire|fait[- ]moi|(?:re)?lance[rz]?|refais|refaire|prepare[rz]?|demarre[rz]?|commence[rz]?|recommence[rz]?|continue[rz]?|termine[rz]?|do|run|rerun|start|restart|make|launch|perform|finish|redo|mach|mache|machen|starte|starten|fuhre|durchfuhren|vorbereiten|bereite|haz|hacer|hazme|lanza|lanzar|prepara|preparar|empieza|inicia|iniciar|fichiers?|files?|dateien?|archivos?|pieces? jointes?|attached|attachments?|anhang|adjuntos?|csv|xlsx|excel)\b/;
/** A turn that asks to be shown or told something. */
const IMPORT_READING_RE = /^(?:(?:bonjour|bonsoir|salut|hello|hi|hey|hallo|hola)[\s,!.]+)*(?:montre|montrez|affiche|affichez|liste|listez|donne|donnez|resume|resumez|explique|expliquez|dis|show|list|give|tell|summari[sz]e|explain|display|zeig|zeige|liste|erklare|muestra|muestrame|lista|resume|explica|dime)\b/;

/** The import named as a thing in a question or a reading: "Qu'a fait Kad dans l'import de l'inventaire ?". */
function readsAnImport(rawText: string, text: string): boolean {
  return !IMPORT_BARE_VERB_RE.test(text) && !IMPORT_CONJUGATED_RE.test(text) && !IMPORT_RUN_RE.test(text)
    && (isQuestion(rawText, text) || IMPORT_READING_RE.test(text));
}

/** An import request in one of the four languages; a question on how to import, or on an import made, is not one. */
function asksToImport(rawText: string, text: string): boolean {
  const spoken = text.replace(IMPORT_IDIOM_RE, ' ');
  return FILE_IMPORT_RE.test(spoken) && !HOW_TO_RE.test(text) && !readsAnImport(rawText, spoken);
}

const SOCIAL_MESSAGE_RE = /^(hi|hello|hey|bonjour|bonsoir|salut|merci|thanks|thank you|ca va|ça va|help|aide)[\s!.?]*$/i;

function isSocialMessage(text: string): boolean {
  return SOCIAL_MESSAGE_RE.test(text.trim());
}

function isMinimalDirectRequest(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 80 || hasEntityReference(trimmed)) return false;
  return isSocialMessage(trimmed) || /^(ok|okay|oui|non)[\s!.?]*$/i.test(trimmed);
}

function isReadOnlyChangeInquiry(rawText: string, text: string): boolean {
  const asksAboutPastChange = containsAny(text, [
    /\b(?:ce qui|qu[' -]?est[- ]?ce qui|quoi|what|which)\b[\s\S]{0,100}\b(?:a ete|ont ete|was|were)?\s*(?:modifie(?:e|es|s)?|change(?:e|es|s|d)?|updated)\b/,
    /\b(?:a ete|ont ete|was|were)\s+(?:modifie(?:e|es|s)?|change(?:e|es|s|d)?|updated)\b/,
    /\b(?:dernier|derniere|last|recent|recemment|recently)\b[\s\S]{0,80}\b(?:modifie(?:e|es|s)?|change(?:e|es|s|d)?|updated|mis a jour|mise a jour)\b/,
    /\b(?:modification|modifications|changement|changements|changes?)\b[\s\S]{0,80}\b(?:faite|faites|effectue|effectuees|apporte|apportees|recent|recemment|history|historique)\b/,
  ]);
  if (!asksAboutPastChange) {
    return false;
  }

  return rawText.includes('?') || containsAny(text, [
    /\b(?:quel|quelle|quels|quelles|quoi|what|which|comment|how|capable|peux|peut|can|could|dernier|derniere|last)\b/,
  ]);
}

function isAdvisoryFeatureImprovementQuestion(rawText: string, text: string): boolean {
  const asksForRecommendation = rawText.includes('?') || containsAny(text, [
    /\b(?:quel|quelle|quels|quelles|what|which|idee|idees|idea|recommend|recommande|suggest|suggere|serait|would be|devrait|should)\b/,
  ]);
  if (!asksForRecommendation) {
    return false;
  }

  return containsAny(text, [
    /\b(?:fonctionnalite|feature|capability|capacite)\b[\s\S]{0,140}\b(?:a ajouter|a ameliorer|a faire evoluer|ameliorer|evoluer|improve|to add|better|meilleur)\b/,
    /\b(?:a ajouter|a ameliorer|a faire evoluer|ameliorer|evoluer|improve|to add)\b[\s\S]{0,140}\b(?:fonctionnalite|feature|capability|capacite)\b/,
  ]);
}

/** A question asks for a fact: a status word in it stays a read ("INC-3 est-il clos ?"). */
function isQuestion(rawText: string, text: string): boolean {
  return rawText.includes('?') || containsAny(text, [
    /\b(?:qui|quand|when|who|est-il|est-elle|is it)\b/,
  ]);
}

/** "Ouvre / déclare / signale un incident", "open / report / log an incident": a creation. */
function createsIncident(text: string, rawText: string): boolean {
  const named = containsAny(text, [
    /\b(?:ouvre|ouvrir|declare|declarer|signale|signaler)\b[\s\S]{0,40}\bincident\b/,
    /\b(?:open|report|log)\s+(?:(?:a|an|the)\s*)?incident\b/,
  ]);
  if (!named) return false;
  // "Ouvre un incident" creates one. "Ouvre la fiche de l'incident INC-3" reads an existing
  // record: with an INC reference, only the indefinite article makes it a creation.
  return /\b(?:un|une|a|an)\s+incident\b/.test(text) || !/\bINC-\d+\b/i.test(rawText);
}

/** "Crée l'incident puis lie-le à..." starts an incident: the creation wins over the link branch. */
function createsIncidentRecord(text: string): boolean {
  return containsAny(text, [
    /\b(?:cree|creer|create|ouvre|ouvrir|open|declare|declarer|signale|signaler|report|log)\b(?:\s+\S+){0,3}\s+(?:(?:un|une|an|a|the|l['’]|le|la)\s*)?incident\b/,
  ]);
}

/** The words that name an incident state, a status or its confidentiality. */
const INCIDENT_STATE_WORD_RE = /\b(clos|closed|ferme|fermee|fermer|resolu|resolue|resolved|resous|resoudre|resolve|rouvert|reopened|rouvre|rouvrir|reopen|annule|annulee|annuler|cancel|cancelled|canceled|leve|levee|lever|lift|lifted|confidentialite|confidentiality|confidentiel|confidentielle|confidentiels|confidentielles|confidential|public|publique|publics|publiques|en cours|in progress|en attente|attente|waiting|pending|en analyse|analyse|analysis)\b/;

/** The verbs of an incident lifecycle change, in the imperative or after "je veux" / "please". */
const INCIDENT_LIFECYCLE_VERBS = 'clos|close|ferme|fermer|rouvre|rouvrir|reopen|annule|annuler|cancel|resous|resoudre|resolve|passe|passer|mets|mettre|marque|marquer|mark|set|move|change|leve|lever|lift|rends|rendre|make';

/** A salutation or a polite/wish turn before the verb does not break the imperative. */
const DIRECTIVE_PREFIX_RE = /^(?:(?:bonjour|bonsoir|salut|hello|hi|hey)[\s,!.]+)*(?:(?:je veux|je voudrais|il faut|tu peux|vous pouvez|peux[- ]tu|pouvez[- ]vous|i want to|i would like to|can you|could you|would you|please|merci de|merci|stp|svp)[\s,]+)*/;

/**
 * A reading turn built on a general write verb (lot K2e of 26.12.1), at the head of the request:
 * "Mets en évidence les lignes sans centre de coûts" highlights rows, "Change de vue : …" reshapes
 * the answer, "Update me on the retired applications" asks for news. None changes a record.
 */
const READING_TURN_RE = /^(?:(?:mets|mettez|mettre|met)\s+en\s+evidence|(?:change|changez|changer)\s+de\s+vue|update\s+me\s+(?:on|about)|keep\s+me\s+(?:updated|posted|informed))\b/;

/** Where a request goes on to another clause: "… et passe leur criticité à basse", "… and set APP-3 to retired". */
const CLAUSE_BREAK_RE = /(?:[,;:]|\b(?:et|and|puis|then|ensuite)\b)\s*/i;

/** A verb whose object is a pronoun: "mets-les", "passe-la". */
const CLITIC_VERB_RE = /^\s*(\S+?)-(?:les|la|le|leur|lui|y)\b/i;

/**
 * A reading head that stays a read: no later clause of the request is a write as the classifier
 * reads it ("Mets en évidence les applications retirées et passe leur criticité à basse" writes). A
 * clause that names the head's object by a pronoun is read with that object: "… puis mets-les sur
 * le centre IT-01" is "mets les lignes … sur le centre IT-01".
 */
function isReadingTurn(raw: string, text: string): boolean {
  const head = text.trim().replace(DIRECTIVE_PREFIX_RE, '');
  if (!READING_TURN_RE.test(head)) return false;
  // The spaces before a break are no part of the clause it ends.
  const [first, ...later] = raw.split(CLAUSE_BREAK_RE).map((clause, index, all) => (index < all.length - 1 ? clause.trimEnd() : clause));
  const object = normalizeText(first).trim().replace(DIRECTIVE_PREFIX_RE, '').replace(READING_TURN_RE, '').trim();
  return later.every((clause) => {
    if (!clause.trim()) return true;
    const clitic = clause.match(CLITIC_VERB_RE);
    const readings = clitic ? [clause, `${clitic[1]} ${object}${clause.slice(clitic[0].length)}`] : [clause];
    return readings.every((reading) => classifyAiContextProfile(reading).profile.promptMode !== 'write');
  });
}

function directiveHeadVerb(text: string): string | null {
  const head = text.replace(DIRECTIVE_PREFIX_RE, '');
  return head.match(new RegExp(`^(${INCIDENT_LIFECYCLE_VERBS})\\b`))?.[1] ?? null;
}

/** These verbs only change the state they name: "Passe INC-3 en résolu", "Rends INC-3 public". */
const INCIDENT_LIFECYCLE_VERBS_WITH_STATE = new Set([
  'passe', 'passer', 'mets', 'mettre', 'marque', 'marquer', 'mark',
  'rends', 'rendre', 'make', 'set', 'move', 'change',
]);

/** The state verbs that also cancel or close a task: "Annule T-4", "Close T-4". */
const TASK_STATUS_VERBS = new Set([
  'clos', 'close', 'ferme', 'fermer', 'rouvre', 'rouvrir', 'reopen',
  'passe', 'passer', 'mets', 'mettre', 'marque', 'marquer', 'mark',
  'annule', 'annuler', 'cancel', 'set', 'move',
]);

/** A stated change without an imperative: "INC-3 ne doit plus être confidentiel". */
const INCIDENT_STATE_DIRECTIVE_RE = /\b(?:ne )?(?:doit|devrait|should|must) (?:plus |moins )?(?:etre|be) (?:plus |moins )?(?:confidentiel|confidentielle|confidentiels|confidentielles|confidential|public|publique|publics|publiques|closed|clos|resolu|resolue|resolved|ferme|fermee|rouvert|reopened|annule|annulee|cancelled|canceled)\b/;

/** An explanation never changes the state: "Explique pourquoi INC-3 doit être confidentiel". */
const INCIDENT_READ_EXPLANATION_RE = /\b(?:explique|expliquer|pourquoi|why|explain)\b/;

/** The reflexive past is not the verb "passer": "Que s'est-il passé sur T-4 ?". */
const REFLEXIVE_PAST_RE = /qu['’]est[- ]ce qui s['’]est passe|s['’]est[- ](?:il|elle|on) passe|s['’]est passe|se passe/g;

function stripReflexivePast(text: string): string {
  return text.replace(REFLEXIVE_PAST_RE, ' ');
}

/**
 * "Installer", "déclarer" and "install", "declare" name a technology write only in the
 * imperative: "Installe nginx sur AST-12" writes, "nginx est installé sur AST-12 ?" reads. The
 * test runs on the raw text, before the accents go, so "installé" and "déclaré" never pass for
 * the imperative; a question never writes, whatever its verb ("Comment installer nginx ?").
 */
const TECHNOLOGY_WRITE_VERBS = new Set([
  'installe', 'installez', 'installer', 'install',
  'déclare', 'déclarez', 'déclarer', 'declare',
  'désinstalle', 'désinstallez', 'désinstaller', 'desinstalle', 'uninstall',
  'retire', 'retirez', 'retirer', 'remove',
  'enlève', 'enlevez', 'enlever',
  'détache', 'détachez', 'détacher', 'detach',
  'remplace', 'remplacez', 'remplacer', 'replace',
  'lie', 'liez', 'lier', 'link', 'unlink',
  'associe', 'associez', 'associer', 'attach',
  'rattache', 'rattachez', 'rattacher',
  'ajoute', 'ajoutez', 'ajouter', 'add',
  'mets', 'mettez', 'mettre',
  'enregistre', 'enregistrez', 'enregistrer', 'record',
  'change', 'changez', 'changer',
  'renomme', 'renommez', 'renommer', 'rename',
  'upgrade', 'passe', 'passez', 'passer',
  'marque', 'marquez', 'marquer', 'mark', 'set',
  'adopte', 'adoptez', 'adopter', 'adopt',
  'efface', 'effacez', 'effacer', 'erase', 'clear',
  'désactive', 'désactivez', 'désactiver', 'desactive', 'disable',
  'active', 'activez', 'activer', 'activate', 'enable',
  'exclus', 'excluez', 'exclure', 'exclude',
  'indique', 'indiquez', 'indiquer', 'indicate',
  'turn',
  // Lot 5 review: the alert sentences the table adds.
  'réactive', 'réactivez', 'réactiver', 'reactive', 'reactivate',
  'stop',
  'remets', 'remettez', 'remettre',
]);

/** The head word of the request, after a salutation or a polite turn, raw and lower-case. */
function directiveFirstWord(rawText: string): string | null {
  const head = rawText.trim().replace(
    /^(?:(?:bonjour|bonsoir|salut|hello|hi|hey)[\s,!.]+)*(?:(?:je veux|je voudrais|il faut|tu peux|vous pouvez|peux[- ]tu|pouvez[- ]vous|i want to|i would like to|can you|could you|would you|please|merci de|merci|stp|svp)[\s,]+)*/i,
    '',
  );
  return head.match(/^([\p{L}'’-]+)/u)?.[1]?.toLowerCase() ?? null;
}

/** A question asks for a fact, whatever verb it quotes: "Comment installer nginx ?" reads. */
function isTechnologyQuestion(rawText: string): boolean {
  const raw = rawText.toLowerCase();
  return raw.includes('?') || /\b(?:comment|how|où|where|quel|quelle|quels|quelles|which|quand|when|qui|who)\b/.test(raw);
}

/**
 * The state verbs that only write a technology with a write complement: "Désactive les alertes de
 * failles de TEC-3" writes, "Active applications using PostgreSQL" reads. The complement is an
 * alert setting, a version number, a TEC reference or a named exception, as for `upgrade`.
 * "Active alerts" names the alerts that are on, and "Clear version history" asks for the history.
 * "Activate" and "Clear the version history" keep the write.
 */
const TECHNOLOGY_STATE_WRITE_VERBS = new Set([
  'active', 'activez', 'activer', 'activate', 'enable',
  'efface', 'effacez', 'effacer', 'erase', 'clear',
  'exclus', 'excluez', 'exclure', 'exclude',
  'désactive', 'désactivez', 'désactiver', 'desactive', 'disable',
  'réactive', 'réactivez', 'réactiver', 'reactive', 'reactivate',
]);

function hasTechnologyStateWriteComplement(rawText: string, text: string): boolean {
  return /\b(?:alertes?(?: de failles?)?|vulnerability alerts?)\b/.test(text)
    || /\bversions?\s+\S*\d/.test(text)
    || /\b(?:TEC|UTI)-\d+\b/i.test(rawText)
    || /\b(?:service packs?|exceptions? de version)\b/.test(text);
}

/**
 * "Active vulnerability alerts" and "Active alerts on TEC-3" describe the alerts that are on.
 * The French imperative keeps its article: "Active les alertes de failles de TEC-3". "Activate"
 * is a different word and stays a write.
 */
function isActiveAlertReading(text: string): boolean {
  return /\bactive\s+(?:vulnerability\s+)?alerts?\b/.test(text);
}

/**
 * "Clear version history of TEC-3 please" asks to read the history, as "Clear summary" and
 * "Clear list" ask for a report. "Clear the version history" erases it.
 */
function isClearHistoryReading(text: string): boolean {
  return /\bclear\s+(?:version\s+)?history\b/.test(text)
    || /\bclear\s+(?:summary|list|overview)\b/.test(text);
}

/**
 * A column added to a list, or a change of sort, reshapes the answer. A column of a record
 * ("Change the owner column of TEC-3", "Ajoute une colonne au budget de OPEX-12") has no list
 * word and stays a write.
 */
function isAnswerShapeRequest(text: string): boolean {
  const columnOnList = wordsInOrder(
    /\b(?:column|columns|colonne|colonnes)\b/,
    /\b(?:list|liste|listes)\b/,
  ).test(text);
  const changesSort = wordsInOrder(
    /\b(?:change|changer|changez)\b/,
    /\b(?:sort|tri)\b/,
  ).test(text);
  return columnOnList || changesSort;
}

/**
 * A state verb that clears a field of a task: "Efface la description de la tâche T-4", "Clear the
 * due date of task T-12". A bare state verb stays a report ("Clear summary of PostgreSQL versions
 * in use").
 */
function hasTaskFieldStateWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null || !['efface', 'effacez', 'effacer', 'erase', 'clear'].includes(first)) return false;
  const namesTask = /\b(?:task|tasks|tache|taches|t-\d+)\b/.test(text);
  const namesField = /\b(?:description|due date|echeance|date d echeance|assigne|assignee|priority|priorite|status|statut|comment|commentaire|notes?)\b/.test(text);
  return namesTask && namesField;
}

/**
 * A user administration write: "Désactive l'utilisateur Paul Martin", "Active le compte de Julie
 * Bernard". The screen changes the account status; the assistant has no user tool, so the write
 * profile carries the refusal instead of a read query.
 */
function hasUserAdministrationWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null || !['active', 'activez', 'activer', 'enable', 'désactive', 'désactivez', 'désactiver', 'desactive', 'disable'].includes(first)) return false;
  if (/\b(?:utilisateur|utilisateurs|user|users)\b/.test(text)) return true;
  return /\bcompte\b[\s\S]{0,30}\b(?:de|d['’]|of)\b[\s\S]{0,40}[A-Z]/.test(rawText);
}

/** The verbs that give, change or take away a person's access, a role or a right. */
const ACCESS_WRITE_VERBS = new Set([
  'donne', 'donnez', 'donner', 'give', 'grant', 'accorde', 'accordez', 'accorder',
  'ajoute', 'ajoutez', 'ajouter', 'add', 'attribue', 'attribuez', 'attribuer', 'assign',
  'retire', 'retirez', 'retirer', 'remove', 'enlève', 'enlevez', 'enlever', 'revoke',
  'révoque', 'révoquez', 'révoquer', 'supprime', 'supprimez', 'supprimer',
  'limite', 'limitez', 'limiter', 'limit', 'restreins', 'restreignez', 'restreindre', 'restrict',
  'change', 'changez', 'changer', 'modifie', 'modifiez', 'modifier',
  'mets', 'mettez', 'mettre', 'passe', 'passez', 'passer', 'set',
]);

/**
 * A change of a person's access, roles or rights: "Donne l'accès complet à Paul Martin", "Ajoute le
 * rôle Budget Member à Paul Martin", "Grant Paul Martin full access". No Plaid tool makes it (Admin ›
 * Data access, Admin › Roles, Admin › Users): the write profile carries the refusal in words. The
 * access word follows a determiner or names the access itself, so "Ajoute Microsoft Access à
 * AST-3" is not one; a question stays a read.
 */
function hasAccessAdministrationWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null || !ACCESS_WRITE_VERBS.has(first)) return false;
  return containsAny(text, [
    /(?:\bl['’]\s*|\b(?:le|la|les|un|une|des|du|son|sa|ses|leur|leurs|ce|cet|cette|the|an?|his|her|their|full|complete|limited|read|edit)\s+)(?:acces|access|roles?|droits?|rights?|permissions?)\b/,
    /\b(?:access|acces)\s+(?:to|a|aux|au|complet|limite|total|en lecture|en edition)\b/,
    /\ben acces (?:limite|complet)\b/,
  ]);
}

/** The verbs that turn a record into another type, accents removed. */
const SOFTWARE_TYPE_VERB_RE = /^(?:change|passe|convertis|convertissez|convertir|convert|transforme|turn|make|move|set|mets|mettez|mettre|bascule)(?:r|z)?$/;
const SOFTWARE_TYPE_WORD = String.raw`(?:applications?|technolog(?:ie|y|ies)|utilitaires?|utility|utilities)`;

/** The spaces and marks that end a sentence. */
const SENTENCE_END = trailingRun('.!', true);

/**
 * Another type for a software: "Passe TEC-12 en utilitaire", "Turn 7-Zip into a utility", "Change le type
 * de APP-3", "Make UTI-4 an application". The new type ends the sentence: "Passe les applications de X en
 * criticité haute" is a field.
 */
function hasSoftwareTypeWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  if (!SOFTWARE_TYPE_VERB_RE.test(normalizeText(directiveFirstWord(rawText) ?? ''))) return false;
  const sentence = text.replace(SENTENCE_END, '').replace(/(?:please|stp|svp|merci)$/, '').replace(SENTENCE_END, '').trimStart();
  return new RegExp(String.raw`\b(?:en|into|to|as)\s+(?:(?:une?|an?)\s+)?${SOFTWARE_TYPE_WORD}$`).test(sentence)
    || new RegExp(String.raw`^\S+\s[\s\S]*\b(?:TEC|UTI|APP)-\d+\s+(?:an?|une?)\s+${SOFTWARE_TYPE_WORD}$`, 'i').test(sentence)
    || /\b(?:type (?:de|d['’]|du|of)|(?:tec|uti|app)-\d+['’]s type)\b/.test(sentence) && /\b(?:tec|uti|app)-\d+\b|\b(?:logiciels?|software|utilitaires?|utility|utilities)\b/.test(sentence);
}

/**
 * The software an application is: "APP-4 est développée en interne", "Mark APP-4 as developed in
 * house", "Suis Sage X3 comme logiciel de APP-4", "Stop tracking the software of APP-4".
 */
function hasTrackedSoftwareWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = normalizeText(directiveFirstWord(rawText) ?? '');
  const namesApplication = /\bapp-\d+\b|\bapplications?\b/.test(text);
  if (/\b(?:developpee?s? en interne|developed in[- ]house)\b/.test(text)) {
    return /\bapp-\d+\b[\s\S]{0,40}\b(?:est|is)\b/.test(text)
      || (namesApplication && /^(?:marque|mets|indique|passe|mark|set|record|note)(?:r|z)?$/.test(first));
  }
  if (!namesApplication && !/\b(?:logiciel suivi|tracked software)\b/.test(text)) return false;
  if (/^(?:suis|suivez|suivre|track|follow)$/.test(first)) return /\b(?:logiciel|software|app-\d+)\b/.test(text);
  if (/^(?:arrete|arretez|arreter|cesse|cessez|cesser|stop)$/.test(first)) return /\b(?:suivre|suivi|tracking|following)\b/.test(text);
  return /\b(?:logiciel suivi|tracked software)\b/.test(text)
    && /^(?:change|modifie|remplace|retire|enleve|supprime|mets|choisis|remove|replace|set|update|choose|delete)(?:r|z)?$/.test(first);
}

/** An imperative technology verb at the head: "Désinstalle nginx de AST-13", "Remove Java 8 from APP-3". */
function hasTechnologyWriteIntent(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null) return false;
  const lower = rawText.toLowerCase();
  // "Marque" is a noun in "Marque et modèle des serveurs…": it writes only with a technology
  // reference and a state word. "Indique" writes only a replacement.
  if (['marque', 'marquez', 'marquer', 'mark'].includes(first)) {
    return /\bTEC-\d+\b/i.test(rawText)
      && /\b(?:obsolete|obsolescent|obsolète|deprecated|retire|retired|retiree|remplacee?|remplaces?|replaced|fin de vie)\b/.test(lower);
  }
  if (['indique', 'indiquez', 'indiquer', 'indicate'].includes(first)) {
    return /\b(?:est|sont|is|are)\s+(?:remplacee?|remplaces?|replaced)\b[\s\S]{0,25}\b(?:par|by)\b/.test(lower);
  }
  if (first === 'turn') {
    return /\b(?:alertes? de failles?|vulnerability alerts?)\b/.test(lower);
  }
  // "Stop vulnerability alerts on Windows Server 2012" writes; "Stop the migration" does not.
  if (first === 'stop') {
    return /\b(?:alertes? de failles?|vulnerability alerts?)\b/.test(lower);
  }
  // A bare state verb here is a report or a screen word ("Active technologies with no IT owner",
  // "Clear summary of PostgreSQL versions in use"): it needs an alert, a version or a TEC.
  // "Active alerts" and "Clear version history" are readings even when a TEC follows.
  if (TECHNOLOGY_STATE_WRITE_VERBS.has(first)) {
    if (isActiveAlertReading(text) || isClearHistoryReading(text)) return false;
    return hasTechnologyStateWriteComplement(rawText, text);
  }
  // A bare verb here is a noun or a report ("Upgrade path", "Replace candidates", "Install base",
  // "Record the end of support dates…"): it writes only with a version, "from … to", "with" or "on".
  if (['upgrade', 'replace', 'record', 'install'].includes(first)) {
    const rest = lower.slice(lower.indexOf(first) + first.length).trim();
    if (/^(?:path|options|candidates|base|count)\b/.test(rest)) return false;
    return /\b(?:from\b[\s\S]{0,80}\bto\b|with\b|on\b|sur\b|vers\b|version\b|\d)/.test(rest);
  }
  return TECHNOLOGY_WRITE_VERBS.has(first);
}

/**
 * A technology people write: "Make Paul Martin the IT owner of PostgreSQL", "Paul Martin devient
 * responsable IT de TEC-3", "Retire le contact Sage Support de PostgreSQL", "Ajoute Jean Dupont aux
 * contacts de support de Redis". The verb (or the stated change) and the owner/contact phrase are
 * both required, so a list of owners stays a read.
 */
function hasTechnologyPeopleWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  // "Make" writes people only in the form "Make <name> the IT owner of …" or "… the support
  // contact of …". A determiner or a pronoun after it opens a report: "Make a list of…",
  // "Make me a summary…".
  // "Make me the business owner of APP-3": the person names themselves, the owner phrase follows
  // "me" directly ("Make me a list of the owners" stays a report).
  if (first === 'make') {
    const rest = text.slice(text.indexOf('make') + 4).trim();
    if (/^me\s+the\s+(?:(?:it|business)\s+owner|support contacts?)\s+of\b/.test(rest)) return true;
    return /^(?!a\b|an\b|the\b|me\b|us\b)\S[\s\S]*?\bthe\s+(?:(?:it|business)\s+owner|support contacts?)\s+of\b/.test(rest);
  }
  // "Mets-moi responsable métier de APP-3": the owner phrase follows "moi" directly ("Mets-moi la
  // liste des responsables" stays a report).
  if (first === 'mets-moi' || first === 'mettez-moi') {
    const rest = text.slice(text.indexOf('-moi') + 4).trim();
    return /^(?:comme\s+)?responsable\s+(?:it|metier)\s+(?:de|du|des|d')/.test(rest);
  }
  const changeVerb = first != null && [
    'ajoute', 'ajoutez', 'ajouter', 'add',
    'retire', 'retirez', 'retirer', 'remove',
    'enlève', 'enlevez', 'enlever',
    'mets', 'mettez', 'mettre',
    'remplace', 'remplacez', 'remplacer', 'replace',
    'change', 'changez', 'changer',
    'assigne', 'assignez', 'assigner', 'assign',
    'affecte', 'affectez', 'affecter',
  ].includes(first);
  const statement = /\b(?:devient|deviennent|becomes?)\b/.test(text);
  if (!changeVerb && !statement) return false;
  const ownerPhrase = /\b(?:it owner|business owner|owners? of|responsable (?:it|metier)|responsables? (?:it|metier))\b/.test(text);
  const supportPhrase = /\b(?:support contacts?|contacts? de support|contacts? au support)\b/.test(text);
  // The contact of a technology names the support ("Sage Support", "contacts de support") or a
  // technology (a TEC reference, or a name followed by a version). "Retire le contact Marie
  // Durand de ACME" is the master data contact write, not a technology support contact.
  const namesSupport = /\bsupport\b/.test(text);
  const namesTechnology = /\bTEC-\d+\b/i.test(rawText)
    || /\b[A-Za-z][\w.-]*\s+v?\d+(?:\.\d+)*\b/.test(rawText);
  const contactPhrase = /\bcontact\b[\s\S]{0,60}\b(?:de|du|des|of|from)\b[\s\S]{0,40}[A-Z]/.test(rawText);
  return ownerPhrase || supportPhrase || (contactPhrase && (namesSupport || namesTechnology));
}

/**
 * A web link of a technology: "Ajoute un lien vers la documentation https://nginx.org/en/docs/ sur
 * nginx", "Add the release notes link https://… to PostgreSQL". The word link, an address and a
 * write verb; the URL's `docs` path must not send the phrase to the document write.
 */
function hasTechnologyWebLinkWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  if (!/\b(?:lien|links?)\b/.test(text) || !/\bhttps?:\/\/|\bwww\./.test(text)) return false;
  const first = directiveFirstWord(rawText);
  return first != null && [
    'ajoute', 'ajoutez', 'ajouter', 'add',
    'supprime', 'supprimez', 'supprimer', 'delete', 'remove',
    'retire', 'retirez', 'retirer',
    'change', 'changez', 'changer', 'update', 'mets', 'mettez', 'mettre',
    'modifie', 'modifiez', 'modifier',
  ].includes(first);
}

/**
 * A stated change: "CheeseTrack utilise maintenant Java 21", "CheeseTrack now uses Java 21",
 * "La version 16 de PostgreSQL finit son support le 31/12/2028", "TEC-3 est remplacée par TEC-7".
 * A question stays a read.
 */
function hasTechnologyChangeStatement(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  return containsAny(text, [
    /\b(?:utilise|uses|runs|tourne)\b[\s\S]{0,40}\b(?:maintenant|now)\b/,
    /\b(?:maintenant|now)\b[\s\S]{0,40}\b(?:utilise|uses|runs|tourne)\b/,
    /\b(?:finit|finira|termine|terminera|ends?|end)\b[\s\S]{0,50}\b(?:support|soutien)\b[\s\S]{0,30}\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})\b/,
    /\b(?:support|soutien)\b[\s\S]{0,30}\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})\b[\s\S]{0,50}\b(?:finit|finira|termine|terminera|ends?|end)\b/,
    ...(/\bTEC-\d+\b/i.test(rawText)
      ? [/\b(?:est|sont|is|are)\s+(?:remplacee?|remplaces?|replaced)\b[\s\S]{0,25}\b(?:par|by)\b/]
      : []),
  ]);
}

/**
 * "Marque APP-3 comme retirée", "Mark APP-3 as retired": the application lifecycle, which
 * `update_business_record` writes. "Marque" without "comme" or "as" is the noun ("Marque et
 * modèle"), and a question stays a read ("APP-3 est-elle retirée ?"). A technology or a
 * vulnerability keeps the "marque comme" path it already has.
 */
function hasApplicationRetirementWrite(
  rawText: string,
  text: string,
  referencedTypes: Set<AiQueryEntityType>,
): boolean {
  if (isQuestion(rawText, text)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null || !['marque', 'marquez', 'marquer', 'mark'].includes(first)) return false;
  if (!referencedTypes.has('applications') && !/\bapplications?\b/.test(text)) return false;
  return wordsInOrder(/\b(?:comme|as)\b/, /\b(?:retiree?s?|retired)\b/).test(text);
}

/** The imperative that cancels a record. The participle is not it: "Liste les contrats annulés". */
const CANCELLATION_HEAD_VERBS = new Set(['annule', 'annulez', 'annuler', 'cancel']);

function hasCancellationHead(rawText: string, text: string): boolean {
  if (isQuestion(rawText, text)) return false;
  const first = directiveFirstWord(rawText);
  return first != null && CANCELLATION_HEAD_VERBS.has(first);
}

/**
 * "Annule le contrat CTR-2": the contract status, a business write. A request has no cancelled
 * status, so "Annule la demande REQ-4" and "Cancel REQ-4" are not this and stay reads. A question
 * stays a read ("Le contrat CTR-2 est-il annulé ?"). CTR-n is a contract reference (a contributor is
 * MEM-n): the contract word is still what makes the request a contract cancellation.
 */
function hasContractCancellation(rawText: string, text: string): boolean {
  return hasCancellationHead(rawText, text) && /\b(?:contrats?|contracts?)\b/.test(text);
}

/**
 * "Annule la ligne OPX-12": the line status, which `update_business_record` writes. An amount
 * stays on the financial profile ("Mets OPX-12 à 5000", "Retire la ligne de budget OPEX-12").
 */
function hasBudgetLineCancellation(
  rawText: string,
  text: string,
  referencedTypes: Set<AiQueryEntityType>,
): boolean {
  if (!hasCancellationHead(rawText, text) || !referencedTypes.has('budget_lines')) return false;
  return /\b(?:lignes?|lines?)\b/.test(text);
}

/**
 * "Indique que AST-12 a Redis 7 installé": a technology declaration on the record, the same write
 * as "Installe nginx sur AST-12". The participle alone stays a read ("nginx est installé ?"), a
 * question never writes, and "Indique que TEC-3 est remplacée par TEC-7" stays the field write.
 */
function declaresTechnologyInstalled(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null || !['indique', 'indiquez', 'indiquer', 'indicate'].includes(first)) return false;
  if (/\b(?:est|sont|is|are)\s+(?:remplacee?|remplaces?|replaced)\b/.test(text)) return false;
  return wordsInOrder(/\b(?:que|that)\b/, /\b(?:a|ont|has|have)\b/).test(text)
    && wordsInOrder(/\b(?:a|ont|has|have)\b/, /\b(?:installee?s?|installed)\b/).test(text);
}

/**
 * "Make Jane Doe the main contact of Acme Corp": the primary contact relation. A determiner or a
 * pronoun after "make" opens a report ("Make a list", "Make me a summary"), and "Who is the main
 * contact of Acme Corp?" stays a read.
 */
function hasMainContactRelationWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first !== 'make') return false;
  const at = text.indexOf('make');
  if (at < 0) return false;
  const rest = text.slice(at + 4).trim();
  return /^(?!a\b|an\b|the\b|me\b|us\b)\S[\s\S]*?\bthe\s+main\s+contacts?\s+of\b/.test(rest);
}

/** What a deadline of the End of support report is called, accents removed; "échéance" and "deadline" alone are also a task's. */
const END_OF_SUPPORT_WORDS = String.raw`(?:fins? de (?:support|vie)|end[- ]of[- ](?:support|life)|contrats? de support|support contracts?)`;
/** "à la fin de support", "to the end of support": the item is put on the deadline itself, or taken off it. */
const ON_END_OF_SUPPORT_RE = new RegExp(String.raw`\b(?:(?:a|de|to|from) (?:la |l['’]|cette |the |this )|(?:to|from|du|au) )(?:(?:echeances?|deadlines?) (?:de |of )?(?:la |the )?)?${END_OF_SUPPORT_WORDS}\b`);

/**
 * "Rattache PRJ-12 à l'échéance de fin de support de TEC-3", "Detach the Slow move project from the end
 * of support of APP-3": a project, a request or a task and a deadline of the End of support report. The
 * verb comes first, after a polite turn: "Peux-tu détacher ... ?" writes, "Comment détacher ... ?" reads.
 *
 * "Échéance" is also a date of a task or a request, and "Ajoute une tâche pour la fin de support de ..."
 * creates one: a sentence that names either says "à la fin de support", and with "ajoute" or "affecte"
 * gives the reference of the item right after the verb.
 */
function hasEndOfSupportActionWrite(rawText: string, text: string): boolean {
  const verb = /^(rattache|detache|associe|retire|enleve|attach|detach|link|unlink|remove|(affecte|assigne|ajoute|assign|add))(?:r|z)?$/
    .exec(normalizeText(directiveFirstWord(rawText) ?? ''));
  if (!verb) return false;
  if (/\b(?:demandes?|requests?|req-\d+|taches?|tasks?|t-\d+)\b/.test(text)) {
    return ON_END_OF_SUPPORT_RE.test(text)
      && (!verb[2] || /\b(?:affecte|assigne|ajoute|assign|add)[rz]?\s+(?:(?:la|the)\s+)?(?:(?:demande|request|tache|task)\s+)?(?:req|t)-\d+\b/.test(text));
  }
  return /\b(?:prj-\d+|projets?|projects?)\b/.test(text)
    && (new RegExp(String.raw`\b${END_OF_SUPPORT_WORDS}\b`).test(text) || /\b(?:echeances?|deadlines?)\b/.test(text));
}

/**
 * The states of a vulnerability row as the person says them, accents removed. "Résolue" and
 * "resolved" are task and incident words: they never name a vulnerability state.
 */
const VULNERABILITY_STATE_WORD_RE = /\b(?:traitee?s?|a traiter|a revoir|non concernee?s?|pas concernee?s?|corrigee?s?|acceptee?s?|handled|not affected|to review|fixed|accepted)\b/;

/** The verbs of a vulnerability state change, raw and lower-case; the first group needs a state word. */
const VULNERABILITY_STATE_VERBS = new Set([
  'passe', 'passez', 'passer', 'mets', 'mettez', 'mettre', 'remets', 'remettez', 'remettre',
  'marque', 'marquez', 'marquer', 'mark', 'set', 'move', 'change', 'changez', 'changer',
]);
/** These verbs name the change themselves: "Traite toutes les failles critiques de TEC-3". */
const VULNERABILITY_HANDLE_VERBS = new Set([
  'traite', 'traitez', 'traiter', 'handle', 'rouvre', 'rouvrez', 'rouvrir', 'reopen',
]);

/** Another family is the object of the phrase: "Mark the task T-5 about CVE-2024-3094 as resolved". */
const VULNERABILITY_OTHER_FAMILY_RE = /\b(?:t|inc|req|prj|doc|opex|opx|cpx|bl)-\d+\b|\b(?:tache|taches|task|tasks|ticket|tickets|demande|demandes|request|requests|incident|incidents|projet|projets|project|projects)\b/;

/** A handle verb names the rows right after itself, a determiner aside: "Traite toutes les failles de TEC-3". */
const VULNERABILITY_HANDLE_OBJECT_RE = /^\S+\s+(?:(?:(?:toutes|tous)\s+(?:les|ces|mes|nos|vos)|les|la|le|une?|des|du|de|ces|cette|cet|ce|mes|nos|vos|leurs?|the|a|an|all(?:\s+the)?|these|those|this|that|every|each|my|our|your)\s+|[ld]['’]\s*)?(?:cve-\d{4}-\d{4,}|faille|failles|vulnerabilite|vulnerabilites|vulnerability|vulnerabilities)\b/;

/** A handle verb on a report or a list is a read: "Traite les failles de TEC-3 dans un rapport". */
const VULNERABILITY_REPORT_WORD_RE = /\b(?:rapport|rapports|report|reports|csv|liste|listes|list|lists|tableau|tableaux|table|tables|export|exports|question|questions|resume|resumes|summary|summaries)\b/;

/**
 * A vulnerability state write: an imperative at the head, a CVE id or a vulnerability word, and a
 * state word unless the verb names the change ("Marque CVE-2024-1234 comme corrigée sur
 * PostgreSQL 14", "Traite toutes les failles critiques de TEC-3"). A question, the alert setting
 * ("Désactive les alertes de failles de TEC-3") and a phrase about a task, a request, an incident
 * or a project are not. A handle verb names the rows right after itself and no report.
 */
function hasVulnerabilityStateWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null || (!VULNERABILITY_STATE_VERBS.has(first) && !VULNERABILITY_HANDLE_VERBS.has(first))) return false;
  if (/\b(?:alertes?|alerts?)\b/.test(text)) return false;
  if (VULNERABILITY_OTHER_FAMILY_RE.test(text)) return false;
  const namesVulnerability = /\bCVE-\d{4}-\d{4,}\b/i.test(rawText)
    || /\b(?:faille|failles|vulnerabilite|vulnerabilites|vulnerability|vulnerabilities|cve|cves)\b/.test(text);
  if (!namesVulnerability) return false;
  if (VULNERABILITY_HANDLE_VERBS.has(first)) {
    const head = text.trim().replace(DIRECTIVE_PREFIX_RE, '');
    return VULNERABILITY_HANDLE_OBJECT_RE.test(head) && !VULNERABILITY_REPORT_WORD_RE.test(text);
  }
  return VULNERABILITY_STATE_WORD_RE.test(text);
}

const BUDGET_LINE_BULK_VERBS = new Set([
  'passe', 'passez', 'passer', 'mets', 'mettez', 'mettre', 'change', 'changez', 'changer', 'remplace', 'remplacez', 'remplacer',
  'affecte', 'affectez', 'affecter', 'rattache', 'rattachez', 'rattacher', 'bascule', 'basculez', 'basculer', 'modifie', 'modifiez', 'modifier',
  'deplace', 'deplacez', 'deplacer', 'déplace', 'déplacez', 'déplacer', 'vide', 'videz', 'vider',
  'set', 'move', 'assign', 'replace', 'switch', 'put', 'update', 'clear',
]);
/**
 * A rendering asked of the rows, never a change of them: a list, a table, a report, a view. "Make a
 * list of the applications by criticality" is a read.
 */
const BULK_EDIT_RENDERING_RE = /\b(?:lists?|listes?|tables?|tableaux?|tableau|reports?|rapports?|views?|vues?)\b/;

/** The verbs of an alignment on linked values, and the linked values named (the text has no accents). */
const LINKED_ALIGN_VERBS = new Set(['aligne', 'alignez', 'aligner', 'réaligne', 'réalignez', 'realigne', 'realignez', 'align', 'realign', 'richte', 'alinea', 'alinee', 'alinear', 'realinea']);
const LINKED_VALUES_RE = /\b(?:valeurs? liees?|linked values?|verknupfte(?:n)? werte(?:n)?|valores? vinculados?)\b/;

/** A field the change in bulk of budget lines writes (`bulk_update_budget_lines`). */
const BUDGET_LINE_BULK_FIELD_RE = /\b(?:centres? de couts?|cost cent(?:er|re)s?|comptes?|accounts?|societes? payeuses?|paying compan(?:y|ies)|fournisseurs?|suppliers?|responsables?|owners?|run|build|dimensions?|axes? analytiques?)\b/;

/**
 * A change of one field on several budget lines: an imperative verb at the head, plural lines and
 * a field of the list's "Change the selection": "Passe les lignes du fournisseur X sur le centre de
 * coûts Y", "Move the OPEX lines of Acme to cost center IT-01". A question stays a read.
 * The alignment of lines on their linked values too (`align_budget_lines_linked_values`): "Aligne
 * BL-3 et BL-4 sur leurs valeurs liées", "Align the lines of Acme on their linked values".
 */
function hasBudgetLineBulkEditWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first != null && LINKED_ALIGN_VERBS.has(first)) return LINKED_VALUES_RE.test(text);
  // German puts the infinitive last: "Verknüpfte Werte der Zeilen von Acme ausrichten".
  if (/\bausrichten\s*(?:[.!]\s*)?$/.test(text) && LINKED_VALUES_RE.test(text)) return true;
  if (first == null || !BUDGET_LINE_BULK_VERBS.has(first)) return false;
  if (!/\b(?:lignes|lines)\b/.test(text) || BULK_EDIT_RENDERING_RE.test(text)) return false;
  if (VULNERABILITY_OTHER_FAMILY_RE.test(text.replace(/\b(?:bl|opx|cpx|opex)-\d+\b/g, ''))) return false;
  return BUDGET_LINE_BULK_FIELD_RE.test(text);
}

const APPLICATION_BULK_VERBS = new Set([...BUDGET_LINE_BULK_VERBS, 'make', 'mark', 'marque', 'marquez', 'marquer']);
/** A field the change in bulk of applications writes (`bulk_update_applications`). */
const APPLICATION_BULK_FIELD_RE = /\b(?:criticites?|criticality|cycles? de vie|lifecycles?|responsables?|owners?|retirees?|retired|production|decommissioned)\b/;

/**
 * A change of one field on several applications: an imperative verb at the head, plural
 * applications (or several APP references) and a field of the list's "Change the selection":
 * "Passe les applications de X en criticité haute", "Make Y the IT owner of the retired
 * applications". A question stays a read.
 */
function hasApplicationBulkEditWrite(rawText: string, text: string): boolean {
  if (isTechnologyQuestion(rawText)) return false;
  const first = directiveFirstWord(rawText);
  if (first == null || !APPLICATION_BULK_VERBS.has(first)) return false;
  const several = /\b(?:applications|apps)\b/.test(text) || (text.match(/\bapp-\d+\b/g) ?? []).length > 1;
  if (!several || /\b(?:lignes|lines)\b/.test(text) || BULK_EDIT_RENDERING_RE.test(text)) return false;
  return APPLICATION_BULK_FIELD_RE.test(text);
}

/** Undoing the last mutation is a write, never a read: "Undo that", "Annule l'aperçu". */
const UNDO_REQUEST_RE = /\bundo\b|\bannule (?:ce que|ceci|cela|la derniere|le dernier|la precedent|la precedente|les dernieres|l['’]apercu)\b|\bcancel (?:my |the )?(?:last|previous) (?:preview|change|modification|action)\b/;

/**
 * A lifecycle write on an incident: an imperative verb at the head (after a salutation or a polite
 * turn) naming an incident, an INC reference or a confidentiality change. A read word later does
 * not cancel the imperative; without one, a state word alone stays a read: "Show closed incidents",
 * "Les incidents clos de APP-3", "INC-3 a-t-il été rouvert ?".
 */
function hasIncidentLifecycleWrite(
  text: string,
  hasIncidentReference: boolean,
  hasIncidentConfidentialityIntent: boolean,
): boolean {
  const namesIncident = hasIncidentReference || /\bincidents?\b/.test(text)
    || hasIncidentConfidentialityIntent;
  if (!namesIncident) return false;
  const directiveVerb = directiveHeadVerb(text);
  if (directiveVerb) {
    return INCIDENT_LIFECYCLE_VERBS_WITH_STATE.has(directiveVerb)
      ? INCIDENT_STATE_WORD_RE.test(text) || hasIncidentConfidentialityIntent
      : true;
  }
  if (INCIDENT_READ_EXPLANATION_RE.test(text)) return false;
  return INCIDENT_STATE_DIRECTIVE_RE.test(text);
}

/** The profiles of the classifier, for the checks that go through each of them. */
export function listAiContextProfiles(): AiContextProfile[] {
  return Object.values(PROFILES);
}

/** A question on what to update, at its head, then what makes it one on the vulnerabilities or their order. */
const UPDATES_TO_MAKE_RE = /^(?:(?:et|and|alors|so)\s+)?(?:(?:que|qu'est-ce|quoi|quels?|quelles?)\b.*\b(?:mettre a (?:jour|niveau)|mises? a (?:jour|niveau)|patcher)|(?:what|which)\b.*\b(?:updates?|upgrades?|patch(?:es)?)|(?:was|welche)\b.*\b(?:aktualisier(?:en|t)|updates?|patchen)|(?:¿\s*|^\s+)?(?:que|cuales)\b.*\b(?:actualizar|actualizaciones|parchear))\b/;
const UPDATES_ORDER_RE = /\b(?:premier|priorit\w*|urgen\w*|abord|failles?|vulnerabilit\w*|first|flaws?|zuerst|dringend\w*|schwachstellen?|primero|vulnerabilidad\w*)\b/;

function classifyAiContextProfile(userMessage: string): ClassifiedContextProfile {
  const raw = String(userMessage || '');
  const text = normalizeText(raw);
  const referencedTypes = extractReferencedEntityTypes(raw);
  const hasUnknownReference = hasEntityReference(raw) && referencedTypes.size === 0;
  // The request and project stay unchanged when a person tries a scenario on the roadmap.
  const whatIf = /\b(simul(?:e|er|erait|ation|ate|ating|ieren|a|ar|acion)|what if|was ware wenn)\b/.test(text)
    || wordsInOrder(/\b(?:teste?|essaye|prueba|probar|ausprobieren)\b/, /\b(?:echeance|deadline|fecha limite|frist)\b/).test(text);
  const settingsTrial = /\b(et si|si on|what if|wenn|y si)\b/.test(text)
    && /\b(projets? (?:en parallele|a la fois)|charge metier|business effort|pauses?|simultaneous projects?)\b/.test(text);
  const roadmapTrial = settingsTrial || (whatIf && /\b(roadmap|feuille de route|hoja de ruta|(?:req|prj)-\d+|echeance|deadline|rang|rank|projects? at a time|projets? (?:simultanes?|a la fois)|sans pause)\b/.test(text));

  // The same trial can be sent for approval in one turn, even without the word "roadmap".
  const asksApproval = /\b(valid(?:e|er|ate|ar|a)|approuv(?:e|er)|approve|bestatige|freigeben|aprueba)\b/.test(text)
    || /\b(?:prepare|propose|demande|puis) (?:sa|la|une) validation\b/.test(text);
  const roadmapApproval = asksApproval && (roadmapTrial || text.includes('#simulation=')
    || /\b(feuille de route|roadmap|hoja de ruta|simulation du planning)\b/.test(text));
  if (roadmapApproval && !/\b(comment|how|como|wie|sans (?:la )?valider|without (?:approval|validating))\b/.test(text)) {
    return { profile: buildProfile('write_business', 'write', 'roadmap approval', ['get_roadmap', 'validate_roadmap']), explicitIntent: true };
  }

  // "Web" may be the name of the team whose planned work the person asks about.
  const searchText = /\b(feuille de route|roadmap|hoja de ruta|charge|workload|auslastung|carga|libere|available|disponible)\b/.test(text)
    ? text.replace(/\b(?:(?:equipe|team|equipo)[ -]+web|web[ -]+team)\b/g, 'team') : text;
  // The latest *roadmap* version is the last one validated in this workspace.
  const roadmapVersion = /\b(?:version de la feuille de route|roadmap version|version of (?:the )?roadmap)\b/.test(text);
  const needsWeb = containsAny(searchText, [
    // Not the bare word "forecast": it names a budget column; a weather forecast matches below.
    /\b(web|internet|online|google|site web|actualite|eol|end of life|weather|meteo)\b/,
    ...(roadmapVersion ? [] : [wordsInOrder(/\b(?:latest|current|derniere)\b/, /\b(?:version|release)\b/)]),
    wordsInOrder(/\b(?:demain|today|tomorrow)\b/, /\b(?:meteo|weather|forecast)\b/),
  ]);

  if (roadmapTrial) {
    // A masked project or request stays unavailable. No second lookup through the record directory.
    return { profile: buildProfile('read_query', 'read', 'roadmap simulation', ['get_roadmap']), explicitIntent: true };
  }

  // "What should we update first?" asks what to update, it does not ask for a change of a record.
  if (!hasEntityReference(raw) && UPDATES_TO_MAKE_RE.test(text) && UPDATES_ORDER_RE.test(text)) {
    return { profile: withWebCapability(PROFILES.read_query, needsWeb), explicitIntent: true };
  }

  // A review is a read, not the "passe" write: "Passe en revue les technologies en fin de vie".
  if (/\b(?:passe|passer|pass|go through)\s+(?:en\s+)?revue\b/.test(text)) {
    return { profile: withWebCapability(PROFILES.read_query, needsWeb), explicitIntent: true };
  }
  // A reading turn on a general write verb is a read, as a review: "Mets en évidence les lignes…",
  // "Change de vue…", "Update me on…", unless a later clause writes.
  if (isReadingTurn(raw, text)) {
    return { profile: withWebCapability(PROFILES.read_query, needsWeb), explicitIntent: true };
  }
  // "Qui a changé … ?" asks who changed a value, not for a change.
  if (isQuestion(raw, text)
    && /^(?:qui a|who has|who changed|who modified|qui a modifie)\b[\s\S]{0,60}\b(?:change|modifie|updated?|edited?)\b/.test(text)) {
    return { profile: withWebCapability(PROFILES.read_query, needsWeb), explicitIntent: true };
  }
  // A column on a list, or a new sort, reshapes the answer. "Web links" here is the column,
  // so the word "web" stays a data read.
  if (isAnswerShapeRequest(text)) {
    return { profile: PROFILES.read_query, explicitIntent: true };
  }

  if (isMinimalDirectRequest(raw)) {
    return { profile: PROFILES.minimal, explicitIntent: true };
  }

  if (isReadOnlyChangeInquiry(raw, text)) {
    if (containsAny(text, [/\b(document|documents|doc|docs|knowledge|article|page|library|folder)\b/])) {
      return { profile: withWebCapability(PROFILES.knowledge, needsWeb), explicitIntent: true };
    }
    if (hasEntityReference(raw) || containsAny(text, [/\b(?:ce qui|quoi|what|which)\b/])) {
      return { profile: withWebCapability(PROFILES.entity_inspection, needsWeb), explicitIntent: true };
    }
    return { profile: withWebCapability(PROFILES.read_query, needsWeb), explicitIntent: true };
  }

  if (isAdvisoryFeatureImprovementQuestion(raw, text)) {
    return { profile: withWebCapability(PROFILES.read_query, needsWeb), explicitIntent: true };
  }

  // Undoing the last mutation is a write of its own: "Undo that", "Annule l'aperçu".
  if (UNDO_REQUEST_RE.test(text)) {
    return { profile: withWebCapability(PROFILES.write_general, needsWeb), explicitIntent: true };
  }

  // A spreadsheet import: "Importe ce fichier", "Import these servers", "Importiere die Datei",
  // "Importa el archivo". A ticket import is a task write below ("Importe le ticket GLPI 4512"),
  // and "how do I import" a question.
  const importRequest = asksToImport(raw, text);
  const isTicketImport = importRequest && TICKET_IMPORT_RE.test(text);
  if (importRequest && !isTicketImport) {
    return { profile: withWebCapability(PROFILES.write_general, needsWeb), explicitIntent: true };
  }

  const hasIncidentReference = referencedTypes.has('incidents');
  // A confidentiality phrase names an incident change even when the person leaves the reference
  // implicit ("plus confidentiel", "lève la confidentialité").
  const hasIncidentConfidentialityIntent = containsAny(text, [
    /\bplus confidentiel(?:le|les|s)?\b/,
    /\bmoins confidentiel(?:le|les|s)?\b/,
    wordsInOrder(/\b(?:leve|levee|lever|lift|lifted)\b/, /\b(?:confidentialite|confidentiality)\b/),
  ]);
  const hasIncidentIntent = hasIncidentReference || /\bincidents?\b/.test(text)
    || hasIncidentConfidentialityIntent;
  const question = isQuestion(raw, text);
  const writeText = stripReflexivePast(text);
  // The people and web-link writes are decided on the raw text, before a document word or the
  // `docs` path of a link address sends them to another family.
  const hasTechnologyPeopleIntent = hasTechnologyPeopleWrite(raw, text);
  const hasTechnologyWebLinkIntent = hasTechnologyWebLinkWrite(raw, text);
  // A polite or wish turn before the verb still carries the request: "Peux-tu passer T-4 ?".
  const hasPoliteRequest = /^(?:(?:bonjour|bonsoir|salut|hello|hi|hey)[\s,!.]+)*(?:je veux|je voudrais|il faut|tu peux|peux[- ]tu|pouvez[- ]vous|i want to|i would like to|can you|could you|would you|please|merci de|stp|svp)\b/.test(text);
  const hasTaskReference = hasReferenceInGroup(referencedTypes, TASK_ENTITY_TYPES);
  // The names of a task, tested before the incident intent: "une tâche pour suivre l'incident".
  const hasTaskNameIntent = containsAny(text, [
    /\b(task|tasks|ticket|tickets|tache|taches|todo|to-do|assignee|echeance|due date)\b/,
  ]);
  const mentionsDocument = !hasTechnologyWebLinkIntent && containsAny(text, [
    /\b(document|documents|doc|docs|knowledge|article|page|library|folder|markdown)\b/,
  ]);
  // A read verb keeps the journal and the notes a read: "Montre le journal de INC-3".
  const asksToReadIncident = containsAny(text, [
    /\b(montre|montrer|affiche|afficher|show|list|liste|quel|quelle|quels|quelles|what|which)\b/,
  ]);
  // "note", "journal" and "log" are a write on an incident unless the person asks a question.
  const hasIncidentNoteIntent = hasIncidentIntent && !question && !asksToReadIncident
    && containsAny(text, [/\b(note|notes|journal|log|logs)\b/]);
  // An incident state or a confidentiality change is a write when an imperative verb opens the
  // phrase; a state word alone stays a read: "Show closed incidents", "Les incidents clos de
  // APP-3", "INC-3 a-t-il été rouvert ?".
  const hasIncidentLifecycleIntent = hasIncidentIntent
    && hasIncidentLifecycleWrite(text, hasIncidentReference, hasIncidentConfidentialityIntent);
  // A task status write opens with its verb: "Clos T-4, c'est terminé" writes even though the
  // sentence also says "est"; "T-4 est en cours" has no verb and reads.
  const directiveVerb = directiveHeadVerb(text);
  const namesTask = hasTaskReference || /\b(?:tasks|taches)\b/.test(text);
  const hasTaskStatusIntent = namesTask && directiveVerb != null && TASK_STATUS_VERBS.has(directiveVerb);
  // A proposal still carries the task write: "Voulez-vous que je passe T-4 en cours ?".
  const hasTaskProposalIntent = hasTaskReference
    && containsAny(writeText, [/\b(passe|passer|mets|mettre|marque|marquer)\b/]);
  // A status verb on a project reference is the project status change: "Passe PRJ-3 en cours",
  // "Annule le projet PRJ-3". "Passe" alone is not a write: "INC-3 clos hier, que s'est-il passé".
  const hasProjectStatusIntent = !hasIncidentReference && (!question || hasPoliteRequest) && !asksToReadIncident
    && hasReferenceInGroup(referencedTypes, new Set<AiQueryEntityType>(['projects']))
    && containsAny(writeText, [/\b(passe|passer|mets|mettre|marque|marquer|annule|annuler|cancel)\b/]);
  // Adding one record to another is a relation write: "Ajoute AST-12 à APP-3".
  const hasAddLinkIntent = referencedTypes.size >= 2 && !hasIncidentIntent && !hasTaskNameIntent
    && !mentionsDocument && containsAny(text, [/\b(?:ajoute|ajouter|add)\b/]);
  // Publishing a document is a document write: "Publie le document DOC-4", "Publie DOC-4".
  // The imperative or the infinitive only: "Liste les documents publiés" stays a read.
  const hasDocumentPublishIntent = (mentionsDocument || referencedTypes.has('documents'))
    && (containsAny(text, [/\bpublier\b/, /\bpublish\b/])
      || /^(?:(?:bonjour|bonsoir|salut|hello|hi|hey|please|merci de|stp|svp)[\s,!.]+)*publie\b/.test(text));
  // Making a document public is a document write: "Rends le document DOC-4 public".
  const hasDocumentPublicationIntent = mentionsDocument && containsAny(text, [
    /\b(?:rends|rendre|make)\b[\s\S]{0,40}\b(?:public|publique|publics|publiques)\b/,
  ]);
  // A technology link or a version written in the imperative ("Désinstalle nginx de AST-13",
  // "Declare Redis on AST-12") or stated with "now" ("CheeseTrack now uses Java 21"). The
  // imperative is read on the raw text, so "installé" stays a read.
  const hasTechnologyWrite = hasTechnologyWriteIntent(raw, text);
  const hasTechnologyChange = hasTechnologyChangeStatement(raw, text);
  const hasTaskFieldStateWriteIntent = hasTaskFieldStateWrite(raw, text);
  const hasUserAdministrationIntent = hasUserAdministrationWrite(raw, text);
  // A person's access or roles: no tool, a write profile for the refusal. A record reference, a
  // technology owner or a task keeps its own profile.
  const hasAccessAdministrationIntent = referencedTypes.size === 0 && !hasTechnologyPeopleIntent && !hasTaskNameIntent
    && !mentionsDocument && hasAccessAdministrationWrite(raw, text);
  const hasVulnerabilityStateIntent = hasVulnerabilityStateWrite(raw, text);
  const hasBudgetLineBulkEditIntent = hasBudgetLineBulkEditWrite(raw, text);
  // A project's or a request's costs, by a verb on a share or an entered cost of a PRJ or REQ
  // reference: "Fixe la part de BL-12 sur PRJ-5 à 30 %", "Ajoute un coût saisi Formation à PRJ-5".
  const hasRecordCostWriteIntent = (!question || hasPoliteRequest)
    && hasReferenceInGroup(referencedTypes, new Set<AiQueryEntityType>(['projects', 'requests']))
    && containsAny(text, [/\b(?:charge|jours finances|funded effort|effort|part|parts|share|shares|cout saisi|couts saisis|entered cost|entered costs|cost item)\b/])
    && containsAny(writeText, [/\b(?:ajuste|ajuster|adjust|fixe|fixer|set|mets|mettre|passe|passer|ajoute|ajouter|add|change|changer|modifie|modifier)\b/]);
  const hasApplicationBulkEditIntent = hasApplicationBulkEditWrite(raw, text);
  // Status changes the general verb list misses: "marque … comme" retired, "annule" on a contract
  // or a budget line. A technology declaration ("indique que … a … installé") and "make … the main
  // contact" are relation writes. Cancelling a request is none of these.
  const hasApplicationRetirement = hasApplicationRetirementWrite(raw, text, referencedTypes);
  const hasContractCancellationIntent = hasContractCancellation(raw, text);
  const hasBudgetLineCancellationIntent = hasBudgetLineCancellation(raw, text, referencedTypes);
  const hasInstalledDeclaration = declaresTechnologyInstalled(raw, text);
  const hasMainContactRelation = hasMainContactRelationWrite(raw, text);
  const hasEndOfSupportActionIntent = hasEndOfSupportActionWrite(raw, text);
  const hasSoftwareWrite = hasSoftwareTypeWrite(raw, text) || hasTrackedSoftwareWrite(raw, text);
  const isWrite = hasSoftwareWrite || hasTechnologyPeopleIntent || hasTechnologyWebLinkIntent || hasTaskFieldStateWriteIntent
    || hasUserAdministrationIntent || hasAccessAdministrationIntent || hasVulnerabilityStateIntent || hasBudgetLineBulkEditIntent
    || hasApplicationBulkEditIntent || hasRecordCostWriteIntent
    || hasApplicationRetirement || hasContractCancellationIntent || hasBudgetLineCancellationIntent
    || hasInstalledDeclaration || hasMainContactRelation || hasEndOfSupportActionIntent || isTicketImport
    || containsAny(writeText, [
    // "Set up :" names the subject of the question that follows. "Set" and "Set up Redis" still write.
    /\b(create|creer|cree|add|ajoute|ajouter|change|changer|update|mets? a jour|mettre a jour|modifie|modifier|delete|supprime|(?:re)?assign(?:e|er|es|ez|ed|ing|s)?|link|lier|lie|lies|relie|relier|unlink|delier|delie|delies|delier|detache|detaches|detacher|retire|retires|retirer|enleve|enleves|enlever|associe|associes|rattache|rattaches|convert|convertir|passe|passer|publish|publier|mark|set(?!\s+up\s*:))\b/,
    wordsInOrder(/\b(?:add|ajoute|ajouter)\b/, /\b(?:comment|commentaire)\b/),
    // A status or lifecycle word with an incident reference is an incident change: "clos INC-7",
    // "Résous INC-3", "Rouvre INC-3", "Annule INC-3", "Lève la confidentialité de INC-3".
    // The lifecycle function already decided the write; the reference or the incident word makes
    // it true here ("Close INC-3", "INC-3 doit être rouvert").
    ...(hasIncidentLifecycleIntent ? [/\b(?:inc-\d+|incidents?)\b/] : []),
    ...(hasIncidentNoteIntent ? [/\b(note|notes|journal|log|logs)\b/] : []),
    ...(hasTaskStatusIntent ? [/\b(clos|closed|ferme|fermer|rouvre|rouvrir|reopen|passe|passer|mets|mettre|marque|marquer|mark|close|annule|annuler|cancel|set|move|done|termine|terminee|pending|in progress|en cours|attente|waiting)\b/] : []),
    ...(hasTaskProposalIntent ? [/\b(passe|passer|mets|mettre|marque|marquer)\b/] : []),
    ...(hasProjectStatusIntent ? [/\b(passe|passer|mets|mettre|marque|marquer|annule|annuler|cancel)\b/] : []),
    // A confidentiality change without an INC reference is still a write: "Lève la
    // confidentialité", "plus confidentiel". A question about it stays a read.
    ...(hasIncidentConfidentialityIntent && (!question || hasPoliteRequest)
      ? [/\b(?:plus confidentiel(?:le|les|s)?|moins confidentiel(?:le|les|s)?|leve|levee|lever|lift|lifted)\b/]
      : []),
    ...(hasDocumentPublishIntent ? [/\b(?:publie|publier|publish)\b/] : []),
    ...(hasDocumentPublicationIntent ? [/\b(?:public|publique|publics|publiques)\b/] : []),
    ...(hasTechnologyWrite || hasTechnologyChange
      ? [/\b(?:installe|installer|install|declare|declarer|desinstalle|uninstall|remove|detach|replace|remplace|renomme|renommer|rename|enregistre|upgrade|mets|mettez|mettre|utilise|uses|runs|tourne|maintenant|now|finit|finira|termine|terminera|ends?|marque|marquez|marquer|mark|adopte|adopter|adopt|efface|effacer|erase|clear|desactive|desactiver|disable|active|activate|activer|enable|exclus|exclure|exclude|indique|indiquer|indicate|turn|reactive|reactivate|stop|remets|remettez|remettre)\b/]
      : []),
    ...(createsIncident(text, raw) ? [/\bincident\b/] : []),
  ]);

  if (isWrite) {
    // The French unlink verbs only name a link with an INC reference or the word incident:
    // "Retire le responsable de la tâche T-4" is a task field write.
    const isRelationWrite = hasInstalledDeclaration || hasMainContactRelation || containsAny(text, [
      /\b(relation|relationship|link|linked|lier|lie|lies|relier|relie|associer|associe|associes|rattacher|rattache|connect|connecter|unlink|installe|installer|install|declare|declarer|declares)\b/,
      ...(hasIncidentIntent
        ? [/\b(delie|delies|delier|detache|detaches|detacher|retire|retires|retirer|enleve|enleves|enlever)\b/]
        : []),
      ...(hasAddLinkIntent ? [/\b(?:ajoute|ajouter|add)\b/] : []),
    ]);
    const hasDocumentIntent = mentionsDocument;
    const hasTaskIntent = containsAny(text, [
      /\b(task|tasks|ticket|tickets|tache|taches|todo|to-do|assignee|echeance|due date|priority|priorite|commentaire|comment)\b/,
      /\b(en cours|in progress|done|termine|terminee|clos|closed|pending|a faire|to do)\b/,
    ]);

    // A plan that starts an incident and then links it stays a business write:
    // "Crée l'incident puis lie-le à AST-12 et APP-3".
    if (hasIncidentIntent && !hasTaskNameIntent && createsIncidentRecord(text)) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    // An adoption and the vulnerability alerts of a technology are business writes without a
    // reference or a link verb: "Adopte Redis depuis le catalogue KANAP", "Turn alerts back on".
    if (hasTechnologyWrite && containsAny(text, [/\b(?:adopte|adopter|adopt)\b/])) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    if (!question && containsAny(text, [/\b(?:alertes? de failles?|vulnerability alerts?)\b/])) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    // The type of a software, and the software an application is.
    if (hasSoftwareWrite) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    // The state of vulnerability rows: "Traite toutes les failles critiques de TEC-3".
    if (hasVulnerabilityStateIntent) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    // An item and a deadline of the End of support report, before "échéance" reads as a task's.
    if (hasEndOfSupportActionIntent) {
      return { profile: withWebCapability(PROFILES.write_relation, needsWeb), explicitIntent: true };
    }
    // One field on many budget lines: "Passe les lignes du fournisseur X sur le centre de coûts Y".
    if (hasBudgetLineBulkEditIntent) {
      return { profile: withWebCapability(PROFILES.write_financial, needsWeb), explicitIntent: true };
    }
    // A share or an entered cost of a project or a request: the financial write.
    if (hasRecordCostWriteIntent) {
      return { profile: withWebCapability(PROFILES.write_financial, needsWeb), explicitIntent: true };
    }
    // One field on many applications: "Passe les applications de X en criticité haute".
    if (hasApplicationBulkEditIntent) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    // A person's access or roles, before the budget word of a role name ("le rôle Budget Member")
    // sends it to the financial write: the general write profile, which refuses it in words.
    if (hasAccessAdministrationIntent) {
      return { profile: withWebCapability(PROFILES.write_general, needsWeb), explicitIntent: true };
    }
    // A link verb with an incident reference is the incident links tool: "lie APP-2 à INC-3".
    if (hasIncidentReference && isRelationWrite) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    if (isRelationWrite) {
      return { profile: withWebCapability(PROFILES.write_relation, needsWeb), explicitIntent: true };
    }
    if (containsAny(text, [/\b(document|doc|knowledge|article|page|library|folder|markdown)\b/])) {
      return { profile: withWebCapability(PROFILES.write_document, needsWeb), explicitIntent: true };
    }
    // A task on an incident uses create_task, which the task profile carries.
    if (hasTaskNameIntent) {
      return { profile: withWebCapability(PROFILES.write_task, needsWeb), explicitIntent: true };
    }
    if (hasReferenceInGroup(referencedTypes, TASK_ENTITY_TYPES)) {
      return { profile: withWebCapability(PROFILES.write_task, needsWeb), explicitIntent: true };
    }
    if (hasReferenceInGroup(referencedTypes, DOCUMENT_ENTITY_TYPES)) {
      return { profile: withWebCapability(PROFILES.write_document, needsWeb), explicitIntent: true };
    }
    // Cancelling a contract or a budget line changes the record status (update_business_record),
    // not the financial plan. A task reference above keeps "Annule T-4" on the task profile.
    if (hasContractCancellationIntent || hasBudgetLineCancellationIntent) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    if (hasReferenceInGroup(referencedTypes, FINANCIAL_ENTITY_TYPES)) {
      return { profile: withWebCapability(PROFILES.write_financial, needsWeb), explicitIntent: true };
    }
    if (!hasTechnologyPeopleIntent && hasReferenceInGroup(referencedTypes, MASTER_DATA_ENTITY_TYPES)) {
      return { profile: withWebCapability(PROFILES.write_master_data, needsWeb), explicitIntent: true };
    }
    if (hasReferenceInGroup(referencedTypes, BUSINESS_ENTITY_TYPES)) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    if (hasUnknownReference) {
      return { profile: withWebCapability(PROFILES.write_general, needsWeb), explicitIntent: true };
    }
    if (hasDocumentIntent) {
      return { profile: withWebCapability(PROFILES.write_document, needsWeb), explicitIntent: true };
    }
    if (hasIncidentIntent) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    if (hasTaskIntent) {
      return { profile: withWebCapability(PROFILES.write_task, needsWeb), explicitIntent: true };
    }
    if (containsAny(text, [/\b(budget|opex|capex|spend|expense|financial|finance|forecast|plan)\b/])) {
      return { profile: withWebCapability(PROFILES.write_financial, needsWeb), explicitIntent: true };
    }
    // A user account is not a master data record: "Active le compte de Julie Bernard" must not
    // offer the master data write tool, which cannot change a user.
    if (hasUserAdministrationIntent) {
      return { profile: withWebCapability(PROFILES.write_general, needsWeb), explicitIntent: true };
    }
    if (!hasTechnologyPeopleIntent && containsAny(text, [/\b(company|companies|supplier|suppliers|fournisseur|fournisseurs|contact|contacts|department|departement|service|location|site|account|compte|master data|referentiel|referential)\b/])) {
      return { profile: withWebCapability(PROFILES.write_master_data, needsWeb), explicitIntent: true };
    }
    if (containsAny(text, [/\b(application|applications|asset|assets|actif|actifs|server|servers|serveur|serveurs|project|projects|projet|projets|request|requests|demande|demandes|contract|contracts|contrat|contrats|interface|connection|location|incident|incidents|technologie|technologies|technology|utilitaires?|utility|utilities|logiciels?|software|version)\b/])) {
      return { profile: withWebCapability(PROFILES.write_business, needsWeb), explicitIntent: true };
    }
    return { profile: withWebCapability(PROFILES.write_general, needsWeb), explicitIntent: true };
  }

  if (needsWeb) {
    return { profile: PROFILES.web, explicitIntent: true };
  }

  if (roadmapVersion) return { profile: PROFILES.read_query, explicitIntent: true };

  // A plural family is a list query even when it names a record: "Les incidents clos de APP-3",
  // "Liste les tâches en cours du projet PRJ-3".
  const mentionsIncidentList = /\bincidents\b/.test(text);
  const mentionsTaskList = /\b(?:tasks|taches)\b/.test(text);
  if ((mentionsIncidentList || mentionsTaskList) && !mentionsDocument) {
    return { profile: PROFILES.read_query, explicitIntent: true };
  }

  // The public page of one incident is the record, not a knowledge document.
  if (hasIncidentReference && asksToReadIncident) {
    return { profile: PROFILES.entity_inspection, explicitIntent: true };
  }

  if (containsAny(text, [
    /\b(document|documents|doc|docs|knowledge|knowledge base|article|articles|page|pages|backup|backups)\b/,
    wordsInOrder(/\b(?:find|search|cherche|chercher|trouve|trouver)\b/, /\b(?:doc|document|knowledge|backup)\b/),
  ])) {
    return { profile: PROFILES.knowledge, explicitIntent: true };
  }

  // A count on a cost center code is a read query: the inspection profile below has no
  // aggregate_entities. A bare code and a business reference stay on the inspection branch.
  if (isCostCenterCodeCount(raw, text)) {
    return { profile: PROFILES.read_query, explicitIntent: true };
  }

  if (hasEntityReference(raw) || containsAny(text, [
    /\b(summarize|resume|resumer|detail|details|context|contexte|commentaires?|comments?|history|historique)\b/,
  ])) {
    return { profile: PROFILES.entity_inspection, explicitIntent: true };
  }

  if (containsAny(text, [
    /\b(how many|combien|count|nombre|list|liste|show|montre|affiche|find|search|cherche|filter|filtre|status|statut|overdue|retard|due|echeance|priority|priorite|by status|par statut)\b/,
    /\b(tasks?|taches?|projects?|projets?|requests?|demandes?|applications?|assets?|contracts?|suppliers?|users?|people|documents?)\b/,
  ])) {
    return { profile: PROFILES.read_query, explicitIntent: true };
  }

  // Generic fallback: keep broad read capability so Plaid can discover unfamiliar but
  // data-oriented questions without loading write/web instructions by default.
  return { profile: PROFILES.read_query, explicitIntent: false };
}

function isAssistantContinuationPrompt(content: string): boolean {
  const text = normalizeText(content);
  return content.includes('?') || containsAny(text, [
    wordsInOrder(/\b(?:quel|quelle|quels|quelles|what|which)\b/, /\b(?:contenu|content|valeur|value|statut|status|commentaire|comment|texte|text|champ|field)\b/),
    /\b(souhaitez|souhaites|voulez|veux|want|would you like|which one|lequel|laquelle)\b/,
    /\b(precise|precisez|indiquer|indiquez|provide|specify|confirm|confirmez|choisir|choose)\b/,
    /\b(preview|previews|plan de mutation|mutation plan|approuver|approve|rejeter|reject|rejet|approbation|approval)\b/,
  ]);
}

function isWriteTargetCorrectionPrompt(content: string): boolean {
  const text = normalizeText(content);
  return containsAny(text, [
    /\b(exclu|exclus|exclure|exclude|excluded|retire|retirer|enleve|enlever|skip|ignore|ignored|relance|relancer)\b/,
    wordsInOrder(/\b(?:ne veux|ne veut|don't want|do not want|dont want)\b/, /\b(?:tache|taches|task|tasks|cible|cibles|target|targets)\b/),
    wordsInOrder(/\b(?:deja|already)\b/, /\b(?:ferme|fermee|fermees|termine|terminee|terminees|done|completed|closed|cancelled|canceled)\b/),
    wordsInOrder(/\b(?:seulement|uniquement|only|que|qu['’][a-z]+)\b/, /\b(?:actif|active|actives|ouvert|ouverte|open|pending|in progress|en cours)\b/),
    wordsInOrder(/\b(?:encore|still)\b/, /\b(?:actif|active|actives|ouvert|ouverte|open|pending|in progress|en cours)\b/),
  ]);
}

function shouldInheritPreviousWriteProfile(
  latest: ClassifiedContextProfile,
  previous: ClassifiedContextProfile,
  latestUserMessage: string,
  assistantMessage: string,
): boolean {
  if (previous.profile.promptMode !== 'write') {
    return false;
  }
  const isContinuationPrompt = isAssistantContinuationPrompt(assistantMessage);
  const isTargetCorrectionPrompt = isWriteTargetCorrectionPrompt(latestUserMessage);
  if (!isContinuationPrompt && !isTargetCorrectionPrompt) {
    return false;
  }
  if (latest.explicitIntent && latest.profile.promptMode !== 'minimal' && !isTargetCorrectionPrompt) {
    return false;
  }
  return latestUserMessage.trim().length > 0;
}

// An assistant message that ends on a question or an offer ("Dites-moi si vous voulez que je le fasse").
function isAssistantQuestionOrOffer(content: string): boolean {
  return isAssistantContinuationPrompt(content) || containsAny(normalizeText(content), [
    /\b(je peux|puis-je|dites-moi|i can|shall i|should i|let me know|ich kann|soll ich|sagen sie|puedo|digame|quiere|desea)\b/,
  ]);
}

// A short answer to that question or offer: an acceptance ("oui", "go ahead", "ja", "sí"), a name, a
// choice or a number. Thanks and greetings are not answers; a question is a request of its own.
function isShortReply(rawText: string, latest: ClassifiedContextProfile): boolean {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.includes('?') || isSocialMessage(trimmed)) return false;
  if (latest.profile.promptMode === 'minimal') return true;
  return !latest.explicitIntent && trimmed.length <= 60 && trimmed.split(/\s+/).length <= 4;
}

function lastPart(text: string, separator: RegExp): string {
  const parts = text.split(separator).map((part) => part.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

// The profile of what the assistant proposed, read from its last paragraph as if the user had
// written it. A write counts only when the closing sentence itself proposes it: a write word
// elsewhere in the paragraph usually describes the data ("qui peut modifier le budget").
function profileOfAssistantOffer(content: string): AiContextProfile | null {
  const paragraph = lastPart(content, /\n\s*\n/);
  const offer = classifyAiContextProfile(paragraph);
  if (!offer.explicitIntent || offer.profile.promptMode === 'minimal') return null;
  if (offer.profile.promptMode !== 'write') return offer.profile;
  const closing = classifyAiContextProfile(lastPart(paragraph, /(?<=[.!?…])\s+/));
  return closing.profile.promptMode === 'write' ? closing.profile : null;
}

// A short reply to an assistant question or offer takes the profile of that offer, else the one
// of the request it answers (other than a write: that one has its own rule above), else read.
function profileForShortReply(
  latest: ClassifiedContextProfile,
  previous: ClassifiedContextProfile,
  latestUserMessage: string,
  assistantMessage: string,
): AiContextProfile | null {
  if (!isShortReply(latestUserMessage, latest) || !isAssistantQuestionOrOffer(assistantMessage)) {
    return null;
  }
  const inherited = profileOfAssistantOffer(assistantMessage)
    ?? (previous.profile.promptMode !== 'minimal' && previous.profile.promptMode !== 'write'
      ? previous.profile
      : PROFILES.read_query);
  return { ...inherited, reason: `${inherited.reason}; reply to the assistant's question or offer` };
}

export function selectAiContextProfile(userMessage: string): AiContextProfile {
  return classifyAiContextProfile(userMessage).profile;
}

export function selectAiContextProfileForTurn(messages: AiContextProfileTurnMessage[]): AiContextProfile {
  const latestUserIndex = [...messages].reverse().findIndex((message) => message.role === 'user');
  if (latestUserIndex < 0) {
    return PROFILES.read_query;
  }

  const latestIndex = messages.length - 1 - latestUserIndex;
  const latestUserMessage = messages[latestIndex];
  const latest = classifyAiContextProfile(latestUserMessage.content);

  let previousUserIndex = -1;
  for (let index = latestIndex - 1; index >= 0; index--) {
    if (messages[index].role === 'user') {
      previousUserIndex = index;
      break;
    }
  }

  if (previousUserIndex >= 0) {
    let assistantBetween: AiContextProfileTurnMessage | null = null;
    for (let index = latestIndex - 1; index > previousUserIndex; index--) {
      if (messages[index].role === 'assistant' && messages[index].content.trim()) {
        assistantBetween = messages[index];
        break;
      }
    }

    if (assistantBetween) {
      const previous = classifyAiContextProfile(messages[previousUserIndex].content);
      if (shouldInheritPreviousWriteProfile(latest, previous, latestUserMessage.content, assistantBetween.content)) {
        return {
          ...previous.profile,
          reason: `${previous.profile.reason}; continuation of previous write request`,
        };
      }
      const replyProfile = profileForShortReply(latest, previous, latestUserMessage.content, assistantBetween.content);
      if (replyProfile) return replyProfile;
    }
  }

  return latest.profile;
}

export function filterProviderToolsForProfile<TTool extends Pick<AiProviderToolDef, 'name'>>(
  tools: TTool[],
  profile: AiContextProfile,
): TTool[] {
  return toolsForProfile(tools, profile);
}

export function filterToolListForProfile<TTool extends Pick<AiToolListItemDto, 'name'>>(
  tools: TTool[],
  profile: AiContextProfile,
): TTool[] {
  return toolsForProfile(tools, profile);
}

/** The tools whose presence changes from one turn to the next: sent last, so that the others keep their place. */
const OCCASIONAL_TOOLS: readonly string[] = ['undo_preview', 'web_search'];

/**
 * The tools of a turn, in the registry's order whatever the profile. The definitions open the request:
 * the providers reuse them from their cache only when they are the same, in the same order. The prompt's
 * list names them in the profile's order (`rankToolsForProfile`).
 */
function toolsForProfile<TTool extends { name: string }>(
  tools: TTool[],
  profile: AiContextProfile,
): TTool[] {
  if (profile.promptMode === 'minimal') {
    return [];
  }

  const exposeWebSearch = profile.toolNames.includes('web_search') || profile.includeWebGuidelines;
  // The web profile offers its own tools alone: web search, and where a setting is set.
  const offered = tools.filter((tool) => (profile.promptMode === 'web'
    ? (profile.toolNames as string[]).includes(tool.name)
    : tool.name !== 'web_search' || exposeWebSearch));
  return [
    ...offered.filter((tool) => !OCCASIONAL_TOOLS.includes(tool.name)),
    ...offered.filter((tool) => OCCASIONAL_TOOLS.includes(tool.name)),
  ];
}

/** The same tools, the profile's own first: the ones most useful for the request. */
export function rankToolsForProfile<TTool extends { name: string }>(tools: TTool[], profile: AiContextProfile): TTool[] {
  const rank = new Map<string, number>(profile.toolNames.map((name, index) => [name, index]));
  const rankOf = (tool: TTool) => rank.get(tool.name) ?? Number.MAX_SAFE_INTEGER;
  return [...tools].sort((left, right) => rankOf(left) - rankOf(right));
}

/** Legacy paths keep their numbering; the neutral path resolves the stored nature. */
export function budgetLineRefFromUrl(url: string): string | null {
  const match = url.match(/^\/ops\/(budget|opex|capex)\/([^/?#]+)/i);
  if (!match || match[2] === 'new') return null;
  let ref: string;
  try { ref = decodeURIComponent(match[2]).replace(/^(bl|opx|cpx)-/i, (prefix) => prefix.toUpperCase()); }
  catch { return null; }
  return /^\d+$/.test(ref) && match[1] !== 'budget'
    ? `${match[1] === 'capex' ? 'CPX' : 'OPX'}-${ref}` : ref;
}
