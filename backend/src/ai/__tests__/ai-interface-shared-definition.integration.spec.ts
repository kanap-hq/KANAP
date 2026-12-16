import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// Kad creates, changes for all or deletes a half-interface (`change_interface_shared_definition`), through the
// sharing commands of the Legs tab, under the person's approval.
//
// - Each action end to end, audited `ai_chat` with the card as operation reference; the card starts with its scope.
// - Designation by middleware and name (and type when two share the name); refusals at the card: a value the
//   settings do not offer, a type or application change, nothing to change, a half-interface in use (said with its users).
// - Every change between the card and its approval refuses without writing or auditing, two of them caught by the
//   tool's own reading only (an interface or an application renamed); a second approval of the same gesture.
// - Profiles: reader, restricted Business Contributor, member asking a delete, administrator without Infrastructure
//   (no connection named: card and stored data), rights lost before the approval, another tenant; coded refusals in
//   their sentence; the switch off (tool absent, a card prepared on refused).
// - The same for a shared configuration (created, changed for all, replaced, deleted) and its network links (added,
//   removed): designation by half-interface and deployments, the bindings counted by interface, the risk mode of a
//   connection, the right on Infrastructure for a link.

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

const TOOL = 'change_interface_shared_definition';
const OFF = 'Interface instances are not turned on in this workspace, so nothing was changed.';
const STALE = 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.';
const REFUSED = 'The interface no longer allows this change, so nothing was changed.';
const READ_RIGHT = 'You no longer have the right to read the companies or the connections this card names, so nothing was changed.';
const UNDO = 'Kad cannot undo this change.';

type Role = 'member' | 'reader' | 'contributor' | 'admin' | 'bare';
type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; operation: any; changes: any; policy: any; features: { INTERFACE_TARGET_MODEL: boolean } };
type Intf = { id: string; ref: string; name: string; label: string };
type Seed = {
  tenantId: string; t: string; a: Intf; b: Intf; c: Intf; users: Record<Role, string>; roles: Record<Role, string>;
  apps: Record<'erp' | 'hub', string>; appIds: string[]; deployments: Record<string, string>; definition: string; spare: string; bus: string; bare: string;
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
  const roleId = await one(runner, `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
     VALUES ($1, $2, $3, 'r', false, false, now(), now()) RETURNING id`, [randomUUID(), tenantId, name]);
  for (const [resource, level] of Object.entries(permissions)) {
    await runner.query(`INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())`,
      [randomUUID(), tenantId, roleId, resource, level]);
  }
  return roleId;
}

async function seedIntf(runner: QueryRunner, tenantId: string, apps: string[], name: string): Promise<Intf> {
  const [row] = await runner.query(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
     VALUES ($1, $2, 'Stock', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id, interface_reference, name`, [tenantId, name, apps[0], apps[2]]);
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, row.id, apps[1]]);
  await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
     VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 0), ($1, $2, 'load', 'middleware', 'target', 'scheduled', 'etl_batch', 'json', 1)`,
    [tenantId, row.id]);
  return { id: String(row.id), ref: String(row.interface_reference), name: String(row.name), label: `${row.interface_reference} - ${row.name}` };
}

/**
 * Three interfaces ERP → Warehouse through Hub; the half-interface "ERP feed" (extract) used by A (a Prod instance) and B;
 * the unused "Spare" with two configurations, the Prod one linked to a connection of derived risk; an interface elsewhere.
 */
async function seedGraph(harness: Harness, runner: QueryRunner): Promise<Seed> {
  const t = tag();
  const other = await seedTenant(runner, `half-interface-other-${t}`);
  await runner.query('INSERT INTO applications (tenant_id, name) VALUES ($1, $2)', [other, `Elsewhere ${t}`]);
  const tenantId = await seedTenant(runner, `half-interface-${t}`);
  const apps = { erp: `ERP ${t}`, hub: `Hub ${t}` };
  const appIds: string[] = [];
  for (const name of [apps.erp, apps.hub, `Warehouse ${t}`]) appIds.push(await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]));
  const deployments: Record<string, string> = {};
  for (const [i, key] of ['erp', 'hub'].entries()) {
    for (const environment of ['prod', 'qa']) {
      deployments[`${key}:${environment}`] = await one(runner, 'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, appIds[i], environment]);
    }
  }
  const roles = {
    member: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }),
    reader: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'reader' }),
    contributor: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }, 'Business Contributor'),
    admin: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'admin', companies: 'reader', infrastructure: 'reader' }),
    bare: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'admin' }),
  };
  const users = {} as Record<Role, string>;
  for (const [role, roleId] of Object.entries(roles)) {
    users[role as Role] = await one(runner, `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
      VALUES ($1, $2, 'Ada', 'Tester', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`, [randomUUID(), tenantId, `user-${tag()}@example.test`, roleId]);
  }
  const a = await seedIntf(runner, tenantId, appIds, `Movements ${t}`);
  const b = await seedIntf(runner, tenantId, appIds, `Orders ${t}`);
  const c = await seedIntf(runner, tenantId, appIds, `Results ${t}`);
  const seed = { tenantId, t, a, b, c, users, roles, apps, appIds, deployments, definition: '', spare: '', bus: '', bare: `Elsewhere ${t}` };
  const ctx = context(seed, runner, users.admin);
  const define = async (name: string) => (await screenWrite(harness, ctx, { operation: 'create_shared_leg', name, leg_type: 'extract', business_application_id: appIds[0],
    middleware_application_id: appIds[1], trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' })).creates[0].id as string;
  seed.definition = await define('ERP feed');
  for (const intf of [a, b]) await screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, intf), shared_leg_id: seed.definition });
  const instance = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, [tenantId, a.id]);
  await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
    VALUES ($1, $2, $3, $4, 'prod', $5, $6, 'active')`, [tenantId, a.id, instance, await legOf(runner, seed, a), deployments['erp:prod'], deployments['hub:prod']]);
  seed.spare = await define('Spare');
  const configs: string[] = [];
  for (const environment of ['prod', 'qa']) {
    configs.push(await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [tenantId, seed.spare, deployments[`erp:${environment}`], deployments[`hub:${environment}`]]));
  }
  seed.bus = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode) VALUES ($1, 'CON-1', 'Shared bus', 'server_to_server', 'derived') RETURNING id`, [tenantId]);
  await runner.query('INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id) VALUES ($1, $2, $3)', [tenantId, configs[0], seed.bus]);
  return seed;
}

const legOf = async (runner: QueryRunner, seed: Pick<Seed, 'tenantId'>, intf: Intf, type = 'extract') =>
  String((await runner.query('SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = $3', [seed.tenantId, intf.id, type]))[0].id);

