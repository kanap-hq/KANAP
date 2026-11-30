import * as assert from 'node:assert/strict';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { AI_INSTALLATION_DOMAIN } from '../ai-installation-settings.domain';
import { EMAIL_INSTALLATION_DOMAIN } from '../email-installation-settings.domain';
import { installationDomain } from '../installation-domains';
import {
  domainState,
  fileDurationSeconds,
  InstallationSettingWriteError,
  resolveDomain,
  validateWrite,
} from '../installation-settings';
import { InstallationSettingsService } from '../installation-settings.service';
import { InstallationSettingsSnapshot, installationSettingsSnapshot } from '../installation-settings.snapshot';
import {
  invitationLinkSeconds,
  passwordResetLinkSeconds,
  sessionIdleSeconds,
  signInEventRetentionDays,
} from '../security-installation-settings';
import { SECURITY_INSTALLATION_DOMAIN } from '../security-installation-settings.domain';

// The security settings of the installation, without a database:
// - the `duration` type: the file read as the session tokens (`token`) or as the links (`link`)
//   read it, a duration under one second and what these readings replace with the default
//   unreadable, the spaces around a value read, no bound on the file;
// - for each setting: the file (locked), else the database within the bounds, else the default;
//   the retention has no variable, the screen alone sets it;
// - a write: whole seconds within the bounds (400 `installation_setting_invalid` with min and
//   max), null clears, a setting the file gives is refused;
// - the start-up warning of a file value that cannot be read, which never names the value;
// - the reading sites follow this process's snapshot; the AI and e-mail domains have no duration.

const MINUTE = 60;
const HOUR = 3600;
const DAY = 24 * HOUR;
const BASE: NodeJS.ProcessEnv = { DEPLOYMENT_MODE: 'single-tenant' };

function testTheFileReadings() {
  const token: Array<[string, number | null]> = [
    ['4h', 4 * HOUR], [' 2h ', 2 * HOUR], ['30s', 30], ['15m', 15 * MINUTE], ['2d', 2 * DAY], ['365d', 365 * DAY],
    ['0m', null], ['0s', null], ['4 hours', null], ['1.5h', null], ['3600', null], ['tomorrow', null], ['-1h', null], ['', null],
  ];
  for (const [raw, seconds] of token) assert.equal(fileDurationSeconds(raw, 'token'), seconds, `token ${JSON.stringify(raw)}`);
  const link: Array<[string, number | null]> = [
    ['3600', HOUR], [' 2h', 2 * HOUR], ['30s', 30], ['2 days', 2 * DAY], ['1.5h', 1.5 * HOUR], ['90 mins', 90 * MINUTE], ['1w', 7 * DAY],
    ['1y', 31_557_600], ['1e3', 1000], ['1500ms', 1], [`${'0'.repeat(98)}1h`, HOUR],
    ['0', null], ['0m', null], ['500ms', null], ['-1h', null], ['-5', null], ['1.5', null], ['soon', null], [`${'0'.repeat(99)}1h`, null], ['Infinity', null],
  ];
  for (const [raw, seconds] of link) assert.equal(fileDurationSeconds(raw, 'link'), seconds, `link ${JSON.stringify(raw)}`);
}

