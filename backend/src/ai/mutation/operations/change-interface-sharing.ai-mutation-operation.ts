import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { assertInterfaceWriter, stable } from '../../../interface-bindings/interface-instance-commands.service';
import type { InterfaceSharingChangePreview } from '../../../interface-bindings/interface-sharing-commands.service';
import { CONFIGURATION_VALUES, LEG_PROPERTIES } from '../../../interface-bindings/interface-sharing-rule';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import { readEffectiveLegs } from '../../../interfaces/interface-usage-read';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../../interfaces/services/interfaces-base.service';
import { catalogLabelsOf, ItOpsSettingsService, type CatalogLabel } from '../../../it-ops-settings/it-ops-settings.service';
import { catalogValueName, ENVIRONMENT_LABELS, type AiCatalogListName } from '../../ai-code-names';
import { aiDeploymentCardLabel } from '../../ai-deployment-read';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, deleteSharingLines, INTERFACE_LEG_TYPE_LABELS, interfaceChangeRefusalText, interfaceInstanceTitleText, interfaceSharingActionText, interfaceSharingCardText,
  interfaceSharingFieldText, previewSummaryText, type AiInterfaceDeleteSharing, type InterfaceRefusalKind, type InterfaceSharingAction,
  INTERFACE_CARD_LABELS,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import { readSharedConfigUsages } from '../ai-delete-mutation-support.service';
import {
  applyInterfaceChange, canNameInterfaceConnections, interfaceChangeReader, interfaceReferenceOrder, pickAttachmentInstance, previewInterfaceChange,
  readAttachmentTitles, readCardDeployments, readInstanceFacts, readRightInterfaceCard, readRiskModeReturns, resolveInterfaceDeployments, staleInterfaceCard,
  type ResolvedDeployment,
} from '../ai-interface-change';
import { readInterfaceInstanceTitles } from '../ai-interface-instance-titles';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';
import { END } from './change-interface-instances.ai-mutation-operation';

const TOOL = 'change_interface_sharing';
const ACTIONS = ['promote_leg', 'promote_binding', 'attach_leg', 'attach_binding', 'detach_binding', 'detach_leg'] as const;
/** The fields of each action besides `action`, `interface` and `leg`: any other is refused, so the card is the whole request. */
const FIELDS: Record<InterfaceSharingAction, string[]> = {
  promote_leg: ['name'], promote_binding: ['environment', 'instance'], attach_leg: ['half_interface', 'middleware'], attach_binding: ['environment', 'instance', 'source', 'target'],
  detach_binding: ['environment', 'instance'], detach_leg: [],
};
/** The values a card names from a catalog of the settings; the others are said as stored. */
export const SHARING_CATALOGS: Record<string, AiCatalogListName> = {
  trigger_type: 'interfaceTriggerTypes', integration_pattern: 'interfacePatterns', data_format: 'interfaceFormats',
  authentication_mode: 'interfaceAuthModes', status: 'lifecycleStates',
};
/** Other interfaces named on a card; the rest are counted. */
const NAMED_OTHERS = 10;
const SCREEN = 'on the Instances tab of the interface; nothing was prepared.';

export const ChangeInterfaceSharingInputSchema = z.object({
  action: z.enum(ACTIONS).describe('promote_leg: share a private leg as a new half-interface. attach_leg: make a private leg use an existing half-interface. '
    + 'promote_binding: share the saved private configuration of one binding on a leg that already uses a half-interface. '
    + 'attach_binding: make a binding of an instance (or its empty cell) use a shared configuration of the half-interface of its leg. '
    + 'detach_binding: make a binding of an instance independent of its shared configuration. detach_leg: make a leg independent of its half-interface, with its bindings.'),
  interface: z.string().trim().min(1).describe('The interface: its INT-n reference or its exact name.'),
  leg: z.enum(['extract', 'load']).describe('The leg of the interface, by its type: only an extract or a load is shared.'),
  name: z.string().trim().min(1).max(200).optional()
    .describe('promote_leg: the name of the new half-interface. Left out: "<from> → <to> · <interface>", when the interface declares one middleware.'),
  half_interface: z.string().trim().min(1).optional().describe('attach_leg: the half-interface, by its exact name.'),
  middleware: z.string().trim().min(1).optional().describe('attach_leg: its middleware (APP-n or name), only when several half-interfaces have that name.'),
  environment: z.enum(ENVIRONMENTS).optional().describe('promote_binding, attach_binding, detach_binding: the environment of the instance (its attachment).'),
  instance: z.string().trim().min(1).optional()
    .describe('promote_binding, attach_binding, detach_binding: the instance by its name or title ("No name 2"), only when its environment has several.'),
  source: END.optional().describe('attach_binding: the source deployment of the shared configuration.'),
  target: END.optional().describe('attach_binding: the target deployment of the shared configuration.'),
}).strict();

