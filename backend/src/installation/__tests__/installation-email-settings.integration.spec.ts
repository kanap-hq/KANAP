// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, Logger, type LoggerService, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ThrottlerException, ThrottlerStorageService } from '@nestjs/throttler';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { BraveSearchService } from '../../ai/web-search/brave-search.service';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RATE_LIMITS } from '../../common/rate-limit';
import { Features } from '../../config/features';
import { UserRateLimitGuard } from '../../common/rate-limit.guard';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import { EMAIL_TEST_CODES } from '../../email/email-test';
import { EmailService } from '../../email/email.service';
import { ResendTransport } from '../../email/transports/resend.transport';
import { SmtpTransport } from '../../email/transports/smtp.transport';
import { InstallationEmailSettings1856390000000 as Migration } from '../../migrations/1856390000000-installation-email-settings';
import { InstallationAdminGuard } from '../installation-admin.guard';
import { InstallationSettingsController } from '../installation-settings.controller';
import { InstallationSettingsService } from '../installation-settings.service';
import { InstallationSettingsSnapshot } from '../installation-settings.snapshot';
import { missingEncryptionSecretWarning } from '../settings-encryption-secret';

// The e-mail settings of the installation against a real database (a throwaway one: the table is
// shared by the whole installation and the test commits the request's transaction):
// - the migration: down then up, rerun, a table left with values outside the bounds is repaired;
// - writes and their audit entry: the changed settings only, the password and the Resend key as
//   booleans (set, replaced), a password cleared by another server reads `smtp_password_set: false`;
//   never a secret, its cipher text or its length;
// - a password without an encryption key is refused, a relay without a password is stored;
// - removing the Resend key or the whole SMTP card: nothing of it kept, e-mail off without a
//   fallback on the other provider, the switch and the audit entry follow;
// - the start-up warning when only an SMTP password is stored and the key is missing;
// - Test (`POST admin/installation/email/test`): the values typed, the values stored, a group the
//   file sets, the address of the person who asks (`.example`: nothing leaves), EMAIL_OVERRIDE,
//   the deadline, each code, nothing of a secret or of the provider's message in the answer or the
//   log, nothing written, the stored password never sent to another server, the sixth test of ten
//   minutes refused before anything leaves, the guards of the controller.
// The transports are doubles: nothing leaves.

const SPEC = 'installation-email-settings.integration.spec';
const ENV_NAMES = [
  'DEPLOYMENT_MODE', 'SETTINGS_ENCRYPTION_SECRET', 'AI_SETTINGS_ENCRYPTION_SECRET', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER',
  'SMTP_PASSWORD', 'SMTP_PASS', 'SMTP_FROM', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'EMAIL_OVERRIDE', 'EMAIL_QUEUE_MIN_INTERVAL_MS', 'RATE_LIMIT_ENABLED',
];
const SECRET = 'installation-email-settings-spec-secret';
const PASSWORD = 'smtp-password-4f1c9a';
const RESEND_KEY = 're_spec_key_8d2e71';
const PROVIDER_MESSAGE = 'Invalid login: 535 5.7.8 user mailer@relay.internal 10.20.30.40:587 rejected';

type Seeded = { tenantId: string; userId: string; email: string; exampleUserId: string };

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
     VALUES ($1, $2, 'Installation e-mail', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `installation-email-${tenantId.slice(0, 8)}`],
  );
  const runner = await begin(tenantId);
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in) VALUES ($1, 'Administrator', 'spec', false, false) RETURNING id`,
    [tenantId],
  );
  const userId = randomUUID();
  const exampleUserId = randomUUID();
  const email = `operator-${userId.slice(0, 8)}@kadratis.test`;
  await runner.query(`INSERT INTO users (id, tenant_id, email, role_id, status, locale) VALUES ($1, $2, $3, $4, 'enabled', 'fr')`, [userId, tenantId, email, role.id]);
  await runner.query(
    `INSERT INTO users (id, tenant_id, email, role_id, status) VALUES ($1, $2, $3, $4, 'enabled')`,
    [exampleUserId, tenantId, `demo-${exampleUserId.slice(0, 8)}@fromage-co.example`, role.id],
  );
  await finish(runner, 'commit');
  return { tenantId, userId, email, exampleUserId };
}

async function remove(seeded: Seeded) {
  const runner = await begin(seeded.tenantId);
  for (const table of ['audit_log', 'users', 'roles']) await runner.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [seeded.tenantId]);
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

function services(): { service: InstallationSettingsService; snapshot: InstallationSettingsSnapshot } {
  const snapshot = new InstallationSettingsSnapshot();
  const audit = new AuditService(dataSource.getRepository(AuditLog));
  return { service: new InstallationSettingsService(dataSource, audit, new AiSecretCipherService(), snapshot), snapshot };
}

async function refusal(promise: Promise<unknown>): Promise<{ code: string; setting: unknown; body: string }> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof BadRequestException, `a 400, got ${String(error)}`);
    const body = error.getResponse() as Record<string, unknown>;
    return { code: String(body.code), setting: body.setting, body: JSON.stringify(body) };
  }
  assert.fail('expected a refusal');
}

async function auditCount(tenantId: string): Promise<number> {
  const runner = await begin(tenantId);
  try {
    const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name = 'installation_email_settings'`, [tenantId]);
    return n;
  } finally {
    await finish(runner, 'rollback');
  }
}

async function auditEntries(runner: QueryRunner, tenantId: string) {
  return runner.query(
    `SELECT action, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = 'installation_email_settings' ORDER BY created_at, id`,
    [tenantId],
  );
}

