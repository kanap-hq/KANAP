import { createHash } from 'node:crypto';
import { ConflictException, ForbiddenException, HttpStatus } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditService, AuditSourceOptions } from '../audit/audit.service';
import { countEditedManagedDocuments } from '../common/creation/creation-changes';
import { outOfRuleSql } from '../interfaces/interface-companies';
import { readRolesPermissions } from '../permissions/permissions.service';

/**
 * The guided removal of companies from an application (product rule: removing a company leaves
 * nothing behind). One plan, "the thread", says what the removal takes with it; it is previewed with
 * a fingerprint, then run whole in the transaction of the removal, under the locks, after the plan is
 * computed again and its fingerprint compared.
 *
 * Today the thread holds the interfaces of the application (source or target) whose restriction
 * names a company that would then be a company of neither of their applications: the company leaves
 * the restriction (`remove_companies`) or, when it was the last one in rule I2 (links already out of
 * rule do not count), the interface is deleted (`delete`), never left to the computed companies,
 * which would widen it, nor to companies of neither of its applications. An item has a `type` and
 * an `action`, so that the deployments and bindings join it later with their own.
 *
 * Rights: removing a company needs the member level on applications (the route's); deleting an
 * interface needs the administrator level (`DELETE /interfaces/:id`). A thread beyond the person's
 * rights is listed with its blockers, and its execution is refused.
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

export type CompanyRemovalItem = {
  type: 'interface';
  action: 'remove_companies' | 'delete';
  id: string;
  reference: string | null;
  name: string;
  /** The companies the item loses (for a deletion: the last ones of its restriction). */
  companies: CompanyRemovalCompany[];
  /** For a deletion, what goes with it. */
  contents?: InterfaceDeletionContents;
};

export type CompanyRemovalBlocker = {
  code: 'INTERFACE_DELETE_ADMIN_REQUIRED';
  resource: 'applications';
  level: 'admin';
  item_ids: string[];
};

export type CompanyRemoval = {
  /** The companies leaving the application. */
  companies: CompanyRemovalCompany[];
  items: CompanyRemovalItem[];
  blockers: CompanyRemovalBlocker[];
  /** Null when the thread is empty. */
  fingerprint: string | null;
};

export const COMPANY_REMOVAL_SOURCE = 'company_removal';

const EMPTY: CompanyRemoval = { companies: [], items: [], blockers: [], fingerprint: null };

/** Whether the person holds the administrator level on applications (an Administrator does). */
export async function holdsApplicationsAdmin(mg: EntityManager, tenantId: string, userId: string | null | undefined): Promise<boolean> {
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
  return [...rights.values()].some((map) => map.get('applications') === 'admin');
}

/**
 * The thread of removing `companyIds` from the application `appId`, read as it stands. `userId`
 * names the person whose rights the blockers measure.
 */
