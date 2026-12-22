import { requireLinkScope, requireNetworkAccess, treatmentAccess } from './interface-treatment-reuse';
import { lockLinkPaths } from './interface-duplicates';
import { assertLegacyStructure, assertSingleOccurrences } from '../interfaces/interface-legacy-route';
import { dropUnboundMessageLists } from '../interfaces/interface-messages';
import { releaseUpstreams } from './interface-occurrence-plan';
import { BadRequestException, ConflictException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { takenRefusal } from '../common/duplicate-name';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Raw, Repository } from 'typeorm';
import { InterfaceBinding } from './interface-binding.entity';
import { InterfaceEntity } from '../interfaces/interface.entity';
import { InterfaceLeg } from '../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../interfaces/interface-middleware-application.entity';
import { AppInstance } from '../app-instances/app-instance.entity';
import { Application } from '../applications/application.entity';
import { AuditService, type AuditSourceOptions } from '../audit/audit.service';
import { ItOpsSettingsService, type ItOpsSettings } from '../it-ops-settings/it-ops-settings.service';
import { resolveCatalogCode, resolveOfferedCatalogCode } from '../it-ops-settings/catalog-resolve';
import { interfaceBadRequest } from '../interfaces/interface-companies';
import { applicationConflict } from '../applications/application-rules';
import { InterfaceConnectionLink } from '../interface-connection-links/interface-connection-link.entity';
import { Connection } from '../connections/connection.entity';
import { assertBindingInRule, bindingDeploymentChoices, lockBindingWrite, readRuleWorld, type BindingDeploymentChoices, type BindingRulePath } from './binding-rule';
import { runnerWouldLoseEndpoint } from '../interfaces/interface-treatment';
import { readEffectiveBindings, readEffectiveLegs, type EffectiveBinding } from '../interfaces/interface-usage-read';
import { definitionCellBlockers } from './interface-sharing-rule';
import { PATH_MESSAGES, refusalKeys, relayConflicts, type PathBinding, type RelayStep } from './interface-path-rule';
import { assertInterfaceUsageReader, usageResponse, type InterfaceDetailOptions, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { readLegDeploymentChoices, type LegDeploymentContext } from './leg-deployment-choices';
import { connectionLinkUsagesSql, readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import type { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import { connectionLinkEntries, readConnectionLinks, writeConnectionLinkEffects } from './connection-link-effects';

import { normalizeBindingLifecycle, type BindingLifecycle } from '../interfaces/usage-lifecycle';
export { normalizeBindingLifecycle };

function pickLifecycleFallback(candidate: string, allowed: string[]): string {
  const normalized = String(candidate || '').trim().toLowerCase();
  if (normalized && allowed.includes(normalized)) {
    return normalized;
  }
  if (allowed.includes('active')) return 'active';
  return allowed[0] || 'active';
}

/** The status of a binding: a catalog lifecycle, `fallback` when empty. */
export function normalizeBindingStatus(
  value: unknown,
  settings: ItOpsSettings,
  fallback: string = 'proposed',
  held?: string | null,
): BindingLifecycle {
  const allowed = (settings.lifecycleStates || []).map((item) => item.code);
  const fallbackCode = pickLifecycleFallback(fallback, allowed);
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallbackCode;
  }
  // A no-op keeps the historical spelling, including enabled and paused.
  if (held && normalizeBindingLifecycle(value) === normalizeBindingLifecycle(held)) return held;
  // Rule P7: a retired state only on the binding that holds it.
  return resolveOfferedCatalogCode(normalizeBindingLifecycle(value), settings.lifecycleStates || [], { held, what: 'status', list: 'lifecycleStates' });
}

/** Validate a legacy reuse against the catalog without rewriting the configuration's historical code. */
export function legacySharedStatus(value: string | null, settings: ItOpsSettings, held?: unknown): string {
  resolveOfferedCatalogCode(normalizeBindingLifecycle(value), settings.lifecycleStates || [], {
    held: held ? normalizeBindingLifecycle(held) : undefined, what: 'status', list: 'lifecycleStates',
  });
  return value!;
}

export function normalizeBindingText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text.length === 0 ? null : text;
}

/** Rule P7: a retired mode, or one the catalog does not know, only on the binding that holds it. */
export function normalizeBindingAuthMode(value: unknown, settings: ItOpsSettings, held?: string | null): string | null {
  if (value == null || value === '') return null;
  const code = String(value || '').trim();
  if (!code) return null;
  return resolveOfferedCatalogCode(code, settings.interfaceAuthModes || [], { held, what: 'authentication mode', list: 'interfaceAuthModes' });
}

const TEXT_VALUES = ['source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name', 'monitoring_url', 'env_notes'] as const;

/**
 * T24: a PATCH of a binding that uses a shared configuration never changes it. A technical value, the
 * status, the tool or a deployment sent with a value other than the effective one: 400
 * `INTERFACE_BINDING_SHARED`, as the interface instance commands answer. Values compare as the private
 * write normalizes them; an empty status keeps the held one, as it does on a private binding.
 */
async function assertSharedConfigurationKept(mg: EntityManager, binding: InterfaceBinding, payload: any, settings: ItOpsSettings) {
  const [config] = await mg.query(
    'SELECT * FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', [binding.tenant_id, binding.shared_config_id],
  );
  if (!config) throw bindingShared();
  const sent = (field: string) => payload[field] !== undefined;
  const id = (value: unknown) => (value ? String(value).toLowerCase() : null);
  // A catalog value: the held one as stored, or one resolving to the same code.
  const differs = (value: unknown, held: string | null, resolve: (text: string) => string | null) => {
    const text = normalizeBindingText(value);
    return text !== held && (text === null || held === null || resolve(text) !== resolve(held));
  };
  const changed = TEXT_VALUES.some((field) => sent(field) && normalizeBindingText(payload[field]) !== config[field])
    || (sent('authentication_mode') && differs(payload.authentication_mode, config.authentication_mode,
      (text) => resolveCatalogCode(text, settings.interfaceAuthModes || [])))
    || (normalizeBindingText(payload.status) !== null && differs(payload.status, binding.status,
      (text) => resolveCatalogCode(normalizeBindingLifecycle(text), settings.lifecycleStates || [])))
    || (sent('integration_tool_application_id') && id(payload.integration_tool_application_id) !== config.integration_tool_application_id)
    || (['source_instance_id', 'target_instance_id'] as const).some((field) => payload[field] && id(payload[field]) !== binding[field]);
  if (changed) throw bindingShared();
}

/** 400 `INTERFACE_BINDING_SHARED`: the values and the network links of a binding that uses a shared configuration are its configuration's. */
export const bindingShared = () =>
  interfaceBadRequest('INTERFACE_BINDING_SHARED', 'This binding uses a shared configuration. Change the configuration instead.');

/**
 * A legacy write names an attachment, not an instance. Never infer a choice from a free cell:
 * with several instances even the last free one needs an explicit choice. All occupied is a collision.
 */
async function rulePath(
  mg: EntityManager, parents: Awaited<ReturnType<typeof lockInterfaceInstances>>, tenantId: string, userId: string | null,
  interfaceId: string, legId: string, environment: string | null,
): Promise<BindingRulePath> {
  const candidates = parents.candidates(interfaceId, environment);
  const held: { id: string }[] = await mg.query(
    `SELECT interface_instance_id AS id FROM interface_bindings
      WHERE tenant_id = $1 AND interface_id = $2 AND interface_leg_id = $3 AND ($4::text IS NULL OR environment = $4)`,
    [tenantId, interfaceId, legId, environment],
  );
  const taken = new Set(held.map((row) => row.id));
  const free = candidates.filter((row) => !taken.has(row.id));
  if (environment && taken.size && !free.length) throw bindingTaken(environment);
  if (!environment || candidates.length > 1) {
    const restricted = userId && await resolveBusinessContributorScopeForUser({ manager: mg, userId, tenantId }, 'applications');
    throw new ConflictException({
      code: 'INTERFACE_INSTANCE_CHOICE_REQUIRED',
      message: environment ? 'Several flows of this interface use this environment. Choose the flow.'
        : 'The deployments use different environments. Choose the flow.',
      params: environment ? { environment } : {},
      interface_instances: restricted ? [] : free,
    });
  }
  return free.length ? { interface_instance_id: free[0].id } : { restriction: [] };
}

function checkEnvironment(payload: Record<string, unknown>, environment: string) {
  if (payload.environment !== undefined && String(payload.environment).trim().toLowerCase() !== environment) {
    throw interfaceBadRequest('INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', 'The environment does not match the flow.', { environment });
  }
}

/** 409 `INTERFACE_BINDING_PREVIEW_REQUIRED`: other deployments for a cell between environments. */
const previewRequired = () =>
  applicationConflict('INTERFACE_BINDING_PREVIEW_REQUIRED', 'This change crosses environments. Preview it before applying it.', {});

/** No instance of this attachment has a free cell on the leg. */
function bindingTaken(environment: string) {
  return takenRefusal(HttpStatus.BAD_REQUEST, 'Binding already exists for this leg and environment', {
    code: 'INTERFACE_BINDING_TAKEN', params: { environment },
  });
}

/** The legacy response has no internal parent or sharing keys. */
function bindingResponse(binding: InterfaceBinding) {
  const { interface_instance_id, shared_config_id, shared_leg_id, is_private, trigger_type, integration_pattern, produced_format, result_name, job_runner_instance_id, job_runner_asset_id, ...response } = binding;
  return response;
}

/** Only the fields of the historical list, even when the effective values come from a shared owner. */
function publicBinding(effective: EffectiveBinding) {
  const row = usageResponse(effective);
  // Both deployments are in this tenant here. Only an application it cannot resolve loses its id.
  const named = (deployment: EffectiveBinding['source_deployment'], application: string | null) =>
    deployment && (application == null ? { ...deployment, application_id: null } : deployment);
  return {
    id: row.id, interface_id: row.interface_id, interface_leg_id: row.interface_leg_id,
    leg_type: row.leg_type, order_index: row.order_index, environment: row.environment,
    source_instance_id: effective.source_instance_id, target_instance_id: effective.target_instance_id,
    status: normalizeBindingLifecycle(row.status),
    source_endpoint: row.source_endpoint, target_endpoint: row.target_endpoint,
    trigger_details: row.trigger_details, env_job_name: row.env_job_name,
    authentication_mode: row.authentication_mode, monitoring_url: row.monitoring_url, env_notes: row.env_notes,
    integration_tool_application_id: row.integration_tool_application_id,
    created_at: row.created_at, updated_at: row.updated_at,
    source_application_id: row.source_application_id, target_application_id: row.target_application_id,
    source_deployment: named(effective.source_deployment, row.source_application_id),
    target_deployment: named(effective.target_deployment, row.target_application_id),
    out_of_rule: row.out_of_rule, out_of_rule_sides: row.out_of_rule_sides,
  };
}

type LegDeploymentOptions = { manager: EntityManager; usageReader: InterfaceUsageReader; context: LegDeploymentContext };

function linkResponse({ shared_config_id, private_binding, ...link }: InterfaceConnectionLink) {
  return link;
}

type WriteOptions = InterfaceDetailOptions & { audit?: AuditSourceOptions };

/** A network link of a binding, as the historical list gives it (stored risk values). */
export type BindingLink = {
  id: string;
  interface_binding_id: string;
  connection_id: string;
  notes: string | null;
  connection: {
    id: string; connection_reference: string; name: string; topology: string; lifecycle: string;
    criticality: string; data_class: string; contains_pii: boolean;
  };
};
export type TargetBindingLinkOptions = { manager?: EntityManager; usageReader: InterfaceUsageReader };
export type TargetBindingLinks = {
  items: Array<BindingLink & { owner: 'binding' | 'shared_config'; shared_config_id: string | null; usage_count: number }>;
  withheld: 'infrastructure' | null;
};

@Injectable()
export class InterfaceBindingsService {
  constructor(
    @InjectRepository(InterfaceBinding) private readonly repo: Repository<InterfaceBinding>,
    @InjectRepository(InterfaceEntity) private readonly interfaces: Repository<InterfaceEntity>,
    @InjectRepository(InterfaceLeg) private readonly legs: Repository<InterfaceLeg>,
    @InjectRepository(InterfaceMiddlewareApplication)
    private readonly middlewareApps: Repository<InterfaceMiddlewareApplication>,
    @InjectRepository(AppInstance) private readonly instances: Repository<AppInstance>,
    @InjectRepository(Application) private readonly applications: Repository<Application>,
    private readonly audit: AuditService,
    private readonly itOpsSettings: ItOpsSettingsService,
  ) {}

  private getRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(InterfaceBinding) : this.repo;
  }

  private getInterfaceRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(InterfaceEntity) : this.interfaces;
  }

  private getLegRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(InterfaceLeg) : this.legs;
  }

  private getMiddlewareRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(InterfaceMiddlewareApplication) : this.middlewareApps;
  }

  private getInstanceRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(AppInstance) : this.instances;
  }

  private getApplicationRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(Application) : this.applications;
  }

  private getLinkRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(InterfaceConnectionLink) : this.repo.manager.getRepository(InterfaceConnectionLink);
  }

  // Status is stored as a lifecycle string on the binding
  private normalizeStatus(value: unknown, settings: ItOpsSettings, fallback: string = 'proposed', held?: string | null): BindingLifecycle {
    return normalizeBindingStatus(value, settings, fallback, held);
  }

  private normalizeNullable(value: unknown): string | null {
    return normalizeBindingText(value);
  }

  private normalizeAuthMode(value: unknown, settings: ItOpsSettings, held?: string | null): string | null {
    return normalizeBindingAuthMode(value, settings, held);
  }

  private async ensureInterface(id: string, manager?: EntityManager) {
    const repo = this.getInterfaceRepo(manager);
    const entity = await repo.findOne({ where: { id, tenant_id: Raw((column) => `${column} = app_current_tenant()`) } });
    if (!entity) throw new NotFoundException('Interface not found');
    return entity;
  }

  private async ensureLeg(id: string, interfaceId: string, tenantId: string, manager: EntityManager) {
    const repo = this.getLegRepo(manager);
    const leg = await repo.findOne({ where: { id, tenant_id: tenantId, interface_id: interfaceId } });
    if (!leg) throw new BadRequestException('Interface leg not found');
    return leg;
  }

  private async deployments(sourceId: string, targetId: string, tenantId: string, mg: EntityManager) {
    const rows = await this.getInstanceRepo(mg).findBy({ tenant_id: tenantId, id: In([sourceId, targetId]) });
    const sourceDeployment = rows.find((row) => row.id === sourceId.toLowerCase());
    const targetDeployment = rows.find((row) => row.id === targetId.toLowerCase());
    if (!sourceDeployment || !targetDeployment) throw new BadRequestException('App instance not found');
    return { sourceDeployment, targetDeployment };
  }

  private async ensureIntegrationTool(id: string, tenantId: string, manager: EntityManager) {
    const app = await this.getApplicationRepo(manager).findOne({ where: { id, tenant_id: tenantId } });
    if (!app) throw new BadRequestException('Integration tool application not found');
    return app;
  }

  private async lockExisting(mg: EntityManager, bindingId: string, payload?: any) {
    const [found] = await mg.query(
      `SELECT tenant_id, interface_id FROM interface_bindings
        WHERE tenant_id = app_current_tenant() AND id = $1`, [bindingId],
    );
    if (!found) throw new NotFoundException('Binding not found');
    const parents = await lockBindingWrite(mg, found.tenant_id, found.interface_id, bindingId, payload);
    // Apply patches to the row as it stands after the wait, including unrelated changes.
    const existing = await this.getRepo(mg).findOne({
      where: { tenant_id: found.tenant_id, id: bindingId, interface_id: found.interface_id },
    });
    if (!existing) throw new NotFoundException('Binding not found');
    return { existing, parents };
  }

  /**
   * The bindings of an interface, each with its source and target deployments named (`source_deployment`,
   * `target_deployment`: id, application and the pieces of the label) and whether it breaks rule I3
   * (`out_of_rule`, `out_of_rule_sides`: a binding stored before the rule, flagged and never changed).
   */
  async list(interfaceId: string, opts?: InterfaceDetailOptions) {
    const mg = opts?.manager ?? this.repo.manager;
    if (opts?.usageReader) await assertInterfaceUsageReader(mg, opts.usageReader);
    const intf = await this.ensureInterface(interfaceId, mg);
    if (!opts?.usageReader) await assertSingleOccurrences(mg, intf.tenant_id, [intf.id]);
    const local = opts?.usageReader ? await readEffectiveLegs(mg, intf.tenant_id, [intf.id], true) : [];
    const rows = await readEffectiveBindings(mg, intf.tenant_id, [intf.id], new Map(local.map(l => [l.id, l])));
    if (opts?.usageReader) return { items: rows.map(usageResponse) };
    // The historical inner joins required a local leg and two deployments of this tenant, but no parent.
    return { items: rows.filter((row) => row.leg_type && row.source_deployment && row.target_deployment).map(publicBinding) };
  }

  /**
   * The deployments a binding of the interface may name (`GET /interfaces/:id/binding-deployments`), by
   * environment: the source's and the target's that keep rule I3, and every deployment of its
   * middleware applications, each with the pieces of its label (`binding-rule.ts`).
   */
  deploymentChoices(interfaceId: string, opts: LegDeploymentOptions): ReturnType<typeof readLegDeploymentChoices>;
  deploymentChoices(interfaceId: string, opts?: { manager?: EntityManager }): Promise<{ items: BindingDeploymentChoices[] }>;
  async deploymentChoices(interfaceId: string, opts?: LegDeploymentOptions | { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    if (opts && 'usageReader' in opts) await assertInterfaceUsageReader(mg, opts.usageReader);
    const intf = await this.ensureInterface(interfaceId, mg);
    await assertSingleOccurrences(mg, intf.tenant_id, [intf.id]);
    const middleware = await this.getMiddlewareRepo(mg).find({ where: { interface_id: intf.id, tenant_id: intf.tenant_id } });
    const middlewareIds = Array.from(new Set(middleware.map((row) => row.application_id)));
    const world = await readRuleWorld(mg, intf.tenant_id, [intf.id], middlewareIds);
    const ruled = world.interfaces.get(intf.id);
    if (opts && 'usageReader' in opts) {
      if (!ruled) throw new NotFoundException('Interface not found');
      return readLegDeploymentChoices(mg, intf, world, ruled, middlewareIds, opts.context);
    }
    return { items: ruled ? bindingDeploymentChoices(world, ruled, middlewareIds) : [] };
  }

  async create(
    interfaceId: string,
    payload: any,
    tenantId: string,
    userId: string | null,
    opts?: WriteOptions,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = this.getRepo(mg);
    if (!payload || typeof payload !== 'object') throw new BadRequestException('Body is required');
    if (!tenantId) throw new BadRequestException('Tenant context is required');

    if (!payload.interface_leg_id) throw new BadRequestException('interface_leg_id is required');
    if (!payload.source_instance_id) throw new BadRequestException('source_instance_id is required');
    if (!payload.target_instance_id) throw new BadRequestException('target_instance_id is required');

    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, mg);
    const parents = await lockBindingWrite(mg, tenantId, interfaceId, null, payload);
    const targetInterface = await this.ensureInterface(interfaceId, mg);
    const leg = await this.ensureLeg(payload.interface_leg_id, interfaceId, tenantId, mg);
    const { sourceDeployment, targetDeployment } = await this.deployments(
      payload.source_instance_id, payload.target_instance_id, tenantId, mg,
    );
    await this.validateInstanceAlignment(targetInterface, leg, sourceDeployment, targetDeployment, mg);
    const environment = sourceDeployment.environment;
    const mixed = environment !== targetDeployment.environment;
    if (!mixed) checkEnvironment(payload, environment);
    const path = await rulePath(mg, parents, tenantId, userId, targetInterface.id, leg.id, mixed ? null : environment);
    await assertBindingInRule(mg, tenantId, targetInterface.id, leg, {
      source_instance_id: sourceDeployment.id, target_instance_id: targetDeployment.id, environment,
    }, path);
    await this.assertPathCell(mg, targetInterface, leg, 'interface_instance_id' in path ? path.interface_instance_id : undefined, { id: 'new', interface_leg_id: leg.id, source: sourceDeployment, target: targetDeployment });

    const binding = repo.create({
      tenant_id: tenantId,
      interface_id: interfaceId,
      interface_leg_id: leg.id,
      environment,
      source_instance_id: sourceDeployment.id,
      target_instance_id: targetDeployment.id,
      source_endpoint: this.normalizeNullable(payload.source_endpoint),
      target_endpoint: this.normalizeNullable(payload.target_endpoint),
      trigger_details: this.normalizeNullable(payload.trigger_details),
      env_job_name: this.normalizeNullable(payload.env_job_name),
      authentication_mode: this.normalizeAuthMode(payload.authentication_mode, settings),
      monitoring_url: this.normalizeNullable(payload.monitoring_url),
      env_notes: this.normalizeNullable(payload.env_notes),
      status: this.normalizeStatus(payload.status, settings),
      integration_tool_application_id: payload.integration_tool_application_id
        ? (await this.ensureIntegrationTool(payload.integration_tool_application_id, tenantId, mg)).id
        : null,
    });
    [binding.interface_instance_id] = await parents.resolve([binding]);
    const saved = await repo.save(binding);
    await this.audit.log(
      { table: 'interface_bindings', recordId: saved.id, action: 'create', before: null, after: saved, userId, ...opts?.audit },
      { manager: mg },
    );
    await parents.cleanup(userId, 'binding_created', opts?.audit);
    return bindingResponse(saved);
  }

  async update(
    bindingId: string,
    payload: any,
    tenantId: string,
    userId: string | null,
    opts?: WriteOptions,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = this.getRepo(mg);
    if (!payload || typeof payload !== 'object') throw new BadRequestException('Body is required');
    if (!tenantId) throw new BadRequestException('Tenant context is required');

    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, mg);
    const { existing, parents } = await this.lockExisting(mg, bindingId, payload);
    if (existing.tenant_id !== tenantId) throw new NotFoundException('Binding not found');
    checkEnvironment(payload, existing.environment);
    // A shared binding takes its values from its configuration: only a PATCH that changes nothing goes on.
    const shared = !!existing.shared_config_id;
    if (shared) await assertSharedConfigurationKept(mg, existing, payload, settings);
    const before = { ...existing };
    if (payload.source_instance_id || payload.target_instance_id) {
      // The checks below know one source, one target and one relay per interface.
      await assertLegacyStructure(mg, tenantId, [existing.interface_id], true);
      const targetInterface = await this.ensureInterface(existing.interface_id, mg);
      const leg = await this.ensureLeg(existing.interface_leg_id, existing.interface_id, tenantId, mg);
      const { sourceDeployment, targetDeployment } = await this.deployments(
        payload.source_instance_id ?? existing.source_instance_id,
        payload.target_instance_id ?? existing.target_instance_id, tenantId, mg,
      );
      // Rule I3 when the binding names other deployments; a binding kept on its deployments stays as it is.
      const movesDeployments = sourceDeployment.id !== existing.source_instance_id || targetDeployment.id !== existing.target_instance_id;
      // A cell between environments (an end outside its instance's attachment) stays in its instance: its values
      // change here, its deployments only through a preview, once the roles are checked. A homogeneous cell keeps
      // the legacy refusals in their order: deployments of two environments, then the roles.
      let crossEnvironment = false;
      if (movesDeployments) {
        if (opts?.usageReader) await requireLinkScope(mg, opts.usageReader, [bindingId], 'id');
        const held = await this.deployments(existing.source_instance_id, existing.target_instance_id, tenantId, mg);
        crossEnvironment = [held.sourceDeployment, held.targetDeployment].some((end) => end.environment !== existing.environment);
        if (!crossEnvironment && sourceDeployment.environment !== targetDeployment.environment) {
          throw new BadRequestException('Source and target instances must share the same environment');
        }
      }
      await this.validateInstanceAlignment(targetInterface, leg, sourceDeployment, targetDeployment, mg);
      if (movesDeployments) {
        if (crossEnvironment || sourceDeployment.environment !== existing.environment ||
          runnerWouldLoseEndpoint(existing, { source_instance_id: sourceDeployment.id, target_instance_id: targetDeployment.id })) throw previewRequired();
        await assertBindingInRule(mg, tenantId, targetInterface.id, leg, {
          source_instance_id: sourceDeployment.id, target_instance_id: targetDeployment.id, environment: existing.environment,
        }, { interface_instance_id: existing.interface_instance_id });
        await this.assertPathCell(mg, targetInterface, leg, existing.interface_instance_id, { id: existing.id, interface_leg_id: leg.id, source: sourceDeployment, target: targetDeployment });
      }

      existing.source_instance_id = sourceDeployment.id;
      existing.target_instance_id = targetDeployment.id;
    }

    // The private columns of a shared binding stay empty: its values were checked unchanged above.
    if (!shared) {
      if (payload.source_endpoint !== undefined) {
        existing.source_endpoint = this.normalizeNullable(payload.source_endpoint);
      }
      if (payload.target_endpoint !== undefined) {
        existing.target_endpoint = this.normalizeNullable(payload.target_endpoint);
      }
      if (payload.trigger_details !== undefined) {
        existing.trigger_details = this.normalizeNullable(payload.trigger_details);
      }
      if (payload.env_job_name !== undefined) {
        existing.env_job_name = this.normalizeNullable(payload.env_job_name);
      }
      if (payload.authentication_mode !== undefined) {
        existing.authentication_mode = this.normalizeAuthMode(payload.authentication_mode, settings, existing.authentication_mode);
      }
      if (payload.monitoring_url !== undefined) {
        existing.monitoring_url = this.normalizeNullable(payload.monitoring_url);
      }
      if (payload.env_notes !== undefined) {
        existing.env_notes = this.normalizeNullable(payload.env_notes);
      }
      if (normalizeBindingText(payload.status) !== null) {
        existing.status = this.normalizeStatus(payload.status, settings, existing.status ?? 'proposed', existing.status);
      }
      if (payload.integration_tool_application_id !== undefined) {
        existing.integration_tool_application_id = payload.integration_tool_application_id
          ? (await this.ensureIntegrationTool(payload.integration_tool_application_id, tenantId, mg)).id
          : null;
      }
    }
    if (Object.entries(before).every(([key, value]) => existing[key as keyof InterfaceBinding] === value)) return bindingResponse(existing);
    existing.updated_at = new Date();
    const saved = await repo.save(existing);
    await parents.checkDuplicates();
    await this.audit.log(
      { table: 'interface_bindings', recordId: saved.id, action: 'update', before, after: saved, userId, ...opts?.audit },
      { manager: mg },
    );
    return bindingResponse(saved);
  }

  async delete(bindingId: string, userId: string | null, opts?: WriteOptions) {
    const mg = opts?.manager ?? this.repo.manager;
    // The interface's lock took its connections and links: its private links go by cascade, recorded with their effects.
    const { existing, parents } = await this.lockExisting(mg, bindingId);
    if (opts?.usageReader) await requireLinkScope(mg, opts.usageReader, [bindingId], 'id');
    const links = await readConnectionLinks(mg, existing.tenant_id, { bindingIds: [bindingId] });
    const outputs = await releaseUpstreams(mg, existing.tenant_id, [bindingId]);
    await this.getRepo(mg).delete({ tenant_id: existing.tenant_id, id: bindingId });
    await dropUnboundMessageLists(mg, existing.tenant_id, [existing.interface_id]);
    if (outputs.length) await this.audit.logMany(outputs.map((entry) => ({ ...entry, userId, ...opts?.audit })), { manager: mg });
    await this.audit.log(
      { table: 'interface_bindings', recordId: bindingId, action: 'delete', before: existing, after: null, userId, ...opts?.audit },
      { manager: mg },
    );
    await writeConnectionLinkEffects(mg, existing.tenant_id, { removed: links }, userId, opts?.audit);
    await parents.cleanup(userId, 'binding_deleted', opts?.audit);
    return { deleted: true };
  }

  /**
   * The network links of a binding, through both owners: its own links, or those of the shared
   * configuration it uses. With a usage reader (server side only), each link also gives its owner
   * and the usages of the physical link (`usage_count`), and nothing without Infrastructure (`withheld`).
   */
  listConnectionLinks(bindingId: string, tenantId: string, opts: TargetBindingLinkOptions): Promise<TargetBindingLinks>;
  listConnectionLinks(bindingId: string, tenantId: string, opts?: { manager?: EntityManager; usageReader?: undefined; historicalReader?: undefined }):
    Promise<{ items: BindingLink[] }>;
  listConnectionLinks(bindingId: string, tenantId: string, opts: { manager?: EntityManager; historicalReader: InterfaceUsageReader }):
    Promise<{ items: BindingLink[]; withheld?: 'infrastructure' }>;
  async listConnectionLinks(
    bindingId: string, tenantId: string, opts?: InterfaceDetailOptions & { historicalReader?: InterfaceUsageReader },
  ): Promise<TargetBindingLinks | { items: BindingLink[] }> {
    if (!tenantId) throw new BadRequestException('Tenant context is required');
    const mg = opts?.manager ?? this.repo.manager;
    const reader = opts?.usageReader ?? opts?.historicalReader;
    if (reader) {
      await assertInterfaceUsageReader(mg, reader);
      if (tenantId !== reader.tenantId) throw new BadRequestException('Invalid tenant context');
    }

    const binding = await this.getRepo(mg).findOne({ where: { tenant_id: tenantId, id: bindingId } });
    if (!binding) throw new NotFoundException('Binding not found');
    if (reader && !(await readCrossReadAccess(mg, reader)).infrastructure) {
      return { items: [], withheld: 'infrastructure' as const };
    }

    // The usages of each physical link, counted through the same reader (target projection only).
    const usageCount = opts?.usageReader
      ? `, (SELECT count(v.interface_binding_id)::int FROM (${connectionLinkUsagesSql('$1')}) v WHERE v.link_id = u.link_id) AS usage_count`
      : '';
    const rows: Array<{
      id: string;
      interface_binding_id: string;
      connection_id: string;
      notes: string | null;
      owner: 'binding' | 'shared_config';
      shared_config_id: string | null;
      usage_count?: number;
      connection_reference: string;
      name: string;
      topology: string;
      lifecycle: string;
      criticality: string;
      data_class: string;
      contains_pii: boolean;
    }> = await mg.query(
      `SELECT u.link_id AS id, u.interface_binding_id, u.connection_id, u.notes, u.owner, u.shared_config_id${usageCount},
              c.connection_reference, c.name, c.topology, c.lifecycle, c.criticality, c.data_class, c.contains_pii
         FROM (${connectionLinkUsagesSql('$1')}) u
         JOIN connections c ON c.tenant_id = u.tenant_id AND c.id = u.connection_id
        WHERE u.interface_binding_id = $2
        ORDER BY c.name ASC, c.connection_reference ASC, u.link_id`,
      [tenantId, bindingId],
    );

    const items: BindingLink[] = rows.map((r) => ({
      id: r.id,
      interface_binding_id: r.interface_binding_id,
      connection_id: r.connection_id,
      notes: r.notes,
      connection: {
        id: r.connection_id,
        connection_reference: r.connection_reference,
        name: r.name,
        topology: r.topology,
        lifecycle: r.lifecycle,
        criticality: r.criticality,
        data_class: r.data_class,
        contains_pii: r.contains_pii,
      },
    }));
    if (!opts?.usageReader) return { items };
    return {
      items: items.map((item, i) => ({
        ...item, owner: rows[i].owner, shared_config_id: rows[i].shared_config_id, usage_count: rows[i].usage_count ?? 0,
      })),
      withheld: null,
    };
  }

  async createConnectionLink(
    bindingId: string,
    body: any,
    tenantId: string,
    userId: string | null,
    opts?: InterfaceDetailOptions & { duplicateBatch?: boolean },
  ) {
    if (!tenantId) throw new BadRequestException('Tenant context is required');
    if (!body || typeof body !== 'object') throw new BadRequestException('Body is required');
    const connectionId = String(body.connection_id || '').trim();
    if (!connectionId) throw new BadRequestException('connection_id is required');

    const mg = opts?.manager ?? this.repo.manager;
    const verify = opts?.duplicateBatch ? null : await lockLinkPaths(mg, tenantId, [bindingId]);
    if (opts?.usageReader) requireNetworkAccess(await treatmentAccess(mg, opts.usageReader, true), true);
    const binding = await this.getRepo(mg).findOne({
      where: { tenant_id: tenantId, id: bindingId }, lock: { mode: 'for_key_share' },
    });
    if (!binding) throw new NotFoundException('Binding not found');
    if (binding.shared_config_id) throw bindingShared();

    const connRepo = mg.getRepository(Connection);
    const where = { tenant_id: tenantId, id: connectionId };
    if (!await connRepo.existsBy(where)) throw new BadRequestException('Connection not found');
    // Re-read the risk mode and the links after any concurrent last-link removal.
    const conn = await connRepo.findOne({ where, lock: { mode: 'pessimistic_write' } });
    if (!conn) throw new ConflictException({ code: 'parent_gone', message: 'The connection was deleted meanwhile. Reload the page.' });

    const linkRepo = this.getLinkRepo(mg);
    const existing = await linkRepo.findOne({
      where: { tenant_id: tenantId, interface_binding_id: bindingId, connection_id: connectionId },
    });
    if (existing) {
      return linkResponse(existing);
    }

    // Determine if this will be the first link for the connection
    const beforeCountRows: Array<{ c: string }> = await mg.query(
      `SELECT COUNT(*)::text AS c FROM interface_connection_links WHERE tenant_id = $2 AND connection_id = $1`,
      [connectionId, tenantId],
    );
    const hadLinks = Number(beforeCountRows[0]?.c || '0') > 0;

    const notes =
      body.notes === undefined || body.notes === null
        ? null
        : String(body.notes).trim() || null;

    const link = linkRepo.create({
      tenant_id: tenantId,
      interface_binding_id: bindingId,
      connection_id: connectionId,
      notes,
    });
    const saved = await linkRepo.save(link);
    await verify?.();
    await this.audit.logMany(connectionLinkEntries(await readConnectionLinks(mg, tenantId, { ids: [saved.id] }), 'create', userId), { manager: mg });

    // Auto-switch to derived risk when the first link is created and the
    // connection is still in manual mode. If users later switch back to manual
    // explicitly while links exist, this will not override their choice.
    if (!hadLinks && conn.risk_mode === 'manual') {
      const before = { ...conn };
      conn.risk_mode = 'derived';
      const updated = await connRepo.save(conn);
      await this.audit.log(
        {
          table: 'connections',
          recordId: connectionId,
          action: 'update',
          before,
          after: updated,
          userId,
        },
        { manager: mg },
      );
    }

    return linkResponse(saved);
  }

  async deleteConnectionLink(
    bindingId: string,
    linkId: string,
    userId: string | null,
    opts?: InterfaceDetailOptions,
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    if (opts?.usageReader) requireNetworkAccess(await treatmentAccess(mg, opts.usageReader, true), true);
    const linkRepo = this.getLinkRepo(mg);
    const link = await linkRepo.findOne({
      where: { id: linkId, interface_binding_id: bindingId, tenant_id: Raw((column) => `${column} = app_current_tenant()`) },
    });
    if (!link) throw new NotFoundException('Link not found');
    const connectionId = link.connection_id;
    const tenantId = link.tenant_id;
    const verify = await lockLinkPaths(mg, tenantId, [bindingId]);
    if (opts?.usageReader) requireNetworkAccess(await treatmentAccess(mg, opts.usageReader, true), true);
    // Keep the connection before its links in the same order as guided removals.
    const connRepo = mg.getRepository(Connection);
    const conn = await connRepo.findOne({
      where: { tenant_id: tenantId, id: connectionId }, lock: { mode: 'pessimistic_write' },
    });
    const record = await readConnectionLinks(mg, tenantId, { ids: [linkId] });
    const removed = await linkRepo.delete({ tenant_id: tenantId, id: linkId, interface_binding_id: bindingId, connection_id: connectionId });
    if (!removed.affected) throw new NotFoundException('Link not found');
    await verify();
    await this.audit.logMany(connectionLinkEntries(record, 'delete', userId), { manager: mg });
    if (conn?.risk_mode === 'derived' && !await linkRepo.existsBy({ tenant_id: tenantId, connection_id: connectionId })) {
      const before = { ...conn };
      conn.risk_mode = 'manual';
      const saved = await connRepo.save(conn);
      await this.audit.log(
        { table: 'connections', recordId: connectionId, action: 'update', before, after: saved, userId },
        { manager: mg },
      );
    }

    return { deleted: true };
  }

  /** The caller holds the interface and its flows. Neighbours in other flows have no bearing on this cell. */
  private async assertPathCell(mg: EntityManager, intf: InterfaceEntity, leg: InterfaceLeg, instanceId: string | undefined, cell: PathBinding) {
    if (leg.shared_leg_id) {
      const [blocker] = definitionCellBlockers({ ...intf, middleware_application_ids: [] }, await readEffectiveLegs(mg, intf.tenant_id, [intf.id]), [cell]);
      if (blocker) throw interfaceBadRequest(blocker.code, blocker.message, blocker.params);
    }
    if (!instanceId || leg.leg_type === 'direct') return;
    const rows: { id: string; leg_type: string; source_instance_id: string; target_instance_id: string }[] = await mg.query(
      `SELECT b.id, l.leg_type, b.source_instance_id, b.target_instance_id
         FROM interface_bindings b
         JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.interface_id = b.interface_id AND l.id = b.interface_leg_id
        WHERE b.tenant_id = $1 AND b.interface_id = $2 AND b.interface_instance_id = $3`,
      [intf.tenant_id, intf.id, instanceId],
    );
    const steps = new Map<string, RelayStep>(rows.map((row) => [row.leg_type, {
      id: row.id, source: { id: row.source_instance_id }, target: { id: row.target_instance_id },
    }]));
    // An existing discrepancy on an unchanged end may be repaired independently.
    const before = new Set(relayConflicts(steps).map(refusalKeys({ bindings: [...steps.values()] })));
    steps.set(leg.leg_type, cell);
    const key = refusalKeys({ bindings: [...steps.values()] });
    const conflict = relayConflicts(steps).find((item) => !before.has(key(item)));
    if (conflict) throw interfaceBadRequest(conflict.code, PATH_MESSAGES[conflict.code]);
  }

  /** The deployments of the leg's roles. The environments are each caller's: a creation requires one, a PATCH keeps the cell's. */
  private async validateInstanceAlignment(
    intf: InterfaceEntity,
    leg: InterfaceLeg,
    source: AppInstance,
    target: AppInstance,
    manager?: EntityManager,
  ) {
    const middlewareRepo = this.getMiddlewareRepo(manager);
    const middleware = await middlewareRepo.find({ where: { interface_id: intf.id, tenant_id: intf.tenant_id } });
    const middlewareAppIds = new Set(middleware.map((m) => m.application_id));

    const matchesRole = (role: string, appId: string): boolean => {
      if (role === 'source') return appId === intf.source_application_id;
      if (role === 'target') return appId === intf.target_application_id;
      if (role === 'middleware') return middlewareAppIds.has(appId);
      return true;
    };

    if (!matchesRole(leg.from_role, source.application_id)) {
      throw new BadRequestException('Source instance does not match leg source role');
    }
    if (!matchesRole(leg.to_role, target.application_id)) {
      throw new BadRequestException('Target instance does not match leg target role');
    }
  }
}
