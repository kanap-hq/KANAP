import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { codedErrorOf } from '../../../applications/application-rules';
import { assertInterfaceWriter, interfaceNotFound, stable, type InterfaceChangeBlocker } from '../../../interface-bindings/interface-instance-commands.service';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import type { InterfaceRouteChangePreview } from '../../../interfaces/interface-route-change';
import { readEffectiveLegs } from '../../../interfaces/interface-usage-read';
import { ROUTE_TYPES, type InterfaceUsageReader, type RouteType } from '../../../interfaces/services/interfaces-base.service';
import { ENVIRONMENT_LABELS, ROUTE_TYPE_LABELS } from '../../ai-code-names';
import { aiDeploymentCardLabel } from '../../ai-deployment-read';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, INTERFACE_LEG_TYPE_LABELS, interfaceChangeRefusalText, interfaceInstanceTitleText, interfaceRouteActionText, interfaceRouteCardText,
  interfaceRouteRuleText, previewSummaryText, type InterfaceRefusalKind, type InterfaceRouteField,
  INTERFACE_CARD_LABELS,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, assertInterfaceTargetModel, interfaceBlockerSentence, interfaceChangeReader, previewInterfaceChange, readCardDeployments,
  readRightInterfaceCard, readRiskModeReturns, staleInterfaceCard, type ResolvedDeployment,
} from '../ai-interface-change';
import { readInterfaceInstanceTitles } from '../ai-interface-instance-titles';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';

const TOOL = 'change_interface_route';
/** The legs a route type creates, in their order (`replaceDefaultLegs`). */
const ROUTE_LEGS: Record<RouteType, string[]> = { direct: ['direct'], via_middleware: ['extract', 'transform', 'load'] };
const LEG_TYPES = ['extract', 'transform', 'load', 'direct'] as const;
const CHOICES = [...LEG_TYPES, 'remove'] as const;
/** The fields of the command a card says, in the order of the Overview. */
const FIELDS: Array<[InterfaceRouteField, string]> = [['route', 'integration_route_type'], ['source', 'source_application_id'],
  ['target', 'target_application_id'], ['middleware', 'middleware_application_ids']];
/** Rows a card or a refusal names; the rest are counted. */
const NAMED = 20;
const WAY_OUT = 'Change or remove what blocks first (a binding with change_interface_instances, a half-interface with change_interface_sharing, '
  + 'the companies of the interface on its page), or keep the current applications; nothing was prepared.';

const RULE = z.object({
  rule: z.string().trim().min(1).describe('The mapping rule, by its title.'),
  leg: z.enum(LEG_TYPES).optional().describe('Its leg today, only when two rules of the interface share the title.'),
  to: z.enum(CHOICES).describe('A leg of the new route it moves to, or remove.'),
}).strict();

export const ChangeInterfaceRouteInputSchema = z.object({
  interface: z.string().trim().min(1).describe('The interface: its INT-n reference or its exact name.'),
  route_type: z.enum(ROUTE_TYPES).optional().describe('The new route type. A new type replaces the legs and removes every instance, binding and private network link.'),
  source: z.string().trim().min(1).optional().describe('The new source application: its APP-n reference or exact name.'),
  target: z.string().trim().min(1).optional().describe('The new target application: its APP-n reference or exact name.'),
  middleware: z.array(z.string().trim().min(1)).max(20).optional()
    .describe('The middleware applications, all of them (APP-n references or exact names): replaces the list; an empty list removes them. '
      + 'A via_middleware route only: a new direct route removes them.'),
  mapping_rules: z.array(RULE).max(200).optional()
    .describe('With a new route type only: for each mapping rule limited to a leg the new route removes, where it goes, as the person chooses.'),
  other_rules: z.enum(CHOICES).optional()
    .describe('With a new route type only, when the person gives one choice for every mapping rule not named in mapping_rules.'),
}).strict();

