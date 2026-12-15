import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type AuditSourceOptions, writeAuditLog } from '../audit/audit.service';
import { UUID_RE } from '../common/relations/relation-target';
import {
  InterfaceInstanceCommandsService, assertInterfaceWriter, interfaceNotFound, invalid, stable, type InterfaceChangeBlocker,
} from '../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../interface-bindings/interface-sharing-commands.service';
import { interfaceChangeFingerprint } from '../interface-bindings/interface-path-rule';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { interfaceBadRequest, lockInterfaceWriteScope } from '../interfaces/interface-companies';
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
 */

const MAX_ROWS = 50;
const SAVEPOINT = 'interface_series';
const LEG_TYPES = ['direct', 'extract', 'transform', 'load'] as const;
/** What a new INT takes from its model besides its route, middleware and category. */
const GENERAL = ['business_purpose', 'business_process_id', 'data_category', 'data_class', 'contains_pii', 'pii_description',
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

type SeriesBinding = {
  leg_type: string | null; shared_config_id: string | null; source_environment: string | null; target_environment: string | null;
  cross_environment: boolean | null; outside_interface_instance_environment: boolean | null;
};
/** One row as the preview shows it (created objects without ids) and the confirmation returns it. */
export type InterfaceSeriesRowOutcome = {
  row: number;
  interface: { id: string | null; interface_reference: string | null; created: boolean };
  instances: Array<{ id: string | null; environment: string; name: string | null; created: boolean; bindings: SeriesBinding[] }>;
  /** The steps left to describe (`interface_instance_id` null) or to bind in a flow. */
  to_complete: Array<{ interface_instance_id: string | null; environment: string | null; leg_type: string }>;
  not_copied: string[];
};
export type InterfaceSeriesPreview = {
  command: InterfaceSeriesCommand;
  /** The shared step of the kept side: the model's (`promoted` when this series shares it first). */
  shared_leg: { id: string | null; promoted: boolean } | null;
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
const pick = (row: Record<string, unknown>, keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, row[key]]));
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
  return compact({
    interface_instance_id: existing ? uuid(flow.interface_instance_id, `${at}.interface_instance_id`) : undefined,
    environment: flow.environment as string | undefined,
    name: flow.name as string | null | undefined,
    lifecycle: flow.lifecycle === undefined ? undefined : text(flow.lifecycle, `${at}.lifecycle`),
    bindings: list(flow.bindings, `${at}.bindings`, 1).map((binding, k) => normalizeBinding(binding, `${at}.bindings.${k}`)),
  });
}

/** The command checked field by field (400 `INTERFACE_COMMAND_INVALID`), 50 rows at most (400 `INTERFACE_SERIES_TOO_LARGE`). */
export function normalizeInterfaceSeriesCommand(raw: unknown): InterfaceSeriesCommand {
  const command = shape(raw, '', ['operation', 'interface_id', 'side', 'rows'], ['share_leg']);
  if (command.side !== 'sources' && command.side !== 'targets') throw invalid('side');
  if (command.share_leg !== undefined && typeof command.share_leg !== 'boolean') throw invalid('share_leg');
  const rows = list(command.rows, 'rows', 1);
  if (rows.length > MAX_ROWS) throw interfaceBadRequest('INTERFACE_SERIES_TOO_LARGE', `A series takes ${MAX_ROWS} rows at most.`, { max: MAX_ROWS });
  return {
    operation: 'create_interface_series', interface_id: uuid(command.interface_id, 'interface_id'), side: command.side,
    share_leg: command.share_leg === true,
    rows: rows.map((raw, i): InterfaceSeriesRow => {
      const at = `rows.${i}`;
      const row = shape(raw, at, ['source_application_id', 'target_application_id'], ['interface_id', 'name', 'business_code', 'instances']);
      const existing = row.interface_id !== undefined;
      const clash = existing ? ['name', 'business_code'].find((key) => row[key] !== undefined) : row.name === undefined ? 'name' : undefined;
      if (clash) throw invalid(`${at}.${clash}`);
      return compact({
        source_application_id: uuid(row.source_application_id, `${at}.source_application_id`),
        target_application_id: uuid(row.target_application_id, `${at}.target_application_id`),
        interface_id: existing ? uuid(row.interface_id, `${at}.interface_id`) : undefined,
        name: existing ? undefined : text(row.name, `${at}.name`),
        business_code: row.business_code == null ? undefined : text(row.business_code, `${at}.business_code`),
        instances: list(row.instances ?? [], `${at}.instances`, 0).map((flow, j) => normalizeInstance(flow, `${at}.instances.${j}`)),
      });
    }),
  };
}

type StateRow = { id: string; kind: 'interface' | 'leg' | 'instance' | 'binding'; parent: string | null;
  source_application_id: string | null; target_application_id: string | null; updated_at: Date };
