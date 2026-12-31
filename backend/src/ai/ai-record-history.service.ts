import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { moduleRightRequired } from '../auth/module-right-required';
import { RECORD_HISTORY, recordHistoryEntry } from '../audit/record-history.inventory';
import {
  RecordHistoryService,
  type RecordHistoryActor,
  type RecordHistoryItem,
  type RecordHistorySubject,
} from '../audit/record-history.service';
import { hasLevel } from '../common/relations/relations-access';
import { resolveBudgetLine, resolveToUuid } from '../common/resolve-item-id';
import { BUDGET_LINE_TABLE } from '../spend/budget-nature';
import { PRODUCT_NAME } from '../config/product';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { AnalyticsDimensionAmbiguity } from './ai-analytics-dimensions-context';
import { entityNotFound, isUuid } from './ai-entity-reference.util';
import { AiPolicyService, missingRightMessage } from './ai-policy.service';
import { AiQueryExecutor } from './query/ai-query.executor';
import { AI_ADDRESS_FIELDS } from './query/ai-interface-jobs';
import { AI_PERSON_WITHOUT_NAME } from './query/ai-support.query';
import { AI_CODE_LISTS as L, AiCodeNamer, aiNamesLanguage, type AiCodeList, type AiNamesLanguage } from './ai-code-names';
import { aiResourceLabel } from './ai-role-labels';
import { SHIPPED_EMPLOYMENT_TYPE_LABELS } from '../it-ops-settings/catalog-shipped-labels.data';
import type { AiScreenLanguage } from './ai-unread-families';
import type { Resource } from '../permissions/permissions.service';
import {
  AI_DETAIL_ENTITY_TYPES,
  type AiDetailEntityType,
  type AiExecutionContextWithManager,
  type AiQueryEntityType,
} from './ai.types';

/**
 * The history of one record for Plaid and the MCP server (`get_record_history`), read by the
 * service of the History tab (`audit/record-history.service.ts`): the same entries, the same
 * rights, the same data access. Nothing is rebuilt here.
 *
 * The families with a history are the AI families whose table is in the history inventory
 * (`audit/record-history.inventory.ts`): a budget line is `spend_items` (both natures), a project
 * `portfolio_projects`, a request `portfolio_requests`, a working-day calendar `working_day_profiles`,
 * a contributor `portfolio_team_member_configs`, every other family carries its table's name. Every table of the inventory has its AI family (the
 * cost centers, analytics dimensions and working-day calendars since Plaid L9). A table that joins
 * the inventory with the name of an AI family becomes readable here with no change; one that no AI
 * family reads would stay out.
 */

function aiFamilyOfHistoryTable(table: string): AiDetailEntityType | null {
  if (table === BUDGET_LINE_TABLE) return 'budget_lines';
  if (table === 'portfolio_projects') return 'projects';
  if (table === 'portfolio_requests') return 'requests';
  if (table === 'working_day_profiles') return 'working_day_calendars';
  if (table === 'portfolio_team_member_configs') return 'contributors';
  return (AI_DETAIL_ENTITY_TYPES as readonly string[]).includes(table) ? table as AiDetailEntityType : null;
}

/** AI family → the table of `GET /records/:table/:id/history`. */
export const AI_RECORD_HISTORY_TABLES: ReadonlyMap<AiDetailEntityType, string> = new Map(
  Object.keys(RECORD_HISTORY).flatMap((table) => {
    const family = aiFamilyOfHistoryTable(table);
    // A utility's history is that of its row, kept when it changes type.
    if (table === 'technologies') return [['technologies', table] as const, ['utilities', table] as const];
    return family ? [[family, table] as const] : [];
  }),
);

/** The AI families whose records have a History tab, sorted. */
export const AI_RECORD_HISTORY_ENTITY_TYPES: readonly AiDetailEntityType[] = Array.from(AI_RECORD_HISTORY_TABLES.keys()).sort();

/** A family in plain words: "budget lines", "working-day calendars" (as the menu writes it). */
function familyWords(entityType: string): string {
  return entityType === 'working_day_calendars' ? 'working-day calendars' : entityType.replace(/_/g, ' ');
}

