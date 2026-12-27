import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import * as crypto from 'crypto';
import * as jwt from 'jsonwebtoken';
import { BadRequestException } from '@nestjs/common';
import { UsersService } from '../users.service';
import { UsersController } from '../users.controller';
import { AuthService } from '../../auth/auth.service';
import { Features } from '../../config/features';
import { getInviteLinkTtl, getPasswordResetTtl } from '../../auth/password-reset.util';
import { LINK_CONFIRMATION_HASH_PREFIX } from '../../auth/entra-link-confirmation';

/**
 * An invitation is a password link valid 7 days (`INVITE_LINK_TTL`), apart from the 1 hour reset
 * link (`PASSWORD_RESET_TTL`). In a workspace with Microsoft Entra sign-in the administrator may
 * invite with Microsoft instead: an e-mail with no link and no password, the account "invited"
 * until its first sign-in. An account already linked to Entra gets no invitation either way.
 */

process.env.JWT_SECRET ??= 'invite-sign-in-spec-secret-of-32-characters';
delete process.env.INVITE_LINK_TTL;
delete process.env.PASSWORD_RESET_TTL;

const DAY_S = 24 * 60 * 60;
const ENTRA_TENANT = { id: 't-1', sso_provider: 'entra', sso_enabled: true, entra_tenant_id: 'entra-1' };
const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

function buildInviteService(opts: {
  user?: Record<string, unknown>;
  tenant?: Record<string, unknown> | null;
  /** The name on the button of the workspace's OpenID Connect server, when people sign in with it. */
  oidcName?: string;
  hasPassword?: boolean;
} = {}) {
  const invitee: any = {
    id: 'u-1', email: 'julie.martin@example.invalid', first_name: 'Julie', last_name: 'Martin',
    tenant_id: 't-1', status: 'disabled', locale: 'fr', role: { role_name: 'Reader' },
    external_auth_provider: null, ...opts.user,
  };
  const admin = { id: 'admin-1', email: 'claire@example.invalid', first_name: 'Claire', last_name: 'Dubois', tenant_id: 't-1' };
  const tokens: any[] = [];
  const saves: any[] = [];
  const passwordMails: any[] = [];
  const microsoftMails: any[] = [];
  const tenant = opts.tenant === undefined ? ENTRA_TENANT : opts.tenant;
  // `query` takes the lock on the person's row (`lockPeople`), and a Microsoft invitation cancels
  // the person's pending password links (the double plays that UPDATE on `tokens`).
  const manager: any = {
    query: async (sql: string, params: any[] = []) => {
      if (/FROM tenant_oidc_settings/.test(sql)) {
        assert.deepEqual(params, ['t-1']);
        return opts.oidcName ? [{ display_name: opts.oidcName }] : [];
      }
      if (/AS has_password/.test(sql)) return [{ has_password: opts.hasPassword === true }];
      if (!/UPDATE password_reset_tokens SET used_at = now\(\)/.test(sql)) return [];
      assert.match(sql, /tenant_id = \$1 AND user_id = \$2 AND used_at IS NULL AND token_hash NOT LIKE \$3/);
      const [tenantId, userId, pattern] = params;
      const prefix = String(pattern).replace(/%$/, '');
      for (const row of tokens) {
        if (row.tenant_id === tenantId && row.user_id === userId && !row.used_at && !String(row.token_hash).startsWith(prefix)) {
          row.used_at = new Date();
        }
      }
      return [];
    },
  };
  const users = {
    manager,
    findOne: async (query: any) => {
      const id = query?.where?.id;
      if (id === invitee.id) return { ...invitee };
      if (id === admin.id) return { ...admin };
      return null;
    },
    save: async (row: any) => { saves.push({ ...row }); return row; },
  };
  const resetTokens = {
    manager,
    create: (row: any) => ({ id: `token-${tokens.length + 1}`, ...row }),
    save: async (row: any) => { tokens.push(row); return row; },
    findOne: async (query: any) => tokens.find((row) => row.token_hash === query?.where?.token_hash && !row.used_at) ?? null,
    update: async (where: any, value: any) => {
      const row = tokens.find((entry) => entry.id === where.id && !entry.used_at);
      if (!row) return { affected: 0 };
      row.used_at = value.used_at;
      return { affected: 1 };
    },
  };
  const tenants = { findOne: async () => (tenant ? { ...tenant } : null) };
  manager.getRepository = (entity: { name?: string }) => {
    if (entity?.name === 'User') return users;
    if (entity?.name === 'Tenant') return tenants;
    return resetTokens;
  };
  const email = {
    sendUserInviteEmail: async (params: any) => { passwordMails.push(params); },
    sendUserMicrosoftInviteEmail: async (params: any) => { microsoftMails.push(params); },
  };
  const service = new UsersService(users as any, {} as any, {} as any, {} as any, {} as any, email as any, { log: async () => undefined } as any);
  return { service, manager, tokens, saves, passwordMails, microsoftMails, resetTokens, invitee };
}

