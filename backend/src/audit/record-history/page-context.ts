import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { readDeploymentDesignations, type DeploymentDesignation } from '../../app-instances/deployment-designation';
import type { TenantRequest } from '../../common/decorators/tenant.decorator';
import {
  recordHistoryChildKind,
  type RecordHistoryChildKind,
  type RecordHistoryRecord,
} from '../record-history.inventory';
import {
  readableFamilies,
  resolveReferences,
  type FamilyKey,
  type ReferenceReader,
  type ReferenceRow,
} from './families';
import { historyFields } from './fields';
import { BUDGET_NATURES, naturesAnd } from '../../spend/budget-nature';
import { hasLevel } from '../../common/relations/relations-access';
import { linkReference, valueName, type AuditRow, type InterfaceOperation, type PageContext } from './presenters';
import { taskRelatedFamily } from './records/tasks';
import { interfacesRecord } from './records/interfaces';
import { requestAuditPayload } from './records/portfolio_requests';
import { contactIds, isPlainObject, isUuid, linkSetIds, setStates } from './values';

/**
 * What one page of audit rows names, read before any row is presented (`presentItem`): the
 * authors, the references of every family the rows name (one query per family, under the reader's
 * module rights, RLS and data access), the budget versions, the analytics dimensions and values,
 * the IT entity labels of a connection, the environments of an application's deployments and the
 * scoring criteria of a project or a request. Every read names its tenant.
 *
 * The record history (`record-history.service.ts`) reads it for a page of one record's history;
 * the audit log detail (`audit-references.ts`) for the one child row it shows. It needs no
 * Knowledge service: the reader carries its code checks.
 */

/** The person reading: the tenant, and the rights that decide which families they may name. */
export type PageContextReader = Pick<TenantRequest, 'tenantId' | 'isAdmin' | 'permissions'>;

function payloads(row: AuditRow): unknown[] {
  return [row.before_json, row.after_json].filter((value) => value !== null && value !== undefined && typeof value === 'object');
}

function addFamilyId(ctx: { ids: Map<FamilyKey, Set<string>> }, family: FamilyKey, value: unknown) {
  if (!isUuid(value)) return;
  const set = ctx.ids.get(family) ?? new Set<string>();
  set.add(value.toLowerCase());
  ctx.ids.set(family, set);
}

function addVersionId(ctx: { versions: Set<string> }, value: unknown) {
  if (isUuid(value)) ctx.versions.add(value.toLowerCase());
}

/** The string states of a whole-set write (`["business:<id>"]`), objects of a file import included. */
function stateStrings(value: unknown): string[] {
  return setStates(value);
}

/** The id a `type:id` or `direction:id` state carries. */
function stateId(state: string): string | null {
  const index = state.indexOf(':');
  const id = index >= 0 ? state.slice(index + 1) : state;
  return isUuid(id) ? id : null;
}

/** The ids a set write may name: a person, a company, or another interface. */
function collectSetIds(ctx: { ids: Map<FamilyKey, Set<string>> }, label: string, row: AuditRow) {
  const family: FamilyKey | null = label === 'interface_owners'
    ? 'user'
    : label === 'interface_companies' || label === 'application_companies' || label === 'app_instance_companies'
      ? 'company'
      : label === 'interface_dependencies'
        ? 'interface'
        : label === 'application_departments'
          ? 'department'
          : label === 'application_suites'
            ? 'application'
            : null;
  if (!family) return;
  for (const payload of [row.before_json, row.after_json]) {
    for (const state of stateStrings(payload)) addFamilyId(ctx, family, stateId(state));
  }
}

