import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { DataSource, QueryRunner } from 'typeorm';
import { AuthService } from '../../auth/auth.service';
import { linkConfirmationHash } from '../../auth/entra-link-confirmation';
import { PasswordResetToken } from '../../auth/password-reset-token.entity';
import { RefreshToken } from '../../auth/refresh-token.entity';
import { caught, inRequest, req, type Seed, type UserKey, withSeededWorkspace } from './person-create.fixture';

// @database-spec
// A password link opens the account of the address it was sent to. `PATCH /users/:id` with another
// address cancels the person's pending links in the same transaction, and a link that names a former
// address is refused by itself. The same address in another case is the same address: links stay.
// An account taken out of `enabled` (a `PATCH`, the disabling of the list, a row of the people file)
// keeps no session, and its former sessions stay closed once it is enabled again.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'person-update-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const PASSWORD = 'Next-password-2026!';

function authOf(users: any, runner: QueryRunner) {
  return new AuthService(users.svc, runner.manager.getRepository(RefreshToken), runner.manager.getRepository(PasswordResetToken));
}

/** A link as the application sends it to the address the person has now. */
async function sendLink(auth: AuthService, runner: QueryRunner, s: Seed, who: UserKey) {
  const [{ email }] = await runner.query(`SELECT email FROM users WHERE id = $1`, [s.users[who]]);
  return auth.createPasswordResetToken({ id: s.users[who], email, tenant_id: s.tenantId }, runner.manager);
}

async function pendingLinks(runner: QueryRunner, userId: string): Promise<number> {
  return (await runner.query(`SELECT count(*)::int AS count FROM password_reset_tokens WHERE user_id = $1 AND used_at IS NULL`, [userId]))[0].count;
}

async function sessions(runner: QueryRunner, userId: string): Promise<number> {
  return (await runner.query(`SELECT count(*)::int AS count FROM refresh_tokens WHERE user_id = $1`, [userId]))[0].count;
}

async function testAnotherAddressCancelsTheLinks(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const auth = authOf(users, runner);
    const link = await sendLink(auth, runner, s, 'invited');
    const otherLink = await sendLink(auth, runner, s, 'enabled');
    // A Microsoft link confirmation is not a password link.
    await runner.query(
      `INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')`,
      [s.tenantId, s.users.invited, linkConfirmationHash('spec-confirmation')],
    );
    await users.update(s.users.invited, { email: s.email('corrected') }, req(runner, s, 'admin'));
    assert.equal(await pendingLinks(runner, s.users.invited), 1, 'the password link is cancelled, the confirmation stays');
    const refused = await caught(auth.resetPasswordWithToken(link, PASSWORD, { manager: runner.manager }));
    assert.match(String((refused as Error)?.message), /invalid or expired token/);

    // The link sent to the new address works, and enables the account; another person's link too.
    const next = await sendLink(auth, runner, s, 'invited');
    assert.equal((await auth.resetPasswordWithToken(next, PASSWORD, { manager: runner.manager })).email, s.email('corrected'));
    const [row] = await runner.query(`SELECT status, password_hash IS NOT NULL AS has_password FROM users WHERE id = $1`, [s.users.invited]);
    assert.deepEqual(row, { status: 'enabled', has_password: true });
    await auth.resetPasswordWithToken(otherLink, PASSWORD, { manager: runner.manager });
  });
}

async function testLinkOfAFormerAddressIsRefusedByItself(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const auth = authOf(users, runner);
    const link = await sendLink(auth, runner, s, 'enabled');
    // The address changes without the links being cancelled: the link alone tells.
    await runner.query(`UPDATE users SET email = $2 WHERE id = $1`, [s.users.enabled, s.email('moved')]);
    assert.equal(await pendingLinks(runner, s.users.enabled), 1);
    const refused = await caught(auth.resetPasswordWithToken(link, PASSWORD, { manager: runner.manager }));
    assert.match(String((refused as Error)?.message), /invalid or expired token/);
    const [row] = await runner.query(`SELECT password_hash FROM users WHERE id = $1`, [s.users.enabled]);
    assert.equal(row.password_hash, null, 'no password set');
  });
}

async function testAnotherCaseKeepsTheLinks(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const auth = authOf(users, runner);
    const link = await sendLink(auth, runner, s, 'enabled');
    await users.update(s.users.enabled, { email: s.email('enabled').toUpperCase(), first_name: 'Ann' }, req(runner, s, 'admin'));
    assert.equal(await pendingLinks(runner, s.users.enabled), 1, 'the link stays');
    await auth.resetPasswordWithToken(link, PASSWORD, { manager: runner.manager });
    // A change of another field keeps them as well.
    await sendLink(auth, runner, s, 'enabled');
    await users.update(s.users.enabled, { first_name: 'Anna' }, req(runner, s, 'admin'));
    assert.equal(await pendingLinks(runner, s.users.enabled), 1);
  });
}

