import * as assert from 'node:assert/strict';
import {
  domainState,
  InstallationDomain,
  InstallationSettingWriteError,
  resolveDomain,
  resolveWrite,
  validateWrite,
} from '../installation-settings';

// The declarations a domain of related settings needs, without a database, on a domain made for
// the spec (a relay with its address, port, user and password, and a second service):
// - `choice`: one of a list of values, from the file, the database or the default;
// - `group`: as soon as the file sets a variable of a group, readable or not, every setting of the
//   group is locked and takes the file value or its default, never the database;
// - `modes`: a setting outside its modes is not in the state and its write is unknown;
// - `destination`: a stored secret whose destination a write changes, without a new one, is cleared;
// - `validate`: the domain's rule, read on the settings as they resolve once the write is stored;
// - a secret has a longest value.

const DOMAIN: InstallationDomain = {
  name: 'spec',
  table: 'installation_spec_settings',
  settings: [
    { key: 'relay_host', column: 'relay_host', env: 'SPEC_RELAY_HOST', type: 'string', maxLength: 253, default: null, group: 'relay', modes: ['single-tenant'] },
    { key: 'relay_port', column: 'relay_port', env: 'SPEC_RELAY_PORT', type: 'integer', min: 1, max: 65_535, file: { min: 1 }, default: 587, group: 'relay', modes: ['single-tenant'] },
    { key: 'relay_user', column: 'relay_user', env: 'SPEC_RELAY_USER', type: 'string', maxLength: 320, default: null, group: 'relay', modes: ['single-tenant'] },
    {
      key: 'relay_password', column: 'relay_password_encrypted', env: 'SPEC_RELAY_PASSWORD', aliases: ['SPEC_RELAY_PASS'], type: 'secret',
      auditKey: 'relay_password_set', maxLength: 16, destination: ['relay_host', 'relay_port'], group: 'relay', modes: ['single-tenant'],
    },
    { key: 'service_key', column: 'service_key_encrypted', env: 'SPEC_SERVICE_KEY', type: 'secret', auditKey: 'service_key_set', group: 'service' },
    { key: 'service_from', column: 'service_from', env: 'SPEC_SERVICE_FROM', type: 'string', maxLength: 320, default: 'spec@example.test', group: 'service' },
    {
      key: 'provider', column: 'provider', type: 'choice', values: ['relay', 'service'], group: ['relay', 'service'], modes: ['single-tenant'],
      // The file chooses when it sets a group; otherwise nothing is chosen until the screen does.
      default: (context) => {
        if (context.groupInFile('relay')) return 'relay';
        if (context.groupInFile('service')) return 'service';
        return null;
      },
    },
  ],
  validate: (after) => {
    if (after.locked('relay_user')) return null;
    if (after.value('relay_user') !== null && after.value('relay_password') === null) {
      return { code: 'spec_password_required', setting: 'relay_password', message: 'A user needs its password.' };
    }
    return null;
  },
};

const SITE = (values: Record<string, string> = {}) => ({ DEPLOYMENT_MODE: 'single-tenant', ...values }) as NodeJS.ProcessEnv;
const CLOUD = (values: Record<string, string> = {}) => ({ DEPLOYMENT_MODE: 'multi-tenant', ...values }) as NodeJS.ProcessEnv;
const ROW = { relay_host: 'db.relay.test', relay_port: 2525, relay_user: 'db-user', relay_password: 'db-password', provider: 'relay', service_key: 'db-key', service_from: 'db@example.test' };

function refusal(fn: () => unknown): { code: string; setting: string | null } {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof InstallationSettingWriteError, String(error));
    return { code: error.code, setting: error.setting };
  }
  assert.fail('expected a refusal');
}

