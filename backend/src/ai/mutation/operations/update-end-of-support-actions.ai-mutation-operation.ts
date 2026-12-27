import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { z } from 'zod';
import { moduleRightRequired } from '../../../auth/module-right-required';
import { parseItemNumber } from '../../../common/parse-item-number';
import { textOrNull } from '../../../common/text-or-null';
import { taskIncidentVisibilitySql } from '../../../incidents/incident-visibility';
import { ACTION_MODULES, DEADLINE_COLUMNS, DeadlineActionLinksService } from '../../../technologies/reports/deadline-action-links.service';
import {
  ACTION_RECORDS,
  ACTION_TYPES,
  actionColumns,
  actionStateOf,
  deadlineTargetOf,
  readsSomeAction,
  type ActionReach,
  type ActionType,
} from '../../../technologies/reports/deadline-actions';
import { DEADLINE_TYPES, EndOfSupportService, HORIZONS, type DeadlineRow, type DeadlineType } from '../../../technologies/reports/end-of-support.service';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage,
  endOfSupportActionCardText,
  previewSummaryText,
  quoted,
  writeActionText,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { listAiSupportDeadlines } from '../../query/ai-support.query';
import { resolveAiActionReach, resolveAiApplicationsReach } from '../../query/ai-technologies.query';
import { assertKnownKeys } from '../ai-known-keys';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';
import { previewTarget } from '../ai-preview-target';

const TOOL = 'update_end_of_support_actions';
const ACTIONS = ['attach', 'detach'] as const;
const MILESTONES = ['end_of_life', 'support_contract'] as const;

export const UpdateEndOfSupportActionsInputSchema = z.object({
  action: z.enum(ACTIONS)
    .describe('attach the item to the deadline, or detach it.'),
  item: z.string().trim().min(1)
    .describe('The project, the request or the task: a PRJ-n, REQ-n or T-n reference, its UUID or its exact name.'),
  item_type: z.enum(ACTION_TYPES).optional()
    .describe('project, request or task. Needed when a name fits several of them.'),
  subject_type: z.enum(DEADLINE_TYPES)
    .describe('Type of the deadline\'s subject, as `subject_type` of support_deadlines.'),
  subject: z.string().trim().min(1)
    .describe('The subject of the deadline: its reference (TEC-n, APP-n, AST-n) or its exact name.'),
  version: z.string().trim().min(1).max(100).optional()
    .describe('For a technology or an operating system: the version label. Needed when several versions have a deadline.'),
  milestone: z.enum(MILESTONES).optional()
    .describe('For hardware: end_of_life or support_contract. Needed when the asset has both deadlines.'),
}).strict();

type UpdateEndOfSupportActionsInput = z.infer<typeof UpdateEndOfSupportActionsInputSchema>;
type Action = (typeof ACTIONS)[number];
type Item = {
  type: ActionType;
  id: string;
  reference: string;
  label: string;
  end: string | null;
  open: boolean;
  /** A request converted into projects, a task converted into a request not rejected since: the deadline follows what it became. */
  converted: boolean;
};

/** The family of the record a deadline belongs to: its write right is the one the change asks for. */
const FAMILIES: Record<DeadlineType, 'technologies' | 'applications' | 'assets'> = {
  technology: 'technologies',
  operating_system: 'technologies',
  application: 'applications',
  hardware: 'assets',
};

/** The family a reference names. */
const PREFIXES: Record<string, ActionType> = { PRJ: 'project', REQ: 'request', T: 'task' };
const REFERENCE_RE = /^(PRJ|REQ|T)-(\d+)$/i;

const key = (value: unknown) => String(value ?? '').trim().toLowerCase();
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const resourceOf = (family: unknown) => (family === 'applications' ? 'applications' : 'infrastructure');

/**
 * Attaches one project, request or task to a deadline of the End of support report, or detaches it,
 * as the report's page does: the deadline is a row the caller reads in the report, the write goes
 * through `DeadlineActionLinksService`. It takes the page's rights: the report (infrastructure
 * reader), the write of the subject, the read of the item's whole family. A task of an incident the
 * caller may not read is not found.
 *
 * A request or a task that was converted is followed on its own to what it became: it is not attached
 * once converted, and what it became is not attached again.
 *
 * The approval is refused when the item was attached or detached in between, or when the deadline is
 * no longer the one the card showed. The undo is the opposite change; the link of the item with the
 * subject, made on the way by an attachment, stays, as when the page detaches it.
 */
