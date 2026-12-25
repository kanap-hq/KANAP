import { createHash, createHmac, generateKeyPairSync, KeyObject, randomUUID, sign } from 'node:crypto';

/**
 * An OpenID Connect server in memory, reached through the global `fetch` the validated fetch calls
 * for an allowed host: `install()` replaces it, `restore()` puts it back. Every answer can be bent
 * to play a server that is misconfigured, late, or hostile.
 */
export const ISSUER = 'https://idp.example.test/realms/staff';
export const CLIENT_ID = 'kadratis';
export const CLIENT_SECRET = 'spec-client-secret';

type Key = { kid: string; alg: string; privateKey: KeyObject; publicKey: KeyObject };

function newKey(alg: string): Key {
  const pair = alg.startsWith('ES')
    ? generateKeyPairSync('ec', { namedCurve: { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' }[alg]! })
    : generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid: randomUUID(), alg, ...pair };
}

const b64 = (value: unknown) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

function jwt(header: Record<string, unknown>, claims: Record<string, unknown>, key: Key): string {
  const input = `${b64(header)}.${b64(claims)}`;
  const alg = String(header.alg);
  let signature = '';
  if (alg.startsWith('HS')) signature = createHmac('sha256', CLIENT_SECRET).update(input).digest('base64url');
  else if (alg !== 'none') {
    const hash = `sha${alg.slice(2)}`;
    const options: any = alg.startsWith('ES') ? { key: key.privateKey, dsaEncoding: 'ieee-p1363' }
      : alg.startsWith('PS') ? { key: key.privateKey, padding: 6, saltLength: Number(alg.slice(2)) / 8 } : key.privateKey;
    signature = sign(hash, Buffer.from(input), options).toString('base64url');
  }
  return `${input}.${signature}`;
}

export class FakeOidcServer {
  key = newKey('RS256');
  /** The keys published; the signing one unless a case separates them. */
  published: Key[] | null = null;
  metadata: Record<string, unknown> = {};
  claims: Record<string, unknown> = { email: 'alice@example.test', email_verified: true, given_name: 'Alice', family_name: 'Martin' };
  header: Record<string, unknown> = {};
  userinfo: Record<string, unknown> | null = null;
  /** Milliseconds the server's clock is ahead. */
  clockAhead = 0;
  /** An error to throw (network) or an answer to give, by path end. */
  override: Record<string, (init?: RequestInit) => Response | Promise<Response>> = {};
  requests: string[] = [];
  private codes = new Map<string, { challenge: string; nonce: string; redirectUri: string; scope: string }>();
  private original = globalThis.fetch;

  install() { globalThis.fetch = this.fetch as typeof fetch; }
  restore() { globalThis.fetch = this.original; }
  useKey(alg: string) { this.key = newKey(alg); }

  /** The person signs in: the address the browser comes back to. */
  authorize(url: string, extra: Record<string, string> = {}): string {
    const query = new URL(url).searchParams;
    const code = randomUUID();
    this.codes.set(code, {
      challenge: query.get('code_challenge')!, nonce: query.get('nonce')!, redirectUri: query.get('redirect_uri')!, scope: query.get('scope')!,
    });
    return new URLSearchParams({ code, state: query.get('state')!, iss: ISSUER, ...extra }).toString();
  }

  private json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }

  private fetch = async (input: any, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input?.url ?? input));
    // The spec's own calls to the application.
    if (url.hostname !== new URL(ISSUER).hostname) return this.original(input, init);
    const path = url.pathname.replace('/realms/staff', '');
    this.requests.push(path);
    for (const [end, answer] of Object.entries(this.override)) if (path.endsWith(end)) return answer(init);
    if (path === '/.well-known/openid-configuration') {
      return this.json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/auth`,
        token_endpoint: `${ISSUER}/token`,
        jwks_uri: `${ISSUER}/certs`,
        userinfo_endpoint: `${ISSUER}/userinfo`,
        id_token_signing_alg_values_supported: ['RS256', 'PS256', 'ES256', 'HS256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
        authorization_response_iss_parameter_supported: true,
        ...this.metadata,
      });
    }
    if (path === '/certs') {
      return this.json({ keys: (this.published ?? [this.key]).map((key) => ({ ...key.publicKey.export({ format: 'jwk' }), kid: key.kid, alg: key.alg, use: 'sig' })) });
    }
    if (path === '/auth') return new Response(null, { status: 302, headers: { location: `${url.searchParams.get('redirect_uri')}?error=login_required&state=${url.searchParams.get('state')}` } });
    if (path === '/token') return this.token(new URLSearchParams(String(init?.body ?? '')), new Headers(init?.headers));
    if (path === '/userinfo') return this.json(this.userinfo ?? { sub: this.claims.sub ?? 'alice-sub' });
    return this.json({ error: 'not_found' }, 404);
  };

  private token(body: URLSearchParams, headers: Headers): Response {
    const basic = Buffer.from((headers.get('authorization') ?? '').replace(/^Basic /, ''), 'base64').toString().split(':').map(decodeURIComponent);
    const id = body.get('client_id') ?? basic[0];
    const secret = body.get('client_secret') ?? basic[1];
    if (id !== CLIENT_ID || secret !== CLIENT_SECRET) return this.json({ error: 'invalid_client', error_description: 'Invalid client or credentials' }, 401);
    const started = this.codes.get(body.get('code') ?? '');
    this.codes.delete(body.get('code') ?? '');
    const challenge = createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url');
    if (!started || started.challenge !== challenge || started.redirectUri !== body.get('redirect_uri')) {
      return this.json({ error: 'invalid_grant', error_description: 'Code not valid' }, 400);
    }
    const now = Math.floor((Date.now() + this.clockAhead) / 1000);
    const claims = { iss: ISSUER, aud: CLIENT_ID, sub: 'alice-sub', iat: now, exp: now + 300, nonce: started.nonce, ...this.claims };
    const token = jwt({ alg: this.key.alg, kid: this.key.kid, typ: 'JWT', ...this.header }, claims, this.key);
    return this.json({ access_token: 'access', token_type: 'Bearer', expires_in: 300, id_token: token });
  }
}
