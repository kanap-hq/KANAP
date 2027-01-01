import { parseBoolean } from './env';

function parseEnvBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  return parseBoolean(raw);
}

export function isRateLimitEnabled(): boolean {
  return parseEnvBoolean(process.env.RATE_LIMIT_ENABLED, true);
}

// The limits count per client address: see common/client-address.ts (RATE_LIMIT_TRUST_PROXY).

// TTL values are in milliseconds.
export const RATE_LIMITS = {
  /**
   * Password sign-in (`POST /auth/login`), per client address: the staff of one organisation
   * often share one outbound address, so the budget is the one of the sign-in with Microsoft.
   * Repeated refusals for one account are limited apart (`authLoginFailures`).
   */
  authLogin: { limit: 60, ttl: 60_000 },
  /**
   * Password sign-in attempts per account and client address (auth/login-attempt-limit.ts): five
   * refused attempts within 15 minutes, then the pair is refused for 15 minutes. A successful
   * sign-in clears the count of its pair, so only refused attempts add up.
   */
  authLoginFailures: { limit: 5, ttl: 15 * 60_000 },
  /** A change of one's own password (`POST /auth/change-password`), per signed-in user (`UserRateLimitGuard`). */
  authPasswordChange: { limit: 10, ttl: 15 * 60_000 },
  /**
   * Current passwords refused by a change of one's own password, per person in a tenant, whatever
   * the client address (auth/password-change-attempt-limit.ts): five within 15 minutes, then the
   * person's changes are refused for 15 minutes. Counted apart from the sign-in attempts, so a block
   * here leaves the sign-in open.
   */
  authPasswordChangeFailures: { limit: 5, ttl: 15 * 60_000 },
  /**
   * Sign-in with Microsoft or an OpenID Connect server (`GET /auth/{entra,oidc}/callback`,
   * `POST /auth/{entra,oidc}/session`, `GET /auth/{entra,oidc}/login`): every
   * successful sign-in passes through these routes, and the staff of one organisation often share
   * one outbound address, so this budget is a wide one.
   */
  ssoSignIn: { limit: 60, ttl: 60_000 },
  /**
   * Session renewal (`POST /auth/refresh`), per client address. A renewal comes far more often
   * than a sign-in: about one every 14 minutes per open tab, plus one at each page load, so after
   * a deployment the hundred people of one organisation behind one outbound address renew within
   * the same minute. The refresh token is a high-entropy secret: this limit only contains the load.
   */
  authRefresh: { limit: 120, ttl: 60_000 },
  /**
   * Session renewals per refresh token (auth/refresh-session-limit.ts), checked before the
   * address limit. Every open tab renews with the same cookie, since the access token lives in
   * memory, so opening many records within a minute renews one token many times. A renewal
   * refused here does not count against the address: a client that loops does not take the
   * budget of its neighbours behind the same outbound address. The token is then refused for the
   * next 60 seconds.
   */
  authRefreshSession: { limit: 30, ttl: 60_000 },
  /**
   * MCP OAuth (ai/oauth): the authorization routes, opened in the user's browser, and the token
   * and revocation routes, called by the MCP client's servers. Claude's servers share a small range
   * of outbound addresses for all its users, so the token budget is a wide one.
   */
  mcpOAuthAuthorize: { limit: 30, ttl: 60_000 },
  mcpOAuthToken: { limit: 60, ttl: 60_000 },
  /**
   * Sign-out (`POST /auth/logout`), per client address: several hundred people of one organisation
   * may leave within the same minute behind one outbound address. This limit only contains the load.
   */
  authLogout: { limit: 600, ttl: 60_000 },
  authProvisioningExchange: { limit: 5, ttl: 10 * 60_000 },
  authPasswordResetRequest: { limit: 3, ttl: 15 * 60_000 },
  authPasswordResetComplete: { limit: 5, ttl: 10 * 60_000 },
  publicStartTrial: { limit: 5, ttl: 10 * 60_000 },
  /**
   * Trial activation (`POST /public/activate-trial`), per client address: one call per workspace,
   * plus the few tries of a person whose activation failed.
   */
  publicActivateTrial: { limit: 10, ttl: 10 * 60_000 },
  publicContact: { limit: 5, ttl: 10 * 60_000 },
  publicRequestSupportInvoice: { limit: 3, ttl: 10 * 60_000 },
  /**
   * Support invoice requests per billing address, whatever the client address, over a day. Counted
   * once the request has passed its checks and the CAPTCHA, before anything is created
   * (`takeRateLimit`), with the forms of one mailbox together (public/billing-email-key.ts). A
   * request that fails afterwards (Stripe unreachable) is taken back: a buyer retrying a few times
   * stays under it.
   */
  publicSupportInvoiceBillingEmail: { limit: 3, ttl: 24 * 60 * 60_000 },
  /**
   * Support invoice requests of the whole platform over a day, counted like the one above, failed
   * requests included; a request refused by either budget takes nothing from the other. The first
   * refusal of a window is logged once. Real requests come a few times a month.
   */
  publicSupportInvoicePlatform: { limit: 20, ttl: 24 * 60 * 60_000 },
  /**
   * The workspace logo (`GET /public/branding/logo`, light and dark together), per client address.
   * The sign-in page shows it and each browser keeps it 300 seconds, so 600 a minute serves several
   * hundred people of one organisation opening the app behind one outbound address in the same minute.
   */
  publicBrandingLogo: { limit: 600, ttl: 60_000 },
  /**
   * The workspace's name and sign-in options (`GET /public/tenant-info`), per client address: read
   * once per page load, before the sign-in. After a deployment every open tab of an organisation
   * may load again within the same minute behind one outbound address.
   */
  publicTenantInfo: { limit: 3000, ttl: 60_000 },
  /**
   * Test of the installation's e-mail settings (`POST admin/installation/email/test`), per user:
   * each test is one message to the person who asks.
   */
  emailTest: { limit: 5, ttl: 10 * 60_000 },
  /**
   * Test of the web search key of the installation (`POST admin/installation/ai/test-web-search`),
   * per user: each test is one search sent to Brave Search.
   */
  webSearchKeyTest: { limit: 10, ttl: 60_000 },
  /**
   * Test of the NVD key of the installation (`POST admin/installation/feeds/test-nvd-key`), per
   * user: each test is one request to the NVD, which allows 5 a 30 seconds without a key.
   */
  nvdKeyTest: { limit: 5, ttl: 60_000 },
  /**
   * Test of the installation's Microsoft application (`POST admin/installation/entra/test`), per
   * user: each test reads the authority's metadata and may ask Microsoft for a token.
   */
  entraApplicationTest: { limit: 10, ttl: 60_000 },
  /** Test of the workspace's OpenID Connect settings (`POST admin/auth/oidc/test`), per user: each one calls the server. */
  oidcSettingsTest: { limit: 10, ttl: 60_000 },
  /**
   * Test of a connection to an outside server (Netbox, GLPI, PRTG, a model), per workspace and
   * per route: the whole workspace shares the count, whoever presses the button
   * (`OutsideCallLimit`, common/rate-limit.guard.ts). The same count holds for an agent a person
   * starts: a test on a ticket or an alert, a check for new ones.
   */
  outsideServerTest: { limit: 10, ttl: 60_000 },
  /**
   * What a screen reads on an outside server while its person waits (the Netbox matches, preview
   * and decisions, the preview of an agent's scope), per workspace and per route. A person who
   * settles a Netbox preview asks it again at each choice, most often without a call.
   */
  outsideServerRead: { limit: 60, ttl: 60_000 },
  /** The choices a person searches while typing (the scope of an agent), per workspace and per route. */
  outsideServerSearch: { limit: 120, ttl: 60_000 },
  /**
   * The images a pasted text names by their address, one request each, per workspace and per route:
   * a pasted page may bring dozens.
   */
  remoteImageImport: { limit: 120, ttl: 60_000 },
  documentExport: { limit: 5, ttl: 60_000 },
  documentImport: { limit: 5, ttl: 60_000 },
  /**
   * Saved list filters, per user (`UserRateLimitGuard`): the grid saves one state per distinct
   * large filter, clicks batched after 300 ms of quiet, so a minute of continuous clicking stays
   * under it.
   */
  listContextSave: { limit: 60, ttl: 60_000 },
  /** Sample data load, reset and banner dismissal, per user (`UserRateLimitGuard`). */
  sampleDataAction: { limit: 10, ttl: 10 * 60_000 },
  /**
   * "Send link" requests of every object, per user and one budget for all the share routes
   * (`ShareRateLimit`, notifications/share-rate-limit.ts).
   */
  shareLink: { limit: 30, ttl: 60 * 60_000 },
  /**
   * Recipients of "Send link" e-mails per user over an hour, every share route together, counted
   * after the request limit above, in both modes (`ShareRateLimitGuard`). A request carries up to
   * 20 recipients: ten full requests an hour.
   */
  shareLinkRecipientsPerUser: { limit: 200, ttl: 60 * 60_000 },
  /**
   * Recipients of "Send link" e-mails of one tenant over an hour, all its users together.
   * Multi-tenant mode only: on-premise the tenant is the whole installation.
   */
  shareLinkRecipientsPerTenant: { limit: 1000, ttl: 60 * 60_000 },
  /**
   * Invitations e-mailed by one person over an hour, first ones and repeated ones together, in both
   * modes (`InvitationRateLimit`, users/invitation-rate-limit.ts). The users page sends one request
   * per person ticked: two hundred people invited at once on the first day, and again after a
   * mistake, stay under it.
   */
  invitationsPerUser: { limit: 500, ttl: 60 * 60_000 },
  /**
   * Invitations e-mailed by one tenant over an hour, all its administrators together: as many as its
   * "Send link" recipients. Every tenant shares one mail queue, about 5,000 e-mails an hour with
   * Resend. Multi-tenant mode only: on-premise the tenant is the whole installation.
   */
  invitationsPerTenant: { limit: 1000, ttl: 60 * 60_000 },
};
