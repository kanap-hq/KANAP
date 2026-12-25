import { duplicateAfter, duplicatePath, readDuplicateState } from '../interface-bindings/interface-duplicates';
import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { writeAuditLogs, type AuditSourceOptions } from '../audit/audit.service';
import { readMasterDataFile, type ImportReportError } from '../common/csv-sheet/master-data';
import { CSV_ROW_CAP, type CsvLanguage } from '../common/csv-sheet/types';
import { rowCapMessage } from '../common/csv-sheet/read';
import { uploadedBytes } from '../common/upload';
import { watchJobs } from '../interface-bindings/interface-job-writes';
import { InterfaceBindingsService } from '../interface-bindings/interface-bindings.service';
import {
  InterfaceInstanceCommandsService, type InterfaceInstanceApplyOptions, assertInterfaceWriter, stable, type InterfaceInstanceChangePreview,
} from '../interface-bindings/interface-instance-commands.service';
import { interfaceChangeFingerprint } from '../interface-bindings/interface-path-rule';
import { catalogRefusalDetailOf } from '../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { interfaceBadRequest, lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { commandRefusal, readInterfaceVersions, underSavepoint } from '../interfaces/interface-composition';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import { readEffectiveLegs, type InterfacePath } from '../interfaces/interface-usage-read';
import { editJob } from '../interfaces/interface-job-editor';
import { InterfacesService } from '../interfaces/services/interfaces.service';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { classifyInterfaceFile, type InterfaceFileRowResult, type InterfaceFileState } from './interface-file-classify';
import { EXTENDED_HEADERS, EXTRA_HEADERS, fileVersion, incompatibleFile, assertCurrentFile, assertLegacyFile } from './interface-file-version';
import { extendedFilePlan } from './interface-file-extended';
import { interfaceFileReport, readInterfaceFileState, type InterfaceFileGap, type InterfaceFileReport } from './interface-file-import';

