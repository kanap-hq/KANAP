import * as assert from 'node:assert/strict';
import { EMAIL_INSTALLATION_DOMAIN, emailTransportComplete } from '../email-installation-settings.domain';
import { domainState, InstallationSettingWriteError, resolveDomain, ResolvedDomain, validateWrite } from '../installation-settings';
import { InstallationSettingsSnapshot } from '../installation-settings.snapshot';

// The e-mail settings of the installation, without a database:
// - the file sets a variable of a group: the whole group is locked, from the file or its default,
//   and the file chooses the provider (on-premise, a complete SMTP server wins, else Resend with
//   its key); a group half set in the file shows what it lacks (a locked setting without a value);
// - in the cloud there is no SMTP server and no choice: Resend only;
// - the SMTP password goes only to its server, port and encryption: another one without a new
//   password clears it, and a user then lacks it;
// - an SMTP server needs a sender, a user and a password go together;
// - the bounds of each value;
// - EMAIL_ENABLED follows the transport that applies, and the snapshot rewrites it when it changes.

const SITE = (values: Record<string, string> = {}) => ({ DEPLOYMENT_MODE: 'single-tenant', ...values }) as NodeJS.ProcessEnv;
const CLOUD = (values: Record<string, string> = {}) => ({ DEPLOYMENT_MODE: 'multi-tenant', ...values }) as NodeJS.ProcessEnv;
const STORED_SMTP = {
  provider: 'smtp', smtp_host: 'mail.example.test', smtp_port: 587, smtp_secure: false, smtp_user: 'mailer', smtp_password: 'stored-password',
  smtp_from: 'Kadratis <noreply@example.test>',
};

function refusal(fn: () => unknown): { code: string; setting: string | null } {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof InstallationSettingWriteError, String(error));
    return { code: error.code, setting: error.setting };
  }
  assert.fail('expected a refusal');
}

const value = (resolved: ResolvedDomain) => (key: string) => resolved.get(key)?.value ?? null;

function testHalfSetGroupLocksAndSaysWhatIsMissing() {
  const resolved = resolveDomain(EMAIL_INSTALLATION_DOMAIN, STORED_SMTP, SITE({ SMTP_HOST: 'file.example.test' }));
  const state = domainState(resolved) as Record<string, any>;
  for (const key of ['smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_password', 'smtp_from', 'provider']) {
    assert.equal(state[key].locked, true, `${key} locked`);
  }
  assert.deepEqual([state.smtp_host.value, state.smtp_host.source], ['file.example.test', 'file']);
  assert.deepEqual([state.smtp_from.value, state.smtp_from.source], [null, 'default'], 'the sender is missing: never the stored one');
  assert.deepEqual([state.smtp_port.value, state.smtp_user.value, state.smtp_password.has_value], [587, null, false]);
  assert.equal(state.provider.value, 'smtp', 'the file chooses its SMTP server');
  assert.equal(emailTransportComplete(value(resolved), true), false, 'nothing is sent');
  // The other group stays on the screen.
  assert.deepEqual([state.resend_api_key.locked, state.resend_from_email.locked], [false, false]);
}

function testTheFileChoosesTheProvider() {
  const provider = (env: Record<string, string>, row: Record<string, unknown> | null = null) =>
    resolveDomain(EMAIL_INSTALLATION_DOMAIN, row, SITE(env)).get('provider')!;
  assert.equal(provider({ SMTP_HOST: 'h', SMTP_FROM: 'f', RESEND_API_KEY: 'k' }).value, 'smtp', 'a complete SMTP server wins');
  assert.equal(provider({ SMTP_HOST: 'h', RESEND_API_KEY: 'k' }).value, 'resend', 'else Resend with its key');
  assert.equal(provider({ RESEND_FROM_EMAIL: 'f' }, STORED_SMTP).value, 'resend', 'the group the file sets, even incomplete');
  assert.equal(provider({ SMTP_PORT: 'abc' }).value, 'smtp', 'a variable that cannot be read still sets its group');
  const screen = provider({}, { provider: 'resend' });
  assert.deepEqual([screen.value, screen.locked], ['resend', false], 'without the file, the choice of the screen');
  assert.deepEqual([provider({}).value, provider({}).locked], [null, false], 'no choice: nothing is sent');
}

