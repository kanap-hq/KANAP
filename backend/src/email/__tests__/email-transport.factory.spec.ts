import * as assert from 'node:assert/strict';
import { Logger, type LoggerService } from '@nestjs/common';
import { hasConfiguredEmailTransport, workspaceEmailSender } from '../email-config';
import { EmailService } from '../email.service';
import { createEmailTransport } from '../transports/email-transport.factory';
import { ResendTransport } from '../transports/resend.transport';

// The choice of the e-mail transport from the configuration file, with nothing stored in the
// database, in both modes: for each combination of variables an installation may have, the
// transport, its settings, the start-up arrests, the switch of the features and the log lines. An
// installation whose file defines the e-mail keeps all of them on update.

const ENV_KEYS = [
  'DEPLOYMENT_MODE',
  'RESEND_API_KEY',
  'RESEND_FROM_EMAIL',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_PASS',
  'SMTP_FROM',
  'EMAIL_OVERRIDE',
  'EMAIL_QUEUE_MIN_INTERVAL_MS',
];

const HOST = 'smtp.example.com';
const FROM = 'Kadratis <noreply@example.com>';

type Row = {
  label: string;
  env: Record<string, string>;
  /** The transport, or the start-up arrest. */
  transport: string | { fatal: string };
  /** SMTP: host:port secure auth from; Resend: its sender. */
  settings?: string;
  /** The switch of the features; not compared when the start stops (the API never serves). */
  enabled?: boolean;
  /** The workspace sender of an organisation called Acme. */
  sender?: string;
  lines: string[];
};

const SINGLE = { DEPLOYMENT_MODE: 'single-tenant' };
const MULTI = { DEPLOYMENT_MODE: 'multi-tenant' };
const SMTP = { SMTP_HOST: HOST, SMTP_FROM: FROM };
const RESEND = { RESEND_API_KEY: 're_test' };
const NONE_LINE = 'warn No outbound email transport configured; email sending is disabled.';

