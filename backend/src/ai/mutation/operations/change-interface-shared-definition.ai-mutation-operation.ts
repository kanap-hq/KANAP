import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { moduleRightRequired } from '../../../auth/module-right-required';
import { hasLevel } from '../../../common/relations/relations-access';
import { normalizeBindingText } from '../../../interface-bindings/interface-bindings.service';
import { assertInterfaceWriter, bindingValues, stable, type BindingRow, type InterfaceBindingValues } from '../../../interface-bindings/interface-instance-commands.service';
import type { InterfaceSharingChangePreview } from '../../../interface-bindings/interface-sharing-commands.service';
import { CONFIGURATION_VALUES, LEG_PROPERTIES } from '../../../interface-bindings/interface-sharing-rule';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../../interfaces/services/interfaces-base.service';
import { offeredCatalogList, resolveOfferedCatalogCode } from '../../../it-ops-settings/catalog-resolve';
import { catalogLabelsOf, ItOpsSettingsService, type CatalogLabel, type ItOpsSettings } from '../../../it-ops-settings/it-ops-settings.service';
import { catalogValueName, ENVIRONMENT_LABELS, type AiCatalogListName } from '../../ai-code-names';
import { aiDeploymentCardLabel } from '../../ai-deployment-read';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, INTERFACE_CHANGE_REFUSED_MESSAGE, INTERFACE_LEG_TYPE_LABELS, interfaceChangeRefusalText, interfaceInstanceTitleText, interfaceSharedDefinitionActionText,
  interfaceSharedDefinitionCardText, interfaceSharingFieldText, previewSummaryText, type InterfaceRefusalKind, type InterfaceSharedDefinitionAction,
  INTERFACE_CARD_LABELS,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, canNameInterfaceConnections, interfaceChangeReader, interfaceReferenceOrder, previewInterfaceChange, readCardDeployments, readRightInterfaceCard,
  readRiskModeReturns, resolveInterfaceDeployments, staleInterfaceCard, type ResolvedDeployment,
} from '../ai-interface-change';
import { readInterfaceInstanceTitles } from '../ai-interface-instance-titles';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview, AiPreviewExecutionRefusal } from '../ai-mutation-operation.types';
import { END } from './change-interface-instances.ai-mutation-operation';

const TOOL = 'change_interface_shared_definition';
const ACTIONS = ['create_shared_leg', 'update_shared_leg', 'delete_shared_leg', 'create_shared_config', 'update_shared_config', 'delete_shared_config',
  'create_shared_link', 'delete_shared_link'] as const;
/** The text values of a shared configuration; with `authentication_mode`, `status` and `integration_tool`, all it holds. */
const TEXTS = ['source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name', 'monitoring_url', 'env_notes'] as const;
/** A shared configuration is named by its half-interface and its two deployments. */
const CONFIG = ['half_interface', 'leg', 'source', 'target'];
const CONFIG_VALUES = [...TEXTS, 'authentication_mode', 'status', 'integration_tool'];
/** The fields of each action besides `action` and `middleware`: any other is refused, so the card is the whole request. */
const FIELDS: Record<InterfaceSharedDefinitionAction, string[]> = {
  create_shared_leg: ['name', 'leg', 'application', 'trigger_type', 'integration_pattern', 'data_format', 'job_name'],
  update_shared_leg: ['half_interface', 'leg', 'name', 'trigger_type', 'integration_pattern', 'data_format', 'job_name'],
  delete_shared_leg: ['half_interface', 'leg'],
  create_shared_config: [...CONFIG, ...CONFIG_VALUES], update_shared_config: [...CONFIG, 'new_source', 'new_target', ...CONFIG_VALUES],
  delete_shared_config: CONFIG, create_shared_link: [...CONFIG, 'connection', 'notes'], delete_shared_link: [...CONFIG, 'connection'],
};
/** Deleting a half-interface or a configuration needs the administrator level on Applications, as the command asks it. */
const ADMIN = new Set<string>(['delete_shared_leg', 'delete_shared_config']);
/** The catalog lists of the values a card resolves, as the commands do (`LEG_CATALOGS`, `bindingValues`). */
const CATALOGS: Record<string, [AiCatalogListName & keyof ItOpsSettings, string]> = {
  trigger_type: ['interfaceTriggerTypes', 'trigger type'], integration_pattern: ['interfacePatterns', 'integration pattern'], data_format: ['interfaceFormats', 'data format'],
  authentication_mode: ['interfaceAuthModes', 'authentication mode'], status: ['lifecycleStates', 'status'],
};
const ENDS = ['source_instance_id', 'target_instance_id'] as const;
/** Interfaces and configurations named on a card; the rest are counted. */
const NAMED = 10;
const FIXED_APPLICATIONS = 'The type and the applications of a half-interface are not changed for all: create another half-interface with them, then '
  + 'attach the legs to it; nothing was prepared.';

