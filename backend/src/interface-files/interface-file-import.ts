import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { listedUpdates, readMasterDataFile, type ImportReportError, type ImportUpdate, type MasterDataFileRead } from '../common/csv-sheet/master-data';
import type { CsvDataRow, CsvLanguage } from '../common/csv-sheet/types';
import { parseReferenceNumber } from '../common/parse-item-number';
import { csvImportMulterOptions, multipartLimits, uploadedBytes } from '../common/upload';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { classifyInterfaceFile, INTERFACE_FILE_TECHNICAL, nameKey, type InterfaceFileState } from './interface-file-classify';
import { INTERFACE_FILE_HEADERS, type InterfaceFileColumn, type InterfaceFileRowType } from './interface-file-columns';
import { readDeploymentDesignation, readDesignation, readDesignationList, type InterfaceFileDesignation } from './interface-file-designations';

/** 20,000 rows of the interface file stay well under this. */
export const INTERFACE_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const interfaceFileMulterOptions: MulterOptions = { ...csvImportMulterOptions, limits: multipartLimits(INTERFACE_FILE_MAX_BYTES) };

export type InterfaceFileSimulation = {
  ok: boolean; dryRun: true; total: number; inserted: number; updated: number; unchanged: number;
  errors: ImportReportError[]; warnings: ImportReportError[];
  /** The records found without being named by their id: by their natural key, or the instance a usage without instance takes. */
  matched: Array<{ row: number; type: InterfaceFileRowType | null; ref: string | null }>;
  /** The rows that update a record, the first ones (`listedUpdates`), with the columns they change. */
  updates?: Array<ImportUpdate & { fields: string[] }>;
  updatesTotal?: number;
  notices: MasterDataFileRead['notices'];
};

/**
 * The check of an interface file: every row classified against the workspace, nothing written. An instance a
 * usage without instance creates counts as inserted, with its warning.
 */
export async function simulateInterfaceFile(mg: EntityManager, reader: InterfaceUsageReader, file: Express.Multer.File | undefined, language: CsvLanguage): Promise<InterfaceFileSimulation> {
  const read = await readMasterDataFile({ file: uploadedBytes(file), fields: INTERFACE_FILE_HEADERS, keys: [['row_type']], language });
  const results = read.headerError ? [] : classifyInterfaceFile(read.rows, await readInterfaceFileState(mg, reader, read.rows));
  const errors = read.headerError ? [read.headerError] : results.flatMap((result) => (result.error ? [result.error] : []));
  const warnings = results.flatMap((result) => (result.warning ? [result.warning] : []));
  const count = (outcome: string) => results.filter((result) => result.outcome === outcome).length;
  const updates = results.filter((result) => result.outcome === 'update').map(({ row, ref, name, fields }) => ({ row, ref, name: name ?? '', fields }));
  return {
    ok: errors.length === 0, dryRun: true, total: read.rows.length, inserted: count('create') + warnings.length, updated: count('update'),
    unchanged: count('unchanged'), errors, warnings,
    matched: results.flatMap(({ row, type, ref, matched, takes }) => [...(matched ? [{ row, type, ref }] : []), ...(takes ? [{ row, type: 'instance' as const, ref: takes }] : [])]),
    ...(listedUpdates(updates) as { updates?: Array<ImportUpdate & { fields: string[] }>; updatesTotal?: number }),
    notices: read.notices,
  };
}

const technical = (alias: string) => [...INTERFACE_FILE_TECHNICAL, 'integration_tool_application_id'].map((field) => `${alias}.${field}`).join(', ');

/**
 * The stored records the rows can name, in a constant number of queries whatever the number of rows: the applications,
 * companies and connections by their references (companies also by name), the interfaces by reference,
 * business code, name or the id of one of their instances or legs, then their instances, legs and usages,
 * the definitions and configurations they use or the file names, the deployments of the applications named
 * and of those usages, and the network links of those usages and configurations.
 */
