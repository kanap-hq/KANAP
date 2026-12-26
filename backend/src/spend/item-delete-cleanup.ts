import { HttpException, Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AuditService, AuditSourceOptions } from '../audit/audit.service';
import { readBudgetColumns } from '../budget-columns/budget-columns.util';
import { frozenColumnParams } from '../freeze/frozen-column';
import { AmountMeasure, AMOUNT_MEASURES, MEASURE_FREEZE_COLUMN } from './amounts-write.util';
import { RecordInUseException } from '../common/record-in-use';
import { withSavepoint } from '../common/savepoint.util';
import { unreferencedPaths } from '../common/storage-path-refs';
import { StorageService } from '../common/storage/storage.service';
import { UserTimeAggregateService } from '../portfolio/services/user-time-aggregate.service';
import { deleteTaskActivities } from '../tasks/task-delete-cleanup';
import { deadlineAuditValue, handDeadlinesToRequests } from '../technologies/reports/deadline-actions';

// What an item delete removes besides versions, amounts and allocations. Links,
// attachments and contract links go here, before their foreign keys to the item
// would cascade (migration 1854160000000); tasks are polymorphic rows, which no
// key covers. Both natures share the tables
// (lot Z1), and their tasks the type `spend_item`.

export type ItemDeleteScope = 'opex' | 'capex';

const SCOPES = {
  opex: {
    itemColumn: 'spend_item_id',
    versions: 'spend_versions',
    amounts: 'spend_amounts',
    links: 'spend_links',
    attachments: 'spend_attachments',
    contractLinks: 'contract_spend_items',
    taskObjectType: 'spend_item',
  },
  capex: {
    itemColumn: 'spend_item_id',
    versions: 'spend_versions',
    amounts: 'spend_amounts',
    links: 'spend_links',
    attachments: 'spend_attachments',
    contractLinks: 'contract_spend_items',
    taskObjectType: 'spend_item',
  },
} as const;

/** A (year, column) of a line holding a non-zero amount while that column is frozen for `scope`. */
export type FrozenAmount = { budget_year: number; measure: AmountMeasure; scope: ItemDeleteScope };

/**
 * The (year, column, scope) where a line holds a non-zero amount in a column frozen for one of
 * `scopes`, in year order, each once; from `fromYear` on when given. One query joining the
 * versions, their months and the freezes. Reads only: the caller holds the line.
 */
export async function findFrozenAmounts(
  manager: EntityManager,
  tenantId: string,
  itemId: string,
  opts: { scopes: readonly ItemDeleteScope[]; fromYear?: number | null; limit?: number },
): Promise<FrozenAmount[]> {
  // Both natures share the tables since lot Z1: either entry names them.
  const s = SCOPES.opex;
  const measures = AMOUNT_MEASURES
    .map((measure) => `('${measure}', '${MEASURE_FREEZE_COLUMN[measure]}', a.${measure})`)
    .join(', ');
  const rows: Array<{ budget_year: number | string; measure: AmountMeasure; scope: ItemDeleteScope }> = await manager.query(
    `SELECT DISTINCT v.budget_year, m.measure, f.scope
       FROM ${s.versions} v
       JOIN ${s.amounts} a ON a.tenant_id = v.tenant_id AND a.version_id = v.id
       CROSS JOIN LATERAL (VALUES ${measures}) AS m(measure, column_key, amount)
       JOIN freeze_states f
         ON f.tenant_id = v.tenant_id AND f.budget_year = v.budget_year
        AND f.scope = ANY($3::text[]) AND f.column_key = m.column_key AND f.is_frozen
      WHERE v.tenant_id = $1 AND v.${s.itemColumn} = $2 AND m.amount <> 0
        AND ($4::int IS NULL OR v.budget_year >= $4::int)
      ORDER BY v.budget_year, m.measure, f.scope
      ${opts.limit ? `LIMIT ${Math.max(1, Math.floor(opts.limit))}` : ''}`,
    [tenantId, itemId, Array.from(new Set(opts.scopes)), opts.fromYear ?? null],
  );
  return rows.map((row) => ({ budget_year: Number(row.budget_year), measure: row.measure, scope: row.scope }));
}

/**
 * An item with a non-zero amount in a frozen (year, column) cannot be deleted:
 * the delete would change that frozen column. One query per item finds the
 * first such (year, column), joining the freezes. Runs in the delete's
 * transaction, before anything is removed.
 */
