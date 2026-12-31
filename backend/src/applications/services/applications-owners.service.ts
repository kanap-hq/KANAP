import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Application } from '../application.entity';
import { ApplicationOwner } from '../application-owner.entity';
import { ApplicationCompany } from '../application-company.entity';
import { ApplicationDepartment } from '../application-department.entity';
import { ApplicationSupportContact } from '../application-support-contact.entity';
import { ExternalContact } from '../../contacts/external-contact.entity';
import { AuditService, AuditSourceOptions } from '../../audit/audit.service';
import { InterfacesService } from '../../interfaces/services/interfaces.service';
import { TechnologyCpeEvents } from '../../technologies/technology-cpe-events';
import {
  assertRemovalRuns,
  COMPANY_REMOVAL_SOURCE,
  lockApplicationForRemoval,
  lockCompanyRemoval,
  planCompanyRemoval,
  removalConflict,
  runCompanyRemoval,
  type CompanyRemoval,
} from '../application-company-removal';
import { ApplicationsBaseService, ServiceOpts } from './applications-base.service';
import { applicationBadRequest, applicationCompanyRequired, lockApplicationRow, lockTenantCompanies } from '../application-rules';
import { activeSql } from '../../common/record-usages';

/**
 * The body of `PUT /applications/:id/companies-and-departments` (and of its preview).
 * `removal_fingerprint`: the fingerprint of the thread the preview showed (`application-company-removal.ts`).
 */
export type ApplicationAudienceInput = { all_companies?: unknown; company_ids?: unknown; department_ids?: unknown; removal_fingerprint?: unknown };

/** A chosen department with its company. */
export type ApplicationDepartmentRow = ApplicationDepartment & { company_id: string };

/** The audience of an application: the whole group flag, the companies and the departments chosen. */
export type ApplicationAudience = { all_companies: boolean; companies: ApplicationCompany[]; departments: ApplicationDepartmentRow[] };

export type AudienceIds = { companyIds: string[]; departmentIds: string[] };

/** An audience a new application starts from, as the writer takes it (`audienceToCopy`). */
export type CopiedAudience = { body: { all_companies: boolean; company_ids: string[]; department_ids: string[] }; held: AudienceIds };

function unique(ids: string[]): string[] {
  return Array.from(new Set(ids));
}

/** The ids of a body list, each once, lower case; anything but a list of ids is refused (400). */
function idList(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  const invalid = () => applicationBadRequest('APPLICATION_AUDIENCE_INVALID', `${field} must be a list of ids.`, { field });
  if (!Array.isArray(value)) throw invalid();
  const ids = value.map((id) => String(id ?? '').trim().toLowerCase()).filter(Boolean);
  if (ids.some((id) => !isUuid(id))) throw invalid();
  return unique(ids);
}

type AudienceInput = { allCompanies: boolean; companyIds: string[]; departmentIds: string[] };

/** The fingerprint of the removal's preview a body carries, or null. */
/** The companies an audience plan adds to those stored. */
function addedOf(planned: { stored: { companyIds: string[] }; companyIds: string[] }): string[] {
  const stored = new Set(planned.stored.companyIds);
  return unique(planned.companyIds).filter((id) => !stored.has(id));
}

