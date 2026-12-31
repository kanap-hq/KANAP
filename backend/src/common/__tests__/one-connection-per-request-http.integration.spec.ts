import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import * as argon2 from 'argon2';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import dataSource from '../../data-source';
import {
  ActivatedTenant,
  buildServices,
  cleanupTenants,
  createActivatedTenant,
  inTenant,
  runSpecs,
  Services,
} from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { AuditService } from '../../audit/audit.service';
import { SecurityEventsService } from '../../audit/security-events.service';
import { AuthController } from '../../auth/auth.controller';
import { AuthService } from '../../auth/auth.service';
import { EntraAuthService } from '../../auth/entra-auth.service';
import { EntraDirectorySyncService } from '../../auth/entra-directory-sync.service';
import { EntraController } from '../../auth/entra.controller';
import { loginAttemptLimitProvider } from '../../auth/login-attempt-limit';
import { OidcProtocolService } from '../../auth/oidc/oidc-protocol.service';
import { giveHandoff, signOidcLinkConfirmation } from '../../auth/oidc/oidc-round-trip';
import { OidcSettingsService } from '../../auth/oidc/oidc-settings.service';
import { OidcController } from '../../auth/oidc/oidc.controller';
import { BillingController } from '../../billing/billing.controller';
import { BillingService } from '../../billing/billing.service';
import { StripeWebhookService } from '../../billing/stripe-webhook.service';
import { StripeClientService } from '../../billing/stripe/stripe.client';
import { StripeConfigService } from '../../billing/stripe/stripe.config';
import { Subscription } from '../../billing/subscription.entity';
import { GTC_VERSION } from '../../billing/terms';
import { Features } from '../../config/features';
import { FxIngestionService } from '../../currency/fx-ingestion.service';
import { DemoDataService } from '../../demo-data/demo-data.service';
import { EmailService } from '../../email/email.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { RolePermission } from '../../permissions/role-permission.entity';
import { UserPageRole } from '../../permissions/user-page-role.entity';
import { PublicController } from '../../public/public.controller';
import { TrialSignup } from '../../public/trial-signup.entity';
import { TurnstileService } from '../../public/turnstile.service';
import { TenantBaselineService } from '../../tenants/tenant-baseline.service';
import { Tenant } from '../../tenants/tenant.entity';
import { TenantsService } from '../../tenants/tenants.service';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { waitForBackgroundWork } from '../background-work';
import { ListContextsService } from '../list-context/list-contexts.service';
import { RATE_LIMITS } from '../rate-limit';
import { createRequestFinalizer } from '../request-finalizer.middleware';
import { useRequestPipeline } from '../request-pipeline';
import { StorageService } from '../storage/storage.service';

// One request, one database connection: with a pool of two connections, several requests of a same
// route at once all get their normal answer. A route that asked for a second connection while its
// request holds the first would wait for a connection only its neighbours can give back.
// And what a route writes for a refused request stays written: the refused renewal's session is
// closed, the events are recorded, the id of a Stripe customer just created is kept.

const AT_ONCE = 8;
const PASSWORD = 'Probe-pass-2026';
const DIRECTORY = '11111111-2222-4333-8444-555555555555';

let app: INestApplication;
let svc: Services;
let a: ActivatedTenant;
let customersCreated = 0;

/** The plan the fake Stripe subscription is on; a schedule plans a switch to monthly. */
let plan: { interval: 'month' | 'year'; scheduled: boolean };
let subscriptionsCreated: string[] = [];
/** Runs once, between the creation of the subscription and the end of the request that made it. */
let duringTheOrder: (() => Promise<void>) | null = null;
let failSubscriptions = false;

const stripePrice = () => ({
  id: plan.interval === 'year' ? process.env.STRIPE_PRICE_MAX_ANNUAL : process.env.STRIPE_PRICE_MAX_MONTHLY,
  currency: 'eur', unit_amount: 100, recurring: { interval: plan.interval },
});
const stripeSubscription = (id: string, collectionMethod = 'send_invoice') => ({
  object: 'subscription', id, customer: 'cus_one_connection', status: 'active', collection_method: collectionMethod, currency: 'eur',
  latest_invoice: { id: 'in_one', status: 'paid' }, metadata: { tenant_id: a.tenantId }, schedule: plan.scheduled ? 'sched_1' : null,
  items: { data: [{ id: 'si_1', quantity: 1, price: stripePrice() }] },
});

