import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// Kad changes the route of an interface (`change_interface_route`): its route type, source, target or middleware
// applications, through the route command of the interface page, under the person's approval.
//
// - A new route type end to end: the card says what goes (instances, bindings, private links, connections left
//   unlinked), what stays (the half-interface), the legs created and the mapping rules moved or removed, and the
//   database after the approval holds exactly that; the history is written with the assistant as its source.
// - The mapping rules: without a choice for each, nothing is prepared and the rules are listed; a choice the new
//   route cannot take, an unknown or ambiguous title.
// - The applications alone: nothing removed; each blocker named (binding, half-interface, company with the right
//   on companies only) with the way out; nothing to change.
// - Every change between the card and its approval refuses without writing or auditing, some caught by the tool's
//   own reading only (an application, a deployment, the interface or a connection renamed, a deployment's companies, a
//   connection back to manual risk); a mapping rule moved to every leg is that change too; a second approval.
// - Long lists: the first twenty connections and mapping rules named, the rest counted; the statements of a card and of
//   its approval do not grow with the mapping rules.
// - update_business_record: a route card prepared switch off and approved on writes nothing.
// - Profiles: reader, restricted Business Contributor, member without Companies and Infrastructure (nothing named:
//   card, refusal, stored data), rights lost before the approval, another tenant; coded refusals in their sentence;
//   the switch off.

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

const TOOL = 'change_interface_route';
const OFF = 'Interface instances are not turned on in this workspace, so nothing was changed.';
const STALE = 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.';
const REFUSED = 'The interface no longer allows this change, so nothing was changed.';
const READ_RIGHT = 'You no longer have the right to read the companies or the connections this card names, so nothing was changed.';
const UNDO = 'Kad cannot undo this change.';
const RECORD_ROUTE = 'The route of an interface now has its own card, so nothing was changed. '
  + 'Ask Kad to change the route of the interface: its card shows what the change removes.';
const WAY = 'Change or remove what blocks first (a binding with change_interface_instances, a half-interface with change_interface_sharing, '
  + 'the companies of the interface on its page), or keep the current applications; nothing was prepared.';

