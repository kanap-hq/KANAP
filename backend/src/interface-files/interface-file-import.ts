import { CallHandler, ExecutionContext, Injectable, NestInterceptor, PayloadTooLargeException } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { listedUpdates, type ImportReportError, type ImportUpdate, type MasterDataFileRead } from '../common/csv-sheet/master-data';
import type { CsvDataRow } from '../common/csv-sheet/types';
import { parseReferenceNumber } from '../common/parse-item-number';
import { csvImportMulterOptions, multipartLimits } from '../common/upload';
import type { PathBindingEnvironments } from '../interface-bindings/interface-path-rule';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { assertLegacyFile } from './interface-file-version';
import { JOB_COLUMNS } from '../interfaces/interface-jobs';
import { foldedNameKeys } from '../common/import-targets';
import { foldedNameSql } from '../common/name-matching';
import { type InterfaceFileRowResult, type InterfaceFileState } from './interface-file-classify';
import type { InterfaceFileColumn, InterfaceFileRowType } from './interface-file-columns';
import { readDeploymentDesignation, readDesignation, readDesignationList, type InterfaceFileDesignation } from './interface-file-designations';

/** 20,000 rows of the interface file stay well under this. */
export const INTERFACE_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const interfaceFileMulterOptions: MulterOptions = { ...csvImportMulterOptions, limits: multipartLimits(INTERFACE_FILE_MAX_BYTES) };

/** An effect of the load the person confirms, on the row whose command has it. */
export type InterfaceFileGap = {
  row: number; operation: string;
  /** Usages outside their instance's attachment or across environments; jobs deleted with their settings or message links. */
  code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT' | 'INTERFACE_FILE_JOBS_LOST';
  jobs?: string[];
  environments: Array<Pick<PathBindingEnvironments, 'source_environment' | 'target_environment' | 'cross_environment' | 'outside_interface_instance_environment'>>;
  /** The instance the command writes, by its name and attachment, once applied. */
  instance?: { name: string | null; environment: string };
};

export type InterfaceFileSharedJob = { row: number; job: string; interfaces: string[] };

export type InterfaceFileReport = {
  ok: boolean; dryRun: boolean; total: number; inserted: number; updated: number; unchanged: number;
  errors: ImportReportError[]; warnings: ImportReportError[];
  /** The records found without being named by their id: by their natural key, or the instance a usage without instance takes. */
  matched: Array<{ row: number; type: InterfaceFileRowType | null; ref: string | null }>;
  /** The rows that update a record, the first ones (`listedUpdates`), with the columns they change. */
  updates?: Array<ImportUpdate & { fields: string[] }>;
  updatesTotal?: number;
  notices: MasterDataFileRead['notices'];
  gaps: InterfaceFileGap[];
  /** The jobs the file changes that interfaces outside the file also use: they change there too. */
  shared_jobs: InterfaceFileSharedJob[];
  requires_confirmation: boolean;
  /** The state the report was composed on; null when the file could not be read. */
  fingerprint: string | null;
};

/** The answer for `results` (a refusal of a command already put on its row): an instance a usage without instance creates counts as inserted, with its warning. */
export function interfaceFileReport(read: MasterDataFileRead, results: InterfaceFileRowResult[], dryRun: boolean, gaps: InterfaceFileGap[], fingerprint: string | null, shared: InterfaceFileSharedJob[] = []): InterfaceFileReport {
  const errors = read.headerError ? [read.headerError] : results.flatMap((result) => (result.error ? [result.error] : []));
  const warnings = results.flatMap((result) => (result.warning ? [result.warning] : []));
  const count = (outcome: string) => results.filter((result) => result.outcome === outcome).length;
  const updates = results.filter((result) => result.outcome === 'update').map(({ row, ref, name, fields }) => ({ row, ref, name: name ?? '', fields }));
  return {
    ok: errors.length === 0, dryRun, total: read.rows.length, inserted: count('create') + warnings.length, updated: count('update'),
    unchanged: count('unchanged'), errors, warnings,
    matched: results.flatMap(({ row, type, ref, matched, takes }) => [...(matched ? [{ row, type, ref }] : []), ...(takes ? [{ row, type: 'instance' as const, ref: takes }] : [])]),
    ...(listedUpdates(updates) as { updates?: Array<ImportUpdate & { fields: string[] }>; updatesTotal?: number }),
    notices: read.notices, gaps: [...gaps].sort((a, b) => a.row - b.row), shared_jobs: shared, requires_confirmation: gaps.length > 0 || shared.length > 0, fingerprint,
  };
}

