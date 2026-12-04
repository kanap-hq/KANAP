import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NotFoundException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { SingleTenantOnlyGuard } from '../../common/feature-gates';
import { RATE_LIMITS } from '../../common/rate-limit';
import { UserRateLimitGuard } from '../../common/rate-limit.guard';
import { Features } from '../../config/features';
import { ENTRA_INSTALLATION_DOMAIN, defaultEntraRedirectUri, entraAuthorityDirectory } from '../entra-installation-settings.domain';
import { InstallationAdminGuard } from '../installation-admin.guard';
import { installationDomain } from '../installation-domains';
import { InstallationEntraController } from '../installation-entra.controller';
import { domainState, InstallationSettingWriteError, resolveDomain, validateWrite } from '../installation-settings';
import { InstallationSettingsService } from '../installation-settings.service';
import { InstallationSettingsSnapshot } from '../installation-settings.snapshot';

// The Microsoft Entra application of the installation, without a database:
// - the resolution: the four variables in the file (locked, the file's values), part of them (all
//   locked, the missing ones missing), the screen alone, nothing (on site the return address
//   defaults to the address of the installation); a value made of spaces is absent;
// - `ENTRA_SSO` on only with the four, following the snapshot without a restart;
// - the writes: the authority an https address, the return address http(s), a new secret with its
//   authority, another authority drops the stored secret, the file's settings refused;
// - the secret never in the state nor in the audit entry, stored encrypted;
// - the routes: 404 in the cloud before any other check, the operator only, the test limited per
//   user, the snapshot refreshed before the answer of a write.

const SITE: NodeJS.ProcessEnv = { DEPLOYMENT_MODE: 'single-tenant', APP_BASE_URL: 'https://kadratis.example.com/' };
const CLOUD: NodeJS.ProcessEnv = { DEPLOYMENT_MODE: 'multi-tenant', APP_BASE_URL: 'https://app.example.com' };
const FILE: NodeJS.ProcessEnv = {
  ENTRA_CLIENT_ID: 'file-client-id',
  ENTRA_CLIENT_SECRET: 'file-secret-Z9F1',
  ENTRA_AUTHORITY: 'https://login.microsoftonline.com/file-directory',
  ENTRA_REDIRECT_URI: 'https://file.example.com/api/auth/entra/callback',
};
const ROW = {
  client_id: 'screen-client-id',
  client_secret: 'screen-secret-Z7S2',
  authority: 'https://login.microsoftonline.com/screen-directory',
  redirect_uri: 'https://screen.example.com/api/auth/entra/callback',
};

function resolved(env: NodeJS.ProcessEnv, row: Record<string, unknown> | null = null) {
  const settings = resolveDomain(ENTRA_INSTALLATION_DOMAIN, row, env);
  const value = (key: string) => settings.get(key)?.value ?? null;
  return {
    settings,
    values: Object.fromEntries([...settings].map(([key, setting]) => [key, setting.value])),
    sources: Object.fromEntries([...settings].map(([key, setting]) => [key, setting.source])),
    locked: [...settings.values()].map((setting) => setting.locked),
    sso: ENTRA_INSTALLATION_DOMAIN.features!(value, { singleTenant: env.DEPLOYMENT_MODE === 'single-tenant' }).ENTRA_SSO,
  };
}