function testResolution() {
  assert.equal(installationDomain('security'), SECURITY_INSTALLATION_DOMAIN);
  const defaults = domainState(resolveDomain(SECURITY_INSTALLATION_DOMAIN, null, BASE));
  assert.deepEqual(defaults, {
    session_idle_seconds: { value: 4 * HOUR, default: 4 * HOUR, source: 'default', locked: false, file_unreadable: false, min: 15 * MINUTE, max: 30 * DAY },
    password_reset_link_seconds: { value: HOUR, default: HOUR, source: 'default', locked: false, file_unreadable: false, min: 5 * MINUTE, max: 7 * DAY },
    invitation_link_seconds: { value: 7 * DAY, default: 7 * DAY, source: 'default', locked: false, file_unreadable: false, min: HOUR, max: 30 * DAY },
    sign_in_event_retention_days: { value: 365, default: 365, source: 'default', locked: false, file_unreadable: false, min: 30, max: 3650 },
  });
  // The same in the cloud: every setting exists in both modes.
  assert.deepEqual(Object.keys(domainState(resolveDomain(SECURITY_INSTALLATION_DOMAIN, null, { DEPLOYMENT_MODE: 'multi-tenant' }))), Object.keys(defaults));

  const row = { session_idle_seconds: 30 * MINUTE, password_reset_link_seconds: 2 * HOUR, invitation_link_seconds: 2 * DAY, sign_in_event_retention_days: 90 };
  const stored = resolveDomain(SECURITY_INSTALLATION_DOMAIN, row, BASE);
  for (const [key, value] of Object.entries(row)) {
    assert.deepEqual([stored.get(key)!.value, stored.get(key)!.source, stored.get(key)!.locked], [value, 'database', false], key);
  }
  // A stored value outside the bounds (written before them) counts as absent.
  const outside = resolveDomain(SECURITY_INSTALLATION_DOMAIN, { session_idle_seconds: 60, invitation_link_seconds: 31 * DAY, sign_in_event_retention_days: 7 }, BASE);
  assert.deepEqual([outside.get('session_idle_seconds')!.value, outside.get('invitation_link_seconds')!.value, outside.get('sign_in_event_retention_days')!.value], [4 * HOUR, 7 * DAY, 365]);

  // The file wins, locked, with no bound: 30 seconds and 90 days are read as written.
  const file = resolveDomain(SECURITY_INSTALLATION_DOMAIN, row, { ...BASE, JWT_REFRESH_TOKEN_TTL: '30s', PASSWORD_RESET_TTL: '90s', INVITE_LINK_TTL: '90d' });
  assert.deepEqual(
    ['session_idle_seconds', 'password_reset_link_seconds', 'invitation_link_seconds'].map((key) => [file.get(key)!.value, file.get(key)!.source, file.get(key)!.locked]),
    [[30, 'file', true], [90, 'file', true], [90 * DAY, 'file', true]],
  );
  assert.deepEqual([file.get('sign_in_event_retention_days')!.value, file.get('sign_in_event_retention_days')!.locked], [90, false], 'no variable for the retention');

  // A file value that cannot be read: said, and the screen's value applies.
  const unreadable = resolveDomain(SECURITY_INSTALLATION_DOMAIN, row, { ...BASE, JWT_REFRESH_TOKEN_TTL: '0m', PASSWORD_RESET_TTL: '-1h', INVITE_LINK_TTL: '0' });
  for (const [key, value] of Object.entries(row).slice(0, 3)) {
    const setting = unreadable.get(key)!;
    assert.deepEqual([setting.value, setting.source, setting.locked, setting.fileUnreadable], [value, 'database', false, true], key);
  }
  // Empty or spaces only: absent, no warning.
  const blank = resolveDomain(SECURITY_INSTALLATION_DOMAIN, null, { ...BASE, JWT_REFRESH_TOKEN_TTL: '   ', PASSWORD_RESET_TTL: '' });
  assert.deepEqual([blank.get('session_idle_seconds')!.fileUnreadable, blank.get('session_idle_seconds')!.locked, blank.get('password_reset_link_seconds')!.locked], [false, false, false]);
}

function refusal(fn: () => unknown): InstallationSettingWriteError {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof InstallationSettingWriteError, String(error));
    return error;
  }
  assert.fail('expected a refusal');
}

function testWrites() {
  const resolved = resolveDomain(SECURITY_INSTALLATION_DOMAIN, null, BASE);
  const write = (body: unknown) => validateWrite(SECURITY_INSTALLATION_DOMAIN, body, resolved, { canEncrypt: false, row: null, env: BASE });
  assert.deepEqual([...write({ session_idle_seconds: 15 * MINUTE, password_reset_link_seconds: 7 * DAY, invitation_link_seconds: HOUR, sign_in_event_retention_days: 3650 })], [
    ['session_idle_seconds', 15 * MINUTE], ['password_reset_link_seconds', 7 * DAY], ['invitation_link_seconds', HOUR], ['sign_in_event_retention_days', 3650],
  ]);
  assert.deepEqual([...write({ session_idle_seconds: null })], [['session_idle_seconds', null]], 'null clears');
  const cases: Array<[string, unknown, number, number]> = [
    ['session_idle_seconds', 15 * MINUTE - 1, 15 * MINUTE, 30 * DAY],
    ['session_idle_seconds', 30 * DAY + 1, 15 * MINUTE, 30 * DAY],
    ['password_reset_link_seconds', 299, 5 * MINUTE, 7 * DAY],
    ['password_reset_link_seconds', 7 * DAY + 1, 5 * MINUTE, 7 * DAY],
    ['invitation_link_seconds', HOUR - 1, HOUR, 30 * DAY],
    ['invitation_link_seconds', 0, HOUR, 30 * DAY],
    ['invitation_link_seconds', -HOUR, HOUR, 30 * DAY],
    ['sign_in_event_retention_days', 29, 30, 3650],
    ['sign_in_event_retention_days', 3651, 30, 3650],
    ['session_idle_seconds', 1800.5, 15 * MINUTE, 30 * DAY],
    ['session_idle_seconds', '4h', 15 * MINUTE, 30 * DAY],
    ['session_idle_seconds', true, 15 * MINUTE, 30 * DAY],
    // A duration set on the screen is a whole number of minutes: an e-mail states a link's lifetime in minutes.
    ['password_reset_link_seconds', 330, 5 * MINUTE, 7 * DAY],
    ['session_idle_seconds', 15 * MINUTE + 1, 15 * MINUTE, 30 * DAY],
    ['invitation_link_seconds', 2 * DAY + 30, HOUR, 30 * DAY],
  ];
  for (const [key, value, min, max] of cases) {
    const error = refusal(() => write({ [key]: value }));
    const step = key === 'sign_in_event_retention_days' ? {} : { step: MINUTE };
    assert.deepEqual([error.code, error.setting, error.details], ['installation_setting_invalid', key, { min, max, ...step }], `${key} ${String(value)}`);
  }
  assert.deepEqual([...write({ password_reset_link_seconds: 6 * MINUTE })], [['password_reset_link_seconds', 6 * MINUTE]], 'whole minutes pass');
  const locked = resolveDomain(SECURITY_INSTALLATION_DOMAIN, null, { ...BASE, INVITE_LINK_TTL: '3d' });
  const error = refusal(() => validateWrite(SECURITY_INSTALLATION_DOMAIN, { invitation_link_seconds: 2 * DAY }, locked, { canEncrypt: false, env: { ...BASE, INVITE_LINK_TTL: '3d' } }));
  assert.deepEqual([error.code, error.setting], ['installation_setting_locked', 'invitation_link_seconds']);
  assert.equal(refusal(() => write({ access_token_seconds: 900 })).code, 'installation_setting_unknown', 'the access token stays in the file');
}

