import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// IF08f2: Kad changes an existing interface instance (`change_interface_instances`): renames it or
// changes its lifecycle and companies, deletes it, adds, changes or removes one of its bindings, through
// the commands and the preview of the Environments tab, under the person's approval.
//
// - Each action end to end, audited `ai_chat` with the card as operation reference.
// - Two unnamed instances of an environment: said by their titles ("No name 1", "No name 2"), designated by them.
// - The delete of an instance says its bindings, their private network links (named with the right on
//   Infrastructure only) and the shared configurations kept; a binding on a shared configuration or leg is refused.
// - A binding moved to a deployment of another environment: the gap on the card, confirmed by the approval.
// - Every change between the card and its approval (instance renamed, deleted, binding already removed,
//   deployment moved, neighbour created, a second card approved first) refuses without writing or auditing.
// - Without the rights on companies and Infrastructure, no name leaves (card, refusal, stored data).
// - Rights: reader, right lost, restricted Business Contributor, another tenant; a lasting `retry` fails
//   on its second approval; the switch off (tool absent, a card prepared on refused).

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

const TOOL = 'change_interface_instances';
const OFF = 'Interface instances are not turned on in this workspace, so nothing was changed.';
const STALE = 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.';
const REFUSED = 'The interface no longer allows this change, so nothing was changed.';
const BUSY = 'The data this change writes was busy with another operation, so nothing was changed. Approve it again in a moment.';
const READ_RIGHT = 'You no longer have the right to read the companies or the connections this card names, so nothing was changed.';
const SHARED = 'The extract binding of this instance uses a shared configuration or a shared leg: it is changed on the Environments tab of the interface; nothing was prepared.';

type Role = 'member' | 'reader' | 'full' | 'contributor';
type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; operation: any; changes: any; policy: any; features: { INTERFACE_TARGET_MODEL: boolean } };
type Seed = {
  tenantId: string; otherRef: string; ref: string; interfaceId: string; users: Record<Role, string>; roles: Record<Role, string>;
  apps: Record<'erp' | 'hub' | 'warehouse', string>; appIds: string[]; deployments: Record<string, string>;
};

const tag = () => randomUUID().replace(/-/g, '').slice(0, 8);
const one = async (runner: QueryRunner, sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);

async function seedTenant(runner: QueryRunner, slug: string): Promise<string> {
  const tenantId = randomUUID();
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{"reporting_currency":"EUR","default_spend_currency":"EUR","default_capex_currency":"EUR"}'::jsonb,
             '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`, [tenantId, slug, slug]);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const model = await one(runner,
    `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
     VALUES ($1, 'm', 'custom', 'm', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`, [tenantId]);
  await runner.query(
    `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
     VALUES ($1, true, true, false, false, $2, now(), now())`, [tenantId, model]);
  return tenantId;
}

async function seedRole(runner: QueryRunner, tenantId: string, permissions: Record<string, string>, name = `Role ${tag()}`) {
  const roleId = await one(runner,
    `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
     VALUES ($1, $2, $3, 'r', false, false, now(), now()) RETURNING id`, [randomUUID(), tenantId, name]);
  for (const [resource, level] of Object.entries(permissions)) {
    await runner.query(`INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())`,
      [randomUUID(), tenantId, roleId, resource, level]);
  }
  return roleId;
}

const seedUser = (runner: QueryRunner, tenantId: string, roleId: string) => one(runner,
  `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
   VALUES ($1, $2, 'Ada', 'Tester', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`,
  [randomUUID(), tenantId, `user-${tag()}@example.test`, roleId]);

/** ERP to Warehouse through Hub (extract, transform, load); each application deployed in Prod and QA. */
async function seedInterface(runner: QueryRunner, tenantId: string, names: string[]) {
  const apps = [];
  for (const name of names) apps.push(await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]));
  const deployments: Record<string, string> = {};
  for (const [i, app] of apps.entries()) {
    for (const environment of ['prod', 'qa']) {
      deployments[`${['erp', 'hub', 'warehouse'][i]}:${environment}`] = await one(runner,
        'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, app, environment]);
    }
  }
  const [row] = await runner.query(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
     VALUES ($1, $2, 'Stock', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id, interface_reference, name`, [tenantId, `Stock ${tag()}`, apps[0], apps[2]]);
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, row.id, apps[1]]);
  await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
     SELECT $1, $2, s.leg_type, s.from_role, s.to_role, 'schedule', 'batch', 'json', s.n
       FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS s(leg_type, from_role, to_role, n)`,
    [tenantId, row.id, ['extract', 'transform', 'load'], ['source', 'middleware', 'middleware'], ['middleware', 'middleware', 'target']]);
  return { interfaceId: String(row.id), ref: String(row.interface_reference), name: String(row.name), deployments, appIds: apps };
}

async function seedGraph(runner: QueryRunner): Promise<Seed> {
  const t = tag();
  const otherTenant = await seedTenant(runner, `if08g-other-${t}`);
  const other = await seedInterface(runner, otherTenant, [`Other ERP ${t}`, `Other Hub ${t}`, `Other Warehouse ${t}`]);
  const tenantId = await seedTenant(runner, `if08g-${t}`);
  const apps = { erp: `ERP ${t}`, hub: `Hub ${t}`, warehouse: `Warehouse ${t}` };
  const seeded = await seedInterface(runner, tenantId, Object.values(apps));
  const roles = {
    member: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }),
    reader: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'reader' }),
    full: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member', companies: 'reader', infrastructure: 'reader' }),
    contributor: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }, 'Business Contributor'),
  };
  const users = {
    member: await seedUser(runner, tenantId, roles.member), reader: await seedUser(runner, tenantId, roles.reader),
    full: await seedUser(runner, tenantId, roles.full), contributor: await seedUser(runner, tenantId, roles.contributor),
  };
  return { tenantId, otherRef: other.name, ref: seeded.ref, interfaceId: seeded.interfaceId, users, roles, apps, appIds: seeded.appIds, deployments: seeded.deployments };
}

