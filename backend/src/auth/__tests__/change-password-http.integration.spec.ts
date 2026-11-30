// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
import { RefreshToken } from '../refresh-token.entity';

// A change of one's own password (`POST /auth/change-password`), over HTTP against the database,
// with the production request pipeline and e-mail turned off (an on-premise installation without
// e-mail):
// - the checks, in order: the current password (also for an account without one), the rule, a new
//   password equal to the current one; each refusal is coded and keeps the password;
// - a change closes the person's other sessions and keeps the one of the request; without a session
//   of the person in the request, it closes them all and says so; API keys and MCP connections stay;
// - an account linked to Microsoft that has a password of its own changes it;
// - five refused current passwords, then 429 with Retry-After, the sign-in staying open; a change
//   clears the sign-in block of the account;
// - a refused origin changes nothing;
// - the events and the history entry hold no password, hash or token;
// - `PATCH /users/me` refuses the directory fields of a Microsoft account of a workspace that signs
//   in with Microsoft, and lets them through otherwise;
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

    // The checks, in order, each one coded.
    const wrong = await change(a, token, { current_password: 'Wrong-pass-1', new_password: 'short' }, { cookie: s1.refreshToken });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.code, 'CURRENT_PASSWORD_INVALID', 'the current password is checked first');
    const short = await change(a, token, { current_password: PASSWORD, new_password: 'short' }, { cookie: s1.refreshToken });
    assert.equal(short.status, 400);
    assert.equal(short.body.code, 'PASSWORD_TOO_SHORT');
    const same = await change(a, token, { current_password: PASSWORD, new_password: PASSWORD }, { cookie: s1.refreshToken });
    assert.equal(same.status, 400);
    assert.equal(same.body.code, 'PASSWORD_UNCHANGED');
    secrets.push('Wrong-pass-1');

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
    assert.ok(Number(blocked.retryAfter) > 800 && Number(blocked.retryAfter) <= 900, `Retry-After ${blocked.retryAfter}`);
    assert.equal((await call(app, a, 'login', { body: { email: a.kai.email, password: PASSWORD } })).status, 201, 'the sign-in stays open');

    // The events. They are written apart from the request, and the last refusal writes two
    // events at once, so their order is not compared.
    await settled();
    const sorted = (rows: unknown[][]) => rows.map((row) => JSON.stringify(row)).sort();
    const rows = (await authRows(a.tenantId))
      .filter((row: any) => row.action.startsWith('password_change'))
      .map((row: any) => [row.action, row.user_id, row.source_ref]);
    assert.deepEqual(sorted(rows), sorted([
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
    ]));
    for (const row of await authRows(a.tenantId)) {
      assert.deepEqual(Object.keys(row.after_json).sort(), ['ip', 'user_agent']);
      assert.equal(row.after_json.ip, CLIENT_ADDRESS);
    }
    const stored = JSON.stringify(await inTenant(a.tenantId, (m) => m.query(`SELECT * FROM audit_log WHERE tenant_id = $1`, [a.tenantId])));
    for (const value of secrets) assert.ok(!stored.includes(value), `the audit log holds ${value.slice(0, 6)}...`);

    // `PATCH /users/me`: the directory fields of a Microsoft account of a workspace that signs in
    // with Microsoft are refused; its language, a field sent unchanged, a local account and a
    // Microsoft account of a workspace without Microsoft sign-in pass.
    const self = (seed: Seed, person: Person, body: Record<string, unknown>) => inTenant(seed.tenantId, (m) =>
      users.updateUser(person.id, body as any, { actorUserId: person.id, canManageUsers: false }, { manager: m }));
    for (const field of ['first_name', 'last_name', 'job_title', 'business_phone', 'mobile_phone']) {
      await assert.rejects(self(a, a.lin, { [field]: 'Typed' }), (error: any) => error?.response?.code === 'PROFILE_FIELD_FROM_ENTRA', field);
    }
    assert.equal((await self(a, a.lin, { locale: 'fr' })).locale, 'fr');
    assert.equal((await self(a, a.lin, { first_name: 'lin', job_title: ' Analyst ' })).first_name, 'lin', 'a field sent unchanged passes');
    assert.equal((await self(a, a.ada, { first_name: 'Ada' })).first_name, 'Ada');
    assert.equal((await self(b, b.max, { job_title: 'Lead' })).job_title, 'Lead');

    assert.deepEqual(unhandled, [], 'no unhandled rejection');
  } finally {
    await app.close();
    await cleanup([a, b]);
    await dataSource.destroy();
  }
  console.log('change-password-http.integration.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