function testCloudHasResendOnly() {
  const resolved = resolveDomain(EMAIL_INSTALLATION_DOMAIN, STORED_SMTP, CLOUD({ SMTP_HOST: 'h', SMTP_FROM: 'f' }));
  assert.deepEqual(Object.keys(domainState(resolved)), ['resend_api_key', 'resend_from_email']);
  for (const key of ['smtp_host', 'smtp_password', 'provider']) {
    assert.deepEqual(refusal(() => validateWrite(EMAIL_INSTALLATION_DOMAIN, { [key]: 'x' }, resolved, { canEncrypt: true, env: CLOUD() })), {
      code: 'installation_setting_unknown', setting: key,
    });
  }
  assert.equal(emailTransportComplete(value(resolved), false), false, 'SMTP is ignored in the cloud');
  const withKey = resolveDomain(EMAIL_INSTALLATION_DOMAIN, { resend_api_key: 'db-key' }, CLOUD());
  assert.equal(emailTransportComplete(value(withKey), false), true, 'Resend with a key stored on the platform host');
  // The file sets Resend: the group is locked on the platform host, with Test only.
  const fromFile = domainState(resolveDomain(EMAIL_INSTALLATION_DOMAIN, { resend_api_key: 'db-key' }, CLOUD({ RESEND_API_KEY: 'file-key' }))) as Record<string, any>;
  assert.deepEqual([fromFile.resend_api_key.locked, fromFile.resend_from_email.locked, fromFile.resend_from_email.value], [true, true, 'Kadratis <no-reply@kadratis.com>']);
}

function testPasswordStaysWithItsDestination() {
  const resolved = resolveDomain(EMAIL_INSTALLATION_DOMAIN, STORED_SMTP, SITE());
  const write = (body: Record<string, unknown>) => validateWrite(EMAIL_INSTALLATION_DOMAIN, body, resolved, { canEncrypt: true, row: STORED_SMTP, env: SITE() });
  for (const body of [{ smtp_host: 'other.example.test' }, { smtp_port: 465 }, { smtp_secure: true }]) {
    assert.deepEqual(refusal(() => write(body)), { code: 'email_smtp_password_required', setting: 'smtp_password' }, JSON.stringify(body));
  }
  // Without a user, the password is cleared with the new server.
  assert.equal(write({ smtp_host: 'other.example.test', smtp_user: null }).get('smtp_password'), null);
  // A new password comes with the new server; the same server keeps it.
  assert.equal(write({ smtp_host: 'other.example.test', smtp_port: 587, smtp_secure: false, smtp_password: 'new' }).get('smtp_password'), 'new');
  assert.equal(write({ smtp_host: 'MAIL.example.test', smtp_from: 'Other <o@example.test>' }).has('smtp_password'), false);
  // The port 587 written over its default keeps the encryption (off below 465) and the password.
  const atDefaults = { ...STORED_SMTP, smtp_port: null, smtp_secure: null };
  const fromDefaults = resolveDomain(EMAIL_INSTALLATION_DOMAIN, atDefaults, SITE());
  assert.equal(validateWrite(EMAIL_INSTALLATION_DOMAIN, { smtp_port: 587 }, fromDefaults, { canEncrypt: true, row: atDefaults, env: SITE() }).has('smtp_password'), false);
  // Port 465 turns the implicit encryption on by default: another destination.
  assert.equal(refusal(() => validateWrite(EMAIL_INSTALLATION_DOMAIN, { smtp_port: 465 }, fromDefaults, { canEncrypt: true, row: atDefaults, env: SITE() })).code, 'email_smtp_password_required');
}

function testSettingsThatGoTogether() {
  const empty = resolveDomain(EMAIL_INSTALLATION_DOMAIN, null, SITE());
  const write = (body: Record<string, unknown>) => validateWrite(EMAIL_INSTALLATION_DOMAIN, body, empty, { canEncrypt: true, row: null, env: SITE() });
  assert.deepEqual(refusal(() => write({ provider: 'smtp', smtp_host: 'h' })), { code: 'email_smtp_from_required', setting: 'smtp_from' });
  assert.deepEqual(refusal(() => write({ smtp_host: 'h', smtp_from: 'f', smtp_user: 'u' })), { code: 'email_smtp_password_required', setting: 'smtp_password' });
  assert.deepEqual(refusal(() => write({ smtp_host: 'h', smtp_port: null, smtp_secure: null, smtp_from: 'f', smtp_password: 'p' })), { code: 'email_smtp_user_required', setting: 'smtp_user' });
  // A relay without a password, and the sender without a server (emptying the host stops the e-mail).
  assert.equal(write({ provider: 'smtp', smtp_host: 'h', smtp_from: 'f' }).get('smtp_host'), 'h');
  const stored = resolveDomain(EMAIL_INSTALLATION_DOMAIN, { provider: 'smtp', smtp_host: 'h', smtp_from: 'f' }, SITE());
  const cleared = validateWrite(EMAIL_INSTALLATION_DOMAIN, { smtp_host: null }, stored, { canEncrypt: true, row: { provider: 'smtp', smtp_host: 'h', smtp_from: 'f' }, env: SITE() });
  assert.equal(cleared.get('smtp_host'), null);
  // A relay without a password is stored without an encryption key; a password is not.
  assert.equal(validateWrite(EMAIL_INSTALLATION_DOMAIN, { smtp_host: 'h', smtp_from: 'f' }, empty, { canEncrypt: false, env: SITE() }).size, 2);
  assert.deepEqual(refusal(() => validateWrite(EMAIL_INSTALLATION_DOMAIN, { smtp_host: 'h', smtp_from: 'f', smtp_user: 'u', smtp_password: 'p' }, empty, { canEncrypt: false, env: SITE() })), {
    code: 'settings_encryption_unavailable', setting: 'smtp_password',
  });
}

