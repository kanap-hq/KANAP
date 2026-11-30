import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import * as jwt from 'jsonwebtoken';
import { AuthController } from '../auth.controller';
import { AuthService } from '../auth.service';
import { UsersService } from '../../users/users.service';
import { Features } from '../../config/features';
import { validateStartupEnv } from '../../common/env';
import { waitForBackgroundWork } from '../../common/background-work';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { InstallationSettingsService } from '../../installation/installation-settings.service';
import { InstallationSettingsSnapshot } from '../../installation/installation-settings.snapshot';

// An installation whose configuration file sets the session and link durations keeps them, with
// an empty database: the same lifetime of the token or the link, the same expiry stored, the same
// duration stated in the e-mail, a warning for the same values. One table per variable, read
// through the paths a request takes (the sign-in and the refresh, the reset request, the
// invitation) and the start-up warnings (those of the environment, then those of the
// installation settings, which read the session and the links since they are set on a screen).
//
// Two departures, wanted: a duration under one second (`0`, `0m`, `-1h`: a session or a link
// dead at once) cannot be read, the warning says so and the default applies; the spaces around a
// value are read (` 2h` is 2 hours, a value of spaces only is absent).
// Two more departures, known and left out of the tables: a link within a ten-millionth of the next
// second (`1.99999999s`) lasts one second less than before (on the safe side); a session of an
// absurd length, which gave an invalid date and a sign-in in error, now cannot be read.

const NAMES = [
  'JWT_ACCESS_TOKEN_TTL', 'JWT_REFRESH_TOKEN_TTL', 'PASSWORD_RESET_TTL', 'INVITE_LINK_TTL', 'DEPLOYMENT_MODE',
  'APP_ENV', 'NODE_ENV', 'APP_BASE_URL', 'PUBLIC_APP_URL', 'APP_URL', 'MARKETING_BASE_URL',
] as const;
const NOW = Date.UTC(2026, 10, 30, 9, 0, 0);
const LONG = `${'0'.repeat(99)}1h`;