function context(seed: Pick<Seed, 'tenantId'>, runner: QueryRunner, userId: string) {
  return { tenantId: seed.tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager: runner.manager };
}

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-shared-definition.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(require('../ai-tool.registry').AiToolRegistry), previews: app.get(require('../ai-mutation-preview.service').AiMutationPreviewService),
    operation: app.get(require('../mutation/operations/change-interface-shared-definition.ai-mutation-operation').ChangeInterfaceSharedDefinitionAiMutationOperation, { strict: false }),
    features: require('../../config/features').Features, changes: app.get(require('../../interface-changes/interface-changes.service').InterfaceChangesService, { strict: false }),
    policy: app.get(require('../ai-policy.service').AiPolicyService, { strict: false }),
  };
}

async function ensureConversation(ctx: any) {
  await ctx.manager.query(`INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'Definitions', 'custom', 'm', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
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
    await test(runner, await seedGraph(harness, runner));
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

const textOf = (preview: any) => preview.changes.interface_shared_definition.to as string;
const storedPreview = async (runner: QueryRunner, id: string) => runner.manager.getRepository(require('../ai-mutation-preview.entity').AiMutationPreview).findOneByOrFail({ id });
/** What the half-interfaces hold, and the history the assistant wrote. */
const state = async (runner: QueryRunner, seed: Seed) => (await runner.query(
  `SELECT (SELECT json_agg(json_build_array(id, name, data_format, updated_at) ORDER BY id) FROM interface_shared_legs WHERE tenant_id = $1) AS definitions,
          (SELECT json_agg(json_build_array(id, shared_leg_id) ORDER BY id) FROM interface_legs WHERE tenant_id = $1) AS legs,
          (SELECT count(*)::int FROM interface_shared_configs WHERE tenant_id = $1) AS configs,
          (SELECT count(*)::int FROM interface_connection_links WHERE tenant_id = $1) AS links,
          (SELECT json_agg(risk_mode ORDER BY id) FROM connections WHERE tenant_id = $1) AS risks,
          (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat') AS audited`, [seed.tenantId]))[0];
const audited = async (runner: QueryRunner, seed: Seed, previewId: string) => (await runner.query(
  `SELECT table_name, action FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat' AND source_ref = $2 ORDER BY table_name, action`, [seed.tenantId, previewId]))
  .map((row: any) => [row.table_name, row.action]);

/** A write of the screen through the commands, as the person: its preview, then its application with the fingerprint. */
async function screenWrite(harness: Harness, ctx: any, command: Record<string, unknown>) {
  const { interfaceChangeReader } = require('../mutation/ai-interface-change');
  const reader = await interfaceChangeReader(harness.policy, ctx);
  const preview = await harness.changes.preview({ command }, reader, { manager: ctx.manager });
  assert.deepEqual(preview.blockers ?? [], [], 'the screen write is allowed');
  return harness.changes.apply({ command, fingerprint: preview.fingerprint }, reader, { manager: ctx.manager });
}

const creation = (seed: Seed) => ({ action: 'create_shared_leg', middleware: seed.apps.hub, name: 'Stock feed', leg: 'extract', application: 'APP-1',
  trigger_type: 'Scheduled', integration_pattern: 'etl batch job', data_format: 'json', job_name: ' nightly ' });
const change = (seed: Seed) => ({ action: 'update_shared_leg', middleware: 'APP-2', half_interface: 'erp FEED', name: 'ERP stream', data_format: 'XML' });
const removal = (seed: Seed) => ({ action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'Spare' });
const head = (seed: Seed, label: string, name: string) => `${label}: "${name}" (Extract, APP-1 - ${seed.apps.erp} through APP-2 - ${seed.apps.hub}).`;

/** Each action end to end, written as the card says and audited with the assistant as source. */
async function testEachAction(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    const approve = async (preview: any, expected: string[][]) => {
      const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(done.status, 'executed', done.error_message);
      assert.deepEqual(await audited(runner, seed, preview.preview_id), expected);
      return done;
    };
    const created = await card(harness, ctx, creation(seed));
    assert.equal(created.summary, 'Create the half-interface "Stock feed" through APP-2.');
    assert.equal(textOf(created), `Used by no interface.\n${head(seed, 'New half-interface', 'Stock feed')}\n\nIts values:\n- Trigger type: Scheduled\n`
      + '- Integration pattern: ETL batch job\n- Data format: JSON\n- Job name: nightly\n\nCreating it attaches nothing: a leg of an interface uses it once attached to it '
      + `("Reuse a half-interface" on the Environments tab of the interface).\n\n${UNDO}`);
    assert.equal((await approve(created, [['interface_shared_legs', 'create']])).summary, 'Half-interface "Stock feed" through APP-2 created.');
    assert.deepEqual((await runner.query(`SELECT trigger_type, integration_pattern, data_format, job_name FROM interface_shared_legs WHERE tenant_id = $1 AND name = 'Stock feed'`,
      [seed.tenantId]))[0], { trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json', job_name: 'nightly' });

    const changed = await card(harness, ctx, change(seed));
    assert.equal(textOf(changed), `Used by 2 interfaces, 1 instance in 1 environment: ${seed.a.label}, ${seed.b.label}.\n${head(seed, 'Half-interface', 'ERP feed')}\n\n`
      + `Changes for every interface that uses it:\n- Name: ERP feed → ERP stream\n- Data format: JSON → XML\n\nApproving confirms the changes above.\n\n${UNDO}`);
    assert.match(harness.operation.presentPreview(await storedPreview(runner, changed.preview_id), 'fr').changes.interface_shared_definition.to,
      /^Employée par 2 interfaces, 1 instance dans 1 environnement : .+\.\nDemi-interface : « ERP feed » \(Extraction, .+ via .+\)\.\n\nModifications pour toutes les interfaces qui l'emploient :\n- Nom : ERP feed → ERP stream\n- Format de données : JSON → XML\n\n/);
    await approve(changed, [['interface_legs', 'update'], ['interface_legs', 'update'], ['interface_shared_legs', 'update']]);
    assert.deepEqual((await runner.query('SELECT name, data_format FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.definition]))[0],
      { name: 'ERP stream', data_format: 'xml' });

    const deleted = await card(harness, ctx, removal(seed));
    assert.equal(textOf(deleted), `Used by no interface.\n${head(seed, 'Half-interface deleted', 'Spare')}\n\nUnused shared configurations deleted with it: 2\n`
      + `- APP-1 - ${seed.apps.erp} · Prod → APP-2 - ${seed.apps.hub} · Prod\n- APP-1 - ${seed.apps.erp} · QA → APP-2 - ${seed.apps.hub} · QA\n\n`
      + 'Network links of these configurations deleted: 1 (CON-1 - Shared bus)\n\nConnections left without a link to an interface, back to manual risk: 1\n\n'
      + `Approving confirms the changes above.\n\n${UNDO}`);
    await approve(deleted, [['connections', 'update'], ['interface_connection_links', 'delete'], ['interface_shared_configs', 'delete'],
      ['interface_shared_configs', 'delete'], ['interface_shared_legs', 'delete']]);
    assert.equal((await runner.query('SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.bus]))[0].risk_mode, 'manual');
  });
}

/** Designation and the refusals at the card, each in its sentence, nothing prepared. */
async function testDesignationAndRefusals(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    await ensureConversation(ctx);
    const execute = (input: Record<string, unknown>) => harness.tools.execute(ctx, TOOL, input);
    for (const leg of ['extract', 'load']) {
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
        VALUES ($1, 'Twin', $2, $3, $4, 'scheduled', 'etl_batch', 'json')`, [seed.tenantId, leg, seed.appIds[0], seed.appIds[1]]);
    }
    const hub = `APP-2 - ${seed.apps.hub}`;
    await rejects(() => execute({ action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'twin' }),
      `"twin" names 2 half-interfaces through ${hub}: an extract and a load. Ask the person which one, then name its type (leg); nothing was prepared.`);
    assert.match(textOf(await card(harness, ctx, { action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'twin', leg: 'load' })), /\nHalf-interface deleted: "Twin" \(Load, /);
    await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
      VALUES ($1, 'Twin', 'load', $2, $3, 'scheduled', 'etl_batch', 'json')`, [seed.tenantId, seed.appIds[0], seed.appIds[1]]);
    await rejects(() => execute({ action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'Twin', leg: 'load' }),
      `"Twin" names 2 half-interfaces of one type through ${hub}, which only the Legs tab of the middleware tells apart: change it there; nothing was prepared.`);
    await rejects(() => execute({ action: 'delete_shared_leg', middleware: 'APP-3', half_interface: 'Spare' }), `No half-interface named "Spare" through APP-3 - Warehouse ${seed.t}.`);
    await rejects(() => execute({ ...removal(seed), half_interface: 'ERP feed' }), `The half-interface "ERP feed" is used by 2 interfaces and their 1 instance (${seed.a.label}, `
      + `${seed.b.label}): make their legs independent first (change_interface_sharing, detach_leg); nothing was prepared.`);
    await rejects(() => execute({ ...creation(seed), data_format: 'yaml' }), /^"yaml" is not a data format the settings offer here\. Use one of: csv \(CSV\), .+; nothing was prepared\.$/);
    await rejects(() => execute({ ...change(seed), application: seed.apps.erp }), /^The type and the applications of a half-interface are not changed for all: /);
    await rejects(() => execute({ ...change(seed), name: 'ERP feed', data_format: 'json' }), 'The half-interface "ERP feed" already holds these values: nothing to change; nothing was prepared.');
    await rejects(() => execute({ action: 'update_shared_leg', middleware: seed.apps.hub, half_interface: 'Spare' }), /^update_shared_leg names at least one value to change/);
    await rejects(() => execute({ ...removal(seed), name: 'x' }), 'delete_shared_leg does not take name.');
    await rejects(() => execute({ ...removal(seed), middleware: seed.bare }), /^No applications found matching/);
    // Three of one name: the type tells the load apart, only the Legs tab the two extracts.
    for (const leg of ['extract', 'extract', 'load']) {
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
        VALUES ($1, 'Trio', $2, $3, $4, 'scheduled', 'etl_batch', 'json')`, [seed.tenantId, leg, seed.appIds[0], seed.appIds[1]]);
    }
    await rejects(() => execute({ action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'Trio' }), `"Trio" names 3 half-interfaces through ${hub}: `
      + '2 extracts and a load. Ask the person which one, then name its type (leg); its extracts are told apart only on the Legs tab of the middleware; nothing was prepared.');
    assert.match(textOf(await card(harness, ctx, { action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'Trio', leg: 'load' })), /\nHalf-interface deleted: "Trio" \(Load, /);
    // Two of one type told apart only by case: the exact name designates.
    for (const name of ['Case', 'CASE']) {
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
        VALUES ($1, $2, 'extract', $3, $4, 'scheduled', 'etl_batch', 'json')`, [seed.tenantId, name, seed.appIds[0], seed.appIds[1]]);
    }
    assert.match(textOf(await card(harness, ctx, { action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'CASE' })), /\nHalf-interface deleted: "CASE" \(Extract, /);
    await rejects(() => execute({ action: 'delete_shared_leg', middleware: seed.apps.hub, half_interface: 'case' }), /^"case" names 2 half-interfaces of one type through .+ only the Legs tab/);
    // A homonym of the same type and middleware is not created: neither could be named again.
    await rejects(() => execute({ ...creation(seed), name: 'erp FEED' }), `The half-interface "ERP feed" (extract) through ${hub} already has this name: change that one `
      + '(update_shared_leg), or choose another name; nothing was prepared.');
    // A half-interface used by an interface without instance: said without a count of zero.
    await screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, seed.c), shared_leg_id: seed.spare });
    await rejects(() => execute(removal(seed)), `The half-interface "Spare" is used by 1 interface (${seed.c.label}): make their legs independent first `
      + '(change_interface_sharing, detach_leg); nothing was prepared.');
  });
  // The interfaces named in the order of their reference's number; a connection linked twice named once, its links counted.
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    await runner.query(`UPDATE interfaces SET interface_reference = 'INT-10' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.a.id]);
    assert.match(textOf(await card(harness, ctx, change(seed))), new RegExp(`^Used by 2 interfaces, 1 instance in 1 environment: ${seed.b.label}, INT-10 - ${seed.a.name}\\.\\n`));
    await runner.query(`INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id)
      SELECT $1, id, $2 FROM interface_shared_configs WHERE tenant_id = $1 AND shared_leg_id = $3 AND id NOT IN (SELECT shared_config_id FROM interface_connection_links WHERE shared_config_id IS NOT NULL)`,
    [seed.tenantId, seed.bus, seed.spare]);
    assert.match(textOf(await card(harness, ctx, removal(seed))), /\n\nNetwork links of these configurations deleted: 2 \(CON-1 - Shared bus\)\n\n/);
  });
}

/** Every change between the card and its approval refuses without writing or auditing. */
async function testDriftBetweenCardAndApproval(harness: Harness) {
  type Drift = (runner: QueryRunner, seed: Seed, ctx: any) => Promise<unknown>;
  const sql = (text: string, params: (seed: Seed) => unknown[] = (seed) => [seed.tenantId]): Drift => (runner, seed) => runner.query(text, params(seed));
  const cases: Array<[string, (seed: Seed) => Record<string, unknown>, Drift]> = [
    // One transaction here: `now()` does not move, so the drift changes a value the card shows (the race spec changes another one, on two connections).
    ['changed for all by the screen', change, (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'update_shared_leg', shared_leg_id: seed.definition, data_format: 'csv' })],
    ['renamed by the screen', change, (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'update_shared_leg', shared_leg_id: seed.definition, name: 'Renamed' })],
    ['another interface attached', change, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, seed.c), shared_leg_id: seed.definition })],
    ['an interface detached', change, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'detach_leg', interface_leg_id: await legOf(runner, seed, seed.b) })],
    ['deleted by the screen', removal, (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'delete_shared_leg', shared_leg_id: seed.spare })],
    ['an interface attached to the one deleted', removal, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, seed.c), shared_leg_id: seed.spare })],
    ['a link added to its configuration', removal, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'create_shared_link', connection_id: seed.bus,
      shared_config_id: String((await runner.query(`SELECT c.id FROM interface_shared_configs c JOIN app_instances d ON d.tenant_id = c.tenant_id AND d.id = c.source_instance_id
        WHERE c.tenant_id = $1 AND c.shared_leg_id = $2 AND d.environment = 'qa'`, [seed.tenantId, seed.spare]))[0].id) })],
    ['a link removed from its configuration', removal, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'delete_shared_link',
      interface_connection_link_id: String((await runner.query('SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND connection_id = $2', [seed.tenantId, seed.bus]))[0].id) })],
    // What only the tool's own reading catches (the server's fingerprint holds no name): the card is stale.
    ['an interface that uses it renamed', change, sql(`UPDATE interfaces SET name = 'Renamed' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.a.id])],
    ['its business application renamed', creation, sql(`UPDATE applications SET name = 'Renamed ERP' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.appIds[0]])],
    ['a connection it deletes renamed', removal, sql(`UPDATE connections SET name = 'Renamed bus' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.bus])],
  ];
  cases.push(['a homonym created meanwhile', creation, sql(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
    trigger_type, integration_pattern, data_format) VALUES ($1, 'STOCK FEED', 'extract', $2, $3, 'scheduled', 'etl_batch', 'json')`, (seed) => [seed.tenantId, seed.appIds[0], seed.appIds[1]])]);
  const toolOnly = new Set(['an interface that uses it renamed', 'its business application renamed', 'a connection it deletes renamed']);
  for (const [what, input, drift] of cases) {
    await withSeed(harness, async (runner, seed) => {
      const ctx = context(seed, runner, seed.users.admin);
      const preview = await card(harness, ctx, input(seed));
      await drift(runner, seed, context(seed, runner, seed.users.admin));
      const before = await state(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed', what);
      assert.ok(failed.error_message === STALE || failed.error_message.startsWith(REFUSED), `${what}: ${failed.error_message}`);
      assert.ok(!/INTERFACE_|[0-9a-f]{8}-[0-9a-f]{4}/.test(failed.error_message), 'no code, no id');
      if (toolOnly.has(what)) assert.equal(failed.error_message, STALE, what);
      if (what === 'a homonym created meanwhile') {
        assert.equal(failed.error_message, `${REFUSED} Another half-interface of this name, type and middleware now exists: change that one, or choose another name.`);
      }
      if (what === 'deleted by the screen') assert.equal(failed.error_message, `${REFUSED} The half-interface no longer exists: prepare the card again.`);
      assert.deepEqual(await state(runner, seed), before, `${what}: nothing written nor audited`);
    });
  }
  // Two cards of the same change: the second, approved after the first, refuses.
  await withSeed(harness, async (runner, seed) => {
    // Two conversations: one conversation keeps a single card for one request.
    const [ctx, other] = [context(seed, runner, seed.users.admin), context(seed, runner, seed.users.admin)];
    const [first, second] = [await card(harness, ctx, change(seed)), await card(harness, other, change(seed))];
    assert.equal((await harness.previews.executePreview(ctx, first.preview_id)).status, 'executed');
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(other, second.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), before);
  });
}

/** Profiles: reader, restricted Business Contributor, a member's delete, an administrator without Infrastructure; rights lost before the approval. */
async function testRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    for (const [user, refusal] of [[seed.users.reader, /^You need the right to /], [seed.users.contributor, 'You do not have the rights for this action.']] as const) {
      const ctx = context(seed, runner, user);
      await ensureConversation(ctx);
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'not offered');
      for (const input of [creation(seed), change(seed), removal(seed)]) {
        const message = await rejects(() => harness.previews.createPreview(ctx, TOOL, input), refusal);
        assert.ok(!message.includes('Spare') && !message.includes(seed.apps.hub));
      }
    }
    // A member changes a half-interface for all, never deletes one (the administrator level, as the Legs tab), before any name is read.
    const member = context(seed, runner, seed.users.member);
    await ensureConversation(member);
    const deletion = await rejects(() => harness.tools.execute(member, TOOL, removal(seed)), /^Deleting a half-interface needs the administrator level on Applications/);
    assert.ok(!deletion.includes('Spare'));
    const changed = await card(harness, member, change(seed));
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.member]);
    await rejects(() => harness.previews.executePreview(member, changed.preview_id), /^You need the right to /);
    // An administrator without Infrastructure: the links counted, no connection named, on the card and in what it keeps.
    const bare = context(seed, runner, seed.users.bare);
    const counted = await card(harness, bare, removal(seed));
    assert.match(textOf(counted), /\n\nNetwork links of these configurations deleted: 1\n\n/);
    for (const text of [textOf(counted), JSON.stringify((await storedPreview(runner, counted.preview_id)).current_values)]) assert.ok(!/Shared bus|CON-1/.test(text), text);
    // The administrator level lost before the approval of a delete.
    await runner.query(`UPDATE role_permissions SET level = 'member' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.bare]);
    const kept = await state(runner, seed);
    const lost = await harness.previews.executePreview(bare, counted.preview_id) as any;
    assert.equal(lost.status, 'failed');
    assert.match(lost.error_message, /^You need the right to administer applications/);
    assert.deepEqual(await state(runner, seed), kept);
    // Infrastructure lost between a card that names a connection and its approval.
    const admin = context(seed, runner, seed.users.admin);
    const named = await card(harness, admin, removal(seed));
    await runner.query(`DELETE FROM role_permissions WHERE tenant_id = $1 AND role_id = $2 AND resource = 'infrastructure'`, [seed.tenantId, seed.roles.admin]);
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(admin, named.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', READ_RIGHT]);
    assert.deepEqual(await state(runner, seed), before);
  });
}

