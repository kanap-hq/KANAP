// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mock } from 'node:test';
import { BadRequestException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import * as jwt from 'jsonwebtoken';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { AuthController } from '../../auth/auth.controller';
import { AuthService } from '../../auth/auth.service';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PasswordResetToken } from '../../auth/password-reset-token.entity';
import { RefreshToken } from '../../auth/refresh-token.entity';
import { waitForBackgroundWork } from '../../common/background-work';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import { Features } from '../../config/features';
import { EmailService } from '../../email/email.service';
import { InstallationSecuritySettings1856400000000 as Migration } from '../../migrations/1856400000000-installation-security-settings';
import { UsersService } from '../../users/users.service';
import { InstallationAdminGuard } from '../installation-admin.guard';
import { InstallationSettingsController } from '../installation-settings.controller';
import { InstallationSettingsService } from '../installation-settings.service';
import { InstallationSettingsSnapshot, installationSettingsSnapshot } from '../installation-settings.snapshot';
import { SECURITY_INSTALLATION_DOMAIN } from '../security-installation-settings.domain';

// The security settings of the installation against a real database (a throwaway one: the table
// is shared by the whole installation and the tests commit the request's transaction):
// - the migration: down then up, rerun, a table left with values outside the bounds is repaired,
//   the bounds refused by the table;
// - writes through the route: the changed settings only in the audit entry, in seconds and days,
//   nothing for a write that changes nothing; refusals with their bounds; a setting the file
//   gives is refused; the same in the cloud;
// - a second process sees a write at its next refresh, 30 seconds later (simulated clock);
// - a session open and a link sent before a change keep their expiry; the session takes the new
//   inactivity at its next refresh, the links sent after it the new lifetime, the e-mail states it;
//   the invitation and the reset read the duration once;
// - the routes and their guards.
// The e-mails are doubles: nothing leaves.

const SPEC = 'installation-security-settings.integration.spec';
const ENV_NAMES = [
  'DEPLOYMENT_MODE', 'JWT_REFRESH_TOKEN_TTL', 'PASSWORD_RESET_TTL', 'INVITE_LINK_TTL',
  'APP_ENV', 'NODE_ENV', 'APP_BASE_URL', 'PUBLIC_APP_URL', 'APP_URL', 'MARKETING_BASE_URL',
];
const MINUTE = 60;
const HOUR = 3600;
const DAY = 24 * HOUR;

type Seeded = { tenantId: string; userId: string; email: string };

const begun: QueryRunner[] = [];

async function begin(tenantId: string): Promise<QueryRunner> {
  const runner = dataSource.createQueryRunner();
  begun.push(runner);
  await runner.connect();
  await runner.startTransaction();
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return runner;
}

async function finish(runner: QueryRunner, outcome: 'commit' | 'rollback') {
  if (runner.isReleased) return;
  try {
    if (runner.isTransactionActive) await (outcome === 'commit' ? runner.commitTransaction() : runner.rollbackTransaction());
  } finally {
    await runner.release();
  }
}

