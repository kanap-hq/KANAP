/** The hours of a working day: logged hours become days by this ratio, everywhere in the portfolio. */
export const HOURS_PER_DAY = 8;

/** Logged hours as days, rounded to one decimal (reports, contributor figures, a project's actual effort). */
export function hoursToDays(hours: number): number {
  return Math.round((hours / HOURS_PER_DAY) * 10) / 10;
}