const TABLE: Row[] = [
  {
    label: 'on-premise, SMTP complete',
    env: { ...SINGLE, ...SMTP },
    transport: 'smtp',
    settings: `${HOST}:587 secure=false auth=none from=${FROM}`,
    enabled: true,
    lines: [`log Email transport selected: smtp (${HOST}:587, secure=false)`],
  },
  {
    label: 'on-premise, SMTP with user, password, port 465',
    env: { ...SINGLE, ...SMTP, SMTP_PORT: '465', SMTP_USER: 'mailer', SMTP_PASSWORD: 'pw' },
    transport: 'smtp',
    settings: `${HOST}:465 secure=true auth=mailer from=${FROM}`,
    enabled: true,
    lines: [`log Email transport selected: smtp (${HOST}:465, secure=true)`],
  },
  {
    label: 'on-premise, SMTP_SECURE set against the port',
    env: { ...SINGLE, ...SMTP, SMTP_PORT: '465', SMTP_SECURE: 'false' },
    transport: 'smtp',
    settings: `${HOST}:465 secure=false auth=none from=${FROM}`,
    enabled: true,
    lines: [`log Email transport selected: smtp (${HOST}:465, secure=false)`],
  },
  {
    label: 'on-premise, a port read as today (12abc is 12)',
    env: { ...SINGLE, ...SMTP, SMTP_PORT: '12abc' },
    transport: 'smtp',
    settings: `${HOST}:12 secure=false auth=none from=${FROM}`,
    enabled: true,
    lines: [`log Email transport selected: smtp (${HOST}:12, secure=false)`],
  },
  {
    label: 'on-premise, the former name SMTP_PASS',
    env: { ...SINGLE, ...SMTP, SMTP_PORT: '465', SMTP_USER: 'mailer', SMTP_PASS: 'pw' },
    transport: 'smtp',
    settings: `${HOST}:465 secure=true auth=mailer from=${FROM}`,
    enabled: true,
    lines: ['warn SMTP_PASS is deprecated; use SMTP_PASSWORD instead.', `log Email transport selected: smtp (${HOST}:465, secure=true)`],
  },
  {
    label: 'on-premise, SMTP_PASSWORD wins over SMTP_PASS',
    env: { ...SINGLE, ...SMTP, SMTP_USER: 'mailer', SMTP_PASSWORD: 'pw', SMTP_PASS: 'other' },
    transport: 'smtp',
    settings: `${HOST}:587 secure=false auth=mailer from=${FROM}`,
    enabled: true,
    lines: [`log Email transport selected: smtp (${HOST}:587, secure=false)`],
  },
  {
    label: 'on-premise, the host only',
    env: { ...SINGLE, SMTP_HOST: HOST },
    transport: 'disabled',
    enabled: false,
    lines: ['warn SMTP configuration incomplete; SMTP_FROM is required.', NONE_LINE],
  },
  {
    label: 'on-premise, the sender only',
    env: { ...SINGLE, SMTP_FROM: FROM },
    transport: 'disabled',
    enabled: false,
    lines: ['warn SMTP configuration incomplete; SMTP_HOST is required.', NONE_LINE],
  },
  {
    label: 'on-premise, a user without a password',
    env: { ...SINGLE, ...SMTP, SMTP_USER: 'mailer' },
    transport: { fatal: 'FATAL: SMTP_USER and SMTP_PASSWORD must be set together' },
    lines: [],
  },
  {
    label: 'on-premise, a password without a user',
    env: { ...SINGLE, ...SMTP, SMTP_PASSWORD: 'pw' },
    transport: { fatal: 'FATAL: SMTP_USER and SMTP_PASSWORD must be set together' },
    lines: [],
  },
  {
    label: 'on-premise, a port that cannot be read',
    env: { ...SINGLE, ...SMTP, SMTP_PORT: 'abc' },
    transport: { fatal: 'FATAL: SMTP_PORT must be a positive integer' },
    lines: [],
  },
  {
    label: 'on-premise, port zero',
    env: { ...SINGLE, ...SMTP, SMTP_PORT: '0' },
    transport: { fatal: 'FATAL: SMTP_PORT must be a positive integer' },
    lines: [],
  },
  {
    label: 'on-premise, an unreadable port without a host',
    env: { ...SINGLE, SMTP_PORT: 'abc' },
    transport: 'disabled',
    enabled: false,
    lines: ['warn SMTP configuration incomplete; SMTP_HOST is required.', NONE_LINE],
  },
  {
    label: 'on-premise, Resend only',
    env: { ...SINGLE, ...RESEND },
    transport: 'resend',
    settings: 'from=Kadratis <no-reply@kadratis.com>',
    enabled: true,
    lines: ['log Email transport selected: resend'],
  },
  {
    label: 'on-premise, Resend with its sender',
    env: { ...SINGLE, ...RESEND, RESEND_FROM_EMAIL: 'Acme <mail@acme.test>' },
    transport: 'resend',
    settings: 'from=Acme <mail@acme.test>',
    enabled: true,
    lines: ['log Email transport selected: resend'],
  },
  {
    label: 'on-premise, both: SMTP wins',
    env: { ...SINGLE, ...SMTP, ...RESEND },
    transport: 'smtp',
    settings: `${HOST}:587 secure=false auth=none from=${FROM}`,
    enabled: true,
    lines: [`log Email transport selected: smtp (${HOST}:587, secure=false)`],
  },
  {
    label: 'on-premise, Resend and an incomplete SMTP',
    env: { ...SINGLE, SMTP_HOST: HOST, ...RESEND },
    transport: 'resend',
    settings: 'from=Kadratis <no-reply@kadratis.com>',
    enabled: true,
    lines: ['warn SMTP configuration incomplete; SMTP_FROM is required.', 'log Email transport selected: resend'],
  },
  {
    label: 'on-premise, the Resend sender without a key',
    env: { ...SINGLE, RESEND_FROM_EMAIL: 'Acme <mail@acme.test>' },
    transport: 'disabled',
    enabled: false,
    lines: [NONE_LINE],
  },
  {
    label: 'on-premise, nothing',
    env: { ...SINGLE },
    transport: 'disabled',
    enabled: false,
    lines: [NONE_LINE],
  },
  {
    label: 'cloud, SMTP only: ignored',
    env: { ...MULTI, ...SMTP },
    transport: 'disabled',
    enabled: false,
    sender: '"Acme via Kadratis" <no-reply@kadratis.com>',
    lines: ['warn SMTP configuration is ignored in multi-tenant deployments; cloud email remains on Resend.', NONE_LINE],
  },
  {
    label: 'cloud, an incomplete SMTP pair does not stop the start',
    env: { ...MULTI, ...SMTP, SMTP_USER: 'mailer', SMTP_PORT: 'abc' },
    transport: 'disabled',
    enabled: false,
    sender: '"Acme via Kadratis" <no-reply@kadratis.com>',
    lines: ['warn SMTP configuration is ignored in multi-tenant deployments; cloud email remains on Resend.', NONE_LINE],
  },
  {
    label: 'cloud, Resend',
    env: { ...MULTI, ...RESEND, RESEND_FROM_EMAIL: 'Kadratis <mail@kadratis.test>' },
    transport: 'resend',
    settings: 'from=Kadratis <mail@kadratis.test>',
    enabled: true,
    sender: '"Acme via Kadratis" <mail@kadratis.test>',
    lines: ['log Email transport selected: resend'],
  },
  {
    label: 'cloud, Resend and SMTP',
    env: { ...MULTI, ...SMTP, ...RESEND },
    transport: 'resend',
    settings: 'from=Kadratis <no-reply@kadratis.com>',
    enabled: true,
    sender: '"Acme via Kadratis" <no-reply@kadratis.com>',
    lines: ['warn SMTP configuration is ignored in multi-tenant deployments; cloud email remains on Resend.', 'log Email transport selected: resend'],
  },
  {
    label: 'cloud, the mode unset is the cloud',
    env: { ...RESEND },
    transport: 'resend',
    settings: 'from=Kadratis <no-reply@kadratis.com>',
    enabled: true,
    sender: '"Acme via Kadratis" <no-reply@kadratis.com>',
    lines: ['log Email transport selected: resend'],
  },
  {
    label: 'cloud, nothing',
    env: { ...MULTI },
    transport: 'disabled',
    enabled: false,
    sender: '"Acme via Kadratis" <no-reply@kadratis.com>',
    lines: [NONE_LINE],
  },
];