type Done = { row: number; interfaceId: string | null; created: boolean; instances: Array<{ id: string; created: boolean }> };

@Injectable()
export class InterfaceSeriesService {
  constructor(
    private readonly interfaces: InterfacesService,
    private readonly instances: InterfaceInstanceCommandsService,
    private readonly sharing: InterfaceSharingCommandsService,
    private readonly settings: ItOpsSettingsService,
  ) {}

  /** The effect of the series, row by row, and its fingerprint; nothing stays written. */
  async preview(raw: unknown, actor: InterfaceUsageReader, opts: InterfaceSeriesOptions): Promise<InterfaceSeriesPreview> {
    await assertInterfaceWriter(opts.manager, actor);
    const command = normalizeInterfaceSeriesCommand(raw);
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
    const command = normalizeInterfaceSeriesCommand(raw);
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
      if (done.after_json?.intent !== intent || !done.after_json.result) {
        throw new ConflictException({ code: 'INTERFACE_SERIES_KEY_REUSED', message: 'This key was used for another series.' });
      }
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
    command: InterfaceSeriesCommand, actor: InterfaceUsageReader, mg: EntityManager, audit: AuditSourceOptions,
    keep: (preview: InterfaceSeriesPreview) => boolean,
  ): Promise<{ preview: InterfaceSeriesPreview; result: InterfaceSeriesResult }> {
    const { tenantId } = actor;
    const [model] = await mg.query(
      `SELECT i.id, i.integration_route_type AS route, i.source_application_id, i.target_application_id, ${GENERAL.map((field) => `i.${field}`).join(', ')},
              ARRAY(SELECT m.application_id FROM interface_middleware_applications m
                     WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1)::text[] AS middleware_application_ids
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, command.interface_id],
    );
    if (!model) throw interfaceNotFound();
    const keptType = model.route === 'via_middleware' ? (command.side === 'targets' ? 'extract' : 'load') : 'direct';
    const keptSide = command.side === 'targets' ? 'source_application_id' : 'target_application_id';
    const keptLeg = (await readEffectiveLegs(mg, tenantId, [model.id])).find((leg) => leg.leg_type === keptType);
    const bindings = command.rows.flatMap((row) => row.instances.flatMap((flow) => flow.bindings));
    const modelBindingIds = uniq(bindings.map((binding) => binding.model_binding_id));
    const modelBindings: Array<{ id: string; interface_leg_id: string; shared_config_id: string | null }> = modelBindingIds.length ? await mg.query(
      'SELECT id, interface_leg_id, shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])',
      [tenantId, model.id, modelBindingIds],
    ) : [];
    const legIds = command.share_leg && keptLeg?.shared_leg_id ? [keptLeg.shared_leg_id] : [];
    const configIds = uniq([...bindings.map((binding) => binding.shared_config_id), ...modelBindings.map((binding) => binding.shared_config_id)]);
    // The INTs and deployments the shared resources reach are locked with the others (`lockInterfaceSharing`).
    const [used] = await mg.query(
      `SELECT ARRAY(SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id = ANY($2::uuid[])
                    UNION SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = ANY($3::uuid[]))::text[] AS interface_ids,
              ARRAY(SELECT unnest(ARRAY[source_instance_id, target_instance_id]) FROM interface_shared_configs
                     WHERE tenant_id = $1 AND (id = ANY($3::uuid[]) OR shared_leg_id = ANY($2::uuid[])))::text[] AS deployment_ids`,
      [tenantId, legIds, configIds],
    );
    const deploymentIds = uniq([...bindings.flatMap((binding) => [binding.source_instance_id, binding.target_instance_id]), ...used.deployment_ids]);
    const interfaceIds = uniq([model.id, ...command.rows.map((row) => row.interface_id), ...used.interface_ids]);
    // The order of the repository: tenant, applications, deployments, INTs, instances, shared resources, bindings.
    await this.settings.lockSettingsForWrite(tenantId, mg);
    const applicationIds = [...command.rows.flatMap((row) => [row.source_application_id, row.target_application_id]), ...model.middleware_application_ids];
    if (!await lockInterfaceWriteScope(mg, tenantId, interfaceIds, { deploymentIds, applicationIds })) throw interfaceNotFound();
    const locked = await lockInterfaceInstances(mg, tenantId, interfaceIds, { sharing: { sharedLegIds: legIds, sharedConfigIds: configIds } });

    const state: StateRow[] = await mg.query(
      `SELECT id, 'interface' AS kind, NULL::uuid AS parent, source_application_id, target_application_id, updated_at
         FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])
       UNION ALL SELECT id, 'leg', interface_id, NULL, NULL, updated_at FROM interface_legs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
       UNION ALL SELECT id, 'instance', interface_id, NULL, NULL, updated_at FROM interface_instances WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])
       UNION ALL SELECT id, 'binding', interface_id, NULL, NULL, updated_at FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`,
      [tenantId, interfaceIds],
    );
    const deployments: Array<{ id: string; environment: string }> = await mg.query(
      'SELECT id, environment FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, deploymentIds],
    );
    const fingerprint = interfaceChangeFingerprint({
      tenant_id: tenantId, user_id: actor.userId, operation: stable(command), usages: state, deployments, company_ids: [],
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
      }
      if (row.business_code && taken.has(row.business_code)) block(i, 'INTERFACE_SERIES_CODE_TAKEN', 'This business code is already used.', { code: row.business_code });
      if (row.business_code) taken.add(row.business_code);
      for (const flow of row.instances) {
        const held = flow.interface_instance_id ? byId.get(flow.interface_instance_id) : null;
        if (flow.interface_instance_id && (held?.kind !== 'instance' || held.parent !== row.interface_id)) block(i, 'INTERFACE_INSTANCE_NOT_FOUND', 'Interface flow not found');
        for (const binding of flow.bindings.filter((one) => one.model_binding_id)) {
          if (!modelBindings.some((one) => one.id === binding.model_binding_id && one.interface_leg_id === keptLeg?.id)) block(i, 'INTERFACE_BINDING_NOT_FOUND', 'Binding not found');
        }
      }
    });

    await mg.query(`SAVEPOINT ${SAVEPOINT}`);
    let kept = false;
    try {
      const { done, definitionId } = await this.compose(command, actor, mg, audit, { model, keptType, keptLeg, blocked, block });
      const ids = uniq(done.map((row) => row.interfaceId));
      const paths = new Map((ids.length ? await readInterfacePaths(mg, tenantId, ids) : []).map((path) => [path.id, path]));
      const legs = ids.length ? await readEffectiveLegs(mg, tenantId, ids) : [];
      const references = new Map<string, string | null>((ids.length ? await mg.query(
        'SELECT id, interface_reference FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids],
      ) : []).map((row: { id: string; interface_reference: string | null }) => [row.id, row.interface_reference]));
      const legType = new Map(legs.map((leg) => [leg.id, leg.leg_type]));
      const outcome = (hidden: boolean): InterfaceSeriesRowOutcome[] => done.map(({ row, interfaceId, created, instances }) => {
        const own = (id: string | null, fresh: boolean) => (hidden && fresh ? null : id);
        const steps = legs.filter((leg) => leg.interface_id === interfaceId);
        const flows = instances.map((flow) => ({ path: paths.get(flow.id) as InterfacePath, created: flow.created }));
        return {
          row,
          interface: { id: own(interfaceId, created), interface_reference: own(interfaceId && (references.get(interfaceId) ?? null), created), created },
          instances: flows.map(({ path, created: fresh }) => ({
            id: own(path.id, fresh), environment: path.environment, name: path.name, created: fresh,
            bindings: path.usages.map((usage) => ({
              leg_type: legType.get(usage.interface_leg_id) ?? null, shared_config_id: usage.shared_config_id ?? null,
              source_environment: usage.source_deployment?.environment ?? null, target_environment: usage.target_deployment?.environment ?? null,
              cross_environment: usage.cross_environment, outside_interface_instance_environment: usage.outside_interface_instance_environment,
            })),
          })),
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
        shared_leg: command.share_leg ? { id: keptLeg?.shared_leg_id ?? null, promoted: !keptLeg?.shared_leg_id } : null,
        rows: outcome(true), blockers, requires_confirmation: true, fingerprint,
      };
      kept = keep(preview);
      return { preview, result: { shared_leg_id: command.share_leg ? definitionId : null, rows: outcome(false) } };
    } finally {
      await mg.query(kept ? `RELEASE SAVEPOINT ${SAVEPOINT}` : `ROLLBACK TO SAVEPOINT ${SAVEPOINT}`);
    }
  }

  /**
   * The commands of the series, row by row; a refused one (400, 404) becomes a blocker of its row and
   * the row stops there. A confirmation a command asks for is covered by the series' own.
   */
  private async compose(
    command: InterfaceSeriesCommand, actor: InterfaceUsageReader, mg: EntityManager, audit: AuditSourceOptions,
    ctx: {
      model: Record<string, any>; keptType: string; keptLeg: Record<string, any> | undefined; blocked: Set<number>;
      block: (row: number | null, code: string, message: string, params?: Record<string, unknown>) => void;
    },
  ): Promise<{ done: Done[]; definitionId: string | null }> {
    const { tenantId, userId } = actor;
    const { model, keptType, keptLeg, blocked, block } = ctx;
    const opts = { manager: mg, audit };
    const refused = (row: number | null) => (error: unknown): null => {
      if (!(error instanceof HttpException) || ![400, 404].includes(error.getStatus())) throw error;
      const body = error.getResponse() as { code?: string; message?: unknown; params?: Record<string, unknown>; blockers?: InterfaceChangeBlocker[] };
      for (const one of body.blockers ?? [{ code: body.code ?? 'INTERFACE_SERIES_ROW_REFUSED', message: String(body.message ?? ''), params: body.params ?? {} }]) {
        block(row, one.code, one.message, one.params);
      }
      return null;
    };
    const step = async <T>(row: number | null, run: (fingerprint: string | null) => Promise<T>): Promise<T | null> => {
      try {
        return await run(null);
      } catch (error) {
        const body = error instanceof ConflictException ? error.getResponse() as { code?: string; preview?: { fingerprint: string } } : null;
        if (body?.code !== 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED' || !body.preview) return refused(row)(error);
        return run(body.preview.fingerprint).catch(refused(row));
      }
    };

    let definitionId: string | null = command.share_leg ? keptLeg?.shared_leg_id ?? null : null;
    if (command.share_leg && keptType !== 'direct' && !definitionId) {
      if (!keptLeg) {
        block(null, 'INTERFACE_LEG_NOT_FOUND', 'Interface leg not found');
      } else {
        // The model's private step becomes the shared one, with the configurations of the bindings the rows reuse.
        const promoted = uniq(command.rows.flatMap((row) => row.instances.flatMap((flow) => flow.bindings.map((binding) => binding.model_binding_id))));
        const shared = await step(null, (fingerprint) => this.sharing.apply(
          { operation: 'promote_leg', interface_leg_id: keptLeg.id, ...(promoted.length ? { binding_ids: promoted } : {}) }, actor, { ...opts, fingerprint },
        ));
        definitionId = shared?.creates.find((item) => item.table === 'interface_shared_legs')?.id ?? null;
      }
      if (!definitionId) return { done: [], definitionId };
    }
    const modelIds = uniq(command.rows.flatMap((row) => row.instances.flatMap((flow) => flow.bindings.map((binding) => binding.model_binding_id))));
    const configOf = new Map<string, string | null>((modelIds.length ? await mg.query(
      'SELECT id, shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, modelIds],
    ) : []).map((row: { id: string; shared_config_id: string | null }) => [row.id, row.shared_config_id]));

    const done: Done[] = [];
    for (const [i, row] of command.rows.entries()) {
      const entry: Done = { row: i, interfaceId: row.interface_id ?? null, created: !row.interface_id, instances: [] };
      done.push(entry);
      if (blocked.has(i)) continue;
      if (!entry.interfaceId) {
        const created = await step(i, () => this.interfaces.create({
          ...pick(model, GENERAL), name: row.name, interface_id: row.business_code ?? null,
          source_application_id: row.source_application_id, target_application_id: row.target_application_id,
          integration_route_type: model.route, middleware_application_ids: model.middleware_application_ids, lifecycle: 'proposed',
        }, tenantId, userId, opts));
        if (!created) continue;
        entry.interfaceId = created.id;
      }
      const interfaceId = entry.interfaceId;
      const legs = await readEffectiveLegs(mg, tenantId, [interfaceId]);
      const leg = legs.find((one) => one.leg_type === keptType);
      if (definitionId && leg && leg.shared_leg_id !== definitionId) {
        const attached = await step(i, (fingerprint) => this.sharing.apply(
          { operation: 'attach_leg', interface_leg_id: leg.id, shared_leg_id: definitionId }, actor, { ...opts, fingerprint },
        ));
        if (!attached) continue;
      } else if (!command.share_leg && entry.created && leg && keptLeg) {
        // Without sharing, the new INT's step of the kept side is a private copy of the model's.
        const copied = await step(i, () => this.interfaces.updateLegs(interfaceId, { items: [{ id: leg.id, ...pick(keptLeg, LEG_PROPS) }] }, tenantId, userId, opts));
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
          for (const item of items) {
            if (!await step(i, (fingerprint) => this.instances.apply(
              { operation: 'create_binding', interface_instance_id: flow.interface_instance_id, ...item }, actor, { ...opts, fingerprint },
            ))) break;
          }
          if (blocked.has(i)) break;
          entry.instances.push({ id: flow.interface_instance_id, created: false });
        } else {
          const path = await step(i, (fingerprint) => this.instances.apply(compact({
            operation: 'create_instance', interface_id: interfaceId, environment: flow.environment, name: flow.name, lifecycle: flow.lifecycle, bindings: items,
          }), actor, { ...opts, fingerprint }));
          if (!path) break;
          entry.instances.push({ id: path.id, created: true });
        }
      }
    }
    return { done, definitionId };
  }
}
