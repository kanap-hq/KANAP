import { assertDateOrder, TASK_DATES } from '../../../common/date-order';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { validate as isUuid } from 'uuid';
import { parseItemNumber } from '../../../common/parse-item-number';
import { textOrNull } from '../../../common/text-or-null';
import { taskIncidentVisibilitySql } from '../../../incidents/incident-visibility';
import { Task, TASK_STATUSES, TaskStatus } from '../../../tasks/task.entity';
import { RelatedType, TasksUnifiedService } from '../../../tasks/tasks-unified.service';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import { assertRecordInWriteScope, assertTaskTargetRight } from '../ai-write-levels';
import { AiExecutionContextWithManager } from '../../ai.types';
import {
  AiMutationOperation,
  AiMutationPreviewPresentation,
  AiPreparedMutationPreview,
} from '../ai-mutation-operation.types';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { AiTaskMutationSupportService, toDisplayStatus } from '../ai-task-mutation-support.service';
import { resolveAiIncidentViewer } from '../../query/ai-query-scope.util';
import { BUDGET_LINE_PREFIX, BUDGET_NATURES, naturesAnd } from '../../../spend/budget-nature';
import { linkedModuleNotReadable, linkedParticipationScope, loadLinkedReads } from '../../../common/relations/linked-reads';
import { idsInScope } from '../../../portfolio/portfolio-linked-reads';
import { AiWriteLanguage, previewSummaryText, writeActionText } from '../../ai-write-texts';
import { TASK_RECORD_OUTSIDE_ACCESS as OUTSIDE_ACCESS, TASK_STANDALONE, taskCardRecordText } from '../../ai-code-names';
import { givenMembership, memberLabel, memberNotFound, pickMemberByParent, settleRecordMembership, STREAM_PAIR } from '../../../common/record-membership';
import { shownTaskClassification } from '../../../tasks/task-shown-classification';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PRIORITIES = ['blocker', 'high', 'normal', 'low', 'optional'] as const;
/** The task's object, written by both columns together (`TasksUnifiedService.updateById`). */
const RELATION_FIELDS: readonly string[] = ['related_object_type', 'related_object_id'];
/** What the move of a task changes with its object (`TasksUnifiedService.updateById`), so what its undo gives back. */
const PLACE_FIELDS = ['phase_id', 'source_id', 'category_id', 'stream_id', 'company_id'] as const;
/** The module that reads each kind of object. */
const RELATION_MODULES = { project: 'projects', spend_item: 'budget', contract: 'contracts', incident: 'incidents' } as const;
const RELATION_TYPES = ['standalone', 'project', 'budget_line', 'contract', 'incident'] as const;

type UpdateTaskFieldsInput = {
  ref: string;
  fields: Record<string, unknown>;
};

type FieldConfig = {
  label: string;
  kind:
    | 'assignee'
    | 'date'
    | 'json_text_array'
    | 'priority'
    | 'relation'
    | 'status'
    | 'task_type'
    | 'phase'
    | 'entity_array'
    | 'portfolio_ref'
    | 'text';
  nullable?: boolean;
  targetField?: string;
  relationTarget?: 'companies' | 'portfolio_categories' | 'portfolio_sources' | 'portfolio_streams';
  entityTarget?: 'applications' | 'assets';
};

type TaskSnapshot = Record<string, unknown> & {
  id: string;
  item_number: number;
  title: string;
  related_object_type: RelatedType;
  related_object_id: string | null;
};

const FIELD_CONFIG: Record<string, FieldConfig> = {
  title: { label: 'Title', kind: 'text' },
  description: { label: 'Description', kind: 'text', nullable: true },
  status: { label: 'Status', kind: 'status' },
  assignee: { label: 'Assignee', kind: 'assignee', nullable: true, targetField: 'assignee_user_id' },
  assignee_email: { label: 'Assignee', kind: 'assignee', nullable: true, targetField: 'assignee_user_id' },
  priority: { label: 'Priority', kind: 'priority', targetField: 'priority_level' },
  priority_level: { label: 'Priority', kind: 'priority' },
  start_date: { label: 'Start Date', kind: 'date', nullable: true },
  due_date: { label: 'Due Date', kind: 'date', nullable: true },
  task_type: { label: 'Task Type', kind: 'task_type', nullable: true, targetField: 'task_type_id' },
  type: { label: 'Task Type', kind: 'task_type', nullable: true, targetField: 'task_type_id' },
  phase: { label: 'Phase', kind: 'phase', nullable: true, targetField: 'phase_id' },
  // The stored names, as an undo gives them back.
  assignee_user_id: { label: 'Assignee', kind: 'assignee', nullable: true },
  task_type_id: { label: 'Task Type', kind: 'task_type', nullable: true },
  phase_id: { label: 'Phase', kind: 'phase', nullable: true },
  labels: { label: 'Labels', kind: 'json_text_array' },
  applications: { label: 'Linked Applications', kind: 'entity_array', targetField: 'application_ids', entityTarget: 'applications' },
  application_ids: { label: 'Linked Applications', kind: 'entity_array', entityTarget: 'applications' },
  assets: { label: 'Linked Assets', kind: 'entity_array', targetField: 'asset_ids', entityTarget: 'assets' },
  asset_ids: { label: 'Linked Assets', kind: 'entity_array', entityTarget: 'assets' },
  relation_type: { label: 'Relation', kind: 'relation' },
  relation_ref: { label: 'Relation', kind: 'relation' },
  company: { label: 'Company', kind: 'portfolio_ref', nullable: true, targetField: 'company_id', relationTarget: 'companies' },
  company_id: { label: 'Company', kind: 'portfolio_ref', nullable: true, relationTarget: 'companies' },
  source: { label: 'Source', kind: 'portfolio_ref', nullable: true, targetField: 'source_id', relationTarget: 'portfolio_sources' },
  source_id: { label: 'Source', kind: 'portfolio_ref', nullable: true, relationTarget: 'portfolio_sources' },
  category: { label: 'Category', kind: 'portfolio_ref', nullable: true, targetField: 'category_id', relationTarget: 'portfolio_categories' },
  category_id: { label: 'Category', kind: 'portfolio_ref', nullable: true, relationTarget: 'portfolio_categories' },
  stream: { label: 'Stream', kind: 'portfolio_ref', nullable: true, targetField: 'stream_id', relationTarget: 'portfolio_streams' },
  stream_id: { label: 'Stream', kind: 'portfolio_ref', nullable: true, relationTarget: 'portfolio_streams' },
};

