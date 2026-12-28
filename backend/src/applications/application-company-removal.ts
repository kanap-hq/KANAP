import { createHash } from 'node:crypto';
import { ConflictException, ForbiddenException, HttpStatus } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { watchJobs } from '../interface-bindings/interface-job-writes';
import type { AuditEntry, AuditService, AuditSourceOptions } from '../audit/audit.service';
import type { AuditParent } from '../audit/audit-parent-rules';
import { countEditedDocumentsByEntity } from '../common/creation/creation-changes';
import { deploymentLabelText } from '../app-instances/deployment-designation';
import {
  bindingBreaks,
  cloneWorld,
  deploymentOption,
  readRuleWorld,
  worldInterfaceCompanies,
  type DeploymentOption,
  type RuleWorld,
} from '../interface-bindings/binding-rule';
import { readConnectionLinks, writeConnectionLinkEffects } from '../interface-bindings/connection-link-effects';
import { duplicateAfter, readDuplicateState } from '../interface-bindings/interface-duplicates';
import { readExclusions } from '../interface-bindings/interface-instance-scope';
import { releaseUpstreams, upstreamsLeft } from '../interface-bindings/interface-occurrence-plan';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { outOfRuleSql, readInterfaceWriteScope } from '../interfaces/interface-companies';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import { dropUnboundMessageLists } from '../interfaces/interface-messages';
import type { TechnologyCpeEvents } from '../technologies/technology-cpe-events';
import { leaveServers } from './application-software';
import { RecordInUseException } from '../common/record-in-use';
import { LEVEL_RANK, readRolesPermissions, type PermissionLevel } from '../permissions/permissions.service';

/**
 * The guided removal of a company (product rule: removing a company leaves nothing behind). One plan,
 * "the thread", says what the removal takes with it; it is previewed with a fingerprint, then run whole
 * in the transaction of the removal, under the locks, after the plan is computed again and its
 * fingerprint compared. Three entry points:
 *
 * - from an application X (`planCompanyRemoval`): the interfaces of X (one of their sources or targets)
 *   whose restriction names a company that none of their sources and targets would then hold lose it
 *   (`interface`, `remove_companies`) or, when it was the last one in rule I2 (links already out of
 *   rule do not count), are deleted (`delete`); the deployments of X that name it lose it
 *   (`deployment`, `remove_companies`) or, when it was their only company, are deleted (`delete`);
 *   the bindings of the interfaces of X that would then break rule I3 are deleted (`binding`, `delete`);
 * - from a deployment D (`planDeploymentCompanyRemoval`): the bindings of D that would break rule I3
 *   once it serves fewer companies (a shared D given companies included), and D itself when it loses
 *   its only company without becoming shared;
 * - from the restriction of an interface I (`planRestrictionChange`): the bindings of I that would
 *   break rule I3 (an empty restriction falls back to the computed companies, as it always did).
 *
 * In each, the restriction of an interface instance (`interface_instance_companies`) stays within the
 * companies of its interface: a company that leaves them leaves the restriction (`interface_instance`,
 * `remove_companies`), and rule I3 is measured on what the restriction keeps. A restriction that would
 * lose its last company is never widened: the thread is blocked until the person changes or removes
 * the instance. An instance left without bindings goes with them (`lockInterfaceInstances`' cleanup),
 * unless it leaves legs out: it stays, narrowed or blocked as any other. A thread that would leave two
 * instances of an attachment on the same path for the same companies is blocked too.
 *
 * A binding stored out of rule before stays out of rule: only the bindings the change would break are
 * in the thread. Deleting a deployment takes its server assignments, its bindings in every interface
 * (those of a middleware included) and their links to network flows: counted in its `contents`; the
 * thread's `effects` name the interfaces left with a step without binding in an environment and the
 * network flows left without an interface. The links of the bindings it deletes are recorded, and a
 * connection left without links is `manual` again (`connection-link-effects.ts`). On an instance that
 * runs a leg several times, an output that named the binding deleted, or never said which one it takes,
 * keeps that question open (`releaseUpstreams`); a message list of an instance goes with the last
 * binding of its output there.
 *
 * Rights: removing a company, deleting a deployment or a binding need the member level on applications
 * (the routes'); deleting an interface needs the administrator level (`DELETE /interfaces/:id`);
 * deleting a deployment with servers needs the member level on infrastructure too; changing the
 * companies of an interface instance needs what its own command needs (member on applications, no
 * limited Business Contributor). A thread beyond the
 * person's rights is listed with its blockers, and its execution is refused.
 */

export type CompanyRemovalCompany = { id: string; name: string };

/** What deleting an interface takes with it, counted for the preview. */
export type InterfaceDeletionContents = {
  legs: number;
  bindings: number;
  /** The links of its bindings to network flows (`interface_connection_links`), deleted with the bindings. */
  connection_links: number;
  mappings: number;
  dependencies: number;
  links: number;
  attachments: number;
  specification: number;
  document_links: number;
};

/** What deleting a deployment takes with it: its server assignments, its bindings in every interface and their links to network flows. */
export type DeploymentDeletionContents = { server_assignments: number; bindings: number; connection_links: number };

/** What deleting a binding takes with it: its links to network flows. */
export type BindingDeletionContents = { connection_links: number };

export type CompanyRemovalItem = {
  type: 'interface' | 'deployment' | 'binding' | 'interface_instance';
  action: 'remove_companies' | 'delete';
  id: string;
  /** An interface's reference; a binding's or an interface instance's, that of its interface; null for a deployment. */
  reference: string | null;
  /** An interface's name; a binding's or an interface instance's, that of its interface; a deployment's label as text (English). */
  name: string;
  /**
   * The companies the item loses (for an interface deleted: the last ones of its restriction); for a
   * binding, the interface's companies its deployment would serve none of.
   */
  companies: CompanyRemovalCompany[];
  /** For a deletion, what goes with it. */
  contents?: InterfaceDeletionContents | DeploymentDeletionContents | BindingDeletionContents;
  /** A deployment item's deployment; a binding item's, the deployment that would break rule I3. */
  deployment?: DeploymentOption;
  /** A binding item: its interface, environment and step, and the side that would break rule I3. */
  binding?: { interface_id: string; environment: string; leg_type: string; order_index: number; side: 'source' | 'target' };
  /**
   * An interface instance item: its interface, its attachment, its name (null when it has none) and
   * the companies of its interface its restriction keeps (none when the thread would empty it); an
   * instance without a name among several of its attachment, the deployments at the ends of its route.
   */
  interface_instance?: { interface_id: string; environment: string; name: string | null; kept: CompanyRemovalCompany[]; path?: InstancePath };
};

/** The deployments at the ends of an instance's route: the source of its first binding, the target of its last. */
export type InstancePath = { source: DeploymentOption; target: DeploymentOption };

export type CompanyRemovalBlocker = {
  /**
   * `INTERFACE_DELETE_ADMIN_REQUIRED` (applications, admin), `DEPLOYMENT_SERVERS_MEMBER_REQUIRED`
   * (infrastructure, member): rights to ask for; `DEPLOYMENT_SET_TAKEN` (no right): a deployment would
   * be left with the companies and name of another of its environment; rename or delete one first.
   * `INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE` (applications, no level suffices): a Business Contributor
   * limited to their own records cannot change the companies of an interface instance;
   * `INTERFACE_INSTANCE_RESTRICTION_EMPTIED` (no right): an interface instance would be left with none
   * of its interface's companies; change its companies or remove it first.
   * `INTERFACE_INSTANCE_DUPLICATE_PATH` (no right): an interface instance would be left on the path of
   * another one of its attachment, for the same companies; change or remove one of them first.
   */
  code: 'INTERFACE_DELETE_ADMIN_REQUIRED' | 'DEPLOYMENT_SERVERS_MEMBER_REQUIRED' | 'DEPLOYMENT_SET_TAKEN'
    | 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE' | 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED' | 'INTERFACE_INSTANCE_DUPLICATE_PATH';
  resource: 'applications' | 'infrastructure' | null;
  level: PermissionLevel | null;
  item_ids: string[];
};

