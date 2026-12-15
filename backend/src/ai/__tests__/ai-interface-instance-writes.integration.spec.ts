import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// IF08f: Kad creates an interface instance with its bindings (`change_interface_instances`), through
// the commands and the preview of the Environments tab, under the person's approval.
//
// - Two bindings: the card keeps the server's preview and its fingerprint; the approval writes the
//   instance and its bindings, audited `ai_chat` with the card as operation reference.
// - A QA instance on Prod deployments: the gap is on the card, the approval sends the fingerprint.
// - An environment that already has an instance: a name is asked; two instances read by name.
// - The state changed between the card and its approval (409 with its preview): nothing written, the
//   card says what differs, in the person's language. A blocker refuses the card before approval.
// - Rights (applications member, read again at approval), another tenant, the switch off (tool absent,
//   a card prepared on and approved off refused), a request without a binding.
// - The refusals "preview required" of other writes become a sentence (IF-D06, IF-I21).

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
const ROUTE = "This change of route reaches shared or several instances of the interface, so nothing was changed. Make it on the interface's page, where its preview shows what it changes.";

type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; operation: any; features: { INTERFACE_TARGET_MODEL: boolean } };
type Seed = {
  tenantId: string; otherApp: string; /** The other tenant's interface, by name (its INT-n may be this tenant's too). */ otherRef: string; ref: string; interfaceId: string;
  users: Record<'member' | 'reader', string>; roles: Record<'member' | 'reader', string>;
  apps: Record<'erp' | 'hub' | 'warehouse' | 'archive', string>; deployments: Record<string, string>;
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

async function seedRole(runner: QueryRunner, tenantId: string, permissions: Record<string, string>) {
  const roleId = await one(runner,
    `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
     VALUES ($1, $2, $3, 'r', false, false, now(), now()) RETURNING id`, [randomUUID(), tenantId, `Role ${tag()}`]);
  for (const [resource, level] of Object.entries(permissions)) {
    await runner.query(
      `INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())`,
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
  for (const [i, app] of apps.slice(0, 3).entries()) {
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
  return { interfaceId: String(row.id), ref: String(row.interface_reference), name: String(row.name), deployments };
}

async function seedGraph(runner: QueryRunner): Promise<Seed> {
  const t = tag();
  const other = await seedInterface(runner, await seedTenant(runner, `if08f-other-${t}`), [`Other ERP ${t}`, `Other Hub ${t}`, `Other Warehouse ${t}`]);
  const tenantId = await seedTenant(runner, `if08f-${t}`);
  const apps = { erp: `ERP ${t}`, hub: `Hub ${t}`, warehouse: `Warehouse ${t}`, archive: `Archive ${t}` };
  const seeded = await seedInterface(runner, tenantId, Object.values(apps));
  const roles = {
    member: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }),
    reader: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'reader' }),
  };
  const users = { member: await seedUser(runner, tenantId, roles.member), reader: await seedUser(runner, tenantId, roles.reader) };
  return { tenantId, otherApp: `Other ERP ${t}`, otherRef: other.name, ref: seeded.ref, interfaceId: seeded.interfaceId, users, roles, apps, deployments: seeded.deployments };
}

function context(seed: Seed, runner: QueryRunner, userId = seed.users.member) {
  return {
    tenantId: seed.tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const,
    conversationId: randomUUID(), manager: runner.manager,
  };
}

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-instance-writes.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { ChangeInterfaceInstancesAiMutationOperation } = require('../mutation/operations/change-interface-instances.ai-mutation-operation');
  const { Features } = require('../../config/features');
  // The whole application: AiModule imports InterfaceChangesModule without a cycle.
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), previews: app.get(AiMutationPreviewService),
    operation: app.get(ChangeInterfaceInstancesAiMutationOperation, { strict: false }), features: Features,
  };
}