// ---- The transports' doubles ---------------------------------------------------------------

type Sent = { via: string; to: unknown; subject: string; text?: string };
const sent: Sent[] = [];
/** What the next sends do: deliver, fail with an error shaped as the provider's, or never answer. */
let next: { fail?: Record<string, unknown>; hang?: boolean } = {};
SmtpTransport.prototype.send = async function send(this: any, options) {
  if (next.hang) return new Promise<void>(() => undefined);
  if (next.fail) throw Object.assign(new Error(PROVIDER_MESSAGE), next.fail);
  const o = this.transporter.options;
  sent.push({ via: `smtp ${o.host}:${o.port} secure=${o.secure} auth=${o.auth ? `${o.auth.user}/${o.auth.pass}` : '-'} timeouts=${o.connectionTimeout}/${o.greetingTimeout}/${o.socketTimeout}`, to: options.to, subject: options.subject, text: options.text });
};
ResendTransport.prototype.send = async function send(this: any, options) {
  if (next.hang) return new Promise<void>(() => undefined);
  if (next.fail) throw Object.assign(new Error('The acme.test domain is not verified, from mail@acme.test'), next.fail);
  sent.push({ via: `resend ${this.defaultFrom}`, to: options.to, subject: options.subject });
};

const logged: string[] = [];
const captureLogger: LoggerService = {
  log: (message: unknown) => { logged.push(String(message)); },
  warn: (message: unknown) => { logged.push(String(message)); },
  error: (message: unknown) => { logged.push(String(message)); },
  debug: (message: unknown) => { logged.push(String(message)); },
  verbose: () => undefined,
  fatal: () => undefined,
};

// ---- Migration ---------------------------------------------------------------------------------

async function testMigration() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const migration = new Migration();
    await migration.down(runner);
    const [gone] = await runner.query(`SELECT to_regclass('installation_email_settings') AS t`);
    assert.equal(gone.t, null, 'down drops the table');
    // A table left by an earlier attempt: some columns, no bounds, values outside them.
    await runner.query(`
      CREATE TABLE installation_email_settings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton = true),
        updated_at timestamptz NOT NULL DEFAULT now(),
        provider text, smtp_host text, smtp_port integer, smtp_user text
      )
    `);
    await runner.query(`INSERT INTO installation_email_settings (provider, smtp_host, smtp_port, smtp_user) VALUES ('sendmail', $1, 70000, 'mailer')`, ['h'.repeat(300)]);
    await migration.up(runner);
    await migration.up(runner);
    const [row] = await runner.query(`SELECT provider, smtp_host, smtp_port, smtp_user, smtp_from FROM installation_email_settings`);
    assert.deepEqual(row, { provider: null, smtp_host: null, smtp_port: null, smtp_user: 'mailer', smtp_from: null }, 'the values outside the bounds are cleared, the others kept');
    const columns: Array<{ column_name: string; is_nullable: string }> = await runner.query(
      `SELECT column_name, is_nullable FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'installation_email_settings' ORDER BY column_name`,
    );
    assert.deepEqual(columns.map((c) => `${c.column_name}:${c.is_nullable}`), [
      'id:NO', 'provider:YES', 'resend_api_key_encrypted:YES', 'resend_from_email:YES', 'singleton:NO', 'smtp_from:YES', 'smtp_host:YES',
      'smtp_password_encrypted:YES', 'smtp_port:YES', 'smtp_secure:YES', 'smtp_user:YES', 'updated_at:NO',
    ]);
    const [security] = await runner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'installation_email_settings'::regclass`);
    assert.deepEqual(security, { relrowsecurity: false, relforcerowsecurity: false }, 'no row level security');
    await runner.query(`UPDATE installation_email_settings SET provider = 'resend', smtp_port = 65535, smtp_host = $1`, ['h'.repeat(253)]);
    for (const [sql, label] of [
      [`INSERT INTO installation_email_settings (provider) VALUES ('smtp')`, 'a second row'],
      [`UPDATE installation_email_settings SET provider = 'sendmail'`, 'an unknown provider'],
      [`UPDATE installation_email_settings SET smtp_port = 0`, 'port 0'],
      [`UPDATE installation_email_settings SET smtp_port = 65536`, 'port 65536'],
      [`UPDATE installation_email_settings SET smtp_host = repeat('h', 254)`, 'a host of 254 characters'],
      [`UPDATE installation_email_settings SET smtp_host = ''`, 'an empty host'],
      [`UPDATE installation_email_settings SET smtp_user = repeat('u', 321)`, 'a user of 321 characters'],
      [`UPDATE installation_email_settings SET smtp_from = repeat('f', 401)`, 'a sender of 401 characters'],
      [`UPDATE installation_email_settings SET resend_from_email = repeat('f', 401)`, 'a Resend sender of 401 characters'],
      [`UPDATE installation_email_settings SET smtp_password_encrypted = repeat('c', 8193)`, 'a cipher text of 8,193 characters'],
    ]) {
      await runner.query('SAVEPOINT refused');
      await assert.rejects(() => runner.query(sql), Error, label);
      await runner.query('ROLLBACK TO SAVEPOINT refused');
    }
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

// ---- Writes and audit --------------------------------------------------------------------------

async function testWritesAndAudit(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant' });
  const { service } = services();
  const runner = await begin(seeded.tenantId);
  try {
    const context = { manager: runner.manager, userId: seeded.userId };
    const empty = await service.getState('email', runner.manager);
    assert.deepEqual(Object.keys(empty.settings), [
      'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_password', 'smtp_from', 'resend_api_key', 'resend_from_email', 'provider',
    ]);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM installation_email_settings`))[0].n, 0, 'reading creates no row');

    const saved = await service.update('email', {
      provider: 'smtp', smtp_host: 'relay.example.test', smtp_port: 2525, smtp_secure: null, smtp_user: 'mailer', smtp_password: PASSWORD, smtp_from: 'Kadratis <noreply@example.test>',
    }, context);
    assert.deepEqual(saved.settings.smtp_password, { has_value: true, stored_unreadable: false, source: 'database', locked: false, file_unreadable: false, max_length: 1024 });
    assert.doesNotMatch(JSON.stringify(saved), new RegExp(PASSWORD));
    const [stored] = await runner.query(`SELECT smtp_password_encrypted AS cipher FROM installation_email_settings`);
    assert.ok(stored.cipher && !String(stored.cipher).includes(PASSWORD), 'stored encrypted');

    // Another server without the password: refused with the code of the screen.
    const moved = await refusal(service.update('email', { smtp_host: 'other.example.test' }, context));
    assert.deepEqual([moved.code, moved.setting], ['email_smtp_password_required', 'smtp_password']);
    // The password replaced, then cleared with the user on another server; then Resend.
    await service.update('email', { smtp_host: 'relay.example.test', smtp_port: 2525, smtp_secure: null, smtp_password: `${PASSWORD}-2` }, context);
    await service.update('email', { smtp_host: 'other.example.test', smtp_user: null }, context);
    await service.update('email', { resend_api_key: RESEND_KEY }, context);
    await service.update('email', { resend_api_key: `${RESEND_KEY}-2`, provider: 'resend' }, context);
    // Port 70000 is refused, with its bounds.
    const port = await refusal(service.update('email', { smtp_port: 70_000 }, context));
    assert.deepEqual([port.code, port.setting], ['installation_setting_invalid', 'smtp_port']);
    assert.match(port.body, /"max":65535/);

    const entries = await auditEntries(runner, seeded.tenantId);
    assert.deepEqual(entries.map((e: any) => [e.action, e.before_json, e.after_json]), [
      ['create', null, {
        provider: 'smtp', smtp_host: 'relay.example.test', smtp_port: 2525, smtp_user: 'mailer', smtp_password_set: true, smtp_from: 'Kadratis <noreply@example.test>',
      }],
      ['update', { smtp_password_set: true }, { smtp_password_set: true, smtp_password_replaced: true }],
      ['update', { smtp_host: 'relay.example.test', smtp_user: 'mailer', smtp_password_set: true }, { smtp_host: 'other.example.test', smtp_user: null, smtp_password_set: false }],
      ['update', { resend_api_key_set: false }, { resend_api_key_set: true }],
      ['update', { resend_api_key_set: true, provider: 'smtp' }, { resend_api_key_set: true, resend_api_key_replaced: true, provider: 'resend' }],
    ]);
    const audit = JSON.stringify(entries);
    for (const secret of [PASSWORD, RESEND_KEY, String(stored.cipher)]) assert.ok(!audit.includes(secret), 'no secret in the audit');
    assert.ok(!/length|_len/.test(audit), 'no length in the audit');
  } finally {
    restore();
    await finish(runner, 'rollback');
  }
}