async function seed(): Promise<Seeded> {
  const tenantId = randomUUID();
  await dataSource.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'Installation security', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `installation-security-${tenantId.slice(0, 8)}`],
  );
  const runner = await begin(tenantId);
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, 'Administrator', 'spec', false, false) RETURNING id`,
    [tenantId],
  );
  const userId = randomUUID();
  const email = `operator-${userId.slice(0, 8)}@kadratis.test`;
  await runner.query(`INSERT INTO users (id, tenant_id, email, role_id, status, locale) VALUES ($1, $2, $3, $4, 'enabled', 'en')`, [userId, tenantId, email, role.id]);
  await finish(runner, 'commit');
  return { tenantId, userId, email };
}

async function remove(seeded: Seeded) {
  const runner = await begin(seeded.tenantId);
  for (const table of ['password_reset_tokens', 'refresh_tokens', 'audit_log', 'users', 'roles']) {
    await runner.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [seeded.tenantId]);
  }
  await finish(runner, 'commit');
  await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [seeded.tenantId]);
}

function withEnv(values: Record<string, string | undefined>): () => void {
  const previous = new Map(Object.keys(values).map((key) => [key, process.env[key]] as const));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

/** A service on its own snapshot (another process), or on this process's one. */
function services(snapshot?: InstallationSettingsSnapshot): { service: InstallationSettingsService; snapshot: InstallationSettingsSnapshot } {
  const audit = new AuditService(dataSource.getRepository(AuditLog));
  const own = snapshot ?? new InstallationSettingsSnapshot();
  return { service: new InstallationSettingsService(dataSource, audit, new AiSecretCipherService(), own), snapshot: own };
}

function controller(service: InstallationSettingsService) {
  return new InstallationSettingsController(service, {} as any, new EmailService());
}

/** A write through the route, committed; the controller refreshes the snapshot once the response is sent. */
async function writeThroughTheRoute(service: InstallationSettingsService, seeded: Seeded, body: Record<string, unknown>) {
  const runner = await begin(seeded.tenantId);
  const res = new EventEmitter();
  const started: Array<Promise<void>> = [];
  const refresh = service.refresh.bind(service);
  service.refresh = () => {
    const promise = refresh();
    started.push(promise);
    return promise;
  };
  try {
    const state = await controller(service).updateSecurity(body, { manager: runner.manager, userId: seeded.userId, tenantId: seeded.tenantId } as any, { res });
    await finish(runner, 'commit');
    res.emit('finish');
    for (let round = 0; round < 20 && started.length === 0; round += 1) await new Promise((resolve) => setImmediate(resolve));
    await Promise.all(started);
    return state;
  } finally {
    service.refresh = refresh;
    await finish(runner, 'rollback');
  }
}

async function refusal(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof BadRequestException, `a 400, got ${String(error)}`);
    return error.getResponse() as Record<string, unknown>;
  }
  assert.fail('expected a refusal');
}

async function auditEntries(seeded: Seeded) {
  const runner = await begin(seeded.tenantId);
  try {
    return await runner.query(
      `SELECT action, before_json, after_json, user_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'installation_security_settings' ORDER BY created_at, id`,
      [seeded.tenantId],
    );
  } finally {
    await finish(runner, 'rollback');
  }
}

async function clearSettings() {
  await dataSource.query(`DELETE FROM installation_security_settings`);
  installationSettingsSnapshot.setRow('security', null);
}

// ---- Migration ---------------------------------------------------------------------------------

async function testMigration() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const migration = new Migration();
    await migration.down(runner);
    const [gone] = await runner.query(`SELECT to_regclass('installation_security_settings') AS t`);
    assert.equal(gone.t, null, 'down drops the table');
    // A table left by an earlier attempt: some columns, no bounds, values outside them.
    await runner.query(`
      CREATE TABLE installation_security_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton = true),
        updated_at timestamptz NOT NULL DEFAULT now(),
        session_idle_seconds integer, invitation_link_seconds integer
      )
    `);
    await runner.query(`INSERT INTO installation_security_settings (session_idle_seconds, invitation_link_seconds) VALUES (0, 172800)`);
    // A table whose reset link is not a whole number of minutes: repaired the same way.
    await runner.query(`ALTER TABLE installation_security_settings ADD COLUMN password_reset_link_seconds integer`);
    await runner.query(`UPDATE installation_security_settings SET password_reset_link_seconds = 330`);
    await migration.up(runner);
    await migration.up(runner);
    const [row] = await runner.query(
      `SELECT session_idle_seconds, password_reset_link_seconds, invitation_link_seconds, sign_in_event_retention_days FROM installation_security_settings`,
    );
    assert.deepEqual(row, { session_idle_seconds: null, password_reset_link_seconds: null, invitation_link_seconds: 172800, sign_in_event_retention_days: null }, 'the value outside the bounds is cleared, the other kept');
    const columns: Array<{ column_name: string; is_nullable: string }> = await runner.query(
      `SELECT column_name, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'installation_security_settings' ORDER BY column_name`,
    );
    assert.deepEqual(columns.map((c) => `${c.column_name}:${c.is_nullable}`), [
      'id:NO', 'invitation_link_seconds:YES', 'password_reset_link_seconds:YES', 'session_idle_seconds:YES', 'sign_in_event_retention_days:YES', 'singleton:NO', 'updated_at:NO',
    ]);
    const [security] = await runner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'installation_security_settings'::regclass`);
    assert.deepEqual(security, { relrowsecurity: false, relforcerowsecurity: false }, 'no row level security');
    // The bounds of the domain are those of the table, at both ends.
    for (const setting of SECURITY_INSTALLATION_DOMAIN.settings) {
      if (setting.type !== 'duration' && setting.type !== 'integer') continue;
      for (const value of [setting.min, setting.max]) {
        await runner.query(`UPDATE installation_security_settings SET ${setting.column} = $1`, [value]);
      }
      // Out of the bounds, and for a duration a value that is not a whole number of minutes.
      for (const value of [setting.min - 1, setting.max + 1, ...(setting.type === 'duration' ? [setting.min + 30] : [])]) {
        await runner.query('SAVEPOINT refused');
        await assert.rejects(() => runner.query(`UPDATE installation_security_settings SET ${setting.column} = $1`, [value]), Error, `${setting.column} = ${value}`);
        await runner.query('ROLLBACK TO SAVEPOINT refused');
      }
    }
    await runner.query('SAVEPOINT refused');
    await assert.rejects(() => runner.query(`INSERT INTO installation_security_settings (session_idle_seconds) VALUES (1800)`), Error, 'a second row');
    await runner.query('ROLLBACK TO SAVEPOINT refused');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

