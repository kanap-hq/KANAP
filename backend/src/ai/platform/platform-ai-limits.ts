import { AI_LIMIT_OUT_OF_RANGE, assertWholeNumberInBounds } from '../ai-limit-bounds';

export { AI_LIMIT_OUT_OF_RANGE };

/**
 * The bounds of the included model's limits. The platform page reads them from the configuration
 * route (`limit_bounds`), so the screen refuses what the server refuses.
 */
export const PLATFORM_AI_LIMIT_BOUNDS = {
  rate_limit_tenant_per_minute: { min: 1, max: 1_000 },
  rate_limit_user_per_hour: { min: 1, max: 10_000 },
  monthly_message_limit: { min: 0, max: 1_000_000 },
} as const;

export type PlatformAiLimitField = keyof typeof PLATFORM_AI_LIMIT_BOUNDS;

/** A limit given (not null) must be a whole number within its bounds: a 400 with its code otherwise. */
export function assertPlatformAiLimit(field: PlatformAiLimitField, value: unknown): void {
  assertWholeNumberInBounds(field, value, PLATFORM_AI_LIMIT_BOUNDS[field]);
}