export type CompanyRemovalEffects = {
  /**
   * Interfaces kept with a step left without a binding in an environment, by interface instance: the
   * step of an instance that goes with its last binding is not listed while another instance of the
   * same attachment keeps a binding on it.
   */
  unbound_steps: Array<{
    interface_id: string; reference: string | null; name: string; environment: string; leg_type: string; order_index: number;
    interface_instance_id: string;
    /** The instance's name (null when it has none), only when its interface has several instances in the attachment. */
    interface_instance_name?: string | null;
    /** An instance without a name among several of its attachment: the deployments at the ends of its route. */
    interface_instance_path?: InstancePath;
  }>;
  /** Network flows whose every link to an interface goes: the connections that lose their last usage. */
  unlinked_connections: Array<{ id: string; reference: string | null; name: string }>;
};

export type CompanyRemoval = {
  /** The companies leaving (the application, the deployment or the restriction). */
  companies: CompanyRemovalCompany[];
  items: CompanyRemovalItem[];
  blockers: CompanyRemovalBlocker[];
  effects: CompanyRemovalEffects;
  /** Null when the thread is empty. */
  fingerprint: string | null;
};

export const COMPANY_REMOVAL_SOURCE = 'company_removal';

const emptyRemoval = (companies: CompanyRemovalCompany[] = []): CompanyRemoval => ({
  companies, items: [], blockers: [], effects: { unbound_steps: [], unlinked_connections: [] }, fingerprint: null,
});

/** Whether the person holds `level` (or above) on `resource` (an Administrator holds every level). */
export async function holdsLevel(mg: EntityManager, tenantId: string, userId: string | null | undefined, resource: string, level: PermissionLevel): Promise<boolean> {
  if (!userId) return false;
  const roles: Array<{ id: string; name: string }> = await mg.query(
    `SELECT r.id::text AS id, lower(btrim(r.role_name)) AS name
       FROM roles r
      WHERE r.tenant_id = $2
        AND r.id IN (SELECT u.role_id FROM users u WHERE u.id = $1 AND u.tenant_id = $2
                     UNION SELECT ur.role_id FROM user_roles ur WHERE ur.user_id = $1 AND ur.tenant_id = $2)`,
    [userId, tenantId],
  );
  if (roles.some((role) => role.name === 'administrator')) return true;
  const rights = await readRolesPermissions(mg, roles.map((role) => role.id));
  return [...rights.values()].some((map) => (LEVEL_RANK[map.get(resource) as PermissionLevel] ?? 0) >= LEVEL_RANK[level]);
}

/** Whether the person holds the administrator level on applications (an Administrator does). */
export function holdsApplicationsAdmin(mg: EntityManager, tenantId: string, userId: string | null | undefined): Promise<boolean> {
  return holdsLevel(mg, tenantId, userId, 'applications', 'admin');
}

async function companiesNamed(mg: EntityManager, tenantId: string, ids: string[]): Promise<CompanyRemovalCompany[]> {
  if (ids.length === 0) return [];
  return mg.query(`SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY lower(name), name, id`, [tenantId, ids]);
}

const nameKey = (name: string | null) => (name ?? '').trim().toLowerCase();

/** What a thread changes, before the bindings it breaks are read. */
type ThreadChange = {
  /**
   * The application whose companies `companyIds` leave (the application entry), and those `added`
   * in the same gesture: the thread is measured on the set it leaves (B replaced by C).
   */
  application?: { id: string; companyIds: string[]; added: readonly string[] };
  /** The deployments whose companies change (next ids) or that are deleted (null). */
  deployments: Map<string, string[] | null>;
  /** The interfaces whose restriction changes (next ids) or that are deleted (null). */
  interfaces: Map<string, string[] | null>;
};

/**
 * The bindings a change breaks, the contents of the deployments it deletes, its effects and its
 * blockers of rights: the common part of the three plans. `items` holds the plan's own items
 * (interfaces and deployments), completed here.
 */
