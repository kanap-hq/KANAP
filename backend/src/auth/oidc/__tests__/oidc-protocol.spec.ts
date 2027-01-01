process.env.DEPLOYMENT_MODE = 'multi-tenant';
process.env.SSRF_ALLOWED_HOSTS = 'idp.example.test';
import * as assert from 'node:assert/strict';
import { test, afterEach, beforeEach } from 'node:test';
import { OidcFailure } from '../oidc-failure';
import { normalizeIssuer, OidcClientSettings, OidcProtocolService, OidcRoundTrip, personOf } from '../oidc-protocol.service';
import { CLIENT_ID, CLIENT_SECRET, FakeOidcServer, ISSUER } from './fake-oidc-server';

// The protocol of an OpenID Connect sign-in against a server in memory: what is accepted, and the
// code each refusal gives (the screen and the manual name them).

const REDIRECT = 'https://acme.example.test/api/auth/oidc/callback';
const SETTINGS: OidcClientSettings = {
  issuer: ISSUER, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, scopes: 'openid profile email', emailClaim: 'email', requireVerifiedEmail: true,
};

class Protocol extends OidcProtocolService { protected requestTimeoutMs = 200; }
const protocol = new Protocol();
let server: FakeOidcServer;
beforeEach(() => { server = new FakeOidcServer(); server.install(); });
afterEach(() => server.restore());

async function signIn(settings: Partial<OidcClientSettings> = {}, bend: (query: string, trip: OidcRoundTrip) => string = (query) => query) {
  const all = { ...SETTINGS, ...settings };
  const { url, roundTrip } = await protocol.start(all, REDIRECT);
  const claims = await protocol.finish(all, roundTrip, bend(server.authorize(url), roundTrip));
  return { url, claims, person: personOf(claims, all) };
}

async function refused(code: string, run: () => Promise<unknown>, detail?: RegExp) {
  await assert.rejects(run, (error: any) => {
    assert.ok(error instanceof OidcFailure, `a failure, got ${error?.stack}`);
    assert.equal(error.code, code, `${error.code}: ${error.detail}`);
    if (detail) assert.match(error.detail ?? '', detail);
    assert.ok(!JSON.stringify(error.getResponse()).includes(CLIENT_SECRET), 'no secret in the answer');
    return true;
  });
}

test('a sign-in: code flow with PKCE, state and nonce, then the person', async () => {
  const { url, person } = await signIn();
  const query = new URL(url).searchParams;
  assert.equal(query.get('response_type'), 'code');
  assert.equal(query.get('code_challenge_method'), 'S256');
  assert.ok(query.get('state')!.length > 20 && query.get('nonce')!.length > 20);
  assert.deepEqual(person, { subject: 'alice-sub', email: 'alice@example.test', address: 'alice@example.test', firstName: 'Alice', lastName: 'Martin', name: null, username: null });
  assert.ok(server.requests.includes('/certs'), 'the signature is checked with the published keys');
  assert.ok(!server.requests.includes('/userinfo'), 'nothing more is asked when the token says it all');
});

for (const alg of ['PS256', 'ES256']) {
  test(`${alg} is accepted`, async () => { server.useKey(alg); assert.equal((await signIn()).person.subject, 'alice-sub'); });
}

test('renewed keys are read at each sign-in', async () => {
  await signIn();
  server.useKey('RS256');
  await signIn();
});

test('a symmetric or missing signature is refused', async () => {
  server.header = { alg: 'HS256' };
  await refused('oidc_algorithm', () => signIn());
  server.header = { alg: 'none' };
  await refused('oidc_algorithm', () => signIn());
  server.header = {};
  server.metadata = { id_token_signing_alg_values_supported: ['HS256', 'none'] };
  await refused('oidc_algorithm', () => signIn(), /HS256/);
});

test('a token of other keys, another server, another client or another sign-in is refused', async () => {
  const mine = server.key;
  server.useKey('RS256');
  server.published = [{ ...server.key, publicKey: mine.publicKey }];
  await refused('oidc_token_invalid', () => signIn());
  server.published = [mine];
  await refused('oidc_token_invalid', () => signIn());
  server.published = null;
  for (const claim of [{ iss: 'https://other.example.test' }, { aud: 'another-client' }, { nonce: 'another' }, { sub: '' }]) {
    server.claims = { email: 'alice@example.test', email_verified: true, ...claim };
    await refused('oidc_token_invalid', () => signIn());
  }
});