function testResolution() {
  assert.equal(installationDomain('entra'), ENTRA_INSTALLATION_DOMAIN);

  // The four in the file: the file's values, locked, whatever the screen saved.
  const file = resolved({ ...SITE, ...FILE }, ROW);
  assert.deepEqual(file.values, {
    client_id: FILE.ENTRA_CLIENT_ID, client_secret: FILE.ENTRA_CLIENT_SECRET, authority: FILE.ENTRA_AUTHORITY, redirect_uri: FILE.ENTRA_REDIRECT_URI,
  });
  assert.deepEqual(file.locked, [true, true, true, true]);
  assert.equal(file.sso, true);

  // Part of them: the whole card is locked, the missing ones stay missing (never the screen's).
  const partial = resolved({ ...SITE, ENTRA_CLIENT_ID: FILE.ENTRA_CLIENT_ID }, ROW);
  assert.deepEqual(partial.locked, [true, true, true, true]);
  assert.deepEqual([partial.values.client_id, partial.values.client_secret, partial.values.authority], [FILE.ENTRA_CLIENT_ID, null, null]);
  assert.equal(partial.values.redirect_uri, 'https://kadratis.example.com/api/auth/entra/callback', 'the return address keeps its default');
  assert.equal(partial.sso, false);

  // The screen alone: its values, changeable.
  const screen = resolved(SITE, ROW);
  assert.deepEqual(screen.values, ROW);
  assert.deepEqual(screen.sources, { client_id: 'database', client_secret: 'database', authority: 'database', redirect_uri: 'database' });
  assert.deepEqual(screen.locked, [false, false, false, false]);
  assert.equal(screen.sso, true);

  // Nothing: on site the return address is the installation's address and the callback path; in the cloud none.
  const nothing = resolved(SITE);
  assert.deepEqual(nothing.values, { client_id: null, client_secret: null, authority: null, redirect_uri: 'https://kadratis.example.com/api/auth/entra/callback' });
  assert.equal(nothing.sso, false);
  assert.equal(resolved(CLOUD).values.redirect_uri, null, 'the cloud sets it in the file');

  // In the cloud only the file counts: a stored row is ignored, readable or not.
  const cloudRow = resolved(CLOUD, ROW);
  assert.deepEqual(cloudRow.values, { client_id: null, client_secret: null, authority: null, redirect_uri: null });
  assert.deepEqual(cloudRow.sources, { client_id: 'default', client_secret: 'default', authority: 'default', redirect_uri: 'default' });
  assert.equal(cloudRow.sso, false, 'a row stored in the cloud never turns Microsoft sign-in on');
  assert.equal(resolveDomain(ENTRA_INSTALLATION_DOMAIN, ROW, CLOUD, new Set(['client_secret'])).get('client_secret')!.storedUnreadable, false);
  const cloudFile = resolved({ ...CLOUD, ...FILE }, ROW);
  assert.deepEqual(cloudFile.values, {
    client_id: FILE.ENTRA_CLIENT_ID, client_secret: FILE.ENTRA_CLIENT_SECRET, authority: FILE.ENTRA_AUTHORITY, redirect_uri: FILE.ENTRA_REDIRECT_URI,
  });
  assert.equal(cloudFile.sso, true);
  const cloudPartial = resolved({ ...CLOUD, ENTRA_CLIENT_ID: FILE.ENTRA_CLIENT_ID, ENTRA_AUTHORITY: FILE.ENTRA_AUTHORITY }, ROW);
  assert.deepEqual(cloudPartial.values, { client_id: FILE.ENTRA_CLIENT_ID, client_secret: null, authority: FILE.ENTRA_AUTHORITY, redirect_uri: null });
  assert.equal(cloudPartial.sso, false, 'a partial file in the cloud: off, never completed by a row');
  assert.equal(defaultEntraRedirectUri({ APP_BASE_URL: 'not an address', PUBLIC_APP_URL: 'http://intranet:8080/x' }), 'http://intranet:8080/api/auth/entra/callback');
  assert.equal(defaultEntraRedirectUri({}), null);

  // A value made of spaces is absent: it locks nothing.
  const spaces = resolved({ ...SITE, ENTRA_CLIENT_ID: '   ', ENTRA_AUTHORITY: '\t' }, ROW);
  assert.deepEqual(spaces.locked, [false, false, false, false]);
  assert.equal(spaces.values.client_id, ROW.client_id);

  // The directory an authority names, none for a shared one.
  assert.equal(entraAuthorityDirectory('https://login.microsoftonline.com/contoso.onmicrosoft.com/v2.0'), 'contoso.onmicrosoft.com');
  for (const shared of ['https://login.microsoftonline.com/organizations', 'https://login.microsoftonline.com/common/', 'https://login.microsoftonline.com/Consumers']) {
    assert.equal(entraAuthorityDirectory(shared), null, shared);
  }
}

function testFeatureFollowsTheSnapshot() {
  const snapshot = new InstallationSettingsSnapshot();
  const previous = { ...process.env };
  try {
    for (const name of Object.keys(FILE)) delete process.env[name];
    Object.assign(process.env, SITE);
    const target: Record<string, unknown> = {};
    snapshot.setRow('entra', ROW);
    assert.deepEqual(snapshot.applyFeatures(ENTRA_INSTALLATION_DOMAIN, target), ['ENTRA_SSO']);
    assert.equal(target.ENTRA_SSO, true, 'the application saved on the screen turns Microsoft sign-in on');
    snapshot.setRow('entra', { ...ROW, client_secret: null });
    snapshot.applyFeatures(ENTRA_INSTALLATION_DOMAIN, target);
    assert.equal(target.ENTRA_SSO, false, 'and off without its secret');
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in previous)) delete process.env[name];
    Object.assign(process.env, previous);
  }
}