async function completeThread(
  mg: EntityManager,
  tenantId: string,
  world: RuleWorld,
  change: ThreadChange,
  items: CompanyRemovalItem[],
  userId: string | null | undefined,
  companies: CompanyRemovalCompany[],
  blockers: CompanyRemovalBlocker[] = [],
): Promise<CompanyRemoval> {
  const after = cloneWorld(world);
  if (change.application) {
    const gone = new Set(change.application.companyIds);
    const kept = (after.applicationCompanies.get(change.application.id) ?? []).filter((id) => !gone.has(id));
    after.applicationCompanies.set(change.application.id, Array.from(new Set([...kept, ...change.application.added])));
  }
  const deletedDeployments = new Set<string>();
  for (const [id, next] of change.deployments) {
    const deployment = after.deployments.get(id);
    if (!deployment) continue;
    if (next === null) {
      deletedDeployments.add(id);
    } else {
      // The set it is given, whole: a company may join as another leaves (Armor SA becoming Breizh).
      deployment.companies = next.map((companyId) => deployment.companies.find((company) => company.id === companyId)
        ?? { id: companyId, name: after.companyNames.get(companyId) ?? companyId });
    }
  }
  const deletedInterfaces = new Set<string>();
  for (const [id, next] of change.interfaces) {
    const intf = after.interfaces.get(id);
    if (!intf) continue;
    if (next === null) deletedInterfaces.add(id);
    else intf.restriction = [...next];
  }
  // The restriction of each instance keeps within its interface's companies. One left with none of them
  // (what stays already outside them does not count) stays as it is, blocked below: nothing is measured on that remainder.
  const narrowed: Array<{ id: string; interface_id: string; environment: string; lost: string[]; kept: string[]; emptied: boolean }> = [];
  for (const instance of world.interfaceInstances.values()) {
    const intf = world.interfaces.get(instance.interface_id);
    if (!intf || !instance.restriction.length || deletedInterfaces.has(intf.id)) continue;
    const scopeBefore = new Set(worldInterfaceCompanies(world, intf));
    const scopeAfter = new Set(worldInterfaceCompanies(after, after.interfaces.get(intf.id)!));
    const lost = instance.restriction.filter((id) => scopeBefore.has(id) && !scopeAfter.has(id));
    if (!lost.length) continue;
    const left = instance.restriction.filter((id) => !lost.includes(id));
    const kept = left.filter((id) => scopeAfter.has(id));
    const emptied = kept.length === 0;
    if (!emptied) after.interfaceInstances.get(instance.id)!.restriction = left;
    narrowed.push({ id: instance.id, interface_id: intf.id, environment: instance.environment, lost, kept, emptied });
  }

  // The bindings the change breaks: in rule on a side before, out of rule on it after.
  const bindingRows = world.bindings.filter((b) => !deletedInterfaces.has(b.interface_id)
    && !deletedDeployments.has(b.source_instance_id) && !deletedDeployments.has(b.target_instance_id));
  const broken: Array<{ binding: (typeof world.bindings)[number]; side: ReturnType<typeof bindingBreaks>[number] }> = [];
  for (const binding of bindingRows) {
    const before = new Set(bindingBreaks(world, binding).map((entry) => entry.side));
    const side = bindingBreaks(after, binding).find((entry) => !before.has(entry.side));
    if (side) broken.push({ binding, side });
  }

  // The bindings of the deployments deleted, in every interface, and those of the interfaces deleted.
  const deleted = [...deletedDeployments];
  if (deleted.length) {
    // A usage that stays and only runs its job there.
    const [used] = await mg.query(
      `SELECT d.environment, count(DISTINCT b.id)::int AS total FROM app_instances d
         JOIN interface_jobs j ON j.tenant_id = d.tenant_id AND j.runner_instance_id = d.id
         JOIN interface_binding_jobs c ON c.tenant_id = j.tenant_id AND c.job_id = j.id
         JOIN interface_bindings b ON b.tenant_id = c.tenant_id AND b.id = c.binding_id
          AND NOT b.source_instance_id = ANY($2::uuid[]) AND NOT b.target_instance_id = ANY($2::uuid[])
          AND NOT b.interface_id = ANY($3::uuid[]) AND NOT b.id = ANY($4::uuid[])
        WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[]) GROUP BY d.id, d.environment ORDER BY d.id LIMIT 1`,
      [tenantId, deleted, [...deletedInterfaces], broken.map((entry) => entry.binding.id)],
    );
    if (used) throw new RecordInUseException('DEPLOYMENT_IN_USE', 'deployment', used.environment, [{ type: 'interface_bindings', total: used.total }]);
  }
  const ofDeployments: Array<StepRow & { id: string; source: string; target: string }> = deleted.length === 0 ? [] : await mg.query(
    `SELECT b.id::text AS id, b.interface_id::text AS interface_id, i.interface_reference AS reference, i.name, b.environment, l.leg_type, l.order_index,
            b.interface_leg_id::text AS interface_leg_id, b.interface_instance_id::text AS interface_instance_id,
            b.source_instance_id::text AS source, b.target_instance_id::text AS target
       FROM interface_bindings b
       JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
       JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      WHERE b.tenant_id = $1 AND (b.source_instance_id = ANY($2::uuid[]) OR b.target_instance_id = ANY($2::uuid[]))`,
    [tenantId, deleted],
  );
  const ofInterfaces: Array<{ id: string }> = deletedInterfaces.size === 0 ? [] : await mg.query(
    `SELECT id::text AS id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`,
    [tenantId, [...deletedInterfaces]],
  );
  const removedBindings = Array.from(new Set([...broken.map((entry) => entry.binding.id), ...ofDeployments.map((row) => row.id), ...ofInterfaces.map((row) => row.id)]));
  const linkCounts: Array<{ id: string; total: number }> = removedBindings.length === 0 ? [] : await mg.query(
    `SELECT interface_binding_id::text AS id, count(*)::int AS total FROM interface_connection_links
      WHERE tenant_id = $1 AND interface_binding_id = ANY($2::uuid[]) GROUP BY interface_binding_id`,
    [tenantId, removedBindings],
  );
  const linksOf = new Map(linkCounts.map((row) => [row.id, row.total]));

  for (const { binding, side } of broken) {
    const intf = world.interfaces.get(binding.interface_id)!;
    items.push({
      type: 'binding',
      action: 'delete',
      id: binding.id,
      reference: intf.reference ?? null,
      name: intf.name,
      companies: namedIn(world, side.companies),
      contents: { connection_links: linksOf.get(binding.id) ?? 0 },
      deployment: deploymentOption(world, world.deployments.get(side.deployment_id)!),
      binding: { interface_id: binding.interface_id, environment: binding.environment, leg_type: binding.leg_type, order_index: binding.order_index, side: side.side },
    });
  }

  // The bindings kept, and the instances that keep one: an instance left without any goes whole, its restriction with it.
  const removedSet = new Set(removedBindings);
  const kept = world.bindings.filter((b) => !removedSet.has(b.id) && !deletedInterfaces.has(b.interface_id));
  const livingInstances = new Set(kept.map((b) => b.interface_instance_id));
  // One that leaves legs out stays without any (the cleanup keeps it), with its restriction.
  const unbound = [...world.interfaceInstances.values()].filter((entry) => !livingInstances.has(entry.id) && !deletedInterfaces.has(entry.interface_id));
  if (unbound.length) {
    for (const row of await readExclusions(mg, tenantId, [...new Set(unbound.map((entry) => entry.interface_id))])) livingInstances.add(row.instance_id);
  }
  const instanceItems = narrowed.filter((entry) => livingInstances.has(entry.id));

  const deploymentItems = items.filter((item) => item.type === 'deployment' && item.action === 'delete');
  const removedAssignments: string[] = [];
  if (deploymentItems.length > 0) {
    const assignments: Array<{ id: string; ids: string[] }> = await mg.query(
      `SELECT app_instance_id::text AS id, array_agg(id::text ORDER BY id) AS ids FROM app_asset_assignments
        WHERE tenant_id = $1 AND app_instance_id = ANY($2::uuid[]) GROUP BY app_instance_id`,
      [tenantId, deploymentItems.map((item) => item.id)],
    );
    for (const row of assignments) removedAssignments.push(...row.ids);
    for (const item of deploymentItems) {
      const own = ofDeployments.filter((row) => row.source === item.id || row.target === item.id);
      item.contents = {
        server_assignments: assignments.find((row) => row.id === item.id)?.ids.length ?? 0,
        bindings: own.length,
        connection_links: own.reduce((sum, row) => sum + (linksOf.get(row.id) ?? 0), 0),
      };
    }
  }

  // Effects: the steps of the interfaces kept left without a binding, the flows left without an interface.
  const steps = new Map<string, CompanyRemovalEffects['unbound_steps'][number]>();
  const covered = new Set(kept.map((b) => `${b.interface_id}|${b.environment}|${b.interface_leg_id}`));
  const runs = new Set(kept.map((b) => `${b.interface_instance_id}|${b.interface_leg_id}`));
  const addStep = (row: StepRow) => {
    if (deletedInterfaces.has(row.interface_id)) return;
    const instanceId = row.interface_instance_id;
    // A leg deployed several times in the instance still runs there.
    if (runs.has(`${instanceId}|${row.interface_leg_id}`)) return;
    // An instance gone whole leaves no gap where another instance of its attachment still binds the step.
    if (!livingInstances.has(instanceId) && covered.has(`${row.interface_id}|${row.environment}|${row.interface_leg_id}`)) return;
    const key = `${row.interface_id}|${instanceId}|${row.interface_leg_id}|${row.environment}`;
    if (!steps.has(key)) {
      steps.set(key, {
        interface_id: row.interface_id, reference: row.reference, name: row.name, environment: row.environment, leg_type: row.leg_type, order_index: row.order_index,
        interface_instance_id: instanceId,
      });
    }
  };
  for (const { binding } of broken) {
    const intf = world.interfaces.get(binding.interface_id)!;
    addStep({ ...binding, reference: intf.reference ?? null, name: intf.name });
  }
  for (const row of ofDeployments) addStep(row);

  // The names of the instances the thread narrows, and of those of a step whose interface has several
  // in the attachment (one statement, none for a thread without either).
  const perAttachment = new Map<string, number>();
  for (const instance of world.interfaceInstances.values()) {
    const key = `${instance.interface_id}|${instance.environment}`;
    perAttachment.set(key, (perAttachment.get(key) ?? 0) + 1);
  }
  const namedSteps = [...steps.values()].filter((step) => (perAttachment.get(`${step.interface_id}|${step.environment}`) ?? 0) > 1);
  const toName = Array.from(new Set([...instanceItems.map((entry) => entry.id), ...namedSteps.map((step) => step.interface_instance_id)]));
  const instanceNames: Array<{ id: string; name: string | null }> = toName.length === 0 ? [] : await mg.query(
    `SELECT id::text AS id, name FROM interface_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, toName],
  );
  const nameOf = new Map(instanceNames.map((row) => [row.id, row.name]));
  // An instance without a name among several of its attachment is told apart by the deployments at the
  // ends of its route, read in `world` (which holds every deployment its bindings name).
  const pathOf = (instanceId: string, several: boolean): InstancePath | undefined => {
    if (!several || nameOf.get(instanceId)) return undefined;
    const own = world.bindings.filter((b) => b.interface_instance_id === instanceId); // by step order
    const source = own.length ? world.deployments.get(own[0].source_instance_id) : undefined;
    const target = own.length ? world.deployments.get(own[own.length - 1].target_instance_id) : undefined;
    return source && target ? { source: deploymentOption(world, source), target: deploymentOption(world, target) } : undefined;
  };
  for (const step of namedSteps) {
    step.interface_instance_name = nameOf.get(step.interface_instance_id) ?? null;
    const path = pathOf(step.interface_instance_id, true);
    if (path) step.interface_instance_path = path;
  }
  for (const entry of instanceItems) {
    const intf = world.interfaces.get(entry.interface_id)!;
    const path = pathOf(entry.id, (perAttachment.get(`${entry.interface_id}|${entry.environment}`) ?? 0) > 1);
    items.push({
      type: 'interface_instance',
      action: 'remove_companies',
      id: entry.id,
      reference: intf.reference ?? null,
      name: intf.name,
      companies: namedIn(world, entry.lost),
      interface_instance: {
        interface_id: entry.interface_id, environment: entry.environment, name: nameOf.get(entry.id) ?? null, kept: namedIn(world, entry.kept),
        ...(path ? { path } : {}),
      },
    });
  }
  const unlinked: CompanyRemovalEffects['unlinked_connections'] = removedBindings.length === 0 ? [] : await mg.query(
    `SELECT c.id::text AS id, c.connection_reference AS reference, c.name
       FROM connections c
      WHERE c.tenant_id = $1
        AND EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = c.tenant_id AND l.connection_id = c.id AND l.interface_binding_id = ANY($2::uuid[]))
        AND NOT EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = c.tenant_id AND l.connection_id = c.id
                         AND (l.interface_binding_id IS NULL OR l.interface_binding_id <> ALL($2::uuid[])))
      ORDER BY lower(c.name), c.id`,
    [tenantId, removedBindings],
  );
  const effects: CompanyRemovalEffects = {
    // Two instances of an attachment on the same step: by the instance's name, then its id (the preview and its re-reading agree).
    unbound_steps: [...steps.values()].sort((a, b) => a.name.localeCompare(b.name) || a.environment.localeCompare(b.environment) || a.order_index - b.order_index
      || (a.interface_instance_name ?? '').localeCompare(b.interface_instance_name ?? '') || a.interface_instance_id.localeCompare(b.interface_instance_id)),
    unlinked_connections: unlinked,
  };

  // Blockers of rights.
  const interfaceDeletes = items.filter((item) => item.type === 'interface' && item.action === 'delete').map((item) => item.id);
  if (interfaceDeletes.length > 0 && !(await holdsLevel(mg, tenantId, userId, 'applications', 'admin'))) {
    blockers.push({ code: 'INTERFACE_DELETE_ADMIN_REQUIRED', resource: 'applications', level: 'admin', item_ids: interfaceDeletes });
  }
  const withServers = deploymentItems.filter((item) => ((item.contents as DeploymentDeletionContents | undefined)?.server_assignments ?? 0) > 0).map((item) => item.id);
  if (withServers.length > 0 && !(await holdsLevel(mg, tenantId, userId, 'infrastructure', 'member'))) {
    blockers.push({ code: 'DEPLOYMENT_SERVERS_MEMBER_REQUIRED', resource: 'infrastructure', level: 'member', item_ids: withServers });
  }
  const instanceIds = instanceItems.map((entry) => entry.id).sort();
  if (instanceIds.length > 0 && !(await writesInterfaceInstances(mg, tenantId, userId))) {
    blockers.push({ code: 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE', resource: 'applications', level: null, item_ids: instanceIds });
  }
  // Never widened: the person changes or removes the instance first (no company named).
  const emptied = instanceItems.filter((entry) => entry.emptied).map((entry) => entry.id).sort();
  if (emptied.length > 0) blockers.push({ code: 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED', resource: null, level: null, item_ids: emptied });
  // Two instances may differ only by what the thread removes.
  const touched = [...narrowed, ...ofDeployments, ...broken.map((entry) => entry.binding)].map((row) => row.interface_id).filter((id) => !deletedInterfaces.has(id));
  const twin = await duplicateLeft(mg, tenantId, [...new Set(touched)], after, removedSet);
  if (twin) {
    // Named by what the thread changes in it.
    const changes = new Set([twin.id, ...broken.filter(({ binding }) => binding.interface_instance_id === twin.id).map(({ binding }) => binding.id),
      ...ofDeployments.filter((row) => row.interface_instance_id === twin.id).flatMap((row) => [row.source, row.target]).filter((id) => deletedDeployments.has(id))]);
    blockers.push({ code: 'INTERFACE_INSTANCE_DUPLICATE_PATH', resource: null, level: null, item_ids: items.map((item) => item.id).filter((id) => changes.has(id)).sort() });
  }
  const order = { binding: 0, deployment: 1, interface: 2, interface_instance: 3 } as const;
  items.sort((a, b) => order[a.type] - order[b.type] || a.id.localeCompare(b.id));
  if (items.length === 0) return { ...emptyRemoval(companies), blockers };
  const usage = removedBindings.length ? await bindingUsageFingerprint(mg, tenantId, { bindingIds: removedBindings }) : null;
  // The instance restrictions read: one changed since the preview changes what the thread measures.
  const restrictions = [...world.interfaceInstances.values()].filter((instance) => instance.restriction.length)
    .map((instance) => `${instance.id}|${[...instance.restriction].sort().join(',')}`).sort();
  return {
    companies, items, blockers, effects,
    fingerprint: fingerprintOf(companies, items, effects, { bindings: removedBindings, assignments: removedAssignments, usage, restrictions }),
  };
}

/** The instance the thread would leave on the path of another one: what the writers refuse once it ran (`assertDistinctInstances`). */
async function duplicateLeft(mg: EntityManager, tenantId: string, interfaceIds: string[], after: RuleWorld, removed: ReadonlySet<string>) {
  if (!interfaceIds.length) return null;
  const before = await readDuplicateState(mg, tenantId, interfaceIds);
  const left = new Map((await upstreamsLeft(mg, tenantId, [...removed])).map((row) => [row.interface_instance_id, row.plan.after.choices]));
  const instanceOf = new Map(before.usages.map((row) => [row.id, row.interface_instance_id]));
  return duplicateAfter(before, {
    ...before,
    parents: before.parents.map((row) => ({ ...row, company_ids: after.interfaceInstances.get(row.id)?.restriction ?? row.company_ids })),
    usages: before.usages.filter((row) => !removed.has(row.id)),
    links: before.links.filter((row) => !row.interface_binding_id || !removed.has(row.interface_binding_id)),
    choices: [...before.choices.filter((row) => !left.has(instanceOf.get(row.output_binding_id) ?? '')), ...[...left.values()].flat()],
  });
}

type StepRow = {
  interface_id: string; reference: string | null; name: string; environment: string; leg_type: string; order_index: number;
  interface_leg_id: string; interface_instance_id: string;
};

/** Companies by name (the names `world` read), as the thread lists them. */
function namedIn(world: RuleWorld, ids: readonly string[]): CompanyRemovalCompany[] {
  return ids.map((id) => ({ id, name: world.companyNames.get(id) ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
}

/** What the command of an interface instance asks of its author: member on applications, no limited Business Contributor. */
async function writesInterfaceInstances(mg: EntityManager, tenantId: string, userId: string | null | undefined): Promise<boolean> {
  if (!userId || !(await holdsLevel(mg, tenantId, userId, 'applications', 'member'))) return false;
  return !(await resolveBusinessContributorScopeForUser({ manager: mg, userId, tenantId }, 'applications', 'reader'));
}

/** The interfaces at one of whose ends an application stands (the header, or a leg when there are several), and every deployment endpoint, even without a middleware declaration. */
async function interfacesOfApplications(mg: EntityManager, tenantId: string, appIds: string[]): Promise<string[]> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT id FROM interfaces WHERE tenant_id = $1 AND (source_application_id = ANY($2::uuid[]) OR target_application_id = ANY($2::uuid[]))
     UNION SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND source_application_id = ANY($2::uuid[])
     UNION SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND target_application_id = ANY($2::uuid[])
     UNION SELECT b.interface_id FROM app_instances d
       JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND (b.source_instance_id = d.id OR b.target_instance_id = d.id)
      WHERE d.tenant_id = $1 AND d.application_id = ANY($2::uuid[]) ORDER BY id`,
    [tenantId, appIds],
  );
  return rows.map((row) => row.id);
}

