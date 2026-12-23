import type { EntityManager } from 'typeorm';
import { lockInterfaceForRestriction } from '../../interfaces/interface-companies';
import { lockApplicationCompanies } from '../../applications/application-company-removal';
import type { AuditService } from '../../audit/audit.service';
import { singleChangedId, type AuditParent } from '../../audit/audit-parent-rules';
import { hiddenContractLineCount } from '../../contracts/contract-relations';
import { auditedLinkSet, hiddenLineCount, type HiddenLineOwner } from '../../data-access/hidden-links';
import { auditTableOf, BUDGET_NATURES, linkedLineOf, naturesAnd, type BudgetNature } from '../../spend/budget-nature';
import type { AiMutationAuditOptions } from './ai-mutation-audit.util';
import { lockApplicationRow, lockTenantCompanies } from '../../applications/application-rules';
import { lockClusterForMembers } from '../../assets/asset-rules';
import { withLockedAt } from '../../common/relations/locked-at';
import { linkedEndOf, markLinkedEnds } from '../../common/relations/linked-ends';

/**
 * The audit trace a relation the assistant replaces leaves, in the form the screen writes for the
 * same gesture (lot K2b): the same tables, the same before and after values, the same records
 * marked, so the History tab reads it through the screen's presenters. The rows carry the card's
 * source (`ai_chat`, the preview id).
 *
 * The trace reads the stored state the screen reads, before and after the assistant's write, in
 * the approval's transaction:
 * - a set the screen replaces whole (an application's owners and support contacts; an asset's
 *   relations and cluster members; a contract's budget lines) is one row: the
 *   stored set before and after, in the screen's form;
 * - a link a Relations tab adds or removes one at a time (`setOwnedLink`, or a replacement of the
 *   set plus or minus one: an application's contracts) is one row per link added or removed, the
 *   removals first, each from the set the previous one left. A budget line's link is labelled by
 *   the line's nature (`auditTableOf`) and counts the lines the person cannot read
 *   (`auditedLinkSet`); the row names the parent the screen names (from an asset, the line toggled;
 *   from a line, the line itself). A link both of whose records read it (an application's or an
 *   asset's project, an application's line, a line's project or application) then marks the other
 *   record, one row per link, as the tab does (`common/relations/linked-ends.ts`);
 * - the rows the screen writes one per link (web links, server assignments, the contacts of a
 *   supplier, a contract or a line, a site's contacts and sub-locations) are audited row by row by
 *   the writer itself (`ROW_AUDITED_RELATIONS`).
 *
 * The relations the writer hands to the screen's own service leave the screen's trace by
 * construction (`SCREEN_SERVICE_RELATIONS`). Every relation of the writer has exactly one of the
 * three (`ai-relation-mutation-support.service.spec.ts`).
 */

type TraceContext = { manager: EntityManager; tenantId: string; userId: string | null };

type ScreenTrace = {
  read: (context: TraceContext, sourceId: string) => Promise<unknown>;
  /**
   * `written`: the target ids the writer really wrote, when it says so (a simple relation): the
   * trace writes its steps for those only, so a link another gesture posted meanwhile is not
   * written as the assistant's.
   */
  log: (context: TraceContext, audit: AuditService, source: AiMutationAuditOptions, sourceId: string, before: unknown, written?: ReadonlySet<string> | null) => Promise<void>;
};

function sortedIds(rows: Array<{ id: string }>): string[] {
  return Array.from(new Set(rows.map((row) => String(row.id).toLowerCase()))).sort();
}

/** One row on the record, when the stored set changed: the screen's whole-set replacement. */
function wholeSet(table: string, read: (context: TraceContext, sourceId: string) => Promise<unknown>): ScreenTrace {
  return {
    read,
    log: async (context, audit, source, sourceId, before) => {
      const after = await read(context, sourceId);
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      await audit.log(
        { table, recordId: sourceId, action: 'update', before, after, userId: context.userId, source: source.source, sourceRef: source.sourceRef },
        { manager: context.manager },
      );
    },
  };
}

const stateList = (sql: string) => async (context: TraceContext, sourceId: string): Promise<string[]> => {
  const rows: Array<{ state: string }> = await context.manager.query(sql, [context.tenantId, sourceId]);
  return rows.map((row) => String(row.state)).sort();
};

/**
 * One link table of a Relations tab, by audit label: its stored set, as the tab reads it. `line`: a
 * set of budget lines (the lines the person cannot read are counted). `parent`: the record the
 * screen names for the link toggled (`id`) from the source (`sourceId`).
 */