type Role = 'member' | 'reader' | 'contributor' | 'admin' | 'bare';
type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; operation: any; changes: any; policy: any; features: { INTERFACE_TARGET_MODEL: boolean } };
type Intf = { id: string; ref: string; name: string; label: string };
type Seed = {
  tenantId: string; t: string; a: Intf; b: Intf; c: Intf; users: Record<Role, string>; roles: Record<Role, string>; apps: Record<'erp' | 'hub' | 'wh' | 'store', string>;
  appIds: Record<'erp' | 'hub' | 'wh' | 'store', string>; deployments: Record<string, string>; definition: string; bus: string; rules: Record<'codes' | 'dates' | 'general', string>;
  prod: string; north: string; other: string; elsewhere: Intf;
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
 * Interfaces A, B, C: ERP → Warehouse through Hub. A's extract and B's use the half-interface "ERP feed". A has a Prod
 * instance (extract and load, the load linked to the connection "Bus" of derived risk) and a QA instance "North"
 * (extract), and three mapping rules: "Codes" on its extract, "Dates" on its load, "General" on every leg. C has nothing.
 */
async function seedGraph(harness: Harness, runner: QueryRunner): Promise<Seed> {
  const t = tag();
  const otherTenant = await seedTenant(runner, `route-other-${t}`);
  const otherApps = [];
  for (const name of ['X', 'Y', 'Z']) otherApps.push(await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [otherTenant, `${name} ${t}`]));
  const elsewhere = await seedIntf(runner, otherTenant, otherApps, `Elsewhere ${t}`);
  const tenantId = await seedTenant(runner, `route-${t}`);
  const apps = { erp: `ERP ${t}`, hub: `Hub ${t}`, wh: `Warehouse ${t}`, store: `Store ${t}` };
  const appIds = {} as Seed['appIds'];
  for (const [key, name] of Object.entries(apps)) appIds[key as keyof typeof apps] = await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]);
  await runner.query('UPDATE applications SET etl_enabled = true WHERE tenant_id = $1 AND id = $2', [tenantId, appIds.hub]);
  const deployments: Record<string, string> = {};
  for (const key of Object.keys(apps)) {
    for (const environment of ['prod', 'qa']) {
      deployments[`${key}:${environment}`] = await one(runner, 'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id',
        [tenantId, appIds[key as keyof typeof apps], environment]);
    }
  }
  const roles = {
    member: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member', companies: 'reader', infrastructure: 'reader' }),
    reader: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'reader' }),
    contributor: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }, 'Business Contributor'),
    admin: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'admin', companies: 'reader', infrastructure: 'reader' }),
    bare: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }),
  };
  const users = {} as Record<Role, string>;
  for (const [role, roleId] of Object.entries(roles)) {
    users[role as Role] = await one(runner, `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
      VALUES ($1, $2, 'Ada', 'Tester', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`, [randomUUID(), tenantId, `user-${tag()}@example.test`, roleId]);
  }
  const ids = [appIds.erp, appIds.hub, appIds.wh];
  const [a, b, c] = [await seedIntf(runner, tenantId, ids, `Movements ${t}`), await seedIntf(runner, tenantId, ids, `Orders ${t}`), await seedIntf(runner, tenantId, ids, `Results ${t}`)];
  const ctx = context({ tenantId }, runner, users.admin);
  const definition = (await screenWrite(harness, ctx, { operation: 'create_shared_leg', name: 'ERP feed', leg_type: 'extract', business_application_id: appIds.erp,
    middleware_application_id: appIds.hub, trigger_type: 'scheduled', integration_pattern: 'etl_batch', data_format: 'json' })).creates[0].id as string;
  for (const intf of [a, b]) await screenWrite(harness, ctx, { operation: 'attach_leg', interface_leg_id: await legOf(runner, tenantId, intf, 'extract'), shared_leg_id: definition });
  const instance = (environment: string, name: string | null) => one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle)
    VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [tenantId, a.id, environment, name]);
  const binding = async (instanceId: string, environment: string, leg: string, source: string, target: string) => one(runner,
    `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING id`, [tenantId, a.id, instanceId, await legOf(runner, tenantId, a, leg), environment, source, target]);
  const [prod, north] = [await instance('prod', null), await instance('qa', 'North')];
  await binding(prod, 'prod', 'extract', deployments['erp:prod'], deployments['hub:prod']);
  const load = await binding(prod, 'prod', 'load', deployments['hub:prod'], deployments['wh:prod']);
  await binding(north, 'qa', 'extract', deployments['erp:qa'], deployments['hub:qa']);
  const bus = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode) VALUES ($1, 'CON-1', 'Bus', 'server_to_server', 'derived') RETURNING id`, [tenantId]);
  await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1, $2, $3)', [tenantId, load, bus]);
  const set = await one(runner, `INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1, $2, 'Default') RETURNING id`, [tenantId, a.id]);
  const rule = async (title: string, leg: string | null) => one(runner, `INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, applies_to_leg_id)
    VALUES ($1, $2, $3, $4, $5) RETURNING id`, [tenantId, a.id, set, title, leg ? await legOf(runner, tenantId, a, leg) : null]);
  const rules = { codes: await rule('Codes', 'extract'), dates: await rule('Dates', 'load'), general: await rule('General', null) };
  return { tenantId, t, a, b, c, users, roles, apps, appIds, deployments, definition, bus, rules, prod, north, other: otherTenant, elsewhere };
}

const legOf = async (runner: QueryRunner, tenantId: string, intf: Intf, type: string) =>
  String((await runner.query('SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = $3', [tenantId, intf.id, type]))[0].id);

function context(seed: Pick<Seed, 'tenantId'>, runner: QueryRunner, userId: string) {
  return { tenantId: seed.tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager: runner.manager };
}

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-route.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(require('../ai-tool.registry').AiToolRegistry), previews: app.get(require('../ai-mutation-preview.service').AiMutationPreviewService),
    operation: app.get(require('../mutation/operations/change-interface-route.ai-mutation-operation').ChangeInterfaceRouteAiMutationOperation, { strict: false }),
    features: require('../../config/features').Features, changes: app.get(require('../../interface-changes/interface-changes.service').InterfaceChangesService, { strict: false }),
    policy: app.get(require('../ai-policy.service').AiPolicyService, { strict: false }),
  };
}

async function ensureConversation(ctx: any) {
  await ctx.manager.query(`INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'Route', 'custom', 'm', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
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

