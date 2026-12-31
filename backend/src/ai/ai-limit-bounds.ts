import { BadRequestException } from '@nestjs/common';

/** The refusal of a number out of its bounds; its sentence names them (`params.min`, `params.max`). */
export const AI_LIMIT_OUT_OF_RANGE = 'AI_LIMIT_OUT_OF_RANGE';

export type WholeNumberBounds = { readonly min: number; readonly max: number };

/**
 * The days of a workspace's assistant settings (conversation retention, key lifetime): ten years
 * at most. The Kad page reads them from the settings route (`day_bounds`).
 */
export const AI_SETTINGS_DAY_BOUNDS = { min: 1, max: 3650 } as const;

/** The timeout of a model of the registry: ten minutes at most, for the assistant and the agents. */
export const AI_MODEL_TIMEOUT_MS_BOUNDS = { min: 1, max: 600_000 } as const;

/** The timeout a model applies: one saved above the maximum, before there was one, counts as the maximum. */
export function modelTimeoutMs(saved: number | null | undefined): number | null {
  return saved == null ? null : Math.min(saved, AI_MODEL_TIMEOUT_MS_BOUNDS.max);
}

/** A number given (not null) must be a whole number within its bounds: a 400 with its code otherwise. */
export function assertWholeNumberInBounds(field: string, value: unknown, bounds: WholeNumberBounds): void {
  if (value === undefined || value === null) return;
  const { min, max } = bounds;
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
