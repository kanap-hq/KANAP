import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { EntityManager, QueryRunner } from 'typeorm';
import { assert, assertSucceeded, describe, pgCode, progress, runRaceSpecs, settle, sql, withRace, type Outcome, type Race } from '../../spend/__tests__/race-harness';

// Two approvals of `change_interface_sharing` at once, on two interfaces (A and B) that take
// the same half-interface D, already used by a third (C). Each approval runs the command's preview
// first, which takes the command's locks in its own order (the interfaces that start or use D, sorted),
// then reads the card again and applies. The first pauses holding its locks; the second waits on a lock
// of the first; once both are let go, neither ends in a deadlock (40P01): the first writes, the second
// writes or is refused in the card's sentence (after the command's `retry`, at its next approval). Both orders.
// And the relay of a leg moved on one connection between a promote card and its approval on another: refused;
// a configuration changed for all while one of its bindings is made independent, in both orders.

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

/** Three interfaces ERP → Warehouse through Hub; C's extract uses the half-interface D; a member of Applications. */
async function world(race: Race) {
  return race.seedWith(async (runner) => {
    const tenantId = race.tenantId;
    const tag = randomUUID().slice(0, 8);
    // The assistant turned on in the tenant, as an approval requires.
    const model = await one(runner, `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default, created_at, updated_at)
      VALUES ($1, 'm', 'custom', 'm', 'https://llm.example.test/v1', 'test-secret', true, true, now(), now()) RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, web_search_enabled, glpi_enabled, chat_model_config_id, created_at, updated_at)
      VALUES ($1, true, false, false, false, $2, now(), now())`, [tenantId, model]);
    const role = await one(runner, `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
      VALUES ($1, $2, $3, 'r', false, false, now(), now()) RETURNING id`, [randomUUID(), tenantId, `Role ${tag}`]);
    for (const resource of ['ai_chat', 'applications']) {
      await runner.query(`INSERT INTO role_permissions (id, tenant_id, role_id, resource, level, created_at, updated_at) VALUES ($1, $2, $3, $4, 'member', now(), now())`,
        [randomUUID(), tenantId, role, resource]);
    }
    const userId = await one(runner, `INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, locale, created_at, updated_at)
      VALUES ($1, $2, 'Ada', 'Race', $3, null, $4, false, 'enabled', 'en', now(), now()) RETURNING id`, [randomUUID(), tenantId, `race-${tag}@example.test`, role]);
    const apps: string[] = [];
    for (const name of ['ERP', 'Hub', 'Warehouse']) apps.push(await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, `${name} ${tag}`]));
    const intf = async (name: string) => {
      const [row] = await runner.query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
        integration_route_type, lifecycle) VALUES ($1, $2, 'Stock', $3, $4, 'operational', 'via_middleware', 'active') RETURNING id, interface_reference`, [tenantId, `${name} ${tag}`, apps[0], apps[2]]);
      await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, row.id, apps[1]]);
      await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
        VALUES ($1, $2, 'extract', 'source', 'middleware', 'schedule', 'batch', 'json', 0), ($1, $2, 'load', 'middleware', 'target', 'schedule', 'batch', 'json', 1)`, [tenantId, row.id]);
      return { id: String(row.id), ref: String(row.interface_reference) };
    };
    const a = await intf('Movements'), b = await intf('Orders'), c = await intf('Results');
    const definition = await one(runner, `INSERT INTO interface_shared_legs (tenant_id, name, leg_type, business_application_id, middleware_application_id, trigger_type,
      integration_pattern, data_format) VALUES ($1, 'ERP extract', 'extract', $2, $3, 'schedule', 'batch', 'json') RETURNING id`, [tenantId, apps[0], apps[1]]);
    await runner.query(`UPDATE interface_legs SET shared_leg_id = $3, trigger_type = NULL, integration_pattern = NULL, data_format = NULL, job_name = NULL
      WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`, [tenantId, c.id, definition]);
    // A card of each, prepared on committed data, kept as the preview service keeps it.
    const card = async (ref: string) => {
      const prepared = await operation.prepareCreatePreview(context(tenantId, userId, runner.manager),
        { action: 'attach_leg', interface: ref, leg: 'extract', half_interface: 'ERP extract' });
      return { id: randomUUID(), target_entity_id: prepared.targetEntityId, mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null };
    };
    // M declares Hub and Hub2; its Prod extract goes through Hub: its promote card names Hub.
    const hub2 = await one(runner, 'INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, `Hub2 ${tag}`]);
    const deployment = (application: string) => one(runner, `INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [tenantId, application]);
    const ends = { erp: await deployment(apps[0]), hub: await deployment(apps[1]), hub2: await deployment(hub2) };
    const m = await intf('Stocks');
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, m.id, hub2]);
    const flow = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, [tenantId, m.id]);
    const binding = await one(runner, `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id, status)
      SELECT $1, $2, $3, l.id, 'prod', $4, $5, 'active' FROM interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.leg_type = 'extract' RETURNING id`,
    [tenantId, m.id, flow, ends.erp, ends.hub]);
    const prepared = await operation.prepareCreatePreview(context(tenantId, userId, runner.manager), { action: 'promote_leg', interface: m.ref, leg: 'extract', name: 'Shared feed' });
    const promote = { id: randomUUID(), target_entity_id: prepared.targetEntityId, mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null };
    return { userId, definition, ends, c, a: { ...a, card: await card(a.ref) }, b: { ...b, card: await card(b.ref) }, m: { ...m, binding, hub2: ends.hub2, card: promote } };
  });
}

/** The first approval pauses holding the interfaces it locks; the second waits on one of them; both let go, no deadlock. */
async function crossed(order: 'a' | 'b') {
  await withRace(`if08g-sharing-${order}`, async (race) => {
    const w = await world(race);
    const [first, second] = order === 'a' ? [w.a, w.b] : [w.b, w.a];
    const p1 = await race.open(`approval of ${order === 'a' ? 'A' : 'B'}`);
    const p2 = await race.open(`approval of ${order === 'a' ? 'B' : 'A'}`);
    const held = race.gate(p1, { label: 'lock the interfaces', when: 'after', match: sql.lockOn('interfaces') });
    const work1 = race.start(p1, (manager) => operation.executePreview(context(race.tenantId, w.userId, manager), first.card));
    const paused = await progress(work1, { party: p1, gate: held });
    assert.equal(paused, 'gated', `harness: the first approval must pause holding its interfaces${paused === 'settled' ? ` (${describe(await settle(work1))})` : ''}`);
    const work2 = race.start(p2, (manager) => operation.executePreview(context(race.tenantId, w.userId, manager), second.card));
    assert.equal(await progress(work2, { party: p2 }), 'blocked', 'the second approval waits on a lock of the first (the interface that uses the half-interface)');
    held.release();
    const [done1, done2] = await Promise.all([settle(work1), settle(work2)]) as [Outcome, Outcome];
    for (const done of [done1, done2]) assert.notEqual(pgCode((done as any).error), '40P01', `a deadlock: ${describe(done)}`);
    assertSucceeded(done1, 'the first approval');
    // The second wrote, was refused in the card's sentence, or met the command's `retry` (a user of the half-interface
    // appeared after it read them, before its locks): the card stays to approve again, and then says the data changed.
    let last: Outcome = done2;
    if (!done2.ok && done2.error instanceof retry) {
      last = await settle(race.start(p2, (manager) => operation.executePreview(context(race.tenantId, w.userId, manager), second.card)));
    }
    assert.ok(last.ok || (last.error instanceof refusal), `the second writes or is refused in the card's sentence: ${describe(last)}`);
    const shared = await race.read(`SELECT interface_id::text AS id FROM interface_legs WHERE leg_type = 'extract' AND shared_leg_id = $1 ORDER BY 1`, [w.definition]);
    assert.ok(shared.some((row) => row.id === first.id), 'the first interface uses the half-interface');
    assert.equal(shared.some((row) => row.id === second.id), last.ok, 'the second only when it wrote');
  });
}

