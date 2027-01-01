import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { TenantRequest } from '../common/decorators/tenant.decorator';
import { hasLevel } from '../common/relations/relations-access';
import { moduleRightRequired } from '../auth/module-right-required';
import { DataAccessReservedException, dataAccessModeOf } from '../data-access/reserved-operations';
import { hasHiddenIncidents, incidentViewerFromContext, type IncidentViewer } from '../incidents/incident-visibility';
import { recordHistoryEntry, type RecordHistoryRecord } from './record-history.inventory';
import {
  FAMILY_KEYS,
  FAMILY_MODULES,
  loadReferences,
  recordIsVisible,
  type FamilyCodeCheckKey,
  type FamilyKey,
  type ReferenceReader,
} from './record-history/families';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { HISTORY_FIELDS } from './record-history/fields';
import type { HistoryFieldRule, HistoryFields } from './record-history/field-rules';
import { auditPageQuery, type AuditCursor } from './record-history/query';
import { loadPageContext } from './record-history/page-context';
import {
  isHistoryEntry,
  presentItem,
  type AuditRow,
  type RecordHistoryActor,
  type RecordHistoryActorKind,
  type RecordHistoryChange,
  type RecordHistoryHiddenReference,
  type RecordHistoryItem,
  type RecordHistoryPage,
  type RecordHistoryReference,
  type RecordHistorySubject,
} from './record-history/presenters';
import { isUuid } from './record-history/values';
import { contractClosedLabels, contractsRecord } from './record-history/records/contracts';

/**
 * The history of one record, as its page shows it (lot 1B, extended by lot 2).
 *
 * `GET /records/:table/:id/history` loads the record first, in the request's transaction
 * (`ctx.manager`: tenant context and the person's data access), then reads the audit rows by its id.
 * `audit_log` has only its tenant policy, so this order is what keeps a person from reading the
 * history of a record they cannot open: the record check runs the visibility rule of the entry's
 * reference family (`familyVisibilitySql`), the same rule `loadReferences` applies to every
 * reference it resolves, so a record outside the person's access (or missing) is not found.
 *
 * The service is generic: a record family is declared in `record-history/records/<table>.ts` (its
 * table, module, family, audit labels and children) and aggregated by `record-history.inventory.ts`.
 * The reference families live in `record-history/families.ts`; the presentation of a child kind in
 * `record-history/presenters.ts`. A new family that only adds a record entry needs no change here.
 *
 * Large pages cost a bounded number of statements: the audit page, the authors, the versions, one
 * query per reference family present in the page, and the dimensions it names. No query loops over
 * the rows.
 */

export type RecordHistoryContext = Pick<
  TenantRequest,
  'tenantId' | 'userId' | 'isAdmin' | 'permissions' | 'manager'
>;

export type RecordHistoryListOptions = { cursor?: string | null; limit?: unknown };

export {
  FAMILY_KEYS,
  FAMILY_MODULES,
  HISTORY_FIELDS,
  loadReferences,
  recordIsVisible,
};
export type {
  FamilyKey,
  HistoryFieldRule,
  HistoryFields,
  RecordHistoryActor,
  RecordHistoryActorKind,
  RecordHistoryChange,
  RecordHistoryHiddenReference,
  RecordHistoryItem,
  RecordHistoryPage,
  RecordHistoryReference,
  RecordHistorySubject,
  ReferenceReader,
};

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export function parseLimit(value: unknown): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseInt(value, 10) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.floor(parsed), MAX_LIMIT);
}

type Cursor = AuditCursor;

const TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/;

/**
 * A complete ISO timestamp: a date, a time to the second and an offset (as `created_at::text`
 * writes it). `Date.parse` alone accepts "1", which PostgreSQL then refuses with a 500.
 */
function isCompleteTimestamp(value: string): boolean {
  const match = TIMESTAMP_RE.exec(value.trim());
  if (!match) return false;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
    && !Number.isNaN(Date.parse(value));
}

export function decodeCursor(cursor: unknown): Cursor | null {
  const text = typeof cursor === 'string' ? cursor.trim() : '';
  if (!text) return null;
  try {
    const parsed = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as Cursor;
    if (parsed && typeof parsed.at === 'string' && isCompleteTimestamp(parsed.at) && isUuid(parsed.id)) {
      return { at: parsed.at.trim(), id: parsed.id };
    }
  } catch {
    // falls through to the 400
  }
  throw new BadRequestException('Invalid cursor.');
}