const textOf = (preview: any) => preview.changes.interface_route.to as string;
const storedPreview = async (runner: QueryRunner, id: string) => runner.manager.getRepository(require('../ai-mutation-preview.entity').AiMutationPreview).findOneByOrFail({ id });
/** What the route writes, and the history the assistant wrote. */
const state = async (runner: QueryRunner, seed: Seed) => (await runner.query(
  `SELECT (SELECT json_agg(json_build_array(id, name, integration_route_type, source_application_id, target_application_id, updated_at) ORDER BY id) FROM interfaces WHERE tenant_id = $1) AS interfaces,
          (SELECT json_agg(json_build_array(id, interface_id, application_id) ORDER BY interface_id, application_id) FROM interface_middleware_applications WHERE tenant_id = $1) AS middleware,
          (SELECT json_agg(json_build_array(id, leg_type, shared_leg_id) ORDER BY id) FROM interface_legs WHERE tenant_id = $1) AS legs,
          (SELECT json_agg(json_build_array(id, name, environment) ORDER BY id) FROM interface_instances WHERE tenant_id = $1) AS instances,
          (SELECT json_agg(json_build_array(id, source_instance_id, target_instance_id) ORDER BY id) FROM interface_bindings WHERE tenant_id = $1) AS bindings,
          (SELECT json_agg(json_build_array(id, applies_to_leg_id) ORDER BY id) FROM interface_mapping_rules WHERE tenant_id = $1) AS rules,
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

const direct = (seed: Seed) => ({ interface: seed.a.ref, route_type: 'direct', mapping_rules: [{ rule: 'codes', to: 'direct' }, { rule: 'Dates', to: 'remove' }] });
const deployment = (seed: Seed, app: 'erp' | 'hub' | 'wh', environment = 'Prod') => `APP-${['erp', 'hub', 'wh'].indexOf(app) + 1} - ${seed.apps[app]} · ${environment}`;

/** A new route type end to end: the card says what goes, what stays and where the rules go; the database then holds exactly that. */
async function testRouteType(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    await ensureConversation(ctx);
    const execute = (input: Record<string, unknown>) => harness.tools.execute(ctx, TOOL, input);
    // No choice for the rules: nothing prepared, the rules listed with the legs of the new route.
    await rejects(() => execute({ interface: seed.a.ref, route_type: 'direct' }), `The new route type replaces the legs of ${seed.a.label}: each mapping rule `
      + 'limited to one of them moves to a leg of the new route (direct) or is removed, as the person chooses; nothing is removed by default. Ask the person, '
      + 'then give each one in mapping_rules: "Codes" (extract leg), "Dates" (load leg); nothing was prepared.');
    await rejects(() => execute({ interface: seed.a.ref, route_type: 'direct', mapping_rules: [{ rule: 'Codes', to: 'direct' }] }), /in mapping_rules: "Dates" \(load leg\); nothing was prepared\.$/);
    await rejects(() => execute({ ...direct(seed), mapping_rules: [{ rule: 'Codes', to: 'extract' }] }), 'The new route has no extract leg: its legs are direct; or remove the rule.');
    await rejects(() => execute({ ...direct(seed), mapping_rules: [{ rule: 'General', to: 'direct' }] }), /^No mapping rule titled "General" among those the new route type removes or moves: /);
    await rejects(() => execute({ interface: seed.a.ref, target: seed.apps.store, other_rules: 'remove' }), 'Mapping rules move only with a new route type, which replaces the legs; nothing was prepared.');
    await rejects(() => execute({ ...direct(seed), middleware: [seed.apps.hub] }),
      'A direct route has no middleware applications: give middleware only with the route type via_middleware; nothing was prepared.');
    // Two rules of one title on two legs: the leg tells them apart.
    await runner.query('UPDATE interface_mapping_rules SET title = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.rules.dates, 'Codes']);
    await rejects(() => execute({ ...direct(seed), mapping_rules: [{ rule: 'Codes', to: 'direct' }] }),
      '2 mapping rules are titled "Codes": "Codes" (extract leg), "Codes" (load leg). Name the leg of each (leg); nothing was prepared.');
    await runner.query('UPDATE interface_mapping_rules SET title = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.rules.dates, 'Dates']);

    const preview = await card(harness, ctx, direct(seed));
    assert.equal(preview.summary, `Change the route of ${seed.a.ref}.`);
    // The new direct route clears the middleware, as the page does.
    assert.equal(textOf(preview), `Route type: Via middleware → Direct.\nMiddleware applications: APP-2 - ${seed.apps.hub} → none.\n\n`
      + 'Instances removed: 2\n- Prod\n- QA "North"\n\nBindings removed: 3\n'
      + `- Prod: Extract: ${deployment(seed, 'erp')} → ${deployment(seed, 'hub')}\n- Prod: Load: ${deployment(seed, 'hub')} → ${deployment(seed, 'wh')}\n`
      + `- QA "North": Extract: ${deployment(seed, 'erp', 'QA')} → ${deployment(seed, 'hub', 'QA')}\n\nPrivate network links of these bindings removed: 1.\n\n`
      + 'Network connections left without any interface link: 1 (CON-1 - Bus).\n\nConnections left without a link to an interface, back to manual risk: 1.\n\n'
      + 'Shared items kept: half-interface "ERP feed".\n\nThe current legs, with their trigger type, pattern, format and job name, '
      + 'are replaced by the legs of the new route: Direct.\n\nMapping rules moved to a leg of the new route: 1\n- "Codes" (Extract) → Direct\n\n'
      + `Mapping rules removed: 1\n- "Dates" (Load)\n\nApproving confirms the changes above.\n\n${UNDO}`);
    assert.match(harness.operation.presentPreview(await storedPreview(runner, preview.preview_id), 'fr').changes.interface_route.to,
      /^Type de route : Via middleware → Direct\.\nApplications middleware : APP-2 - Hub \w+ → aucune\.\n\nInstances supprimées : 2\n- Prod\n- QA « North »\n\nLiaisons supprimées : 3\n/);
    const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(done.status, 'executed', done.error_message);
    assert.equal(done.summary, `Route of ${seed.a.ref} changed.`);
    // The database holds what the card said, nothing more.
    const [row] = await runner.query(`SELECT i.integration_route_type AS route,
        ARRAY(SELECT leg_type FROM interface_legs WHERE tenant_id = i.tenant_id AND interface_id = i.id ORDER BY order_index) AS legs,
        (SELECT count(*)::int FROM interface_instances WHERE tenant_id = i.tenant_id AND interface_id = i.id) AS instances,
        (SELECT count(*)::int FROM interface_bindings WHERE tenant_id = i.tenant_id AND interface_id = i.id) AS bindings,
        (SELECT count(*)::int FROM interface_connection_links WHERE tenant_id = i.tenant_id) AS links,
        (SELECT risk_mode FROM connections WHERE tenant_id = i.tenant_id AND id = $3) AS risk,
        (SELECT json_agg(json_build_array(r.title, l.leg_type) ORDER BY r.title) FROM interface_mapping_rules r
           LEFT JOIN interface_legs l ON l.tenant_id = r.tenant_id AND l.id = r.applies_to_leg_id WHERE r.tenant_id = i.tenant_id AND r.interface_id = i.id) AS rules,
        (SELECT count(*)::int FROM interface_shared_legs WHERE tenant_id = i.tenant_id AND id = $4) AS definition,
        (SELECT count(*)::int FROM interface_middleware_applications WHERE tenant_id = i.tenant_id AND interface_id = i.id) AS middleware
      FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [seed.tenantId, seed.a.id, seed.bus, seed.definition]);
    assert.deepEqual(row, { route: 'direct', legs: ['direct'], instances: 0, bindings: 0, links: 0, risk: 'manual',
      rules: [['Codes', 'direct'], ['General', null]], definition: 1, middleware: 0 });
    assert.deepEqual(await audited(runner, seed, preview.preview_id), [['connections', 'update'], ['interface_bindings', 'delete'], ['interface_bindings', 'delete'],
      ['interface_bindings', 'delete'], ['interface_connection_links', 'delete'], ['interface_instances', 'delete'], ['interface_instances', 'delete'],
      ['interface_mapping_rules', 'delete'], ['interface_mapping_rules', 'update'], ['interfaces', 'update']]);
  });
}