/**
 * The relay of a leg moved on one connection between a promote card and its approval on another: the half-interface
 * would be born on the other middleware than the card names, so the approval refuses and writes nothing.
 */
async function movedRelay() {
  await withRace('if08g-sharing-relay', async (race) => {
    const w = await world(race);
    assert.match(String(w.m.card.current_values.card.facts.definition.middleware), /^Hub [0-9a-f]{8}$/, 'the card names Hub');
    const screen = await race.open('the Environments tab');
    const approval = await race.open('the approval');
    await race.start(screen, async (manager) => {
      const { interfaceChangeReader } = require('../mutation/ai-interface-change');
      const reader = await interfaceChangeReader(policy, context(race.tenantId, w.userId, manager));
      const command = { operation: 'update_binding', interface_binding_id: w.m.binding, target_instance_id: w.m.hub2 };
      const preview = await changes.preview({ command }, reader, { manager });
      await changes.apply({ command, fingerprint: preview.fingerprint }, reader, { manager });
    });
    const done = await settle(race.start(approval, (manager) => operation.executePreview(context(race.tenantId, w.userId, manager), w.m.card)));
    assert.ok(!done.ok && done.error instanceof refusal, `refused in the card's sentence: ${describe(done)}`);
    assert.equal((done as any).error.message, 'The interface changed since this card was prepared, so nothing was changed. Ask Kad for a new card.');
    assert.deepEqual(await race.read(`SELECT id FROM interface_shared_legs WHERE name = 'Shared feed'`), [], 'no half-interface written');
  });
}

