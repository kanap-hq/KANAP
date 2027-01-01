// @database-spec
import 'reflect-metadata';
process.env.DEPLOYMENT_MODE = 'multi-tenant';
process.env.SSRF_ALLOWED_HOSTS = 'idp.example.test';
process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.SETTINGS_ENCRYPTION_SECRET = 'spec-settings-encryption-secret';
delete process.env.AI_SETTINGS_ENCRYPTION_SECRET;
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'oidc-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';
process.env.APP_BASE_URL ||= 'http://app.oidc.test';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import * as argon2 from 'argon2';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, EntityManager } from 'typeorm';
import { TENANT_PURGE_TABLES } from '../../../admin/tenants/tenant-purge.inventory';
import { purgeTenantTables } from '../../../admin/tenants/tenant-data-purge';
import { waitForBackgroundWork } from '../../../common/background-work';
import { withTenantExecution } from '../../../common/tenant-runner';
import { Features } from '../../../config/features';
import { NotificationsService } from '../../../notifications/notifications.service';
import { AuthService } from '../../auth.service';
import { CLIENT_ID, CLIENT_SECRET, FakeOidcServer, ISSUER } from './fake-oidc-server';

// OpenID Connect sign-in over HTTP, against the database and a server in memory:
// - the settings: saved without ever giving the secret back, tested by a real sign-in that creates
//   and links nothing, turned on after a test only, closed by a change until the next test;
// - the accounts: created with the Contact role, linked after an e-mail confirmation or at once
//   when invited without a password (even created enabled), refused when disabled, found again by `sub` when the address
//   changes;
// - the return belongs to the browser and the workspace that started it, and works once;
// - one provider per workspace; the disconnect makes the accounts local and erases the settings;
// - rights, and isolation between two workspaces that have the same person.

const PASSWORD = 'A-stored-password-1';
let app: INestApplication;
let ds: DataSource;
let port = 0;
const server = new FakeOidcServer();
const created: string[] = [];
const mails: Array<{ to: string; confirmUrl: string; provider: string; identity: any }> = [];
const provisioned: string[] = [];
const invitations: string[] = [];

type Workspace = { id: string; slug: string; admin: string; token: string; reader: string };
type Browser = Map<string, string>;

const inTenant = <T>(id: string, fn: (manager: EntityManager) => Promise<T>) => withTenantExecution(ds, id, fn);

async function call(w: Workspace, method: string, path: string, opts: { token?: string; body?: unknown; browser?: Browser } = {}) {
  const headers: Record<string, string> = {
    'content-type': 'application/json', 'x-probe-tenant': w.id, 'x-probe-slug': w.slug, 'x-forwarded-for': `203.0.113.${1 + Math.floor(Math.random() * 250)}`,
  };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.browser?.size) headers.cookie = [...opts.browser].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method, headers, redirect: 'manual', body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: AbortSignal.timeout(10_000),
  });
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attributes] = line.split(';').map((part) => part.trim());
    const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
    if (name.startsWith('oidc_')) {
      assert.ok(attributes.includes('HttpOnly') && attributes.includes('SameSite=Lax') && attributes.includes('Path=/api/auth/oidc'), line);
    }
    if (value) opts.browser?.set(name, value); else opts.browser?.delete(name);
  }
  const text = await res.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  assert.ok(!text.includes(CLIENT_SECRET), `${path} never answers the secret`);
  return { status: res.status, body, location: res.headers.get('location') };
}

async function workspace(): Promise<Workspace> {
  const id = randomUUID();
  const slug = `oidc-${id.slice(0, 8)}`;
  await ds.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'OIDC probe', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`, [id, slug]);
  created.push(id);
  await inTenant(id, async (manager) => {
    for (const [name, rights] of Object.entries({ Administrator: {}, Contact: {}, 'Settings reader': { organization: 'reader' } })) {
      const [role] = await manager.query(`INSERT INTO roles (tenant_id, role_name, is_system) VALUES ($1, $2, true) RETURNING id`, [id, name]);
      for (const [resource, level] of Object.entries(rights)) {
        await manager.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [id, role.id, resource, level]);
      }
    }
  });
  const admin = await person(id, 'admin', { role: 'Administrator' });
  const reader = await person(id, 'reader', { role: 'Settings reader' });
  return { id, slug, admin, token: await tokenOf(id, admin), reader: await tokenOf(id, reader) };
}

async function person(tenantId: string, name: string, opts: { role?: string; status?: string; password?: boolean } = {}): Promise<string> {
  const hash = opts.password === false ? null : await argon2.hash(PASSWORD);
  return inTenant(tenantId, async (manager) => {
    const [role] = await manager.query(`SELECT id FROM roles WHERE tenant_id = $1 AND role_name = $2`, [tenantId, opts.role ?? 'Settings reader']);
    const [row] = await manager.query(
      `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status, password_hash) VALUES ($1, $2, 'Local', $3, $4, $5, $6) RETURNING id`,
      [tenantId, `${name}@example.test`, name, role.id, opts.status ?? 'enabled', hash]);
    await manager.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`, [tenantId, row.id, role.id]);
    return row.id;
  });
}

