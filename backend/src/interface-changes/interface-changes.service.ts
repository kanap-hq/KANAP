import { editFlow, editSettings, readFlow, removeLeg } from '../interfaces/interface-flow-editor';
import { editMessage } from '../interfaces/interface-message-change';
import { InterfaceMappingsService } from '../interfaces/services/interface-mappings.service';
import { editMapping } from '../interfaces/interface-mapping-change';
import { flowEdit, instanceEdit, legRemoval, mappingEdit, messageEdit, settingsEdit } from '../interfaces/interface-editor-command';
import { IsolatedInterfaceEditor } from '../interfaces/isolated-interface-editor';
import { Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AppInstancesService, type DeploymentEnvironmentCommand } from '../app-instances/app-instances.service';
import type { AuditSourceOptions } from '../audit/audit.service';
import { UUID_RE } from '../common/relations/relation-target';
import {
  InterfaceInstanceCommandsService, assertInterfaceWriter, instanceNotFound, invalid, type InterfaceInstanceCommand,
} from '../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService, type InterfaceSharingCommand } from '../interface-bindings/interface-sharing-commands.service';
import { InterfaceRouteChangeService } from '../interfaces/interface-route-change';
import type { InterfacePath } from '../interfaces/interface-usage-read';
import { ENVIRONMENTS, usageResponse, type InterfaceUsageReader } from '../interfaces/services/interfaces-base.service';
import { InterfaceSeriesService, type InterfaceSeriesCommand } from '../interface-series/interface-series.service';

function instanceResponse(path: InterfacePath | null) {
  return path && { ...path, usages: path.usages.map(usageResponse) };
}


type Family = 'editor' | 'instance' | 'sharing' | 'route' | 'deployment' | 'series';
type Operation = 'edit_instance' | 'edit_message' | 'edit_flow' | 'edit_mapping' | InterfaceInstanceCommand['operation'] | InterfaceSharingCommand['operation']
  | DeploymentEnvironmentCommand['operation'] | 'change_interface_route' | InterfaceSeriesCommand['operation'];

/** The service of each operation. Typed on the commands' own unions: an operation added or removed there fails to compile here. */
const FAMILIES: Record<Operation, Family> = {
  edit_instance: 'editor', edit_message: 'editor', edit_flow: 'editor', edit_mapping: 'editor',
  create_instance: 'instance', update_instance: 'instance', delete_instance: 'instance', reclassify_instance: 'instance',
  create_binding: 'instance', create_bindings: 'instance', update_binding: 'instance', update_bindings: 'instance', delete_binding: 'instance',
  create_shared_leg: 'sharing', create_shared_config: 'sharing', promote_leg: 'sharing', attach_leg: 'sharing',
  promote_binding: 'sharing', attach_binding: 'sharing', detach_binding: 'sharing', detach_leg: 'sharing', delete_shared_config: 'sharing',
  delete_shared_leg: 'sharing', update_shared_leg: 'sharing', update_shared_config: 'sharing',
  create_shared_link: 'sharing', delete_shared_link: 'sharing',
  change_interface_route: 'route',
  change_deployment_environment: 'deployment',
  create_interface_series: 'series',
};

export type InterfaceChangeOptions = { manager: EntityManager; audit?: AuditSourceOptions };

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function fingerprintOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid('fingerprint');
  return value;
}

/**
 * `{ command, fingerprint?, idempotency_key? }`: a command with a known operation, a fingerprint as
 * text; the key belongs to a series alone.
 */
function envelope(body: unknown): { command: Record<string, unknown>; family: Family; fingerprint: string | null; idempotencyKey: unknown } {
  if (!isObject(body)) throw invalid('command');
  const extra = Object.keys(body).find((key) => key !== 'command' && key !== 'fingerprint' && key !== 'idempotency_key');
  if (extra) throw invalid(extra);
  const { command } = body;
  if (!isObject(command)) throw invalid('command');
  const { operation } = command;
  if (typeof operation !== 'string' || !Object.hasOwn(FAMILIES, operation)) throw invalid('operation');
  const family = FAMILIES[operation as Operation];
  if (body.idempotency_key !== undefined && family !== 'series') throw invalid('idempotency_key');
  return { command, family, fingerprint: fingerprintOf(body.fingerprint), idempotencyKey: body.idempotency_key };
}

