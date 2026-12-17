// @throwaway-db-spec
import type { EntityManager } from 'typeorm';
import { context, createHarness, mixedSeries, seedGraph, STALE, three, type Harness } from './ai-interface-series.fixtures';
import { assert, assertSucceeded, describe, progress, runRaceSpecs, settle, sql, withRace } from '../../spend/__tests__/race-harness';

// A change of the model or of the name of a target application, and an approval on another connection.
// A writer holds FOR UPDATE, as on the application and interface pages. The approval takes the series
// command's locks (FOR KEY SHARE on the applications and FOR UPDATE on the model) before checking its card.
async function compete(harness: Harness, table: 'applications' | 'interfaces', first: 'page' | 'approval') {
  await withRace(`series-${table}-${first}`, async (race) => {
    const { tenantId } = race;
    const { seed, card } = await race.seedWith(async (runner) => {
      const seed = await seedGraph(runner, 0, tenantId);
      const ctx = context(seed, runner, seed.users.member);
      const prepared = await harness.operation.prepareCreatePreview(ctx, three(seed));
      return { seed, card: { id: ctx.conversationId, target_entity_id: prepared.targetEntityId,
        mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null } };
    });
    const page = await race.open('page');
    const approval = await race.open('approval');
    const write = async (manager: EntityManager) => {
      if (table === 'applications') {
        await manager.query('SELECT id FROM applications WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, seed.appIds.shop]);
        await manager.query("UPDATE applications SET name = 'Shop renamed' WHERE tenant_id = $1 AND id = $2", [tenantId, seed.appIds.shop]);
      } else {
        await manager.query('SELECT id FROM interfaces WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, seed.model.id]);
        await manager.query("UPDATE interfaces SET business_purpose = 'Orders' WHERE tenant_id = $1 AND id = $2", [tenantId, seed.model.id]);
      }
    };
    const approve = (manager: EntityManager) => harness.operation.executePreview(context(seed, manager.queryRunner!, seed.users.member), card);
    const [a, b] = first === 'page' ? [page, approval] : [approval, page];
    const gate = race.gate(a, { label: 'row locked', when: 'after',
      match: (statement) => sql.select(table)(statement) && /FOR (KEY SHARE|UPDATE)/i.test(statement) });
    const one = race.start(a, first === 'page' ? write : approve);
    assert.equal(await progress(one, { party: a, gate }), 'gated');
    const two = race.start(b, first === 'page' ? approve : write);
    assert.equal(await progress(two, { party: b }), 'blocked');
    gate.release();
    const [done, last] = await Promise.all([settle(one), settle(two)]);
    assertSucceeded(done, 'first');
    if (first === 'page') {
      assert.ok(!last.ok && last.error instanceof Error && last.error.message === STALE, `stale card expected, got ${describe(last)}`);
    } else assertSucceeded(last, 'page');
    const rows = await race.read('SELECT business_purpose FROM interfaces WHERE tenant_id = $1 AND id <> $2', [tenantId, seed.model.id]);
    assert.deepEqual(rows, Array.from({ length: first === 'page' ? 0 : 3 }, () => ({ business_purpose: 'Stock' })));
    const history = await race.read("SELECT record_id FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat' AND table_name = 'interface_series'", [tenantId]);
    assert.deepEqual(history, first === 'page' ? [] : [{ record_id: card.id }]);
  });
}

void (async () => {
  const harness = await createHarness();
  const before = harness.features.INTERFACE_TARGET_MODEL;
  harness.features.INTERFACE_TARGET_MODEL = true;
  try {
    await runRaceSpecs('AI interface series approval races', [
      ['application member downgraded while waiting for the model', () => revokeDuringWait(harness, 'model')],
      ['application member downgraded while replay waits for the key', () => revokeDuringWait(harness, 'key')],
      ['creating an instance waits for its siblings before rechecking access', () => revokeDuringWait(harness, 'create_instance')],
      ['renaming an instance waits for the instance before rechecking access', () => revokeDuringWait(harness, 'update_instance')],
      ['two approvals of the same shared series', () => approveTwice(harness)],
      ['model changed first', () => compete(harness, 'interfaces', 'page')],
      ['approval before model change', () => compete(harness, 'interfaces', 'approval')],
      ['application renamed first', () => compete(harness, 'applications', 'page')],
      ['approval before application rename', () => compete(harness, 'applications', 'approval')],
    ]);
  } finally {
    harness.features.INTERFACE_TARGET_MODEL = before;
    await harness.app.close();
  }
})();

async function approveTwice(harness: Harness) {
  await withRace('series-double-approval', async (race) => {
    const { tenantId } = race;
    const { seed, card, existing } = await race.seedWith(async (runner) => {
      const seed = await seedGraph(runner, 0, tenantId);
      const { input, existing } = await mixedSeries(runner, seed);
      const ctx = context(seed, runner, seed.users.member);
      const prepared = await harness.operation.prepareCreatePreview(ctx, input);
      return { seed, existing, card: { id: ctx.conversationId, target_entity_id: prepared.targetEntityId,
        mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null } };
    });
    const first = await race.open('first');
    const second = await race.open('second');
    const gate = race.gate(first, { label: 'key locked', when: 'after', match: (statement) => /pg_advisory_xact_lock/i.test(statement) });
    const approve = (manager: EntityManager) => harness.operation.executePreview(context(seed, manager.queryRunner!, seed.users.member), structuredClone(card));
    const a = race.start(first, approve);
    assert.equal(await progress(a, { party: first, gate }), 'gated');
    const b = race.start(second, approve);
    assert.equal(await progress(b, { party: second }), 'blocked');
    gate.release();
    const [one, two] = await Promise.all([settle(a), settle(b)]);
    assertSucceeded(one, 'first');
    assertSucceeded(two, 'second');
    assert.deepEqual(await race.read('SELECT count(*)::int AS n FROM interfaces WHERE tenant_id = $1', [tenantId]), [{ n: 3 }]);
    assert.deepEqual(await race.read('SELECT environment FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 ORDER BY 1', [tenantId, existing.id]),
      [{ environment: 'prod' }, { environment: 'qa' }]);
    assert.deepEqual(await race.read('SELECT count(*)::int AS n FROM interface_shared_configs WHERE tenant_id = $1', [tenantId]), [{ n: 1 }]);
    assert.deepEqual(await race.read("SELECT record_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_series'", [tenantId]), [{ record_id: card.id }]);
  });
}

async function revokeDuringWait(harness: Harness, wait: 'model' | 'key' | 'create_instance' | 'update_instance') {
  const replay = wait === 'key';
  const instance = wait === 'create_instance' || wait === 'update_instance';
  const operation = instance ? harness.app.get(require('../mutation/operations/change-interface-instances.ai-mutation-operation').ChangeInterfaceInstancesAiMutationOperation,
    { strict: false }) : harness.operation;
  await withRace(`interface-revoke-${wait}`, async (race) => {
    const { tenantId } = race;
    const { seed, card } = await race.seedWith(async (runner) => {
      const seed = await seedGraph(runner, 0, tenantId);
      const ctx = context(seed, runner, seed.users.member);
      const input = wait === 'create_instance' ? { action: wait, interface: seed.model.ref, environment: 'test',
        bindings: [{ leg: 'extract', source: { application: seed.apps.erp }, target: { application: seed.apps.hub } }] }
        : wait === 'update_instance' ? { action: wait, interface: seed.model.ref, environment: 'prod', name: 'Renamed' }
          : (await mixedSeries(runner, seed)).input;
      const prepared = await operation.prepareCreatePreview(ctx, input);
      const card = { id: ctx.conversationId, target_entity_id: prepared.targetEntityId,
        mutation_input: prepared.mutationInput, current_values: prepared.currentValues, error_message: null };
      if (replay) await operation.executePreview(ctx, structuredClone(card));
      return { seed, card };
    });
    const admin = await race.open('admin');
    const approval = await race.open('approval');
    const gate = race.gate(admin, { label: 'lock taken', when: 'after',
      match: (statement) => replay ? /pg_advisory_xact_lock/i.test(statement) : sql.select(instance ? 'interface_instances' : 'interfaces')(statement) && /FOR UPDATE/i.test(statement) });
    const revoke = race.start(admin, async (manager) => {
      if (replay) await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`interface_series:${tenantId}:${card.id}`]);
      else if (instance) await manager.query("SELECT id FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 AND environment = 'prod' FOR UPDATE",
        [tenantId, seed.model.id]);
      else await manager.query('SELECT id FROM interfaces WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, seed.model.id]);
      await manager.query("UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND role_id = $2 AND resource = 'applications'", [tenantId, seed.roles.member]);
    });
    assert.equal(await progress(revoke, { party: admin, gate }), 'gated');
    const approve = race.start(approval, (manager) => operation.executePreview(context(seed, manager.queryRunner!, seed.users.member), card));
    assert.equal(await progress(approve, { party: approval }), 'blocked');
    gate.release();
    const [done, last] = await Promise.all([settle(revoke), settle(approve)]);
    assertSucceeded(done, 'revoke');
    assert.ok(!last.ok && last.error instanceof Error && last.error.message === 'You no longer have the right to change interfaces, so nothing was changed.',
      `lost right expected, got ${describe(last)}`);
    if (instance) {
      assert.deepEqual(await race.read('SELECT environment, name FROM interface_instances WHERE tenant_id = $1 AND interface_id = $2 ORDER BY 1', [tenantId, seed.model.id]),
        [{ environment: 'prod', name: null }, { environment: 'qa', name: 'North' }]);
      assert.deepEqual(await race.read("SELECT id FROM audit_log WHERE tenant_id = $1 AND source = 'ai_chat' AND source_ref = $2", [tenantId, card.id]), []);
      return;
    }
    assert.deepEqual(await race.read('SELECT count(*)::int AS n FROM interfaces WHERE tenant_id = $1', [tenantId]), [{ n: replay ? 3 : 2 }]);
    assert.deepEqual(await race.read("SELECT record_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_series'", [tenantId]), replay ? [{ record_id: card.id }] : []);
  });
}
