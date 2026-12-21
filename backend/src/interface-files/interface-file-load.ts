import { duplicateAfter, duplicatePath, readDuplicateState } from '../interface-bindings/interface-duplicates';
import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditSourceOptions } from '../audit/audit.service';
import { readMasterDataFile, type ImportReportError } from '../common/csv-sheet/master-data';
import { CSV_ROW_CAP, type CsvLanguage } from '../common/csv-sheet/types';
import { rowCapMessage } from '../common/csv-sheet/read';
import { uploadedBytes } from '../common/upload';
import { InterfaceBindingsService } from '../interface-bindings/interface-bindings.service';
import {
  InterfaceInstanceCommandsService, assertInterfaceWriter, stable, type InterfaceInstanceChangePreview,
} from '../interface-bindings/interface-instance-commands.service';
import { interfaceChangeFingerprint } from '../interface-bindings/interface-path-rule';
import { InterfaceSharingCommandsService } from '../interface-bindings/interface-sharing-commands.service';
import { catalogRefusalDetailOf } from '../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { interfaceBadRequest, lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { commandRefusal, readInterfaceVersions, readSharingReach, underSavepoint } from '../interfaces/interface-composition';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import { readEffectiveLegs, type InterfacePath } from '../interfaces/interface-usage-read';
import { InterfacesService } from '../interfaces/services/interfaces.service';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { classifyInterfaceFile, type InterfaceFileRowResult, type InterfaceFileState } from './interface-file-classify';
import { EXTENDED_HEADERS, EXTRA_HEADERS, fileVersion, incompatibleFile, assertLegacyFile } from './interface-file-version';
import { extendedFilePlan } from './interface-file-extended';
import { IsolatedInterfaceEditor } from '../interfaces/isolated-interface-editor';
import { interfaceFileReport, readInterfaceFileState, type InterfaceFileGap, type InterfaceFileReport } from './interface-file-import';

/**
 * The check (`dryRun`) and the load of an interface file, as the creation of a series: the file is read and
 * classified, the workspace locked in the order of the repository and read again, then the rows that create or
 * update a record become the commands of the repository under a savepoint. The check rolls them back and
 * returns their effect with a fingerprint; the load keeps them only when no row is refused and the fingerprint
 * holds, all or nothing. A refused command is the error of its row. An unchanged row costs no command.
 */

/**
 * The interfaces one file creates or changes at most (an interface row, or a leg, an instance, a usage or a link written).
 * A check holds its locks and the reference counter while it composes, about 25 ms an interface: 100 hold them 2.5 s.
 */
export const INTERFACE_FILE_MAX_INTERFACES = 100;
const SAVEPOINT = 'interface_file';
/** A file column as the commands name it. */
const KEYS: Record<string, string> = {
  business_code: 'interface_id', route_type: 'integration_route_type', source_application: 'source_application_id',
  target_application: 'target_application_id', middleware_applications: 'middleware_application_ids', business_application: 'business_application_id',
  middleware_application: 'middleware_application_id', integration_tool: 'integration_tool_application_id', source_deployment: 'source_instance_id',
  target_deployment: 'target_instance_id', companies: 'company_ids',
};
/** The file column a catalog refusal names, by the settings list it comes from. */
const CATALOG_COLUMNS: Record<string, string> = {
  interfaceDataCategories: 'data_category', interfaceTriggerTypes: 'trigger_type', interfacePatterns: 'integration_pattern', interfaceFormats: 'data_format',
};
const uniq = (ids: Array<string | null | undefined>) => [...new Set(ids.filter((id): id is string => !!id))].sort();
const isNew = (handle: string) => handle.startsWith('new:') || handle.startsWith('auto:');
/** The rows the load writes. */
const written = (results: InterfaceFileRowResult[]) => results.filter((r) => !r.error && (r.outcome === 'create' || r.outcome === 'update'));
/** The shared reader refuses a file past its row cap in words only: the interface file gives that refusal its code. */
function withRowCapCode(error: unknown): unknown {
  if (!(error instanceof BadRequestException)) return error;
  const answer = error.getResponse();
  const message = typeof answer === 'string' ? answer : (answer as { message?: unknown }).message;
  return message === rowCapMessage()
    ? interfaceBadRequest('INTERFACE_FILE_TOO_MANY_ROWS', `${rowCapMessage()} Split it into several files.`, { max: CSV_ROW_CAP })
    : error;
}
const body = (values: Record<string, unknown> = {}) => Object.fromEntries(Object.entries(values)
  .map(([column, value]) => [KEYS[column] ?? column, column === 'companies' && value === null ? [] : value]));

