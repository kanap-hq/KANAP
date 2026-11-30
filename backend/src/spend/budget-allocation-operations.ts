import { BadRequestException } from '@nestjs/common';
import { DeepPartial, EntityManager, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AmountScope } from './amounts-write.util';
import { currentTenantId, loadItemsValidIn, loadVersions } from './budget-column-operations';
import { SpendAllocation } from './spend-allocation.entity';
import { SpendVersion } from './spend-version.entity';
import { ensureBudgetVersion } from './budget-version-ensure';
import { assertLinesHeld, lockBudgetLines, lockBudgetVersions, lockTenantBudgetOperations } from './budget-locks';
import { auditTableOf } from './budget-nature';
import { presentChild } from './budget-line-presentation';

/**
 * Copy allocations from one year to another, for OPEX and CAPEX alike.
 *
 * Runs inside the request transaction and is all or nothing: an error on any
 * item fails the request. Only a dry run lists an item whose allocation rules
 * refuse it. Manual methods copy their non-system rows; automatic methods only
 * take the source method, their shares are recomputed from the metrics. The
 * allocation driver is not copied.
 */

// Table and entity names come only from here: never from the caller.
const SCOPES = {
  opex: {
    itemFk: 'spend_item_id',
    versions: 'spend_versions', allocations: 'spend_allocations',
    versionEntity: SpendVersion, allocationEntity: SpendAllocation,
  },
  // The same tables since lot Z1: the lines and versions are read for the scope's nature.
  capex: {
    itemFk: 'spend_item_id',
    versions: 'spend_versions', allocations: 'spend_allocations',
    versionEntity: SpendVersion, allocationEntity: SpendAllocation,
  },
} as const;

const MANUAL_METHODS = new Set(['manual_company', 'manual_department', 'manual_pct']);

type AllocationVersion = SpendVersion;
type AllocationRow = SpendAllocation;

export type AllocationOperationDeps = {
  manager: EntityManager;
  audit: Pick<AuditService, 'log'>;
  /** The scope's allocation calculator: throws a BadRequestException when a version's rules refuse it. */
  calculator: {
    computeForVersions(versions: any[], opts: { manager: EntityManager; tenantId: string }): Promise<Map<string, { shares: unknown[] }>>;
  };
};

export type CopyAllocationsOperation = {
  sourceYear: number;
  destinationYear: number;
  overwrite?: boolean;
  dryRun?: boolean;
};

/** An allocation copy's parameters, checked (`allocationCopyParams`). */
export type AllocationCopyParams = { sourceYear: number; destinationYear: number; overwrite: boolean; dryRun: boolean };

export type AllocationAction = 'copy' | 'skip_missing_source_version' | 'skip_no_source_allocations' | 'skip_destination_has_data' | 'error';

/** One line's allocation copy, the contract of the routes of each nature. */
export type AllocationPreview = {
  itemId: string;
  itemName: string;
  sourceMethod: string | null;
  sourceMethodLabel: string;
  destinationMethod: string | null;
  destinationMethodLabel: string;
  resultMethod: string | null;
  resultMethodLabel: string;
  sourceAllocationsCount: number;
  destinationAllocationsCount: number;
  action: AllocationAction;
  message?: string;
};

/** One line's allocation copy with the line's own number (its BL-n reference): decided (a dry run) or done. */
export type AllocationCopyLine = AllocationPreview & { itemNumber: number };

function emptyPreview(item: { id: string; name: string; item_number: number }, action: AllocationAction, message?: string): AllocationCopyLine {
  return {
    itemId: item.id,
    itemName: item.name,
    itemNumber: Number(item.item_number),
    sourceMethod: null,
    sourceMethodLabel: '',
    destinationMethod: null,
    destinationMethodLabel: '',
    resultMethod: null,
    resultMethodLabel: '',
    sourceAllocationsCount: 0,
    destinationAllocationsCount: 0,
    action,
    ...(message ? { message } : {}),
  };
}

const methodOf = (version: AllocationVersion) => (version.allocation_method as string | undefined) ?? 'default';

/**
 * Shares per source version, computed in one pass. When the rules refuse one
 * version, each version is computed on its own so the refusal lands on its
 * item only (a dry run lists it; a real copy fails with it).
 */