/** The applications alone: nothing removed; a blocker named with the way out; nothing to change; a reference that matches nothing. */
async function testApplications(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    await ensureConversation(ctx);
    const execute = (input: Record<string, unknown>) => harness.tools.execute(ctx, TOOL, input);
    await rejects(() => execute({ interface: seed.a.ref }), 'Say what changes: the route type, the source, the target or the middleware applications; nothing was prepared.');
    await rejects(() => execute({ interface: seed.a.ref, route_type: 'via_middleware', target: 'APP-3', middleware: [seed.apps.hub] }),
      `${seed.a.label} already has this route type, these applications and these middleware applications: nothing to change; nothing was prepared.`);
    await rejects(() => execute({ interface: seed.a.ref, target: `Nowhere ${seed.t}` }), /^No applications found matching/);
    await rejects(() => execute({ interface: seed.elsewhere.name, target: seed.apps.store }), /^No interfaces found matching/);
    // Only what the page's selector offers is a middleware: an application marked for data integration.
    await rejects(() => execute({ interface: seed.c.ref, middleware: [seed.apps.hub, seed.apps.store] }), `APP-4 - ${seed.apps.store} is not offered as middleware: `
      + 'only an application marked "Data integration / ETL" on its page is; nothing was prepared.');
    // A binding the new target no longer fits, named with its instance and deployments, and the way out.
    await rejects(() => execute({ interface: seed.a.ref, target: seed.apps.store }), `This change cannot be made. load binding of the instance Prod: `
      + `The target deployment "${deployment(seed, 'wh')}" is not a deployment of the application of its end. ${WAY}`);
    // The middleware removed: the bindings and the half-interface of the extract, named.
    const message = await rejects(() => execute({ interface: seed.a.ref, middleware: [] }), /^This change cannot be made\. /);
    assert.match(message, /extract leg \(half-interface "ERP feed"\): The middleware of the half-interface is not declared on this interface\./);
    assert.match(message, new RegExp(`extract binding of the instance QA "North": The target deployment "APP-2 - ${seed.apps.hub} · QA" is not a deployment of a middleware`));
    // An interface without instances: the source changes, nothing removed.
    const preview = await card(harness, ctx, { interface: seed.c.name, source: 'APP-4', middleware: [seed.apps.hub, 'APP-2'] });
    assert.equal(textOf(preview), `Source application: APP-1 - ${seed.apps.erp} → APP-4 - ${seed.apps.store}.\n\nNothing is removed: the instances and their bindings stay.\n\n${UNDO}`);
    assert.equal(harness.operation.presentPreview(await storedPreview(runner, preview.preview_id), 'es').changes.interface_route.to,
      `Aplicación de origen: APP-1 - ${seed.apps.erp} → APP-4 - ${seed.apps.store}.\n\nNo se elimina nada: las instancias y sus enlaces se conservan.\n\nKad no puede deshacer este cambio.`);
    const done = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(done.status, 'executed', done.error_message);
    assert.deepEqual(await audited(runner, seed, preview.preview_id), [['interfaces', 'update']]);
    assert.equal((await runner.query('SELECT source_application_id::text AS id FROM interfaces WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.c.id]))[0].id, seed.appIds.store);
    // A company the interface is limited to and the new target does not serve: named to a reader of companies only.
    const company = await one(runner, `INSERT INTO companies (tenant_id, name, city, country_iso) VALUES ($1, 'Acme North', 'Lyon', 'FR') RETURNING id`, [seed.tenantId]);
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.appIds.wh, company]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.b.id, company]);
    await rejects(() => execute({ interface: seed.b.ref, target: seed.apps.store }), 'This change cannot be made. The company "Acme North" the interface is limited to is a company '
      + `of neither its new source nor its new target: remove it from the companies of the interface first. ${WAY}`);
    const bare = context(seed, runner, seed.users.bare);
    await ensureConversation(bare);
    const hidden = await rejects(() => harness.tools.execute(bare, TOOL, { interface: seed.b.ref, target: seed.apps.store }), 'This change cannot be made. A company the interface '
      + `is limited to is a company of neither its new source nor its new target: remove it from the companies of the interface first. ${WAY}`);
    assert.ok(!hidden.includes('Acme'));
  });
}