async function ensureConversation(ctx: any) {
  await ctx.manager.query(
    `INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
     VALUES ($1, $2, $3, 'IF08f', 'custom', 'm', 'custom', now(), now()) ON CONFLICT (id) DO NOTHING`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
}

async function card(harness: Harness, ctx: any, input: Record<string, unknown>) {
  await ensureConversation(ctx);
  const preview = await harness.tools.execute(ctx, TOOL, input) as any;
  assert.equal(preview.status, 'pending');
  return preview;
}

async function rejects(fn: () => Promise<unknown>, pattern: RegExp | string) {
  let thrown: any = null;
  try { await fn(); } catch (error) { thrown = error; }
  assert.ok(thrown, 'expected a refusal');
  if (typeof pattern === 'string') assert.equal(thrown.message, pattern);
  else assert.match(thrown.message, pattern);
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

const written = async (runner: QueryRunner, seed: Seed) => (await runner.query(
  `SELECT (SELECT count(*)::int FROM interface_instances WHERE tenant_id = $1) AS instances,
          (SELECT count(*)::int FROM interface_bindings WHERE tenant_id = $1) AS bindings`, [seed.tenantId]))[0];
const storedPreview = async (harness: Harness, runner: QueryRunner, id: string) => {
  const { AiMutationPreview } = require('../ai-mutation-preview.entity');
  return runner.manager.getRepository(AiMutationPreview).findOneByOrFail({ id });
};
const end = (application: string, environment?: string) => ({ application, ...(environment ? { environment } : {}) });
const path = (seed: Seed, environment?: string) => [
  { leg: 'extract', source: end(seed.apps.erp, environment), target: end(seed.apps.hub, environment) },
  { leg: 'load', source: end(seed.apps.hub, environment), target: end(seed.apps.warehouse, environment) },
];

/** Two bindings: the server's preview and fingerprint on the card, the writes audited `ai_chat` with the card's id. */
async function testTwoBindings(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const preview = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: path(seed) });
    const stored = await storedPreview(harness, runner, preview.preview_id);
    assert.ok(typeof stored.mutation_input.fingerprint === 'string' && stored.mutation_input.fingerprint.length > 0, 'the fingerprint of the server');
    assert.deepEqual(stored.mutation_input.command.bindings.map((row: any) => row.source_instance_id),
      [seed.deployments['erp:prod'], seed.deployments['hub:prod']]);
    assert.equal(preview.summary, `Create the Prod instance of ${seed.ref}.`);
    const text = preview.changes.interface_instance.to as string;
    assert.match(text, /^New Prod instance\nLifecycle: .+\.\n\nBindings:\n- Extract: .*ERP.* · Prod → .*Hub.* · Prod\n- Load: .*Hub.* · Prod → .*Warehouse.* · Prod$/);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(JSON.stringify(preview.changes)), 'no raw id on the card');

    const executed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(executed.status, 'executed', executed.error_message);
    assert.deepEqual(await written(runner, seed), { instances: 1, bindings: 2 });
    const history = await runner.query(
      `SELECT table_name, source, source_ref, user_id FROM audit_log WHERE tenant_id = $1 AND table_name IN ('interface_instances', 'interface_bindings')
        ORDER BY table_name`, [seed.tenantId]);
    assert.equal(history.length, 3);
    for (const entry of history) assert.deepEqual([entry.source, entry.source_ref, entry.user_id], ['ai_chat', preview.preview_id, seed.users.member]);
  });
}

/** A QA instance on Prod deployments: the gap on the card, approved with the fingerprint (no 409 confirmation). */
async function testQaOnProd(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const preview = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'qa', name: 'Recette', bindings: path(seed, 'prod') });
    const text = preview.changes.interface_instance.to as string;
    assert.match(text, /^New QA instance "Recette"/);
    assert.match(text, /- Extract: .* · Prod → .* · Prod \(outside the environment of the instance\)/);
    assert.match(text, /Approving confirms the environment gaps marked above\.$/);
    const fr = harness.operation.presentPreview(await storedPreview(harness, runner, preview.preview_id), 'fr');
    assert.match(fr.changes.interface_instance.to, /^Nouvelle instance QA « Recette »/);
    assert.match(fr.changes.interface_instance.to, /hors du rattachement de l'instance/);
    assert.equal(fr.summary, `Création de l'instance QA « Recette » de ${seed.ref}.`);
    const executed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(executed.status, 'executed', executed.error_message);
    const rows = await runner.query('SELECT environment, source_instance_id FROM interface_bindings WHERE tenant_id = $1 ORDER BY source_instance_id', [seed.tenantId]);
    assert.ok(rows.every((row: any) => row.environment === 'qa'));
    assert.deepEqual(rows.map((row: any) => row.source_instance_id).sort(), [seed.deployments['erp:prod'], seed.deployments['hub:prod']].sort());
  });
}

