import { hasLevel } from '../../common/relations/relations-access';
import { moduleRightRequired } from '../../auth/module-right-required';
import { createHash } from 'node:crypto';
import { IsolatedInterfaceEditor } from '../isolated-interface-editor';
import { copiedRoutes, checkCopyRelays, copyChanged, copyLegs, copyVersions, endpointIds, lockCopyOwners, type Replacement } from '../interface-copy';
import { copyUsages } from '../interface-copy-usages';
import { readDeliveryRoutes } from '../interface-deliveries';
import { treatmentAccess } from '../../interface-bindings/interface-treatment-reuse';
import { requireLinkScope } from '../../interface-bindings/interface-treatment-reuse';
import { businessEnds, businessEndSql, endNamesSql, only, routeTypesSql } from '../interface-business';
import { computedLifecycle } from '../interface-exchange';
import { assertMiddlewareEligible } from '../middleware-eligibility';
import { assertDistinctInstances } from '../../interface-bindings/interface-duplicates';
import { randomUUID } from 'node:crypto';
import { languageOf } from '../../common/csv-sheet';
import { Injectable, Optional, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { readMiddleware } from '../interface-middleware';
import { readEffectiveBindings, readEffectiveLegs, readInterfaceUsage, type EffectiveBinding } from '../interface-usage-read';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { initializeInterfaceRoutes } from '../../common/interface-route-backfill';
import { assertSimpleRoutes, assertSingleOccurrences } from '../interface-legacy-route';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceOwner } from '../interface-owner.entity';
import { InterfaceCompany } from '../interface-company.entity';
import { InterfaceDependency } from '../interface-dependency.entity';
import { InterfaceKeyIdentifier } from '../interface-key-identifier.entity';
import { InterfaceLink } from '../interface-link.entity';
import { InterfaceAttachment } from '../interface-attachment.entity';
import { InterfaceDataResidency } from '../interface-data-residency.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { lockInterfaceInstances } from '../interface-instance-write';
import { InterfaceRouteChangeService, normalizeRouteApplications } from '../interface-route-change';
import { followConnectionRiskModes } from '../../interface-bindings/connection-link-effects';
import { applicationConflict } from '../../applications/application-rules';
import { Application } from '../../applications/application.entity';
import { AuditService, AuditSourceOptions, writeAuditLogs } from '../../audit/audit.service';
import { withSavepoint } from '../../common/savepoint.util';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { IntegratedDocumentsService } from '../../knowledge/integrated-documents.service';
import { InterfaceMappingsService } from './interface-mappings.service';
import { ShareItemDto } from '../../notifications/dto/share-item.dto';
import { shareRecipientsOf } from '../../notifications/share-recipients';
import { displayName } from '../../common/display-name';
import { NotificationsService } from '../../notifications/notifications.service';
import {
  assertInterfaceUsageReader,
  usageResponse,
  type InterfaceDetailOptions,
  InterfacesBaseService,
  publicLeg,
  ServiceOpts,
} from './interfaces-base.service';
import { markdownWorkBudget, normalizeMarkdownRichText } from '../../common/markdown-worker';
import { checkIds, RecordInUseException, refusalDetails, refusalsFrom, type DeleteRefusal } from '../../common/record-in-use';
import type { BulkDeleteResult } from '../../common/delete.types';
import { touchUpdatedAt } from '../../common/updated-at-trigger';
import { assertRestrictionFollowsApplications, interfaceBadRequest, lockInterfaceWriteScope, readInterfaceCompanies, restrictionKeptFor } from '../interface-companies';
import {
  checkCopyCompany, insertCopiedFlows, planCopyForCompany, readCopyFlows, type CopyFlow, type CopyForCompanyPlan,
} from '../interface-copy-for-company';

/**
 * Texts the specification document of an interface is built from
 * (integrated-documents.service.ts, `buildInterfaceSpecificationMarkdown`).
 */
const SPECIFICATION_SOURCE_FIELDS = [
  'business_purpose',
  'overview_notes',
  'impact_of_failure',
  'business_objects',
  'main_use_cases',
  'functional_rules',
  'core_transformations_summary',
  'error_handling_summary',
  'typical_data',
  'audit_logging',
  'security_controls_summary',
] as const;