async function sourceShares(
  deps: AllocationOperationDeps,
  tenantId: string,
  versions: AllocationVersion[],
): Promise<Map<string, number | BadRequestException>> {
  const counts = new Map<string, number | BadRequestException>();
  if (versions.length === 0) return counts;
  try {
    const computed = await deps.calculator.computeForVersions(versions, { manager: deps.manager, tenantId });
    for (const version of versions) counts.set(version.id, computed.get(version.id)?.shares.length ?? 0);
    return counts;
  } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
  }
  for (const version of versions) {
    try {
      const computed = await deps.calculator.computeForVersions([version], { manager: deps.manager, tenantId });
      counts.set(version.id, computed.get(version.id)?.shares.length ?? 0);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      counts.set(version.id, error);
    }
  }
  return counts;
}

/** Checks an allocation copy's body: two years, which must differ. */
export function allocationCopyParams(operation: CopyAllocationsOperation): AllocationCopyParams {
  const sourceYear = Number(operation?.sourceYear);
  const destinationYear = Number(operation?.destinationYear);
  if (!Number.isInteger(sourceYear) || !Number.isInteger(destinationYear)) {
    throw new BadRequestException('sourceYear and destinationYear are required integer values');
  }
  if (sourceYear === destinationYear) {
    throw new BadRequestException('Source year and destination year must be different');
  }
  return { sourceYear, destinationYear, overwrite: Boolean(operation?.overwrite), dryRun: Boolean(operation?.dryRun) };
}

/** One nature's allocation copy, decided (a dry run) or done (`runAllocationCopy`). */
export type AllocationCopyRun = {
  /** The lines valid in the destination year. */
  totalItems: number;
  /** Every line valid in the destination year, in the order read (a real copy leaves out a line deleted meanwhile). */
  lines: AllocationCopyLine[];
  processed: number;
  skipped: number;
  errors: number;
};

/** The audit row an allocation copy writes on the destination version's method, when it changes. */
export function allocationMethodCopyAuditValues(copy: { sourceYear: number; destinationYear: number }, before: string | null, after: string) {
  return {
    before: { allocation_method: before },
    after: { allocation_method: after, operation: 'allocation_copy', sourceYear: copy.sourceYear, destinationYear: copy.destinationYear },
  };
}

/** The audit row an allocation copy writes on the destination version's allocations: their count before and after. */
export function allocationCopyAuditValues(copy: { sourceYear: number; destinationYear: number; overwrite: boolean }, before: number, after: number) {
  return {
    before: { count: before },
    after: { count: after, operation: 'allocation_copy', sourceYear: copy.sourceYear, destinationYear: copy.destinationYear, overwrite: copy.overwrite },
  };
}

/**
 * Copy the allocations of `sourceYear` to `destinationYear` for every item
 * valid in the destination year (see `validityInYear`), reading the newest
 * version of each item and year (the one the budget tab shows). A missing
 * destination version is created with the source's grain, method and notes.
 * The caller holds the tenant's budget operations lock for a real copy.
 *
 * `heldLines`: the caller locked the lines in play already, in id order
 * ("Copy budget columns", `budget-copy.ts`); the reads here come after that lock,
 * and a line with a source version outside that set refuses the copy (409
 * `retry`, `assertLinesHeld`) rather than be locked out of order.
 */
