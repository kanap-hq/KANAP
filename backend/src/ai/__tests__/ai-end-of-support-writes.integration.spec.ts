import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// `update_end_of_support_projects`: a project attached to a deadline of the End of support report, or
// detached from it, under a preview the person approves.
//
// - Attach writes the one deadline named (the version, the application, one date of the asset), links
//   the project to the record, and audits both `ai_chat` with the preview's reference; the assistant's
//   read of the report then counts it. Detach takes it off and keeps the link.
// - Refused with what to say: already attached, not attached, a closed project, no such deadline,
//   several versions or dates, a version or a milestone on the wrong type, an unknown key.
// - The rights are the page's, read again at approval: the write of the subject (infrastructure or
//   applications), the report, every project; MCP never writes; another tenant's project is not found.
// - Drift: attached meanwhile, detached meanwhile, or another date: nothing is written.
// - Undo: the opposite change, refused when someone already made it or when the project closed.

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

const TOOL = 'update_end_of_support_projects';
const CHANGED = /changed after the preview was created/;

type User = 'full' | 'infra' | 'apps' | 'appsOnly' | 'noProjects' | 'reader' | 'contributor';
type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; executor: any };
type Seed = {
  tenantId: string;
  users: Record<User, string>;
  roles: Record<User, string>;
  pg: string; pg16: string; app: string; asset: string;
  projects: Record<'portal' | 'slow' | 'closed', string>;
  dates: { pg16: string; slowEnd: string; contract: string };
};

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

async function seedTenant(runner: QueryRunner): Promise<string> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, 'AI end of support', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, `ai-eos-${tenantId.slice(0, 8)}`],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return tenantId;
}

const project = (runner: QueryRunner, tenantId: string, n: number, name: string, status: string, end: string) => insertId(runner,
  `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, planned_end) VALUES ($1, $2, $3, $4, $5)`, [tenantId, n, name, status, end]);

/**
 * PostgreSQL (TEC-1) 15 and 16 on a server, Portal (APP-1), a server (AST-1) with both dates; PRJ-1 ends
 * before every date, PRJ-12 after, PRJ-13 is done. Another tenant has PRJ-77.
 */
