import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource, EntityManager, In, QueryRunner } from 'typeorm';
import { EntraAuthService } from './entra-auth.service';
import { UsersService } from '../users/users.service';
import { TenantsService } from '../tenants/tenants.service';
import { Tenant } from '../tenants/tenant.entity';
import { ScheduledTasksService } from '../admin/scheduled-tasks/scheduled-tasks.service';
import { Features } from '../config/features';
import { withTenantExecution } from '../common/tenant-runner';
import { User } from '../users/user.entity';
import { Company } from '../companies/company.entity';
import { Department } from '../departments/department.entity';
import {
  DirectoryProfile,
  decideDirectoryAction,
  mergeScalarFields,
  readManagerExternalId,
  resolveDirectoryNames,
} from './entra-directory-sync.util';
import { TeamMemberConfigService } from '../portfolio/team-member-config.service';
import { lastActiveAdministratorsLeaving } from '../roles/role-grant-ceiling';
import { DEPARTMENT_PAIR, settleRecordMembership } from '../common/record-membership';

export const ENTRA_DIRECTORY_SYNC_TASK = 'entra-directory-sync';

/** Graph `$filter=id in (...)` stays well below URL/operator limits at this size. */
const GRAPH_ID_BATCH = 15;

/** First key of the sync's advisory lock (two-key form); the second is the workspace id hashed. */
const DIRECTORY_SYNC_LOCK_NAMESPACE = 0x45445359;

/** The accounts the sync refreshes or disables. */
const SYNCED_STATUSES = ['enabled', 'invited', 'contact'];

export type DirectorySyncStatus = 'ok' | 'consent_required' | 'error' | 'already_running' | 'off';

/**
 * The workspace's daily directory sync is on (`entra_metadata.directory_sync.enabled`, absent
 * means on). Off, no run syncs it: the nightly task, the first sync after the consent and "Sync
 * now". Microsoft sign-in still refreshes each person's own profile.
 */
export function directorySyncOn(entraMetadata: unknown): boolean {
  return (entraMetadata as any)?.directory_sync?.enabled !== false;
}

export type TenantSyncResult = {
  status: DirectorySyncStatus;
  message?: string | null;
  synced: number;
  disabled: number;
  removed: number;
  /** Contributor rows whose manager was written from the directory. */
  managers_updated: number;
  /** Directory managers left aside: not a KANAP user yet, or refused. */
  managers_unresolved: number;
  /**
   * The name of the workspace's last enabled Administrator, kept enabled (and made a local
   * account, out of the sync from then on) although the directory
   * removed or deactivated them; null otherwise.
   */
  kept_administrator: string | null;
};

/** One synced user and the object id of their manager in the directory. */
export type DirectoryManagerEntry = {
  userId: string;
  managerExternalId: string | null;
};

/**
 * Daily Microsoft Entra directory sync.
 *
 * Runs with application permissions (client credentials), so it only works for
 * tenants whose Entra admin granted consent; others are reported as
 * `consent_required` and keep login-time enrichment only. Both deployment
 * modes: no-op without ENTRA_* env config, per-tenant under RLS otherwise.
 */
@Injectable()
export class EntraDirectorySyncService implements OnModuleInit {
  private readonly logger = new Logger(EntraDirectorySyncService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly entra: EntraAuthService,
    private readonly users: UsersService,
    private readonly tenants: TenantsService,
    private readonly scheduledTasks: ScheduledTasksService,
    private readonly contributors: TeamMemberConfigService,
  ) {}

  onModuleInit() {
    this.scheduledTasks.register({
      name: ENTRA_DIRECTORY_SYNC_TASK,
      description:
        'Refreshes Microsoft Entra user attributes and disables accounts removed or deactivated in the directory (tenants with Entra SSO and admin consent only)',
      defaultCron: '0 3 * * *',
      handler: () => this.runAll(),
    });
  }