/** The ids the page's references, versions and dimensions name, read before any row is presented. */
function collectPageIds(rows: AuditRow[], entry: RecordHistoryRecord, recordId: string) {
  const ids = new Map<FamilyKey, Set<string>>();
  const versions = new Set<string>();
  const axes = new Set<string>();
  const categories = new Set<string>();
  const costLines = new Set<string>();
  const linkLines = new Set<string>();
  const instances = new Set<string>();
  const runners = new Set<string>();
  const legs = new Set<string>();
  // The instances an interface's bindings name, and the binding or shared configuration of each network link.
  const interfaceInstances = new Set<string>();
  const linkOwners = new Set<string>();
  const criteria = new Set<string>();
  const criterionOptions = new Set<string>();

  const collect = (label: string, kind: RecordHistoryChildKind | null, row: AuditRow) => {
    if (row.user_id) addFamilyId({ ids }, 'user', row.user_id);
    for (const payload of payloads(row)) {
      if (isPlainObject(payload)) {
        // A request's task-origin cleanup names the task under its own key (`requestAuditPayload`).
        const fieldsPayload = label === 'portfolio_requests' ? requestAuditPayload(payload) as Record<string, unknown> : payload;
        for (const [field, rule] of Object.entries(historyFields(label))) {
          // A hidden field never comes out here: its family is for the audit log detail.
          if (rule.family && !rule.hidden) addFamilyId({ ids }, rule.family, fieldsPayload[field]);
        }
        // A link names its other record by a payload key of its kind (a contact's supplier,
        // contract or budget line), not by one of the record's own fields.
        const link = linkReference(kind, payload);
        if (link) addFamilyId({ ids }, link.family, link.id);
      }
      if (kind === 'contact' && !isPlainObject(payload)) {
        for (const contactId of contactIds(payload)) addFamilyId({ ids }, 'contact', contactId);
      }
      // A project's contacts are a set of ids.
      if (kind === 'contact' && isPlainObject(payload) && Array.isArray(payload.ids)) {
        for (const contactId of contactIds(payload.ids)) addFamilyId({ ids }, 'contact', contactId);
      }
      // A team names its people (`{ role, ids }`), an effort allocation each person's share.
      if (kind === 'team' && isPlainObject(payload)) {
        for (const userId of linkSetIds(payload)) addFamilyId({ ids }, 'user', userId);
        if (Array.isArray(payload.allocations)) {
          for (const allocation of payload.allocations) {
            if (isPlainObject(allocation)) addFamilyId({ ids }, 'user', allocation.user_id);
          }
        }
      }
      // A dependency set names projects (`ids`) and, from a request, requests (`request_ids`).
      if (kind === 'dependency' && isPlainObject(payload)) {
        for (const value of linkSetIds(payload)) addFamilyId({ ids }, 'project', value);
        for (const value of linkSetIds(payload.request_ids)) addFamilyId({ ids }, 'request', value);
      }
      // The project's scoring names its criteria and options by id.
      if (entry.auditLabels.includes(label) && isPlainObject(payload) && isPlainObject(payload.criteria_values)) {
        for (const [criterionId, optionId] of Object.entries(payload.criteria_values)) {
          if (isUuid(criterionId)) criteria.add(criterionId.toLowerCase());
          if (isUuid(optionId)) criterionOptions.add(optionId.toLowerCase());
        }
      }
      const addList = (family: FamilyKey, list: unknown) => {
        if (Array.isArray(list)) for (const value of list) addFamilyId({ ids }, family, value);
      };
      // The costs of a project or a request: a share or the covered members name a line and persons,
      // an entered cost a value of the cost nature dimension.
      if (kind === 'cost_share' && isPlainObject(payload)) {
        if (isUuid(payload.opex_id)) costLines.add(payload.opex_id.toLowerCase());
        addList('user', payload.covered_user_ids);
      }
      if (kind === 'cost_item' && isPlainObject(payload) && isUuid(payload.category_id)) {
        categories.add(String(payload.category_id).toLowerCase());
      }
      if (kind === 'application') {
        if (Array.isArray(payload)) addList('application', linkSetIds(payload));
        else if (isPlainObject(payload)) {
          addList('application', payload.added);
          addList('application', payload.removed);
          addList('application', payload.ids);
          addFamilyId({ ids }, 'application', payload.application_id);
        }
      }
      if (kind === 'technology') {
        if (Array.isArray(payload)) addList('technology', linkSetIds(payload));
        else if (isPlainObject(payload)) {
          addList('technology', payload.added);
          addList('technology', payload.removed);
          addList('technology', payload.ids);
          addFamilyId({ ids }, 'technology', payload.technology_id);
        }
        // An installed or declared technology names the technology in `record_id` from the asset's
        // or the application's side.
        if ((entry.table === 'assets' || entry.table === 'applications') && isUuid(row.record_id)) {
          addFamilyId({ ids }, 'technology', row.record_id);
        }
      }
      if (kind === 'asset') {
        // On a budget line, the link payload holds line ids and `record_id` is the asset; on a
        // technology, the payload names the asset. Each side then gets the reference it shows.
        if (entry.table === 'spend_items') {
          if (isUuid(row.record_id)) addFamilyId({ ids }, 'asset', row.record_id);
        } else if (Array.isArray(payload)) {
          addList('asset', linkSetIds(payload));
        } else if (isPlainObject(payload)) {
          addList('asset', payload.ids);
          addList('asset', payload.added);
          addList('asset', payload.removed);
          addFamilyId({ ids }, 'asset', payload.asset_id);
        }
      }
      if (kind === 'budget_line') {
        for (const value of linkSetIds(payload)) {
          addFamilyId({ ids }, 'budget_line', value);
          if (isUuid(value)) linkLines.add(value.toLowerCase());
        }
      }
      if (kind === 'relation' && isPlainObject(payload) && Array.isArray(payload.relations)) {
        for (const relation of payload.relations) {
          if (isPlainObject(relation)) addFamilyId({ ids }, 'asset', relation.related_asset_id);
        }
      }
      if (kind === 'member' && isPlainObject(payload)) addList('asset', payload.members);
      if (kind === 'owner' && Array.isArray(payload)) {
        for (const state of setStates(payload)) {
          const [role, userId] = state.split(':');
          if ((role === 'it' || role === 'business') && isUuid(userId)) addFamilyId({ ids }, 'user', userId);
        }
      }
      if ((kind === 'contract' || kind === 'project' || kind === 'request')
        && String(row.record_id ?? '').toLowerCase() === recordId.toLowerCase()) {
        // Written from the line: the payload holds the other objects' ids.
        for (const value of linkSetIds(payload)) addFamilyId({ ids }, kind, value);
      }
      // A line's values, or a value's linked values (also on its dimension's page, as a child row).
      const ownOrValue = entry.auditLabels.includes(label) || label === 'analytics_categories';
      if (ownOrValue && isPlainObject(payload) && isPlainObject(payload.analytics_values)) {
        for (const [axisId, categoryId] of Object.entries(payload.analytics_values)) {
          if (isUuid(axisId)) axes.add(axisId.toLowerCase());
          if (isUuid(categoryId)) categories.add(categoryId.toLowerCase());
        }
      }
      if (entry.table === 'tasks' && label === 'tasks' && isPlainObject(payload)) {
        // A task names the record it belongs to by its type and id, the request it was converted
        // into, and its owners and viewers as id lists.
        const family = taskRelatedFamily(payload.related_object_type);
        if (family) addFamilyId({ ids }, family, payload.related_object_id);
        addFamilyId({ ids }, 'request', payload.converted_to_request_id);
        addList('user', payload.owner_ids);
        addList('user', payload.viewer_ids);
      }
      if (entry.table === 'portfolio_requests' && label === 'portfolio_requests' && isPlainObject(payload)) {
        // A request names the project it was converted into.
        addFamilyId({ ids }, 'project', payload.converted_to_project_id);
      }
      if (entry.auditLabels.includes(label) && isPlainObject(payload) && isPlainObject(payload.renewal_task)) {
        // A contract's renewal marker names the decision task it created.
        addFamilyId({ ids }, 'task', payload.renewal_task.task_id);
      }
      if (entry.auditLabels.includes(label) && isPlainObject(payload) && Array.isArray(payload.middleware_application_ids)) {
        // An older interface writer kept the middleware applications as an id list in the payload.
        for (const applicationId of payload.middleware_application_ids) addFamilyId({ ids }, 'application', applicationId);
      }
    }
    // A value's linked values change (a child row of its dimension) names no value: its row does.
    if (kind === 'value' && row.action === 'update' && !valueName(row) && isUuid(row.record_id)) {
      categories.add(String(row.record_id).toLowerCase());
    }
    if (kind === 'set') collectSetIds({ ids }, label, row);
    if ((kind === 'amounts' || kind === 'allocations') && row.record_id) addVersionId({ versions }, row.record_id);
    if (kind === 'round_input' && isPlainObject(row.after_json ?? row.before_json)) {
      const payload = (row.after_json ?? row.before_json) as Record<string, unknown>;
      addVersionId({ versions }, payload.version_id);
    }
    if (kind === 'version' && row.record_id) addVersionId({ versions }, row.record_id);
    if ((kind === 'contract' || kind === 'project' || kind === 'request') && row.record_id
      && String(row.record_id).toLowerCase() !== recordId.toLowerCase()) {
      // Written from the contract, project or request: the record is the other object.
      addFamilyId({ ids }, kind, row.record_id);
    }
    if (kind === 'task' && row.record_id) addFamilyId({ ids }, 'task', row.record_id);
    // A process link is written from the process: `record_id` is the process. From a request,
    // `record_id` is the request and the payload the set of process ids.
    if (kind === 'business_process' && row.record_id) {
      if (String(row.record_id).toLowerCase() === recordId.toLowerCase()) {
        for (const payload of payloads(row)) {
          for (const value of linkSetIds(payload)) addFamilyId({ ids }, 'business_process', value);
        }
      } else {
        addFamilyId({ ids }, 'business_process', row.record_id);
      }
    }
    if (kind === 'assignment') {
      for (const payload of payloads(row)) {
        if (isPlainObject(payload) && isUuid(payload.app_instance_id)) instances.add(payload.app_instance_id.toLowerCase());
      }
    }
    // A deployment's companies name the deployment in `record_id`: the entry is titled by its environment.
    if (label === 'app_instance_companies' && isUuid(row.record_id)) instances.add(String(row.record_id).toLowerCase());
    // A deployment itself: its label beside its environment when the environment holds several.
    if (label === 'app_instances' && isUuid(row.record_id)) instances.add(String(row.record_id).toLowerCase());
    // An interface's binding or a shared configuration links a source and a target deployment: named when their
    // environment holds several, or replaced.
    if (label === 'interface_bindings' || label === 'interface_shared_configs') {
      for (const payload of payloads(row)) {
        if (!isPlainObject(payload)) continue;
        for (const key of ['source_instance_id', 'target_instance_id'] as const) {
          if (isUuid(payload[key])) instances.add(payload[key].toLowerCase());
        }
        // Where its job runs: any deployment of the workspace, named with its application.
        if (isUuid(payload.job_runner_instance_id)) {
          instances.add(payload.job_runner_instance_id.toLowerCase());
          runners.add(payload.job_runner_instance_id.toLowerCase());
        }
        // Its leg: named when the route has several.
        if (isUuid(payload.interface_leg_id)) legs.add(payload.interface_leg_id.toLowerCase());
        // Its instance, by name; the shared definition it joins.
        if (isUuid(payload.interface_instance_id)) interfaceInstances.add(payload.interface_instance_id.toLowerCase());
        addFamilyId({ ids }, 'interface_shared_leg', payload.shared_leg_id);
      }
    }
    // A leg joining a shared definition names it; an instance its companies; a network link its owner.
    if (label === 'interface_legs') {
      for (const payload of payloads(row)) {
        if (Array.isArray(payload)) for (const leg of payload) if (isPlainObject(leg)) {
          addFamilyId({ ids }, 'interface_shared_leg', leg.shared_leg_id);
          for (const field of ['source_application_id', 'target_application_id', 'from_relay_id', 'to_relay_id']) {
            addFamilyId({ ids }, 'application', leg[field]);
          }
        }
      }
    }
    if (label === 'interface_instances') {
      for (const payload of payloads(row)) if (isPlainObject(payload)) for (const id of linkSetIds(payload.company_ids)) addFamilyId({ ids }, 'company', id);
    }
    // A link's owner as it stands after the write (before it, for a removal).
    const link = label === 'interface_connection_links' ? (isPlainObject(row.after_json) ? row.after_json : row.before_json) : null;
    if (isPlainObject(link)) {
      for (const key of ['interface_binding_id', 'shared_config_id'] as const) if (isUuid(link[key])) linkOwners.add(link[key].toLowerCase());
    }
  };

  for (const row of rows) {
    const isRecord = entry.auditLabels.includes(row.table_name);
    collect(row.table_name, isRecord ? null : recordHistoryChildKind(entry, row.table_name), row);
  }
  return { ids, versions, axes, categories, instances, runners, legs, interfaceInstances, linkOwners, criteria, criterionOptions, costLines, linkLines };
}

