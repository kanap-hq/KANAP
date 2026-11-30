import {
  DEFAULT_INVITE_LINK_TTL,
  DEFAULT_PASSWORD_RESET_TTL,
  DEFAULT_REFRESH_TOKEN_TTL,
  linkTtlSeconds,
  parseDurationSec,
} from '../auth/token-ttl.util';
import { InstallationDomain } from './installation-settings';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * The security durations of the installation (table `installation_security_settings`), in seconds,
 * and the retention of the sign-in events, in days. In the cloud they hold for every workspace.
 * The bounds hold for a value set on the screen (and the table's constraints, migration
 * 1856400000000); the file is read as the code read it before the settings existed, with no bound
 * (installation-settings.ts, `duration`). The access token and the CAPTCHA stay in the file.
 *
 * A change holds for what is issued after it: a session takes the new inactivity at its next
 * refresh (the refresh token's expiry slides at each one), a link keeps the lifetime written in
 * its token and its stored expiry.
 */
export const SECURITY_INSTALLATION_DOMAIN: InstallationDomain = {
  name: 'security',
  table: 'installation_security_settings',
  settings: [
    // The inactivity before sign-out: the lifetime of the refresh token, extended at each refresh.
    {
      key: 'session_idle_seconds', column: 'session_idle_seconds', env: 'JWT_REFRESH_TOKEN_TTL', type: 'duration', file: 'token',
      min: 15 * MINUTE, max: 30 * DAY, step: MINUTE, default: parseDurationSec(DEFAULT_REFRESH_TOKEN_TTL),
    },
    // The link of a password reset, also the link that confirms a Microsoft account link.
    {
      key: 'password_reset_link_seconds', column: 'password_reset_link_seconds', env: 'PASSWORD_RESET_TTL', type: 'duration', file: 'link',
      min: 5 * MINUTE, max: 7 * DAY, step: MINUTE, default: linkTtlSeconds(DEFAULT_PASSWORD_RESET_TTL),
    },
    // The link of an invitation with a password.
    {
      key: 'invitation_link_seconds', column: 'invitation_link_seconds', env: 'INVITE_LINK_TTL', type: 'duration', file: 'link',
      min: HOUR, max: 30 * DAY, step: MINUTE, default: linkTtlSeconds(DEFAULT_INVITE_LINK_TTL),
    },
    // The sign-in and session events of the audit log are deleted after this many days, by the
    // nightly task (cleanup/auth-event-retention.service.ts). No variable: the screen alone sets it.
    { key: 'sign_in_event_retention_days', column: 'sign_in_event_retention_days', type: 'integer', min: 30, max: 3650, default: 365 },
  ],
};
