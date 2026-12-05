import type { CsvImportContext, CsvSettledRow } from '../common/csv/csv-field.types';
import { prepareRecoveredContent } from '../common/markdown-worker';
import { loadSlotBodies } from '../knowledge/integrated-document-bodies';
import type { IntegratedDocumentSlotKey } from '../knowledge/integrated-document.constants';
import type { IntegratedDocumentsService } from '../knowledge/integrated-documents.service';

/**
 * The texts some records still hold in the table's columns the documents replaced (a record older
 * than the documents, never opened since, where they are not rolled out automatically), in the form
 * the record's screen shows them (`prepareRecoveredContent`: a text saved as HTML converted). The
 * export gives them for the records that have no document for the text, which then reads empty.
 *
 * `missing` names, per record, the columns that record still holds: only those are read and
 * converted, a record that has a document for one of them keeping that document's text.
 *
 * Read in one query on the ids, with `SELECT *` as the import reads the records it updates
 * (`CsvImportService`): a column an installation does not have is absent from the row, and the
 * record has no text to recover. One record after the other, for the reason given in
 * `settleWithSlotBodies`: the Markdown workers keep two calls of a person waiting at most.
 */
export async function loadLegacyColumnTexts(
  manager: { query: (sql: string, params: unknown[]) => Promise<any[]> },
  tenantId: string,
  table: 'portfolio_projects' | 'portfolio_requests',
  missing: Map<string, string[]>,
): Promise<Map<string, Record<string, string>>> {
  const texts = new Map<string, Record<string, string>>();
  if (missing.size === 0) return texts;
  const rows: Array<Record<string, unknown>> = await manager.query(
    `SELECT * FROM ${table} WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, [...missing.keys()]],
  );
  for (const row of rows) {
    const columns = missing.get(String(row.id));
    if (!columns?.length) continue;
    const stored: Record<string, string> = {};
    for (const column of columns) {
      stored[column] = (await prepareRecoveredContent(row[column] as string | null)) ?? '';
    }
    texts.set(String(row.id), stored);
  }
  return texts;
}

/**
 * `settleRows` of the projects and requests imports (lot I6 of 26.11.9): the record a row updates
 * carries, as the stored value of each text that lives in a bound document (the purpose, the risks),
 * that document's text, never the table's column of the same name, which the documents replaced and
 * nothing writes any more. The clearing rule then reads the documents: a blank cell, or a file without
 * the column, writes the document's own text back (no change); `-` empties it, and the check counts it
 * when it held a text. A record with no document yet (older than the documents, never opened since)
 * still holds its text in that column, which the screen turns into its document when opened: the
 * import reads it there (pass G), as the Markdown the screen makes of it (`prepareRecoveredContent`:
 * a text saved as HTML converted, pass H), and a load that writes the record first repairs it as the
 * screen does (`repairBeforeSlotWrite`).
 */
export async function settleWithSlotBodies(
  rows: Array<{ found: any | null }>,
  context: CsvImportContext,
  sourceEntityType: 'projects' | 'requests',
  slots: Record<string, IntegratedDocumentSlotKey>,
): Promise<CsvSettledRow[]> {
  const ids = rows.flatMap((row) => (row.found ? [String(row.found.id)] : []));
  const bodies = await loadSlotBodies(context.manager, context.tenantId, sourceEntityType, ids, Object.values(slots));
  // One row after the other: a column's text is read in the Markdown workers, which keep two calls of
  // a person waiting at most (`markdown-worker.ts`); rows read at once were refused past three.
  const settled: CsvSettledRow[] = [];
  for (const row of rows) {
    if (!row.found) {
      settled.push({ entity: null });
      continue;
    }
    const entity = { ...row.found };
    for (const [property, slot] of Object.entries(slots)) {
      entity[property] = bodies.get(String(row.found.id))?.get(slot) ?? await prepareRecoveredContent(row.found[property]);
    }
    settled.push({ entity });
  }
  return settled;
}

/**
 * At the load, before a row that updates a record writes the text of `slot` (pass H): a record with
 * no document for it yet first gets the one the screen makes when it opens the record
 * (`repairSourceSlot`: the column's text as Markdown, its inline images migrated). Returns whether the
 * row's value is still to be written: not when it is the text the import read for that record
 * (`stored`, by `settleWithSlotBodies`), which the repaired document now holds.
 */
export async function repairBeforeSlotWrite(
  documents: IntegratedDocumentsService,
  sourceEntityType: 'projects' | 'requests',
  recordId: string,
  slot: IntegratedDocumentSlotKey,
  value: unknown,
  stored: unknown,
  context: CsvImportContext,
): Promise<boolean> {
  const repaired = await documents.repairSourceSlot(sourceEntityType, recordId, slot, {
    manager: context.manager,
    actorUserId: context.userId ?? null,
    audit: context.audit,
  });
  return !repaired.created || (value ?? '') !== (stored ?? '');
}
