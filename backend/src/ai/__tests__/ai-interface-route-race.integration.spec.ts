import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { EntityManager, QueryRunner } from 'typeorm';
import { assert, assertSucceeded, describe, pgCode, progress, runRaceSpecs, settle, sql, withRace, type Outcome, type Race } from '../../spend/__tests__/race-harness';

// The window between a card of `change_interface_route` and its approval, on two connections, in both orders: the
// Environments tab renames an instance the card removes, or adds a binding to it, while a card giving the interface a
// new route type is approved. The approval runs the command's preview first, which takes the command's locks in its own
// order; the first party pauses holding the interface's lock, the second waits; once let go, neither ends in a deadlock
// (40P01). The screen first: the approval is refused in the card's sentence and writes nothing. The approval first: it
// writes what the card said, then the screen finds the instance gone.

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

/** Interface A ERP → Warehouse through Hub, with a Prod instance (extract) and a QA instance "North" (extract); a member of Applications; the card. */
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
    for (const [resource, level] of [['ai_chat', 'member'], ['applications', 'member']]) {
      await runner.query(`INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())`,
        [randomUUID(), tenantId, role, resource, level]);
    }
    const userId = await one(runner, `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
      VALUES ($1, $2, 'Ada', 'Race', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`, [randomUUID(), tenantId, `race-${tag}@example.test`, role]);
    const apps: string[] = [];
    for (const name of ['ERP', 'Hub', 'Warehouse']) apps.push(await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, `${name} ${tag}`]));
    const deployments: Record<string, string> = {};
    for (const [i, key] of ['erp', 'hub', 'wh'].entries()) {
      for (const environment of ['prod', 'qa']) {
        deployments[`${key}:${environment}`] = await one(runner, 'INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, $3) RETURNING id',
          [tenantId, apps[i], environment]);
      }
    }
    const intf = await one(runner, `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) VALUES ($1, $2, 'Stock', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`, [tenantId, `Movements ${tag}`, apps[0], apps[2]]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, intf, apps[1]]);
    const leg = async (type: string, from: string, to: string, order: number) => one(runner, `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role,
      trigger_type, integration_pattern, data_format, order_index) VALUES ($1, $2, $3, $4, $5, 'scheduled', 'etl_batch', 'json', $6) RETURNING id`, [tenantId, intf, type, from, to, order]);
    const [extract, load] = [await leg('extract', 'source', 'middleware', 0), await leg('load', 'middleware', 'target', 1)];
    const instance = (environment: string, name: string | null) => one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle)
      VALUES ($1, $2, $3, $4, 'active') RETURNING id`, [tenantId, intf, environment, name]);
    const [prod, north] = [await instance('prod', null), await instance('qa', 'North')];
    for (const [id, environment] of [[prod, 'prod'], [north, 'qa']]) {
      await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')`, [tenantId, intf, id, extract, environment, deployments[`erp:${environment}`], deployments[`hub:${environment}`]]);
    }
    // The card, prepared on committed data, kept as the preview service keeps it.
    const prepared = await operation.prepareCreatePreview(context(tenantId, userId, runner.manager), { interface: `Movements ${tag}`, route_type: 'direct' });
    const card = { id: randomUUID(), target_entity_id: prepared.targetEntityId, mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null };
    return { userId, intf, north, load, deployments, card };
  });
}

/** A screen command on its own connection, as the person: its preview, then its application with the fingerprint. */
async function screen(manager: EntityManager, tenantId: string, userId: string, command: Record<string, unknown>) {
  const { interfaceChangeReader } = require('../mutation/ai-interface-change');
  const reader = await interfaceChangeReader(policy, context(tenantId, userId, manager));
  const preview = await changes.preview({ command }, reader, { manager });
  return changes.apply({ command, fingerprint: preview.fingerprint }, reader, { manager });
}