type ToggleSet = {
  label: string;
  sql: string;
  line: boolean;
  parent?: (sourceId: string, id: string) => AuditParent;
  /** The other end, when its History reads the link too (`linked-ends.ts`): marked as the screen marks it. */
  other?: ReturnType<typeof linkedEndOf>;
};

/**
 * One row per link added or removed (`setOwnedLink`): each one from the set the previous one left,
 * the removals first. `form` gives the screen's before and after values for a set, `hidden` the
 * lines the person cannot read, kept and counted.
 */
function toggles(
  sets: ToggleSet[],
  form: (set: string[], hidden: number) => unknown,
  hiddenOwner: HiddenLineOwner | null,
): ScreenTrace {
  const read = async (context: TraceContext, sourceId: string): Promise<Record<string, string[]>> => {
    const out: Record<string, string[]> = {};
    for (const set of sets) out[set.label] = sortedIds(await context.manager.query(set.sql, [context.tenantId, sourceId]));
    return out;
  };
  return {
    read,
    log: async (context, audit, source, sourceId, beforeValue, written) => {
      const before = beforeValue as Record<string, string[]>;
      const after = await read(context, sourceId);
      const wrote = (id: string) => !written || written.has(id.toLowerCase());
      const steps: Array<{ set: ToggleSet; id: string; add: boolean }> = [];
      for (const add of [false, true]) {
        for (const set of sets) {
          const from = new Set(before[set.label]);
          const to = new Set(after[set.label]);
          const changed = (add ? after[set.label].filter((id) => !from.has(id)) : before[set.label].filter((id) => !to.has(id))).filter(wrote);
          for (const id of changed) steps.push({ set, id, add });
        }
      }
      if (steps.length === 0) return;
      const hidden = hiddenOwner && sets.some((set) => set.line) ? await hiddenLineCount(context.manager, hiddenOwner, sourceId) : 0;
      const current: Record<string, string[]> = { ...before };
      for (const step of steps) {
        const previous = current[step.set.label];
        const next = (step.add ? [...previous, step.id] : previous.filter((id) => id !== step.id)).sort();
        current[step.set.label] = next;
        const kept = step.set.line ? hidden : 0;
        await audit.log(
          {
            table: step.set.label,
            recordId: sourceId,
            action: 'update',
            before: form(previous, kept),
            after: form(next, kept),
            userId: context.userId,
            source: source.source,
            sourceRef: source.sourceRef,
            ...(step.set.parent ? { parent: step.set.parent(sourceId, step.id) } : {}),
          },
          { manager: context.manager },
        );
        if (step.set.other) {
          await markLinkedEnds({
            manager: context.manager, audit, ...step.set.other, from: sourceId, tenantId: context.tenantId,
            written: step.add ? { added: [step.id], removed: [] } : { added: [], removed: [step.id] },
            userId: context.userId, source,
          });
        }
      }
    },
  };
}

/** The line toggled is the row's parent: the line's history shows the link. */
const toggledLine = (_sourceId: string, id: string): AuditParent => ({ table: 'spend_items', id });

/**
 * A budget line link of each nature, as the Relations tab reads it (`setOwnedLink`, `linkedLineOf`):
 * labelled by the line's nature, `lineColumn` the link's column naming the line.
 */
function lineSets(table: string, ownerColumn: string, lineColumn: string, parent?: ToggleSet['parent']): ToggleSet[] {
  return BUDGET_NATURES.map((nature) => ({
    label: auditTableOf(nature, table),
    sql: `SELECT l.${lineColumn} AS id FROM ${table} l WHERE l.tenant_id = $1 AND l.${ownerColumn} = $2${linkedLineOf('l.tenant_id', `l.${lineColumn}`, nature)}`,
    line: true,
    parent,
    other: linkedEndOf(table, lineColumn),
  }));
}

function plainSet(table: string, ownerColumn: string, targetColumn: string, parent?: ToggleSet['parent']): ToggleSet[] {
  return [{
    label: table,
    sql: `SELECT l.${targetColumn} AS id FROM ${table} l WHERE l.tenant_id = $1 AND l.${ownerColumn} = $2`,
    line: false,
    parent,
    other: linkedEndOf(table, targetColumn),
  }];
}

/**
 * A budget line's own Relations tab (`setBudgetLineRelation`): the rows carry the label of the
 * line's nature (`application_capex_items` for a CAPEX line) and name the line as parent.
 */
