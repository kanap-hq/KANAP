import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// Kad shares a leg between interfaces (`change_interface_sharing`), through the sharing
// commands and the preview of the Instances tab, under the person's approval: a private leg
// becomes a half-interface (`promote_leg`), a leg uses an existing one (`attach_leg`), a binding or
// an empty cell uses a shared configuration (`attach_binding`).
//
// - Each gesture end to end, audited `ai_chat` with the card as operation reference.
// - Two half-interfaces of one name: refused with their middlewares; the middleware tells them apart.
// - Every change between the card and its approval (leg promoted or attached elsewhere, half-interface
//   renamed or deleted, configuration changed, binding removed, another interface attached, a second
//   card approved first) refuses without writing or auditing.
// - Profiles: reader, restricted Business Contributor, right lost, without Companies or Infrastructure
//   (no name leaves: card, refusal, stored data), another tenant; a coded refusal in its sentence;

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

const TOOL = 'change_interface_sharing';
const STALE = 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.';
const REFUSED = 'The interface no longer allows this change, so nothing was changed.';
const READ_RIGHT = 'You no longer have the right to read the companies or the connections this card names, so nothing was changed.';

type Role = 'member' | 'reader' | 'full' | 'contributor';
type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; operation: any; changes: any; policy: any };
type Intf = { id: string; ref: string; name: string };
type Seed = {
  tenantId: string; otherRef: string; a: Intf; b: Intf; c: Intf; users: Record<Role, string>; roles: Record<Role, string>;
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

/** An interface from the first application to the third through the second (extract, transform, load). */
async function seedIntf(runner: QueryRunner, tenantId: string, apps: string[], name: string): Promise<Intf> {
  const [row] = await runner.query(
    `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
     VALUES ($1, $2, 'Stock', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id, interface_reference, name`, [tenantId, name, apps[0], apps[2]]);
  await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, row.id, apps[1]]);
  await runner.query(
    `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
     SELECT $1, $2, s.leg_type, s.from_role, s.to_role, 'schedule', 'batch', 'json', s.n
       FROM unnest($3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS s(leg_type, from_role, to_role, n)`,
    [tenantId, row.id, ['extract', 'transform', 'load'], ['source', 'middleware', 'middleware'], ['middleware', 'middleware', 'target']]);
  return { id: String(row.id), ref: String(row.interface_reference), name: String(row.name) };
}

