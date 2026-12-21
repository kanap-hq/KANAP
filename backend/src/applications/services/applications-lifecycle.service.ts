import { assertDistinctInstances } from '../../interface-bindings/interface-duplicates';
import { markLinkedEnds } from '../../common/relations/linked-ends';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { lockVersionSharing, versionInterfaces, versionNames } from './application-version-sharing';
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
import { copiedRoutes, checkCopyRelays, copyChanged, copyLegs, copyVersions, endpointIds } from '../../interfaces/interface-copy';
import { copyUsages, type GraphCopy } from '../../interfaces/interface-copy-usages';
import { readDeliveryRoutes } from '../../interfaces/interface-deliveries';
import { requireLinkScope, treatmentAccess } from '../../interface-bindings/interface-treatment-reuse';
import { initializeInterfaceRoutes } from '../../common/interface-route-backfill';
import { InterfaceOwner } from '../../interfaces/interface-owner.entity';
import { InterfaceCompany } from '../../interfaces/interface-company.entity';
import { InterfaceKeyIdentifier } from '../../interfaces/interface-key-identifier.entity';
import { InterfaceLink } from '../../interfaces/interface-link.entity';
import { InterfaceDataResidency } from '../../interfaces/interface-data-residency.entity';
import { effectiveCompanyIdsSql, lockInterfaceWriteScope, restrictionKeptFor } from '../../interfaces/interface-companies';
import { readCopyFlows } from '../../interfaces/interface-copy-for-company';
import { readEffectiveBindings, readEffectiveLegs } from '../../interfaces/interface-usage-read';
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
      interfaceVersions?: Record<string, string>;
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
    if (body.interfaceIds?.length) {
      // Protect the selected routes and the deployments they actually reference before
      // taking the predecessor key and before copying any of those deployments.
      await lockInterfaceWriteScope(mg, tenantId, body.interfaceIds, { copy: true, applicationIds: [source.id], copyShared: true });
      await lockVersionSharing(mg, tenantId, body.interfaceIds, source.id);
      const ids = body.interfaceIds.map(id => id.toLowerCase());
      if (!opts?.usageReader) throw copyChanged();
      if (body.copyBindings && body.copyInstances) await requireLinkScope(mg, opts.usageReader, ids, 'interface_id');
      else await treatmentAccess(mg, opts.usageReader, true);
      await checkCopyRelays(mg, tenantId, ids, !!body.copyBindings && !!body.copyInstances);
      const versions = await copyVersions(mg, tenantId, ids);
      if (ids.some(id => body.interfaceVersions?.[id] !== versions.get(id))) throw copyChanged();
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
        userId,
        copyOpts.copyCompanies,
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

    if (opts?.usageReader) await treatmentAccess(mg, opts.usageReader, false);
    const combined = await versionInterfaces(mg, tenantId, resolvedId);
    const versions = await copyVersions(mg, tenantId, combined.map(row => row.id));

    const rolePriority: Record<string, number> = { source: 0, target: 1, both: 2, via_middleware: 3 };
    combined.sort((a: { app_role: string; name: string }, b: { app_role: string; name: string }) => {
      const priorityDiff = (rolePriority[a.app_role] ?? 99) - (rolePriority[b.app_role] ?? 99);
      if (priorityDiff !== 0) return priorityDiff;
      return (a.name || '').localeCompare(b.name || '');
    });

    return combined.map(row => ({ ...row, fingerprint: versions.get(row.id)! }));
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
    withCompanies: boolean = true,
  ) {
    // A version made without the companies of its application cannot keep a restriction to one of
    // them: that answer names the remedy. With the companies, a lost one means the data moved.
    const outside = withCompanies ? copyChanged : () => applicationConflict('interface_copy_needs_companies',
      'A selected interface, or one of its instances, is restricted to a company that the new version does not have: copy the companies of the application with it.');
    const repo = mg.getRepository(InterfaceEntity);
    const complete: GraphCopy[] = [];
    const middlewareRepo = mg.getRepository(InterfaceMiddlewareApplication);
    const ownerRepo = mg.getRepository(InterfaceOwner);
    const companyRepo = mg.getRepository(InterfaceCompany);
    const keyIdRepo = mg.getRepository(InterfaceKeyIdentifier);
    const linkRepo = mg.getRepository(InterfaceLink);
    const dataResRepo = mg.getRepository(InterfaceDataResidency);

    const copiedInterfaces: InterfaceEntity[] = [];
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
    const names = await versionNames(mg, tenantId, targetAppName);
    const originals = new Map((await repo.find({ where: { tenant_id: tenantId, id: In(ids) } })).map((row) => [row.id, row]));
    const children = { where: { tenant_id: tenantId, interface_id: In(ids) } };
    const middlewares = byInterface(await middlewareRepo.find(children));
    const owners = byInterface(await ownerRepo.find(children));
    const keyIds = byInterface(await keyIdRepo.find(children));
    const links = byInterface(await linkRepo.find(children));
    const residencies = byInterface(await dataResRepo.find(children));
    const legs = await readEffectiveLegs(mg, tenantId, ids, true);
    const routes = await readDeliveryRoutes(mg, tenantId, ids);
    const legsOf = byInterface(legs);
    const usagesOf = byInterface(copyBindings ? await readEffectiveBindings(mg, tenantId, ids) : []);
    const sourceFlows = copyBindings ? await readCopyFlows(mg, tenantId, ids) : [];
    const flowById = new Map(sourceFlows.map((flow) => [flow.id, flow]));

    // A tool that is neither an endpoint nor a declared relay only follows its copied
    // bindings. Their two business applications do not change, so the computed companies
    // stay the same. An explicit restriction instead keeps the companies of the copy below.
    const toolOnly = new Set([...originals.values()].filter((row) =>
      !endpointIds(row, legsOf.get(row.id) ?? []).includes(sourceAppId)
      && !middlewares.get(row.id)?.some((mw) => mw.application_id === sourceAppId)).map((row) => row.id));
    const restricted = [...new Set(sourceFlows.filter((flow) => toolOnly.has(flow.interface_id) && flow.company_ids.length)
      .map((flow) => flow.interface_id))];
    const scopes: { id: string; company_ids: string[] }[] = restricted.length ? await mg.query(
      `SELECT i.id, ${effectiveCompanyIdsSql('i')} AS company_ids FROM interfaces i
        WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, restricted],
    ) : [];
    const scope = new Map(scopes.map((row) => [row.id, row.company_ids]));

    for (const selected of interfaceIds) {
      const ifaceId = String(selected).toLowerCase();
      const original = originals.get(ifaceId);
      if (!original) throw copyChanged();

      const isSource = original.source_application_id === sourceAppId;
      const isTarget = original.target_application_id === sourceAppId;
      const originalLegs = legsOf.get(original.id) ?? [];
      const apps = endpointIds(original, originalLegs);
      const isViaMiddleware = !apps.includes(sourceAppId);
      const copyApps = apps.map(app => app === sourceAppId ? targetAppId : app);
      // Rule I2: the copy keeps the whole restriction. A company outside its applications refuses the copy.
      const restriction = await restrictionKeptFor(mg, original.tenant_id, ifaceId, copyApps);
      if (restriction.total !== restriction.kept.length) throw outside();
      if (toolOnly.has(original.id)) {
        const kept = new Set(restriction.total ? restriction.kept : scope.get(original.id));
        const retained = usagesOf.get(original.id)?.some((usage) => {
          if (!usage.leg_type || (usage.integration_tool_application_id !== sourceAppId
            && !(usage.job_runner_instance_id && instanceMapping.has(usage.job_runner_instance_id)))) return false;
          const companies = flowById.get(usage.interface_instance_id)?.company_ids;
          return !companies?.length || companies.some((id) => kept.has(id));
        });
        if (!retained) throw copyChanged();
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
        interface_id: code ? names.code(code.trim()) : code,
        name: names.name(name.trim()),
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

      copiedInterfaces.push(savedCopy);

      const originalMiddlewareApps = middlewares.get(original.id) ?? [];
      if (originalMiddlewareApps.length > 0) {
        const copiedMiddlewareApps = originalMiddlewareApps.map(mw => middlewareRepo.create({
          tenant_id: mw.tenant_id,
          interface_id: savedCopy.id,
          application_id: mw.application_id === sourceAppId ? targetAppId : mw.application_id,
        }));
        await middlewareRepo.save(copiedMiddlewareApps);
      }

      const change = { from: sourceAppId, to: targetAppId, deployments: instanceMapping };
      const legMapping = await copyLegs(mg, tenantId, savedCopy.id, originalLegs, routes, change);
      if (copyBindings) complete.push({ source: original.id, target: savedCopy.id, legs: legMapping, change });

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
    if (copiedInterfaces.length) {
      await initializeInterfaceRoutes(mg, tenantId, copiedInterfaces.map((row) => row.id));
      // What a new version will run is not in service yet: every usage starts as proposed, like its interface.
      if (complete.length) await copyUsages(mg, tenantId, complete, legs, userId!, targetAppId, { status: 'proposed', outside });
      await assertDistinctInstances(mg, tenantId, copiedInterfaces.map((row) => row.id));
      await copiedRoutes(mg, tenantId, copiedInterfaces, userId, targetAppId);
      await this.audit.logMany(copiedInterfaces.map((row) => ({
        table: 'interfaces', recordId: row.id, action: 'create', before: null, after: row, userId, sourceRef: targetAppId,
      })), { manager: mg });
    }
  }
}
