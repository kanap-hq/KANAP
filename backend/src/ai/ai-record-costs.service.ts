import { Injectable, NotFoundException } from '@nestjs/common';
import { hasLevel } from '../common/relations/relations-access';
import { PortfolioCostsService, type RecordCosts, type YearShare } from '../portfolio/portfolio-costs.service';
import { PortfolioCostBaselinesService, type ProjectCosts } from '../portfolio/portfolio-cost-baselines.service';
import { costsViewOf } from '../portfolio/portfolio-time-costs.service';
import { AiPolicyService } from './ai-policy.service';
import { employmentTypeLabel } from '../it-ops-settings/catalog-shipped-labels.data';
import type { AiExecutionContextWithManager } from './ai.types';
import type { AiWithheldField } from './query/ai-filter.types';
import { entityNotFound, resolveAiEntityReference } from './ai-entity-reference.util';
import { assertRecordInWriteScope } from './mutation/ai-write-levels';
import { costShareWords, personWriteLanguage, type AiWriteLanguage } from './ai-write-texts';
import { aiPermissionLevelLabel, aiResourceLabel } from './ai-role-labels';

/** The families whose record carries a `cost` block. */
export type AiCostFamily = 'projects' | 'requests';

/**
 * The `cost` block of a project or a request, and what the person does not read of it, said in
 * words: `fields_withheld` for what is missing (never a zero in its place), `fields_partial` for
 * the lines outside their data access, which the totals count on one row.
 */
export type AiRecordCostBlock = {
  cost?: Record<string, unknown>;
  fields_withheld?: AiWithheldField[];
  fields_partial?: AiWithheldField[];
};

/**
 * The costs right and its levels as the Roles screen names them in the person's language
 * ("Coûts du portefeuille", "Lecteur détaillé"): the model repeats them in its answer.
 */
type CostRightWords = { right: string; reader: string; detailed: string; member: string };

function costRightWords(language: AiWriteLanguage): CostRightWords {
  return {
    right: aiResourceLabel('portfolio_costs', language) ?? 'Portfolio costs',
    reader: aiPermissionLevelLabel('reader', language, 'portfolio_costs'),
    detailed: aiPermissionLevelLabel('contributor', language, 'portfolio_costs'),
    member: aiPermissionLevelLabel('member', language, 'portfolio_costs'),
  };
}

const noRight = (words: CostRightWords): AiWithheldField => ({
  field: 'cost',
  reason: `The cost is not readable with your rights (the "${words.right}" right at the "${words.reader}" level): it is withheld, which does not mean it is zero. The effort in days stays readable.`,
});

const noDetail = (words: CostRightWords): AiWithheldField => ({
  field: 'cost.people',
  reason: `The cost of each person and the daily rates need the "${words.detailed}" level of the "${words.right}" right: the time is given by contract type only, and no person's cost may be deduced from it.`,
});

/**
 * Why a project's budget is not frozen, by its status, as the Costs tab says it (`notFrozenWhy`):
 * not started yet, started without a frozen budget, ended without one. Kad never freezes it.
 */
function notFrozen(status: string, words: CostRightWords): AiWithheldField {
  const why = status === 'in_progress' || status === 'in_testing' || status === 'on_hold'
    ? `The budget was not frozen when the project started: a person with the "${words.member}" level of the "${words.right}" right freezes it with the Freeze the budget button of the project's Costs tab.`
    : status === 'done' || status === 'cancelled'
      ? 'The project ended without a frozen budget.'
      : 'The budget of this project is not frozen yet: it is frozen when the project moves to In progress.';
  return { field: 'cost.budget', reason: `${why} There is no budget and no variance, which is not a budget of 0. Kad does not freeze the budget.` };
}

const HIDDEN_LINES: AiWithheldField = {
  field: 'cost.lines',
  reason: 'Some linked budget lines are outside your data access: `hidden_lines` gives them on one row ("n lines outside your access"), with their count and amounts, counted in the totals, never with a name or a reference.',
};

const CURRENCY_CHANGED: AiWithheldField = {
  field: 'cost.budget.variance',
  reason: 'The reporting currency changed since the budget was frozen: the budget stays in its own currency and no variance is computed, which is not a variance of 0.',
};

// Keep the annual rates already filtered by the Costs tab. Exclude its controls and raw pricing rows.
const SCREEN_FLAGS: ReadonlySet<string> = new Set([
  'can_freeze', 'can_redo', 'day_rates', 'covered_rate_rows', 'row_key',
]);