// ---- Writes and audit --------------------------------------------------------------------------

async function testWritesAndAudit(seeded: Seeded) {
  await clearSettings();
  const { service } = services();
  const empty = await service.getState('security', dataSource.manager);
  assert.deepEqual(Object.keys(empty.settings), ['session_idle_seconds', 'password_reset_link_seconds', 'invitation_link_seconds', 'sign_in_event_retention_days']);
  assert.equal((await dataSource.query(`SELECT count(*)::int AS n FROM installation_security_settings`))[0].n, 0, 'reading creates no row');

  const saved = await writeThroughTheRoute(service, seeded, { session_idle_seconds: 30 * MINUTE, sign_in_event_retention_days: 90 });
  assert.deepEqual(saved.settings.session_idle_seconds, { value: 1800, default: 14400, source: 'database', locked: false, file_unreadable: false, min: 900, max: 2_592_000 });
  await writeThroughTheRoute(service, seeded, { session_idle_seconds: 30 * MINUTE, sign_in_event_retention_days: 90 });
  await writeThroughTheRoute(service, seeded, { invitation_link_seconds: 2 * DAY, sign_in_event_retention_days: null });

  const below = await refusal(writeThroughTheRoute(service, seeded, { session_idle_seconds: 10 * MINUTE }));
  assert.deepEqual([below.code, below.setting, below.min, below.max], ['installation_setting_invalid', 'session_idle_seconds', 900, 2_592_000]);
  const retention = await refusal(writeThroughTheRoute(service, seeded, { sign_in_event_retention_days: 3651 }));
  assert.deepEqual([retention.code, retention.min, retention.max], ['installation_setting_invalid', 30, 3650]);
  const restore = withEnv({ PASSWORD_RESET_TTL: '45m' });
  try {
    const locked = await refusal(writeThroughTheRoute(service, seeded, { password_reset_link_seconds: HOUR }));
    assert.deepEqual([locked.code, locked.setting], ['installation_setting_locked', 'password_reset_link_seconds']);
    const state = await service.getState('security', dataSource.manager);
    assert.deepEqual(state.settings.password_reset_link_seconds, { value: 2700, default: 3600, source: 'file', locked: true, file_unreadable: false, min: 300, max: 604_800 });
  } finally {
    restore();
  }

  const entries = await auditEntries(seeded);
  assert.deepEqual(entries.map((e: any) => [e.action, e.before_json, e.after_json, e.user_id]), [
    ['create', null, { session_idle_seconds: 1800, sign_in_event_retention_days: 90 }, seeded.userId],
    ['update', { invitation_link_seconds: null, sign_in_event_retention_days: 90 }, { invitation_link_seconds: 172800, sign_in_event_retention_days: null }, seeded.userId],
  ], 'the changed settings only; nothing for a write that changes nothing or is refused');
  const [row] = await dataSource.query(`SELECT session_idle_seconds, invitation_link_seconds, sign_in_event_retention_days FROM installation_security_settings`);
  assert.deepEqual(row, { session_idle_seconds: 1800, invitation_link_seconds: 172800, sign_in_event_retention_days: null });
}

