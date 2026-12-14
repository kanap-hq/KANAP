import type { ProjectReader } from '../budget-list/budget-projects';
import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { languageOf, parseDateOrder, parseDecimalMark } from '../../common/csv-sheet';
import { CurrencySettingsService } from '../../currency/currency-settings.service';
import { readBudgetColumns } from '../../budget-columns/budget-columns.util';
import { readBudgetLineMeta } from '../item-meta';
import { type BudgetNature } from '../budget-nature';
import type { ExportFileFormat } from '../../common/xlsx';
import { buildBudgetExport, parseAmountYears, parseDetail, parseFileColumns, shownFileColumns, writeBudgetFile } from './export-file';
import { importBudgetFile, BudgetFileAudit, BudgetFileFreeze, BudgetFileImportResult, BudgetFileLineServices, BudgetFileSource, parseBudgetSnapshot } from './import-file';
import { readBudgetCsv } from './interpret';
import { loadExportLines, loadFileDimensions } from './load';
import { checkBudgetFile } from './check';
import { buildPreflight, changedSinceText } from './preflight';
import { isLimitedTransaction } from '../../data-access/line-write-checks';
import { BudgetFileMatchOptions, BudgetFileReport, BudgetFileExportScope, BudgetFileScope, emptyCatalog } from './types';

/**
 * The switches of a check or a load: the file's reading, the "Create missing suppliers" option, and
 * the person's choices and Kad's proposals (`matching`), which the load replays as the check followed them.
 */
export interface BudgetFileOptions {
  language: unknown;
  dateOrder: unknown;
  decimalMark?: unknown;
  createSuppliers: boolean;
  canCreateSuppliers: boolean;
  /** Whether the person reads the suppliers' and the companies' lists: the check names them as candidates only then (absent: not read). */
  canReadSuppliers?: boolean;
  canReadCompanies?: boolean;
  matching?: BudgetFileMatchOptions;
}

const LEVEL_RANK: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };

type CallerRights = { isAdmin?: boolean; permissions?: Record<string, string> } | null | undefined;

/** Creating a supplier is the suppliers member level, the same as POST /suppliers. */
export function canCreateSuppliers(ctx: CallerRights): boolean {
  if (ctx?.isAdmin) return true;
  return (LEVEL_RANK[ctx?.permissions?.suppliers ?? ''] ?? 0) >= LEVEL_RANK.member;
}

/**
 * The lists whose names the check may give as the closest names of a value nothing matched: the
 * suppliers and the companies, at the reader level of their module, as GET /suppliers and GET /companies.
 */
export function readableLists(ctx: CallerRights): { canReadSuppliers: boolean; canReadCompanies: boolean } {
  const reads = (resource: string) => !!ctx?.isAdmin || (LEVEL_RANK[ctx?.permissions?.[resource] ?? ''] ?? 0) >= LEVEL_RANK.reader;
  return { canReadSuppliers: reads('suppliers'), canReadCompanies: reads('companies') };
}

/** An exported budget file: its name, type and content, and how many lines it holds. */
export interface BudgetFileExport<C extends string | Buffer = string | Buffer> {
  filename: string;
  contentType: string;
  content: C;
  rows: number;
  dataAccessLimited: boolean;
}

type BudgetFileExportOptions = { language: unknown; amountYears: unknown; columns: unknown; detail: unknown };

export interface BudgetFileCaller {
  manager: EntityManager;
  tenantId: string;
  userId: string | null;
  projects?: ProjectReader;
}

/**
 * The budget file: read, match, preflight, export, and the load.
 * The import route calls `analyzeAfterLargeImport` last and does not query
 * after that call.
 */
@Injectable()
export class BudgetFileService {
  constructor(private readonly currencySettings: CurrencySettingsService) {}

  async preflight(
    scope: BudgetFileScope,
    file: Buffer,
    caller: BudgetFileCaller,
    options: BudgetFileOptions,
  ): Promise<BudgetFileReport> {
    const manager = requireManager(caller.manager);
    const language = await languageOf(manager, caller.tenantId, caller.userId, options.language);
    const dateOrder = parseDateOrder(options.dateOrder);
    const decimalMark = parseDecimalMark(options.decimalMark);
    const dimensions = await loadFileDimensions(manager, caller.tenantId);
    const read = await readBudgetCsv(file, {
      language, dimensionCodes: dimensions.map((dimension) => dimension.code), dateOrder, decimalMark,
    });
    const currentYear = new Date().getFullYear();
    if (read.fileErrors.length > 0 || read.headerErrors.length > 0) {
      return buildPreflight({
        scope, read, catalog: emptyCatalog(),
        stored: [], names: [], createSuppliers: false, canCreateSuppliers: false, currentYear, labels: {},
      });
    }
    const settings = await this.currencySettings.getSettings(caller.tenantId, { manager });
    // A limited person's file follows the line rules, row by row (planning/data-scoped-access §4.2).
    const { report, stored } = await checkBudgetFile(manager, caller.tenantId, {
      scope,
      read,
      language,
      createSuppliers: options.createSuppliers,
      canCreateSuppliers: options.canCreateSuppliers,
      canReadSuppliers: options.canReadSuppliers,
      canReadCompanies: options.canReadCompanies,
      currentYear,
      matching: options.matching,
      allowedCurrencies: settings.allowedCurrencies,
    });
    const natureOf = new Map(stored.map((line) => [line.id, line.nature]));
    await nameChanges(manager, natureOf, caller.tenantId, report);
    return report;
  }

