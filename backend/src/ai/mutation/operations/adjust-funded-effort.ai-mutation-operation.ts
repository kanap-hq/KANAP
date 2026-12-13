import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { hasLevel } from '../../../common/relations/relations-access';
import { fundedEffort } from '../../../portfolio/funded-effort.service';
import type { FundedEffortPreview } from '../../../portfolio/funded-effort';
import { BUDGET_NATURES, naturesAnd } from '../../../spend/budget-nature';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import { resolveAiCostOwner } from '../../ai-record-costs.service';
import { AiWriteLanguage, previewSummaryText } from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { previewTarget } from '../ai-preview-target';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';

export const fundingInput = z.object({
  line: z.string().trim().min(1).describe('Linked line BL-n.'),
  person: z.string().trim().min(1).describe('Exact full name or ID of a covered contributor.'),
  effort_type: z.enum(['it', 'business']).optional().describe('Choose the team if the person works on both.'),
  target_days: z.number().optional().describe('Total days for this person on this project and team. Ask the user when coverage is partial.'),
});
const adjustment = fundingInput.extend({
  ref: z.string().trim().min(1).describe('The project reference PRJ-n.'),
  effort_type: z.enum(['it', 'business']),
  target_days: z.number(),
});

/** Resolve only among covered members, under the reader's budget scope and project participation. */
export async function aiFunding(
  ctx: AiExecutionContextWithManager, policy: AiPolicyService, ref: string, input: z.infer<typeof fundingInput>,
) {
  const owner = await resolveAiCostOwner(ctx, policy, 'projects', ref);
  const access = await policy.effectiveAccess(ctx, ctx.manager);
  if (!hasLevel(access, 'portfolio_costs', 'contributor') || !hasLevel(access, 'budget', 'reader')) {
    throw new BadRequestException('Comparing effort requires detailed cost access and budget read access.');
  }
  const matches: { line_id: string; user_id: string }[] = await ctx.manager.query(
    `SELECT i.id AS line_id, u.id AS user_id
       FROM portfolio_project_opex l
       JOIN spend_items i ON i.id = l.opex_id AND i.tenant_id = l.tenant_id
       JOIN users u ON u.tenant_id = l.tenant_id AND l.covered_user_ids ? u.id::text
      WHERE l.tenant_id = $1 AND l.project_id = $2${naturesAnd('i', BUDGET_NATURES)}
        AND ('BL-' || i.item_number::text) = upper($3)
        AND (u.id::text = $4 OR lower(trim(concat_ws(' ', u.first_name, u.last_name))) = lower($4))`,
    [ctx.tenantId, owner.id, input.line, input.person],
  );
  if (matches.length !== 1) throw new NotFoundException('Specify one visible linked budget line and one covered contributor.');
  const { line_id, user_id } = matches[0];
  const result = await fundedEffort({ ...ctx, ...access }, owner.id, line_id,
    { user_id, effort_type: input.effort_type, target_days: input.target_days });
  const { revision, years, ...comparison } = result;
  return { owner, line_id, user_id, revision, comparison: { ...comparison, years: years.map(({ row_key, ...year }) => year) } };
}

const labels = {
  en: ['Adjust project effort', 'IT', 'Business', 'days', 'Manual allocation', 'Rounding', 'Logged', 'Target'],
  fr: ['Ajuster la charge du projet', 'IT', 'Métier', 'jours', 'Répartition manuelle', 'Arrondis', 'Saisis', 'Cible'],
  de: ['Projektaufwand anpassen', 'IT', 'Fachbereich', 'Tage', 'Manuelle Verteilung', 'Rundung', 'Erfasst', 'Ziel'],
  es: ['Ajustar la carga del proyecto', 'TI', 'Negocio', 'días', 'Reparto manual', 'Redondeo', 'Registrados', 'Objetivo'],
};

const fundingLabels = {
  en: {
    funded: 'Funded', unknown: 'Funded days unknown', delta: 'Change in remaining work',
    partial: 'Partial or uncertain coverage', shared: 'Line shared by several people', outside_period: 'Time logged outside the funded period',
  },
  fr: {
    funded: 'Financement', unknown: 'Jours financés inconnus', delta: 'Variation du reste à faire',
    partial: 'Couverture partielle ou incertaine', shared: 'Ligne partagée entre plusieurs personnes', outside_period: 'Temps saisi hors période financée',
  },
  de: {
    funded: 'Finanziert', unknown: 'Finanzierte Tage unbekannt', delta: 'Änderung des Restaufwands',
    partial: 'Teilweise oder unsichere Deckung', shared: 'Budgetzeile für mehrere Personen', outside_period: 'Zeit außerhalb des finanzierten Zeitraums erfasst',
  },
  es: {
    funded: 'Financiación', unknown: 'Días financiados desconocidos', delta: 'Variación del trabajo pendiente',
    partial: 'Cobertura parcial o incierta', shared: 'Línea compartida entre varias personas', outside_period: 'Tiempo registrado fuera del periodo financiado',
  },
};

