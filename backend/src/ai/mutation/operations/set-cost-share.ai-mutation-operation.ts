import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { COST_OWNERS, PortfolioCostsService, shareOfYear, type CostShare, type YearShare } from '../../../portfolio/portfolio-costs.service';
import { parseShareBody, PortfolioCostWritesService } from '../../../portfolio/portfolio-cost-writes.service';
import { lockProject } from '../../../portfolio/project-budget-links.util';
import { BUDGET_NATURES, naturesAnd } from '../../../spend/budget-nature';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import {
  costLineNotLinked,
  costShareText,
  readAiCostOwnerCosts,
  resolveAiCostOwner,
  type AiCostFamily,
} from '../../ai-record-costs.service';
import { AiWriteLanguage, costShareWords, previewSummaryText, quoted, writeActionText } from '../../ai-write-texts';
import { AiExecutionContextWithManager, AiPreviewAmounts } from '../../ai.types';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { previewTarget } from '../ai-preview-target';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';

export const AI_COST_FAMILIES = ['projects', 'requests'] as const;

type SetCostShareInput = {
  entity_type: AiCostFamily;
  ref: string;
  line: string;
  year: number;
  pct?: number | null;
  amount?: number | null;
  whole_line?: boolean | null;
  carry_over?: boolean | null;
};

/** The shares with the one of `year` replaced, or cleared (null). */
const withShare = (shares: Record<string, unknown>, year: number, share: CostShare | null): Record<string, unknown> => {
  const { [String(year)]: _replaced, ...others } = shares;
  return share ? { ...others, [year]: share } : others;
};

const LINE_REF = /^(?:BL|OPX|CPX)-?(\d+)$/i;

/** What the Kad cost writes do not do, said to the model with each of them. */
export const AI_COST_WRITES_LIMITS = 'Freezing the budget or freezing it again, changing or deleting an entered cost and the daily rate settings are done on the Costs tab of the project or the request, by a person whose right on the costs allows it: Kad does not prepare them, and points the person to that tab (the Costs tab shows each rate to a detailed reader, as the cost block does). A budget line is linked or unlinked with `update_entity_relations`.';

/**
 * Kad sets the share of a budget line linked to a project or a request for one fiscal year, under
 * approval, by the write of the Costs tab (`PUT .../:id/costs/lines/:lineId/shares`,
 * `portfolio_costs:member`): a percentage or an amount, the value entered last wins, as on the
 * screen. A year without a share takes the last percentage entered for an earlier year: the whole
 * line is then written as 100 %, and `carry_over` clears the year, as an emptied field of the
 * screen. The card says where a carried percentage comes from. The line is one the person reads
 * among the record's linked lines; a line outside their data access, or not linked, is refused in
 * the screen's words, never previewed. A line the budget file attaches to a project (its project
 * column) counts whole and takes no share.
 */
@Injectable()
export class SetCostShareAiMutationOperation implements AiMutationOperation<SetCostShareInput> {
  readonly toolName = 'set_cost_share' as const;
  readonly description = 'Create a preview to set the share of one budget line linked to a project or a request for one fiscal year, as a percentage of the line or as an amount, to count the whole line, or to clear the year so that it takes the last earlier percentage, as the Costs tab does. Requires explicit user approval before execution.';
  readonly inputSchema = z.object({
    entity_type: z.enum(AI_COST_FAMILIES).describe('`projects` or `requests`: the record whose costs count the line.'),
    ref: z.string().trim().min(1).describe('The project or the request: PRJ-n, REQ-n or its UUID.'),
    line: z.string().trim().min(1).describe('The linked budget line: BL-n, its UUID, or its exact name among the record\'s lines.'),
    year: z.number().int().describe('The fiscal year of the share, for example 2026.'),
    pct: z.number().optional().describe('The share as a percentage of the line, from 0 to 100. Give `pct` or `amount`, not both.'),
    amount: z.number().optional().describe('The share as an amount in the reporting currency, 0 or more. Give `pct` or `amount`, not both.'),
    whole_line: z.boolean().optional().describe('`true` to count the whole line for the year, instead of `pct` or `amount`.'),
    carry_over: z.boolean().optional().describe('`true` to clear what was entered for the year, which then takes the last percentage entered for an earlier year.'),
  });
  readonly inputSummary = {
    entity_type: '`projects` or `requests`.',
    ref: 'The project or the request: PRJ-n, REQ-n or its UUID.',
    line: 'The linked budget line: BL-n, its UUID, or its exact name.',
    year: 'The fiscal year of the share.',
    pct: 'The share as a percentage of the line (0 to 100); or `amount`.',
    amount: 'The share as an amount in the reporting currency; or `pct`.',
    whole_line: '`true` to count the whole line for the year; or `pct` or `amount`.',
    carry_over: '`true` to clear the year, which takes the last earlier percentage again.',
  };
  readonly businessResource = 'portfolio_costs';
  /** The Costs tab's routes open the record at reader level (`costsOwner`), then ask the costs right. */
  readonly recordScopeLevel = 'reader' as const;
  readonly writePreview = {
    entity_type: 'project_costs',
    fields: ['cost_share'],
    reversible: false,
    prompt_hint: `Use \`set_cost_share\` to set the share of a budget line linked to a project or a request for one fiscal year ("fixe la part de BL-12 sur PRJ-5 à 30 % en 2026"): \`entity_type\`, \`ref\`, \`line\`, \`year\`, and \`pct\` or \`amount\`, or \`whole_line\` true to count the whole line ("remets BL-12 en ligne entière"), or \`carry_over\` true to clear the year. A year without its own share takes the last percentage entered for an earlier year (\`share_from\`); an amount counts for its year only. Read the record's \`cost\` block first (get_entity_detail): its \`lines\` give each linked line with its share per year. It needs the Portfolio costs right at member level. ${AI_COST_WRITES_LIMITS}`,
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly costs: PortfolioCostsService,
    private readonly writes: PortfolioCostWritesService,
  ) {}

