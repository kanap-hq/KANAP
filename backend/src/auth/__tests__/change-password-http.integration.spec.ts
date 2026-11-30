// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import * as argon2 from 'argon2';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { SecurityEventsService } from '../../audit/security-events.service';
import { BillingService } from '../../billing/billing.service';
import { waitForBackgroundWork } from '../../common/background-work';
import { applyTrustProxy, resolveTrustProxy } from '../../common/client-address';
import { ListContextsService } from '../../common/list-context/list-contexts.service';
import { useRequestPipeline } from '../../common/request-pipeline';
import { Company } from '../../companies/company.entity';
import { Features } from '../../config/features';
import { FxIngestionService } from '../../currency/fx-ingestion.service';
import { Department } from '../../departments/department.entity';
import { EmailService } from '../../email/email.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { TenantsService } from '../../tenants/tenants.service';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { AuthController } from '../auth.controller';
import { loginAttemptLimitProvider } from '../login-attempt-limit';
import { AuthService } from '../auth.service';
import { PasswordResetToken } from '../password-reset-token.entity';
import { createPasswordResetToken as buildPasswordResetToken, getInviteLinkTtl } from '../password-reset.util';
import { RefreshToken } from '../refresh-token.entity';

// A change of one's own password (`POST /auth/change-password`), over HTTP against the database,
// with the production request pipeline and e-mail turned off (an on-premise installation without
// e-mail):
// - the checks, in order: the rule, a new password equal to the current one, then the current
//   password (also for an account without one); the first two answer the same for a wrong and a
//   right current password; each refusal is coded and keeps the password;
// - a change cancels the reset and invitation links sent before it, Microsoft link confirmations
//   aside;
// - a session renewed while a change, a reset or a disabling closes it is not brought back, and a
//   sign-in whose password is checked before one of them commits writes no session;
// - a change whose commit fails writes no success event and keeps the sign-in block;
// - a change closes the person's other sessions and keeps the one of the request; without a session
//   of the person in the request, it closes them all and says so; API keys and MCP connections stay;
// - an account linked to Microsoft that has a password of its own changes it;
// - five refused current passwords, then 429 with Retry-After, the sign-in staying open; a change
//   clears the sign-in block of the account;
// - a refused origin changes nothing;
// - the events and the history entry hold no password, hash or token;
// - `PATCH /users/me` and `PATCH /users/:id` refuse the directory fields of a Microsoft account of a
//   workspace that signs in with Microsoft, and let them through otherwise; spaces at both ends
//   and an empty text are not a change, and are stored trimmed and as null;
// - `GET /auth/me` says whether the person has a password, without the hash.

const PASSWORD = 'Probe-pass-2026';
const USER_AGENT = 'Probe-agent/1.0';
const CLIENT_ADDRESS = '198.51.100.9';
const FOREIGN_ORIGIN = 'https://elsewhere.example.org';

type Person = { id: string; email: string };
type Seed = { tenantId: string; slug: string; ada: Person; kai: Person; lin: Person; noa: Person; max: Person };

function createUsersService() {
  return new UsersService(
    dataSource.getRepository(User),
    dataSource.getRepository(Company),
    dataSource.getRepository(Department),
    {} as any,
    { getSubscriptionSummary: async () => ({ seat_limit: null, seats_used: 0 }) } as any,
    {} as any,
    new AuditService(dataSource.getRepository(AuditLog)),
  );
}

let tenantAuth = { sso_provider: 'entra', sso_enabled: true };

@Module({
  imports: [ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 100 }] })],
  controllers: [AuthController],
  providers: [
    ListContextsService,
    { provide: DataSource, useValue: dataSource },
    loginAttemptLimitProvider,
    { provide: UsersService, useFactory: createUsersService },
    {
      provide: AuthService,
      useFactory: (users: UsersService) => new AuthService(users, dataSource.getRepository(RefreshToken), dataSource.getRepository(PasswordResetToken)),
      inject: [UsersService],
    },
    { provide: SecurityEventsService, useFactory: () => new SecurityEventsService(dataSource) },
    { provide: PermissionsService, useValue: { listForRoles: async () => new Map() } },
    { provide: BillingService, useValue: { getSubscriptionSummary: async () => ({ status: 'active' }) } },
    { provide: EmailService, useValue: {} },
    { provide: FxIngestionService, useValue: { maybeRefreshOnLogin: async () => undefined } },
    { provide: TenantsService, useValue: { findById: async () => tenantAuth } },
  ],
})
class ChangePasswordProbeModule {}

