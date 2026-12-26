import type { EntityManager } from 'typeorm';

/** What a reading fills, for the statistics after a large one (`spend/budget-import-statistics.ts`). */
export const INVENTORY_TABLES = ['asset_external_links', 'inventory_software', 'inventory_installations'] as const;

/**
 * Runs a statement that joins the rows of a whole inventory with nested loops off for it. Right after a
 * first import the planner knows nothing of these rows, and in a table all the workspaces share it may
 * never know this one's: it expects one row where there are 150,000, and reads all the servers for each
 * of them (over 30 seconds). A hash join takes the same 100 ms whatever it expects. JIT compilation is
 * off too, for the reason `withoutJit` gives (`technologies/technology-reach.service.ts`). The settings
 * are transaction-local and restored as found.
 */
export async function withoutNestedLoops<T>(mg: Pick<EntityManager, 'query'>, sql: string, params: unknown[]): Promise<T> {
  const [found]: Array<{ loops: string; jit: string }> = await mg.query(`SELECT current_setting('enable_nestloop') AS loops, current_setting('jit') AS jit`);
  const set = (loops: string, jit: string) => mg.query(`SELECT set_config('enable_nestloop', $1, true), set_config('jit', $2, true)`, [loops, jit]);
  await set('off', 'off');
  try {
    return await mg.query(sql, params) as T;
  } finally {
    // After a failed statement the transaction refuses this; its rollback restores the settings.
    await set(found.loops, found.jit).catch(() => undefined);
  }
}
