import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../application.entity';
import { ApplicationsListService } from '../services/applications-list.service';

// The supplier, business owners, IT owners and data residency columns of the Applications list take
// a set filter (the ticked values) and offer their values; the text filter of a saved view or of the
// assistant still reads as before. Data residency offers one value per country, and the blank for an
// application that names none.

type Ctx = { runner: QueryRunner; tenantId: string; list: ApplicationsListService; apps: Record<'alpha' | 'beta' | 'gamma', string> };

const opts = (ctx: Ctx) => ({ manager: ctx.runner.manager, tenantId: ctx.tenantId });

async function inTenant(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'app-set-columns');
    const list = new ApplicationsListService(runner.manager.getRepository(Application));
    const supplier = async (name: string) => (await runner.query(
      `INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2) RETURNING id::text AS id`, [tenantId, name],
    ))[0].id as string;
    const [role] = await runner.query(
      `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
       VALUES ($1, 'Set columns', 'Set columns', false, false, now(), now()) RETURNING id`,
      [tenantId],
    );
    const user = async (first: string, last: string) => (await runner.query(
      `INSERT INTO users (tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, null, $5, false, 'enabled', now(), now()) RETURNING id`,
      [tenantId, first, last, `${first.toLowerCase()}-${tenantId.slice(0, 8)}@example.com`, role.id],
    ))[0].id as string;
    const sage = await supplier('Sage');
    const cegid = await supplier('Cegid');
    const ana = await user('Ana', 'Martin');
    const ben = await user('Ben', 'Klein');
    let n = 0;
    const app = async (name: string, supplierId: string | null, owners: Array<[string, 'business' | 'it']>, countries: string[]) => {
      n += 1;
      const [row] = await runner.query(
        `INSERT INTO applications (tenant_id, name, sequential_id, supplier_id, lifecycle, status)
         VALUES ($1, $2, $3, $4, 'active', 'enabled') RETURNING id`,
        [tenantId, name, `APP-${n}`, supplierId],
      );
      for (const [userId, type] of owners) {
        await runner.query(
          `INSERT INTO application_owners (tenant_id, application_id, user_id, owner_type) VALUES ($1, $2, $3, $4)`,
          [tenantId, row.id, userId, type],
        );
      }
      for (const country of countries) {
        await runner.query(
          `INSERT INTO application_data_residency (tenant_id, application_id, country_iso) VALUES ($1, $2, $3)`,
          [tenantId, row.id, country],
        );
      }
      return row.id as string;
    };
    const apps = {
      alpha: await app('Alpha', sage, [[ana, 'business'], [ben, 'it']], ['FR', 'DE']),
      beta: await app('Beta', cegid, [[ben, 'business']], ['US']),
      gamma: await app('Gamma', null, [], []),
    };
    await fn({ runner, tenantId, list, apps });
  });
}

async function names(ctx: Ctx, filters: Record<string, unknown>): Promise<string[]> {
  const result = await ctx.list.list({ include_inactive: true, filters }, opts(ctx));
  return result.items.map((row: any) => row.name).sort();
}

const set = (...values: Array<string | null>) => ({ filterType: 'set', values });
const text = (filter: string) => ({ filterType: 'text', type: 'contains', filter });

async function testSupplier() {
  await inTenant(async (ctx) => {
    assert.deepEqual(await names(ctx, { supplier_name: set('Sage') }), ['Alpha'], 'one supplier');
    assert.deepEqual(await names(ctx, { supplier_name: set('Sage', 'Cegid') }), ['Alpha', 'Beta'], 'two suppliers');
    assert.deepEqual(await names(ctx, { supplier_name: set(null) }), ['Gamma'], 'no supplier');
    assert.deepEqual(await names(ctx, { supplier_name: set('Cegid', null) }), ['Beta', 'Gamma'], 'a supplier or none');
    assert.deepEqual(await names(ctx, { supplier_name: text('sag') }), ['Alpha'], 'the text filter of a saved view');
  });
}

async function testOwners() {
  await inTenant(async (ctx) => {
    assert.deepEqual(await names(ctx, { owners_business: set('Ana Martin') }), ['Alpha'], 'one business owner');
    assert.deepEqual(await names(ctx, { owners_business: set('Ana Martin', 'Ben Klein') }), ['Alpha', 'Beta'], 'two business owners');
    assert.deepEqual(await names(ctx, { owners_it: set('Ben Klein') }), ['Alpha'], 'an IT owner, whatever the business owners');
    assert.deepEqual(await names(ctx, { owners_business: text('klein') }), ['Beta'], 'the text filter of a saved view');
  });
}

async function testDataResidency() {
  await inTenant(async (ctx) => {
    assert.deepEqual(await names(ctx, { data_residency: set('FR') }), ['Alpha'], 'one country');
    assert.deepEqual(await names(ctx, { data_residency: set('DE', 'US') }), ['Alpha', 'Beta'], 'two countries: either one');
    assert.deepEqual(await names(ctx, { data_residency: set(null) }), ['Gamma'], 'no country named');
    assert.deepEqual(await names(ctx, { data_residency: set('US', null) }), ['Beta', 'Gamma'], 'a country or none');
    assert.deepEqual(await names(ctx, { data_residency: set() }), [], 'nothing ticked');
    assert.deepEqual(await names(ctx, { data_residency: text('US') }), ['Beta'], 'the text filter of a saved view');
    await assert.rejects(
      () => names(ctx, { data_residency: { filterType: 'set', mode: 'exclude', values: ['FR'] } }),
      (error: any) => error.getStatus?.() === 400,
      'an exclude model is refused, as on the other computed columns',
    );
  });
}

async function testValues() {
  await inTenant(async (ctx) => {
    const values = await ctx.list.listFilterValues(
      { include_inactive: true, fields: 'supplier_name,owners_business,owners_it,data_residency' },
      opts(ctx),
    );
    assert.deepEqual(values.supplier_name, ['Cegid', 'Sage', null]);
    assert.deepEqual(values.owners_business, ['Ana Martin', 'Ben Klein']);
    assert.deepEqual(values.owners_it, ['Ben Klein']);
    assert.deepEqual(values.data_residency, ['DE', 'FR', 'US', null], 'one value per country, then the blank');

    // The values of a column follow the other filters.
    const narrowed = await ctx.list.listFilterValues(
      { include_inactive: true, fields: 'data_residency', filters: JSON.stringify({ supplier_name: set('Sage') }) },
      opts(ctx),
    );
    assert.deepEqual(narrowed.data_residency, ['DE', 'FR']);

    // And the other way: the countries ticked narrow the suppliers and owners offered.
    const byCountry = await ctx.list.listFilterValues(
      { include_inactive: true, fields: 'supplier_name,owners_business,owners_it', filters: JSON.stringify({ data_residency: set('US') }) },
      opts(ctx),
    );
    assert.deepEqual(byCountry.supplier_name, ['Cegid'], 'the supplier of the application in the US only');
    assert.deepEqual(byCountry.owners_business, ['Ben Klein']);
    assert.deepEqual(byCountry.owners_it, []);
    const noCountry = await ctx.list.listFilterValues(
      { include_inactive: true, fields: 'supplier_name', filters: JSON.stringify({ data_residency: set(null) }) },
      opts(ctx),
    );
    assert.deepEqual(noCountry.supplier_name, [null], 'the blank: the applications without a country');
  });
}

runSpecs('application-list-set-columns.integration.spec', [
  ['supplier', testSupplier],
  ['owners', testOwners],
  ['data residency', testDataResidency],
  ['values', testValues],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
