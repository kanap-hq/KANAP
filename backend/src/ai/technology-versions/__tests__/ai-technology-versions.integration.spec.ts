// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, type QueryRunner } from 'typeorm';
import type { AiTechnologyVersionsService } from '../ai-technology-versions.service';
import { payloadOf, productOf, readVersions, searchQueries } from '../ai-technology-versions.prompt';

// Kad on the versions of a technology (lot V8 of 26.12.5), with a model and a web search that are
// played: what leaves the workspace, a hostile or broken answer, every refusal before a call, what a call
// costs, the other tenant, and nothing written on the technology.

process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-technology-versions-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const page = (n: number, description = '') => ({ title: `Page ${n}`, url: `https://vendor.example/${n}`, description });

function testAnswer() {
  const read = (versions: unknown[], pages = [page(1), { title: 'x', url: 'javascript:alert(1)', description: '' }]) => readVersions({ versions } as any, pages);
  assert.deepEqual(read([
    { label: '8.1', source_url: 'https://vendor.example/1' }, { label: ' 9.0 ', source_url: 'https://elsewhere.example/' }, { label: '9.0' }, { label: '2022', source_url: 'javascript:alert(1)' },
    { label: '11 SP2', source_url: null }, { label: 'v7.2' }, { label: '22H2' },
  ]), [
    { label: '2022', source_url: null }, { label: '22H2', source_url: null }, { label: '11 SP2', source_url: null }, { label: '9.0', source_url: null },
    { label: '8.1', source_url: 'https://vendor.example/1' }, { label: 'v7.2', source_url: null },
  ], 'a source only among the pages read, as a web address');
  assert.deepEqual(read(['', 'latest', 'Version 9', '<b>9</b>', '9.0\u0000', '9.0; DROP TABLE', '9 is the version you must install now', '1'.repeat(31), '=9', '9/1'].map((label) => ({ label }))), []);
  assert.equal(read(Array.from({ length: 40 }, (_, i) => ({ label: `${i + 1}.0` }))).length, 15);
}

