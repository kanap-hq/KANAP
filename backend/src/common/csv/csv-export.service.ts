import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { formatCsvBoolean } from '../csv-sheet/boolean';
import { formatCsvDate, timeZoneHeader } from '../csv-sheet/date';
import { csvProfile } from '../csv-sheet/language';
import { CsvLanguage } from '../csv-sheet/types';
import { writeCsvHeader, writeCsvRows } from '../csv-sheet/write';
import { localDay } from '../csv-sheet/unchanged';
import { parseExportFormat, type ExportFileFormat } from '../xlsx/format';
import { writeXlsx, XLSX_CONTENT_TYPE, type XlsxCell } from '../xlsx/write';
import {
  ArrayStrategy,
  CsvEntityConfig,
  CsvExportContext,
  CsvExportResult,
  CsvFieldDefinition,
  CsvFieldType,
} from './csv-field.types';
import { CsvResolverService } from './csv-resolver.service';
import { numberedListHeader } from './csv-numbered-lists';

const CSV_FORMULA_TRIGGER = /^[=+\-@\t\r\n]|^\s+[=+\-@]/;
// A plain negative amount ("-1200.50", "-1200,5") or share ("-3,25%") is a number, not a formula.
// Prefixing it turns the cell into text, so a spreadsheet stops summing the column.
const CSV_PLAIN_NEGATIVE_NUMBER = /^-\d+(?:[.,]\d+)?%?$/;

export function neutralizeCsvFormulaValue(value: string): string {
  const text = String(value ?? '');
  if (!text) return '';
  if (CSV_FORMULA_TRIGGER.test(text) && !CSV_PLAIN_NEGATIVE_NUMBER.test(text)) {
    return `'${text}`;
  }
  return text;
}

/**
 * fast-csv `transform` that neutralises every string field of a row.
 *
 * Pass it to `format({ headers, delimiter, transform: neutralizeCsvRow })`. Neutralising
 * the whole row rather than hand-picked columns means a field added later to an export is
 * protected by default — picking columns per export is how the raw exporters came to be
 * unprotected while others were not.
 *
 * Non-string values (numbers, booleans, null, dates) pass through untouched, and array
 * rows are handled too, so it is safe to attach to any formatter.
 */
export function neutralizeCsvRow<T>(row: T): T {
  if (Array.isArray(row)) {
    return row.map((value) =>
      typeof value === 'string' ? neutralizeCsvFormulaValue(value) : value,
    ) as unknown as T;
  }
  if (row && typeof row === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
      out[key] = typeof value === 'string' ? neutralizeCsvFormulaValue(value) : value;
    }
    return out as unknown as T;
  }
  return row;
}

/**
 * Reverse of neutralizeCsvFormulaValue: strips the protective apostrophe an
 * export added in front of a formula-like value, so export -> import
 * round-trips cleanly. Only strips when the remainder is formula-like
 * (i.e. the apostrophe is ours, not user data).
 */
export function denormalizeCsvFormulaValue(value: string): string {
  const text = String(value ?? '');
  if (text.startsWith("'") && CSV_FORMULA_TRIGGER.test(text.slice(1))) {
    return text.slice(1);
  }
  return text;
}

/**
 * Row counterpart of denormalizeCsvFormulaValue, for the importers that parse their file
 * with fast-csv directly. Every exporter that carries `transform: neutralizeCsvRow` needs
 * it on its import side, otherwise re-importing an unmodified export stores the apostrophe.
 */
export function denormalizeCsvRow<T>(row: T): T {
  if (row && typeof row === 'object' && !Array.isArray(row)) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
      out[key] = typeof value === 'string' ? denormalizeCsvFormulaValue(value) : value;
    }
    return out as unknown as T;
  }
  return row;
}

export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';
const TEMPLATE_IS_CSV = 'An import template is a CSV file: format=xlsx is for the data export.';

/**
 * The `format` of a field-engine export (`parseExportFormat`: csv by default, xlsx, anything else
 * 400). An import template stays a CSV file: xlsx with `scope=template` answers 400.
 */
export function csvExportFormat(raw: unknown, scope: unknown): ExportFileFormat {
  const format = parseExportFormat(raw);
  if (format === 'xlsx' && scope === 'template') {
    throw new BadRequestException(TEMPLATE_IS_CSV);
  }
  return format;
}

