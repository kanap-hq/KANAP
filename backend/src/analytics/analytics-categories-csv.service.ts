import { Injectable } from '@nestjs/common';
import { resolveLifecycleState, StatusState } from '../common/status';
import {
  cellOf,
  cellText,
  clearedValueCount,
  clearRefusals,
  clearsEndOfValidity,
  endOfValidityToCheck,
  lifecycleConflictError,
  type CsvDataRow,
  CsvDateOrder,
  CsvImportMode,
  CsvLanguage,
  DecimalMark,
  endOfValidityOf,
  keepStoredEndOfValidity,
  ImportReportError,
  keepsStoredValue,
  MasterDataFileRead,
  MasterDataImportResult,
  readMasterDataFile,
  rowError,
  rowProblemErrors,
  textCellError,
  listedUpdates,
  readImportCell,
  rowChanges,
  type ImportUpdate,
} from '../common/csv-sheet';
import { csvItemLifecycle, csvLifecycleConflict } from '../spend/item-write.util';
import { ANALYTICS_NAME_MAX, AnalyticsContext, normalizeAnalyticsDescription, normalizeAnalyticsName } from './analytics-context';
import {
  ANALYTICS_CSV_PREFIX,
  ANALYTICS_VALUE_ORDER_SQL,
  AnalyticsAxisInfo,
  analyticsAxisPhrase,
  analyticsAxisSubject,
  isAxisActive,
  loadAnalyticsAxes,
} from './analytics-axes.util';
import {
  AnalyticsCategoriesService,
  AnalyticsCategoryValues,
  categoryValuesEqual,
  StoredAnalyticsCategory,
  valueAppliesToConflict,
} from './analytics-categories.service';
import { AXIS_APPLIES_TO, AxisAppliesTo } from './analytics-axis.entity';
import {
  AnalyticsLinkedValuesService,
  LinkedFieldRow,
  LinkedRunBuild,
  LinkedValueRow,
  linkedTargetProblem,
  linkedValuesOf,
  listLinkedFields,
  parseLinkedRunBuild,
} from './analytics-linked-values.service';
import { FiledNames, ImportTargets, matchedNameWarning, sharedTargetError } from '../common/import-targets';
import { foldKey } from '../common/name-matching';
import { uploadedBytes } from '../common/upload';
import { endOfValidityDay, ListExportCell, ListExportFile, writeListExport } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';

export const ANALYTICS_VALUE_CSV_HEADERS = ['axis_code', 'name', 'description', 'status', 'disabled_at', 'applies_to'] as const;
/** The Run or build column of the values file, named as the budget file names it. */
export const ANALYTICS_VALUE_RUN_BUILD_COLUMN = 'run_build';

/**
 * A linked-value column of the values file: `run_build`, or `analytics:<code>` of the dimension a
 * field fills, as the budget file names its dimension columns. A cell holds the value's linked value
 * (`run` or `build`, or a value of that dimension by its name).
 */
export interface LinkedValueColumn {
  column: string;
  field: LinkedFieldRow;
}

/**
 * The linked-value columns of the fields declared by the dimensions `axisIds` (every dimension when
 * absent), in the order of the fields: Run or build first, then the dimensions filled in their order.
 */
export function linkedValueColumns(
  fields: readonly LinkedFieldRow[],
  axes: readonly Pick<AnalyticsAxisInfo, 'id' | 'code'>[],
  axisIds?: ReadonlySet<string>,
): LinkedValueColumn[] {
  const codeById = new Map(axes.map((axis) => [axis.id, axis.code]));
  return fields
    .filter((field) => !axisIds || axisIds.has(field.axis_id))
    .flatMap((field) => {
      if (field.field === 'run_build') return [{ column: ANALYTICS_VALUE_RUN_BUILD_COLUMN, field }];
      const code = field.target_axis_id ? codeById.get(field.target_axis_id) : undefined;
      return code ? [{ column: `analytics:${code}`, field }] : [];
    });
}

/** Every linked-value column of the tenant's file, for its template and for Kad's import. */
export async function tenantLinkedValueColumns(ctx: Pick<AnalyticsContext, 'manager' | 'tenantId'>): Promise<LinkedValueColumn[]> {
  const fields = await listLinkedFields(ctx);
  return fields.length > 0 ? linkedValueColumns(fields, await loadAnalyticsAxes(ctx.manager, ctx.tenantId)) : [];
}