export async function readInterfaceFileState(mg: EntityManager, reader: InterfaceUsageReader, rows: CsvDataRow[]): Promise<InterfaceFileState> {
  const { tenantId } = reader;
  // The export's own check: without Infrastructure, neither connections nor links are read.
  const linksReadable = (await readCrossReadAccess(mg, reader)).infrastructure;
  const cells = (...columns: InterfaceFileColumn[]) => rows.flatMap((row) => columns.map((column) => row.cells[column]?.trim() ?? '')).filter(Boolean);
  const references = (prefix: string, designations: Array<InterfaceFileDesignation | null>) => [...new Set(designations
    .flatMap((designation) => (designation && 'number' in designation ? [`${prefix}-${designation.number}`] : [])))];
  const deployments = cells('source_deployment', 'target_deployment').map(readDeploymentDesignation).filter((read) => read !== null);
  const companies = [...cells('companies').flatMap((text) => readDesignationList('company', text)), ...deployments.flatMap((read) => read.companies)];
  const uuids = [...new Set(cells('ref', 'definition', 'configuration', 'instance').filter((text) => isUuid(text)).map((text) => text.toLowerCase()))];
  const names = [...new Set(cells('name').map(nameKey))];
  const q = <T>(sql: string, params: unknown[]): Promise<T[]> => mg.query(sql, [tenantId, ...params]);

  const applications = await q<InterfaceFileState['applications'][number]>(
    'SELECT a.id, a.sequential_id AS reference FROM applications a WHERE a.tenant_id = $1 AND a.sequential_id = ANY($2::text[])',
    [references('APP', [...cells('source_application', 'target_application', 'business_application', 'middleware_application', 'integration_tool')
      .map((text) => readDesignation('application', text)), ...cells('middleware_applications').flatMap((text) => readDesignationList('application', text)),
    ...deployments.map((read) => ({ number: read.application }))])]);
  const companyRows = await q<InterfaceFileState['companies'][number]>(
    'SELECT c.id, c.item_number::int AS item_number, c.name FROM companies c WHERE c.tenant_id = $1 AND (c.item_number = ANY($2::int[]) OR lower(btrim(c.name)) = ANY($3::text[]))',
    [companies.flatMap((d) => (d && 'number' in d ? [d.number] : [])), companies.flatMap((d) => (d && 'text' in d ? [nameKey(d.text)] : []))]);
  const connections = !linksReadable ? [] : await q<InterfaceFileState['connections'][number]>(
    'SELECT c.id, c.connection_reference AS reference FROM connections c WHERE c.tenant_id = $1 AND c.connection_reference = ANY($2::text[])',
    [references('CONN', cells('connection').map((text) => readDesignation('connection', text)))]);
  const interfaceTexts = cells('ref', 'interface', 'business_code');
  const interfaces = await q<InterfaceFileState['interfaces'][number]>(
    `SELECT i.id, i.interface_reference AS reference, i.interface_id AS business_code, i.name, i.business_purpose, i.source_application_id,
            i.target_application_id, i.integration_route_type AS route, i.lifecycle,
            ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
                   WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id AND i.integration_route_type = 'via_middleware') AS middleware
       FROM interfaces i
      WHERE i.tenant_id = $1 AND (i.interface_reference = ANY($2::text[]) OR i.interface_id = ANY($2::text[]) OR lower(btrim(i.name)) = ANY($3::text[])
            OR i.id IN (SELECT p.interface_id FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($4::uuid[]))
            OR i.id IN (SELECT l.interface_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($4::uuid[])))`,
    [[...interfaceTexts, ...references('INT', interfaceTexts.map((text) => {
      const number = parseReferenceNumber(text, 'INT', { prefixRequired: true });
      return number === null ? null : { number };
    }))], names, uuids]);
  const interfaceIds = interfaces.map((row) => row.id);
  const instances = await q<InterfaceFileState['instances'][number]>(
    `SELECT p.id, p.interface_id, p.environment, p.name, p.lifecycle,
            ARRAY(SELECT x.company_id::text FROM interface_instance_companies x WHERE x.tenant_id = p.tenant_id AND x.interface_instance_id = p.id) AS company_ids
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])`, [interfaceIds]);
  const legs = await q<InterfaceFileState['legs'][number]>(
    `SELECT l.id, l.interface_id, l.leg_type, l.shared_leg_id, l.trigger_type, l.integration_pattern, l.data_format, l.job_name
       FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[])`, [interfaceIds]);
  const usages = await q<InterfaceFileState['usages'][number]>(
    `SELECT b.id, b.interface_instance_id, b.interface_leg_id, b.shared_config_id, b.source_instance_id, b.target_instance_id, ${technical('b')}
       FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`, [interfaceIds]);
  const definitions = await q<InterfaceFileState['definitions'][number]>(
    `SELECT sl.id, sl.name, sl.leg_type, sl.business_application_id, sl.middleware_application_id, sl.trigger_type, sl.integration_pattern,
            sl.data_format, sl.job_name
       FROM interface_shared_legs sl WHERE sl.tenant_id = $1 AND (sl.id = ANY($2::uuid[]) OR lower(btrim(sl.name)) = ANY($3::text[]))`,
    [[...uuids, ...legs.flatMap((leg) => (leg.shared_leg_id ? [leg.shared_leg_id] : []))], names]);
  const configurations = await q<InterfaceFileState['configurations'][number]>(
    `SELECT c.id, c.shared_leg_id, c.source_instance_id, c.target_instance_id, ${technical('c')}
       FROM interface_shared_configs c WHERE c.tenant_id = $1 AND (c.id = ANY($2::uuid[]) OR c.shared_leg_id = ANY($3::uuid[]))`,
    [[...uuids, ...usages.flatMap((usage) => (usage.shared_config_id ? [usage.shared_config_id] : []))], definitions.map((row) => row.id)]);
  const deploymentRows = await q<InterfaceFileState['deployments'][number]>(
    `SELECT d.id, d.application_id, d.environment, d.name,
            ARRAY(SELECT x.company_id::text FROM app_instance_companies x WHERE x.tenant_id = d.tenant_id AND x.app_instance_id = d.id) AS company_ids
       FROM app_instances d WHERE d.tenant_id = $1 AND (d.application_id = ANY($2::uuid[]) OR d.id = ANY($3::uuid[]))`,
    [applications.map((row) => row.id), [...configurations, ...usages].flatMap((row) => [row.source_instance_id, row.target_instance_id])]);
  const links = !linksReadable ? [] : await q<InterfaceFileState['links'][number]>(
    `SELECT x.id, x.connection_id, x.interface_binding_id, x.shared_config_id, x.notes FROM interface_connection_links x
      WHERE x.tenant_id = $1 AND (x.interface_binding_id = ANY($2::uuid[]) OR x.shared_config_id = ANY($3::uuid[]))`,
    [usages.map((row) => row.id), configurations.map((row) => row.id)]);
  return { applications, companies: companyRows, connections, deployments: deploymentRows, interfaces, legs, definitions, configurations, instances, usages, links, linksReadable };
}
