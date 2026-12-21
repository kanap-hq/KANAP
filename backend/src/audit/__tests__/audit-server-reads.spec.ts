// @database-spec: reads the columns of the migrated schema (no tenant row).
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import dataSource from '../../data-source';
import { EnvironmentTypes, UsersModes } from '../../applications/dto/create-application.dto';
import { ENVIRONMENTS as ASSET_ENVIRONMENTS } from '../../assets/services/assets-base.service';
import { BUSINESS_PROCESS_TYPES } from '../../business-processes/business-process-tree';
import { COMPLIANCE_STATES, CONTRACT_COMPLIANCE_REQUIREMENTS } from '../../contracts/contract-compliance';
import { IntegrationRouteTypes } from '../../interfaces/dto/create-interface.dto';
import { CATALOG_USAGE } from '../../it-ops-settings/catalog-usage';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { ProjectOrigins, ProjectSchedulingModes, ProjectStatuses } from '../../portfolio/dto/create-project.dto';
import { ALLOCATION_DRIVERS, ALLOCATION_METHODS } from '../../spend/allocation-save';
import { auditTableOf } from '../../spend/budget-nature';
import { ROUND_INPUT_CALCULATION_DECIMALS, ROUND_INPUT_REWRITTEN_LISTS } from '../../spend/round-inputs.util';
import { COPIED_LINK_FAMILIES, EXPORT_QUERY_REFERENCES, auditReferenceIds, auditServerNamedFields } from '../audit-references';
import { REFERENCE_FAMILIES } from '../record-history/families';
import { EXPORT_PARAM_VALUES, exportRouteParams, gridFilterForms, mergeDeclarations } from './audit-export-params';
import { RECORD_HISTORY, type RecordHistoryRecord } from '../record-history.inventory';
import { HISTORY_FIELDS } from '../record-history/fields';
import { ACCOUNT_TYPE_LABELS, ENABLED_STATUS_LABELS, MILESTONE_STATUS_LABELS, PHASE_STATUS_LABELS, RISK_MODE_LABELS, TOPOLOGY_LABELS, USER_STATUS_LABELS } from '../../ai/ai-code-names';
import { TASK_RELATED_FAMILIES } from '../record-history/records/tasks';
import { BILLING_FREQUENCY_LABELS, REQUEST_STATUS_LABELS } from '../../ai/import/ai-import-code-labels';
import { PRIORITY_LEVELS, TASK_STATUSES } from '../../tasks/task.entity';
import { TENANT_PURGE_TABLES } from '../../admin/tenants/tenant-purge.inventory';
import { COPIED_LINKS } from '../../spend/budget-line-type-change.service';

/**
 * What the server reads of an audit entry, as the web app's coverage test of the audit log detail
 * needs it (`frontend/src/lib/audit/auditDetailCoverage.test.ts`): the labels the record history
 * presents, the fields each label declares with the family a field names, the kind of each field
 * as its column stores it, and the fields outside the history whose ids the server names. The file
 * is written here from the evaluated declarations (spreads, shared constants and all) and from the
 * migrated schema, never from the sources' text. A change of either fails here until the file is
 * written again: `WRITE_AUDIT_SERVER_READS=1 npx ts-node src/audit/__tests__/audit-server-reads.spec.ts`.
 *
 * A field's kind: `reference` (an id of the declared family, or a list of them: `references`),
 * `id` (an id no family names), `boolean`, `date`, `integer`, `decimal` (a numeric column, stored as
 * a decimal string), `code` (a text column whose values a check, an enumerated type or a
 * declaration of the server lists, with those values: `textCodes`; `codes` for a list of them), `text`, `json`, or `payload` (a
 * key the writers add beside the columns: no column gives its form, so only a real writer does).
 *
 * It also writes the lists whose writer writes them again whole with new ids
 * (`audit-rewritten-lists.json`, read by the detail itself to pair their elements by content).
 */

const FILE = backendPath('..', 'frontend', 'src', 'lib', 'audit', '__fixtures__', 'audit-server-reads.json');
const REWRITTEN_FILE = backendPath('..', 'frontend', 'src', 'lib', 'audit', 'audit-rewritten-lists.json');
const DECIMALS_FILE = backendPath('..', 'frontend', 'src', 'lib', 'audit', 'audit-decimal-fields.json');

