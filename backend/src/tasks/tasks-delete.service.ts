import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Task } from './task.entity';
import { AuditService } from '../audit/audit.service';
import { BaseDeleteService } from '../common/base-delete.service';
import { BulkDeleteResult, DeleteOptions } from '../common/delete.types';
import { withSavepoint } from '../common/savepoint.util';
import { UserTimeAggregateService } from '../portfolio/services/user-time-aggregate.service';
import { deleteTaskActivities } from './task-delete-cleanup';
import { assertTaskDeletable } from './task-data-access';
import { checkIds, RecordInUseException, refusalDetails, refusalsFrom, type DeleteRefusal } from '../common/record-in-use';
import { IncidentViewer, taskIncidentVisibilitySql } from '../incidents/incident-visibility';

/**
 * The refusal of each task's delete that is the origin of a request (`TASK_REQUEST_ORIGIN`, the
 * request's reference in `params`), in the order of `tasks`; null for the others.
 */
export async function originRefusals(
  manager: EntityManager,
  tasks: ReadonlyArray<{ id: string; title: string | null }>,
): Promise<Array<RecordInUseException | null>> {
  if (tasks.length === 0) return [];
  const rows: Array<{ task_id: string; id: string; item_number: number | null }> = await manager.query(
    `SELECT DISTINCT ON (origin_task_id) origin_task_id::text AS task_id, id::text AS id, item_number
       FROM portfolio_requests
      WHERE tenant_id = app_current_tenant() AND origin_task_id = ANY($1::uuid[])
      ORDER BY origin_task_id, item_number NULLS LAST, id`,
    [tasks.map((task) => task.id)],
  );
  const byTask = new Map(rows.map((row) => [row.task_id, row]));
  return tasks.map((task) => {
    const request = byTask.get(task.id);
    if (!request) return null;
    const reference = request.item_number ? `REQ-${request.item_number}` : request.id;
    return new RecordInUseException('TASK_REQUEST_ORIGIN', 'task', task.title ?? '', [],
      `Cannot delete task because it is the origin of request ${reference}`, { reference });
  });
}

@Injectable()
export class TasksDeleteService extends BaseDeleteService<Task> {
  protected override readonly logger = new Logger(TasksDeleteService.name);

  constructor(
    @InjectRepository(Task) repository: Repository<Task>,
    audit: AuditService,
    @Inject(forwardRef(() => UserTimeAggregateService))
    private readonly userTimeAggregateService: UserTimeAggregateService,
  ) {
    super(repository, null, audit, {
      entityName: 'Task',
      auditTable: 'tasks',
      cascadeRelations: [],
    });
  }

  /**
   * Override delete to be idempotent (not throw if already deleted)
   */
  override async delete(taskId: string, opts?: DeleteOptions): Promise<void> {
    const manager = opts?.manager ?? this.repository.manager;
    const repo = this.getRepo(manager);
    const existing = await repo.findOne({ where: { id: taskId } as any });
    if (!existing) return; // idempotent - no error if not found
    // Before its history goes: the DELETE of a task whose object the person cannot modify touches no row.
    await assertTaskDeletable(manager, existing);

    const refusal = (await originRefusals(manager, [existing]))[0] ?? null;
    if (refusal) throw refusal;

    const rows = await manager.query(
      `SELECT DISTINCT user_id,\n              to_char(date_trunc('month', logged_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS year_month\n       FROM task_time_entries\n       WHERE task_id = $1\n         AND user_id IS NOT NULL`,
      [taskId],
    );

    await super.delete(taskId, opts);

    for (const row of rows) {
      // The month as it leaves the base, in text: a `date` column read as a Date lands on the
      // day before on a server outside UTC, and the recalculation would write the wrong month.
      await this.userTimeAggregateService.recalculateUserMonth(row.user_id as string, row.year_month as string, manager);
    }
  }

  /** The task's history goes with it, here before its foreign key would cascade (migration 1854160000000). */
  protected override async beforeDelete(task: Task, manager: EntityManager): Promise<void> {
    await deleteTaskActivities(manager, task.tenant_id, [task.id]);
  }

  /**
   * Legacy method signature for backwards compatibility
   */
  async deleteTask(taskId: string, userId: string | null, opts?: { manager?: EntityManager }): Promise<void> {
    await this.delete(taskId, { manager: opts?.manager, userId });
  }

  /** The check before a delete (`POST /tasks/delete-check`): the tasks of `ids` a request started from, which it would refuse. Nothing is written. */
  async deleteCheck(ids: unknown[], opts?: { manager?: EntityManager; viewer?: IncidentViewer | null }): Promise<{ refused: DeleteRefusal[] }> {
    const manager = opts?.manager ?? this.repository.manager;
    const wanted = checkIds(ids);
    if (wanted.length === 0) return { refused: [] };
    const params: unknown[] = [wanted];
    const visibility = taskIncidentVisibilitySql('t', opts?.viewer, params);
    const rows: Array<{ id: string; title: string }> = await manager.query(
      `SELECT t.id::text AS id, t.title
       FROM tasks t
       WHERE t.tenant_id = app_current_tenant()
         AND t.id = ANY($1::uuid[])
         ${visibility}`,
      params,
    );
    const refusals = await originRefusals(manager, rows);
    const byId = new Map(rows.map((row, index) => [row.id, refusals[index]]));
    return refusalsFrom(wanted, rows, (row) => row.title, async (row) => byId.get(row.id) ?? null);
  }

  /**
   * Bulk delete multiple tasks
   */
  async bulkDelete(
    taskIds: string[],
    userId: string | null,
    opts?: { manager?: EntityManager; viewer?: IncidentViewer | null },
  ): Promise<BulkDeleteResult> {
    const manager = opts?.manager ?? this.repository.manager;
    const repo = this.getRepo(manager);
    const result: BulkDeleteResult = { deleted: [], failed: [] };

    // One batch read: a task of an incident this reader cannot see is absent, so its
    // id reads as unknown and is never deleted or named.
    const wanted = checkIds(taskIds);
    const params: unknown[] = [wanted];
    const visibility = wanted.length > 0 ? taskIncidentVisibilitySql('t', opts?.viewer, params) : '';
    const visibleRows: Array<{ id: string }> = wanted.length > 0
      ? await manager.query(
        `SELECT t.id::text AS id
         FROM tasks t
         WHERE t.tenant_id = app_current_tenant()
           AND t.id = ANY($1::uuid[])
           ${visibility}`,
        params,
      )
      : [];
    const visible = new Set(visibleRows.map((row) => row.id.toLowerCase()));

    for (const id of taskIds) {
      if (!visible.has(String(id || '').toLowerCase())) {
        result.failed.push({ id, name: 'Unknown', reason: 'Not found', code: 'not_found' });
        continue;
      }
      try {
        const found = await withSavepoint(manager, async () => {
          const before = await repo.findOne({ where: { id } as any });
          if (!before) return false;
          await this.delete(id, { manager, userId });
          return true;
        });
        if (!found) {
          result.failed.push({ id, name: 'Unknown', reason: 'Not found', code: 'not_found' });
          continue;
        }
        result.deleted.push(id);
      } catch (e: any) {
        let name = 'Unknown';
        try {
          const t = await withSavepoint(manager, () => repo.findOne({ where: { id } as any }));
          if (t) name = t.title || t.id;
        } catch (err: any) {
          this.logger.warn(`Failed to fetch task name for error reporting: ${err?.message || 'Unknown error'}`);
        }
        result.failed.push({ id, name, reason: e?.message || 'Unknown error', ...refusalDetails(e) });
      }
    }
    return result;
  }
}