test('the return is checked: state, issuer, and a code used once', async () => {
  await refused('oidc_token_invalid', () => signIn({}, (query) => query.replace(/state=[^&]+/, 'state=another')));
  await refused('oidc_token_invalid', () => signIn({}, (query) => query.replace(/iss=[^&]+/, 'iss=https%3A%2F%2Fother.example.test')));
  const { url, roundTrip } = await protocol.start(SETTINGS, REDIRECT);
  const back = server.authorize(url);
  await protocol.finish(SETTINGS, roundTrip, back);
  await refused('oidc_provider_refused', () => protocol.finish(SETTINGS, roundTrip, back), /invalid_grant/);
  await refused('oidc_flow_refused', () => signIn({}, (_query, trip) => new URLSearchParams({ error: 'unauthorized_client', state: trip.state, iss: ISSUER }).toString()), /unauthorized_client/);
  await refused('oidc_provider_refused', () => signIn({}, (_query, trip) => new URLSearchParams({ error: 'access_denied', state: trip.state, iss: ISSUER }).toString()), /access_denied/);
  await refused('oidc_scope_refused', () => signIn({}, (_query, trip) => new URLSearchParams({ error: 'invalid_scope', state: trip.state, iss: ISSUER }).toString()));
});

test('clocks: thirty seconds apart pass, five minutes do not, and the answer says so', async () => {
  for (const seconds of [30, -30]) { server.clockAhead = seconds * 1000; await signIn(); }
  server.clockAhead = 5 * 60_000;
  await refused('oidc_clock', () => signIn(), /^(299|300) s$/);
  // Late: the token (five minutes) is over when it arrives.
  server.clockAhead = -7 * 60_000;
  await refused('oidc_clock', () => signIn(), /^42\d s$/);
});

test('the address: missing, invalid, not verified, in another field', async () => {
  server.claims = { email_verified: true };
  await refused('oidc_email_missing', () => signIn(), /^email$/);
  server.claims = { email: 'a@x.test, b@x.test', email_verified: true };
  await refused('oidc_email_invalid', () => signIn());
  server.claims = { email: 'alice@example.test', email_verified: false };
  await refused('oidc_email_unverified', () => signIn());
  server.claims = { email: 'alice@example.test' };
  await refused('oidc_email_unverified', () => signIn());
  assert.equal((await signIn({ requireVerifiedEmail: false })).person.email, 'alice@example.test');
  server.claims = { upn: ' Alice@Example.TEST ' };
  assert.equal((await signIn({ emailClaim: 'upn', requireVerifiedEmail: false })).person.email, 'alice@example.test');
  // The server verifies the field `email` alone.
  server.claims = { upn: 'boss@example.test', email: 'mallory@example.test', email_verified: true };
  await refused('oidc_email_unverified', () => signIn({ emailClaim: 'upn' }));
  server.claims = { upn: 'alice@example.test', email_verified: true };
  await refused('oidc_email_unverified', () => signIn({ emailClaim: 'upn' }));
  server.userinfo = { sub: 'alice-sub', email: 'Alice@example.test' };
  assert.equal((await signIn({ emailClaim: 'upn' })).person.email, 'alice@example.test');
});

test('what the token lacks is read from userinfo, for the same person only', async () => {
  server.claims = {};
  server.userinfo = { sub: 'alice-sub', email: 'alice@example.test', email_verified: true, name: 'Alice van Dyck' };
  const { person } = await signIn();
  assert.deepEqual([person.email, person.firstName, person.lastName], ['alice@example.test', 'Alice', 'van Dyck']);
  server.userinfo = { sub: 'someone-else', email: 'boss@example.test', email_verified: true };
  await refused('oidc_token_invalid', () => signIn());
  // The token wins over userinfo.
  server.claims = { email: 'alice@example.test' };
  server.userinfo = { sub: 'alice-sub', email: 'boss@example.test', email_verified: true };
  assert.equal((await signIn({ requireVerifiedEmail: false })).person.email, 'alice@example.test');
  await refused('oidc_email_unverified', () => signIn());
});