async function testCloud(seeded: Seeded) {
  await clearSettings();
  const restore = withEnv({ DEPLOYMENT_MODE: 'multi-tenant' });
  try {
    const { service } = services();
    const state = await writeThroughTheRoute(service, seeded, { password_reset_link_seconds: 30 * MINUTE });
    assert.deepEqual(Object.keys(state.settings), ['session_idle_seconds', 'password_reset_link_seconds', 'invitation_link_seconds', 'sign_in_event_retention_days']);
    assert.equal((state.settings.password_reset_link_seconds as { value: unknown }).value, 1800);
    const entries = await auditEntries(seeded);
    assert.deepEqual(entries.at(-1).after_json, { password_reset_link_seconds: 1800 }, 'the entry goes to the tenant of the request');
  } finally {
    restore();
  }
}

// ---- A second process --------------------------------------------------------------------------

async function testSecondProcessFollowsAtItsRefresh(seeded: Seeded) {
  await clearSettings();
  const writer = services();
  const other = services();
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    await other.service.start({ warn: false });
    assert.equal(other.snapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds'), 4 * HOUR);
    await writeThroughTheRoute(writer.service, seeded, { session_idle_seconds: HOUR });
    assert.equal(writer.snapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds'), HOUR, 'the writing process once the response is sent');
    mock.timers.tick(29_999);
    for (let round = 0; round < 20; round += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(other.snapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds'), 4 * HOUR, 'not before 30 seconds');
    mock.timers.tick(1);
    // The refresh asks the database: wait on the real clock, which the mocked timers leave alone
    // (they cover setInterval only), bounded so a refresh that never comes fails on the assertion.
    const deadline = Date.now() + 10_000;
    while (other.snapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds') !== HOUR && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(other.snapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds'), HOUR, 'at its refresh');
  } finally {
    other.service.stop();
    mock.timers.reset();
  }
}

// ---- Sessions and links around a change ----------------------------------------------------------

function lifetime(token: string): { exp: number; seconds: number } {
  const decoded = jwt.decode(token) as { exp: number; iat: number };
  return { exp: decoded.exp, seconds: decoded.exp - decoded.iat };
}

/** Counts the reads of a setting of this process's snapshot while `fn` runs. */
async function readsOf<T>(key: string, fn: () => Promise<T>): Promise<{ result: T; reads: number }> {
  const original = installationSettingsSnapshot.value.bind(installationSettingsSnapshot);
  let reads = 0;
  installationSettingsSnapshot.value = (domain, name) => {
    if (domain === SECURITY_INSTALLATION_DOMAIN && name === key) reads += 1;
    return original(domain, name);
  };
  try {
    return { result: await fn(), reads };
  } finally {
    installationSettingsSnapshot.value = original;
  }
}

/** A reset requested through the route, on the database: the e-mail sent (a double). */
async function requestReset(auth: AuthService, seeded: Seeded) {
  // A refresh of the snapshots sets the e-mail switch from the e-mail settings (none here).
  (Features as any).EMAIL_ENABLED = true;
  const sent: any[] = [];
  const users = { findByEmail: async (email: string) => ({ id: seeded.userId, email, tenant_id: seeded.tenantId, locale: 'en', external_auth_provider: null }) };
  const emails = { sendPasswordResetEmail: async (params: any) => { sent.push(params); } };
  const auth_ = new AuthController(
    auth, users as any, {} as any, {} as any, emails as any, {} as any, dataSource, {} as any,
    { recordAuthEvent: async () => undefined } as any, {} as any,
  );
  await auth_.requestPasswordReset({ email: seeded.email }, { tenant: { id: seeded.tenantId, slug: 'acme' }, headers: { host: 'acme.kanap.net' } });
  assert.equal(await waitForBackgroundWork(Date.now() + 5000), 0);
  assert.equal(sent.length, 1);
  const token = decodeURIComponent(String(sent[0].resetUrl).split('#token=')[1]);
  return { token, minutes: sent[0].expiresInMinutes as number };
}

/** An invitation with a password (the person's rows are doubles): its link, stored expiry and e-mail. */
async function invite() {
  const saved: any[] = [];
  const sent: any[] = [];
  const user = { id: 'u-1', email: 'new.user@example.invalid', tenant_id: 't-1', status: 'disabled', locale: 'en', role: { role_name: 'Reader' }, external_auth_provider: null };
  const repo = { findOne: async () => ({ ...user }), save: async (row: any) => row, manager: {} };
  const tokens = { create: (row: any) => row, save: async (row: any) => { saved.push(row); return row; } };
  const manager: any = { getRepository: (entity: { name?: string }) => (entity?.name === 'User' ? repo : tokens), query: async () => [] };
  const email = { sendUserInviteEmail: async (params: any) => { sent.push(params); } };
  const service = new UsersService(repo as any, {} as any, {} as any, {} as any, {} as any, email as any, { log: async () => undefined } as any);
  await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager });
  const token = decodeURIComponent(String(sent[0].inviteUrl).split('#token=')[1]);
  return { token, stored: saved[0].expires_at as Date, minutes: sent[0].expiresInMinutes as number };
}

