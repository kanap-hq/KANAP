import 'dotenv/config';
import { Logger } from '@nestjs/common';
import dataSource from '../../data-source';
import { backgroundWorkCount, waitForBackgroundWork } from '../../common/background-work';
import { DATA_ACCESS_SYNC_LOCK } from '../../data-access/data-access-availability';
import {
  analyzeAfterLargeImport,
  analyzeTables,
  ANALYZE_AFTER_IMPORT_ROWS,
  lineImportTables,
  writtenRows,
} from '../budget-import-statistics';
import { assert, runSpecs } from './round-inputs.fixtures';
import { DemoDataService } from '../../demo-data/demo-data.service';

// Statistics after a large budget import (plan planning/perf-scale, item 4C bis;
// budget-import-statistics.ts), against the database: below the threshold, a dry run or a
// refused file leave the request's transaction to the interceptor; a large import commits it,
// gives its connection back, and ANALYZE then runs on the tables it writes, in the background,
// one transaction per table; a table the role does not own or that does not exist is skipped
// and reported, never logged as analysed. A sample data load ends with the same ANALYZE
// (`DemoDataService.analyzeAfterLoad`, tracked as background work, never rejecting); an ANALYZE waits
// for an autovacuum that holds its table (PostgreSQL cancels it after `deadlock_timeout`), skips its
// table while the data access policies are synchronised (the sync's advisory lock, which two ANALYZE
// take shared: both run), and gives up on a
// lock held past 5 s. The sync itself, against an ANALYZE that does not take that lock (autovacuum),
// waits for it: no deadlock. A table without a policy, held by a VACUUM or an index build, does not
// hold the sync.
// @database-spec: run-ci-tests.js runs this file in its serial database lane.

const written = (rows: number) => ({ ok: true, dryRun: false, inserted: rows - Math.floor(rows / 2), updated: Math.floor(rows / 2) });

async function testWrittenRows() {
  assert.equal(writtenRows(written(ANALYZE_AFTER_IMPORT_ROWS)), ANALYZE_AFTER_IMPORT_ROWS, 'inserted and updated rows count');
  assert.equal(writtenRows({ ...written(5000), dryRun: true }), 0, 'a dry run writes nothing');
  assert.equal(writtenRows({ ...written(5000), ok: false }), 0, 'a refused file writes nothing');
  assert.equal(writtenRows({ ok: true, inserted: 5000, updated: 0 }), 0, 'a result that does not say it was no dry run counts nothing');
  assert.equal(writtenRows(null), 0);
  // A CAPEX import writes the spend_* tables since lot Z1: the tables of both natures are one family.
  const lineTables = ['spend_items', 'spend_item_analytics_values', 'spend_versions', 'spend_amounts', 'spend_round_inputs', 'spend_version_totals'];
  assert.deepEqual(lineImportTables('capex'), lineTables);
  assert.deepEqual(lineImportTables('opex'), lineTables);
}

/** analyze_count of the given tables, read on a connection of its own. */
async function analyzeCounts(tables: readonly string[]): Promise<Record<string, number>> {
  const rows: Array<{ name: string; n: number }> = await dataSource.query(
    `SELECT relname::text AS name, analyze_count::int AS n FROM pg_stat_user_tables WHERE relname = ANY ($1::text[])`,
    [tables],
  );
  return Object.fromEntries(rows.map((r) => [r.name, r.n]));
}

/** A request whose transaction is open on its own runner, as TenantInitGuard leaves it. */
async function openRequest() {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  return { req: { queryRunner: runner } as any, runner };
}

async function testBelowThreshold() {
  const tables = lineImportTables('opex');
  for (const result of [written(ANALYZE_AFTER_IMPORT_ROWS - 1), { ...written(50000), dryRun: true }, { ...written(50000), ok: false }]) {
    const { req, runner } = await openRequest();
    try {
      await analyzeAfterLargeImport(req, tables, result);
      assert.equal(req.queryRunner, runner, 'the request keeps its runner');
      assert.ok(runner.isTransactionActive && !runner.isReleased, 'its transaction is left to the interceptor');
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      if (!runner.isReleased) await runner.release();
    }
  }
}

