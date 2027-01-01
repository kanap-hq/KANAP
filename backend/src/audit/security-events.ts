import { isIP } from 'node:net';
import { SetMetadata } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { clientAddress } from '../common/client-address';
import type { EntityManager } from 'typeorm';
import { writeAuditLog, type AuditEntry, type AuditSourceOptions } from './audit.service';
import type { RecordHistoryTable } from './record-history.inventory';

/**
 * Security events in the tenant's audit log (`audit_log`), next to the data changes:
 * - sign-in and session events: `table_name = 'auth'`, one of AUTH_EVENT_ACTIONS, the account in
 *   `record_id` and `user_id` when the request named a known one, a short code in `source_ref`
 *   (AUTH_EVENT_REASONS), and `after_json = { ip, user_agent }`. Nothing else: no password, token,
 *   hash or link, and no e-mail address (an attempt on an unknown address keeps its reason only).
 *   Kept the days of the installation setting `sign_in_event_retention_days`, 365 by default
 *   (cleanup/auth-event-retention.service.ts);
 * - exports: `table_name = 'export'`, `action = 'export'`, the person in `user_id`, and
 *   `after_json = { resource, path, query, ip, user_agent }`, plus `format` (the type of the file
 *   sent, exportFormatOfContentType) when the response has a Content-Type, and `rows` when the
 *   handler reports how many rows it exported (`completeExport`, before a `@Res()` handler
 *   sends) (export-events.interceptor.ts): every route whose path ends with
 *   `/export`, and the other routes that send a file the server produces, marked
 *   `@ExportRoute()`. Never the request body.
 * - imports: one row per load that succeeded (never for a check, a refused file or a failed
 *   request), `table_name = 'import'`, `action = 'import'`, no `record_id`, the person in
 *   `user_id`, and `after_json = { list, filename, rows, inserted, updated, unchanged }` (`list`:
 *   the import, `applications`; `filename`: the file sent; `rows`: the data rows of the file).
 *   Written by `writeImportEvent` alone: for an import of a screen, by ImportEventsInterceptor
 *   (import-events.interceptor.ts) for every route marked `@ImportRoute('<list>')`, with the
 *   source `user`; for an import Plaid runs from a file attached to the chat, on approval of its
 *   card, with `source = 'ai_chat'` and the approved preview in `source_ref`. The records keep the
 *   rows their import writes.
 * - link sends: one row per "Send link" that went out (`POST <object>/:id/share`),
 *   `table_name = 'share'`, `action = 'share'`, the object in `record_id` and named as the parent
 *   (`shareRecordTable`), the person in `user_id`, and `after_json = { recipients, ip, user_agent }`:
 *   how many people the mail really went to, and the address and the browser the send came from
 *   (authEventDetails), as an export and a sign-in event carry them. Never the recipients' addresses
 *   and never the message. Written by ShareEventsInterceptor (share-events.interceptor.ts), the
 *   decorator `ShareRateLimit()` places on all twelve share routes. A send refused (right, limit,
 *   body) writes nothing, and so does a record's own history: `share` is the table of none of them.
 */

export const AUTH_EVENT_TABLE = 'auth';
export const EXPORT_EVENT_TABLE = 'export';
export const EXPORT_EVENT_ACTION = 'export';
export const IMPORT_EVENT_TABLE = 'import';
export const IMPORT_EVENT_ACTION = 'import';
export const SHARE_EVENT_TABLE = 'share';
export const SHARE_EVENT_ACTION = 'share';

/** The user agent is cut to this many characters. */
export const USER_AGENT_MAX_LENGTH = 200;

/** The longest text form of an IP address (an IPv6 address that ends with an IPv4 one). */
export const IP_ADDRESS_MAX_LENGTH = 45;

export const AUTH_EVENT_ACTIONS = [
  'login',
  'login_failed',
  'logout',
  'refresh_denied',
  'password_reset_requested',
  'password_reset_completed',
  /** The person changed their own password while signed in (`POST /auth/change-password`). */
  'password_changed',
  /** A change of one's own password refused on its current password (`bad_password`, `no_password`), or blocked (`too_many_attempts`). */
  'password_change_failed',
  'sso_login',
  'sso_login_failed',
  /**
   * A Microsoft sign-in found an existing account by its address and a confirmation link was made
   * for it (`email_not_sent` when its e-mail could not be sent).
   */
  'sso_link_requested',
  /** The account refused to connect an MCP client (OAuth consent screen, ai/oauth). */
  'mcp_connection_refused',
] as const;
export type AuthEventAction = (typeof AUTH_EVENT_ACTIONS)[number];

