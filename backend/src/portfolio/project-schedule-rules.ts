import { BadRequestException } from '@nestjs/common';
import { applicationDayOf } from '../applications/application-rules';

/** The date fields a project write sets from its body. */
export const PROJECT_DAY_FIELDS = ['planned_start', 'planned_end', 'deadline', 'not_before'] as const;
export type ProjectDayField = (typeof PROJECT_DAY_FIELDS)[number];

const DAY = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/;

/**
 * The day a project write sets in a date field: `YYYY-MM-DD`, or null for a blank or null value.
 * A date-time keeps its day, as the database does when it casts one to a date. Anything else (a
 * day that does not exist, another text, a number) is refused with a 400 `date_invalid` naming
 * the field, never the value.
 */
export function projectDayOf(value: unknown, field: ProjectDayField): string | null {
  if (value == null || value === '') return null;
  const refuse = () => new BadRequestException({ code: 'date_invalid', message: `${field} is not a valid date. Use YYYY-MM-DD.`, params: { field } });
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw refuse();
    return applicationDayOf(value);
  }
  const match = typeof value === 'string' ? DAY.exec(value.trim()) : null;
  if (!match) throw refuse();
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw refuse();
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** The code of the refusal, translated by the screen (`errors.json`) and read by the CSV import. */
export const NOT_BEFORE_AFTER_DEADLINE = 'not_before_after_deadline';

/**
 * The two days of a project's "not before" date and deadline when the first comes after the second,
 * else null. Equal days are accepted. The days are read by their local parts (`applicationDayOf`):
 * the database driver reads a `date` column at midnight in the server's zone.
 */
export function notBeforeAfterDeadline(dates: { not_before?: unknown; deadline?: unknown }): { notBefore: string; deadline: string } | null {
  const notBefore = applicationDayOf(dates.not_before);
  const deadline = applicationDayOf(dates.deadline);
  return notBefore && deadline && notBefore > deadline ? { notBefore, deadline } : null;
}

export function notBeforeAfterDeadlineMessage(days: { notBefore: string; deadline: string }): string {
  return `The not-before date (${days.notBefore}) cannot come after the deadline (${days.deadline}).`;
}

/**
 * 400 `not_before_after_deadline` when the project's resulting values put its "not before" date
 * after its deadline: creation, conversion of a request and update (a change of one date is
 * compared with the other one stored).
 */
export function assertProjectScheduleDates(dates: { not_before?: unknown; deadline?: unknown }): void {
  const days = notBeforeAfterDeadline(dates);
  if (!days) return;
  throw new BadRequestException({ code: NOT_BEFORE_AFTER_DEADLINE, message: notBeforeAfterDeadlineMessage(days), params: days });
}
