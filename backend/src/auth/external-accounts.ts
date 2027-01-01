import { BadRequestException, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { StringValue } from 'ms';
import type { AuditService } from '../audit/audit.service';
import type { AuthEventReason } from '../audit/security-events';
import type { SecurityEventsService } from '../audit/security-events.service';
import { clientAddress } from '../common/client-address';
import { isExampleRecipient, maskEmailAddresses } from '../email/email.service';
import { accountOfAddress, addressKey } from '../users/account-address';
import { User } from '../users/user.entity';
import type { UsersService } from '../users/users.service';
import type { AuthService } from './auth.service';
import {
  consumeLinkConfirmation,
  hasRecentLinkConfirmation,
  lockAccountForLink,
  storeLinkConfirmation,
} from './entra-link-confirmation';
import { getPasswordResetTtl } from './password-reset.util';
import { linkTtlMinutes } from './token-ttl.util';

/**
 * The rules between a sign-in at an identity provider (Microsoft Entra, OpenID Connect) and the
 * accounts of the workspace, the same for every provider: the account linked to this identity
 * signs in; else the one that carries its address is linked, at once when invited and without a
 * password, after its owner confirms from an e-mail otherwise; else an account is created with
 * the Contact role. The caller owns the transaction and holds the workspace's connection
 * (`lockTenantConnection`).
 */

export type ExternalProvider = 'entra' | 'oidc';

/** The answers of a provider's routes, and the sources of its history entries. */
export type ExternalProviderCodes = {
  /** The account may not sign in (disabled). */
  notAllowed: string;
  /** The account, or the identity, is already linked. */
  linked: string;
  /** Linking an existing account needs an e-mail service. */
  needsEmail: string;
  /** The confirmation link is used, expired, replaced or not one of this workspace. */
  linkInvalid: string;
};

/** `address`: the person's address as the provider writes it. */
export type ExternalIdentity = { provider: ExternalProvider; subject: string; address: string };

/** Statuses of an account that may be linked to an external identity and sign in with it. */
const LINKABLE_STATUSES = new Set(['enabled', 'invited']);

/**
 * Whether a sign-in whose account is not linked yet links the existing account that carries its
 * address right away. Only an invited account that has no local password yet does: an
 * administrator prepared it (an invitation to sign in with the provider, a password invitation not
 * accepted yet, an import), and it has no other way in. Every other account waits for the
 * confirmation e-mailed to its address. Decided from the account as locked at sign-in.
 */
export function linksWithoutConfirmation(account: { status: string; has_password: boolean }): boolean {
  return account.status === 'invited' && !account.has_password;
}

/** A database error raised by a unique index. */
export function isUniqueViolation(error: unknown): boolean {
  const failure = error as { code?: unknown; driverError?: { code?: unknown } } | null;
  return failure?.code === '23505' || failure?.driverError?.code === '23505';
}

const ACCOUNT_RELATIONS = ['role', 'company', 'department'];

/**
 * The account a sign-in opens, or `null` with `waitForOwner` called when an existing account must
 * be confirmed by its owner first. The account is returned with its link set and enabled, NOT
 * saved: the caller saves it once, with the profile. (The account is read without its password and
 * two-step secret: after a save TypeORM holds them as null, and a second save of the same object
 * would write that null.)
 */
export async function openExternalAccount(
  deps: { users: UsersService; audit: AuditService },
  manager: EntityManager,
  input: {
    tenantId: string;
    identity: ExternalIdentity;
    codes: ExternalProviderCodes;
    /** The fields of an account created here, besides its address, role and status. */
    newAccount: Record<string, unknown>;
    waitForOwner: (account: User) => Promise<void>;
  },
): Promise<{ user: User; created: boolean } | null> {
  const { tenantId, codes } = input;
  const { provider, subject, address } = input.identity;
  const email = addressKey(address);
  const repo = manager.getRepository(User);
  const linkedWhere = { tenant_id: tenantId, external_auth_provider: provider as any, external_subject: subject };

  // Sign-ins of one address run one after the other: the second return of a person who signs in
  // for the first time finds the account the first one made or linked.
  await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`external-sign-in:${tenantId}:${email}`]);

  let found = await repo.findOne({ where: linkedWhere as any, relations: ACCOUNT_RELATIONS });
  if (found) {
    // Locked, then read again, as the directory sync does: an administrator may have unlinked the
    // account meanwhile (Unlink, a disconnect, the sync keeping the last Administrator). An account
    // no longer linked to this identity is not linked back here: it follows the rule of an existing
    // account below.
    const locked = await lockAccountForLink(manager, tenantId, found.id);
    found = locked && locked.external_auth_provider === provider
      ? await repo.findOne({ where: { id: found.id, ...linkedWhere } as any, relations: ACCOUNT_RELATIONS })
      : null;
  }

  if (!found) {
    // The account the address names (`accountOfAddress`): of two that differ by case alone, the one
    // written as the provider writes it, else neither.
    const localAccount = async () => {
      const accounts = await repo
        .createQueryBuilder('u')
        .leftJoinAndSelect('u.role', 'role')
        .leftJoinAndSelect('u.company', 'company')
        .leftJoinAndSelect('u.department', 'department')
        .where('u.tenant_id = :tenantId AND lower(btrim(u.email)) = :email', { tenantId, email })
        .getMany();
      const named = accountOfAddress(accounts, address);
      if (!named && accounts.length > 0) throw new BadRequestException(codes.notAllowed);
      return named;
    };
    let local = await localAccount();

    // An account linked to another identity keeps that link: only an administrator removes it.
    if (local?.external_auth_provider) {
      throw new BadRequestException(codes.linked);
    }
    // Sign-ins and confirmations of one account run one after the other: the account is read
    // again once locked, so two sign-ins at once never both link it.
    const locked = local ? await lockAccountForLink(manager, tenantId, local.id) : null;
    if (local && (!locked || locked.external_auth_provider)) {
      throw new BadRequestException(codes.linked);
    }
    if (local) {
      // The account is saved whole at the end: read again now that nobody else writes it, so that
      // a change made meanwhile (role, address, status) stays. An address given to another person
      // no longer leads to this account.
      const current = await localAccount();
      if (current?.id !== local.id) throw new BadRequestException(codes.notAllowed);
      local = current;
    }
    if (local && locked && !linksWithoutConfirmation(locked)) {
      // An existing account is linked only once its owner confirms from the link e-mailed to it.
      await input.waitForOwner(local);
      return null;
    }

    found = local;
    if (found) {
      found.external_auth_provider = provider as any;
      found.external_subject = subject;
      await deps.audit.log(
        {
          table: 'users',
          recordId: found.id,
          action: 'update',
          before: { external_auth_provider: null, external_subject: null },
          after: { external_auth_provider: provider, external_subject: subject, email: found.email },
          userId: found.id,
          source: 'system',
          sourceRef: `${provider}-auto-link`,
        },
        { manager },
      );
    }
  }

  let created = false;
  if (!found) {
    const account = await deps.users.createUser(
      { email, ...input.newAccount, tenant_id: tenantId, role_name: 'Contact', password: null, status: 'enabled' } as any,
      { manager },
    );
    const full = await deps.users.findById(account.id, { manager });
    if (!full) {
      throw new BadRequestException(`Failed to create user for ${provider === 'entra' ? 'Entra' : 'OpenID Connect'} identity`);
    }
    full.external_auth_provider = provider as any;
    full.external_subject = subject;
    found = full;
    await deps.audit.log(
      {
        table: 'users',
        recordId: found.id,
        action: 'update',
        before: null,
        after: { external_auth_provider: provider, external_subject: subject, email: found.email },
        userId: found.id,
        source: 'system',
        sourceRef: `${provider}-jit-provisioning`,
      },
      { manager },
    );
    created = true;
  }

  // An invitation ends at the first sign-in: with a provider as with the password link, the
  // invited account is enabled (within the subscription's seats). A disabled one stays refused.
  if (found.status === 'invited') {
    await deps.users.enableUser(found.id, null, { manager });
    found.status = 'enabled' as any;
  }
  return { user: found, created };
}

