// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { ApplicationsListService } from '../services/applications-list.service';
import { Application } from '../application.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The applications list and its ids sort on the same columns: the supplier name, the derived
 * user total and the suite count, in both directions, whatever the creation dates say. The
 * ids honour the count and supplier sorts without any `include`.
 */

async function seedApplication(runner: QueryRunner, tenantId: string, name: string, createdAt: string, extra: Record<string, unknown> = {}) {
  const cols = Object.keys(extra);
  const [row] = await runner.query(
    `INSERT INTO applications (tenant_id, name, created_at, updated_at${cols.length ? `, ${cols.join(', ')}` : ''})
     VALUES ($1, $2, $3::timestamptz, $3::timestamptz${cols.length ? `, ${cols.map((_, i) => `$${4 + i}`).join(', ')}` : ''}) RETURNING id`,
    [tenantId, name, createdAt, ...Object.values(extra)],
  );
  return row.id as string;
}

async function testSortBySupplierDerivedAndSuites() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'app-sort');
    const seedSupplier = async (name: string, itemNumber: number) => {
      const [row] = await runner.query(
        `INSERT INTO suppliers (tenant_id, name, item_number) VALUES ($1, $2, $3) RETURNING id`,
        [tenantId, name, itemNumber],
      );
      return row.id as string;
    };
    const zulu = await seedSupplier('Zulu', 1);
    const alpha = await seedSupplier('Alpha', 2);
    const mike = await seedSupplier('Mike', 3);

    // Creation runs against every sorted value: the first created holds the highest values.
    const a3 = await seedApplication(runner, tenantId, 'App 3', '2026-01-01T00:00:00Z', { supplier_id: zulu, users_mode: 'manual', users_override: 30 });
    const a1 = await seedApplication(runner, tenantId, 'App 1', '2026-02-01T00:00:00Z', { supplier_id: alpha, users_mode: 'manual', users_override: 10 });
    const a2 = await seedApplication(runner, tenantId, 'App 2', '2026-03-01T00:00:00Z', { supplier_id: mike, users_mode: 'manual', users_override: 20 });

    // Suite links: a1 in one suite, a2 in two, a3 in none. Disabled, so the suites stay out of
    // the list while their links still count.
    const suite1 = await seedApplication(runner, tenantId, 'Suite 1', '2026-01-01T00:00:00Z', { disabled_at: '2020-01-01T00:00:00Z' });
    const suite2 = await seedApplication(runner, tenantId, 'Suite 2', '2026-01-01T00:00:00Z', { disabled_at: '2020-01-01T00:00:00Z' });
    await runner.query(`INSERT INTO application_suites (tenant_id, application_id, suite_id) VALUES ($1, $2, $3)`, [tenantId, a1, suite1]);
    await runner.query(`INSERT INTO application_suites (tenant_id, application_id, suite_id) VALUES ($1, $2, $3)`, [tenantId, a2, suite1]);
    await runner.query(`INSERT INTO application_suites (tenant_id, application_id, suite_id) VALUES ($1, $2, $3)`, [tenantId, a2, suite2]);

    const svc = new ApplicationsListService(runner.manager.getRepository(Application));
    const opts = { manager: runner.manager, tenantId };
    const rows = (sort: string, include?: string) => svc.list({ page: 1, limit: 50, sort, ...(include ? { include } : {}) }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (sort: string) => svc.listIds({ sort }, opts).then((page) => page.ids);

    assert.deepEqual(await rows('supplier_name:ASC'), [a1, a2, a3], 'the rows follow the supplier name upwards');
    assert.deepEqual(await rows('supplier_name:DESC'), [a3, a2, a1], 'the rows follow the supplier name downwards');
    assert.deepEqual(await ids('supplier_name:ASC'), [a1, a2, a3], 'the ids follow the supplier name upwards');
    assert.deepEqual(await ids('supplier_name:DESC'), [a3, a2, a1], 'the ids follow the supplier name downwards');

    assert.deepEqual(await rows('derived_total_users:ASC'), [a1, a2, a3], 'the rows follow the derived users upwards');
    assert.deepEqual(await rows('derived_total_users:DESC'), [a3, a2, a1], 'the rows follow the derived users downwards');
    assert.deepEqual(await ids('derived_total_users:ASC'), [a1, a2, a3], 'the ids follow the derived users upwards');
    assert.deepEqual(await ids('derived_total_users:DESC'), [a3, a2, a1], 'the ids follow the derived users downwards');

    // The suite count sorts without `include` too, on both sides.
    assert.deepEqual(await rows('suites_count:ASC'), [a3, a1, a2], 'the rows follow the suite count upwards');
    assert.deepEqual(await rows('suites_count:DESC'), [a2, a1, a3], 'the rows follow the suite count downwards');
    assert.deepEqual(await ids('suites_count:ASC'), [a3, a1, a2], 'the ids follow the suite count upwards');
    assert.deepEqual(await ids('suites_count:DESC'), [a2, a1, a3], 'the ids follow the suite count downwards');
  });
}

void runSpecs('applications-list-sort', [
  ['testSortBySupplierDerivedAndSuites', testSortBySupplierDerivedAndSuites],
]);

void dataSource;
