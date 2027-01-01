// @throwaway-db-spec: commits a temporary workspace with its users and records; refuses a developer's appdb
import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';

process.env.AI_SETTINGS_ENABLED = 'true';
process.env.AI_CHAT_ENABLED = 'true';
process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-32-characters-or-more';
process.env.SETTINGS_ENCRYPTION_SECRET ||= 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'outside-calls-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import { DataSource, EntityManager } from 'typeorm';
import { cleanupTenants } from '../../admin/tenants/__tests__/tenant-reset-test-helpers';
import { helpdeskAgentDefaults, sreAgentDefaults } from '../../ai/control-plane/agent/agent-definition-defaults';
import { ACCESS_TOKEN_PURPOSE } from '../../auth/access-token.util';
import { Features } from '../../config/features';
import dataSource from '../../data-source';
import { applyHttpMiddleware, applyTenancyAndPipeline } from '../../http-app';
import { asset, id, seed, type Harness, type World } from '../../inventory/__tests__/inventory.fixtures';
import { seedManagedDocsKnowledgeAssets } from '../../knowledge/integrated-document-seed';
import { RATE_LIMITS } from '../rate-limit';
import { withTenantExecution } from '../tenant-runner';
import { assertThrowawayConnection, assertThrowawayDatabase } from './throwaway-database';

// The routes that call an outside server for the person who waits, over HTTP with the wiring of
// main.ts, in both deployment modes. The outside server is slow and finite. Expected:
// - no pooled connection is held while it answers, and the request ends as before;
// - what the route reads and writes after the call is in the workspace, and stands on what the
//   database holds then: a Netbox preview counts and lists the same records, an asset taken
//   meanwhile is not linked twice;
// - a refused call keeps the message the screen shows, and leaves nothing behind;
// - a record settled meanwhile makes no second asset;
// - an agent tested by hand reads its ticket or alert before the run opens its transaction;
// - a workspace starts a bounded number of these calls a minute, and a person without the right
//   takes nothing from the others.

const NAME = 'outside-calls-http.integration.spec.ts';
const ANSWER_MS = 300;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Answer = { status: number; body: any };
/** What the outside server saw: per path, the fewest connections the pool had out while it answered. */
const outside = { calls: [] as Array<{ path: string; held: number }>, during: null as null | (() => Promise<void>), broken: false, machine: 'app-01' };

function outsideServer(ds: DataSource): http.Server {
  const pool = (ds.driver as any).master;
  const list = (results: unknown[]) => ({ count: results.length, next: null, results });
  const machine = () => ({ id: 1, name: outside.machine, status: { value: 'active' }, site: { slug: 'lorient', name: 'Lorient' } });
  const answer = (path: string): unknown => {
    if (path === '/api/status/') return { 'netbox-version': '4.1.0' };
    if (path === '/api/virtualization/virtual-machines/') return list([machine()]);
    if (path === '/api/virtualization/virtual-machines/1/') return machine();
    if (path.startsWith('/api/table.json')) return { sensors: [], treesize: 3, 'prtg-version': '24.1.92' };
    if (path.startsWith('/api/')) return list([]);
    if (path === '/apirest.php/Ticket/7') return { id: 7, name: 'A closed ticket', status: 6 };
    if (path.startsWith('/apirest.php/search/')) return { totalcount: 1, data: [{ 1: 'Network', 2: 5 }] };
    return { session_token: 's1', session: { glpiID: 7 } };
  };
  return http.createServer(async (req, res) => {
    req.resume();
    const path = new URL(req.url ?? '/', 'http://outside').pathname;
    const call = { path, held: Number.POSITIVE_INFINITY };
    outside.calls.push(call);
    const during = outside.during;
    outside.during = null;
    // Sampled over the wait: a job of the application may hold a connection for a moment.
    const end = Date.now() + ANSWER_MS;
    while (Date.now() < end) {
      call.held = Math.min(call.held, pool.totalCount - pool.idleCount);
      await sleep(10);
    }
    await during?.();
    if (outside.broken) { res.writeHead(500); res.end('{}'); return; }
    if (path.startsWith('/v1/')) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
      return;
    }
    if (path === '/image.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer(path)));
  });
}