function fromLine(table: string, lineColumn: string, targetColumn: string): ScreenTrace {
  const traces = new Map<BudgetNature, ScreenTrace>(BUDGET_NATURES.map((nature) => [
    nature,
    toggles(
      [{ ...plainSet(table, lineColumn, targetColumn)[0], label: auditTableOf(nature, table), parent: (lineId) => ({ table: 'spend_items', id: lineId }) }],
      (set) => set,
      null,
    ),
  ]));
  const natureOf = async (context: TraceContext, lineId: string): Promise<BudgetNature> => {
    const rows: Array<{ nature: BudgetNature }> = await context.manager.query(
      `SELECT nature FROM spend_items WHERE tenant_id = $1 AND id = $2${naturesAnd(null, BUDGET_NATURES)}`,
      [context.tenantId, lineId],
    );
    return rows[0]?.nature === 'capex' ? 'capex' : 'opex';
  };
  return {
    read: async (context, lineId) => {
      const nature = await natureOf(context, lineId);
      return { nature, set: await traces.get(nature)!.read(context, lineId) };
    },
    log: async (context, audit, source, lineId, before, written) => {
      const { nature, set } = before as { nature: BudgetNature; set: unknown };
      await traces.get(nature)!.log(context, audit, source, lineId, set, written);
    },
  };
}

/**
 * The contract's Budget tab (`replaceContractRelations`): one row on `contract_spend_items` for the
 * whole set, the lines of both natures the person reads, the hidden ones counted
 * (`hiddenContractLineCount`), and the line as parent when exactly one changed.
 */
const contractLines: ScreenTrace = (() => {
  const read = async (context: TraceContext, contractId: string): Promise<string[]> => sortedIds(await context.manager.query(
    `SELECT DISTINCT l.spend_item_id AS id FROM contract_spend_items l
      WHERE l.tenant_id = $1 AND l.contract_id = $2
        AND EXISTS (SELECT 1 FROM spend_items i WHERE i.tenant_id = l.tenant_id AND i.id = l.spend_item_id${naturesAnd('i', BUDGET_NATURES)})`,
    [context.tenantId, contractId],
  ));
  return {
    read,
    log: async (context, audit, source, contractId, beforeValue) => {
      const before = beforeValue as string[];
      const after = await read(context, contractId);
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      const hidden = await hiddenContractLineCount(context.manager, { id: contractId, tenant_id: context.tenantId });
      const lineId = singleChangedId(before, after);
      await audit.log(
        {
          table: 'contract_spend_items',
          recordId: contractId,
          action: 'update',
          before: auditedLinkSet({ ids: before }, hidden),
          after: auditedLinkSet({ ids: after }, hidden),
          userId: context.userId,
          source: source.source,
          sourceRef: source.sourceRef,
          parent: lineId ? { table: 'spend_items', id: lineId } : null,
        },
        { manager: context.manager },
      );
    },
  };
})();

/** The sorted ids of a link set, with the count of hidden lines (`auditedLinkSet`): the application's and the line's form. */
const idList = (set: string[], hidden: number) => auditedLinkSet(set, hidden);
/** The `{ ids }` form (`AssetRelationsTabService.idsAudit`). */
const idsSet = (set: string[], hidden: number) => auditedLinkSet({ ids: set }, hidden);