/**
 * The dimensions or values a line's or a value's payload names that are no longer in the tenant: a
 * record deleted since (analytics is not data-scoped, so absent means deleted). They join the deleted
 * references, read as "a deleted analytics value" as any deleted reference is.
 */
function markDeleted(
  deleted: Map<FamilyKey, Set<string>>,
  family: FamilyKey,
  named: ReadonlySet<string>,
  found: ReadonlyArray<{ id: string }>,
) {
  const present = new Set(found.map((row) => row.id.toLowerCase()));
  for (const id of named) {
    if (present.has(id)) continue;
    let ids = deleted.get(family);
    if (!ids) deleted.set(family, (ids = new Set()));
    ids.add(id);
  }
}

/** The audit labels of an interface's operations, and those whose `record_id` is the interface itself. */
const INTERFACE_LABELS = [...interfacesRecord.auditLabels, ...Object.keys(interfacesRecord.children), 'interface_shared_legs', 'interface_shared_configs'];
const INTERFACE_RECORD_LABELS = new Set<string>([...interfacesRecord.auditLabels, ...Object.keys(interfacesRecord.childReads)]);

/**
 * The operations of the page's interface rows (`source_ref`), read on the tenant's time index in a
 * window of a minute around each row's time. A row's time is the moment it was written
 * (`clock_timestamp()`), not the start of its transaction; the interface commands and the
 * operations made of them write their journal at the end of each command, after their reads and
 * locks, so the rows of one operation lie seconds apart. The interfaces and connections they name
 * join the references to resolve, under the reader's rights.
 *
 * An operation may create a shared definition or configuration and attach others to it (an interface
 * file: the definition written, then each leg attached). The first row of the operation that joins
 * it, in the order of writing, is the one that made it shared; the later ones joined it.
 */