/**
 * Export options
 */
export interface CsvExportOptions<F extends ExportFileFormat = 'csv'> {
  /** TypeORM EntityManager */
  manager: EntityManager;
  /** Tenant ID */
  tenantId: string;
  /** Export scope: 'template' returns only headers, 'data' returns all rows */
  scope?: 'template' | 'data';
  /** Selected fields to export (by csvColumn). If not provided, uses defaultExport fields */
  fields?: string[];
  /** Export preset name to use */
  preset?: string;
  /**
   * The screen language, as for every file of the shared layer: the separator, the days, the
   * decimal mark, yes or no and the headers a config translates (`headerLabels`) follow it.
   */
  language: CsvLanguage;
  /**
   * The zone the date-times (`zonedDateTime` fields) are written in, named in their header
   * (`detected_at (Europe/Paris)`): the exporting user's. UTC when not given.
   */
  timeZone?: string;
  /**
   * `csv` (default), or `xlsx`: the same columns, headers and order in one styled sheet named after
   * the list (`sheetNames`), the number and date fields as number and date cells, every other cell
   * the text the CSV writes. A template is CSV only.
   */
  format?: F;
}

/**
 * The day of a date field, `YYYY-MM-DD` when the value holds one. A Date is read in the server's
 * zone, as node-postgres builds it from a `date` column and as the import compares it: in UTC, a
 * server east of Greenwich would write the day before.
 */
function dayOf(rawValue: unknown): string {
  return rawValue instanceof Date ? localDay(rawValue) : String(rawValue).split('T')[0];
}

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Service for exporting entities to CSV format.
 *
 * Features:
 * - Declarative field configuration
 * - FK resolution (user emails, entity names)
 * - Array expansion to numbered columns
 * - UTF-8 BOM, separator, days, decimal mark and yes or no of the shared layer (`csv-sheet`)
 * - Template export (headers only)
 */
@Injectable()
export class CsvExportService {
  /** Default max items for array fields */
  private readonly DEFAULT_MAX_ITEMS = 4;

  constructor(private readonly resolver: CsvResolverService) {}

