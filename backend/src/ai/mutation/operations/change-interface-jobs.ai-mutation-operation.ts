import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { codedErrorOf } from '../../../applications/application-rules';
import { moduleRightRequired } from '../../../auth/module-right-required';
import { assertInterfaceWriter, interfaceNotFound, stable, type InterfaceInstanceChangePreview } from '../../../interface-bindings/interface-instance-commands.service';
import { cellOf, findJobTwins, JOB_CODES, readJobMessages, type JobFields, type LostJob } from '../../../interface-bindings/interface-job-writes';
import { nameJobs, type JobRunner, type NamedJob } from '../../../interface-bindings/interface-treatments';
import { InterfaceChangesService } from '../../../interface-changes/interface-changes.service';
import { addressLines, JOB_ROLES, jobPlace, LEG_JOB_VALUES, readFlowJobs, readJobs, type InterfaceJob, type JobRole } from '../../../interfaces/interface-jobs';
import { messageCatalog } from '../../../interfaces/interface-messages';
import { readEffectiveLegs } from '../../../interfaces/interface-usage-read';
import { ENVIRONMENTS, type InterfaceUsageReader } from '../../../interfaces/services/interfaces-base.service';
import { resolveOfferedCatalogCode } from '../../../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService, type CatalogLabel } from '../../../it-ops-settings/it-ops-settings.service';
import { catalogValueName, ENVIRONMENT_LABELS } from '../../ai-code-names';
import { aiDeploymentCardLabel } from '../../ai-deployment-read';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage, INTERFACE_CARD_LABELS, INTERFACE_LEG_TYPE_LABELS, interfaceChangeRefusalText, interfaceInstanceTitleText, interfaceJobActionText,
  interfaceJobCardText, previewSummaryText, type InterfaceJobAction, type InterfaceJobField, type InterfaceRefusalKind,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { jobRunnerText } from '../../query/ai-interface-jobs';
import { AiBusinessRecordMutationSupportService } from '../ai-business-record-mutation-support.service';
import {
  applyInterfaceChange, canNameInterfaceConnections, interfaceChangeReader, pickAttachmentInstance, previewInterfaceChange, readAttachmentTitles,
  readInstanceFacts, readRightInterfaceCard, resolveInterfaceDeployments, staleInterfaceCard, type ResolvedDeployment,
} from '../ai-interface-change';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';
import { END } from './change-interface-instances.ai-mutation-operation';

const TOOL = 'change_interface_jobs';
const ACTIONS = ['add', 'change', 'remove', 'link_message', 'unlink_message'] as const;
const LEG_TYPES = ['extract', 'transform', 'load', 'direct'] as const;
const text = (what: string) => z.string().trim().min(1).max(4000).nullable().optional().describe(`${what} null empties it.`);
const lines = (what: string) => z.array(z.string().trim().min(1).max(2000)).max(50).optional()
  .describe(`${what}, all of them, only as the person gives them: replaces the list, which is never readable here; an empty list removes them.`);

const PLACE = END.partial({ application: true }).extend({
  server: z.string().trim().min(1).optional().describe('Or a server instead of a deployment: its AST-n reference or exact name; needs the right on infrastructure.'),
}).strict();
const SETTINGS = {
  roles: z.array(z.enum(JOB_ROLES)).max(3).optional().describe('What the job does: extract, transform, load, or several.'),
  trigger_type: text('The trigger type, a value of the workspace list.'), trigger_details: text('The schedule or the event.'),
  integration_pattern: text('The integration pattern, a value of the workspace list.'), data_format: text('The output format, a value of the workspace list.'),
  authentication_mode: text('The authentication mode, a value of the workspace list.'), monitoring_url: text('The monitoring URL, only as the person gives it.'),
  source_addresses: lines('The source addresses'), target_addresses: lines('The target addresses'),
  notes: text('Notes. Never copy an address here.'),
};
const SETTING_KEYS = Object.keys(SETTINGS) as Array<keyof typeof SETTINGS>;
const FLOWS = ['environment', 'instance', 'leg', 'usage_number'];
/** The fields of each action besides `action`, `interface`, `job` and `job_runs_on`: any other is refused, so the card is the whole request. */
const FIELDS: Record<typeof ACTIONS[number], string[]> = {
  add: [...FLOWS, 'runs_on', 'from_interface', ...SETTING_KEYS], change: ['new_name', 'runs_on', 'this_interface_only', ...SETTING_KEYS],
  remove: FLOWS, link_message: ['message'], unlink_message: ['message'],
};

