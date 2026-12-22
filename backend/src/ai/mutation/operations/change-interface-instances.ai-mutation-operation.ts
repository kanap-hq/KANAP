import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { assertInterfaceWriter, interfaceNotFound, stable, type InterfaceInstanceChangePreview } from '../../../interface-bindings/interface-instance-commands.service';
import { normalizeBindingStatus } from '../../../interface-bindings/interface-bindings.service';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import { lockInterfaceWriteScope } from '../../../interfaces/interface-companies';
import { lockInterfaceInstances } from '../../../interfaces/interface-instance-write';
import { readEffectiveLegs } from '../../../interfaces/interface-usage-read';
import { ENVIRONMENTS } from '../../../interfaces/services/interfaces-base.service';
import { resolveOfferedCatalogCode } from '../../../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService, type CatalogLabel } from '../../../it-ops-settings/it-ops-settings.service';
import { catalogValueName, ENVIRONMENT_LABELS } from '../../ai-code-names';
import { aiDeploymentCardLabel } from '../../ai-deployment-read';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, deleteSharingLines, INTERFACE_LEG_TYPE_LABELS, interfaceChangeActionText, interfaceChangeCardText, interfaceChangeRefusalText,
  interfaceInstanceActionText, interfaceInstanceCardText, interfaceInstanceTitleText, orphanInstancesText, previewSummaryText, type InterfaceChangeAction, type InterfaceRefusalKind,
  INTERFACE_CARD_LABELS,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, canNameInterfaceConnections, instanceNameKey, interfaceChangeReader, pickAttachmentInstance, previewInterfaceChange,
  readAttachmentInstances, readAttachmentTitles, readDeploymentPieces, readInstanceFacts, readOrphanInstances, readRightInterfaceCard,
  readRiskModeReturns, resolveInterfaceDeployments, sharedInterfaceCard, staleInterfaceCard, storedInterfaceUsages,
  type InstanceFacts, type InstanceFactsBinding, type InstanceReadRights, type ResolvedDeployment,
} from '../ai-interface-change';
import type { InterfaceUsageReader } from '../../../interfaces/services/interfaces-base.service';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';

const TOOL = 'change_interface_instances';
const MAX_BINDINGS = 10;
const LEG_TYPES = ['extract', 'transform', 'load', 'direct'] as const;
const NO_BINDING = 'An instance is created with at least one binding: name a leg of the interface and its two deployments (source and target).';
const ACTIONS = ['create_instance', 'update_instance', 'delete_instance', 'create_binding', 'update_binding', 'delete_binding'] as const;
/** The fields of each action besides `action`, `interface` and `environment`: any other is refused, so the card is the whole request. */
const FIELDS: Record<typeof ACTIONS[number], string[]> = {
  create_instance: ['name', 'lifecycle', 'companies', 'bindings'], update_instance: ['instance', 'new_environment', 'name', 'companies'],
  delete_instance: ['instance'], create_binding: ['instance', 'leg', 'source', 'target'], update_binding: ['instance', 'leg', 'source', 'target', 'status', 'usage_number'],
  delete_binding: ['instance', 'leg'],
};
/** A binding of the sharing model is not changed here: `change_interface_sharing` attaches it, the Environments tab does the rest. */
const SHARED = (leg: string) => `The ${leg} binding of this instance uses a shared configuration or a shared leg: it is changed on the Environments tab `
  + 'of the interface; nothing was prepared.';

export const END = z.object({
  application: z.string().trim().min(1).describe('The application of this end: its APP-n reference or its exact name.'),
  environment: z.enum(ENVIRONMENTS).optional()
    .describe('The environment of the deployment. Left out: the environment of the instance. A QA instance on Prod deployments names prod here.'),
  deployment: z.string().trim().min(1).optional()
    .describe('The name or label of the deployment, only when the application has several in that environment.'),
  company: z.string().trim().min(1).optional()
    .describe('Or a company the deployment serves (COMP-n or name), when the person names it so; needs the right to read companies.'),
}).strict();

const BINDING = z.object({
  leg: z.enum(LEG_TYPES).describe('The leg of the interface, by its type.'),
  source: END.describe('The deployment the leg starts from.'),
  target: END.describe('The deployment the leg ends at.'),
}).strict();