async function tokenOf(tenantId: string, userId: string): Promise<string> {
  return inTenant(tenantId, async (manager) => {
    const [user] = await manager.query(`SELECT u.id, u.email, u.role_id, r.role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`, [userId]);
    const tokens = await app.get(AuthService, { strict: false }).signTokens(
      { id: user.id, email: user.email, role: { id: user.role_id, role_name: user.role_name } as any, tenant_id: tenantId }, manager);
    return tokens.access_token;
  });
}

async function account(w: Workspace, email: string) {
  const [row] = await inTenant(w.id, (manager) => manager.query(
    `SELECT u.id, u.status, u.first_name, u.external_auth_provider AS provider, u.external_subject AS subject, u.password_hash, r.role_name AS role
       FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.tenant_id = $1 AND u.email = $2`, [w.id, email]));
  return row ?? null;
}

const SETTINGS = { display_name: 'Keycloak', issuer: ISSUER, client_id: CLIENT_ID, client_secret: CLIENT_SECRET };
const save = (w: Workspace, change: Record<string, unknown> = {}, token = w.token) => call(w, 'PUT', '/admin/auth/oidc', { token, body: { ...SETTINGS, ...change } });
const state = async (w: Workspace) => (await call(w, 'GET', '/admin/auth/oidc', { token: w.token })).body;

/** The administrator's test, to its end: the result as the page reads it. */
async function runTest(w: Workspace) {
  const browser: Browser = new Map();
  const started = await call(w, 'POST', '/admin/auth/oidc/test', { token: w.token, browser });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  if (!started.body.url) return started.body;
  const back = await call(w, 'GET', `/auth/oidc/callback?${server.authorize(started.body.url)}`, { browser });
  return JSON.parse(new URLSearchParams(back.location!.split('#')[1]).get('oidcTest')!);
}

async function connected(change: Record<string, unknown> = {}): Promise<Workspace> {
  const w = await workspace();
  assert.equal((await save(w, change)).status, 200);
  assert.equal((await runTest(w)).ok, true);
  const activated = await call(w, 'POST', '/admin/auth/oidc/activate', { token: w.token });
  assert.equal(activated.status, 200, JSON.stringify(activated.body));
  return w;
}

/** A person's sign-in up to its last redirection. */
async function signIn(w: Workspace, browser: Browser = new Map()): Promise<URL> {
  const started = await call(w, 'GET', '/auth/oidc/login?redirectTo=%2Fbudget', { browser });
  if (!started.location!.startsWith(ISSUER)) return new URL(started.location!);
  const back = await call(w, 'GET', `/auth/oidc/callback?${server.authorize(started.location!)}`, { browser });
  const landed = new URL(back.location!);
  const opens = landed.pathname === '/login/callback';
  assert.deepEqual([...browser.keys()].map((name) => name.startsWith('oidc_handoff_')), opens ? [true] : [], 'the return takes the cookie out');
  if (opens) browsers.set(landed.href, browser);
  return landed;
}
/** The browser a sign-in ended in, by the page it landed on. */
const browsers = new Map<string, Browser>();

const fragment = (url: URL) => new URLSearchParams(url.hash.slice(1));
const refusal = (url: URL) => url.searchParams.get('ssoError');

async function session(w: Workspace, url: URL, browser = browsers.get(url.href)) {
  assert.equal(url.pathname, '/login/callback', url.href);
  assert.equal(fragment(url).get('provider'), 'oidc');
  return call(w, 'POST', '/auth/oidc/session', { body: { handoff: fragment(url).get('handoff') }, browser });
}

