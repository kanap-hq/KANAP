import { BadRequestException } from '@nestjs/common';

/** The file formats of an export that offers both. */
export type ExportFileFormat = 'csv' | 'xlsx';

/**
 * The `format` query of an export, trimmed and in any case (`XLSX` is xlsx), as the weekly report
 * reads it: empty is CSV; anything other than `csv`, `xlsx` or a format of `extra`, those the route
 * offers besides, answers 400.
 */
export function parseExportFormat(raw: unknown): ExportFileFormat;
export function parseExportFormat<Extra extends string>(raw: unknown, extra: readonly Extra[]): ExportFileFormat | Extra;
export function parseExportFormat(raw: unknown, extra: readonly string[] = []): string {
  const formats: readonly string[] = ['csv', 'xlsx', ...extra];
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : raw ?? '';
  if (value === '') return 'csv';
  const format = formats.find((known) => known === value);
  if (format) return format;
  throw new BadRequestException(`format must be ${formats.slice(0, -1).join(', ')} or ${formats[formats.length - 1]}.`);
}
