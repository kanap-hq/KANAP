import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AppInstance } from './app-instance.entity';
import { Application } from '../applications/application.entity';
import { InterfaceBinding } from '../interface-bindings/interface-binding.entity';
import { AppAssetAssignment } from '../app-asset-assignments/app-asset-assignment.entity';
import { RecordInUseException, type UsageCount } from '../common/record-in-use';
import { AuditService, AuditSourceOptions } from '../audit/audit.service';
import { resolveLifecycleState, DisabledAtInput } from '../common/status';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { resolveOfferedCatalogCode } from '../it-ops-settings/catalog-resolve';
import {
  applicationParticipantCondition,
  ParticipationAccessScope,
} from '../auth/business-contributor-scope';
import { applicationBadRequest, applicationConflict } from '../applications/application-rules';
import { UUID_RE } from '../common/relations/relation-target';
import type { DeploymentCompany } from './deployment-label';
import {
  assertRemovalRuns,
  bindingUsageFingerprint,
  COMPANY_REMOVAL_SOURCE,
  lockDeploymentRemoval,
  planDeploymentCompanyRemoval,
  runCompanyRemoval,
  type CompanyRemoval,
  type InterfaceParents,
} from '../applications/application-company-removal';
import { interfaceChangeFingerprint } from '../interface-bindings/interface-path-rule';
import { assertInterfaceWriter, invalid, stable } from '../interface-bindings/interface-instance-commands.service';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import {
  deploymentEnvironmentEffect, deploymentEnvironmentNeedsPreview, lockDeploymentEnvironmentChange,
  type DeploymentEnvironmentConfiguration, type DeploymentEnvironmentUsage,
} from './deployment-environment-change';

/** `audit`: the source of a write made for someone else (the assistant's card), as the screen's otherwise. */
type ServiceOpts = { manager?: EntityManager; tenantId?: string | null; audit?: AuditSourceOptions };

const ENVIRONMENTS = ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'] as const;
type EnvironmentValue = (typeof ENVIRONMENTS)[number];

/** The key of one deployment per environment, set of companies and name (migration 1856580000000), and of its companies. */
const UNIQUE_KEY = 'uq_app_instances_env_companies_name';
const COMPANY_KEY = 'fk_app_instance_companies_application_company';

/** A deployment as the routes answer it: its row, its name, and the companies it serves (none: shared). */
export type DeploymentRead = AppInstance & { companies: DeploymentCompany[] };

/** The answer of a modification whose guided removal deleted the deployment (its last company removed). */
export type DeploymentDeleted = { id: string; deleted: true };

/** A change of a deployment's environment that moves no binding and no flow. */
export type DeploymentEnvironmentCommand = { operation: 'change_deployment_environment'; app_instance_id: string; environment: string };
export type DeploymentEnvironmentBlocker = { code: string; message: string; params: Record<string, unknown> };
export type DeploymentEnvironmentChangePreview = {
  command: DeploymentEnvironmentCommand;
  deployment: { id: string; application_id: string; environment: { before: string; after: string } };
  usages: DeploymentEnvironmentUsage[];
  configurations: DeploymentEnvironmentConfiguration[];
  /** The network links of these bindings and configurations: none moves or goes, each is to check. */
  links_to_check: Array<{ table: 'interface_connection_links'; id: string }>;
  blockers: DeploymentEnvironmentBlocker[];
  requires_confirmation: boolean;
  fingerprint: string;
};
const ENVIRONMENT_COMMAND_FIELDS = ['operation', 'app_instance_id', 'environment'];

/** The longest name of a deployment (the database's `ck_app_instances_name_length`). */
export const DEPLOYMENT_NAME_MAX = 200;

/**
 * The company set of a deployment as its key stores it (the trigger of migration 1856580000000): the
 * md5 of its ids sorted (byte order, as `COLLATE "C"`) and joined by `,`; `''` for a shared deployment.
 */
export function companySetKey(ids: readonly string[]): string {
  return ids.length === 0 ? '' : createHash('md5').update([...ids].map((id) => id.toLowerCase()).sort().join(',')).digest('hex');
}

/**
 * The locks of an assistant's card on an application's deployments, taken at its approval before the
 * card is compared with the rows. A change of environment or companies locks both ends,
 * the middleware and all deployments of this application together before the interfaces.
 */
export async function lockApplicationDeployments(
  mg: EntityManager,
  tenantId: string,
  applicationId: string,
  changingDeployment: string | null,
): Promise<boolean> {
  await mg.query('SELECT id FROM tenants WHERE id = $1 FOR SHARE', [tenantId]);
  if (changingDeployment) return !!(await lockDeploymentRemoval(mg, tenantId, changingDeployment, applicationId, true));
  const app = await mg.query(`SELECT 1 FROM applications WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`, [tenantId, applicationId]);
  if (app.length === 0) return false;
  await mg.query(`SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = $2 ORDER BY id FOR UPDATE`, [tenantId, applicationId]);
  return true;
}

@Injectable()
export class AppInstancesService {
  constructor(
    @InjectRepository(AppInstance) private readonly repo: Repository<AppInstance>,
    @InjectRepository(Application) private readonly apps: Repository<Application>,
    @InjectRepository(InterfaceBinding) private readonly bindings: Repository<InterfaceBinding>,
    @InjectRepository(AppAssetAssignment) private readonly assignments: Repository<AppAssetAssignment>,
    private readonly audit: AuditService,
    private readonly itOpsSettings: ItOpsSettingsService,
  ) {}