function lifetimeSeconds(token: string): number {
  const decoded = jwt.decode(token) as { exp: number; iat: number };
  return decoded.exp - decoded.iat;
}

async function testPasswordInvitationLastsSevenDays() {
  const { service, manager, tokens, passwordMails, microsoftMails } = buildInviteService();
  const before = Date.now();
  await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager });

  assert.equal(microsoftMails.length, 0);
  assert.equal(passwordMails.length, 1);
  assert.equal(passwordMails[0].expiresInMinutes, 7 * 24 * 60, 'the e-mail states the 7 days');
  assert.equal(passwordMails[0].firstName, 'Julie', 'the e-mail greets the invitee by first name');
  assert.equal(passwordMails[0].inviterName, 'Claire Dubois', 'the e-mail names the inviting administrator');
  const token = decodeURIComponent(passwordMails[0].inviteUrl.split('#token=')[1]);
  assert.equal(lifetimeSeconds(token), 7 * DAY_S);
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].token_hash, hash(token));
  const storedFor = tokens[0].expires_at.getTime() - before;
  assert.ok(Math.abs(storedFor - 7 * DAY_S * 1000) < 60_000, `stored expiry ${storedFor} ms`);

  // The reset link keeps its own hour.
  assert.equal(getPasswordResetTtl(), 3600);
  assert.equal(getInviteLinkTtl(), 7 * DAY_S);
}

async function testInviteLinkTtlSetsTheInvitationOnly() {
  process.env.INVITE_LINK_TTL = '72h';
  try {
    const { service, manager, passwordMails } = buildInviteService();
    await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager });
    assert.equal(passwordMails[0].expiresInMinutes, 72 * 60);
    assert.equal(lifetimeSeconds(decodeURIComponent(passwordMails[0].inviteUrl.split('#token=')[1])), 72 * 60 * 60);
    assert.equal(getPasswordResetTtl(), 3600, 'INVITE_LINK_TTL leaves the reset link alone');
  } finally {
    delete process.env.INVITE_LINK_TTL;
  }
}

/** The link sets the password the day after; a reset link of the same age is refused. */
async function testTheInvitationIsAcceptedAfterTheResetHour() {
  const { service, manager, passwordMails, resetTokens } = buildInviteService({ user: { status: 'disabled' } });
  await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager });
  const inviteToken = decodeURIComponent(passwordMails[0].inviteUrl.split('#token=')[1]);

  const passwordsSet: string[] = [];
  const enabled: string[] = [];
  const accountUsers = {
    findById: async () => ({ id: 'u-1', email: 'julie.martin@example.invalid', tenant_id: 't-1', status: 'invited', role: { role_name: 'Reader' } }),
    updateUser: async (id: string) => { passwordsSet.push(id); return { id }; },
    enableUser: async (id: string) => { enabled.push(id); return { id }; },
  };
  const auth = new AuthService(accountUsers as any, { delete: async () => ({ affected: 0 }) } as any, resetTokens as any);
  const resetToken = await auth.createPasswordResetToken({ id: 'u-1', email: 'julie.martin@example.invalid', tenant_id: 't-1' });
  assert.equal(lifetimeSeconds(resetToken), 60 * 60);

  const realNow = Date.now;
  const tomorrow = realNow() + DAY_S * 1000;
  Date.now = () => tomorrow;
  try {
    await assert.rejects(() => auth.resetPasswordWithToken(resetToken, 'Next-password-2026'), /invalid or expired token/);
    await auth.resetPasswordWithToken(inviteToken, 'Next-password-2026');
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(passwordsSet, ['u-1']);
  assert.deepEqual(enabled, ['u-1'], 'accepting the invitation enables the account');
}

async function testMicrosoftInvitationSendsNoLink() {
  const { service, manager, tokens, saves, passwordMails, microsoftMails } = buildInviteService();
  const result = await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net/', { manager, signIn: 'microsoft' });

  assert.equal(passwordMails.length, 0);
  assert.equal(tokens.length, 0, 'no password link is issued');
  assert.deepEqual(microsoftMails, [{
    to: 'julie.martin@example.invalid',
    signInUrl: 'https://acme.kanap.net',
    firstName: 'Julie',
    inviterName: 'Claire Dubois',
    tenantId: 't-1',
    locale: 'fr',
  }]);
  assert.equal(result.status, 'invited', 'invited until the first sign-in');
  assert.equal(saves.at(-1)?.status, 'invited');
}

