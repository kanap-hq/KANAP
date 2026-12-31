import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, IsNull } from 'typeorm';
import { UsersService } from '../users/users.service';
import * as argon2 from 'argon2';
import * as jwt from 'jsonwebtoken';
import * as crypto from 'crypto';
import { createPasswordResetToken as buildPasswordResetToken, getPasswordResetTtl } from './password-reset.util';
import { ACCESS_TOKEN_PURPOSE, PASSWORD_RESET_PURPOSE } from './access-token.util';
import { getPasswordResetSecret } from './token-secret.util';
import { ISSUED_TOKEN_ALGORITHM, ISSUED_TOKEN_ALGORITHMS } from './jwt-algorithms';
import { DEFAULT_ACCESS_TOKEN_TTL, parseDurationSec } from './token-ttl.util';
import { sessionIdleSeconds } from '../installation/security-installation-settings';
import { RefreshToken } from './refresh-token.entity';
import { PasswordResetToken } from './password-reset-token.entity';
import { isDevelopmentEnv, requireJwtSecret } from '../common/env';
import { AuthRefusedException } from './auth-refused.exception';
import { passwordFollowsRule } from './password-rules';
import { lockPeople } from '../roles/role-grant-ceiling';
import type { AuthEventReason } from '../audit/security-events';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Access-token claims. `purpose` is the explicit type marker `JwtAuthGuard` requires (RFC 8725
 * §3.12): reset tokens and every other family signed by this application are refused as access
 * tokens.
 */
export function buildAccessTokenPayload(user: { id: string; email: string; role?: any; tenant_id?: string | null }) {
  return {
    purpose: ACCESS_TOKEN_PURPOSE,
    sub: user.id,
    email: user.email,
    role: user.role,
    tenant_id: user.tenant_id ?? null,
  };
}

