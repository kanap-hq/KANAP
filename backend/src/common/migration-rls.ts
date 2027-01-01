import type { QueryRunner } from 'typeorm';

/** `in_failed_sql_transaction`: the transaction answers nothing more, its rollback puts everything back. */
const ABORTED_TRANSACTION = '25P02';

/**
 * For migrations, which run without app.current_tenant while FORCE RLS binds the table owner:
 * runs `fn` with RLS disabled on `tables`, then puts back the state found (ENABLE, FORCE), also
 * when `fn` throws. Always in a transaction, the caller's or one of its own: RLS is never off
 * outside it, and a rollback puts it back. The error of `fn` always comes out: a table that could
 * not be put back is logged beside it, except in a transaction that error aborted.
 */
export async function withRlsDisabled<T>(queryRunner: QueryRunner, tables: readonly string[], fn: () => Promise<T>): Promise<T> {
  if (!queryRunner.isTransactionActive) return inOwnTransaction(queryRunner, () => withRlsDisabled(queryRunner, tables, fn));
  const states: Array<{ relname: string; enabled: boolean; forced: boolean }> = await queryRunner.query(
    `SELECT relname, relrowsecurity AS enabled, relforcerowsecurity AS forced
       FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1)`,
    [tables],
  );
  /** Every table is tried, whatever becomes of the others; returns the failures. */
  const putBack = async () => {
    const failures: Array<{ table: string; error: any }> = [];
    for (const { relname: table, enabled, forced } of states) {
      try {
        if (enabled) await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
        if (forced) await queryRunner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      } catch (error) {
        failures.push({ table, error });
      }
    }
    return failures;
  };
  let result: T;
  try {
    for (const table of tables) await queryRunner.query(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
    result = await fn();
  } catch (error) {
    for (const failure of await putBack()) {
      if ((failure.error?.driverError?.code ?? failure.error?.code) === ABORTED_TRANSACTION) continue;
      console.error(`[Migration] row level security of ${failure.table} not put back: ${failure.error?.message ?? failure.error}`);
    }
    throw error;
  }
  const [failure] = await putBack();
  if (failure) throw failure.error;
  return result;
}

/** A transaction `fn` opened and left behind (a savepoint of this one) ends with it. */
async function inOwnTransaction<T>(queryRunner: QueryRunner, fn: () => Promise<T>): Promise<T> {
  await queryRunner.startTransaction();
  try {
    const result = await fn();
    while (queryRunner.isTransactionActive) await queryRunner.commitTransaction();
    return result;
  } catch (error) {
    while (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
    throw error;
  }
}