  /** CSV unless `format` is `xlsx` (one sheet, `budget`). The language writes the token in both, and the CSV's separator, decimals and days. */
  exportFile(
    scope: BudgetFileExportScope,
    ids: readonly string[],
    caller: BudgetFileCaller,
    options: BudgetFileExportOptions & { format?: 'csv' },
  ): Promise<BudgetFileExport<string>>;
  exportFile(
    scope: BudgetFileExportScope,
    ids: readonly string[],
    caller: BudgetFileCaller,
    options: BudgetFileExportOptions & { format: ExportFileFormat },
  ): Promise<BudgetFileExport>;
  async exportFile(
    scope: BudgetFileExportScope,
    ids: readonly string[],
    caller: BudgetFileCaller,
    options: BudgetFileExportOptions & { format?: ExportFileFormat },
  ): Promise<BudgetFileExport> {
    const manager = requireManager(caller.manager);
    const language = await languageOf(manager, caller.tenantId, caller.userId, options.language);
    const currentYear = new Date().getFullYear();
    const settings = await readBudgetColumns(manager, caller.tenantId);
    const columns = parseFileColumns(options.columns, shownFileColumns(settings.enabled));
    const years = parseAmountYears(options.amountYears, currentYear);
    const detail = parseDetail(options.detail);
    // The lines of the source list (one nature or explicitly both), each with its nature cell, read
    // under the person's policies: a limited person's file holds the lines they read, whole.
    const loaded = await loadExportLines(manager, scope, caller.tenantId, ids, await caller.projects?.(manager, caller.tenantId));
    const built = buildBudgetExport({
      language, years, columns, detail, lines: loaded.lines, dimensions: loaded.dimensions,
    });
    return {
      ...writeBudgetFile(built, language, options.format ?? 'csv'),
      rows: built.rows.length,
      // The routes say it in the `X-Data-Access` header ("Calculated on your access").
      dataAccessLimited: await isLimitedTransaction(manager),
    };
  }

  /**
   * The load. `deps` are the item service of each nature, the audit log and
   * the freeze check, and Kad's card when the load is Kad's (`source`, the source of every
   * history row). The caller runs `analyzeAfterLargeImport` on the result
   * and does not query after that.
   */
  async importFile(
    scope: BudgetFileScope,
    file: Buffer,
    snapshot: unknown,
    caller: BudgetFileCaller,
    options: BudgetFileOptions,
    deps: { items: BudgetFileLineServices; audit: BudgetFileAudit; freeze: BudgetFileFreeze; source?: BudgetFileSource },
  ): Promise<BudgetFileImportResult> {
    const manager = requireManager(caller.manager);
    const language = await languageOf(manager, caller.tenantId, caller.userId, options.language);
    const dateOrder = parseDateOrder(options.dateOrder);
    const decimalMark = parseDecimalMark(options.decimalMark);
    const settings = await this.currencySettings.getSettings(caller.tenantId, { manager });
    return importBudgetFile({
      scope,
      file,
      snapshot: parseBudgetSnapshot(snapshot),
      manager,
      tenantId: caller.tenantId,
      userId: caller.userId,
      language,
      dateOrder,
      decimalMark,
      createSuppliers: options.createSuppliers,
      canCreateSuppliers: options.canCreateSuppliers,
      canReadSuppliers: options.canReadSuppliers,
      canReadCompanies: options.canReadCompanies,
      matching: options.matching,
      allowedCurrencies: settings.allowedCurrencies,
      items: deps.items,
      audit: deps.audit,
      freeze: deps.freeze,
      source: deps.source,
    });
  }
}

async function nameChanges(manager: EntityManager, natureOf: Map<string, BudgetNature>, tenantId: string, report: BudgetFileReport): Promise<void> {
  for (const entry of report.changedSinceExport) {
    const nature = natureOf.get(entry.id);
    if (!nature) continue;
    const meta = await readBudgetLineMeta(manager, nature, tenantId, entry.id);
    if (!meta) continue;
    const candidates: Array<{ by: string | null; at: string | null }> = [];
    if (entry.rowMismatch) candidates.push(person(meta.changed_by, meta.changed_at));
    for (const year of entry.years) {
      const version = meta.versions.find((item) => item.budget_year === year);
      candidates.push(version ? person(version.changed_by, version.changed_at) : { by: null, at: null });
    }
    let best = { by: null as string | null, at: null as string | null };
    for (const candidate of candidates) {
      if (candidate.at && (!best.at || candidate.at > best.at)) best = candidate;
    }
    if (!best.at) {
      const named = candidates.find((candidate) => candidate.by);
      if (named) best = named;
    }
    entry.by = best.by;
    entry.at = best.at;
    entry.message = changedSinceText(entry.itemNumber, best.by, best.at);
  }
}

function person(author: { name: string | null } | null, at: string | null): { by: string | null; at: string | null } {
  return { by: author?.name || null, at };
}

function requireManager(manager: EntityManager | undefined): EntityManager {
  if (!manager) throw new InternalServerErrorException('The budget file needs the request transaction.');
  return manager;
}
