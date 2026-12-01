import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditService } from '../audit/audit.service';
import type { BudgetColumn } from './amounts-write.util';
import {
  assertClearNotFrozen,
  assertColumnCopyNotFrozen,
  BudgetOperationDeps,
  CALENDAR_CHANGES_MESSAGE,
  clearBudgetColumn,
  clearColumnParams,
  ColumnClearLine,
  ColumnCopyLine,
  ColumnCopyRun,
  columnCopyChangesCalendars,
  columnCopyParams,
  currentTenantId,
  loadItems,
  loadItemsValidIn,
  loadVersions,
  operationYear,
  planColumnCopyRun,
  previewColumnClear,
  writeColumnCopyRun,
} from './budget-column-operations';
import { AllocationCopyLine, AllocationCopyRun, AllocationOperationDeps, allocationCopyParams, runAllocationCopy } from './budget-allocation-operations';
import { formatAllocationMethodLabel } from './allocation-utils';
import { lockBudgetLines, lockBudgetLinesOfBothNatures, lockTenantBudgetOperations } from './budget-locks';
import { BUDGET_NATURES, budgetLineReference, type BudgetNature } from './budget-nature';
import { BulkToCheck, countToCheckWithin } from '../common/bulk-edit/bulk-edit';

/**
 * "Copy budget columns" and "Reset a column" of Budget administration, on the lines
 * of one nature or of both (plan planning/budget-tab-redesign, lot OPS).
 *
 * The copy has two parts, either or both: the amounts (one column of a year to
 * a column of a year, with a percentage: `budget-column-operations.ts`) and the
 * allocations (the method of each line and the rows of the manual methods, to
 * another year: `budget-allocation-operations.ts`). One `overwrite` covers both
 * parts. The functions of each part run as they do for the routes of each
 * nature, once per nature, inside the request transaction and under one tenant
 * lock: a real copy first locks the lines in play, of every nature, in id order
 * in one statement (`budget-locks.ts`), and hands that set to each part, which
 * reads its lines again under it and locks no line of its own (a line that
 * entered the scope meanwhile refuses the copy with a 409 `retry`). It decides
 * the amounts of every nature, then writes them, then copies the allocations.
 * All or nothing: an error on any line or nature fails the request, and the
 * request transaction rolls everything back.
 *
 * The routes of each nature (`/spend-items/budget-operations/*`,
 * `/capex-items/budget-operations/*`) stay as they are for the API and the AI.
 */

/** The lines an operation runs on: all budget lines, or those of one nature. */
export type BudgetOperationScope = 'all' | BudgetNature;

export type CopyBudgetOperation = {
  scope: BudgetOperationScope;
  sourceYear: number;
  destinationYear: number;
  /** The amounts part: a column of the source year to a column of the destination year. */
  amounts?: {
    sourceColumn: BudgetColumn;
    destinationColumn: BudgetColumn;
    percentageIncrease?: number | string;
    /** A real copy whose lines change calendar (`fallback`) or cannot be recomputed (`missing`) needs this, after the preview. */
    acceptCalendarChanges?: boolean;
  } | null;
  /** The allocations part, to another year only. */
  allocations?: boolean;
  /** Replace the amounts of a destination column that holds some, and a manual allocation already in the destination year. */
  overwrite?: boolean;
  dryRun?: boolean;
};

export type CopyBudgetDeps = BudgetOperationDeps & Pick<AllocationOperationDeps, 'calculator'> & {
  /** The lines written the list's "To check" column shows (the count of a change in bulk): the copy's answer says how many. */
  toCheck?: (ids: string[]) => Promise<BulkToCheck>;
};

/** One line of a copy: its reference and nature, and what each part decided (a dry run) or did. */
export type CopyBudgetLine = {
  itemId: string;
  /** The line's own number: its BL-n reference. */
  itemNumber: number;
  reference: string | null;
  nature: BudgetNature;
  itemName: string;
  amounts?: Omit<ColumnCopyLine, 'itemId' | 'itemName' | 'itemNumber'>;
  allocations?: Omit<AllocationCopyLine, 'itemId' | 'itemName' | 'itemNumber'>;
};

type PartSummary = { totalItems: number; processed: number; skipped: number; errors: number };

