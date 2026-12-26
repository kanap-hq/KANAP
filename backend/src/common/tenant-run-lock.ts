import { Logger } from '@nestjs/common';
import type { DataSource, EntityManager, QueryRunner } from 'typeorm';

const logger = new Logger('TenantRunLock');

/** The runs that read an inventory from outside, Netbox and GLPI: one at a time in a tenant, whichever it is. */
export const INVENTORY_RUN = 'netbox-sync';

export type TenantRunLock = { release: () => Promise<void> };

/**
 * The one connection that holds every run lock of this process. A run may wait minutes for the server it
 * reads: with a connection each, a few slow servers would leave none for the requests of the others.
 */
class LockSession {
  private runner: Promise<QueryRunner> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  /** The runs that hold it, or ask for it. */
  private users = 0;
  /** It ended, or may hold a lock nobody can give back: the next run opens another one. */
  broken = false;

  constructor(private readonly dataSource: DataSource) {}

  async take(key: string): Promise<boolean> {
    this.users += 1;
    let taken = false;
    try {
      const [lock] = await this.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', key);
      taken = lock?.locked === true;
      return taken;
    } catch (error) {
      this.broken = true;
      throw error;
    } finally {
      if (!taken) await this.leave();
    }
  }

  async release(key: string): Promise<void> {
    try {
      await this.query('SELECT pg_advisory_unlock(hashtext($1))', key);
    } catch (error) {
      this.broken = true;
      logger.error(`The lock ${key} could not be released; its connection is dropped. ${(error as Error)?.message ?? error}`);
    }
    await this.leave();
  }

  private query(sql: string, key: string): Promise<any[]> {
    const next = this.queue.then(async () => {
      this.runner ??= (async () => { const runner = this.dataSource.createQueryRunner(); await runner.connect(); return runner; })();
      return (await this.runner).query(sql, [key]);
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /**
   * The last run gives the connection back. One that may still hold a lock never goes back to the pool,
   * where it would block every later run of the tenant: it is ended, and the lock with it.
   */
  private async leave(): Promise<void> {
    this.users -= 1;
    if (this.users > 0 || !this.runner) return;
    const opened = this.runner;
    this.runner = null;
    const runner = await opened.catch(() => null);
    if (!runner) return;
    if (!this.broken) {
      await runner.release().catch(() => undefined);
      return;
    }
    try {
      const raw = (runner as unknown as { databaseConnection?: { release?: (err?: unknown) => void; end?: () => void } }).databaseConnection;
      // node-postgres removes a pooled client from the pool when it is handed back with an error instead of being returned clean.
      if (typeof raw?.release === 'function') raw.release(new Error('advisory lock not released'));
      else if (typeof raw?.end === 'function') raw.end();
    } catch {
      // Nothing left to try; the pool will reap the connection on its own.
    }
  }
}

/** The runs of this process: a session may take its own lock again, so they are told apart here first. */
const processes = new WeakMap<DataSource, { session: LockSession | null; running: Set<string> }>();

/**
 * Takes the lock of a run made of many transactions. Held by a session, so that a process that stops
 * frees it. Null when another run already holds it.
 */
export async function takeTenantRunLock(dataSource: DataSource, run: string, tenantId: string): Promise<TenantRunLock | null> {
  const key = `${run}:${tenantId}`;
  let own = processes.get(dataSource);
  if (!own) processes.set(dataSource, own = { session: null, running: new Set() });
  const { running } = own;
  if (running.has(key)) return null;
  running.add(key);
  let held: LockSession | null = null;
  try {
    for (;;) {
      const known = own.session;
      const session: LockSession = known && !known.broken ? known : (own.session = new LockSession(dataSource));
      try {
        if (await session.take(key)) held = session;
        break;
      } catch (error) {
        // The server ended the session of the other runs: this one has another.
        if (session !== known) throw error;
      }
    }
  } finally {
    if (!held) running.delete(key);
  }
  if (!held) return null;
  const session = held;
  let released = false;
  return {
    release: async () => {
      if (released) return;
      released = true;
      await session.release(key);
      running.delete(key);
    },
  };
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
