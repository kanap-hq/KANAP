import { foldKey } from '../../common/name-matching';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { FreezeService } from '../../freeze/freeze.service';
import { loadAnalyticsAxes } from '../../analytics/analytics-axes.util';
import { allocateItemNumbers } from '../../common/item-number.service';
import { formatCents } from '../../common/amount';
import { AmountMeasure, AmountsWriteContext, FLAT_PROFILE, assertMeasuresEditable, spreadAnnualRows, writeAmountsPayload } from '../amounts-write.util';
import { ensureBudgetVersion } from '../budget-version-ensure';
import { lockBudgetLine, lockBudgetLinesOfBothNatures, lockBudgetVersions, lockTenantBudgetOperations } from '../budget-locks';
import { activeMonths, NO_ACTIVE_MONTH_MESSAGE, periodMonths } from '../spread.util';
import { annualSpreadFields, listRoundInputs, markRoundsManual, recordPayloadRoundInputs } from '../round-inputs.util';
import { moneyText, readBudgetCsv } from './interpret';
import { loadFileDimensions } from './load';
import { checkBudgetFile } from './check';
import { periodForYearlyTotal, wholeYearPeriod } from './period';
import {
  BudgetFileAmountChange,
  BudgetFileLinePlan,
  BudgetFileMatchOptions,
  BudgetFileReport,
  BudgetFileScope,
  BudgetFileSnapshotLine,
  StoredLine,
} from './types';
import { lineImportTables } from '../budget-import-statistics';
import { auditTableOf, BUDGET_NATURES, type BudgetNature } from '../budget-nature';
import { lockCsvCostCenters } from '../item-write.util';
import { loadLinkedValuesCatalog } from '../../analytics/linked-values';
import type { LinkedFillOptions } from '../item-linked-fill';
import type { CsvDateOrder, CsvLanguage, DecimalMark } from '../../common/csv-sheet';
import { presentChild } from '../budget-line-presentation';
import { dateHistoryRecords } from '../../audit/record-dating';

/** The load refuses the file when a counter moved after the preflight. */
export const PREFLIGHT_STALE = 'Some lines changed since the preflight. Run the preflight again.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The single family of both natures (lot Z1); the audit rows keep the label of the line's nature (`auditTableOf`). */
const TABLES = { items: 'spend_items', amounts: 'spend_amounts', rounds: 'spend_round_inputs', versions: 'spend_versions' } as const;
const auditLabel = (nature: BudgetNature, table: keyof typeof TABLES) => auditTableOf(nature, TABLES[table]);

/** Column names of an amounts table. Only these are ever interpolated into SQL. */
const AMOUNT_COLUMNS = ['planned', 'committed', 'forecast', 'actual', 'expected_landing'] as const;

interface FlatSpread {
  nature: BudgetNature;
  itemId: string;
  versionId: string;
  year: number;
  period: { start: string; end: string };
  totals: Partial<Record<AmountMeasure, bigint>>;
  fte: Partial<Record<AmountMeasure, string | null>>;
  /**
   * The yearly total already stored for each measure of `totals`. Null when the
   * version is new: the history then names only the total the file set.
   */
  beforeTotals: Partial<Record<AmountMeasure, bigint>> | null;
}

export interface BudgetFileImportOk {
  ok: true;
  dryRun: false;
  inserted: number;
  updated: number;
  /** The lines of the file that change nothing: the count of the plan it wrote, the check's (lot I5 of 26.11.9). */
  unchanged: number;
  /** The rows left out because they look like a stored line (lot I2 of 26.11.9). */
  skipped: number;
  /** The stored values the `-` cells cleared: the count of the plan it wrote, the check's. */
  cleared: number;
  createdSuppliers: boolean;
  createdDimensionValues: boolean;
}

export type BudgetFileImportResult = BudgetFileReport | BudgetFileImportOk;

/**
 * Tables for `analyzeAfterLargeImport`: the line tables, plus a table this load created rows in.
 * Kad's approval of a budget file passes the flags its card keeps (`ai/import/ai-import-statistics.ts`).
 */
export function importAnalyzeTables(
  scope: BudgetFileScope,
  result: BudgetFileImportResult | Partial<Pick<BudgetFileImportOk, 'createdSuppliers' | 'createdDimensionValues'>>,
): readonly string[] {
  const extra: string[] = [];
  if ('createdSuppliers' in result && result.createdSuppliers) extra.push('suppliers');
  if ('createdDimensionValues' in result && result.createdDimensionValues) extra.push('analytics_categories');
  return [...lineImportTables(scope), ...extra];
}

/**
 * The item service of one nature (`SpendItemsService`, `CapexItemsService`). The load names the
 * fields of a body as the columns of `spend_items` (`fields: 'columns'`: `product_name`,
 * `description`), never through the names of the CAPEX shape.
 */
export interface BudgetFileItems {
  create(
    body: Record<string, unknown>,
    userId?: string,
    opts?: {
      manager?: EntityManager; itemNumber?: number; legacyNumber?: number; statusEmail?: boolean; source?: string; audit?: BudgetFileSource; fields?: 'columns';
      linked?: LinkedFillOptions;
    },
  ): Promise<{ id: string }>;
  update(
    id: string,
    body: Record<string, unknown>,
    userId?: string,
    opts?: { manager?: EntityManager; statusEmail?: boolean; source?: string; audit?: BudgetFileSource; fields?: 'columns'; linked?: LinkedFillOptions },
  ): Promise<unknown>;
}

/** The item service of each nature: a line is written by the service of its own nature. */
export type BudgetFileLineServices = Record<BudgetNature, BudgetFileItems>;

export interface BudgetFileAudit {
  log(entry: {
    table: string;
    recordId?: string | null;
    action: 'create' | 'update' | 'disable' | 'delete';
    before?: unknown;
    after?: unknown;
    userId?: string | null;
    source?: string;
    sourceRef?: string | null;
  }, opts?: { manager?: EntityManager }): Promise<void>;
}

/**
 * The source of the history rows of a load made through Kad (its card): every row the load writes
 * carries it. Without it, the screen's `budget_file` (actor "Import").
 */