/**
 * A password stored under another encryption key cannot be read: another server clears it all the
 * same (column NULL, `smtp_password_set: false`), so that the key back, it never goes to that server.
 */
async function testUnreadablePasswordLeavesWithItsServer(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant' });
  const { service } = services();
  const runner = await begin(seeded.tenantId);
  try {
    const context = { manager: runner.manager, userId: seeded.userId };
    await service.update('email', {
      provider: 'smtp', smtp_host: 'a.example.test', smtp_port: 587, smtp_secure: false, smtp_user: 'mailer', smtp_password: PASSWORD,
      smtp_from: 'Kadratis <noreply@example.test>',
    }, context);
    process.env.SETTINGS_ENCRYPTION_SECRET = `${SECRET}-another`;
    const unreadable = await service.getState('email', runner.manager);
    assert.equal((unreadable.settings.smtp_password as any).stored_unreadable, true);
    await service.update('email', { smtp_host: 'b.example.test', smtp_user: null }, context);
    const [row] = await runner.query(`SELECT smtp_host, smtp_password_encrypted AS cipher FROM installation_email_settings`);
    assert.deepEqual([row.smtp_host, row.cipher], ['b.example.test', null], 'the unreadable password is cleared with its server');
    const entries = await auditEntries(runner, seeded.tenantId);
    assert.deepEqual([entries.at(-1).before_json, entries.at(-1).after_json], [
      { smtp_host: 'a.example.test', smtp_user: 'mailer', smtp_password_set: true },
      { smtp_host: 'b.example.test', smtp_user: null, smtp_password_set: false },
    ]);
    // The key back: a user needs a password again, the old one is gone.
    process.env.SETTINGS_ENCRYPTION_SECRET = SECRET;
    const user = await refusal(service.update('email', { smtp_user: 'u' }, context));
    assert.deepEqual([user.code, user.setting], ['email_smtp_password_required', 'smtp_password']);
  } finally {
    process.env.SETTINGS_ENCRYPTION_SECRET = SECRET;
    restore();
    await finish(runner, 'rollback');
  }
}