async function readInterfaceOperations(reader: ReferenceReader, tenantId: string, rows: AuditRow[], ids: Map<FamilyKey, Set<string>>) {
  const refs = new Map<string, string>();
  for (const row of rows) if (row.source_ref && INTERFACE_LABELS.includes(row.table_name)) refs.set(row.source_ref, row.created_at_text);
  const operations = new Map<string, InterfaceOperation>();
  if (refs.size === 0) return operations;
  const found: Array<{ id: string; ref: string; table_name: string; action: string; record_id: string | null; parent_table: string | null; parent_id: string | null;
    from_binding: string | null; to_config: string | null; connection_id: string | null; before_json: unknown; after_json: unknown }> = await reader.manager.query(
    `SELECT a.id::text AS id, a.source_ref AS ref, a.table_name, a.action, a.record_id::text AS record_id, a.parent_table, a.parent_id::text AS parent_id,
            a.before_json->>'interface_binding_id' AS from_binding, a.after_json->>'shared_config_id' AS to_config,
            a.after_json->>'connection_id' AS connection_id,
            CASE WHEN a.action = 'update' AND a.table_name IN ('interface_legs', 'interface_bindings') THEN a.before_json END AS before_json,
            CASE WHEN a.action = 'update' AND a.table_name IN ('interface_legs', 'interface_bindings') THEN a.after_json END AS after_json
       FROM unnest($2::text[], $3::timestamptz[]) AS o(ref, at)
       JOIN audit_log a ON a.tenant_id = $1 AND a.created_at BETWEEN o.at - interval '1 minute' AND o.at + interval '1 minute'
                       AND a.source_ref = o.ref AND a.table_name = ANY($4::text[])
      ORDER BY a.created_at, a.id`,
    [tenantId, [...refs.keys()], [...refs.values()], INTERFACE_LABELS],
  );
  for (const row of found) {
    let operation = operations.get(row.ref);
    if (!operation) operations.set(row.ref, (operation = { interfaces: new Set(), created: new Set(), madeShared: new Map(), movedLinks: new Map() }));
    const id = (value: string | null) => (isUuid(value) ? value.toLowerCase() : null);
    const intf = row.parent_table === 'interfaces' ? id(row.parent_id) : INTERFACE_RECORD_LABELS.has(row.table_name) ? id(row.record_id) : null;
    if (intf) {
      operation.interfaces.add(intf);
      addFamilyId({ ids }, 'interface', intf);
    }
    if (row.action === 'create' && (row.table_name === 'interface_shared_legs' || row.table_name === 'interface_shared_configs') && id(row.record_id)) {
      operation.created.add(id(row.record_id)!);
    }
    const binding = id(row.from_binding);
    if (row.table_name === 'interface_connection_links' && row.action === 'update' && binding && id(row.to_config) && id(row.connection_id)) {
      operation.movedLinks.set(binding, [...(operation.movedLinks.get(binding) ?? []), id(row.connection_id)!]);
      addFamilyId({ ids }, 'connection', row.connection_id);
    }
  }
  // The rows, in the order of writing, that make a leg or a binding join a definition or a configuration the operation created.
  for (const row of found) {
    const operation = operations.get(row.ref)!;
    const pairs = row.table_name === 'interface_legs' && Array.isArray(row.after_json)
      ? row.after_json.filter(isPlainObject).map((leg) => [(Array.isArray(row.before_json) ? row.before_json : []).find((old) => isPlainObject(old) && old.id === leg.id)?.shared_leg_id, leg.shared_leg_id])
      : isPlainObject(row.before_json) && isPlainObject(row.after_json) ? [[row.before_json.shared_config_id, row.after_json.shared_config_id]] : [];
    for (const [was, now] of pairs) {
      const joined = isUuid(now) ? now.toLowerCase() : null;
      if (joined && was !== now && operation.created.has(joined) && !operation.madeShared.has(joined)) operation.madeShared.set(joined, row.id);
    }
  }
  return operations;
}

