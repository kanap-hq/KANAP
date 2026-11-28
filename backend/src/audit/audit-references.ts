import { RECORD_HISTORY, type RecordHistoryRecord } from './record-history.inventory';
import { historyFields } from './record-history/fields';
import { resolveReferences, type FamilyKey, type ReferenceReader } from './record-history/families';

/**
 * The records an audit entry names, for its detail (`GET /audit-logs/:id`): the record of the
 * entry itself when its table is a record family of the history, and the ids of the fields the
 * history rules declare as references of a family (`historyFields(table)[field].family`). They are
 * read as the record history reads them (`resolveReferences`): one query per family, scoped by
 * `tenant_id`, with the reader's module rights (`readableFamilies`), RLS and data access. A record
 * the reader may not name is left out (the detail says "Identifier"); a deleted one says so.
 * People are named by the web app's own lookup and stay out of here.
 */
export type AuditReferencedRecord =
  | { ref: string | null; name: string | null }
  | { deleted: true };

type AuditEntryPayload = { table_name: string; record_id: string | null; before_json: unknown; after_json: unknown };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidsOf(value: unknown): string[] {
  if (typeof value === 'string') return UUID_PATTERN.test(value) ? [value.toLowerCase()] : [];
  if (Array.isArray(value)) return value.flatMap((item) => (typeof item === 'string' && UUID_PATTERN.test(item) ? [item.toLowerCase()] : []));
  return [];
}

/** The family of the entry's own record: the history entry whose own labels hold the table. */
function ownFamily(table: string): FamilyKey | null {
  for (const entry of Object.values(RECORD_HISTORY) as RecordHistoryRecord[]) {
    if (entry.auditLabels.includes(table)) return entry.family;
  }
  return null;
}

/** The ids of each family the entry names; people (the `user` family) left out. */
export function auditReferenceIds(entry: AuditEntryPayload): Map<FamilyKey, Set<string>> {
  const ids = new Map<FamilyKey, Set<string>>();
  const add = (family: FamilyKey, values: string[]) => {
    if (family === 'user' || values.length === 0) return;
    const set = ids.get(family) ?? new Set<string>();
    for (const value of values) set.add(value);
    ids.set(family, set);
  };
  const own = ownFamily(entry.table_name);
  if (own) add(own, uuidsOf(entry.record_id));
  const rules = historyFields(entry.table_name);
  for (const side of [entry.before_json, entry.after_json]) {
    if (!side || typeof side !== 'object' || Array.isArray(side)) continue;
    for (const [field, value] of Object.entries(side as Record<string, unknown>)) {
      const rule = Object.prototype.hasOwnProperty.call(rules, field) ? rules[field] : undefined;
      if (rule?.family && !rule.hidden) add(rule.family, uuidsOf(value));
    }
  }
  return ids;
}

/** The named records of the entry, by id in lower case; undefined when it names none. */
export async function loadAuditReferences(
  reader: ReferenceReader,
  entry: AuditEntryPayload,
  readable: Record<FamilyKey, boolean>,
): Promise<Record<string, AuditReferencedRecord> | undefined> {
  const ids = auditReferenceIds(entry);
  if (ids.size === 0) return undefined;
  const { rows, deleted } = await resolveReferences(reader, ids, readable);
  const records: Record<string, AuditReferencedRecord> = {};
  for (const [family, wanted] of ids) {
    for (const id of wanted) {
      const row = rows.get(family)?.get(id);
      if (row) records[id] = { ref: row.reference ?? null, name: row.label?.trim() || null };
      else if (deleted.get(family)?.has(id)) records[id] = { deleted: true };
    }
  }
  return records;
}