async function seedApps(runner: QueryRunner, tenantId: string, names: string[]) {
  const appIds = [];
  for (const name of names) appIds.push(await one(runner, 'INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [tenantId, name, name === names[1]]));
  const deployments: Record<string, string> = {};
  for (const [i, app] of appIds.entries()) {
    for (const environment of ['prod', 'qa']) {
      deployments[`${['erp', 'hub', 'warehouse'][i]}:${environment}`] = await one(runner,
        'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id', [tenantId, app, environment]);
    }
  }
  return { appIds, deployments };
}

/** Three interfaces ERP → Warehouse through Hub (A, B, C) on the same applications; an interface of another tenant. */
async function seedGraph(runner: QueryRunner): Promise<Seed> {
  const t = tag();
  const otherTenant = await seedTenant(runner, `if08g1-other-${t}`);
  const other = await seedApps(runner, otherTenant, [`Other ERP ${t}`, `Other Hub ${t}`, `Other Warehouse ${t}`]);
  const otherIntf = await seedIntf(runner, otherTenant, other.appIds, `Elsewhere ${t}`);
  const tenantId = await seedTenant(runner, `if08g1-${t}`);
  const apps = { erp: `ERP ${t}`, hub: `Hub ${t}`, warehouse: `Warehouse ${t}` };
  const { appIds, deployments } = await seedApps(runner, tenantId, Object.values(apps));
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
  return {
    tenantId, otherRef: otherIntf.name, users, roles, apps, appIds, deployments,
    a: await seedIntf(runner, tenantId, appIds, `Movements ${t}`), b: await seedIntf(runner, tenantId, appIds, `Orders ${t}`), c: await seedIntf(runner, tenantId, appIds, `Results ${t}`),
  };
}

/** An instance with private bindings (`leg`, source and target deployment keys). */
async function seedInstance(runner: QueryRunner, seed: Seed, intf: Intf, environment: string, name: string | null, steps: Array<[string, string, string]>) {
  const instanceId = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
    [seed.tenantId, intf.id, environment, name]);
  const bindings: Record<string, string> = {};
  for (const [leg, source, target] of steps) {
    bindings[leg] = await one(runner,
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
       SELECT $1, $2, $3, l.id, $4, $5, $6, 'active' FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.leg_type = $7 RETURNING id`,
      [seed.tenantId, intf.id, instanceId, environment, seed.deployments[source], seed.deployments[target], leg]);
  }
  return { instanceId, bindings };
}
const extract: [string, string, string] = ['extract', 'erp:prod', 'hub:prod'];
const legOf = async (runner: QueryRunner, seed: Seed, intf: Intf, type = 'extract') =>
  String((await runner.query('SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = $3', [seed.tenantId, intf.id, type]))[0].id);

function context(seed: Seed, runner: QueryRunner, userId = seed.users.member) {
  return { tenantId: seed.tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager: runner.manager };
}

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-sharing.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { ChangeInterfaceSharingAiMutationOperation } = require('../mutation/operations/change-interface-sharing.ai-mutation-operation');
  const { InterfaceChangesService } = require('../../interface-changes/interface-changes.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), previews: app.get(AiMutationPreviewService),
    operation: app.get(ChangeInterfaceSharingAiMutationOperation, { strict: false }),
    changes: app.get(InterfaceChangesService, { strict: false }), policy: app.get(require('../ai-policy.service').AiPolicyService, { strict: false }),
  };
}

async function ensureConversation(ctx: any) {
  await ctx.manager.query(
    `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'Sharing', 'custom', 'm', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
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

const textOf = (preview: any) => preview.changes.interface_sharing.to as string;
const storedPreview = async (runner: QueryRunner, id: string) => {
  const { AiMutationPreview } = require('../ai-mutation-preview.entity');
  return runner.manager.getRepository(AiMutationPreview).findOneByOrFail({ id });
};
/** What the sharing holds, and the history the assistant wrote. */
const state = async (runner: QueryRunner, seed: Seed) => (await runner.query(
  `SELECT (SELECT json_agg(json_build_array(name, updated_at) ORDER BY id) FROM interface_shared_legs WHERE tenant_id = $1) AS definitions,
          (SELECT json_agg(json_build_array(id, shared_leg_id, data_format) ORDER BY id) FROM interface_legs WHERE tenant_id = $1) AS legs,
          (SELECT json_agg(json_build_array(id, shared_config_id, source_endpoint) ORDER BY id) FROM interface_bindings WHERE tenant_id = $1) AS bindings,
          (SELECT count(*)::int FROM interface_connection_links WHERE tenant_id = $1) AS links,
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

/** A's extract shared with its Prod binding (definition D, configuration K on erp:prod → hub:prod), K linked to a connection; B's extract attached to D. */
async function sharedWorld(harness: Harness, runner: QueryRunner, seed: Seed) {
  const a = await seedInstance(runner, seed, seed.a, 'prod', null, [extract]);
  const ctx = context(seed, runner, seed.users.full);
  const promoted = await screenWrite(harness, ctx, { operation: 'promote_leg', interface_leg_id: await legOf(runner, seed, seed.a), name: 'ERP extract', binding_ids: [a.bindings.extract] });
  const definition = promoted.creates.find((item: any) => item.table === 'interface_shared_legs').id;
  const config = promoted.creates.find((item: any) => item.table === 'interface_shared_configs').id;
  const shared = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-1', 'Shared bus', 'server_to_server') RETURNING id`, [seed.tenantId]);
  await runner.query('INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id) VALUES ($1, $2, $3)', [seed.tenantId, config, shared]);
  await screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, seed.b), shared_leg_id: definition });
  return { definition, config };
}

/** Each gesture end to end, written as the card says and audited with the assistant as source. */
async function testEachGesture(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await seedInstance(runner, seed, seed.a, 'prod', null, [extract]);
    const ctx = context(seed, runner, seed.users.full);
    const approve = async (preview: any, expected: string[][]) => {
      const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(done.status, 'executed', done.error_message);
      assert.deepEqual(await audited(runner, seed, preview.preview_id), expected);
      return done;
    };

    // The screen's name, sent in the command: the card says the name written.
    const promote = await card(harness, ctx, { action: 'promote_leg', interface: seed.a.ref, leg: 'extract' });
    const name = `${seed.apps.erp} → ${seed.apps.hub} · ${seed.a.name}`;
    assert.equal(promote.summary, `Share the Extract leg of ${seed.a.ref} as a half-interface.`);
    assert.equal(textOf(promote), `Leg: Extract.\nNew half-interface: "${name}" (through ${seed.apps.hub}).\n\nIts configurations in the instances stay private, with their own values. No value shown changes.\n\nKad cannot undo this change.`);
    assert.equal((await storedPreview(runner, promote.preview_id)).mutation_input.command.name, name);
    assert.match(harness.operation.presentPreview(await storedPreview(runner, promote.preview_id), 'fr').changes.interface_sharing.to,
      /^Tronçon : Extraction\.\nNouvelle demi-interface : « .+ » \(via .+\)\.\n\nSes configurations dans les instances restent privées/);
    assert.equal((await approve(promote, [['interface_legs', 'update'], ['interface_shared_legs', 'create']])).summary, `Extract leg of ${seed.a.ref} shared as a half-interface.`);
    const [definition] = await runner.query('SELECT id, name FROM interface_shared_legs WHERE tenant_id = $1', [seed.tenantId]);
    assert.equal(definition.name, name);
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id IS NOT NULL', [seed.tenantId]))[0].n, 0, 'bindings stay private');

    // B's extract has another data format: replaced, said before and after; A uses the half-interface.
    await runner.query(`UPDATE interface_legs SET data_format = 'xml' WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`, [seed.tenantId, seed.b.id]);
    await seedInstance(runner, seed, seed.b, 'prod', 'Main', [extract]);
    const attach = await card(harness, ctx, { action: 'attach_leg', interface: seed.b.ref, leg: 'extract', half_interface: name.toUpperCase() });
    assert.equal(textOf(attach), `Leg: Extract.\nHalf-interface: "${name}" (through ${seed.apps.hub}).\n\nValues of the leg replaced by those of the half-interface (the leg's are not kept):\n`
      + `- Data format: XML → JSON\n\nInstances of this interface touched: Prod "Main"\n\nAlso used by: ${seed.a.ref} - ${seed.a.name}\n\n`
      + 'Its configurations in the instances stay private, with their own values.\n\nApproving confirms the changes above.\n\nKad cannot undo this change.');
    await approve(attach, [['interface_legs', 'update']]);
    assert.equal((await runner.query(`SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`, [seed.tenantId, seed.b.id]))[0].shared_leg_id, definition.id);

    // A configuration on erp:prod → hub:prod, linked to a connection; B's binding has its own endpoint and a private link (derived risk).
    const config = await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
      [seed.tenantId, definition.id, seed.deployments['erp:prod'], seed.deployments['hub:prod']]);
    const shared = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-1', 'Shared bus', 'server_to_server') RETURNING id`, [seed.tenantId]);
    await runner.query('INSERT INTO interface_connection_links (tenant_id, shared_config_id, connection_id) VALUES ($1, $2, $3)', [seed.tenantId, config, shared]);
    const own = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode) VALUES ($1, 'CON-9', 'Secret MQ', 'server_to_server', 'derived') RETURNING id`, [seed.tenantId]);
    const [cell] = await runner.query(`SELECT b.id FROM interface_bindings b JOIN interface_legs l ON l.id = b.interface_leg_id WHERE b.tenant_id = $1 AND b.interface_id = $2 AND l.leg_type = 'extract'`, [seed.tenantId, seed.b.id]);
    await runner.query(`UPDATE interface_bindings SET source_endpoint = 'sftp://b' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, cell.id]);
    await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)', [seed.tenantId, cell.id, own]);
    // A private link to a connection the configuration serves too, with notes: removed as well, its notes not kept.
    await runner.query(`INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id, notes) VALUES ($1, $2, $3, 'Port 5672')`, [seed.tenantId, cell.id, shared]);
    const ends = { source: { application: seed.apps.erp }, target: { application: seed.apps.hub } };
    // The server that runs its job is a value it loses too, named.
    const server = await one(runner, `INSERT INTO assets (tenant_id, name, kind, environment) VALUES ($1, 'batch-01', 'vm', 'prod') RETURNING id`, [seed.tenantId]);
    await runner.query('UPDATE interface_bindings SET job_runner_asset_id = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, cell.id, server]);
    const placed = textOf(await card(harness, ctx, { action: 'attach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod', ...ends }));
    assert.ok(placed.includes('- Runs on: batch-01 → none') && placed.includes('Values lost with this replacement: Source endpoint, Runs on.'), placed);
    await runner.query('UPDATE interface_bindings SET job_runner_asset_id = NULL WHERE tenant_id = $1 AND id = $2', [seed.tenantId, cell.id]);
    const replace = await card(harness, ctx, { action: 'attach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod', ...ends });
    assert.equal(textOf(replace), `Instance: Prod "Main" · Leg Extract.\nShared configuration of "${name}": APP-1 - ${seed.apps.erp} · Prod → APP-2 - ${seed.apps.hub} · Prod.\n\n`
      + 'Values in the instance → values of the configuration:\n- Source endpoint: sftp://b → none\n\nValues lost with this replacement: Source endpoint.\n\n'
      + 'Network links of the leg in this instance removed (all its own): 2 (CON-1 - Shared bus, CON-9 - Secret MQ)\n\n'
      + 'Of these, connections the configuration still serves: 1 (CON-1 - Shared bus)\n\nOf these, connections the leg loses: 1 (CON-9 - Secret MQ)\n\n'
      + 'The notes of the removed links are not kept.\n\nNetwork links of the configuration that now serve it: 1 (CON-1 - Shared bus)\n\n'
      + 'Connections left without a link to an interface, back to manual risk: 1\n\nApproving confirms the changes above.\n\nKad cannot undo this change.');
    await approve(replace, [['connections', 'update'], ['interface_bindings', 'update'], ['interface_connection_links', 'delete'], ['interface_connection_links', 'delete']]);
    assert.equal((await runner.query('SELECT risk_mode FROM connections WHERE tenant_id = $1 AND id = $2', [seed.tenantId, own]))[0].risk_mode, 'manual');

    // An empty cell of a QA instance on the Prod configuration: a binding is created, its status and the gap said.
    await seedInstance(runner, seed, seed.a, 'qa', null, []);
    const created = await card(harness, ctx, { action: 'attach_binding', interface: seed.a.ref, leg: 'extract', environment: 'qa',
      source: { ...ends.source, environment: 'prod' }, target: { ...ends.target, environment: 'prod' } });
    assert.match(textOf(created), /^Instance: QA · Leg Extract\.\n.+\n\nThis leg is added to the instance, with the values of this configuration\. Status: Active\.\n\n/);
    assert.match(textOf(created), /\n\nEnvironment gaps: outside the environment of the instance\n\nAlso used by: .+ - Orders .+\n\nApproving confirms/);
    await approve(created, [['interface_bindings', 'create']]);
    assert.equal((await runner.query(`SELECT count(*)::int AS n FROM interface_bindings WHERE tenant_id = $1 AND shared_config_id = $2`, [seed.tenantId, config]))[0].n, 2);
  });
}