/** A screen command on its own connection, as the person: its preview, then its application with the fingerprint. */
async function screen(manager: EntityManager, tenantId: string, userId: string, command: Record<string, unknown>) {
  const { interfaceChangeReader } = require('../mutation/ai-interface-change');
  const reader = await interfaceChangeReader(policy, context(tenantId, userId, manager));
  const preview = await changes.preview({ command }, reader, { manager });
  return changes.apply({ command, fingerprint: preview.fingerprint }, reader, { manager });
}

/**
 * A card that makes C's Prod binding independent of its configuration K, and the configuration changed for all on the
 * Environments tab at the same time, on two connections, in both orders. The screen first: the approval waits, then is
 * refused (the values it would keep changed), nothing written. The approval first: the screen waits, then both write,
 * and the binding keeps the values the card showed. Never a deadlock.
 */
async function detachWindow(order: 'screen' | 'approval') {
  await withRace(`if08g-detach-${order}`, async (race) => {
    const w = await world(race);
    const d = await race.seedWith(async (runner) => {
      const config = await one(runner, `INSERT INTO interface_shared_configs (tenant_id, shared_leg_id, source_instance_id, target_instance_id, source_endpoint, status)
        VALUES ($1, $2, $3, $4, 'sftp://old', 'active') RETURNING id`, [race.tenantId, w.definition, w.ends.erp, w.ends.hub]);
      const flow = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, [race.tenantId, w.c.id]);
      const binding = await one(runner, `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id,
        target_instance_id, shared_leg_id, shared_config_id, status) SELECT $1, $2, $3, l.id, 'prod', $4, $5, $6, $7, NULL FROM interface_legs l
        WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.leg_type = 'extract' RETURNING id`, [race.tenantId, w.c.id, flow, w.ends.erp, w.ends.hub, w.definition, config]);
      const prepared = await operation.prepareCreatePreview(context(race.tenantId, w.userId, runner.manager), { action: 'detach_binding', interface: w.c.ref, leg: 'extract', environment: 'prod' });
      return { config, binding, card: { id: randomUUID(), target_entity_id: prepared.targetEntityId, mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null } };
    });
    const tab = await race.open('the Environments tab');
    const approval = await race.open('the approval');
    const change = (manager: EntityManager) => screen(manager, race.tenantId, w.userId, { operation: 'update_shared_config', shared_config_id: d.config, source_endpoint: 'sftp://new' });
    const approve = (manager: EntityManager) => operation.executePreview(context(race.tenantId, w.userId, manager), d.card);
    const [first, second] = order === 'screen' ? [tab, approval] : [approval, tab];
    const held = race.gate(first, order === 'screen'
      ? { label: 'change the configuration', when: 'after', match: (text) => /UPDATE interface_shared_configs/.test(text) }
      : { label: 'lock the interfaces', when: 'after', match: sql.lockOn('interfaces') });
    const work1 = race.start(first, order === 'screen' ? change : approve);
    const paused = await progress(work1, { party: first, gate: held });
    assert.equal(paused, 'gated', `harness: the first party must pause holding its locks${paused === 'settled' ? ` (${describe(await settle(work1))})` : ''}`);
    const work2 = race.start(second, order === 'screen' ? approve : change);
    assert.equal(await progress(work2, { party: second }), 'blocked', 'the second waits on a lock of the first');
    held.release();
    const [done1, done2] = await Promise.all([settle(work1), settle(work2)]) as [Outcome, Outcome];
    for (const done of [done1, done2]) assert.notEqual(pgCode((done as any).error), '40P01', `a deadlock: ${describe(done)}`);
    assertSucceeded(done1, 'the first party');
    const [row] = await race.read('SELECT shared_config_id, source_endpoint FROM interface_bindings WHERE id = $1', [d.binding]);
    if (order === 'approval') {
      assertSucceeded(done2, 'the screen, after the approval');
      assert.deepEqual([row.shared_config_id, row.source_endpoint], [null, 'sftp://old'], 'the binding keeps the values the card showed');
      return;
    }
    let last: Outcome = done2;
    if (!done2.ok && done2.error instanceof retry) last = await settle(race.start(approval, approve));
    assert.ok(!last.ok && last.error instanceof refusal, `the approval is refused in the card's sentence: ${describe(last)}`);
    assert.deepEqual([row.shared_config_id, row.source_endpoint], [d.config, null], 'nothing written by the approval');
    assert.deepEqual(await race.read(`SELECT id FROM audit_log WHERE source = 'ai_chat'`), [], 'nor audited');
  });
}

