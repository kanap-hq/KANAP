import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { readDeploymentDesignations } from '../../../app-instances/deployment-designation';
import { deploymentOfCompany } from '../../../app-instances/deployment-label';
import { assertInterfaceWriter, interfaceNotFound, stable, type InterfaceChangeBlocker } from '../../../interface-bindings/interface-instance-commands.service';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import type { InterfaceSeriesCommand, InterfaceSeriesPreview, InterfaceSeriesResult } from '../../../interface-series/interface-series.service';
import {
  indistinctEnvironments, keptLegType, readSeriesModel, seriesInstance, seriesInstanceKey, seriesProposals, type SeriesProposal,
} from '../../../interface-series/series-proposals';
import { readEffectiveLegs } from '../../../interfaces/interface-usage-read';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../../interfaces/services/interfaces-base.service';
import { catalogLabelsOf, ItOpsSettingsService } from '../../../it-ops-settings/it-ops-settings.service';
import { catalogValueName, ENVIRONMENT_LABELS } from '../../ai-code-names';
import { aiDeploymentLabel } from '../../ai-deployment-read';
import { familyReferenceNumber } from '../../ai-entity-reference.util';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, INTERFACE_CHANGE_REFUSED_MESSAGE, INTERFACE_LEG_TYPE_LABELS, interfaceChangeRefusalText, interfaceInstanceTitleText,
  interfaceRefusalReasonText, interfaceSeriesActionText, interfaceSeriesCardText, interfaceSeriesEffectsText, previewSummaryText, quoted, type InterfaceRefusalKind,
  type InterfaceSeriesCardRow, type InterfaceSeriesSharing,
  INTERFACE_CARD_LABELS,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, companiesRightRequired, instanceNameKey, interfaceBlockerSentence, interfaceChangeReader,
  interfaceRefusalKind, pickAttachmentInstance, previewInterfaceChange, readRightInterfaceCard, staleInterfaceCard,
} from '../ai-interface-change';
import { readInterfaceInstanceTitles } from '../ai-interface-instance-titles';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview, AiPreviewExecutionRefusal } from '../ai-mutation-operation.types';
import { promoteMiddleware, SHARING_CATALOGS } from './change-interface-sharing.ai-mutation-operation';

const TOOL = 'create_interface_series';
/** The bounds of the series command. */
const MAX_ROWS = 50;
const MAX_ROW_INSTANCES = 10;
const MAX_INSTANCES = 100;
/** Rows a card, a refusal or a summary names; the rest are counted. */
const NAMED = 20;
const list = (labels: string[], separator = ', ') =>
  [...labels.slice(0, NAMED), ...(labels.length > NAMED ? [`and ${labels.length - NAMED} more`] : [])].join(separator);

const CHOICE = z.object({
  environment: z.enum(ENVIRONMENTS).describe('The environment of the model instance this choice is about.'),
  instance_name: z.string().trim().min(1).optional().describe('Its name or title (such as No name 2) when the model has several instances in this environment.'),
  leave_out: z.boolean().optional().describe('True: this row does not repeat that instance.'),
  deployment: z.string().trim().min(1).optional().describe('The deployment of the application of this row: its name or label.'),
  deployment_environment: z.enum(ENVIRONMENTS).optional().describe('The environment of that deployment, when it is not the instance\'s (an environment gap).'),
  company: z.string().trim().min(1).optional().describe('A company the deployment serves, to tell deployments apart.'),
}).strict();
const ROW = z.object({
  application: z.string().trim().min(1).describe('The application at the other end: its APP-n reference or exact name.'),
  name: z.string().trim().min(1).optional().describe('Required to create a new interface. Omit when completing an existing one.'),
  complete_interface: z.string().trim().min(1).optional().describe('Explicitly complete this existing INT-n or exact name instead of creating one. Omit name and business_code. Existing instances keep their bindings.'),
  business_code: z.string().trim().min(1).optional().describe('Its business code, when the person gives one.'),
  instances: z.array(CHOICE).optional().describe('Choices for model instances: their deployment, or their leaving out. Each other instance takes the only '
    + 'deployment of the application in its environment.'),
}).strict();

