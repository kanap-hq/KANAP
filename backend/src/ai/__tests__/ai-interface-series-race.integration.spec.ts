// @throwaway-db-spec
import type { EntityManager } from 'typeorm';
import { context, createHarness, seedGraph, STALE, three, type Harness } from './ai-interface-series.fixtures';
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