/** The codes `source_ref` may hold: why a request was refused, or how a sign-in was made. */
export const AUTH_EVENT_REASONS = [
  /** Wrong password for a known account. */
  'bad_password',
  /** No account with this address in the tenant (the address is not kept). */
  'unknown_user',
  /** The account has no local password (single sign-on account, invitation not accepted yet). */
  'no_password',
  /** The account is disabled. */
  'disabled',
  /** The account's role cannot sign in (Contact, or no role). */
  'not_allowed',
  /** A session, link or hand-off that is unknown, already used, malformed or signed by another key. */
  'invalid_token',
  /** A session past its end. */
  'expired',
  /** A password reset asked for an account the directory manages (no local password). */
  'external_account',
  /** A password reset for a known account whose e-mail could not be sent (the server log says why). */
  'email_not_sent',
  /** Single sign-on: the directory or the tenant does not match the one the workspace is bound to. */
  'tenant_mismatch',
  /** Single sign-on is not set up for the workspace. */
  'sso_not_configured',
  /** Single sign-on: the directory says the account's address is not verified. */
  'email_unverified',
  /** Single sign-on: the sign-in round trip came back without a valid state. */
  'invalid_state',
  /** Single sign-on failed for another reason (the provider's message is not kept). */
  'sso_failed',
  /** A sign-in through the provisioning token exchange. */
  'provisioning',
  /**
   * Password sign-in refused before the password check: too many attempts for the account from this
   * address. A change of one's own password: too many current passwords refused, written once when
   * the block starts.
   */
  'too_many_attempts',
] as const;
export type AuthEventReason = (typeof AUTH_EVENT_REASONS)[number];

const KNOWN_ACTIONS: ReadonlySet<string> = new Set(AUTH_EVENT_ACTIONS);
const KNOWN_REASONS: ReadonlySet<string> = new Set(AUTH_EVENT_REASONS);

export type AuthEvent = {
  action: AuthEventAction;
  /** The account, when the request named a known one. */
  userId?: string | null;
  reason?: AuthEventReason | null;
};

type RequestLike = { ip?: unknown; headers?: Record<string, unknown> } | null | undefined;

/**
 * The client address (common/client-address.ts) when it is a valid IPv4 or IPv6 address of at most
 * IP_ADDRESS_MAX_LENGTH characters (null otherwise), and the user agent, cut to USER_AGENT_MAX_LENGTH.
 */
export function authEventDetails(req: RequestLike): { ip: string | null; user_agent: string | null } {
  const raw = req?.headers?.['user-agent'];
  const agent = typeof raw === 'string' ? raw.trim().slice(0, USER_AGENT_MAX_LENGTH) : '';
  const address = clientAddress(req);
  const ip = address && address.length <= IP_ADDRESS_MAX_LENGTH && isIP(address) !== 0 ? address : null;
  return { ip, user_agent: agent || null };
}

/**
 * The audit row of an authentication event, or null for an action outside AUTH_EVENT_ACTIONS.
 * A reason outside AUTH_EVENT_REASONS is left out.
 */
export function authEventEntry(event: AuthEvent, req: RequestLike): AuditEntry | null {
  if (!KNOWN_ACTIONS.has(event?.action)) return null;
  const userId = typeof event.userId === 'string' && event.userId ? event.userId : null;
  const reason = typeof event.reason === 'string' && KNOWN_REASONS.has(event.reason) ? event.reason : null;
  return {
    table: AUTH_EVENT_TABLE,
    recordId: userId,
    action: event.action,
    before: null,
    after: authEventDetails(req),
    userId,
    source: 'user',
    sourceRef: reason,
  };
}

// ---------------------------------------------------------------------------------------------
// Export routes

function pathList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  return typeof value === 'string' ? [value] : [''];
}

/** `suppliers` + `export` → `/suppliers/export`; `export` + `/` → `/export`. */
export function joinRoutePath(controllerPath: string, handlerPath: string): string {
  const joined = `/${controllerPath}/${handlerPath}`.replace(/\/+/g, '/');
  return joined.length > 1 ? joined.replace(/\/$/, '') : joined;
}

