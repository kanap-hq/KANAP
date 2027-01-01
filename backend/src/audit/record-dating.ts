import type { EntityManager } from 'typeorm';
import { UPDATED_AT_TABLES } from '../common/updated-at.inventory';
import { touchUpdatedAtMany } from '../common/updated-at-trigger';
import { isAuditUuid, leftTaskRecord } from './audit-parent-rules';
import { RECORD_HISTORY, recordHistoryEntry, type RecordHistoryRecord } from './record-history.inventory';
import { isHistoryEntry, presentItem, type AuditRow, type PageContext } from './record-history/presenters';
import { RIGHT_CLOSED_AUDIT_LABELS } from './right-closed-labels';

/**
 * The modification date follows the history (`doc/architecture.md`, "Modification Dates"): an
 * audit row that a record's history shows dates that record, in the transaction that writes the
 * row. Every writer of `audit_log` calls `dateHistoryRecords` with its rows: `writeAuditLog`,
 * `writeAuditLogs`, and the writers in SQL (`accounts/consolidation.ts`, the budget file load).
 *
 * Which records: those whose history page reads the row, exactly as `record-history/query.ts`
 * reads it, from the same inventory (`record-history.inventory.ts`):
 * - the record's own labels and its child labels declared `record`: the record named in `record_id`;
 * - the other child labels: the parent the row names (`parent_table` / `parent_id`);
 * - a child label declared `{ payloadKey }`: the record named by that key of the payload (`after`,
 *   else `before`);
 * - a task moved to another record: the record it left too, named before the write.
 * `__tests__/updated-at.history.integration.spec.ts` compares this with the page query, label by
 * label. Only the tables of `common/updated-at.inventory.ts` are dated.
 *
 * Which rows: those the page shows as an entry (`isHistoryEntry`, the page's own filter): an update
 * that presents no change (a record saved unchanged, a set written back as it was) dates nothing.
 * The presentation runs with no names resolved, as for a reader of every module: a hidden name is
 * a change, never an unchanged value.
 *
 * Without useless writes: a record's own creation (the row was just born) and deletion (it is gone)
 * are skipped; the statement only touches a row whose date is not already the transaction's `now()`
 * (the trigger or an earlier row of the same transaction dated it); one statement per table.
 *
 * Without waiting (`touchUpdatedAtMany`): the rows are locked `FOR NO KEY UPDATE SKIP LOCKED`, in
 * id order (the lock is taken above the sort). A record another transaction holds at that instant
 * is not dated by this one: the dating never adds a wait or a deadlock to the gesture. A record
 * held without being changed (a lock before a write, a budget operation holding its lines) keeps
 * its date while its history gains the entry: an accepted gap.
 *
 * A task moved between a confidential incident and another record does not date that other record
 * (`confidentialMoves`).
 *
 * Under data-scoped access the statement runs with the writer's rights: a record the person may
 * only read (a line linked from an application) is not touched, and nothing fails.
 */

/** One audit row as it is stored (`before_json`, `after_json`), with the parent it names. */
export type AuditedRow = {
  table: string;
  recordId?: string | null;
  action: string;
  before?: unknown;
  after?: unknown;
  parent?: { table: string; id: string } | null;
};

const ZERO_ID = '00000000-0000-0000-0000-000000000000';

function lowerUuid(value: unknown): string | null {
  return isAuditUuid(value) ? value.toLowerCase() : null;
}

function fieldOf(value: unknown, key: string): unknown {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>)[key] : undefined;
}

/** Every uuid of a payload in lower case: a writer may store either case, the page reads one record. */
function lowerUuids(value: unknown): unknown {
  if (isAuditUuid(value)) return value.toLowerCase();
  if (Array.isArray(value)) return value.map(lowerUuids);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, lowerUuids(item)]));
  }
  return value;
}

/**
 * The value as `jsonb` keeps it: dates as text, no undefined, null for nothing; its uuids in lower
 * case, so that an update where only the case of an id changed (the page names the same record on
 * both sides) is no change for the dating.
 */
function stored(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  const text = JSON.stringify(value);
  return text === undefined ? null : lowerUuids(JSON.parse(text));
}

