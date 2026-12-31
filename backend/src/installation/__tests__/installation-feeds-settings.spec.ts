import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { BadRequestException, Logger, LoggerService, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { CATALOG_SYNC_TASK_NAME } from '../../technologies/catalog/technology-catalog-sync.service';
import { NVD_DEFAULT_BASE_URL, NVD_FEED_TASK_NAME } from '../../vulnerabilities/nvd-feed.service';
import { testNvdKey } from '../../vulnerabilities/nvd-key-test';
import { UserRateLimitGuard } from '../../common/rate-limit.guard';
import { RATE_LIMITS } from '../../common/rate-limit';
import { FEEDS_INSTALLATION_DOMAIN } from '../feeds-installation-settings.domain';
import { nvdApiKey } from '../feeds-installation-settings';
import { Features } from '../../config/features';
import { FEED_TASKS, feedReadStates } from '../feeds-installation-status';
import { installationDomain } from '../installation-domains';
import { domainState, InstallationSettingWriteError, resolveDomain, validateWrite } from '../installation-settings';
import { InstallationSettingsController } from '../installation-settings.controller';
import { installationSettingsSnapshot } from '../installation-settings.snapshot';

// The external feeds of the installation, without a database:
// - the defaults: on in the cloud, off on-premise, the CVE.org list following the vulnerabilities;
//   the file is master (a switch read as before, locked); the switches of `Features`;
// - the NVD key: stored as a secret, never in the state; the reading site follows the snapshot;
//   visible ASCII only, at a write and at a test (it travels in a header);
// - the state of each feed's reading, from the platform tables;
// - the test of an NVD key: one request, one try; accepted, refused (the NVD answers 404 with a
//   `message` header to a key it does not know), or no answer; the key never in the answer or the log;
// - the test route: the typed key, else the one that applies, else 400; the transaction committed
//   before the request; the operator only, limited per user.

const SITE: NodeJS.ProcessEnv = { DEPLOYMENT_MODE: 'single-tenant' };
const CLOUD: NodeJS.ProcessEnv = { DEPLOYMENT_MODE: 'multi-tenant' };
const KEY = 'typed-nvd-key-5e1f0a';
const STORED = 'stored-nvd-key-93c2b7';

const logged: string[] = [];
const captureLogger: LoggerService = {
  log: (message: unknown) => { logged.push(String(message)); },
  warn: (message: unknown) => { logged.push(String(message)); },
  error: (message: unknown) => { logged.push(String(message)); },
  debug: (message: unknown) => { logged.push(String(message)); },
  verbose: (message: unknown) => { logged.push(String(message)); },
};

function values(env: NodeJS.ProcessEnv, row: Record<string, unknown> | null = null) {
  const state = domainState(resolveDomain(FEEDS_INSTALLATION_DOMAIN, row, env));
  return Object.fromEntries(Object.entries(state).map(([key, setting]) => [key, 'value' in setting ? setting.value : setting.has_value]));
}

function testDefaults() {
  assert.equal(installationDomain('feeds'), FEEDS_INSTALLATION_DOMAIN);
  assert.deepEqual(values(SITE), { vulnerability_feed_enabled: false, cve_list_feed_enabled: false, kadratis_feed_enabled: false, linux_packages_feed_enabled: false, technology_catalog_sync_enabled: false, nvd_api_key: false }, 'off on-premise');
  assert.deepEqual(values(CLOUD), { vulnerability_feed_enabled: true, cve_list_feed_enabled: true, kadratis_feed_enabled: true, linux_packages_feed_enabled: true, technology_catalog_sync_enabled: true, nvd_api_key: false }, 'on in the cloud');
  // The CVE.org list follows the vulnerabilities, unless set on its own.
  assert.equal(values(SITE, { vulnerability_feed_enabled: true }).cve_list_feed_enabled, true);
  assert.equal(values(CLOUD, { vulnerability_feed_enabled: false }).cve_list_feed_enabled, false);
  assert.equal(values(CLOUD, { cve_list_feed_enabled: false }).cve_list_feed_enabled, false);
  // So does the Kadratis feed, each on its own.
  assert.equal(values(SITE, { vulnerability_feed_enabled: true }).kadratis_feed_enabled, true);
  assert.equal(values(CLOUD, { vulnerability_feed_enabled: false }).kadratis_feed_enabled, false);
  assert.deepEqual([values(CLOUD, { kadratis_feed_enabled: false }).kadratis_feed_enabled, values(CLOUD, { kadratis_feed_enabled: false }).cve_list_feed_enabled], [false, true]);
  // And the Linux packages.
  assert.equal(values(SITE, { vulnerability_feed_enabled: true }).linux_packages_feed_enabled, true);
  assert.equal(values(CLOUD, { vulnerability_feed_enabled: false }).linux_packages_feed_enabled, false);
  assert.deepEqual([values(CLOUD, { linux_packages_feed_enabled: false }).linux_packages_feed_enabled, values(CLOUD, { linux_packages_feed_enabled: false }).kadratis_feed_enabled], [false, true]);
  const state = domainState(resolveDomain(FEEDS_INSTALLATION_DOMAIN, null, SITE));
  assert.deepEqual(state.vulnerability_feed_enabled, { value: false, default: false, source: 'default', locked: false, file_unreadable: false });
}

function testTheFileIsMaster() {
  // Read as `parseBoolean` read the variable before: true, 1, yes, y, on; anything else is false.
  for (const [raw, expected] of [['true', true], [' YES ', true], ['1', true], ['on', true], ['false', false], ['0', false], ['nope', false]] as const) {
    const resolved = resolveDomain(FEEDS_INSTALLATION_DOMAIN, { vulnerability_feed_enabled: !expected }, { ...SITE, VULNERABILITY_FEED_ENABLED: raw });
    const setting = resolved.get('vulnerability_feed_enabled')!;
    assert.deepEqual([setting.value, setting.source, setting.locked], [expected, 'file', true], raw);
  }
  // Empty counts as absent: the stored value applies.
  assert.equal(values({ ...SITE, VULNERABILITY_FEED_ENABLED: '  ' }, { vulnerability_feed_enabled: true }).vulnerability_feed_enabled, true);
  // The CVE.org list set in the file wins; unset, it follows the file's vulnerabilities.
  assert.equal(values({ ...CLOUD, CVE_LIST_FEED_ENABLED: 'false' }).cve_list_feed_enabled, false);
  assert.equal(values({ ...SITE, VULNERABILITY_FEED_ENABLED: 'true' }).cve_list_feed_enabled, true);
  assert.equal(values({ ...CLOUD, KADRATIS_FEED_ENABLED: 'false' }, { kadratis_feed_enabled: true }).kadratis_feed_enabled, false);
  assert.equal(values({ ...CLOUD, LINUX_PACKAGES_FEED_ENABLED: 'false' }, { linux_packages_feed_enabled: true }).linux_packages_feed_enabled, false);
  // A write of a setting the file gives is refused; the others go.
  const resolved = resolveDomain(FEEDS_INSTALLATION_DOMAIN, null, { ...SITE, TECHNOLOGY_CATALOG_SYNC_ENABLED: 'true' });
  assert.throws(
    () => validateWrite(FEEDS_INSTALLATION_DOMAIN, { technology_catalog_sync_enabled: false }, resolved, { canEncrypt: true, env: SITE }),
    (error: unknown) => error instanceof InstallationSettingWriteError && error.code === 'installation_setting_locked',
  );
  assert.throws(
    () => validateWrite(FEEDS_INSTALLATION_DOMAIN, { vulnerability_feed_enabled: 'yes' }, resolved, { canEncrypt: true, env: SITE }),
    (error: unknown) => error instanceof InstallationSettingWriteError && error.code === 'installation_setting_invalid',
  );
  const written = validateWrite(FEEDS_INSTALLATION_DOMAIN, { vulnerability_feed_enabled: true }, resolved, { canEncrypt: true, env: SITE });
  assert.deepEqual([...written], [['vulnerability_feed_enabled', true]]);
}

function testFeatures() {
  const switches = (env: NodeJS.ProcessEnv, row: Record<string, unknown> | null) => {
    const resolved = resolveDomain(FEEDS_INSTALLATION_DOMAIN, row, env);
    return FEEDS_INSTALLATION_DOMAIN.features!((key) => resolved.get(key)?.value ?? null, { singleTenant: env.DEPLOYMENT_MODE === 'single-tenant' });
  };
  assert.deepEqual(switches(SITE, null), { VULNERABILITY_FEED_ENABLED: false, CVE_LIST_FEED_ENABLED: false, KADRATIS_FEED_ENABLED: false, LINUX_PACKAGES_FEED_ENABLED: false, TECHNOLOGY_CATALOG_SYNC_ENABLED: false });
  assert.deepEqual(
    switches(SITE, { vulnerability_feed_enabled: true, technology_catalog_sync_enabled: true }),
    { VULNERABILITY_FEED_ENABLED: true, CVE_LIST_FEED_ENABLED: true, KADRATIS_FEED_ENABLED: true, LINUX_PACKAGES_FEED_ENABLED: true, TECHNOLOGY_CATALOG_SYNC_ENABLED: true },
  );
}

function testTheKey() {
  const state = domainState(resolveDomain(FEEDS_INSTALLATION_DOMAIN, { nvd_api_key: STORED }, SITE));
  assert.deepEqual(state.nvd_api_key, { has_value: true, stored_unreadable: false, source: 'database', locked: false, file_unreadable: false, max_length: 256 });
  assert.doesNotMatch(JSON.stringify(state), new RegExp(STORED), 'the state never holds the key');
  const file = domainState(resolveDomain(FEEDS_INSTALLATION_DOMAIN, { nvd_api_key: STORED }, { ...SITE, NVD_API_KEY: KEY }));
  assert.deepEqual([file.nvd_api_key.source, file.nvd_api_key.locked], ['file', true], 'the file is master');
  // The reading site follows this process's snapshot.
  const saved = process.env.NVD_API_KEY;
  try {
    delete process.env.NVD_API_KEY;
    installationSettingsSnapshot.setRow('feeds', { nvd_api_key: STORED });
    assert.equal(nvdApiKey(), STORED);
    installationSettingsSnapshot.setRow('feeds', null);
    assert.equal(nvdApiKey(), null);
  } finally {
    if (saved === undefined) delete process.env.NVD_API_KEY;
    else process.env.NVD_API_KEY = saved;
  }
}

/** Keys an HTTP header cannot carry: a line break inside, a space, a character outside visible ASCII. */
const UNSENDABLE_KEYS = ['nvd-key\nInjected: 1', 'nvd key', 'nvd-clé-4f2a', 'nvd-key x', 'nvd\tkey'];

/**
 * A written NVD key holds visible ASCII only: anything else would be refused by `fetch` at each
 * request, with a message that cites the key, up to the run summary and the status of the page.
 */
function testTheKeyCharacters() {
  const resolved = resolveDomain(FEEDS_INSTALLATION_DOMAIN, null, SITE);
  for (const value of UNSENDABLE_KEYS) {
    assert.throws(() => validateWrite(FEEDS_INSTALLATION_DOMAIN, { nvd_api_key: value }, resolved, { canEncrypt: true, row: null }), (error: unknown) => {
      assert.ok(error instanceof InstallationSettingWriteError);
      assert.deepEqual([error.code, error.setting], ['installation_setting_invalid', 'nvd_api_key']);
      assert.ok(!error.message.includes(value.trim()), 'the refusal does not cite the key');
      return true;
    }, JSON.stringify(value));
  }
  // Trimmed first, then held to the characters: a key surrounded by spaces is accepted.
  const values = validateWrite(FEEDS_INSTALLATION_DOMAIN, { nvd_api_key: `  ${KEY}\n` }, resolved, { canEncrypt: true, row: null });
  assert.equal(values.get('nvd_api_key'), KEY);
}

/** A manager answering each statement of `feedReadStates` from the rows given. */
function rowsManager(rows: { sources?: unknown[]; catalog?: unknown[]; failure?: unknown[]; tasks?: unknown[] }): any {
  return {
    query: async (sql: string): Promise<any> => {
      if (sql.includes('vulnerability_feed_sources')) return rows.sources ?? [];
      if (sql.includes('max(last_success_at)')) return rows.catalog ?? [{ last_success_at: null }];
      if (sql.includes('technology_catalog_products')) return rows.failure ?? [];
      if (sql.includes('scheduled_tasks')) return rows.tasks ?? [];
      throw new Error(`unexpected statement: ${sql}`);
    },
  };
}

async function testReadStates() {
  assert.deepEqual(FEED_TASKS, { vulnerabilities: NVD_FEED_TASK_NAME, technology_catalog: CATALOG_SYNC_TASK_NAME }, 'the names of the tasks');
  const today = new Date();
  const at = (hour: number, daysAgo = 1) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - daysAgo, hour));
  const empty = await feedReadStates(rowsManager({}));
  const none = { last_success_at: null, last_failure_at: null, last_error: null, running: false, task_enabled: true };
  assert.deepEqual(empty, { vulnerabilities: { ...none, stale: false }, cve_list: { ...none, stale: false }, kadratis: { ...none, generated_at: null, stale: false }, distributions: [], technology_catalog: none }, 'nothing read yet, the tasks enabled by default');

  const states = await feedReadStates(rowsManager({
    sources: [
      // The NVD failed after its last success: the failure shows with its cause.
      { source: 'nvd', last_success_at: at(6), last_attempt_at: at(12), last_error: 'cpe:a:x: NVD answered HTTP 503' },
      // CVE.org succeeded since its last error: no failure.
      { source: 'cve_org', last_success_at: at(12), last_attempt_at: at(12), last_error: 'old' },
    ],
    catalog: [{ last_success_at: at(4) }],
    failure: [{ catalog_key: 'postgresql', last_success_at: null, last_attempt_at: at(5), last_error: 'endoflife.date answered HTTP 500' }],
    tasks: [{ name: 'vulnerability-feed', enabled: false, running: true }, { name: 'technology-catalog', enabled: true, running: false }],
  }));
  assert.deepEqual(states.vulnerabilities, { last_success_at: at(6), last_failure_at: at(12), last_error: 'cpe:a:x: NVD answered HTTP 503', running: true, task_enabled: false, stale: false });
  assert.deepEqual(states.cve_list, { last_success_at: at(12), last_failure_at: null, last_error: null, running: true, task_enabled: false, stale: false }, 'the list runs in the vulnerability task');
  assert.deepEqual(states.technology_catalog, { last_success_at: at(4), last_failure_at: at(5), last_error: 'postgresql: endoflife.date answered HTTP 500', running: false, task_enabled: true });
  const old = async () => (await feedReadStates(rowsManager({ sources: [{ source: 'nvd', last_success_at: at(6, 5), last_attempt_at: at(6, 5), last_error: null }] }))).vulnerabilities.stale;
  const saved = Features.VULNERABILITY_FEED_ENABLED;
  const answers: unknown[] = [];
  try {
    for (const on of [true, false]) { (Features as any).VULNERABILITY_FEED_ENABLED = on; answers.push(await old()); }
  } finally {
    (Features as any).VULNERABILITY_FEED_ENABLED = saved;
  }
  assert.deepEqual(answers, [true, false], 'the rule of the vulnerabilities page: not read for five days, where the feed is on');
}

