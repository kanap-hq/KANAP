import { AG_GRID_LOCALE_DE, AG_GRID_LOCALE_EN, AG_GRID_LOCALE_ES, AG_GRID_LOCALE_FR } from '@ag-grid-community/locale';
import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { DASH } from '../../components/workspace/relations/helpers';
import { formatShortDate } from '../dateFormat';
import AUDIT_TABLES from './__fixtures__/audit-tables.json';
import OBJECT_PAYLOADS from './__fixtures__/audit-object-payloads.json';
import SERVER_READS from './__fixtures__/audit-server-reads.json';
import SETTINGS_WRITERS from './__fixtures__/settings-audit-writers.json';
import { SETTINGS_AUDIT_PAYLOADS } from './__fixtures__/settingsAuditPayloads';
import type { Translate } from './auditLogLabels';
import {
  auditFieldLabel, auditFields, AUDIT_PATH_SEPARATOR, auditEnumeratedField, auditHasNonObjectPayload, auditReadTable, auditRecordRef, auditRowLabel, formatAuditValue, isNestedIdKey, isUserIdField,
} from './auditLogValues';

// Every table the audit log may name reads in the detail: either the record history declares it
// (a record's own label, `auditLabels`, or a child label, `children`, of
// `audit/record-history/records/*.ts`), and the detail presents a payload it cannot read as fields
// the way the record's History tab does, or its writers store one object per entry, which the field
// table reads in words. The fixture holds, for each table of the second kind, the payloads its
// writers pass to the audit (beside each, the writer: its file and the function that writes it): every row has a label of its
// own, never its stored key, and a code reads as its screen names it, never as stored. A new audited
// table with neither fails here: declare it in the record history, or add its writers' payloads to
// the fixture. The table names are its fixture plus the literal names the server's sources write,
// which `audit-server-reads.spec.ts` sweeps and writes to `audit-server-reads.json` (`audit-writer-anchors.spec.ts`
// checks that each writer of the fixture is a function of its file that writes an entry of its table). A writer that passes its
// table through a variable is not seen: none does today for these tables (the Knowledge relation
// tables of `RELATION_TABLE_MAP` are not audited on their own; the document's entry holds its relations).

/**
 * The table names the server's sources write to the audit log, and the budget tables with their
 * CAPEX labels: read by `audit-server-reads.spec.ts` and written to `audit-server-reads.json`. This
 * test reads no file of the server.
 */
function backendAuditTables({ capexLabels = true } = {}): Set<string> {
  return new Set<string>([...SERVER_READS.writtenTables, ...(capexLabels ? SERVER_READS.capexLabels : [])]);
}

/**
 * What the server reads of an entry, written by `backend/src/audit/__tests__/audit-server-reads.spec.ts`
 * from the evaluated declarations, which fails when the file no longer says what they say: the
 * labels the record history presents (each record's own labels and its child labels), the fields
 * each label declares with the family a field names (`shown('asset')`, `hidden(reason, 'user')`),
 * and the fields outside the history whose ids the server names (`audit/audit-references.ts`).
 */
const HISTORY_LABELS = new Set<string>(SERVER_READS.historyLabels);
const HISTORY_FIELDS = SERVER_READS.historyFields as Record<string, Record<string, string | null>>;

type FieldKind = { kind: string; family?: string; values?: string[]; catalog?: string; labels?: Record<string, string> };
const HISTORY_KINDS = SERVER_READS.historyFieldKinds as Record<string, Record<string, FieldKind>>;

/**
 * The shipped labels of each IT settings catalog, as the server writes them: the page reads the
 * workspace's labels of a catalog code (`useCatalogLabel`), which every member may read.
 */
const CATALOG_LABELS: Record<string, Record<string, string>> = {};
for (const fields of Object.values(HISTORY_KINDS)) {
  for (const kind of Object.values(fields)) {
    if (kind.catalog && kind.labels) CATALOG_LABELS[kind.catalog] = { ...CATALOG_LABELS[kind.catalog], ...kind.labels };
  }
}
const catalogLabel = (list: string, code: string): string | null => CATALOG_LABELS[list]?.[code] ?? null;
/** The catalog codes whose shipped label is the code itself (a product name: `rsync`): read as written. */
const CODES_NAMED_AS_WRITTEN = new Set(Object.values(CATALOG_LABELS).flatMap((labels) => Object.entries(labels))
  .filter(([code, label]) => code === label).map(([code]) => code));

/**
 * The values of each kind, before and after, as its column stores it (a decimal as a string, a date
 * as text): every code of a list of codes, each in one case.
 */
function kindValues(kind: FieldKind): Array<[unknown, unknown]> | null {
  const values = kind.values ?? [];
  const next = (index: number) => values[(index + 1) % values.length];
  if (kind.kind === 'code') return values.map((value, index) => [value, next(index)]);
  if (kind.kind === 'codes') return values.map((value, index) => [[value], [value, next(index)]]);
  const pair = scalarKindValues(kind);
  return pair ? [pair] : null;
}

function scalarKindValues(kind: FieldKind): [unknown, unknown] | null {
  const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  switch (kind.kind) {
    case 'reference': case 'id': return [ids[0], ids[1]];
    case 'references': case 'ids': return [[ids[0]], [ids[0], ids[1]]];
    case 'boolean': return [false, true];
    case 'date': return ['2026-01-15', '2026-02-15'];
    case 'integer': return [2, 3];
    case 'decimal': return ['12.50', '1250.00'];
    case 'text': return ['Some text', 'Other text'];
    case '_text': return [['Some text'], ['Some text', 'Other text']];
    default: return null;
  }
}

/** One update per field the record history declares, from the kind its column gives it. */
function declaredFieldCases(): { cases: Array<{ table: string; payload: WriterPayload }>; skipped: Record<string, number> } {
  const cases: Array<{ table: string; payload: WriterPayload }> = [];
  const skipped: Record<string, number> = { payload: 0, json: 0, other: 0 };
  for (const [table, fields] of Object.entries(HISTORY_KINDS)) {
    for (const [field, kind] of Object.entries(fields)) {
      const values = kindValues(kind);
      if (!values) {
        skipped[kind.kind in skipped ? kind.kind : 'other'] += 1;
        continue;
      }
      for (const [before, after] of values) {
        cases.push({ table, payload: { writer: 'declared', action: 'update', before: { [field]: before }, after: { [field]: after } } });
      }
    }
  }
  return { cases, skipped };
}

/** The fields of the record history that declare their family: the server names their ids. */
const HISTORY_FAMILY_FIELDS = new Set(Object.entries(HISTORY_FIELDS)
  .flatMap(([label, fields]) => Object.entries(fields).filter(([, family]) => family).map(([field]) => `${label}.${field}`)));

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A writer's payload. `legacy` names the commit that removed a former writer: the log keeps its old
 * entries, which read by the same rule, and its line is no longer in the sources.
 */
type WriterPayload = { writer: string; action: string; before: unknown; after: unknown; legacy?: string };

/** The workspace settings writers of `tenants`, whose payloads `settingsAuditPayloads.ts` already holds. */

const payloads: Record<string, WriterPayload[]> = { ...(OBJECT_PAYLOADS as unknown as Record<string, WriterPayload[]>) };
payloads.tenants = [
  ...(payloads.tenants ?? []),
  ...(Object.entries(SETTINGS_WRITERS) as Array<[keyof typeof SETTINGS_AUDIT_PAYLOADS, string]>).map(([name, writer]) => ({ writer, action: 'update', before: null, after: SETTINGS_AUDIT_PAYLOADS[name] })),
];