/** An account that has a way in keeps it: a password, or a sign-in already made. */
async function testMicrosoftInvitationKeepsAnAccountInUse() {
  for (const opts of [{ hasPassword: true }, { user: { last_login_at: new Date() } }]) {
    const { service, manager, saves, microsoftMails } = buildInviteService({ ...opts, user: { status: 'enabled', ...opts.user } });
    const result = await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager, signIn: 'microsoft' });
    assert.equal(microsoftMails.length, 1);
    assert.equal(result.status, 'enabled');
    assert.equal(saves.length, 0);
  }
}

/** Created enabled (the default) and never used: it waits for its first sign-in, which links it at once. */
async function testProviderInvitationMakesAnUnusedEnabledAccountInvited() {
  for (const signIn of ['microsoft', 'oidc'] as const) {
    const { service, manager, saves } = buildInviteService({ user: { status: 'enabled' }, oidcName: 'Keycloak' });
    const result = await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager, signIn });
    assert.equal(result.status, 'invited');
    assert.equal(saves.at(-1)?.status, 'invited');
  }
  // The password link stays an onboarding mail that leaves the account as it is.
  const { service, manager, saves } = buildInviteService({ user: { status: 'enabled' } });
  assert.equal((await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager })).status, 'enabled');
  assert.equal(saves.length, 0);
}

/**
 * One way in at a time: a Microsoft invitation cancels the password link sent earlier (and a
 * pending reset link, the same kind of row), refused like a used link. The person's Microsoft
 * link confirmation and another person's links stay usable.
 */
async function testMicrosoftInvitationCancelsPendingPasswordLinks() {
  const { service, manager, tokens, passwordMails, microsoftMails, resetTokens } = buildInviteService();
  await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager });
  const inviteToken = decodeURIComponent(passwordMails[0].inviteUrl.split('#token=')[1]);

  const accountUsers = {
    findById: async (id: string) => ({ id, email: id === 'u-1' ? 'julie.martin@example.invalid' : `${id}@example.invalid`, tenant_id: 't-1', status: 'invited', role: { role_name: 'Reader' } }),
    updateUser: async (id: string) => ({ id }),
    enableUser: async (id: string) => ({ id }),
  };
  const auth = new AuthService(accountUsers as any, { delete: async () => ({ affected: 0 }) } as any, resetTokens as any);
  const resetToken = await auth.createPasswordResetToken({ id: 'u-1', email: 'julie.martin@example.invalid', tenant_id: 't-1' });
  const otherToken = await auth.createPasswordResetToken({ id: 'u-2', email: 'u-2@example.invalid', tenant_id: 't-1' });
  const linkConfirmation = resetTokens.create({
    tenant_id: 't-1', user_id: 'u-1', token_hash: `${LINK_CONFIRMATION_HASH_PREFIX}abc`,
    expires_at: new Date(Date.now() + 60_000), used_at: null,
  });
  await resetTokens.save(linkConfirmation);

  await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager, signIn: 'microsoft' });
  assert.equal(microsoftMails.length, 1);

  await assert.rejects(() => auth.resetPasswordWithToken(inviteToken, 'Next-password-2026'), /invalid or expired token/);
  await assert.rejects(() => auth.resetPasswordWithToken(resetToken, 'Next-password-2026'), /invalid or expired token/);
  assert.equal(linkConfirmation.used_at, null, 'the Microsoft link confirmation stays usable');
  await auth.resetPasswordWithToken(otherToken, 'Next-password-2026');
  assert.equal(tokens.filter((row) => row.user_id === 'u-1' && !row.used_at).length, 1);

  // A password invitation sent afterwards works as before.
  await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager });
  const newToken = decodeURIComponent(passwordMails[1].inviteUrl.split('#token=')[1]);
  await auth.resetPasswordWithToken(newToken, 'Next-password-2026');
}

async function testMicrosoftInvitationNeedsEntraSignIn() {
  for (const tenant of [
    { id: 't-1', sso_provider: 'none', sso_enabled: false, entra_tenant_id: null },
    { ...ENTRA_TENANT, sso_enabled: false },
    { ...ENTRA_TENANT, entra_tenant_id: null },
    null,
  ]) {
    const { service, manager, tokens, saves, passwordMails, microsoftMails } = buildInviteService({ tenant });
    await assert.rejects(
      service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager, signIn: 'microsoft' }),
      (err: unknown) => err instanceof BadRequestException
        && /Microsoft sign-in is not set up/.test(err.message)
        && (err.getResponse() as { code?: string }).code === 'MICROSOFT_SIGN_IN_NOT_SET_UP',
    );
    assert.equal(microsoftMails.length + passwordMails.length + tokens.length + saves.length, 0);
  }
}