/**
 * Two administrators: X stores another server with its password; Y, whose page still showed the
 * first server, types a password alone. Refused (Y's password was typed for the first server),
 * nothing written; a Test of that password alone is refused the same way.
 */
async function testNewPasswordComesWithItsServer(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant' });
  const { service } = services();
  const runner = await begin(seeded.tenantId);
  try {
    const context = { manager: runner.manager, userId: seeded.userId };
    const server = { smtp_host: 'a.example.test', smtp_port: 587, smtp_secure: null };
    await service.update('email', { provider: 'smtp', ...server, smtp_user: 'mailer', smtp_password: PASSWORD, smtp_from: 'Kadratis <noreply@example.test>' }, context);
    await service.update('email', { smtp_host: 'b.example.test', smtp_port: 587, smtp_secure: null, smtp_password: 'typed-for-b' }, context);
    const [before] = await runner.query(`SELECT smtp_password_encrypted AS cipher FROM installation_email_settings`);
    const entries = (await auditEntries(runner, seeded.tenantId)).length;

    const alone = await refusal(service.update('email', { smtp_password: 'typed-for-a' }, context));
    assert.deepEqual([alone.code, alone.setting], ['installation_setting_destination_required', 'smtp_password']);
    assert.match(alone.body, /"missing":\["smtp_host","smtp_port","smtp_secure"\]/);
    assert.doesNotMatch(alone.body, /typed-for-a/);
    const [after] = await runner.query(`SELECT smtp_host, smtp_password_encrypted AS cipher FROM installation_email_settings`);
    assert.deepEqual([after.smtp_host, after.cipher], ['b.example.test', before.cipher], 'nothing written');
    assert.equal((await auditEntries(runner, seeded.tenantId)).length, entries, 'no audit entry');
    // With the server the page showed, the password goes with it.
    await service.update('email', { ...server, smtp_password: 'typed-for-a' }, context);
    const [moved] = await runner.query(`SELECT smtp_host FROM installation_email_settings`);
    assert.equal(moved.smtp_host, 'a.example.test');
  } finally {
    restore();
    await finish(runner, 'rollback');
  }
}

/**
 * What the page removes: the Resend key (Replace, an empty field), then the whole SMTP card (an
 * emptied server address). Each time the row keeps no secret and no value of what was removed, the
 * transport is off without falling back on the other provider, Features.EMAIL_ENABLED follows the
 * refresh, and the audit entry reads the removal (values before, the secret set then not set).
 * An emptied server address alone clears the stored password: its destination changed.
 */
async function testRemoval(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant' });
  const enabledBefore = Features.EMAIL_ENABLED;
  const { service, snapshot } = services();
  const email = new EmailService(undefined, undefined, snapshot);
  const write = async (body: Record<string, unknown>) => {
    const runner = await begin(seeded.tenantId);
    try {
      await service.update('email', body, { manager: runner.manager, userId: seeded.userId });
      await finish(runner, 'commit');
    } catch (error) {
      await finish(runner, 'rollback');
      throw error;
    }
  };
  const row = async () => (await dataSource.query(`SELECT * FROM installation_email_settings`))[0];
  const lastAudit = async () => {
    const runner = await begin(seeded.tenantId);
    try {
      const entry = (await auditEntries(runner, seeded.tenantId)).at(-1);
      return [entry.before_json, entry.after_json];
    } finally {
      await finish(runner, 'rollback');
    }
  };
  const SMTP = {
    smtp_host: 'relay.example.test', smtp_port: 2525, smtp_secure: true, smtp_user: 'mailer', smtp_password: PASSWORD, smtp_from: 'Kadratis <noreply@example.test>',
  };
  try {
    await dataSource.query(`DELETE FROM installation_email_settings`);
    await write({ provider: 'resend', ...SMTP, resend_api_key: RESEND_KEY, resend_from_email: 'Kadratis <mail@example.test>' });
    await service.refresh();
    assert.deepEqual([Features.EMAIL_ENABLED, email.transportName], [true, 'resend']);

    // The Resend key removed: its sender stays; the complete SMTP server does not take over.
    await write({ resend_api_key: null });
    const withoutKey = await row();
    assert.deepEqual([withoutKey.resend_api_key_encrypted, withoutKey.resend_from_email, withoutKey.provider], [null, 'Kadratis <mail@example.test>', 'resend']);
    await service.refresh();
    assert.deepEqual([Features.EMAIL_ENABLED, email.transportName], [false, 'disabled'], 'no fallback on the SMTP server');
    assert.deepEqual(await lastAudit(), [{ resend_api_key_set: true }, { resend_api_key_set: false }]);

    await write({ provider: 'smtp', resend_api_key: RESEND_KEY });
    await service.refresh();
    assert.deepEqual([Features.EMAIL_ENABLED, email.transportName], [true, 'smtp']);

    // An emptied address alone takes the password with it: the user is then left without one.
    const hostOnly = await refusal(write({ smtp_host: null }));
    assert.deepEqual([hostOnly.code, hostOnly.setting], ['email_smtp_password_required', 'smtp_password']);

    // The SMTP card emptied: every value and the password go; the provider and Resend stay.
    await write({ smtp_host: null, smtp_port: null, smtp_secure: null, smtp_user: null, smtp_password: null, smtp_from: null });
    const emptied = await row();
    assert.deepEqual(
      [emptied.provider, emptied.smtp_host, emptied.smtp_port, emptied.smtp_secure, emptied.smtp_user, emptied.smtp_password_encrypted, emptied.smtp_from],
      ['smtp', null, null, null, null, null, null],
      'no value and no secret of the card is kept',
    );
    assert.ok(emptied.resend_api_key_encrypted, 'the Resend key is not part of the card');
    await service.refresh();
    assert.deepEqual([Features.EMAIL_ENABLED, email.transportName], [false, 'disabled'], 'no fallback on Resend');
    const [before, after] = await lastAudit();
    assert.deepEqual([before, after], [
      { smtp_host: 'relay.example.test', smtp_port: 2525, smtp_secure: true, smtp_user: 'mailer', smtp_password_set: true, smtp_from: 'Kadratis <noreply@example.test>' },
      { smtp_host: null, smtp_port: null, smtp_secure: null, smtp_user: null, smtp_password_set: false, smtp_from: null },
    ]);
    const audit = JSON.stringify([before, after]);
    assert.ok(!audit.includes(PASSWORD) && !/length|_len/.test(audit), 'no secret and no length in the audit');
  } finally {
    await dataSource.query(`DELETE FROM installation_email_settings`);
    Features.EMAIL_ENABLED = enabledBefore;
    restore();
  }
}