/**
 * The bookkeeping fields of a record: a save moves them whether or not anything changed (the
 * services that date their own row, `ai_settings`, `ai_model_configs`, `platform_ai_config`).
 * Their difference alone is no change.
 */
export const AUDIT_BOOKKEEPING_FIELDS: ReadonlySet<string> = new Set(['updated_at', 'updated_by']);

/** A stored payload as one text: keys sorted at every depth, the bookkeeping fields of the top level left out. */
function comparableText(value: unknown): string {
  const sorted = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sorted);
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      return Object.fromEntries(Object.keys(record).sort().map((key) => [key, sorted(record[key])]));
    }
    return item;
  };
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const kept = Object.fromEntries(
      Object.entries(value as Record<string, unknown>).filter(([key]) => !AUDIT_BOOKKEEPING_FIELDS.has(key)),
    );
    return JSON.stringify(sorted(kept));
  }
  return JSON.stringify(sorted(value));
}

/**
 * Whether a row is an update that changes nothing: both sides present and equal in their stored
 * form (`stored`: dates as text, uuids in lower case), keys in any order, the bookkeeping fields
 * aside. The one definition of "nothing changed" of the audit log: `writeAuditLog` does not write
 * such a row, and the dating skips it before asking the history page. Any other field that differs
 * (even one the history page hides, such as a display order) is a change. A value is compared as
 * stored, never by the type of its column: `12.5` and `"12.5"` differ.
 */
export function unchangedAuditUpdate(row: Pick<AuditedRow, 'action' | 'before' | 'after'>): boolean {
  if (row.action !== 'update') return false;
  const before = stored(row.before);
  const after = stored(row.after);
  if (before === null || after === null) return false;
  return comparableText(before) === comparableText(after);
}

/**
 * The records whose history page reads this row: the branches of `auditPageQuery`, for every
 * record of the inventory, whatever its table. The payload must be the stored one.
 */
export function historyRecordsReading(row: AuditedRow): Array<{ entry: RecordHistoryRecord; id: string }> {
  const found: Array<{ entry: RecordHistoryRecord; id: string }> = [];
  const recordId = lowerUuid(row.recordId);
  const parentId = lowerUuid(row.parent?.id);
  const left = leftTaskRecord(row);
  for (const entry of Object.values(RECORD_HISTORY) as RecordHistoryRecord[]) {
    const ids = new Set<string>();
    const read = Object.prototype.hasOwnProperty.call(entry.childReads ?? {}, row.table) ? entry.childReads![row.table] : undefined;
    if (recordId && (entry.auditLabels.includes(row.table) || read === 'record')) ids.add(recordId);
    if (parentId && row.parent?.table === entry.table && Object.prototype.hasOwnProperty.call(entry.children, row.table)) ids.add(parentId);
    if (left?.table === entry.table && Object.prototype.hasOwnProperty.call(entry.children, row.table)) ids.add(left.id.toLowerCase());
    if (read && read !== 'record') {
      const named = lowerUuid(fieldOf(row.after ?? row.before, read.payloadKey));
      if (named) ids.add(named);
    }
    for (const id of ids) found.push({ entry, id });
  }
  return found;
}

/** Whether the page of `entry` shows the row as an entry, for a reader of every module. */
function shownAsEntry(row: AuditedRow, entry: RecordHistoryRecord, id: string): boolean {
  const auditRow: AuditRow = {
    id: ZERO_ID,
    table_name: row.table,
    record_id: lowerUuid(row.recordId),
    action: row.action,
    before_json: row.before ?? null,
    after_json: row.after ?? null,
    user_id: null,
    source: null,
    created_at: new Date(0),
    created_at_text: new Date(0).toISOString(),
  };
  const ctx: PageContext = {
    entry,
    recordId: id,
    users: new Map(),
    versions: new Map(),
    references: new Map(),
    deleted: new Map(),
    readable: {} as PageContext['readable'],
    dimensions: new Map(),
    categories: new Map(),
    entityLabels: new Map(),
    instances: new Map(),
    criteria: new Map(),
    criterionOptions: new Map(),
  };
  try {
    return isHistoryEntry(presentItem(auditRow, entry, ctx));
  } catch {
    // A payload the presenter cannot read: the page would fail on it too; the record is dated.
    return true;
  }
}