  private getRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(AppInstance) : this.repo;
  }

  private getAppRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(Application) : this.apps;
  }

  private getBindingsRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(InterfaceBinding) : this.bindings;
  }

  private getAssignmentsRepo(manager?: EntityManager) {
    return manager ? manager.getRepository(AppAssetAssignment) : this.assignments;
  }

  /** The request's tenant: the one the controller names, else the transaction's (`app.current_tenant`). */
  private async tenantOf(manager: EntityManager, tenantId?: string | null): Promise<string> {
    if (tenantId) return tenantId;
    const [row] = await manager.query(`SELECT app_current_tenant() AS id`);
    if (!row?.id) throw new InternalServerErrorException('Deployments need the request transaction.');
    return String(row.id);
  }

  private normalizeEnvironment(value: unknown): EnvironmentValue {
    const normalized = String(value || '').trim().toLowerCase();
    if (!ENVIRONMENTS.includes(normalized as EnvironmentValue)) {
      throw applicationBadRequest('deployment_environment_invalid', `Invalid environment "${value}"`, { value: String(value ?? '') });
    }
    return normalized as EnvironmentValue;
  }

  private normalizeNullableText(value: unknown): string | null {
    if (value == null) return null;
    const text = String(value).trim();
    return text.length === 0 ? null : text;
  }

  /** A deployment's name, trimmed (none: null); 400 `deployment_name_too_long` beyond `DEPLOYMENT_NAME_MAX` characters. */
  private normalizeName(value: unknown): string | null {
    const name = this.normalizeNullableText(value);
    if (name && [...name].length > DEPLOYMENT_NAME_MAX) {
      throw applicationBadRequest('deployment_name_too_long', `A deployment's name holds at most ${DEPLOYMENT_NAME_MAX} characters.`, { max: String(DEPLOYMENT_NAME_MAX) });
    }
    return name;
  }

  private normalizeBoolean(value: unknown, fallback: boolean): boolean {
    if (value === undefined || value === null) return fallback;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
      if (['false', '0', 'no', 'n'].includes(normalized)) return false;
    }
    return Boolean(value);
  }

  private resolveInstanceStatus({
    lifecycle,
    statusInput,
    disabledAtInput,
    currentDisabledAt,
  }: {
    lifecycle?: string;
    statusInput?: unknown;
    disabledAtInput?: DisabledAtInput;
    currentDisabledAt?: Date | null;
  }) {
    if (statusInput !== undefined || disabledAtInput !== undefined) {
      return resolveLifecycleState({ currentDisabledAt, nextStatus: statusInput, nextDisabledAt: disabledAtInput });
    }
    if (lifecycle === 'retired') {
      return resolveLifecycleState({ currentDisabledAt, nextStatus: 'disabled' });
    }
    return resolveLifecycleState({ currentDisabledAt, nextStatus: 'enabled' });
  }

  private async ensureApplication(
    applicationId: string,
    tenantId: string,
    manager?: EntityManager,
    accessScope?: ParticipationAccessScope,
  ): Promise<Application> {
    const repo = this.getAppRepo(manager);
    const normalized = String(applicationId || '').trim();
    const uuidMatch = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized);
    const sequentialMatch = normalized.match(/^(APP-[0-9]+)(?:-.+)?$/i);
    const qb = repo.createQueryBuilder('app');
    if (uuidMatch) {
      qb.where('app.id = :id', { id: normalized });
    } else if (sequentialMatch) {
      qb.where('upper(app.sequential_id) = upper(:sequentialId)', { sequentialId: sequentialMatch[1] });
    } else {
      throw new NotFoundException('Application not found');
    }
    qb.andWhere('app.tenant_id = :tenantId', { tenantId });
    if (accessScope) {
      qb.andWhere(applicationParticipantCondition('app', ':accessScopeUserId'), {
        accessScopeUserId: accessScope.userId,
      });
    }
    const app = await qb.getOne();
    if (!app) {
      throw new NotFoundException('Application not found');
    }
    return app;
  }

  async list(applicationId: string, opts?: ServiceOpts & { accessScope?: ParticipationAccessScope }) {
    const mg = opts?.manager ?? this.repo.manager;
    const tenantId = await this.tenantOf(mg, opts?.tenantId);
    const app = await this.ensureApplication(applicationId, tenantId, mg, opts?.accessScope);
    const repo = this.getRepo(mg);
    const rows = await repo.find({
      where: { tenant_id: tenantId, application_id: app.id } as any,
      order: { environment: 'ASC', created_at: 'ASC' } as any,
    });
    return this.withCompanies(rows, tenantId, mg);
  }

  /** The deployments with the companies each serves, sorted by name, read in one statement. */
  private async withCompanies(rows: AppInstance[], tenantId: string, mg: EntityManager): Promise<DeploymentRead[]> {
    if (rows.length === 0) return [];
    const links: Array<{ instance_id: string; id: string; name: string }> = await mg.query(
      `SELECT l.app_instance_id::text AS instance_id, c.id::text AS id, c.name
         FROM app_instance_companies l
         JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
        WHERE l.tenant_id = $1 AND l.app_instance_id = ANY($2::uuid[])
        ORDER BY lower(c.name), c.id`,
      [tenantId, rows.map((row) => row.id)],
    );
    return rows.map((row) => ({
      ...row,
      companies: links.filter((link) => link.instance_id === row.id).map(({ id, name }) => ({ id, name })),
    }));
  }

  /**
   * The application's row, `FOR NO KEY UPDATE`, before a deployment is written: two writes of its
   * deployments wait for each other, so the uniqueness check below reads what the first committed,
   * and a removal of one of its companies (which takes the row `FOR UPDATE`) waits for the write,
   * or the write for it.
   */
  private async lockApplication(mg: EntityManager, tenantId: string, applicationId: string): Promise<void> {
    const rows = await mg.query(`SELECT 1 FROM applications WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`, [tenantId, applicationId]);
    if (rows.length === 0) throw new NotFoundException('Application not found');
  }

  /**
   * The companies of a body: `undefined` when it names none (`company_ids` absent, no `shared`),
   * else the set asked for, ids lower case, each once. `shared: true` asks for the shared deployment
   * (no company); it cannot come with companies.
   */
  private companiesOf(payload: any): string[] | undefined {
    const shared = payload.shared === true;
    const value = payload.company_ids;
    if (value === undefined || value === null) return shared ? [] : undefined;
    const invalid = () => applicationBadRequest('deployment_companies_invalid', 'company_ids must be a list of company ids.', { field: 'company_ids' });
    if (!Array.isArray(value)) throw invalid();
    const ids = Array.from(new Set(value.map((id) => String(id ?? '').trim().toLowerCase()).filter(Boolean)));
    if (ids.some((id) => !UUID_RE.test(id))) throw invalid();
    if (shared && ids.length > 0) {
      throw applicationBadRequest('deployment_companies_invalid', 'A shared deployment names no company.', { field: 'company_ids' });
    }
    return ids;
  }

  /** 400 `deployment_company_outside_application` when one of `companyIds` is not a company of the application. */
  private async assertCompaniesOfApplication(mg: EntityManager, tenantId: string, applicationId: string, companyIds: string[]) {
    if (companyIds.length === 0) return;
    const held: Array<{ id: string }> = await mg.query(
      `SELECT company_id::text AS id FROM application_companies
        WHERE tenant_id = $1 AND application_id = $2 AND company_id = ANY($3::uuid[])`,
      [tenantId, applicationId, companyIds],
    );
    const heldIds = new Set(held.map((row) => row.id));
    const outside = companyIds.filter((id) => !heldIds.has(id));
    if (outside.length === 0) return;
    const [named] = await mg.query(`SELECT name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY lower(name), id LIMIT 1`, [tenantId, outside]);
    throw this.outsideApplication(named?.name ?? null);
  }

  private outsideApplication(name: string | null) {
    return applicationBadRequest(
      'deployment_company_outside_application',
      name
        ? `The company "${name}" is not a company of this application. Add it to the application first.`
        : 'One or more companies are not companies of this application.',
      { name: name ?? '' },
    );
  }

  /** 409 `deployment_environment_taken`: the application has a deployment of the same environment, companies and name. */
  private deploymentTaken(environment: string, name: string | null) {
    return applicationConflict(
      'deployment_environment_taken',
      name
        ? `This application already has a deployment "${name}" in environment "${environment}" for the same companies`
        : `Environment "${environment}" already exists for this application for the same companies`,
      name ? { environment, name } : { environment },
    );
  }

  /**
   * One deployment per environment, set of companies and name (the name compared trimmed and
   * without case, as `name_key`), instead of one per environment. Read under the application's lock
   * (`lockApplication`); the database's key refuses the rest, at the commit (`checkKeysNow`).
   */
  private async assertDeploymentAvailable(
    mg: EntityManager,
    tenantId: string,
    applicationId: string,
    next: { environment: string; companyIds: string[]; name: string | null },
    ignoreId: string | null,
  ) {
    const rows = await mg.query(
      `SELECT id FROM app_instances
        WHERE tenant_id = $1 AND application_id = $2 AND environment = $3
          AND company_set_key = $4 AND name_key = lower(btrim(COALESCE($5::text, '')))
          AND ($6::uuid IS NULL OR id <> $6::uuid)
        LIMIT 1`,
      [tenantId, applicationId, next.environment, companySetKey(next.companyIds), next.name, ignoreId],
    );
    if (rows.length > 0) throw this.deploymentTaken(next.environment, next.name);
  }

  /**
   * The deferred keys of the deployment, checked now rather than at the commit, so that a write the
   * checks above could not see (another writer of the tables) gets the same coded refusal: the
   * uniqueness (23505) as `deployment_environment_taken`, a company that left the application (23503)
   * as `deployment_company_outside_application`.
   */
  private async checkKeysNow(mg: EntityManager, next: { environment: string; name: string | null }) {
    try {
      await mg.query(`SET CONSTRAINTS ${UNIQUE_KEY}, ${COMPANY_KEY} IMMEDIATE`);
    } catch (error: any) {
      const constraint = error?.constraint ?? error?.driverError?.constraint;
      const code = error?.code ?? error?.driverError?.code;
      if (code === '23505' && constraint === UNIQUE_KEY) throw this.deploymentTaken(next.environment, next.name);
      if (code === '23503' && constraint === COMPANY_KEY) throw this.outsideApplication(null);
      throw error;
    }
    await mg.query(`SET CONSTRAINTS ${UNIQUE_KEY}, ${COMPANY_KEY} DEFERRED`);
  }

  /** The companies a deployment serves, as stored (ids, lower case, sorted). */
  private async storedCompanyIds(mg: EntityManager, tenantId: string, instanceId: string): Promise<string[]> {
    const rows: Array<{ id: string }> = await mg.query(
      `SELECT company_id::text AS id FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2 ORDER BY company_id`,
      [tenantId, instanceId],
    );
    return rows.map((row) => row.id).sort();
  }

  /**
   * The single entry point before a deployment's companies change (an explicit change of its set, a
   * shared deployment given companies, the switch to shared, its last company removed): the thread of
   * `planDeploymentCompanyRemoval`, measured on the companies it serves (the bindings of the deployment
   * that would break rule I3, and the deployment itself when it loses its only company without
   * becoming shared), computed under the locks the caller took
   * (`lockDeploymentRemoval`). Empty, nothing happens. Else it runs when `fingerprint` is its
   * preview's (`assertRemovalRuns`, codes `DEPLOYMENT_COMPANY_REMOVAL_*`), every change under the
   * caller's audit source or the gesture's own (`company_removal`). Returns the audit source of the
   * rest of the write and whether the deployment was deleted.
   */
  async beforeDeploymentCompaniesRemoval(
    mg: EntityManager,
    tenantId: string,
    instance: AppInstance,
    next: { companyIds: string[]; shared: boolean },
    guided: { userId: string | null; fingerprint: string | null; audit?: AuditSourceOptions },
  ): Promise<{ audit: AuditSourceOptions | undefined; deleted: boolean }> {
    const removal = await planDeploymentCompanyRemoval(mg, tenantId, instance.id, next, guided.userId);
    if (removal.items.length === 0 && !guided.fingerprint) return { audit: guided.audit, deleted: false };
    assertRemovalRuns(removal, guided.fingerprint, 'DEPLOYMENT');
    const audit = guided.audit?.source ? guided.audit : { source: COMPANY_REMOVAL_SOURCE, sourceRef: randomUUID() };
    await runCompanyRemoval(mg, tenantId, removal, {
      audit: this.audit,
      userId: guided.userId,
      source: audit,
      deleteInterfaces: async () => {
        throw new Error('A deployment\'s removal deletes no interface.');
      },
    });
    return { audit, deleted: removal.items.some((item) => item.type === 'deployment' && item.id === instance.id && item.action === 'delete') };
  }

  /**
   * What `PATCH /app-deployments/:id` would take with it for the same body
   * (`POST /app-deployments/:id/preview`): the thread of the companies it removes, its fingerprint and
   * its blockers, measured on `userId`'s rights. Nothing is written.
   */
  async previewUpdate(instanceId: string, payload: any, userId: string | null, opts?: ServiceOpts): Promise<{ removal: CompanyRemoval }> {
    const mg = opts?.manager ?? this.repo.manager;
    const tenantId = await this.tenantOf(mg, opts?.tenantId);
    const existing = await this.findOrFail(instanceId, tenantId, mg);
    const asked = this.companiesOf(payload && typeof payload === 'object' ? payload : {});
    const next = asked ?? (await this.storedCompanyIds(mg, tenantId, existing.id));
    return { removal: await planDeploymentCompanyRemoval(mg, tenantId, existing.id, { companyIds: next, shared: payload?.shared === true }, userId) };
  }

  /**
   * Writes the companies of a deployment by difference, then one audit row of its set (`record_id` the
   * deployment, its application as the parent), when it changed.
   */
  private async writeCompanies(
    mg: EntityManager,
    instance: AppInstance,
    before: string[],
    after: string[],
    userId: string | null,
    audit: AuditSourceOptions | undefined,
  ) {
    const kept = new Set(after);
    const had = new Set(before);
    const removed = before.filter((id) => !kept.has(id));
    const added = after.filter((id) => !had.has(id));
    if (removed.length > 0) {
      await mg.query(
        `DELETE FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2 AND company_id = ANY($3::uuid[])`,
        [instance.tenant_id, instance.id, removed],
      );
    }
    if (added.length > 0) {
      await mg.query(
        `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id)
         SELECT $1, $2, $3, unnest($4::uuid[])`,
        [instance.tenant_id, instance.application_id, instance.id, added],
      );
    }
    if (removed.length + added.length === 0) return;
    await this.audit.log(
      {
        table: 'app_instance_companies',
        recordId: instance.id,
        action: 'update',
        before: [...before].sort(),
        after: [...after].sort(),
        userId,
        source: audit?.source,
        sourceRef: audit?.sourceRef ?? null,
        parent: { table: 'applications', id: instance.application_id },
      },
      { manager: mg },
    );
  }

  /**
   * A deployment moved to another environment: its interface bindings follow it (each binding's
   * `environment`), one audit row each. As the writers of a binding, which refuse two ends in two
   * environments, a binding whose other end stays in another environment is refused (409
   * `deployment_binding_environment_mismatch`); so is a leg that already has a binding in that
   * environment (409 `deployment_binding_environment_taken`): one binding per leg and environment.
   */
  private async moveBindings(
    mg: EntityManager, tenantId: string, deploymentId: string, environment: string,
    userId: string | null, audit: AuditSourceOptions | undefined, parents: InterfaceParents,
  ) {
    const [apart] = await mg.query(
      `SELECT 1 FROM interface_bindings b
         JOIN app_instances o ON o.tenant_id = b.tenant_id
                             AND o.id = CASE WHEN b.source_instance_id = $2 THEN b.target_instance_id ELSE b.source_instance_id END
        WHERE b.tenant_id = $1 AND (b.source_instance_id = $2 OR b.target_instance_id = $2) AND b.environment <> $3
          AND o.id <> $2 AND o.environment <> $3
        LIMIT 1`,
      [tenantId, deploymentId, environment],
    );
    if (apart) {
      throw applicationConflict(
        'deployment_binding_environment_mismatch',
        `An interface binding of this deployment joins a deployment that is not in environment "${environment}". Remove that binding first.`,
        { environment },
      );
    }
    const [taken] = await mg.query(
      `SELECT 1 FROM interface_bindings b
        WHERE b.tenant_id = $1 AND (b.source_instance_id = $2 OR b.target_instance_id = $2) AND b.environment <> $3
          AND EXISTS (SELECT 1 FROM interface_bindings o
                       WHERE o.tenant_id = b.tenant_id AND o.interface_leg_id = b.interface_leg_id
                         AND o.environment = $3 AND o.id <> b.id)
        LIMIT 1`,
      [tenantId, deploymentId, environment],
    );
    if (taken) {
      throw applicationConflict(
        'deployment_binding_environment_taken',
        `An interface of this deployment already has a binding in environment "${environment}". Remove it first.`,
        { environment },
      );
    }
    const bindingsRepo = this.getBindingsRepo(mg);
    const bindings = await bindingsRepo
      .createQueryBuilder('b')
      .where('b.tenant_id = :tenantId', { tenantId })
      .andWhere('(b.source_instance_id = :id OR b.target_instance_id = :id)', { id: deploymentId })
      .andWhere('b.environment <> :environment', { environment })
      .orderBy('b.id', 'ASC')
      .getMany();
    if (!bindings.length) return;
    const destinations = await parents.resolve(bindings.map(({ interface_id }) => ({ interface_id, environment })));
    const moved: InterfaceBinding[] = await mg.query(
      `WITH changed AS (
         UPDATE interface_bindings b SET environment = $2, interface_instance_id = m.parent_id, updated_at = clock_timestamp()
           FROM unnest($3::uuid[], $4::uuid[]) AS m(id, parent_id)
          WHERE b.tenant_id = $1 AND b.id = m.id RETURNING b.*
       ) SELECT * FROM changed ORDER BY id`,
      [tenantId, environment, bindings.map(({ id }) => id), destinations],
    );
    if (moved.length !== bindings.length) throw applicationConflict('retry', 'An interface changed meanwhile. Reload the page.');
    await this.audit.logMany(moved.map((after, i) => ({
      table: 'interface_bindings', recordId: after.id, action: 'update', before: bindings[i], after, userId, ...audit,
      parent: { table: 'interfaces', id: after.interface_id },
    })), { manager: mg });
  }

  /**
   * Creates a deployment: its environment, its optional `name`, and the companies it serves
   * (`company_ids`, among the application's; none, or `shared: true`, is a shared deployment).
   * Refused (409 `deployment_environment_taken`) when the application has one of the same
   * environment, companies and name.
   */
  async create(
    applicationId: string,
    payload: any,
    userId: string | null,
    opts?: ServiceOpts,
  ): Promise<DeploymentRead> {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = this.getRepo(mg);
    const tenantId = await this.tenantOf(mg, opts?.tenantId);
    const app = await this.ensureApplication(applicationId, tenantId, mg);
    if (!payload || typeof payload !== 'object') {
      throw applicationBadRequest('body_required', 'Body is required');
    }
    const environment = this.normalizeEnvironment(payload.environment ?? payload.env ?? payload.environment_id);
    const name = this.normalizeName(payload.name);
    const companyIds = this.companiesOf(payload) ?? [];
    const lifecycle = await this.normalizeLifecycle(payload.lifecycle, app.tenant_id, mg, 'active');
    await this.lockApplication(mg, tenantId, app.id);
    await this.assertCompaniesOfApplication(mg, tenantId, app.id, companyIds);
    await this.assertDeploymentAvailable(mg, tenantId, app.id, { environment, companyIds, name }, null);

    const ssoEnabled = this.normalizeBoolean(payload.sso_enabled, app.sso_enabled);
    const mfaSupported = this.normalizeBoolean(payload.mfa_supported, app.mfa_supported);
    const lifecycleState = this.resolveInstanceStatus({
      lifecycle,
      statusInput: payload.status,
      disabledAtInput: payload.disabled_at as DisabledAtInput,
    });

    const instance = repo.create({
      tenant_id: tenantId,
      application_id: app.id,
      environment,
      name,
      lifecycle,
      sso_enabled: ssoEnabled,
      mfa_supported: mfaSupported,
      base_url: this.normalizeNullableText(payload.base_url),
      region: this.normalizeNullableText(payload.region),
      zone: this.normalizeNullableText(payload.zone),
      notes: this.normalizeNullableText(payload.notes),
      status: lifecycleState.status,
      disabled_at: lifecycleState.disabled_at,
    });
    const saved = await repo.save(instance);
    await this.audit.log(
      { table: 'app_instances', recordId: saved.id, action: 'create', before: null, after: saved, userId, source: opts?.audit?.source, sourceRef: opts?.audit?.sourceRef ?? null },
      { manager: mg },
    );
    await this.writeCompanies(mg, saved, [], companyIds, userId, opts?.audit);
    await this.checkKeysNow(mg, { environment, name });
    const [read] = await this.withCompanies([saved], tenantId, mg);
    return read;
  }

  private async findOrFail(instanceId: string, tenantId: string, manager?: EntityManager) {
    const repo = this.getRepo(manager);
    const instance = await repo.findOne({ where: { id: instanceId, tenant_id: tenantId } as any });
    if (!instance) {
      throw new NotFoundException('App instance not found');
    }
    return instance;
  }

  /**
   * Modifies a deployment. `company_ids` replaces its companies (by difference). A company it no longer
   * serves (a shared deployment serves every company of the application) runs the guided removal
   * (`beforeDeploymentCompaniesRemoval`): the bindings it would break, and the
   * deployment itself when its last company goes, need `removal_fingerprint`, the fingerprint of its
   * preview. Without it, removing the last company is refused (409 `deployment_last_company`): a
   * deployment never becomes shared by accident, only by `shared: true`; with it, the deployment is
   * deleted (the answer is `{ id, deleted: true }`). Its environment, companies or name changed, the
   * uniqueness is checked again; its environment changed, its interface bindings follow it, unless a form
   * of the interface model the move cannot carry is involved (409 `deployment_environment_preview_required`,
   * see `deploymentEnvironmentNeedsPreview`): that change goes through `applyEnvironmentChange`.
   */
  async update(instanceId: string, payload: any, userId: string | null, opts?: ServiceOpts): Promise<DeploymentRead | DeploymentDeleted> {
    const mg = opts?.manager ?? this.repo.manager;
    if (!payload || typeof payload !== 'object') {
      throw applicationBadRequest('body_required', 'Body is required');
    }
    const repo = this.getRepo(mg);
    const tenantId = await this.tenantOf(mg, opts?.tenantId);
    const found = await this.findOrFail(instanceId, tenantId, mg);
    const askedCompanies = this.companiesOf(payload);
    const fingerprint = typeof payload.removal_fingerprint === 'string' && payload.removal_fingerprint.trim() ? payload.removal_fingerprint.trim() : null;
    let parents: InterfaceParents | null = null;
    if (payload.lifecycle !== undefined) await mg.query('SELECT id FROM tenants WHERE id = $1 FOR SHARE', [tenantId]);
    if (askedCompanies !== undefined || payload.environment) {
      const move = payload.environment ? { deploymentId: found.id, environment: this.normalizeEnvironment(payload.environment) } : null;
      const previousUsage = move && await bindingUsageFingerprint(mg, tenantId, move);
      parents = await lockDeploymentRemoval(mg, tenantId, found.id, found.application_id);
      if (!parents) throw new NotFoundException('App instance not found');
      if (move && previousUsage !== await bindingUsageFingerprint(mg, tenantId, move)) {
        throw applicationConflict('retry', 'An interface changed meanwhile. Reload the page.');
      }
    } else {
      await this.lockApplication(mg, tenantId, found.application_id);
    }
    // Read again under the lock: a write that held it may have changed the deployment.
    const existing = await this.findOrFail(instanceId, tenantId, mg);
    const before = { ...existing };
    let lifecycle: string | undefined;
    let audit = opts?.audit;

    const storedCompanies = await this.storedCompanyIds(mg, tenantId, existing.id);
    const nextCompanies = askedCompanies ?? storedCompanies;
    const emptied = askedCompanies !== undefined && askedCompanies.length === 0 && storedCompanies.length > 0 && payload.shared !== true;
    if (emptied && !fingerprint) {
      throw applicationConflict(
        'deployment_last_company',
        'A deployment keeps at least one company. To serve every company of the application, make it shared.',
      );
    }
    if (emptied) {
      // Its last company removed with the preview's fingerprint: the thread deletes it.
      const ran = await this.beforeDeploymentCompaniesRemoval(mg, tenantId, existing, { companyIds: [], shared: false }, { userId, fingerprint, audit });
      if (ran.deleted) {
        await parents!.cleanup(userId, COMPANY_REMOVAL_SOURCE, ran.audit);
        return { id: existing.id, deleted: true };
      }
    }
    const environment = payload.environment && payload.environment !== existing.environment
      ? this.normalizeEnvironment(payload.environment)
      : existing.environment;
    const name = payload.name !== undefined ? this.normalizeName(payload.name) : existing.name;
    const companiesChanged = companySetKey(nextCompanies) !== companySetKey(storedCompanies);
    const environmentChanged = environment !== existing.environment;
    // Bindings that leave their attachment, shared configurations, several flows in the destination: the move would change them silently.
    if (environmentChanged && await deploymentEnvironmentNeedsPreview(mg, tenantId, existing.id, environment)) {
      throw applicationConflict('deployment_environment_preview_required',
        'The interfaces of this deployment need a preview of this change of environment.', { environment });
    }
    if (companiesChanged) await this.assertCompaniesOfApplication(mg, tenantId, existing.application_id, nextCompanies);
    if (companiesChanged || environmentChanged || (name ?? '') !== (existing.name ?? '')) {
      await this.assertDeploymentAvailable(mg, tenantId, existing.application_id, { environment, companyIds: nextCompanies, name }, existing.id);
    }
    // Measured on the companies it serves (a shared deployment serves the application's): the plan
    // says whether any leaves, a shared deployment given companies included.
    if (companiesChanged) {
      audit = (await this.beforeDeploymentCompaniesRemoval(mg, tenantId, existing, { companyIds: nextCompanies, shared: payload.shared === true }, { userId, fingerprint, audit })).audit;
    }

    if (environmentChanged) {
      await this.moveBindings(mg, tenantId, existing.id, environment, userId, audit, parents!);
      existing.environment = environment as EnvironmentValue;
    }
    if (parents && (environmentChanged || companiesChanged)) {
      await parents.cleanup(userId, environmentChanged ? 'deployment_environment' : COMPANY_REMOVAL_SOURCE, audit);
    }
    if (payload.name !== undefined) {
      existing.name = name;
    }

    if (payload.base_url !== undefined) {
      existing.base_url = this.normalizeNullableText(payload.base_url);
    }

    if (payload.region !== undefined) {
      existing.region = this.normalizeNullableText(payload.region);
    }

    if (payload.zone !== undefined) {
      existing.zone = this.normalizeNullableText(payload.zone);
    }

    if (payload.lifecycle !== undefined) {
      lifecycle = await this.normalizeLifecycle(
        payload.lifecycle,
        existing.tenant_id,
        mg,
        existing.lifecycle as string,
        existing.lifecycle as string,
      );
      existing.lifecycle = lifecycle;
    }

    if (payload.sso_enabled !== undefined) {
      existing.sso_enabled = this.normalizeBoolean(payload.sso_enabled, existing.sso_enabled);
    }

    if (payload.mfa_supported !== undefined) {
      existing.mfa_supported = this.normalizeBoolean(payload.mfa_supported, existing.mfa_supported);
    }

    if (payload.notes !== undefined) {
      existing.notes = this.normalizeNullableText(payload.notes);
    }

    if (payload.status !== undefined || payload.disabled_at !== undefined || lifecycle !== undefined) {
      const { status, disabled_at } = this.resolveInstanceStatus({
        lifecycle: lifecycle ?? (existing.lifecycle as string),
        statusInput: payload.status,
        disabledAtInput: payload.disabled_at as DisabledAtInput,
        currentDisabledAt: existing.disabled_at,
      });
      existing.status = status;
      existing.disabled_at = disabled_at;
    }

    existing.updated_at = new Date();
    const saved = await repo.save(existing);
    await this.audit.log(
      { table: 'app_instances', recordId: saved.id, action: 'update', before, after: saved, userId, source: audit?.source, sourceRef: audit?.sourceRef ?? null },
      { manager: mg },
    );
    await this.writeCompanies(mg, saved, storedCompanies, nextCompanies, userId, audit);
    await this.checkKeysNow(mg, { environment, name });
    const [read] = await this.withCompanies([saved], tenantId, mg);
    return read;
  }

  /** The command checked field by field: 400 `INTERFACE_COMMAND_INVALID`, or `deployment_environment_invalid` for an unknown environment. */
  private environmentCommand(raw: unknown): DeploymentEnvironmentCommand {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid('command');
    const input = raw as Record<string, unknown>;
    const unknown = Object.keys(input).find((key) => !ENVIRONMENT_COMMAND_FIELDS.includes(key));
    if (unknown) throw invalid(unknown);
    if (input.operation !== 'change_deployment_environment') throw invalid('operation');
    const id = typeof input.app_instance_id === 'string' ? input.app_instance_id.toLowerCase() : '';
    if (!UUID_RE.test(id)) throw invalid('app_instance_id');
    return { operation: 'change_deployment_environment', app_instance_id: id, environment: this.normalizeEnvironment(input.environment) };
  }

  /** What moving a deployment to another environment changes, measured under the locks of the change; nothing is written. */
  async previewEnvironmentChange(command: unknown, actor: InterfaceUsageReader, opts: { manager: EntityManager }): Promise<DeploymentEnvironmentChangePreview> {
    return (await this.runEnvironmentChange(command, actor, opts.manager)).preview;
  }

  /**
   * Moves a deployment to another environment in the caller's transaction: the deployment alone and its
   * history entry; every binding keeps its flow and every flow its attachment. A blocker: 409 with its
   * code (`deployment_environment_taken`). A usage or a configuration without a fingerprint: 409
   * `INTERFACE_CHANGE_CONFIRMATION_REQUIRED`; a fingerprint of another state: 409
   * `INTERFACE_CHANGE_PREVIEW_CHANGED`; both carry the new preview and write nothing. No route reaches it yet.
   */
  async applyEnvironmentChange(
    command: unknown, actor: InterfaceUsageReader, opts: { manager: EntityManager; fingerprint?: string | null; audit?: AuditSourceOptions },
  ): Promise<DeploymentRead> {
    const mg = opts.manager;
    const { preview, deployment } = await this.runEnvironmentChange(command, actor, mg);
    const [blocker] = preview.blockers;
    if (blocker) throw applicationConflict(blocker.code, blocker.message, blocker.params as Record<string, string>);
    if (opts.fingerprint ? opts.fingerprint !== preview.fingerprint : preview.requires_confirmation) {
      throw new ConflictException(opts.fingerprint
        ? { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The deployment or its interfaces changed since the preview. Check it again.', preview }
        : { code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This change needs a confirmation on its preview.', preview });
    }
    let saved = deployment as unknown as AppInstance;
    if (preview.deployment.environment.after !== deployment.environment) {
      [saved] = await mg.query(
        `WITH changed AS (UPDATE app_instances SET environment = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2 RETURNING *)
         SELECT * FROM changed`, [actor.tenantId, deployment.id, preview.deployment.environment.after],
      );
      await this.audit.log({
        table: 'app_instances', recordId: deployment.id, action: 'update', before: deployment, after: saved, userId: actor.userId,
        source: opts.audit?.source, sourceRef: opts.audit?.sourceRef ?? randomUUID(),
      }, { manager: mg });
      await this.checkKeysNow(mg, { environment: saved.environment, name: saved.name });
    }
    const [read] = await this.withCompanies([saved], actor.tenantId, mg);
    return read;
  }

  /** The author's rights, the locks of the change, the state read under them, the effect and its fingerprint. */
  private async runEnvironmentChange(raw: unknown, actor: InterfaceUsageReader, mg: EntityManager) {
    await assertInterfaceWriter(mg, actor);
    const command = this.environmentCommand(raw);
    const { tenantId } = actor;
    const state = await lockDeploymentEnvironmentChange(mg, tenantId, command.app_instance_id);
    if (!state) throw new NotFoundException('App instance not found');
    const { deployment } = state;
    const changed = command.environment !== deployment.environment;
    const blockers: DeploymentEnvironmentBlocker[] = [];
    if (changed) {
      const companyIds = await this.storedCompanyIds(mg, tenantId, deployment.id);
      const next = { environment: command.environment, companyIds, name: deployment.name };
      await this.assertDeploymentAvailable(mg, tenantId, deployment.application_id, next, deployment.id).catch((error) => {
        const body = error?.getResponse?.();
        if (body?.code !== 'deployment_environment_taken') throw error;
        blockers.push({ code: body.code, message: body.message, params: body.params ?? {} });
      });
    }
    const { usages, configurations } = deploymentEnvironmentEffect(state, command.environment);
    const fingerprint = interfaceChangeFingerprint({
      tenant_id: tenantId, user_id: actor.userId, operation: stable(command),
      usages: state.bindings.map((row) => ({ id: row.id, updated_at: row.updated_at })),
      deployments: [deployment, ...state.deployments.values()].map((row) => ({ id: row.id, environment: row.environment })),
      company_ids: [],
      link_ids: state.links.map((link) => link.id),
      shared: state.configurations.map((row) => ({ id: row.id, updated_at: row.updated_at })),
    });
    const preview: DeploymentEnvironmentChangePreview = {
      command,
      deployment: { id: deployment.id, application_id: deployment.application_id, environment: { before: deployment.environment, after: command.environment } },
      usages, configurations,
      links_to_check: state.links.map((link) => ({ table: 'interface_connection_links' as const, id: link.id })),
      blockers,
      requires_confirmation: changed && (usages.length > 0 || configurations.length > 0),
      fingerprint,
    };
    return { preview, deployment };
  }

  async delete(instanceId: string, userId: string | null, opts?: ServiceOpts) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = this.getRepo(mg);
    const tenantId = await this.tenantOf(mg, opts?.tenantId);
    const found = await this.findOrFail(instanceId, tenantId, mg);
    await this.lockApplication(mg, tenantId, found.application_id);
    await mg.query('SELECT id FROM app_instances WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, found.id]);
    const instance = await this.findOrFail(instanceId, tenantId, mg);

    const bindingsRepo = this.getBindingsRepo(mg);
    const privateAndSharedUses = await bindingsRepo
      .createQueryBuilder('b')
      .where('b.tenant_id = :tenantId', { tenantId })
      .andWhere('(b.source_instance_id = :id OR b.target_instance_id = :id)', { id: instanceId })
      .getCount();
    const [{ unused }] = await mg.query(
      `SELECT count(*)::int AS unused FROM interface_shared_configs c
        WHERE c.tenant_id = $1 AND (c.source_instance_id = $2 OR c.target_instance_id = $2)
          AND NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = c.tenant_id AND b.shared_config_id = c.id)`,
      [tenantId, instanceId],
    );
    const bindingCount = privateAndSharedUses + unused;
    const assignmentsRepo = this.getAssignmentsRepo(mg);
    const assignmentCount = await assignmentsRepo.count({ where: { tenant_id: tenantId, app_instance_id: instanceId } as any });
    // Both counted, for one refusal the interface words (DEPLOYMENT_IN_USE): remove them first.
    const usages: UsageCount[] = [];
    if (bindingCount > 0) usages.push({ type: 'interface_bindings', total: bindingCount });
    if (assignmentCount > 0) usages.push({ type: 'server_assignments', total: assignmentCount });
    if (usages.length > 0) {
      throw new RecordInUseException('DEPLOYMENT_IN_USE', 'deployment', instance.environment, usages,
        `Cannot delete deployment with ${bindingCount > 0 ? 'active interface bindings' : 'server assignments'}. Remove them first.`);
    }

    await repo.delete({ id: instanceId, tenant_id: tenantId } as any);
    await this.audit.log(
      { table: 'app_instances', recordId: instanceId, action: 'delete', before: instance, after: null, userId, source: opts?.audit?.source, sourceRef: opts?.audit?.sourceRef ?? null },
      { manager: mg },
    );
    return { deleted: true };
  }

  private async normalizeLifecycle(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    fallback?: string,
    held?: string | null,
  ): Promise<string> {
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    const allowed = (settings.lifecycleStates || []).map((item) => item.code);
    const normalizedFallback = this.pickLifecycleFallback(fallback, allowed);
    if (value === undefined || value === null || String(value).trim() === '') {
      return normalizedFallback;
    }
    // Rule P7: a retired state only on the deployment that holds it.
    return resolveOfferedCatalogCode(value, settings.lifecycleStates || [], {
      held,
      what: 'lifecycle',
      list: 'lifecycleStates',
      unknownCode: 'deployment_lifecycle_invalid',
    });
  }

  private pickLifecycleFallback(candidate: string | undefined, allowed: string[]): string {
    const normalized = String(candidate || '').trim().toLowerCase();
    if (normalized && allowed.includes(normalized)) {
      return normalized;
    }
    if (allowed.includes('active')) return 'active';
    return allowed[0] || 'active';
  }
}
