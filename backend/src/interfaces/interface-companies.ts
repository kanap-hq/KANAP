import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { inFlow, readDeliveryRoutes } from './interface-deliveries';

/**
 * The companies of an interface combine the scopes of its deliveries. Each delivery uses
 * the companies common to its required business ends, or their union when disjoint. Its restriction (`interface_companies`), when it names any, gives
 * them instead. The SQL function `interface_effective_company_ids` (migration 1856650000000) is the
 * one place that computes them. They are the scope of its instances, which the panel shows; the list, its filters and Kad
 * read the companies really served (`interface-served-companies.ts`). Adding or removing a company of an application
 * changes the companies of its interfaces without a restriction.
 *
 * Rule I2: a restriction names only companies of the sources and targets. The writers refuse
 * a company outside it (`INTERFACE_COMPANY_OUTSIDE_APPLICATIONS`), when the restriction is written
 * and when a source or a target changes. Links stored before the rule may break it: they are
 * flagged (`out_of_rule`), never corrected, and removing them stays allowed.
 */

/**
 * The companies in use of the workspace: a list that holds them all reads "Whole group" on screen. Empty with fewer than
 * two, where the name says more.
 */
export async function readGroupCompanyIds(mg: EntityManager, tenantId: string): Promise<string[]> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT c.id::text AS id FROM companies c
      WHERE c.tenant_id = $1 AND c.status = 'enabled' AND (c.disabled_at IS NULL OR c.disabled_at > now()) ORDER BY c.id`, [tenantId]);
  return rows.length > 1 ? rows.map((row) => row.id) : [];
}

/** The effective companies (uuid[]) of the interface aliased `alias`. */
export function effectiveCompanyIdsSql(alias: string): string {
  return `interface_effective_company_ids(${alias}.tenant_id, ${alias}.id)`;
}

/** True when the restriction row `link` of the interface `intf` names a company of none of its sources and targets. */
export function outOfRuleSql(link: string, intf: string): string {
  return `NOT EXISTS (SELECT 1 FROM application_companies ac_rule
      WHERE ac_rule.tenant_id = ${link}.tenant_id AND ac_rule.company_id = ${link}.company_id
        AND ac_rule.application_id IN (SELECT e.application_id
          FROM interface_delivery_ends(${intf}.tenant_id, ARRAY[${intf}.id]) e
          UNION ALL SELECT unnest(ARRAY[${intf}.source_application_id, ${intf}.target_application_id])))`;
}

/** True when the interface aliased `intf` has a restriction row out of rule I2. */
export function hasOutOfRuleSql(intf: string): string {
  return `EXISTS (SELECT 1 FROM interface_companies ic_rule
      WHERE ic_rule.tenant_id = ${intf}.tenant_id AND ic_rule.interface_id = ${intf}.id AND ${outOfRuleSql('ic_rule', intf)})`;
}

export function interfaceBadRequest(code: string, message: string, params?: Record<string, unknown>): BadRequestException {
  return new BadRequestException({ code, message, ...(params ? { params } : {}) });
}

export type InterfaceCompanyName = { id: string; name: string };
export type InterfaceRestrictionLink = { company_id: string; name: string; out_of_rule: boolean };
export type InterfaceCompaniesRead = { effective: InterfaceCompanyName[]; restriction: InterfaceRestrictionLink[] };

/**
 * The effective companies and the restriction (each link with its I2 flag) of the interfaces `ids`,
 * by name, in two queries for the whole set.
 */
export async function readInterfaceCompanies(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, InterfaceCompaniesRead>> {
  const result = new Map<string, InterfaceCompaniesRead>(ids.map((id) => [id, { effective: [], restriction: [] }]));
  if (ids.length === 0) return result;
  // `interface_effective_company_ids` runs once per interface of `ids`: a page of the list or one detail, never a whole workspace.
  const effective: Array<{ interface_id: string; id: string; name: string }> = await mg.query(
    `SELECT i.id::text AS interface_id, c.id::text AS id, c.name
       FROM interfaces i
       CROSS JOIN LATERAL unnest(${effectiveCompanyIdsSql('i')}) AS e(company_id)
       JOIN companies c ON c.tenant_id = i.tenant_id AND c.id = e.company_id
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])
      ORDER BY lower(c.name), c.name, c.id`,
    [tenantId, ids],
  );
  for (const row of effective) result.get(row.interface_id)?.effective.push({ id: row.id, name: row.name });
  for (const [id, links] of await readInterfaceRestrictions(mg, tenantId, ids)) result.get(id)!.restriction = links;
  return result;
}

type RestrictionRow = { interface_id: string; company_id: string; name: string };

/** The restrictions of the interfaces `ids` by name. The links then their companies by ids: joined, a planner with stale
 * statistics reads the restrictions of the workspace for each interface. */
async function readRestrictionRows(mg: EntityManager, tenantId: string, ids: string[]): Promise<RestrictionRow[]> {
  const links: Array<{ interface_id: string; company_id: string }> = ids.length ? await mg.query(
    `SELECT r.interface_id::text AS interface_id, r.company_id::text AS company_id
       FROM interface_companies r WHERE r.tenant_id = $1 AND r.interface_id = ANY($2::uuid[])`, [tenantId, ids]) : [];
  const companies: InterfaceCompanyName[] = links.length ? await mg.query(`SELECT c.id::text AS id, c.name FROM companies c
    WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[]) ORDER BY lower(c.name), c.name, c.id`, [tenantId, [...new Set(links.map((link) => link.company_id))]]) : [];
  const at = new Map(companies.map((company, i) => [company.id, i]));
  return links.filter((link) => at.has(link.company_id)).sort((a, b) => at.get(a.company_id)! - at.get(b.company_id)!)
    .map((link) => ({ ...link, name: companies[at.get(link.company_id)!].name }));
}

/** The names of the companies of the restriction of each interface of `ids`, in the order the column shows them. */
export async function readRestrictionNames(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, string[]>> {
  const names = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const row of await readRestrictionRows(mg, tenantId, ids)) names.get(row.interface_id)?.push(row.name);
  return names;
}

/** The restriction of the interfaces `ids`, each link with its I2 flag, by name. */
export async function readInterfaceRestrictions(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, InterfaceRestrictionLink[]>> {
  const result = new Map<string, InterfaceRestrictionLink[]>(ids.map((id) => [id, []]));
  const rows = await readRestrictionRows(mg, tenantId, ids);
  if (!rows.length) return result;
  // The applications the rule allows (`outOfRuleSql`): the header's, the targets, the sources of the direct legs, and those of
  // the inputs an output takes. One table at a time by ids: `interface_delivery_ends` reads the legs again for each interface.
  const restricted = [...new Set(rows.map((row) => row.interface_id))];
  const headers: Array<{ id: string; ends: Array<string | null> }> = await mg.query(`SELECT i.id::text AS id,
      ARRAY[i.source_application_id, i.target_application_id]::text[] AS ends FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, restricted]);
  const legs: Array<{ id: string; interface_id: string; leg_type: string; source_application_id: string | null; target_application_id: string | null }> = await mg.query(
    `SELECT l.id, l.interface_id, l.leg_type, l.source_application_id, l.target_application_id
       FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, [tenantId, restricted]);
  const { declarations, proofs } = await readDeliveryRoutes(mg, tenantId, restricted);
  const taken = new Set([...declarations, ...proofs.filter(inFlow)].map((pair) => pair.input_leg_id));
  const ends = [
    ...headers.flatMap(({ id, ends: some }) => some.map((application_id) => ({ interface_id: id, application_id }))),
    ...legs.filter((leg) => ['load', 'direct'].includes(leg.leg_type)).map((leg) => ({ interface_id: leg.interface_id, application_id: leg.target_application_id })),
    ...legs.filter((leg) => leg.leg_type === 'direct' || taken.has(leg.id)).map((leg) => ({ interface_id: leg.interface_id, application_id: leg.source_application_id })),
  ].filter((end): end is { interface_id: string; application_id: string } => !!end.application_id);
  const owned: Array<{ application_id: string; company_id: string }> = await mg.query(
    `SELECT a.application_id::text AS application_id, a.company_id::text AS company_id FROM application_companies a
      WHERE a.tenant_id = $1 AND a.application_id = ANY($2::uuid[])`, [tenantId, [...new Set(ends.map((end) => end.application_id))]]);
  const companiesOf = new Map<string, string[]>();
  for (const { application_id, company_id } of owned) companiesOf.set(application_id, [...(companiesOf.get(application_id) ?? []), company_id]);
  const allowed = new Set(ends.flatMap((end) => (companiesOf.get(end.application_id) ?? []).map((company) => `${end.interface_id}:${company}`)));
  for (const { interface_id, company_id, name } of rows) {
    result.get(interface_id)?.push({ company_id, name, out_of_rule: !allowed.has(`${interface_id}:${company_id}`) });
  }
  return result;
}

/**
 * The applications of an interface, locked `FOR KEY SHARE` in id order before its restriction is
 * checked: a removal of one of their companies (`ApplicationsOwnersService`, `FOR UPDATE`) either
 * committed first, and the check reads it, or waits for this write.
 */
export async function lockInterfaceApplications(mg: EntityManager, tenantId: string, appIds: Array<string | null | undefined>): Promise<void> {
  const ids = Array.from(new Set(appIds.filter((id): id is string => !!id)));
  if (ids.length === 0) return;
  await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR KEY SHARE`, [tenantId, ids]);
}

