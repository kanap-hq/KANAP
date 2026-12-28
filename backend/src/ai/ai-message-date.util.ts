import { isoDateTimeInTimeZone, knownTimeZone } from '../common/csv-sheet';

/**
 * A person's message as the model reads it: opened by the moment it was sent, in their zone, as
 * `[Sunday 2026-12-27T17:32+01:00]`. The stored moment never changes, so the instructions, the tools
 * and the earlier messages stay the same from one question to the next and the providers reuse them;
 * a clock in the instructions made them read the conversation again at each question.
 */
export function withSentAt(content: string, sentAt: Date | string | null | undefined, timeZone: string | null | undefined): string {
  const date = sentAt ? new Date(sentAt) : null;
  if (!date || Number.isNaN(date.getTime())) return content;
  const zone = knownTimeZone(timeZone) ?? 'UTC';
  const local = isoDateTimeInTimeZone(date, zone) ?? date.toISOString();
  const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long' }).format(date);
  return `[${day} ${local.replace(/^(.{16}):\d{2}(?:\.\d+)?/, '$1')}] ${content}`;
}