async function storedReset(seeded: Seeded, token: string): Promise<Date> {
  const runner = await begin(seeded.tenantId);
  try {
    const hash = createHash('sha256').update(token).digest('hex');
    const [row] = await runner.query(`SELECT expires_at FROM password_reset_tokens WHERE tenant_id = $1 AND token_hash = $2`, [seeded.tenantId, hash]);
    return row.expires_at;
  } finally {
    await finish(runner, 'rollback');
  }
}

/** The account's sessions, read under its tenant. */
async function sessions(seeded: Seeded): Promise<Array<{ id: string; expires_at: Date }>> {
  const runner = await begin(seeded.tenantId);
  try {
    return await runner.query(`SELECT id, expires_at FROM refresh_tokens WHERE tenant_id = $1 AND user_id = $2 ORDER BY created_at, id`, [seeded.tenantId, seeded.userId]);
  } finally {
    await finish(runner, 'rollback');
  }
}

async function testSessionsAndLinksAroundAChange(seeded: Seeded) {
  await clearSettings();
  // This process: the reading sites read its snapshot, which the route refreshes after the write.
  const { service } = services(installationSettingsSnapshot);
  const auth = new AuthService({} as any, dataSource.getRepository(RefreshToken), dataSource.getRepository(PasswordResetToken));
  const account = { id: seeded.userId, email: seeded.email, tenant_id: seeded.tenantId };

  // Before the change: a session, a reset link, an invitation.
  let runner = await begin(seeded.tenantId);
  const signed = await auth.signTokens(account, runner.manager);
  await finish(runner, 'commit');
  assert.equal(signed.refresh_expires_in, 4 * HOUR);
  const sessionBefore = await sessions(seeded);
  assert.equal(sessionBefore.length, 1, 'one session');
  const { result: resetBefore, reads: resetReads } = await readsOf('password_reset_link_seconds', () => requestReset(auth, seeded));
  assert.equal(resetReads, 1, 'the reset reads its duration once');
  assert.deepEqual([lifetime(resetBefore.token).seconds, resetBefore.minutes], [HOUR, 60]);
  const resetStoredBefore = await storedReset(seeded, resetBefore.token);
  assert.equal(resetStoredBefore.getTime(), lifetime(resetBefore.token).exp * 1000, 'the stored expiry is the token\'s');
  const { result: invitationBefore, reads: inviteReads } = await readsOf('invitation_link_seconds', invite);
  assert.equal(inviteReads, 1, 'the invitation reads its duration once');
  assert.deepEqual([lifetime(invitationBefore.token).seconds, invitationBefore.minutes], [7 * DAY, 7 * 24 * 60]);

  // The change, through the route.
  await writeThroughTheRoute(service, seeded, { session_idle_seconds: 30 * MINUTE, password_reset_link_seconds: 30 * MINUTE, invitation_link_seconds: 2 * DAY });

  // What was issued keeps its expiry: the session row, the reset link stored and signed.
  const sessionAfter = await sessions(seeded);
  assert.deepEqual(sessionAfter, sessionBefore, 'no session is rewritten by the change');
  assert.equal((await storedReset(seeded, resetBefore.token)).getTime(), resetStoredBefore.getTime(), 'the link sent keeps its expiry');

  // The session takes the new inactivity at its next refresh.
  runner = await begin(seeded.tenantId);
  const before = Date.now();
  const refreshed = await auth.refreshAccessToken(signed.refresh_token, seeded.tenantId, runner.manager);
  await finish(runner, 'commit');
  assert.equal(refreshed.refresh_expires_in, 30 * MINUTE);
  const [renewed] = await sessions(seeded);
  const slid = new Date(renewed.expires_at).getTime() - before;
  assert.ok(slid >= 30 * MINUTE * 1000 - 1000 && slid <= 30 * MINUTE * 1000 + 5000, `the expiry slides by 30 minutes (${slid} ms)`);
  // A new sign-in too.
  runner = await begin(seeded.tenantId);
  assert.equal((await auth.signTokens(account, runner.manager)).refresh_expires_in, 30 * MINUTE);
  await finish(runner, 'commit');

  // The links sent after it: the new lifetime, in the token, the stored expiry and the e-mail.
  const resetAfter = await requestReset(auth, seeded);
  assert.deepEqual([lifetime(resetAfter.token).seconds, resetAfter.minutes], [30 * MINUTE, 30]);
  assert.equal((await storedReset(seeded, resetAfter.token)).getTime(), lifetime(resetAfter.token).exp * 1000);
  const invitationAfter = await invite();
  assert.deepEqual([lifetime(invitationAfter.token).seconds, invitationAfter.minutes], [2 * DAY, 2 * 24 * 60]);
  assert.equal(invitationAfter.stored.getTime(), lifetime(invitationAfter.token).exp * 1000);
  await clearSettings();
}