export async function runAllocationCopy(
  deps: AllocationOperationDeps,
  scope: AmountScope,
  params: AllocationCopyParams,
  tenantId: string,
  userId: string | null,
  opts: { heldLines?: ReadonlySet<string> } = {},
): Promise<AllocationCopyRun> {
  const mg = deps.manager;
  const t = SCOPES[scope];
  const { sourceYear, destinationYear, overwrite, dryRun } = params;
  let items = await loadItemsValidIn(mg, scope, tenantId, destinationYear);
  let picked = await loadVersions(mg, scope, tenantId, items.map((i) => i.id), [sourceYear, destinationYear]);
  if (opts.heldLines) {
    // Read under the caller's lock: the lines with a source version are those it holds.
    const held = opts.heldLines;
    assertLinesHeld(items.filter((i) => picked.has(`${i.id}:${sourceYear}`)).map((i) => i.id), held);
    picked = await loadVersions(mg, scope, tenantId, items.filter((i) => held.has(i.id)).map((i) => i.id), [sourceYear, destinationYear]);
    if (!dryRun) await lockBudgetVersions(mg, scope, tenantId, Array.from(picked.values()).filter((v) => v.budget_year === destinationYear).map((v) => v.id));
  } else if (!dryRun) {
    // Lock order: the lines with a source version, in id order, then their destination versions,
    // before anything is decided. Lines, validity and versions are read again under the locks; a
    // line without a source version in the first read stays skipped.
    const locked = await lockBudgetLines(mg, scope, tenantId, items.filter((i) => picked.has(`${i.id}:${sourceYear}`)).map((i) => i.id));
    items = await loadItemsValidIn(mg, scope, tenantId, destinationYear);
    picked = await loadVersions(mg, scope, tenantId, items.filter((i) => locked.has(i.id)).map((i) => i.id), [sourceYear, destinationYear]);
    await lockBudgetVersions(mg, scope, tenantId, Array.from(picked.values()).filter((v) => v.budget_year === destinationYear).map((v) => v.id));
  }
  const versionIds = Array.from(picked.values()).map((v) => v.id);
  const versionRepo = mg.getRepository<AllocationVersion>(t.versionEntity);
  const allocationRepo = mg.getRepository<AllocationRow>(t.allocationEntity);
  const entities = versionIds.length
    ? await versionRepo.find({ where: { tenant_id: tenantId, id: In(versionIds) } as any })
    : [];
  const versionById = new Map(entities.map((v) => [v.id, v]));
  const version = (itemId: string, year: number) => {
    const row = picked.get(`${itemId}:${year}`);
    return row ? versionById.get(row.id) : undefined;
  };
  const allocationRows = versionIds.length
    ? await allocationRepo.find({ where: { tenant_id: tenantId, version_id: In(versionIds) } as any })
    : [];
  const manualRows = new Map<string, AllocationRow[]>();
  for (const row of allocationRows) {
    if (row.is_system_generated) continue;
    manualRows.set(row.version_id, [...(manualRows.get(row.version_id) ?? []), row]);
  }
  const sources = items.map((item) => version(item.id, sourceYear)).filter((v): v is AllocationVersion => !!v);
  const shares = await sourceShares(deps, tenantId, sources);

  const lines: AllocationCopyLine[] = [];
  const recompute: AllocationVersion[] = [];
  let processed = 0;
  let skipped = 0;
  let errors = 0;

  for (const item of items) {
    const sourceVersion = version(item.id, sourceYear);
    if (!sourceVersion) {
      lines.push(emptyPreview(item, 'skip_missing_source_version'));
      skipped++;
      continue;
    }
    const shareCount = shares.get(sourceVersion.id) ?? 0;
    if (shareCount instanceof BadRequestException) {
      if (!dryRun) throw shareCount;
      errors++;
      lines.push(emptyPreview(item, 'error', shareCount.message));
      continue;
    }

    const sourceManual = manualRows.get(sourceVersion.id) ?? [];
    const sourceMethod = methodOf(sourceVersion);
    let destinationVersion = version(item.id, destinationYear);
    const destinationManual = destinationVersion ? manualRows.get(destinationVersion.id) ?? [] : [];
    const destinationMethod = destinationVersion ? methodOf(destinationVersion) : null;
    const isManual = MANUAL_METHODS.has(sourceMethod);

    let action: AllocationAction = 'copy';
    if (isManual && sourceManual.length === 0) action = 'skip_no_source_allocations';
    else if (!overwrite && destinationManual.length > 0) action = 'skip_destination_has_data';
    const resultMethod = action === 'copy' ? sourceMethod : destinationMethod;

    const line: AllocationCopyLine = {
      itemId: item.id,
      itemName: item.name,
      itemNumber: Number(item.item_number),
      sourceMethod,
      // The screen translates the method codes. The label fields stay empty.
      sourceMethodLabel: '',
      destinationMethod,
      destinationMethodLabel: '',
      resultMethod,
      resultMethodLabel: '',
      sourceAllocationsCount: shareCount,
      destinationAllocationsCount: destinationManual.length,
      action,
    };
    lines.push(line);
    if (dryRun) {
      if (action === 'copy') processed++;
      else skipped++;
      continue;
    }
    if (action !== 'copy') {
      skipped++;
      continue;
    }

    if (!destinationVersion) {
      // Get-or-create: a budget tab may create the year at the same moment.
      const ensured = await ensureBudgetVersion(mg, scope, {
        tenantId: item.tenant_id,
        itemId: item.id,
        year: destinationYear,
        versionName: `Y${destinationYear}`,
        inputGrain: sourceVersion.input_grain ?? 'annual',
        asOfDate: `${destinationYear}-01-01`,
        allocationMethod: sourceMethod,
        notes: sourceVersion.notes ?? null,
      });
      if (!ensured) {
        throw new BadRequestException(`Another year of "${item.name}" already has a version named "Y${destinationYear}": rename it, then copy again.`);
      }
      destinationVersion = ensured.version;
      if (ensured.created) {
        await deps.audit.log(
          { table: auditTableOf(scope, t.versions), recordId: destinationVersion.id, action: 'create', before: null, after: presentChild(scope, destinationVersion), userId },
          { manager: mg },
        );
      }
    }

    // Every writer of a version's allocations (this copy, a manual save) locks
    // the line, then the version first: they take turns, and what is read below
    // is what the rows are replaced against. Without it two writers each delete
    // what they saw and insert their own rows, and the version keeps both sets.
    // This line is held since the start; a version created above is this
    // transaction's own row.
    const locked = await lockAllocationVersion(mg, scope, tenantId, destinationVersion.id);
    if (!locked) {
      // The line was deleted meanwhile: it is no longer listed.
      lines.pop();
      skipped++;
      continue;
    }
    const lockedManual = await countManualAllocations(mg, scope, tenantId, destinationVersion.id);
    if (!overwrite && lockedManual > 0) {
      // A manual split was saved meanwhile: kept, as for a destination that had one from the start.
      Object.assign(line, {
        action: 'skip_destination_has_data', resultMethod: locked.allocation_method, resultMethodLabel: '',
        destinationAllocationsCount: lockedManual, message: undefined,
      });
      skipped++;
      continue;
    }
    // The destination already holds the source's manual split (an identical copy): nothing to write.
    const copiedRows = isManual ? sourceManual.map((row) => ({ ...row, is_system_generated: false, rule_id: null, materialized_from: null })) : [];
    const destinationRows = isManual ? await allocationRepo.find({ where: { tenant_id: tenantId, version_id: destinationVersion.id } as any }) : [];
    const sameSplit = isManual && sameAllocationRows(destinationRows, copiedRows);
    // Compared like `methodOf`: a method read as NULL is the default one (no change, no write, no audit row).
    if ((locked.allocation_method ?? 'default') !== sourceMethod) {
      const beforeMethod = locked.allocation_method;
      await versionRepo.update({ id: destinationVersion.id, tenant_id: tenantId } as any, { allocation_method: sourceMethod } as any);
      await deps.audit.log({
        table: auditTableOf(scope, t.versions),
        recordId: destinationVersion.id,
        action: 'update',
        ...allocationMethodCopyAuditValues({ sourceYear, destinationYear }, beforeMethod, sourceMethod),
        userId,
      }, { manager: mg });
    }
    destinationVersion.allocation_method = sourceMethod as AllocationVersion['allocation_method'];

    if (sameSplit) {
      processed++;
      continue;
    }
    // The copy writes rows (a manual split) or removes the destination's own: only then does the line's
    // split change. An automatic method over a destination without a manual split changes no row; a
    // change of method has its own entry, on the version, above.
    const rowsChange = lockedManual > 0 || isManual;
    // A manual split replaces every row of the version, system rows included:
    // a row left by an older automatic method for the same company and
    // department would hit the unique key (version, company, department).
    if (rowsChange) {
      await allocationRepo.delete({ tenant_id: tenantId, version_id: destinationVersion.id } as any);
    }
    if (isManual) {
      const target = destinationVersion;
      await allocationRepo.save(sourceManual.map((row) => allocationRepo.create({
        tenant_id: target.tenant_id,
        version_id: target.id,
        company_id: row.company_id,
        department_id: row.department_id ?? null,
        allocation_pct: Number(row.allocation_pct || 0),
        is_system_generated: false,
        rule_id: null,
        materialized_from: null,
      } as DeepPartial<AllocationRow>)));
    } else {
      recompute.push(destinationVersion);
    }

    if (rowsChange) {
      await deps.audit.log({
        table: auditTableOf(scope, t.allocations),
        recordId: destinationVersion.id,
        action: 'update',
        ...allocationCopyAuditValues({ sourceYear, destinationYear, overwrite }, lockedManual, isManual ? sourceManual.length : 0),
        userId,
      }, { manager: mg });
    }
    processed++;
  }

  // Automatic methods: the destination rules must accept them; a refusal fails the whole copy.
  if (recompute.length > 0) await deps.calculator.computeForVersions(recompute, { manager: mg, tenantId });

  return { totalItems: items.length, lines, processed, skipped, errors };
}

