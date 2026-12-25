// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { LocationsService } from '../locations.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The locations list sorts on the columns its screen shows: the reference by its number
 * (LOC-1 before LOC-10 before LOC-2) and the asset count. The rows and the ids the
 * navigation reads follow the same order, in both directions, whatever the creation dates say.
 */

async function seedLocation(runner: QueryRunner, tenantId: string, reference: string, createdAt: string) {
  const [row] = await runner.query(
    `INSERT INTO locations (tenant_id, name, hosting_type, location_reference, created_at, updated_at)
     VALUES ($1, $2, 'on_prem', $3, $4::timestamptz, $4::timestamptz) RETURNING id`,
    [tenantId, `Site ${reference}`, reference, createdAt],
  );
  return row.id as string;
}

async function seedAsset(runner: QueryRunner, tenantId: string, locationId: string, name: string) {
  await runner.query(
    `INSERT INTO assets (tenant_id, name, kind, environment, location_id) VALUES ($1, $2, 'server', 'prod', $3)`,
    [tenantId, name, locationId],
  );
}

async function testSortByReferenceAndServersCount() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'loc-sort');
    // Creation runs against the reference number and the asset count.
    const loc10 = await seedLocation(runner, tenantId, 'LOC-10', '2026-01-01T00:00:00Z');
    const loc1 = await seedLocation(runner, tenantId, 'LOC-1', '2026-02-01T00:00:00Z');
    const loc2 = await seedLocation(runner, tenantId, 'LOC-2', '2026-03-01T00:00:00Z');
    await seedAsset(runner, tenantId, loc1, 'srv-a');
    await seedAsset(runner, tenantId, loc1, 'srv-b');
    await seedAsset(runner, tenantId, loc2, 'srv-c');
    await seedAsset(runner, tenantId, loc10, 'srv-d');
    await seedAsset(runner, tenantId, loc10, 'srv-e');
    await seedAsset(runner, tenantId, loc10, 'srv-f');

    const svc = new LocationsService(undefined as any, undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const rows = (sort: string) => svc.list({ page: 1, limit: 50, sort }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (sort: string) => svc.listIds({ sort }, opts).then((page) => page.ids);

    assert.deepEqual(await rows('location_reference:ASC'), [loc1, loc2, loc10], 'the rows follow the reference number upwards');
    assert.deepEqual(await rows('location_reference:DESC'), [loc10, loc2, loc1], 'the rows follow the reference number downwards');
    assert.deepEqual(await ids('location_reference:ASC'), [loc1, loc2, loc10], 'the ids follow the reference number upwards');
    assert.deepEqual(await ids('location_reference:DESC'), [loc10, loc2, loc1], 'the ids follow the reference number downwards');

    assert.deepEqual(await rows('servers_count:ASC'), [loc2, loc1, loc10], 'the rows follow the asset count upwards');
    assert.deepEqual(await rows('servers_count:DESC'), [loc10, loc1, loc2], 'the rows follow the asset count downwards');
    assert.deepEqual(await ids('servers_count:ASC'), [loc2, loc1, loc10], 'the ids follow the asset count upwards');
    assert.deepEqual(await ids('servers_count:DESC'), [loc10, loc1, loc2], 'the ids follow the asset count downwards');
  });
}

void runSpecs('locations-list-sort', [
  ['testSortByReferenceAndServersCount', testSortByReferenceAndServersCount],
]);

void dataSource;
