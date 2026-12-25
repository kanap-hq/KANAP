// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { ContactsService } from '../contacts.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The contacts list sorts on the columns its screen shows: job title, phone and mobile
 * alphabetically. The rows and the ids the navigation reads follow the same order, in both
 * directions, whatever the creation dates say.
 */

async function seedContact(runner: QueryRunner, tenantId: string, itemNumber: number, createdAt: string, extra: Record<string, unknown>) {
  const [row] = await runner.query(
    `INSERT INTO contacts (tenant_id, item_number, email, created_at, updated_at, ${Object.keys(extra).join(', ')})
     VALUES ($1, $2, $3, $4::timestamptz, $4::timestamptz, ${Object.keys(extra).map((_, i) => `$${5 + i}`).join(', ')}) RETURNING id`,
    [tenantId, itemNumber, `contact-${itemNumber}@example.test`, createdAt, ...Object.values(extra)],
  );
  return row.id as string;
}

async function testSortByJobTitlePhoneMobile() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'contact-sort');
    // Creation runs against every sorted value: the first created holds the highest values.
    const c3 = await seedContact(runner, tenantId, 3, '2026-01-01T00:00:00Z', { job_title: 'Zookeeper', phone: '999', mobile: '999' });
    const c1 = await seedContact(runner, tenantId, 1, '2026-02-01T00:00:00Z', { job_title: 'Accountant', phone: '111', mobile: '111' });
    const c2 = await seedContact(runner, tenantId, 2, '2026-03-01T00:00:00Z', { job_title: 'Manager', phone: '555', mobile: '555' });

    const blank = await seedContact(runner, tenantId, 4, '2026-01-15T00:00:00Z', { job_title: null, phone: null, mobile: null });

    const svc = new ContactsService(undefined as any, undefined as any, undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const rows = (sort: string) => svc.list({ page: 1, limit: 50, sort }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (sort: string) => svc.listIds({ sort }, opts).then((page) => page.ids);

    for (const field of ['job_title', 'phone', 'mobile']) {
      assert.deepEqual(await rows(`${field}:ASC`), [c1, c2, c3, blank], `the rows follow ${field} upwards`);
      assert.deepEqual(await rows(`${field}:DESC`), [c3, c2, c1, blank], `the rows follow ${field} downwards`);
      assert.deepEqual(await ids(`${field}:ASC`), [c1, c2, c3, blank], `the ids follow ${field} upwards`);
      assert.deepEqual(await ids(`${field}:DESC`), [c3, c2, c1, blank], `the ids follow ${field} downwards`);
    }
  });
}

void runSpecs('contacts-list-sort', [
  ['testSortByJobTitlePhoneMobile', testSortByJobTitlePhoneMobile],
]);

void dataSource;