async function testAccountNoLongerEnabledKeepsNoSession(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const auth = authOf(users, runner);
    for (const who of ['enabled', 'ua'] as const) {
      await auth.signTokens({ id: s.users[who], email: s.email(who), tenant_id: s.tenantId }, runner.manager);
    }
    await users.update(s.users.enabled, { first_name: 'Ann', status: 'enabled' }, req(runner, s, 'admin'));
    assert.equal(await sessions(runner, s.users.enabled), 1, 'an account that stays enabled keeps its session');
    await users.update(s.users.enabled, { status: 'disabled' }, req(runner, s, 'admin'));
    assert.equal(await sessions(runner, s.users.enabled), 0, 'its sessions are closed');
    assert.equal(await sessions(runner, s.users.ua), 1, 'the sessions of the others stay');
  });
}

async function testImportThatDisablesClosesTheSessions(users: any, dataSource: DataSource, s: Seed) {
  await inRequest(dataSource, s, async (runner) => {
    const auth = authOf(users, runner);
    const load = async (row: string, dryRun = false) => {
      const [header, values] = row.split('|');
      const file = { buffer: Buffer.from(`${header}\n${values}\n`, 'utf8'), originalname: 'users.csv' };
      const result = await users.svc.importCsv({ file, dryRun, userId: s.users.admin }, { manager: runner.manager });
      assert.equal(result.ok, true, JSON.stringify(result.errors));
      assert.equal(result.updated, 1);
    };
    const session = await auth.signTokens({ id: s.users.enabled, email: s.email('enabled'), tenant_id: s.tenantId }, runner.manager);
    await auth.signTokens({ id: s.users.ua, email: s.email('ua'), tenant_id: s.tenantId }, runner.manager);
    await load(`email,first_name|${s.email('enabled')},Ann`);
    await load(`email,first_name,status|${s.email('enabled')},Anna,enabled`);
    await load(`email,status|${s.email('enabled')},disabled`, true);
    assert.equal(await sessions(runner, s.users.enabled), 1, 'a row that leaves the status, and a check, close nothing');

    await load(`email,status|${s.email('enabled')},disabled`);
    assert.equal(await sessions(runner, s.users.ua), 1, 'the sessions of the others stay');
    await load(`email,status|${s.email('enabled')},enabled`);
    const refused = await caught(auth.refreshAccessToken(session.refresh_token, s.tenantId, runner.manager));
    assert.match(String((refused as Error)?.message), /Invalid refresh token/, 'the former session, once the account is enabled again');
  });
}

/** The three ways to disable an account close its sessions by workspace and person. */
async function testSessionsAreClosedInTheWorkspace(users: any, dataSource: DataSource, s: Seed) {
  const file = { buffer: Buffer.from(`email,status\n${s.email('enabled')},disabled\n`, 'utf8'), originalname: 'users.csv' };
  const ways: Array<[string, (runner: QueryRunner) => Promise<unknown>]> = [
    ['PATCH', (runner) => users.update(s.users.enabled, { status: 'disabled' }, req(runner, s, 'admin'))],
    ['disableUser', (runner) => users.svc.disableUser(s.users.enabled, s.users.admin, { manager: runner.manager })],
    ['import', (runner) => users.svc.importCsv({ file, dryRun: false, userId: s.users.admin }, { manager: runner.manager })],
  ];
  const seen: Record<string, unknown> = {};
  for (const [label, disable] of ways) {
    await inRequest(dataSource, s, async (runner) => {
      const deletes: Array<{ byTenant: boolean; params: unknown[] }> = [];
      const query = runner.query.bind(runner);
      (runner as any).query = (sql: string, params?: any[], structured?: any) => {
        if (/DELETE FROM "?refresh_tokens/.test(sql)) deletes.push({ byTenant: /"?tenant_id"? = \$/.test(sql), params: [...(params ?? [])].sort() });
        return query(sql, params, structured);
      };
      await disable(runner);
      seen[label] = deletes;
    });
  }
  const once = [{ byTenant: true, params: [s.tenantId, s.users.enabled].sort() }];
  assert.deepEqual(seen, { PATCH: once, disableUser: once, import: once });
}

withSeededWorkspace('person-update-links-sessions.integration.spec', async (users, dataSource, s) => {
  const failures: string[] = [];
  for (const test of [
    testAnotherAddressCancelsTheLinks,
    testLinkOfAFormerAddressIsRefusedByItself,
    testAnotherCaseKeepsTheLinks,
    testAccountNoLongerEnabledKeepsNoSession,
    testImportThatDisablesClosesTheSessions,
    testSessionsAreClosedInTheWorkspace,
  ]) {
    try {
      await test(users, dataSource, s);
    } catch (error) {
      failures.push(`${test.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  assert.deepEqual(failures, []);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
