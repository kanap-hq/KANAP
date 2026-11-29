import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { mock } from 'node:test';
import { Logger, type LoggerService } from '@nestjs/common';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { Features } from '../../config/features';
import { InstallationSettingsService } from '../../installation/installation-settings.service';
import { InstallationSettingsSnapshot } from '../../installation/installation-settings.snapshot';
import { EmailService } from '../email.service';
import { ResendTransport } from '../transports/resend.transport';
import { SmtpTransport } from '../transports/smtp.transport';

// The e-mail transport follows the settings stored on the screen without a restart:
// - before each send the settings are resolved again and the transport rebuilt when they changed;
// - an e-mail whose send has begun ends on its transport, the next one takes the new one;
// - the pace of the queue follows the transport, unless EMAIL_QUEUE_MIN_INTERVAL_MS sets it;
// - the choice is written in the log once, then only when it changes (a new password: no line);
// - another process follows at its refresh, within 30 seconds (simulated clock), and
//   Features.EMAIL_ENABLED with it.
// The transports are doubles: nothing leaves.

const ENV_KEYS = [
  'DEPLOYMENT_MODE', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD',
  'SMTP_PASS', 'SMTP_FROM', 'EMAIL_OVERRIDE', 'EMAIL_QUEUE_MIN_INTERVAL_MS', 'SETTINGS_ENCRYPTION_SECRET', 'AI_SETTINGS_ENCRYPTION_SECRET',
];
const SAVED = new Map(ENV_KEYS.map((key) => [key, process.env[key]] as const));
for (const key of ENV_KEYS) delete process.env[key];
process.env.DEPLOYMENT_MODE = 'single-tenant';
process.env.SETTINGS_ENCRYPTION_SECRET = 'email-transport-follows-settings-spec';

const SMTP_ROW = { provider: 'smtp', smtp_host: 'first.example.test', smtp_port: 2525, smtp_from: 'Kadratis <noreply@example.test>' };

/** Every message the doubles take, with the transport that took it. */
type Delivery = { via: string; to: unknown };
const deliveries: Delivery[] = [];
let hold: Promise<void> | null = null;
let started: (() => void) | null = null;
const originalSmtpSend = SmtpTransport.prototype.send;
const originalResendSend = ResendTransport.prototype.send;
SmtpTransport.prototype.send = async function send(this: any, options) {
  started?.();
  if (hold) await hold;
  deliveries.push({ via: `smtp ${this.transporter.options.host}:${this.transporter.options.port} ${this.transporter.options.auth?.pass ?? '-'}`, to: options.to });
};
ResendTransport.prototype.send = async function send(this: any, options) {
  deliveries.push({ via: `resend ${this.defaultFrom}`, to: options.to });
};

const lines: string[] = [];
const logger: LoggerService = {
  log: (message: unknown) => { lines.push(`log ${String(message)}`); },
  warn: (message: unknown) => { lines.push(`warn ${String(message)}`); },
  error: (message: unknown) => { lines.push(`error ${String(message)}`); },
  debug: () => undefined,
  verbose: () => undefined,
  fatal: () => undefined,
};
Logger.overrideLogger(logger);

/** Read through a function: an assertion on the getter would narrow its type. */
const nameOf = (service: EmailService): string => service.transportName;
const mail = (to: string) => ({ to, subject: 'Subject', html: '<p>x</p>' });
const selected = () => lines.filter((line) => line.includes('Email transport selected') || line.includes('No outbound'));

async function testRebuildBetweenSends() {
  const snapshot = new InstallationSettingsSnapshot();
  const service = new EmailService(undefined, undefined, snapshot);
  assert.equal(service.transportName, 'disabled', 'nothing stored yet');
  service.onApplicationBootstrap();
  assert.deepEqual(selected(), ['warn No outbound email transport configured; email sending is disabled.'], 'once, after the start');

  snapshot.setRow('email', SMTP_ROW);
  await service.send(mail('first@kadratis.test'));
  assert.deepEqual(deliveries.map((d) => d.via), ['smtp first.example.test:2525 -']);
  assert.equal((service as any).RATE_LIMIT_DELAY_MS, 2_100, 'the pace of SMTP');

  // A new password: a new transport, no new log line.
  snapshot.setRow('email', { ...SMTP_ROW, smtp_user: 'mailer', smtp_password: 'new-password' });
  await service.send(mail('second@kadratis.test'));
  assert.equal(deliveries[1].via, 'smtp first.example.test:2525 new-password');
  assert.equal(selected().length, 2, 'the choice did not change');
  assert.ok(!lines.some((line) => line.includes('new-password')), 'the password is never logged');

  // Resend: another transport, another pace, a new line.
  snapshot.setRow('email', { provider: 'resend', resend_api_key: 're_spec', resend_from_email: 'Acme <mail@acme.test>' });
  await service.send(mail('third@kadratis.test'));
  assert.equal(deliveries[2].via, 'resend Acme <mail@acme.test>');
  assert.equal((service as any).RATE_LIMIT_DELAY_MS, 700, 'the pace of Resend');
  assert.deepEqual(selected().slice(2), ['log Email transport selected: resend']);
  assert.equal(service.transportName, 'resend');
  assert.equal(selected().length, 3, 'reading the name writes nothing more');
  deliveries.length = 0;
}