export async function assertNoFrozenAmounts(
  manager: EntityManager,
  scope: ItemDeleteScope,
  tenantId: string,
  itemId: string,
): Promise<void> {
  const refusal = await frozenAmountsRefusal(manager, scope, tenantId, itemId);
  if (refusal) throw refusal;
}

/**
 * The refusal `assertNoFrozenAmounts` throws, or null: `BUDGET_LINE_FROZEN`, a 409 naming the
 * column (the tenant's label) and the year (`params`). The check before a delete asks it too.
 */
export async function frozenAmountsRefusal(
  manager: EntityManager,
  scope: ItemDeleteScope,
  tenantId: string,
  itemId: string,
): Promise<RecordInUseException | null> {
  const [frozen] = await findFrozenAmounts(manager, tenantId, itemId, { scopes: [scope], limit: 1 });
  if (!frozen) return null;
  // `column` names it in English for the message; the interface names it in the person's language.
  const names = frozenColumnParams(await readBudgetColumns(manager, tenantId), frozen.measure);
  return new RecordInUseException(
    'BUDGET_LINE_FROZEN',
    'budget line',
    '',
    [],
    `This line has amounts in ${names.column} ${frozen.budget_year}, a frozen budget column. Unfreeze the column first, or set an end of validity date instead of deleting the line.`,
    { ...names, year: Number(frozen.budget_year) },
  );
}

export type ItemDependentsDeps = {
  audit: AuditService;
  timeAggregates: UserTimeAggregateService | null | undefined;
  userId: string | null;
  /** Who asked besides the user: Plaid's preview (`ai_chat` and its id), on every audit row here. */
  auditSource?: AuditSourceOptions;
};

/**
 * Deletes the item's links, attachment rows, contract links and tasks. Returns
 * the attachment storage paths, whose blobs go once the item's rows are gone
 * (`unreferencedPaths`, then `deleteBlobs`).
 */
export async function deleteItemDependents(
  manager: EntityManager,
  scope: ItemDeleteScope,
  tenantId: string,
  itemId: string,
  deps: ItemDependentsDeps,
): Promise<string[]> {
  const s = SCOPES[scope];

  await manager.query(`DELETE FROM ${s.links} WHERE tenant_id = $1 AND ${s.itemColumn} = $2`, [tenantId, itemId]);

  const attachments: Array<{ storage_path: string }> = await manager.query(
    `SELECT storage_path FROM ${s.attachments} WHERE tenant_id = $1 AND ${s.itemColumn} = $2`,
    [tenantId, itemId],
  );
  await manager.query(`DELETE FROM ${s.attachments} WHERE tenant_id = $1 AND ${s.itemColumn} = $2`, [tenantId, itemId]);

  await manager.query(`DELETE FROM ${s.contractLinks} WHERE tenant_id = $1 AND ${s.itemColumn} = $2`, [tenantId, itemId]);

  await deleteItemTasks(manager, s.taskObjectType, tenantId, itemId, deps);

  return [...new Set(attachments.map((a) => a.storage_path).filter(Boolean))];
}

/**
 * Deletes the tasks of one object (`related_object_type` / `related_object_id`): a budget line's,
 * a contract's. A task turned into a request is the request's `origin_task_id` (RESTRICT):
 * the request keeps its own copy of the task, so only the link is cleared, and
 * the request's history says which task it was ("T-n: title", read before the
 * delete, like the conversion's own entry). Task attachment blobs stay: a
 * converted request shares their paths, and the weekly ghost sweep removes the
 * unshared ones.
 */
