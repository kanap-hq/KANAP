import { BadRequestException, Injectable } from '@nestjs/common';
import { compareText } from '../common/list-sort';
import { resolveLifecycleState, StatusState } from '../common/status';
import {
  cellOf,
  cellText,
  clearedValueCount,
  clearRefusals,
  clearsEndOfValidity,
  CsvDataRow,
  CsvImportMode,
  CsvDateOrder,
  CsvLanguage,
  DecimalMark,
  endOfValidityOf,
  headerMismatchError,
  keepStoredEndOfValidity,
  keepsStoredValue,
  lifecycleConflictError,
  MasterDataFileRead,
  readMasterDataFile,
  ImportReportError,
  rowError,
  rowProblemErrors,
  textCellError,
  listedUpdates,
  rowChanges,
  type ImportUpdate,
} from '../common/csv-sheet';
import {
  CALENDAR_YEAR_MAX,
  CALENDAR_YEAR_MIN,
  daysInMonth,
  mergeDaysByYear,
  normalizeDaysByYear,
} from './working-day-profiles.util';
import {
  CalendarSource,
  calendarValuesEqual,
  effectiveStatus,
  isSameCalendarSource,
  normalizeCalendarCode,
  normalizeCalendarDescription,
  normalizeCalendarName,
  normalizeCalendarSource,
  refusalMessage,
  sortDays,
  SOURCE_CHANGE_REFUSAL,
  StoredWorkingDayProfile,
  WORKING_DAY_PROFILE_CODE_MAX,
  WORKING_DAY_PROFILE_NAME_MAX,
  WorkingDayProfileContext,
  WorkingDayProfilesService,
  WorkingDayProfileValues,
} from './working-day-profiles.service';
import { uploadedBytes } from '../common/upload';
import { endOfValidityDay, ListExportCell, ListExportFile, numberCell, writeListExport } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';

export const CALENDAR_MONTH_HEADERS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;
export const WORKING_DAY_PROFILE_CSV_HEADERS = [
  'code', 'name', 'description', 'country', 'region', 'status', 'disabled_at', 'year', ...CALENDAR_MONTH_HEADERS,
] as const;
/**
 * A file needs the code only (lot I4 of 26.11.9): a column it leaves out is never written. Without
 * `disabled_at` the file sets the lifecycle through `status` alone; without `country` and `region`
 * it creates custom calendars and keeps the source of the existing ones. The year and the twelve
 * months come together (`YEAR_HEADERS`): a file with one of them carries all.
 */
const KEY_HEADERS = [['code']] as const;
const YEAR_HEADERS = ['year', ...CALENDAR_MONTH_HEADERS] as const;

export interface WorkingDayProfileImportResult {
  ok: boolean;
  dryRun: boolean;
  total: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /** The stored values the rows clear with `-` (D21 of 26.11.9): descriptions and ends of validity. */
  cleared?: number;
  errors: ImportReportError[];
  /** The rows that update a stored record, the first ones, and their total (Q1 of 26.11.9); absent when none. */
  updates?: ImportUpdate[];
  updatesTotal?: number;
  /** The unknown headers the file carried, and what the shared layer noticed. */
  ignoredColumns: string[];
  notices: { dates: string | null; amounts: string | null };
}

/** One file row, parsed on its own. */
interface ParsedRow {
  line: number;
  key: string;
  code: string;
  /** Null: a blank name, under the import rule, that keeps a stored calendar's (a new one needs one). */
  name: string | null;
  description: string | null;
  /** A blank description under the import rule: a stored calendar keeps its own. */
  keepsDescription: boolean;
  /** Undefined: a blank status under the import rule, which keeps a stored calendar's. */
  status: StatusState | undefined;
  disabledAt: Date | null | undefined;
  /** `-` in `disabled_at` under the import rule: the end of validity is cleared, the calendar active again. */
  clearsEnd: boolean;
  /** The cells as read, for the count of the values the row clears. */
  raw: CsvDataRow;
  /** The cells as written (trimmed, blank = null); validated once per calendar. */
  country: string | null;
  region: string | null;
  year: string | null;
  days: string[] | null;
}

