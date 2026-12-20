import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { loadAnalyticsAxes } from '../../../analytics/analytics-axes.util';
import { loadLinkedValuesCatalog, type LinkedFieldRule } from '../../../analytics/linked-values';
import { BULK_MAX_ROWS } from '../../../common/bulk-edit/bulk-edit';
import type { LinkedAlignResult } from '../../../spend/budget-line-linked-align';
import { BudgetLinesService } from '../../../spend/budget-lines.service';
import { analyticsDimensionByReference } from '../../ai-analytics-dimensions-context';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  BUDGET_LINE_BULK_FIELD_LABELS,
  LINKED_ALIGN_CARD_LABEL,
  bulkEditCardTitleText,
  bulkEditTitleText,
  linkedAlignActionText,
  linkedAlignCardText,
} from '../../ai-bulk-edit-texts';
import { AiWriteLanguage, previewSummaryText } from '../../ai-write-texts';
import { AiExecutionContextWithManager, AiLinesByOutcomeDto } from '../../ai.types';
import { aiBudgetListAccess } from '../../query/ai-budget-list-access.util';
import type { AiFilterValue } from '../../query/ai-filter.types';
import { AI_BULK_FILTER_VALUE, withAiBulkEditWaits } from '../ai-bulk-edit';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';
import { BUDGET_LINE_BULK_FILTER_FIELDS, BulkUpdateBudgetLinesAiMutationOperation, type StoredFilterPart } from './bulk-update-budget-lines.ai-mutation-operation';

/**
 * Kad's "Align linked values" of the budget lines list (lot B5 of 26.12.2), under a card the
 * person approves: the linked fields of the lines (run or build, a dimension filled by another one)
 * take the value their linked values expect, written even over a value held. The same lines as the
 * change in bulk (a filter of the list or references, `bulk_update_budget_lines` resolves both), the
 * same linked fields to choose (all of them when none is named). The card's count is the screen's
 * dry run (`BudgetLinesService.alignLinkedValues`) under the person's access; it counts per field the
 * lines that change, and the lines left with their reasons. The approval plays the write with the
 * count's `as_of`, `expected_rows` and fingerprint: lines that would take another value than counted
 * refuse it whole. No undo, as the screen; each line's one audit row says "by Kad".
 */

const TOOL = 'align_budget_lines_linked_values';
/** The change's key on the card; the frontend labels it (`ai:previewCard.fields.budget_line_linked_align`). */
const CARD_FIELD = 'budget_line_linked_align';
const RUN_BUILD_NAMES = new Set(['run_build', 'run or build', 'run ou build', 'run oder build', 'run o build']);
const ACCEPTED_FILTERS = `${BUDGET_LINE_BULK_FILTER_FIELDS.join(', ')}, and analytics:<code> for another dimension`;
/** The references of each outcome the model may name (`lines_by_outcome`): the first ones, in the order of the list. */
export const LINES_BY_OUTCOME_LIMIT = 20;

/**
 * The answer around the card. Unlike the change in bulk (`BULK_EDIT_ANSWER`), this card has no box
 * per line: it is approved or refused as a whole, so the answer never offers to leave a line out.
 * Which lines change is known from the count only (browser pass of lot B5: the model, given counts
 * alone, named the lines of a supplier and swapped the one without change with one that changes):
 * the result names them, and the answer names no other.
 */
export const LINKED_ALIGN_ANSWER = 'The result names the lines of the count in `lines_by_outcome`: `changing` (the lines that change), '
  + '`without_change` (the lines that stay as they are: some hold no value with a linked value for the fields) and `left` (with the reason), '
  + `the first ${LINES_BY_OUTCOME_LIMIT} of each, and \`*_not_listed\` counts the others. `
  + 'The answer names a line only when it is in these lists, under the outcome they give it; it never works out from another read which lines change, '
  + 'and beyond the lists it gives the card\'s counts. It says of the `without_change` lines that they are without change, in the person\'s language, never that they are aligned already. '
  + 'The card counts the lines per field: it shows no value before or after, and the answer never says it does '
  + '(the line by line detail is in "Align linked values" of the budget lines list). '
  + 'One or two sentences, no table: the fields aligned, the number of lines that change, the ones left out and why. '
  + 'The card is approved or refused as a whole (no line can be left out of it: to leave lines out, describe the lines again).';

