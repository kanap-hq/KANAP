import { api } from '../client';
import type { CsvReportMessage } from '../../components/csv/csvMessage';
import type { CsvImportResult } from '../../components/csv/csv.types';
import { INTERFACE_CHANGE_CONFIRMATION_REQUIRED, INTERFACE_CHANGE_PREVIEW_CHANGED } from './interfaceChanges';

/**
 * The heaviest file the server reads (`INTERFACE_FILE_MAX_BYTES`, backend `interface-files/interface-file-import.ts`,
 * kept equal by `interface-file-texts.spec.ts`): a heavier one is refused before it is sent.
 */
export const INTERFACE_FILE_MAX_MB = 10;

/** An effect of the load the person confirms, on the row whose command has it. */
export type InterfaceFileGap = {
  row: number;
  operation: string;
  code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT' | 'INTERFACE_FILE_JOBS_LOST';
  /** The jobs that go with their settings. */
  jobs?: string[];
  /** Outside the attachment: the environments of each binding it places. */
  environments?: Array<{ source_environment: string | null; target_environment: string | null;
    cross_environment: boolean | null; outside_interface_instance_environment: boolean | null }>;
  /** Outside the attachment: the instance the row writes; absent from an older server. */
  instance?: { name: string | null; environment: string };
};

/** The check or the load of an interface file (`POST /interface-files/import`). */
export type InterfaceFileReport = Omit<CsvImportResult, 'skipped'> & {
  skipped?: number;
  unchanged: number;
  errors: CsvReportMessage[];
  warnings: CsvReportMessage[];
  notices?: { firstSheetOnly?: string };
  gaps: InterfaceFileGap[];
  /** The jobs the file changes for other interfaces than its own rows name; absent from an older server. */
  shared_jobs?: Array<{ row: number; job: string; interfaces: string[] }>;
  requires_confirmation: boolean;
  /** The state the check was composed on, sent back by the load; null when the file could not be read. */
  fingerprint: string | null;
};

/** Checks (`dryRun`) or loads a file; a load sends the fingerprint of the check shown. */
export function importInterfaceFile(file: File, options: { dryRun: boolean; fingerprint?: string | null; language: string }): Promise<InterfaceFileReport> {
  const form = new FormData();
  form.append('file', file);
  if (!options.dryRun && options.fingerprint) form.append('fingerprint', options.fingerprint);
  return api.post<InterfaceFileReport>('/interface-files/import', form, { params: { file_version: 'auto', dryRun: options.dryRun, language: options.language } });
}

/**
 * What a refused check or load answers: `changed` for a state that moved since the check (with the new
 * check as `preview` when the server composed one), `report` for a file refused with its rows.
 */
export function readInterfaceFileRefusal(error: unknown): { changed: boolean; preview?: InterfaceFileReport; report?: InterfaceFileReport } {
  const response = (error as { response?: { status?: number; data?: { code?: unknown; preview?: InterfaceFileReport; errors?: unknown } } } | null)?.response;
  const data = response?.data;
  if (response?.status === 409) {
    const changed = [INTERFACE_CHANGE_PREVIEW_CHANGED, INTERFACE_CHANGE_CONFIRMATION_REQUIRED, 'retry'].includes(String(data?.code));
    return { changed, ...(changed && data?.preview ? { preview: data.preview } : {}) };
  }
  if (response?.status === 400 && Array.isArray(data?.errors)) return { changed: false, report: data as InterfaceFileReport };
  return { changed: false };
}
