import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { User } from './user.entity';
import { AuditService } from '../audit/audit.service';
import { BaseDeleteService } from '../common/base-delete.service';
import { BulkDeleteResult } from '../common/delete.types';
import { withSavepoint } from '../common/savepoint.util';
import { userAuditSnapshot } from './users.service';
import { checkIds, RecordInUseException, refusalDetails, refusalsFrom, type DeleteRefusal } from '../common/record-in-use';
import {
  LAST_ADMINISTRATOR_MESSAGE,
  lastActiveAdministratorsLeaving,
  lockPeople,
  PERSON_ABOVE_OWN_RIGHTS_MESSAGE,
  personAboveActorRights,
  type RoleGrantActor,
} from '../roles/role-grant-ceiling';

type DeleteOpts = { manager?: EntityManager; roleGrant?: RoleGrantActor };

@Injectable()
export class UsersDeleteService extends BaseDeleteService<User> {
  protected override readonly logger = new Logger(UsersDeleteService.name);

  constructor(
    @InjectRepository(User) repository: Repository<User>,
    audit: AuditService,
  ) {
    super(repository, null, audit, {
      entityName: 'User',
      auditTable: 'users',
      cascadeRelations: [],
    });
  }

  /** A user's name in refusals and delete reports: the full name, the e-mail only when the user has no name. */
  private getUserDisplayName(user: User): string {
    return `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim() || user.email || user.id;
  }

  /**
   * The refusal of a user's delete, or null: one's own account (`USER_OWN_ACCOUNT`: disable it
   * instead), a person who has more rights than the one deleting (`PERSON_ABOVE_OWN_RIGHTS`), the
   * workspace's last enabled Administrator (`LAST_ADMINISTRATOR`).
   */
  private async refusalOf(manager: EntityManager, user: User, actorId: string | null, roleGrant?: RoleGrantActor): Promise<RecordInUseException | null> {
    const name = this.getUserDisplayName(user);
    if (actorId && actorId === user.id) {
      return new RecordInUseException('USER_OWN_ACCOUNT', 'user', name, [], 'You cannot delete your own account. Disable it instead if needed.');
    }
    if (roleGrant && await personAboveActorRights(manager, roleGrant, user.id)) {
      return new RecordInUseException('PERSON_ABOVE_OWN_RIGHTS', 'user', name, [], PERSON_ABOVE_OWN_RIGHTS_MESSAGE);
    }
    if ((await lastActiveAdministratorsLeaving(manager, [{ userId: user.id, deleted: true }])).length > 0) {
      return new RecordInUseException('LAST_ADMINISTRATOR', 'user', name, [], LAST_ADMINISTRATOR_MESSAGE);
    }
    return null;
  }

  /** The check before a delete (`POST /users/delete-check`): which of `ids` would be refused, and why. Nothing is written. */
  async deleteCheck(ids: string[], actorId: string | null, opts?: DeleteOpts): Promise<{ refused: DeleteRefusal[] }> {
    const manager = opts?.manager ?? this.repository.manager;
    const wanted = checkIds(ids);
    if (wanted.length === 0) return { refused: [] };
    const rows: User[] = await manager.query(
      `SELECT id, email, first_name, last_name FROM users WHERE tenant_id = app_current_tenant() AND id = ANY($1::uuid[])`,
      [wanted],
    );
    return refusalsFrom(wanted, rows, (row) => this.getUserDisplayName(row), (row) => this.refusalOf(manager, row, actorId, opts?.roleGrant));
  }

  /**
   * Delete a user by ID
   * Note: actorId is used to prevent self-deletion
   */
  async deleteUser(id: string, actorId: string | null, opts?: DeleteOpts): Promise<void> {
    const manager = opts?.manager ?? this.repository.manager;
    const repo = this.getRepo(manager);
    // The person's row is locked before it is read (see lockPeople).
    await lockPeople(manager, [id]);
    const user = await repo.findOne({ where: { id } as any });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const refusal = await this.refusalOf(manager, user, actorId, opts?.roleGrant);
    if (refusal) throw refusal;

    try {
      // The task owner and viewer lists name users without a foreign key: the user leaves them here.
      await this.leaveKeepingDates(manager, user.tenant_id, id, 'tasks',
        'owner_ids = t.owner_ids - $2::text, viewer_ids = t.viewer_ids - $2::text',
        '(owner_ids @> to_jsonb($2::text) OR viewer_ids @> to_jsonb($2::text))');
      // The key of a contributor's manager would empty it on the delete (ON DELETE SET NULL), and the
      // trigger would date the contributors: the person leaves them here first, with their dates.
      await this.leaveKeepingDates(manager, user.tenant_id, id, 'portfolio_team_member_configs',
        'manager_user_id = NULL', 'manager_user_id = $2::uuid');
      // The team members a budget line covers in a project's or a request's costs: a list without a
      // key. The links carry no modification date.
      for (const table of ['portfolio_project_opex', 'portfolio_request_opex']) {
        await manager.query(
          `UPDATE ${table} SET covered_user_ids = covered_user_ids - $2::text
            WHERE tenant_id = $1 AND covered_user_ids @> to_jsonb($2::text)`,
          [user.tenant_id, id],
        );
      }
      await repo.delete({ id } as any);
    } catch (error: any) {
      if (error?.code === '23503' || error?.message?.includes('foreign key constraint')) {
        const label = this.getUserDisplayName(user);
        throw new RecordInUseException(
          'RECORD_IN_USE',
          'user',
          label,
          [],
          `Cannot delete user "${label}": it is referenced by other records. Disable the user instead or remove references first.`,
        );
      }
      throw error;
    }

    await this.audit.log(
      {
        table: 'users',
        recordId: id,
        action: 'delete',
        before: userAuditSnapshot(user),
        after: null,
        userId: actorId ?? null,
      },
      { manager },
    );
  }

  /**
   * Takes the person `userId` out of the rows of `table` that name them (`where`, by `set`). A person
   * leaving is no edit of these records: the second statement writes back the modification date the
   * first one read, and a statement that writes the date keeps it (migration 1856270000000).
   */
  private async leaveKeepingDates(manager: EntityManager, tenantId: string, userId: string, table: string, set: string, where: string): Promise<void> {
    const [left]: [Array<{ id: string; updated_at: string }>, number] = await manager.query(
      `WITH named AS (
         SELECT id, updated_at::text AS updated_at FROM ${table}
          WHERE tenant_id = $1 AND ${where}
          FOR UPDATE
       )
       UPDATE ${table} t SET ${set}
         FROM named
        WHERE t.tenant_id = $1 AND t.id = named.id
       RETURNING t.id, named.updated_at`,
      [tenantId, userId],
    );
    if (left.length === 0) return;
    await manager.query(
      `UPDATE ${table} t SET updated_at = v.updated_at::timestamptz
         FROM unnest($2::uuid[], $3::text[]) AS v(id, updated_at)
        WHERE t.tenant_id = $1 AND t.id = v.id`,
      [tenantId, left.map((row) => row.id), left.map((row) => row.updated_at)],
    );
  }

  /**
   * Bulk delete multiple users
   */
  async bulkDelete(ids: string[], actorId: string | null, opts?: DeleteOpts): Promise<BulkDeleteResult> {
    const manager = opts?.manager ?? this.repository.manager;
    const repo = this.getRepo(manager);
    const result: BulkDeleteResult = { deleted: [], failed: [] };
    // Every row first, in id order (see lockPeople).
    await lockPeople(manager, checkIds(ids));

    for (const id of ids) {
      try {
        await withSavepoint(manager, () => this.deleteUser(id, actorId, { manager, roleGrant: opts?.roleGrant }));
        result.deleted.push(id);
      } catch (error: any) {
        let name = 'Unknown';
        try {
          const u = await withSavepoint(manager, () => repo.findOne({ where: { id } as any }));
          if (u) {
            name = this.getUserDisplayName(u);
          }
        } catch (err: any) {
          this.logger.warn(`Failed to fetch user name for error reporting: ${err?.message || 'Unknown error'}`);
        }
        result.failed.push({ id, name, reason: error?.message || 'Unknown error', ...refusalDetails(error) });
      }
    }

    return result;
  }
}