/** A Resend key stored under another encryption key cannot be read: the page still removes it. */
async function testUnreadableResendKeyRemoved(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant' });
  const { service } = services();
  const runner = await begin(seeded.tenantId);
  try {
    const context = { manager: runner.manager, userId: seeded.userId };
    await service.update('email', { provider: 'resend', resend_api_key: RESEND_KEY }, context);
    process.env.SETTINGS_ENCRYPTION_SECRET = `${SECRET}-another`;
    const unreadable = await service.getState('email', runner.manager);
    assert.deepEqual(
      [(unreadable.settings.resend_api_key as any).has_value, (unreadable.settings.resend_api_key as any).stored_unreadable],
      [false, true],
    );
    await service.update('email', { resend_api_key: null }, context);
    const [row] = await runner.query(`SELECT resend_api_key_encrypted AS cipher FROM installation_email_settings`);
    assert.equal(row.cipher, null, 'the unreadable key is removed: no cipher text left for the former encryption key');
    const entries = await auditEntries(runner, seeded.tenantId);
    assert.deepEqual([entries.at(-1).before_json, entries.at(-1).after_json], [{ resend_api_key_set: true }, { resend_api_key_set: false }]);
  } finally {
    process.env.SETTINGS_ENCRYPTION_SECRET = SECRET;
    restore();
    await finish(runner, 'rollback');
  }
}

async function testWithoutEncryptionKey(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant', SETTINGS_ENCRYPTION_SECRET: undefined, AI_SETTINGS_ENCRYPTION_SECRET: undefined });
  const { service } = services();
  const runner = await begin(seeded.tenantId);
  try {
    const context = { manager: runner.manager, userId: seeded.userId };
    const state = await service.getState('email', runner.manager);
    assert.equal(state.encryption_available, false);
    const refused = await refusal(service.update('email', { provider: 'smtp', smtp_host: 'h.test', smtp_from: 'f@h.test', smtp_user: 'u', smtp_password: 'p' }, context));
    assert.deepEqual([refused.code, refused.setting], ['settings_encryption_unavailable', 'smtp_password']);
    const relay = await service.update('email', { provider: 'smtp', smtp_host: 'h.test', smtp_from: 'f@h.test' }, context);
    assert.equal((relay.settings.smtp_host as any).value, 'h.test', 'a relay without a password is stored without a key');
  } finally {
    restore();
    await finish(runner, 'rollback');
  }
}

async function testMissingKeyWarningWithSmtpPasswordOnly() {
  const [{ n: platformRows }] = await dataSource.query(`SELECT count(*)::int AS n FROM platform_ai_config`);
  const [{ n: aiRows }] = await dataSource.query(`SELECT count(*)::int AS n FROM installation_ai_settings WHERE web_search_api_key_encrypted IS NOT NULL`);
  if (platformRows > 0 || aiRows > 0) {
    console.log('skip - the start-up warning: other secrets are stored on this database');
    return;
  }
  const warn = (singleTenant: boolean) => missingEncryptionSecretWarning(dataSource, { singleTenant, tenantSlug: 'no-such-workspace', env: {} });
  assert.equal(await warn(true), null, 'nothing stored');
  await dataSource.query(`INSERT INTO installation_email_settings (smtp_password_encrypted) VALUES ('v1:a:b:c')`);
  try {
    assert.ok((await warn(true))?.startsWith('[SECRETS] SETTINGS_ENCRYPTION_SECRET is not set while encrypted secrets are stored'), 'on-premise');
    assert.ok(await warn(false), 'in the cloud');
  } finally {
    await dataSource.query(`DELETE FROM installation_email_settings`);
  }
}

// ---- Test ------------------------------------------------------------------------------------

type RouteContext = { runner: QueryRunner; ctx: any; req: any };

async function routeContext(seeded: Seeded, userId = seeded.userId): Promise<RouteContext> {
  const runner = await begin(seeded.tenantId);
  return { runner, ctx: { tenantId: seeded.tenantId, userId, manager: runner.manager }, req: { queryRunner: runner } };
}

function controller(service: InstallationSettingsService, email = new EmailService()) {
  return new InstallationSettingsController(service, new BraveSearchService(), email);
}