/** The natures a scope names, in display order: `all` names both explicitly (`budget-nature.ts`). */
export function operationNatures(scope: unknown): BudgetNature[] {
  if (scope === 'all') return [...BUDGET_NATURES];
  if (scope === 'opex' || scope === 'capex') return [scope];
  throw new BadRequestException('scope must be one of all, opex, capex.');
}

/**
 * Locks the lines an operation writes, of every nature in play, in id order and
 * in one statement, before any of them is decided; returns the ids held. The
 * operations of each nature then read their lines again under these locks and
 * work on the held lines only (`heldLines`): no line is locked after a version.
 */
async function lockLinesOfNatures(
  manager: EntityManager,
  tenantId: string,
  natures: readonly BudgetNature[],
  idsOf: (nature: BudgetNature) => Promise<string[]>,
): Promise<Set<string>> {
  const ids: string[] = [];
  for (const nature of natures) ids.push(...(await idsOf(nature)));
  return natures.length > 1
    ? lockBudgetLinesOfBothNatures(manager, tenantId, ids)
    : lockBudgetLines(manager, natures[0], tenantId, ids);
}

/**
 * The allocations part of a line whose destination version the amounts part created during the
 * copy: the destination as it was before the copy (no version), as the preview showed it. The
 * allocation copy read the version just created (the default method, no row).
 */
function destinationBeforeCopy(part: Omit<AllocationCopyLine, 'itemId' | 'itemName' | 'itemNumber'>) {
  const none = { method: null, label: formatAllocationMethodLabel(null) };
  return {
    ...part,
    destinationMethod: none.method,
    destinationMethodLabel: none.label,
    destinationAllocationsCount: 0,
    // A line the allocations skip keeps what the destination had: nothing.
    ...(part.action === 'copy' ? {} : { resultMethod: none.method, resultMethodLabel: none.label }),
  };
}

/**
 * The audit of a copy run: the rows each part writes, as for the routes of
 * each nature, and the copy rows of the line and of its allocation (`operation`
 * `budget_column_copy`, `allocation_copy`) also say which copy wrote them: its
 * scope, the nature and the parts it ran.
 */
function copyAudit(audit: Pick<AuditService, 'log'>, context: { scope: BudgetOperationScope; nature: BudgetNature; parts: string[] }): Pick<AuditService, 'log'> {
  return {
    log: (entry, opts) => {
      const operation = (entry?.after as Record<string, unknown> | null | undefined)?.operation;
      if (operation !== 'budget_column_copy' && operation !== 'allocation_copy') return audit.log(entry, opts);
      return audit.log({ ...entry, after: { ...(entry.after as Record<string, unknown>), budgetCopy: context } }, opts);
    },
  };
}

/**
 * Copy the budget of the lines of `scope` from one year to another: the
 * amounts of a column (`copyBudgetColumn`), the allocations (`copyAllocations`),
 * or both. A dry run decides and writes nothing; it takes no lock.
 *
 * Refused (400): no part asked, the allocations asked within one year (they
 * belong to a year: every column of a year shares them), a percentage of
 * -100 or less, a column copied onto itself. The amounts check the freeze of
 * the destination column of every nature first (403 naming the nature); the
 * allocations have no freeze, as for the routes of each nature.
 */