async function records(mg: EntityManager, world: World, app: INestApplication, address: string) {
  const { tenantId } = world;
  const cipher = app.get(require('../../ai/ai-secret-cipher.service').AiSecretCipherService);
  const adapter = (kind: string, key: string, metadata: unknown) => mg.query(
    `INSERT INTO ai_adapter_configs (tenant_id, provider_kind, provider_key, implementation, environment, enabled, base_url, credential_ref_json, live_test_safety, metadata_json)
     VALUES ($1, $2, $3, $3, 'production', true, $4, $5::jsonb, 'mock_only', $6::jsonb)`,
    [tenantId, kind, key, address, JSON.stringify({ kind: 'encrypted', ciphertext: cipher.encrypt('stored-token'), material_shape: 'api_token' }), JSON.stringify(metadata)],
  );
  await adapter('inventory', 'netbox', { role_map: { 'kanap:virtual-machines': 'virtual_machine' }, site_map: { lorient: world.locationId } });
  await adapter('monitoring', 'prtg', {});
  await mg.query(`INSERT INTO ai_settings (tenant_id, glpi_enabled, glpi_url, glpi_user_token_encrypted) VALUES ($1, true, $2, $3)`, [tenantId, address, cipher.encrypt('user-token')]);
  const one = (sql: string, params: unknown[] = []) => id(mg, sql, [tenantId, ...params]);
  const guardrails = { configured: true, per_run: { max_estimated_tokens: 40_000, max_estimated_cost_eur: 1 }, daily: { max_agent_runs: 25, max_estimated_tokens: 500_000, max_estimated_cost_eur: 10 } };
  const agent = (type: 'helpdesk' | 'sre', key: string, predicates: unknown[] = []) => {
    const defaults = type === 'sre' ? sreAgentDefaults({ monitoringProviderKey: 'prtg' }) : helpdeskAgentDefaults({ ticketingProviderKey: 'glpi' });
    const scope = {
      ...defaults.scope_policy_json, targeting: { predicates },
      ...(type === 'helpdesk' && { mode: 'all_open', all_open: { enabled: true, max_tickets_per_cycle: 5, max_provider_requests_per_cycle: 5 } }),
    };
    return one(
      `INSERT INTO ai_agent_definitions (tenant_id, agent_key, name, agent_type, status, environment, max_autonomy_level, default_approval_requirement, provider_bindings_json, allowed_capabilities_json, trigger_policy_json, queue_policy_json, scope_policy_json)
       VALUES ($1, $2, $2, $3, 'enabled', $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb)`,
      [key, type, defaults.environment, defaults.max_autonomy_level, defaults.default_approval_requirement, ...[
        defaults.provider_bindings_json, defaults.allowed_capabilities_json, defaults.trigger_policy_json, { ...defaults.queue_policy_json, economic_guardrails: guardrails }, scope,
      ].map((value) => JSON.stringify(value))],
    );
  };
  return {
    agent: await agent('helpdesk', 'helpdesk-spec'),
    newTicketsAgent: await agent('helpdesk', 'new-tickets-spec', [{ field: 'status', operator: 'in', value: ['new'] }]),
    alertsAgent: await agent('sre', 'alerts-spec'),
    task: await one(`INSERT INTO tasks (tenant_id, title, item_number) VALUES ($1, 'A task', 9001)`),
    project: await one(`INSERT INTO portfolio_projects (tenant_id, name, item_number) VALUES ($1, 'A project', 9001)`),
    request: await one(`INSERT INTO portfolio_requests (tenant_id, name, item_number) VALUES ($1, 'A request', 9001)`),
  };
}