/** A value's cell for a linked-value column: its Run or build, or its linked value's name; blank without one. */
function linkedValueCell(links: readonly LinkedValueRow[] | undefined, column: LinkedValueColumn): string {
  const link = links?.find((row) => row.field_id === column.field.id);
  if (!link) return '';
  return (column.field.field === 'run_build' ? link.run_build : link.target_category_name) ?? '';
}

/** A linked-value cell as the row writes it: `-` removes the linked value, a text sets it; null keeps it. */
type LinkCell = { kind: 'clear' } | { kind: 'value'; text: string };

function linkCellOf(row: Parameters<typeof cellOf>[0], column: string, mode: CsvImportMode): LinkCell | null {
  if (mode === 'replace') {
    const text = cellOf(row, column);
    return text ? { kind: 'value', text } : { kind: 'clear' };
  }
  const cell = readImportCell(row.cells[column]);
  return cell.kind === 'blank' ? null : cell;
}

/** A value of the file or of the workspace, as a linked value names it. */
interface LinkTarget {
  stored: StoredAnalyticsCategory | null;
  row: ParsedRow | null;
}

/** A linked value the row writes: removed, Run or build, or a value of the dimension the field fills. */
type LinkChange =
  | { field: LinkedFieldRow; clear: true }
  | { field: LinkedFieldRow; runBuild: LinkedRunBuild }
  | { field: LinkedFieldRow; target: LinkTarget };
/**
 * The dimension and the name are required: a row finds its value by its name, in the dimension of
 * `axis_code`. Another absent column keeps what is stored (a new value gets the default).
 */
const KEY_HEADERS = [['axis_code', 'name']] as const;

/** An `applies_to` cell: '' is null (OPEX and CAPEX lines), undefined an invalid value. */
function csvAppliesTo(raw: string): AxisAppliesTo | null | undefined {
  const text = raw.trim().toLowerCase();
  if (text === '') return null;
  return (AXIS_APPLIES_TO as readonly string[]).includes(text) ? (text as AxisAppliesTo) : undefined;
}

/** The import's answer (`MasterDataImportResult`), which always counts the unchanged rows. */
export interface AnalyticsValueImportResult extends MasterDataImportResult {
  unchanged: number;
}

interface ParsedRow {
  line: number;
  raw: CsvDataRow;
  existing: StoredAnalyticsCategory | null;
  axisName: string;
  values: AnalyticsCategoryValues;
  /** The dimension when it is disabled: the row may change nothing. */
  disabledAxis: { name: string } | null;
  /** The row's filled linked-value cells, then what they change (checked once every row is read). */
  cells: Array<{ column: string; cell: LinkCell }>;
  links: LinkChange[];
}

/**
 * The values (analytics categories) of every dimension in one file:
 * `axis_code;name;description;status;disabled_at;applies_to`, then the linked-value columns of the
 * fields the dimensions declare (`linkedValueColumns`). Rows match on (dimension, name) case-insensitively. Dimensions themselves, and the
 * fields they fill, are declared on the page (no dimensions file).
 *
 * A linked value is written in two steps in the import's transaction: every value first, then the
 * linked values, so a row may name a value created further down. Each is written by the linked
 * values service (`setValueLink`, `clearValueLink`), its rules and its history; the check before
 * the load applies the same rules (`parseLinkedRunBuild`, `linkedTargetProblem`) to every row.
 */
@Injectable()
export class AnalyticsCategoriesCsvService {
  constructor(
    private readonly categories: AnalyticsCategoriesService,
    private readonly linked: AnalyticsLinkedValuesService,
  ) {}