test('the check before the sign-in names what to correct', async () => {
  await protocol.check(SETTINGS, REDIRECT);
  await refused('oidc_client_refused', () => protocol.check({ ...SETTINGS, clientSecret: 'wrong' }, REDIRECT));
  await refused('oidc_client_refused', () => protocol.check({ ...SETTINGS, clientId: 'unknown' }, REDIRECT));
  server.override = { '/auth': () => new Response('Invalid parameter: redirect_uri', { status: 400 }) };
  await refused('oidc_redirect_refused', () => protocol.check(SETTINGS, REDIRECT), /api\/auth\/oidc\/callback/);
  server.override = { '/auth': () => new Response(null, { status: 302, headers: { location: 'https://' } }) };
  await protocol.check(SETTINGS, REDIRECT);
  server.override = { '/auth': () => new Response(null, { status: 302, headers: { location: `${REDIRECT}?error=invalid_scope` } }) };
  await refused('oidc_scope_refused', () => protocol.check(SETTINGS, REDIRECT));
  server.override = { '/auth': () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); } };
  await protocol.check(SETTINGS, REDIRECT);
});

test('the secret in the header when the server lists only that', async () => {
  server.metadata = { token_endpoint_auth_methods_supported: ['client_secret_basic'] };
  await signIn();
  server.metadata = { token_endpoint_auth_methods_supported: undefined };
  await signIn();
});

test('the server: configuration, names, network, certificate', async () => {
  const configuration = '/openid-configuration';
  const fails = (code: string, answer: () => Response | Promise<Response>, detail?: RegExp) => {
    server.override = { [configuration]: answer };
    return refused(code, () => protocol.start(SETTINGS, REDIRECT), detail);
  };
  const network = (code: string) => () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) }); };
  await fails('oidc_configuration_missing', () => new Response('not found', { status: 404 }), /404/);
  await fails('oidc_configuration_missing', () => new Response('<html>', { status: 200 }));
  await fails('oidc_configuration_missing', () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.test' } }), /302/);
  await fails('oidc_configuration_missing', () => new Response('x'.repeat(1024 * 1024 + 1)), /too large/);
  await fails('oidc_unreachable', network('ECONNREFUSED'), /idp\.example\.test/);
  await fails('oidc_name_unresolved', network('ENOTFOUND'));
  await fails('oidc_certificate', network('UNABLE_TO_VERIFY_LEAF_SIGNATURE'));
  await fails('oidc_certificate', network('ERR_TLS_CERT_ALTNAME_INVALID'));
  await fails('oidc_timeout', () => { throw Object.assign(new Error('late'), { name: 'TimeoutError' }); });
  server.override = {};
  server.metadata = { issuer: 'https://idp.example.test/realms/other' };
  await refused('oidc_issuer_mismatch', () => protocol.start(SETTINGS, REDIRECT), /realms\/other/);
  server.metadata = { token_endpoint: 'http://idp.example.test/token' };
  await refused('oidc_https_required', () => protocol.start(SETTINGS, REDIRECT), /token_endpoint/);
  // The slash at the end is no difference.
  server.metadata = { issuer: `${ISSUER}/` };
  await protocol.start(SETTINGS, REDIRECT);
});

test('internal addresses are refused in the cloud, those the server publishes included', async () => {
  await refused('oidc_address_private', () => protocol.start({ ...SETTINGS, issuer: 'https://127.0.0.1/realms/staff' }, REDIRECT));
  await refused('oidc_address_private', () => protocol.start({ ...SETTINGS, issuer: 'https://169.254.169.254' }, REDIRECT));
  server.metadata = { token_endpoint: 'https://10.0.0.5/token' };
  await refused('oidc_address_private', () => signIn());
  server.metadata = { jwks_uri: 'https://192.168.1.1/certs' };
  await refused('oidc_address_private', () => signIn());
});

test('the server address as typed or pasted', () => {
  assert.equal(normalizeIssuer(` ${ISSUER}/.well-known/openid-configuration `), ISSUER);
  assert.equal(normalizeIssuer('https://IDP.example.test/'), 'https://idp.example.test');
  assert.equal(normalizeIssuer('https://idp.example.test/realms/x/?a=1#b'), 'https://idp.example.test/realms/x/');
  assert.throws(() => normalizeIssuer('http://idp.example.test'), /oidc_https_required/);
  assert.throws(() => normalizeIssuer('idp.example.test'), /oidc_address_invalid/);
  assert.throws(() => normalizeIssuer('https://user:pass@idp.example.test'), /oidc_address_invalid/);
});
