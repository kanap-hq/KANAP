// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PortfolioRequestsService } from '../portfolio-requests.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The requests list sorts on the columns its screen shows: the number, and the names of the
 * linked source, category, stream, company and requestor, alphabetically. The rows and the ids
 * the navigation reads follow the same order, in both directions, whatever the creation dates say.
 */

async function seedRequest(runner: QueryRunner, tenantId: string, itemNumber: number, createdAt: string, extra: Record<string, unknown> = {}) {
  const cols = Object.keys(extra);
  const [row] = await runner.query(
    `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, created_at, updated_at${cols.length ? `, ${cols.join(', ')}` : ''})
     VALUES ($1, $2, $3, 'pending_review', $4::timestamptz, $4::timestamptz${cols.length ? `, ${cols.map((_, i) => `$${5 + i}`).join(', ')}` : ''}) RETURNING id`,
    [tenantId, itemNumber, `Request ${itemNumber}`, createdAt, ...Object.values(extra)],
  );
  return row.id as string;
}

async function seedNamed(runner: QueryRunner, table: string, tenantId: string, name: string): Promise<string> {
  const [row] = await runner.query(`INSERT INTO ${table} (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
  return row.id as string;
}

async function testSortByNumberAndLinkedNames() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'req-sort');
    // Creation runs against the number: the first created holds the highest number.
    const r3 = await seedRequest(runner, tenantId, 3, '2026-01-01T00:00:00Z');
    const r1 = await seedRequest(runner, tenantId, 1, '2026-02-01T00:00:00Z');
    const r2 = await seedRequest(runner, tenantId, 2, '2026-03-01T00:00:00Z');

    const svc = new PortfolioRequestsService(undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const rows = (sort: string) => svc.list({ page: 1, limit: 50, sort, status: 'all' }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (sort: string) => svc.listIds({ sort, status: 'all' }, opts).then((page) => page.ids);

    assert.deepEqual(await rows('item_number:ASC'), [r1, r2, r3], 'the rows follow the number upwards');
    assert.deepEqual(await rows('item_number:DESC'), [r3, r2, r1], 'the rows follow the number downwards');
    assert.deepEqual(await ids('item_number:ASC'), [r1, r2, r3], 'the ids follow the number upwards');
    assert.deepEqual(await ids('item_number:DESC'), [r3, r2, r1], 'the ids follow the number downwards');

    // Requestor names: the alphabet, not the creation order.
    const [roleRow] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Sort test role') RETURNING id`, [tenantId]);
    const roleId = roleRow.id as string;
    const seedUser = async (first: string, last: string) => {
      const [row] = await runner.query(
        `INSERT INTO users (tenant_id, first_name, last_name, email, role_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, first, last, `${first.toLowerCase()}.${last.toLowerCase()}@example.test`, roleId],
      );
      return row.id as string;
    };
    const zoe = await seedUser('Zoe', 'Zulu');
    const amy = await seedUser('Amy', 'Alpha');
    const mia = await seedUser('Mia', 'Mike');
    await runner.query(`UPDATE portfolio_requests SET requestor_id = $1 WHERE id = $2`, [zoe, r1]);
    await runner.query(`UPDATE portfolio_requests SET requestor_id = $1 WHERE id = $2`, [amy, r2]);
    await runner.query(`UPDATE portfolio_requests SET requestor_id = $1 WHERE id = $2`, [mia, r3]);
    assert.deepEqual(await rows('requestor_name:ASC'), [r2, r3, r1], 'the rows follow the requestor name');
    assert.deepEqual(await rows('requestor_name:DESC'), [r1, r3, r2], 'the rows follow the requestor name downwards');
    assert.deepEqual(await ids('requestor_name:ASC'), [r2, r3, r1], 'the ids follow the requestor name');
    assert.deepEqual(await ids('requestor_name:DESC'), [r1, r3, r2], 'the ids follow the requestor name downwards');
  });
}

void runSpecs('requests-list-sort', [
  ['testSortByNumberAndLinkedNames', testSortByNumberAndLinkedNames],
]);

void dataSource;
