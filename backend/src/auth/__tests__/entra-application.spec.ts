import * as assert from 'node:assert/strict';
import * as net from 'node:net';
import { generateKeyPairSync } from 'node:crypto';
import { EntraAuthService } from '../entra-auth.service';
import { InstallationSettingsSnapshot } from '../../installation/installation-settings.snapshot';

// The Microsoft application as `EntraAuthService` uses it, without Microsoft (every request simulated):
// - an installation whose four variables are in the file behaves as before: the four values used
//   are the file's, whatever the screen saved;
// - without the file, the values saved on the screen, read at each use;
// - the metadata and the public keys kept per authority, the application tokens dropped when the
//   id or the secret changes;
// - a `kid` the kept keys do not hold reads them again, once, before refusing;
// - the same in the cloud, where a stored row is ignored and a partial file stays partial;
// - a callback uses one reading of the application from start to end, and posts the secret only
//   to a token endpoint on the authority's host;
// - each of the three requests gives up past its wait;
// - the test of an application: the metadata of a shared authority, a token from a named
//   directory, Microsoft's refusal in clear (never the secret), the wait, nothing kept.

process.env.JWT_SECRET = process.env.JWT_SECRET || 'entra-application-spec-jwt-secret-0123456789';

const SITE: NodeJS.ProcessEnv = { DEPLOYMENT_MODE: 'single-tenant', APP_BASE_URL: 'https://kadratis.example.com' };
const FILE: NodeJS.ProcessEnv = {
  ...SITE,
  ENTRA_CLIENT_ID: 'file-client-id',
  ENTRA_CLIENT_SECRET: 'file-secret-Z9F1',
  ENTRA_AUTHORITY: 'https://login.microsoftonline.com/file-directory',
  ENTRA_REDIRECT_URI: 'https://file.example.com/api/auth/entra/callback',
};
const CLOUD: NodeJS.ProcessEnv = { DEPLOYMENT_MODE: 'multi-tenant', APP_BASE_URL: 'https://app.example.com' };
const ROW = {
  client_id: 'screen-client-id',
  client_secret: 'screen-secret-Z7S2',
  authority: 'https://login.microsoftonline.com/screen-directory',
  redirect_uri: null,
};

type Sent = { url: string; method: string; body?: string; label: string };

/** A service on `env` and its own snapshot, every request answered by `answer` and recorded. */
function service(env: NodeJS.ProcessEnv, row: Record<string, unknown> | null, answer: (sent: Sent) => { status: number; body: unknown } | Promise<never>) {
  const snapshot = new InstallationSettingsSnapshot();
  snapshot.setRow('entra', row);
  const entra = new EntraAuthService(env, snapshot);
  const sent: Sent[] = [];
  (entra as any).send = async (url: string, options: { method: string; body?: string }, label: string) => {
    const request = { url, method: options.method, body: options.body, label };
    sent.push(request);
    const reply = await answer(request);
    return { status: reply.status, body: typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body) };
  };
  return { entra, snapshot, sent };
}

function metadataFor(url: string) {
  const base = url.replace('/v2.0/.well-known/openid-configuration', '');
  return {
    issuer: `${base}/v2.0`,
    authorization_endpoint: `${base}/oauth2/v2.0/authorize`,
    token_endpoint: `${base}/oauth2/v2.0/token`,
    jwks_uri: `${base}/discovery/v2.0/keys`,
  };
}

async function testTheFileAsBefore(env: NodeJS.ProcessEnv = FILE) {
  const { entra, sent } = service(env, ROW, (request) => {
    if (request.url.endsWith('openid-configuration')) return { status: 200, body: metadataFor(request.url) };
    return { status: 200, body: { access_token: 'app-token', expires_in: 3600 } };
  });
  assert.deepEqual(entra.application(), {
    clientId: FILE.ENTRA_CLIENT_ID, clientSecret: FILE.ENTRA_CLIENT_SECRET, authority: FILE.ENTRA_AUTHORITY, redirectUri: FILE.ENTRA_REDIRECT_URI,
  });
  const { url } = await entra.buildAuthorizationUrl({ mode: 'login', tenantId: 'tenant-1' });
  assert.equal(sent[0].url, 'https://login.microsoftonline.com/file-directory/v2.0/.well-known/openid-configuration', 'the file authority');
  const address = new URL(url);
  assert.equal(address.origin + address.pathname, 'https://login.microsoftonline.com/file-directory/oauth2/v2.0/authorize');
  assert.equal(address.searchParams.get('client_id'), FILE.ENTRA_CLIENT_ID);
  assert.equal(address.searchParams.get('redirect_uri'), FILE.ENTRA_REDIRECT_URI);
  await entra.acquireAppToken('directory-1');
  const form = new URLSearchParams(sent[1].body);
  assert.equal(form.get('client_id'), FILE.ENTRA_CLIENT_ID);
  assert.equal(form.get('client_secret'), FILE.ENTRA_CLIENT_SECRET);
  const consent = new URL(entra.buildAdminConsentUrl('directory-1', 'tenant-1')!);
  assert.equal(consent.searchParams.get('client_id'), FILE.ENTRA_CLIENT_ID);
  assert.equal(consent.searchParams.get('redirect_uri'), FILE.ENTRA_REDIRECT_URI);
}