@Injectable()
export class AdjustFundedEffortAiMutationOperation implements AiMutationOperation<z.infer<typeof adjustment>> {
  readonly toolName = 'adjust_funded_effort' as const;
  readonly description = 'Preview a manual project effort allocation for a person covered by a budget line. Changes only effort. Requires approval.';
  readonly inputSchema = adjustment;
  readonly inputSummary = { ref: 'PRJ-n', line: 'BL-n', person: 'Full name or ID', effort_type: 'it or business', target_days: 'Total project days for the person on this team' };
  readonly businessResource = 'portfolio_projects';
  readonly writePreview = {
    entity_type: 'projects', fields: ['effort'], reversible: false,
    prompt_hint: 'Compare days first with get_entity_detail on projects, passing funded_effort with line and person. Only adjust_funded_effort on request. For partial funding ask the person for a total. A new approval is needed after a change.',
  };

  constructor(private readonly policy: AiPolicyService) {}

  async prepareCreatePreview(ctx: AiExecutionContextWithManager, input: z.infer<typeof adjustment>): Promise<AiPreparedMutationPreview> {
    const { owner, line_id, user_id, revision, comparison: p } = await aiFunding(ctx, this.policy, input.ref, input);
    if (!p.can_apply) throw new BadRequestException(`Effort cannot be adjusted (${p.blockers.join(', ')}).`);
    return {
      targetEntityType: 'projects', targetEntityId: owner.id,
      mutationInput: { line_id, user_id, revision, target_days: input.target_days, effort_type: input.effort_type, timeZone: ctx.timeZone ?? null },
      currentValues: {
        target_ref: owner.ref, target_title: owner.label, line: input.line, person: p.members.find(m => m.user_id === user_id)?.name,
        funded_days: p.funded_days, warnings: p.warnings,
        before: p.before_days, after: p.after_days, members: p.members, rounded: p.warnings.includes('rounding'),
      },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const values = preview.current_values ?? {};
    const mutation = preview.mutation_input ?? {};
    const [verb, it, business, unit, manual, rounded, logged, target] = labels[language];
    const days = (n: unknown) => Number(n).toLocaleString(language, { maximumFractionDigits: 4 }) + ' ' + unit;
    const words = fundingLabels[language];
    const warnings = Array.isArray(values.warnings) ? values.warnings : [];
    const funding = values.funded_days == null ? words.unknown : words.funded + ' ' + days(values.funded_days);
    const action = [
      verb, values.target_ref, values.line, values.person, funding, target + ' ' + days(mutation.target_days), manual,
      values.rounded && rounded,
      ...(['partial', 'shared', 'outside_period'] as const).filter(key => warnings.includes(key)).map(key => words[key]),
    ].filter(Boolean).join(' · ');
    const changes: AiMutationPreviewPresentation['changes'] = {
      effort: { label: mutation.effort_type === 'it' ? it : business, from: days(values.before), to: days(values.after), format: 'text' },
    };
    (values.members as FundedEffortPreview['members']).forEach((m, i) => {
      const delta = m.remaining_delta_days;
      const remaining = delta == null ? '' : ' · ' + words.delta + ' ' + (delta > 0 ? '+' : '') + days(delta);
      changes['member_' + i] = {
        label: m.name + ' · ' + logged + ' ' + days(m.logged_days),
        from: `${days(m.before_days)} (${m.before_pct} %)`, to: `${days(m.after_days)} (${m.after_pct} %)` + remaining, format: 'text',
      };
    });
    return { target: previewTarget(preview, 'projects'), changes,
      summary: language === 'en' ? `${action} (${preview.status}).` : previewSummaryText(language, preview.status, action) };
  }

  async executePreview(ctx: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const access = await this.policy.effectiveAccess(ctx, ctx.manager);
    const { line_id, timeZone, ...body } = preview.mutation_input ?? {};
    const result = await fundedEffort({
      ...ctx, ...access, timeZone: typeof timeZone === 'string' ? timeZone : null, audit: buildAiMutationAudit(preview),
    }, String(preview.target_entity_id), String(line_id), body, true);
    if (!result.applied) throw new ConflictException('Project effort or funding changed. Compare again before approval.');
  }
}
