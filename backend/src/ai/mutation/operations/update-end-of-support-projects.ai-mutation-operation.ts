import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { validate as isUuid } from 'uuid';
import { z } from 'zod';
import { moduleRightRequired } from '../../../auth/module-right-required';
import { parseItemNumber } from '../../../common/parse-item-number';
import { textOrNull } from '../../../common/text-or-null';
import { DeadlineProjectLinksService } from '../../../technologies/reports/deadline-project-links.service';
import { deadlineTargetOf, projectStateOf } from '../../../technologies/reports/deadline-projects';
import { DEADLINE_TYPES, EndOfSupportService, HORIZONS, type DeadlineRow, type DeadlineType } from '../../../technologies/reports/end-of-support.service';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  AiWriteLanguage,
  endOfSupportProjectCardText,
  previewSummaryText,
  quoted,
  writeActionText,
} from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { listAiSupportDeadlines } from '../../query/ai-support.query';
import { readsEveryAiProject, resolveAiApplicationsReach } from '../../query/ai-technologies.query';
import { assertKnownKeys } from '../ai-known-keys';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';
import { previewTarget } from '../ai-preview-target';

const TOOL = 'update_end_of_support_projects';
const ACTIONS = ['attach', 'detach'] as const;
const MILESTONES = ['end_of_life', 'support_contract'] as const;

export const UpdateEndOfSupportProjectsInputSchema = z.object({
  action: z.enum(ACTIONS)
    .describe('attach the project to the deadline, or detach it.'),
  project: z.string().trim().min(1)
    .describe('The project: a PRJ-n reference, its UUID or its exact name.'),
  subject_type: z.enum(DEADLINE_TYPES)
    .describe('Type of the deadline\'s subject, as `subject_type` of support_deadlines.'),
  subject: z.string().trim().min(1)
    .describe('The subject of the deadline: its reference (TEC-n, APP-n, AST-n) or its exact name.'),
  version: z.string().trim().min(1).max(100).optional()
    .describe('For a technology or an operating system: the version label. Needed when several versions have a deadline.'),
  milestone: z.enum(MILESTONES).optional()
    .describe('For hardware: end_of_life or support_contract. Needed when the asset has both deadlines.'),
}).strict();

type UpdateEndOfSupportProjectsInput = z.infer<typeof UpdateEndOfSupportProjectsInputSchema>;
type Action = (typeof ACTIONS)[number];
type Project = { id: string; label: string; planned_end: string | null; open: boolean };

/** The family of the record a deadline belongs to: its write right is the one the change asks for. */
const FAMILIES: Record<DeadlineType, 'technologies' | 'applications' | 'assets'> = {
  technology: 'technologies',
  operating_system: 'technologies',
  application: 'applications',
  hardware: 'assets',
};

/** The column of `end_of_support_projects` that names each kind of deadline. */
const COLUMNS = { version: 'technology_version_id', application: 'application_id', asset: 'asset_id' } as const;

const key = (value: unknown) => String(value ?? '').trim().toLowerCase();
const resourceOf = (family: unknown) => (family === 'applications' ? 'applications' : 'infrastructure');

/**
 * Attaches one project to a deadline of the End of support report, or detaches it, as the report's
 * page does: the deadline is a row the caller reads in the report, the write goes through
 * `DeadlineProjectLinksService`. It takes the page's rights: the report (infrastructure reader), the
 * write of the subject, the read of every project.
 *
 * The approval is refused when the project was attached or detached in between, or when the deadline
 * is no longer the one the card showed. The undo is the opposite change; the link of the project
 * with the subject, made on the way by an attachment, stays, as when the page detaches it.
 */
@Injectable()
export class UpdateEndOfSupportProjectsAiMutationOperation implements AiMutationOperation<UpdateEndOfSupportProjectsInput> {
  readonly toolName = TOOL;
  readonly description = 'Create a preview to attach a project to a deadline of the End of support report (a technology or operating system version, an application, one of the two dates of a piece of hardware), or to detach it. Requires explicit user approval before execution.';
  readonly inputSchema = UpdateEndOfSupportProjectsInputSchema;
  readonly inputSummary = {
    action: '`attach` or `detach`.',
    project: 'The project: PRJ-n, the UUID, or its exact name.',
    subject_type: '`technology`, `operating_system`, `application` or `hardware`, as in support_deadlines.',
    subject: 'The subject of the deadline: TEC-n, APP-n, AST-n, or its exact name.',
    version: 'Version label, for a technology or an operating system.',
    milestone: '`end_of_life` or `support_contract`, for hardware.',
  };
  readonly businessResource = 'infrastructure';
  readonly businessResources = ['infrastructure', 'applications'] as const;
  readonly writePreview = {
    entity_type: 'support_deadlines',
    fields: ['projects'],
    reversible: true,
    prompt_hint: 'Use `update_end_of_support_projects` to say that a project deals with a deadline of the End of support report ("attach PRJ-12 to the end of support of PostgreSQL 14"), or to detach it: one project and one deadline per call. '
      + 'Read the deadline first (query_entities on support_deadlines): its `subject_type`, `subject`, `version` and `milestone` name it. A deadline takes several projects. '
      + 'A link between a project and the technology, the application or the asset (`update_entity_relations`) does not attach it to the deadline; attaching also makes that link when it is missing, and detaching or undoing leaves it.',
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly report: EndOfSupportService,
    private readonly links: DeadlineProjectLinksService,
  ) {}

