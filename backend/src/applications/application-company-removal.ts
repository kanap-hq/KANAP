import { createHash } from 'node:crypto';
import { ConflictException, ForbiddenException, HttpStatus } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditService, AuditSourceOptions } from '../audit/audit.service';
import type { AuditParent } from '../audit/audit-parent-rules';
import { countEditedManagedDocuments } from '../common/creation/creation-changes';
import { deploymentLabelText } from '../app-instances/deployment-designation';
import {
  bindingBreaks,
  cloneWorld,
  deploymentOption,
  readRuleWorld,
  type DeploymentOption,
  type RuleWorld,
} from '../interface-bindings/binding-rule';
import { outOfRuleSql } from '../interfaces/interface-companies';
import { LEVEL_RANK, readRolesPermissions, type PermissionLevel } from '../permissions/permissions.service';

/**
 * The guided removal of a company (product rule: removing a company leaves nothing behind). One plan,
 * "the thread", says what the removal takes with it; it is previewed with a fingerprint, then run whole
 * in the transaction of the removal, under the locks, after the plan is computed again and its
 * fingerprint compared. Three entry points:
 *
 * - from an application X (`planCompanyRemoval`): the interfaces of X (source or target) whose
 *   restriction names a company that would then be a company of neither of their applications lose it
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
 * A binding stored out of rule before stays out of rule: only the bindings the change would break are
 * in the thread. Deleting a deployment takes its server assignments, its bindings in every interface
 * (those of a middleware included) and their links to network flows: counted in its `contents`; the
 * thread's `effects` name the interfaces left with a step without binding in an environment and the
 * network flows left without an interface.
 *
 * Rights: removing a company, deleting a deployment or a binding need the member level on applications
 * (the routes'); deleting an interface needs the administrator level (`DELETE /interfaces/:id`);
 * deleting a deployment with servers needs the member level on infrastructure too. A thread beyond the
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
  type: 'interface' | 'deployment' | 'binding';
  action: 'remove_companies' | 'delete';
  id: string;
  /** An interface's reference; a binding's, that of its interface; null for a deployment. */
  reference: string | null;
  /** An interface's name; a binding's, that of its interface; a deployment's label as text (English). */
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
};

export type CompanyRemovalBlocker = {
  /**
   * `INTERFACE_DELETE_ADMIN_REQUIRED` (applications, admin), `DEPLOYMENT_SERVERS_MEMBER_REQUIRED`
   * (infrastructure, member): rights to ask for; `DEPLOYMENT_SET_TAKEN` (no right): a deployment would
   * be left with the companies and name of another of its environment; rename or delete one first.
   */
  code: 'INTERFACE_DELETE_ADMIN_REQUIRED' | 'DEPLOYMENT_SERVERS_MEMBER_REQUIRED' | 'DEPLOYMENT_SET_TAKEN';
  resource: 'applications' | 'infrastructure' | null;
  level: PermissionLevel | null;
  item_ids: string[];
};