/**
 * The thread of removing `companyIds` from the application `appId`, read as it stands, measured on
 * the set the gesture leaves: without them, with `addedCompanyIds` (the companies the same gesture
 * adds; a replacement of Breizh by Cornouaille narrows the computed companies of an interface). A
 * gesture that only adds companies has no thread. `userId` names the person whose rights the
 * blockers measure.
 */
export async function planCompanyRemoval(
  mg: EntityManager,
  tenantId: string,
  appId: string,
  companyIds: string[],
  userId: string | null | undefined,
  addedCompanyIds: readonly string[] = [],
): Promise<CompanyRemoval> {
  if (companyIds.length === 0) return emptyRemoval();
  const gone = new Set(companyIds);
  const interfaceIds = await interfacesOfApplications(mg, tenantId, [appId]);
  // The restricted companies that none of the other sources and targets of their interface would hold.
  const lost: Array<{ interface_id: string; reference: string | null; name: string; company_id: string; company_name: string }> = await mg.query(
    `WITH ends AS (SELECT e.interface_id, e.application_id FROM interface_delivery_ends($1, $4::uuid[]) e
         UNION SELECT h.id, unnest(ARRAY[h.source_application_id, h.target_application_id]) FROM interfaces h WHERE h.tenant_id = $1 AND h.id = ANY($4::uuid[]))
     SELECT i.id::text AS interface_id, i.interface_reference AS reference, i.name,
            r.company_id::text AS company_id, c.name AS company_name
       FROM interfaces i
       JOIN interface_companies r ON r.tenant_id = i.tenant_id AND r.interface_id = i.id
       JOIN companies c ON c.tenant_id = r.tenant_id AND c.id = r.company_id
      WHERE i.tenant_id = $1 AND i.id = ANY($4::uuid[])
        AND EXISTS (SELECT 1 FROM ends e WHERE e.interface_id = i.id AND e.application_id = $2)
        AND r.company_id = ANY($3::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM ends e
            JOIN application_companies ac ON ac.tenant_id = i.tenant_id AND ac.application_id = e.application_id AND ac.company_id = r.company_id
           WHERE e.interface_id = i.id AND e.application_id <> $2)
      ORDER BY i.id, lower(c.name), c.id`,
    [tenantId, appId, companyIds, interfaceIds],
  );
  const restricted = Array.from(new Set(lost.map((row) => row.interface_id)));
  // The links in rule I2 of each restriction: one left with links out of rule only counts as emptied.
  const sizes: Array<{ id: string; total: number }> = restricted.length === 0 ? [] : await mg.query(
    `SELECT r.interface_id::text AS id, count(*)::int AS total
       FROM interface_companies r
       JOIN interfaces i ON i.tenant_id = r.tenant_id AND i.id = r.interface_id
      WHERE r.tenant_id = $1 AND r.interface_id = ANY($2::uuid[]) AND NOT ${outOfRuleSql('r', 'i')}
      GROUP BY r.interface_id`,
    [tenantId, restricted],
  );
  const sizeOf = new Map(sizes.map((row) => [row.id, row.total]));
  const items: CompanyRemovalItem[] = restricted.map((id) => {
    const rows = lost.filter((row) => row.interface_id === id);
    return {
      type: 'interface',
      action: rows.length >= (sizeOf.get(id) ?? 0) ? 'delete' : 'remove_companies',
      id,
      reference: rows[0].reference ?? null,
      name: rows[0].name,
      companies: rows.map((row) => ({ id: row.company_id, name: row.company_name })),
    };
  });
  await countInterfaceContents(mg, tenantId, items);

  const world = await readRuleWorld(mg, tenantId, interfaceIds, [appId]);
  const added = addedCompanyIds.filter((id) => !gone.has(id));
  for (const company of await companiesNamed(mg, tenantId, added.filter((id) => !world.companyNames.has(id)))) world.companyNames.set(company.id, company.name);
  const change: ThreadChange = { application: { id: appId, companyIds, added }, deployments: new Map(), interfaces: new Map() };
  for (const item of items) {
    const intf = world.interfaces.get(item.id);
    const leaving = new Set(item.companies.map((company) => company.id));
    change.interfaces.set(item.id, item.action === 'delete' ? null : (intf?.restriction ?? []).filter((id) => !leaving.has(id)));
  }

  // The deployments of the application that name a company leaving.
  const own = [...world.deployments.values()].filter((d) => d.application_id === appId);
  const blockers: CompanyRemovalBlocker[] = [];
  for (const deployment of own) {
    const losing = deployment.companies.filter((company) => gone.has(company.id));
    if (losing.length === 0) continue;
    const remaining = deployment.companies.filter((company) => !gone.has(company.id));
    change.deployments.set(deployment.id, remaining.length === 0 ? null : remaining.map((company) => company.id));
    const option = deploymentOption(world, deployment);
    items.push({
      type: 'deployment',
      action: remaining.length === 0 ? 'delete' : 'remove_companies',
      id: deployment.id,
      reference: null,
      name: deploymentLabelText(option),
      companies: losing,
      deployment: option,
    });
  }
  // A deployment left with the companies and name of another of its environment: the database's key refuses it.
  const keyAfter = (d: (typeof own)[number]) => {
    const next = change.deployments.has(d.id) ? change.deployments.get(d.id) : d.companies.map((company) => company.id);
    return next === null ? null : `${d.environment}|${[...(next ?? [])].sort().join(',')}|${nameKey(d.name)}`;
  };
  const taken = own.filter((d) => change.deployments.get(d.id) && own.some((other) => other.id !== d.id && keyAfter(other) !== null && keyAfter(other) === keyAfter(d)));
  if (taken.length > 0) blockers.push({ code: 'DEPLOYMENT_SET_TAKEN', resource: null, level: null, item_ids: taken.map((d) => d.id).sort() });

  return completeThread(mg, tenantId, world, change, items, userId, await companiesNamed(mg, tenantId, companyIds), blockers);
}