/**
 * The SMTP rule is read only when the write concerns the SMTP server: it sets one of its settings,
 * or SMTP is the provider once it is stored. A Resend write is not refused for a server the page
 * does not show; a Test reads the same rule (same validation, settings of the file left out).
 */
function testSmtpRuleOnlyForTheSmtpServer() {
  const unreadableRow = { ...STORED_SMTP, smtp_password: null };
  const unreadable = resolveDomain(EMAIL_INSTALLATION_DOMAIN, unreadableRow, SITE(), new Set(['smtp_password']));
  const repairedRow = { provider: 'smtp', smtp_host: 'mail.example.test', smtp_from: null };
  const repaired = resolveDomain(EMAIL_INSTALLATION_DOMAIN, repairedRow, SITE());
  for (const ignoreLocked of [false, true]) {
    const on = (resolved: ResolvedDomain, row: Record<string, unknown>) => (body: Record<string, unknown>) =>
      validateWrite(EMAIL_INSTALLATION_DOMAIN, body, resolved, { canEncrypt: true, row, env: SITE(), ignoreLocked });
    const label = ignoreLocked ? 'Test' : 'write';
    // Switch to Resend with a typed key: an SMTP user without a readable password, a server without a sender.
    assert.equal(on(unreadable, unreadableRow)({ provider: 'resend', resend_api_key: 'k' }).get('provider'), 'resend', `${label}: unreadable password`);
    assert.equal(on(repaired, repairedRow)({ provider: 'resend', resend_api_key: 'k' }).get('provider'), 'resend', `${label}: no sender`);
    // Resend already chosen, its sender alone.
    const onResend = { ...unreadableRow, provider: 'resend', resend_api_key: 'k' };
    const resendChosen = resolveDomain(EMAIL_INSTALLATION_DOMAIN, onResend, SITE(), new Set(['smtp_password']));
    assert.equal(on(resendChosen, onResend)({ resend_from_email: 'Acme <a@acme.test>' }).get('resend_from_email'), 'Acme <a@acme.test>', `${label}: Resend sender`);
    // Still read when the write sets an SMTP setting, or when SMTP sends once it is stored.
    assert.deepEqual(refusal(() => on(resendChosen, onResend)({ smtp_from: 'Other <o@example.test>' })), {
      code: 'email_smtp_password_required', setting: 'smtp_password',
    }, `${label}: an SMTP setting written`);
    assert.deepEqual(refusal(() => on(repaired, repairedRow)({ resend_api_key: 'k' })), { code: 'email_smtp_from_required', setting: 'smtp_from' }, `${label}: SMTP still sends`);
  }
  // The other way round: Resend without a readable key does not stop an SMTP write.
  const resendUnreadableRow = { provider: 'resend', resend_api_key: null };
  const resendUnreadable = resolveDomain(EMAIL_INSTALLATION_DOMAIN, resendUnreadableRow, SITE(), new Set(['resend_api_key']));
  assert.equal(
    validateWrite(EMAIL_INSTALLATION_DOMAIN, { provider: 'smtp', smtp_host: 'h', smtp_from: 'f' }, resendUnreadable, { canEncrypt: true, row: resendUnreadableRow, env: SITE() }).get('provider'),
    'smtp',
  );
}