export type CompanyRemovalEffects = {
  /** Interfaces kept with a step left without a binding in an environment. */
  unbound_steps: Array<{ interface_id: string; reference: string | null; name: string; environment: string; leg_type: string; order_index: number }>;
  /** Network flows whose every link to an interface goes. */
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
  const ofDeployments: Array<{ id: string; interface_id: string; reference: string | null; name: string; environment: string; leg_type: string; order_index: number; source: string; target: string }> = deleted.length === 0 ? [] : await mg.query(
    `SELECT b.id::text AS id, b.interface_id::text AS interface_id, i.interface_reference AS reference, i.name, b.environment, l.leg_type, l.order_index,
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
      companies: side.companies.map((id) => ({ id, name: world.companyNames.get(id) ?? '' }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)),
      contents: { connection_links: linksOf.get(binding.id) ?? 0 },
      deployment: deploymentOption(world, world.deployments.get(side.deployment_id)!),
      binding: { interface_id: binding.interface_id, environment: binding.environment, leg_type: binding.leg_type, order_index: binding.order_index, side: side.side },
    });
  }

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
  const addStep = (row: { interface_id: string; reference: string | null; name: string; environment: string; leg_type: string; order_index: number }) => {
    if (deletedInterfaces.has(row.interface_id)) return;
    const key = `${row.interface_id}|${row.order_index}|${row.environment}`;
    if (!steps.has(key)) steps.set(key, { interface_id: row.interface_id, reference: row.reference, name: row.name, environment: row.environment, leg_type: row.leg_type, order_index: row.order_index });
  };
  for (const { binding } of broken) {
    const intf = world.interfaces.get(binding.interface_id)!;
    addStep({ ...binding, reference: intf.reference ?? null, name: intf.name });
  }
  for (const row of ofDeployments) addStep(row);
  const unlinked: CompanyRemovalEffects['unlinked_connections'] = removedBindings.length === 0 ? [] : await mg.query(
    `SELECT c.id::text AS id, c.connection_reference AS reference, c.name
       FROM connections c
      WHERE c.tenant_id = $1
        AND EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = c.tenant_id AND l.connection_id = c.id AND l.interface_binding_id = ANY($2::uuid[]))
        AND NOT EXISTS (SELECT 1 FROM interface_connection_links l WHERE l.tenant_id = c.tenant_id AND l.connection_id = c.id AND l.interface_binding_id <> ALL($2::uuid[]))
      ORDER BY lower(c.name), c.id`,
    [tenantId, removedBindings],
  );
  const effects: CompanyRemovalEffects = {
    unbound_steps: [...steps.values()].sort((a, b) => a.name.localeCompare(b.name) || a.environment.localeCompare(b.environment) || a.order_index - b.order_index),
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
  const order = { binding: 0, deployment: 1, interface: 2 } as const;
  items.sort((a, b) => order[a.type] - order[b.type] || a.id.localeCompare(b.id));
  if (items.length === 0) return { ...emptyRemoval(companies), blockers };
  return { companies, items, blockers, effects, fingerprint: fingerprintOf(companies, items, effects, { bindings: removedBindings, assignments: removedAssignments }) };
}

/** The interfaces of an application (source or target). */
async function interfacesOfApplication(mg: EntityManager, tenantId: string, appId: string): Promise<string[]> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT id::text AS id FROM interfaces WHERE tenant_id = $1 AND (source_application_id = $2 OR target_application_id = $2) ORDER BY id`,
    [tenantId, appId],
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
  // The restricted companies that would be a company of neither application.
  const lost: Array<{ interface_id: string; reference: string | null; name: string; company_id: string; company_name: string }> = await mg.query(
    `SELECT i.id::text AS interface_id, i.interface_reference AS reference, i.name,
            r.company_id::text AS company_id, c.name AS company_name
       FROM interfaces i
       JOIN interface_companies r ON r.tenant_id = i.tenant_id AND r.interface_id = i.id
       JOIN companies c ON c.tenant_id = r.tenant_id AND c.id = r.company_id
      WHERE i.tenant_id = $1
        AND (i.source_application_id = $2 OR i.target_application_id = $2)
        AND r.company_id = ANY($3::uuid[])
        AND NOT EXISTS (
          SELECT 1 FROM application_companies ac
           WHERE ac.tenant_id = i.tenant_id AND ac.company_id = r.company_id AND ac.application_id <> $2
             AND ac.application_id IN (i.source_application_id, i.target_application_id))
      ORDER BY i.id, lower(c.name), c.id`,
    [tenantId, appId, companyIds],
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

  const world = await readRuleWorld(mg, tenantId, await interfacesOfApplication(mg, tenantId, appId), [appId]);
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
  for (const item of deleted) {
    const row = counts.find((count) => count.id === item.id);
    item.contents = {
      legs: row?.legs ?? 0,
      bindings: row?.bindings ?? 0,
      connection_links: row?.connection_links ?? 0,
      mappings: row?.mappings ?? 0,
      dependencies: row?.dependencies ?? 0,
      links: row?.links ?? 0,
      attachments: row?.attachments ?? 0,
      specification: await countEditedManagedDocuments(mg, tenantId, 'interfaces', item.id),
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
  carried: { bindings: string[]; assignments: string[] },
): string {
  const shape = {
    companies: companies.map((company) => company.id).sort(),
    items: items.map((item) => [item.type, item.action, item.id, item.companies.map((company) => company.id).sort(), item.contents ?? null, item.binding?.side ?? null]),
    bindings: [...carried.bindings].sort(),
    assignments: [...carried.assignments].sort(),
    unbound_steps: effects.unbound_steps.map((step) => `${step.interface_id}|${step.environment}|${step.order_index}`).sort(),
    unlinked_connections: effects.unlinked_connections.map((connection) => connection.id).sort(),
  };
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex').slice(0, 32);
}

/** The interfaces of `appId` (source or target) and their other applications. */
async function interfaceEnds(mg: EntityManager, tenantId: string, appId: string): Promise<{ interfaces: string[]; others: string[] }> {
  const rows: Array<{ id: string; other: string | null }> = await mg.query(
    `SELECT i.id::text AS id,
            (CASE WHEN i.source_application_id = $2 THEN i.target_application_id ELSE i.source_application_id END)::text AS other
       FROM interfaces i
      WHERE i.tenant_id = $1 AND (i.source_application_id = $2 OR i.target_application_id = $2)`,
    [tenantId, appId],
  );
  return {
    interfaces: Array.from(new Set(rows.map((row) => row.id))).sort(),
    others: Array.from(new Set(rows.map((row) => row.other).filter((id): id is string => !!id && id !== appId))),
  };
}

/**
 * The lock of an application whose companies `companyIds` a gesture may remove, before anything is
 * read under it: the application and the other applications of its interfaces (their companies give
 * the interfaces' computed companies), `FOR UPDATE` in one id order, the order of a restriction's
 * writer (`lockInterfaceApplications`, which takes them `FOR KEY SHARE`). Two removals that share an
 * interface, or a removal and a restriction's write, then wait for each other instead of each holding
 * one end. Returns the applications locked, or null when the application is gone.
 */
export async function lockApplicationForRemoval(mg: EntityManager, tenantId: string, appId: string, companyIds: string[]): Promise<Set<string> | null> {
  const others = companyIds.length > 0 ? (await interfaceEnds(mg, tenantId, appId)).others : [];
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT id::text AS id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
    [tenantId, [appId, ...others]],
  );
  return rows.some((row) => row.id === appId) ? new Set(rows.map((row) => row.id)) : null;
}

/** The lock of Kad's card on an application's companies: `lockApplicationForRemoval` for every company it holds. */
export async function lockApplicationCompanies(mg: EntityManager, tenantId: string, appId: string): Promise<boolean> {
  const stored: Array<{ id: string }> = await mg.query(
    `SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2`,
    [tenantId, appId],
  );
  return (await lockApplicationForRemoval(mg, tenantId, appId, stored.map((row) => row.id))) !== null;
}

/** Locks `ids` of `table` (`applications`, `app_instances`, `interfaces`) `FOR UPDATE`, in id order. */
async function lockRows(mg: EntityManager, tenantId: string, table: 'applications' | 'app_instances' | 'interfaces', ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await mg.query(`SELECT id FROM ${table} WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [tenantId, Array.from(new Set(ids))]);
}

/** The deployments of an application and those the bindings of `interfaceIds` name. */
async function deploymentsOf(mg: EntityManager, tenantId: string, appIds: string[], interfaceIds: string[]): Promise<string[]> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT id::text AS id FROM app_instances WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])
     UNION SELECT unnest(ARRAY[b.source_instance_id, b.target_instance_id])::text FROM interface_bindings b
      WHERE b.tenant_id = $1 AND b.interface_id = ANY($3::uuid[])`,
    [tenantId, appIds, interfaceIds],
  );
  return rows.map((row) => row.id);
}

/**
 * Locks what the thread of removing `companyIds` from `appId` reads, before it is computed: the
 * application and the other applications of its interfaces, those not in `held` yet, `FOR UPDATE` in
 * id order (read again until none is missing: an interface written before the lock was taken may add
 * one), then its deployments and those its interfaces' bindings name, then those interfaces, each
 * `FOR UPDATE` in id order. `held`: the applications the writer locked already
 * (`lockApplicationForRemoval`); empty when the caller holds the application in a weaker mode (the
 * import), which this lock then makes `FOR UPDATE`, in the same order.
 */
export async function lockCompanyRemoval(mg: EntityManager, tenantId: string, appId: string, companyIds: string[], held: ReadonlySet<string>): Promise<void> {
  if (companyIds.length === 0) return;
  const locked = new Set(held);
  for (;;) {
    const ends = await interfaceEnds(mg, tenantId, appId);
    const missing = [appId, ...ends.others].filter((id) => !locked.has(id));
    if (missing.length === 0) {
      await lockRows(mg, tenantId, 'app_instances', await deploymentsOf(mg, tenantId, [appId], ends.interfaces));
      await lockRows(mg, tenantId, 'interfaces', ends.interfaces);
      return;
    }
    await lockRows(mg, tenantId, 'applications', missing);
    for (const id of missing) locked.add(id);
  }
}

/**
 * Locks what the thread of a deployment's companies reads, before it is computed: its application and
 * the source and target applications of the interfaces of its bindings, `FOR UPDATE` in id order (read
 * again until none is missing), then the deployment, then those interfaces, `FOR UPDATE`. Taken by the
 * writer of the deployment before its own lock (`AppInstancesService.update`), whose
 * `FOR NO KEY UPDATE` it covers. False when the deployment is gone.
 */
export async function lockDeploymentRemoval(mg: EntityManager, tenantId: string, instanceId: string): Promise<boolean> {
  const locked = new Set<string>();
  for (;;) {
    const rows: Array<{ app: string | null; source: string | null; target: string | null; intf: string | null }> = await mg.query(
      `SELECT d.application_id::text AS app, i.source_application_id::text AS source, i.target_application_id::text AS target, i.id::text AS intf
         FROM app_instances d
         LEFT JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND (b.source_instance_id = d.id OR b.target_instance_id = d.id)
         LEFT JOIN interfaces i ON i.tenant_id = b.tenant_id AND i.id = b.interface_id
        WHERE d.tenant_id = $1 AND d.id = $2`,
      [tenantId, instanceId],
    );
    if (rows.length === 0) return false;
    const apps = Array.from(new Set(rows.flatMap((row) => [row.app, row.source, row.target]).filter((id): id is string => !!id)));
    const missing = apps.filter((id) => !locked.has(id));
    if (missing.length === 0) {
      await lockRows(mg, tenantId, 'app_instances', [instanceId]);
      await lockRows(mg, tenantId, 'interfaces', rows.map((row) => row.intf).filter((id): id is string => !!id));
      return true;
    }
    await lockRows(mg, tenantId, 'applications', missing);
    for (const id of missing) locked.add(id);
  }
}

/**
 * Locks the deployments the bindings of the interface `interfaceId` name, `FOR UPDATE` in id order:
 * taken by the writer of its restriction between its applications and the interface itself, the order
 * of a binding's writer (`lockBindingWrite`).
 */
export async function lockRestrictionDeployments(mg: EntityManager, tenantId: string, interfaceId: string): Promise<void> {
  await lockRows(mg, tenantId, 'app_instances', await deploymentsOf(mg, tenantId, [], [interfaceId]));
}

/** Where a removal starts: the codes of its refusals name it. */
export type RemovalOrigin = 'APPLICATION' | 'DEPLOYMENT' | 'INTERFACE';

/** The answer of a removal refused, with its thread (`removal`): `<ORIGIN>_COMPANY_REMOVAL_HAS_EFFECTS`, `…_CHANGED` or `…_BLOCKED`. */
export function removalConflict(code: string, removal: CompanyRemoval): ConflictException {
  const name = removal.items.flatMap((item) => item.companies)[0]?.name ?? removal.companies[0]?.name ?? '';
  const message = code.endsWith('_CHANGED')
    ? 'What removing the company takes with it changed since the preview. Check it again.'
    : code.endsWith('_BLOCKED')
      ? 'A deployment would be left with the same companies and name as another one of its environment. Rename or delete one of them first.'
      : `Removing the company "${name}" changes interfaces or deployments. Remove it from the page, which shows what goes with it.`;
  return new ConflictException({ code, message, params: { name }, removal });
}

export function removalForbidden(removal: CompanyRemoval, origin: RemovalOrigin = 'APPLICATION'): ForbiddenException {
  const blocker = removal.blockers.find((entry) => entry.resource) ?? removal.blockers[0];
  // `codedForbidden`'s body, with the thread.
  return new ForbiddenException({
    statusCode: HttpStatus.FORBIDDEN,
    error: 'Forbidden',
    code: `${origin}_COMPANY_REMOVAL_FORBIDDEN`,
    message: blocker?.resource === 'infrastructure'
      ? 'Removing this company deletes deployments with servers, which needs the member level on infrastructure.'
      : 'Removing this company deletes interfaces, which needs the administrator level on applications.',
    params: { resource: blocker?.resource ?? 'applications', level: blocker?.level ?? 'admin' },
    removal,
  });
}

/**
 * The checks of a thread computed again under its locks, before it runs: the fingerprint of its
 * preview (none: 409 `<ORIGIN>_COMPANY_REMOVAL_HAS_EFFECTS`; another: `…_CHANGED`, with the new
 * thread), then its blockers (rights: 403 `…_FORBIDDEN`; a deployment left as another: 409 `…_BLOCKED`).
 */
export function assertRemovalRuns(removal: CompanyRemoval, fingerprint: string | null, origin: RemovalOrigin): void {
  if (!fingerprint) throw removalConflict(`${origin}_COMPANY_REMOVAL_HAS_EFFECTS`, removal);
  if (removal.fingerprint !== fingerprint) throw removalConflict(`${origin}_COMPANY_REMOVAL_CHANGED`, removal);
  if (removal.blockers.some((blocker) => blocker.resource)) throw removalForbidden(removal, origin);
  if (removal.blockers.length > 0) throw removalConflict(`${origin}_COMPANY_REMOVAL_BLOCKED`, removal);
}

/**
 * Runs the thread, in the order bindings, deployments, interfaces: a binding is deleted; a deployment
 * loses its companies (one audit row of its set) or is deleted with its bindings and its server
 * assignments, each deletion audited; an interface loses its companies (one audit row of its
 * restriction) or is deleted by the delete of an interface (`deleteInterface`, with its bindings).
 * Every change carries the gesture's audit source.
 */
export async function runCompanyRemoval(
  mg: EntityManager,
  tenantId: string,
  removal: CompanyRemoval,
  deps: {
    audit: AuditService;
    userId: string | null;
    source: AuditSourceOptions;
    deleteInterface: (id: string) => Promise<void>;
  },
): Promise<void> {
  const log = (table: string, recordId: string, action: 'update' | 'delete', before: unknown, after: unknown, parent?: AuditParent) =>
    deps.audit.log({
      table, recordId, action, before, after, userId: deps.userId,
      source: deps.source.source, sourceRef: deps.source.sourceRef ?? null, ...(parent ? { parent } : {}),
    }, { manager: mg });
  // Audited as their own writers do (`InterfaceBindingsService.delete`, `AppAssetAssignmentsService.delete`).
  const deleteRows = async (table: 'interface_bindings' | 'app_asset_assignments', rows: Array<Record<string, any>>) => {
    for (const row of rows) {
      await mg.query(`DELETE FROM ${table} WHERE tenant_id = $1 AND id = $2`, [tenantId, row.id]);
      await log(table, row.id, 'delete', row, null);
    }
  };
  for (const item of removal.items) {
    if (item.type === 'binding') {
      const rows = await mg.query(`SELECT * FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [tenantId, item.id]);
      await deleteRows('interface_bindings', rows);
      continue;
    }
    if (item.type === 'deployment') {
      const [deployment] = await mg.query(`SELECT * FROM app_instances WHERE tenant_id = $1 AND id = $2`, [tenantId, item.id]);
      if (!deployment) continue;
      const parent: AuditParent = { table: 'applications', id: deployment.application_id };
      if (item.action === 'delete') {
        const bindings = await mg.query(
          `SELECT * FROM interface_bindings WHERE tenant_id = $1 AND (source_instance_id = $2 OR target_instance_id = $2) ORDER BY id`,
          [tenantId, item.id],
        );
        await deleteRows('interface_bindings', bindings);
        const assignments = await mg.query(`SELECT * FROM app_asset_assignments WHERE tenant_id = $1 AND app_instance_id = $2 ORDER BY id`, [tenantId, item.id]);
        await deleteRows('app_asset_assignments', assignments);
        await mg.query(`DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2`, [tenantId, item.id]);
        await log('app_instances', item.id, 'delete', deployment, null);
        continue;
      }
      const before: string[] = (await mg.query(
        `SELECT company_id::text AS id FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2`,
        [tenantId, item.id],
      )).map((row: { id: string }) => row.id);
      const gone = new Set(item.companies.map((company) => company.id));
      await mg.query(
        `DELETE FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2 AND company_id = ANY($3::uuid[])`,
        [tenantId, item.id, [...gone]],
      );
      await log('app_instance_companies', item.id, 'update', [...before].sort(), before.filter((id) => !gone.has(id)).sort(), parent);
      continue;
    }
    if (item.action === 'delete') {
      await deps.deleteInterface(item.id);
      continue;
    }
    const before: string[] = (await mg.query(
      `SELECT company_id::text AS id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2`,
      [tenantId, item.id],
    )).map((row: { id: string }) => row.id);
    const gone = new Set(item.companies.map((company) => company.id));
    await mg.query(
      `DELETE FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2 AND company_id = ANY($3::uuid[])`,
      [tenantId, item.id, [...gone]],
    );
    await log('interface_companies', item.id, 'update', [...before].sort(), before.filter((id) => !gone.has(id)).sort());
  }
}