export type BudgetFileSource = { source: string; sourceRef: string | null };

export type BudgetFileFreeze = Pick<FreezeService, 'assertNotFrozen'>;

interface AuditRow {
  table: string;
  recordId: string;
  action: 'create' | 'update';
  before: unknown;
  after: unknown;
  /** The line an amounts row belongs to; the line's own rows keep it empty. */
  parent?: { table: 'spend_items'; id: string } | null;
}

/**
 * A write the person's access refused (planning/data-scoped-access spec §4.2): PostgreSQL's 42501,
 * or the clear 403 of the write checks (`DATA_ACCESS_LIMITED`, a write that touched no row
 * included). The checks ran before, so only an access changed meanwhile gets here.
 */
function isAccessRefusal(err: unknown): boolean {
  const code = (err as any)?.driverError?.code ?? (err as any)?.code;
  if (code === '42501') return true;
  if (!(err instanceof ForbiddenException)) return false;
  const response = err.getResponse();
  return !!response && typeof response === 'object' && (response as { code?: unknown }).code === 'DATA_ACCESS_LIMITED';
}

/**
 * A limited person's file refused at the load while the snapshot moved (spec §4.2): a line gone
 * from their access, or no longer modifiable, since the preflight. Nothing is written; the answer
 * is the stale preflight's 409, "run the preflight again". An unscoped person keeps the report.
 */
function assertFreshForLimited(prepared: Prepared, client: BudgetFileSnapshotLine[]): void {
  if (prepared.limited && !sameSnapshot(client, prepared.report.snapshot.lines)) throw new ConflictException(PREFLIGHT_STALE);
}

/**
 * The load. One transaction, already open on `manager`. Takes the tenant bulk
 * lock, locks the target lines in id order, and writes nothing when a snapshot
 * counter differs. Line details go through the item services. Versions go
 * through `ensureBudgetVersion`. Amounts go through `writeAmountsPayload`.
 *
 * A limited person's file (planning/data-scoped-access spec §4.2) is checked again after the lock
 * with the same rules as the preflight; the line lock (`FOR NO KEY UPDATE`, under the UPDATE
 * policy) skips the lines they may not modify, which the plan leaves unwritten (unchanged) or
 * refuses (changed). A write the access refuses anyway rolls the whole load back with the stale
 * preflight's 409.
 */
export async function importBudgetFile(input: {
  scope: BudgetFileScope;
  file: Buffer;
  snapshot: BudgetFileReport['snapshot'];
  manager: EntityManager;
  tenantId: string;
  userId: string | null;
  language: CsvLanguage;
  dateOrder?: CsvDateOrder;
  decimalMark?: DecimalMark;
  createSuppliers: boolean;
  canCreateSuppliers: boolean;
  /** Whether the person reads the suppliers' and the companies' lists (the check's candidates; absent: not read). */
  canReadSuppliers?: boolean;
  canReadCompanies?: boolean;
  /** The person's choices and Kad's proposals of the check: the load replays them. */
  matching?: BudgetFileMatchOptions;
  allowedCurrencies: string[] | null;
  items: BudgetFileLineServices;
  audit: BudgetFileAudit;
  freeze: BudgetFileFreeze;
  /** Kad's card: the source of every history row of the load (T-I5c). Absent on the screen. */
  source?: BudgetFileSource;
}): Promise<BudgetFileImportResult> {
  const first = await prepare(input);
  if (!first.report.ok) {
    assertFreshForLimited(first, input.snapshot.lines);
    return first.report;
  }

  await lockTenantBudgetOperations(input.manager, input.tenantId);
  const ids = new Set<string>();
  for (const line of input.snapshot.lines) ids.add(line.id);
  for (const line of first.report.snapshot.lines) ids.add(line.id);
  // In id order, the lines of both natures in one statement.
  await lockBudgetLinesOfBothNatures(input.manager, input.tenantId, ids);

  const second = await prepare(input);
  if (!second.report.ok) {
    assertFreshForLimited(second, input.snapshot.lines);
    return second.report;
  }
  if (!sameSnapshot(input.snapshot.lines, second.report.snapshot.lines)) throw new ConflictException(PREFLIGHT_STALE);

  let written: Awaited<ReturnType<typeof applyPlans>>;
  try {
    written = await applyPlans({ ...input, audit: fileAudit(input.audit, input.source) }, second.plans, second.stored);
  } catch (err) {
    if (isAccessRefusal(err)) throw new ConflictException(PREFLIGHT_STALE);
    throw err;
  }
  return {
    ok: true,
    dryRun: false,
    inserted: written.inserted,
    updated: written.updated,
    unchanged: second.report.changes.unchanged,
    skipped: second.report.lookalikes?.ignored ?? 0,
    cleared: second.report.changes.cleared,
    createdSuppliers: written.createdSuppliers,
    createdDimensionValues: written.createdDimensionValues,
  };
}

interface Prepared {
  report: BudgetFileReport;
  plans: BudgetFileLinePlan[];
  stored: StoredLine[];
  /** The person's access is limited: the plan followed it. */
  limited: boolean;
}

async function prepare(input: {
  snapshot: BudgetFileReport['snapshot'];
  scope: BudgetFileScope;
  file: Buffer;
  manager: EntityManager;
  tenantId: string;
  language: CsvLanguage;
  dateOrder?: CsvDateOrder;
  decimalMark?: DecimalMark;
  createSuppliers: boolean;
  canCreateSuppliers: boolean;
  /** Whether the person reads the suppliers' and the companies' lists (the check's candidates; absent: not read). */
  canReadSuppliers?: boolean;
  canReadCompanies?: boolean;
  /** The person's choices and Kad's proposals of the check: the load replays them. */
  matching?: BudgetFileMatchOptions;
  allowedCurrencies: string[] | null;
}): Promise<Prepared> {
  const dimensions = await loadFileDimensions(input.manager, input.tenantId);
  const read = await readBudgetCsv(input.file, {
    language: input.language,
    dimensionCodes: dimensions.map((dimension) => dimension.code),
    dateOrder: input.dateOrder,
    decimalMark: input.decimalMark,
  });
  const prepared = await checkBudgetFile(input.manager, input.tenantId, {
    scope: input.scope,
    read,
    language: input.language,
    createSuppliers: input.createSuppliers,
    canCreateSuppliers: input.canCreateSuppliers,
    canReadSuppliers: input.canReadSuppliers,
    canReadCompanies: input.canReadCompanies,
    currentYear: new Date().getFullYear(),
    matching: input.matching,
    allowedCurrencies: input.allowedCurrencies,
  });
  // Check both before and after the lock, even if the new dimension would refuse a value.
  if (input.snapshot.ignoredDefault !== prepared.report.snapshot.ignoredDefault) throw new ConflictException(PREFLIGHT_STALE);
  return prepared;
}