async function testLargeImport() {
  const tables = lineImportTables('opex');
  const before = await analyzeCounts(tables);
  const { req, runner } = await openRequest();
  const [{ xid }] = await runner.query(`SELECT txid_current()::text AS xid`);
  try {
    await analyzeAfterLargeImport(req, tables, written(ANALYZE_AFTER_IMPORT_ROWS));
  } finally {
    if (!runner.isReleased) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  }
  assert.equal(req.queryRunner, null, 'the request gave its runner back');
  assert.equal(req._tenantRunnerReleased, true, 'the interceptor finds it released');
  assert.ok(runner.isReleased && !runner.isTransactionActive, 'its runner is released');
  const [{ status }] = await dataSource.query(`SELECT txid_status($1::bigint) AS status`, [xid]);
  assert.equal(status, 'committed', 'its transaction was committed');
  assert.equal(await waitForBackgroundWork(Date.now() + 60000), 0, 'the ANALYZE finished');
  const after = await analyzeCounts(tables);
  for (const table of tables) assert.ok(after[table] > before[table], `${table} analysed (${before[table]} -> ${after[table]})`);
}

/** Only the tables the role owns are analysed (one transaction each); the others are reported, not counted as analysed. */
async function testSkippedTables() {
  const before = await analyzeCounts(['spend_items']);
  const report = await analyzeTables(dataSource, ['pg_class', 'spend_items', 'no_such_budget_table']);
  assert.deepEqual(report, { analysed: ['spend_items'], notOwned: ['pg_class'], missing: ['no_such_budget_table'], busy: [], failed: [] });
  const after = await analyzeCounts(['spend_items']);
  assert.ok(after.spend_items > before.spend_items, 'the owned table is analysed');
}

/** A sample data load: the budget tables analysed once it is done, in the background, without failing it. */
async function testAfterSampleData() {
  const tables = lineImportTables('opex');
  const before = await analyzeCounts(tables);
  const warnings: string[] = [];
  const service = { dataSource, logger: { warn: (line: string) => warnings.push(line), log: () => undefined } };
  const started = Date.now();
  // The log line names the sample data load, not an import.
  const logged: string[] = [];
  const log = Logger.prototype.log;
  Logger.prototype.log = function (this: Logger, message: any, ...rest: any[]) {
    logged.push(String(message));
    return log.call(this, message, ...rest);
  };
  let elapsed: number;
  try {
    // Private to the service: called as its load calls it, once the loader is done.
    const returned = (DemoDataService.prototype as any).analyzeAfterLoad.call(service);
    assert.ok(backgroundWorkCount() > 0, 'tracked as background work: a stop waits for it');
    assert.equal(await waitForBackgroundWork(Date.now() + 60000), 0, 'tracked as background work, and finished');
    await returned;
    elapsed = Date.now() - started;
  } finally {
    Logger.prototype.log = log;
  }
  assert.ok(logged.some((line) => line.startsWith('ANALYZE after a sample data load: spend_items')), `the log says what wrote the tables: ${logged.join(' | ')}`);
  const after = await analyzeCounts(tables);
  for (const table of tables) assert.ok(after[table] > before[table], `${table} analysed (${before[table]} -> ${after[table]})`);
  assert.deepEqual(warnings, [], 'no failure');
  console.log(`  ANALYZE of ${tables.join(', ')} after a sample data load: ${elapsed} ms`);
}

/** A connection of its own holding `lock` (SQL run in its transaction) until `release()`. */
async function holdLock(sql: string, params: unknown[] = []) {
  const holder = dataSource.createQueryRunner();
  await holder.connect();
  await holder.startTransaction();
  await holder.query(sql, params);
  return async () => {
    await holder.rollbackTransaction().catch(() => undefined);
    await holder.release();
  };
}

/**
 * An autovacuum on the table holds the lock an ANALYZE needs, and PostgreSQL cancels it once it has
 * blocked another session for `deadlock_timeout`: the ANALYZE waits past that and runs. Here the lock
 * is held as long (a little more than `deadlock_timeout`), then let go.
 */
async function testWaitsPastAnAutovacuum() {
  const [{ ms }] = await dataSource.query(`SELECT setting::int AS ms FROM pg_settings WHERE name = 'deadlock_timeout'`);
  const release = await holdLock('LOCK TABLE spend_items IN SHARE UPDATE EXCLUSIVE MODE');
  const held = Number(ms) + 200;
  const timer = setTimeout(() => void release(), held);
  try {
    const started = Date.now();
    const report = await analyzeTables(dataSource, ['spend_items']);
    const waited = Date.now() - started;
    assert.deepEqual([report.analysed, report.failed], [['spend_items'], []], 'analysed once the lock was let go');
    assert.ok(waited >= held - 50, `waited ${waited} ms, past deadlock_timeout (${ms} ms)`);
  } finally {
    clearTimeout(timer);
    await release().catch(() => undefined);
  }
}

