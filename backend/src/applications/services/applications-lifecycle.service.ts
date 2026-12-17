import { randomUUID } from 'node:crypto';
import { markLinkedEnds } from '../../common/relations/linked-ends';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Features } from '../../config/features';
import { copyVersionSharing, lockVersionSharing, versionNames, type CopiedUsage } from './application-version-sharing';
import { copyClassification } from './application-classification';
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { applicationConflict, assertApplicationDates, assertApplicationNameFree, lockApplicationNames, normalizeApplicationName } from '../application-rules';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager, In } from 'typeorm';
import { Application } from '../application.entity';
import { ApplicationOwner } from '../application-owner.entity';
import { ApplicationsOwnersService, readApplicationAudience } from './applications-owners.service';
import { ApplicationDataResidency } from '../application-data-residency.entity';
import { ApplicationLink } from '../application-link.entity';
import { ApplicationSupportContact } from '../application-support-contact.entity';
import { ApplicationSpendItemLink } from '../application-spend-item.entity';
import { SpendItem } from '../../spend/spend-item.entity';
import { ApplicationContractLink } from '../application-contract.entity';
import { AppInstance } from '../../app-instances/app-instance.entity';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceOwner } from '../../interfaces/interface-owner.entity';
import { InterfaceCompany } from '../../interfaces/interface-company.entity';
import { InterfaceKeyIdentifier } from '../../interfaces/interface-key-identifier.entity';
import { InterfaceLink } from '../../interfaces/interface-link.entity';
import { InterfaceDataResidency } from '../../interfaces/interface-data-residency.entity';
import { effectiveCompanyIdsSql, lockInterfaceWriteScope, restrictionKeptFor } from '../../interfaces/interface-companies';
import { insertCopiedFlows, readCopyFlows, type CopyFlow } from '../../interfaces/interface-copy-for-company';
import { readEffectiveBindings, readEffectiveLegs } from '../../interfaces/interface-usage-read';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { AuditService } from '../../audit/audit.service';
import { ApplicationsBaseService, ServiceOpts } from './applications-base.service';
import { InterfaceMappingsService } from '../../interfaces/services';
import { applicationParticipantCondition, resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { businessContributorNoAccess } from '../../auth/module-right-required';
import { IntegratedDocumentsService } from '../../knowledge/integrated-documents.service';
import { applicationDescriptions } from '../application-description';

/**
 * Service for managing application lifecycle transitions and version management.
 */
@Injectable()
export class ApplicationsLifecycleService extends ApplicationsBaseService {
  constructor(
    @InjectRepository(Application) appRepo: Repository<Application>,
    private readonly audit: AuditService,
    private readonly interfaceMappings: InterfaceMappingsService,
    private readonly itOpsSettings: ItOpsSettingsService,
    @Optional() private readonly integratedDocuments?: IntegratedDocumentsService,
  ) {
    super(appRepo);
    this.owners = new ApplicationsOwnersService(appRepo, audit);
  }

  /** The single writer of the companies and departments, for the copy of a new version. */
  private readonly owners: ApplicationsOwnersService;

  /**
   * Create a new version of an application with lineage tracking.
   */
  async createVersion(sourceId: string, body: Parameters<ApplicationsLifecycleService['createVersionLocked']>[1], userId: string | null, opts?: ServiceOpts): Promise<Application> {
    return this.getManager(opts).transaction((manager) => this.createVersionLocked(sourceId, body, userId, { ...opts, manager }));
  }

  private async createVersionLocked(
    sourceId: string,
    body: {
      name: string;
      version?: string;
      go_live_date?: string;
      end_of_support_date?: string;
      copyOwners?: boolean;
      copyCompanies?: boolean;
      copyDepartments?: boolean;
      copyDataResidency?: boolean;
      copyLinks?: boolean;
      copySupportContacts?: boolean;
      copySpendItems?: boolean;
      copyCapexItems?: boolean;
      copyContracts?: boolean;
      copyInstances?: boolean;
      copyBindings?: boolean;
      interfaceIds?: string[];
    },
    userId: string | null,
    opts?: ServiceOpts
  ): Promise<Application> {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(Application);

    const tenantId = await this.getCurrentTenantId(mg);
    // A caller cannot submit interface ids that the migration wizard may not show them.
    if (body.interfaceIds?.length) {
      const scope = opts?.accessScope ?? (userId && await resolveBusinessContributorScopeForUser(
        { manager: mg, tenantId, userId }, 'applications', 'reader',
      ));
      if (scope) throw businessContributorNoAccess('interfaces', 'Business Contributor cannot access interfaces');
    }
    const catalog = await this.itOpsSettings.lockClassificationCatalog(tenantId, mg);
    const source = await repo.findOne({ where: { tenant_id: tenantId, id: sourceId } });
    if (!source) throw new NotFoundException('Application not found');
    const name = normalizeApplicationName(body.name);
    await lockApplicationNames(mg, source.tenant_id);
    const copyShared = Features.INTERFACE_TARGET_MODEL;
    if (body.interfaceIds?.length) {
      // Protect the selected routes and the deployments they actually reference before
      // taking the predecessor key and before copying any of those deployments.
      await lockInterfaceWriteScope(mg, tenantId, body.interfaceIds, { copy: true, applicationIds: [source.id], copyShared });
      if (copyShared) await lockVersionSharing(mg, tenantId, body.interfaceIds, source.id);
    }
    await assertApplicationNameFree(mg, source.tenant_id, name);
    assertApplicationDates({ go_live_date: body.go_live_date, end_of_support_date: body.end_of_support_date });

    const nowYear = new Date().getFullYear();
    const newApp = repo.create({
      tenant_id: source.tenant_id,
      name,
      supplier_id: source.supplier_id,
      category: source.category,
      // The source's description as its page shows it (its document is copied below).
      description: (await applicationDescriptions(mg, source.tenant_id, [source])).get(source.id) ?? null,
      editor: source.editor,
      lifecycle: 'proposed',
      environment: source.environment,
      ...copyClassification(source, catalog),
      data_class: source.data_class,
      hosting_model: source.hosting_model,
      external_facing: source.external_facing,
      is_suite: source.is_suite,
      etl_enabled: source.etl_enabled,
      contains_pii: source.contains_pii,
      sso_enabled: source.sso_enabled,
      mfa_supported: source.mfa_supported,
      licensing: source.licensing,
      notes: source.notes,
      support_notes: source.support_notes,
      access_methods: source.access_methods,
      users_mode: source.users_mode,
      users_year: nowYear,
      users_override: source.users_override,
      version: body.version ?? null,
      go_live_date: body.go_live_date ? new Date(body.go_live_date) : null,
      end_of_support_date: body.end_of_support_date ? new Date(body.end_of_support_date) : null,
      predecessor_id: sourceId,
      status: 'enabled',
      disabled_at: null,
    });

    const saved = await repo.save(newApp as any) as Application;
    // The reference (`APP-n`) is given by the database: the page names the new version with it.
    const [{ sequential_id }] = await mg.query(`SELECT sequential_id FROM applications WHERE id = $1 AND tenant_id = $2`, [saved.id, saved.tenant_id]);
    saved.sequential_id = sequential_id;

    const copyOpts = {
      copyOwners: body.copyOwners !== false,
      copyCompanies: body.copyCompanies !== false,
      copyDepartments: body.copyDepartments !== false,
      copyDataResidency: body.copyDataResidency !== false,
      copyLinks: body.copyLinks !== false,
      copySupportContacts: body.copySupportContacts !== false,
      copySpendItems: body.copySpendItems !== false,
      copyCapexItems: body.copyCapexItems !== false,
      copyContracts: body.copyContracts !== false,
      copyInstances: body.copyInstances === true,
      copyBindings: body.copyBindings === true,
    };

    // What a version always carries: the description (the source's integrated document, its
    // images included) and the business processes. The owners come first: they own the new document.
    if (copyOpts.copyOwners) await this.copyOwnersInternal(sourceId, saved.id, mg);
    await this.copyBusinessProcessesInternal(sourceId, saved.id, source.tenant_id, mg);
    await this.copyOverviewInternal(sourceId, saved, userId, mg);
    await this.copyAudienceInternal(source, saved.id, { companies: copyOpts.copyCompanies, departments: copyOpts.copyDepartments }, userId, mg);
    if (copyOpts.copyDataResidency) await this.copyDataResidencyInternal(sourceId, saved.id, mg);
    if (copyOpts.copyLinks) await this.copyLinksInternal(sourceId, saved.id, mg);
    if (copyOpts.copySupportContacts) await this.copySupportContactsInternal(sourceId, saved.id, mg);
    const copiedLines = [
      ...(copyOpts.copySpendItems ? await this.copySpendItemsInternal(sourceId, saved.id, mg) : []),
      ...(copyOpts.copyCapexItems ? await this.copyCapexItemsInternal(sourceId, saved.id, mg) : []),
    ];
    // Each budget line the new version is linked to reads it in its History too
    // (`common/relations/linked-ends.ts`).
    if (copiedLines.length > 0) {
      await markLinkedEnds({
        manager: mg, audit: this.audit, table: 'application_spend_items', end: 'budget_line', from: saved.id,
        tenantId: source.tenant_id, written: { added: copiedLines, removed: [] }, userId,
      });
    }
    if (copyOpts.copyContracts) await this.copyContractsInternal(sourceId, saved.id, mg);

    let instanceMapping = new Map<string, string>();
    if (copyOpts.copyInstances) {
      instanceMapping = await this.copyInstancesInternal(sourceId, saved.id, source.tenant_id, copyOpts.copyCompanies, mg);
    }

    if (body.interfaceIds?.length) {
      await this.migrateInterfacesInternal(
        tenantId,
        source.id,
        saved.id,
        saved.name,
        body.interfaceIds,
        mg,
        instanceMapping,
        copyOpts.copyBindings && copyOpts.copyInstances,
        copyShared,
        userId,
      );
    }

    await this.audit.log({
      table: 'applications',
      recordId: saved.id,
      action: 'create',
      before: null,
      after: saved,
      userId,
    }, { manager: mg });

    return saved;
  }

  /**
   * Get all successors of an application.
   */
  async getSuccessors(id: string, opts?: ServiceOpts): Promise<Application[]> {
    const mg = this.getManager(opts);
    const qb = mg.getRepository(Application)
      .createQueryBuilder('a')
      .where('a.predecessor_id = :id', { id })
      .orderBy('a.created_at', 'ASC');
    if (opts?.accessScope) {
      qb.andWhere(applicationParticipantCondition('a', ':accessScopeUserId'), {
        accessScopeUserId: opts.accessScope.userId,
      });
    }
    return qb.getMany();
  }

  /**
   * Get full version lineage for an application.
   */
  async getVersionLineage(id: string, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(Application);
    const resolvedId = await this.resolveApplicationIdentifier(id, mg);
    await this.assertVisible(resolvedId, opts?.accessScope, mg);

    const current = await repo.findOne({ where: { id: resolvedId } });
    if (!current) throw new NotFoundException('Application not found');

    const predecessors: Application[] = [];
    let walkId = current.predecessor_id;
    while (walkId) {
      const pred = await repo.findOne({ where: { id: walkId } });
      if (!pred) break;
      try {
        await this.assertVisible(pred.id, opts?.accessScope, mg);
      } catch {
        break;
      }
      predecessors.unshift(pred);
      walkId = pred.predecessor_id;
      if (predecessors.length > 50) break;
    }

    const successors = await this.getSuccessors(resolvedId, { manager: mg, accessScope: opts?.accessScope });

    return { predecessors, current, successors };
  }

  /**
   * Get interfaces for migration wizard.
   */
  async getInterfacesForMigration(id: string, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const tenantId = await this.resolveTenantId(mg);
    const resolvedId = await this.resolveApplicationIdentifier(id, mg);
    await this.assertVisible(resolvedId, opts?.accessScope, mg);
    if (opts?.accessScope) return [];

    const app = await mg.getRepository(Application).findOne({ where: { id: resolvedId, tenant_id: tenantId } });
    if (!app) throw new NotFoundException('Application not found');
    // An interface can declare its relay even when the application is not marked ETL.
    const includeMiddleware = Features.INTERFACE_TARGET_MODEL || !!app.etl_enabled;

    const directInterfaces = await mg.query(`
      SELECT i.id, i.name, i.interface_reference, i.interface_id, i.lifecycle,
             sa.name as source_app_name, ta.name as target_app_name,
             CASE
               WHEN i.source_application_id = $2 AND i.target_application_id = $2 THEN 'both'
               WHEN i.source_application_id = $2 THEN 'source'
               WHEN i.target_application_id = $2 THEN 'target'
             END as app_role
      FROM interfaces i
      LEFT JOIN applications sa ON sa.tenant_id = i.tenant_id AND sa.id = i.source_application_id
      LEFT JOIN applications ta ON ta.tenant_id = i.tenant_id AND ta.id = i.target_application_id
      WHERE i.tenant_id = $1
        AND (i.source_application_id = $2 OR i.target_application_id = $2)
      ORDER BY i.name
    `, [tenantId, resolvedId]);

    if (!includeMiddleware) {
      return directInterfaces;
    }

    const middlewareInterfaces = await mg.query(`
      SELECT DISTINCT i.id, i.name, i.interface_reference, i.interface_id, i.lifecycle,
             sa.name as source_app_name, ta.name as target_app_name,
             'via_middleware' as app_role
      FROM interfaces i
      LEFT JOIN applications sa ON sa.tenant_id = i.tenant_id AND sa.id = i.source_application_id
      LEFT JOIN applications ta ON ta.tenant_id = i.tenant_id AND ta.id = i.target_application_id
      WHERE i.tenant_id = $1
        AND i.source_application_id != $2
        AND i.target_application_id != $2
        AND (
          EXISTS (
            SELECT 1 FROM interface_middleware_applications mw
            WHERE mw.interface_id = i.id
              AND mw.tenant_id = $1
              AND mw.application_id = $2
          )
          OR EXISTS (
            SELECT 1 FROM interface_bindings ib
            LEFT JOIN interface_shared_configs sc ON sc.tenant_id = ib.tenant_id AND sc.id = ib.shared_config_id
            WHERE ib.interface_id = i.id
              AND ib.tenant_id = $1
              AND (ib.integration_tool_application_id = $2 OR ($3::boolean AND sc.integration_tool_application_id = $2))
          )
        )
      ORDER BY i.name
    `, [tenantId, resolvedId, Features.INTERFACE_TARGET_MODEL]);

    const directIds = new Set(directInterfaces.map((i: any) => i.id));
    const combined = [
      ...directInterfaces,
      ...middlewareInterfaces.filter((i: any) => !directIds.has(i.id)),
    ];

    const rolePriority: Record<string, number> = { source: 0, target: 1, both: 2, via_middleware: 3 };
    combined.sort((a, b) => {
      const priorityDiff = (rolePriority[a.app_role] ?? 99) - (rolePriority[b.app_role] ?? 99);
      if (priorityDiff !== 0) return priorityDiff;
      return (a.name || '').localeCompare(b.name || '');
    });

    return combined;
  }

  // Copy helper methods
  private async copyOwnersInternal(sourceId: string, targetId: string, mg: EntityManager) {
    const items = await mg.getRepository(ApplicationOwner).find({ where: { application_id: sourceId } as any });
    if (items.length) {
      await mg.getRepository(ApplicationOwner).save(items.map(o => ({ ...o, id: undefined, application_id: targetId })));
    }
  }

  private async copyBusinessProcessesInternal(sourceId: string, targetId: string, tenantId: string, mg: EntityManager) {
    await mg.query(
      `INSERT INTO application_business_processes (tenant_id, application_id, business_process_id)
       SELECT tenant_id, $3, business_process_id
       FROM application_business_processes
       WHERE tenant_id = $1 AND application_id = $2
       ON CONFLICT DO NOTHING`,
      [tenantId, sourceId, targetId],
    );
  }

  /** The source's integrated description, copied into the new application's own document (none, nothing to copy). */
  private async copyOverviewInternal(sourceId: string, target: Application, userId: string | null, mg: EntityManager) {
    if (!this.integratedDocuments) return;
    await this.integratedDocuments.copyApplicationOverview(
      sourceId,
      { id: target.id, tenant_id: target.tenant_id, item_number: null, name: target.name, reference_label: String(target.sequential_id || '').trim() || target.id },
      userId,
      { manager: mg },
    );
  }

  /**
   * The source's companies (with the whole group) and departments, as asked, through the single
   * writer of the audience: departments copied without their companies bring their companies, and
   * the source's disabled companies and departments are carried as already chosen.
   */
  private async copyAudienceInternal(
    source: Application,
    targetId: string,
    copy: { companies: boolean; departments: boolean },
    userId: string | null,
    mg: EntityManager,
  ) {
    if (!copy.companies && !copy.departments) return;
    const stored = await readApplicationAudience(mg, source.tenant_id, source.id);
    const companyIds = stored.companies.map((row) => String(row.company_id));
    const departmentIds = stored.departments.map((row) => String(row.department_id));
    await this.owners.replaceCompaniesAndDepartments(
      targetId,
      {
        all_companies: copy.companies && stored.all_companies,
        company_ids: copy.companies ? companyIds : [],
        department_ids: copy.departments ? departmentIds : [],
      },
      userId,
      { manager: mg, addMissingCompanies: true, held: { companyIds, departmentIds } },
    );
  }

  private async copyDataResidencyInternal(sourceId: string, targetId: string, mg: EntityManager) {
    const items = await mg.getRepository(ApplicationDataResidency).find({ where: { application_id: sourceId } as any });
    if (items.length) {
      await mg.getRepository(ApplicationDataResidency).save(items.map(r => ({ ...r, id: undefined, application_id: targetId })));
    }
  }

  private async copyLinksInternal(sourceId: string, targetId: string, mg: EntityManager) {
    const items = await mg.getRepository(ApplicationLink).find({ where: { application_id: sourceId } as any });
    if (items.length) {
      await mg.getRepository(ApplicationLink).save(items.map(l => ({ ...l, id: undefined, application_id: targetId })));
    }
  }

  private async copySupportContactsInternal(sourceId: string, targetId: string, mg: EntityManager) {
    const items = await mg.getRepository(ApplicationSupportContact).find({ where: { application_id: sourceId } as any });
    if (items.length) {
      await mg.getRepository(ApplicationSupportContact).save(items.map(c => ({ ...c, id: undefined, application_id: targetId })));
    }
  }

  /** The source's links to OPEX lines (`spend/budget-nature.ts`); the CAPEX links are copied below. */
  private async copySpendItemsInternal(sourceId: string, targetId: string, mg: EntityManager): Promise<string[]> {
    const items = await mg.getRepository(ApplicationSpendItemLink).createQueryBuilder('l')
      .innerJoin(SpendItem, 'i', `i.id = l.spend_item_id AND i.tenant_id = l.tenant_id AND i.nature = 'opex'`)
      .where('l.application_id = :sourceId', { sourceId })
      .getMany();
    if (items.length) {
      await mg.getRepository(ApplicationSpendItemLink).save(items.map(s => ({ ...s, id: undefined, application_id: targetId })));
    }
    return items.map((item) => String(item.spend_item_id));
  }

  /** The source's links to CAPEX lines (the same table as the OPEX ones since lot Z1, told apart by the line's nature). */
  private async copyCapexItemsInternal(sourceId: string, targetId: string, mg: EntityManager): Promise<string[]> {
    const items = await mg.getRepository(ApplicationSpendItemLink).createQueryBuilder('l')
      .innerJoin(SpendItem, 'i', `i.id = l.spend_item_id AND i.tenant_id = l.tenant_id AND i.nature = 'capex'`)
      .where('l.application_id = :sourceId', { sourceId })
      .getMany();
    if (items.length) {
      await mg.getRepository(ApplicationSpendItemLink).save(items.map(c => ({ ...c, id: undefined, application_id: targetId })));
    }
    return items.map((item) => String(item.spend_item_id));
  }

  private async copyContractsInternal(sourceId: string, targetId: string, mg: EntityManager) {
    const items = await mg.getRepository(ApplicationContractLink).find({ where: { application_id: sourceId } as any });
    if (items.length) {
      await mg.getRepository(ApplicationContractLink).save(items.map(c => ({ ...c, id: undefined, application_id: targetId })));
    }
  }

  /**
   * The source's deployments, with their names. With the application's companies copied, each keeps
   * its companies; without them, each is shared. Two shared copies of one environment and name would
   * be the same deployment: refused (409 `deployment_copy_needs_companies`), the companies are to be
   * copied too.
   */
  private async copyInstancesInternal(sourceId: string, targetId: string, tenantId: string, withCompanies: boolean, mg: EntityManager): Promise<Map<string, string>> {
    const instanceMapping = new Map<string, string>();
    const repo = mg.getRepository(AppInstance);
    const items = await repo.find({ where: { tenant_id: tenantId, application_id: sourceId } as any, order: { created_at: 'ASC', id: 'ASC' } as any });
    if (items.length === 0) return instanceMapping;
    const links: Array<{ instance_id: string; company_id: string }> = withCompanies
      ? await mg.query(
        `SELECT app_instance_id::text AS instance_id, company_id::text AS company_id
           FROM app_instance_companies WHERE tenant_id = $1 AND application_id = $2`,
        [tenantId, sourceId],
      )
      : [];
    if (!withCompanies) {
      const seen = new Set<string>();
      for (const item of items) {
        const key = `${item.environment}\u0000${(item.name ?? '').trim().toLowerCase()}`;
        if (seen.has(key)) {
          throw applicationConflict(
            'deployment_copy_needs_companies',
            `The deployments of environment "${item.environment}" serve different companies: copy the companies of the application with them.`,
            { environment: item.environment },
          );
        }
        seen.add(key);
      }
    }
    for (const item of items) {
      const saved = await repo.save(repo.create({ ...item, id: undefined, application_id: targetId }) as any) as AppInstance;
      instanceMapping.set(item.id, saved.id);
      const companyIds = links.filter((link) => link.instance_id === item.id).map((link) => link.company_id);
      if (companyIds.length > 0) {
        await mg.query(
          `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id)
           SELECT $1, $2, $3, unnest($4::uuid[])`,
          [tenantId, targetId, saved.id, companyIds],
        );
      }
    }
    return instanceMapping;
  }

  private async migrateInterfacesInternal(
    tenantId: string,
    sourceAppId: string,
    targetAppId: string,
    targetAppName: string,
    interfaceIds: string[],
    mg: EntityManager,
    instanceMapping: Map<string, string> = new Map(),
    copyBindings: boolean = false,
    copyShared: boolean = false,
    userId: string | null = null,
  ) {
    const repo = mg.getRepository(InterfaceEntity);
    const legRepo = mg.getRepository(InterfaceLeg);
    const bindingRepo = mg.getRepository(InterfaceBinding);
    const middlewareRepo = mg.getRepository(InterfaceMiddlewareApplication);
    const ownerRepo = mg.getRepository(InterfaceOwner);
    const companyRepo = mg.getRepository(InterfaceCompany);
    const keyIdRepo = mg.getRepository(InterfaceKeyIdentifier);
    const linkRepo = mg.getRepository(InterfaceLink);
    const dataResRepo = mg.getRepository(InterfaceDataResidency);

    const copiedInterfaces: InterfaceEntity[] = [];
    const copiedBindings: CopiedUsage[] = [];
    // One copied flow per flow of each copy, keyed by the copy: an interface named twice gets two copies.
    const copiedFlows = new Map<string, CopyFlow>();
    // Read once for all the interfaces: their effective legs and, with the bindings, their usages and flows.
    const ids = [...new Set(interfaceIds.map((id) => String(id).toLowerCase()))];
    const byInterface = <T extends { interface_id: string }>(rows: T[]) => {
      const out = new Map<string, T[]>();
      for (const row of rows) {
        const list = out.get(row.interface_id);
        if (list) list.push(row); else out.set(row.interface_id, [row]);
      }
      return out;
    };
    const names = copyShared ? await versionNames(mg, tenantId, targetAppName) : null;
    const originals = new Map((await repo.find({ where: { tenant_id: tenantId, id: In(ids) } })).map((row) => [row.id, row]));
    const children = { where: { tenant_id: tenantId, interface_id: In(ids) } };
    const middlewares = byInterface(await middlewareRepo.find(children));
    const owners = byInterface(await ownerRepo.find(children));
    const keyIds = byInterface(await keyIdRepo.find(children));
    const links = byInterface(await linkRepo.find(children));
    const residencies = byInterface(await dataResRepo.find(children));
    const legs = await readEffectiveLegs(mg, tenantId, ids);
    const legsOf = byInterface(legs);
    const usagesOf = byInterface(copyBindings ? await readEffectiveBindings(mg, tenantId, ids) : []);
    const sourceFlows = copyBindings ? await readCopyFlows(mg, tenantId, ids) : [];
    const flowById = new Map(sourceFlows.map((flow) => [flow.id, flow]));

    // A tool that is neither an endpoint nor a declared relay only follows its copied
    // bindings. Their two business applications do not change, so the computed companies
    // stay the same. An explicit restriction instead keeps the companies of the copy below.
    const toolOnly = new Set(copyShared ? [...originals.values()].filter((row) =>
      row.source_application_id !== sourceAppId && row.target_application_id !== sourceAppId
      && !middlewares.get(row.id)?.some((mw) => mw.application_id === sourceAppId)).map((row) => row.id) : []);
    const restricted = [...new Set(sourceFlows.filter((flow) => toolOnly.has(flow.interface_id) && flow.company_ids.length)
      .map((flow) => flow.interface_id))];
    const scopes: { id: string; company_ids: string[] }[] = restricted.length ? await mg.query(
      `SELECT i.id, ${effectiveCompanyIdsSql('i')} AS company_ids FROM interfaces i
        WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, restricted],
    ) : [];
    const scope = new Map(scopes.map((row) => [row.id, row.company_ids]));

    for (const ifaceId of interfaceIds) {
      const original = originals.get(String(ifaceId).toLowerCase());
      if (!original) continue;

      const isSource = original.source_application_id === sourceAppId;
      const isTarget = original.target_application_id === sourceAppId;
      const isViaMiddleware = !isSource && !isTarget;
      const copyApps = [isSource ? targetAppId : original.source_application_id, isTarget ? targetAppId : original.target_application_id];
      // Rule I2: the copy keeps the companies of the restriction that belong to its applications. A
      // restriction left with none would widen the copy to its computed companies: not copied.
      const restriction = await restrictionKeptFor(mg, original.tenant_id, ifaceId, copyApps);
      if (restriction.total > 0 && restriction.kept.length === 0) continue;
      if (toolOnly.has(original.id)) {
        const kept = new Set(restriction.total ? restriction.kept : scope.get(original.id));
        const retained = usagesOf.get(original.id)?.some((usage) => {
          if (!usage.leg_type || usage.integration_tool_application_id !== sourceAppId) return false;
          const companies = flowById.get(usage.interface_instance_id)?.company_ids;
          return !companies?.length || companies.some((id) => kept.has(id));
        });
        if (!retained) continue;
      }

      let nameSuffix: string;
      if (isViaMiddleware) {
        nameSuffix = `(via ${targetAppName})`;
      } else {
        nameSuffix = '(new version)';
      }

      const code = original.interface_id ? `${original.interface_id} ${nameSuffix}` : null;
      const name = `${original.name} ${nameSuffix}`;
      const copy = repo.create({
        ...original,
        id: undefined,
        // The trigger assigns a new `INT-n`. Keeping the source's would collide with the unique index.
        interface_reference: undefined,
        // A missing business id stays empty. Interpolating it would store "null (new version)".
        interface_id: names && code ? names.code(code.trim()) : code,
        name: names ? names.name(name.trim()) : name,
        source_application_id: isSource ? targetAppId : original.source_application_id,
        target_application_id: isTarget ? targetAppId : original.target_application_id,
        lifecycle: 'proposed',
        created_at: undefined,
        updated_at: undefined,
      });

      const savedCopy = await repo.save(copy as any);
      if (!savedCopy.interface_reference) {
        const [row] = await mg.query(
          `SELECT interface_reference FROM interfaces WHERE id = $1 AND tenant_id = $2`,
          [savedCopy.id, savedCopy.tenant_id],
        );
        if (row?.interface_reference) savedCopy.interface_reference = row.interface_reference;
      }

      if (copyShared) copiedInterfaces.push(savedCopy);

      // Start with effective values. Only surviving usages can give a copied leg a new definition.
      const legMapping = new Map<string, string>();
      const originalLegs = legsOf.get(original.id) ?? [];
      if (originalLegs.length > 0) {
        for (const leg of originalLegs) {
          const oldLegId = leg.id;
          const newLeg = legRepo.create({
            tenant_id: leg.tenant_id,
            interface_id: savedCopy.id,
            leg_type: leg.leg_type,
            from_role: leg.from_role,
            to_role: leg.to_role,
            trigger_type: leg.trigger_type,
            integration_pattern: leg.integration_pattern,
            data_format: leg.data_format,
            job_name: leg.job_name,
            order_index: leg.order_index,
          });
          const savedLeg = await legRepo.save(newLeg as any);
          legMapping.set(oldLegId, savedLeg.id);
        }
      }

      const originalMiddlewareApps = middlewares.get(original.id) ?? [];
      if (originalMiddlewareApps.length > 0) {
        const copiedMiddlewareApps = originalMiddlewareApps.map(mw => middlewareRepo.create({
          tenant_id: mw.tenant_id,
          interface_id: savedCopy.id,
          application_id: mw.application_id === sourceAppId ? targetAppId : mw.application_id,
        }));
        await middlewareRepo.save(copiedMiddlewareApps);
      }

      const originalOwners = owners.get(original.id) ?? [];
      if (originalOwners.length > 0) {
        const copiedOwners = originalOwners.map(o => ownerRepo.create({
          tenant_id: o.tenant_id,
          interface_id: savedCopy.id,
          user_id: o.user_id,
          owner_type: o.owner_type,
        }));
        await ownerRepo.save(copiedOwners);
      }

      if (restriction.kept.length > 0) {
        await companyRepo.save(restriction.kept.map((companyId) => companyRepo.create({
          tenant_id: original.tenant_id,
          interface_id: savedCopy.id,
          company_id: companyId,
        })));
      }

      const originalKeyIds = keyIds.get(original.id) ?? [];
      if (originalKeyIds.length > 0) {
        const copiedKeyIds = originalKeyIds.map(k => keyIdRepo.create({
          tenant_id: k.tenant_id,
          interface_id: savedCopy.id,
          source_identifier: k.source_identifier,
          destination_identifier: k.destination_identifier,
          identifier_notes: k.identifier_notes,
        }));
        await keyIdRepo.save(copiedKeyIds);
      }

      const originalLinks = links.get(original.id) ?? [];
      if (originalLinks.length > 0) {
        const copiedLinks = originalLinks.map(l => linkRepo.create({
          tenant_id: l.tenant_id,
          interface_id: savedCopy.id,
          kind: l.kind,
          description: l.description,
          url: l.url,
        }));
        await linkRepo.save(copiedLinks);
      }

      const originalDataRes = residencies.get(original.id) ?? [];
      if (originalDataRes.length > 0) {
        const copiedDataRes = originalDataRes.map(r => dataResRepo.create({
          tenant_id: r.tenant_id,
          interface_id: savedCopy.id,
          country_iso: r.country_iso,
        }));
        await dataResRepo.save(copiedDataRes);
      }

      await this.interfaceMappings.cloneInterfaceMappings(
        ifaceId,
        savedCopy.id,
        savedCopy.tenant_id,
        null,
        {
          manager: mg,
          audit: false,
          legMapping,
        },
      );

      if (copyBindings && legMapping.size > 0) {
        const originalBindings = usagesOf.get(original.id) ?? [];

        for (const binding of originalBindings) {
          const newLegId = legMapping.get(binding.interface_leg_id);
          if (!newLegId) continue;

          // A business version takes the cells on its end. A middleware version keeps
          // the whole path. On either route a versioned deployment must have a copy.
          const sourceChanges = binding.source_application_id === sourceAppId;
          const targetChanges = binding.target_application_id === sourceAppId;
          if (copyShared && (!binding.source_application_id || !binding.target_application_id
            || (isSource && binding.from_role === 'source' && !sourceChanges)
            || (isTarget && binding.to_role === 'target' && !targetChanges))) {
            throw applicationConflict('retry', 'A deployment no longer matches the interface. Reload the page.');
          }
          if (!isViaMiddleware && !(isSource && sourceChanges) && !(isTarget && targetChanges)) continue;
          const newSourceInstanceId = sourceChanges ? instanceMapping.get(binding.source_instance_id) : binding.source_instance_id;
          const newTargetInstanceId = targetChanges ? instanceMapping.get(binding.target_instance_id) : binding.target_instance_id;
          if (!newSourceInstanceId || !newTargetInstanceId) {
            throw applicationConflict('retry', 'A deployment of the versioned application changed. Reload the page.');
          }

          // One copied flow per flow of the source, in its attachment: two flows never merge.
          const origin = flowById.get(binding.interface_instance_id);
          const key = `${savedCopy.id}:${origin ? origin.id : `environment:${binding.environment}`}`;
          let flow = copiedFlows.get(key);
          if (!flow) {
            flow = {
              id: randomUUID(), interface_id: savedCopy.id, environment: binding.environment,
              name: origin?.name ?? null, company_ids: origin?.company_ids ?? [],
            };
            copiedFlows.set(key, flow);
          }

          const newBinding = bindingRepo.create({
            tenant_id: tenantId,
            interface_id: savedCopy.id,
            interface_instance_id: flow.id,
            interface_leg_id: newLegId,
            environment: binding.environment,
            source_instance_id: newSourceInstanceId,
            target_instance_id: newTargetInstanceId,
            integration_tool_application_id: binding.integration_tool_application_id === sourceAppId
              ? targetAppId
              : binding.integration_tool_application_id,
            status: 'proposed',
            source_endpoint: null,
            target_endpoint: null,
            trigger_details: null,
            env_job_name: null,
            authentication_mode: null,
            monitoring_url: null,
            env_notes: null,
          });
          copiedBindings.push({ original: binding, copy: newBinding });
        }
      }

      if (this.integratedDocuments) {
        await this.integratedDocuments.copyInterfaceSpecification(
          ifaceId,
          {
            id: savedCopy.id,
            tenant_id: savedCopy.tenant_id,
            item_number: null,
            name: savedCopy.name,
            reference_label: savedCopy.interface_reference || savedCopy.interface_id || savedCopy.id,
          },
          userId,
          { manager: mg },
        );
      }
    }
    // A skipped leg, deployment or restriction creates no empty flow. The copied interfaces own the new
    // flows, proposed like them, independently of the source; a flow keeps the companies of its own that
    // its copied interface keeps, and is not copied when it would keep none (`insertCopiedFlows`).
    if (copiedBindings.length) {
      const written = await insertCopiedFlows(mg, tenantId, [...copiedFlows.values()]);
      const usages = copiedBindings.filter(({ copy }) => written.has(copy.interface_instance_id));
      if (copyShared) await copyVersionSharing(mg, tenantId, sourceAppId, targetAppId, targetAppName, legs, usages, userId);
      if (usages.length) await bindingRepo.save(usages.map(({ copy }) => copy), { chunk: 500 });
    }
    if (copiedInterfaces.length) {
      await this.audit.logMany(copiedInterfaces.map((row) => ({
        table: 'interfaces', recordId: row.id, action: 'create', before: null, after: row, userId, sourceRef: targetAppId,
      })), { manager: mg });
    }
  }
}
