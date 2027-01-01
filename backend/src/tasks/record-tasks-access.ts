import { applyDecorators, CanActivate, ExecutionContext, Injectable, NotFoundException, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EntityManager } from 'typeorm';
import { ParticipationAccessScope, resolveBusinessContributorScopeForUser, taskParticipantCondition } from '../auth/business-contributor-scope';
import { moduleRightRequired, requestContextMissing } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { PermissionLevel, RequireLevel } from '../auth/require-level.decorator';
import { hasLevel } from '../common/relations/relations-access';
import { transactionDataAccessMode } from '../data-access/data-access';
import { incidentConfidentialityPredicate, incidentViewerFromContext, taskIncidentVisibilitySql, type IncidentViewer } from '../incidents/incident-visibility';
import type { TenantRequest } from '../common/decorators/tenant.decorator';

/**
 * The tasks of a record are read and changed with two rights: the record's, and the one of the
 * tasks at the level of the Tasks page (reader to read, member to change). On top of them, the
 * rules of the Tasks page: a Business Contributor finds the tasks they take part in, a person with
 * limited data access those of the lines and contracts they read (row level security).
 *
 * This file is the one place that says it. A route of a record's tasks carries `RecordTasksRoute`
 * and passes `recordTasksScope` to the service; a service or a tool that reads or links them
 * without a route asks `recordTasksRead`, `assertTaskRecordRight`. The inventory
 * `record-tasks-routes.inventory.spec.ts` refuses a new route without the decorator.
 */
export type TaskRecord = 'project' | 'contract' | 'spend_item' | 'incident' | 'application' | 'asset';
/** `link`: choosing which existing tasks a record is linked to; the task itself is not changed. */
export type RecordTasksAction = 'read' | 'write' | 'link';

const TASKS_LEVEL: Record<RecordTasksAction, PermissionLevel> = { read: 'reader', write: 'member', link: 'reader' };

/** The record's own right: the level its screen asks to read it, and to work on its tasks. */
const RECORD_RIGHT: Record<TaskRecord, { resource: string; read: PermissionLevel; write: PermissionLevel }> = {
  project: { resource: 'portfolio_projects', read: 'reader', write: 'contributor' },
  contract: { resource: 'contracts', read: 'reader', write: 'member' },
  spend_item: { resource: 'budget', read: 'reader', write: 'reader' },
  incident: { resource: 'incidents', read: 'reader', write: 'reader' },
  application: { resource: 'applications', read: 'reader', write: 'member' },
  asset: { resource: 'infrastructure', read: 'reader', write: 'member' },
};

export const RECORD_TASKS_KEY = 'record_tasks';
export type RecordTasksMeta = { record: TaskRecord; action: RecordTasksAction };

type AccessContext = Pick<TenantRequest, 'isAdmin' | 'permissions'>;

/** The record's right to read (`read`) or work on (`write`) its tasks. */
export function taskRecordRight(record: TaskRecord, action: 'read' | 'write'): { resource: string; level: PermissionLevel } {
  return { resource: RECORD_RIGHT[record].resource, level: RECORD_RIGHT[record][action] };
}

/** 403 when the person lacks that right. */
export function assertTaskRecordRight(ctx: AccessContext, record: TaskRecord, action: 'read' | 'write'): void {
  const { resource, level } = taskRecordRight(record, action);
  if (!hasLevel(ctx, resource, level)) throw moduleRightRequired(resource, level);
}

/** The record's right, on the rights `PermissionGuard` read for the request (it runs first). */
@Injectable()
export class RecordTasksGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const { record, action } = this.reflector.get<RecordTasksMeta>(RECORD_TASKS_KEY, context.getHandler());
    assertTaskRecordRight(context.switchToHttp().getRequest(), record, action === 'read' ? 'read' : 'write');
    return true;
  }
}

/** A route of a record's tasks: the tasks right, then the record's. */
export const RecordTasksRoute = (record: TaskRecord, action: RecordTasksAction) => applyDecorators(
  SetMetadata(RECORD_TASKS_KEY, { record, action } satisfies RecordTasksMeta),
  RequireLevel('tasks', TASKS_LEVEL[action]),
  UseGuards(PermissionGuard, RecordTasksGuard),
);