export function encodeCursor(row: Pick<AuditRow, 'id' | 'created_at_text'>): string {
  return Buffer.from(JSON.stringify({ at: row.created_at_text, id: row.id }), 'utf8').toString('base64url');
}

/**
 * The page of audit rows, read by `record-history/query.ts`: the record's labels and its `record`
 * child reads on `(tenant_id, record_id, created_at)`, the other children on
 * `(tenant_id, parent_table, parent_id, created_at DESC)`, the tasks moved to another record through
 * both, and one branch per payload key on the family's partial index. Every branch is bounded by the cursor; `UNION` drops a row two branches
 * both find; the outer sort and cut return `limit + 1` rows, which tells whether another page
 * exists without reading one.
 */
async function readAuditPage(
  manager: EntityManager,
  tenantId: string,
  entry: RecordHistoryRecord,
  id: string,
  cursor: Cursor | null,
  fetch: number,
  closedLabels: readonly string[],
  viewer: IncidentViewer,
): Promise<AuditRow[]> {
  // As the audit log does: without an incident hidden from this person, the rule is left out.
  const restricted = await hasHiddenIncidents(manager, viewer, tenantId);
  const query = auditPageQuery(entry, tenantId, id, cursor, fetch, closedLabels, restricted ? viewer : null);
  return manager.query(query.sql, query.params);
}

/** Whether the record's row names the person in its `ownRecord` column, in the person's tenant. */
async function isOwnRecord(manager: EntityManager, ctx: RecordHistoryContext, entry: RecordHistoryRecord, id: string): Promise<boolean> {
  const column = entry.ownRecord?.column;
  if (!column || !ctx.userId) return false;
  // The table and the column come from the inventory, never from the request.
  const rows: Array<{ found: number }> = await manager.query(
    `SELECT 1 AS found FROM ${entry.table} WHERE tenant_id = $1 AND id = $2::uuid AND ${column} = $3::uuid LIMIT 1`,
    [ctx.tenantId, id, ctx.userId],
  );
  return rows.length > 0;
}

@Injectable()
export class RecordHistoryService {
  /**
   * `knowledge` reads the families whose screen right is not SQL (a document's library ACL and its
   * incident review). It is optional so a history of another record can be built without it, as
   * the framework's specs do; a document reference then stays hidden and a document history is
   * not found. The route and this service live in `record-history.module.ts`, which imports both
   * modules: importing KnowledgeModule from AuditModule would close a module cycle
   * (`AuditModule → KnowledgeModule → NotificationsModule → AuditModule`).
   */
  constructor(@Optional() private readonly knowledge?: KnowledgeService) {}

  /** The reader of one request: its transaction, tenant and person, and the code checks it can run. */
  private referenceReader(ctx: RecordHistoryContext, manager: EntityManager): ReferenceReader {
    const knowledge = this.knowledge;
    const checks = knowledge
      ? {
        // The code checks capture the request transaction: a record read for one person, in the
        // tenant it names, never a second connection or another person's rights.
        knowledge_document: (ids: readonly string[]) =>
          knowledge.readableDocumentIds(manager, ctx.tenantId, ctx.userId, ids),
        knowledge_folder: (ids: readonly string[]) =>
          knowledge.readableFolderIds(manager, ctx.tenantId, ctx.userId, ids),
        knowledge_library: (ids: readonly string[]) =>
          knowledge.readableLibraryIds(manager, ctx.tenantId, ctx.userId, ids),
      } satisfies Partial<Record<FamilyCodeCheckKey, (ids: readonly string[]) => Promise<ReadonlySet<string>>>>
      : undefined;
    return {
      manager,
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      isAdmin: ctx.isAdmin === true,
      viewer: incidentViewerFromContext(ctx),
      checks,
    };
  }