@Injectable()
export class UpdateEndOfSupportActionsAiMutationOperation implements AiMutationOperation<UpdateEndOfSupportActionsInput> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to attach a project, a request or a task to a deadline of the End of support report (a technology or operating system version, an application, one of the two dates of a piece of hardware), or to detach it. Requires explicit user approval before execution.';
  readonly inputSchema = UpdateEndOfSupportActionsInputSchema;
  readonly inputSummary = {
    action: '`attach` or `detach`.',
    item: 'The project, the request or the task: PRJ-n, REQ-n, T-n, the UUID, or its exact name.',
    item_type: '`project`, `request` or `task`, when a name fits several of them.',
    subject_type: '`technology`, `operating_system`, `application` or `hardware`, as in support_deadlines.',
    subject: 'The subject of the deadline: TEC-n, APP-n, AST-n, or its exact name.',
    version: 'Version label, for a technology or an operating system.',
    milestone: '`end_of_life` or `support_contract`, for hardware.',
  };
  readonly businessResource = 'infrastructure';
  readonly businessResources = ['infrastructure', 'applications'] as const;
  readonly writePreview = {
    entity_type: 'support_deadlines',
    fields: ['actions'],
    reversible: true,
    prompt_hint: 'Use `update_end_of_support_actions` to say that a project, a request or a task deals with a deadline of the End of support report ("attach PRJ-12 to the end of support of PostgreSQL 14"), or to detach it: one item and one deadline per call. '
      + 'Read the deadline first (query_entities on support_deadlines): its `subject_type`, `subject`, `version` and `milestone` name it. A deadline takes several items. '
      + 'A task converted into a request and a request converted into projects are followed on their own: attach nothing again after a conversion. '
      + 'A link with the technology, the application or the asset (`update_entity_relations`) does not attach to the deadline; attaching also makes that link when it is missing (a request and a task have none with a technology), and detaching or undoing leaves it. '
      + 'It links none of the servers of a technology or an operating system: `uncovered_servers` names those that nothing attached is linked to. When the person says which servers or applications the item deals with, link them to it: `update_entity_relations` (relations `assets` and `applications`) for a project or a request, the `assets` and `applications` of `create_task` for a new task; an existing task takes them on its page.',
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly report: EndOfSupportService,
    private readonly links: DeadlineActionLinksService,
  ) {}

  resolveWriteFamily(params: { input?: UpdateEndOfSupportActionsInput; preview?: AiMutationPreview }): string {
    return params.preview?.target_entity_type ?? FAMILIES[params.input?.subject_type as DeadlineType] ?? 'technologies';
  }

  resolveBusinessResource(params: { input?: UpdateEndOfSupportActionsInput; preview?: AiMutationPreview }): string {
    return resourceOf(this.resolveWriteFamily(params));
  }

  async prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: UpdateEndOfSupportActionsInput,
  ): Promise<AiPreparedMutationPreview> {
    this.assertInput(input);
    const reach = await this.assertReads(context, this.namedType(input));
    const row = this.pickDeadline(await this.deadlines(context, reach), input);
    const item = await this.item(context, reach, input, row.key);
    const attached = await this.isAttached(context, row.key, item);
    const subject = [row.item_reference, `${row.item_name} ${row.version ?? ''}`.trim()].filter(Boolean).join(' - ');
    // Shown on the deadline because the request or the task it came out of is attached.
    const source = attached ? null : row.actions?.find((action) => action.type === item.type && action.id === item.id)?.source ?? null;
    if (source) {
      const from = source.reference ?? `a ${source.type} you may not read`;
      throw new BadRequestException(`Nothing to change: ${item.label} deals with this deadline of ${subject} because it came out of ${from}, which is attached to it.${
        input.action === 'detach' && source.reference ? ` Detach ${source.reference} instead.` : ''}`);
    }
    if (attached === (input.action === 'attach')) {
      throw new BadRequestException(`Nothing to change: ${item.label} is ${attached ? 'already' : 'not'} attached to this deadline of ${subject}.`);
    }
    if (input.action === 'attach' && (!item.open || item.converted)) throw await this.closed(context, reach, item);
    return {
      targetEntityType: FAMILIES[row.type],
      targetEntityId: row.item_id,
      mutationInput: { action: input.action, key: row.key, item_type: item.type, item_id: item.id },
      currentValues: {
        target_ref: row.item_reference,
        target_title: subject,
        item: item.label,
        end: item.end,
        late: actionStateOf(row, [item]) === 'late',
        version: row.version,
        date: row.date,
        milestone: row.milestone,
      },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const current = preview.current_values ?? {};
    const attach = preview.mutation_input?.action !== 'detach';
    const type = this.typeOf(preview.mutation_input?.item_type) ?? 'project';
    const family = this.resolveWriteFamily({ preview });
    const target = previewTarget(preview, family);
    const subject = target.title ?? target.ref ?? '';
    const item = textOrNull(current.item) ?? '';
    let summary: string;
    if (language !== 'en') {
      summary = previewSummaryText(
        language,
        preview.status,
        writeActionText.updateEndOfSupportActions(language, { attach, type, item: quoted(language, item), subject: quoted(language, subject) }),
        { errorMessage: preview.error_message },
      );
    } else {
      const side = attach ? 'to' : 'from';
      const change = `${attach ? 'Attach' : 'Detach'} ${item} ${side} the end of support deadline of ${subject}`;
      switch (preview.status) {
        case 'executed': summary = `${item} ${attach ? 'attached' : 'detached'} ${side} the end of support deadline of ${subject}.`; break;
        case 'rejected': summary = `Rejected: ${change}.`; break;
        case 'expired': summary = `Expired before approval: ${change}.`; break;
        case 'failed': summary = preview.error_message || `Failed: ${change}.`; break;
        default: summary = `${change}.`;
      }
    }
    return {
      target,
      changes: {
        end_of_support_actions: {
          label: { en: 'Handling of an end of support', fr: "Traitement d'une fin de support", de: 'Bearbeitung eines Supportendes', es: 'Gestión de un fin de soporte' }[language],
          from: null,
          to: endOfSupportActionCardText(language, {
            attach,
            type,
            item,
            end: textOrNull(current.end),
            late: current.late === true,
            // A request and a task name no technology.
            linked: type === 'project' || family !== 'technologies',
            date: textOrNull(current.date),
            milestone: textOrNull(current.milestone),
          }),
          format: 'markdown',
        },
      },
      summary,
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const change = this.storedChange(preview);
    const reach = await this.assertReads(context, change.type);
    // An undo puts back what it changed, whatever became of the date; a new change is the one the card showed.
    if (!preview.mutation_input?.reverse_of) {
      const row = (await this.deadlines(context, reach)).find((entry) => entry.key === change.key);
      const shown = preview.current_values ?? {};
      if (!row || row.date !== shown.date || (row.version ?? null) !== (shown.version ?? null)) throw this.changedSince();
    }
    if (await this.isAttached(context, change.key, change) === (change.action === 'attach')) throw this.changedSince();
    // Read again: closed since, or a task whose incident became confidential.
    const item = await this.itemById(context, reach, change);
    if (change.action === 'attach' && !item.open) throw await this.closed(context, reach, item);
    const resource = this.resolveBusinessResource({ preview });
    // The write right on the subject was checked again just before (`assertWriteRights`), on this resource only.
    const { changed } = await this.links.set(change.key, { type: change.type, id: change.id }, change.action === 'attach', {
      manager: context.manager,
      tenantId: context.tenantId,
      userId: context.userId ?? null,
      reach,
      writes: { infrastructure: resource === 'infrastructure', applications: resource === 'applications' },
      audit: buildAiMutationAudit(preview),
    });
    // The same change made at the same moment on the page: the service waited for it and wrote nothing.
    if (!changed) throw this.changedSince();
    preview.current_values = { ...(preview.current_values ?? {}), applied: true };
  }

  async prepareReversePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview> {
    if (preview.current_values?.applied !== true) throw new BadRequestException('This preview changed no end of support deadline.');
    const change = this.storedChange(preview);
    const reach = await this.assertReads(context, change.type);
    if (await this.isAttached(context, change.key, change) !== (change.action === 'attach')) throw this.changedSince();
    const action: Action = change.action === 'attach' ? 'detach' : 'attach';
    const item = await this.itemById(context, reach, change);
    if (action === 'attach' && !item.open) throw await this.closed(context, reach, item);
    const { applied: _applied, ...shown } = preview.current_values;
    return {
      targetEntityType: preview.target_entity_type,
      targetEntityId: preview.target_entity_id,
      mutationInput: { action, key: change.key, item_type: change.type, item_id: change.id, reverse_of: preview.id },
      currentValues: shown,
    };
  }

  /** The input again: a plan step comes without the Zod schema. */
  private assertInput(input: UpdateEndOfSupportActionsInput): void {
    assertKnownKeys((input ?? {}) as Record<string, unknown>, Object.keys(this.inputSummary), TOOL);
    const parsed = UpdateEndOfSupportActionsInputSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BadRequestException(`${issue.path.join('.') || TOOL}: ${issue.message}`);
    }
    if (input.version && input.subject_type !== 'technology' && input.subject_type !== 'operating_system') {
      throw new BadRequestException('version names the deadline of a technology or an operating system only.');
    }
    if (input.milestone && input.subject_type !== 'hardware') throw new BadRequestException('milestone names a deadline of hardware only.');
    const named = PREFIXES[input.item.trim().match(REFERENCE_RE)?.[1].toUpperCase() ?? ''];
    if (named && input.item_type && named !== input.item_type) throw new BadRequestException(`${input.item} is a ${named}, not a ${input.item_type}.`);
  }

  private typeOf(value: unknown): ActionType | null {
    return ACTION_TYPES.find((type) => type === value) ?? null;
  }

  /** The family the input names, by the reference or by `item_type`; null when only a name or a UUID is given. */
  private namedType(input: UpdateEndOfSupportActionsInput): ActionType | null {
    return PREFIXES[input.item.trim().match(REFERENCE_RE)?.[1].toUpperCase() ?? ''] ?? input.item_type ?? null;
  }

  /** What the page asks besides the write right of the subject: the report, and the read of the item's whole family. */
  private async assertReads(context: AiExecutionContextWithManager, type: ActionType | null): Promise<ActionReach> {
    await this.policy.assertBusinessPermission(context, 'infrastructure', 'reader', context.manager);
    const reach = await resolveAiActionReach(context, this.policy);
    if (type && !reach.reads[type]) {
      throw moduleRightRequired(ACTION_MODULES[type], 'reader', `Attaching a ${type} needs the right to read every ${type}.`);
    }
    if (!readsSomeAction(reach)) {
      throw moduleRightRequired(ACTION_MODULES.project, 'reader', 'Attaching a project, a request or a task needs the right to read every one of them.');
    }
    return reach;
  }

  /** Every deadline the caller reads in the report, at its widest horizon. */
  private async deadlines(context: AiExecutionContextWithManager, reach: ActionReach): Promise<DeadlineRow[]> {
    const opts = { manager: context.manager, tenantId: context.tenantId, userId: context.userId };
    const horizon = String(Math.max(...HORIZONS));
    const { items } = await listAiSupportDeadlines(
      this.report, opts, await resolveAiApplicationsReach(context, this.policy), reach,
      { filters: { horizon_months: { filterType: 'set', values: [horizon] } } }, true,
    );
    return items;
  }

  /** The one deadline the input names; a missing or an ambiguous one is refused with what to say. */
  private pickDeadline(rows: DeadlineRow[], input: UpdateEndOfSupportActionsInput): DeadlineRow {
    const typed = rows.filter((row) => row.type === input.subject_type);
    const byReference = typed.filter((row) => row.item_reference && key(row.item_reference) === key(input.subject));
    const own = byReference.length ? byReference : typed.filter((row) => key(row.item_name) === key(input.subject));
    if (own.length === 0) {
      throw new NotFoundException(`The End of support report has no ${input.subject_type} deadline for "${input.subject}" within ${Math.max(...HORIZONS)} months. Read them with query_entities on support_deadlines.`);
    }
    if (new Set(own.map((row) => row.item_id)).size > 1) {
      throw new BadRequestException(`Several records are named "${input.subject}": use the reference (${own.map((row) => row.item_reference).filter(Boolean).join(', ')}).`);
    }
    const found = own.filter((row) => (!input.version || key(row.version) === key(input.version))
      && (!input.milestone || row.milestone === input.milestone));
    if (found.length === 1) return found[0];
    const choices = own.map((row) => `${row.milestone ?? row.version ?? ''} (${row.date})`).join(', ');
    const field = input.subject_type === 'hardware' ? 'milestone' : 'version';
    if (found.length === 0) throw new NotFoundException(`"${input.subject}" has no such deadline in the End of support report. Its deadlines, by ${field}: ${choices}.`);
    throw new BadRequestException(`"${input.subject}" has several deadlines: name one with ${field}. ${choices}.`);
  }

  /** The records of one family by UUID, number or exact name. A task the caller may not read is not there. */
  private async records(
    context: AiExecutionContextWithManager,
    reach: ActionReach,
    type: ActionType,
    by: { id?: string | null; number?: number | null; name?: string | null },
  ): Promise<Item[]> {
    const { table, name } = ACTION_RECORDS[type];
    const params: unknown[] = [context.tenantId, by.id ?? null, by.number ?? null, by.name ?? null];
    const visible = type === 'task' ? taskIncidentVisibilitySql('r', reach.viewer, params) : '';
    const converted = {
      project: 'FALSE',
      request: `r.status = 'converted'`,
      task: 'EXISTS (SELECT 1 FROM portfolio_requests q WHERE q.tenant_id = $1 AND q.origin_task_id = r.id AND q.status <> \'rejected\')',
    }[type];
    const rows: Array<Omit<Item, 'label'> & { name: string }> = await context.manager.query(
      `SELECT ${actionColumns(type)}, ${converted} AS converted
         FROM ${table} r
        WHERE r.tenant_id = $1 AND (r.id = $2::uuid OR r.item_number = $3::int OR lower(btrim(${name})) = lower($4::text))${visible}
        ORDER BY r.item_number LIMIT 6`,
      params,
    );
    return rows.map((row) => ({
      type, id: row.id, reference: row.reference, label: `${row.reference} - ${row.name}`, end: row.end, open: row.open, converted: row.converted,
    }));
  }

  /**
   * The item the input names, among the families the caller reads whole. What a conversion makes keeps
   * the name of its origin: of several with one name, the one that can be attached, or the one that is.
   */
  private async item(context: AiExecutionContextWithManager, reach: ActionReach, input: UpdateEndOfSupportActionsInput, deadlineKey: string): Promise<Item> {
    const raw = input.item.trim();
    const number = raw.match(REFERENCE_RE)?.[2];
    const named = this.namedType(input);
    const types = named ? [named] : ACTION_TYPES.filter((type) => reach.reads[type]);
    const found: Item[] = [];
    for (const type of types) {
      found.push(...await this.records(context, reach, type, { id: isUuid(raw) ? raw : null, number: number ? parseItemNumber(number) : null, name: raw }));
    }
    if (found.length === 0) {
      const unread = named ? [] : ACTION_TYPES.filter((type) => !reach.reads[type]);
      throw new NotFoundException(`${capital(types.join(' or '))} "${raw}" not found.${unread.length ? ` You do not read every ${unread.join(' nor every ')}: they were not searched.` : ''}`);
    }
    if (found.length === 1) return found[0];
    const fits: Item[] = [];
    for (const item of found) {
      if (input.action === 'attach' ? item.open && !item.converted : await this.isAttached(context, deadlineKey, item)) fits.push(item);
    }
    if (fits.length === 1) return fits[0];
    throw new BadRequestException(`Several items matched "${raw}": use the reference (${found.map((item) => item.reference).join(', ')})${
      new Set(found.map((item) => item.type)).size > 1 ? ', or say which with item_type' : ''}.`);
  }

  /** The item of a stored change; not found when it is gone, or when the caller may no longer read it. */
  private async itemById(context: AiExecutionContextWithManager, reach: ActionReach, { type, id }: { type: ActionType; id: string }): Promise<Item> {
    const [item] = await this.records(context, reach, type, { id });
    if (!item) throw new NotFoundException(`This ${type} was not found.`);
    return item;
  }

  /** Whether the item itself is attached, closed or converted included: the report shows what is open only. */
  private async isAttached(context: AiExecutionContextWithManager, deadlineKey: string, item: { type: ActionType; id: string }): Promise<boolean> {
    const target = deadlineTargetOf(deadlineKey);
    if (!target) throw new BadRequestException('Unknown deadline.');
    const rows: unknown[] = await context.manager.query(
      `SELECT 1 FROM end_of_support_actions
        WHERE tenant_id = $1 AND ${ACTION_RECORDS[item.type].column} = $2 AND ${DEADLINE_COLUMNS[target.kind]} = $3 AND asset_milestone IS NOT DISTINCT FROM $4`,
      [context.tenantId, item.id, target.id, target.kind === 'asset' ? target.milestone : null],
    );
    return rows.length > 0;
  }

  /** Why the item cannot be attached: closed, or converted, with what it became when the caller may read it. */
  private async closed(context: AiExecutionContextWithManager, reach: ActionReach, item: Item): Promise<BadRequestException> {
    if (!item.converted) {
      return new BadRequestException(`${item.label} is ${item.type === 'request' ? 'rejected' : 'done or cancelled'}: it cannot be attached to a deadline.`);
    }
    const became = await this.became(context, reach, item);
    const last = became[became.length - 1];
    return new BadRequestException(`${item.label} was converted into ${became.map((step) => step.text).join(', itself converted into ')}: it cannot be attached to a deadline.${
      last.readable ? ` Attach ${last.text} instead.` : ''}`);
  }

  /** What a converted task or request became, one step after the other. */
  private async became(context: AiExecutionContextWithManager, reach: ActionReach, item: Item): Promise<Array<{ text: string; readable: boolean }>> {
    const next: ActionType = item.type === 'task' ? 'request' : 'project';
    const rows: Array<{ id: string }> = await context.manager.query(
      item.type === 'task'
        ? `SELECT id FROM portfolio_requests WHERE tenant_id = $1 AND origin_task_id = $2 AND status <> 'rejected' ORDER BY item_number`
        : `SELECT l.project_id AS id FROM portfolio_request_projects l JOIN portfolio_projects p ON p.tenant_id = $1 AND p.id = l.project_id
            WHERE l.tenant_id = $1 AND l.request_id = $2 ORDER BY p.item_number`,
      [context.tenantId, item.id],
    );
    if (rows.length === 0 || !reach.reads[next]) return [{ text: rows.length === 0 ? `a ${next} that no longer exists` : `a ${next} you may not read`, readable: false }];
    const items: Item[] = [];
    for (const { id } of rows) items.push(...await this.records(context, reach, next, { id }));
    const step = { text: items.map((one) => one.reference).join(' and '), readable: true };
    return items.length === 1 && items[0].converted ? [step, ...await this.became(context, reach, items[0])] : [step];
  }

  private storedChange(preview: AiMutationPreview): { action: Action; key: string; type: ActionType; id: string } {
    const raw = preview.mutation_input ?? {};
    const deadlineKey = textOrNull(raw.key);
    const id = textOrNull(raw.item_id);
    const type = this.typeOf(raw.item_type);
    if (!deadlineKey || !id || !type || (raw.action !== 'attach' && raw.action !== 'detach')) {
      throw new BadRequestException('Preview is missing its deadline or its item.');
    }
    return { action: raw.action, key: deadlineKey, type, id };
  }

  private changedSince(): ConflictException {
    return new ConflictException('This deadline or what is attached to it changed after the preview was created. Ask for a new one.');
  }
}
