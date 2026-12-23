import 'dotenv/config';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { Application } from '../application.entity';
import { ApplicationsListService } from '../services/applications-list.service';

// The Companies column of the Applications list: the names of an application's companies, sorted,
// with the whole group read from `all_companies`; its set filter takes one company or several, and
// the blank value (the whole group). An application of the whole group holds every company, so any company
// finds it. The derived users stay a column.

type Ctx = { runner: QueryRunner; tenantId: string; list: ApplicationsListService };

const opts = (ctx: Ctx) => ({ manager: ctx.runner.manager, tenantId: ctx.tenantId });
const set = (...values: Array<string | null>) => ({ filterType: 'set', values });

async function inTenant(fn: (ctx: Ctx) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'app-companies');
    const list = new ApplicationsListService(runner.manager.getRepository(Application));
    const company = async (name: string) => (await runner.query(
      `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id::text AS id`, [tenantId, name],
    ))[0].id as string;
    const north = await company('North');
    const ouest = await company('ouest');
    const south = await company('South');
    let n = 0;
    const app = async (name: string, companyIds: string[], allCompanies = false) => {
      n += 1;
      const [row] = await runner.query(
        `INSERT INTO applications (tenant_id, name, sequential_id, lifecycle, status, all_companies)
         VALUES ($1, $2, $3, 'active', 'enabled', $4) RETURNING id`,
        [tenantId, name, `APP-${n}`, allCompanies],
      );
      for (const companyId of companyIds) {
        await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, row.id, companyId]);
      }
    };
    await app('Alpha', [south, north]);
    await app('Beta', [ouest]);
    // The whole group: one row per company of the tenant, given by the trigger on `applications`.
    await app('Group', [], true);
    await fn({ runner, tenantId, list });
  });
}

async function names(ctx: Ctx, filters: Record<string, unknown>): Promise<string[]> {
  const result = await ctx.list.list({ include_inactive: true, filters }, opts(ctx));
  return result.items.map((row: any) => row.name).sort();
}

async function testColumn() {
  await inTenant(async (ctx) => {
    const result = await ctx.list.list({ include_inactive: true, include: 'companies', sort: 'name:ASC' }, opts(ctx));
    const rows = new Map(result.items.map((row: any) => [row.name, row]));
    assert.deepEqual(rows.get('Alpha').companies, ['North', 'South'], 'the names, sorted');
    assert.deepEqual(rows.get('Beta').companies, ['ouest'], 'one company');
    assert.equal(rows.get('Group').all_companies, true, 'the whole group, read apart');
    assert.equal(rows.get('Alpha').all_companies, false);
    assert.deepEqual(rows.get('Group').companies, ['North', 'ouest', 'South'], 'sorted without case');
    for (const row of result.items) assert.equal(typeof (row as any).derived_total_users, 'number', 'the derived users stay a column');
    const without = await ctx.list.list({ include_inactive: true }, opts(ctx));
    assert.equal((without.items[0] as any).companies, undefined, 'only when the list asks for them');
  });
}

async function testFilter() {
  await inTenant(async (ctx) => {
    assert.deepEqual(await names(ctx, { companies: set('North') }), ['Alpha', 'Group'], 'one company, the whole group included');
    assert.deepEqual(await names(ctx, { companies: set('North', 'ouest') }), ['Alpha', 'Beta', 'Group'], 'several: any of them');
    assert.deepEqual(await names(ctx, { companies: set(null) }), ['Group'], 'the whole group');
    assert.deepEqual(await names(ctx, { companies: set('ouest', null) }), ['Beta', 'Group'], 'a company or the whole group');
    assert.deepEqual(await names(ctx, { companies: set() }), [], 'nothing ticked');
    assert.deepEqual(await names(ctx, { all_companies: { filterType: 'set', values: [true] } }), ['Group'], 'the whole group alone');
    assert.deepEqual(await names(ctx, { companies: { filterType: 'text', type: 'contains', filter: 'sout' } }), ['Alpha', 'Group'], 'the text filter of a saved view');
    await assert.rejects(
      () => names(ctx, { companies: { filterType: 'set', mode: 'exclude', values: ['North'] } }),
      (error: any) => error.getStatus?.() === 400,
      'an exclude model is refused, as on the other computed columns',
    );
    // The record navigation and the export read the same filter.
    const ids = await ctx.list.listIds({ include_inactive: true, filters: JSON.stringify({ companies: set(null) }) }, opts(ctx));
    assert.equal(ids.total, 1);
  });
}

async function testValues() {
  await inTenant(async (ctx) => {
    const values = await ctx.list.listFilterValues({ include_inactive: true, fields: 'companies' }, opts(ctx));
    // The order of the names is the database's collation: compared as a set, the blank last.
    const sorted = (list: unknown[] | undefined) => [...(list ?? []).filter((v) => v !== null)].sort().concat((list ?? []).includes(null) ? [null] : []);
    assert.deepEqual(sorted(values.companies), ['North', 'South', 'ouest', null], 'one value per company, and the whole group');
    assert.equal(values.companies?.at(-1), null, 'the whole group last');
    const narrowed = await ctx.list.listFilterValues(
      { include_inactive: true, fields: 'companies', filters: JSON.stringify({ companies: set('ouest'), all_companies: { filterType: 'set', values: [false] } }) },
      opts(ctx),
    );
    assert.deepEqual(sorted(narrowed.companies), ['North', 'South', 'ouest'], 'a column\'s own filter leaves its values; no whole group left in the list, no such value');
    const byName = await ctx.list.listFilterValues(
      { include_inactive: true, fields: 'companies', filters: JSON.stringify({ name: { filterType: 'text', type: 'equals', filter: 'Beta' } }) },
      opts(ctx),
    );
    assert.deepEqual(byName.companies, ['ouest'], 'the values follow the other filters');
  });
}

runSpecs('application-list-companies.integration.spec', [
  ['column', testColumn],
  ['filter', testFilter],
  ['values', testValues],
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
