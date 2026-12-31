import { BadRequestException, Body, Controller, Get, HttpCode, Logger, Optional, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import type { AuthEvent, AuthEventReason } from '../../audit/security-events';
import { SecurityEventsService } from '../../audit/security-events.service';
import { createRequestCommitThenRun } from '../../common/import-connection';
import { NeverRejects } from '../../common/never-rejects';
import { RATE_LIMITS } from '../../common/rate-limit';
import { RateLimitGuard } from '../../common/rate-limit.guard';
import { SkipTenantTransaction } from '../../common/skip-tenant-transaction.decorator';
import { withTenant } from '../../common/tenant-runner';
import { resolveTenantAppBaseUrl } from '../../common/url';
import { Features } from '../../config/features';
import { EmailService, maskEmailAddresses } from '../../email/email.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { isSecureRequest, setRefreshTokenCookie } from '../auth-cookie.util';
import { AuthService } from '../auth.service';
import { lockTenantConnection } from '../entra-link-confirmation';
import {
  confirmExternalLink,
  deliverLinkConfirmation,
  ExternalProviderCodes,
  openExternalAccount,
  openExternalSession,
  PendingLinkConfirmation,
  requestLinkConfirmation,
} from '../external-accounts';
import { OidcFailure, oidcFailureOf } from './oidc-failure';
import { OidcClaims, OidcPerson, OidcProtocolService, personOf } from './oidc-protocol.service';
import {
  giveHandoff,
  keepJourney,
  OIDC_TEST_STATE_PREFIX,
  OidcJourney,
  signOidcLinkConfirmation,
  takeHandoff,
  takeJourney,
  verifyOidcLinkConfirmation,
} from './oidc-round-trip';
import { OidcConnection, OidcSettingsService } from './oidc-settings.service';

export const OIDC_CODES: ExternalProviderCodes = {
  notAllowed: 'SSO_NOT_ALLOWED',
  linked: 'SSO_ACCOUNT_LINKED',
  needsEmail: 'SSO_LINK_NEEDS_EMAIL',
  linkInvalid: 'SSO_LINK_INVALID',
};

/** The address the server sends people back to, to register there. */
export function oidcRedirectUri(req: any, tenantSlug: string): string {
  return `${resolveTenantAppBaseUrl(req, tenantSlug).replace(/\/$/, '')}/api/auth/oidc/callback`;
}

/**
 * What a refused sign-in says on the sign-in page: what the person, or whoever helps them, can act
 * on. The rest is one code, and the server's log holds the cause.
 */
const SAID_AT_SIGN_IN = new Set<string>([
  ...Object.values(OIDC_CODES), 'SSO_SIGN_IN_NOT_SET_UP',
  'oidc_email_missing', 'oidc_email_invalid', 'oidc_email_unverified', 'oidc_state_invalid', 'oidc_settings_changed',
  'oidc_unreachable', 'oidc_timeout', 'oidc_name_unresolved',
]);

function signInErrorCode(error: unknown): string {
  const code = oidcFailureOf(error)?.code ?? String((error as { message?: unknown } | null)?.message ?? '');
  return SAID_AT_SIGN_IN.has(code) ? code : 'SSO_FAILED';
}

function eventReason(error: unknown): AuthEventReason {
  switch (signInErrorCode(error)) {
    case 'oidc_email_unverified': return 'email_unverified';
    case 'oidc_state_invalid': return 'invalid_state';
    case 'SSO_SIGN_IN_NOT_SET_UP': return 'sso_not_configured';
    case OIDC_CODES.notAllowed: return 'not_allowed';
    default: return 'sso_failed';
  }
}

/** The claims of the protocol itself: nothing an administrator sets or reads. */
const PROTOCOL_CLAIMS = new Set([
  'iss', 'aud', 'exp', 'iat', 'nbf', 'jti', 'nonce', 'typ', 'azp', 'auth_time', 'at_hash', 'c_hash', 's_hash', 'sid', 'session_state', 'acr', 'amr',
]);
const SHOWN_CLAIMS_MAX = 30;
const SHOWN_VALUE_MAX = 120;
/** They travel in one response header, which a proxy accepts up to 4 KB by default. */
const SHOWN_SIZE_MAX = 2000;

/** The fields received, for the test: names and values, bounded, to show and never kept. */
export function shownClaims(claims: OidcClaims): Array<[string, string]> {
  let size = 0;
  return Object.entries(claims)
    .filter(([name]) => !PROTOCOL_CLAIMS.has(name))
    .slice(0, SHOWN_CLAIMS_MAX)
    .map(([name, value]): [string, string] => [name.slice(0, 80), (typeof value === 'string' ? value : JSON.stringify(value) ?? '').slice(0, SHOWN_VALUE_MAX)])
    .filter((claim) => {
      const length = new URLSearchParams({ c: JSON.stringify(claim) }).toString().length;
      if (size + length > SHOWN_SIZE_MAX) return false;
      size += length;
      return true;
    });
}

/** A path of the application, else its home page. */
function pathOf(value: unknown): string {
  return typeof value === 'string' && value.length <= 1000 && /^\/(?![/\\])[^\x00-\x1f\x7f]*$/.test(value) ? value : '/';
}

type LinkConfirmationMail = Parameters<EmailService['sendSsoLinkConfirmationEmail']>[0];

/**
 * Sign-in with the workspace's OpenID Connect server (Keycloak or another one). The accounts
 * follow the rules of external-accounts.ts, as Microsoft sign-in does. The return address is on
 * the workspace's own address, so the browser that comes back is the one that left, which its
 * cookie proves (oidc-round-trip.ts).
 */
@Controller('auth/oidc')
export class OidcController {
  private readonly logger = new Logger(OidcController.name);

  constructor(
    private readonly protocol: OidcProtocolService,
    private readonly settings: OidcSettingsService,
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly securityEvents: SecurityEventsService,
    // Absent where no module provides it: an existing account is then not linked.
    @Optional() private readonly email?: EmailService,
  ) {}

  private workspaceOf(req: any): { id: string; slug: string; base: string } {
    const tenant = req?.tenant;
    if (req?.isPlatformHost || !tenant?.id) throw new BadRequestException('TENANT_REQUIRED');
    return { id: tenant.id, slug: tenant.slug, base: resolveTenantAppBaseUrl(req, tenant.slug).replace(/\/$/, '') };
  }

  /** Gives the request's connection back: the server is called without holding one. */
  private async withoutConnection(req: any): Promise<void> {
    await createRequestCommitThenRun(req)(async () => undefined);
  }

  @Get('login')
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.ssoSignIn })
  async startLogin(@Req() req: any, @Res() res: Response) {
    const workspace = this.workspaceOf(req);
    await this.withoutConnection(req);
    try {
      const connection = await withTenant(this.dataSource, workspace.id, (manager) => this.settings.forSignIn(manager, workspace.id));
      if (!connection) throw new BadRequestException('SSO_SIGN_IN_NOT_SET_UP');
      const { url, roundTrip } = await this.protocol.start(connection.client, oidcRedirectUri(req, workspace.slug));
      keepJourney(req, res, {
        ...roundTrip,
        mode: 'login',
        tenantId: workspace.id,
        revision: connection.revision,
        redirectTo: pathOf(req.query?.redirectTo),
      });
      res.redirect(url);
    } catch (error) {
      this.refuseSignIn(req, res, workspace, error);
    }
  }

  @Get('callback')
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.ssoSignIn })
  async callback(@Req() req: any, @Res() res: Response) {
    const workspace = this.workspaceOf(req);
    await this.withoutConnection(req);
    const journey = takeJourney(req, res, workspace.id);
    if (!journey) {
      if (String(req.query?.state ?? '').startsWith(OIDC_TEST_STATE_PREFIX)) {
        this.answerTest(res, workspace.base, new OidcFailure('oidc_state_invalid'));
        return;
      }
      this.refuseSignIn(req, res, workspace, new OidcFailure('oidc_state_invalid'));
      return;
    }
    const query = String(req.originalUrl ?? req.url ?? '').split('?')[1] ?? '';
    if (journey.mode === 'test') {
      await this.finishTest(res, workspace, journey, query);
      return;
    }
    try {
      const connection = await withTenant(this.dataSource, workspace.id, (manager) => this.settings.forSignIn(manager, workspace.id));
      if (!connection) throw new BadRequestException('SSO_SIGN_IN_NOT_SET_UP');
      if (connection.revision !== journey.revision) throw new OidcFailure('oidc_settings_changed');
      const person = personOf(await this.protocol.finish(connection.client, journey, query), connection.client);
      await this.signIn(req, res, workspace, connection, person, pathOf(journey.redirectTo));
    } catch (error) {
      this.refuseSignIn(req, res, workspace, error);
    }
  }

  /** The person's account, by the common rules, then the page that opens the session. */
  private async signIn(
    req: any,
    res: Response,
    workspace: { id: string; slug: string; base: string },
    connection: OidcConnection,
    person: OidcPerson,
    redirectTo: string,
  ): Promise<void> {
    const pending: { link?: PendingLinkConfirmation<LinkConfirmationMail> } = {};
    const account = await withTenant(this.dataSource, workspace.id, async (manager) => {
      // The settings this sign-in used are still those of the workspace, until the end of the
      // transaction: a change or a disconnect waits for it.
      await lockTenantConnection(manager, workspace.id);
      const current = await this.settings.forSignIn(manager, workspace.id);
      if (!current) throw new BadRequestException('SSO_SIGN_IN_NOT_SET_UP');
      if (current.revision !== connection.revision) throw new OidcFailure('oidc_settings_changed');
      const opened = await openExternalAccount({ users: this.users, audit: this.audit }, manager, {
        tenantId: workspace.id,
        identity: { provider: 'oidc', subject: person.subject, address: person.address },
        codes: OIDC_CODES,
        newAccount: { first_name: person.firstName, last_name: person.lastName },
        waitForOwner: async (local) => {
          pending.link = await this.requestLink(manager, workspace, connection, person, local, req);
        },
      });
      if (!opened) return null;
      const { user } = opened;
      if (user.status !== 'enabled') throw new BadRequestException(OIDC_CODES.notAllowed);
      // The names stay the workspace's to edit: the server only fills an account that has none.
      if (!user.first_name && !user.last_name) {
        user.first_name = person.firstName as any;
        user.last_name = person.lastName as any;
      }
      await manager.getRepository(User).save(user);
      return { id: user.id, created: opened.created };
    });

    if (!account) {
      const link = pending.link as PendingLinkConfirmation<LinkConfirmationMail>;
      void this.deliverLink(link);
      res.redirect(`${workspace.base}/login?ssoNotice=SSO_LINK_SENT#${new URLSearchParams({ to: link.email }).toString()}`);
      return;
    }
    if (account.created) {
      const userName = [person.firstName, person.lastName].filter(Boolean).join(' ') || person.email;
      this.notifications
        .notifySsoUserProvisioned({ userName, userEmail: person.email, tenantId: workspace.id, provider: connection.displayName })
        .catch((err) => this.logger.warn(`SSO provisioning notification failed: ${err?.message || err}`));
    }
    const handoff = giveHandoff(req, res, { tenantId: workspace.id, userId: account.id, redirectTo });
    res.redirect(`${workspace.base}/login/callback#${new URLSearchParams({ handoff, provider: 'oidc' }).toString()}`);
  }

  private requestLink(
    manager: EntityManager,
    workspace: { id: string; base: string },
    connection: OidcConnection,
    person: OidcPerson,
    account: User,
    req: any,
  ) {
    return requestLinkConfirmation<LinkConfirmationMail>(manager, {
      tenantId: workspace.id,
      account,
      codes: OIDC_CODES,
      emailReady: Features.EMAIL_ENABLED && !!this.email,
      req,
      sign: (lifetime) => signOidcLinkConfirmation(
        {
          tenantId: workspace.id,
          userId: account.id,
          email: account.email.trim().toLowerCase(),
          issuer: connection.client.issuer,
          subject: person.subject,
          provider: connection.displayName,
          ...(person.name ? { name: person.name } : {}),
          ...(person.username ? { username: person.username } : {}),
        },
        lifetime,
      ),
      mail: (token, expiresInMinutes) => ({
        to: account.email,
        confirmUrl: `${workspace.base}/login/link-account#${new URLSearchParams({ token }).toString()}`,
        expiresInMinutes,
        provider: connection.displayName,
        identity: { name: person.name, username: person.username },
        requestedAt: new Date(),
        firstName: account.first_name ?? null,
        tenantId: workspace.id,
        locale: account.locale ?? undefined,
      }),
    });
  }

  /** See `deliverLinkConfirmation` (external-accounts.ts): never awaited by the route, never rejects. */
  @NeverRejects()
  private async deliverLink(link: PendingLinkConfirmation<LinkConfirmationMail>): Promise<void> {
    const email = this.email;
    if (!email) return;
    await deliverLinkConfirmation(
      { logger: this.logger, securityEvents: this.securityEvents, providerName: 'OpenID Connect', send: (mail) => email.sendSsoLinkConfirmationEmail(mail) },
      link,
    );
  }

  /** A sign-in that did not go through: back to the sign-in page with a code, recorded, its cause logged. */
  private refuseSignIn(req: any, res: Response, workspace: { id: string; base: string }, error: unknown): void {
    const failure = oidcFailureOf(error);
    const cause = failure ? `${failure.code}${failure.detail ? ` (${failure.detail})` : ''}` : String((error as Error)?.message ?? error);
    // A cause may quote an address: logged without it.
    this.logger.warn(`OpenID Connect sign-in refused (tenant ${workspace.id}): ${maskEmailAddresses(cause)}`);
    void this.recordFailure(req, workspace.id, { action: 'sso_login_failed', reason: eventReason(error) });
    res.redirect(`${workspace.base}/login?${new URLSearchParams({ ssoError: signInErrorCode(error) }).toString()}`);
  }

  /** Records a refused sign-in, in a workspace that has this sign-in only: anyone may call these routes. */
  @NeverRejects()
  private async recordFailure(req: any, tenantId: string, event: AuthEvent): Promise<void> {
    const connected = await withTenant(this.dataSource, tenantId, async (manager) => (await lockTenantConnection(manager, tenantId))?.sso_provider === 'oidc');
    if (connected) await this.securityEvents.recordAuthEvent(tenantId, event, req);
  }

  /**
   * The end of a test: the same checks as a sign-in, up to the person it would open. Creates,
   * links and opens nothing; the result is kept, the fields received only travel to the page.
   */
  private async finishTest(res: Response, workspace: { id: string; base: string }, journey: OidcJourney, query: string): Promise<void> {
    let claims: OidcClaims | null = null;
    let failure: OidcFailure | null = null;
    try {
      const connection = await withTenant(this.dataSource, workspace.id, (manager) => this.settings.connection(manager, workspace.id));
      if (!connection || connection.revision !== journey.revision) throw new OidcFailure('oidc_settings_changed');
      claims = await this.protocol.finish(connection.client, journey, query);
      personOf(claims, connection.client);
    } catch (error) {
      failure = oidcFailureOf(error) ?? new OidcFailure('oidc_failed');
      if (failure.code === 'oidc_failed') this.logger.warn(`OpenID Connect test failed (tenant ${workspace.id}): ${maskEmailAddresses(String((error as Error)?.message ?? error))}`);
    }
    if (failure?.code !== 'oidc_settings_changed') {
      const kept = await withTenant(this.dataSource, workspace.id, (manager) =>
        this.settings.recordTest(manager, workspace.id, journey.userId ?? null, journey.revision, failure));
      if (!kept) failure = new OidcFailure('oidc_settings_changed');
    }
    this.answerTest(res, workspace.base, failure, claims);
  }

  private answerTest(res: Response, base: string, failure: OidcFailure | null, claims: OidcClaims | null = null): void {
    // In the fragment: it reaches no server and no log.
    const result = {
      ok: !failure,
      ...(failure ? { code: failure.code, detail: failure.detail } : {}),
      ...(claims ? { claims: shownClaims(claims) } : {}),
    };
    res.redirect(`${base}/admin/auth#${new URLSearchParams({ oidcTest: JSON.stringify(result) }).toString()}`);
  }

  // This route and the next open their own transaction: without the request's, each holds one connection.
  @Post('session')
  @SkipTenantTransaction()
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.ssoSignIn })
  async completeLoginSession(@Body() body: any, @Req() req: any, @Res({ passthrough: true }) res: Response) {
    const workspace = this.workspaceOf(req);
    const handoff = takeHandoff(req, res, body?.handoff);
    if (!handoff || handoff.tenantId !== workspace.id) {
      void this.recordFailure(req, workspace.id, { action: 'sso_login_failed', reason: 'invalid_token' });
      throw new BadRequestException('SSO_FAILED');
    }
    let tokens: Awaited<ReturnType<typeof openExternalSession>>;
    try {
      tokens = await withTenant(this.dataSource, workspace.id, async (manager) => {
        const connection = await lockTenantConnection(manager, workspace.id);
        if (connection?.sso_provider !== 'oidc') throw new BadRequestException('SSO_SIGN_IN_NOT_SET_UP');
        return openExternalSession({ users: this.users, auth: this.auth }, manager, { tenantId: workspace.id, userId: handoff.userId, codes: OIDC_CODES });
      });
    } catch (error) {
      void this.recordFailure(req, workspace.id, { action: 'sso_login_failed', reason: eventReason(error), userId: handoff.userId });
      throw error;
    }
    setRefreshTokenCookie(res, tokens.refresh_token, tokens.refresh_expires_in, isSecureRequest(req));
    void this.securityEvents.recordAuthEvent(workspace.id, { action: 'sso_login', userId: handoff.userId }, req);
    return {
      access_token: tokens.access_token,
      expires_in: tokens.expires_in,
      refresh_expires_in: tokens.refresh_expires_in,
      redirectTo: pathOf(handoff.redirectTo),
    };
  }

  /** The owner of an account confirms its link to the identity that signed in (`confirmExternalLink`). */
  @Post('link')
  @HttpCode(200)
  @SkipTenantTransaction()
  @UseGuards(RateLimitGuard)
  @Throttle({ default: RATE_LIMITS.ssoSignIn })
  async confirmLink(@Body() body: any, @Req() req: any) {
    const workspace = this.workspaceOf(req);
    const link = verifyOidcLinkConfirmation(body?.token);
    if (!link || link.tenantId !== workspace.id) throw new BadRequestException(OIDC_CODES.linkInvalid);
    await withTenant(this.dataSource, workspace.id, async (manager) => {
      const connection = await lockTenantConnection(manager, workspace.id);
      const [server] = await manager.query(`SELECT issuer FROM tenant_oidc_settings WHERE tenant_id = $1`, [workspace.id]);
      if (connection?.sso_provider !== 'oidc' || server?.issuer !== link.issuer) throw new BadRequestException(OIDC_CODES.linkInvalid);
      await confirmExternalLink({ audit: this.audit }, manager, {
        tenantId: workspace.id,
        token: body.token,
        link: { userId: link.userId, email: link.email, subject: link.subject },
        provider: 'oidc',
        codes: OIDC_CODES,
      });
    });
    return { linked: true };
  }
}
