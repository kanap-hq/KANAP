import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { moduleRightRequired } from '../../../auth/module-right-required';
import { hasLevel } from '../../../common/relations/relations-access';
import { normalizeBindingText } from '../../../interface-bindings/interface-bindings.service';
import { assertInterfaceWriter, stable } from '../../../interface-bindings/interface-instance-commands.service';
import type { InterfaceSharingChangePreview } from '../../../interface-bindings/interface-sharing-commands.service';
import { LEG_PROPERTIES } from '../../../interface-bindings/interface-sharing-rule';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import type { InterfaceUsageReader } from '../../../interfaces/services/interfaces-base.service';
import { offeredCatalogList, resolveOfferedCatalogCode } from '../../../it-ops-settings/catalog-resolve';
import { catalogLabelsOf, ItOpsSettingsService, type CatalogLabel, type ItOpsSettings } from '../../../it-ops-settings/it-ops-settings.service';
import { catalogValueName, ENVIRONMENT_LABELS, type AiCatalogListName } from '../../ai-code-names';
import { aiDeploymentCardLabel } from '../../ai-deployment-read';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, INTERFACE_CHANGE_REFUSED_MESSAGE, INTERFACE_LEG_TYPE_LABELS, interfaceChangeRefusalText, interfaceSharedDefinitionActionText, interfaceSharedDefinitionCardText,
  interfaceSharingFieldText, previewSummaryText, type InterfaceRefusalKind, type InterfaceSharedDefinitionAction,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, assertInterfaceTargetModel, interfaceChangeReader, interfaceReferenceOrder, previewInterfaceChange, readCardDeployments, readRightInterfaceCard,
  readRiskModeReturns, staleInterfaceCard, type ResolvedDeployment,
} from '../ai-interface-change';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview, AiPreviewExecutionRefusal } from '../ai-mutation-operation.types';

const TOOL = 'change_interface_shared_definition';
const ACTIONS = ['create_shared_leg', 'update_shared_leg', 'delete_shared_leg'] as const;
/** The fields of each action besides `action` and `middleware`: any other is refused, so the card is the whole request. */
const FIELDS: Record<InterfaceSharedDefinitionAction, string[]> = {
  create_shared_leg: ['name', 'leg', 'application', 'trigger_type', 'integration_pattern', 'data_format', 'job_name'],
  update_shared_leg: ['half_interface', 'leg', 'name', 'trigger_type', 'integration_pattern', 'data_format', 'job_name'],
  delete_shared_leg: ['half_interface', 'leg'],
};
/** The catalog lists of a half-interface's properties, as the command resolves them (`LEG_CATALOGS`). */
const CATALOGS: Record<string, [AiCatalogListName & keyof ItOpsSettings, string]> = {
  trigger_type: ['interfaceTriggerTypes', 'trigger type'], integration_pattern: ['interfacePatterns', 'integration pattern'], data_format: ['interfaceFormats', 'data format'],
};
/** Interfaces and configurations named on a card; the rest are counted. */
const NAMED = 10;
const FIXED_APPLICATIONS = 'The type and the applications of a half-interface are not changed for all: create another half-interface with them, then '
  + 'attach the legs to it; nothing was prepared.';

const catalogValue = z.string().trim().min(1).max(200);
export const ChangeInterfaceSharedDefinitionInputSchema = z.object({
  action: z.enum(ACTIONS).describe('create_shared_leg: a new half-interface, attached to no leg. update_shared_leg: change a half-interface for every '
    + 'interface that uses it (its name and four values; never its type or applications). delete_shared_leg: delete a half-interface no interface uses.'),
  middleware: z.string().trim().min(1).describe('The middleware application of the half-interface: its APP-n reference or exact name.'),
  half_interface: z.string().trim().min(1).optional().describe('update_shared_leg, delete_shared_leg: the half-interface by its exact name.'),
  leg: z.enum(['extract', 'load']).optional()
    .describe('create_shared_leg: its type. update_shared_leg, delete_shared_leg: its type, only when two half-interfaces of the middleware have that name.'),
  name: z.string().trim().min(1).max(200).optional().describe('create_shared_leg: its name. update_shared_leg: its new name.'),
  application: z.string().trim().min(1).optional().describe('create_shared_leg: the business application (APP-n or exact name): the source of an extract, the target of a load.'),
  trigger_type: catalogValue.optional().describe('The trigger type, by its code or name in the settings; required to create.'),
  integration_pattern: catalogValue.optional().describe('The integration pattern, by its code or name in the settings; required to create.'),
  data_format: catalogValue.optional().describe('The data format, by its code or name in the settings; required to create.'),
  job_name: z.string().trim().max(200).nullable().optional().describe('The job name; null or empty clears it.'),
}).strict();