/**
 * What a request's Costs tab does not show, which the route gives at 0: a request has an estimate
 * only, no actual, no expected landing, no budget.
 */
const REQUEST_LEFT_OUT: ReadonlySet<string> = new Set(['actual', 'at_completion', 'actual_days', 'at_completion_days', 'budget']);

/** The amounts the route names by their figure alone, named with their unit for the model. */
const AMOUNT_KEYS: Readonly<Record<string, string>> = {
  estimate: 'estimate_amount',
  actual: 'actual_amount',
  at_completion: 'at_completion_amount',
  budget: 'budget_amount',
};

/**
 * The blocks of the route, named by what they hold: the time by contract type; the days whose cost
 * is not counted (no daily cost, a daily cost of 0, or no person), all contract types together;
 * the days that belong to no person (detailed view).
 */
const BLOCK_KEYS: Readonly<Record<string, string>> = {
  blocks: 'time_by_contract_type',
  unvalued: 'days_not_costed',
  unassigned: 'days_without_person',
};

/**
 * The block as Kad and the MCP server read it: the Costs tab's answer with its figures untouched,
 * renamed so that no figure reads in the wrong unit. The reporting currency comes first; an amount
 * is named `..._amount` (or `amount`, `line_amount`, `daily_rate`, `day_rate`), a number of days `..._days`;
 * each contract type of the time is named as the tab names it, a built-in one in the person's
 * language; the screen's buttons are left out, and a request's actual, expected landing and budget,
 * which its Costs tab does not show.
 */
function kadCostView(cost: ProjectCosts | RecordCosts, family: AiCostFamily, language: AiWriteLanguage): Record<string, unknown> {
  const types = cost.employment_types;
  const typeNames = new Map(types.map((type) => [
    type.id, employmentTypeLabel(type, language, types.filter((other) => other.id !== type.id).map((other) => other.name)),
  ]));
  const shape = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(shape);
    if (!value || typeof value !== 'object') return value;
    // A cause of the variance: its contract type as the tab names it, one deleted since by the budget's own copy.
    const typeName = 'employment_type_name' in value && 'employment_type_id' in value ? typeNames.get(String(value.employment_type_id)) : undefined;
    return Object.fromEntries(Object.entries(typeName === undefined ? value : { ...value, employment_type_name: typeName })
      .filter(([key]) => !SCREEN_FLAGS.has(key) && !(family === 'requests' && REQUEST_LEFT_OUT.has(key)))
      .map(([key, entry]) => [typeof entry === 'number' ? AMOUNT_KEYS[key] ?? key : key, shape(entry)]));
  };
  const { currency, employment_types: _types, blocks, unvalued, unassigned, ...rest } = cost;
  const named = {
    currency,
    ...rest,
    [BLOCK_KEYS.unvalued]: unvalued,
    ...(unassigned ? { [BLOCK_KEYS.unassigned]: unassigned } : {}),
    [BLOCK_KEYS.blocks]: blocks.map((block) => ({
      contract_type: block.employment_type_id ? typeNames.get(block.employment_type_id) ?? null : null,
      ...block,
    })),
  };
  return shape(named) as Record<string, unknown>;
}

/**
 * The one builder of the `cost` block that get_entity_context and get_entity_detail give on a
 * project and a request (Kad and the MCP server). It reads the costs as the Costs tab reads them,
 * with the person's level of `portfolio_costs` and their data access (the transaction of the
 * context is theirs): the same service, the same view, the same answer as `GET .../:id/costs`. It
 * computes nothing: no sum, no rounding, no masking of its own. The daily rates are only those the
 * Costs tab shows the person (the detailed view); Kad neither reads nor writes the rate settings.
 */
@Injectable()
export class AiRecordCostsService {
  constructor(
    private readonly policy: AiPolicyService,
    private readonly costs: PortfolioCostsService,
    private readonly baselines: PortfolioCostBaselinesService,
  ) {}

