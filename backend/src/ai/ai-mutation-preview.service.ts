import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { codedForbidden } from '../auth/module-right-required';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Raw, Repository } from 'typeorm';
import {
  AiBulkMutationExclusionDto,
  AiExecutionContextWithManager,
  AiMutationPlanDto,
  AiMutationPlanPrepareResultDto,
  AiMutationPlanStepDto,
  AiMutationPreviewDto,
  AiMutationWriteToolName,
} from './ai.types';
import { AiMutationPlan } from './ai-mutation-plan.entity';
import { AiMutationPlanStep } from './ai-mutation-plan-step.entity';
import { AiMutationPreview } from './ai-mutation-preview.entity';
import { AiPolicyService, isRightRefusalMessage } from './ai-policy.service';
import { LEGACY_GLPI_TICKETING_PROVIDER_KEY } from './control-plane/providers/provider-constants';
import { AiMutationOperationRegistry } from './mutation/ai-mutation-operation.registry';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview, AiPreviewExecutionRefusal, AiPreviewExecutionRetry, runAfterExecutionRollback } from './mutation/ai-mutation-operation.types';
import { dataAccessRefusalMessage, mapDatabaseError } from '../common/filters/database-error.mapping';
import { isBudgetOperationRunning } from '../spend/budget-locks';
import { isDocumentRevisionConflict } from '../knowledge/document-revision-conflict';
import { interfaceChangeReader, interfacePreviewRequiredMessage } from './mutation/ai-interface-change';
import { readCrossReadAccess } from '../interface-connection-links/connection-link-usages';
import type { InterfaceCardReads } from './mutation/ai-mutation-operation.types';
import { assertUnscopedDataAccess } from '../data-access/reserved-operations';
import { assertLinesEditable } from '../data-access/line-write-checks';
import { isReservedAiMutation } from './mutation/ai-mutation-reserved';
import { aiRelationTargetRequirement, aiWriteLevel, assertRecordInWriteScope } from './mutation/ai-write-levels';
import { importRightRefusal, isImportModuleRefusal } from './import/ai-import-right-refusal';
import {
  AiWriteLanguage,
  INTERFACE_CARD_WITHHELD,
  INTERFACE_CHANGE_READ_RIGHT_MESSAGE,
  PREVIEW_DATA_BUSY_MESSAGE,
  PREVIEW_DOCUMENT_CHANGED_MESSAGE,
  PREVIEW_BUDGET_OPERATION_RUNNING_MESSAGE,
  PREVIEW_EXPIRED_MESSAGE,
  personWriteLanguage,
  previewErrorText,
  isFixedPreviewError,
} from './ai-write-texts';
import { AGENT_NAME } from '../config/product';
import { entityPageUrl } from './ai-page-urls';
import { AI_BULK_EDIT_TOOLS, BULK_EDIT_PLAN_REFUSAL } from './mutation/ai-bulk-edit';

const PREVIEW_TTL_MS = 10 * 60 * 1000;
const MAX_CONVERSATION_PREVIEWS = 50;
const MAX_PENDING_CONVERSATION_PREVIEWS = 50;
const EXECUTION_SAVEPOINT_NAME = 'ai_mutation_preview_execution';
/** A preview whose data was held by another operation: nothing ran, it can be approved again. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAN_PLACEHOLDER_RE = /\{\{\s*([A-Za-z0-9_-]+)\.(id|ref|title)\s*\}\}/g;
/** A preview executed before the budget lines became one family: its card lists, its undo is refused. */
const LEGACY_BUDGET_LINE_TYPES = new Set(['spend_items', 'capex_items']);
const LEGACY_BUDGET_LINE_UNDO_REFUSAL = `This change was made before a ${AGENT_NAME} update and can no longer be undone here: use the screen.`;

export type AiMutationPlanOperationInput = {
  operation_id?: string | null;
  label?: string | null;
  tool_name: string;
  input: Record<string, unknown>;
  depends_on?: string[];
};