export async function planCompanyRemoval(
  mg: EntityManager,
  tenantId: string,
  appId: string,
  companyIds: string[],
  userId: string | null | undefined,
): Promise<CompanyRemoval> {
  if (companyIds.length === 0) return EMPTY;
  // The restricted companies that would be a company of neither application of the interface.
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
  if (lost.length === 0) return EMPTY;

  const interfaceIds = Array.from(new Set(lost.map((row) => row.interface_id)));
  // The links in rule I2 of each restriction: one left with links out of rule only counts as emptied.
  const sizes: Array<{ id: string; total: number }> = await mg.query(
    `SELECT r.interface_id::text AS id, count(*)::int AS total
       FROM interface_companies r
       JOIN interfaces i ON i.tenant_id = r.tenant_id AND i.id = r.interface_id
      WHERE r.tenant_id = $1 AND r.interface_id = ANY($2::uuid[]) AND NOT ${outOfRuleSql('r', 'i')}
      GROUP BY r.interface_id`,
    [tenantId, interfaceIds],
  );
  const sizeOf = new Map(sizes.map((row) => [row.id, row.total]));
  const items: CompanyRemovalItem[] = interfaceIds.map((id) => {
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

  const deleted = items.filter((item) => item.action === 'delete');
  if (deleted.length > 0) {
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

  const companies: CompanyRemovalCompany[] = await mg.query(
    `SELECT id::text AS id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY lower(name), name, id`,
    [tenantId, companyIds],
  );
  const blockers: CompanyRemovalBlocker[] = deleted.length > 0 && !(await holdsApplicationsAdmin(mg, tenantId, userId))
    ? [{ code: 'INTERFACE_DELETE_ADMIN_REQUIRED', resource: 'applications', level: 'admin', item_ids: deleted.map((item) => item.id) }]
    : [];
  return { companies, items, blockers, fingerprint: fingerprintOf(companies, items) };
}

/** The fingerprint of a thread: what it removes and what it takes with it, in a stable form. */
function fingerprintOf(companies: CompanyRemovalCompany[], items: CompanyRemovalItem[]): string {
  const shape = {
    companies: companies.map((company) => company.id).sort(),
    items: items.map((item) => [item.type, item.action, item.id, item.companies.map((company) => company.id).sort(), item.contents ?? null]),
  };
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex').slice(0, 32);
}

/**
 * The interfaces of `appId` whose restriction names one of `companyIds`, and their other applications.
 */
async function restrictedEnds(mg: EntityManager, tenantId: string, appId: string, companyIds: string[]): Promise<{ interfaces: string[]; others: string[] }> {
  if (companyIds.length === 0) return { interfaces: [], others: [] };
  const rows: Array<{ id: string; other: string | null }> = await mg.query(
    `SELECT DISTINCT i.id::text AS id,
            (CASE WHEN i.source_application_id = $2 THEN i.target_application_id ELSE i.source_application_id END)::text AS other
       FROM interfaces i
      WHERE i.tenant_id = $1 AND (i.source_application_id = $2 OR i.target_application_id = $2)
        AND EXISTS (SELECT 1 FROM interface_companies r WHERE r.tenant_id = i.tenant_id AND r.interface_id = i.id AND r.company_id = ANY($3::uuid[]))`,
    [tenantId, appId, companyIds],
  );
  return {
    interfaces: Array.from(new Set(rows.map((row) => row.id))),
    others: Array.from(new Set(rows.map((row) => row.other).filter((id): id is string => !!id && id !== appId))),
  };
}

/**
 * The lock of an application whose companies `companyIds` a gesture may remove, before anything is
 * read under it: the application and the other applications of the interfaces whose restriction
 * names one of them, `FOR UPDATE` in one id order, the order of a restriction's writer
 * (`lockInterfaceApplications`, which takes them `FOR KEY SHARE`). Two removals that share an
 * interface, or a removal and a restriction's write, then wait for each other instead of each
 * holding one end. Returns the applications locked, or null when the application is gone.
 */
export async function lockApplicationForRemoval(mg: EntityManager, tenantId: string, appId: string, companyIds: string[]): Promise<Set<string> | null> {
  const { others } = await restrictedEnds(mg, tenantId, appId, companyIds);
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

/**
 * Locks what the thread of removing `companyIds` from `appId` reads, before it is computed: the
 * application and the other applications of the interfaces whose restriction names one of them,
 * those not in `held` yet, `FOR UPDATE` in id order (read again until none is missing: a restriction
 * written before the lock was taken may add one), then those interfaces. `held`: the applications the
 * writer locked already (`lockApplicationForRemoval`); empty when the caller holds the application in
 * a weaker mode (the import), which this lock then makes `FOR UPDATE`, in the same order.
 */
export async function lockCompanyRemoval(mg: EntityManager, tenantId: string, appId: string, companyIds: string[], held: ReadonlySet<string>): Promise<void> {
  const locked = new Set(held);
  for (;;) {
    const ends = await restrictedEnds(mg, tenantId, appId, companyIds);
    const missing = [appId, ...ends.others].filter((id) => !locked.has(id));
    if (missing.length === 0) {
      if (ends.interfaces.length > 0) {
        await mg.query(`SELECT id FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [tenantId, ends.interfaces]);
      }
      return;
    }
    await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`, [tenantId, missing]);
    for (const id of missing) locked.add(id);
  }
}

/**
 * Until the guided removal takes the deployments with it: a company that a deployment of the
 * application names cannot leave the application (409 `APPLICATION_COMPANY_NAMED_BY_DEPLOYMENTS`,
 * the company and the deployments, by environment and name), instead of the database's refusal
 * (the key of `app_instance_companies` to `application_companies`). Unticking "the whole group"
 * removes companies too, and meets the same refusal.
 */
export async function assertCompaniesNotNamedByDeployments(mg: EntityManager, tenantId: string, appId: string, companyIds: string[]): Promise<void> {
  if (companyIds.length === 0) return;
  const rows: Array<{ company: string; id: string; environment: string; name: string | null }> = await mg.query(
    `SELECT c.name AS company, i.id::text AS id, i.environment, i.name
       FROM app_instance_companies l
       JOIN app_instances i ON i.tenant_id = l.tenant_id AND i.id = l.app_instance_id
       JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
      WHERE l.tenant_id = $1 AND l.application_id = $2 AND l.company_id = ANY($3::uuid[])
      ORDER BY lower(c.name), c.id, i.environment, lower(COALESCE(i.name, '')), i.id`,
    [tenantId, appId, companyIds],
  );
  if (rows.length === 0) return;
  const company = rows[0].company;
  const deployments = rows.filter((row) => row.company === company);
  const named = deployments.map((row) => (row.name ? `${row.environment} · ${row.name}` : row.environment)).join(', ');
  throw new ConflictException({
    code: 'APPLICATION_COMPANY_NAMED_BY_DEPLOYMENTS',
    message: `The company "${company}" is named by deployments of this application (${named}). Change or delete those deployments first.`,
    params: { name: company, deployments: named },
    deployments: deployments.map(({ id, environment, name }) => ({ id, environment, name })),
  });
}

/** The answer of a removal refused, with its thread (`removal`). */
export function removalConflict(code: 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS' | 'APPLICATION_COMPANY_REMOVAL_CHANGED', removal: CompanyRemoval): ConflictException {
  const name = removal.items.flatMap((item) => item.companies)[0]?.name ?? removal.companies[0]?.name ?? '';
  const message = code === 'APPLICATION_COMPANY_REMOVAL_CHANGED'
    ? 'What removing the company takes with it changed since the preview. Check it again.'
    : `Removing the company "${name}" changes interfaces of the application. Remove it from the application's page, which shows what goes with it.`;
  return new ConflictException({ code, message, params: { name }, removal });
}

export function removalForbidden(removal: CompanyRemoval): ForbiddenException {
  // `codedForbidden`'s body, with the thread.
  return new ForbiddenException({
    statusCode: HttpStatus.FORBIDDEN,
    error: 'Forbidden',
    code: 'APPLICATION_COMPANY_REMOVAL_FORBIDDEN',
    message: 'Removing this company deletes interfaces, which needs the administrator level on applications.',
    params: { resource: 'applications', level: 'admin' },
    removal,
  });
}

/**
 * Runs the thread: each interface loses its companies (one audit row of its restriction) or is
 * deleted by the delete of an interface (`deleteInterface`, with its bindings), every change with the
 * gesture's audit source.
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
  for (const item of removal.items) {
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
    await deps.audit.log({
      table: 'interface_companies',
      recordId: item.id,
      action: 'update',
      before: [...before].sort(),
      after: before.filter((id) => !gone.has(id)).sort(),
      userId: deps.userId,
      source: deps.source.source,
      sourceRef: deps.source.sourceRef ?? null,
    }, { manager: mg });
  }
}
