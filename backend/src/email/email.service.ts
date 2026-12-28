import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  buildActionButtons,
  buildEmailIntro,
  buildParagraphs,
  buildSurfacePanel,
  buildUrlPanel,
  emailWorkspaceName,
  emailWrapper,
  formatEmailDuration,
  formatEmailDateTime,
} from '../notifications/notification-templates';
import { getEmailStrings, interpolate } from '../i18n/email-i18n';
import type { EmailStrings } from '../i18n/email-locales/en';
import { DEFAULT_EMAIL_PRIMARY_COLOR, loadTenantEmailBranding, type EmailBranding } from './email-branding';
import { chooseEmailTransport, type EmailTransportChoice, resolvedEmailSettings, workspaceEmailSender } from './email-config';
import { escapeHtml } from '../common/escape-html';
import { StorageService } from '../common/storage/storage.service';
import { INSTALLATION_SETTINGS_SNAPSHOT, installationSettingsSnapshot, InstallationSettingsSnapshot } from '../installation/installation-settings.snapshot';
import type { ResolvedDomain } from '../installation/installation-settings';
import { EMAIL_TEST_DEADLINE_MS, EMAIL_TEST_TIMEOUTS, emailTestCode, emailTestLogDetail, type EmailTestResult } from './email-test';
import { buildEmailTransport, logEmailTransportChoice } from './transports/email-transport.factory';
import { ResendTransport } from './transports/resend.transport';
import { SmtpTransport } from './transports/smtp.transport';
import type {
  DeliveryError,
  EmailRetryConfig,
  EmailTransport,
} from './transports/email-transport.interface';
import type { Recipient, SendEmailOptions } from './email.types';
import { findAddressTokens, replaceAddressTokens, trailingRun } from '../common/text-scan';

export type { EmailAttachment, Recipient, SendEmailOptions } from './email.types';