/** A coded refusal of the commands at the approval is a sentence of its own, in the person's language; never the server's words. */
async function testCodedRefusals(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    const apply = harness.changes.apply;
    try {
      for (const [code, said] of [
        ['INTERFACE_SHARED_LEG_IN_USE', `${REFUSED} Interfaces now use this half-interface: make their legs independent first.`],
        ['INTERFACE_APPLICATION_NOT_FOUND', `${REFUSED} An application of this change no longer exists.`],
        ['catalog_value_retired', `${REFUSED} A value of the card is no longer offered by its list in the settings.`],
      ]) {
        const next = await card(harness, ctx, change(seed));
        harness.changes.apply = async () => { throw new BadRequestException({ code, message: 'Server words Acme Secret' }); };
        const refused = await harness.previews.executePreview(ctx, next.preview_id) as any;
        assert.deepEqual([refused.status, refused.error_message], ['failed', said]);
        if (code === 'catalog_value_retired') {
          assert.equal(harness.operation.presentPreview(await storedPreview(runner, next.preview_id), 'fr').errorMessage,
            "L'interface ne permet plus cette modification : rien n'a été modifié. Une valeur de la carte n'est plus proposée par sa liste dans les paramètres.");
        }
        harness.changes.apply = apply;
      }
    } finally {
      harness.changes.apply = apply;
    }
  });
}

