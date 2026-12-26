import { Logger } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';

const logger = new Logger('TenantRunLock');

/** The runs that read an inventory from outside, Netbox and GLPI: one at a time in a tenant, whichever it is. */
export const INVENTORY_RUN = 'netbox-sync';

export type TenantRunLock = { release: () => Promise<void> };

/**
 * Takes the lock of a run made of many transactions. Session-scoped, on a connection of its own, so
 * that a process that stops frees it. Null when another run already holds it.
 */
export async function takeTenantRunLock(dataSource: DataSource, run: string, tenantId: string): Promise<TenantRunLock | null> {
  const key = `${run}:${tenantId}`;
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  /**
   * Gives the lock back. If the unlock fails, the session may still hold it, and returning that session
   * to the pool would block every later run on this tenant: the connection is destroyed instead, which
   * ends the session and the lock with it.
   */
  const release = async () => {
    try {
      await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
      await runner.release();
      return;
    } catch (error) {
      logger.error(`The lock ${key} could not be released; dropping the connection. ${(error as Error)?.message ?? error}`);
    }
    try {
      const raw = (runner as unknown as { databaseConnection?: { release?: (err?: unknown) => void; end?: () => void } }).databaseConnection;
      // node-postgres removes a pooled client from the pool when it is handed back with an error instead of being returned clean.
      if (typeof raw?.release === 'function') raw.release(new Error('advisory lock not released'));
      else if (typeof raw?.end === 'function') raw.end();
    } catch {
      // Nothing left to try; the pool will reap the connection on its own.
    }
  };
  try {
    const [lock] = await runner.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [key]);
    if (lock?.locked === true) return { release };
  } catch (error) {
    await release();
    throw error;
  }
  await runner.release().catch(() => undefined);
  return null;
}

/** Whether a run holds the lock now. A stored "running" without it is a run that was cut. */
export async function isTenantRunning(mg: Pick<EntityManager, 'query'>, run: string, tenantId: string): Promise<boolean> {
  const [{ held }] = await mg.query(
    `SELECT EXISTS (SELECT 1 FROM pg_locks l, (SELECT hashtext($1)::bigint AS key) k
       WHERE l.locktype = 'advisory' AND l.granted AND l.objsubid = 1 AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
         AND l.classid::bigint = ((k.key >> 32) & 4294967295) AND l.objid::bigint = (k.key & 4294967295)) AS held`,
    [`${run}:${tenantId}`],
  );
  return held;
}
