import { readDeploymentDesignations } from '../app-instances/deployment-designation';
import { hasLevel } from '../common/relations/relations-access';
import { isRecord } from '../common/object-guards';
import { BUDGET_LINE_TABLE, BUDGET_NATURES, naturesAnd } from '../spend/budget-nature';
import { RECORD_HISTORY, recordHistoryChildKind, recordHistoryEntry, type RecordHistoryRecord } from './record-history.inventory';
import { historyFields } from './record-history/fields';
import { existingIds, familyVisibilitySql, recordIsVisible, REFERENCE_FAMILIES, resolveReferences, type FamilyKey, type ReferenceReader } from './record-history/families';
import { loadPageContext, type PageContextReader } from './record-history/page-context';
import { presentItem, type RecordHistoryItem } from './record-history/presenters';
import { taskRelatedFamily } from './record-history/records/tasks';

/**
 * The records an audit entry names, for its detail (`GET /audit-logs/:id`): the record of the
 * entry itself when its table is a record family of the history, the record a child row belongs
 * to (its parent), the people it names, the dimensions of a budget line, and the ids of the fields
 * the history rules declare as references of a family (`historyFields(table)[field].family`), and
 * those of the tables outside the history (`OUTSIDE_HISTORY_FAMILIES`). They are read as the record
 * history reads them (`resolveReferences`): one query per family, scoped by `tenant_id`, with the
 * reader's module rights (`readableFamilies`), RLS and data access. A record the reader may not
 * name reads as its kind, never its name nor "deleted"; a deleted one says so.
 *
 * A child row of a record's history whose payload the detail's field table cannot read (a list,
 * or a set of ids) also comes presented as the record's History tab presents it
 * (`loadAuditHistoryItem`).
 */
export type AuditReferencedRecord =
  /** `code`: the code of a setting the screens name in the reader's language while it keeps its shipped name (a task type). */
  | {
    ref: string | null;
    name: string | null;
    code?: string;
    /**
     * A deployment whose environment holds several: its environment and the rest of its label (the
     * name names the application). `companies` null for a reader who does not read the companies.
     */
    deployment?: { environment: string; name: string | null; companies: Array<{ id: string; name: string }> | null; shared: boolean };
  }
  | { deleted: true }
  | { hidden: true; kind: string };