/** The route patterns of a controller method, from Nest's route metadata (the API has no global prefix). */
export function handlerRoutePaths(controller: object, handler: object): string[] {
  const out: string[] = [];
  for (const base of pathList(Reflect.getMetadata(PATH_METADATA, controller))) {
    for (const own of pathList(Reflect.getMetadata(PATH_METADATA, handler))) out.push(joinRoutePath(base, own));
  }
  return out;
}

/** An export route: its path ends with the segment `export` (`/suppliers/export`, `/knowledge/:idOrRef/export`, `/export`). */
export function isExportRoutePath(path: string): boolean {
  return /(^|\/)export$/.test(path);
}

export const EXPORT_ROUTE_METADATA = 'kanap:export-route';

/**
 * Marks a route that sends a file the server produces (a report, a document) although its path
 * does not end with `/export` (`GET /incidents/:id/report`): ExportEventsInterceptor records it
 * like the export routes.
 */
export const ExportRoute = (): MethodDecorator => SetMetadata(EXPORT_ROUTE_METADATA, true);

/**
 * The route pattern an export of this controller method is recorded under: its path ending with
 * `/export`, or its path when the method is marked `@ExportRoute()`. Undefined for other routes.
 */
export function exportRoutePath(controller: object, handler: object): string | undefined {
  const paths = handlerRoutePaths(controller, handler);
  const exportPath = paths.find(isExportRoutePath);
  if (exportPath) return exportPath;
  return Reflect.getMetadata(EXPORT_ROUTE_METADATA, handler) === true ? paths[0] : undefined;
}

/**
 * What a route exports: its segments, parameters and a final `export` left out
 * (`/chart-of-accounts/:id/accounts/export` → `chart-of-accounts/accounts`,
 * `/incidents/:id/report` → `incidents/report`); `document` for the document export route
 * (`POST /export`).
 */
export function exportResource(path: string): string {
  const segments = path.split('/').filter((segment) => segment && !segment.startsWith(':'));
  if (segments[segments.length - 1] === 'export') segments.pop();
  return segments.join('/') || 'document';
}

/** The query of an export row is at most this long once serialised. */
export const EXPORT_QUERY_MAX_LENGTH = 2_000;
/** The format of an export row is at most this long. */
export const EXPORT_FORMAT_MAX_LENGTH = 40;

/**
 * Set by ListContextInterceptor before it merges a saved list context into the query: the query as
 * the client sent it, whose `ctx` names the context.
 */
export const QUERY_AS_SENT = Symbol('kanap.queryAsSent');

type ExportRequest = ({
  path?: unknown;
  user?: { sub?: unknown };
  query?: unknown;
  [QUERY_AS_SENT]?: unknown;
} & NonNullable<RequestLike>) | null | undefined;

const FORMAT_OF_MEDIA_TYPE: Record<string, string> = {
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.oasis.opendocument.text': 'odt',
  'text/markdown': 'markdown',
};

/**
 * The format of an export, from the Content-Type of the response it sent: `csv`, `xlsx`, `pdf`,
 * `zip`, `docx`, `odt` or `markdown`, else the bare media type (no parameters, lower case, at most
 * EXPORT_FORMAT_MAX_LENGTH characters). Undefined when the response has no Content-Type.
 */
export function exportFormatOfContentType(header: unknown): string | undefined {
  const raw = Array.isArray(header) ? header[0] : header;
  if (typeof raw !== 'string') return undefined;
  const mediaType = raw.split(';')[0].trim().toLowerCase();
  if (!mediaType) return undefined;
  return FORMAT_OF_MEDIA_TYPE[mediaType] ?? mediaType.slice(0, EXPORT_FORMAT_MAX_LENGTH);
}

function queryValue(raw: unknown): string | string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (Array.isArray(raw)) return raw.map((item) => (typeof item === 'string' ? item : JSON.stringify(item) ?? String(item)));
  if (typeof raw === 'object') return JSON.stringify(raw);
  return String(raw);
}