type Input = z.infer<typeof ChangeInterfaceRouteInputSchema>;
type Rights = { companies: boolean; connections: boolean };
type Title = { environment: string; name: string | null; unnamed?: number };
type Capped<T> = { total: number; rows: T[] };
/** What a card shows, read at the card and again under the command's locks at its approval. */
type Facts = {
  interface: string;
  /** Route codes, application labels (APP-n - name). */
  fields: Array<{ field: InterfaceRouteField; before: string[]; after: string[] }>;
  changed: boolean; instances: Capped<Title>;
  bindings: Capped<{ instance: Title | null; leg: string; source: ResolvedDeployment; target: ResolvedDeployment }>;
  links: number; unlinked: { count: number; names: string[] | null }; manual: number; kept: { definitions: string[]; configs: string[] }; legs: string[];
  /** Mapping rules by title ('' for a rule without one) and leg today. */
  moved: Capped<{ title: string; from: string; to: string }>; removed: Capped<{ title: string; from: string }>; confirm: boolean;
};
type Card = { interface_ref: string; interface_title: string; command: Record<string, unknown>; rights: Rights; facts: Facts };
type Rule = { id: string; title: string; leg: string };
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other' };

@Injectable()
export class ChangeInterfaceRouteAiMutationOperation implements AiMutationOperation<Input> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to change the route of an interface: its route type, source application, target application or middleware '
    + 'applications, as the route change of the interface page does. Requires explicit user approval before execution.';
  readonly inputSchema = ChangeInterfaceRouteInputSchema;
  readonly inputSummary = {
    interface: 'INT-n reference or exact name.',
    route_type: 'direct or via_middleware.',
    source: 'APP-n reference or exact name.',
    target: 'APP-n reference or exact name.',
    middleware: 'All the middleware applications (APP-n or exact names); an empty list removes them; none with a direct route.',
    mapping_rules: 'New route type only: rule (title), leg (its leg today, when two share the title), to (a leg of the new route, or remove).',
    other_rules: 'New route type only: one choice for every rule not named.',
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'interfaces',
    fields: ['interface_route'],
    reversible: false,
    prompt_hint: 'Use `change_interface_route` to change the route type, the source, the target or the middleware applications of an interface ("passe '
      + 'INT-4 en direct", "la cible de INT-4 devient APP-7", "ajoute Hub comme middleware de INT-4"): the interface by its INT-n reference, each '
      + 'application by its APP-n reference or exact name, the middleware as the whole new list. A new route type replaces the legs and removes every '
      + 'instance, binding and private network link of the interface: the card says so. Each mapping rule limited to a removed leg then needs the '
      + 'person\'s choice, a leg of the new route or its removal (mapping_rules); without it the tool lists the rules to ask about. Never choose for '
      + 'the person, never ask for an id. The preview cannot be undone.',
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly records: AiBusinessRecordMutationSupportService,
    private readonly changes: InterfaceChangesService,
  ) {}

  resolveWriteFamily(): string {
    return 'interfaces';
  }

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: Input): Promise<AiPreparedMutationPreview> {
    assertInterfaceTargetModel();
    // The author as the command checks it (applications member, no restricted contributor), before any name is read.
    const reader = await interfaceChangeReader(this.policy, context);
    await assertInterfaceWriter(context.manager, reader);
    if (input.route_type === undefined && input.source === undefined && input.target === undefined && input.middleware === undefined) {
      throw new BadRequestException('Say what changes: the route type, the source, the target or the middleware applications; nothing was prepared.');
    }
    const { manager, tenantId } = context;
    const rights: Rights = {
      companies: await this.policy.canReadEntityType(context, 'companies', manager),
      connections: await this.policy.canReadEntityType(context, 'connections', manager),
    };
    const intf = await this.records.resolveRecordReference(context, 'interfaces', input.interface);
    const now = await readRoute(context, intf.id);
    const app = async (ref: string) => (await this.records.resolveRecordReference(context, 'applications', ref)).id;
    // Only what changes is written and said.
    const command: Record<string, unknown> = { operation: 'change_interface_route', interface_id: intf.id };
    if (input.route_type !== undefined && input.route_type !== now.route) command.integration_route_type = input.route_type;
    for (const [field, said] of [['source_application_id', input.source], ['target_application_id', input.target]] as const) {
      if (said === undefined) continue;
      const id = await app(said);
      if (id !== now[field]) command[field] = id;
    }
    // As the page: a direct route has no middleware (the new one clears them), and only an application marked for data integration is one.
    const direct = (input.route_type ?? now.route) === 'direct';
    if (direct && input.middleware?.length) {
      throw new BadRequestException('A direct route has no middleware applications: give middleware only with the route type via_middleware; nothing was prepared.');
    }
    if (input.middleware !== undefined) {
      const ids: string[] = [];
      for (const ref of input.middleware) ids.push(await app(ref));
      const sorted = [...new Set(ids)].sort();
      const refused: string[] = sorted.length ? (await manager.query(
        `SELECT concat_ws(' - ', sequential_id, name) AS label FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND etl_enabled IS NOT TRUE ORDER BY 1`,
        [tenantId, sorted])).map((row: { label: string }) => row.label) : [];
      if (refused.length) {
        throw new BadRequestException(`${refused.join(', ')} ${refused.length === 1 ? 'is' : 'are'} not offered as middleware: only an application marked `
          + '"Data integration / ETL" on its page is; nothing was prepared.');
      }
      if (stable(sorted) !== stable(now.middleware_application_ids)) command.middleware_application_ids = sorted;
    } else if (direct && command.integration_route_type && now.middleware_application_ids.length) {
      command.middleware_application_ids = [];
    }
    if (Object.keys(command).length === 2) {
      throw new BadRequestException(`${intf.label} already has this route type, these applications and these middleware applications: nothing to change; nothing was prepared.`);
    }
    const route = command.integration_route_type as RouteType | undefined;
    if (!route && (input.mapping_rules?.length || input.other_rules)) {
      throw new BadRequestException('Mapping rules move only with a new route type, which replaces the legs; nothing was prepared.');
    }
    // A blocker names the binding, the shared leg, the instance and a company (with the right on companies) as this person reads them.
    const bound = await readBindings(context, intf.id, rights);
    const legs = new Map((await readEffectiveLegs(manager, tenantId, [intf.id])).map((leg) => [leg.id, leg]));
    const title = (id: string | null) => {
      const found = id ? bound.titles.get(id) : undefined;
      return found ? interfaceInstanceTitleText('en', ENVIRONMENT_LABELS.en[found.environment] ?? found.environment, found) : null;
    };
    const label = (end: ResolvedDeployment) => `${end.application} · ${aiDeploymentCardLabel(end, ENVIRONMENT_LABELS.en[end.environment] ?? end.environment, 'en')}`;
    const endOf = (key: string) => {
      const row = bound.rows.find((item) => item.id === key);
      return row ? { step: `${row.leg} binding${title(row.instance) ? ` of the instance ${title(row.instance)}` : ''}`, source: label(row.source), target: label(row.target) } : null;
    };
    const say = (blocker: InterfaceChangeBlocker) => {
      const params: Record<string, unknown> = blocker.params ?? {};
      if (blocker.code === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS' && rights.companies && typeof params.name === 'string') {
        return `The company "${params.name}" the interface is limited to is a company of neither its new source nor its new target: remove it from the companies of the interface first.`;
      }
      const instance = typeof params.interface_instance === 'string' ? title(params.interface_instance) : null;
      if (instance) return interfaceBlockerSentence(blocker, { step: `Instance ${instance}`, source: '', target: '' });
      const leg = typeof params.leg === 'string' && !params.binding ? legs.get(params.leg) : undefined;
      if (leg) return interfaceBlockerSentence(blocker, { step: `${leg.leg_type} leg (half-interface "${leg.shared_leg_name ?? '?'}")`, source: '', target: '' });
      return null;
    };
    const words = { say, way: WAY_OUT };
    let preview = await previewInterfaceChange<InterfaceRouteChangePreview>(this.changes, reader, context, command, endOf, words);
    if (route) {
      const rules = await this.readRules(context, preview, legs);
      if (!rules.length && input.mapping_rules?.length) throw new BadRequestException(`${intf.label} has no mapping rule limited to a leg: nothing to place; nothing was prepared.`);
      const moved = Object.entries(choose(rules, input, route, intf.label)).filter(([, to]) => to !== 'remove').sort(([a], [b]) => (a < b ? -1 : 1));
      if (moved.length) {
        command.mapping_rule_legs = Object.fromEntries(moved);
        preview = await previewInterfaceChange<InterfaceRouteChangePreview>(this.changes, reader, context, command, endOf, words);
      }
    }
    const card: Omit<Card, 'facts'> = { interface_ref: intf.ref ?? intf.label, interface_title: intf.label, command, rights };
    return {
      targetEntityType: 'interfaces',
      targetEntityId: intf.id,
      mutationInput: { command, fingerprint: preview.fingerprint },
      currentValues: { card: { ...card, facts: await this.facts(context, card, preview) } satisfies Card },
    };
  }

  /**
   * The mapping rules the preview removes or moves, with their leg today, in the order of their titles; one statement. The right of
   * the screen's reader of a rule (Applications reader, not restricted) is held: the author changes interfaces (`assertInterfaceWriter`).
   */
  private async readRules(context: AiExecutionContextWithManager, preview: InterfaceRouteChangePreview, legs: Map<string, { leg_type: string }>): Promise<Rule[]> {
    const ids = [...preview.removes, ...preview.updates].filter((item) => item.table === 'interface_mapping_rules').map((item) => item.id);
    if (!ids.length) return [];
    const rows: Array<{ id: string; title: string | null; leg_id: string | null }> = await context.manager.query(
      `SELECT id::text AS id, title, applies_to_leg_id::text AS leg_id FROM interface_mapping_rules WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [context.tenantId, ids]);
    return rows.map((rule) => ({ id: rule.id, title: String(rule.title ?? '').trim(), leg: (rule.leg_id && legs.get(rule.leg_id)?.leg_type) || '?' }))
      .sort((a, b) => a.title.localeCompare(b.title) || a.leg.localeCompare(b.leg) || (a.id < b.id ? -1 : 1));
  }

  /**
   * What the card shows besides its command, from the database and the server's preview: the fields before and after
   * (application labels), and for a new route type what goes (instances by their tab's titles, bindings with their
   * deployments, private links, connections left unlinked, named with the right on Infrastructure), what stays for the
   * other interfaces (half-interfaces, shared configurations), the legs created and the mapping rules moved or removed.
   */
  private async facts(context: AiExecutionContextWithManager, card: Omit<Card, 'facts'>, preview: InterfaceRouteChangePreview): Promise<Facts> {
    const { manager, tenantId } = context;
    const interfaceId = String(card.command.interface_id);
    const now = await readRoute(context, interfaceId);
    const ids = [now.source_application_id, now.target_application_id, ...now.middleware_application_ids, card.command.source_application_id,
      card.command.target_application_id, ...(card.command.middleware_application_ids as string[] | undefined ?? [])].filter((id): id is string => !!id);
    const labels = new Map<string, string>((await manager.query(
      `SELECT id::text AS id, concat_ws(' - ', sequential_id, name) AS label FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, [...new Set(ids)]])).map((row: { id: string; label: string }) => [row.id, row.label]));
    const named = (value: unknown) => (Array.isArray(value) ? value : value ? [value] : []).map((id) => labels.get(String(id)) ?? '?').sort((a, b) => a.localeCompare(b));
    const fields = FIELDS.filter(([, key]) => key in card.command).map(([field, key]) => (field === 'route'
      ? { field, before: [now.route], after: [String(card.command[key])] } : { field, before: named(now[key as keyof typeof now]), after: named(card.command[key]) }));
    const legs = await readEffectiveLegs(manager, tenantId, [interfaceId]);
    const facts: Facts = {
      interface: now.label, fields, changed: preview.route_changed, instances: { total: 0, rows: [] }, bindings: { total: 0, rows: [] }, links: 0,
      unlinked: { count: 0, names: null }, manual: 0, kept: { definitions: [], configs: [] }, legs: [], moved: { total: 0, rows: [] }, removed: { total: 0, rows: [] }, confirm: preview.requires_confirmation,
    };
    if (!preview.route_changed) return facts;
    const removed = (table: string) => new Set(preview.removes.filter((item) => item.table === table).map((item) => item.id));
    const bound = await readBindings(context, interfaceId, card.rights);
    const instances = removed('interface_instances');
    const order = [...bound.titles.keys()];
    const titles = order.filter((id) => instances.has(id)).map((id) => bound.titles.get(id)!);
    const legOrder = new Map(legs.map((leg) => [leg.id, Number(leg.order_index ?? 0)]));
    const bindings = bound.rows.filter((row) => removed('interface_bindings').has(row.id)).sort((a, b) => (order.indexOf(a.instance ?? '') - order.indexOf(b.instance ?? ''))
      || ((legOrder.get(a.leg_id) ?? 0) - (legOrder.get(b.leg_id) ?? 0)) || (a.id < b.id ? -1 : 1));
    const { ids: unlinked, count } = preview.connections_unlinked;
    // The first connections by name; the count says the rest.
    const names: string[] = card.rights.connections && unlinked?.length ? (await manager.query(
      `SELECT concat_ws(' - ', connection_reference, name) AS label FROM connections WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY 1 LIMIT ${NAMED}`,
      [tenantId, unlinked])).map((row: { label: string }) => row.label) : [];
    const rules = await this.readRules(context, preview, new Map(legs.map((leg) => [leg.id, leg])));
    const unique = (values: Array<string | null>) => [...new Set(values.filter((value): value is string => !!value))].sort((a, b) => a.localeCompare(b));
    const moves = new Map(preview.updates.filter((item) => item.table === 'interface_mapping_rules').map((item) => [item.id, String(item.leg_type)]));
    const drops = removed('interface_mapping_rules');
    const moved = rules.filter((rule) => moves.has(rule.id)).map((rule) => ({ title: rule.title, from: rule.leg, to: moves.get(rule.id)! }));
    const dropped = rules.filter((rule) => drops.has(rule.id)).map((rule) => ({ title: rule.title, from: rule.leg }));
    return {
      ...facts, instances: { total: instances.size, rows: titles.slice(0, NAMED) },
      bindings: { total: bindings.length, rows: bindings.slice(0, NAMED).map((row) => ({ instance: row.instance ? bound.titles.get(row.instance) ?? null : null, leg: row.leg,
        source: row.source, target: row.target })) },
      links: removed('interface_connection_links').size, unlinked: { count, names: card.rights.connections && unlinked ? names : null },
      manual: await readRiskModeReturns(context, bindings.map((row) => row.id)),
      kept: { definitions: unique(legs.map((leg) => (leg.shared_leg_id ? leg.shared_leg_name : null))), configs: unique(bindings.map((row) => row.config_of)) },
      legs: ROUTE_LEGS[preview.command.integration_route_type ?? 'direct'],
      moved: { total: moves.size, rows: moved.slice(0, NAMED) }, removed: { total: drops.size, rows: dropped.slice(0, NAMED) },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const { facts } = card;
    const env = (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
    const title = (row: Title) => interfaceInstanceTitleText(language, env(row.environment), row);
    const leg = (type: string) => INTERFACE_LEG_TYPE_LABELS[language][type] ?? type;
    const deployment = (end: ResolvedDeployment) => `${end.application} · ${aiDeploymentCardLabel(end, env(end.environment), language)}`;
    const none = { en: 'none', fr: 'aucune', de: 'keine', es: 'ninguna' }[language];
    const colon = language === 'fr' ? ' :' : ':';
    const text = interfaceRouteCardText(language, {
      fields: facts.fields.map((row) => {
        const value = (values: string[]) => (row.field === 'route' ? values.map((code) => ROUTE_TYPE_LABELS[language][code] ?? code) : values).join(', ') || none;
        return { field: row.field, before: value(row.before), after: value(row.after) };
      }),
      changed: facts.changed, links: facts.links, unlinked: facts.unlinked, manual: facts.manual, kept: facts.kept, legs: facts.legs.map(leg), confirm: facts.confirm,
      instances: { total: facts.instances.total, rows: facts.instances.rows.map(title) },
      bindings: { total: facts.bindings.total, rows: facts.bindings.rows.map((row) => `${row.instance ? `${title(row.instance)}${colon} ` : ''}${leg(row.leg)}${colon} `
        + `${deployment(row.source)} → ${deployment(row.target)}`) },
      moved: { total: facts.moved.total, rows: facts.moved.rows.map((row) => `${interfaceRouteRuleText(language, row.title)} (${leg(row.from)}) → ${leg(row.to)}`) },
      removed: { total: facts.removed.total, rows: facts.removed.rows.map((row) => `${interfaceRouteRuleText(language, row.title)} (${leg(row.from)})`) },
    });
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale' ? { kind: 'stale' } : { kind: refusal.kind }) : undefined;
    const action = interfaceRouteActionText(language, card.interface_ref);
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceRouteActionText(language, card.interface_ref, true)}.`
          : preview.status === 'failed' ? preview.error_message || 'Route change failed.' : `Route change ${preview.status}.`);
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.interface_ref, title: card.interface_title },
      changes: { interface_route: { label: INTERFACE_CARD_LABELS.route[language], from: null, to: text, format: 'markdown' } },
      summary, ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    // Read again at the approval: the switch may be off, or the right gone, since the card.
    assertInterfaceTargetModel();
    await this.policy.assertWriteAccess(context, 'applications', context.manager, { level: 'member' });
    const reader = await interfaceChangeReader(this.policy, context);
    await applyInterfaceChange(this.changes, reader, context, preview, () => this.assertCardHolds(context, reader, preview));
  }

  /**
   * The card read again under the command's own locks: its preview runs first (read only) and takes them in the command's
   * order. Then the command stored must be the card's, the rights its names needed held, and everything it shows the same
   * (the names the server's fingerprint does not cover included: an application or the interface renamed).
   */
  private async assertCardHolds(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as Card;
    const command = preview.mutation_input?.command as Record<string, unknown>;
    if (stable(command) !== stable(card.command)) throw staleInterfaceCard();
    let fresh: InterfaceRouteChangePreview;
    try {
      fresh = await this.changes.preview({ command }, reader, { manager: context.manager }) as InterfaceRouteChangePreview;
    } catch (error) {
      // A command the card made, now refused as malformed: its mapping rules met a route type changed meanwhile.
      const code = error instanceof HttpException ? codedErrorOf(error).code : null;
      if (code === 'INTERFACE_COMMAND_INVALID') throw staleInterfaceCard();
      // A rule of the card no longer limited to a leg (moved to every leg) is not found by the command, but it is still there.
      if (code === 'INTERFACE_MAPPING_RULE_NOT_FOUND') {
        const ids = Object.keys((command.mapping_rule_legs ?? {}) as Record<string, string>);
        const [row] = await context.manager.query('SELECT count(*)::int AS n FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 AND id = ANY($3::uuid[])',
          [context.tenantId, command.interface_id, ids]);
        if (ids.length && Number(row?.n) === ids.length) throw staleInterfaceCard();
      }
      throw error;
    }
    const middleware = command.middleware_application_ids as string[] | undefined;
    if (middleware?.length) {
      const [ineligible] = await context.manager.query(
        'SELECT 1 FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND etl_enabled IS NOT TRUE LIMIT 1',
        [context.tenantId, middleware]);
      if (ineligible) throw staleInterfaceCard();
    }
    const companies = card.facts.bindings.rows.some((row) => [row.source, row.target].some((end) => !end.alone && !!end.companies?.length));
    if ((companies && !await this.policy.canReadEntityType(context, 'companies', context.manager))
        || (card.facts.unlinked.names?.length && !await this.policy.canReadEntityType(context, 'connections', context.manager))) throw readRightInterfaceCard();
    if (stable(await this.facts(context, card, fresh)) !== stable(card.facts)) throw staleInterfaceCard();
  }
}

/** The route of an interface as stored: its type, applications and middleware (sorted), and its label. */
async function readRoute(context: AiExecutionContextWithManager, interfaceId: string) {
  const [row] = await context.manager.query(
    `SELECT concat_ws(' - ', i.interface_reference, i.name) AS label, i.integration_route_type AS route, i.source_application_id::text AS source_application_id,
            i.target_application_id::text AS target_application_id,
            ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1) AS middleware_application_ids
       FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [context.tenantId, interfaceId]);
  if (!row) throw interfaceNotFound();
  return row as { label: string; route: string; source_application_id: string | null; target_application_id: string | null; middleware_application_ids: string[] };
}