/** One calendar of the file: its first row sets the header fields, every row may add a year. */
interface FileCalendar {
  first: ParsedRow;
  rows: ParsedRow[];
  years: Map<string, number>;
}

@Injectable()
export class WorkingDayProfilesCsvService {
  constructor(private readonly calendars: WorkingDayProfilesService) {}

  /**
   * One row per calendar and year, years ascending; a calendar without years
   * is one row with a blank year and months. A standard calendar exports its
   * country and region codes and its edited years only.
   */
  async exportCsv<F extends ExportFileFormat = 'csv'>(
    scope: 'data' | 'template',
    ctx: WorkingDayProfileContext,
    language: CsvLanguage = 'en',
    listQuery?: Record<string, unknown>,
    format: F = 'csv' as F,
  ): Promise<ListExportFile<F>> {
    const headers = [...WORKING_DAY_PROFILE_CSV_HEADERS];
    const rows: ListExportCell[][] = [];
    if (scope === 'data') {
      // What the list shows, in its order, or the whole register by code.
      let stored = await this.calendars.loadStored(ctx);
      if (listQuery) {
        const byId = new Map(stored.map((calendar) => [calendar.id, calendar]));
        stored = (await this.calendars.listAll(listQuery, ctx)).map((row) => byId.get(row.id)!).filter(Boolean);
      } else {
        stored.sort((a, b) => compareText(a.code, b.code) || a.id.localeCompare(b.id));
      }
      for (const calendar of stored) {
        const base: ListExportCell[] = [
          calendar.code,
          calendar.name,
          calendar.description ?? '',
          calendar.country_iso ?? '',
          calendar.region_code ?? '',
          effectiveStatus(calendar),
          endOfValidityDay(calendar.disabled_at),
        ];
        const days = sortDays(calendar.days_by_year ?? {});
        const years = Object.keys(days);
        if (years.length === 0) {
          rows.push([...base, '', ...CALENDAR_MONTH_HEADERS.map(() => '')]);
          continue;
        }
        for (const year of years) {
          // The year and the days are numbers (the days as stored: exact decimal text).
          rows.push([...base, numberCell(year), ...CALENDAR_MONTH_HEADERS.map((_month, index) => numberCell(days[year][index]))]);
        }
      }
    }
    return writeListExport({
      format,
      language,
      filename: scope === 'template' ? 'working_day_calendars_template.csv' : 'working_day_calendars.csv',
      sheetNames: { en: 'Working-day calendars', fr: 'Calendriers de jours ouvrés', de: 'Arbeitstagekalender', es: 'Calendarios laborales' },
      headers,
      rows,
    });
  }