/** The caller of a route, as Express hands it (`@Req()`) or as `@Tenant()` does. */
export type RecordTasksCaller = {
  isAdmin?: boolean;
  permissions?: Record<string, string>;
  user?: { sub?: string };
  userId?: string;
  tenant?: { id?: string };
  tenantId?: string;
  queryRunner?: { manager: EntityManager };
  manager?: EntityManager;
};

/**
 * The tasks a Business Contributor takes part in, as on the Tasks page; undefined: every task.
 * A request without its user or its connection is refused, never read as "every task".
 */
export async function recordTasksScope(caller: RecordTasksCaller, action: RecordTasksAction): Promise<ParticipationAccessScope | undefined> {
  if (caller.isAdmin === true) return undefined;
  const userId = caller.userId ?? caller.user?.sub;
  const manager = caller.queryRunner?.manager ?? caller.manager;
  if (!userId || !manager) throw requestContextMissing('Access scope could not be resolved');
  return resolveBusinessContributorScopeForUser(
    { manager, userId, tenantId: caller.tenantId ?? caller.tenant?.id ?? null }, 'tasks', TASKS_LEVEL[action],
  );
}

/**
 * What a record's page shows of its tasks: `null` without the tasks right, which is not "none".
 * `viewer`: for the reads that cross every record (`taskReadCondition`), the tasks of a
 * confidential incident.
 */
export type RecordTasksRead = { scope?: ParticipationAccessScope; viewer?: IncidentViewer } | null;

export async function recordTasksRead(caller: RecordTasksCaller): Promise<RecordTasksRead> {
  if (!hasLevel(caller, 'tasks', 'reader')) return null;
  const viewer = incidentViewerFromContext({ ...caller, userId: caller.userId ?? caller.user?.sub });
  return { scope: await recordTasksScope(caller, 'read'), viewer };
}

/**
 * SQL: the person reads the task of `alias`, as on the Tasks page. Binds the person to `params`
 * when their participation or a confidential incident decides.
 */
export function taskReadCondition(tasks: RecordTasksRead, alias: string, params: unknown[]): string {
  if (!tasks) return 'FALSE';
  const confidentiality = taskIncidentVisibilitySql(alias, tasks.viewer, params);
  if (!tasks.scope) return `(TRUE${confidentiality})`;
  params.push(tasks.scope.userId);
  return `(${taskParticipantCondition(alias, `$${params.length}`)}${confidentiality})`;
}

/**
 * The person reads every task of the workspace: no participation rule, every incident, no limited
 * data access. A task that is gone no longer says what it hung off, so it is named to them alone.
 */
export async function readsEveryTask(tasks: RecordTasksRead, manager: EntityManager | undefined): Promise<boolean> {
  if (!tasks || tasks.scope || !manager) return false;
  if (!incidentConfidentialityPredicate('i', tasks.viewer, []).unrestricted) return false;
  return (await transactionDataAccessMode(manager)) === 'all';
}

/** The task is one of the record's (a task without a record is one of none). */
export function isTaskOfRecord(
  task: { related_object_type: string | null; related_object_id: string | null },
  record: { type: string | null; id: string | null },
): boolean {
  return task.related_object_type === record.type
    && (task.related_object_id ?? '').toLowerCase() === (record.id ?? '').toLowerCase();
}

/** 404 unless the task is one of the record's, and one the person may see (`scope`). */
export async function assertTaskOfRecord(
  manager: EntityManager,
  record: { type: string | null; id: string | null },
  taskId: string,
  scope: ParticipationAccessScope | undefined,
): Promise<void> {
  const rows = await manager.query(
    `SELECT 1
       FROM tasks t
      WHERE t.id = $1
        AND t.tenant_id = app_current_tenant()
        AND t.related_object_type IS NOT DISTINCT FROM $2::text
        AND t.related_object_id IS NOT DISTINCT FROM $3::uuid
        ${scope ? `AND ${taskParticipantCondition('t', '$4')}` : ''}
      LIMIT 1`,
    scope ? [taskId, record.type, record.id, scope.userId] : [taskId, record.type, record.id],
  );
  if (!rows?.length) throw new NotFoundException('Task not found');
}
