import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { once } from 'node:events';
import * as net from 'node:net';
import { Logger, type LoggerService } from '@nestjs/common';
import { EMAIL_INSTALLATION_DOMAIN } from '../../installation/email-installation-settings.domain';
import { resolveDomain } from '../../installation/installation-settings';
import { chooseEmailTransport } from '../email-config';
import { EMAIL_TEST_TIMEOUTS } from '../email-test';
import { EmailService } from '../email.service';
import { buildEmailTransport } from '../transports/email-transport.factory';

// The deadline of a Test of the e-mail settings cuts the SMTP connection: once the answer says
// "timeout", the server sees the connection end at once, and the message cannot be delivered
// after that answer. Against a server of this machine (127.0.0.1, a free port) that never
// accepts a message: nothing leaves.

const ENV_KEYS = [
  'DEPLOYMENT_MODE', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_PASS', 'SMTP_FROM', 'RESEND_API_KEY',
  'RESEND_FROM_EMAIL', 'EMAIL_OVERRIDE',
];
const SAVED = new Map(ENV_KEYS.map((key) => [key, process.env[key]] as const));
for (const key of ENV_KEYS) delete process.env[key];
process.env.DEPLOYMENT_MODE = 'single-tenant';

const DEADLINE_MS = 300;
/** How long after the answer the server may still see the connection open. */
const CLOSE_WITHIN_MS = 1_000;

const silent: LoggerService = { log: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, verbose: () => undefined, fatal: () => undefined };
Logger.overrideLogger(silent);

type Server = { port: number; commands: string[]; ended: Promise<number>; close: () => Promise<void> };

/** A server that never greets (`greet: false`), or greets, answers EHLO and then never answers again. */
async function server(greet: boolean): Promise<Server> {
  const commands: string[] = [];
  let ended!: (at: number) => void;
  const endedAt = new Promise<number>((resolve) => { ended = resolve; });
  const sockets = new Set<net.Socket>();
  const tcp = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.on('end', () => ended(Date.now()));
    socket.on('close', () => ended(Date.now()));
    if (!greet) return;
    socket.write('220 spec.local ESMTP\r\n');
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        commands.push(line.split(' ')[0].toUpperCase());
        if (/^(EHLO|HELO)/i.test(line)) socket.write('250 spec.local\r\n');
        // Anything else: no answer.
      }
    });
  });
  tcp.listen(0, '127.0.0.1');
  await once(tcp, 'listening');
  const port = (tcp.address() as net.AddressInfo).port;
  return {
    port,
    commands,
    ended: endedAt,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => tcp.close(() => resolve()));
    },
  };
}

function settingsFor(port: number) {
  return resolveDomain(EMAIL_INSTALLATION_DOMAIN, {
    provider: 'smtp', smtp_host: '127.0.0.1', smtp_port: port, smtp_secure: false, smtp_from: 'Kadratis <noreply@kadratis.test>',
  }, process.env);
}

async function testDeadlineCutsTheConnection(greet: boolean) {
  const label = greet ? 'a server that stops answering' : 'a server that never greets';
  const smtp = await server(greet);
  try {
    const started = Date.now();
    const result = await new EmailService().sendTest(settingsFor(smtp.port), { email: 'operator@kadratis.test' }, DEADLINE_MS);
    const answeredAt = Date.now();
    assert.deepEqual([result.ok, result.code], [false, 'email_test_timeout'], label);
    assert.ok(answeredAt - started < DEADLINE_MS + 500, `${label}: answered at the deadline (${answeredAt - started} ms)`);
    const closedAt = await Promise.race([smtp.ended, new Promise<null>((resolve) => setTimeout(() => resolve(null), CLOSE_WITHIN_MS))]);
    assert.ok(closedAt !== null, `${label}: the server still sees the connection open ${CLOSE_WITHIN_MS} ms after the answer`);
    assert.ok(!smtp.commands.includes('DATA'), `${label}: no message reached the server`);
  } finally {
    await smtp.close();
  }
}

function testTheTestTransportClosesAtOnce() {
  const choice = chooseEmailTransport(settingsFor(2525));
  const transport = buildEmailTransport(choice, EMAIL_TEST_TIMEOUTS) as any;
  // No grace period for a server that keeps its side open: the socket is destroyed.
  assert.equal(transport.transporter.options.socketCloseTimeout, 0);
}

async function run() {
  try {
    await testDeadlineCutsTheConnection(false);
    await testDeadlineCutsTheConnection(true);
    testTheTestTransportClosesAtOnce();
  } finally {
    Logger.overrideLogger(false);
    for (const [key, value] of SAVED) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  // eslint-disable-next-line no-console
  console.log('email-test-deadline.spec: ok');
}

run().then(
  () => process.exit(0),
  (error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  },
);