type ScopeOptions = {
  /** One binding for an edit, null for a new binding, absent for the whole interface. */
  bindingId?: string | null;
  deploymentIds?: string[];
  applicationIds?: (string | null | undefined)[];
  copyForCompany?: boolean;
  copyRunners?: boolean;
};

/** Include the actual applications of old deployments, even an undeclared middleware. */
export async function readInterfaceWriteScope(
  mg: EntityManager, tenantId: string, interfaceIds: readonly string[], opts: ScopeOptions = {},
): Promise<{ applicationIds: string[]; deploymentIds: string[] }> {
  const [scope] = await mg.query(
    `WITH endpoints AS (
       SELECT unnest(ARRAY[source_application_id, target_application_id]) AS id
         FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])
       UNION SELECT unnest(ARRAY[source_application_id, target_application_id]) FROM interface_legs
         WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
     ), bindings AS (
       SELECT id, source_instance_id, target_instance_id
         FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
           AND ($3::boolean OR id = $4)
     ), deployments AS (
       SELECT id, application_id FROM app_instances
        WHERE tenant_id = $1 AND (id = ANY($5::uuid[])
          OR id IN (SELECT unnest(ARRAY[source_instance_id, target_instance_id]) FROM bindings)
          OR ($7::boolean AND id IN (SELECT j.runner_instance_id FROM bindings b JOIN interface_binding_jobs c ON c.tenant_id = $1 AND c.binding_id = b.id
            JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id))
          OR ($6::boolean AND application_id IN (SELECT id FROM endpoints)))
     ), apps AS (
       SELECT id FROM endpoints
       UNION SELECT application_id FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
       UNION SELECT application_id FROM deployments
     )
     SELECT ARRAY(SELECT id FROM apps WHERE id IS NOT NULL ORDER BY id) AS "applicationIds",
            ARRAY(SELECT id FROM deployments ORDER BY id) AS "deploymentIds"`,
    [tenantId, interfaceIds, opts.bindingId === undefined, opts.bindingId ?? null, opts.deploymentIds ?? [], !!opts.copyForCompany, !!opts.copyRunners],
  );
  return scope;
}