/** Two half-interfaces of one name: refused with their middlewares; the middleware tells them apart. Prep-time blockers in their sentence. */
async function testAmbiguityAndBlockers(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const [erp, hub, warehouse] = seed.appIds;
    for (const middleware of [hub, warehouse]) {
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
        VALUES ($1, 'Feed', 'extract', $2, $3, 'schedule', 'batch', 'json')`, [seed.tenantId, erp, middleware]);
    }
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'attach_leg', interface: seed.a.ref, leg: 'extract', half_interface: 'feed' }),
      `"feed" names 2 half-interfaces: through ${seed.apps.hub} (APP-2); through ${seed.apps.warehouse} (APP-3). Ask the person which one, then name its middleware (middleware); nothing was prepared.`);
    const picked = await card(harness, ctx, { action: 'attach_leg', interface: seed.a.ref, leg: 'extract', half_interface: 'Feed', middleware: seed.apps.hub });
    assert.match(textOf(picked), new RegExp(`Half-interface: "Feed" \\(through ${seed.apps.hub}\\)\\.\\n\\nThe leg already has the values of the half-interface\\.\\n\\nThis interface has no instance yet\\.`));
    // The other one: its middleware is not declared on the interface, refused at the card in its sentence.
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'attach_leg', interface: seed.a.ref, leg: 'extract', half_interface: 'Feed', middleware: seed.apps.warehouse }),
      'This change cannot be made. The middleware of the half-interface is not declared on this interface.');
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'attach_binding', interface: seed.a.ref, leg: 'extract', environment: 'prod',
      source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }), `The extract leg of ${seed.a.ref} - ${seed.a.name} does not use a half-interface: share it or attach it to one first.`);
    await screenWrite(harness, ctx, { operation: 'promote_leg', interface_leg_id: await legOf(runner, seed, seed.a), name: 'Mine' });
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'promote_leg', interface: seed.a.ref, leg: 'extract', name: 'Again' }),
      'This change cannot be made. This leg already uses a half-interface.');
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.b.id, warehouse]);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'promote_leg', interface: seed.b.ref, leg: 'load' }),
      `${seed.b.ref} - ${seed.b.name} declares 2 middlewares and no instance of this leg tells which one: give the half-interface a name.`);
    // Two half-interfaces of one name through one middleware for this leg: only the Instances tab tells them apart (no list said twice).
    for (let i = 0; i < 2; i++) {
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
        VALUES ($1, 'Twin', 'extract', $2, $3, 'schedule', 'batch', 'json')`, [seed.tenantId, erp, hub]);
    }
    for (const middleware of [undefined, seed.apps.hub]) {
      await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'Twin', ...(middleware ? { middleware } : {}) }),
        `"Twin" names 2 half-interfaces through ${seed.apps.hub} (APP-2) for this leg, which only the Instances tab of the interface tells apart: the leg is attached there; nothing was prepared.`);
    }
    // Two middlewares of one name: the name no longer tells the two "Feed" apart, their references do.
    await runner.query('UPDATE applications SET name = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, warehouse, seed.apps.hub]);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'Feed', middleware: seed.apps.hub }),
      `"Feed" names 2 half-interfaces: through ${seed.apps.hub} (APP-2); through ${seed.apps.hub} (APP-3). Ask the person which one, then name its middleware (middleware), by its reference since the name is shared; nothing was prepared.`);
    const byReference = await harness.tools.execute(ctx, TOOL, { action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'Feed', middleware: 'APP-2' })
      .then(() => '', (error: Error) => error.message);
    assert.doesNotMatch(byReference, /names 2 half-interfaces/);
    await runner.query('UPDATE applications SET name = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, warehouse, seed.apps.warehouse]);
    // A half-interface of the name, but of another type: it does not fit the leg.
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'attach_leg', interface: seed.c.ref, leg: 'load', half_interface: 'Twin' }),
      'No half-interface named "Twin" fits the load leg of this interface.');
  });
}

/**
 * The middleware of a new half-interface is the one the command takes: the relay of the leg's bindings, even when the
 * interface declares two. Said on the card, written so; a binding moved to the other middleware before the approval refuses.
 */