export type InterfaceFileLoadOptions = { dryRun: boolean; version?: unknown; fingerprint?: string | null; audit?: AuditSourceOptions };

@Injectable()
export class InterfaceFileLoadService {
  constructor(
    private readonly interfaces: InterfacesService,
    private readonly instances: InterfaceInstanceCommandsService,
    private readonly sharing: InterfaceSharingCommandsService,
    private readonly bindings: InterfaceBindingsService,
    private readonly settings: ItOpsSettingsService,
    @Optional() private readonly isolated?: IsolatedInterfaceEditor,
  ) {}

  /**
   * The check, or the load. A load with a refused row: 400 with the report. A fingerprint of another state: 409
   * `INTERFACE_CHANGE_PREVIEW_CHANGED`; a gap to confirm without a fingerprint: 409 `INTERFACE_CHANGE_CONFIRMATION_REQUIRED`;
   * both carry the report as `preview`. Nothing is written on a refusal.
   */
  async importFile(mg: EntityManager, actor: InterfaceUsageReader, file: Express.Multer.File | undefined, language: CsvLanguage,
    opts: InterfaceFileLoadOptions): Promise<InterfaceFileReport> {
    await assertInterfaceWriter(mg, actor);
    const { tenantId } = actor;
    if (!file) throw interfaceBadRequest('INTERFACE_FILE_MISSING', 'Choose a file to import.');
    const version = fileVersion(opts.version);
    const read = await readMasterDataFile({ file: uploadedBytes(file), fields: EXTENDED_HEADERS, keys: [['row_type']], language })
      .catch((error: unknown) => { throw withRowCapCode(error); });
    if (read.headerError) {
      const report = interfaceFileReport(read, [], opts.dryRun, [], null);
      if (opts.dryRun) return report;
      throw new BadRequestException(report);
    }
    // Two checks or loads of one workspace wait for each other, before anything is read: the second reads what the first wrote.
    await mg.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`interface_file:${tenantId}`]);
    const extended = EXTRA_HEADERS.some(key => read.present.includes(key));
    if ((version === '1' && extended) || (version === '2' && !extended)) throw incompatibleFile();
    if (extended) {
      await this.settings.lockSettingsForWrite(tenantId, mg);
      const { scope, locked, results, table } = await extendedFilePlan(mg, actor, read, !!this.isolated);
      this.checkLimit(uniq(written(results).map(r => r.of?.interface)));
      return this.finish(mg, actor, opts, read, results, scope, locked, table, [], true);
    }
    const seen = await readInterfaceFileState(mg, actor, read.rows);
    const before = classifyInterfaceFile(read.rows, seen);
    const touched = uniq(written(before).map((r) => (r.type === 'interface' ? r.handle : r.of?.interface)));
    this.checkLimit(touched);

    // The order of the repository: tenant, applications, deployments, INTs, instances, shared resources, bindings.
    const scope = await this.scopeOf(mg, tenantId, seen, before);
    await this.settings.lockSettingsForWrite(tenantId, mg);
    await lockInterfaceWriteScope(mg, tenantId, scope.interfaceIds, { deploymentIds: scope.deploymentIds, applicationIds: scope.applicationIds });
    const locked = await lockInterfaceInstances(mg, tenantId, scope.interfaceIds, { sharing: { sharedLegIds: scope.legIds, sharedConfigIds: scope.configIds } });
    // Read again under the locks; a record that appeared since chose no lock: the state changed, without a check to show.
    const state = await readInterfaceFileState(mg, actor, read.rows);
    const results = classifyInterfaceFile(read.rows, state);
    const now = await this.scopeOf(mg, tenantId, state, results);
    if ((Object.keys(now) as Array<keyof typeof now>).some((set) => { const held = new Set(scope[set]); return now[set].some((id) => !held.has(id)); })) {
      throw new ConflictException(opts.dryRun ? { code: 'retry', message: 'The interfaces changed meanwhile. Check the file again.' }
        : { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interfaces changed since the check. Check the file again.' });
    }
    const canonical = Object.fromEntries(Object.entries(state).map(([set, rows]) => [set, Array.isArray(rows) ? rows.map(stable).sort() : rows]));
    await assertLegacyFile(mg, tenantId, scope.interfaceIds, scope.configIds);
    return this.finish(mg, actor, opts, read, results, scope.interfaceIds, locked, canonical, state.deployments, false);
  }

  private checkLimit(touched: string[]) {
    if (touched.length > INTERFACE_FILE_MAX_INTERFACES) {
      throw interfaceBadRequest('INTERFACE_FILE_TOO_MANY_INTERFACES', `A file changes ${INTERFACE_FILE_MAX_INTERFACES} interfaces at most: split it.`,
        { max: INTERFACE_FILE_MAX_INTERFACES, count: touched.length });
    }
  }

  private async finish(
    mg: EntityManager, actor: InterfaceUsageReader, opts: InterfaceFileLoadOptions, read: Awaited<ReturnType<typeof readMasterDataFile>>,
    results: InterfaceFileRowResult[], ids: string[], locked: Awaited<ReturnType<typeof lockInterfaceInstances>>,
    canonical: unknown, deployments: InterfaceFileState['deployments'], extended: boolean,
  ) {
    const { tenantId, userId } = actor;
    const fingerprint = interfaceChangeFingerprint({
      tenant_id: tenantId, user_id: userId, usages: await readInterfaceVersions(mg, tenantId, ids),
      deployments, company_ids: [], shared: [...locked.sharing?.definitions ?? [], ...locked.sharing?.configurations ?? []],
      operation: createHash('sha256').update(stable({ rows: read.rows.map((row) => row.cells), state: canonical })).digest('hex'),
    });

    const given = opts.fingerprint ?? null;
    const audit = { ...opts.audit, sourceRef: opts.audit?.sourceRef ?? randomUUID() };
    const accepted = (report: InterfaceFileReport) => report.ok && (given ? given === fingerprint : !extended && !report.requires_confirmation);
    const report = await underSavepoint(mg, SAVEPOINT, (done) => !opts.dryRun && accepted(done), async () => {
      const gaps = await this.compose(results, actor, mg, audit, ids, extended);
      return interfaceFileReport(read, results, opts.dryRun, gaps, fingerprint);
    });
    if (opts.dryRun || accepted(report)) return report;
    const preview = { ...report, dryRun: true };
    if (given && given !== fingerprint) {
      throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interfaces changed since the check. Check the file again.', preview });
    }
    if (!report.ok) throw new BadRequestException(report);
    throw new ConflictException({ code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This file needs a confirmation on its check.', preview });
  }

  /**
   * What the load locks: the stored INTs its rows write, the stored definitions and configurations they change or use
   * and the INTs those reach, the applications the file names and their deployments.
   */
  private async scopeOf(mg: EntityManager, tenantId: string, state: InterfaceFileState, results: InterfaceFileRowResult[]) {
    const rows = written(results);
    const stored = (handle: string | null | undefined) => (handle && !isNew(handle) ? [handle] : []);
    const legIds = uniq(rows.flatMap((r) => (r.type === 'definition' ? stored(r.handle) : stored(r.of?.definition))));
    const configIds = uniq(rows.flatMap((r) => (r.type === 'configuration' ? stored(r.handle) : stored(r.of?.configuration))));
    const reach = await readSharingReach(mg, tenantId, legIds, configIds);
    return {
      interfaceIds: uniq([...rows.flatMap((r) => stored(r.type === 'interface' ? r.handle : r.of?.interface)), ...reach.interface_ids]),
      applicationIds: uniq(state.applications.map((row) => row.id)),
      deploymentIds: uniq([...state.deployments.map((row) => row.id), ...reach.deployment_ids]),
      legIds, configIds,
    };
  }

  /**
   * The commands of the rows that create or update a record, kind after kind; a refused one becomes the error of
   * its row, a row whose record is not written (`new:` or `auto:` handle) refuses the rows that name it.
   */
  private async compose(results: InterfaceFileRowResult[], actor: InterfaceUsageReader, mg: EntityManager, audit: AuditSourceOptions, locked: string[], extended: boolean): Promise<InterfaceFileGap[]> {
    const { tenantId, userId } = actor;
    // A file can swap two jobs or supply the distinguishing link on a later row.
    const before = await readDuplicateState(mg, tenantId, locked);
    const opts = { manager: mg, audit, duplicateBatch: true };
    const gaps: InterfaceFileGap[] = [];
    const ids = new Map<string, string>();
    const live = (type: string, outcome?: string) => results.filter((r) => r.type === type && !r.error && (outcome ? r.outcome === outcome : r.outcome !== 'unchanged'));
    const fail = (r: InterfaceFileRowResult, error: Omit<ImportReportError, 'row'>) => {
      r.error ??= { row: r.row, ...error };
      r.outcome = 'error';
    };
    /** The stored id of `handle`, or null (and the row refused) when its row wrote nothing. */
    const id = (r: InterfaceFileRowResult, handle: string | null | undefined): string | null => {
      const found = !handle ? null : ids.get(handle) ?? (isNew(handle) ? null : handle);
      if (handle && !found) fail(r, { code: 'INTERFACE_FILE_REF_REFUSED', message: 'This row names a record the load does not write.', params: {} });
      return found;
    };
    /** Runs a command for `r`; a refusal goes on the row `blamed` names (a binding of its blocker), else on `r`. */
    const run = async <T>(r: InterfaceFileRowResult, command: () => Promise<T>, blamed?: (params: Record<string, unknown>) => InterfaceFileRowResult | undefined): Promise<T | null> => {
      try {
        return await command();
      } catch (error) {
        const refusal = commandRefusal(error);
        const [first] = refusal.blockers ?? [];
        const params = first?.params ?? refusal.params ?? {};
        const catalog = catalogRefusalDetailOf(error);
        const column = catalog?.list ? CATALOG_COLUMNS[catalog.list] : undefined;
        fail(blamed?.(params) ?? r, { code: column ? 'INTERFACE_FILE_VALUE_INVALID' : first?.code ?? refusal.code ?? 'INTERFACE_FILE_ROW_REFUSED',
          message: String(first?.message ?? refusal.message ?? ''), ...(column ? { column } : {}),
          params: Object.fromEntries(Object.entries(params).map(([key, value]) => [key, typeof value === 'number' ? value : typeof value === 'string' ? value : JSON.stringify(value)])) });
        return null;
      }
    };
    /** A sharing command, previewed then applied on that preview; a change of a stored resource for every user (`forAll`) is a gap. */
    const shared = (r: InterfaceFileRowResult, command: Record<string, unknown>, forAll = false) => run(r, async () => {
      const shown = await this.sharing.preview(command, actor, opts);
      if (forAll && shown.requires_confirmation) {
        const { interface_count, interface_instance_count, environment_count } = shown.scope;
        gaps.push({ row: r.row, code: 'INTERFACE_FILE_SHARED_CHANGE', operation: String(command.operation), scope: { interface_count, interface_instance_count, environment_count } });
      }
      return this.sharing.apply(command, actor, { ...opts, fingerprint: shown.fingerprint });
    });
    /** An instance command; one that leaves a usage outside its attachment asks for a confirmation: a gap, then applied on its preview. */
    const flow = (r: InterfaceFileRowResult, command: Record<string, unknown>, blamed?: (params: Record<string, unknown>) => InterfaceFileRowResult | undefined) => run(r, async () => {
      try {
        return await this.instances.apply(command, actor, opts);
      } catch (error) {
        const answer = error instanceof HttpException && error.getStatus() === 409 ? error.getResponse() as { code?: string; preview?: InterfaceInstanceChangePreview } : null;
        if (answer?.code !== 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED' || !answer.preview) throw error;
        const gap: InterfaceFileGap = { row: r.row, code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT', operation: String(command.operation), environments: [...answer.preview.gaps.created, ...answer.preview.gaps.changed]
          .flatMap(({ after }) => (after ? [{ source_environment: after.source_environment, target_environment: after.target_environment,
            cross_environment: after.cross_environment, outside_interface_instance_environment: after.outside_interface_instance_environment }] : [])) };
        gaps.push(gap);
        const path = await this.instances.apply(command, actor, { ...opts, fingerprint: answer.preview.fingerprint });
        // Two instances of one attachment: the gap names the one it is about.
        if (path) gap.instance = { name: path.name?.trim() || null, environment: path.environment };
        return path;
      }
    }, blamed);

    // Interfaces, then the legs: a new INT comes with the legs of its route, which its leg rows take.
    for (const r of live('interface')) {
      if (r.outcome === 'create') {
        const made = await run(r, () => this.interfaces.create(body(r.values), tenantId, userId, opts));
        if (made) ids.set(r.handle!, made.id);
      } else {
        await run(r, () => this.interfaces.update(r.handle!, body(r.values), tenantId, userId, opts));
      }
    }
    const createdLegs = await readEffectiveLegs(mg, tenantId, uniq(live('interface', 'create').map((r) => ids.get(r.handle!))));
    const legs = live('leg');
    for (const r of legs) {
      const iface = id(r, r.of?.interface);
      if (!iface) continue;
      const leg = r.outcome === 'create' ? createdLegs.find((one) => one.interface_id === iface && one.leg_type === r.of?.leg_type)?.id : r.handle!;
      if (!leg) {
        fail(r, { code: 'INTERFACE_LEG_NOT_FOUND', message: 'The route of this interface has no leg of this type.', column: 'leg_type', params: { leg_type: r.of?.leg_type ?? '' } });
        continue;
      }
      ids.set(r.handle!, leg);
      if (!r.of?.definition && Object.keys(r.values ?? {}).length) {
        await run(r, () => this.interfaces.updateLegs(iface, { items: [{ id: leg, ...r.values }] }, tenantId, userId, opts));
      }
    }
    // Definitions, the new legs that use them, configurations.
    for (const r of live('definition')) {
      const done = await shared(r, r.outcome === 'create' ? { operation: 'create_shared_leg', ...body(r.values) }
        : { operation: 'update_shared_leg', shared_leg_id: r.handle, ...body(r.values) }, r.outcome === 'update');
      const made = done?.creates.find((item) => item.table === 'interface_shared_legs');
      if (made) ids.set(r.handle!, made.id);
    }
    for (const r of legs.filter((one) => one.outcome === 'create' && !one.error && one.of?.definition)) {
      const definition = id(r, r.of?.definition);
      if (definition) await shared(r, { operation: 'attach_leg', interface_leg_id: ids.get(r.handle!), shared_leg_id: definition });
    }
    for (const r of live('configuration')) {
      const definition = r.outcome === 'create' ? id(r, r.of?.definition) : null;
      if (r.outcome === 'create' && !definition) continue;
      const done = await shared(r, r.outcome === 'create' ? { operation: 'create_shared_config', shared_leg_id: definition, ...body(r.values) }
        : { operation: 'update_shared_config', shared_config_id: r.handle, ...body(r.values) }, r.outcome === 'update');
      const made = done?.creates.find((item) => item.table === 'interface_shared_configs');
      if (made) ids.set(r.handle!, made.id);
    }

    // Instances with their usages, then the new usages of stored instances.
    const usages = live('usage');
    const binding = (r: InterfaceFileRowResult) => {
      const leg = id(r, r.of?.leg);
      const config = r.of?.configuration ? id(r, r.of.configuration) : null;
      if (!leg || (r.of?.configuration && !config)) return null;
      return config ? { interface_leg_id: leg, shared_config_id: config } : { interface_leg_id: leg, ...body(r.values) };
    };
    const created = (rows: InterfaceFileRowResult[], path: InterfacePath | null, instance: string) => {
      if (!path) return;
      ids.set(instance, path.id);
      for (const r of rows) {
        const made = path.usages.find((usage) => usage.interface_leg_id === id(r, r.of?.leg));
        if (made) ids.set(r.handle!, made.id);
      }
    };
    const fresh = usages.filter((r) => r.outcome === 'create');
    const instanceRows = live('instance', 'create');
    const autos = [...new Set(fresh.map((r) => r.of!.instance!).filter((handle) => handle.startsWith('auto:')))];
    for (const [r, handle] of [...instanceRows.map((one) => [one, one.handle!] as const), ...autos.map((auto) => [fresh.find((one) => one.of?.instance === auto)!, auto] as const)]) {
      const iface = id(r, r.of?.interface);
      const rows = fresh.filter((one) => one.of?.instance === handle);
      const items = rows.map((one) => [one, binding(one)] as const).filter(([, item]) => item);
      if (!iface) continue;
      const own = r.type === 'instance' ? body(r.values) : { environment: r.of?.environment };
      const path = await flow(r, { operation: 'create_instance', interface_id: iface, ...own, bindings: items.map(([, item]) => item) },
        (params) => items[Number(/^new:(\d+)$/.exec(String(params.binding))?.[1] ?? -1)]?.[0]);
      created(items.map(([one]) => one), path, handle);
    }
    for (const r of fresh.filter((one) => !one.error && !isNew(one.of!.instance!))) {
      const item = binding(r);
      if (item) created([r], await flow(r, { operation: 'create_binding', interface_instance_id: r.of!.instance, ...item }), r.of!.instance!);
    }
    // A usage of an instance the load did not create.
    for (const r of fresh.filter((one) => !one.error && !ids.has(one.handle!))) id(r, r.of?.instance);
    // Updates of stored instances, then of the private usages of each instance together.
    for (const r of live('instance', 'update')) await flow(r, { operation: 'update_instance', interface_instance_id: r.handle, ...body(r.values) });
    const edited = usages.filter((r) => r.outcome === 'update');
    for (const instance of uniq(edited.map((r) => r.of?.instance))) {
      const rows = edited.filter((r) => r.of?.instance === instance);
      const bindings = rows.filter(r => !r.of?.source).map(r => ({ interface_binding_id: r.handle, ...body(r.values) }));
      const command = bindings.length ? { operation: 'update_bindings', interface_instance_id: instance, bindings }
        : { operation: 'update_instance', interface_instance_id: instance };
      const blamed = (params: Record<string, unknown>) => rows.find(r => r.handle === params.binding);
      if (!extended) await flow(rows[0], command, blamed);
      else {
        const sources = rows.flatMap(r => r.of?.source ? [{
          output_binding_id: r.of.source, upstream_binding_id: String(r.values?.upstream_usage),
        }] : []);
        await run(rows[0], () => this.instances.apply(command, actor, { ...opts, treatments: true, occurrences: { sources } }), blamed);
      }
    }
    // Links: a shared configuration's by its command, a private usage's by the link service.
    for (const r of live('link', 'create')) {
      const owner = id(r, r.of?.owner);
      if (!owner) continue;
      if (r.of?.configuration) await shared(r, { operation: 'create_shared_link', shared_config_id: owner, connection_id: r.of.connection, ...body(r.values) }, !isNew(r.of.owner!));
      else await run(r, () => this.bindings.createConnectionLink(owner, { connection_id: r.of?.connection, ...r.values }, tenantId, userId, opts));
    }
    const createdIds = live('interface', 'create').map((r) => ids.get(r.handle!));
    const collision = duplicateAfter(before, await readDuplicateState(mg, tenantId, uniq([...locked, ...createdIds])));
    if (collision) {
      const changed = written(results);
      const stored = (handle?: string | null) => handle && (ids.get(handle) ?? handle);
      const row = changed.find((r) => stored(r.of?.instance) === collision.id || stored(r.handle) === collision.id)
        ?? changed.find((r) => stored(r.of?.interface) === collision.interface_id) ?? changed[0];
      if (row) fail(row, duplicatePath);
    }
    return gaps;
  }
}