function refusedWith(code: string) {
  return (error: unknown) => error instanceof InstallationSettingWriteError && error.code === code;
}

function testWrites() {
  const empty = resolveDomain(ENTRA_INSTALLATION_DOMAIN, null, SITE);
  const write = (body: Record<string, unknown>, row: Record<string, unknown> | null = null, env = SITE) =>
    validateWrite(ENTRA_INSTALLATION_DOMAIN, body, resolveDomain(ENTRA_INSTALLATION_DOMAIN, row, env), { canEncrypt: true, row, env });

  assert.throws(() => write({ authority: 'http://login.microsoftonline.com/x' }), refusedWith('entra_authority_invalid'));
  assert.throws(() => write({ authority: 'https://user:pw@login.example.com/x' }), refusedWith('entra_authority_invalid'));
  assert.throws(() => write({ redirect_uri: 'ftp://kadratis.example.com/cb' }), refusedWith('entra_redirect_uri_invalid'));
  assert.equal(write({ redirect_uri: '  ' }).get('redirect_uri'), null, 'emptied: back to the default');
  assert.throws(() => write({ client_secret: 'new-secret' }), refusedWith('installation_setting_destination_required'));
  assert.equal(write({ client_secret: 'new-secret', authority: ROW.authority }).get('client_secret'), 'new-secret');

  // Another authority without a new secret drops the stored one: it never goes to another authority.
  const moved = write({ authority: 'https://login.microsoftonline.com/elsewhere' }, ROW);
  assert.equal(moved.has('client_secret') && moved.get('client_secret'), null);
  assert.equal(write({ client_id: 'another-id' }, ROW).has('client_secret'), false, 'another id keeps it');

  // A file that sets one variable locks the four.
  assert.throws(() => write({ client_id: 'x' }, null, { ...SITE, ENTRA_AUTHORITY: FILE.ENTRA_AUTHORITY }), refusedWith('installation_setting_locked'));
  assert.equal(empty.get('client_secret')!.declaration.type, 'secret');
}

function testTheStateNeverHoldsTheSecret() {
  const state = domainState(resolveDomain(ENTRA_INSTALLATION_DOMAIN, ROW, SITE));
  assert.deepEqual(state.client_secret, { has_value: true, stored_unreadable: false, source: 'database', locked: false, file_unreadable: false, max_length: 1024 });
  const json = JSON.stringify(domainState(resolveDomain(ENTRA_INSTALLATION_DOMAIN, null, { ...SITE, ...FILE })));
  assert.ok(!json.includes('Z7S2') && !json.includes('Z9F1'), 'neither the screen secret nor the file secret');
  assert.equal((state.redirect_uri as { value: unknown }).value, ROW.redirect_uri);
}

/** The service on a table of one row in memory: the audit entries kept, the secret "encrypted". */
function memoryService() {
  let stored: Record<string, unknown> | null = null;
  const audits: any[] = [];
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const manager: any = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.trim().startsWith('SELECT') && sql.includes('installation_entra_settings')) return stored ? [{ ...stored }] : [];
      if (sql.includes('INSERT INTO installation_entra_settings')) {
        const columns = /\(singleton, (.*), updated_at\)/.exec(sql)![1].split(', ');
        stored = { id: 'row-1', ...(stored ?? {}) };
        columns.forEach((column, index) => { stored![column] = params[index]; });
        return [{ id: 'row-1' }];
      }
      return [];
    },
  };
  const cipher: any = {
    canEncrypt: () => true,
    encrypt: (value: string) => `enc:${Buffer.from(value).toString('base64')}`,
    decrypt: (value: string) => Buffer.from(value.slice(4), 'base64').toString(),
  };
  const service = new InstallationSettingsService({ manager } as any, { log: async (entry: any) => { audits.push(entry); } } as any, cipher, new InstallationSettingsSnapshot());
  return { service, manager, audits, queries, row: () => stored };
}

