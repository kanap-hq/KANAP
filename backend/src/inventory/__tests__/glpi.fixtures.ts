import type { GlpiInventoryView } from '../glpi/glpi-inventory-config.service';
import { FakeGlpi } from './glpi.fake';
import { createHarness, seed, type Harness, type World } from './inventory.fixtures';

export type GlpiWorld = World & { glpi: FakeGlpi };

/** A tenant whose rows are written for good (a reading has connections of its own), with GLPI connected and its inventory read. */
export async function glpiWorld(h: Harness): Promise<GlpiWorld> {
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  const world = await seed(h, runner);
  await runner.commitTransaction();
  // For the session, out of any transaction.
  await runner.query(`SELECT set_config('app.current_tenant', $1, false)`, [world.tenantId]);
  const token = h.get('ai/ai-secret-cipher.service', 'AiSecretCipherService').encrypt('reader');
  await runner.query(`INSERT INTO ai_settings (tenant_id, glpi_url, glpi_user_token_encrypted) VALUES ($1, 'https://glpi.example.test', $2)`, [world.tenantId, token]);
  const glpi = new FakeGlpi();
  glpi.behind(h.get('ai/glpi/glpi.service', 'GlpiService'));
  // Each request in its own transaction, as the application gives it.
  const controller = new Proxy(h.controller, {
    get: (target, name) => async (...args: unknown[]) => {
      await runner.startTransaction();
      try {
        const answer = await (target as any)[name](...args);
        await runner.commitTransaction();
        return answer;
      } catch (error) {
        await runner.rollbackTransaction();
        throw error;
      }
    },
  });
  await controller.saveGlpi({ enabled: true }, world.ctx);
  return { ...world, h: { ...h, controller }, glpi };
}

/** « Read now », and what the page then sees. */
export async function readGlpi({ h: { controller }, ctx }: GlpiWorld): Promise<GlpiInventoryView> {
  await controller.readGlpi(ctx);
  for (;;) {
    const view = await controller.glpiStatus(ctx);
    if (view.last.status !== 'running') return view;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
}

export async function runGlpiSpec(label: string, tests: ReadonlyArray<(world: GlpiWorld) => Promise<void>>): Promise<void> {
  const h = await createHarness();
  const failures: string[] = [];
  for (const test of tests) {
    if (process.env.ONLY && process.env.ONLY !== test.name) continue;
    const world = await glpiWorld(h);
    try { await test(world); } catch (error) { failures.push(`${test.name}: ${(error as Error).stack?.split('\n').slice(0, 30).join('\n')}`); } finally {
      // The scheduled run goes through every tenant: the next test has its own alone.
      await world.runner.query(`UPDATE ai_adapter_configs SET enabled = false WHERE tenant_id = $1`, [world.tenantId]);
      // Other specs count the entries of the whole table.
      await world.runner.query(`DELETE FROM audit_log WHERE tenant_id = $1`, [world.tenantId]);
      await world.runner.release();
    }
  }
  await h.close();
  if (failures.length > 0) { console.error(`${failures.length} failing\n${failures.join('\n\n')}`); process.exit(1); }
  console.log(`${label}: ok`);
  process.exit(0);
}