/**
 * Applications, deployments, interfaces, always in id order. Re-read the scope in a
 * fresh snapshot after any wait. A new endpoint cannot be locked out of order.
 */
export async function lockInterfaceWriteScope(
  mg: EntityManager, tenantId: string, interfaceIds: string[],
  opts: ScopeOptions & { restriction?: boolean; copy?: boolean } = {},
): Promise<boolean> {
  const before = await readInterfaceWriteScope(mg, tenantId, interfaceIds, opts);
  await lockInterfaceApplications(mg, tenantId, [...before.applicationIds, ...opts.applicationIds ?? []]);
  if (before.deploymentIds.length) {
    await mg.query(
      `SELECT id FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id
       FOR ${opts.restriction ? 'UPDATE' : 'SHARE'}`, [tenantId, before.deploymentIds],
    );
  }
  const rows = await mg.query(
    `SELECT id FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id
     FOR ${opts.copy ? 'SHARE' : 'UPDATE'}`, [tenantId, interfaceIds],
  );
  if (!rows.length) return false;
  const after = await readInterfaceWriteScope(mg, tenantId, interfaceIds, opts);
  const added = (locked: string[], current: string[]) => {
    const held = new Set(locked);
    return current.some((id) => !held.has(id));
  };
  if (added(before.applicationIds, after.applicationIds) || added(before.deploymentIds, after.deploymentIds)) {
    throw new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
  }
  return true;
}

/** Kad and the screen take the same locks before comparing a restriction with its preview. */
export async function lockInterfaceForRestriction(mg: EntityManager, tenantId: string, interfaceId: string): Promise<boolean> {
  return lockInterfaceWriteScope(mg, tenantId, [interfaceId], { restriction: true });
}

/**
 * What a copy of the interface `interfaceId` keeps of its restriction (rule I2): the companies that
 * belong to one of `appIds`, the applications of the copy, and how many links the restriction has.
 * A restriction that had links and keeps none would widen the copy: the caller does not copy it.
 * The caller holds the applications (`lockInterfaceApplications`).
 */