export const ChangeInterfaceInstancesInputSchema = z.object({
  action: z.enum(ACTIONS).describe('create_instance: a new instance with its bindings. update_instance: its name or companies, or a separate change of attachment. '
    + 'delete_instance: the instance and its bindings. create_binding, update_binding, delete_binding: one binding of an existing instance, by its leg.'),
  interface: z.string().trim().min(1).describe('The interface: its INT-n reference or its exact name.'),
  environment: z.enum(ENVIRONMENTS).describe('The environment the instance belongs to (its attachment).'),
  new_environment: z.enum(ENVIRONMENTS).optional()
    .describe('update_instance only: move the instance to a different environment without changing any deployment. Use alone, without name, lifecycle or companies.'),
  instance: z.string().trim().min(1).optional()
    .describe('An existing instance, by its name or its title ("No name 2"), only when its environment has several.'),
  name: z.string().trim().min(1).max(200).nullable().optional()
    .describe('create_instance: its name, required when the environment already has an instance. update_instance: the new name; null removes it.'),
  lifecycle: z.string().trim().min(1).optional().describe('Initial status of new usages on creation only. Defaults to the status of the interface.'),
  companies: z.array(z.string().trim().min(1)).max(50).optional()
    .describe('Only when the person restricts the instance to some companies of the interface: their COMP-n references or names. '
      + 'update_instance: replaces the restriction; an empty list removes it.'),
  bindings: z.array(BINDING).max(MAX_BINDINGS).optional().describe(`create_instance: at least one, at most ${MAX_BINDINGS}: a leg and its two deployments each.`),
  status: z.string().trim().min(1).optional().describe('update_binding alone: new local status of this usage, including a shared treatment.'),
  usage_number: z.int().positive().optional().describe('For status changes, usage_number within the selected instance as returned by the interface detail.'),
  leg: z.enum(LEG_TYPES).optional().describe('create_binding, update_binding, delete_binding: the leg of the binding, by its type.'),
  source: END.optional().describe('create_binding: the deployment the leg starts from. update_binding: the new one, only when it changes.'),
  target: END.optional().describe('create_binding: the deployment the leg ends at. update_binding: the new one, only when it changes.'),
}).strict();

type ChangeInterfaceInstancesInput = z.infer<typeof ChangeInterfaceInstancesInputSchema>;

type CardBinding = { key: string; leg: string; source: ResolvedDeployment; target: ResolvedDeployment; cross: boolean; outside: boolean };
type Card = {
  interface_ref: string; interface_title: string; environment: string; name: string | null;
  lifecycle: CatalogLabel | null; lifecycle_code: string; companies: string[]; bindings: CardBinding[]; peers: number; same_name: boolean; confirm: boolean;
  /** Empty historical instances preserved by this change. */
  orphans?: Orphan[];
};
type Orphan = { id: string; environment: string; name: string | null; unnamed?: number };
type Pair = { source: ResolvedDeployment; target: ResolvedDeployment };
/** The card of a change of an existing instance; `titles` and `facts` are read again under the command's locks at the approval. */
type ChangeCard = {
  action: InterfaceChangeAction; interface_ref: string; interface_title: string; environment: string; instance_id: string;
  title: { name: string | null; unnamed?: number }; rights: InstanceReadRights; titles: Array<{ id: string; name: string | null; unnamed?: number }>;
  facts: InstanceFacts; name?: { from: string | null; to: string | null }; lifecycle?: { from: CatalogLabel; to: CatalogLabel };
  companies?: { from: string[]; to: string[] }; same_name: boolean; status: CatalogLabel | null;
  bindings: Array<{ key: string; leg: string; before: Pair | null; after: Pair | null; cross: boolean; outside: boolean }>; last: boolean; confirm: boolean;
  /** create_binding: the leg written, read again (still private, still the only one of its type). */
  usage?: { number: number; before: CatalogLabel | null; after: CatalogLabel };
  leg_id?: string; orphans: Orphan[]; manual: number; move?: ReturnType<typeof moveFacts>;
};
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other'; differences?: Array<{ key: string; before: Array<string | null> | null; after: Array<string | null> }> };
type CreateCommand = { interface_id: string; environment: string; name?: string; lifecycle?: string; bindings: Array<{ source_instance_id: string; target_instance_id: string }> };

