import { Body, Controller, Post, BadRequestException, Get, Req, Res, UnauthorizedException, UseGuards, Logger } from '@nestjs/common';
import { Throttle, ThrottlerException } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { UsersService } from '../users/users.service';
import { PermissionsService, RESOURCES } from '../permissions/permissions.service';
import { BillingService } from '../billing/billing.service';
import { subscriptionSummaryFor } from '../billing/subscription-summary-view';
import * as jwt from 'jsonwebtoken';
import { EmailService, isExampleRecipient, maskEmailAddresses } from '../email/email.service';
import { resolveAppBaseUrl } from '../common/url';
import { clientAddress } from '../common/client-address';
import { assertRequestOriginAllowed } from '../common/cors-policy';
import { Features } from '../config/features';
import { throwFeatureDisabled } from '../common/feature-gates';
import { isPlatformAdmin } from './platform-admin.util';
import { FxIngestionService } from '../currency/fx-ingestion.service';
import { DataSource, EntityManager } from 'typeorm';
import { withTenant } from '../common/tenant-runner';
import { SkipTenantTransaction } from '../common/skip-tenant-transaction.decorator';
import { PROVISIONING_PURPOSE } from './access-token.util';
import { getProvisioningSecret } from './token-secret.util';
import { getPasswordResetTtl } from './password-reset.util';
import { linkTtlMinutes } from './token-ttl.util';
import { PROVISIONING_TOKEN_ALGORITHMS } from './jwt-algorithms';
import { TenantsService } from '../tenants/tenants.service';
import { UserRole } from '../users/user-role.entity';
import { RateLimitGuard, TenantRateLimitGuard, UserRateLimitGuard } from '../common/rate-limit.guard';
import { RATE_LIMITS } from '../common/rate-limit';
import { SecurityEventsService } from '../audit/security-events.service';
import { AuthEvent, AuthEventReason } from '../audit/security-events';
import { NeverRejects } from '../common/never-rejects';
import { authRefusalOf } from './auth-refused.exception';
import { LoginAttemptLimit } from './login-attempt-limit';
import { PASSWORD_MIN_LENGTH } from './password-rules';
import { CurrentPasswordRefusedException } from './auth.service';
import { RefreshSessionRateLimitGuard } from './refresh-session-limit';
import { Response } from 'express';
import { dataAccessAvailability } from '../data-access/data-access-availability';
import { readDataAccessProfile } from '../data-access/data-access-profile';
import {
  clearRefreshTokenCookie,
  isSecureRequest,
  refreshTokenOf,
  setRefreshTokenCookie,
} from './auth-cookie.util';