/** The families in plain words: "budget lines", "business processes". */
export const AI_RECORD_HISTORY_FAMILY_WORDS = AI_RECORD_HISTORY_ENTITY_TYPES.map(familyWords).join(', ');

/** The refusal of a family without a History tab lists the supported families. */
export function noRecordHistoryMessage(entityType: string): string {
  const families = AI_RECORD_HISTORY_ENTITY_TYPES;
  return `This record has no history in ${PRODUCT_NAME}: ${familyWords(String(entityType))} have no History tab. `
    + `The records with a history are: ${families.map(familyWords).join(', ')}.`;
}

/** What the entries are, said with every page. */
export const AI_RECORD_HISTORY_NOTE = 'These are the entries of the record\'s History tab, newest first, and nothing more: '
  + 'an update with no visible change is left out, and a reference the person may not read is given as hidden. '
  + 'A record with deleted: true no longer exists: say it was deleted, never that the person cannot read it. A value of a fixed list (a status, a priority...) comes with before_label '
  + 'and after_label, the words of the History tab in the person\'s language: quote them. On an interface or a shared flow, '
  + 'scope.interfaces counts the other interfaces one operation changed (on a shared flow, all of them), on its first entry; '
  + 'an address of a job (source_addresses, target_addresses, monitoring_url; source_endpoint and target_endpoint in older entries) says only that it was added, changed or removed: its values are read on the History tab. '
  + 'A task moved to another record reads as removed here with movedTo, the record it went to; on the other record, as added with movedFrom. '
  + 'On the amounts of a budget line, before and after are the totals of the year, and months the months whose amount changed; with monthlyOnly, the total is the same and those months were redistributed. '
  + 'next_cursor reads the older entries.';

export type GetRecordHistoryInput = {
  entity_type: AiDetailEntityType;
  entity_id: string;
  cursor?: string;
  limit?: number;
};

export type AiRecordHistoryEntryDto = {
  at: string;
  action: string;
  actor: RecordHistoryActor;
  subject: RecordHistorySubject;
  changes: unknown[];
  /** One operation that changed several interfaces: how many others (from a shared leg, how many in all). */
  scope?: { interfaces: number };
};

export type AiRecordHistoryDto = {
  entity: { type: AiDetailEntityType; id: string };
  items: AiRecordHistoryEntryDto[];
  returned: number;
  next_cursor: string | null;
  truncated: boolean;
  complete: boolean;
  note: string;
};

/** An email, which the History tab gives for a person without a name (`REFERENCE_FAMILIES.user`). */
const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** A person's label without the email the History tab falls back to: `AI_PERSON_WITHOUT_NAME`. */
function personLabel(label: unknown): unknown {
  return typeof label === 'string' && EMAIL.test(label.trim()) ? AI_PERSON_WITHOUT_NAME : label;
}

/**
 * A value of an entry as Plaid and the MCP server give it: a person by their name only, never
 * their id or their email; another reference without its uuid when it has a business one (`TEC-3`,
 * `BL-5`), which the answer names. A reference without one keeps its id, the only handle on it.
 * A record that no longer exists is `deleted` alone, without the `hidden` of one the person may not
 * read: the service says deleted only to a reader of its module. The History tab of the screen is
 * unchanged.
 */
function withoutRawIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutRawIds);
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  const person = record.kind === 'user';
  const named = person || (typeof record.kind === 'string' && typeof record.id === 'string'
    && typeof record.reference === 'string' && record.reference.trim() !== '');
  return Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => !(named && key === 'id') && !(record.deleted === true && key === 'hidden'))
      .map(([key, entry]) => [key, person && key === 'label' ? personLabel(entry) : withoutRawIds(entry)]),
  );
}

/**
 * The fields the History tab names from a list, named here in the person's words with the lists of
 * `ai-code-names.ts` (a fixed list copied from the screens, or the workspace's catalog): by table
 * (a field of the record itself), by table for its child rows (a version's allocation method, a
 * line's contact role), or by field (a child row's, wherever it appears: a vulnerability row is a
 * child of a technology). The tab's other lists have no name here yet: their values stay as stored.
 */