/** The body of an instance route, an object: the command's fields, less those the path gives, and the fingerprint. */
function routeBody(body: unknown, fromPath: string[]): { fields: Record<string, unknown>; fingerprint: string | null } {
  if (!isObject(body)) throw invalid('command');
  const { fingerprint, ...fields } = body;
  const named = ['operation', ...fromPath].find((key) => key in fields);
  if (named) throw invalid(named);
  return { fields, fingerprint: fingerprintOf(fingerprint) };
}

/**
 * The routes of the interface commands. `preview` and `apply` hand a command to the service of its
 * operation and answer what it answers: its preview, its result, its refusals (400 blockers, 409
 * confirmation, stale preview or retry) unchanged. The instance routes build the command of an
 * instance from its path and body. The services check the author, lock, read and decide.
 */
@Injectable()
export class InterfaceChangesService {
  constructor(
    private readonly instances: InterfaceInstanceCommandsService,
    private readonly sharing: InterfaceSharingCommandsService,
    private readonly route: InterfaceRouteChangeService,
    private readonly deployments: AppInstancesService,
    private readonly series: InterfaceSeriesService,
    private readonly editor: IsolatedInterfaceEditor,
    @Optional() private readonly mappings?: InterfaceMappingsService,
  ) {}

  async flow(id: string, actor: InterfaceUsageReader, opts: InterfaceChangeOptions) {
    return readFlow(opts.manager, actor, id);
  }

  instanceEditor(id: string, actor: InterfaceUsageReader, opts: InterfaceChangeOptions) {
    return this.instances.editor(id, actor, opts.manager);
  }

  private async edit(command: Record<string, unknown>, actor: InterfaceUsageReader, opts: InterfaceChangeOptions, fingerprint?: string) {
    const mg = opts.manager;
    if (command.operation === 'edit_instance') {
      const parsed = instanceEdit.safeParse(command);
      if (!parsed.success || fingerprint === '') throw invalid('command');
      const { change, sources, scope } = parsed.data;
      const options = { ...opts, treatments: true, fingerprint };
      if (typeof change.operation === 'string' && Object.hasOwn(FAMILIES, change.operation)
          && FAMILIES[change.operation as Operation] === 'sharing') {
        if (sources.length || scope) throw invalid('sources');
        return fingerprint === undefined ? this.sharing.preview(change, actor, options) : this.sharing.apply(change, actor, options);
      }
      const occurrence = { ...options, occurrences: { sources, scope } };
      return fingerprint === undefined ? this.instances.preview(change, actor, occurrence)
        : this.instances.apply(change, actor, occurrence).then(instanceResponse);
    }
    if (command.operation === 'edit_flow') {
      if ('settings' in command) {
        const parsed = settingsEdit.safeParse(command);
        if (!parsed.success) throw invalid('command');
        return editSettings(mg, actor, parsed.data, this.editor.settings, fingerprint);
      }
      if ('remove' in command) {
        const parsed = legRemoval.safeParse(command);
        if (!parsed.success) throw invalid('command');
        return removeLeg(mg, actor, parsed.data, fingerprint);
      }
      const flow = flowEdit.safeParse(command);
      if (!flow.success) throw invalid('command');
      return editFlow(mg, actor, flow.data, this.editor.settings, fingerprint);
    }
    if (command.operation === 'edit_message') {
      const parsed = messageEdit.safeParse(command);
      if (!parsed.success || !this.mappings) throw invalid('command');
      return editMessage(mg, actor, this.mappings, parsed.data, fingerprint);
    }
    const mapping = mappingEdit.safeParse(command);
    if (!mapping.success) throw invalid('command');
    return editMapping(mg, actor, mapping.data, fingerprint);
  }

  preview(body: unknown, actor: InterfaceUsageReader, opts: InterfaceChangeOptions): Promise<unknown> {
    const { command, family } = envelope(body);
    const manager = { manager: opts.manager };
    switch (family) {
      case 'editor': return this.edit(command, actor, opts);
      case 'instance': return this.instances.preview(command, actor, manager);
      case 'sharing': return this.sharing.preview(command, actor, manager);
      case 'route': return this.route.preview(withoutOperation(command), actor, manager);
      case 'deployment': return this.deployments.previewEnvironmentChange(command, actor, manager);
      case 'series': return this.series.preview(command, actor, opts);
    }
  }