/**
 * Copy the allocations of one nature (`runAllocationCopy`), the contract of
 * the routes of each nature: a dry run lists every line, a real copy none.
 * "Copy budget columns" (`budget-copy.ts`) runs the same copy for one or both
 * natures under one lock.
 */
export async function copyAllocations(
  deps: AllocationOperationDeps,
  scope: AmountScope,
  operation: CopyAllocationsOperation,
  userId: string | null,
) {
  const params = allocationCopyParams(operation);
  const tenantId = await currentTenantId(deps.manager);
  // One bulk budget operation at a time per tenant: a second one gets a 409 (`budget-locks.ts`).
  if (!params.dryRun) await lockTenantBudgetOperations(deps.manager, tenantId);
  const run = await runAllocationCopy(deps, scope, params, tenantId, userId);
  return {
    success: run.errors === 0,
    dryRun: params.dryRun,
    summary: { totalItems: run.totalItems, processed: run.processed, skipped: run.skipped, errors: run.errors },
    results: params.dryRun ? run.lines.map(({ itemNumber: _itemNumber, ...line }) => line as AllocationPreview) : [],
  };
}

type ComparableAllocation = {
  company_id: string;
  department_id: string | null;
  allocation_pct: number | string;
  is_system_generated?: boolean | null;
  rule_id?: string | null;
  materialized_from?: string | null;
};