const SCREEN_TRACES: Readonly<Record<string, ScreenTrace>> = {
  // `ApplicationsOwnersService`: the sorted `"<type>:<user_id>"` and `"<contact_id>:<role>"`
  // states of the whole set. Its companies and departments are written by that service itself
  // (`SCREEN_SERVICE_RELATIONS`).
  'applications.owners': wholeSet('application_owners', stateList(
    `SELECT owner_type || ':' || user_id::text AS state FROM application_owners WHERE tenant_id = $1 AND application_id = $2`,
  )),
  'applications.support_contacts': wholeSet('application_support_contacts', stateList(
    `SELECT contact_id::text || ':' || COALESCE(role, '') AS state FROM application_support_contacts WHERE tenant_id = $1 AND application_id = $2`,
  )),
  // The application's Relations tab (`ApplicationsRelationsService.setLink`).
  'applications.budget_lines': toggles(lineSets('application_spend_items', 'application_id', 'spend_item_id'), idList, 'application'),
  'applications.contracts': toggles(plainSet('application_contracts', 'application_id', 'contract_id'), idList, null),
  'applications.projects': toggles(plainSet('application_projects', 'application_id', 'project_id'), idList, null),
  // The asset's Relations tab (`AssetRelationsTabService.setLink`).
  'assets.budget_lines': toggles(lineSets('asset_spend_items', 'asset_id', 'spend_item_id', toggledLine), idsSet, 'asset'),
  'assets.contracts': toggles(plainSet('asset_contracts', 'asset_id', 'contract_id'), idsSet, null),
  'assets.projects': toggles(plainSet('asset_projects', 'asset_id', 'project_id'), idsSet, null),
  // `AssetsRelationsService.bulkReplaceRelations` and `AssetsCrudService.replaceClusterMembers`.
  'assets.relations': wholeSet('asset_relations', async (context, assetId) => {
    const rows: Array<{ related_asset_id: string; relation_type: string }> = await context.manager.query(
      `SELECT related_asset_id::text AS related_asset_id, relation_type FROM asset_relations
        WHERE tenant_id = $1 AND asset_id = $2 ORDER BY created_at, id`,
      [context.tenantId, assetId],
    );
    return { relations: rows.map((row) => ({ related_asset_id: row.related_asset_id, relation_type: row.relation_type })) };
  }),
  'assets.cluster_members': wholeSet('asset_cluster_members', async (context, clusterId) => {
    const rows: Array<{ id: string }> = await context.manager.query(
      `SELECT asset_id::text AS id FROM asset_cluster_members WHERE tenant_id = $1 AND cluster_id = $2 ORDER BY created_at, asset_id`,
      [context.tenantId, clusterId],
    );
    return { members: rows.map((row) => row.id) };
  }),
  'contracts.budget_lines': contractLines,
  // The line's Relations tab (`setBudgetLineRelation`).
  'budget_lines.applications': fromLine('application_spend_items', 'spend_item_id', 'application_id'),
  'budget_lines.projects': fromLine('portfolio_project_opex', 'opex_id', 'project_id'),
  'budget_lines.contracts': fromLine('contract_spend_items', 'spend_item_id', 'contract_id'),
  // The project's and the request's Relations tab (`setProjectLink`, `setRequestLink`,
  // `setOwnedLink`): one row per process toggled.
  'projects.business_processes': toggles(plainSet('portfolio_project_business_processes', 'project_id', 'business_process_id'), idList, null),
  'requests.business_processes': toggles(plainSet('portfolio_request_business_processes', 'request_id', 'business_process_id'), idList, null),
};

/**
 * The lock the screen takes on the record before it reads and replaces the relation, on the same row
 * and in the same mode, so the approval takes it before it compares the links with its preview: a
 * gesture on the screen at the same time either committed first (the links changed: 409) or waits
 * for the approval. The approval takes no other row lock first, so no lock order is reversed.
 * - an application's owners, companies and departments: the application `FOR UPDATE`
 *   (`lockApplicationRow`, `ApplicationsOwnersService`), taken again by the service for the last two,
 *   which take the tenant's row before it;
 * - the Relations tab of an application or an asset (`setOwnedLink`, and
 *   `ApplicationsInstancesService.bulkReplaceLinkedContracts`): the record `FOR NO KEY UPDATE`;
 * - a cluster's members: the cluster `FOR UPDATE` (`lockClusterForMembers`,
 *   `AssetsCrudService.replaceClusterMembers`), after the members added are read `FOR SHARE`
 *   (`assertClusterMemberCandidates`), the screen's order;
 * - a contract's Budget tab: the contract `FOR NO KEY UPDATE` (`replaceContractRelations`), after
 *   the check that it may be modified;
 * - a project's or a request's business processes (`setOwnedLink`): the record `FOR NO KEY UPDATE`;
 * - a project's or a request's applications, assets and lines: the record `FOR NO KEY UPDATE`
 *   (`lockProject`, `lockRequest`), taken again by the screen's own toggle (`SCREEN_SERVICE_RELATIONS`).
 * Taken elsewhere by the approval, the screen's way: a budget line's relations, contacts and links
 * (`lockBudgetLine`, `FOR NO KEY UPDATE` on the line, first); an asset's relations (the clusters
 * then the asset, `applyPlacementRules`); an application's server assignments (the clusters,
 * `lockAssignmentClusters`); an application's deployments (`lockApplicationDeployments`: the guided
 * removal's locks when a deployment's companies change, then the application `FOR NO KEY UPDATE`,
 * which the Deployments tab's writers take first, then the deployment rows). The other screens lock no record row (an
 * application's support contacts, an asset's support contacts and web links, a supplier's, a
 * contract's and a site's contacts and links, a site's sub-locations): neither does the approval.
 */
/**
 * False when the record is gone; a row lock returns the instant it is held (`withLockedAt`), which
 * dates the record if the approval is refused (`AiRelationMutationSupportService.executePreview`).
 */
type ScreenLock = (manager: EntityManager, tenantId: string, id: string) => Promise<string | boolean>;

