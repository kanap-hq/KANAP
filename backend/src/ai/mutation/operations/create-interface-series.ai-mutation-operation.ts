import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { readDeploymentDesignations } from '../../../app-instances/deployment-designation';
import { deploymentOfCompany } from '../../../app-instances/deployment-label';
import { assertInterfaceWriter, interfaceNotFound, stable, type InterfaceChangeBlocker } from '../../../interface-bindings/interface-instance-commands.service';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import type { InterfaceSeriesCommand, InterfaceSeriesPreview, InterfaceSeriesResult } from '../../../interface-series/interface-series.service';
import {
  indistinctEnvironments, keptLegType, readSeriesModel, seriesInstance, seriesProposals, type SeriesProposal,
} from '../../../interface-series/series-proposals';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../../interfaces/services/interfaces-base.service';
import { ENVIRONMENT_LABELS } from '../../ai-code-names';
import { aiDeploymentLabel } from '../../ai-deployment-read';
import { familyReferenceNumber } from '../../ai-entity-reference.util';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, INTERFACE_CHANGE_REFUSED_MESSAGE, INTERFACE_LEG_TYPE_LABELS, interfaceChangeRefusalText, interfaceInstanceTitleText,
  interfaceRefusalReasonText, interfaceSeriesActionText, interfaceSeriesCardText, previewSummaryText, quoted, type InterfaceRefusalKind,
  type InterfaceSeriesCardRow,
  INTERFACE_CARD_LABELS,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, assertInterfaceTargetModel, companiesRightRequired, instanceNameKey, interfaceBlockerSentence, interfaceChangeReader,
  interfaceRefusalKind, pickAttachmentInstance, previewInterfaceChange, readRightInterfaceCard, staleInterfaceCard,
} from '../ai-interface-change';
import { readInterfaceInstanceTitles } from '../ai-interface-instance-titles';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview, AiPreviewExecutionRefusal } from '../ai-mutation-operation.types';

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
  leave_out: z.boolean().optional().describe('True: this new interface does not repeat that instance.'),
  deployment: z.string().trim().min(1).optional().describe('The deployment of the application of this new interface: its name or label.'),
  deployment_environment: z.enum(ENVIRONMENTS).optional().describe('The environment of that deployment, when it is not the instance\'s (an environment gap).'),
  company: z.string().trim().min(1).optional().describe('A company the deployment serves, to tell deployments apart.'),
}).strict();
const ROW = z.object({
  application: z.string().trim().min(1).describe('The application at the other end: its APP-n reference or exact name.'),
  name: z.string().trim().min(1).describe('The name of the new interface.'),
  business_code: z.string().trim().min(1).optional().describe('Its business code, when the person gives one.'),
  instances: z.array(CHOICE).optional().describe('Choices for model instances: their deployment, or their leaving out. Each other instance takes the only '
    + 'deployment of the application in its environment.'),
}).strict();

export const CreateInterfaceSeriesInputSchema = z.object({
  interface: z.string().trim().min(1).describe('The model interface: its INT-n reference or its exact name.'),
  side: z.enum(['targets', 'sources']).describe('targets: each new interface goes from the model\'s source to its application; sources: from its application to the model\'s target.'),
  interfaces: z.array(ROW).min(1).describe(`The new interfaces: ${MAX_ROWS} at most, each repeating the model's instances, ${MAX_ROW_INSTANCES} per interface `
    + `and ${MAX_INSTANCES} in all at most.`),
}).strict();

type Input = z.infer<typeof CreateInterfaceSeriesInputSchema>;
type Title = { environment: string; name: string | null; unnamed?: number };
/** What a card shows, read at the card and again under the command's locks at its approval. */
type Facts = {
  side: Input['side']; kept: string; leg: string;
  rows: InterfaceSeriesCardRow[]; unproposed: { total: number; rows: Title[] };
};
type Card = { model_ref: string; model_title: string; interface_id: string; input: Input; companies: boolean; command: InterfaceSeriesCommand; facts: Facts };
type Built = Omit<Facts, 'rows'> & { command: InterfaceSeriesCommand; rows: Array<{ name: string; code: string | null; application: string }> };
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other'; row?: number };

