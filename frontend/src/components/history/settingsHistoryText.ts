import { identityRows } from '../../lib/audit/auditIdentity';
import type { Translate } from '../../lib/audit/auditLogLabels';
import {
  auditFieldLabel,
  auditFields,
  auditRowField,
  auditRowLabel,
  auditSnapshot,
  formatAuditValue,
  sortAuditFields,
  type AuditReferencedRecord,
  type AuditValueContext,
} from '../../lib/audit/auditLogValues';
import type { RecordHistoryActor } from './recordHistoryActor';
import type { HistoryLine } from './recordHistoryText';

/**
 * One entry of a settings page's history (`GET /settings/pages/:id/history`): its audit label and
 * the keys of the page the server let through, read in words as the audit log detail reads them.
 */
export type SettingsHistoryItem = {
  id: string;
  at: string;
  action: string;
  actor: RecordHistoryActor;
  table: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  records?: Record<string, AuditReferencedRecord>;
  /** The fields that name the row of the page's list an update changed (a profile's name). */
  names?: string[];
};

export type SettingsHistoryPage = { items: SettingsHistoryItem[]; nextCursor: string | null };

/** The lines of an entry: what the update changed, or the fields a creation or a deletion wrote, sorted by label. */
export function settingsHistoryLines(item: SettingsHistoryItem, t: Translate, locale: string): HistoryLine[] {
  const row = { table_name: item.table, action: item.action, before_json: item.before, after_json: item.after };
  const fields = sortAuditFields(auditFields(row), t, locale, item.table);
  const context: AuditValueContext = { locale, t, table: item.table, snapshot: auditSnapshot(row), referencedRecords: item.records };
  const text = (value: unknown, field: string) => formatAuditValue(value, field, context).text;
  // An update opens with what names the row it changed, unchanged and without an arrow, as a freeze
  // names its year, scope and column; a renaming already shows among the changes.
  const named = item.names && fields.mode === 'change' ? identityRows(item.names, item.before ?? {}, item.after ?? {}) : fields.identity;
  const identity: HistoryLine[] = (named ?? []).map((field) => ({
    label: auditFieldLabel(field.key, t, item.table),
    after: text(field.value, field.key),
  }));
  const lines = fields.rows.map((field): HistoryLine => {
    const label = auditRowLabel(field, t, item.records, item.table);
    if (field.flag) return { text: label };
    const name = auditRowField(field);
    if (fields.mode === 'change') return { label, before: text(field.before, name), after: text(field.after, name) };
    return { label, after: text(field.value, name) };
  });
  return [...identity, ...lines];
}