// Response bodies of a refused sign-in, a fresh object per refusal.
const invalidCredentials = () => ({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' });
const userDisabled = () => ({ code: 'USER_DISABLED', message: 'User disabled' });

/**
 * The hash a sign-in checks the password against when the account has none (unknown address, no
 * local password): the hash of a random value nobody kept, with the parameters of the account
 * hashes (`argon2.hash(..., { type: argon2.argon2id })`, users.service.ts). The check costs the
 * same as for a real account, so the time of a refusal does not tell whether the account exists;
 * its result is never used.
 */
export const FIXED_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$V5LNDp12AiVieMN+ulsB0w$GD7GrvNK44bSx+DBIZDW7iWFBj63NFiIFRow90TNJhs';

/** The one answer to a password link that cannot be used: it never says whether the link or the account existed. */
function passwordLinkRefused(): BadRequestException {
  return new BadRequestException({ code: 'PASSWORD_LINK_INVALID', message: 'invalid or expired token' });
}

/**
 * A change of one's own password refused on its current password: 400 `CURRENT_PASSWORD_INVALID`
 * for the client, whether the password is wrong or the account has none; `reason` only goes to the
 * security log.
 */
export class CurrentPasswordRefusedException extends BadRequestException {
  constructor(readonly reason: Extract<AuthEventReason, 'bad_password' | 'no_password'>) {
    super({ code: 'CURRENT_PASSWORD_INVALID', message: 'The current password is not correct.' });
  }
}

function bindTenantId(tenantId: string | null | undefined): string {
  return tenantId ?? '';
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepo: Repository<RefreshToken>,
    @InjectRepository(PasswordResetToken)
    private readonly passwordResetTokenRepo: Repository<PasswordResetToken>,
  ) {}

  /** argon2's password check (a field, so a spec can watch its calls). */
  private verifyPasswordHash: (hash: string, password: string) => Promise<boolean> = (hash, password) =>
    argon2.verify(hash, password);

  /**
   * Whether `password` matches `hash`. Without a hash, the same check runs against
   * FIXED_PASSWORD_HASH and the answer is no: every refusal costs one argon2 check.
   */
  private async passwordMatches(hash: string | null, password: string): Promise<boolean> {
    try {
      const matches = await this.verifyPasswordHash(hash ?? FIXED_PASSWORD_HASH, password);
      return hash !== null && matches === true;
    } catch {
      return false;
    }
  }

  /**
   * The account `email` names, when `password` is its password and it may sign in. A refusal is an
   * `AuthRefusedException`: the same 401 for the client, the reason and the account for the
   * security log. An unknown address and an account without a local password (single sign-on,
   * invitation not accepted) go through the same argon2 check as a wrong password.
   */
  async validateUser(email: string, password: string, manager?: import('typeorm').EntityManager) {
    if (!password || typeof password !== 'string') throw new AuthRefusedException(invalidCredentials(), 'bad_password');
    const user = await this.users.findByEmailForSignIn(email, { manager });
    const hash = typeof user?.password_hash === 'string' && user.password_hash ? user.password_hash : null;
    const ok = await this.passwordMatches(hash, password);
    if (!user) throw new AuthRefusedException(invalidCredentials(), 'unknown_user');
    if (!hash) throw new AuthRefusedException(invalidCredentials(), 'no_password', user.id);
    if (isDevelopmentEnv()) {
      // eslint-disable-next-line no-console
      console.log('login attempt', {
        email,
        hasHash: !!user.password_hash,
        hashType: typeof user.password_hash,
        passType: typeof password,
      });
    }
    if (!ok) throw new AuthRefusedException(invalidCredentials(), 'bad_password', user.id);
    // The account read again under its row lock, held until the caller's transaction ends: a
    // password changed or reset, or an account disabled, after the check above is seen here, and
    // one that starts now waits for the session the caller writes, then closes it.
    const current = await this.users.lockForSignIn(user, { manager });
    if (!current || current.password_hash !== hash) throw new AuthRefusedException(invalidCredentials(), 'bad_password', user.id);
    if (current.status !== 'enabled') throw new AuthRefusedException(userDisabled(), 'disabled', user.id);
    if (!user.role) throw new AuthRefusedException(userDisabled(), 'not_allowed', user.id);
    const roleName = (user.role.role_name ?? '').toLowerCase();
    const isSystemRole = !!user.role.is_system;
    const canLogin = roleName === 'administrator' || !isSystemRole;
    if (!canLogin) throw new AuthRefusedException(userDisabled(), 'not_allowed', user.id);
    return user;
  }

  /**
   * Sign both access token and refresh token for a user.
   * Access token: short-lived (default 15m)
   * Refresh token: the inactivity before sign-out, with sliding expiration (default 4h, an
   * installation setting read at each sign-in and refresh)
   */
  async signTokens(
    user: { id: string; email: string; role?: any; tenant_id?: string | null },
    manager?: import('typeorm').EntityManager,
  ): Promise<{ access_token: string; refresh_token: string; expires_in: number; refresh_expires_in: number }> {
    const secret = requireJwtSecret();
    const accessTtl = process.env.JWT_ACCESS_TOKEN_TTL || DEFAULT_ACCESS_TOKEN_TTL;

    const accessExpiresInSec = parseDurationSec(accessTtl);
    const refreshExpiresInSec = sessionIdleSeconds();
    const refreshExpiresInMs = refreshExpiresInSec * 1000;

    // Sign access token
    const payload = buildAccessTokenPayload(user);
    const accessToken = jwt.sign(payload, secret, { algorithm: ISSUED_TOKEN_ALGORITHM, expiresIn: accessExpiresInSec });

    // Generate refresh token (random bytes)
    const refreshTokenRaw = crypto.randomBytes(32).toString('hex');
    const refreshTokenHash = hashToken(refreshTokenRaw);

    // Store refresh token in database
    const repo = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepo;
    const refreshTokenEntity = repo.create({
      user_id: user.id,
      token_hash: refreshTokenHash,
      expires_at: new Date(Date.now() + refreshExpiresInMs),
      tenant_id: bindTenantId(user.tenant_id),
    });
    await repo.save(refreshTokenEntity);

    return {
      access_token: accessToken,
      refresh_token: refreshTokenRaw,
      expires_in: accessExpiresInSec,
      refresh_expires_in: refreshExpiresInSec,
    };
  }

  /**
   * Legacy method for backwards compatibility (e.g., provisioning token exchange)
   */
  signToken(user: { id: string; email: string; role?: any; tenant_id?: string | null }) {
    const secret = requireJwtSecret();
    const accessTtl = process.env.JWT_ACCESS_TOKEN_TTL || DEFAULT_ACCESS_TOKEN_TTL;
    const accessExpiresInSec = parseDurationSec(accessTtl);
    const payload = buildAccessTokenPayload(user);
    const token = jwt.sign(payload, secret, { algorithm: ISSUED_TOKEN_ALGORITHM, expiresIn: accessExpiresInSec });
    return { access_token: token };
  }

  /**
   * Refresh an access token using a valid refresh token.
   * Extends the refresh token's expiration (sliding window).
   */
  async refreshAccessToken(
    refreshToken: string,
    tenantId: string | null | undefined,
    manager?: import('typeorm').EntityManager,
  ): Promise<{ access_token: string; expires_in: number; refresh_expires_in: number }> {
    const tokenHash = hashToken(refreshToken);
    const repo = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepo;

    const storedToken = await repo.findOne({
      where: { token_hash: tokenHash, tenant_id: bindTenantId(tenantId) },
      relations: ['user', 'user.role'],
    });

    if (!storedToken) {
      throw new AuthRefusedException('Invalid refresh token', 'invalid_token');
    }

    if (storedToken.expires_at < new Date()) {
      // Token expired, delete it
      await repo.delete({ id: storedToken.id });
      throw new AuthRefusedException('Refresh token expired', 'expired', storedToken.user_id ?? null);
    }

    const user = storedToken.user;
    if (!user) {
      throw new AuthRefusedException('User not found', 'unknown_user');
    }
    if (user.status !== 'enabled') {
      // A disabled user must not be able to mint new access tokens.
      await repo.delete({ id: storedToken.id });
      throw new AuthRefusedException(userDisabled(), 'disabled', user.id);
    }

    // Extend refresh token expiration (sliding window), by the inactivity that applies now.
    const refreshExpiresInSec = sessionIdleSeconds();
    const refreshExpiresInMs = refreshExpiresInSec * 1000;
    // An update of the row read above, never a save: a session closed meanwhile (a password changed
    // or reset, an account disabled) is not written back, and the renewal is refused.
    const renewed = await repo.update(
      { id: storedToken.id, tenant_id: bindTenantId(tenantId) },
      { expires_at: new Date(Date.now() + refreshExpiresInMs) },
    );
    if (!renewed.affected) {
      throw new AuthRefusedException('Invalid refresh token', 'invalid_token', user.id);
    }

    // Generate new access token
    const secret = requireJwtSecret();
    const accessTtl = process.env.JWT_ACCESS_TOKEN_TTL || DEFAULT_ACCESS_TOKEN_TTL;
    const accessExpiresInSec = parseDurationSec(accessTtl);

    const payload = buildAccessTokenPayload({
      id: user.id,
      email: user.email,
      role: user.role,
      tenant_id: storedToken.tenant_id,
    });
    const accessToken = jwt.sign(payload, secret, { algorithm: ISSUED_TOKEN_ALGORITHM, expiresIn: accessExpiresInSec });

    return {
      access_token: accessToken,
      expires_in: accessExpiresInSec,
      refresh_expires_in: refreshExpiresInSec,
    };
  }

  /**
   * Revoke a specific refresh token (logout from one device). Returns the account of the session
   * it closed, or null when no session of the tenant had this token.
   */
  async revokeToken(
    refreshToken: string,
    tenantId: string | null | undefined,
    manager?: import('typeorm').EntityManager,
  ): Promise<string | null> {
    const tokenHash = hashToken(refreshToken);
    const repo = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepo;
    // One statement: two sign-outs of the same session at once cannot both report it closed.
    const result = await repo
      .createQueryBuilder()
      .delete()
      .where('token_hash = :tokenHash AND tenant_id = :tenantId', { tokenHash, tenantId: bindTenantId(tenantId) })
      .returning('user_id')
      .execute();
    const closed = Array.isArray(result.raw) ? result.raw[0] : null;
    return typeof closed?.user_id === 'string' ? closed.user_id : null;
  }

  /**
   * Revoke all refresh tokens for a user (logout from all devices).
   */
  async revokeAllTokens(userId: string, manager?: import('typeorm').EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepo;
    await repo.delete({ user_id: userId });
  }

  /**
   * Changes the password of the person signed in, in the caller's transaction. Checks, in order:
   * the account is enabled (401 `USER_DISABLED`); the rule (400 `PASSWORD_TOO_SHORT`); a new
   * password equal to the current one, compared on the two values typed (400 `PASSWORD_UNCHANGED`);
   * then the current password (the same argon2 check and the same refusal for an account without a
   * password, `CurrentPasswordRefusedException`). The first two read nothing of the account, so
   * their answer says nothing of the current password. An account linked to Microsoft that has a
   * password of its own changes it like any other. Then the hash is set
   * (`UsersService.setOwnPassword`), the person's pending password links are cancelled, and their
   * other sessions are closed (`closeOtherSessions`). The API keys and the MCP connections
   * (`ai_api_keys`) stay.
   */
  async changeOwnPassword(
    input: { userId: string; tenantId: string; currentPassword: string; newPassword: string; refreshToken?: string | null },
    manager?: import('typeorm').EntityManager,
  ): Promise<{ email: string; sessionKept: boolean }> {
    const user = await this.users.findByIdForPasswordChange(input.userId, { manager });
    if (!user || user.status !== 'enabled') throw new UnauthorizedException(userDisabled());
    if (!passwordFollowsRule(input.newPassword)) {
      throw new BadRequestException({ code: 'PASSWORD_TOO_SHORT', message: 'The new password is too short.' });
    }
    if (input.newPassword === input.currentPassword) {
      throw new BadRequestException({ code: 'PASSWORD_UNCHANGED', message: 'The new password is the current one.' });
    }
    const hash = typeof user.password_hash === 'string' && user.password_hash ? user.password_hash : null;
    if (!(await this.passwordMatches(hash, input.currentPassword))) {
      throw new CurrentPasswordRefusedException(hash ? 'bad_password' : 'no_password');
    }
    await this.users.setOwnPassword(user.id, input.newPassword, { manager });
    // A reset or invitation link sent before the change would set another password.
    await this.users.cancelPasswordLinks(user, { manager });
    const sessionKept = await this.closeOtherSessions(user.id, input.tenantId, input.refreshToken ?? null, manager);
    return { email: user.email, sessionKept };
  }

  /**
   * Closes the person's sessions in the tenant except the one of `refreshToken`, when it is a
   * session of this person still running; otherwise every session of the person. True when the
   * session of `refreshToken` was kept. An access token already issued lives until its end
   * (15 minutes at most).
   */
  async closeOtherSessions(
    userId: string,
    tenantId: string,
    refreshToken: string | null,
    manager?: import('typeorm').EntityManager,
  ): Promise<boolean> {
    const query = (sql: string, params: unknown[]) =>
      manager ? manager.query(sql, params) : this.refreshTokenRepo.manager.query(sql, params);
    const tenant = bindTenantId(tenantId);
    const tokenHash = refreshToken ? hashToken(refreshToken) : null;
    const current: unknown[] = tokenHash
      ? await query(
        `SELECT 1 FROM refresh_tokens WHERE tenant_id = $1 AND user_id = $2 AND token_hash = $3 AND expires_at > now()`,
        [tenant, userId, tokenHash],
      )
      : [];
    if (current.length > 0) {
      await query(`DELETE FROM refresh_tokens WHERE tenant_id = $1 AND user_id = $2 AND token_hash <> $3`, [tenant, userId, tokenHash]);
      return true;
    }
    await query(`DELETE FROM refresh_tokens WHERE tenant_id = $1 AND user_id = $2`, [tenant, userId]);
    return false;
  }

  /**
   * Clean up expired refresh tokens (can be run periodically).
   */
  async cleanupExpiredTokens(manager?: import('typeorm').EntityManager): Promise<number> {
    const repo = manager ? manager.getRepository(RefreshToken) : this.refreshTokenRepo;
    const result = await repo.delete({ expires_at: LessThan(new Date()) });
    return result.affected || 0;
  }

  /**
   * A reset link valid `lifetime` seconds: a caller that states the duration in an e-mail reads it
   * once and passes it, so that the link and the e-mail agree. Otherwise the duration that applies.
   */
  async createPasswordResetToken(
    user: { id: string; email: string; tenant_id?: string },
    manager?: import('typeorm').EntityManager,
    lifetime: number = getPasswordResetTtl(),
  ) {
    const jti = crypto.randomBytes(16).toString('hex');
    const token = buildPasswordResetToken(user, jti, lifetime);
    const decoded = jwt.decode(token) as { exp?: number } | null;
    const expiresAt = decoded?.exp ? new Date(decoded.exp * 1000) : new Date(Date.now() + 60 * 60 * 1000);
    const repo = manager ? manager.getRepository(PasswordResetToken) : this.passwordResetTokenRepo;
    await repo.save(repo.create({
      tenant_id: bindTenantId(user.tenant_id),
      user_id: user.id,
      token_hash: hashToken(token),
      expires_at: expiresAt,
      used_at: null,
    }));
    return token;
  }

  /**
   * Whether an account whose main role is Contact was given another role: a person created at a
   * first single sign-on is a Contact, and the roles given afterwards come beside that one.
   */
  private async holdsAnotherRole(user: { id: string; tenant_id: string; role_id: string | null }, manager = this.passwordResetTokenRepo.manager): Promise<boolean> {
    const rows = await manager.query(
      `SELECT 1 FROM user_roles WHERE tenant_id = $1 AND user_id = $2 AND role_id <> $3 LIMIT 1`,
      [user.tenant_id, user.id, user.role_id],
    );
    return rows.length > 0;
  }

  /** Sets the password of the account a reset link names and closes its sessions; returns the account. */
  async resetPasswordWithToken(token: string, nextPassword: string, opts?: { manager?: import('typeorm').EntityManager }): Promise<{ id: string; email: string }> {
    const secret = getPasswordResetSecret();
    let payload: any;
    try {
      payload = jwt.verify(token, secret, { algorithms: [...ISSUED_TOKEN_ALGORITHMS] });
    } catch {
      throw passwordLinkRefused();
    }
    if (!payload || payload.purpose !== PASSWORD_RESET_PURPOSE || typeof payload.sub !== 'string' || typeof payload.jti !== 'string') {
      throw passwordLinkRefused();
    }
    const resetRepo = opts?.manager ? opts.manager.getRepository(PasswordResetToken) : this.passwordResetTokenRepo;
    // The person first, then their links: the order of every writer of both (a change of one's own
    // password, an invitation), so a reset and a change at once run one after the other.
    await lockPeople(opts?.manager ?? this.passwordResetTokenRepo.manager, [payload.sub]);
    const tokenHash = hashToken(token);
    const resetToken = await resetRepo.findOne({
      where: {
        token_hash: tokenHash,
        tenant_id: bindTenantId(payload.tenant_id),
        used_at: IsNull(),
      },
    });
    if (!resetToken || resetToken.expires_at < new Date()) {
      throw passwordLinkRefused();
    }
    const consumed = await resetRepo.update(
      { id: resetToken.id, used_at: IsNull() },
      { used_at: new Date() },
    );
    if (!consumed.affected) {
      throw passwordLinkRefused();
    }
    const user = await this.users.findById(payload.sub, { manager: opts?.manager });
    if (!user) {
      throw passwordLinkRefused();
    }
    // A link opens the account of the address it was sent to: once the account has another address,
    // the link is refused like an expired one. The case of the address does not count.
    if (typeof payload.email !== 'string' || payload.email.toLowerCase() !== (user.email ?? '').toLowerCase()) {
      throw passwordLinkRefused();
    }
    const roleName = (user.role?.role_name ?? '').toLowerCase();
    const isContactRole = roleName === 'contact' && !(await this.holdsAnotherRole(user, opts?.manager));
    // Accounts managed by an external identity provider (Entra) never hold a local
    // password; letting them set one would create a second, unmanaged sign-in path.
    const isExternallyManaged = !!user.external_auth_provider;
    const allowedStatuses = new Set(['enabled', 'invited']);
    if (isContactRole || isExternallyManaged || !allowedStatuses.has(user.status)) {
      throw passwordLinkRefused();
    }
    await this.users.updateUser(user.id, { password: nextPassword }, null, { manager: opts?.manager });
    if (user.status !== 'enabled') {
      await this.users.enableUser(user.id, null, { manager: opts?.manager });
    }
    await this.revokeAllTokens(user.id, opts?.manager);
    return { id: user.id, email: user.email };
  }
}