/** The contents of the interfaces `items` deletes, counted in one statement (and the edited specification of each). */
async function countInterfaceContents(mg: EntityManager, tenantId: string, items: CompanyRemovalItem[]): Promise<void> {
  const deleted = items.filter((item) => item.type === 'interface' && item.action === 'delete');
  if (deleted.length === 0) return;
  const counts: Array<Omit<InterfaceDeletionContents, 'specification'> & { id: string }> = await mg.query(
    `SELECT i.id::text AS id,
            (SELECT count(*) FROM interface_legs x WHERE x.tenant_id = i.tenant_id AND x.interface_id = i.id)::int AS legs,
            (SELECT count(*) FROM interface_bindings x WHERE x.tenant_id = i.tenant_id AND x.interface_id = i.id)::int AS bindings,
            (SELECT count(*) FROM interface_connection_links x
               JOIN interface_bindings b ON b.tenant_id = x.tenant_id AND b.id = x.interface_binding_id
              WHERE x.tenant_id = i.tenant_id AND b.interface_id = i.id)::int AS connection_links,
            (SELECT count(*) FROM interface_mapping_rules x WHERE x.tenant_id = i.tenant_id AND x.interface_id = i.id)::int AS mappings,
            (SELECT count(*) FROM interface_dependencies x WHERE x.tenant_id = i.tenant_id AND (x.interface_id = i.id OR x.related_interface_id = i.id))::int AS dependencies,
            (SELECT count(*) FROM interface_links x WHERE x.tenant_id = i.tenant_id AND x.interface_id = i.id)::int AS links,
            (SELECT count(*) FROM interface_attachments x WHERE x.tenant_id = i.tenant_id AND x.interface_id = i.id)::int AS attachments,
            (SELECT count(*) FROM document_interfaces x WHERE x.tenant_id = i.tenant_id AND x.interface_id = i.id)::int AS document_links
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`,
    [tenantId, deleted.map((item) => item.id)],
  );
  const byId = new Map(counts.map((row) => [row.id, row]));
  const specifications = await countEditedDocumentsByEntity(mg, tenantId, 'interfaces', [...byId.keys()]);
  for (const item of deleted) {
    const row = byId.get(item.id);
    item.contents = {
      legs: row?.legs ?? 0,
      bindings: row?.bindings ?? 0,
      connection_links: row?.connection_links ?? 0,
      mappings: row?.mappings ?? 0,
      dependencies: row?.dependencies ?? 0,
      links: row?.links ?? 0,
      attachments: row?.attachments ?? 0,
      specification: specifications.get(item.id) ?? 0,
      document_links: row?.document_links ?? 0,
    };
  }
}

