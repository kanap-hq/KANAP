import * as assert from 'node:assert/strict';
import { DataSource } from 'typeorm';
import { dataAccessAvailability, runDataAccessStartup } from '../data-access-availability';

/**
 * The availability kept in memory (planning/data-scoped-access/spec.md §6.2), no database: a fake
 * pool counts the dedicated connections the checks open.
 * - a check that fails for a technical reason (no connection) is not kept: the next read checks
 *   again, and the startup routine keeps nothing either;
 * - concurrent reads share one check;
 * - a check that ran is kept.
 * And the new tries of a startup sync that failed, whatever the error: in the background, until one
 * passes or the delays are used up, each error logged; none once the pool is closed.
 */

type Fake = { dataSource: DataSource; opened: () => number; setFailing: (failing: boolean) => void };

function fakeDataSource(): Fake {
  let opened = 0;
  let failing = true;
  const dataSource = {
    createQueryRunner: () => {
      opened += 1;
      return {
        connect: async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          if (failing) throw new Error('timeout exceeded when trying to connect');
        },
        // The first query of the check: no limited role, a check that ran.
        query: async () => [{ role_exists: false, schema_create_missing: false }],
        release: async () => undefined,
      };
    },
  } as unknown as DataSource;
  return { dataSource, opened: () => opened, setFailing: (value) => { failing = value; } };
}

const UNCHECKED = { available: false, missing: [] };
const NO_ROLE = { available: false, missing: ['role'] };

async function testFailedCheckNotKept(): Promise<void> {
  const fake = fakeDataSource();
  assert.deepEqual(await dataAccessAvailability(fake.dataSource), UNCHECKED);
  assert.equal(fake.opened(), 1);
  assert.deepEqual(await dataAccessAvailability(fake.dataSource), UNCHECKED);
  assert.equal(fake.opened(), 2, 'a failed check is not kept: the next read checks again');

  const both = await Promise.all([dataAccessAvailability(fake.dataSource), dataAccessAvailability(fake.dataSource)]);
  assert.deepEqual(both, [UNCHECKED, UNCHECKED]);
  assert.equal(fake.opened(), 3, 'concurrent reads share one check');

  fake.setFailing(false);
  assert.deepEqual(await dataAccessAvailability(fake.dataSource), NO_ROLE);
  assert.equal(fake.opened(), 4);
  assert.deepEqual(await dataAccessAvailability(fake.dataSource), NO_ROLE);
  assert.equal(fake.opened(), 4, 'a check that ran is kept');
  console.log('  failed check not kept, one check at a time, a check that ran kept: OK');
}

async function testFailedStartupNotKept(): Promise<void> {
  const fake = fakeDataSource();
  const quiet = { log: () => undefined, warn: () => undefined };
  assert.deepEqual(await runDataAccessStartup(fake.dataSource, quiet), UNCHECKED);
  assert.equal(fake.opened(), 1);
  fake.setFailing(false);
  assert.deepEqual(await dataAccessAvailability(fake.dataSource), NO_ROLE, 'the first read checks again');
  assert.equal(fake.opened(), 2);
  console.log('  failed startup check not kept: OK');
}

/** A database whose grants are missing until a sync passes; each sync takes the next code of `failures`. */
function failingDataSource(failures: string[]) {
  const state = { syncs: 0, synced: false };
  const query = async (sql: string) => {
    if (sql.includes('data_access_sync_policies()') && !sql.includes('grants_missing')) {
      const code = failures[state.syncs];
      state.syncs += 1;
      if (code) throw Object.assign(new Error(`failure ${code}`), { driverError: { code } });
      state.synced = true;
    }
    if (sql.includes('AS role_exists')) return [{ role_exists: true, schema_create_missing: false }];
    if (sql.includes('AS grants_missing')) return [{ inherits: false, grants_missing: !state.synced, policies_missing: false, policies_different: false }];
    return [];
  };
  const none = async () => undefined;
  const dataSource = {
    isInitialized: true,
    createQueryRunner: () => ({ connect: none, release: none, startTransaction: none, commitTransaction: none, rollbackTransaction: none, isTransactionActive: true, query }),
  };
  return { state, dataSource: dataSource as unknown as DataSource, close: () => { dataSource.isInitialized = false; } };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function testFailedSyncTriedAgain(): Promise<void> {
  const start = async (failures: string[], delays: number[], close = false) => {
    const fake = failingDataSource(failures);
    const lines: string[] = [];
    const logger = { log: (line: string) => lines.push(line), warn: (line: string) => lines.push(line) };
    const first = await runDataAccessStartup(fake.dataSource, logger, delays);
    const syncsAtStart = fake.state.syncs;
    if (close) fake.close();
    await pause(100);
    return { first, syncsAtStart, syncs: fake.state.syncs, now: close ? null : await dataAccessAvailability(fake.dataSource), lines: lines.join('\n') };
  };
  const GRANTS = { available: false, missing: ['grants'] };
  const AVAILABLE = { available: true, missing: [] };

  const passed = await start(['55P03', 'XX000'], [5, 5, 5]);
  assert.deepEqual([passed.first, passed.syncsAtStart], [GRANTS, 1], 'the start does not wait for the new tries');
  assert.deepEqual([passed.now, passed.syncs], [AVAILABLE, 3], 'a lock timeout, then a row of the catalog changed meanwhile, then available without a new start');

  const held = await start(['55P03', '55P03', '42501', '55P03'], [5, 5]);
  assert.deepEqual([held.now, held.syncs], [GRANTS, 3], 'never passes: the tries are bounded');
  assert.match(held.lines, /failure 42501\)\n[^\n]*unavailable[^\n]*\n[^\n]*synchronisation retried at next start$/, 'the last error, then no other try');

  const unreachable = failingDataSource([]);
  const connected = unreachable.dataSource.createQueryRunner;
  unreachable.dataSource.createQueryRunner = () => { unreachable.dataSource.createQueryRunner = connected; throw new Error('no connection'); };
  assert.deepEqual(await runDataAccessStartup(unreachable.dataSource, { log: () => undefined, warn: () => undefined }, [5]), { available: false, missing: [] });
  await pause(100);
  assert.deepEqual([await dataAccessAvailability(unreachable.dataSource), unreachable.state.syncs], [AVAILABLE, 1], 'no connection at the start: tried again too');

  const closed = await start(['55P03'], [5], true);
  assert.equal(closed.syncs, 1, 'the pool closed: nothing is tried');
  console.log('  sync that failed tried again in the background, bounded: OK');
}

async function main(): Promise<void> {
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    await testFailedCheckNotKept();
    await testFailedStartupNotKept();
    await testFailedSyncTriedAgain();
  } finally {
    console.warn = warn;
  }
  console.log('data-access-availability-cache.spec: all passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