const catalogValue = z.string().trim().min(1).max(200);
const text = z.string().trim().max(2000).nullable().optional();
const CONFIG_END = END.extend({ environment: z.enum(ENVIRONMENTS).describe('The environment of the deployment.') });
export const ChangeInterfaceSharedDefinitionInputSchema = z.object({
  action: z.enum(ACTIONS).describe('create_shared_leg: a new half-interface, attached to no leg. update_shared_leg: change a half-interface for every '
    + 'interface that uses it (its name and four values; never its type or applications). delete_shared_leg: delete a half-interface no interface uses. '
    + 'create_shared_config: a new shared configuration of a half-interface, used by no binding. update_shared_config: change one for every binding that '
    + 'uses it (its values, or its deployments). delete_shared_config: delete one no binding uses. create_shared_link, delete_shared_link: add or remove a '
    + 'network link of a shared configuration, for every binding that uses it.'),
  middleware: z.string().trim().min(1).describe('The middleware application of the half-interface: its APP-n reference or exact name.'),
  half_interface: z.string().trim().min(1).optional().describe('Every action but create_shared_leg: the half-interface by its exact name.'),
  leg: z.enum(['extract', 'load']).optional()
    .describe('create_shared_leg: its type. Other actions: the type of the half-interface, only when two half-interfaces of the middleware have that name.'),
  source: CONFIG_END.optional().describe('Configuration and link actions: the source deployment of the shared configuration (of the new one, to create it).'),
  target: CONFIG_END.optional().describe('Configuration and link actions: the target deployment of the shared configuration, as source.'),
  new_source: CONFIG_END.optional().describe('update_shared_config: the source deployment it moves to.'),
  new_target: CONFIG_END.optional().describe('update_shared_config: the target deployment it moves to.'),
  source_endpoint: text, target_endpoint: text, trigger_details: text, env_job_name: text.describe('The job name of the configuration.'), monitoring_url: text,
  env_notes: text.describe('The notes of the configuration.'),
  authentication_mode: catalogValue.nullable().optional().describe('The authentication mode, by its code or name in the settings; null clears it.'),
  status: catalogValue.optional().describe('The status of the configuration, by its code or name in the settings; left out on a creation, the default one.'),
  integration_tool: z.string().trim().min(1).nullable().optional().describe('The integration tool application (APP-n or exact name); null clears it.'),
  connection: z.string().trim().min(1).optional().describe('create_shared_link, delete_shared_link: the connection, by its reference or exact name.'),
  notes: z.string().trim().max(2000).optional().describe('create_shared_link: the notes of the link.'),
  name: z.string().trim().min(1).max(200).optional().describe('create_shared_leg: its name. update_shared_leg: its new name.'),
  application: z.string().trim().min(1).optional().describe('create_shared_leg: the business application (APP-n or exact name): the source of an extract, the target of a load.'),
  trigger_type: catalogValue.optional().describe('The trigger type, by its code or name in the settings; required to create a half-interface.'),
  integration_pattern: catalogValue.optional().describe('The integration pattern, by its code or name in the settings; required to create a half-interface.'),
  data_format: catalogValue.optional().describe('The data format, by its code or name in the settings; required to create a half-interface.'),
  job_name: z.string().trim().max(200).nullable().optional().describe('The job name; null or empty clears it.'),
}).strict();

type Input = z.infer<typeof ChangeInterfaceSharedDefinitionInputSchema>;
type Rights = { companies: boolean; connections: boolean };
/** A value as a card names it: a catalog value (named in each language), a deployment or a text; null when empty. */
type Value = { list?: AiCatalogListName; code?: string; label: string; translations?: CatalogLabel['translations'] } | { end: ResolvedDeployment } | null;
type Title = { environment: string; name: string | null; unnamed?: number };
/** What a card shows beyond its command, read at the card and again under the command's locks at its approval. */
type Facts = {
  definition: { name: string; leg: string; application: string; middleware: string; values: Array<{ field: string; value: Value }> };
  scope: { interfaces: number; instances: number; environments: number; names: string[]; bindings?: number[] }; confirm: boolean;
  differences?: Array<{ field: string; before: Value; after: Value }>;
  configs?: { total: number; rows: Array<{ source: ResolvedDeployment | null; target: ResolvedDeployment | null }> };
  links?: { count: number; names: string[] | null }; manual?: number;
  /** create: the half-interfaces of its name (without case), type and middleware, or the configurations of its deployments, which the tool could no longer tell apart. */
  homonyms?: number;
  /** A configuration: its deployments (the new one's); a replacement's instances with an environment gap and the links it keeps; a link and its connection's risk mode. */
  config?: { source: ResolvedDeployment | null; target: ResolvedDeployment | null };
  gaps?: { total: number; rows: Array<{ interface: string; title: Title; cross: boolean; outside: boolean }> }; check?: number;
  link?: { name: string; notes: string | null }; risk?: string[] | null;
};
/** The ids and values a card is about; the command written is rebuilt from them at the approval. */
type Base = {
  action: InterfaceSharedDefinitionAction; middleware_id: string; definition_id?: string; application_id?: string; leg?: 'extract' | 'load';
  config_id?: string; source_id?: string; target_id?: string; connection_id?: string; link_id?: string; values: Record<string, string | null>;
};
type Card = Base & { middleware_ref: string; middleware_title: string; rights: Rights; facts: Facts };
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other' };