  async runAll(): Promise<Record<string, any>> {
    if (!Features.ENTRA_SSO) return { skipped: 'entra_not_configured', tenantsProcessed: 0 };

    const tenants: Array<{ id: string; slug: string }> = await this.dataSource.query(
      `SELECT id, slug FROM tenants
       WHERE status = 'active' AND sso_provider = 'entra' AND sso_enabled = true AND entra_tenant_id IS NOT NULL
         AND COALESCE(entra_metadata->'directory_sync'->>'enabled', 'true') <> 'false'`,
    );

    const summary = {
      tenantsProcessed: 0,
      synced: 0,
      disabled: 0,
      removed: 0,
      managers_updated: 0,
      managers_unresolved: 0,
      consentRequired: 0,
      alreadyRunning: 0,
      keptAdministrators: 0,
      errors: [] as string[],
    };
    for (const tenant of tenants) {
      try {
        const result = await this.syncTenant(tenant.id);
        // Turned off since the list was read.
        if (result.status === 'off') continue;
        if (result.status === 'already_running') {
          summary.alreadyRunning++;
          continue;
        }
        summary.tenantsProcessed++;
        summary.synced += result.synced;
        summary.disabled += result.disabled;
        summary.removed += result.removed;
        summary.managers_updated += result.managers_updated;
        summary.managers_unresolved += result.managers_unresolved;
        if (result.kept_administrator) summary.keptAdministrators++;
        if (result.status === 'consent_required') summary.consentRequired++;
        else if (result.status === 'error') summary.errors.push(`${tenant.slug}: ${result.message}`);
      } catch (err: any) {
        summary.errors.push(`${tenant.slug}: ${err?.message || err}`);
        this.logger.warn(`[${ENTRA_DIRECTORY_SYNC_TASK}] tenant ${tenant.slug} failed: ${err?.message || err}`);
      }
    }
    return summary;
  }

  /**
   * One run at a time per workspace (the nightly task, "Sync now", the first sync after consent,
   * several API instances): a run that finds another one in progress does nothing, records
   * nothing, and answers `already_running` at once.
   */
  async syncTenant(tenantId: string): Promise<TenantSyncResult> {
    const tenant = await this.tenants.findById(tenantId);
    if (!tenant || tenant.sso_provider !== 'entra' || !tenant.entra_tenant_id) {
      return { ...emptyResult('error'), message: 'SSO_NOT_CONFIGURED' };
    }
    if (!directorySyncOn(tenant.entra_metadata)) return emptyResult('off');
    const outcome = await this.whileHoldingSyncLock(tenantId, (runner) => this.runTenantSync(tenant, runner));
    return outcome ?? emptyResult('already_running');
  }

  /**
   * Runs `fn` under the workspace's sync lock, or returns null when another run holds it.
   *
   * A session advisory lock on one connection, and the whole run works on that same connection
   * (`fn` gets it): its short transactions, its status. The run so takes no more connections than
   * one without the lock, and it cannot outlive its lock: when the connection is lost, the lock
   * goes with the session and the run's next statement fails. No transaction is open during the
   * Microsoft calls. The lock is released by `pg_advisory_unlock`; when that fails, the connection
   * is destroyed rather than returned to the pool still holding it. PostgreSQL keys advisory locks
   * by database.
   */
  private async whileHoldingSyncLock<T>(
    tenantId: string,
    fn: (runner: QueryRunner) => Promise<T>,
  ): Promise<T | null> {
    const key = [DIRECTORY_SYNC_LOCK_NAMESPACE, `entra-directory-sync:${tenantId}`];
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    let locked = false;
    let broken: unknown = null;
    try {
      const [row] = await runner.query(`SELECT pg_try_advisory_lock($1::int, hashtext($2)) AS locked`, key);
      locked = row?.locked === true;
      if (!locked) return null;
      return await fn(runner);
    } finally {
      if (locked) {
        try {
          const [row] = await runner.query(`SELECT pg_advisory_unlock($1::int, hashtext($2)) AS unlocked`, key);
          if (row?.unlocked !== true) broken = new Error('directory sync lock not held at release');
        } catch (err) {
          broken = err;
        }
      }
      if (broken) {
        this.logger.warn(
          `[${ENTRA_DIRECTORY_SYNC_TASK}] tenant ${tenantId}: sync lock connection discarded: ${(broken as any)?.message || broken}`,
        );
      }
      await releaseOrDestroy(runner, broken);
    }
  }