/**
 * Whether the history page of the record `id` of `table` shows this stored row as an entry, the
 * filter `recordsToDate` applies: migrations 1856277000000 (the dates of the records that existed
 * before the dating) and 1856290000000 (the same for applications and assets, lot K2f) judge their
 * update rows with it. A table outside the history inventory has no
 * page to judge by: the row is kept, as a payload the presenter cannot read.
 */
export function historyShowsRow(table: string, row: AuditedRow, id: string): boolean {
  const entry = recordHistoryEntry(table);
  if (!entry) return true;
  return shownAsEntry({ ...row, before: stored(row.before), after: stored(row.after) }, entry, id.toLowerCase());
}

/** The records these rows date, by table (tables and ids sorted). */
export function recordsToDate(rows: readonly AuditedRow[]): Map<string, string[]> {
  const byTable = new Map<string, Set<string>>();
  for (const raw of rows) {
    // An update that changes nothing shows nothing on any page (`unchangedAuditUpdate`).
    if (unchangedAuditUpdate(raw)) continue;
    // A label closed by a right (a daily rate) never dates its record: the date is read by people
    // without that right, and would tell them that the closed value changed.
    if (Object.prototype.hasOwnProperty.call(RIGHT_CLOSED_AUDIT_LABELS, raw.table)) continue;
    const row: AuditedRow = { ...raw, before: stored(raw.before), after: stored(raw.after) };
    for (const { entry, id } of historyRecordsReading(row)) {
      if (!UPDATED_AT_TABLES[entry.table]) continue;
      const own = entry.auditLabels.includes(row.table) && id === lowerUuid(row.recordId);
      if (own && (row.action === 'create' || row.action === 'delete')) continue;
      if (byTable.get(entry.table)?.has(id)) continue;
      if (!shownAsEntry(row, entry, id)) continue;
      const ids = byTable.get(entry.table) ?? new Set<string>();
      ids.add(id);
      byTable.set(entry.table, ids);
    }
  }
  return new Map(Array.from(byTable.keys()).sort().map((table) => [table, Array.from(byTable.get(table)!).sort()]));
}

/**
 * Dates the records whose history shows these rows, with the manager that wrote them (its
 * transaction and tenant): one statement per table. Call it after the rows are written.
 */
export async function dateHistoryRecords(manager: Pick<EntityManager, 'query'>, rows: readonly AuditedRow[]): Promise<void> {
  const silent = await confidentialMoves(manager, rows);
  for (const [table, ids] of recordsToDate(rows.filter((row) => !silent.has(row)))) await touchUpdatedAtMany(manager, table, ids);
  for (const [table, ids] of recordsToDate([...silent])) {
    if (table === 'incidents' || table === 'tasks') await touchUpdatedAtMany(manager, table, ids);
  }
}

/** The incident a task row names, before or after the write. */
function incidentNamed(payload: unknown): string | null {
  return fieldOf(payload, 'related_object_type') === 'incident' ? lowerUuid(fieldOf(payload, 'related_object_id')) : null;
}

/**
 * The moves of a task between a confidential incident and another record. The history of that other
 * record shows them to nobody outside the incident (`auditPageQuery`), and its date is read by
 * everyone: as for a label closed by a right, it does not move. The incident and the task are dated.
 */
async function confidentialMoves(manager: Pick<EntityManager, 'query'>, rows: readonly AuditedRow[]): Promise<Set<AuditedRow>> {
  const moves = new Map<AuditedRow, string[]>();
  for (const row of rows) {
    if (row.table !== 'tasks' || row.action !== 'update') continue;
    const [before, after] = [incidentNamed(row.before), incidentNamed(row.after)];
    if (before !== after) moves.set(row, [before, after].filter((id): id is string => id !== null));
  }
  if (moves.size === 0) return new Set();
  const found: Array<{ id: string }> = await manager.query(
    'SELECT id FROM incidents WHERE tenant_id = app_current_tenant() AND confidential AND id = ANY($1::uuid[])',
    [Array.from(new Set([...moves.values()].flat()))],
  );
  const confidential = new Set(found.map((incident) => incident.id));
  return new Set([...moves].filter(([, ids]) => ids.some((id) => confidential.has(id))).map(([row]) => row));
}