  /**
   * Export entities to CSV format.
   *
   * @param config - Entity CSV configuration
   * @param entities - Entities to export
   * @param opts - Export options
   * @returns Export result with filename, content, and metadata
   */
  async export<F extends ExportFileFormat = 'csv'>(
    config: CsvEntityConfig,
    entities: any[],
    opts: CsvExportOptions<F>,
  ): Promise<CsvExportResult<F>> {
    const warnings: string[] = [];
    const format: ExportFileFormat = opts.format ?? 'csv';
    if (format === 'xlsx' && opts.scope === 'template') {
      throw new BadRequestException(TEMPLATE_IS_CSV);
    }

    // Determine which fields to export
    const exportFields = this.selectExportFields(config, opts);

    // Build CSV headers from field definitions
    const columns = this.buildHeaders(config, exportFields, opts.language);
    // A date-time column names the zone of its cells after its header; the template names it too,
    // so a filled template is read in the zone its user typed.
    const timeZone = opts.timeZone ?? 'UTC';
    const zoned = new Set(exportFields.filter((f) => f.zonedDateTime).map((f) => f.csvColumn));
    const headerTextsOf = (list: typeof columns) => list.map(({ column, header }) => (zoned.has(column) ? timeZoneHeader(header, timeZone) : header));

    // Template export: return headers only, each numbered list with its declared columns.
    if (opts.scope === 'template') {
      return {
        filename: `${config.entityName}_template.csv`,
        contentType: CSV_CONTENT_TYPE,
        content: writeCsvHeader(opts.language, headerTextsOf(columns)),
        rows: 0,
        warnings: [],
      } as unknown as CsvExportResult<F>;
    }

    // Preload FK resolvers
    const resolverCache = await this.resolver.preloadResolvers(
      opts.tenantId,
      exportFields,
      opts.manager,
    );

    // Build reverse lookup maps for FK fields
    const reverseLookups = this.buildReverseLookups(exportFields, resolverCache);

    // Create export context
    const context: CsvExportContext = {
      tenantId: opts.tenantId,
      manager: opts.manager,
      resolverCache,
      language: opts.language,
      timeZone,
    };

    // Process relation handlers if any
    const relationData = new Map<string, Map<string, Record<string, string>>>();
    if (config.relationHandlers) {
      for (const handler of config.relationHandlers) {
        const handlerData = new Map<string, Record<string, string>>();
        for (const entity of entities) {
          const values = await handler.exportHandler(entity, context);
          handlerData.set(entity.id, values);
        }
        relationData.set(handler.name, handlerData);
      }
    }

    // Each numbered list gets as many columns as its longest list in the rows (`csv-numbered-lists.ts`).
    const lists = this.longerLists(config, exportFields, columns, entities, reverseLookups, context);
    const headerTexts = headerTextsOf(columns);
    const headerLine = writeCsvHeader(opts.language, headerTexts);

    // Generate CSV content: the shared layer quotes, guards formulas and picks the separator.
    const rows = entities.map((entity, index) => {
      const row = this.buildRow(entity, exportFields, reverseLookups, relationData, context);
      for (const { base, from, values } of lists) {
        values[index].forEach((value, i) => {
          if (i + 1 >= from) row[`${base}_${i + 1}`] = this.neutralizeFormulaValue(value);
        });
      }
      return columns.map(({ column }) => row[column] ?? '');
    });

    if (format === 'xlsx') {
      // The CSV in a workbook: the same cells, a number or a date where the field is one.
      const fieldOf = new Map(
        exportFields.filter((field) => !field.arrayIndex && field.arrayStrategy !== ArrayStrategy.NUMBERED_COLUMNS).map((field) => [field.csvColumn, field]),
      );
      const cells = rows.map((texts, rowIndex) =>
        columns.map(({ column }, index) => this.xlsxCell(entities[rowIndex], fieldOf.get(column), texts[index], context)),
      );
      return {
        filename: `${config.entityName}_export.xlsx`,
        contentType: XLSX_CONTENT_TYPE,
        content: writeXlsx({
          language: opts.language,
          sheets: [{ name: config.sheetNames?.[opts.language] ?? config.displayName, headers: headerTexts, rows: cells }],
        }),
        rows: entities.length,
        warnings,
      } as unknown as CsvExportResult<F>;
    }

    return {
      filename: `${config.entityName}_export.csv`,
      contentType: CSV_CONTENT_TYPE,
      content: headerLine + writeCsvRows({ language: opts.language, headers: headerTexts, rows }),
      rows: entities.length,
      warnings,
    } as unknown as CsvExportResult<F>;
  }

  /**
   * One cell of the workbook. A number field is a number cell and a date field a date cell, read from
   * the stored value; any other cell, and a value that is neither, is the text of the CSV (`text`,
   * formula-guarded already, guarded again by the writer). Empty stays empty.
   */
  private xlsxCell(entity: any, field: CsvFieldDefinition | undefined, text: string, context: CsvExportContext): XlsxCell {
    if (text === '') return null;
    if (!field || field.exportFn || (field.type !== CsvFieldType.NUMBER && field.type !== CsvFieldType.DATE)) return text;
    const rawValue = this.rawFieldValue(entity, field);
    if (rawValue === null || rawValue === undefined) return text;
    if (field.type === CsvFieldType.NUMBER) {
      if (typeof rawValue === 'number') return Number.isFinite(rawValue) ? { kind: 'number', value: rawValue } : text;
      const number = String(rawValue).trim();
      return PLAIN_NUMBER.test(number) ? { kind: 'number', value: Number(number) } : text;
    }
    const day = dayOf(rawValue);
    try {
      // The day the CSV wrote: a value the CSV could not read as a day stays its text.
      return formatCsvDate(day, context.language) === text ? { kind: 'date', iso: day } : text;
    } catch {
      return text;
    }
  }

  /**
   * Get field metadata for frontend display.
   */
  getFieldInfo(config: CsvEntityConfig): CsvFieldDefinition[] {
    return config.fields.filter((f) => f.exportable !== false || f.importable !== false);
  }

