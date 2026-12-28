import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'crypto';
import type { Response } from 'express';
import * as jwt from 'jsonwebtoken';
import type { StringValue } from 'ms';
import { isProductionEnv } from '../../common/env';
import { OIDC_LINK_CONFIRMATION_PURPOSE, OIDC_LOGIN_HANDOFF_PURPOSE } from '../access-token.util';
import { isSecureRequest, parseCookieValue } from '../auth-cookie.util';
import { ISSUED_TOKEN_ALGORITHM, ISSUED_TOKEN_ALGORITHMS } from '../jwt-algorithms';
import { getEntraStateSecret } from '../token-secret.util';
import type { OidcRoundTrip } from './oidc-protocol.service';

/**
 * What travels through the browser during an OpenID Connect sign-in. Each key is derived from the
 * single sign-on key (`getEntraStateSecret`) under a label of its own.
 */

/** How long a sign-in may take at the server. */
export const OIDC_ROUND_TRIP_SECONDS = 600;

/** The state of a test starts with this mark, so that a return without its cookie lands on the settings. */
export const OIDC_TEST_STATE_PREFIX = 'test.';

/** A sign-in on its way, or the test of the settings by an administrator (`userId`). */
export type OidcJourney = OidcRoundTrip & {
  mode: 'login' | 'test';
  tenantId: string;
  /** The settings it started with: the return is refused once they changed. */
  revision: string;
  userId?: string;
  redirectTo?: string;
};

const COOKIE_PATH = '/api/auth/oidc';

function derivedKey(label: string): Buffer {
  return createHmac('sha256', getEntraStateSecret()).update(label).digest();
}

const cookieName = (state: string): string => `oidc_${createHash('sha256').update(state).digest('hex').slice(0, 16)}`;

function cookieOptions(req: any, maxAge: number) {
  return { httpOnly: true, secure: isProductionEnv() || isSecureRequest(req), sameSite: 'lax' as const, path: COOKIE_PATH, maxAge };
}

/**
 * Keeps the journey in the browser that started it: an encrypted cookie the page cannot read,
 * one per sign-in (two tabs do not disturb each other), for ten minutes. `lax`: the return is a
 * navigation from the server's site.
 */
export function keepJourney(req: any, res: Response, journey: OidcJourney): void {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derivedKey('kanap:v1:oidc-journey'), iv);
  const content = JSON.stringify({ ...journey, expires: Date.now() + OIDC_ROUND_TRIP_SECONDS * 1000 });
  const sealed = Buffer.concat([iv, cipher.update(content, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
  res.cookie(cookieName(journey.state), sealed, cookieOptions(req, OIDC_ROUND_TRIP_SECONDS * 1000));
}

/**
 * The journey this return ends, taken out of the browser: null without its cookie (another
 * browser, a second return), for another workspace, or past its time.
 */
export function takeJourney(req: any, res: Response, tenantId: string): OidcJourney | null {
  const state = req?.query?.state;
  if (typeof state !== 'string' || !state || state.length > 200) return null;
  const name = cookieName(state);
  const sealed = parseCookieValue(req?.headers?.cookie, name);
  if (!sealed) return null;
  res.cookie(name, '', cookieOptions(req, 0));
  try {
    const bytes = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', derivedKey('kanap:v1:oidc-journey'), bytes.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(bytes.subarray(bytes.length - 16));
    const content = Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString('utf8');
    const { expires, ...journey } = JSON.parse(content) as OidcJourney & { expires: number };
    if (journey.state !== state || journey.tenantId !== tenantId || !(expires > Date.now())) return null;
    return journey;
  } catch {
    return null;
  }
}

function sign(purpose: string, payload: Record<string, unknown>, expiresIn: StringValue | number): string {
  return jwt.sign({ purpose, ...payload }, derivedKey(purpose), { algorithm: ISSUED_TOKEN_ALGORITHM, expiresIn });
}

function verify<T>(purpose: string, token: unknown): T | null {
  if (typeof token !== 'string' || !token) return null;
  try {
    const decoded = jwt.verify(token, derivedKey(purpose), { algorithms: [...ISSUED_TOKEN_ALGORITHMS] }) as any;
    return decoded?.purpose === purpose ? (decoded as T) : null;
  } catch {
    return null;
  }
}

/** The end of a sign-in, handed to the page that opens the session. */
export type OidcLoginHandoff = { tenantId: string; userId: string; redirectTo: string };

const HANDOFF_SECONDS = 120;
const hashOf = (value: string): string => createHash('sha256').update(value).digest('hex');
/** One cookie per hand-off: two tabs do not disturb each other. */
const handoffCookieName = (hash: string): string => `oidc_handoff_${hash.slice(0, 16)}`;

/**
 * Hands the end of a sign-in to the page, for the browser that signed in only: a cookie the page
 * cannot read holds the other half, so an address sent to someone else opens nothing there.
 */
export function giveHandoff(req: any, res: Response, handoff: OidcLoginHandoff): string {
  const browser = randomBytes(32).toString('base64url');
  const hash = hashOf(browser);
  res.cookie(handoffCookieName(hash), browser, cookieOptions(req, HANDOFF_SECONDS * 1000));
  return sign(OIDC_LOGIN_HANDOFF_PURPOSE, { ...handoff, browser: hash }, HANDOFF_SECONDS);
}

/** The hand-off this browser was given, which it gives back; null for another browser or a second use. */
export function takeHandoff(req: any, res: Response, token: unknown): OidcLoginHandoff | null {
  const handoff = verify<OidcLoginHandoff & { browser: string }>(OIDC_LOGIN_HANDOFF_PURPOSE, token);
  if (!handoff) return null;
  const name = handoffCookieName(handoff.browser);
  const browser = parseCookieValue(req?.headers?.cookie, name);
  if (!browser || hashOf(browser) !== handoff.browser) return null;
  res.cookie(name, '', cookieOptions(req, 0));
  return handoff;
}

/** What a link confirmation names: the account, its address when it was sent, and the identity it will be linked to. */
export type OidcLinkConfirmation = {
  tenantId: string;
  userId: string;
  email: string;
  issuer: string;
  subject: string;
  /** What the confirmation page shows: the workspace's name for the server, and the identity's names. */
  provider: string;
  name?: string;
  username?: string;
};

export function signOidcLinkConfirmation(link: OidcLinkConfirmation, expiresIn: StringValue | number): { token: string; expiresAt: Date } {
  const token = sign(OIDC_LINK_CONFIRMATION_PURPOSE, { ...link, jti: randomBytes(16).toString('hex') }, expiresIn);
  return { token, expiresAt: new Date((jwt.decode(token) as { exp: number }).exp * 1000) };
}
export const verifyOidcLinkConfirmation = (token: unknown): OidcLinkConfirmation | null =>
  verify<OidcLinkConfirmation>(OIDC_LINK_CONFIRMATION_PURPOSE, token);
