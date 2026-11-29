import { parseDeploymentMode } from '../common/deployment-mode';
import { PRODUCT_NAME } from '../config/product';
import {
  DEFAULT_RESEND_FROM,
  EMAIL_INSTALLATION_DOMAIN,
  emailProviderOf,
  emailTransportComplete,
} from '../installation/email-installation-settings.domain';
import type { InstallationSettingValue, ResolvedDomain } from '../installation/installation-settings';
import { installationSettingsSnapshot, InstallationSettingsSnapshot } from '../installation/installation-settings.snapshot';

// The e-mail settings of the installation: the configuration file, else the value stored on the
// screen (Administration > Installation > Email, the platform host in the cloud), else the default
// (installation/email-installation-settings.domain.ts), resolved at each call against the
// snapshot of this process. Without a load of the database (a spec, a script) the file alone.

function readTrimmedEnv(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env[name];
  if (!value || value.trim() === '') {
    return null;
  }
  return value.trim();
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  password: string | null;
  from: string;
  /** The variable of the file the password comes from; null when it is stored on the screen or there is none. */
  passwordEnvName: 'SMTP_PASSWORD' | 'SMTP_PASS' | null;
}

export type EmailLogLine = { level: 'log' | 'warn'; message: string };

/** The transport the settings call for, and the lines that say so in the server log. */
export type EmailTransportChoice =
  | { kind: 'smtp'; smtp: SmtpConfig; lines: EmailLogLine[] }
  | { kind: 'resend'; apiKey: string; from: string; lines: EmailLogLine[] }
  | { kind: 'disabled'; message: string; lines: EmailLogLine[] };

export function isSingleTenantEmailDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  return parseDeploymentMode(env.DEPLOYMENT_MODE) === 'single-tenant';
}

/** The e-mail settings as they resolve now. */
export function resolvedEmailSettings(
  snapshot: InstallationSettingsSnapshot = installationSettingsSnapshot,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedDomain {
  return snapshot.resolve(EMAIL_INSTALLATION_DOMAIN, env);
}

function valueOf(resolved: ResolvedDomain): (key: string) => InstallationSettingValue | null {
  return (key) => resolved.get(key)?.value ?? null;
}

/** The SMTP variables of the file, read in the cloud only to say that they are ignored. */
export function hasAnySmtpEnvConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_USER',
    'SMTP_PASSWORD',
    'SMTP_PASS',
    'SMTP_FROM',
  ].some((name) => readTrimmedEnv(name, env) !== null);
}

/** Whether the transport that applies has what it needs (`Features.EMAIL_ENABLED` follows it). */
export function hasConfiguredEmailTransport(snapshot?: InstallationSettingsSnapshot): boolean {
  return emailTransportComplete(valueOf(resolvedEmailSettings(snapshot)), isSingleTenantEmailDeployment());
}

/** The sender of the e-mails sent through Resend. */
export function readResendFromEmail(snapshot?: InstallationSettingsSnapshot): string {
  const value = resolvedEmailSettings(snapshot).get('resend_from_email')?.value;
  return typeof value === 'string' ? value : DEFAULT_RESEND_FROM;
}

/** The address of a sender written `Name <address>` or as a bare address. */
function senderAddress(from: string): string | null {
  const bracketed = from.match(/<([^<>\s]+@[^<>\s]+)>\s*$/);
  if (bracketed) return bracketed[1];
  const bare = from.trim();
  return /^[^\s<>"]+@[^\s<>"]+$/.test(bare) ? bare : null;
}

/**
 * The sender of a workspace's e-mails in the cloud: "<Organisation> via <product>", on the
 * configured address. Undefined (the default sender) on-premise, where the installer chose
 * the SMTP sender, and when the workspace has no organisation name. The name is a tenant's text: control
 * characters are dropped and it is quoted, so that it cannot add a header or another address.
 */
