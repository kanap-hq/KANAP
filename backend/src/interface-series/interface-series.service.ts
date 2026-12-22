import { seriesCopies, repeatCopies, type SeriesCopies } from './series-copies';
import { checkCopyRelays, copyVersions } from '../interfaces/interface-copy';
import { requireLinkScope, treatmentAccess } from '../interface-bindings/interface-treatment-reuse';
import { assertSimpleRoutes } from '../interfaces/interface-legacy-route';
import { duplicateAfter, duplicatePath, readDuplicateState } from '../interface-bindings/interface-duplicates';
import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type AuditSourceOptions, writeAuditLog } from '../audit/audit.service';
import { UUID_RE } from '../common/relations/relation-target';
import {
  InterfaceInstanceCommandsService, assertInterfaceWriter, interfaceNotFound, invalid, stable,
  type InterfaceChangeBlocker, type InterfaceInstanceChangePreview,
} from '../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService, type InterfaceSharingChangePreview } from '../interface-bindings/interface-sharing-commands.service';
import { interfaceChangeFingerprint } from '../interface-bindings/interface-path-rule';
import { catalogRefusalDetailOf } from '../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { interfaceBadRequest, lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { commandRefusal, readInterfaceVersions, readSharingReach, underSavepoint } from '../interfaces/interface-composition';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import { readEffectiveLegs, readInterfacePaths, type InterfacePath } from '../interfaces/interface-usage-read';
import { InterfacesService } from '../interfaces/services/interfaces.service';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';

/**
 * A series of interfaces from a model INT: each row keeps the model's application on one side and
 * names the other ("add targets", "add sources"). It creates the INT of a row or completes an
 * existing one, then its flows, with the commands of the repository (the interface creation, the
 * instance and sharing commands) in the request's transaction: no rule of its own beyond the shape
 * of the series. Optionally, the step of the kept side is shared (the model's is promoted when
 * private) and each INT of the series uses it; without sharing, each new INT gets a private copy.
 *
 * The preview runs the whole composition under a savepoint and rolls it back: the creations leave no
 * row, no `INT-n` number, no document and no history. The confirmation runs it again, compares the
 * fingerprint of the state read under the locks before any write, and keeps the writes only when it
 * matches and nothing blocks. A confirmation carries an idempotency key: its result is kept in the
 * audit log (`interface_series`, record id = the key) and a replay of the same intent returns it.
 *
 * Each instance or sharing command is previewed, then applied on that preview's fingerprint. What its
 * preview carries is shown on the row (a completed INT's step moved to the shared one, the flows'
 * signals); an effect the series does not show blocks the row (`INTERFACE_SERIES_STEP_NEEDS_REVIEW`).
 */

const MAX_ROWS = 50;
/** Flows of one row, flows of the series; a flow takes one binding per step, three at most. */
const MAX_ROW_INSTANCES = 10;
const MAX_INSTANCES = 100;
const MAX_BINDINGS = 3;
/** The model's field a catalog refusal of a copy names, by the settings list the refusal comes from. */
const MODEL_CATALOG_FIELDS: Record<string, string> = {
  interfaceTypes: 'interface_type', interfaceDataCategories: 'data_category', dataClasses: 'data_class',
  interfaceTriggerTypes: 'trigger_type', interfacePatterns: 'integration_pattern', interfaceFormats: 'data_format',
};
const SAVEPOINT = 'interface_series';
const LEG_TYPES = ['direct', 'extract', 'transform', 'load'] as const;
/** What a new INT takes from its model besides its route, middleware and category. */
const GENERAL = ['business_purpose', 'business_process_id', 'interface_type', 'data_category', 'data_class', 'contains_pii', 'pii_description',
  'business_objects', 'main_use_cases', 'functional_rules'] as const;
const LEG_PROPS = ['trigger_type', 'integration_pattern', 'data_format', 'job_name'] as const;
/** What a new INT never takes from its model. */
const NOT_COPIED = ['endpoints', 'transformation', 'mapping', 'network_links', 'dependencies'];

/** A binding names its two deployments, a shared configuration, or a binding of the model whose configuration it uses. */
export type InterfaceSeriesBinding = {
  leg_type: typeof LEG_TYPES[number]; source_instance_id?: string; target_instance_id?: string; shared_config_id?: string; model_binding_id?: string;
};
/** A new flow (its attachment environment) or an existing one of the row's INT to complete. */
export type InterfaceSeriesInstance = {
  environment?: string; interface_instance_id?: string; name?: string | null; lifecycle?: string; bindings: InterfaceSeriesBinding[];
};
/** A new INT (its name, an optional business code) or an existing one to complete (`interface_id`). */
export type InterfaceSeriesRow = {
  source_application_id: string; target_application_id: string; interface_id?: string; name?: string; business_code?: string;
  instances: InterfaceSeriesInstance[];
};
export type InterfaceSeriesCommand = {
  operation: 'create_interface_series'; interface_id: string; side: 'sources' | 'targets'; share_leg: boolean; rows: InterfaceSeriesRow[];
};