type Input = z.infer<typeof ChangeInterfaceSharedDefinitionInputSchema>;
type Rights = { companies: boolean; connections: boolean };
/** A value as a card names it: a catalog value (named in each language) or a text; null when empty. */
type Value = { list?: AiCatalogListName; code?: string; label: string; translations?: CatalogLabel['translations'] } | null;
/** What a card shows beyond its command, read at the card and again under the command's locks at its approval. */
type Facts = {
  definition: { name: string; leg: string; application: string; middleware: string; values: Array<{ field: string; value: Value }> };
  scope: { interfaces: number; instances: number; environments: number; names: string[] }; confirm: boolean;
  differences?: Array<{ field: string; before: Value; after: Value }>;
  configs?: { total: number; rows: Array<{ source: ResolvedDeployment | null; target: ResolvedDeployment | null }> };
  links?: { count: number; names: string[] | null }; manual?: number;
  /** create: the half-interfaces of its name (without case), type and middleware, which the tool could no longer tell apart. */
  homonyms?: number;
};
/** The ids and values a card is about; the command written is rebuilt from them at the approval. */
type Base = {
  action: InterfaceSharedDefinitionAction; middleware_id: string; definition_id?: string; application_id?: string; leg?: 'extract' | 'load';
  values: Record<string, string | null>;
};
type Card = Base & { middleware_ref: string; middleware_title: string; rights: Rights; facts: Facts };
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other' };