  private async runTenantSync(tenant: Tenant, runner: QueryRunner): Promise<TenantSyncResult> {
    const tenantId = tenant.id;
    const entraTenantId = tenant.entra_tenant_id as string;
    const result = emptyResult('ok');
    // Every transaction of the run is a short one on the lock's connection.
    const inTenant = <R>(fn: (manager: EntityManager) => Promise<R>) =>
      withTenantExecution(this.dataSource, tenantId, fn, { runner });

    let token: string;
    try {
      token = await this.entra.acquireAppToken(entraTenantId);
      // A token is issued even without admin consent; only Graph tells the truth.
      // Probe once so tenants with no linked users still report consent_required.
      await this.entra.probeDirectoryAccess(token);
    } catch (err: any) {
      // Never keep a token that Graph refused: the next run must re-acquire.
      this.entra.invalidateAppToken(entraTenantId);
      result.status = this.entra.isConsentError(err) ? 'consent_required' : 'error';
      result.message = err?.message || String(err);
      await this.recordStatus(tenant, result, runner.manager);
      return result;
    }

    const managerEntries: DirectoryManagerEntry[] = [];
    const leaving: Array<{ user: User; reason: 'removed' | 'deactivated' }> = [];

    try {
      const linked = (
        await inTenant((manager) =>
          manager.getRepository(User).find({
            where: { external_auth_provider: 'entra', status: In(SYNCED_STATUSES) } as any,
          }),
        )
      ).filter((u) => !!u.external_subject);

      for (let i = 0; i < linked.length; i += GRAPH_ID_BATCH) {
        const subjects = linked.slice(i, i + GRAPH_ID_BATCH).map((u) => u.external_subject as string);
        // Outside any transaction: Graph may be slow.
        const profiles = await this.entra.fetchDirectoryUsers(token, subjects);
        const byId = new Map(profiles.filter((p) => p.id).map((p) => [p.id as string, p]));

        await inTenant(async (manager) => {
          const repo = manager.getRepository(User);
          // Read again: the people may have changed during the Graph call (disabled, relinked, made
          // local by a disconnect). Locked by id until the end of the transaction, so that the save
          // below never writes back a link removed meanwhile.
          const chunk = (
            await repo.find({
              where: { external_auth_provider: 'entra', external_subject: In(subjects), status: In(SYNCED_STATUSES) } as any,
              order: { id: 'ASC' },
              lock: { mode: 'pessimistic_write' },
            })
          ).filter((u) => !!u.external_subject);
          for (const user of chunk) {
            const profile = byId.get(user.external_subject as string);
            const action = decideDirectoryAction(profile);
            if (action !== 'sync') {
              leaving.push({ user, reason: action === 'disable_removed' ? 'removed' : 'deactivated' });
              continue;
            }
            await this.applyDirectoryProfile(user, profile as DirectoryProfile, manager);
            await repo.save(user);
            result.synced++;
            const managerExternalId = readManagerExternalId(profile);
            if (managerExternalId) managerEntries.push({ userId: user.id, managerExternalId });
          }
        });
      }

      // The workspace keeps an enabled Administrator: the directory does not disable the last
      // one, it becomes a local account, and the report names them. One short transaction per account, taking its locks as
      // every write on a person does: the person first, then the Administrator role (locked by
      // the last-administrator check until the transaction ends). A transaction for the whole list
      // would hold the role while locking the next person, the reverse order. Only an account this
      // run disables is counted.
      for (const { user, reason } of leaving) {
        const outcome = await inTenant(async (manager) => {
          // Still the account the directory answered for: an account made local meanwhile (the
          // workspace disconnected, the person unlinked) is out of the sync.
          const [current] = await manager.query(
            `SELECT status FROM users
              WHERE tenant_id = $1 AND id = $2 AND external_auth_provider = 'entra' AND external_subject = $3
              FOR UPDATE`,
            [tenantId, user.id, user.external_subject],
          );
          if (!current || current.status === 'disabled') return 'unchanged' as const;
          if ((await lastActiveAdministratorsLeaving(manager, [{ userId: user.id, status: 'disabled' }])).length > 0) {
            // Kept enabled, and made a local account: "Forgot password" gives it back access. Out
            // of the sync from then on.
            await this.users.unlinkExternalSignIn(user.id, null, { manager, sourceRef: 'entra-sync:last-administrator' });
            return 'kept' as const;
          }
          await this.users.disableUser(user.id, null, { manager, sourceRef: `entra-sync:${reason}` });
          return 'disabled' as const;
        });
        if (outcome === 'kept') {
          result.kept_administrator = personName(user);
          this.logger.warn(
            `[${ENTRA_DIRECTORY_SYNC_TASK}] tenant ${tenantId}: user ${user.id} ${reason} in the directory, kept enabled as the last administrator and made a local account`,
          );
        } else if (outcome === 'disabled') {
          if (reason === 'removed') result.removed++;
          else result.disabled++;
        }
      }

      // The reporting line gets its own short transaction: the cycle guard's
      // advisory lock must not be held long against someone editing a manager by hand.
      if (managerEntries.length > 0) {
        const managers = await inTenant((manager) => this.syncDirectoryManagers(tenantId, managerEntries, manager));
        result.managers_updated = managers.updated;
        result.managers_unresolved = managers.unresolved;
      }
    } catch (err: any) {
      this.entra.invalidateAppToken(entraTenantId);
      result.status = this.entra.isConsentError(err) ? 'consent_required' : 'error';
      result.message = err?.message || String(err);
    }

    await this.recordStatus(tenant, result, runner.manager);
    return result;
  }

