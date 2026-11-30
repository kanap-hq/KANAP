import { createHash } from 'node:crypto';
import { isRateLimitEnabled, RATE_LIMITS } from '../common/rate-limit';
import { HitCounter, HitRule } from '../common/rate-limit-store';

/**
 * Current passwords refused by a change of one's own password (`POST /auth/change-password`), per
 * person in a tenant and whatever the client address (`RATE_LIMITS.authPasswordChangeFailures`):
 * five refusals within 15 minutes, then every change of that person is refused for the next 15
 * minutes with a 429. Counted apart from the sign-in attempts (login-attempt-limit.ts): a block here
 * leaves the sign-in open.
 *
 * The attempt is counted when it starts, before the check of the current password, in one
 * statement: changes sent at the same moment cannot pass the limit together. A change that does
 * not end on a refused current password (a new password the rule refuses, a server error) is
 * taken back; a change that succeeds clears the count.
 *
 * The key is a SHA-256 of the tenant and the person's id: nothing of them is kept in clear. It counts
 * in the counter of the sign-in attempts (`LoginAttemptLimit.passwordChanges`): in the memory of one
 * API process, in `rate_limit_hits` with several. `RATE_LIMIT_ENABLED=false` turns it off with the
 * other limits.
 */

const RULE: HitRule = {
  limit: RATE_LIMITS.authPasswordChangeFailures.limit,
  ttl: RATE_LIMITS.authPasswordChangeFailures.ttl,
  blockDuration: RATE_LIMITS.authPasswordChangeFailures.ttl,
};

export function passwordChangeAttemptKey(tenantId: string | null | undefined, userId: string): string {
  return createHash('sha256').update(['password-change-attempts', tenantId ?? '-', userId].join('\n')).digest('hex');
}

export type PasswordChangeAttempt = {
  key: string;
  /** Attempts counted in the window, this one included. */
  hits: number;
  /** The person is over the limit: the change is refused before the check. */
  blocked: boolean;
  /** Seconds until the person may try again, when blocked. */
  retryAfterSeconds: number;
  /** The window the attempt was counted in, to take it back (`withdraw`). */
  window: string;
};

export class PasswordChangeAttemptLimit {
  constructor(private readonly counter: HitCounter) {}

  /** Counts a change of the person's own password. */
  async begin(tenantId: string | null | undefined, userId: string): Promise<PasswordChangeAttempt> {
    const key = passwordChangeAttemptKey(tenantId, userId);
    if (!isRateLimitEnabled()) return { key, hits: 0, blocked: false, retryAfterSeconds: 0, window: '' };
    const outcome = await this.counter.hit(key, RULE);
    return {
      key,
      hits: outcome.hits,
      blocked: outcome.blocked,
      retryAfterSeconds: outcome.blocked ? Math.max(1, Math.ceil(outcome.retryAfterMs / 1000)) : 0,
      window: outcome.window,
    };
  }

  /** The current password was refused: the last refusal of the window starts the block. True when this one started it. */
  async refused(attempt: PasswordChangeAttempt): Promise<boolean> {
    if (!isRateLimitEnabled() || attempt.hits < RULE.limit) return false;
    await this.counter.block(attempt.key, RULE.blockDuration);
    return true;
  }

  /** The change ended otherwise than on a refused current password: the attempt is taken back. */
  async withdraw(attempt: PasswordChangeAttempt): Promise<void> {
    if (!isRateLimitEnabled() || attempt.blocked) return;
    await this.counter.release(attempt.key, attempt.window);
  }

  /** The password was changed: the person starts again from zero. */
  async succeeded(attempt: PasswordChangeAttempt): Promise<void> {
    if (!isRateLimitEnabled()) return;
    await this.counter.clear(attempt.key);
  }
}
