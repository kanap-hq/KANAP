// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { BusinessProcessesService } from '../business-processes.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The business processes list sorts on the owner's name, alphabetically. The rows and the ids
 * the navigation reads follow the same order, in both directions, whatever the creation dates say.
 */

async function testSortByOwnerName() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'bp-sort');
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

    // Creation runs against the owner name: the first created holds the last owner alphabetically.
    const seedProcess = async (name: string, ownerId: string | null, createdAt: string) => {
      const [row] = await runner.query(
        `INSERT INTO business_processes (tenant_id, name, owner_user_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4::timestamptz, $4::timestamptz) RETURNING id`,
        [tenantId, name, ownerId, createdAt],
      );
      return row.id as string;
    };
    const p3 = await seedProcess('Process 3', zoe, '2026-01-01T00:00:00Z');
    const p1 = await seedProcess('Process 1', amy, '2026-02-01T00:00:00Z');
    const p2 = await seedProcess('Process 2', mia, '2026-03-01T00:00:00Z');

    const none = await seedProcess('Process 4', null, '2026-01-15T00:00:00Z');

    const svc = new BusinessProcessesService(undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager };
    const rows = (sort: string) => svc.list({ page: 1, limit: 50, sort }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (sort: string) => svc.listIds({ sort }, opts).then((page) => page.ids);

    assert.deepEqual(await rows('owner_name:ASC'), [p1, p2, p3, none], 'the rows follow the owner name upwards');
    assert.deepEqual(await rows('owner_name:DESC'), [p3, p2, p1, none], 'the rows follow the owner name downwards');
    assert.deepEqual(await ids('owner_name:ASC'), [p1, p2, p3, none], 'the ids follow the owner name upwards');
    assert.deepEqual(await ids('owner_name:DESC'), [p3, p2, p1, none], 'the ids follow the owner name downwards');
  });
}

void runSpecs('business-processes-list-sort', [
  ['testSortByOwnerName', testSortByOwnerName],
]);

void dataSource;
