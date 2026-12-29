import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { writeListExport, type ListExportFile } from '../common/csv/list-export';
import type { CsvLanguage } from '../common/csv-sheet/types';
import type { ExportFileFormat } from '../common/xlsx/format';
import { readBindingSources } from '../interface-bindings/interface-delivery-paths';
import { readExclusions } from '../interface-bindings/interface-instance-scope';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import { interfaceBadRequest } from '../interfaces/interface-companies';
import { readDeliveryRoutes } from '../interfaces/interface-deliveries';
import { readInterfaceInstanceSelection } from '../interfaces/interface-instance-selection';
import { instanceSelection } from '../interfaces/interface-read-query';
import { readDeclaredMiddleware } from '../interfaces/interface-middleware';
import { JOB_VALUES, type InterfaceJob } from '../interfaces/interface-jobs';
import { readEffectiveBindings, readEffectiveLegs } from '../interfaces/interface-usage-read';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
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
   * The interface file of the interfaces the list keeps (`q`, `filters`) and of their instances the usage reads
   * keep (`environment`, `used_environment`, ...: every attachment by default), each value written once:
   * interfaces, legs, instances, jobs, usages, then network links.
   * Without Infrastructure, no link row, no server a job runs on and the warning `INTERFACE_FILE_LINKS_WITHHELD`. A constant number of queries.
   * `maxRows` is the ceiling of the file; only a spec lowers it.
   */
  async exportInterfaceFile(
    mg: EntityManager, reader: InterfaceUsageReader, query: Query, language: CsvLanguage, format: ExportFileFormat,
    maxRows = INTERFACE_FILE_MAX_ROWS,
  ): Promise<ListExportFile & { warnings: string[] }> {
    const { tenantId } = reader;
    const sheet = 'Interfaces';
    const write = (filename: string, headers: readonly string[], rows: Parameters<typeof writeListExport>[0]['rows']) => writeListExport({
      format, language, filename, sheetNames: { en: sheet, fr: sheet, de: sheet, es: sheet }, headers: [...headers], rows,
    });
    // The empty file of the import dialog: the columns, no row.
    if (query.scope === 'template') return { ...write('interfaces_template.csv', INTERFACE_FILE_HEADERS, []), warnings: [] };
    const version = fileVersion(query.file_version);
    const selection = instanceSelection(query);
    const listed = await this.interfaces.listIds({ ...query, limit: MAX_INTERFACES },
      { manager: mg, usageReader: reader, interfaceInstanceSelection: selection });
    if (listed.total > listed.ids.length) assertInterfaceFileSize(Number.MAX_SAFE_INTEGER, maxRows);
    const kept = new Set((await readInterfaceInstanceSelection(mg, tenantId, selection, listed.ids)).map((row) => row.interface_instance_id));

    const { rows, headers, warnings } = await readInterfaceTable(mg, reader, {
      ids: listed.ids, kept, version, maxRows,
    });
    return { ...write('interfaces.csv', headers, rows), warnings };
  }
}

export type FileSelection = {
  ids: string[]; kept: Set<string>;
  version: ReturnType<typeof fileVersion>; maxRows?: number;
  network?: boolean;
};