/** An instance written as the screen leaves it, with private bindings (`leg`, source and target deployment keys). */
async function seedInstance(runner: QueryRunner, seed: Seed, environment: string, name: string | null, steps: Array<[string, string, string]>) {
  const instanceId = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
    [seed.tenantId, seed.interfaceId, environment, name]);
  const bindings: Record<string, string> = {};
  for (const [leg, source, target] of steps) {
    bindings[leg] = await one(runner,
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
       SELECT $1, $2, $3, l.id, $4, $5, $6, 'active' FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.leg_type = $7 RETURNING id`,
      [seed.tenantId, seed.interfaceId, instanceId, environment, seed.deployments[source], seed.deployments[target], leg]);
  }
  return { instanceId, bindings };
}
const fullPath: Array<[string, string, string]> = [['extract', 'erp:prod', 'hub:prod'], ['load', 'hub:prod', 'warehouse:prod']];

function context(seed: Seed, runner: QueryRunner, userId = seed.users.member) {
  return { tenantId: seed.tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager: runner.manager };
}

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-instance-changes.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { ChangeInterfaceInstancesAiMutationOperation } = require('../mutation/operations/change-interface-instances.ai-mutation-operation');
  const { Features } = require('../../config/features');
  const { InterfaceChangesService } = require('../../interface-changes/interface-changes.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), previews: app.get(AiMutationPreviewService),
    operation: app.get(ChangeInterfaceInstancesAiMutationOperation, { strict: false }), features: Features,
    changes: app.get(InterfaceChangesService, { strict: false }), policy: app.get(require('../ai-policy.service').AiPolicyService, { strict: false }),
  };
}

async function ensureConversation(ctx: any) {
  await ctx.manager.query(
    `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'IF08g', 'custom', 'm', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
}

async function card(harness: Harness, ctx: any, input: Record<string, unknown>) {
  await ensureConversation(ctx);
  const preview = await harness.tools.execute(ctx, TOOL, input) as any;
  assert.equal(preview.status, 'pending');
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(JSON.stringify(preview.changes) + preview.summary), 'no raw id on the card');
  return preview;
}

async function rejects(fn: () => Promise<unknown>, pattern: RegExp | string) {
  let thrown: any = null;
  try { await fn(); } catch (error) { thrown = error; }
  assert.ok(thrown, 'expected a refusal');
  if (typeof pattern === 'string') assert.equal(thrown.message, pattern);
  else assert.match(thrown.message, pattern);
  return thrown.message as string;
}