/** A binding's configuration: `shared_config_id` null in the preview for one the series creates, `shared` says it is one. */
type SeriesBinding = {
  treatment?: string | null; leg_type: string | null; shared_config_id: string | null; shared: boolean; source_environment: string | null; target_environment: string | null;
  source_application_name: string | null; target_application_name: string | null;
  cross_environment: boolean | null; outside_interface_instance_environment: boolean | null;
};
type SeriesInstanceRef = { id: string; environment: string };
/** A completed INT whose kept step moves to the shared one: the values it takes, and every flow of the INT. */
export type InterfaceSeriesSharedLegChange = {
  differences: Array<{ field: string; before: string | null; after: string | null }>;
  interface_instances: SeriesInstanceRef[];
};
/** One row as the preview shows it (created objects without ids) and the confirmation returns it. */
export type InterfaceSeriesRowOutcome = {
  row: number;
  interface: { id: string | null; interface_reference: string | null; created: boolean };
  /** `signals`: what the flow's path lacks without blocking it (a missing relay), as the flow commands say it. */
  instances: Array<{ id: string | null; environment: string; name: string | null; created: boolean; bindings: SeriesBinding[]; signals: string[]; excluded?: string[] }>;
  /** Null when the row's INT is created by the series or its kept step does not change. */
  shared_leg_change: InterfaceSeriesSharedLegChange | null;
  /** The steps left to describe (`interface_instance_id` null) or to bind in a flow. */
  to_complete: Array<{ interface_instance_id: string | null; environment: string | null; leg_type: string }>;
  not_copied: string[];
};
export type InterfaceSeriesPreview = {
  command: InterfaceSeriesCommand | SeriesCopies;
  /**
   * The shared step of the kept side: the model's, `promoted` when this series shares it first, with the
   * model's bindings that become shared configurations, the model's flows the promotion reaches and the
   * network links that move from a promoted binding to its configuration (their count, by binding).
   */
  shared_leg: ({ id: string | null; promoted: boolean } & Promotion) | null;
  rows: InterfaceSeriesRowOutcome[];
  blockers: InterfaceChangeBlocker[];
  requires_confirmation: true;
  fingerprint: string;
};
export type InterfaceSeriesResult = { shared_leg_id: string | null; rows: InterfaceSeriesRowOutcome[] };
export type InterfaceSeriesOptions = { manager: EntityManager; audit?: AuditSourceOptions };
export type InterfaceSeriesApplyOptions = InterfaceSeriesOptions & { fingerprint?: string | null; idempotencyKey?: unknown };

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const uniq = (ids: Array<string | null | undefined>) => [...new Set(ids.filter((id): id is string => !!id))].sort();
const pick = (row: object, keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, (row as Record<string, unknown>)[key]]));
/** Without undefined values: an absent and an undefined field are one intent. */
const compact = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

function shape(raw: unknown, at: string, required: string[], optional: string[]): Record<string, unknown> {
  if (!isObject(raw)) throw invalid(at || 'command');
  const name = (key: string) => (at ? `${at}.${key}` : key);
  const extra = Object.keys(raw).find((key) => !required.includes(key) && !optional.includes(key));
  if (extra) throw invalid(name(extra));
  const missing = required.find((key) => raw[key] === undefined);
  if (missing) throw invalid(name(missing));
  return raw;
}
const uuid = (value: unknown, at: string) => {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw invalid(at);
  return value.toLowerCase();
};
const text = (value: unknown, at: string) => {
  if (typeof value !== 'string' || !value.trim()) throw invalid(at);
  return value.trim();
};
const list = (value: unknown, at: string, min: number): unknown[] => {
  if (!Array.isArray(value) || value.length < min) throw invalid(at);
  return value;
};
const tooLarge = (field: string, max: number) =>
  interfaceBadRequest('INTERFACE_SERIES_TOO_LARGE', `This list of a series takes ${max} items at most.`, { field, max });
const retry = () => new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
/** The effects a composed preview names among `checks`: the series does not show them. */
const unshown = (checks: Record<string, boolean>) => Object.keys(checks).filter((key) => checks[key]);
const sharingUnshown = (preview: InterfaceSharingChangePreview) => unshown({
  removes: preview.removes.length > 0, losses: preview.losses.length > 0, gaps: preview.gaps.length > 0,
  links_to_check: preview.links_to_check.length > 0, differences: preview.differences.some((item) => item.table !== 'interface_legs'),
});
const instanceUnshown = (preview: InterfaceInstanceChangePreview) => unshown({
  removes: preview.removes.length > 0, gaps: preview.gaps.changed.length + preview.gaps.removed.length > 0, mapping_rules: !!preview.mapping_rules,
});

function normalizeBinding(raw: unknown, at: string): InterfaceSeriesBinding {
  const binding = shape(raw, at, ['leg_type'], ['source_instance_id', 'target_instance_id', 'shared_config_id', 'model_binding_id']);
  if (!(LEG_TYPES as readonly unknown[]).includes(binding.leg_type)) throw invalid(`${at}.leg_type`);
  const way = [['source_instance_id', 'target_instance_id'], ['shared_config_id'], ['model_binding_id']]
    .find((keys) => keys.every((key) => binding[key] !== undefined));
  const extra = Object.keys(binding).find((key) => key !== 'leg_type' && !way?.includes(key));
  if (!way || extra) throw invalid(`${at}.${extra ?? 'source_instance_id'}`);
  return { leg_type: binding.leg_type, ...Object.fromEntries(way.map((key) => [key, uuid(binding[key], `${at}.${key}`)])) } as InterfaceSeriesBinding;
}