async function testRoute(service: InstallationSettingsService, body: unknown, seeded: Seeded, options: { userId?: string; email?: EmailService } = {}) {
  const { ctx, req, runner } = await routeContext(seeded, options.userId);
  let result;
  try {
    result = await controller(service, options.email).testEmail(body as any, ctx, req);
  } catch (error) {
    // A refusal before the send: the request pipeline rolls the transaction back.
    await finish(runner, 'rollback');
    throw error;
  }
  assert.equal(runner.isReleased, true, 'the request transaction is committed and given back before the send');
  return result;
}

async function storeSmtp(service: InstallationSettingsService, seeded: Seeded) {
  const writer = await begin(seeded.tenantId);
  await service.update('email', {
    provider: 'smtp', smtp_host: 'stored.example.test', smtp_port: 2525, smtp_secure: null, smtp_user: 'mailer', smtp_password: PASSWORD, smtp_from: 'Stored <s@example.test>',
  }, { manager: writer.manager, userId: seeded.userId });
  await finish(writer, 'commit');
}

async function testTheTest(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant' });
  const { service } = services();
  Logger.overrideLogger(captureLogger);
  try {
    await dataSource.query(`DELETE FROM installation_email_settings`);
    const auditBefore = await auditCount(seeded.tenantId);

    // The values typed on the screen, saved nowhere; a typed password works without being kept.
    const typed = await testRoute(service, { provider: 'smtp', smtp_host: 'typed.example.test', smtp_port: 25, smtp_from: 'Typed <t@example.test>' }, seeded);
    assert.equal(typed.ok, true);
    assert.ok(!Number.isNaN(Date.parse(typed.tested_at)), 'dated');
    assert.deepEqual(Object.keys(typed).sort(), ['ok', 'redirected', 'tested_at']);
    assert.equal(typed.redirected, false, 'no EMAIL_OVERRIDE: to the person who asks');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].via, 'smtp typed.example.test:25 secure=false auth=- timeouts=5000/5000/10000', 'a transport of its own, with short waits');
    assert.equal(sent[0].to, seeded.email, 'to the person who asks');
    assert.equal(sent[0].subject, "Message d'essai de Kadratis", 'in their language');
    assert.equal((await dataSource.query(`SELECT count(*)::int AS n FROM installation_email_settings`))[0].n, 0, 'nothing stored');

    // The values stored, without a body.
    await storeSmtp(service, seeded);
    sent.length = 0;
    assert.equal((await testRoute(service, undefined, seeded)).ok, true);
    assert.equal(sent[0].via, `smtp stored.example.test:2525 secure=false auth=mailer/${PASSWORD} timeouts=5000/5000/10000`);

    // Another server than the stored password's: refused before anything leaves.
    sent.length = 0;
    const moved = await refusal(testRoute(service, { smtp_host: 'elsewhere.example.test' }, seeded));
    assert.deepEqual([moved.code, moved.setting], ['email_smtp_password_required', 'smtp_password']);
    assert.equal(sent.length, 0);
    // A password typed alone: refused too, its server is not in the body.
    const alone = await refusal(testRoute(service, { smtp_password: 'typed-alone' }, seeded));
    assert.deepEqual([alone.code, alone.setting], ['installation_setting_destination_required', 'smtp_password']);
    assert.equal(sent.length, 0);
    // With the password typed again, the new server is tested.
    assert.equal((await testRoute(service, { smtp_host: 'elsewhere.example.test', smtp_port: 2525, smtp_secure: null, smtp_password: 'typed-again' }, seeded)).ok, true);
    assert.equal(sent[0].via, 'smtp elsewhere.example.test:2525 secure=false auth=mailer/typed-again timeouts=5000/5000/10000');

    // An address on a reserved .example domain: nothing leaves.
    sent.length = 0;
    const example = await testRoute(service, undefined, seeded, { userId: seeded.exampleUserId });
    assert.deepEqual([example.ok, example.code], [false, 'email_test_recipient_not_real']);
    assert.equal(sent.length, 0);

    // EMAIL_OVERRIDE applies as to any send.
    const restoreOverride = withEnv({ EMAIL_OVERRIDE: 'override@kadratis.test' });
    try {
      await testRoute(service, undefined, seeded, { email: new EmailService() });
    } finally {
      restoreOverride();
    }
    assert.equal(JSON.stringify(sent[0].to), JSON.stringify(['override@kadratis.test']));
    assert.equal(sent[0].subject, `[To: ${seeded.email}] Message d'essai de Kadratis`);

    // A group the file sets: the file's values, the body left out.
    sent.length = 0;
    const restoreFile = withEnv({ SMTP_HOST: 'file.example.test', SMTP_FROM: 'File <f@example.test>' });
    try {
      assert.equal((await testRoute(service, { smtp_host: 'typed.example.test', smtp_port: 26, provider: 'resend' }, seeded)).ok, true);
    } finally {
      restoreFile();
    }
    assert.equal(sent[0].via, 'smtp file.example.test:587 secure=false auth=- timeouts=5000/5000/10000');

    // Nothing to send with: said, nothing leaves.
    const incomplete = await testRoute(service, { provider: 'resend' }, seeded);
    assert.deepEqual([incomplete.ok, incomplete.code], [false, 'email_test_incomplete']);

    // Each failure has its code; the answer and the log carry no message of the provider.
    const cases: Array<[Record<string, unknown>, Record<string, unknown>, string]> = [
      [{}, { code: 'EDNS', originalCode: 'ENOTFOUND' }, 'email_test_host_not_found'],
      [{}, { code: 'ESOCKET', originalCode: 'ECONNREFUSED' }, 'email_test_connection_refused'],
      [{}, { code: 'ETIMEDOUT' }, 'email_test_timeout'],
      [{}, { code: 'ESOCKET', originalCode: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, 'email_test_certificate_rejected'],
      [{}, { code: 'EAUTH', responseCode: 535, response: '535 5.7.8 mailer@relay.internal rejected', command: 'AUTH PLAIN' }, 'email_test_auth_rejected'],
      [{}, { code: 'EENVELOPE', responseCode: 553, response: '553 sender s@example.test refused', command: 'MAIL FROM' }, 'email_test_sender_rejected'],
      [{}, { code: 'EMESSAGE', responseCode: 554 }, 'email_test_failed'],
      [{ provider: 'resend', resend_api_key: RESEND_KEY }, { code: 'invalid_api_key', responseCode: 401 }, 'email_test_resend_key_rejected'],
      [{ provider: 'resend', resend_api_key: RESEND_KEY }, { code: 'validation_error', responseCode: 403 }, 'email_test_resend_domain_not_verified'],
      [{ provider: 'resend', resend_api_key: RESEND_KEY }, { code: 'rate_limit_exceeded', responseCode: 429 }, 'email_test_resend_rate_limited'],
      [{ provider: 'resend', resend_api_key: RESEND_KEY }, { code: 'application_error', responseCode: 500 }, 'email_test_failed'],
    ];
    for (const [body, fail, code] of cases) {
      logged.length = 0;
      next = { fail };
      const result = await testRoute(service, body, seeded);
      next = {};
      assert.deepEqual(result, { ok: false, code, tested_at: result.tested_at }, code);
      const said = JSON.stringify(result) + logged.join('\n');
      for (const leak of ['relay.internal', '10.20.30.40', 'mailer', 's@example.test', 'acme.test', 'not verified', '5.7.8', '553 sender', 'Invalid login', PASSWORD, RESEND_KEY]) {
        assert.ok(!said.includes(leak), `${code}: "${leak}" in ${said}`);
      }
      assert.ok(logged.some((line) => line.startsWith(`Email test failed: ${code}`)), `${code}: the log says the code`);
    }
    assert.ok(cases.every(([, , code]) => (EMAIL_TEST_CODES as readonly string[]).includes(code)));

    // The deadline: a server that never answers.
    next = { hang: true };
    const { resolveForTest } = { resolveForTest: (body: unknown) => service.resolveForTest('email', body, dataSource.manager) };
    const late = await new EmailService().sendTest(await resolveForTest({}), { email: seeded.email }, 50);
    next = {};
    assert.deepEqual([late.ok, late.code], [false, 'email_test_timeout']);

    const auditAfter = await auditCount(seeded.tenantId);
    assert.equal(auditAfter, auditBefore + 1, 'the tests wrote no audit entry (one: the stored settings)');
  } finally {
    next = {};
    Logger.overrideLogger(false);
    restore();
    await dataSource.query(`DELETE FROM installation_email_settings`);
  }
}

