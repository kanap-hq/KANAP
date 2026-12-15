import { randomUUID } from 'node:crypto';
import { markLinkedEnds } from '../../common/relations/linked-ends';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { copyClassification } from './application-classification';
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { applicationConflict, assertApplicationDates, assertApplicationNameFree, lockApplicationNames, normalizeApplicationName } from '../application-rules';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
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
import { readEffectiveBindings, readEffectiveLegs } from '../../interfaces/interface-usage-read';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { AuditService } from '../../audit/audit.service';
import { ApplicationsBaseService, ServiceOpts } from './applications-base.service';
import { InterfaceMappingsService } from '../../interfaces/services';
import { applicationParticipantCondition } from '../../auth/business-contributor-scope';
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
    const catalog = await this.itOpsSettings.lockClassificationCatalog(tenantId, mg);
    const source = await repo.findOne({ where: { tenant_id: tenantId, id: sourceId } });
    if (!source) throw new NotFoundException('Application not found');
    const name = normalizeApplicationName(body.name);
    await lockApplicationNames(mg, source.tenant_id);
    if (body.interfaceIds?.length) {
      // Protect the selected routes and the deployments they actually reference before
      // taking the predecessor key and before copying any of those deployments.
      await lockInterfaceWriteScope(mg, tenantId, body.interfaceIds, { copy: true, applicationIds: [sourceId] });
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
        sourceId,
        saved.id,
        saved.name,
        body.interfaceIds,
        mg,
        instanceMapping,
        copyOpts.copyBindings && copyOpts.copyInstances,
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

    const app = await mg.getRepository(Application).findOne({ where: { id: resolvedId } });
    if (!app) throw new NotFoundException('Application not found');
    const includeMiddleware = !!app.etl_enabled;

    const directInterfaces = await mg.query(`
      SELECT i.id, i.name, i.interface_reference, i.interface_id, i.lifecycle,
             sa.name as source_app_name, ta.name as target_app_name,
             CASE
               WHEN i.source_application_id = $2 AND i.target_application_id = $2 THEN 'both'
               WHEN i.source_application_id = $2 THEN 'source'
               WHEN i.target_application_id = $2 THEN 'target'
             END as app_role
      FROM interfaces i
      LEFT JOIN applications sa ON sa.id = i.source_application_id
      LEFT JOIN applications ta ON ta.id = i.target_application_id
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
      LEFT JOIN applications sa ON sa.id = i.source_application_id
      LEFT JOIN applications ta ON ta.id = i.target_application_id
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
            WHERE ib.interface_id = i.id
              AND ib.tenant_id = $1
              AND ib.integration_tool_application_id = $2
          )
        )
      ORDER BY i.name
    `, [tenantId, resolvedId]);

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

    const copiedBindings: InterfaceBinding[] = [];
    type Flow = { id: string; interface_id: string; environment: string; name: string | null; company_ids: string[] };
    const copiedFlows = new Map<string, Flow>();
    // The source's flows (interface instances) with their own companies, for all the interfaces at once.
    const sourceFlows: Flow[] = copyBindings ? await mg.query(
      `SELECT p.id::text AS id, p.interface_id::text AS interface_id, p.environment, p.name,
              coalesce(array_agg(c.company_id::text ORDER BY c.company_id) FILTER (WHERE c.company_id IS NOT NULL), '{}') AS company_ids
         FROM interface_instances p
         LEFT JOIN interface_instance_companies c ON c.tenant_id = p.tenant_id AND c.interface_instance_id = p.id
        WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])
        GROUP BY p.id`,
      [tenantId, interfaceIds],
    ) : [];

    for (const ifaceId of interfaceIds) {
      const original = await repo.findOne({ where: { tenant_id: tenantId, id: ifaceId } });
      if (!original) continue;

      const isSource = original.source_application_id === sourceAppId;
      const isTarget = original.target_application_id === sourceAppId;
      const isViaMiddleware = !isSource && !isTarget;
      const copyApps = [isSource ? targetAppId : original.source_application_id, isTarget ? targetAppId : original.target_application_id];
      // Rule I2: the copy keeps the companies of the restriction that belong to its applications. A
      // restriction left with none would widen the copy to its computed companies: not copied.
      const restriction = await restrictionKeptFor(mg, original.tenant_id, ifaceId, copyApps);
      if (restriction.total > 0 && restriction.kept.length === 0) continue;

      let nameSuffix: string;
      if (isViaMiddleware) {
        nameSuffix = `(via ${targetAppName})`;
      } else {
        nameSuffix = '(new version)';
      }

      const copy = repo.create({
        ...original,
        id: undefined,
        // The trigger assigns a new `INT-n`. Keeping the source's would collide with the unique index.
        interface_reference: undefined,
        // A missing business id stays empty. Interpolating it would store "null (new version)".
        interface_id: original.interface_id ? `${original.interface_id} ${nameSuffix}` : null,
        name: original.name ? `${original.name} ${nameSuffix}` : undefined,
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

      // A copy is private: a leg on a shared definition becomes a private leg with the definition's values.
      const legMapping = new Map<string, string>();
      const originalLegs = await readEffectiveLegs(mg, tenantId, [ifaceId]);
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

      const originalMiddlewareApps = await middlewareRepo.find({ where: { tenant_id: tenantId, interface_id: ifaceId } });
      if (originalMiddlewareApps.length > 0) {
        const copiedMiddlewareApps = originalMiddlewareApps.map(mw => middlewareRepo.create({
          tenant_id: mw.tenant_id,
          interface_id: savedCopy.id,
          application_id: mw.application_id === sourceAppId ? targetAppId : mw.application_id,
        }));
        await middlewareRepo.save(copiedMiddlewareApps);
      }

      const originalOwners = await ownerRepo.find({ where: { tenant_id: tenantId, interface_id: ifaceId } });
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

      const originalKeyIds = await keyIdRepo.find({ where: { tenant_id: tenantId, interface_id: ifaceId } });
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

      const originalLinks = await linkRepo.find({ where: { tenant_id: tenantId, interface_id: ifaceId } });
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

      const originalDataRes = await dataResRepo.find({ where: { tenant_id: tenantId, interface_id: ifaceId } });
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
        // Effective values: a binding on a shared configuration is copied as a private one, with its tool.
        const originalBindings = await readEffectiveBindings(mg, tenantId, [ifaceId]);
        const flowsOf = sourceFlows.filter((flow) => flow.interface_id === original.id);

        for (const binding of originalBindings) {
          const newLegId = legMapping.get(binding.interface_leg_id);
          if (!newLegId) continue;

          let newSourceInstanceId: string | null = null;
          let newTargetInstanceId: string | null = null;

          if (isViaMiddleware) {
            newSourceInstanceId = instanceMapping.get(binding.source_instance_id) || binding.source_instance_id;
            newTargetInstanceId = instanceMapping.get(binding.target_instance_id) || binding.target_instance_id;
          } else {
            if (isSource) {
              newSourceInstanceId = instanceMapping.get(binding.source_instance_id) || null;
              newTargetInstanceId = binding.target_instance_id;
            } else if (isTarget) {
              newSourceInstanceId = binding.source_instance_id;
              newTargetInstanceId = instanceMapping.get(binding.target_instance_id) || null;
            }
          }

          if (!newSourceInstanceId || !newTargetInstanceId) continue;

          // One copied flow per flow of the source, in its attachment: two flows never merge. A binding
          // still without a flow joins the single flow of its attachment, as the instance cleanup does.
          const sole = flowsOf.filter((flow) => flow.environment === binding.environment);
          const from = binding.interface_instance_id ?? (sole.length === 1 ? sole[0].id : null);
          const key = from ?? `${ifaceId}:${binding.environment}`;
          let flow = copiedFlows.get(key);
          if (!flow) {
            const origin = flowsOf.find((row) => row.id === from);
            flow = { id: randomUUID(), interface_id: savedCopy.id, environment: binding.environment, name: origin?.name ?? null, company_ids: origin?.company_ids ?? [] };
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
          copiedBindings.push(newBinding);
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
    // flows, proposed, independently of the source. A flow's companies stay those of the copied interface
    // (rule I2): the companies it keeps, or, when it would keep none, no copy (it would serve more companies).
    const restricted = [...copiedFlows.values()].filter((flow) => flow.company_ids.length > 0);
    if (restricted.length) {
      const scopes: Array<{ id: string; company_ids: string[] }> = await mg.query(
        `SELECT i.id::text AS id, ${effectiveCompanyIdsSql('i')}::text[] AS company_ids
           FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`,
        [tenantId, [...new Set(restricted.map((flow) => flow.interface_id))]],
      );
      const scope = new Map(scopes.map((row) => [row.id, new Set(row.company_ids)]));
      for (const flow of restricted) flow.company_ids = flow.company_ids.filter((id) => scope.get(flow.interface_id)?.has(id));
    }
    const flows = [...copiedFlows.values()].filter((flow) => !restricted.includes(flow) || flow.company_ids.length > 0);
    const kept = new Set(flows.map((flow) => flow.id));
    const bindings = copiedBindings.filter((binding) => kept.has(binding.interface_instance_id!));
    if (bindings.length) {
      await mg.query(
        `INSERT INTO interface_instances (id, tenant_id, interface_id, environment, name, lifecycle)
         SELECT g.id, $1, g.interface_id, g.environment, g.name, 'proposed'
           FROM unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[]) AS g(id, interface_id, environment, name)`,
        [tenantId, flows.map((flow) => flow.id), flows.map((flow) => flow.interface_id), flows.map((flow) => flow.environment), flows.map((flow) => flow.name)],
      );
      const links = flows.flatMap((flow) => flow.company_ids.map((companyId) => [flow.id, companyId]));
      if (links.length) {
        await mg.query(
          `INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id)
           SELECT $1, l.flow_id, l.company_id FROM unnest($2::uuid[], $3::uuid[]) AS l(flow_id, company_id)`,
          [tenantId, links.map(([flowId]) => flowId), links.map(([, companyId]) => companyId)],
        );
      }
      await bindingRepo.save(bindings, { chunk: 500 });
    }
  }
}