export async function copyBudget(deps: CopyBudgetDeps, operation: CopyBudgetOperation, userId: string | null) {
  const mg = deps.manager;
  const scope = operation?.scope as BudgetOperationScope;
  const natures = operationNatures(scope);
  const sourceYear = operationYear(operation?.sourceYear, 'sourceYear');
  const destinationYear = operationYear(operation?.destinationYear, 'destinationYear');
  // `amounts`: an object, or left out (`null` and `false` too) for no amounts part.
  const rawAmounts = operation?.amounts as unknown;
  const wantsAmounts = rawAmounts != null && rawAmounts !== false;
  if (wantsAmounts && (typeof rawAmounts !== 'object' || Array.isArray(rawAmounts))) {
    throw new BadRequestException('amounts must give the source and destination columns.');
  }
  const amountsBody = rawAmounts as NonNullable<CopyBudgetOperation['amounts']>;
  const wantsAllocations = operation?.allocations === true;
  if (!wantsAmounts && !wantsAllocations) {
    throw new BadRequestException('Choose what to copy: the amounts, the allocations or both.');
  }
  if (wantsAllocations && sourceYear === destinationYear) {
    throw new BadRequestException('Allocations belong to a year: copy them to another year, or copy the amounts only.');
  }
  const overwrite = Boolean(operation?.overwrite);
  const dryRun = Boolean(operation?.dryRun);
  const amounts = wantsAmounts
    ? columnCopyParams({
      sourceYear,
      destinationYear,
      sourceColumn: amountsBody.sourceColumn,
      destinationColumn: amountsBody.destinationColumn,
      percentageIncrease: amountsBody.percentageIncrease ?? 0,
      overwrite,
      dryRun,
      acceptCalendarChanges: amountsBody.acceptCalendarChanges,
    })
    : null;
  const allocations = wantsAllocations ? allocationCopyParams({ sourceYear, destinationYear, overwrite, dryRun }) : null;
  const parts = [...(amounts ? ['amounts'] : []), ...(allocations ? ['allocations'] : [])];

  // Every nature's freeze first: a frozen destination column of either refuses the whole copy.
  if (amounts) for (const nature of natures) await assertColumnCopyNotFrozen(deps, nature, amounts);

  const tenantId = await currentTenantId(mg);
  let heldLines: Set<string> | undefined;
  if (!dryRun) {
    // One bulk budget operation at a time per tenant: a second one gets a 409 (`budget-locks.ts`).
    await lockTenantBudgetOperations(mg, tenantId);
    // The lines both parts write: valid in the destination year, with a source version.
    heldLines = await lockLinesOfNatures(mg, tenantId, natures, async (nature) => {
      const items = await loadItemsValidIn(mg, nature, tenantId, destinationYear);
      const sources = await loadVersions(mg, nature, tenantId, items.map((i) => i.id), [sourceYear]);
      return items.filter((i) => sources.has(`${i.id}:${sourceYear}`)).map((i) => i.id);
    });
  }
  const depsOf = (nature: BudgetNature) => ({ ...deps, audit: copyAudit(deps.audit, { scope, nature, parts }) });

  // The amounts: every nature decided before any is written, so a refusal writes nothing.
  const columnRuns: Array<{ nature: BudgetNature; run: ColumnCopyRun }> = [];
  const amountsSummary: PartSummary = { totalItems: 0, processed: 0, skipped: 0, errors: 0 };
  // The lines whose destination version the amounts created: the allocations answer their destination as before.
  const createdVersions = new Set<string>();
  if (amounts) {
    for (const nature of natures) columnRuns.push({ nature, run: await planColumnCopyRun(depsOf(nature), nature, amounts, tenantId, { heldLines }) });
    if (!dryRun && !amounts.acceptCalendarChanges && columnRuns.some(({ run }) => columnCopyChangesCalendars(run))) {
      throw new BadRequestException(CALENDAR_CHANGES_MESSAGE(destinationYear));
    }
    for (const { nature, run } of columnRuns) {
      amountsSummary.totalItems += run.totalItems;
      amountsSummary.skipped += run.skipped;
      if (dryRun) {
        amountsSummary.processed += run.plans.length;
        continue;
      }
      const written = await writeColumnCopyRun(depsOf(nature), run, userId);
      amountsSummary.processed += written.processed;
      amountsSummary.skipped += written.skipped;
      for (const itemId of written.createdVersions) createdVersions.add(itemId);
    }
  }

  // The lines whose amounts it wrote that are to check (a column copied as amounts on an account that
  // expects quantity and price), counted as a change in bulk counts them; never fails the copy.
  const written = dryRun ? [] : columnRuns.flatMap(({ run }) => run.lines.filter((line) => !line.skipped).map((line) => line.itemId));
  const toCheck = deps.toCheck && written.length > 0 ? await countToCheckWithin(mg, 'a copy of budget columns', written, deps.toCheck) : undefined;

  // The allocations, once the amounts are written (a version the amounts created takes the source's method here).
  const allocationRuns: Array<{ nature: BudgetNature; run: AllocationCopyRun }> = [];
  const allocationsSummary: PartSummary = { totalItems: 0, processed: 0, skipped: 0, errors: 0 };
  if (allocations) {
    for (const nature of natures) {
      const run = await runAllocationCopy(depsOf(nature), nature, allocations, tenantId, userId, { heldLines });
      allocationRuns.push({ nature, run });
      allocationsSummary.totalItems += run.totalItems;
      allocationsSummary.processed += run.processed;
      allocationsSummary.skipped += run.skipped;
      allocationsSummary.errors += run.errors;
    }
  }

  // One entry per line, the parts side by side: the amounts' order, then the lines only the allocations list.
  const byLine = new Map<string, CopyBudgetLine>();
  const entry = (nature: BudgetNature, line: { itemId: string; itemName: string; itemNumber: number }) => {
    let found = byLine.get(line.itemId);
    if (!found) {
      found = { itemId: line.itemId, itemNumber: line.itemNumber, reference: budgetLineReference(line.itemNumber), nature, itemName: line.itemName };
      byLine.set(line.itemId, found);
    }
    return found;
  };
  for (const { nature, run } of columnRuns) {
    for (const { itemId, itemName, itemNumber, ...part } of run.lines) entry(nature, { itemId, itemName, itemNumber }).amounts = part;
  }
  for (const { nature, run } of allocationRuns) {
    for (const { itemId, itemName, itemNumber, ...part } of run.lines) {
      // A real copy answers what its preview answered.
      entry(nature, { itemId, itemName, itemNumber }).allocations = createdVersions.has(itemId) ? destinationBeforeCopy(part) : part;
    }
  }

  return {
    success: allocationsSummary.errors === 0,
    dryRun,
    scope,
    summary: {
      lines: byLine.size,
      ...(amounts ? { amounts: amountsSummary } : {}),
      ...(toCheck ? { toCheck } : {}),
      ...(allocations ? { allocations: allocationsSummary } : {}),
    },
    results: Array.from(byLine.values()),
  };
}

