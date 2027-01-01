import { isUuid } from './ai-entity-reference.util';

/**
 * The record pages that `page_url` gives: the families whose page does not open by the reference the
 * chat text cites (`APP-8`, `PRJ-12` and the like open their page from the text), and the sites and
 * connections, whose page opens by their reference (`LOC-2`, `CONN-4`) and which keep a `page_url`
 * for the MCP clients (by the reference when the record carries it, `pageAddress`). The path of the
 * page and the right its route asks for (`frontend/src/components/ProtectedRoute.tsx`). Keep in line
 * with `frontend/src/App.tsx`. Companies, departments, contracts, suppliers and contacts open by their
 * reference (COMP-1, DEPT-4, CTR-2, SUP-3, CTCT-2): the chat links their reference.
 */
export const AI_PAGE_ROUTES: Readonly<Record<string, { path: (id: string) => string; resource: string }>> = {
  business_processes: { path: (id) => `/master-data/business-processes/${id}/overview`, resource: 'business_processes' },
  accounts: { path: (id) => `/master-data/accounts/${id}`, resource: 'accounts' },
  analytics_categories: { path: (id) => `/master-data/analytics/${id}`, resource: 'analytics' },
  locations: { path: (id) => `/it/locations/${id}/overview`, resource: 'locations' },
  connections: { path: (id) => `/it/connections/${id}/overview`, resource: 'infrastructure' },
  // The Roles screen has no page per role: a role opens the screen.
  roles: { path: () => '/admin/roles', resource: 'users' },
  // A row of Admin › Data access names a person: it opens the screen.
  data_access: { path: () => '/admin/data-access', resource: 'users' },
  // A chargeback row opens its report: the global one, or the company one (where the company is picked).
  chargeback: { path: () => '/ops/reports/chargeback/global', resource: 'reporting' },
  chargeback_lines: { path: () => '/ops/reports/chargeback/company', resource: 'reporting' },
  cost_centers: { path: (id) => `/master-data/cost-centers/${id}/overview`, resource: 'cost_centers' },
  working_day_calendars: { path: (id) => `/master-data/working-day-calendars/${id}`, resource: 'working_day_profiles' },
  analytics_axes: { path: (id) => `/master-data/analytics/dimensions/${id}`, resource: 'analytics' },
};

/**
 * Frontend deep-link patterns keyed by entity type, by id or by business reference (the pages of the
 * families with a reference open by it). The approved mutation's summary links its target's
 * reference with them (`ai-chat-orchestrator.service.ts`), and an import names each record it updates
 * with its page (`ai-import-runner.service.ts`).
 *
 * Keep this in sync with frontend/src/App.tsx routes and `frontend/src/ai/utils/entityUrls.ts`. A
 * family without a page of its own (a chart of accounts) stays out, so that no dead link is written.
 * A page with several tabs is named with its default one: without it, the reader would get the last
 * tab they used on that type of record.
 */
export const ENTITY_URL_BUILDERS: Record<string, (id: string) => string> = {
  documents: (id) => `/knowledge/${id}`,
  tasks: (id) => `/portfolio/tasks/${id}/overview`,
  projects: (id) => `/portfolio/projects/${id}/summary`,
  requests: (id) => `/portfolio/requests/${id}/summary`,
  applications: (id) => `/it/applications/${id}/overview`,
  assets: (id) => `/it/assets/${id}/overview`,
  technologies: (id) => `/it/technologies/${id}/overview`,
  utilities: (id) => `/it/utilities/${id}`,
  incidents: (id) => `/it/incidents/${id}/overview`,
  connections: (id) => `/it/connections/${id}/overview`,
  interfaces: (id) => `/it/interfaces/${id}/overview`,
  locations: (id) => `/it/locations/${id}/overview`,
  contracts: (id) => `/ops/contracts/${id}/overview`,
  budget_lines: (id) => `/ops/budget/${id}/overview`,
  companies: (id) => `/master-data/companies/${id}/overview`,
  contacts: (id) => `/master-data/contacts/${id}`,
  departments: (id) => `/master-data/departments/${id}/overview`,
  suppliers: (id) => `/master-data/suppliers/${id}/overview`,
  business_processes: (id) => `/master-data/business-processes/${id}/overview`,
  accounts: (id) => `/master-data/accounts/${id}`,
  // A dimension value; the dimensions themselves are at /master-data/analytics/dimensions/:id.
  analytics_categories: (id) => `/master-data/analytics/${id}`,
  // A contributor's page opens by its MEM-n reference (and by its id).
  contributors: (id) => `/portfolio/contributors/${id}/general`,
};

/**
 * The reference prefix by which a family's page opens (`/portfolio/tasks/T-4`, `/it/locations/LOC-2`).
 * Keep in line with `LINKED_REFERENCE_FAMILIES` (`frontend/src/ai/utils/referenceLinks.ts`).
 */
const PAGE_REFERENCE_PREFIXES: Readonly<Record<string, string>> = {
  tasks: 'T',
  projects: 'PRJ',
  requests: 'REQ',
  technologies: 'TEC',
  utilities: 'UTI',
  documents: 'DOC',
  incidents: 'INC',
  applications: 'APP',
  assets: 'AST',
  interfaces: 'INT',
  connections: 'CONN',
  locations: 'LOC',
  budget_lines: 'BL',
  contracts: 'CTR',
  companies: 'COMP',
  contacts: 'CTCT',
  departments: 'DEPT',
  suppliers: 'SUP',
  contributors: 'MEM',
};