  /**
   * Upsert by code (case-insensitive), one row per calendar and year. The
   * whole file is validated before anything is written: rows of one code must
   * agree on the calendar's fields, a year appears once per code, a row with a
   * year gives its twelve months. Years absent from the file are kept: an
   * import never removes a year. A row identical to what is stored is counted
   * unchanged, and a calendar without any change writes nothing. The country
   * and region are applied on creation; on an existing calendar they are
   * blank or its own. The years of a standard calendar are its edited years.
   *
   * `mode` (`CsvImportMode`): under the import rule (`enrich`, the route's and Kad's), a blank
   * cell keeps a stored calendar's name, description and status (a blank status no longer
   * enables a disabled calendar), `-` clears its description and its end of validity (the
   * calendar is active again), and `-` on the code, name, status, country, region or year, or on
   * a month's days, refuses the row. Without a mode (`replace`), as this import always did.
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
      /** What a row does to a calendar it updates (`CsvImportMode`); without it, `replace`. */
      mode?: CsvImportMode;
    },
    ctx: WorkingDayProfileContext,
  ): Promise<WorkingDayProfileImportResult> {
    const read = await this.parseFile(file, language ?? 'en', dateOrder, decimalMark);
    const failed = (errors: WorkingDayProfileImportResult['errors'], total = 0): WorkingDayProfileImportResult => ({
      ok: false, dryRun, total, inserted: 0, updated: 0, unchanged: 0,
      errors: [...errors].sort((a, b) => a.row - b.row),
      ignoredColumns: read.ignoredColumns, notices: read.notices,
    });
    if (read.headerError) return failed([read.headerError]);
    if (YEAR_HEADERS.some((column) => read.present.includes(column))) {
      const yearError = headerMismatchError(YEAR_HEADERS.filter((column) => !read.present.includes(column)), []);
      if (yearError) return failed([yearError]);
    }
    const { rows } = read;

    const stored = await this.calendars.lockAll(ctx);
    const storedByCode = new Map(stored.map((row) => [row.code.toLowerCase(), row]));

    // Pass 1: every row on its own, grouped by code.
    const errors: WorkingDayProfileImportResult['errors'] = [];
    const calendars = new Map<string, FileCalendar>();
    rows.forEach((raw) => {
      // The physical line Excel shows, blank lines included.
      const line = raw.line;
      const row = this.parseRow(raw, line, read.present, mode, errors);
      if (!row) return;
      const group = calendars.get(row.key);
      if (!group) {
        calendars.set(row.key, { first: row, rows: [row], years: new Map(row.year ? [[row.year, line]] : []) });
        return;
      }
      const disagreement = disagreeOn(group.first, row);
      if (disagreement) {
        const column = disagreement === 'end of validity' ? 'disabled_at' : disagreement;
        errors.push(rowError(line, column, 'CSV_CALENDAR_ROWS_DISAGREE', `Rows of ${group.first.code} disagree on the ${disagreement}.`, { code: group.first.code, column }));
        return;
      }
      if (row.year) {
        const firstLine = group.years.get(row.year);
        if (firstLine) {
          errors.push(rowError(line, 'year', 'CSV_CALENDAR_YEAR_TWICE', `${group.first.code} has ${row.year} twice (rows ${firstLine} and ${line}).`, { code: group.first.code, year: row.year, firstRow: firstLine, row: line }));
          return;
        }
        group.years.set(row.year, line);
      }
      group.rows.push(row);
    });

    // The source of each calendar: validated for a new one, blank or unchanged for a stored one.
    const sources = new Map<string, CalendarSource>();
    for (const [key, group] of calendars) {
      const existing = storedByCode.get(key) ?? null;
      const { first } = group;
      if (existing) {
        // A blank cell keeps the stored value; a filled one must be it.
        if (!isSameCalendarSource(existing, first.country ?? undefined, first.region ?? undefined)) {
          const column = isSameCalendarSource(existing, first.country ?? undefined, undefined) ? 'region' : 'country';
          errors.push(rowError(first.line, column, 'CSV_CALENDAR_COUNTRY_CHANGED', SOURCE_CHANGE_REFUSAL));
        }
        continue;
      }
      try {
        sources.set(key, normalizeCalendarSource(first.country, first.region));
      } catch (err) {
        errors.push(sourceError(first, err));
      }
    }

    // The resulting calendars: names stay unique across the stored ones and the file.
    const results = new Map<string, { existing: StoredWorkingDayProfile | null; values: WorkingDayProfileValues }>();
    for (const [key, group] of calendars) {
      const existing = storedByCode.get(key) ?? null;
      const { first } = group;
      // A blank name keeps the stored one (`enrich`); a new calendar needs one.
      const name = first.name ?? existing?.name ?? null;
      if (name === null) {
        errors.push(rowError(first.line, 'name', 'CSV_VALUE_REQUIRED', 'Name is required.'));
        continue;
      }
      const patch: Record<string, string[]> = {};
      for (const row of group.rows) if (row.year && row.days) patch[row.year] = row.days;
      const lifecycle = resolveLifecycleState({
        currentDisabledAt: existing?.disabled_at ?? null,
        nextStatus: first.status,
        // The stored end of validity's day keeps its time of day: the export writes the day only.
        // `-` clears it: the calendar is active again.
        nextDisabledAt: first.clearsEnd ? null : keepStoredEndOfValidity(existing?.disabled_at, first.disabledAt),
      });
      results.set(key, {
        existing,
        values: {
          code: first.code,
          name,
          description: existing && first.keepsDescription ? existing.description ?? null : first.description,
          days_by_year: mergeDaysByYear(existing?.days_by_year ?? {}, patch),
          status: lifecycle.status,
          disabled_at: lifecycle.disabled_at,
          ...(existing ? {} : sources.get(key)),
        },
      });
    }
    const nameOwner = new Map<string, string>();
    for (const row of stored) {
      if (!results.has(row.code.toLowerCase())) nameOwner.set(row.name.toLowerCase(), row.code.toLowerCase());
    }
    for (const [key, result] of results) {
      const name = result.values.name.toLowerCase();
      const owner = nameOwner.get(name);
      if (owner && owner !== key) {
        errors.push(rowError(calendars.get(key)!.first.line, 'name', 'CSV_CALENDAR_NAME_TAKEN', `A calendar named ${result.values.name} already exists.`, { name: result.values.name }));
      } else nameOwner.set(name, key);
    }
    if (errors.length > 0) return failed(errors, rows.length);

    // Counts per row: a new calendar or a new year is inserted; a changed year,
    // or the first row of a calendar whose fields changed, is updated.
    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    // The stored values the rows clear with `-` (a `-` on an empty one is not counted).
    let cleared = 0;
    const updates: ImportUpdate[] = [];
    const toWrite: Array<{ existing: StoredWorkingDayProfile | null; values: WorkingDayProfileValues; line: number }> = [];
    for (const [key, group] of calendars) {
      const { existing, values } = results.get(key)!;
      if (!existing) {
        inserted += group.rows.length;
        toWrite.push({ existing, values, line: group.first.line });
        continue;
      }
      const fieldsChanged = !calendarValuesEqual(existing, { ...values, days_by_year: existing.days_by_year });
      cleared += clearedValueCount(existing, group.first.raw, mode, ['description', 'disabled_at']);
      for (const row of group.rows) {
        const storedDays = row.year ? existing.days_by_year?.[row.year] : undefined;
        if (row.year && !storedDays) inserted += 1;
        else if ((row.year && !sameYear(storedDays!, row.days!)) || (row === group.first && fieldsChanged)) {
          updated += 1;
          const { days_by_year: _days, ...fields } = values;
          updates.push({ row: row.line, ref: null, name: row.year ? `${existing.name} (${row.year})` : existing.name,
            changes: rowChanges(row.raw, existing, row === group.first ? fields : {}, language ?? 'en', {
              untold: ['status'], also: row.year && !sameYear(storedDays!, row.days!) ? CALENDAR_MONTH_HEADERS : [],
            }) });
        }
        else unchanged += 1;
      }
      if (!calendarValuesEqual(existing, values)) toWrite.push({ existing, values, line: group.first.line });
    }

    if (!dryRun) {
      toWrite.sort((a, b) => a.line - b.line);
      // The final names are unique (checked above), but a swap or a chain of
      // renames repeats a name midway: the renamed calendars first take a
      // temporary name, then every calendar gets its final values. The audit
      // compares with the stored row read before, so it shows the real change.
      const renamed = toWrite
        .filter((entry) => entry.existing && entry.existing.name !== entry.values.name)
        .map((entry) => entry.existing!.id);
      if (renamed.length > 0) {
        await ctx.manager.query(
          `UPDATE working_day_profiles SET name = '__renaming_' || id::text
            WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
          [ctx.tenantId, renamed],
        );
      }
      for (const entry of toWrite) {
        await this.calendars.persist(ctx, entry.existing, entry.values);
      }
    }
    return {
      ok: true, dryRun, total: rows.length, inserted, updated, unchanged, cleared, errors: [], ...listedUpdates(updates),
      ignoredColumns: read.ignoredColumns, notices: read.notices,
    };
  }

  /** One row on its own; its refusals go to `errors` and it is then left out. */
  private parseRow(
    raw: CsvDataRow,
    line: number,
    present: readonly string[],
    mode: CsvImportMode,
    errors: WorkingDayProfileImportResult['errors'],
  ): ParsedRow | null {
    // `-` clears only the description and the end of validity (D21 and T-I4g of 26.11.9): a year is
    // never removed by an import, and a month's days are a number (write 0).
    const refusals = clearRefusals(raw, ['code', 'name', 'status', 'country', 'region', 'year'], mode, CALENDAR_MONTH_HEADERS);
    if (refusals.length > 0) {
      errors.push(...refusals);
      return null;
    }
    const rowErrors: ImportReportError[] = rowProblemErrors(raw, ['disabled_at']);
    const attempt = <T>(fn: () => T, coded: (message: string, err: unknown) => ImportReportError): T | undefined => {
      try {
        return fn();
      } catch (err) {
        rowErrors.push(coded(refusalMessage(err), err));
        return undefined;
      }
    };
    const code = attempt(
      () => normalizeCalendarCode(cellOf(raw, 'code')),
      (message) => textCellError(line, 'code', cellOf(raw, 'code'), WORKING_DAY_PROFILE_CODE_MAX, message),
    );
    // An absent name, or a blank one under the import rule, keeps the stored calendar's: decided once
    // the code is matched.
    const keepsName = keepsStoredValue(raw, present, 'name', mode);
    const name = keepsName ? null : attempt(
      () => normalizeCalendarName(cellOf(raw, 'name')),
      (message) => textCellError(line, 'name', cellOf(raw, 'name'), WORKING_DAY_PROFILE_NAME_MAX, message),
    );

    const statusRaw = cellOf(raw, 'status').toLowerCase();
    if (statusRaw && statusRaw !== StatusState.ENABLED && statusRaw !== StatusState.DISABLED) {
      rowErrors.push(rowError(line, 'status', 'CSV_ENUM_INVALID', `Invalid status '${cellOf(raw, 'status')}'. Use 'enabled' or 'disabled'.`, { value: cellOf(raw, 'status'), allowed: 'enabled, disabled' }));
    }
    const clearsEnd = clearsEndOfValidity(raw, mode);
    const disabledAtRaw = present.includes('disabled_at') && !clearsEnd ? cellOf(raw, 'disabled_at') : '';
    let disabledAt: Date | null | undefined;
    if (disabledAtRaw) {
      // A bare day at noon UTC, a full ISO timestamp kept; an unreadable cell is a row error.
      const end = endOfValidityOf(raw, 'disabled_at');
      if (end.error) rowErrors.push(rowError(line, 'disabled_at', 'CSV_DATE_INVALID', end.error, { value: disabledAtRaw }));
      else disabledAt = end.value;
    }

    const year = cellOf(raw, 'year');
    const months = CALENDAR_MONTH_HEADERS.map((month) => cellOf(raw, month));
    let normalizedYear: string | null = null;
    let days: string[] | null = null;
    if (!year) {
      if (months.some((value) => value !== '')) rowErrors.push(rowError(line, 'year', 'CSV_CALENDAR_YEAR_REQUIRED', 'Give the year of these working days.'));
    } else {
      const normalized = attempt(() => normalizeDaysByYear({ [year]: months }), (message, err) => daysError(line, year, months, message, err));
      const [entry] = Object.entries(normalized ?? {});
      if (entry?.[1]) [normalizedYear, days] = entry as [string, string[]];
    }

    // A blank status: enabled when replacing; under the import rule, or with no status column, the
    // stored calendar's (enabled for a new one).
    const status = statusRaw ? statusRaw as StatusState : keepsStoredValue(raw, present, 'status', mode) ? undefined : StatusState.ENABLED;
    // `disabled` while `-` clears the end of validity: a contradiction of its own.
    const conflict = lifecycleConflictError(line, statusRaw, clearsEnd && status === StatusState.DISABLED ? 'disabled' : null, true);
    if (conflict) rowErrors.push(conflict);

    if (rowErrors.length > 0 || !code || (!name && !keepsName)) {
      errors.push(...rowErrors);
      return null;
    }
    return {
      line,
      key: code.toLowerCase(),
      code,
      name: name ?? null,
      description: normalizeCalendarDescription(cellText(raw, 'description', mode)),
      keepsDescription: keepsStoredValue(raw, present, 'description', mode),
      status,
      disabledAt,
      clearsEnd,
      raw,
      country: cellOf(raw, 'country') || null,
      region: cellOf(raw, 'region') || null,
      year: normalizedYear,
      days,
    };
  }

  private parseFile(
    file: Express.Multer.File,
    language: CsvLanguage,
    dateOrder?: CsvDateOrder,
    decimalMark?: DecimalMark,
  ): Promise<MasterDataFileRead> {
    const buf = uploadedBytes(file);
    return readMasterDataFile({
      file: buf as Buffer,
      fields: WORKING_DAY_PROFILE_CSV_HEADERS,
      dateFields: ['disabled_at'],
      keys: KEY_HEADERS,
      language,
      dateOrder,
      decimalMark,
    });
  }
}

/** The first calendar field two rows of one code disagree on, or null. */
function disagreeOn(first: ParsedRow, row: ParsedRow): string | null {
  if (first.name !== row.name) return 'name';
  if (first.description !== row.description) return 'description';
  if ((first.country ?? '').toLowerCase() !== (row.country ?? '').toLowerCase()) return 'country';
  if ((first.region ?? '').toLowerCase() !== (row.region ?? '').toLowerCase()) return 'region';
  if (first.keepsDescription !== row.keepsDescription) return 'description';
  if (first.status !== row.status) return 'status';
  const a = first.disabledAt ? first.disabledAt.getTime() : null;
  const b = row.disabledAt ? row.disabledAt.getTime() : null;
  if (a !== b || first.clearsEnd !== row.clearsEnd) return 'end of validity';
  return null;
}

function sameYear(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** The body of a refusal (its `field`, `month`), empty for any other error. */
function refusalBody(err: unknown): { field?: string; month?: number } {
  const response = err instanceof BadRequestException ? err.getResponse() : null;
  return response && typeof response === 'object' ? response : {};
}

/** A refused year or month cell as a coded row error; the util names the month it refused. */
function daysError(line: number, year: string, months: string[], message: string, err: unknown): ImportReportError {
  const { month } = refusalBody(err);
  if (!month) return rowError(line, 'year', 'CSV_CALENDAR_YEAR_INVALID', message, { value: year, min: CALENDAR_YEAR_MIN, max: CALENDAR_YEAR_MAX });
  const column = CALENDAR_MONTH_HEADERS[month - 1];
  const value = months[month - 1];
  if (!value.trim()) return rowError(line, column, 'CSV_VALUE_REQUIRED', message);
  return rowError(line, column, 'CSV_CALENDAR_DAYS_INVALID', message, { value, max: daysInMonth(Number(year), month) });
}

/** A refused country or region of a new calendar as a coded row error. */
function sourceError(row: ParsedRow, err: unknown): ImportReportError {
  const message = refusalMessage(err);
  const country = row.country ?? '';
  const region = row.region ?? '';
  if (refusalBody(err).field === 'region_code') {
    return rowError(row.line, 'region', 'CSV_CALENDAR_REGION_UNKNOWN', message, { region, country: country.toUpperCase() });
  }
  return country
    ? rowError(row.line, 'country', 'CSV_CALENDAR_COUNTRY_UNKNOWN', message, { value: country })
    : rowError(row.line, 'country', 'CSV_CALENDAR_REGION_WITHOUT_COUNTRY', message, { region });
}