/**
 * The instances, bindings and shared configurations the page names, current, else as their last
 * journal row keeps them; the legs, instances and deployments a link's binding or configuration
 * names join the page's reads. Two statements per table at most.
 */
async function readInterfaceRows(reader: ReferenceReader, tenantId: string, collected: ReturnType<typeof collectPageIds>) {
  const rows = new Map<string, Record<string, unknown>>();
  const read = async (table: 'interface_bindings' | 'interface_shared_configs' | 'interface_instances', wanted: string[]) => {
    if (wanted.length === 0) return;
    const current: Array<{ row: Record<string, unknown> }> = await reader.manager.query(
      `SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.tenant_id = $1 AND t.id = ANY($2::uuid[])`, [tenantId, wanted]);
    for (const { row } of current) rows.set(String(row.id).toLowerCase(), row);
    const gone = wanted.filter((id) => !rows.has(id));
    if (gone.length === 0) return;
    const kept: Array<{ id: string; row: unknown }> = await reader.manager.query(
      `SELECT DISTINCT ON (record_id) record_id::text AS id, COALESCE(after_json, before_json) AS row
         FROM audit_log
        WHERE tenant_id = $1 AND table_name = $2 AND record_id = ANY($3::uuid[])
        ORDER BY record_id, created_at DESC, id DESC`, [tenantId, table, gone]);
    for (const { id, row } of kept) if (isPlainObject(row)) rows.set(id.toLowerCase(), row);
  };
  const owners = [...collected.linkOwners];
  await read('interface_bindings', owners);
  await read('interface_shared_configs', owners.filter((id) => !rows.has(id)));
  for (const row of rows.values()) {
    for (const key of ['source_instance_id', 'target_instance_id']) if (isUuid(row[key])) collected.instances.add(String(row[key]).toLowerCase());
    if (isUuid(row.interface_leg_id)) collected.legs.add(String(row.interface_leg_id).toLowerCase());
    if (isUuid(row.interface_instance_id)) collected.interfaceInstances.add(String(row.interface_instance_id).toLowerCase());
  }
  await read('interface_instances', [...collected.interfaceInstances]);
  return rows;
}

