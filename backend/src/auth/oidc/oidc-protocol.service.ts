import { Injectable } from '@nestjs/common';
import * as oidc from 'openid-client';
import { openValidatedFetch } from '../../common/pinned-fetch';
import { OidcFailure, oidcFailureOf } from './oidc-failure';

/** The longest wait of one request to the server, its answer included. */
export const OIDC_REQUEST_TIMEOUT_MS = 10_000;
/** The largest answer read from the server. */
const MAX_ANSWER_BYTES = 1024 * 1024;
/** How far apart the two clocks may be. */
export const OIDC_CLOCK_TOLERANCE_SECONDS = 60;

/** The signatures accepted: asymmetric only, checked against the keys the server publishes. */
export const OIDC_ID_TOKEN_ALGORITHMS: readonly string[] = Object.freeze([
  'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512',
]);

const WELL_KNOWN = '/.well-known/openid-configuration';

/** What a sign-in needs of the workspace's settings. */
export type OidcClientSettings = {
  issuer: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  emailClaim: string;
  requireVerifiedEmail: boolean;
};

/** One round trip to the server: made at the start, kept by the browser, asked again at the return. */
export type OidcRoundTrip = { state: string; nonce: string; codeVerifier: string; redirectUri: string };

export type OidcClaims = Record<string, unknown> & { sub: string };

/** The person a sign-in names. */
export type OidcPerson = {
  subject: string;
  email: string;
  /** The address as the server writes it. */
  address: string;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  username: string | null;
};

const CERTIFICATE_ERRORS = /^(UNABLE_TO_|SELF_SIGNED_CERT|DEPTH_ZERO|CERT_|ERR_TLS_|HOSTNAME_MISMATCH|INVALID_CA|EPROTO|ERR_SSL_)/;

/** The network error of a request, from the codes down its causes. */
function networkFailure(error: unknown, url: URL): OidcFailure {
  const known = oidcFailureOf(error);
  if (known) return known;
  let current: any = error;
  for (let depth = 0; current && depth < 6; depth += 1) {
    const code = String(current.response?.code ?? current.code ?? '');
    if (code === 'address_private_host') return new OidcFailure('oidc_address_private', url.host);
    if (code === 'address_unresolved' || code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new OidcFailure('oidc_name_unresolved', url.host);
    if (CERTIFICATE_ERRORS.test(code)) return new OidcFailure('oidc_certificate', `${url.host}: ${code}`);
    if (current.name === 'TimeoutError' || current.name === 'AbortError' || /TIMEOUT|ETIMEDOUT/.test(code)) return new OidcFailure('oidc_timeout', url.host);
    if (/^(ECONN|EHOSTUNREACH|ENETUNREACH|EPIPE|UND_ERR)/.test(code)) return new OidcFailure('oidc_unreachable', `${url.host}: ${code}`);
    current = current.cause;
  }
  return new OidcFailure('oidc_unreachable', url.host);
}

/** An https address of the server, else a refusal that names it. */
function httpsAddress(value: unknown, name: string): string {
  let url: URL;
  try {
    url = new URL(String(value ?? ''));
  } catch {
    throw new OidcFailure('oidc_configuration_missing', name);
  }
  if (url.protocol !== 'https:') throw new OidcFailure('oidc_https_required', `${name}: ${url.origin}`);
  return url.href;
}

const withoutTrailingSlash = (value: string): string => (value.endsWith('/') ? value.slice(0, -1) : value);

/**
 * The server's address as it is stored: an https address without its query, its fragment or the
 * end of the configuration address, which an administrator may paste whole.
 */
export function normalizeIssuer(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new OidcFailure('oidc_address_invalid');
  }
  if (url.protocol !== 'https:') throw new OidcFailure('oidc_https_required');
  if (url.username || url.password) throw new OidcFailure('oidc_address_invalid');
  const path = url.pathname.endsWith(WELL_KNOWN) ? url.pathname.slice(0, -WELL_KNOWN.length) : url.pathname;
  return path === '/' || path === '' ? url.origin : `${url.origin}${path}`;
}

/** A text claim, bounded; null when empty or not a text. */
function claimText(value: unknown, max = 200): string | null {
  const text = typeof value === 'string' ? value.trim().slice(0, max) : '';
  return text || null;
}

