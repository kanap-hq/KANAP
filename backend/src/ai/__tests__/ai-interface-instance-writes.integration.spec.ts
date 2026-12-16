import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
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
// - The route change of `update_business_record` that needs the screen's preview fails in a sentence (IF-I21);
//   a deployment's environment its interface instances hold is refused at the card (IF-D06).
// - Companies: a deployment is designated and named by its companies for a person who reads them only.
// - What the card shows beyond the fingerprint (instances of the environment, a same name, the
//   interface's lifecycle) is read again at the approval.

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
const DEPLOYMENT_MOVE = 'The environment of a deployment that interfaces use is not changed, so nothing was prepared. '
  + 'Create a deployment in the other environment, then attach the bindings of the interfaces to it.';
const ROUTE = 'This change of route reaches shared or several instances of the interface, so nothing was changed. Ask Kad to change the route of the interface: its card shows what the change removes.';
const ROUTE_FIELDS = 'The route type, source, target and middleware applications of an interface are changed with change_interface_route, '
  + 'whose card shows what the change removes; nothing was prepared. Change the other fields of the interface without them.';

type Harness = {
  app: any; dataSource: DataSource; tools: any; previews: any; operation: any; policy: any; changes: any; features: { INTERFACE_TARGET_MODEL: boolean };
};
type Seed = {
  tenantId: string; otherApp: string; /** The other tenant's interface, by name (its INT-n may be this tenant's too). */ otherRef: string; ref: string; interfaceId: string;
  otherCompany: string; users: Record<'member' | 'reader' | 'companies', string>; roles: Record<'member' | 'reader' | 'companies', string>;
  apps: Record<'erp' | 'hub' | 'warehouse' | 'archive', string>; appIds: string[]; deployments: Record<string, string>;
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
  return { interfaceId: String(row.id), ref: String(row.interface_reference), name: String(row.name), deployments, appIds: apps };
}