  /**
   * Write directory-owned fields onto a user: names/title/phones (non-empty
   * wins, empty never clears), department and company matched by name against
   * existing KANAP records (never auto-created), locale only if unset, and the
   * external_synced_at stamp. Shared by the login path and the scheduled sync.
   * Caller saves the entity.
   */
  async applyDirectoryProfile(
    user: User,
    profile: DirectoryProfile,
    manager: EntityManager,
    claims?: { given_name?: string; family_name?: string; name?: string } | null,
  ): Promise<void> {
    mergeScalarFields(user, profile, resolveDirectoryNames(profile, claims));

    // A department belongs to its company (P12 and P13 of 26.12.1, `common/record-membership.ts`): the
    // directory's department is looked up in the person's company; without a company, the one
    // department of that name gives it. A name that settles nothing leaves the department as it is.
    const stored = { company_id: user.company_id ?? null, department_id: user.department_id ?? null };
    const given: Record<string, string | null> = {};
    const companyName = (profile.companyName ?? '').trim();
    if (companyName) {
      const company = await manager
        .getRepository(Company)
        .createQueryBuilder('c')
        .where('c.tenant_id = :tenantId AND LOWER(c.name) = LOWER(:name)', { tenantId: user.tenant_id, name: companyName })
        .getOne();
      if (company) given.company_id = company.id;
    }

    const departmentName = (profile.department ?? '').trim();
    if (departmentName) {
      const candidates = await manager
        .getRepository(Department)
        .createQueryBuilder('d')
        .where('d.tenant_id = :tenantId AND LOWER(d.name) = LOWER(:name)', { tenantId: user.tenant_id, name: departmentName })
        .getMany();
      const companyId = given.company_id ?? stored.company_id;
      const match = companyId
        ? candidates.find((d) => d.company_id === companyId)
        : (candidates.length === 1 ? candidates[0] : undefined);
      if (match) given.department_id = match.id;
    }
    Object.assign(user, await settleRecordMembership(manager, [DEPARTMENT_PAIR], given, stored, user.tenant_id ?? null));

    user.external_synced_at = new Date();
  }