/** The screen and the approval on two connections, the first pausing once it holds the interface's lock. */
async function window(race: Race, w: Awaited<ReturnType<typeof world>>, order: 'screen' | 'approval', command: Record<string, unknown>) {
  const tab = await race.open('the Environments tab');
  const approval = await race.open('the approval');
  const write = (manager: EntityManager) => screen(manager, race.tenantId, w.userId, command);
  const approve = (manager: EntityManager) => operation.executePreview(context(race.tenantId, w.userId, manager), w.card);
  const [first, second] = order === 'screen' ? [tab, approval] : [approval, tab];
  const held = race.gate(first, { label: 'lock interfaces', when: 'after', match: sql.lockOn('interfaces') });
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
  // The approval met the command's `retry`: the card stays to approve again, and then says the data changed.
  let last: Outcome = done2;
  if (!done2.ok && done2.error instanceof retry) last = await settle(race.start(approval, approve));
  assert.ok(!last.ok && last.error instanceof refusal, `the approval is refused in the card's sentence: ${describe(last)}`);
  assert.equal((last as any).error.message, 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.');
  assert.deepEqual(await race.read(`SELECT id FROM audit_log WHERE source = 'ai_chat'`), [], 'nothing audited by the approval');
  return done2;
}

/** The QA instance "North", which the card removes, renamed on the Environments tab. */
async function renamed(order: 'screen' | 'approval') {
  await withRace(`route-instance-renamed-${order}`, async (race) => {
    const w = await world(race);
    const done2 = await window(race, w, order, { operation: 'update_instance', interface_instance_id: w.north, name: 'Nord' });
    const [intf] = await race.read('SELECT integration_route_type AS route FROM interfaces WHERE id = $1', [w.intf]);
    const north = await race.read('SELECT name FROM interface_instances WHERE id = $1', [w.north]);
    if (order === 'approval') {
      assert.ok(!done2.ok, `the screen finds the instance gone: ${describe(done2)}`);
      assert.deepEqual([intf.route, north.length], ['direct', 0], 'the route changed as the card said, the instance removed');
    } else {
      assert.deepEqual([intf.route, north[0]?.name], ['via_middleware', 'Nord'], 'only the screen wrote');
    }
  });
}

/** A load binding added to "North" on the Environments tab: the card did not count it. */
async function bindingAdded(order: 'screen' | 'approval') {
  await withRace(`route-binding-added-${order}`, async (race) => {
    const w = await world(race);
    const done2 = await window(race, w, order, { operation: 'create_binding', interface_instance_id: w.north, interface_leg_id: w.load,
      source_instance_id: w.deployments['hub:qa'], target_instance_id: w.deployments['wh:qa'] });
    const [intf] = await race.read('SELECT integration_route_type AS route FROM interfaces WHERE id = $1', [w.intf]);
    const bindings = await race.read('SELECT id FROM interface_bindings WHERE interface_id = $1', [w.intf]);
    if (order === 'approval') {
      assert.ok(!done2.ok, `the screen finds the instance gone: ${describe(done2)}`);
      assert.deepEqual([intf.route, bindings.length], ['direct', 0], 'the route changed as the card said, nothing added');
    } else {
      assert.deepEqual([intf.route, bindings.length], ['via_middleware', 3], 'only the screen wrote');
    }
  });
}

void (async () => {
  const { AppModule } = require('../../app.module');
  const { Features } = require('../../config/features');
  ({ AiPreviewExecutionRefusal: refusal, AiPreviewExecutionRetry: retry } = require('../mutation/ai-mutation-operation.types'));
  app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  operation = app.get(require('../mutation/operations/change-interface-route.ai-mutation-operation').ChangeInterfaceRouteAiMutationOperation, { strict: false });
  changes = app.get(require('../../interface-changes/interface-changes.service').InterfaceChangesService, { strict: false });
  policy = app.get(require('../ai-policy.service').AiPolicyService, { strict: false });
  Features.INTERFACE_TARGET_MODEL = true;
  try {
    await runRaceSpecs('AI route change approval races', [
      ['an instance the card removes renamed by the screen while the card is approved, the screen first: refused', () => renamed('screen')],
      ['the same, the approval first: the route changed, the screen refused, no deadlock', () => renamed('approval')],
      ['a binding added by the screen while the card is approved, the screen first: refused', () => bindingAdded('screen')],
      ['the same, the approval first: the route changed, the screen refused, no deadlock', () => bindingAdded('approval')],
    ]);
  } finally {
    await app.close();
  }
})();