/** The sources of the server, specs, tests and migrations aside (paths relative to `src/`). */
function sourceFiles(): string[] {
  return (fs.readdirSync(backendPath('src'), { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !/(^|\/)(__tests__|migrations)\//.test(file));
}

/** The table names the sources write to the audit log as literals (`table: '…'` beside an `action`, a `linkTable`). */
function writtenTables(): string[] {
  const names = new Set<string>();
  for (const file of sourceFiles()) {
    const source = fs.readFileSync(backendPath('src', file), 'utf8');
    for (const match of source.matchAll(/\btable:\s*'([a-z_]+)'\s*,[^{}]{0,400}?\baction\s*[:,}]/g)) names.add(match[1]);
    for (const match of source.matchAll(/\blinkTable:\s*'([a-z_]+)'/g)) names.add(match[1]);
  }
  return [...names].sort();
}

/**
 * The actions the sources write to the audit log as literals: the `action` of an audit entry, and
 * the actions the onboarding and trial mail writers pass as an argument (`'onboarding.mode_chosen'`).
 */
function writtenActions(): string[] {
  const actions = new Set<string>();
  for (const file of sourceFiles()) {
    const source = fs.readFileSync(backendPath('src', file), 'utf8');
    for (const match of source.matchAll(/\btable:\s*[A-Za-z_.']+\s*,[^{}]{0,400}?\baction:\s*'([a-z_.]+)'/g)) actions.add(match[1]);
    for (const match of source.matchAll(/\baudit\([^()]*?'((?:onboarding|trial)\.[a-z_]+)'/g)) actions.add(match[1]);
  }
  return [...actions].sort();
}

/**
 * Columns and tables retired by migration 1856470000000, still read in the history: the CAPEX
 * criteria of `spend_items` with their codes, and the one dropped table without a CAPEX label.
 */
const RETIRED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  'spend_items.ppe_type': ['hardware', 'software'],
  'spend_items.investment_type': ['business_growth', 'capacity', 'conformity', 'other', 'productivity', 'replacement', 'security'],
  'spend_items.priority': ['high', 'low', 'mandatory', 'medium'],
};
const RETIRED_TABLES: Readonly<Record<string, string>> = { capex_version_totals: 'spend_version_totals' };
/** Two dropped link tables named their line `capex_item_id`, which their twins name `spend_item_id`. */
const RETIRED_LINE_COLUMN_LABELS = new Set(['application_capex_items', 'asset_capex_items']);

/** The column of its physical table that a field of a label reads (null: none). */
function columnOf(label: string, field: string): string | null {
  if (!RETIRED_LINE_COLUMN_LABELS.has(label)) return field;
  if (field === 'capex_item_id') return 'spend_item_id';
  return field === 'spend_item_id' ? null : field;
}

/** An audit label of a table: its own name, and its CAPEX label for a budget table. */
function labelsOf(table: string): string[] {
  try {
    const label = auditTableOf('capex', table);
    return label === table ? [table] : [table, label];
  } catch {
    return [table];
  }
}

/** The labels of the dropped tables that a table stands for: its CAPEX label, and a retired table it replaces. */
function droppedLabelsOf(table: string): string[] {
  const retired = Object.keys(RETIRED_TABLES).filter((label) => RETIRED_TABLES[label] === table);
  return [...labelsOf(table).filter((label) => label !== table), ...retired];
}

/**
 * The fields an entry stores as decimal strings (`<label>.<field>`), which the detail reads as
 * numbers: every numeric column of a table, under each of its labels; the costed lines' columns
 * under their round input, whose entry holds them; the decimals of a round input's calculation.
 * A text that only looks like a decimal (a version, a firmware, a reference) is none of them.
 */
function decimalFields(columns: Column[]): string[] {
  const out = new Set<string>();
  const numeric = columns.filter((column) => ['numeric', 'double precision', 'real'].includes(column.data_type));
  for (const column of numeric) {
    const holder = column.table === 'spend_round_input_lines' ? 'spend_round_inputs' : column.table;
    // A dropped `capex_*` table stored its own columns under its own name.
    for (const label of new Set([...labelsOf(holder), ...droppedLabelsOf(column.table)])) out.add(`${label}.${column.column}`);
  }
  for (const label of labelsOf('spend_round_inputs')) for (const key of ROUND_INPUT_CALCULATION_DECIMALS) out.add(`${label}.${key}`);
  return [...out].sort();
}

/** The budget tables with a CAPEX label, and those labels (`auditTableOf`). */
function capexLabels(tables: Set<string>): string[] {
  const out = new Set<string>();
  for (const table of tables) {
    try {
      const label = auditTableOf('capex', table);
      if (label !== table) out.add(table).add(label);
    } catch {
      // Not a budget table.
    }
  }
  return [...out].sort();
}

/** The labels of a round input (OPEX and CAPEX) with the lists its writer rewrites. */
function rewrittenLists(): string[] {
  const labels = [auditTableOf('opex', 'spend_round_inputs'), auditTableOf('capex', 'spend_round_inputs')];
  return labels.flatMap((label) => ROUND_INPUT_REWRITTEN_LISTS.map((list) => `${label}.${list}`)).sort();
}

/**
 * Text columns that hold the codes of a list the server declares outside the schema (`<table>.<column>`
 * of the physical table): a DTO's or a service's list of values.
 */
const DECLARED_CODES: Readonly<Record<string, readonly string[]>> = {
  'applications.environment': EnvironmentTypes,
  'app_instances.environment': EnvironmentTypes,
  'assets.environment': ASSET_ENVIRONMENTS,
  'applications.users_mode': UsersModes,
  'spend_versions.allocation_method': ALLOCATION_METHODS,
  'spend_versions.allocation_driver': ALLOCATION_DRIVERS,
  'business_processes.process_type': BUSINESS_PROCESS_TYPES,
  'contract_compliance_items.requirement': CONTRACT_COMPLIANCE_REQUIREMENTS,
  'contract_compliance_items.state': COMPLIANCE_STATES,
  'interfaces.integration_route_type': IntegrationRouteTypes,
  'portfolio_projects.origin': ProjectOrigins,
  'portfolio_projects.scheduling_mode': ProjectSchedulingModes,
  'portfolio_projects.status': ProjectStatuses,
  // The lists the import and the assistant name in four languages, and the entity's own lists.
  'contracts.billing_frequency': Object.keys(BILLING_FREQUENCY_LABELS.en),
  'portfolio_project_milestones.status': Object.keys(MILESTONE_STATUS_LABELS.en),
  'portfolio_project_phases.status': Object.keys(PHASE_STATUS_LABELS.en),
  'portfolio_requests.status': Object.keys(REQUEST_STATUS_LABELS.en),
  'tasks.priority_level': Object.keys(PRIORITY_LEVELS),
  'tasks.status': TASK_STATUSES,
  'tasks.related_object_type': Object.keys(TASK_RELATED_FAMILIES),
  'connections.topology': Object.keys(TOPOLOGY_LABELS.en),
  'connections.risk_mode': Object.keys(RISK_MODE_LABELS.en),
  'users.status': Object.keys(USER_STATUS_LABELS.en),
  'users.external_auth_provider': Object.keys(ACCOUNT_TYPE_LABELS.en),
  'applications.status': Object.keys(ENABLED_STATUS_LABELS.en),
  'app_instances.status': Object.keys(ENABLED_STATUS_LABELS.en),
  'interface_bindings.environment': EnvironmentTypes,
  'interface_instances.environment': EnvironmentTypes,
};

/**
 * Text columns whose codes no declaration of the server lists (a type union of an entity at most):
 * the values found once in the audit entries of the development workspaces, read only, each a code
 * a screen names. A value the detail cannot name fails the web app's coverage test.
 */
const SURVEYED_CODES: Readonly<Record<string, readonly string[]>> = {
  'users.locale': ['de', 'en', 'es', 'fr'],
  'interface_legs.from_role': ['middleware', 'source', 'target'],
  'interface_legs.to_role': ['middleware', 'source', 'target'],
  'interface_legs.leg_type': ['direct', 'extract', 'load', 'transform'],
  'task_time_entries.category': ['business', 'it'],
};

/**
 * The codes of every text column that holds codes: the shipped values of each IT settings catalog at
 * every column its usage count reads (`CATALOG_USAGE`), then the declared and the surveyed lists.
 */
async function textCodes(): Promise<Map<string, TextCodes>> {
  const service = new ItOpsSettingsService(undefined as any, undefined as any, undefined as any);
  const shipped = await (service as any).getMetadataSettings({ id: null, metadata: {} }, { manager: dataSource.manager }) as Record<string, unknown>;
  const out = new Map<string, TextCodes>();
  for (const [list, sources] of Object.entries(CATALOG_USAGE)) {
    const options = (Array.isArray(shipped[list]) ? shipped[list] as Array<{ code?: unknown; label?: unknown }> : [])
      .filter((option): option is { code: string; label?: unknown } => typeof option.code === 'string');
    if (options.length === 0) continue;
    const labels = Object.fromEntries(options.map((option) => [option.code, typeof option.label === 'string' ? option.label : option.code]));
    for (const source of sources) {
      for (const predicate of source.predicates) {
        if ('table' in predicate && 'column' in predicate) {
          out.set(`${predicate.table}.${predicate.column}`, { values: options.map((option) => option.code), catalog: list, labels });
        }
      }
    }
  }
  // The retired input still occurs in historical entries.
  out.set('interface_instances.lifecycle', out.get('interfaces.lifecycle')!);
  for (const [field, codes] of [...Object.entries(DECLARED_CODES), ...Object.entries(SURVEYED_CODES), ...Object.entries(RETIRED_COLUMNS)]) out.set(field, { values: [...codes] });
  return out;
}

type Column = { table: string; column: string; data_type: string; udt_name: string };
type FieldKind = { kind: string; family?: string; values?: string[]; catalog?: string; labels?: Record<string, string> };
/** The codes of a text column; for an IT settings catalog, the list and its shipped labels, as the screens name them. */
type TextCodes = { values: string[]; catalog?: string; labels?: Record<string, string> };

function sorted<T>(entries: Array<[string, T]>): Record<string, T> {
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** The values a check lists for a column (`col = ANY (ARRAY['a'::text, ...])`, `col IN (...)`). */
function checkedValues(definition: string): { column: string; values: string[] } | null {
  const match = /^CHECK \(\(\(?(\w+)\)?(?:::text)? = ANY \(\(?ARRAY\[(.*)\]\)?(?:::text\[\])?\)\)\)$/.exec(definition.trim());
  if (!match) return null;
  const values = [...match[2].matchAll(/'((?:[^']|'')*)'::(?:text|character varying)/g)].map((value) => value[1].replace(/''/g, "'"));
  return values.length > 0 ? { column: match[1], values } : null;
}

/** The physical table of an audit label: its own, or the budget table whose CAPEX label it is. */
function physicalTable(label: string, tables: Set<string>): string | null {
  if (tables.has(label)) return label;
  if (RETIRED_TABLES[label]) return RETIRED_TABLES[label];
  for (const table of tables) {
    try {
      if (auditTableOf('capex', table) === label) return table;
    } catch {
      // Not a table with a CAPEX label.
    }
  }
  return null;
}

function kindOf(column: Column | undefined, family: string | null, codes: Map<string, string[]> | undefined, enums: Map<string, string[]>, declared?: TextCodes): FieldKind {
  if (!column) return { kind: 'payload', ...(family ? { family } : {}) };
  const values = codes?.get(column.column) ?? enums.get(column.udt_name) ?? declared?.values;
  const catalog = declared?.catalog ? { catalog: declared.catalog, labels: sorted(Object.entries(declared.labels ?? {})) } : {};
  if (column.data_type === 'uuid') return family ? { kind: 'reference', family } : { kind: 'id' };
  if (column.udt_name === '_uuid') return family ? { kind: 'references', family } : { kind: 'ids' };
  if (column.data_type === 'boolean') return { kind: 'boolean' };
  if (column.data_type === 'date' || column.data_type.startsWith('timestamp')) return { kind: 'date' };
  if (['integer', 'bigint', 'smallint'].includes(column.data_type)) return { kind: 'integer' };
  if (['numeric', 'double precision', 'real'].includes(column.data_type)) return { kind: 'decimal' };
  if (values && column.udt_name === '_text') return { kind: 'codes', values: [...values].sort(), ...catalog };
  if (values) return { kind: 'code', values: [...values].sort(), ...catalog };
  if (['text', 'character varying', 'character'].includes(column.data_type)) return { kind: 'text' };
  if (column.data_type === 'jsonb' || column.data_type === 'json') return { kind: 'json' };
  return { kind: column.udt_name };
}

async function serverReads() {
  const columns: Column[] = [
    ...await dataSource.query(
      `SELECT table_name AS table, column_name AS column, data_type, udt_name
         FROM information_schema.columns WHERE table_schema = 'public'`,
    ),
    ...Object.keys(RETIRED_COLUMNS).map((field) => {
      const [table, column] = field.split('.');
      return { table, column, data_type: 'text', udt_name: 'text' };
    }),
  ];
  const checks: Array<{ table: string; definition: string }> = await dataSource.query(
    `SELECT t.relname AS table, pg_get_constraintdef(c.oid) AS definition
       FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE c.contype = 'c' AND n.nspname = 'public'`,
  );
  const enumRows: Array<{ name: string; value: string }> = await dataSource.query(
    `SELECT t.typname AS name, e.enumlabel AS value FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid ORDER BY e.enumsortorder`,
  );
  const tables = new Set(columns.map((column) => column.table));
  const byTable = new Map<string, Map<string, Column>>();
  for (const column of columns) byTable.set(column.table, (byTable.get(column.table) ?? new Map()).set(column.column, column));
  const codes = new Map<string, Map<string, string[]>>();
  for (const check of checks) {
    const listed = checkedValues(check.definition);
    if (listed) codes.set(check.table, (codes.get(check.table) ?? new Map()).set(listed.column, listed.values));
  }
  const enums = new Map<string, string[]>();
  for (const row of enumRows) enums.set(row.name, [...(enums.get(row.name) ?? []), row.value]);

  const declared = await textCodes();
  const records = Object.values(RECORD_HISTORY) as RecordHistoryRecord[];
  const labels = [...new Set(records.flatMap((record) => [...record.auditLabels, ...Object.keys(record.children)]))].sort();
  const historyFieldKinds = sorted(Object.entries(HISTORY_FIELDS).map(([label, fields]) => {
    const table = physicalTable(label, tables);
    const tableColumns = table ? byTable.get(table) : undefined;
    return [label, sorted(Object.entries(fields).map(([field, rule]) => {
      const column = columnOf(label, field);
      return [
        field,
        kindOf(column ? tableColumns?.get(column) : undefined, rule.family ?? null, table ? codes.get(table) : undefined, enums, table && column ? declared.get(`${table}.${column}`) : undefined),
      ];
    }))];
  }));
  return {
    decimals: decimalFields(columns),
    reads: {
      historyLabels: labels,
      historyFields: sorted(Object.entries(HISTORY_FIELDS).map(([label, fields]) => [
        label,
        sorted(Object.entries(fields).map(([field, rule]) => [field, rule.family ?? null])),
      ])),
      historyFieldKinds,
      serverNamedFields: auditServerNamedFields(),
      // An export's parameters that hold ids, and the families a column filter `<family>_id` names.
      exportQueryParams: Object.keys(EXPORT_QUERY_REFERENCES).sort(),
      // Every parameter an export route reads, with the values of its closed list (null: typed or picked).
      exportParams: Object.fromEntries(Object.keys(EXPORT_PARAM_VALUES).sort().map((key) => [key, EXPORT_PARAM_VALUES[key]])),
      referenceFamilies: Object.keys(REFERENCE_FAMILIES).sort(),
      // A guard on the common filter compiler: the grid's filter forms with their SQL.
      gridFilterForms: gridFilterForms(),
      writtenTables: writtenTables(),
      writtenActions: writtenActions(),
      capexLabels: capexLabels(tables),
      // The tables a workspace reset empties: its entry counts the rows of each, by table name (the
      // entries written before 1856470000000 count the dropped `capex_*` tables too).
      purgedTables: [...new Set<string>([...TENANT_PURGE_TABLES, ...TENANT_PURGE_TABLES.flatMap(droppedLabelsOf)])].sort(),
    },
    labelsWithoutTable: Object.keys(HISTORY_FIELDS).filter((label) => !physicalTable(label, tables)),
  };
}

async function main() {
  await dataSource.initialize();
  try {
    const { reads, decimals } = await serverReads();
    const written = `${JSON.stringify(reads, null, 2)}\n`;
    const rewritten = `${JSON.stringify(rewrittenLists(), null, 2)}\n`;
    const decimalText = `${JSON.stringify(decimals, null, 2)}\n`;
    if (process.env.WRITE_AUDIT_SERVER_READS === '1') {
      fs.writeFileSync(FILE, written);
      fs.writeFileSync(REWRITTEN_FILE, rewritten);
      fs.writeFileSync(DECIMALS_FILE, decimalText);
    }

    // The evaluated declarations hold what a reading of the text missed: the fields a label takes
    // from a shared constant (`...OPERATION_FIELDS`), and the families the server names.
    for (const label of ['spend_items', 'capex_items', 'spend_versions', 'spend_allocations']) {
      assert.ok(reads.historyFields[label] && 'sourceColumn' in reads.historyFields[label], `${label}: the operation fields`);
    }
    assert.equal(reads.historyFields.spend_items.supplier_id, 'supplier');
    for (const field of ['ai_adapter_configs.site_map', 'portfolio_teams.parent_id', 'tasks.related_object_id', 'spend_round_inputs.version_id']) {
      assert.ok(reads.serverNamedFields.includes(field), field);
    }
    // Every label the history declares fields for is one it presents.
    assert.deepEqual(Object.keys(reads.historyFields).filter((label) => !reads.historyLabels.includes(label)), []);
    // The kinds come from the columns: a CAPEX label reads its budget table, a check lists its codes.
    assert.deepEqual(reads.historyFieldKinds.capex_items.supplier_id, { kind: 'reference', family: 'supplier' });
    assert.equal(reads.historyFieldKinds.spend_versions.is_approved.kind, 'boolean');
    assert.deepEqual(reads.historyFieldKinds.spend_item_contacts.origin, { kind: 'code', values: ['manual', 'supplier'] });
    assert.equal(reads.historyFieldKinds.spend_items.operation.kind, 'payload');
    assert.deepEqual(checkedValues("CHECK ((status = ANY (ARRAY['open'::text, 'done'::text])))"), { column: 'status', values: ['open', 'done'] });
    assert.deepEqual(checkedValues("CHECK (((kind)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])))"), { column: 'kind', values: ['a', 'b'] });

    // The fixture's writers are checked function by function in audit-writer-anchors.spec.ts.
    // The parameters the export routes read, from their code: each one declared, with its values.
    const exportRoutes = exportRouteParams();
    assert.deepEqual(exportRoutes.unread, [], 'every report export\'s keys are read from the code');
    // A route that hands its whole query to a function of another file: what that function reads is read too.
    assert.deepEqual(exportRoutes.unresolved, [], 'every function a route hands its query to is read');
    assert.ok(exportRoutes.followed.length >= 60, `the functions the routes hand their query to are followed (${exportRoutes.followed.length})`);
    for (const key of ['consolidationStatus', 'q_tables', 'involvedUserId', 'ownerUserId', 'alerts', 'exploited', 'estate', 'budget_column', 'limit']) {
      assert.ok(key in exportRoutes.params, `${key}: read by the function an export route hands its query to`);
    }
    // A parameter with a closed list keeps it when another source names it as a record, and two lists for one parameter fail.
    assert.deepEqual(EXPORT_PARAM_VALUES.group, ['costCenter', 'item', 'supplier']);
    // The column filters the server reads, from its code.
    const grid = new Map(gridFilterForms().map((form) => [`${form.model.filterType}:${form.model.type ?? form.model.mode ?? ''}`, form.sql]));
    assert.equal(grid.get('number:lessThan'), 'col < :p0');
    assert.equal(grid.get('date:empty'), 'col IS NULL');
    assert.equal(grid.get('set:exclude'), 'NOT COALESCE((col IN (:...p0)), FALSE)');
    // Only a date reads `empty`: on a text or a number it is the default operator, `contains`.
    for (const form of ['number:empty', 'text:notEmpty']) assert.equal(grid.get(form), 'col ILIKE :p0', form);
    assert.deepEqual(mergeDeclarations({ a: { k: ['x'] }, b: { k: null } }), { k: ['x'] });
    assert.deepEqual(mergeDeclarations({ a: { k: null }, b: { k: ['x'] } }), { k: ['x'] });
    assert.throws(() => mergeDeclarations({ a: { k: ['x'] }, b: { k: ['y'] } }), /k: a and b declare different lists/);
    assert.ok(exportRoutes.routes.length >= 49, `the export routes are found (${exportRoutes.routes.length})`);
    assert.deepEqual(Object.keys(exportRoutes.params).filter((key) => !(key in EXPORT_PARAM_VALUES)), [], 'every parameter an export route reads is declared in EXPORT_PARAM_VALUES');
    for (const key of ['groupBy', 'months', 'orientation', 'selections', 'metrics', 'view', 'pairs', 'group', 'yearGrouping', 'capacityMode', 'statuses', 'showUnused', 'hiddenCategories']) {
      assert.ok(key in exportRoutes.params, `${key}: read by an export route`);
    }
    // The families of what a dated type change copies, as its writer names them: each one named by the server.
    assert.deepEqual(Object.keys(COPIED_LINK_FAMILIES).sort(), COPIED_LINKS.map((link) => link.key).sort());
    // The ids an export's parameters hold are asked of their families and settings.
    const [axisId, valueId, teamId, companyId, projectId] = ['1a', '2b', '3c', '4d', '5e'].map((tag) => `${tag}${tag}${tag}${tag}-0000-4000-8000-000000000000`);
    const exportIds = auditReferenceIds({
      table_name: 'export', record_id: null, before_json: null,
      after_json: { query: { analytics: `${axisId}:${valueId},${axisId}:none`, companyId, teamIds: teamId, related_object_type: 'project', related_object_id: projectId, other: companyId, filters: JSON.stringify({ company_id: { filterType: 'set', values: [companyId] } }) } },
    });
    assert.deepEqual(Object.fromEntries([...exportIds.entries()].map(([family, values]) => [family, [...values]])), {
      analytics_axis: [axisId], analytics_category: [valueId], company: [companyId], project: [projectId],
    });
    // Their ids are asked of their families, so that a reader who may not read one sees how many only.
    const copiedId = '7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a';
    const copiedIds = auditReferenceIds({
      table_name: 'capex_items', record_id: null, before_json: null,
      after_json: { copied: { contacts: { count: 1, items: [{ id: copiedId, name: 'Con Tact' }] }, unknown: { count: 1, items: [{ id: copiedId }] } } },
    });
    assert.deepEqual([...copiedIds.entries()].map(([family, values]) => [family, [...values]]), [['contact', [copiedId]]]);
    assert.ok(reads.writtenTables.includes('suppliers') && reads.capexLabels.includes('capex_items'));
    // The scans see the literal names, the link tables, the CAPEX labels and the actions passed as an argument.
    for (const name of ['notification_preferences', 'tenants_plan', 'coa_template_accounts', 'incident_assets']) assert.ok(reads.writtenTables.includes(name), name);
    for (const action of ['update', 'onboarding.mode_chosen', 'onboarding.angle_chosen', 'trial.mails_unsubscribed']) assert.ok(reads.writtenActions.includes(action), action);

    // A text column takes its codes from the IT settings, a declaration, or the survey.
    assert.equal(reads.historyFieldKinds.interface_legs.trigger_type.kind, 'code');
    assert.ok(reads.historyFieldKinds.interface_legs.trigger_type.values?.includes('event_based'));
    assert.ok(reads.historyFieldKinds.spend_versions.allocation_method.values?.includes('manual_pct'));
    assert.deepEqual(rewrittenLists(), ['capex_round_inputs.lines', 'spend_round_inputs.lines']);
    for (const field of ['contracts.yearly_amount_at_signature', 'spend_allocations.allocation_pct', 'capex_amounts.planned', 'spend_round_inputs.month_amounts', 'spend_round_inputs.unit_price']) {
      assert.ok(decimals.includes(field), `${field} is a decimal`);
    }
    assert.ok(!decimals.includes('technology_versions.label') && !decimals.includes('audit_log.source_ref'));
    assert.equal(
      fs.existsSync(DECIMALS_FILE) ? fs.readFileSync(DECIMALS_FILE, 'utf8') : null,
      decimalText,
      'audit-decimal-fields.json is not what the schema says: run this spec with WRITE_AUDIT_SERVER_READS=1',
    );
    assert.equal(
      fs.existsSync(REWRITTEN_FILE) ? fs.readFileSync(REWRITTEN_FILE, 'utf8') : null,
      rewritten,
      'audit-rewritten-lists.json is not what the writers declare: run this spec with WRITE_AUDIT_SERVER_READS=1',
    );

    assert.ok(fs.existsSync(FILE), `${FILE} is missing: run this spec with WRITE_AUDIT_SERVER_READS=1`);
    assert.equal(
      fs.readFileSync(FILE, 'utf8'),
      written,
      'audit-server-reads.json is not what the declarations and the schema say: run this spec with WRITE_AUDIT_SERVER_READS=1',
    );
  } finally {
    await dataSource.destroy();
  }
  console.log('audit-server-reads: ok');
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