async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(ChangePasswordProbeModule, { logger: false });
  applyTrustProxy(app.getHttpAdapter().getInstance(), resolveTrustProxy('1', false));
  app.use((req: any, _res: any, next: () => void) => {
    const tenantId = req.headers['x-probe-tenant'];
    if (tenantId) req.tenant = { id: tenantId, slug: req.headers['x-probe-slug'], name: 'Change password probe' };
    next();
  });
  useRequestPipeline(app, dataSource);
  await app.listen(0, '127.0.0.1');
  return app;
}

type Call = { token?: string; cookie?: string | null; origin?: string; body?: Record<string, unknown>; method?: string };

/** A request that gets no answer within 5 s fails the spec. */
async function call(app: INestApplication, seed: Seed, path: string, opts: Call = {}) {
  const { port } = app.getHttpServer().address() as AddressInfo;
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': USER_AGENT,
    'x-forwarded-for': CLIENT_ADDRESS,
    'x-probe-tenant': seed.tenantId,
    'x-probe-slug': seed.slug,
  };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.cookie = `refresh_token=${encodeURIComponent(opts.cookie)}`;
  if (opts.origin) headers.origin = opts.origin;
  const res = await fetch(`http://127.0.0.1:${port}/auth/${path}`, {
    method: opts.method ?? 'POST',
    headers,
    body: opts.method === 'GET' ? undefined : JSON.stringify(opts.body ?? {}),
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  const cookie = res.headers.getSetCookie().find((line) => line.startsWith('refresh_token='));
  return {
    status: res.status,
    body: text ? JSON.parse(text) : null,
    retryAfter: res.headers.get('retry-after'),
    refreshToken: cookie ? decodeURIComponent(cookie.split(';')[0].split('=')[1]) : null,
  };
}

async function settled() {
  assert.equal(await waitForBackgroundWork(Date.now() + 5000), 0, 'event writes finished');
}

async function inTenant<T>(tenantId: string, fn: (manager: import('typeorm').EntityManager) => Promise<T>): Promise<T> {
  return dataSource.transaction(async (manager) => {
    await manager.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    return fn(manager);
  });
}

const authRows = (tenantId: string) => inTenant(tenantId, (m) => m.query(
  `SELECT action, user_id, source_ref, after_json FROM audit_log WHERE table_name = 'auth' ORDER BY created_at, id`,
));
const sessionsOf = (tenantId: string, userId: string) => inTenant(tenantId, async (m) => Number(
  (await m.query(`SELECT count(*)::int AS n FROM refresh_tokens WHERE tenant_id = $1 AND user_id = $2`, [tenantId, userId]))[0].n,
));

async function seedTenant(tag: string, sso: boolean): Promise<Seed> {
  const tenantId = randomUUID();
  const slug = `change-password-${tag}-${tenantId.slice(0, 8)}`;
  const hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await dataSource.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, sso_provider, sso_enabled, created_at, updated_at)
     VALUES ($1, $2, 'Change password probe', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, $3, $4, now(), now())`,
    [tenantId, slug, sso ? 'entra' : 'none', sso],
  );
  return inTenant(tenantId, async (manager) => {
    const [{ id: roleId }] = await manager.query(
      `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, 'Probe member', null, false, false) RETURNING id`,
      [tenantId],
    );
    const person = async (name: string, withPassword: boolean, provider: string | null) => {
      const email = `${name}-${tenantId.slice(0, 8)}@example.com`;
      const [{ id }] = await manager.query(
        `INSERT INTO users (tenant_id, first_name, last_name, job_title, email, password_hash, role_id, mfa_enabled, status, external_auth_provider)
         VALUES ($1, $2, 'Probe', 'Analyst', $3, $4, $5, false, 'enabled', $6) RETURNING id`,
        [tenantId, name, email, withPassword ? hash : null, roleId, provider],
      );
      return { id, email };
    };
    return {
      tenantId,
      slug,
      ada: await person('ada', true, null),
      kai: await person('kai', true, null),
      lin: await person('lin', true, 'entra'),
      noa: await person('noa', false, null),
      max: await person('max', true, 'entra'),
    };
  });
}

async function cleanup(seeds: Seed[]) {
  for (const seed of seeds) {
    await inTenant(seed.tenantId, async (manager) => {
      for (const table of ['audit_log', 'ai_api_keys', 'refresh_tokens', 'password_reset_tokens', 'user_roles', 'users', 'roles']) {
        await manager.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [seed.tenantId]);
      }
    }).catch(() => undefined);
    await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [seed.tenantId]).catch(() => undefined);
  }
}

/** One more local account with a password, in the tenant's role. */
async function addPerson(seed: Seed, name: string): Promise<Person> {
  const hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  return inTenant(seed.tenantId, async (manager) => {
    const [{ id: roleId }] = await manager.query(`SELECT id FROM roles WHERE tenant_id = $1 LIMIT 1`, [seed.tenantId]);
    const email = `${name}-${seed.tenantId.slice(0, 8)}@example.com`;
    const [{ id }] = await manager.query(
      `INSERT INTO users (tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status)
       VALUES ($1, $2, 'Probe', $3, $4, $5, false, 'enabled') RETURNING id`,
      [seed.tenantId, name, email, hash, roleId],
    );
    return { id, email };
  });
}

/**
 * `manager`, whose repositories run `during` right after each read by `findOne` resolves (the
 * first one only): a write committed on another connection between the read of a session and
 * what is done with it.
 */
function pausedAfterRead(manager: import('typeorm').EntityManager, during: () => Promise<unknown>) {
  let pending: (() => Promise<unknown>) | null = during;
  const bound = (target: any, key: PropertyKey) => {
    const value = target[key];
    return typeof value === 'function' ? value.bind(target) : value;
  };
  return new Proxy(manager, {
    get(target, key) {
      if (key !== 'getRepository') return bound(target, key);
      return (entity: any) => new Proxy(target.getRepository(entity), {
        get(repo, repoKey) {
          if (repoKey !== 'findOne') return bound(repo, repoKey);
          return async (...args: any[]) => {
            const found = await (repo as any).findOne(...args);
            const run = pending;
            pending = null;
            if (run) await run();
            return found;
          };
        },
      });
    },
  });
}

async function main() {
  const unhandled: unknown[] = [];
  process.on('unhandledRejection', (reason) => unhandled.push(reason));
  process.env.RATE_LIMIT_ENABLED = 'true';
  process.env.APP_BASE_URL = 'https://kanap.example.test';
  process.env.CORS_ORIGINS = 'https://kanap.example.test';
  process.env.JWT_SECRET ||= 'change-password-spec-signing-key-0123456789';
  // On site without e-mail: changing one's password is the only self-service way.
  (Features as any).EMAIL_ENABLED = false;

  await dataSource.initialize();
  const a = await seedTenant('a', true);
  const b = await seedTenant('b', false);
  const c = await seedTenant('c', false);
  // Each section below runs even when one before it failed; the failures are reported together.
  const failures: string[] = [];
  const section = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    }
  };
  const app = await createApp();
  const auth = app.get(AuthService);
  const users = app.get(UsersService);
  const secrets: string[] = [PASSWORD, '$argon2'];
  const change = (seed: Seed, token: string, body: Record<string, unknown>, opts: Omit<Call, 'token' | 'body'> = {}) =>
    call(app, seed, 'change-password', { ...opts, token, body });
  try {
    // Two sessions of Ada, one API key and one MCP connection.
    const s1 = await call(app, a, 'login', { body: { email: a.ada.email, password: PASSWORD } });
    const s2 = await call(app, a, 'login', { body: { email: a.ada.email, password: PASSWORD } });
    assert.equal(s1.status, 201);
    assert.equal(s2.status, 201);
    secrets.push(s1.body.access_token, s1.refreshToken!, s2.refreshToken!);
    await inTenant(a.tenantId, (m) => m.query(
      `INSERT INTO ai_api_keys (tenant_id, user_id, key_hash, key_prefix, label, created_by_user_id, credential_kind)
       VALUES ($1, $2, 'probe-key-hash', $3, 'Probe key', $2, 'api_key'), ($1, $2, 'probe-oauth-hash', $4, 'Probe client', $2, 'oauth')`,
      [a.tenantId, a.ada.id, `pk${a.tenantId.slice(0, 8)}`, `po${a.tenantId.slice(0, 8)}`],
    ));
    const token = s1.body.access_token as string;

    // `GET /auth/me` says that Ada has a password, and never shows the hash.
    const me = await call(app, a, 'me', { method: 'GET', token });
    assert.equal(me.status, 200, JSON.stringify(me.body));
    assert.equal(me.body.profile.has_password, true);
    assert.ok(!JSON.stringify(me.body).includes('$argon2'), 'no hash in /auth/me');
    assert.equal(await inTenant(a.tenantId, (m) => users.hasPassword(a.noa.id, { manager: m })), false, 'an account without a password');

    // A refused origin: 403 before anything is read or written.
    const foreign = await change(a, token, { current_password: PASSWORD, new_password: 'Probe-next-1' }, { cookie: s1.refreshToken, origin: FOREIGN_ORIGIN });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.body.code, 'ORIGIN_NOT_ALLOWED');
    assert.equal(await sessionsOf(a.tenantId, a.ada.id), 2, 'no session closed');

    // The checks, in order, each one coded. The rule and a new password equal to the current one
    // come first: a wrong and a right current password get the same answer there, and neither is
    // an attempt or an event.
    secrets.push('Wrong-pass-1');
    await section('rule and comparison before the current password', async () => {
      const answer = (res: { status: number; body: unknown }) => ({ status: res.status, body: res.body });
      const shortWrong = await change(a, token, { current_password: 'Wrong-pass-1', new_password: 'short' }, { cookie: s1.refreshToken });
      const shortRight = await change(a, token, { current_password: PASSWORD, new_password: 'short' }, { cookie: s1.refreshToken });
      assert.equal(shortRight.status, 400);
      assert.equal(shortRight.body.code, 'PASSWORD_TOO_SHORT');
      assert.deepEqual(answer(shortWrong), answer(shortRight), 'a short password: the same answer');
      const sameWrong = await change(a, token, { current_password: 'Wrong-pass-1', new_password: 'Wrong-pass-1' }, { cookie: s1.refreshToken });
      const sameRight = await change(a, token, { current_password: PASSWORD, new_password: PASSWORD }, { cookie: s1.refreshToken });
      assert.equal(sameRight.status, 400);
      assert.equal(sameRight.body.code, 'PASSWORD_UNCHANGED');
      assert.deepEqual(answer(sameWrong), answer(sameRight), 'the same password twice: the same answer');
    });
    const wrong = await change(a, token, { current_password: 'Wrong-pass-1', new_password: 'Probe-next-1' }, { cookie: s1.refreshToken });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, 'CURRENT_PASSWORD_INVALID');

    // Five refused sign-ins block Ada's sign-in from this address.
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await call(app, a, 'login', { body: { email: a.ada.email, password: `Wrong-sign-in-${i}` } })).status, 401);
    }
    assert.equal((await call(app, a, 'login', { body: { email: a.ada.email, password: PASSWORD } })).status, 429, 'the sign-in is blocked');

    // The change: Ada's session of the request stays, the other closes; keys and connections stay.
    const NEXT = 'Probe-next-2026';
    secrets.push(NEXT);
    const changed = await change(a, token, { current_password: PASSWORD, new_password: NEXT }, { cookie: s1.refreshToken });
    assert.equal(changed.status, 201, JSON.stringify(changed.body));
    assert.deepEqual(changed.body, { ok: true, session_kept: true });
    assert.equal(await sessionsOf(a.tenantId, a.ada.id), 1);
    assert.equal((await call(app, a, 'refresh', { cookie: s1.refreshToken })).status, 201, 'the session of the request stays');
    assert.equal((await call(app, a, 'refresh', { cookie: s2.refreshToken })).status, 401, 'the other session is closed');
    const keys = await inTenant(a.tenantId, (m) => m.query(
      `SELECT credential_kind, revoked_at FROM ai_api_keys WHERE tenant_id = $1 AND user_id = $2 ORDER BY credential_kind`, [a.tenantId, a.ada.id],
    ));
    assert.deepEqual(keys, [{ credential_kind: 'api_key', revoked_at: null }, { credential_kind: 'oauth', revoked_at: null }]);
    // The change cleared the sign-in block: the new password signs in at once, the old one no more.
    const signedIn = await call(app, a, 'login', { body: { email: a.ada.email, password: NEXT } });
    assert.equal(signedIn.status, 201, 'the sign-in block went with the old password');
    secrets.push(signedIn.refreshToken!);
    assert.equal((await call(app, a, 'login', { body: { email: a.ada.email, password: PASSWORD } })).status, 401);

    // The history entry: written by Ada, the change said by a flag, no hash.
    const history = await inTenant(a.tenantId, (m) => m.query(
      `SELECT user_id, before_json, after_json FROM audit_log WHERE table_name = 'users' AND record_id = $1`, [a.ada.id],
    ));
    assert.equal(history.length, 1);
    assert.equal(history[0].user_id, a.ada.id);
    assert.equal(history[0].after_json.password_changed, true);

    // Without a session of Ada in the request (no cookie, or the cookie of someone else): every
    // session of Ada closes, and the answer says so.
    const kaiSession = await call(app, a, 'login', { body: { email: a.kai.email, password: PASSWORD } });
    secrets.push(kaiSession.refreshToken!);
    const NEXT2 = 'Probe-again-2026';
    secrets.push(NEXT2);
    const noCookie = await change(a, signedIn.body.access_token, { current_password: NEXT, new_password: NEXT2 }, { cookie: kaiSession.refreshToken });
    assert.equal(noCookie.status, 201, JSON.stringify(noCookie.body));
    assert.deepEqual(noCookie.body, { ok: true, session_kept: false });
    assert.equal(await sessionsOf(a.tenantId, a.ada.id), 0, 'every session of Ada is closed');
    assert.equal(await sessionsOf(a.tenantId, a.kai.id), 1, 'the session of Kai stays');

    // An account linked to Microsoft that has a password of its own changes it.
    const lin = await call(app, a, 'login', { body: { email: a.lin.email, password: PASSWORD } });
    assert.equal(lin.status, 201);
    const linChanged = await change(a, lin.body.access_token, { current_password: PASSWORD, new_password: 'Probe-linked-2026' }, { cookie: lin.refreshToken });
    assert.deepEqual(linChanged.body, { ok: true, session_kept: true });
    secrets.push('Probe-linked-2026', lin.refreshToken!);

    // An account without a password: the same refusal as a wrong one.
    const noaToken = auth.signToken({ id: a.noa.id, email: a.noa.email, tenant_id: a.tenantId }).access_token;
    const noa = await change(a, noaToken, { current_password: PASSWORD, new_password: 'Probe-noa-2026' });
    assert.equal(noa.status, 400);
    assert.equal(noa.body.code, 'CURRENT_PASSWORD_INVALID');

    // Five refused current passwords, then 429 with Retry-After even with the right one; the
    // sign-in of Kai stays open.
    for (let i = 1; i <= 5; i += 1) {
      const refused = await change(a, kaiSession.body.access_token, { current_password: `Wrong-current-${i}`, new_password: 'Probe-kai-2026' });
      assert.equal(refused.status, 400, `refusal ${i}`);
      secrets.push(`Wrong-current-${i}`);
    }
    const blocked = await change(a, kaiSession.body.access_token, { current_password: PASSWORD, new_password: 'Probe-kai-2026' });
    assert.equal(blocked.status, 429);
    // The body the screen reads (SecurityTab.test.tsx, apiErrorMessage.test.ts): no code of its own.
    assert.deepEqual(blocked.body, { statusCode: 429, message: 'ThrottlerException: Too Many Requests' });
    assert.ok(Number(blocked.retryAfter) > 800 && Number(blocked.retryAfter) <= 900, `Retry-After ${blocked.retryAfter}`);
    assert.equal((await call(app, a, 'login', { body: { email: a.kai.email, password: PASSWORD } })).status, 201, 'the sign-in stays open');

    // The events. They are written apart from the request, and the last refusal writes two
    // events at once, so their order is not compared.
    await settled();
    const sorted = (rows: unknown[][]) => rows.map((row) => JSON.stringify(row)).sort();
    const rows = (await authRows(a.tenantId))
      .filter((row: any) => row.action.startsWith('password_change'))
      .map((row: any) => [row.action, row.user_id, row.source_ref]);
    await section('events', async () => assert.deepEqual(sorted(rows), sorted([
      ['password_change_failed', a.ada.id, 'bad_password'],
      ['password_changed', a.ada.id, null],
      ['password_changed', a.ada.id, null],
      ['password_changed', a.lin.id, null],
      ['password_change_failed', a.noa.id, 'no_password'],
      ['password_change_failed', a.kai.id, 'bad_password'],
      ['password_change_failed', a.kai.id, 'bad_password'],
      ['password_change_failed', a.kai.id, 'bad_password'],
      ['password_change_failed', a.kai.id, 'bad_password'],
      ['password_change_failed', a.kai.id, 'bad_password'],
      ['password_change_failed', a.kai.id, 'too_many_attempts'],
    ])));
    for (const row of await authRows(a.tenantId)) {
      assert.deepEqual(Object.keys(row.after_json).sort(), ['ip', 'user_agent']);
      assert.equal(row.after_json.ip, CLIENT_ADDRESS);
    }
    const stored = JSON.stringify(await inTenant(a.tenantId, (m) => m.query(`SELECT * FROM audit_log WHERE tenant_id = $1`, [a.tenantId])));
    for (const value of secrets) assert.ok(!stored.includes(value), `the audit log holds ${value.slice(0, 6)}...`);

    // `PATCH /users/me` and `PATCH /users/:id`: the directory fields of a Microsoft account of a
    // workspace that signs in with Microsoft are refused, to the person and to a users
    // administrator; its language, a field sent unchanged, a local account and a Microsoft account
    // of a workspace without Microsoft sign-in pass. Spaces at both ends (Unicode ones and the byte
    // order mark included) and an empty text are not a change, and are stored trimmed and as null.
    const self = (seed: Seed, person: Person, body: Record<string, unknown>) => inTenant(seed.tenantId, (m) =>
      users.updateUser(person.id, body as any, { actorUserId: person.id, canManageUsers: false }, { manager: m }));
    const byAdmin = (seed: Seed, person: Person, body: Record<string, unknown>) => inTenant(seed.tenantId, (m) =>
      users.updateUser(person.id, body as any, { actorUserId: seed.ada.id, canManageUsers: true }, { manager: m }));
    const fromEntra = (error: any) => error?.response?.code === 'PROFILE_FIELD_FROM_ENTRA';
    await section('directory fields', async () => {
      for (const field of ['first_name', 'last_name', 'job_title', 'business_phone', 'mobile_phone']) {
        await assert.rejects(self(a, a.lin, { [field]: 'Typed' }), fromEntra, field);
        await assert.rejects(byAdmin(a, a.lin, { [field]: 'Typed' }), fromEntra, `${field} by an administrator`);
      }
      assert.equal((await self(a, a.lin, { locale: 'fr' })).locale, 'fr');
      assert.equal((await self(a, a.lin, { first_name: 'lin', job_title: ' Analyst ' })).first_name, 'lin', 'a field sent unchanged passes');
    });
    await section('directory texts stored trimmed', async () => {
      const forms: Array<[string, string, string | null]> = [
        ['first_name', '   max   ', 'max'],
        ['last_name', '　Probe', 'Probe'],
        ['job_title', '﻿Analyst', 'Analyst'],
        ['business_phone', '', null],
      ];
      for (const [field, sent, kept] of forms) {
        assert.equal((await self(a, a.max, { [field]: sent }) as any)[field], kept, `${field} ${JSON.stringify(sent)}`);
      }
      assert.equal((await byAdmin(a, a.lin, { first_name: ' lin', status: 'enabled' })).first_name, 'lin', 'an administrator sending it unchanged');
      assert.equal((await self(a, a.ada, { first_name: ' Ada ' })).first_name, 'Ada', 'a local account, stored trimmed');
      assert.equal((await self(b, b.max, { job_title: 'Lead' })).job_title, 'Lead');
      assert.equal((await byAdmin(b, b.max, { first_name: 'Maxime' })).first_name, 'Maxime');
      // The writers that are not a request (a password reset, the directory itself) keep theirs.
      assert.equal((await inTenant(a.tenantId, (m) => users.updateUser(a.lin.id, { first_name: 'Lin' } as any, null, { manager: m }))).first_name, 'Lin');
    });

    // ---- Tenant c: links, sessions and commits around a change. ----
    const tokenOf = (person: Person) => auth.signToken({ id: person.id, email: person.email, tenant_id: c.tenantId }).access_token;
    const sessionOf = (person: Person) => inTenant(c.tenantId, (m) =>
      auth.signTokens({ id: person.id, email: person.email, tenant_id: c.tenantId }, m)).then((tokens) => tokens.refresh_token);
    const resetLink = (person: Person) => inTenant(c.tenantId, (m) =>
      auth.createPasswordResetToken({ id: person.id, email: person.email, tenant_id: c.tenantId }, m));
    const complete = (link: string, password: string) => call(app, c, 'password-reset/complete', { body: { token: link, password } });
    const disable = (person: Person) => inTenant(c.tenantId, (m) => users.disableUser(person.id, null, { manager: m }));
    const signIn = (person: Person, password: string) => call(app, c, 'login', { body: { email: person.email, password } });

    await section('links sent before a change', async () => {
      const una = await addPerson(c, 'una');
      const reset = await resetLink(una);
      // An invitation link, as UsersService.inviteUser builds and stores it.
      const invite = buildPasswordResetToken({ id: una.id, email: una.email, tenant_id: c.tenantId }, randomBytes(16).toString('hex'), getInviteLinkTtl());
      const confirmation = `entra-link:${randomBytes(8).toString('hex')}`;
      await inTenant(c.tenantId, (m) => m.query(
        `INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at, used_at)
         VALUES ($1, $2, $3, now() + interval '1 day', null), ($1, $2, $4, now() + interval '1 hour', null)`,
        [c.tenantId, una.id, createHash('sha256').update(invite).digest('hex'), confirmation],
      ));
      secrets.push(reset, invite);
      const changed = await change(c, tokenOf(una), { current_password: PASSWORD, new_password: 'Probe-una-2026' });
      assert.equal(changed.status, 201, JSON.stringify(changed.body));
      assert.equal((await complete(reset, 'Probe-link-2026')).status, 400, 'the reset link is refused');
      assert.equal((await complete(invite, 'Probe-link-2026')).status, 400, 'the invitation link is refused');
      const kept = await inTenant(c.tenantId, (m) => m.query(
        `SELECT used_at FROM password_reset_tokens WHERE tenant_id = $1 AND token_hash = $2`, [c.tenantId, confirmation],
      ));
      assert.equal(kept[0]?.used_at, null, 'the Microsoft link confirmation stays');
      assert.equal((await signIn(una, 'Probe-una-2026')).status, 201, 'the changed password signs in');
    });

    // A renewal reads the session, then a change, a reset or a disabling closes it and commits,
    // then the renewal writes: it is refused, and the session stays closed.
    const renewDuring = (refreshToken: string, during: () => Promise<unknown>) => inTenant(c.tenantId, (m) =>
      auth.refreshAccessToken(refreshToken, c.tenantId, pausedAfterRead(m, during)));
    const refusedRenewal = (error: any) => error?.getStatus?.() === 401;
    await section('renewal during a change', async () => {
      const ray = await addPerson(c, 'ray');
      const kept = await sessionOf(ray);
      const other = await sessionOf(ray);
      await assert.rejects(renewDuring(other, async () => {
        const res = await change(c, tokenOf(ray), { current_password: PASSWORD, new_password: 'Probe-ray-2026' }, { cookie: kept });
        assert.deepEqual(res.body, { ok: true, session_kept: true });
      }), refusedRenewal);
      assert.equal(await sessionsOf(c.tenantId, ray.id), 1, 'only the session of the change stays');
    });
    await section('renewal during a reset', async () => {
      const sol = await addPerson(c, 'sol');
      const session = await sessionOf(sol);
      const link = await resetLink(sol);
      await assert.rejects(renewDuring(session, async () => assert.equal((await complete(link, 'Probe-sol-2026')).status, 201)), refusedRenewal);
      assert.equal(await sessionsOf(c.tenantId, sol.id), 0);
    });
    await section('renewal during a disabling', async () => {
      const tom = await addPerson(c, 'tom');
      const session = await sessionOf(tom);
      await assert.rejects(renewDuring(session, () => disable(tom)), refusedRenewal);
      assert.equal(await sessionsOf(c.tenantId, tom.id), 0);
    });

    // A sign-in checks the password, then a change, a reset or a disabling commits, then the
    // sign-in would write its session: it is refused, and the account has no session.
    const realVerify = (auth as any).verifyPasswordHash;
    const signInDuring = async (person: Person, password: string, during: () => Promise<unknown>) => {
      let pending: (() => Promise<unknown>) | null = during;
      (auth as any).verifyPasswordHash = async (hash: string, typed: string) => {
        const matches = await realVerify(hash, typed);
        const run = pending;
        pending = null;
        if (run) await run();
        return matches;
      };
      try {
        return await signIn(person, password);
      } finally {
        (auth as any).verifyPasswordHash = realVerify;
      }
    };
    await section('sign-in during a change', async () => {
      const uma = await addPerson(c, 'uma');
      const res = await signInDuring(uma, PASSWORD, async () =>
        assert.equal((await change(c, tokenOf(uma), { current_password: PASSWORD, new_password: 'Probe-uma-2026' })).status, 201));
      assert.equal(res.status, 401);
      assert.equal(await sessionsOf(c.tenantId, uma.id), 0);
    });
    await section('sign-in during a reset', async () => {
      const val = await addPerson(c, 'val');
      const link = await resetLink(val);
      const res = await signInDuring(val, PASSWORD, async () => assert.equal((await complete(link, 'Probe-val-2026')).status, 201));
      assert.equal(res.status, 401);
      assert.equal(await sessionsOf(c.tenantId, val.id), 0);
    });
    await section('sign-in during a disabling', async () => {
      const wes = await addPerson(c, 'wes');
      const res = await signInDuring(wes, PASSWORD, () => disable(wes));
      assert.equal(res.status, 401);
      assert.equal(res.body?.code, 'USER_DISABLED');
      assert.equal(await sessionsOf(c.tenantId, wes.id), 0);
    });

    // A change whose commit fails (a deferred check on the account's row refuses it): no success
    // event, the sign-in block and the sessions stay, the password too.
    await section('a change whose commit fails', async () => {
      const xia = await addPerson(c, 'xia');
      await sessionOf(xia);
      for (let i = 0; i < 5; i += 1) assert.equal((await signIn(xia, `Wrong-xia-${i}`)).status, 401);
      assert.equal((await signIn(xia, PASSWORD)).status, 429, 'the sign-in is blocked');
      const hashOf = () => inTenant(c.tenantId, (m) => m.query(`SELECT password_hash FROM users WHERE tenant_id = $1 AND id = $2`, [c.tenantId, xia.id]))
        .then((found) => found[0].password_hash as string);
      const before = await hashOf();
      const name = `probe_fail_commit_${randomBytes(4).toString('hex')}`;
      await dataSource.query(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $fn$
        BEGIN
          IF NEW.id = '${xia.id}'::uuid THEN RAISE unique_violation USING MESSAGE = 'probe: the commit fails'; END IF;
          RETURN NULL;
        END $fn$`);
      try {
        await dataSource.query(`CREATE CONSTRAINT TRIGGER ${name} AFTER UPDATE ON users DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${name}()`);
        const res = await change(c, tokenOf(xia), { current_password: PASSWORD, new_password: 'Probe-xia-2026' });
        assert.ok(res.status >= 400, `the change is refused (${res.status})`);
      } finally {
        await dataSource.query(`DROP TRIGGER IF EXISTS ${name} ON users`);
        await dataSource.query(`DROP FUNCTION IF EXISTS ${name}()`);
      }
      await settled();
      const events = (await authRows(c.tenantId)).filter((row: any) => row.user_id === xia.id && row.action === 'password_changed');
      assert.equal(events.length, 0, 'no success event');
      assert.equal(await sessionsOf(c.tenantId, xia.id), 1, 'the session stays');
      assert.equal((await signIn(xia, PASSWORD)).status, 429, 'the sign-in block stays');
      assert.ok((await hashOf()) === before, 'the password stays');
    });

    // A reset by link while a change of password runs: both take the person, then their links,
    // so one waits for the other and neither fails. The change starts once the reset has marked
    // its link, and finds the password the reset set.
    await section('a reset by link during a change', async () => {
      const yan = await addPerson(c, 'yan');
      const link = await resetLink(yan);
      const realFindById = users.findById.bind(users);
      let changing: Promise<Awaited<ReturnType<typeof change>>> | null = null;
      (users as any).findById = async (...args: Parameters<UsersService['findById']>) => {
        if (!changing) {
          changing = change(c, tokenOf(yan), { current_password: PASSWORD, new_password: 'Probe-yan-2026' });
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        return realFindById(...args);
      };
      let reset: Awaited<ReturnType<typeof complete>>;
      try {
        reset = await complete(link, 'Probe-yan-reset-2026');
      } finally {
        (users as any).findById = realFindById;
      }
      const changed = await changing!;
      assert.equal(reset.status, 201, JSON.stringify(reset.body));
      assert.equal(changed.status, 400, JSON.stringify(changed.body));
      assert.equal(changed.body.code, 'CURRENT_PASSWORD_INVALID', 'the change read the password the reset set');
    });

    // The users import: a row that changes a field the directory writes is refused, naming the
    // field; a row that keeps them applies the rest. A change of status alone passes on the
    // service the record calls.
    await section('import and record of a directory account', async () => {
      const csv = (text: string) => ({ buffer: Buffer.from(text, 'utf8'), originalname: 'users.csv', mimetype: 'text/csv', size: text.length } as any);
      const importRows = (text: string) => inTenant(a.tenantId, (m) => users.importCsv({ file: csv(text), dryRun: false, userId: a.ada.id }, { manager: m })) as Promise<any>;
      const nameOf = () => inTenant(a.tenantId, (m) => m.query(`SELECT first_name, status FROM users WHERE tenant_id = $1 AND id = $2`, [a.tenantId, a.lin.id])).then((r) => r[0]);
      const refused = await importRows(`email,first_name,last_name\n${a.lin.email},Other,Probe\n`);
      assert.equal(refused.ok, false);
      assert.ok(refused.errors.some((error: any) => error.code === 'PROFILE_FIELD_FROM_ENTRA' && JSON.stringify(error).includes('first_name')), JSON.stringify(refused.errors));
      assert.equal((await nameOf()).first_name, 'Lin', 'nothing written');
      const kept = await importRows(`email,first_name,last_name,status\n${a.lin.email}, Lin ,Probe,disabled\n`);
      assert.equal(kept.ok, true, JSON.stringify(kept.errors));
      assert.deepEqual(await nameOf(), { first_name: 'Lin', status: 'disabled' });
      assert.equal((await byAdmin(a, a.max, { status: 'disabled' })).status, 'disabled', 'a status change without the directory fields');
    });

    if (failures.length) console.error(failures.join('\n'));
    assert.deepEqual(failures, [], 'every section passes');

    assert.deepEqual(unhandled, [], 'no unhandled rejection');
  } finally {
    await app.close();
    await cleanup([a, b, c]);
    await dataSource.destroy();
  }
  console.log('change-password-http.integration.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