before(async () => {
  const { AppModule } = await import('../../../app.module');
  const { useRequestPipeline } = await import('../../../common/request-pipeline');
  const { applyTrustProxy, resolveTrustProxy } = await import('../../../common/client-address');
  const { EmailService } = await import('../../../email/email.service');
  app = await NestFactory.create(AppModule, { logger: false });
  ds = app.get(DataSource);
  applyTrustProxy(app.getHttpAdapter().getInstance(), resolveTrustProxy('1', false));
  app.use((req: any, _res: any, next: () => void) => {
    if (req.headers['x-probe-tenant']) req.tenant = { id: req.headers['x-probe-tenant'], slug: req.headers['x-probe-slug'], name: 'OIDC probe' };
    next();
  });
  useRequestPipeline(app, ds);
  await app.listen(0, '127.0.0.1');
  port = (app.getHttpServer().address() as AddressInfo).port;
  (Features as any).EMAIL_ENABLED = true;
  (app.get(EmailService, { strict: false }) as any).sendSsoLinkConfirmationEmail = async (mail: any) => { mails.push(mail); };
  (app.get(EmailService, { strict: false }) as any).sendUserMicrosoftInviteEmail = async (mail: any) => { invitations.push(mail.to); };
  (app.get(NotificationsService, { strict: false }) as any).notifySsoUserProvisioned = async ({ userEmail }: any) => { provisioned.push(userEmail); };
});

beforeEach(() => {
  server.install();
  server.claims = { email: 'alice@example.test', email_verified: true, given_name: 'Alice', family_name: 'Martin' };
  server.override = {};
  mails.length = 0;
  provisioned.length = 0;
  invitations.length = 0;
});

after(async () => {
  server.restore();
  await waitForBackgroundWork(Date.now() + 5000);
  for (const id of created) {
    await inTenant(id, (manager) => purgeTenantTables(manager, TENANT_PURGE_TABLES));
    await ds.query(`DELETE FROM tenants WHERE id = $1`, [id]);
  }
  await app.close();
  // The application keeps timers of its own.
  setTimeout(() => process.exit(process.exitCode ?? 0), 200).unref();
});

test('settings: saved without giving the secret back, tested, then turned on', async () => {
  const w = await workspace();
  assert.deepEqual((await state(w)).settings, null);
  assert.equal((await call(w, 'POST', '/admin/auth/oidc/activate', { token: w.token })).body.code, 'OIDC_TEST_REQUIRED');
  assert.equal((await save(w, { client_secret: undefined })).body.code, 'OIDC_SECRET_REQUIRED');
  assert.equal((await save(w, { issuer: 'http://idp.example.test' })).body.code, 'oidc_https_required');
  assert.equal((await save(w, { email_claim: 'a b' })).status, 400);

  const saved = await save(w, { issuer: `${ISSUER}/.well-known/openid-configuration`, scopes: 'profile  email' });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.settings, {
    display_name: 'Keycloak', issuer: ISSUER, client_id: CLIENT_ID, scopes: 'openid profile email', email_claim: 'email', require_verified_email: true,
  });
  assert.equal(saved.body.redirect_uri.endsWith('/api/auth/oidc/callback'), true);
  assert.deepEqual([saved.body.tested, saved.body.active, saved.body.administrator_has_password], [false, false, true]);
  assert.equal((await call(w, 'GET', '/public/tenant-info')).body.oidcSignIn, null);
  assert.equal(refusal(await signIn(w)), 'SSO_SIGN_IN_NOT_SET_UP', 'no sign-in before it is turned on');

  const result = await runTest(w);
  assert.equal(result.ok, true);
  assert.deepEqual(Object.fromEntries(result.claims), { sub: 'alice-sub', email: 'alice@example.test', email_verified: 'true', given_name: 'Alice', family_name: 'Martin' });
  assert.equal(await account(w, 'alice@example.test'), null, 'a test creates no account');
  assert.equal((await call(w, 'POST', '/admin/auth/oidc/activate', { token: w.token })).body.sign_in_open, true);
  assert.equal((await call(w, 'GET', '/public/tenant-info')).body.oidcSignIn, 'Keycloak');

  const [stored] = await inTenant(w.id, (manager) => manager.query(`SELECT client_secret_encrypted FROM tenant_oidc_settings WHERE tenant_id = $1`, [w.id]));
  assert.ok(!stored.client_secret_encrypted.includes(CLIENT_SECRET));
  const history = await inTenant(w.id, (manager) => manager.query(`SELECT table_name, action, before_json, after_json FROM audit_log WHERE tenant_id = $1`, [w.id]));
  assert.ok(!JSON.stringify(history).includes(CLIENT_SECRET) && !JSON.stringify(history).includes(stored.client_secret_encrypted));
  assert.deepEqual(history.filter((row: any) => row.table_name === 'tenant_oidc_settings').map((row: any) => row.action), ['create']);
});