function testChoice() {
  // From the database, else the default.
  assert.equal(resolveDomain(DOMAIN, ROW, SITE()).get('provider')!.value, 'relay');
  assert.equal(resolveDomain(DOMAIN, null, SITE()).get('provider')!.value, null);
  // A stored value outside the list counts as absent.
  assert.equal(resolveDomain(DOMAIN, { provider: 'other' }, SITE()).get('provider')!.source, 'default');
  const state = domainState(resolveDomain(DOMAIN, null, SITE())).provider as { values?: readonly string[] };
  assert.deepEqual(state.values, ['relay', 'service'], 'the state lists the values');
  // A write: one of the values, an empty text clears, anything else is refused.
  const resolved = resolveDomain(DOMAIN, null, SITE());
  assert.equal(validateWrite(DOMAIN, { provider: ' service ' }, resolved, { canEncrypt: true, env: SITE() }).get('provider'), 'service');
  assert.equal(validateWrite(DOMAIN, { provider: '' }, resolved, { canEncrypt: true, env: SITE() }).get('provider'), null);
  assert.deepEqual(refusal(() => validateWrite(DOMAIN, { provider: 'carrier pigeon' }, resolved, { canEncrypt: true, env: SITE() })), {
    code: 'installation_setting_invalid', setting: 'provider',
  });
  assert.equal(refusal(() => validateWrite(DOMAIN, { provider: 3 }, resolved, { canEncrypt: true, env: SITE() })).code, 'installation_setting_invalid');
}

function testGroupLockedByTheFile() {
  // One variable of the group in the file: the whole group is locked, from the file or its default.
  const half = resolveDomain(DOMAIN, ROW, SITE({ SPEC_RELAY_HOST: 'file.relay.test' }));
  for (const key of ['relay_host', 'relay_port', 'relay_user', 'relay_password']) assert.equal(half.get(key)!.locked, true, `${key} locked`);
  assert.deepEqual([half.get('relay_host')!.value, half.get('relay_host')!.source], ['file.relay.test', 'file']);
  assert.deepEqual([half.get('relay_port')!.value, half.get('relay_port')!.source], [587, 'default'], 'the default, never the database');
  assert.deepEqual([half.get('relay_user')!.value, half.get('relay_password')!.value], [null, null]);
  // The other group is untouched; a setting of both groups is locked.
  assert.deepEqual([half.get('service_key')!.value, half.get('service_key')!.locked], ['db-key', false]);
  assert.deepEqual([half.get('provider')!.value, half.get('provider')!.locked], ['relay', true], 'the file chooses');
  // A variable the file sets to a value that cannot be read still locks the group.
  const unreadable = resolveDomain(DOMAIN, ROW, SITE({ SPEC_RELAY_PORT: 'abc' }));
  assert.equal(unreadable.get('relay_port')!.fileUnreadable, true);
  assert.deepEqual([unreadable.get('relay_host')!.value, unreadable.get('relay_host')!.locked], [null, true]);
  // An alias counts; an empty variable or spaces do not.
  assert.equal(resolveDomain(DOMAIN, ROW, SITE({ SPEC_RELAY_PASS: 'p' })).get('relay_host')!.locked, true);
  const blank = resolveDomain(DOMAIN, ROW, SITE({ SPEC_RELAY_HOST: '  ' }));
  assert.deepEqual([blank.get('relay_host')!.value, blank.get('relay_host')!.locked], ['db.relay.test', false]);
  // The second group in the file: the file chooses it.
  assert.equal(resolveDomain(DOMAIN, ROW, SITE({ SPEC_SERVICE_FROM: 'file@example.test' })).get('provider')!.value, 'service');
  // A write to a locked setting of the group is refused; with `ignoreLocked` it is left out.
  assert.deepEqual(refusal(() => validateWrite(DOMAIN, { relay_port: 25 }, half, { canEncrypt: true, row: ROW, env: SITE({ SPEC_RELAY_HOST: 'file.relay.test' }) })), {
    code: 'installation_setting_locked', setting: 'relay_port',
  });
  const kept = validateWrite(DOMAIN, { relay_port: 25, service_from: 'x@example.test' }, half, {
    canEncrypt: true, row: ROW, env: SITE({ SPEC_RELAY_HOST: 'file.relay.test' }), ignoreLocked: true,
  });
  assert.deepEqual([...kept.keys()], ['service_from']);
}