interface QueuedEmail {
  options: SendEmailOptions;
  resolve: () => void;
  reject: (err: Error) => void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Whether a recipient entry holds an address on a reserved `.example` domain (RFC 2606). The
 * demo users (`fromage-co.example`, ...) live on such domains: no e-mail is ever sent to them.
 * An entry carrying several addresses is left out whole when one of them is reserved.
 */
export function isExampleRecipient(entry: unknown): boolean {
  const addresses = findAddressTokens(String(entry ?? ''));
  return addresses.some((address) => {
    const domain = address.slice(address.lastIndexOf('@') + 1).trim().toLowerCase().replace(trailingRun('.', false), '');
    return domain === 'example' || domain.endsWith('.example');
  });
}

/** `text` with every e-mail address replaced by `[address]`, for a log line. */
export function maskEmailAddresses(text: string): string {
  return replaceAddressTokens(text, '[address]');
}

/** "Hello Claire," or "Hello," without a first name. */
function greetingOf(strings: EmailStrings, firstName: string | null | undefined): string {
  const name = firstName?.trim();
  return name ? interpolate(strings.common.labels.greetingHelloName, { name }) : strings.common.labels.greetingHello;
}

/** How many recipient entries an e-mail names. A log line prints this count, never the addresses. */
function recipientCount(to: Recipient): number {
  return Array.isArray(to) ? to.length : 1;
}

/** What a transport is built from, kept in memory only (it covers the secrets). */
function fingerprintOf(choice: EmailTransportChoice): string {
  const { lines: _lines, ...settings } = choice;
  return createHash('sha256').update(JSON.stringify(settings)).digest('hex');
}

@Injectable()
export class EmailService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EmailService.name);
  /**
   * The transport of the settings that applied at the last send. Before each send the settings
   * are resolved again (the file, else this process's snapshot of the database, else the default)
   * and the transport is rebuilt when they changed; a send already begun ends on its transport.
   */
  private transport: EmailTransport;
  private transportFingerprint: string;
  /** The log lines of the transport choice last written: written again only when they change. */
  private loggedChoice: string | null = null;
  private readonly snapshot: InstallationSettingsSnapshot;
  private readonly emailOverride: string | null;

  // Queue + rate limiting, per API process (with several processes each paces its own queue;
  // Resend 429 answers are retried). A stop waits for the queue to empty (`drain`).
  private emailQueue: QueuedEmail[] = [];
  private isProcessingQueue = false;
  private nextSendAtMs = 0;

  private RATE_LIMIT_DELAY_MS: number;
  private readonly RATE_LIMIT_MAX_RETRIES: number;
  private readonly RETRY_CONFIG: EmailRetryConfig;

  constructor(
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly storage?: StorageService,
    /** Another snapshot than this process's one (a spec standing for a second process). */
    @Optional() @Inject(INSTALLATION_SETTINGS_SNAPSHOT) snapshot?: InstallationSettingsSnapshot,
  ) {
    this.snapshot = snapshot ?? installationSettingsSnapshot;
    // The start-up arrests of the file throw here, as before the settings existed. The choice is
    // written in the log once the database is read (onApplicationBootstrap), or at the first send.
    const choice = chooseEmailTransport(resolvedEmailSettings(this.snapshot));
    this.transport = buildEmailTransport(choice);
    this.transportFingerprint = fingerprintOf(choice);
    this.emailOverride = process.env.EMAIL_OVERRIDE?.trim() || null;
    this.RATE_LIMIT_DELAY_MS = this.readPositiveIntEnv(
      'EMAIL_QUEUE_MIN_INTERVAL_MS',
      this.transport.defaultMinIntervalMs,
    );
    this.RATE_LIMIT_MAX_RETRIES = this.readPositiveIntEnv('EMAIL_RATE_LIMIT_MAX_RETRIES', 5);
    this.RETRY_CONFIG = {
      baseMs: this.readPositiveIntEnv('EMAIL_RATE_LIMIT_RETRY_BASE_MS', 1_500),
      maxMs: this.readPositiveIntEnv('EMAIL_RATE_LIMIT_RETRY_MAX_MS', 30_000),
      jitterMs: this.readPositiveIntEnv('EMAIL_RATE_LIMIT_RETRY_JITTER_MS', 250),
    };

    if (this.emailOverride) {
      this.logger.warn('Email override active: all emails will be sent to the override address');
    }
  }

  /**
   * Queues an e-mail. Recipients on a reserved `.example` domain are left out first, before
   * `EMAIL_OVERRIDE` applies; when none is left, nothing is sent and the call resolves.
   */
  async send(options: SendEmailOptions): Promise<void> {
    const to = Array.isArray(options.to) ? options.to : [options.to];
    const kept = to.filter((entry) => !isExampleRecipient(entry));
    if (kept.length < to.length) {
      if (kept.length === 0) {
        this.logger.log(`E-mail not sent: its ${to.length} recipient(s) are on reserved .example domains`);
        return;
      }
      this.logger.log(`${to.length - kept.length} recipient(s) on reserved .example domains left out of an e-mail`);
      options = { ...options, to: kept };
    }
    return new Promise((resolve, reject) => {
      this.emailQueue.push({ options, resolve, reject });
      void this.processQueue();
    });
  }

  /** The installation settings are read before the API listens (main.ts): the choice they make. */
  onApplicationBootstrap(): void {
    this.currentTransport();
  }

  /**
   * The transport of the settings that apply now: rebuilt when they changed since the last one,
   * the pace of the queue with it (unless EMAIL_QUEUE_MIN_INTERVAL_MS sets it). The choice is
   * written in the log the first time and when it changes. Never throws: a setting that cannot
   * apply leaves e-mail off, with its reason in the log.
   */
  private currentTransport(): EmailTransport {
    let choice: EmailTransportChoice;
    try {
      choice = chooseEmailTransport(resolvedEmailSettings(this.snapshot));
    } catch (error) {
      choice = { kind: 'disabled', message: 'Email service is not configured.', lines: [{ level: 'warn', message: error instanceof Error ? error.message : String(error) }] };
    }
    const fingerprint = fingerprintOf(choice);
    if (fingerprint !== this.transportFingerprint) {
      this.transport = buildEmailTransport(choice);
      this.transportFingerprint = fingerprint;
      this.RATE_LIMIT_DELAY_MS = this.readPositiveIntEnv('EMAIL_QUEUE_MIN_INTERVAL_MS', this.transport.defaultMinIntervalMs);
    }
    const logged = JSON.stringify(choice.lines);
    if (logged !== this.loggedChoice) {
      this.loggedChoice = logged;
      logEmailTransportChoice(this.logger, choice.lines);
    }
    return this.transport;
  }

  /** The transport in use (`smtp`, `resend`, `disabled`), for log lines about a failed send. */
  get transportName(): string {
    return this.currentTransport().name;
  }

  /** Emails queued or being sent. */
  pendingCount(): number {
    return this.emailQueue.length + (this.isProcessingQueue ? 1 : 0);
  }

  /**
   * At a stop (main.ts): waits until the queued emails are sent, or `deadlineAt` (ms) passes.
   * Returns how many were left unsent, logged: the process is about to exit and they are lost.
   */
  async drain(deadlineAt: number): Promise<number> {
    while (this.pendingCount() > 0 && Date.now() < deadlineAt) {
      await sleep(Math.min(50, Math.max(1, deadlineAt - Date.now())));
    }
    const left = this.pendingCount();
    if (left > 0) {
      this.logger.warn(`${left} email(s) not sent: the API process stopped before the queue emptied`);
    }
    return left;
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    try {
      while (this.emailQueue.length > 0) {
        const item = this.emailQueue.shift()!;
        try {
          await this.sendWithRateLimitRetry(item.options);
          item.resolve();
        } catch (err) {
          item.reject(this.normalizeError(err));
        }
      }
    } finally {
      this.isProcessingQueue = false;
      if (this.emailQueue.length > 0) {
        void this.processQueue();
      }
    }
  }

  private async sendWithRateLimitRetry(options: SendEmailOptions): Promise<void> {
    // The settings of now, for this e-mail and its retries.
    const transport = this.currentTransport();
    let attempt = 0;
    while (true) {
      await this.waitForSendSlot();
      try {
        await this.sendImmediate(options, transport);
        return;
      } catch (err) {
        const normalized = this.normalizeError(err);
        const retryDelayMs = transport.getRetryDelayMs(normalized, attempt, this.RETRY_CONFIG);
        if (retryDelayMs === null || attempt >= this.RATE_LIMIT_MAX_RETRIES) {
          throw normalized;
        }

        attempt += 1;
        this.logger.warn(
          `${transport.name} delivery throttled for ${recipientCount(options.to)} recipient(s); retry ${attempt}/${this.RATE_LIMIT_MAX_RETRIES} in ${retryDelayMs}ms`,
        );

        this.deferNextSendUntil(Date.now() + retryDelayMs);
        await sleep(retryDelayMs);
      }
    }
  }

  private async waitForSendSlot(): Promise<void> {
    const now = Date.now();
    const waitMs = this.nextSendAtMs - now;
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    this.nextSendAtMs = Date.now() + this.RATE_LIMIT_DELAY_MS;
  }

  private deferNextSendUntil(timestampMs: number): void {
    this.nextSendAtMs = Math.max(this.nextSendAtMs, timestampMs);
  }

  private async sendImmediate(options: SendEmailOptions, transport: EmailTransport): Promise<void> {
    const originalTo = Array.isArray(options.to) ? options.to : [options.to];

    let resolved = options;
    if (this.emailOverride) {
      resolved = {
        ...options,
        to: [this.emailOverride],
        subject: `[To: ${originalTo.join(', ')}] ${options.subject}`,
      };
      this.logger.debug('Email redirected to the override address');
    }

    this.logger.debug(
      `Sending email via ${transport.name} to ${recipientCount(resolved.to)} recipient(s)`,
    );
    await transport.send(resolved);
  }

  /**
   * The test of the installation's e-mail settings: one message to `recipient` (the person who
   * asks), with the settings `resolved` (those of the page, saved or not), through a transport of
   * its own, out of the queue, with short waits and a deadline. EMAIL_OVERRIDE applies as to any
   * send. An address on a reserved `.example` domain receives nothing. Never rejects, and never
   * returns, keeps or logs what the provider said: a code only (email-test.ts).
   */
  async sendTest(
    resolved: ResolvedDomain,
    recipient: { email: string | null; locale?: string | null },
    deadlineMs: number = EMAIL_TEST_DEADLINE_MS,
  ): Promise<EmailTestResult> {
    const done = (code?: EmailTestResult['code']): EmailTestResult => ({ ok: !code, ...(code ? { code } : {}), tested_at: new Date().toISOString() });
    const to = recipient.email?.trim() ?? '';
    if (!to || isExampleRecipient(to)) return done('email_test_recipient_not_real');

    let choice: EmailTransportChoice;
    try {
      choice = chooseEmailTransport(resolved);
    } catch {
      return done('email_test_incomplete');
    }
    if (choice.kind === 'disabled') return done('email_test_incomplete');
    const provider = choice.kind;
    const transport = buildEmailTransport(choice, EMAIL_TEST_TIMEOUTS);

    const strings = getEmailStrings(recipient.locale ?? undefined).installation.testMessage;
    const body = `
      ${buildEmailIntro({ title: strings.subject })}
      ${buildParagraphs([strings.sentence])}
    `;
    const wrapper = emailWrapper(body, { locale: recipient.locale ?? undefined });
    let message: SendEmailOptions = { to, subject: strings.subject, html: wrapper.html, text: strings.sentence, attachments: wrapper.attachments };
    if (this.emailOverride) message = { ...message, to: [this.emailOverride], subject: `[To: ${to}] ${message.subject}` };

    const abort = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), deadlineMs);
    });
    const sent = (transport instanceof ResendTransport || transport instanceof SmtpTransport
      ? transport.send(message, abort.signal)
      : transport.send(message))
      .then(() => null, (error: unknown) => ({ error }));
    try {
      const outcome = await Promise.race([sent, deadline]);
      if (outcome === 'timeout') {
        // Aborting ends the send: Resend's request is cancelled, the SMTP socket destroyed at once
        // (EMAIL_TEST_TIMEOUTS.socketCloseTimeout). The send then settles with an abort, unread.
        abort.abort();
        this.logger.warn(`Email test failed: email_test_timeout (${provider}, deadline)`);
        return done('email_test_timeout');
      }
      if (outcome) {
        const code = emailTestCode(provider, outcome.error);
        const detail = emailTestLogDetail(provider, outcome.error);
        this.logger.warn(`Email test failed: ${code} (${provider}${detail ? ` ${detail}` : ''})`);
        return done(code);
      }
      this.logger.log(`Email test sent via ${provider}`);
      return { ...done(), redirected: !!this.emailOverride };
    } finally {
      // nodemailer closes the SMTP connection itself once the send ends, sent, failed or aborted.
      if (timer) clearTimeout(timer);
    }
  }

  /** A tenant's e-mail branding (logo, colour, organisation name); the product's without a tenant. */
  async tenantBranding(tenantId: string | null | undefined): Promise<EmailBranding | undefined> {
    if (!tenantId || !this.dataSource || !this.storage) return undefined;
    return loadTenantEmailBranding((sql, values) => this.dataSource!.query(sql, values), this.storage, tenantId);
  }

  async sendPasswordResetEmail(params: {
    to: string;
    resetUrl: string;
    expiresInMinutes?: number;
    firstName?: string | null;
    branding?: EmailBranding;
    /** The tenant whose branding and organisation name the e-mail takes, when `branding` is not given. */
    tenantId?: string | null;
    locale?: string;
  }) {
    const strings = getEmailStrings(params.locale);
    const s = strings.auth.passwordReset;
    const branding = params.branding ?? await this.tenantBranding(params.tenantId);
    const pc = branding?.primaryColor ?? DEFAULT_EMAIL_PRIMARY_COLOR;
    const subject = interpolate(s.subject, { organisation: emailWorkspaceName(branding) });
    const greeting = greetingOf(strings, params.firstName);
    const intro = interpolate(s.intro, { duration: formatEmailDuration(params.expiresInMinutes ?? 60, params.locale) });
    const button = { label: strings.common.buttons.resetPassword, url: params.resetUrl };
    const body = `
      ${buildEmailIntro({ title: subject })}
      ${buildParagraphs([greeting, intro])}
      ${buildActionButtons([button], pc, { marginTop: 4 })}
      ${buildUrlPanel(strings.common.labels.copyLink, params.resetUrl, pc)}
      ${buildSurfacePanel({
        marginTop: 20,
        tone: 'warning',
        contentHtml: `<p style="margin:0;">${escapeHtml(s.ignore)}</p>`,
      })}
    `;
    // No notification preferences link: this e-mail is not a notification.
    const wrapper = emailWrapper(body, { branding, locale: params.locale });
    const text = [
      greeting,
      intro,
      interpolate(strings.common.labels.linkText, button),
      s.ignore,
    ].join('\n\n');
    const from = workspaceEmailSender(branding?.organisationName);
    await this.send({ to: params.to, subject, html: wrapper.html, text, attachments: wrapper.attachments, ...(from ? { from } : {}) });
  }

  /**
   * The link that confirms the link of an existing account to the Microsoft account that signed in
   * with its address. Sent to the account's address only.
   */
  async sendEntraLinkConfirmationEmail(params: {
    to: string;
    confirmUrl: string;
    expiresInMinutes?: number;
    /** The Microsoft account that asked for the link, as the directory names it. */
    microsoftAccount: { name: string | null; username: string | null };
    /** When the link was asked for. */
    requestedAt: Date;
    firstName?: string | null;
    branding?: EmailBranding;
    /** The tenant whose branding and organisation name the e-mail takes, when `branding` is not given. */
    tenantId?: string | null;
    locale?: string;
  }) {
    const { microsoftAccount, ...rest } = params;
    await this.sendLinkConfirmation({ ...rest, identity: microsoftAccount, texts: getEmailStrings(params.locale).auth.entraLinkConfirmation });
  }

  /** The same for an account of the workspace's OpenID Connect server, named as the workspace names it. */
  async sendSsoLinkConfirmationEmail(params: {
    to: string;
    confirmUrl: string;
    expiresInMinutes?: number;
    /** The name the workspace gave its server ("Keycloak"). */
    provider: string;
    identity: { name: string | null; username: string | null };
    requestedAt: Date;
    firstName?: string | null;
    branding?: EmailBranding;
    tenantId?: string | null;
    locale?: string;
  }) {
    const { provider, ...rest } = params;
    // The name is written first: the texts then read like those of Microsoft.
    const texts = Object.fromEntries(
      Object.entries(getEmailStrings(params.locale).auth.ssoLinkConfirmation).map(([key, text]) => [key, text.split('{{provider}}').join(provider)]),
    ) as EmailStrings['auth']['entraLinkConfirmation'];
    await this.sendLinkConfirmation({ ...rest, texts });
  }

  private async sendLinkConfirmation(params: {
    to: string;
    confirmUrl: string;
    expiresInMinutes?: number;
    identity: { name: string | null; username: string | null };
    requestedAt: Date;
    firstName?: string | null;
    branding?: EmailBranding;
    tenantId?: string | null;
    locale?: string;
    texts: EmailStrings['auth']['entraLinkConfirmation'];
  }) {
    const strings = getEmailStrings(params.locale);
    const s = params.texts;
    const branding = params.branding ?? await this.tenantBranding(params.tenantId);
    const pc = branding?.primaryColor ?? DEFAULT_EMAIL_PRIMARY_COLOR;
    const subject = interpolate(s.subject, { organisation: emailWorkspaceName(branding) });
    const greeting = greetingOf(strings, params.firstName);
    const intro = interpolate(s.intro, { duration: formatEmailDuration(params.expiresInMinutes ?? 60, params.locale) });
    const { name, username } = params.identity;
    const account = name && username ? `${name} (${username})` : name || username || '';
    // Which account asked, when: several accounts of a directory may carry one address.
    const requestedBy = account
      ? [interpolate(s.requestedBy, { account, date: formatEmailDateTime(params.requestedAt, params.locale) })]
      : [];
    const button = { label: s.button, url: params.confirmUrl };
    const body = `
      ${buildEmailIntro({ title: subject })}
      ${buildParagraphs([greeting, intro, ...requestedBy])}
      ${buildActionButtons([button], pc, { marginTop: 4 })}
      ${buildUrlPanel(strings.common.labels.copyLink, params.confirmUrl, pc)}
      ${buildSurfacePanel({
        marginTop: 20,
        tone: 'warning',
        contentHtml: `<p style="margin:0;">${escapeHtml(s.ignore)}</p>`,
      })}
    `;
    // No notification preferences link: this e-mail is not a notification.
    const wrapper = emailWrapper(body, { branding, locale: params.locale });
    const text = [
      greeting,
      intro,
      ...requestedBy,
      interpolate(strings.common.labels.linkText, button),
      s.ignore,
    ].join('\n\n');
    const from = workspaceEmailSender(branding?.organisationName);
    await this.send({ to: params.to, subject, html: wrapper.html, text, attachments: wrapper.attachments, ...(from ? { from } : {}) });
  }

  async sendUserInviteEmail(params: {
    to: string;
    inviteUrl: string;
    expiresInMinutes?: number;
    firstName?: string | null;
    /** The administrator who invites, by name. */
    inviterName?: string | null;
    branding?: EmailBranding;
    /** The tenant whose branding and organisation name the e-mail takes, when `branding` is not given. */
    tenantId?: string | null;
    locale?: string;
  }) {
    const strings = getEmailStrings(params.locale);
    const s = strings.auth.userInvite;
    const branding = params.branding ?? await this.tenantBranding(params.tenantId);
    const pc = branding?.primaryColor ?? DEFAULT_EMAIL_PRIMARY_COLOR;
    const organisation = emailWorkspaceName(branding);
    const subject = interpolate(s.subject, { organisation });
    const greeting = greetingOf(strings, params.firstName);
    const place = branding?.organisationName ? interpolate(s.placeWorkspace, { organisation }) : s.placeProduct;
    const inviterName = params.inviterName?.trim();
    const intro = [
      inviterName ? interpolate(s.intro, { inviterName, place }) : interpolate(s.introNoInviter, { place }),
      interpolate(s.password, { duration: formatEmailDuration(params.expiresInMinutes ?? 60, params.locale) }),
    ].join(' ');
    const button = { label: strings.common.buttons.setPassword, url: params.inviteUrl };
    const body = `
      ${buildEmailIntro({ title: subject })}
      ${buildParagraphs([greeting, intro])}
      ${buildActionButtons([button], pc, { marginTop: 4 })}
      ${buildUrlPanel(strings.common.labels.copyLink, params.inviteUrl, pc)}
      <p style="margin:20px 0 14px 0;">${escapeHtml(s.signIn)}</p>
    `;
    // No notification preferences link: the person has no account to set them in yet.
    const wrapper = emailWrapper(body, { branding, locale: params.locale });
    const text = [
      greeting,
      intro,
      interpolate(strings.common.labels.linkText, button),
      s.signIn,
    ].join('\n\n');
    const from = workspaceEmailSender(branding?.organisationName);
    await this.send({ to: params.to, subject, html: wrapper.html, text, attachments: wrapper.attachments, ...(from ? { from } : {}) });
  }

  /**
   * The invitation of a person who signs in with Microsoft Entra, or with the workspace's OpenID
   * Connect server when `provider` names it: no link to set a password, a button to the workspace
   * address, where they choose "Sign in with Microsoft" (or with that server).
   */
  async sendUserMicrosoftInviteEmail(params: {
    to: string;
    /** The workspace address (the tenant's own address). */
    signInUrl: string;
    /** The name the workspace gave its OpenID Connect server; absent for Microsoft. */
    provider?: string;
    firstName?: string | null;
    inviterName?: string | null;
    branding?: EmailBranding;
    /** The tenant whose branding and organisation name the e-mail takes, when `branding` is not given. */
    tenantId?: string | null;
    locale?: string;
  }) {
    const strings = getEmailStrings(params.locale);
    const invite = strings.auth.userInviteMicrosoft;
    const branding = params.branding ?? await this.tenantBranding(params.tenantId);
    const pc = branding?.primaryColor ?? DEFAULT_EMAIL_PRIMARY_COLOR;
    const organisation = emailWorkspaceName(branding);
    const subject = interpolate(invite.subject, { organisation });
    const greeting = greetingOf(strings, params.firstName);
    const place = branding?.organisationName ? interpolate(invite.placeWorkspace, { organisation }) : invite.placeProduct;
    const inviterName = params.inviterName?.trim();
    const intro = inviterName ? interpolate(invite.intro, { inviterName, place }) : interpolate(invite.introNoInviter, { place });
    const signIn = params.provider ? interpolate(invite.signInWithProvider, { provider: params.provider }) : invite.signIn;
    const button = { label: interpolate(strings.common.buttons.openWorkspace, { organisation }), url: params.signInUrl };
    const body = `
      ${buildEmailIntro({ title: subject })}
      ${buildParagraphs([greeting, intro, signIn])}
      ${buildActionButtons([button], pc, { marginTop: 4 })}
      ${buildUrlPanel(invite.address, params.signInUrl, pc)}
    `;
    // No notification preferences link: the person has no account to set them in yet.
    const wrapper = emailWrapper(body, { branding, locale: params.locale });
    const text = [
      greeting,
      intro,
      signIn,
      interpolate(invite.textAction, { organisation, url: params.signInUrl }),
    ].join('\n\n');
    const from = workspaceEmailSender(branding?.organisationName);
    await this.send({ to: params.to, subject, html: wrapper.html, text, attachments: wrapper.attachments, ...(from ? { from } : {}) });
  }

  private normalizeError(err: unknown): DeliveryError {
    if (err instanceof Error) return err as DeliveryError;
    if (typeof err === 'string') return new Error(err) as DeliveryError;

    if (err && typeof err === 'object') {
      const source = err as {
        name?: unknown;
        message?: unknown;
        code?: unknown;
        responseCode?: unknown;
      };
      const error = new Error(
        typeof source.message === 'string' ? source.message : 'Unknown email send error',
      ) as DeliveryError;
      if (typeof source.name === 'string') error.name = source.name;
      if (typeof source.code === 'string') error.code = source.code;
      if (typeof source.responseCode === 'number') error.responseCode = source.responseCode;
      return error;
    }

    return new Error('Unknown email send error') as DeliveryError;
  }

  private readPositiveIntEnv(name: string, fallback: number): number {
    const raw = process.env[name];
    if (!raw || raw.trim().length === 0) return fallback;

    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      this.logger.warn(`${name} is invalid (${raw}); using default ${fallback}`);
      return fallback;
    }
    return parsed;
  }
}