/** One address: no space, no list, a dot in the domain or a local name. */
const EMAIL = /^[^\s@,;<>"]{1,64}@[^\s@,;<>"]{1,255}$/;

/** The person of a sign-in, by the settings; refused without a usable address. */
export function personOf(claims: OidcClaims, settings: Pick<OidcClientSettings, 'emailClaim' | 'requireVerifiedEmail'>): OidcPerson {
  const raw = Object.prototype.hasOwnProperty.call(claims, settings.emailClaim) ? claims[settings.emailClaim] : undefined;
  const address = typeof raw === 'string' ? raw.trim() : '';
  const email = address.toLowerCase();
  if (!email) throw new OidcFailure('oidc_email_missing', settings.emailClaim);
  if (!EMAIL.test(email)) throw new OidcFailure('oidc_email_invalid', settings.emailClaim);
  if (settings.requireVerifiedEmail) {
    // `email_verified` speaks of the `email` claim alone: an address read from another field is
    // verified only when it is the same one.
    const verified = claims.email_verified === true || claims.email_verified === 'true';
    const vouched = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
    if (!verified || vouched !== email) throw new OidcFailure('oidc_email_unverified');
  }
  const name = claimText(claims.name);
  let firstName = claimText(claims.given_name);
  let lastName = claimText(claims.family_name);
  if (!firstName && !lastName && name) {
    const parts = name.split(/\s+/);
    firstName = parts[0] ?? null;
    lastName = parts.slice(1).join(' ') || null;
  }
  return { subject: claims.sub, email, address, firstName, lastName, name, username: claimText(claims.preferred_username) };
}

/**
 * The OpenID Connect side of a sign-in with the workspace's own server, on `openid-client`: the
 * authorization code flow with PKCE (S256), `state` and `nonce`, and an ID token whose signature,
 * issuer, audience and dates are checked. Knows neither the database nor the accounts.
 *
 * Every request (configuration, keys, token, userinfo) goes through `openValidatedFetch`: internal
 * addresses are refused in the cloud and allowed on site, whatever the server publishes. HTTPS
 * only, no redirect followed, bounded in time and size. The configuration and the keys are read at
 * each sign-in, so keys the server renews never refuse one.
 */
@Injectable()
export class OidcProtocolService {
  protected requestTimeoutMs = OIDC_REQUEST_TIMEOUT_MS;