const stripeClient = {
  customers: {
    create: async () => { customersCreated += 1; return { id: 'cus_one_connection' }; },
    retrieve: async (id: string) => ({ id }),
    update: async () => ({}),
    listTaxIds: async () => ({ data: [] }),
    createTaxId: async () => ({}),
  },
  billingPortal: { sessions: { create: async () => ({ id: 'bps_1', url: 'https://billing.example.test/session' }) } },
  checkout: { sessions: { create: async () => ({ id: 'cs_1', url: 'https://checkout.example.test/session' }) } },
  invoices: {
    list: async () => {
      const run = duringTheOrder;
      duringTheOrder = null;
      await run?.();
      return { data: [] };
    },
    retrieve: async (id: string) => ({ id, status: 'paid', hosted_invoice_url: 'https://invoice.example.test' }),
    update: async () => ({}),
  },
  paymentMethods: { list: async () => ({ data: [] }) },
  subscriptionSchedules: {
    retrieve: async (id: string) => ({
      id, status: 'active', current_phase: { end_date: 2_000_000_000 },
      phases: [{ start_date: 2_000_000_000, items: [{ price: process.env.STRIPE_PRICE_MAX_MONTHLY }] }],
    }),
    release: async () => ({}),
  },
  subscriptions: {
    create: async () => {
      if (failSubscriptions) throw new Error('Stripe is unavailable');
      const id = `sub_one_${subscriptionsCreated.length + 1}`;
      subscriptionsCreated.push(id);
      return stripeSubscription(id);
    },
    retrieve: async (id: string) => stripeSubscription(id, plan.interval === 'month' ? 'charge_automatically' : 'send_invoice'),
    update: async (id: string) => stripeSubscription(id),
  },
};

const entraStub = {
  buildAuthorizationUrl: async () => ({ url: 'https://login.example.test/authorize' }),
  peekState: () => ({ tenantId: a.tenantId, mode: 'login' }),
  // Another directory than the workspace's: the callback refuses it once it has read the workspace.
  handleCallback: async () => ({ mode: 'login', tenantId: a.tenantId, redirectTo: '/', claims: { tid: 'another-directory' }, accessToken: null }),
  verifyLoginHandoff: () => ({ tenantId: a.tenantId, userId: a.ownerId, redirectTo: '/' }),
  verifyLinkConfirmation: () => ({ tenantId: a.tenantId, userId: a.ownerId, tid: DIRECTORY, oid: 'oid', email: a.ownerEmail }),
};

function moduleOf(services: Services) {
  const permissions = new PermissionsService(dataSource.getRepository(UserPageRole), dataSource.getRepository(RolePermission));
  const stripeConfig = new StripeConfigService();
  @Module({
    imports: [ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 10 }] })],
    controllers: [AuthController, EntraController, OidcController, PublicController, BillingController],
    providers: [
      ListContextsService,
      loginAttemptLimitProvider,
      { provide: DataSource, useValue: dataSource },
      { provide: TenantsService, useValue: services.tenants },
      { provide: UsersService, useValue: services.users },
      { provide: AuthService, useValue: services.auth },
      { provide: AuditService, useValue: services.audit },
      { provide: TenantBaselineService, useValue: services.baseline },
      { provide: PermissionsService, useValue: permissions },
      { provide: SecurityEventsService, useValue: new SecurityEventsService(dataSource) },
      { provide: StripeConfigService, useValue: stripeConfig },
      { provide: StripeClientService, useValue: { getClient: () => stripeClient } },
      {
        provide: BillingService,
        useValue: new BillingService(
          dataSource.getRepository(Subscription), dataSource.getRepository(User), dataSource.getRepository(Tenant),
          { getClient: () => stripeClient } as any, stripeConfig, dataSource, services.audit,
        ),
      },
      { provide: EntraAuthService, useValue: entraStub },
      { provide: OidcProtocolService, useValue: {} },
      { provide: OidcSettingsService, useValue: {} },
      { provide: EntraDirectorySyncService, useValue: {} },
      { provide: NotificationsService, useValue: {} },
      { provide: EmailService, useValue: { sendPasswordResetEmail: async () => undefined } },
      { provide: FxIngestionService, useValue: { maybeRefreshOnLogin: async () => undefined } },
      { provide: getRepositoryToken(TrialSignup), useValue: dataSource.getRepository(TrialSignup) },
      { provide: TurnstileService, useValue: {} },
      { provide: StorageService, useValue: { getObjectStream: async () => ({ stream: Readable.from(['logo']), contentType: 'image/png', contentLength: 4 }) } },
      { provide: DemoDataService, useValue: {} },
    ],
  })
  class OneConnectionProbeModule {}
  return OneConnectionProbeModule;
}