type Input = z.infer<typeof ChangeInterfaceSharingInputSchema>;
type Rights = { companies: boolean; connections: boolean };
/** A value as a card names it: a catalog value (named in each language), a deployment, a text; null when empty. */
type Value = { list?: AiCatalogListName; code?: string; label: string; translations?: CatalogLabel['translations'] } | { end: ResolvedDeployment } | null;
type Difference = { field: string; before: Value; after: Value };
type Links = { count: number; names: string[] | null };
type Title = { environment: string; name: string | null; unnamed?: number };
/** What a card shows beyond its command, read at the card and again under the command's locks at its approval. */
type Facts = {
  legs: number; leg_shared: string | null; confirm: boolean;
  definition?: { name: string; middleware: string } | null; middleware_id?: string | null; differences?: Difference[]; instances?: Title[]; others?: { names: string[]; total: number };
  instance?: Title | null; config?: { name: string; source: ResolvedDeployment | null; target: ResolvedDeployment | null; status: Value } | null;
  /** detach: the values kept as own, the bindings that leave their configuration, the links copied, the shared resources left behind. */
  kept?: Array<{ field: string; value: Value }>; leaving?: Array<{ instance: Title | null; source: ResolvedDeployment | null; target: ResolvedDeployment | null; status: Value; links: Links }>;
  moved?: number; titles?: Awaited<ReturnType<typeof readAttachmentTitles>>;
  copied?: Links; sharing?: Pick<AiInterfaceDeleteSharing, 'configs_kept' | 'configs_unused' | 'legs_unused'>;
  binding?: boolean; cells?: number; lost?: string[]; links?: { removed: Links; kept: Links; lost: Links; notes: boolean; serve: Links }; manual?: number; gaps?: { cross: boolean; outside: boolean };
};
/** The ids a card is about; the command written is rebuilt from them at the approval. */
type Base = {
  action: InterfaceSharingAction; interface_id: string; leg_id: string; leg: 'extract' | 'load'; name?: string; definition_id?: string;
  instance_id?: string; binding_id?: string | null; config_id?: string;
};
type Card = Base & { interface_ref: string; interface_title: string; rights: Rights; facts: Facts };
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other' };