/** A Test of Resend is not refused for an SMTP server left without a sender (a value the migration cleared). */
async function testResendTestBesideABrokenSmtpServer(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant' });
  const { service } = services();
  try {
    await dataSource.query(`DELETE FROM installation_email_settings`);
    await dataSource.query(`INSERT INTO installation_email_settings (provider, smtp_host) VALUES ('smtp', 'mail.example.test')`);
    sent.length = 0;
    const result = await testRoute(service, { provider: 'resend', resend_api_key: RESEND_KEY }, seeded);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(sent[0].via, 'resend Kadratis <no-reply@kadratis.com>');
    // Testing the SMTP server itself still says what it lacks.
    const smtp = await refusal(testRoute(service, {}, seeded));
    assert.deepEqual([smtp.code, smtp.setting], ['email_smtp_from_required', 'smtp_from']);
  } finally {
    restore();
    await dataSource.query(`DELETE FROM installation_email_settings`);
  }
}

async function testCloudTest(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'multi-tenant', RESEND_API_KEY: 'file-key', RESEND_FROM_EMAIL: 'Kadratis <mail@kadratis.test>' });
  const { service } = services();
  try {
    sent.length = 0;
    const unknown = await refusal(testRoute(service, { smtp_host: 'h' }, seeded));
    assert.equal(unknown.code, 'installation_setting_unknown', 'no SMTP in the cloud');
    assert.equal((await testRoute(service, { resend_api_key: 'typed' }, seeded)).ok, true, 'the file sets Resend: the typed key is left out');
    assert.equal(sent[0].via, 'resend Kadratis <mail@kadratis.test>');
  } finally {
    restore();
  }
}

async function testSixthTestRefusedBeforeSending(seeded: Seeded) {
  const restore = withEnv({ DEPLOYMENT_MODE: 'single-tenant', RATE_LIMIT_ENABLED: 'true' });
  const { service } = services();
  const storage = new ThrottlerStorageService();
  try {
    const guard = new UserRateLimitGuard([{ ttl: 60_000, limit: 10 }], storage, new Reflector());
    await guard.onModuleInit();
    const pass = () => guard.canActivate({
      getHandler: () => InstallationSettingsController.prototype.testEmail,
      getClass: () => InstallationSettingsController,
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({ ip: '10.0.0.1', headers: {}, tenant: { id: seeded.tenantId }, user: { sub: seeded.userId } }),
        getResponse: () => ({ header: () => undefined }),
      }),
    } as any);
    sent.length = 0;
    const body = { provider: 'smtp', smtp_host: 'typed.example.test', smtp_from: 'T <t@example.test>' };
    for (let attempt = 1; attempt <= RATE_LIMITS.emailTest.limit; attempt += 1) {
      assert.equal(await pass(), true, `test ${attempt}`);
      await testRoute(service, body, seeded);
    }
    assert.equal(sent.length, 5);
    await assert.rejects(() => pass(), ThrottlerException, 'the sixth: 429');
    assert.equal(sent.length, 5, 'nothing more left');
    assert.deepEqual(RATE_LIMITS.emailTest, { limit: 5, ttl: 10 * 60_000 });
  } finally {
    storage.onApplicationShutdown();
    restore();
  }
}