/** Switch off: the tool is absent; a card prepared on and approved off writes nothing. */
async function testSwitchOff(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    const inputs = [creation(seed), change(seed), removal(seed)];
    const previews = [];
    for (const input of inputs) previews.push(await card(harness, ctx, input));
    const before = await state(runner, seed);
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'absent while off');
      for (const [i, input] of inputs.entries()) {
        await rejects(() => harness.tools.execute(ctx, TOOL, input), 'AI tool is not available.');
        const failed = await harness.previews.executePreview(ctx, previews[i].preview_id) as any;
        assert.deepEqual([failed.status, failed.error_message], ['failed', OFF], input.action);
      }
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    assert.deepEqual(await state(runner, seed), before);
  });
}

/** "ERP feed" gets a Prod configuration used by A's Prod binding; a second connection, of manual risk and without link. */
async function seedConfig(harness: Harness, runner: QueryRunner, seed: Seed) {
  const ctx = context(seed, runner, seed.users.admin);
  const config = (await screenWrite(harness, ctx, { operation: 'create_shared_config', shared_leg_id: seed.definition,
    source_instance_id: seed.deployments['erp:prod'], target_instance_id: seed.deployments['hub:prod'], status: 'active' })).creates[0].id as string;
  const [binding] = await runner.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', [seed.tenantId, seed.a.id]);
  await screenWrite(harness, ctx, { operation: 'attach_binding', shared_config_id: config, interface_binding_id: binding.id });
  const edge = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode) VALUES ($1, 'CON-2', 'Edge', 'server_to_server', 'manual') RETURNING id`, [seed.tenantId]);
  return { config, binding: String(binding.id), edge };
}

const pair = (environment: string) => ({ source: { application: 'APP-1', environment }, target: { application: 'APP-2', environment } });
const ends = (seed: Seed, environment: string) => `APP-1 - ${seed.apps.erp} · ${environment} → APP-2 - ${seed.apps.hub} · ${environment}`;
const feed = (seed: Seed) => `Half-interface: "ERP feed" (Extract, APP-1 - ${seed.apps.erp} through APP-2 - ${seed.apps.hub}).`;
const spare = (seed: Seed) => `Half-interface: "Spare" (Extract, APP-1 - ${seed.apps.erp} through APP-2 - ${seed.apps.hub}).`;
const configCreation = (seed: Seed) => ({ action: 'create_shared_config', middleware: seed.apps.hub, half_interface: 'ERP feed', ...pair('qa'), source_endpoint: ' sftp://erp ' });
const configChange = (seed: Seed) => ({ action: 'update_shared_config', middleware: 'APP-2', half_interface: 'erp feed', ...pair('prod'), env_job_name: 'nightly' });
const configRemoval = (seed: Seed) => ({ action: 'delete_shared_config', middleware: seed.apps.hub, half_interface: 'Spare', ...pair('prod') });
const linkAdd = (seed: Seed) => ({ action: 'create_shared_link', middleware: seed.apps.hub, half_interface: 'ERP feed', ...pair('prod'), connection: 'CON-2', notes: 'Daily check' });
const linkRemoval = (seed: Seed) => ({ action: 'delete_shared_link', middleware: seed.apps.hub, half_interface: 'Spare', ...pair('prod'), connection: 'Shared bus' });
const configState = async (runner: QueryRunner, seed: Seed) => (await runner.query(
  `SELECT (SELECT json_agg(json_build_array(id, source_instance_id, env_job_name, status, updated_at) ORDER BY id) FROM interface_shared_configs WHERE tenant_id = $1) AS configs,
          (SELECT json_agg(json_build_array(id, shared_config_id, connection_id, notes) ORDER BY id) FROM interface_connection_links WHERE tenant_id = $1) AS links,
          (SELECT json_agg(json_build_array(id, shared_config_id, source_instance_id) ORDER BY id) FROM interface_bindings WHERE tenant_id = $1) AS bindings,
          (SELECT json_agg(risk_mode ORDER BY id) FROM connections WHERE tenant_id = $1) AS risks,
          (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat') AS audited`, [seed.tenantId]))[0];

/** Each configuration and link action end to end, written as the card says and audited with the assistant as source. */
async function testConfigActions(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    const { config, edge } = await seedConfig(harness, runner, seed);
    const approve = async (preview: any, expected: string[][]) => {
      const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(done.status, 'executed', done.error_message);
      assert.deepEqual(await audited(runner, seed, preview.preview_id), expected);
      return done;
    };
    const used = `Used by 1 interface, 1 instance in 1 environment: ${seed.a.label} (1 binding).`;

    const created = await card(harness, ctx, configCreation(seed));
    assert.equal(created.summary, 'Create a shared configuration of the half-interface "ERP feed" through APP-2.');
    assert.equal(textOf(created), `Used by no interface.\nNew shared configuration: ${ends(seed, 'QA')}.\n${feed(seed)}\n\nIts values:\n- Source endpoint: sftp://erp\n`
      + '- Status: Proposed\n\nCreating it attaches nothing: a binding uses it once attached to it ("Use a shared configuration" on the Environments tab of the interface).'
      + `\n\n${UNDO}`);
    await approve(created, [['interface_shared_configs', 'create']]);
    assert.deepEqual((await runner.query(`SELECT source_endpoint, status FROM interface_shared_configs WHERE tenant_id = $1 AND shared_leg_id = $2 AND source_instance_id = $3`,
      [seed.tenantId, seed.definition, seed.deployments['erp:qa']]))[0], { source_endpoint: 'sftp://erp', status: 'proposed' });

    const changed = await card(harness, ctx, configChange(seed));
    assert.equal(textOf(changed), `${used}\nShared configuration: ${ends(seed, 'Prod')}.\n${feed(seed)}\n\nChanges for every interface that uses it:\n`
      + `- Job name override: none → nightly\n\nApproving confirms the changes above.\n\n${UNDO}`);
    await approve(changed, [['interface_bindings', 'update'], ['interface_shared_configs', 'update']]);

    // A replacement: the instance whose binding leaves its environment is named, the links kept are to check.
    await screenWrite(harness, ctx, { operation: 'create_shared_link', shared_config_id: config, connection_id: seed.bus });
    const replaced = await card(harness, ctx, { ...configChange(seed), env_job_name: undefined, new_source: { application: 'APP-1', environment: 'qa' } });
    assert.match(textOf(replaced), new RegExp(`\\n- Source deployment: APP-1 - ${seed.apps.erp} · Prod → APP-1 - ${seed.apps.erp} · QA\\n\\n`
      + `Environment gaps of the instances that use it: 1\\n- ${seed.a.label} · Prod: between environments, outside the environment of the instance\\n\\n`
      + 'Network links that stay on the configuration, to check: 1\\n\\nApproving confirms'));
    assert.match(harness.operation.presentPreview(await storedPreview(runner, replaced.preview_id), 'fr').changes.interface_shared_definition.to,
      /\n\nÉcarts d'environnement des instances qui l'emploient : 1\n- .+ · Prod : entre environnements, hors du rattachement de l'instance\n\n/);
    await approve(replaced, [['interface_bindings', 'update'], ['interface_shared_configs', 'update']]);

    const linked = await card(harness, ctx, { ...linkAdd(seed), source: { application: 'APP-1', environment: 'qa' } });
    assert.equal(linked.summary, 'Add a network link to a shared configuration of the half-interface "ERP feed" through APP-2.');
    assert.equal(textOf(linked), `${used}\nShared configuration: APP-1 - ${seed.apps.erp} · QA → APP-2 - ${seed.apps.hub} · Prod.\n${feed(seed)}\n\n`
      + 'Network link added for every binding that uses it: CON-2 - Edge.\n\nNotes: Daily check.\n\nRisk mode of the connection: Manual → Derived.\n\n'
      + `Approving confirms the changes above.\n\n${UNDO}`);
    await approve(linked, [['connections', 'update'], ['interface_connection_links', 'create']]);
    assert.equal((await runner.query('SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $2', [seed.tenantId, edge]))[0].risk_mode, 'derived');

    const unlinked = await card(harness, ctx, linkRemoval(seed));
    assert.equal(textOf(unlinked), `Used by no interface.\nShared configuration: ${ends(seed, 'Prod')}.\n${spare(seed)}\n\n`
      + `Network link removed: CON-1 - Shared bus.\n\n${UNDO}`);
    await approve(unlinked, [['interface_connection_links', 'delete']]);

    // The bus left on a configuration of "ERP feed" only: deleting "Spare"'s QA configuration deletes no link.
    await screenWrite(harness, ctx, { operation: 'create_shared_link', shared_config_id: String((await runner.query(
      'SELECT id FROM interface_shared_configs WHERE tenant_id = $1 AND shared_leg_id = $2 AND source_instance_id = $3', [seed.tenantId, seed.spare, seed.deployments['erp:prod']]))[0].id),
      connection_id: edge });
    const deleted = await card(harness, ctx, configRemoval(seed));
    assert.equal(textOf(deleted), `Used by no interface.\nShared configuration deleted: ${ends(seed, 'Prod')}.\n${spare(seed)}\n\nNetwork links deleted with it: 1 (CON-2 - Edge)`
      + `\n\nApproving confirms the changes above.\n\n${UNDO}`);
    await approve(deleted, [['interface_connection_links', 'delete'], ['interface_shared_configs', 'delete']]);
  });
  // The last link of a connection removed, and the last configuration linking it deleted: back to manual risk.
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    const unlinked = await card(harness, ctx, linkRemoval(seed));
    assert.match(textOf(unlinked), /\n\nRisk mode of the connection: Derived → Manual\.\n\n/);
    const deleted = await card(harness, ctx, configRemoval(seed));
    assert.match(textOf(deleted), /\n\nNetwork links deleted with it: 1 \(CON-1 - Shared bus\)\n\nConnections left without a link to an interface, back to manual risk: 1\n\n/);
    assert.equal((await harness.previews.executePreview(ctx, deleted.preview_id)).status, 'executed');
    assert.equal((await runner.query('SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.bus]))[0].risk_mode, 'manual');
  });
}

/** Designation of a configuration and of a link, and the refusals at the card, each in its sentence, nothing prepared. */
async function testConfigRefusals(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    await ensureConversation(ctx);
    await seedConfig(harness, runner, seed);
    const execute = (input: Record<string, unknown>) => harness.tools.execute(ctx, TOOL, input);
    await rejects(() => execute({ ...configCreation(seed), half_interface: 'Spare', ...pair('prod') }), `The half-interface "Spare" already has a shared configuration `
      + `${ends(seed, 'Prod')}: change that one (update_shared_config), or choose other deployments; nothing was prepared.`);
    await rejects(() => execute({ ...configChange(seed), ...pair('qa') }), `The half-interface "ERP feed" has no shared configuration ${ends(seed, 'QA')}.`);
    await rejects(() => execute({ ...configRemoval(seed), half_interface: 'ERP feed' }), `The shared configuration ${ends(seed, 'Prod')} is used by 1 binding of 1 interface `
      + `(${seed.a.label}): make them independent first (change_interface_sharing, detach_binding); nothing was prepared.`);
    await rejects(() => execute({ ...configChange(seed), env_job_name: null, status: 'active' }),
      'The shared configuration of the half-interface "ERP feed" already holds these values: nothing to change; nothing was prepared.');
    await rejects(() => execute({ ...configChange(seed), env_job_name: undefined }), /^update_shared_config names at least one value to change/);
    await rejects(() => execute({ ...configChange(seed), status: 'zzz' }), /^"zzz" is not a status the settings offer here\. Use one of: .+; nothing was prepared\.$/);
    await rejects(() => execute({ ...configRemoval(seed), status: 'active' }), 'delete_shared_config does not take status.');
    await rejects(() => execute({ ...configRemoval(seed), source: undefined }), 'delete_shared_config names the two deployments of the shared configuration (source and target).');
    await rejects(() => execute({ ...linkAdd(seed), connection: 'Shared bus', half_interface: 'Spare' }),
      'This shared configuration is already linked to CON-1 - Shared bus: nothing to add; nothing was prepared.');
    await rejects(() => execute({ ...linkRemoval(seed), half_interface: 'ERP feed' }), 'This shared configuration has no network link to CON-1 - Shared bus.');
    // Two configurations of one pair of deployments: told apart on the Environments tab only.
    await runner.query(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active')`,
      [seed.tenantId, seed.definition, seed.deployments['erp:prod'], seed.deployments['hub:prod']]);
    await rejects(() => execute(configChange(seed)), `2 shared configurations of the half-interface "ERP feed" use ${ends(seed, 'Prod')}, told apart only by their values, `
      + 'which the tool cannot designate: one of them must first be changed or deleted elsewhere; nothing was prepared.');
  });
}