/** Every change between the card and its approval refuses without writing or auditing; some only the tool's own reading catches. */
async function testDriftBetweenCardAndApproval(harness: Harness) {
  type Drift = (runner: QueryRunner, seed: Seed, ctx: any) => Promise<unknown>;
  const sql = (text: string, params: (seed: Seed) => unknown[]): Drift => (runner, seed) => runner.query(text, params(seed));
  const binding = async (runner: QueryRunner, seed: Seed, instance: string, leg: string) => String((await runner.query(`SELECT b.id FROM interface_bindings b
    JOIN interface_legs l ON l.id = b.interface_leg_id WHERE b.tenant_id = $1 AND b.interface_instance_id = $2 AND l.leg_type = $3`, [seed.tenantId, instance, leg]))[0].id);
  const cases: Array<[string, Drift]> = [
    ['an instance added by the screen', async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'create_instance', interface_id: seed.a.id, environment: 'qa', name: 'South',
      bindings: [{ interface_leg_id: await legOf(runner, seed.tenantId, seed.a, 'load'), source_instance_id: seed.deployments['hub:qa'], target_instance_id: seed.deployments['wh:qa'] }] })],
    ['an instance renamed by the screen', (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'update_instance', interface_instance_id: seed.north, name: 'Nord' })],
    ['an instance deleted by the screen', (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'delete_instance', interface_instance_id: seed.north })],
    ['a binding changed by the screen', async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'update_binding',
      interface_binding_id: await binding(runner, seed, seed.prod, 'load'), target_instance_id: seed.deployments['wh:qa'] })],
    ['a binding added by the screen', async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'create_binding', interface_instance_id: seed.north,
      interface_leg_id: await legOf(runner, seed.tenantId, seed.a, 'load'), source_instance_id: seed.deployments['hub:qa'], target_instance_id: seed.deployments['wh:qa'] })],
    ['a leg detached by the screen', async (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'detach_leg', interface_leg_id: await legOf(runner, seed.tenantId, seed.a, 'extract') })],
    ['a mapping rule added', sql(`INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, applies_to_leg_id)
      SELECT tenant_id, interface_id, mapping_set_id, 'Units', applies_to_leg_id FROM interface_mapping_rules WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.rules.dates])],
    ['a mapping rule moved', sql(`UPDATE interface_mapping_rules SET applies_to_leg_id = (SELECT applies_to_leg_id FROM interface_mapping_rules WHERE id = $3)
      WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.rules.dates, seed.rules.codes])],
    ['the route changed by the screen', (runner, seed, ctx) => screenWrite(harness, ctx, { operation: 'change_interface_route', interface_id: seed.a.id, integration_route_type: 'direct' })],
    // What only the tool's own reading catches (the server's fingerprint holds no name): the card is stale.
    ['an application renamed', sql(`UPDATE applications SET name = 'Renamed' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.appIds.wh])],
    ['the interface renamed', sql(`UPDATE interfaces SET name = 'Renamed' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.a.id])],
    ['a connection renamed', sql(`UPDATE connections SET name = 'Renamed bus' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.bus])],
    ['a mapping rule renamed', sql(`UPDATE interface_mapping_rules SET title = 'Codes 2' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.rules.codes])],
    ['a deployment renamed', sql(`UPDATE app_instances SET name = 'Blue' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.deployments['erp:prod']])],
    ['a connection back to manual risk', sql(`UPDATE connections SET risk_mode = 'manual' WHERE tenant_id = $1 AND id = $2`, (seed) => [seed.tenantId, seed.bus])],
    ['the companies of a deployment changed', async (runner, seed) => {
      const company = await one(runner, `INSERT INTO companies (tenant_id, name, city, country_iso) VALUES ($1, 'Acme South', 'Lyon', 'FR') RETURNING id`, [seed.tenantId]);
      await runner.query('INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id) VALUES ($1, $2, $3, $4)',
        [seed.tenantId, seed.deployments['erp:prod'], seed.appIds.erp, company]);
    }],
    // The command no longer finds a rule moved to every leg: still the change of an ordinary drift.
    ['a moved mapping rule now on every leg', sql(`UPDATE interface_mapping_rules SET applies_to_leg_id = NULL WHERE tenant_id = $1 AND id = $2`,
      (seed) => [seed.tenantId, seed.rules.codes])],
    ['a moved mapping rule deleted', sql('DELETE FROM interface_mapping_rules WHERE tenant_id = $1 AND id = $2', (seed) => [seed.tenantId, seed.rules.codes])],
  ];
  const toolOnly = new Set(['an application renamed', 'the interface renamed', 'a connection renamed', 'a deployment renamed', 'a connection back to manual risk',
    'the companies of a deployment changed', 'a moved mapping rule now on every leg']);
  const gone = `${REFUSED} A mapping rule of this change no longer exists: prepare the card again.`;
  for (const [what, drift] of cases) {
    await withSeed(harness, async (runner, seed) => {
      const ctx = context(seed, runner, seed.users.member);
      const preview = await card(harness, ctx, direct(seed));
      await drift(runner, seed, context(seed, runner, seed.users.admin));
      const before = await state(runner, seed);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed', what);
      assert.ok(failed.error_message === STALE || failed.error_message.startsWith(REFUSED), `${what}: ${failed.error_message}`);
      assert.ok(!/INTERFACE_|[0-9a-f]{8}-[0-9a-f]{4}/.test(failed.error_message), 'no code, no id');
      if (toolOnly.has(what)) assert.equal(failed.error_message, STALE, what);
      if (what === 'a moved mapping rule deleted') assert.equal(failed.error_message, gone, what);
      assert.deepEqual(await state(runner, seed), before, `${what}: nothing written nor audited`);
    });
  }
  // A card on the applications: a renamed new application is caught by the tool alone.
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    const input = { interface: seed.c.ref, target: 'APP-4' };
    const preview = await card(harness, ctx, input);
    assert.equal((await card(harness, ctx, input)).preview_id, preview.preview_id);
    await runner.query(`UPDATE applications SET name = 'Renamed store' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.appIds.store]);
    const updated = await card(harness, ctx, input);
    assert.notEqual(updated.preview_id, preview.preview_id);
    assert.match(textOf(updated), /Renamed store/);
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), before);
  });
  // The chosen application stops offering data integration before approval.
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    const toggle = (enabled: boolean) => runner.query(
      'UPDATE applications SET etl_enabled = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.appIds.store, enabled]);
    await toggle(true);
    const preview = await card(harness, ctx, { interface: seed.c.ref, middleware: [seed.apps.store] });
    await toggle(false);
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), before);
    assert.deepEqual(await audited(runner, seed, preview.preview_id), []);
  });
  // Two cards of the same change: the second, approved after the first, refuses.
  await withSeed(harness, async (runner, seed) => {
    const [ctx, other] = [context(seed, runner, seed.users.member), context(seed, runner, seed.users.member)];
    const [first, second] = [await card(harness, ctx, direct(seed)), await card(harness, other, direct(seed))];
    assert.equal((await harness.previews.executePreview(ctx, first.preview_id)).status, 'executed');
    const before = await state(runner, seed);
    const failed = await harness.previews.executePreview(other, second.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
    assert.deepEqual(await state(runner, seed), before);
  });
}