type Answer = { status: number; body: any; location: string | null };

async function call(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>, token?: string, cookie?: string): Promise<Answer> {
  const { port } = app.getHttpServer().address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    redirect: 'manual',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let parsed: any = text;
  try { parsed = JSON.parse(text); } catch { /* a logo */ }
  return { status: res.status, body: parsed, location: res.headers.get('location') };
}

/** `AT_ONCE` requests together: every one answers `status`. */
async function together(label: string, status: number, send: (index: number) => Promise<Answer>): Promise<Answer[]> {
  const answers = await Promise.all(Array.from({ length: AT_ONCE }, (_, index) => send(index)));
  assert.deepEqual(answers.map((answer) => answer.status), Array(AT_ONCE).fill(status), `${label}: ${JSON.stringify(answers[0].body)}`);
  assert.equal(await waitForBackgroundWork(Date.now() + 10_000), 0, `${label}: the events are written`);
  return answers;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

async function addSession(token: string, expiresIn: string) {
  await inTenant(a.tenantId, (manager) => manager.query(
    `INSERT INTO refresh_tokens (tenant_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + $4::interval)`,
    [a.tenantId, a.ownerId, sha256(token), expiresIn],
  ));
}

async function sessions(tokens: string[]): Promise<number> {
  const [row] = await inTenant(a.tenantId, (manager) => manager.query(
    `SELECT count(*)::int AS n FROM refresh_tokens WHERE tenant_id = $1 AND token_hash = ANY($2)`, [a.tenantId, tokens.map(sha256)],
  ));
  return row.n;
}

async function events(action: string, reason: string | null): Promise<number> {
  const [row] = await inTenant(a.tenantId, (manager) => manager.query(
    `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'auth' AND action = $2 AND source_ref IS NOT DISTINCT FROM $3`,
    [a.tenantId, action, reason],
  ));
  return row.n;
}

const accessToken = () => svc.auth.signToken({ id: a.ownerId, email: a.ownerEmail, tenant_id: a.tenantId }).access_token;

async function testRoutesWithoutAnAccount() {
  const infos = await together('tenant-info', 200, () => call('GET', '/public/tenant-info'));
  assert.equal(infos[0].body.slug, a.slug);
  await together('logo', 200, () => call('GET', '/public/branding/logo'));
  await together('manifest', 200, () => call('GET', '/public/manifest.webmanifest'));

  await together('login', 201, () => call('POST', '/auth/login', { email: a.ownerEmail, password: PASSWORD }));
  assert.equal(await events('login', null), AT_ONCE);
  await together('refused login', 401, () => call('POST', '/auth/login', { email: a.ownerEmail, password: 'Wrong-pass-0' }));
  assert.equal(await events('login_failed', 'bad_password'), AT_ONCE, 'a refused sign-in is recorded');

  const running = Array.from({ length: AT_ONCE }, () => randomBytes(16).toString('hex'));
  for (const token of running) await addSession(token, '1 hour');
  await together('refresh', 201, (index) => call('POST', '/auth/refresh', { refresh_token: running[index] }));
  await together('logout', 201, (index) => call('POST', '/auth/logout', { refresh_token: running[index] }));
  assert.equal(await sessions(running), 0, 'the sessions are closed');
  await together('logout without a session', 201, () => call('POST', '/auth/logout', { refresh_token: 'x' }));

  const ended = Array.from({ length: AT_ONCE }, () => randomBytes(16).toString('hex'));
  for (const token of ended) await addSession(token, '-1 minute');
  await together('refused refresh', 401, (index) => call('POST', '/auth/refresh', { refresh_token: ended[index] }));
  assert.equal(await sessions(ended), 0, 'a refused session is closed');
  assert.equal(await events('refresh_denied', 'expired'), AT_ONCE, 'a refused renewal is recorded');

  await together('password reset request', 201, () => call('POST', '/auth/password-reset/request', { email: a.ownerEmail }));
  assert.equal(await events('password_reset_requested', null), AT_ONCE);
  await together('password reset with a wrong link', 400, () => call('POST', '/auth/password-reset/complete', { token: 'x', password: PASSWORD }));
}

async function testMicrosoftRoutes() {
  await dataSource.query(`UPDATE tenants SET sso_provider = 'entra', entra_tenant_id = $2, sso_enabled = true WHERE id = $1`, [a.tenantId, DIRECTORY]);
  try {
    const starts = await together('Microsoft sign-in', 302, () => call('GET', '/auth/entra/login'));
    assert.equal(starts[0].location, 'https://login.example.test/authorize');
    const returns = await together('Microsoft return refused', 302, () => call('GET', '/auth/entra/callback?state=s&code=c'));
    assert.match(String(returns[0].location), /ssoError=ENTRA_TENANT_MISMATCH/);
    assert.equal(await events('sso_login_failed', 'tenant_mismatch'), AT_ONCE);
    await together('Microsoft session', 201, () => call('POST', '/auth/entra/session', { handoff: 'h' }));
    await together('Microsoft link refused', 400, () => call('POST', '/auth/entra/link', { token: 'x' }));
  } finally {
    await dataSource.query(`UPDATE tenants SET sso_provider = 'none', entra_tenant_id = NULL, sso_enabled = false WHERE id = $1`, [a.tenantId]);
  }
}

async function testMicrosoftConnection() {
  // The sign-in page of Microsoft is asked once the workspace is read, with no connection held.
  const held: number[] = [];
  const build = entraStub.buildAuthorizationUrl;
  entraStub.buildAuthorizationUrl = async () => {
    await pause(100);
    held.push((dataSource.driver as any).master.totalCount - (dataSource.driver as any).master.idleCount);
    return build();
  };
  try {
    const starts = await together('Microsoft connection', 201, () => call('POST', '/auth/entra/setup/start', {}, accessToken()));
    assert.equal(starts[0].body.url, 'https://login.example.test/authorize');
    assert.equal(held.length, AT_ONCE);
    assert.equal(held[AT_ONCE - 1], 0, 'no connection held during the call to Microsoft');
  } finally {
    entraStub.buildAuthorizationUrl = build;
  }
}

async function testOpenIdConnectRoutes() {
  await dataSource.query(`UPDATE tenants SET sso_provider = 'oidc', sso_enabled = true WHERE id = $1`, [a.tenantId]);
  try {
    await together('OpenID Connect session', 201, () => {
      let cookie = '';
      const handoff = giveHandoff({ headers: {} }, { cookie: (name: string, value: string) => { cookie = `${name}=${value}`; } } as any,
        { tenantId: a.tenantId, userId: a.ownerId, redirectTo: '/' });
      return call('POST', '/auth/oidc/session', { handoff }, undefined, cookie);
    });
    assert.equal(await events('sso_login', null), AT_ONCE * 2, 'with those of Microsoft');
    const { token } = signOidcLinkConfirmation(
      { tenantId: a.tenantId, userId: a.ownerId, email: a.ownerEmail, issuer: 'https://another.example.test', subject: 's', provider: 'Probe' }, '1h');
    await together('OpenID Connect link refused', 400, () => call('POST', '/auth/oidc/link', { token }));
  } finally {
    await dataSource.query(`UPDATE tenants SET sso_provider = 'none', sso_enabled = false WHERE id = $1`, [a.tenantId]);
  }
}

async function testSignedInRoutes() {
  const token = accessToken();
  // Nothing read before: the first requests also check the data access, on the connection they hold.
  await together('me', 200, () => call('GET', '/auth/me', undefined, token));
  await together('refused password change', 400, () => call('POST', '/auth/change-password', { current_password: 'Wrong-pass-0', new_password: 'Another-pass-2026' }, token));
  assert.equal(await events('password_change_failed', 'bad_password'), AT_ONCE);
}

const ORDER = { plan_key: 'max', subscription_type: 'annual', terms_version: GTC_VERSION };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function termsAccepted(): Promise<number> {
  const [row] = await inTenant(a.tenantId, (manager) => manager.query(
    `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND source_ref = 'terms_acceptance'`, [a.tenantId]));
  return row.n;
}

/** The workspace's subscription row: on `id`, active, or without any. */
async function setSubscription(id: string | null): Promise<void> {
  await inTenant(a.tenantId, (manager) => manager.query(
    `UPDATE subscriptions SET stripe_subscription_id = $2, stripe_customer_id = $3, status = $4 WHERE tenant_id = $1`,
    [a.tenantId, id, id ? 'cus_one_connection' : null, id ? 'active' : 'trialing'],
  ));
}

async function customerId(): Promise<string | null> {
  const [row] = await dataSource.query(`SELECT stripe_customer_id FROM tenants WHERE id = $1`, [a.tenantId]);
  return row.stripe_customer_id;
}

async function testBillingRoutes() {
  const token = accessToken();
  await together('billing profile', 200, () => call('GET', '/billing/profile', undefined, token));

  // The Stripe customer is created, then the request fails: its id stays, the rest is rolled back.
  await dataSource.query(
    `UPDATE tenants SET stripe_customer_id = NULL, billing_invoice_info = $2 WHERE id = $1`,
    [a.tenantId, JSON.stringify({ company: 'Probe', email: 'billing@example.test', address: { line1: '1 High Street', postal_code: 'SW1A 1AA', city: 'London', country: 'GB' } })],
  );
  failSubscriptions = true;
  await together('refused invoice request', 500, () => call('POST', '/billing/request-invoice', ORDER, token));
  failSubscriptions = false;
  assert.equal(await customerId(), 'cus_one_connection', 'the id of the customer created is kept');
  assert.equal(await termsAccepted(), 0, 'the rest of the failed request is rolled back');

  await dataSource.query(`UPDATE tenants SET stripe_customer_id = NULL WHERE id = $1`, [a.tenantId]);
  customersCreated = 0;
  await together('billing portal', 201, () => call('POST', '/billing/portal', {}, token));
  assert.equal(await customerId(), 'cus_one_connection');
  assert.ok(customersCreated > 0);

  await dataSource.query(`UPDATE tenants SET stripe_customer_id = NULL WHERE id = $1`, [a.tenantId]);
  await together('checkout', 201, () => call('POST', '/billing/checkout', { plan_key: 'max', interval: 'annual', terms_version: GTC_VERSION }, token));
  assert.equal(await customerId(), 'cus_one_connection');
  assert.equal(await termsAccepted(), AT_ONCE, 'each accepted checkout is recorded');
}

/** A running subscription, then a plan change and the cancellation of a planned one. */
async function testPlanChanges() {
  const token = accessToken();
  await setSubscription('sub_one_running');
  plan = { interval: 'month', scheduled: false };
  await together('plan change', 201, () => call('POST', '/billing/change-plan', ORDER, token));
  plan = { interval: 'year', scheduled: true };
  await together('planned change cancelled', 201, () => call('POST', '/billing/scheduled-change/cancel', {}, token));
  plan = { interval: 'year', scheduled: false };
}

/**
 * Stripe tells the subscription while the request that creates it still runs, then the person
 * leaves: the request is rolled back, the event has found the workspace, and a second request
 * changes that subscription instead of creating another one. The pool has room here: on a full one
 * the event would wait for a connection until the request ends, and prove nothing.
 */
async function testEventDuringAnAbandonedOrder() {
  const token = accessToken();
  (dataSource.driver as any).master.options.max = 6;
  await setSubscription(null);
  await dataSource.query(`UPDATE tenants SET stripe_customer_id = NULL WHERE id = $1`, [a.tenantId]);
  subscriptionsCreated = [];
  const webhooks = new StripeWebhookService(new StripeConfigService(), { getClient: () => stripeClient } as any, dataSource, svc.audit);
  const leave = new AbortController();
  let event: Promise<void> | null = null;
  duringTheOrder = async () => {
    event = webhooks.processEvent({
      id: 'evt_one', type: 'customer.subscription.created', data: { object: stripeSubscription(subscriptionsCreated[0]) },
    });
    event.catch(() => undefined);
    await pause(300); // the event looks for the workspace, then waits for the row the request holds
    leave.abort();
    await pause(300);
  };
  const { port } = app.getHttpServer().address() as AddressInfo;
  await assert.rejects(fetch(`http://127.0.0.1:${port}/billing/request-invoice`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(ORDER),
    signal: leave.signal,
  }), { name: 'AbortError' });
  assert.ok(event, 'the event came during the request');
  await event;
  await pause(500);
  const [row] = await inTenant(a.tenantId, (manager) => manager.query(`SELECT stripe_subscription_id FROM subscriptions WHERE tenant_id = $1`, [a.tenantId]));
  assert.equal(row.stripe_subscription_id, 'sub_one_1', 'the event is recorded on the workspace');
  assert.equal(await customerId(), 'cus_one_connection');

  const second = await call('POST', '/billing/request-invoice', ORDER, token);
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.deepEqual(subscriptionsCreated, ['sub_one_1'], 'one subscription only');
}