function sameSnapshot(client: BudgetFileSnapshotLine[], fresh: BudgetFileSnapshotLine[]): boolean {
  if (client.length !== fresh.length) return false;
  const byId = new Map(fresh.map((line) => [line.id, line]));
  for (const line of client) {
    const got = byId.get(line.id);
    if (!got || got.rowVersion !== line.rowVersion || got.years.length !== line.years.length) return false;
    // A limited person's line that became read only (or modifiable) since the preflight.
    if (got.editable !== undefined && line.editable !== undefined && got.editable !== line.editable) return false;
    const years = new Map(got.years.map((year) => [year.year, year]));
    for (const year of line.years) {
      const found = years.get(year.year);
      if (!found || found.versionId !== year.versionId || found.budgetRev !== year.budgetRev) return false;
    }
  }
  return true;
}

/** The snapshot the client sends back. A missing or broken one is a 400. */
export function parseBudgetSnapshot(raw: unknown): BudgetFileReport['snapshot'] {
  let value = raw;
  if (typeof raw === 'string') {
    if (raw.trim() === '') throw new BadRequestException('The preflight snapshot is missing. Run the preflight again.');
    try {
      value = JSON.parse(raw);
    } catch {
      throw new BadRequestException('The preflight snapshot is not valid. Run the preflight again.');
    }
  }
  if (!value || typeof value !== 'object' || !Array.isArray((value as { lines?: unknown }).lines)) {
    throw new BadRequestException('The preflight snapshot is missing. Run the preflight again.');
  }
  const lines = (value as { lines: unknown[] }).lines.map(parseSnapshotLine);
  return 'ignoredDefault' in value && value.ignoredDefault === true ? { lines, ignoredDefault: true } : { lines };
}

function parseSnapshotLine(raw: unknown): BudgetFileSnapshotLine {
  const line = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const id = typeof line.id === 'string' ? line.id : '';
  if (!UUID.test(id)) throw new BadRequestException('The preflight snapshot is not valid. Run the preflight again.');
  if (typeof line.itemNumber !== 'number' || typeof line.rowVersion !== 'number' || !Array.isArray(line.years)) {
    throw new BadRequestException('The preflight snapshot is not valid. Run the preflight again.');
  }
  const years = line.years.map((year) => {
    const entry = year && typeof year === 'object' ? (year as Record<string, unknown>) : {};
    const versionId = typeof entry.versionId === 'string' ? entry.versionId : '';
    if (!UUID.test(versionId) || typeof entry.year !== 'number' || typeof entry.budgetRev !== 'number') {
      throw new BadRequestException('The preflight snapshot is not valid. Run the preflight again.');
    }
    return { year: entry.year, versionId, budgetRev: entry.budgetRev };
  });
  return {
    id,
    itemNumber: line.itemNumber,
    rowVersion: line.rowVersion,
    years,
    ...(typeof line.editable === 'boolean' ? { editable: line.editable } : {}),
  };
}

async function applyPlans(
  input: {
    manager: EntityManager;
    tenantId: string;
    userId: string | null;
    items: BudgetFileLineServices;
    audit: BudgetFileAudit;
    freeze: BudgetFileFreeze;
    source?: BudgetFileSource;
  },
  plans: BudgetFileLinePlan[],
  stored: Prepared['stored'],
): Promise<{ inserted: number; updated: number; createdSuppliers: boolean; createdDimensionValues: boolean }> {
  const audits: AuditRow[] = [];
  // The cost centers the file assigns, once and in id order: the write gate's per-line
  // `FOR SHARE` then never waits on a node in file order against a tree write.
  await lockCsvCostCenters(input.manager, input.tenantId, plans.map((plan) => plan.body.cost_center_id as string | null | undefined));
  const supplierIds = await createSuppliers(input.manager, input.tenantId, plans, audits);
  const dimensionIds = await createDimensionValues(input.manager, input.tenantId, plans, audits);
  const storedById = new Map(stored.map((line) => [line.id, line]));
  const rounds = await loadRounds(input, plans, storedById);
  // The linked values, read once for every line the gate writes (after the values the file creates,
  // which hold none).
  const lineInput = { ...input, linked: { catalog: await loadLinkedValuesCatalog(input.manager, input.tenantId) } };

  const updates = plans.filter((plan) => !plan.creating).sort((a, b) => (a.itemId ?? '').localeCompare(b.itemId ?? ''));
  const creates = plans.filter((plan) => plan.creating);
  // Every new line takes the next BL numbers; a new CAPEX line also the next CPX numbers, its legacy
  // number (what the CAPEX screens show until the unified list).
  let nextNumber = 0;
  let nextLegacy = 0;
  const capexCreates = creates.filter((plan) => plan.nature === 'capex').length;
  if (creates.length > 0) nextNumber = await allocateItemNumbers('spend', input.tenantId, creates.length, input.manager);
  if (capexCreates > 0) nextLegacy = await allocateItemNumbers('capex', input.tenantId, capexCreates, input.manager);
  const checkedFreeze = new Set<string>();
  const flats: FlatSpread[] = [];
  for (const plan of updates) {
    await applyLine(lineInput, plan, storedById.get(plan.itemId ?? ''), supplierIds, dimensionIds, rounds, checkedFreeze, audits, flats);
  }
  for (const plan of creates) {
    const legacy = plan.nature === 'capex' ? nextLegacy++ : undefined;
    await applyLine(lineInput, plan, undefined, supplierIds, dimensionIds, rounds, checkedFreeze, audits, flats, nextNumber, legacy);
    nextNumber += 1;
  }
  await writeFlatSpreads(input, flats, checkedFreeze, audits);
  await insertAudits(input.manager, input.userId, audits, input.source);
  return {
    inserted: creates.length,
    updated: updates.length,
    createdSuppliers: audits.some((row) => row.table === 'suppliers'),
    createdDimensionValues: audits.some((row) => row.table === 'analytics_categories'),
  };
}