/** In the cloud the file alone holds the application: the four, then a partial file, never completed by a row. */
async function testTheFileInTheCloud() {
  await testTheFileAsBefore({ ...CLOUD, ...FILE });
  const { entra, sent } = service({ ...CLOUD, ENTRA_CLIENT_ID: FILE.ENTRA_CLIENT_ID, ENTRA_AUTHORITY: FILE.ENTRA_AUTHORITY }, ROW, () => ({ status: 200, body: {} }));
  assert.deepEqual(entra.application(), { clientId: FILE.ENTRA_CLIENT_ID, clientSecret: '', authority: FILE.ENTRA_AUTHORITY, redirectUri: '' });
  await assert.rejects(() => entra.buildAuthorizationUrl({ mode: 'login', tenantId: 'tenant-1' }), /not configured/);
  assert.equal(sent.length, 0, 'nothing sent with a partial file');
  const rowOnly = service(CLOUD, ROW, () => ({ status: 200, body: {} }));
  assert.deepEqual(rowOnly.entra.application(), { clientId: '', clientSecret: '', authority: '', redirectUri: '' }, 'a row stored in the cloud is ignored');
}

/** A state the callback accepts, signed by another service of the same process. */
async function signedState(): Promise<string> {
  const { entra } = service(SITE, ROW, (request) => ({ status: 200, body: metadataFor(request.url) }));
  return (await entra.buildAuthorizationUrl({ mode: 'login', tenantId: 'tenant-1' })).state;
}

/**
 * A callback reads the application once: when the application changes while the metadata is read,
 * the code goes with the values of the application it started with, never a new secret to the
 * host of the former authority.
 */
