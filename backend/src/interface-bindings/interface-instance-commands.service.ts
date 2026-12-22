import { readInstanceEditor } from '../interfaces/interface-instance-editor';
import type { InterfaceImpactAccess } from '../interfaces/interface-usage-impact';
import { writeSharingPlan } from './interface-sharing-write';
import {
  incompatibleTreatment, ownerValues, planReuse, readTreatments, requireNetworkAccess,
  treatmentAccess, treatmentChanged, treatmentScope, withheldTreatment, type ReuseChoice, type ReuseEffect,
} from './interface-treatment-reuse';
import { duplicateAfter, duplicateOf, duplicateTransfer, readDuplicateState, repeatsTransfer } from './interface-duplicates';
import { planOccurrences, writeBindingSources, type OccurrenceOptions, type OccurrencePlan } from './interface-occurrence-plan';
import type { DeliveryBranch } from './interface-delivery-paths';
import { groupBy, type LocalLeg } from '../interfaces/interface-deliveries';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { deploymentLabelText } from '../app-instances/deployment-designation';
import { type AuditEntry, type AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';
import { moduleRightRequired } from '../auth/module-right-required';
import { hasLevel } from '../common/relations/relations-access';
import { resolveOfferedCatalogCode } from '../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService, type ItOpsSettings } from '../it-ops-settings/it-ops-settings.service';
import { interfaceBadRequest, lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { lockInterfaceInstances } from '../interfaces/interface-instance-write';
import { hasLocalStructure } from '../interfaces/interface-legacy-route';
import { runnerBlocker, runnerWouldLoseEndpoint, treatmentFields } from '../interfaces/interface-treatment';
import { readEffectiveLegs, readInterfacePaths, type EffectiveLeg, type InterfacePath } from '../interfaces/interface-usage-read';
import { dropUnboundMessageLists, instanceMessages, readMessageLinks } from '../interfaces/interface-messages';
import { mappingScopeChange, readMappingRuleScopes, type MappingScopeChange } from '../interfaces/interface-mapping-scope';
import { ENVIRONMENTS, assertInterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { bindingBreaks, deploymentOption, readRuleWorld, worldInterfaceCompanies, type RuleWorld, type SideBreak } from './binding-rule';
import { legacySharedStatus, normalizeBindingAuthMode, normalizeBindingStatus, normalizeBindingText } from './interface-bindings.service';
import { interfaceInstanceRestrictionSql } from './interface-instance-companies';
import type { InterfaceSharedConfig } from '../interfaces/interface-shared-config.entity';
import { checkCellConfiguration, definitionCellBlockers, sharingBlocker, sharingDefinitionOf } from './interface-sharing-rule';
import { followConnectionRiskModes } from './connection-link-effects';
import {
  PATH_MESSAGES, checkInterfacePath, environmentGaps, interfaceChangeFingerprint, refusalKeys,
  type EnvironmentGap, type PathBinding, type PathBindingEnvironments, type PathDeployment, type PathInterface,
  type PathSignal,
} from './interface-path-rule';

/**
 * The commands of an interface instance (a flow of an INT in one attachment environment) and of its
 * bindings, in the order of every interface command: the author's rights, the locks (tenant,
 * applications, deployments, INT, then instances, bindings, connections and links), the state read
 * again under them, the effect and its fingerprint; then, for `apply` only, the confirmation when
 * the effect needs one (a gap between environments created or changed, a flow removed with its last
 * binding, a flow moved to another attachment), the writes, their history under one `sourceRef`, and
 * the cleanup of the parents.
 * `preview` stops before the confirmation and writes nothing.
 */

const LEGACY_VALUES = ['status', 'source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name',
  'authentication_mode', 'monitoring_url', 'env_notes', 'integration_tool_application_id'] as const;
// The trigger and pattern belong to this usage, even when it uses a shared job.
const LOCAL_SETTINGS = ['trigger_type', 'integration_pattern'] as const;
const VALUES = [...LEGACY_VALUES, ...treatmentFields, ...LOCAL_SETTINGS] as const;
const ENDS = ['source_instance_id', 'target_instance_id'] as const;

export type InterfaceBindingValues = Partial<Record<typeof VALUES[number], string | null>>;
/** A private binding names its two deployments; a shared binding takes its deployments and technical values from the configuration. */
export type InterfaceBindingInput = InterfaceBindingValues & ReuseChoice & { interface_leg_id: string; source_instance_id: string; target_instance_id: string };
export type InterfaceBindingEdit = InterfaceBindingValues & ReuseChoice & { interface_binding_id: string; source_instance_id?: string; target_instance_id?: string };
export type InterfaceInstanceCommand =
  | { operation: 'create_instance'; interface_id: string; environment: string; name?: string | null; lifecycle?: string;
      company_ids?: string[]; bindings: InterfaceBindingInput[] }
  | { operation: 'update_instance'; interface_instance_id: string; environment?: string; name?: string | null; company_ids?: string[] }
  | { operation: 'delete_instance'; interface_instance_id: string }
  | ({ operation: 'create_binding'; interface_instance_id: string; environment?: string } & InterfaceBindingInput)
  /** A deployment added to the instance with everything it exchanges there: all of it, or nothing. */
  | { operation: 'create_bindings'; interface_instance_id: string; environment?: string; bindings: InterfaceBindingInput[] }
  | ({ operation: 'update_binding'; environment?: string } & InterfaceBindingEdit)
  /** A grouped correction of the instance's bindings, checked on the final path only. */
  | { operation: 'update_bindings'; interface_instance_id: string; environment?: string; bindings: InterfaceBindingEdit[] }
  | { operation: 'delete_binding'; interface_binding_id: string }
  /** A change of the instance's environment (QA to Test), alone or with its name and companies: its bindings follow, no deployment changes. */
  | { operation: 'reclassify_instance'; interface_instance_id: string; environment: string; name?: string | null; company_ids?: string[] };

export type Shape = [required: readonly string[], optional: readonly string[]];
const EDIT_SHAPE: Shape = [['interface_binding_id'], [...ENDS, ...LEGACY_VALUES]];
const SHAPES: Record<InterfaceInstanceCommand['operation'], Shape> = {
  create_instance: [['interface_id', 'environment', 'bindings'], ['name', 'lifecycle', 'company_ids']],
  update_instance: [['interface_instance_id'], ['environment', 'name', 'company_ids']],
  delete_instance: [['interface_instance_id'], []],
  create_binding: [['interface_instance_id', 'interface_leg_id'], ['environment', ...ENDS, ...LEGACY_VALUES, 'shared_config_id']],
  create_bindings: [['interface_instance_id', 'bindings'], ['environment']],
  update_binding: [['interface_binding_id'], ['environment', ...EDIT_SHAPE[1]]],
  update_bindings: [['interface_instance_id', 'bindings'], ['environment']],
  delete_binding: [['interface_binding_id'], []],
  reclassify_instance: [['interface_instance_id', 'environment'], ['name', 'company_ids']],
};
const BINDING_SHAPE: Shape = [['interface_leg_id'], [...ENDS, ...LEGACY_VALUES, 'shared_config_id']];
const IDS = new Set(['source_binding_id', 'job_runner_instance_id', 'job_runner_asset_id', 'interface_id', 'interface_instance_id', 'interface_binding_id', 'interface_leg_id', ...ENDS, 'integration_tool_application_id',
  'shared_leg_id', 'shared_config_id', 'business_application_id', 'middleware_application_id']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The key of the instance a creation proposes; its bindings are `new:<index>`. */
const NEW = 'new';

/** A refusal of the effect: the preview lists them, `apply` answers 400 with the first one. */
export type InterfaceChangeBlocker = { code: string; message: string; params: Record<string, unknown> };
export type InterfaceChangeItem = { table: 'interface_instances' | 'interface_bindings' | 'interface_connection_links' | 'interface_shared_configs'; id: string };
/** Several instances of one attachment that the same name, or no name, would not tell apart. */
export type InterfaceInstanceLabelSignal = { code: 'INTERFACE_INSTANCE_LABEL_AMBIGUOUS'; interface_instance_ids: string[] };
export type InterfaceInstanceChangePreview = {
  command: InterfaceInstanceCommand;
  reuses?: ReuseEffect[];
  removed_treatments?: ReuseEffect['after'][];
  branches?: DeliveryBranch[];
  scope?: OccurrenceOptions['scope'];
  creates: InterfaceChangeItem[];
  /** What a reuse writes on the objects kept; otherwise, the outputs whose choice of upstream changes. */
  updates?: InterfaceChangeItem[];
  removes: InterfaceChangeItem[];
  usages: PathBindingEnvironments[];
  /** What the path lacks, without blocking it: a missing relay, empty legs; a label shared in the new attachment. */
  signals: Array<PathSignal | InterfaceInstanceLabelSignal>;
  gaps: { created: EnvironmentGap[]; changed: EnvironmentGap[]; removed: EnvironmentGap[] };
  blockers: InterfaceChangeBlocker[];
  /** `reclassify_instance` only: the mapping rules the new attachment makes applicable or inapplicable. */
  mapping_rules?: MappingScopeChange;
  requires_confirmation: boolean;
  fingerprint: string;
};
// The local contract is server-only. Public routes, imports and assistant keep the legacy contract.
export type InterfaceInstanceCommandOptions = { manager: EntityManager; localStatuses?: boolean; duplicateBatch?: boolean; occurrences?: OccurrenceOptions; treatments?: boolean };
export type InterfaceInstanceApplyOptions = InterfaceInstanceCommandOptions & { fingerprint?: string | null; audit?: AuditSourceOptions };

export const invalid = (field: string) => interfaceBadRequest('INTERFACE_COMMAND_INVALID', 'This change is not valid.', { field });

/** The servers a command names exist in the workspace, and each row runs on a deployment or on a server, never both. */
export async function assertJobRunner(
  mg: EntityManager, tenantId: string, servers: Array<string | null | undefined>, rows: Array<Record<string, unknown>>,
) {
  const ids = [...new Set(servers.filter((id): id is string => !!id))];
  const found: unknown[] = ids.length ? await mg.query('SELECT id FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids]) : [];
  if (found.length !== ids.length || rows.some(r => r.job_runner_instance_id && r.job_runner_asset_id)) throw invalid('job_runner_asset_id');
}
const bindingRequired = () => interfaceBadRequest('INTERFACE_INSTANCE_BINDING_REQUIRED', 'A flow needs at least one binding.');
export const notFound = (code: string, message: string) => new NotFoundException({ code, message });
export const interfaceNotFound = () => notFound('INTERFACE_NOT_FOUND', 'Interface not found');
export const instanceNotFound = () => notFound('INTERFACE_INSTANCE_NOT_FOUND', 'Interface flow not found');
export const bindingNotFound = () => notFound('INTERFACE_BINDING_NOT_FOUND', 'Binding not found');

/** The commands whose `bindings` are created. */
const createsRows = (operation: string) => operation === 'create_instance' || operation === 'create_bindings';

/** `items` is the shape of the entries of `bindings`: a creation's bindings, or the edits of `update_bindings`. */
export function normalizeObject(raw: unknown, [required, optional]: Shape, at: string, items = BINDING_SHAPE, localStatuses = false): Record<string, unknown> {
  const name = (key: string) => (at ? `${at}.${key}` : key);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid(at || 'command');
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!at && key === 'operation') continue;
    if (!required.includes(key) && !optional.includes(key)) throw invalid(name(key));
    if (value !== undefined) out[key] = normalizeField(key, value, name(key), items, localStatuses);
  }
  const missing = required.find((key) => !(key in out));
  if (missing === 'bindings' && items === BINDING_SHAPE) throw bindingRequired();
  if (missing) throw invalid(name(missing));
  return out;
}

function normalizeField(key: string, value: unknown, at: string, items: Shape, localStatuses: boolean): unknown {
  if (IDS.has(key)) {
    if (value === null && (key === 'integration_tool_application_id' || key === 'job_runner_instance_id' || key === 'job_runner_asset_id')) return null;
    if (typeof value !== 'string' || !UUID.test(value)) throw invalid(at);
    return value.toLowerCase();
  }
  if (key === 'environment') {
    // A catalog environment: `all` is a filter of the readers, never an attachment.
    if (!ENVIRONMENTS.some((environment) => environment === value)) throw invalid(at);
    return value;
  }
  if (key === 'company_ids') {
    if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !UUID.test(id))) throw invalid(at);
    return [...new Set(value.map((id: string) => id.toLowerCase()))].sort();
  }
  if (key === 'binding_ids') {
    // A set of bindings: no duplicate, in a stable order.
    if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !UUID.test(id))) throw invalid(at);
    const ids = value.map((id: string) => id.toLowerCase());
    if (new Set(ids).size !== ids.length) throw invalid(at);
    return ids.sort();
  }
  if (key === 'bindings') {
    if (!Array.isArray(value) || value.length === 0) throw items === BINDING_SHAPE ? bindingRequired() : invalid(at);
    const out = value.map((binding, i) => normalizeObject(binding, items, `${at}.${i}`))
      .map((binding, i) => (items === BINDING_SHAPE ? sharedOrPrivate(binding, `${at}.${i}.`, localStatuses) : binding));
    const seen = new Set<unknown>();
    const twice = out.findIndex(({ interface_binding_id: id }) => id && (seen.has(id) || !seen.add(id)));
    if (twice >= 0) throw invalid(`${at}.${twice}.interface_binding_id`);
    return out;
  }
  if (key === 'lifecycle' ? typeof value !== 'string' || !value.trim() : value !== null && typeof value !== 'string') throw invalid(at);
  return value;
}