async function withEnv(values: Record<string, string>, run: () => void | Promise<void>): Promise<void> {
  const previous = new Map(ENV_KEYS.map((key) => [key, process.env[key]] as const));
  try {
    for (const key of ENV_KEYS) {
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key];
    }
    await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** The log lines of the e-mail service and of the transport choice, `<level> <message>`. */
function captureLines(): string[] {
  const lines: string[] = [];
  const record = (level: string) => (message: unknown) => {
    lines.push(`${level} ${String(message)}`);
  };
  const logger: LoggerService = {
    log: record('log'),
    warn: record('warn'),
    error: record('error'),
    debug: () => undefined,
    verbose: () => undefined,
    fatal: record('fatal'),
  };
  Logger.overrideLogger(logger);
  return lines;
}

/** What a transport sends with, read from the transport the e-mail service holds. */
function settingsOf(transport: any): string | undefined {
  if (transport.name === 'smtp') {
    const options = transport.transporter.options;
    return `${options.host}:${options.port} secure=${options.secure} auth=${options.auth?.user ?? 'none'} from=${transport.defaultFrom}`;
  }
  if (transport.name === 'resend') return `from=${transport.defaultFrom}`;
  return undefined;
}

async function testRow(row: Row) {
  await withEnv(row.env, async () => {
    if (row.enabled !== undefined) assert.equal(hasConfiguredEmailTransport(), row.enabled, `${row.label}: the e-mail switch`);
    assert.equal(workspaceEmailSender('Acme'), row.sender, `${row.label}: the workspace sender`);

    // The service, as the API builds it at start.
    const lines = captureLines();
    try {
      if (typeof row.transport !== 'string') {
        assert.throws(() => new EmailService(), (error: Error) => error.message === (row.transport as { fatal: string }).fatal, `${row.label}: the start stops`);
        return;
      }
      const service = new EmailService();
      assert.equal(service.transportName, row.transport, `${row.label}: the transport`);
      assert.equal(settingsOf((service as any).transport), row.settings, `${row.label}: the transport's settings`);
      // A second reading writes nothing more.
      assert.equal(service.transportName, row.transport);
      assert.deepEqual(lines, row.lines, `${row.label}: the log lines`);
    } finally {
      Logger.overrideLogger(false);
    }

    // The factory alone gives the same transport and the same lines.
    const factoryLines: string[] = [];
    const logger = {
      log: (message: unknown) => factoryLines.push(`log ${String(message)}`),
      warn: (message: unknown) => factoryLines.push(`warn ${String(message)}`),
    } as unknown as Logger;
    if (typeof row.transport !== 'string') {
      assert.throws(() => createEmailTransport(logger), (error: Error) => error.message === (row.transport as { fatal: string }).fatal);
      return;
    }
    const transport = createEmailTransport(logger);
    assert.equal(transport.name, row.transport, `${row.label}: the factory's transport`);
    assert.equal(settingsOf(transport), row.settings, `${row.label}: the factory's settings`);
    assert.deepEqual(factoryLines, row.lines, `${row.label}: the factory's log lines`);
  });
}

async function testDisabledTransportRefuses() {
  await withEnv({ ...MULTI, ...SMTP }, async () => {
    const transport = createEmailTransport({ log: () => undefined, warn: () => undefined } as unknown as Logger);
    await assert.rejects(
      () => transport.send({ to: 'user@example.com', subject: 'Subject', html: '<p>Hello</p>' }),
      (error: any) => error?.code === 'FEATURE_DISABLED',
    );
  });
}

/** Resend drops the second copy of a message by its key: one key for one id and one content, none without an id. */
async function testResendKey() {
  const transport = new ResendTransport('re_spec', 'no-reply@example.test');
  const keys: Array<string | undefined> = [];
  (transport as any).client = { emails: { send: async (_message: unknown, options: { idempotencyKey?: string }) => { keys.push(options.idempotencyKey); return { error: null }; } } };
  const message = { id: 'mail-1', to: 'user@example.test', subject: 'Subject', html: '<p>Hello</p>' };
  for (const sent of [message, message, { ...message, html: '<p>Prepared again</p>' }, { ...message, id: undefined }]) await transport.send(sent);
  assert.equal(keys[0], keys[1]);
  assert.match(keys[0]!, /^[0-9a-f]{64}$/);
  assert.notEqual(keys[2], keys[0]);
  assert.equal(keys[3], undefined);
}

async function run() {
  for (const row of TABLE) await testRow(row);
  await testResendKey();
  await testDisabledTransportRefuses();
  // eslint-disable-next-line no-console
  console.log(`email-transport.factory.spec: ${TABLE.length} combinations hold`);
}

run().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