async function testPromoteMiddleware(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const hub2 = await one(runner, 'INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, true) RETURNING id', [seed.tenantId, `Hub2 ${tag()}`]);
    const [{ name: hub2Name }] = await runner.query('SELECT name FROM applications WHERE tenant_id = $1 AND id = $2', [seed.tenantId, hub2]);
    seed.deployments['hub2:prod'] = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [seed.tenantId, hub2]);
    for (const intf of [seed.a, seed.b]) {
      await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [seed.tenantId, intf.id, hub2]);
    }
    await seedInstance(runner, seed, seed.a, 'prod', null, [['extract', 'erp:prod', 'hub2:prod']]);
    const ctx = context(seed, runner);
    const proposed = await card(harness, ctx, { action: 'promote_leg', interface: seed.a.ref, leg: 'extract' });
    assert.equal(textOf(proposed).split('\n')[1], `New half-interface: "${seed.apps.erp} → ${hub2Name} · ${seed.a.name}" (through ${hub2Name}).`);
    const named = await card(harness, ctx, { action: 'promote_leg', interface: seed.a.ref, leg: 'extract', name: 'Shared feed' });
    assert.equal(textOf(named).split('\n')[1], `New half-interface: "Shared feed" (through ${hub2Name}).`);
    assert.equal((await harness.previews.executePreview(ctx, named.preview_id)).status, 'executed');
    const [written] = await runner.query(`SELECT middleware_application_id::text AS id FROM interface_shared_legs WHERE tenant_id = $1 AND name = 'Shared feed'`, [seed.tenantId]);
    assert.equal(written.id, hub2, 'the card named the middleware the command wrote');

    // B's binding goes through Hub at the card, through Hub2 at the approval: refused, nothing written.
    const { bindings } = await seedInstance(runner, seed, seed.b, 'prod', null, [extract]);
    const before = await card(harness, ctx, { action: 'promote_leg', interface: seed.b.ref, leg: 'extract', name: 'B feed' });
    assert.equal(textOf(before).split('\n')[1], `New half-interface: "B feed" (through ${seed.apps.hub}).`);
    await screenWrite(harness, ctx, { operation: 'update_binding', interface_binding_id: bindings.extract, target_instance_id: seed.deployments['hub2:prod'] });
    const kept = await state(runner, seed);
    const failed = await harness.previews.executePreview(ctx, before.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), kept);
  });
}

/** Every change between the card and its approval refuses without writing or auditing. */
async function testDriftBetweenCardAndApproval(harness: Harness) {
  type Drift = (runner: QueryRunner, seed: Seed, ctx: any, world: { definition: string; config: string }) => Promise<unknown>;
  const cases: Array<[string, (seed: Seed) => Record<string, unknown>, Drift]> = [
    ['leg promoted elsewhere', (seed) => ({ action: 'promote_leg', interface: seed.c.ref, leg: 'extract', name: 'C feed' }),
      async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'promote_leg', interface_leg_id: await legOf(runner, seed, seed.c), name: 'Other' })],
    ['leg attached elsewhere', (seed) => ({ action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'ERP extract' }),
      async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, seed.c),
        shared_leg_id: String((await runner.query(`SELECT id FROM interface_shared_legs WHERE tenant_id = $1 AND name = 'Spare'`, [seed.tenantId]))[0].id) })],
    ['half-interface renamed', (seed) => ({ action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'ERP extract' }),
      (runner, seed, _ctx, world) => runner.query(`UPDATE interface_shared_legs SET name = 'Renamed', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, world.definition])],
    ['half-interface deleted', (seed) => ({ action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'Spare' }),
      (runner, seed) => runner.query(`DELETE FROM interface_shared_legs WHERE tenant_id = $1 AND name = 'Spare'`, [seed.tenantId])],
    ['configuration changed', (seed) => ({ action: 'attach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod', source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }),
      (runner, seed, _ctx, world) => runner.query(`UPDATE interface_shared_configs SET source_endpoint = 'sftp://new', updated_at = now() WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, world.config])],
    ['binding removed', (seed) => ({ action: 'attach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod', source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }),
      (runner, seed) => runner.query(`DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2 AND shared_config_id IS NULL`, [seed.tenantId, seed.b.id])],
    ['another interface attached', (seed) => ({ action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'ERP extract' }),
      async (runner, seed, ctx, world) => {
        const other = await seedIntf(runner, seed.tenantId, seed.appIds, `Late ${tag()}`);
        await screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, other), shared_leg_id: world.definition });
      }],
    ['another binding attached to the configuration', (seed) => ({ action: 'attach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod', source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }),
      async (runner, seed, ctx, world) => {
        await screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, seed.c), shared_leg_id: world.definition });
        const { bindings } = await seedInstance(runner, seed, seed.c, 'prod', null, [extract]);
        await screenWrite(harness, ctx, { operation: 'attach_binding', interface_binding_id: bindings.extract, shared_config_id: world.config });
      }],
  ];
  for (const [what, input, drift] of cases) {
    await withSeed(harness, async (runner, seed) => {
      const world = await sharedWorld(harness, runner, seed);
      await runner.query(`INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type, integration_pattern, data_format)
        VALUES ($1, 'Spare', 'extract', $2, $3, 'schedule', 'batch', 'json')`, [seed.tenantId, seed.appIds[0], seed.appIds[1]]);
      await seedInstance(runner, seed, seed.b, 'prod', 'Main', [extract]);
      const ctx = context(seed, runner, seed.users.full);
      const preview = await card(harness, ctx, input(seed));
      await drift(runner, seed, context(seed, runner, seed.users.full), world);
      const before = await state(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed', what);
      assert.ok(failed.error_message === STALE || failed.error_message.startsWith(REFUSED), `${what}: ${failed.error_message}`);
      assert.ok(!/INTERFACE_|[0-9a-f]{8}-[0-9a-f]{4}/.test(failed.error_message), 'no code, no id');
      if (what === 'binding removed') assert.equal(failed.error_message, `${REFUSED} This leg is no longer in the instance: prepare the card again.`);
      assert.deepEqual(await state(runner, seed), before, `${what}: nothing written nor audited`);
    });
  }
  // Two cards on the same leg: the second, approved after the first, refuses.
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const first = await card(harness, ctx, { action: 'promote_leg', interface: seed.a.ref, leg: 'extract' });
    const second = await card(harness, ctx, { action: 'promote_leg', interface: seed.a.ref, leg: 'extract', name: 'Twin' });
    assert.equal((await harness.previews.executePreview(ctx, first.preview_id)).status, 'executed');
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(ctx, second.preview_id) as any;
    assert.equal(failed.status, 'failed');
    assert.ok(failed.error_message === STALE || failed.error_message === `${REFUSED} This leg already uses a half-interface.`, failed.error_message);
    assert.deepEqual(await state(runner, seed), before);
  });
}

function assertHidden(shown: any) {
  assert.doesNotMatch(JSON.stringify(shown), /Secret MQ|Shared bus|CON-1|CON-9|ERP extract|INT-\d/);
  assert.deepEqual(shown.actions, []);
  assert.equal(shown.requires_confirmation, false);
  assert.deepEqual(shown.target, { entity_type: 'interfaces', entity_id: null, ref: null, title: null });
  assert.deepEqual(shown.changes, {});
  assert.match(shown.summary, /no longer have access/);
}