/**
 * An environment with an instance: a name is asked, then the card says it; two instances are read by
 * name, never chosen. The interface then has two Prod instances: its route changes on the screen only.
 */
async function testAmbiguityAndRouteRefusal(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const [extract, load] = path(seed);
    const first = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [extract] });
    assert.equal((await harness.previews.executePreview(ctx, first.preview_id)).status, 'executed');
    const create = { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [load] };
    await rejects(() => harness.tools.execute(ctx, TOOL, create), /already has 1 instance in prod: give this one a name that tells it apart\.$/);
    const second = await card(harness, ctx, { ...create, name: 'North' });
    assert.match(second.changes.interface_instance.to, /Prod already has 1 instance: this one is told apart by its name\./);
    assert.equal((await harness.previews.executePreview(ctx, second.preview_id)).status, 'executed');

    const { pickAttachmentInstance, readAttachmentInstances } = require('../mutation/ai-interface-change');
    const rows = await readAttachmentInstances(ctx, seed.interfaceId, 'prod');
    assert.throws(() => pickAttachmentInstance(rows, undefined, `${seed.ref} in prod`),
      { message: `${seed.ref} in prod has 2 instances (one without a name, "North"): say which one by its name.` });
    assert.equal(pickAttachmentInstance(rows, ' north ', 'x').name, 'North');

    // IF-I21: update_business_record meets INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED at its approval.
    await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [seed.tenantId, `Lake ${tag()}`]);
    const lake = (await runner.query(`SELECT name FROM applications WHERE tenant_id = $1 AND name LIKE 'Lake %'`, [seed.tenantId]))[0].name;
    const route = await harness.tools.execute(ctx, 'update_business_record', { entity_type: 'interfaces', ref: seed.ref, fields: { target_application: lake } }) as any;
    const failed = await harness.previews.executePreview(ctx, route.preview_id) as any;
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error_message, ROUTE);
    assert.equal(failed.error_is_technical, false);
  });
}

/** The state changed between the card and its approval: 409 with its preview, nothing written, what differs said. */
async function testStaleCard(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const preview = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [path(seed)[0]] });
    await runner.query(`UPDATE app_instances SET environment = 'pre_prod' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.deployments['erp:prod']]);
    const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error_is_technical, false);
    assert.equal(failed.error_message, `${STALE}\n\nEnvironments now:\n- Extract: Pre-prod → Prod (was Prod → Prod)`);
    assert.deepEqual(await written(runner, seed), { instances: 0, bindings: 0 });
    const fr = harness.operation.presentPreview(await storedPreview(harness, runner, preview.preview_id), 'fr');
    assert.equal(fr.summary, "L'interface a changé depuis la préparation de cette carte : rien n'a été modifié. Demandez une nouvelle carte à Kad."
      + '\n\nEnvironnements désormais :\n- Extraction : Pré-prod → Prod (avant Prod → Prod)');
  });
}

/** A blocker of the server's preview refuses the card; a coded refusal at the approval is a sentence. */
async function testBlockerAndCodedRefusal(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    const wrong = { leg: 'extract', source: end(seed.apps.warehouse), target: end(seed.apps.hub) };
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [wrong] }),
      'This change cannot be made. extract leg: This deployment is not a deployment of the application of this end.');
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'create_instance', interface: seed.ref, environment: 'prod' }),
      'An instance is created with at least one binding: name a leg of the interface and its two deployments (source and target).');
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM ai_mutation_previews WHERE tenant_id = $1', [seed.tenantId]))[0].n, 0);

    const preview = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [path(seed)[0]] });
    await runner.query('DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.deployments['erp:prod']]);
    const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(failed.status, 'failed');
    assert.ok(failed.error_message.startsWith(REFUSED), failed.error_message);
    assert.ok(!/INTERFACE_|[0-9a-f]{8}-[0-9a-f]{4}/.test(failed.error_message), 'no code, no id');
    assert.deepEqual(await written(runner, seed), { instances: 0, bindings: 0 });
  });
}

/** Rights: a reader is not offered the tool nor given a card; a right lost before the approval refuses it. */
async function testRights(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const input = { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [path(seed)[0]] };
    const reader = context(seed, runner, seed.users.reader);
    await ensureConversation(reader);
    assert.ok(!(await harness.tools.listAvailableTools(reader)).some((tool: any) => tool.name === TOOL), 'a reader is not offered the tool');
    await rejects(() => harness.previews.createPreview(reader, TOOL, input), /^You need the right to /);

    const ctx = context(seed, runner);
    const preview = await card(harness, ctx, input);
    await runner.query(`UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'`, [seed.tenantId, seed.roles.member]);
    await rejects(() => harness.previews.executePreview(ctx, preview.preview_id), /^You need the right to /);
    assert.deepEqual(await written(runner, seed), { instances: 0, bindings: 0 });
  });
}