  /** One request to the server; the answer is read whole before the connection is given back. */
  private readonly request = async (address: string | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(address);
    if (url.protocol !== 'https:') throw new OidcFailure('oidc_https_required', url.origin);
    let target: Awaited<ReturnType<typeof openValidatedFetch>> | null = null;
    try {
      target = await openValidatedFetch(url);
      const answer = await target.fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(this.requestTimeoutMs) });
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = answer.body?.getReader();
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_ANSWER_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new OidcFailure('oidc_configuration_missing', `${url.host}: answer too large`);
        }
        chunks.push(value);
      }
      const headers = new Headers();
      for (const name of ['content-type', 'www-authenticate', 'location']) {
        const value = answer.headers.get(name);
        if (value) headers.set(name, value);
      }
      const empty = answer.status === 204 || answer.status === 205 || answer.status === 304;
      return new Response(empty ? null : Buffer.concat(chunks), { status: answer.status, headers });
    } catch (error) {
      throw networkFailure(error, url);
    } finally {
      await target?.close();
    }
  };

  /** The configuration the server publishes, checked, as the client `openid-client` works with. */
  private async client(settings: OidcClientSettings): Promise<oidc.Configuration> {
    const issuer = normalizeIssuer(settings.issuer);
    const answer = await this.request(`${withoutTrailingSlash(issuer)}${WELL_KNOWN}`, { headers: { accept: 'application/json' } });
    if (answer.status !== 200) throw new OidcFailure('oidc_configuration_missing', `HTTP ${answer.status}`);
    let published: any;
    try {
      published = await answer.json();
    } catch {
      throw new OidcFailure('oidc_configuration_missing');
    }
    if (!published || typeof published !== 'object' || typeof published.issuer !== 'string') throw new OidcFailure('oidc_configuration_missing');
    // The same address, give or take the slash at its end; the tokens are then checked against the
    // published writing.
    if (withoutTrailingSlash(published.issuer) !== withoutTrailingSlash(issuer)) {
      throw new OidcFailure('oidc_issuer_mismatch', published.issuer);
    }
    const listed = published.id_token_signing_alg_values_supported;
    const algorithms = Array.isArray(listed) ? listed.filter((alg) => OIDC_ID_TOKEN_ALGORITHMS.includes(alg)) : ['RS256'];
    if (algorithms.length === 0) throw new OidcFailure('oidc_algorithm', Array.isArray(listed) ? listed.join(', ') : null);
    const methods: unknown = published.token_endpoint_auth_methods_supported;
    const metadata: oidc.ServerMetadata = {
      issuer: published.issuer,
      authorization_endpoint: httpsAddress(published.authorization_endpoint, 'authorization_endpoint'),
      token_endpoint: httpsAddress(published.token_endpoint, 'token_endpoint'),
      jwks_uri: httpsAddress(published.jwks_uri, 'jwks_uri'),
      ...(published.userinfo_endpoint ? { userinfo_endpoint: httpsAddress(published.userinfo_endpoint, 'userinfo_endpoint') } : {}),
      id_token_signing_alg_values_supported: algorithms,
      ...(published.authorization_response_iss_parameter_supported === true ? { authorization_response_iss_parameter_supported: true } : {}),
    };
    // The secret in the body when the server says it reads it there, else in the header, the
    // method every server has when it lists none.
    const authentication = Array.isArray(methods) && methods.includes('client_secret_post')
      ? oidc.ClientSecretPost(settings.clientSecret)
      : oidc.ClientSecretBasic(settings.clientSecret);
    const config = new oidc.Configuration(metadata, settings.clientId, { [oidc.clockTolerance]: OIDC_CLOCK_TOLERANCE_SECONDS }, authentication);
    config[oidc.customFetch] = this.request as unknown as oidc.CustomFetch;
    // The signature is checked against the published keys, on top of the TLS of the exchange.
    oidc.enableNonRepudiationChecks(config);
    return config;
  }

  /** The address to send the browser to, and what its return is checked with. */
  async start(settings: OidcClientSettings, redirectUri: string, statePrefix = ''): Promise<{ url: string; roundTrip: OidcRoundTrip }> {
    const config = await this.client(settings);
    const roundTrip = {
      state: `${statePrefix}${oidc.randomState()}`,
      nonce: oidc.randomNonce(),
      codeVerifier: oidc.randomPKCECodeVerifier(),
      redirectUri,
    };
    return { url: (await this.authorizationUrl(config, settings, roundTrip)).href, roundTrip };
  }

  private async authorizationUrl(config: oidc.Configuration, settings: OidcClientSettings, roundTrip: OidcRoundTrip, extra: Record<string, string> = {}): Promise<URL> {
    return oidc.buildAuthorizationUrl(config, {
      redirect_uri: roundTrip.redirectUri,
      scope: settings.scopes,
      state: roundTrip.state,
      nonce: roundTrip.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(roundTrip.codeVerifier),
      code_challenge_method: 'S256',
      ...extra,
    });
  }

  /**
   * What can be told before the administrator signs in, for the test: some refusals (an unknown
   * client, a return address the server does not know) end on a page of the server, never back
   * here. Asks for a token with a code that does not exist: the server checks the client before the
   * code. Then asks for a sign-in without a screen (`prompt=none`), which comes back to the return
   * address when the server knows it. An answer that says nothing sure is no refusal.
   */
  async check(settings: OidcClientSettings, redirectUri: string): Promise<void> {
    const config = await this.client(settings);
    const roundTrip = { state: oidc.randomState(), nonce: oidc.randomNonce(), codeVerifier: oidc.randomPKCECodeVerifier(), redirectUri };
    const back = new URL(redirectUri);
    back.search = new URLSearchParams({
      code: 'connection-test',
      state: roundTrip.state,
      ...(config.serverMetadata().authorization_response_iss_parameter_supported ? { iss: config.serverMetadata().issuer } : {}),
    }).toString();
    try {
      await oidc.authorizationCodeGrant(config, back, { pkceCodeVerifier: roundTrip.codeVerifier, expectedState: roundTrip.state, expectedNonce: roundTrip.nonce });
    } catch (error) {
      const failure = this.failureOf(error);
      if (failure.code !== 'oidc_provider_refused') throw failure;
    }

    let answer: Response;
    try {
      answer = await this.request(await this.authorizationUrl(config, settings, roundTrip, { prompt: 'none' }));
    } catch {
      // The sign-in page may be open to browsers only: the administrator's own will tell.
      return;
    }
    const location = answer.headers.get('location');
    if (location) {
      // An address that cannot be read says nothing sure.
      const issuer = config.serverMetadata().issuer;
      const returned = URL.canParse(location, issuer) ? new URL(location, issuer) : null;
      if (returned && `${returned.origin}${returned.pathname}` === redirectUri && returned.searchParams.get('error') === 'invalid_scope') {
        throw new OidcFailure('oidc_scope_refused', returned.searchParams.get('error_description'));
      }
    } else if (answer.status === 400) {
      throw new OidcFailure('oidc_redirect_refused', redirectUri);
    }
  }

  /**
   * The end of a sign-in: the code of the return against an ID token, checked, completed by the
   * userinfo answer when the token lacks the address or its verification (some servers put them
   * only there).
   */
  async finish(settings: OidcClientSettings, roundTrip: OidcRoundTrip, query: string): Promise<OidcClaims> {
    const config = await this.client(settings);
    const back = new URL(roundTrip.redirectUri);
    back.search = query;
    try {
      const tokens = await oidc.authorizationCodeGrant(config, back, {
        pkceCodeVerifier: roundTrip.codeVerifier,
        expectedState: roundTrip.state,
        expectedNonce: roundTrip.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims() as OidcClaims | undefined;
      if (!claims?.sub) throw new OidcFailure('oidc_token_invalid', 'sub');
      const ahead = Number(claims.iat) - Math.floor(Date.now() / 1000);
      if (ahead > OIDC_CLOCK_TOLERANCE_SECONDS) throw new OidcFailure('oidc_clock', `${ahead} s`);
      const incomplete = claims[settings.emailClaim] === undefined
        || (settings.requireVerifiedEmail && (claims.email_verified === undefined || claims.email === undefined));
      if (!incomplete || !config.serverMetadata().userinfo_endpoint || !tokens.access_token) return claims;
      const more = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub);
      // A verification found in userinfo speaks of the address found there.
      const otherAddress = claims.email_verified === undefined && claims.email !== undefined && more.email !== undefined && more.email !== claims.email;
      return { ...more, ...claims, ...(otherAddress ? { email_verified: false } : {}) };
    } catch (error) {
      throw this.failureOf(error);
    }
  }

  /** An error of `openid-client` as a failure with its cause in words an administrator can act on. */
  private failureOf(error: unknown): OidcFailure {
    const known = oidcFailureOf(error);
    if (known) return known;
    const e = error as { code?: string; message?: string; error?: string; error_description?: string; status?: number; cause?: any };
    const said = [e?.error, e?.error_description].filter((part) => typeof part === 'string' && part).join(': ');
    if (e?.error === 'invalid_scope') return new OidcFailure('oidc_scope_refused', said);
    // Without an HTTP status, the server said it on the return from its sign-in page.
    if (e?.error === 'unauthorized_client' && e.status === undefined) return new OidcFailure('oidc_flow_refused', said);
    if (e?.error === 'invalid_client' || e?.error === 'unauthorized_client' || e?.status === 401
      || e?.code === 'OAUTH_WWW_AUTHENTICATE_CHALLENGE') return new OidcFailure('oidc_client_refused', said || null);
    if (e?.error) return new OidcFailure('oidc_provider_refused', said);
    if (e?.code === 'OAUTH_JWT_TIMESTAMP_CHECK_FAILED') {
      let from: any = e;
      while (from?.cause && !from.claims) from = from.cause;
      const late = Math.floor(Date.now() / 1000) - Number(from?.claims?.iat);
      return new OidcFailure('oidc_clock', Number.isFinite(late) ? `${late} s` : null);
    }
    const message = String(e?.message ?? '');
    if (/"alg"|algorithm/i.test(message) || /"alg"/.test(String(e?.cause?.message ?? ''))) return new OidcFailure('oidc_algorithm', message);
    if (e?.code === 'OAUTH_TIMEOUT') return new OidcFailure('oidc_timeout');
    if (e?.code?.startsWith('OAUTH_')) return new OidcFailure('oidc_token_invalid', message);
    return new OidcFailure('oidc_failed', message);
  }
}