/**
 * The check (`dryRun`) and the load of an interface file: the file is read and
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
  target_application: 'target_application_id', middleware_applications: 'middleware_application_ids',
  source_deployment: 'source_instance_id',
  target_deployment: 'target_instance_id', companies: 'company_ids',
};
/** The file column a catalog refusal names, by the settings list it comes from. */
const CATALOG_COLUMNS: Record<string, string> = {
  interfaceTypes: 'interface_type', interfaceDataCategories: 'data_category', interfaceTriggerTypes: 'trigger_type', interfacePatterns: 'integration_pattern', interfaceFormats: 'data_format', interfaceAuthModes: 'authentication_mode',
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

/** A job row as a command takes it: its place, and its roles as a list. */
const jobBody = ({ runs_on, ...values }: Record<string, unknown> = {}): Record<string, unknown> => {
  const [kind, id] = typeof runs_on === 'string' ? runs_on.split(':') : [];
  const roles = values.roles;
  return { ...values,
    ...(roles === undefined ? {} : { roles: typeof roles === 'string' ? roles.split('|').map((role) => role.trim().toLowerCase()).filter(Boolean) : roles ?? [] }),
    ...(runs_on === undefined ? {} : { runner_instance_id: kind === 'deployment' ? id : null, runner_asset_id: kind === 'server' ? id : null }) };
};

export type InterfaceFileLoadOptions = { dryRun: boolean; version?: unknown; fingerprint?: string | null; audit?: AuditSourceOptions };

@Injectable()
export class InterfaceFileLoadService {
  constructor(
    private readonly interfaces: InterfacesService,
    private readonly instances: InterfaceInstanceCommandsService,
    private readonly bindings: InterfaceBindingsService,
    private readonly settings: ItOpsSettingsService,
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
    assertCurrentFile(read.ignoredColumns);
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
      const { scope, results, table, jobUses, ids } = await extendedFilePlan(mg, actor, read);
      this.checkLimit(this.touched(results, jobUses));
      return this.finish(mg, actor, opts, read, results, scope, table, [], jobUses, new Set(ids), true);
    }
    const seen = await readInterfaceFileState(mg, actor, read.rows);
    const before = classifyInterfaceFile(read.rows, seen);
    this.checkLimit(this.touched(before, seen.jobUses));

    // The order of the repository: tenant, applications, deployments, INTs, instances, bindings.
    const scope = this.scopeOf(seen, before);
    await this.settings.lockSettingsForWrite(tenantId, mg);
    await lockInterfaceWriteScope(mg, tenantId, scope.interfaceIds, { deploymentIds: scope.deploymentIds, applicationIds: scope.applicationIds });
    await lockInterfaceInstances(mg, tenantId, scope.interfaceIds);
    // Read again under the locks; a record that appeared since chose no lock: the state changed, without a check to show.
    const state = await readInterfaceFileState(mg, actor, read.rows);
    const results = classifyInterfaceFile(read.rows, state);
    const now = this.scopeOf(state, results);
    if ((Object.keys(now) as Array<keyof typeof now>).some((set) => { const held = new Set(scope[set]); return now[set].some((id) => !held.has(id)); })) {
      throw new ConflictException(opts.dryRun ? { code: 'retry', message: 'The interfaces changed meanwhile. Check the file again.' }
        : { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interfaces changed since the check. Check the file again.' });
    }
    const canonical = Object.fromEntries(Object.entries(state).map(([set, rows]) => [set, Array.isArray(rows) ? rows.map(stable).sort() : rows]));
    await assertLegacyFile(mg, tenantId, scope.interfaceIds);
    return this.finish(mg, actor, opts, read, results, scope.interfaceIds, canonical, state.deployments, state.jobUses,
      new Set(results.flatMap((r) => (r.type === 'interface' ? r.handle : r.of?.interface) ?? [])), false);
  }

  /** The interfaces the written rows reach; a job reaches every one that uses it. */
  private touched(results: InterfaceFileRowResult[], uses: InterfaceFileState['jobUses']) {
    return uniq(written(results).flatMap((r) => (r.type === 'job' ? uses.filter((use) => use.job_id === r.handle).map((use) => use.interface_id)
      : [r.type === 'interface' ? r.handle : r.of?.interface])));
  }

  private checkLimit(touched: string[]) {
    if (touched.length > INTERFACE_FILE_MAX_INTERFACES) {
      throw interfaceBadRequest('INTERFACE_FILE_TOO_MANY_INTERFACES', `A file changes ${INTERFACE_FILE_MAX_INTERFACES} interfaces at most: split it.`,
        { max: INTERFACE_FILE_MAX_INTERFACES, count: touched.length });
    }
  }

  private async finish(
    mg: EntityManager, actor: InterfaceUsageReader, opts: InterfaceFileLoadOptions, read: Awaited<ReturnType<typeof readMasterDataFile>>,
    results: InterfaceFileRowResult[], ids: string[],
    canonical: unknown, deployments: InterfaceFileState['deployments'], jobUses: InterfaceFileState['jobUses'], named: ReadonlySet<string>, extended: boolean,
  ) {
    const { tenantId, userId } = actor;
    const fingerprint = interfaceChangeFingerprint({
      tenant_id: tenantId, user_id: userId, usages: await readInterfaceVersions(mg, tenantId, ids),
      deployments, company_ids: [],
      operation: createHash('sha256').update(stable({ rows: read.rows.map((row) => row.cells), state: canonical })).digest('hex'),
    });

    // The interfaces a changed job also belongs to, when no row of the file names them.
    const shared = results.filter((r) => r.type === 'job' && r.outcome === 'update').flatMap((r) => {
      const interfaces = jobUses.filter((use) => use.job_id === r.handle && !named.has(use.interface_id)).map((use) => use.reference);
      return interfaces.length ? [{ row: r.row, job: r.name ?? '', interfaces }] : [];
    });
    const given = opts.fingerprint ?? null;
    const audit = { ...opts.audit, sourceRef: opts.audit?.sourceRef ?? randomUUID() };
    const accepted = (report: InterfaceFileReport) => report.ok && (given ? given === fingerprint : !extended && !report.requires_confirmation);
    const report = await underSavepoint(mg, SAVEPOINT, (done) => !opts.dryRun && accepted(done), async () => {
      const gaps = await this.compose(results, actor, mg, audit, ids, jobUses, extended);
      return interfaceFileReport(read, results, opts.dryRun, gaps, fingerprint, shared);
    });
    if (opts.dryRun || accepted(report)) return report;
    const preview = { ...report, dryRun: true };
    if (given && given !== fingerprint) {
      throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interfaces changed since the check. Check the file again.', preview });
    }
    if (!report.ok) throw new BadRequestException(report);
    throw new ConflictException({ code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This file needs a confirmation on its check.', preview });
  }

  /** What the load locks: the stored INTs its rows write, the applications the file names and their deployments. */
  private scopeOf(state: InterfaceFileState, results: InterfaceFileRowResult[]) {
    return {
      interfaceIds: this.touched(results, state.jobUses).filter((handle) => !isNew(handle)),
      applicationIds: uniq(state.applications.map((row) => row.id)),
      deploymentIds: uniq(state.deployments.map((row) => row.id)),
    };
  }

  /**
   * The commands of the rows that create or update a record, kind after kind; a refused one becomes the error of
   * its row, a row whose record is not written (`new:` or `auto:` handle) refuses the rows that name it.
   */
  private async compose(results: InterfaceFileRowResult[], actor: InterfaceUsageReader, mg: EntityManager, audit: AuditSourceOptions, locked: string[],
    jobUses: InterfaceFileState['jobUses'], extended: boolean): Promise<InterfaceFileGap[]> {
    const { tenantId, userId } = actor;
    // A file can swap two jobs or supply the distinguishing link on a later row.
    const before = await readDuplicateState(mg, tenantId, locked);
    // Rows can also move a job from one flow to another: the jobs no flow has are deleted once every row is written.
    await mg.query('SET CONSTRAINTS interface_jobs_released DEFERRED');
    const released = await watchJobs(mg, tenantId, { interfaceIds: locked });
    const left: Array<{ job: { id: string; name: string }; gap: InterfaceFileGap }> = [];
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
    /** An instance command; one that leaves a usage outside its attachment asks for a confirmation: a gap, then applied on its preview. */
    const flow = (r: InterfaceFileRowResult, command: Record<string, unknown>, blamed?: (params: Record<string, unknown>) => InterfaceFileRowResult | undefined,
      extra: Pick<InterfaceInstanceApplyOptions, 'treatments' | 'occurrences'> = {}) => run(r, async () => {
      try {
        return await this.instances.apply(command, actor, { ...opts, ...extra });
      } catch (error) {
        const answer = error instanceof HttpException && error.getStatus() === 409 ? error.getResponse() as { code?: string; preview?: InterfaceInstanceChangePreview } : null;
        if (answer?.code !== 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED' || !answer.preview) throw error;
        const { gaps: outside, lost_jobs: lost = [] } = answer.preview;
        const found: InterfaceFileGap[] = [];
        const environments = [...outside.created, ...outside.changed]
          .flatMap(({ after }) => (after ? [{ source_environment: after.source_environment, target_environment: after.target_environment,
            cross_environment: after.cross_environment, outside_interface_instance_environment: after.outside_interface_instance_environment }] : []));
        const at = { row: r.row, operation: String(command.operation) };
        if (environments.length) found.push({ ...at, code: 'INTERFACE_FILE_OUTSIDE_ATTACHMENT', environments });
        gaps.push(...found);
        if (lost.length) {
          const gap: InterfaceFileGap = { ...at, code: 'INTERFACE_FILE_JOBS_LOST', environments: [], jobs: [] };
          found.push(gap);
          left.push(...lost.map((job) => ({ job, gap })));
        }
        const path = await this.instances.apply(command, actor, { ...opts, ...extra, fingerprint: answer.preview.fingerprint });
        // Two instances of one attachment: the gap names the one it is about.
        if (path) for (const gap of found) gap.instance = { name: path.name?.trim() || null, environment: path.environment };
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
        fail(r, { code: 'INTERFACE_LEG_NOT_FOUND', message: 'The route of this interface has no flow of this type.', column: 'leg_type', params: { leg_type: r.of?.leg_type ?? '' } });
        continue;
      }
      ids.set(r.handle!, leg);
      if (Object.keys(r.values ?? {}).length) {
        await run(r, () => this.interfaces.updateLegs(iface, { items: [{ id: leg, ...r.values }] }, tenantId, userId, opts));
      }
    }
    // The stored jobs, each once for every interface that has it. A new one is written by the first usage that names it.
    const jobRows = live('job');
    for (const r of jobRows.filter((one) => one.outcome === 'update')) {
      const user = jobUses.find((use) => use.job_id === r.handle);
      if (!user) { fail(r, { code: 'INTERFACE_JOB_NOT_FOUND', message: 'This job no longer exists.', params: {} }); continue; }
      const command = { operation: 'edit_job' as const, interface_id: user.interface_id, job_id: r.handle!, change: { action: 'update' as const, fields: jobBody(r.values) } };
      await run(r, async () => {
        const { fingerprint } = await editJob(mg, actor, this.settings, command, undefined, { duplicateBatch: true, audit });
        await editJob(mg, actor, this.settings, command, fingerprint, { duplicateBatch: true, audit });
      });
    }
    const usages = live('usage');
    const listOf = (r: InterfaceFileRowResult) => (typeof r.values?.jobs === 'string' ? r.values.jobs.split('|').map((one) => one.trim()) : []);
    /** What a usage writes; null, its row refused, when it names a job whose row is. */
    const usageBody = (r: InterfaceFileRowResult) => {
      const { jobs, ...values } = r.values ?? {};
      if (jobs === undefined) return body(values);
      const list: unknown[] = [];
      for (const handle of listOf(r)) {
        const row = jobRows.find((one) => one.handle === handle);
        if (row?.error) { fail(r, { code: 'INTERFACE_FILE_REF_REFUSED', message: 'This row names a refused job.', column: 'jobs', params: { value: row.name ?? '' } }); return null; }
        list.push(isNew(handle) && !ids.has(handle) ? { ...jobBody(row!.values), key: handle } : { id: ids.get(handle) ?? handle });
      }
      return { ...body(values), jobs: list };
    };
    const tookJobs = (r: InterfaceFileRowResult, usage: { jobs: Array<{ id: string }> } | undefined) => {
      listOf(r).forEach((handle, i) => { if (isNew(handle) && usage?.jobs[i]) ids.set(handle, usage.jobs[i].id); });
    };
    // Instances with their usages, then the new usages of stored instances.
    const binding = (r: InterfaceFileRowResult) => {
      const leg = id(r, r.of?.leg);
      const values = leg && usageBody(r);
      return values ? { interface_leg_id: leg, ...values } : null;
    };
    const created = (rows: InterfaceFileRowResult[], path: InterfacePath | null, instance: string) => {
      if (!path) return;
      ids.set(instance, path.id);
      for (const r of rows) {
        const made = path.usages.find((usage) => usage.interface_leg_id === id(r, r.of?.leg));
        if (made) ids.set(r.handle!, made.id);
        tookJobs(r, made);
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
    // Updates of stored instances, then of the usages of each instance together.
    for (const r of live('instance', 'update')) await flow(r, { operation: 'update_instance', interface_instance_id: r.handle, ...body(r.values) });
    const edited = usages.filter((r) => r.outcome === 'update');
    for (const instance of uniq(edited.map((r) => r.of?.instance))) {
      const rows = edited.filter((r) => r.of?.instance === instance);
      const own = rows.filter(r => !r.of?.source).map(r => [r, usageBody(r)] as const).filter(([, values]) => values);
      const bindings = own.map(([r, values]) => ({ interface_binding_id: r.handle, ...values }));
      if (!bindings.length && !rows.some(r => r.of?.source)) continue;
      const command = bindings.length ? { operation: 'update_bindings', interface_instance_id: instance, bindings }
        : { operation: 'update_instance', interface_instance_id: instance };
      const blamed = (params: Record<string, unknown>) => rows.find(r => r.handle === params.binding);
      const sources = rows.flatMap(r => (r.sources ?? []).map(usage => ({ output_binding_id: r.of!.source!, upstream_binding_id: usage })));
      const path = await flow(rows[0], command, blamed, extended ? { treatments: true, occurrences: { sources } } : {});
      for (const [r] of own) tookJobs(r, path?.usages.find((usage) => usage.id === r.handle));
    }
    // A job exists by the flows that have it: a new one that no usage names would be written nowhere.
    const cited = new Set(usages.flatMap(listOf));
    for (const r of jobRows) {
      if (!r.error && r.outcome === 'create' && !cited.has(r.handle!)) fail(r, { code: 'INTERFACE_FILE_JOB_UNUSED', message: 'No usage of the file names this new job.', column: 'ref', params: {} });
    }
    for (const r of live('link', 'create')) {
      const owner = id(r, r.of?.owner);
      if (owner) await run(r, () => this.bindings.createConnectionLink(owner, { connection_id: r.of?.connection, ...r.values }, tenantId, userId, opts));
    }
    await mg.query('SET CONSTRAINTS interface_jobs_released IMMEDIATE');
    const gone = await released({ userId, ...audit });
    await writeAuditLogs(mg, gone);
    // A job another row took is not lost.
    const goneJobs = new Set(gone.map((entry) => (entry.table === 'interface_jobs' ? entry.recordId : (entry.before as { job_id: string }).job_id)));
    for (const { job, gap } of left) {
      if (!goneJobs.has(job.id)) continue;
      if (!gap.jobs!.length) gaps.push(gap);
      gap.jobs!.push(job.name);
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