/** The references of a count by outcome, bounded (`LINES_BY_OUTCOME_LIMIT`). */
export function linesByOutcome(dry: LinkedAlignResult): AiLinesByOutcomeDto {
  const first = <T>(items: T[]) => items.slice(0, LINES_BY_OUTCOME_LIMIT);
  const more = (items: unknown[]) => Math.max(0, items.length - LINES_BY_OUTCOME_LIMIT);
  const changing = dry.lines ?? [];
  const kept = dry.unchanged_lines ?? [];
  const left = dry.left ?? [];
  return {
    changing: first(changing).map((line) => line.ref),
    changing_not_listed: more(changing),
    without_change: first(kept).map((line) => line.ref),
    without_change_not_listed: more(kept),
    left: first(left).map((line) => ({ ref: line.ref, reason: line.reason })),
    left_not_listed: more(left),
  };
}

export const AlignBudgetLinesLinkedValuesInputSchema = z.object({
  fields: z.array(z.string().trim().min(1).max(200)).min(1).max(50).optional()
    .describe('The linked fields to align: run_build, or the dimension a linked value fills, by its code or name. Use analytics:<code> to disambiguate after asking. Omit to align every linked field.'),
  rows: z.array(z.string().trim().min(1).max(40)).min(1).max(BULK_MAX_ROWS).optional()
    .describe('The lines by reference (BL-12). Give rows or filters, not both.'),
  filters: z.record(z.string(), AI_BULK_FILTER_VALUE).optional()
    .describe(`The lines described by the query_entities filters of budget_lines, as the list filters them: ${ACCEPTED_FILTERS}. Give rows or filters, not both.`),
}).strict().refine((value) => (value.rows !== undefined) !== (value.filters !== undefined), {
  message: 'Give the lines by reference (rows) or the budget lines filters (filters), one of the two.',
});

type AlignInput = z.infer<typeof AlignBudgetLinesLinkedValuesInputSchema>;

/** A linked field as the card stores it: its id and its label (run or build, or the tenant's name of the dimension filled). */
type StoredField = { id: string; field: LinkedFieldRule['field']; label: string };

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function counts(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([code, n]) => [code, Number(n) || 0]));
}

@Injectable()
export class AlignBudgetLinesLinkedValuesAiMutationOperation implements AiMutationOperation<AlignInput> {
  readonly toolName = TOOL;
  readonly description = 'Create a card that aligns budget lines on their linked values, as "Align linked values" of the budget lines list: '
    + 'each linked field (run or build, a dimension filled by another dimension) takes the value the line\'s values expect, even over a value it holds. '
    + 'Requires explicit user approval before execution. Name the lines (a filter or references); never every line without a criterion.';
  readonly inputSchema = AlignBudgetLinesLinkedValuesInputSchema;
  readonly inputSummary = {
    fields: 'Optional: the linked fields (run_build, or the dimension filled, by code or name); all of them when omitted.',
    rows: `Or: up to ${BULK_MAX_ROWS} line references (BL-12).`,
    filters: `Or: the query_entities filters of budget_lines (${ACCEPTED_FILTERS}).`,
  };
  readonly businessResource = 'budget';
  readonly writePreview = {
    entity_type: 'budget_lines',
    fields: [CARD_FIELD],
    reversible: false,
    prompt_hint: 'Use `align_budget_lines_linked_values` when the person asks to align budget lines on their linked values (after a change of the linked values, or for lines created before them): '
      + 'each linked field the person names (`fields`: run_build, or the dimension filled; every linked field when none is named) takes the value the line\'s values expect, even over a value it holds. '
      + `Describe the lines as for bulk_update_budget_lines (\`filters\`: ${ACCEPTED_FILTERS}; or \`rows\`: BL-12), not both; at most ${BULK_MAX_ROWS} lines; never every line without a criterion. `
      + 'The card counts per field the lines that change, the lines without change and the lines left with their reason; it cannot be undone. ' + LINKED_ALIGN_ANSWER,
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly budgetLines: BudgetLinesService,
    private readonly bulk: BulkUpdateBudgetLinesAiMutationOperation,
  ) {}