export async function deleteItemTasks(
  manager: EntityManager,
  taskObjectType: string,
  tenantId: string,
  itemId: string,
  deps: ItemDependentsDeps,
): Promise<void> {
  const tasks: Array<{ id: string; item_number: number; title: string }> = await manager.query(
    `SELECT id, item_number, title FROM tasks WHERE tenant_id = $1 AND related_object_type = $2 AND related_object_id = $3`,
    [tenantId, taskObjectType, itemId],
  );
  if (tasks.length === 0) return;
  const taskIds = tasks.map((t) => t.id);

  const months: Array<{ user_id: string; year_month: string }> = await manager.query(
    `SELECT DISTINCT user_id, to_char(date_trunc('month', logged_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS year_month
     FROM task_time_entries
     WHERE tenant_id = $1 AND task_id = ANY($2::uuid[]) AND user_id IS NOT NULL`,
    [tenantId, taskIds],
  );

  const requests: Array<{ id: string; origin_task_id: string }> = await manager.query(
    `SELECT id, origin_task_id FROM portfolio_requests WHERE tenant_id = $1 AND origin_task_id = ANY($2::uuid[])`,
    [tenantId, taskIds],
  );
  if (requests.length > 0) {
    // The ends of support a task dealt with stay with the request that came out of it.
    const source = deps.auditSource ? { source: deps.auditSource.source, sourceRef: deps.auditSource.sourceRef ?? null } : {};
    for (const deadline of await handDeadlinesToRequests(manager, tenantId, taskIds)) {
      await deps.audit.log({
        table: 'end_of_support_actions',
        recordId: deadline.item_id,
        action: 'create',
        before: null,
        after: deadlineAuditValue('request', deadline.request_id, deadline),
        userId: deps.userId,
        parent: { table: 'portfolio_requests', id: deadline.request_id },
        ...source,
      }, { manager });
    }
    await manager.query(
      `UPDATE portfolio_requests SET origin_task_id = NULL WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, requests.map((r) => r.id)],
    );
    // `tasks.item_number` and `tasks.title` are NOT NULL; every request comes from `taskIds`.
    const taskLabels = new Map(tasks.map((t) => [t.id, `T-${t.item_number}: ${t.title}`]));
    const labelOf = (request: { origin_task_id: string }) => taskLabels.get(request.origin_task_id)!;
    // Keyed by the column, like the other request changes, so the history labels it.
    await manager.query(
      `INSERT INTO portfolio_activities (tenant_id, request_id, author_id, type, changed_fields)
       SELECT $1::uuid, r.request_id, $2::uuid, 'change', jsonb_build_object('origin_task_id', jsonb_build_array(r.label, NULL))
         FROM unnest($3::uuid[], $4::text[]) AS r(request_id, label)`,
      [tenantId, deps.userId, requests.map((r) => r.id), requests.map(labelOf)],
    );
    for (const request of requests) {
      // The task row goes with this delete: the period review reads its label (`origin_task`);
      // the id stays under a technical key the review skips.
      await deps.audit.log(
        {
          table: 'portfolio_requests',
          recordId: request.id,
          action: 'update',
          before: { origin_task: labelOf(request), __origin_task_id: request.origin_task_id },
          after: { origin_task: null, __origin_task_id: null },
          userId: deps.userId,
          ...source,
        },
        { manager },
      );
    }
  }

  await deleteTaskActivities(manager, tenantId, taskIds);
  await manager.query(`DELETE FROM tasks WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, taskIds]);

  for (const { user_id, year_month } of months) {
    await deps.timeAggregates!.recalculateUserMonth(user_id, new Date(`${year_month}T00:00:00Z`), manager);
  }
}

// The attachment paths no attachment row of the tenant references any more (all rows, those a
// limited person cannot read included).
export { unreferencedPaths };

/**
 * Best effort, once the rows are gone: a storage failure is logged, never
 * thrown; the weekly ghost sweep catches what is left.
 */
export async function deleteBlobs(storage: StorageService | null | undefined, paths: string[], logger: Logger): Promise<void> {
  if (!storage) return;
  for (const path of paths) {
    try {
      await storage.deleteObject(path);
    } catch (err: any) {
      logger.warn(`Failed to delete storage object "${path}": ${err?.message || 'Unknown error'}`);
    }
  }
}

/** The request's tenant; every statement of an item delete filters on it. */
export async function currentTenantId(manager: EntityManager): Promise<string> {
  const [row] = await manager.query(`SELECT current_setting('app.current_tenant', true) AS tenant_id`);
  const tenantId = row?.tenant_id as string | null | undefined;
  if (!tenantId) throw new Error('No current tenant for the item delete');
  return tenantId;
}

/**
 * Runs one item of a bulk delete under its own savepoint, so a failing item is
 * undone alone and the request transaction stays usable for the others.
 */
export async function underItemSavepoint<T>(manager: EntityManager, _index: number, fn: () => Promise<T>): Promise<T> {
  return withSavepoint(manager, fn);
}

/** The reason a bulk delete reports for a failed item: an HTTP error's own message, otherwise a plain one. */
export function bulkDeleteFailureReason(error: unknown, logger: Logger, itemId: string): string {
  if (error instanceof HttpException) return error.message;
  logger.error(`Delete of item ${itemId} failed: ${(error as Error)?.message || 'Unknown error'}`);
  return 'This line could not be deleted';
}
