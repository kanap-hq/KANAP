import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { deriveStatusFromDisabledAt, resolveEndOfValidityAlias, resolveLifecycleState, StatusState } from '../common/status';
import { splitEditBase } from '../common/edit-conflicts';
import { lockBudgetLine } from './budget-locks';
import { assertScopeNatures, natureAnd, type BudgetNature } from './budget-nature';
import { findBudgetLine } from './budget-line-presentation';
import { ItemAnalyticsValue, loadItemAnalyticsValues, writeItemAnalyticsValues } from './item-analytics.util';
import { assertNoItemEditConflicts } from './item-edit-conflicts';
import { ItemWriteFields, ItemWriteScope, resolveItemWrite } from './item-write.util';
import type { LinkedFillOptions } from './item-linked-fill';
import { SpendItem } from './spend-item.entity';
import { assertDataAccessWritten } from '../data-access/line-write-checks';

/**
 * The update of one OPEX or CAPEX line, under its row lock (plan
 * planning/perf-scale, lot 3B, Annexe A #2, #12): the API PATCH, the AI
 * through the services, both item CSV imports.
 *
 * It used to read the line, merge the body into it and `save()` it: TypeORM
 * reloads the row and writes back every column that differs from that
 * reload, so a column another request committed in between went back to the
 * value read first, and a company changed in between escaped the chart of
 * accounts check. Now:
 * 1. the line is locked FOR NO KEY UPDATE (a concurrent update of the line
 *    waits; inserts that only check its key do not), then read again;
 * 2. `resolveItemWrite` checks the body against that locked row (chart of
 *    accounts, cost center), and the end of validity and status are derived
 *    from it;
 * 2b. when the body carries a `base` (the values the user's edit started
 *    from, lot 3C), each field it changes is compared with the locked row:
 *    a field someone else changed meanwhile refuses the whole request with
 *    409 `edit_conflict`, before anything is written
 *    (`item-edit-conflicts.ts`, contract in `common/edit-conflicts.ts`);
 * 3. one UPDATE sets only the columns the body supplied, plus the derived
 *    status and end of validity when they change; every other column stays as
 *    stored, whoever wrote it last. The database dates the line when one of
 *    its columns changes (`common/updated-at-trigger.ts`);
 * 4. the analytics values (a change of them alone dates the line through the
 *    caller's audit row, `audit/record-dating.ts`), then the line is read again
 *    for the answer and the audit row.
 * The caller writes the audit row (before: the locked row) and the side
 * effects (contact sync, notifications).
 */

/** The table and nature of each scope's lines (`budget-nature.ts`): one table since lot Z1. */
const LINES: Record<ItemWriteScope, { table: string; nature?: BudgetNature }> = {
  opex: { table: 'spend_items', nature: 'opex' },
  capex: { table: 'spend_items', nature: 'capex' },
};
assertScopeNatures('item-locked-update', LINES, (t) => t.table);

type ItemRow = SpendItem;

export type LockedItemUpdate<T extends ItemRow> = {
  /** The line as read under the lock, before the update. */
  before: T;
  after: T;
  analyticsBefore: ItemAnalyticsValue[];
  analyticsAfter: ItemAnalyticsValue[];
  /** The status the stored end of validity gave before the update (the stored status lags until the hourly sync). */
  statusBefore: StatusState;
};

/** Null when the line is gone (or never was in this tenant, or has another nature than the scope's). */
export async function updateItemUnderLock(
  manager: EntityManager,
  scope: ItemWriteScope,
  tenantId: string,
  itemId: string,
  body: unknown,
  now: Date = new Date(),
  /** How the body names its fields (`item-write.util.ts`): the budget file names the columns. */
  fields: ItemWriteFields = 'api',
  /** How the write fills the line's linked fields (`item-linked-fill.ts`). */
  linked: LinkedFillOptions = {},
): Promise<LockedItemUpdate<ItemRow> | null> {
  if (!(await lockBudgetLine(manager, scope, tenantId, itemId))) return null;
  const nature = LINES[scope].nature!;
  // A CAPEX line with its hidden columns (legacy number, CAPEX enums): what its API and audit rows show.
  const read = () => findBudgetLine(manager, nature, tenantId, itemId, fields === 'columns');
  const before = await read();
  if (!before) return null;
  const analyticsBefore = (await loadItemAnalyticsValues(manager, scope, tenantId, [itemId])).get(itemId) ?? [];

  // `base` (lot 3C) is not a column: compared below, never written.
  const { changes, base } = splitEditBase(body);
  // Writable columns only, every id resolved in this tenant, checked against the locked row; see `item-write.util.ts`.
  const { values, lifecycle: input, analytics } = await resolveItemWrite(manager, scope, changes, before, fields, {
    ...linked,
    // The line's values just read: the linked fields need no second read.
    stored: Object.fromEntries(analyticsBefore.map((value) => [value.axis_id, value.category_id])),
  });
  let disabledAt: ReturnType<typeof resolveEndOfValidityAlias>;
  try {
    // `disabled_at`, or the deprecated `effective_end` when no end of validity is given (bare date at 12:00 UTC).
    disabledAt = resolveEndOfValidityAlias(input.disabled_at, input.effective_end);
  } catch (err) {
    throw new BadRequestException((err as Error).message);
  }
  const lifecycle = resolveLifecycleState({
    currentDisabledAt: before.disabled_at,
    nextStatus: input.status,
    nextDisabledAt: disabledAt,
    nowFactory: () => now,
  });
  // Nothing written yet: a conflict refuses the request whole (409 `edit_conflict`).
  await assertNoItemEditConflicts(manager, scope, tenantId, itemId, base, changes, {
    before, analyticsBefore, values, disabledAt: lifecycle.disabled_at, analytics,
  }, fields);

  const set: Record<string, unknown> = { ...values };
  // The end of validity and the status only when they change: a date read back (to the
  // millisecond) and written again would lose the microseconds a SQL now() stored.
  const time = (value: Date | string | null | undefined) => (value == null ? null : new Date(value).getTime());
  if (time(lifecycle.disabled_at) !== time(before.disabled_at)) set.disabled_at = lifecycle.disabled_at;
  if (lifecycle.status !== before.status) set.status = lifecycle.status;
  // A body with no column still writes the row (its tenant to itself): the policies of a limited
  // person refuse it like any other write, and the trigger leaves the date as it was.
  if (Object.keys(set).length === 0) set.tenant_id = () => 'tenant_id';
  const updated = await manager
    .createQueryBuilder()
    .update(SpendItem)
    .set(set as any)
    .where(`tenant_id = :tenantId AND id = :itemId${natureAnd(null, nature)}`, { tenantId, itemId })
    .execute();
  // The line is locked: a limited person's UPDATE that touched nothing was hidden by a policy.
  await assertDataAccessWritten(manager, updated.affected);
  await writeItemAnalyticsValues(manager, scope, tenantId, itemId, analytics);

  const analyticsAfter = analytics.length > 0
    ? (await loadItemAnalyticsValues(manager, scope, tenantId, [itemId])).get(itemId) ?? []
    : analyticsBefore;
  // A change of analytics values alone is an edit too: the caller's audit row carries them
  // (`analytics_values`), and that history entry dates the line (audit/record-dating.ts).

  const after = (await read()) ?? before;
  return { before, after, analyticsBefore, analyticsAfter, statusBefore: deriveStatusFromDisabledAt(before.disabled_at, now) };
}