export const CreateInterfaceSeriesInputSchema = z.object({
  interface: z.string().trim().min(1).describe('The model interface: its INT-n reference or its exact name.'),
  side: z.enum(['targets', 'sources']).describe('targets: each interface goes from the model\'s source to its application; sources: from its application to the model\'s target.'),
  share_leg: z.boolean().optional().describe('Only on explicit request, share the kept leg through a middleware and its eligible configurations. Defaults to false.'),
  interfaces: z.array(ROW).min(1).describe(`Interfaces to create or complete: ${MAX_ROWS} at most, each repeating the model's instances, ${MAX_ROW_INSTANCES} per interface `
    + `and ${MAX_INSTANCES} in all at most.`),
}).strict();

type Input = z.infer<typeof CreateInterfaceSeriesInputSchema>;
type Title = { environment: string; name: string | null; unnamed?: number };
/** What a card shows, read at the card and again under the command's locks at its approval. */
type Facts = {
  side: Input['side']; kept: string; leg: string;
  sharing?: InterfaceSeriesSharing & { reached: Title[]; configured: Title[] };
  rows: Array<InterfaceSeriesCardRow & { flows?: Array<Title & {
    shared: boolean; path: Array<{ leg: string; source: string; target: string }>;
  }> }>;
  unproposed: { total: number; rows: Title[] };
};
type Card = { model_ref: string; model_title: string; interface_id: string; input: Input; companies: boolean; command: InterfaceSeriesCommand; facts: Facts };
type Built = Pick<Facts, 'side' | 'kept' | 'leg' | 'unproposed'> & {
  command: InterfaceSeriesCommand;
  title: (id: string) => Title;
  bindingTitles: Map<string, Title>;
  rows: Array<{ name: string; code: string | null; application: string; held?: number; modelTitles: Title[] }>;
};
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other'; row?: number };