/**
 * Reset one column of a year on the lines of `scope` (`clearBudgetColumn`, once
 * per nature, under one tenant lock): the freeze of every nature is checked
 * first, then the lines of every nature in play are locked in id order and
 * handed to each nature (`heldLines`). The summary adds the natures up.
 *
 * `dryRun`: the preview, a read. Each line the clear reads, with its nature, says whether the clear
 * removes amounts from it (`columnHasAmounts`); the summary counts as the clear will. No freeze check
 * (the screen reads the freeze), no lock, no write, no audit entry.
 */
export async function clearBudgetColumns(
  deps: BudgetOperationDeps,
  operation: { scope: BudgetOperationScope; year: number; column: BudgetColumn; dryRun?: boolean },
  userId: string | null,
) {
  const mg = deps.manager;
  const scope = operation?.scope as BudgetOperationScope;
  const natures = operationNatures(scope);
  const params = clearColumnParams(operation);
  // The preview or the clear, and nothing else: a flag read wrong would clear a column.
  const dryRun: unknown = operation?.dryRun;
  if (dryRun !== undefined && typeof dryRun !== 'boolean') {
    throw new BadRequestException({ code: 'INVALID_DRY_RUN', message: 'dryRun must be true or false.' });
  }
  if (dryRun) {
    const results: Array<ColumnClearLine & { nature: BudgetNature }> = [];
    let totalItems = 0;
    for (const nature of natures) {
      const preview = await previewColumnClear(deps, nature, params);
      totalItems += preview.totalItems;
      results.push(...preview.lines.map((line) => ({ ...line, nature })));
    }
    const cleared = results.filter((line) => line.columnHasAmounts).length;
    return { success: true, dryRun: true, scope, summary: { totalItems, cleared, skipped: totalItems - cleared, errors: 0 }, results };
  }
  for (const nature of natures) await assertClearNotFrozen(deps, nature, params);

  const tenantId = await currentTenantId(mg);
  // One bulk budget operation at a time per tenant: a second one gets a 409 (`budget-locks.ts`).
  await lockTenantBudgetOperations(mg, tenantId);
  // The lines the clear writes: every line, ended or not, with a version of the year.
  const heldLines = await lockLinesOfNatures(mg, tenantId, natures, async (nature) => {
    const items = await loadItems(mg, nature, tenantId);
    const versions = await loadVersions(mg, nature, tenantId, items.map((i) => i.id), [params.year]);
    return items.filter((i) => versions.has(`${i.id}:${params.year}`)).map((i) => i.id);
  });

  const summary = { totalItems: 0, cleared: 0, skipped: 0, errors: 0 };
  for (const nature of natures) {
    const done = await clearBudgetColumn(deps, nature, params, userId, { heldLines });
    summary.totalItems += done.summary.totalItems;
    summary.cleared += done.summary.cleared;
    summary.skipped += done.summary.skipped;
    summary.errors += done.summary.errors;
  }
  return { success: true, scope, summary };
}