type Call = { url: string; key: string | null };

function answering(calls: Call[], answer: { status?: number; headers?: Record<string, string>; failure?: Error; location?: string }): typeof fetch {
  return (async (input: any, init?: any) => {
    calls.push({ url: String(input), key: init?.headers?.apiKey ?? null });
    if (answer.failure) throw answer.failure;
    const status = answer.status ?? 200;
    const headers = { ...(answer.headers ?? {}), ...(answer.location ? { location: answer.location } : {}) };
    return new Response(status === 200 ? '{"totalResults":1,"vulnerabilities":[]}' : null, { status, headers });
  }) as typeof fetch;
}

async function testKeyTest() {
  const cases: Array<[string, Parameters<typeof answering>[1], string]> = [
    ['accepted', {}, 'accepted'],
    ['refused, as the NVD answers a key it does not know', { status: 404, headers: { message: 'Invalid apiKey.' } }, 'refused'],
    ['refused, 401', { status: 401 }, 'refused'],
    ['a 404 that does not name the key: no usable answer', { status: 404 }, 'unreachable'],
    ['a refusal of the cadence', { status: 403 }, 'unreachable'],
    ['a server error', { status: 503 }, 'unreachable'],
    ['no answer, the failure quoting the key', { failure: new TypeError(`Headers.append: "${KEY}" is an invalid header value.`) }, 'unreachable'],
    ['a redirect to another origin is not followed', { status: 302, location: 'https://elsewhere.example/steal' }, 'unreachable'],
  ];
  for (const [name, answer, outcome] of cases) {
    const calls: Call[] = [];
    logged.length = 0;
    const result = await testNvdKey(KEY, { fetch: answering(calls, answer), baseUrl: NVD_DEFAULT_BASE_URL });
    assert.equal(result.outcome, outcome, name);
    assert.equal(result.ok, outcome === 'accepted', name);
    assert.equal(calls.length, 1, `${name}: one request, one try`);
    assert.equal(calls[0].key, KEY, `${name}: the key in the apiKey header`);
    const url = new URL(calls[0].url);
    assert.equal(`${url.origin}${url.pathname}`, NVD_DEFAULT_BASE_URL, `${name}: to the NVD`);
    assert.deepEqual([url.searchParams.get('resultsPerPage'), url.searchParams.get('startIndex')], ['1', '0'], `${name}: one result`);
    assert.doesNotMatch(url.search, new RegExp(KEY), `${name}: never in the address`);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(KEY), `${name}: never in the answer`);
    assert.doesNotMatch(logged.join('\n'), new RegExp(KEY), `${name}: never in the log`);
  }
}

