import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { seed } from '../../spend/__tests__/race-harness';

/**
 * The proof of a read's plan that does not depend on the load of the machine: its statements replayed under
 * EXPLAIN ANALYZE, on the statistics of the moment, counting the rows each node of the plan handles over all its loops.
 * A plan of stale statistics reads a whole table (or a whole intermediate result) for each row of another: the node
 * handles the table's rows times the outer rows. A read passes when no scan of a table of the model handles more than
 * `factor` times what one reading of the whole table visits, and no other node more than `factor` times all of them
 * together, a few rows per loop aside (a lookup by index). Counted in rows, not in milliseconds.
 * It does not see a table of fewer than `LOOKUP_ROWS` rows read for each row, nor what a SQL function reads inside: give a
 * per-row read a table of a few hundred rows (another workspace's will do), and read no table through a function.
 */

/** The tables that grow with the interfaces of a workspace. */
export const MODEL_TABLES = ['interfaces', 'interface_legs', 'interface_bindings', 'interface_instances',
  'interface_middleware_applications', 'interface_companies'] as const;
/** The rows a lookup by index, or a small table read for each row, may handle at each loop. */
const LOOKUP_ROWS = 32;

export type Statement = [sql: string, params: unknown[] | undefined];
type Node = { label: string; table: string | null; loops: number; rows: number };

function nodes(plan: any, tables: readonly string[] = MODEL_TABLES, out: Node[] = []): Node[] {
  const relation: string | undefined = plan['Relation Name'];
  const loops = Number(plan['Actual Loops'] ?? 0);
  // Rows and removed rows are averages over the loops.
  const perLoop = ['Actual Rows', 'Rows Removed by Filter', 'Rows Removed by Index Recheck', 'Rows Removed by Join Filter']
    .reduce((sum, key) => sum + Number(plan[key] ?? 0), 0);
  // A bitmap index scan counts the index entries of dead rows too; its heap scan counts the rows visited.
  if (plan['Node Type'] !== 'Bitmap Index Scan') out.push({
    label: [plan['Node Type'], relation ?? plan['CTE Name'] ?? plan['Subplan Name'] ?? plan.Plans?.[0]?.['Relation Name']].filter(Boolean).join(' on '),
    table: relation && tables.includes(relation) ? relation : null,
    loops, rows: Math.round(loops * perLoop),
  });
  for (const child of plan.Plans ?? []) nodes(child, tables, out);
  return out;
}

const plan = async (runner: { query: (sql: string, params?: unknown[]) => Promise<any> }, sql: string, params: unknown[] = []) =>
  (await runner.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, params))[0]['QUERY PLAN'][0].Plan;

/**
 * `run` in the tenant's context, each statement under `timeout` ms: a transaction of its own, or a savepoint of `runner`
 * undone after, its settings with it (the caller's `statement_timeout` back).
 */
async function within<T>(tenantId: string, runner: QueryRunner | undefined, timeout: number, run: (runner: QueryRunner) => Promise<T>): Promise<T> {
  const limited = async (on: QueryRunner) => {
    await on.query(`SET LOCAL statement_timeout = ${Math.max(1, Math.floor(timeout))}`);
    return run(on);
  };
  if (!runner) return seed(tenantId, limited);
  await runner.query('SAVEPOINT plan_scans');
  try { return await limited(runner); } finally { await runner.query('ROLLBACK TO SAVEPOINT plan_scans'); }
}

/** The rows one sequential reading of each table visits in the tenant's context (all the tenants' rows, RLS filtering). */
async function wholeTables(tenantId: string, on: QueryRunner | undefined, timeout: number, tables: readonly string[]): Promise<Map<string, number>> {
  return within(tenantId, on, timeout, async (runner) => {
    for (const setting of ['enable_indexscan', 'enable_bitmapscan', 'enable_indexonlyscan']) await runner.query(`SET LOCAL ${setting} = off`);
    const out = new Map<string, number>();
    for (const table of tables) {
      out.set(table, nodes(await plan(runner, `SELECT 1 FROM ${table}`), tables).reduce((sum, node) => sum + (node.table ? node.rows : 0), 0));
    }
    return out;
  });
}