  apply(body: unknown, actor: InterfaceUsageReader, opts: InterfaceChangeOptions): Promise<unknown> {
    const { command, family, fingerprint, idempotencyKey } = envelope(body);
    const options = { ...opts, fingerprint };
    switch (family) {
      case 'editor': return this.edit(command, actor, opts, fingerprint ?? '');
      case 'instance': return this.instances.apply(command, actor, options).then(instanceResponse);
      case 'sharing': return this.sharing.apply(command, actor, options);
      case 'route': return this.route.apply(withoutOperation(command), actor, options);
      case 'deployment': return this.deployments.applyEnvironmentChange(command, actor, options);
      case 'series': return this.series.apply(command, actor, { ...options, idempotencyKey });
    }
  }

  /** `POST /interfaces/:id/instances`: `create_instance` on the INT of the path. */
  createInstance(interfaceId: string, body: unknown, actor: InterfaceUsageReader, opts: InterfaceChangeOptions) {
    const { fields, fingerprint } = routeBody(body, ['interface_id']);
    return this.instances.apply({ ...fields, operation: 'create_instance', interface_id: interfaceId }, actor, { ...opts, fingerprint }).then(instanceResponse);
  }

  /**
   * `PATCH /interfaces/:id/instances/:instanceId`: `reclassify_instance` when the body names another
   * environment than the instance's (and nothing else), `update_instance` otherwise.
   */
  async updateInstance(interfaceId: string, instanceId: string, body: unknown, actor: InterfaceUsageReader, opts: InterfaceChangeOptions) {
    const { fields, fingerprint } = routeBody(body, ['interface_instance_id']);
    // The environment first, read as both commands read it: a catalog value, exactly.
    const environment = Object.hasOwn(fields, 'environment');
    if (environment && !(ENVIRONMENTS as readonly unknown[]).includes(fields.environment)) throw invalid('environment');
    const instance = await this.instanceOf(interfaceId, instanceId, actor, opts.manager);
    const reclassify = environment && fields.environment !== instance.environment;
    const other = Object.keys(fields).find((key) => key !== 'environment');
    if (reclassify && other) throw invalid(other);
    const command = reclassify
      ? { operation: 'reclassify_instance', interface_instance_id: instance.id, environment: fields.environment }
      : { ...fields, operation: 'update_instance', interface_instance_id: instance.id };
    return this.instances.apply(command, actor, { ...opts, fingerprint }).then(instanceResponse);
  }

  /** `DELETE /interfaces/:id/instances/:instanceId`: `delete_instance`. */
  async deleteInstance(interfaceId: string, instanceId: string, fingerprint: unknown, actor: InterfaceUsageReader, opts: InterfaceChangeOptions) {
    const instance = await this.instanceOf(interfaceId, instanceId, actor, opts.manager);
    return this.instances.apply({ operation: 'delete_instance', interface_instance_id: instance.id }, actor, { ...opts, fingerprint: fingerprintOf(fingerprint) }).then(instanceResponse);
  }

  /** The instance of the path, under the INT of the path: 404 otherwise. The author is checked first, so a refusal says nothing of the instance. */
  private async instanceOf(interfaceId: string, instanceId: string, actor: InterfaceUsageReader, manager: EntityManager) {
    await assertInterfaceWriter(manager, actor);
    if (!UUID_RE.test(interfaceId) || !UUID_RE.test(instanceId)) throw instanceNotFound();
    const [row]: Array<{ id: string; environment: string }> = await manager.query(
      'SELECT id, environment FROM interface_instances WHERE tenant_id = $1 AND id = $2 AND interface_id = $3',
      [actor.tenantId, instanceId.toLowerCase(), interfaceId.toLowerCase()],
    );
    if (!row) throw instanceNotFound();
    return row;
  }
}

/** The route change command has no `operation`: the envelope names it. */
function withoutOperation({ operation: _operation, ...command }: Record<string, unknown>): Record<string, unknown> {
  return command;
}
