import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException, Logger, LoggerService, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { BraveSearchService } from '../../ai/web-search/brave-search.service';
import { UserRateLimitGuard } from '../../common/rate-limit.guard';
import { RATE_LIMITS } from '../../common/rate-limit';
import { Features } from '../../config/features';
import { InstallationAdminGuard } from '../installation-admin.guard';
import { InstallationSettingsController } from '../installation-settings.controller';

// The test of a web search key (`POST admin/installation/ai/test-web-search`): the key typed on
// the screen, else the key that applies. The key goes to the Brave Search address alone; it is
// never kept, logged or returned; the test writes nothing. Only the operator of the installation
// reaches it (the guards of the controller), within a rate limit per user.

const BRAVE_ADDRESS = 'https://api.search.brave.com/res/v1/web/search';
const TYPED = 'typed-key-7f3a91c2';
const RESOLVED = 'resolved-key-0b44d8e1';

type Call = { url: string; token: string | null };

/** fetch answering `status` (or throwing `failure`), keeping each call's address and key. */
function stubFetch(calls: Call[], answer: { status?: number; failure?: (key: string) => Error }) {
  globalThis.fetch = (async (input: any, init?: any) => {
    const token = init?.headers?.['X-Subscription-Token'] ?? null;
    calls.push({ url: String(input), token });
    if (answer.failure) throw answer.failure(String(token));
    const status = answer.status ?? 200;
    return new Response(status === 200 ? JSON.stringify({ web: { results: [{ title: 't', url: 'https://example.com', description: 'd' }] } }) : 'refused', { status });
  }) as typeof fetch;
}

const logged: string[] = [];
const captureLogger: LoggerService = {
  log: (message: unknown) => { logged.push(String(message)); },
  warn: (message: unknown) => { logged.push(String(message)); },
  error: (message: unknown) => { logged.push(String(message)); },
  debug: (message: unknown) => { logged.push(String(message)); },
  verbose: (message: unknown) => { logged.push(String(message)); },
};

/** The controller with settings that must not be touched: the test reads and writes none of them. */
function controller() {
  const untouched = new Proxy({}, { get: (_target, name) => () => { throw new Error(`settings.${String(name)} called`); } });
  return new InstallationSettingsController(untouched as any, new BraveSearchService());
}

async function testRouteShapeAndGuards() {
  const handler = InstallationSettingsController.prototype.testWebSearch;
  assert.equal(typeof handler, 'function', 'the route exists');
  assert.equal(Reflect.getMetadata(PATH_METADATA, handler), 'ai/test-web-search');
  assert.equal(Reflect.getMetadata(METHOD_METADATA, handler), RequestMethod.POST);
  assert.equal(Reflect.getMetadata(PATH_METADATA, InstallationSettingsController), 'admin/installation');
  const classGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, InstallationSettingsController) ?? [];
  assert.ok(classGuards.includes(InstallationAdminGuard), 'the operator of the installation only');
  const routeGuards: unknown[] = Reflect.getMetadata(GUARDS_METADATA, handler) ?? [];
  assert.ok(routeGuards.includes(UserRateLimitGuard), 'limited per user');
  assert.equal(Reflect.getMetadata('THROTTLER:LIMITdefault', handler), RATE_LIMITS.webSearchKeyTest.limit);
  assert.equal(Reflect.getMetadata('THROTTLER:TTLdefault', handler), RATE_LIMITS.webSearchKeyTest.ttl);
}

