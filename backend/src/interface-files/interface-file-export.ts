import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { writeListExport, type ListExportFile } from '../common/csv/list-export';
import type { CsvLanguage } from '../common/csv-sheet/types';
import { parsePagination } from '../common/pagination';
import type { ExportFileFormat } from '../common/xlsx/format';
import { readBindingSources } from '../interface-bindings/interface-delivery-paths';
import { readExclusions } from '../interface-bindings/interface-instance-scope';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import { interfaceBadRequest } from '../interfaces/interface-companies';
import { readDeliveryRoutes } from '../interfaces/interface-deliveries';
import { hasInterfaceInstanceFilter, readInterfaceInstanceSelection } from '../interfaces/interface-instance-selection';
import { instanceSelection, interfaceQueryInvalid, sharedLegFilter } from '../interfaces/interface-read-query';
import { readDeclaredMiddleware } from '../interfaces/interface-middleware';
import { treatmentFields } from '../interfaces/interface-treatment';
import { readEffectiveBindings, readEffectiveLegs } from '../interfaces/interface-usage-read';
import { assertInterfaceUsageReader, ENVIRONMENTS, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { InterfacesService } from '../interfaces/services/interfaces.service';
import { INTERFACE_FILE_HEADERS, interfaceFileRow, type InterfaceFileColumn, type InterfaceFileRowType } from './interface-file-columns';
import { writeDeploymentDesignation, writeDesignationList, type DeploymentCompanyCell } from './interface-file-designations';
import { assertLegacyFile, EXTENDED_HEADERS, EXTRA_HEADERS, fileVersion, incompatibleFile } from './interface-file-version';

export const INTERFACE_FILE_MAX_ROWS = 20_000;
/** The interface list reads at most this many ids; more interfaces always hold more rows than the file. */
const MAX_INTERFACES = 10_000;
export const INTERFACE_FILE_LINKS_WITHHELD = 'INTERFACE_FILE_LINKS_WITHHELD';

type Query = Record<string, unknown>;
type Row = Array<string | null>;
const TECHNICAL = ['source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name', 'authentication_mode',
  'monitoring_url', 'env_notes', 'status'] as const;
type Technical = Record<(typeof TECHNICAL)[number] | 'integration_tool_application_id', string | null>;

/** 400 `INTERFACE_FILE_TOO_LARGE` beyond the rows an import reads. */
export function assertInterfaceFileSize(rows: number, max = INTERFACE_FILE_MAX_ROWS): void {
  if (rows > max) {
    throw interfaceBadRequest('INTERFACE_FILE_TOO_LARGE', `The file would hold more than ${max} rows. Export fewer interfaces.`, { max: String(max) });
  }
}

const rank = (environment: string) => {
  const at = ENVIRONMENTS.findIndex((known) => known === environment);
  return at < 0 ? ENVIRONMENTS.length : at;
};
/** The number of a business reference (`INT-31`, `CONN-4`), for the order of the rows. */
const numberOf = (reference: string | null) => Number(/(\d+)\s*$/.exec(reference ?? '')?.[1] ?? Number.MAX_SAFE_INTEGER);
const byKey = <T>(rows: T[], key: (row: T) => Array<string | number>) => rows
  .map((row) => ({ row, keys: key(row) }))
  .sort((a, b) => a.keys.reduce<number>((order, value, i) => order || (typeof value === 'number'
    ? value - (b.keys[i] as number) : value.localeCompare(String(b.keys[i]), undefined, { sensitivity: 'base' })), 0))
  .map(({ row }) => row);

@Injectable()
export class InterfaceFileExportService {
  constructor(private readonly interfaces: InterfacesService) {}

  /**
   * The interface file of the interfaces the list keeps (`q`, `filters`, `shared_leg_id`) and of their instances the usage reads
   * keep (`environment`, `used_environment`, ...: every attachment by default), each value written once, on its
   * owner: interfaces, legs, definitions, configurations, instances, usages, then network links. Definitions and
   * configurations nobody uses are written without any interface filter, or those of `middleware_application_id`,
   * which also keeps only the interfaces of that middleware (`interfacesOfMiddleware`): the file of its "Legs" inventory.
   * Without Infrastructure, no link row, no server a job runs on and the warning `INTERFACE_FILE_LINKS_WITHHELD`. A constant number of queries.
   * `maxRows` is the ceiling of the file; only a spec lowers it.
   */
  async exportInterfaceFile(
    mg: EntityManager, reader: InterfaceUsageReader, query: Query, language: CsvLanguage, format: ExportFileFormat,
    maxRows = INTERFACE_FILE_MAX_ROWS,
  ): Promise<ListExportFile & { warnings: string[] }> {
    const { tenantId } = reader;
    const version = fileVersion(query.file_version);
    const selection = instanceSelection(query);
    const rawMiddleware = query.middleware_application_id;
    if (rawMiddleware !== undefined && rawMiddleware !== '' && (typeof rawMiddleware !== 'string' || !isUuid(rawMiddleware.trim()))) {
      throw interfaceQueryInvalid('middleware_application_id', 'middleware_application_id must be an id.');
    }
    const middleware = typeof rawMiddleware === 'string' && rawMiddleware.trim() ? rawMiddleware.trim().toLowerCase() : null;
    // A middleware's interfaces first: the bound on the interfaces applies to them, not to the workspace.
    const ofMiddleware = middleware ? await interfacesOfMiddleware(mg, reader, middleware) : undefined;
    if (ofMiddleware && ofMiddleware.length > MAX_INTERFACES) assertInterfaceFileSize(Number.MAX_SAFE_INTEGER, maxRows);
    const sharedLeg = sharedLegFilter(query);
    const listed = await this.interfaces.listIds({ ...query, limit: MAX_INTERFACES },
      { manager: mg, usageReader: reader, interfaceInstanceSelection: selection, interfaceIds: ofMiddleware, sharedLeg });
    if (listed.total > listed.ids.length) assertInterfaceFileSize(Number.MAX_SAFE_INTEGER, maxRows);
    const { q, filters } = parsePagination(query);
    const unused = middleware != null || !(q || (filters && Object.keys(filters).length) || hasInterfaceInstanceFilter(selection) || sharedLeg);
    const kept = new Set((await readInterfaceInstanceSelection(mg, tenantId, selection, listed.ids)).map((row) => row.interface_instance_id));

    const { rows, headers, warnings } = await readInterfaceTable(mg, reader, {
      ids: listed.ids, kept, middleware, unused, version, maxRows,
    });
    const sheet = 'Interfaces';
    const file = writeListExport({ format, language, filename: 'interfaces.csv', sheetNames: { en: sheet, fr: sheet, de: sheet, es: sheet },
      headers, rows });
    return { ...file, warnings };
  }
}

export type FileSelection = {
  ids: string[]; kept: Set<string>; middleware?: string | null; unused?: boolean;
  version: ReturnType<typeof fileVersion>; maxRows?: number;
  // A reimport names the exact inventory rows, including unused configurations.
  configurations?: string[]; definitions?: string[]; network?: boolean;
};

/** The same projection checks the structural cells of an extended upload under lock. */
export async function readInterfaceTable(mg: EntityManager, reader: InterfaceUsageReader, selection: FileSelection) {
  const { ids, kept, middleware, unused, version, maxRows } = selection;
  const { tenantId } = reader;
  const intfs: Array<{ id: string; reference: string; business_code: string | null; name: string; business_purpose: string | null; interface_type: string | null; data_category: string | null;
    source_application_id: string; target_application_id: string; route: string; lifecycle: string | null; middleware: string[] }> = await mg.query(
    `SELECT i.id, i.interface_reference AS reference, i.interface_id AS business_code, i.name, i.business_purpose, i.interface_type, i.data_category,
            i.source_application_id, i.target_application_id, i.integration_route_type AS route, i.lifecycle
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, ids]);
  // The declared middlewares of a route through one, read once for the file (the file sorts them by reference).
  const declared = await readDeclaredMiddleware(mg, tenantId, intfs.map((row) => row.id), 'a.id');
  for (const row of intfs) row.middleware = (declared.get(row.id) ?? []).map((application) => application.id);
  const interfaceRows = byKey(intfs, (row) => [numberOf(row.reference), row.id]);
  const position = new Map(interfaceRows.map((row, i) => [row.id, i]));
  const references = new Map(intfs.map((row) => [row.id, row.reference]));
  const referenceOf = (id: string) => references.get(id) ?? null;
  const legs = byKey(await readEffectiveLegs(mg, tenantId, ids, true), (leg) => [position.get(leg.interface_id)!, leg.order_index, leg.id]);
  const instances: Array<{ id: string; interface_id: string; environment: string; name: string | null; companies: number[] }> = byKey(await mg.query(
    `SELECT p.id, p.interface_id, p.environment, p.name
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[]) AND p.interface_id = ANY($3::uuid[])`, [tenantId, [...kept], ids]),
  (row: any) => [position.get(row.interface_id)!, rank(row.environment), row.name ?? '', row.id]);
  // The companies of the instances, read once for the file, in the order of their COMP-n.
  const restricted: Array<{ interface_instance_id: string; company_id: string }> = instances.length ? await mg.query(
    `SELECT ic.interface_instance_id, ic.company_id FROM interface_instance_companies ic
      WHERE ic.tenant_id = $1 AND ic.interface_instance_id = ANY($2::uuid[])`, [tenantId, instances.map((row) => row.id)]) : [];
  const numbers = new Map<string, number>((restricted.length ? await mg.query('SELECT c.id, c.item_number FROM companies c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])',
    [tenantId, [...new Set(restricted.map((row) => row.company_id))]]) : []).map((row: { id: string; item_number: number }) => [row.id, row.item_number]));
  const companiesOf = new Map<string, number[]>();
  for (const link of restricted) {
    if (!numbers.has(link.company_id)) continue;
    if (!companiesOf.has(link.interface_instance_id)) companiesOf.set(link.interface_instance_id, []);
    companiesOf.get(link.interface_instance_id)!.push(numbers.get(link.company_id)!);
  }
  for (const row of instances) row.companies = (companiesOf.get(row.id) ?? []).sort((a, b) => a - b);
  const instanceAt = new Map(instances.map((row, i) => [row.id, i]));
  const allUsages = await readEffectiveBindings(mg, tenantId, ids, new Map(legs.map(l => [l.id, l])));
  if (allUsages.some(u => !u.interface_instance_id || !u.leg_type)) throw incompatibleFile();
  const lifecycles = new Map(allUsages.map(u => [u.interface_instance_id, u.interface_instance_lifecycle]));
  const usages = byKey(allUsages
    .filter((usage) => usage.interface_instance_id && instanceAt.has(usage.interface_instance_id)),
  (usage) => [instanceAt.get(usage.interface_instance_id!)!, usage.order_index ?? Number.MAX_SAFE_INTEGER, usage.id]);
  // Refused before the shared values, deployments and links are read: these rows are written whatever follows.
  assertInterfaceFileSize(intfs.length + legs.length + instances.length + usages.length, maxRows);

  // What nobody uses, among the definitions and configurations of the middleware (or all), read by ids: tested for each row,
  // a planner with stale statistics scans the usages of the workspace each time.
  const unusedOf = async (candidates: string[], usedSql: string) => {
    const used = new Set((candidates.length ? await mg.query(usedSql, [tenantId, candidates]) : []).map((row: { id: string }) => row.id));
    return candidates.filter((id) => !used.has(id));
  };
  const unusedCandidates = async (sql: string): Promise<string[]> => (unused ? (await mg.query(sql, [tenantId, middleware])).map((row: { id: string }) => row.id) : []);
  const unusedConfigs = await unusedOf(await unusedCandidates(`SELECT c.id FROM interface_shared_configs c
      LEFT JOIN interface_shared_legs sl ON sl.tenant_id = c.tenant_id AND sl.id = c.shared_leg_id
     WHERE c.tenant_id = $1 AND ($2::uuid IS NULL OR sl.middleware_application_id = $2 OR
       (c.shared_leg_id IS NULL AND EXISTS (SELECT 1 FROM app_instances x WHERE x.tenant_id = c.tenant_id
         AND x.id = CASE c.leg_type WHEN 'extract' THEN c.target_instance_id ELSE c.source_instance_id END
         AND x.application_id = $2)))`),
  'SELECT DISTINCT b.shared_config_id AS id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.shared_config_id = ANY($2::uuid[])');
  const owners = [...usages.flatMap((u) => u.shared_config_id ?? []), ...unusedConfigs, ...(selection.configurations ?? [])];
  let extended = version === '2';
  if (!extended) {
    try {
      await assertLegacyFile(mg, tenantId, ids, owners);
    } catch (error) {
      if (version !== 'auto' || !(error instanceof ConflictException)) throw error;
      extended = true;
    }
  }
  type Treatment = Record<typeof treatmentFields[number], string | null>;
  const configs: Array<Technical & Treatment & { id: string; shared_leg_id: string | null; leg_type: string; source_instance_id: string; target_instance_id: string;
    source_environment: string | null; target_environment: string | null }> = await mg.query(
    `SELECT c.id, c.shared_leg_id, c.leg_type, ${treatmentFields.map(field => `c.${field}`).join(', ')}, c.source_instance_id, c.target_instance_id, s.environment AS source_environment,
            t.environment AS target_environment, c.integration_tool_application_id, ${TECHNICAL.map((field) => `c.${field}`).join(', ')}
       FROM interface_shared_configs c
       LEFT JOIN app_instances s ON s.tenant_id = c.tenant_id AND s.id = c.source_instance_id
       LEFT JOIN app_instances t ON t.tenant_id = c.tenant_id AND t.id = c.target_instance_id
      WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])`,
    [tenantId, owners]);
  if (configs.length !== new Set(owners).size) throw incompatibleFile();
  const candidates = await unusedCandidates(`SELECT sl.id FROM interface_shared_legs sl
     WHERE sl.tenant_id = $1 AND ($2::uuid IS NULL OR sl.middleware_application_id = $2)`);
  const legsOf: Array<{ id: string; shared_leg_id: string }> = candidates.length ? await mg.query(
    'SELECT l.id, l.shared_leg_id FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id = ANY($2::uuid[])', [tenantId, candidates]) : [];
  const unboundLegs = new Set(await unusedOf(legsOf.map((leg) => leg.id),
    'SELECT DISTINCT b.interface_leg_id AS id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.interface_leg_id = ANY($2::uuid[])'));
  const usedDefinitions = new Set(legsOf.filter((leg) => !unboundLegs.has(leg.id)).map((leg) => leg.shared_leg_id));
  const unusedDefinitions = candidates.filter((id) => !usedDefinitions.has(id));
  const definitions: Array<{ id: string; name: string; leg_type: string; business_application_id: string; middleware_application_id: string;
    trigger_type: string; integration_pattern: string; data_format: string; job_name: string | null }> = byKey(await mg.query(
    `SELECT sl.id, sl.name, sl.leg_type, sl.business_application_id, sl.middleware_application_id,
            sl.trigger_type, sl.integration_pattern, sl.data_format, sl.job_name
       FROM interface_shared_legs sl
      WHERE sl.tenant_id = $1 AND sl.id = ANY($2::uuid[])`,
    [tenantId, [...legs.map((leg) => leg.shared_leg_id), ...configs.map((config) => config.shared_leg_id), ...unusedDefinitions, ...(selection.definitions ?? [])].filter(Boolean)]),
  (row: any) => [row.name, row.id]);

  const definitionIds = new Set(definitions.map(d => d.id));
  if ([...legs, ...configs].some(row => row.shared_leg_id && !definitionIds.has(row.shared_leg_id))) throw incompatibleFile();
  if (extended && intfs.some(row => !row.reference)) throw incompatibleFile();
  const privateUsages = usages.filter((usage) => !usage.shared_config_id);
  const deployments = await readDeploymentCells(mg, tenantId,
    [...configs, ...usages].flatMap((row) => [row.source_instance_id, row.target_instance_id]));
  const definitionAt = new Map(definitions.map((row, i) => [row.id, i]));
  const configRows = byKey(configs, (row) => [definitionAt.get(row.shared_leg_id ?? '') ?? 0,
    deployments.get(row.source_instance_id) ?? '', deployments.get(row.target_instance_id) ?? '', row.id]);
  const applications = await readApplicationReferences(mg, tenantId, [
    ...legs.flatMap(l => [l.source_application_id ?? null, l.target_application_id ?? null]),
    ...intfs.flatMap((row) => [row.source_application_id, row.target_application_id, ...row.middleware]),
    ...definitions.flatMap((row) => [row.business_application_id, row.middleware_application_id]),
    ...[...configs, ...privateUsages].map((row) => row.integration_tool_application_id)]);
  // A missing business reference must not erase a local endpoint from the extended file.
  const app = (id: string | null) => (id ? applications.get(id) ?? (extended ? id : null) : null);
  const ends = (row: { source_instance_id: string; target_instance_id: string }) => ({
    source_deployment: deployments.get(row.source_instance_id) ?? null, target_deployment: deployments.get(row.target_instance_id) ?? null,
  });
  const technical = (row: Technical) => ({
    ...Object.fromEntries(TECHNICAL.map((field) => [field, row[field]])), integration_tool: app(row.integration_tool_application_id),
  });

  type Extra = Partial<Record<typeof EXTRA_HEADERS[number], string | null>>;
  type Cells = Partial<Record<InterfaceFileColumn, string | null>>;
  const rowOf = (type: InterfaceFileRowType, cells: Cells, extra: Extra = {}): Row => extended
    ? extendedRow({ ...cells, ...extra, row_type: type }) : interfaceFileRow(type, cells);
  const extendedRow = (cells: Cells & Extra): Row =>
    EXTENDED_HEADERS.map(key => key === 'file_version' ? '2' : cells[key] ?? null);
  const deploymentsOf = (row: { source_instance_id: string; target_instance_id: string }) => ({
    source_deployment_id: row.source_instance_id, target_deployment_id: row.target_instance_id,
  });
  const network = selection.network ?? (await readCrossReadAccess(mg, reader)).infrastructure;
  const output = (row: Partial<Treatment>) => Object.fromEntries(treatmentFields.map(field =>
    [field, field === 'job_runner_asset_id' && !network ? null : row[field] ?? null]));
  const rows: Row[] = [
    ...interfaceRows.map((row) => rowOf('interface', {
      ref: row.reference, business_code: row.business_code, name: row.name, business_purpose: row.business_purpose,
      interface_type: row.interface_type, data_category: row.data_category,
      source_application: app(row.source_application_id), target_application: app(row.target_application_id), route_type: row.route,
      middleware_applications: (extended || row.route === 'via_middleware') && row.middleware.every((id) => app(id))
        ? writeDesignationList(byKey(row.middleware.map((id) => app(id)!), (ref) => [numberOf(ref), ref])) || null : null,
      lifecycle: row.lifecycle,
    }, { interface_key: row.id })),
    ...legs.map((leg) => rowOf('leg', {
      ref: extended ? leg.id : null, interface: referenceOf(leg.interface_id), leg_type: leg.leg_type, definition: leg.shared_leg_id,
      ...(leg.shared_leg_id ? {} : { trigger_type: leg.trigger_type, integration_pattern: leg.integration_pattern, data_format: leg.data_format, job_name: leg.job_name }),
      ...(extended && { source_application: app(leg.source_application_id ?? null), target_application: app(leg.target_application_id ?? null) }),
    }, { flow_label: leg.flow_label, from_role: leg.from_role, to_role: leg.to_role, position: String(leg.order_index),
      from_relay: leg.from_relay_id, to_relay: leg.to_relay_id })),
    ...definitions.map((row) => rowOf('definition', {
      ref: row.id, name: row.name, leg_type: row.leg_type, business_application: app(row.business_application_id),
      middleware_application: app(row.middleware_application_id), trigger_type: row.trigger_type,
      integration_pattern: row.integration_pattern, data_format: row.data_format, job_name: row.job_name,
    })),
    ...configRows.map((row) => rowOf('configuration', {
      ref: row.id, definition: row.shared_leg_id, source_environment: row.source_environment, target_environment: row.target_environment,
      ...(extended && { leg_type: row.leg_type }), ...ends(row), ...technical(row),
    }, { ...deploymentsOf(row), ...output(row) })),
    ...instances.map((row) => rowOf('instance', {
      ref: row.id, interface: referenceOf(row.interface_id), name: row.name, environment: row.environment, lifecycle: lifecycles.get(row.id) ?? null,
      companies: writeDesignationList(row.companies.map((number) => `COMP-${number}`)) || null,
    })),
    ...usages.map((usage) => rowOf('usage', {
      interface: referenceOf(usage.interface_id), instance: usage.interface_instance_id, environment: usage.environment,
      leg_type: usage.leg_type, configuration: usage.shared_config_id,
      source_environment: usage.source_environment, target_environment: usage.target_environment, ...ends(usage),
      ...(usage.shared_config_id ? {} : technical(usage)), ...(extended && { ref: usage.id, status: usage.status,
        trigger_type: usage.trigger_type, integration_pattern: usage.integration_pattern }),
    }, { leg: usage.interface_leg_id, ...deploymentsOf(usage), ...(!usage.shared_config_id && output(usage)) })),
  ];

  if (extended) {
    const { declarations, steps } = await readDeliveryRoutes(mg, tenantId, ids);
    for (const pair of byKey(declarations, r => [r.output_leg_id, r.input_leg_id])) {
      rows.push(extendedRow({ row_type: 'contribution', interface: referenceOf(pair.interface_id),
        leg: pair.output_leg_id, upstream_leg: pair.input_leg_id, historical: String(pair.historical) }));
    }
    for (const step of byKey(steps, r => [r.output_leg_id, r.position])) {
      rows.push(extendedRow({ row_type: 'step', interface: referenceOf(step.interface_id),
        leg: step.output_leg_id, upstream_leg: step.step_leg_id, position: String(step.position) }));
    }
    for (const source of await readBindingSources(mg, tenantId, ids)) {
      if (instanceAt.has(source.interface_instance_id)) rows.push(extendedRow({
        row_type: 'source', instance: source.interface_instance_id, usage: source.output_binding_id,
        upstream_leg: source.upstream_leg_id, upstream_usage: source.upstream_binding_id,
      }));
    }
    for (const scope of await readExclusions(mg, tenantId, ids)) {
      if (!instanceAt.has(scope.instance_id)) continue;
      for (const leg of scope.leg_ids) {
        rows.push(extendedRow({ row_type: 'exclusion', instance: scope.instance_id, leg }));
      }
    }
  }

  const warnings: string[] = [];
  if (network) {
    const links: Array<{ id: string; connection: string; notes: string | null; interface_binding_id: string | null; shared_config_id: string | null }> = await mg.query(
      `SELECT x.id, cn.connection_reference AS connection, x.notes, x.interface_binding_id, x.shared_config_id
         FROM interface_connection_links x
         JOIN connections cn ON cn.tenant_id = x.tenant_id AND cn.id = x.connection_id
        WHERE x.tenant_id = $1 AND (x.interface_binding_id = ANY($2::uuid[]) OR x.shared_config_id = ANY($3::uuid[]))`,
      [tenantId, privateUsages.map((usage) => usage.id), configs.map((config) => config.id)]);
    const usageOf = new Map(usages.map((usage) => [usage.id, usage]));
    const owners = new Map<string, number>([...configRows.map((row, i) => [row.id, i] as const),
      ...usages.map((usage, i) => [usage.id, configRows.length + i] as const)]);
    for (const link of byKey(links, (row) => [owners.get((row.shared_config_id ?? row.interface_binding_id)!)!, numberOf(row.connection), row.connection])) {
      const usage = link.interface_binding_id ? usageOf.get(link.interface_binding_id) : undefined;
      rows.push(rowOf('link', usage
        ? { ...(extended && { ref: link.id }), interface: referenceOf(usage.interface_id), instance: usage.interface_instance_id, leg_type: usage.leg_type, connection: link.connection, notes: link.notes }
        : { configuration: link.shared_config_id, connection: link.connection, notes: link.notes, ...(extended && { ref: link.id }) }, { usage: usage?.id }));
    }
  } else {
    warnings.push(INTERFACE_FILE_LINKS_WITHHELD);
  }
  assertInterfaceFileSize(rows.length, maxRows);
  const headers = extended ? EXTENDED_HEADERS : INTERFACE_FILE_HEADERS;
  if (extended) {
    const count = headers.indexOf('row_count');
    for (const cells of rows) cells[count] = String(rows.length);
  }
  return { rows, headers, warnings };
}

/**
 * The interfaces of a middleware's inventory and more: those that declare it, those with a leg on one of its
 * definitions, and those with a usage whose extract or load runs through one of its deployments. A middleware of
 * another tenant, or unknown, is not found, as by the inventory (the reader is checked first).
 */
async function interfacesOfMiddleware(mg: EntityManager, reader: InterfaceUsageReader, middleware: string): Promise<string[]> {
  await assertInterfaceUsageReader(mg, reader);
  const found = await mg.query('SELECT 1 FROM applications WHERE tenant_id = $1 AND id = $2', [reader.tenantId, middleware]);
  if (!found.length) throw new NotFoundException('Application not found');
  // By ids, one table at a time: tested for each interface of the workspace, a planner with stale statistics scans
  // the links, legs and usages of the workspace each time.
  const ids = async (sql: string, list: unknown = middleware): Promise<string[]> =>
    (Array.isArray(list) && !list.length ? [] : (await mg.query(sql, [reader.tenantId, list])).map((row: { id: string }) => row.id));
  const declaring = await ids('SELECT m.interface_id AS id FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.application_id = $2');
  const onDefinitions = await ids('SELECT l.interface_id AS id FROM interface_legs l WHERE l.tenant_id = $1 AND l.shared_leg_id = ANY($2::uuid[])',
    await ids('SELECT sl.id FROM interface_shared_legs sl WHERE sl.tenant_id = $1 AND sl.middleware_application_id = $2'));
  const deployments = new Set(await ids('SELECT s.id FROM app_instances s WHERE s.tenant_id = $1 AND s.application_id = $2'));
  const through: Array<{ interface_id: string; interface_leg_id: string; source_instance_id: string; target_instance_id: string }> = deployments.size
    ? await mg.query(`SELECT b.interface_id, b.interface_leg_id, b.source_instance_id, b.target_instance_id FROM interface_bindings b
        WHERE b.tenant_id = $1 AND (b.source_instance_id = ANY($2::uuid[]) OR b.target_instance_id = ANY($2::uuid[]))`, [reader.tenantId, [...deployments]]) : [];
  const legs = new Map<string, { interface_id: string; leg_type: string }>((through.length ? await mg.query(
    'SELECT l.id, l.interface_id, l.leg_type FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
    [reader.tenantId, [...new Set(through.map((row) => row.interface_leg_id))]]) : []).map((row: any) => [row.id, row]));
  const running = through.filter((row) => {
    const leg = legs.get(row.interface_leg_id);
    return leg?.interface_id === row.interface_id && (leg.leg_type === 'extract' || leg.leg_type === 'load')
      && deployments.has(leg.leg_type === 'extract' ? row.target_instance_id : row.source_instance_id);
  }).map((row) => row.interface_id);
  return ids('SELECT i.id FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])', [...new Set([...declaring, ...onDefinitions, ...running])]);
}

/** The `APP-n` of each application that has one (set at insertion by `trg_applications_sequential_id`). */
async function readApplicationReferences(mg: EntityManager, tenantId: string, ids: Array<string | null>): Promise<Map<string, string | null>> {
  const rows: Array<{ id: string; reference: string | null }> = await mg.query(
    `SELECT a.id, a.sequential_id AS reference FROM applications a WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[])`,
    [tenantId, [...new Set(ids.filter(Boolean))]]);
  return new Map(rows.map((row) => [row.id, row.reference]));
}

/**
 * The designation of each deployment (`writeDeploymentDesignation`), its companies sorted by name; none for a
 * deployment whose application has no `APP-n`. A company is a homonym when the import, which reads a name
 * trimmed and in any case, would find another company of the workspace by it.
 */
async function readDeploymentCells(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, string>> {
  // Its subquery runs once per deployment the file names (a few per application), not per interface.
  const rows: Array<{ id: string; application: string | null; environment: string; name: string | null; companies: DeploymentCompanyCell[] | null }> = await mg.query(
    `WITH homonyms AS (SELECT lower(btrim(o.name)) AS name FROM companies o WHERE o.tenant_id = $1 GROUP BY 1 HAVING count(*) > 1)
     SELECT s.id, a.sequential_id AS application, s.environment, s.name,
            (SELECT jsonb_agg(jsonb_build_object('name', c.name, 'item_number', c.item_number,
                      'homonym', lower(btrim(c.name)) IN (SELECT h.name FROM homonyms h)) ORDER BY lower(c.name), c.id)
               FROM app_instance_companies l JOIN companies c ON c.tenant_id = l.tenant_id AND c.id = l.company_id
              WHERE l.tenant_id = s.tenant_id AND l.app_instance_id = s.id) AS companies
       FROM app_instances s JOIN applications a ON a.tenant_id = s.tenant_id AND a.id = s.application_id
      WHERE s.tenant_id = $1 AND s.id = ANY($2::uuid[])`,
    [tenantId, [...new Set(ids.filter(Boolean))]]);
  return new Map(rows.filter((row) => row.application)
    .map((row) => [row.id, writeDeploymentDesignation(row.application!, row.environment, row.name, row.companies ?? [])]));
}