function sortedObject(entries: Array<[string, unknown]>): Record<string, unknown> {
  return Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * The query of an export as the client sent it (`ctx` stays the id of the saved list context):
 * keys sorted, values as strings or lists of strings. At most EXPORT_QUERY_MAX_LENGTH characters
 * once serialised: the longest entries are dropped first, and `truncated: true` says so.
 */
export function exportQuery(raw: unknown): Record<string, unknown> {
  const entries: Array<[string, string | string[]]> = [];
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      const kept = queryValue(value);
      if (kept !== undefined) entries.push([key, kept]);
    }
  }
  const whole = sortedObject(entries);
  if (JSON.stringify(whole).length <= EXPORT_QUERY_MAX_LENGTH) return whole;
  const size = ([key, value]: [string, unknown]) => JSON.stringify(key).length + JSON.stringify(value).length;
  // Longest first; on a tie, the later key first, so the result does not depend on the input order.
  const longestFirst = [...entries].sort((a, b) => size(b) - size(a) || (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  const kept = new Map(entries);
  for (const [key] of longestFirst) {
    kept.delete(key);
    kept.delete('truncated');
    const next = sortedObject([...kept.entries(), ['truncated', true]]);
    if (JSON.stringify(next).length <= EXPORT_QUERY_MAX_LENGTH) return next;
  }
  return { truncated: true };
}

/**
 * The audit row of an export, written before its handler runs: the route's resource, the path
 * asked for without its query (500 characters at most), the query (exportQuery), and the client
 * address and user agent (authEventDetails). The format and the row count come after the handler.
 */
export function exportEventEntry(routePath: string, req: ExportRequest): AuditEntry {
  const userId = typeof req?.user?.sub === 'string' && req.user.sub ? req.user.sub : null;
  const path = (typeof req?.path === 'string' && req.path ? req.path : routePath).slice(0, 500);
  return {
    table: EXPORT_EVENT_TABLE,
    recordId: null,
    action: EXPORT_EVENT_ACTION,
    before: null,
    after: {
      resource: exportResource(routePath),
      path,
      query: exportQuery(req?.[QUERY_AS_SENT] ?? req?.query),
      ...authEventDetails(req),
    },
    userId,
    source: 'user',
    sourceRef: null,
  };
}

// ---------------------------------------------------------------------------------------------
// Imports

/** The lists only a screen imports (Plaid's are AI_IMPORT_KEYS, ai/import/ai-import-access.ts). */
export const SCREEN_IMPORT_LISTS = ['users', 'data_access', 'incident_journal', 'interface_files', 'software_inventory'] as const;

/** What an import row counts: the data rows of the file, and the records created, updated and left unchanged. */
export type ImportCounts = { rows: number; inserted: number; updated: number; unchanged: number };

/** Reads the counts of a load from a route's answer; null when the answer is not a load that succeeded. */
export type ImportCountsReader = (result: unknown) => ImportCounts | null;

const count = (value: unknown): number => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0);

/**
 * The counts of an import's answer `{ ok, dryRun, total, inserted, updated, unchanged }`, the
 * answer of the shared import dialog, of the reference lists and of the users (which add
 * `processed`, not read). Null unless `ok` is true and `dryRun` is false: a check, a refused file
 * and an answer that does not say it loaded write no row. Without `total` (the budget file's
 * load), the rows are the records created, updated and unchanged plus the rows left out
 * (`skipped`). A count that is missing or not a whole number reads as 0.
 */
export function importCounts(result: unknown): ImportCounts | null {
  if (!result || typeof result !== 'object') return null;
  const answer = result as Record<string, unknown>;
  if (answer.ok !== true || answer.dryRun !== false) return null;
  const inserted = count(answer.inserted);
  const updated = count(answer.updated);
  const unchanged = count(answer.unchanged);
  const rows = answer.total === undefined ? inserted + updated + unchanged + count(answer.skipped) : count(answer.total);
  return { rows, inserted, updated, unchanged };
}

export const IMPORT_ROUTE_METADATA = 'kanap:import-route';

export type ImportRouteMetadata = { list: string; counts: ImportCountsReader };

/**
 * Marks a route that loads a file into a list of the workspace: ImportEventsInterceptor writes its
 * `import` row under `list` (one of AI_IMPORT_KEYS for an import Plaid also runs, else one of
 * SCREEN_IMPORT_LISTS), with the counts `counts` reads from the route's answer (importCounts by
 * default). The guard spec (security-events.spec.ts) fails for a route whose path names an import
 * and that has neither this decorator nor its place among the routes that load no data.
 */