/**
 * A link request recorded with the sign-in. `mail` is null when a confirmation sent a few minutes
 * earlier is still pending: no new link, no new e-mail.
 */
export type PendingLinkConfirmation<Mail extends { to: string; confirmUrl: string }> = {
  email: string;
  userId: string;
  tenantId: string;
  token: string | null;
  mail: Mail | null;
  /** The address and agent of the sign-in, read before it is answered, for the request's event. */
  requestDetails: { ip: unknown; headers: Record<string, unknown> };
};

/**
 * A sign-in found an existing account by its address: a link that confirms the link is stored, to
 * be e-mailed to that address once the transaction is committed (`deliverLinkConfirmation`). A
 * confirmation sent less than a few minutes ago stands: no new link, no new e-mail. Without an
 * e-mail service, an existing account is not linked this way.
 */
export async function requestLinkConfirmation<Mail extends { to: string; confirmUrl: string }>(
  manager: EntityManager,
  input: {
    tenantId: string;
    account: User;
    codes: ExternalProviderCodes;
    emailReady: boolean;
    req: any;
    sign: (lifetime: StringValue | number) => { token: string; expiresAt: Date };
    mail: (token: string, expiresInMinutes: number) => Mail;
  },
): Promise<PendingLinkConfirmation<Mail>> {
  const { tenantId, account, codes, req } = input;
  if (!LINKABLE_STATUSES.has(account.status)) {
    throw new BadRequestException(codes.notAllowed);
  }
  if (!input.emailReady) {
    throw new BadRequestException(codes.needsEmail);
  }
  // Requests and confirmations of one account run one after the other.
  const locked = await lockAccountForLink(manager, tenantId, account.id);
  if (!locked || locked.external_auth_provider) {
    throw new BadRequestException(codes.linked);
  }
  const pending = {
    email: account.email,
    userId: account.id,
    tenantId,
    requestDetails: { ip: clientAddress(req), headers: { 'user-agent': req?.headers?.['user-agent'] } },
  };
  if (await hasRecentLinkConfirmation(manager, tenantId, account.id)) {
    return { ...pending, token: null, mail: null };
  }
  // Read once: the link, its stored expiry and the e-mail state the same duration.
  const lifetime = getPasswordResetTtl();
  const { token, expiresAt } = input.sign(lifetime);
  await storeLinkConfirmation(manager, { tenantId, userId: account.id, token, expiresAt });
  return { ...pending, token, mail: input.mail(token, linkTtlMinutes(lifetime)) };
}

