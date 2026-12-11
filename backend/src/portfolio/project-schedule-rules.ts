import { BadRequestException } from '@nestjs/common';
import { applicationDayOf } from '../applications/application-rules';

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