/** A binding names its two deployments (and its private values), or a shared configuration with an optional local status. */
function sharedOrPrivate(binding: Record<string, unknown>, at: string, localStatuses: boolean): Record<string, unknown> {
  const field = 'shared_config_id' in binding ? [...ENDS, ...VALUES].find((key) => key in binding && !(localStatuses && key === 'status')) : ENDS.find((key) => !(key in binding));
  if (field) throw invalid(at + field);
  return binding;
}

/** The command checked field by field: an unknown operation or field, or a malformed value, is refused (400 `INTERFACE_COMMAND_INVALID`). */
export function normalizeInterfaceInstanceCommand(raw: unknown, localStatuses = false, treatments = false): InterfaceInstanceCommand {
  const operation = (raw as { operation?: unknown } | null)?.operation;
  if (typeof operation !== 'string' || !Object.hasOwn(SHAPES, operation)) throw invalid('operation');
  if (treatments && (createsRows(operation) || operation === 'create_binding' || operation === 'update_binding')) {
    const replace = operation === 'update_binding';
    const extra = ['source_binding_id', ...treatmentFields, ...LOCAL_SETTINGS];
    const shape = SHAPES[operation as InterfaceInstanceCommand['operation']];
    const rowShape: Shape = [BINDING_SHAPE[0], [...BINDING_SHAPE[1], ...extra]];
    const out = normalizeObject(raw, createsRows(operation) ? shape :
      [shape[0], [...shape[1], ...extra, ...(replace ? ['shared_config_id'] : [])]], '', rowShape);
    const rows = createsRows(operation) ? out.bindings as Record<string, unknown>[] : [out];
    for (const row of rows) {
      if (row.source_binding_id || row.shared_config_id) {
        if ((row.source_binding_id && row.shared_config_id) || [...ENDS, ...VALUES].some(field =>
          field in row && (replace || field !== 'status'))) throw invalid('bindings');
      } else if (!replace) sharedOrPrivate(row, '', true);
    }
    return { operation, ...out } as InterfaceInstanceCommand;
  }
  const items: Shape = operation !== 'update_bindings' ? BINDING_SHAPE
    : treatments ? [EDIT_SHAPE[0], [...EDIT_SHAPE[1], ...treatmentFields, ...LOCAL_SETTINGS]] : EDIT_SHAPE;
  const out = normalizeObject(raw, SHAPES[operation as InterfaceInstanceCommand['operation']], '', items, localStatuses);
  return { operation, ...(operation === 'create_binding' ? sharedOrPrivate(out, '', localStatuses) : out) } as InterfaceInstanceCommand;
}