// The same private cell, at the same time. The first approval writes. The second card or its preparation
// has to notice the change of attachment or sharing after the wait, even if the selected id is still valid.
async function moveAndShare(order: 'share' | 'move' | 'prepare') {
  await withRace(`moving-${order}`, async (race) => {
    const { tenantId } = race;
    const w = await world(race);
    const instances: Operation = app.get(require('../mutation/operations/change-interface-instances.ai-mutation-operation')
      .ChangeInterfaceInstancesAiMutationOperation, { strict: false });
    const ctx = (manager: EntityManager) => context(tenantId, w.userId, manager);
    const move = { action: 'update_instance', interface: w.c.ref, environment: 'prod', new_environment: 'qa' };
    const share = { action: 'promote_binding', interface: w.c.ref, leg: 'extract', environment: 'prod' };
    const { binding, moving, sharing } = await race.seedWith(async (runner) => {
      const flow = await one(runner, `INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        VALUES ($1, $2, 'prod', 'active') RETURNING id`, [tenantId, w.c.id]);
      const binding = await one(runner, `INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
          environment, source_instance_id, target_instance_id, status)
        SELECT $1,$2,$3,l.id,'prod',$4,$5,'active' FROM interface_legs l
          WHERE l.tenant_id = $1 AND l.interface_id = $2 AND l.leg_type = 'extract' RETURNING id`, [tenantId, w.c.id, flow, w.ends.erp, w.ends.hub]);
      const card = async (target: Operation, input: unknown) => {
        const prepared = await target.prepareCreatePreview(ctx(runner.manager), input);
        return { id: randomUUID(), target_entity_id: prepared.targetEntityId, mutation_input: prepared.mutationInput,
          current_values: prepared.currentValues, error_message: null };
      };
      return { binding, moving: await card(instances, move), sharing: await card(operation, share) };
    });
    const first = await race.open('first');
    const second = await race.open('second');
    const approveMove = (manager: EntityManager) => instances.executePreview(ctx(manager), moving);
    const approveShare = (manager: EntityManager) => operation.executePreview(ctx(manager), sharing);
    const prepareMove = (manager: EntityManager) => instances.prepareCreatePreview(ctx(manager), move);
    const next = order === 'share' ? approveMove : order === 'move' ? approveShare : prepareMove;
    const gate = race.gate(first, { label: 'interface locked', when: 'after', match: sql.lockOn('interfaces') });
    const a = race.start(first, order === 'share' ? approveShare : approveMove);
    assert.equal(await progress(a, { party: first, gate }), 'gated');
    const b = race.start(second, next);
    assert.equal(await progress(b, { party: second }), 'blocked');
    gate.release();
    const [done, last] = await Promise.all([settle(a), settle(b)]);
    assertSucceeded(done, 'first');
    assert.ok(!last.ok && (order === 'prepare'
      ? last.error instanceof Error && /changed meanwhile/.test(last.error.message) : last.error instanceof refusal), describe(last));
    assert.deepEqual(await race.read('SELECT environment, shared_config_id IS NOT NULL AS shared FROM interface_bindings WHERE tenant_id = $1 AND id = $2',
      [tenantId, binding]), [{ environment: order === 'share' ? 'prod' : 'qa', shared: order === 'share' }]);
    assert.deepEqual(await race.read("SELECT DISTINCT source_ref::text AS id FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat'",
      [tenantId]), [{ id: order === 'share' ? sharing.id : moving.id }]);
  });
}

void (async () => {
  const { AppModule } = require('../../app.module');
  const { Features } = require('../../config/features');
  const { ChangeInterfaceSharingAiMutationOperation } = require('../mutation/operations/change-interface-sharing.ai-mutation-operation');
  ({ AiPreviewExecutionRefusal: refusal, AiPreviewExecutionRetry: retry } = require('../mutation/ai-mutation-operation.types'));
  app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  operation = app.get(ChangeInterfaceSharingAiMutationOperation, { strict: false });
  changes = app.get(require('../../interface-changes/interface-changes.service').InterfaceChangesService, { strict: false });
  policy = app.get(require('../ai-policy.service').AiPolicyService, { strict: false });
  Features.INTERFACE_TARGET_MODEL = true;
  try {
    await runRaceSpecs('AI interface sharing approval races', [
      ['a move waiting for a promotion cannot apply', () => moveAndShare('share')],
      ['a promotion waiting for a move cannot apply', () => moveAndShare('move')],
      ['a move prepared during a move is refused after the wait', () => moveAndShare('prepare')],
      ['two approvals on two interfaces taking one half-interface, A first: no deadlock', () => crossed('a')],
      ['the same, B first: no deadlock', () => crossed('b')],
      ['the relay of a leg moved on another connection between a promote card and its approval: refused', movedRelay],
      ['a configuration changed for all while its binding is made independent, the screen first: refused', () => detachWindow('screen')],
      ['the same, the approval first: both write, no deadlock', () => detachWindow('approval')],
    ]);
  } finally {
    await app.close();
  }
})();