export type AiMutationPlanInput = {
  summary?: string | null;
  operations: AiMutationPlanOperationInput[];
  target_set_label?: string | null;
  expected_target_refs?: string[];
  expected_target_count?: number | null;
  explicit_exclusions?: AiBulkMutationExclusionDto[];
};

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function cloneJsonRecord(value: Record<string, unknown> | null): Record<string, unknown> | null {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

function normalizePlanOperationForCompatibility(
  toolName: string,
  input: Record<string, unknown>,
): { toolName: string; input: Record<string, unknown> } {
  if (toolName !== 'import_glpi_ticket') {
    return { toolName, input };
  }
  return {
    toolName: 'import_ticket',
    input: {
      ...input,
      provider_key: LEGACY_GLPI_TICKETING_PROVIDER_KEY,
    },
  };
}

function stableStringify(value: unknown): string {
  if (value == null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  }
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) =>
    `${JSON.stringify(key)}:${stableStringify(object[key])}`,
  ).join(',')}}`;
}

function normalizeTargetRef(value: unknown): string | null {
  const normalized = String(value ?? '').trim();
  return normalized ? normalized.toUpperCase() : null;
}

function normalizeTargetRefs(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const refs: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const ref = normalizeTargetRef(value);
    if (!ref || seen.has(ref)) {
      continue;
    }
    seen.add(ref);
    refs.push(ref);
  }
  return refs;
}

function normalizeExplicitExclusions(values: unknown): AiBulkMutationExclusionDto[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const exclusions: AiBulkMutationExclusionDto[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (!value || typeof value !== 'object') {
      continue;
    }
    const candidate = value as Record<string, unknown>;
    const ref = normalizeTargetRef(candidate.ref);
    const reason = String(candidate.reason ?? '').trim();
    if (!ref || !reason || seen.has(ref)) {
      continue;
    }
    seen.add(ref);
    exclusions.push({ ref, reason });
  }
  return exclusions;
}

function normalizeExpectedTargetCount(value: unknown, expectedRefs: string[]): number | null {
  const parsed = Number(value);
  if (Number.isFinite(parsed) && parsed >= 0) {
    return Math.max(Math.trunc(parsed), expectedRefs.length);
  }
  return expectedRefs.length > 0 ? expectedRefs.length : null;
}

function planStepTargetRef(step: AiMutationPlanStep): string | null {
  return normalizeTargetRef((step.input || {}).ref);
}

@Injectable()
export class AiMutationPreviewService {
  private readonly logger = new Logger(AiMutationPreviewService.name);
  private readonly languages = new WeakMap<AiExecutionContextWithManager, Promise<AiWriteLanguage>>();

  constructor(
    @InjectRepository(AiMutationPreview)
    private readonly previewRepo: Repository<AiMutationPreview>,
    @InjectRepository(AiMutationPlan)
    private readonly planRepo: Repository<AiMutationPlan>,
    @InjectRepository(AiMutationPlanStep)
    private readonly planStepRepo: Repository<AiMutationPlanStep>,
    private readonly policy: AiPolicyService,
    private readonly operations: AiMutationOperationRegistry,
  ) {}

  private getRepo(manager?: EntityManager) {
    return (manager ?? this.previewRepo.manager).getRepository(AiMutationPreview);
  }

  private getPlanRepo(manager?: EntityManager) {
    return (manager ?? this.planRepo.manager).getRepository(AiMutationPlan);
  }

  private getPlanStepRepo(manager?: EntityManager) {
    return (manager ?? this.planStepRepo.manager).getRepository(AiMutationPlanStep);
  }

  private assertConversationScope(
    preview: AiMutationPreview,
    conversationId: string | null | undefined,
  ): void {
    if (!conversationId) {
      return;
    }
    if (preview.conversation_id !== conversationId) {
      throw codedForbidden('AI_PREVIEW_NOT_IN_CONVERSATION', 'AI preview does not belong to this conversation.');
    }
  }

  /**
   * The language of the person a context acts for, read once per context: the summaries of the
   * cards and their fixed errors are written in it (`ai-write-texts.ts`).
   */
  private languageOf(context: AiExecutionContextWithManager): Promise<AiWriteLanguage> {
    let language = this.languages.get(context);
    if (!language) {
      language = personWriteLanguage(context.manager, context.tenantId, context.userId, context.screenLanguage);
      this.languages.set(context, language);
    }
    return language;
  }

  /** A conversation can outlive a role assignment. Check each required family once for the whole
   * response, after any waits for approval locks. Never alter the stored preview or the messages. */
  private async presentCards(context: AiExecutionContextWithManager, previews: AiMutationPreview[]): Promise<AiMutationPreviewDto[]> {
    if (!previews.length) return [];
    const language = await this.languageOf(context);
    const needs = previews.map((preview) => {
      if (!preview.tool_name.startsWith('change_interface_') && preview.tool_name !== 'create_interface_series'
          && preview.tool_name !== 'delete_record') return null;
      try {
        return this.operations.getOperation(preview.tool_name).interfaceCardReads?.(preview) ?? null;
      } catch {
        // An unreadable older shape cannot safely fall back to the stored target title.
        return false;
      }
    });
    if (needs.every((item) => item === null)) return previews.map((preview) => this.toPreviewDto(preview, language));
    const needed = (key: keyof InterfaceCardReads) => needs.some((item) => item && item[key]);
    const reader = await interfaceChangeReader(this.policy, context);
    const scope = await readCrossReadAccess(context.manager, reader);
    const applications = needed('applications') && scope.applications && await this.policy.canReadEntityType(context, 'interfaces', context.manager);
    // A connection's own card needs its direct read. Its names on an interface also require cross-module access.
    const directConnection = (needed('directConnection') || needed('infrastructure'))
      && await this.policy.canReadEntityType(context, 'connections', context.manager);
    const infrastructure = directConnection && scope.infrastructure;
    const companies = needed('companies') && await this.policy.canReadEntityType(context, 'companies', context.manager);
    const knowledge = needed('knowledge') && (await this.policy.readableResources(context, ['knowledge'], context.manager)).has('knowledge');
    return previews.map((preview, index) => {
      const item = needs[index];
      const hidden = item === false || !!(item && ((item.applications && !applications) || (item.infrastructure && !infrastructure)
        || (item.directConnection && !directConnection) || (item.companies && !companies) || (item.knowledge && !knowledge)));
      return this.toPreviewDto(preview, language, hidden);
    });
  }

  private async presentCard(context: AiExecutionContextWithManager, preview: AiMutationPreview) {
    return (await this.presentCards(context, [preview]))[0];
  }

  private toPreviewDto(preview: AiMutationPreview, language: AiWriteLanguage, hidden = false): AiMutationPreviewDto {
    const identity = {
      preview_id: preview.id,
      tool_name: preview.tool_name as AiMutationWriteToolName,
      status: preview.status,
      conversation_id: preview.conversation_id ?? null,
      created_at: preview.created_at.toISOString(),
      expires_at: toIso(preview.expires_at),
      approved_at: toIso(preview.approved_at),
      rejected_at: toIso(preview.rejected_at),
      executed_at: toIso(preview.executed_at),
    };
    if (hidden) return {
      ...identity,
      target: { entity_type: preview.target_entity_type, entity_id: null, ref: null, title: null },
      changes: {}, requires_confirmation: false, actions: [], summary: INTERFACE_CARD_WITHHELD[language],
      error_message: preview.error_message === INTERFACE_CHANGE_READ_RIGHT_MESSAGE ? previewErrorText(language, preview.error_message) : null,
    };
    // An old budget line or relation preview keeps its card in the conversation: the one family's
    // operation cannot present the stored `spend_items` / `capex_items` type or relation. A card
    // that cannot present at all falls back to the same neutral one instead of failing the list.
    let presentation: AiMutationPreviewPresentation;
    if (this.isLegacyBudgetLinePreview(preview)) {
      presentation = this.legacyPreviewPresentation(preview);
    } else {
      try {
        presentation = this.operations.getOperation(preview.tool_name).presentPreview(preview, language);
      } catch (error) {
        this.logger.warn(`Preview ${preview.id} (${preview.tool_name}) could not present: ${error instanceof Error ? error.message : String(error)}`);
        presentation = this.legacyPreviewPresentation(preview);
      }
    }

    return {
      ...identity,
      target: withTargetPage(presentation.target),
      changes: presentation.changes,
      ...(presentation.importMapping ? { import_mapping: presentation.importMapping } : {}),
      ...(presentation.bulkEdit ? { bulk_edit: presentation.bulkEdit } : {}),
      ...(presentation.assistantNote ? { assistant_note: presentation.assistantNote } : {}),
      ...(presentation.linesByOutcome ? { lines_by_outcome: presentation.linesByOutcome } : {}),
      requires_confirmation: preview.status === 'pending',
      actions: preview.status === 'pending'
        ? ['approve', 'reject'] as Array<'approve' | 'reject'>
        : [],
      summary: presentation.summary,
      error_message: presentation.errorMessage ?? previewErrorText(language, preview.error_message ?? null),
      // A failure the card shows as a translated sentence, the message being its technical detail; a refusal
      // of a right and the errors the backend writes itself show as they are.
      error_is_technical: preview.status === 'failed'
        && !!preview.error_message
        && !isFixedPreviewError(preview.error_message)
        && !isRightRefusalMessage(preview.error_message),
      ...(typeof preview.current_values?.replaces_preview_id === 'string'
        ? { replaces_preview_id: preview.current_values.replaces_preview_id as string }
        : {}),
    };
  }

  /**
   * A write reserved to unscoped persons (spec §2.7, §5.6: organisation data, closed-list dimension
   * values, supplier and contact updates): refused to a limited person with 403
   * `DATA_ACCESS_LIMITED`, as the matching route is (`ai/mutation/ai-mutation-reserved.ts`).
   */
  private async assertNotReservedForPerson(
    context: AiExecutionContextWithManager,
    toolName: string,
    entityType: unknown,
  ): Promise<void> {
    if (!isReservedAiMutation(toolName, entityType)) return;
    await assertUnscopedDataAccess({ manager: context.manager, userId: context.userId });
  }

  /**
   * A preview stored before the budget lines became one AI family: its target type was
   * `spend_items` / `capex_items`, or its relation named one of those types.
   */
  private isLegacyBudgetLinePreview(preview: AiMutationPreview): boolean {
    const type = preview.target_entity_type ?? preview.mutation_input?.entity_type;
    if (LEGACY_BUDGET_LINE_TYPES.has(String(type ?? '').trim())) return true;
    return preview.tool_name === 'update_entity_relations'
      && LEGACY_BUDGET_LINE_TYPES.has(String(preview.mutation_input?.relation ?? '').trim());
  }

  /**
   * A change stored before the default analytics dimension became ordinary (chantier DD): it set or
   * kept the line's `analytics_category_id`, a key that no longer names a dimension.
   */
  private setLegacyAnalyticsCategory(preview: AiMutationPreview): boolean {
    const keys = (value: unknown) => (value && typeof value === 'object' ? Object.keys(value as Record<string, unknown>) : []);
    const values = (preview.current_values as Record<string, unknown> | null)?.values;
    const fields = (preview.mutation_input as Record<string, unknown> | null)?.fields;
    return [...keys(values), ...keys(fields)].some((key) => key === 'analytics_category_id' || key === 'analytics_category');
  }

  /**
   * The card of an old preview: no field labels, the stored target only, and a summary that says
   * it predates the change. The list keeps loading and its undo is refused (`createReversePreview`).
   */
  private legacyPreviewPresentation(preview: AiMutationPreview): AiMutationPreviewPresentation {
    const current = preview.current_values ?? {};
    const title = String(current.target_title ?? current.target_ref ?? 'Record');
    const action = String(preview.mutation_input?.action ?? 'change');
    return {
      target: {
        entity_type: preview.target_entity_type,
        entity_id: preview.target_entity_id ?? null,
        ref: current.target_ref == null ? null : String(current.target_ref),
        title,
      },
      changes: {},
      summary: preview.status === 'executed'
        ? `This ${action} preview was executed before a ${AGENT_NAME} update.`
        : `This ${action} preview was made before a ${AGENT_NAME} update.`,
    };
  }

  /**
   * A preview of a write on a budget line (its fields, its relations, its versions and amounts)
   * that the person reads but may not modify: refused when the preview is asked, with the 403
   * `DATA_ACCESS_LIMITED` the routes give ("This line is read only in your access.", lot 3).
   * Approval checks again, in the approver's access at that time (`lockBudgetLine`). A line out of
   * read access never reaches here: its reference matched nothing, as a missing line.
   */
  private async assertTargetLineEditable(
    context: AiExecutionContextWithManager,
    prepared: Pick<AiPreparedMutationPreview, 'targetEntityType' | 'targetEntityId'>,
  ): Promise<void> {
    if (prepared.targetEntityType !== 'budget_lines') return;
    await assertLinesEditable(context.manager, [prepared.targetEntityId]);
  }

  private getOperationBusinessResource<TInput>(
    operation: ReturnType<AiMutationOperationRegistry['getOperation']>,
    params: { input?: TInput; preview?: AiMutationPreview },
  ): string {
    return operation.resolveBusinessResource?.(params as any) ?? operation.businessResource;
  }

  /**
   * The family a write acts on: the one the operation names (an incident note or link has no
   * `entity_type` in its input), else the `entity_type` it was asked with, else its target type.
   */
  private writeFamily(
    params: { input?: unknown; preview?: AiMutationPreview },
    operation: ReturnType<AiMutationOperationRegistry['getOperation']>,
  ): string {
    const named = operation.resolveWriteFamily?.(params as any);
    if (named) return String(named).trim();
    const input = params.input as { entity_type?: unknown } | null | undefined;
    return String(input?.entity_type ?? params.preview?.target_entity_type ?? params.preview?.mutation_input?.entity_type ?? '').trim();
  }

  /** The fields a record write changes, with their labels (`mutation_input.fields`), else undefined. */
  private writtenFields(mutationInput: Record<string, unknown> | null | undefined): Record<string, string> | undefined {
    const fields = mutationInput?.fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return undefined;
    const labels = (mutationInput?.field_labels && typeof mutationInput.field_labels === 'object'
      ? mutationInput.field_labels
      : {}) as Record<string, unknown>;
    return Object.fromEntries(Object.keys(fields).map((field) => [field, String(labels[field] || field)]));
  }

  /**
   * The rights of a write, as the screen route that makes the same change checks them (lot D11):
   * the module at that route's level (`aiWriteLevel`) and, once the change is known
   * (`mutationInput`), the fields a contributor may change and the participation scope of the
   * record (`targetId`). Called when the preview is asked and again before it runs.
   */
  private async assertWriteRights(
    context: AiExecutionContextWithManager,
    operation: ReturnType<AiMutationOperationRegistry['getOperation']>,
    params: { input?: unknown; preview?: AiMutationPreview },
    change?: { targetEntityType: string | null; targetId: string | null; mutationInput: Record<string, unknown> | null },
  ): Promise<void> {
    const family = this.writeFamily(params, operation);
    const level = aiWriteLevel(operation.toolName, family);
    const resource = this.getOperationBusinessResource(operation, params as any);
    if (!change) {
      await this.assertModuleRight(context, operation.toolName, resource, level, { level });
      // A new write: the linked family is checked before its records are looked up.
      if (params.input !== undefined) await this.assertRelationTargetRights(context, operation, family, params);
      return;
    }
    const fields = level === 'member' ? undefined : this.writtenFields(change.mutationInput);
    await this.assertModuleRight(context, operation.toolName, resource, level, { level, toolName: operation.toolName, family, fields });
    await this.assertRelationTargetRights(context, operation, family, params, change.mutationInput);
    await assertRecordInWriteScope(context, change.targetEntityType, change.targetId, operation.recordScopeLevel ?? level);
  }

  /**
   * The module right of a write. An import the person may not run is refused here, before the file
   * is read, with the name of that right. Any other refusal is left as it was.
   */
  private async assertModuleRight(
    context: AiExecutionContextWithManager,
    toolName: string,
    resource: string,
    level: ReturnType<typeof aiWriteLevel>,
    requirement: { level: ReturnType<typeof aiWriteLevel>; toolName?: string; family?: string; fields?: Record<string, string> },
  ): Promise<void> {
    try {
      await this.policy.assertWriteAccess(context, resource, context.manager, requirement);
    } catch (error) {
      if (toolName !== 'prepare_import_mapping' || !isImportModuleRefusal(error, resource)) throw error;
      const language = await personWriteLanguage(context.manager, context.tenantId, context.userId, context.screenLanguage);
      throw importRightRefusal(resource, level, language);
    }
  }

  /**
   * A link written from the Relations tab of a project or a request needs what the tab needs: the
   * read of the linked family, and the right to modify business processes for a process link
   * (`aiRelationTargetRequirement`).
   */
  private async assertRelationTargetRights(
    context: AiExecutionContextWithManager,
    operation: ReturnType<AiMutationOperationRegistry['getOperation']>,
    family: string,
    params: { input?: unknown },
    mutationInput?: Record<string, unknown> | null,
  ): Promise<void> {
    // A technology link touches applications when either side of the request names one: the
    // preparation input (`applications`), or the change being run or undone
    // (`mutationInput.changes.applications`). A stored preview is read through the change its
    // caller passes, never through the preview's own input: an undo is its reverse change.
    const linkNamesApplications = operation.toolName === 'update_technology_links'
      && [
        (params.input as { applications?: unknown } | null | undefined)?.applications,
        mutationInput?.applications,
        (mutationInput?.changes as Record<string, unknown> | null | undefined)?.applications,
      ].some((group) => this.applicationGroupHasEntries(group));
    // A technology people write adds support contacts when the request does: choosing a contact
    // needs the contacts read, as the Operations tab's picker. Removing one names a contact the
    // tab already shows, so it needs no such read (and an undo restores known contacts).
    const peopleAddContacts = operation.toolName === 'update_technology_people'
      && [
        (params.input as { support_contacts?: unknown } | null | undefined)?.support_contacts,
        mutationInput?.support_contacts,
      ].some((group) => this.applicationGroupAdds(group));
    const relation = mutationInput?.relation
      ?? (params.input as { relation?: unknown } | null | undefined)?.relation
      ?? (linkNamesApplications ? 'applications' : undefined)
      ?? (peopleAddContacts ? 'support_contacts' : undefined);
    const requirement = aiRelationTargetRequirement(operation.toolName, family, relation);
    if (requirement) {
      await this.policy.assertBusinessPermission(context, requirement.resource, requirement.level, context.manager);
    }
  }

  /** Whether a technology link's application group adds, removes or names an application. */
  private applicationGroupHasEntries(group: unknown): boolean {
    if (!group || typeof group !== 'object') return false;
    return ['add', 'remove', 'already', 'absent'].some((key) => {
      const entries = (group as Record<string, unknown>)[key];
      return Array.isArray(entries) && entries.length > 0;
    });
  }

  /** Whether a technology people write asks for a contact to be added (not removed or restored). */
  private applicationGroupAdds(group: unknown): boolean {
    if (!group || typeof group !== 'object') return false;
    const entries = (group as Record<string, unknown>).add;
    return Array.isArray(entries) && entries.length > 0;
  }

  /** The rights of a stored preview, before it runs or is undone. */
  private assertPreviewWriteRights(
    context: AiExecutionContextWithManager,
    operation: ReturnType<AiMutationOperationRegistry['getOperation']>,
    preview: AiMutationPreview,
  ): Promise<void> {
    return this.assertWriteRights(context, operation, { preview }, {
      targetEntityType: preview.target_entity_type,
      targetId: preview.target_entity_id,
      mutationInput: preview.mutation_input,
    });
  }

  private normalizePlanStepKey(value: string | null | undefined, fallback: string): string {
    const normalized = String(value || '').trim();
    if (!normalized) {
      return fallback;
    }
    return normalized.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80) || fallback;
  }

  private toPlanStepDto(step: AiMutationPlanStep): AiMutationPlanStepDto {
    return {
      id: step.id,
      step_key: step.step_key,
      label: step.label ?? null,
      tool_name: step.tool_name as AiMutationWriteToolName,
      status: step.status,
      preview_id: step.preview_id ?? null,
      depends_on: Array.isArray(step.depends_on) ? step.depends_on : [],
      error_message: step.error_message ?? null,
    };
  }

  private toPlanDto(plan: AiMutationPlan, steps: AiMutationPlanStep[]): AiMutationPlanDto {
    return {
      plan_id: plan.id,
      summary: plan.summary ?? null,
      status: plan.status,
      steps: steps.map((step) => this.toPlanStepDto(step)),
    };
  }

  private clonePlanInput(input: Record<string, unknown>): Record<string, unknown> {
    return JSON.parse(JSON.stringify(input ?? {}));
  }

  /**
   * What makes two previews the same request: the tool, the target, the change and the state it
   * was asked against (`current_values.values`, as stored: JSON). A retry finds its preview, even
   * once executed; the same change asked again after the record moved on (back and forth between
   * two values) is a new preview. `withCheck` adds an import card's check: compared for a pending card only.
   */
  private previewSignature(
    toolName: string,
    prepared: Pick<AiPreparedMutationPreview, 'targetEntityType' | 'targetEntityId' | 'mutationInput' | 'currentValues'>,
    withCheck: boolean,
  ): string {
    // Interface cards also capture names and readable details outside the command fingerprint.
    const values = prepared.currentValues?.values ?? (withCheck ? prepared.currentValues?.card : undefined);
    // An import card's check (lot I3 of 26.11.9, review 4, C2): the same mapping of a file whose data
    // changed since is another card, never the old pending one with its stale check (a refusal included).
    const check = withCheck
      ? (prepared.currentValues?.import_mapping as { validation?: unknown } | undefined)?.validation
      : undefined;
    return stableStringify({
      tool_name: toolName,
      target_entity_type: prepared.targetEntityType,
      target_entity_id: prepared.targetEntityId ?? null,
      mutation_input: prepared.mutationInput,
      current_values: values === undefined ? null : JSON.parse(JSON.stringify(values)),
      ...(check === undefined ? {} : { import_check: JSON.parse(JSON.stringify(check)) }),
    });
  }

  private planOperationSignature(
    toolName: string,
    input: Record<string, unknown>,
    dependsOn: string[],
  ): string {
    return stableStringify({
      tool_name: toolName,
      input,
      depends_on: [...dependsOn].sort(),
    });
  }

  /**
   * A delete is one record at a time: while the delete of one record waits for approval in the
   * conversation, the delete of another is refused, so no batch approval deletes several records.
   */
  private async assertNoOtherPendingDelete(
    context: AiExecutionContextWithManager,
    toolName: string,
    prepared: AiPreparedMutationPreview,
  ): Promise<void> {
    if (toolName !== 'delete_record') return;
    const [row] = await context.manager.query(
      `SELECT count(*)::int AS pending
         FROM ai_mutation_previews
        WHERE tenant_id = $1 AND user_id = $2 AND tool_name = 'delete_record' AND status = 'pending'
          AND expires_at > now()
          AND conversation_id IS NOT DISTINCT FROM $3::uuid
          AND target_entity_id IS DISTINCT FROM $4::uuid`,
      [context.tenantId, context.userId, context.conversationId ?? null, prepared.targetEntityId ?? null],
    );
    if (Number(row?.pending ?? 0) > 0) {
      throw new ConflictException(
        'Another delete is waiting for approval in this conversation. Records are deleted one at a time: approve or reject that delete first.',
      );
    }
  }

  private async findEquivalentConversationPreview(
    context: AiExecutionContextWithManager,
    toolName: string,
    prepared: AiPreparedMutationPreview,
  ): Promise<AiMutationPreview | null> {
    if (!context.conversationId) {
      return null;
    }
    // Found by its change (`mutation_input`, compared as JSON by the database), however many
    // previews the conversation holds; the signature then compares the rest.
    const candidates = await this.getRepo(context.manager).find({
      where: {
        tenant_id: context.tenantId,
        conversation_id: context.conversationId,
        user_id: context.userId,
        tool_name: toolName,
        status: In(['pending', 'approved', 'executed']),
        mutation_input: Raw((column) => `${column} = CAST(:mutationInput AS jsonb)`, {
          mutationInput: JSON.stringify(prepared.mutationInput ?? {}),
        }),
      },
      order: { created_at: 'ASC' },
    });
    // A card approved or imported stays the card of its request whatever its check says now: asking the
    // same import again never offers to import the file twice. A pending card is compared on its check.
    const signatures = {
      pending: this.previewSignature(toolName, prepared, true),
      settled: this.previewSignature(toolName, prepared, false),
    };
    return candidates.find((candidate) => {
      const pending = candidate.status === 'pending';
      return this.previewSignature(candidate.tool_name, {
        targetEntityType: candidate.target_entity_type,
        targetEntityId: candidate.target_entity_id,
        mutationInput: candidate.mutation_input,
        currentValues: candidate.current_values,
      }, pending) === (pending ? signatures.pending : signatures.settled);
    }) ?? null;
  }

  private applyPlanPlaceholders(
    value: unknown,
    dependencyValues: Map<string, { id: string | null; ref: string | null; title: string | null }>,
  ): unknown {
    if (typeof value === 'string') {
      return value.replace(PLAN_PLACEHOLDER_RE, (_match, rawKey: string, field: 'id' | 'ref' | 'title') => {
        const dependency = dependencyValues.get(rawKey);
        const replacement = dependency?.[field] ?? null;
        if (!replacement) {
          throw new BadRequestException(`Plan dependency ${rawKey}.${field} is not available yet.`);
        }
        return replacement;
      });
    }
    if (Array.isArray(value)) {
      return value.map((entry) => this.applyPlanPlaceholders(entry, dependencyValues));
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .map(([key, entry]) => [key, this.applyPlanPlaceholders(entry, dependencyValues)]),
      );
    }
    return value;
  }

  private buildDependencyValues(steps: AiMutationPlanStep[]) {
    return new Map(steps.map((step) => [
      step.step_key,
      {
        id: step.result_entity_id ?? null,
        ref: step.result_ref ?? null,
        title: step.result_title ?? null,
      },
    ]));
  }

  private async updatePlanStatus(
    manager: EntityManager,
    plan: AiMutationPlan,
  ): Promise<void> {
    const steps = await this.getPlanStepRepo(manager).find({
      where: {
        tenant_id: plan.tenant_id,
        plan_id: plan.id,
      },
    });
    const hasActive = steps.some((step) => step.status === 'waiting_dependency' || step.status === 'preview_ready');
    const hasFailed = steps.some((step) => step.status === 'failed' || step.status === 'blocked');
    if (!hasActive && steps.length > 0) {
      plan.status = hasFailed ? 'failed' : 'completed';
      plan.updated_at = new Date();
      await this.getPlanRepo(manager).save(plan);
    }
  }

  async expireStalePreviews(
    manager: EntityManager,
    tenantId: string,
    opts?: { conversationId?: string | null; userId?: string | null },
  ): Promise<number> {
    const repo = this.getRepo(manager);
    const result = await repo.createQueryBuilder()
      .update(AiMutationPreview)
      .set({ status: 'expired' })
      .where('tenant_id = :tenantId', { tenantId })
      .andWhere('status = :status', { status: 'pending' })
      .andWhere('expires_at < now()')
      .andWhere(opts?.conversationId ? 'conversation_id = :conversationId' : '1=1', { conversationId: opts?.conversationId })
      .andWhere(opts?.userId ? 'user_id = :userId' : '1=1', { userId: opts?.userId })
      .execute();
    return result.affected ?? 0;
  }

  private async assertPendingCapacityAvailable(
    context: AiExecutionContextWithManager,
    conversationId: string | null,
  ): Promise<void> {
    if (!conversationId) {
      return;
    }

    await this.expireStalePreviews(context.manager, context.tenantId, {
      conversationId,
      userId: context.userId,
    });

    const pendingCount = await this.getRepo(context.manager).count({
      where: {
        tenant_id: context.tenantId,
        conversation_id: conversationId,
        user_id: context.userId,
        status: 'pending',
      },
    });

    if (pendingCount >= MAX_PENDING_CONVERSATION_PREVIEWS) {
      throw new ConflictException('Too many pending AI previews exist in this conversation.');
    }
  }

  async createPreview<TInput>(
    context: AiExecutionContextWithManager,
    toolName: AiMutationWriteToolName,
    input: TInput,
  ): Promise<AiMutationPreviewDto> {
    const operation = this.operations.getOperation<TInput>(toolName);
    await this.lockReplacementScope(context, operation, input as Record<string, unknown>);
    await this.assertWriteRights(context, operation, { input });
    await this.assertNotReservedForPerson(context, operation.toolName, (input as { entity_type?: unknown } | null)?.entity_type);
    await this.assertPendingCapacityAvailable(context, context.conversationId ?? null);

    const prepared = await operation.prepareCreatePreview(context, input);
    await this.assertWriteRights(context, operation, { input }, {
      targetEntityType: prepared.targetEntityType,
      targetId: prepared.targetEntityId,
      mutationInput: prepared.mutationInput,
    });
    await this.assertTargetLineEditable(context, prepared);
    const existing = await this.findEquivalentConversationPreview(context, operation.toolName, prepared);
    if (existing) {
      return this.presentCard(context, existing);
    }
    await this.assertNoOtherPendingDelete(context, operation.toolName, prepared);

    const preview = await this.savePendingPreview(context, operation.toolName, prepared);
    await this.expireReplacedPreviews(context, operation, preview);

    return this.presentCard(context, preview);
  }

  /** A new pending preview of the person in the conversation, alive for `PREVIEW_TTL_MS`. */
  private savePendingPreview(
    context: AiExecutionContextWithManager,
    toolName: string,
    prepared: AiPreparedMutationPreview,
  ): Promise<AiMutationPreview> {
    const repo = this.getRepo(context.manager);
    const now = new Date();
    return repo.save(repo.create({
      tenant_id: context.tenantId,
      conversation_id: context.conversationId ?? null,
      user_id: context.userId,
      tool_name: toolName,
      target_entity_type: prepared.targetEntityType,
      target_entity_id: prepared.targetEntityId,
      mutation_input: prepared.mutationInput,
      current_values: prepared.currentValues,
      status: 'pending',
      approved_at: null,
      rejected_at: null,
      executed_at: null,
      expires_at: new Date(now.getTime() + PREVIEW_TTL_MS),
      error_message: null,
      created_at: now,
    }));
  }

  /**
   * The previews of one scope in a conversation (an import's attached file) take turns until the
   * transaction ends: a new card from the model and a choice of the person on the pending card
   * (another tab) never both leave a card pending. Taken first, before any row lock of a preview.
   */
  private async lockReplacementScope<TInput>(
    context: AiExecutionContextWithManager,
    operation: AiMutationOperation<TInput>,
    input: Record<string, unknown> | null | undefined,
  ): Promise<void> {
    if (!context.conversationId || !operation.replacesPendingPreview || !operation.replacementScope) return;
    const scope = operation.replacementScope(input ?? {});
    if (!scope) return;
    await context.manager.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [`ai-preview-replacement:${context.tenantId}:${context.conversationId}:${operation.toolName}:${scope}`],
    );
  }

  /** Expires the person's pending previews in the conversation that `preview` replaces (a new mapping of the same file). */
  private async expireReplacedPreviews<TInput>(
    context: AiExecutionContextWithManager,
    operation: AiMutationOperation<TInput>,
    preview: AiMutationPreview,
  ): Promise<void> {
    if (!context.conversationId || !operation.replacesPendingPreview) {
      return;
    }
    const repo = this.getRepo(context.manager);
    const pending = await repo.find({
      where: {
        tenant_id: context.tenantId,
        conversation_id: context.conversationId,
        user_id: context.userId,
        tool_name: operation.toolName,
        status: 'pending',
      },
    });
    const replaced = pending
      .filter((candidate) => candidate.id !== preview.id && operation.replacesPendingPreview!(candidate, preview))
      .map((candidate) => candidate.id);
    if (replaced.length > 0) {
      await repo.update({ tenant_id: context.tenantId, id: In(replaced), status: 'pending' }, { status: 'expired' });
    }
  }

  private async createPreviewForPlanStep(
    context: AiExecutionContextWithManager,
    step: AiMutationPlanStep,
    input: Record<string, unknown>,
  ): Promise<AiMutationPreviewDto> {
    const preview = await this.createPreview(
      context,
      step.tool_name as AiMutationWriteToolName,
      input,
    );
    step.preview_id = preview.preview_id;
    if (preview.status === 'executed' || preview.status === 'failed') {
      step.status = preview.status === 'executed' ? 'executed' : 'failed';
      step.error_message = preview.error_message ?? null;
      step.result_entity_type = preview.target.entity_type ?? null;
      step.result_entity_id = preview.target.entity_id ?? null;
      step.result_ref = preview.target.ref ?? null;
      step.result_title = preview.target.title ?? null;
    } else {
      step.status = 'preview_ready';
      step.error_message = null;
    }
    step.updated_at = new Date();
    await this.getPlanStepRepo(context.manager).save(step);
    return preview;
  }

  /**
   * The steps of a tool that must not reach the same records twice in one plan (each preview
   * compares with the state before the plan), as the steps will be saved: identical steps count
   * once. Checked before anything is written; the other tools are not concerned.
   */
  private async assertPlanStepsDisjoint(
    context: AiExecutionContextWithManager,
    operations: AiMutationPlanOperationInput[],
  ): Promise<void> {
    const byTool = new Map<string, Map<string, Record<string, unknown>>>();
    for (const operation of operations) {
      const normalized = normalizePlanOperationForCompatibility(
        String(operation?.tool_name || '').trim(),
        this.clonePlanInput(operation?.input ?? {}),
      );
      if (!this.operations.isSupportedToolName(normalized.toolName)) continue;
      if (!this.operations.getOperation(normalized.toolName).assertPlanStepsDisjoint) continue;
      const inputs = byTool.get(normalized.toolName) ?? new Map<string, Record<string, unknown>>();
      inputs.set(stableStringify(normalized.input), normalized.input);
      byTool.set(normalized.toolName, inputs);
    }
    for (const [toolName, inputs] of byTool) {
      if (inputs.size < 2) continue;
      await this.operations.getOperation(toolName).assertPlanStepsDisjoint!(context, Array.from(inputs.values()));
    }
  }

  async createMutationPlan(
    context: AiExecutionContextWithManager,
    input: AiMutationPlanInput,
  ): Promise<AiMutationPlanPrepareResultDto> {
    const operations = Array.isArray(input.operations) ? input.operations : [];
    if (operations.length === 0) {
      throw new BadRequestException('Mutation plan requires at least one operation.');
    }
    if (operations.length > MAX_PENDING_CONVERSATION_PREVIEWS) {
      throw new BadRequestException('Mutation plan contains too many operations.');
    }
    if (operations.some((operation) => String(operation?.tool_name || '').trim() === 'delete_record')) {
      throw new BadRequestException('delete_record prepares one record at a time and cannot be part of a mutation plan.');
    }
    if (operations.some((operation) => AI_BULK_EDIT_TOOLS.has(String(operation?.tool_name || '').trim()))) {
      throw new BadRequestException(BULK_EDIT_PLAN_REFUSAL);
    }

    await this.assertPlanStepsDisjoint(context, operations);

    const expectedRefs = normalizeTargetRefs(input.expected_target_refs);
    const expectedCount = normalizeExpectedTargetCount(input.expected_target_count, expectedRefs);
    const explicitExclusions = normalizeExplicitExclusions(input.explicit_exclusions);
    const excludedRefSet = new Set(explicitExclusions.map((exclusion) => exclusion.ref));
    const targetSetLabel = input.target_set_label ? String(input.target_set_label).trim() || null : null;

    const planRepo = this.getPlanRepo(context.manager);
    const stepRepo = this.getPlanStepRepo(context.manager);
    const now = new Date();
    const plan = await planRepo.save(planRepo.create({
      tenant_id: context.tenantId,
      conversation_id: context.conversationId ?? null,
      user_id: context.userId,
      summary: input.summary ? String(input.summary).trim() || null : null,
      status: 'active',
      created_at: now,
      updated_at: now,
    }));

    const seenKeys = new Set<string>();
    const keyAliases = new Map<string, string>();
    const operationSignatures = new Map<string, string>();
    const steps: AiMutationPlanStep[] = [];
    for (let index = 0; index < operations.length; index++) {
      const operation = operations[index];
      const fallbackKey = `step_${index + 1}`;
      const rawStepKey = this.normalizePlanStepKey(operation.operation_id, fallbackKey);
      let stepKey = rawStepKey;
      if (seenKeys.has(stepKey)) {
        stepKey = `${stepKey}_${index + 1}`;
      }

      const rawToolName = String(operation.tool_name || '').trim();
      const dependsOn = Array.isArray(operation.depends_on)
        ? operation.depends_on
          .map((value) => this.normalizePlanStepKey(value, ''))
          .filter(Boolean)
          .map((value) => keyAliases.get(value) ?? value)
        : [];
      let stepInput = this.clonePlanInput(operation.input ?? {});
      const normalizedOperation = normalizePlanOperationForCompatibility(rawToolName, stepInput);
      const toolName = normalizedOperation.toolName;
      stepInput = normalizedOperation.input;
      const operationSignature = this.planOperationSignature(toolName, stepInput, dependsOn);
      const existingStepKey = operationSignatures.get(operationSignature);
      if (existingStepKey) {
        keyAliases.set(rawStepKey, existingStepKey);
        continue;
      }

      seenKeys.add(stepKey);
      operationSignatures.set(operationSignature, stepKey);
      // A column mapping is called on its own: its tool keeps the card's file cells from the model,
      // a plan's output would not (`MODEL_HIDDEN_OUTPUT_FIELDS`).
      const standalone = toolName === 'prepare_import_mapping';
      const supported = this.operations.isSupportedToolName(toolName) && !standalone;
      const step = await stepRepo.save(stepRepo.create({
        tenant_id: context.tenantId,
        conversation_id: context.conversationId ?? null,
        user_id: context.userId,
        plan_id: plan.id,
        step_key: stepKey,
        label: operation.label ? String(operation.label).trim() || null : null,
        tool_name: toolName,
        input: stepInput,
        depends_on: dependsOn,
        preview_id: null,
        status: supported ? 'waiting_dependency' : 'failed',
        error_message: supported ? null : standalone
          ? 'prepare_import_mapping is called on its own, outside a plan.'
          : `Unsupported mutation tool ${toolName}.`,
        created_at: now,
        updated_at: now,
      }));
      steps.push(step);
    }

    const previews: AiMutationPreviewDto[] = [];
    const errors: AiMutationPlanPrepareResultDto['errors'] = [];
    const knownStepKeys = new Set(steps.map((step) => step.step_key));

    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      if (step.status === 'failed') {
        errors.push({
          index,
          step_key: step.step_key,
          label: step.label ?? null,
          tool_name: step.tool_name,
          ref: planStepTargetRef(step),
          message: step.error_message || 'Step failed.',
        });
        continue;
      }
      const unknownDependency = step.depends_on.find((dependency) => !knownStepKeys.has(dependency));
      if (unknownDependency) {
        step.status = 'failed';
        step.error_message = `Unknown dependency ${unknownDependency}.`;
        step.updated_at = new Date();
        await stepRepo.save(step);
        errors.push({
          index,
          step_key: step.step_key,
          label: step.label ?? null,
          tool_name: step.tool_name,
          ref: planStepTargetRef(step),
          message: step.error_message,
        });
        continue;
      }
      if (step.depends_on.length > 0) {
        continue;
      }
      try {
        const preview = await this.createPreviewForPlanStep(context, step, step.input);
        if (step.status === 'executed') {
          previews.push(...await this.advanceMutationPlanFromExecutedStep(context, step));
        } else {
          previews.push(preview);
        }
      } catch (error: any) {
        step.status = 'failed';
        step.error_message = dataAccessRefusalMessage(error) ?? (error?.message || 'Preview creation failed.');
        step.updated_at = new Date();
        await stepRepo.save(step);
        errors.push({
          index,
          step_key: step.step_key,
          label: step.label ?? null,
          tool_name: step.tool_name,
          ref: planStepTargetRef(step),
          message: step.error_message || 'Preview creation failed.',
        });
      }
    }

    const blockedSteps = await this.blockWaitingStepsWithFailedDependencies(context, plan.id);
    for (const blocked of blockedSteps) {
      const index = steps.findIndex((step) => step.step_key === blocked.step_key);
      errors.push({
        index: index >= 0 ? index : 0,
        step_key: blocked.step_key,
        label: blocked.label ?? null,
        tool_name: blocked.tool_name,
        ref: planStepTargetRef(blocked),
        message: blocked.error_message || 'Step was blocked by a failed dependency.',
      });
    }

    const savedSteps = await stepRepo.find({
      where: {
        tenant_id: context.tenantId,
        plan_id: plan.id,
      },
      order: { created_at: 'ASC' },
    });
    await this.updatePlanStatus(context.manager, plan);
    const deferred = savedSteps.filter((step) => step.status === 'waiting_dependency');
    const failed = savedSteps.filter((step) => step.status === 'failed' || step.status === 'blocked').length;
    const coveredRefs = normalizeTargetRefs(previews.map((preview) => preview.target.ref));
    const coveredRefSet = new Set(coveredRefs);
    const failedRefs = normalizeTargetRefs(
      savedSteps
        .filter((step) => step.status === 'failed' || step.status === 'blocked')
        .map((step) => planStepTargetRef(step)),
    );
    const failedRefSet = new Set(failedRefs);
    const missingRefs = expectedRefs.filter((ref) =>
      !coveredRefSet.has(ref)
      && !failedRefSet.has(ref)
      && !excludedRefSet.has(ref),
    );
    const countHandled = previews.length + failed + explicitExclusions.length;
    const countIncomplete = expectedCount != null && countHandled < expectedCount;
    const targetSetComplete = missingRefs.length === 0 && !countIncomplete;
    return {
      plan: this.toPlanDto(plan, savedSteps),
      previews,
      errors,
      deferred: deferred.map((step) => this.toPlanStepDto(step)),
      total: savedSteps.length,
      created: previews.length,
      failed,
      deferred_count: deferred.length,
      target_set_label: targetSetLabel,
      expected_count: expectedCount,
      expected_refs: expectedRefs,
      covered_refs: coveredRefs,
      missing_refs: missingRefs,
      excluded: explicitExclusions,
      complete: failed === 0 && deferred.length === 0 && targetSetComplete,
    };
  }

  async getPreviewForUser(
    context: AiExecutionContextWithManager,
    previewId: string,
  ): Promise<AiMutationPreview> {
    const preview = await this.getRepo(context.manager).findOne({
      where: {
        id: previewId,
        tenant_id: context.tenantId,
        user_id: context.userId,
      },
    });

    if (!preview) {
      throw new NotFoundException('AI preview not found.');
    }

    if (!this.operations.isSupportedToolName(preview.tool_name)) {
      throw new BadRequestException('Unsupported preview type.');
    }

    return preview;
  }

  /**
   * The preview, read again under its row lock after a first read that
   * checks it is the user's: two approvals of one preview, or an approval and
   * a rejection, take turns, and the second finds it no longer pending, so it
   * never executes twice (plan planning/perf-scale, lot 3B, Annexe A #24).
   * FOR NO KEY UPDATE: the preview's key never changes, and the rows that
   * reference it (plan steps, action requests) need not wait. The lock is
   * taken before the execution's own locks (a budget line, then its version)
   * and held until the request ends.
   */
  private async lockPreviewForUser(
    context: AiExecutionContextWithManager,
    previewId: string,
  ): Promise<AiMutationPreview> {
    const preview = await this.getPreviewForUser(context, previewId);
    await context.manager.query(
      'SELECT id FROM ai_mutation_previews WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE',
      [context.tenantId, preview.id],
    );
    return this.getPreviewForUser(context, previewId);
  }

  /**
   * A batch locks all its previews first, in id order, then runs them in the
   * order given: two batches that share previews never each hold one while
   * waiting for the other (each run also locks budget lines, after its
   * preview). Ids that are not the user's previews (or not ids) are left to
   * the per-preview read, which refuses them as before.
   */
  private async lockPreviewsInIdOrder(context: AiExecutionContextWithManager, previewIds: string[]): Promise<void> {
    const ids = previewIds.filter((id) => UUID_RE.test(id));
    if (ids.length < 2) return;
    await context.manager.query(
      `SELECT id FROM ai_mutation_previews
        WHERE tenant_id = $1 AND user_id = $2 AND id = ANY($3::uuid[])
        ORDER BY id
          FOR NO KEY UPDATE`,
      [context.tenantId, context.userId, ids],
    );
  }

  private async markPlanStepsFromExecutedPreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiMutationPlanStep[]> {
    const stepRepo = this.getPlanStepRepo(context.manager);
    const steps = await stepRepo.find({
      where: {
        tenant_id: context.tenantId,
        preview_id: preview.id,
        user_id: context.userId,
      },
    });

    const dto = this.toPreviewDto(preview, await this.languageOf(context));
    const updatedSteps: AiMutationPlanStep[] = [];
    for (const step of steps) {
      step.status = preview.status === 'executed' ? 'executed' : 'failed';
      step.error_message = preview.error_message ?? null;
      step.result_entity_type = dto.target.entity_type ?? preview.target_entity_type ?? null;
      step.result_entity_id = dto.target.entity_id ?? preview.target_entity_id ?? null;
      step.result_ref = dto.target.ref ?? null;
      step.result_title = dto.target.title ?? null;
      step.updated_at = new Date();
      updatedSteps.push(await stepRepo.save(step));
    }
    return updatedSteps;
  }

  private async blockPlanDependents(
    context: AiExecutionContextWithManager,
    planId: string,
    dependencyKey: string,
    reason: string,
  ): Promise<void> {
    const stepRepo = this.getPlanStepRepo(context.manager);
    const steps = await stepRepo.find({
      where: {
        tenant_id: context.tenantId,
        plan_id: planId,
      },
    });
    for (const step of steps) {
      if (step.status !== 'waiting_dependency') continue;
      if (!Array.isArray(step.depends_on) || !step.depends_on.includes(dependencyKey)) continue;
      step.status = 'blocked';
      step.error_message = reason;
      step.updated_at = new Date();
      await stepRepo.save(step);
      await this.blockPlanDependents(context, planId, step.step_key, reason);
    }
  }

  private async blockWaitingStepsWithFailedDependencies(
    context: AiExecutionContextWithManager,
    planId: string,
  ): Promise<AiMutationPlanStep[]> {
    const stepRepo = this.getPlanStepRepo(context.manager);
    const blockedSteps: AiMutationPlanStep[] = [];
    let progressed = true;
    while (progressed) {
      progressed = false;
      const steps = await stepRepo.find({
        where: {
          tenant_id: context.tenantId,
          plan_id: planId,
        },
      });
      const failedKeys = new Set(steps
        .filter((step) => step.status === 'failed' || step.status === 'blocked')
        .map((step) => step.step_key));
      for (const step of steps) {
        if (step.status !== 'waiting_dependency') continue;
        const failedDependency = step.depends_on.find((dependency) => failedKeys.has(dependency));
        if (!failedDependency) continue;
        step.status = 'blocked';
        step.error_message = `Dependency ${failedDependency} did not execute.`;
        step.updated_at = new Date();
        await stepRepo.save(step);
        blockedSteps.push(step);
        progressed = true;
      }
    }
    return blockedSteps;
  }

  private async advanceMutationPlanFromExecutedStep(
    context: AiExecutionContextWithManager,
    executedStep: AiMutationPlanStep,
  ): Promise<AiMutationPreviewDto[]> {
    const planRepo = this.getPlanRepo(context.manager);
    const stepRepo = this.getPlanStepRepo(context.manager);
    const plan = await planRepo.findOne({
      where: {
        id: executedStep.plan_id,
        tenant_id: context.tenantId,
        user_id: context.userId,
      },
    });
    if (!plan) {
      return [];
    }

    if (executedStep.status !== 'executed') {
      await this.blockPlanDependents(
        context,
        executedStep.plan_id,
        executedStep.step_key,
        executedStep.error_message || 'A dependency did not execute.',
      );
      await this.updatePlanStatus(context.manager, plan);
      return [];
    }

    const createdPreviews: AiMutationPreviewDto[] = [];
    let progressed = true;
    while (progressed) {
      progressed = false;
      const steps = await stepRepo.find({
        where: {
          tenant_id: context.tenantId,
          plan_id: executedStep.plan_id,
        },
        order: { created_at: 'ASC' },
      });
      const dependencyValues = this.buildDependencyValues(steps);
      const executedKeys = new Set(steps
        .filter((step) => step.status === 'executed')
        .map((step) => step.step_key));
      const failedKeys = new Set(steps
        .filter((step) => step.status === 'failed' || step.status === 'blocked')
        .map((step) => step.step_key));

      for (const step of steps) {
        if (step.status !== 'waiting_dependency') continue;
        const failedDependency = step.depends_on.find((dependency) => failedKeys.has(dependency));
        if (failedDependency) {
          step.status = 'blocked';
          step.error_message = `Dependency ${failedDependency} did not execute.`;
          step.updated_at = new Date();
          await stepRepo.save(step);
          progressed = true;
          continue;
        }
        if (!step.depends_on.every((dependency) => executedKeys.has(dependency))) {
          continue;
        }
        try {
          const resolvedInput = this.applyPlanPlaceholders(step.input, dependencyValues) as Record<string, unknown>;
          createdPreviews.push(await this.createPreviewForPlanStep(context, step, resolvedInput));
          progressed = true;
        } catch (error: any) {
          step.status = 'failed';
          step.error_message = dataAccessRefusalMessage(error) ?? (error?.message || 'Preview creation failed.');
          step.updated_at = new Date();
          await stepRepo.save(step);
          progressed = true;
        }
      }
    }

    await this.updatePlanStatus(context.manager, plan);
    return createdPreviews;
  }

  private async advanceMutationPlanAfterPreview(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
  ): Promise<AiMutationPreviewDto[]> {
    const executedSteps = await this.markPlanStepsFromExecutedPreview(context, preview);
    const previewsById = new Map<string, AiMutationPreviewDto>();
    for (const executedStep of executedSteps) {
      const followUps = await this.advanceMutationPlanFromExecutedStep(context, executedStep);
      for (const followUp of followUps) {
        previewsById.set(followUp.preview_id, followUp);
      }
    }
    return Array.from(previewsById.values());
  }

  private async executePreviewInternal(
    context: AiExecutionContextWithManager,
    preview: AiMutationPreview,
    followUpPreviews?: AiMutationPreviewDto[],
  ): Promise<AiMutationPreview> {
    const repo = this.getRepo(context.manager);
    const operation = this.operations.getOperation(preview.tool_name);
    const originalTargetEntityId = preview.target_entity_id;
    const originalCurrentValues = cloneJsonRecord(preview.current_values);
    const queryRunner = context.manager.queryRunner;
    const useSavepoint = queryRunner?.isTransactionActive === true;

    try {
      if (useSavepoint) {
        await queryRunner.query(`SAVEPOINT ${EXECUTION_SAVEPOINT_NAME}`);
      }
      await operation.executePreview(context, preview);
      preview.status = 'executed';
      preview.approved_at = new Date();
      preview.executed_at = new Date();
      preview.error_message = null;
      const saved = await repo.save(preview);
      const followUps = await this.advanceMutationPlanAfterPreview(context, saved);
      if (followUpPreviews) {
        followUpPreviews.push(...followUps);
      }
      return saved;
    } catch (error: any) {
      if (useSavepoint) {
        await queryRunner.query(`ROLLBACK TO SAVEPOINT ${EXECUTION_SAVEPOINT_NAME}`);
        // What the operation still writes once its own writes are undone (a relation's record
        // marked by the other end while the approval held it is dated).
        await runAfterExecutionRollback(error, context.manager);
        preview.target_entity_id = originalTargetEntityId;
        preview.current_values = originalCurrentValues;
        // The data was held by another operation (a lock wait that ran out, a deadlock, a
        // statement cut short): everything it ran is rolled back to the savepoint, so the
        // preview stays pending and can be approved again, with a plain message instead of
        // the database's. Its plan does not move.
        const transient = mapDatabaseError(error);
        if ((transient && (transient.code === 'busy' || transient.code === 'retry')) || error instanceof AiPreviewExecutionRetry) {
          preview.error_message = PREVIEW_DATA_BUSY_MESSAGE;
          return repo.save(preview);
        }
        // Another budget operation of the workspace held its lock (a column copy, an import, a
        // change in bulk on the screen): nothing was written, the card stays to approve.
        if (isBudgetOperationRunning(error)) {
          preview.error_message = PREVIEW_BUDGET_OPERATION_RUNNING_MESSAGE;
          return repo.save(preview);
        }
      }
      // What the operation refused, kept on the card once its writes are undone.
      if (error instanceof AiPreviewExecutionRefusal) preview.current_values = { ...(preview.current_values ?? {}), ...error.kept };
      preview.status = 'failed';
      preview.approved_at = new Date();
      // A document written by someone else meanwhile: said in the person's words, never the API's; so is
      // a change only a preview makes (an interface's route, the environment of a deployment its interfaces use).
      preview.error_message = isDocumentRevisionConflict(error)
        ? PREVIEW_DOCUMENT_CHANGED_MESSAGE
        : interfacePreviewRequiredMessage(error) ?? dataAccessRefusalMessage(error) ?? (error?.message || 'Preview execution failed.');
      const saved = await repo.save(preview);
      const followUps = await this.advanceMutationPlanAfterPreview(context, saved);
      if (followUpPreviews) {
        followUpPreviews.push(...followUps);
      }
      return saved;
    }
  }

  /**
   * The person's choices on an import card (lot I1 of 26.11.9: a match undone, the "Create missing
   * suppliers" box; lot I3: a match undone on the card of any import): a new card of the same file
   * and mapping with the choices, its check run again.
   * The card is locked as an approval locks it: a card approved, rejected or expired first, or
   * another person's, is refused; once replaced, the card no longer approves. The new card names the
   * card shown in the conversation (`replaces_preview_id`), which the conversation draws in its place.
   * `mutation_input` is never changed in place: the action's fingerprint is taken on it at creation.
   */
  async replaceImportChoices(
    context: AiExecutionContextWithManager,
    previewId: string,
    choices: unknown[],
  ): Promise<AiMutationPreviewDto> {
    // The file's turn first, as a new card from the model takes it, then the card's row lock.
    const shown = await this.getPreviewForUser(context, previewId);
    if (shown.tool_name === 'prepare_import_mapping' && shown.conversation_id === (context.conversationId ?? null)) {
      await this.lockReplacementScope(context, this.operations.getOperation('prepare_import_mapping'), shown.mutation_input);
    }
    const preview = await this.lockPreviewForUser(context, previewId);
    if (preview.tool_name !== 'prepare_import_mapping' || preview.conversation_id !== (context.conversationId ?? null)) {
      throw new NotFoundException('AI preview not found.');
    }
    const input = (preview.mutation_input ?? {}) as Record<string, unknown>;
    // Another import's card takes the matches the person undoes (lot I3 of 26.11.9), and the applications'
    // card the choices for the rows that look like an application; the other choices are the budget file's.
    const lookalikes = input.entity_type === 'applications';
    const taken = choices.every((choice) => {
      const kind = (choice as { kind?: unknown } | null)?.kind;
      return kind === 'unmatch' || (lookalikes && (kind === 'lookalike' || kind === 'lookalikes'));
    });
    if (input.entity_type !== 'budget_lines' && !taken) {
      throw new BadRequestException('Only the card of a budget file takes these choices.');
    }
    if (preview.status !== 'pending' || preview.expires_at.getTime() < Date.now()) {
      throw new ConflictException('This card can no longer be changed: ask for a new one.');
    }
    const root = typeof preview.current_values?.replaces_preview_id === 'string'
      ? preview.current_values.replaces_preview_id as string
      : preview.id;
    // Expired first: the pending cards of the conversation stay within their number.
    await this.getRepo(context.manager).update({ tenant_id: context.tenantId, id: preview.id, status: 'pending' }, { status: 'expired' });
    // The model's assumptions were written for the card it prepared, before the person's choice: the
    // new card has none (lot I6a of 26.12.1), even once the choices are back to that card's.
    const created = await this.createPreview(context, 'prepare_import_mapping', {
      entity_type: input.entity_type,
      attachment_id: input.attachment_id,
      columns: input.columns,
      assumptions: [],
      ...(Array.isArray(input.left_aside) && input.left_aside.length > 0 ? { left_aside: input.left_aside } : {}),
      // The zone the card read the file's times in (lot I6c of 26.12.1).
      ...(typeof input.time_zone === 'string' ? { time_zone: input.time_zone } : {}),
      choices,
    });
    if (created.status !== 'pending' || created.preview_id === preview.id) {
      throw new ConflictException('This file was already imported with these choices.');
    }
    await context.manager.query(
      `UPDATE ai_mutation_previews
          SET current_values = coalesce(current_values, '{}'::jsonb) || jsonb_build_object('replaces_preview_id', $3::text)
        WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, created.preview_id, root],
    );
    return { ...created, replaces_preview_id: root };
  }

  /**
   * The records the person leaves out of a card of a change in bulk (lot K2e of 26.12.1): `excluded`,
   * the whole list of the ids left out (each one listed by the card), recounted by the operation from
   * the card's stored selection and change, without the model. The new card replaces this one as an
   * import card's choices do (`replaceImportChoices`): the card locked, the person's and the
   * conversation's, pending and alive, the rights of the write checked again; this one expires, the
   * new one names the chain's first card (`replaces_preview_id`). The ids left out are in the new
   * card's `mutation_input`, which the write reads; the stored card and its fingerprint hold the write
   * to the count.
   */
  async replaceBulkExclusions(
    context: AiExecutionContextWithManager,
    previewId: string,
    excluded: string[],
  ): Promise<AiMutationPreviewDto> {
    const preview = await this.lockPreviewForUser(context, previewId);
    if (!AI_BULK_EDIT_TOOLS.has(preview.tool_name) || preview.conversation_id !== (context.conversationId ?? null)) {
      throw new NotFoundException('AI preview not found.');
    }
    const operation = this.operations.getOperation(preview.tool_name);
    if (!operation.prepareExclusions) throw new NotFoundException('AI preview not found.');
    await this.assertWriteRights(context, operation, { preview });
    await this.assertNotReservedForPerson(context, preview.tool_name, preview.target_entity_type);
    if (preview.status !== 'pending' || preview.expires_at.getTime() < Date.now()) {
      throw new ConflictException('This card can no longer be changed: ask for a new one.');
    }
    await this.assertPreviewWriteRights(context, operation, preview);
    const prepared = await operation.prepareExclusions(context, preview, excluded);
    await this.assertWriteRights(context, operation, { preview }, {
      targetEntityType: prepared.targetEntityType,
      targetId: prepared.targetEntityId,
      mutationInput: prepared.mutationInput,
    });
    await this.assertTargetLineEditable(context, prepared);
    const root = typeof preview.current_values?.replaces_preview_id === 'string'
      ? preview.current_values.replaces_preview_id as string
      : preview.id;
    // Expired first: the pending cards of the conversation stay within their number.
    await this.getRepo(context.manager).update({ tenant_id: context.tenantId, id: preview.id, status: 'pending' }, { status: 'expired' });
    const created = await this.savePendingPreview(context, preview.tool_name, {
      ...prepared,
      currentValues: { ...(prepared.currentValues ?? {}), replaces_preview_id: root },
    });
    return this.toPreviewDto(created, await this.languageOf(context));
  }

  async executePreview(
    context: AiExecutionContextWithManager,
    previewId: string,
  ): Promise<AiMutationPreviewDto> {
    return this.presentCard(context, await this.executeStoredPreview(context, previewId));
  }

  private async executeStoredPreview(
    context: AiExecutionContextWithManager,
    previewId: string,
  ): Promise<AiMutationPreview> {
    const preview = await this.lockPreviewForUser(context, previewId);
    const operation = this.operations.getOperation(preview.tool_name);
    await this.assertWriteRights(context, operation, { preview });
    await this.assertNotReservedForPerson(context, preview.tool_name, preview.target_entity_type);
    this.assertConversationScope(preview, context.conversationId ?? null);

    if (preview.status !== 'pending') {
      return preview;
    }

    if (preview.expires_at.getTime() < Date.now()) {
      preview.status = 'expired';
      preview.error_message = PREVIEW_EXPIRED_MESSAGE;
      return this.getRepo(context.manager).save(preview);
    }

    await this.assertPreviewWriteRights(context, operation, preview);
    const refused = await this.refuseApproval(context, operation, preview);
    return refused ?? this.executePreviewInternal(context, preview);
  }

  /**
   * A pending preview its operation refuses to approve as it stands (an import with nothing to
   * import): nothing runs, the preview stays pending with the reason, and a choice on its card may
   * still make it approvable. Null when the approval may go on.
   */
  private async refuseApproval(
    context: AiExecutionContextWithManager,
    operation: AiMutationOperation,
    preview: AiMutationPreview,
  ): Promise<AiMutationPreview | null> {
    const reason = operation.approvalRefusal?.(preview) ?? null;
    if (!reason) return null;
    preview.error_message = reason;
    return this.getRepo(context.manager).save(preview);
  }

  private normalizePreviewIds(previewIds: string[]): string[] {
    const ids = previewIds
      .map((id) => String(id || '').trim())
      .filter((id) => id.length > 0);
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('At least one AI preview id is required.');
    }
    if (uniqueIds.length > MAX_PENDING_CONVERSATION_PREVIEWS) {
      throw new BadRequestException('Too many AI previews were selected.');
    }
    return uniqueIds;
  }

  async executePreviews(
    context: AiExecutionContextWithManager,
    previewIds: string[],
  ): Promise<AiMutationPreviewDto[]> {
    const results: AiMutationPreview[] = [];
    const ids = this.normalizePreviewIds(previewIds);
    await this.lockPreviewsInIdOrder(context, ids);
    for (const previewId of ids) {
      results.push(await this.executeStoredPreview(context, previewId));
    }
    return this.presentCards(context, results);
  }

  async executePreviewsWithFollowUps(
    context: AiExecutionContextWithManager,
    previewIds: string[],
  ): Promise<{ results: AiMutationPreviewDto[]; followUpPreviews: AiMutationPreviewDto[] }> {
    const results: AiMutationPreview[] = [];
    const followUpPreviews: AiMutationPreviewDto[] = [];
    const ids = this.normalizePreviewIds(previewIds);
    await this.lockPreviewsInIdOrder(context, ids);
    for (const previewId of ids) {
      const preview = await this.lockPreviewForUser(context, previewId);
      const operation = this.operations.getOperation(preview.tool_name);
      await this.assertWriteRights(context, operation, { preview });
      await this.assertNotReservedForPerson(context, preview.tool_name, preview.target_entity_type);
      this.assertConversationScope(preview, context.conversationId ?? null);

      if (preview.status !== 'pending') {
        results.push(preview);
        continue;
      }

      // "Approve all" leaves out a card that cannot be approved as it stands (an import whose check
      // refused the file, or with nothing to import): it is neither run nor failed, and stays pending.
      if (ids.length > 1 && operation.isApprovable?.(preview) === false) {
        continue;
      }

      if (preview.expires_at.getTime() < Date.now()) {
        preview.status = 'expired';
        preview.error_message = PREVIEW_EXPIRED_MESSAGE;
        const saved = await this.getRepo(context.manager).save(preview);
        results.push(saved);
        followUpPreviews.push(...await this.advanceMutationPlanAfterPreview(context, saved));
        continue;
      }

      await this.assertPreviewWriteRights(context, operation, preview);
      const refused = await this.refuseApproval(context, operation, preview);
      if (refused) {
        results.push(refused);
        continue;
      }
      results.push(await this.executePreviewInternal(context, preview, followUpPreviews));
    }
    return { results: await this.presentCards(context, results), followUpPreviews };
  }

  async rejectPreview(context: AiExecutionContextWithManager, previewId: string): Promise<AiMutationPreviewDto> {
    return this.presentCard(context, await this.rejectStoredPreview(context, previewId));
  }

  private async rejectStoredPreview(
    context: AiExecutionContextWithManager,
    previewId: string,
  ): Promise<AiMutationPreview> {
    const repo = this.getRepo(context.manager);
    const preview = await this.lockPreviewForUser(context, previewId);
    const operation = this.operations.getOperation(preview.tool_name);
    await this.assertWriteRights(context, operation, { preview });
    this.assertConversationScope(preview, context.conversationId ?? null);

    if (preview.status === 'pending') {
      if (preview.expires_at.getTime() < Date.now()) {
        preview.status = 'expired';
        preview.error_message = PREVIEW_EXPIRED_MESSAGE;
      } else {
        preview.status = 'rejected';
        preview.rejected_at = new Date();
        preview.error_message = null;
      }
      const saved = await repo.save(preview);
      const steps = await this.markPlanStepsFromExecutedPreview(context, saved);
      for (const step of steps) {
        await this.blockPlanDependents(
          context,
          step.plan_id,
          step.step_key,
          saved.error_message || 'Dependency preview was not approved.',
        );
        const plan = await this.getPlanRepo(context.manager).findOne({
          where: { id: step.plan_id, tenant_id: context.tenantId, user_id: context.userId },
        });
        if (plan) {
          await this.updatePlanStatus(context.manager, plan);
        }
      }
    }

    return preview;
  }

  async rejectPreviews(
    context: AiExecutionContextWithManager,
    previewIds: string[],
  ): Promise<AiMutationPreviewDto[]> {
    const results: AiMutationPreview[] = [];
    const ids = this.normalizePreviewIds(previewIds);
    await this.lockPreviewsInIdOrder(context, ids);
    for (const previewId of ids) {
      results.push(await this.rejectStoredPreview(context, previewId));
    }
    return this.presentCards(context, results);
  }

  async createReversePreview(
    context: AiExecutionContextWithManager,
    previewId: string,
  ): Promise<AiMutationPreviewDto> {
    const original = await this.getPreviewForUser(context, previewId);
    // A change made before the one budget line family has no family to reverse under the current
    // rules: refused with a readable 4xx, never a 500.
    if (this.isLegacyBudgetLinePreview(original) || this.setLegacyAnalyticsCategory(original)) {
      throw new BadRequestException(LEGACY_BUDGET_LINE_UNDO_REFUSAL);
    }
    const operation = this.operations.getOperation(original.tool_name);
    await this.assertWriteRights(context, operation, { preview: original });
    await this.assertNotReservedForPerson(context, original.tool_name, original.target_entity_type);
    this.assertConversationScope(original, context.conversationId ?? null);

    if (original.status !== 'executed') {
      throw new BadRequestException('Only executed previews can be undone.');
    }
    if (!operation.writePreview.reversible || !operation.prepareReversePreview) {
      throw new BadRequestException('Undo is not supported for this preview type.');
    }

    await this.assertPendingCapacityAvailable(context, original.conversation_id ?? null);

    const prepared = await operation.prepareReversePreview(context, original);
    await this.assertWriteRights(context, operation, { preview: original }, {
      targetEntityType: prepared.targetEntityType,
      targetId: prepared.targetEntityId,
      mutationInput: prepared.mutationInput,
    });
    await this.assertTargetLineEditable(context, prepared);
    const repo = this.getRepo(context.manager);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PREVIEW_TTL_MS);

    const preview = await repo.save(repo.create({
      tenant_id: context.tenantId,
      conversation_id: original.conversation_id ?? null,
      user_id: context.userId,
      tool_name: original.tool_name,
      target_entity_type: prepared.targetEntityType,
      target_entity_id: prepared.targetEntityId,
      mutation_input: prepared.mutationInput,
      current_values: prepared.currentValues,
      status: 'pending',
      approved_at: null,
      rejected_at: null,
      executed_at: null,
      expires_at: expiresAt,
      error_message: null,
      created_at: now,
    }));

    return this.presentCard(context, preview);
  }

  async listConversationPreviews(
    context: AiExecutionContextWithManager,
    conversationId: string,
  ): Promise<AiMutationPreviewDto[]> {
    await this.expireStalePreviews(context.manager, context.tenantId, {
      conversationId,
      userId: context.userId,
    });

    const previews = await this.getRepo(context.manager).find({
      where: {
        tenant_id: context.tenantId,
        conversation_id: conversationId,
        user_id: context.userId,
      },
      order: {
        created_at: 'DESC',
      },
      take: MAX_CONVERSATION_PREVIEWS,
    });
    // The newest card of every chain of choices (`replaces_preview_id`) the window misses: the
    // conversation's messages name the chain's first card, and show its newest in its place.
    const shown = new Set(previews.map((preview) => preview.id));
    const newest: Array<{ id: string }> = await context.manager.query(
      `SELECT DISTINCT ON (current_values->>'replaces_preview_id') id
         FROM ai_mutation_previews
        WHERE tenant_id = $1 AND conversation_id = $2 AND user_id = $3
          AND current_values->>'replaces_preview_id' IS NOT NULL
        ORDER BY current_values->>'replaces_preview_id', created_at DESC, id DESC`,
      [context.tenantId, conversationId, context.userId],
    );
    const missing = (Array.isArray(newest) ? newest : []).map((row) => row.id).filter((id) => !shown.has(id));
    const chains = missing.length > 0
      ? await this.getRepo(context.manager).find({ where: { tenant_id: context.tenantId, id: In(missing) } })
      : [];

    return this.presentCards(context, [...chains, ...previews.slice().reverse()]
      .sort((left, right) => left.created_at.getTime() - right.created_at.getTime()));
  }

  async hasExecutedUndoablePreviewInConversation(
    context: AiExecutionContextWithManager,
    conversationId: string | null | undefined,
  ): Promise<boolean> {
    if (!conversationId) {
      return false;
    }

    const undoableToolNames = this.operations.getReversibleToolNames();
    if (undoableToolNames.length === 0) {
      return false;
    }

    const count = await this.getRepo(context.manager).count({
      where: {
        tenant_id: context.tenantId,
        conversation_id: conversationId,
        user_id: context.userId,
        status: 'executed',
        tool_name: In(undoableToolNames),
      },
    });

    return count > 0;
  }
}

/**
 * The page of a card's existing record (`page_url`, by its reference where its page opens by it),
 * so that Kad links the record it is about to change as it does once the change is made.
 */
export function withTargetPage(target: AiMutationPreviewDto['target']): AiMutationPreviewDto['target'] {
  const url = target.entity_id ? entityPageUrl(target.entity_type, target.entity_id, target.ref) : null;
  return url ? { ...target, page_url: url } : target;
}