export const ChangeInterfaceJobsInputSchema = z.object({
  action: z.enum(ACTIONS).describe('add: a job, new or existing, at the end of the jobs of one or several flows. change: the settings, name or place of a job. '
    + 'remove: a job from flows. link_message, unlink_message: which messages of the interface the job handles.'),
  interface: z.string().trim().min(1).describe('The interface: its INT-n reference or its exact name.'),
  job: z.string().trim().min(1).max(500).describe('The exact name of the job (interface_jobs.name of the interface detail); with add, the name of the job to add.'),
  job_runs_on: z.string().trim().min(1).optional().describe('Its runs_on as the interface detail gives it, only when several jobs of the interface have this name.'),
  environment: z.enum(ENVIRONMENTS).optional().describe('add, remove: the environment of the instance whose flows change (required).'),
  instance: z.string().trim().min(1).optional().describe('add, remove: the instance by its name or title ("No name 2"), only when its environment has several.'),
  leg: z.enum(LEG_TYPES).optional().describe('add, remove: only the flows of this type. add requires it when the instance has several types.'),
  usage_number: z.int().positive().optional().describe('add, remove: one flow only, by its usage_number in the interface detail.'),
  from_interface: z.string().trim().min(1).optional()
    .describe('add: take the job of that name that this interface (INT-n, possibly the same one) already uses, with its settings. Without it, a name and a place already taken are that job; '
      + 'a name without a place is a new job.'),
  new_name: z.string().trim().min(1).max(500).optional().describe('change: the new name.'),
  runs_on: PLACE.nullable().optional().describe('add, change: where the job runs, a deployment or a server; null removes the place. Say it only when the person does.'),
  this_interface_only: z.boolean().optional().describe('change of name or place only: true leaves the job as it is for the other interfaces, and gives this one its own.'),
  ...SETTINGS,
  message: z.string().trim().min(1).optional().describe('link_message, unlink_message: the message of the interface, by its exact name (a mapping set).'),
}).strict();
type Input = z.infer<typeof ChangeInterfaceJobsInputSchema>;

type Rights = { companies: boolean; network: boolean };
type Change = { field: InterfaceJobField; before?: string | CatalogLabel | null; after: string | CatalogLabel | string[] | null; replaces?: boolean };
/** What a card shows, read at the card and again under the command's locks at its approval. */
type Facts = {
  interface: string; job: string; runner: JobRunner | null; others: string[]; effect: 'new' | 'existing' | 'update' | 'recall' | 'own' | null;
  changes: Change[]; place?: { before: JobRunner | null; after: JobRunner | null };
  flows: Array<{ leg: string; source: ResolvedDeployment; target: ResolvedDeployment; jobs: string[] }>;
  instance: { environment: string; name: string | null; unnamed?: number } | null; lost: LostJob[]; message: string | null;
};
type Card = {
  action: InterfaceJobAction; interface_ref: string; interface_title: string; interface_id: string; command: Record<string, unknown>; rights: Rights;
  instance_id: string | null; environment: string | null; facts: Facts;
};
type StoredRefusal = { kind: 'stale' | 'right' | 'read_right' | InterfaceRefusalKind | 'other' };
type JobEditCommand = { operation: 'edit_job'; interface_id: string; job_id: string; change: { action: string; fields?: JobFields; message_id?: string } };
type FlowJob = JobFields & { id?: string; key?: string };
type FlowCommand = { operation: 'edit_instance'; change: { operation: 'update_bindings'; interface_instance_id: string; bindings: Array<{ interface_binding_id: string; jobs: FlowJob[] }> } };

const LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
const environmentIn = (language: AiWriteLanguage) => (code: string) => ENVIRONMENT_LABELS[language][code] ?? code;
const key = (value: string) => value.trim().toLowerCase();