async function seedGraph(runner: QueryRunner): Promise<Seed> {
  const t = tag();
  const otherTenant = await seedTenant(runner, `if08f-other-${t}`);
  const other = await seedInterface(runner, otherTenant, [`Other ERP ${t}`, `Other Hub ${t}`, `Other Warehouse ${t}`]);
  await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Paris')`, [otherTenant, `Foreign Co ${t}`]);
  const tenantId = await seedTenant(runner, `if08f-${t}`);
  const apps = { erp: `ERP ${t}`, hub: `Hub ${t}`, warehouse: `Warehouse ${t}`, archive: `Archive ${t}` };
  const seeded = await seedInterface(runner, tenantId, Object.values(apps));
  const roles = {
    member: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member' }),
    reader: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'reader' }),
    companies: await seedRole(runner, tenantId, { ai_chat: 'member', applications: 'member', companies: 'reader' }),
  };
  const users = {
    member: await seedUser(runner, tenantId, roles.member), reader: await seedUser(runner, tenantId, roles.reader),
    companies: await seedUser(runner, tenantId, roles.companies),
  };
  return {
    tenantId, otherApp: `Other ERP ${t}`, otherRef: other.name, otherCompany: `Foreign Co ${t}`, ref: seeded.ref, interfaceId: seeded.interfaceId,
    users, roles, apps, appIds: seeded.appIds, deployments: seeded.deployments,
  };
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
  const { AiPolicyService } = require('../ai-policy.service');
  const { InterfaceChangesService } = require('../../interface-changes/interface-changes.service');
  // The whole application: AiModule imports InterfaceChangesModule without a cycle.
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), previews: app.get(AiMutationPreviewService),
    operation: app.get(ChangeInterfaceInstancesAiMutationOperation, { strict: false }), features: Features,
    policy: app.get(AiPolicyService, { strict: false }), changes: app.get(InterfaceChangesService, { strict: false }),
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

    // update_business_record leaves an interface's route to change_interface_route: switch on, refused at the card, the whole
    // request as a refused field is (another field with it too); another field alone as before. Off, as before.
    await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [seed.tenantId, `Lake ${tag()}`]);
    const lake = (await runner.query(`SELECT name FROM applications WHERE tenant_id = $1 AND name LIKE 'Lake %'`, [seed.tenantId]))[0].name;
    const record = (fields: Record<string, unknown>) => harness.tools.execute(ctx, 'update_business_record', { entity_type: 'interfaces', ref: seed.ref, fields }) as any;
    for (const fields of [{ target_application: lake }, { name: 'Renamed', target_application: lake }, { middleware_applications: [] }, { integration_route_type: 'direct' }]) {
      await rejects(() => record(fields), ROUTE_FIELDS);
    }
    const renamed = await record({ business_purpose: 'Stock and orders' });
    assert.equal((await harness.previews.executePreview(ctx, renamed.preview_id)).status, 'executed');
    harness.features.INTERFACE_TARGET_MODEL = false;
    let prepared: any;
    try {
      const off = await record({ target_application: lake });
      assert.equal((await harness.previews.executePreview(ctx, off.preview_id)).error_message,
        'This change reaches shared or several flows of the interface. Preview it before applying it.', 'off, the card fails as before');
      prepared = await record({ target_application: lake });
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    // A card prepared off and approved on: the route card's sentence, never the server's.
    const failed = await harness.previews.executePreview(ctx, prepared.preview_id) as any;
    assert.deepEqual([failed.status, failed.error_message, failed.error_is_technical], ['failed', ROUTE, false]);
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
      /^This change cannot be made\. extract leg: The source deployment "APP-\d+ - Warehouse .* · Prod" is not a deployment of the application of its end\.$/);

    // A blocker of a code the assistant does not know (fabricated in the service's answer: every code
    // `create_instance` meets is worded): said without the server's message.
    const original = harness.changes.preview;
    harness.changes.preview = async (...args: unknown[]) => {
      const answer = await original.apply(harness.changes, args);
      return { ...answer, blockers: [{ code: 'INTERFACE_SOMETHING_NEW', message: 'Server words Acme Secret', params: { binding: 'new:0' } }] };
    };
    try {
      await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [path(seed)[0]] }),
        'This change cannot be made. extract leg: A rule of the interface refuses it; the Environments tab of the interface shows why.');
    } finally {
      harness.changes.preview = original;
    }
    await rejects(() => harness.tools.execute(ctx, TOOL, { action: 'create_instance', interface: seed.ref, environment: 'prod' }),
      'An instance is created with at least one binding: name a leg of the interface and its two deployments (source and target).');
    assert.equal((await runner.query('SELECT count(*)::int AS n FROM ai_mutation_previews WHERE tenant_id = $1', [seed.tenantId]))[0].n, 0);

    // A 409 `retry` of the commands (fabricated in their answer: a concurrent change of the locked scope): the card stays to approve.
    const busy = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [path(seed)[1]] });
    const apply = harness.changes.apply;
    harness.changes.apply = async () => { throw new ConflictException({ code: 'retry', message: 'The interface changed meanwhile. Reload the page.' }); };
    try {
      const pending = await harness.previews.executePreview(ctx, busy.preview_id) as any;
      assert.equal(pending.status, 'pending');
      assert.equal(pending.error_message, BUSY);
    } finally {
      harness.changes.apply = apply;
    }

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

/**
 * T1: two Prod deployments of ERP that only their companies tell apart. Without the right on companies,
 * neither the refusal nor the card names a company and none is designated by company; with it, the
 * deployment of a company is designated and named.
 */
