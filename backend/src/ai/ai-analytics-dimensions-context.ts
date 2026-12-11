import { ANALYTICS_CSV_PREFIX, AnalyticsAxisInfo, axisAppliesTo, isAxisActive } from '../analytics/analytics-axes.util';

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

/**
 * What a write tool says when it is given a value without its dimension (or with a dimension it
 * does not know): the workspace's enabled dimensions, each by its name and its key
 * `analytics:<code>`, so that Kad asks the person which one; never a dimension picked for them. A
 * workspace without any enabled dimension is a normal state, said as such.
 */
export function analyticsDimensionChoiceText(axes: ReadonlyArray<Pick<AnalyticsAxisInfo, 'name' | 'code' | 'status' | 'disabled_at'>>): string {
  const enabled = axes.filter((axis) => isAxisActive(axis));
  if (enabled.length === 0) {
    return 'This workspace has no enabled analytics dimension: a value can be given only once an administrator adds one (Master data › Analytics dimensions). Tell the person so.';
  }
  return `Ask the person which dimension: ${enabled.map((axis) => `${axis.name} (${ANALYTICS_CSV_PREFIX}${axis.code})`).join(', ')}.`;
}