  async costBlock(context: AiExecutionContextWithManager, family: AiCostFamily, recordId: string): Promise<AiRecordCostBlock> {
    const access = await this.policy.effectiveAccess(context, context.manager);
    const language = await personWriteLanguage(context.manager, context.tenantId, context.userId, context.screenLanguage);
    const words = costRightWords(language);
    if (!hasLevel(access, 'portfolio_costs', 'reader')) return { fields_withheld: [noRight(words)] };
    const view = costsViewOf(access);
    // The person's time zone dates the hours logged and today, as the Costs tab's `?tz=` does.
    const opts = {
      manager: context.manager, timeZone: context.timeZone, readsBudget: hasLevel(access, 'budget', 'reader'),
      readsContributors: hasLevel(access, 'portfolio_settings', 'reader'),
    };
    const cost = family === 'projects'
      ? await this.baselines.projectCosts(context.tenantId, recordId, view, opts, {
        member: hasLevel(access, 'portfolio_costs', 'member'),
        admin: hasLevel(access, 'portfolio_costs', 'admin'),
      })
      : await this.costs.requestCosts(context.tenantId, recordId, view, opts);

    const withheld: AiWithheldField[] = view === 'reader' ? [noDetail(words)] : [];
    const budget = family === 'projects' ? (cost as ProjectCosts).budget : null;
    if (budget?.state === 'not_frozen') withheld.push(notFrozen(await projectStatus(context, recordId), words));
    if (budget?.state === 'frozen' && budget.currency_changed) withheld.push(CURRENCY_CHANGED);
    const partial: AiWithheldField[] = cost.hidden_lines || (budget?.state === 'frozen' && budget.baseline.hidden_lines) ? [HIDDEN_LINES] : [];
    return {
      cost: kadCostView(cost, family, language),
      ...(withheld.length ? { fields_withheld: withheld } : {}),
      ...(partial.length ? { fields_partial: partial } : {}),
    };
  }
}

/** A project's status, which says why its budget is not frozen. */
async function projectStatus(context: AiExecutionContextWithManager, projectId: string): Promise<string> {
  const [row]: Array<{ status: string }> = await context.manager.query(
    `SELECT status FROM portfolio_projects WHERE tenant_id = $1 AND id = $2`,
    [context.tenantId, projectId],
  );
  return String(row?.status ?? '');
}

/** The project or the request a cost write of Kad acts on, named as the card shows it. */
export type AiCostOwner = { family: AiCostFamily; id: string; ref: string; label: string };

const OWNER_TABLES: Readonly<Record<AiCostFamily, { table: string; prefix: string }>> = {
  projects: { table: 'portfolio_projects', prefix: 'PRJ' },
  requests: { table: 'portfolio_requests', prefix: 'REQ' },
};

/**
 * The record of a cost write, as the routes of its Costs tab find it (`costsOwner`): the read of
 * projects or requests, then a record the person may open (a Business Contributor's participation,
 * at reader level), by UUID or reference (PRJ-5, REQ-1).
 */
export async function resolveAiCostOwner(
  context: AiExecutionContextWithManager,
  policy: AiPolicyService,
  family: AiCostFamily,
  ref: string,
): Promise<AiCostOwner> {
  await policy.assertEntityTypeReadRight(context, family, context.manager);
  const id = await resolveAiEntityReference(context.manager, context.tenantId, family, ref);
  if (!id) throw entityNotFound(family, String(ref ?? '').trim());
  await assertRecordInWriteScope(context, family, id, 'reader');
  const { table, prefix } = OWNER_TABLES[family];
  const [row]: Array<{ item_number: number | null; name: string }> = await context.manager.query(
    `SELECT item_number, name FROM ${table} WHERE tenant_id = $1 AND id = $2`,
    [context.tenantId, id],
  );
  if (!row) throw entityNotFound(family, String(ref ?? '').trim());
  return { family, id, ref: row.item_number ? `${prefix}-${row.item_number}` : id, label: row.name };
}

/** The refusal of a line that is not linked to the record, or that the person does not read: the screen's words. */
export const COST_LINE_NOT_LINKED = { code: 'COST_LINE_NOT_LINKED', message: 'This budget line is not linked here.' };

/** A share as the card shows it: "30 %", "5 % (carried over from 2026)", "3000 EUR", or the whole line. */
export function costShareText({ share, share_from }: YearShare, currency: string): string {
  return costShareWords('en', share, currency, share_from);
}

/**
 * The costs of the record as the person reads them (the view without persons: the writes need the
 * lines, the cost nature dimension and the currency only), for the card of a cost write.
 */
export async function readAiCostOwnerCosts(costs: PortfolioCostsService, context: AiExecutionContextWithManager, owner: AiCostOwner): Promise<RecordCosts> {
  const opts = { manager: context.manager, timeZone: context.timeZone, readsBudget: false };
  return owner.family === 'projects'
    ? costs.projectCosts(context.tenantId, owner.id, 'reader', opts)
    : costs.requestCosts(context.tenantId, owner.id, 'reader', opts);
}

/** A not-linked line, refused as the Costs tab's routes refuse it. */
export function costLineNotLinked(): NotFoundException {
  return new NotFoundException(COST_LINE_NOT_LINKED);
}