  /**
   * Select fields to export based on options.
   */
  private selectExportFields(
    config: CsvEntityConfig,
    opts: Pick<CsvExportOptions<ExportFileFormat>, 'scope' | 'preset' | 'fields'>,
  ): CsvFieldDefinition[] {
    // For template scope, use all importable fields (so users see what they can import)
    if (opts.scope === 'template') {
      return config.fields.filter((f) => f.importable !== false);
    }

    // Filter to exportable fields
    let fields = config.fields.filter((f) => f.exportable !== false);

    // Apply preset if specified
    if (opts.preset && config.exportPresets) {
      const preset = config.exportPresets.find((p) => p.name === opts.preset);
      if (preset) {
        const presetSet = new Set(preset.fields);
        fields = fields.filter((f) => presetSet.has(f.csvColumn));
      }
    }

    // Apply explicit field selection if specified
    if (opts.fields && opts.fields.length > 0) {
      const fieldSet = new Set(opts.fields);
      fields = fields.filter((f) => fieldSet.has(f.csvColumn));
    }

    // No preset and no explicit fields: return all exportable fields (truly full export)
    return fields;
  }

  /**
   * Build the columns of the file from field definitions, with their header in the file's
   * language when the config translates it. Expands array fields with numbered columns.
   */
  private buildHeaders(
    config: CsvEntityConfig,
    fields: CsvFieldDefinition[],
    language: CsvLanguage,
  ): Array<{ column: string; header: string }> {
    const columns: Array<{ column: string; header: string }> = [];
    const processedArrays = new Set<string>();

    for (const field of fields) {
      if (
        field.type === CsvFieldType.ARRAY &&
        field.arrayStrategy === ArrayStrategy.NUMBERED_COLUMNS
      ) {
        // Skip if we've already processed this array base
        const baseName = field.csvColumn.replace(/_\d+$/, '');
        if (processedArrays.has(baseName)) {
          continue;
        }
        processedArrays.add(baseName);

        // Generate numbered columns. Their headers stay technical: the import reads them by the
        // column name, and no translated alias is generated for a numbered column.
        const maxItems = field.maxItems ?? this.DEFAULT_MAX_ITEMS;
        for (let i = 1; i <= maxItems; i++) {
          const column = `${baseName}_${i}`;
          columns.push({ column, header: column });
        }
      } else if (!field.arrayIndex) {
        // Regular field (skip array index fields, they're generated above)
        columns.push({ column: field.csvColumn, header: this.headerOf(config, field, language) });
      }
    }

    return columns;
  }

  /**
   * The numbered lists of the export whose declared columns are all exported (`numberedLists`, and the
   * fields in numbered columns): when a row's list is longer, `columns` gets the further columns after
   * the list's last one, titled as the first (`numberedListHeader`). Each list with its values by row
   * and the first number its declared columns do not write.
   */
  private longerLists(
    config: CsvEntityConfig,
    fields: CsvFieldDefinition[],
    columns: Array<{ column: string; header: string }>,
    entities: any[],
    reverseLookups: Map<string, Map<string, string>>,
    context: CsvExportContext,
  ): Array<{ base: string; from: number; values: string[][] }> {
    const lists: Array<{ base: string; declared: number; values: (entity: any) => string[] }> = [];
    for (const list of config.numberedLists ?? []) {
      const declared = config.fields.filter((field) => new RegExp(`^${list.base}_\\d+$`).test(field.csvColumn)).length;
      lists.push({ base: list.base, declared, values: (entity) => list.values(entity, context) });
    }
    for (const field of fields) {
      if (field.type !== CsvFieldType.ARRAY || field.arrayStrategy !== ArrayStrategy.NUMBERED_COLUMNS) continue;
      const base = field.csvColumn.replace(/_\d+$/, '');
      if (lists.some((list) => list.base === base)) continue;
      const lookup = field.fkEntity ? reverseLookups.get(field.fkEntity) : undefined;
      lists.push({
        base,
        declared: field.maxItems ?? this.DEFAULT_MAX_ITEMS,
        values: (entity) => (Array.isArray(entity[field.entityProperty])
          ? entity[field.entityProperty].map((item: unknown) => (lookup ? lookup.get(item as string) ?? '' : String(item ?? '')))
          : []),
      });
    }
    const longer: Array<{ base: string; from: number; values: string[][] }> = [];
    for (const { base, declared, values } of lists) {
      const last = columns.findIndex(({ column }) => column === `${base}_${declared}`);
      const all = Array.from({ length: declared }, (_, i) => `${base}_${i + 1}`).every((name) => columns.some(({ column }) => column === name));
      if (last < 0 || !all) continue;
      const byRow = entities.map((entity) => values(entity));
      const longest = Math.max(declared, ...byRow.map((list) => list.length));
      if (longest === declared) continue;
      const further = Array.from({ length: longest - declared }, (_, i) => declared + i + 1)
        .map((n) => ({ column: `${base}_${n}`, header: numberedListHeader(config, base, n, context.language) }));
      columns.splice(last + 1, 0, ...further);
      longer.push({ base, from: declared + 1, values: byRow });
    }
    return longer;
  }