  async exportCsv<F extends ExportFileFormat = 'csv'>(
    scope: 'data' | 'template',
    ctx: AnalyticsContext,
    language: CsvLanguage = 'en',
    listQuery?: Record<string, unknown>,
    format: F = 'csv' as F,
  ): Promise<ListExportFile<F>> {
    const headers: string[] = [...ANALYTICS_VALUE_CSV_HEADERS];
    const rows: ListExportCell[][] = [];
    const axes = await loadAnalyticsAxes(ctx.manager, ctx.tenantId);
    const fields = await listLinkedFields(ctx);
    if (scope === 'template') headers.push(...linkedValueColumns(fields, axes).map((column) => column.column));
    if (scope === 'data') {
      const order = new Map(axes.map((axis, index) => [axis.id, index]));
      const codeById = new Map(axes.map((axis) => [axis.id, axis.code]));
      // The dimensions in their order, each dimension's values in theirs (a stable sort keeps the latter).
      let values: StoredAnalyticsCategory[] = await ctx.manager.query(
        `SELECT * FROM analytics_categories c WHERE c.tenant_id = $1 ORDER BY ${ANALYTICS_VALUE_ORDER_SQL}`,
        [ctx.tenantId],
      );
      if (listQuery) {
        // What the list shows (its search, filters, scope and sort), in its order.
        const byId = new Map(values.map((value) => [value.id, value]));
        const { items } = await this.categories.list(listQuery, { ...ctx, exportAll: true });
        values = items.map((item) => byId.get(item.id)!).filter(Boolean);
      } else {
        values.sort((a, b) => (order.get(a.axis_id) ?? 0) - (order.get(b.axis_id) ?? 0));
      }
      // The linked-value columns of the dimensions exported; a value whose dimension does not fill one leaves it blank.
      const columns = linkedValueColumns(fields, axes, new Set(values.map((value) => value.axis_id)));
      headers.push(...columns.map((column) => column.column));
      const links = columns.length > 0 ? await linkedValuesOf(ctx, values.map((value) => value.id)) : new Map<string, LinkedValueRow[]>();
      for (const value of values) {
        rows.push([
          codeById.get(value.axis_id) ?? '',
          value.name,
          value.description ?? '',
          isAxisActive(value) ? StatusState.ENABLED : StatusState.DISABLED,
          endOfValidityDay(value.disabled_at),
          value.applies_to ?? '',
          ...columns.map((column) => linkedValueCell(links.get(value.id), column)),
        ]);
      }
    }
    return writeListExport({
      format,
      language,
      filename: scope === 'template' ? 'analytics_values_template.csv' : 'analytics_values.csv',
      sheetNames: { en: 'Analytics values', fr: 'Valeurs analytiques', de: 'Analysewerte', es: 'Valores analíticos' },
      headers,
      rows,
    });
  }

