import { minLength } from 'class-validator';

/**
 * The rule of a password a person chooses, the same for an invitation, a reset and a change of
 * one's own password: at least this many characters, counted as `@MinLength` counts them.
 */
export const PASSWORD_MIN_LENGTH = 8;

/** Whether `password` follows the rule. */
export function passwordFollowsRule(password: unknown): password is string {
  return typeof password === 'string' && minLength(password, PASSWORD_MIN_LENGTH);
}
