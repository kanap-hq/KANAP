import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { assertInterfaceWriter } from '../../../interface-bindings/interface-instance-commands.service';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import { readEffectiveLegs } from '../../../interfaces/interface-usage-read';
import { ENVIRONMENTS } from '../../../interfaces/services/interfaces-base.service';
import { resolveOfferedCatalogCode } from '../../../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService, type CatalogLabel } from '../../../it-ops-settings/it-ops-settings.service';
import { catalogValueName, ENVIRONMENT_LABELS } from '../../ai-code-names';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, INTERFACE_LEG_TYPE_LABELS, interfaceAllCompaniesText, interfaceChangeRefusalText, interfaceInstanceActionText,
  interfaceInstanceCardText, previewSummaryText, type InterfaceRefusalKind,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, assertInterfaceTargetModel, interfaceChangeReader, previewInterfaceChange, readAttachmentInstances,
  resolveInterfaceDeployments, storedInterfaceUsages, type ResolvedDeployment,
} from '../ai-interface-change';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';

const TOOL = 'change_interface_instances';
const MAX_BINDINGS = 10;
const LEG_TYPES = ['extract', 'transform', 'load', 'direct'] as const;
const NO_BINDING = 'An instance is created with at least one binding: name a leg of the interface and its two deployments (source and target).';

const END = z.object({
  application: z.string().trim().min(1).describe('The application of this end: its APP-n reference or its exact name.'),
  environment: z.enum(ENVIRONMENTS).optional()
    .describe('The environment of the deployment. Left out: the environment of the instance. A QA instance on Prod deployments names prod here.'),
  deployment: z.string().trim().min(1).optional().describe('The name of the deployment, only when the application has several in that environment.'),
}).strict();

const BINDING = z.object({
  leg: z.enum(LEG_TYPES).describe('The leg of the interface, by its type.'),
  source: END.describe('The deployment the leg starts from.'),
  target: END.describe('The deployment the leg ends at.'),
}).strict();

/** One action today; the next ones (update and delete an instance, its bindings) join `action`. */
export const ChangeInterfaceInstancesInputSchema = z.object({
  action: z.enum(['create_instance']).describe('create_instance: a new instance of the interface with its bindings.'),
  interface: z.string().trim().min(1).describe('The interface: its INT-n reference or its exact name.'),
  environment: z.enum(ENVIRONMENTS).describe('The environment the instance belongs to (its attachment).'),
  name: z.string().trim().min(1).max(200).optional().describe('The name of the instance; required when the environment already has an instance.'),
  lifecycle: z.string().trim().min(1).optional().describe('Its lifecycle, a value of the settings. Left out: the lifecycle of the interface.'),
  companies: z.array(z.string().trim().min(1)).max(50).optional()
    .describe('Only when the person restricts the instance to some companies of the interface: their COMP-n references or names.'),
  bindings: z.array(BINDING).max(MAX_BINDINGS).optional().describe(`At least one, at most ${MAX_BINDINGS}: a leg and its two deployments each.`),
}).strict();

type ChangeInterfaceInstancesInput = z.infer<typeof ChangeInterfaceInstancesInputSchema>;

type CardBinding = { key: string; leg: string; source: ResolvedDeployment; target: ResolvedDeployment; cross: boolean; outside: boolean };
type Card = {
  interface_ref: string; interface_title: string; environment: string; name: string | null; lifecycle: CatalogLabel | null;
  companies: string[]; bindings: CardBinding[]; peers: number; same_name: boolean; confirm: boolean;
};
type StoredRefusal = { kind: 'stale' | InterfaceRefusalKind | 'other'; differences?: Array<{ key: string; before: Array<string | null> | null; after: Array<string | null> }> };

const nameKey = (value: string | null | undefined) => value?.trim().toLowerCase() ?? '';