/** Decimals of `allocation_pct` (numeric(7,4)). */
const PCT_SCALE = 4;

/**
 * A percentage as PostgreSQL stores it in `allocation_pct`, as text: the
 * driver sends a number as `String(value)`, and PostgreSQL rounds those
 * decimal digits half away from zero. `toFixed(4)` rounds the binary double
 * instead and can disagree on a halfway share (0.30665 gives 0.3066 where
 * PostgreSQL stores 0.3067), so a split computed again would not match the
 * one stored and would be written again for nothing.
 */
export function storedAllocationPct(value: number | string | null | undefined): string {
  const text = String(value ?? 0).trim();
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match || (!match[2] && !match[3])) return text;
  const [, sign, whole = '', fraction = '', exponent = '0'] = match;
  const digits = BigInt(`${whole}${fraction}` || '0');
  // value × 10^4 = digits × 10^shift
  const shift = Number(exponent) - fraction.length + PCT_SCALE;
  let scaled = digits;
  if (shift >= 0) {
    scaled = digits * 10n ** BigInt(shift);
  } else {
    const divisor = 10n ** BigInt(-shift);
    scaled = digits / divisor;
    if ((digits % divisor) * 2n >= divisor) scaled += 1n;
  }
  const padded = scaled.toString().padStart(PCT_SCALE + 1, '0');
  const stored = `${padded.slice(0, -PCT_SCALE)}.${padded.slice(-PCT_SCALE)}`;
  return sign === '-' && scaled !== 0n ? `-${stored}` : stored;
}

/**
 * Whether two sets of allocation rows are the same split: same companies and
 * departments, same percentages as PostgreSQL stores them (4 decimals, its
 * rounding), same origin, whatever their order. The manual saves and the
 * copy then write nothing (and bump no `budget_rev`, migration 1853740000000).
 */
export function sameAllocationRows(a: readonly ComparableAllocation[], b: readonly ComparableAllocation[]): boolean {
  if (a.length !== b.length) return false;
  const key = (row: ComparableAllocation) => [
    row.company_id,
    row.department_id ?? '',
    storedAllocationPct(row.allocation_pct || 0),
    row.is_system_generated ? 'system' : 'manual',
    row.rule_id ?? '',
    row.materialized_from ?? '',
  ].join('|');
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  return left.every((value, i) => value === right[i]);
}

/**
 * Locks the version row (FOR NO KEY UPDATE: the allocation and amount inserts
 * that only check the version's key do not wait for it) and reads its method
 * under the lock. Null when the version is gone. The caller holds the line
 * already (lock order, `budget-locks.ts`): `copyAllocations` locks its lines
 * first; the manual saves use `lockVersionWithLine`.
 */
export async function lockAllocationVersion(
  manager: EntityManager,
  scope: AmountScope,
  tenantId: string,
  versionId: string,
): Promise<{ allocation_method: string | null } | null> {
  const rows: Array<{ allocation_method: string | null }> = await manager.query(
    `SELECT allocation_method FROM ${SCOPES[scope].versions} WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`,
    [tenantId, versionId],
  );
  return rows[0] ?? null;
}

async function countManualAllocations(manager: EntityManager, scope: AmountScope, tenantId: string, versionId: string): Promise<number> {
  const [row] = await manager.query(
    `SELECT count(*)::int AS n FROM ${SCOPES[scope].allocations}
     WHERE tenant_id = $1 AND version_id = $2 AND NOT COALESCE(is_system_generated, false)`,
    [tenantId, versionId],
  );
  return Number(row?.n ?? 0);
}
