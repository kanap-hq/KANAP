import type { EntityManager } from 'typeorm';
import type { FamilyKey } from './record-history/families';
import { everyKind, softwareReferenceSql } from '../technologies/software-kind';

/**
 * The links of a budget line to applications and technologies store a bare array of ids, written
 * from either side: the line's side lists applications or technologies, the application's or
 * technology's side lists budget lines. The audit log detail names them, so it reads every id of
 * the entry against both kinds, in one query per kind. A kind whose module the reader does not read
 * (`readableFamilies`) is read by its ids alone and comes back as its kind, as the record history
 * withholds a record: never its reference nor its name.
 */
export type AuditLinkedRecord = { ref: string | null; name: string } | { hidden: true; kind: FamilyKey };

type LinkKind = 'applications' | 'technologies' | 'spend_items';

/** The reference family of each kind, whose module decides whether the reader may name it. */
const KIND_FAMILIES: Record<LinkKind, FamilyKey> = {
  applications: 'application',
  technologies: 'technology',
  spend_items: 'budget_line',
};

/** The audit labels of those links, and the record kinds their ids may name. */
const LINK_TABLES: Record<string, ReadonlyArray<LinkKind>> = {
  application_spend_items: ['applications', 'spend_items'],
  application_capex_items: ['applications', 'spend_items'],
  technology_spend_items: ['technologies', 'spend_items'],
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Each kind's reference and name, scoped by tenant. */
const QUERIES: Record<LinkKind, string> = {
  applications: `SELECT id::text AS id, sequential_id AS ref, name FROM applications
    WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
  technologies: `SELECT t.id::text AS id, ${softwareReferenceSql('t')} AS ref, t.name FROM technologies t
    WHERE t.tenant_id = $1 AND t.id = ANY($2::uuid[])${everyKind('the journal names what was linked, whatever it became')}`,
  spend_items: `SELECT id::text AS id, 'BL-' || item_number AS ref, product_name AS name FROM spend_items
    WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND nature IN ('opex', 'capex')`,
};

/** Each kind's ids alone, for a reader who may not name it. */
const ID_QUERIES: Record<LinkKind, string> = {
  applications: `SELECT id::text AS id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
  technologies: `SELECT id::text AS id FROM technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])${everyKind('the ids of the journal')}`,
  spend_items: `SELECT id::text AS id FROM spend_items
    WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND nature IN ('opex', 'capex')`,
};

/** The ids an audit entry of a link label holds, both sides together; none for any other entry. */
export function auditLinkedIds(entry: { table_name: string; before_json: unknown; after_json: unknown }): string[] {
  if (!LINK_TABLES[entry.table_name]) return [];
  const ids = new Set<string>();
  for (const side of [entry.before_json, entry.after_json]) {
    if (!Array.isArray(side)) continue;
    for (const value of side) {
      if (typeof value === 'string' && UUID_PATTERN.test(value)) ids.add(value.toLowerCase());
    }
  }
  return Array.from(ids).sort();
}

/**
 * The name and reference of each id the entry links that still exists, or its kind alone when the
 * reader may not name that kind; a missing id is left out.
 */
export async function loadAuditLinkedRecords(
  manager: EntityManager,
  tenantId: string,
  entry: { table_name: string; before_json: unknown; after_json: unknown },
  readable: Readonly<Record<FamilyKey, boolean>>,
): Promise<Record<string, AuditLinkedRecord> | undefined> {
  const kinds = LINK_TABLES[entry.table_name];
  if (!kinds) return undefined;
  const ids = auditLinkedIds(entry);
  const records: Record<string, AuditLinkedRecord> = {};
  if (ids.length === 0) return records;
  for (const kind of kinds) {
    const family = KIND_FAMILIES[kind];
    if (!readable[family]) {
      const rows: Array<{ id: string }> = await manager.query(ID_QUERIES[kind], [tenantId, ids]);
      for (const row of rows) records[row.id.toLowerCase()] = { hidden: true, kind: family };
      continue;
    }
    const rows: Array<{ id: string; ref: string | null; name: string | null }> = await manager.query(QUERIES[kind], [tenantId, ids]);
    for (const row of rows) {
      records[row.id.toLowerCase()] = { ref: row.ref || null, name: (row.name ?? '').trim() };
    }
  }
  return records;
}
