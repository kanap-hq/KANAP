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
// reaches it (the guards of the controller), within a rate limit per user. The guards read in the
// request's transaction; the search runs once that transaction is committed and its connection
// given back, so no transaction or pooled connection waits on Brave.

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
  // The e-mail service is not touched either.
  return new InstallationSettingsController(untouched as any, new BraveSearchService(), untouched as any);
}

type Runner = { isReleased: boolean; isTransactionActive: boolean; commitTransaction: () => Promise<void>; release: () => Promise<void> };

/** The request's runner as TenantInitGuard leaves it: connected, transaction open. */
function requestRunner(log: string[]): Runner {
  const runner: Runner = {
    isReleased: false,
    isTransactionActive: true,
    commitTransaction: async () => { log.push('commit'); runner.isTransactionActive = false; },
    release: async () => { log.push('release'); runner.isReleased = true; },
  };
  return runner;
}

/** The route as Nest calls it: the body, and a request holding its transaction. */
function testWebSearch(body: unknown, req: Record<string, unknown> = { queryRunner: requestRunner([]) }) {
  return controller().testWebSearch(body as any, req);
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
  const result = await testWebSearch({ web_search_api_key: `  ${TYPED}  ` });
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
    const result = await testWebSearch(body as any);
    assert.equal(result.ok, true, JSON.stringify(body));
    assert.equal(calls[0]?.token, RESOLVED, `${JSON.stringify(body)}: the key that applies`);
  }
  const calls: Call[] = [];
  stubFetch(calls, {});
  delete process.env.BRAVE_SEARCH_API_KEY;
  const none = await testWebSearch({});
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
    const result = await testWebSearch({ web_search_api_key: TYPED });
    assert.equal(result.ok, false);
    assert.equal(calls[0].token, TYPED);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(TYPED), 'the answer never holds the key');
    assert.ok(logged.length > 0, 'the failure is logged');
    assert.doesNotMatch(logged.join('\n'), new RegExp(TYPED), 'the log never holds the key');
  }
}

async function testNoTransactionDuringTheSearch() {
  const log: string[] = [];
  const runner = requestRunner(log);
  const req: Record<string, unknown> = { queryRunner: runner };
  let seen: { released: boolean; inTransaction: boolean; onRequest: unknown } | null = null;
  globalThis.fetch = (async () => {
    log.push('search');
    seen = { released: runner.isReleased, inTransaction: runner.isTransactionActive, onRequest: req.queryRunner };
    return new Response(JSON.stringify({ web: { results: [] } }), { status: 200 });
  }) as typeof fetch;
  const result = await testWebSearch({ web_search_api_key: TYPED }, req);
  assert.equal(result.ok, true);
  assert.deepEqual(log, ['commit', 'release', 'search'], 'committed and given back before the search');
  assert.deepEqual(seen, { released: true, inTransaction: false, onRequest: null }, 'no transaction or connection during the search');
  assert.equal(req._tenantRunnerReleased, true, 'the interceptor finds the runner already given back');

  // A refused key is refused before the transaction ends: nothing is sent, the request keeps its runner.
  const kept: string[] = [];
  const keptRunner = requestRunner(kept);
  await assert.rejects(() => testWebSearch({ web_search_api_key: 42 }, { queryRunner: keptRunner }), BadRequestException);
  assert.deepEqual(kept, []);
}

async function testRefusesAnythingButText() {
  for (const value of [42, true, { key: TYPED }, ['k'], 'k'.repeat(4097)]) {
    const calls: Call[] = [];
    stubFetch(calls, {});
    await assert.rejects(async () => testWebSearch({ web_search_api_key: value } as any), BadRequestException);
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
    await testNoTransactionDuringTheSearch();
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