export const RECORD_HISTORY_LISTS: {
  records: Readonly<Record<string, Readonly<Record<string, AiCodeList>>>>;
  recordChildren: Readonly<Record<string, Readonly<Record<string, AiCodeList>>>>;
  children: Readonly<Record<string, AiCodeList>>;
} = {
  records: {
    tasks: { status: L.taskStatus, priority_level: L.taskPriority },
    portfolio_projects: { status: L.projectStatus, origin: L.projectOrigin },
    portfolio_requests: { status: L.requestStatus },
    incidents: { status: L.incidentStatus, severity: L.incidentSeverity, category: L.incidentCategory },
    [BUDGET_LINE_TABLE]: { status: L.enabled, nature: L.budgetNature, run_build: L.runBuild },
    cost_centers: { kind: L.costCenterKind },
    business_processes: { process_type: L.processType },
    contracts: { status: L.enabled, billing_frequency: L.billingFrequency },
    contacts: { supplier_role: L.contactRole, country: L.country },
    companies: { country_iso: L.country },
    locations: { country_iso: L.country, provider: L.serverProvider },
    working_day_profiles: { country_iso: L.country },
    documents: { status: L.documentStatus },
    analytics_axes: { applies_to: L.lineUsage },
    analytics_categories: { applies_to: L.lineUsage },
    applications: {
      status: L.enabled,
      lifecycle: L.lifecycle,
      category: L.applicationCategory,
      criticality: L.businessCriticality,
      cyber_criticality: L.cyberCriticality,
      recovery_wave: L.recoveryWave,
      data_class: L.dataClass,
      hosting_model: L.hostingModel,
      users_mode: L.usersMode,
      environment: L.environment,
    },
    assets: { status: L.lifecycle, kind: L.serverKind, environment: L.environment, admin_zone: L.adminZone, domain: L.domain, provider: L.assetProvider },
    interfaces: {
      lifecycle: L.lifecycle,
      criticality: L.businessCriticality,
      data_class: L.dataClass,
      interface_type: L.interfaceType,
      data_category: L.interfaceDataCategory,
      integration_route_type: L.routeType,
    },
    connections: { lifecycle: L.lifecycle, criticality: L.businessCriticality, data_class: L.dataClass, topology: L.topology, risk_mode: L.riskMode },
    technologies: { kind: L.softwareType, lifecycle: L.lifecycle, family: L.technologyFamily, hosting_type: L.hostingType, admin_zone: L.adminZone },
    // A person's status, and their account type (no provider: a local account).
    users: { status: L.userStatus, external_auth_provider: L.accountType },
    // A right of the role, added, removed or moved from one level to another.
    roles: { permission: L.rightLevel },
  },
  recordChildren: {
    // An application's and an interface's data residency rows: a country each. A deployment
    // added or removed reads as its environment (`instance`), as the History tab names it.
    applications: { owner_type: L.ownerType, environment: L.environment, country_iso: L.country, instance: L.environment },
    // An interface instance's lifecycle and attachment.
    interfaces: { country_iso: L.country, lifecycle: L.lifecycle, attachment_environment: L.environment, interface_instance: L.environment },
    [BUDGET_LINE_TABLE]: { allocation_method: L.allocationMethod, role: L.contactRole },
    contracts: { role: L.contactRole },
    // A person's data access: its mode, and the level of a node that changed.
    users: { data_access_mode: L.dataAccessMode, data_access_node: L.dataAccessLevel },
  },
  children: {
    vulnerability_state: L.vulnerabilityState,
    // A server's role on an application, wherever its assignment appears.
    server_role: L.serverRole,
  },
};

/**
 * An interface's bindings and network links name their environment, and a binding its
 * status (a lifecycle).
 */
const INTERFACE_CHILD_LISTS: Readonly<Record<string, AiCodeList>> = { environment: L.environment, status: L.lifecycle };

/**
 * A change of a list field with the History tab's words for its values (`before_label`,
 * `after_label`), in the namer's language; a bare language names the fixed lists only. A person's
 * and a role's lines also name the codes they carry beside their values (`peopleAndRoleWords`).
 */