/**
 * Names the log holds (`audit-tables.json`) that no writer of `backend/src` writes any more, or never
 * wrote as an entry of their own: nothing to read.
 */
const NO_WRITER = new Set<string>([
  // The AI run records: their rows are the agents' own trace, never an audit entry.
  'ai_action_requests', 'ai_approvals', 'ai_evidence', 'ai_run_steps', 'ai_runs', 'ai_tool_executions',
  'business_process_category_links', 'capex_version_totals', 'connection_protocols', 'connection_servers', 'refresh_tokens',
  // A budget line's dimensions and the lines of a column's calculation are written within the line
  // (`spend_items`) and the calculation (`spend_round_inputs`) entries, with their CAPEX labels.
  'spend_item_analytics_values', 'capex_item_analytics_values', 'spend_round_input_lines', 'capex_round_input_lines',
  // A document's relations, versions and activity are written within the document's entry.
  'document_activities', 'document_applications', 'document_assets', 'document_connections', 'document_incidents',
  'document_interfaces', 'document_locations', 'document_projects', 'document_requests', 'document_tasks', 'document_versions',
]);

/**
 * Fields whose value stays as stored on purpose: free text that looks like a code.
 * Each one says why.
 */
const RAW_VALUE_FIELDS = new Set<string>([
  // The first characters of a key, as the keys page shows them to tell the keys apart.
  'ai_api_keys.key_prefix',
  // The scopes of the MCP protocol a key grants, as MCP clients ask for them: the keys page shows none.
  'ai_api_keys.mcp_scopes',
  // A file's name and a workspace's short name, as written.
  'import.filename',
  'tenants_admin.slug',
  // A scheduled task's name, as the Scheduled tasks page shows it.
  'scheduled_tasks.name',
  // The names of the server's MCP tools, as the connector names them to the assistant.
  'ai_api_keys.mcp_allowed_capabilities',
  'ai_api_keys.mcp_denied_capabilities',
  // The payment provider's own code of a refused payment, stored beside its message in words.
  'subscriptions.last_payment_error_code',
  'tenants_plan.last_payment_error_code',
  // Identifiers of other systems: the payment provider's customer, the connected app's client.
  'tenants.stripe_customer_id',
  'ai_api_keys.oauth_client_id',
  // The sign-in server's own names, as the administrator types them: the client, the field read.
  'tenant_oidc_settings.client_id',
  'tenant_oidc_settings.email_claim',
  // The plan's key: the billing screen names the plans from the server's list alone, never from a
  // translation, so the detail keeps the key it cannot name without a read.
  'tenants.plan_key',
  // The operating systems a Netbox platform imports as: the server's list names them, read by the
  // Netbox page alone.
  'ai_adapter_configs.os_map',
  // A task's labels: the free tags its people give it.
  'tasks.labels',
  // The ids the payment provider gives a customer, a subscription, a price, a product, an invoice
  // and a card: the billing pages show them as the provider writes them.
  'subscriptions.stripe_customer_id', 'subscriptions.stripe_subscription_id', 'subscriptions.stripe_price_id',
  'subscriptions.stripe_product_id', 'subscriptions.latest_invoice_id', 'subscriptions.default_payment_method_id',
  'tenants_plan.stripe_customer_id', 'tenants_plan.stripe_subscription_id', 'tenants_plan.stripe_price_id',
  'tenants_plan.stripe_product_id', 'tenants_plan.latest_invoice_id', 'tenants_admin.stripe_customer_id',
  // A model's name, as its provider names it and the models page shows it.
  'ai_model_configs.model', 'platform_ai_config.model',
  // A tax or VAT number, as the company wrote it.
  'tenants.vat_number', 'tenants.billing_tax_id', 'tenants_admin.billing_tax_id',
  // The address of a mail server, as entered on the Email page.
  'installation_email_settings.smtp_host',
  // A budget year's version name, as its line's budget tab shows it (`Y2032` for a version a copy created).
  'spend_versions.version_name',
]);

/**
 * Maps keyed by another system's data, whose lines keep that data for label: the Netbox matches,
 * keyed by the names Netbox gives its roles, sites, platforms and clusters.
 */
const DATA_KEYED_PATHS = new Set([
  ...['role_map', 'site_map', 'os_map', 'cluster_map', 'cluster_names'].map((field) => `ai_adapter_configs.${field}`),
]);

/** Nested values that stay as stored: the codes of the IT settings values in use, as the lists show their codes. */
const RAW_VALUE_PATHS = new Set<string>(['tenants.lockedCodes', 'tenants.protectedCodes']);

const t = i18n.getFixedT('en', 'admin') as unknown as Translate;
const IDENTIFIER = t('auditLogs.values.identifier');

/**
 * Fields whose value may read "Identifier" (an id no record of the workspace holds), each with its
 * reason. Any other id the detail cannot name fails: name it on the server (`audit-references.ts`).
 */
const IDENTIFIER_FIELDS = new Set<string>([
  // The platform administrator who froze the workspace or asked for its deletion: a person of the
  // platform, whom no reader of the workspace may name.
  'tenants_admin.frozen_by',
  'tenants_admin.deletion_requested_by',
]);

/**
 * Ids of another system shaped as a UUID, shown as the value they are (as the page shows it): the
 * Microsoft directory the workspace signs in with and the installation's Microsoft application,
 * held by no record of ours.
 */
const EXTERNAL_ID_FIELDS = new Set<string>(['tenants.entra_tenant_id', 'tenants.consented_directory', 'installation_entra_settings.client_id']);

/**
 * The fields of the field table whose ids the server names (`GET /audit-logs/:id`): the fields of a
 * family of the record history, the fields outside it (`auditServerNamedFields`), and every person
 * (`isUserIdField`, the mirror of `PERSON_FIELDS`). The test passes their ids named, as the API
 * does; any other id reads "Identifier".
 */
const SERVER_NAMED = new Set([...SERVER_READS.serverNamedFields, ...HISTORY_FAMILY_FIELDS]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The ids of an export's parameters the server names (`EXPORT_QUERY_REFERENCES`, and a column
 * filter on `<family>_id`): an id in any other parameter reads "Identifier", and fails here.
 */
const EXPORT_QUERY_PARAMS = new Set<string>(SERVER_READS.exportQueryParams);
/**
 * Export parameters whose value the detail shows as sent, in the technical style: the table of a
 * report's CSV, its report's own key. Any other value of the fixture's exports reads in words.
 */
const EXPORT_VALUES_AS_SENT = new Set(['table']);

