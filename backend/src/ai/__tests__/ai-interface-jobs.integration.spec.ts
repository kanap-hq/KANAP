import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// Kad changes the jobs of an interface (`change_interface_jobs`) under the person's approval, through the commands of the
// Instances tab.
//
// - A new job on a flow: the card says what the server gives it by itself (role, values of the leg), the database holds it.
// - An existing job, by its name and place or from another interface; two of one name told apart by their place.
// - A change for every interface that has the job, named on the card; a name or place of its own for this interface alone.
// - A message linked and unlinked; a job removed, deleted with its settings when no other flow has it.
// - The addresses held are never told: the card says that it replaces a value, never which one.
// - A change between the card and its approval refuses; rights: reader, restricted contributor, servers without the right on
//   infrastructure, another tenant.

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

const TOOL = 'change_interface_jobs';
const UNDO = 'Kad cannot undo this change.';
const STALE = 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.';

type Role = 'member' | 'reader' | 'contributor' | 'bare';
type Harness = { app: any; dataSource: DataSource; tools: any; previews: any; operation: any; policy: any };
type Intf = { id: string; ref: string; name: string; label: string; extract: string; load: string };
type Seed = { tenantId: string; t: string; a: Intf; b: Intf; elsewhere: string; users: Record<Role, string>; deployments: Record<string, string>; server: string; shared: string; own: string; message: string };

const tag = () => randomUUID().replace(/-/g, '').slice(0, 8);
const one = async (runner: QueryRunner, sql: string, params: unknown[]) => String((await runner.query(sql, params))[0].id);

async function seedTenant(runner: QueryRunner, slug: string): Promise<string> {
  const tenantId = randomUUID();
  await runner.query(`INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at) VALUES ($1, $2::text, $2::text, 'active',
    '{"reporting_currency":"EUR","default_spend_currency":"EUR","default_capex_currency":"EUR"}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`, [tenantId, slug]);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  const model = await one(runner, `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
    VALUES ($1, 'm', 'custom', 'm', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`, [tenantId]);
  await runner.query(`INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
    VALUES ($1, true, true, false, false, $2, now(), now())`, [tenantId, model]);
  return tenantId;
}

/**
 * Two interfaces, ERP → Hub → Shop, each with a Prod instance of an extract and a load. "EXPORT" runs on the ERP and is on the
 * extract of both; "LOCAL" has no place and is on the load of A alone, with addresses. The server SRV runs nothing yet.
 */