export function withStateLabels(
  change: unknown,
  table: string,
  subject: RecordHistorySubject,
  names: AiCodeNamer | AiNamesLanguage,
): unknown {
  if (!change || typeof change !== 'object') return change;
  const entry = change as { field?: unknown; before?: unknown; after?: unknown };
  const field = String(entry.field ?? '');
  const list = RECORD_HISTORY_LISTS.children[field]
    ?? (subject.kind === 'record'
      ? RECORD_HISTORY_LISTS.records[table]?.[field]
      : RECORD_HISTORY_LISTS.recordChildren[table]?.[field]
        ?? (table === 'interfaces' ? INTERFACE_CHILD_LISTS[field] : undefined));
  const namer = typeof names === 'string' ? new AiCodeNamer(names) : names;
  const words = peopleAndRoleWords(change as Record<string, unknown>, table, subject, namer);
  if (!list) return words ? { ...entry, ...words } : change;
  // No provider is a local account, as the users grid says.
  const code = (value: unknown) => (list === L.accountType && value === null ? 'local' : value);
  const before = namer.name(list, code(entry.before));
  const after = namer.name(list, code(entry.after));
  return { ...entry, ...words, ...(before ? { before_label: before } : {}), ...(after ? { after_label: after } : {}) };
}

/**
 * The codes a person's and a role's lines carry beside their values, in the History tab's words: the
 * right of a role (`resource_label`; a right the Roles screen does not show is a former one), and
 * the level and the type of a data access node added or removed (`access_label`, `node.type_label`).
 */
function peopleAndRoleWords(
  change: Record<string, unknown>,
  table: string,
  subject: RecordHistorySubject,
  namer: AiCodeNamer,
): Record<string, unknown> | null {
  if (table === 'roles' && subject.kind === 'record' && change.field === 'permission' && typeof change.resource === 'string') {
    const label = aiResourceLabel(change.resource as Resource, namer.language as AiScreenLanguage) ?? namer.name(L.formerRight, 'former');
    return label ? { resource_label: label } : null;
  }
  if (table === 'users' && subject.kind !== 'record' && change.field === 'data_access_node') {
    const words: Record<string, unknown> = {};
    const access = namer.name(L.dataAccessLevel, change.access);
    if (access) words.access_label = access;
    const node = change.node && typeof change.node === 'object' ? change.node as Record<string, unknown> : null;
    const type = node ? namer.name(L.dataAccessNodeType, node.type) : null;
    if (node && type) words.node = { ...node, type_label: type };
    return words;
  }
  return null;
}

/**
 * A deployment, and a server of a deployment, titled by the deployment's environment: its name next
 * to it (`label_name`), as the History tab titles them.
 */
export function withSubjectName(subject: RecordHistorySubject, namer: AiCodeNamer): RecordHistorySubject {
  const entry = subject as { kind?: unknown; label?: unknown; environment?: unknown };
  // An interface instance: its name in `label`, its attachment beside it.
  if (entry.kind === 'interface_instance') {
    const name = namer.name(L.environment, entry.environment);
    return name ? ({ ...subject, environment_name: name } as RecordHistorySubject) : subject;
  }
  if (entry.kind !== 'instance' && entry.kind !== 'assignment') return subject;
  const name = namer.name(L.environment, entry.label);
  return name ? ({ ...subject, label_name: name } as RecordHistorySubject) : subject;
}

/** A contract type KANAP ships (`code`), by its name in the person's language, as the History tab names it. */
function contractTypeNamed(value: unknown, language: AiScreenLanguage): unknown {
  const code = value && typeof value === 'object' ? (value as { code?: unknown }).code : undefined;
  const labels = typeof code === 'string' && Object.hasOwn(SHIPPED_EMPLOYMENT_TYPE_LABELS, code) ? SHIPPED_EMPLOYMENT_TYPE_LABELS[code] : undefined;
  return labels ? { ...(value as object), label: labels[language] } : value;
}