  /** The header of a field in `language`, or its technical column when the config translates none. */
  private headerOf(config: CsvEntityConfig, field: CsvFieldDefinition, language: CsvLanguage): string {
    return config.headerLabels?.[field.csvColumn]?.[language] ?? field.csvColumn;
  }

  /**
   * Build reverse lookup maps for FK resolution.
   */
  private buildReverseLookups(
    fields: CsvFieldDefinition[],
    resolverCache: Map<string, Map<string, any>>,
  ): Map<string, Map<string, string>> {
    const lookups = new Map<string, Map<string, string>>();

    for (const field of fields) {
      if (
        (field.type === CsvFieldType.FK_BY_EMAIL ||
          field.type === CsvFieldType.FK_BY_NAME ||
          field.type === CsvFieldType.FK_BY_CODE) &&
        field.fkEntity
      ) {
        if (!lookups.has(field.fkEntity)) {
          lookups.set(
            field.fkEntity,
            this.resolver.buildReverseLookup(field.fkEntity, resolverCache),
          );
        }
      }
    }

    return lookups;
  }

  /**
   * Build a CSV row from an entity.
   */
  private buildRow(
    entity: any,
    fields: CsvFieldDefinition[],
    reverseLookups: Map<string, Map<string, string>>,
    relationData: Map<string, Map<string, Record<string, string>>>,
    context: CsvExportContext,
  ): Record<string, string> {
    const row: Record<string, string> = {};
    const processedArrays = new Set<string>();

    for (const field of fields) {
      // Handle numbered column arrays
      if (
        field.type === CsvFieldType.ARRAY &&
        field.arrayStrategy === ArrayStrategy.NUMBERED_COLUMNS
      ) {
        const baseName = field.csvColumn.replace(/_\d+$/, '');
        if (processedArrays.has(baseName)) {
          continue;
        }
        processedArrays.add(baseName);

        this.expandArrayToColumns(entity, field, row, reverseLookups);
        continue;
      }

      // Skip array index fields (handled above)
      if (field.arrayIndex) {
        continue;
      }

      // Get field value
      const value = this.getFieldValue(entity, field, reverseLookups, relationData, context);
      row[field.csvColumn] = this.neutralizeFormulaValue(value);
    }

    return row;
  }

  /**
   * Expand an array field to numbered columns.
   */
  private expandArrayToColumns(
    entity: any,
    field: CsvFieldDefinition,
    row: Record<string, string>,
    reverseLookups: Map<string, Map<string, string>>,
  ): void {
    const baseName = field.csvColumn.replace(/_\d+$/, '');
    const maxItems = field.maxItems ?? this.DEFAULT_MAX_ITEMS;
    const arrayValue = entity[field.entityProperty];

    if (!Array.isArray(arrayValue)) {
      // Fill with empty values
      for (let i = 1; i <= maxItems; i++) {
        row[`${baseName}_${i}`] = '';
      }
      return;
    }

    // Fill the declared columns: the further ones are written by `longerLists`.
    for (let i = 1; i <= maxItems; i++) {
      const idx = i - 1;
      if (idx < arrayValue.length) {
        const itemValue = arrayValue[idx];

        // Resolve FK if needed
        if (field.fkEntity && reverseLookups.has(field.fkEntity)) {
          const lookup = reverseLookups.get(field.fkEntity)!;
          row[`${baseName}_${i}`] = this.neutralizeFormulaValue(lookup.get(itemValue) ?? '');
        } else {
          row[`${baseName}_${i}`] = this.neutralizeFormulaValue(String(itemValue ?? ''));
        }
      } else {
        row[`${baseName}_${i}`] = '';
      }
    }
  }