/**
 * Replays the reads among `statements` (those that select from a table of the model, or of `tables` when a read needs
 * more of them) and fails when a node handles a
 * table, or all of them, more than `factor` times. Returns the largest ratio found, for the log. With `runner`, the replay
 * runs in its transaction (rows it has not committed), in a savepoint undone after. A replay that runs past `timeout` ms
 * (no speed bound: a sound replay takes milliseconds) fails, saying the plan does not finish.
 */
export async function assertNoScanPerRow(tenantId: string, statements: Statement[], label: string,
  { factor = 2, runner, timeout = 120_000, tables = MODEL_TABLES }:
  { factor?: number; runner?: QueryRunner; timeout?: number; tables?: readonly string[] } = {}): Promise<string> {
  const reads = statements.filter(([sql]) => /^\s*(SELECT|WITH)\b/i.test(sql) && tables.some((table) => sql.includes(table)));
  assert.ok(reads.length, `${label}: no read of the model captured`);
  const unfinished = (error: any) => {
    if ((error?.code ?? error?.driverError?.code) === '57014') assert.fail(`${label}: the plan does not finish within ${timeout / 1000} s`);
    throw error;
  };
  const whole = await wholeTables(tenantId, runner, timeout, tables).catch(unfinished);
  const all = [...whole.values()].reduce((sum, rows) => sum + rows, 0);
  let worst = { ratio: 0, at: '' };
  const failures: string[] = [];
  await within(tenantId, runner, timeout, async (runner) => {
    for (const [sql, params] of reads) {
      for (const node of nodes(await plan(runner, sql, params ?? []), tables)) {
        const reference = node.table ? whole.get(node.table) ?? 0 : all;
        const ratio = Math.max(0, node.rows - LOOKUP_ROWS * node.loops) / Math.max(reference, 1);
        const at = `${node.label}: ${node.rows} rows over ${node.loops} loops, ${node.table ? 'the table' : 'the tables'} ${reference}`;
        if (ratio > worst.ratio) worst = { ratio, at };
        if (ratio > factor) failures.push(`${at}, in ${sql.replace(/\s+/g, ' ').slice(0, 160)}`);
      }
    }
  }).catch(unfinished);
  assert.deepEqual(failures, [], `${label}: a scan per row`);
  return `${reads.length} reads, at most ${worst.ratio.toFixed(2)} times (${worst.at})`;
}

/**
 * Keeps the planner's statistics of `tables` as they are until the release it returns (call it in a `finally`; once
 * is enough), which tells how many analyses ran meanwhile (0 expected). Autovacuum skips an ANALYZE whose lock it cannot take at once; this lock (share update
 * exclusive, on a connection of its own outside the pool) blocks no read or write, and an ANALYZE run by hand waits for
 * the release. Without it, autovacuum may refresh the statistics after a bulk write, even between a read and its
 * replay, which then proves the plan of fresh statistics.
 */
export async function holdStatistics(tables: readonly string[]): Promise<() => Promise<number>> {
  // The driver's own library, outside its pool: a connection of the pool held here would keep it busy.
  const { Client } = (dataSource.driver as any).postgres;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  // A connection lost while held (the server restarted, or ended it) must not end the process as an unhandled error.
  client.on('error', (error: Error) => console.error(`statistics hold: ${error.message}`));
  await client.connect();
  const analyses = async () => {
    await client.query('SELECT pg_stat_clear_snapshot()');
    return Number((await client.query(`SELECT COALESCE(sum(analyze_count + autoanalyze_count), 0) AS n FROM pg_stat_user_tables
      WHERE schemaname = current_schema() AND relname = ANY($1)`, [tables])).rows[0].n);
  };
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout = '60s'");
  await client.query(`LOCK TABLE ${tables.join(', ')} IN SHARE UPDATE EXCLUSIVE MODE`);
  const before = await analyses();
  let released: Promise<number> | null = null;
  // Once only: a `finally` may call it again after the count was read.
  return () => (released ??= (async () => {
    try {
      const after = await analyses();
      await client.query('COMMIT');
      return after - before;
    } finally {
      await client.end();
    }
  })());
}