@Injectable()
export class ChangeInterfaceInstancesAiMutationOperation implements AiMutationOperation<ChangeInterfaceInstancesInput> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to add an instance to an interface (its flow in one environment) with its bindings, as the Environments tab of the interface does. '
    + 'An instance is created with at least one binding. Requires explicit user approval before execution.';
  readonly inputSchema = ChangeInterfaceInstancesInputSchema;
  readonly inputSummary = {
    action: 'create_instance.',
    interface: 'INT-n reference or exact name.',
    environment: 'The environment of the instance: prod, pre_prod, qa, test, dev or sandbox.',
    name: 'Required when the environment already has an instance.',
    lifecycle: 'A lifecycle of the settings; left out, the interface\'s.',
    companies: 'Only to restrict the instance to some companies of the interface.',
    bindings: `1 to ${MAX_BINDINGS}: leg (extract, transform, load, direct), source and target (application, optional environment, optional deployment name).`,
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'interfaces',
    fields: ['interface_instance'],
    reversible: false,
    prompt_hint: 'Use `change_interface_instances` with `action` `create_instance` to add an instance to an interface ("ajoute une instance QA à INT-31"): '
      + 'the interface (INT-n or name), the environment of the instance, and at least one binding, a leg by its type and its two deployments, '
      + 'each by its application (APP-n or name), its environment only when it differs from the instance\'s (a QA instance using Prod deployments), '
      + 'and its deployment name only when the application has several there. Never ask the person for an id. '
      + 'A name is required when the environment already has an instance. The card shows the environment gaps its approval confirms. '
      + 'The preview cannot be undone. Renaming or deleting an instance and changing its bindings stay on the Environments tab for now.',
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
    assertInterfaceTargetModel();
    // The author as the commands check it (applications member, no restricted contributor), before any name is read.
    const reader = await interfaceChangeReader(this.policy, context);
    await assertInterfaceWriter(context.manager, reader);
    const bindings = input.bindings ?? [];
    if (!bindings.length) throw new BadRequestException(NO_BINDING);
    const intf = await this.records.resolveRecordReference(context, 'interfaces', input.interface);
    const legs = await readEffectiveLegs(context.manager, context.tenantId, [intf.id]);
    const legIds = bindings.map(({ leg }) => {
      const found = legs.filter((row) => row.leg_type === leg);
      if (found.length === 1) return found[0].id;
      throw new BadRequestException(found.length
        ? `${intf.label} has ${found.length} ${leg} legs: add this binding on the Environments tab of the interface.`
        : `${intf.label} has no ${leg} leg; its legs: ${legs.map((row) => row.leg_type).join(', ') || 'none'}.`);
    });
    const ends = await resolveInterfaceDeployments(context, this.records, bindings.flatMap((row) => [row.source, row.target]), input.environment);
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
      bindings: legIds.map((legId, i) => ({ interface_leg_id: legId, source_instance_id: ends[2 * i].id, target_instance_id: ends[2 * i + 1].id })),
    };
    const legOf = (key: string) => bindings[Number(key.split(':')[1])]?.leg ?? null;
    const preview = await previewInterfaceChange(this.changes, reader, context, command, (key) => (legOf(key) ? `${legOf(key)} leg` : null));
    const usages = new Map(preview.usages.map((row) => [row.id, row]));
    const code = lifecycle ?? String(intf.row.lifecycle ?? '');
    const card: Card = {
      interface_ref: intf.ref ?? intf.label, interface_title: intf.label, environment: input.environment, name: input.name ?? null,
      lifecycle: lifecycles.find((row) => row.code === code) ?? null,
      companies: companies.map((row) => String(row.row.name ?? row.label)),
      bindings: bindings.map((row, i) => {
        const usage = usages.get(`new:${i}`);
        return { key: `new:${i}`, leg: row.leg, source: ends[2 * i], target: ends[2 * i + 1],
          cross: usage?.cross_environment !== false, outside: usage?.outside_interface_instance_environment !== false };
      }),
      peers: peers.length,
      same_name: peers.some((row) => nameKey(row.name) === nameKey(input.name)),
      confirm: preview.requires_confirmation,
    };
    return {
      targetEntityType: 'interfaces',
      targetEntityId: intf.id,
      mutationInput: { command, fingerprint: preview.fingerprint },
      currentValues: { card, usages: storedInterfaceUsages(preview) },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const env = (code: string | null) => (code ? ENVIRONMENT_LABELS[language][code] ?? code : '?');
    const environment = env(card.environment);
    const deployment = (end: ResolvedDeployment) => [end.application, env(end.environment), end.name,
      end.alone ? null : end.companies?.join(', ') ?? interfaceAllCompaniesText(language)].filter(Boolean).join(' · ');
    const legName = (key: string) => {
      const leg = card.bindings.find((row) => row.key === key)?.leg;
      return leg ? INTERFACE_LEG_TYPE_LABELS[language][leg] ?? leg : key;
    };
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale'
      ? { kind: 'stale', differences: (refusal.differences ?? []).map((row) => ({
        step: legName(row.key), before: row.before ? row.before.map(env).join(' → ') : null, after: row.after.map(env).join(' → '),
      })) }
      : { kind: refusal.kind }) : undefined;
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
    });
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.interface_ref, title: card.interface_title },
      changes: { interface_instance: { label: 'Interface instance', from: null, to: text, format: 'markdown' } },
      summary: errorMessage ?? summary,
      ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    // Read again at the approval: the switch may be off, or the right gone, since the card.
    assertInterfaceTargetModel();
    await this.policy.assertWriteAccess(context, 'applications', context.manager, { level: 'member' });
    await applyInterfaceChange(this.changes, await interfaceChangeReader(this.policy, context), context, preview);
  }
}