/** The round inputs of the versions whose yearly totals the file sets, read per nature. */
async function loadRounds(
  input: { manager: EntityManager; tenantId: string },
  plans: BudgetFileLinePlan[],
  storedById: Map<string, Prepared['stored'][number]>,
): Promise<Awaited<ReturnType<typeof listRoundInputs>>> {
  const versionIds: Record<BudgetNature, string[]> = { opex: [], capex: [] };
  for (const plan of plans) {
    if (!plan.itemId || !plan.amounts.some((amount) => amount.month == null)) continue;
    const line = storedById.get(plan.itemId);
    for (const version of line?.versions ?? []) {
      if (plan.amounts.some((amount) => amount.month == null && amount.year === version.year)) versionIds[plan.nature].push(version.id);
    }
  }
  const rounds: Awaited<ReturnType<typeof listRoundInputs>> = new Map();
  for (const nature of BUDGET_NATURES) {
    if (versionIds[nature].length === 0) continue;
    for (const [id, records] of await listRoundInputs(input.manager, nature, input.tenantId, versionIds[nature])) rounds.set(id, records);
  }
  return rounds;
}

async function applyLine(
  input: {
    manager: EntityManager;
    tenantId: string;
    userId: string | null;
    items: BudgetFileLineServices;
    audit: BudgetFileAudit;
    freeze: BudgetFileFreeze;
    source?: BudgetFileSource;
    /** The linked values the gate fills from, read once for the file. */
    linked: LinkedFillOptions;
  },
  plan: BudgetFileLinePlan,
  stored: Prepared['stored'][number] | undefined,
  supplierIds: Map<string, string>,
  dimensionIds: Map<string, string>,
  rounds: Awaited<ReturnType<typeof listRoundInputs>>,
  checkedFreeze: Set<string>,
  audits: AuditRow[],
  flats: FlatSpread[],
  itemNumber?: number,
  legacyNumber?: number,
): Promise<void> {
  const body = lineBody(plan, supplierIds, dimensionIds);
  // The service of the line's nature, the fields named as the columns (`product_name`, `description`).
  const items = input.items[plan.nature];
  // The line's values name the budget file (`source` in its row); the row's source is Kad's card through Kad.
  const file = {
    manager: input.manager, statusEmail: false as const, source: 'budget_file', fields: 'columns' as const, linked: input.linked,
    ...(input.source ? { audit: input.source } : {}),
  };
  let itemId = plan.itemId;
  if (plan.creating) {
    const saved = await items.create(body, input.userId ?? undefined, { ...file, itemNumber, legacyNumber });
    itemId = saved.id;
    await lockBudgetLine(input.manager, plan.nature, input.tenantId, itemId);
  } else if (Object.keys(body).length > 0 && itemId) {
    await items.update(itemId, body, input.userId ?? undefined, file);
  }
  if (!itemId || plan.amounts.length === 0) return;

  const dates = lineDates(plan, stored);
  const years = Array.from(new Set(plan.amounts.map((amount) => amount.year))).sort((a, b) => a - b);
  for (const year of years) {
    const grain = plan.grains.find((entry) => entry.year === year)?.grain ?? 'annual';
    const existing = stored?.versions.find((version) => version.year === year);
    const version = existing
      ? { id: existing.id, tenant_id: input.tenantId, budget_year: year }
      : await createVersion(input, plan.nature, itemId, year, grain);
    const amounts = plan.amounts.filter((amount) => amount.year === year);
    // The freeze, the round inputs and the audit labels of the line's own nature.
    const ctx: AmountsWriteContext = {
      manager: input.manager,
      freeze: input.freeze,
      scope: plan.nature,
      version,
      checkedFreeze,
    };
    const outcome = await writeYear(input, ctx, itemId, year, amounts, stored, dates, rounds.get(version.id) ?? []);
    if (outcome.flat) flats.push(outcome.flat);
    if (!outcome.wrote) continue;
    audits.push({
      table: auditLabel(plan.nature, 'items'),
      recordId: itemId,
      action: 'update',
      before: null,
      after: { operation: 'budget_file_import', year, source: 'budget_file' },
    });
  }
}

function lineBody(
  plan: BudgetFileLinePlan,
  supplierIds: Map<string, string>,
  dimensionIds: Map<string, string>,
): Record<string, unknown> {
  const body: Record<string, unknown> = { ...plan.body };
  if (plan.newSupplier) {
    const id = supplierIds.get(foldKey(plan.newSupplier.name));
    if (!id) throw new BadRequestException(`Supplier '${plan.newSupplier.name}' was not created.`);
    body.supplier_id = id;
  }
  if (plan.analytics.length > 0) {
    const values: Record<string, string | null> = {};
    for (const change of plan.analytics) {
      const axisId = dimensionIds.get(`axis:${change.code}`);
      if (!axisId) throw new BadRequestException(`Dimension ${change.code} was not found.`);
      if (change.createName) {
        const created = dimensionIds.get(`value:${change.code}:${change.createName.toLowerCase()}`);
        if (!created) throw new BadRequestException(`Value '${change.createName}' was not created.`);
        values[axisId] = created;
      } else {
        values[axisId] = change.categoryId;
      }
    }
    body.analytics_values = values;
  }
  return body;
}