async function testDeploymentCompanies(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const [erp] = seed.appIds;
    const company = async (name: string) => (await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Paris') RETURNING id`, [seed.tenantId, name]))[0].id as string;
    const acmeName = `Acme Secret ${tag()}`;
    const acme = await company(acmeName);
    const other = await company(`Group ${tag()}`);
    for (const id of [acme, other]) await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, erp, id]);
    const second = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [seed.tenantId, erp]);
    await runner.query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', [seed.tenantId, erp, second, acme]);
    const base = { action: 'create_instance', interface: seed.ref, environment: 'prod' };
    const extract = (source: Record<string, unknown>) => ({ ...base, bindings: [{ leg: 'extract', source: { application: seed.apps.erp, ...source }, target: end(seed.apps.hub) }] });
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    // T1a: the tie is refused without naming the companies.
    const message = await rejects(() => harness.tools.execute(ctx, TOOL, extract({})),
      /^2 deployments of .* in prod are told apart only by the companies they serve, which this person does not read: nothing was prepared\./);
    assert.ok(!message.includes(acmeName));
    // T1b: no designation by company without the right, whether the company exists or not.
    const refusal = 'The companies a deployment serves are read with the right on companies (Master data, reader level), which this person does not have: nothing was prepared.';
    await rejects(() => harness.tools.execute(ctx, TOOL, extract({ company: acmeName })), refusal);
    await rejects(() => harness.tools.execute(ctx, TOOL, extract({ company: 'No Such Co' })), refusal);
    // T1c: named, the deployment is designated; the card names no company.
    await runner.query(`UPDATE app_instances SET name = 'Europe' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, second]);
    const named = await card(harness, ctx, extract({ deployment: 'Europe' }));
    const text = named.changes.interface_instance.to as string;
    assert.match(text, /- Extract: .*ERP.* · Prod · Europe → /);
    assert.ok(!text.includes(acmeName), 'no company on the card');
    // With the right: the deployment of a company, named on the card.
    const reads = context(seed, runner, seed.users.companies);
    await runner.query(`UPDATE app_instances SET name = NULL WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, second]);
    const byCompany = await card(harness, reads, extract({ company: acmeName }));
    assert.ok((byCompany.changes.interface_instance.to as string).includes(acmeName));
    assert.equal((await storedPreview(harness, runner, byCompany.preview_id)).mutation_input.command.bindings[0].source_instance_id, second);

    // N1f: a blocker of the preview (rule I3: the interface serves only Beta) names the deployment as the person reads it.
    const betaName = `Beta Secret ${tag()}`;
    const beta = await company(betaName);
    await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, erp, beta]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [seed.tenantId, seed.interfaceId, beta]);
    await runner.query(`UPDATE app_instances SET name = 'Europe' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, second]);
    const outOfRule = /^This change cannot be made\. extract leg: The source deployment "APP-\d+ - ERP .* · Prod · Europe.*" serves none of the companies of this interface: choose a deployment that serves one of them\.$/;
    const without = await rejects(() => harness.tools.execute(ctx, TOOL, extract({ deployment: 'Europe' })), outOfRule);
    assert.ok(!without.includes(acmeName) && !without.includes(betaName), without);
    const withRight = await rejects(() => harness.tools.execute(context(seed, runner, seed.users.companies), TOOL, extract({ deployment: 'Europe' })), outOfRule);
    assert.ok(withRight.includes(acmeName), withRight);
  });
}

/** T1x: a restriction to companies by a person who does not read them: one refusal, whatever the name. */
async function testRestrictionWithoutCompaniesRight(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    await ensureConversation(ctx);
    const own = `Twin Co ${tag()}`;
    await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon')`, [seed.tenantId, own]);
    const base = { action: 'create_instance', interface: seed.ref, environment: 'qa', bindings: [path(seed)[0]] };
    const messages = [];
    for (const name of [seed.otherCompany, 'No Such Co', own]) {
      try { await harness.tools.execute(ctx, TOOL, { ...base, companies: [name] }); messages.push('prepared'); } catch (error: any) { messages.push(error.message); }
    }
    assert.match(messages[0], /^You need the right to /);
    assert.deepEqual(new Set(messages).size, 1, `one refusal: ${messages.join(' | ')}`);
    assert.ok(!messages[0].includes(own) && !messages[0].includes(seed.otherCompany));
  });
}

