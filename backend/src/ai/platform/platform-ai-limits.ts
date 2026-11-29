import { BadRequestException } from '@nestjs/common';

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

/** The refusal of a limit out of its bounds; its sentence names them (`params.min`, `params.max`). */
export const AI_LIMIT_OUT_OF_RANGE = 'AI_LIMIT_OUT_OF_RANGE';

/** A limit given (not null) must be a whole number within its bounds: a 400 with its code otherwise. */
export function assertPlatformAiLimit(field: PlatformAiLimitField, value: unknown): void {
  if (value === undefined || value === null) return;
  const { min, max } = PLATFORM_AI_LIMIT_BOUNDS[field];
  if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) return;
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    code: AI_LIMIT_OUT_OF_RANGE,
    field,
    message: `${field} must be a whole number from ${min} to ${max}.`,
    params: { min, max },
  });
}