async function seedGraph(runner: QueryRunner): Promise<Seed> {
  const t = tag();
  const other = await seedTenant(runner, `jobs-other-${t}`);
  const [elsewhere] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, data_category, integration_route_type, lifecycle)
    VALUES ($1, $2, 'x', 'operational', 'direct', 'active') RETURNING name`, [other, `Elsewhere ${t}`]);
  const tenantId = await seedTenant(runner, `jobs-${t}`);
  const apps: string[] = [];
  const deployments: Record<string, string> = {};
  for (const name of ['ERP', 'Hub', 'Shop']) {
    apps.push(await one(runner, 'INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [tenantId, name, name === 'Hub']));
    deployments[name] = await one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [tenantId, apps[apps.length - 1]]);
  }
  const role = async (permissions: Record<string, string>, name = `Role ${tag()}`) => {
    const id = await one(runner, `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
      VALUES ($1, $2, $3, 'r', false, false, now(), now()) RETURNING id`, [randomUUID(), tenantId, name]);
    for (const [resource, level] of Object.entries(permissions)) {
      await runner.query('INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())', [randomUUID(), tenantId, id, resource, level]);
    }
    return one(runner, `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
      VALUES ($1, $2, 'Ada', 'Tester', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`, [randomUUID(), tenantId, `user-${tag()}@example.test`, id]);
  };
  const users = {
    member: await role({ ai_chat: 'member', applications: 'member', companies: 'reader', infrastructure: 'reader' }), reader: await role({ ai_chat: 'member', applications: 'reader' }),
    contributor: await role({ ai_chat: 'member', applications: 'member' }, 'Business Contributor'), bare: await role({ ai_chat: 'member', applications: 'member' }),
  };
  const intf = async (name: string): Promise<Intf> => {
    const [row] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
      VALUES ($1, $2, 'Stock', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id, interface_reference AS ref, name`, [tenantId, name, apps[0], apps[2]]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, row.id, apps[1]]);
    const instance = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, [tenantId, row.id]);
    const flow = async (type: string, order: number, from: string, to: string) => {
      const leg = await one(runner, `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
        VALUES ($1, $2, $3, $4, $5, 'scheduled', 'etl_batch', 'json', $6) RETURNING id`,
      [tenantId, row.id, type, type === 'extract' ? 'source' : 'middleware', type === 'extract' ? 'middleware' : 'target', order]);
      return one(runner, `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, $4, 'prod', $5, $6, 'active') RETURNING id`, [tenantId, row.id, instance, leg, deployments[from], deployments[to]]);
    };
    return { ...row, label: `${row.ref} - ${row.name}`, extract: await flow('extract', 0, 'ERP', 'Hub'), load: await flow('load', 1, 'Hub', 'Shop') };
  };
  const [a, b] = [await intf(`Stock ${t}`), await intf(`Orders ${t}`)];
  const job = (name: string, place: string | null, more: Record<string, string> = {}) => one(runner, `INSERT INTO interface_jobs (tenant_id, name, roles, runner_instance_id, trigger_type, source_addresses, notes)
    VALUES ($1, $2, '{extract}', $3, 'scheduled', $4, $5) RETURNING id`, [tenantId, name, place, more.source ?? null, more.notes ?? null]);
  const shared = await job('EXPORT', deployments.ERP), own = await job('LOCAL', null, { source: 'sftp://secret.example.test/in', notes: 'Night' });
  for (const [row, binding, id] of [[a, a.extract, shared], [b, b.extract, shared], [a, a.load, own]] as const) {
    await runner.query('INSERT INTO interface_binding_jobs (tenant_id, interface_id, binding_id, job_id, position) VALUES ($1, $2, $3, $4, 0)', [tenantId, row.id, binding, id]);
  }
  const message = await one(runner, `INSERT INTO interface_mapping_sets (tenant_id, interface_id, name) VALUES ($1, $2, 'Stocks') RETURNING id`, [tenantId, a.id]);
  const server = await one(runner, `INSERT INTO assets (tenant_id, name, kind, status, environment, provider) VALUES ($1, 'SRV', 'vm', 'active', 'prod', 'on_prem') RETURNING id`, [tenantId]);
  return { tenantId, t, a, b, elsewhere: elsewhere.name, users, deployments, server, shared, own, message };
}

const contextOf = (seed: Seed, runner: QueryRunner, userId: string) =>
  ({ tenantId: seed.tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: randomUUID(), manager: runner.manager });

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-jobs.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  return {
    app, dataSource: app.get(DataSource), tools: app.get(require('../ai-tool.registry').AiToolRegistry), previews: app.get(require('../ai-mutation-preview.service').AiMutationPreviewService),
    operation: app.get(require('../mutation/operations/change-interface-jobs.ai-mutation-operation').ChangeInterfaceJobsAiMutationOperation, { strict: false }),
    policy: app.get(require('../ai-policy.service').AiPolicyService, { strict: false }),
  };
}