/** One stable string per intent: object keys sorted at every level. */
export const stable = (value: unknown) => JSON.stringify(value, (_key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : item));

/** The author: applications member, no restricted Business Contributor, the session's tenant (the reader's check, one level up). */
export async function assertInterfaceWriter(mg: EntityManager, actor: InterfaceImpactAccess): Promise<void> {
  if (!hasLevel(actor, 'applications', 'member')) throw moduleRightRequired('applications', 'member');
  await assertInterfaceUsageReader(mg, actor);
}

type InstanceRow = Record<string, unknown> & {
  id: string; environment: string; name: string | null; lifecycle: string; company_ids: string[]; updated_at: Date;
};
export type BindingRow = Record<string, unknown> & {
  id: string; interface_instance_id: string; interface_leg_id: string; environment: string;
  source_instance_id: string; target_instance_id: string; shared_config_id: string | null; updated_at: Date;
};
type State = {
  intf: PathInterface & { lifecycle: string };
  legs: LocalLeg[];
  instances: Map<string, InstanceRow>;
  bindings: BindingRow[];
  deployments: Map<string, PathDeployment>;
  /** The shared configurations the command names, locked. */
  configurations: Map<string, InterfaceSharedConfig>;
};

/** The INT, its legs, instances (with their restriction), bindings and the deployments named, read under the locks. */
async function readState(mg: EntityManager, tenantId: string, interfaceId: string, named: string[]): Promise<State> {
  const [intf] = await mg.query(
    `SELECT i.id, i.integration_route_type AS route, i.source_application_id, i.target_application_id, i.lifecycle,
            ARRAY(SELECT m.application_id FROM interface_middleware_applications m
                   WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1)::text[] AS middleware_application_ids
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, interfaceId],
  );
  if (!intf) throw interfaceNotFound();
  const legs = await readEffectiveLegs(mg, tenantId, [interfaceId], true);
  const instances: InstanceRow[] = await mg.query(
    `SELECT p.*, ${interfaceInstanceRestrictionSql('p')}::text[] AS company_ids
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = $2`, [tenantId, interfaceId],
  );
  const bindings: BindingRow[] = await mg.query(
    'SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 ORDER BY created_at, id', [tenantId, interfaceId],
  );
  const ids = [...new Set([...named, ...bindings.flatMap((row) => [row.source_instance_id, row.target_instance_id])])];
  const deployments: PathDeployment[] = await mg.query(
    'SELECT id, application_id, environment FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids],
  );
  return {
    intf, legs, bindings, configurations: new Map(),
    instances: new Map(instances.map((row) => [row.id, row])),
    deployments: new Map(deployments.map((row) => [row.id, row])),
  };
}

/** A binding of the path: a stored one (`key` is its id) or a proposed one (`new:<index>`). */
export type Step = { key: string; interface_leg_id: string; source_instance_id: string; target_instance_id: string };
type Created = Step & { values: Record<string, unknown> };

type Plan = {
  occurrences?: OccurrencePlan;
  reuse?: Awaited<ReturnType<typeof planReuse>>;
  interfaceId: string;
  instance: InstanceRow | null;
  environment: string;
  name: string | null;
  lifecycle: string;
  restriction: string[];
  before: Step[];
  after: Step[];
  /** The bindings whose deployments the command names: rule I3 checks them. */
  written: Set<string>;
  created: Created[];
  updated: Array<{ before: BindingRow; after: BindingRow }>;
  removed: BindingRow[];
  removesInstance: boolean;
  /** The bindings an instance moved to another attachment carries with it. */
  reattached: BindingRow[];
};

const stepOf = (row: BindingRow): Step => ({
  key: row.id, interface_leg_id: row.interface_leg_id, source_instance_id: row.source_instance_id, target_instance_id: row.target_instance_id,
});

function bindingValue(key: typeof VALUES[number], input: InterfaceBindingValues, settings: ItOpsSettings, held?: BindingRow): unknown {
  const value = input[key];
  if (key === 'status') {
    const status = held?.status as string | null | undefined;
    if (held && !normalizeBindingText(value)) return status;
    return normalizeBindingStatus(value, settings, 'proposed', status);
  }
  if ((key === 'trigger_type' || key === 'integration_pattern') && value != null) {
    const list = key === 'trigger_type' ? 'interfaceTriggerTypes' : 'interfacePatterns';
    return resolveOfferedCatalogCode(value, settings[list], {
      what: key === 'trigger_type' ? 'trigger type' : 'integration pattern', list, held: held?.[key] as string | null,
    });
  }
  if (key === 'produced_format' && value !== undefined) {
    return resolveOfferedCatalogCode(value, settings.interfaceFormats, {
      what: 'data format', list: 'interfaceFormats', held: held?.produced_format as string | null,
    });
  }
  if (key === 'authentication_mode') return normalizeBindingAuthMode(value, settings, held?.authentication_mode as string | null | undefined);
  if (key === 'integration_tool_application_id') return value ?? null;
  return normalizeBindingText(value);
}

/** The private values as `InterfaceBindingsService` normalizes them: all of them on a creation, those given on an edit. */
export const bindingValues = (input: InterfaceBindingValues, settings: ItOpsSettings, held?: BindingRow) => Object.fromEntries(
  VALUES.filter((key) => !held || input[key] !== undefined).map((key) => [key, bindingValue(key, input, settings, held)]),
);

function planCommand(command: InterfaceInstanceCommand, interfaceId: string, state: State, settings: ItOpsSettings, localStatuses: boolean, reuse?: Plan['reuse']): Plan {
  const lifecycleOf = (value: string, held?: string) => resolveOfferedCatalogCode(value, settings.lifecycleStates || [], { held, what: 'lifecycle', list: 'lifecycleStates' });
  const stepsOf = (instanceId: string) => state.bindings.filter((row) => row.interface_instance_id === instanceId);
  const instanceOf = (id: string, environment?: string) => {
    const instance = state.instances.get(id);
    if (!instance) throw instanceNotFound();
    if (environment && environment !== instance.environment) {
      throw interfaceBadRequest('INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', 'The environment does not match the flow.', { environment });
    }
    const steps = stepsOf(instance.id);
    return { instance, rows: steps, steps: steps.map(stepOf) };
  };
  const bindingOf = (id: string) => state.bindings.find((row) => row.id === id) ?? (() => { throw bindingNotFound(); })();
  const plain = (instance: InstanceRow, steps: Step[]): Plan => ({
    interfaceId, instance, environment: instance.environment, name: instance.name, lifecycle: instance.lifecycle,
    restriction: instance.company_ids, before: steps, after: steps, written: new Set(), created: [], updated: [], removed: [], removesInstance: false,
    reattached: [],
  });
  const described = (instance: InstanceRow, input: { name?: string | null; company_ids?: string[] }) => ({
    name: input.name === undefined ? instance.name : normalizeBindingText(input.name), restriction: input.company_ids ?? instance.company_ids,
  });
  /** Edits of stored bindings, all applied before the path is checked; a moved one is checked for rule I3, an unchanged one writes nothing. */
  const edited = (instance: InstanceRow, steps: Step[], edits: Array<[BindingRow, InterfaceBindingEdit]>): Plan => {
    const updated = edits.map(([row, input]) => {
      if (row.shared_config_id && (!localStatuses || (!input.status?.trim() && !LOCAL_SETTINGS.some(k => input[k] !== undefined))
        || [...ENDS, ...LEGACY_VALUES, ...treatmentFields].some((field) => field !== 'status' && input[field] !== undefined))) {
        throw interfaceBadRequest('INTERFACE_BINDING_SHARED', 'This binding uses a shared configuration. Change the configuration instead.');
      }
      const after: BindingRow = { ...row, ...bindingValues(input, settings, row),
        source_instance_id: input.source_instance_id ?? row.source_instance_id, target_instance_id: input.target_instance_id ?? row.target_instance_id };
      return { before: row, after };
    }).filter(({ before, after }) => [...ENDS, ...VALUES].some((field) => before[field] !== after[field]));
    const next = new Map(updated.map(({ after }) => [after.id, stepOf(after)]));
    const moved = updated.filter(({ before, after }) => before.source_instance_id !== after.source_instance_id || before.target_instance_id !== after.target_instance_id);
    return { ...plain(instance, steps), after: steps.map((step) => next.get(step.key) ?? step), written: new Set(moved.map(({ after }) => after.id)), updated };
  };
  const proposed = (input: InterfaceBindingInput, i: number): Created => {
    // A previous client chooses the configuration's status on reuse. Local creation
    // has one initial value for all usages, with optional per-usage exceptions.
    const config = reuse?.selected.get(`${NEW}:${i}`) ?? (input.shared_config_id ? state.configurations.get(input.shared_config_id)
      ?? (() => { throw notFound('INTERFACE_SHARED_CONFIG_NOT_FOUND', 'Shared configuration not found'); })() : null);
    const initial = command.operation === 'create_instance' ? command.lifecycle : undefined;
    const status = localStatuses ? input.status?.trim() || initial || 'active' : input.status || initial;
    return {
      key: `${NEW}:${i}`, interface_leg_id: input.interface_leg_id,
      source_instance_id: config?.source_instance_id ?? input.source_instance_id, target_instance_id: config?.target_instance_id ?? input.target_instance_id,
      values: config ? {
        ...Object.fromEntries(VALUES.map((field) => [field, null])),
        status: localStatuses ? normalizeBindingStatus(status, settings) : legacySharedStatus(config.status, settings),
        shared_config_id: config.id, shared_leg_id: config.shared_leg_id,
      } : bindingValues({ ...input, status }, settings),
    };
  };
  switch (command.operation) {
    case 'create_instance': {
      const created = command.bindings.map(proposed);
      return {
        interfaceId, instance: null, environment: command.environment, name: normalizeBindingText(command.name),
        lifecycle: command.lifecycle === undefined ? state.intf.lifecycle : lifecycleOf(command.lifecycle),
        restriction: command.company_ids ?? [], before: [], after: created, written: new Set(created.map((step) => step.key)),
        created, updated: [], removed: [], removesInstance: false, reattached: [],
      };
    }
    case 'update_instance': {
      const { instance, steps } = instanceOf(command.interface_instance_id, command.environment);
      return { ...plain(instance, steps), ...described(instance, command) };
    }
    case 'delete_instance': {
      const { instance, rows, steps } = instanceOf(command.interface_instance_id);
      return { ...plain(instance, steps), after: [], removed: rows, removesInstance: true };
    }
    case 'create_binding': {
      const { instance, steps } = instanceOf(command.interface_instance_id, command.environment);
      const created = [proposed(command, 0)];
      return { ...plain(instance, steps), after: [...steps, ...created], written: new Set([created[0].key]), created };
    }
    case 'create_bindings': {
      const { instance, steps } = instanceOf(command.interface_instance_id, command.environment);
      const created = command.bindings.map(proposed);
      return { ...plain(instance, steps), after: [...steps, ...created], written: new Set(created.map((step) => step.key)), created };
    }
    case 'update_binding': {
      const row = bindingOf(command.interface_binding_id);
      const { instance, steps } = instanceOf(row.interface_instance_id, command.environment);
      if (reuse) return { ...plain(instance, steps), written: new Set([row.id]) };
      return edited(instance, steps, [[row, command]]);
    }
    case 'update_bindings': {
      const { instance, rows, steps } = instanceOf(command.interface_instance_id, command.environment);
      // A binding of another flow, or of another interface, is not found in this one.
      return edited(instance, steps, command.bindings.map((edit) => [
        rows.find((row) => row.id === edit.interface_binding_id) ?? (() => { throw bindingNotFound(); })(), edit,
      ]));
    }
    case 'delete_binding': {
      const row = bindingOf(command.interface_binding_id);
      const { instance, steps } = instanceOf(row.interface_instance_id);
      const after = steps.filter((step) => step.key !== row.id);
      return { ...plain(instance, steps), after, removed: [row], removesInstance: after.length === 0 };
    }
    case 'reclassify_instance': {
      const { instance, rows, steps } = instanceOf(command.interface_instance_id);
      return { ...plain(instance, steps), ...described(instance, command), environment: command.environment, reattached: command.environment === instance.environment ? [] : rows };
    }
  }
}

function outOfRule(world: RuleWorld, broken: SideBreak, key: string): InterfaceChangeBlocker {
  const label = deploymentLabelText(deploymentOption(world, world.deployments.get(broken.deployment_id)!));
  const names = broken.companies.map((id) => world.companyNames.get(id) ?? '')
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).join(', ');
  return {
    code: 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE',
    message: `The ${broken.side} deployment "${label}" serves none of the companies of this interface (${names}). Choose a deployment that serves one of them.`,
    params: { binding: key, side: broken.side, deployment: label, companies: names },
  };
}

/** What rules I2 and I3 read of an effect: the instance and its restriction, the path after, the bindings written or edited. */
export type RuleEffect = Pick<Plan, 'interfaceId' | 'environment' | 'restriction' | 'after' | 'written'> & {
  instance: { id: string; company_ids: string[] } | null;
  updated: Array<{ before: BindingRow }>;
};
/**
 * Rules I2 and I3 on the state after the command, from one `RuleWorld` (the rule `assertBindingInRule`
 * applies, for any number of bindings): the restriction lies within the INT's companies; each binding
 * whose deployments the command names, or that a new restriction would leave without a served company,
 * keeps I3. A binding already out of rule before stays as it is. `loaded`: a world already read for
 * several INTs, when one command checks the instances of each.
 */
export async function ruleBlockers(mg: EntityManager, tenantId: string, plan: RuleEffect, legs: EffectiveLeg[], loaded?: RuleWorld): Promise<InterfaceChangeBlocker[]> {
  const stored = plan.instance?.company_ids ?? [];
  const restricted = plan.instance !== null && stable(plan.restriction) !== stable(stored);
  if (!plan.written.size && !restricted) return [];
  const world = loaded ?? await readRuleWorld(mg, tenantId, [plan.interfaceId]);
  const intf = world.interfaces.get(plan.interfaceId);
  if (!intf) throw interfaceNotFound();
  const scope = new Set(worldInterfaceCompanies(world, intf));
  if (plan.restriction.some((id) => !scope.has(id))) {
    // No company named: nothing revealed of a company the author may not read.
    return [{ code: 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE', message: 'The companies of this flow must be among the companies of its interface.', params: {} }];
  }
  const key = plan.instance?.id ?? NEW;
  const byLeg = new Map(legs.map((leg) => [leg.id, leg]));
  const breaks = (step: Step, restriction: string[]) => {
    const leg = byLeg.get(step.interface_leg_id);
    if (!leg) return [];
    world.interfaceInstances.set(key, { id: key, interface_id: plan.interfaceId, environment: plan.environment, restriction });
    return bindingBreaks(world, {
      id: step.key, interface_id: plan.interfaceId, interface_instance_id: key, interface_leg_id: leg.id, leg_type: leg.leg_type,
      order_index: leg.order_index, environment: plan.environment, from_role: leg.from_role, to_role: leg.to_role,
      source_instance_id: step.source_instance_id, target_instance_id: step.target_instance_id,
    });
  };
  const checked = restricted ? plan.after.filter((step) => breaks(step, stored).length === 0) : plan.after.filter((step) => plan.written.has(step.key));
  // A side the command leaves on its stored deployment is not its doing.
  const held = new Map(plan.updated.map(({ before }) => [before.id, before]));
  const moved = (step: Step, broken: SideBreak) => restricted || held.get(step.key)?.[`${broken.side}_instance_id`] !== broken.deployment_id;
  return checked.flatMap((step) => breaks(step, plan.restriction).filter((broken) => moved(step, broken)).slice(0, 1)
    .map((broken) => outOfRule(world, broken, step.key)));
}

/** A new binding on a shared configuration: its leg uses the configuration's definition, and the configuration fits it. */
function sharedBlockers(plan: Plan, state: State): InterfaceChangeBlocker[] {
  const deployment = (id: string): PathDeployment => state.deployments.get(id) ?? { id, application_id: null, environment: null };
  return plan.created.flatMap((step) => {
    const config = state.configurations.get(step.values.shared_config_id as string);
    const leg = state.legs.find((row) => row.id === step.interface_leg_id);
    // A leg foreign to the INT is refused by the path rule.
    if (!config || !leg) return [];
    if (!leg.shared_leg_id) {
      return [{ code: 'INTERFACE_SHARING_LEG_PRIVATE', message: 'This step must use the shared leg of this configuration first.', params: { binding: step.key } }];
    }
    const configuration = { ...config, source: deployment(config.source_instance_id), target: deployment(config.target_instance_id), connection_ids: [] };
    return checkCellConfiguration({ definition: sharingDefinitionOf(leg), configuration, cell: null }).refusals
      .map((refusal) => sharingBlocker({ ...refusal, binding_id: step.key }));
  });
}

type Run = { tenantId: string; command: InterfaceInstanceCommand; plan: Plan; preview: InterfaceInstanceChangePreview;
  parents: Awaited<ReturnType<typeof lockInterfaceInstances>> };

@Injectable()
export class InterfaceInstanceCommandsService {
  constructor(private readonly itOpsSettings: ItOpsSettingsService) {}

  editor(id: string, actor: InterfaceImpactAccess, mg: EntityManager) {
    return readInstanceEditor(mg, actor, id, this.itOpsSettings);
  }

  /** The effect of `command` on the state under its locks, without any write. */
  async preview(command: unknown, actor: InterfaceImpactAccess, opts: InterfaceInstanceCommandOptions): Promise<InterfaceInstanceChangePreview> {
    return (await this.run(command, actor, opts)).preview;
  }

  /**
   * Runs `command` in the caller's transaction and returns the instance as `readInterfacePaths` reads
   * it (null once removed). A blocker: 400 with its code and every blocker. A confirmation due without
   * a fingerprint: 409 `INTERFACE_CHANGE_CONFIRMATION_REQUIRED`; a fingerprint of another state: 409
   * `INTERFACE_CHANGE_PREVIEW_CHANGED`; both carry the new preview and write nothing.
   */
  async apply(command: unknown, actor: InterfaceImpactAccess, opts: InterfaceInstanceApplyOptions): Promise<InterfacePath | null> {
    const mg = opts.manager;
    const { tenantId, plan, preview, parents } = await this.run(command, actor, opts);
    if (opts.treatments && opts.fingerprint && opts.fingerprint !== preview.fingerprint) throw treatmentChanged();
    if (preview.blockers.length) throw new BadRequestException({ ...preview.blockers[0], blockers: preview.blockers });
    if (opts.fingerprint ? opts.fingerprint !== preview.fingerprint : preview.requires_confirmation) {
      throw new ConflictException(opts.fingerprint
        ? { code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The flow changed since the preview. Check it again.', preview }
        : { code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This change needs a confirmation on its preview.', preview });
    }
    const audit = { ...opts.audit, sourceRef: opts.audit?.sourceRef ?? randomUUID() };
    if (plan.reuse) await writeSharingPlan(mg, tenantId, plan.reuse.plan, new Map(), actor.userId, audit);
    const instanceId = await this.write(mg, tenantId, plan, actor.userId, audit);
    await parents.cleanup(actor.userId, preview.command.operation, audit);
    if (!instanceId) return null;
    return (await readInterfacePaths(mg, tenantId, [plan.interfaceId])).find((path) => path.id === instanceId) ?? null;
  }

  private async run(raw: unknown, actor: InterfaceImpactAccess, opts: InterfaceInstanceCommandOptions): Promise<Run> {
    const { manager: mg, treatments = false } = opts;
    const asked = opts.occurrences ?? (treatments ? { sources: [] } : undefined);
    const localStatuses = treatments || (opts.localStatuses ?? !!asked);
    if (treatments) await treatmentAccess(mg, actor, true);
    else await assertInterfaceWriter(mg, actor);
    const command = normalizeInterfaceInstanceCommand(raw, localStatuses, treatments);
    const { tenantId } = actor;
    const inputs: Array<Partial<InterfaceBindingInput>> = 'bindings' in command
      ? command.bindings : command.operation === 'create_binding' || command.operation === 'update_binding' ? [command] : [];
    const deploymentIds = inputs.flatMap((input) => [input.source_instance_id, input.target_instance_id, input.job_runner_instance_id]).filter((id): id is string => !!id);
    const toolIds = [...new Set(inputs.map((input) => input.integration_tool_application_id).filter((id): id is string => !!id))];
    const configIds = [...new Set(inputs.map((input) => input.shared_config_id).filter((id): id is string => !!id))].sort();

    let interfaceId = command.operation === 'create_instance' ? command.interface_id : null;
    if (!interfaceId) {
      const binding = 'interface_binding_id' in command;
      const [row] = await mg.query(
        `SELECT interface_id FROM ${binding ? 'interface_bindings' : 'interface_instances'} WHERE tenant_id = $1 AND id = $2`,
        [tenantId, binding ? command.interface_binding_id : (command as { interface_instance_id: string }).interface_instance_id],
      );
      if (!row) throw binding ? bindingNotFound() : instanceNotFound();
      interfaceId = row.interface_id as string;
    }
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, mg);
    const requested = treatments ? inputs.flatMap((r, index) =>
      r.source_binding_id || r.shared_config_id ? [{ ...r, index }] : []) : [];
    const replacing = requested.length && command.operation === 'update_binding' ? command.interface_binding_id : null;
    const sourceIds = requested.flatMap(r => r.source_binding_id ?? []);
    const deleting = treatments && (command.operation === 'delete_instance' || command.operation === 'delete_binding');
    const deletionScope = deleting ? await mg.query<Array<{ shared_config_id: string }>>(
      `SELECT DISTINCT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id IS NOT NULL
       AND ${command.operation === 'delete_instance' ? 'interface_instance_id' : 'id'} = $2`,
      [tenantId, command.operation === 'delete_instance' ? command.interface_instance_id : command.interface_binding_id]) : [];
    configIds.push(...deletionScope.map(row => row.shared_config_id));
    const origins = sourceIds.length || replacing ? await mg.query<Array<{
      id: string; interface_id: string; shared_config_id: string | null; source_instance_id: string; target_instance_id: string; job_runner_instance_id: string | null;
    }>>(
      `SELECT id, interface_id, shared_config_id, source_instance_id, target_instance_id, job_runner_instance_id
         FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, [...sourceIds, ...(replacing ? [replacing] : [])]]) : [];
    const previousConfig = origins.find(row => row.id === replacing)?.shared_config_id;
    if (previousConfig && !configIds.includes(previousConfig)) configIds.push(previousConfig);
    // A shared configuration named: its deployments, and the INTs that use it, are locked with this one (`lockInterfaceSharing`).
    const [shared] = configIds.length ? await mg.query(
      `SELECT ARRAY(SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = ANY($2::uuid[]))::text[] AS interface_ids,
              ARRAY(SELECT unnest(array_remove(ARRAY[source_instance_id, target_instance_id, job_runner_instance_id], NULL)) FROM interface_shared_configs
                     WHERE tenant_id = $1 AND id = ANY($2::uuid[]))::text[] AS deployment_ids`, [tenantId, configIds],
    ) : [{ interface_ids: [], deployment_ids: [] }];
    const interfaceIds = [...new Set([interfaceId, ...origins.map(o => o.interface_id), ...shared.interface_ids as string[]])].sort();
    const originDeployments = origins.flatMap(o => [o.source_instance_id, o.target_instance_id, o.job_runner_instance_id]);
    const named = [...deploymentIds, ...originDeployments.filter((id): id is string => !!id), ...shared.deployment_ids as string[]];
    if (!await lockInterfaceWriteScope(mg, tenantId, interfaceIds, { deploymentIds: named, applicationIds: toolIds })) throw interfaceNotFound();
    const parents = await lockInterfaceInstances(mg, tenantId, interfaceIds, {
      occurrences: true, sharing: configIds.length ? { sharedLegIds: [], sharedConfigIds: configIds } : undefined,
    });
    // A command names its instance, legs and bindings by id. On an interface with local routes, usages or
    // choices it keeps them, as the editor does; on any other one its preview stays what it always was.
    const occurrences = asked ?? (await hasLocalStructure(mg, tenantId, [interfaceId]) ? { sources: [] } as OccurrenceOptions : undefined);
    const configurations = parents.sharing?.configurations ?? [];
    if (configurations.some((row) => !named.includes(row.source_instance_id) || !named.includes(row.target_instance_id))) {
      throw new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
    }
    const state = await readState(mg, tenantId, interfaceId, named);
    state.configurations = new Map(configurations.map((row) => [row.id, row]));
    const network = await treatmentAccess(mg, actor, true);
    const previous = replacing ? state.bindings.find(row => row.id === replacing) : undefined;
    if (replacing && (!previous || previous.shared_config_id !== previousConfig)) throw treatmentChanged();
    const targetInstance = previous?.interface_instance_id ?? (command.operation === 'create_binding' || command.operation === 'create_bindings' ? command.interface_instance_id : undefined);
    const reuse = requested.length ? await planReuse(mg, actor, network, interfaceIds, targetInstance, requested.map(input => {
      const leg = state.legs.find(l => l.id === (previous?.interface_leg_id ?? input.interface_leg_id));
      if (!leg) throw incompatibleTreatment();
      return { ...input, key: replacing ?? `${NEW}:${input.index}`, leg, previous };
    })) : undefined;
    const plan = planCommand(command, interfaceId, state, settings, localStatuses, reuse);
    plan.reuse = reuse;
    // A server set, replaced or cleared needs the right to read the infrastructure, checked before the server is looked up.
    const servers = inputs.map(r => r.job_runner_asset_id);
    requireNetworkAccess(network, servers.some(id => !!id) || plan.removed.some(r => !!r.job_runner_asset_id)
      || plan.updated.some(r => (r.before.job_runner_asset_id ?? null) !== (r.after.job_runner_asset_id ?? null)));
    if (treatments) {
      if (inputs.some(r => r.job_runner_instance_id && !state.deployments.has(r.job_runner_instance_id))) throw invalid('job_runner_instance_id');
      await assertJobRunner(mg, tenantId, servers, [...plan.created.map(r => r.values), ...plan.updated.map(r => r.after)]);
      if (plan.removed.some(b => b.shared_config_id && !state.configurations.has(b.shared_config_id))) throw treatmentChanged();
    }

    if (toolIds.length) {
      const found: unknown[] = await mg.query('SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, toolIds]);
      if (found.length !== toolIds.length) throw interfaceBadRequest('INTERFACE_INTEGRATION_TOOL_NOT_FOUND', 'Integration tool application not found');
    }
    // An end the command sets must exist; a stored end whose deployment is gone is unknown (application and environment).
    const storedEnds = new Map(state.bindings.map((row) => [row.id, [row.source_instance_id, row.target_instance_id]]));
    const deployment = (id: string, key: string, end: 0 | 1) => state.deployments.get(id) ?? (storedEnds.get(key)?.[end] !== id ? (() => {
      throw interfaceBadRequest('INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND', 'A deployment of this binding was not found.', { binding: key });
    })() : { id, application_id: null, environment: null });
    const pathOf = (step: Step): PathBinding => ({
      id: step.key, interface_leg_id: step.interface_leg_id,
      source: deployment(step.source_instance_id, step.key, 0), target: deployment(step.target_instance_id, step.key, 1),
    });
    const route = { intf: state.intf, legs: state.legs };
    const before = { ...route, environment: plan.instance?.environment ?? plan.environment, bindings: plan.before.map(pathOf) };
    const after = { ...route, environment: plan.environment, bindings: plan.after.map(pathOf) };
    if (occurrences) {
      if (occurrences.scope && (!treatments || !['create_instance', 'update_instance'].includes(command.operation))) {
        throw invalid('scope');
      }
      // Replacing an existing owner keeps the occurrence and all its delivery choices.
      if (replacing && occurrences.sources.length) throw invalid('sources');
      if (occurrences.sources.length && ['delete_instance', 'delete_binding', 'reclassify_instance'].includes(command.operation)) {
        throw invalid('sources');
      }
      plan.occurrences = await planOccurrences(mg, tenantId, plan.instance?.id, before, after, occurrences);
      const changed = new Set(plan.occurrences.changes.map((row) => row.output_binding_id));
      for (const edit of plan.updated) changed.delete(edit.before.id);
      // A choice belongs to the delivery. Touch and audit it even when its deployments stay put.
      for (const row of state.bindings) {
        if (changed.has(row.id)) plan.updated.push({ before: row, after: row });
      }
    }
    // Only what the command adds is refused: a binding stored before the path rules stays as it is, and a deletion
    // writes no deployment. What it leaves apart shows on the drawing.
    const held = new Set(checkInterfacePath({ ...before, occurrences: plan.occurrences?.before }).refusals.map(refusalKeys(before)));
    const checked = checkInterfacePath({ ...after, occurrences: plan.occurrences?.after });
    const afterKey = refusalKeys(after);
    const blockers: InterfaceChangeBlocker[] = checked.refusals.filter((refusal) => command.operation !== 'delete_binding' && !held.has(afterKey(refusal))).map((refusal) => ({
      code: refusal.code, message: PATH_MESSAGES[refusal.code],
      params: { binding: refusal.binding_id, ...(refusal.side ? { side: refusal.side } : {}), ...(refusal.with_binding_id ? { with_binding: refusal.with_binding_id } : {}) },
    }));
    if (occurrences && !asked) {
      // Only the editor runs a leg again in an instance: it says which usage each output takes.
      for (const step of plan.created) {
        if (!plan.after.some((other) => other.key !== step.key && other.interface_leg_id === step.interface_leg_id)) continue;
        blockers.push({ code: 'INTERFACE_PATH_DUPLICATE_CELL', message: PATH_MESSAGES.INTERFACE_PATH_DUPLICATE_CELL, params: { binding: step.key } });
      }
    }
    // A binding created on a shared configuration is checked against it (`sharedBlockers`); a private one written, against the definition.
    const writtenPrivate = after.bindings.filter((binding) => plan.written.has(binding.id)
      && (treatments || !plan.created.some((step) => step.key === binding.id && step.values.shared_config_id)));
    for (const change of plan.updated) {
      if (runnerWouldLoseEndpoint(change.before, change.after) && change.before.job_runner_instance_id === change.after.job_runner_instance_id) blockers.push({ ...runnerBlocker, params: { binding: change.before.id } });
    }
    blockers.push(...(treatments ? [] : sharedBlockers(plan, state)), ...definitionCellBlockers(state.intf, state.legs, writtenPrivate),
      ...await ruleBlockers(mg, tenantId, plan, state.legs));

    const gaps = environmentGaps(before, after);
    // A new attachment: the mapping rules it makes applicable or not, and the instances already there (kept apart, no merge).
    // Check the whole final instance, including unchanged usages and inherited values.
    const peersExist = [...state.instances.values()].some((p) => p.id !== plan.instance?.id && p.environment === plan.environment);
    const cells = plan.after.map((step) => [step.interface_leg_id, step.source_instance_id, step.target_instance_id].join('/'));
    const snapshot = (peersExist || new Set(cells).size < cells.length) && !plan.removesInstance && !opts.duplicateBatch
      ? await readDuplicateState(mg, tenantId, [interfaceId], configIds) : null;
    if (snapshot && !blockers.length) {
      const id = plan.instance?.id ?? NEW;
      const edits = new Map(plan.updated.filter(change => !change.before.shared_config_id).map(({ after }) => [after.id, after]));
      const finalLinks = new Map(snapshot.links.map(link => [link.id, link]));
      if (reuse) {
        for (const { after } of reuse.plan.bindings) edits.set(after.id, after);
        for (const link of reuse.plan.links.removed) finalLinks.delete(link.id);
        for (const { after } of reuse.plan.links.moved) finalLinks.set(after.id, after);
      }
      const removed = new Set(plan.removed.map((row) => row.id));
      const byId = new Map(state.bindings.map((row) => [row.id, row]));
      const final = {
        ...snapshot,
        parents: [...snapshot.parents.filter((p) => p.id !== id),
          { id, interface_id: interfaceId, environment: plan.environment, company_ids: plan.restriction,
            excluded_leg_ids: plan.occurrences?.after.excluded_leg_ids ?? [] }],
        usages: [
          ...snapshot.usages.filter((b) => !removed.has(b.id)).map((b) =>
            edits.get(b.id) ?? b),
          ...plan.created.map(({ key, values, ...step }) => ({ ...step, ...values,
            ...(reuse?.selected.get(key) ?? state.configurations.get(String(values.shared_config_id))), id: key, interface_instance_id: id })),
        ],
        links: [...finalLinks.values()],
        choices: plan.occurrences ? [...snapshot.choices.filter((c) => byId.get(c.output_binding_id)?.interface_instance_id !== id),
          ...plan.occurrences.after.choices] : snapshot.choices,
      };
      const collision = duplicateAfter(snapshot, final);
      if (repeatsTransfer(snapshot, final, id)) blockers.push({ ...duplicateTransfer, params: {} });
      else if (collision) blockers.push(duplicateOf(collision));
    }
    const moved = plan.instance !== null && plan.environment !== plan.instance.environment;
    const messages = moved ? await readMessageLinks(mg, tenantId, [interfaceId]) : [];
    const carried = instanceMessages(messages, plan.instance?.id ?? '', messages.map(l => l.output_leg_id)
      .filter(id => !plan.occurrences?.after.excluded_leg_ids.includes(id)));
    const rules = moved ? (await readMappingRuleScopes(mg, tenantId, [interfaceId])).filter(r => carried.has(r.mapping_set_id)) : [];
    const peers = moved ? [...state.instances.values()].filter((row) => row.id !== plan.instance!.id && row.environment === plan.environment) : [];
    const label = (name: string | null) => name?.trim().toLowerCase() ?? '';
    const twins = peers.filter((row) => label(row.name) === label(plan.name)).map((row) => row.id);
    const removedIds = plan.removed.map((row) => row.id);
    const links: Array<{ id: string }> = removedIds.length ? await mg.query(
      'SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = ANY($2::uuid[]) ORDER BY id', [tenantId, removedIds],
    ) : [];
    const removedOwners = deleting ? await readTreatments(mg, tenantId, { bindings: removedIds, configs: configIds }, true) : [];
    requireNetworkAccess(network, links.length > 0);
    const scope = treatments ? await treatmentScope(mg, tenantId, interfaceIds) : undefined;
    const fingerprint = interfaceChangeFingerprint({
      tenant_id: tenantId, user_id: actor.userId, operation: stable({
        command, localStatuses, lifecycle: plan.lifecycle, snapshot, scope, removedOwners, reuses: reuse?.effects,
        ...(occurrences ? { occurrences: plan.occurrences, instance: plan.instance, before, after } : {}),
        initial: plan.created.map((step) => step.values.status),
        held: state.bindings.filter((b) => b.interface_instance_id === plan.instance?.id).map((b) => [b.id, b.status]),
      }),
      usages: [...(plan.instance ? [plan.instance] : []), ...plan.before.map((step) => state.bindings.find((row) => row.id === step.key)!), ...peers, ...rules]
        .map((row) => ({ id: row.id, updated_at: row.updated_at })),
      deployments: [...before.bindings, ...after.bindings].flatMap((binding) => [binding.source, binding.target]),
      company_ids: plan.restriction,
      link_ids: links.map((link) => link.id),
      shared: [...state.configurations.values()].map((row) => ({ id: row.id, updated_at: row.updated_at })),
    });
    // The stored outputs whose choice of upstream the command writes (a new one is among `creates`).
    const rewritten = state.bindings.filter((row) => plan.occurrences?.changes.some((change) => change.output_binding_id === row.id));
    const preview: InterfaceInstanceChangePreview = {
      command,
      ...(reuse ? { reuses: reuse.effects, updates: [
        ...reuse.plan.bindings.map(({ after }) => ({ table: 'interface_bindings' as const, id: after.id })),
        ...reuse.plan.links.moved.map(({ after }) => ({ table: 'interface_connection_links' as const, id: after.id })),
        ...plan.updated.map(({ after }) => ({ table: 'interface_bindings' as const, id: after.id })),
      ] } : rewritten.length ? { updates: rewritten.map(({ id }) => ({ table: 'interface_bindings' as const, id })) } : {}),
      ...(deleting ? { removed_treatments: removedOwners.map(owner => network ? owner : withheldTreatment(owner)) } : {}),
      ...(plan.occurrences?.scope.length && { scope: plan.occurrences.scope }),
      ...(checked.paths ? { branches: checked.paths.branches } : {}),
      creates: [
        ...(reuse?.plan.configs.map(row => ({ table: 'interface_shared_configs' as const, id: reuse.plan.keys.get(row.id)! })) ?? []),
        ...(plan.instance ? [] : [{ table: 'interface_instances' as const, id: NEW }]),
        ...plan.created.map((step) => ({ table: 'interface_bindings' as const, id: step.key })),
      ],
      removes: [
        ...removedIds.map((id) => ({ table: 'interface_bindings' as const, id })),
        ...[...links, ...(reuse?.plan.links.removed ?? [])].map((link) => ({ table: 'interface_connection_links' as const, id: link.id })),
        ...(plan.removesInstance ? [{ table: 'interface_instances' as const, id: plan.instance!.id }] : []),
      ],
      usages: checked.bindings,
      signals: plan.removesInstance ? [] : [...checked.signals, ...(twins.length
        ? [{ code: 'INTERFACE_INSTANCE_LABEL_AMBIGUOUS' as const, interface_instance_ids: [plan.instance!.id, ...twins].sort() }] : [])],
      gaps: {
        created: gaps.gaps.filter((gap) => gap.change === 'created'),
        changed: gaps.gaps.filter((gap) => gap.change === 'changed'),
        removed: gaps.gaps.filter((gap) => gap.change === 'removed'),
      },
      blockers,
      ...(command.operation === 'reclassify_instance' ? { mapping_rules: mappingScopeChange(rules,
        { interface_id: interfaceId, leg_ids: plan.before.map((step) => step.interface_leg_id) }, plan.instance!.environment, plan.environment) } : {}),
      // Removing the flow is the intent of `delete_instance`; with a last binding it is an extra effect. A new attachment always needs one.
      requires_confirmation: !!plan.occurrences?.scope.length || !!reuse || gaps.requires_confirmation || moved || (plan.removesInstance && command.operation === 'delete_binding'),
      fingerprint,
    };
    return { tenantId, command, plan, preview, parents };
  }

  /** The writes of a checked plan and their history, one entry per object; returns the instance kept. */
  private async write(mg: EntityManager, tenantId: string, plan: Plan, userId: string, audit: AuditSourceOptions): Promise<string | null> {
    const entries: AuditEntry[] = [];
    // Assign ids before the batch. Neither RETURNING order nor the leg identifies a draft row.
    const ids = new Map(plan.created.map((step) => [step.key, randomUUID()]));
    const resolve = (key: string) => ids.get(key) ?? key;
    const sourcesByOutput = (side: 'before' | 'after') =>
      groupBy(plan.occurrences?.[side].choices ?? [], (row) => resolve(row.output_binding_id));
    const selected = { before: sourcesByOutput('before'), after: sourcesByOutput('after') };
    const withSources = (binding: BindingRow, side: 'before' | 'after') => {
      const sources = selected[side].get(binding.id)
        ?.map((row) => ({ leg: row.upstream_leg_id, binding: row.upstream_binding_id && resolve(row.upstream_binding_id) }));
      return sources?.length ? { ...binding, upstream_sources: sources } : binding;
    };
    const parent = { table: 'interfaces' as const, id: plan.interfaceId };
    const log = (table: string, recordId: string, action: string, before: unknown, after: unknown, owner?: typeof parent) => {
      entries.push({ table, recordId, action, before, after, userId, ...audit, ...(owner ? { parent: owner } : {}) });
    };
    const restrict = async (instanceId: string) => {
      if (plan.instance) await mg.query('DELETE FROM interface_instance_companies WHERE tenant_id = $1 AND interface_instance_id = $2', [tenantId, instanceId]);
      if (plan.restriction.length) {
        await mg.query(
          `INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id)
           SELECT $1, $2, unnest($3::uuid[])`, [tenantId, instanceId, plan.restriction],
        );
      }
    };
    let instanceId = plan.instance?.id ?? null;
    const occurrences = plan.occurrences;
    const scoped = (side: 'before' | 'after') => occurrences && (occurrences.scope.length || occurrences[side].excluded_leg_ids.length)
      ? { excluded_leg_ids: occurrences[side].excluded_leg_ids } : {};
    const restricted = stable(plan.restriction) !== stable(plan.instance?.company_ids ?? []);
    if (!plan.instance) {
      const [row] = await mg.query(
        `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`, [tenantId, plan.interfaceId, plan.environment, plan.name, plan.lifecycle],
      );
      instanceId = row.id as string;
      await restrict(row.id);
      log('interface_instances', row.id, 'create', null, { ...row, company_ids: plan.restriction, ...scoped('after') }, parent);
    } else if (!plan.removesInstance && (occurrences?.scope.length || restricted || plan.name !== plan.instance.name
        || plan.environment !== plan.instance.environment)) {
      const [row] = await mg.query(
        `WITH changed AS (UPDATE interface_instances SET name = $3, environment = $4, updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM changed`, [tenantId, plan.instance.id, plan.name, plan.environment],
      );
      if (restricted) await restrict(row.id);
      log('interface_instances', row.id, 'update', { ...plan.instance, ...scoped('before') }, { ...row, company_ids: plan.restriction, ...scoped('after') }, parent);
      if (plan.reattached.length) {
        // The key `fk_interface_bindings_parent` (ON UPDATE CASCADE) carried the attachment to every binding, shared ones too; it writes no history.
        const rows: BindingRow[] = await mg.query(
          `WITH changed AS (UPDATE interface_bindings SET updated_at = now() WHERE tenant_id = $1 AND interface_instance_id = $2 RETURNING *)
           SELECT * FROM changed ORDER BY id`, [tenantId, row.id],
        );
        if (rows.length !== plan.reattached.length) throw new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
        const before = new Map(plan.reattached.map((binding) => [binding.id, binding]));
        for (const binding of rows) log('interface_bindings', binding.id, 'update', before.get(binding.id), binding);
      }
    }
    const record = `source_instance_id uuid, target_instance_id uuid,
      ${VALUES.map((field) => `${field} ${field.endsWith('_id') ? 'uuid' : 'text'}`).join(', ')}`;
    if (plan.created.length) {
      const rows: BindingRow[] = await mg.query(
        `INSERT INTO interface_bindings (id, tenant_id, interface_id, interface_instance_id, environment,
                                         interface_leg_id, source_instance_id, target_instance_id, shared_config_id, shared_leg_id, ${VALUES.join(', ')})
         SELECT x.id, $1, $2, $3, $4, x.interface_leg_id, x.source_instance_id, x.target_instance_id, x.shared_config_id, x.shared_leg_id,
                ${VALUES.map((field) => `x.${field}`).join(', ')}
           FROM jsonb_to_recordset($5::jsonb) AS x(id uuid, interface_leg_id uuid, shared_config_id uuid, shared_leg_id uuid, ${record})
         RETURNING *`,
        [tenantId, plan.interfaceId, instanceId, plan.environment, JSON.stringify(plan.created.map(({ key, values, ...ends }) => ({ id: resolve(key), ...ends, ...values })))],
      );
      const shown = new Map([...(plan.reuse?.selected ?? [])].map(([key, config]) => [resolve(key), ownerValues(config)]));
      for (const row of rows) log('interface_bindings', row.id, 'create', null, withSources({ ...row, ...shown.get(row.id) }, 'after'));
    }
    if (plan.updated.length) {
      const rows: BindingRow[] = await mg.query(
        `WITH changed AS (UPDATE interface_bindings b SET source_instance_id = x.source_instance_id, target_instance_id = x.target_instance_id,
                ${VALUES.map((field) => `${field} = x.${field}`).join(', ')}, updated_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, ${record})
          WHERE b.tenant_id = $1 AND b.id = x.id RETURNING b.*) SELECT * FROM changed ORDER BY id`,
        [tenantId, JSON.stringify(plan.updated.map(({ after }) => Object.fromEntries(['id', ...ENDS, ...VALUES].map((field) => [field, after[field]]))))],
      );
      if (rows.length !== plan.updated.length) throw new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
      const before = new Map(plan.updated.map((change) => [change.before.id, change.before]));
      for (const row of rows) log('interface_bindings', row.id, 'update',
        withSources(before.get(row.id)!, 'before'), withSources(row, 'after'));
    }
    if (occurrences?.scope.length) {
      const restore = occurrences.scope.filter(x => !x.excluded).map(x => x.leg_id);
      const exclude = occurrences.scope.filter(x => x.excluded).map(x => x.leg_id);
      if (restore.length) await mg.query(`DELETE FROM interface_instance_exclusions
        WHERE tenant_id = $1 AND interface_id = $2 AND interface_instance_id = $3 AND interface_leg_id = ANY($4::uuid[])`,
      [tenantId, plan.interfaceId, instanceId, restore]);
      if (exclude.length) await mg.query(`INSERT INTO interface_instance_exclusions
        (tenant_id, interface_id, interface_instance_id, interface_leg_id) SELECT $1, $2, $3, unnest($4::uuid[])`,
      [tenantId, plan.interfaceId, instanceId, exclude]);
    }
    if (plan.occurrences?.changes.length) {
      await writeBindingSources(mg, tenantId, plan.interfaceId, instanceId!, plan.occurrences.changes,
        new Map(plan.after.map((step) => [step.key, step.interface_leg_id])), resolve);
    }
    if (plan.removed.length) {
      // Their private network links go with them (cascade), recorded here; no connection is deleted, one left without links is `manual` again.
      const ids = plan.removed.map((row) => row.id);
      const lost: Array<{ id: string; connection_id: string }> = await mg.query(
        'SELECT * FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = ANY($2::uuid[]) ORDER BY id', [tenantId, ids]);
      await mg.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids]);
      await dropUnboundMessageLists(mg, tenantId, [plan.interfaceId]);
      for (const link of lost) log('interface_connection_links', link.id, 'delete', link, null, parent);
      for (const row of plan.removed) log('interface_bindings', row.id, 'delete', withSources(row, 'before'), null);
      for (const row of await followConnectionRiskModes(mg, tenantId, [], lost.map((link) => link.connection_id))) log('connections', row.id, 'update', row.before, row.after);
    }
    if (plan.removesInstance && plan.instance) {
      await mg.query('DELETE FROM interface_instances WHERE tenant_id = $1 AND id = $2', [tenantId, plan.instance.id]);
      log('interface_instances', plan.instance.id, 'delete', { ...plan.instance, ...scoped('before') }, null, parent);
      instanceId = null;
    }
    await writeAuditLogs(mg, entries);
    return instanceId;
  }
}