  /**
   * Upsert by (dimension, name). The whole file is checked before any write;
   * nothing is written unless it is clean, and a row identical to the stored
   * value is counted unchanged and writes nothing (no audit row).
   */
  async importCsv(
    {
      file,
      dryRun,
      language,
      dateOrder,
      decimalMark,
      mode = 'replace',
    }: {
      file: Express.Multer.File;
      dryRun: boolean;
      language?: CsvLanguage;
      dateOrder?: CsvDateOrder;
      decimalMark?: DecimalMark;
      /**
       * What a row does to a value it updates (`CsvImportMode`); without it, `replace`. The
       * dimension code is part of the key.
       */
      mode?: CsvImportMode;
    },
    ctx: AnalyticsContext,
  ): Promise<AnalyticsValueImportResult> {
    // Every dimension's `analytics:<code>` column is read: a filled cell of a field the row's dimension does not fill is a row error.
    const headerAxes = await loadAnalyticsAxes(ctx.manager, ctx.tenantId);
    const read = await this.parseFile(file, language ?? 'en', dateOrder, decimalMark, headerAxes.map((axis) => axis.code));
    const failed = (errors: AnalyticsValueImportResult['errors'], total = 0): AnalyticsValueImportResult => ({
      ok: false, dryRun, total, inserted: 0, updated: 0, unchanged: 0, errors,
      ignoredColumns: read.ignoredColumns, notices: read.notices,
    });
    if (read.headerError) return failed([read.headerError]);
    const { rows } = read;
    // An absent column is not a blank cell: it keeps what is stored, as it always has.
    const has = (header: string) => read.present.includes(header);
    const linkColumns = read.present.filter((column) => column === ANALYTICS_VALUE_RUN_BUILD_COLUMN || column.startsWith('analytics:'));

    const axisByCode = new Map(headerAxes.map((axis) => [axis.code.toLowerCase(), axis]));
    const stored: StoredAnalyticsCategory[] = await ctx.manager.query(
      `SELECT * FROM analytics_categories WHERE tenant_id = $1`,
      [ctx.tenantId],
    );
    const targets = new ImportTargets(stored, (row) => row.name, (row) => row.axis_id);

    const errors: AnalyticsValueImportResult['errors'] = [];
    const parsedRows: ParsedRow[] = [];
    // The stored values the rows clear with `-` (a `-` on an empty value is not counted).
    let cleared = 0;
    // Rows whose name matched a stored value written in another case or with other spaces.
    const warnings: ImportReportError[] = [];
    // A value takes one row: its name again in its dimension, spaces and case aside, is refused.
    const filedNames = new FiledNames();
    rows.forEach((raw) => {
      // The physical line Excel shows, blank lines included.
      const line = raw.line;
      const rowErrors: ImportReportError[] = rowProblemErrors(raw, ['disabled_at']);
      // `-` cannot clear the keys or the status (D21 of 26.11.9). It clears the end of validity: the
      // value is active again.
      const refusals = clearRefusals(raw, ['axis_code', 'name', 'status'], mode);
      if (refusals.length > 0) {
        errors.push(...rowErrors, ...refusals);
        return;
      }

      const code = cellOf(raw, 'axis_code');
      let axisId: string | null = null;
      let axisName: string | null = null;
      let axisAppliesTo: AxisAppliesTo | null = null;
      // A disabled dimension's rows are checked once the row is resolved: unchanged ones pass (a re-imported export).
      let disabledAxis: { name: string } | null = null;
      if (!code) rowErrors.push(rowError(line, 'axis_code', 'CSV_VALUE_REQUIRED', 'Name the dimension of the value in axis_code.'));
      else {
        const axis = axisByCode.get(code.toLowerCase());
        if (!axis) rowErrors.push(rowError(line, 'axis_code', 'CSV_REFERENCE_NOT_FOUND', `Unknown dimension '${code}'.`, { value: code }));
        else {
          axisId = axis.id;
          axisName = axis.name;
          axisAppliesTo = axis.applies_to;
          if (axis.status !== 'enabled') disabledAxis = axis;
        }
      }

      let name: string | undefined;
      try {
        name = normalizeAnalyticsName(cellOf(raw, 'name'));
      } catch (err) {
        rowErrors.push(textCellError(line, 'name', cellOf(raw, 'name'), ANALYTICS_NAME_MAX, (err as Error).message));
      }
      const target = axisId !== null && name ? targets.find(name, axisId) : { kind: 'none' as const };
      if (name && (axisId !== null || !code)) {
        const firstLine = filedNames.repeats(name, line, target.kind === 'one' && target.exact ? target.row.id : null, axisId ?? undefined);
        if (firstLine !== undefined) rowErrors.push(rowError(line, 'name', 'CSV_DUPLICATE_KEY', `${name} is already on row ${firstLine}.`, { columns: 'axis_code, name', firstRow: firstLine }));
      }
      if (target.kind === 'many') rowErrors.push(sharedTargetError(line, 'name', name!, target.rows.map(() => null)));
      const existing = target.kind === 'one' ? target.row : null;

      const statusRaw = has('status') ? cellOf(raw, 'status').toLowerCase() : '';
      if (statusRaw && statusRaw !== StatusState.ENABLED && statusRaw !== StatusState.DISABLED) {
        rowErrors.push(rowError(line, 'status', 'CSV_ENUM_INVALID', `Invalid status '${cellOf(raw, 'status')}'. Use 'enabled' or 'disabled'.`, { value: cellOf(raw, 'status'), allowed: 'enabled, disabled' }));
      }
      const status = statusRaw === StatusState.ENABLED || statusRaw === StatusState.DISABLED ? statusRaw : null;
      const disabledAtRaw = has('disabled_at') ? cellOf(raw, 'disabled_at') : '';
      const clearsEnd = clearsEndOfValidity(raw, mode);
      let disabledAt: Date | null = null;
      if (disabledAtRaw && !clearsEnd) {
        // A bare day at noon UTC, a full ISO timestamp kept; an unreadable cell is a row error.
        // The stored end of validity's day keeps its time of day: the export writes the day only.
        const end = endOfValidityOf(raw, 'disabled_at');
        if (end.error) rowErrors.push(rowError(line, 'disabled_at', 'CSV_DATE_INVALID', end.error, { value: disabledAtRaw }));
        else disabledAt = keepStoredEndOfValidity(existing?.disabled_at, end.value);
      }
      const lifecycleConflict = lifecycleConflictError(line, status, csvLifecycleConflict(status, endOfValidityToCheck(disabledAt, clearsEnd)), clearsEnd);
      if (lifecycleConflict) rowErrors.push(lifecycleConflict);
      // An absent column keeps what is stored (null for a new value); a blank cell clears it, or
      // keeps it when the row completes the stored value.
      const keeps = (column: string) => !has(column) || (!!existing && keepsStoredValue(raw, read.present, column, mode));
      const appliesToRaw = has('applies_to') ? cellText(raw, 'applies_to', mode) : '';
      const appliesTo = keeps('applies_to') ? existing?.applies_to ?? null : csvAppliesTo(appliesToRaw);
      if (appliesTo === undefined) {
        rowErrors.push(rowError(line, 'applies_to', 'CSV_ENUM_INVALID', `Invalid applies_to '${appliesToRaw}'. Use 'opex', 'capex' or leave it empty.`, { value: appliesToRaw, allowed: 'opex, capex' }));
      } else {
        const conflict = axisName === null ? null : valueAppliesToConflict({ name: axisName, applies_to: axisAppliesTo }, appliesTo);
        if (conflict) rowErrors.push(dimensionError(line, 'applies_to', 'APPLIES_TO', conflict, { name: axisName! }, { nature: axisAppliesTo!.toUpperCase() }));
      }

      if (rowErrors.length > 0 || !name || axisName === null) {
        errors.push(...rowErrors);
        return;
      }
      // A blank or absent status or date: enabled for a new value, the stored one on an update (`csvItemLifecycle`).
      const next = csvItemLifecycle(status, disabledAt, !!existing);
      const lifecycle = resolveLifecycleState({
        currentDisabledAt: existing?.disabled_at ?? null,
        nextStatus: next.status,
        // `-` clears a stored end of validity.
        nextDisabledAt: existing && clearsEnd ? null : next.disabled_at,
      });
      const values: AnalyticsCategoryValues = {
        axis_id: axisId ?? '',
        // The name is the match key: another case or other spaces in the file refer to the stored value, it does not rename it.
        name: existing?.name ?? name,
        description: keeps('description')
          ? existing?.description ?? null
          : normalizeAnalyticsDescription(cellText(raw, 'description', mode)),
        applies_to: appliesTo ?? null,
        status: lifecycle.status,
        disabled_at: lifecycle.disabled_at,
      };
      // In a disabled dimension only a row that changes nothing is accepted: no new value, no edit
      // (its linked values included, `checkLinks`).
      if (disabledAxis && !(existing && categoryValuesEqual(existing, values))) {
        errors.push(dimensionError(line, 'axis_code', 'DISABLED', `${analyticsAxisSubject(disabledAxis)} is disabled. Enable it or leave it out.`, disabledAxis));
        return;
      }
      const matched = existing && name ? matchedNameWarning(line, 'name', name, existing.name) : null;
      if (matched) warnings.push(matched);
      cleared += clearedValueCount(existing, raw, mode, ['description', 'applies_to', 'disabled_at']);
      const cells = linkColumns.flatMap((column) => {
        const cell = linkCellOf(raw, column, mode);
        return cell ? [{ column, cell }] : [];
      });
      parsedRows.push({ line, raw, existing, axisName, values, disabledAxis, cells, links: [] });
    });
    cleared += await this.checkLinks(ctx, parsedRows, stored, filedNames, errors);
    if (errors.length > 0) return failed(namedDimensionColumns([...errors].sort((a, b) => a.row - b.row), axisByCode), rows.length);

    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    const updates: ImportUpdate[] = [];
    const toWrite: ParsedRow[] = [];
    for (const row of parsedRows) {
      if (!row.existing) inserted += 1;
      else if (categoryValuesEqual(row.existing, row.values) && row.links.length === 0) {
        unchanged += 1;
        continue;
      } else {
        updated += 1;
        updates.push({ row: row.line, ref: null, name: row.existing.name,
          changes: rowChanges(row.raw, row.existing, row.values, language ?? 'en', { untold: ['applies_to', 'status'], also: row.links.length > 0 ? row.cells.map(({ column }) => column) : [] }) });
      }
      toWrite.push(row);
    }
    if (!dryRun) {
      // The existing values first, in id order, before any write takes a dimension lock (`persist`):
      // the lock order of every value write, so a concurrent reorder never deadlocks with the import.
      await this.categories.lockValues(ctx, toWrite.flatMap((row) => (row.existing ? [row.existing.id] : [])));
      // Then every dimension `persist` will lock, in id order: a reorder of the dimensions locks
      // them all in that order, so an import spanning several dimensions never deadlocks with it.
      // A linked value write locks its value's dimension too (`setValueLink`).
      const axisIds = [...new Set(toWrite
        .filter((row) => !row.existing || row.values.applies_to !== null || row.links.length > 0)
        .map((row) => row.values.axis_id))];
      if (axisIds.length > 1) {
        await ctx.manager.query(
          `SELECT id FROM analytics_axes WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR SHARE`,
          [ctx.tenantId, axisIds],
        );
      }
      // The values first, then their linked values: a row may name a value created further down.
      const ids = new Map<ParsedRow, string>(parsedRows.flatMap((row) => (row.existing ? [[row, row.existing.id] as const] : [])));
      for (const row of toWrite) {
        if (row.existing && categoryValuesEqual(row.existing, row.values)) continue;
        ids.set(row, (await this.categories.persist(ctx, row.existing, row.values, { name: row.axisName })).id);
      }
      for (const row of toWrite) {
        const valueId = ids.get(row)!;
        for (const link of row.links) {
          if ('clear' in link) await this.linked.clearValueLink(valueId, link.field.id, ctx);
          else if ('runBuild' in link) await this.linked.setValueLink(valueId, link.field.id, { run_build: link.runBuild }, ctx);
          else {
            const targetId = link.target.row ? ids.get(link.target.row) : link.target.stored?.id;
            await this.linked.setValueLink(valueId, link.field.id, { target_category_id: targetId }, ctx);
          }
        }
      }
    }
    return { ok: true, dryRun, total: rows.length, inserted, updated, unchanged, cleared, errors: [], warnings, ...listedUpdates(updates), ignoredColumns: read.ignoredColumns, notices: read.notices };
  }

