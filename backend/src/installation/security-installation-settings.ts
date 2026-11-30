import { SECURITY_INSTALLATION_DOMAIN } from './security-installation-settings.domain';
import { installationSettingsSnapshot } from './installation-settings.snapshot';

// The reading sites of the security settings of the installation: the file, else the database,
// else the default (installation-settings.ts), resolved at each call against this process's
// snapshot. A gesture reads a duration once and passes it on (the token, its stored expiry, the
// e-mail), so that they always agree.

/** The inactivity before sign-out, in seconds: the lifetime of the refresh token at each refresh. */
export function sessionIdleSeconds(): number {
  return installationSettingsSnapshot.value(SECURITY_INSTALLATION_DOMAIN, 'session_idle_seconds') as number;
}

/** The lifetime of a password reset link (and of a Microsoft account link confirmation), in seconds. */
export function passwordResetLinkSeconds(): number {
  return installationSettingsSnapshot.value(SECURITY_INSTALLATION_DOMAIN, 'password_reset_link_seconds') as number;
}

/** The lifetime of an invitation link, in seconds. */
export function invitationLinkSeconds(): number {
  return installationSettingsSnapshot.value(SECURITY_INSTALLATION_DOMAIN, 'invitation_link_seconds') as number;
}

/** The days the sign-in and session events are kept in the audit log. */
export function signInEventRetentionDays(): number {
  return installationSettingsSnapshot.value(SECURITY_INSTALLATION_DOMAIN, 'sign_in_event_retention_days') as number;
}