async function testRefusedOutsideTheOperator() {
  const guard = new InstallationAdminGuard({} as any);
  const original = Features.SINGLE_TENANT;
  const request = (req: Record<string, unknown>) => ({ switchToHttp: () => ({ getRequest: () => req }) }) as any;
  const code = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      assert.ok(error instanceof ForbiddenException, String(error));
      return (error.getResponse() as { code?: string }).code;
    }
    assert.fail('expected a refusal');
  };
  try {
    (Features as any).SINGLE_TENANT = false;
    assert.equal(await code(guard.canActivate(request({ user: { sub: 'u' }, isPlatformHost: false }))), 'platform_admin_required', 'cloud: a workspace host');
    (Features as any).SINGLE_TENANT = true;
    const member = {
      manager: {
        getRepository: (entity: unknown) => (entity as { name?: string })?.name === 'User'
          ? { findOne: async () => ({ id: 'u', status: 'enabled', role: { role_name: 'Contributor' } }) }
          : { find: async () => [] },
      },
    };
    assert.equal(await code(guard.canActivate(request({ user: { sub: 'u' }, queryRunner: member }))), 'administrator_required', 'on-premise: not an Administrator');
  } finally {
    (Features as any).SINGLE_TENANT = original;
  }
}

function testRouteShapeAndGuards() {
  const handler = InstallationSettingsController.prototype.testEmail;
  assert.equal(Reflect.getMetadata(PATH_METADATA, handler), 'email/test');
  assert.equal(Reflect.getMetadata(METHOD_METADATA, handler), RequestMethod.POST);
  assert.equal(Reflect.getMetadata(HTTP_CODE_METADATA, handler), 200);
  const classGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, InstallationSettingsController) ?? [];
  assert.deepEqual(classGuards, [JwtAuthGuard, InstallationAdminGuard], 'signed in, the operator of the installation only');
  assert.ok((Reflect.getMetadata(GUARDS_METADATA, handler) ?? []).includes(UserRateLimitGuard), 'limited per user');
  assert.equal(Reflect.getMetadata('THROTTLER:LIMITdefault', handler), RATE_LIMITS.emailTest.limit);
  assert.equal(Reflect.getMetadata('THROTTLER:TTLdefault', handler), RATE_LIMITS.emailTest.ttl);
  for (const [name, path, method] of [['getEmail', 'email', RequestMethod.GET], ['updateEmail', 'email', RequestMethod.PATCH]] as const) {
    const route = (InstallationSettingsController.prototype as any)[name];
    assert.deepEqual([Reflect.getMetadata(PATH_METADATA, route), Reflect.getMetadata(METHOD_METADATA, route)], [path, method], name);
  }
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
    sent.length = 0;
  }
  assert.deepEqual(failures, [], 'every test passes');
}

async function run() {
  assertThrowawayDatabase(SPEC);
  const restore = withEnv(Object.fromEntries(ENV_NAMES.map((name) => [name, undefined])));
  process.env.SETTINGS_ENCRYPTION_SECRET = SECRET;
  await dataSource.initialize();
  let seeded: Seeded | null = null;
  let original: Record<string, unknown> | null = null;
  try {
    await assertThrowawayConnection(dataSource, SPEC);
    [original] = await dataSource.query(`SELECT * FROM installation_email_settings`);
    await dataSource.query(`DELETE FROM installation_email_settings`);
    seeded = await seed();
    const s = seeded;
    await each([
      ['the migration', testMigration],
      ['writes and their audit entry', () => testWritesAndAudit(s)],
      ['an unreadable password leaves with its server', () => testUnreadablePasswordLeavesWithItsServer(s)],
      ['a new password comes with its server', () => testNewPasswordComesWithItsServer(s)],
      ['without an encryption key', () => testWithoutEncryptionKey(s)],
      ['the start-up warning with an SMTP password only', testMissingKeyWarningWithSmtpPasswordOnly],
      ['the route and its guards', testRouteShapeAndGuards],
      ['refused outside the operator of the installation', testRefusedOutsideTheOperator],
      ['Test', () => testTheTest(s)],
      ['Test of Resend beside a broken SMTP server', () => testResendTestBesideABrokenSmtpServer(s)],
      ['Test in the cloud', () => testCloudTest(s)],
      ['the sixth test of ten minutes', () => testSixthTestRefusedBeforeSending(s)],
      ['removing the Resend key and the SMTP server', () => testRemoval(s)],
      ['an unreadable Resend key is removed', () => testUnreadableResendKeyRemoved(s)],
    ]);
  } finally {
    await dataSource.query(`DELETE FROM installation_email_settings`).catch(() => undefined);
    if (original) {
      const columns = Object.keys(original);
      await dataSource.query(
        `INSERT INTO installation_email_settings (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
        columns.map((column) => original![column]),
      );
    }
    if (seeded) await remove(seeded);
    await dataSource.destroy();
    restore();
  }
  console.log(`${SPEC}: ok`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