@Injectable()
export class ChangeInterfaceSharingAiMutationOperation implements AiMutationOperation<Input> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to share a leg of an interface between interfaces, as the Instances tab of the interface does: share a private '
    + 'extract or load as a new half-interface, attach it to an existing half-interface, share an existing binding’s configuration, make a binding use a shared configuration, or make a binding or a leg '
    + 'independent again. '
    + 'Requires explicit user approval before execution.';
  readonly inputSchema = ChangeInterfaceSharingInputSchema;
  readonly inputSummary = {
    action: 'promote_leg, promote_binding, attach_leg, attach_binding, detach_binding or detach_leg.',
    interface: 'INT-n reference or exact name.',
    leg: 'extract or load.',
    name: 'promote_leg: the new half-interface\'s name; left out, the screen\'s when the interface declares one middleware.',
    half_interface: 'attach_leg: the half-interface by its exact name.',
    middleware: 'attach_leg: its middleware, only when several half-interfaces have that name.',
    environment: 'promote_binding, attach_binding, detach_binding: the environment of the instance.',
    instance: 'promote_binding, attach_binding, detach_binding: the instance by its name or title, only when the environment has several.',
    source: 'attach_binding: the configuration\'s source deployment (application, optional environment, deployment name or label, or company).',
    target: 'attach_binding: the configuration\'s target deployment, as source.',
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'interfaces',
    fields: ['interface_sharing'],
    reversible: false,
    prompt_hint: 'Use `change_interface_sharing` to share a leg between interfaces ("partage l\'extraction de INT-4", "rattache le chargement de INT-5 à la '
      + 'demi-interface X", "fais employer à l\'instance QA la configuration partagée"): `promote_leg` makes a private extract or load a new half-interface '
      + '(its bindings stay private); `attach_leg` makes it use an existing half-interface, named by its exact name (its middleware only when two have that name); '
      + '`promote_binding` shares the existing private configuration of a binding on a half-interface, moving its network links with it. '
      + 'Name the instance by its environment and, if several, its name or title ("No name 2"). '
      + '`attach_binding` makes the binding of an instance on a shared leg (or its empty cell) use a shared configuration of that half-interface, named by its '
      + 'two deployments as in `change_interface_instances`. `detach_binding` (the instance by its environment) and `detach_leg` make a binding or a leg '
      + 'independent again: they keep their values and get copies of the network links; the shared ones stay for the others. Never ask the person for an id; say leg (tronçon) to them, never binding. '
      + 'Changing a half-interface or a shared configuration for all is `change_interface_shared_definition`. The preview cannot be undone.',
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
    // The author as the commands check it (applications member, no restricted contributor), before any name is read.
    const reader = await interfaceChangeReader(this.policy, context);
    await assertInterfaceWriter(context.manager, reader);
    const extra = Object.keys(input).find((key) => !['action', 'interface', 'leg', ...FIELDS[input.action]].includes(key));
    if (extra) throw new BadRequestException(`${input.action} does not take ${extra}.`);
    const rights: Rights = {
      companies: await this.policy.canReadEntityType(context, 'companies', context.manager),
      connections: input.action !== 'promote_binding' && await canNameInterfaceConnections(this.policy, context, reader),
    };
    const { manager, tenantId } = context;
    const intf = await this.records.resolveRecordReference(context, 'interfaces', input.interface);
    const legs = (await readEffectiveLegs(manager, tenantId, [intf.id])).filter((row) => row.leg_type === input.leg);
    if (legs.length !== 1) throw new BadRequestException(legs.length ? `${intf.label} has ${legs.length} ${input.leg} legs: share them ${SCREEN}` : `${intf.label} has no ${input.leg} leg.`);
    const leg = legs[0];
    const base: Base = { action: input.action, interface_id: intf.id, leg_id: leg.id, leg: input.leg };
    let titles: Facts['titles'];
    let ends: ResolvedDeployment[] = [];
    if (input.action === 'promote_leg') {
      const [names] = await manager.query(
        `SELECT i.name, (SELECT a.name FROM applications a WHERE a.tenant_id = i.tenant_id AND a.id = CASE WHEN $3 THEN i.source_application_id ELSE i.target_application_id END) AS business
           FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, intf.id, input.leg === 'extract']);
      const { middleware, declared } = await promoteMiddleware(context, intf.id, leg.id, input.leg === 'extract');
      if (!input.name && !middleware && declared > 1) {
        throw new BadRequestException(`${intf.label} declares ${declared} middlewares and no instance of this leg tells which one: give the half-interface a name.`);
      }
      // The screen's name ("<application> → <middleware> · <interface>", in the direction of the leg), with the middleware the command takes, sent so the card says what is written.
      const [from, to] = input.leg === 'extract' ? [names?.business ?? '', middleware?.name] : [middleware?.name, names?.business ?? ''];
      base.name = input.name ?? (middleware ? `${from} → ${to} · ${names.name}` : undefined);
    } else if (input.action === 'attach_leg') {
      if (!input.half_interface) throw new BadRequestException('attach_leg names the half-interface (half_interface).');
      base.definition_id = await this.definitionId(context, input.half_interface, input.middleware, intf.id, input.leg);
    } else if (input.action === 'detach_leg') {
      if (!leg.shared_leg_id) throw new BadRequestException(`The ${input.leg} leg of ${intf.label} does not use a half-interface: it is already independent.`);
    } else {
      if (!input.environment || (input.action === 'attach_binding' && (!input.source || !input.target))) {
        throw new BadRequestException(`${input.action} names the environment of the instance${input.action === 'attach_binding'
          ? ' and the two deployments of the shared configuration (source and target)' : ''}.`);
      }
      if (!leg.shared_leg_id) {
        throw new BadRequestException(`The ${input.leg} leg of ${intf.label} does not use a half-interface: ${input.action !== 'detach_binding'
          ? 'share it or attach it to one first' : 'it is already independent'}.`);
      }
      titles = await readAttachmentTitles(context, intf.id, input.environment);
      base.instance_id = pickAttachmentInstance(titles, input.instance, `${intf.label} in ${input.environment}`).id;
      const cells: Array<{ id: string }> = await manager.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $2 AND interface_leg_id = $3',
        [tenantId, base.instance_id, leg.id]);
      if (cells.length > 1) throw new BadRequestException(`This instance has ${cells.length} ${input.leg} legs: change them ${SCREEN}`);
      base.binding_id = cells[0]?.id ?? null;
      if (input.action !== 'attach_binding') {
        if (!base.binding_id) throw new BadRequestException(`This instance has no ${input.leg} leg.`);
      } else {
        ends = await resolveInterfaceDeployments(context, this.records, rights.companies, [input.source!, input.target!], input.environment);
        const configs: Array<{ id: string }> = await manager.query(
          'SELECT id FROM interface_shared_configs WHERE tenant_id = $1 AND shared_leg_id = $2 AND source_instance_id = $3 AND target_instance_id = $4',
          [tenantId, leg.shared_leg_id, ends[0].id, ends[1].id]);
        if (configs.length !== 1) {
          throw new BadRequestException(`${configs.length ? `${configs.length} shared configurations` : 'No shared configuration'} of the half-interface "${leg.shared_leg_name}" `
            + `use these two deployments: choose one ${SCREEN}`);
        }
        base.config_id = configs[0].id;
      }
    }
    const label = (end: ResolvedDeployment) => `${end.application} · ${aiDeploymentCardLabel(end, ENVIRONMENT_LABELS.en[end.environment] ?? end.environment, 'en')}`;
    const endOf = (key: string) => (ends.length && (key === 'new' || key === base.binding_id) ? { step: `${input.leg} leg`, source: label(ends[0]), target: label(ends[1]) } : null);
    const preview = await previewInterfaceChange(this.changes, reader, context, commandOf(base), endOf) as unknown as InterfaceSharingChangePreview;
    // A gesture that would change nothing (a leg or a binding already shared) is a blocker of the preview: no card says "changed".
    const facts = await this.facts(context, base, preview, rights);
    if (input.action === 'promote_binding' && (facts.instance?.environment !== input.environment
      || facts.legs !== 1 || facts.leg_shared !== leg.shared_leg_id || stable(facts.titles) !== stable(titles)
      || (await this.records.resolveRecordReference(context, 'interfaces', intf.id)).label !== intf.label)) {
      throw new BadRequestException('The instance changed meanwhile: prepare the card again.');
    }
    return {
      targetEntityType: 'interfaces',
      targetEntityId: intf.id,
      mutationInput: { command: commandOf(base), fingerprint: preview.fingerprint },
      currentValues: { card: { ...base, interface_ref: intf.ref ?? intf.label, interface_title: intf.label, rights, facts } satisfies Card },
    };
  }

  /**
   * The half-interface of a name (exact, without case) that fits the leg: its type and the application at that end of the
   * interface, read directly. Several through different middlewares: refused with them unless `middleware` tells them apart;
   * several left through one middleware: told apart on the Instances tab only.
   */
  private async definitionId(context: AiExecutionContextWithManager, name: string, middleware: string | undefined, interfaceId: string, leg: 'extract' | 'load'): Promise<string> {
    const rows: Array<{ id: string; middleware: string; reference: string | null }> = await context.manager.query(
      `SELECT d.id::text AS id, m.name AS middleware, m.sequential_id AS reference FROM interface_shared_legs d
         JOIN applications m ON m.tenant_id = d.tenant_id AND m.id = d.middleware_application_id
         JOIN interfaces i ON i.tenant_id = d.tenant_id AND i.id = $3
        WHERE d.tenant_id = $1 AND lower(d.name) = lower($2) AND d.leg_type = $4
          AND d.business_application_id = CASE WHEN $4 = 'extract' THEN i.source_application_id ELSE i.target_application_id END
        ORDER BY lower(m.name), m.sequential_id, d.id`, [context.tenantId, name.trim(), interfaceId, leg]);
    const said = middleware?.trim().toLowerCase();
    const found = said ? rows.filter((row) => row.middleware.toLowerCase() === said || row.reference?.toLowerCase() === said) : rows;
    if (found.length === 1) return found[0].id;
    if (!found.length) throw new NotFoundException(`No half-interface named "${name}"${middleware ? ` through ${middleware}` : ''} fits the ${leg} leg of this interface.`);
    const through = [...new Set(found.map((row) => `through ${row.middleware}${row.reference ? ` (${row.reference})` : ''}`))];
    // Each candidate has its own middleware, by name or at least by reference: `middleware` can still tell them apart.
    if (through.length === found.length) {
      throw new BadRequestException(`"${name}" names ${found.length} half-interfaces: ${through.join('; ')}. Ask the person which one, then name its middleware `
        + `(middleware)${said ? ', by its reference since the name is shared' : ''}; nothing was prepared.`);
    }
    throw new BadRequestException(`"${name}" names ${found.length} half-interfaces ${through.length === 1 ? through[0] : 'here'} for this leg, which only the Instances tab `
      + 'of the interface tells apart: the leg is attached there; nothing was prepared.');
  }

  /**
   * What the card shows besides its command, from the database and the server's preview: the leg as found, then for
   * `attach_leg` the half-interface, the values replaced, the instances of the interface and the other interfaces that use
   * it; for `attach_binding` the instance, the configuration, the values and network links the binding gains or loses,
   * the connections back to manual risk, the environment gaps and the other interfaces that use the configuration.
   * Companies and connections named with the person's rights at the card only. A few statements, never one per row.
   */
  private async facts(context: AiExecutionContextWithManager, base: Base, preview: InterfaceSharingChangePreview, rights: Rights): Promise<Facts> {
    const { manager, tenantId } = context;
    const legs = (await readEffectiveLegs(manager, tenantId, [base.interface_id])).filter((row) => row.leg_type === base.leg);
    const facts: Facts = { legs: legs.length, leg_shared: legs.find((row) => row.id === base.leg_id)?.shared_leg_id ?? null, confirm: preview.requires_confirmation };
    if (base.action === 'promote_leg') {
      const { middleware } = await promoteMiddleware(context, base.interface_id, base.leg_id, base.leg === 'extract');
      return { ...facts, definition: { name: base.name ?? '', middleware: middleware?.name ?? '' }, middleware_id: middleware?.id ?? null };
    }
    const catalogs = catalogLabelsOf(await this.settings.getSettingsForWrite(tenantId, manager));
    const titles = await readInterfaceInstanceTitles(manager, tenantId, [base.interface_id]);
    const title = ({ environment, name, unnamed }: { environment: string; name: string | null; unnamed?: number }): Title =>
      ({ environment, name, ...(unnamed === undefined ? {} : { unnamed }) });
    if (base.action === 'promote_binding') {
      // Only this saved cell moves. The screen counts the moved links from the command's preview.
      const owner = titles.get(base.instance_id!);
      const leg = legs.find((row) => row.id === base.leg_id);
      const cell = (await readInstanceFacts(context, base.interface_id, base.instance_id!, { ...rights, connections: false }))?.bindings
        .find((row) => row.id === base.binding_id && row.leg_id === base.leg_id);
      const affected = preview.scope.interface_instances;
      if (!cell || !owner || !leg?.shared_leg_id || affected.length !== 1 || affected[0].id !== base.instance_id
        || affected[0].environment !== owner.environment || preview.blockers.length) throw staleInterfaceCard();
      const count = preview.updates.filter((item) => item.table === 'interface_connection_links').length;
      if (count !== cell.links) throw staleInterfaceCard();
      return { ...facts, instance: title(owner), titles: await readAttachmentTitles(context, base.interface_id, owner.environment),
        config: { name: leg.shared_leg_name ?? '', source: cell.source, target: cell.target, status: null },
        moved: count };
    }
    const otherIds = preview.scope.interface_ids.filter((id) => id !== base.interface_id);
    const others: string[] = (await manager.query(
      `SELECT concat_ws(' - ', interface_reference, name) AS label FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY ${interfaceReferenceOrder()} LIMIT $3`,
      [tenantId, otherIds, NAMED_OTHERS])).map((row: { label: string }) => row.label);
    const rows = preview.differences.filter((row) => (base.action === 'attach_leg' ? row.table === 'interface_legs' : row.table === 'interface_bindings'))
      .filter((row, index, all) => all.findIndex((other) => other.field === row.field) === index);
    const ids = (field: (name: string) => boolean) => rows.flatMap((row) => (field(row.field) ? [row.before, row.after].filter((id): id is string => !!id) : []));
    const [config] = base.config_id ? await manager.query(
      `SELECT c.source_instance_id::text AS source, c.target_instance_id::text AS target, c.status, d.name FROM interface_shared_configs c
         JOIN interface_shared_legs d ON d.tenant_id = c.tenant_id AND d.id = c.shared_leg_id WHERE c.tenant_id = $1 AND c.id = $2`, [tenantId, base.config_id]) : [];
    // detach: the bindings that leave their configuration (the one named, or every shared one of the leg) and their configurations, as stored.
    const detaching = base.action === 'detach_binding' || base.action === 'detach_leg';
    const leaving: Array<{ id: string; instance: string; config: string; status: string | null }> = detaching ? await manager.query(
      `SELECT id::text AS id, interface_instance_id::text AS instance, shared_config_id::text AS config, status FROM interface_bindings
        WHERE tenant_id = $1 AND shared_config_id IS NOT NULL AND ${base.action === 'detach_binding' ? 'id' : 'interface_leg_id'} = $2 ORDER BY id`,
      [tenantId, base.action === 'detach_binding' ? base.binding_id : base.leg_id]) : [];
    const configs = new Map<string, Record<string, string | null>>((leaving.length ? await manager.query(
      `SELECT id::text AS id, source_instance_id::text AS source, target_instance_id::text AS target, ${CONFIGURATION_VALUES.map((field) => `${field}::text AS ${field}`).join(', ')}
         FROM interface_shared_configs WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, leaving.map((row) => row.config)]) : [])
      .map((row: Record<string, string | null>) => [row.id!, row]));
    const stored = [...configs.values()];
    const ends = await readCardDeployments(context, [...ids((field) => field.endsWith('_instance_id') || field === 'job_runner'), ...(config ? [config.source, config.target] : []),
      ...stored.flatMap((row) => [row.source!, row.target!])], rights.companies);
    const tools = new Map<string, string>((await manager.query(
      `SELECT id::text AS id, concat_ws(' - ', sequential_id, name) AS label FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, [...ids((field) => field === 'integration_tool_application_id'), ...stored.flatMap((row) => (row.integration_tool_application_id ? [row.integration_tool_application_id] : []))]]))
      .map((row: { id: string; label: string }) => [row.id, row.label]));
    const value = (field: string, code: string | null): Value => {
      if (code === null || code === '') return null;
      const list = SHARING_CATALOGS[field];
      if (list) {
        const option = catalogs[list]?.find((row) => row.code === code);
        return { list, code, label: option?.label ?? code, ...(option?.translations ? { translations: option.translations } : {}) };
      }
      if (field === 'job_runner' && !ends.has(code.toLowerCase())) return { label: preview.runners?.[code]?.kind === 'server' ? (preview.runners[code] as { name?: string }).name ?? '?' : '?' };
      if (field.endsWith('_instance_id') || field === 'job_runner') return ends.has(code.toLowerCase()) ? { end: ends.get(code.toLowerCase())! } : { label: '?' };
      return { label: field === 'integration_tool_application_id' ? tools.get(code) ?? '?' : code };
    };
    const shared = { differences: rows.map((row) => ({ field: row.field, before: value(row.field, row.before), after: value(row.field, row.after) })),
      others: { names: others, total: otherIds.length } };
    if (detaching) return { ...facts, others: shared.others, ...await this.detachFacts(context, base, { legs, titles, leaving, configs, ends, value, rights }) };
    if (base.action === 'attach_leg') {
      const [definition] = await manager.query(`SELECT d.name, m.name AS middleware FROM interface_shared_legs d
        JOIN applications m ON m.tenant_id = d.tenant_id AND m.id = d.middleware_application_id WHERE d.tenant_id = $1 AND d.id = $2`, [tenantId, base.definition_id]);
      return { ...facts, ...shared, definition: definition ? { name: definition.name, middleware: definition.middleware } : null, instances: [...titles.values()].map(title) };
    }
    const loss = preview.losses.find((row) => row.interface_binding_id === base.binding_id);
    // The command removes every own link of the binding (those to connections the configuration serves too, with their
    // notes); the configuration's links serve it instead. Both counts and names require Infrastructure.
    type LinkRow = { connection_id: string; notes: string | null; label: string };
    const links = (owner: 'interface_binding_id' | 'shared_config_id', id: string | null | undefined): Promise<LinkRow[]> => (id ? manager.query(
      `SELECT k.connection_id::text AS connection_id, k.notes, concat_ws(' - ', c.connection_reference, c.name) AS label FROM interface_connection_links k
         JOIN connections c ON c.tenant_id = k.tenant_id AND c.id = k.connection_id WHERE k.tenant_id = $1 AND k.${owner} = $2 ORDER BY 3, 1`, [tenantId, id]) : Promise.resolve([]));
    const own = await links('interface_binding_id', base.binding_id);
    const serve = await links('shared_config_id', base.config_id);
    const served = new Set(serve.map((row) => row.connection_id));
    const named = (rows: LinkRow[]): Links => ({ count: rows.length, names: rights.connections ? rows.map((row) => row.label) : null });
    const [{ cells }] = await manager.query('SELECT count(*)::int AS cells FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $2 AND interface_leg_id = $3',
      [tenantId, base.instance_id, base.leg_id]);
    const gaps = (preview.gaps.find((row) => row.interface_instance_id === base.instance_id)?.gaps ?? []).flatMap((gap) => (gap.after ? [gap.after] : []));
    const instance = base.instance_id ? titles.get(base.instance_id) : undefined;
    return {
      ...facts, ...shared, binding: !!base.binding_id, cells, instance: instance ? title(instance) : null,
      config: config ? { name: config.name, source: ends.get(config.source) ?? null, target: ends.get(config.target) ?? null, status: value('status', config.status) } : null,
      lost: loss?.fields ?? [],
      links: { removed: named(own), kept: named(own.filter((row) => served.has(row.connection_id))), lost: named(own.filter((row) => !served.has(row.connection_id))),
        notes: own.some((row) => !!row.notes?.trim()), serve: named(serve) },
      manual: base.binding_id ? await readRiskModeReturns(context, [base.binding_id]) : 0,
      gaps: { cross: gaps.some((row) => row.cross_environment !== false), outside: gaps.some((row) => row.outside_interface_instance_environment !== false) },
    };
  }

  /**
   * What making a binding or a leg independent writes, as the command does it: each binding that leaves its configuration
   * takes its values and copies of its network links (notes included; no connection changes risk, the configuration keeps its
   * links); a leg takes the values of its half-interface. The configurations and the half-interface stay, used by others or
   * left without usage (kept). Bindings by the tab's order of their instances.
   */
  private async detachFacts(context: AiExecutionContextWithManager, base: Base, read: {
    legs: Awaited<ReturnType<typeof readEffectiveLegs>>; titles: Awaited<ReturnType<typeof readInterfaceInstanceTitles>>; leaving: Array<{ instance: string; config: string; status: string | null }>;
    configs: Map<string, Record<string, string | null>>; ends: Map<string, ResolvedDeployment>; value: (field: string, code: string | null) => Value; rights: Rights;
  }): Promise<Partial<Facts>> {
    const { manager, tenantId } = context;
    const { legs, titles, configs, ends, value, rights } = read;
    const links: Array<{ config: string; label: string }> = read.leaving.length ? await manager.query(
      `SELECT k.shared_config_id::text AS config, concat_ws(' - ', c.connection_reference, c.name) AS label FROM interface_connection_links k
         JOIN connections c ON c.tenant_id = k.tenant_id AND c.id = k.connection_id WHERE k.tenant_id = $1 AND k.shared_config_id = ANY($2::uuid[]) ORDER BY 2, 1`,
      [tenantId, read.leaving.map((row) => row.config)]) : [];
    const named = (labels: string[]): Links => ({ count: labels.length, names: rights.connections ? labels : null });
    const order = [...titles.keys()];
    const title = (id: string): Title | null => {
      const row = titles.get(id);
      return row ? { environment: row.environment, name: row.name, ...(row.unnamed === undefined ? {} : { unnamed: row.unnamed }) } : null;
    };
    const leaving = [...read.leaving].sort((a, b) => order.indexOf(a.instance) - order.indexOf(b.instance)).map((row) => {
      const config = configs.get(row.config);
      return { instance: title(row.instance), source: config ? ends.get(config.source!) ?? null : null, target: config ? ends.get(config.target!) ?? null : null,
        status: value('status', row.status), links: named(links.filter((link) => link.config === row.config).map((link) => link.label)) };
    });
    const leg = legs.find((row) => row.id === base.leg_id);
    const held: Record<string, unknown> | undefined = base.action === 'detach_binding' ? { ...configs.get(read.leaving[0]?.config ?? ''), status: read.leaving[0]?.status } : leg as unknown as Record<string, unknown> | undefined;
    const fields: readonly string[] = base.action === 'detach_binding' ? CONFIGURATION_VALUES : LEG_PROPERTIES;
    const [definition] = leg?.shared_leg_id ? await manager.query(
      `SELECT d.name, m.name AS middleware, (SELECT count(*)::int FROM interface_legs o WHERE o.tenant_id = d.tenant_id AND o.shared_leg_id = d.id AND o.id <> $3) AS others
         FROM interface_shared_legs d JOIN applications m ON m.tenant_id = d.tenant_id AND m.id = d.middleware_application_id WHERE d.tenant_id = $1 AND d.id = $2`,
      [tenantId, leg.shared_leg_id, base.leg_id]) : [];
    const usage = await readSharedConfigUsages(context, base.action === 'detach_binding' ? 'id' : 'interface_leg_id', base.action === 'detach_binding' ? base.binding_id! : base.leg_id);
    return {
      kept: held ? fields.flatMap((field) => { const kept = value(field, (held[field] as string | null) ?? null); return kept ? [{ field, value: kept }] : []; }) : [],
      // A leg's card names the links on each binding: its total is a count.
      leaving, copied: base.action === 'detach_leg' ? { count: leaving.reduce((sum, row) => sum + row.links.count, 0), names: null }
        : named(leaving.flatMap((row) => row.links.names ?? Array(row.links.count).fill(''))),
      sharing: { ...usage, legs_unused: base.action === 'detach_leg' && definition && !definition.others ? [definition.name] : [] },
      ...(base.action === 'detach_leg'
        ? { definition: definition ? { name: definition.name, middleware: definition.middleware } : null }
        : { instance: base.instance_id ? title(base.instance_id) : null,
          config: { name: definition?.name ?? '', source: leaving[0]?.source ?? null, target: leaving[0]?.target ?? null, status: null } }),
    };
  }

  interfaceCardReads(preview: AiMutationPreview) {
    const { facts } = preview.current_values?.card as Card;
    const ends = [facts.config?.source, facts.config?.target, ...(facts.differences ?? []).flatMap((row) => [row.before, row.after])
      .map((value) => (value && 'end' in value ? value.end : null)), ...(facts.leaving ?? []).flatMap((row) => [row.source, row.target])];
    const companies = ends.some((end) => !!end && !end.alone && (end.shared || !!end.companies?.length));
    const connections = !!facts.moved || [facts.links?.removed, facts.links?.serve, facts.copied].some(row => !!row?.count)
      || facts.leaving?.some(row => !!row.links.count)
      // A place that is no deployment is a server.
      || facts.differences?.some(row => row.field === 'job_runner' && [row.before, row.after].some(value => !!value && !('end' in value)));
    return { applications: true, companies, infrastructure: connections };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const { facts } = card;
    const env = (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
    const deployment = (end: ResolvedDeployment | null) => (end ? `${end.application} · ${aiDeploymentCardLabel(end, env(end.environment), language)}` : '?');
    const valueText = (value: Value) => (!value ? null : 'end' in value ? deployment(value.end)
      : value.list ? catalogValueName(value.list, value as CatalogLabel, language) ?? value.label : value.label);
    const leg = INTERFACE_LEG_TYPE_LABELS[language][card.leg] ?? card.leg;
    const environments = (codes: string) => codes.split(' → ').map(env).join(' → ');
    const instance = facts.instance ? interfaceInstanceTitleText(language, env(facts.instance.environment), facts.instance) : '';
    const text = interfaceSharingCardText(language, {
      action: card.action, leg, name: card.name ?? facts.definition?.name ?? facts.config?.name ?? '', instance, middleware: facts.definition?.middleware,
      ...(facts.config ? { ends: { source: deployment(facts.config.source), target: deployment(facts.config.target) } } : {}),
      ...(card.action === 'attach_binding' && !facts.binding ? { created: { status: valueText(facts.config?.status ?? null) } } : {}),
      differences: (facts.differences ?? []).map((row) => ({ field: interfaceSharingFieldText(language, row.field), before: valueText(row.before), after: valueText(row.after) })),
      lost: (facts.lost ?? []).map((field) => interfaceSharingFieldText(language, field)), links: facts.links, manual: facts.manual, gaps: facts.gaps,
      ...(facts.instances ? { instances: facts.instances.map((row) => interfaceInstanceTitleText(language, env(row.environment), row)) } : {}),
      others: facts.others, confirm: facts.confirm, moved: facts.moved,
      ...(facts.kept ? { kept: facts.kept.map((row) => ({ field: interfaceSharingFieldText(language, row.field), value: valueText(row.value) ?? '' })) } : {}),
      ...(facts.leaving && card.action === 'detach_leg' ? { leaving: facts.leaving.map((row) => ({
        instance: row.instance ? interfaceInstanceTitleText(language, env(row.instance.environment), row.instance) : '?',
        ends: `${deployment(row.source)} → ${deployment(row.target)}`, status: valueText(row.status), links: row.links })) } : {}),
      ...(facts.copied ? { copied: facts.copied } : {}),
      ...(facts.sharing ? { sharing: deleteSharingLines(language, { instances: [], ...facts.sharing,
        configs_kept: facts.sharing.configs_kept.map((row) => ({ ...row, environment: environments(row.environment) })),
        configs_unused: facts.sharing.configs_unused.map((row) => ({ ...row, environment: environments(row.environment) })) }, language === 'fr' ? ' : ' : ': ') } : {}),
    });
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale' ? { kind: 'stale' } : { kind: refusal.kind }) : undefined;
    const words = { leg, instance, ref: card.interface_ref };
    const action = interfaceSharingActionText(language, card.action, words);
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceSharingActionText(language, card.action, words, true)}.`
          : preview.status === 'failed' ? preview.error_message || 'Interface sharing preview failed.' : `Interface sharing preview ${preview.status}.`);
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.interface_ref, title: card.interface_title },
      changes: { interface_sharing: { label: INTERFACE_CARD_LABELS.sharing[language], from: null, to: errorMessage && refusal?.kind === 'read_right' ? errorMessage : text, format: 'markdown' } },
      summary, ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    await applyInterfaceChange(this.changes, this.policy, context, preview, (reader) => this.assertCardHolds(context, reader, preview));
  }

  /**
   * The card read again under the command's own locks: its preview runs first (read only), which takes them in the
   * command's order (the tenant's settings, applications, deployments, the interfaces that start or use the shared
   * resources, their instances, the shared resources, bindings and links), so no other order is ever taken. Then the
   * command stored must be the card's, the rights its names needed held, and everything it shows the same.
   */
  private async assertCardHolds(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as Card;
    const command = preview.mutation_input?.command as Record<string, unknown>;
    // The command stored is the card's (its ids), whatever wrote it.
    if (stable(command) !== stable(commandOf(card))) throw staleInterfaceCard();
    const fresh = await this.changes.preview({ command }, reader, { manager: context.manager }) as InterfaceSharingChangePreview;
    if (card.action === 'promote_binding') {
      const current = await this.records.resolveRecordReference(context, 'interfaces', card.interface_id);
      if (current.label !== card.interface_title || current.id !== preview.target_entity_id) throw staleInterfaceCard();
    }
    const { facts, rights } = card;
    const { companies, infrastructure: connections } = this.interfaceCardReads(preview);
    if ((companies && !await this.policy.canReadEntityType(context, 'companies', context.manager))
        || (connections && !await canNameInterfaceConnections(this.policy, context))) throw readRightInterfaceCard();
    if (stable(await this.facts(context, card, fresh, rights)) !== stable(facts)) throw staleInterfaceCard();
  }
}