type AuditEntryPayload = {
  id?: string;
  action?: string;
  user_id?: string | null;
  source?: string | null;
  source_ref?: string | null;
  created_at?: Date | string;
  table_name: string;
  record_id: string | null;
  /** The record a child row belongs to, as the write resolved it (`audit-parent-rules.ts`). */
  parent_table?: string | null;
  parent_id?: string | null;
  before_json: unknown;
  after_json: unknown;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function uuidsOf(value: unknown): string[] {
  if (typeof value === 'string') return UUID_PATTERN.test(value) ? [value.toLowerCase()] : [];
  if (Array.isArray(value)) return value.flatMap((item) => (typeof item === 'string' && UUID_PATTERN.test(item) ? [item.toLowerCase()] : []));
  return [];
}

/** The id field of the objects of a list outside the history (`<table>.<field>`): a subnet's location. */
const OBJECT_ID_FIELDS: Readonly<Record<string, string>> = {
  'tenants.subnets': 'location_id',
  'contracts.renewal_task': 'task_id',
  'asset_relations.relations': 'related_asset_id',
};

/** The ids of a field outside the history: an id, a list of ids, a map's values, or the id field of an object or of a list of objects. */
function outsideIds(table: string, field: string, value: unknown): string[] {
  const idField = OBJECT_ID_FIELDS[`${table}.${field}`];
  if (idField) return (Array.isArray(value) ? value : [value]).flatMap((item) => (isRecord(item) ? uuidsOf(item[idField]) : []));
  return uuidsOf(isRecord(value) ? Object.values(value) : value);
}

/**
 * What a dated change of a budget line's type copied to the new line (`copied`, of
 * `spend/budget-line-type-change.service.ts`): per family key, its count and its items, each with
 * the id of the record it links. The ids are named under the reader's rights, as any reference.
 */
export const COPIED_LINK_FAMILIES: Readonly<Record<string, FamilyKey>> = {
  contacts: 'contact',
  applications: 'application',
  assets: 'asset',
  technologies: 'technology',
  contracts: 'contract',
  projects: 'project',
  requests: 'request',
};

/** The budget line labels whose entries carry the copied links and the dimensions, named by the server. */
const LINE_TABLES = ['spend_items', 'capex_items'] as const;

/** The ids of the copied links of a side, per family. */
function copiedLinkIds(table: string, side: Record<string, unknown>): Array<[FamilyKey, string[]]> {
  if (!(LINE_TABLES as readonly string[]).includes(table) || !isRecord(side.copied)) return [];
  return Object.entries(side.copied).flatMap(([key, copied]) => {
    const family = COPIED_LINK_FAMILIES[key];
    if (!family || !isRecord(copied) || !Array.isArray(copied.items)) return [];
    return [[family, copied.items.flatMap((item) => (isRecord(item) ? uuidsOf(item.id) : []))] as [FamilyKey, string[]]];
  });
}

/**
 * The parameters of an export that hold ids (`after.query` of an `export` entry, as the page sent
 * them, comma-separated): the family or the setting each one names, the pairs of a dimension and
 * its value (`analytics=<dimension id>:<value id or none>,…`), the dimension a report groups by
 * (`group=axis:<dimension id>`), and a task's record in the family of its type. A column filter
 * (`filters`) on a field `<family>_id` names that family. Any other parameter that holds an id
 * reads "Identifier": the web app's coverage test fails on it.
 */
type ExportParamReference =
  | { family: FamilyKey }
  | { setting: SettingName }
  | { pairs: 'analytics' | 'group' }
  | { kindParam: string };
const TEAM_SETTING: SettingName = { table: 'portfolio_teams', parent: 'contributor', kind: 'team' };
export const EXPORT_QUERY_REFERENCES: Readonly<Record<string, ExportParamReference>> = {
  axis: { family: 'analytics_axis' },
  analytics: { pairs: 'analytics' },
  group: { pairs: 'group' },
  excludeValues: { family: 'analytics_category' },
  excludeIds: { family: 'budget_line' },
  costCenter: { family: 'cost_center' },
  companyId: { family: 'company' },
  companies: { family: 'company' },
  coaId: { family: 'chart_of_accounts' },
  projectIds: { family: 'project' },
  sourceIds: { family: 'portfolio_source' },
  categoryIds: { family: 'portfolio_category' },
  streamIds: { family: 'portfolio_stream' },
  related_object_id: { kindParam: 'related_object_type' },
  teamIds: { setting: TEAM_SETTING },
  teamId: { setting: TEAM_SETTING },
  taskTypeIds: { setting: { table: 'portfolio_task_types', parent: 'task', kind: 'task_type', code: true } },
  employmentTypeId: { setting: { table: 'portfolio_employment_types', parent: 'contributor', kind: 'record' } },
};

const EXPORT_TABLE = 'export';
const UUID_ANYWHERE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function idsIn(value: unknown): string[] {
  return (typeof value === 'string' ? value.match(UUID_ANYWHERE) ?? [] : Array.isArray(value) ? value.flatMap(idsIn) : []).map((id) => id.toLowerCase());
}

function parsedObject(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (typeof value !== 'string' || !value.trim().startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The ids an export's parameters name, by family and by setting table. */
function exportQueryIds(entry: AuditEntryPayload): { families: Array<[FamilyKey, string[]]>; settings: Array<[SettingName, string[]]> } {
  const out = { families: [] as Array<[FamilyKey, string[]]>, settings: [] as Array<[SettingName, string[]]> };
  const query = entry.table_name === EXPORT_TABLE && isRecord(entry.after_json) ? parsedObject(entry.after_json.query) : null;
  if (!query) return out;
  for (const [key, value] of Object.entries(query)) {
    const reference = Object.prototype.hasOwnProperty.call(EXPORT_QUERY_REFERENCES, key) ? EXPORT_QUERY_REFERENCES[key] : undefined;
    if (key === 'filters') {
      for (const [field, filter] of Object.entries(parsedObject(value) ?? {})) {
        const family = field.endsWith('_id') ? field.slice(0, -3) : '';
        if (Object.prototype.hasOwnProperty.call(REFERENCE_FAMILIES, family)) {
          out.families.push([family as FamilyKey, idsIn(isRecord(filter) ? [filter.filter, ...(Array.isArray(filter.values) ? filter.values : [])] : filter)]);
        }
      }
    } else if (!reference) continue;
    else if ('family' in reference) out.families.push([reference.family, idsIn(value)]);
    else if ('setting' in reference) out.settings.push([reference.setting, idsIn(value)]);
    else if ('kindParam' in reference) {
      const family = taskRelatedFamily(query[reference.kindParam]);
      if (family) out.families.push([family, idsIn(value)]);
    } else if (typeof value === 'string') {
      for (const part of value.split(',')) {
        const [first, second] = part.split(':').map((piece) => piece.trim());
        if (reference.pairs === 'group') out.families.push(['analytics_axis', first === 'axis' ? idsIn(second) : []]);
        else out.families.push(['analytics_axis', idsIn(first)], ['analytics_category', idsIn(second)]);
      }
    }
  }
  return out;
}

/** The fields whose record's kind sits in another field of the payload: a task's record (`related_object_type`). */
const POLYMORPHIC_REFERENCES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  tasks: { related_object_id: 'related_object_type' },
};

/**
 * The ids of a row that is not a record of its own (a budget line's version, an application's
 * deployment, a technology's version), each named by the record it belongs to (`parent`, a column
 * of `table`), read under that record's family, and its own label (`suffix`) when it has one.
 */
type DerivedReference = { family: FamilyKey; table: string; parent: string; suffix: string | null };
const LINE_VERSION: DerivedReference = { family: 'budget_line', table: 'spend_versions', parent: 'spend_item_id', suffix: 'version_name' };
const DEPLOYMENT: DerivedReference = { family: 'application', table: 'app_instances', parent: 'application_id', suffix: null };
const TECHNOLOGY_VERSION: DerivedReference = { family: 'technology', table: 'technology_versions', parent: 'technology_id', suffix: 'label' };
const PROJECT_PHASE: DerivedReference = { family: 'project', table: 'portfolio_project_phases', parent: 'project_id', suffix: 'name' };
const INTERFACE_LEG: DerivedReference = { family: 'interface', table: 'interface_legs', parent: 'interface_id', suffix: null };
const MAPPING_SET: DerivedReference = { family: 'interface', table: 'interface_mapping_sets', parent: 'interface_id', suffix: 'name' };
const MAPPING_GROUP: DerivedReference = { family: 'interface', table: 'interface_mapping_groups', parent: 'interface_id', suffix: 'title' };
const DERIVED_REFERENCES: Readonly<Record<string, Readonly<Record<string, DerivedReference>>>> = {
  spend_round_inputs: { version_id: LINE_VERSION },
  capex_round_inputs: { version_id: LINE_VERSION },
  spend_amounts: { version_id: LINE_VERSION },
  capex_amounts: { version_id: LINE_VERSION },
  spend_allocations: { version_id: LINE_VERSION },
  capex_allocations: { version_id: LINE_VERSION },
  app_asset_assignments: { app_instance_id: DEPLOYMENT },
  app_instance_companies: { app_instance_id: DEPLOYMENT },
  inventory_differences: { app_instance_id: DEPLOYMENT },
  asset_technologies: { technology_version_id: TECHNOLOGY_VERSION },
  application_technologies: { technology_version_id: TECHNOLOGY_VERSION },
  technology_vulnerabilities: { technology_version_id: TECHNOLOGY_VERSION },
  end_of_support_actions: { technology_version_id: TECHNOLOGY_VERSION },
  portfolio_project_milestones: { phase_id: PROJECT_PHASE },
  interface_mapping_groups: { mapping_set_id: MAPPING_SET },
  interface_mapping_rules: { mapping_set_id: MAPPING_SET, group_id: MAPPING_GROUP, applies_to_leg_id: INTERFACE_LEG },
  // A task's project phase, and the deployments and the leg an interface's environment links.
  tasks: { phase_id: PROJECT_PHASE },
  interface_bindings: { source_instance_id: DEPLOYMENT, target_instance_id: DEPLOYMENT, job_runner_instance_id: DEPLOYMENT, interface_leg_id: INTERFACE_LEG },
  interface_jobs: { runner_instance_id: DEPLOYMENT },
  // The table is gone; the entries written while it existed stay in the audit log.
  interface_shared_configs: { source_instance_id: DEPLOYMENT, target_instance_id: DEPLOYMENT, job_runner_instance_id: DEPLOYMENT },
};

type DerivedRow = { id: string; parent: string; suffix: string | null };

/**
 * The rows of a derived reference whose record the reader may read, one query scoped by
 * `tenant_id`: of the given records, or else of the records the family's own rule lets through, so
 * that no row of a record outside the reader's participation is read (its History tab answers 404).
 */
async function readDerivedRows(
  reader: ReferenceReader, reference: DerivedReference, wanted: string[], parents?: string[],
): Promise<DerivedRow[]> {
  const spec = REFERENCE_FAMILIES[reference.family];
  const params: unknown[] = [reader.tenantId, wanted];
  let gate: string;
  if (parents) {
    params.push(parents);
    gate = ` AND d.${reference.parent} = ANY($3::uuid[])`;
  } else {
    if (spec.visibility.check) return [];
    const visibility = await familyVisibilitySql(reader, reference.family, new Map(), params);
    gate = ` AND EXISTS (SELECT 1 FROM ${spec.table} r WHERE r.tenant_id = d.tenant_id AND r.id = d.${reference.parent}${visibility})`;
  }
  const rows: DerivedRow[] = await reader.manager.query(
    `SELECT d.id::text AS id, d.${reference.parent}::text AS parent, ${reference.suffix ? `d.${reference.suffix}` : 'NULL::text'} AS suffix
       FROM ${reference.table} d
      WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[])${gate}`,
    params,
  );
  return rows.map((row) => ({ id: row.id.toLowerCase(), parent: row.parent.toLowerCase(), suffix: row.suffix?.trim() || null }));
}

/** The record the write resolved as the entry's parent, when it is the derived reference's record. */
function entryParent(entry: AuditEntryPayload, reference: DerivedReference): string | null {
  return entry.parent_table === REFERENCE_FAMILIES[reference.family].table && isUuid(entry.parent_id)
    ? entry.parent_id.toLowerCase()
    : null;
}

/** The ids each derived reference of the entry asks for. */
function derivedIds(entry: AuditEntryPayload): Array<{ reference: DerivedReference; ids: string[] }> {
  const fields = DERIVED_REFERENCES[entry.table_name];
  if (!fields) return [];
  return Object.entries(fields).map(([field, reference]) => ({
    reference,
    ids: Array.from(new Set([entry.before_json, entry.after_json].flatMap((side) => (isRecord(side) ? uuidsOf(side[field]) : [])))),
  })).filter((wanted) => wanted.ids.length > 0);
}

/**
 * The fields that hold a person by their name alone, as the web app reads them
 * (`USER_ID_FIELDS` and the `_user_id` suffix in `frontend/src/lib/audit/auditLogValues.ts`).
 */
const PERSON_FIELDS = new Set([
  'user_id',
  'updated_by',
  'owner_user_id',
  'created_by',
  'created_by_user_id',
  'creator_id',
  'reporter_user_id',
  'requestor_id',
  'revoked_by_user_id',
]);

function isPersonField(field: string): boolean {
  return PERSON_FIELDS.has(field) || field.endsWith('_user_id') || field.endsWith('_user_ids');
}

/** The audit labels whose `record_id` is the person the row is about (a person's roles and data access). */
const PERSON_RECORD_TABLES = new Set(['user_roles', 'user_data_access']);

/** The family of the entry's own record: the history entry whose own labels hold the table. */
function ownFamily(table: string): FamilyKey | null {
  for (const entry of Object.values(RECORD_HISTORY) as RecordHistoryRecord[]) {
    if (entry.auditLabels.includes(table)) return entry.family;
  }
  return null;
}

/** One record the entry may belong to: its family and id, and the history entry that reads it. */
type AuditRecordKey = { family: FamilyKey; id: string; entry: RecordHistoryRecord };

/**
 * The records a child row may belong to, most certain first: the parent the write resolved
 * (`parent_table`, `parent_id`), the person of a person's roles or data access, then the records
 * whose history reads the label by `record_id` or by a payload key (`childReads`). A link written
 * from either side names a record of one of several families: each one is a candidate. Empty for a
 * record's own rows, which name themselves.
 */
export function auditParentCandidates(entry: AuditEntryPayload): AuditRecordKey[] {
  if (ownFamily(entry.table_name)) return [];
  const out: AuditRecordKey[] = [];
  const add = (record: RecordHistoryRecord, id: unknown, family: FamilyKey = record.family) => {
    if (!isUuid(id)) return;
    const key = id.toLowerCase();
    if (!out.some((candidate) => candidate.family === family && candidate.id === key)) out.push({ family, id: key, entry: record });
  };
  const parent = entry.parent_table ? recordHistoryEntry(entry.parent_table) : undefined;
  if (parent) add(parent, entry.parent_id);
  // A person's roles and data access: the person, named as people are, in the person's history.
  const users = recordHistoryEntry('users');
  if (PERSON_RECORD_TABLES.has(entry.table_name) && users) add(users, entry.record_id, 'user');
  for (const record of Object.values(RECORD_HISTORY) as RecordHistoryRecord[]) {
    const read = record.childReads?.[entry.table_name];
    if (read === 'record') add(record, entry.record_id);
    else if (read) {
      for (const side of [entry.after_json, entry.before_json]) {
        if (isRecord(side)) add(record, side[read.payloadKey]);
      }
    }
  }
  return out;
}

/**
 * The fields of labels the record history does not present that hold records of a reference
 * family: an id, a list of ids, a map whose values are ids (the Netbox site and cluster matches),
 * or a list of objects whose ids are of that family (the subnets of the IT settings, by location).
 */
const OUTSIDE_HISTORY_FAMILIES: Readonly<Record<string, Readonly<Record<string, FamilyKey>>>> = {
  portfolio_streams: { category_id: 'portfolio_category' },
  // The people told by email when nobody is responsible (vulnerability settings).
  tenants: { subnets: 'location', mail_without_owner: 'user' },
  // A contract's renewal decision task, and an asset's relations to other assets.
  contracts: { renewal_task: 'task' },
  asset_relations: { relations: 'asset' },
  // The Netbox matches: a site imports into a location, a cluster's machines join an asset.
  ai_adapter_configs: { site_map: 'location', glpi_site_map: 'location', cluster_map: 'asset' },
  allocation_rules: { company_ids: 'company' },
  // What a software and a server of an inventory become.
  inventory_software: { technology_id: 'technology', application_id: 'application' },
  inventory_servers: { asset_id: 'asset', location_id: 'location' },
  inventory_differences: { asset_id: 'asset', technology_id: 'technology', application_id: 'application', company_ids: 'company' },
  portfolio_activities: { author_id: 'user', task_id: 'task', project_id: 'project', request_id: 'request' },
  // The former tasks of a budget line and a contract (old entries): the record is the table's own.
  spend_tasks: { owner_ids: 'user', related_object_id: 'budget_line' },
  contract_tasks: { owner_ids: 'user', related_object_id: 'contract' },
};

/**
 * The fields of labels outside the history that hold a setting (a team's parent team, a task's
 * type): each table is read once, by name, scoped by `tenant_id`, for a reader of the family of
 * the record the label belongs to.
 */
type SettingName = { table: string; parent: FamilyKey; kind: string; code?: true };
const SETTING_NAMES: Readonly<Record<string, Readonly<Record<string, SettingName>>>> = {
  portfolio_teams: {
    parent_id: { table: 'portfolio_teams', parent: 'contributor', kind: 'team' },
  },
  // A task's type, for a reader of tasks, as the task screen names it: with its code, which names a
  // shipped type in the reader's language.
  tasks: {
    task_type_id: { table: 'portfolio_task_types', parent: 'task', kind: 'task_type', code: true },
  },
  // The model of the assistant: a model's name, for every reader of the entry, as the AI settings name it.
  ai_settings: {
    chat_model_config_id: { table: 'ai_model_configs', parent: 'user', kind: 'record' },
  },
};

/**
 * The fields of labels outside the history whose ids the detail names (`<table>.<field>`, sorted):
 * those of a reference family, of a setting, of a record named by another field, and of a derived
 * row. The web app's coverage test reads them from `audit-server-reads.json`, written from this list.
 */
export function auditServerNamedFields(): string[] {
  const out = new Set<string>();
  for (const lists of [OUTSIDE_HISTORY_FAMILIES, SETTING_NAMES, POLYMORPHIC_REFERENCES, DERIVED_REFERENCES]) {
    for (const [table, fields] of Object.entries(lists)) {
      for (const field of Object.keys(fields)) out.add(`${table}.${field}`);
    }
  }
  for (const table of LINE_TABLES) for (const field of ['analytics_values', 'copied']) out.add(`${table}.${field}`);
  return [...out].sort();
}

/** The ids of each setting table the entry names. */
function settingIds(entry: AuditEntryPayload): Map<string, { parent: FamilyKey; kind: string; code?: true; ids: Set<string> }> {
  const out = new Map<string, { parent: FamilyKey; kind: string; code?: true; ids: Set<string> }>();
  for (const [setting, values] of exportQueryIds(entry).settings) {
    if (values.length === 0) continue;
    const found = out.get(setting.table) ?? { parent: setting.parent, kind: setting.kind, ...(setting.code ? { code: true as const } : {}), ids: new Set<string>() };
    for (const value of values) found.ids.add(value);
    out.set(setting.table, found);
  }
  const fields = SETTING_NAMES[entry.table_name];
  if (!fields) return out;
  for (const side of [entry.before_json, entry.after_json]) {
    if (!isRecord(side)) continue;
    for (const [field, setting] of Object.entries(fields)) {
      const values = uuidsOf(side[field]);
      if (values.length === 0) continue;
      const found = out.get(setting.table) ?? { parent: setting.parent, kind: setting.kind, ...(setting.code ? { code: true as const } : {}), ids: new Set<string>() };
      for (const value of values) found.ids.add(value);
      out.set(setting.table, found);
    }
  }
  return out;
}

/** The ids of each family the entry names. */
export function auditReferenceIds(entry: AuditEntryPayload): Map<FamilyKey, Set<string>> {
  const ids = new Map<FamilyKey, Set<string>>();
  const add = (family: FamilyKey, values: string[]) => {
    if (values.length === 0) return;
    const set = ids.get(family) ?? new Set<string>();
    for (const value of values) set.add(value);
    ids.set(family, set);
  };
  const own = ownFamily(entry.table_name);
  if (own) add(own, uuidsOf(entry.record_id));
  for (const [family, values] of exportQueryIds(entry).families) add(family, values);
  for (const candidate of auditParentCandidates(entry)) add(candidate.family, [candidate.id]);
  const rules = historyFields(entry.table_name);
  const outside = OUTSIDE_HISTORY_FAMILIES[entry.table_name] ?? {};
  for (const side of [entry.before_json, entry.after_json]) {
    if (!isRecord(side)) continue;
    for (const [field, value] of Object.entries(side)) {
      const rule = Object.prototype.hasOwnProperty.call(rules, field) ? rules[field] : undefined;
      // A field the History tab hides still shows here: its declared family names it.
      const outsideFamily = Object.prototype.hasOwnProperty.call(outside, field) ? outside[field] : undefined;
      const family = rule?.family ?? outsideFamily;
      // Outside the history, the ids may sit in a map of matches or in a list of objects.
      if (family) add(family, outsideFamily ? outsideIds(entry.table_name, field, value) : uuidsOf(value));
      else if (isPersonField(field)) add('user', uuidsOf(value));
      const kindField = POLYMORPHIC_REFERENCES[entry.table_name]?.[field];
      const polymorphic = kindField ? taskRelatedFamily(side[kindField]) : null;
      if (polymorphic) add(polymorphic, uuidsOf(value));
    }
    for (const [family, values] of copiedLinkIds(entry.table_name, side)) add(family, values);
    // A budget line's dimensions (`analytics_values`): the dimension by its key, its value by the
    // category, as the line's history names them.
    if (isRecord(side.analytics_values)) {
      for (const [axisId, categoryId] of Object.entries(side.analytics_values)) {
        add('analytics_axis', uuidsOf(axisId));
        add('analytics_category', uuidsOf(categoryId));
      }
    }
  }
  return ids;
}

/** The named records of an entry, and the record a child row belongs to. */
export type AuditReferences = {
  /** By id in lower case; undefined when the entry names none. */
  records?: Record<string, AuditReferencedRecord>;
  /** The record a child row belongs to: named, deleted, or absent (none, or not readable). */
  parent?: AuditReferencedRecord;
  /** The candidate the parent was named from, for the presentation of the row. */
  parentKey?: AuditRecordKey;
};

export async function loadAuditReferences(
  reader: ReferenceReader,
  entry: AuditEntryPayload,
  readable: Record<FamilyKey, boolean>,
): Promise<AuditReferences> {
  const ids = auditReferenceIds(entry);
  const settings = settingIds(entry);
  const derived = derivedIds(entry);
  if (ids.size === 0 && settings.size === 0 && derived.length === 0) return {};
  // A derived id is named by the record it belongs to: that record joins the ids of its family. The
  // entry's parent, resolved at write time, names it without a read; else a read gated by the
  // record's own rule finds it.
  const derivedRows: Array<{
    reference: DerivedReference; wanted: string[]; parent: string | null; found: Map<string, DerivedRow>; present: Set<string>;
  }> = [];
  for (const { reference, ids: wanted } of derived) {
    const known = readable[reference.family] ? entryParent(entry, reference) : null;
    let found = new Map<string, DerivedRow>();
    let present = new Set<string>();
    if (readable[reference.family] && !known) {
      found = new Map((await readDerivedRows(reader, reference, wanted)).map((row) => [row.id, row]));
      // A row the reader's scope hides is withheld, never deleted.
      present = await existingIds(reader, reference.table, wanted.filter((id) => !found.has(id)));
    }
    const parents = ids.get(reference.family) ?? new Set<string>();
    if (known) parents.add(known);
    for (const row of found.values()) parents.add(row.parent);
    if (parents.size > 0) ids.set(reference.family, parents);
    derivedRows.push({ reference, wanted, parent: known, found, present });
  }
  const { rows, deleted } = await resolveReferences(reader, ids, readable);
  // Every family that asks for an id: a link written from either side asks for it in two.
  const familiesOf = new Map<string, FamilyKey[]>();
  for (const [family, wanted] of ids) {
    for (const id of wanted) familiesOf.set(id, [...(familiesOf.get(id) ?? []), family]);
  }
  const records: Record<string, AuditReferencedRecord> = {};
  for (const [id, families] of familiesOf) {
    const row = families.map((family) => rows.get(family)?.get(id)).find((found) => found !== undefined);
    if (row) records[id] = { ref: row.reference ?? null, name: row.label?.trim() || null };
    // Deleted only when every family that asks for the id was read and holds no such record. A
    // family the reader does not read, or a record outside their scope, reads as its kind: the
    // family that may still hold it, or "a record" when several may.
    else if (families.every((family) => deleted.get(family)?.has(id))) records[id] = { deleted: true };
    else {
      const possible = families.filter((family) => !deleted.get(family)?.has(id));
      records[id] = { hidden: true, kind: possible.length === 1 ? possible[0] : 'record' };
    }
  }
  for (const derivedRow of derivedRows) {
    const { reference, wanted, parent } = derivedRow;
    let { found, present } = derivedRow;
    if (parent) {
      const record = records[parent];
      if (!record || !('ref' in record)) {
        // The record is withheld or deleted: so is its row, and none of its rows is read.
        for (const id of wanted) records[id] = record ?? { hidden: true, kind: reference.family };
        continue;
      }
      found = new Map((await readDerivedRows(reader, reference, wanted, [parent])).map((row) => [row.id, row]));
      present = await existingIds(reader, reference.table, wanted.filter((id) => !found.has(id)));
    }
    // A deployment: its label's pieces when its environment holds several (the application names it otherwise).
    const deployments = reference === DEPLOYMENT
      ? await readDeploymentDesignations(reader.manager, reader.tenantId, wanted.filter((id) => found.has(id)))
      : null;
    for (const id of wanted) {
      const row = found.get(id);
      if (!row) {
        records[id] = readable[reference.family] && !present.has(id) ? { deleted: true } : { hidden: true, kind: reference.family };
        continue;
      }
      const record = records[row.parent];
      const deployment = deployments?.get(id);
      records[id] = record && 'ref' in record
        ? {
          ref: record.ref,
          name: [record.name, row.suffix].filter(Boolean).join(' · ') || null,
          ...(deployment && (!deployment.alone || deployment.name) ? {
            // Alone in its environment: its name, its companies left out.
            deployment: deployment.alone
              ? { environment: deployment.environment, name: deployment.name, companies: null, shared: false }
              : { environment: deployment.environment, name: deployment.name, companies: readable.company ? deployment.companies : null, shared: deployment.shared },
          } : {}),
        }
        : record ?? { hidden: true, kind: reference.family };
    }
  }
  for (const [table, setting] of settings) {
    if (!readable[setting.parent]) {
      for (const id of setting.ids) records[id] = { hidden: true, kind: setting.kind };
      continue;
    }
    const wanted = Array.from(setting.ids);
    const found: Array<{ id: string; name: string | null; code?: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, name${setting.code ? ', code' : ''} FROM ${table} WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [reader.tenantId, wanted],
    );
    const byId = new Map(found.map((row) => [row.id.toLowerCase(), row]));
    for (const id of wanted) {
      const row = byId.get(id);
      records[id] = row ? { ref: null, name: row.name?.trim() || null, ...(row.code ? { code: row.code } : {}) } : { deleted: true };
    }
  }
  // The first candidate that names a record; deleted only when every candidate is.
  const candidates = auditParentCandidates(entry);
  const named = candidates.find((candidate) => { const record = records[candidate.id]; return !!record && 'ref' in record; });
  const gone = candidates.length > 0 && candidates.every((candidate) => { const record = records[candidate.id]; return !!record && 'deleted' in record; });
  const parent = named ? records[named.id] : gone ? { deleted: true as const } : undefined;
  // The candidate whose own family names the record: a link read from either side asks for one id
  // in two families, and only one of them holds it.
  const parentKey = candidates.find((candidate) => rows.get(candidate.family)?.has(candidate.id));
  return { records, ...(parent ? { parent } : {}), ...(parentKey ? { parentKey } : {}) };
}

/** A child row presented as the History tab of the record it belongs to presents it. */
export type AuditHistoryPresentation = {
  /** The record's table (`spend_items`, `applications`...): the history words follow it. */
  table: string;
  item: RecordHistoryItem;
};

/** The payload keys that hold a set of ids (`{ ids }`, `{ role, ids }`, `{ members }`). */
const ID_SET_KEYS = ['ids', 'members'] as const;

/** A side the field table cannot read: a list or another value that is not an object, or a set of ids. */
function unreadableSide(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (!isRecord(value)) return true;
  return ID_SET_KEYS.some((key) => Array.isArray(value[key]));
}

/** Whether the detail's field table cannot read the entry's payload. */
export function auditPayloadUnreadable(entry: Pick<AuditEntryPayload, 'before_json' | 'after_json'>): boolean {
  return unreadableSide(entry.before_json) || unreadableSide(entry.after_json);
}

/** The nature predicate of a read of `table`: the budget lines of both natures, named; empty for another table. */
function linesOfBothNatures(table: string): string {
  return table === BUDGET_LINE_TABLE ? naturesAnd(null, BUDGET_NATURES) : '';
}

/** Whether the record a candidate names exists in the tenant (one row, its id only). */
async function recordExists(reader: ReferenceReader, candidate: AuditRecordKey): Promise<boolean> {
  const rows: unknown[] = await reader.manager.query(
    `SELECT 1 FROM ${candidate.entry.table} WHERE tenant_id = $1 AND id = $2${linesOfBothNatures(candidate.entry.table)} LIMIT 1`,
    [reader.tenantId, candidate.id],
  );
  return rows.length > 0;
}

/** The ids a set payload lists, both sides: a bare list, or the list under `ids` or `members`. */
function payloadSetIds(entry: Pick<AuditEntryPayload, 'before_json' | 'after_json'>): string[] {
  const ids = new Set<string>();
  for (const side of [entry.before_json, entry.after_json]) {
    const lists = Array.isArray(side) ? [side] : isRecord(side) ? ID_SET_KEYS.map((key) => side[key]) : [];
    for (const list of lists) for (const id of uuidsOf(list)) ids.add(id);
  }
  return Array.from(ids);
}

function isFamilyKey(kind: string | null): kind is FamilyKey {
  return !!kind && Object.prototype.hasOwnProperty.call(REFERENCE_FAMILIES, kind);
}

/**
 * The candidate whose child kind holds the records the payload lists, when no candidate's own
 * record exists: a link set written from a record since deleted lists records of the other side's
 * kind. One read of existence, ids only, scoped by `tenant_id`; null when no kind holds them.
 */
async function candidateByPayload(
  reader: ReferenceReader,
  candidates: AuditRecordKey[],
  entry: AuditEntryPayload,
): Promise<AuditRecordKey | null> {
  const ids = payloadSetIds(entry);
  if (ids.length === 0) return null;
  const branches: string[] = [];
  candidates.forEach((candidate, index) => {
    const kind = recordHistoryChildKind(candidate.entry, entry.table_name);
    if (!isFamilyKey(kind)) return;
    const table = REFERENCE_FAMILIES[kind].table;
    branches.push(`SELECT ${index} AS candidate WHERE EXISTS (
      SELECT 1 FROM ${table} WHERE tenant_id = $1 AND id = ANY($2::uuid[])${linesOfBothNatures(table)})`);
  });
  if (branches.length === 0) return null;
  const rows: Array<{ candidate: number }> = await reader.manager.query(branches.join(' UNION ALL '), [reader.tenantId, ids]);
  const found = rows.map((row) => Number(row.candidate)).sort((a, b) => a - b)[0];
  return found === undefined ? null : candidates[found];
}

/**
 * The child row presented as the History tab of its record presents it (`presentItem`, on the page
 * context of that one row), for a payload the field table cannot read. The record is the one the
 * detail names as the row's record (`record_parent`); for a reader who may name none, the first
 * candidate whose record exists, else the candidate whose kind holds the records the payload lists
 * (a link written from either side names the record of one side only); with none, nothing. The references are named under the reader's rights, as the
 * history names them; a reader who may not open the record (its module, its visibility) reads none
 * of its own data (its versions, dimensions...). Null for any other entry.
 */
export async function loadAuditHistoryItem(
  reader: ReferenceReader,
  rights: PageContextReader,
  entry: AuditEntryPayload,
  references: Pick<AuditReferences, 'parentKey'>,
): Promise<AuditHistoryPresentation | null> {
  if (!auditPayloadUnreadable(entry)) return null;
  const candidates = auditParentCandidates(entry)
    .filter((candidate) => recordHistoryChildKind(candidate.entry, entry.table_name) !== null);
  if (candidates.length === 0) return null;
  const named = references.parentKey
    ? candidates.find((candidate) => candidate.family === references.parentKey!.family && candidate.id === references.parentKey!.id)
    : undefined;
  let chosen = named;
  for (const candidate of candidates) {
    if (chosen) break;
    if (candidates.length === 1 || await recordExists(reader, candidate)) chosen = candidate;
  }
  if (!chosen) chosen = await candidateByPayload(reader, candidates, entry) ?? undefined;
  if (!chosen) return null;
  const createdAt = entry.created_at ?? new Date(0);
  const row = {
    id: String(entry.id ?? ''),
    table_name: entry.table_name,
    record_id: entry.record_id,
    action: String(entry.action ?? ''),
    before_json: entry.before_json,
    after_json: entry.after_json,
    user_id: entry.user_id ?? null,
    source: entry.source ?? null,
    // The operation the row belongs to: a leg shared by it reads as on the record's History tab.
    source_ref: entry.source_ref ?? null,
    created_at: createdAt,
    created_at_text: new Date(createdAt).toISOString(),
  };
  // The record's own data needs the record's module and the record itself, as its History tab
  // answers 404 to a reader outside their participation.
  const recordReadable = hasLevel(rights, chosen.entry.module, chosen.entry.level)
    && await recordIsVisible(reader, chosen.family, chosen.id);
  const context = await loadPageContext(rights, chosen.entry, chosen.id, [row], reader, { recordReadable });
  if (row.table_name === 'interface_connection_links' && !context.readable.connection) return null;
  return { table: chosen.entry.table, item: presentItem(row, chosen.entry, context) };
}