function specificationSourceText(value: unknown): string | null {
  if (value == null) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** Match the historical distinct-leg aggregate, including bindings still missing a parent. */
function coverageByEnvironment(bindings: EffectiveBinding[]) {
  const grouped = new Map<string, Set<string>>();
  for (const { environment, interface_leg_id } of bindings) {
    if (!grouped.has(environment)) grouped.set(environment, new Set());
    grouped.get(environment)!.add(interface_leg_id);
  }
  return Array.from(grouped, ([environment, ids]) => ({ environment, linked_legs: ids.size }));
}

/**
 * Each specification source text set by a write is checked as a rich-text write
 * (400 `MARKDOWN_TOO_LARGE`, `MARKDOWN_HTML_NOT_ALLOWED`, `MARKDOWN_LINK_NOT_ALLOWED`): the specification
 * document is built from these texts. A text left as stored is kept as it is.
 */
async function assertSpecificationSourceTexts(next: Partial<InterfaceEntity>, before: InterfaceEntity | null): Promise<void> {
  const budget = markdownWorkBudget();
  for (const field of SPECIFICATION_SOURCE_FIELDS) {
    const text = specificationSourceText(next[field]);
    if (text == null) continue;
    if (before && text === specificationSourceText(before[field])) continue;
    await normalizeMarkdownRichText(text, { fieldName: field, budget });
  }
}

export type DuplicateOptions = InterfaceDetailOptions & {
  copyBindings?: boolean; companyId?: unknown; interfaceInstanceIds?: unknown; fingerprint?: unknown;
  series?: { name: string; change: Replacement; sourceRef: string };
};

/**
 * Service for core CRUD operations on interfaces.
 */
@Injectable()
export class InterfacesCrudService extends InterfacesBaseService {
  constructor(
    @InjectRepository(InterfaceEntity) repo: Repository<InterfaceEntity>,
    @InjectRepository(InterfaceLeg) legs: Repository<InterfaceLeg>,
    @InjectRepository(InterfaceMiddlewareApplication) middlewareApps: Repository<InterfaceMiddlewareApplication>,
    @InjectRepository(Application) apps: Repository<Application>,
    @InjectRepository(InterfaceBinding) bindings: Repository<InterfaceBinding>,
    itOpsSettings: ItOpsSettingsService,
    private readonly audit: AuditService,
    private readonly integratedDocuments: IntegratedDocumentsService,
    private readonly interfaceMappings: InterfaceMappingsService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly editor?: IsolatedInterfaceEditor,
  ) {
    super(repo, legs, middlewareApps, apps, bindings, itOpsSettings);
  }

  private buildSourceDescriptor(entity: InterfaceEntity) {
    return {
      id: entity.id,
      tenant_id: entity.tenant_id,
      item_number: null,
      name: entity.name,
      reference_label: entity.interface_reference || entity.interface_id || entity.id,
    };
  }

  /**
   * The `INT-n` reference is set by a database trigger, which the save does not read back.
   * The specification document is titled with it, and the audit entry records it.
   */
  private async readAssignedReference(entity: InterfaceEntity, manager: EntityManager): Promise<void> {
    if (entity.interface_reference) return;
    const [row] = await manager.query(
      `SELECT interface_reference FROM interfaces WHERE id = $1 AND tenant_id = $2`,
      [entity.id, entity.tenant_id],
    );
    if (row?.interface_reference) entity.interface_reference = row.interface_reference;
  }

  /**
   * Get a single interface by ID with optional relations.
   */
  async get(id: string, query: any, opts?: InterfaceDetailOptions) {
    const repo = this.getRepo(opts?.manager);
    const mg = opts?.manager ?? repo.manager;
    if (opts?.usageReader) await assertInterfaceUsageReader(mg, opts.usageReader);
    const interfaceDbId = await this.resolveInterfaceIdentifier(id, mg);
    const include = this.parseInclude(query?.include);
    const qb = repo.createQueryBuilder('i');
    qb.leftJoin('business_processes', 'bp', 'bp.tenant_id = i.tenant_id AND bp.id = i.business_process_id');
    qb.addSelect(businessEndSql('source'), 'sources');
    qb.addSelect(businessEndSql('target'), 'targets');
    qb.addSelect(routeTypesSql, 'routes');
    qb.addSelect(endNamesSql('source'), 'source_name');
    qb.addSelect(endNamesSql('target'), 'target_name');
    qb.addSelect('bp.name', 'business_process_name');
    if (opts?.usageReader && include.has('instances')) {
      qb.addSelect(`(SELECT count(*)::int FROM interface_instances p WHERE p.tenant_id=i.tenant_id AND p.interface_id=i.id
        AND NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id=p.tenant_id AND b.interface_instance_id=p.id))`, 'empty_instances');
      // A shared deployment serves its own application's companies. The editor needs both sides
      // even before the first binding exists, including for a reused configuration.
      for (const side of ['source', 'target'] as const) {
        qb.addSelect(`ARRAY(SELECT ac.company_id FROM application_companies ac
          WHERE ac.tenant_id = i.tenant_id AND ac.application_id = ANY((${businessEndSql(side)})::uuid[]))`, `${side}_company_ids`);
      }
    }
    qb.where('i.tenant_id = app_current_tenant() AND i.id = :id', { id: interfaceDbId });
    const { raw, entities } = await qb.getRawAndEntities();
    const entity = entities[0];
    if (!entity) throw new NotFoundException('Interface not found');
    const data: any = { ...entity };
    if (this.editor && opts?.usageReader) data.complete_copy = true;
    const r = (raw[0] || {}) as any;
    data.source_application_id = only<string>(r.sources);
    data.target_application_id = only<string>(r.targets);
    data.integration_route_type = only<string>(r.routes);
    if (!data.integration_route_type) data.integration_routes = r.routes;
    data.source_application_name = r.source_name || null;
    data.target_application_name = r.target_name || null;
    data.business_process_name = r.business_process_name || null;
    if (r.source_name == null) data.source_application_id = null;
    if (r.target_name == null) data.target_application_id = null;
    if (r.business_process_name == null) data.business_process_id = null;

    const includeRelations = include.has('relations');
    const where = { tenant_id: entity.tenant_id, interface_id: interfaceDbId };
    if (!opts?.usageReader && (include.has('instances') || include.has('environment_coverage'))) {
      await assertSingleOccurrences(mg, entity.tenant_id, [interfaceDbId]);
    }
    const usage = opts?.usageReader && (include.has('instances') || include.has('environment_coverage'))
      ? await readInterfaceUsage(mg, entity.tenant_id, [interfaceDbId]) : undefined;

    if (include.has('legs')) {
      const legs = usage?.legs ?? await readEffectiveLegs(mg, entity.tenant_id, [interfaceDbId]);
      data.legs = !opts?.usageReader ? legs.map(publicLeg) : this.editor ? usage?.local ?? legs : legs;
    }

    if (usage) {
      const { legs, bindings, paths } = usage;
      const environments = coverageByEnvironment(bindings);
      // As the target list counts them: the attachments of the instances and their usages, without unassigned ones.
      data.environment_count = new Set(paths.map((path) => path.environment)).size;
      data.interface_instance_count = paths.length;
      data.usage_count = paths.reduce((sum, path) => sum + path.usage_count, 0);
      data.configuration_count = new Set(bindings.map((row) => row.configuration_key)).size;
      data.shared_leg_count = new Set(legs.map((leg) => leg.shared_leg_id).filter(Boolean)).size;
      if (include.has('instances')) {
        // The companies of every instance by name, in one query.
        const companyIds = [...new Set(paths.flatMap((path) => path.effective_company_ids))];
        const names = new Map<string, string>((companyIds.length ? await mg.query(
          'SELECT id, name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [entity.tenant_id, companyIds],
        ) : []).map((row: { id: string; name: string }) => [row.id, row.name]));
        const settings = await this.itOpsSettings.getSettings(entity.tenant_id, { manager: mg });
        const codes = new Set(settings.lifecycleStates.map(s => s.code));
        const assigned = new Set(paths.map(p => p.id));
        const missing = bindings.filter(b => !assigned.has(b.interface_instance_id));
        if (r.empty_instances) data.instances_without_usage = r.empty_instances;
        if (missing.length) data.unassigned_usage_count = missing.length;
        data.instances = paths.map((path) => ({
          computed_lifecycle: computedLifecycle(path.usages.map(u => u.status), codes),
          ...path, usages: path.usages.map(usageResponse),
          effective_companies: path.effective_company_ids.filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id)! })),
        }));
      }
      if (include.has('environment_coverage')) {
        data.environment_coverage = {
          total_legs: legs.length, environments,
          instances: paths.map(({ id, environment, covered_legs, total_legs, continuity, excluded_leg_ids }) => ({
            interface_instance_id: id, environment, covered_legs, total_legs, continuity, ...(excluded_leg_ids && { excluded_leg_ids }),
          })),
        };
      }
    } else if (include.has('environment_coverage')) {
      // The public count alone needs neither deployment details nor company rules.
      const rows = await mg.query(
        `SELECT b.environment, count(DISTINCT b.interface_leg_id)::int AS linked_legs
         FROM interface_bindings b
         WHERE b.tenant_id = $1 AND b.interface_id = $2
         GROUP BY b.environment ORDER BY b.environment`,
        [entity.tenant_id, interfaceDbId],
      );
      data.environment_coverage = {
        total_legs: data.legs?.length ?? await this.getLegRepo(mg).countBy(where),
        environments: rows,
      };
    }

    if (includeRelations || include.has('owners')) {
      const repoOwner = mg.getRepository(InterfaceOwner);
      data.owners = await repoOwner.find({ where });
    }
    // The interface's companies (`interface-companies.ts`): the effective ones, always; its restriction,
    // each link with its company's name and its I2 flag, with the relations.
    const companies = (await readInterfaceCompanies(mg, entity.tenant_id, [entity.id])).get(entity.id);
    data.effective_companies = companies?.effective ?? [];
    if (usage && include.has('instances')) {
      const visible = (ids: string[]) => {
        const held = new Set(ids);
        return (companies?.effective ?? []).filter(({ id }) => held.has(id)).map(({ id }) => id);
      };
      data.application_company_ids = { source: visible(r.source_company_ids), target: visible(r.target_company_ids) };
    }
    if (includeRelations || include.has('companies')) {
      const repoCompany = mg.getRepository(InterfaceCompany);
      const byCompany = new Map((companies?.restriction ?? []).map((link) => [link.company_id, link]));
      data.companies = (await repoCompany.find({ where })).map((link) => ({
        ...link,
        name: byCompany.get(link.company_id)?.name ?? null,
        out_of_rule: byCompany.get(link.company_id)?.out_of_rule ?? false,
      }));
    }
    if (includeRelations || include.has('dependencies')) {
      const repoDep = mg.getRepository(InterfaceDependency);
      data.dependencies = await repoDep.find({ where });
    }
    if (includeRelations || include.has('key_identifiers')) {
      const repoKey = mg.getRepository(InterfaceKeyIdentifier);
      data.key_identifiers = await repoKey.find({
        where,
        order: { created_at: 'ASC' as any },
      });
    }
    if (includeRelations || include.has('data_residency')) {
      const repoResidency = mg.getRepository(InterfaceDataResidency);
      data.data_residency = await repoResidency.find({ where });
    }
    if (includeRelations || include.has('links')) {
      const repoLink = mg.getRepository(InterfaceLink);
      data.links = await repoLink.find({
        where,
        order: { created_at: 'DESC' as any },
      });
    }
    if (includeRelations || include.has('attachments')) {
      const repoAttachment = mg.getRepository(InterfaceAttachment);
      data.attachments = await repoAttachment.find({
        where,
        order: { uploaded_at: 'DESC' as any },
      });
    }

    if (includeRelations || include.has('middleware_applications')) {
      const repoMw = this.getMiddlewareRepo(mg);
      const rows = await repoMw.createQueryBuilder('m')
        .innerJoin('applications', 'a', 'a.tenant_id = m.tenant_id AND a.id = m.application_id')
        .where(where).getMany();
      data.middleware_application_ids = rows.map((row) => row.application_id);
      data.middleware = (await readMiddleware(mg, entity.tenant_id, [entity.id])).get(entity.id) ?? [];
    }

    return data;
  }

  async shareInterface(
    interfaceId: string,
    dto: ShareItemDto,
    tenantId: string,
    userId: string,
    opts?: ServiceOpts,
  ) {
    const tenant = String(tenantId || '').trim();
    if (!tenant) throw new BadRequestException('Tenant context is required');
    const { userIds, rawEmails } = shareRecipientsOf(dto);

    const mg = opts?.manager ?? this.repo.manager;
    const id = await this.resolveInterfaceIdentifier(interfaceId, mg);
    const intf = await mg.getRepository(InterfaceEntity).findOne({ where: { id } });
    if (!intf) throw new NotFoundException('Interface not found');

    const senderRows = await mg.query('SELECT first_name, last_name, email FROM users WHERE id = $1', [userId]);
    const senderName = displayName(senderRows[0], 'Someone');

    const recipientRows = userIds.length > 0
      ? await mg.query(
          `SELECT u.id AS "userId", u.email, u.first_name AS "firstName", u.last_name AS "lastName", u.locale
           FROM users u
           JOIN roles ro ON ro.id = u.role_id
           WHERE u.id = ANY($1) AND u.status = 'enabled'
             AND (ro.is_system = false OR LOWER(ro.role_name) = 'administrator')`,
          [userIds],
        )
      : [];

    if (recipientRows.length > 0 || rawEmails.length > 0) {
      this.notifications.notifyShare({
        itemType: 'interface',
        itemId: intf.id,
        itemName: intf.name,
        senderName,
        senderEmail: senderRows[0]?.email ?? null,
        message: dto.message,
        recipients: recipientRows,
        rawEmails,
        tenantId: tenant,
        itemRef: intf.interface_reference ?? undefined,
      });
    }

    // The record and the number of people the mail went to: the route's audit row (share-events.interceptor.ts).
    return { ok: true, record_id: intf.id, mailed_to: recipientRows.length + rawEmails.length };
  }

  /**
   * Create a new interface.
   */
  /**
   * `audit`: the source of the audit rows (the interface's and its specification's) when it is not
   * the person on the screen (Kad's card).
   */
  async create(body: any, tenantId: string, userId: string | null, opts?: ServiceOpts & { audit?: AuditSourceOptions }) {
    const repo = this.getRepo(opts?.manager);
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    if (!tenantId) throw new BadRequestException('Tenant context is required');
    await assertSpecificationSourceTexts(body, null);

    const name = this.normalizeRequiredText(body.name, 'name');
    const interfaceId = this.normalizeNullable(body.interface_id);
    const businessPurpose = this.normalizeRequiredText(body.business_purpose, 'business_purpose');

    if (!body.source_application_id) throw new BadRequestException('source_application_id is required');
    if (!body.target_application_id) throw new BadRequestException('target_application_id is required');

    const route = normalizeRouteApplications(body);
    const sourceApp = await this.ensureApplication(body.source_application_id, opts?.manager);
    const targetApp = await this.ensureApplication(body.target_application_id, opts?.manager);

    const lifecycle = await this.normalizeLifecycle(
      body.lifecycle ?? this.computeDefaultLifecycle(sourceApp, targetApp),
      tenantId,
      opts?.manager,
    );
    await assertMiddlewareEligible(repo.manager, tenantId, route.middleware_application_ids ?? []);
    const inheritedCriticality = await this.computeDefaultCriticality(sourceApp, targetApp, tenantId, opts?.manager);
    const criticality = Object.prototype.hasOwnProperty.call(body, 'criticality')
      ? await this.normalizeCriticality(body.criticality, tenantId, opts?.manager)
      : inheritedCriticality.code;

    const dataCategory = await this.normalizeDataCategory(body.data_category, tenantId, opts?.manager);
    const dataClass = await this.normalizeDataClass(body.data_class ?? null, tenantId, opts?.manager);
    const routeType = this.normalizeRouteType(body.integration_route_type ?? 'direct');

    const entity = repo.create({
      tenant_id: tenantId,
      interface_id: interfaceId,
      name,
      business_process_id: body.business_process_id ? String(body.business_process_id) : null,
      business_purpose: businessPurpose,
      source_application_id: sourceApp.id,
      target_application_id: targetApp.id,
      data_category: dataCategory,
      integration_route_type: routeType,
      lifecycle,
      overview_notes: this.normalizeNullable(body.overview_notes),
      criticality,
      classification_incomplete: Object.prototype.hasOwnProperty.call(body, 'criticality')
        ? false
        : inheritedCriticality.incomplete,
      impact_of_failure: this.normalizeNullable(body.impact_of_failure),
      business_objects: body.business_objects ?? null,
      main_use_cases: this.normalizeNullable(body.main_use_cases),
      functional_rules: this.normalizeNullable(body.functional_rules),
      core_transformations_summary: this.normalizeNullable(body.core_transformations_summary),
      error_handling_summary: this.normalizeNullable(body.error_handling_summary),
      data_class: dataClass,
      contains_pii: this.parseBoolean(body.contains_pii),
      pii_description: this.normalizeNullable(body.pii_description),
      typical_data: this.normalizeNullable(body.typical_data),
      audit_logging: this.normalizeNullable(body.audit_logging),
      security_controls_summary: this.normalizeNullable(body.security_controls_summary),
    });

    const saved = await repo.save(entity);
    await this.readAssignedReference(saved, repo.manager);
    await this.syncMiddlewareApplications(saved, body.middleware_application_ids as string[] | undefined, opts?.manager);
    await this.createDefaultLegs(saved, tenantId, opts?.manager);
    await initializeInterfaceRoutes(repo.manager, tenantId, [saved.id]);
    await this.interfaceMappings.ensureDefaultSetForInterface(saved.id, saved.tenant_id, userId, {
      manager: opts?.manager,
      audit: false,
    });
    await this.integratedDocuments.provisionForInterface(
      this.buildSourceDescriptor(saved),
      {
        specification: String(body?.specification_markdown || '').trim() || null,
      },
      userId,
      { manager: opts?.manager, audit: opts?.audit },
    );

    await this.audit.log(
      {
        table: 'interfaces', recordId: saved.id, action: 'create', before: null, after: saved, userId,
        ...(opts?.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef ?? null } : {}),
      },
      { manager: opts?.manager },
    );
    return saved;
  }

  /**
   * Update an existing interface.
   */
  /** `audit`: as for `create`. */
  async update(id: string, body: any, tenantId: string, userId: string | null, opts?: ServiceOpts & { audit?: AuditSourceOptions }) {
    const repo = this.getRepo(opts?.manager);
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const mg = opts?.manager ?? repo.manager;
    const interfaceDbId = await this.resolveInterfaceIdentifier(id, mg);
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
    if (['integration_route_type', 'middleware_application_ids', 'data_category', 'lifecycle', 'criticality', 'data_class'].some(has)) {
      await this.itOpsSettings.lockSettingsForWrite(tenantId, mg);
    }
    const routing = ['integration_route_type', 'source_application_id', 'target_application_id', 'middleware_application_ids'].some(has);
    if (routing) {
      const apps = normalizeRouteApplications(body);
      await lockInterfaceWriteScope(mg, tenantId, [interfaceDbId], {
        applicationIds: [apps.source_application_id, apps.target_application_id, ...apps.middleware_application_ids ?? []],
      });
    }
    const existing = await repo.findOne({
      where: { tenant_id: tenantId, id: interfaceDbId }, lock: { mode: 'pessimistic_write' },
    });
    if (!existing) throw new NotFoundException('Interface not found');
    if (routing) await assertSimpleRoutes(mg, tenantId, [interfaceDbId]);
    if (routing && await InterfaceRouteChangeService.needsPreview(mg, tenantId, existing, body)) {
      throw applicationConflict('INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED', 'Preview this route change before applying it.');
    }
    const before = { ...existing };
    if (has('name')) {
      existing.name = this.normalizeRequiredText(body.name, 'name');
    }
    if (has('interface_id')) {
      existing.interface_id = this.normalizeNullable(body.interface_id);
    }
    if (has('business_process_id')) {
      existing.business_process_id = body.business_process_id ? String(body.business_process_id) : null;
    }
    if (has('business_purpose')) {
      existing.business_purpose = this.normalizeRequiredText(body.business_purpose, 'business_purpose');
    }
    if (has('source_application_id')) {
      const app = await this.ensureApplication(body.source_application_id, opts?.manager);
      existing.source_application_id = app.id;
    }
    if (has('target_application_id')) {
      const app = await this.ensureApplication(body.target_application_id, opts?.manager);
      existing.target_application_id = app.id;
    }
    // Rule I2: a new source or target keeps every company of the restriction that was in rule. Checked
    // under the locks of a restriction's write, before anything else of the interface is written.
    if (existing.source_application_id !== before.source_application_id || existing.target_application_id !== before.target_application_id) {
      await assertRestrictionFollowsApplications(opts?.manager ?? repo.manager, existing.tenant_id, existing.id, before, existing);
    }
    if (has('data_category')) {
      existing.data_category = await this.normalizeDataCategory(body.data_category, tenantId, opts?.manager, existing.data_category);
    }
    if (has('integration_route_type')) {
      const nextRoute = this.normalizeRouteType(body.integration_route_type);
      if (nextRoute !== existing.integration_route_type) {
        // The preview guard has locked the old legs and ruled out any dependent flow or targeted rule.
        existing.integration_route_type = nextRoute;
        await this.createDefaultLegs(existing, tenantId, mg);
      }
    }
    if (has('lifecycle')) {
      existing.lifecycle = await this.normalizeLifecycle(
        body.lifecycle,
        existing.tenant_id,
        opts?.manager,
        existing.lifecycle,
        existing.lifecycle,
      );
    }
    if (has('overview_notes')) existing.overview_notes = this.normalizeNullable(body.overview_notes);
    if (has('criticality')) {
      existing.criticality = await this.normalizeCriticality(
        body.criticality,
        tenantId,
        opts?.manager,
        existing.criticality,
      );
      existing.classification_incomplete = false;
    }
    if (has('impact_of_failure')) existing.impact_of_failure = this.normalizeNullable(body.impact_of_failure);
    if (has('business_objects')) existing.business_objects = body.business_objects ?? null;
    if (has('main_use_cases')) existing.main_use_cases = this.normalizeNullable(body.main_use_cases);
    if (has('functional_rules')) existing.functional_rules = this.normalizeNullable(body.functional_rules);
    if (has('core_transformations_summary')) {
      existing.core_transformations_summary = this.normalizeNullable(body.core_transformations_summary);
    }
    if (has('error_handling_summary')) {
      existing.error_handling_summary = this.normalizeNullable(body.error_handling_summary);
    }
    if (has('data_class')) {
      existing.data_class = await this.normalizeDataClass(body.data_class, tenantId, opts?.manager, existing.data_class);
    }
    if (has('contains_pii')) existing.contains_pii = this.parseBoolean(body.contains_pii);
    if (has('pii_description')) existing.pii_description = this.normalizeNullable(body.pii_description);
    if (has('typical_data')) existing.typical_data = this.normalizeNullable(body.typical_data);
    if (has('audit_logging')) existing.audit_logging = this.normalizeNullable(body.audit_logging);
    if (has('security_controls_summary')) {
      existing.security_controls_summary = this.normalizeNullable(body.security_controls_summary);
    }
    await assertSpecificationSourceTexts(existing, before);

    let middlewareChanged = false;
    if (Array.isArray(body.middleware_application_ids)) {
      // The middleware applications are rows of their own, which the trigger of the interface does
      // not see: their change dates the interface, after the save (migration 1856270000000).
      const stored = (await this.getMiddlewareRepo(opts?.manager).find({ where: { tenant_id: tenantId, interface_id: existing.id } })).map((row) => row.application_id);
      const next = Array.from(new Set((body.middleware_application_ids as unknown[]).map((value) => String(value).trim()).filter(Boolean)));
      const ids = (values: string[]) => values.map((value) => value.toLowerCase()).sort().join(',');
      middlewareChanged = ids(stored) !== ids(next);
      if (middlewareChanged) {
        await assertMiddlewareEligible(mg, tenantId, next, stored);
        await this.syncMiddlewareApplications(existing, next, opts?.manager);
      }
    }

    const saved = await repo.save(existing);
    if (before.integration_route_type !== saved.integration_route_type) await initializeInterfaceRoutes(mg, tenantId, [saved.id]);
    if (middlewareChanged) await touchUpdatedAt(repo.manager, 'interfaces', saved.id);
    const titleFieldsChanged = before.name !== saved.name
      || before.interface_reference !== saved.interface_reference
      || before.interface_id !== saved.interface_id;
    if (titleFieldsChanged) {
      await this.integratedDocuments.syncTitles(
        'interfaces',
        this.buildSourceDescriptor(saved),
        userId,
        { manager: opts?.manager, audit: opts?.audit },
      );
    }
    await this.audit.log(
      {
        // A change of the middleware applications alone is named, so that the row records it
        // (an update row whose sides are equal is not written, `audit.service.ts`).
        table: 'interfaces', recordId: saved.id, action: 'update', before,
        after: middlewareChanged ? { ...saved, middleware_applications_changed: true } : saved,
        userId,
        ...(opts?.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef ?? null } : {}),
      },
      { manager: opts?.manager },
    );
    return saved;
  }

  /**
   * Delete an interface.
   */
  async delete(
    id: string,
    userId: string | null,
    opts?: InterfaceDetailOptions & { creatorCancellation?: boolean; deleteRelatedBindings?: boolean; audit?: AuditSourceOptions },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const interfaceDbId = await this.resolveInterfaceIdentifier(id, mg);
    const locked = await this.lockForDeletion(mg, [interfaceDbId]);
    if (opts?.usageReader) await requireLinkScope(mg, opts.usageReader, [interfaceDbId], 'interface_id', !opts.creatorCancellation);
    return this.deleteLocked(mg, locked.get(interfaceDbId), userId, opts);
  }

  /** One transaction and one cleanup owned by the guided removal, including all its deletions. */
  async deleteForCompanyRemoval(
    mg: EntityManager, ids: string[], userId: string | null, audit: AuditSourceOptions,
    parents: Awaited<ReturnType<typeof lockInterfaceInstances>>,
  ) {
    const locked = await this.lockForDeletion(mg, ids, parents.interfaceIds);
    for (const id of ids) await this.deleteLocked(mg, locked.get(id), userId, { deleteRelatedBindings: true, audit });
  }

  private async lockForDeletion(mg: EntityManager, ids: string[], held?: ReadonlySet<string>) {
    const locked = new Map<string, { existing: InterfaceEntity; count: number }>();
    if (!ids.length) return locked;
    const tenantId = await this.resolveTenantId(mg);
    if (held) {
      if (ids.some((id) => !held.has(id))) throw new NotFoundException('Interface not found');
    } else {
      await lockInterfaceWriteScope(mg, tenantId, ids);
      await lockInterfaceInstances(mg, tenantId, ids);
    }
    const records = await this.getRepo(mg).findBy({ tenant_id: tenantId, id: In(ids) });
    const counts: { interface_id: string; n: number }[] = await mg.query(
      `SELECT interface_id, count(*)::int AS n FROM interface_bindings
        WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) GROUP BY interface_id`,
      [tenantId, ids],
    );
    const byId = new Map(counts.map((row) => [row.interface_id, row.n]));
    for (const existing of records) locked.set(existing.id, { existing, count: byId.get(existing.id) ?? 0 });
    return locked;
  }

  private async deleteLocked(
    mg: EntityManager, locked: { existing: InterfaceEntity; count: number } | undefined, userId: string | null,
    opts?: { deleteRelatedBindings?: boolean; audit?: AuditSourceOptions },
  ) {
    if (!locked) throw new NotFoundException('Interface not found');
    const { existing, count } = locked;
    const interfaceDbId = existing.id;
    if (count && !opts?.deleteRelatedBindings) throw bindingsRefusal(existing.name, count);

    // Its managed documents name it without a foreign key: they go here, audited under the actor.
    // The interface delete right (applications admin, as the list) covers them: the Knowledge
    // library rights are not checked again, as the application delete does (`checkAccess: false`).
    await this.integratedDocuments.deleteForEntity('interfaces', interfaceDbId, userId, {
      manager: mg,
      checkAccess: false,
    });
    // The connections of its private links, locked with its instances: one left without links is `manual` again.
    const linked: Array<{ connection_id: string }> = count ? await mg.query(
      `SELECT DISTINCT l.connection_id FROM interface_connection_links l
         JOIN interface_bindings b ON b.tenant_id = l.tenant_id AND b.id = l.interface_binding_id
        WHERE l.tenant_id = $1 AND b.interface_id = $2`, [existing.tenant_id, interfaceDbId],
    ) : [];
    // A whole interface has one delete entry. Its own foreign keys remove the
    // environments, bindings and private connection links together.
    await this.getRepo(mg).delete({ tenant_id: existing.tenant_id, id: interfaceDbId });
    const source = opts?.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef ?? null } : {};
    await this.audit.log(
      {
        table: 'interfaces',
        recordId: interfaceDbId,
        action: 'delete',
        before: existing,
        after: null,
        userId,
        ...source,
      },
      { manager: mg },
    );
    if (linked.length) {
      const modes = await followConnectionRiskModes(mg, existing.tenant_id, [], linked.map((row) => row.connection_id));
      await writeAuditLogs(mg, modes.map((row) => ({ table: 'connections', recordId: row.id, action: 'update', before: row.before, after: row.after, userId, ...source })));
    }
    return { deleted: true, bindingsDeleted: count };
  }

  /**
   * The check before a delete (`POST /interfaces/delete-check`): the interfaces of `ids` with
   * bindings, which the delete refuses unless it deletes their bindings too. Nothing is written.
   */
  async deleteCheck(ids: string[], opts?: ServiceOpts): Promise<{ refused: DeleteRefusal[] }> {
    const mg = opts?.manager ?? this.repo.manager;
    const wanted = checkIds(ids);
    if (wanted.length === 0) return { refused: [] };
    const rows: Array<{ id: string; name: string; bindings: number }> = await mg.query(
      `SELECT i.id, i.name, (SELECT count(*)::int FROM interface_bindings b WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id) AS bindings
       FROM interfaces i WHERE i.tenant_id = app_current_tenant() AND i.id = ANY($1::uuid[])`,
      [wanted],
    );
    return refusalsFrom(wanted, rows, (row) => row.name, async (row) => (row.bindings > 0 ? bindingsRefusal(row.name, row.bindings) : null));
  }

  /**
   * Bulk delete interfaces.
   */
  async bulkDelete(ids: string[], userId: string | null, opts?: InterfaceDetailOptions & { deleteRelatedBindings?: boolean }): Promise<{
    deleted: string[];
    failed: BulkDeleteResult['failed'];
  }> {
    const mg = opts?.manager ?? this.repo.manager;
    const result: BulkDeleteResult = { deleted: [], failed: [] };
    const resolved = new Map(checkIds(ids).map((id) => [id, id]));
    // Screen selections are ids. The single-record route also accepts business references.
    for (const id of ids ?? []) {
      const key = String(id).toLowerCase();
      if (!resolved.has(key)) {
        try {
          resolved.set(key, await this.resolveInterfaceIdentifier(id, mg));
        } catch (error) {
          if (!(error instanceof NotFoundException)) throw error;
        }
      }
    }
    const locked = await this.lockForDeletion(mg, [...resolved.values()]);
    if (opts?.usageReader) await requireLinkScope(mg, opts.usageReader, [...resolved.values()], 'interface_id', true);
    for (const id of ids ?? []) {
      const key = resolved.get(String(id).toLowerCase()) ?? '';
      const row = locked.get(key);
      try {
        await withSavepoint(mg, () => this.deleteLocked(mg, row, userId, opts));
        result.deleted.push(id);
        locked.delete(key);
      } catch (error: any) {
        result.failed.push({
          id,
          name: row?.existing.name ?? 'Unknown',
          reason: error?.message || 'Unknown error',
          ...refusalDetails(error),
        });
      }
    }

    return result;
  }

  private async canChooseCompany(mg: EntityManager, opts: DuplicateOptions) {
    const actor = opts.usageReader;
    if (!actor) return !this.editor;
    if (!hasLevel(actor, 'companies', 'reader')) return false;
    const rows = await mg.query(`SELECT 1 FROM users u JOIN roles r ON r.tenant_id=u.tenant_id AND
      (r.id=u.role_id OR EXISTS (SELECT 1 FROM user_roles ur WHERE ur.tenant_id=u.tenant_id AND ur.user_id=u.id AND ur.role_id=r.id))
      WHERE u.tenant_id=$1 AND u.id=$2 AND u.status='enabled' AND (lower(r.role_name)='administrator' OR EXISTS (
        SELECT 1 FROM role_permissions p WHERE p.tenant_id=r.tenant_id AND p.role_id=r.id AND p.resource='companies'
          AND p.level IN ('reader','contributor','member','admin'))) LIMIT 1`, [actor.tenantId,actor.userId]);
    return rows.length > 0;
  }

  private async lockCopy(mg: EntityManager, tenant: string, id: string, opts: DuplicateOptions) {
    await this.itOpsSettings.lockSettingsForWrite(tenant, mg);
    await lockInterfaceWriteScope(mg, tenant, [id], {
      copyShared: true, copyForCompany: !!opts.companyId && opts.copyBindings,
    });
    await lockCopyOwners(mg, tenant, [id]);
    if (opts.usageReader) {
      if (this.editor && opts.copyBindings) await requireLinkScope(mg, opts.usageReader, [id], 'interface_id');
      else await treatmentAccess(mg, opts.usageReader, true);
    } else if (this.editor) throw copyChanged();
    const source = await this.getRepo(mg).findOne({ where: { tenant_id: tenant, id } });
    if (!source) throw new NotFoundException('Interface not found');
    if (!this.editor) await assertSimpleRoutes(mg, tenant, [id]);
    await checkCopyRelays(mg, tenant, [id], !!opts.copyBindings);
    const legs = await readEffectiveLegs(mg, tenant, [id], true);
    const apps = endpointIds(source, legs);
    if (opts.companyId != null && typeof opts.companyId !== 'string') {
      throw interfaceBadRequest('INTERFACE_COMPANY_INVALID', 'company_id must be a company id.');
    }
    if (opts.companyId && !await this.canChooseCompany(mg, opts)) throw moduleRightRequired('companies', 'reader');
    const company = opts.companyId ? await checkCopyCompany(mg, tenant, source, opts.companyId, apps) : null;
    const plan = company && opts.copyBindings ? await planCopyForCompany(mg, tenant, id, company, opts.interfaceInstanceIds, legs) : null;
    const version = (await copyVersions(mg, tenant, [id])).get(id)!;
    const fingerprint = createHash('sha256').update(JSON.stringify([version, opts.usageReader?.userId, plan])).digest('hex');
    return { source, legs, apps, company, plan, fingerprint };
  }

  async previewCopy(id: string, opts: DuplicateOptions) {
    const mg = opts.manager ?? this.repo.manager;
    const sourceId = await this.resolveInterfaceIdentifier(id, mg);
    const { fingerprint, apps } = await this.lockCopy(mg, await this.resolveTenantId(mg), sourceId, opts);
    const companies = await this.canChooseCompany(mg, opts) ? await mg.query(`
      SELECT DISTINCT c.id,c.name FROM application_companies ac JOIN companies c ON c.tenant_id=ac.tenant_id AND c.id=ac.company_id
      WHERE ac.tenant_id=app_current_tenant() AND ac.application_id=ANY($1::uuid[]) ORDER BY c.name,c.id`, [apps]) : [];
    return { fingerprint, companies, complete: !!this.editor };
  }

  async previewDuplicate(id: string, body: { company_id?: unknown; interface_instance_ids?: unknown }, opts?: InterfaceDetailOptions): Promise<CopyForCompanyPlan> {
    const mg = opts?.manager ?? this.repo.manager;
    const sourceId = await this.resolveInterfaceIdentifier(id, mg);
    const { plan, fingerprint } = await this.lockCopy(mg, await this.resolveTenantId(mg), sourceId,
      { ...opts, companyId: body?.company_id, copyBindings: true, interfaceInstanceIds: body?.interface_instance_ids });
    if (!plan) throw interfaceBadRequest('INTERFACE_COMPANY_INVALID', 'company_id must be a company id.');
    return { ...plan, fingerprint };
  }

  /**
   * Duplicate an interface. `companyId`: the copy is restricted to that company (a company of the
   * source or the target), and each binding copied (`copyBindings`) moves onto that company's
   * deployment in its environment, or is left out (`interface-copy-for-company.ts`); `interfaceInstanceIds`
   * limits that copy to the flows it names, and is refused on any other copy. The copy is private: legs and bindings carry their effective
   * values, a shared definition's or configuration's included, and share nothing (`copyFlows`).
   */
  async duplicate(
    id: string, tenantId: string, userId: string | null,
    opts: DuplicateOptions = {},
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg.transaction(manager => this.duplicateLocked(id, tenantId, userId, manager, opts));
  }

  private async duplicateLocked(id: string, tenantId: string, userId: string | null, mg: EntityManager, opts: DuplicateOptions) {
    const repo = this.getRepo(mg);
    const sourceId = await this.resolveInterfaceIdentifier(id, mg);
    const forCompany = opts?.companyId !== undefined && opts.companyId !== null && opts.companyId !== '';
    // A selection of instances limits a copy of the bindings for a company; any other copy takes them all.
    if (opts?.interfaceInstanceIds !== undefined && opts.interfaceInstanceIds !== null && !(forCompany && opts.copyBindings)) {
      throw interfaceBadRequest('INTERFACE_INSTANCE_SELECTION_INVALID',
        'interface_instance_ids applies to a copy of the bindings for a company.', { field: 'interface_instance_ids' });
    }
    const { source, legs, apps, company, plan: bindingPlan, fingerprint } = await this.lockCopy(mg, tenantId, sourceId, opts);
    const series = opts.series;
    if (series && !this.editor) throw copyChanged();
    if (!series && (this.editor || opts.fingerprint !== undefined) && opts.fingerprint !== fingerprint) throw copyChanged();
    const where = { tenant_id: tenantId, interface_id: sourceId };
    const owners = await mg.getRepository(InterfaceOwner).find({ where });
    const destinations = series ? endpointIds(source, legs.map(l => l.id !== series.change.leg ? l : {
      ...l, [series.change.side === 'sources' ? 'source_application_id' : 'target_application_id']: series.change.to,
    })) : apps;
    const restriction = await restrictionKeptFor(mg, tenantId, sourceId, destinations);
    if (!company && this.editor && restriction.total !== restriction.kept.length) throw copyChanged();
    const companies = company ? [company] : restriction.kept;
    const dependencies = await mg.getRepository(InterfaceDependency).find({ where });
    const keyIdentifiers = await mg.getRepository(InterfaceKeyIdentifier).find({ where });
    const links = await mg.getRepository(InterfaceLink).find({ where });
    const dataResidency = await mg.getRepository(InterfaceDataResidency).find({ where });
    const middlewareApps = await this.getMiddlewareRepo(mg).find({ where });

    let newInterfaceId: string | null = null;
    if (!series && source.interface_id) {
      newInterfaceId = `${source.interface_id}-copy`;
      let suffix = 1;
      while (await repo.findOne({ where: { tenant_id: tenantId, interface_id: newInterfaceId } as any })) {
        suffix++;
        newInterfaceId = `${source.interface_id}-copy-${suffix}`;
      }
    }

    // Generate new name
    const language = await languageOf(mg, tenantId, userId, undefined);
    const suffixByLanguage = { en: 'copy', fr: 'copie', de: 'Kopie', es: 'copia' };
    const newName = `${source.name} - ${suffixByLanguage[language]}`;

    // Create the new interface entity
    const newInterface = repo.create({
      tenant_id: tenantId,
      interface_id: newInterfaceId,
      name: series?.name ?? newName,
      business_process_id: source.business_process_id,
      business_purpose: source.business_purpose,
      source_application_id: source.source_application_id,
      target_application_id: source.target_application_id,
      data_category: source.data_category,
      integration_route_type: source.integration_route_type,
      lifecycle: series ? 'proposed' : source.lifecycle,
      overview_notes: source.overview_notes,
      criticality: source.criticality,
      classification_incomplete: source.classification_incomplete,
      impact_of_failure: source.impact_of_failure,
      business_objects: source.business_objects,
      main_use_cases: source.main_use_cases,
      functional_rules: source.functional_rules,
      core_transformations_summary: source.core_transformations_summary,
      error_handling_summary: source.error_handling_summary,
      data_class: source.data_class,
      contains_pii: source.contains_pii,
      pii_description: source.pii_description,
      typical_data: source.typical_data,
      audit_logging: source.audit_logging,
      security_controls_summary: source.security_controls_summary,
    });

    const savedInterface = await repo.save(newInterface);
    await this.readAssignedReference(savedInterface, mg);

    // Copy middleware applications
    if (middlewareApps.length > 0) {
      const mwRepo = this.getMiddlewareRepo(mg);
      const newMwApps = middlewareApps.map((mw) =>
        mwRepo.create({
          tenant_id: tenantId,
          interface_id: savedInterface.id,
          application_id: mw.application_id,
        }),
      );
      await mwRepo.save(newMwApps);
    }

    const legMapping = await copyLegs(mg, tenantId, savedInterface.id, legs,
      await readDeliveryRoutes(mg, tenantId, [sourceId]), series?.change);
    if (series) {
      const current = await readEffectiveLegs(mg, tenantId, [savedInterface.id], true);
      const ends = businessEnds(source, current);
      await repo.update({ tenant_id: tenantId, id: savedInterface.id }, {
        source_application_id: only(ends.sources.values()) ?? source.source_application_id,
        target_application_id: only(ends.targets.values()) ?? source.target_application_id,
      });
      Object.assign(savedInterface, await repo.findOneByOrFail({ tenant_id: tenantId, id: savedInterface.id }));
    }
    await initializeInterfaceRoutes(mg, tenantId, [savedInterface.id]);

    await this.interfaceMappings.cloneInterfaceMappings(sourceId, savedInterface.id, tenantId, userId, {
      manager: mg,
      audit: false,
      legMapping,
    });

    // Copy owners
    if (owners.length > 0) {
      const ownerRepo = mg.getRepository(InterfaceOwner);
      const newOwners = owners.map((o) =>
        ownerRepo.create({
          interface_id: savedInterface.id,
          user_id: o.user_id,
          owner_type: o.owner_type,
        }),
      );
      await ownerRepo.save(newOwners);
    }

    // Copy companies
    if (companies.length > 0) {
      const companyRepo = mg.getRepository(InterfaceCompany);
      const newCompanies = companies.map((companyId) =>
        companyRepo.create({
          interface_id: savedInterface.id,
          company_id: companyId,
        }),
      );
      await companyRepo.save(newCompanies);
    }

    // Copy dependencies
    if (dependencies.length > 0) {
      const depRepo = mg.getRepository(InterfaceDependency);
      const newDeps = dependencies.map((d) =>
        depRepo.create({
          interface_id: savedInterface.id,
          related_interface_id: d.related_interface_id,
          direction: d.direction,
        }),
      );
      await depRepo.save(newDeps);
    }

    // Copy key identifiers
    if (keyIdentifiers.length > 0) {
      const keyRepo = mg.getRepository(InterfaceKeyIdentifier);
      const newKeys = keyIdentifiers.map((k) =>
        keyRepo.create({
          interface_id: savedInterface.id,
          source_identifier: k.source_identifier,
          destination_identifier: k.destination_identifier,
          identifier_notes: k.identifier_notes,
        }),
      );
      await keyRepo.save(newKeys);
    }

    // Copy links
    if (links.length > 0) {
      const linkRepo = mg.getRepository(InterfaceLink);
      const newLinks = links.map((l) =>
        linkRepo.create({
          interface_id: savedInterface.id,
          kind: l.kind,
          description: l.description,
          url: l.url,
        }),
      );
      await linkRepo.save(newLinks);
    }

    // Copy data residency
    if (dataResidency.length > 0) {
      const resRepo = mg.getRepository(InterfaceDataResidency);
      const newResidency = dataResidency.map((r) =>
        resRepo.create({
          interface_id: savedInterface.id,
          country_iso: r.country_iso,
        }),
      );
      await resRepo.save(newResidency);
    }

    const sourceRef = series?.sourceRef ?? randomUUID();
    if (this.editor && opts.copyBindings) {
      await copyUsages(mg, tenantId, [{ source: sourceId, target: savedInterface.id, legs: legMapping,
        change: series?.change, plan: bindingPlan }], legs, userId!, sourceRef);
      await assertDistinctInstances(mg, tenantId, [savedInterface.id]);
    } else if (opts.copyBindings && legMapping.size > 0) {
      await this.copyFlows(mg, tenantId, sourceId, savedInterface.id, legMapping, bindingPlan, !forCompany);
    }

    if (this.editor) await copiedRoutes(mg, tenantId, [savedInterface], userId, sourceRef);
    await this.integratedDocuments.copyInterfaceSpecification(
      sourceId,
      this.buildSourceDescriptor(savedInterface),
      userId,
      { manager: mg },
    );

    // Audit log
    await this.audit.log(
      { table: 'interfaces', recordId: savedInterface.id, action: 'create', before: null, after: savedInterface, userId, sourceRef },
      { manager: mg },
    );

    return savedInterface;
  }

  /**
   * The bindings of a duplicate: one private binding per binding of the source, on the copied leg, with
   * the deployments it names (those of `plan` for a company) and its effective tool, a shared
   * configuration's included; the other environment-specific fields stay empty, the status is proposed.
   * Each flow of the source with a copied binding gets its own copied flow (name, attachment and, with
   * `keepRestriction`, the companies of its own that the copy keeps; lifecycle of the copied interface),
   * so two flows of one attachment stay two; a flow that would keep none of its companies is not copied,
   * nor its bindings (`insertCopiedFlows`). No network link is copied.
   */
  private async copyFlows(
    mg: EntityManager, tenantId: string, sourceId: string, copyId: string,
    legMapping: ReadonlyMap<string, string>, plan: CopyForCompanyPlan | null, keepRestriction: boolean,
  ): Promise<void> {
    const usages = await readEffectiveBindings(mg, tenantId, [sourceId]);
    const flows = await readCopyFlows(mg, tenantId, [sourceId]);
    const byId = new Map(flows.map((flow) => [flow.id, flow]));
    const planned = plan && new Map(plan.bindings.map((entry) => [entry.binding_id, entry]));
    const copies = new Map<string, CopyFlow>();
    const rows = usages.flatMap((usage) => {
      const legId = legMapping.get(usage.interface_leg_id);
      const entry = planned?.get(usage.id);
      if (!legId || (planned && !entry)) throw copyChanged();
      if (entry && !entry.copied) return [];
      if (entry && (!entry.source || !entry.target)) throw copyChanged();
      const from = byId.get(usage.interface_instance_id);
      if (!from) throw copyChanged();
      const key = from.id;
      let copy = copies.get(key);
      if (!copy) {
        copy = {
          id: randomUUID(), interface_id: copyId, environment: usage.environment, name: from.name,
          company_ids: keepRestriction ? from?.company_ids ?? [] : [],
        };
        copies.set(key, copy);
      }
      return [{
        tenant_id: tenantId,
        interface_id: copyId,
        interface_instance_id: copy.id,
        interface_leg_id: legId,
        environment: usage.environment,
        source_instance_id: entry?.source?.id ?? usage.source_instance_id,
        target_instance_id: entry?.target?.id ?? usage.target_instance_id,
        integration_tool_application_id: usage.integration_tool_application_id,
        status: 'proposed',
      }];
    });
    if (!rows.length) return;
    const written = await insertCopiedFlows(mg, tenantId, [...copies.values()]);
    const kept = rows.filter((row) => written.has(row.interface_instance_id));
    if (kept.length) await this.getBindingRepo(mg).insert(kept);
    if (kept.length) await assertDistinctInstances(mg, tenantId, [copyId]);
  }
}

/** The refusal of an interface's delete while it has bindings: the window offers to delete them with it. */
function bindingsRefusal(name: string, total: number): RecordInUseException {
  return new RecordInUseException('INTERFACE_HAS_BINDINGS', 'interface', name,
    [{ type: 'interface_bindings', total }],
    'Cannot delete interface with bindings. Delete its bindings with it, or remove them first.');
}