/** Another tenant's interface and applications are never found. */
async function testOtherTenant(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'create_instance', interface: seed.otherRef, environment: 'prod', bindings: [path(seed)[0]] }),
      /^No interfaces found matching/);
    const foreign = { leg: 'extract', source: end(seed.otherApp), target: end(seed.apps.hub) };
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [foreign] }),
      /^No applications found matching/);
  });
}

/** Switch off: the tool is absent and refused; a card prepared on and approved off writes nothing. */
async function testSwitchOff(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const input = { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [path(seed)[0]] };
    const preview = await card(harness, ctx, input);
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      assert.ok(!(await harness.tools.listAvailableTools(ctx)).some((tool: any) => tool.name === TOOL), 'absent while off');
      await rejects(() => harness.tools.execute(ctx, TOOL, input), 'AI tool is not available.');
      await rejects(() => harness.previews.createPreview(ctx, TOOL, input), OFF);
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed');
      assert.equal(failed.error_message, OFF);
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    assert.deepEqual(await written(runner, seed), { instances: 0, bindings: 0 });
  });
}

/** The three refusals "preview required" become a sentence, switch on only; translated. */
function testPreviewRequiredSentences(harness: Harness) {
  const { interfacePreviewRequiredMessage } = require('../mutation/ai-interface-change');
  const { applicationConflict } = require('../../applications/application-rules');
  const { previewErrorText, isFixedPreviewError } = require('../ai-write-texts');
  for (const code of ['INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED', 'INTERFACE_BINDING_PREVIEW_REQUIRED', 'deployment_environment_preview_required']) {
    const error = applicationConflict(code, 'raw English', {});
    const message = interfacePreviewRequiredMessage(error);
    assert.ok(message && isFixedPreviewError(message), code);
    for (const language of ['fr', 'de', 'es']) assert.notEqual(previewErrorText(language, message), message, `${code} ${language}`);
    harness.features.INTERFACE_TARGET_MODEL = false;
    assert.equal(interfacePreviewRequiredMessage(error), null, `${code}: off, the card fails as today`);
    harness.features.INTERFACE_TARGET_MODEL = true;
  }
}

async function run() {
  const harness = await createHarness();
  const before = harness.features.INTERFACE_TARGET_MODEL;
  harness.features.INTERFACE_TARGET_MODEL = true;
  try {
    testPreviewRequiredSentences(harness);
    await testTwoBindings(harness);
    await testQaOnProd(harness);
    await testAmbiguityAndRouteRefusal(harness);
    await testStaleCard(harness);
    await testBlockerAndCodedRefusal(harness);
    await testRights(harness);
    await testOtherTenant(harness);
    await testSwitchOff(harness);
  } finally {
    harness.features.INTERFACE_TARGET_MODEL = before;
    await harness.app.close();
  }
  console.log('ai-interface-instance-writes.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