/** The spaces a paste or a phone keyboard leaves around an address do not make it invalid. */
const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class LoginDto {
  @Transform(trimmed)
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

class PasswordResetRequestDto {
  @Transform(trimmed)
  @IsEmail()
  email!: string;
}

class CompletePasswordResetDto {
  @IsString()
  token!: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  password!: string;
}

/** The rule and the comparison are checked before the current password (AuthService.changeOwnPassword). */
class ChangePasswordDto {
  @IsString()
  current_password!: string;

  @IsString()
  new_password!: string;
}

class RefreshTokenDto {
  @IsOptional()
  @IsString()
  refresh_token?: string;
}

class LogoutDto {
  @IsOptional()
  @IsString()
  refresh_token?: string;
}

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_expires_in?: number;
};

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly perms: PermissionsService,
    private readonly billing: BillingService,
    private readonly emails: EmailService,
    private readonly fxIngestion: FxIngestionService,
    private readonly dataSource: DataSource,
    private readonly tenants: TenantsService,
    private readonly securityEvents: SecurityEventsService,
    private readonly loginAttempts: LoginAttemptLimit,
  ) {}

  /**
   * Records a sign-in or session event in the request's tenant (security-events.ts), on a
   * connection of its own and without waiting for it: the response stays the same, whether
   * the write succeeds or not.
   */
  private recordAuthEvent(req: any, event: AuthEvent, tenantId: string | null | undefined = req?.tenant?.id) {
    void this.securityEvents.recordAuthEvent(tenantId, event, req);
  }

  /** Records `action` for a refused request, with its reason and account; other errors are not events. */
  private recordRefusal(req: any, action: AuthEvent['action'], error: unknown) {
    const refusal = authRefusalOf(error);
    if (refusal) this.recordAuthEvent(req, { action, reason: refusal.reason, userId: refusal.userId });
  }

  /**
   * Runs `fn` in a transaction of its own in the request's tenant, committed before the answer. Its
   * routes carry `@SkipTenantTransaction()`: this is their only connection (a second one taken while
   * the request holds the first can wait for ever on a full pool), and what they write apart (the
   * events, the counts, a refused session closed) does not depend on the outcome of the request.
   */
  private async runInRequestTenant<T>(
    req: any,
    fn: (manager?: EntityManager) => Promise<T>,
  ): Promise<T> {
    const tenantId = req?.tenant?.id;
    if (tenantId) {
      return withTenant(this.dataSource, tenantId, fn);
    }

    const runner = req?.queryRunner;
    const manager = runner && !runner.isReleased ? runner.manager : undefined;
    return fn(manager);
  }

  @Post('login')
  @SkipTenantTransaction()
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.authLogin })
  async login(@Body() body: LoginDto, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    if (!body?.email || !body?.password) throw new BadRequestException({ code: 'MISSING_CREDENTIALS', message: 'email and password are required' });
    // Before the password check and without reading the account: a known and an unknown
    // account get the same answer (login-attempt-limit.ts). The attempts refused during a block
    // are not recorded: the event is written once, when the block starts (below).
    const attempt = await this.loginAttempts.begin(req, body.email);
    if (attempt.blocked) {
      res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
      throw new ThrottlerException();
    }
    let signedIn: { userId: string; tokens: Awaited<ReturnType<AuthService['signTokens']>> };
    try {
      signedIn = await this.runInRequestTenant(req, async (manager) => {
        const user = await this.auth.validateUser(body.email, body.password, manager);
        await this.users.touchLastLogin(user.id, { manager });
        void this.fxIngestion.maybeRefreshOnLogin((user as any)?.tenant_id);
        const tokens = await this.auth.signTokens(
          { id: user.id, email: user.email, role: user.role, tenant_id: (user as any)?.tenant_id },
          manager,
        );
        return { userId: user.id, tokens };
      });
    } catch (error) {
      // After the rollback of the sign-in transaction: the event is written apart from it.
      this.recordRefusal(req, 'login_failed', error);
      if (authRefusalOf(error)) {
        if (await this.loginAttempts.refused(attempt)) {
          this.recordAuthEvent(req, { action: 'login_failed', reason: 'too_many_attempts' });
        }
      } else {
        // Not a decision on the password (server error, database unavailable): it does not count.
        await this.loginAttempts.withdraw(attempt);
      }
      throw error;
    }
    await this.loginAttempts.succeeded(attempt);
    this.recordAuthEvent(req, { action: 'login', userId: signedIn.userId });
    setRefreshTokenCookie(res, signedIn.tokens.refresh_token, signedIn.tokens.refresh_expires_in, isSecureRequest(req));
    return this.toTokenResponse(signedIn.tokens);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async me(@Req() req: any) {
    const sub = req?.user?.sub as string | undefined;
    if (!sub) throw new BadRequestException({ code: 'INVALID_TOKEN', message: 'Invalid token' });
    const manager: EntityManager | undefined = req?.queryRunner?.manager;
    const user = await this.users.findById(sub, { manager });
    if (!user) throw new BadRequestException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    if (user.status !== 'enabled') {
      // A still-valid access token must not keep serving a disabled account.
      throw new UnauthorizedException({ code: 'USER_DISABLED', message: 'User disabled' });
    }
    const tenantId = req?.tenant?.id;
    const tenant = tenantId ? await this.tenants.findById(tenantId, { manager }) : null;
    const tenantAuth = tenant
      ? { sso_provider: tenant.sso_provider ?? 'none', sso_enabled: !!tenant.sso_enabled }
      : { sso_provider: 'none', sso_enabled: false };

    // Load all roles for this user (multi-role support)
    const userRolesRepo = (manager ?? this.dataSource.manager).getRepository(UserRole);
    const userRoles = await userRolesRepo.find({
      where: { user_id: user.id },
      relations: ['role'],
    });

    // Get all role IDs (include legacy role_id for backwards compatibility)
    const roleIds = new Set<string>();
    if (user.role_id) roleIds.add(user.role_id);
    for (const ur of userRoles) roleIds.add(ur.role_id);
    const roleIdArray = Array.from(roleIds);

    // Check if user has Administrator role (any of their roles)
    const roleNames = userRoles.map(ur => ur.role?.role_name?.toLowerCase() ?? '');
    if (user.role?.role_name) roleNames.push(user.role.role_name.toLowerCase());
    const isGlobalAdmin = roleNames.includes('administrator');

    // Compute effective permissions using union logic across all roles
    const permissions: Record<string, 'reader' | 'contributor' | 'member' | 'admin'> = {};
    if (isGlobalAdmin) {
      for (const r of RESOURCES) permissions[r] = 'admin';
    } else {
      const map = await this.perms.listForRoles(roleIdArray, { manager });
      for (const r of RESOURCES) {
        const lv = map.get(r);
        if (lv) permissions[r] = lv;
      }
    }
    const isBillingAdmin = isGlobalAdmin || permissions['billing'] === 'admin';
    const isPlatform = req?.isPlatformHost === true
      && isPlatformAdmin({ email: user.email, role: { role_name: user.role?.role_name ?? null } });

    // Every user reads the subscription status (trial and freeze banners); the payment details
    // only with a billing permission.
    const subscription = subscriptionSummaryFor(await this.billing.getSubscriptionSummary({ manager }), permissions['billing']);

    // Build roles array for profile (all assigned roles)
    const roles = userRoles
      .filter(ur => ur.role)
      .map(ur => ({
        id: ur.role_id,
        name: ur.role!.role_name,
      }));
    // Include legacy role if not already in list
    if (user.role && !roles.some(r => r.id === user.role_id)) {
      roles.unshift({ id: user.role_id, name: user.role.role_name });
    }

    const profile = {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      job_title: user.job_title,
      business_phone: user.business_phone,
      mobile_phone: user.mobile_phone,
      locale: user.locale,
      status: user.status,
      role: user.role?.role_name ?? null, // Primary role name (backwards compat)
      roles, // All assigned roles
      external_auth_provider: user.external_auth_provider ?? null,
      // Whether the person has a password of their own (the Security tab); never the hash.
      has_password: await this.users.hasPassword(user.id, { manager }),
    };
    // Data-scoped access (spec §6.7): availability, mode, nodes and covered modules.
    const dataAccess = await readDataAccessProfile(
      manager ?? this.dataSource.manager,
      user.id,
      await dataAccessAvailability(this.dataSource, manager),
    );

    return {
      profile,
      claims: {
        isGlobalAdmin,
        isBillingAdmin,
        isPlatformAdmin: isPlatform,
        permissions,
      },
      subscription,
      tenantAuth,
      dataAccess,
    };
  }

  @Post('exchange-provisioning-token')
  @SkipTenantTransaction()
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.authProvisioningExchange })
  async exchangeProvisioningToken(@Body() body: { token?: string }, @Req() req: any) {
    const t = body?.token;
    if (!t) throw new BadRequestException({ code: 'TOKEN_REQUIRED', message: 'token is required' });
    // Dedicated `PROVISIONING_TOKEN_SECRET` when configured, otherwise `JWT_SECRET` — the issuer
    // lives outside this repository and cannot compute a derived key. The key can be shared
    // because `JwtAuthGuard` accepts only the access-token purpose and refuses the `provision`
    // marker.
    const secret = getProvisioningSecret();
    let payload: any;
    try {
      payload = jwt.verify(t, secret, { algorithms: [...PROVISIONING_TOKEN_ALGORITHMS] });
    } catch {
      // The tenant named in an unverified token is not trusted: only the host's tenant gets the event.
      this.recordAuthEvent(req, { action: 'login_failed', reason: 'invalid_token' });
      throw new BadRequestException({ code: 'TOKEN_EXPIRED', message: 'invalid or expired token' });
    }
    if (!payload || payload.purpose !== PROVISIONING_PURPOSE || !payload.tenant_id || !payload.email) {
      this.recordAuthEvent(req, { action: 'login_failed', reason: 'invalid_token' });
      throw new BadRequestException('invalid token payload');
    }
    const tenantId = payload.tenant_id as string;
    const user = await withTenant(this.dataSource, tenantId, async (manager) => {
      return this.users.findByEmail(payload.email, { manager });
    });
    if (!user) {
      this.recordAuthEvent(req, { action: 'login_failed', reason: 'unknown_user' }, tenantId);
      throw new BadRequestException('user not found');
    }
    this.recordAuthEvent(req, { action: 'login', userId: user.id, reason: 'provisioning' }, tenantId);
    return this.auth.signToken({ id: user.id, email: user.email, role: user.role, tenant_id: tenantId });
  }

  @Post('password-reset/request')
  @SkipTenantTransaction()
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.authPasswordResetRequest })
  async requestPasswordReset(@Body() body: PasswordResetRequestDto, @Req() req: any) {
    if (!Features.EMAIL_ENABLED) throwFeatureDisabled('email');
    // The link base comes from the configuration and is checked before the account lookup:
    // without it every address gets the same answer.
    const baseUrl = resolveAppBaseUrl(req);
    const user = await this.runInRequestTenant(req, (manager) => this.users.findByEmail(body.email, { manager }));
    if (!user) {
      this.recordAuthEvent(req, { action: 'password_reset_requested', reason: 'unknown_user' });
      return { ok: true };
    }
    // Externally managed accounts (Entra) have no local password. Silent ok:
    // this endpoint is unauthenticated and must not leak the account type.
    if (user.external_auth_provider) {
      this.recordAuthEvent(req, { action: 'password_reset_requested', reason: 'external_account', userId: user.id });
      return { ok: true };
    }

    // Not awaited: the answer and its timing are the same for every address, whether the
    // link is issued and the e-mail goes out or not.
    void this.deliverPasswordReset({
      tenantId: req?.tenant?.id,
      user: { id: user.id, email: user.email, tenant_id: user.tenant_id },
      // The event's address and agent, read now: the request is answered before the send ends.
      requestDetails: { ip: clientAddress(req), headers: { 'user-agent': req?.headers?.['user-agent'] } },
      baseUrl,
      // The address stored on the account, never the one typed: only its owner gets the link.
      to: user.email,
      firstName: user.first_name ?? null,
      // `getEmailStrings` / `resolveEmailLocale` treat null and undefined identically.
      locale: user.locale ?? undefined,
    });
    return { ok: true };
  }

  /**
   * Issues a password reset link and e-mails it, then records the `password_reset_requested`
   * event. When nothing goes out (the link cannot be saved, the send fails, or the address is on
   * a reserved `.example` domain, which EmailService never writes to), the event carries the
   * reason `email_not_sent`; a failure is also an error line with the transport and the error
   * code, without the link, the token or any e-mail address. Runs after the response, on
   * connections of its own in the request's tenant (no entity manager of the request), and
   * never rejects.
   */
  @NeverRejects()
  private async deliverPasswordReset(input: {
    tenantId: string | null | undefined;
    user: { id: string; email: string; tenant_id?: string };
    requestDetails: { ip: unknown; headers: Record<string, unknown> };
    baseUrl: string;
    to: string;
    firstName: string | null;
    locale: string | undefined;
  }): Promise<void> {
    let reason: AuthEventReason | null = null;
    let token: string | null = null;
    let resetUrl: string | null = null;
    let step = 'link not created';
    try {
      const tenantId = input.tenantId;
      // Read once: the link and the e-mail state the same duration.
      const lifetime = getPasswordResetTtl();
      token = tenantId
        ? await withTenant(this.dataSource, tenantId, (manager) => this.auth.createPasswordResetToken(input.user, manager, lifetime))
        : await this.auth.createPasswordResetToken(input.user, undefined, lifetime);
      resetUrl = `${input.baseUrl.replace(/\/$/, '')}/reset-password#token=${encodeURIComponent(token)}`;
      step = 'e-mail not sent';
      if (isExampleRecipient(input.to)) reason = 'email_not_sent';
      await this.emails.sendPasswordResetEmail({
        to: input.to,
        resetUrl,
        expiresInMinutes: linkTtlMinutes(lifetime),
        firstName: input.firstName,
        tenantId,
        locale: input.locale,
      });
    } catch (error) {
      reason = 'email_not_sent';
      const failure = (error ?? {}) as { code?: unknown; responseCode?: unknown; message?: unknown };
      let message = String(typeof failure.message === 'string' ? failure.message : error);
      if (resetUrl) message = message.split(resetUrl).join('[link]');
      if (token) message = message.split(token).join('[token]').split(encodeURIComponent(token)).join('[token]');
      const details = [
        `tenant ${input.tenantId ?? 'none'}`,
        `user ${input.user.id}`,
        ...(step === 'e-mail not sent' ? [`transport ${this.emails.transportName ?? 'unknown'}`] : []),
        `code ${typeof failure.code === 'string' && failure.code ? failure.code : 'none'}`,
        ...(typeof failure.responseCode === 'number' ? [`response ${failure.responseCode}`] : []),
      ].join(', ');
      this.logger.error(`Password reset ${step} (${details}): ${maskEmailAddresses(message)}`);
    }
    await this.securityEvents.recordAuthEvent(
      input.tenantId,
      { action: 'password_reset_requested', userId: input.user.id, reason },
      input.requestDetails,
    );
  }

  @Post('password-reset/complete')
  @SkipTenantTransaction()
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.authPasswordResetComplete })
  async completePasswordReset(@Body() body: CompletePasswordResetDto, @Req() req: any) {
    const user = await this.runInRequestTenant(req, (manager) => this.auth.resetPasswordWithToken(body.token, body.password, { manager }));
    // The sign-in block of the account goes with its old password (login-attempt-limit.ts).
    await this.loginAttempts.passwordReset(req?.tenant?.id, user.email);
    this.recordAuthEvent(req, { action: 'password_reset_completed', userId: user.id });
    return { ok: true };
  }

  /**
   * The person signed in changes their own password, whether e-mail is set up or not. Answers
   * `{ ok: true, session_kept }`: `session_kept` is false when the request carried no running
   * session of this person, and then every session of the person is closed. Refusals: 400
   * `CURRENT_PASSWORD_INVALID`, `PASSWORD_TOO_SHORT`, `PASSWORD_UNCHANGED`; 429 after five refused
   * current passwords within 15 minutes (password-change-attempt-limit.ts), for 15 minutes, the
   * sign-in staying open. A change cancels the person's pending reset and invitation links, and
   * clears the sign-in blocks of the account.
   */
  @Post('change-password')
  @SkipTenantTransaction()
  @UseGuards(JwtAuthGuard, UserRateLimitGuard)
  @Throttle({ default: RATE_LIMITS.authPasswordChange })
  async changePassword(@Body() body: ChangePasswordDto, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    // Same origin rule as CORS, before the cookie is read (common/cors-policy.ts).
    assertRequestOriginAllowed(req);
    const userId = req?.user?.sub as string | undefined;
    const tenantId = req?.tenant?.id as string | undefined;
    if (!userId || !tenantId) throw new BadRequestException({ code: 'INVALID_TOKEN', message: 'Invalid token' });
    const attempt = await this.loginAttempts.passwordChanges.begin(tenantId, userId);
    if (attempt.blocked) {
      res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
      throw new ThrottlerException();
    }
    let changed: Awaited<ReturnType<AuthService['changeOwnPassword']>>;
    try {
      // A transaction of its own, committed here: the counter, the sign-in block and the event
      // below follow a change that is stored, never one whose commit failed.
      changed = await this.runInRequestTenant(req, (manager) => this.auth.changeOwnPassword(
        {
          userId,
          tenantId,
          currentPassword: body.current_password,
          newPassword: body.new_password,
          refreshToken: this.resolveRefreshToken(req) ?? null,
        },
        manager,
      ));
    } catch (error) {
      // After the rollback of the change's transaction: the events are written apart from it.
      if (error instanceof CurrentPasswordRefusedException) {
        this.recordAuthEvent(req, { action: 'password_change_failed', reason: error.reason, userId });
        if (await this.loginAttempts.passwordChanges.refused(attempt)) {
          this.recordAuthEvent(req, { action: 'password_change_failed', reason: 'too_many_attempts', userId });
        }
      } else {
        await this.loginAttempts.passwordChanges.withdraw(attempt);
      }
      throw error;
    }
    await this.loginAttempts.passwordChanges.succeeded(attempt);
    // The sign-in block of the account goes with its old password (login-attempt-limit.ts).
    await this.loginAttempts.passwordReset(tenantId, changed.email);
    // Not awaited, as every event of this controller: the answer does not depend on the write,
    // which never rejects (SecurityEventsService.recordAuthEvent).
    this.recordAuthEvent(req, { action: 'password_changed', userId });
    return { ok: true, session_kept: changed.sessionKept };
  }

  @Post('refresh')
  @SkipTenantTransaction()
  // Per refresh token first (auth/refresh-session-limit.ts): a renewal it refuses does not count
  // against the address, so a client that loops does not block its neighbours. Then per client
  // address and tenant (two organisations behind one NAT or VPN do not share a budget).
  @UseGuards(RefreshSessionRateLimitGuard, TenantRateLimitGuard)
  @Throttle({ default: RATE_LIMITS.authRefresh })
  async refreshToken(@Body() body: RefreshTokenDto, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    // Same origin rule as CORS, before the cookie is read (common/cors-policy.ts).
    assertRequestOriginAllowed(req);
    const refreshToken = this.resolveRefreshToken(req, body);
    if (!refreshToken) throw new BadRequestException('refresh_token is required');
    let refreshed: Awaited<ReturnType<AuthService['refreshAccessToken']>>;
    try {
      refreshed = await this.runInRequestTenant(req, (manager) => this.auth.refreshAccessToken(refreshToken, req?.tenant?.id, manager));
    } catch (error) {
      this.recordRefusal(req, 'refresh_denied', error);
      // The refusal rolled back the removal of the session: closed here, in a transaction of its own.
      const reason = authRefusalOf(error)?.reason;
      if (reason === 'expired' || reason === 'disabled') {
        await this.runInRequestTenant(req, (manager) => this.auth.revokeToken(refreshToken, req?.tenant?.id, manager))
          .catch((failure) => this.logger.warn(`Refused session not closed: ${failure instanceof Error ? failure.message : failure}`));
      }
      throw error;
    }
    setRefreshTokenCookie(res, refreshToken, refreshed.refresh_expires_in, isSecureRequest(req));
    return refreshed;
  }

  @Post('logout')
  @SkipTenantTransaction()
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.authLogout })
  async logout(@Body() body: LogoutDto, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    // Same origin rule as CORS, before the cookie is cleared or the token revoked.
    assertRequestOriginAllowed(req);
    const refreshToken = this.resolveRefreshToken(req, body);
    clearRefreshTokenCookie(res, isSecureRequest(req));
    if (refreshToken) {
      const userId = await this.runInRequestTenant(req, (manager) => this.auth.revokeToken(refreshToken, req?.tenant?.id, manager));
      // A sign-out that closed a session; one without a session changes nothing and is not an event.
      if (userId) this.recordAuthEvent(req, { action: 'logout', userId });
    }
    return { ok: true };
  }

  private resolveRefreshToken(req: any, body?: { refresh_token?: string }): string | undefined {
    return refreshTokenOf(req, body);
  }

  private toTokenResponse(tokens: TokenResponse & { refresh_token?: string }): TokenResponse {
    return {
      access_token: tokens.access_token,
      expires_in: tokens.expires_in,
      refresh_expires_in: tokens.refresh_expires_in,
    };
  }

}