/** Profiles: reader, restricted Business Contributor, a member without Companies and Infrastructure; rights lost before the approval. */
async function testRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    for (const [user, refusal] of [[seed.users.reader, /^You need the right to /], [seed.users.contributor, 'You do not have the rights for this action.']] as const) {
      const ctx = context(seed, runner, user);
      await ensureConversation(ctx);
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'not offered');
      for (const input of [direct(seed), { interface: seed.a.ref, target: seed.apps.store }]) {
        const message = await rejects(() => harness.previews.createPreview(ctx, TOOL, input), refusal);
        assert.ok(!message.includes(seed.a.name) && !message.includes('Codes') && !message.includes(seed.apps.wh), message);
      }
    }
    // A member without Companies or Infrastructure: the connections counted, none named, on the card and in what it keeps.
    const bare = context(seed, runner, seed.users.bare);
    const counted = await card(harness, bare, direct(seed));
    assert.match(textOf(counted), /\n\nNetwork connections left without any interface link: 1\.\n\n/);
    for (const text of [textOf(counted), JSON.stringify((await storedPreview(runner, counted.preview_id)).current_values)]) assert.ok(!/Bus|CON-1/.test(text), text);
    // The right to change interfaces lost before the approval.
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.bare]);
    const kept = await state(runner, seed);
    await rejects(() => harness.previews.executePreview(bare, counted.preview_id), /^You need the right to /);
    assert.deepEqual(await state(runner, seed), kept);
    // Infrastructure lost between a card that names a connection and its approval.
    const member = context(seed, runner, seed.users.member);
    const named = await card(harness, member, direct(seed));
    await runner.query(`DELETE FROM role_permissions WHERE tenant_id = $1 AND role_id = $2 AND resource = 'infrastructure'`, [seed.tenantId, seed.roles.member]);
    const failed = await harness.previews.executePreview(member, named.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message], ['failed', READ_RIGHT]);
    assert.deepEqual(await state(runner, seed), kept);
  });
}