@Injectable()
export class ChangeInterfaceJobsAiMutationOperation implements AiMutationOperation<Input> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to add, change or remove a job of an interface, or to link a message to it, as the Instances tab of the interface does. '
    + 'Requires explicit user approval before execution.';
  readonly inputSchema = ChangeInterfaceJobsInputSchema;
  readonly inputSummary = {
    action: 'add, change, remove, link_message or unlink_message.',
    interface: 'INT-n reference or exact name.',
    job: 'The exact name of the job.',
    job_runs_on: 'Its runs_on, only when several jobs of the interface have this name.',
    environment: 'add, remove: the environment of the instance. With instance (name or title), leg (type of flow) and usage_number to tell its flows apart.',
    from_interface: 'add: the interface whose job of that name is taken with its settings.',
    new_name: 'change: the new name.',
    runs_on: 'add, change: application with optional environment, deployment or company; or server. null removes the place.',
    this_interface_only: 'change of name or place: true keeps the job as it is for the other interfaces.',
    settings: `add, change: ${SETTING_KEYS.join(', ')}.`,
    message: 'link_message, unlink_message: the exact name of the message.',
  };
  readonly businessResource = 'applications';
  readonly writePreview = {
    entity_type: 'interfaces',
    fields: ['interface_job'],
    reversible: false,
    prompt_hint: 'Use `change_interface_jobs` for the jobs of an interface ("ajoute le job EXPORT_STOCK à INT-31", "le job EXPORT_STOCK tourne toutes les heures", '
      + '"lie le message Stocks à ce job"). A job is a name and a place where it runs, with its technical settings. Several interfaces can share it: `change` applies to all of '
      + 'them, and the card names them. `add` puts it at the end of the jobs of the flows of one instance, named by its environment, then the type of flow (leg) when the instance has several '
      + 'types of flow. Never guess a place, a setting or a message link: leave out what the person did not say. Addresses and the monitoring URL are never readable: write them '
      + 'only as the person gives them, never into the notes. Read the interface detail first for the names of its jobs. The preview cannot be undone.',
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
    const extra = Object.keys(input).find((field) => !['action', 'interface', 'job', 'job_runs_on', ...FIELDS[input.action]].includes(field));
    if (extra) throw new BadRequestException(`${input.action} does not take ${extra}.`);
    const { manager, tenantId } = context;
    const rights: Rights = {
      companies: await this.policy.canReadEntityType(context, 'companies', manager),
      network: await canNameInterfaceConnections(this.policy, context, reader),
    };
    const intf = await this.records.resolveRecordReference(context, 'interfaces', input.interface);
    const held = await this.interfaceJobs(context, intf.id, rights);
    let command: JobEditCommand | FlowCommand;
    let instanceId: string | null = null;
    if (input.action === 'add' || input.action === 'remove') {
      ({ command, instanceId } = await this.flowCommand(context, input, intf, held, rights));
    } else {
      const job = pickJob(held, input, intf.label);
      command = { operation: 'edit_job', interface_id: intf.id, job_id: job.id, change: input.action === 'change'
        ? await this.jobChange(context, input, job, rights) : await this.messageChange(context, input, intf, job) };
    }
    const card: Omit<Card, 'facts'> = {
      action: input.action, interface_ref: intf.ref ?? intf.label, interface_title: intf.label, interface_id: intf.id, command, rights,
      instance_id: instanceId, environment: input.environment ?? null,
    };
    const preview = await previewInterfaceChange<Preview>(this.changes, reader, context, command, () => null);
    return {
      targetEntityType: 'interfaces', targetEntityId: intf.id,
      mutationInput: { command, fingerprint: preview.fingerprint },
      currentValues: { card: { ...card, facts: await this.facts(context, card, preview) } },
    };
  }

  /** The jobs of an interface, each once, named with the person's rights. */
  private async interfaceJobs(context: AiExecutionContextWithManager, interfaceId: string, rights: Rights): Promise<NamedJob[]> {
    const lists = await readFlowJobs(context.manager, context.tenantId, [interfaceId]);
    const jobs = [...new Map([...lists.values()].flat().map((job) => [job.id, job])).values()];
    return nameJobs(context.manager, context.tenantId, jobs, rights.network);
  }

  /** The place a person names, as the fields of a job; `environment` when they name none. */
  private async place(context: AiExecutionContextWithManager, place: NonNullable<Input['runs_on']>, environment: string | null, rights: Rights): Promise<JobFields> {
    const { server, ...end } = place;
    if (server) {
      if (Object.keys(end).length) throw new BadRequestException('A job runs on a deployment or on a server: give one of them.');
      if (!rights.network) {
        throw moduleRightRequired('infrastructure', 'reader', 'Servers are read with the right on infrastructure (reader level), which this person does not have: nothing was prepared.');
      }
      return { runner_instance_id: null, runner_asset_id: (await this.records.resolveRecordReference(context, 'assets', server)).id };
    }
    if (!end.application) throw new BadRequestException('runs_on names the application of the deployment, or a server.');
    const wanted = end.environment ?? environment;
    if (!wanted) throw new BadRequestException('Say the environment of the deployment the job runs on (runs_on.environment).');
    const [found] = await resolveInterfaceDeployments(context, this.records, rights.companies, [{ ...end, application: end.application }], wanted);
    return { runner_instance_id: found.id, runner_asset_id: null };
  }

  /** The settings a person gives, each catalog value by the code the workspace offers. */
  private async values(context: AiExecutionContextWithManager, input: Input, job?: InterfaceJob): Promise<JobFields> {
    const settings = await this.settings.getSettingsForWrite(context.tenantId, context.manager);
    const out: JobFields = {};
    for (const field of SETTING_KEYS) {
      const value = input[field];
      if (value === undefined) continue;
      const catalog = JOB_CODES[field as keyof typeof JOB_CODES];
      if (field === 'roles') out.roles = JOB_ROLES.filter((role) => (value as JobRole[]).includes(role));
      else if (Array.isArray(value)) out[field] = addressLines(value.join('\n')).join('\n') || null;
      else if (catalog && value) {
        out[field] = resolveOfferedCatalogCode(value, settings[catalog[0]] || [], { list: catalog[0], what: catalog[1], held: job?.[field] });
      } else out[field] = value;
    }
    return out;
  }

  private async jobChange(context: AiExecutionContextWithManager, input: Input, job: NamedJob, rights: Rights) {
    const environment = job.runner?.kind === 'deployment' ? job.runner.environment : null;
    const given: JobFields = {
      ...(input.new_name && { name: input.new_name }),
      ...(input.runs_on === null ? { runner_instance_id: null, runner_asset_id: null } : input.runs_on ? await this.place(context, input.runs_on, environment, rights) : {}),
      ...await this.values(context, input, job),
    };
    // Whether an address is already the one held is never told: it is written as given.
    const said = Object.entries(given).filter(([field, value]) => ADDRESSES.has(field) || stable(value ?? null) !== stable(job[field as keyof JobFields] ?? null));
    if (!said.length) throw new BadRequestException('The job already holds these values: nothing to change.');
    const fields = Object.fromEntries(said) as JobFields;
    if (!input.this_interface_only) return { action: 'update', fields };
    if (said.some(([field]) => !['name', 'runner_instance_id', 'runner_asset_id'].includes(field))) {
      throw new BadRequestException('this_interface_only goes with a new name or place alone: the settings of a job are the same for every interface that uses it. '
        + 'Give this interface its own job first, by another name or place, then change its settings.');
    }
    return { action: 'rename', fields };
  }

  private async messageChange(context: AiExecutionContextWithManager, input: Input, intf: { id: string; label: string }, job: NamedJob) {
    if (!input.message) throw new BadRequestException(`${input.action} names the message (message).`);
    const { items } = await messageCatalog(context.manager, context.tenantId, intf.id);
    const wanted = items.filter((item) => key(item.name) === key(input.message!));
    const exact = wanted.filter((item) => item.name.trim() === input.message!.trim());
    const [message, other] = exact.length === 1 ? exact : wanted;
    if (!message) throw new NotFoundException(`${intf.label} has no message named "${input.message}"; its messages: ${items.map((item) => item.name).join(', ') || 'none'}.`);
    if (other) throw new BadRequestException(`${intf.label} has several messages named "${input.message}": rename one on its Mappings tab; nothing was prepared.`);
    const linked = (await readJobMessages(context.manager, context.tenantId, [intf.id])).some((link) => link.job_id === job.id && link.mapping_set_id === message.id);
    const link = input.action === 'link_message';
    if (linked === link) throw new BadRequestException(`This message is ${link ? 'already' : 'not'} linked to the job: nothing to change.`);
    return { action: link ? 'link' : 'unlink', message_id: message.id };
  }

  /** The new list of jobs of the flows a person names: one more job at the end, or one less. */
  private async flowCommand(context: AiExecutionContextWithManager, input: Input, intf: { id: string; label: string }, held: NamedJob[], rights: Rights) {
    const { manager, tenantId } = context;
    if (!input.environment) throw new BadRequestException(`${input.action} names the environment of the instance (environment).`);
    const titles = await readAttachmentTitles(context, intf.id, input.environment);
    const instance = pickAttachmentInstance(titles, input.instance, `${intf.label} in ${input.environment}`);
    const facts = await readInstanceFacts(context, intf.id, instance.id, { companies: rights.companies, connections: false });
    if (!facts) throw interfaceNotFound();
    let flows = facts.bindings.filter((row, i) => (!input.leg || row.leg === input.leg) && (!input.usage_number || i + 1 === input.usage_number));
    if (!flows.length) {
      throw new BadRequestException(`This instance has no such flow; its flows: ${facts.bindings.map((row, i) => `${i + 1}. ${row.leg}`).join(', ') || 'none'}.`);
    }
    const lists = await readFlowJobs(manager, tenantId, [intf.id]);
    const ids = (flow: { id: string }): FlowJob[] => (lists.get(flow.id) ?? []).map((job) => ({ id: job.id }));
    let next: (flow: { id: string }) => FlowJob[];
    if (input.action === 'remove') {
      const job = pickJob(held, input, intf.label);
      flows = flows.filter((flow) => ids(flow).some((one) => one.id === job.id));
      if (!flows.length) throw new BadRequestException('These flows do not have this job: nothing to remove.');
      next = (flow) => ids(flow).filter((one) => one.id !== job.id);
    } else {
      if (new Set(flows.map((row) => row.leg)).size > 1) {
        throw new BadRequestException(`This instance has several types of flow (${[...new Set(flows.map((row) => row.leg))].join(', ')}): ask the person which one, then name it (leg).`);
      }
      const added = await this.addedJob(context, input, rights);
      next = (flow) => [...ids(flow), added];
    }
    const command: FlowCommand = { operation: 'edit_instance', change: { operation: 'update_bindings', interface_instance_id: instance.id,
      bindings: flows.map((flow) => ({ interface_binding_id: flow.id, jobs: next(flow) })) } };
    return { command, instanceId: instance.id };
  }

  private async addedJob(context: AiExecutionContextWithManager, input: Input, rights: Rights): Promise<FlowJob> {
    const settings = SETTING_KEYS.filter((field) => input[field] !== undefined);
    if (input.from_interface) {
      if (settings.length || input.runs_on !== undefined) throw new BadRequestException('A job taken from an interface comes with its place and settings: add it, then change it.');
      const owner = await this.records.resolveRecordReference(context, 'interfaces', input.from_interface);
      return { id: pickJob(await this.interfaceJobs(context, owner.id, rights), input, owner.label).id };
    }
    if (input.job_runs_on) throw new BadRequestException('add names the place of a new job with runs_on; job_runs_on goes with from_interface.');
    const job: JobFields = { name: input.job, ...(input.runs_on ? await this.place(context, input.runs_on, input.environment!, rights) : {}) };
    const twin = (await findJobTwins(context.manager, context.tenantId, [job])).get(cellOf(job));
    if (twin) {
      if (settings.length) throw new BadRequestException('A job already has this name at this place, with its own settings: add it without settings, then change it.');
      // What a server already runs is not told to a person who does not read it: `place` refused them before.
      return { id: twin };
    }
    return { ...job, ...await this.values(context, input), key: 'new' };
  }

  /** What the card says, from what is stored and the command alone. */
  private async facts(context: AiExecutionContextWithManager, card: Omit<Card, 'facts'>, preview: Preview): Promise<Facts> {
    const { manager, tenantId } = context;
    const [row] = await manager.query(`SELECT concat_ws(' - ', interface_reference, name) AS label FROM interfaces WHERE tenant_id = $1 AND id = $2`, [tenantId, card.interface_id]);
    if (!row) throw interfaceNotFound();
    const settings = await this.settings.getSettingsForWrite(tenantId, manager);
    const say = (field: InterfaceJobField, value: unknown): string | CatalogLabel | null => {
      const list = JOB_CODES[field as keyof typeof JOB_CODES]?.[0];
      if (Array.isArray(value)) return value.join(',') || null;
      if (!value || !list) return (value as string | null | undefined) ?? null;
      const { code, label, translations } = (settings[list] as CatalogLabel[] | undefined ?? []).find((item) => item.code === value) ?? { code: String(value), label: String(value) };
      return { code, label, ...(translations && { translations }) };
    };
    const changed = (fields: JobFields, before?: InterfaceJob): Change[] => (['name', ...SETTING_KEYS] as InterfaceJobField[]).flatMap((field): Change[] => {
      const value = fields[field];
      if (value === undefined || (!before && (field === 'name' || value === null || (Array.isArray(value) && !value.length)))) return [];
      if (ADDRESSES.has(field)) return [{ field, after: addressLines(value as string | null), ...(before?.[field] ? { replaces: true } : {}) }];
      return [{ field, ...(before ? { before: say(field, before[field]) } : {}), after: say(field, value) }];
    });
    const base: Facts = { interface: row.label, job: '', runner: null, others: [], effect: null, changes: [], flows: [], instance: null, lost: preview.lost_jobs ?? [], message: null };
    const command = card.command as JobEditCommand | FlowCommand;
    const lists = await readFlowJobs(manager, tenantId, [card.interface_id]);
    const named = async (job: InterfaceJob) => (await nameJobs(manager, tenantId, [job], card.rights.network))[0];
    const others = (job: NamedJob) => job.used_by.filter((use) => use.id !== card.interface_id).map((use) => use.interface_reference ?? use.name);

    if (command.operation === 'edit_job') {
      const job = [...lists.values()].flat().find((one) => one.id === command.job_id);
      if (!job) throw staleInterfaceCard();
      const known = await named(job);
      const facts: Facts = { ...base, job: job.name, runner: known.runner, others: others(known) };
      if (command.change.message_id) {
        const { items } = await messageCatalog(manager, tenantId, card.interface_id);
        return { ...facts, message: items.find((item) => item.id === command.change.message_id)?.name ?? null };
      }
      const fields = command.change.fields!;
      const moved = 'runner_instance_id' in fields || 'runner_asset_id' in fields;
      const effect = preview.effect;
      return { ...facts, effect: effect === 'recall' || effect === 'own' ? effect : 'update', changes: changed(fields, job),
        ...(moved ? { place: { before: known.runner, after: (await named({ ...job, ...fields })).runner } } : {}) };
    }

    const { bindings } = command.change;
    const instance = (await readAttachmentTitles(context, card.interface_id, card.environment!)).find((one) => one.id === card.instance_id);
    const stored = await readInstanceFacts(context, card.interface_id, card.instance_id!, { companies: card.rights.companies, connections: false });
    if (!instance || !stored) throw staleInterfaceCard();
    const last = bindings[0].jobs[bindings[0].jobs.length - 1];
    const gone = card.action === 'remove' ? lists.get(bindings[0].interface_binding_id)?.find((job) => !bindings[0].jobs.some((one) => one.id === job.id)) : undefined;
    const isNew = card.action === 'add' && !last.id;
    const existing = gone ?? (isNew ? undefined : (await readInterfaceJob(context, last.id!)));
    if (!isNew && !existing) throw staleInterfaceCard();
    const first = stored.bindings.find((flow) => flow.id === bindings[0].interface_binding_id);
    if (!first) throw staleInterfaceCard();
    // What the server gives a new job by itself: the role of its leg and, as the first job of the flow, the values of the leg.
    const leg = isNew ? (await readEffectiveLegs(manager, tenantId, [card.interface_id])).find((one) => one.id === first.leg_id) : undefined;
    const lent = leg && bindings[0].jobs.length === 1 ? Object.fromEntries(LEG_JOB_VALUES.map((field) => [field, leg[field] ?? null])) : {};
    const role = leg && (leg.leg_type === 'extract' || leg.leg_type === 'load') ? { roles: [leg.leg_type as JobRole] } : {};
    const job = await named(existing ?? { ...last, id: NO_JOB } as unknown as InterfaceJob);
    const nameOf = (item: FlowJob, id: string) => item.name ?? (item.id === existing?.id ? existing!.name : lists.get(id)?.find((one) => one.id === item.id)?.name) ?? '?';
    return {
      ...base, job: job.name, runner: job.runner, others: others(job), effect: card.action === 'add' ? (isNew ? 'new' : 'existing') : null,
      changes: isNew ? changed({ ...role, ...lent, ...last }) : [],
      instance: { environment: card.environment!, name: instance.name, ...(instance.unnamed === undefined ? {} : { unnamed: instance.unnamed }) },
      flows: bindings.map((binding) => {
        const flow = stored.bindings.find((one) => one.id === binding.interface_binding_id);
        if (!flow) throw staleInterfaceCard();
        return { leg: flow.leg, source: flow.source, target: flow.target, jobs: binding.jobs.map((item) => nameOf(item, flow.id)) };
      }),
    };
  }

  interfaceCardReads(preview: AiMutationPreview) {
    const { facts } = preview.current_values?.card as Card;
    const companies = facts.flows.some((row) => [row.source, row.target].some((end) => !end.alone && (end.shared || !!end.companies?.length)));
    const infrastructure = [facts.runner, facts.place?.before, facts.place?.after].some((runner) => runner?.kind === 'server' && !('withheld' in runner));
    return { applications: true, companies, infrastructure };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const card = preview.current_values?.card as Card;
    const refusal = preview.current_values?.interface_change_refusal as StoredRefusal | undefined;
    const { facts } = card;
    const env = environmentIn(language);
    const deployment = (end: ResolvedDeployment) => `${end.application} · ${aiDeploymentCardLabel(end, env(end.environment), language)}`;
    const roles = (value: string) => value.split(',').map((role) => INTERFACE_LEG_TYPE_LABELS[language][role] ?? role).join(', ');
    const say = (field: InterfaceJobField, value: string | CatalogLabel | null | undefined): string | null => {
      if (!value) return null;
      if (typeof value === 'string') return field === 'roles' ? roles(value) : value;
      return catalogValueName(JOB_CODES[field as keyof typeof JOB_CODES][0], value, language) ?? value.code;
    };
    const body = interfaceJobCardText(language, {
      action: card.action, ref: card.interface_ref, job: facts.job, place: runnerText(facts.runner, env), effect: facts.effect, others: facts.others,
      changes: facts.changes.map((row) => (Array.isArray(row.after) ? { field: row.field, after: row.after.join(', ') || null, replaces: !!row.replaces }
        : { field: row.field, ...('before' in row ? { before: say(row.field, row.before) } : {}), after: say(row.field, row.after) })),
      ...(facts.place ? { moved: { before: runnerText(facts.place.before, env), after: runnerText(facts.place.after, env) } } : {}),
      instance: facts.instance ? interfaceInstanceTitleText(language, env(facts.instance.environment), facts.instance) : null,
      flows: facts.flows.map((row) => ({ step: INTERFACE_LEG_TYPE_LABELS[language][row.leg] ?? row.leg, source: deployment(row.source), target: deployment(row.target), jobs: row.jobs })),
      deleted: facts.lost.filter((job) => !job.stays).map((job) => job.name), unlinked: facts.lost.filter((job) => job.stays).map((job) => job.name), message: facts.message,
    });
    const errorMessage = preview.status === 'failed' && refusal ? interfaceChangeRefusalText(language, refusal.kind === 'stale' ? { kind: 'stale' } : { kind: refusal.kind }) : undefined;
    const action = interfaceJobActionText(language, card.action, facts.job, card.interface_ref);
    const summary = errorMessage ?? (language !== 'en' ? previewSummaryText(language, preview.status, action, { errorMessage: preview.error_message })
      : preview.status === 'pending' ? `${action.charAt(0).toUpperCase()}${action.slice(1)}.`
        : preview.status === 'executed' ? `${interfaceJobActionText(language, card.action, facts.job, card.interface_ref, true)}.`
          : preview.status === 'failed' ? preview.error_message || 'Job change failed.' : `Job change ${preview.status}.`);
    return {
      target: { entity_type: 'interfaces', entity_id: preview.target_entity_id, ref: card.interface_ref, title: card.interface_title },
      changes: { interface_job: { label: INTERFACE_CARD_LABELS.job[language], from: null, to: errorMessage && refusal?.kind === 'read_right' ? errorMessage : body, format: 'markdown' } },
      summary, ...(errorMessage ? { errorMessage } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    await applyInterfaceChange(this.changes, this.policy, context, preview, (reader) => this.assertCardHolds(context, reader, preview));
  }

  /**
   * The card read again under the command's own locks: its preview runs first (read only) and takes them in the command's
   * order. Then the command stored must be the card's, the rights its names needed held, and everything it shows the same.
   */
  private async assertCardHolds(context: AiExecutionContextWithManager, reader: InterfaceUsageReader, preview: AiMutationPreview): Promise<void> {
    const card = preview.current_values?.card as Card;
    const command = preview.mutation_input?.command as Record<string, unknown>;
    if (stable(command) !== stable(card.command)) throw staleInterfaceCard();
    let fresh: Preview;
    try {
      fresh = await this.changes.preview({ command }, reader, { manager: context.manager }) as Preview;
    } catch (error) {
      // A message or a deployment the card named, gone since: the command calls it malformed.
      if (error instanceof HttpException && codedErrorOf(error).code === 'INTERFACE_COMMAND_INVALID') throw staleInterfaceCard();
      throw error;
    }
    const { companies, infrastructure } = this.interfaceCardReads(preview);
    if ((companies && !await this.policy.canReadEntityType(context, 'companies', context.manager))
        || (infrastructure && !await canNameInterfaceConnections(this.policy, context))) throw readRightInterfaceCard();
    if (stable(await this.facts(context, card, fresh)) !== stable(card.facts)) throw staleInterfaceCard();
  }
}

type Preview = Partial<Pick<InterfaceInstanceChangePreview, 'blockers'>> & { fingerprint: string; lost_jobs?: LostJob[]; effect?: string };
/** The fields whose held value is never told, on a card as in a reading. */
const ADDRESSES: ReadonlySet<string> = new Set(['source_addresses', 'target_addresses', 'monitoring_url']);
const NO_JOB = '00000000-0000-0000-0000-000000000000';

const runnerText = (runner: JobRunner | null, environment: (code: string) => string): string | null | undefined => (runner ? jobRunnerText(runner, environment) : undefined);

async function readInterfaceJob(context: AiExecutionContextWithManager, id: string): Promise<InterfaceJob | undefined> {
  return (await readJobs(context.manager, context.tenantId, [id])).get(id);
}

/** The job a person names among those of an interface; several of one name are told apart by their place. */
function pickJob(jobs: NamedJob[], input: Pick<Input, 'job' | 'job_runs_on'>, where: string): NamedJob {
  const named = jobs.filter((job) => key(job.name) === key(input.job));
  const placed = (job: NamedJob) => LANGUAGES.some((language) => {
    const place = runnerText(job.runner, environmentIn(language));
    return !!place && key(place) === key(input.job_runs_on!);
  });
  let found = input.job_runs_on ? named.filter(placed) : named;
  const exact = found.filter((job) => job.name.trim() === input.job.trim());
  if (found.length > 1 && exact.length === 1) found = exact;
  if (found.length === 1) return found[0];
  if (!found.length) {
    throw new NotFoundException(`${where} has no job named "${input.job}"${input.job_runs_on ? ` that runs on "${input.job_runs_on}"` : ''}; its jobs: ${
      jobs.map((job) => job.name).join(', ') || 'none'}.`);
  }
  const places = found.map((job) => runnerText(job.runner, environmentIn('en')) ?? (jobPlace(job) || job.runner ? 'a server this person does not read' : 'no place'));
  throw new BadRequestException(`${where} has ${found.length} jobs named "${input.job}" (${places.join('; ')}): ${new Set(places).size === places.length
    ? 'ask the person which one, then name its place (job_runs_on). One without a place is changed on the Instances tab of the interface'
    : 'only the Instances tab of the interface tells them apart: rename one there'}; nothing was prepared.`);
}
