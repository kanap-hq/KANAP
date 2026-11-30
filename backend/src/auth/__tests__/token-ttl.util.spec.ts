/**
 * Token durations: a valid value is read as written, an invalid one keeps the caller's
 * fallback (15 minutes when none is given), and the startup warning of the access token names the
 * duration used. The refresh token and the links are read through these parsers by the
 * installation settings (installation-security-settings.spec.ts).
 */
import * as assert from 'node:assert/strict';
import {
  DEFAULT_INVITE_LINK_TTL,
  DEFAULT_PASSWORD_RESET_TTL,
  DEFAULT_REFRESH_TOKEN_TTL,
  linkTtlMinutes,
  linkTtlSeconds,
  parseDurationMs,
  parseDurationSec,
  parseLinkTtl,
  tokenDurationWarning,
} from '../token-ttl.util';

const MIN = 60 * 1000;
const FOUR_HOURS = 4 * 60 * MIN;

assert.equal(parseDurationMs('30s'), 30 * 1000);
assert.equal(parseDurationMs('15m'), 15 * MIN);
assert.equal(parseDurationMs('4h'), FOUR_HOURS);
assert.equal(parseDurationMs('2d'), 2 * 24 * 60 * MIN);
assert.equal(parseDurationMs('4h', 1), FOUR_HOURS, 'a valid value ignores the fallback');

assert.equal(parseDurationMs('4 hours'), 15 * MIN, 'no fallback: 15 minutes');
assert.equal(parseDurationMs(''), 15 * MIN);
const refreshFallback = parseDurationMs(DEFAULT_REFRESH_TOKEN_TTL);
assert.equal(refreshFallback, FOUR_HOURS);
assert.equal(parseDurationMs('4 hours', refreshFallback), FOUR_HOURS);
assert.equal(parseDurationMs('1.5h', refreshFallback), FOUR_HOURS);
assert.equal(parseDurationSec('4 hours', refreshFallback), 4 * 60 * 60);
assert.equal(parseDurationSec('4 hours'), 15 * 60);

assert.equal(tokenDurationWarning('JWT_ACCESS_TOKEN_TTL', undefined), null);
assert.equal(tokenDurationWarning('JWT_ACCESS_TOKEN_TTL', ''), null);
assert.equal(tokenDurationWarning('JWT_ACCESS_TOKEN_TTL', '30m'), null);
assert.equal(
  tokenDurationWarning('JWT_ACCESS_TOKEN_TTL', '15 minutes'),
  '[CONFIG] JWT_ACCESS_TOKEN_TTL is "15 minutes": it is not a number followed by s, m, h or d, so the token lasts 15 minutes. Set JWT_ACCESS_TOKEN_TTL to a duration such as 15m.',
);

// Links that set a password: a reset link lasts 1 hour, an invitation 7 days, each by default.
assert.equal(DEFAULT_PASSWORD_RESET_TTL, '1h');
assert.equal(DEFAULT_INVITE_LINK_TTL, '7d');
assert.equal(parseLinkTtl(undefined, '7d'), '7d');
assert.equal(parseLinkTtl('  ', '7d'), '7d');
assert.equal(parseLinkTtl('72h', '7d'), '72h');
assert.equal(parseLinkTtl('86400', '7d'), 86400);
assert.equal(parseLinkTtl('1.5', '7d'), '7d', 'jwt.sign refuses a fraction of a second');
assert.equal(parseLinkTtl('next week', '1h'), '1h');

// The seconds jwt.sign adds to the issue time.
assert.equal(linkTtlSeconds('7d'), 7 * 24 * 3600);
assert.equal(linkTtlSeconds('1.5h'), 5400);
assert.equal(linkTtlSeconds('2 days'), 2 * 24 * 3600);
assert.equal(linkTtlSeconds('1y'), 31_557_600);
assert.equal(linkTtlSeconds('1500ms'), 1);
assert.equal(linkTtlSeconds('1500'), 1, 'a string without a unit is milliseconds');
assert.equal(linkTtlSeconds(3600), 3600, 'a number is seconds');
assert.ok(Number.isNaN(linkTtlSeconds('soon')));

// The e-mail states the lifetime in minutes, read as jwt.sign reads it.
assert.equal(linkTtlMinutes('7d'), 7 * 24 * 60);
assert.equal(linkTtlMinutes('1h'), 60);
assert.equal(linkTtlMinutes('30m'), 30);
assert.equal(linkTtlMinutes('2 days'), 2 * 24 * 60);
assert.equal(linkTtlMinutes('1w'), 7 * 24 * 60);
assert.equal(linkTtlMinutes('90 mins'), 90);
assert.equal(linkTtlMinutes('1.5h'), 90);
assert.equal(linkTtlMinutes(3600), 60, 'a number is seconds');
assert.equal(linkTtlMinutes(20), 1, 'at least one minute');

console.log('token-ttl.util.spec: ok');