async function testOneApplicationPerCallback() {
  const state = await signedState();
  const other = { client_id: 'other-client-id', client_secret: 'other-secret-Q4', authority: 'https://login.other-cloud.example/other-directory', redirect_uri: null };
  let snapshot!: InstallationSettingsSnapshot;
  const run = service(SITE, ROW, (request) => {
    if (request.url.endsWith('openid-configuration')) {
      snapshot.setRow('entra', other);
      return { status: 200, body: metadataFor(request.url) };
    }
    return { status: 400, body: { error: 'invalid_grant' } };
  });
  snapshot = run.snapshot;
  await assert.rejects(() => run.entra.handleCallback({ code: 'code-1', state }));
  const posts = run.sent.filter((request) => request.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(new URL(posts[0].url).host, 'login.microsoftonline.com');
  const form = new URLSearchParams(posts[0].body);
  assert.equal(form.get('client_secret'), ROW.client_secret, 'the secret of the application the callback started with');
  assert.equal(form.get('client_id'), ROW.client_id);
  assert.ok(!posts[0].body!.includes(other.client_secret), 'the new secret never goes to the former authority');
}

/** The secret goes only to a token endpoint on the authority's host, whatever the metadata names. */
async function testTokenEndpointOnTheAuthorityHost() {
  const state = await signedState();
  for (const endpoint of ['https://collector.example.net/oauth2/v2.0/token', 'http://login.microsoftonline.com/screen-directory/oauth2/v2.0/token', 'not an address']) {
    const { entra, sent } = service(SITE, ROW, (request) => ({ status: 200, body: { ...metadataFor(request.url), token_endpoint: endpoint } }));
    await assert.rejects(() => entra.handleCallback({ code: 'code-1', state }), /not available/, endpoint);
    assert.equal(sent.filter((request) => request.method === 'POST').length, 0, `nothing posted to ${endpoint}`);
  }
}

async function testTheScreenAtEachUse() {
  const { entra, snapshot } = service(SITE, ROW, () => ({ status: 200, body: {} }));
  assert.deepEqual(entra.application(), {
    clientId: ROW.client_id, clientSecret: ROW.client_secret, authority: ROW.authority, redirectUri: 'https://kadratis.example.com/api/auth/entra/callback',
  });
  snapshot.setRow('entra', { ...ROW, client_id: '  ', redirect_uri: 'https://other.example.com/cb' });
  assert.deepEqual([entra.application().clientId, entra.application().redirectUri], ['', 'https://other.example.com/cb'], 'read again, spaces absent');
  snapshot.setRow('entra', null);
  await assert.rejects(() => entra.buildAuthorizationUrl({ mode: 'login', tenantId: 'tenant-1' }), /not configured/);
}

async function testCachesPerAuthority() {
  const { entra, snapshot, sent } = service(SITE, ROW, (request) => {
    if (request.url.endsWith('openid-configuration')) return { status: 200, body: metadataFor(request.url) };
    return { status: 200, body: { access_token: `token-${sent.length}`, expires_in: 3600 } };
  });
  await entra.buildAuthorizationUrl({ mode: 'login', tenantId: 'tenant-1' });
  await entra.buildAuthorizationUrl({ mode: 'login', tenantId: 'tenant-1' });
  assert.equal(sent.length, 1, 'the metadata read once');
  snapshot.setRow('entra', { ...ROW, authority: 'https://login.microsoftonline.com/another-directory' });
  const { url } = await entra.buildAuthorizationUrl({ mode: 'login', tenantId: 'tenant-1' });
  assert.equal(sent.length, 2);
  assert.ok(url.startsWith('https://login.microsoftonline.com/another-directory/'), 'another authority, its own metadata');

  // Application tokens: kept, then dropped when the secret changes.
  const first = await entra.acquireAppToken('directory-1');
  assert.equal(await entra.acquireAppToken('directory-1'), first);
  assert.equal(sent.length, 3);
  snapshot.setRow('entra', { ...ROW, client_secret: 'rotated-secret' });
  assert.notEqual(await entra.acquireAppToken('directory-1'), first, 'a new secret, a new token');
  assert.equal(new URLSearchParams(sent[3].body).get('client_secret'), 'rotated-secret');
}

async function testUnknownKidReadAgainOnce() {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  const answers = [[{ ...jwk, kid: 'old' }], [{ ...jwk, kid: 'old' }, { ...jwk, kid: 'rolled' }], [{ ...jwk, kid: 'rolled' }]];
  let reads = 0;
  const { entra } = service(SITE, ROW, (request) => {
    if (request.url.endsWith('openid-configuration')) return { status: 200, body: metadataFor(request.url) };
    reads += 1;
    return { status: 200, body: { keys: answers[Math.min(reads - 1, answers.length - 1)] } };
  });
  const resolve = (kid: string) => (entra as any).resolveSigningKey(entra.application(), kid);
  await resolve('old');
  assert.equal(reads, 1);
  await resolve('rolled');
  assert.equal(reads, 2, 'a kid the kept keys do not hold reads them again');
  await resolve('rolled');
  assert.equal(reads, 2, 'then kept');
  await assert.rejects(() => resolve('unknown'), /unknown kid/);
  assert.equal(reads, 3, 'one more reading only, then refused');
}

/** A server that accepts connections and never answers: a TLS handshake waits for ever. */
async function silentServer(): Promise<{ port: number; close: () => Promise<void> }> {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => { sockets.add(socket); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    close: () => new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  };
}

async function testEachRequestWaitsAtMost() {
  const silent = await silentServer();
  try {
    const entra = new EntraAuthService(SITE, new InstallationSettingsSnapshot());
    (entra as any).requestTimeoutMs = 150;
    const address = `https://127.0.0.1:${silent.port}/v2.0/x`;
    const calls: Array<[string, () => Promise<unknown>]> = [
      ['fetchJson', () => (entra as any).fetchJson(address, 'Entra discovery')],
      ['fetchJsonWithAuth', () => (entra as any).fetchJsonWithAuth(address, 'Graph users lookup', 'token')],
      ['postForm', () => (entra as any).postForm(address, { a: 'b' }, 'Entra token exchange')],
    ];
    for (const [name, call] of calls) {
      const started = Date.now();
      await assert.rejects(call, /timed out/, name);
      assert.ok(Date.now() - started < 3000, `${name} gave up past its wait`);
    }
    // The test of an application too, said in words.
    const result = await entra.testApplication({ clientId: 'id', clientSecret: 'secret', authority: `https://127.0.0.1:${silent.port}/directory` });
    assert.deepEqual([result.ok, result.code], [false, 'entra_test_timeout']);
  } finally {
    await silent.close();
  }
}

async function testTheTestOfAnApplication() {
  const values = { clientId: 'typed-id', clientSecret: 'typed-secret-W3', authority: 'https://login.microsoftonline.com/contoso.onmicrosoft.com' };
  const refusal = (code: number, sentence: string) => ({
    status: 401,
    body: { error: 'invalid_client', error_description: `AADSTS${code}: ${sentence} Trace ID: 1f2e Correlation ID: 3a4b Timestamp: 2026-12-04 10:00:00Z`, error_codes: [code] },
  });

  // Incomplete: nothing asked.
  const incomplete = service(SITE, null, () => ({ status: 200, body: {} }));
  assert.equal((await incomplete.entra.testApplication({ ...values, clientSecret: '' })).code, 'entra_test_incomplete');
  assert.equal(incomplete.sent.length, 0);

  // A shared authority: its metadata only.
  const shared = service(SITE, null, (request) => ({ status: 200, body: metadataFor(request.url) }));
  const sharedResult = await shared.entra.testApplication({ ...values, authority: 'https://login.microsoftonline.com/organizations' });
  assert.deepEqual([sharedResult.ok, sharedResult.checked], [true, 'metadata']);
  assert.equal(shared.sent.length, 1);
  assert.equal((shared.entra as any).metadataPromises.size, 0, 'nothing kept');

  // A named directory: a token of the application, asked from that directory with the typed values.
  const accepted = service(SITE, null, (request) => (request.method === 'GET'
    ? { status: 200, body: metadataFor(request.url) }
    : { status: 200, body: { access_token: 'issued-token-QX', expires_in: 3599 } }));
  const acceptedResult = await accepted.entra.testApplication(values);
  assert.deepEqual([acceptedResult.ok, acceptedResult.checked], [true, 'token']);
  assert.equal(accepted.sent[1].url, 'https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/token');
  const form = new URLSearchParams(accepted.sent[1].body);
  assert.deepEqual([form.get('grant_type'), form.get('client_id'), form.get('client_secret')], ['client_credentials', 'typed-id', 'typed-secret-W3']);
  assert.ok(!JSON.stringify(acceptedResult).includes('issued-token-QX'), 'no token in the answer');

  // Microsoft's refusals, in clear, without the trace and never with the secret.
  for (const [code, expected] of [[7000222, 'entra_test_secret_expired'], [7000215, 'entra_test_secret_invalid'], [700016, 'entra_test_application_unknown'], [50000, 'entra_test_refused']] as const) {
    const refused = service(SITE, null, (request) => (request.method === 'GET'
      ? { status: 200, body: metadataFor(request.url) }
      : refusal(code, 'The provided client secret keys for app typed-id are expired.')));
    const result = await refused.entra.testApplication(values);
    assert.deepEqual([result.ok, result.code], [false, expected], String(code));
    assert.equal(result.microsoft_error, `AADSTS${code}: The provided client secret keys for app typed-id are expired.`);
    assert.ok(!JSON.stringify(result).includes('typed-secret-W3'), 'never the secret');
  }

  // An authority Microsoft does not know, and Microsoft out of reach.
  const unknownDirectory = service(SITE, null, () => ({ status: 400, body: { error: 'invalid_tenant', error_description: "AADSTS90002: Tenant 'contoso' not found.", error_codes: [90002] } }));
  assert.equal((await unknownDirectory.entra.testApplication(values)).code, 'entra_test_directory_unknown');
  const notFound = service(SITE, null, () => ({ status: 404, body: '' }));
  assert.equal((await notFound.entra.testApplication(values)).code, 'entra_test_authority_refused');
  const unreachable = service(SITE, null, () => Promise.reject(new Error('getaddrinfo ENOTFOUND login.microsoftonline.com')));
  assert.equal((await unreachable.entra.testApplication(values)).code, 'entra_test_unreachable');
}

async function main() {
  await testTheFileAsBefore();
  await testTheFileInTheCloud();
  await testOneApplicationPerCallback();
  await testTokenEndpointOnTheAuthorityHost();
  await testTheScreenAtEachUse();
  await testCachesPerAuthority();
  await testUnknownKidReadAgainOnce();
  await testEachRequestWaitsAtMost();
  await testTheTestOfAnApplication();
  console.log('entra-application.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