async function testSendInFlightEndsOnItsTransport() {
  process.env.EMAIL_QUEUE_MIN_INTERVAL_MS = '1';
  try {
    const snapshot = new InstallationSettingsSnapshot();
    snapshot.setRow('email', SMTP_ROW);
    const service = new EmailService(undefined, undefined, snapshot);
    let release!: () => void;
    hold = new Promise<void>((resolve) => { release = resolve; });
    const begun = new Promise<void>((resolve) => { started = resolve; });
    const first = service.send(mail('one@kadratis.test'));
    const second = service.send(mail('two@kadratis.test'));
    await begun;
    started = null;
    snapshot.setRow('email', { ...SMTP_ROW, smtp_host: 'second.example.test' });
    hold = null;
    release();
    await Promise.all([first, second]);
    assert.deepEqual(deliveries.map((d) => [d.via, d.to]), [
      ['smtp first.example.test:2525 -', 'one@kadratis.test'],
      ['smtp second.example.test:2525 -', 'two@kadratis.test'],
    ]);
    assert.equal((service as any).RATE_LIMIT_DELAY_MS, 1, 'EMAIL_QUEUE_MIN_INTERVAL_MS keeps the pace');
  } finally {
    delete process.env.EMAIL_QUEUE_MIN_INTERVAL_MS;
    hold = null;
    deliveries.length = 0;
  }
}

/** A database that answers the row of the e-mail table, as InstallationSettingsService reads it. */
function database(state: { row: Record<string, unknown> | null }) {
  return {
    manager: {
      query: async (sql: string) => (sql.includes('installation_email_settings') && state.row ? [{ id: 'row', ...state.row }] : []),
    },
  };
}

async function testAnotherProcessFollowsAtItsRefresh() {
  const cipher = new AiSecretCipherService();
  const stored: { row: Record<string, unknown> | null } = { row: null };
  const savedSwitch = Features.EMAIL_ENABLED;
  const first = { snapshot: new InstallationSettingsSnapshot() };
  const second = { snapshot: new InstallationSettingsSnapshot() };
  const firstSettings = new InstallationSettingsService(database(stored) as any, {} as any, cipher, first.snapshot);
  const secondSettings = new InstallationSettingsService(database(stored) as any, {} as any, cipher, second.snapshot);
  const firstEmail = new EmailService(undefined, undefined, first.snapshot);
  const secondEmail = new EmailService(undefined, undefined, second.snapshot);
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    await firstSettings.start({ warn: false });
    await secondSettings.start({ warn: false });
    assert.deepEqual([firstEmail.transportName, secondEmail.transportName], ['disabled', 'disabled']);

    // The first process writes (the controller refreshes it once the response is sent).
    stored.row = { ...SMTP_ROW, smtp_user: 'mailer', smtp_password_encrypted: cipher.encrypt('pw') };
    await firstSettings.refresh();
    assert.equal(firstEmail.transportName, 'smtp', 'the writing process at once');
    assert.equal(Features.EMAIL_ENABLED, true, 'EMAIL_ENABLED without a restart');
    assert.equal(secondEmail.transportName, 'disabled', 'the other process until its refresh');
    mock.timers.tick(29_999);
    for (let round = 0; round < 20; round += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(secondEmail.transportName, 'disabled', 'not before 30 seconds');
    mock.timers.tick(1);
    for (let round = 0; round < 200 && nameOf(secondEmail) !== 'smtp'; round += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(secondEmail.transportName, 'smtp', 'within 30 seconds');
    await secondEmail.send(mail('later@kadratis.test'));
    assert.equal(deliveries.at(-1)!.via, 'smtp first.example.test:2525 pw');

    // Emptied: off again.
    stored.row = { ...SMTP_ROW, smtp_host: null };
    await firstSettings.refresh();
    assert.equal(Features.EMAIL_ENABLED, false);
  } finally {
    firstSettings.stop();
    secondSettings.stop();
    mock.timers.reset();
    Features.EMAIL_ENABLED = savedSwitch;
    deliveries.length = 0;
  }
}

async function run() {
  try {
    await testRebuildBetweenSends();
    await testSendInFlightEndsOnItsTransport();
    await testAnotherProcessFollowsAtItsRefresh();
  } finally {
    SmtpTransport.prototype.send = originalSmtpSend;
    ResendTransport.prototype.send = originalResendSend;
    Logger.overrideLogger(false);
    for (const [key, value] of SAVED) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  // eslint-disable-next-line no-console
  console.log('email-transport-follows-settings.spec: ok');
}

run().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