  /**
   * What each row's linked-value cells change, checked once every row is read (a row may name a
   * value created further down), with the rules of a linked value write: the row's dimension fills
   * the field, Run or build is `run` or `build`, the linked value is a value of the dimension filled
   * (stored or in the file) and active once the file is loaded. A cell that changes nothing passes,
   * a disabled linked value already held included, as an export imported back. Refusals go to
   * `errors`, named by row and column; answers how many stored linked values `-` removes.
   */
  private async checkLinks(
    ctx: AnalyticsContext,
    rows: ParsedRow[],
    stored: readonly StoredAnalyticsCategory[],
    filedNames: FiledNames,
    errors: ImportReportError[],
  ): Promise<number> {
    const filled = rows.filter((row) => row.cells.length > 0);
    if (filled.length === 0) return 0;
    const fields = await listLinkedFields(ctx);
    const axes = await loadAnalyticsAxes(ctx.manager, ctx.tenantId);
    const columns = linkedValueColumns(fields, axes);
    const current = await linkedValuesOf(ctx, filled.flatMap((row) => (row.existing ? [row.existing.id] : [])));
    // The values a cell may name, by dimension and name: the stored ones, as the file leaves them.
    const filed = new Map(rows.flatMap((row) => (row.existing ? [[row.existing.id, row] as const] : [])));
    const targets = new ImportTargets<{ name: string; axis_id: string; target: LinkTarget }>([
      ...stored.map((value) => ({ name: value.name, axis_id: value.axis_id, target: { stored: value, row: filed.get(value.id) ?? null } })),
      ...rows.filter((row) => !row.existing).map((row) => ({ name: row.values.name, axis_id: row.values.axis_id, target: { stored: null, row } })),
    ], (entry) => entry.name, (entry) => entry.axis_id);
    let cleared = 0;
    for (const row of filled) {
      const held = row.existing ? current.get(row.existing.id) ?? [] : [];
      for (const { column, cell } of row.cells) {
        const field = columns.find((entry) => entry.column === column && entry.field.axis_id === row.values.axis_id)?.field;
        if (!field) {
          if (cell.kind === 'value') {
            errors.push(dimensionError(row.line, column, 'NO_LINK',
              `${analyticsAxisSubject({ name: row.axisName })} does not fill this column. Leave the cell empty.`, { name: row.axisName }));
          }
          continue;
        }
        const link = held.find((entry) => entry.field_id === field.id);
        if (cell.kind === 'clear') {
          if (link?.run_build || link?.target_category_id) {
            row.links.push({ field, clear: true });
            cleared += 1;
          }
          continue;
        }
        if (field.field === 'run_build') {
          const runBuild = parseLinkedRunBuild(cell.text);
          if (!runBuild) {
            errors.push(rowError(row.line, column, 'CSV_ENUM_INVALID', `Invalid run_build '${cell.text}'. Use 'run' or 'build'.`, { value: cell.text, allowed: 'run, build' }));
          } else if (link?.run_build !== runBuild) row.links.push({ field, runBuild });
          continue;
        }
        const named = targets.find(cell.text, field.target_axis_id ?? '');
        if (named.kind === 'many') {
          errors.push(sharedTargetError(row.line, column, cell.text, named.rows.map(() => null)));
          continue;
        }
        const target = named.kind === 'one' ? named.row.target : undefined;
        // A value of the file refused on its own row is not refused again here.
        if (!target && filedNames.otherLine(cell.text, 0, field.target_axis_id ?? undefined) !== undefined) continue;
        if (target?.stored && target.stored.id === link?.target_category_id) continue;
        const problem = linkedTargetProblem(field, target ? target.row?.values ?? target.stored : null);
        if (problem === 'other_dimension') {
          errors.push(rowError(row.line, column, 'CSV_REFERENCE_NOT_FOUND',
            `'${cell.text}' is not a value of ${analyticsAxisPhrase({ name: field.target_axis_name! })}.`, { value: cell.text }));
        } else if (problem === 'inactive') {
          const name = target!.row?.values.name ?? target!.stored!.name;
          errors.push(rowError(row.line, column, 'CSV_REFERENCE_DISABLED', `${name} is disabled. Choose an active value.`, { value: name }));
        } else row.links.push({ field, target: target! });
      }
      if (row.links.length > 0 && row.disabledAxis) {
        errors.push(dimensionError(row.line, 'axis_code', 'DISABLED', `${analyticsAxisSubject(row.disabledAxis)} is disabled. Enable it or leave it out.`, row.disabledAxis));
      }
    }
    return cleared;
  }