async function seedGraph(runner: QueryRunner): Promise<Seed> {
  await project(runner, await seedTenant(runner), 77, 'Elsewhere', 'in_progress', '2090-01-01');
  const tenantId = await seedTenant(runner);
  const [{ d30, d60, d90, d200, d10 }] = await runner.query(
    `SELECT to_char(CURRENT_DATE + 10, 'YYYY-MM-DD') AS d10, to_char(CURRENT_DATE + 30, 'YYYY-MM-DD') AS d30, to_char(CURRENT_DATE + 60, 'YYYY-MM-DD') AS d60,
            to_char(CURRENT_DATE + 90, 'YYYY-MM-DD') AS d90, to_char(CURRENT_DATE + 200, 'YYYY-MM-DD') AS d200`);
  const model = await insertId(runner,
    `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default)
     VALUES ($1, 'eos-model', 'custom', 'eos-model', 'https://llm.example.test/v1', 'test-secret', true, true)`, [tenantId]);
  await runner.query(
    `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id) VALUES ($1, true, true, false, false, $2)`,
    [tenantId, model]);
  const rights: Record<User, [string, Record<string, string>]> = {
    full: ['Full', { infrastructure: 'member', applications: 'member', portfolio_projects: 'reader' }],
    infra: ['Infrastructure', { infrastructure: 'member', applications: 'reader', portfolio_projects: 'reader' }],
    apps: ['Applications', { infrastructure: 'reader', applications: 'member', portfolio_projects: 'reader' }],
    appsOnly: ['Applications only', { applications: 'member', portfolio_projects: 'reader' }],
    noProjects: ['No projects', { infrastructure: 'member', applications: 'member' }],
    reader: ['Reader', { infrastructure: 'reader', applications: 'reader', portfolio_projects: 'reader' }],
    contributor: ['Business Contributor', { infrastructure: 'member', applications: 'member', portfolio_projects: 'reader' }],
  };
  const users = {} as Seed['users'];
  const roles = {} as Seed['roles'];
  for (const [name, [roleName, levels]] of Object.entries(rights) as Array<[User, [string, Record<string, string>]]>) {
    roles[name] = await insertId(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2)`, [tenantId, roleName]);
    for (const [resource, level] of Object.entries({ ai_chat: 'member', ai_mcp: 'reader', ...levels })) {
      await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roles[name], resource, level]);
    }
    users[name] = await insertId(runner,
      `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status, locale) VALUES ($1, $2, $3, 'Tester', $4, 'enabled', 'en')`,
      [tenantId, `${name}-${tenantId.slice(0, 8)}@example.test`, name, roles[name]]);
  }
  const pg = await insertId(runner,
    `INSERT INTO technologies (tenant_id, item_number, name, family, hosting_type, lifecycle) VALUES ($1, 1, 'PostgreSQL', 'database', 'on_prem', 'active')`, [tenantId]);
  const version = (label: string, end: string) => insertId(runner,
    `INSERT INTO technology_versions (tenant_id, technology_id, label, standard_support_end) VALUES ($1, $2, $3, $4)`, [tenantId, pg, label, end]);
  const pg15 = await version('15', d30);
  const pg16 = await version('16', d60);
  const app = await insertId(runner,
    `INSERT INTO applications (tenant_id, name, sequential_id, hosting_model, status, end_of_support_date) VALUES ($1, 'Portal', 'APP-1', 'on_premise', 'enabled', $2)`,
    [tenantId, d60]);
  const asset = await insertId(runner,
    `INSERT INTO assets (tenant_id, name, asset_reference, kind, environment, status, end_of_life_date) VALUES ($1, 'rack-one', 'AST-1', 'physical_server', 'prod', 'active', $2)`,
    [tenantId, d60]);
  for (const versionId of [pg15, pg16]) {
    await runner.query(`INSERT INTO asset_technologies (tenant_id, asset_id, technology_id, technology_version_id) VALUES ($1, $2, $3, $4)`, [tenantId, asset, pg, versionId]);
  }
  await runner.query(`INSERT INTO asset_support_info (tenant_id, asset_id, support_expiry) VALUES ($1, $2, $3)`, [tenantId, asset, d90]);
  return {
    tenantId, users, roles, pg, pg16, app, asset,
    projects: {
      portal: await project(runner, tenantId, 1, 'Portal rewrite', 'in_progress', d10),
      slow: await project(runner, tenantId, 12, 'Slow move', 'in_progress', d200),
      closed: await project(runner, tenantId, 13, 'Closed work', 'done', d10),
    },
    dates: { pg16: d60, slowEnd: d200, contract: d90 },
  };
}

/** One conversation and one context per call, as a request has: nothing is cached from one to the next. */
async function context(runner: QueryRunner, seed: Seed, user: User = 'full', conversationId: string = randomUUID()) {
  await runner.query(
    `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'End of support writes', 'custom', 'eos-model', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`,
    [conversationId, seed.tenantId, seed.users[user]]);
  return {
    tenantId: seed.tenantId, userId: seed.users[user], isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const,
    conversationId, manager: runner.manager,
  };
}

async function rejects(runner: QueryRunner, fn: () => Promise<unknown>, pattern: RegExp, label: string) {
  await runner.query('SAVEPOINT expected_failure');
  let thrown: any = null;
  try {
    await fn();
  } catch (error) {
    thrown = error;
  }
  await runner.query('ROLLBACK TO SAVEPOINT expected_failure');
  assert.ok(thrown, `${label}: should be refused`);
  assert.match(String(thrown?.message ?? thrown), pattern, label);
}

/** An approval that fails: refused by a throw, or a card left `failed`; nothing written either way. */
async function approvalFails(harness: Harness, ctx: any, previewId: string, pattern: RegExp, label: string) {
  let message = '';
  try {
    const result = await harness.previews.executePreview({ ...ctx }, previewId);
    assert.notEqual(result.status, 'executed', label);
    message = String(result.error_message);
  } catch (error: any) {
    if (error?.code === 'ERR_ASSERTION') throw error;
    message = String(error?.message ?? error);
  }
  assert.match(message, pattern, label);
}

const VERSION_16 = { subject_type: 'technology', subject: 'TEC-1', version: '16' };
const APPLICATION = { subject_type: 'application', subject: 'APP-1' };

const attachedRows = (runner: QueryRunner, seed: Seed) => runner.query(
  `SELECT project_id, technology_version_id, application_id, asset_id, asset_milestone FROM end_of_support_projects WHERE tenant_id = $1 ORDER BY created_at`,
  [seed.tenantId]);

async function attachBySql(runner: QueryRunner, seed: Seed, projectId: string) {
  await runner.query(`INSERT INTO end_of_support_projects (tenant_id, project_id, technology_version_id) VALUES ($1, $2, $3)`, [seed.tenantId, projectId, seed.pg16]);
}

async function propose(harness: Harness, ctx: any, input: Record<string, unknown>) {
  const preview = await harness.tools.execute(ctx, TOOL, input);
  assert.equal(preview.status, 'pending');
  assert.equal(preview.requires_confirmation, true);
  return preview;
}

async function approve(harness: Harness, ctx: any, preview: any) {
  const executed = await harness.previews.executePreview({ ...ctx }, preview.preview_id);
  assert.equal(executed.status, 'executed', executed.error_message || 'preview did not execute');
  return executed;
}

async function testAttachReadDetachUndo(harness: Harness, runner: QueryRunner, seed: Seed) {
  const ctx = await context(runner, seed);
  const preview = await propose(harness, ctx, { action: 'attach', project: 'PRJ-12', ...VERSION_16 });
  assert.equal(preview.summary, 'Attach PRJ-12 - Slow move to the end of support deadline of TEC-1 - PostgreSQL 16.');
  assert.deepEqual([preview.target.entity_type, preview.target.ref], ['technologies', 'TEC-1']);
  assert.equal(
    preview.changes.end_of_support_projects.to,
    `- Deadline: ${seed.dates.pg16}\n- Project attached: PRJ-12 - Slow move (planned end ${seed.dates.slowEnd}, ends too late)`
    + '\n\nThe project is also linked to the record in its relations, if it is not yet.',
  );
  assert.deepEqual(await attachedRows(runner, seed), [], 'the preview writes nothing');

  const executed = await approve(harness, ctx, preview);
  assert.deepEqual(await attachedRows(runner, seed), [
    { project_id: seed.projects.slow, technology_version_id: seed.pg16, application_id: null, asset_id: null, asset_milestone: null },
  ], 'version 16 only');
  const links = () => runner.query(`SELECT 1 FROM technology_projects WHERE tenant_id = $1 AND technology_id = $2 AND project_id = $3`, [seed.tenantId, seed.pg, seed.projects.slow]);
  assert.equal((await links()).length, 1, 'linked to the technology too');
  const audit = await runner.query(
    `SELECT DISTINCT source, source_ref, user_id FROM audit_log WHERE tenant_id = $1 AND table_name IN ('end_of_support_projects', 'technology_projects')`, [seed.tenantId]);
  assert.deepEqual(audit, [{ source: 'ai_chat', source_ref: preview.preview_id, user_id: seed.users.full }]);

  const read = await harness.executor.execute(await context(runner, seed), { entity_type: 'support_deadlines', filters: { subject: 'TEC-1' }, limit: 30 });
  const states = new Map(read.items.map((item: any) => [item.metadata.version, [item.metadata.project_state, item.metadata.projects, item.metadata.other_projects]]));
  assert.deepEqual(states.get('16'), ['late', 'PRJ-12 Slow move', null]);
  assert.deepEqual(states.get('15'), ['none', null, 'PRJ-12 Slow move'], 'the other version only sees a linked project');

  await rejects(runner, async () => propose(harness, await context(runner, seed), { action: 'attach', project: 'PRJ-12', ...VERSION_16 }),
    /Nothing to change: PRJ-12 - Slow move is already attached/, 'already attached');

  // Undo: detached, the link stays; the undo is audited with its own preview.
  const undo = await harness.previews.createReversePreview({ ...ctx }, executed.preview_id);
  assert.equal(undo.summary, 'Detach PRJ-12 - Slow move from the end of support deadline of TEC-1 - PostgreSQL 16.');
  await approve(harness, ctx, undo);
  assert.deepEqual(await attachedRows(runner, seed), []);
  assert.equal((await links()).length, 1, 'the link stays');
  const [last] = await runner.query(`SELECT source, source_ref FROM audit_log WHERE tenant_id = $1 AND table_name = 'end_of_support_projects' AND action = 'delete'`, [seed.tenantId]);
  assert.deepEqual(last, { source: 'ai_chat', source_ref: undo.preview_id });
}

async function testApplicationAndHardware(harness: Harness, runner: QueryRunner, seed: Seed) {
  // By exact names, with the applications right only on the write side.
  const apps = await context(runner, seed, 'apps');
  await approve(harness, apps, await propose(harness, apps, { action: 'attach', project: 'portal rewrite', subject_type: 'application', subject: 'portal' }));
  const ctx = await context(runner, seed);
  const contract = await propose(harness, ctx, { action: 'attach', project: seed.projects.portal, subject_type: 'hardware', subject: 'AST-1', milestone: 'support_contract' });
  assert.match(contract.changes.end_of_support_projects.to, new RegExp(`^- Deadline: Support contract, ${seed.dates.contract}\\n- Project attached: PRJ-1 - Portal rewrite \\(planned end [\\d-]+\\)\\n`));
  await approve(harness, ctx, contract);
  assert.deepEqual((await attachedRows(runner, seed)).map((row: any) => [row.application_id, row.asset_id, row.asset_milestone]).sort(), [
    [null, seed.asset, 'support_contract'], [seed.app, null, null],
  ].sort());

  // Detach, then undo the detachment.
  const detach = await propose(harness, ctx, { action: 'detach', project: 'PRJ-1', ...APPLICATION });
  await approve(harness, ctx, detach);
  assert.deepEqual((await attachedRows(runner, seed)).map((row: any) => row.application_id), [null], 'the other deadline keeps it');
  await approve(harness, ctx, await harness.previews.createReversePreview({ ...ctx }, detach.preview_id));
  assert.equal((await attachedRows(runner, seed)).length, 2);
}

async function testRefusals(harness: Harness, runner: QueryRunner, seed: Seed) {
  const refuse = (input: Record<string, unknown>, pattern: RegExp, label: string) =>
    rejects(runner, async () => harness.tools.execute(await context(runner, seed), TOOL, { action: 'attach', project: 'PRJ-12', ...input }), pattern, label);
  await refuse({ ...VERSION_16, action: 'detach' }, /Nothing to change: PRJ-12 - Slow move is not attached/, 'not attached');
  await refuse({ ...VERSION_16, project: 'PRJ-13' }, /done or cancelled/, 'a closed project');
  await refuse({ ...VERSION_16, project: 'PRJ-77' }, /Project "PRJ-77" not found/, "another tenant's project");
  await refuse({ ...VERSION_16, version: undefined }, /several deadlines: name one with version\. 15 .*, 16 /, 'two versions');
  await refuse({ ...VERSION_16, version: '14' }, /no such deadline .*by version: 15 /, 'an unknown version');
  await refuse({ ...VERSION_16, subject: 'TEC-9' }, /no technology deadline for "TEC-9"/, 'an unknown subject');
  await refuse({ ...VERSION_16, subject_type: 'operating_system' }, /no operating_system deadline/, 'the wrong type');
  await refuse({ subject_type: 'hardware', subject: 'AST-1' }, /name one with milestone\./, 'two dates');
  await refuse({ ...APPLICATION, version: '16' }, /version names the deadline of a technology/, 'a version on an application');
  await refuse({ ...APPLICATION, milestone: 'end_of_life' }, /milestone names a deadline of hardware/, 'a milestone on an application');
  // A plan step comes without the Zod schema.
  const step = async (input: Record<string, unknown>) => harness.previews.createPreview(await context(runner, seed), TOOL, input);
  await rejects(runner, () => step({ action: 'attach', project: 'PRJ-12', ...VERSION_16, surprise: 1 }), /Unknown field "surprise"/, 'an unknown field');
  await rejects(runner, () => step({ action: 'move', project: 'PRJ-12', ...VERSION_16 }), /^action: /, 'an unknown action');
  assert.deepEqual(await attachedRows(runner, seed), []);
}

async function testRights(harness: Harness, runner: QueryRunner, seed: Seed) {
  const refuse = (user: User, input: Record<string, unknown>, pattern: RegExp, label: string) => rejects(runner,
    async () => harness.previews.createPreview(await context(runner, seed, user), TOOL, { action: 'attach', project: 'PRJ-12', ...input }), pattern, label);
  await refuse('infra', APPLICATION, /right to modify applications/i, 'infrastructure writes no application deadline');
  await refuse('apps', VERSION_16, /right to modify IT infrastructure/, 'applications writes no technology deadline');
  await refuse('reader', VERSION_16, /right to modify IT infrastructure/, 'a reader');
  await refuse('appsOnly', APPLICATION, /infrastructure/i, 'no report without its read');
  await refuse('noProjects', VERSION_16, /read every project/, 'no project read');
  await refuse('contributor', VERSION_16, /read every project/, 'a Business Contributor reads only their projects');

  const offered = async (user: User, surface: 'chat' | 'mcp' = 'chat') =>
    (await harness.tools.listAvailableTools({ ...(await context(runner, seed, user)), surface })).some((tool: any) => tool.name === TOOL);
  assert.deepEqual([await offered('infra'), await offered('apps'), await offered('reader'), await offered('full', 'mcp')], [true, true, false, false]);

  // The right removed between the preview and the approval.
  const ctx = await context(runner, seed, 'infra');
  const preview = await propose(harness, ctx, { action: 'attach', project: 'PRJ-12', ...VERSION_16 });
  await runner.query('SAVEPOINT rights');
  await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE role_id = $1 AND resource = 'infrastructure'`, [seed.roles.infra]);
  await approvalFails(harness, ctx, preview.preview_id, /right to modify IT infrastructure/, 'the write right is gone');
  await runner.query('ROLLBACK TO SAVEPOINT rights');
  await runner.query(`DELETE FROM role_permissions WHERE role_id = $1 AND resource = 'portfolio_projects'`, [seed.roles.infra]);
  await approvalFails(harness, ctx, preview.preview_id, /read every project/, 'the read of projects is gone');
  assert.deepEqual(await attachedRows(runner, seed), []);
}