/** Every change between a configuration's card and its approval refuses without writing or auditing. */
async function testConfigDrift(harness: Harness) {
  type Drift = (runner: QueryRunner, seed: Seed, ctx: any, ids: Awaited<ReturnType<typeof seedConfig>>) => Promise<unknown>;
  const spareProd = async (runner: QueryRunner, seed: Seed) => String((await runner.query(
    'SELECT id FROM interface_shared_configs WHERE tenant_id = $1 AND shared_leg_id = $2 AND source_instance_id = $3', [seed.tenantId, seed.spare, seed.deployments['erp:prod']]))[0].id);
  const cases: Array<[string, (seed: Seed) => Record<string, unknown>, Drift, string?]> = [
    ['changed for all by the screen', configChange, (runner, seed, ctx, ids) => screenWrite(harness, ctx, { operation: 'update_shared_config', shared_config_id: ids.config, env_job_name: 'weekly' })],
    ['a binding detached from it', configChange, (runner, seed, ctx, ids) => screenWrite(harness, ctx, { operation: 'detach_binding', interface_binding_id: ids.binding })],
    ['deleted by the screen', configRemoval, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'delete_shared_config', shared_config_id: await spareProd(runner, seed) }),
      `${REFUSED} The shared configuration no longer exists: prepare the card again.`],
    ['a link added to the one deleted', configRemoval, async (runner, seed, ctx, ids) => screenWrite(harness, ctx, { operation: 'create_shared_link',
      shared_config_id: await spareProd(runner, seed), connection_id: ids.edge })],
    ['its link removed by the screen', linkRemoval, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'delete_shared_link',
      interface_connection_link_id: String((await runner.query('SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND connection_id = $2', [seed.tenantId, seed.bus]))[0].id) })],
    ['the same link added by the screen', linkAdd, (runner, seed, ctx, ids) => screenWrite(harness, ctx, { operation: 'create_shared_link', shared_config_id: ids.config, connection_id: ids.edge })],
    ['a configuration of its deployments created meanwhile', configCreation, (runner, seed) => runner.query(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id,
      source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active')`, [seed.tenantId, seed.definition, seed.deployments['erp:qa'], seed.deployments['hub:qa']]),
    `${REFUSED} Another shared configuration of this half-interface now uses these two deployments: change that one, or choose other deployments.`],
    // What only the tool's own reading catches (the server's fingerprint holds no name): the card is stale.
    ['the connection of the link renamed', linkAdd, (runner, seed, ctx, ids) => runner.query(`UPDATE connections SET name = 'Renamed edge' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, ids.edge]), STALE],
    ['a deployment of the configuration renamed', configChange, (runner, seed) => runner.query(`UPDATE app_instances SET name = 'Main' WHERE tenant_id = $1 AND id = $2`,
      [seed.tenantId, seed.deployments['erp:prod']]), STALE],
  ];
  for (const [what, input, drift, said] of cases) {
    await withSeed(harness, async (runner, seed) => {
      const ctx = context(seed, runner, seed.users.admin);
      const ids = await seedConfig(harness, runner, seed);
      const preview = await card(harness, ctx, input(seed));
      await drift(runner, seed, context(seed, runner, seed.users.admin), ids);
      const before = await configState(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed', what);
      assert.ok(failed.error_message === STALE || failed.error_message.startsWith(REFUSED), `${what}: ${failed.error_message}`);
      assert.ok(!/INTERFACE_|[0-9a-f]{8}-[0-9a-f]{4}/.test(failed.error_message), 'no code, no id');
      if (said) assert.equal(failed.error_message, said, what);
      assert.deepEqual(await configState(runner, seed), before, `${what}: nothing written nor audited`);
    });
  }
  // Two cards adding the same link: the second, approved after the first, refuses.
  await withSeed(harness, async (runner, seed) => {
    await seedConfig(harness, runner, seed);
    const [ctx, other] = [context(seed, runner, seed.users.admin), context(seed, runner, seed.users.admin)];
    const [first, second] = [await card(harness, ctx, linkAdd(seed)), await card(harness, other, linkAdd(seed))];
    assert.equal((await harness.previews.executePreview(ctx, first.preview_id)).status, 'executed');
    const before = await configState(runner, seed);
    const failed = await harness.previews.executePreview(other, second.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    assert.deepEqual(await configState(runner, seed), before);
  });
}

/**
 * A replacement of deployments: only the gaps the paths keep or gain are said (a gap that disappears is not one), and a pair
 * another configuration of the half-interface holds is refused, at the card and when it appears before the approval.
 */
async function testConfigReplacement(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    // A QA configuration used by A's Prod instance (a gap) and by a QA instance of B (none); moved to the Prod deployments.
    const config = (await screenWrite(harness, ctx, { operation: 'create_shared_config', shared_leg_id: seed.definition,
      source_instance_id: seed.deployments['erp:qa'], target_instance_id: seed.deployments['hub:qa'], status: 'active' })).creates[0].id as string;
    const [binding] = await runner.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', [seed.tenantId, seed.a.id]);
    await screenWrite(harness, ctx, { operation: 'attach_binding', shared_config_id: config, interface_binding_id: binding.id });
    const instance = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'qa', 'active') RETURNING id`, [seed.tenantId, seed.b.id]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id,
      shared_config_id, shared_leg_id, status) VALUES ($1, $2, $3, $4, 'qa', $5, $6, $7, $8, NULL)`,
    [seed.tenantId, seed.b.id, instance, await legOf(runner, seed, seed.b), seed.deployments['erp:qa'], seed.deployments['hub:qa'], config, seed.definition]);
    const moved = { ...configChange(seed), ...pair('qa'), env_job_name: undefined, new_source: { application: 'APP-1', environment: 'prod' },
      new_target: { application: 'APP-2', environment: 'prod' } };
    const text = textOf(await card(harness, ctx, moved));
    assert.match(text, new RegExp(`\\n\\nEnvironment gaps of the instances that use it: 1\\n- ${seed.b.label} · QA: outside the environment of the instance\\n\\n`), text);
    assert.ok(!text.includes(`${seed.a.label} · Prod:`), text);
  });
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.admin);
    await ensureConversation(ctx);
    await seedConfig(harness, runner, seed);
    await screenWrite(harness, ctx, { operation: 'create_shared_config', shared_leg_id: seed.definition, source_instance_id: seed.deployments['erp:qa'],
      target_instance_id: seed.deployments['hub:qa'], status: 'active' });
    const replacement = { action: 'update_shared_config', middleware: seed.apps.hub, half_interface: 'ERP feed', ...pair('qa'), new_source: { application: 'APP-1', environment: 'prod' } };
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...replacement, new_target: { application: 'APP-2', environment: 'prod' } }), `The half-interface "ERP feed" already has `
      + `a shared configuration ${ends(seed, 'Prod')}: change that one (update_shared_config), or choose other deployments; nothing was prepared.`);
    // The pair taken between the card and its approval: refused, nothing written nor audited.
    const preview = await card(harness, ctx, replacement);
    await runner.query(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active')`,
      [seed.tenantId, seed.definition, seed.deployments['erp:prod'], seed.deployments['hub:qa']]);
    const before = await configState(runner, seed);
    const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', `${REFUSED} Another shared configuration of this half-interface now uses these two deployments: `
      + 'change that one, or choose other deployments.']);
    assert.deepEqual(await configState(runner, seed), before);
  });
}