export const ImportRoute = (list: string, counts: ImportCountsReader = importCounts): MethodDecorator =>
  SetMetadata(IMPORT_ROUTE_METADATA, { list, counts } satisfies ImportRouteMetadata);

/** The list and the counts reader of a route marked `@ImportRoute()`, else undefined. */
export function importRouteOf(handler: object): ImportRouteMetadata | undefined {
  const value = Reflect.getMetadata(IMPORT_ROUTE_METADATA, handler);
  return value && typeof value.list === 'string' && typeof value.counts === 'function' ? value : undefined;
}

/** A path that names an import: a segment `import`, or one that starts with `import-` (`import-journal`). */
export function isImportRoutePath(path: string): boolean {
  return path.split('/').some((segment) => segment === 'import' || segment.startsWith('import-'));
}

export type ImportEvent = {
  list: string;
  filename: string | null;
  counts: ImportCounts;
  userId: string | null;
} & AuditSourceOptions;

/** The audit row of an import (the shape above); the source `user` unless given. */
export function importEventEntry(event: ImportEvent): AuditEntry {
  return {
    table: IMPORT_EVENT_TABLE,
    recordId: null,
    action: IMPORT_EVENT_ACTION,
    before: null,
    after: {
      list: event.list,
      filename: event.filename,
      rows: event.counts.rows,
      inserted: event.counts.inserted,
      updated: event.counts.updated,
      unchanged: event.counts.unchanged,
    },
    userId: event.userId ?? null,
    source: event.source ?? 'user',
    sourceRef: event.sourceRef ?? null,
  };
}

/** Writes the `import` row of a load, on `manager` (the transaction of the load). The one writer of that row. */
export async function writeImportEvent(manager: EntityManager, event: ImportEvent): Promise<void> {
  await writeAuditLog(manager, importEventEntry(event));
}

// ---------------------------------------------------------------------------------------------
// Link sends

/**
 * The record of each share route, by its resource (`shareResource`): the audit table of the object
 * the row names. `spend-items` and `budget-lines` are the two addresses of one record (one table,
 * told apart by `nature`); `knowledge` is a document.
 */
const SHARE_RECORD_TABLES: Readonly<Record<string, RecordHistoryTable>> = {
  applications: 'applications',
  assets: 'assets',
  'budget-lines': 'spend_items',
  connections: 'connections',
  contracts: 'contracts',
  interfaces: 'interfaces',
  knowledge: 'documents',
  locations: 'locations',
  'portfolio/projects': 'portfolio_projects',
  'portfolio/requests': 'portfolio_requests',
  'spend-items': 'spend_items',
  tasks: 'tasks',
};

/** What a share route names: its segments, parameters and a final `share` left out (`/knowledge/:idOrRef/share` → `knowledge`). */
export function shareResource(path: string): string {
  const segments = path.split('/').filter((segment) => segment && !segment.startsWith(':'));
  if (segments[segments.length - 1] === 'share') segments.pop();
  return segments.join('/');
}

/** The audit table of the record a share route names, undefined for one the map does not know. */
export function shareRecordTable(path: string): RecordHistoryTable | undefined {
  return SHARE_RECORD_TABLES[shareResource(path)];
}

export type ShareEvent = {
  /** The record the link went to (`shareRecordTable` of its route). */
  recordTable: RecordHistoryTable;
  recordId: string;
  /** How many people the mail went to: the persons of the workspace who can be sent one, then every address. */
  recipients: number;
  userId: string | null;
};

/**
 * The audit row of a link send (the shape above): who sent, to which record, how many people the
 * mail went to, and the address and the browser the send came from (authEventDetails), as the rows
 * of an export and of a sign-in event carry them. No recipient address and no message. The record is
 * named as the parent as well, so the log's detail shows it by its reference and its name, as it does
 * for a child row.
 */
export function shareEventEntry(event: ShareEvent, req: RequestLike): AuditEntry {
  return {
    table: SHARE_EVENT_TABLE,
    recordId: event.recordId,
    action: SHARE_EVENT_ACTION,
    before: null,
    after: { recipients: event.recipients, ...authEventDetails(req) },
    userId: event.userId,
    source: 'user',
    sourceRef: null,
    parent: { table: event.recordTable, id: event.recordId },
  };
}
