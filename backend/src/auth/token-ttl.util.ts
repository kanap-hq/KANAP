/**
 * Duration parsing shared by every token family (access, refresh, reset, invitation). The access
 * token is read from the file here; the refresh token and the two links are installation settings
 * (installation/security-installation-settings.domain.ts), whose reading of the file uses these
 * parsers as they are.
 */

export const DEFAULT_ACCESS_TOKEN_TTL = '15m';
export const DEFAULT_REFRESH_TOKEN_TTL = '4h';
export const DEFAULT_PASSWORD_RESET_TTL = '1h';
export const DEFAULT_INVITE_LINK_TTL = '7d';

/** A whole number followed by s, m, h or d. `parseDurationMs` accepts nothing else. */
const TOKEN_DURATION = /^(\d+)(s|m|h|d)$/;

/**
 * Same timespan shape as the `ms` package `jwt.sign` uses for a string `expiresIn`
 * (`30m`, `2 hours`, `2 days`). A string longer than 100 characters is refused, as `ms` refuses it.
 */
const RESET_TIMESPAN = /^(-?(?:\d+)?\.?\d+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?$/i;

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/**
 * Milliseconds of a token duration. A value that is not a whole number followed by s, m, h or d
 * returns `fallbackMs`: callers pass their family's own default (15 minutes when omitted).
 */
export function parseDurationMs(duration: string, fallbackMs = FIFTEEN_MINUTES_MS): number {
  const match = duration.match(TOKEN_DURATION);
  if (!match) return fallbackMs;
  const value = parseInt(match[1], 10);
  const unit = match[2];
  switch (unit) {
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    default: return fallbackMs;
  }
}

export function parseDurationSec(duration: string, fallbackMs = FIFTEEN_MINUTES_MS): number {
  return Math.floor(parseDurationMs(duration, fallbackMs) / 1000);
}

/**
 * Warning for an access token lifetime `parseDurationMs` will not read. An empty value keeps the
 * 15 minutes default and is not a warning; a value that does not match keeps it too, and the
 * warning says so. (The refresh token is warned about by the installation settings.)
 */
export function tokenDurationWarning(name: 'JWT_ACCESS_TOKEN_TTL', raw: string | undefined): string | null {
  if (raw == null || raw === '') return null;
  if (TOKEN_DURATION.test(raw)) return null;
  return `[CONFIG] ${name} is ${JSON.stringify(raw)}: it is not a number followed by s, m, h or d, so the token lasts 15 minutes. Set ${name} to a duration such as ${DEFAULT_ACCESS_TOKEN_TTL}.`;
}

/**
 * Lifetime passed to `jwt.sign` for a link that sets a password: a reset link
 * (`PASSWORD_RESET_TTL`, 1 hour) or an invitation link (`INVITE_LINK_TTL`, 7 days).
 *
 * A positive whole number is a number of seconds. Any other non-empty value is a timespan
 * string. `jwt.sign` throws on a number that is not an integer and on a string it cannot read,
 * so those values keep the family's default instead. Blank keeps it with no substitution to report.
 */
export function parseLinkTtl(raw: string | undefined, fallback: string): string | number {
  if (raw == null) return fallback;
  const trimmed = raw.trim();
  if (trimmed === '') return fallback;
  const num = Number(trimmed);
  if (!Number.isNaN(num) && num > 0) {
    return Number.isInteger(num) ? num : fallback;
  }
  if (trimmed.length <= 100 && RESET_TIMESPAN.test(trimmed)) return trimmed;
  return fallback;
}

const MINUTES_PER_UNIT: Array<[RegExp, number]> = [
  [/^(ms|msecs?|milliseconds?)$/, 1 / 60000],
  [/^(s|secs?|seconds?)$/, 1 / 60],
  [/^(m|mins?|minutes?)$/, 1],
  [/^(h|hrs?|hours?)$/, 60],
  [/^(d|days?)$/, 24 * 60],
  [/^(w|weeks?)$/, 7 * 24 * 60],
  [/^(y|yrs?|years?)$/, 365.25 * 24 * 60],
];

/** The units of the `ms` package, in milliseconds, as `jwt.sign` reads a string lifetime. */
const MS_PER_UNIT: Array<[RegExp, number]> = [
  [/^(ms|msecs?|milliseconds?)$/, 1],
  [/^(s|secs?|seconds?)$/, 1000],
  [/^(m|mins?|minutes?)$/, 60 * 1000],
  [/^(h|hrs?|hours?)$/, 60 * 60 * 1000],
  [/^(d|days?)$/, 24 * 60 * 60 * 1000],
  [/^(w|weeks?)$/, 7 * 24 * 60 * 60 * 1000],
  [/^(y|yrs?|years?)$/, 365.25 * 24 * 60 * 60 * 1000],
];

/**
 * Whole seconds of a lifetime `parseLinkTtl` returned, as `jwt.sign` adds it to the issue time: a
 * number is seconds, a string is read as the `ms` package reads it (no unit: milliseconds), then
 * rounded down. NaN for a string it cannot read.
 */
export function linkTtlSeconds(ttl: string | number): number {
  if (typeof ttl === 'number') return ttl;
  const match = ttl.trim().match(RESET_TIMESPAN);
  if (!match) return Number.NaN;
  const unit = (match[2] ?? 'ms').toLowerCase();
  const perUnit = MS_PER_UNIT.find(([pattern]) => pattern.test(unit))?.[1] ?? 1;
  return Math.floor((parseFloat(match[1]) * perUnit) / 1000);
}

/**
 * Whole minutes (at least 1) of a link's lifetime, read as `jwt.sign` reads it: a number is
 * seconds, a string without a unit is milliseconds. The e-mail that carries the link states this
 * duration.
 */
export function linkTtlMinutes(ttl: string | number): number {
  if (typeof ttl === 'number') return Math.max(1, Math.round(ttl / 60));
  const match = ttl.trim().match(RESET_TIMESPAN);
  if (!match) return 1;
  const unit = (match[2] ?? 'ms').toLowerCase();
  const perUnit = MINUTES_PER_UNIT.find(([pattern]) => pattern.test(unit))?.[1] ?? 1 / 60000;
  return Math.max(1, Math.round(parseFloat(match[1]) * perUnit));
}