async function createVersion(
  input: { manager: EntityManager; tenantId: string; audit: BudgetFileAudit; userId: string | null },
  nature: BudgetNature,
  itemId: string,
  year: number,
  grain: 'annual' | 'monthly',
): Promise<{ id: string; tenant_id: string; budget_year: number }> {
  const ensured = await ensureBudgetVersion(input.manager, nature, {
    tenantId: input.tenantId,
    itemId,
    year,
    versionName: `Y${year}`,
    inputGrain: grain,
    asOfDate: `${year}-01-01`,
    allocationMethod: 'default',
  });
  if (!ensured) {
    throw new BadRequestException(`Another year of a line already has a version named "Y${year}": rename it, then try again.`);
  }
  if (ensured.created) {
    await input.audit.log(
      { table: auditLabel(nature, 'versions'), recordId: ensured.version.id, action: 'create', before: null, after: presentChild(nature, ensured.version), userId: input.userId, source: 'budget_file' },
      { manager: input.manager },
    );
  }
  return { id: ensured.version.id, tenant_id: input.tenantId, budget_year: year };
}

/**
 * A yearly total of the file goes over `period`. A period of one day counts
 * the month of its date only when it is the column's own period, set "at a
 * date" in the budget tab; one that the line's dates happen to give (a line
 * valid one day of the year) keeps the 15th rule and is refused, as before.
 */
function assertFilePeriod(year: number, period: { start: string; end: string }, record: { period_start: string; period_end: string } | undefined): void {
  const atADate = !!record && record.period_start === record.period_end && record.period_start === period.start && record.period_end === period.end;
  if (!atADate && activeMonths(year, period.start, period.end).length === 0) throw new BadRequestException(NO_ACTIVE_MONTH_MESSAGE);
}

/**
 * A yearly flat spread with no costed lines, over the column's stored period
 * (or the period a new column is given). Those share one set of statements.
 * Anything else, including a month edit, stays on `writeAmountsPayload`.
 */
function flatPeriod(
  year: number,
  amounts: BudgetFileAmountChange[],
  dates: { start: string | null; end: string | null },
  version: Prepared['stored'][number]['versions'][number] | undefined,
  rounds: Array<{ measure: AmountMeasure; period_start: string; period_end: string; lines: readonly unknown[]; fte: string | null }>,
): { start: string; end: string } | null {
  if (amounts.length === 0 || amounts.some((amount) => amount.month != null)) return null;
  const periods = new Set<string>();
  for (const amount of amounts) {
    const record = rounds.find((round) => round.measure === amount.measure);
    if (record && record.lines.length > 0) return null;
    const hasAmounts = !!version?.months[amount.measure].some((month) => month.cents != null && month.cents !== 0n);
    const period = periodForYearlyTotal(
      year,
      record ? { start: record.period_start, end: record.period_end } : null,
      hasAmounts,
      dates.start,
      dates.end,
    ) ?? wholeYearPeriod(year);
    assertFilePeriod(year, period, record);
    if (record && (record.period_start !== period.start || record.period_end !== period.end)) return null;
    periods.add(`${period.start}|${period.end}`);
  }
  if (periods.size !== 1) return null;
  const [start, end] = Array.from(periods)[0].split('|');
  return { start, end };
}

async function writeYear(
  input: { audit: BudgetFileAudit; userId: string | null },
  ctx: AmountsWriteContext,
  itemId: string,
  year: number,
  amounts: BudgetFileAmountChange[],
  stored: Prepared['stored'][number] | undefined,
  dates: { start: string | null; end: string | null },
  rounds: Array<{ measure: AmountMeasure; period_start: string; period_end: string; lines: readonly unknown[]; fte: string | null }>,
): Promise<{ wrote: boolean; flat: FlatSpread | null }> {
  const version = stored?.versions.find((item) => item.year === year);
  const period = flatPeriod(year, amounts, dates, version, rounds);
  if (period) {
    const totals: Partial<Record<AmountMeasure, bigint>> = {};
    const fte: Partial<Record<AmountMeasure, string | null>> = {};
    const beforeTotals: Partial<Record<AmountMeasure, bigint>> | null = version ? {} : null;
    for (const amount of amounts) {
      totals[amount.measure] = amount.cents;
      fte[amount.measure] = rounds.find((round) => round.measure === amount.measure)?.fte ?? null;
      if (beforeTotals && version) beforeTotals[amount.measure] = storedYearTotal(version, amount.measure);
    }
    return { wrote: false, flat: { nature: ctx.scope, itemId, versionId: ctx.version.id, year, period, totals, fte, beforeTotals } };
  }
  let wrote = false;
  const annual = new Map<string, { period: { start: string; end: string }; totals: Partial<Record<AmountMeasure, string>> }>();
  for (const amount of amounts) {
    if (amount.month != null) continue;
    const record = rounds.find((round) => round.measure === amount.measure);
    const hasAmounts = !!version?.months[amount.measure].some((month) => month.cents != null && month.cents !== 0n);
    const period = periodForYearlyTotal(
      year,
      record ? { start: record.period_start, end: record.period_end } : null,
      hasAmounts,
      dates.start,
      dates.end,
    ) ?? wholeYearPeriod(year);
    assertFilePeriod(year, period, record);
    const key = `${period.start}|${period.end}`;
    const group = annual.get(key) ?? { period, totals: {} };
    group.totals[amount.measure] = moneyText(amount.cents);
    annual.set(key, group);
  }
  for (const group of annual.values()) {
    const result = await writeAmountsPayload(ctx, {
      kind: 'annual',
      year,
      totals: group.totals,
      spread_profile_name: 'flat',
      period_start: group.period.start,
      period_end: group.period.end,
    });
    if (result.after.length > 0) {
      wrote = true;
      await recordPayloadRoundInputs({ manager: ctx.manager, scope: ctx.scope, version: ctx.version, userId: input.userId, audit: fileAudit(input.audit) }, result);
      await input.audit.log(
        { table: auditLabel(ctx.scope, 'amounts'), recordId: ctx.version.id, action: 'update', before: result.before, after: result.after, userId: input.userId, source: 'budget_file' },
        { manager: ctx.manager },
      );
    }
  }

  const months = amounts.filter((amount) => amount.month != null);
  if (months.length > 0) {
    const byPeriod = new Map<string, Record<string, string>>();
    for (const amount of months) {
      const period = `${year}-${String(amount.month).padStart(2, '0')}-01`;
      const row = byPeriod.get(period) ?? {};
      row[amount.measure] = moneyText(amount.cents);
      byPeriod.set(period, row);
    }
    const result = await writeAmountsPayload(ctx, {
      kind: 'monthly',
      year,
      months: Array.from(byPeriod.entries()).map(([period, cells]) => ({ period, ...cells })),
    });
    if (result.after.length > 0) {
      wrote = true;
      const rounds = { manager: ctx.manager, scope: ctx.scope, version: ctx.version, userId: input.userId, audit: fileAudit(input.audit) };
      await recordPayloadRoundInputs(rounds, result);
      // A new month of 0 compares equal to "nothing stored", so the helper above
      // leaves the column's record alone. The file still edited that month.
      const measures = Array.from(new Set(months.map((amount) => amount.measure)));
      await markRoundsManual(rounds, measures);
      await input.audit.log(
        { table: auditLabel(ctx.scope, 'amounts'), recordId: ctx.version.id, action: 'update', before: result.before, after: result.after, userId: input.userId, source: 'budget_file' },
        { manager: ctx.manager },
      );
    }
  }
  return { wrote, flat: null };
}