@Injectable()
export class ChangeInterfaceSharedDefinitionAiMutationOperation implements AiMutationOperation<Input> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to create, change or delete a half-interface (a leg definition shared between interfaces) or one of its shared '
    + 'configurations, or to add or remove a network link of a shared configuration, for every interface that uses them. Requires explicit user approval before execution.';
  readonly inputSchema = ChangeInterfaceSharedDefinitionInputSchema;
  readonly inputSummary = {
    action: 'create_, update_ or delete_shared_leg; create_, update_ or delete_shared_config; create_ or delete_shared_link.',
    middleware: 'APP-n reference or exact name of the half-interface\'s middleware.',
    half_interface: 'all but create_shared_leg: its exact name.',
    leg: 'create_shared_leg: extract or load; others: only when two half-interfaces of the middleware share the name.',
    source: 'configuration and link actions: the configuration\'s source deployment (application, environment, deployment name or label, or company).',
    target: 'configuration and link actions: its target deployment, as source.',
    new_source: 'update_shared_config: the source deployment it moves to.',
    new_target: 'update_shared_config: the target deployment it moves to.',
    source_endpoint: 'text, null clears it.', target_endpoint: 'text, null clears it.', trigger_details: 'text, null clears it.',
    env_job_name: 'text, null clears it.', monitoring_url: 'text, null clears it.', env_notes: 'text, null clears it.',
    authentication_mode: 'code or name from the settings, null clears it.',
    status: 'code or name from the settings.',
    integration_tool: 'APP-n reference or exact name, null clears it.',
    connection: 'create_shared_link, delete_shared_link: its reference or exact name.',
    notes: 'create_shared_link: text.',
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
      + 'the administrator level and a half-interface no interface uses. A shared configuration ("crée une configuration partagée de X entre ERP Prod et Hub '
      + 'Prod", "change le statut de la configuration partagée", "ajoute CON-3 à la configuration partagée") is named by its half-interface and its two '
      + 'deployments as in `change_interface_instances`, each with its environment; creating it attaches nothing (`change_interface_sharing`, attach_binding); '
      + 'changing it changes every binding that uses it; deleting it needs the administrator level and no binding using it; its network links need the '
      + 'right on Infrastructure. Never ask the person for an id. The preview cannot be undone.',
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
    // The author as the commands check it, and a delete's administrator level as the command and the screen ask it, before any name is read.
    const reader = await interfaceChangeReader(this.policy, context);
    await assertInterfaceWriter(context.manager, reader);
    if (ADMIN.has(input.action) && !hasLevel(reader, 'applications', 'admin')) {
      throw moduleRightRequired('applications', 'admin', `Deleting a ${input.action === 'delete_shared_leg' ? 'half-interface' : 'shared configuration'} needs the `
        + 'administrator level on Applications, which this person does not have: nothing was prepared.');
    }
    if (input.action === 'update_shared_leg' && input.application) throw new BadRequestException(FIXED_APPLICATIONS);
    const extra = Object.keys(input).find((key) => !['action', 'middleware', ...FIELDS[input.action]].includes(key));
    if (extra) throw new BadRequestException(`${input.action} does not take ${extra}.`);
    const { manager, tenantId } = context;
    const rights: Rights = {
      companies: await this.policy.canReadEntityType(context, 'companies', manager),
      connections: await canNameInterfaceConnections(this.policy, context, reader),
    };
    // The screen shows and changes a configuration's network links with the right on Infrastructure only.
    if (input.action.endsWith('_link') && !rights.connections) {
      throw moduleRightRequired('infrastructure', 'reader', 'The network links of a shared configuration are read and changed with the right on Infrastructure '
        + '(reader level), which this person does not have: nothing was prepared.');
    }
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
      if (input.action === 'delete_shared_leg') await this.assertUnused(context, input.action, definition.id, `"${definition.name}"`);
      if (!input.action.endsWith('_leg')) held = await this.configOf(context, base, input, definition.name, rights.companies);
      if (input.name !== undefined) base.values.name = normalizeBindingText(input.name);
    }
    const settings = await this.settings.getSettingsForWrite(tenantId, manager);
    for (const [field, [list, what]] of Object.entries(CATALOGS)) {
      const said = input[field as keyof typeof CATALOGS & keyof Input] as string | null | undefined;
      if (said === undefined) continue;
      if (said === null) {
        base.values[field] = null;
        continue;
      }
      try {
        base.values[field] = resolveOfferedCatalogCode(said, settings[list] || [], { what, list, held: held[field] });
      } catch {
        throw new BadRequestException(`"${said}" is not a ${what} the settings offer here. Use one of: ${offeredCatalogList(settings[list] || [], held[field])}; nothing was prepared.`);
      }
    }
    if (input.job_name !== undefined) base.values.job_name = normalizeBindingText(input.job_name);
    for (const field of TEXTS) if (input[field] !== undefined) base.values[field] = normalizeBindingText(input[field]);
    if (input.integration_tool !== undefined) {
      base.values.integration_tool_application_id = input.integration_tool ? (await this.records.resolveRecordReference(context, 'applications', input.integration_tool)).id : null;
    }
    if (input.notes) base.values.notes = normalizeBindingText(input.notes);
    if (input.action.startsWith('update_') && !Object.keys(base.values).length) {
      throw new BadRequestException(`${input.action} names at least one value to change (${input.action === 'update_shared_leg'
        ? 'name, trigger_type, integration_pattern, data_format, job_name' : 'new_source, new_target or a value of the configuration'}).`);
    }
    const preview = await previewInterfaceChange(this.changes, reader, context, commandOf(base), () => null) as unknown as InterfaceSharingChangePreview;
    const facts = await this.facts(context, base, preview, rights);
    if (input.action.startsWith('update_') && !facts.differences?.length) {
      throw new BadRequestException(`The ${input.action === 'update_shared_leg' ? 'half-interface' : 'shared configuration of the half-interface'} "${facts.definition.name}" `
        + 'already holds these values: nothing to change; nothing was prepared.');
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

  /**
   * A half-interface a leg uses, or a configuration a binding uses, is not deleted (the command refuses it): said with what uses
   * it, the interfaces named up to a cap, their instances or the bindings counted.
   */
  private async assertUnused(context: AiExecutionContextWithManager, action: string, id: string, name: string): Promise<void> {
    const config = action === 'delete_shared_config';
    const users: Array<{ label: string; count: number }> = await context.manager.query(
      `SELECT concat_ws(' - ', i.interface_reference, i.name) AS label, (SELECT count(*)::int FROM ${config ? 'interface_bindings p WHERE p.shared_config_id = $2 AND'
        : 'interface_instances p WHERE'} p.tenant_id = i.tenant_id AND p.interface_id = i.id) AS count
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id IN (SELECT interface_id FROM ${config ? 'interface_bindings' : 'interface_legs'}
                                                                WHERE tenant_id = $1 AND ${config ? 'shared_config_id' : 'shared_leg_id'} = $2)
        ORDER BY ${interfaceReferenceOrder('i')}`,
      [context.tenantId, id]);
    if (!users.length) return;
    const count = users.reduce((sum, row) => sum + Number(row.count), 0);
    const names = [...users.slice(0, NAMED).map((row) => row.label), ...(users.length > NAMED ? [`${users.length - NAMED} more`] : [])].join(', ');
    const interfaces = `${users.length} interface${users.length === 1 ? '' : 's'}`;
    if (config) {
      throw new BadRequestException(`The shared configuration ${name} is used by ${count} binding${count === 1 ? '' : 's'} of ${interfaces} (${names}): make them `
        + 'independent first (change_interface_sharing, detach_binding); nothing was prepared.');
    }
    const their = count ? ` and their ${count} instance${count === 1 ? '' : 's'}` : '';
    throw new BadRequestException(`The half-interface ${name} is used by ${interfaces}${their} (${names}): make their legs independent first `
      + '(change_interface_sharing, detach_leg); nothing was prepared.');
  }

  /**
   * The configuration of a half-interface named by its two deployments, as stored; for a creation, the two deployments of the
   * new one, refused when a configuration of the half-interface already uses them (the tool could no longer tell them apart).
   * Then what the gesture names besides: the deployments of a replacement, the connection of a link.
   */
  private async configOf(context: AiExecutionContextWithManager, base: Base, input: Input, name: string, companies: boolean): Promise<Record<string, string | null>> {
    if (!input.source || !input.target) throw new BadRequestException(`${input.action} names the two deployments of the shared configuration (source and target).`);
    const [source, target] = await resolveInterfaceDeployments(context, this.records, companies, [input.source, input.target], input.source.environment);
    const configs = await readConfigs(context, base.definition_id!, source.id, target.id);
    const pairOf = (from: ResolvedDeployment, to: ResolvedDeployment) => `${endLabel(from, 'en')} → ${endLabel(to, 'en')}`;
    const pair = pairOf(source, target);
    // A configuration on the same deployments as another of the half-interface: the tool could no longer tell them apart.
    const taken = (on: string) => new BadRequestException(`The half-interface "${name}" already has a shared configuration ${on}: change that one `
      + '(update_shared_config), or choose other deployments; nothing was prepared.');
    if (input.action === 'create_shared_config') {
      if (configs.length) throw taken(pair);
      Object.assign(base, { source_id: source.id, target_id: target.id });
      return {};
    }
    if (!configs.length) throw new NotFoundException(`The half-interface "${name}" has no shared configuration ${pair}.`);
    if (configs.length > 1) {
      throw new BadRequestException(`${configs.length} shared configurations of the half-interface "${name}" use ${pair}, told apart only by their values, `
        + 'which the tool cannot designate: one of them must first be changed or deleted elsewhere; nothing was prepared.');
    }
    const [config] = configs;
    base.config_id = config.id!;
    if (input.action === 'delete_shared_config') await this.assertUnused(context, input.action, config.id!, pair);
    const moves = ENDS.flatMap((end, i) => { const said = [input.new_source, input.new_target][i]; return said ? [{ end, said }] : []; });
    const moved = moves.length ? await resolveInterfaceDeployments(context, this.records, companies, moves.map((move) => move.said), '') : [];
    moves.forEach((move, i) => { base.values[move.end] = moved[i].id; });
    if (moves.length) {
      const [from, to] = ENDS.map((end, i) => moved[moves.findIndex((move) => move.end === end)] ?? [source, target][i]);
      if ((await readConfigs(context, base.definition_id!, from.id, to.id)).some((other) => other.id !== config.id)) throw taken(pairOf(from, to));
    }
    if (input.action.endsWith('_link')) {
      if (!input.connection) throw new BadRequestException(`${input.action} names the connection (connection).`);
      const connection = await this.records.resolveRecordReference(context, 'connections', input.connection);
      const [link]: Array<{ id: string }> = await context.manager.query(
        'SELECT id::text AS id FROM interface_connection_links WHERE tenant_id = $1 AND shared_config_id = $2 AND connection_id = $3', [context.tenantId, config.id, connection.id]);
      if (input.action === 'create_shared_link' && link) {
        throw new BadRequestException(`This shared configuration is already linked to ${connection.label}: nothing to add; nothing was prepared.`);
      }
      if (input.action === 'delete_shared_link' && !link) throw new NotFoundException(`This shared configuration has no network link to ${connection.label}.`);
      Object.assign(base, input.action === 'create_shared_link' ? { connection_id: connection.id } : { link_id: link.id });
    }
    return config;
  }

  /**
   * What the card shows besides its command, from the database and the server's preview: the half-interface (stored, or
   * the new one), its scope (the interfaces that use it, named up to a cap, their instances and environments), the values
   * changed before and after, and for a delete the configurations and network links deleted with it (connections named
   * with the right on Infrastructure, deployments' companies with the right on companies) and the connections back to manual risk.
   * A configuration: its deployments, its values as the command writes them (`bindingValues`), the bindings of each interface
   * named, a replacement's environment gaps and the links it keeps, a link's connection and the risk mode it changes.
   */
  private async facts(context: AiExecutionContextWithManager, base: Base, preview: InterfaceSharingChangePreview, rights: Rights): Promise<Facts> {
    const { manager, tenantId } = context;
    const settings = await this.settings.getSettingsForWrite(tenantId, manager);
    const catalogs = catalogLabelsOf(settings);
    const [stored]: Array<Record<string, string | null>> = base.definition_id ? await manager.query(
      `SELECT name, leg_type, business_application_id::text AS application_id, ${LEG_PROPERTIES.join(', ')} FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2`,
      [tenantId, base.definition_id]) : [];
    const row = stored ?? { leg_type: base.leg ?? null, application_id: base.application_id ?? null, ...base.values };
    const isConfig = !base.action.endsWith('_leg');
    const [config]: Array<Record<string, string | null>> = base.config_id ? await manager.query(
      `SELECT ${[...ENDS, ...CONFIGURATION_VALUES].map((field) => `${field}::text AS ${field}`).join(', ')} FROM interface_shared_configs WHERE tenant_id = $1 AND id = $2`,
      [tenantId, base.config_id]) : [];
    // The configuration as stored (a new one: its deployments), then as the command writes it.
    const was: Record<string, string | null> = config ?? { source_instance_id: base.source_id ?? null, target_instance_id: base.target_id ?? null };
    const next: Record<string, string | null> = isConfig ? { ...was, ...bindingValues(base.values as InterfaceBindingValues, settings, config as BindingRow | undefined) as Record<string, string | null>,
      ...Object.fromEntries(ENDS.filter((end) => end in base.values).map((end) => [end, base.values[end]])) } : {};
    const ends = !isConfig ? new Map<string, ResolvedDeployment>() : await readCardDeployments(context, [...new Set([...ENDS.map((end) => was[end]), ...ENDS.map((end) => next[end])].filter((id): id is string => !!id))], rights.companies);
    const labels = new Map<string, string>((await manager.query(
      `SELECT id::text AS id, concat_ws(' - ', sequential_id, name) AS label FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, [row.application_id, base.middleware_id, was.integration_tool_application_id, next.integration_tool_application_id].filter(Boolean)]))
      .map((item: { id: string; label: string }) => [item.id, item.label]));
    const value = (field: string, code: string | null | undefined): Value => {
      if (code === null || code === undefined || code === '') return null;
      if (field.endsWith('_instance_id')) return ends.has(code) ? { end: ends.get(code)! } : { label: '?' };
      if (field === 'integration_tool_application_id') return { label: labels.get(code) ?? '?' };
      const list = CATALOGS[field]?.[0];
      const option = list ? catalogs[list]?.find((item) => item.code === code) : undefined;
      return list ? { list, code, label: option?.label ?? code, ...(option?.translations ? { translations: option.translations } : {}) } : { label: code };
    };
    const shown = (fields: readonly string[], values: Record<string, string | null>) => fields.flatMap((field) => { const item = value(field, values[field]); return item ? [{ field, value: item }] : []; });
    const users: Array<{ label: string; bindings: number }> = await manager.query(
      `SELECT concat_ws(' - ', i.interface_reference, i.name) AS label, (SELECT count(*)::int FROM interface_bindings b
              WHERE b.tenant_id = i.tenant_id AND b.interface_id = i.id AND b.shared_config_id = $4) AS bindings
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) ORDER BY ${interfaceReferenceOrder('i')} LIMIT $3`,
      [tenantId, preview.scope.interface_ids, NAMED, base.config_id ?? null]);
    const facts: Facts = {
      definition: { name: String(row.name ?? ''), leg: String(row.leg_type ?? ''), application: labels.get(String(row.application_id)) ?? '?', middleware: labels.get(base.middleware_id) ?? '?',
        values: base.action === 'create_shared_leg' ? shown(LEG_PROPERTIES, row) : base.action === 'create_shared_config' ? shown(CONFIGURATION_VALUES, next) : [] },
      scope: { interfaces: preview.scope.interface_count, instances: preview.scope.interface_instance_count, environments: preview.scope.environment_count,
        names: users.map((item) => item.label), ...(base.config_id ? { bindings: users.map((item) => item.bindings) } : {}) },
      confirm: preview.requires_confirmation,
    };
    const changed = (fields: readonly string[], before: Record<string, string | null>, after: Record<string, string | null>) => fields
      .filter((field) => field in after && (after[field] ?? null) !== (before[field] ?? null)).map((field) => ({ field, before: value(field, before[field]), after: value(field, after[field]) }));
    if (base.action === 'update_shared_leg') facts.differences = changed(['name', ...LEG_PROPERTIES], row, base.values);
    if (base.action === 'create_shared_leg') facts.homonyms = (await readHomonyms(context, base.middleware_id, String(base.values.name), String(base.leg))).length;
    if (isConfig) {
      facts.config = { source: ends.get(String(was.source_instance_id)) ?? null, target: ends.get(String(was.target_instance_id)) ?? null };
      if (base.action === 'create_shared_config') facts.homonyms = (await readConfigs(context, base.definition_id!, base.source_id!, base.target_id!)).length;
      if (base.action === 'update_shared_config') {
        facts.differences = changed([...CONFIGURATION_VALUES, ...ENDS], was, next);
        if (ENDS.some((end) => end in base.values)) {
          facts.homonyms = (await readConfigs(context, base.definition_id!, String(next.source_instance_id), String(next.target_instance_id)))
            .filter((other) => other.id !== base.config_id).length;
        }
        facts.gaps = await this.gaps(context, preview);
        facts.check = preview.links_to_check.length;
      }
      if (base.action.endsWith('_link')) {
        // The connection takes its risk from its interfaces at its first link, and back by hand without any (`followConnectionRiskModes`).
        const [link] = await manager.query(
          `SELECT concat_ws(' - ', c.connection_reference, c.name) AS label, c.risk_mode, k.notes, (SELECT count(*)::int FROM interface_connection_links l
                  WHERE l.tenant_id = c.tenant_id AND l.connection_id = c.id AND l.id IS DISTINCT FROM k.id) AS others
             FROM connections c LEFT JOIN interface_connection_links k ON k.tenant_id = c.tenant_id AND k.id = $3
            WHERE c.tenant_id = $1 AND c.id = COALESCE($2, k.connection_id)`, [tenantId, base.connection_id ?? null, base.link_id ?? null]);
        const create = base.action === 'create_shared_link';
        facts.link = { name: link?.label ?? '?', notes: create ? base.values.notes ?? null : link?.notes ?? null };
        facts.risk = link && !link.others && link.risk_mode === (create ? 'manual' : 'derived') ? (create ? ['manual', 'derived'] : ['derived', 'manual']) : null;
      }
    }
    if (base.action !== 'delete_shared_leg' && base.action !== 'delete_shared_config') return facts;
    // What the command deletes with it, as its preview lists them.
    const removed = (table: string) => preview.removes.filter((item) => item.table === table).map((item) => item.id);
    const configIds = removed('interface_shared_configs');
    const configs: Array<{ source: string; target: string }> = configIds.length && !isConfig ? await manager.query(
      'SELECT source_instance_id::text AS source, target_instance_id::text AS target FROM interface_shared_configs WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [tenantId, configIds]) : [];
    const configEnds = await readCardDeployments(context, configs.flatMap((item) => [item.source, item.target]), rights.companies);
    const key = (end: ResolvedDeployment | null) => (end ? [end.application, end.environment, end.name ?? ''].join('|') : '');
    const rows = configs.map((item) => ({ source: configEnds.get(item.source) ?? null, target: configEnds.get(item.target) ?? null }))
      .sort((a, b) => `${key(a.source)}|${key(a.target)}`.localeCompare(`${key(b.source)}|${key(b.target)}`));
    const linkIds = removed('interface_connection_links');
    const links: string[] = (linkIds.length ? await manager.query(
      `SELECT concat_ws(' - ', c.connection_reference, c.name) AS label FROM interface_connection_links k JOIN connections c ON c.tenant_id = k.tenant_id AND c.id = k.connection_id
        WHERE k.tenant_id = $1 AND k.id = ANY($2::uuid[]) ORDER BY 1`, [tenantId, linkIds]) : []).map((item: { label: string }) => item.label);
    return { ...facts, ...(isConfig ? {} : { configs: { total: rows.length, rows: rows.slice(0, NAMED) } }),
      links: { count: links.length, names: rights.connections ? [...new Set(links)] : null }, manual: await readRiskModeReturns(context, configIds, 'shared_config_id') };
  }

  /** The instances a replacement of deployments gives an environment gap, by interface (in the order of their references) and by their tab's titles. */
  private async gaps(context: AiExecutionContextWithManager, preview: InterfaceSharingChangePreview): Promise<Facts['gaps']> {
    if (!preview.gaps.length) return { total: 0, rows: [] };
    const instances = preview.scope.interface_instances.filter((item) => preview.gaps.some((gap) => gap.interface_instance_id === item.id));
    const interfaces: Array<{ id: string; label: string }> = await context.manager.query(
      `SELECT id::text AS id, concat_ws(' - ', interface_reference, name) AS label FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY ${interfaceReferenceOrder()}`,
      [context.tenantId, [...new Set(instances.map((item) => item.interface_id))]]);
    const titles = [...await readInterfaceInstanceTitles(context.manager, context.tenantId, interfaces.map((item) => item.id))];
    // The gaps the path keeps or gains after the gesture; a gap it loses (`removed`, or changed to none) is not one.
    const rows = interfaces.flatMap((intf) => titles.filter(([id, title]) => title.interface_id === intf.id && instances.some((item) => item.id === id)).map(([id, title]) => {
      const after = (preview.gaps.find((gap) => gap.interface_instance_id === id)?.gaps ?? []).flatMap((gap) => (gap.after ? [gap.after] : []));
      return { interface: intf.label, title: { environment: title.environment, name: title.name, ...(title.unnamed === undefined ? {} : { unnamed: title.unnamed }) },
        cross: after.some((gap) => gap.cross_environment !== false), outside: after.some((gap) => gap.outside_interface_instance_environment !== false) };
    })).filter((row) => row.cross || row.outside);
    return { total: rows.length, rows: rows.slice(0, NAMED) };
  }

  interfaceCardReads(preview: AiMutationPreview) {
    const { facts } = preview.current_values?.card as Card;
    const ends = [...(facts.configs?.rows ?? []).flatMap((row) => [row.source, row.target]), facts.config?.source, facts.config?.target,
      ...(facts.differences ?? []).flatMap((row) => [row.before, row.after]).map((value) => (value && 'end' in value ? value.end : null))];
    const companies = ends.some((end) => !!end && !end.alone && (end.shared || !!end.companies?.length));
    const connections = !!(facts.links?.names?.length || facts.link);
    return { applications: true, companies, infrastructure: connections };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const { facts } = card;
    const deployment = (end: ResolvedDeployment | null) => (end ? endLabel(end, language) : '?');
    const valueText = (value: Value) => (!value ? null : 'end' in value ? deployment(value.end)
      : value.list ? catalogValueName(value.list, value as CatalogLabel, language) ?? value.label : value.label);
    const text = interfaceSharedDefinitionCardText(language, {
      action: card.action, name: facts.definition.name, leg: INTERFACE_LEG_TYPE_LABELS[language][facts.definition.leg] ?? facts.definition.leg,
      application: facts.definition.application, middleware: facts.definition.middleware, scope: facts.scope, confirm: facts.confirm,
      values: facts.definition.values.map((row) => ({ field: interfaceSharingFieldText(language, row.field), value: valueText(row.value) })),
      differences: (facts.differences ?? []).map((row) => ({ field: interfaceSharingFieldText(language, row.field), before: valueText(row.before), after: valueText(row.after) })),
      ...(facts.configs ? { configs: { total: facts.configs.total, rows: facts.configs.rows.map((row) => `${deployment(row.source)} → ${deployment(row.target)}`) } } : {}),
      links: facts.links, manual: facts.manual, check: facts.check, link: facts.link, risk: facts.risk,
      ...(facts.config ? { config: { source: deployment(facts.config.source), target: deployment(facts.config.target) } } : {}),
      ...(facts.gaps ? { gaps: { total: facts.gaps.total, rows: facts.gaps.rows.map((row) => ({ cross: row.cross, outside: row.outside,
        instance: `${row.interface} · ${interfaceInstanceTitleText(language, ENVIRONMENT_LABELS[language][row.title.environment] ?? row.title.environment, row.title)}` })) } } : {}),
    });
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale' ? { kind: 'stale' } : { kind: refusal.kind }) : undefined;
    const words = { name: facts.definition.name, middleware: card.middleware_ref };
    const action = interfaceSharedDefinitionActionText(language, card.action, words);
    const what = card.action.endsWith('_leg') ? 'Half-interface preview' : 'Change of the shared configuration';
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceSharedDefinitionActionText(language, card.action, words, true)}.`
          : preview.status === 'failed' ? preview.error_message || `${what} failed.` : `${what} ${preview.status}.`);
    return {
      target: { entity_type: 'applications', entity_id: preview.target_entity_id, ref: card.middleware_ref, title: card.middleware_title },
      changes: { interface_shared_definition: { label: INTERFACE_CARD_LABELS[card.action.endsWith('_leg') ? 'leg' : 'config'][language], from: null, to: errorMessage && refusal?.kind === 'read_right' ? errorMessage : text, format: 'markdown' } },
      summary, ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as Card;
    await applyInterfaceChange(this.changes, this.policy, context, preview, (reader) => this.assertCardHolds(context, reader, preview),
      { level: ADMIN.has(card.action) ? 'admin' : 'member' });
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
    const { companies, infrastructure: connections } = this.interfaceCardReads(preview);
    if ((companies && !await this.policy.canReadEntityType(context, 'companies', context.manager))
        || (connections && !await canNameInterfaceConnections(this.policy, context))) throw readRightInterfaceCard();
    const now = await this.facts(context, card, fresh, rights);
    // A homonym created since the card: said so, the tool could no longer tell them apart.
    if (now.homonyms) {
      throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_REFUSED_MESSAGE, { interface_change_refusal: { kind: card.action === 'create_shared_leg' ? 'shared_leg_taken' : 'shared_config_taken' } });
    }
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

/** The shared configurations of a half-interface between two deployments: the key the tool designates them by. */
function readConfigs(context: AiExecutionContextWithManager, definitionId: string, sourceId: string, targetId: string): Promise<Array<Record<string, string | null>>> {
  return context.manager.query(
    `SELECT id::text AS id, ${CONFIGURATION_VALUES.map((field) => `${field}::text AS ${field}`).join(', ')} FROM interface_shared_configs
      WHERE tenant_id = $1 AND shared_leg_id = $2 AND source_instance_id = $3 AND target_instance_id = $4 ORDER BY id`,
    [context.tenantId, definitionId, sourceId, targetId]);
}

/** A deployment as a card names it: its application, environment, name and companies (with the right on companies). */
const endLabel = (end: ResolvedDeployment, language: AiWriteLanguage) =>
  `${end.application} · ${aiDeploymentCardLabel(end, ENVIRONMENT_LABELS[language][end.environment] ?? end.environment, language)}`;

/** The command of the Legs tab, or of the Environments tab for a configuration, for a card's ids and values. */
function commandOf(base: Base): Record<string, unknown> {
  switch (base.action) {
    case 'create_shared_leg': return { operation: 'create_shared_leg', leg_type: base.leg, business_application_id: base.application_id,
      middleware_application_id: base.middleware_id, ...base.values };
    case 'update_shared_leg': return { operation: 'update_shared_leg', shared_leg_id: base.definition_id, ...base.values };
    case 'delete_shared_leg': return { operation: 'delete_shared_leg', shared_leg_id: base.definition_id };
    case 'create_shared_config': return { operation: 'create_shared_config', shared_leg_id: base.definition_id, source_instance_id: base.source_id,
      target_instance_id: base.target_id, ...base.values };
    case 'update_shared_config': return { operation: 'update_shared_config', shared_config_id: base.config_id, ...base.values };
    case 'delete_shared_config': return { operation: 'delete_shared_config', shared_config_id: base.config_id };
    case 'create_shared_link': return { operation: 'create_shared_link', shared_config_id: base.config_id, connection_id: base.connection_id, ...base.values };
    case 'delete_shared_link': return { operation: 'delete_shared_link', interface_connection_link_id: base.link_id };
  }
}