test('a test says what to correct, and a change closes the sign-in until the next one', async () => {
  const w = await connected();
  await save(w, { client_secret: 'wrong' });
  let now = await state(w);
  assert.deepEqual([now.active, now.sign_in_open, now.tested], [true, false, false]);
  assert.equal(refusal(await signIn(w)), 'SSO_SIGN_IN_NOT_SET_UP');
  assert.equal((await runTest(w)).code, 'oidc_client_refused');
  assert.equal((await state(w)).last_test.code, 'oidc_client_refused');
  await save(w);
  server.claims = { email: 'alice@example.test', email_verified: false };
  const unverified = await runTest(w);
  assert.equal(unverified.code, 'oidc_email_unverified');
  assert.ok(unverified.claims.some(([name, value]: [string, string]) => name === 'email_verified' && value === 'false'), 'the fields received are shown on a refusal');
  await save(w, { client_secret: undefined, require_verified_email: false });
  assert.equal((await runTest(w)).ok, true);
  now = await state(w);
  assert.deepEqual([now.sign_in_open, now.tested], [true, true], 'the sign-in opens again by itself');
  // A name on a button asks for no test; a failed test leaves settings that work as they are.
  await save(w, { client_secret: undefined, require_verified_email: false, display_name: 'Company account' });
  assert.equal((await state(w)).sign_in_open, true);
  server.override = { '/openid-configuration': () => new Response('', { status: 503 }) };
  assert.equal((await runTest(w)).code, 'oidc_configuration_missing');
  assert.equal((await state(w)).sign_in_open, true);
});

test('the server address is locked while people sign in with it, and its secret goes to it only', async () => {
  const w = await workspace();
  await save(w);
  assert.equal((await save(w, { issuer: 'https://idp.example.test/realms/other', client_secret: undefined })).body.code, 'OIDC_SECRET_REQUIRED');
  const on = await connected();
  assert.equal((await save(on, { issuer: 'https://idp.example.test/realms/other' })).body.code, 'OIDC_ISSUER_LOCKED');
  assert.equal((await call(on, 'DELETE', '/admin/auth/oidc', { token: on.token })).body.code, 'OIDC_IN_USE');
  assert.equal((await call(w, 'DELETE', '/admin/auth/oidc', { token: w.token })).body.settings, null);
});

test('first sign-in, then the next ones: one account, found by its identity', async () => {
  const w = await connected();
  const first = await signIn(w);
  const opened = await session(w, first);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(opened.body.redirectTo, '/budget');
  const alice = await account(w, 'alice@example.test');
  assert.deepEqual([alice.role, alice.status, alice.provider, alice.subject, alice.first_name], ['Contact', 'enabled', 'oidc', 'alice-sub', 'Alice']);
  assert.deepEqual(provisioned, ['alice@example.test']);

  // The address changes at the server, the names in Kadratis: the same account, its names kept.
  await inTenant(w.id, (manager) => manager.query(`UPDATE users SET first_name = 'Ali' WHERE id = $1`, [alice.id]));
  server.claims = { email: 'alice.new@example.test', email_verified: true, given_name: 'Alice' };
  assert.equal((await session(w, await signIn(w))).status, 201);
  assert.equal(await account(w, 'alice.new@example.test'), null);
  assert.equal((await account(w, 'alice@example.test')).first_name, 'Ali');
  assert.equal(provisioned.length, 1);

  await inTenant(w.id, (manager) => manager.query(`UPDATE users SET status = 'disabled' WHERE id = $1`, [alice.id]));
  assert.equal(refusal(await signIn(w)), 'SSO_NOT_ALLOWED');
  await waitForBackgroundWork(Date.now() + 5000);
  const events = await inTenant(w.id, (manager) => manager.query(
    `SELECT action, source_ref FROM audit_log WHERE tenant_id = $1 AND table_name = 'auth' ORDER BY created_at`, [w.id]));
  assert.deepEqual(events.map((row: any) => [row.action, row.source_ref]).filter(([action]: string[]) => action.startsWith('sso')), [
    ['sso_login', null], ['sso_login', null], ['sso_login_failed', 'not_allowed'],
  ]);
});

