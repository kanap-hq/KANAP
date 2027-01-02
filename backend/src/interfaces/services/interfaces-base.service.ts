import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EntityManager, In, Raw, Repository } from 'typeorm';
import { InterfaceEntity } from '../interface.entity';
import { InterfaceLeg } from '../interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interface-middleware-application.entity';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import type { EffectiveBinding } from '../interface-usage-read';
import { Application } from '../../applications/application.entity';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { resolveOfferedCatalogCode } from '../../it-ops-settings/catalog-resolve';
import { highestClassification, resolveClassificationOption } from '../../it-ops-settings/classification-catalog';
import { isScopeUserId, resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { moduleRightRequired } from '../../auth/module-right-required';
import type { TenantRequest } from '../../common/decorators/tenant.decorator';
import { hasLevel } from '../../common/relations/relations-access';
import { withholdServer } from '../interface-jobs';

/** The trigger, the pattern or the format nobody chose on a leg: these columns refuse null there. */
export const LEG_VALUE_NOT_SET = '';

/** The leg as the API answers it. A value nobody chose is null. */
export function publicLeg(leg: InterfaceLeg) {
  const { id, tenant_id, interface_id, leg_type, from_role, to_role, trigger_type,
    integration_pattern, data_format, job_name, order_index, created_at, updated_at } = leg;
  return { id, tenant_id, interface_id, leg_type, from_role, to_role, trigger_type: trigger_type || null,
    integration_pattern: integration_pattern || null, data_format: data_format || null, job_name, order_index, created_at, updated_at };
}

/** Preserve historical anomalies, without sending a key that could only resolve outside this tenant. */
export function usageResponse(row: EffectiveBinding) {
  const source = row.source_application_name == null ? null : row.source_deployment;
  const target = row.target_application_name == null ? null : row.target_deployment;
  return {
    ...row,
    // This answer does not know the reader's right on the infrastructure: a server stays unnamed.
    jobs: row.jobs.map((job) => withholdServer(job, false)),
    interface_leg_id: row.leg_type ? row.interface_leg_id : null,
    source_instance_id: source?.id ?? null, target_instance_id: target?.id ?? null,
    source_application_id: source?.application_id ?? null, target_application_id: target?.application_id ?? null,
    source_deployment: source, target_deployment: target,
  };
}

/**
 * Route types for interfaces.
 */
export const ROUTE_TYPES = ['direct', 'via_middleware'] as const;

/**
 * Environment values for interfaces.
 */
export const ENVIRONMENTS = ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'] as const;

export type EnvironmentValue = (typeof ENVIRONMENTS)[number];
export type Lifecycle = string;
export type Criticality = string;
export type RouteType = (typeof ROUTE_TYPES)[number];

/**
 * Common options for service methods.
 */
export interface ServiceOpts {
  manager?: EntityManager;
  /** The person the answer is for, when the call has no usage reader: their rights on the linked modules. */
  reader?: Pick<TenantRequest, 'permissions' | 'isAdmin'>;
}

/** Only the server composes this context. Public routes pass the request manager alone. */
export type InterfaceUsageReader = Pick<TenantRequest, 'tenantId' | 'userId' | 'permissions' | 'isAdmin'>;
export type InterfaceDetailOptions = ServiceOpts & { usageReader?: InterfaceUsageReader };

/**
 * Whether the person of a call reads the business processes: the process of an interface is named,
 * sorted, filtered and changed by their readers only. A call for nobody (a copy, an import) does.
 */
export function readsBusinessProcesses(opts?: InterfaceDetailOptions): boolean {
  const reader = opts?.usageReader ?? opts?.reader;
  return !reader || hasLevel(reader, 'business_processes', 'reader');
}

/** An interface as the person of the call reads it: a process they cannot read is `business_process_hidden`, without id or name. */
export function withReadableProcess<T extends { business_process_id: string | null }>(row: T, opts?: InterfaceDetailOptions): T {
  if (!row.business_process_id || readsBusinessProcesses(opts)) return row;
  return { ...row, business_process_id: null, ...('business_process_name' in row ? { business_process_name: null } : {}), business_process_hidden: true };
}

export async function assertInterfaceUsageReader(manager: EntityManager, reader: InterfaceUsageReader) {
  const [scope] = await manager.query('SELECT app_current_tenant() AS tenant_id');
  if (!reader.tenantId || scope.tenant_id !== reader.tenantId || !isScopeUserId(reader.userId)
      || !hasLevel(reader, 'applications', 'reader')
      || await resolveBusinessContributorScopeForUser({ ...reader, manager }, 'applications', 'reader')) {
    throw moduleRightRequired('applications', 'reader');
  }
}

/**
 * Replaces the legs of an interface by the default legs of its route, their trigger, pattern and format not set
 * (`LEG_VALUE_NOT_SET`); returns the new legs. The legs' foreign keys remove their bindings.
 */
export async function replaceDefaultLegs(
  legRepo: Repository<InterfaceLeg>,
  intf: Pick<InterfaceEntity, 'id' | 'tenant_id' | 'integration_route_type'>,
): Promise<InterfaceLeg[]> {
  // Clear any existing legs for safety
  await legRepo.delete({ tenant_id: intf.tenant_id, interface_id: intf.id });

  const leg = (leg_type: InterfaceLeg['leg_type'], from_role: string, to_role: string, order_index: number) => legRepo.create({
    tenant_id: intf.tenant_id,
    interface_id: intf.id,
    leg_type,
    from_role,
    to_role,
    trigger_type: LEG_VALUE_NOT_SET,
    integration_pattern: LEG_VALUE_NOT_SET,
    data_format: LEG_VALUE_NOT_SET,
    job_name: null,
    order_index,
  });
  const legs = (intf.integration_route_type as RouteType) === 'via_middleware'
    ? [leg('extract', 'source', 'middleware', 1), leg('transform', 'middleware', 'middleware', 2), leg('load', 'middleware', 'target', 3)]
    : [leg('direct', 'source', 'target', 1)];
  return legRepo.save(legs);
}

/**
 * Base class with shared utilities for interface services.
 */
export abstract class InterfacesBaseService {
  constructor(
    protected readonly repo: Repository<InterfaceEntity>,
    protected readonly legs: Repository<InterfaceLeg>,
    protected readonly middlewareApps: Repository<InterfaceMiddlewareApplication>,
    protected readonly apps: Repository<Application>,
    protected readonly bindings: Repository<InterfaceBinding>,
    protected readonly itOpsSettings: ItOpsSettingsService,
  ) {}

  protected getRepo(manager?: EntityManager): Repository<InterfaceEntity> {
    return manager ? manager.getRepository(InterfaceEntity) : this.repo;
  }

  protected getBindingRepo(manager?: EntityManager): Repository<InterfaceBinding> {
    return manager ? manager.getRepository(InterfaceBinding) : this.bindings;
  }

  protected getAppRepo(manager?: EntityManager): Repository<Application> {
    return manager ? manager.getRepository(Application) : this.apps;
  }

  protected getLegRepo(manager?: EntityManager): Repository<InterfaceLeg> {
    return manager ? manager.getRepository(InterfaceLeg) : this.legs;
  }

  protected getMiddlewareRepo(manager?: EntityManager): Repository<InterfaceMiddlewareApplication> {
    return manager ? manager.getRepository(InterfaceMiddlewareApplication) : this.middlewareApps;
  }

  protected getManager(opts?: ServiceOpts): EntityManager {
    return opts?.manager ?? this.repo.manager;
  }

  protected normalizeEnum<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
    const normalized = String(value || '').trim().toLowerCase();
    if (!allowed.includes(normalized as T)) {
      throw new BadRequestException(`Invalid ${label} "${value}"`);
    }
    return normalized as T;
  }

  protected normalizeRequiredText(value: unknown, label: string): string {
    const text = String(value ?? '').trim();
    if (!text) {
      throw new BadRequestException(`${label} is required`);
    }
    return text;
  }

  protected normalizeNullable(value: unknown): string | null {
    if (value == null) return null;
    const text = String(value).trim();
    return text.length === 0 ? null : text;
  }

  protected async resolveInterfaceIdentifier(identifier: string, manager?: EntityManager): Promise<string> {
    const normalized = String(identifier || '').trim();
    if (!normalized) throw new NotFoundException('Interface not found');

    const uuidMatch = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized);
    const referenceMatch = normalized.match(/^(INT-\d+)(?:-.+)?$/i);
    const mg = manager ?? this.repo.manager;

    if (uuidMatch) {
      const rows: Array<{ id: string }> = await mg.query(
        `SELECT id::text AS id FROM interfaces WHERE tenant_id = app_current_tenant() AND id = $1 LIMIT 1`,
        [normalized],
      );
      if (rows[0]?.id) return rows[0].id;
    }

    if (referenceMatch) {
      const rows: Array<{ id: string }> = await mg.query(
        `SELECT id::text AS id FROM interfaces WHERE tenant_id = app_current_tenant() AND upper(interface_reference) = upper($1) LIMIT 1`,
        [referenceMatch[1]],
      );
      if (rows[0]?.id) return rows[0].id;
    }

    const rows: Array<{ id: string }> = await mg.query(
      `SELECT id::text AS id
       FROM interfaces
       WHERE tenant_id = app_current_tenant() AND upper(COALESCE(interface_id, '')) = upper($1)
       LIMIT 1`,
      [normalized],
    );
    const id = rows[0]?.id;
    if (!id) throw new NotFoundException('Interface not found');
    return id;
  }

  protected normalizeEnvironment(value: unknown): EnvironmentValue {
    const raw = String(value ?? '').trim().toLowerCase();
    const normalized = raw || 'prod';
    if (!ENVIRONMENTS.includes(normalized as EnvironmentValue)) {
      throw new BadRequestException(`Invalid environment "${value}"`);
    }
    return normalized as EnvironmentValue;
  }

  protected normalizeLifecycleFilters(value: unknown, allowed: string[]): Lifecycle[] {
    const items: string[] = Array.isArray(value)
      ? (value as any[]).map((v) => String(v ?? '')).filter(Boolean)
      : typeof value === 'string'
        ? value.split(',')
        : [];
    const normalized = items
      .map((item) => String(item || '').trim().toLowerCase())
      .filter((item): item is Lifecycle => allowed.includes(item));
    if (normalized.length > 0) return normalized;
    if (allowed.includes('active')) return ['active'];
    return allowed.length > 0 ? [allowed[0]] : ['active'];
  }

  protected async normalizeDataClass(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    existing?: string | null,
  ): Promise<string | null> {
    const catalog = await this.itOpsSettings.getClassificationCatalog(tenantId, { manager });
    const code = resolveClassificationOption(value, catalog.dataClasses, existing);
    if (value != null && String(value).trim() && code === null) {
      throw new BadRequestException(`Invalid data_class "${value}"`);
    }
    return code;
  }

  protected async normalizeCriticality(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    existing?: string | null,
  ): Promise<string | null> {
    const catalog = await this.itOpsSettings.getClassificationCatalog(tenantId, { manager });
    const code = resolveClassificationOption(value, catalog.businessCriticalityLevels, existing);
    if (value != null && String(value).trim() && code === null) {
      throw new BadRequestException(`Invalid criticality "${value}"`);
    }
    return code;
  }

  /**
   * The type and the data category of an interface, both optional: an empty value is stored as null.
   * They follow rule P7 (`resolveOfferedCatalogCode`): a retired value, or one the catalog does not
   * know, only on the interface that already holds it (`held`).
   */
  protected async normalizeOptionalCatalogCode(
    value: unknown,
    list: 'interfaceTypes' | 'interfaceDataCategories',
    tenantId: string,
    manager?: EntityManager,
    held?: string | null,
  ): Promise<string | null> {
    if (!String(value ?? '').trim()) return null;
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    const what = list === 'interfaceTypes' ? 'interface type' : 'data category';
    return resolveOfferedCatalogCode(value, settings[list] || [], { held, what, list });
  }

  protected normalizeRouteType(value: unknown): RouteType {
    return this.normalizeEnum(value, ROUTE_TYPES, 'integration_route_type');
  }

  protected parseBoolean(value: unknown): boolean {
    if (typeof value === 'boolean') return value;
    if (value == null) return false;
    const normalized = String(value).trim().toLowerCase();
    if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
    if (['false', '0', 'no', 'n'].includes(normalized)) return false;
    return Boolean(value);
  }

  protected async ensureApplication(id: string, manager?: EntityManager) {
    const repo = this.getAppRepo(manager);
    const app = await repo.findOne({ where: { id, tenant_id: Raw((column) => `${column} = app_current_tenant()`) } });
    if (!app) throw new BadRequestException('Application not found');
    return app;
  }

  protected computeDefaultLifecycle(source: Application, target: Application): Lifecycle {
    // If both apps are active, default to active; otherwise proposed to keep changes explicit.
    const bothActive = String(source.lifecycle) === 'active' && String(target.lifecycle) === 'active';
    return (bothActive ? 'active' : 'proposed') as Lifecycle;
  }

  protected async computeDefaultCriticality(
    source: Application,
    target: Application,
    tenantId: string,
    manager?: EntityManager,
  ): Promise<{ code: string | null; incomplete: boolean }> {
    const catalog = await this.itOpsSettings.getClassificationCatalog(tenantId, { manager });
    return highestClassification(
      [source.criticality, target.criticality],
      catalog.businessCriticalityLevels,
    );
  }

  protected async normalizeLifecycle(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    fallback?: string,
    held?: string | null,
  ): Promise<Lifecycle> {
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    const allowed = (settings.lifecycleStates || []).map((item) => item.code);
    const fallbackCode = this.pickLifecycleFallback(fallback ?? 'active', allowed);
    if (value === undefined || value === null || String(value).trim() === '') {
      return fallbackCode;
    }
    return resolveOfferedCatalogCode(value, settings.lifecycleStates || [], { held, what: 'lifecycle', list: 'lifecycleStates' }) as Lifecycle;
  }

  protected pickLifecycleFallback(candidate: string, allowed: string[]): string {
    const normalized = String(candidate || '').trim().toLowerCase();
    if (normalized && allowed.includes(normalized)) {
      return normalized;
    }
    if (allowed.includes('active')) {
      return 'active';
    }
    return allowed[0] || 'active';
  }

  /** A leg's trigger, pattern or format: an empty value is stored as not set. */
  protected async normalizeLegEnum(
    value: unknown,
    tenantId: string,
    settingsKey: 'interfaceTriggerTypes' | 'interfacePatterns' | 'interfaceFormats',
    label: string,
    manager?: EntityManager,
    held?: unknown[] | null,
  ): Promise<string> {
    if (!String(value ?? '').trim()) return LEG_VALUE_NOT_SET;
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    return resolveOfferedCatalogCode(value, settings[settingsKey] || [], { held, what: label.replace(/_/g, ' '), list: String(settingsKey) });
  }

  protected parseInclude(raw: any): Set<string> {
    const includeRaw = Array.isArray(raw) ? raw.join(',') : String(raw ?? '').trim();
    return new Set(includeRaw.split(',').map((s) => s.trim()).filter(Boolean));
  }

  protected async createDefaultLegs(intf: InterfaceEntity, tenantId: string, manager?: EntityManager) {
    await replaceDefaultLegs(this.getLegRepo(manager), { ...intf, tenant_id: tenantId });
  }

  protected async syncMiddlewareApplications(
    intf: InterfaceEntity,
    middlewareApplicationIds: string[] | undefined,
    manager?: EntityManager,
  ) {
    const repo = this.getMiddlewareRepo(manager);
    await repo.delete({ tenant_id: intf.tenant_id, interface_id: intf.id });
    const ids = Array.from(new Set((middlewareApplicationIds || []).map((id) => String(id).trim().toLowerCase()).filter(Boolean)));
    if (ids.length === 0) return;
    const known = await this.getAppRepo(manager).countBy({ tenant_id: intf.tenant_id, id: In(ids) });
    if (known !== ids.length) throw new BadRequestException('Application not found');
    const rows = ids.map((application_id) =>
      repo.create({
        tenant_id: intf.tenant_id,
        interface_id: intf.id,
        application_id,
      }),
    );
    await repo.save(rows);
  }

  protected async resolveTenantId(manager: EntityManager): Promise<string> {
    const res = await manager.query(`SELECT current_setting('app.current_tenant', true) AS tenant_id`);
    const id = res?.[0]?.tenant_id;
    if (!id) throw new Error('Tenant not resolved');
    return id;
  }
}