// ---- Routes and guards ---------------------------------------------------------------------------

function testRoutesAndGuards() {
  for (const [name, method] of [['getSecurity', RequestMethod.GET], ['updateSecurity', RequestMethod.PATCH]] as const) {
    const route = (InstallationSettingsController.prototype as any)[name];
    assert.deepEqual([Reflect.getMetadata(PATH_METADATA, route), Reflect.getMetadata(METHOD_METADATA, route)], ['security', method], name);
  }
  const classGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, InstallationSettingsController) ?? [];
  assert.deepEqual(classGuards, [JwtAuthGuard, InstallationAdminGuard], 'signed in, the operator of the installation only');
}

async function each(tests: Array<[string, () => Promise<void> | void]>) {
  const failures: string[] = [];
  for (const [name, test] of tests) {
    try {
      await test();
      console.log(`ok - ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`not ok - ${name}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    }
    for (const runner of begun.splice(0)) await finish(runner, 'rollback').catch(() => undefined);
  }
  assert.deepEqual(failures, [], 'every test passes');
}

async function run() {
  assertThrowawayDatabase(SPEC);
  const restore = withEnv(Object.fromEntries(ENV_NAMES.map((name) => [name, undefined])));
  Object.assign(process.env, { APP_ENV: 'production', APP_BASE_URL: 'https://kanap.net', APP_URL: 'https://app.kanap.net', MARKETING_BASE_URL: 'https://kanap.net' });
  process.env.JWT_SECRET ??= `installation-security-spec-${randomUUID()}`;
  const savedFeatures = { EMAIL_ENABLED: Features.EMAIL_ENABLED };
  (Features as any).EMAIL_ENABLED = true;
  await dataSource.initialize();
  let seeded: Seeded | null = null;
  let original: Record<string, unknown> | null = null;
  try {
    await assertThrowawayConnection(dataSource, SPEC);
    [original] = await dataSource.query(`SELECT * FROM installation_security_settings`);
    seeded = await seed();
    const s = seeded;
    await each([
      ['the migration', testMigration],
      ['writes and their audit entry', () => testWritesAndAudit(s)],
      ['in the cloud', () => testCloud(s)],
      ['a second process follows at its refresh', () => testSecondProcessFollowsAtItsRefresh(s)],
      ['sessions and links around a change', () => testSessionsAndLinksAroundAChange(s)],
      ['the routes and their guards', testRoutesAndGuards],
    ]);
  } finally {
    await clearSettings().catch(() => undefined);
    if (original) {
      const columns = Object.keys(original);
      await dataSource.query(
        `INSERT INTO installation_security_settings (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
        columns.map((column) => original![column]),
      );
    }
    if (seeded) await remove(seeded);
    await dataSource.destroy();
    Object.assign(Features as any, savedFeatures);
    restore();
  }
  console.log(`${SPEC}: ok`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
