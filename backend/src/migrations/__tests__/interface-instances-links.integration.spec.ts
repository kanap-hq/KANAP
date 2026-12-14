// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import { prepareSharing, PRIVATE_LINK, setTenant, SHARE } from './interface-instances.fixtures';

/** Two real sessions, in both lock orders. The FK locks the private key until the writer commits. */
async function race(left: QueryRunner, right: QueryRunner, w: Awaited<ReturnType<typeof prepareSharing>>, linkFirst: boolean) {
  const share = (r: QueryRunner) => r.query(SHARE, [w.tenantId, w.first, w.leg, w.shared]);
  const link = (r: QueryRunner) => r.query(PRIVATE_LINK, [w.tenantId, w.first, w.network]);
  const first = linkFirst ? link : share;
  const second = linkFirst ? share : link;
  await left.startTransaction();
  await right.startTransaction();
  try {
    await setTenant(left, w.tenantId);
    await setTenant(right, w.tenantId);
    await right.query("SET LOCAL lock_timeout = '4s'");
    const [{ pid }] = await right.query('SELECT pg_backend_pid() AS pid');
    await first(left);
    const outcome = second(right).then(() => 'accepted', (err) => err.code);
    let waited = false;
    for (let attempt = 0; attempt < 100 && !waited; attempt++) {
      const [row] = await left.query('SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked', [pid]);
      waited = row.blocked;
      if (!waited) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await left.commitTransaction();
    assert.ok(waited, 'the second writer waited for the private-key holder');
    assert.ok(['23503', '23001'].includes(await outcome), 'the second writer saw the committed ownership');
  } finally {
    if (left.isTransactionActive) await left.rollbackTransaction();
    if (right.isTransactionActive) await right.rollbackTransaction();
  }
}

async function main() {
  const spec = 'interface-instances-links';
  assertThrowawayDatabase(spec);
  await dataSource.initialize();
  await assertThrowawayConnection(dataSource, spec);
  const left = dataSource.createQueryRunner();
  const right = dataSource.createQueryRunner();
  let tenantId: string | undefined;
  try {
    const w = await dataSource.transaction(async (m) => {
      const seeded = await prepareSharing(m.queryRunner!);
      await m.query('DELETE FROM interface_connection_links WHERE tenant_id = $1', [seeded.tenantId]);
      return seeded;
    });
    tenantId = w.tenantId;
    await race(left, right, w, true);
    await dataSource.transaction(async (m) => {
      await setTenant(m.queryRunner!, w.tenantId);
      await m.query('DELETE FROM interface_connection_links WHERE tenant_id = $1', [w.tenantId]);
    });
    await race(left, right, w, false);
  } finally {
    await left.release();
    await right.release();
    try {
      if (tenantId) await dataSource.transaction(async (m) => {
        await setTenant(m.queryRunner!, tenantId!);
        for (const table of ['interfaces', 'interface_shared_configs', 'interface_shared_legs', 'connections',
          'applications', 'companies', 'item_sequences', 'search_index']) {
          await m.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [tenantId]);
        }
        await m.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
      });
    } finally {
      await dataSource.destroy();
    }
  }
  console.log('interface-instances-links: ok');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