/** The limits per client address of the routes that had none. */
async function testRateLimits() {
  const limitOf = (handler: object) => Reflect.getMetadata('THROTTLER:LIMITdefault', handler);
  const guardsOf = (handler: object) => (Reflect.getMetadata('__guards__', handler) ?? []).map((guard: { name: string }) => guard.name);
  for (const [handler, budget, atLeast] of [
    [AuthController.prototype.logout, RATE_LIMITS.authLogout, 600],
    [PublicController.prototype.tenantInfo, RATE_LIMITS.publicTenantInfo, 1000],
    [PublicController.prototype.activateTrial, RATE_LIMITS.publicActivateTrial, 5],
    [EntraController.prototype.startLogin, RATE_LIMITS.ssoSignIn, 60],
    [OidcController.prototype.startLogin, RATE_LIMITS.ssoSignIn, 60],
  ] as const) {
    assert.deepEqual(guardsOf(handler), ['RateLimitGuard'], handler.name);
    assert.equal(limitOf(handler), budget.limit, handler.name);
    assert.ok(budget.limit >= atLeast, `${handler.name}: a wide budget`);
  }
}

async function main() {
  process.env.RATE_LIMIT_ENABLED = 'false';
  process.env.APP_BASE_URL = 'https://kanap.example.test';
  process.env.JWT_SECRET ||= 'one-connection-spec-signing-key-0123456789';
  process.env.STRIPE_PRICE_MAX_ANNUAL ||= 'price_probe_annual';
  process.env.STRIPE_PRICE_MAX_MONTHLY ||= 'price_probe_monthly';
  (Features as any).EMAIL_ENABLED = true;
  (Features as any).ENTRA_SSO = true;
  (Features as any).STRIPE_BILLING = true;
  // The smallest pool that works (db-pool-budget.ts), and a short wait for a connection.
  dataSource.setOptions({ extra: { max: 2, connectionTimeoutMillis: 3_000 } } as any);

  const setup = async () => {
    svc = buildServices();
    plan = { interval: 'year', scheduled: false };
    a = await createActivatedTenant(svc, { tag: 'onec', orgName: 'One connection' });
    const hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    await inTenant(a.tenantId, (manager) => manager.query(`UPDATE users SET password_hash = $3, status = 'enabled' WHERE tenant_id = $1 AND id = $2`, [a.tenantId, a.ownerId, hash]));
    await dataSource.query(`UPDATE tenants SET branding = '{"logo_storage_path":"files/logo.png","logo_version":1}'::jsonb WHERE id = $1`, [a.tenantId]);
    app = await NestFactory.create(moduleOf(svc), { logger: false });
    // The tenant middleware's job.
    app.use((req: any, _res: any, next: () => void) => { req.tenant = { id: a.tenantId, slug: a.slug, name: 'One connection' }; next(); });
    // As in the application: a client that leaves rolls its request back.
    app.use(createRequestFinalizer());
    useRequestPipeline(app, dataSource);
    await app.listen(0, '127.0.0.1');
  };
  const teardown = async () => {
    await app?.close();
    await cleanupTenants([a?.tenantId]);
  };
  await runSpecs('one-connection-per-request-http.integration.spec', [
    setup, testRateLimits, testRoutesWithoutAnAccount, testMicrosoftRoutes, testMicrosoftConnection, testOpenIdConnectRoutes, testSignedInRoutes, testBillingRoutes, testPlanChanges,
    testEventDuringAnAbandonedOrder, teardown,
  ]);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
