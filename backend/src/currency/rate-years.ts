import { isYearBetween } from '../common/year-range';

/** The years the exchange rates cover. */
const RATE_YEAR_MIN = 1990;
const RATE_YEAR_MAX = 2100;

export const isRateYear = (year: unknown): year is number => isYearBetween(year, RATE_YEAR_MIN, RATE_YEAR_MAX);