  /**
   * Reporting line from the directory, for the nightly sync and for the
   * login-time refresh. Manager object ids are resolved to KANAP users through
   * `external_subject`; the value is written on the synced person's contributor
   * row, when they have one -- users who are not contributors carry no
   * reporting line, and a manager who is not a KANAP user yet is left for a
   * later run rather than clearing what is stored.
   *
   * Writes go through TeamMemberConfigService, so the directory obeys the same
   * rules as a manual edit (tenant, not self, no cycle) and stamps
   * `manager_source = 'entra'`, which makes the field read-only in the app.
   * The caller supplies a transactional manager: the cycle guard takes a
   * transaction-scoped advisory lock, and the contributor table is under FORCE
   * row level security.
   */
  async syncDirectoryManagers(
    tenantId: string,
    entries: DirectoryManagerEntry[],
    manager: EntityManager,
  ): Promise<{ updated: number; unresolved: number }> {
    const wanted = entries.filter((entry) => !!entry.managerExternalId);
    if (wanted.length === 0) return { updated: 0, unresolved: 0 };

    // Two batched reads for the whole set, never one query per person.
    const managerRows: Array<{ id: string; external_subject: string }> = await manager.query(
      `SELECT id, external_subject FROM users
       WHERE tenant_id = $1 AND external_auth_provider = 'entra' AND external_subject = ANY($2::text[])`,
      [tenantId, [...new Set(wanted.map((entry) => entry.managerExternalId as string))]],
    );
    const userIdByExternalSubject = new Map(managerRows.map((row) => [row.external_subject, row.id]));

    const contributorRows: Array<{
      id: string;
      user_id: string;
      manager_user_id: string | null;
      manager_source: string | null;
    }> = await manager.query(
      `SELECT id, user_id, manager_user_id, manager_source
       FROM portfolio_team_member_configs
       WHERE tenant_id = $1 AND user_id = ANY($2::uuid[])`,
      [tenantId, wanted.map((entry) => entry.userId)],
    );
    const contributorByUserId = new Map(contributorRows.map((row) => [row.user_id, row]));

    let updated = 0;
    let unresolved = 0;
    for (const entry of wanted) {
      const contributor = contributorByUserId.get(entry.userId);
      if (!contributor) continue;

      const managerUserId = userIdByExternalSubject.get(entry.managerExternalId as string);
      if (!managerUserId) {
        unresolved += 1;
        continue;
      }
      // Steady state is a no-op: rewriting every night would fill the audit
      // trail with changes nobody made.
      if (contributor.manager_user_id === managerUserId && contributor.manager_source === 'entra') continue;

      try {
        await this.contributors.update(
          contributor.id,
          { manager_user_id: managerUserId },
          null,
          { manager, managerSource: 'entra' },
        );
        updated += 1;
      } catch (err: any) {
        // A reporting line only half-represented in KANAP can close a loop the
        // directory does not have. One refusal must not stop the others.
        unresolved += 1;
        this.logger.warn(
          `[${ENTRA_DIRECTORY_SYNC_TASK}] manager not applied to contributor ${contributor.id}: ${err?.message || err}`,
        );
      }
    }

    return { updated, unresolved };
  }

  private async recordStatus(tenant: Tenant, result: TenantSyncResult, manager: EntityManager): Promise<void> {
    const previous = ((tenant.entra_metadata as any)?.directory_sync ?? {}) as Record<string, any>;
    const now = new Date().toISOString();
    const directory_sync = {
      status: result.status,
      message: result.message ?? null,
      last_attempt_at: now,
      last_success_at: result.status === 'ok' ? now : previous.last_success_at ?? null,
      ...(result.status === 'ok'
        ? {
            synced: result.synced,
            disabled: result.disabled,
            removed: result.removed,
            managers_updated: result.managers_updated,
            managers_unresolved: result.managers_unresolved,
            kept_administrator: result.kept_administrator,
          }
        : {}),
    };
    try {
      // Only the sync's own key: the tenant was loaded when the sync started,
      // and the rest of entra_metadata may have changed since. Nothing is written
      // when SSO was disconnected or moved to another directory meanwhile.
      await this.tenants.setEntraMetadataKey(tenant.id, 'directory_sync', directory_sync, {
        manager,
        whenEntraTenantId: tenant.entra_tenant_id,
        // The workspace's choice, set meanwhile maybe: never the run's to change.
        keep: ['enabled'],
      });
    } catch (err: any) {
      this.logger.warn(`[${ENTRA_DIRECTORY_SYNC_TASK}] could not record status for tenant ${tenant.id}: ${err?.message || err}`);
    }
  }
}

function emptyResult(status: DirectorySyncStatus): TenantSyncResult {
  return {
    status,
    message: null,
    synced: 0,
    disabled: 0,
    removed: 0,
    managers_updated: 0,
    managers_unresolved: 0,
    kept_administrator: null,
  };
}

/** The name the sync report shows for a person: first and last name, or the e-mail without them. */
function personName(user: User): string {
  return [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || user.email;
}

/**
 * Returns the connection to the pool, or destroys it when `broken` is set or the return fails (an
 * advisory lock may be left on it). TypeORM's own path for a broken connection: pg-pool discards a
 * client released with an error.
 */
async function releaseOrDestroy(runner: QueryRunner, broken: unknown): Promise<void> {
  const discard = (err: unknown) =>
    (runner as unknown as { releasePostgresConnection(err: Error): Promise<void> }).releasePostgresConnection(
      err instanceof Error ? err : new Error(String(err)),
    );
  if (broken) {
    await discard(broken);
    return;
  }
  try {
    await runner.release();
  } catch (err) {
    await discard(err ?? new Error('release failed')).catch(() => undefined);
  }
}
