import { withDefaultTab } from '../../lib/recordTabs';

/**
 * Frontend mirror of backend ENTITY_URL_BUILDERS (ai-chat-orchestrator.service.ts).
 * Shared knowledge of which entity types are clickable to a workspace page.
 *
 * Keep in sync with both:
 * - backend/src/ai/ai-chat-orchestrator.service.ts (linkifyPreviewSummary)
 * - frontend/src/App.tsx route declarations
 *
 * Sub-entities of master-data without a workspace page (accounts, chart_of_accounts,
 * analytics_categories) are intentionally absent — better return null
 * than render a dead link in the @-mention picker.
 */
const ENTITY_URL_BUILDERS: Record<string, (id: string) => string> = {
  documents: (id) => `/knowledge/${id}`,
  tasks: (id) => `/portfolio/tasks/${id}`,
  projects: (id) => `/portfolio/projects/${id}`,
  requests: (id) => `/portfolio/requests/${id}`,
  applications: (id) => `/it/applications/${id}`,
  assets: (id) => `/it/assets/${id}`,
  technologies: (id) => `/it/technologies/${id}`,
  utilities: (id) => `/it/utilities/${id}`,
  incidents: (id) => `/it/incidents/${id}`,
  connections: (id) => `/it/connections/${id}`,
  interfaces: (id) => `/it/interfaces/${id}`,
  locations: (id) => `/it/locations/${id}`,
  contracts: (id) => `/ops/contracts/${id}`,
  budget_lines: (id) => `/ops/budget/${id}`,
  companies: (id) => `/master-data/companies/${id}`,
  contacts: (id) => `/master-data/contacts/${id}`,
  departments: (id) => `/master-data/departments/${id}`,
  suppliers: (id) => `/master-data/suppliers/${id}`,
  business_processes: (id) => `/master-data/business-processes/${id}`,
  // A CVE id: the vulnerabilities page searched on it, every state and alert setting (the
  // backend links the assistant's vulnerabilities through their `page_url`).
  vulnerabilities: (cveId) => `/it/vulnerabilities?${new URLSearchParams({ q: cveId, state: 'all', alerts: 'all' }).toString()}`,
  // A contributor's page opens by its id and by its MEM-n reference.
  contributors: (id) => `/portfolio/contributors/${id}`,
};

/** The page of a record, without a tab: it opens on the last tab the person used on that type of record. */
export function buildEntityUrl(entityType: string, id: string): string | null {
  const builder = ENTITY_URL_BUILDERS[entityType];
  return builder ? builder(id) : null;
}

/** The page of a record in what the assistant shows: on its default tab, the same for every reader. */
export function buildAssistantEntityUrl(entityType: string, id: string): string | null {
  const url = buildEntityUrl(entityType, id);
  return url && withDefaultTab(url);
}

export function isLinkableEntityType(entityType: string): boolean {
  return entityType in ENTITY_URL_BUILDERS;
}

/**
 * Map between Kadratis type prefixes (case-insensitive) and the canonical entity_type. Matching a
 * prefix narrows the picker's search to that family; a number after it (`@T-5`, `@APP-4`) is sent
 * alone and the search ranks the record with that reference first.
 *
 * Three kinds of prefixes coexist here:
 *   1. References numbered by `item_number`, which the backend's buildRef() writes (`T-5`, `SUP-3`):
 *      T, DOC, PRJ, REQ, INC, TEC, UTI, SUP, COMP, CTCT, DEPT, CTR, and the former budget prefixes OPX and
 *      CPX alone (`BL`, `OPX-n` and `CPX-n` are handled before this table). A number written with a leading zero (`@SUP-013`) is
 *      no reference of SUP, COMP, CTCT, DEPT or CTR and is searched as text.
 *   2. References stored as text on the record: APP, AST, CONN, INT, LOC (`APP-4`, `LOC-2`). The
 *      search index carries their number too.
 *   3. BP, a type token only: business processes have no reference.
 */