/** The controller as the test route needs it: the settings read the key that applies; nothing else is touched. */
function controller(applied: string | null) {
  const settings = {
    currentValue: async (domain: string, key: string) => {
      assert.deepEqual([domain, key], ['feeds', 'nvd_api_key']);
      return applied;
    },
  };
  const untouched = new Proxy({}, { get: (_target, name) => () => { throw new Error(`${String(name)} called`); } });
  return new InstallationSettingsController(settings as any, untouched as any, untouched as any);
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

async function testTheTestRoute() {
  const handler = InstallationSettingsController.prototype.testNvdKey;
  assert.deepEqual([Reflect.getMetadata(PATH_METADATA, handler), Reflect.getMetadata(METHOD_METADATA, handler)], ['feeds/test-nvd-key', RequestMethod.POST]);
  assert.ok((Reflect.getMetadata(GUARDS_METADATA, handler) ?? []).includes(UserRateLimitGuard), 'limited per user');
  assert.equal(Reflect.getMetadata('THROTTLER:LIMITdefault', handler), RATE_LIMITS.nvdKeyTest.limit);

  const originalFetch = globalThis.fetch;
  try {
    // The typed key, trimmed, before the one that applies; the transaction ends before the request.
    const log: string[] = [];
    const calls: Call[] = [];
    const fetchCalls = answering(calls, {});
    globalThis.fetch = (async (input: any, init?: any) => { log.push('request'); return fetchCalls(input, init); }) as typeof fetch;
    const ctx = { manager: {} } as any;
    const result = await controller(STORED).testNvdKey({ nvd_api_key: `  ${KEY}  ` }, ctx, { queryRunner: requestRunner(log) });
    assert.equal(result.outcome, 'accepted');
    assert.equal(calls[0].key, KEY);
    assert.deepEqual(log, ['commit', 'release', 'request'], 'committed and given back before the request');
    // Without a typed key: the one that applies.
    calls.length = 0;
    await controller(STORED).testNvdKey({}, ctx, { queryRunner: requestRunner([]) });
    assert.equal(calls[0].key, STORED);
    // No key at all: refused, nothing sent, the transaction kept.
    calls.length = 0;
    const kept: string[] = [];
    await assert.rejects(() => controller(null).testNvdKey({ nvd_api_key: '  ' }, ctx, { queryRunner: requestRunner(kept) }), (error: unknown) => {
      assert.ok(error instanceof BadRequestException);
      assert.equal((error.getResponse() as { code: string }).code, 'nvd_api_key_missing');
      return true;
    });
    for (const value of [42, { key: KEY }, 'k'.repeat(257)]) {
      await assert.rejects(() => controller(STORED).testNvdKey({ nvd_api_key: value } as any, ctx, { queryRunner: requestRunner(kept) }), BadRequestException);
    }
    // A key the header could not carry: refused as a write is, without citing it.
    for (const value of UNSENDABLE_KEYS) {
      await assert.rejects(() => controller(STORED).testNvdKey({ nvd_api_key: value }, ctx, { queryRunner: requestRunner(kept) }), (error: unknown) => {
        assert.ok(error instanceof BadRequestException);
        const body = error.getResponse() as { code: string; setting: string };
        assert.deepEqual([body.code, body.setting], ['installation_setting_invalid', 'nvd_api_key']);
        assert.ok(!JSON.stringify(body).includes(value.trim()), 'the refusal does not cite the key');
        return true;
      });
    }
    assert.equal(calls.length, 0, 'nothing is sent');
    assert.deepEqual(kept, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function run() {
  Logger.overrideLogger(captureLogger);
  testDefaults();
  testTheFileIsMaster();
  testFeatures();
  testTheKey();
  testTheKeyCharacters();
  await testReadStates();
  await testKeyTest();
  await testTheTestRoute();
  console.log('installation-feeds-settings.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
