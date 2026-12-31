// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { LocationsService } from '../locations.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The Sites list filters on the values its screen shows: the country by its code
 * (labelled in the person's language), and the provider by what the column displays:
 * the catalog code for a hosted site, the operating company for an internal one.
 * `filter-values` offers those displayed values, and the list and its ids follow
 * the same set filters, including the blank value. The values offered for a column are those
 * of the sites the other filters and the search leave.
 */

async function seedCompany(runner: QueryRunner, tenantId: string, name: string): Promise<string> {
  const [row] = await runner.query(
    `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`,
    [tenantId, name],
  );
  return row.id as string;
}

async function seedLocation(runner: QueryRunner, tenantId: string, values: Record<string, unknown>): Promise<string> {
  const [row] = await runner.query(
    `INSERT INTO locations (tenant_id, name, hosting_type, provider, operating_company_id, country_iso, city)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [tenantId, values.name, values.hosting_type, values.provider ?? null, values.operating_company_id ?? null, values.country_iso ?? null, values.city ?? null],
  );
  return row.id as string;
}

async function testFilterValuesAndSetFilters() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'loc-filter-values');
    const company = await seedCompany(runner, tenantId, 'Acme');
    const cloud = await seedLocation(runner, tenantId, { name: 'Cloud site', hosting_type: 'public_cloud', provider: 'aws', country_iso: 'FR', city: 'Paris' });
    const internal = await seedLocation(runner, tenantId, { name: 'Internal site', hosting_type: 'on_prem', operating_company_id: company, country_iso: 'DE', city: 'Berlin' });
    const blank = await seedLocation(runner, tenantId, { name: 'Blank site', hosting_type: 'public_cloud', provider: null, country_iso: null, city: null });

    const svc = new LocationsService(undefined as any, undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager, tenantId };

    const values = await svc.listFilterValues({ fields: 'country_iso,provider,hosting_type' }, opts);
    assert.deepEqual(values.country_iso, ['DE', 'FR', null], 'the countries in use, with the blank value');
    assert.deepEqual(values.provider, ['Acme', 'aws', null], 'the provider displays: catalog codes and the operating company, with the blank value');
    assert.deepEqual(values.hosting_type, ['on_prem', 'public_cloud'], 'the hosting types in use');

    const setFilter = (field: string, setValues: Array<string | null>) => ({ [field]: { filterType: 'set', values: setValues } });
    const rows = (filters: unknown) => svc.list({ page: 1, limit: 50, filters }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (filters: unknown) => svc.listIds({ filters }, opts).then((page) => page.ids);

    assert.deepEqual(await rows(setFilter('country_iso', ['FR'])), [cloud], 'a set filter on the country keeps the sites of that country');
    assert.deepEqual(await rows(setFilter('provider', ['aws'])), [cloud], 'a set filter on the provider keeps the hosted site of that provider');
    assert.deepEqual(await rows(setFilter('provider', ['Acme'])), [internal], 'a set filter on the provider keeps the internal site of that operating company');
    assert.deepEqual(await rows(setFilter('provider', [null])), [blank], 'a set filter on the blank provider keeps the sites showing no provider');
    assert.deepEqual(await rows(setFilter('country_iso', [null])), [blank], 'a set filter on the blank country keeps the sites showing no country');
    assert.deepEqual(await ids(setFilter('provider', ['Acme'])), [internal], 'the ids follow the provider filter');
    assert.deepEqual(await ids(setFilter('country_iso', ['DE'])), [internal], 'the ids follow the country filter');
    const sorted = (sort: string) => svc.list({ page: 1, limit: 50, sort }, opts).then((page) => page.items.map((row: any) => row.id));
    assert.deepEqual(await sorted('provider:ASC'), [internal, cloud, blank], 'the provider sorts by what its column shows: Acme, aws, then the site without one');
    assert.deepEqual(await sorted('provider:DESC'), [cloud, internal, blank], 'and downwards');
    assert.deepEqual(await rows(setFilter('hosting_type', ['on_prem'])), [internal], 'a set filter on the hosting type keeps the internal sites');
  });
}

async function testFilterValuesFollowTheOtherFilters() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'loc-filter-others');
    const company = await seedCompany(runner, tenantId, 'Acme');
    await seedLocation(runner, tenantId, { name: 'Cloud site', hosting_type: 'public_cloud', provider: 'aws', country_iso: 'FR', city: 'Paris' });
    await seedLocation(runner, tenantId, { name: 'Internal site', hosting_type: 'on_prem', operating_company_id: company, country_iso: 'DE', city: 'Berlin' });
    await seedLocation(runner, tenantId, { name: 'Blank site', hosting_type: 'public_cloud', provider: null, country_iso: null, city: null });
    const svc = new LocationsService(undefined as any, undefined as any, undefined as any, undefined as any);
    const fields = 'country_iso,provider,hosting_type,city';
    const values = (query: Record<string, unknown>) => svc.listFilterValues({ fields, ...query }, { manager: runner.manager, tenantId });
    const set = (setValues: Array<string | null>) => ({ filterType: 'set', values: setValues });

    // The filters arrive as text, as the screen sends them.
    assert.deepEqual(await values({ filters: JSON.stringify({ country_iso: set(['FR']) }) }), {
      country_iso: ['DE', 'FR', null], provider: ['aws'], hosting_type: ['public_cloud'], city: ['Paris'],
    }, 'a country leaves the values of its sites in the other columns, and every country in its own');
    assert.deepEqual(await values({ filters: JSON.stringify({ provider: set(['Acme']) }) }), {
      country_iso: ['DE'], provider: ['Acme', 'aws', null], hosting_type: ['on_prem'], city: ['Berlin'],
    }, 'so does an operating company shown as the provider');
    assert.deepEqual(await values({ q: 'blank' }), {
      country_iso: [null], provider: [null], hosting_type: ['public_cloud'], city: [null],
    }, 'and the search');
  });
}

async function testLegacyTextFiltersOnProviderAndCountry() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'loc-filter-text');
    const company = await seedCompany(runner, tenantId, 'Acme');
    const cloud = await seedLocation(runner, tenantId, { name: 'Cloud site', hosting_type: 'public_cloud', provider: 'aws', country_iso: 'FR', city: 'Paris' });
    const internal = await seedLocation(runner, tenantId, { name: 'Internal site', hosting_type: 'on_prem', operating_company_id: company, country_iso: 'DE', city: 'Berlin' });

    const svc = new LocationsService(undefined as any, undefined as any, undefined as any, undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const rows = (filters: unknown) => svc.list({ page: 1, limit: 50, filters }, opts).then((page) => page.items.map((row: any) => row.id));

    assert.deepEqual(await rows({ provider: { filterType: 'text', type: 'contains', filter: 'aw' } }), [cloud], 'an old text filter on the provider still finds the hosted site');
    assert.deepEqual(await rows({ provider: { filterType: 'text', type: 'contains', filter: 'cm' } }), [internal], 'a text filter on the provider finds the internal site by its operating company');
    assert.deepEqual(await rows({ country_iso: { filterType: 'text', type: 'contains', filter: 'fr' } }), [cloud], 'an old text filter on the country still finds the site by its code');
  });
}

void runSpecs('locations-list-filter-values', [
  ['testFilterValuesAndSetFilters', testFilterValuesAndSetFilters],
  ['testFilterValuesFollowTheOtherFilters', testFilterValuesFollowTheOtherFilters],
  ['testLegacyTextFiltersOnProviderAndCountry', testLegacyTextFiltersOnProviderAndCountry],
]);

void dataSource;