  resolveWriteFamily(params: { input?: UpdateEndOfSupportProjectsInput; preview?: AiMutationPreview }): string {
    return params.preview?.target_entity_type ?? FAMILIES[params.input?.subject_type as DeadlineType] ?? 'technologies';
  }

  resolveBusinessResource(params: { input?: UpdateEndOfSupportProjectsInput; preview?: AiMutationPreview }): string {
    return resourceOf(this.resolveWriteFamily(params));
  }

  async prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: UpdateEndOfSupportProjectsInput,
  ): Promise<AiPreparedMutationPreview> {
    this.assertInput(input);
    await this.assertReads(context);
    const row = this.pickDeadline(await this.deadlines(context), input);
    const project = await this.project(context, input.project);
    const attached = await this.isAttached(context, row.key, project.id);
    const subject = [row.item_reference, `${row.item_name} ${row.version ?? ''}`.trim()].filter(Boolean).join(' - ');
    if (attached === (input.action === 'attach')) {
      throw new BadRequestException(`Nothing to change: ${project.label} is ${attached ? 'already' : 'not'} attached to this deadline of ${subject}.`);
    }
    if (input.action === 'attach') this.assertOpen(project);
    return {
      targetEntityType: FAMILIES[row.type],
      targetEntityId: row.item_id,
      mutationInput: { action: input.action, key: row.key, project_id: project.id },
      currentValues: {
        target_ref: row.item_reference,
        target_title: subject,
        project: project.label,
        planned_end: project.planned_end,
        late: projectStateOf(row, [project]) === 'late',
        version: row.version,
        date: row.date,
        milestone: row.milestone,
      },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const current = preview.current_values ?? {};
    const attach = preview.mutation_input?.action !== 'detach';
    const target = previewTarget(preview, this.resolveWriteFamily({ preview }));
    const subject = target.title ?? target.ref ?? '';
    const project = textOrNull(current.project) ?? '';
    let summary: string;
    if (language !== 'en') {
      summary = previewSummaryText(
        language,
        preview.status,
        writeActionText.updateEndOfSupportProjects(language, { attach, project: quoted(language, project), subject: quoted(language, subject) }),
        { errorMessage: preview.error_message },
      );
    } else {
      const side = attach ? 'to' : 'from';
      const change = `${attach ? 'Attach' : 'Detach'} ${project} ${side} the end of support deadline of ${subject}`;
      switch (preview.status) {
        case 'executed': summary = `${project} ${attach ? 'attached' : 'detached'} ${side} the end of support deadline of ${subject}.`; break;
        case 'rejected': summary = `Rejected: ${change}.`; break;
        case 'expired': summary = `Expired before approval: ${change}.`; break;
        case 'failed': summary = preview.error_message || `Failed: ${change}.`; break;
        default: summary = `${change}.`;
      }
    }
    return {
      target,
      changes: {
        end_of_support_projects: {
          label: { en: 'End of support project', fr: 'Projet de la fin de support', de: 'Projekt zum Supportende', es: 'Proyecto del fin de soporte' }[language],
          from: null,
          to: endOfSupportProjectCardText(language, {
            attach,
            project,
            plannedEnd: textOrNull(current.planned_end),
            late: current.late === true,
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
    await this.assertReads(context);
    // An undo puts back what it changed, whatever became of the date; a new change is the one the card showed.
    if (!preview.mutation_input?.reverse_of) {
      const row = (await this.deadlines(context)).find((entry) => entry.key === change.key);
      const shown = preview.current_values ?? {};
      if (!row || row.date !== shown.date || (row.version ?? null) !== (shown.version ?? null)) throw this.changedSince();
    }
    if (await this.isAttached(context, change.key, change.project_id) === (change.action === 'attach')) throw this.changedSince();
    const resource = this.resolveBusinessResource({ preview });
    // The write right on the subject was checked again just before (`assertWriteRights`), on this resource only.
    const { changed } = await this.links.set(change.key, change.project_id, change.action === 'attach', {
      manager: context.manager,
      tenantId: context.tenantId,
      userId: context.userId ?? null,
      readsProjects: true,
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
    await this.assertReads(context);
    if (await this.isAttached(context, change.key, change.project_id) !== (change.action === 'attach')) throw this.changedSince();
    const action: Action = change.action === 'attach' ? 'detach' : 'attach';
    if (action === 'attach') this.assertOpen(await this.project(context, change.project_id));
    const { applied: _applied, ...shown } = preview.current_values;
    return {
      targetEntityType: preview.target_entity_type,
      targetEntityId: preview.target_entity_id,
      mutationInput: { ...change, action, reverse_of: preview.id },
      currentValues: shown,
    };
  }

  /** The input again: a plan step comes without the Zod schema. */
  private assertInput(input: UpdateEndOfSupportProjectsInput): void {
    assertKnownKeys((input ?? {}) as Record<string, unknown>, Object.keys(this.inputSummary), TOOL);
    const parsed = UpdateEndOfSupportProjectsInputSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BadRequestException(`${issue.path.join('.') || TOOL}: ${issue.message}`);
    }
    if (input.version && input.subject_type !== 'technology' && input.subject_type !== 'operating_system') {
      throw new BadRequestException('version names the deadline of a technology or an operating system only.');
    }
    if (input.milestone && input.subject_type !== 'hardware') throw new BadRequestException('milestone names a deadline of hardware only.');
  }

  /** What the page asks besides the write right of the subject: the report, and the read of every project. */
  private async assertReads(context: AiExecutionContextWithManager): Promise<void> {
    await this.policy.assertBusinessPermission(context, 'infrastructure', 'reader', context.manager);
    if (!(await readsEveryAiProject(context, this.policy))) {
      throw moduleRightRequired('portfolio_projects', 'reader', 'Attaching a project needs the right to read every project.');
    }
  }

  /** Every deadline the caller reads in the report, at its widest horizon. */
  private async deadlines(context: AiExecutionContextWithManager): Promise<DeadlineRow[]> {
    const opts = { manager: context.manager, tenantId: context.tenantId, userId: context.userId };
    const horizon = String(Math.max(...HORIZONS));
    const { items } = await listAiSupportDeadlines(
      this.report, opts, await resolveAiApplicationsReach(context, this.policy), true,
      { filters: { horizon_months: { filterType: 'set', values: [horizon] } } }, true,
    );
    return items;
  }

  /** The one deadline the input names; a missing or an ambiguous one is refused with what to say. */
  private pickDeadline(rows: DeadlineRow[], input: UpdateEndOfSupportProjectsInput): DeadlineRow {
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

  /** The project by PRJ-n, UUID or exact name. The caller reads every project (`assertReads`). */
  private async project(context: AiExecutionContextWithManager, reference: string): Promise<Project> {
    const raw = reference.trim();
    const number = raw.match(/^PRJ-(\d+)$/i)?.[1];
    const rows: Array<{ id: string; item_number: number; name: string; planned_end: string | null; open: boolean }> = await context.manager.query(
      `SELECT id, item_number, name, to_char(planned_end, 'YYYY-MM-DD') AS planned_end, status NOT IN ('done', 'cancelled') AS open
         FROM portfolio_projects
        WHERE tenant_id = $1 AND (id = $2::uuid OR item_number = $3::int OR lower(btrim(name)) = lower($4))
        ORDER BY item_number LIMIT 6`,
      [context.tenantId, isUuid(raw) ? raw : null, number ? parseItemNumber(number) : null, raw],
    );
    if (rows.length === 0) throw new NotFoundException(`Project "${raw}" not found.`);
    if (rows.length > 1) {
      throw new BadRequestException(`Several projects matched "${raw}": use the reference (${rows.map((row) => `PRJ-${row.item_number}`).join(', ')}).`);
    }
    return { id: rows[0].id, label: `PRJ-${rows[0].item_number} - ${rows[0].name}`, planned_end: rows[0].planned_end, open: rows[0].open };
  }

  /** Whether the project is attached, closed projects included: the report lists the open ones only. */
  private async isAttached(context: AiExecutionContextWithManager, deadlineKey: string, projectId: string): Promise<boolean> {
    const target = deadlineTargetOf(deadlineKey);
    if (!target) throw new BadRequestException('Unknown deadline.');
    const rows: unknown[] = await context.manager.query(
      `SELECT 1 FROM end_of_support_projects
        WHERE tenant_id = $1 AND project_id = $2 AND ${COLUMNS[target.kind]} = $3 AND asset_milestone IS NOT DISTINCT FROM $4`,
      [context.tenantId, projectId, target.id, target.kind === 'asset' ? target.milestone : null],
    );
    return rows.length > 0;
  }

  private assertOpen(project: Project): void {
    if (!project.open) throw new BadRequestException(`${project.label} is done or cancelled: it cannot be attached to a deadline.`);
  }

  private storedChange(preview: AiMutationPreview): { action: Action; key: string; project_id: string } {
    const raw = preview.mutation_input ?? {};
    const deadlineKey = textOrNull(raw.key);
    const projectId = textOrNull(raw.project_id);
    if (!deadlineKey || !projectId || (raw.action !== 'attach' && raw.action !== 'detach')) {
      throw new BadRequestException('Preview is missing its deadline or its project.');
    }
    return { action: raw.action, key: deadlineKey, project_id: projectId };
  }

  private changedSince(): ConflictException {
    return new ConflictException('This deadline or its projects changed after the preview was created. Ask for a new one.');
  }
}