export function workspaceEmailSender(organisationName: string | null | undefined): string | undefined {
  if (isSingleTenantEmailDeployment()) return undefined;
  const name = String(organisationName ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
  if (!name) return undefined;
  const address = senderAddress(readResendFromEmail());
  if (!address) return undefined;
  const displayName = `${name} via ${PRODUCT_NAME}`.replace(/[\\"]/g, '\\$&');
  return `"${displayName}" <${address}>`;
}

export function buildDisabledEmailMessage(): string {
  if (isSingleTenantEmailDeployment()) {
    return 'Email service is not configured. In single-tenant mode set SMTP_HOST and SMTP_FROM, or set RESEND_API_KEY.';
  }
  return 'Email service is not configured. Set RESEND_API_KEY.';
}

const NO_TRANSPORT: EmailLogLine = { level: 'warn', message: 'No outbound email transport configured; email sending is disabled.' };

/**
 * What the file lacks for its SMTP server, as the start-up said it before the settings existed;
 * null when nothing is missing. Read only when the file sets the SMTP group.
 */
function smtpFileIssue(resolved: ResolvedDomain): string | null {
  const value = valueOf(resolved);
  if (value('smtp_host') === null) return 'SMTP_HOST is required.';
  if (value('smtp_from') === null) return 'SMTP_FROM is required.';
  if ((value('smtp_user') === null) !== (value('smtp_password') === null)) return 'SMTP_USER and SMTP_PASSWORD must be set together.';
  if (resolved.get('smtp_port')?.fileUnreadable) return 'SMTP_PORT must be a positive integer';
  return null;
}

/**
 * The transport the resolved e-mail settings call for. When the file sets the SMTP server, its
 * start-up arrests hold as before: a port that cannot be read, a user without a password or the
 * reverse, throw `FATAL`. A setting stored on the screen never throws (the API checked it).
 */
export function chooseEmailTransport(resolved: ResolvedDomain, env: NodeJS.ProcessEnv = process.env): EmailTransportChoice {
  const lines: EmailLogLine[] = [];
  const value = valueOf(resolved);
  const singleTenant = isSingleTenantEmailDeployment(env);
  const disabled = (): EmailTransportChoice => ({ kind: 'disabled', message: buildDisabledEmailMessage(), lines: [...lines, NO_TRANSPORT] });
  const resend = (): EmailTransportChoice => {
    const apiKey = value('resend_api_key');
    if (typeof apiKey !== 'string') return disabled();
    lines.push({ level: 'log', message: 'Email transport selected: resend' });
    const from = value('resend_from_email');
    return { kind: 'resend', apiKey, from: typeof from === 'string' ? from : DEFAULT_RESEND_FROM, lines };
  };

  if (!singleTenant) {
    if (hasAnySmtpEnvConfigured(env)) {
      lines.push({ level: 'warn', message: 'SMTP configuration is ignored in multi-tenant deployments; cloud email remains on Resend.' });
    }
    return resend();
  }

  const smtpFromFile = resolved.get('smtp_host')?.locked === true;
  const provider = emailProviderOf(value, true);
  if (provider !== 'smtp') {
    if (smtpFromFile) {
      const issue = smtpFileIssue(resolved);
      if (issue) lines.push({ level: 'warn', message: `SMTP configuration incomplete; ${issue}` });
    }
    return provider === 'resend' ? resend() : disabled();
  }

  const host = value('smtp_host');
  const from = value('smtp_from');
  if (typeof host !== 'string' || typeof from !== 'string') {
    if (smtpFromFile) lines.push({ level: 'warn', message: `SMTP configuration incomplete; ${smtpFileIssue(resolved)}` });
    return disabled();
  }
  const user = value('smtp_user');
  const password = value('smtp_password');
  if (smtpFromFile) {
    if (resolved.get('smtp_port')?.fileUnreadable) throw new Error('FATAL: SMTP_PORT must be a positive integer');
    if ((user === null) !== (password === null)) throw new Error('FATAL: SMTP_USER and SMTP_PASSWORD must be set together');
  } else if ((user === null) !== (password === null)) {
    // A stored password that cannot be read (the encryption key is missing or another one).
    lines.push({ level: 'warn', message: 'SMTP configuration incomplete; the SMTP user has no password that can be read.' });
    return disabled();
  }
  const passwordEnvName = !smtpFromFile || password === null
    ? null
    : (readTrimmedEnv('SMTP_PASSWORD', env) ? 'SMTP_PASSWORD' : 'SMTP_PASS');
  const smtp: SmtpConfig = {
    host,
    port: value('smtp_port') as number,
    secure: value('smtp_secure') === true,
    user: typeof user === 'string' ? user : null,
    password: typeof password === 'string' ? password : null,
    from,
    passwordEnvName,
  };
  if (passwordEnvName === 'SMTP_PASS') lines.push({ level: 'warn', message: 'SMTP_PASS is deprecated; use SMTP_PASSWORD instead.' });
  lines.push({ level: 'log', message: `Email transport selected: smtp (${smtp.host}:${smtp.port}, secure=${smtp.secure})` });
  return { kind: 'smtp', smtp, lines };
}