/**
 * The stored records the rows can name, in a constant number of queries whatever the number of rows: the applications,
 * companies and connections by their references (companies also by name), the interfaces by reference,
 * business code, name or the id of one of their instances or legs, then their instances, legs and usages,
 * the deployments of the applications named and of those usages, and the network links of those usages.
 */
export async function readInterfaceFileState(mg: EntityManager, reader: InterfaceUsageReader, rows: CsvDataRow[]): Promise<InterfaceFileState> {
  const { tenantId } = reader;
  // The export's own check: without Infrastructure, neither connections nor links are read.
  const linksReadable = (await readCrossReadAccess(mg, reader)).infrastructure;
  const cells = (...columns: InterfaceFileColumn[]) => rows.flatMap((row) => columns.map((column) => row.cells[column]?.trim() ?? '')).filter(Boolean);
  const references = (prefix: string, designations: Array<InterfaceFileDesignation | null>) => [...new Set(designations
    .flatMap((designation) => (designation && 'number' in designation ? [`${prefix}-${designation.number}`] : [])))];
  const deployments = cells('source_deployment', 'target_deployment', 'runs_on').map(readDeploymentDesignation).filter((read) => read !== null);
  const companies = [...cells('companies').flatMap((text) => readDesignationList('company', text)), ...deployments.flatMap((read) => read.companies)];
  const uuids = [...new Set([...cells('ref', 'instance'), ...cells('jobs').flatMap((text) => text.split('|').map((one) => one.trim()))].filter((text) => isUuid(text)).map((text) => text.toLowerCase()))];
  // A row with an explicit reference cannot also match by name. Pulling a
  // homonym into this set could reject an otherwise simple filtered file.
  const names = (type: InterfaceFileRowType) => [...new Set(rows
    .filter(({ cells }) => cells.row_type?.trim().toLowerCase() === type && (!cells.ref || cells.ref.startsWith('#')))
    .flatMap(({ cells }) => foldedNameKeys(cells.name ?? '')).filter(Boolean))];
  const q = <T>(sql: string, params: unknown[]): Promise<T[]> => mg.query(sql, [tenantId, ...params]);

  const applications = await q<InterfaceFileState['applications'][number]>(
    'SELECT a.id, a.sequential_id AS reference FROM applications a WHERE a.tenant_id = $1 AND a.sequential_id = ANY($2::text[])',
    [references('APP', [...cells('source_application', 'target_application')
      .map((text) => readDesignation('application', text)), ...cells('middleware_applications').flatMap((text) => readDesignationList('application', text)),
    ...deployments.map((read) => ({ number: read.application }))])]);
  const companyRows = await q<InterfaceFileState['companies'][number]>(
    `SELECT c.id, c.item_number::int AS item_number, c.name FROM companies c WHERE c.tenant_id = $1 AND (c.item_number = ANY($2::int[]) OR ${foldedNameSql('name', 'c')} = ANY($3::text[]))`,
    [companies.flatMap((d) => (d && 'number' in d ? [d.number] : [])), companies.flatMap((d) => (d && 'text' in d ? foldedNameKeys(d.text) : []))]);
  const connections = !linksReadable ? [] : await q<InterfaceFileState['connections'][number]>(
    'SELECT c.id, c.connection_reference AS reference FROM connections c WHERE c.tenant_id = $1 AND c.connection_reference = ANY($2::text[])',
    [references('CONN', cells('connection').map((text) => readDesignation('connection', text)))]);
  const interfaceTexts = cells('ref', 'interface', 'business_code');
  const interfaces = await q<InterfaceFileState['interfaces'][number]>(
    `SELECT i.id, i.interface_reference AS reference, i.interface_id AS business_code, i.name, i.business_purpose, i.interface_type, i.data_category, i.source_application_id,
            i.target_application_id, i.integration_route_type AS route, i.lifecycle,
            ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
                   WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id AND i.integration_route_type = 'via_middleware' ORDER BY 1) AS middleware
       FROM interfaces i
      WHERE i.tenant_id = $1 AND (i.interface_reference = ANY($2::text[]) OR i.interface_id = ANY($2::text[]) OR ${foldedNameSql('name', 'i')} = ANY($3::text[])
            OR i.id IN (SELECT p.interface_id FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($4::uuid[]))
            OR i.id IN (SELECT l.interface_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($4::uuid[])))`,
    [[...interfaceTexts, ...references('INT', interfaceTexts.map((text) => {
      const number = parseReferenceNumber(text, 'INT', { prefixRequired: true });
      return number === null ? null : { number };
    }))], names('interface'), uuids]);
  const interfaceIds = interfaces.map((row) => row.id);
  const instances = await q<InterfaceFileState['instances'][number]>(
    `SELECT p.id, p.interface_id, p.environment, p.name, p.lifecycle,
            ARRAY(SELECT x.company_id::text FROM interface_instance_companies x WHERE x.tenant_id = p.tenant_id AND x.interface_instance_id = p.id ORDER BY 1) AS company_ids
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])`, [interfaceIds]);
  const legs = await q<InterfaceFileState['legs'][number]>(
    `SELECT l.id, l.interface_id, l.leg_type, l.trigger_type, l.integration_pattern, l.data_format, l.job_name
       FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, [interfaceIds]);
  const usages = await q<InterfaceFileState['usages'][number]>(
    `SELECT b.id, b.interface_instance_id, b.interface_leg_id, b.source_instance_id, b.target_instance_id, b.status,
            ARRAY(SELECT x.job_id::text FROM interface_binding_jobs x WHERE x.tenant_id = b.tenant_id AND x.binding_id = b.id ORDER BY x.position, x.job_id) AS jobs
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`, [interfaceIds]);
  const jobs = await q<InterfaceFileState['jobs'][number]>(
    `SELECT ${JOB_COLUMNS.map((column) => `j.${column}`).join(', ')} FROM interface_jobs j
      WHERE j.tenant_id = $1 AND (j.id = ANY($2::uuid[]) OR ${foldedNameSql('name', 'j')} = ANY($3::text[]))`,
    [[...new Set([...uuids, ...usages.flatMap((row) => row.jobs)])], names('job')]);
  const jobUses = await readJobUses(mg, tenantId, jobs.map((row) => row.id));
  const servers = !linksReadable ? [] : await q<InterfaceFileState['servers'][number]>(
    'SELECT s.id, s.asset_reference AS reference FROM assets s WHERE s.tenant_id = $1 AND upper(s.asset_reference) = ANY($2::text[])',
    [cells('runs_on').map((text) => text.toUpperCase())]);
  await assertLegacyFile(mg, tenantId, interfaceIds);
  const deploymentRows = await q<InterfaceFileState['deployments'][number]>(
    `SELECT d.id, d.application_id, d.environment, d.name,
            ARRAY(SELECT x.company_id::text FROM app_instance_companies x WHERE x.tenant_id = d.tenant_id AND x.app_instance_id = d.id ORDER BY 1) AS company_ids
       FROM app_instances d WHERE d.tenant_id = $1 AND (d.application_id = ANY($2::uuid[]) OR d.id = ANY($3::uuid[]))`,
    [applications.map((row) => row.id), usages.flatMap((row) => [row.source_instance_id, row.target_instance_id])]);
  const links = !linksReadable ? [] : await q<InterfaceFileState['links'][number]>(
    `SELECT x.id, x.connection_id, x.interface_binding_id, x.notes FROM interface_connection_links x
      WHERE x.tenant_id = $1 AND x.interface_binding_id = ANY($2::uuid[])`,
    [usages.map((row) => row.id)]);
  return { applications, companies: companyRows, connections, deployments: deploymentRows, interfaces, legs, instances, jobs, jobUses, servers, usages, links, linksReadable };
}

/** The interfaces that use each of these jobs, by reference. */
export const readJobUses = (mg: EntityManager, tenantId: string, jobIds: readonly string[]): Promise<InterfaceFileState['jobUses']> => mg.query(
  `SELECT DISTINCT x.job_id, x.interface_id, i.interface_reference AS reference FROM interface_binding_jobs x
     JOIN interfaces i ON i.tenant_id = x.tenant_id AND i.id = x.interface_id
    WHERE x.tenant_id = $1 AND x.job_id = ANY($2::uuid[]) ORDER BY x.job_id, x.interface_id`, [tenantId, [...jobIds]]);

/**
 * Multer refuses a file over `INTERFACE_FILE_MAX_BYTES` before the controller runs; this interceptor, registered before
 * `FileInterceptor`, says it in plain words.
 */
@Injectable()
export class InterfaceFileSizeInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(catchError((error: unknown) => throwError(() => (error instanceof PayloadTooLargeException
      ? new PayloadTooLargeException({ code: 'INTERFACE_FILE_TOO_HEAVY', message: 'This file is larger than 10 MB. Split it into several files.', params: { max_mb: 10 } })
      : error))));
  }
}