@Injectable()
export class CreateInterfaceSeriesAiMutationOperation implements AiMutationOperation<Input> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to create or complete a series of interfaces from a model interface, toward new targets or from new sources, as the '
    + '"Create in series" window of the interface page does. Requires explicit user approval before execution.';
  readonly inputSchema = CreateInterfaceSeriesInputSchema;
  readonly inputSummary = {
    interface: 'The model: INT-n reference or exact name.',
    side: 'targets (new targets of the model\'s source) or sources (new sources of the model\'s target).',
    share_leg: 'Explicitly share the kept leg and eligible configurations through middleware.',
    interfaces: `Up to ${MAX_ROWS}: application (APP-n or exact name), name and optional business_code OR complete_interface (INT-n or exact name); instances: environment, instance_name, leave_out, deployment, `
      + 'deployment_environment, company.',
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'interfaces',
    fields: ['interface_series'],
    reversible: false,
    prompt_hint: 'Use `create_interface_series` to create several interfaces like an existing one ("same flow as INT-4 toward CRM and Shop"): the model by its '
      + 'INT-n reference, the side that varies, and for each new interface its application and name. Each new interface repeats the instances of the '
      + 'model, with the deployment of its application in the same environment; when an application has none or several there, the tool lists them: '
      + 'ask the person, never choose. Only when explicitly requested, set share_leg to true (middleware only) or use complete_interface '
      + 'instead of name and business_code to add missing instances to a named INT. Never infer completion from a matching name.',
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly records: AiBusinessRecordMutationSupportService,
    private readonly changes: InterfaceChangesService,
    private readonly settings: ItOpsSettingsService,
  ) {}

  resolveWriteFamily(): string {
    return 'interfaces';
  }

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: Input): Promise<AiPreparedMutationPreview> {
    // The author as the command checks it (applications member, no restricted contributor), before any name is read.
    const reader = await interfaceChangeReader(this.policy, context);
    await assertInterfaceWriter(context.manager, reader);
    const companies = await this.policy.canReadEntityType(context, 'companies', context.manager);
    if (!companies && input.interfaces.some((row) => row.instances?.some((choice) => choice.company))) throw companiesRightRequired();
    const intf = await this.records.resolveRecordReference(context, 'interfaces', input.interface);
    const built = await this.build(context, intf.id, input, companies);
    // A blocker names its new interface by its name and application, never by its rank.
    const say = (blocker: InterfaceChangeBlocker) => {
      const row = typeof blocker.params?.row === 'number' ? built.rows[blocker.params.row] : undefined;
      return row ? `"${row.name}" (${row.application}): ${interfaceBlockerSentence(blocker, null)}` : null;
    };
    const preview = await previewInterfaceChange<InterfaceSeriesPreview>(this.changes, reader, context, built.command, () => null, { say, way: 'Nothing was prepared.' });
    const card: Card = {
      model_ref: intf.ref ?? intf.label, model_title: intf.label, interface_id: intf.id, input, companies, command: built.command, facts: await this.facts(context, built, preview),
    };
    return { targetEntityType: 'interfaces', targetEntityId: intf.id, mutationInput: { command: built.command, fingerprint: preview.fingerprint }, currentValues: { card } };
  }

  /**
   * The command of the series from the person's words, as the series window builds it: each application resolved, each new interface
   * repeating the model's instances (`seriesProposals`) with the deployment of its application in the instance's environment, unless the
   * person chose another or left the instance out. Nothing is chosen for the person: every row's problems refuse the card together.
   * A fixed number of statements, whatever the number of rows.
   */
  private async build(context: AiExecutionContextWithManager, interfaceId: string, input: Input, readsCompanies: boolean): Promise<Built> {
    const { manager, tenantId } = context;
    const tooLarge = `This series cannot be made: ${interfaceRefusalReasonText('en', 'series_too_large')} Nothing was prepared.`;
    if (input.interfaces.length > MAX_ROWS) throw new BadRequestException(tooLarge);
    const model = await readSeriesModel(manager, tenantId, interfaceId);
    if (!model) throw interfaceNotFound();
    const side = input.side;
    const keptId = side === 'targets' ? model.source_application_id : model.target_application_id;
    const share = input.share_leg === true;
    if (share && model.integration_route_type !== 'via_middleware') {
      throw new BadRequestException('Only a leg through a middleware can be shared. Leave out share_leg for this direct route.');
    }
    // The applications of the rows and the kept one, in one statement; a reference or exact name, as the other tools resolve it.
    const apps: Array<{ id: string; label: string; ref: string; name: string }> = await manager.query(
      `SELECT id::text AS id, concat_ws(' - ', sequential_id, name) AS label, lower(coalesce(sequential_id, '')) AS ref, lower(name) AS name FROM applications
        WHERE tenant_id = $1 AND (lower(coalesce(sequential_id, '')) = ANY($2::text[]) OR lower(name) = ANY($2::text[]) OR id = $3::uuid) ORDER BY 2`,
      [tenantId, input.interfaces.map((row) => row.application.toLowerCase()), keptId]);
    const resolved = input.interfaces.map((row) => {
      const found = apps.filter((app) => app.ref === row.application.toLowerCase() || app.name === row.application.toLowerCase());
      if (!found.length) throw new NotFoundException(`No applications found matching "${row.application}".`);
      if (found.length > 1) throw new BadRequestException(`Multiple applications matched "${row.application}": ${list(found.map((app) => app.label))}. Use a more specific reference.`);
      if ([model.source_application_id, model.target_application_id].includes(found[0].id)) {
        throw new BadRequestException(`${found[0].label} is already an end of the model interface: choose other applications; nothing was prepared.`);
      }
      return found[0];
    });
    const twice = (keys: string[]) => keys.find((key, k) => keys.indexOf(key) !== k);
    const sameApp = twice(resolved.map((app) => app.label));
    if (sameApp) throw new BadRequestException(`${sameApp} is named twice: one new interface per application; nothing was prepared.`);
    if (input.interfaces.some((row) => row.complete_interface ? row.name || row.business_code : !row.name)) {
      throw new BadRequestException('For each application give either a new name (optionally business_code) or complete_interface (INT-n or exact name).');
    }
    const names = input.interfaces.flatMap((row) => row.name ? [row.name.toLowerCase()] : []);
    const sameName = twice(names);
    if (sameName) throw new BadRequestException(`Two new interfaces are named "${sameName}": give each its own name; nothing was prepared.`);
    const lookups = input.interfaces.flatMap((row) => row.complete_interface ? [row.complete_interface.toLowerCase()] : []);
    const matches: Array<{ id: string; label: string; name: string; ref: string; source: string; target: string; route: string; middleware: string[] }> = await manager.query(
      `SELECT i.id, concat_ws(' - ', i.interface_reference, i.name) AS label, lower(i.name) AS name, lower(i.interface_reference) AS ref,
              i.source_application_id AS source, i.target_application_id AS target, i.integration_route_type AS route,
              ARRAY(SELECT m.application_id::text FROM interface_middleware_applications m
                     WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id ORDER BY 1) AS middleware
         FROM interfaces i WHERE i.tenant_id = $1 AND (lower(i.name) = ANY($2::text[]) OR lower(i.interface_reference) = ANY($3::text[])) ORDER BY 2`,
      [tenantId, [...names, ...lookups], lookups]);
    const taken = matches.filter((one) => names.includes(one.name));
    if (taken.length) {
      throw new BadRequestException(`These names are already taken: ${list(taken.map((row) => row.label))}. Give the new interfaces other names; nothing was prepared.`);
    }
    const existing = input.interfaces.map((row, i) => {
      if (!row.complete_interface) return null;
      const key = row.complete_interface.toLowerCase();
      const found = matches.filter((one) => one.name === key || one.ref === key);
      if (!found.length) throw new NotFoundException(`No interface found matching "${row.complete_interface}". Give its INT-n reference.`);
      if (found.length > 1) throw new BadRequestException(`Multiple interfaces matched "${row.complete_interface}": ${list(found.map((one) => one.label))}. Give a unique reference.`);
      const [one] = found;
      const [source, target] = side === 'targets' ? [keptId, resolved[i].id] : [resolved[i].id, keptId];
      if (source !== one.source || target !== one.target || model.integration_route_type !== one.route || stable(model.middleware_application_ids) !== stable(one.middleware)) {
        throw new BadRequestException(`${one.label} is incompatible. Choose an interface with the requested ends, direction, route and middleware, or give a new name.`);
      }
      return one;
    });
    const interfaceIds = [model.id, ...existing.flatMap((one) => one ? [one.id] : [])];
    if (share) {
      // The command uses the first matching leg. A card must never silently pick one, or skip a missing one.
      const type = keptLegType(model.integration_route_type, side);
      const legs = (await readEffectiveLegs(manager, tenantId, interfaceIds)).filter((leg) => leg.leg_type === type);
      for (const id of interfaceIds) {
        const matches = legs.filter((leg) => leg.interface_id === id);
        if (matches.length !== 1) {
          const label = existing.find((row) => row?.id === id)?.label ?? input.interface;
          throw new BadRequestException(`${label} has ${matches.length} ${type} legs. Choose an interface with exactly one, or leave out share_leg.`);
        }
      }
    }
    const titles = await readInterfaceInstanceTitles(manager, tenantId, interfaceIds);
    const title = (id: string): Title => {
      const row = titles.get(id);
      return row ? { environment: row.environment, name: row.name, ...(row.unnamed === undefined ? {} : { unnamed: row.unnamed }) } : { environment: '?', name: null };
    };
    const titleText = (id: string) => { const row = title(id); return interfaceInstanceTitleText('en', ENVIRONMENT_LABELS.en[row.environment] ?? row.environment, row); };
    // The deployments of the rows' applications, and with a company named, the companies of those applications: one statement each.
    const appIds = resolved.map((app) => app.id);
    const ids: Array<{ id: string }> = await manager.query('SELECT id FROM app_instances WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])', [tenantId, appIds]);
    const deployments = [...(await readDeploymentDesignations(manager, tenantId, ids.map((row) => row.id))).values()]
      .map((row) => ({ ...row, label: aiDeploymentLabel(row, readsCompanies) })).sort((a, b) => a.label.localeCompare(b.label));
    const companyRefs = [...new Set(input.interfaces.flatMap((row) => (row.instances ?? []).flatMap((choice) => (choice.company ? [choice.company] : []))))];
    const companies = new Map<string, string>();
    if (companyRefs.length) {
      const matches: Array<{ ref: string; id: string; label: string }> = await manager.query(
        `SELECT r.ref, c.id, concat('COMP-', c.item_number, ' - ', c.name) AS label
           FROM unnest($2::text[], $3::int[]) r(ref, number)
           JOIN companies c ON c.tenant_id = $1 AND (lower(c.name) = lower(r.ref) OR c.item_number = r.number)
          ORDER BY c.item_number`, [tenantId, companyRefs, companyRefs.map((ref) => familyReferenceNumber('companies', ref))]);
      for (const ref of companyRefs) {
        const found = matches.filter((one) => one.ref === ref);
        if (!found.length) throw new NotFoundException(`No companies found matching "${ref}".`);
        if (found.length > 1) throw new BadRequestException(`Multiple companies matched "${ref}": ${list(found.map((one) => one.label))}. Use a more specific reference.`);
        companies.set(ref, found[0].id);
      }
    }
    const served: Array<{ application_id: string; company_id: string }> = companies.size ? await manager.query(
      'SELECT application_id::text, company_id::text FROM application_companies WHERE tenant_id = $1 AND application_id = ANY($2::uuid[])', [tenantId, appIds]) : [];

    const { proposals, unproposed } = seriesProposals(model, side);
    const problems: string[] = [];
    let count = 0;
    const labels: Built['rows'] = [];
    const rows = input.interfaces.map((row, i) => {
      const app = resolved[i];
      const current = existing[i];
      const name = current?.label ?? row.name!;
      const held = [...titles.values()].filter((one) => one.interface_id === current?.id);
      const where = `"${name}" (${app.label})`;
      const chosen = new Map<SeriesProposal, z.infer<typeof CHOICE>>();
      for (const choice of row.instances ?? []) {
        const candidates = model.instances.filter((one) => one.environment === choice.environment).map(({ id }) => ({ id, ...title(id) }));
        let id: string;
        try {
          id = pickAttachmentInstance(candidates, choice.instance_name, `${where}: the model in ${choice.environment}`).id;
        } catch (error) {
          if (!(error instanceof HttpException)) throw error;
          problems.push(error.message);
          continue;
        }
        const proposal = proposals.find((one) => one.instance.id === id);
        if (!proposal) problems.push(`${where}: the model instance ${titleText(id)} is not repeated, its kept binding lacks a deployment or its relay.`);
        else if (chosen.has(proposal)) problems.push(`${where}: the model instance ${titleText(id)} is given two choices.`);
        else chosen.set(proposal, choice);
      }
      const keys = new Set(held.map(seriesInstanceKey));
      const repeated = proposals.filter((one) => {
        if (chosen.get(one)?.leave_out) return false;
        if (!keys.has(seriesInstanceKey(one.instance))) return true;
        if (chosen.has(one)) problems.push(`${where}: ${titleText(one.instance.id)} already exists. Omit its choice to leave it untouched.`);
        return false;
      });
      labels.push({ name, code: row.business_code ?? null, application: app.label, ...(current ? { held: held.length } : {}),
        modelTitles: repeated.map((one) => title(one.instance.id)) });
      count += repeated.length;
      if (repeated.length > MAX_ROW_INSTANCES) problems.push(`${where}: ${repeated.length} instances, ${MAX_ROW_INSTANCES} at most; leave some out (leave_out).`);
      for (const environment of indistinctEnvironments(repeated.map((one) => one.instance))) {
        problems.push(`${where}: two model instances in ${environment} have the same name or none, which the new interface cannot tell apart; leave one out (leave_out).`);
      }
      const instances = repeated.flatMap((proposal) => {
        const choice = chosen.get(proposal);
        const wanted = choice?.deployment_environment ?? proposal.instance.environment;
        const said = choice?.deployment?.toLowerCase();
        const named = deployments.filter((one) => one.application_id === app.id && (!said || instanceNameKey(one.name) === said || one.label.toLowerCase() === said));
        let found = named.filter((one) => one.environment === wanted);
        if (choice?.company) {
          const pick = deploymentOfCompany(named, { environment: wanted, companyId: companies.get(choice.company)!,
            applicationCompanyIds: served.filter((one) => one.application_id === app.id).map((one) => one.company_id) });
          found = pick.kind === 'one' ? [pick.deployment] : pick.kind === 'tie' ? pick.candidates : [];
        }
        if (found.length === 1) return [seriesInstance(model, side, share, proposal, found[0].id)];
        const at = `${where}, instance ${titleText(proposal.instance.id)}: `;
        const all = deployments.filter((one) => one.application_id === app.id).map((one) => one.label);
        if (!found.length) {
          problems.push(`${at}no deployment of ${app.label} in ${wanted}${choice?.deployment ? ` named "${choice.deployment}"` : ''}${choice?.company ? ' for this company' : ''}; `
            + `${all.length ? `its deployments: ${list(all, '; ')}. Name one (deployment, deployment_environment)` : 'it has no deployment'}, or leave the instance out (leave_out).`);
        } else if (new Set(found.map((one) => one.label)).size < found.length) {
          problems.push(`${at}${found.length} deployments of ${app.label} in ${wanted} are told apart only by the companies they serve, which this person does not read.`);
        } else {
          problems.push(`${at}${found.length} deployments of ${app.label} in ${wanted}: ${list(found.map((one) => one.label), '; ')}. Ask the person which one, then name it `
            + `(deployment)${readsCompanies ? ' or by a company it serves (company)' : ''}.`);
        }
        return [];
      });
      const pair = side === 'targets' ? { source_application_id: keptId, target_application_id: app.id } : { source_application_id: app.id, target_application_id: keptId };
      if (current) return { ...pair, interface_id: current.id, instances };
      return { ...pair, name: row.name!, ...(row.business_code ? { business_code: row.business_code } : {}), instances };
    });
    if (count > MAX_INSTANCES) throw new BadRequestException(tooLarge);
    if (problems.length) {
      throw new BadRequestException(`Nothing was prepared. ${[...problems.slice(0, NAMED), ...(problems.length > NAMED ? [`And ${problems.length - NAMED} more.`] : [])].join(' ')}`);
    }
    return {
      command: { operation: 'create_interface_series', interface_id: model.id, side, share_leg: share, rows },
      side, kept: apps.find((app) => app.id === keptId)?.label ?? '?', leg: keptLegType(model.integration_route_type, side),
      rows: labels, title, bindingTitles: new Map(proposals.map((one) => [one.kept.id, title(one.instance.id)])),
      unproposed: { total: unproposed.length, rows: unproposed.slice(0, NAMED).map((one) => title(one.id)) },
    };
  }

  interfaceCardReads(preview: AiMutationPreview) {
    const card = preview.current_values?.card as Card;
    return { applications: true, infrastructure: !!card.facts.sharing?.links };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const created = preview.current_values?.created as string[] | undefined;
    const { facts } = card;
    const env = (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
    const title = (one: Title) => interfaceInstanceTitleText(language, env(one.environment), one);
    const sharing = facts.sharing && { ...facts.sharing, reachedTitles: facts.sharing.reached.map(title), configuredTitles: facts.sharing.configured.map(title) };
    const hidden = facts.rows.slice(NAMED);
    const completed = facts.rows.filter((row) => row.held !== undefined).length;
    const leg = INTERFACE_LEG_TYPE_LABELS[language][facts.leg] ?? facts.leg;
    const rows = facts.rows.slice(0, NAMED).map((row) => {
      const titles = (shared: boolean) => row.flows?.filter((one) => one.shared === shared).map((one) => {
        const path = one.path.map((step) => `${INTERFACE_LEG_TYPE_LABELS[language][step.leg] ?? step.leg} ${env(step.source)} → ${env(step.target)}`);
        return `${title(one)} (${path.join(', ')})`;
      });
      return { ...row, reachedEnvironments: row.reachedEnvironments?.map(env), sharedTitles: titles(true), privateTitles: titles(false) };
    });
    const text = interfaceSeriesCardText(language, {
      model: card.model_title, side: facts.side, kept: facts.kept, leg,
      sharing, completed, rows: { total: facts.rows.length, rows },
      remaining: hidden.reduce((sum, row) => ({ instances: sum.instances + row.instances, bindings: sum.bindings + row.bindings, gaps: sum.gaps + row.gaps,
        checks: sum.checks + row.checks, left: sum.left + row.left, shared: sum.shared + (row.shared ?? 0),
        held: sum.held + (row.held ?? 0), changed: sum.changed + (row.differences?.length ?? 0) }), { held: 0, changed: 0, shared: 0, instances: 0, bindings: 0, gaps: 0, checks: 0, left: 0 }),
      unproposed: { total: facts.unproposed.total, rows: facts.unproposed.rows.map(title) },
    });
    const row = refusal?.row === undefined ? undefined : facts.rows[refusal.row];
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale' ? { kind: 'stale' }
      : { kind: refusal.kind, ...(row ? { subject: `${quoted(language, row.name)} (${row.application})` } : {}) }) : undefined;
    const count = facts.rows.length;
    const action = interfaceSeriesActionText(language, card.model_ref, count, false, completed);
    const refs = created?.length ? `${[...created.slice(0, NAMED), ...(created.length > NAMED ? [`+${created.length - NAMED}`] : [])].join(', ')}.` : null;
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message, executed: refs ? [refs] : [] })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceSeriesActionText(language, card.model_ref, count, true, completed)}${refs ? `: ${refs}` : '.'}`
          : preview.status === 'failed' ? preview.error_message || 'Series of interfaces failed.' : `Series of interfaces ${preview.status}.`);
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.model_ref, title: card.model_title },
      changes: { interface_series: { label: INTERFACE_CARD_LABELS.series[language], from: null, to: text, format: 'markdown' } },
      summary: [summary, ['pending', 'executed'].includes(preview.status) && interfaceSeriesEffectsText(language, completed, leg, sharing)].filter(Boolean).join(' '),
      ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    // The card is the series' idempotency key. The command's own lock of the key comes first: a second approval waits for the first,
    // then finds its entry, and the command answers the first result again, written once.
    const key = preview.id.toLowerCase();
    const result = await applyInterfaceChange(this.changes, this.policy, context, preview, async (reader) => {
      await context.manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`interface_series:${context.tenantId}:${key}`]);
      const [done] = await context.manager.query('SELECT 1 FROM audit_log WHERE tenant_id = $1 AND table_name = $2 AND record_id = $3 LIMIT 1',
        [context.tenantId, 'interface_series', key]);
      if (!done) await this.assertCardHolds(context, reader, preview);
    }, { idempotencyKey: key }) as InterfaceSeriesResult;
    const card = preview.current_values?.card as Card;
    const created = result.rows.map((row) => `${row.interface.created ? row.interface.interface_reference + ' - ' : ''}${card.facts.rows[row.row].name}`);
    preview.current_values = { ...preview.current_values, created };
  }

  /**
   * The card read again under the command's own locks: its preview runs first (written nothing) and takes them. Then the command
   * stored must be the card's, a company it named still readable, and the command and facts made again from the person's words the
   * same (the names the server's fingerprint does not cover included: an application renamed, a name taken since the card).
   */
  private async assertCardHolds(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as Card;
    const command = preview.mutation_input?.command;
    if (stable(command) !== stable(card.command)) throw staleInterfaceCard();
    let fresh: InterfaceSeriesPreview;
    try {
      fresh = await this.changes.preview({ command }, reader, { manager: context.manager }) as InterfaceSeriesPreview;
    } catch (error) {
      // The model or a deployment of the card gone.
      if (error instanceof HttpException && error.getStatus() === 404) throw staleInterfaceCard();
      throw error;
    }
    const [first] = fresh.blockers;
    if (first) {
      const row = typeof first.params?.row === 'number' ? first.params.row : undefined;
      throw new AiPreviewExecutionRefusal(INTERFACE_CHANGE_REFUSED_MESSAGE, { interface_change_refusal: { kind: interfaceRefusalKind(first.code) ?? 'other', row } });
    }
    const readsCompanies = card.companies && await this.policy.canReadEntityType(context, 'companies', context.manager);
    if (!readsCompanies && card.input.interfaces.some((row) => row.instances?.some((choice) => choice.company))) {
      throw readRightInterfaceCard();
    }
    let again: Built;
    try {
      const model = await this.records.resolveRecordReference(context, 'interfaces', card.input.interface);
      if (model.id !== card.interface_id || model.label !== card.model_title) throw staleInterfaceCard();
      again = await this.build(context, card.interface_id, card.input, readsCompanies);
    } catch (error) {
      if (error instanceof HttpException) throw staleInterfaceCard();
      throw error;
    }
    if (stable(again.command) !== stable(command) || stable(await this.facts(context, again, fresh)) !== stable(card.facts)) throw staleInterfaceCard();
  }

  /** Resolve the name the command gives a promoted leg, or the name of the existing half-interface it will reuse.
   * Keep only counts and a digest of the links. Neither connection details nor notes belong on a series card. */
  private async sharingFacts(context: AiExecutionContextWithManager, built: Built, preview: InterfaceSeriesPreview): Promise<NonNullable<Facts['sharing']>> {
    const { manager, tenantId } = context;
    const { shared_leg: leg } = preview;
    const id = built.command.interface_id;
    const extract = built.leg === 'extract';
    const [names] = await manager.query(
      `SELECT i.name, a.name AS business, l.id, d.name AS definition, m.name AS middleware
         FROM interfaces i JOIN applications a ON a.tenant_id = i.tenant_id AND a.id = CASE WHEN $4 THEN i.source_application_id ELSE i.target_application_id END
         JOIN interface_legs l ON l.tenant_id = i.tenant_id AND l.interface_id = i.id AND l.leg_type = $3
         LEFT JOIN interface_shared_legs d ON d.tenant_id = i.tenant_id AND d.id = l.shared_leg_id
         LEFT JOIN applications m ON m.tenant_id = i.tenant_id AND m.id = d.middleware_application_id
        WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, id, built.leg, extract]);
    if (!leg || !names) throw staleInterfaceCard();
    const middleware = leg.promoted ? (await promoteMiddleware(context, id, names.id, extract)).middleware?.name : names.middleware;
    if (!middleware || (!leg.promoted && !names.definition)) throw staleInterfaceCard();
    const ends = extract ? [names.business, middleware] : [middleware, names.business];
    const name = leg.promoted ? `${ends.join(' → ')} · ${names.name}` : names.definition;
    const configs = [...new Set(preview.rows.flatMap((row) => row.instances.flatMap((one) => one.bindings.flatMap((b) => b.shared_config_id ? [b.shared_config_id] : []))))];
    // A promoted binding is referenced by id, so neither its deployments nor its values are in the command.
    // Include them and the associations of the kept legs even when their version timestamps haven't advanced.
    const sharing = await manager.query(
      `SELECT sha256(convert_to(jsonb_build_array(l, b, c)::text, 'UTF8')) AS digest
         FROM interface_legs l
         LEFT JOIN interface_bindings b ON b.tenant_id = l.tenant_id AND b.interface_leg_id = l.id
         LEFT JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
        WHERE l.tenant_id = $1 AND l.interface_id = ANY($2::uuid[]) AND l.leg_type = $3 ORDER BY l.id, b.id`,
      [tenantId, [id, ...built.command.rows.flatMap((row) => row.interface_id ? [row.interface_id] : [])], built.leg]);
    const links = await manager.query(
      `SELECT sha256(convert_to(to_jsonb(k)::text, 'UTF8')) AS digest FROM interface_connection_links k
        WHERE k.tenant_id = $1 AND (k.interface_binding_id = ANY($2::uuid[]) OR k.shared_config_id = ANY($3::uuid[])) ORDER BY k.id`,
      [tenantId, leg.model_binding_ids, configs]);
    const affected = leg.interface_instances.map((one) => one.id).sort();
    const selected = new Set(built.command.rows.flatMap((row) => row.instances.flatMap((one) =>
      one.bindings.flatMap((b) => b.model_binding_id ? [b.model_binding_id] : []))));
    const configured = [...built.bindingTitles].filter(([binding]) => selected.has(binding)).map(([, title]) => title);
    return { promoted: leg.promoted, name, middleware, affected: affected.length,
      reached: affected.slice(0, NAMED).map(built.title), configured: configured.slice(0, NAMED), selected: configured.length,
      configs: leg.promoted ? leg.model_binding_ids.length : configs.length,
      links: leg.promoted ? leg.links_moved.reduce((n, item) => n + item.link_count, 0) : links.length,
      digest: createHash('sha256').update(stable({ sharing, links, configs: configs.sort(), leg: { ...leg, interface_instances: affected } })).digest('hex') };
  }

  private async facts(context: AiExecutionContextWithManager, built: Built, preview: InterfaceSeriesPreview): Promise<Facts> {
    const catalogs = preview.rows.some((row) => row.shared_leg_change?.differences.length)
      ? catalogLabelsOf(await this.settings.getSettingsForWrite(context.tenantId, context.manager)) : null;
    const value = (field: string, code: string | null) => {
      const list = SHARING_CATALOGS[field];
      const option = list && catalogs?.[list]?.find((row) => row.code === code);
      const label = (language: AiWriteLanguage) => option ? catalogValueName(list, option, language) ?? option.label : code;
      return { en: label('en'), fr: label('fr'), de: label('de'), es: label('es') };
    };
    return {
      side: built.side, kept: built.kept, leg: built.leg, unproposed: built.unproposed,
      ...(preview.shared_leg ? { sharing: await this.sharingFacts(context, built, preview) } : {}),
      rows: built.rows.map(({ modelTitles, ...row }, i) => {
        const out = preview.rows[i];
        const bindings = out.instances.flatMap((one) => one.bindings);
        const change = out.shared_leg_change;
        // The command returns each row's new instances in request order. Keep the model's ordinal:
        // after leaving out one of two unnamed production instances, the new one has no ordinal.
        const flows = out.instances.map((one, index) => ({
          ...modelTitles[index], shared: one.bindings.some((binding) => binding.shared),
          path: one.bindings.map((b) => ({ leg: b.leg_type ?? '?', source: b.source_environment ?? '?', target: b.target_environment ?? '?' })),
        }));
        return { ...row, instances: out.instances.length, bindings: bindings.length,
          ...(preview.shared_leg || row.held !== undefined || flows.some((one) => one.unnamed !== undefined) ? { flows } : {}),
          ...(preview.shared_leg ? { shared: bindings.filter((b) => b.shared).length } : {}),
          ...(change ? { reachedEnvironments: [...new Set(change.interface_instances.map((one) => one.environment))].sort(),
            differences: change.differences.map(({ field, before, after }) => ({ field, before: value(field, before), after: value(field, after) })) } : {}),
          gaps: bindings.filter((binding) => binding.cross_environment || binding.outside_interface_instance_environment).length,
          checks: out.instances.filter((one) => one.signals.length).length, left: out.to_complete.length };
      }),
    };
  }
}