  resolveWriteFamily(): string {
    return 'budget_lines';
  }

  prepareCreatePreview(context: AiExecutionContextWithManager, input: AlignInput): Promise<AiPreparedMutationPreview> {
    return withAiBulkEditWaits(context.manager, () => this.prepareCard(context, input));
  }

  private async prepareCard(context: AiExecutionContextWithManager, input: AlignInput): Promise<AiPreparedMutationPreview> {
    const parsed = AlignBudgetLinesLinkedValuesInputSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Invalid input.');
    const request = parsed.data;
    const fields = await this.resolveFields(context, request.fields);
    const chosen = request.rows ? await this.bulk.resolveRows(context, request.rows) : null;
    const target = chosen
      ? { body: { ids: chosen.ids } as Record<string, unknown>, parts: null, defaultScope: false }
      : await this.bulk.resolveFilters(context, (request.filters ?? {}) as Record<string, AiFilterValue>);
    const dry = await this.run(context, { ...target.body, fields: fields.map((field) => field.id), dry_run: true });
    if (!dry.changes) {
      const refused = Object.entries(dry.refused).map(([code, n]) => `${code}: ${n}`).join(', ');
      throw new BadRequestException(
        `Nothing to align: of the ${dry.rows} line${dry.rows === 1 ? '' : 's'} reached, ${dry.unchanged} already hold their linked values or have none for these fields`
        + `${refused ? ` and the others are left (${refused})` : ''}.`,
      );
    }
    return {
      targetEntityType: 'budget_lines',
      targetEntityId: null,
      mutationInput: {
        fields,
        ...(chosen ? { refs: chosen.refs } : {}),
        ...(target.parts ? { filter_parts: target.parts, default_scope: target.defaultScope } : {}),
        selection: target.body,
        as_of: dry.as_of,
        expected_rows: dry.rows,
        fingerprint: dry.fingerprint,
      },
      currentValues: {
        values: { rows: dry.rows, changes: dry.changes, unchanged: dry.unchanged, refused: dry.refused, fields: dry.fields },
        // For the model's answer only: the lines of the count it may name (never shown on the card).
        lines_by_outcome: linesByOutcome(dry),
      },
    };
  }

  /**
   * The linked fields named, among the workspace's: `run_build`, or the dimension a linked value
   * fills by its code or name; every one when none is named.
   */
  private async resolveFields(context: AiExecutionContextWithManager, names: string[] | undefined): Promise<StoredField[]> {
    const catalog = await loadLinkedValuesCatalog(context.manager, context.tenantId, []);
    if (catalog.fields.length === 0) throw new BadRequestException('This workspace has no linked fields: nothing to align.');
    const axes = await loadAnalyticsAxes(context.manager, context.tenantId);
    const targetIds = new Set(catalog.fields.map((field) => field.target_axis_id));
    const targets = axes.filter((axis) => targetIds.has(axis.id));
    const stored = (field: LinkedFieldRule): StoredField => ({
      id: field.id,
      field: field.field,
      label: field.field === 'run_build' ? BUDGET_LINE_BULK_FIELD_LABELS.en.run_build : field.target_axis_name ?? '',
    });
    if (!names) return catalog.fields.map(stored);
    const chosen = new Map<string, StoredField>();
    for (const name of names) {
      const dimension = analyticsDimensionByReference(targets, name);
      const runBuild = RUN_BUILD_NAMES.has(name.toLowerCase()) && catalog.fields.some((field) => field.field === 'run_build');
      if (dimension && runBuild) throw new BadRequestException(`Ask whether to align Run or build or the ${dimension.name} dimension.`);
      const found = catalog.fields.find((field) => field.field === 'run_build'
        ? runBuild
        : dimension && field.target_axis_id === dimension.id);
      if (!found) {
        const known = catalog.fields.map((field) => (field.field === 'run_build' ? 'run_build' : field.target_axis_name)).join(', ');
        throw new NotFoundException(`"${name}" is not a linked field of this workspace. The linked fields: ${known}.`);
      }
      chosen.set(found.id, stored(found));
    }
    return Array.from(chosen.values());
  }