/**
 * Sends a link confirmation once the sign-in has answered, then records the `sso_link_requested`
 * event, as a password reset request records its own: the account, the address and agent, and the
 * reason `email_not_sent` when the e-mail could not be sent. A failed send is logged without the
 * link, its token or an address. A request held off by a recent confirmation makes no link and
 * records nothing. Called by routes that do not wait for it, from a `@NeverRejects()` method.
 */
export async function deliverLinkConfirmation<Mail extends { to: string; confirmUrl: string }>(
  deps: { logger: Logger; securityEvents: SecurityEventsService; providerName: string; send: (mail: Mail) => Promise<unknown> },
  link: PendingLinkConfirmation<Mail>,
): Promise<void> {
  if (!link.mail || !link.token) return;
  // EmailService never writes to a reserved `.example` address: nothing goes out.
  let reason: AuthEventReason | null = isExampleRecipient(link.mail.to) ? 'email_not_sent' : null;
  try {
    await deps.send(link.mail);
  } catch (error) {
    reason = 'email_not_sent';
    let message = String((error as { message?: unknown } | null)?.message ?? error);
    message = message.split(link.mail.confirmUrl).join('[link]').split(link.token).join('[token]');
    deps.logger.error(
      `${deps.providerName} link confirmation e-mail not sent (tenant ${link.tenantId}, user ${link.userId}): ${maskEmailAddresses(message)}`,
    );
  }
  await deps.securityEvents.recordAuthEvent(
    link.tenantId,
    { action: 'sso_link_requested', userId: link.userId, reason },
    link.requestDetails,
  );
}

