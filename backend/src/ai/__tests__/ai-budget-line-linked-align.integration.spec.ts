import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { withFullDataAccess } from '../../data-access/full-data-access';

// Kad's "Align linked values" (`align_budget_lines_linked_values`, lot B5 of 26.12.2): the card
// counts per linked field the lines that change, the lines without change and those left with their
// reason, by the screen's dry run under the person's access; its approval writes what it counted, by
// Kad; lines that would take another value since the card refuse it; a field the workspace does not
// link is refused by name.

process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.AI_MCP_ENABLED = 'true';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9000';
process.env.S3_BUCKET ||= 'test-bucket';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

const TOOL = 'align_budget_lines_linked_values';

type Harness = { app: any; dataSource: DataSource; tools: any; previews: any };

async function one(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return String((await runner.query(sql, params))[0].id);
}

async function seed(runner: QueryRunner) {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{"reporting_currency":"EUR"}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `ai-align-${tenantId.slice(0, 8)}`, `AI align ${tenantId.slice(0, 8)}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const model = await one(runner,
    `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
     VALUES ($1, 'align-model', 'custom', 'align-model', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`, [tenantId]);
  await runner.query(
    `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
     VALUES ($1, true, true, false, false, $2, now(), now())`, [tenantId, model]);
  const role = await one(runner,
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
     VALUES ($1, 'Align member', 'Align member', false, false, now(), now()) RETURNING id`, [tenantId]);
  for (const [resource, level] of [['ai_chat', 'member'], ['budget', 'member']]) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, now(), now())`, [tenantId, role, resource, level]);
  }
  const userId = await one(runner,
    `INSERT INTO users (tenant_id, first_name, last_name, email, role_id, mfa_enabled, status, locale, data_access_mode, created_at, updated_at)
     VALUES ($1, 'Member', 'Tester', $2, $3, false, 'enabled', 'en', 'all', now(), now()) RETURNING id`,
    [tenantId, `align-${randomUUID().slice(0, 8)}@example.test`, role]);
  const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Company A', 'FR', 'Lyon') RETURNING id`, [tenantId]);
  const axis = (code: string, name: string) => one(runner, `INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id`, [tenantId, code, name]);
  const orders = await axis('orders', 'Orders');
  const activity = await axis('activity', 'Activity');
  const value = (axisId: string, name: string) => one(runner, `INSERT INTO analytics_categories (tenant_id, axis_id, name) VALUES ($1, $2, $3) RETURNING id`, [tenantId, axisId, name]);
  const order1 = await value(orders, 'OI-100');
  const projects = await value(activity, 'Projects');
  const operations = await value(activity, 'Operations');
  const field = (target: string | null) => one(runner,
    `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [tenantId, orders, target ? 'dimension' : 'run_build', target]);
  const runBuildField = await field(null);
  const activityField = await field(activity);
  await runner.query(`INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, run_build) VALUES ($1, $2, $3, 'run_build', $4, 'run')`,
    [tenantId, runBuildField, orders, order1]);
  await runner.query(
    `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, target_axis_id, target_category_id) VALUES ($1, $2, $3, 'dimension', $4, $5, $6)`,
    [tenantId, activityField, orders, order1, activity, operations]);
  // BL-1 and BL-2 on OI-100 with Projects (the linked value changed since to Operations); BL-1 holds run, BL-2 build.
  const lines: Record<number, string> = {};
  for (const [n, runBuild] of [[1, 'run'], [2, 'build']] as const) {
    lines[n] = await one(runner,
      `INSERT INTO spend_items (tenant_id, nature, product_name, currency, effective_start, item_number, paying_company_id, run_build)
       VALUES ($1, 'opex', $2, 'EUR', '2020-01-01', $3, $4, $5) RETURNING id`, [tenantId, `Line ${n}`, n, company, runBuild]);
    for (const [axisId, categoryId] of [[orders, order1], [activity, projects]]) {
      await runner.query(`INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [tenantId, lines[n], axisId, categoryId]);
    }
  }
  const context = {
    tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager: runner.manager,
  };
  await runner.query(
    `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'AI align integration', 'custom', 'align-model', 'custom', now(), now())`,
    [context.conversationId, tenantId, userId]);
  return { tenantId, context, lines, activity, projects, operations, orders, order1, activityField, role, company };
}