  private parseFile(
    file: Express.Multer.File,
    language: CsvLanguage,
    dateOrder: CsvDateOrder | undefined,
    decimalMark: DecimalMark | undefined,
    dimensionCodes: readonly string[],
  ): Promise<MasterDataFileRead> {
    const buf = uploadedBytes(file);
    return readMasterDataFile({
      file: buf as Buffer,
      fields: [...ANALYTICS_VALUE_CSV_HEADERS, ANALYTICS_VALUE_RUN_BUILD_COLUMN],
      dimensions: dimensionCodes,
      dateFields: ['disabled_at'],
      keys: KEY_HEADERS,
      language,
      dateOrder,
      decimalMark,
    });
  }
}

/**
 * Every error of an `analytics:<code>` column carries that dimension's name (`columnName`): the
 * report names a column by its key, and a dimension's key is data no interface has an entry for.
 */
function namedDimensionColumns(
  errors: ImportReportError[],
  axes: ReadonlyMap<string, AnalyticsAxisInfo>,
): ImportReportError[] {
  return errors.map((error) => {
    const code = error.column?.startsWith(ANALYTICS_CSV_PREFIX)
      ? error.column.slice(ANALYTICS_CSV_PREFIX.length).toLowerCase()
      : null;
    const name = code ? axes.get(code)?.name?.trim() : '';
    return name ? { ...error, columnName: name } : error;
  });
}

/** A row error about the dimension itself: `CSV_DIMENSION_<suffix>` names it. */
function dimensionError(
  line: number,
  column: string,
  suffix: 'APPLIES_TO' | 'DISABLED' | 'NO_LINK',
  message: string,
  axis: { name: string },
  params: Record<string, string> = {},
): ImportReportError {
  return rowError(line, column, `CSV_DIMENSION_${suffix}`, message, { ...params, name: axis.name });
}