  /**
   * The history of one record, newest first. The record is read first under `ctx.manager` (the
   * tenant and the person's access); a table outside the inventory or an id that is not a uuid is a
   * 404, a module the person does not read a 403 (unless the record is their own and the entry
   * declares `ownRecord`), a history reserved to people with access to all
   * data a 403 `DATA_ACCESS_LIMITED` for a limited person, a missing or out-of-access record a 404.
   */
  async list(
    ctx: RecordHistoryContext,
    table: string,
    id: string,
    options: RecordHistoryListOptions = {},
  ): Promise<RecordHistoryPage> {
    const entry = recordHistoryEntry(String(table ?? ''));
    if (!entry) throw new NotFoundException('Record not found');
    if (!isUuid(id)) throw new NotFoundException('Record not found');
    const refused = () => moduleRightRequired(entry.module, entry.level, `You cannot read this record's history.`);
    // Without the record's module, only the person's own record, with a right that opens their own
    // page (`ownRecord`): another person's record is refused, whether it exists or not.
    const ownOnly = !hasLevel(ctx, entry.module, entry.level);
    if (ownOnly && !entry.ownRecord?.anyOf.some((requirement) => hasLevel(ctx, requirement.resource, requirement.level))) {
      throw refused();
    }
    const manager = ctx.manager;
    if (!manager) throw new Error('RecordHistoryService.list needs the request transaction (ctx.manager).');
    if (ownOnly && !(await isOwnRecord(manager, ctx, entry, id.toLowerCase()))) throw refused();
    // A history reserved to people with access to all data (a person, a role): refused to a limited
    // person before the record or a single audit row is read, as the record's own page is.
    if (entry.unscopedOnly && (await dataAccessModeOf({ manager, userId: ctx.userId })) === 'limited') {
      throw new DataAccessReservedException();
    }

    // One spelling of the id for every read: a payload key is compared as text, so an upper-case
    // URL id must not miss the lower-case uuid a writer stored there.
    const recordId = id.toLowerCase();

    // The record is read first, under the person's access and the entry family's own screen rule:
    // a hidden or missing record is not found (404), never served with a partial history.
    const reader = this.referenceReader(ctx, manager);
    if (!(await recordIsVisible(reader, entry.family, recordId))) throw new NotFoundException('Record not found');

    const limit = parseLimit(options.limit);
    const cursor = decodeCursor(options.cursor);
    // A contract read through one of its lines: its documents stay closed, as on its page. A child
    // closed by a right (`childRights`) stays closed to whoever lacks it.
    const closedLabels = [
      ...(entry.table === contractsRecord.table ? await contractClosedLabels(manager, ctx.tenantId, recordId) : []),
      ...rightClosedChildLabels(ctx, entry),
    ];
    if (entry.childRights?.interface_connection_links && !closedLabels.includes('interface_connection_links')
        && await resolveBusinessContributorScopeForUser(reader, 'infrastructure', 'reader')) {
      closedLabels.push('interface_connection_links');
    }
    const rows = await readAuditPage(manager, ctx.tenantId, entry, recordId, cursor, limit + 1, closedLabels, incidentViewerFromContext(ctx));
    const page = rows.slice(0, limit);
    const pageContext = await loadPageContext(ctx, entry, recordId, page, reader, { costLinkNames: true });
    const operationOf = new Map(page.map((row) => [row.id, row.source_ref ?? null]));
    const scoped = new Set<string>();
    const items = page.map((row) => presentItem(row, entry, pageContext))
      // A write the reader cannot see as a change is not an entry: an update that presents nothing
      // (an import marker, a copied method that did not move) stays out. A creation and a deletion
      // always stay, even when their title is all there is.
      .filter(isHistoryEntry)
      // The reach of an operation is said once, on its first entry of the page.
      .map((item) => {
        const operation = operationOf.get(item.id);
        if (!item.scope || !operation) return item;
        if (!scoped.has(operation)) {
          scoped.add(operation);
          return item;
        }
        const rest = { ...item };
        delete rest.scope;
        return rest;
      });
    return {
      items,
      // The cursor stays the last audit row of the page: a page may hold fewer entries than rows,
      // and the next one starts after the row it was cut at.
      nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]) : null,
    };
  }
}

/** The child labels of `entry` closed by a right the reader lacks (`childRights`). */
export function rightClosedChildLabels(ctx: Pick<RecordHistoryContext, 'isAdmin' | 'permissions'>, entry: RecordHistoryRecord): string[] {
  return Object.entries(entry.childRights ?? {})
    .filter(([, right]) => !hasLevel(ctx, right.resource, right.level))
    .map(([label]) => label);
}
