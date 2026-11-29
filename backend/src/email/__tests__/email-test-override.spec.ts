import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { once } from 'node:events';
import * as net from 'node:net';
import { Logger, type LoggerService } from '@nestjs/common';
import { EMAIL_INSTALLATION_DOMAIN } from '../../installation/email-installation-settings.domain';
import { resolveDomain } from '../../installation/installation-settings';
import { EmailService } from '../email.service';

// A Test of the e-mail settings follows EMAIL_OVERRIDE as any send: the message goes to the
// override address, and the answer says so (a boolean, never the address) so that the screen does
// not claim it reached the person who asked. Against an SMTP server of this machine (127.0.0.1, a
// free port) that accepts the message and keeps it: nothing leaves.

const ENV_KEYS = [
  'DEPLOYMENT_MODE', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_PASS', 'SMTP_FROM', 'RESEND_API_KEY',
  'RESEND_FROM_EMAIL', 'EMAIL_OVERRIDE',
];
const SAVED = new Map(ENV_KEYS.map((key) => [key, process.env[key]] as const));
for (const key of ENV_KEYS) delete process.env[key];
process.env.DEPLOYMENT_MODE = 'single-tenant';

const silent: LoggerService = { log: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined, verbose: () => undefined, fatal: () => undefined };
Logger.overrideLogger(silent);

type Server = { port: number; recipients: string[]; close: () => Promise<void> };

/** A minimal SMTP server that accepts every message and records its recipients. */
async function server(): Promise<Server> {
  const recipients: string[] = [];
  const sockets = new Set<net.Socket>();
  const tcp = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.write('220 spec.local ESMTP\r\n');
    let buffer = '';
    let inData = false;
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            socket.write('250 queued\r\n');
          }
          continue;
        }
        const command = line.split(' ')[0].toUpperCase();
        if (command === 'EHLO' || command === 'HELO') socket.write('250 spec.local\r\n');
        else if (command === 'RCPT') {
          recipients.push(line.replace(/^RCPT TO:\s*/i, '').replace(/[<>]/g, '').trim());
          socket.write('250 ok\r\n');
        } else if (command === 'DATA') {
          inData = true;
          socket.write('354 go\r\n');
        } else if (command === 'QUIT') {
          socket.write('221 bye\r\n');
          socket.end();
        } else socket.write('250 ok\r\n');
      }
    });
  });
  tcp.listen(0, '127.0.0.1');
  await once(tcp, 'listening');
  return {
    port: (tcp.address() as net.AddressInfo).port,
    recipients,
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

async function testOnce(override: string | null) {
  if (override) process.env.EMAIL_OVERRIDE = override;
  else delete process.env.EMAIL_OVERRIDE;
  const smtp = await server();
  try {
    const result = await new EmailService().sendTest(settingsFor(smtp.port), { email: 'operator@kadratis.test' });
    return { result, recipients: [...smtp.recipients] };
  } finally {
    await smtp.close();
  }
}

async function testWithoutOverride() {
  const { result, recipients } = await testOnce(null);
  assert.equal(result.ok, true, 'the message left');
  assert.deepEqual(recipients, ['operator@kadratis.test'], 'to the person who asked');
  assert.equal(result.redirected, false, 'the answer says the message went to the person who asked');
}

async function testWithOverride() {
  const { result, recipients } = await testOnce('inbox@kadratis.test');
  assert.equal(result.ok, true, 'the message left');
  assert.deepEqual(recipients, ['inbox@kadratis.test'], 'to the override address');
  assert.equal(result.redirected, true, 'the answer says the message went to the override address');
  assert.ok(!JSON.stringify(result).includes('inbox@kadratis.test'), 'the answer never carries the override address');
}

async function run() {
  try {
    await testWithoutOverride();
    await testWithOverride();
  } finally {
    Logger.overrideLogger(false);
    for (const [key, value] of SAVED) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  // eslint-disable-next-line no-console
  console.log('email-test-override.spec: ok');
}

run().then(
  () => process.exit(0),
  (error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  },
);
