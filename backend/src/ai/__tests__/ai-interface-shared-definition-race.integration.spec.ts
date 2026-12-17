import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { EntityManager, QueryRunner } from 'typeorm';
import { assert, assertSucceeded, describe, pgCode, progress, runRaceSpecs, settle, sql, withRace, type Outcome, type Race } from '../../spend/__tests__/race-harness';

// The window between a card of `change_interface_shared_definition` and its approval, on two connections, in both
// orders: the Legs tab changes the half-interface for all (a value the card does not show) while a card changing it
// is approved; an interface attaches to a half-interface while a card deleting it is approved. Each approval runs the
// command's preview first, which takes the command's locks in its own order; the first party pauses holding them, the
// second waits; once let go, neither ends in a deadlock (40P01). The screen first: the approval is refused in the card's
// sentence and writes nothing. The approval first: it writes, then the screen writes on top or is refused cleanly.
// The same for a shared configuration: changed for all by the screen while a card changing it is approved; a network
// link added to it by the screen while a card deleting it is approved.

process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9000';
process.env.S3_BUCKET ||= 'test-bucket';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Operation = { prepareCreatePreview: (context: any, input: any) => Promise<any>; executePreview: (context: any, preview: any) => Promise<void> };
let app: any;
let operation: Operation;
let refusal: new (...args: any[]) => Error;
let retry: new (...args: any[]) => Error;
let changes: any;
let policy: any;

