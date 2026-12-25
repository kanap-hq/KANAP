import type { CsvImportContext, CsvImportRow } from '../common/csv/csv-field.types';
import { noteChange } from '../common/csv/csv-import-cells';
import { sameStoredValues } from '../common/csv-sheet/unchanged';
import { isRichTextContentRefusal } from '../common/markdown-limits';
import { normalizeMarkdownRichText } from '../common/markdown-worker';
import { IntegratedDocumentSlotKey } from './integrated-document.constants';

/** The Markdown of the bound documents of some records, by record id then slot. No binding, no entry. */
export async function loadSlotBodies(
  manager: { query: (sql: string, params: unknown[]) => Promise<any[]> },
  tenantId: string,
  sourceEntityType: 'projects' | 'requests' | 'incidents' | 'applications',
  ids: string[],
  slots: IntegratedDocumentSlotKey[],
): Promise<Map<string, Map<string, string>>> {
  const bodies = new Map<string, Map<string, string>>();
  if (ids.length === 0) return bodies;
  const rows: Array<{ source_entity_id: string; slot_key: string; content_markdown: string | null }> = await manager.query(
    `SELECT b.source_entity_id::text AS source_entity_id, b.slot_key, d.content_markdown
     FROM integrated_document_bindings b
     JOIN documents d ON d.id = b.document_id AND d.tenant_id = b.tenant_id
     WHERE b.tenant_id = $1
       AND b.source_entity_type = $2
       AND b.source_entity_id = ANY($3::uuid[])
       AND b.slot_key = ANY($4::text[])`,
    [tenantId, sourceEntityType, ids, slots],
  );
  for (const row of rows) {
    if (!bodies.has(row.source_entity_id)) bodies.set(row.source_entity_id, new Map());
    bodies.get(row.source_entity_id)!.set(row.slot_key, row.content_markdown ?? '');
  }
  return bodies;
}

/**
 * Whether `value` says what the bound document says. Both sides are normalized as a write
 * normalizes them: a stored text saved before that normalization reads the same.
 */
export async function sameSlotBody(stored: string | undefined, value: unknown, fieldName: string): Promise<boolean> {
  if (stored === undefined) return false;
  if (value === stored || ((value === null || value === '') && stored === '')) return true;
  try {
    const next = (await normalizeMarkdownRichText(value, { fieldName })) || '';
    if (next === stored) return true;
    return next === ((await normalizeMarkdownRichText(stored, { fieldName, storedContent: true })) || '');
  } catch {
    // Too large or too complex: the write refuses it, so it is not "unchanged".
    return false;
  }
}

/**
 * `sameAsStored` for a CSV import whose texts live in bound documents: each property in `slots`
 * is compared with its document and left out of the column comparison, the rest goes through
 * `normalize` (values as the commit stores them) and `sameStoredValues`. With `blankKeepsDocument`, a
 * blank cell leaves the document as it is (the incident review). With `columnWithoutDocument`, a record
 * with no document is compared with the record's own value of that property (projects and requests:
 * the column the documents replaced, still holding the text of a record never opened since).
 */
export async function sameAsStoredWithDocuments(
  rows: CsvImportRow[],
  context: CsvImportContext,
  sourceEntityType: 'projects' | 'requests' | 'incidents',
  slots: Record<string, IntegratedDocumentSlotKey>,
  normalize: (next: Record<string, any>, stored: Record<string, any>) => void,
  opts: { blankKeepsDocument?: boolean; columnWithoutDocument?: boolean } = {},
): Promise<boolean[]> {
  const bodies = await loadSlotBodies(
    context.manager, context.tenantId, sourceEntityType,
    rows.map((row) => row.existingEntity.id), Object.values(slots),
  );
  const sameRow = async (row: CsvImportRow): Promise<boolean> => {
    const next: Record<string, any> = { ...row.parsed };
    let same = true;
    for (const [property, slot] of Object.entries(slots)) {
      const value = next[property];
      delete next[property];
      if (value === undefined) continue;
      if (opts.blankKeepsDocument && (value === null || String(value).trim() === '')) continue;
      const stored = bodies.get(row.existingEntity.id)?.get(slot)
        ?? (opts.columnWithoutDocument ? String(row.existingEntity[property] ?? '') : undefined);
      if (!await sameSlotBody(stored, value, property)) {
        noteChange(row, property, stored ?? null);
        same = false;
      }
    }
    try {
      normalize(next, row.existingEntity);
    } catch {
      return false;
    }
    row.compared = next;
    return sameStoredValues(row.existingEntity, next) && same;
  };
  // One row after the other: a text is compared in the Markdown workers, which keep two calls of a
  // person waiting at most (`markdown-worker.ts`); past them a call is refused, which reads here as a
  // change (`sameSlotBody`).
  const same: boolean[] = [];
  for (const row of rows) same.push(await sameRow(row));
  return same;
}

/**
 * For a CSV import whose texts live in bound documents: a cell refused for an HTML tag or for
 * the address of a link, that repeats the text of its document, is no error. A text saved before that rule stays as it is,
 * and its row stays importable (as `CsvImportService` does for a text stored in a column).
 * `slots` gives the slot of each column, named as its entity property.
 */
export async function keepStoredSlotBodies(
  rows: CsvImportRow[],
  context: CsvImportContext,
  sourceEntityType: 'projects' | 'requests' | 'incidents',
  slots: Record<string, IntegratedDocumentSlotKey>,
): Promise<void> {
  const refusedSlot = (error: { code?: string; column?: string }) =>
    (isRichTextContentRefusal(error.code) && error.column ? slots[error.column] : undefined);
  const refused = rows.filter((row) => row.existingEntity && row.errors.some((error) => refusedSlot(error)));
  if (refused.length === 0) return;

  const bodies = await loadSlotBodies(
    context.manager, context.tenantId, sourceEntityType,
    refused.map((row) => row.existingEntity.id), Object.values(slots),
  );
  for (const row of refused) {
    row.errors = row.errors.filter((error) => {
      const slot = refusedSlot(error);
      if (!slot) return true;
      const stored = bodies.get(row.existingEntity.id)?.get(slot);
      if (typeof stored !== 'string' || stored.trim() !== (row.raw[error.column!] ?? '').trim()) return true;
      row.parsed[error.column!] = stored;
      return false;
    });
  }
}