/**
 * `recordReadable: false` is a reader who may not open the record itself (the audit log detail of
 * a child row, for a person without the record's module): the references are still named under
 * their own families' rights, and none of the record's own data below is read (its versions,
 * dimensions, entity labels, deployments and scoring). The record history only reads a page once
 * the record is visible, so it keeps the default.
 */
export async function loadPageContext(
  ctx: PageContextReader,
  entry: RecordHistoryRecord,
  id: string,
  rows: AuditRow[],
  reader: ReferenceReader,
  options: { recordReadable?: boolean; costLinkNames?: boolean } = {},
): Promise<PageContext> {
  const tenantId = ctx.tenantId;
  const collected = collectPageIds(rows, entry, id);
  const readable = readableFamilies(ctx);
  const recordReadable = options.recordReadable !== false;
  if (!recordReadable) {
    for (const set of [collected.versions, collected.axes, collected.categories, collected.instances, collected.runners, collected.legs, collected.interfaceInstances, collected.linkOwners, collected.criteria, collected.criterionOptions]) {
      set.clear();
    }
  }
  const interfacePage = recordReadable && (entry.table === 'interfaces' || entry.table === 'interface_shared_legs');
  // The network links of an interface or a shared leg, and the server a job runs on, require unrestricted Infrastructure access.
  if (interfacePage && (readable.connection || readable.asset) && await resolveBusinessContributorScopeForUser(reader, 'infrastructure')) {
    readable.connection = false;
    readable.asset = false;
  }
  const operations = interfacePage ? await readInterfaceOperations(reader, tenantId, rows, collected.ids) : new Map<string, InterfaceOperation>();
  const interfaceRows = interfacePage ? await readInterfaceRows(reader, tenantId, collected) : new Map<string, Record<string, unknown>>();

  const users: Map<string, ReferenceRow> = new Map();
  const { rows: references, deleted } = await resolveReferences(reader, collected.ids, readable);
  // A shared leg deleted since is named by its removal in the journal.
  const goneDefinitions = interfacePage ? Array.from(deleted.get('interface_shared_leg') ?? []) : [];
  if (goneDefinitions.length > 0) {
    const named: Array<{ id: string; name: string | null }> = await reader.manager.query(
      `SELECT DISTINCT ON (record_id) record_id::text AS id, before_json->>'name' AS name
         FROM audit_log
        WHERE tenant_id = $1 AND table_name = 'interface_shared_legs' AND action = 'delete' AND record_id = ANY($2::uuid[])
        ORDER BY record_id, created_at DESC`,
      [tenantId, goneDefinitions],
    );
    for (const row of named.filter((one) => one.name?.trim())) {
      const definitionId = row.id.toLowerCase();
      if (!references.has('interface_shared_leg')) references.set('interface_shared_leg', new Map());
      references.get('interface_shared_leg')!.set(definitionId, { id: definitionId, label: row.name!.trim() });
      deleted.get('interface_shared_leg')!.delete(definitionId);
    }
  }
  const userRows = references.get('user');
  if (userRows) for (const [userId, row] of userRows) users.set(userId, row);

  const versions: PageContext['versions'] = new Map();
  if (collected.versions.size > 0) {
    const rows: Array<{ id: string; version_name: string | null; budget_year: number | string | null }> = await reader.manager.query(
      `SELECT id::text AS id, version_name, budget_year
         FROM spend_versions
        WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, Array.from(collected.versions)],
    );
    for (const row of rows) {
      versions.set(row.id.toLowerCase(), {
        name: row.version_name ?? null,
        year: row.budget_year == null ? null : Number(row.budget_year),
      });
    }
  }

  const dimensions = new Map<string, string>();
  const categories = new Map<string, string>();
  if (collected.axes.size > 0) {
    const rows: Array<{ id: string; name: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, name FROM analytics_axes WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, Array.from(collected.axes)],
    );
    for (const row of rows) if (row.name) dimensions.set(row.id.toLowerCase(), row.name);
    markDeleted(deleted, 'analytics_axis', collected.axes, rows);
  }
  if (collected.categories.size > 0) {
    const rows: Array<{ id: string; name: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, name FROM analytics_categories WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, Array.from(collected.categories)],
    );
    for (const row of rows) if (row.name) categories.set(row.id.toLowerCase(), row.name);
    markDeleted(deleted, 'analytics_category', collected.categories, rows);
  }

  // A readable budget line already names its dimensions and values. If they have gone, recover
  // just their last names from the deletion entries. Keep the deleted marker when no name survives.
  if (entry.table === 'spend_items' && recordReadable) {
    const axes = [...collected.axes].filter(axis => !dimensions.has(axis));
    const values = [...collected.categories].filter(value => !categories.has(value));
    if (axes.length || values.length) {
      const names: Array<{ table_name: string; id: string; name: string }> = await reader.manager.query(
        `SELECT DISTINCT ON (table_name, record_id) table_name, record_id::text AS id, before_json->>'name' AS name
           FROM audit_log a
          WHERE tenant_id = $1 AND action = 'delete' AND jsonb_typeof(before_json->'name') = 'string'
            AND ((table_name = 'analytics_axes' AND record_id = ANY($2::uuid[]))
              OR (table_name = 'analytics_categories' AND record_id = ANY($3::uuid[])))
          ORDER BY table_name, record_id, created_at DESC, a.id DESC`,
        [tenantId, axes, values],
      );
      for (const row of names) {
        if (row.name.trim()) (row.table_name === 'analytics_axes' ? dimensions : categories).set(row.id, row.name);
      }
    }
  }

  // A connection's endpoints and a segment's equipment store an entity code; the connection page
  // names it as its IT settings do, never the raw code.
  const entityLabels = new Map<string, string>();
  if (recordReadable && entry.table === 'connections') {
    const rows: Array<{ code: string | null; label: string | null }> = await reader.manager.query(
      `SELECT entity->>'code' AS code, entity->>'label' AS label
         FROM tenants t
         CROSS JOIN LATERAL jsonb_array_elements(
           CASE WHEN jsonb_typeof(t.metadata->'it_ops'->'entities') = 'array'
                THEN t.metadata->'it_ops'->'entities' ELSE '[]'::jsonb END
         ) AS entity
        WHERE t.id = $1`,
      [tenantId],
    );
    for (const row of rows) {
      if (row.code && row.label) entityLabels.set(row.code.toLowerCase(), row.label);
    }
  }

  // An assignment and a deployment's companies name the deployment; the entry is titled by its environment. Only
  // the record's own deployments are read: they are part of the application the person reads.
  const instances = new Map<string, string | null>();
  if (entry.table === 'applications' && collected.instances.size > 0) {
    const rows: Array<{ id: string; environment: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, environment
         FROM app_instances
        WHERE tenant_id = $1 AND application_id = $2 AND id = ANY($3::uuid[])`,
      [tenantId, id, Array.from(collected.instances)],
    );
    for (const row of rows) instances.set(row.id.toLowerCase(), row.environment ?? null);
  }
  // Their label's pieces: an entry on a deployment whose environment holds several names it whole.
  // An interface's bindings: the deployments they link, named the same way.
  const bindingInstances = interfacePage ? Array.from(collected.instances) : [];
  const instanceLabels = instances.size > 0 || bindingInstances.length > 0
    ? await readDeploymentDesignations(reader.manager, tenantId, [...instances.keys(), ...bindingInstances])
    : new Map<string, DeploymentDesignation>();
  // A deployment deleted since reads as the journal keeps it: its environment and its name, from its
  // last own row (under this application, on an application's page).
  const gone = entry.table === 'applications' ? Array.from(collected.instances).filter((instanceId) => !instances.has(instanceId))
    : bindingInstances.filter((instanceId) => !instanceLabels.has(instanceId));
  if (gone.length > 0) {
    const rows: Array<{ id: string; payload: unknown }> = await reader.manager.query(
      `SELECT DISTINCT ON (record_id) record_id::text AS id, COALESCE(after_json, before_json) AS payload
         FROM audit_log
        WHERE tenant_id = $1 AND table_name = 'app_instances' AND record_id = ANY($3::uuid[])
          AND ($2::uuid IS NULL OR (parent_table = 'applications' AND parent_id = $2))
        ORDER BY record_id, created_at DESC`,
      [tenantId, entry.table === 'applications' ? id : null, gone],
    );
    for (const row of rows) {
      const payload = isPlainObject(row.payload) ? row.payload : {};
      const environment = typeof payload.environment === 'string' && payload.environment.trim() ? payload.environment.trim() : null;
      if (!environment) continue;
      const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null;
      const instanceId = row.id.toLowerCase();
      if (entry.table === 'applications') instances.set(instanceId, environment);
      // Its companies are not kept on its row: the name alone tells it apart, if it had one.
      instanceLabels.set(instanceId, { id: instanceId, application_id: String(payload.application_id ?? id), environment, name, companies: [], shared: false, alone: !name });
    }
  }

  // The application of each deployment an interface names: the ends of its flows and the places of its jobs.
  const deploymentApplications = new Map<string, string>();
  const placed = ['interfaces', 'interface_shared_legs'].includes(entry.table) ? Array.from(instanceLabels.keys()) : Array.from(collected.runners);
  const owners = [...new Set(placed.flatMap((instanceId) => instanceLabels.get(instanceId)?.application_id ?? []))];
  if (owners.length > 0) {
    const rows: Array<{ id: string; name: string }> = await reader.manager.query(
      `SELECT id::text AS id, name FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, owners]);
    for (const row of rows) deploymentApplications.set(row.id, row.name);
  }

  // The leg of each binding, by its type: the current legs of the interface, else, for a leg removed
  // since, the type its last snapshot in the journal keeps (none when the journal never named it).
  const bindingLegs = new Map<string, string>();
  if (entry.table === 'interfaces' && collected.legs.size > 0) {
    // A leg of a network link's binding is one of the interface's own legs.
    const rows: Array<{ id: string; leg_type: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, leg_type
         FROM interface_legs
        WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])`,
      [tenantId, id, Array.from(collected.legs)],
    );
    for (const row of rows) if (row.leg_type) bindingLegs.set(row.id.toLowerCase(), row.leg_type);
    const goneLegs = Array.from(collected.legs).filter((legId) => !bindingLegs.has(legId));
    if (goneLegs.length > 0) {
      const kept: Array<{ id: string; leg_type: string | null }> = await reader.manager.query(
        `SELECT DISTINCT ON (lower(leg->>'id')) lower(leg->>'id') AS id, leg->>'leg_type' AS leg_type
           FROM audit_log a
           CROSS JOIN LATERAL jsonb_array_elements(
             (CASE WHEN jsonb_typeof(a.after_json) = 'array' THEN a.after_json ELSE '[]'::jsonb END)
             || (CASE WHEN jsonb_typeof(a.before_json) = 'array' THEN a.before_json ELSE '[]'::jsonb END)
           ) AS leg
          WHERE a.tenant_id = $1 AND a.table_name = 'interface_legs' AND a.record_id = $2
            AND lower(leg->>'id') = ANY($3::text[])
          ORDER BY lower(leg->>'id'), a.created_at DESC`,
        [tenantId, id, goneLegs],
      );
      for (const row of kept) if (row.leg_type) bindingLegs.set(row.id, row.leg_type);
    }
  }

  // The scoring of a project or a request: the criteria and options its rows name, as the scoring
  // tab names them. They are the tenant's portfolio settings, read by whoever reads the record.
  const criteria = new Map<string, string>();
  const criterionOptions = new Map<string, string>();
  if (collected.criteria.size > 0 || collected.criterionOptions.size > 0) {
    const criterionRows: Array<{ id: string; name: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, name FROM portfolio_criteria WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, Array.from(collected.criteria)],
    );
    for (const row of criterionRows) if (row.name) criteria.set(row.id.toLowerCase(), row.name);
    const optionRows: Array<{ id: string; label: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, label FROM portfolio_criterion_values WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, Array.from(collected.criterionOptions)],
    );
    for (const row of optionRows) criterionOptions.set(row.id.toLowerCase(), row.label ?? '');
  }

  // The lines a costs row names, read under the reader's own transaction (their data access), with
  // or without a right on the budget (E3-7): the Costs tab names them so.
  const costLines: PageContext['costLines'] = new Map();
  // The History of a project or a request names its linked lines to a reader of the costs the same
  // way (N3): the lines read under their data access, with or without a right on the budget. The
  // audit log detail (`costLinkNames` absent) and a reader without the costs right keep the rule of
  // the budget right.
  const costLinkNames = options.costLinkNames === true
    && (entry.table === 'portfolio_projects' || entry.table === 'portfolio_requests')
    && hasLevel(ctx, 'portfolio_costs', 'reader');
  if (costLinkNames) for (const lineId of collected.linkLines) collected.costLines.add(lineId);
  if (collected.costLines.size > 0) {
    const rows: Array<{ id: string; item_number: number | null; label: string | null }> = await reader.manager.query(
      `SELECT id::text AS id, item_number, COALESCE(NULLIF(product_name, ''), NULLIF(description, '')) AS label
         FROM spend_items
        WHERE tenant_id = $1 AND id = ANY($2::uuid[])${naturesAnd(null, BUDGET_NATURES)}`,
      [tenantId, Array.from(collected.costLines)],
    );
    for (const row of rows) {
      costLines.set(row.id.toLowerCase(), {
        kind: 'budget_line', id: row.id, label: row.label, reference: row.item_number == null ? null : `BL-${row.item_number}`,
      });
    }
  }

  return {
    entry, recordId: id, users, versions, references, deleted, readable, dimensions, categories, entityLabels, instances, instanceLabels,
    ...(deploymentApplications.size > 0 ? { deploymentApplications } : {}),
    ...(bindingLegs.size > 0 ? { bindingLegs } : {}),
    ...(interfaceRows.size > 0 ? { interfaceRows } : {}),
    ...(operations.size > 0 ? { operations } : {}),
    criteria, criterionOptions, costLines, ...(costLinkNames ? { costLinkLines: costLines } : {}),
  };
}