/** Reading old cards is independent of approving them. No per-card access lookups, no change to the original. */
async function testCardHistory(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await sharedWorld(harness, runner, seed);
    const ctx = context(seed, runner, seed.users.full);
    const history = () => harness.previews.listConversationPreviews(ctx, ctx.conversationId);
    const queries = async () => {
      const query = runner.query.bind(runner);
      let count = 0;
      (runner as any).query = (...args: any[]) => { ++count; return (query as any)(...args); };
      try { await history(); } finally { (runner as any).query = query; }
      return count;
    };
    const input = { action: 'detach_binding', interface: seed.a.ref, leg: 'extract', environment: 'prod' };
    const first = await card(harness, ctx, input);
    const secondInput = { action: 'detach_leg', interface: seed.a.ref, leg: 'extract' };
    const before = (await storedPreview(runner, first.preview_id)).current_values;
    await history();
    const one = await queries();
    const second = await card(harness, ctx, secondInput);
    assert.equal(await queries(), one);
    const kept = await card(harness, ctx, { action: 'promote_leg', interface: seed.c.ref, leg: 'extract' });
    const revoke = () => runner.query("DELETE FROM role_permissions WHERE tenant_id = $1 AND role_id = $2 AND resource = 'infrastructure'",
      [seed.tenantId, seed.roles.full]);
    await revoke();
    const masked = await history();
    assertHidden(masked.find((shown: any) => shown.preview_id === first.preview_id));
    assert.deepEqual(masked.find((shown: any) => shown.preview_id === kept.preview_id), kept, 'no connection named');
    assert.deepEqual((await storedPreview(runner, first.preview_id)).current_values, before);
    for (const [locale, word] of [['fr', 'accès'], ['de', 'Zugriff'], ['es', 'acceso'], ['en', 'access']]) {
      await runner.query('UPDATE users SET locale = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, ctx.userId, locale]);
      const shown = await harness.previews.listConversationPreviews({ ...ctx }, ctx.conversationId);
      assert.ok(shown.find((item: any) => item.preview_id === first.preview_id).summary.includes(word));
    }
    await runner.query("INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1,$2,'infrastructure','reader')",
      [seed.tenantId, seed.roles.full]);
    assert.deepEqual((await history()).find((shown: any) => shown.preview_id === first.preview_id), first);
    assert.equal((await card(harness, ctx, input)).preview_id, first.preview_id);
    await revoke();
    const denied = await harness.previews.rejectPreview(ctx, first.preview_id);
    assert.equal(denied.status, 'rejected');
    assertHidden(denied);
    assertHidden(await harness.previews.executePreview(ctx, first.preview_id));
    await runner.query("UPDATE ai_mutation_previews SET expires_at = now() - interval '1 minute' WHERE tenant_id = $1 AND id = $2",
      [seed.tenantId, second.preview_id]);
    const batch = await harness.previews.executePreviews(ctx, [second.preview_id, first.preview_id]);
    assert.deepEqual(batch.map((shown: any) => shown.status), ['expired', 'rejected']);
    for (const shown of batch) assertHidden(shown);
    for (const shown of await harness.previews.rejectPreviews(ctx, [first.preview_id, second.preview_id])) assertHidden(shown);

    // Rebuilding a previous approval cannot reveal a connection count after revocation.
    await runner.query("UPDATE ai_mutation_previews SET status = 'executed' WHERE tenant_id = $1 AND id = $2", [seed.tenantId, first.preview_id]);
    await rejects(() => harness.previews.createPreview(ctx, TOOL, input), 'You do not have the rights for this action.');
  });
}

/** Profiles: reader, restricted Business Contributor, another tenant, right lost; without Companies or Infrastructure no name leaves. */
async function testRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await sharedWorld(harness, runner, seed);
    const input = { action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'ERP extract' };
    const detaching = [{ action: 'promote_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod' },
      { action: 'detach_binding', interface: seed.a.ref, leg: 'extract', environment: 'prod' }, { action: 'detach_leg', interface: seed.a.ref, leg: 'extract' }];
    // Neither a card nor a name: the reader by the policy, the restricted contributor by the commands' author check, before any name is read.
    for (const [user, refusal] of [[seed.users.reader, /^You need the right to /], [seed.users.contributor, 'You do not have the rights for this action.']] as const) {
      const ctx = context(seed, runner, user);
      await ensureConversation(ctx);
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'not offered');
      for (const each of [input, ...detaching]) {
        const message = await rejects(() => harness.previews.createPreview(ctx, TOOL, each), refusal);
        assert.ok(!message.includes(seed.a.name) && !message.includes('ERP extract'));
      }
    }
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, interface: seed.otherRef }), /^No interfaces found matching/);
    const preview = await card(harness, ctx, input);
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.member]);
    await rejects(() => harness.previews.executePreview(ctx, preview.preview_id), /^You need the right to /);
    assert.equal((await runner.query(`SELECT shared_leg_id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`, [seed.tenantId, seed.c.id]))[0].shared_leg_id, null);
  });
  await withSeed(harness, async (runner, seed) => {
    await sharedWorld(harness, runner, seed);
    const acme = `Acme Secret ${tag()}`;
    const company = await one(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Paris') RETURNING id`, [seed.tenantId, acme]);
    const { bindings } = await seedInstance(runner, seed, seed.b, 'prod', 'Main', [extract]);
    const secret = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-9', 'Secret MQ', 'server_to_server') RETURNING id`, [seed.tenantId]);
    await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)', [seed.tenantId, bindings.extract, secret]);
    const input = { action: 'attach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod', source: { application: seed.apps.erp }, target: { application: seed.apps.hub } };
    const member = context(seed, runner);
    await rejects(() => card(harness, member, input), 'You do not have the rights for this action.');
    const detachBinding = { action: 'detach_binding', interface: seed.a.ref, leg: 'extract', environment: 'prod' };
    const detachLeg = { action: 'detach_leg', interface: seed.a.ref, leg: 'extract' };
    for (const command of [detachBinding, detachLeg]) {
      await rejects(() => card(harness, member, command), 'You do not have the rights for this action.');
    }
    // The Infrastructure right lost between a card that names connections and its approval.
    const full = context(seed, runner, seed.users.full);
    const named = await card(harness, full, input);
    assert.match(textOf(named), /removed \(all its own\): 1 \(CON-9 - Secret MQ\)/);
    const namedLeg = await card(harness, full, detachLeg);
    const namedDetach = await card(harness, full, detachBinding);
    assert.match(textOf(namedDetach), /notes included: 1 \(CON-1 - Shared bus\)/);
    await runner.query(`DELETE FROM role_permissions WHERE tenant_id = $1 AND role_id = $2 AND resource = 'infrastructure'`, [seed.tenantId, seed.roles.full]);
    // The person still reads Infrastructure, but only through Business Contributor. Cross reads forbid names.
    await runner.query("INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, 'infrastructure', 'reader')",
      [seed.tenantId, seed.roles.contributor]);
    await runner.query('INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1,$2,$3,false)',
      [seed.tenantId, seed.users.full, seed.roles.contributor]);
    assert.equal(await harness.policy.canReadEntityType(full, 'connections', runner.manager), true);
    const history = () => harness.previews.listConversationPreviews(full, full.conversationId);
    const hiddenCards = await history();
    assert.equal(hiddenCards.length, 3);
    for (const shown of hiddenCards) assertHidden(shown);
    await rejects(() => card(harness, context(seed, runner, seed.users.full), input), 'You do not have the rights for this action.');
    const before = await state(runner, seed);
    for (const preview of [named, namedDetach, namedLeg]) {
      const failed = await harness.previews.executePreview(full, preview.preview_id) as any;
      assert.deepEqual([failed.status, failed.error_message], ['failed', READ_RIGHT]);
      assert.doesNotMatch(JSON.stringify(failed), /Shared bus|Secret MQ/);
    }
    assert.deepEqual(await state(runner, seed), before);
    // Two Prod deployments of ERP told apart only by a company: the member is refused without its name.
    const europe = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [seed.tenantId, seed.appIds[0]]);
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.appIds[0], company]);
    await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [seed.tenantId, seed.appIds[0], europe, company]);
    const refusal = await rejects(() => harness.tools.execute(member, TOOL, input), /told apart only by the companies they serve, which this person does not read: nothing was prepared\./);
    assert.ok(!refusal.includes(acme));
  });
}