/** One person at work: a card, its approval, a refusal. */
async function person(harness: Harness, runner: QueryRunner, seed: Seed, role: Role) {
  const ctx = contextOf(seed, runner, seed.users[role]);
  await runner.query(`INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source, created_at, updated_at)
    VALUES ($1, $2, $3, 'Jobs', 'custom', 'm', 'custom', now(), now())`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
  const ask = (input: Record<string, unknown>) => harness.tools.execute(ctx, TOOL, { interface: seed.a.ref, ...input });
  const card = async (input: Record<string, unknown>, summary: string, text: string) => {
    const preview = await ask(input) as any;
    assert.equal(preview.status, 'pending');
    const said = JSON.stringify(preview);
    assert.ok(!said.includes('secret.example.test'), 'an address held is never told');
    assert.equal(preview.summary, summary);
    assert.equal(preview.changes.interface_job.to, `${text}\n\n${UNDO}`);
    for (const language of ['fr', 'de', 'es']) {
      const stored = await runner.manager.getRepository(require('../ai-mutation-preview.entity').AiMutationPreview).findOneByOrFail({ id: preview.preview_id });
      const shown = harness.operation.presentPreview(stored, language);
      assert.ok(!/undefined|\{[jr]\}|null/.test(shown.summary + shown.changes.interface_job.to), `${language}: ${shown.changes.interface_job.to}`);
    }
    return preview.preview_id as string;
  };
  const approve = async (id: string) => harness.previews.executePreview(ctx, id) as Promise<any>;
  const done = async (id: string) => { const row = await approve(id); assert.equal(row.status, 'executed', row.error_message); return row; };
  const refused = async (input: Record<string, unknown>, pattern: RegExp) => {
    let thrown: any = null;
    try { await ask(input); } catch (error) { thrown = error; }
    assert.ok(thrown, `expected a refusal ${pattern}`);
    assert.match(thrown.message, pattern);
    assert.ok(!thrown.message.includes('secret.example.test'));
  };
  return { card, approve, done, refused };
}

const jobsOf = async (runner: QueryRunner, seed: Seed, binding: string) => runner.query(`SELECT j.* FROM interface_binding_jobs l JOIN interface_jobs j ON j.tenant_id = l.tenant_id AND j.id = l.job_id
  WHERE l.tenant_id = $1 AND l.binding_id = $2 ORDER BY l.position`, [seed.tenantId, binding]) as Promise<any[]>;
const audited = async (runner: QueryRunner, seed: Seed, id: string) => (await runner.query(
  `SELECT table_name, action FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat' AND source_ref = $2 ORDER BY 1, 2`, [seed.tenantId, id])).map((row: any) => `${row.table_name} ${row.action}`);

async function testAdd(harness: Harness, runner: QueryRunner, seed: Seed) {
  const { card, done, refused } = await person(harness, runner, seed, 'member');
  const extract = 'Flows (Prod):\n- Extract: APP-1 - ERP · Prod → APP-2 - Hub · Prod';
  await refused({ action: 'add', job: 'X' }, /^add names the environment/);
  await refused({ action: 'add', job: 'X', environment: 'prod' }, /several types of flow \(extract, load\)/);
  await refused({ action: 'add', job: 'X', environment: 'prod', leg: 'transform' }, /^This instance has no such flow; its flows: 1\. extract, 2\. load\.$/);
  await refused({ action: 'add', job: 'X', environment: 'prod', leg: 'load', message: 'Stocks' }, /^add does not take message\.$/);
  await refused({ action: 'add', job: 'X', environment: 'prod', leg: 'load', trigger_type: 'whenever' }, /trigger type/i);
  // The same job twice in one list.
  await refused({ action: 'add', job: 'export', environment: 'prod', leg: 'extract', runs_on: { application: 'ERP' } }, /^This change cannot be made\. A flow already has this job\.$/);

  // A new job, on a server, with its addresses; the second of its flow takes the role of its leg only.
  const id = await card({ action: 'add', job: 'CLEAN', environment: 'prod', leg: 'extract', runs_on: { server: 'SRV' }, trigger_type: 'event_based', source_addresses: ['/in/a', '/in/b'] },
    `Add the job "CLEAN" to ${seed.a.ref}.`,
    `Job: CLEAN\nRuns on: SRV (${(await runner.query('SELECT asset_reference AS r FROM assets WHERE id = $1', [seed.server]))[0].r})\nRole: Extract\nTrigger type: ${await label(runner, harness, seed, 'interfaceTriggerTypes', 'event_based')}\n`
      + `Source addresses: /in/a, /in/b\n\nThis is a new job.\n\n${extract} (jobs: EXPORT, CLEAN)`);
  assert.equal((await done(id)).summary, `Job "CLEAN" added to ${seed.a.ref}.`);
  const [, added] = await jobsOf(runner, seed, seed.a.extract);
  assert.deepEqual([added.name, added.roles, added.runner_asset_id, added.trigger_type, added.data_format, added.source_addresses], ['CLEAN', ['extract'], seed.server, 'event_based', null, '/in/a\n/in/b']);
  assert.deepEqual(await audited(runner, seed, id), ['interface_bindings update', 'interface_jobs create']);

  // The job that already has the name and the place, whatever its case; without a place, the one of the interface named.
  await refused({ interface: seed.b.ref, action: 'add', job: 'export', environment: 'prod', leg: 'load', runs_on: { application: 'ERP' }, notes: 'x' }, /add it without settings, then change it/);
  const load = 'Flows (Prod):\n- Load: APP-2 - Hub · Prod → APP-3 - Shop · Prod';
  await done(await card({ interface: seed.b.ref, action: 'add', job: 'export', environment: 'prod', leg: 'load', runs_on: { application: 'ERP' } }, `Add the job "EXPORT" to ${seed.b.ref}.`,
    `Job: EXPORT\nRuns on: ERP · Prod\n\nThis job already exists: it comes with its settings.\n\nAlso used by: ${seed.a.ref}\n\n${load} (jobs: EXPORT)`));
  assert.equal((await jobsOf(runner, seed, seed.b.load))[0].id, seed.shared);
  await done(await card({ interface: seed.b.ref, action: 'add', job: 'LOCAL', from_interface: seed.a.ref, environment: 'prod', leg: 'load' }, `Add the job "LOCAL" to ${seed.b.ref}.`,
    `Job: LOCAL\n\nThis job already exists: it comes with its settings.\n\nAlso used by: ${seed.a.ref}\n\n${load} (jobs: EXPORT, LOCAL)`));
  assert.equal((await jobsOf(runner, seed, seed.b.load))[1].id, seed.own);
  // A name without a place never links by itself: a new job, though A and B have one of that name.
  await runner.query('DELETE FROM interface_binding_jobs WHERE tenant_id = $1 AND binding_id = $2', [seed.tenantId, seed.b.extract]);
  await done(await card({ interface: seed.b.ref, action: 'add', job: 'LOCAL', environment: 'prod', leg: 'extract' }, `Add the job "LOCAL" to ${seed.b.ref}.`,
    `Job: LOCAL\nRuns on: none\nRole: Extract\nTrigger type: ${await label(runner, harness, seed, 'interfaceTriggerTypes', 'scheduled')}\nPattern: ${await label(runner, harness, seed, 'interfacePatterns', 'etl_batch')}\n`
      + `Output format: ${await label(runner, harness, seed, 'interfaceFormats', 'json')}\n\nThis is a new job.\n\n${extract} (jobs: LOCAL)`));
  const [fresh] = await jobsOf(runner, seed, seed.b.extract);
  assert.notEqual(fresh.id, seed.own);
  assert.deepEqual([fresh.roles, fresh.trigger_type, fresh.integration_pattern, fresh.data_format], [['extract'], 'scheduled', 'etl_batch', 'json'], 'the card said what the server gives');
  // Two of one name in one interface, neither with a place: only the screen tells them apart.
  await refused({ interface: seed.b.ref, action: 'change', job: 'LOCAL', notes: 'x' }, /has 2 jobs named "LOCAL" \(no place; no place\): only the Instances tab/);
}

async function testChange(harness: Harness, runner: QueryRunner, seed: Seed) {
  const { card, approve, done, refused } = await person(harness, runner, seed, 'member');
  await refused({ action: 'change', job: 'EXPORT', trigger_type: 'scheduled' }, /^The job already holds these values: nothing to change\.$/);
  await refused({ action: 'change', job: 'NOPE', notes: 'x' }, /has no job named "NOPE"; its jobs: .*EXPORT/);
  await refused({ action: 'change', job: 'EXPORT', notes: 'x', this_interface_only: true }, /goes with a new name or place alone/);
  // Every interface that has it.
  const id = await card({ action: 'change', job: 'export', trigger_details: 'Every hour', roles: ['extract', 'load'] }, `Change the job "EXPORT" of ${seed.a.ref}.`,
    `Job: EXPORT\nRuns on: ERP · Prod\nRole: Extract → Extract, Load\nTrigger details: none → Every hour\n\nThe change also applies to: ${seed.b.ref}`);
  await done(id);
  assert.equal((await jobsOf(runner, seed, seed.b.extract))[0].trigger_details, 'Every hour');
  assert.deepEqual(await audited(runner, seed, id), ['interface_jobs update', 'interface_jobs update'], 'one entry in each interface');
  // An address is written, and what it replaces is never told, on the card as when it is the same one.
  for (const address of ['sftp://new.example.test/in', 'sftp://new.example.test/in']) {
    await done(await card({ action: 'change', job: 'LOCAL', source_addresses: [address] }, `Change the job "LOCAL" of ${seed.a.ref}.`,
      `Job: LOCAL\nSource addresses: ${address} (replaces the current value)`));
  }
  assert.equal((await jobsOf(runner, seed, seed.a.load))[0].source_addresses, 'sftp://new.example.test/in');
  // A name another job has at that place.
  await runner.query(`INSERT INTO interface_jobs (tenant_id, name, runner_instance_id) VALUES ($1, 'TAKEN', $2)`, [seed.tenantId, seed.deployments.ERP]);
  await refused({ action: 'change', job: 'EXPORT', new_name: 'taken' }, /^This change cannot be made\. Another job already has this name at this place\.$/);
  // This interface alone: a job of its own, the same settings.
  await done(await card({ action: 'change', job: 'EXPORT', new_name: 'EXPORT_A', this_interface_only: true }, `Change the job "EXPORT" of ${seed.a.ref}.`,
    `Job: EXPORT\nRuns on: ERP · Prod\nJob name: EXPORT → EXPORT\\_A\n\n${seed.a.ref} gets its own job, with the same settings. The other interfaces keep theirs: ${seed.b.ref}`));
  const [mine] = await jobsOf(runner, seed, seed.a.extract), [theirs] = await jobsOf(runner, seed, seed.b.extract);
  assert.deepEqual([mine.name, mine.trigger_details, theirs.name, theirs.id], ['EXPORT_A', 'Every hour', 'EXPORT', seed.shared]);
  // Its place removed, then a change by somebody else before the approval.
  const stale = await card({ action: 'change', job: 'EXPORT_A', runs_on: null }, `Change the job "EXPORT_A" of ${seed.a.ref}.`, 'Job: EXPORT\\_A\nRuns on: ERP · Prod → none');
  await runner.query(`UPDATE interface_jobs SET notes = 'Changed', updated_at = clock_timestamp() WHERE tenant_id = $1 AND id = $2`, [seed.tenantId, mine.id]);
  const failed = await approve(stale);
  assert.deepEqual([failed.status, failed.error_message], ['failed', STALE]);
  assert.equal((await jobsOf(runner, seed, seed.a.extract))[0].runner_instance_id, seed.deployments.ERP, 'nothing written');
}

async function testMessagesAndRemoval(harness: Harness, runner: QueryRunner, seed: Seed) {
  const { card, done, refused } = await person(harness, runner, seed, 'member');
  await refused({ action: 'link_message', job: 'EXPORT' }, /names the message/);
  await refused({ action: 'link_message', job: 'EXPORT', message: 'Nope' }, /has no message named "Nope"; its messages: Stocks\.$/);
  await refused({ action: 'unlink_message', job: 'EXPORT', message: 'Stocks' }, /not linked/);
  const links = async () => (await runner.query('SELECT job_id FROM interface_job_messages WHERE tenant_id = $1 AND interface_id = $2', [seed.tenantId, seed.a.id])).map((row: any) => row.job_id);
  const link = await card({ action: 'link_message', job: 'EXPORT', message: 'stocks' }, `Link a message to the job "EXPORT" of ${seed.a.ref}.`,
    `Job: EXPORT\nRuns on: ERP · Prod\nMessage: Stocks\n\nAlso used by: ${seed.b.ref}`);
  await done(link);
  assert.deepEqual(await links(), [seed.shared]);
  assert.deepEqual(await audited(runner, seed, link), ['interface_job_messages create']);
  await refused({ action: 'link_message', job: 'EXPORT', message: 'Stocks' }, /already linked/);
  // Another interface has it: the job stays, its message links here go, and the card says so.
  await done(await card({ action: 'remove', job: 'EXPORT', environment: 'prod' }, `Remove the job "EXPORT" from ${seed.a.ref}.`,
    `Job: EXPORT\nRuns on: ERP · Prod\n\nAlso used by: ${seed.b.ref}\n\nFlows (Prod):\n- Extract: APP-1 - ERP · Prod → APP-2 - Hub · Prod (jobs: none)\n\nLoses its message links in ${seed.a.ref}: EXPORT`));
  assert.deepEqual([await links(), (await jobsOf(runner, seed, seed.b.extract))[0].id], [[], seed.shared]);
  // The last flow that had it: the job goes with its settings.
  await done(await card({ action: 'remove', job: 'LOCAL', environment: 'prod' }, `Remove the job "LOCAL" from ${seed.a.ref}.`,
    'Job: LOCAL\n\nFlows (Prod):\n- Load: APP-2 - Hub · Prod → APP-3 - Shop · Prod (jobs: none)\n\nDeleted with its settings: LOCAL'));
  assert.equal((await runner.query('SELECT count(*)::int AS n FROM interface_jobs WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.own]))[0].n, 0);
}

async function testRights(harness: Harness, runner: QueryRunner, seed: Seed) {
  const change = { action: 'change', job: 'EXPORT', notes: 'x' };
  for (const role of ['reader', 'contributor'] as const) await (await person(harness, runner, seed, role)).refused(change, /./);
  const member = await person(harness, runner, seed, 'member');
  await member.refused({ ...change, interface: seed.elsewhere }, /^No interfaces found/);
  // A server is neither chosen nor named without the right on infrastructure.
  await runner.query('UPDATE interface_jobs SET runner_instance_id = NULL, runner_asset_id = $3 WHERE tenant_id = $1 AND id = $2', [seed.tenantId, seed.shared, seed.server]);
  const bare = await person(harness, runner, seed, 'bare');
  await bare.refused({ action: 'add', job: 'X', environment: 'prod', leg: 'load', runs_on: { server: 'SRV' } }, /^Servers are read with the right on infrastructure/);
  await bare.done(await bare.card(change, `Change the job "EXPORT" of ${seed.a.ref}.`,
    `Job: EXPORT\nRuns on: a server you do not have access to\nNotes: none → x\n\nThe change also applies to: ${seed.b.ref}`));
  await member.done(await member.card({ ...change, notes: 'y' }, `Change the job "EXPORT" of ${seed.a.ref}.`,
    `Job: EXPORT\nRuns on: SRV (${(await runner.query('SELECT asset_reference AS r FROM assets WHERE id = $1', [seed.server]))[0].r})\nNotes: x → y\n\nThe change also applies to: ${seed.b.ref}`));
}

/** The name the workspace gives a code of its lists. */
async function label(runner: QueryRunner, harness: Harness, seed: Seed, list: string, code: string): Promise<string> {
  const settings = await harness.app.get(require('../../it-ops-settings/it-ops-settings.service').ItOpsSettingsService, { strict: false }).getSettings(seed.tenantId, { manager: runner.manager });
  return settings[list].find((row: { code: string }) => row.code === code).label;
}

void (async () => {
  const harness = await createHarness();
  try {
    for (const test of [testAdd, testChange, testMessagesAndRemoval, testRights]) {
      const runner = harness.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await test(harness, runner, await seedGraph(runner));
        console.log(`ok ${test.name}`);
      } catch (error) {
        console.error(`FAILED ${test.name}`, error);
        process.exitCode = 1;
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    }
  } finally {
    await harness.app.close();
  }
  process.exit(process.exitCode ?? 0);
})().catch((error) => { console.error(error); process.exit(1); });