async function main() {
  assertThrowawayDatabase(NAME);
  const app: INestApplication = await NestFactory.create(require('../../app.module').AppModule, { logger: false });
  const ds = app.get(DataSource);
  await assertThrowawayConnection(ds, NAME);
  app.get(require('../storage/storage.service').StorageService).putObject = async () => undefined;
  const server = outsideServer(ds);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The outside server is on this machine: allowed for the cloud mode, and for the images in both.
  process.env.SSRF_ALLOWED_HOSTS = '127.0.0.1';
  const singleTenant = Features.SINGLE_TENANT;
  const failures: string[] = [];
  let tenantId: string | null = null;
  try {
    const runner = ds.createQueryRunner();
    await runner.startTransaction();
    const world = await seed({} as Harness, runner);
    ({ tenantId } = world);
    const made = await records(runner.manager, world, app, address);
    const [{ slug }] = await runner.query(`SELECT slug FROM tenants WHERE id = $1`, [tenantId]);
    const [{ email }] = await runner.query(`SELECT email FROM users WHERE tenant_id = $1 AND id = $2`, [tenantId, world.userId]);
    await runner.commitTransaction();
    await runner.release();
    const inTenant = <T>(fn: (mg: EntityManager) => Promise<T>) => withTenantExecution(ds, tenantId!, fn);
    await inTenant((mg) => seedManagedDocsKnowledgeAssets(mg.queryRunner!, tenantId!, { supportedSourceEntityTypes: ['projects'] }));
    const link = (externalId: string, state: string, assetId: string | null = null) => inTenant((mg) => id(mg,
      `INSERT INTO asset_external_links (tenant_id, source, external_type, external_id, external_name, external_url, state, asset_id)
       VALUES ($1, 'netbox', 'vm', $2::text, 'vm-' || $2::text, $3, $4, $5)`,
      [tenantId, externalId, `${address}/virtualization/virtual-machines/${externalId}/`, state, assetId]));
    const machineNamed = (name: string) => inTenant((mg) => asset({ mg, tenantId, locationId: world.locationId } as World, name, { kind: 'virtual_machine' }));

    process.env.DEFAULT_TENANT_SLUG = slug;
    applyHttpMiddleware(app);
    applyTenancyAndPipeline(app, ds);
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    const administrator = { sub: world.userId, email };
    const call = (method: string, path: string, body?: unknown, person = administrator): Promise<Answer> => new Promise((resolve, reject) => {
      const payload = Buffer.from(body === undefined ? '' : JSON.stringify(body));
      const token = jwt.sign({ purpose: ACCESS_TOKEN_PURPOSE, ...person, role: 'temporary', tenant_id: tenantId }, process.env.JWT_SECRET!, { expiresIn: '5m' });
      const req = http.request({
        host: '127.0.0.1', port, method, path, timeout: 60_000,
        headers: { Host: `${slug}.lvh.me`, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Content-Length': String(payload.length) },
      }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: any = text;
          try { parsed = JSON.parse(text); } catch { /* not JSON */ }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      });
      req.on('timeout', () => req.destroy(new Error(`${path}: no answer`)));
      req.on('error', reject);
      req.end(payload);
    });

    const check = async (name: string, run: () => Promise<void>) => {
      outside.calls = [];
      outside.during = null;
      outside.broken = false;
      try {
        await run();
        console.log(`  ok ${name}`);
      } catch (error) {
        failures.push(name);
        console.log(`  FAILED ${name}: ${(error as Error).message}`);
      }
    };
    const idle = (label: string) => {
      assert.ok(outside.calls.length > 0, `${label}: the outside server was called`);
      assert.deepEqual(outside.calls.filter((entry) => entry.held > 0), [], `${label}: no connection is held during the call`);
    };
    /** The route answers, and holds no connection while the outside server does. */
    const free = async (method: string, path: string, body?: unknown): Promise<any> => {
      const answer = await call(method, path, body);
      assert.ok(answer.status < 300, `${method} ${path}: ${answer.status} ${JSON.stringify(answer.body).slice(0, 300)}`);
      idle(path);
      return answer.body;
    };

    const member = (name: string, agents?: string) => inTenant(async (mg) => {
      const roleId = await id(mg, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, 'Spec')`, [tenantId, name]);
      if (agents) await mg.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'ai_agents', $3)`, [tenantId, roleId, agents]);
      const email = `${name}-${randomUUID().slice(0, 8)}@example.test`.toLowerCase();
      return { email, sub: await id(mg, `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, 'Vic', 'Tor', $3, 'enabled')`, [tenantId, email, roleId]) };
    });
    const visitor = await member('Visitor');
    const operator = await member('Operator', 'contributor');

    const image = { source_url: `${address}/image.png` };
    for (const mode of [true, false]) {
      (Features as any).SINGLE_TENANT = mode;
      const label = mode ? 'single-tenant' : 'multi-tenant';
      await check(`${label}: Netbox connection test`, async () => {
        const result = await free('POST', '/netbox/integration/test', {});
        assert.deepEqual([result.ok, result.netbox_version, result.persisted], [true, '4.1.0', true]);
      });
      await check(`${label}: Netbox matches`, async () => {
        const options = await free('GET', '/netbox/mapping-options');
        assert.deepEqual([options.roles[0].vm_count, options.locations.length], [1, 1]);
      });
      await check(`${label}: Netbox preview`, async () => {
        const preview = await free('POST', '/netbox/sync/preview', {});
        assert.deepEqual([preview.ok, preview.counts.create], [true, 1], JSON.stringify(preview).slice(0, 300));
      });
      await check(`${label}: model test`, async () => {
        const result = await free('POST', '/ai/model-configs/test', { provider: 'custom', model: 'm', endpoint_url: `${address}/v1`, api_key: 'k' });
        assert.equal(result.ok, true, result.message);
      });
      await check(`${label}: GLPI test`, async () => {
        const result = await free('POST', '/ai/settings/test-glpi', {});
        assert.deepEqual([result.ok, result.persisted], [true, true], result.message);
      });
      await check(`${label}: PRTG test`, async () => {
        const result = await free('POST', '/ai/admin/integrations/monitoring/prtg/test', {});
        assert.deepEqual([result.ok, result.persisted], [true, true], result.message);
      });
      await check(`${label}: targeting choices`, async () => {
        const result = await free('GET', `/ai/admin/control-plane/agents/${made.agent}/targeting-options/category?query=${label}`);
        assert.deepEqual(result.options.map((option: any) => option.value), ['5']);
      });
      await check(`${label}: targeting preview`, async () => {
        const result = await free('POST', `/ai/admin/control-plane/agents/${made.agent}/targeting-preview`, {});
        assert.equal(typeof result.preview.matchEstimate, 'number');
      });
      await check(`${label}: an agent tested on a ticket it does not watch`, async () => {
        const refused = await call('POST', '/ai/admin/control-plane/uat/ticketing-triage', { provider_key: 'glpi', target_key: '7', agent_definition_id: made.newTicketsAgent }, operator);
        assert.deepEqual([refused.status, refused.body.code], [403, 'AGENT_TICKET_NOT_WATCHED'], JSON.stringify(refused.body));
        idle('ticket test');
      });
      await check(`${label}: an agent tested on an alert it does not watch`, async () => {
        const refused = await call('POST', `/ai/admin/control-plane/agents/${made.alertsAgent}/monitoring-diagnosis/test`, { alert_id: '7' }, operator);
        assert.deepEqual([refused.status, refused.body.code], [403, 'AGENT_ALERT_NOT_WATCHED'], JSON.stringify(refused.body));
        idle('alert test');
      });
    }
    (Features as any).SINGLE_TENANT = true;

    for (const path of [`/tasks/${made.task}`, `/portfolio/projects/${made.project}`, `/portfolio/requests/${made.request}`, `/portfolio/projects/${made.project}/integrated-documents/purpose`]) {
      await check(`image from an address: ${path.replace(/[0-9a-f-]{36}/, ':id')}`, async () => {
        const saved = await free('POST', `${path}/attachments/inline/import`, image);
        assert.ok(saved.id);
      });
    }
    await check('image from an address: a document', async () => {
      const documentId = await inTenant(async (mg) => id(mg,
        `INSERT INTO documents (tenant_id, item_number, title, library_id) VALUES ($1, 9901, 'A document', $2)`,
        [tenantId, await id(mg, `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Library', 'spec-library')`, [tenantId])]));
      assert.ok((await free('POST', `/knowledge/${documentId}/attachments/inline/import`, image)).id);
    });

    await check('an object ignored from the preview', async () => {
      const row = await free('POST', '/netbox/objects/ignore', { external_type: 'vm', external_id: '1' });
      assert.deepEqual([row.state, row.external_name], ['ignored', 'app-01']);
      await inTenant((mg) => mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1`, [tenantId]));
    });
    await check('a preview counts and lists what the database holds after the reading', async () => {
      const gone = await link('99', 'linked', await machineNamed('old-99'));
      outside.during = async () => { await inTenant((mg) => mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1 AND id = $2`, [tenantId, gone])); };
      const preview = await free('POST', '/netbox/sync/preview', {});
      assert.deepEqual([preview.counts.missing, preview.missing.length], [0, 0]);
    });
    await check('a preview whose address changed during the reading says so', async () => {
      const moveTo = (url: string) => inTenant((mg) => mg.query(`UPDATE ai_adapter_configs SET base_url = $2 WHERE tenant_id = $1 AND provider_key = 'netbox'`, [tenantId, url]));
      outside.during = async () => { await moveTo('http://127.0.0.1:9'); };
      const preview = await call('POST', '/netbox/sync/preview', {});
      await moveTo(address);
      assert.deepEqual([preview.body.ok, preview.body.rows, preview.body.counts.create], [false, [], 0], JSON.stringify(preview.body).slice(0, 300));
    });
    await check('an asset another object took during the reading is not linked twice', async () => {
      const record = await link('1', 'ambiguous');
      const taken = await machineNamed('app-01');
      outside.during = async () => { await link('2', 'linked', taken); };
      const refused = await call('POST', `/netbox/records/${record}/resolve`, { action: 'link', asset_id: taken });
      assert.deepEqual([refused.status, refused.body.code], [409, 'NETBOX_ASSET_ALREADY_LINKED']);
      idle('resolve');
      await inTenant((mg) => mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1 AND external_id = '2'`, [tenantId]));
      outside.calls = [];
      const linked = await free('POST', `/netbox/records/${record}/resolve`, { action: 'link', asset_id: taken });
      assert.deepEqual([linked.state, linked.asset.id], ['linked', taken]);
    });

    await check('a record settled meanwhile makes no second asset', async () => {
      const assets = async () => Number((await inTenant((mg) => mg.query(`SELECT count(*) AS n FROM assets WHERE tenant_id = $1`, [tenantId])))[0].n);
      const clear = () => inTenant((mg) => mg.query(`DELETE FROM asset_external_links WHERE tenant_id = $1 AND external_id = '1'`, [tenantId]));
      const create = (record: string) => call('POST', `/netbox/records/${record}/resolve`, { action: 'create' });
      // A name no asset has: the scenario above made an asset of the other one.
      outside.machine = 'app-02';
      await clear();
      let record = await link('1', 'ambiguous');
      const other = await machineNamed('other-01');
      let before = await assets();
      outside.during = async () => { await inTenant((mg) => mg.query(`UPDATE asset_external_links SET state = 'linked', asset_id = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, record, other])); };
      const refused = await create(record);
      assert.deepEqual([refused.status, refused.body.code, await assets()], [400, 'netbox_record_changed', before]);
      // The same choice sent twice at once.
      await clear();
      record = await link('1', 'ambiguous');
      before = await assets();
      const both = await Promise.all([create(record), create(record)]);
      assert.deepEqual([both.map((answer) => answer.status).sort(), await assets()], [[201, 400], before + 1], JSON.stringify(both.map((answer) => answer.body)).slice(0, 400));
    });

    await check('an outside server that fails: the message of the screen, and nothing left behind', async () => {
      outside.broken = true;
      const test = await call('POST', '/netbox/integration/test', {});
      assert.deepEqual([test.status, test.body.ok, test.body.code], [201, false, 'netbox_unreachable']);
      const options = await call('GET', '/netbox/mapping-options');
      assert.deepEqual([options.status, options.body.code], [400, 'netbox_unreachable']);
      const refused = await call('POST', `/tasks/${made.task}/attachments/inline/import`, image);
      assert.deepEqual([refused.status, refused.body.message], [400, 'Unable to fetch remote image: HTTP 500']);
      await sleep(100);
      const pool = (ds.driver as any).master;
      assert.equal(pool.waitingCount, 0);
    });

    await check('a person without the right takes nothing from the administrator', async () => {
      for (const path of [
        '/ai/settings/test-glpi',
        '/ai/admin/control-plane/uat/ticketing-triage',
        `/ai/admin/control-plane/agents/${made.alertsAgent}/monitoring-diagnosis/test`,
        '/ai/admin/control-plane/helpdesk/ticketing-ingestion/poll',
        '/ai/admin/control-plane/helpdesk/glpi-ingestion/poll',
        '/ai/admin/control-plane/sre/monitoring-ingestion/poll',
      ]) {
        const refused = await Promise.all(Array.from({ length: RATE_LIMITS.outsideServerTest.limit + 1 }, () => call('POST', path, {}, visitor)));
        assert.deepEqual(Array.from(new Set(refused.map((answer) => answer.status))).sort(), [403, 429], path);
      }
      assert.equal(outside.calls.length, 0);
      assert.equal((await call('POST', '/ai/settings/test-glpi', {})).status, 201);
    });

    await check('a workspace starts a bounded number of tests a minute', async () => {
      const statuses = await Promise.all(Array.from({ length: RATE_LIMITS.outsideServerTest.limit + 1 }, () => call('POST', '/ai/settings/test-glpi', {})));
      assert.ok(statuses.some((answer) => answer.status === 429), statuses.map((answer) => answer.status).join());
    });
  } finally {
    (Features as any).SINGLE_TENANT = singleTenant;
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    if (tenantId) {
      await dataSource.initialize();
      await cleanupTenants([tenantId]);
      await dataSource.destroy();
    }
    await app.close();
  }
  if (failures.length > 0) throw new Error(`${failures.length} failed: ${failures.join('; ')}`);
  console.log(`${NAME}: ok`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
