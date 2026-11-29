import { PRODUCT_NAME } from '../config/product';
import { InstallationDefaultContext, InstallationDomain, InstallationModeName, InstallationSettingValue } from './installation-settings';

/** The sender of the e-mails sent through Resend when none is set. */
export const DEFAULT_RESEND_FROM = `${PRODUCT_NAME} <no-reply@kadratis.com>`;

export type EmailProvider = 'smtp' | 'resend';

const ON_PREMISE: readonly InstallationModeName[] = ['single-tenant'];

/** The settings of the SMTP server (the provider, shared by both groups, is not one of them). */
const SMTP_SETTINGS = ['smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_password', 'smtp_from'] as const;

/**
 * The provider the file chooses when it sets a variable of either group, as the code chose from
 * the file before the settings existed: on-premise, a complete SMTP server wins, else Resend with
 * its key; otherwise the group the file sets (incomplete: nothing is sent). Null when the file sets
 * neither group: the choice made on the screen applies, and without one nothing is sent.
 */
function providerOfTheFile(context: InstallationDefaultContext): EmailProvider | null {
  const smtp = context.groupInFile('smtp');
  const resend = context.groupInFile('resend');
  if (!smtp && !resend) return null;
  if (smtp && context.value('smtp_host') !== null && context.value('smtp_from') !== null) return 'smtp';
  if (resend && context.value('resend_api_key') !== null) return 'resend';
  return smtp ? 'smtp' : 'resend';
}

/**
 * The e-mail settings of the installation (table `installation_email_settings`): the SMTP server
 * (on-premise only) and Resend, and the provider chosen between them (on-premise only: in the cloud
 * Resend is the only one). Each provider is a group: as soon as the file sets one of its variables
 * the group is read from the file only, and the file chooses the provider. `EMAIL_OVERRIDE`,
 * `RESEND_BASE_URL` and the settings of the queue stay in the file. The bounds are those of the
 * table's constraints (migration 1856390000000); the file is read as the code read it before the
 * settings existed (a port has no upper bound there).
 */
export const EMAIL_INSTALLATION_DOMAIN: InstallationDomain = {
  name: 'email',
  table: 'installation_email_settings',
  settings: [
    { key: 'smtp_host', column: 'smtp_host', env: 'SMTP_HOST', type: 'string', maxLength: 253, default: null, group: 'smtp', modes: ON_PREMISE },
    {
      key: 'smtp_port', column: 'smtp_port', env: 'SMTP_PORT', type: 'integer', min: 1, max: 65_535, file: { min: 1 }, default: 587,
      group: 'smtp', modes: ON_PREMISE,
    },
    // Implicit TLS: on by default on port 465, as the code read SMTP_SECURE before.
    {
      key: 'smtp_secure', column: 'smtp_secure', env: 'SMTP_SECURE', type: 'boolean', default: (context) => context.value('smtp_port') === 465,
      group: 'smtp', modes: ON_PREMISE,
    },
    { key: 'smtp_user', column: 'smtp_user', env: 'SMTP_USER', type: 'string', maxLength: 320, default: null, group: 'smtp', modes: ON_PREMISE },
    // Goes only to the server, port and encryption it was entered for.
    {
      key: 'smtp_password', column: 'smtp_password_encrypted', env: 'SMTP_PASSWORD', aliases: ['SMTP_PASS'], type: 'secret',
      auditKey: 'smtp_password_set', maxLength: 1024, destination: ['smtp_host', 'smtp_port', 'smtp_secure'], group: 'smtp', modes: ON_PREMISE,
    },
    { key: 'smtp_from', column: 'smtp_from', env: 'SMTP_FROM', type: 'string', maxLength: 400, default: null, group: 'smtp', modes: ON_PREMISE },
    { key: 'resend_api_key', column: 'resend_api_key_encrypted', env: 'RESEND_API_KEY', type: 'secret', auditKey: 'resend_api_key_set', maxLength: 512, group: 'resend' },
    { key: 'resend_from_email', column: 'resend_from_email', env: 'RESEND_FROM_EMAIL', type: 'string', maxLength: 400, default: DEFAULT_RESEND_FROM, group: 'resend' },
    // Declared last: when the file sets a group, the choice follows the settings read before it.
    { key: 'provider', column: 'provider', type: 'choice', values: ['smtp', 'resend'], group: ['smtp', 'resend'], modes: ON_PREMISE, default: providerOfTheFile },
  ],
  features: (value, mode) => ({ EMAIL_ENABLED: emailTransportComplete(value, mode.singleTenant) }),
  validate: (after, mode) => {
    // A group the file sets is the file's business: its start-up checks apply (email-config.ts).
    if (after.locked('smtp_host')) return null;
    // Only a write that concerns the SMTP server: one of its settings, or SMTP sends once it is
    // stored. A Resend write is never refused for a server the page does not show.
    const smtpConcerned = SMTP_SETTINGS.some((key) => after.written(key)) || emailProviderOf(after.value, mode.singleTenant) === 'smtp';
    if (!smtpConcerned) return null;
    const set = (key: string) => after.value(key) !== null;
    if (set('smtp_host') && !set('smtp_from')) {
      return { code: 'email_smtp_from_required', setting: 'smtp_from', message: 'An SMTP server needs a sender.' };
    }
    if (set('smtp_user') && !set('smtp_password')) {
      return { code: 'email_smtp_password_required', setting: 'smtp_password', message: 'An SMTP user needs a password.' };
    }
    if (!set('smtp_user') && set('smtp_password')) {
      return { code: 'email_smtp_user_required', setting: 'smtp_user', message: 'An SMTP password needs a user.' };
    }
    return null;
  },
};

/** The provider that sends: Resend in the cloud; on-premise the one chosen (by the file or the screen), or none. */
export function emailProviderOf(value: (key: string) => InstallationSettingValue | null, singleTenant: boolean): EmailProvider | null {
  if (!singleTenant) return 'resend';
  const provider = value('provider');
  return provider === 'smtp' || provider === 'resend' ? provider : null;
}

/**
 * Whether the provider that sends has what it needs: Resend its key; an SMTP server its host and
 * its sender, with a user and a password together.
 */
export function emailTransportComplete(value: (key: string) => InstallationSettingValue | null, singleTenant: boolean): boolean {
  const provider = emailProviderOf(value, singleTenant);
  if (provider === 'resend') return value('resend_api_key') !== null;
  if (provider === 'smtp') {
    return value('smtp_host') !== null && value('smtp_from') !== null && (value('smtp_user') === null) === (value('smtp_password') === null);
  }
  return false;
}