/**
 * The bindings of an interface as a card names them: their instance, leg, deployments (companies with the right only) and the
 * half-interface of a shared configuration they use; and the instances' titles, in the tab's order. One statement per kind.
 */
async function readBindings(context: AiExecutionContextWithManager, interfaceId: string, rights: Rights) {
  const { manager, tenantId } = context;
  const rows: Array<{ id: string; instance: string | null; leg_id: string; leg: string; source: string; target: string; config_of: string | null }> = await manager.query(
    `SELECT b.id::text AS id, b.interface_instance_id::text AS instance, b.interface_leg_id::text AS leg_id, l.leg_type AS leg,
            b.source_instance_id::text AS source, b.target_instance_id::text AS target, s.name AS config_of
       FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
       LEFT JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
       LEFT JOIN interface_shared_legs s ON s.tenant_id = c.tenant_id AND s.id = c.shared_leg_id
      WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY b.id`, [tenantId, interfaceId]);
  const ends = await readCardDeployments(context, rows.flatMap((row) => [row.source, row.target]), rights.companies);
  const missing = (id: string): ResolvedDeployment => ({ id, application: '?', environment: '?', name: null, companies: null, shared: false, alone: true });
  const titles = new Map([...await readInterfaceInstanceTitles(manager, tenantId, [interfaceId])]
    .map(([id, row]): [string, Title] => [id, { environment: row.environment, name: row.name, ...(row.unnamed === undefined ? {} : { unnamed: row.unnamed }) }]));
  return { titles, rows: rows.map((row) => ({ ...row, source: ends.get(row.source) ?? missing(row.source), target: ends.get(row.target) ?? missing(row.target) })) };
}

