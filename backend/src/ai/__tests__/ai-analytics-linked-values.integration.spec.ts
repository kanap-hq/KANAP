// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { PgClient, seedPerson, seedRole } from '../../data-access/__tests__/data-access-test-helpers';

process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.AI_MCP_ENABLED = 'true';
process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-linked-values-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

// The linked values of a dimension's values for Kad and the MCP server, through the real tool
// registry and preview service, against the database:
// - a linked value is set, replaced and removed by `update_master_data_record`, and set at
//   `create_master_data_record`: the card names the field by its label and the value by its name,
//   never an id; the approval writes it through the linked values service (its history, its
//   refusals), and an undo restores it;
// - refused at the preview: a field the value's dimension does not fill, a Run or build that is not
//   run or build, a value of another dimension, a disabled value; refused without the right to
//   modify analytics values;
// - Kad's import of values reads the linked-value columns of the values file.

let app: INestApplicationContext;
let dataSource: DataSource;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

type Seed = Awaited<ReturnType<typeof seed>>;

async function inTransaction(fn: (runner: QueryRunner) => Promise<void>): Promise<void> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await fn(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

function pg(runner: QueryRunner): PgClient {
  return {
    connect: async () => undefined,
    end: async () => undefined,
    query: async (sql: string, params?: unknown[]) => ({ rows: await runner.query(sql, params as any[]) }),
  };
}

function service<T = any>(path: string, name: string): T {
  return app.get(require(path)[name]);
}

async function seed(runner: QueryRunner) {
  const [{ current }] = await runner.query(`SELECT current_database() AS current`);
  assert.notEqual(current, 'appdb', 'this spec does not write the dev database');
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{"reporting_currency":"EUR"}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `ai-linked-${tenantId.slice(0, 8)}`, `AI linked ${tenantId.slice(0, 8)}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  // A chat model, so that the write tools are offered.
  const [model] = await runner.query(
    `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
     VALUES ($1, 'linked-test-model', 'custom', 'linked-test-model', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`,
    [tenantId],
  );
  await runner.query(
    `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
     VALUES ($1, true, true, false, false, $2, now(), now())`,
    [tenantId, model.id],
  );
  const client = pg(runner);
  const admin = await seedPerson(client, tenantId, 'all', await seedRole(client, tenantId, 'Administrator'));
  const role = async (name: string, permissions: Record<string, string>) => {
    const id = await seedRole(client, tenantId, name);
    for (const [resource, level] of Object.entries(permissions)) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, id, resource, level]);
    }
    return seedPerson(client, tenantId, 'all', id);
  };
  // The tool is offered (companies), the analytics values are only read.
  const reader = await role('Analytics reader', { ai_chat: 'member', analytics: 'reader', companies: 'member' });
  const noRight = await role('Applications only', { ai_chat: 'member', ai_mcp: 'reader', applications: 'reader' });

  const ctx = { manager: runner.manager, tenantId, userId: admin };
  const axes = service('../../analytics/analytics-axes.service', 'AnalyticsAxesService');
  const values = service('../../analytics/analytics-categories.service', 'AnalyticsCategoriesService');
  const linked = service('../../analytics/analytics-linked-values.service', 'AnalyticsLinkedValuesService');
  const orders = await axes.create({ code: 'orders', name: 'Ordre' }, ctx);
  const activity = await axes.create({ code: 'activity', name: 'Activité' }, ctx);
  const projects = await values.create({ axis_id: activity.id, name: 'Projets' }, admin, ctx);
  const operations = await values.create({ axis_id: activity.id, name: 'Exploitation' }, admin, ctx);
  const retired = await values.create({ axis_id: activity.id, name: 'Ancienne' }, admin, ctx);
  await values.update(retired.id, { status: 'disabled' }, admin, ctx);
  const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, admin, ctx);
  const runBuildField = await linked.addField(orders.id, { field: 'run_build' }, ctx);
  const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
  return { tenantId, admin, reader, noRight, ctx, values, linked, orders, activity, projects, operations, order1, runBuildField, activityField };
}

function context(runner: QueryRunner, s: Seed, userId: string, surface: 'chat' | 'mcp' = 'chat') {
  return surface === 'mcp'
    ? { tenantId: s.tenantId, userId, isPlatformHost: false, surface: 'mcp', authMethod: 'api_key', manager: runner.manager } as any
    : { tenantId: s.tenantId, userId, isPlatformHost: false, surface: 'chat', authMethod: 'jwt', conversationId: randomUUID(), manager: runner.manager } as any;
}

async function preview(ctx: any, tool: string, input: Record<string, unknown>): Promise<any> {
  await ctx.manager.query(
    `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'linked values', 'custom', 'linked-test-model', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`,
    [ctx.conversationId, ctx.tenantId, ctx.userId],
  );
  const result = await service('../ai-tool.registry', 'AiToolRegistry').execute(ctx, tool, input) as any;
  assert.equal(result.status, 'pending', JSON.stringify(result));
  return result;
}

async function approve(ctx: any, pending: any): Promise<any> {
  return service('../ai-mutation-preview.service', 'AiMutationPreviewService').executePreview(ctx, pending.preview_id);
}

async function rejection(fn: () => Promise<unknown>): Promise<any> {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  assert.fail('expected a refusal');
}

/** Each value's linked values by name: `{ 'OI-100': 'run / Projets' }`. */
async function linkState(runner: QueryRunner, tenantId: string): Promise<Record<string, string>> {
  const rows: Array<{ name: string; run_build: string | null; target: string | null }> = await runner.query(
    `SELECT c.name, max(v.run_build::text) AS run_build, max(t.name) AS target
       FROM analytics_linked_values v
       JOIN analytics_categories c ON c.tenant_id = v.tenant_id AND c.id = v.category_id
       LEFT JOIN analytics_categories t ON t.tenant_id = v.tenant_id AND t.id = v.target_category_id
      WHERE v.tenant_id = $1 GROUP BY c.name ORDER BY c.name`,
    [tenantId],
  );
  return Object.fromEntries(rows.map((row) => [row.name, `${row.run_build ?? '·'} / ${row.target ?? '·'}`]));
}

async function testKadWritesUnderApproval(): Promise<void> {
  await inTransaction(async (runner) => {
    const s = await seed(runner);
    const ctx = context(runner, s, s.admin);

    // Set: the card names the field and the value, never an id.
    const set = await preview(ctx, 'update_master_data_record', {
      entity_type: 'analytics_categories', ref: 'OI-100', fields: { run_build: 'BUILD', 'analytics:Activité': 'projets' },
    });
    assert.deepEqual(set.changes.run_build, { label: 'Run or build', from: null, to: 'build', format: 'text' });
    assert.deepEqual(set.changes['analytics:activity'], { label: 'Activité', from: null, to: 'Projets', format: 'text' });
    assert.doesNotMatch(JSON.stringify(set.changes), UUID);
    assert.deepEqual(await linkState(runner, s.tenantId), {}, 'nothing written before the approval');
    const done = await approve(ctx, set);
    assert.equal(done.status, 'executed', done.error_message);
    assert.deepEqual(await linkState(runner, s.tenantId), { 'OI-100': 'build / Projets' });
    const history = await runner.query(
      `SELECT source FROM audit_log WHERE tenant_id = $1 AND table_name = 'analytics_categories' AND record_id = $2 AND action = 'update'`,
      [s.tenantId, s.order1.id],
    );
    assert.equal(history.length, 2, 'one history entry per linked value');

    // Replace one, remove the other.
    const change = await preview(ctx, 'update_master_data_record', {
      entity_type: 'analytics_categories', ref: 'OI-100', fields: { 'analytics:activity': 'Exploitation', run_build: '' },
    });
    assert.deepEqual([change.changes['analytics:activity'].from, change.changes['analytics:activity'].to], ['Projets', 'Exploitation']);
    assert.deepEqual([change.changes.run_build.from, change.changes.run_build.to], ['build', null]);
    assert.equal((await approve(ctx, change)).status, 'executed');
    assert.deepEqual(await linkState(runner, s.tenantId), { 'OI-100': '· / Exploitation' });

    // The undo restores both.
    const undo = await service('../ai-tool.registry', 'AiToolRegistry').execute(ctx, 'undo_preview', { preview_id: change.preview_id }) as any;
    assert.equal(undo.status, 'pending');
    assert.deepEqual([undo.changes['analytics:activity'].to, undo.changes.run_build.to], ['Projets', 'build']);
    assert.equal((await approve(ctx, undo)).status, 'executed');
    assert.deepEqual(await linkState(runner, s.tenantId), { 'OI-100': 'build / Projets' });

    // At the creation of a value.
    const created = await preview(ctx, 'create_master_data_record', {
      entity_type: 'analytics_categories', fields: { name: 'OI-300', dimension: 'orders', run_build: 'run', 'analytics:activity': 'Exploitation' },
    });
    assert.deepEqual([created.changes.run_build.to, created.changes['analytics:activity'].to], ['run', 'Exploitation']);
    assert.equal((await approve(ctx, created)).status, 'executed');
    assert.equal((await linkState(runner, s.tenantId))['OI-300'], 'run / Exploitation');

    // Refused at the preview, by the rules of the linked values service.
    const refusals: Array<[Record<string, unknown>, string, RegExp]> = [
      [{ 'analytics:activity': 'Ancienne' }, 'OI-100', /^Ancienne is disabled\. Choose an active value\.$/],
      [{ 'analytics:activity': 'OI-300' }, 'OI-100', /^No value of the Activité dimension is named "OI-300"\.$/],
      [{ run_build: 'maybe' }, 'OI-100', /^Run or build must be 'run' or 'build'\.$/],
      [{ run_build: 'run' }, 'Projets', /^The Activité dimension does not fill Run or build/],
      [{ 'analytics:orders': 'OI-100' }, 'Projets', /^The Activité dimension does not fill the Ordre dimension/],
    ];
    for (const [fields, ref, message] of refusals) {
      const refused = await rejection(() => service('../ai-tool.registry', 'AiToolRegistry')
        .execute(ctx, 'update_master_data_record', { entity_type: 'analytics_categories', ref, fields }));
      assert.match(String(refused?.message), message);
    }

    // The approval goes through the linked values service: a value disabled since the card is refused there.
    const late = await preview(ctx, 'update_master_data_record', {
      entity_type: 'analytics_categories', ref: 'OI-300', fields: { 'analytics:activity': 'Projets' },
    });
    await s.values.update(s.projects.id, { status: 'disabled' }, s.admin, s.ctx);
    const failed = await approve(ctx, late);
    assert.equal(failed.status, 'failed');
    assert.match(String(failed.error_message), /This value is disabled\. Choose an active value\./);
    assert.equal((await linkState(runner, s.tenantId))['OI-300'], 'run / Exploitation');

    // Without the right to modify analytics values.
    const reader = context(runner, s, s.reader);
    const denied = await rejection(() => service('../ai-tool.registry', 'AiToolRegistry').execute(reader, 'update_master_data_record', {
      entity_type: 'analytics_categories', ref: 'OI-100', fields: { run_build: 'run' },
    }));
    assert.match(String(denied?.message), /analytics/i, String(denied?.message));

    // Kad's import of values maps a spreadsheet onto the columns of the values file, by the same names.
    const { AI_IMPORT_TARGETS } = require('../import/ai-import-targets');
    const columns = await AI_IMPORT_TARGETS.analytics_categories.columns({ manager: runner.manager, tenantId: s.tenantId });
    const linkedColumns = columns.filter((column: any) => column.column === 'run_build' || column.column.startsWith('analytics:'));
    assert.deepEqual(linkedColumns.map((column: any) => [column.column, column.kind, column.codes ?? column.titles?.fr]), [
      ['run_build', 'codes', ['run', 'build']],
      ['analytics:activity', 'reference', 'Activité'],
    ]);
  });
  console.log('ok - Kad sets, replaces, removes and undoes a linked value under approval, with the service\'s refusals');
}

async function run(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-analytics-linked-values.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  dataSource = app.get(DataSource);
  const failures: string[] = [];
  try {
    for (const [name, test] of [
      ['Kad writes under approval', testKadWritesUnderApproval],
    ] as Array<[string, () => Promise<void>]>) {
      try {
        await test();
      } catch (error: any) {
        failures.push(`${name}: ${error?.stack ?? error}`);
      }
    }
  } finally {
    await app.close();
  }
  if (failures.length) {
    console.error(failures.join('\n\n'));
    process.exit(1);
  }
  console.log('ai-analytics-linked-values.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack ?? error);
  process.exit(1);
});
