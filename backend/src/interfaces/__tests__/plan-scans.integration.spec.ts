// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { assertNoScanPerRow, type Statement } from './plan-scans';

// The proof of a plan fails, rather than waits, on a replay that does not finish; the caller's setting is back after.

const sleeper: Statement = ['SELECT pg_sleep(5), (SELECT count(*) FROM interfaces) AS n', []];
const sound: Statement = ['SELECT count(*) FROM interfaces', []];

async function run() {
  await dataSource.initialize();
  const tenantId = randomUUID();
  try {
    await assert.rejects(assertNoScanPerRow(tenantId, [sleeper], 'sleeper', { timeout: 300 }),
      /sleeper: the plan does not finish within 0\.3 s/);
    assert.match(await assertNoScanPerRow(tenantId, [sound], 'sound'), /^1 reads/);
    console.log('ok - in a transaction of its own: a replay past its delay fails, a sound one passes');
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query("SELECT set_config('app.current_tenant', $1, true)", [tenantId]);
      await runner.query("SET LOCAL statement_timeout = '45s'");
      await assert.rejects(assertNoScanPerRow(tenantId, [sleeper], 'sleeper', { runner, timeout: 300 }), /the plan does not finish/);
      assert.equal((await runner.query('SHOW statement_timeout'))[0].statement_timeout, '45s');
      assert.match(await assertNoScanPerRow(tenantId, [sound], 'sound', { runner }), /^1 reads/);
      assert.equal((await runner.query('SHOW statement_timeout'))[0].statement_timeout, '45s');
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
    console.log("ok - in the caller's transaction: the same, its statement_timeout back after each");
  } finally {
    await dataSource.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
