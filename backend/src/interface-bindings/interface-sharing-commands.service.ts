import { runnerBlocker, runnerWouldLoseEndpoint, treatmentFields, treatmentOutput } from '../interfaces/interface-treatment';
import { duplicateAfter, duplicatePath, readDuplicateState } from './interface-duplicates';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditParent } from '../audit/audit-parent-rules';
import { moduleRightRequired } from '../auth/module-right-required';
import { hasLevel } from '../common/relations/relations-access';
import { UUID_RE } from '../common/relations/relation-target';
import { type AuditEntry, type AuditSourceOptions, writeAuditLogs } from '../audit/audit.service';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import { resolveOfferedCatalogCode } from '../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService, type ItOpsSettings } from '../it-ops-settings/it-ops-settings.service';
import { interfaceBadRequest, lockInterfaceApplications, lockInterfaceWriteScope } from '../interfaces/interface-companies';
import { lockInterfaceInstances, lockInterfaceSharing, type InterfaceSharingIds } from '../interfaces/interface-instance-write';
import { readEffectiveLegs, type EffectiveLeg } from '../interfaces/interface-usage-read';
import type { InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { readRuleWorld } from './binding-rule';
import { followConnectionRiskModes } from './connection-link-effects';
import { legacySharedStatus, normalizeBindingStatus, normalizeBindingText } from './interface-bindings.service';
import { interfaceInstanceRestrictionSql } from './interface-instance-companies';
import {
  assertInterfaceWriter, bindingNotFound, bindingValues, instanceNotFound, interfaceNotFound, invalid,
  normalizeObject, notFound, ruleBlockers, stable, type BindingRow, type InterfaceChangeBlocker, type Shape,
} from './interface-instance-commands.service';
import {
  PATH_MESSAGES, checkInterfacePath, refusalKeys, environmentGaps, interfaceChangeFingerprint,
  type EnvironmentGap, type PathBinding, type PathDeployment, type PathInterface, type PathState,
} from './interface-path-rule';
import {
  CONFIGURATION_VALUES, LEG_PROPERTIES, checkCellConfiguration, checkLegDefinition, sharingBlocker, sharingDefinitionOf,
  type ConfigurationValue, type LegProperty, type SharingConfiguration, type SharingDefinition,
} from './interface-sharing-rule';

/**
 * The commands of sharing between interfaces: a shared leg definition (a "half interface") and its
 * shared configurations are created, a local leg or a cell is attached to them, a configuration or a
 * leg is made independent again, an unused shared resource is deleted. Same order and protocol as
 * `InterfaceInstanceCommandsService`: the author's rights, the locks (tenant, applications,
 * deployments, the INTs that start or use the resources, their instances, the shared resources, the
 * bindings, connections and links), the state read again, the effect and its fingerprint; `apply`
 * then asks for the confirmation, writes and keeps one history entry per object under one
 * `sourceRef`. A command started from an INT never changes a stored definition or configuration:
 * it creates, attaches, detaches or deletes; `update_shared_leg` and `update_shared_config` change one
 * for every INT that uses it; `create_shared_link` and `delete_shared_link` change the network links of a
 * configuration for every binding that uses it. No connection is created or deleted; a connection's risk
 * mode follows its first and last link as on the link routes. The history of a leg or a binding
 * carries the values the screens show (a shared one's are its definition's or configuration's).
 */

type Values = Partial<Record<ConfigurationValue, string | null>>;
export type InterfaceSharingCommand =
  | { operation: 'create_shared_leg'; name: string; leg_type: 'extract' | 'load'; business_application_id: string;
      middleware_application_id: string; trigger_type: string; integration_pattern: string; data_format: string; job_name?: string | null }
  | ({ operation: 'create_shared_config'; shared_leg_id: string; source_instance_id: string; target_instance_id: string } & Values)
  | { operation: 'promote_leg'; interface_leg_id: string; name?: string | null; binding_ids?: string[] }
  | { operation: 'attach_leg'; interface_leg_id: string; shared_leg_id: string }
  | { operation: 'attach_binding'; shared_config_id: string; interface_binding_id?: string; interface_instance_id?: string; interface_leg_id?: string }
  | { operation: 'promote_binding'; interface_binding_id: string }
  | { operation: 'detach_binding'; interface_binding_id: string }
  | { operation: 'detach_leg'; interface_leg_id: string }
  | { operation: 'delete_shared_config'; shared_config_id: string }
  | { operation: 'delete_shared_leg'; shared_leg_id: string }
  /** Changes a definition for every leg that uses it: its name and the four properties, never its type or applications. */
  | ({ operation: 'update_shared_leg'; shared_leg_id: string } & Partial<Record<'name' | LegProperty, string | null>>)
  /** Changes a configuration for every binding that uses it: its values, and its deployments (a replacement). */
  | ({ operation: 'update_shared_config'; shared_config_id: string; source_instance_id?: string; target_instance_id?: string } & Values)
  /** A network link of a configuration: it serves every binding that uses the configuration. */
  | { operation: 'create_shared_link'; shared_config_id: string; connection_id: string; notes?: string | null }
  | { operation: 'delete_shared_link'; interface_connection_link_id: string };
type Operation = InterfaceSharingCommand['operation'];

const SHAPES: Record<Operation, Shape> = {
  create_shared_leg: [['name', 'leg_type', 'business_application_id', 'middleware_application_id', 'trigger_type', 'integration_pattern', 'data_format'], ['job_name']],
  create_shared_config: [['shared_leg_id', 'source_instance_id', 'target_instance_id'], CONFIGURATION_VALUES],
  promote_leg: [['interface_leg_id'], ['name', 'binding_ids']],
  attach_leg: [['interface_leg_id', 'shared_leg_id'], []],
  attach_binding: [['shared_config_id'], ['interface_binding_id', 'interface_instance_id', 'interface_leg_id']],
  promote_binding: [['interface_binding_id'], []],
  detach_binding: [['interface_binding_id'], []],
  detach_leg: [['interface_leg_id'], []],
  delete_shared_config: [['shared_config_id'], []],
  delete_shared_leg: [['shared_leg_id'], []],
  update_shared_leg: [['shared_leg_id'], ['name', ...LEG_PROPERTIES]],
  update_shared_config: [['shared_config_id'], [...CONFIGURATION_VALUES, 'source_instance_id', 'target_instance_id']],
  create_shared_link: [['shared_config_id', 'connection_id'], ['notes']],
  delete_shared_link: [['interface_connection_link_id'], []],
};
/** The catalog lists of a definition's properties, as the settings name them. */
const LEG_CATALOGS = {
  trigger_type: ['interfaceTriggerTypes', 'trigger type'],
  integration_pattern: ['interfacePatterns', 'integration pattern'],
  data_format: ['interfaceFormats', 'data format'],
} as const;

/** The command checked field by field: an unknown operation or field, or a malformed value, is refused (400 `INTERFACE_COMMAND_INVALID`). */
export function normalizeInterfaceSharingCommand(raw: unknown): InterfaceSharingCommand {
  const operation = (raw as { operation?: unknown } | null)?.operation;
  if (typeof operation !== 'string' || !Object.hasOwn(SHAPES, operation)) throw invalid('operation');
  const out: Record<string, unknown> = { operation, ...normalizeObject(raw, SHAPES[operation as Operation], '') };
  for (const key of ['connection_id', 'interface_connection_link_id'].filter((field) => field in out)) {
    if (typeof out[key] !== 'string' || !UUID_RE.test(out[key] as string)) throw invalid(key);
    out[key] = (out[key] as string).toLowerCase();
  }
  if (operation === 'create_shared_leg') {
    if (!normalizeBindingText(out.name)) throw invalid('name');
    if (out.leg_type !== 'extract' && out.leg_type !== 'load') throw invalid('leg_type');
  }
  // A change names at least one value; a definition keeps a name.
  if (operation.startsWith('update_') && Object.keys(out).length < 3) throw invalid('command');
  if (operation === 'update_shared_leg' && 'name' in out && !normalizeBindingText(out.name)) throw invalid('name');
  if (operation === 'attach_binding') {
    // A stored cell, or an empty cell named by its instance and its leg.
    const missing = 'interface_binding_id' in out ? ['interface_instance_id', 'interface_leg_id'].find((key) => key in out)
      : ['interface_instance_id', 'interface_leg_id'].find((key) => !(key in out));
    if (missing) throw invalid(missing);
  }
  return out as InterfaceSharingCommand;
}

export type InterfaceSharingItem = {
  table: 'interface_shared_legs' | 'interface_shared_configs' | 'interface_legs' | 'interface_bindings' | 'interface_connection_links';
  id: string;
};
/** The INTs, instances and attachment environments that use the shared resources of the command, before or after it. */
export type InterfaceSharingScope = {
  interface_ids: string[];
  interface_instances: Array<{ id: string; interface_id: string; environment: string }>;
  environments: string[];
  interface_count: number;
  interface_instance_count: number;
  environment_count: number;
};
/** A value a usage sees change: a property of a leg, or a technical value of a cell. */
export type InterfaceSharingDifference = { table: 'interface_legs' | 'interface_bindings'; id: string; field: string; before: string | null; after: string | null };
/** What a replacement drops: filled private values and linked connections (their ids only for an Infrastructure reader). */
export type InterfaceSharingLoss = { interface_binding_id: string; fields: ConfigurationValue[]; connection_ids: string[] | null; connection_count: number };
export type InterfaceSharingChangePreview = {
  command: InterfaceSharingCommand;
  /** New objects, by key: `new` for the definition, configuration or binding; `new:<binding id>` for a promoted configuration, `new:<link id>:<binding id>` for a copied link. */
  creates: InterfaceSharingItem[];
  updates: InterfaceSharingItem[];
  removes: InterfaceSharingItem[];
  scope: InterfaceSharingScope;
  differences: InterfaceSharingDifference[];
  losses: InterfaceSharingLoss[];
  gaps: Array<{ interface_instance_id: string; gaps: EnvironmentGap[] }>;
  /** The network links a replacement of deployments keeps on the configuration: to check, nothing is removed. */
  links_to_check: Array<{ table: 'interface_connection_links'; id: string }>;
  blockers: InterfaceChangeBlocker[];
  requires_confirmation: boolean;
  fingerprint: string;
};
/** The objects written, by their stored ids. */
export type InterfaceSharingResult = Pick<InterfaceSharingChangePreview, 'creates' | 'updates' | 'removes'>;
export type InterfaceSharingCommandOptions = { manager: EntityManager; localStatuses?: boolean; duplicateBatch?: boolean };
export type InterfaceSharingApplyOptions = InterfaceSharingCommandOptions & { fingerprint?: string | null; audit?: AuditSourceOptions };

const legNotFound = () => notFound('INTERFACE_LEG_NOT_FOUND', 'Interface leg not found');
const definitionNotFound = () => notFound('INTERFACE_SHARED_LEG_NOT_FOUND', 'Shared leg not found');
const configurationNotFound = () => notFound('INTERFACE_SHARED_CONFIG_NOT_FOUND', 'Shared configuration not found');
const linkNotFound = () => notFound('INTERFACE_CONNECTION_LINK_NOT_FOUND', 'Link not found');
const retry = () => new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' });
const blocker = (code: string, message: string, params: Record<string, unknown> = {}): InterfaceChangeBlocker => ({ code, message, params });

type DefinitionRow = SharingDefinition & { name: string; updated_at?: Date };
const storedFields = [...CONFIGURATION_VALUES, ...treatmentFields] as const;
type StoredValues = Record<typeof storedFields[number], string | null>;
type ConfigRow = StoredValues & {
  id: string; shared_leg_id: string | null; leg_type: string; source_instance_id: string; target_instance_id: string; updated_at?: Date;
};
type LinkRow = { id: string; connection_id: string; interface_binding_id: string | null; shared_config_id: string | null; notes: string | null };
type InstanceRow = { id: string; interface_id: string; environment: string; company_ids: string[]; updated_at: Date };
type LegValues = Record<LegProperty, string | null> & { id: string; interface_id: string; shared_leg_id: string | null };
type State = {
  interfaces: Map<string, PathInterface & { name: string }>;
  legs: EffectiveLeg[];
  instances: Map<string, InstanceRow>;
  bindings: BindingRow[];
  deployments: Map<string, PathDeployment>;
  definitions: Map<string, DefinitionRow>;
  configurations: Map<string, ConfigRow>;
  links: LinkRow[];
  /** The connections locked: those of the links read, and the ones the command names. */
  connectionIds: string[];
};

/** The effect of a command: what it writes, in the order of the keys (see `write`), and what the preview shows. */
type Plan = {
  definition: DefinitionRow | null;
  configs: ConfigRow[];
  /** A stored definition or configuration changed for all its users: before, after. */
  definitionChange: [DefinitionRow, DefinitionRow] | null;
  configChange: [ConfigRow, ConfigRow] | null;
  /** Legs and bindings with the values the screens show: a shared one's are its definition's or configuration's (stored empty). */
  legs: Array<{ before: EffectiveLeg; after: LegValues }>;
  bindings: Array<{ before: BindingRow | null; after: BindingRow }>;
  links: { removed: LinkRow[]; moved: Array<{ before: LinkRow; after: LinkRow }>; created: LinkRow[] };
  deletedConfigs: ConfigRow[];
  deletedDefinition: DefinitionRow | null;
  /** Preview keys of the new objects, by id. */
  keys: Map<string, string>;
  blockers: InterfaceChangeBlocker[];
  differences: InterfaceSharingDifference[];
  losses: Array<{ interface_binding_id: string; fields: ConfigurationValue[]; connection_ids: string[] }>;
  gaps: Array<{ interface_instance_id: string; gaps: EnvironmentGap[] }>;
  confirm: boolean;
  /** What the scope reads: the shared resources, and the INTs or instances the command takes to them or from them. */
  scope: { definitions: string[]; configurations: string[]; interfaces: string[]; instances: string[] };
};
const emptyPlan = (): Plan => ({
  definition: null, configs: [], definitionChange: null, configChange: null, legs: [], bindings: [], links: { removed: [], moved: [], created: [] }, deletedConfigs: [],
  deletedDefinition: null, keys: new Map(), blockers: [], differences: [], losses: [], gaps: [], confirm: false,
  scope: { definitions: [], configurations: [], interfaces: [], instances: [] },
});

/** The INT a command starts from, the shared resources it names, and whether their users are locked with it. */
type Target = { interfaceId: string | null; sharing: InterfaceSharingIds; users: boolean; deploymentIds: string[]; applicationIds: string[]; connectionIds: string[] };

const valuesOf = (row: Values): Record<ConfigurationValue, string | null> =>
  Object.fromEntries(CONFIGURATION_VALUES.map((field) => [field, row[field] ?? null])) as Record<ConfigurationValue, string | null>;
const storedValues = (row: Record<string, unknown>) =>
  Object.fromEntries(storedFields.map((field) => [field, row[field] ?? null])) as StoredValues;

function snapshotValues(row: Record<string, unknown>, definition: DefinitionRow) {
  const output = treatmentOutput(row, definition);
  return { ...storedValues(row), leg_type: definition.leg_type,
    produced_format: output.data_format, env_job_name: output.effective_job_name };
}

const legProps = (row: Partial<Record<LegProperty, string | null>>) =>
  Object.fromEntries(LEG_PROPERTIES.map((field) => [field, row[field] ?? null])) as Record<LegProperty, string | null>;
/** A leg as `updateLegs` records it, with the values the screens show. */
const legSnapshot = (leg: LegValues & Pick<EffectiveLeg, 'leg_type' | 'order_index'>) => ({
  id: leg.id, leg_type: leg.leg_type, order_index: leg.order_index, shared_leg_id: leg.shared_leg_id, ...legProps(leg),
});
/** A stored column of a binding's value: only status stays local when shared. */
const storedValue = (field: string) => (field !== 'status' && (storedFields as readonly string[]).includes(field) ? `CASE WHEN x.shared_config_id IS NULL THEN x.${field} END` : `x.${field}`);
/** A blocker of rule I3 named by its binding and side only: the command reaches flows the author did not open. */
const ruleBlocker = ({ code, message, params }: InterfaceChangeBlocker): InterfaceChangeBlocker => (code === 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE'
  ? blocker(code, 'A deployment of this binding serves none of the companies of its flow.', { binding: params.binding, side: params.side }) : { code, message, params });

@Injectable()
export class InterfaceSharingCommandsService {
  constructor(private readonly itOpsSettings: ItOpsSettingsService) {}

  /** The effect of `command` on the state under its locks, without any write. */
  async preview(command: unknown, actor: InterfaceUsageReader, opts: InterfaceSharingCommandOptions): Promise<InterfaceSharingChangePreview> {
    return (await this.run(command, actor, opts.manager, opts.localStatuses, opts.duplicateBatch)).preview;
  }

  /**
   * Runs `command` in the caller's transaction. A fingerprint of another state: 409
   * `INTERFACE_CHANGE_PREVIEW_CHANGED` (a reference that appeared since the preview included); a
   * blocker: 400 with its code and every blocker; a confirmation due without a fingerprint: 409
   * `INTERFACE_CHANGE_CONFIRMATION_REQUIRED`. Both 409 carry the new preview and write nothing.
   */
  async apply(command: unknown, actor: InterfaceUsageReader, opts: InterfaceSharingApplyOptions): Promise<InterfaceSharingResult> {
    const mg = opts.manager;
    const { tenantId, plan, preview, state } = await this.run(command, actor, mg, opts.localStatuses, opts.duplicateBatch);
    if (opts.fingerprint && opts.fingerprint !== preview.fingerprint) {
      throw new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'The shared resources changed since the preview. Check it again.', preview });
    }
    if (preview.blockers.length) throw new BadRequestException({ ...preview.blockers[0], blockers: preview.blockers });
    if (!opts.fingerprint && preview.requires_confirmation) {
      throw new ConflictException({ code: 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED', message: 'This change needs a confirmation on its preview.', preview });
    }
    await this.write(mg, tenantId, plan, state, actor.userId, { ...opts.audit, sourceRef: opts.audit?.sourceRef ?? randomUUID() });
    const stored = (item: InterfaceSharingItem) => ({ table: item.table, id: [...plan.keys].find(([, key]) => key === item.id)?.[0] ?? item.id });
    return { creates: preview.creates.map(stored), updates: preview.updates, removes: preview.removes };
  }

  private async run(raw: unknown, actor: InterfaceUsageReader, mg: EntityManager, localStatuses = false, duplicateBatch = false) {
    await assertInterfaceWriter(mg, actor);
    const command = normalizeInterfaceSharingCommand(raw);
    // Deleting a shared resource needs the administrator level, checked before any state is read; a link is removed as on its route.
    if ((command.operation === 'delete_shared_config' || command.operation === 'delete_shared_leg') && !hasLevel(actor, 'applications', 'admin')) throw moduleRightRequired('applications', 'admin');
    const { tenantId } = actor;
    const target = await this.target(mg, tenantId, command);
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, mg);
    const state = await this.lockAndRead(mg, tenantId, target);
    const plan = await this.plan(mg, tenantId, command, target.interfaceId, state, settings, localStatuses);

    const snapshot = !duplicateBatch && !plan.blockers.length
      ? await readDuplicateState(mg, tenantId, [...state.interfaces.keys()], [...state.configurations.keys()]) : null;
    if (snapshot) {
      const usages = new Map(snapshot.usages.map((b) => [b.id, b]));
      const legs = new Map(snapshot.legs.map((l) => [l.id, l]));
      const links = new Map(snapshot.links.map((l) => [l.id, l]));
      for (const { after } of plan.bindings) usages.set(after.id, after);
      for (const { after } of plan.legs) legs.set(after.id, after);
      for (const row of plan.links.removed) links.delete(row.id);
      for (const { after } of plan.links.moved) links.set(after.id, after);
      for (const row of plan.links.created) links.set(row.id, row);
      if (duplicateAfter(snapshot, { ...snapshot, legs: [...legs.values()], usages: [...usages.values()], links: [...links.values()] })) {
        plan.blockers.push(duplicatePath);
      }
    }
    const touchedIds = new Set([...plan.bindings.flatMap(({ before }) => (before ? [before.id] : [])), ...plan.links.removed.map((link) => link.id)]);
    const access = plan.losses.length ? await readCrossReadAccess(mg, actor) : null;
    const scope = scopeOf(state, plan);
    const created = (table: InterfaceSharingItem['table'], id: string) => ({ table, id: plan.keys.get(id) ?? id });
    // A replacement keeps the configuration's network links: they are listed for a check.
    const [was, next] = plan.configChange ?? [];
    const replaced = !!was && (was.source_instance_id !== next!.source_instance_id || was.target_instance_id !== next!.target_instance_id);
    const preview: InterfaceSharingChangePreview = {
      command,
      creates: [
        ...(plan.definition ? [created('interface_shared_legs', plan.definition.id)] : []),
        ...plan.configs.map((row) => created('interface_shared_configs', row.id)),
        ...plan.bindings.filter(({ before }) => !before).map(({ after }) => created('interface_bindings', after.id)),
        ...plan.links.created.map((link) => created('interface_connection_links', link.id)),
      ],
      updates: [
        ...(plan.definitionChange ? [{ table: 'interface_shared_legs' as const, id: plan.definitionChange[0].id }] : []),
        ...(plan.configChange ? [{ table: 'interface_shared_configs' as const, id: plan.configChange[0].id }] : []),
        ...plan.legs.map(({ after }) => ({ table: 'interface_legs' as const, id: after.id })),
        ...plan.bindings.filter(({ before }) => before).map(({ after }) => ({ table: 'interface_bindings' as const, id: after.id })),
        ...plan.links.moved.map(({ after }) => ({ table: 'interface_connection_links' as const, id: after.id })),
      ],
      removes: [
        ...plan.links.removed.map((link) => ({ table: 'interface_connection_links' as const, id: link.id })),
        ...plan.deletedConfigs.flatMap((row) => [
          { table: 'interface_shared_configs' as const, id: row.id },
          ...state.links.filter((link) => link.shared_config_id === row.id).map((link) => ({ table: 'interface_connection_links' as const, id: link.id })),
        ]),
        ...(plan.deletedDefinition ? [{ table: 'interface_shared_legs' as const, id: plan.deletedDefinition.id }] : []),
      ],
      scope,
      differences: plan.differences,
      // Nothing is said of a connection the author may not read but how many there are.
      losses: plan.losses.map((loss) => ({ ...loss, connection_ids: access?.infrastructure ? loss.connection_ids : null, connection_count: loss.connection_ids.length })),
      gaps: plan.gaps,
      links_to_check: replaced ? state.links.filter((link) => link.shared_config_id === was!.id).map((link) => ({ table: 'interface_connection_links' as const, id: link.id })) : [],
      blockers: plan.blockers,
      requires_confirmation: plan.confirm,
      fingerprint: interfaceChangeFingerprint({
        tenant_id: tenantId, user_id: actor.userId, operation: stable({
          command, localStatuses, snapshot, statuses: plan.bindings.map(({ before, after }) => [before?.id, before?.status, after.status]),
          ...(command.operation === 'promote_binding'
            ? { binding: plan.bindings[0]?.before, links: plan.links.moved.map(({ before }) => before) } : {}),
        }),
        usages: [
          ...plan.legs.map(({ before }) => before),
          ...state.legs.filter((leg) => leg.shared_leg_id && plan.scope.definitions.includes(leg.shared_leg_id)),
          ...state.bindings.filter((row) => touchedIds.has(row.id) || (row.shared_config_id && plan.scope.configurations.includes(row.shared_config_id))),
          ...scope.interface_instances.map((row) => state.instances.get(row.id)!),
        ].map((row) => ({ id: row.id, updated_at: row.updated_at })),
        deployments: [...plan.bindings.flatMap(({ before, after }) => [...(before ? [before] : []), after]), ...plan.configs, ...(plan.configChange ?? []),
          ...state.configurations.values()]
          .flatMap((row) => [row.source_instance_id, row.target_instance_id])
          .map((id) => ({ id, environment: state.deployments.get(id)?.environment ?? null })),
        company_ids: [],
        link_ids: [...plan.links.removed, ...plan.links.moved.map(({ before }) => before), ...plan.links.created.map((link) => ({ id: `copy:${link.connection_id}:${link.interface_binding_id}` })),
          ...plan.deletedConfigs.flatMap((row) => state.links.filter((link) => link.shared_config_id === row.id)),
          // The links of the configurations in scope: an attachment's losses and confirmation read them.
          ...state.links.filter((link) => link.shared_config_id && plan.scope.configurations.includes(link.shared_config_id))].map((link) => link.id),
        shared: [...state.definitions.values(), ...state.configurations.values()].map((row) => ({ id: row.id, updated_at: row.updated_at! })),
      }),
    };
    return { tenantId, plan, preview, state };
  }

  /** The INT the command starts from and the shared resources it names, read before any lock. */
  private async target(mg: EntityManager, tenantId: string, command: InterfaceSharingCommand): Promise<Target> {
    const one = async (sql: string, id: string, missing: () => Error) => (await mg.query(sql, [tenantId, id]))[0] ?? (() => { throw missing(); })();
    const leg = (id: string) => one('SELECT interface_id, shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND id = $2', id, legNotFound);
    const binding = (id: string) => one('SELECT interface_id, shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', id, bindingNotFound);
    const of = (interfaceId: string | null, sharedLegIds: Array<string | null>, sharedConfigIds: Array<string | null>, users = true): Target => ({
      interfaceId, users, deploymentIds: [], applicationIds: [], connectionIds: [],
      sharing: { sharedLegIds: sharedLegIds.filter((id): id is string => !!id), sharedConfigIds: sharedConfigIds.filter((id): id is string => !!id) },
    });
    switch (command.operation) {
      case 'create_shared_leg':
        return { ...of(null, [], [], false), applicationIds: [command.business_application_id, command.middleware_application_id] };
      case 'create_shared_config':
        return { ...of(null, [command.shared_leg_id], [], false), deploymentIds: [command.source_instance_id, command.target_instance_id],
          applicationIds: command.integration_tool_application_id ? [command.integration_tool_application_id] : [] };
      case 'promote_leg': return of((await leg(command.interface_leg_id)).interface_id, [], []);
      case 'attach_leg': return of((await leg(command.interface_leg_id)).interface_id, [command.shared_leg_id], []);
      case 'detach_leg': {
        const row = await leg(command.interface_leg_id);
        return of(row.interface_id, [row.shared_leg_id], []);
      }
      case 'attach_binding': {
        const start = command.interface_binding_id ? await binding(command.interface_binding_id)
          : await one('SELECT interface_id FROM interface_instances WHERE tenant_id = $1 AND id = $2', command.interface_instance_id!, instanceNotFound);
        return of(start.interface_id, [], [command.shared_config_id]);
      }
      case 'promote_binding': {
        // A private binding has no shared_leg_id of its own. Lock the definition of its leg.
        const row = await one(`SELECT b.interface_id, l.shared_leg_id FROM interface_bindings b
          JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.interface_id = b.interface_id AND l.id = b.interface_leg_id
          WHERE b.tenant_id = $1 AND b.id = $2`, command.interface_binding_id, bindingNotFound);
        return of(row.interface_id, [row.shared_leg_id], []);
      }
      case 'detach_binding': {
        const row = await binding(command.interface_binding_id);
        return of(row.interface_id, [], [row.shared_config_id]);
      }
      case 'delete_shared_config': return of(null, [], [command.shared_config_id]);
      case 'delete_shared_leg':
      case 'update_shared_leg': return of(null, [command.shared_leg_id], []);
      case 'update_shared_config': {
        // Its definition is locked with it: the new deployments are checked against its applications.
        const row = await one('SELECT shared_leg_id FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2', command.shared_config_id, configurationNotFound);
        const tool = command.integration_tool_application_id;
        return { ...of(null, [row.shared_leg_id], [command.shared_config_id]), applicationIds: tool ? [tool] : [],
          deploymentIds: [command.source_instance_id, command.target_instance_id].filter((id): id is string => !!id) };
      }
      case 'create_shared_link': return { ...of(null, [], [command.shared_config_id]), connectionIds: [command.connection_id] };
      case 'delete_shared_link': {
        // A binding's own link locks its INT: the plan refuses it with its owner read under the locks.
        const row = await one(`SELECT l.shared_config_id, b.interface_id FROM interface_connection_links l
          LEFT JOIN interface_bindings b ON b.tenant_id = l.tenant_id AND b.id = l.interface_binding_id WHERE l.tenant_id = $1 AND l.id = $2`,
        command.interface_connection_link_id, linkNotFound);
        return of(row.interface_id, [], [row.shared_config_id]);
      }
    }
  }

  /**
   * The locks in the order of every interface command, then the state under them. The users of the
   * shared resources are read first without a lock and locked with the starting INT; a user that
   * appears meanwhile, or a configuration moved to a deployment not locked, answers 409 `retry`.
   */
  private async lockAndRead(mg: EntityManager, tenantId: string, target: Target): Promise<State> {
    const { sharedLegIds, sharedConfigIds } = target.sharing;
    const [known] = sharedLegIds.length || sharedConfigIds.length ? await mg.query(
      `WITH c AS (SELECT * FROM interface_shared_configs WHERE tenant_id = $1 AND (id = ANY($3::uuid[]) OR shared_leg_id = ANY($2::uuid[]))),
            d AS (SELECT * FROM interface_shared_legs WHERE tenant_id = $1 AND (id = ANY($2::uuid[]) OR id IN (SELECT shared_leg_id FROM c)))
       SELECT ARRAY(SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id = ANY($2::uuid[]) AND $4
                    UNION SELECT interface_id FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id IN (SELECT id FROM c) AND $4)::text[] AS interface_ids,
              ARRAY(SELECT source_instance_id FROM c UNION SELECT target_instance_id FROM c)::text[] AS deployment_ids,
              ARRAY(SELECT business_application_id FROM d UNION SELECT middleware_application_id FROM d
                    UNION SELECT integration_tool_application_id FROM c WHERE integration_tool_application_id IS NOT NULL)::text[] AS application_ids`,
      [tenantId, sharedLegIds, sharedConfigIds, target.users],
    ) : [{ interface_ids: [], deployment_ids: [], application_ids: [] }];
    const interfaceIds = [...new Set([...(target.interfaceId ? [target.interfaceId] : []), ...known.interface_ids as string[]])].sort();
    const deploymentIds = [...new Set([...target.deploymentIds, ...known.deployment_ids as string[]])].sort();
    const applicationIds = [...target.applicationIds, ...known.application_ids as string[]];
    if (interfaceIds.length) {
      // Without a starting INT, a missing one is a user read before the locks and gone since.
      if (!await lockInterfaceWriteScope(mg, tenantId, interfaceIds, { deploymentIds, applicationIds })) throw target.interfaceId ? interfaceNotFound() : retry();
    } else {
      await lockInterfaceApplications(mg, tenantId, applicationIds);
      if (deploymentIds.length) await mg.query('SELECT id FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR SHARE', [tenantId, deploymentIds]);
    }
    const locks = target.users ? (await lockInterfaceInstances(mg, tenantId, interfaceIds, { lockLinks: false, sharing: target.sharing })).sharing!
      : await lockInterfaceSharing(mg, tenantId, target.sharing);
    const lockedDeployments = new Set(deploymentIds);
    const lockedApplications = new Set(applicationIds);
    if (locks.configurations.some((row) => !lockedDeployments.has(row.source_instance_id) || !lockedDeployments.has(row.target_instance_id)
        || (row.integration_tool_application_id && !lockedApplications.has(row.integration_tool_application_id)))
      || locks.definitions.some((row) => !lockedApplications.has(row.business_application_id) || !lockedApplications.has(row.middleware_application_id))) {
      throw retry();
    }
    const configIds = locks.configurations.map((row) => row.id);
    let links: LinkRow[] = [];
    let connectionIds: string[] = [];
    if (interfaceIds.length || configIds.length || target.connectionIds.length) {
      const owned = `l.tenant_id = $1 AND (l.shared_config_id = ANY($3::uuid[])
        OR l.interface_binding_id IN (SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])))`;
      connectionIds = (await mg.query(
        `SELECT c.id FROM connections c WHERE c.tenant_id = $1 AND (c.id = ANY($4::uuid[]) OR EXISTS (
           SELECT 1 FROM interface_connection_links l WHERE l.connection_id = c.id AND ${owned})) ORDER BY c.id FOR UPDATE`,
        [tenantId, interfaceIds, configIds, target.connectionIds],
      )).map((row: { id: string }) => row.id);
      links = await mg.query(
        `SELECT l.id, l.connection_id, l.interface_binding_id, l.shared_config_id, l.notes FROM interface_connection_links l
          WHERE ${owned} ORDER BY l.id FOR UPDATE`, [tenantId, interfaceIds, configIds],
      );
    }
    const interfaces: Array<PathInterface & { name: string }> = interfaceIds.length ? await mg.query(
      `SELECT i.id, i.name, i.integration_route_type AS route, i.source_application_id, i.target_application_id,
              ARRAY(SELECT m.application_id FROM interface_middleware_applications m
                     WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1)::text[] AS middleware_application_ids
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, interfaceIds],
    ) : [];
    const instances: InstanceRow[] = interfaceIds.length ? await mg.query(
      `SELECT p.id, p.interface_id, p.environment, p.updated_at, ${interfaceInstanceRestrictionSql('p')}::text[] AS company_ids
         FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])`,
      [tenantId, interfaceIds],
    ) : [];
    const bindings: BindingRow[] = interfaceIds.length ? await mg.query(
      'SELECT * FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[]) ORDER BY created_at, id', [tenantId, interfaceIds],
    ) : [];
    const ends = [...deploymentIds, ...bindings.flatMap((row) => [row.source_instance_id, row.target_instance_id])];
    const deployments: PathDeployment[] = ends.length ? await mg.query(
      'SELECT id, application_id, environment FROM app_instances WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, [...new Set(ends)]],
    ) : [];
    return {
      interfaces: new Map(interfaces.map((row) => [row.id, row])),
      legs: await readEffectiveLegs(mg, tenantId, interfaceIds),
      instances: new Map(instances.map((row) => [row.id, row])),
      bindings,
      deployments: new Map(deployments.map((row) => [row.id, row])),
      definitions: new Map((locks.definitions as unknown as DefinitionRow[]).map((row) => [row.id, row])),
      configurations: new Map((locks.configurations as unknown as ConfigRow[]).map((row) => [row.id, row])),
      links,
      connectionIds,
    };
  }

  private async plan(
    mg: EntityManager, tenantId: string, command: InterfaceSharingCommand, start: string | null, state: State, settings: ItOpsSettings, localStatuses: boolean,
  ): Promise<Plan> {
    const plan = emptyPlan();
    const deployment = (id: string): PathDeployment => state.deployments.get(id) ?? { id, application_id: null, environment: null };
    const pathOf = (row: { id: string; interface_leg_id: string; source_instance_id: string; target_instance_id: string }): PathBinding => ({
      id: row.id, interface_leg_id: row.interface_leg_id, source: deployment(row.source_instance_id), target: deployment(row.target_instance_id),
    });
    const intf = () => state.interfaces.get(start!) ?? (() => { throw interfaceNotFound(); })();
    const legOf = (id: string) => state.legs.find((leg) => leg.id === id && leg.interface_id === start) ?? (() => { throw legNotFound(); })();
    const bindingOf = (id: string) => state.bindings.find((binding) => binding.id === id) ?? (() => { throw bindingNotFound(); })();
    const configurationOf = (id: string) => state.configurations.get(id) ?? (() => { throw configurationNotFound(); })();
    const definitionRow = (id: string) => state.definitions.get(id) ?? (() => { throw definitionNotFound(); })();
    const linksOf = (owner: 'interface_binding_id' | 'shared_config_id', id: string) => state.links.filter((link) => link[owner] === id);
    const sharing = (row: ConfigRow): SharingConfiguration => ({
      ...row, source: deployment(row.source_instance_id), target: deployment(row.target_instance_id),
      connection_ids: linksOf('shared_config_id', row.id).map((link) => link.connection_id),
    });
    const fresh = (key: string) => {
      const id = randomUUID();
      plan.keys.set(id, key);
      return id;
    };
    const instancesOf = (interfaceId: string) => [...state.instances.values()].filter((row) => row.interface_id === interfaceId).map((row) => row.id);
    const catalog = (field: keyof typeof LEG_CATALOGS, value: unknown, held?: string | null) =>
      resolveOfferedCatalogCode(value, settings[LEG_CATALOGS[field][0]] || [], { what: LEG_CATALOGS[field][1], list: LEG_CATALOGS[field][0], held });
    /** The refusals of an instance's path that the command adds: a stored one is tolerated while its deployments stay put. */
    const pathBlockers = (owner: PathInterface, before: PathState, next: PathState) => {
      const held = new Set(checkInterfacePath({ intf: owner, legs: state.legs, ...before }).refusals.map(refusalKeys(before)));
      const afterKey = refusalKeys(next);
      return checkInterfacePath({ intf: owner, legs: state.legs, ...next }).refusals.filter((refusal) => !held.has(afterKey(refusal)))
        .map((refusal) => blocker(refusal.code, PATH_MESSAGES[refusal.code], { binding: plan.keys.get(refusal.binding_id) ?? refusal.binding_id,
          ...(refusal.side ? { side: refusal.side } : {}), ...(refusal.with_binding_id ? { with_binding: refusal.with_binding_id } : {}) }));
    };
    /** A shared binding made private again: the configuration's values and copies of its links to the same connections. */
    const detach = (row: BindingRow) => {
      // A reference that appeared or changed since it was read before the locks is not locked.
      const config = state.configurations.get(row.shared_config_id!) ?? (() => { throw retry(); })();
      const before = { ...row, ...storedValues(config), status: row.status };
      plan.bindings.push({ before, after: { ...before, shared_config_id: null, shared_leg_id: null } });
      plan.links.created.push(...linksOf('shared_config_id', config.id).map((link) => ({
        id: fresh(`new:${link.id}:${row.id}`), connection_id: link.connection_id, interface_binding_id: row.id, shared_config_id: null, notes: link.notes,
      })));
    };
    const shared = (row: BindingRow, config: ConfigRow): BindingRow => ({
      ...row, ...storedValues(config), status: row.status, shared_config_id: config.id, shared_leg_id: config.shared_leg_id,
      source_instance_id: config.source_instance_id, target_instance_id: config.target_instance_id,
    });
    const promote = (row: BindingRow, definition: DefinitionRow) => {
      // The configuration takes the binding's values and status; its links change owner.
      const config: ConfigRow = { ...snapshotValues(row, definition), id: fresh(`new:${row.id}`), shared_leg_id: definition.id,
        source_instance_id: row.source_instance_id, target_instance_id: row.target_instance_id };
      plan.configs.push(config);
      plan.bindings.push({ before: row, after: shared(row, config) });
      plan.links.moved.push(...linksOf('interface_binding_id', row.id).map((link) => ({ before: link, after: { ...link, interface_binding_id: null, shared_config_id: config.id } })));
      return config;
    };
    const usersOf = (definitionId: string) => state.legs.filter((leg) => leg.shared_leg_id === definitionId);

    switch (command.operation) {
      case 'create_shared_leg': {
        const ids = [...new Set([command.business_application_id, command.middleware_application_id])];
        const found: unknown[] = await mg.query('SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids]);
        if (found.length !== ids.length) throw interfaceBadRequest('INTERFACE_APPLICATION_NOT_FOUND', 'Application not found');
        plan.definition = {
          id: fresh('new'), name: normalizeBindingText(command.name)!, leg_type: command.leg_type,
          business_application_id: command.business_application_id, middleware_application_id: command.middleware_application_id,
          trigger_type: catalog('trigger_type', command.trigger_type),
          integration_pattern: catalog('integration_pattern', command.integration_pattern),
          data_format: catalog('data_format', command.data_format),
          job_name: normalizeBindingText(command.job_name),
        };
        return plan;
      }
      case 'create_shared_config': {
        const definition = definitionRow(command.shared_leg_id);
        for (const id of [command.source_instance_id, command.target_instance_id]) {
          if (!state.deployments.has(id)) throw interfaceBadRequest('INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND', 'A deployment of this binding was not found.', { binding: 'new' });
        }
        const tool = command.integration_tool_application_id;
        if (tool && !(await mg.query('SELECT 1 FROM applications WHERE tenant_id = $1 AND id = $2', [tenantId, tool])).length) {
          throw interfaceBadRequest('INTERFACE_INTEGRATION_TOOL_NOT_FOUND', 'Integration tool application not found');
        }
        const config = { ...snapshotValues(bindingValues(command, settings), definition), id: fresh('new'), shared_leg_id: definition.id,
          source_instance_id: command.source_instance_id, target_instance_id: command.target_instance_id };
        plan.configs.push(config);
        plan.blockers.push(...checkCellConfiguration({ definition, configuration: sharing(config), cell: null }).refusals.map(sharingBlocker));
        return plan;
      }
      case 'promote_leg': {
        const leg = legOf(command.interface_leg_id);
        const owner = intf();
        plan.scope.interfaces.push(owner.id);
        if (leg.shared_leg_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_LEG_SHARED', 'This step already uses a shared leg.')] };
        if (leg.leg_type !== 'extract' && leg.leg_type !== 'load') return { ...plan, blockers: [sharingBlocker({ code: 'INTERFACE_SHARING_LEG_TYPE' })] };
        const cells = state.bindings.filter((row) => row.interface_leg_id === leg.id);
        const extract = leg.leg_type === 'extract';
        // The middleware of the leg is the one its cells reach; without a cell, the only one the INT declares.
        const relays = [...new Set(cells.map((row) => deployment(extract ? row.target_instance_id : row.source_instance_id).application_id))]
          .filter((id): id is string => !!id).sort();
        const middleware = relays[0] ?? (owner.middleware_application_ids.length === 1 ? owner.middleware_application_ids[0] : null);
        if (!middleware) return { ...plan, blockers: [blocker('INTERFACE_SHARING_MIDDLEWARE_UNKNOWN', 'Choose the middleware of this step with a binding first.')] };
        const business = (extract ? owner.source_application_id : owner.target_application_id) ?? '';
        let name = normalizeBindingText(command.name);
        if (!name) {
          // "<from> → <to> · <interface>", in the direction of the leg.
          const apps: Array<{ id: string; name: string }> = await mg.query(
            'SELECT id, name FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, [business, middleware].filter(Boolean)]);
          const label = (id: string) => apps.find((app) => app.id === id)?.name ?? '';
          name = `${label(extract ? business : middleware)} → ${label(extract ? middleware : business)} · ${owner.name}`;
        }
        const definition: DefinitionRow = {
          id: fresh('new'), name, leg_type: leg.leg_type, business_application_id: business, middleware_application_id: middleware,
          ...legProps(leg),
        };
        plan.definition = definition;
        plan.legs.push({ before: leg, after: { id: leg.id, interface_id: leg.interface_id, shared_leg_id: definition.id, ...legProps(definition) } });
        plan.blockers.push(...checkLegDefinition({ intf: owner, leg, definition, cells: cells.map(pathOf) }).refusals.map(sharingBlocker));
        for (const id of command.binding_ids ?? []) {
          const row = cells.find((cell) => cell.id === id) ?? (() => { throw bindingNotFound(); })();
          if (row.shared_config_id) throw retry();
          promote(row, definition);
        }
        plan.scope.instances.push(...instancesOf(owner.id));
        return plan;
      }
      case 'promote_binding': {
        const row = bindingOf(command.interface_binding_id);
        const leg = legOf(row.interface_leg_id);
        plan.scope.instances.push(row.interface_instance_id!);
        if (row.shared_config_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_BINDING_SHARED', 'This binding already uses a shared configuration. Make it independent first.')] };
        if (!leg.shared_leg_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_LEG_PRIVATE', 'This step does not use a shared leg.')] };
        const definition = state.definitions.get(leg.shared_leg_id) ?? (() => { throw retry(); })();
        const config = promote(row, definition);
        plan.blockers.push(...checkCellConfiguration({ definition, configuration: sharing(config), cell: null }).refusals.map(sharingBlocker));
        plan.confirm = true;
        return plan;
      }
      case 'attach_leg': {
        const leg = legOf(command.interface_leg_id);
        const owner = intf();
        const definition = definitionRow(command.shared_leg_id);
        plan.scope = { definitions: [definition.id], configurations: [], interfaces: [owner.id], instances: instancesOf(owner.id) };
        if (leg.shared_leg_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_LEG_SHARED', 'This step already uses a shared leg.')] };
        const check = checkLegDefinition({ intf: owner, leg, definition, cells: state.bindings.filter((row) => row.interface_leg_id === leg.id).map(pathOf) });
        plan.blockers.push(...check.refusals.map(sharingBlocker));
        plan.differences.push(...check.differences.map((difference) => ({ table: 'interface_legs' as const, id: leg.id, field: difference.field, before: difference.leg, after: difference.definition })));
        plan.legs.push({ before: leg, after: { id: leg.id, interface_id: leg.interface_id, shared_leg_id: definition.id, ...legProps(definition) } });
        // The leg serves every flow of the INT: each one is touched.
        plan.confirm = check.differences.length > 0 || plan.scope.instances.length > 0;
        return plan;
      }
      case 'attach_binding': {
        const owner = intf();
        const config = configurationOf(command.shared_config_id);
        const row = command.interface_binding_id ? bindingOf(command.interface_binding_id) : null;
        const instanceId = row?.interface_instance_id ?? command.interface_instance_id!;
        const instance = state.instances.get(instanceId) ?? (() => { throw instanceNotFound(); })();
        const leg = legOf(row?.interface_leg_id ?? command.interface_leg_id!);
        plan.scope = { definitions: [], configurations: [config.id], interfaces: [owner.id], instances: [instance.id] };
        if (row?.shared_config_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_BINDING_SHARED', 'This binding already uses a shared configuration. Make it independent first.')] };
        if (!leg.shared_leg_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_LEG_PRIVATE', 'This step must use the shared leg of this configuration first.')] };
        const privateLinks = row ? linksOf('interface_binding_id', row.id) : [];
        // A legacy replacement explicitly previews adoption of the configuration status.
        // In the local contract, attachment keeps the usage's own value.
        const status = localStatuses
          ? (row ? row.status as string : normalizeBindingStatus('active', settings))
          : legacySharedStatus(config.status, settings, row?.status);
        const check = checkCellConfiguration({
          definition: sharingDefinitionOf(leg), configuration: { ...sharing(config), status },
          cell: row ? { ...valuesOf(row as Values), connection_ids: privateLinks.map((link) => link.connection_id) } : null,
        });
        plan.blockers.push(...check.refusals.map(sharingBlocker));
        const base: BindingRow = row ?? {
          id: fresh('new'), interface_id: owner.id, interface_instance_id: instance.id, environment: instance.environment, interface_leg_id: leg.id,
          source_instance_id: config.source_instance_id, target_instance_id: config.target_instance_id, shared_config_id: null, updated_at: new Date(0),
        };
        const after = shared({ ...base, status }, config);
        plan.bindings.push({ before: row, after });
        plan.links.removed.push(...privateLinks);
        // The path of the instance after the attachment: only what the command adds is refused.
        const steps = state.bindings.filter((cell) => cell.interface_instance_id === instance.id);
        const before = { environment: instance.environment, bindings: steps.map(pathOf) };
        const next = { environment: instance.environment, bindings: [...steps.filter((cell) => cell.id !== base.id), after].map(pathOf) };
        plan.blockers.push(...pathBlockers(owner, before, next));
        // Rule I3 with the instance's restriction, as on a binding the flow commands create.
        const key = plan.keys.get(base.id) ?? base.id;
        plan.blockers.push(...await ruleBlockers(mg, tenantId, {
          interfaceId: owner.id, instance, environment: instance.environment, restriction: instance.company_ids, written: new Set([key]),
          after: [{ key, interface_leg_id: leg.id, source_instance_id: after.source_instance_id, target_instance_id: after.target_instance_id }],
          updated: row ? [{ before: row }] : [],
        }, state.legs));
        const gaps = environmentGaps(before, next);
        if (gaps.gaps.length) plan.gaps.push({ interface_instance_id: instance.id, gaps: gaps.gaps.map((gap) => ({ ...gap, binding_id: plan.keys.get(gap.binding_id) ?? gap.binding_id })) });
        // A replacement that moves the cell to the configuration's deployments.
        const moves = row ? (['source_instance_id', 'target_instance_id'] as const).filter((end) => row[end] !== after[end]) : [];
        plan.differences.push(...moves.map((end) => ({ table: 'interface_bindings' as const, id: row!.id, field: end, before: row![end], after: after[end] })));
        const comparison = check.comparison;
        if (comparison) {
          plan.differences.push(...comparison.values.filter((value) => value.change === 'lost' || value.change === 'added')
            .map((value) => ({ table: 'interface_bindings' as const, id: row!.id, field: value.field, before: value.cell, after: value.configuration })));
          const fields = comparison.values.filter((value) => value.change === 'lost' && value.field !== 'status').map((value) => value.field);
          if (fields.length || comparison.connections.lost.length) plan.losses.push({ interface_binding_id: row!.id, fields, connection_ids: comparison.connections.lost });
        }
        // Deployments changed, a filled value or a link lost, a status changed (`lost` too), a gap between environments.
        plan.confirm = moves.length > 0 || !!comparison?.loses || gaps.requires_confirmation;
        return plan;
      }
      case 'detach_binding': {
        const row = bindingOf(command.interface_binding_id);
        plan.scope = { definitions: [], configurations: row.shared_config_id ? [row.shared_config_id] : [], interfaces: [], instances: [row.interface_instance_id!] };
        if (!row.shared_config_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_BINDING_PRIVATE', 'This binding does not use a shared configuration.')] };
        detach(row);
        return plan;
      }
      case 'detach_leg': {
        const leg = legOf(command.interface_leg_id);
        plan.scope = { definitions: leg.shared_leg_id ? [leg.shared_leg_id] : [], configurations: [], interfaces: [leg.interface_id], instances: instancesOf(leg.interface_id) };
        if (!leg.shared_leg_id) return { ...plan, blockers: [blocker('INTERFACE_SHARING_LEG_PRIVATE', 'This step does not use a shared leg.')] };
        const definition = state.definitions.get(leg.shared_leg_id) ?? (() => { throw retry(); })();
        for (const row of state.bindings) {
          if (row.interface_leg_id === leg.id && row.shared_config_id && row.shared_leg_id) detach(row);
        }
        plan.legs.push({ before: leg, after: { id: leg.id, interface_id: leg.interface_id, shared_leg_id: null, ...legProps(definition) } });
        return plan;
      }
      case 'delete_shared_config': {
        const config = configurationOf(command.shared_config_id);
        plan.scope.configurations.push(config.id);
        const users = state.bindings.filter((row) => row.shared_config_id === config.id);
        if (users.length) {
          plan.blockers.push(blocker('INTERFACE_SHARED_CONFIG_IN_USE', 'This configuration is in use. Make its usages independent first.', {
            interfaces: new Set(users.map((row) => row.interface_id)).size, interface_instances: new Set(users.map((row) => row.interface_instance_id)).size }));
        }
        plan.deletedConfigs.push(config);
        plan.confirm = true;
        return plan;
      }
      case 'delete_shared_leg': {
        const definition = definitionRow(command.shared_leg_id);
        plan.scope.definitions.push(definition.id);
        const users = usersOf(definition.id);
        if (users.length) {
          plan.blockers.push(blocker('INTERFACE_SHARED_LEG_IN_USE', 'Steps of interfaces use this shared leg. Make them independent first.', {
            interfaces: new Set(users.map((leg) => leg.interface_id)).size }));
        }
        // The old delete includes unused configurations. An independent usage keeps
        // its owner and links when the optional origin disappears.
        const used = new Set(state.bindings.map((row) => row.shared_config_id));
        plan.deletedConfigs.push(...[...state.configurations.values()].filter((row) => row.shared_leg_id === definition.id && !used.has(row.id)));
        plan.deletedDefinition = definition;
        plan.confirm = true;
        return plan;
      }
      case 'update_shared_leg': {
        const before = definitionRow(command.shared_leg_id);
        plan.scope.definitions.push(before.id);
        const after: DefinitionRow = { ...before };
        if (command.name !== undefined) after.name = normalizeBindingText(command.name)!;
        // A catalog value as on a creation; a value the definition holds stays even when the catalog no longer offers it.
        for (const field of Object.keys(LEG_CATALOGS) as Array<keyof typeof LEG_CATALOGS>) {
          if (command[field] !== undefined) after[field] = catalog(field, command[field], before[field]);
        }
        if (command.job_name !== undefined) after.job_name = normalizeBindingText(command.job_name);
        const changed = LEG_PROPERTIES.filter((field) => (before[field] ?? null) !== (after[field] ?? null));
        if (!changed.length && after.name === before.name) return plan;
        plan.definitionChange = [before, after];
        const users = usersOf(before.id);
        for (const leg of changed.length ? users : []) {
          plan.legs.push({ before: leg, after: { id: leg.id, interface_id: leg.interface_id, shared_leg_id: before.id, ...legProps(after) } });
          plan.differences.push(...changed.map((field) => ({ table: 'interface_legs' as const, id: leg.id, field, before: leg[field] ?? null, after: after[field] ?? null })));
        }
        plan.confirm = users.length > 0;
        return plan;
      }
      case 'update_shared_config': {
        const before = configurationOf(command.shared_config_id);
        if (!before.shared_leg_id) throw new ConflictException({ code: 'edit_conflict', message: 'This change requires a shared definition.' });
        const definition = definitionRow(before.shared_leg_id);
        plan.scope.configurations.push(before.id);
        for (const id of [command.source_instance_id, command.target_instance_id]) {
          if (id && !state.deployments.has(id)) throw interfaceBadRequest('INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND', 'A deployment of this binding was not found.');
        }
        const tool = command.integration_tool_application_id;
        if (tool && tool !== before.integration_tool_application_id && !(await mg.query('SELECT 1 FROM applications WHERE tenant_id = $1 AND id = $2', [tenantId, tool])).length) {
          throw interfaceBadRequest('INTERFACE_INTEGRATION_TOOL_NOT_FOUND', 'Integration tool application not found');
        }
        const after: ConfigRow = { ...before, ...bindingValues(command, settings, before as unknown as BindingRow) as Values,
          source_instance_id: command.source_instance_id ?? before.source_instance_id, target_instance_id: command.target_instance_id ?? before.target_instance_id };
        const ends = (['source_instance_id', 'target_instance_id'] as const).filter((end) => before[end] !== after[end]);
        const fields = [...CONFIGURATION_VALUES.filter((field) => (before[field] ?? null) !== (after[field] ?? null)), ...ends];
        if (!fields.length) return plan;
        if (runnerWouldLoseEndpoint(before, after)) plan.blockers.push(runnerBlocker);
        plan.configChange = [before, after];
        plan.blockers.push(...checkCellConfiguration({ definition, configuration: sharing(after), cell: null, existing: true }).refusals.map(sharingBlocker));
        const users = state.bindings.filter((row) => row.shared_config_id === before.id);
        // Only a legacy, explicitly confirmed change of a common status may update a whole group.
        const bulk = fields.includes('status');
        if (bulk && (localStatuses || users.some((row) => row.status !== before.status))) throw invalid('status');
        for (const row of users) {
          plan.bindings.push({ before: { ...row, ...storedValues(before), status: row.status },
            after: shared({ ...row, status: bulk ? after.status : row.status }, after) });
          plan.differences.push(...fields.map((field) => ({ table: 'interface_bindings' as const, id: row.id, field, before: before[field] ?? null, after: after[field] ?? null })));
        }
        plan.confirm = users.length > 0;
        if (!ends.length || !users.length) return plan;
        // A replacement, on the path of each instance that uses it: one rule world for all the INTs.
        const world = await readRuleWorld(mg, tenantId, [...new Set(users.map((row) => row.interface_id as string))]);
        for (const instance of [...new Set(users.map((row) => row.interface_instance_id!))].map((id) => state.instances.get(id)!)) {
          const moved = new Map(plan.bindings.filter(({ after: cell }) => cell.interface_instance_id === instance.id).map(({ after: cell }) => [cell.id, cell]));
          const steps = state.bindings.filter((cell) => cell.interface_instance_id === instance.id);
          const was = { environment: instance.environment, bindings: steps.map(pathOf) };
          const next = { environment: instance.environment, bindings: steps.map((cell) => pathOf(moved.get(cell.id) ?? cell)) };
          plan.blockers.push(...pathBlockers(state.interfaces.get(instance.interface_id)!, was, next));
          plan.blockers.push(...(await ruleBlockers(mg, tenantId, {
            interfaceId: instance.interface_id, instance, environment: instance.environment, restriction: instance.company_ids, written: new Set(moved.keys()),
            after: [...moved.values()].map((cell) => ({ key: cell.id, interface_leg_id: cell.interface_leg_id, source_instance_id: cell.source_instance_id, target_instance_id: cell.target_instance_id })),
            updated: steps.filter((cell) => moved.has(cell.id)).map((cell) => ({ before: cell })),
          }, state.legs, world)).map(ruleBlocker));
          const gaps = environmentGaps(was, next).gaps;
          if (gaps.length) plan.gaps.push({ interface_instance_id: instance.id, gaps });
        }
        return plan;
      }
      case 'create_shared_link': {
        const config = configurationOf(command.shared_config_id);
        if (!state.connectionIds.includes(command.connection_id)) throw interfaceBadRequest('INTERFACE_CONNECTION_NOT_FOUND', 'Connection not found');
        plan.scope.configurations.push(config.id);
        if (linksOf('shared_config_id', config.id).some((link) => link.connection_id === command.connection_id)) {
          return { ...plan, blockers: [blocker('INTERFACE_SHARED_LINK_TAKEN', 'This configuration is already linked to this connection.')] };
        }
        plan.links.created.push({ id: fresh('new'), connection_id: command.connection_id, interface_binding_id: null, shared_config_id: config.id,
          notes: normalizeBindingText(command.notes) });
        // Every binding that uses the configuration gains the link.
        plan.confirm = state.bindings.some((row) => row.shared_config_id === config.id);
        return plan;
      }
      case 'delete_shared_link': {
        // A link moved or gone since it was read before the locks.
        const link = state.links.find((row) => row.id === command.interface_connection_link_id) ?? (() => { throw retry(); })();
        if (!link.shared_config_id) {
          return { ...plan, blockers: [blocker('INTERFACE_SHARING_LINK_PRIVATE', 'This link belongs to one binding. Remove it from that binding.')] };
        }
        plan.scope.configurations.push(link.shared_config_id);
        plan.links.removed.push(link);
        plan.confirm = state.bindings.some((row) => row.shared_config_id === link.shared_config_id);
        return plan;
      }
    }
  }

  /**
   * The writes of a checked plan, in the order the keys require (none is deferred): definitions and
   * configurations created, legs attached, private links removed or moved, bindings, copied links,
   * legs made independent, configurations and definitions deleted, the risk mode of the connections. Then their history.
   */
  private async write(mg: EntityManager, tenantId: string, plan: Plan, state: State, userId: string, audit: AuditSourceOptions): Promise<void> {
    const entries: AuditEntry[] = [];
    const log = (table: string, recordId: string, action: string, before: unknown, after: unknown, parent?: AuditParent) => {
      entries.push({ table, recordId, action, before, after, userId, ...audit, ...(parent ? { parent } : {}) });
    };
    const json = (rows: object[]) => JSON.stringify(rows);
    const valueColumns = storedFields.map((field) => `${field} ${field.endsWith('_id') ? 'uuid' : 'text'}`).join(', ');
    const definitionOfConfig = new Map([...state.configurations.values(), ...plan.configs].map((row) => [row.id, row.shared_leg_id]));
    const origin = (id?: string | null): AuditParent | undefined => id ? { table: 'interface_shared_legs', id } : undefined;
    const linkParent = (link: LinkRow, bindingInterface: (id: string) => string): AuditParent | undefined => (link.shared_config_id
      ? origin(definitionOfConfig.get(link.shared_config_id))
      : { table: 'interfaces', id: bindingInterface(link.interface_binding_id!) });
    const bindingInterface = new Map(plan.bindings.map(({ after }) => [after.id, after.interface_id as string]));
    const interfaceOf = (id: string) => bindingInterface.get(id)!;

    if (plan.definition) {
      const d = plan.definition;
      const [row] = await mg.query(
        `INSERT INTO interface_shared_legs (tenant_id, id, name, leg_type, business_application_id, middleware_application_id,
                                            trigger_type, integration_pattern, data_format, job_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [tenantId, d.id, d.name, d.leg_type, d.business_application_id, d.middleware_application_id, d.trigger_type, d.integration_pattern, d.data_format, d.job_name],
      );
      log('interface_shared_legs', row.id, 'create', null, row);
    }
    if (plan.configs.length) {
      const rows: ConfigRow[] = await mg.query(
        `INSERT INTO interface_shared_configs (tenant_id, id, shared_leg_id, leg_type, source_instance_id, target_instance_id, ${storedFields.join(', ')})
         SELECT $1, x.id, x.shared_leg_id, x.leg_type, x.source_instance_id, x.target_instance_id, ${storedFields.map((field) => `x.${field}`).join(', ')}
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, shared_leg_id uuid, leg_type text, source_instance_id uuid, target_instance_id uuid, ${valueColumns})
         RETURNING *`, [tenantId, json(plan.configs)],
      );
      for (const row of rows) log('interface_shared_configs', row.id, 'create', null, row, origin(row.shared_leg_id));
    }
    if (plan.definitionChange) {
      const [before, d] = plan.definitionChange;
      const [row] = await mg.query(
        `WITH changed AS (UPDATE interface_shared_legs SET name = $3, trigger_type = $4, integration_pattern = $5, data_format = $6, job_name = $7, updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM changed`,
        [tenantId, d.id, d.name, d.trigger_type, d.integration_pattern, d.data_format, d.job_name],
      );
      log('interface_shared_legs', row.id, 'update', before, row);
    }
    if (plan.configChange) {
      // Its bindings follow through the cascade of their key (configuration, deployments).
      const [before, c] = plan.configChange;
      const [row] = await mg.query(
        `WITH changed AS (UPDATE interface_shared_configs SET source_instance_id = $3, target_instance_id = $4,
                ${CONFIGURATION_VALUES.map((field, i) => `${field} = $${i + 5}`).join(', ')}, updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING *) SELECT * FROM changed`,
        [tenantId, c.id, c.source_instance_id, c.target_instance_id, ...CONFIGURATION_VALUES.map((field) => c[field])],
      );
      log('interface_shared_configs', row.id, 'update', before, row, origin(row.shared_leg_id));
    }
    const updateLegs = async (changes: Plan['legs']) => {
      if (!changes.length) return;
      const rows: Array<{ id: string; interface_id: string }> = await mg.query(
        `WITH changed AS (UPDATE interface_legs l SET shared_leg_id = x.shared_leg_id, ${LEG_PROPERTIES.map((field) => `${field} = CASE WHEN x.shared_leg_id IS NULL THEN x.${field} END`).join(', ')}, updated_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, shared_leg_id uuid, trigger_type text, integration_pattern text, data_format text, job_name text)
          WHERE l.tenant_id = $1 AND l.id = x.id RETURNING l.id, l.interface_id) SELECT * FROM changed ORDER BY id`,
        [tenantId, json(changes.map(({ after }) => after))],
      );
      if (rows.length !== changes.length) throw retry();
      // As `updateLegs` records them: the INT in `record_id`, its legs in the payload.
      for (const interfaceId of new Set(rows.map((row) => row.interface_id))) {
        const legs = changes.filter(({ before }) => before.interface_id === interfaceId);
        log('interface_legs', interfaceId, 'update', legs.map(({ before }) => legSnapshot(before)), legs.map(({ before, after }) => legSnapshot({ ...before, ...after })));
      }
    };
    await updateLegs(plan.legs.filter(({ after }) => after.shared_leg_id));

    // A link leaves a private binding before the binding becomes shared (its key reads the binding's privacy).
    if (plan.links.removed.length) {
      await mg.query('DELETE FROM interface_connection_links WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, plan.links.removed.map((link) => link.id)]);
      for (const link of plan.links.removed) log('interface_connection_links', link.id, 'delete', link, null, linkParent(link, interfaceOf));
    }
    if (plan.links.moved.length) {
      const rows: LinkRow[] = await mg.query(
        `WITH changed AS (UPDATE interface_connection_links l SET interface_binding_id = NULL, shared_config_id = x.shared_config_id, updated_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, shared_config_id uuid)
          WHERE l.tenant_id = $1 AND l.id = x.id RETURNING l.*) SELECT * FROM changed ORDER BY id`,
        [tenantId, json(plan.links.moved.map(({ after }) => after))],
      );
      const before = new Map(plan.links.moved.map((move) => [move.before.id, move.before]));
      for (const row of rows) log('interface_connection_links', row.id, 'update', before.get(row.id), row, linkParent(row, interfaceOf));
    }
    const created = plan.bindings.filter(({ before }) => !before).map(({ after }) => after);
    const updated = plan.bindings.filter(({ before }) => before);
    const record = `source_instance_id uuid, target_instance_id uuid, shared_config_id uuid, shared_leg_id uuid, ${valueColumns}`;
    const fields = ['source_instance_id', 'target_instance_id', 'shared_config_id', 'shared_leg_id', ...storedFields];
    // The history shows the values of each binding as the screens do.
    const shown = new Map(plan.bindings.map(({ after }) => [after.id, storedValues(after)]));
    if (created.length) {
      // The technical columns are empty on the binding. Its status is local.
      const rows: BindingRow[] = await mg.query(
        `INSERT INTO interface_bindings (tenant_id, id, interface_id, interface_instance_id, environment, interface_leg_id, ${fields.join(', ')})
         SELECT $1, x.id, x.interface_id, x.interface_instance_id, x.environment, x.interface_leg_id, ${fields.map(storedValue).join(', ')}
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, interface_id uuid, interface_instance_id uuid, environment text, interface_leg_id uuid, ${record})
         RETURNING *`, [tenantId, json(created)],
      );
      for (const row of rows) log('interface_bindings', row.id, 'create', null, { ...row, ...shown.get(row.id) });
    }
    if (updated.length) {
      const changed = plan.configChange?.[1];
      const rows: BindingRow[] = changed
        // The bindings of a configuration changed above: dated, and on its deployments since the cascade.
        ? await mg.query(
          `WITH changed AS (UPDATE interface_bindings b SET updated_at = now()
             WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[]) AND b.shared_config_id = $3 AND b.source_instance_id = $4 AND b.target_instance_id = $5
            RETURNING b.*) SELECT * FROM changed ORDER BY id`,
          [tenantId, updated.map(({ after }) => after.id), changed.id, changed.source_instance_id, changed.target_instance_id])
        : await mg.query(
          `WITH changed AS (UPDATE interface_bindings b SET ${fields.map((field) => `${field} = ${storedValue(field)}`).join(', ')}, updated_at = now()
             FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, ${record})
            WHERE b.tenant_id = $1 AND b.id = x.id RETURNING b.*) SELECT * FROM changed ORDER BY id`,
          [tenantId, json(updated.map(({ after }) => Object.fromEntries(['id', ...fields].map((field) => [field, after[field] ?? null]))))]);
      if (rows.length !== updated.length) throw retry();
      const before = new Map(updated.map((change) => [change.before!.id, change.before]));
      for (const row of rows) log('interface_bindings', row.id, 'update', before.get(row.id), { ...row, ...shown.get(row.id) });
    }
    if (plan.links.created.length) {
      // A configuration's link, or copies of its links on the binding made private: the same connections, none created.
      const rows: LinkRow[] = await mg.query(
        `INSERT INTO interface_connection_links (tenant_id, id, connection_id, interface_binding_id, shared_config_id, notes)
         SELECT $1, x.id, x.connection_id, x.interface_binding_id, x.shared_config_id, x.notes
           FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, connection_id uuid, interface_binding_id uuid, shared_config_id uuid, notes text)
         RETURNING *`, [tenantId, json(plan.links.created)],
      );
      for (const row of rows) log('interface_connection_links', row.id, 'create', null, row, linkParent(row, interfaceOf));
    }
    await updateLegs(plan.legs.filter(({ after }) => !after.shared_leg_id));

    let cascaded: LinkRow[] = [];
    if (plan.deletedConfigs.length) {
      // Their links go with them (cascade), recorded here.
      const ids = plan.deletedConfigs.map((row) => row.id);
      cascaded = await mg.query(
        'SELECT * FROM interface_connection_links WHERE tenant_id = $1 AND shared_config_id = ANY($2::uuid[]) ORDER BY id', [tenantId, ids]);
      await mg.query('DELETE FROM interface_shared_configs WHERE tenant_id = $1 AND id = ANY($2::uuid[])', [tenantId, ids]);
      for (const link of cascaded) log('interface_connection_links', link.id, 'delete', link, null, linkParent(link, interfaceOf));
      for (const row of plan.deletedConfigs) log('interface_shared_configs', row.id, 'delete', row, null, origin(row.shared_leg_id));
    }
    if (plan.deletedDefinition) {
      await mg.query('DELETE FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2', [tenantId, plan.deletedDefinition.id]);
      log('interface_shared_legs', plan.deletedDefinition.id, 'delete', plan.deletedDefinition, null);
    }
    // The connections locked with their links: `derived` at a first link, `manual` again without any.
    const lost = [...plan.links.removed, ...cascaded].map((link) => link.connection_id);
    for (const row of await followConnectionRiskModes(mg, tenantId, plan.links.created, lost)) log('connections', row.id, 'update', row.before, row.after);
    await writeAuditLogs(mg, entries);
  }
}