async function withSeed(harness: Harness, test: (runner: QueryRunner, seed: Seed) => Promise<void>) {
  const runner = harness.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await test(runner, await seedGraph(runner));
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

const textOf = (preview: any) => preview.changes.interface_instance.to as string;
const storedPreview = async (runner: QueryRunner, id: string) => {
  const { AiMutationPreview } = require('../ai-mutation-preview.entity');
  return runner.manager.getRepository(AiMutationPreview).findOneByOrFail({ id });
};
/** What the interface holds, and the history the assistant wrote. */
const state = async (runner: QueryRunner, seed: Seed) => (await runner.query(
  `SELECT (SELECT json_agg(json_build_array(environment, name, lifecycle) ORDER BY environment, name) FROM interface_instances WHERE tenant_id = $1) AS instances,
          (SELECT json_agg(json_build_array(interface_leg_id, source_instance_id, target_instance_id) ORDER BY id) FROM interface_bindings WHERE tenant_id = $1) AS bindings,
          (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat') AS audited`, [seed.tenantId]))[0];
const audited = (runner: QueryRunner, seed: Seed, previewId: string) => runner.query(
  `SELECT table_name, action FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat' AND source_ref = $2 ORDER BY table_name, action`, [seed.tenantId, previewId]);

/** Every action end to end, each written as the card says and audited with the assistant as source. */
async function testEachAction(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'prod', 'Main', [fullPath[0]]);
    const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Acme', 'FR', 'Paris') RETURNING id`, [seed.tenantId]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.interfaceId, company]);
    for (const app of seed.appIds) await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, app, company]);
    const ctx = context(seed, runner, seed.users.full);
    const base = { interface: seed.ref, environment: 'prod' };
    const approve = async (preview: any, expected: string[][]) => {
      const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(done.status, 'executed', done.error_message);
      assert.deepEqual((await audited(runner, seed, preview.preview_id)).map((row: any) => [row.table_name, row.action]), expected);
      return done;
    };

    const update = await card(harness, ctx, { action: 'update_instance', ...base, name: 'North', lifecycle: 'retired', companies: ['Acme'] });
    assert.equal(update.summary, `Change the instance Prod "Main" of ${seed.ref}.`);
    assert.equal(textOf(update), 'Instance Prod "Main"\nName: Main → North.\nLifecycle: Active → Retired.\nRestricted to: all companies of the interface → Acme.');
    const fr = harness.operation.presentPreview(await storedPreview(runner, update.preview_id), 'fr');
    assert.equal(fr.summary, `Modification de l'instance Prod « Main » de ${seed.ref}.`);
    assert.match(fr.changes.interface_instance.to, /^Instance Prod « Main »\nNom : Main → North\.\nCycle de vie : .+ → .+\.\nLimitée à : toutes les sociétés de l'interface → Acme\.$/);
    assert.equal((await approve(update, [['interface_instances', 'update']])).summary, `Instance Prod "Main" of ${seed.ref} changed.`);
    assert.deepEqual((await state(runner, seed)).instances, [['prod', 'North', 'retired']]);

    const added = await card(harness, ctx, { action: 'create_binding', ...base, instance: 'North', leg: 'load', source: { application: seed.apps.hub }, target: { application: seed.apps.warehouse } });
    assert.match(textOf(added), /^Instance Prod "North"\n\nNew binding:\n- Load: .*Hub.* · Prod → .*Warehouse.* · Prod\n\nStatus: .+\.$/);
    await approve(added, [['interface_bindings', 'create']]);

    const moved = await card(harness, ctx, { action: 'update_binding', ...base, leg: 'load', target: { application: seed.apps.warehouse, environment: 'qa' } });
    assert.match(textOf(moved), /\n\nBinding changed:\n- Load: .*Hub.* · Prod → .*Warehouse.* · Prod\n {2}becomes: .*Hub.* · Prod → .*Warehouse.* · QA \(between environments, outside the environment of the instance\)/);
    assert.match(textOf(moved), /Approving confirms the environment gaps marked above\.$/);
    await approve(moved, [['interface_bindings', 'update']]);
    const [bound] = await runner.query(`SELECT target_instance_id FROM interface_bindings b JOIN interface_legs l ON l.id = b.interface_leg_id WHERE b.tenant_id = $1 AND l.leg_type = 'load'`, [seed.tenantId]);
    assert.equal(bound.target_instance_id, seed.deployments['warehouse:qa']);

    const removed = await card(harness, ctx, { action: 'delete_binding', ...base, leg: 'load' });
    assert.match(textOf(removed), /\n\nBinding removed:\n- Load: .* → .*Warehouse.* · QA(\n|$)/);
    await approve(removed, [['interface_bindings', 'delete']]);

    const last = await card(harness, ctx, { action: 'delete_binding', ...base, leg: 'extract' });
    assert.match(textOf(last), /This is the last binding of the instance: the instance is deleted with it\./);
    await approve(last, [['interface_bindings', 'delete'], ['interface_instances', 'delete']]);
    assert.equal((await state(runner, seed)).instances, null);

    await seedInstance(runner, seed, 'prod', null, fullPath);
    const deleted = await card(harness, ctx, { action: 'delete_instance', ...base });
    assert.match(textOf(deleted), /^Instance Prod\n\nBindings removed:\n- Extract: .*\n- Load: .*\n\nThe instance is deleted with its bindings\.$/);
    await approve(deleted, [['interface_bindings', 'delete'], ['interface_bindings', 'delete'], ['interface_instances', 'delete']]);
  });
}

/** Two unnamed instances of Prod: the ambiguity is said by the tab's titles; a title designates one, in any language. */
async function testAmbiguity(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const first = await seedInstance(runner, seed, 'prod', null, [fullPath[0]]);
    const second = await seedInstance(runner, seed, 'prod', null, [fullPath[1]]);
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'delete_instance', interface: seed.ref, environment: 'prod' }),
      / in prod has 2 instances \("No name 1", "No name 2"\): say which one by its name or title\.$/);
    // Both unnamed and bound: the tab orders them by id.
    const ids = [first.instanceId, second.instanceId].sort();
    for (const title of ['No name 2', 'sans nom 2']) {
      const preview = await card(harness, ctx, { action: 'delete_instance', interface: seed.ref, environment: 'prod', instance: title });
      assert.match(textOf(preview), /^Instance Prod \(No name 2\)\n/);
      assert.equal((await storedPreview(runner, preview.preview_id)).mutation_input.command.interface_instance_id, ids[1]);
    }
    await seedInstance(runner, seed, 'prod', 'No name 1', [fullPath[0]]);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'update_instance', interface: seed.ref, environment: 'prod',
      instance: 'No name 1', new_environment: 'qa' }), /both a name and a title/);
  });
}