function testModes() {
  const cloud = resolveDomain(DOMAIN, ROW, CLOUD({ SPEC_RELAY_HOST: 'file.relay.test' }));
  assert.deepEqual([...cloud.keys()], ['service_key', 'service_from'], 'the relay and the choice exist on-premise only');
  assert.deepEqual(Object.keys(domainState(cloud)), ['service_key', 'service_from']);
  assert.deepEqual(refusal(() => validateWrite(DOMAIN, { relay_host: 'x' }, cloud, { canEncrypt: true, env: CLOUD() })), {
    code: 'installation_setting_unknown', setting: 'relay_host',
  });
  assert.equal(refusal(() => validateWrite(DOMAIN, { provider: 'relay' }, cloud, { canEncrypt: true, env: CLOUD() })).code, 'installation_setting_unknown');
  // A variable of a setting absent in the mode locks nothing.
  assert.equal(resolveDomain(DOMAIN, ROW, CLOUD({ SPEC_RELAY_HOST: 'x' })).get('service_key')!.locked, false);
}

function testDestination() {
  const resolved = resolveDomain(DOMAIN, ROW, SITE());
  const write = (body: Record<string, unknown>) => validateWrite(DOMAIN, body, resolved, { canEncrypt: true, row: ROW, env: SITE() });
  // Another host or port without a new password: the stored one is cleared, and the user then lacks it.
  assert.deepEqual(refusal(() => write({ relay_host: 'other.relay.test' })), { code: 'spec_password_required', setting: 'relay_password' });
  assert.deepEqual(refusal(() => write({ relay_port: 25 })), { code: 'spec_password_required', setting: 'relay_password' });
  // Without a user the password is cleared, and the write goes through.
  assert.deepEqual([...write({ relay_host: 'other.relay.test', relay_user: null }).entries()], [
    ['relay_host', 'other.relay.test'], ['relay_user', null], ['relay_password', null],
  ]);
  // A new password comes with the new destination.
  assert.equal(write({ relay_host: 'other.relay.test', relay_port: 2525, relay_password: 'new' }).get('relay_password'), 'new');
  // The same destination written another way (case, spaces, the default port given) keeps it.
  assert.equal(write({ relay_host: ' DB.Relay.TEST ', relay_user: 'other-user' }).has('relay_password'), false);
  const atDefault = resolveDomain(DOMAIN, { ...ROW, relay_port: null }, SITE());
  assert.equal(
    validateWrite(DOMAIN, { relay_port: 587 }, atDefault, { canEncrypt: true, row: { ...ROW, relay_port: null }, env: SITE() }).has('relay_password'),
    false,
    'the port already in use, now written',
  );
  // A setting outside the destination keeps it.
  assert.equal(write({ relay_user: 'other-user' }).has('relay_password'), false);
  // A stored password that cannot be decrypted is cleared as well: once the key is back, it would
  // otherwise go to the new destination.
  const unreadableRow = { ...ROW, relay_password: null };
  const unreadable = resolveDomain(DOMAIN, unreadableRow, SITE(), new Set(['relay_password']));
  assert.deepEqual(
    [...validateWrite(DOMAIN, { relay_host: 'other.relay.test', relay_user: null }, unreadable, { canEncrypt: true, row: unreadableRow, env: SITE() }).entries()],
    [['relay_host', 'other.relay.test'], ['relay_user', null], ['relay_password', null]],
    'an unreadable password leaves with its destination',
  );
  assert.equal(
    validateWrite(DOMAIN, { relay_user: null }, unreadable, { canEncrypt: true, row: unreadableRow, env: SITE() }).has('relay_password'),
    false,
    'the same destination keeps it',
  );
  // The resolution once the write is stored.
  const after = resolveWrite(DOMAIN, new Map([['relay_host', 'x.test']]), ROW, SITE());
  assert.deepEqual([after.get('relay_host')!.value, after.get('relay_port')!.value], ['x.test', 2525]);
}