/** The stored yearly total of one measure, as the preflight compares a yearly cell (`yearSum`). */
function storedYearTotal(
  version: { months: Record<AmountMeasure, Array<{ cents: bigint | null }>> },
  measure: AmountMeasure,
): bigint {
  return version.months[measure].reduce((sum, month) => sum + (month.cents ?? 0n), 0n);
}

/**
 * Totals the history tab shows for one flat spread. An existing version carries
 * `before.totals`; a new version has no before. A measure whose yearly total
 * did not move is left out of both sides, and a spread that moves nothing is
 * left out of the audit.
 */
function flatAmountAudit(
  flat: FlatSpread,
  measures: readonly AmountMeasure[],
): { before: { totals: Partial<Record<AmountMeasure, string>> } | null; totals: Partial<Record<AmountMeasure, string>> } | null {
  const totals: Partial<Record<AmountMeasure, string>> = {};
  const beforeTotals: Partial<Record<AmountMeasure, string>> = {};
  for (const measure of measures) {
    const next = flat.totals[measure];
    if (next === undefined) continue;
    const stored = flat.beforeTotals?.[measure];
    if (stored !== undefined && stored === next) continue;
    totals[measure] = formatCents(next);
    if (stored !== undefined) beforeTotals[measure] = formatCents(stored);
  }
  if (Object.keys(totals).length === 0) return null;
  return { before: flat.beforeTotals == null ? null : { totals: beforeTotals }, totals };
}

