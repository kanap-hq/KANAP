import { BadRequestException } from '@nestjs/common';
import type { BudgetNature } from '../spend/budget-nature';
import type { AiPolicyService } from './ai-policy.service';
import type { AiExecutionContextWithManager } from './ai.types';
import { aiScreenName } from './ai-unread-families';
import { ANALYTICS_CSV_PREFIX, ANALYTICS_VALUE_ORDER_SQL, AnalyticsAxisInfo, axisAppliesTo, isAxisActive } from '../analytics/analytics-axes.util';

/** One analytics dimension a budget line can be given a value on, as the prompt lists it. */
export type AnalyticsDimensionPromptEntry = {
  /** The field key for create_business_record / update_business_record. */
  key: string;
  name: string;
  /** The readable line types it applies to. */
  used_for: Array<'opex' | 'capex'>;
  /** A new line of those types must be given a value on it (`axisRequiredFor`). */
  required: boolean;
};

export type AnalyticsDimensionsPromptContext = AnalyticsDimensionPromptEntry[];

/**
 * The analytics dimensions OPEX and CAPEX lines may be given a value on, each
 * listed once: the enabled dimensions, in display order, with the line types
 * the user can read that they apply to, each under its key `analytics:<code>`
 * (as on the query side). Empty when the tenant has no enabled dimension.
 * `required`: a new line of a `used_for` type must be given a value on it.
 * Undefined when the user reads neither line type.
 */
export function analyticsDimensionsAiContext(
  axes: AnalyticsAxisInfo[],
  readableTypes: readonly string[],
): AnalyticsDimensionsPromptContext | undefined {
  // One budget family: a reader of it may give a value on any dimension that applies to a line.
  const scopes: Array<'opex' | 'capex'> = readableTypes.includes('budget_lines') ? ['opex', 'capex'] : [];
  if (scopes.length === 0) return undefined;
  return axes
    .filter((axis) => axis.status === 'enabled')
    .map((axis) => ({
      key: `${ANALYTICS_CSV_PREFIX}${axis.code}`,
      name: axis.name,
      used_for: scopes.filter((scope) => axisAppliesTo(axis, scope)),
      // Listed dimensions are enabled and apply to every `used_for` type: the setting is the rule.
      required: axis.required === true,
    }))
    .filter((entry) => entry.used_for.length > 0);
}

/** Keep a clarification distinct from a missing record, including on a history read. */
export class AnalyticsDimensionAmbiguity extends BadRequestException {
  constructor(ref: string, names: string[]) {
    super(`"${ref}" matches several dimensions. Ask the person which dimension: ${names.join(', ')}.`);
  }
}

/**
 * A name can be another dimension's code. Count each dimension once even if both its name
 * and its code match. The key analytics:<code> addresses only that code.
 */
export function analyticsDimensionByReference(
  axes: readonly AnalyticsAxisInfo[],
  ref: string,
  allowId = false,
): AnalyticsAxisInfo | undefined {
  const wanted = ref.trim().toLowerCase();
  if (wanted.startsWith(ANALYTICS_CSV_PREFIX)) {
    const code = wanted.slice(ANALYTICS_CSV_PREFIX.length).trim();
    return axes.find((axis) => axis.code.toLowerCase() === code);
  }
  const matches = new Map(axes
    .filter((axis) => axis.code.toLowerCase() === wanted || axis.name.trim().toLowerCase() === wanted || (allowId && axis.id === wanted))
    .map((axis) => [axis.id, axis]));
  if (matches.size > 1) {
    throw new AnalyticsDimensionAmbiguity(ref, Array.from(matches.values(), (axis) => axis.name));
  }
  return matches.values().next().value;
}

/**
 * What a write tool says when it is given a value without its dimension (or with a dimension it
 * does not know): the workspace's enabled dimensions, each by its name and its key
 * `analytics:<code>`, so that Kad asks the person which one; never a dimension picked for them. A
 * workspace without any enabled dimension is a normal state, said as such.
 */
export function analyticsDimensionChoiceText(axes: ReadonlyArray<Pick<AnalyticsAxisInfo, 'name' | 'code' | 'status' | 'disabled_at'>>): string {
  const enabled = axes.filter((axis) => isAxisActive(axis));
  if (enabled.length === 0) {
    return `This workspace has no enabled analytics dimension: a value can be given only once an administrator adds one (${aiScreenName(['masterData', 'analyticsDimensions'], null)}). Tell the person so.`;
  }
  return `Ask the person which dimension: ${enabled.map((axis) => `${axis.name} (${ANALYTICS_CSV_PREFIX}${axis.code})`).join(', ')}.`;
}

type AnalyticsChoice = { axis_id: string; name: string; applies_to: BudgetNature | null };

/** Read the picker for previews and filter discovery, including values no line holds. */
export async function readAnalyticsChoices(
  context: AiExecutionContextWithManager,
  policy: AiPolicyService | undefined,
  axisIds: string[],
  scope?: BudgetNature,
): Promise<AnalyticsChoice[] | 'withheld' | 'large'> {
  if (!await policy?.canReadEntityType(context, 'analytics_categories', context.manager)) return 'withheld';
  // Keep the sample workspace's 45 choices together. Never present a partial list as complete.
  const limit = 64;
  const rows: AnalyticsChoice[] = await context.manager.query(
    `SELECT c.axis_id, c.name, c.applies_to FROM analytics_categories c
      WHERE c.tenant_id = $1 AND c.axis_id = ANY($2::uuid[])
        AND c.status = 'enabled' AND (c.disabled_at IS NULL OR c.disabled_at > NOW())
        AND ($3::text IS NULL OR c.applies_to IS NULL OR c.applies_to = $3)
      ORDER BY c.axis_id, ${ANALYTICS_VALUE_ORDER_SQL} LIMIT $4`,
    [context.tenantId, axisIds, scope ?? null, limit + 1],
  );
  return rows.length > limit ? 'large' : rows;
}