export async function restrictionKeptFor(
  mg: EntityManager,
  tenantId: string,
  interfaceId: string,
  appIds: Array<string | null | undefined>,
): Promise<{ total: number; kept: string[] }> {
  const rows: Array<{ company_id: string; kept: boolean }> = await mg.query(
    `SELECT r.company_id::text AS company_id,
            EXISTS (SELECT 1 FROM application_companies ac
                     WHERE ac.tenant_id = r.tenant_id AND ac.company_id = r.company_id AND ac.application_id = ANY($3::uuid[])) AS kept
       FROM interface_companies r
      WHERE r.tenant_id = $1 AND r.interface_id = $2`,
    [tenantId, interfaceId, appIds.filter((id): id is string => !!id)],
  );
  return { total: rows.length, kept: rows.filter((row) => row.kept === true).map((row) => row.company_id) };
}

/** The companies among `companyIds` that none of the applications `appIds` holds. */
async function companiesOutside(mg: EntityManager, tenantId: string, appIds: string[], companyIds: string[]): Promise<InterfaceCompanyName[]> {
  if (companyIds.length === 0) return [];
  return mg.query(
    `SELECT c.id::text AS id, c.name FROM companies c
      WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])
        AND NOT EXISTS (SELECT 1 FROM application_companies ac
                         WHERE ac.tenant_id = c.tenant_id AND ac.company_id = c.id AND ac.application_id = ANY($3::uuid[]))
      ORDER BY lower(c.name), c.name, c.id`,
    [tenantId, companyIds, appIds],
  );
}

export function outsideRefusal(company: InterfaceCompanyName): BadRequestException {
  return interfaceBadRequest(
    'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS',
    `The company "${company.name}" belongs to none of the source and target applications of the interface.`,
    { name: company.name },
  );
}

/**
 * The applications at the ends of an interface, as the "out of rule" flag reads them: every source and target of its
 * exchanges, and its header's (an old interface whose legs say nothing of their sources names them there only).
 */
export async function interfaceEndApplications(mg: EntityManager, tenantId: string, interfaceId: string): Promise<string[]> {
  const rows: Array<{ id: string }> = await mg.query(
    `SELECT e.application_id::text AS id FROM interface_delivery_ends($1, ARRAY[$2::uuid]) e WHERE e.application_id IS NOT NULL
     UNION SELECT h.id::text FROM (SELECT unnest(ARRAY[source_application_id, target_application_id]) AS id FROM interfaces WHERE tenant_id = $1 AND id = $2) h
      WHERE h.id IS NOT NULL ORDER BY 1`,
    [tenantId, interfaceId],
  );
  return rows.map((row) => row.id);
}

/**
 * Rule I2 for the companies a restriction gains (`added`): each one exists (400
 * `INTERFACE_COMPANY_NOT_FOUND`) and belongs to one of `appIds`, the sources and targets of the
 * interface (400 `INTERFACE_COMPANY_OUTSIDE_APPLICATIONS`). The companies it already names are not
 * checked again.
 */
export async function assertRestrictionAdds(mg: EntityManager, tenantId: string, appIds: string[], added: string[]): Promise<void> {
  if (added.length === 0) return;
  const found: Array<{ id: string }> = await mg.query(`SELECT id::text AS id FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, added]);
  if (found.length !== added.length) throw interfaceBadRequest('INTERFACE_COMPANY_NOT_FOUND', 'One or more companies not found');
  const [outside] = await companiesOutside(mg, tenantId, appIds, added);
  if (outside) throw outsideRefusal(outside);
}

/**
 * Rule I2 when an interface's source or target changes: a company of its restriction that was in rule
 * with the former applications and is a company of neither new one is refused. A link already out of
 * rule stays as it is. The caller has locked both pairs of applications and the interface.
 */
export async function assertRestrictionFollowsApplications(
  mg: EntityManager,
  tenantId: string,
  interfaceId: string,
  before: { source_application_id: string | null; target_application_id: string | null },
  after: { source_application_id: string | null; target_application_id: string | null },
  local?: { before: (string | null)[]; after: (string | null)[] },
): Promise<void> {
  const links: Array<{ company_id: string }> = await mg.query(
    `SELECT company_id::text AS company_id FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2`,
    [tenantId, interfaceId],
  );
  const ids = links.map((link) => link.company_id);
  if (ids.length === 0) return;
  const appsOf = (apps: typeof before, ends?: (string | null)[]) => (ends ?? [apps.source_application_id, apps.target_application_id]).filter((id): id is string => !!id);
  const outsideBefore = new Set((await companiesOutside(mg, tenantId, appsOf(before, local?.before), ids)).map((row) => row.id));
  const [broken] = (await companiesOutside(mg, tenantId, appsOf(after, local?.after), ids)).filter((row) => !outsideBefore.has(row.id));
  if (broken) throw outsideRefusal(broken);
}
