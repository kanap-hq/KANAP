import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { assertDateOrder, TASK_DATES } from '../common/date-order';
import { Task } from './task.entity';
import { assertTaskWritten } from './task-data-access';

/**
 * Columns a task write never sets: its identity, its tenant, its number, its creation time, and its
 * modification date, which the database keeps (`common/updated-at-trigger.ts`), even when the body
 * of a request names it.
 */
const FIXED_COLUMNS: ReadonlySet<string> = new Set(['id', 'tenant_id', 'item_number', 'created_at', 'updated_at']);

/**
 * Writes the given columns of one task, and those only, then reads the task again. Never the whole
 * entity read before: TypeORM's `save()` reads the row again and writes back every column that
 * differs from the entity, so a column another request changed since the first read would go back
 * to the value read first: the task's relation above all, which a move to another object writes. A
 * key that is not a column of the task, or is undefined, is left out. A due date put before the start
 * date is refused (`common/date-order.ts`): `task` is the task as read, with both dates.
 */
export async function writeTaskColumns(
  repo: Repository<Task>,
  task: { id: string; tenant_id: string },
  changes: Record<string, unknown>,
): Promise<Task> {
  const columns = new Set(repo.metadata.columns.map((column) => column.propertyName));
  const set: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || FIXED_COLUMNS.has(key) || !columns.has(key)) continue;
    set[key] = value;
  }
  if (Object.keys(set).length > 0) {
    assertDateOrder(TASK_DATES, { ...task, ...set }, task);
    const result = await repo.update({ id: task.id, tenant_id: task.tenant_id } as any, set as any);
    // A limited person's write the policies hid (task read through its object or as an observer).
    await assertTaskWritten(repo.manager, result?.affected);
  }
  const saved = await repo.findOne({ where: { id: task.id, tenant_id: task.tenant_id } as any });
  if (!saved) throw new NotFoundException('Task not found');
  return saved;
}