/** The interfaces of the bindings of a deployment (as source, target or middleware). */
async function interfacesOfDeployment(mg: EntityManager, tenantId: string, instanceId: string): Promise<string[]> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT DISTINCT interface_id::text AS id FROM interface_bindings
      WHERE tenant_id = $1 AND (source_instance_id = $2 OR target_instance_id = $2) ORDER BY 1`,
    [tenantId, instanceId],
  );
  return rows.map((row) => row.id);
}

/**
 * The thread of a change of the companies of the deployment `instanceId` to `next`, measured on the
 * companies it serves: a shared deployment serves every company of its application, so naming
 * companies narrows it (shared given Armor SA: the other companies leave). `shared` (or a shared
 * deployment left without companies) serves them all again: nothing breaks. Emptied without becoming
 * shared, the deployment is deleted with what it takes.
 */
export async function planDeploymentCompanyRemoval(
  mg: EntityManager,
  tenantId: string,
  instanceId: string,
  next: { companyIds: string[]; shared: boolean },
  userId: string | null | undefined,
): Promise<CompanyRemoval> {
  const [row]: Array<{ application_id: string }> = await mg.query(
    `SELECT application_id::text AS application_id FROM app_instances WHERE tenant_id = $1 AND id = $2`,
    [tenantId, instanceId],
  );
  if (!row) return emptyRemoval();
  const world = await readRuleWorld(mg, tenantId, await interfacesOfDeployment(mg, tenantId, instanceId), [row.application_id]);
  const deployment = world.deployments.get(instanceId);
  if (!deployment) return emptyRemoval();
  const ofApplication = world.applicationCompanies.get(row.application_id) ?? [];
  const wasShared = deployment.companies.length === 0;
  const staysShared = next.shared || (wasShared && next.companyIds.length === 0);
  const servedBefore = wasShared ? ofApplication : deployment.companies.map((company) => company.id);
  const servedAfter = new Set(staysShared ? ofApplication : next.companyIds);
  const leaving = servedBefore.filter((id) => !servedAfter.has(id))
    .map((id) => ({ id, name: world.companyNames.get(id) ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  if (leaving.length === 0 || staysShared) return emptyRemoval(leaving);
  const deletes = next.companyIds.length === 0;
  const change: ThreadChange = { deployments: new Map([[instanceId, deletes ? null : next.companyIds]]), interfaces: new Map() };
  const items: CompanyRemovalItem[] = [];
  if (deletes) {
    const option = deploymentOption(world, deployment);
    items.push({ type: 'deployment', action: 'delete', id: instanceId, reference: null, name: deploymentLabelText(option), companies: leaving, deployment: option });
  }
  return completeThread(mg, tenantId, world, change, items, userId, leaving);
}

/** The thread of replacing the restriction of the interface `interfaceId` by `nextCompanyIds` (empty: the computed companies). */
export async function planRestrictionChange(
  mg: EntityManager,
  tenantId: string,
  interfaceId: string,
  nextCompanyIds: string[],
  userId: string | null | undefined,
): Promise<CompanyRemoval> {
  const world = await readRuleWorld(mg, tenantId, [interfaceId]);
  const intf = world.interfaces.get(interfaceId);
  if (!intf) return emptyRemoval();
  const kept = new Set(nextCompanyIds);
  const companies = await companiesNamed(mg, tenantId, intf.restriction.filter((id) => !kept.has(id)));
  const change: ThreadChange = { deployments: new Map(), interfaces: new Map([[interfaceId, nextCompanyIds]]) };
  return completeThread(mg, tenantId, world, change, [], userId, companies);
}

/**
 * The fingerprint of a thread, in a stable form: what it removes, what it takes with it (counted, and
 * the bindings and server assignments it deletes, by id) and its effects (the steps left without a
 * binding, the network flows left without an interface).
 */
function fingerprintOf(
  companies: CompanyRemovalCompany[],
  items: CompanyRemovalItem[],
  effects: CompanyRemovalEffects,
  carried: { bindings: string[]; assignments: string[]; usage: string | null; restrictions: string[] },
): string {
  const shape = {
    companies: companies.map((company) => company.id).sort(),
    items: items.map((item) => [item.type, item.action, item.id, item.companies.map((company) => company.id).sort(), item.contents ?? null, item.binding?.side ?? null]),
    bindings: [...carried.bindings].sort(),
    usage: carried.usage,
    assignments: [...carried.assignments].sort(),
    // A step carries its instance only when its interface has several in the attachment (`interface_instance_name` sent).
    unbound_steps: effects.unbound_steps.map((step) => `${step.interface_id}|${step.environment}|${step.order_index}`
      + (step.interface_instance_name !== undefined ? `|${step.interface_instance_id}` : '')).sort(),
    unlinked_connections: effects.unlinked_connections.map((connection) => connection.id).sort(),
    // Only when an instance is restricted: the fingerprint of a thread without any stays what it was.
    ...(carried.restrictions.length ? { instance_restrictions: carried.restrictions } : {}),
  };
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex').slice(0, 32);
}

/**
 * A sibling added or removed since the preview changes whether the group disappears.
 * Include only the affected groups, not unrelated environments of the same interface.
 */
export async function bindingUsageFingerprint(
  mg: EntityManager, tenantId: string,
  selection: { bindingIds: string[] } | { interfaceId: string } | { deploymentId: string; environment: string },
): Promise<string> {
  const rows = await mg.query(
    `WITH touched AS (
       SELECT interface_id, environment FROM interface_bindings WHERE tenant_id = $1 AND
         (id = ANY($2::uuid[]) OR interface_id = $3 OR source_instance_id = $4 OR target_instance_id = $4)
     ), groups AS (
       SELECT interface_id, environment FROM touched
       UNION SELECT interface_id, $5::text FROM touched WHERE $5::text IS NOT NULL
     )
     SELECT b.id, b.interface_id, b.environment, b.interface_leg_id,
            b.status, ARRAY(SELECT json_build_array(j.id, j.updated_at) FROM interface_binding_jobs c
                   JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
                   WHERE c.tenant_id = b.tenant_id AND c.binding_id = b.id ORDER BY c.position, j.id) AS jobs,
            b.source_instance_id, s.environment AS source_environment, b.target_instance_id, t.environment AS target_environment,
            p.name, p.lifecycle,
            ARRAY(SELECT r.company_id FROM interface_instance_companies r
                   WHERE r.tenant_id = b.tenant_id AND r.interface_instance_id = p.id ORDER BY r.company_id) AS companies,
            ARRAY(SELECT json_build_array(l.id, l.connection_id, l.notes) FROM interface_connection_links l
                   WHERE l.tenant_id = b.tenant_id AND l.interface_binding_id = b.id ORDER BY l.id) AS connections
       FROM groups g JOIN interface_bindings b ON b.interface_id = g.interface_id AND b.environment = g.environment
       JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
       JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
       LEFT JOIN app_instances s ON s.tenant_id = b.tenant_id AND s.id = b.source_instance_id
       LEFT JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
      WHERE b.tenant_id = $1 ORDER BY b.id`,
    [tenantId, 'bindingIds' in selection ? selection.bindingIds : [], 'interfaceId' in selection ? selection.interfaceId : null,
      'deploymentId' in selection ? selection.deploymentId : null, 'environment' in selection ? selection.environment : null],
  );
  return createHash('sha256').update(JSON.stringify([tenantId, rows])).digest('hex');
}

export type InterfaceParents = Awaited<ReturnType<typeof lockInterfaceInstances>>;

/** Lock the entire application set in one order, also for the import and bulk edits. */
export async function lockApplicationsForRemoval(mg: EntityManager, tenantId: string, appIds: string[]): Promise<Set<string>> {
  if (appIds.length === 0) return new Set();
  const interfaceIds = await interfacesOfApplications(mg, tenantId, appIds);
  const scope = await readInterfaceWriteScope(mg, tenantId, interfaceIds);
  return lockApplications(mg, tenantId, [...appIds, ...scope.applicationIds]);
}

async function lockApplications(mg: EntityManager, tenantId: string, ids: string[]): Promise<Set<string>> {
  const rows: { id: string }[] = await mg.query(
    'SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
    [tenantId, [...new Set(ids)]],
  );
  return new Set(rows.map((row) => row.id));
}

export async function lockApplicationForRemoval(mg: EntityManager, tenantId: string, appId: string, companyIds: string[]): Promise<Set<string> | null> {
  const held = companyIds.length ? await lockApplicationsForRemoval(mg, tenantId, [appId]) : await lockApplications(mg, tenantId, [appId]);
  return held.has(appId) ? held : null;
}

/** Kad compares a company's removal with its approval under the writer's locks. */
export async function lockApplicationCompanies(mg: EntityManager, tenantId: string, appId: string): Promise<boolean> {
  return (await lockApplicationsForRemoval(mg, tenantId, [appId])).has(appId);
}

function changedScope(): never {
  throw new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
}

/**
 * Every affected interface is locked before the plan is re-read. When the scope grew while
 * waiting, abort instead of taking a new application or deployment lock out of order.
 */
async function lockRemovalScope(
  mg: EntityManager, tenantId: string, appId: string, held: ReadonlySet<string>,
  { deploymentId, includeSiblings, lockLinks }: { deploymentId?: string; includeSiblings?: boolean; lockLinks: boolean },
): Promise<InterfaceParents> {
  const readIds = () => deploymentId
    ? interfacesOfDeployment(mg, tenantId, deploymentId)
    : interfacesOfApplications(mg, tenantId, [appId]);
  const interfaceIds = await readIds();
  const scope = await readInterfaceWriteScope(mg, tenantId, interfaceIds);
  if (!held.has(appId) || scope.applicationIds.some((id) => !held.has(id))) changedScope();
  const rows: { id: string }[] = await mg.query(
    `SELECT id FROM app_instances
      WHERE tenant_id = $1 AND (id = ANY($2::uuid[]) OR application_id = $3)
      ORDER BY id FOR UPDATE`,
    [tenantId, deploymentId ? [...scope.deploymentIds, deploymentId] : scope.deploymentIds,
      deploymentId && !includeSiblings ? null : appId],
  );
  const deployments = new Set(rows.map((row) => row.id));
  if (deploymentId && !deployments.has(deploymentId)) changedScope();
  const parents = await lockInterfaceInstances(mg, tenantId, interfaceIds, { lockLinks, checkDuplicates: true, occurrences: true });
  if (interfaceIds.join() !== (await readIds()).join()) changedScope();
  if (interfaceIds.length) {
    const current = await readInterfaceWriteScope(mg, tenantId, interfaceIds);
    if (current.applicationIds.some((id) => !held.has(id)) || current.deploymentIds.some((id) => !deployments.has(id))) changedScope();
  }
  return parents;
}

/** An import or bulk change must check for effects, but cannot delete bindings.
 * Avoid taking shared connections in application order across those rows. */
export async function lockCompanyRemoval(
  mg: EntityManager, tenantId: string, appId: string, held: ReadonlySet<string>, fingerprint: string | null,
): Promise<InterfaceParents> {
  const applications = held.size ? held : await lockApplicationsForRemoval(mg, tenantId, [appId]);
  return lockRemovalScope(mg, tenantId, appId, applications, { lockLinks: !!fingerprint });
}

/** A change of companies or environment. Kad also compares this deployment's siblings. */
export async function lockDeploymentRemoval(
  mg: EntityManager, tenantId: string, deploymentId: string, applicationId: string, includeSiblings = false,
): Promise<InterfaceParents | null> {
  const ids = await interfacesOfDeployment(mg, tenantId, deploymentId);
  const scope = await readInterfaceWriteScope(mg, tenantId, ids, { deploymentIds: [deploymentId] });
  if (!scope.deploymentIds.includes(deploymentId)) return null;
  const held = await lockApplications(mg, tenantId, [...scope.applicationIds, applicationId]);
  if (!held.has(applicationId)) return null;
  return lockRemovalScope(mg, tenantId, applicationId, held, { deploymentId, includeSiblings, lockLinks: true });
}

/** Where a removal starts: the codes of its refusals name it. */
export type RemovalOrigin = 'APPLICATION' | 'DEPLOYMENT' | 'INTERFACE';

/** The refusal of the blocker `INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE` (the assistant says it too). */
export const INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE =
  'Removing this company changes the companies of interface flows, which a Business Contributor limited to their own records cannot do.';
/** The refusal of the blocker `INTERFACE_INSTANCE_RESTRICTION_EMPTIED` (the assistant says it too). */
export const INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE =
  'A flow of an interface would be left without any of its companies. Change its companies or remove it first, then check again.';
/** The refusal of the blocker `INTERFACE_INSTANCE_DUPLICATE_PATH` (the assistant says it too). */
export const INTERFACE_INSTANCE_DUPLICATE_LEFT_MESSAGE =
  'Two flows of an interface would be left on the same path for the same companies. Change or remove one of them first, then check again.';

/** The answer of a removal refused, with its thread (`removal`): `<ORIGIN>_COMPANY_REMOVAL_HAS_EFFECTS`, `…_CHANGED` or `…_BLOCKED`. */
export function removalConflict(code: string, removal: CompanyRemoval): ConflictException {
  const name = removal.items.flatMap((item) => item.companies)[0]?.name ?? removal.companies[0]?.name ?? '';
  const stopped = removal.blockers.find((blocker) => !blocker.resource)?.code;
  const message = code.endsWith('_CHANGED')
    ? 'What removing the company takes with it changed since the preview. Check it again.'
    : code.endsWith('_BLOCKED')
      ? (stopped === 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED' ? INTERFACE_INSTANCE_RESTRICTION_EMPTIED_MESSAGE
        : stopped === 'INTERFACE_INSTANCE_DUPLICATE_PATH' ? INTERFACE_INSTANCE_DUPLICATE_LEFT_MESSAGE
          : 'A deployment would be left with the same companies and name as another one of its environment. Rename or delete one of them first.')
      : `Removing the company "${name}" changes interfaces or deployments. Remove it from the page, which shows what goes with it.`;
  return new ConflictException({ code, message, params: { name }, removal });
}

export function removalForbidden(removal: CompanyRemoval, origin: RemovalOrigin = 'APPLICATION'): ForbiddenException {
  const blocker = removal.blockers.find((entry) => entry.resource) ?? removal.blockers[0];
  // No level lets a limited Business Contributor change an interface instance: its refusal names none.
  const scoped = blocker?.code === 'INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE';
  // `codedForbidden`'s body, with the thread.
  return new ForbiddenException({
    statusCode: HttpStatus.FORBIDDEN,
    error: 'Forbidden',
    code: `${origin}_COMPANY_REMOVAL_FORBIDDEN`,
    message: blocker?.resource === 'infrastructure'
      ? 'Removing this company deletes deployments with servers, which needs the member level on infrastructure.'
      : scoped
        ? INTERFACE_INSTANCE_CONTRIBUTOR_SCOPE_MESSAGE
        : 'Removing this company deletes interfaces, which needs the administrator level on applications.',
    params: scoped ? { resource: 'applications' } : { resource: blocker?.resource ?? 'applications', level: blocker?.level ?? 'admin' },
    removal,
  });
}

/**
 * The checks of a thread computed again under its locks, before it runs: the fingerprint of its
 * preview (none: 409 `<ORIGIN>_COMPANY_REMOVAL_HAS_EFFECTS`; another: `…_CHANGED`, with the new
 * thread), then its blockers (rights: 403 `…_FORBIDDEN`; a deployment or an instance left as another, an instance left without companies: 409 `…_BLOCKED`).
 */
export function assertRemovalRuns(removal: CompanyRemoval, fingerprint: string | null, origin: RemovalOrigin): void {
  if (!fingerprint) throw removalConflict(`${origin}_COMPANY_REMOVAL_HAS_EFFECTS`, removal);
  if (removal.fingerprint !== fingerprint) throw removalConflict(`${origin}_COMPANY_REMOVAL_CHANGED`, removal);
  if (removal.blockers.some((blocker) => blocker.resource)) throw removalForbidden(removal, origin);
  if (removal.blockers.length > 0) throw removalConflict(`${origin}_COMPANY_REMOVAL_BLOCKED`, removal);
}

/**
 * The whole-interface writer owns its cascade and audit. Delete those first, then batch
 * remaining bindings (their network links recorded, their connections' risk mode followed),
 * assignments, deployments and changes to company sets, those of interface instances included.
 * The caller may still move surviving bindings in the same gesture before it cleans up the parents.
 */
export async function runCompanyRemoval(
  mg: EntityManager,
  tenantId: string,
  removal: CompanyRemoval,
  deps: {
    audit: AuditService;
    userId: string | null;
    source: AuditSourceOptions;
    deleteInterfaces: (ids: string[]) => Promise<void>;
    cpeEvents?: TechnologyCpeEvents;
  },
): Promise<void> {
  const deletedIds = (type: CompanyRemovalItem['type']) => removal.items
    .filter((item) => item.type === type && item.action === 'delete').map((item) => item.id);
  const interfaceIds = deletedIds('interface');
  const deploymentIds = deletedIds('deployment');
  const bindingIds = deletedIds('binding');
  if (interfaceIds.length) await deps.deleteInterfaces(interfaceIds);

  const entries: AuditEntry[] = [];
  if (bindingIds.length || deploymentIds.length) {
    // Their private network links go by cascade: read first, then recorded with their connections' risk mode.
    const doomed: Array<{ id: string }> = await mg.query(
      `SELECT id::text AS id FROM interface_bindings WHERE tenant_id = $1 AND
         (id = ANY($2::uuid[]) OR source_instance_id = ANY($3::uuid[]) OR target_instance_id = ANY($3::uuid[]))`,
      [tenantId, bindingIds, deploymentIds],
    );
    const doomedIds = doomed.map((row) => row.id);
    const links = doomed.length ? await readConnectionLinks(mg, tenantId, { bindingIds: doomedIds }) : [];
    const released = await watchJobs(mg, tenantId, { bindingIds: doomedIds });
    entries.push(...await releaseUpstreams(mg, tenantId, doomedIds));
    const bindings = await mg.query(
      `WITH removed AS (
         DELETE FROM interface_bindings WHERE tenant_id = $1 AND
           (id = ANY($2::uuid[]) OR source_instance_id = ANY($3::uuid[]) OR target_instance_id = ANY($3::uuid[]))
         RETURNING *
       ) SELECT * FROM removed ORDER BY id`,
      [tenantId, bindingIds, deploymentIds],
    );
    for (const before of bindings) {
      entries.push({ table: 'interface_bindings', recordId: before.id, action: 'delete', before, parent: { table: 'interfaces', id: before.interface_id } });
    }
    entries.push(...await released({}));
    if (bindings.length) await dropUnboundMessageLists(mg, tenantId, [...new Set<string>(bindings.map((row: { interface_id: string }) => row.interface_id))]);
    if (links.length) await writeConnectionLinkEffects(mg, tenantId, { removed: links }, deps.userId, deps.source);
  }
  if (deploymentIds.length) {
    const assignments = await mg.query(
      `WITH removed AS (
         DELETE FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = ANY($2::uuid[]) RETURNING *
       ) SELECT r.*, d.application_id AS parent_id FROM removed r
           JOIN app_instances d ON d.tenant_id = r.tenant_id AND d.id = r.app_instance_id ORDER BY r.id`,
      [tenantId, deploymentIds],
    );
    for (const { parent_id, ...before } of assignments) {
      entries.push({ table: 'app_asset_assignments', recordId: before.id, action: 'delete', before, parent: { table: 'applications', id: parent_id } });
    }
    const deployments = await mg.query(
      `WITH removed AS (
         DELETE FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[]) RETURNING *
       ) SELECT * FROM removed ORDER BY id`,
      [tenantId, deploymentIds],
    );
    for (const before of deployments) {
      entries.push({ table: 'app_instances', recordId: before.id, action: 'delete', before, parent: { table: 'applications', id: before.application_id } });
    }
    await leaveServers(mg, tenantId, assignments.map((row: { asset_id: string }) => row.asset_id), deps);
  }
  for (const type of ['deployment', 'interface'] as const) {
    const changed = removal.items.filter((item) => item.type === type && item.action === 'remove_companies');
    if (!changed.length) continue;
    const table = type === 'deployment' ? 'app_instance_companies' : 'interface_companies';
    const column = type === 'deployment' ? 'app_instance_id' : 'interface_id';
    const pairs = changed.flatMap((item) => item.companies.map((company) => ({ id: item.id, company: company.id })));
    // A data-modifying CTE and its outer SELECT see the same pre-delete company sets.
    const sets = await mg.query(
      `WITH removed AS (
         DELETE FROM ${table} c USING unnest($2::uuid[], $3::uuid[]) AS x(id, company)
          WHERE c.tenant_id = $1 AND c.${column} = x.id AND c.company_id = x.company
          RETURNING c.${column}, c.company_id
       ) SELECT c.${column} AS id, ${type === 'deployment' ? 'min(c.application_id::text)' : 'null'} AS parent_id,
                array_agg(c.company_id ORDER BY c.company_id) AS before,
                array_agg(c.company_id ORDER BY c.company_id) FILTER (WHERE r.company_id IS NULL) AS after
           FROM ${table} c LEFT JOIN removed r ON r.${column} = c.${column} AND r.company_id = c.company_id
          WHERE c.tenant_id = $1 AND c.${column} = ANY($2::uuid[]) GROUP BY c.${column} ORDER BY c.${column}`,
      [tenantId, pairs.map((pair) => pair.id), pairs.map((pair) => pair.company)],
    );
    for (const row of sets) {
      const parent: AuditParent | undefined = row.parent_id ? { table: 'applications', id: row.parent_id } : undefined;
      entries.push({ table, recordId: row.id, action: 'update', before: row.before, after: row.after ?? [], parent });
    }
  }
  const instances = removal.items.filter((item) => item.type === 'interface_instance' && item.action === 'remove_companies');
  if (instances.length) {
    // As the instance's own command records it: the instance with its companies (`company_ids`), before and after.
    const pairs = instances.flatMap((item) => item.companies.map((company) => ({ id: item.id, company: company.id })));
    const restriction = (alias: string, without: boolean) => `ARRAY(SELECT r.company_id FROM interface_instance_companies r
       WHERE r.tenant_id = $1 AND r.interface_instance_id = ${alias}.id${without ? ` AND NOT EXISTS (SELECT 1 FROM removed d
         WHERE d.interface_instance_id = r.interface_instance_id AND d.company_id = r.company_id)` : ''} ORDER BY r.company_id)`;
    const rows: Array<{ id: string; interface_id: string; before: unknown; after: unknown }> = await mg.query(
      `WITH removed AS (
         DELETE FROM interface_instance_companies c USING unnest($2::uuid[], $3::uuid[]) AS x(id, company)
          WHERE c.tenant_id = $1 AND c.interface_instance_id = x.id AND c.company_id = x.company
          RETURNING c.interface_instance_id, c.company_id
       ), changed AS (
         UPDATE interface_instances p SET updated_at = now() WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[]) RETURNING p.*
       ) SELECT n.id::text AS id, n.interface_id::text AS interface_id,
                to_jsonb(o) || jsonb_build_object('company_ids', ${restriction('o', false)}) AS before,
                to_jsonb(n) || jsonb_build_object('company_ids', ${restriction('o', true)}) AS after
           FROM changed n JOIN interface_instances o ON o.tenant_id = n.tenant_id AND o.id = n.id ORDER BY n.id`,
      [tenantId, pairs.map((pair) => pair.id), pairs.map((pair) => pair.company)],
    );
    for (const row of rows) {
      entries.push({ table: 'interface_instances', recordId: row.id, action: 'update', before: row.before, after: row.after, parent: { table: 'interfaces', id: row.interface_id } });
    }
  }
  await deps.audit.logMany(entries.map((entry) => ({ ...entry, userId: deps.userId, ...deps.source })), { manager: mg });
}