function normalizeInstance(raw: unknown, at: string): InterfaceSeriesInstance {
  const flow = shape(raw, at, ['bindings'], ['environment', 'interface_instance_id', 'name', 'lifecycle']);
  const existing = flow.interface_instance_id !== undefined;
  const clash = existing ? ['environment', 'name', 'lifecycle'].find((key) => flow[key] !== undefined)
    : !(ENVIRONMENTS as readonly unknown[]).includes(flow.environment) ? 'environment' : undefined;
  if (clash) throw invalid(`${at}.${clash}`);
  if (flow.name !== undefined && flow.name !== null && typeof flow.name !== 'string') throw invalid(`${at}.name`);
  const raws = list(flow.bindings, `${at}.bindings`, 1);
  if (raws.length > MAX_BINDINGS) throw tooLarge(`${at}.bindings`, MAX_BINDINGS);
  const bindings = raws.map((binding, k) => normalizeBinding(binding, `${at}.bindings.${k}`));
  const twice = bindings.findIndex((binding, k) => bindings.findIndex((other) => other.leg_type === binding.leg_type) < k);
  if (twice >= 0) throw invalid(`${at}.bindings.${twice}.leg_type`);
  return compact({
    interface_instance_id: existing ? uuid(flow.interface_instance_id, `${at}.interface_instance_id`) : undefined,
    environment: flow.environment as string | undefined,
    name: flow.name as string | null | undefined,
    lifecycle: flow.lifecycle === undefined ? undefined : text(flow.lifecycle, `${at}.lifecycle`),
    bindings,
  });
}

/**
 * The command checked field by field (400 `INTERFACE_COMMAND_INVALID`, naming the field), within its
 * bounds (400 `INTERFACE_SERIES_TOO_LARGE` with `field` and `max`): 50 rows, 10 flows a row, 100 flows
 * in all, one binding per step of a flow.
 */
export function normalizeInterfaceSeriesCommand(raw: unknown): InterfaceSeriesCommand {
  const command = shape(raw, '', ['operation', 'interface_id', 'side', 'rows'], ['share_leg']);
  if (command.side !== 'sources' && command.side !== 'targets') throw invalid('side');
  if (command.share_leg !== undefined && typeof command.share_leg !== 'boolean') throw invalid('share_leg');
  const rows = list(command.rows, 'rows', 1);
  if (rows.length > MAX_ROWS) throw tooLarge('rows', MAX_ROWS);
  let flows = 0;
  const normalized: InterfaceSeriesCommand = {
    operation: 'create_interface_series', interface_id: uuid(command.interface_id, 'interface_id'), side: command.side,
    share_leg: command.share_leg === true,
    rows: rows.map((raw, i): InterfaceSeriesRow => {
      const at = `rows.${i}`;
      const row = shape(raw, at, ['source_application_id', 'target_application_id'], ['interface_id', 'name', 'business_code', 'instances']);
      const existing = row.interface_id !== undefined;
      const clash = existing ? ['name', 'business_code'].find((key) => row[key] !== undefined) : row.name === undefined ? 'name' : undefined;
      if (clash) throw invalid(`${at}.${clash}`);
      const instances = list(row.instances ?? [], `${at}.instances`, 0);
      if (instances.length > MAX_ROW_INSTANCES) throw tooLarge(`${at}.instances`, MAX_ROW_INSTANCES);
      flows += instances.length;
      if (flows > MAX_INSTANCES) throw tooLarge('instances', MAX_INSTANCES);
      return compact({
        source_application_id: uuid(row.source_application_id, `${at}.source_application_id`),
        target_application_id: uuid(row.target_application_id, `${at}.target_application_id`),
        interface_id: existing ? uuid(row.interface_id, `${at}.interface_id`) : undefined,
        name: existing ? undefined : text(row.name, `${at}.name`),
        business_code: row.business_code == null ? undefined : text(row.business_code, `${at}.business_code`),
        instances: instances.map((flow, j) => normalizeInstance(flow, `${at}.instances.${j}`)),
      });
    }),
  };
  // One row per INT, one mention per flow; the new flows of a row differ by attachment or name.
  const interfaces = new Set<string>();
  const named = new Set<string>();
  normalized.rows.forEach((row, i) => {
    if (row.interface_id && interfaces.has(row.interface_id)) throw invalid(`rows.${i}.interface_id`);
    if (row.interface_id) interfaces.add(row.interface_id);
    const labels = new Set<string>();
    row.instances.forEach((flow, j) => {
      const [held, key, field] = flow.interface_instance_id ? [named, flow.interface_instance_id, 'interface_instance_id']
        : [labels, `${flow.environment}:${(flow.name ?? '').trim().toLowerCase()}`, 'name'];
      if (held.has(key)) throw invalid(`rows.${i}.instances.${j}.${field}`);
      held.add(key);
    });
  });
  return normalized;
}

type Done = {
  row: number; interfaceId: string | null; created: boolean; instances: Array<{ id: string; created: boolean; signals: string[] }>;
  sharedLegChange: InterfaceSeriesSharedLegChange | null;
};
type ModelBinding = { id: string; interface_leg_id: string; shared_config_id: string | null };
type Promotion = { model_binding_ids: string[]; interface_instances: SeriesInstanceRef[]; links_moved: Array<{ model_binding_id: string; link_count: number }> };
type Block = (row: number | null, code: string, message: string, params?: Record<string, unknown>) => void;

@Injectable()
export class InterfaceSeriesService {
  constructor(
    private readonly interfaces: InterfacesService,
    private readonly instances: InterfaceInstanceCommandsService,
    private readonly sharing: InterfaceSharingCommandsService,
    private readonly settings: ItOpsSettingsService,
  ) {}

  private normalize(raw: unknown) {
    if (isObject(raw) && 'model_leg_id' in raw) {
      const parsed = seriesCopies.safeParse(raw);
      if (!parsed.success) throw invalid('command');
      return parsed.data;
    }
    return normalizeInterfaceSeriesCommand(raw);
  }

