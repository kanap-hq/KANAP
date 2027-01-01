// @throwaway-db-spec: commits two tables of its own, dropped at the end.
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { withRlsDisabled } from '../migration-rls';
import { assertThrowawayConnection, assertThrowawayDatabase } from './throwaway-database';

// `withRlsDisabled`, the helper of the migrations, on a real database: the error of the migration
// always comes out, and the row level security found comes back. The helper runs in the caller's
// transaction, or in one of its own: no other session ever sees a table without its protection.

const SPEC = 'migration-rls.integration.spec.ts';
const FIRST = 'zz_migration_rls_first';
const SECOND = 'zz_migration_rls_second';
const TABLES = [FIRST, SECOND];
const PROTECTED = { [FIRST]: 'enabled forced', [SECOND]: 'enabled' };

async function protections(runner: QueryRunner): Promise<Record<string, string>> {
  const rows: Array<{ relname: string; state: string }> = await runner.query(
    `SELECT relname, concat_ws(' ', CASE WHEN relrowsecurity THEN 'enabled' END, CASE WHEN relforcerowsecurity THEN 'forced' END) AS state
       FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1) ORDER BY relname`,
    [TABLES],
  );
  return Object.fromEntries(rows.map((row) => [row.relname, row.state]));
}

const failingRepair = (runner: QueryRunner) => () => runner.query(`INSERT INTO ${FIRST} (n) VALUES (-1)`);
const REPAIR_ERROR = /violates check constraint "zz_migration_rls_positive"/;

async function testSuccess(runner: QueryRunner) {
  const other = dataSource.createQueryRunner();
  try {
    const [seen, elsewhere] = await withRlsDisabled(runner, TABLES, async () => {
      await runner.query(`INSERT INTO ${FIRST} (n) VALUES (1)`);
      return [await protections(runner), await protections(other)];
    });
    assert.deepEqual(seen, { [FIRST]: 'forced', [SECOND]: '' }, 'off while the function runs');
    assert.deepEqual(elsewhere, PROTECTED, 'and for its transaction alone');
    assert.deepEqual(await protections(other), PROTECTED, 'back after it');
    assert.equal(runner.isTransactionActive, false);
    // The owner reads its table under FORCE: the row is counted without it.
    await other.query(`ALTER TABLE ${FIRST} NO FORCE ROW LEVEL SECURITY`);
    const [{ n }] = await other.query(`SELECT count(*)::int AS n FROM ${FIRST}`);
    await other.query(`ALTER TABLE ${FIRST} FORCE ROW LEVEL SECURITY`);
    assert.equal(n, 1, 'what the function wrote is kept');
  } finally {
    await other.release();
  }
}

async function testFailureOutsideTransaction(runner: QueryRunner) {
  await assert.rejects(withRlsDisabled(runner, TABLES, failingRepair(runner)), REPAIR_ERROR);
  assert.deepEqual(await protections(runner), PROTECTED, 'put back by the helper');
}

async function testTableMissingOutsideTransaction(runner: QueryRunner) {
  await assert.rejects(withRlsDisabled(runner, [FIRST, 'zz_migration_rls_absent'], async () => undefined), /"zz_migration_rls_absent" does not exist/);
  assert.deepEqual(await protections(runner), PROTECTED, 'the table already switched off is put back');
}

async function testQueryFailureInTransaction(runner: QueryRunner) {
  await runner.startTransaction();
  try {
    await assert.rejects(withRlsDisabled(runner, TABLES, failingRepair(runner)), REPAIR_ERROR, 'the error of the repair, not "current transaction is aborted"');
  } finally {
    await runner.rollbackTransaction();
  }
  assert.deepEqual(await protections(runner), PROTECTED, 'back with the rollback');
}

async function testCodeFailureInTransaction(runner: QueryRunner) {
  await runner.startTransaction();
  try {
    await assert.rejects(withRlsDisabled(runner, TABLES, async () => { throw new Error('refused by the code'); }), /refused by the code/);
    assert.deepEqual(await protections(runner), PROTECTED, 'the transaction still answers: put back in it');
  } finally {
    await runner.rollbackTransaction();
  }
}

async function testRestoreFailure(runner: QueryRunner) {
  await runner.startTransaction();
  try {
    await assert.rejects(
      withRlsDisabled(runner, TABLES, async () => { await runner.query('SELECT 1/0').catch(() => undefined); }),
      /current transaction is aborted/,
      'a function that says it succeeded does not hide protections left off',
    );
  } finally {
    await runner.rollbackTransaction();
  }
}

/** The function opens a transaction and leaves it behind, aborted or not. */
async function testOwnTransactionLeftBehind(runner: QueryRunner) {
  const begin = { typeorm: () => runner.startTransaction(), sql: () => runner.query('BEGIN') };
  for (const [name, open] of Object.entries(begin)) {
    await assert.rejects(withRlsDisabled(runner, TABLES, async () => { await open(); await failingRepair(runner)(); }), REPAIR_ERROR);
    await assertLeft(runner, `${name}, aborted`);
    await assert.rejects(withRlsDisabled(runner, TABLES, async () => { await open(); throw new Error('refused by the code'); }), /refused by the code/);
    await assertLeft(runner, `${name}, still open`);
    await assert.rejects(
      withRlsDisabled(runner, TABLES, async () => { await open(); await runner.query('SELECT 1/0').catch(() => undefined); }),
      /current transaction is aborted/,
    );
    await assertLeft(runner, `${name}, aborted and said to have succeeded`);
  }
}

/** What the caller does after an error (a rollback) changes nothing: the protections are committed. */
async function assertLeft(runner: QueryRunner, label: string) {
  assert.equal(runner.isTransactionActive, false, label);
  await runner.query('ROLLBACK');
  assert.deepEqual(await protections(runner), PROTECTED, label);
}

async function main() {
  assertThrowawayDatabase(SPEC);
  await dataSource.initialize();
  await assertThrowawayConnection(dataSource, SPEC);
  const runner = dataSource.createQueryRunner();
  const drop = () => runner.query(`DROP TABLE IF EXISTS ${TABLES.join(', ')}`);
  let failed = 0;
  try {
    await drop();
    await runner.query(`CREATE TABLE ${FIRST} (n int CONSTRAINT zz_migration_rls_positive CHECK (n > 0))`);
    await runner.query(`CREATE TABLE ${SECOND} (n int)`);
    await runner.query(`ALTER TABLE ${FIRST} ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${SECOND} ENABLE ROW LEVEL SECURITY`);
    assert.deepEqual(await protections(runner), PROTECTED);
    for (const test of [
      testSuccess, testFailureOutsideTransaction, testTableMissingOutsideTransaction,
      testQueryFailureInTransaction, testCodeFailureInTransaction, testRestoreFailure, testOwnTransactionLeftBehind,
    ]) {
      try {
        await test(runner);
        console.log(`  ✓ ${test.name}`);
      } catch (error) {
        failed += 1;
        console.error(`  ✗ ${test.name}: ${(error as Error).message}`);
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.query('ROLLBACK');
        await runner.query(`ALTER TABLE ${FIRST} ENABLE ROW LEVEL SECURITY`);
        await runner.query(`ALTER TABLE ${SECOND} ENABLE ROW LEVEL SECURITY`);
      }
    }
  } finally {
    await drop();
    await runner.release();
    await dataSource.destroy();
  }
  if (failed) throw new Error(`${failed} test(s) failed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