async function testRefusedOutsideTheOperator() {
  const guard = new InstallationAdminGuard({} as any);
  const original = Features.SINGLE_TENANT;
  const request = (req: Record<string, unknown>) => ({ switchToHttp: () => ({ getRequest: () => req }) }) as any;
  try {
    (Features as any).SINGLE_TENANT = false;
    await assert.rejects(() => guard.canActivate(request({ user: { sub: 'u' }, isPlatformHost: false })), ForbiddenException, 'cloud: a workspace host');
    (Features as any).SINGLE_TENANT = true;
    const member = {
      manager: {
        getRepository: (entity: unknown) => (entity as { name?: string })?.name === 'User'
          ? { findOne: async () => ({ id: 'u', status: 'enabled', role: { role_name: 'Contributor' } }) }
          : { find: async () => [] },
      },
    };
    await assert.rejects(() => guard.canActivate(request({ user: { sub: 'u' }, queryRunner: member })), ForbiddenException, 'on-premise: not an Administrator');
  } finally {
    (Features as any).SINGLE_TENANT = original;
  }
}

async function testTypedKeyGoesToBraveOnly() {
  const calls: Call[] = [];
  stubFetch(calls, {});
  process.env.BRAVE_SEARCH_API_KEY = RESOLVED;
  const result = await controller().testWebSearch({ web_search_api_key: `  ${TYPED}  ` });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1, 'one search');
  assert.ok(calls[0].url.startsWith(`${BRAVE_ADDRESS}?`), calls[0].url);
  assert.equal(calls[0].token, TYPED, 'the typed key, trimmed, before the resolved one');
  assert.doesNotMatch(JSON.stringify(result), new RegExp(TYPED));
}

async function testResolvedKeyWithoutBody() {
  for (const body of [undefined, {}, { web_search_api_key: null }, { web_search_api_key: '   ' }]) {
    const calls: Call[] = [];
    stubFetch(calls, {});
    process.env.BRAVE_SEARCH_API_KEY = RESOLVED;
    const result = await controller().testWebSearch(body as any);
    assert.equal(result.ok, true, JSON.stringify(body));
    assert.equal(calls[0]?.token, RESOLVED, `${JSON.stringify(body)}: the key that applies`);
  }
  const calls: Call[] = [];
  stubFetch(calls, {});
  delete process.env.BRAVE_SEARCH_API_KEY;
  const none = await controller().testWebSearch({});
  assert.deepEqual(none, { ok: false, message: 'Web search is not available on this installation.', latency_ms: null });
  assert.equal(calls.length, 0, 'no key: nothing is sent');
}

async function testKeyNeverReturnedNorLogged() {
  delete process.env.BRAVE_SEARCH_API_KEY;
  // Brave refuses the key, then a failure whose message quotes it (as an invalid header value does).
  for (const answer of [{ status: 401 }, { failure: (key: string) => new TypeError(`Headers.append: "${key}" is an invalid header value.`) }]) {
    const calls: Call[] = [];
    stubFetch(calls, answer);
    logged.length = 0;
    const result = await controller().testWebSearch({ web_search_api_key: TYPED });
    assert.equal(result.ok, false);
    assert.equal(calls[0].token, TYPED);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(TYPED), 'the answer never holds the key');
    assert.ok(logged.length > 0, 'the failure is logged');
    assert.doesNotMatch(logged.join('\n'), new RegExp(TYPED), 'the log never holds the key');
  }
}

async function testRefusesAnythingButText() {
  for (const value of [42, true, { key: TYPED }, ['k'], 'k'.repeat(4097)]) {
    const calls: Call[] = [];
    stubFetch(calls, {});
    await assert.rejects(async () => controller().testWebSearch({ web_search_api_key: value } as any), BadRequestException);
    assert.equal(calls.length, 0, 'nothing is sent');
  }
}

async function run() {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.BRAVE_SEARCH_API_KEY;
  Logger.overrideLogger(captureLogger);
  try {
    await testRouteShapeAndGuards();
    await testRefusedOutsideTheOperator();
    await testTypedKeyGoesToBraveOnly();
    await testResolvedKeyWithoutBody();
    await testKeyNeverReturnedNorLogged();
    await testRefusesAnythingButText();
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.BRAVE_SEARCH_API_KEY;
    else process.env.BRAVE_SEARCH_API_KEY = originalKey;
  }
  console.log('installation-web-search-test.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