async function testDrift(harness: Harness, runner: QueryRunner, seed: Seed) {
  const attach = { action: 'attach', project: 'PRJ-12', ...VERSION_16 };
  let ctx = await context(runner, seed);
  let preview = await propose(harness, ctx, attach);
  await runner.query(`UPDATE technology_versions SET standard_support_end = standard_support_end + 5 WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.pg16]);
  await approvalFails(harness, ctx, preview.preview_id, CHANGED, 'another date');
  assert.deepEqual(await attachedRows(runner, seed), []);

  ctx = await context(runner, seed);
  preview = await propose(harness, ctx, attach);
  await attachBySql(runner, seed, seed.projects.slow);
  await approvalFails(harness, ctx, preview.preview_id, CHANGED, 'attached meanwhile');
  assert.equal((await attachedRows(runner, seed)).length, 1);

  ctx = await context(runner, seed);
  preview = await propose(harness, ctx, { ...attach, action: 'detach' });
  // Another project attached to the same deadline is no drift: each one is attached on its own.
  await attachBySql(runner, seed, seed.projects.portal);
  await approve(harness, ctx, preview);
  assert.deepEqual((await attachedRows(runner, seed)).map((row: any) => row.project_id), [seed.projects.portal]);

  // The undo of that detachment: refused once the project is closed, or attached again by someone.
  const undo = () => harness.previews.createReversePreview({ ...ctx }, preview.preview_id);
  await runner.query('SAVEPOINT closed');
  await runner.query(`UPDATE portfolio_projects SET status = 'done' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.projects.slow]);
  await rejects(runner, undo, /done or cancelled/, 'the undo of a closed project');
  await runner.query('ROLLBACK TO SAVEPOINT closed');
  await attachBySql(runner, seed, seed.projects.slow);
  await rejects(runner, undo, CHANGED, 'already attached again');
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-end-of-support-writes.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { AiQueryExecutor } = require('../query/ai-query.executor');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const harness: Harness = {
    app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), previews: app.get(AiMutationPreviewService), executor: app.get(AiQueryExecutor),
  };
  try {
    for (const test of [testAttachReadDetachUndo, testApplicationAndHardware, testRefusals, testRights, testDrift]) {
      const runner = harness.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await test(harness, runner, await seedGraph(runner));
        console.log(`  ${test.name}: OK`);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    }
  } finally {
    await app.close();
  }
  console.log('ai-end-of-support-writes.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
