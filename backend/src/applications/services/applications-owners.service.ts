import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Application } from '../application.entity';
import { ApplicationOwner } from '../application-owner.entity';
import { ApplicationCompany } from '../application-company.entity';
import { ApplicationDepartment } from '../application-department.entity';
import { ApplicationSupportContact } from '../application-support-contact.entity';
import { ExternalContact } from '../../contacts/external-contact.entity';
import { AuditService } from '../../audit/audit.service';
import { ApplicationsBaseService, ServiceOpts } from './applications-base.service';
import { applicationBadRequest, lockApplicationRow } from '../application-rules';
import { activeSql } from '../../common/record-usages';

/** The body of `PUT /applications/:id/companies-and-departments`. */
export type ApplicationAudienceInput = { all_companies?: unknown; company_ids?: unknown; department_ids?: unknown };

/** A chosen department with its company. */
export type ApplicationDepartmentRow = ApplicationDepartment & { company_id: string };

/** The audience of an application: the whole group flag, the companies and the departments chosen. */
export type ApplicationAudience = { all_companies: boolean; companies: ApplicationCompany[]; departments: ApplicationDepartmentRow[] };

export type AudienceIds = { companyIds: string[]; departmentIds: string[] };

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
  // `application_companies` holds every company chosen, `application_departments` the departments
  // chosen. A company without a chosen department counts whole, one with chosen departments counts by
  // them (`derived-users.ts`), and the company of each chosen department is among the companies. Used
  // by the whole group (`applications.all_companies`), the application holds one row per company of
  // the tenant, kept here and by the trigger on `companies` (migration 1856550000000). Every writer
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
   * stronger lock is taken, a page holding it FOR KEY SHARE would wait in a cycle.
   */
  async replaceCompaniesAndDepartments(
    appId: string,
    body: ApplicationAudienceInput,
    userId?: string | null,
    opts?: ServiceOpts & { addMissingCompanies?: boolean; held?: AudienceIds; lockedByCaller?: boolean },
  ): Promise<ApplicationAudience> {
    const mg = this.getManager(opts);
    const next = audienceOf(body);
    const app = await this.lockApplication(appId, mg, opts?.lockedByCaller === true);
    await this.writeAudience(app, next, userId ?? null, mg, { addMissingCompanies: opts?.addMissingCompanies === true, held: opts?.held, audit: opts?.audit });
    return readApplicationAudience(mg, app.tenant_id, app.id);
  }

  /**
   * The former companies route (`POST :id/companies/bulk-replace`), kept for a page still open on
   * the former screen: the departments of a company removed go with it, those of the companies kept
   * stay, and a company left out turns the whole group off.
   */
  async bulkReplaceCompanies(appId: string, companyIds: string[], userId?: string | null, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const app = await this.lockApplication(appId, mg);
    const next = idList(companyIds, 'company_ids');
    const kept = new Set(next);
    const stored = await storedAudience(mg, app);
    await this.writeAudience(app, {
      allCompanies: app.all_companies && stored.companyIds.every((id) => kept.has(id)),
      companyIds: next,
      departmentIds: stored.departments.filter((row) => kept.has(row.company_id)).map((row) => row.department_id),
    }, userId ?? null, mg, { audit: opts?.audit });
    return this.listCompanies(app.id, { manager: mg });
  }

  /**
   * The former departments route (`POST :id/departments/bulk-replace`), kept for a page still open on
   * the former screen: the companies stay, and the company of each department chosen joins them.
   */
  async bulkReplaceDepartments(appId: string, departmentIds: string[], userId?: string | null, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const app = await this.lockApplication(appId, mg);
    const next = idList(departmentIds, 'department_ids');
    const stored = await storedAudience(mg, app);
    await this.writeAudience(app, { allCompanies: app.all_companies, companyIds: stored.companyIds, departmentIds: next }, userId ?? null, mg, {
      addMissingCompanies: true,
      audit: opts?.audit,
    });
    return this.listDepartments(app.id, { manager: mg });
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
    await this.planAudience(app ?? ({ id: null, tenant_id: opts.tenantId, all_companies: false } as unknown as Application), next, mg, {});
  }

  /** The application, locked `FOR UPDATE` (`lockApplicationRow`, as its owners) and read again under the lock. */
  private async lockApplication(appId: string, mg: EntityManager, lockedByCaller = false): Promise<Application> {
    const resolvedAppId = await this.resolveApplicationIdentifier(appId, mg);
    const found = await mg.getRepository(Application).findOne({ where: { id: resolvedAppId } });
    if (!found || (!lockedByCaller && !(await lockApplicationRow(mg, found.tenant_id, resolvedAppId)))) throw new NotFoundException('Application not found');
    const app = await mg.getRepository(Application).findOne({ where: { id: resolvedAppId, tenant_id: found.tenant_id } as any });
    if (!app) throw new NotFoundException('Application not found');
    return app;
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
    opts: { addMissingCompanies?: boolean; held?: AudienceIds; audit?: ServiceOpts['audit'] },
  ): Promise<void> {
    const tenantId = app.tenant_id;
    const { stored, storedDepartmentIds, companyIds, removedCompanies, removedDepartments } = await this.planAudience(app, next, mg, opts);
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
    const storedCompanySet = new Set(stored.companyIds);
    const addedCompanies = companyIds.filter((id) => !storedCompanySet.has(id));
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

    const source = opts.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef } : {};
    if (app.all_companies !== next.allCompanies) {
      await mg.query(`UPDATE applications SET all_companies = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, app.id, next.allCompanies]);
      const before = { ...app };
      app.all_companies = next.allCompanies;
      await this.audit.log({ table: 'applications', recordId: app.id, action: 'update', before, after: { ...app }, userId, ...source }, { manager: mg });
    }
    const sets: Array<[string, string[], string[]]> = [
      ['application_companies', stored.companyIds, companyIds],
      ['application_departments', storedDepartmentIds, next.departmentIds],
    ];
    for (const [table, beforeIds, afterIds] of sets) {
      const before = [...beforeIds].sort();
      const after = unique(afterIds).sort();
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      await this.audit.log({ table, recordId: app.id, action: 'update', before, after, userId, ...source }, { manager: mg });
    }
  }

  /**
   * The checks of a new audience against the stored one, and what changes: every refusal of the
   * audience is here, with the check before a removal (`beforeAudienceRemoval`). A new application
   * (`app.id` null) has nothing stored.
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
    if (removedCompanies.length > 0 || removedDepartments.length > 0) {
      await this.beforeAudienceRemoval(app, { companyIds: removedCompanies, departmentIds: removedDepartments }, mg);
    }
    return { stored, storedDepartmentIds, companyIds, removedCompanies, removedDepartments };
  }

  /**
   * Called before any company or department leaves the application, under its lock: the place of
   * the check a later pass adds before a company is removed (guided removal). Nothing yet.
   */
  private async beforeAudienceRemoval(_app: Application, _removed: AudienceIds, _mg: EntityManager): Promise<void> {
    return;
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
