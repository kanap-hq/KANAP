/**
 * Time reading shared by the two agent ingestion pollers (helpdesk ticketing
 * and monitoring alerts). Both decide when an item may be picked up again and
 * when a source object last changed, so both need the same two questions
 * answered the same way.
 *
 * The failure streak and the scheduled-poll cooldown stay in each poller: they
 * read that poller's own ingestion state, not a shared value.
 */

import type { AiAgentWorkItem } from '../entities/ai-agent-work-item.entity';

/** Milliseconds of a date a source can hand us, or `null` when it hands us none. */
export function parseDateMs(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * May this work item be taken now? An item with no next attempt is always
 * ready; an unreadable date is ready too, so a bad value never parks it.
 */
export function workItemReady(item: AiAgentWorkItem, now: Date): boolean {
  if (!item.next_attempt_at) {
    return true;
  }
  const nextAttempt = item.next_attempt_at instanceof Date ? item.next_attempt_at : new Date(item.next_attempt_at);
  return !Number.isFinite(nextAttempt.getTime()) || nextAttempt.getTime() <= now.getTime();
}