test('an existing account is linked by its owner only; an invited one without a password at once', async () => {
  const w = await connected();
  await person(w.id, 'alice');
  const held = await signIn(w);
  assert.equal(held.searchParams.get('ssoNotice'), 'SSO_LINK_SENT');
  await waitForBackgroundWork(Date.now() + 5000);
  assert.deepEqual([mails.length, mails[0].to, mails[0].provider], [1, 'alice@example.test', 'Keycloak']);
  assert.equal((await account(w, 'alice@example.test')).provider, null);
  const link = new URL(mails[0].confirmUrl);
  assert.equal(link.pathname, '/login/link-account');
  const token = fragment(link).get('token');
  const other = await connected();
  assert.equal((await call(other, 'POST', '/auth/oidc/link', { body: { token } })).body.message, 'SSO_LINK_INVALID');
  assert.deepEqual((await call(w, 'POST', '/auth/oidc/link', { body: { token } })).body, { linked: true });
  assert.equal((await call(w, 'POST', '/auth/oidc/link', { body: { token } })).body.message, 'SSO_LINK_INVALID', 'once');
  const alice = await account(w, 'alice@example.test');
  assert.deepEqual([alice.provider, alice.subject, !!alice.password_hash], ['oidc', 'alice-sub', true]);
  assert.equal((await session(w, await signIn(w))).status, 201);
  assert.ok((await account(w, 'alice@example.test')).password_hash, 'the local password stays');

  // Another identity with this address does not take the account.
  server.claims = { sub: 'mallory-sub', email: 'alice@example.test', email_verified: true };
  assert.equal(refusal(await signIn(w)), 'SSO_ACCOUNT_LINKED');

  await person(w.id, 'erin', { status: 'invited', password: false });
  server.claims = { sub: 'erin-sub', email: 'erin@example.test', email_verified: true };
  assert.equal((await session(w, await signIn(w))).status, 201);
  assert.deepEqual([(await account(w, 'erin@example.test')).status, (await account(w, 'erin@example.test')).provider], ['enabled', 'oidc']);

  // Created enabled and never used, then invited to use the server: linked at once, one e-mail only.
  // With a password, the confirmation stays.
  const invite = async (name: string, password: boolean) => {
    const id = await person(w.id, name, { password });
    const sent = await call(w, 'POST', `/users/${id}/invite`, { token: w.token, body: { sign_in: 'oidc' } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    server.claims = { sub: `${name}-sub`, email: `${name}@example.test`, email_verified: true };
    return signIn(w);
  };
  mails.length = 0;
  assert.equal((await session(w, await invite('marc', false))).status, 201);
  const marc = await account(w, 'marc@example.test');
  assert.deepEqual([marc.status, marc.provider, marc.role, invitations.length, mails.length], ['enabled', 'oidc', 'Settings reader', 1, 0]);
  assert.equal((await invite('paula', true)).searchParams.get('ssoNotice'), 'SSO_LINK_SENT');
  const paula = await account(w, 'paula@example.test');
  assert.deepEqual([paula.status, paula.provider], ['enabled', null]);

  // Two accounts whose addresses differ by case alone: the one written as the server writes it, else
  // neither. An address stored with spaces around it is the same one: no second account.
  const sql = (text: string, values: unknown[]) => inTenant(w.id, (manager) => manager.query(text, values));
  const [twin, upper, spaced] = [await person(w.id, 'twin', { password: false, status: 'invited' }), await person(w.id, 'upper', { password: false, status: 'invited' }), await person(w.id, 'spaced', { password: false, status: 'invited' })];
  await sql(`UPDATE users SET email = 'TWIN@example.test' WHERE id = $1`, [upper]);
  await sql(`UPDATE users SET email = ' spaced@example.test ' WHERE id = $1`, [spaced]);
  const signsInAs = async (sub: string, email: string) => { server.claims = { sub, email, email_verified: true }; return signIn(w); };
  assert.equal(refusal(await signsInAs('twin-sub', 'Twin@example.test')), 'SSO_NOT_ALLOWED');
  for (const [id, sub, email] of [[upper, 'upper-sub', 'TWIN@example.test'], [twin, 'twin-sub', 'twin@example.test'], [spaced, 'spaced-sub', 'spaced@example.test']]) {
    assert.equal((await session(w, await signsInAs(sub, email))).status, 201, email);
    assert.deepEqual(await sql(`SELECT id FROM users WHERE tenant_id = $1 AND external_subject = $2`, [w.id, sub]), [{ id }], email);
  }

  await person(w.id, 'gone', { status: 'disabled' });
  server.claims = { sub: 'gone-sub', email: 'gone@example.test', email_verified: true };
  assert.equal(refusal(await signIn(w)), 'SSO_NOT_ALLOWED');

  (Features as any).EMAIL_ENABLED = false;
  try {
    await person(w.id, 'nomail');
    server.claims = { sub: 'nomail-sub', email: 'nomail@example.test', email_verified: true };
    assert.equal(refusal(await signIn(w)), 'SSO_LINK_NEEDS_EMAIL');
  } finally { (Features as any).EMAIL_ENABLED = true; }
});

test('an address read from another field is verified only when it is the verified one', async () => {
  const w = await workspace();
  await save(w, { email_claim: 'preferred_username' });
  server.claims = { email: 'alice@example.test', email_verified: true, preferred_username: 'alice.martin@example.test' };
  assert.equal((await runTest(w)).code, 'oidc_email_unverified', 'the test of the settings says it');
  server.claims = { email: 'alice@example.test', email_verified: true, preferred_username: 'alice@example.test' };
  const on = await connected({ email_claim: 'preferred_username' });
  await person(on.id, 'boss', { role: 'Administrator', status: 'invited', password: false });
  server.claims = { sub: 'mallory-sub', email: 'mallory@example.test', email_verified: true, preferred_username: 'boss@example.test' };
  assert.equal(refusal(await signIn(on)), 'oidc_email_unverified');
  const boss = await account(on, 'boss@example.test');
  assert.deepEqual([boss.status, boss.provider], ['invited', null]);
});

test('a change an administrator makes during a sign-in stays', async () => {
  const w = await connected();
  const demoted = await person(w.id, 'ivan', { role: 'Administrator', status: 'invited', password: false });
  const moved = await person(w.id, 'nora', { role: 'Administrator', status: 'invited', password: false });
  /** Signs in while another transaction holds the account, changed and not committed yet. */
  const during = async (id: string, change: string) => {
    const runner = ds.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [w.id]);
      await runner.query(`UPDATE users SET ${change} WHERE id = $1`, [id]);
      const signing = signIn(w);
      for (let i = 0; ; i += 1) {
        const [{ n }] = await ds.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR NO KEY UPDATE%'`);
        if (n > 0) break;
        assert.ok(i < 200, 'the sign-in waits for the account');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await runner.commitTransaction();
      return await signing;
    } finally { await runner.release(); }
  };
  server.claims = { sub: 'ivan-sub', email: 'ivan@example.test', email_verified: true };
  const contact = `role_id = (SELECT id FROM roles WHERE tenant_id = '${w.id}' AND role_name = 'Settings reader')`;
  assert.equal((await session(w, await during(demoted, contact))).status, 201);
  assert.equal((await account(w, 'ivan@example.test')).role, 'Settings reader');
  server.claims = { sub: 'nora-sub', email: 'nora@example.test', email_verified: true };
  assert.equal(refusal(await during(moved, `email = 'nora.right@example.test'`)), 'SSO_NOT_ALLOWED');
  const nora = await account(w, 'nora.right@example.test');
  assert.deepEqual([nora.status, nora.provider], ['invited', null]);
});

test('returns at the same moment open the same account', async () => {
  const w = await connected();
  const both = await Promise.all([signIn(w), signIn(w), signIn(w)]);
  assert.deepEqual(both.map(refusal), [null, null, null]);
  assert.deepEqual(provisioned, ['alice@example.test']);
  await person(w.id, 'erin', { status: 'invited', password: false });
  server.claims = { sub: 'erin-sub', email: 'erin@example.test', email_verified: true };
  assert.deepEqual((await Promise.all([signIn(w), signIn(w)])).map(refusal), [null, null]);
});

test('a test that receives a lot answers in a header a proxy accepts', async () => {
  const w = await workspace();
  await save(w);
  server.claims = { email: 'alice@example.test', email_verified: true, ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`field_${i}`, 'é"'.repeat(60)])), last: 'seen' };
  const browser: Browser = new Map();
  const started = await call(w, 'POST', '/admin/auth/oidc/test', { token: w.token, browser });
  const { location } = await call(w, 'GET', `/auth/oidc/callback?${server.authorize(started.body.url)}`, { browser });
  assert.ok(location!.length < 2600, `${location!.length}`);
  const result = JSON.parse(new URLSearchParams(location!.split('#')[1]).get('oidcTest')!);
  assert.ok(result.ok && result.claims.some(([name]: [string]) => name === 'email'));
});