/** Profiles on configurations and links, coded refusals in their sentence, the switch off. */
async function testConfigRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedConfig(harness, runner, seed);
    for (const [user, refusal] of [[seed.users.reader, /^You need the right to /], [seed.users.contributor, 'You do not have the rights for this action.']] as const) {
      const ctx = context(seed, runner, user);
      await ensureConversation(ctx);
      for (const input of [configCreation(seed), configChange(seed), configRemoval(seed), linkAdd(seed)]) {
        const message = await rejects(() => harness.previews.createPreview(ctx, TOOL, input), refusal);
        assert.ok(!message.includes('ERP feed') && !message.includes(seed.apps.hub));
      }
    }
    // A member changes a configuration, never deletes one; without Infrastructure, no link, before any name is read.
    const member = context(seed, runner, seed.users.member);
    await ensureConversation(member);
    assert.ok(!(await rejects(() => harness.tools.execute(member, TOOL, configRemoval(seed)), /^Deleting a shared configuration needs the administrator level on Applications/)).includes('Spare'));
    for (const input of [linkAdd(seed), { ...linkRemoval(seed), connection: 'Nothing such' }]) {
      const message = await rejects(() => harness.tools.execute(member, TOOL, input), /^The network links of a shared configuration are read and changed with the right on Infrastructure/);
      assert.ok(!/CON-|Edge|bus|Nothing/.test(message), message);
    }
    const changed = await card(harness, member, configChange(seed));
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.member]);
    await rejects(() => harness.previews.executePreview(member, changed.preview_id), /^You need the right to /);
    // The administrator level lost before a delete; Infrastructure lost between a link's card and its approval.
    const bare = context(seed, runner, seed.users.bare);
    const counted = await card(harness, bare, configRemoval(seed));
    assert.match(textOf(counted), /\n\nNetwork links deleted with it: 1\n\n/);
    assert.ok(!/Shared bus|CON-1/.test(JSON.stringify((await storedPreview(runner, counted.preview_id)).current_values)));
    await runner.query(`UPDATE role_permissions SET level = 'member' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.bare]);
    const kept = await configState(runner, seed);
    assert.match((await harness.previews.executePreview(bare, counted.preview_id) as any).error_message, /^You need the right to administer applications/);
    const admin = context(seed, runner, seed.users.admin);
    const linked = await card(harness, admin, linkAdd(seed));
    await runner.query(`DELETE FROM role_permissions WHERE tenant_id = $1 AND role_id = $2 AND resource = 'infrastructure'`, [seed.tenantId, seed.roles.admin]);
    assert.deepEqual([(await harness.previews.executePreview(admin, linked.preview_id) as any).error_message], [READ_RIGHT]);
    assert.deepEqual(await configState(runner, seed), kept);
  });
  await withSeed(harness, async (runner, seed) => {
    await seedConfig(harness, runner, seed);
    const ctx = context(seed, runner, seed.users.admin);
    const apply = harness.changes.apply;
    try {
      // The mapping of each code to its sentence, the server's refusal stubbed: the tool's own reading answers first for most of
      // them (in use, link taken, link private), so these sentences are a net for a refusal of the server all the same.
      for (const [code, said] of [
        ['INTERFACE_SHARED_CONFIG_IN_USE', 'Interfaces now use this shared configuration: make their bindings independent first.'],
        ['INTERFACE_SHARED_LINK_TAKEN', 'The shared configuration is now linked to this connection.'],
        ['INTERFACE_CONNECTION_NOT_FOUND', 'The connection no longer exists.'],
        ['INTERFACE_CONNECTION_LINK_NOT_FOUND', 'The network link no longer exists: prepare the card again.'],
        ['INTERFACE_SHARING_LINK_PRIVATE', 'This network link belongs to one binding: remove it from that binding on the Environments tab of the interface.'],
        ['INTERFACE_INTEGRATION_TOOL_NOT_FOUND', 'An application of this change no longer exists.'],
      ]) {
        const next = await card(harness, ctx, configChange(seed));
        harness.changes.apply = async () => { throw new BadRequestException({ code, message: 'Server words Acme Secret' }); };
        const refused = await harness.previews.executePreview(ctx, next.preview_id) as any;
        assert.deepEqual([refused.status, refused.error_message], ['failed', `${REFUSED} ${said}`]);
        harness.changes.apply = apply;
      }
    } finally {
      harness.changes.apply = apply;
    }
    // Switch off: the cards prepared on are refused, nothing written.
    const previews = [];
    for (const input of [configCreation(seed), configChange(seed), linkAdd(seed), linkRemoval(seed)]) previews.push(await card(harness, ctx, input));
    const before = await configState(runner, seed);
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      for (const preview of previews) assert.equal((await harness.previews.executePreview(ctx, preview.preview_id) as any).error_message, OFF);
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    assert.deepEqual(await configState(runner, seed), before);
  });
}

async function run() {
  const harness = await createHarness();
  const before = harness.features.INTERFACE_TARGET_MODEL;
  harness.features.INTERFACE_TARGET_MODEL = true;
  try {
    await testEachAction(harness);
    await testDesignationAndRefusals(harness);
    await testDriftBetweenCardAndApproval(harness);
    await testRights(harness);
    await testCodedRefusals(harness);
    await testSwitchOff(harness);
    await testConfigActions(harness);
    await testConfigRefusals(harness);
    await testConfigDrift(harness);
    await testConfigReplacement(harness);
    await testConfigRights(harness);
  } finally {
    harness.features.INTERFACE_TARGET_MODEL = before;
    await harness.app.close();
  }
  console.log('ai-interface-shared-definition.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