const one = async (runner: QueryRunner, text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
const context = (tenantId: string, userId: string, manager: EntityManager) =>
  ({ tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, conversationId: null, manager });

/** Interfaces A and B ERP → Warehouse through Hub; A's extract uses "ERP feed"; "Spare" is unused; an administrator of Applications; the two cards. */
async function world(race: Race) {
  return race.seedWith(async (runner) => {
    const tenantId = race.tenantId;
    const tag = randomUUID().slice(0, 8);
    const model = await one(runner, `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
      VALUES ($1, 'm', 'custom', 'm', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
      VALUES ($1, true, false, false, false, $2, now(), now())`, [tenantId, model]);
    const role = await one(runner, `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
      VALUES ($1, $2, $3, 'r', false, false, now(), now()) RETURNING id`, [randomUUID(), tenantId, `Role ${tag}`]);
    for (const [resource, level] of [['ai_chat', 'member'], ['applications', 'admin']]) {
      await runner.query(`INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())`,
        [randomUUID(), tenantId, role, resource, level]);
    }
    const userId = await one(runner, `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
      VALUES ($1, $2, 'Ada', 'Race', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`, [randomUUID(), tenantId, `race-${tag}@example.test`, role]);
    const apps: string[] = [];
    for (const name of ['ERP', 'Hub', 'Warehouse']) apps.push(await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, `${name} ${tag}`]));
    const intf = async (name: string) => {
      const id = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
        integration_route_type, lifecycle) VALUES ($1, $2, 'Stock', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`, [tenantId, `${name} ${tag}`, apps[0], apps[2]]);
      await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, id, apps[1]]);
      return one(runner, `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
        VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 0) RETURNING id`, [tenantId, id]);
    };
    const definition = (name: string) => one(runner, `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id,
      trigger_type, integration_pattern, data_format) VALUES ($1, $2, 'extract', $3, $4, 'scheduled', 'etl_batch', 'json') RETURNING id`, [tenantId, name, apps[0], apps[1]]);
    const [feed, spare] = [await definition('ERP feed'), await definition('Spare')];
    const deployment = (app: string, environment: string) => one(runner, 'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id',
      [tenantId, app, environment]);
    const config = async (environment: string) => one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, status)
      VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [tenantId, spare, await deployment(apps[0], environment), await deployment(apps[1], environment)]);
    const [spareProd, spareQa] = [await config('prod'), await config('qa')];
    const bus = await one(runner, `INSERT INTO connections (tenant_id, connection_reference, name, topology, risk_mode) VALUES ($1, 'CON-1', 'Bus', 'server_to_server', 'manual') RETURNING id`,
      [tenantId]);
    const ends = (environment: string) => ({ source: { application: `ERP ${tag}`, environment }, target: { application: `Hub ${tag}`, environment } });
    const legA = await intf('Movements');
    const legB = await intf('Orders');
    await runner.query(`UPDATE interface_legs SET shared_leg_id = $2, trigger_type = NULL, integration_pattern = NULL, data_format = NULL WHERE tenant_id = $1 AND id = $3`,
      [tenantId, feed, legA]);
    // The cards, prepared on committed data, kept as the preview service keeps them.
    const card = async (input: Record<string, unknown>) => {
      const prepared = await operation.prepareCreatePreview(context(tenantId, userId, runner.manager), input);
      return { id: randomUUID(), target_entity_id: prepared.targetEntityId, mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null };
    };
    return {
      userId, role, feed, spare, legB, spareProd, spareQa, bus,
      configUpdate: await card({ action: 'update_shared_config', middleware: `Hub ${tag}`, half_interface: 'Spare', ...ends('prod'), env_job_name: 'nightly' }),
      configDelete: await card({ action: 'delete_shared_config', middleware: `Hub ${tag}`, half_interface: 'Spare', ...ends('qa') }),
      update: await card({ action: 'update_shared_leg', middleware: `Hub ${tag}`, half_interface: 'ERP feed', name: 'ERP stream' }),
      delete: await card({ action: 'delete_shared_leg', middleware: `Hub ${tag}`, half_interface: 'Spare' }),
    };
  });
}

/** A screen command on its own connection, as the person: its preview, then its application with the fingerprint. */
async function screen(manager: EntityManager, tenantId: string, userId: string, command: Record<string, unknown>) {
  const { interfaceChangeReader } = require('../mutation/ai-interface-change');
  const reader = await interfaceChangeReader(policy, context(tenantId, userId, manager));
  const preview = await changes.preview({ command }, reader, { manager });
  return changes.apply({ command, fingerprint: preview.fingerprint }, reader, { manager });
}

/** The screen and the approval on two connections, the first pausing once it holds the lock of the shared resource (`table`). */
async function window(race: Race, w: Awaited<ReturnType<typeof world>>, order: 'screen' | 'approval', card: unknown, command: Record<string, unknown>,
  table = 'interface_shared_legs') {
  const tab = await race.open('the Legs tab');
  const approval = await race.open('the approval');
  const write = (manager: EntityManager) => screen(manager, race.tenantId, w.userId, command);
  const approve = (manager: EntityManager) => operation.executePreview(context(race.tenantId, w.userId, manager), card);
  const [first, second] = order === 'screen' ? [tab, approval] : [approval, tab];
  const held = race.gate(first, { label: `lock ${table}`, when: 'after', match: sql.lockOn(table) });
  const work1 = race.start(first, order === 'screen' ? write : approve);
  const paused = await progress(work1, { party: first, gate: held });
  assert.equal(paused, 'gated', `harness: the first party must pause holding its locks${paused === 'settled' ? ` (${describe(await settle(work1))})` : ''}`);
  const work2 = race.start(second, order === 'screen' ? approve : write);
  assert.equal(await progress(work2, { party: second }), 'blocked', 'the second waits on a lock of the first');
  held.release();
  const [done1, done2] = await Promise.all([settle(work1), settle(work2)]) as [Outcome, Outcome];
  for (const done of [done1, done2]) assert.notEqual(pgCode((done as any).error), '40P01', `a deadlock: ${describe(done)}`);
  assertSucceeded(done1, 'the first party');
  if (order === 'approval') return done2;
  // The approval met the command's `retry` (a user that appeared before its locks): the card stays to approve again, and then says the data changed.
  let last: Outcome = done2;
  if (!done2.ok && done2.error instanceof retry) last = await settle(race.start(approval, approve));
  assert.ok(!last.ok && last.error instanceof refusal, `the approval is refused in the card's sentence: ${describe(last)}`);
  assert.equal((last as any).error.message, 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.');
  assert.deepEqual(await race.read(`SELECT id FROM audit_log WHERE source = 'ai_chat'`), [], 'nothing audited by the approval');
  return done2;
}

/** A card renaming "ERP feed", and the Legs tab changing its job name for all (a value the card does not show). */
async function changedForAll(order: 'screen' | 'approval') {
  await withRace(`half-interface-update-${order}`, async (race) => {
    const w = await world(race);
    const done2 = await window(race, w, order, w.update, { operation: 'update_shared_leg', shared_leg_id: w.feed, job_name: 'nightly' });
    const [row] = await race.read('SELECT name, job_name FROM interface_shared_legs WHERE id = $1', [w.feed]);
    if (order === 'approval') {
      assertSucceeded(done2, 'the screen, after the approval');
      assert.deepEqual([row.name, row.job_name], ['ERP stream', 'nightly'], 'both wrote, the card what it showed');
    } else {
      assert.deepEqual([row.name, row.job_name], ['ERP feed', 'nightly'], 'only the screen wrote');
    }
  });
}

/** A card deleting the unused "Spare", and B's extract attached to it on the Environments tab. */
async function attachedWhileDeleted(order: 'screen' | 'approval') {
  await withRace(`half-interface-delete-${order}`, async (race) => {
    const w = await world(race);
    const done2 = await window(race, w, order, w.delete, { operation: 'attach_leg', interface_leg_id: w.legB, shared_leg_id: w.spare });
    const [leg] = await race.read('SELECT shared_leg_id FROM interface_legs WHERE id = $1', [w.legB]);
    const spare = await race.read('SELECT id FROM interface_shared_legs WHERE id = $1', [w.spare]);
    if (order === 'approval') {
      assert.ok(!done2.ok, `the screen finds the half-interface gone: ${describe(done2)}`);
      assert.deepEqual([spare.length, leg.shared_leg_id], [0, null], 'deleted, nothing attached');
    } else {
      assert.deepEqual([spare.length, leg.shared_leg_id], [1, w.spare], 'attached, nothing deleted');
    }
  });
}

/** A card changing the job name of "Spare"'s Prod configuration, and the screen changing its notes for all (a value the card does not show). */
async function configChangedForAll(order: 'screen' | 'approval') {
  await withRace(`shared-config-update-${order}`, async (race) => {
    const w = await world(race);
    const done2 = await window(race, w, order, w.configUpdate, { operation: 'update_shared_config', shared_config_id: w.spareProd, env_notes: 'checked' });
    const [row] = await race.read('SELECT env_job_name, env_notes FROM interface_shared_configs WHERE id = $1', [w.spareProd]);
    if (order === 'approval') {
      assertSucceeded(done2, 'the screen, after the approval');
      assert.deepEqual([row.env_job_name, row.env_notes], ['nightly', 'checked'], 'both wrote, the card what it showed');
    } else {
      assert.deepEqual([row.env_job_name, row.env_notes], [null, 'checked'], 'only the screen wrote');
    }
  });
}

/** A card deleting "Spare"'s QA configuration, and the screen adding a network link to it. */
async function linkedWhileDeleted(order: 'screen' | 'approval') {
  await withRace(`shared-config-delete-${order}`, async (race) => {
    const w = await world(race);
    const done2 = await window(race, w, order, w.configDelete, { operation: 'create_shared_link', shared_config_id: w.spareQa, connection_id: w.bus }, 'interface_shared_configs');
    const configs = await race.read('SELECT id FROM interface_shared_configs WHERE id = $1', [w.spareQa]);
    const links = await race.read('SELECT id FROM interface_connection_links WHERE shared_config_id = $1', [w.spareQa]);
    if (order === 'approval') {
      assert.ok(!done2.ok, `the screen finds the configuration gone: ${describe(done2)}`);
      assert.deepEqual([configs.length, links.length], [0, 0], 'deleted, nothing linked');
    } else {
      assert.deepEqual([configs.length, links.length], [1, 1], 'linked, nothing deleted');
    }
  });
}

void (async () => {
  const { AppModule } = require('../../app.module');
  const { Features } = require('../../config/features');
  ({ AiPreviewExecutionRefusal: refusal, AiPreviewExecutionRetry: retry } = require('../mutation/ai-mutation-operation.types'));
  app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  operation = app.get(require('../mutation/operations/change-interface-shared-definition.ai-mutation-operation').ChangeInterfaceSharedDefinitionAiMutationOperation, { strict: false });
  changes = app.get(require('../../interface-changes/interface-changes.service').InterfaceChangesService, { strict: false });
  policy = app.get(require('../ai-policy.service').AiPolicyService, { strict: false });
  Features.INTERFACE_TARGET_MODEL = true;
  try {
    await runRaceSpecs('AI half-interface approval races', [
      ['administrator downgraded during approval cannot delete the half-interface', lostAdmin],
      ['a half-interface changed for all by the screen while a card changing it is approved, the screen first: refused', () => changedForAll('screen')],
      ['the same, the approval first: both write, no deadlock', () => changedForAll('approval')],
      ['an interface attached to a half-interface while a card deleting it is approved, the screen first: refused', () => attachedWhileDeleted('screen')],
      ['the same, the approval first: deleted, the screen refused, no deadlock', () => attachedWhileDeleted('approval')],
      ['a shared configuration changed for all by the screen while a card changing it is approved, the screen first: refused', () => configChangedForAll('screen')],
      ['the same, the approval first: both write, no deadlock', () => configChangedForAll('approval')],
      ['a link added to a shared configuration while a card deleting it is approved, the screen first: refused', () => linkedWhileDeleted('screen')],
      ['the same, the approval first: deleted, the screen refused, no deadlock', () => linkedWhileDeleted('approval')],
    ]);
  } finally {
    await app.close();
  }
})();

async function lostAdmin() {
  await withRace('half-interface-revoked-admin', async (race) => {
    const w = await world(race);
    const { tenantId } = race;
    const admin = await race.open('role change');
    const approval = await race.open('approval');
    const held = race.gate(admin, { label: 'lock spare', when: 'after', match: sql.lockOn('interface_shared_legs') });
    const revoke = race.start(admin, async (manager) => {
      await manager.query('SELECT id FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, w.spare]);
      await manager.query("UPDATE role_permissions SET level = 'member' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'", [tenantId, w.role]);
    });
    assert.equal(await progress(revoke, { party: admin, gate: held }), 'gated');
    const approve = race.start(approval, (manager) => operation.executePreview(context(tenantId, w.userId, manager), w.delete));
    assert.equal(await progress(approve, { party: approval }), 'blocked');
    held.release();
    const [done, last] = await Promise.all([settle(revoke), settle(approve)]);
    assertSucceeded(done, 'revoke');
    assert.ok(!last.ok && last.error instanceof refusal && last.error.message === 'You no longer have the right to change interfaces, so nothing was changed.',
      `lost admin expected, got ${describe(last)}`);
    assert.deepEqual(await race.read('SELECT id FROM interface_shared_legs WHERE tenant_id = $1 AND id = $2', [tenantId, w.spare]), [{ id: w.spare }]);
  });
}