const TYPE_PREFIX_TO_ENTITY_TYPE: Record<string, string> = {
  // References numbered by item_number (buildRef)
  T: 'tasks',
  DOC: 'documents',
  PRJ: 'projects',
  REQ: 'requests',
  INC: 'incidents',
  TEC: 'technologies',
  UTI: 'utilities',
  OPX: 'budget_lines',
  CPX: 'budget_lines',
  SUP: 'suppliers',
  COMP: 'companies',
  CTCT: 'contacts',
  DEPT: 'departments',
  CTR: 'contracts',
  MEM: 'contributors',
  // References stored as text on the record
  APP: 'applications',
  AST: 'assets',
  CONN: 'connections',
  INT: 'interfaces',
  LOC: 'locations',
  // No reference: a type token only
  BP: 'business_processes',
};

/** The families whose reference is never written with a leading zero (`backend/src/common/parse-item-number.ts`). */
const PADDED_NUMBER_REFUSED_PREFIXES: ReadonlySet<string> = new Set(['SUP', 'COMP', 'CTCT', 'DEPT', 'CTR']);

/**
 * Parse an @-mention query into an optional narrowed entity_type and the actual
 * search term to send to the backend.
 *
 * Recognised patterns (case-insensitive):
 *   "T"          → { entityType: 'tasks',        searchTerm: '' }     // bare prefix → recent tasks
 *   "T-"         → { entityType: 'tasks',        searchTerm: '' }     // dash alone, same as bare
 *   "BL-12"      → both budget families, searchTerm: 'BL-12'
 *   "CPX-3"      → both budget families, searchTerm: 'CPX-3' (legacy number)
 *   "T-5"        → { entityType: 'tasks',        searchTerm: '5' }    // T-5 + tasks containing "5"
 *   "SUP-013"    → { entityType: 'suppliers',    searchTerm: 'SUP-013' } // a leading zero: no reference, text search
 *   "PRJ"        → { entityType: 'projects',     searchTerm: '' }
 *   "APP"        → { entityType: 'applications', searchTerm: '' }
 *   "DOC-conf"   → { entityType: 'documents',    searchTerm: 'conf' }
 *   "backup"     → { entityType: null,           searchTerm: 'backup' }  // not a prefix → text search
 *   "TASK"       → { entityType: null,           searchTerm: 'TASK' }    // unrecognised prefix → text search
 */
export function parseAtMentionQuery(query: string): { entityType: string | null; entityTypes?: string[]; searchTerm: string } {
  const trimmed = query.trim();
  if (!trimmed) return { entityType: null, searchTerm: '' };
  // Match alphabetic prefix optionally followed by `-<suffix>`.
  const match = trimmed.match(/^([A-Za-z]+)(?:-(.*))?$/);
  if (!match) return { entityType: null, searchTerm: trimmed };
  const prefix = match[1].toUpperCase();
  const suffix = match[2] || '';
  const budgetRef = ['BL', 'OPX', 'CPX'].includes(prefix) && /^\d+$/.test(suffix);
  // `SUP-013` is no reference of the families numbered by the database (an ERP ID is written so):
  // the whole text is searched, which the backend reads as text too.
  const paddedNumber = PADDED_NUMBER_REFUSED_PREFIXES.has(prefix) && /^0\d+$/.test(suffix);
  const searchTerm = budgetRef || paddedNumber ? `${prefix}-${suffix}` : suffix;
  if (prefix === 'BL' || budgetRef) {
    return { entityType: null, entityTypes: ['budget_lines'], searchTerm };
  }
  const entityType = TYPE_PREFIX_TO_ENTITY_TYPE[prefix];
  if (entityType) return { entityType, entityTypes: [entityType], searchTerm };

  // While the user is still typing a known token (`@D`, `@DO`, `@AS`, `@CO`, ...),
  // narrow to matching entity families instead of firing a noisy cross-type text search.
  const matchingEntityTypes = Array.from(new Set(
    Object.entries(TYPE_PREFIX_TO_ENTITY_TYPE)
      .filter(([candidate]) => candidate.startsWith(prefix))
      .map(([, type]) => type),
  ));
  if (matchingEntityTypes.length > 0) {
    return {
      entityType: matchingEntityTypes.length === 1 ? matchingEntityTypes[0] : null,
      entityTypes: matchingEntityTypes,
      searchTerm: match[2] || '',
    };
  }

  return { entityType: null, searchTerm: trimmed };
}
