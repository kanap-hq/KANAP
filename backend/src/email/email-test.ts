import type { SmtpTimeouts } from './transports/smtp.transport';

/**
 * The test of the installation's e-mail settings (Administration > Installation > Email): one
 * message to the person who asks, through a transport of its own, out of the queue, with short
 * waits. The answer and the server log carry a code, never what the mail server or Resend said:
 * their messages name the host, its address and port, and repeat the user or the sender.
 */

/**
 * The waits of the test's SMTP connection, then of the whole test. At the deadline the send is
 * aborted and its socket destroyed at once: a slow server cannot deliver after the answer.
 */
export const EMAIL_TEST_TIMEOUTS: SmtpTimeouts = { connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 10_000, socketCloseTimeout: 0 };
export const EMAIL_TEST_DEADLINE_MS = 15_000;

export const EMAIL_TEST_CODES = [
  // Nothing was sent.
  'email_test_recipient_not_real',
  'email_test_incomplete',
  // The SMTP server.
  'email_test_host_not_found',
  'email_test_connection_refused',
  'email_test_timeout',
  'email_test_certificate_rejected',
  'email_test_auth_rejected',
  'email_test_sender_rejected',
  // Resend.
  'email_test_resend_key_rejected',
  'email_test_resend_domain_not_verified',
  'email_test_resend_rate_limited',
  'email_test_failed',
] as const;
export type EmailTestCode = (typeof EMAIL_TEST_CODES)[number];

/**
 * The answer of a test. `redirected`, on a message that left: EMAIL_OVERRIDE sent it to the
 * override address instead of the person who asked (the address itself is never returned).
 */
export type EmailTestResult = { ok: boolean; code?: EmailTestCode; redirected?: boolean; tested_at: string };

type ProviderError = {
  code?: unknown;
  originalCode?: unknown;
  responseCode?: unknown;
  command?: unknown;
  message?: unknown;
};

const CERTIFICATE_CODES = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'CERT_SIGNATURE_FAILURE',
  'CERT_UNTRUSTED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'HOSTNAME_MISMATCH',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);
const HOST_NOT_FOUND_CODES = new Set(['EDNS', 'ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'EAI_FAIL']);
const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH']);
const RESEND_KEY_ERRORS = new Set(['invalid_api_key', 'missing_api_key', 'restricted_api_key']);
const RESEND_LIMIT_ERRORS = new Set(['rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded']);

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * The code of a failed test. nodemailer gives its own code (`EAUTH`, `EDNS`, `ETLS`, ...), the
 * system one under `originalCode` (`ECONNREFUSED`, a certificate's), the server's reply code and
 * the SMTP command; Resend its error name (`invalid_api_key`, `validation_error`, ...) and the HTTP
 * status (`responseCode`, resend.transport.ts). The message is read to tell a refused sender only.
 */
export function emailTestCode(provider: 'smtp' | 'resend', error: unknown): EmailTestCode {
  const failure = (error ?? {}) as ProviderError;
  const code = text(failure.code);
  const original = text(failure.originalCode);
  const status = typeof failure.responseCode === 'number' ? failure.responseCode : null;
  if (provider === 'resend') {
    if (RESEND_KEY_ERRORS.has(code) || status === 401) return 'email_test_resend_key_rejected';
    if (RESEND_LIMIT_ERRORS.has(code) || status === 429) return 'email_test_resend_rate_limited';
    if (code === 'invalid_from_address') return 'email_test_sender_rejected';
    // Resend answers 403 when the sender's domain is not verified with it.
    if (code === 'validation_error' && status === 403) return 'email_test_resend_domain_not_verified';
    return 'email_test_failed';
  }
  if (CERTIFICATE_CODES.has(original) || CERTIFICATE_CODES.has(code)) return 'email_test_certificate_rejected';
  if (HOST_NOT_FOUND_CODES.has(code) || HOST_NOT_FOUND_CODES.has(original)) return 'email_test_host_not_found';
  if (code === 'ETIMEDOUT' || original === 'ETIMEDOUT') return 'email_test_timeout';
  if (UNREACHABLE_CODES.has(original) || UNREACHABLE_CODES.has(code)) return 'email_test_connection_refused';
  if (code === 'EAUTH' || code === 'ENOAUTH' || status === 530 || status === 534 || status === 535) return 'email_test_auth_rejected';
  if (code === 'EENVELOPE' && (/^MAIL FROM/i.test(text(failure.command)) || text(failure.message).startsWith('Invalid sender'))) {
    return 'email_test_sender_rejected';
  }
  return 'email_test_failed';
}

/** What the server log says of a failure: the provider's codes, never its message or its reply. */
export function emailTestLogDetail(provider: 'smtp' | 'resend', error: unknown): string {
  const failure = (error ?? {}) as ProviderError;
  const codes = provider === 'smtp'
    ? [text(failure.code), text(failure.originalCode), typeof failure.responseCode === 'number' ? String(failure.responseCode) : '']
    : [text(failure.code), typeof failure.responseCode === 'number' ? String(failure.responseCode) : ''];
  // A code is a short word of letters, digits and underscores: anything else is left out.
  return codes.filter((part) => /^[A-Za-z0-9_]{1,40}$/.test(part)).join(' ');
}