/** The segment of a record's page address: its reference when its family's page opens by it, else its id. */
function pageAddress(entityType: string, id: string, ref: unknown): string {
  const prefix = PAGE_REFERENCE_PREFIXES[entityType];
  return prefix && typeof ref === 'string' && new RegExp(`^${prefix}-[1-9]\\d*$`).test(ref) ? ref : id;
}

/**
 * The page of a record (`/portfolio/tasks/T-4`): by its reference when its family's page opens by it,
 * by its id otherwise; null for a family without a page.
 */
export function entityPageUrl(entityType: string, id: string, ref: unknown): string | null {
  const builder = ENTITY_URL_BUILDERS[entityType];
  return builder ? builder(pageAddress(entityType, id, ref)) : null;
}

/**
 * The page of a document a knowledge read gives (`search_knowledge`, `get_document`), whose person reads
 * the documents: without it, an answer that cites both links the document to the manual's site.
 */
export function documentPageUrl(origin: string | null, id: string, ref: string): string | null {
  const path = entityPageUrl('documents', id, ref);
  return path && absolute(origin, path);
}

/** The sentence the read tools give about `page_url` (chat and MCP share the descriptions). */
export const AI_PAGE_URL_NOTE = 'A record whose page does not open by its `ref` (business process, account, analytics value, role, data access row, chargeback row, which opens its report), and a cost center, working-day calendar or analytics dimension, whose `ref` is its code, carries `page_url`, the address of its page, when the user can open that page, as does a site or a connection, whose page opens by its `ref` (LOC-2, CONN-4): an absolute address over MCP when the workspace address is configured on the server, otherwise a path from the workspace address.';

export type AiPageUrlOptions = {
  /** The rights, among `resources`, the user holds at reader level. */
  readableResources: (resources: string[]) => Promise<ReadonlySet<string>>;
  /** The workspace origin for absolute addresses (MCP), or null for paths; asked only when a link is set. */
  origin: () => Promise<string | null>;
};

type LinkableItem = { type?: unknown; id?: unknown; ref?: unknown; page_url?: unknown; metadata?: unknown };

function asItem(value: unknown): LinkableItem | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as LinkableItem : null;
}

/** The records of a read tool's result: list items, the record of a detail or context, its linked records. */
function resultItems(result: unknown): LinkableItem[] {
  const root = asItem(result) as Record<string, unknown> | null;
  if (!root) return [];
  const items: LinkableItem[] = [];
  const push = (value: unknown) => {
    const item = asItem(value);
    if (item) items.push(item);
  };
  if (Array.isArray(root.items)) root.items.forEach(push);
  push(root.entity);
  if (Array.isArray(root.related)) {
    for (const group of root.related) {
      const groupItems = (asItem(group) as Record<string, unknown> | null)?.items;
      if (Array.isArray(groupItems)) groupItems.forEach(push);
    }
  }
  return items;
}

function absolute(origin: string | null, path: string): string {
  return origin && path.startsWith('/') ? `${origin}${path}` : path;
}

/**
 * Sets `page_url` on the records of a read tool's result (`query_entities`, `get_entity_detail`,
 * `get_entity_context`, `search_all`) whose family is in `AI_PAGE_ROUTES`, when the user holds the
 * right of that page; never otherwise. With an `origin` (MCP), the addresses are absolute, the
 * `page_url` of the vulnerabilities included. Changes the result in place and returns it.
 */
export async function withAiPageUrls<T>(result: T, options: AiPageUrlOptions): Promise<T> {
  const items = resultItems(result);
  const linkable = items.filter((item) =>
    typeof item.type === 'string'
    && Object.prototype.hasOwnProperty.call(AI_PAGE_ROUTES, item.type)
    && typeof item.id === 'string'
    && isUuid(item.id));
  const links: Array<{ holder: LinkableItem; path: string }> = [];
  if (linkable.length > 0) {
    const resources = [...new Set(linkable.map((item) => AI_PAGE_ROUTES[item.type as string].resource))];
    const readable = await options.readableResources(resources);
    for (const item of linkable) {
      const route = AI_PAGE_ROUTES[item.type as string];
      // A site's page opens by its reference (`LOC-2`) when the record carries it.
      if (readable.has(route.resource)) links.push({ holder: item, path: route.path(pageAddress(item.type as string, item.id as string, item.ref)) });
    }
  }
  // The links the vulnerabilities already carry (`ai-vulnerabilities.query.ts`), in the item's
  // metadata and in a detail's data: made absolute with the others.
  const withMetadata = items.map((item) => asItem(item.metadata)).filter((value): value is LinkableItem => value !== null);
  const data = asItem((asItem(result) as Record<string, unknown> | null)?.data);
  const carried = (data ? [...withMetadata, data] : withMetadata).filter((holder) => typeof holder.page_url === 'string');
  if (links.length === 0 && carried.length === 0) return result;
  const origin = await options.origin();
  for (const { holder, path } of links) holder.page_url = absolute(origin, path);
  for (const holder of carried) holder.page_url = absolute(origin, holder.page_url as string);
  return result;
}