function testBounds() {
  const empty = resolveDomain(EMAIL_INSTALLATION_DOMAIN, null, SITE());
  const code = (body: Record<string, unknown>) => refusal(() => validateWrite(EMAIL_INSTALLATION_DOMAIN, body, empty, { canEncrypt: true, env: SITE() }));
  for (const port of [0, 65_536, 70_000, 1.5, '25']) assert.deepEqual(code({ smtp_port: port }), { code: 'installation_setting_invalid', setting: 'smtp_port' }, String(port));
  assert.deepEqual(code({ smtp_host: 'h'.repeat(254) }), { code: 'installation_setting_invalid', setting: 'smtp_host' });
  assert.deepEqual(code({ smtp_user: 'u'.repeat(321) }), { code: 'installation_setting_invalid', setting: 'smtp_user' });
  assert.deepEqual(code({ smtp_from: 'f'.repeat(401) }), { code: 'installation_setting_invalid', setting: 'smtp_from' });
  assert.deepEqual(code({ smtp_password: 'p'.repeat(1025) }), { code: 'installation_setting_invalid', setting: 'smtp_password' });
  assert.deepEqual(code({ resend_api_key: 'k'.repeat(513) }), { code: 'installation_setting_invalid', setting: 'resend_api_key' });
  assert.deepEqual(code({ resend_from_email: 'f'.repeat(401) }), { code: 'installation_setting_invalid', setting: 'resend_from_email' });
  assert.deepEqual(code({ provider: 'sendmail' }), { code: 'installation_setting_invalid', setting: 'provider' });
  const state = domainState(empty) as Record<string, any>;
  assert.deepEqual([state.smtp_port.min, state.smtp_port.max, state.smtp_port.default], [1, 65_535, 587]);
  assert.deepEqual([state.smtp_host.max_length, state.smtp_password.max_length, state.resend_api_key.max_length], [253, 1024, 512]);
  assert.deepEqual(state.provider.values, ['smtp', 'resend']);
  // The encryption follows the port by default.
  assert.equal(resolveDomain(EMAIL_INSTALLATION_DOMAIN, { smtp_port: 465 }, SITE()).get('smtp_secure')!.value, true);
  // A file port is read as before: no upper bound.
  assert.equal(resolveDomain(EMAIL_INSTALLATION_DOMAIN, null, SITE({ SMTP_PORT: '70000' })).get('smtp_port')!.value, 70_000);
}

function testEmailEnabledFollowsTheTransport() {
  const enabled = (row: Record<string, unknown> | null, env: NodeJS.ProcessEnv) =>
    emailTransportComplete(value(resolveDomain(EMAIL_INSTALLATION_DOMAIN, row, env)), env.DEPLOYMENT_MODE === 'single-tenant');
  assert.equal(enabled(STORED_SMTP, SITE()), true, 'an SMTP server stored on the screen');
  assert.equal(enabled({ ...STORED_SMTP, provider: null }, SITE()), false, 'without a choice nothing is sent');
  assert.equal(enabled({ ...STORED_SMTP, provider: 'resend' }, SITE()), false, 'Resend chosen without its key');
  assert.equal(enabled({ ...STORED_SMTP, smtp_password: null }, SITE()), false, 'a user whose password cannot be read');

  // The snapshot rewrites the switch when the resolved value changes, and only then.
  const snapshot = new InstallationSettingsSnapshot();
  const target: Record<string, unknown> = {};
  const previous = process.env.DEPLOYMENT_MODE;
  const saved = Object.fromEntries(['SMTP_HOST', 'SMTP_FROM', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_PASS', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL']
    .map((name) => [name, process.env[name]]));
  try {
    for (const name of Object.keys(saved)) delete process.env[name];
    process.env.DEPLOYMENT_MODE = 'single-tenant';
    snapshot.setRow('email', null);
    snapshot.applyFeatures(EMAIL_INSTALLATION_DOMAIN, target);
    assert.equal(target.EMAIL_ENABLED, false);
    snapshot.setRow('email', STORED_SMTP);
    assert.deepEqual(snapshot.applyFeatures(EMAIL_INSTALLATION_DOMAIN, target), ['EMAIL_ENABLED']);
    assert.equal(target.EMAIL_ENABLED, true, 'live, without a restart');
    target.EMAIL_ENABLED = 'set by a spec';
    assert.deepEqual(snapshot.applyFeatures(EMAIL_INSTALLATION_DOMAIN, target), [], 'unchanged: left alone');
    snapshot.setRow('email', { ...STORED_SMTP, smtp_host: null });
    snapshot.applyFeatures(EMAIL_INSTALLATION_DOMAIN, target);
    assert.equal(target.EMAIL_ENABLED, false, 'the host emptied: off');
  } finally {
    if (previous === undefined) delete process.env.DEPLOYMENT_MODE;
    else process.env.DEPLOYMENT_MODE = previous;
    for (const [name, saved_] of Object.entries(saved)) if (saved_ !== undefined) process.env[name] = saved_;
  }
}

testHalfSetGroupLocksAndSaysWhatIsMissing();
testTheFileChoosesTheProvider();
testCloudHasResendOnly();
testPasswordStaysWithItsDestination();
testSettingsThatGoTogether();
testSmtpRuleOnlyForTheSmtpServer();
testBounds();
testEmailEnabledFollowsTheTransport();
// eslint-disable-next-line no-console
console.log('email-installation-settings.spec: ok');