const UpdateTaskFieldsInputSchema = z.object({
  ref: z.string().trim().min(1)
    .describe('Task UUID or canonical task reference such as T-42.'),
  fields: z.record(z.string(), z.unknown())
    .describe('Task fields to change. Supported: title, description, status, assignee, priority_level, start_date, due_date, task_type, phase, labels, applications, assets, relation_type/relation_ref, source, category, stream, company.'),
});

function normalizeKey(value: string): string {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function normalizeRelationType(value: unknown): typeof RELATION_TYPES[number] {
  const normalized = normalizeKey(String(value || 'standalone'));
  if (!RELATION_TYPES.includes(normalized as any)) {
    throw new BadRequestException(`relation_type must be one of ${RELATION_TYPES.join(', ')}.`);
  }
  return normalized as typeof RELATION_TYPES[number];
}

function normalizeDate(value: unknown, label: string, nullable: boolean | undefined): string | null {
  const text = textOrNull(value);
  if (!text) {
    if (nullable) return null;
    throw new BadRequestException(`${label} cannot be empty.`);
  }
  if (DATE_ONLY_RE.test(text)) return text;
  const dateOnly = text.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (dateOnly) return dateOnly[1];
  throw new BadRequestException(`${label} must be in YYYY-MM-DD format.`);
}

function normalizeComparable(value: unknown): unknown {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (Array.isArray(value) || typeof value === 'object') return JSON.stringify(value ?? null);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (DATE_ONLY_RE.test(trimmed)) return trimmed;
    const dateOnly = trimmed.match(/^(\d{4}-\d{2}-\d{2})T/);
    if (dateOnly) return dateOnly[1];
    return trimmed;
  }
  return value;
}

function sameValue(left: unknown, right: unknown): boolean {
  return normalizeComparable(left) === normalizeComparable(right);
}

