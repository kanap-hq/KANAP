import { INVENTORY_RUN, takeTenantRunLock } from '../../common/tenant-run-lock';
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

const LOCK_WAIT_MS = 10_000;

/** A reading writes its end, then gives its lock back: until then, the next run of the tenant is skipped. Taken as that run takes it. */
async function lockGivenBack({ h: { dataSource }, tenantId }: GlpiWorld): Promise<void> {
  const limit = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const lock = await takeTenantRunLock(dataSource, INVENTORY_RUN, tenantId);
    if (lock) return lock.release();
    if (Date.now() > limit) throw new Error(`The GLPI reading of tenant ${tenantId} has ended, but its lock (${INVENTORY_RUN}) is still held after ${LOCK_WAIT_MS / 1000} s.`);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
}

/** « Read now », and what the page then sees, once another run can start. */
export async function readGlpi(world: GlpiWorld): Promise<GlpiInventoryView> {
  const { h: { controller }, ctx } = world;
  await controller.readGlpi(ctx);
  for (;;) {
    const view = await controller.glpiStatus(ctx);
    if (view.last.status !== 'running') {
      await lockGivenBack(world);
      return view;
    }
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