/** A lock held past the ANALYZE's 5 s: it gives up, reports the table, never throws. */
async function testGivesUpOnALongLock() {
  const release = await holdLock('LOCK TABLE spend_items IN SHARE UPDATE EXCLUSIVE MODE');
  try {
    const started = Date.now();
    const report = await analyzeTables(dataSource, ['spend_items']);
    const waited = Date.now() - started;
    assert.deepEqual([report.analysed, report.failed], [[], ['spend_items (55P03)']], 'gave up on the lock, reported');
    assert.ok(waited >= 4900 && waited < 8000, `gave up after ${waited} ms`);
  } finally {
    await release();
  }
}

/** While the data access policies are synchronised (the sync's advisory lock held), the ANALYZE skips its table at once. */
async function testSkipsWhileTheSyncRuns() {
  const release = await holdLock(`SELECT pg_advisory_xact_lock(hashtext($1)::bigint)`, [DATA_ACCESS_SYNC_LOCK]);
  const warnings: string[] = [];
  const warn = Logger.prototype.warn;
  Logger.prototype.warn = function (this: Logger, message: any) { warnings.push(String(message)); };
  try {
    const started = Date.now();
    const report = await analyzeTables(dataSource, ['spend_items', 'spend_versions']);
    const waited = Date.now() - started;
    assert.deepEqual([report.analysed, report.busy, report.failed], [[], ['spend_items', 'spend_versions'], []], 'skipped, reported');
    assert.ok(waited < 1000, `skipped at once (${waited} ms)`);
    assert.ok(warnings.some((line) => /skipped spend_items, spend_versions: the data access policies were being synchronised/.test(line)), `logged: ${warnings.join(' | ')}`);
  } finally {
    Logger.prototype.warn = warn;
    await release();
  }
  const report = await analyzeTables(dataSource, ['spend_items']);
  assert.deepEqual(report.analysed, ['spend_items'], 'the lock let go: analysed');
}

/**
 * Two ANALYZE at once (two loads): each takes the sync's lock shared, so neither skips the other.
 * Here one holds it, as an ANALYZE in its transaction does, while the other runs; then two run together.
 */
async function testTwoAnalyzeAtOnce() {
  const release = await holdLock(`SELECT pg_advisory_xact_lock_shared(hashtext($1)::bigint)`, [DATA_ACCESS_SYNC_LOCK]);
  try {
    const report = await analyzeTables(dataSource, ['spend_items']);
    assert.deepEqual([report.analysed, report.busy, report.failed], [['spend_items'], [], []], 'another ANALYZE holding the lock: analysed');
  } finally {
    await release();
  }
  const both = await Promise.all([analyzeTables(dataSource, ['spend_items', 'spend_versions']), analyzeTables(dataSource, ['spend_versions', 'spend_items'])]);
  for (const report of both) {
    assert.deepEqual([report.analysed.sort(), report.busy, report.failed], [['spend_items', 'spend_versions'], [], []], 'two at once: both analysed');
  }
}

const SYNC_LOCK = /EXECUTE format\('LOCK TABLE public\.%I IN SHARE UPDATE EXCLUSIVE MODE', r\.relname\);/;

/**
 * `data_access_sync_policies()` itself against an ANALYZE that does not take its advisory lock, as an
 * autovacuum's: the sync grants (it writes the table's `pg_class` row, which an ANALYZE writes last),
 * then needs the table for a policy. Here the ANALYZE's transaction holds a table of the policies
 * until the sync waits, then analyses `analysed`. Returns the error code of each.
 */