  async prepareCreatePreview(context: AiExecutionContextWithManager, input: SetCostShareInput): Promise<AiPreparedMutationPreview> {
    const hasPct = input.pct != null;
    const hasAmount = input.amount != null;
    const wholeLine = input.whole_line === true;
    const carryOver = input.carry_over === true;
    // The whole line is asked by name: a share the model forgot to give never clears one.
    if ([hasPct, hasAmount, wholeLine, carryOver].filter(Boolean).length !== 1) {
      throw new BadRequestException('Give the share as a percentage (`pct`), as an amount (`amount`), `whole_line` true to count the whole line, or `carry_over` true to clear the year: one of the four.');
    }
    const { year, share: given } = parseShareBody({ year: input.year, ...(hasPct ? { pct: input.pct } : hasAmount ? { amount: input.amount } : {}) });
    const owner = await resolveAiCostOwner(context, this.policy, input.entity_type, input.ref);
    const costs = await readAiCostOwnerCosts(this.costs, context, owner);
    const wanted = String(input.line ?? '').trim();
    const number = wanted.match(LINE_REF)?.[1];
    const matches = costs.lines.filter((line) => line.source === 'link' && (number
      ? String(line.item_number ?? '') === String(Number(number))
      : line.id === wanted.toLowerCase() || line.product_name.trim().toLowerCase() === wanted.toLowerCase()));
    if (matches.length > 1) throw new BadRequestException(`Several linked lines are named "${wanted}": give its BL-n reference.`);
    const line = matches[0];
    if (!line) throw costLineNotLinked();
    const shares = Object.fromEntries(line.years.flatMap((entry) => (entry.share && entry.share_from === undefined ? [[entry.year, entry.share]] : [])));
    const before = shareOfYear(shares, year);
    // An empty year would take the earlier percentage: the whole line is then entered as 100 %.
    const share = wholeLine && shareOfYear(withShare(shares, year, null), year).share ? { pct: 100 } : given;
    const after = shareOfYear(withShare(shares, year, share), year);
    if (isDeepStrictEqual(before, after)) throw new BadRequestException(`The share of this line for ${year} is already ${costShareText(after, costs.currency)}.`);
    return {
      targetEntityType: input.entity_type,
      targetEntityId: owner.id,
      mutationInput: { line_id: line.id, year, share },
      currentValues: {
        target_ref: owner.ref,
        target_title: owner.label,
        line_ref: line.item_number ? `BL-${line.item_number}` : null,
        line_name: line.product_name,
        ...before,
        after,
        currency: costs.currency,
      },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const current = preview.current_values ?? {};
    const mutation = preview.mutation_input ?? {};
    const currency = String(current.currency ?? '');
    const record = `${current.target_ref ?? ''} ${quoted('en', String(current.target_title ?? ''))}`.trim();
    const line = [current.line_ref, current.line_name ? quoted('en', String(current.line_name)) : null].filter(Boolean).join(' ');
    const year = Number(mutation.year);
    const before = shareBefore(preview);
    const after = shareAfter(preview);
    const words = ({ share, share_from }: YearShare) => costShareWords(language, share, currency, share_from);
    // The card shows a carried percentage as it is written here: in the person's language.
    const shown = (share: YearShare) => (share.share_from === undefined ? costShareText(share, currency) : words(share));
    const from = costShareText(before, currency);
    const to = costShareText(after, currency);
    // An amount reaches the card as a number, which it writes in the person's language and currency.
    const money = ({ share }: YearShare): AiPreviewAmounts | null => (share && 'amount' in share
      ? { year, currency: currency || null, column_names: {}, amount: share.amount }
      : null);
    const amounts = money(before) || money(after) ? { amounts: { from: money(before), to: money(after) } } : {};
    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending': summary = `Set the share of ${line} for ${year} on ${record}: ${from} → ${to}.`; break;
      case 'executed': summary = `Share of ${line} for ${year} set on ${record}: ${to}.`; break;
      case 'rejected': summary = `Share preview for ${line} on ${record} was rejected.`; break;
      case 'expired': summary = `Share preview for ${line} on ${record} expired before approval.`; break;
      case 'failed': summary = preview.error_message || `Share preview for ${line} on ${record} failed.`; break;
    }
    if (language !== 'en') {
      // The names in the language's quotation marks, its word for the whole line, its way of writing an amount.
      const named = `${current.target_ref ?? ''} ${quoted(language, String(current.target_title ?? ''))}`.trim();
      const lineNamed = [current.line_ref, current.line_name ? quoted(language, String(current.line_name)) : null].filter(Boolean).join(' ');
      const action = writeActionText.setCostShare(language, lineNamed, year, named, words(before), words(after));
      summary = previewSummaryText(language, preview.status, action, {
        errorMessage: preview.error_message,
      });
    }
    return {
      target: previewTarget(preview, String(preview.target_entity_type || 'projects')),
      changes: { cost_share: { label: `Share ${year}`, from: shown(before), to: shown(after), format: 'text', ...amounts } },
      summary,
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const family = String(preview.target_entity_type) as AiCostFamily;
    if (!AI_COST_FAMILIES.includes(family) || !preview.target_entity_id) throw new BadRequestException('Preview is missing the project or the request.');
    const owner = await resolveAiCostOwner(context, this.policy, family, preview.target_entity_id);
    const mutation = preview.mutation_input ?? {};
    const lineId = String(mutation.line_id ?? '');
    const year = Number(mutation.year);
    // The record, then the link, locked in the order of the screen's writes; the share read under
    // the lock and under the approver's data access, compared with the card's.
    await lockOwner(context, owner);
    const links = COST_OWNERS[family === 'projects' ? 'project' : 'request'];
    const [link]: Array<{ shares: Record<string, unknown> | null }> = await context.manager.query(
      `SELECT l.shares FROM ${links.links} l
         JOIN spend_items i ON i.tenant_id = l.tenant_id AND i.id = l.opex_id
        WHERE l.tenant_id = $1 AND l.${links.column} = $2 AND l.opex_id = $3${naturesAnd('i', BUDGET_NATURES)}
        FOR UPDATE OF l`,
      [context.tenantId, owner.id, lineId],
    );
    if (!link) throw costLineNotLinked();
    const shares = link.shares ?? {};
    // What the card said, before and after: a percentage it carries over may have changed too.
    const wanted = withShare(shares, year, (mutation.share as CostShare | null) ?? null);
    if (!isDeepStrictEqual(shareOfYear(shares, year), shareBefore(preview)) || !isDeepStrictEqual(shareOfYear(wanted, year), shareAfter(preview))) {
      throw new ConflictException(`The share of this line for ${year} changed after the preview was created.`);
    }
    // No share: the year is cleared, as the screen's `{ year }` without a value.
    const share = (mutation.share ?? {}) as CostShare | Record<string, never>;
    await this.writes.setShare(owner.family === 'projects' ? 'project' : 'request', context.tenantId, owner.id, lineId, { year, ...share }, {
      manager: context.manager,
      userId: context.userId ?? null,
      timeZone: context.timeZone,
      audit: buildAiMutationAudit(preview),
    });
  }
}

/** The share of the year before the write, as the card shows it. */
function shareBefore(preview: AiMutationPreview): YearShare {
  const { share, share_from: from } = (preview.current_values ?? {}) as Partial<YearShare>;
  return { share: share ?? null, ...(from === undefined ? {} : { share_from: from }) };
}

/** The share of the year after the write: the one written, or what the year takes once cleared. */
function shareAfter(preview: AiMutationPreview): YearShare {
  return (preview.current_values?.after as YearShare | undefined) ?? { share: (preview.mutation_input?.share as CostShare | null) ?? null };
}

/** Locks the project or the request (FOR NO KEY UPDATE), as the cost writes of the screen do first. */
export async function lockOwner(context: AiExecutionContextWithManager, owner: { family: AiCostFamily; id: string }): Promise<void> {
  const locked = owner.family === 'projects'
    ? !!(await lockProject(context.manager, context.tenantId, owner.id))
    : (await context.manager.query(`SELECT 1 FROM portfolio_requests WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`, [context.tenantId, owner.id])).length > 0;
  if (!locked) throw new NotFoundException(owner.family === 'projects' ? 'Project not found.' : 'Request not found.');
}
