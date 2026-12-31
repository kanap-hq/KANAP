import { BadRequestException } from '@nestjs/common';

export const YEAR_OUT_OF_RANGE = 'YEAR_OUT_OF_RANGE';

/** The refusal of a year, coded for the screens: `errors:YEAR_OUT_OF_RANGE`. */
export function yearRefusal(value: unknown, min: number, max: number): { code: string; message: string; params: { value: string; min: number; max: number } } {
  const shown = String(value).slice(0, 20);
  return { code: YEAR_OUT_OF_RANGE, message: `"${shown}" is not a year between ${min} and ${max}.`, params: { value: shown, min, max } };
}

export function isYearBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** A whole year within the bounds, or a 400 naming them. */
export function requireYear(value: unknown, min: number, max: number): number {
  if (!isYearBetween(value, min, max)) throw new BadRequestException(yearRefusal(value, min, max));
  return value;
}