/**
 * A new secret comes with every setting of its destination in the body (null: the default), so
 * that it is never stored for a destination the person did not see: another write may have
 * changed it in between. A clear, an empty text or an absent secret need nothing; a destination
 * the file gives is not asked for.
 */
function testNewSecretComesWithItsDestination() {
  const resolved = resolveDomain(DOMAIN, ROW, SITE());
  const write = (body: Record<string, unknown>) => validateWrite(DOMAIN, body, resolved, { canEncrypt: true, row: ROW, env: SITE() });
  assert.deepEqual(refusal(() => write({ relay_password: 'q' })), { code: 'installation_setting_destination_required', setting: 'relay_password' });
  assert.deepEqual(refusal(() => write({ relay_password: 'q', relay_host: 'db.relay.test' })), {
    code: 'installation_setting_destination_required', setting: 'relay_password',
  }, 'the port is missing');
  try {
    write({ relay_password: 'q', relay_host: 'db.relay.test' });
  } catch (error) {
    assert.deepEqual((error as InstallationSettingWriteError).details, { missing: ['relay_port'] }, 'the settings it lacks');
  }
  assert.equal(write({ relay_password: 'q', relay_host: 'db.relay.test', relay_port: null }).get('relay_password'), 'q', 'null: the default');
  assert.equal(write({ relay_password: '', relay_user: null }).get('relay_password'), null, 'an empty text clears');
  assert.equal(write({ relay_password: null, relay_user: null }).get('relay_password'), null, 'null clears');
  assert.equal(write({ relay_user: 'other-user' }).has('relay_password'), false, 'absent: kept');
  // The other secret has no destination.
  assert.equal(write({ service_key: 'k' }).get('service_key'), 'k');
  // A group the file sets: a test leaves the secret out, nothing is asked.
  const fileEnv = SITE({ SPEC_RELAY_HOST: 'file.relay.test' });
  const fromFile = resolveDomain(DOMAIN, ROW, fileEnv);
  assert.equal(validateWrite(DOMAIN, { relay_password: 'q' }, fromFile, { canEncrypt: true, row: ROW, env: fileEnv, ignoreLocked: true }).size, 0);
}

function testDomainRule() {
  const resolved = resolveDomain(DOMAIN, null, SITE());
  const write = (body: Record<string, unknown>) => validateWrite(DOMAIN, body, resolved, { canEncrypt: true, row: null, env: SITE() });
  assert.deepEqual(refusal(() => write({ relay_user: 'u' })), { code: 'spec_password_required', setting: 'relay_password' });
  assert.equal(write({ relay_host: 'h', relay_port: null, relay_user: 'u', relay_password: 'p' }).get('relay_user'), 'u');
  // The rule reads what is stored with the write: a user already stored, a password given now.
  const stored = resolveDomain(DOMAIN, { relay_user: 'u' }, SITE());
  assert.equal(validateWrite(DOMAIN, { relay_host: null, relay_port: null, relay_password: 'p' }, stored, { canEncrypt: true, row: { relay_user: 'u' }, env: SITE() }).get('relay_password'), 'p');
}

function testSecretLongestValue() {
  const resolved = resolveDomain(DOMAIN, null, SITE());
  const refused = refusal(() => validateWrite(DOMAIN, { relay_user: 'u', relay_password: 'p'.repeat(17) }, resolved, { canEncrypt: true, env: SITE() }));
  assert.deepEqual(refused, { code: 'installation_setting_invalid', setting: 'relay_password' });
  assert.equal((domainState(resolved).relay_password as { max_length?: number }).max_length, 16);
}

testChoice();
testGroupLockedByTheFile();
testModes();
testDestination();
testNewSecretComesWithItsDestination();
testDomainRule();
testSecretLongestValue();
// eslint-disable-next-line no-console
console.log('installation-settings-groups.spec: ok');