/** A value's plain text and the text it shows as sent (`raw` parts), apart. */
/** Members every object inherits: a query may name them, as a key, a column or a resource. */
const INHERITED = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'];
/** Sets an own entry, even `__proto__` (an assignment would change the object's prototype). */
const ownSet = (target: Record<string, unknown>, key: string, value: unknown) => Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
/** Whether a `YYYY-MM-DD` is a day of the calendar. */
const calendarDay = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
};
const GRID_WORDS: Record<string, Record<string, string>> = { en: AG_GRID_LOCALE_EN, fr: AG_GRID_LOCALE_FR, de: AG_GRID_LOCALE_DE, es: AG_GRID_LOCALE_ES };
function splitParts(display: { text: string; parts?: Array<{ text: string; raw?: boolean }> }): { plain: string; raw: string[] } {
  const parts = display.parts ?? [{ text: display.text }];
  return { plain: parts.filter((part) => !part.raw).map((part) => part.text).join(''), raw: parts.filter((part) => part.raw).map((part) => part.text) };
}
const REFERENCE_FAMILIES = new Set<string>(SERVER_READS.referenceFamilies);
const idsInText = (value: unknown): string[] => JSON.stringify(value ?? null).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
function exportNamedIds(query: unknown): string[] {
  if (!isObject(query)) return [];
  return Object.entries(query).flatMap(([key, value]) => {
    if (key === 'filters' && (typeof value === 'string' || isObject(value))) {
      // As the server reads it: a JSON text or an object.
      const filters = (typeof value === 'string' ? JSON.parse(value) : value) as Record<string, unknown>;
      return Object.entries(filters).filter(([field]) => REFERENCE_FAMILIES.has(field.replace(/_id$/, '')) && field.endsWith('_id')).flatMap(([, filter]) => idsInText(filter));
    }
    return EXPORT_QUERY_PARAMS.has(key) ? idsInText(value) : [];
  }).map((id) => id.toLowerCase());
}

/** Every id a value holds, at any depth: in an object, the fields of an id only (`isNestedIdKey`), as the detail reads them. */
function uuidsIn(value: unknown, idPlace = true): string[] {
  if (typeof value === 'string') return idPlace && UUID.test(value.trim()) ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap((item) => uuidsIn(item, idPlace));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => uuidsIn(item, isNestedIdKey(key)));
  return [];
}
/**
 * A stored code: lower case words and digits, joined by `_ - . :` (`tier1`, `mcp:tools:list`,
 * `kanap.read.core`), or an upper case word of four characters or more (`COUNTRY`). A shorter upper
 * case code is a currency, a country or a region, shown as the screens show it. A value of another
 * system that reads as a code (a payment provider's id, a model's name) is declared in
 * `RAW_VALUE_FIELDS` with its reason.
 */
const CODE = /^(?:[a-z][a-z0-9_-]*(?:[.:][a-z0-9_-]+)*|[A-Z][A-Z0-9_]{3,})$/;

/** The parts of a cell's text: its lines, list items, an element's fields and their values. */
const TEXT_PARTS = /\n|, | · |; |: | : |\(|\)/;