/** Flat yearly spreads, one statement per measure set. Versions are locked in id order first (per nature). */
async function writeFlatSpreads(
  input: {
    manager: EntityManager;
    tenantId: string;
    userId: string | null;
    freeze: BudgetFileFreeze;
  },
  flats: FlatSpread[],
  checkedFreeze: Set<string>,
  audits: AuditRow[],
): Promise<void> {
  if (flats.length === 0) return;
  for (const nature of BUDGET_NATURES) {
    const versionIds = flats.filter((flat) => flat.nature === nature).map((flat) => flat.versionId);
    if (versionIds.length > 0) await lockBudgetVersions(input.manager, nature, input.tenantId, versionIds);
  }
  const seen = new Set<string>();
  for (const flat of flats) {
    const measures = AMOUNT_COLUMNS.filter((measure) => flat.totals[measure] !== undefined);
    // The freeze of each nature apart: a column frozen for CAPEX only does not stop an OPEX line.
    const key = `${flat.nature}:${flat.year}:${measures.join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await assertMeasuresEditable({
      manager: input.manager,
      freeze: input.freeze,
      scope: flat.nature,
      version: { id: flat.versionId, tenant_id: input.tenantId, budget_year: flat.year },
      checkedFreeze,
    }, flat.year, measures);
  }

  const groups = new Map<string, { measures: AmountMeasure[]; rows: AmountRow[] }>();
  const roundRows: RoundRow[] = [];
  for (const flat of flats) {
    const measures = AMOUNT_COLUMNS.filter((measure) => flat.totals[measure] !== undefined);
    // A column at a date (start = end) puts its total in that month, as the budget tab does.
    const months = periodMonths(flat.year, flat.period.start, flat.period.end);
    if (months.length === 0) {
      throw new BadRequestException('No month of the period counts: a month counts when the period covers its 15th.');
    }
    const spread = spreadAnnualRows(flat.year, flat.totals, FLAT_PROFILE.weights, flat.period);
    const key = measures.join(',');
    const group = groups.get(key) ?? { measures: [...measures], rows: [] };
    for (const row of spread) {
      group.rows.push({
        versionId: flat.versionId,
        period: row.period,
        cents: Object.fromEntries(measures.map((measure) => [measure, row[measure] ?? 0n])) as Partial<Record<AmountMeasure, bigint>>,
      });
    }
    groups.set(key, group);
    for (const measure of measures) {
      const fields = annualSpreadFields(
        flat.totals[measure] as bigint,
        FLAT_PROFILE,
        { period_start: flat.period.start, period_end: flat.period.end, active_months: months },
        flat.fte[measure] ?? null,
      );
      roundRows.push({
        versionId: flat.versionId,
        measure,
        periodStart: fields.period_start,
        periodEnd: fields.period_end,
        profile: fields.spread_profile_name ?? 'flat',
        calculation: JSON.stringify(fields.last_calculation),
        fte: fields.fte,
      });
    }
    const amountsAudit = flatAmountAudit(flat, measures);
    if (amountsAudit) {
      audits.push({
        table: auditLabel(flat.nature, 'amounts'),
        recordId: flat.versionId,
        action: 'update',
        before: amountsAudit.before,
        after: {
          source: 'budget_file',
          year: flat.year,
          totals: amountsAudit.totals,
        },
        // The version names the line; a budget-file load writes the audit rows itself, in one statement.
        parent: { table: 'spend_items', id: flat.itemId },
      });
    }
    audits.push({
      table: auditLabel(flat.nature, 'items'),
      recordId: flat.itemId,
      action: 'update',
      before: null,
      after: { operation: 'budget_file_import', year: flat.year, source: 'budget_file' },
    });
  }

  for (const group of groups.values()) await insertAmountRows(input, group.measures, group.rows);
  await insertRoundRows(input, roundRows);
}

interface AmountRow {
  versionId: string;
  period: string;
  cents: Partial<Record<AmountMeasure, bigint>>;
}

interface RoundRow {
  versionId: string;
  measure: AmountMeasure;
  periodStart: string;
  periodEnd: string;
  profile: string;
  calculation: string;
  fte: string | null;
}

async function insertAmountRows(
  input: { manager: EntityManager; tenantId: string },
  measures: readonly AmountMeasure[],
  rows: AmountRow[],
): Promise<void> {
  const columns = AMOUNT_COLUMNS.filter((measure) => measures.includes(measure));
  const chunk = 20000;
  for (let start = 0; start < rows.length; start += chunk) {
    const slice = rows.slice(start, start + chunk);
    const arrays: unknown[] = [
      input.tenantId,
      slice.map((row) => row.versionId),
      slice.map((row) => row.period),
    ];
    const valueLists = columns.map((measure) => slice.map((row) => formatCents(row.cents[measure] ?? 0n)));
    const placeholders = valueLists.map((_, index) => `$${index + 4}::text[]`).join(', ');
    await input.manager.query(
      `INSERT INTO ${TABLES.amounts} (tenant_id, version_id, period, ${columns.join(', ')})
       SELECT $1::uuid, u.version_id, u.period, ${columns.map((_, index) => `u.c${index}::numeric`).join(', ')}
         FROM unnest($2::uuid[], $3::date[], ${placeholders})
           AS u(version_id, period, ${columns.map((_, index) => `c${index}`).join(', ')})
       ON CONFLICT (version_id, period) DO UPDATE
       SET ${columns.map((measure) => `${measure} = EXCLUDED.${measure}`).join(', ')}, updated_at = now()`,
      [...arrays, ...valueLists],
    );
  }
}

async function insertRoundRows(
  input: { manager: EntityManager; tenantId: string; userId: string | null },
  rows: RoundRow[],
): Promise<void> {
  if (rows.length === 0) return;
  const chunk = 20000;
  for (let start = 0; start < rows.length; start += chunk) {
    const slice = rows.slice(start, start + chunk);
    await input.manager.query(
      `INSERT INTO ${TABLES.rounds}
         (tenant_id, version_id, measure, period_start, period_end, method, spread_profile_name, last_calculation, fte, updated_by)
       SELECT $1::uuid, u.version_id, u.measure, u.period_start, u.period_end, 'spread', u.profile, u.calculation::jsonb,
              NULLIF(u.fte, '')::numeric, $9::uuid
         FROM unnest($2::uuid[], $3::text[], $4::date[], $5::date[], $6::text[], $7::text[], $8::text[])
           AS u(version_id, measure, period_start, period_end, profile, calculation, fte)
       ON CONFLICT (tenant_id, version_id, measure) DO UPDATE
       SET period_start = EXCLUDED.period_start,
           period_end = EXCLUDED.period_end,
           method = EXCLUDED.method,
           spread_profile_name = EXCLUDED.spread_profile_name,
           last_calculation = EXCLUDED.last_calculation,
           fte = EXCLUDED.fte,
           updated_at = now(),
           updated_by = EXCLUDED.updated_by`,
      [
        input.tenantId,
        slice.map((row) => row.versionId),
        slice.map((row) => row.measure),
        slice.map((row) => row.periodStart),
        slice.map((row) => row.periodEnd),
        slice.map((row) => row.profile),
        slice.map((row) => row.calculation),
        slice.map((row) => row.fte ?? ''),
        input.userId,
      ],
    );
  }
}

function lineDates(plan: BudgetFileLinePlan, stored: Prepared['stored'][number] | undefined): { start: string | null; end: string | null } {
  const start = Object.prototype.hasOwnProperty.call(plan.body, 'effective_start')
    ? (plan.body.effective_start as string | null)
    : (stored?.effectiveStart ?? null);
  const end = Object.prototype.hasOwnProperty.call(plan.body, 'disabled_at')
    ? calendarDay(plan.body.disabled_at)
    : (stored?.endOfValidity ? stored.endOfValidity.slice(0, 10) : null);
  return { start: start ?? null, end };
}

/**
 * The audit of the load: a row says `budget_file` unless it names its source, and every row takes
 * Kad's card instead when the load is Kad's (`source`).
 */
function fileAudit(audit: BudgetFileAudit, source?: BudgetFileSource): BudgetFileAudit {
  return {
    log: (entry, opts) => audit.log(
      source ? { ...entry, source: source.source, sourceRef: source.sourceRef } : { ...entry, source: entry.source ?? 'budget_file' },
      opts,
    ),
  };
}

function calendarDay(value: unknown): string | null {
  if (value == null || value === '') return null;
  return String(value).slice(0, 10);
}

async function createSuppliers(
  manager: EntityManager,
  tenantId: string,
  plans: BudgetFileLinePlan[],
  audits: AuditRow[],
): Promise<Map<string, string>> {
  const byName = new Map<string, { name: string; erpId: string | null }>();
  for (const plan of plans) {
    if (!plan.newSupplier) continue;
    // Two spacings of one new name, on lines with different ERP ids, are one supplier.
    const key = foldKey(plan.newSupplier.name);
    if (!byName.has(key)) byName.set(key, plan.newSupplier);
  }
  const created = new Map<string, string>();
  const rows = Array.from(byName.values());
  if (rows.length === 0) return created;
  // The insert trigger takes a number (SUP-n) before ON CONFLICT sees a name already there: the
  // names stored are left out first, so none burns a number. ON CONFLICT stays for a supplier
  // created meanwhile by another transaction.
  const inserted: Array<{ id: string; name: string; item_number: number }> = await manager.query(
    `INSERT INTO suppliers (tenant_id, name, erp_supplier_id, status)
     SELECT $1, n.name, NULLIF(n.erp, ''), 'enabled'::status_state
       FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS n(name, erp, position)
      WHERE NOT EXISTS (SELECT 1 FROM suppliers s WHERE s.tenant_id = $1 AND lower(s.name) = lower(n.name))
      ORDER BY n.position
     ON CONFLICT (tenant_id, lower(name)) DO NOTHING
     RETURNING id::text AS id, name, item_number`,
    [tenantId, rows.map((row) => row.name), rows.map((row) => row.erpId ?? '')],
  );
  const found: Array<{ id: string; name: string }> = await manager.query(
    `SELECT id::text AS id, name FROM suppliers WHERE tenant_id = $1 AND lower(name) = ANY($2::text[])`,
    [tenantId, rows.map((row) => row.name.toLowerCase())],
  );
  for (const row of found) created.set(foldKey(row.name), row.id);
  for (const row of inserted) {
    audits.push({ table: 'suppliers', recordId: row.id, action: 'create', before: null, after: row });
  }
  return created;
}

async function createDimensionValues(
  manager: EntityManager,
  tenantId: string,
  plans: BudgetFileLinePlan[],
  audits: AuditRow[],
): Promise<Map<string, string>> {
  const axes = await loadAnalyticsAxes(manager, tenantId);
  const ids = new Map<string, string>();
  // The file's columns: the enabled dimensions (the preflight refused a value on a dimension of the
  // other nature than its line's).
  for (const axis of axes) if (axis.status === 'enabled') ids.set(`axis:${axis.code}`, axis.id);
  const wanted = new Map<string, { axisId: string; code: string; name: string }>();
  for (const plan of plans) {
    for (const change of plan.analytics) {
      if (!change.createName) continue;
      const axisId = ids.get(`axis:${change.code}`);
      if (!axisId) throw new ConflictException(PREFLIGHT_STALE);
      wanted.set(`${change.code}:${change.createName.toLowerCase()}`, { axisId, code: change.code, name: change.createName });
    }
  }
  const rows = Array.from(wanted.values());
  if (rows.length === 0) return ids;
  // The switch can change after the second check. Keep these dimensions open through the insert.
  const axisIds = [...new Set(rows.map((row) => row.axisId))];
  const open = await manager.query(
    `SELECT id FROM analytics_axes
      WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND open_values AND status = 'enabled'
      ORDER BY id FOR SHARE`,
    [tenantId, axisIds],
  );
  if (open.length !== axisIds.length) throw new ConflictException(PREFLIGHT_STALE);
  // New values go last in their dimension, in file order: positions after the dimension's highest.
  const inserted: Array<{ id: string; axis_id: string; name: string }> = await manager.query(
    `INSERT INTO analytics_categories (tenant_id, axis_id, name, status, sort_order)
     SELECT $1, n.axis_id, n.name, 'enabled'::status_state,
            coalesce((SELECT max(c.sort_order) FROM analytics_categories c WHERE c.tenant_id = $1 AND c.axis_id = n.axis_id), 0)
              + row_number() OVER (PARTITION BY n.axis_id ORDER BY n.ord)
       FROM unnest($2::uuid[], $3::text[]) WITH ORDINALITY AS n(axis_id, name, ord)
     ON CONFLICT (tenant_id, axis_id, lower(name)) DO NOTHING
     RETURNING id::text AS id, axis_id::text AS axis_id, name`,
    [tenantId, rows.map((row) => row.axisId), rows.map((row) => row.name)],
  );
  const found: Array<{ id: string; code: string; name: string }> = await manager.query(
    `SELECT c.id::text AS id, ax.code, c.name
       FROM analytics_categories c
       JOIN analytics_axes ax ON ax.tenant_id = c.tenant_id AND ax.id = c.axis_id
      WHERE c.tenant_id = $1 AND ax.code = ANY($2::text[]) AND lower(c.name) = ANY($3::text[])`,
    [tenantId, rows.map((row) => row.code), rows.map((row) => row.name.toLowerCase())],
  );
  for (const row of found) ids.set(`value:${row.code}:${row.name.toLowerCase()}`, row.id);
  const codeOf = new Map(axes.map((axis) => [axis.id, axis.code]));
  for (const row of inserted) {
    audits.push({
      table: 'analytics_categories',
      recordId: row.id,
      action: 'create',
      before: null,
      after: { id: row.id, axis_id: row.axis_id, name: row.name, code: codeOf.get(row.axis_id) ?? null },
    });
  }
  return ids;
}

/** One statement for the operation rows and the rows this load created. */
async function insertAudits(manager: EntityManager, userId: string | null, rows: AuditRow[], source?: BudgetFileSource): Promise<void> {
  if (rows.length === 0) return;
  await manager.query(
    `INSERT INTO audit_log (table_name, record_id, action, before_json, after_json, user_id, source, source_ref, parent_table, parent_id, created_at)
     SELECT t.table_name, t.record_id, t.action,
            CASE WHEN t.before_json IS NULL THEN NULL ELSE t.before_json::jsonb END,
            t.after_json::jsonb, $4, $9::text, $10::text, t.parent_table, t.parent_id, clock_timestamp()
       FROM unnest($1::text[], $2::uuid[], $3::text[], $5::text[], $6::text[], $7::text[], $8::uuid[])
         AS t(table_name, record_id, action, before_json, after_json, parent_table, parent_id)`,
    [
      rows.map((row) => row.table),
      rows.map((row) => row.recordId),
      rows.map((row) => row.action),
      userId,
      rows.map((row) => (row.before == null ? null : JSON.stringify(row.before))),
      rows.map((row) => JSON.stringify(row.after)),
      rows.map((row) => row.parent?.table ?? null),
      rows.map((row) => row.parent?.id ?? null),
      source?.source ?? 'budget_file',
      source?.sourceRef ?? null,
    ],
  );
  // The lines whose history shows these rows take their date, one statement (`audit/record-dating.ts`).
  await dateHistoryRecords(manager, rows);
}