/**
 * One entry as Plaid and the MCP server read it. An interface instance added or removed is said as
 * an event on the instance (its title alone on the History tab), with the reach of an operation over several interfaces. The addresses of a job are not given.
 */
export function aiHistoryEntry(item: RecordHistoryItem, table: string, namer: AiCodeNamer): AiRecordHistoryEntryDto {
  const subject = item.subject as RecordHistorySubject & { environment?: string };
  const jobEvent = subject.kind === 'interface_job' && item.changes.length === 0 && (item.action === 'create' || item.action === 'delete')
    ? [{ field: 'interface_job', event: item.action === 'create' ? 'added' : 'removed', [item.action === 'create' ? 'after' : 'before']: subject.label ?? null }]
    : [];
  const instanceEvent = subject.kind === 'interface_instance' && item.changes.length === 0 && (item.action === 'create' || item.action === 'delete')
    ? [{ field: 'interface_instance', event: item.action === 'create' ? 'added' : 'removed', [item.action === 'create' ? 'after' : 'before']: subject.label ?? subject.environment ?? null }]
    : [];
  return {
    at: item.at,
    action: item.action,
    actor: withoutActorEmail(item.actor),
    subject: withSubjectName(withoutRawIds(item.subject) as RecordHistorySubject, namer),
    changes: [...instanceEvent, ...jobEvent, ...item.changes].map((change: { field?: unknown; text?: unknown; before?: unknown; after?: unknown }) => {
      if (table === 'interfaces' && AI_ADDRESS_FIELDS.has(change.field)) {
        return { field: change.field, event: change.before == null ? 'added' : change.after == null ? 'removed' : 'changed', value_withheld: true };
      }
      const labelled = withStateLabels(withoutRawIds(change), table, item.subject, namer) as Record<string, unknown>;
      if (table === 'portfolio_team_member_configs' && change.field === 'employment_type_id') {
        for (const side of ['before', 'after']) if (side in labelled) labelled[side] = contractTypeNamed(labelled[side], namer.language);
      }
      return labelled;
    }),
    ...(item.scope ? { scope: item.scope } : {}),
  };
}

/**
 * The author as the History tab shows them. A person is named, an import by the person who ran
 * it, and a person without a name is not given by their email.
 */
function withoutActorEmail(actor: RecordHistoryActor): RecordHistoryActor {
  return actor.name ? { ...actor, name: personLabel(actor.name) as string } : actor;
}

/**
 * A budget line by the reference a screen shows. `OPEX-n` and `CAPEX-n` are `OPX-n` and `CPX-n`.
 * The detail reads the same reference (`resolveBudgetLine`): the line number first, then the
 * legacy number.
 */
async function budgetLineId(value: string, manager: EntityManager): Promise<string> {
  const ref = value.replace(/^OPEX-/i, 'OPX-').replace(/^CAPEX-/i, 'CPX-');
  return (await resolveBudgetLine(ref, manager)).id;
}

/**
 * The pages read at most for one call when they come back empty with a cursor: the History tab
 * leaves out an update with no visible change, so a page of such updates is empty though older
 * entries exist.
 */
const MAX_HISTORY_PAGE_READS = 5;

function isModuleRightRefusal(error: unknown): boolean {
  if (!(error instanceof ForbiddenException)) return false;
  const response = error.getResponse();
  return !!response && typeof response === 'object' && (response as { code?: unknown }).code === 'MODULE_RIGHT_REQUIRED';
}

@Injectable()
export class AiRecordHistoryService {
  constructor(
    private readonly policy: AiPolicyService,
    private readonly queryExecutor: AiQueryExecutor,
    private readonly history: RecordHistoryService,
    @Optional() private readonly itOpsSettings?: ItOpsSettingsService,
  ) {}