/** One-line JSON, anywhere in a text: an object's key or the opening of an object or a list. */
const JSON_TEXT = /\{"|\["|\[\{|":/;

/** Every stored string of a value, at any depth (list items, an element's fields), never a key. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (isObject(value)) return Object.values(value).flatMap(stringsIn);
  return [];
}

/** Every key of the objects a value holds below its top (an element of a list, a nested object). */
function innerKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(innerKeys);
  if (isObject(value)) return Object.entries(value).flatMap(([key, item]) => [key, ...innerKeys(item)]);
  return [];
}

/** A set of ids (`{ ids }`, `{ members }`): the server presents it by the record history only (`auditPayloadUnreadable`). */
function isIdSet(payload: unknown): boolean {
  return !!payload && typeof payload === 'object' && !Array.isArray(payload)
    && ['ids', 'members'].some((key) => Array.isArray((payload as Record<string, unknown>)[key]));
}

/** What the detail cannot read of one payload: raw keys, raw codes, or the payload itself. */
function unread(table: string, payload: WriterPayload): string[] {
  const entry = { action: payload.action, table_name: table, before_json: payload.before, after_json: payload.after };
  if (auditHasNonObjectPayload(entry) || isIdSet(payload.before) || isIdSet(payload.after)) return [`${table}: raw payload`];
  const fields = auditFields(entry);
  if (fields.rows.length === 0) return [`${table}: no row`];
  const out: string[] = [];
  const snapshot = { ...(payload.before as object ?? {}), ...(payload.after as object ?? {}) };
  for (const row of [...fields.rows, ...(fields.identity ?? [])]) {
    const label = auditRowLabel(row, t, undefined, table);
    if (!row.path && label === row.key) out.push(`${table}.${row.key}: key`);
    // A nested row: each field of its path has a label (an id segment reads as the record it names).
    const segments = label.split(AUDIT_PATH_SEPARATOR);
    const top = row.path?.[0];
    const dataKeyed = !!top && 'field' in top && DATA_KEYED_PATHS.has(`${table}.${top.field}`);
    (row.path ?? []).forEach((segment, index) => {
      if (dataKeyed && index > 0) return;
      if ('field' in segment && !/_id$/.test(segment.field) && segments[index] === segment.field) out.push(`${table}.${segment.field}: key`);
    });
    if (row.flag) continue;
    const field = row.field ?? row.key;
    // A value kept as stored keeps its codes; its fields are labelled all the same.
    const rawValue = RAW_VALUE_FIELDS.has(`${auditReadTable(table)}.${field}`);
    const first = row.path?.[0];
    if (first && 'field' in first && RAW_VALUE_PATHS.has(`${table}.${first.field}`)) continue;
    const identifierAllowed = IDENTIFIER_FIELDS.has(`${auditReadTable(table)}.${field}`);
    const named = isUserIdField(field) || SERVER_NAMED.has(`${table}.${field}`)
      || (!!first && 'field' in first && SERVER_NAMED.has(`${table}.${first.field}`));
    for (const value of [row.before, row.after, row.value]) {
      if (value === undefined) continue;
      // The whole value, as the page's cell formats it, its ids named as the API names them.
      const referencedRecords = named
        ? Object.fromEntries(uuidsIn(value).map((id) => [id.toLowerCase(), { ref: 'REF-1', name: 'Named record' }]))
        : table === 'export' && field === 'query' ? Object.fromEntries(exportNamedIds(value).map((id) => [id, { ref: 'REF-1', name: 'Named record' }]))
          : undefined;
      const display = formatAuditValue(value, field, { locale: 'en', t, table, snapshot, referencedRecords, catalogLabel });
      const text = display.text;
      // What the detail shows as sent sits in the technical style alone; the plain text is checked as words.
      const split = splitParts(display);
      const parts = split.plain.split(TEXT_PARTS).map((part) => part.trim());
      // An id the detail cannot name reads "Identifier": allowed only where declared.
      if (text.includes(IDENTIFIER) && !identifierAllowed) out.push(`${table}.${field}: identifier`);
      // An empty object reads as nothing, and a list or an object reads in words, never as JSON.
      if (JSON_TEXT.test(text) || /^\s*[[{]/.test(text)) out.push(`${table}.${field}: json`);
      // No id is ever shown, wherever it sits in the value (a list, a nested object, a list of
      // objects); free text that reads as an id (a description) stays as written.
      if (!EXTERNAL_ID_FIELDS.has(`${auditReadTable(table)}.${field}`)
        && uuidsIn(value).some((id) => text.toLowerCase().includes(id.toLowerCase()))) out.push(`${table}.${field}: uuid`);
      // Every stored string, wherever it sits (an element of a list, a field of an element).
      // A report's CSV table (`table`) is sent as its report's own key: it reads as sent.
      const asSent = table === 'export' && field === 'query' && isObject(value) ? new Set(Object.entries(value).filter(([key]) => EXPORT_VALUES_AS_SENT.has(key)).map(([, item]) => String(item))) : new Set<string>();
      for (const sent of split.raw.join(', ').split(', ').map((item) => item.trim()).filter(Boolean)) {
        if (!asSent.has(sent)) out.push(`${table}.${field}: ${sent} shown as sent`);
      }
      for (const item of rawValue ? [] : stringsIn(value).filter((text) => !asSent.has(text))) {
        if (CODE.test(item.trim()) && parts.includes(item.trim()) && !CODES_NAMED_AS_WRITTEN.has(item.trim())) out.push(`${table}.${field}=${item.trim()}: code`);
      }
      // An element read field by field names each field by its label, never by its stored key.
      for (const key of new Set(innerKeys(value))) {
        if (!isNestedIdKey(key) && auditFieldLabel(key, t, table) === key && text.includes(`${key}: `)) out.push(`${table}.${field}.${key}: key`);
      }
      // A stored integer of a field the detail names as a code reads in words, never as the number.
      if (typeof value === 'number' && Number.isInteger(value) && auditEnumeratedField(field, table) && text === value.toLocaleString('en')) {
        out.push(`${table}.${field}=${value}: code`);
      }
    }
  }
  return out;
}

/** The tables whose writers are gone, and whose old entries the fixture holds. */
const LEGACY_TABLES = Object.entries(payloads).filter(([, list]) => list.every((payload) => payload.legacy)).map(([table]) => table);

describe('audit log detail coverage', () => {
  it('reads the record history from what the server evaluates', () => {
    for (const name of ['spend_items', 'capex_items', 'spend_amounts', 'application_owners', 'incident_assets', 'users']) {
      expect(HISTORY_LABELS.has(name), name).toBe(true);
    }
    // A field a label takes from a shared constant is declared like its own.
    for (const label of ['spend_items', 'capex_items', 'spend_versions', 'spend_allocations']) {
      expect(Object.keys(HISTORY_FIELDS[label] ?? {}), label).toEqual(expect.arrayContaining(['operation', 'sourceColumn', 'overwrite']));
    }
    expect(HISTORY_FAMILY_FIELDS.has('spend_items.supplier_id')).toBe(true);
  });

  it('reads every audited table as the History tab does or as fields', () => {
    const labels = HISTORY_LABELS;
    const names = new Set<string>([...AUDIT_TABLES, ...backendAuditTables()]);
    const uncovered = [...names].filter((name) => !labels.has(name) && !NO_WRITER.has(name)
      && !Object.prototype.hasOwnProperty.call(payloads, name));
    expect(uncovered, 'audited tables neither in the record history nor in audit-object-payloads.json').toEqual([]);
  });

  it('finds no writer of the tables it leaves out', () => {
    // The CAPEX names of `CAPEX_AUDIT_LABELS` are labels of the history, not writers.
    const written = backendAuditTables({ capexLabels: false });
    expect([...NO_WRITER].filter((name) => written.has(name))).toEqual([]);
    // The former writers of the old entries: a task of a budget line or a contract (now `tasks`),
    // a business process category (now the process type).
    expect(LEGACY_TABLES.sort()).toEqual(['business_process_categories', 'contract_tasks', 'spend_tasks']);
    expect(LEGACY_TABLES.filter((name) => written.has(name))).toEqual([]);
  });

  it('names every table a workspace reset empties', () => {
    const names = (i18n.getResourceBundle('en', 'admin') as { auditLogs: { tableNames: Record<string, string> } }).auditLogs.tableNames;
    expect(SERVER_READS.purgedTables.length).toBeGreaterThan(100);
    expect(SERVER_READS.purgedTables.filter((table) => !names[table])).toEqual([]);
  });

  it('reads every writer payload of the fixture in words: labels, never keys; screen names, never codes', () => {
    // Each payload as written, then each of its sides whole (as a creation and a deletion show it):
    // an update shows only what changed, and a field it leaves alone must read too.
    const whole = (payload: WriterPayload): WriterPayload[] => [
      payload,
      ...(isObject(payload.after) ? [{ ...payload, action: 'create', before: null }] : []),
      ...(isObject(payload.before) ? [{ ...payload, action: 'delete', after: null }] : []),
    ];
    const problems = Object.entries(payloads).flatMap(([table, list]) => list.flatMap(whole).flatMap((payload) => unread(table, payload)));
    expect([...new Set(problems)]).toEqual([]);
  });

  it('reads every field the record history declares, in the form its column stores it', () => {
    const { cases, skipped } = declaredFieldCases();
    const problems = cases.flatMap(({ table, payload }) => {
      const out = unread(table, payload);
      if (out.some((problem) => problem.endsWith(': no row'))) return [];
      // A decimal column reads as the detail's other numbers, never as stored ("12.50").
      const [field, before] = Object.entries(payload.before as Record<string, unknown>)[0];
      if (HISTORY_KINDS[table]?.[field]?.kind === 'decimal') {
        const text = formatAuditValue(before, field, { locale: 'en', t, table }).text;
        if (text === before) out.push(`${table}.${field}=${String(before)}: decimal`);
      }
      return out;
    });
    expect([...new Set(problems)]).toEqual([]);
    // What no column gives a form to (a key the writers add, a JSON document) is read from the
    // writers' own payloads only: counted here, listed in the fixture's cases. The settings a flow held until
    // 26.12.3 and the former cluster text of an asset are among them: their columns are gone, their
    // entries are still read.
    expect(cases.length).toBeGreaterThan(1000);
    expect(skipped.payload + skipped.json).toBeLessThan(277);
  });

  it('reads the costed lines its writer rewrote as the one line that changed', () => {
    // The writer's own entry (`audit-fixture-shapes.integration.spec.ts`): "Dev" from 2 to 3 people,
    // "Ops" unchanged, every line written again with a new id.
    const [rewrite] = payloads.spend_round_inputs.filter((payload) => (payload.before as { method?: string })?.method === 'computed'
      && (payload.after as { method?: string })?.method === 'computed');
    const entry = { table_name: 'spend_round_inputs', action: 'update', before_json: rewrite.before, after_json: rewrite.after };
    const lines = auditFields(entry).rows
      .filter((row) => row.path?.[0] && 'field' in row.path[0] && row.path[0].field === 'lines')
      .map((row) => [
        auditRowLabel(row, t, undefined, 'spend_round_inputs'),
        ...[row.before, row.after].map((value) => formatAuditValue(value, row.field ?? row.key, { locale: 'en', t, table: 'spend_round_inputs' }).text),
      ]);
    expect(lines).toEqual([['Costed lines › Dev › Quantity', '2', '3']]);
  });

  it('reads an old task of a budget line or a contract as a task', () => {
    for (const table of ['spend_tasks', 'contract_tasks']) {
      const entry = { table_name: table, action: 'create', before_json: null, after_json: { item_number: 12, status: 'done', creator_id: null } };
      expect(auditRecordRef(entry), table).toBe('T-12');
      expect(formatAuditValue('done', 'status', { locale: 'en', t, table }).text, table).toBe('Done');
      expect(auditFieldLabel('creator_id', t, table), table).toBe('Requestor');
    }
  });

  it('reads the weekly review day and time as the preferences screen offers them', () => {
    const value = (field: string, stored: unknown, locale = 'en') => formatAuditValue(stored, field, {
      locale, t: i18n.getFixedT(locale, 'admin') as unknown as Translate, table: 'notification_preferences',
    }).text;
    // The screen's days run from 0, Sunday, to 6, Saturday.
    expect([0, 1, 4, 6].map((day) => value('weekly_review_day', day))).toEqual(['Sunday', 'Monday', 'Thursday', 'Saturday']);
    expect(value('weekly_review_day', 4, 'fr')).toBe('Jeudi');
    expect(value('weekly_review_day', 9)).toBe('9');
    expect([8, 17].map((hour) => value('weekly_review_hour', hour))).toEqual(['08:00', '17:00']);
  });

  it('names the tables a workspace reset emptied as the log names them, an unknown one as stored', () => {
    const entry = {
      table_name: 'tenants_admin', action: 'update', before_json: null,
      after_json: { purged_tables: { spend_items: 80, some_unknown_table: 2 } },
    };
    const labels = auditFields(entry).rows.map((row) => auditRowLabel(row, t, undefined, 'tenants_admin'));
    expect(labels).toEqual(expect.arrayContaining([
      `${auditFieldLabel('purged_tables', t)}${AUDIT_PATH_SEPARATOR}OPEX lines`,
      `${auditFieldLabel('purged_tables', t)}${AUDIT_PATH_SEPARATOR}some_unknown_table`,
    ]));
  });

  it('lists the accounts removed from a chart template one per line, by number and name', () => {
    const [removal] = payloads.coa_template_accounts.filter((payload) => payload.action === 'delete' && Array.isArray(payload.before));
    const entry = { table_name: 'coa_template_accounts', action: 'delete', before_json: removal.before, after_json: null };
    expect(auditHasNonObjectPayload(entry)).toBe(false);
    const rows = auditFields(entry).rows;
    expect(rows.map((row) => [auditRowLabel(row, t, undefined, 'coa_template_accounts'), row.value]))
      .toEqual([['Account removed', '606100 Petites fournitures'], ['Account removed', '606400 Fournitures administratives']]);
  });

  it('reads a Netbox match under its section, by the Netbox name, its asset type in words', () => {
    const entry = {
      table_name: 'ai_adapter_configs', action: 'update',
      before_json: { role_map: {} }, after_json: { role_map: { 'web-server': 'physical_server', status: 'virtual_machine' } },
    };
    const lines = auditFields(entry).rows.map((row) => [
      auditRowLabel(row, t, undefined, 'ai_adapter_configs'),
      formatAuditValue(row.after, row.field ?? row.key, { locale: 'en', t, table: 'ai_adapter_configs' }).text,
    ]);
    expect(lines).toEqual(expect.arrayContaining([
      [`Netbox roles${AUDIT_PATH_SEPARATOR}web-server`, 'Physical server'],
      [`Netbox roles${AUDIT_PATH_SEPARATOR}status`, 'Virtual machine'],
    ]));
  });

  it('names every parameter an export route reads, and each value of its closed list, in every language', () => {
    // The parameters and their values come from the server's export routes (`audit-export-params.ts`).
    const params = SERVER_READS.exportParams as Record<string, string[] | null>;
    expect(Object.keys(params).length).toBeGreaterThan(80);
    const problems: string[] = [];
    for (const locale of ['en', 'fr', 'de', 'es']) {
      const context = { locale, t: i18n.getFixedT(locale, 'admin') as unknown as Translate, table: 'export' };
      const read = (key: string, value: string) => {
        const { plain, raw } = splitParts(formatAuditValue({ [key]: value }, 'query', context));
        const text = plain.replace(/\u00a0/g, ' ');
        const at = text.indexOf(':');
        return { label: text.slice(0, at).trim(), value: text.slice(at + 1).trim(), raw };
      };
      for (const [key, values] of Object.entries(params)) {
        // A selection reads as a count, a list's column filters field by field; `__export` and the
        // like are set by the server on the query it hands its list, never stored.
        if (key === 'filters' || key.startsWith('__')) continue;
        const first = read(key, values?.[0] ?? '2026');
        if (first.label === key || first.raw.some((part) => part.startsWith(`${key}=`))) problems.push(`${locale} ${key}: key`);
        for (const value of values ?? []) {
          const shown = read(key, value);
          if (shown.value === value || shown.raw.length > 0) problems.push(`${locale} ${key}=${value}: code`);
        }
        // A value no closed list holds reads as sent, a number included.
        if (values && !values.includes('42') && !read(key, '42').raw.includes('42')) problems.push(`${locale} ${key}=42: in plain text`);
      }
    }
      // The same rule on a column filter of a column with a closed list.
    for (const locale of ['en', 'fr', 'de', 'es']) {
      const lt = i18n.getFixedT(locale, 'admin') as unknown as Translate;
      const statuses = splitParts(formatAuditValue({ filters: JSON.stringify({ status: { filterType: 'set', values: ['active', 'zz_status', '42'] } }) }, 'query', { locale, t: lt, table: 'export', snapshot: { resource: 'applications' } }));
      if (!statuses.raw.includes('zz_status') || !statuses.raw.includes('42') || statuses.raw.includes('active')) problems.push(`${locale} status filter: ${JSON.stringify(statuses)}`);
    }
    expect(problems).toEqual([]);
  });

  it('shows as sent, in the technical style, exactly what it has no label for, in every language', () => {
    // Any query: the declared parameters with their values or a value no list holds, parameters
    // no route reads, numbers, dates and ids, drawn from a fixed seed; then the fixture's exports.
    const params = SERVER_READS.exportParams as Record<string, string[] | null>;
    const declared = Object.keys(params).filter((key) => key !== 'filters' && !key.startsWith('__'));
    let seed = 20261130;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
    const word = () => `zq${Math.floor(next() * 1e6).toString(36)}`;
    const id = () => `0a${Math.floor(next() * 1e6).toString(16).padStart(6, '0')}-0000-4000-8000-000000000000`;
    // Column filters: forms the server reads, and forms the detail cannot read in full.
    const READ_FILTERS: Array<Record<string, unknown>> = [
      { filterType: 'number', type: 'greaterThan', filter: 5000 },
      { filterType: 'number', type: 'inRange', filter: 10, filterTo: 20 },
      { filterType: 'date', type: 'inRange', dateFrom: '2026-01-31 00:00:00', dateTo: '2026-03-01 00:00:00' },
      { filterType: 'date', type: 'lessThan', dateFrom: '2026-01-31 00:00:00', dateTo: null },
      { filterType: 'text', type: 'startsWith', filter: 'abc' },
      { filterType: 'text', type: 'notBlank' },
      { filterType: 'set', values: ['Acme', 'Beta'] },
    ];
    const UNREAD_FILTERS: Array<Record<string, unknown>> = [
      { filterType: 'number', operator: 'AND', conditions: [{ filterType: 'number', type: 'greaterThan', filter: 1 }, { filterType: 'number', type: 'lessThan', filter: 9 }] },
      { filterType: 'number', type: 'between', filter: 1 },
      { filterType: 'colour', type: 'equals', filter: 'red' },
      { filterType: 'text', type: 'contains', filter: 'abc', zqextra: true },
      { filterType: 'date', type: 'equals', dateFrom: 'yesterday' },
      { type: 'notBlank' },
      { filterType: 'set', values: ['Acme', null] },
      { filterType: 'number', type: 'empty' },
      { filterType: 'text', type: 'contains', filter: '   ' },
      { filterType: 'set', values: [''] },
    ];
    type Drawn = { query: Record<string, unknown>; unknownKeys: string[]; emptyKeys: string[]; unknownValues: Record<string, string>; resource?: string; filter?: { column: string; model: Record<string, unknown>; read: boolean } };
    const queries: Drawn[] = [];
    for (let round = 0; round < 300; round += 1) {
      const query: Record<string, unknown> = {};
      const unknownKeys: string[] = [];
      const emptyKeys: string[] = [];
      const unknownValues: Record<string, string> = {};
      for (let index = 0; index < 1 + Math.floor(next() * 6); index += 1) {
        const roll = next();
        if (roll < 0.25) {
          // A word, or a member every object inherits: never a label, never a failure.
          const key = next() < 0.2 ? pick(INHERITED) : word();
          if (unknownKeys.includes(key)) continue;
          // Words, numbers, lists, objects and flags no closed list holds, so a known value shown as sent is never this one's.
          ownSet(query, key, pick<unknown>([word(), String(100 + Math.floor(next() * 200)), id(), [word(), word()], { a: word() }, true, [{ b: word() }]]));
          unknownKeys.push(key);
          continue;
        }
        const key = pick(declared);
        const values = params[key];
        // A parameter drawn again holds its last value only.
        delete unknownValues[key];
        if (emptyKeys.includes(key)) emptyKeys.splice(emptyKeys.indexOf(key), 1);
        if (values && roll < 0.7) query[key] = pick(values);
        else if (values) {
          // A value outside the list: a word or a number, both shown as sent.
          const value = next() < 0.5 ? word() : String(300 + Math.floor(next() * 600));
          query[key] = value;
          unknownValues[key] = value;
        } else query[key] = pick<unknown>([String(1000 + Math.floor(next() * 1000)), '2026-03-01', id(), true, '', '   ', []]);
        // An empty value is not read: it stays under "Other parameters", as sent.
        if (query[key] === '' || query[key] === '   ' || (Array.isArray(query[key]) && (query[key] as unknown[]).length === 0)) emptyKeys.push(key);
      }
      let filter: Drawn['filter'];
      if (next() < 0.4) {
        const read = next() < 0.6;
        const column = next() < 0.3 ? (next() < 0.3 ? pick(INHERITED) : word()) : 'name';
        const model = read ? pick(READ_FILTERS) : pick(UNREAD_FILTERS);
        query.filters = next() < 0.5 ? JSON.stringify({ [column]: model }) : { [column]: model };
        filter = { column, model, read };
      }
      queries.push({ query, unknownKeys, emptyKeys, unknownValues, filter, resource: pick([undefined, 'vulnerabilities', 'audit-logs', 'portfolio/projects', 'tasks', ...INHERITED]) });
    }
    const problems: string[] = [];
    for (const locale of ['en', 'fr', 'de', 'es']) {
      const lt = i18n.getFixedT(locale, 'admin') as unknown as Translate;
      const othersLabel = lt('auditLogs.exportParams.others');
      for (const { query, unknownKeys, emptyKeys, unknownValues, resource, filter } of queries) {
        const referencedRecords = Object.fromEntries(idsInText(query).map((item) => [item.toLowerCase(), { ref: 'REF-1', name: 'Named record' }]));
        const display = formatAuditValue(query, 'query', { locale, t: lt, table: 'export', snapshot: { resource, query }, referencedRecords });
        const { plain, raw } = splitParts(display);
        const sent = raw.join('');
        // A list of objects, an object: as compact JSON, never as the text of an object.
        if (sent.includes('[object Object]')) problems.push(`${locale} ${JSON.stringify(query).slice(0, 80)}: [object Object]`);
        const words = (text: string) => new Set(text.split(/[^A-Za-z0-9_]+/));
        for (const key of emptyKeys) if (!sent.includes(`${key}=`)) problems.push(`${locale} ${key}: an empty value not shown as sent`);
        for (const key of unknownKeys) {
          if (!sent.includes(`${key}=`)) problems.push(`${locale} ${key}: not shown as sent`);
          if (words(plain).has(key)) problems.push(`${locale} ${key}: in plain text`);
        }
        for (const [key, value] of Object.entries(unknownValues)) {
          if (!raw.includes(value)) problems.push(`${locale} ${key}=${value}: not shown as sent`);
          if (words(plain).has(value)) problems.push(`${locale} ${key}=${value}: in plain text`);
        }
        // "Other parameters": one line, the last, in the reader's language, when a parameter has no label.
        const lines = display.text.split('\n');
        const others = lines.filter((line) => line.startsWith(othersLabel));
        if (unknownKeys.length + emptyKeys.length > 0 && (others.length !== 1 || !lines[lines.length - 1].startsWith(othersLabel))) problems.push(`${locale} ${JSON.stringify(query).slice(0, 80)}: "${othersLabel}" not the one last line`);
        if (unknownKeys.length + emptyKeys.length === 0 && others.length > 0) problems.push(`${locale} ${JSON.stringify(query).slice(0, 80)}: "${othersLabel}" with no parameter to hold`);
        // Every key sent is in the detail: a line of its own (a filter, one per column), or under "Other parameters".
        // Its two exceptions, the grid's "no filter": `filters` with no column, a column whose model is null (not drawn here).
        const ownLines = display.text === DASH ? 0 : lines.filter((line) => !line.startsWith(othersLabel)).length;
        const keyLines = Object.keys(query).filter((key) => key !== 'filters' && !unknownKeys.includes(key) && !emptyKeys.includes(key)).length + (filter ? 1 : 0);
        if (ownLines !== keyLines) problems.push(`${locale} ${JSON.stringify(query).slice(0, 80)}: ${ownLines} lines for ${keyLines} keys`);
        // A column filter: its column named or shown as sent, the filter read in full or shown as sent.
        if (filter) {
          if (filter.column !== 'name' && (!raw.includes(filter.column) || words(plain).has(filter.column))) problems.push(`${locale} filter column ${filter.column}: not shown as sent`);
          if (filter.column === 'name' && !plain.includes(lt('auditLogs.fields.name'))) problems.push(`${locale} filter column name: not named`);
          if (!filter.read && !sent.includes(JSON.stringify(filter.model))) problems.push(`${locale} ${JSON.stringify(filter.model)}: not shown as sent`);
          if (filter.read && sent.includes(JSON.stringify(filter.model))) problems.push(`${locale} ${JSON.stringify(filter.model)}: read by the server, shown as sent`);
        }
        for (const [key, value] of Object.entries(query)) {
          if (unknownKeys.includes(key) || emptyKeys.includes(key) || key === 'filters') continue;
          if (sent.includes(`${key}=`)) problems.push(`${locale} ${key}: a known parameter shown as sent`);
          if (!(key in unknownValues) && params[key]?.includes(String(value)) && raw.includes(String(value)) && !unknownKeys.some((other) => String(query[other]) === String(value))) problems.push(`${locale} ${key}=${value}: a known value shown as sent`);
        }
        // No stored code in the plain text: every word of a code the query holds sits in the technical style.
        for (const code of [...unknownKeys, ...Object.values(unknownValues)]) if (plain.includes(code)) problems.push(`${locale} ${code}: in plain text`);
      }
      // The fixture's exports, from the real forms: nothing declared falls in the technical style.
      for (const payload of payloads.export ?? []) {
        const query = isObject(payload.after) ? payload.after.query : undefined;
        if (!isObject(query)) continue;
        const referencedRecords = Object.fromEntries(exportNamedIds(query).map((item) => [item, { ref: 'REF-1', name: 'Named record' }]));
        const { raw } = splitParts(formatAuditValue(query, 'query', { locale, t: lt, table: 'export', snapshot: payload.after, referencedRecords, catalogLabel }));
        const asSent = new Set(Object.entries(query).filter(([key]) => EXPORT_VALUES_AS_SENT.has(key)).map(([, item]) => String(item)));
        for (const part of raw) if (!asSent.has(part)) problems.push(`${locale} fixture ${JSON.stringify(query).slice(0, 80)}: ${part}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('says each column filter in the grid\'s grammar by the operator it names, and any other as sent', () => {
    // A guard on the common compiler (`gridFilterForms`, `ag-grid-filtering.ts`): each form the grid writes with
    // the SQL it compiles to. The detail says what was asked; a list with its own reader is not checked here.
    const forms = SERVER_READS.gridFilterForms as Array<{ model: Record<string, unknown>; sql: string; params: Record<string, unknown> }>;
    // What each operator does, written here by hand: the filter types of the grid that offer it, the
    // SQL that does it, and what says it. A form whose SQL does something else is shown as sent.
    const like = (pattern: string) => (form: { params: Record<string, unknown> }) => form.params.p0 === pattern;
    const MEANINGS: Record<string, { types: string[]; sql: RegExp; says: { sign: string } | { word: string } | 'range' | 'values'; params?: (form: { params: Record<string, unknown> }) => boolean }> = {
      equals: { types: ['text', 'number', 'date'], sql: / = (:|CAST)/, says: { sign: '=' } },
      notEqual: { types: ['text', 'number', 'date'], sql: / <> /, says: { sign: '≠' } },
      lessThan: { types: ['number', 'date'], sql: / < (:|CAST)/, says: { sign: '<' } },
      lessThanOrEqual: { types: ['number', 'date'], sql: / <= /, says: { sign: '≤' } },
      greaterThan: { types: ['number', 'date'], sql: / > (:|CAST)/, says: { sign: '>' } },
      greaterThanOrEqual: { types: ['number', 'date'], sql: / >= /, says: { sign: '≥' } },
      inRange: { types: ['number', 'date'], sql: / BETWEEN /, says: 'range' },
      contains: { types: ['text'], sql: /^col ILIKE :p0$/, says: { word: 'contains' }, params: like('%abc%') },
      notContains: { types: ['text'], sql: /^col NOT ILIKE :p0$/, says: { word: 'notContains' }, params: like('%abc%') },
      startsWith: { types: ['text'], sql: /^col ILIKE :p0$/, says: { word: 'startsWith' }, params: like('abc%') },
      endsWith: { types: ['text'], sql: /^col ILIKE :p0$/, says: { word: 'endsWith' }, params: like('%abc') },
      blank: { types: ['text', 'number', 'date'], sql: /(^col|\)) IS NULL$/, says: { word: 'blank' } },
      notBlank: { types: ['text', 'number', 'date'], sql: /(^col|\)) IS NOT NULL$/, says: { word: 'notBlank' } },
      empty: { types: ['date'], sql: /^col IS NULL$/, says: { word: 'blank' } },
      notEmpty: { types: ['date'], sql: /^col IS NOT NULL$/, says: { word: 'notBlank' } },
      include: { types: ['set'], sql: /^col IN \(/, says: 'values' },
      exclude: { types: ['set'], sql: /^NOT COALESCE\(\(col IN \(/, says: 'values' },
    };
    const operatorOf = (model: Record<string, unknown>) => (model.filterType === 'set' ? (model.mode === 'exclude' ? 'exclude' : 'include') : String(model.type));
    const applied = forms.filter((form) => {
      const meaning = Object.prototype.hasOwnProperty.call(MEANINGS, operatorOf(form.model)) ? MEANINGS[operatorOf(form.model)] : undefined;
      return !!meaning && meaning.types.includes(String(form.model.filterType)) && meaning.sql.test(form.sql) && (meaning.params?.(form) ?? true);
    });
    // Every operator the grid offers compiles as it names.
    for (const [operator, meaning] of Object.entries(MEANINGS)) {
      for (const type of meaning.types) expect(applied.some((form) => form.model.filterType === type && operatorOf(form.model) === operator), `${type} ${operator}`).toBe(true);
    }
    // A model is one of these forms when it has exactly a form's fields, each value of the form's
    // kind: null, a number, a date of the grid, a text with no space around, a list of such texts.
    const clean = (value: unknown) => typeof value === 'string' && value !== '' && value === value.trim();
    const sameKind = (sent: unknown, form: unknown, key: string) => {
      if (form === null) return sent === null;
      if (typeof form === 'number') return typeof sent === 'number' && /^-?\d+(\.\d+)?$/.test(String(sent));
      if (Array.isArray(form)) return Array.isArray(sent) && sent.length > 0 && sent.every(clean);
      if (key === 'dateFrom' || key === 'dateTo') return typeof sent === 'string' && /^\d{4}-\d{2}-\d{2}( 00:00:00)?$/.test(sent) && calendarDay(sent.slice(0, 10));
      return typeof form === 'string' && (key === 'mode' || key === 'filterType' || key === 'type' ? sent === form : clean(sent));
    };
    const formOf = (model: Record<string, unknown>) => applied.find((form) => {
      const keys = Object.keys(form.model).sort();
      return keys.join() === Object.keys(model).sort().join() && keys.every((key) => sameKind(model[key], form.model[key], key));
    });
    const normal = (text: string) => text.replace(/[  ]/g, ' ').replace(/ :/g, ':');
    const problems: string[] = [];
    const check = (locale: string, model: unknown) => {
      const lt = i18n.getFixedT(locale, 'admin') as unknown as Translate;
      const display = formatAuditValue({ filters: JSON.stringify({ name: model }) }, 'query', { locale, t: lt, table: 'export', snapshot: { resource: 'contracts' } });
      const { raw } = splitParts(display);
      // A column whose model is null: the grid's "no filter", no line.
      if (model === null) {
        if (display.text !== DASH) problems.push(`${locale} null: "${display.text}", expected no line`);
        return;
      }
      const form = model && typeof model === 'object' && !Array.isArray(model) ? formOf(model as Record<string, unknown>) : undefined;
      if (!form) {
        if (raw.join('') !== JSON.stringify(model)) problems.push(`${locale} ${JSON.stringify(model)}: not as sent (${display.text})`);
        return;
      }
      const sent = model as Record<string, unknown>;
      const meaning = MEANINGS[operatorOf(sent)];
      const grid = GRID_WORDS[locale];
      const word = (key: string) => (i18n.exists(`grid:${key}`, { lng: locale }) ? i18n.getFixedT(locale, 'grid')(key) : grid[key]);
      const say = (key: string) => {
        const value = sent[key];
        if (typeof value === 'number') return value.toLocaleString(locale, { maximumFractionDigits: 20 });
        if (key === 'dateFrom' || key === 'dateTo') return formatShortDate(String(value).slice(0, 10), locale);
        return String(value);
      };
      const values = Object.keys(sent).filter((key) => !['filterType', 'type', 'mode'].includes(key) && sent[key] !== null);
      const said = meaning.says === 'values' ? `${sent.mode === 'exclude' ? '≠ ' : ''}${(sent.values as string[]).join(', ')}`
        : meaning.says === 'range' ? `${say(values[0])} – ${say(values[1])}`
        : [('sign' in meaning.says ? meaning.says.sign : word(meaning.says.word)), ...values.map(say)].join(' ');
      const expected = `${lt('auditLogs.fields.name')}: ${said}`;
      if (normal(display.text) !== normal(expected) || raw.length > 0) problems.push(`${locale} ${JSON.stringify(model)}: "${display.text}", expected "${expected}"`);
    };
    // The forms themselves, then forms drawn askew: a field too many or missing, an empty or padded
    // value, a value of another kind, no filter type, another operator, set values blank or null.
    let seed = 7;
    const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
    const operators = [...new Set(forms.map((form) => String(form.model.type ?? 'set')))];
    const askew = (base: Record<string, unknown>): unknown => {
      const model: Record<string, unknown> = { ...base };
      const keys = Object.keys(model);
      const key = pick(keys);
      switch (Math.floor(next() * 9)) {
        case 0: model[pick(['zqextra', 'value', 'filterTo', 'dateTo', 'mode', 'type'])] = pick<unknown>([1, 'x', null, true]); break;
        case 1: delete model[key]; break;
        case 2: model[key] = pick<unknown>(['', '   ', ' abc', 'abc ']); break;
        case 3: model[key] = pick<unknown>([42, '42', '5000', true, ['abc'], { a: 1 }, null]); break;
        case 4: delete model.filterType; break;
        case 5: model.type = pick(operators); break;
        case 6: model.filterType = pick(['text', 'number', 'date', 'set']); break;
        case 7: if (Array.isArray(model.values)) model.values = pick<unknown[]>([[''], [null], [], ['', 'Acme'], ['Acme', null], [' Acme'], [1]]);
          // Decimals, very small and very large numbers, days the calendar has and has not.
          else if (typeof model.dateFrom === 'string') model.dateFrom = pick(['2024-02-29 00:00:00', '2026-02-30 00:00:00', '2026-13-45 00:00:00', '2026-01-31 10:00:00', '2026-01-31']);
          else if (typeof model.filter === 'number') model.filter = pick([0.5, 1234.5, 0.000001, -5, 1e-21, 1.5e-20, 1e21]);
          else model.filter = pick<unknown>(['Acme', 7]);
          break;
        default: return base;
      }
      return model;
    };
    const drawn: unknown[] = [...forms.map((form) => form.model)];
    for (let index = 0; index < 400; index += 1) drawn.push(askew(pick(forms).model));
    drawn.push('', null, [], [1, 2], 'abc', { filterType: 'number', type: 'empty' }, { type: 'set', values: ['Acme', 'Beta'] });
    for (const locale of ['en', 'fr', 'de', 'es']) for (const model of drawn) check(locale, model);
    expect(problems).toEqual([]);
  });

  it('names the writer of every payload', () => {
    for (const [table, list] of Object.entries(payloads)) {
      expect(list.length, table).toBeGreaterThan(0);
      for (const payload of list) {
        // A writer of the sources is its file and function (`audit-writer-anchors.spec.ts` checks it); a former one keeps the line it had.
        if (payload.legacy === undefined) expect(payload.writer, table).toMatch(/^[a-z0-9_/.-]+\.ts#[\w.$]+$/);
        else {
          expect(payload.writer, table).toMatch(/^[a-z0-9_/.-]+\.ts:\d+$/);
          expect(payload.legacy, `${table}: the commit that removed its writer`).toMatch(/^[0-9a-f]{9}$/);
        }
      }
    }
  });

  it('holds object payloads only for the tables the record history presents', () => {
    // The detail presents as the History tab only a payload its field table cannot read: an object
    // payload of a history table reads as fields, so the fixture holds it like any other.
    const labels = HISTORY_LABELS;
    for (const [table, list] of Object.entries(payloads).filter(([name]) => labels.has(name))) {
      for (const payload of list) expect([payload.before, payload.after].every((side) => side === null || isObject(side)), table).toBe(true);
    }
  });

  it('labels every field the record history declares', () => {
    const problems: string[] = [];
    for (const [table, fields] of Object.entries(HISTORY_FIELDS)) {
      const after = Object.fromEntries(Object.keys(fields).map((field) => [field, 'Some text']));
      for (const row of auditFields({ action: 'create', table_name: table, before_json: null, after_json: after }).rows) {
        if (!row.path && auditRowLabel(row, t, undefined, table) === row.key) problems.push(`${table}.${row.key}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('fails a raw key, a raw code, a payload that is not an object and a set of ids', () => {
    const one = (before: unknown, after: unknown) => unread('some_new_table', { writer: 'x.ts:1', action: 'update', before, after });
    expect(one({ some_raw_key: 'a' }, { some_raw_key: 'b' })).toContain('some_new_table.some_raw_key: key');
    expect(one({ status: 'x' }, { status: 'some_raw_code' })).toContain('some_new_table.status=some_raw_code: code');
    expect(one({ owner_ref: null }, { owner_ref: '11111111-1111-4111-8111-111111111111' })).toContain('some_new_table.owner_ref: identifier');
    // A list of ids reads as the page's cell reads it, whole: never an id shown.
    expect(one({ company_ids: [] }, { company_ids: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] }))
      .toEqual(['some_new_table.company_ids: identifier']);
    // Free text that reads as an id (a subnet's description) is no forgotten id; its location is named.
    expect(unread('tenants', {
      writer: 'x.ts:1', action: 'update', before: { subnets: [] },
      after: { subnets: [{ location_id: '11111111-1111-4111-8111-111111111111', cidr: '10.0.0.0/24', description: '22222222-2222-4222-8222-222222222222' }] },
    })).toEqual([]);
    // The ids the server names are read from its lists, so a field it stops naming fails here.
    for (const field of ['ai_adapter_configs.site_map', 'ai_adapter_configs.cluster_map', 'portfolio_team_member_configs.team_id', 'portfolio_teams.parent_id']) {
      expect(SERVER_NAMED.has(field), field).toBe(true);
    }
    expect(unread('notification_preferences', { writer: 'x.ts:1', action: 'update', before: { weekly_review_day: 1 }, after: { weekly_review_day: 42 } }))
      .toContain('notification_preferences.weekly_review_day=42: code');
    // A code with a digit, a code or a raw key inside an element of a list, and JSON anywhere.
    expect(one({ status: 'x' }, { status: 'tier1' })).toContain('some_new_table.status=tier1: code');
    expect(one({ things: [] }, { things: [{ foo_bar: 'a' }, { foo_bar: 'b' }] })).toEqual(expect.arrayContaining([
      'some_new_table.things=a: code', 'some_new_table.things.foo_bar: key',
    ]));
    expect(one({ things: [] }, { things: [{ note: 'Free text', meta: { x: 1 } }] })).not.toContain('some_new_table.things: json');
    expect(one({ notes: null }, { notes: 'See {"a":1}' })).toContain('some_new_table.notes: json');
    expect(one(null, ['11111111-1111-4111-8111-111111111111'])).toEqual(['some_new_table: raw payload']);
    expect(one(null, { ids: ['11111111-1111-4111-8111-111111111111'] })).toEqual(['some_new_table: raw payload']);
  });
});