type Seeded = Awaited<ReturnType<typeof seed>>;

async function held(runner: QueryRunner, s: Seeded, n: number) {
  const [row] = await runner.query(
    `SELECT i.run_build, v.category_id::text AS activity FROM spend_items i
       LEFT JOIN spend_item_analytics_values v ON v.tenant_id = i.tenant_id AND v.item_id = i.id AND v.axis_id = $3
      WHERE i.tenant_id = $1 AND i.id = $2`, [s.tenantId, s.lines[n], s.activity]);
  return { run_build: row.run_build, activity: row.activity };
}

async function inSeed(harness: Harness, test: (runner: QueryRunner, s: Seeded) => Promise<void>) {
  const runner = harness.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await test(runner, await seed(runner));
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function testCardAndApproval(harness: Harness) {
  await inSeed(harness, async (runner, s) => {
    // The card has no box per line: the answer never offers to leave a line out of it.
    const { AlignBudgetLinesLinkedValuesAiMutationOperation } = require('../mutation/operations/align-budget-lines-linked-values.ai-mutation-operation');
    const hint: string = harness.app.get(AlignBudgetLinesLinkedValuesAiMutationOperation).writePreview.prompt_hint;
    assert.equal(/untick|leave out the ones/i.test(hint), false, 'no line to untick');
    assert.match(hint, /approved or refused as a whole/);
    assert.match(hint, /names a line only when it is in these lists/);
    assert.match(hint, /never works out from another read which lines change/);
    // "Without change", never "aligned already": some of those lines hold no value with a linked value.
    assert.match(hint, /`without_change` \(the lines that stay as they are/);
    assert.match(hint, /without change, in the person's language, never that they are aligned already/);
    // The card counts: it shows no value, and the answer does not say otherwise.
    assert.match(hint, /it shows no value before or after, and the answer never says it does/);
    const card = await harness.tools.execute(s.context, TOOL, { rows: ['BL-1', 'BL-2'] }) as any;
    assert.equal(card.status, 'pending');
    assert.equal(card.requires_confirmation, true);
    assert.equal(card.summary, 'Align 2 budget lines on their linked values.');
    assert.equal(card.target.title, 'Align linked values: BL-1, BL-2');
    // Per field the lines that change: Activity on both, run or build on BL-2 only.
    assert.equal(card.changes.budget_line_linked_align.to,
      'Chosen lines: BL-1, BL-2\n\n- Run or build: 1 line\n- Activity: 2 lines\n\n2 lines to change');
    assert.deepEqual(await held(runner, s, 2), { run_build: 'build', activity: s.projects }, 'the card writes nothing');

    // Only Activity, as the person named it: run or build stays.
    const only = await harness.tools.execute(s.context, TOOL, { rows: ['BL-1', 'BL-2'], fields: ['activity'] }) as any;
    assert.equal(only.changes.budget_line_linked_align.to, 'Chosen lines: BL-1, BL-2\n\n- Activity: 2 lines\n\n2 lines to change');
    const versions = async () => (await runner.query(`SELECT item_number, row_version FROM spend_items WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY item_number`,
      [s.tenantId, [s.lines[1], s.lines[2]]])).map((row: any) => Number(row.row_version));
    const before = await versions();
    const executed = await harness.previews.executePreview(s.context, only.preview_id) as any;
    assert.equal(executed.status, 'executed', executed.error_message);
    assert.equal(executed.summary, '2 budget lines aligned on their linked values.');
    assert.deepEqual(await held(runner, s, 2), { run_build: 'build', activity: s.operations });
    assert.deepEqual(await versions(), before.map((version: number) => version + 1), 'one write per line: row_version + 1');
    const audit = await runner.query(
      `SELECT source, source_ref FROM audit_log WHERE tenant_id = $1 AND action = 'update' AND record_id = ANY($2::uuid[])`,
      [s.tenantId, [s.lines[1], s.lines[2]]]);
    assert.equal(audit.length, 2, 'one audit row per line');
    assert.ok(audit.every((row: any) => row.source === 'ai_chat' && row.source_ref === only.preview_id), 'by Kad, with the card');
    // The lines that do not change, aligned already or with no linked value for the fields: one count, worded for both.
    const { linkedAlignCardText } = require('../ai-bulk-edit-texts');
    const counted = (language: string) => linkedAlignCardText({
      selection: { kind: 'rows', refs: ['BL-1'] }, fields: [{ label: 'Activity', changes: 3 }], changes: 3, unchanged: 92, refused: {},
    }, language);
    assert.match(counted('en'), /3 lines to change, 92 lines without change$/);
    assert.match(counted('fr'), /92 lignes sans changement$/);

  });
}

async function testStaleAndUnknownField(harness: Harness) {
  await inSeed(harness, async (runner, s) => {
    await runner.query(`UPDATE analytics_axes SET name = 'Zone' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.activity]);
    const other = await one(runner, `INSERT INTO analytics_axes (tenant_id, code, name) VALUES ($1, 'zone', 'Sector') RETURNING id`, [s.tenantId]);
    await runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, 'dimension', $3)`,
      [s.tenantId, s.orders, other],
    );
    await assert.rejects(harness.tools.execute(s.context, TOOL, { rows: ['BL-1'], fields: ['Zone'] }), /Ask the person which dimension/);
    const card = await harness.tools.execute(s.context, TOOL, { rows: ['BL-1'], fields: ['analytics:activity'] }) as any;
    // The linked value changes again after the card: the line would take another value.
    await runner.query(`UPDATE analytics_linked_values SET target_category_id = $3 WHERE tenant_id = $1 AND field_id = $2`, [s.tenantId, s.activityField, s.projects]);
    const failed = await harness.previews.executePreview(s.context, card.preview_id) as any;
    assert.equal(failed.status, 'failed', 'a stale count refuses the approval');
    assert.equal(failed.error_message, 'The list changed since the count: count again.');
    assert.equal((await held(runner, s, 1)).activity, s.projects, 'nothing written');
    await assert.rejects(harness.tools.execute(s.context, TOOL, { rows: ['BL-1'], fields: ['Region'] }), /"Region" is not a linked field of this workspace/);
  });
}

/**
 * A limited person: company A in edit, B in read, C outside the access. The card counts the lines of
 * the access only, the read-only line left with its reason; the hidden line is neither counted nor
 * named, and the approval writes neither of the two.
 */
async function testLimitedPerson(harness: Harness) {
  await inSeed(harness, async (runner, s) => {
    if (!(await runner.query(`SELECT to_regrole('kanap_data_limited') IS NOT NULL AS present`))[0].present) {
      if (process.env.CI) assert.fail('CI installs kanap_data_limited before the migrations');
      console.log('  skip - kanap_data_limited not installed');
      return;
    }
    const companyB = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Company B', 'FR', 'Lyon') RETURNING id`, [s.tenantId]);
    const companyC = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Company C', 'FR', 'Lyon') RETURNING id`, [s.tenantId]);
    for (const [n, company] of [[3, companyB], [4, companyC]] as const) {
      s.lines[n] = await one(runner,
        `INSERT INTO spend_items (tenant_id, nature, product_name, currency, effective_start, item_number, paying_company_id, run_build)
         VALUES ($1, 'opex', $2, 'EUR', '2020-01-01', $3, $4, 'run') RETURNING id`, [s.tenantId, `Line ${n}`, n, company]);
      for (const [axisId, categoryId] of [[s.orders, s.order1], [s.activity, s.projects]]) {
        await runner.query(`INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [s.tenantId, s.lines[n], axisId, categoryId]);
      }
    }
    const limited = await one(runner,
      `INSERT INTO users (tenant_id, first_name, last_name, email, role_id, mfa_enabled, status, locale, data_access_mode, created_at, updated_at)
       VALUES ($1, 'Limited', 'Tester', $2, $3, false, 'enabled', 'en', 'limited', now(), now()) RETURNING id`,
      [s.tenantId, `align-limited-${randomUUID().slice(0, 8)}@example.test`, s.role]);
    await runner.query(`INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, access) VALUES ($1, $2, 'company', $3, 'edit'), ($1, $2, 'company', $4, 'read')`,
      [s.tenantId, limited, s.company, companyB]);
    const ctx = { ...s.context, userId: limited, conversationId: randomUUID() };
    await runner.query(
      `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
       VALUES ($1, $2, $3, 'AI align limited', 'custom', 'align-model', 'custom', now(), now())`,
      [ctx.conversationId, s.tenantId, limited]);
    assert.equal((await runner.query(`SELECT data_access_apply($1) AS mode`, [limited]))[0].mode, 'limited');

    // Every line of OI-100 the person reads: BL-1 and BL-2 change, BL-3 is read only, BL-4 is not seen.
    const card = await harness.tools.execute(ctx, TOOL, { filters: { 'analytics:orders': 'OI-100' }, fields: ['activity'] }) as any;
    const text: string = card.changes.budget_line_linked_align.to;
    // What the model reads: the lines the person reads only.
    assert.deepEqual((await harness.tools.resultForModel(ctx, card) as any).lines_by_outcome, {
      changing: ['BL-1', 'BL-2'], changing_not_listed: 0, without_change: [], without_change_not_listed: 0,
      left: [{ ref: 'BL-3', reason: 'read_only' }], left_not_listed: 0,
    });
    assert.match(text, /- Activity: 2 lines/);
    assert.match(text, /2 lines to change/);
    assert.match(text, /Read only for you \(1\)/);
    for (const outside of ['BL-4', 'Line 4', s.lines[4]]) assert.equal(JSON.stringify(card).includes(outside), false, `${outside} never on the card`);
    assert.equal(JSON.stringify(card).includes('Not found'), false, 'the hidden line is not even counted');
    const executed = await harness.previews.executePreview(ctx, card.preview_id) as any;
    assert.equal(executed.status, 'executed', executed.error_message);
    assert.equal((await held(runner, s, 1)).activity, s.operations);
    assert.equal((await held(runner, s, 3)).activity, s.projects, 'the read-only line is left as it is');
    const hidden = await withFullDataAccess(runner.manager, () => held(runner, s, 4));
    assert.equal(hidden.activity, s.projects, 'the hidden line is not written');
  });
}

/**
 * The lines the model may name (browser pass of lot B5: given counts only, it named a supplier's lines
 * and swapped the one without change with one that changes): the result names, by outcome, the first
 * twenty lines of the count and counts the others.
 */
async function testLinesByOutcome(harness: Harness) {
  await inSeed(harness, async (runner, s) => {
    const [{ company }] = await runner.query(`SELECT paying_company_id::text AS company FROM spend_items WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.lines[1]]);
    // BL-3 to BL-24 hold Projects on OI-100 (they change); BL-25 and BL-26 hold no order (no linked value: no change).
    for (let n = 3; n <= 26; n += 1) {
      s.lines[n] = await one(runner,
        `INSERT INTO spend_items (tenant_id, nature, product_name, currency, effective_start, item_number, paying_company_id, run_build)
         VALUES ($1, 'opex', $2, 'EUR', '2020-01-01', $3, $4, 'run') RETURNING id`, [s.tenantId, `Line ${n}`, n, company]);
      const values = n <= 24 ? [[s.orders, s.order1], [s.activity, s.projects]] : [[s.activity, s.projects]];
      for (const [axisId, categoryId] of values) {
        await runner.query(`INSERT INTO spend_item_analytics_values (tenant_id, item_id, axis_id, category_id) VALUES ($1, $2, $3, $4)`, [s.tenantId, s.lines[n], axisId, categoryId]);
      }
    }
    const refs = Array.from({ length: 26 }, (_, i) => `BL-${i + 1}`);
    const card = await harness.tools.execute(s.context, TOOL, { rows: refs, fields: ['activity'] }) as any;
    assert.match(card.changes.budget_line_linked_align.to, /24 lines to change, 2 lines without change$/);
    assert.deepEqual((await harness.tools.resultForModel(s.context, card) as any).lines_by_outcome, {
      changing: refs.slice(0, 20), changing_not_listed: 4,
      without_change: ['BL-25', 'BL-26'], without_change_not_listed: 0,
      left: [], left_not_listed: 0,
    }, 'the first twenty of each outcome, in the order of the list, and the count of the others');
    const executed = await harness.previews.executePreview(s.context, card.preview_id) as any;
    assert.equal(executed.status, 'executed', executed.error_message);
    assert.equal(executed.lines_by_outcome, undefined, 'after the write, the card\'s counts only');
  });
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-budget-line-linked-align.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const harness: Harness = { app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), previews: app.get(AiMutationPreviewService) };
  try {
    for (const test of [testCardAndApproval, testStaleAndUnknownField, testLimitedPerson, testLinesByOutcome]) {
      await test(harness);
      console.log(`  ${test.name}: OK`);
    }
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