/** The same projection checks the structural cells of an extended upload under lock. */
export async function readInterfaceTable(mg: EntityManager, reader: InterfaceUsageReader, selection: FileSelection) {
  const { ids, kept, version, maxRows } = selection;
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
  // Refused before the deployments and links are read: these rows are written whatever follows.
  assertInterfaceFileSize(intfs.length + legs.length + instances.length + usages.length + new Set(usages.flatMap((usage) => usage.jobs.map((job) => job.id))).size, maxRows);

  let extended = version === '2';
  if (!extended) {
    try {
      await assertLegacyFile(mg, tenantId, ids);
    } catch (error) {
      if (version !== 'auto' || !(error instanceof ConflictException)) throw error;
      extended = true;
    }
  }
  if (extended && intfs.some(row => !row.reference)) throw incompatibleFile();
  const network = selection.network ?? (await readCrossReadAccess(mg, reader)).infrastructure;
  // Each job once, in the order the flows first name it.
  const jobs = [...new Map(usages.flatMap((usage) => usage.jobs).map((job): [string, InterfaceJob] => [job.id, job])).values()];
  const servers = !network ? new Map<string, string>() : await readServerReferences(mg, tenantId, jobs.flatMap((job) => job.runner_asset_id ?? []));
  const deployments = await readDeploymentCells(mg, tenantId, [
    ...usages.flatMap((row) => [row.source_instance_id, row.target_instance_id]), ...jobs.flatMap((job) => job.runner_instance_id ?? [])]);
  const applications = await readApplicationReferences(mg, tenantId, [
    ...legs.flatMap(l => [l.source_application_id ?? null, l.target_application_id ?? null]),
    ...intfs.flatMap((row) => [row.source_application_id, row.target_application_id, ...row.middleware])]);
  // A missing business reference must not erase a local endpoint from the extended file.
  const app = (id: string | null) => (id ? applications.get(id) ?? (extended ? id : null) : null);
  const ends = (row: { source_instance_id: string; target_instance_id: string }) => ({
    source_deployment: deployments.get(row.source_instance_id) ?? null, target_deployment: deployments.get(row.target_instance_id) ?? null,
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
      ref: extended ? leg.id : null, interface: referenceOf(leg.interface_id), leg_type: leg.leg_type,
      trigger_type: leg.trigger_type, integration_pattern: leg.integration_pattern, data_format: leg.data_format, job_name: leg.job_name,
      ...(extended && { source_application: app(leg.source_application_id ?? null), target_application: app(leg.target_application_id ?? null) }),
    }, { flow_label: leg.flow_label, from_role: leg.from_role, to_role: leg.to_role, position: String(leg.order_index),
      from_relay: leg.from_relay_id, to_relay: leg.to_relay_id })),
    ...instances.map((row) => rowOf('instance', {
      ref: row.id, interface: referenceOf(row.interface_id), name: row.name, environment: row.environment, lifecycle: lifecycles.get(row.id) ?? null,
      companies: writeDesignationList(row.companies.map((number) => `COMP-${number}`)) || null,
    })),
    ...jobs.map((job) => rowOf('job', {
      ref: job.id, name: job.name, roles: writeDesignationList(job.roles) || null,
      runs_on: job.runner_instance_id ? deployments.get(job.runner_instance_id) ?? null : servers.get(job.runner_asset_id ?? '') ?? null,
      ...Object.fromEntries(JOB_VALUES.map((field) => [field, job[field]])),
    })),
    ...usages.map((usage) => rowOf('usage', {
      interface: referenceOf(usage.interface_id), instance: usage.interface_instance_id, environment: usage.environment,
      leg_type: usage.leg_type,
      source_environment: usage.source_environment, target_environment: usage.target_environment, ...ends(usage),
      status: usage.status, jobs: writeDesignationList(usage.jobs.map((job) => job.id)) || null, ...(extended && { ref: usage.id }),
    }, { leg: usage.interface_leg_id, ...deploymentsOf(usage) })),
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
    const links: Array<{ id: string; connection: string; notes: string | null; interface_binding_id: string }> = await mg.query(
      `SELECT x.id, cn.connection_reference AS connection, x.notes, x.interface_binding_id
         FROM interface_connection_links x
         JOIN connections cn ON cn.tenant_id = x.tenant_id AND cn.id = x.connection_id
        WHERE x.tenant_id = $1 AND x.interface_binding_id = ANY($2::uuid[])`,
      [tenantId, usages.map((usage) => usage.id)]);
    const usageOf = new Map(usages.map((usage) => [usage.id, usage]));
    const usageAt = new Map(usages.map((usage, i) => [usage.id, i]));
    for (const link of byKey(links, (row) => [usageAt.get(row.interface_binding_id)!, numberOf(row.connection), row.connection])) {
      const usage = usageOf.get(link.interface_binding_id)!;
      rows.push(rowOf('link', { ...(extended && { ref: link.id }), interface: referenceOf(usage.interface_id), instance: usage.interface_instance_id,
        leg_type: usage.leg_type, connection: link.connection, notes: link.notes }, { usage: usage.id }));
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

/** The `AST-n` of each server a job runs on. */
async function readServerReferences(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, string>> {
  const rows: Array<{ id: string; reference: string }> = ids.length ? await mg.query(
    'SELECT id, asset_reference AS reference FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND asset_reference IS NOT NULL', [tenantId, [...new Set(ids)]]) : [];
  return new Map(rows.map((row) => [row.id, row.reference]));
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