/**
 * The owner of an account confirms, from the e-mailed link, its link to the identity that signed
 * in. The link works once, until it expires, and only while it is the account's latest; the
 * account must still carry the address it was sent to and have no link, and the identity must not
 * be linked to another account. The local password stays.
 */
export async function confirmExternalLink(
  deps: { audit: AuditService },
  manager: EntityManager,
  input: {
    tenantId: string;
    token: string;
    link: { userId: string; email: string; subject: string };
    provider: ExternalProvider;
    codes: ExternalProviderCodes;
  },
): Promise<void> {
  const { tenantId, link, provider, codes } = input;
  // Requests and confirmations of one account run one after the other.
  const account = await lockAccountForLink(manager, tenantId, link.userId);
  const userId = await consumeLinkConfirmation(manager, tenantId, input.token);
  if (!account || !userId || userId !== link.userId) {
    throw new BadRequestException(codes.linkInvalid);
  }
  if (String(account.email).trim().toLowerCase() !== link.email || !LINKABLE_STATUSES.has(account.status)) {
    throw new BadRequestException(codes.linkInvalid);
  }
  const [taken] = await manager.query(
    `SELECT 1 FROM users WHERE tenant_id = $1 AND external_auth_provider = $3 AND external_subject = $2 LIMIT 1`,
    [tenantId, link.subject, provider],
  );
  if (account.external_auth_provider || taken) {
    throw new BadRequestException(codes.linked);
  }
  // The two link columns only: the password and the rest of the account stay as they are. The
  // same identity confirmed for another account at the same moment hits the unique index: the
  // account stays unlinked.
  let changed: Array<{ count: number }>;
  try {
    changed = await manager.query(
      `WITH changed AS (
         UPDATE users SET external_auth_provider = $4, external_subject = $3
         WHERE tenant_id = $1 AND id = $2 AND external_auth_provider IS NULL
         RETURNING 1
       )
       SELECT count(*)::int AS count FROM changed`,
      [tenantId, userId, link.subject, provider],
    );
  } catch (error) {
    if (isUniqueViolation(error)) throw new BadRequestException(codes.linked);
    throw error;
  }
  if (changed[0]?.count !== 1) {
    throw new BadRequestException(codes.linked);
  }
  await deps.audit.log(
    {
      table: 'users',
      recordId: userId,
      action: 'update',
      before: { external_auth_provider: null, external_subject: null },
      after: { external_auth_provider: provider, external_subject: link.subject, email: account.email },
      userId,
      source: 'system',
      sourceRef: `${provider}-link-confirmed`,
    },
    { manager },
  );
}

/** The session of an account a provider signed in: enabled, with a role, else refused. */
export async function openExternalSession(
  deps: { users: UsersService; auth: AuthService },
  manager: EntityManager,
  input: { tenantId: string; userId: string; codes: ExternalProviderCodes },
) {
  const user = await manager.getRepository(User).findOne({ where: { id: input.userId } as any, relations: ['role'] });
  if (!user || user.status !== 'enabled' || !user.role) {
    throw new BadRequestException(input.codes.notAllowed);
  }
  await deps.users.touchLastLogin(user.id, { manager });
  return deps.auth.signTokens({ id: user.id, email: user.email, role: user.role, tenant_id: input.tenantId }, manager);
}