  /** The screen's route, under the person's access, in Kad's transaction. */
  private async run(context: AiExecutionContextWithManager, body: Record<string, unknown>, preview?: AiMutationPreview): Promise<LinkedAlignResult> {
    return this.budgetLines.alignLinkedValues(body, context.userId ?? undefined, {
      manager: context.manager,
      access: await aiBudgetListAccess(this.policy, context),
      statusAt: 'now',
      ...(preview ? { audit: buildAiMutationAudit(preview) } : {}),
    });
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const mutation = (preview.mutation_input ?? {}) as Record<string, unknown>;
    const values = (preview.current_values?.values ?? {}) as Record<string, unknown>;
    const applied = preview.current_values?.applied as Record<string, unknown> | undefined;
    const done = preview.status === 'executed';
    const perField = counts((applied ?? values).fields);
    const fields = (Array.isArray(mutation.fields) ? mutation.fields as StoredField[] : []).map((field) => ({
      label: field.field === 'run_build' ? BUDGET_LINE_BULK_FIELD_LABELS[language].run_build : text(field.label),
      changes: perField[field.id] ?? 0,
    }));
    const filterParts = Array.isArray(mutation.filter_parts) ? (mutation.filter_parts as StoredFilterPart[]) : null;
    const refs = filterParts ? null : Array.isArray(mutation.refs) ? (mutation.refs as unknown[]).map(text) : [];
    const changes = Number(values.changes) || 0;
    const rows = done ? Number(applied?.changed) || 0 : changes;
    const card = linkedAlignCardText({
      selection: filterParts
        ? { kind: 'filter', parts: filterParts.map((part) => this.bulk.filterPartWords(part, language)), defaultScope: mutation.default_scope === true }
        : { kind: 'rows', refs: refs ?? [] },
      fields,
      changes,
      unchanged: Number(values.unchanged) || 0,
      refused: counts(values.refused),
      done,
    }, language);
    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending': summary = `Align ${bulkEditTitleText('budget_lines', 'en', rows)} on their linked values.`; break;
      case 'executed': summary = `${bulkEditTitleText('budget_lines', 'en', rows)} aligned on their linked values.`; break;
      case 'rejected': summary = 'The alignment of budget lines on their linked values was rejected.'; break;
      case 'expired': summary = 'The alignment of budget lines on their linked values expired before approval.'; break;
      case 'failed': summary = preview.error_message || 'The alignment of budget lines on their linked values failed.'; break;
    }
    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, linkedAlignActionText(language, rows), { errorMessage: preview.error_message });
    }
    const lines = preview.current_values?.lines_by_outcome as AiLinesByOutcomeDto | undefined;
    return {
      target: { entity_type: 'budget_lines', entity_id: null, ref: null, title: bulkEditCardTitleText('budget_lines', language, rows, refs, LINKED_ALIGN_CARD_LABEL) },
      changes: { [CARD_FIELD]: { label: LINKED_ALIGN_CARD_LABEL[language], from: null, to: card, format: 'markdown' } },
      summary,
      // The count's lines, while the card waits: after the write, the card's counts are the write's.
      ...(preview.status === 'pending' && lines ? { linesByOutcome: lines } : {}),
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    // Read again at approval: the right may have been withdrawn since the card.
    await this.policy.assertWriteAccess(context, 'budget', context.manager, { level: 'member' });
    const mutation = (preview.mutation_input ?? {}) as Record<string, unknown>;
    const selection = mutation.selection as Record<string, unknown> | undefined;
    if (!selection || typeof selection !== 'object' || !Array.isArray(mutation.fields)) throw new BadRequestException('Preview is missing its lines.');
    // The count's instant, lines and fingerprint: lines that would take another value since refuse the write whole.
    const result = await withAiBulkEditWaits(context.manager, () => this.run(context, {
      ...selection,
      fields: (mutation.fields as StoredField[]).map((field) => field.id),
      as_of: mutation.as_of,
      expected_rows: mutation.expected_rows,
      fingerprint: mutation.fingerprint,
    }, preview));
    preview.current_values = {
      ...(preview.current_values ?? {}),
      applied: { changed: Number(result.changed) || 0, unchanged: result.unchanged, refused: result.refused, fields: result.fields },
    };
  }
}