@Injectable()
export class CreateInterfaceSeriesAiMutationOperation implements AiMutationOperation<Input> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to create a series of new interfaces from a model interface, toward new targets or from new sources, as the '
    + '"Create in series" window of the interface page does. Requires explicit user approval before execution.';
  readonly inputSchema = CreateInterfaceSeriesInputSchema;
  readonly inputSummary = {
    interface: 'The model: INT-n reference or exact name.',
    side: 'targets (new targets of the model\'s source) or sources (new sources of the model\'s target).',
    interfaces: `Up to ${MAX_ROWS}: application (APP-n or exact name), name, business_code; instances: environment, instance_name, leave_out, deployment, `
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
      + 'ask the person, never choose. Nothing is shared and nothing is completed: an existing interface is changed with the other interface tools.',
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
      model_ref: intf.ref ?? intf.label, model_title: intf.label, interface_id: intf.id, input, companies, command: built.command, facts: facts(built, preview),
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
    const titles = await readInterfaceInstanceTitles(manager, tenantId, [model.id]);
    const title = (id: string): Title => {
      const row = titles.get(id);
      return row ? { environment: row.environment, name: row.name, ...(row.unnamed === undefined ? {} : { unnamed: row.unnamed }) } : { environment: '?', name: null };
    };
    const titleText = (id: string) => { const row = title(id); return interfaceInstanceTitleText('en', ENVIRONMENT_LABELS.en[row.environment] ?? row.environment, row); };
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
    const sameName = twice(input.interfaces.map((row) => row.name.toLowerCase()));
    if (sameName) throw new BadRequestException(`Two new interfaces are named "${sameName}": give each its own name; nothing was prepared.`);
    const taken: Array<{ label: string }> = await manager.query(
      `SELECT concat_ws(' - ', interface_reference, name) AS label FROM interfaces WHERE tenant_id = $1 AND lower(name) = ANY($2::text[]) ORDER BY 1 LIMIT ${NAMED}`,
      [tenantId, input.interfaces.map((row) => row.name.toLowerCase())]);
    if (taken.length) {
      throw new BadRequestException(`These names are already taken: ${taken.map((row) => row.label).join(', ')}. Give the new interfaces other names; nothing was prepared.`);
    }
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
    const rows = input.interfaces.map((row, i) => {
      const app = resolved[i];
      const where = `"${row.name}" (${app.label})`;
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
      const repeated = proposals.filter((one) => !chosen.get(one)?.leave_out);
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
        if (found.length === 1) return [seriesInstance(model, side, false, proposal, found[0].id)];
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
      return { ...pair, name: row.name, ...(row.business_code ? { business_code: row.business_code } : {}), instances };
    });
    if (count > MAX_INSTANCES) throw new BadRequestException(tooLarge);
    if (problems.length) {
      throw new BadRequestException(`Nothing was prepared. ${[...problems.slice(0, NAMED), ...(problems.length > NAMED ? [`And ${problems.length - NAMED} more.`] : [])].join(' ')}`);
    }
    return {
      command: { operation: 'create_interface_series', interface_id: model.id, side, share_leg: false, rows },
      side, kept: apps.find((app) => app.id === keptId)?.label ?? '?', leg: keptLegType(model.integration_route_type, side),
      rows: input.interfaces.map((row, i) => ({ name: row.name, code: row.business_code ?? null, application: resolved[i].label })),
      unproposed: { total: unproposed.length, rows: unproposed.slice(0, NAMED).map((one) => title(one.id)) },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const created = preview.current_values?.created as string[] | undefined;
    const { facts } = card;
    const env = (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
    const hidden = facts.rows.slice(NAMED);
    const text = interfaceSeriesCardText(language, {
      model: card.model_title, side: facts.side, kept: facts.kept, leg: INTERFACE_LEG_TYPE_LABELS[language][facts.leg] ?? facts.leg,
      rows: { total: facts.rows.length, rows: facts.rows.slice(0, NAMED) },
      remaining: hidden.reduce((sum, row) => ({ instances: sum.instances + row.instances, bindings: sum.bindings + row.bindings, gaps: sum.gaps + row.gaps,
        checks: sum.checks + row.checks, left: sum.left + row.left }), { instances: 0, bindings: 0, gaps: 0, checks: 0, left: 0 }),
      unproposed: { total: facts.unproposed.total, rows: facts.unproposed.rows.map((row) => interfaceInstanceTitleText(language, env(row.environment), row)) },
    });
    const row = refusal?.row === undefined ? undefined : facts.rows[refusal.row];
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale' ? { kind: 'stale' }
      : { kind: refusal.kind, ...(row ? { subject: `${quoted(language, row.name)} (${row.application})` } : {}) }) : undefined;
    const count = facts.rows.length;
    const action = interfaceSeriesActionText(language, card.model_ref, count);
    const refs = created?.length ? `${[...created.slice(0, NAMED), ...(created.length > NAMED ? [`+${created.length - NAMED}`] : [])].join(', ')}.` : null;
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message, executed: refs ? [refs] : [] })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceSeriesActionText(language, card.model_ref, count, true)}${refs ? `: ${refs}` : '.'}`
          : preview.status === 'failed' ? preview.error_message || 'Series of interfaces failed.' : `Series of interfaces ${preview.status}.`);
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.model_ref, title: card.model_title },
      changes: { interface_series: { label: INTERFACE_CARD_LABELS.series[language], from: null, to: text, format: 'markdown' } },
      summary, ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    // Read again at the approval: the switch may be off, or the right gone, since the card.
    assertInterfaceTargetModel();
    await this.policy.assertWriteAccess(context, 'applications', context.manager, { level: 'member' });
    const reader = await interfaceChangeReader(this.policy, context);
    // The card is the series' idempotency key. The command's own lock of the key comes first: a second approval waits for the first,
    // then finds its entry, and the command answers the first result again, written once.
    const key = preview.id.toLowerCase();
    await context.manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`interface_series:${context.tenantId}:${key}`]);
    const [done] = await context.manager.query('SELECT 1 FROM audit_log WHERE tenant_id = $1 AND table_name = $2 AND record_id = $3 LIMIT 1',
      [context.tenantId, 'interface_series', key]);
    const result = await applyInterfaceChange(this.changes, reader, context, preview,
      done ? async () => undefined : () => this.assertCardHolds(context, reader, preview), key) as InterfaceSeriesResult;
    const card = preview.current_values?.card as Card;
    const created = result.rows.filter((row) => row.interface.created).map((row) => `${row.interface.interface_reference} - ${card.facts.rows[row.row].name}`);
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
    if (stable(again.command) !== stable(command) || stable(facts(again, fresh)) !== stable(card.facts)) throw staleInterfaceCard();
  }
}

/** The card's facts: the rows the command makes, counted from the server's preview (instances, bindings, gaps, signals, what is left). */
function facts(built: Built, preview: InterfaceSeriesPreview): Facts {
  return {
    side: built.side, kept: built.kept, leg: built.leg, unproposed: built.unproposed,
    rows: built.rows.map((row, i) => {
      const out = preview.rows[i];
      return { ...row, instances: out.instances.length, bindings: out.instances.reduce((sum, one) => sum + one.bindings.length, 0),
        gaps: out.instances.flatMap((one) => one.bindings).filter((binding) => binding.cross_environment || binding.outside_interface_instance_environment).length,
        checks: out.instances.filter((one) => one.signals.length).length, left: out.to_complete.length };
    }),
  };
}