/** A coded refusal of the commands at the approval is a sentence of its own, in the person's language; never the server's words. */
async function testCodedRefusals(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const apply = harness.changes.apply;
    try {
      for (const [code, said] of [
        ['INTERFACE_SHARING_LEG_SHARED', `${REFUSED} This leg already uses a half-interface.`],
        ['INTERFACE_SHARED_LEG_NOT_FOUND', `${REFUSED} The half-interface no longer exists: prepare the card again.`],
        ['INTERFACE_SHARED_CONFIG_NOT_FOUND', `${REFUSED} The shared configuration no longer exists: prepare the card again.`],
        ['INTERFACE_LEG_NOT_FOUND', `${REFUSED} The leg no longer exists: prepare the card again.`],
        ['INTERFACE_SHARING_CELL_MIDDLEWARE', `${REFUSED} A configuration of this leg uses another middleware than the half-interface.`],
        ['INTERFACE_SOMETHING_NEW', REFUSED],
      ]) {
        const next = await card(harness, ctx, { action: 'promote_leg', interface: seed.a.ref, leg: 'extract' });
        harness.changes.apply = async () => { throw new BadRequestException({ code, message: 'Server words Acme Secret' }); };
        const refused = await harness.previews.executePreview(ctx, next.preview_id) as any;
        assert.deepEqual([refused.status, refused.error_message], ['failed', said]);
        if (code === 'INTERFACE_SHARED_LEG_NOT_FOUND') {
          assert.equal(harness.operation.presentPreview(await storedPreview(runner, next.preview_id), 'fr').errorMessage,
            "L'interface ne permet plus cette modification : rien n'a été modifié. La demi-interface n'existe plus : préparez de nouveau la carte.");
        }
        harness.changes.apply = apply;
      }
    } finally {
      harness.changes.apply = apply;
    }
  });
}

/**
 * Making a binding, then a leg, independent: each card says what the command writes (the values kept as own, the network
 * links of the configuration copied with their notes, the configuration or half-interface that stays, used by others or
 * left without usage), the write is that, audited with the assistant as source. A private binding or leg is refused.
 */