async function syncAgainstAnAnalyze(analysed: string, former = false): Promise<{ sync: string | null; analyze: string | null }> {
  const code = (error: any): string => error?.driverError?.code ?? error?.code ?? String(error);
  const analyst = dataSource.createQueryRunner();
  const lead = dataSource.createQueryRunner();
  try {
    await analyst.connect();
    await lead.connect();
    await lead.startTransaction();
    if (former) {
      // The function without its locks, in this transaction alone.
      const [{ body }] = await lead.query(`SELECT pg_get_functiondef('public.data_access_sync_policies()'::regprocedure) AS body`);
      const unlocked = String(body).replace(SYNC_LOCK, 'NULL;');
      assert.notEqual(unlocked, body, 'the sync locks the tables of its policies');
      await lead.query(unlocked);
    }
    await lead.query(`SET LOCAL lock_timeout = '30s'`);
    const [{ pid }] = await lead.query(`SELECT pg_backend_pid() AS pid`);
    await analyst.startTransaction();
    await analyst.query('LOCK TABLE spend_items IN SHARE UPDATE EXCLUSIVE MODE');
    const sync = lead.query('SELECT data_access_sync_policies()').then(() => null, code);
    for (const started = Date.now(); ;) {
      const [{ waits }] = await dataSource.query(
        `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid = $1 AND relation = 'spend_items'::regclass AND NOT granted) AS waits`, [pid],
      );
      if (waits) break;
      assert.ok(Date.now() - started < 30000, 'the sync reaches the table the ANALYZE holds');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const analyze = await analyst.query(`ANALYZE ${analysed}`).then(() => null, code);
    await analyst.rollbackTransaction();
    return { sync: await sync, analyze };
  } finally {
    for (const runner of [analyst, lead]) {
      if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
      await runner.release();
    }
  }
}

/** `fn` with a policy of spend_items missing (committed: the sync has to need the table), put back after it. */
async function withAMissingPolicy(fn: () => Promise<void>) {
  const [{ present }] = await dataSource.query(`SELECT to_regrole('kanap_data_limited') IS NOT NULL AS present`);
  if (!present) {
    if (process.env.CI) assert.fail('CI installs kanap_data_limited before the migrations');
    console.log('  skip - kanap_data_limited not installed');
    return;
  }
  const restored = async () => {
    const [{ back }] = await dataSource.query(`SELECT count(*)::int AS back FROM pg_policies WHERE policyname = 'spend_items_data_access_select'`);
    return back === 1;
  };
  await dataSource.query('DROP POLICY IF EXISTS spend_items_data_access_select ON spend_items');
  try {
    await fn();
  } finally {
    await dataSource.query('SELECT data_access_sync_policies()');
  }
  assert.ok(await restored(), 'the policy is back');
}

/**
 * Whatever the ANALYZE's transaction analyses next, the table it holds or one without a policy, the
 * sync has granted nothing yet. Control: without its locks, one of the two is cancelled.
 */
async function testNoDeadlockWithTheSync() {
  await withAMissingPolicy(async () => {
    for (const analysed of ['spend_items', 'audit_log']) {
      const control = await syncAgainstAnAnalyze(analysed, true);
      assert.ok([control.sync, control.analyze].includes('40P01'), `${analysed}: without its locks, one is cancelled (${JSON.stringify(control)})`);
      assert.deepEqual(await syncAgainstAnAnalyze(analysed), { sync: null, analyze: null }, `${analysed}: the sync waits for the ANALYZE, neither is cancelled`);
    }
  });
}

/** A VACUUM or a CREATE INDEX CONCURRENTLY holds this lock as long as it runs: on a table without a policy, the sync goes on. */
async function testATableWithoutPolicyDoesNotHoldTheSync() {
  await withAMissingPolicy(async () => {
    const release = await holdLock('LOCK TABLE audit_log, users IN SHARE UPDATE EXCLUSIVE MODE');
    const lead = dataSource.createQueryRunner();
    try {
      await lead.connect();
      await lead.startTransaction();
      await lead.query(`SET LOCAL lock_timeout = '2s'`);
      await lead.query('SELECT data_access_sync_policies()');
      await lead.commitTransaction();
    } finally {
      if (lead.isTransactionActive) await lead.rollbackTransaction();
      await lead.release();
      await release();
    }
  });
}

void runSpecs('budget-import-statistics.integration.spec', [
  ['rows of the file written', testWrittenRows],
  ['below the threshold, a dry run, a refused file: nothing', testBelowThreshold],
  ['a large import: committed, then its tables analysed', testLargeImport],
  ['a table the role does not own, a missing table: skipped and reported', testSkippedTables],
  ['a sample data load: its tables analysed in the background', testAfterSampleData],
  ['an autovacuum on the table: waited for, then analysed', testWaitsPastAnAutovacuum],
  ['a lock held past 5 s: given up, reported', testGivesUpOnALongLock],
  ['the data access sync running: skipped at once, logged', testSkipsWhileTheSyncRuns],
  ['two ANALYZE at once: both analysed', testTwoAnalyzeAtOnce],
  ['the data access sync against an ANALYZE that does not take its lock: no deadlock', testNoDeadlockWithTheSync],
  ['the data access sync while a table without a policy is in use: not held', testATableWithoutPolicyDoesNotHoldTheSync],
]);
