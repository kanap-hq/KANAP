// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { LocationsService } from '../locations.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The locations list sorts on the columns its screen shows: the reference by its number
 * (LOC-2 before LOC-10), the asset count, the country by its name and the hosting type and provider
 * by their label, in the language of the screen. The rows and the ids the navigation reads follow the same order, in both directions, whatever the creation dates say.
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

async function testSortByCountryName() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'loc-sort-country');
    const site = async (country: string | null) => {
      const [row] = await runner.query(
        `INSERT INTO locations (tenant_id, name, hosting_type, country_iso) VALUES ($1, $2, 'on_prem', $3) RETURNING id`,
        [tenantId, `Site ${country}`, country],
      );
      return [row.id as string, country ?? ''] as const;
    };
    const codes = new Map([await site('AT'), await site('DE'), await site('ES'), await site('US'), await site(null)]);
    const svc = new LocationsService(undefined as any, undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const rows = async (sort: string, lang?: string) => (await svc.list({ page: 1, limit: 50, sort, lang }, opts)).items.map((row: any) => codes.get(row.id));
    const ids = async (sort: string, lang?: string) => (await svc.listIds({ sort, lang }, opts)).ids.map((id) => codes.get(id));

    // Cambodge has no public holidays in the calendar package: it is named all the same.
    const kh = await site('KH');
    codes.set(...kh);
    // Allemagne, Autriche, Cambodge, Espagne, États-Unis.
    assert.deepEqual(await rows('country_iso:ASC', 'fr'), ['DE', 'AT', 'KH', 'ES', 'US', ''], 'the rows follow the French names, the blank last');
    assert.deepEqual(await ids('country_iso:ASC', 'fr'), ['DE', 'AT', 'KH', 'ES', 'US', ''], 'the ids follow the French names');
    assert.deepEqual(await rows('country_iso:DESC', 'fr'), ['US', 'ES', 'KH', 'AT', 'DE', ''], 'and downwards');
    // Deutschland, Kambodscha, Österreich, Spanien, Vereinigte Staaten.
    assert.deepEqual(await rows('country_iso:ASC', 'de'), ['DE', 'KH', 'AT', 'ES', 'US', ''], 'the German names, Österreich among the Os');
    // Austria, Cambodia, Germany, Spain, United States.
    assert.deepEqual(await rows('country_iso:ASC'), ['AT', 'KH', 'DE', 'ES', 'US', ''], 'the English names without a language');
  });
}

async function testSortByCatalogLabels() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'loc-sort-label');
    const settings = {
      hostingTypes: [{ code: 'on_prem', label: 'On-prem' }, { code: 'public_cloud', label: 'Public Cloud' }, { code: 'colocation', label: 'Colocation' }, { code: 'x9', label: 'Bunker' }],
      serverProviders: [{ code: 'aws', label: 'AWS' }, { code: 'other', label: 'Other' }, { code: 'z1', label: 'Azur maison' }],
    };
    const [company] = await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Bacon', 'FR', 'Paris') RETURNING id`, [tenantId],
    );
    const names = new Map<string, string>();
    const site = async (hosting: string, provider: string | null, operator: string | null = null) => {
      const [row] = await runner.query(
        `INSERT INTO locations (tenant_id, name, hosting_type, provider, operating_company_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, `${hosting} ${provider}`, hosting, provider, operator],
      );
      names.set(row.id, `${hosting}/${provider ?? 'Bacon'}`);
    };
    await site('on_prem', null, company.id);
    await site('public_cloud', 'aws');
    await site('colocation', 'other');
    await site('x9', 'z1');
    const svc = new LocationsService(undefined as any, undefined as any, { getSettings: async () => settings } as any, undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const order = async (sort: string, part: 0 | 1, lang?: string) => {
      const rows = (await svc.list({ page: 1, limit: 50, sort, lang }, opts)).items.map((row: any) => names.get(row.id)!.split('/')[part]);
      const ids = (await svc.listIds({ sort, lang }, opts)).ids.map((id) => names.get(id)!.split('/')[part]);
      assert.deepEqual(ids, rows, `${sort} ${lang}: the ids follow the rows`);
      return rows;
    };
    // Bunker (the tenant's own label), Cloud public, Colocation, Sur site.
    assert.deepEqual(await order('hosting_type:ASC', 0, 'fr'), ['x9', 'public_cloud', 'colocation', 'on_prem']);
    // Bunker, Colocation, On-prem, Public Cloud.
    assert.deepEqual(await order('hosting_type:ASC', 0), ['x9', 'colocation', 'on_prem', 'public_cloud']);
    // Autre, AWS, Azur maison, Bacon (the operating company of an internal site).
    assert.deepEqual(await order('provider:ASC', 1, 'fr'), ['other', 'aws', 'z1', 'Bacon']);
    assert.deepEqual(await order('provider:DESC', 1, 'fr'), ['Bacon', 'z1', 'aws', 'other']);
  });
}

void runSpecs('locations-list-sort', [
  ['testSortByReferenceAndServersCount', testSortByReferenceAndServersCount],
  ['testSortByCountryName', testSortByCountryName],
  ['testSortByCatalogLabels', testSortByCatalogLabels],
]);

void dataSource;