function fingerprintOf(body: ApplicationAudienceInput): string | null {
  const value = body?.removal_fingerprint;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** A body of the route as the writer reads it: refused (400) when it is not a flag and two lists of ids. */
function audienceOf(body: ApplicationAudienceInput): AudienceInput {
  if (body?.all_companies !== undefined && body?.all_companies !== null && typeof body.all_companies !== 'boolean') {
    throw applicationBadRequest('APPLICATION_AUDIENCE_INVALID', 'all_companies must be true or false.', { field: 'all_companies' });
  }
  return {
    allCompanies: body?.all_companies === true,
    companyIds: idList(body?.company_ids, 'company_ids'),
    departmentIds: idList(body?.department_ids, 'department_ids'),
  };
}

/** The departments an application chose, each with its company, in the order they were chosen. */
export async function readApplicationDepartments(mg: EntityManager, tenantId: string, appId: string): Promise<ApplicationDepartmentRow[]> {
  return mg.query(
    `SELECT l.id, l.tenant_id, l.application_id, l.department_id, l.created_at, d.company_id
       FROM application_departments l
       JOIN departments d ON d.tenant_id = l.tenant_id AND d.id = l.department_id
      WHERE l.tenant_id = $1 AND l.application_id = $2
      ORDER BY l.created_at, l.id`,
    [tenantId, appId],
  );
}

/** The audience as the application's page reads it and the route answers it. */
export async function readApplicationAudience(mg: EntityManager, tenantId: string, appId: string): Promise<ApplicationAudience> {
  const [row] = await mg.query(`SELECT all_companies FROM applications WHERE tenant_id = $1 AND id = $2`, [tenantId, appId]);
  const companies = await mg.getRepository(ApplicationCompany).find({
    where: { application_id: appId, tenant_id: tenantId } as any,
    order: { created_at: 'ASC', id: 'ASC' } as any,
  });
  return { all_companies: row?.all_companies === true, companies, departments: await readApplicationDepartments(mg, tenantId, appId) };
}

/** The stored company ids and chosen departments (with their company), as text ids. */
async function storedAudience(mg: EntityManager, app: Pick<Application, 'id' | 'tenant_id'>) {
  const companies: Array<{ id: string }> = await mg.query(
    `SELECT company_id::text AS id FROM application_companies WHERE tenant_id = $1 AND application_id = $2`,
    [app.tenant_id, app.id],
  );
  const departments: Array<{ department_id: string; company_id: string }> = await mg.query(
    `SELECT l.department_id::text AS department_id, d.company_id::text AS company_id
       FROM application_departments l
       JOIN departments d ON d.tenant_id = l.tenant_id AND d.id = l.department_id
      WHERE l.tenant_id = $1 AND l.application_id = $2`,
    [app.tenant_id, app.id],
  );
  return { companyIds: companies.map((row) => row.id), departments };
}

/**
 * Service for managing application owners, companies, departments, and support contacts.
 */
@Injectable()
export class ApplicationsOwnersService extends ApplicationsBaseService {
  constructor(
    @InjectRepository(Application) appRepo: Repository<Application>,
    private readonly audit: AuditService,
    // The delete of an interface, run by a guided removal (`application-company-removal.ts`).
    @Optional() private readonly interfaces?: InterfacesService,
    @Optional() private readonly cpeEvents?: TechnologyCpeEvents,
  ) {
    super(appRepo);
  }

  // Owners
  async listOwners(appId: string, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const app = await this.ensureApp(appId, mg, opts?.accessScope);
    return this.listOwnersInternal(app.id, app.tenant_id, mg);
  }

  async bulkReplaceOwners(appId: string, owners: Array<{ user_id: string; owner_type: 'business' | 'it' }>, userId?: string | null, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const resolvedAppId = await this.resolveApplicationIdentifier(appId, mg);
    const app = await mg.getRepository(Application).findOne({ where: { id: resolvedAppId } });
    if (!app) throw new NotFoundException('Application not found');
    // The application, then its owners (`lockApplicationRow`): read and replaced under its lock.
    if (!(await lockApplicationRow(mg, app.tenant_id, resolvedAppId))) throw new NotFoundException('Application not found');
    const repo = mg.getRepository(ApplicationOwner);
    const existing = await repo.find({ where: { application_id: resolvedAppId } as any });
    const beforeState = existing.map((o) => `${o.owner_type}:${o.user_id}`).sort();
    if (existing.length) await repo.delete({ id: In(existing.map((x) => x.id)) as any });
    let afterRows: ApplicationOwner[] = [];
    if (owners && owners.length) {
      const uniqueOwners: Array<{ user_id: string; owner_type: 'business' | 'it' }> = [];
      const seen = new Set<string>();
      for (const owner of owners) {
        const userId = String(owner?.user_id || '').trim();
        const ownerType = owner?.owner_type;
        if (!userId || (ownerType !== 'business' && ownerType !== 'it')) continue;
        const key = `${ownerType}:${userId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        uniqueOwners.push({ user_id: userId, owner_type: ownerType });
      }
      if (uniqueOwners.length) {
        const userIds = Array.from(new Set(uniqueOwners.map((o) => o.user_id)));
        const found = await mg.query(
          `SELECT id FROM users WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
          [app.tenant_id, userIds],
        );
        if (found.length !== userIds.length) throw new BadRequestException('One or more owners not found');
      }
      const rows = uniqueOwners.map((o) => repo.create({ tenant_id: app.tenant_id, application_id: resolvedAppId, user_id: o.user_id, owner_type: o.owner_type }));
      afterRows = await repo.save(rows);
    }
    const afterState = afterRows.map((o) => `${o.owner_type}:${o.user_id}`).sort();
    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.audit.log(
        {
          table: 'application_owners',
          recordId: resolvedAppId,
          action: 'update',
          before: beforeState,
          after: afterState,
          userId: userId ?? null,
          ...(opts?.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef } : {}),
        },
        { manager: mg },
      );
    }
    return this.listOwnersInternal(resolvedAppId, app.tenant_id, mg);
  }

  private async listOwnersInternal(appId: string, tenantId: string, mg: EntityManager) {
    const rows = await mg.query(
      `SELECT o.id,
              o.tenant_id,
              o.application_id,
              o.user_id,
              o.owner_type,
              o.created_at,
              u.email,
              u.first_name,
              u.last_name,
              NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS full_name
       FROM application_owners o
       LEFT JOIN users u ON u.id = o.user_id AND u.tenant_id = o.tenant_id
       WHERE o.application_id = $1 AND o.tenant_id = $2
       ORDER BY o.owner_type ASC, full_name ASC NULLS LAST, u.email ASC NULLS LAST, o.created_at ASC`,
      [appId, tenantId],
    );
    return (rows as Array<ApplicationOwner & { email?: string | null; first_name?: string | null; last_name?: string | null; full_name?: string | null }>).map((row) => ({
      ...row,
      full_name: row.full_name || row.email || row.user_id,
    }));
  }

  // Companies and departments (Audience)
  //
  // An application is used by the whole group (the default of a new one) or by one company at least:
  // there is no third state, and a set left without a company is refused (`planAudience`).
  // `application_companies` holds every company chosen, `application_departments` the departments
  // chosen. A company without a chosen department counts whole, one with chosen departments counts by
  // them (`derived-users.ts`), and the company of each chosen department is among the companies. Used
  // by the whole group (`applications.all_companies`), the application holds one row per company of
  // the tenant, kept here and by the triggers on `companies` and `applications` (migration
  // 1856750000000): a creation only sets the flag. Every writer
  // goes through `writeAudience`: the route `PUT :id/companies-and-departments`, the two former
  // routes, the copy, the new version and Kad.

  async listCompanies(appId: string, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const app = await this.ensureApp(appId, mg, opts?.accessScope);
    return mg.getRepository(ApplicationCompany).find({ where: { application_id: app.id, tenant_id: app.tenant_id } as any });
  }

  /** The departments chosen, each with its company. */
  async listDepartments(appId: string, opts?: ServiceOpts): Promise<ApplicationDepartmentRow[]> {
    const mg = this.getManager(opts);
    const app = await this.ensureApp(appId, mg, opts?.accessScope);
    return readApplicationDepartments(mg, app.tenant_id, app.id);
  }

  /**
   * Replaces the whole audience (`PUT :id/companies-and-departments`): the whole group flag, the
   * companies and the departments, written by difference. A department of a company not chosen is
   * refused, unless `addMissingCompanies` (the former departments route, the new version, Kad) adds
   * its company. `held`: ids accepted although disabled, as if already chosen (a copy carries its
   * source's). `lockedByCaller`: the caller holds the application FOR NO KEY UPDATE already (the
   * import's load, `ApplicationsCsvService`), which every other writer's FOR UPDATE waits for: no
   * stronger lock is taken here, a page holding it FOR KEY SHARE would wait in a cycle; a row that
   * removes a company takes it with the thread's locks (`lockCompanyRemoval`).
   *
   * A company removed whose removal takes something with it (the thread of
   * `application-company-removal.ts`) is refused (409 `APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS`, with
   * the thread) unless `body.removal_fingerprint` is the fingerprint of its preview: the thread then
   * runs whole, under the locks, in this transaction.
   */
  async replaceCompaniesAndDepartments(
    appId: string,
    body: ApplicationAudienceInput,
    userId?: string | null,
    opts?: ServiceOpts & { addMissingCompanies?: boolean; held?: AudienceIds; lockedByCaller?: boolean },
  ): Promise<ApplicationAudience> {
    const mg = this.getManager(opts);
    const next = audienceOf(body);
    const chosen = new Set(next.companyIds);
    const { app, locked } = await this.lockApplication(appId, mg, {
      lockedByCaller: opts?.lockedByCaller === true,
      // The whole group keeps every company; a department added only adds its company.
      removing: (stored) => (next.allCompanies ? [] : stored.filter((id) => !chosen.has(id))),
    });
    await this.writeAudience(app, next, userId ?? null, mg, {
      addMissingCompanies: opts?.addMissingCompanies === true,
      held: opts?.held,
      audit: opts?.audit,
      removalFingerprint: fingerprintOf(body),
      locked,
    });
    return readApplicationAudience(mg, app.tenant_id, app.id);
  }

  /**
   * The preview of `PUT :id/companies-and-departments` for the same body: the thread of the companies
   * it removes, its fingerprint and its blockers, measured on `userId`'s rights. Nothing is written;
   * the checks of the body refuse as the write does.
   */
  async previewCompaniesAndDepartments(appId: string, body: ApplicationAudienceInput, userId?: string | null, opts?: ServiceOpts): Promise<{ removal: CompanyRemoval }> {
    const mg = this.getManager(opts);
    const next = audienceOf(body);
    const resolvedAppId = await this.resolveApplicationIdentifier(appId, mg);
    const app = await mg.getRepository(Application).findOne({ where: { id: resolvedAppId } });
    if (!app) throw new NotFoundException('Application not found');
    const planned = await this.planAudience(app, next, mg, {});
    return { removal: await planCompanyRemoval(mg, app.tenant_id, app.id, planned.removedCompanies, userId ?? null, addedOf(planned)) };
  }

  /**
   * The thread of removing `companyIds` from the application while the same card adds `addedIds`, as
   * Kad's card shows it (`userId`: the person).
   */
  async previewCompanyRemoval(appId: string, companyIds: string[], addedIds: string[], userId: string | null, opts: ServiceOpts & { tenantId: string }): Promise<CompanyRemoval> {
    return planCompanyRemoval(this.getManager(opts), opts.tenantId, appId, companyIds, userId, addedIds);
  }

  /**
   * The former companies route (`POST :id/companies/bulk-replace`), kept for a page still open on
   * the former screen: the departments of a company removed go with it, those of the companies kept
   * stay, and a company left out turns the whole group off.
   */
  async bulkReplaceCompanies(appId: string, companyIds: string[], userId?: string | null, opts?: ServiceOpts & { removalFingerprint?: string | null }) {
    const mg = this.getManager(opts);
    const next = idList(companyIds, 'company_ids');
    const kept = new Set(next);
    const { app, locked } = await this.lockApplication(appId, mg, { removing: (stored) => stored.filter((id) => !kept.has(id)) });
    const stored = await storedAudience(mg, app);
    await this.writeAudience(app, {
      allCompanies: app.all_companies && stored.companyIds.every((id) => kept.has(id)),
      companyIds: next,
      departmentIds: stored.departments.filter((row) => kept.has(row.company_id)).map((row) => row.department_id),
    }, userId ?? null, mg, { audit: opts?.audit, removalFingerprint: opts?.removalFingerprint ?? null, locked });
    return this.listCompanies(app.id, { manager: mg });
  }

  /**
   * The former departments route (`POST :id/departments/bulk-replace`), kept for a page still open on
   * the former screen: the companies stay, and the company of each department chosen joins them.
   */
  async bulkReplaceDepartments(appId: string, departmentIds: string[], userId?: string | null, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const { app, locked } = await this.lockApplication(appId, mg);
    const next = idList(departmentIds, 'department_ids');
    const stored = await storedAudience(mg, app);
    await this.writeAudience(app, { allCompanies: app.all_companies, companyIds: stored.companyIds, departmentIds: next }, userId ?? null, mg, {
      addMissingCompanies: true,
      audit: opts?.audit,
      locked,
    });
    return this.listDepartments(app.id, { manager: mg });
  }

  /**
   * The audience a copy or a new version of `source` starts from: the source's companies (with the
   * whole group) and departments, as asked. Departments copied without their companies bring them, the
   * source's disabled ones are carried as already chosen (`held`), and nothing copied is the whole group,
   * as any new application. The caller creates the application with `body.all_companies`, then writes
   * the audience (`writeCopiedAudience`).
   */
  async audienceToCopy(source: Pick<Application, 'id' | 'tenant_id'>, copy: { companies: boolean; departments: boolean }, mg: EntityManager): Promise<CopiedAudience> {
    const stored = await readApplicationAudience(mg, source.tenant_id, source.id);
    const held = { companyIds: stored.companies.map((row) => String(row.company_id)), departmentIds: stored.departments.map((row) => String(row.department_id)) };
    const companyIds = copy.companies ? held.companyIds : [];
    const departmentIds = copy.departments ? held.departmentIds : [];
    const wholeGroup = (copy.companies && stored.all_companies) || (companyIds.length === 0 && departmentIds.length === 0);
    return { body: { all_companies: wholeGroup, company_ids: companyIds, department_ids: departmentIds }, held };
  }

  async writeCopiedAudience(targetId: string, audience: CopiedAudience, userId: string | null, mg: EntityManager): Promise<void> {
    await this.replaceCompaniesAndDepartments(targetId, audience.body, userId, { manager: mg, addMissingCompanies: true, held: audience.held });
  }

  /**
   * The checks of a replacement of the whole audience (`replaceCompaniesAndDepartments`), without
   * writing: the same refusals, coded alike, for the application `appId` as it stands, or for a new
   * one (null: nothing stored, nothing removed). The import runs it on each row at the check and at
   * the load, before it writes anything (`ApplicationsCsvService`); the load then writes through
   * `replaceCompaniesAndDepartments`.
   */
  async checkCompaniesAndDepartments(appId: string | null, body: ApplicationAudienceInput, opts: ServiceOpts & { tenantId: string }): Promise<void> {
    const mg = this.getManager(opts);
    const next = audienceOf(body);
    const app = appId
      ? await mg.getRepository(Application).findOne({ where: { id: appId, tenant_id: opts.tenantId } as any })
      : null;
    if (appId && !app) throw new NotFoundException('Application not found');
    const planned = await this.planAudience(app ?? ({ id: null, tenant_id: opts.tenantId } as unknown as Application), next, mg, {});
    // A removal that takes something with it is never run from here (the import): refused for the row.
    // Read without a lock: the load computes it again under its locks (`beforeAudienceRemoval`).
    if (app && planned.removedCompanies.length > 0) {
      const removal = await planCompanyRemoval(mg, app.tenant_id, app.id, planned.removedCompanies, null, addedOf(planned));
      if (removal.items.length > 0) throw removalConflict('APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS', removal);
    }
  }

  /**
   * The tenant's row (`lockTenantCompanies`), then the application, locked `FOR UPDATE` and read again
   * under the lock, with the applications locked
   * (`locked`). `removing` gives, from the companies stored (read before the lock), those the gesture
   * may remove: when there are some, the other applications of the interfaces whose restriction names
   * one of them are locked with it, in one id order (`lockApplicationForRemoval`); else the application
   * alone (`lockApplicationRow`, as its owners). `lockedByCaller`: the caller holds it already (the
   * import's load), nothing is locked here.
   */
  private async lockApplication(
    appId: string,
    mg: EntityManager,
    opts: { lockedByCaller?: boolean; removing?: (storedCompanyIds: string[]) => string[] } = {},
  ): Promise<{ app: Application; locked: ReadonlySet<string> }> {
    const resolvedAppId = await this.resolveApplicationIdentifier(appId, mg);
    const found = await mg.getRepository(Application).findOne({ where: { id: resolvedAppId } });
    if (!found) throw new NotFoundException('Application not found');
    await lockTenantCompanies(mg, found.tenant_id);
    let locked: ReadonlySet<string> | null = new Set();
    if (!opts.lockedByCaller) {
      const removing = opts.removing ? opts.removing((await storedAudience(mg, found)).companyIds) : [];
      locked = removing.length > 0
        ? await lockApplicationForRemoval(mg, found.tenant_id, resolvedAppId, removing)
        : (await lockApplicationRow(mg, found.tenant_id, resolvedAppId)) ? new Set([resolvedAppId]) : null;
    }
    if (!locked) throw new NotFoundException('Application not found');
    const app = await mg.getRepository(Application).findOne({ where: { id: resolvedAppId, tenant_id: found.tenant_id } as any });
    if (!app) throw new NotFoundException('Application not found');
    return { app, locked };
  }

  /**
   * The single writer of the audience, under the application's lock: checks, then the rows removed
   * and added (the rows kept keep their id and date), the whole group flag, and one audit row per set
   * that changed, in the form the History reads (the sorted ids).
   */
  private async writeAudience(
    app: Application,
    next: AudienceInput,
    userId: string | null,
    mg: EntityManager,
    opts: {
      addMissingCompanies?: boolean;
      held?: AudienceIds;
      audit?: ServiceOpts['audit'];
      removalFingerprint?: string | null;
      locked: ReadonlySet<string>;
    },
  ): Promise<void> {
    const tenantId = app.tenant_id;
    const planned = await this.planAudience(app, next, mg, opts);
    const { stored, storedDepartmentIds, companyIds, removedCompanies, removedDepartments } = planned;
    const addedCompanies = addedOf(planned);
    // The thread of the companies removed runs first, measured with those added, and gives the gesture its audit source.
    const audit = await this.beforeAudienceRemoval(app, removedCompanies, addedCompanies, mg, {
      userId, fingerprint: opts.removalFingerprint ?? null, audit: opts.audit, locked: opts.locked,
    });
    if (removedDepartments.length > 0) {
      await mg.query(
        `DELETE FROM application_departments WHERE tenant_id = $1 AND application_id = $2 AND department_id = ANY($3::uuid[])`,
        [tenantId, app.id, removedDepartments],
      );
    }
    if (removedCompanies.length > 0) {
      await mg.query(
        `DELETE FROM application_companies WHERE tenant_id = $1 AND application_id = $2 AND company_id = ANY($3::uuid[])`,
        [tenantId, app.id, removedCompanies],
      );
    }
    if (addedCompanies.length > 0) {
      // A company created meanwhile may already be there (the whole group's trigger).
      await mg.query(
        `INSERT INTO application_companies (tenant_id, application_id, company_id)
         SELECT $1, $2, unnest($3::uuid[]) ON CONFLICT DO NOTHING`,
        [tenantId, app.id, addedCompanies],
      );
    }
    const storedDepartmentSet = new Set(storedDepartmentIds);
    const addedDepartments = next.departmentIds.filter((id) => !storedDepartmentSet.has(id));
    if (addedDepartments.length > 0) {
      await mg.query(
        `INSERT INTO application_departments (tenant_id, application_id, department_id)
         SELECT $1, $2, unnest($3::uuid[]) ON CONFLICT DO NOTHING`,
        [tenantId, app.id, addedDepartments],
      );
    }

    const source = audit ? { source: audit.source, sourceRef: audit.sourceRef } : {};
    if (app.all_companies !== next.allCompanies) {
      await mg.query(`UPDATE applications SET all_companies = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, app.id, next.allCompanies]);
      const before = { ...app };
      app.all_companies = next.allCompanies;
      await this.audit.log({ table: 'applications', recordId: app.id, action: 'update', before, after: { ...app }, userId, ...source }, { manager: mg });
    }
    // Each table named beside its action, as the audit log's inventory reads the tables written.
    const sets = [
      { table: 'application_companies', action: 'update' as const, beforeIds: stored.companyIds, afterIds: companyIds },
      { table: 'application_departments', action: 'update' as const, beforeIds: storedDepartmentIds, afterIds: next.departmentIds },
    ];
    for (const { table, action, beforeIds, afterIds } of sets) {
      const before = [...beforeIds].sort();
      const after = unique(afterIds).sort();
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      await this.audit.log({ table, recordId: app.id, action, before, after, userId, ...source }, { manager: mg });
    }
  }

  /**
   * The checks of a new audience against the stored one, and what changes: every refusal of the
   * audience is here; the thread of a removal is the writer's (`beforeAudienceRemoval`). A new
   * application (`app.id` null) has nothing stored.
   */
  private async planAudience(
    app: Application,
    next: AudienceInput,
    mg: EntityManager,
    opts: { addMissingCompanies?: boolean; held?: AudienceIds },
  ) {
    const tenantId = app.tenant_id;
    const stored = app.id ? await storedAudience(mg, app) : { companyIds: [] as string[], departments: [] as Array<{ department_id: string; company_id: string }> };

    const storedDepartmentIds = stored.departments.map((row) => row.department_id);
    const heldCompanies = new Set([...stored.companyIds, ...(opts.held?.companyIds ?? [])]);
    const heldDepartments = new Set([...storedDepartmentIds, ...(opts.held?.departmentIds ?? [])]);

    const departments: Array<{ id: string; name: string; company_id: string; active: boolean }> = next.departmentIds.length === 0 ? [] : await mg.query(
      `SELECT d.id::text AS id, d.name, d.company_id::text AS company_id, ${activeSql('d')} AS active
         FROM departments d WHERE d.tenant_id = $1 AND d.id = ANY($2::uuid[])`,
      [tenantId, next.departmentIds],
    );
    if (departments.length !== next.departmentIds.length) throw applicationBadRequest('APPLICATION_DEPARTMENT_NOT_FOUND', 'One or more departments not found');
    const inactiveDepartment = departments.find((row) => !row.active && !heldDepartments.has(row.id));
    if (inactiveDepartment) {
      throw applicationBadRequest('APPLICATION_DEPARTMENT_INACTIVE', `The department "${inactiveDepartment.name}" is disabled. Choose an active department.`, { name: inactiveDepartment.name });
    }

    let companyIds = opts.addMissingCompanies ? unique([...next.companyIds, ...departments.map((row) => row.company_id)]) : next.companyIds;
    if (next.allCompanies) {
      companyIds = (await mg.query(`SELECT id::text AS id FROM companies WHERE tenant_id = $1`, [tenantId])).map((row: { id: string }) => row.id);
    } else if (companyIds.length > 0) {
      const companies: Array<{ id: string; name: string; active: boolean }> = await mg.query(
        `SELECT c.id::text AS id, c.name, ${activeSql('c')} AS active FROM companies c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])`,
        [tenantId, companyIds],
      );
      if (companies.length !== companyIds.length) throw applicationBadRequest('APPLICATION_COMPANY_NOT_FOUND', 'One or more companies not found');
      const inactiveCompany = companies.find((row) => !row.active && !heldCompanies.has(row.id));
      if (inactiveCompany) {
        throw applicationBadRequest('APPLICATION_COMPANY_INACTIVE', `The company "${inactiveCompany.name}" is disabled. Choose an active company.`, { name: inactiveCompany.name });
      }
    }
    if (!next.allCompanies && companyIds.length === 0) {
      throw applicationCompanyRequired();
    }
    const chosen = new Set(companyIds);
    const outside = departments.find((row) => !chosen.has(row.company_id));
    if (outside) {
      throw applicationBadRequest(
        'APPLICATION_DEPARTMENT_OUTSIDE_COMPANIES',
        `The department "${outside.name}" belongs to a company that is not chosen. Choose its company too.`,
        { name: outside.name },
      );
    }

    const nextDepartments = new Set(next.departmentIds);
    const removedCompanies = stored.companyIds.filter((id) => !chosen.has(id));
    const removedDepartments = storedDepartmentIds.filter((id) => !nextDepartments.has(id));
    return { stored, storedDepartmentIds, companyIds, removedCompanies, removedDepartments };
  }

  /**
   * Before companies leave the application, under its lock: their thread
   * (`application-company-removal.ts`: its interfaces, its deployments, the bindings they would break).
   * What the thread reads is locked first (`lockCompanyRemoval`, `locked`: the applications the writer
   * holds already), then it is computed once. Empty, nothing happens. Without a fingerprint (the former
   * route, the change in bulk, the import, a body without it) the removal is refused (409
   * `APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS`, with the thread). Another fingerprint is a 409
   * `APPLICATION_COMPANY_REMOVAL_CHANGED` with the new thread, a thread beyond the person's rights a 403
   * `APPLICATION_COMPANY_REMOVAL_FORBIDDEN`, a deployment left as another a 409
   * `APPLICATION_COMPANY_REMOVAL_BLOCKED`; else it runs, every
   * change under one audit source, the caller's (Kad's card) or the gesture's own
   * (`company_removal`, a fresh reference). Returns the audit source of the rest of the write.
   */
  private async beforeAudienceRemoval(
    app: Application,
    removedCompanies: string[],
    addedCompanies: string[],
    mg: EntityManager,
    guided: { userId: string | null; fingerprint: string | null; audit?: AuditSourceOptions; locked: ReadonlySet<string> },
  ): Promise<AuditSourceOptions | undefined> {
    if (removedCompanies.length === 0) return guided.audit;
    const parents = await lockCompanyRemoval(mg, app.tenant_id, app.id, guided.locked, guided.fingerprint);
    const removal = await planCompanyRemoval(mg, app.tenant_id, app.id, removedCompanies, guided.userId, addedCompanies);
    if (removal.items.length === 0 && !guided.fingerprint) return guided.audit;
    assertRemovalRuns(removal, guided.fingerprint, 'APPLICATION');
    const audit = guided.audit?.source ? guided.audit : { source: COMPANY_REMOVAL_SOURCE, sourceRef: randomUUID() };
    await runCompanyRemoval(mg, app.tenant_id, removal, {
      audit: this.audit,
      userId: guided.userId,
      source: audit,
      cpeEvents: this.cpeEvents,
      deleteInterfaces: async (ids) => {
        if (!this.interfaces) throw new Error('The delete of interfaces is not available.');
        await this.interfaces.deleteForCompanyRemoval(mg, ids, guided.userId, audit, parents);
      },
    });
    await parents.cleanup(guided.userId, COMPANY_REMOVAL_SOURCE, audit);
    return audit;
  }

  // Support contacts
  async listSupportContacts(appId: string, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const app = await this.ensureApp(appId, mg, opts?.accessScope);
    const rows = await mg.query(
      `SELECT sc.id, sc.contact_id, sc.role, c.first_name, c.last_name, c.email, c.phone, c.mobile
       FROM application_support_contacts sc
       JOIN contacts c ON c.id = sc.contact_id
       WHERE sc.application_id = $1
       ORDER BY sc.created_at ASC, sc.id ASC`,
      [app.id],
    );
    return rows.map((r: any) => ({
      id: r.id,
      contact_id: r.contact_id,
      role: r.role,
      contact: {
        id: r.contact_id,
        first_name: r.first_name,
        last_name: r.last_name,
        email: r.email,
        phone: r.phone,
        mobile: r.mobile,
      },
    }));
  }

  async bulkReplaceSupportContacts(appId: string, contacts: Array<{ contact_id: string; role?: string | null }>, userId?: string | null, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const resolvedAppId = await this.resolveApplicationIdentifier(appId, mg);
    const app = await mg.getRepository(Application).findOne({ where: { id: resolvedAppId } });
    if (!app) throw new NotFoundException('Application not found');

    const repo = mg.getRepository(ApplicationSupportContact);
    const filtered = (contacts || [])
      .map((c) => ({ contact_id: String(c.contact_id || '').trim(), role: (c.role ?? '').toString().trim() || null }))
      .filter((c) => !!c.contact_id);

    if (filtered.length) {
      const uniqueIds = Array.from(new Set(filtered.map((c) => c.contact_id)));
      const found = await mg.getRepository(ExternalContact).find({ where: { id: In(uniqueIds) } as any });
      if (found.length !== uniqueIds.length) throw new BadRequestException('One or more contacts not found');
      const invalid = found.find((c) => (c as any).tenant_id !== app.tenant_id);
      if (invalid) throw new BadRequestException('Contact does not belong to tenant');
    }

    const existing = await repo.find({ where: { application_id: resolvedAppId } as any });
    const beforeState = existing.map((c) => `${c.contact_id}:${c.role ?? ''}`).sort();
    if (existing.length) await repo.delete({ id: In(existing.map((x) => x.id)) as any });
    let afterRows: ApplicationSupportContact[] = [];
    if (filtered.length) {
      const rows = filtered.map((c) => repo.create({ tenant_id: app.tenant_id, application_id: resolvedAppId, contact_id: c.contact_id, role: c.role ?? null }));
      afterRows = await repo.save(rows);
    }
    const afterState = afterRows.map((c) => `${c.contact_id}:${c.role ?? ''}`).sort();
    if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
      await this.audit.log(
        {
          table: 'application_support_contacts',
          recordId: resolvedAppId,
          action: 'update',
          before: beforeState,
          after: afterState,
          userId: userId ?? null,
        },
        { manager: mg },
      );
    }
    return this.listSupportContacts(resolvedAppId, { manager: mg });
  }
}
