import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PortfolioCostsService } from '../../../portfolio/portfolio-costs.service';
import { parseAmounts, parseLabel, PortfolioCostWritesService } from '../../../portfolio/portfolio-cost-writes.service';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import { readAiCostOwnerCosts, resolveAiCostOwner, type AiCostFamily } from '../../ai-record-costs.service';
import { AiWriteLanguage, previewSummaryText, quoted, writeActionText } from '../../ai-write-texts';
import { AiExecutionContextWithManager, AiMutationPreviewChangeDto } from '../../ai.types';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { previewTarget } from '../ai-preview-target';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';
import { AI_COST_FAMILIES, AI_COST_WRITES_LIMITS } from './set-cost-share.ai-mutation-operation';

type AddCostItemInput = {
  entity_type: AiCostFamily;
  ref: string;
  label: string;
  cost_nature?: string | null;
  amounts: Record<string, number>;
};

/** "2026: 16000 EUR, 2027: 3000 EUR", in the order of the years. */
function amountsText(amounts: Record<string, number>, currency: string): string {
  return Object.entries(amounts).map(([year, amount]) => `${year}: ${amount} ${currency}`).join(', ');
}

/**
 * Kad adds a cost entered by hand to a project or a request, under approval, by the write of the
 * Costs tab (`POST .../:id/costs/items`, `portfolio_costs:member`): a label, a value of the cost
 * nature dimension or none, an amount per fiscal year in the reporting currency. Changing or
 * deleting an entered cost stays on the screen.
 */
@Injectable()
export class AddCostItemAiMutationOperation implements AiMutationOperation<AddCostItemInput> {
  readonly toolName = 'add_cost_item' as const;
  readonly description = 'Create a preview to add a cost entered by hand to a project or a request (a label, an optional cost nature, an amount per fiscal year), as the Costs tab does. Requires explicit user approval before execution.';
  readonly inputSchema = z.object({
    entity_type: z.enum(AI_COST_FAMILIES).describe('`projects` or `requests`: the record the cost is added to.'),
    ref: z.string().trim().min(1).describe('The project or the request: PRJ-n, REQ-n or its UUID.'),
    label: z.string().trim().min(1).describe('The name of the cost, 1 to 200 characters.'),
    cost_nature: z.string().trim().min(1).optional().describe('A value of the cost nature dimension, by its exact name; leave it out for an unclassified cost.'),
    amounts: z.record(z.string(), z.number()).describe('The amount of each fiscal year in the reporting currency, for example {"2026": 16000, "2027": 3000}.'),
  });
  readonly inputSummary = {
    entity_type: '`projects` or `requests`.',
    ref: 'The project or the request: PRJ-n, REQ-n or its UUID.',
    label: 'The name of the cost.',
    cost_nature: 'Optional value of the cost nature dimension, by its exact name.',
    amounts: 'The amount of each fiscal year, {"2026": 16000}.',
  };
  readonly businessResource = 'portfolio_costs';
  /** The Costs tab's routes open the record at reader level (`costsOwner`), then ask the costs right. */
  readonly recordScopeLevel = 'reader' as const;
  readonly writePreview = {
    entity_type: 'project_costs',
    fields: ['cost_item', 'cost_nature', 'cost_amounts'],
    reversible: false,
    prompt_hint: `Use \`add_cost_item\` to add a cost entered by hand to a project or a request ("ajoute un coût saisi Formation de 16 000 en 2026 sur PRJ-5"): \`entity_type\`, \`ref\`, \`label\`, \`amounts\` by fiscal year, and \`cost_nature\` when the person names one (the values are in the \`cost.nature_dimension\` of the record). It needs the Portfolio costs right at member level. ${AI_COST_WRITES_LIMITS}`,
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly costs: PortfolioCostsService,
    private readonly writes: PortfolioCostWritesService,
  ) {}

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: AddCostItemInput): Promise<AiPreparedMutationPreview> {
    const label = parseLabel(input.label);
    const amounts = parseAmounts(input.amounts ?? {});
    if (Object.keys(amounts).length === 0) throw new BadRequestException('Give the amount of at least one fiscal year.');
    const owner = await resolveAiCostOwner(context, this.policy, input.entity_type, input.ref);
    const costs = await readAiCostOwnerCosts(this.costs, context, owner);
    let nature: { id: string; name: string } | null = null;
    const wanted = String(input.cost_nature ?? '').trim();
    if (wanted) {
      const values = costs.nature_dimension?.values ?? [];
      nature = values.find((value) => value.name.trim().toLowerCase() === wanted.toLowerCase()) ?? null;
      if (!nature) {
        throw new BadRequestException(values.length
          ? `The cost nature must be a value of the cost nature dimension: ${values.map((value) => value.name).join(', ')}.`
          : 'This workspace has no cost nature dimension: add the cost without a nature.');
      }
    }
    return {
      targetEntityType: input.entity_type,
      targetEntityId: owner.id,
      mutationInput: { label, category_id: nature?.id ?? null, amounts },
      currentValues: { target_ref: owner.ref, target_title: owner.label, cost_nature: nature?.name ?? null, currency: costs.currency },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const current = preview.current_values ?? {};
    const mutation = preview.mutation_input ?? {};
    const record = `${current.target_ref ?? ''} ${quoted('en', String(current.target_title ?? ''))}`.trim();
    const label = String(mutation.label ?? '');
    const amounts = amountsText((mutation.amounts ?? {}) as Record<string, number>, String(current.currency ?? ''));
    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending': summary = `Add the entered cost ${quoted('en', label)} to ${record}: ${amounts}.`; break;
      case 'executed': summary = `Entered cost ${quoted('en', label)} added to ${record}.`; break;
      case 'rejected': summary = `Entered cost preview for ${record} was rejected.`; break;
      case 'expired': summary = `Entered cost preview for ${record} expired before approval.`; break;
      case 'failed': summary = preview.error_message || `Entered cost preview for ${record} failed.`; break;
    }
    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, writeActionText.addCostItem(language, label, record, amounts), {
        errorMessage: preview.error_message,
      });
    }
    const changes: Record<string, AiMutationPreviewChangeDto> = {
      cost_item: { label: 'Entered cost', from: null, to: label, format: 'text' },
      ...(current.cost_nature ? { cost_nature: { label: 'Cost nature', from: null, to: String(current.cost_nature), format: 'text' as const } } : {}),
      cost_amounts: {
        label: 'Amounts',
        from: null,
        to: amounts,
        format: 'text',
        // The amounts reach the card as numbers, which it writes in the person's language and currency.
        amounts: {
          from: null,
          to: {
            year: null,
            currency: current.currency ? String(current.currency) : null,
            column_names: {},
            by_year: Object.entries((mutation.amounts ?? {}) as Record<string, number>).map(([year, amount]) => ({ year: Number(year), amount })),
          },
        },
      },
    };
    return { target: previewTarget(preview, String(preview.target_entity_type || 'projects')), changes, summary };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const family = String(preview.target_entity_type) as AiCostFamily;
    if (!AI_COST_FAMILIES.includes(family) || !preview.target_entity_id) throw new BadRequestException('Preview is missing the project or the request.');
    const owner = await resolveAiCostOwner(context, this.policy, family, preview.target_entity_id);
    const mutation = preview.mutation_input ?? {};
    await this.writes.createItem(owner.family === 'projects' ? 'project' : 'request', context.tenantId, owner.id, {
      label: mutation.label,
      category_id: mutation.category_id ?? null,
      amounts: mutation.amounts,
    }, { manager: context.manager, userId: context.userId ?? null, audit: buildAiMutationAudit(preview) });
  }
}