async function testOidcInvitationNamesTheServer() {
  const { service, manager, tokens, saves, passwordMails, microsoftMails } = buildInviteService({ oidcName: 'Keycloak' });
  await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager, signIn: 'oidc' });
  assert.equal(passwordMails.length + tokens.length, 0, 'no password link is issued');
  assert.equal(microsoftMails.length, 1);
  assert.equal(microsoftMails[0].provider, 'Keycloak');
  assert.equal(saves.at(-1)?.status, 'invited');

  const closed = buildInviteService();
  await assert.rejects(
    closed.service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager: closed.manager, signIn: 'oidc' }),
    (err: unknown) => err instanceof BadRequestException && (err.getResponse() as { code?: string }).code === 'SSO_SIGN_IN_NOT_SET_UP',
  );
  assert.equal(closed.microsoftMails.length + closed.saves.length, 0);

  const linked = buildInviteService({ oidcName: 'Keycloak', user: { external_auth_provider: 'oidc', status: 'enabled' } });
  await assert.rejects(
    linked.service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager: linked.manager, signIn: 'oidc' }),
    /signs in with single sign-on/,
  );
}

async function testAnEntraAccountGetsNoInvitation() {
  for (const signIn of ['password', 'microsoft'] as const) {
    const { service, manager, tokens, saves, passwordMails, microsoftMails } = buildInviteService({
      user: { external_auth_provider: 'entra', status: 'enabled' },
    });
    await assert.rejects(
      service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager, signIn }),
      /signs in with Microsoft Entra/,
    );
    assert.equal(microsoftMails.length + passwordMails.length + tokens.length + saves.length, 0);
  }
}

async function testTheRouteReadsTheChoice() {
  const ENV_KEYS = ['APP_ENV', 'NODE_ENV', 'APP_BASE_URL', 'PUBLIC_APP_URL', 'APP_URL', 'MARKETING_BASE_URL'] as const;
  const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  const savedFeatures = { SINGLE_TENANT: Features.SINGLE_TENANT, EMAIL_ENABLED: Features.EMAIL_ENABLED };
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { APP_ENV: 'production', APP_BASE_URL: 'https://kanap.net' });
  (Features as any).SINGLE_TENANT = false;
  (Features as any).EMAIL_ENABLED = true;
  try {
    const calls: any[] = [];
    const svc = { inviteUser: async (id: string, _actor: string | null, _base: string, opts: any) => { calls.push(opts.signIn); return { id }; } };
    const controller = new UsersController(svc as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const req = { tenant: { slug: 'acme' }, headers: { host: 'acme.kanap.net' }, user: { sub: 'admin-1' } };
    await controller.invite('u-1', req, { sign_in: 'microsoft' });
    await controller.invite('u-1', req, { sign_in: 'password' });
    await controller.invite('u-1', req, undefined);
    assert.deepEqual(calls, ['microsoft', 'password', 'password'], 'no choice is a password link, as before');
    await assert.rejects(controller.invite('u-1', req, { sign_in: 'sms' }), BadRequestException);
    assert.equal(calls.length, 3);
    // Without an application address the route refuses with a code the screen translates.
    delete process.env.APP_BASE_URL;
    await assert.rejects(
      controller.invite('u-1', req, undefined),
      (err: unknown) => err instanceof BadRequestException
        && /application URL is not configured/.test(err.message)
        && (err.getResponse() as { code?: string }).code === 'APP_URL_NOT_CONFIGURED',
    );
    assert.equal(calls.length, 3);
  } finally {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    Object.assign(Features as any, savedFeatures);
  }
}

async function main() {
  await testPasswordInvitationLastsSevenDays();
  await testInviteLinkTtlSetsTheInvitationOnly();
  await testTheInvitationIsAcceptedAfterTheResetHour();
  await testMicrosoftInvitationSendsNoLink();
  await testMicrosoftInvitationKeepsAnAccountInUse();
  await testProviderInvitationMakesAnUnusedEnabledAccountInvited();
  await testMicrosoftInvitationCancelsPendingPasswordLinks();
  await testMicrosoftInvitationNeedsEntraSignIn();
  await testOidcInvitationNamesTheServer();
  await testAnEntraAccountGetsNoInvitation();
  await testTheRouteReadsTheChoice();
  console.log('users.invite-sign-in.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