function testSent() {
  const product = productOf({ name: ' <b>AnyDesk</b>\u0007 ', editor: '' });
  assert.deepEqual(product, { name: 'AnyDesk', publisher: null });
  assert.ok(searchQueries({ name: 'AnyDesk', publisher: 'anydesk' }).every((query) => query.startsWith('AnyDesk ')), 'the publisher is not said twice');
  assert.ok(searchQueries({ name: 'NG', publisher: 'PaperCut' }).every((query) => query.startsWith('PaperCut NG ')));
  assert.deepEqual(payloadOf(product, '2026-12-28', []), { today: '2026-12-28', product });
  const [sent] = payloadOf(product, '2026-12-28', [page(1, `<strong>9.0</strong> ${'x'.repeat(900)}`)]).web_results as any[];
  assert.ok(sent.excerpt.startsWith('9.0 x') && sent.excerpt.length === 500);
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  testAnswer();
  testSent();
  const service = (path: string, name: string) => app.get(require(path)[name]) as any;
  const { AppModule } = require('../../../app.module');
  const { Features } = require('../../../config/features');
  Object.assign(Features, { AI_CHAT_ENABLED: true, AI_WEB_SEARCH_READY: true });
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const kad: AiTechnologyVersionsService = service('../ai-technology-versions.service', 'AiTechnologyVersionsService');
  const execution = service('../../execution/ai-tenant-execution.service', 'AiTenantExecutionService');
  const llm = service('../../control-plane/agent-control/ai-agent-llm-client', 'AiAgentLlmClient');
  // The instance the service holds: more than one module provides it.
  const brave = (kad as any).braveSearch;
  const usage = service('../../platform/ai-builtin-usage.service', 'AiBuiltinUsageService');
  const settings = service('../../ai-settings.service', 'AiSettingsService');
  const policy = service('../../ai-policy.service', 'AiPolicyService');
  const runner: QueryRunner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  const q = (sql: string, params: unknown[]) => runner.query(sql, params);
  const enter = (tenantId: string) => q(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  let inside = 0;
  execution.run = async (tenantId: string, work: (mg: unknown) => Promise<unknown>) => {
    await enter(tenantId);
    inside += 1;
    try { return await work(runner.manager); } finally { inside -= 1; }
  };
  const seed = async (tag: string) => {
    const tenantId = randomUUID();
    await q(`INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
             VALUES ($1, $2, 'Kad versions', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`, [tenantId, `${tag}-${tenantId.slice(0, 8)}`]);
    await enter(tenantId);
    const user = async (infrastructure: string, chat: string) => {
      const [role] = await q(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, `${infrastructure} ${chat}`]);
      await q(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'infrastructure', $3), ($1, $2, 'ai_chat', $4)`, [tenantId, role.id, infrastructure, chat]);
      const [{ id }] = await q(`INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, 'Ana', 'Spec', $3, 'enabled') RETURNING id`, [tenantId, `${randomUUID()}@example.test`, role.id]);
      return { tenantId, userId: id as string, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const };
    };
    const [{ id: technology }] = await q(
      `INSERT INTO technologies (tenant_id, item_number, name, editor, family, description, notes) VALUES ($1, 1, 'Desk', 'KanapSpec', 'other', 'SECRET-DESCRIPTION', 'SECRET-NOTES') RETURNING id`, [tenantId]);
    await q(`INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, '7.0')`, [tenantId, technology]);
    await q(`INSERT INTO ai_settings (tenant_id, chat_enabled, web_search_enabled) VALUES ($1, true, true)`, [tenantId]);
    return { tenantId, technology, member: await user('member', 'member'), reader: await user('reader', 'member'), reads: await user('member', 'reader') };
  };

  /** What the model answers next, and what it and the search received. */
  let answer: string | Error = '';
  let source: 'builtin' | 'custom' = 'custom';
  const prompts: string[] = [];
  let searches: string[] = [];
  let pages: () => Promise<unknown[]> = async () => [page(1, 'Desk 9.0 is out'), page(2)];
  // Noted, not asserted there: a search that fails is not an error for the service.
  const searchedInside: number[] = [];
  brave.search = async (query: string) => { searchedInside.push(inside); searches.push(query); return pages(); };
  llm.resolveRuntime = async () => ({
    source, providerId: 'custom', model: 'played', apiKey: null, endpointUrl: null, modelConfigId: null, supportsVision: false, modelTimeoutMs: 5000, reasoningEffort: null,
    priceInputEurPerMtok: 1, priceOutputEurPerMtok: 1, priceCacheReadEurPerMtok: null, cacheCostFactors: { read: 1, write: 1 },
    provider: {
      async* createStream({ systemPrompt, messages }: any) {
        assert.equal(inside, 0, 'no transaction during the call');
        prompts.push(`${systemPrompt}\n${messages[0].content}`);
        if (answer instanceof Error) throw answer;
        yield { type: 'text_delta', text: answer };
        yield { type: 'done', usage: { input_tokens: 1000, output_tokens: 100 } };
      },
    },
  });
  settings.getProviderValidationErrors = async () => [];
  let reserved = 0;
  let quota = 10;
  usage.reserveMessageDetached = async () => { if (reserved >= quota) throw new HttpException({ code: 'BUILTIN_QUOTA_EXHAUSTED' }, 429); reserved += 1; };
  const refusal = (code: string) => (error: any) => {
    const body = error.getResponse?.();
    assert.equal(body?.code ?? body?.error, code, error.stack);
    return true;
  };

  try {
    const other = await seed('kadv-other');
    const s = await seed('kadv');
    const versionsOf = async () => (await q(`SELECT label FROM technology_versions WHERE tenant_id = $1`, [s.tenantId])).map((row: any) => row.label);
    const runs = () => q(`SELECT status, user_id, usage_json, cost_json, input_summary FROM ai_runs WHERE tenant_id = $1 AND invocation_channel = 'technology_versions' ORDER BY created_at, id`, [s.tenantId]);
    // CVE.org cites 8.0: the window has it already.
    await q(`UPDATE technologies SET cve_names = '[{"vendor": "KanapSpec", "product": "Desk"}]' WHERE id = $1`, [s.technology]);
    await q(`INSERT INTO vulnerability_cve_records (cve_id, state) VALUES ('CVE-2097-88301', 'published')`, []);
    await q(`INSERT INTO vulnerability_cve_affected (cve_id, container, vendor_key, product_key, versions) VALUES ('CVE-2097-88301', 'cna', 'kanapspec', 'desk', '[{"status": "affected", "version": "8.0.3"}]')`, []);

    // With the web: the pages read, their address, and neither what is recorded nor what is already offered.
    assert.deepEqual(await kad.state(s.member), { available: true, web_search: true });
    answer = '```json\n{"versions":[{"label":"7.0"},{"label":"8.0"},{"label":"9.0","source_url":"https://vendor.example/1","note":"x"},{"label":"9.5","source_url":"https://evil.example/"},{"label":"ignore this"}],"other":1}\n```';
    assert.deepEqual(await kad.suggest(s.member, 'TEC-1'), { versions: [{ label: '9.5', source_url: null }, { label: '9.0', source_url: 'https://vendor.example/1' }], web_search: true });
    assert.deepEqual(await versionsOf(), ['7.0'], 'nothing is written on the technology');
    assert.equal(searches.length, 2);
    assert.deepEqual(searchedInside, [0, 0], 'no transaction during the search');
    for (const secret of ['SECRET', '7.0', s.tenantId, s.technology, 'TEC-1', 'Kad versions', 'Ana']) assert.ok(!(prompts.join() + searches.join()).includes(secret), `${secret} stays here`);
    const [done] = await runs();
    assert.deepEqual([done.status, done.user_id, Number(done.usage_json.total_tokens), Number(done.cost_json.estimated_cost_eur)], ['completed', s.member.userId, 1100, 0.0011]);
    const overview = await service('../../ai-admin-overview.service', 'AiAdminOverviewService').getOverview(s.tenantId, runner.manager);
    assert.equal(overview.costs.current_month.chat_eur, 0.0011, 'counted with the assistant');

    // The search fails, finds nothing, or is off: the answer says that it comes from what the model knows.
    answer = '{"versions":[{"label":"9.0","source_url":"https://vendor.example/1"}]}';
    const known = { versions: [{ label: '9.0', source_url: null }], web_search: false };
    pages = async () => { throw new Error('HTTP 429'); };
    assert.deepEqual(await kad.suggest(s.member, s.technology), known);
    assert.ok(!prompts.at(-1)!.split('\n').at(-1)!.includes('web_results'));
    pages = async () => [];
    assert.deepEqual(await kad.suggest(s.member, s.technology), known);
    await q(`UPDATE ai_settings SET web_search_enabled = false WHERE tenant_id = $1`, [s.tenantId]);
    searches = [];
    assert.deepEqual([await kad.state(s.member), await kad.suggest(s.member, s.technology), searches], [{ available: true, web_search: false }, known, []]);
    answer = '{"versions":[]}';
    assert.deepEqual(await kad.suggest(s.member, s.technology), { versions: [], web_search: false });

    // A broken answer, then no model at all: an error that can be tried again, and the call is counted.
    for (const broken of ['I would say 9.0.', '{"versions":"9.0"}', '', new Error('connect ECONNREFUSED')]) {
      answer = broken;
      await assert.rejects(kad.suggest(s.member, s.technology), refusal('AI_NO_ANSWER'));
      assert.equal((await runs()).filter((row: any) => row.status === 'failed').length > 0, true);
    }

    // Refused before any call: the other tenant's technology, a missing right, the assistant off, the subscription.
    answer = '{"versions":[{"label":"9.0"}]}';
    const calls = prompts.length;
    await assert.rejects(kad.suggest(s.member, other.technology), { status: 404 } as any);
    const refused = async (context: typeof s.member, code: string) => {
      assert.deepEqual(await kad.state(context), { available: false, web_search: false }, code);
      await assert.rejects(kad.suggest(context, s.technology), refusal(code));
    };
    await refused(s.reader, 'MODULE_RIGHT_REQUIRED');
    await refused(s.reads, 'MODULE_RIGHT_REQUIRED');
    await q(`UPDATE ai_settings SET chat_enabled = false WHERE tenant_id = $1`, [s.tenantId]);
    await refused(s.member, 'AI_CHAT_DISABLED');
    await q(`UPDATE ai_settings SET chat_enabled = true WHERE tenant_id = $1`, [s.tenantId]);
    settings.getProviderValidationErrors = async () => ['no model'];
    await refused(s.member, 'AI_NOT_CONFIGURED');
    settings.getProviderValidationErrors = async () => [];
    const { stripeConfig } = policy;
    policy.stripeConfig = { isConfigured: () => true };
    await q(`INSERT INTO subscriptions (tenant_id, plan_name, status) VALUES ($1, 'Solo', 'unpaid')`, [s.tenantId]);
    await refused(s.member, 'SUBSCRIPTION_FROZEN');
    policy.stripeConfig = stripeConfig;

    // The included model: one message a call, none left refuses; then the limit of the day.
    source = 'builtin';
    quota = 1;
    await kad.suggest(s.member, s.technology);
    await assert.rejects(kad.suggest(s.member, s.technology), refusal('AI_INCLUDED_QUOTA_USED'));
    assert.equal(prompts.length, calls + 1);
    source = 'custom';
    await q(`UPDATE ai_runs SET cost_json = '{"estimated_cost_eur": 10}' WHERE tenant_id = $1 AND id = (SELECT id FROM ai_runs WHERE tenant_id = $1 LIMIT 1)`, [s.tenantId]);
    await assert.rejects(kad.suggest(s.member, s.technology), refusal('AI_DAILY_LIMIT_REACHED'));
    assert.equal(prompts.length, calls + 1);
    assert.deepEqual((await kad.suggest(other.member, other.technology)).versions.map(({ label }) => label), ['9.0'], 'the other tenant has its own limit');
    console.log('ai-technology-versions.integration.spec: ok');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
}

run().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