function withProcessEnv(values: Record<string, string | undefined>, fn: () => void) {
  const previous = new Map(Object.keys(values).map((key) => [key, process.env[key]] as const));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function testWarnings() {
  withProcessEnv({ JWT_REFRESH_TOKEN_TTL: '0m', PASSWORD_RESET_TTL: 'next-week', INVITE_LINK_TTL: '-1h', JWT_ACCESS_TOKEN_TTL: undefined }, () => {
    const service = new InstallationSettingsService({} as any, {} as any, new AiSecretCipherService(), new InstallationSettingsSnapshot());
    const lines = service.fileWarnings().filter((line) => /JWT_|_TTL/.test(line));
    assert.deepEqual(lines, [
      '[CONFIG] JWT_REFRESH_TOKEN_TTL cannot be read (a duration of at least 1 second, a whole number followed by s, m, h or d such as 4h, is expected): it is ignored, the value set on the screen or the default applies.',
      '[CONFIG] PASSWORD_RESET_TTL cannot be read (a duration of at least 1 second, a number of seconds or a duration such as 30m or 2h, is expected): it is ignored, the value set on the screen or the default applies.',
      '[CONFIG] INVITE_LINK_TTL cannot be read (a duration of at least 1 second, a number of seconds or a duration such as 30m or 2h, is expected): it is ignored, the value set on the screen or the default applies.',
    ]);
    assert.ok(lines.every((line) => !line.includes('next-week') && !line.includes('-1h') && !line.includes('"0m"')), 'never the value');
  });
}

function testReadingSites() {
  try {
    installationSettingsSnapshot.setRow('security', null);
    assert.deepEqual([sessionIdleSeconds(), passwordResetLinkSeconds(), invitationLinkSeconds(), signInEventRetentionDays()], [4 * HOUR, HOUR, 7 * DAY, 365]);
    installationSettingsSnapshot.setRow('security', { session_idle_seconds: 30 * MINUTE, password_reset_link_seconds: 2 * HOUR, invitation_link_seconds: 2 * DAY, sign_in_event_retention_days: 90 });
    assert.deepEqual([sessionIdleSeconds(), passwordResetLinkSeconds(), invitationLinkSeconds(), signInEventRetentionDays()], [30 * MINUTE, 2 * HOUR, 2 * DAY, 90]);
  } finally {
    installationSettingsSnapshot.setRow('security', null);
  }
}

function testOtherDomainsHaveNoDuration() {
  assert.ok(AI_INSTALLATION_DOMAIN.settings.every((setting) => setting.type !== 'duration'), 'the AI domain');
  assert.ok(EMAIL_INSTALLATION_DOMAIN.settings.every((setting) => setting.type !== 'duration'), 'the e-mail domain');
}

function main() {
  testTheFileReadings();
  testResolution();
  testWrites();
  testWarnings();
  testReadingSites();
  testOtherDomainsHaveNoDuration();
  console.log('installation-security-settings.spec: ok');
}

main();