test('the return belongs to the browser and the workspace that started it, once', async () => {
  const w = await connected();
  const browser: Browser = new Map();
  const started = await call(w, 'GET', '/auth/oidc/login', { browser });
  const kept = new Map(browser);
  const back = `/auth/oidc/callback?${server.authorize(started.location!)}`;
  const at = async (where: Workspace, jar: Browser) => refusal(new URL((await call(where, 'GET', back, { browser: jar })).location!));
  assert.equal(await at(w, new Map()), 'oidc_state_invalid', 'another browser');
  const other = await connected();
  assert.equal(await at(other, new Map(kept)), 'oidc_state_invalid', 'another workspace');
  assert.equal(await at(w, browser), null, 'the browser that left');
  assert.equal(await at(w, browser), 'oidc_state_invalid', 'a second return');
  assert.equal(await at(w, new Map(kept)), 'SSO_FAILED', 'a copied cookie: the code was used');

  // Settings changed between the start and the return.
  const jar: Browser = new Map();
  const again = await call(w, 'GET', '/auth/oidc/login', { browser: jar });
  await save(w, { scopes: 'openid email' });
  await runTest(w);
  assert.equal(refusal(new URL((await call(w, 'GET', `/auth/oidc/callback?${server.authorize(again.location!)}`, { browser: jar })).location!)), 'oidc_settings_changed');
  // Never off the site.
  const out = await call(w, 'GET', '/auth/oidc/login?redirectTo=%2F%2Fevil.example.test', { browser: jar });
  const landed = new URL((await call(w, 'GET', `/auth/oidc/callback?${server.authorize(out.location!)}`, { browser: jar })).location!);
  assert.equal((await session(w, landed, jar)).body.redirectTo, '/');
  const tab = await call(w, 'GET', '/auth/oidc/login?redirectTo=%2F%09%2Fevil.example.test', { browser: jar });
  const home = new URL((await call(w, 'GET', `/auth/oidc/callback?${server.authorize(tab.location!)}`, { browser: jar })).location!);
  assert.equal((await session(w, home, jar)).body.redirectTo, '/');
  // The page's address sent to someone else opens nothing there, and once here.
  const mine = await signIn(w);
  assert.equal((await session(w, mine, new Map())).status, 400, 'another browser');
  assert.equal((await session(w, mine)).status, 201);
  assert.equal((await session(w, mine)).status, 400, 'a second use');
  // A hand-off opens a session in its own workspace, and is no access token.
  const handoff = fragment(landed).get('handoff')!;
  assert.equal((await call(other, 'POST', '/auth/oidc/session', { body: { handoff } })).status, 400);
  assert.equal((await call(w, 'GET', '/auth/me', { token: handoff })).status, 401);
});