function withEnv<T>(values: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const previous = new Map(Object.keys(values).map((key) => [key, process.env[key]] as const));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return fn().finally(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

/** The start-up lines that name the variable (`process.env` holds it). */
function warned(name: string, raw: string | undefined): boolean {
  const settings = new InstallationSettingsService({} as any, {} as any, new AiSecretCipherService(), new InstallationSettingsSnapshot());
  if (settings.fileWarnings().some((line) => line.includes(name))) return true;
  const env: NodeJS.ProcessEnv = {
    DATABASE_URL: 'postgres://example.test/db', JWT_SECRET: 'nonregression-spec-secret-0123456789', S3_BUCKET: 'kanap-files',
    APP_ENV: 'production', APP_BASE_URL: 'https://kanap.example.test', CORS_ORIGINS: 'https://kanap.example.test',
  };
  if (raw !== undefined) env[name] = raw;
  return validateStartupEnv(env, { singleTenant: true }).warnings.some((line) => line.includes(name));
}

type Session = { signIn: number; stored: number; refresh: number; refreshStored: number; access: number; warned: boolean };

/** A sign-in, then a refresh of its session: the durations in seconds. */
async function session(name: 'JWT_REFRESH_TOKEN_TTL' | 'JWT_ACCESS_TOKEN_TTL', raw: string | undefined): Promise<Session> {
  return withEnv({ [name]: raw }, async () => {
    const saved: any[] = [];
    // The service reads the session's expiry on the real clock (`new Date()`), which `Date.now` does not move.
    const stored = { id: 'r-1', user_id: 'u-1', tenant_id: 't-1', expires_at: new Date(new Date().getTime() + 3_600_000), user: { id: 'u-1', email: 'a@example.invalid', status: 'enabled', role: { role_name: 'Administrator' } } };
    const repo = { create: (row: any) => row, save: async (row: any) => { saved.push({ ...row }); return row; }, findOne: async () => stored, delete: async () => undefined, update: async (_where: any, values: any) => { saved.push({ ...values }); return { affected: 1 }; } };
    const auth = new AuthService({} as any, repo as any, {} as any);
    const signed = await auth.signTokens({ id: 'u-1', email: 'a@example.invalid', tenant_id: 't-1' });
    const refreshed = await auth.refreshAccessToken('raw-token', 't-1');
    return {
      signIn: signed.refresh_expires_in,
      stored: (saved[0].expires_at.getTime() - NOW) / 1000,
      refresh: refreshed.refresh_expires_in,
      refreshStored: (saved[1].expires_at.getTime() - NOW) / 1000,
      access: refreshed.expires_in,
      warned: warned(name, raw),
    };
  });
}

type Link = { token: number; stored: number; minutes: number; warned: boolean };

function lifetime(token: string): number {
  const decoded = jwt.decode(token) as { exp: number; iat: number };
  return decoded.exp - decoded.iat;
}

/** A reset requested through the route: the link's lifetime, its stored expiry and the e-mail. */
async function resetLink(raw: string | undefined): Promise<Link> {
  return withEnv({ PASSWORD_RESET_TTL: raw }, async () => {
    const saved: any[] = [];
    const sent: any[] = [];
    const repo = { create: (row: any) => row, save: async (row: any) => { saved.push(row); return row; } };
    const auth = new AuthService({} as any, {} as any, repo as any);
    const users = { findByEmail: async (email: string) => ({ id: 'u-1', email, tenant_id: 't-1', locale: 'en', external_auth_provider: null }) };
    const emails = { sendPasswordResetEmail: async (params: any) => { sent.push(params); } };
    const controller = new AuthController(
      auth, users as any, {} as any, {} as any, emails as any, {} as any, {} as any, {} as any,
      { recordAuthEvent: async () => undefined } as any,
      {} as any,
    );
    await controller.requestPasswordReset({ email: 'person@example.invalid' }, { tenant: { slug: 'acme' }, headers: { host: 'acme.kanap.net' } });
    assert.equal(await waitForBackgroundWork(Date.now() + 5000), 0);
    assert.equal(sent.length, 1, 'one e-mail');
    const token = decodeURIComponent(String(sent[0].resetUrl).split('#token=')[1]);
    return {
      token: lifetime(token),
      stored: (saved[0].expires_at.getTime() - NOW) / 1000,
      minutes: sent[0].expiresInMinutes,
      warned: warned('PASSWORD_RESET_TTL', raw),
    };
  });
}

/** An invitation with a password: the link's lifetime, its stored expiry and the e-mail. */
async function invitationLink(raw: string | undefined): Promise<Link> {
  return withEnv({ INVITE_LINK_TTL: raw }, async () => {
    const saved: any[] = [];
    const sent: any[] = [];
    const user = { id: 'u-1', email: 'new.user@example.invalid', tenant_id: 't-1', status: 'disabled', locale: 'en', role: { role_name: 'Reader' }, external_auth_provider: null };
    const repo = { findOne: async () => ({ ...user }), save: async (row: any) => row, manager: {} };
    const tokens = { create: (row: any) => row, save: async (row: any) => { saved.push(row); return row; } };
    const manager: any = { getRepository: (entity: { name?: string }) => (entity?.name === 'User' ? repo : tokens), query: async () => [] };
    const email = { sendUserInviteEmail: async (params: any) => { sent.push(params); } };
    const service = new UsersService(repo as any, {} as any, {} as any, {} as any, {} as any, email as any, { log: async () => undefined } as any);
    await service.inviteUser('u-1', 'admin-1', 'https://acme.kanap.net', { manager });
    assert.equal(sent.length, 1, 'one e-mail');
    const token = decodeURIComponent(String(sent[0].inviteUrl).split('#token=')[1]);
    return {
      token: lifetime(token),
      stored: (saved[0].expires_at.getTime() - NOW) / 1000,
      minutes: sent[0].expiresInMinutes,
      warned: warned('INVITE_LINK_TTL', raw),
    };
  });
}

const HOUR = 3600;
const DAY = 24 * HOUR;

// [value of the file, session duration in seconds, warning]
const REFRESH: Array<[string | undefined, number, boolean]> = [
  [undefined, 4 * HOUR, false],
  ['', 4 * HOUR, false],
  ['   ', 4 * HOUR, false], // was a warning: spaces only are absent
  ['4h', 4 * HOUR, false],
  [' 2h', 2 * HOUR, false], // was 4 hours with a warning: the spaces are read
  ['0m', 4 * HOUR, true], // was a session dead at once: cannot be read
  ['30s', 30, false],
  ['tomorrow', 4 * HOUR, true],
];

// [value of the file, access token in seconds, warning]: stays in the file.
const ACCESS: Array<[string | undefined, number, boolean]> = [
  [undefined, 900, false],
  ['30m', 1800, false],
  [' 30m', 900, true],
  ['tomorrow', 900, true],
];

// [value of the file, link lifetime in seconds, minutes in the e-mail, warning]
function links(fallback: number): Array<[string | undefined, number, number, boolean]> {
  return [
    [undefined, fallback, fallback / 60, false],
    ['', fallback, fallback / 60, false],
    ['   ', fallback, fallback / 60, false],
    ['4h', 4 * HOUR, 240, false],
    [' 2h', 2 * HOUR, 120, false],
    ['0m', fallback, fallback / 60, true], // was a link dead at once: cannot be read
    ['30s', 30, 1, false],
    ['tomorrow', fallback, fallback / 60, true],
    ['3600', HOUR, 60, false],
    ['1.5', fallback, fallback / 60, true],
    ['0', fallback, fallback / 60, true], // was a link dead at once: cannot be read
    ['-1h', fallback, fallback / 60, true], // was a link expired at once: cannot be read
    ['2 days', 2 * DAY, 2 * 24 * 60, false],
    ['1.5h', 1.5 * HOUR, 90, false],
    ['soon', fallback, fallback / 60, true],
    [LONG, fallback, fallback / 60, true],
  ];
}

function label(raw: string | undefined): string {
  if (raw === LONG) return '<101 characters>';
  return raw === undefined ? '<absent>' : JSON.stringify(raw);
}

async function main() {
  process.env.JWT_SECRET ??= 'nonregression-spec-secret-0123456789';
  const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
  const savedFeatures = { SINGLE_TENANT: Features.SINGLE_TENANT, EMAIL_ENABLED: Features.EMAIL_ENABLED };
  for (const name of NAMES) delete process.env[name];
  Object.assign(process.env, { APP_ENV: 'production', APP_BASE_URL: 'https://kanap.net', APP_URL: 'https://app.kanap.net', MARKETING_BASE_URL: 'https://kanap.net' });
  (Features as any).SINGLE_TENANT = false;
  (Features as any).EMAIL_ENABLED = true;
  const realNow = Date.now;
  Date.now = () => NOW;
  const failures: string[] = [];
  const check = (line: string, ok: boolean) => {
    console.log(`${ok ? 'ok    ' : 'NOT OK'} ${line}`);
    if (!ok) failures.push(line);
  };
  try {
    for (const [raw, seconds, warning] of REFRESH) {
      const got = await session('JWT_REFRESH_TOKEN_TTL', raw);
      const ok = got.signIn === seconds && got.stored === seconds && got.refresh === seconds && got.refreshStored === seconds && got.warned === warning;
      check(`JWT_REFRESH_TOKEN_TTL ${label(raw)}: session ${got.signIn}s, stored ${got.stored}s, after a refresh ${got.refresh}s/${got.refreshStored}s, warning ${got.warned}`, ok);
    }
    for (const [raw, seconds, warning] of ACCESS) {
      const got = await session('JWT_ACCESS_TOKEN_TTL', raw);
      check(`JWT_ACCESS_TOKEN_TTL ${label(raw)}: access token ${got.access}s, warning ${got.warned}`, got.access === seconds && got.warned === warning);
    }
    for (const [raw, seconds, minutes, warning] of links(HOUR)) {
      const got = await resetLink(raw);
      check(
        `PASSWORD_RESET_TTL ${label(raw)}: link ${got.token}s, stored ${got.stored}s, e-mail ${got.minutes} min, warning ${got.warned}`,
        got.token === seconds && got.stored === seconds && got.minutes === minutes && got.warned === warning,
      );
    }
    for (const [raw, seconds, minutes, warning] of links(7 * DAY)) {
      const got = await invitationLink(raw);
      check(
        `INVITE_LINK_TTL ${label(raw)}: link ${got.token}s, stored ${got.stored}s, e-mail ${got.minutes} min, warning ${got.warned}`,
        got.token === seconds && got.stored === seconds && got.minutes === minutes && got.warned === warning,
      );
    }
  } finally {
    Date.now = realNow;
    for (const name of NAMES) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    Object.assign(Features as any, savedFeatures);
  }
  assert.deepEqual(failures, [], 'every row holds');
  console.log('security-durations-nonregression.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