  /** The record an `entity_id` names, in the person's transaction; a name or reference that matches none is not found. */
  private async recordId(context: AiExecutionContextWithManager, entityType: AiDetailEntityType, rawId: string): Promise<string> {
    const value = String(rawId ?? '').trim();
    if (isUuid(value)) return value;
    try {
      if (entityType === 'budget_lines') return await budgetLineId(value, context.manager);
      if (entityType === 'documents') {
        if (/^DOC-\d+$/i.test(value)) return await resolveToUuid(value, 'document', context.manager);
        throw entityNotFound(entityType, value);
      }
      return await this.queryExecutor.resolveDetailEntityId(context, entityType as AiQueryEntityType, value);
    } catch (error) {
      if (error instanceof AnalyticsDimensionAmbiguity) throw error;
      // A malformed or unknown reference reads as every other read's "not found".
      if (error instanceof NotFoundException || error instanceof BadRequestException) throw entityNotFound(entityType, value);
      throw error;
    }
  }

  async getRecordHistory(context: AiExecutionContextWithManager, input: GetRecordHistoryInput): Promise<AiRecordHistoryDto> {
    const table = AI_RECORD_HISTORY_TABLES.get(input.entity_type);
    if (!table) throw new BadRequestException(noRecordHistoryMessage(input.entity_type));
    const entry = recordHistoryEntry(table)!;

    await this.policy.assertSurfaceAccess(context, context.manager);
    const access = await this.policy.effectiveAccess(context, context.manager);
    let id: string;
    const wantsOwn = input.entity_id.trim().toLowerCase() === 'me';
    if (input.entity_type === 'contributors' && (wantsOwn || !hasLevel(access, entry.module, entry.level))) {
      // Resolve only the caller's row. Looking up other names or references would disclose
      // which contributors exist. The shared history service rechecks ownership and fields.
      const refused = () => moduleRightRequired(entry.module, entry.level, missingRightMessage(entry.module, entry.level));
      if (!entry.ownRecord?.anyOf.some(({ resource, level }) => hasLevel(access, resource, level))) throw refused();
      const [own] = await context.manager.query(
        'SELECT id, item_number FROM portfolio_team_member_configs WHERE tenant_id = $1 AND user_id = $2',
        [context.tenantId, context.userId],
      );
      const key = input.entity_id.trim().toLowerCase();
      if (!wantsOwn && (!own || (key !== own.id && key !== `mem-${own.item_number}`))) throw refused();
      if (!own) throw entityNotFound(input.entity_type, input.entity_id);
      id = own.id;
    } else {
      await this.policy.assertEntityTypeReadRight(context, input.entity_type, context.manager);
      id = await this.recordId(context, input.entity_type, input.entity_id);
    }

    const reader = { tenantId: context.tenantId, userId: context.userId, isAdmin: access.isAdmin, permissions: access.permissions, manager: context.manager };
    let page;
    try {
      // An empty page with a cursor is read past, up to MAX_HISTORY_PAGE_READS pages; then what is
      // read is given with its cursor.
      let cursor = input.cursor ?? null;
      for (let reads = 1; ; reads += 1) {
        page = await this.history.list(reader, table, id, { cursor, limit: input.limit });
        if (page.items.length > 0 || page.nextCursor === null || reads >= MAX_HISTORY_PAGE_READS) break;
        cursor = page.nextCursor;
      }
    } catch (error) {
      // The record is read first under the person's access: missing, out of access or of another
      // tenant alike, it is not found, and no partial history is served.
      if (error instanceof NotFoundException) throw entityNotFound(input.entity_type, input.entity_id);
      if (isModuleRightRefusal(error)) {
        throw moduleRightRequired(entry.module, entry.level, missingRightMessage(entry.module, entry.level));
      }
      throw error;
    }

    const language = await aiNamesLanguage(context.manager, context.tenantId, context.userId, context.screenLanguage);
    const catalogs = this.itOpsSettings ? await this.itOpsSettings.getCatalogLabels(context.tenantId, { manager: context.manager }) : null;
    const namer = new AiCodeNamer(language, catalogs);
    const items = page.items.map((item) => aiHistoryEntry(item, table, namer));
    return {
      entity: { type: input.entity_type, id: input.entity_id },
      items,
      returned: items.length,
      next_cursor: page.nextCursor,
      truncated: page.nextCursor !== null,
      complete: !input.cursor && page.nextCursor === null,
      note: AI_RECORD_HISTORY_NOTE,
    };
  }
}
