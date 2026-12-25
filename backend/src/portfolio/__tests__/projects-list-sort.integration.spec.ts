// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { PortfolioProjectsListService } from '../services/portfolio-projects-list.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The projects list sorts on the columns its screen shows: the number, and the names of the
 * linked source, category, stream and company, alphabetically. The rows and the ids the
 * navigation reads follow the same order, in both directions, whatever the creation dates say.
 */

async function seedProject(runner: QueryRunner, tenantId: string, itemNumber: number, createdAt: string) {
  const [row] = await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, created_at, updated_at)
     VALUES ($1, $2, $3, 'initiation', $4::timestamptz, $4::timestamptz) RETURNING id`,
    [tenantId, itemNumber, `Project ${itemNumber}`, createdAt],
  );
  return row.id as string;
}

async function seedNamed(runner: QueryRunner, table: string, tenantId: string, name: string): Promise<string> {
  const [row] = await runner.query(`INSERT INTO ${table} (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
  return row.id as string;
}

async function testSortByNumberAndLinkedNames() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'proj-sort');
    // Creation runs against the number: the first created holds the highest number.
    const p3 = await seedProject(runner, tenantId, 3, '2026-01-01T00:00:00Z');
    const p1 = await seedProject(runner, tenantId, 1, '2026-02-01T00:00:00Z');
    const p2 = await seedProject(runner, tenantId, 2, '2026-03-01T00:00:00Z');

    const svc = new PortfolioProjectsListService(undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const rows = (sort: string) => svc.list({ page: 1, limit: 50, sort, status: 'all' }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (sort: string) => svc.listIds({ sort, status: 'all' }, opts).then((page) => page.ids);

    assert.deepEqual(await rows('item_number:ASC'), [p1, p2, p3], 'the rows follow the number upwards');
    assert.deepEqual(await rows('item_number:DESC'), [p3, p2, p1], 'the rows follow the number downwards');
    assert.deepEqual(await ids('item_number:ASC'), [p1, p2, p3], 'the ids follow the number upwards');
    assert.deepEqual(await ids('item_number:DESC'), [p3, p2, p1], 'the ids follow the number downwards');

    // Linked names: the alphabet, not the creation order.
    const zulu = await seedNamed(runner, 'portfolio_sources', tenantId, 'Zulu');
    const alpha = await seedNamed(runner, 'portfolio_sources', tenantId, 'Alpha');
    const mike = await seedNamed(runner, 'portfolio_sources', tenantId, 'Mike');
    await runner.query(`UPDATE portfolio_projects SET source_id = $1 WHERE id = $2`, [zulu, p1]);
    await runner.query(`UPDATE portfolio_projects SET source_id = $1 WHERE id = $2`, [alpha, p2]);
    await runner.query(`UPDATE portfolio_projects SET source_id = $1 WHERE id = $2`, [mike, p3]);
    const p4 = await seedProject(runner, tenantId, 4, '2026-01-15T00:00:00Z');
    assert.deepEqual(await rows('source_name:ASC'), [p2, p3, p1, p4], 'the rows follow the source name');
    assert.deepEqual(await rows('source_name:DESC'), [p1, p3, p2, p4], 'the rows follow the source name downwards');
    assert.deepEqual(await ids('source_name:ASC'), [p2, p3, p1, p4], 'the ids follow the source name');
    assert.deepEqual(await ids('source_name:DESC'), [p1, p3, p2, p4], 'the ids follow the source name downwards');
  });
}

void runSpecs('projects-list-sort', [
  ['testSortByNumberAndLinkedNames', testSortByNumberAndLinkedNames],
]);

void dataSource;