async function testTheAuditNeverHoldsTheSecret() {
  const previous = { ...process.env };
  try {
    for (const name of Object.keys(FILE)) delete process.env[name];
    Object.assign(process.env, SITE);
    const memory = memoryService();
    const state = await memory.service.update('entra', {
      client_id: ROW.client_id, client_secret: ROW.client_secret, authority: ROW.authority,
    }, { manager: memory.manager, userId: 'operator-1' });
    assert.equal((state.settings.client_secret as { has_value: boolean }).has_value, true);
    assert.ok(!JSON.stringify(state).includes(ROW.client_secret), 'the answer never holds the secret');
    assert.equal(memory.audits.length, 1);
    assert.deepEqual(memory.audits[0].after, { client_id: ROW.client_id, client_secret_set: true, authority: ROW.authority });
    assert.equal(memory.audits[0].table, 'installation_entra_settings');
    assert.ok(!JSON.stringify(memory.audits).includes(ROW.client_secret), 'nor the audit entry');
    assert.ok(String(memory.row()!.client_secret_encrypted).startsWith('enc:'), 'stored encrypted');
    assert.ok(!memory.queries.some((query) => query.params.includes(ROW.client_secret)), 'never written in clear');

    // Replaced: the entry says so, still without the value.
    await memory.service.update('entra', { client_secret: 'another-secret-Q4', authority: ROW.authority }, { manager: memory.manager, userId: 'operator-1' });
    assert.deepEqual(memory.audits[1].after, { client_secret_set: true, client_secret_replaced: true });
    assert.ok(!JSON.stringify(memory.audits).includes('another-secret-Q4'));
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in previous)) delete process.env[name];
    Object.assign(process.env, previous);
  }
}

function requestRunner(log: string[]) {
  const runner = {
    isReleased: false,
    isTransactionActive: true,
    commitTransaction: async () => { log.push('commit'); runner.isTransactionActive = false; },
    release: async () => { log.push('release'); runner.isReleased = true; },
  };
  return runner;
}

async function testTheRoutes() {
  // 404 in the cloud before any other check, then the operator of the installation only.
  assert.deepEqual(Reflect.getMetadata(GUARDS_METADATA, InstallationEntraController), [SingleTenantOnlyGuard, JwtAuthGuard, InstallationAdminGuard]);
  assert.equal(Reflect.getMetadata(PATH_METADATA, InstallationEntraController), 'admin/installation/entra');
  const flags = Features as { SINGLE_TENANT: boolean };
  const previous = flags.SINGLE_TENANT;
  try {
    flags.SINGLE_TENANT = false;
    assert.throws(() => new SingleTenantOnlyGuard().canActivate(), NotFoundException);
    flags.SINGLE_TENANT = true;
    assert.equal(new SingleTenantOnlyGuard().canActivate(), true);
  } finally {
    flags.SINGLE_TENANT = previous;
  }
  const testHandler = InstallationEntraController.prototype.test;
  assert.deepEqual([Reflect.getMetadata(PATH_METADATA, testHandler), Reflect.getMetadata(METHOD_METADATA, testHandler)], ['test', RequestMethod.POST]);
  assert.ok((Reflect.getMetadata(GUARDS_METADATA, testHandler) ?? []).includes(UserRateLimitGuard), 'limited per user');
  assert.equal(Reflect.getMetadata('THROTTLER:LIMITdefault', testHandler), RATE_LIMITS.entraApplicationTest.limit);

  // A write: committed, then the snapshot refreshed, then the answer.
  const log: string[] = [];
  const settings: any = {
    update: async () => { log.push('update'); return { encryption_available: true, settings: {} }; },
    refresh: async () => { log.push('refresh'); },
  };
  const controller = new InstallationEntraController(settings, {} as any);
  await controller.update({ client_id: 'x' }, { manager: {} as any, userId: 'u' } as any, { queryRunner: requestRunner(log) });
  assert.deepEqual(log, ['update', 'commit', 'release', 'refresh']);

  // The test: the values resolved in the transaction, Microsoft asked once it is committed.
  const testLog: string[] = [];
  const resolvedForTest = resolveDomain(ENTRA_INSTALLATION_DOMAIN, ROW, SITE);
  const testing: any = { resolveForTest: async (name: string) => { testLog.push(`resolve:${name}`); return resolvedForTest; } };
  const entra: any = {
    testApplication: async (values: unknown) => {
      testLog.push('microsoft');
      assert.deepEqual(values, { clientId: ROW.client_id, clientSecret: ROW.client_secret, authority: ROW.authority });
      return { ok: true, checked: 'token', tested_at: 'now' };
    },
  };
  const result = await new InstallationEntraController(testing, entra).test({}, { manager: {} as any } as any, { queryRunner: requestRunner(testLog) });
  assert.deepEqual(testLog, ['resolve:entra', 'commit', 'release', 'microsoft']);
  assert.equal(result.ok, true);
}

async function main() {
  testResolution();
  testFeatureFollowsTheSnapshot();
  testWrites();
  testTheStateNeverHoldsTheSecret();
  await testTheAuditNeverHoldsTheSecret();
  await testTheRoutes();
  console.log('installation-entra-settings.spec: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