@Injectable()
export class ChangeInterfaceSharedDefinitionAiMutationOperation implements AiMutationOperation<Input> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to create, change or delete a half-interface (a leg definition shared between interfaces) for every interface '
    + 'that uses it, as the Legs tab of its middleware does. Requires explicit user approval before execution.';
  readonly inputSchema = ChangeInterfaceSharedDefinitionInputSchema;
  readonly inputSummary = {
    action: 'create_shared_leg, update_shared_leg or delete_shared_leg.',
    middleware: 'APP-n reference or exact name of its middleware.',
    half_interface: 'update, delete: its exact name.',
    leg: 'create: extract or load; update, delete: only when two half-interfaces of the middleware share the name.',
    name: 'create: its name; update: its new name.',
    application: 'create: the business application.',
    trigger_type: 'code or name from the settings.',
    integration_pattern: 'code or name from the settings.',
    data_format: 'code or name from the settings.',
    job_name: 'text, null clears it.',
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'interfaces',
    fields: ['interface_shared_definition'],
    reversible: false,
    prompt_hint: 'Use `change_interface_shared_definition` for a half-interface itself, which changes every interface that uses it ("crée la demi-interface '
      + 'X via APP-2", "renomme la demi-interface X", "supprime la demi-interface X"): name it by its middleware and exact name (its type only when two share '
      + 'the name). Creating attaches nothing (`change_interface_sharing` attaches a leg); changing never touches its type or applications; deleting needs '
      + 'the administrator level and a half-interface no interface uses. Never ask the person for an id. The preview cannot be undone.',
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

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: Input): Promise<AiPreparedMutationPreview> {
    assertInterfaceTargetModel();
    // The author as the commands check it, and a delete's administrator level as the command and the screen ask it, before any name is read.
    const reader = await interfaceChangeReader(this.policy, context);
    await assertInterfaceWriter(context.manager, reader);
    if (input.action === 'delete_shared_leg' && !hasLevel(reader, 'applications', 'admin')) {
      throw moduleRightRequired('applications', 'admin', 'Deleting a half-interface needs the administrator level on Applications, which this person does not have: nothing was prepared.');
    }
    if (input.action === 'update_shared_leg' && input.application) throw new BadRequestException(FIXED_APPLICATIONS);
    const extra = Object.keys(input).find((key) => !['action', 'middleware', ...FIELDS[input.action]].includes(key));
    if (extra) throw new BadRequestException(`${input.action} does not take ${extra}.`);
    const { manager, tenantId } = context;
    const rights: Rights = {
      companies: await this.policy.canReadEntityType(context, 'companies', manager),
      connections: await this.policy.canReadEntityType(context, 'connections', manager),
    };
    const middleware = await this.records.resolveRecordReference(context, 'applications', input.middleware);
    const base: Base = { action: input.action, middleware_id: middleware.id, values: {} };
    let held: Record<string, string | null> = {};
    if (input.action === 'create_shared_leg') {
      if (!input.name || !input.leg || !input.application || !input.trigger_type || !input.integration_pattern || !input.data_format) {
        throw new BadRequestException('create_shared_leg names the half-interface (name), its type (leg), its business application (application), '
          + 'its trigger type, integration pattern and data format.');
      }
      base.leg = input.leg;
      base.application_id = (await this.records.resolveRecordReference(context, 'applications', input.application)).id;
      // A homonym through the same middleware: neither could be named again here (the command itself allows it).
      const [taken] = await readHomonyms(context, middleware.id, input.name, input.leg);
      if (taken) {
        throw new BadRequestException(`The half-interface "${taken.name}" (${input.leg}) through ${middleware.label} already has this name: change that one `
          + '(update_shared_leg), or choose another name; nothing was prepared.');
      }
      base.values.name = normalizeBindingText(input.name);
    } else {
      if (!input.half_interface) throw new BadRequestException(`${input.action} names the half-interface (half_interface).`);
      const definition = await this.definitionOf(context, middleware, input.half_interface, input.leg);
      base.definition_id = definition.id;
      held = definition;
      if (input.action === 'delete_shared_leg') await this.assertUnused(context, definition);
      if (input.name !== undefined) base.values.name = normalizeBindingText(input.name);
    }
    const settings = await this.settings.getSettingsForWrite(tenantId, manager);
    for (const [field, [list, what]] of Object.entries(CATALOGS)) {
      const said = input[field as keyof typeof CATALOGS & keyof Input] as string | undefined;
      if (said === undefined) continue;
      try {
        base.values[field] = resolveOfferedCatalogCode(said, settings[list] || [], { what, list, held: held[field] });
      } catch {
        throw new BadRequestException(`"${said}" is not a ${what} the settings offer here. Use one of: ${offeredCatalogList(settings[list] || [], held[field])}; nothing was prepared.`);
      }
    }
    if (input.job_name !== undefined) base.values.job_name = normalizeBindingText(input.job_name);
    if (input.action === 'update_shared_leg' && !Object.keys(base.values).length) {
      throw new BadRequestException('update_shared_leg names at least one value to change (name, trigger_type, integration_pattern, data_format, job_name).');
    }
    const preview = await previewInterfaceChange(this.changes, reader, context, commandOf(base), () => null) as unknown as InterfaceSharingChangePreview;
    const facts = await this.facts(context, base, preview, rights);
    if (input.action === 'update_shared_leg' && !facts.differences?.length) {
      throw new BadRequestException(`The half-interface "${facts.definition.name}" already holds these values: nothing to change; nothing was prepared.`);
    }
    return {
      targetEntityType: 'applications',
      targetEntityId: middleware.id,
      mutationInput: { command: commandOf(base), fingerprint: preview.fingerprint },
      currentValues: { card: { ...base, middleware_ref: middleware.ref ?? middleware.label, middleware_title: middleware.label, rights, facts } satisfies Card },
    };
  }

  /**
   * The half-interface of a middleware by its name (without case, the exact name when it tells them apart), and its type when
   * given. Several left: their type is asked when it tells some apart; those of one type are told apart on the Legs tab only.
   */
  private async definitionOf(context: AiExecutionContextWithManager, middleware: { id: string; label: string }, name: string, leg: string | undefined) {
    const rows = await readHomonyms(context, middleware.id, name, leg);
    if (rows.length === 1) return rows[0];
    if (!rows.length) throw new NotFoundException(`No half-interface named "${name}"${leg ? ` of type ${leg}` : ''} through ${middleware.label}.`);
    const exact = rows.filter((row) => row.name.trim() === name.trim());
    if (exact.length === 1) return exact[0];
    const types = [...new Set(rows.map((row) => row.leg_type))];
    const count = (type: string) => rows.filter((row) => row.leg_type === type).length;
    const tied = types.filter((type) => count(type) > 1);
    if (!leg && tied.length < types.length) {
      const said = types.map((type) => (count(type) > 1 ? `${count(type)} ${type}s` : type === 'extract' ? 'an extract' : 'a load')).join(' and ');
      throw new BadRequestException(`"${name}" names ${rows.length} half-interfaces through ${middleware.label}: ${said}. Ask the person which one, then name `
        + `its type (leg)${tied.length ? `; its ${tied.map((type) => `${type}s`).join(' and ')} are told apart only on the Legs tab of the middleware` : ''}; nothing was prepared.`);
    }
    throw new BadRequestException(`"${name}" names ${rows.length} half-interfaces ${types.length === 1 ? 'of one type ' : ''}through ${middleware.label}, which only `
      + 'the Legs tab of the middleware tells apart: change it there; nothing was prepared.');
  }

  /** A half-interface a leg uses is not deleted (the command refuses it): said with what uses it, the interfaces named up to a cap. */
  private async assertUnused(context: AiExecutionContextWithManager, definition: { id: string; name: string }): Promise<void> {
    const users: Array<{ label: string; instances: number }> = await context.manager.query(
      `SELECT concat_ws(' - ', i.interface_reference, i.name) AS label,
              (SELECT count(*)::int FROM interface_instances p WHERE p.tenant_id = i.tenant_id AND p.interface_id = i.id) AS instances
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id IN (SELECT interface_id FROM interface_legs WHERE tenant_id = $1 AND shared_leg_id = $2)
        ORDER BY ${interfaceReferenceOrder('i')}`,
      [context.tenantId, definition.id]);
    if (!users.length) return;
    const instances = users.reduce((sum, row) => sum + Number(row.instances), 0);
    const names = [...users.slice(0, NAMED).map((row) => row.label), ...(users.length > NAMED ? [`${users.length - NAMED} more`] : [])].join(', ');
    const their = instances ? ` and their ${instances} instance${instances === 1 ? '' : 's'}` : '';
    throw new BadRequestException(`The half-interface "${definition.name}" is used by ${users.length} interface${users.length === 1 ? '' : 's'}${their} (${names}): `
      + 'make their legs independent first (change_interface_sharing, detach_leg); nothing was prepared.');
  }

  /**
   * What the card shows besides its command, from the database and the server's preview: the half-interface (stored, or
   * the new one), its scope (the interfaces that use it, named up to a cap, their instances and environments), the values
   * changed before and after, and for a delete the configurations and network links deleted with it (connections named
   * with the right on Infrastructure, deployments' companies with the right on companies) and the connections back to manual risk.
   */
  private async facts(context: AiExecutionContextWithManager, base: Base, preview: InterfaceSharingChangePreview, rights: Rights): Promise<Facts> {
    const { manager, tenantId } = context;
    const catalogs = catalogLabelsOf(await this.settings.getSettingsForWrite(tenantId, manager));
    const value = (field: string, code: string | null | undefined): Value => {
      if (code === null || code === undefined || code === '') return null;
      const list = CATALOGS[field]?.[0];
      const option = list ? catalogs[list]?.find((row) => row.code === code) : undefined;
      return list ? { list, code, label: option?.label ?? code, ...(option?.translations ? { translations: option.translations } : {}) } : { label: code };
    };
    const [stored]: Array<Record<string, string | null>> = base.definition_id ? await manager.query(
      `SELECT name, leg_type, business_application_id::text AS application_id, ${LEG_PROPERTIES.join(', ')} FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2`,
      [tenantId, base.definition_id]) : [];
    const row = stored ?? { leg_type: base.leg ?? null, application_id: base.application_id ?? null, ...base.values };
    const labels = new Map<string, string>((await manager.query(
      `SELECT id::text AS id, concat_ws(' - ', sequential_id, name) AS label FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, [row.application_id, base.middleware_id].filter(Boolean)])).map((item: { id: string; label: string }) => [item.id, item.label]));
    const names: string[] = (await manager.query(
      `SELECT concat_ws(' - ', interface_reference, name) AS label FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY ${interfaceReferenceOrder()} LIMIT $3`,
      [tenantId, preview.scope.interface_ids, NAMED])).map((item: { label: string }) => item.label);
    const facts: Facts = {
      definition: { name: String(row.name ?? ''), leg: String(row.leg_type ?? ''), application: labels.get(String(row.application_id)) ?? '?', middleware: labels.get(base.middleware_id) ?? '?',
        values: base.action === 'create_shared_leg' ? LEG_PROPERTIES.flatMap((field) => { const shown = value(field, row[field]); return shown ? [{ field, value: shown }] : []; }) : [] },
      scope: { interfaces: preview.scope.interface_count, instances: preview.scope.interface_instance_count, environments: preview.scope.environment_count, names },
      confirm: preview.requires_confirmation,
    };
    if (base.action === 'update_shared_leg') {
      facts.differences = ['name', ...LEG_PROPERTIES].filter((field) => field in base.values && (base.values[field] ?? null) !== (row[field] ?? null))
        .map((field) => ({ field, before: value(field, row[field]), after: value(field, base.values[field]) }));
    }
    if (base.action === 'create_shared_leg') facts.homonyms = (await readHomonyms(context, base.middleware_id, String(base.values.name), String(base.leg))).length;
    if (base.action !== 'delete_shared_leg') return facts;
    // What the command deletes with it, as its preview lists them.
    const removed = (table: string) => preview.removes.filter((item) => item.table === table).map((item) => item.id);
    const configIds = removed('interface_shared_configs');
    const configs: Array<{ source: string; target: string }> = configIds.length ? await manager.query(
      'SELECT source_instance_id::text AS source, target_instance_id::text AS target FROM interface_shared_configs WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [tenantId, configIds]) : [];
    const ends = await readCardDeployments(context, configs.flatMap((config) => [config.source, config.target]), rights.companies);
    const key = (end: ResolvedDeployment | null) => (end ? [end.application, end.environment, end.name ?? ''].join('|') : '');
    const rows = configs.map((config) => ({ source: ends.get(config.source) ?? null, target: ends.get(config.target) ?? null }))
      .sort((a, b) => `${key(a.source)}|${key(a.target)}`.localeCompare(`${key(b.source)}|${key(b.target)}`));
    const linkIds = removed('interface_connection_links');
    const links: string[] = (linkIds.length ? await manager.query(
      `SELECT concat_ws(' - ', c.connection_reference, c.name) AS label FROM interface_connection_links k JOIN connections c ON c.tenant_id = k.tenant_id AND c.id = k.connection_id
        WHERE k.tenant_id = $1 AND k.id = ANY($2::uuid[]) ORDER BY 1`, [tenantId, linkIds]) : []).map((item: { label: string }) => item.label);
    return { ...facts, configs: { total: rows.length, rows: rows.slice(0, NAMED) }, links: { count: links.length, names: rights.connections ? [...new Set(links)] : null },
      manual: await readRiskModeReturns(context, configIds, 'shared_config_id') };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const { facts } = card;
    const env = (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
    const deployment = (end: ResolvedDeployment | null) => (end ? `${end.application} · ${aiDeploymentCardLabel(end, env(end.environment), language)}` : '?');
    const valueText = (value: Value) => (!value ? null : value.list ? catalogValueName(value.list, value as CatalogLabel, language) ?? value.label : value.label);
    const text = interfaceSharedDefinitionCardText(language, {
      action: card.action, name: facts.definition.name, leg: INTERFACE_LEG_TYPE_LABELS[language][facts.definition.leg] ?? facts.definition.leg,
      application: facts.definition.application, middleware: facts.definition.middleware, scope: facts.scope, confirm: facts.confirm,
      values: facts.definition.values.map((row) => ({ field: interfaceSharingFieldText(language, row.field), value: valueText(row.value) })),
      differences: (facts.differences ?? []).map((row) => ({ field: interfaceSharingFieldText(language, row.field), before: valueText(row.before), after: valueText(row.after) })),
      ...(facts.configs ? { configs: { total: facts.configs.total, rows: facts.configs.rows.map((row) => `${deployment(row.source)} → ${deployment(row.target)}`) } } : {}),
      links: facts.links, manual: facts.manual,
    });
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale' ? { kind: 'stale' } : { kind: refusal.kind }) : undefined;
    const words = { name: facts.definition.name, middleware: card.middleware_ref };
    const action = interfaceSharedDefinitionActionText(language, card.action, words);
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceSharedDefinitionActionText(language, card.action, words, true)}.`
          : preview.status === 'failed' ? preview.error_message || 'Half-interface preview failed.' : `Half-interface preview ${preview.status}.`);
    return {
      target: { entity_type: 'applications', entity_id: preview.target_entity_id, ref: card.middleware_ref, title: card.middleware_title },
      changes: { interface_shared_definition: { label: 'Half-interface', from: null, to: text, format: 'markdown' } },
      summary, ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    // Read again at the approval: the switch may be off, or the right gone, since the card.
    assertInterfaceTargetModel();
    const card = preview.current_values?.card as Card;
    await this.policy.assertWriteAccess(context, 'applications', context.manager, { level: card.action === 'delete_shared_leg' ? 'admin' : 'member' });
    const reader = await interfaceChangeReader(this.policy, context);
    await applyInterfaceChange(this.changes, reader, context, preview, () => this.assertCardHolds(context, reader, preview));
  }

  /**
   * The card read again under the command's own locks: its preview runs first (read only) and takes them in the command's
   * order, so no other order is ever taken. Then the command stored must be the card's, the rights its names needed held,
   * and everything it shows the same (names the server's fingerprint does not cover included).
   */
  private async assertCardHolds(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as Card;
    const command = preview.mutation_input?.command as Record<string, unknown>;
    if (stable(command) !== stable(commandOf(card))) throw staleInterfaceCard();
    const fresh = await this.changes.preview({ command }, reader, { manager: context.manager }) as InterfaceSharingChangePreview;
    const { facts, rights } = card;
    const companies = (facts.configs?.rows ?? []).some((row) => [row.source, row.target].some((end) => !!end && !end.alone && !!end.companies?.length));
    if ((companies && !await this.policy.canReadEntityType(context, 'companies', context.manager))
        || (facts.links?.names?.length && !await this.policy.canReadEntityType(context, 'connections', context.manager))) throw readRightInterfaceCard();
    const now = await this.facts(context, card, fresh, rights);
    // A homonym created since the card: said so, the tool could no longer tell them apart.
    if (now.homonyms) throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_REFUSED_MESSAGE, { interface_change_refusal: { kind: 'shared_leg_taken' } });
    if (stable(now) !== stable(facts)) throw staleInterfaceCard();
  }
}

/** The half-interfaces of a middleware by a name (without case) and a type when given: the key the tool designates them by. */
function readHomonyms(context: AiExecutionContextWithManager, middlewareId: string, name: string, leg: string | undefined)
  : Promise<Array<Record<string, string | null> & { id: string; name: string; leg_type: string }>> {
  return context.manager.query(
    `SELECT id::text AS id, name, leg_type, ${LEG_PROPERTIES.join(', ')} FROM interface_shared_legs
      WHERE tenant_id = $1 AND middleware_application_id = $2 AND lower(name) = lower($3) AND ($4::text IS NULL OR leg_type = $4) ORDER BY leg_type, id`,
    [context.tenantId, middlewareId, name.trim(), leg ?? null]);
}

/** The command of the Legs tab for a card's ids and values. */
function commandOf(base: Base): Record<string, unknown> {
  switch (base.action) {
    case 'create_shared_leg': return { operation: 'create_shared_leg', leg_type: base.leg, business_application_id: base.application_id,
      middleware_application_id: base.middleware_id, ...base.values };
    case 'update_shared_leg': return { operation: 'update_shared_leg', shared_leg_id: base.definition_id, ...base.values };
    case 'delete_shared_leg': return { operation: 'delete_shared_leg', shared_leg_id: base.definition_id };
  }
}
