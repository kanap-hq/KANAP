import type { EntityManager } from 'typeorm';

/** What a reading fills, for the statistics after a large one (`spend/budget-import-statistics.ts`). */
export const INVENTORY_TABLES = ['asset_external_links', 'inventory_software', 'inventory_installations'] as const;

/**
 * Runs a statement that joins the rows of a whole inventory with nested loops off for it. Right after a
 * first import the planner knows nothing of these rows, and in a table all the workspaces share it may
 * never know this one's: it expects one row where there are 150,000, and reads all the servers for each
 * of them (over 30 seconds). A hash join takes the same 100 ms whatever it expects. The setting is
 * transaction-local and restored as found, like `withoutJit` (`technologies/technology-reach.service.ts`).
 */
export async function withoutNestedLoops<T>(mg: Pick<EntityManager, 'query'>, sql: string, params: unknown[]): Promise<T> {
  const [{ found }]: Array<{ found: string }> = await mg.query(`SELECT current_setting('enable_nestloop') AS found`);
  if (found === 'off') return mg.query(sql, params) as Promise<T>;
  await mg.query(`SELECT set_config('enable_nestloop', 'off', true)`);
  try {
    return await mg.query(sql, params) as T;
  } finally {
    // After a failed statement the transaction refuses this; its rollback restores the setting.
    await mg.query(`SELECT set_config('enable_nestloop', $1, true)`, [found]).catch(() => undefined);
  }
}