/** T2: the lifecycle left out is the interface's; changed between the card and the approval, nothing is written. */
async function testLifecycleDrift(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const preview = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', bindings: [path(seed)[0]] });
    assert.ok(!('lifecycle' in (await storedPreview(harness, runner, preview.preview_id)).mutation_input.command));
    await runner.query(`UPDATE interfaces SET lifecycle = 'retired' WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, seed.interfaceId]);
    const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error_message, STALE);
    assert.deepEqual(await written(runner, seed), { instances: 0, bindings: 0 });
  });
}

/** T3a, T3b: an instance created in the same environment between the card and the approval (unnamed, or of the card's name). */
async function testPeerAfterCard(harness: Harness) {
  for (const name of [undefined, 'North']) {
    await withSeed(harness, async (runner, seed) => {
      const ctx = context(seed, runner);
      const [extract] = path(seed);
      const preview = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', ...(name ? { name } : {}), bindings: [extract] });
      const { interfaceChangeReader } = require('../mutation/ai-interface-change');
      const reader = await interfaceChangeReader(harness.policy, ctx);
      const [leg] = await runner.query(`SELECT id FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'load'`, [seed.tenantId, seed.interfaceId]);
      const command = { operation: 'create_instance', interface_id: seed.interfaceId, environment: 'prod', ...(name ? { name } : {}),
        bindings: [{ interface_leg_id: leg.id, source_instance_id: seed.deployments['hub:prod'], target_instance_id: seed.deployments['warehouse:prod'] }] };
      const screen = await harness.changes.preview({ command }, reader, { manager: runner.manager });
      await harness.changes.apply({ command, fingerprint: screen.fingerprint }, reader, { manager: runner.manager });
      const failed = await harness.previews.executePreview(ctx, preview.preview_id) as any;
      assert.equal(failed.status, 'failed', `${name ?? 'unnamed'}: refused`);
      assert.equal(failed.error_message, STALE);
      assert.deepEqual(await written(runner, seed), { instances: 1, bindings: 1 }, 'only the screen\'s instance');
    });
  }
}

/** T9b: the environment of a deployment whose interface instance needs a preview: refused at the card, in a sentence; off, as before. */
async function testDeploymentEnvironmentRefusal(harness: Harness) {
  await withSeed(harness, async (runner, seed) => {
    const ctx = context(seed, runner);
    const first = await card(harness, ctx, { action: 'create_instance', interface: seed.ref, environment: 'prod', name: 'Main', bindings: [path(seed)[0]] });
    assert.equal((await harness.previews.executePreview(ctx, first.preview_id)).status, 'executed');
    const move = { entity_type: 'applications', ref: seed.apps.erp, relation: 'deployments', add: [{ deployment_id: seed.deployments['erp:prod'], environment: 'pre_prod' }] };
    await rejects(() => harness.tools.execute(ctx, 'update_entity_relations', move),
      DEPLOYMENT_MOVE);
    const { previewErrorText } = require('../ai-write-texts');
    assert.equal(previewErrorText('fr', DEPLOYMENT_MOVE), "L'environnement d'un déploiement utilisé par des interfaces ne se change pas : rien n'a été préparé. "
      + "Créez un déploiement dans l'autre environnement, puis rattachez-y les liaisons des interfaces.");
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      await rejects(() => harness.tools.execute(ctx, 'update_entity_relations', move), 'The interfaces of this deployment need a preview of this change of environment.');
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    // The guard lit between the card and its approval (a shared configuration now names the deployment): on, the
    // sentence of the preparation; off, as before.
    const cards = [];
    for (const environment of ['test', 'dev']) {
      const other = context(seed, runner);
      await ensureConversation(other);
      const prepared = await harness.tools.execute(other, 'update_entity_relations', { entity_type: 'applications', ref: seed.apps.erp, relation: 'deployments',
        add: [{ deployment_id: seed.deployments['erp:qa'], environment }] }) as any;
      assert.equal(prepared.status, 'pending');
      cards.push([other, prepared] as const);
    }
    const definition = await one(runner, `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
      trigger_type, integration_pattern, data_format) VALUES ($1, 'Feed', 'extract', $2, $3, 'schedule', 'batch', 'json') RETURNING id`, [seed.tenantId, seed.appIds[0], seed.appIds[1]]);
    await runner.query(`INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status) VALUES ($1, $2, $3, $4, 'active')`,
      [seed.tenantId, definition, seed.deployments['erp:qa'], seed.deployments['hub:qa']]);
    const on = await harness.previews.executePreview(cards[0][0], cards[0][1].preview_id) as any;
    assert.deepEqual([on.status, on.error_message, on.error_is_technical], ['failed', DEPLOYMENT_MOVE, false]);
    harness.features.INTERFACE_TARGET_MODEL = false;
    try {
      const off = await harness.previews.executePreview(cards[1][0], cards[1][1].preview_id) as any;
      assert.deepEqual([off.status, off.error_message], ['failed', 'The interfaces of this deployment need a preview of this change of environment.']);
    } finally {
      harness.features.INTERFACE_TARGET_MODEL = true;
    }
    const [qa] = await runner.query('SELECT environment FROM app_instances WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.deployments['erp:qa']]);
    assert.equal(qa.environment, 'qa', 'nothing written');
  });
}

async function run() {
  const harness = await createHarness();
  const before = harness.features.INTERFACE_TARGET_MODEL;
  harness.features.INTERFACE_TARGET_MODEL = true;
  try {
    await testTwoBindings(harness);
    await testQaOnProd(harness);
    await testAmbiguityAndRouteRefusal(harness);
    await testStaleCard(harness);
    await testBlockerAndCodedRefusal(harness);
    await testRights(harness);
    await testOtherTenant(harness);
    await testSwitchOff(harness);
    await testDeploymentCompanies(harness);
    await testRestrictionWithoutCompaniesRight(harness);
    await testLifecycleDrift(harness);
    await testPeerAfterCard(harness);
    await testDeploymentEnvironmentRefusal(harness);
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