test('one provider per workspace, and the disconnect', async () => {
  const w = await workspace();
  await ds.query(`UPDATE tenants SET sso_provider = 'entra', entra_tenant_id = 'dir', sso_enabled = true WHERE id = $1`, [w.id]);
  await save(w);
  assert.equal((await runTest(w)).ok, true, 'prepared and tested beside Microsoft');
  assert.equal((await call(w, 'POST', '/admin/auth/oidc/activate', { token: w.token })).body.code, 'SSO_OTHER_PROVIDER');
  assert.equal((await call(w, 'POST', '/admin/auth/disconnect', { token: w.token, body: {} })).status, 201);
  assert.notEqual((await state(w)).settings, null, 'the Microsoft disconnect leaves the prepared settings');
  assert.equal((await call(w, 'POST', '/admin/auth/oidc/activate', { token: w.token })).status, 200);
  assert.equal((await call(w, 'POST', '/auth/entra/setup/start', { token: w.token })).body.code, 'SSO_OTHER_PROVIDER');

  const held = await signIn(w);
  assert.deepEqual((await call(w, 'GET', '/admin/auth/settings', { token: w.token })).body.disconnect, { keep_password: 0, need_password: 0, password_required: false }, 'a Contact has no access to keep');
  // The role given after a first sign-in comes beside Contact: this person sets a password then.
  const alice = await account(w, 'alice@example.test');
  await inTenant(w.id, (manager) => manager.query(
    `INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) SELECT $1, $2, id, false FROM roles WHERE tenant_id = $1 AND role_name = 'Settings reader'`, [w.id, alice.id]));
  assert.equal((await call(w, 'GET', '/admin/auth/settings', { token: w.token })).body.disconnect.need_password, 1);
  const done = await call(w, 'POST', '/admin/auth/disconnect', { token: w.token, body: {} });
  assert.deepEqual(done.body, { ok: true, accounts_made_local: 1 });
  assert.equal((await state(w)).settings, null, 'the settings and their secret are erased');
  assert.equal((await account(w, 'alice@example.test')).provider, null);
  const auth = app.get(AuthService, { strict: false });
  await inTenant(w.id, async (manager) => {
    const user = { id: alice.id, email: 'alice@example.test', tenant_id: w.id };
    const token = await auth.createPasswordResetToken(user, manager);
    await auth.resetPasswordWithToken(token, PASSWORD, { manager });
  });
  assert.ok((await account(w, 'alice@example.test')).password_hash);
  assert.equal((await session(w, held)).body.message, 'SSO_SIGN_IN_NOT_SET_UP');
});