async function testDetach(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const world = await sharedWorld(harness, runner, seed);
    await runner.query(`UPDATE interface_shared_configs SET source_endpoint = 'sftp://k' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, world.config]);
    await runner.query(`UPDATE interface_connection_links SET notes = 'Port 5672' WHERE tenant_id = $1 AND shared_config_id = $2`, [seed.tenantId, world.config]);
    const b = await seedInstance(runner, seed, seed.b, 'prod', 'Main', [extract]);
    const ctx = context(seed, runner, seed.users.full);
    await screenWrite(harness, ctx, { operation: 'attach_binding', interface_binding_id: b.bindings.extract, shared_config_id: world.config });
    const approve = async (preview: any, expected: string[][]) => {
      const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(done.status, 'executed', done.error_message);
      assert.deepEqual(await audited(runner, seed, preview.preview_id), expected);
    };

    const binding = await card(harness, ctx, { action: 'detach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod' });
    assert.equal(binding.summary, `Make the Extract leg of the instance Prod "Main" of ${seed.b.ref} independent.`);
    assert.equal(textOf(binding), `Instance: Prod "Main" · Leg Extract.\nShared configuration of "ERP extract": APP-1 - ${seed.apps.erp} · Prod → APP-2 - ${seed.apps.hub} · Prod.\n\n`
      + 'The leg leaves the shared configuration in this instance and keeps its values as its own:\n- Source endpoint: sftp://k\n- Status: Active\n\n'
      + 'Network links of the configuration copied to the leg as its own, notes included: 1 (CON-1 - Shared bus)\n\n'
      + '- Shared configurations that lose a usage (kept): ERP extract (Prod, 1 usage left)\n\n'
      + `Still used by: ${seed.a.ref} - ${seed.a.name}\n\nKad cannot undo this change.`);
    await approve(binding, [['interface_bindings', 'update'], ['interface_connection_links', 'create']]);
    const [kept] = await runner.query('SELECT shared_config_id, source_endpoint, status FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [seed.tenantId, b.bindings.extract]);
    assert.deepEqual([kept.shared_config_id, kept.source_endpoint, kept.status], [null, 'sftp://k', 'active']);
    assert.deepEqual((await runner.query('SELECT notes FROM interface_connection_links WHERE tenant_id = $1 AND interface_binding_id = $2', [seed.tenantId, b.bindings.extract]))
      .map((row: any) => row.notes), ['Port 5672']);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'detach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod' }),
      'This change cannot be made. This leg does not use a shared configuration.');

    // A's leg: its values kept, its Prod binding leaves the configuration (left without usage, kept); B still uses the half-interface.
    const leg = await card(harness, ctx, { action: 'detach_leg', interface: seed.a.ref, leg: 'extract' });
    assert.match(textOf(leg), new RegExp(`^Leg: Extract\\.\\nHalf-interface: "ERP extract" \\(through ${seed.apps.hub}\\)\\.\\n\\n`
      + 'The leg leaves the half-interface and keeps its current values as its own:\\n- Trigger type: .+\\n- Integration pattern: .+\\n- Data format: JSON\\n\\n'
      + 'Instances where this leg leaves its shared configuration and keeps its values:\\n'
      + `- Prod: APP-1 - ${seed.apps.erp} · Prod → APP-2 - ${seed.apps.hub} · Prod \\(Status: Active; 1 network link copied: CON-1 - Shared bus\\)\\n\\n`
      + 'Network links copied to these instances as their own, notes included: 1\\n\\n'
      + '- Shared configurations left without usage \\(kept\\): ERP extract \\(Prod\\)\\n\\n'
      + `Still used by: ${seed.b.ref} - ${seed.b.name}\\n\\nKad cannot undo this change\\.$`));
    await approve(leg, [['interface_bindings', 'update'], ['interface_connection_links', 'create'], ['interface_legs', 'update']]);
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_shared_configs WHERE tenant_id = $1', [seed.tenantId]))[0].n, 1, 'the configuration is kept');

    // B's leg: no binding left on a configuration; the half-interface is left without interface, kept.
    const last = await card(harness, ctx, { action: 'detach_leg', interface: seed.b.ref, leg: 'extract' });
    assert.match(textOf(last), /\n\nThis leg uses no shared configuration in any instance\.\n\n- Half-interfaces left without interface \(kept\): ERP extract\n\nKad cannot undo this change\.$/);
    await approve(last, [['interface_legs', 'update']]);
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_shared_legs WHERE tenant_id = $1', [seed.tenantId]))[0].n, 1, 'the half-interface is kept');
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'detach_leg', interface: seed.b.ref, leg: 'extract' }),
      `The extract leg of ${seed.b.ref} - ${seed.b.name} does not use a half-interface: it is already independent.`);
    // The flow tool still refuses a binding on a shared configuration or leg.
    const c = await seedInstance(runner, seed, seed.c, 'prod', null, [extract]);
    await screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, seed, seed.c), shared_leg_id: world.definition });
    await screenWrite(harness, ctx, { operation: 'attach_binding', interface_binding_id: c.bindings.extract, shared_config_id: world.config });
    await rejects(() => harness.tools.execute(ctx, 'change_interface_instances', { action: 'delete_binding', interface: seed.c.ref, environment: 'prod', leg: 'extract' }),
      /uses a shared configuration or a shared leg: it is changed on the Instances tab/);
  });
}

/** Every change between a detach card and its approval refuses without writing or auditing; a binding of two unnamed instances is designated by its title. */
/** Two instances whose names differ by case only are told apart by the exact name; two of the same name refer to the Instances tab. */
async function testInstanceNames(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const world = await sharedWorld(harness, runner, seed);
    const ctx = context(seed, runner, seed.users.full);
    await ensureConversation(ctx);
    // The older unique key allows one binding of a leg per environment: the others bind the load.
    const { bindings } = await seedInstance(runner, seed, seed.b, 'prod', 'Main', [extract]);
    await screenWrite(harness, ctx, { operation: 'attach_binding', interface_binding_id: bindings.extract, shared_config_id: world.config });
    await seedInstance(runner, seed, seed.b, 'prod', 'main', [['load', 'hub:prod', 'warehouse:prod']]);
    const input = { action: 'detach_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod' };
    assert.match(textOf(await card(harness, ctx, { ...input, instance: 'Main' })), /^Instance: Prod "Main" · Leg Extract\./);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, instance: 'main' }), 'This instance has no extract leg.');
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, instance: 'MAIN' }),
      / in prod has 2 instances \(("Main", "main"|"main", "Main")\): say which one by its exact name\.$/);
    await runner.query(`UPDATE interface_instances SET name = 'Main ' WHERE tenant_id = $1 AND interface_id = $2 AND name = 'main'`, [seed.tenantId, seed.b.id]);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, instance: 'Main' }),
      `${seed.b.ref} - ${seed.b.name} in prod has 2 instances named "Main": rename one on the Instances tab of the interface; nothing was prepared.`);
  });
}

async function testDetachDrift(harness: Harness) {
  type Drift = (runner: QueryRunner, seed: Seed, ctx: any, world: { definition: string; config: string }) => Promise<unknown>;
  const binding = (seed: Seed) => ({ action: 'detach_binding', interface: seed.a.ref, leg: 'extract', environment: 'prod' });
  const leg = (seed: Seed) => ({ action: 'detach_leg', interface: seed.a.ref, leg: 'extract' });
  const cases: Array<[string, (seed: Seed) => Record<string, unknown>, Drift]> = [
    ['configuration changed for all', binding, (_runner, _seed, ctx, world) => screenWrite(harness, ctx, { operation: 'update_shared_config', shared_config_id: world.config, source_endpoint: 'sftp://new' })],
    ['half-interface changed for all', leg, (_runner, _seed, ctx, world) => screenWrite(harness, ctx, { operation: 'update_shared_leg', shared_leg_id: world.definition, data_format: 'xml' })],
    ['half-interface renamed', binding, (_runner, _seed, ctx, world) => screenWrite(harness, ctx, { operation: 'update_shared_leg', shared_leg_id: world.definition, name: 'Renamed' })],
    ['link added to the configuration', leg, async (runner, seed, ctx, world) => screenWrite(harness, ctx, { operation: 'create_shared_link', shared_config_id: world.config,
      connection_id: await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology) VALUES ($1, 'CON-2', 'Late bus', 'server_to_server') RETURNING id`, [seed.tenantId]) })],
    ['link removed from the configuration', binding, async (runner, seed, ctx, world) => screenWrite(harness, ctx, { operation: 'delete_shared_link',
      interface_connection_link_id: String((await runner.query('SELECT id FROM interface_connection_links WHERE tenant_id = $1 AND shared_config_id = $2', [seed.tenantId, world.config]))[0].id) })],
    ['binding already detached', binding, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'detach_binding',
      interface_binding_id: String((await runner.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_id = $2', [seed.tenantId, seed.a.id]))[0].id) })],
    ['another interface detached', leg, async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'detach_leg', interface_leg_id: await legOf(runner, seed, seed.b) })],
    ['another interface attached', binding, async (runner, seed, ctx, world) => {
      const { bindings } = await seedInstance(runner, seed, seed.b, 'qa', null, [extract]);
      await screenWrite(harness, ctx, { operation: 'attach_binding', interface_binding_id: bindings.extract, shared_config_id: world.config });
    }],
    ['instance deleted', binding, (runner, seed) => runner.query('DELETE FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2', [seed.tenantId, seed.a.id])],
    // What only the tool's own reading catches (the server's fingerprint holds no name): the card is stale.
    ['connection renamed', binding, (runner, seed) => runner.query(`UPDATE connections SET name = 'Renamed bus' WHERE tenant_id = $1 AND connection_reference = 'CON-1'`, [seed.tenantId])],
    ['middleware renamed', leg, (runner, seed) => runner.query(`UPDATE applications SET name = 'Renamed hub' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.appIds[1]])],
  ];
  const toolOnly = new Set(['connection renamed', 'middleware renamed']);
  for (const [what, input, drift] of cases) {
    await withSeed(harness, async (runner, seed) => {
      const world = await sharedWorld(harness, runner, seed);
      const ctx = context(seed, runner, seed.users.full);
      const preview = await card(harness, ctx, input(seed));
      await drift(runner, seed, ctx, world);
      const before = await state(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed', what);
      assert.ok(failed.error_message === STALE || failed.error_message.startsWith(REFUSED), `${what}: ${failed.error_message}`);
      assert.ok(!/INTERFACE_|[0-9a-f]{8}-[0-9a-f]{4}/.test(failed.error_message), 'no code, no id');
      if (what === 'instance deleted') assert.equal(failed.error_message, `${REFUSED} This leg is no longer in the instance: prepare the card again.`);
      if (toolOnly.has(what)) assert.equal(failed.error_message, STALE, what);
      assert.deepEqual(await state(runner, seed), before, `${what}: nothing written nor audited`);
    });
  }
  // Two unnamed Prod instances of A: the binding is designated by the instance's title, never chosen.
  await withSeed(harness, async (runner, seed) => {
    await sharedWorld(harness, runner, seed);
    // The older unique key allows one binding of a leg per environment: the second instance binds the load.
    const second = await seedInstance(runner, seed, seed.a, 'prod', null, [['load', 'hub:prod', 'warehouse:prod']]);
    const ctx = context(seed, runner, seed.users.full);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, binding(seed)), / in prod has 2 instances \("No name 1", "No name 2"\): say which one by its name or title\.$/);
    // Both bound and unnamed: the tab orders them by id.
    const ids = (await runner.query('SELECT id::text AS id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 ORDER BY id', [seed.tenantId, seed.a.id])).map((row: any) => row.id);
    const rank = ids.findIndex((id: string) => id !== second.instanceId) + 1;
    assert.match(textOf(await card(harness, ctx, { ...binding(seed), instance: `No name ${rank}` })), new RegExp(`^Instance: Prod \\(No name ${rank}\\) · Leg Extract\\.`));
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...binding(seed), instance: `No name ${3 - rank}` }), 'This instance has no extract leg.');
  });
}

async function testPromoteBinding(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const { tenantId } = seed;
    const { config, definition } = await sharedWorld(harness, runner, seed);
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    const [tool] = harness.tools.toToolJsonSchemas((await harness.tools.listAvailableTools(ctx)).filter((item: any) => item.name === TOOL));
    assert.ok(tool.parameters.properties.action.enum.includes('promote_binding'));
    const input = { action: 'promote_binding', interface: seed.b.ref, leg: 'extract', environment: 'prod' };
    const north = await seedInstance(runner, seed, seed.b, 'prod', 'North', [extract]);
    const south = await seedInstance(runner, seed, seed.b, 'prod', 'South', [extract]);
    await seedInstance(runner, seed, seed.b, 'qa', 'Empty', [['load', 'hub:prod', 'warehouse:prod']]);
    await rejects(() => harness.tools.execute(ctx, TOOL, input), /North.*South/);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, environment: 'qa' }), /has no extract leg/);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, source: { application: seed.apps.erp } }), /does not take source/);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, interface: seed.a.ref }), /This change cannot be made/);
    await rejects(() => harness.tools.execute(ctx, TOOL, { ...input, interface: seed.c.ref }), /does not use a half-interface/);
    const promote = { ...input, instance: 'North' };
    const secret = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology)
      VALUES ($1, 'CON-9', 'Secret MQ', 'server_to_server') RETURNING id`, [tenantId]);
    const link = await one(runner, `INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id, notes)
      VALUES ($1,$2,$3,'Quiet night') RETURNING id`, [tenantId, north.bindings.extract, secret]);
    await runner.query("UPDATE interface_bindings SET source_endpoint = 'sftp://in' WHERE tenant_id = $1 AND id = $2", [tenantId, north.bindings.extract]);
    const before = await state(runner, seed);
    await rejects(() => card(harness, ctx, promote), 'You do not have the rights for this action.');
    await runner.query("INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1,$2,'infrastructure','reader')", [tenantId, seed.roles.member]);
    const reviewed = await card(harness, ctx, promote);
    const stored = await storedPreview(runner, reviewed.preview_id);
    assert.deepEqual(stored.mutation_input.command, { operation: 'promote_binding', interface_binding_id: north.bindings.extract });
    assert.match(textOf(reviewed), /Network links moved with their notes: 1/);
    assert.match(textOf(reviewed), /deployments, values and status/);
    for (const [language, phrase] of [['en', 'new shared configuration'], ['fr', 'nouvelle configuration partagée'],
      ['de', 'neue gemeinsame Konfiguration'], ['es', 'nueva configuración compartida']]) {
      const shown = harness.operation.presentPreview(stored, language);
      assert.ok(textOf(shown).includes(phrase));
      assert.ok(textOf(shown).includes('ERP extract') && shown.summary.includes(seed.b.ref) && shown.summary.includes('North'));
      assert.doesNotMatch(JSON.stringify(shown), /Secret MQ|CON-9|Quiet night|South|Shared bus/);
    }
    const full = await card(harness, context(seed, runner, seed.users.full), promote);
    assert.doesNotMatch(JSON.stringify((await storedPreview(runner, full.preview_id)).current_values), /Secret MQ|CON-9|Quiet night/);
    assert.deepEqual(await state(runner, seed), before);
    await runner.query("UPDATE interface_connection_links SET notes = 'Another night' WHERE tenant_id = $1 AND id = $2", [tenantId, link]);
    const stale = await harness.previews.executePreview(ctx, reviewed.preview_id);
    assert.deepEqual([stale.status, stale.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), before);
    const next = await card(harness, ctx, promote);
    const done = await harness.previews.executePreview(ctx, next.preview_id);
    assert.equal(done.status, 'executed', done.error_message);
    assert.deepEqual(await audited(runner, seed, next.preview_id), [
      ['interface_bindings', 'update'], ['interface_connection_links', 'update'], ['interface_shared_configs', 'create']]);
    const [row] = await runner.query(`SELECT c.id, c.shared_leg_id, c.source_endpoint, c.status, b.interface_instance_id, l.notes
      FROM interface_bindings b JOIN interface_shared_configs c ON c.tenant_id = b.tenant_id AND c.id = b.shared_config_id
      JOIN interface_connection_links l ON l.tenant_id = b.tenant_id AND l.shared_config_id = c.id
      WHERE b.tenant_id = $1 AND b.id = $2 AND l.id = $3 AND l.interface_binding_id IS NULL`, [tenantId, north.bindings.extract, link]);
    assert.notEqual(row.id, config);
    assert.deepEqual(row, { id: row.id, shared_leg_id: definition, source_endpoint: 'sftp://in', status: 'active', interface_instance_id: north.instanceId, notes: 'Another night' });
    assert.deepEqual(await runner.query('SELECT shared_config_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2',
      [tenantId, south.bindings.extract]), [{ shared_config_id: null }]);
  });
}

/** The other interfaces named in the order of their reference's number (INT-2 before INT-10). */
async function testOthersOrder(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    await sharedWorld(harness, runner, seed);
    await runner.query(`UPDATE interfaces SET interface_reference = 'INT-10' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.a.id]);
    const preview = await card(harness, context(seed, runner, seed.users.full), { action: 'attach_leg', interface: seed.c.ref, leg: 'extract', half_interface: 'ERP extract' });
    assert.match(textOf(preview), new RegExp(`\\n\\nAlso used by: ${seed.b.ref} - ${seed.b.name}, INT-10 - ${seed.a.name}\\n\\n`));
  });
}

async function run() {
  const harness = await createHarness();
  try {
    await testEachGesture(harness);
    await testAmbiguityAndBlockers(harness);
    await testPromoteMiddleware(harness);
    await testPromoteBinding(harness);
    await testDriftBetweenCardAndApproval(harness);
    await testRights(harness);
    await testCardHistory(harness);
    await testCodedRefusals(harness);
    await testDetach(harness);
    await testDetachDrift(harness);
    await testInstanceNames(harness);
    await testOthersOrder(harness);
  } finally {
    await harness.app.close();
  }
  console.log('ai-interface-sharing.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