  /**
   * Get the value for a single field.
   */
  private getFieldValue(
    entity: any,
    field: CsvFieldDefinition,
    reverseLookups: Map<string, Map<string, string>>,
    relationData: Map<string, Map<string, Record<string, string>>>,
    context: CsvExportContext,
  ): string {
    // Computed fields, and fields that write their own cell (an incident's date-times)
    if (field.exportFn) {
      return field.exportFn(entity, context) ?? '';
    }

    const rawValue = this.rawFieldValue(entity, field);

    // Handle null/undefined
    if (rawValue === null || rawValue === undefined) {
      return '';
    }

    // Handle FK resolution
    if (
      (field.type === CsvFieldType.FK_BY_EMAIL ||
        field.type === CsvFieldType.FK_BY_NAME ||
        field.type === CsvFieldType.FK_BY_CODE) &&
      field.fkEntity
    ) {
      const lookup = reverseLookups.get(field.fkEntity);
      if (lookup) {
        return lookup.get(String(rawValue)) ?? '';
      }
    }

    // Handle arrays (comma-separated)
    if (field.type === CsvFieldType.ARRAY && field.arrayStrategy !== ArrayStrategy.NUMBERED_COLUMNS) {
      if (Array.isArray(rawValue)) {
        return rawValue.join(', ');
      }
    }

    // Handle JSON
    if (field.type === CsvFieldType.JSON) {
      return JSON.stringify(rawValue);
    }

    // Handle dates: the day, written the language's way
    if (field.type === CsvFieldType.DATE) {
      const day = dayOf(rawValue);
      try {
        return formatCsvDate(day, context.language);
      } catch {
        return day;
      }
    }

    // Handle numbers: the language's decimal mark, no thousands separator
    if (field.type === CsvFieldType.NUMBER) {
      const text = String(rawValue);
      return csvProfile(context.language).decimal === ',' && /^-?\d+\.\d+$/.test(text) ? text.replace('.', ',') : text;
    }

    // Handle booleans: yes or no in the language
    if (field.type === CsvFieldType.BOOLEAN) {
      return formatCsvBoolean(!!rawValue, context.language);
    }

    // Default: string conversion
    return String(rawValue);
  }

  /** The cells of one entity, by column, as the export writes them, for the fields of its own columns; for the changes an import lists. */
  textsOf(entity: any, fields: CsvFieldDefinition[], context: CsvExportContext): Record<string, string> {
    return this.buildRow(entity, fields, this.buildReverseLookups(fields, context.resolverCache), new Map(), context);
  }

  /** The stored value of a field: its property, followed into `nestedPath` when it has one. */
  private rawFieldValue(entity: any, field: CsvFieldDefinition): any {
    const rawValue = entity[field.entityProperty];
    // Handle nested paths (e.g., [0].type for ip_addresses[0].type)
    if (field.nestedPath && rawValue !== null && rawValue !== undefined) {
      return this.getNestedValue(rawValue, field.nestedPath);
    }
    return rawValue;
  }

  private neutralizeFormulaValue(value: string): string {
    return neutralizeCsvFormulaValue(value);
  }

  /**
   * Get a nested value from an object using dot notation.
   * Supports array index notation like [0].property
   */
  private getNestedValue(obj: any, path: string): any {
    // Parse path segments, handling array indices like [0]
    const segments: (string | number)[] = [];
    let i = 0;
    while (i < path.length) {
      if (path[i] === '[') {
        // Array index
        const endBracket = path.indexOf(']', i);
        if (endBracket === -1) break;
        const index = parseInt(path.substring(i + 1, endBracket), 10);
        segments.push(index);
        i = endBracket + 1;
        if (path[i] === '.') i++; // Skip dot after bracket
      } else {
        // Property name
        let end = path.indexOf('.', i);
        const bracketStart = path.indexOf('[', i);
        if (end === -1) end = path.length;
        if (bracketStart !== -1 && bracketStart < end) end = bracketStart;
        const prop = path.substring(i, end);
        if (prop) segments.push(prop);
        i = end;
        if (path[i] === '.') i++; // Skip dot
      }
    }

    let current = obj;
    for (const segment of segments) {
      if (current === null || current === undefined) {
        return null;
      }
      current = current[segment];
    }

    return current;
  }
}