/** A coded refusal of the command at the approval is a sentence of its own, in the person's language; never the server's words. */
async function testCodedRefusals(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    const apply = harness.changes.apply;
    try {
      for (const [error, said] of [
        [new BadRequestException({ code: 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS', message: 'The company "Acme Secret" is a company of neither', params: { name: 'Acme Secret' } }),
          `${REFUSED} A company the interface is limited to is a company of neither its new source nor its new target: remove it from the companies of the interface first.`],
        [new BadRequestException({ code: 'INTERFACE_MAPPING_RULE_NOT_FOUND', message: 'Mapping rule not found' }), `${REFUSED} A mapping rule of this change no longer exists: prepare the card again.`],
        [new BadRequestException({ code: 'INTERFACE_ROUTE_CHANGE_LEG_TYPE_ABSENT', message: 'Server words' }), `${REFUSED} The new route has no leg of the type chosen for a mapping rule.`],
        [new BadRequestException({ code: 'INTERFACE_PATH_WRONG_APPLICATION', message: 'Server words' }), `${REFUSED} A deployment no longer belongs to the application of its end.`],
        [new ConflictException({ code: 'INTERFACE_CHANGE_PREVIEW_CHANGED', message: 'Server words', preview: { route_changed: true, removes: [], blockers: [] } }), STALE],
      ] as const) {
        const next = await card(harness, ctx, direct(seed));
        harness.changes.apply = async () => { throw error; };
        const refused = await harness.previews.executePreview(ctx, next.preview_id) as any;
        assert.deepEqual([refused.status, refused.error_message], ['failed', said]);
        if ((error.getResponse() as any).code === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS') {
          assert.equal(harness.operation.presentPreview(await storedPreview(runner, next.preview_id), 'fr').errorMessage, "L'interface ne permet plus cette modification : "
            + "rien n'a été modifié. Une société à laquelle l'interface est limitée n'est une société ni de sa nouvelle source ni de sa nouvelle cible : retirez-la d'abord des sociétés de l'interface.");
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
    const ctx = context(seed, runner, seed.users.member);
    const inputs = [direct(seed), { interface: seed.c.ref, target: seed.apps.store }];
    const previews = [];
    for (const input of inputs) previews.push(await card(harness, ctx, input));
    const before = await state(runner, seed);
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'absent while off');
      for (const [i, input] of inputs.entries()) {
        await rejects(() => harness.tools.execute(ctx, TOOL, input), 'AI tool is not available.');
        const failed = await harness.previews.executePreview(ctx, previews[i].preview_id) as any;
        assert.deepEqual([failed.status, failed.error_message], ['failed', OFF]);
      }
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    assert.deepEqual(await state(runner, seed), before);
  });
}

/**
 * Long lists: 25 connections left unlinked and 30 mapping rules (one without a title), the first twenty named and the rest
 * counted. The statements of a card and of its approval's reading do not grow with the mapping rules.
 */
async function testCapsAndStatements(harness: Harness) {
  const counted = async (runner: QueryRunner, fn: () => Promise<unknown>) => {
    const query = runner.query.bind(runner);
    let count = 0;
    (runner as any).query = (...args: any[]) => { count += 1; return (query as any)(...args); };
    try { await fn(); } finally { (runner as any).query = query; }
    return count;
  };
  const scenario = (extraRules: number) => {
    const result = { card: 0, approval: 0, text: '', refusal: '' };
    return withSeed(harness, async (runner, seed) => {
      const ctx = context(seed, runner, seed.users.member);
      await ensureConversation(ctx);
      const load = String((await runner.query(`SELECT b.id FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
        WHERE b.tenant_id = $1 AND b.interface_instance_id = $2 AND l.leg_type = 'load'`, [seed.tenantId, seed.prod]))[0].id);
      await runner.query(`WITH c AS (INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode)
          SELECT $1, 'CON-' || n, 'Link ' || n, 'server_to_server', 'derived' FROM generate_series(2, 25) n RETURNING id)
        INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) SELECT $1, $2, id FROM c`, [seed.tenantId, load]);
      if (extraRules) {
        await runner.query(`INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, applies_to_leg_id)
          SELECT tenant_id, interface_id, mapping_set_id, CASE WHEN n = 1 THEN '' ELSE 'Rule ' || lpad(n::text, 2, '0') END, applies_to_leg_id
            FROM interface_mapping_rules, generate_series(1, $3) n WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.rules.dates, extraRules]);
        result.refusal = await rejects(() => harness.tools.execute(ctx, TOOL, { interface: seed.a.ref, route_type: 'direct' }), /nothing was prepared\.$/);
      }
      const input = { interface: seed.a.ref, route_type: 'direct', other_rules: 'direct' };
      let preview: any;
      result.card = await counted(runner, async () => { preview = await card(harness, ctx, input); });
      result.text = textOf(preview);
      const stored = await storedPreview(runner, preview.preview_id);
      const reader = await require('../mutation/ai-interface-change').interfaceChangeReader(harness.policy, ctx);
      result.approval = await counted(runner, () => harness.operation.assertCardHolds(ctx, reader, stored));
    }).then(() => result);
  };
  const few = await scenario(0);
  const many = await scenario(28);
  assert.deepEqual([many.card, many.approval], [few.card, few.approval], 'the statements do not grow with the mapping rules');
  assert.match(many.text, /\n\nNetwork connections left without any interface link: 25 \((?:CON-\d+ - [A-Za-z ]+\d*, ){20}and 5 more\)\.\n\n/);
  assert.match(many.text, /\n\nMapping rules moved to a leg of the new route: 30\n- mapping rule without a title \(Load\) → Direct\n(?:- .+\n){19}- and 10 more\n\n/);
  // A rule without a title is listed, with the way to place it.
  assert.match(many.refusal, /in mapping_rules: a rule without a title \(load leg\), "Codes" \(extract leg\), "Dates" \(load leg\), .+, and 10 more\. A rule without a title cannot be named: give its choice with other_rules, which applies to every rule not named in mapping_rules; nothing was prepared\.$/);
}

/** update_business_record on a simple interface (one instance, one binding, nothing shared): prepared switch off, approved on, nothing written. */
async function testRecordFieldsAtApproval(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner, seed.users.member);
    await ensureConversation(ctx);
    const instance = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle) VALUES ($1, $2, 'prod', null, 'active') RETURNING id`,
      [seed.tenantId, seed.c.id]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
      VALUES ($1, $2, $3, $4, 'prod', $5, $6, 'active')`, [seed.tenantId, seed.c.id, instance, await legOf(runner, seed.tenantId, seed.c, 'extract'),
      seed.deployments['erp:prod'], seed.deployments['hub:prod']]);
    const record = (fields: Record<string, unknown>) => harness.tools.execute(ctx, 'update_business_record', { entity_type: 'interfaces', ref: seed.c.ref, fields }) as any;
    const prepared: any[] = [];
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      for (const fields of [{ integration_route_type: 'direct' }, { name: `Results renamed ${seed.t}`, target_application: seed.apps.store }]) {
        const preview = await record(fields);
        assert.equal(preview.status, 'pending');
        prepared.push(preview);
      }
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    const before = await state(runner, seed);
    for (const preview of prepared) {
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.deepEqual([failed.status, failed.error_message, failed.error_is_technical], ['failed', RECORD_ROUTE, false]);
    }
    assert.deepEqual(await state(runner, seed), before, 'nothing written nor audited');
    assert.equal(require('../ai-write-texts').previewErrorText('fr', RECORD_ROUTE), "La route d'une interface a désormais sa propre carte : rien n'a été modifié. "
      + "Demandez à Kad de changer la route de l'interface : sa carte montre ce que le changement supprime.");
  });
}

async function run() {
  const harness = await createHarness();
  const before = harness.features.INTERFACE_TARGET_MODEL;
  harness.features.INTERFACE_TARGET_MODEL = true;
  try {
    await testRouteType(harness);
    await testApplications(harness);
    await testDriftBetweenCardAndApproval(harness);
    await testRights(harness);
    await testCodedRefusals(harness);
    await testSwitchOff(harness);
    await testCapsAndStatements(harness);
    await testRecordFieldsAtApproval(harness);
  } finally {
    harness.features.INTERFACE_TARGET_MODEL = before;
    await harness.app.close();
  }
  console.log('ai-interface-route.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