@Injectable()
export class ChangeInterfaceInstancesAiMutationOperation implements AiMutationOperation<ChangeInterfaceInstancesInput> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to add, change or delete an instance of an interface (the interface in one environment), or to add, change or remove '
    + 'one of its bindings, as the Environments tab of the interface does. Requires explicit user approval before execution.';
  readonly inputSchema = ChangeInterfaceInstancesInputSchema;
  readonly inputSummary = {
    action: 'create_instance, update_instance, delete_instance, create_binding, update_binding or delete_binding.',
    interface: 'INT-n reference or exact name.',
    environment: 'The environment of the instance: prod, pre_prod, qa, test, dev or sandbox.',
    new_environment: 'update_instance only, the new attachment. environment is the current one. No other change at the same time.',
    instance: 'An existing instance by its name or title, only when the environment has several.',
    name: 'create_instance: required when the environment already has an instance. update_instance: the new name, null removes it.',
    lifecycle: 'Initial usage status on creation only. Defaults to the status of the interface.',
    companies: 'Only to restrict the instance to some companies of the interface.',
    bindings: `1 to ${MAX_BINDINGS}: leg (extract, transform, load, direct), source and target (application, optional environment, optional deployment name or label, or company).`,
    leg: 'The leg of a binding action, by its type.',
    status: 'update_binding only. Change the status of one usage without changing deployments or any other usage.',
    usage_number: 'For a status change on a repeated leg, the number from the current instance detail.',
    source: 'create_binding, update_binding: a deployment as in bindings.',
    target: 'create_binding, update_binding: a deployment as in bindings.',
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'interfaces',
    fields: ['interface_instance'],
    reversible: false,
    prompt_hint: 'Use `change_interface_instances` with `action` `create_instance` to add an instance to an interface ("ajoute une instance QA à INT-31"): '
      + 'the interface (INT-n or name), the environment of the instance, and at least one binding, a leg by its type and its two deployments, '
      + 'each by its application (APP-n or name), its environment only when it differs from the instance\'s (a QA instance using Prod deployments), '
      + 'and its deployment name or label, or a company it serves, only when the application has several there. Never ask the person for an id. '
      + 'A name is required when the environment already has an instance. The card shows the environment gaps its approval confirms. '
      + 'To move an instance, use `update_instance` with its current `environment` and a different `new_environment`, without other changes. '
      + 'Only the attachment changes. Never use this to change a deployment environment. '
      + '`update_instance` renames an instance, changes its companies; `delete_instance` deletes it with its bindings; '
      + '`create_binding`, `update_binding` and `delete_binding` add, change or remove the binding of one leg of an existing instance. '
      + 'An instance is named by its environment, and by its name or title ("No name 2") only when the environment has several. '
      + 'For a status change, use update_binding with status and the usage_number from the instance detail. '
      + 'This also works on shared bindings. All other changes to shared bindings stay on the Instances tab. The preview cannot be undone.',
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly records: AiBusinessRecordMutationSupportService,
    private readonly settings: ItOpsSettingsService,
    private readonly changes: InterfaceChangesService,
  ) {}

  resolveWriteFamily(): string {
    return 'interfaces';
  }

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: ChangeInterfaceInstancesInput): Promise<AiPreparedMutationPreview> {
    // The author as the commands check it (applications member, no restricted contributor), before any name is read.
    const reader = await interfaceChangeReader(this.policy, context);
    await assertInterfaceWriter(context.manager, reader);
    const extra = Object.keys(input).find((key) => !['action', 'interface', 'environment', ...FIELDS[input.action]].includes(key));
    if (extra) throw new BadRequestException(`${input.action} does not take ${extra}.`);
    return input.action === 'create_instance' ? this.createInstance(context, reader, input) : this.changeInstance(context, reader, input);
  }

  private async createInstance(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, input: ChangeInterfaceInstancesInput): Promise<AiPreparedMutationPreview> {
    const bindings = input.bindings ?? [];
    if (!bindings.length) throw new BadRequestException(NO_BINDING);
    // Companies are named to a person who reads them only: a restriction is refused before any name is looked up.
    if (input.companies?.length) await this.policy.assertEntityTypeReadAccess(context, 'companies', context.manager);
    const readsCompanies = await this.policy.canReadEntityType(context, 'companies', context.manager);
    const intf = await this.records.resolveRecordReference(context, 'interfaces', input.interface);
    const legs = await readEffectiveLegs(context.manager, context.tenantId, [intf.id]);
    const legIds = bindings.map(({ leg }) => {
      const found = legs.filter((row) => row.leg_type === leg);
      if (found.length === 1) return found[0].id;
      throw new BadRequestException(found.length
        ? `${intf.label} has ${found.length} ${leg} legs: add this binding on the Environments tab of the interface.`
        : `${intf.label} has no ${leg} leg; its legs: ${legs.map((row) => row.leg_type).join(', ') || 'none'}.`);
    });
    const ends = await resolveInterfaceDeployments(context, this.records, readsCompanies, bindings.flatMap((row) => [row.source, row.target]), input.environment);
    const peers = await readAttachmentInstances(context, intf.id, input.environment);
    if (peers.length && !input.name) {
      throw new BadRequestException(`${intf.label} already has ${peers.length} instance${peers.length === 1 ? '' : 's'} in ${input.environment}: `
        + 'give this one a name that tells it apart.');
    }
    const settings = await this.settings.getSettingsForWrite(context.tenantId, context.manager);
    const lifecycles = (settings.lifecycleStates || []) as CatalogLabel[];
    const lifecycle = input.lifecycle === undefined ? undefined
      : resolveOfferedCatalogCode(input.lifecycle, lifecycles, { what: 'lifecycle', list: 'lifecycleStates' });
    const companies = [];
    for (const ref of new Set(input.companies ?? [])) companies.push(await this.records.resolveRecordReference(context, 'companies', ref));

    const command = {
      operation: 'create_instance', interface_id: intf.id, environment: input.environment,
      ...(input.name ? { name: input.name } : {}), ...(lifecycle ? { lifecycle } : {}),
      ...(companies.length ? { company_ids: companies.map((row) => row.id) } : {}),
      bindings: legIds.map((legId, i) => ({ interface_leg_id: legId, status: lifecycle ?? intf.row.lifecycle, source_instance_id: ends[2 * i].id, target_instance_id: ends[2 * i + 1].id })),
    };
    // A blocker names the leg and the deployments as this person reads them (companies with the right only).
    const label = (end: ResolvedDeployment) => `${end.application} · ${aiDeploymentCardLabel(end, ENVIRONMENT_LABELS.en[end.environment] ?? end.environment, 'en')}`;
    const endOf = (key: string) => {
      const i = Number(key.split(':')[1]);
      return bindings[i] ? { step: `${bindings[i].leg} leg`, source: label(ends[2 * i]), target: label(ends[2 * i + 1]) } : null;
    };
    const preview = await previewInterfaceChange(this.changes, reader, context, command, endOf);
    const usages = new Map(preview.usages.map((row) => [row.id, row]));
    const code = lifecycle ?? String(intf.row.lifecycle ?? '');
    const card: Card = {
      interface_ref: intf.ref ?? intf.label, interface_title: intf.label, environment: input.environment, name: input.name ?? null,
      lifecycle: lifecycles.find((row) => row.code === code) ?? null, lifecycle_code: code,
      companies: companies.map((row) => String(row.row.name ?? row.label)),
      bindings: bindings.map((row, i) => {
        const usage = usages.get(`new:${i}`);
        return { key: `new:${i}`, leg: row.leg, source: ends[2 * i], target: ends[2 * i + 1],
          cross: usage?.cross_environment !== false, outside: usage?.outside_interface_instance_environment !== false };
      }),
      peers: peers.length,
      same_name: sameName(peers, input.name ?? null),
      confirm: preview.requires_confirmation,
      orphans: await readOrphanInstances(context, intf.id, null),
    };
    return {
      targetEntityType: 'interfaces',
      targetEntityId: intf.id,
      mutationInput: { command, fingerprint: preview.fingerprint },
      currentValues: { card, usages: storedInterfaceUsages(preview) },
    };
  }

  /**
   * A change of an existing instance (all actions but `create_instance`): the instance designated in its
   * attachment, read as the card says it (`readInstanceFacts`, with the person's rights), the command
   * of the Environments tab, and the server's preview. Nothing the server would take by default is
   * left unsaid: what an update leaves out stays as it is, a new binding's status is the card's.
   */
  private async changeInstance(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, input: ChangeInterfaceInstancesInput): Promise<AiPreparedMutationPreview> {
    const action = input.action as InterfaceChangeAction;
    const edit = input.name !== undefined || input.lifecycle !== undefined || input.companies !== undefined;
    if (input.new_environment && edit) throw new BadRequestException('Move the instance separately from changes to its name or companies.');
    if (input.new_environment === input.environment) throw new BadRequestException('The instance already belongs to that environment.');
    if (action === 'update_instance' && !input.new_environment && !edit) {
      throw new BadRequestException('Say what changes on the instance: its name or its companies.');
    }
    if (action !== 'update_instance' && action !== 'delete_instance' && !input.leg) throw new BadRequestException(`${action} names the leg of the binding (leg).`);
    // The restriction is said before and after: any change of it, even its removal, needs the right on companies.
    if (input.companies !== undefined) await this.policy.assertEntityTypeReadAccess(context, 'companies', context.manager);
    const rights: InstanceReadRights = {
      companies: await this.policy.canReadEntityType(context, 'companies', context.manager),
      connections: !input.new_environment && await canNameInterfaceConnections(this.policy, context, reader),
    };
    const intf = await this.records.resolveRecordReference(context, 'interfaces', input.interface);
    const titles = await readAttachmentTitles(context, intf.id, input.environment);
    const instance = pickAttachmentInstance(titles, input.instance, `${intf.label} in ${input.environment}`);
    const facts = await readInstanceFacts(context, intf.id, instance.id, rights, action === 'delete_instance');
    if (!facts) throw interfaceNotFound();
    if (action === 'update_instance' && !facts.bindings.length) {
      throw new BadRequestException('This instance has no binding: it is removed at the next write of the interface. Give it a binding first, '
        + 'or delete it; nothing was prepared.');
    }
    const settings = await this.settings.getSettingsForWrite(context.tenantId, context.manager);
    const lifecycles = (settings.lifecycleStates || []) as CatalogLabel[];
    const catalog = (code: string) => lifecycles.find((row) => row.code === code) ?? { code, label: code };
    const card: ChangeCard = {
      action, interface_ref: intf.ref ?? intf.label, interface_title: intf.label, environment: input.environment, instance_id: instance.id,
      title: { name: instance.name, ...(instance.unnamed === undefined ? {} : { unnamed: instance.unnamed }) }, rights, titles, facts,
      same_name: false, status: null, bindings: [], last: false, confirm: false, manual: 0,
      orphans: await readOrphanInstances(context, intf.id, action === 'update_instance' ? null : instance.id),
    };
    let command: Record<string, unknown> = { operation: action, interface_instance_id: instance.id, environment: input.environment };
    let binding: InstanceFactsBinding | undefined;
    let ends: ResolvedDeployment[] = [];
    if (input.new_environment) {
      command = { operation: 'reclassify_instance', interface_instance_id: instance.id, environment: input.new_environment };
    } else if (action === 'update_instance') {
      const companies = [];
      for (const ref of new Set(input.companies ?? [])) companies.push(await this.records.resolveRecordReference(context, 'companies', ref));
      // Only what changes is written and said; a request that changes nothing is refused.
      const name = input.name !== undefined && (input.name ?? null) !== instance.name;
      const restricted = !!input.companies && stable(companies.map((row) => row.id.toLowerCase()).sort()) !== stable([...facts.company_ids].sort());
      if (!name && !restricted) throw new BadRequestException('The instance already has this name and companies: nothing to change.');
      command = { ...command, ...(name ? { name: input.name } : {}),
        ...(restricted ? { company_ids: companies.map((row) => row.id) } : {}) };
      if (name) card.name = { from: instance.name, to: input.name ?? null };
      if (restricted) {
        card.companies = { from: facts.companies ?? [], to: companies.map((row) => String(row.row.name ?? row.label)).sort((a, b) => a.localeCompare(b)) };
      }
      card.same_name = name && !!input.name && titles.some((row) => row.id !== instance.id && instanceNameKey(row.name) === instanceNameKey(input.name));
    } else if (action === 'delete_instance') {
      command = { operation: action, interface_instance_id: instance.id };
    } else if (action === 'create_binding') {
      if (!input.source || !input.target) throw new BadRequestException('create_binding names the two deployments of the binding (source and target).');
      const legs = (await readEffectiveLegs(context.manager, context.tenantId, [intf.id])).filter((row) => row.leg_type === input.leg);
      if (legs.length !== 1) {
        throw new BadRequestException(legs.length ? `${intf.label} has ${legs.length} ${input.leg} legs: add this binding on the Environments tab of the interface.`
          : `${intf.label} has no ${input.leg} leg.`);
      }
      if (legs[0].shared_leg_id) throw new BadRequestException(SHARED(input.leg!));
      ends = await resolveInterfaceDeployments(context, this.records, rights.companies, [input.source, input.target], input.environment);
      command = { ...command, interface_leg_id: legs[0].id, source_instance_id: ends[0].id, target_instance_id: ends[1].id };
      card.leg_id = legs[0].id;
      // The status the command gives a new binding (`normalizeBindingStatus`), said on the card and read again at its approval.
      card.status = catalog(normalizeBindingStatus(undefined, settings));
    } else {
      if (input.usage_number && !input.status) throw new BadRequestException('usage_number requires a status change.');
      const own = facts.bindings.filter((row, i) => row.leg === input.leg && (!input.usage_number || i + 1 === input.usage_number));
      if (own.length !== 1) {
        throw new BadRequestException(own.length ? `This instance has ${own.length} ${input.leg} bindings: change them on the Environments tab of the interface.`
          : `This instance has no ${input.leg} binding; its bindings: ${facts.bindings.map((row) => row.leg).join(', ') || 'none'}.`);
      }
      binding = own[0];
      if (binding.shared && !input.status) throw new BadRequestException(SHARED(input.leg!));
      command = { operation: action, interface_binding_id: binding.id };
      if (input.status) {
        if (input.source || input.target) throw new BadRequestException('Change deployments separately from the usage status.');
        const status = resolveOfferedCatalogCode(input.status, lifecycles, { what: 'status', list: 'lifecycleStates' });
        if (binding.status === status) throw new BadRequestException('This usage already has that status.');
        card.usage = { number: facts.bindings.indexOf(binding) + 1, before: binding.status ? catalog(binding.status) : null, after: catalog(status) };
        command = { operation: 'edit_instance', change: { ...command, status } };
      } else if (action === 'update_binding') {
        if (!input.source && !input.target) throw new BadRequestException('update_binding names the new source or target deployment.');
        const resolved = await resolveInterfaceDeployments(context, this.records, rights.companies,
          [input.source, input.target].filter((end) => !!end) as Array<NonNullable<typeof input.source>>, input.environment);
        ends = [input.source ? resolved[0] : binding.source, input.target ? resolved[resolved.length - 1] : binding.target];
        if (ends[0].id === binding.source.id && ends[1].id === binding.target.id) throw new BadRequestException('The binding already uses these deployments: nothing to change.');
        command = { ...command, environment: input.environment,
          ...(input.source ? { source_instance_id: ends[0].id } : {}), ...(input.target ? { target_instance_id: ends[1].id } : {}) };
      }
    }
    const key = action === 'create_binding' ? 'new:0' : binding?.id ?? '';
    const label = (end: ResolvedDeployment) => `${end.application} · ${aiDeploymentCardLabel(end, ENVIRONMENT_LABELS.en[end.environment] ?? end.environment, 'en')}`;
    const endOf = (at: string) => {
      const stored = facts.bindings.find((row) => row.id === at);
      const pair = at === key && ends.length ? ends : stored ? [stored.source, stored.target] : null;
      return pair ? { step: `${stored?.leg ?? input.leg} leg`, source: label(pair[0]), target: label(pair[1]) } : null;
    };
    const preview = await previewInterfaceChange(this.changes, reader, context, command, endOf);
    const usage = preview.usages.find((row) => row.id === key);
    const gaps = { cross: usage?.cross_environment === true, outside: usage?.outside_interface_instance_environment === true };
    const pair = (row: { source: ResolvedDeployment; target: ResolvedDeployment }): Pair => ({ source: row.source, target: row.target });
    if (input.new_environment) {
      // A move targets an id, not its starting environment. Re-read the selection after the command acquired its locks.
      const current = await this.records.resolveRecordReference(context, 'interfaces', intf.id);
      const locked = [await readAttachmentTitles(context, intf.id, input.environment),
        await readInstanceFacts(context, intf.id, instance.id, rights), await readOrphanInstances(context, intf.id, null)];
      if (current.label !== intf.label || stable(locked) !== stable([titles, facts, card.orphans])) {
        throw new BadRequestException('The instance changed meanwhile: prepare the card again.');
      }
      card.move = moveFacts(preview);
      card.same_name = card.move.ambiguous;
      card.bindings = facts.bindings.map((row) => {
        const path = preview.usages.find((usage) => usage.id === row.id);
        return { key: row.id, leg: row.leg, before: pair(row), after: null,
          cross: path?.cross_environment === true, outside: path?.outside_interface_instance_environment === true };
      });
    } else if (action === 'delete_instance') {
      card.bindings = facts.bindings.map((row) => ({ key: row.id, leg: row.leg, before: pair(row), after: null, cross: false, outside: false }));
    } else if (action !== 'update_instance') {
      card.bindings = [{ key, leg: input.leg!, before: binding ? pair(binding) : null, after: ends.length ? { source: ends[0], target: ends[1] } : null,
        ...(action === 'delete_binding' ? { cross: false, outside: false } : gaps) }];
    }
    card.last = action === 'delete_binding' && facts.bindings.length === 1;
    card.manual = action === 'delete_instance' || action === 'delete_binding'
      ? await readRiskModeReturns(context, action === 'delete_instance' ? facts.bindings.map((row) => row.id) : [binding!.id]) : 0;
    card.confirm = preview.requires_confirmation;
    return {
      targetEntityType: 'interfaces',
      targetEntityId: intf.id,
      mutationInput: { command, fingerprint: preview.fingerprint },
      currentValues: { card, usages: storedInterfaceUsages(preview) },
    };
  }

  interfaceCardReads(preview: AiMutationPreview) {
    const card = preview.current_values?.card as Card | ChangeCard;
    const named = (end: ResolvedDeployment) => !end.alone && (end.shared || !!end.companies?.length);
    if (!('action' in card)) {
      return { applications: true, companies: !!card.companies.length || card.bindings.some((row) => named(row.source) || named(row.target)) };
    }
    const ends = card.bindings.flatMap((row) => [row.before, row.after]);
    const companies = !!card.companies || ends.some((pair) => pair && (named(pair.source) || named(pair.target)));
    const infrastructure = card.facts.bindings.some((row) => !!row.links && (card.action === 'delete_instance'
      || (card.action === 'delete_binding' && row.id === card.bindings[0]?.key)));
    return { applications: true, companies, infrastructure };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const env = (code: string | null) => (code ? ENVIRONMENT_LABELS[language][code] ?? code : '?');
    const environment = env(card.environment);
    const deployment = (end: ResolvedDeployment) => `${end.application} · ${aiDeploymentCardLabel(end, env(end.environment), language)}`;
    const change = card as unknown as ChangeCard;
    const legName = (key: string) => {
      const leg = card.bindings.find((row) => row.key === key)?.leg ?? change.facts?.bindings.find((row) => row.id === key)?.leg;
      return leg ? INTERFACE_LEG_TYPE_LABELS[language][leg] ?? leg : '?';
    };
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale'
      ? { kind: 'stale', differences: (refusal.differences ?? []).map((row) => ({
        step: legName(row.key), before: row.before ? row.before.map(env).join(' → ') : null, after: row.after.map(env).join(' → '),
      })) }
      : { kind: refusal.kind }) : undefined;
    if (change.action && (change.action as string) !== 'create_instance') return this.presentChange(preview, change, language, { env, deployment, errorMessage });
    const named = card.name ? ` "${card.name}"` : '';
    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending': summary = `Create the ${environment} instance${named} of ${card.interface_ref}.`; break;
      case 'executed': summary = `${environment} instance${named} created on ${card.interface_ref}.`; break;
      case 'rejected': summary = 'Interface instance preview was rejected.'; break;
      case 'expired': summary = 'Interface instance preview expired before approval.'; break;
      case 'failed': summary = preview.error_message || 'Interface instance preview failed.'; break;
    }
    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, interfaceInstanceActionText(language, environment, card.name, card.interface_ref),
        { errorMessage: preview.error_message });
    }
    const text = interfaceInstanceCardText(language, {
      environment, name: card.name,
      lifecycle: card.lifecycle ? catalogValueName('lifecycleStates', card.lifecycle, language) : null,
      companies: card.companies,
      bindings: card.bindings.map((row) => ({
        step: INTERFACE_LEG_TYPE_LABELS[language][row.leg] ?? row.leg, source: deployment(row.source), target: deployment(row.target),
        cross: row.cross, outside: row.outside,
      })),
      peers: card.peers, sameName: card.same_name, confirm: card.confirm,
    }) + (card.orphans?.length ? `\n\n${orphanInstancesText(language, card.orphans.map((row) => interfaceInstanceTitleText(language, env(row.environment), row)))}` : '');
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.interface_ref, title: card.interface_title },
      changes: { interface_instance: { label: INTERFACE_CARD_LABELS.instance[language], from: null, to: errorMessage && refusal?.kind === 'read_right' ? errorMessage : text, format: 'markdown' } },
      summary: errorMessage ?? summary,
      ...(errorMessage ? { errorMessage } : {}),
    };
  }

  private presentChange(preview: AiMutationPreview, card: ChangeCard, language: AiWriteLanguage, words: {
    env: (code: string | null) => string; deployment: (end: ResolvedDeployment) => string; errorMessage: string | undefined;
  }): AiMutationPreviewPresentation {
    const { env, deployment, errorMessage } = words;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const instance = interfaceInstanceTitleText(language, env(card.environment), card.title);
    const pair = (row: Pair | null) => (row ? { source: deployment(row.source), target: deployment(row.target) } : null);
    const value = (row: CatalogLabel) => catalogValueName('lifecycleStates', row, language) ?? row.code;
    const named = (code: string) => code.split(' → ').map(env).join(' → ');
    const removed = card.action === 'delete_instance' ? card.facts.bindings : card.action === 'delete_binding' ? card.facts.bindings.filter((row) => row.id === card.bindings[0]?.key) : [];
    const connections = removed.flatMap((row) => row.connections ?? []);
    const text = interfaceChangeCardText(language, {
      action: card.action, instance, ...(card.move ? { move: { ...card.move, from: env(card.environment), to: env(card.move.environment) } } : {}),
      ...(card.name ? { name: card.name } : {}), ...(card.companies ? { companies: card.companies } : {}),
      ...(card.lifecycle ? { lifecycle: { from: value(card.lifecycle.from), to: value(card.lifecycle.to) } } : {}),
      bindings: card.bindings.map((row) => ({ step: (INTERFACE_LEG_TYPE_LABELS[language][row.leg] ?? row.leg)
        + (card.usage ? ' #' + card.usage.number : ''), before: pair(row.before), after: pair(row.after),
        cross: row.cross, outside: row.outside, gap: card.move?.gaps.find((gap) => gap.id === row.key)?.change,
        production: !!card.move && card.move.environment !== 'prod' && [row.before?.source.environment, row.before?.target.environment].includes('prod') })),
      status: card.usage ? [card.usage.before ? value(card.usage.before) : '∅', value(card.usage.after)].join(' → ')
        : card.status ? value(card.status) : null,
      links: { count: removed.reduce((sum, row) => sum + row.links, 0), names: card.rights.connections ? connections : null },
      configs: card.action === 'delete_instance' ? deleteSharingLines(language, { instances: [], legs_unused: [],
        configs_kept: card.facts.configs_kept.map((row) => ({ ...row, environment: named(row.environment) })),
        configs_unused: card.facts.configs_unused.map((row) => ({ ...row, environment: named(row.environment) })) }, language === 'fr' ? ' : ' : ': ') : [],
      manual: card.manual ?? 0, orphans: (card.orphans ?? []).map((row) => interfaceInstanceTitleText(language, env(row.environment), row)),
      last: card.last, sameName: card.same_name, confirm: card.confirm,
    });
    const subject = card.move ? `${instance} → ${env(card.move.environment)}` : instance;
    const action = interfaceChangeActionText(language, card.action, subject, card.interface_ref);
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceChangeActionText(language, card.action, subject, card.interface_ref, true)}.`
          : preview.status === 'failed' ? preview.error_message || 'Interface instance preview failed.' : `Interface instance preview ${preview.status}.`);
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.interface_ref, title: card.interface_title },
      changes: { interface_instance: { label: INTERFACE_CARD_LABELS.instance[language], from: null, to: errorMessage && refusal?.kind === 'read_right' ? errorMessage : text, format: 'markdown' } },
      summary, ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const change = (preview.current_values?.card as { action?: string } | undefined)?.action;
    await applyInterfaceChange(this.changes, this.policy, context, preview, (reader) => (change && change !== 'create_instance'
      ? this.assertChangeHolds(context, reader, preview) : this.assertCardHolds(context, preview)));
  }

  /**
   * The card of a change, read again under the command's own locks in its order (the tenant's
   * settings, then applications, deployments, interface, instances, bindings and links): the
   * instances of the attachment as titled, the instance and its bindings as the card says them, and a
   * new binding's status. Any difference refuses before the command writes anything.
   */
  private async assertChangeHolds(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as ChangeCard;
    const command = preview.mutation_input?.command as Record<string, unknown>;
    const { manager, tenantId } = context;
    const interfaceId = String(preview.target_entity_id);
    await this.settings.lockSettingsForWrite(tenantId, manager);
    const deploymentIds = ['source_instance_id', 'target_instance_id'].flatMap((field) => (typeof command[field] === 'string' ? [command[field] as string] : []));
    if (!await lockInterfaceWriteScope(manager, tenantId, [interfaceId], { deploymentIds })) throw interfaceNotFound();
    await lockInterfaceInstances(manager, tenantId, [interfaceId], { occurrences: true });
    // The command stored is the card's (its ids), whatever wrote it.
    if (card.move || command.operation === 'reclassify_instance') {
      if (!card.move || stable(command) !== stable({ operation: 'reclassify_instance', interface_instance_id: card.instance_id, environment: card.move.environment })) {
        throw staleInterfaceCard();
      }
      const current = await this.records.resolveRecordReference(context, 'interfaces', interfaceId);
      const fresh = await this.changes.preview({ command }, reader, { manager }) as InterfaceInstanceChangePreview;
      if (current.label !== card.interface_title || stable(moveFacts(fresh)) !== stable(card.move)) throw staleInterfaceCard();
    }
    const own = card.bindings[0];
    if (card.usage || command.operation === 'edit_instance') {
      if (!card.usage || !own || card.facts.bindings[card.usage.number - 1]?.id !== own.key
        || stable(command) !== stable({ operation: 'edit_instance', change: {
          operation: 'update_binding', interface_binding_id: own.key, status: card.usage.after.code,
        } })) throw staleInterfaceCard();
      const current = await this.records.resolveRecordReference(context, 'interfaces', interfaceId);
      const settings = await this.settings.getSettingsForWrite(tenantId, manager);
      const offered = settings.lifecycleStates.find(row => row.code === card.usage!.after.code);
      if (current.label !== card.interface_title || stable(offered) !== stable(card.usage.after)) throw staleInterfaceCard();
    }
    const expected: Record<string, unknown> = { interface_instance_id: card.instance_id, interface_binding_id: own?.key, interface_leg_id: card.leg_id,
      source_instance_id: own?.after?.source.id, target_instance_id: own?.after?.target.id };
    if (Object.entries(expected).some(([field, value]) => field in command && command[field] !== value)) throw staleInterfaceCard();
    // The rights the card's names needed: companies it writes or names, connections it names.
    const { companies, infrastructure: connections } = this.interfaceCardReads(preview);
    const removed = card.action === 'delete_instance' ? card.facts.bindings : card.action === 'delete_binding' ? card.facts.bindings.filter((row) => row.id === own?.key) : [];
    if ((companies && !await this.policy.canReadEntityType(context, 'companies', manager))
        || (connections && !await canNameInterfaceConnections(this.policy, context))) throw readRightInterfaceCard();
    // The leg written: still private (else the Environments tab), still the only one of its type for a new binding.
    const legId = card.leg_id ?? (card.action === 'update_binding' ? card.facts.bindings.find((row) => row.id === own?.key)?.leg_id : undefined);
    if (legId && !card.usage) {
      const legs = await readEffectiveLegs(manager, tenantId, [interfaceId]);
      if (legs.find((row) => row.id === legId)?.shared_leg_id) throw sharedInterfaceCard();
      if (card.leg_id && legs.filter((row) => row.leg_type === own?.leg).length !== 1) throw staleInterfaceCard();
    }
    const titles = await readAttachmentTitles(context, interfaceId, card.environment);
    const facts = await readInstanceFacts(context, interfaceId, card.instance_id, card.rights, card.action === 'delete_instance');
    const status = card.status ? normalizeBindingStatus(undefined, await this.settings.getSettingsForWrite(tenantId, manager)) : null;
    const after = own?.after ? [own.after.source, own.after.target] : [];
    const pieces = after.length ? await readDeploymentPieces(context, after.map((end) => end.id), card.rights.companies) : [];
    const names: Array<{ name: string }> = card.companies ? await manager.query('SELECT name FROM companies WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [tenantId, command.company_ids ?? []]) : [];
    const orphans = await readOrphanInstances(context, interfaceId, card.action === 'update_instance' ? null : card.instance_id);
    const manual = removed.length ? await readRiskModeReturns(context, removed.map((row) => row.id)) : 0;
    if (stable([titles, facts, orphans, manual]) !== stable([card.titles, card.facts, card.orphans ?? [], card.manual ?? 0])
        || status !== (card.status?.code ?? null)
        || stable(pieces) !== stable(after.map(({ application: _application, ...rest }) => rest))
        || (card.companies && stable(names.map((row) => row.name).sort((a, b) => a.localeCompare(b))) !== stable(card.companies.to))) throw staleInterfaceCard();
  }

  /**
   * What the card shows that the server's fingerprint does not cover: the instances already in the
   * environment, a same name, and the interface's lifecycle when the command leaves it out. Read under
   * the command's own locks, in its order (the tenant's settings, then applications, deployments,
   * interface, instances, bindings and links), so they hold until the commit; the command takes them
   * again in the same transaction.
   */
  private async assertCardHolds(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as Card;
    const command = preview.mutation_input?.command as CreateCommand;
    const { manager, tenantId } = context;
    await this.settings.lockSettingsForWrite(tenantId, manager);
    const deploymentIds = command.bindings.flatMap((row) => [row.source_instance_id, row.target_instance_id]);
    if (!await lockInterfaceWriteScope(manager, tenantId, [command.interface_id], { deploymentIds })) throw interfaceNotFound();
    await lockInterfaceInstances(manager, tenantId, [command.interface_id], { occurrences: true });
    const peers = await readAttachmentInstances(context, command.interface_id, command.environment);
    const [intf] = await manager.query('SELECT lifecycle FROM interfaces WHERE tenant_id = $1 AND id = $2', [tenantId, command.interface_id]);
    if (peers.length !== card.peers || sameName(peers, card.name) !== card.same_name
        || (command.lifecycle === undefined && intf?.lifecycle !== card.lifecycle_code)) throw staleInterfaceCard();
    if (this.interfaceCardReads(preview).companies && !await this.policy.canReadEntityType(context, 'companies', manager)) throw readRightInterfaceCard();
    if (card.orphans && stable(await readOrphanInstances(context, command.interface_id, null)) !== stable(card.orphans)) throw staleInterfaceCard();
  }
}

function sameName(peers: Array<{ name: string | null }>, name: string | null): boolean {
  return !!name && peers.some((row) => instanceNameKey(row.name) === instanceNameKey(name));
}

/** The command owns the impact, including rule titles and path signals outside its timestamp fingerprint. */
function moveFacts(preview: InterfaceInstanceChangePreview) {
  if (preview.command.operation !== 'reclassify_instance' || !preview.mapping_rules) throw staleInterfaceCard();
  const signals = preview.signals.map((signal) => signal.code);
  return {
    environment: preview.command.environment,
    applicable: preview.mapping_rules.applicable.map((rule) => rule.title),
    inapplicable: preview.mapping_rules.inapplicable.map((rule) => rule.title),
    gaps: Object.values(preview.gaps).flat().map((gap) => ({ id: gap.binding_id, change: gap.change })),
    ambiguous: signals.includes('INTERFACE_INSTANCE_LABEL_AMBIGUOUS'),
    incomplete: signals.includes('INTERFACE_PATH_INCOMPLETE'),
    relay: signals.includes('INTERFACE_PATH_MISSING_RELAY'),
  };
}