/** The usages of the plan's shared resources, with the INTs and instances it takes to them or from them. */
function scopeOf(state: State, plan: Plan): InterfaceSharingScope {
  const interfaces = new Set(plan.scope.interfaces);
  const instances = new Set(plan.scope.instances);
  for (const leg of state.legs) if (leg.shared_leg_id && plan.scope.definitions.includes(leg.shared_leg_id)) interfaces.add(leg.interface_id);
  for (const row of state.instances.values()) if (interfaces.has(row.interface_id) && plan.scope.definitions.length) instances.add(row.id);
  for (const row of state.bindings) {
    if (row.shared_config_id && plan.scope.configurations.includes(row.shared_config_id) && row.interface_instance_id) instances.add(row.interface_instance_id);
  }
  const rows = [...instances].map((id) => state.instances.get(id)).filter((row): row is InstanceRow => !!row)
    .sort((a, b) => a.interface_id.localeCompare(b.interface_id) || a.id.localeCompare(b.id));
  for (const row of rows) interfaces.add(row.interface_id);
  const environments = [...new Set(rows.map((row) => row.environment))].sort();
  return {
    interface_ids: [...interfaces].sort(), interface_instances: rows.map(({ id, interface_id, environment }) => ({ id, interface_id, environment })),
    environments, interface_count: interfaces.size, interface_instance_count: rows.length, environment_count: environments.length,
  };
}