/**
 * The delete of an instance whose extract binding uses a shared configuration (left without usage, kept)
 * and whose load binding carries a private network link: counted for everyone, named with the right on
 * Infrastructure only. The shared binding itself is not changed by a binding action.
 */
async function testDeleteWithSharedAndLinks(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const [erp, hub] = seed.appIds;
    const leg = await one(runner, `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
      trigger_type, integration_pattern, data_format) VALUES ($1, 'ERP extract', 'extract', $2, $3, 'schedule', 'batch', 'json') RETURNING id`, [seed.tenantId, erp, hub]);
    const config = await one(runner, 'INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [seed.tenantId, leg, seed.deployments['erp:prod'], seed.deployments['hub:prod']]);
    await runner.query(`UPDATE interface_legs SET shared_leg_id = $3, trigger_type = NULL, integration_pattern = NULL, data_format = NULL, job_name = NULL WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`, [seed.tenantId, seed.interfaceId, leg]);
    const { instanceId, bindings } = await seedInstance(runner, seed, 'prod', 'Main', [fullPath[1]]);
    await runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, shared_leg_id, shared_config_id, status)
       SELECT $1, $2, $3, l.id, 'prod', $4, $5, $6, $7, NULL FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.leg_type = 'extract'`,
      [seed.tenantId, seed.interfaceId, instanceId, seed.deployments['erp:prod'], seed.deployments['hub:prod'], leg, config]);
    const connection = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-9', 'Secret MQ', 'server_to_server') RETURNING id`, [seed.tenantId]);
    await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)', [seed.tenantId, bindings.load, connection]);
    const base = { interface: seed.ref, environment: 'prod' };

    const member = context(seed, runner);
    for (const action of ['update_binding', 'delete_binding']) {
      await rejects(() => harness.tools.execute(member, TOOL, { action, ...base, leg: 'extract', ...(action === 'update_binding' ? { source: { application: seed.apps.erp, environment: 'qa' } } : {}) }), SHARED);
    }
    await rejects(() => harness.tools.execute(member, TOOL, { action: 'create_binding', ...base, leg: 'extract', source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }), SHARED);
    const hidden = await card(harness, member, { action: 'delete_instance', ...base });
    assert.match(textOf(hidden), /\n\nNetwork links removed: 1\n\n- Shared configurations left without usage \(kept\): ERP extract \(Prod\)\n\nThe instance is deleted with its bindings\.$/);
    const stored = JSON.stringify((await storedPreview(runner, hidden.preview_id)).current_values);
    assert.ok(!stored.includes('Secret MQ') && !stored.includes('CON-9'), 'no connection name stored without Infrastructure');

    const full = context(seed, runner, seed.users.full);
    const named = await card(harness, full, { action: 'delete_instance', ...base });
    assert.match(textOf(named), /Network links removed: 1 \(CON-9 - Secret MQ\)/);
    const done = await harness.previews.executePreview(full, named.preview_id) as any;
    assert.equal(done.status, 'executed', done.error_message);
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_shared_configs WHERE tenant_id = $1', [seed.tenantId]))[0].n, 1, 'the configuration is kept');
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_connection_links WHERE tenant_id = $1', [seed.tenantId]))[0].n, 0);
    const late = await harness.previews.executePreview(member, hidden.preview_id) as any;
    assert.deepEqual([late.status, late.error_message], ['failed', STALE], 'the instance is gone since that card');
  });
}

/** Without the rights on companies and Infrastructure: no company leaves, on the card, in a refusal or in the stored card. */
async function testNoNamesWithoutRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const [erp] = seed.appIds;
    const acme = `Acme Secret ${tag()}`;
    const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Paris') RETURNING id`, [seed.tenantId, acme]);
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, erp, company]);
    const europe = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [seed.tenantId, erp]);
    await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [seed.tenantId, erp, europe, company]);
    await seedInstance(runner, seed, 'prod', 'Main', [fullPath[0]]);
    const ctx = context(seed, runner);
    const base = { interface: seed.ref, environment: 'prod' };
    await ensureConversation(ctx);
    const refusal = await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'update_binding', ...base, leg: 'extract', source: { application: seed.apps.erp } }),
      /told apart only by the companies they serve, which this person does not read: nothing was prepared\./);
    assert.ok(!refusal.includes(acme));
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'update_instance', ...base, companies: [] }), /^You need the right to /);
    const preview = await card(harness, ctx, { action: 'delete_instance', ...base });
    for (const text of [textOf(preview), JSON.stringify((await storedPreview(runner, preview.preview_id)).current_values)]) assert.ok(!text.includes(acme), text);
  });
}

