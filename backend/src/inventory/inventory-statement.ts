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
export const withoutNestedLoops = <T>(mg: Pick<EntityManager, 'query'>, sql: string, params: unknown[]): Promise<T> => (
  withSettingsOff<T>(mg, ['enable_nestloop', 'jit'], sql, params));

/** The same with merge joins off too, for a statement that joins many texts (CVE numbers): sorting them takes longer than all the rest. */
export const withHashJoins = <T>(mg: Pick<EntityManager, 'query'>, sql: string, params: unknown[]): Promise<T> => (
  withSettingsOff<T>(mg, ['enable_nestloop', 'enable_mergejoin', 'jit'], sql, params));

async function withSettingsOff<T>(mg: Pick<EntityManager, 'query'>, names: readonly string[], sql: string, params: unknown[]): Promise<T> {
  const [found]: Array<Record<string, string>> = await mg.query(`SELECT ${names.map((name) => `current_setting('${name}') AS ${name}`).join(', ')}`);
  const set = (values: string[]) => mg.query(`SELECT ${names.map((name, at) => `set_config('${name}', $${at + 1}, true)`).join(', ')}`, values);
  await set(names.map(() => 'off'));
  try {
    return await mg.query(sql, params) as T;
  } finally {
    // After a failed statement the transaction refuses this; its rollback restores the settings.
    await set(names.map((name) => found[name])).catch(() => undefined);
  }
}