function formatValue(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function taskRef(row: TaskSnapshot): string | null {
  return row.item_number ? `T-${row.item_number}` : null;
}

function relationMode(type: RelatedType): typeof RELATION_TYPES[number] {
  // A budget line of either nature is the one `budget_line` family on the AI surface.
  if (type === 'spend_item') return 'budget_line';
  return type ?? 'standalone';
}

@Injectable()
export class UpdateTaskFieldsAiMutationOperation implements AiMutationOperation<UpdateTaskFieldsInput> {
  readonly toolName = 'update_task_fields' as const;
  readonly description = 'Create a preview to update general task fields beyond the specialized status, assignee, and comment tools. Requires explicit user approval before execution.';
  readonly inputSchema = UpdateTaskFieldsInputSchema;
  readonly inputSummary = {
    ref: 'Task UUID or canonical reference such as T-42.',
    fields: 'Fields to change: title, description, status, assignee, priority_level, start_date, due_date, task_type, phase, labels, applications, assets, relation_type/relation_ref, source, category, stream, company.',
  };
  readonly businessResource = 'tasks';
  readonly writePreview = {
    entity_type: 'tasks',
    fields: ['title', 'description', 'status', 'assignee', 'priority_level', 'start_date', 'due_date', 'task_type', 'phase', 'labels', 'relation', 'source', 'category', 'stream', 'company'],
    reversible: true,
    prompt_hint: 'Use `update_task_fields` for richer task edits. Use the narrower task tools for simple status, assignee, or comment-only changes. Query the task first when relation, task type, phase, or assignee references are ambiguous. This only creates a preview and still requires explicit approval.',
  };

  constructor(
    private readonly support: AiTaskMutationSupportService,
    private readonly tasks: TasksUnifiedService,
    private readonly policy: AiPolicyService,
  ) {}

  /**
   * A task moved to a project: the right to contribute to projects and the project in the scope of
   * the screen route that moves a task to it (`PATCH /tasks/:id/move`, contributor, lot D11).
   */
  private async assertProjectTarget(context: AiExecutionContextWithManager, projectId: string | null | undefined): Promise<void> {
    await this.policy.assertBusinessPermission(context, 'portfolio_projects', 'contributor', context.manager);
    await assertRecordInWriteScope(context, 'projects', projectId, 'contributor');
  }

  async prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: UpdateTaskFieldsInput,
  ): Promise<AiPreparedMutationPreview> {
    const task = await this.resolveTask(context, input.ref);
    return this.preparePreviewForTask(context, task, input.fields, null);
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const mutation = preview.mutation_input ?? {};
    const current = preview.current_values ?? {};
    const fields = (mutation.fields && typeof mutation.fields === 'object' ? mutation.fields : {}) as Record<string, unknown>;
    const displayValues = (mutation.display_values && typeof mutation.display_values === 'object' ? mutation.display_values : {}) as Record<string, unknown>;
    const fieldLabels = (mutation.field_labels && typeof mutation.field_labels === 'object' ? mutation.field_labels : {}) as Record<string, unknown>;
    const previousDisplay = (current.display_values && typeof current.display_values === 'object' ? current.display_values : {}) as Record<string, unknown>;
    const ref = textOrNull(current.target_ref) || 'task';
    const title = textOrNull(current.target_title) || ref;

    const stored = (current.values && typeof current.values === 'object' ? current.values : {}) as Record<string, unknown>;
    const changes: Record<string, any> = {};
    for (const fieldName of Object.keys(fields)) {
      if (fieldName === 'related_object_type' || fieldName === 'related_object_id') continue;
      // A value written as it is, so that the move does not replace it, is no change.
      if (fieldName in stored && sameValue(stored[fieldName], fields[fieldName])) continue;
      changes[fieldName] = {
        label: String(fieldLabels[fieldName] || fieldName),
        from: fieldName === 'phase_id' && previousDisplay.phase_id === OUTSIDE_ACCESS ? taskCardRecordText(language, formatValue(previousDisplay[fieldName])) : formatValue(previousDisplay[fieldName]),
        to: formatValue(displayValues[fieldName] ?? fields[fieldName]),
        format: fieldName === 'description' ? 'markdown' : 'text',
      };
    }
    if (Object.prototype.hasOwnProperty.call(fields, 'related_object_type') || Object.prototype.hasOwnProperty.call(fields, 'related_object_id')) {
      changes.relation = {
        label: 'Relation',
        from: taskCardRecordText(language, formatValue(previousDisplay.relation)),
        to: taskCardRecordText(language, formatValue(displayValues.relation)),
        format: 'text',
      };
    }

    let summary = `Preview ${preview.id} ${preview.status}.`;
    if (preview.status === 'pending') {
      summary = `Update ${ref}: ${Object.values(changes).map((change: any) => change.label).join(', ')}.`;
    } else if (preview.status === 'executed') {
      summary = `Updated ${ref}.`;
    } else if (preview.status === 'rejected') {
      summary = `Task update preview for ${ref} was rejected.`;
    } else if (preview.status === 'expired') {
      summary = `Task update preview for ${ref} expired before approval.`;
    } else if (preview.status === 'failed') {
      summary = preview.error_message || `Task update preview for ${ref} failed.`;
    }

    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, writeActionText.updateRecord(language, ref), {
        errorMessage: preview.error_message,
      });
    }

    return {
      target: {
        entity_type: 'tasks',
        entity_id: preview.target_entity_id ?? null,
        ref,
        title,
      },
      changes,
      summary,
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    if (!preview.target_entity_id) throw new BadRequestException('Preview is missing the task.');
    const mutation = preview.mutation_input ?? {};
    const fields = (mutation.fields && typeof mutation.fields === 'object' ? mutation.fields : {}) as Record<string, unknown>;
    const expected = (preview.current_values?.values && typeof preview.current_values.values === 'object' ? preview.current_values.values : {}) as Record<string, unknown>;
    const live = await this.resolveTask(context, preview.target_entity_id);
    for (const [fieldName, expectedValue] of Object.entries(expected)) {
      if (!sameValue(live[fieldName], expectedValue)) {
        const label = String(((mutation.field_labels as any) || {})[fieldName] || fieldName);
        throw new ConflictException(`${label} changed after the preview was created.`);
      }
    }
    // A move to a record: checked again when the preview runs, as when it was asked.
    await assertTaskTargetRight(this.policy, context, fields.related_object_type as string | undefined, 'read');
    if (fields.related_object_type === 'project') {
      await this.assertProjectTarget(context, textOrNull(fields.related_object_id));
    }
    // A move to an incident keeps the incident's visibility and closure lock when it runs.
    if (fields.related_object_type === 'incident') {
      await this.support.resolveIncidentTarget(context, textOrNull(fields.related_object_id));
    }

    await this.tasks.updateById(
      preview.target_entity_id,
      fields as Partial<Task>,
      context.userId,
      {
        manager: context.manager,
        tenantId: context.tenantId,
        audit: buildAiMutationAudit(preview),
      },
    );
  }

  async prepareReversePreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiPreparedMutationPreview> {
    if (!preview.target_entity_id) throw new BadRequestException('Original preview is missing the task.');
    const live = await this.resolveTask(context, preview.target_entity_id);
    const reverseFields = preview.current_values?.reverse_fields && typeof preview.current_values.reverse_fields === 'object'
      ? preview.current_values.reverse_fields as Record<string, unknown>
      : preview.current_values?.values as Record<string, unknown>;
    return this.preparePreviewForTask(context, live, await this.stillStanding(context, reverseFields), preview.id);
  }

  /** The values the undo of a move gives back: none for a phase its project no longer has, or a deleted classification. */
  private async stillStanding(context: AiExecutionContextWithManager, reverseFields: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!('relation_type' in reverseFields) || !('phase_id' in reverseFields)) return reverseFields;
    const [standing] = await context.manager.query(
      `SELECT (SELECT id FROM portfolio_project_phases WHERE tenant_id = $1 AND id = $2 AND project_id = $3) AS phase_id,
              (SELECT id FROM portfolio_sources WHERE tenant_id = $1 AND id = $4) AS source_id,
              (SELECT id FROM portfolio_categories WHERE tenant_id = $1 AND id = $5) AS category_id,
              (SELECT id FROM portfolio_streams WHERE tenant_id = $1 AND id = $6) AS stream_id,
              (SELECT id FROM companies WHERE tenant_id = $1 AND id = $7) AS company_id`,
      [context.tenantId, reverseFields.phase_id, reverseFields.relation_ref, ...PLACE_FIELDS.slice(1).map((fieldName) => reverseFields[fieldName])],
    );
    return { ...reverseFields, ...standing };
  }

  private async preparePreviewForTask(
    context: AiExecutionContextWithManager,
    task: TaskSnapshot,
    rawFields: Record<string, unknown>,
    sourcePreviewId: string | null,
  ): Promise<AiPreparedMutationPreview> {
    const normalized = await this.normalizeFields(context, task, rawFields);
    const isChanged = (fieldName: string) => !sameValue(task[fieldName], normalized.fields[fieldName]);
    // The task's object is its type and its id: the write takes both together, whichever changes.
    const moved = RELATION_FIELDS.some((fieldName) => fieldName in normalized.fields && isChanged(fieldName));
    // A phase belongs to its project: the move clears it, and the card says so.
    if (moved && task.phase_id && !('phase_id' in normalized.fields)) {
      normalized.fields.phase_id = null;
      normalized.displayValues.phase_id = null;
      normalized.fieldLabels.phase_id = FIELD_CONFIG.phase_id.label;
    }
    // A move fills the classification the task has not: one given with it is written, changed or not.
    const placed: readonly string[] = moved ? [...RELATION_FIELDS, ...PLACE_FIELDS] : [];
    const changedFields = Object.keys(normalized.fields).filter((fieldName) => placed.includes(fieldName) || isChanged(fieldName));
    if (changedFields.length === 0) throw new BadRequestException('Task already has the requested values.');

    // The write's rule, told at preview: a date sent alone is compared with the other one stored.
    assertDateOrder(TASK_DATES, { ...task, ...normalized.fields }, task);

    const fields: Record<string, unknown> = {};
    const previousValues: Record<string, unknown> = {};
    const reverseFields: Record<string, unknown> = {};
    const displayValues: Record<string, string | null> = {};
    const previousDisplay: Record<string, string | null> = {};
    const fieldLabels: Record<string, string> = {};
    for (const fieldName of changedFields) {
      fields[fieldName] = normalized.fields[fieldName];
      previousValues[fieldName] = task[fieldName] ?? null;
      if (!RELATION_FIELDS.includes(fieldName)) {
        reverseFields[fieldName] = this.reverseFieldValue(fieldName, task);
      }
      displayValues[fieldName] = normalized.displayValues[fieldName];
      previousDisplay[fieldName] = this.displayForField(fieldName, task);
      fieldLabels[fieldName] = normalized.fieldLabels[fieldName];
    }
    const from = moved || previousDisplay.phase_id
      ? await this.describeRelation(context, task.related_object_type, task.related_object_id)
      : null;
    // The phase of a project the person does not see is not named either.
    if (previousDisplay.phase_id && from === OUTSIDE_ACCESS) previousDisplay.phase_id = OUTSIDE_ACCESS;
    if (moved) {
      previousDisplay.relation = from;
      displayValues.relation = await this.describeRelation(context, fields.related_object_type as RelatedType, fields.related_object_id as string | null);
      reverseFields.relation_type = relationMode(task.related_object_type);
      reverseFields.relation_ref = task.related_object_id;
      for (const fieldName of PLACE_FIELDS) reverseFields[fieldName] = task[fieldName] ?? null;
      fieldLabels.related_object_type = 'Relation';
      fieldLabels.related_object_id = 'Relation';
    }

    return {
      targetEntityType: 'tasks',
      targetEntityId: task.id,
      mutationInput: {
        fields,
        display_values: displayValues,
        field_labels: fieldLabels,
        source_preview_id: sourcePreviewId,
      },
      currentValues: {
        target_ref: taskRef(task),
        target_title: task.title,
        values: previousValues,
        reverse_fields: reverseFields,
        display_values: previousDisplay,
      },
    };
  }

  private async normalizeFields(
    context: AiExecutionContextWithManager,
    task: TaskSnapshot,
    rawFields: Record<string, unknown>,
  ): Promise<{ fields: Record<string, unknown>; displayValues: Record<string, string | null>; fieldLabels: Record<string, string> }> {
    if (!rawFields || typeof rawFields !== 'object' || Array.isArray(rawFields)) throw new BadRequestException('fields must be an object.');
    const fields: Record<string, unknown> = {};
    const displayValues: Record<string, string | null> = {};
    const fieldLabels: Record<string, string> = {};
    const relationPatch: { relation_type?: unknown; relation_ref?: unknown } = {};

    // The category before the stream, which is looked up in it (lot I7a of 26.12.1).
    const isStream = ([rawName]: [string, unknown]) => FIELD_CONFIG[normalizeKey(rawName)]?.relationTarget === 'portfolio_streams';
    const entries = Object.entries(rawFields);
    for (const [rawName, rawValue] of entries) {
      const inputName = normalizeKey(rawName);
      if (FIELD_CONFIG[inputName]?.kind === 'relation') (relationPatch as any)[inputName] = rawValue;
    }
    if (relationPatch.relation_type !== undefined || relationPatch.relation_ref !== undefined) {
      const currentMode = relationMode(task.related_object_type);
      const mode = relationPatch.relation_type === undefined
        ? currentMode
        : normalizeRelationType(relationPatch.relation_type);
      // No record named: the task's own, as long as the type stays.
      const relationRef = relationPatch.relation_ref === undefined && mode === currentMode
        ? task.related_object_id
        : textOrNull(relationPatch.relation_ref);
      await assertTaskTargetRight(this.policy, context, mode, 'read');
      const relation = await this.support.resolveCreateTarget(context, mode, relationRef);
      if (relation.mode === 'project') await this.assertProjectTarget(context, relation.id);
      fields.related_object_type = relation.type;
      fields.related_object_id = relation.id;
      displayValues.relation = relation.label;
      fieldLabels.related_object_type = 'Relation';
      fieldLabels.related_object_id = 'Relation';
    }
    // A phase is one of the project the task goes to.
    const destination = { ...task, ...fields } as TaskSnapshot;
    for (const [rawName, rawValue] of [...entries.filter((entry) => !isStream(entry)), ...entries.filter(isStream)]) {
      const inputName = normalizeKey(rawName);
      const config = FIELD_CONFIG[inputName];
      if (!config) throw new BadRequestException(`${rawName} is not writable for tasks.`);
      if (config.kind === 'relation') continue;
      const fieldName = config.targetField ?? inputName;
      if (fields[fieldName] !== undefined) throw new BadRequestException(`Field ${fieldName} was provided more than once.`);
      const normalized = fieldName === 'stream_id'
        ? await this.normalizeTaskStream(context, task, rawValue, fields)
        : await this.normalizeFieldValue(context, destination, fieldName, config, rawValue);
      fields[fieldName] = normalized.value;
      displayValues[fieldName] = normalized.display;
      fieldLabels[fieldName] = config.label;
    }

    if (Object.keys(fields).length === 0) throw new BadRequestException('At least one task field is required.');
    await this.settleTaskMembership(context, task, fields, displayValues, fieldLabels);
    return { fields, displayValues, fieldLabels };
  }

  /**
   * The category and stream a task shows: its own, else its project's where it has none, the
   * project's stream only with the project's category (`tasks/task-shown-classification.ts`).
   */
  private async shownClassification(context: AiExecutionContextWithManager, task: TaskSnapshot): Promise<{ category_id: unknown; stream_id: unknown }> {
    let project: { category_id: unknown; stream_id: unknown } | undefined;
    if (task.related_object_type === 'project' && task.related_object_id && (task.category_id == null || task.stream_id == null)) {
      [project] = await context.manager.query(
        'SELECT category_id, stream_id FROM portfolio_projects WHERE tenant_id = $1 AND id = $2',
        [context.tenantId, task.related_object_id],
      );
    }
    const shown = shownTaskClassification(task, project);
    return { category_id: shown.category_id, stream_id: shown.stream_id };
  }

  /** A stream named by Kad: a name several streams share is looked up in the category the task keeps or gets (P12). */
  private async normalizeTaskStream(
    context: AiExecutionContextWithManager,
    task: TaskSnapshot,
    rawValue: unknown,
    fieldsSoFar: Record<string, unknown>,
  ): Promise<{ value: unknown; display: string | null }> {
    const ref = textOrNull(rawValue);
    if (!ref) return { value: null, display: null };
    const rows: Array<Record<string, unknown>> = await context.manager.query(
      `SELECT * FROM portfolio_streams WHERE tenant_id = $1 AND (${isUuid(ref) ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text)) ORDER BY name LIMIT 6`,
      [context.tenantId, ref],
    );
    const category = Object.prototype.hasOwnProperty.call(fieldsSoFar, 'category_id')
      ? fieldsSoFar.category_id
      : (await this.shownClassification(context, task)).category_id;
    // A name no stream has: the refusal names the streams the task's category offers.
    if (rows.length === 0) return memberNotFound(context.manager, 'stream', ref, textOrNull(category), context.tenantId);
    const exact = rows.filter((row) => String(row.id).toLowerCase() === ref.toLowerCase());
    const row = exact.length === 1 ? exact[0] : await pickMemberByParent(context.manager, 'stream', rows, ref, textOrNull(category), context.tenantId);
    // A name other streams share shows its category on the card ("Ops (Infrastructure)").
    return { value: String(row.id), display: await memberLabel(context.manager, 'stream', row as Record<string, unknown>, context.tenantId) };
  }

  /**
   * The task's stream in its category (`common/record-membership.ts`), before the card: a pair that
   * contradicts itself is refused; the category a stream gives, or the stream a category change drops,
   * joins the card.
   */
  private async settleTaskMembership(
    context: AiExecutionContextWithManager,
    task: TaskSnapshot,
    fields: Record<string, unknown>,
    displayValues: Record<string, string | null>,
    fieldLabels: Record<string, string>,
  ): Promise<void> {
    const given = givenMembership([STREAM_PAIR], fields);
    if (Object.keys(given).length === 0) return;
    const values = await settleRecordMembership(context.manager, [STREAM_PAIR], given, await this.shownClassification(context, task), context.tenantId, { lock: false });
    for (const [key, value] of Object.entries(values)) {
      if (Object.prototype.hasOwnProperty.call(fields, key)) continue;
      const config = FIELD_CONFIG[key];
      const target = config.relationTarget!;
      fields[key] = value;
      fieldLabels[key] = config.label;
      displayValues[key] = value ? (await this.resolvePortfolioReference(context, target, value)).label : null;
    }
  }

  private async normalizeFieldValue(
    context: AiExecutionContextWithManager,
    task: TaskSnapshot,
    fieldName: string,
    config: FieldConfig,
    rawValue: unknown,
  ): Promise<{ value: unknown; display: string | null }> {
    if ((rawValue == null || (typeof rawValue === 'string' && rawValue.trim() === '')) && config.nullable) {
      return { value: null, display: null };
    }
    if (config.kind === 'text') {
      const text = textOrNull(rawValue);
      if (!text && !config.nullable) throw new BadRequestException(`${config.label} cannot be empty.`);
      return { value: text, display: text };
    }
    if (config.kind === 'date') {
      const value = normalizeDate(rawValue, config.label, config.nullable);
      return { value, display: value };
    }
    if (config.kind === 'status') {
      const status = normalizeKey(String(rawValue)) as TaskStatus;
      if (!TASK_STATUSES.includes(status)) throw new BadRequestException(`Status must be one of ${TASK_STATUSES.join(', ')}.`);
      return { value: status, display: toDisplayStatus(status) };
    }
    if (config.kind === 'priority') {
      const priority = normalizeKey(String(rawValue));
      if (!PRIORITIES.includes(priority as any)) throw new BadRequestException(`Priority must be one of ${PRIORITIES.join(', ')}.`);
      return { value: priority, display: priority };
    }
    if (config.kind === 'assignee') {
      const assignee = await this.support.resolveUserReference(context, String(rawValue));
      return { value: assignee.id, display: assignee.label };
    }
    if (config.kind === 'task_type') {
      const type = await this.support.resolveTaskType(context, String(rawValue));
      return { value: type.id, display: type.label };
    }
    if (config.kind === 'phase') {
      if (task.related_object_type !== 'project' || !task.related_object_id) {
        throw new BadRequestException('Phase can only be set on project-linked tasks.');
      }
      const phase = await this.support.resolveProjectPhase(context, task.related_object_id, await this.describeRelation(context, 'project', task.related_object_id) ?? 'project', String(rawValue));
      return { value: phase?.id ?? null, display: phase?.label ?? null };
    }
    if (config.kind === 'json_text_array') {
      const values = Array.isArray(rawValue)
        ? rawValue.map((item) => String(item).trim()).filter(Boolean)
        : String(rawValue).split(',').map((item) => item.trim()).filter(Boolean);
      return { value: values, display: values.join(', ') };
    }
    if (config.kind === 'entity_array') {
      const values = Array.isArray(rawValue)
        ? rawValue.map((item) => String(item).trim()).filter(Boolean)
        : String(rawValue).split(',').map((item) => item.trim()).filter(Boolean);
      const resolved = await this.resolveEntityArray(context, config.entityTarget!, values);
      return { value: resolved.ids, display: resolved.labels.join(', ') || null };
    }
    if (config.kind === 'portfolio_ref') {
      const ref = textOrNull(rawValue);
      if (!ref) return { value: null, display: null };
      const resolved = await this.resolvePortfolioReference(context, config.relationTarget!, ref);
      return { value: resolved.id, display: resolved.label };
    }
    throw new BadRequestException(`${config.label} is not supported.`);
  }

  private reverseFieldValue(fieldName: string, task: TaskSnapshot): unknown {
    if (fieldName === 'assignee_user_id') return task.assignee_user_id ?? null;
    if (fieldName === 'task_type_id') return task.task_type_id ?? null;
    if (fieldName === 'phase_id') return task.phase_id ?? null;
    if (fieldName === 'application_ids') return task.application_ids ?? [];
    if (fieldName === 'asset_ids') return task.asset_ids ?? [];
    return task[fieldName] ?? null;
  }

  private displayForField(fieldName: string, task: TaskSnapshot): string | null {
    if (fieldName === 'status') return toDisplayStatus(task.status as string);
    if (fieldName === 'assignee_user_id') return textOrNull(task.assignee_label);
    if (fieldName === 'task_type_id') return textOrNull(task.task_type_label);
    if (fieldName === 'phase_id') return textOrNull(task.phase_label);
    if (fieldName === 'company_id') return textOrNull(task.company_name);
    if (fieldName === 'source_id') return textOrNull(task.source_name);
    if (fieldName === 'category_id') return textOrNull(task.category_name);
    if (fieldName === 'stream_id') return textOrNull(task.stream_name);
    if (fieldName === 'application_ids') return formatValue(task.application_names);
    if (fieldName === 'asset_ids') return formatValue(task.asset_names);
    return formatValue(task[fieldName]);
  }

  private async resolveTask(context: AiExecutionContextWithManager, ref: string): Promise<TaskSnapshot> {
    const normalized = String(ref || '').trim();
    const match = normalized.match(/^T-(\d+)$/i);
    const itemNumber = match ? parseItemNumber(match[1]) : null;
    const params: unknown[] = [context.tenantId, isUuid(normalized) ? normalized : itemNumber ?? -1];
    // A task of an incident the caller cannot see reads as missing, mutations included.
    const incidentSql = taskIncidentVisibilitySql('t', await resolveAiIncidentViewer(context), params);
    const rows = await context.manager.query(
      `
      SELECT t.*,
             t.start_date::text AS start_date_text,
             t.due_date::text AS due_date_text,
             COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), u.email) AS assignee_label,
             tt.name AS task_type_label,
             phase.name AS phase_label,
             comp.name AS company_name,
             ps.name AS source_name,
             pc.name AS category_name,
             pst.name AS stream_name,
             COALESCE((
               SELECT jsonb_agg(ta.application_id ORDER BY app.name ASC NULLS LAST, ta.application_id)
               FROM task_applications ta
               JOIN applications app ON app.id = ta.application_id AND app.tenant_id = ta.tenant_id
               WHERE ta.task_id = t.id AND ta.tenant_id = t.tenant_id
             ), '[]'::jsonb) AS application_ids,
             COALESCE((
               SELECT jsonb_agg(app.name ORDER BY app.name ASC NULLS LAST, app.id)
               FROM task_applications ta
               JOIN applications app ON app.id = ta.application_id AND app.tenant_id = ta.tenant_id
               WHERE ta.task_id = t.id AND ta.tenant_id = t.tenant_id
             ), '[]'::jsonb) AS application_names,
             COALESCE((
               SELECT jsonb_agg(ta.asset_id ORDER BY asset.name ASC NULLS LAST, ta.asset_id)
               FROM task_assets ta
               JOIN assets asset ON asset.id = ta.asset_id AND asset.tenant_id = ta.tenant_id
               WHERE ta.task_id = t.id AND ta.tenant_id = t.tenant_id
             ), '[]'::jsonb) AS asset_ids,
             COALESCE((
               SELECT jsonb_agg(asset.name ORDER BY asset.name ASC NULLS LAST, asset.id)
               FROM task_assets ta
               JOIN assets asset ON asset.id = ta.asset_id AND asset.tenant_id = ta.tenant_id
               WHERE ta.task_id = t.id AND ta.tenant_id = t.tenant_id
             ), '[]'::jsonb) AS asset_names
      FROM tasks t
      LEFT JOIN users u ON u.id = t.assignee_user_id AND u.tenant_id = t.tenant_id
      LEFT JOIN portfolio_task_types tt ON tt.id = t.task_type_id AND tt.tenant_id = t.tenant_id
      LEFT JOIN portfolio_project_phases phase ON phase.id = t.phase_id AND phase.tenant_id = t.tenant_id
      LEFT JOIN companies comp ON comp.id = t.company_id AND comp.tenant_id = t.tenant_id
      LEFT JOIN portfolio_sources ps ON ps.id = t.source_id AND ps.tenant_id = t.tenant_id
      LEFT JOIN portfolio_categories pc ON pc.id = t.category_id AND pc.tenant_id = t.tenant_id
      LEFT JOIN portfolio_streams pst ON pst.id = t.stream_id AND pst.tenant_id = t.tenant_id
      WHERE t.tenant_id = $1
        AND (${isUuid(normalized) ? 't.id = $2' : 't.item_number = $2'})
        ${incidentSql}
      LIMIT 1
      `,
      params,
    );
    if (!rows[0]) throw new NotFoundException('Task not found.');
    const task = rows[0];
    // The applications the person reads only, as the task's page: the others stay linked, unnamed.
    const linkedIds: string[] = Array.isArray(task.application_ids) ? task.application_ids.map(String) : [];
    const readable = await this.readableApplicationIds(context, linkedIds);
    const names: unknown[] = Array.isArray(task.application_names) ? task.application_names : [];
    task.application_names = names.filter((_name, index) => readable.has(linkedIds[index]));
    task.application_ids = linkedIds.filter((id) => readable.has(id));
    // The assets: none named to a person who does not read them.
    if (!(await loadLinkedReads(context.manager, context.userId, context.tenantId)).assets) {
      task.asset_names = [];
      task.asset_ids = [];
    }
    task.start_date = task.start_date_text ?? null;
    task.due_date = task.due_date_text ?? null;
    delete task.start_date_text;
    delete task.due_date_text;
    return task as TaskSnapshot;
  }

  private async resolvePortfolioReference(
    context: AiExecutionContextWithManager,
    target: NonNullable<FieldConfig['relationTarget']>,
    ref: string,
  ): Promise<{ id: string; label: string }> {
    const uuid = isUuid(ref);
    const labelColumn = target === 'companies' ? 'name' : 'name';
    const rows = await context.manager.query(
      `SELECT id, ${labelColumn} AS label FROM ${target} WHERE tenant_id = $1 AND (${uuid ? 'id = $2 OR ' : ''}LOWER(${labelColumn}) = LOWER($2::text)) ORDER BY ${labelColumn} LIMIT 6`,
      [context.tenantId, ref],
    );
    if (rows.length === 0) throw new NotFoundException(`${target.replace(/_/g, ' ')} "${ref}" not found.`);
    if (rows.length > 1) throw new BadRequestException(`Multiple ${target.replace(/_/g, ' ')} matched "${ref}". Use a UUID.`);
    return { id: String(rows[0].id), label: String(rows[0].label || rows[0].id) };
  }

  /** The ids among `ids` of applications the person reads (a Business Contributor's participation). */
  private async readableApplicationIds(context: AiExecutionContextWithManager, ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    if (!(await loadLinkedReads(context.manager, context.userId, context.tenantId)).applications) return new Set();
    const scope = await linkedParticipationScope(context.manager, context.userId, context.tenantId, 'applications');
    return idsInScope(context.manager, 'applications', ids, scope);
  }

  private async resolveEntityArray(
    context: AiExecutionContextWithManager,
    target: 'applications' | 'assets',
    refs: string[],
  ): Promise<{ ids: string[]; labels: string[] }> {
    // A person who does not read the module changes none of its links, as on the task route
    // (`TasksUnifiedService.syncTaskLinks`), and no name is resolved for them.
    if (!(await loadLinkedReads(context.manager, context.userId, context.tenantId))[target]) throw linkedModuleNotReadable(target);
    if (refs.length === 0) return { ids: [], labels: [] };
    const ids: string[] = [];
    const labels: string[] = [];
    for (const ref of Array.from(new Set(refs))) {
      const uuid = isUuid(ref);
      let rows = target === 'applications'
        ? await context.manager.query(
          `SELECT id, name AS label
           FROM applications
           WHERE tenant_id = $1
             AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR LOWER(sequential_id) = LOWER($2::text))
           ORDER BY name
           LIMIT 6`,
          [context.tenantId, ref],
        )
        : await context.manager.query(
          `SELECT id, COALESCE(name, hostname, asset_reference) AS label
           FROM assets
           WHERE tenant_id = $1
             AND (${uuid ? 'id = $2 OR ' : ''}LOWER(name) = LOWER($2::text) OR LOWER(asset_reference) = LOWER($2::text) OR LOWER(hostname) = LOWER($2::text))
           ORDER BY name
           LIMIT 6`,
          [context.tenantId, ref],
        );
      // An application outside the person's participation reads as a missing one.
      if (target === 'applications' && rows.length > 0) {
        const readable = await this.readableApplicationIds(context, rows.map((row: { id: string }) => String(row.id)));
        rows = rows.filter((row: { id: string }) => readable.has(String(row.id)));
      }
      if (rows.length === 0) throw new NotFoundException(`${target.slice(0, -1)} "${ref}" not found.`);
      if (rows.length > 1) throw new BadRequestException(`Multiple ${target} matched "${ref}". Use a UUID or exact reference.`);
      ids.push(String(rows[0].id));
      labels.push(String(rows[0].label || rows[0].id));
    }
    return { ids, labels };
  }

  private async describeRelation(context: AiExecutionContextWithManager, type: RelatedType, id: string | null): Promise<string | null> {
    if (!type || !id) return TASK_STANDALONE;
    // Named as the task's page names it: in a module the person reads and, for a project, inside their
    // participation. A contract or a line outside their data access is no row in their transaction.
    const reads = await loadLinkedReads(context.manager, context.userId, context.tenantId);
    if (!reads[RELATION_MODULES[type]]) return OUTSIDE_ACCESS;
    if (type === 'project') {
      const scope = await linkedParticipationScope(context.manager, context.userId, context.tenantId, 'projects');
      if (!(await idsInScope(context.manager, 'projects', [id], scope)).has(id)) return OUTSIDE_ACCESS;
    }
    const table = type === 'project' ? 'portfolio_projects' : type === 'spend_item' ? 'spend_items' : type === 'incident' ? 'incidents' : 'contracts';
    const labelColumn = type === 'project' ? "CONCAT('PRJ-', item_number::text, ' - ', name)"
      : type === 'spend_item' ? `CONCAT('${BUDGET_LINE_PREFIX}-', item_number::text, ' - ', product_name)`
        : type === 'incident' ? "CASE WHEN confidential THEN CONCAT('INC-', item_number::text) ELSE CONCAT('INC-', item_number::text, ' - ', title) END"
          : "CONCAT('CTR-', item_number::text, ' - ', name)";
    // A `spend_item` is a budget line of either nature (`spend/budget-nature.ts`).
    const nature = table === 'spend_items' ? naturesAnd(null, BUDGET_NATURES) : '';
    const rows = await context.manager.query(`SELECT ${labelColumn} AS label FROM ${table} WHERE tenant_id = $1 AND id = $2${nature} LIMIT 1`, [context.tenantId, id]);
    return textOrNull(rows[0]?.label) ?? OUTSIDE_ACCESS;
  }
}