/** Every change between the card and its approval refuses without writing or auditing. */
async function testDriftBetweenCardAndApproval(harness: Harness) {
  const cases: Array<[string, Record<string, unknown>, (runner: QueryRunner, seed: Seed, ids: { instanceId: string; bindings: Record<string, string> }) => Promise<void>]> = [
    ['interface renamed before move', { action: 'update_instance', new_environment: 'qa' },
      (runner, seed) => runner.query("UPDATE interfaces SET name = 'Renamed' WHERE tenant_id = $1 AND id = $2", [seed.tenantId, seed.interfaceId])],
    ['deployment renamed before move', { action: 'update_instance', new_environment: 'qa' },
      (runner, seed) => runner.query("UPDATE applications SET name = 'Changed relay' WHERE tenant_id = $1 AND id = $2", [seed.tenantId, seed.appIds[1]])],
    ['instance renamed', { action: 'update_instance', lifecycle: 'retired' },
      (runner, seed, ids) => runner.query(`UPDATE interface_instances SET name = 'Other', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, ids.instanceId])],
    ['instance deleted', { action: 'create_binding', leg: 'transform', source: { application: 'hub' }, target: { application: 'hub' } },
      (runner, seed, ids) => runner.query('DELETE FROM interface_instances WHERE tenant_id = $1 AND id = $2', [seed.tenantId, ids.instanceId])],
    ['binding already removed', { action: 'delete_binding', leg: 'load' },
      (runner, seed, ids) => runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [seed.tenantId, ids.bindings.load])],
    ['deployment moved', { action: 'update_binding', leg: 'extract', target: { application: 'hub', environment: 'qa' } },
      (runner, seed) => runner.query(`UPDATE app_instances SET environment = 'pre_prod' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.deployments['erp:prod']])],
    ['neighbour created', { action: 'delete_instance' },
      (runner, seed) => runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, 'prod', 'Twin', 'active')`, [seed.tenantId, seed.interfaceId])],
  ];
  for (const [what, input, drift] of cases) {
    await withSeed(harness, async (runner, seed) => {
      const ids = await seedInstance(runner, seed, 'prod', 'Main', fullPath);
      const ctx = context(seed, runner);
      const ends = (end: any) => (end ? { ...end, application: seed.apps[end.application as 'hub'] } : undefined);
      const preview = await card(harness, ctx, { interface: seed.ref, environment: 'prod', ...input,
        ...(input.source ? { source: ends(input.source) } : {}), ...(input.target ? { target: ends(input.target) } : {}) });
      await drift(runner, seed, ids);
      const before = await state(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed', what);
      assert.ok(failed.error_message.startsWith(STALE) || failed.error_message.startsWith('The interface no longer allows this change'), `${what}: ${failed.error_message}`);
      assert.ok(!/INTERFACE_|[0-9a-f]{8}-[0-9a-f]{4}/.test(failed.error_message), 'no code, no id');
      assert.deepEqual(await state(runner, seed), before, `${what}: nothing written nor audited`);
    });
  }
  // Two cards on the same binding: the second, approved after the first, refuses.
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'prod', 'Main', fullPath);
    const ctx = context(seed, runner);
    const first = await card(harness, ctx, { action: 'delete_binding', interface: seed.ref, environment: 'prod', leg: 'load' });
    const second = await card(harness, ctx, { action: 'update_binding', interface: seed.ref, environment: 'prod', leg: 'load', target: { application: seed.apps.warehouse, environment: 'qa' } });
    assert.equal((await harness.previews.executePreview(ctx, first.preview_id)).status, 'executed');
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(ctx, second.preview_id) as any;
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error_message, STALE);
    assert.deepEqual(await state(runner, seed), before);
  });
}

/** Rights: a reader, a right lost before the approval, a restricted Business Contributor, another tenant. */
async function testRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'prod', 'Main', fullPath);
    const input = { action: 'update_instance', interface: seed.ref, environment: 'prod', name: 'North' };
    // A reader by the policy; a restricted Business Contributor by the commands' author check (`assertInterfaceWriter`), before any name is read.
    for (const [user, refusal] of [[seed.users.reader, /^You need the right to /], [seed.users.contributor, 'You do not have the rights for this action.']] as const) {
      const ctx = context(seed, runner, user);
      await ensureConversation(ctx);
      await rejects(() => harness.previews.createPreview(ctx, TOOL, input), refusal);
    }
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, interface: seed.otherRef }), /^No interfaces found matching/);
    const preview = await card(harness, ctx, input);
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.member]);
    await rejects(() => harness.previews.executePreview(ctx, preview.preview_id), /^You need the right to /);
    assert.deepEqual((await state(runner, seed)).instances, [['prod', 'Main', 'active']]);
  });
}

/** A `retry` of the commands leaves the card to approve once; met again, the card fails: the data changed. */
async function testBoundedRetry(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'prod', 'Main', fullPath);
    const ctx = context(seed, runner);
    const preview = await card(harness, ctx, { action: 'delete_binding', interface: seed.ref, environment: 'prod', leg: 'load' });
    const apply = harness.changes.apply;
    harness.changes.apply = async () => { throw new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' }); };
    try {
      const pending = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.deepEqual([pending.status, pending.error_message], ['pending', BUSY]);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
      // A coded refusal of these commands is a sentence of its own; an unknown code, the generic one. Never the server's words.
      for (const [code, said] of [['INTERFACE_INSTANCE_ENVIRONMENT_CONTRADICTS', `${REFUSED} The instance is no longer in this environment.`],
        ['INTERFACE_BINDING_SHARED', `${REFUSED} This binding now uses a shared configuration or a shared leg: change it on the Environments tab of the interface.`],
        ['INTERFACE_SOMETHING_NEW', REFUSED]]) {
        const next = await card(harness, ctx, { action: 'delete_binding', interface: seed.ref, environment: 'prod', leg: 'load' });
        harness.changes.apply = async () => { throw new BadRequestException({ code, message: 'Server words Acme Secret' }); };
        const refused = await harness.previews.executePreview(ctx, next.preview_id) as any;
        assert.deepEqual([refused.status, refused.error_message], ['failed', said]);
      }
    } finally {
      harness.changes.apply = apply;
    }
  });
}

/** Switch off: the tool is absent; a card prepared on and approved off writes nothing. */
async function testSwitchOff(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'prod', 'Main', fullPath);
    const ctx = context(seed, runner);
    const input = { action: 'delete_instance', interface: seed.ref, environment: 'prod' };
    const preview = await card(harness, ctx, input);
    const move = await card(harness, ctx, { ...input, action: 'update_instance', new_environment: 'test' });
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'absent while off');
      await rejects(() => harness.tools.execute(ctx, TOOL, input), 'AI tool is not available.');
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.deepEqual([failed.status, failed.error_message], ['failed', OFF]);
      assert.equal((await harness.previews.executePreview(ctx, move.preview_id)).error_message, OFF);
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    assert.deepEqual((await state(runner, seed)).instances, [['prod', 'Main', 'active']]);
  });
}

/** A write of the screen through the commands, as the person: its preview, then its application with the fingerprint. */
async function screenWrite(harness: Harness, ctx: any, command: Record<string, unknown>) {
  const { interfaceChangeReader } = require('../mutation/ai-interface-change');
  const reader = await interfaceChangeReader(harness.policy, ctx);
  const preview = await harness.changes.preview({ command }, reader, { manager: ctx.manager });
  assert.deepEqual(preview.blockers ?? [], [], 'the screen write is allowed');
  await harness.changes.apply({ command, fingerprint: preview.fingerprint }, reader, { manager: ctx.manager });
}

/** Review 1: the leg a card writes is promoted to a shared leg (`promote_leg`) before its approval: refused in a sentence, nothing written nor audited. */
async function testLegSharedAfterCard(harness: Harness) {
  for (const action of ['create_binding', 'update_binding']) {
    await withSeed(harness, async (runner, seed) => {
      await seedInstance(runner, seed, 'prod', 'Main', action === 'create_binding' ? [fullPath[0]] : fullPath);
      const ctx = context(seed, runner);
      const preview = await card(harness, ctx, action === 'create_binding'
        ? { action, interface: seed.ref, environment: 'prod', leg: 'load', source: { application: seed.apps.hub }, target: { application: seed.apps.warehouse } }
        : { action, interface: seed.ref, environment: 'prod', leg: 'load', target: { application: seed.apps.warehouse, environment: 'qa' } });
      const [leg] = await runner.query(`SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'load'`, [seed.tenantId, seed.interfaceId]);
      await screenWrite(harness, ctx, { operation: 'promote_leg', interface_leg_id: leg.id });
      const before = await state(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.deepEqual([failed.status, failed.error_message], ['failed',
        `${REFUSED} This binding now uses a shared configuration or a shared leg: change it on the Environments tab of the interface.`], action);
      assert.deepEqual(await state(runner, seed), before, `${action}: nothing written nor audited`);
    });
  }
}

/** Review 2: an instance left without a binding goes with any write (the commands' cleanup): the card says it, it is read again, and the creation says it too. */
async function testOrphanInstances(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'prod', 'Main', [fullPath[0]]);
    await seedInstance(runner, seed, 'qa', null, []);
    const ctx = context(seed, runner);
    const rename = await card(harness, ctx, { action: 'update_instance', interface: seed.ref, environment: 'prod', name: 'North' });
    assert.match(textOf(rename), /\n\nInstances without a binding, removed with this change: QA$/);
    const done = await harness.previews.executePreview(ctx, rename.preview_id) as any;
    assert.equal(done.status, 'executed', done.error_message);
    assert.deepEqual((await audited(runner, seed, rename.preview_id)).map((row: any) => [row.table_name, row.action]),
      [['interface_instances', 'delete'], ['interface_instances', 'update']]);

    const created = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'qa', bindings: [{ leg: 'extract',
      source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }] });
    assert.ok(!/without a binding/.test(textOf(created)));
    // A neighbour without a binding appears after both cards: each refuses.
    const other = await card(harness, ctx, { action: 'update_instance', interface: seed.ref, environment: 'prod', lifecycle: 'retired' });
    await seedInstance(runner, seed, 'test', 'Empty', []);
    const before = await state(runner, seed);
    for (const preview of [created, other]) {
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    }
    assert.deepEqual(await state(runner, seed), before);
    const said = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'qa', bindings: [{ leg: 'extract',
      source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }] });
    assert.match(textOf(said), /\n\nInstances without a binding, removed with this change: Test "Empty"$/);
  });
}

/** Review 3: an update that changes nothing is refused; only what changes is said. */
async function testUpdateWithoutChange(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'prod', 'Main', [fullPath[0]]);
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'update_instance', interface: seed.ref, environment: 'prod', name: 'Main', lifecycle: 'active' }),
      'The instance already has this name, lifecycle and companies: nothing to change.');
    const partial = await card(harness, ctx, { action: 'update_instance', interface: seed.ref, environment: 'prod', name: 'Main', lifecycle: 'retired' });
    assert.equal(textOf(partial), 'Instance Prod "Main"\nLifecycle: Active → Retired.');
    assert.ok(!('name' in (await storedPreview(runner, partial.preview_id)).mutation_input.command));
  });
}

/** Review 4: the right on companies lost between a restriction card and its approval: refused, nothing written. Minors: risk mode said, ids of the command checked. */
async function testReadRightAndMinors(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const { bindings } = await seedInstance(runner, seed, 'prod', 'Main', fullPath);
    const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Acme', 'FR', 'Paris') RETURNING id`, [seed.tenantId]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.interfaceId, company]);
    for (const app of seed.appIds) await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, app, company]);
    const ctx = context(seed, runner, seed.users.full);
    const restrict = await card(harness, ctx, { action: 'update_instance', interface: seed.ref, environment: 'prod', companies: ['Acme'] });
    await runner.query(`DELETE FROM role_permissions WHERE tenant_id = $1 AND role_id = $2 AND resource = 'companies'`, [seed.tenantId, seed.roles.full]);
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(ctx, restrict.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', READ_RIGHT]);
    assert.deepEqual(await state(runner, seed), before);
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_instance_companies WHERE tenant_id = $1', [seed.tenantId]))[0].n, 0);

    const connection = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode) VALUES ($1, 'CON-7', 'Bus', 'server_to_server', 'derived') RETURNING id`, [seed.tenantId]);
    await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)', [seed.tenantId, bindings.load, connection]);
    const removal = await card(harness, ctx, { action: 'delete_binding', interface: seed.ref, environment: 'prod', leg: 'load' });
    assert.match(textOf(removal), /\n\nConnections left without a link to an interface, back to manual risk: 1$/);
    // A stored command that is no longer the card's (its binding id changed): refused.
    await runner.query(`UPDATE ai_mutation_previews SET mutation_input = jsonb_set(mutation_input, '{command,interface_binding_id}', to_jsonb($2::text)) WHERE id = $1`,
      [removal.preview_id, bindings.extract]);
    const tampered = await harness.previews.executePreview(ctx, removal.preview_id) as any;
    assert.deepEqual([tampered.status, tampered.error_message], ['failed', STALE]);
    const again = await card(harness, ctx, { action: 'delete_binding', interface: seed.ref, environment: 'prod', leg: 'load' });
    assert.equal((await harness.previews.executePreview(ctx, again.preview_id)).status, 'executed');
    assert.equal((await runner.query('SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $2', [seed.tenantId, connection]))[0].risk_mode, 'manual');
  });
}

/** Last pass 1: no update of an instance without a binding (the cleanup removes it); one left without a binding after its card refuses. */
async function testBindinglessInstance(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, 'qa', 'Empty', []);
    const { bindings } = await seedInstance(runner, seed, 'prod', 'Main', [fullPath[0]]);
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'update_instance', interface: seed.ref, environment: 'qa', name: 'Full' }),
      'This instance has no binding: it is removed at the next write of the interface. Give it a binding first, or delete it; nothing was prepared.');
    const rename = await card(harness, ctx, { action: 'update_instance', interface: seed.ref, environment: 'prod', name: 'North' });
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [seed.tenantId, bindings.extract]);
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(ctx, rename.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), before);
  });
}

async function testMove(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const { tenantId, interfaceId } = seed;
    const ctx = context(seed, runner);
    const input = { action: 'update_instance', interface: seed.ref, environment: 'prod', new_environment: 'qa', instance: 'North' };
    const [tool] = harness.tools.toToolJsonSchemas((await harness.tools.listAvailableTools(ctx)).filter((item: any) => item.name === TOOL));
    assert.ok(tool.parameters.properties.new_environment.enum.includes('qa'));
    const north = await seedInstance(runner, seed, 'prod', 'North', [fullPath[0], ['load', 'hub:qa', 'warehouse:qa']]);
    await seedInstance(runner, seed, 'prod', 'South', fullPath);
    await seedInstance(runner, seed, 'qa', 'North', fullPath);
    await ensureConversation(ctx);
    const name = await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, instance: undefined }), /has 2 instances/);
    assert.match(name, /North.*South/);
    for (const other of [{ name: 'Elsewhere' }, { companies: [] }, { lifecycle: 'active' }]) {
      await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, ...other }), /Move the instance separately/);
    }
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, new_environment: 'prod' }), /already belongs/);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, action: 'delete_instance' }), /does not take new_environment/);
    const set = await one(runner, "INSERT INTO interface_mapping_sets (tenant_id,interface_id,name,is_default) VALUES ($1,$2,'A',true) RETURNING id", [tenantId, interfaceId]);
    for (const [step, attachment, title] of [['extract', 'prod', 'Original'], ['load', 'qa', 'Revised'], ['transform', 'qa', 'Absent']]) {
      await runner.query(`INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, environment_scope, applies_to_leg_id)
        SELECT $1,$2,$3,$4,$5,l.id FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.leg_type = $6`,
      [tenantId, interfaceId, set, title, [attachment], step]);
    }
    const before = await state(runner, seed);
    const reviewed = await card(harness, ctx, input);
    assert.deepEqual(await state(runner, seed), before);
    const stored = await storedPreview(runner, reviewed.preview_id);
    assert.deepEqual(stored.mutation_input.command, { operation: 'reclassify_instance', interface_instance_id: north.instanceId, environment: 'qa' });
    assert.match(textOf(reviewed), /Prod → QA/);
    assert.match(textOf(reviewed), /Extract: .*new gap.*outside.*Production used outside production/);
    assert.match(textOf(reviewed), /Load: .*gap resolved/);
    assert.match(textOf(reviewed), /missing a relay/);
    assert.match(textOf(reviewed), /same name/);
    assert.doesNotMatch(textOf(reviewed), /Absent|South/);
    for (const [language, phrase] of [['en', 'Mapping rules that now apply'], ['fr', 'Règles de mappage'], ['de', 'Zuordnungsregeln'], ['es', 'Reglas de mapeo']]) {
      const shown = harness.operation.presentPreview(stored, language);
      assert.ok(textOf(shown).includes(phrase));
      assert.match(textOf(shown), /Revised[\s\S]+Original/);
      assert.ok(shown.summary.includes(seed.ref) && shown.summary.includes('North') && shown.summary.includes('→'));
    }
    // A changed title, even without a timestamp change, must invalidate the old explanation.
    await runner.query("UPDATE interface_mapping_rules SET title = 'New title' WHERE tenant_id = $1 AND title = 'Revised'", [tenantId]);
    const stale = await harness.previews.executePreview(ctx, reviewed.preview_id);
    assert.deepEqual([stale.status, stale.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), before);
    const next = await card(harness, ctx, input);
    assert.match(textOf(next), /New title/);
    const done = await harness.previews.executePreview(ctx, next.preview_id);
    assert.equal(done.status, 'executed', done.error_message);
    assert.deepEqual((await state(runner, seed)).bindings, before.bindings);
    const rows = await runner.query(`SELECT record_id, before_json->>'environment' AS was, after_json->>'environment' AS now
      FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat' AND source_ref = $2 ORDER BY record_id`, [tenantId, next.preview_id]);
    assert.deepEqual(rows, [north.instanceId, ...Object.values(north.bindings)].sort().map((record_id) => ({ record_id, was: 'prod', now: 'qa' })));
    assert.deepEqual((await state(runner, seed)).instances, [['prod', 'South', 'active'], ['qa', 'North', 'active'], ['qa', 'North', 'active']]);
  });
}

async function run() {
  const harness = await createHarness();
  const before = harness.features.INTERFACE_TARGET_MODEL;
  harness.features.INTERFACE_TARGET_MODEL = true;
  try {
    await testMove(harness);
    await testEachAction(harness);
    await testAmbiguity(harness);
    await testDeleteWithSharedAndLinks(harness);
    await testNoNamesWithoutRights(harness);
    await testDriftBetweenCardAndApproval(harness);
    await testRights(harness);
    await testBoundedRetry(harness);
    await testSwitchOff(harness);
    await testLegSharedAfterCard(harness);
    await testOrphanInstances(harness);
    await testUpdateWithoutChange(harness);
    await testReadRightAndMinors(harness);
    await testBindinglessInstance(harness);
  } finally {
    harness.features.INTERFACE_TARGET_MODEL = before;
    await harness.app.close();
  }
  console.log('ai-interface-instance-changes.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