/** The command of the Instances tab for a card's ids; `promote_leg` never takes the binding ids (its bindings stay private, as on the screen). */
function commandOf(base: Base): Record<string, unknown> {
  switch (base.action) {
    case 'promote_leg': return { operation: 'promote_leg', interface_leg_id: base.leg_id, ...(base.name ? { name: base.name } : {}) };
    case 'attach_leg': return { operation: 'attach_leg', interface_leg_id: base.leg_id, shared_leg_id: base.definition_id };
    case 'attach_binding': return { operation: 'attach_binding', shared_config_id: base.config_id,
      ...(base.binding_id ? { interface_binding_id: base.binding_id } : { interface_instance_id: base.instance_id, interface_leg_id: base.leg_id }) };
    case 'promote_binding': return { operation: 'promote_binding', interface_binding_id: base.binding_id };
    case 'detach_binding': return { operation: 'detach_binding', interface_binding_id: base.binding_id };
    case 'detach_leg': return { operation: 'detach_leg', interface_leg_id: base.leg_id };
  }
}

/**
 * The middleware `promote_leg` gives the new half-interface, by the command's rule (`InterfaceSharingCommandsService`,
 * `promote_leg`): the relay application its bindings reach (the lowest id when several, which the command then refuses),
 * else the only middleware the interface declares; `declared`: how many it declares.
 */
export async function promoteMiddleware(context: AiExecutionContextWithManager, interfaceId: string, legId: string, extract: boolean) {
  const [row]: Array<{ relays: string[]; declared: string[] }> = await context.manager.query(
    `SELECT ARRAY(SELECT DISTINCT d.application_id::text FROM interface_bindings b
                   JOIN app_instances d ON d.tenant_id = b.tenant_id AND d.id = CASE WHEN $4 THEN b.target_instance_id ELSE b.source_instance_id END
                  WHERE b.tenant_id = $1 AND b.interface_leg_id = $3) AS relays,
            ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m WHERE m.tenant_id = $1 AND m.interface_id = $2) AS declared`,
    [context.tenantId, interfaceId, legId, extract]);
  const id = [...row.relays].sort()[0] ?? (row.declared.length === 1 ? row.declared[0] : null);
  const [app] = id ? await context.manager.query('SELECT name FROM applications WHERE tenant_id = $1 AND id = $2', [context.tenantId, id]) : [];
  return { middleware: id ? { id, name: String(app?.name ?? '?') } : null, declared: row.declared.length };
}