  /** The effect of the series, row by row, and its fingerprint; nothing stays written. */
  async preview(raw: unknown, actor: InterfaceUsageReader, opts: InterfaceSeriesOptions): Promise<InterfaceSeriesPreview> {
    await assertInterfaceWriter(opts.manager, actor);
    const command = this.normalize(raw);
    return (await this.run(command, actor, opts.manager, opts.audit ?? {}, () => false)).preview;
  }

  /**
   * Creates the series with the preview's fingerprint and an idempotency key (a UUID). The same key
   * and intent (workspace, author, command): the first result, nothing written; another intent: 409
   * `INTERFACE_SERIES_KEY_REUSED`. No fingerprint: 409 `INTERFACE_CHANGE_CONFIRMATION_REQUIRED`;
   * another state: 409 `INTERFACE_CHANGE_PREVIEW_CHANGED`, both with the new preview; a blocker on
   * any row: 400 with every blocker. Nothing is written on a refusal.
   */
  async apply(raw: unknown, actor: InterfaceUsageReader, opts: InterfaceSeriesApplyOptions): Promise<InterfaceSeriesResult> {
    const mg = opts.manager;
    await assertInterfaceWriter(mg, actor);
    const key = opts.idempotencyKey;
    if (typeof key !== 'string' || !UUID_RE.test(key)) throw invalid('idempotency_key');
    const command = this.normalize(raw);
    const { tenantId, userId } = actor;
    const recordId = key.toLowerCase();
    const intent = createHash('sha256').update(stable({ tenant: tenantId, user: userId, command })).digest('hex');
    // A second confirmation of the key waits here, then reads the first one's entry.
    await mg.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`interface_series:${tenantId}:${recordId}`]);
    const [done]: Array<{ after_json: { intent?: string; result?: InterfaceSeriesResult } | null }> = await mg.query(
      'SELECT after_json FROM audit_log WHERE tenant_id = $1 AND table_name = $2 AND record_id = $3 ORDER BY created_at LIMIT 1',
      [tenantId, 'interface_series', recordId],
    );
    if (done) {
      await treatmentAccess(mg, actor, true);
      if (done.after_json?.intent !== intent || !done.after_json.result) {
        throw new ConflictException({ code: 'INTERFACE_SERIES_KEY_REUSED', message: 'This key was used for another series.' });
      }
      if ('model_leg_id' in command || command.share_leg) await requireLinkScope(mg, actor, [command.interface_id], 'interface_id');
      return done.after_json.result;
    }
    const audit = { ...opts.audit, sourceRef: opts.audit?.sourceRef ?? randomUUID() };
    const fingerprint = opts.fingerprint ?? null;
    const { preview, result } = await this.run(command, actor, mg, audit, (shown) => shown.fingerprint === fingerprint && !shown.blockers.length);
    if (fingerprint !== preview.fingerprint) {
      throw new ConflictException(fingerprint
        ? { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The interfaces changed since the preview. Check it again.', preview }
        : { code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This change needs a confirmation on its preview.', preview });
    }
    if (preview.blockers.length) throw new BadRequestException({ ...preview.blockers[0], blockers: preview.blockers });
    await writeAuditLog(mg, {
      table: 'interface_series', recordId, action: 'create', before: null, after: { intent, result }, userId, source: audit.source, sourceRef: audit.sourceRef,
    });
    return result;
  }

  /** Locks and reads the state, composes the commands under a savepoint, and keeps their writes only when `keep` accepts the preview. */
  private async run(
    command: InterfaceSeriesCommand | SeriesCopies, actor: InterfaceUsageReader, mg: EntityManager, audit: AuditSourceOptions,
    keep: (preview: InterfaceSeriesPreview) => boolean,
  ): Promise<{ preview: InterfaceSeriesPreview; result: InterfaceSeriesResult }> {
    const { tenantId } = actor;
    await treatmentAccess(mg, actor, true);
    if ('model_leg_id' in command) {
      await this.settings.lockSettingsForWrite(tenantId, mg);
      return repeatCopies(mg, actor, this.interfaces, command, keep, audit.sourceRef ?? undefined);
    }
    const seen = await this.readModel(mg, tenantId, command);
    const keptSide = command.side === 'targets' ? 'source_application_id' : 'target_application_id';
    const bindings = command.rows.flatMap((row) => row.instances.flatMap((flow) => flow.bindings));
    // The definition of the kept step, as soon as it exists: shared or copied, the series reads its values.
    const legIds = seen.keptLeg?.shared_leg_id ? [seen.keptLeg.shared_leg_id] : [];
    const configIds = uniq([...bindings.map((binding) => binding.shared_config_id), ...seen.modelBindings.map((binding) => binding.shared_config_id)]);
    // The INTs and deployments the shared resources reach are locked with the others (`lockInterfaceSharing`).
    const used = await readSharingReach(mg, tenantId, legIds, configIds);
    const deploymentIds = uniq([...bindings.flatMap((binding) => [binding.source_instance_id, binding.target_instance_id]), ...used.deployment_ids]);
    const interfaceIds = uniq([seen.model.id, ...command.rows.map((row) => row.interface_id), ...used.interface_ids]);
    // The order of the repository: tenant, applications, deployments, INTs, instances, shared resources, bindings.
    await this.settings.lockSettingsForWrite(tenantId, mg);
    const applicationIds = [...command.rows.flatMap((row) => [row.source_application_id, row.target_application_id]), ...seen.model.middleware_application_ids];
    if (!await lockInterfaceWriteScope(mg, tenantId, interfaceIds, { deploymentIds, applicationIds })) throw interfaceNotFound();
    // The model and the interfaces completed are checked below (`selected`): those that share a leg with them do not change.
    const locked = await lockInterfaceInstances(mg, tenantId, interfaceIds, { occurrences: true, sharing: { sharedLegIds: legIds, sharedConfigIds: configIds } });
    await treatmentAccess(mg, actor, true);
    const selected = uniq([seen.model.id, ...command.rows.map(r => r.interface_id)]);
    if (command.share_leg) await requireLinkScope(mg, actor, [seen.model.id], 'interface_id');
    await assertSimpleRoutes(mg, tenantId, selected);
    await checkCopyRelays(mg, tenantId, [seen.model.id], false);
    const versions = [...await copyVersions(mg, tenantId, interfaceIds)];
    // Read again under the locks: the preview is composed on this state. What chose the locks must not have moved.
    const { model, keptType, keptLeg, modelBindings } = await this.readModel(mg, tenantId, command);
    // The deployments of the configurations read before the locks, as the sharing and flow commands check them.
    const lockKey = (read: typeof seen, configDeployments: string[]) => stable({ middleware: read.model.middleware_application_ids,
      leg: read.keptLeg?.shared_leg_id ?? null, bindings: read.modelBindings.map((one) => [one.id, one.shared_config_id]), deployments: uniq(configDeployments) });
    const lockedDeployments = (locked.sharing?.configurations ?? []).flatMap((row) => [row.source_instance_id, row.target_instance_id]);
    if (lockKey(seen, used.deployment_ids) !== lockKey({ model, keptType, keptLeg, modelBindings }, lockedDeployments)) throw retry();
    // The model's bindings a row may name: those of its kept step; only they reach the promotion.
    const promotable = modelBindings.filter((one) => keptLeg && one.interface_leg_id === keptLeg.id).map((one) => one.id);

    const state = await readInterfaceVersions(mg, tenantId, interfaceIds);
    // An added relay may leave every binding valid. Check the declared routes under the
    // same locks as the instances, including completions without a binding to validate.
    const completing = uniq(command.rows.map((row) => row.interface_id));
    const routes: Array<{ id: string; route: string; middleware: string[] }> = completing.length ? await mg.query(
      `SELECT i.id, i.integration_route_type AS route,
              COALESCE(array_agg(m.application_id::text ORDER BY m.application_id::text)
                FILTER (WHERE m.application_id IS NOT NULL), '{}'::text[]) AS middleware
         FROM interfaces i
         LEFT JOIN interface_middleware_applications m ON m.tenant_id = i.tenant_id AND m.interface_id = i.id
        WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])
        GROUP BY i.id, i.integration_route_type ORDER BY i.id`, [tenantId, completing],
    ) : [];
    const matching = new Set(routes.filter((item) => item.route === model.route
      && stable(item.middleware) === stable(model.middleware_application_ids)).map((item) => item.id));
    const deployments: Array<{ id: string; environment: string }> = await mg.query(
      'SELECT id, environment FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, deploymentIds],
    );
    const fingerprint = interfaceChangeFingerprint({
      tenant_id: tenantId, user_id: actor.userId, usages: state, deployments, company_ids: [],
      // The model's values a new INT takes, its kept step's and the bindings the rows name, beside the command.
      operation: stable({ command, versions, model, routes, kept_leg: keptLeg ? pick(keptLeg, ['id', 'shared_leg_id', ...LEG_PROPS]) : null, model_bindings: modelBindings }),
      shared: [...locked.sharing?.definitions ?? [], ...locked.sharing?.configurations ?? []],
    });

    // The shape of the series, checked before any write; a blocker names its row.
    const blockers: InterfaceChangeBlocker[] = [];
    const blocked = new Set<number>();
    const block = (row: number | null, code: string, message: string, params: Record<string, unknown> = {}) => {
      blockers.push({ code, message, params: row === null ? params : { ...params, row } });
      if (row !== null) blocked.add(row);
    };
    if (command.share_leg && keptType === 'direct') block(null, 'INTERFACE_SERIES_SHARE_NEEDS_MIDDLEWARE', 'Only a step through a middleware can be shared.');
    const codes = uniq(command.rows.map((row) => row.business_code));
    const taken = new Set<string>((codes.length ? await mg.query(
      'SELECT interface_id FROM interfaces WHERE tenant_id = $1 AND interface_id = ANY($2::text[])', [tenantId, codes],
    ) : []).map((row: { interface_id: string }) => row.interface_id));
    const byId = new Map(state.map((row) => [row.id, row]));
    command.rows.forEach((row, i) => {
      const intf = row.interface_id ? byId.get(row.interface_id) : null;
      if (row[keptSide] !== model[keptSide]) block(i, 'INTERFACE_SERIES_SIDE_CHANGED', 'A row keeps the application of the model on its kept side.');
      if (row.interface_id && intf?.kind !== 'interface') block(i, 'INTERFACE_NOT_FOUND', 'Interface not found');
      else if (intf && (intf.source_application_id !== row.source_application_id || intf.target_application_id !== row.target_application_id)) {
        block(i, 'INTERFACE_SERIES_PAIR_CHANGED', 'The interface of this row joins other applications.');
      } else if (intf && !matching.has(intf.id)) {
        block(i, 'INTERFACE_SERIES_ROUTE_CHANGED', 'The interface to complete must use the same route and middleware as the model.');
      }
      if (row.business_code && taken.has(row.business_code)) block(i, 'INTERFACE_SERIES_CODE_TAKEN', 'This business code is already used.', { code: row.business_code });
      if (row.business_code) taken.add(row.business_code);
      for (const flow of row.instances) {
        const held = flow.interface_instance_id ? byId.get(flow.interface_instance_id) : null;
        if (flow.interface_instance_id && (held?.kind !== 'instance' || held.parent !== row.interface_id)) block(i, 'INTERFACE_INSTANCE_NOT_FOUND', 'Interface flow not found');
        for (const binding of flow.bindings.filter((one) => one.model_binding_id)) {
          if (!promotable.includes(binding.model_binding_id!)) block(i, 'INTERFACE_BINDING_NOT_FOUND', 'Binding not found');
        }
      }
    });

    return underSavepoint(mg, SAVEPOINT, ({ preview }) => keep(preview), async () => {
      const before = await readDuplicateState(mg, tenantId, interfaceIds);
      const { done, definitionId, promotion, createdConfigs } = await this.compose(command, actor, mg, audit, { model, keptType, keptLeg, promotable, blocked, block });
      const ids = uniq(done.map((row) => row.interfaceId));
      const collision = duplicateAfter(before, await readDuplicateState(mg, tenantId, uniq([...interfaceIds, ...ids])));
      if (collision) {
        const owner = done.find((row) => row.instances.some((p) => p.id === collision.id));
        block(owner?.row ?? null, duplicatePath.code, duplicatePath.message);
      }
      const paths = new Map((ids.length ? await readInterfacePaths(mg, tenantId, ids) : []).map((path) => [path.id, path]));
      const legs = ids.length ? await readEffectiveLegs(mg, tenantId, ids) : [];
      const references = new Map<string, string | null>((ids.length ? await mg.query(
        'SELECT id, interface_reference FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids],
      ) : []).map((row: { id: string; interface_reference: string | null }) => [row.id, row.interface_reference]));
      const legType = new Map(legs.map((leg) => [leg.id, leg.leg_type]));
      const outcome = (hidden: boolean): InterfaceSeriesRowOutcome[] => done.map(({ row, interfaceId, created, instances, sharedLegChange }) => {
        const own = (id: string | null, fresh: boolean) => (hidden && fresh ? null : id);
        const steps = legs.filter((leg) => leg.interface_id === interfaceId);
        const flows = instances.map((flow) => ({ path: paths.get(flow.id) as InterfacePath, created: flow.created, signals: flow.signals }));
        return {
          row,
          interface: { id: own(interfaceId, created), interface_reference: own(interfaceId && (references.get(interfaceId) ?? null), created), created },
          instances: flows.map(({ path, created: fresh, signals }) => ({
            id: own(path.id, fresh), environment: path.environment, name: path.name, created: fresh,
            bindings: path.usages.map((usage) => ({
              leg_type: legType.get(usage.interface_leg_id) ?? null,
              shared_config_id: own(usage.shared_config_id ?? null, !!usage.shared_config_id && createdConfigs.has(usage.shared_config_id)),
              shared: !!usage.shared_config_id,
              source_application_name: usage.source_application_name, target_application_name: usage.target_application_name,
              source_environment: usage.source_deployment?.environment ?? null, target_environment: usage.target_deployment?.environment ?? null,
              cross_environment: usage.cross_environment, outside_interface_instance_environment: usage.outside_interface_instance_environment,
            })),
            signals,
          })),
          shared_leg_change: sharedLegChange,
          to_complete: [
            // A new INT's own steps keep the catalog's first values, the kept side's aside (shared or copied).
            ...(created ? steps.filter((leg) => leg.leg_type !== keptType && !leg.shared_leg_id) : [])
              .map((leg) => ({ interface_instance_id: null, environment: null, leg_type: leg.leg_type })),
            ...flows.flatMap(({ path, created: fresh }) => steps.filter((leg) => !path.usages.some((usage) => usage.interface_leg_id === leg.id))
              .map((leg) => ({ interface_instance_id: own(path.id, fresh), environment: path.environment, leg_type: leg.leg_type }))),
          ],
          not_copied: created ? NOT_COPIED : [],
        };
      });
      const preview: InterfaceSeriesPreview = {
        command,
        shared_leg: command.share_leg ? {
          id: keptLeg?.shared_leg_id ?? null, promoted: !keptLeg?.shared_leg_id,
          model_binding_ids: promotion?.model_binding_ids ?? [], interface_instances: promotion?.interface_instances ?? [], links_moved: promotion?.links_moved ?? [],
        } : null,
        rows: outcome(true), blockers, requires_confirmation: true, fingerprint,
      };
      return { preview, result: { shared_leg_id: command.share_leg ? definitionId : null, rows: outcome(false) } };
    });
  }

  /** The model, its step on the kept side and the model's bindings the rows name: read to choose the locks, then again under them. */
  private async readModel(mg: EntityManager, tenantId: string, command: InterfaceSeriesCommand) {
    const [model]: Array<Record<string, any>> = await mg.query(
      `SELECT i.id, i.integration_route_type AS route, i.source_application_id, i.target_application_id, ${GENERAL.map((field) => `i.${field}`).join(', ')},
              ARRAY(SELECT m.application_id FROM interface_middleware_applications m
                     WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1)::text[] AS middleware_application_ids
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, command.interface_id],
    );
    if (!model) throw interfaceNotFound();
    await assertSimpleRoutes(mg, tenantId, [model.id]);
    const keptType = model.route === 'via_middleware' ? (command.side === 'targets' ? 'extract' : 'load') : 'direct';
    const keptLeg = (await readEffectiveLegs(mg, tenantId, [model.id])).find((leg) => leg.leg_type === keptType);
    const ids = uniq(command.rows.flatMap((row) => row.instances.flatMap((flow) => flow.bindings.map((binding) => binding.model_binding_id))));
    const modelBindings: ModelBinding[] = ids.length ? await mg.query(
      'SELECT id, interface_leg_id, shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[]) ORDER BY id',
      [tenantId, model.id, ids],
    ) : [];
    return { model, keptType, keptLeg, modelBindings };
  }

  /**
   * The commands of the series, row by row; a refused one (400, 404) becomes a blocker of its row and
   * the row stops there. An instance or sharing command is previewed, then applied on its preview's
   * fingerprint: the series' confirmation covers what the row shows of it, and nothing else.
   */
  private async compose(
    command: InterfaceSeriesCommand, actor: InterfaceUsageReader, mg: EntityManager, audit: AuditSourceOptions,
    ctx: {
      model: Record<string, any>; keptType: string; keptLeg: Record<string, any> | undefined; promotable: string[];
      blocked: Set<number>; block: Block;
    },
  ): Promise<{ done: Done[]; definitionId: string | null; promotion: Promotion | null; createdConfigs: Set<string> }> {
    const { tenantId, userId } = actor;
    const { model, keptType, keptLeg, promotable, blocked, block } = ctx;
    const opts = { manager: mg, audit, duplicateBatch: true };
    const blocks = (row: number | null, list: InterfaceChangeBlocker[]) => list.forEach((one) => block(row, one.code, one.message, one.params));
    const unknownValues = new Set<string>();
    /** A refusal (400, 404) blocks the row; one of a model's value the catalog no longer offers is said once, without a row. */
    const refused = (row: number | null, copiesModel = false) => (error: unknown): null => {
      const body = commandRefusal(error);
      const source = catalogRefusalDetailOf(error)?.list ?? (body.code === 'classification_unknown' ? 'dataClasses' : undefined);
      const field = copiesModel && source ? MODEL_CATALOG_FIELDS[source] : undefined;
      if (field) {
        if (!unknownValues.has(field)) block(null, 'INTERFACE_SERIES_MODEL_VALUE_UNKNOWN', 'A value of the model interface is no longer in the catalog. Correct the model interface first.', { field });
        unknownValues.add(field);
        return null;
      }
      blocks(row, body.blockers ?? [{ code: body.code ?? 'INTERFACE_SERIES_ROW_REFUSED', message: String(body.message ?? ''), params: body.params ?? {} }]);
      return null;
    };
    const copy = <T>(row: number, run: () => Promise<T>): Promise<T | null> => run().catch(refused(row, true));
    const composed = async <P extends { blockers: InterfaceChangeBlocker[]; fingerprint: string }, R>(
      row: number | null,
      service: {
        preview(body: unknown, who: InterfaceUsageReader, options: { manager: EntityManager }): Promise<P>;
        apply(body: unknown, who: InterfaceUsageReader, options: { manager: EntityManager; audit?: AuditSourceOptions; fingerprint?: string | null }): Promise<R>;
      },
      body: Record<string, unknown>, hidden: (preview: P) => string[],
    ): Promise<{ shown: P; result: R } | null> => {
      try {
        const shown = await service.preview(body, actor, opts);
        if (shown.blockers.length) {
          blocks(row, shown.blockers);
          return null;
        }
        const effects = hidden(shown);
        if (effects.length) {
          block(row, 'INTERFACE_SERIES_STEP_NEEDS_REVIEW', 'This row changes more than the series shows. Make this change on its own first.', { operation: body.operation, effects });
          return null;
        }
        return { shown, result: await service.apply(body, actor, { ...opts, fingerprint: shown.fingerprint }) };
      } catch (error) {
        return refused(row)(error);
      }
    };
    const signals = (preview: InterfaceInstanceChangePreview) => uniq(preview.signals.map((signal) => signal.code).filter((code) => code !== 'INTERFACE_PATH_INCOMPLETE'));

    let definitionId: string | null = command.share_leg ? keptLeg?.shared_leg_id ?? null : null;
    let promotion: Promotion | null = null;
    const createdConfigs = new Set<string>();
    if (command.share_leg && keptType !== 'direct' && !definitionId) {
      if (!keptLeg) {
        block(null, 'INTERFACE_LEG_NOT_FOUND', 'Interface leg not found');
      } else {
        // The model's private step becomes the shared one, with the configurations of the bindings the rows reuse.
        const promoted = uniq(command.rows.flatMap((row) => row.instances.flatMap((flow) => flow.bindings.map((binding) => binding.model_binding_id))))
          .filter((id) => promotable.includes(id));
        const shared = await composed(null, this.sharing, {
          operation: 'promote_leg', interface_leg_id: keptLeg.id, ...(promoted.length ? { binding_ids: promoted } : {}),
        }, sharingUnshown);
        if (shared) {
          definitionId = shared.result.creates.find((item) => item.table === 'interface_shared_legs')?.id ?? null;
          shared.result.creates.filter((item) => item.table === 'interface_shared_configs').forEach((item) => createdConfigs.add(item.id));
          // A promoted binding's configuration is keyed `new:<binding id>` in the promotion's preview; the result lists the same items in order.
          const bindingOf = new Map(shared.result.creates.map((item, k) => [item.id, shared.shown.creates[k].id.replace(/^new:/, '')]));
          const moved = shared.shown.updates.filter((item) => item.table === 'interface_connection_links').map((item) => item.id);
          // The network links of a promoted binding follow it to its configuration.
          const links: Array<{ shared_config_id: string; count: number }> = moved.length ? await mg.query(
            `SELECT shared_config_id, count(*)::int AS count FROM interface_connection_links
              WHERE tenant_id = $1 AND id = ANY($2::uuid[]) GROUP BY shared_config_id`, [tenantId, moved],
          ) : [];
          promotion = {
            model_binding_ids: [...createdConfigs].map((id) => bindingOf.get(id)!).sort(),
            interface_instances: shared.shown.scope.interface_instances.map(({ id, environment }) => ({ id, environment })),
            links_moved: links.map((row) => ({ model_binding_id: bindingOf.get(row.shared_config_id)!, link_count: row.count }))
              .sort((a, b) => a.model_binding_id.localeCompare(b.model_binding_id)),
          };
        }
      }
    }
    // A promotion refused: each row still shows its INT, created or completed, without its flows.
    const stopped = command.share_leg && keptType !== 'direct' && !definitionId;
    const modelIds = uniq(command.rows.flatMap((row) => row.instances.flatMap((flow) => flow.bindings.map((binding) => binding.model_binding_id))));
    const configOf = new Map<string, string | null>((modelIds.length ? await mg.query(
      'SELECT id, shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, modelIds],
    ) : []).map((row: { id: string; shared_config_id: string | null }) => [row.id, row.shared_config_id]));

    const done: Done[] = [];
    for (const [i, row] of command.rows.entries()) {
      const entry: Done = { row: i, interfaceId: row.interface_id ?? null, created: !row.interface_id, instances: [], sharedLegChange: null };
      done.push(entry);
      if (blocked.has(i)) continue;
      if (!entry.interfaceId) {
        const created = await copy(i, () => this.interfaces.create({
          ...pick(model, GENERAL), name: row.name, interface_id: row.business_code ?? null,
          source_application_id: row.source_application_id, target_application_id: row.target_application_id,
          integration_route_type: model.route, middleware_application_ids: model.middleware_application_ids, lifecycle: 'proposed',
        }, tenantId, userId, opts));
        if (!created) continue;
        entry.interfaceId = created.id;
      }
      if (stopped) continue;
      const interfaceId = entry.interfaceId;
      const legs = await readEffectiveLegs(mg, tenantId, [interfaceId]);
      const leg = legs.find((one) => one.leg_type === keptType);
      if (definitionId && leg && leg.shared_leg_id !== definitionId) {
        const attached = await composed(i, this.sharing, { operation: 'attach_leg', interface_leg_id: leg.id, shared_leg_id: definitionId }, sharingUnshown);
        if (!attached) continue;
        // A completed INT's step takes the definition's values, for every flow of the INT; a new one is made with them.
        const differences = attached.shown.differences.map(({ field, before, after }) => ({ field, before, after }));
        const touched = attached.shown.scope.interface_instances.filter((one) => one.interface_id === interfaceId).map(({ id, environment }) => ({ id, environment }));
        if (!entry.created && (differences.length || touched.length)) entry.sharedLegChange = { differences, interface_instances: touched };
      } else if (!command.share_leg && entry.created && leg && keptLeg) {
        // Without sharing, the new INT's step of the kept side is a private copy of the model's.
        const copied = await copy(i, () => this.interfaces.updateLegs(interfaceId, { items: [{ id: leg.id, ...pick(keptLeg, LEG_PROPS) }] }, tenantId, userId, opts));
        if (!copied) continue;
      }
      for (const flow of row.instances) {
        const items: Array<Record<string, string>> = [];
        for (const binding of flow.bindings) {
          const legId = legs.find((one) => one.leg_type === binding.leg_type)?.id;
          const config = binding.model_binding_id ? configOf.get(binding.model_binding_id) ?? null : binding.shared_config_id;
          if (!legId) block(i, 'INTERFACE_LEG_NOT_FOUND', 'Interface leg not found', { leg_type: binding.leg_type });
          else if (binding.model_binding_id && !config) block(i, 'INTERFACE_SERIES_CONFIG_PRIVATE', 'This binding of the model has no shared configuration.');
          else items.push(config ? { interface_leg_id: legId, shared_config_id: config }
            : { interface_leg_id: legId, source_instance_id: binding.source_instance_id!, target_instance_id: binding.target_instance_id! });
        }
        if (blocked.has(i)) break;
        if (flow.interface_instance_id) {
          let last: InterfaceInstanceChangePreview | null = null;
          for (const item of items) {
            const added = await composed(i, this.instances, { operation: 'create_binding', interface_instance_id: flow.interface_instance_id, ...item }, instanceUnshown);
            if (!added) break;
            last = added.shown;
          }
          if (blocked.has(i)) break;
          entry.instances.push({ id: flow.interface_instance_id, created: false, signals: last ? signals(last) : [] });
        } else {
          const made = await composed(i, this.instances, compact({
            operation: 'create_instance', interface_id: interfaceId, environment: flow.environment, name: flow.name, lifecycle: flow.lifecycle, bindings: items,
          }), instanceUnshown);
          if (!made?.result) break;
          entry.instances.push({ id: made.result.id, created: true, signals: signals(made.shown) });
        }
      }
    }
    return { done, definitionId, promotion, createdConfigs };
  }
}