test('rights and isolation', async () => {
  const w = await connected();
  assert.equal((await call(w, 'GET', '/admin/auth/oidc', { token: w.reader })).status, 200);
  assert.equal((await save(w, {}, w.reader)).status, 403);
  for (const [method, path] of [['POST', '/test'], ['POST', '/activate'], ['DELETE', '']]) {
    assert.equal((await call(w, method, `/admin/auth/oidc${path}`, { token: w.reader })).status, 403, `${method} ${path}`);
  }
  assert.equal((await call(w, 'GET', '/admin/auth/oidc')).status, 401);
  const other = await connected({ display_name: 'Other' });
  await session(w, await signIn(w));
  await session(other, await signIn(other));
  assert.notEqual((await account(w, 'alice@example.test')).id, (await account(other, 'alice@example.test')).id);
  const seen = await inTenant(w.id, (manager) => manager.query(`SELECT tenant_id FROM tenant_oidc_settings`));
  assert.deepEqual(seen.map((row: any) => row.tenant_id), [w.id], 'the database shows a workspace its own settings only');
  await assert.rejects(inTenant(w.id, (manager) => manager.query(
    `INSERT INTO tenant_oidc_settings (tenant_id, display_name, issuer, client_id, client_secret_encrypted) VALUES ($1, 'x', 'x', 'x', 'x')`, [randomUUID()])), /row-level security/);
});

test('a workspace moved to another installation asks for its secret, then opens again', async () => {
  const w = await connected();
  // As scripts/tenant-import.sh leaves it.
  await inTenant(w.id, (manager) => manager.query(`UPDATE tenant_oidc_settings SET client_secret_encrypted = '', tested_revision = NULL, last_test = NULL WHERE tenant_id = $1`, [w.id]));
  await ds.query(`UPDATE tenants SET sso_enabled = false WHERE id = $1`, [w.id]);
  assert.equal(refusal(await signIn(w)), 'SSO_SIGN_IN_NOT_SET_UP');
  assert.equal((await call(w, 'POST', '/admin/auth/oidc/test', { token: w.token })).body.code, 'OIDC_SECRET_UNREADABLE');
  await save(w);
  assert.equal((await runTest(w)).ok, true);
  assert.equal((await state(w)).sign_in_open, true);
});

test('the page knows when no e-mail can be sent', async () => {
  const w = await workspace();
  assert.equal((await state(w)).email_available, true);
  (Features as any).EMAIL_ENABLED = false;
  try { assert.equal((await state(w)).email_available, false); } finally { (Features as any).EMAIL_ENABLED = true; }
});

test('without an encryption key, nothing is stored and the page says why', async () => {
  const w = await workspace();
  const key = process.env.SETTINGS_ENCRYPTION_SECRET;
  delete process.env.SETTINGS_ENCRYPTION_SECRET;
  try {
    assert.equal((await state(w)).encryption_available, false);
    assert.equal((await save(w)).body.code, 'OIDC_ENCRYPTION_KEY_MISSING');
  } finally { process.env.SETTINGS_ENCRYPTION_SECRET = key; }
});
