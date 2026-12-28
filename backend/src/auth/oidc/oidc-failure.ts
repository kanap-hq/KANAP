import { HttpException } from '@nestjs/common';

/**
 * Why an OpenID Connect sign-in or its test did not go through: a code the screens translate
 * (`errors:<code>`), named in the user manual with what to correct, and a short technical detail
 * for the administrator who tests (what the server published, its own error). Never a secret, a
 * token or a code.
 */
export const OIDC_FAILURE_CODES = [
  /** The address, or one the server publishes, is not an https address. */
  'oidc_https_required',
  /** The address is not a valid one. */
  'oidc_address_invalid',
  /** Private or internal address, refused in the cloud. */
  'oidc_address_private',
  'oidc_name_unresolved',
  'oidc_unreachable',
  'oidc_timeout',
  /** The server's certificate is signed by an authority the application does not know, or is not valid. */
  'oidc_certificate',
  /** The address answers, without an OpenID Connect configuration. */
  'oidc_configuration_missing',
  /** The server names itself with another address. */
  'oidc_issuer_mismatch',
  /** The server signs its tokens with no algorithm accepted here. */
  'oidc_algorithm',
  /** The server refused the client ID or the secret. */
  'oidc_client_refused',
  /** The server does not let this client open a sign-in page (Keycloak: Standard flow is off). */
  'oidc_flow_refused',
  /** The server refused the return address. */
  'oidc_redirect_refused',
  /** The server refused the requested information (scopes). */
  'oidc_scope_refused',
  /** The server refused the sign-in for another reason (its own words in the detail). */
  'oidc_provider_refused',
  /** The token is not one of this server for this client and this sign-in. */
  'oidc_token_invalid',
  /** The clocks of the two servers are too far apart. */
  'oidc_clock',
  'oidc_email_missing',
  'oidc_email_invalid',
  'oidc_email_unverified',
  /** The return came without its sign-in: another browser, a replay, more than ten minutes. */
  'oidc_state_invalid',
  /** The settings changed between the start and the return. */
  'oidc_settings_changed',
  'oidc_failed',
] as const;
export type OidcFailureCode = (typeof OIDC_FAILURE_CODES)[number];

const DETAIL_MAX_LENGTH = 300;

export class OidcFailure extends HttpException {
  readonly detail: string | null;

  constructor(readonly code: OidcFailureCode, detail?: string | null) {
    const text = detail ? String(detail).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, DETAIL_MAX_LENGTH) : null;
    super({ statusCode: 400, error: 'Bad Request', code, message: code, ...(text ? { detail: text } : {}) }, 400);
    this.detail = text || null;
  }
}

/** The failure an error carries, itself or down its causes; null when there is none. */
export function oidcFailureOf(error: unknown): OidcFailure | null {
  let current: unknown = error;
  for (let depth = 0; current && depth < 6; depth += 1) {
    if (current instanceof OidcFailure) return current;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}