/**
 * Each mapping rule's choice, as the person gives it: by its title (its leg today when two share it), or one choice for the
 * rest (`other_rules`). Nothing is chosen for the person: a rule left without a choice refuses the card, listing them.
 */
function choose(rules: Rule[], input: Input, route: RouteType, intf: string): Record<string, string> {
  const legs = ROUTE_LEGS[route];
  const listed = (rows: Rule[]) => [...rows.slice(0, NAMED).map((rule) => `${rule.title ? `"${rule.title}"` : 'a rule without a title'} (${rule.leg} leg)`),
    ...(rows.length > NAMED ? [`and ${rows.length - NAMED} more`] : [])].join(', ');
  const allowed = (to: string) => {
    if (to !== 'remove' && !legs.includes(to)) throw new BadRequestException(`The new route has no ${to} leg: its legs are ${legs.join(', ')}; or remove the rule.`);
    return to;
  };
  const choices: Record<string, string> = {};
  for (const said of input.mapping_rules ?? []) {
    const key = said.rule.trim().toLowerCase();
    let found = rules.filter((rule) => rule.title.trim().toLowerCase() === key && (!said.leg || rule.leg === said.leg));
    const exact = found.filter((rule) => rule.title.trim() === said.rule.trim());
    if (found.length > 1 && exact.length === 1) found = exact;
    if (!found.length) {
      throw new BadRequestException(`No mapping rule titled "${said.rule}"${said.leg ? ` on the ${said.leg} leg` : ''} among those the new route type removes or moves: `
        + `${listed(rules)}.`);
    }
    if (found.length > 1) {
      throw new BadRequestException(new Set(found.map((rule) => rule.leg)).size > 1
        ? `${found.length} mapping rules are titled "${said.rule}": ${listed(found)}. Name the leg of each (leg); nothing was prepared.`
        : `${found.length} mapping rules of one leg are titled "${said.rule}", which only the Mappings tab of the interface tells apart: rename one there; nothing was prepared.`);
    }
    const to = allowed(said.to);
    if (choices[found[0].id] && choices[found[0].id] !== to) throw new BadRequestException(`The mapping rule "${found[0].title}" is given two choices; nothing was prepared.`);
    choices[found[0].id] = to;
  }
  if (input.other_rules) for (const rule of rules) choices[rule.id] ??= allowed(input.other_rules);
  const open = rules.filter((rule) => !choices[rule.id]);
  if (open.length) {
    throw new BadRequestException(`The new route type replaces the legs of ${intf}: each mapping rule limited to one of them moves to a leg of the new route `
      + `(${legs.join(', ')}) or is removed, as the person chooses; nothing is removed by default. Ask the person, then give each one in mapping_rules: `
      + `${listed(open)}${open.some((rule) => !rule.title) ? '. A rule without a title cannot be named: give its choice with other_rules, '
        + 'which applies to every rule not named in mapping_rules' : ''}; nothing was prepared.`);
  }
  return choices;
}