const rowLock = (table: 'applications' | 'assets' | 'contracts' | 'portfolio_projects' | 'portfolio_requests'): ScreenLock =>
  async (manager, tenantId, id) => {
    const rows: Array<{ locked_at: string }> = await manager.query(
      withLockedAt(`SELECT 1 FROM ${table} WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`),
      [tenantId, id],
    );
    return rows[0]?.locked_at ?? false;
  };

/** The writer of an application's companies takes the tenant's row first (`lockTenantCompanies`). */
const afterTenant = (lock: ScreenLock): ScreenLock => async (manager, tenantId, id) => {
  await lockTenantCompanies(manager, tenantId);
  return lock(manager, tenantId, id);
};

const SCREEN_LOCKS: Readonly<Record<string, ScreenLock>> = {
  'applications.owners': lockApplicationRow,
  // The application with the other applications of its restricted interfaces, in one id order: the
  // lock of the writer of its companies when it removes some (`lockApplicationForRemoval`).
  'applications.companies': afterTenant(lockApplicationCompanies),
  'applications.departments': afterTenant(lockApplicationRow),
  'applications.budget_lines': rowLock('applications'),
  'applications.contracts': rowLock('applications'),
  'applications.projects': rowLock('applications'),
  'assets.budget_lines': rowLock('assets'),
  'assets.contracts': rowLock('assets'),
  'assets.projects': rowLock('assets'),
  'assets.cluster_members': async (manager, tenantId, id) => (await lockClusterForMembers(manager, tenantId, id)) !== null,
  'contracts.budget_lines': rowLock('contracts'),
  'projects.applications': rowLock('portfolio_projects'),
  'projects.assets': rowLock('portfolio_projects'),
  'projects.budget_lines': rowLock('portfolio_projects'),
  'projects.business_processes': rowLock('portfolio_projects'),
  'requests.applications': rowLock('portfolio_requests'),
  'requests.assets': rowLock('portfolio_requests'),
  'requests.budget_lines': rowLock('portfolio_requests'),
  'requests.business_processes': rowLock('portfolio_requests'),
  // Its applications `FOR KEY SHARE`, then the interface `FOR UPDATE`: the service's order.
  'interfaces.companies': lockInterfaceForRestriction,
};

/** The screen's lock of the relation's record (`SCREEN_LOCKS`), or null when the screen takes none here. */
export function screenLockOf(sourceEntity: string, relation: string): ScreenLock | null {
  return SCREEN_LOCKS[`${sourceEntity}.${relation}`] ?? null;
}

/**
 * The relations whose writer audits each row as the screen does: web links, server assignments,
 * the contacts of a supplier (`SupplierContactsService`), a contract or a line, a site's contacts
 * and sub-locations.
 */
export const ROW_AUDITED_RELATIONS: ReadonlySet<string> = new Set([
  'applications.links',
  'applications.asset_assignments',
  'assets.links',
  'suppliers.contacts',
  'contracts.contacts',
  'contracts.links',
  'budget_lines.contacts',
  'budget_lines.links',
  'locations.internal_contacts',
  'locations.external_contacts',
  'locations.links',
  'locations.sub_locations',
]);

/**
 * The relations the assistant writes through the screen's own service, with the card's audit
 * source: the lock, the audit rows and the other effects of the gesture (a project's or a request's
 * activity, `portfolio_activities`) come from the screen's code.
 * - a project's and a request's applications, assets and lines: the Relations tab's toggle
 *   (`PortfolioRelationsService.setProjectLink`, `setRequestLink`), one link at a time;
 * - an asset's support contacts: the Support panel's replacement of the set
 *   (`AssetsService.bulkReplaceSupportContacts`);
 * - an interface's restriction: its service (`InterfacesService.bulkReplaceCompanies`, rule I2);
 * - an application's companies and departments: the writer of the audience
 *   (`ApplicationsOwnersService.bulkReplaceCompanies`, `bulkReplaceDepartments`), which keeps the
 *   company of each department chosen and leaves one audit row per set changed;
 * - an application's deployments: the Deployments tab's creation, change and deletion
 *   (`AppInstancesService`), one deployment per card.
 */
export const SCREEN_SERVICE_RELATIONS: ReadonlySet<string> = new Set([
  'applications.companies',
  'applications.departments',
  'projects.applications',
  'projects.assets',
  'projects.budget_lines',
  'requests.applications',
  'requests.assets',
  'requests.budget_lines',
  'assets.support_contacts',
  'interfaces.companies',
  'applications.deployments',
]);

export function screenTraceOf(sourceEntity: string, relation: string): ScreenTrace | null {
  return SCREEN_TRACES[`${sourceEntity}.${relation}`] ?? null;
}
