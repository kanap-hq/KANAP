import 'dotenv/config';
// @database-spec: opens the data-source through runSpecs, so it runs on a database lane.
import { BadRequestException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { CompaniesService } from '../companies.service';
import { Company } from '../company.entity';
import { AiEntityService } from '../../ai/ai-entity.service';
import {
  assert,
  captureAudit,
  inRolledBackTransaction,
  runSpecs,
  seedTenant,
  underSavepoint,
} from '../../spend/__tests__/round-inputs.fixtures';

// Name, country and city are NOT NULL columns: create without one of them, or update with one of
// them null or empty, is refused with a 400 naming the field (`code`: `name_required` or `required`) before the
// database, instead of the 500 a NOT NULL violation used to give.

function service(runner: QueryRunner) {
  return new CompaniesService(runner.manager.getRepository(Company), captureAudit() as any, undefined as any);
}

const base = { name: 'Acme', country_iso: 'FR', city: 'Lyon', base_currency: 'EUR' };
const FIELDS = ['name', 'country_iso', 'city'] as const;

async function expectRequired(field: string, fn: () => Promise<unknown>) {
  let caught: unknown = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof BadRequestException, `${field}: expected a 400, got ${String(caught)}`);
  const body = (caught as BadRequestException).getResponse() as { code?: string; field?: string; statusCode?: number };
  assert.strictEqual(body.statusCode, 400);
  assert.strictEqual(body.code, field === 'name' ? 'name_required' : 'required');
  assert.strictEqual(body.field, field);
}

void runSpecs('companies required fields', [
  ['create refuses a missing, null or blank name, country or city', async () => {
    await inRolledBackTransaction(async (runner) => {
      const svc = service(runner);
      await seedTenant(runner, 'company-required-create');
      const opts = { manager: runner.manager };
      for (const field of FIELDS) {
        const { [field]: _omitted, ...without } = base;
        await underSavepoint(runner, () => expectRequired(field, () => svc.create(without, undefined, opts)));
        for (const empty of [null, '', '  ']) {
          await underSavepoint(runner, () => expectRequired(field, () => svc.create({ ...base, [field]: empty }, undefined, opts)));
        }
      }
      const rows: unknown[] = await runner.query(`SELECT id FROM companies`);
      assert.strictEqual(rows.length, 0, 'no company created');
      // A complete body is still created.
      const created = await svc.create(base, undefined, opts);
      assert.strictEqual(created.city, 'Lyon');
    });
  }],
  ['the starting company of a workspace keeps an empty city, and still needs a name and a country', async () => {
    await inRolledBackTransaction(async (runner) => {
      const svc = service(runner);
      const tenantId = await seedTenant(runner, 'company-required-starting');
      const opts = { manager: runner.manager, startingCompany: true };
      const { city: _none, ...without } = base;
      await underSavepoint(runner, () => expectRequired('name', () => svc.create({ ...without, name: '' }, undefined, opts)));
      const created = await svc.create(without, undefined, opts);
      const rows: Array<{ city: string }> = await runner.query(`SELECT city FROM companies WHERE id = $1`, [created.id]);
      assert.deepStrictEqual(rows, [{ city: '' }]);
      // Without a city it reads as no value: in the list's filter, its boxes and its order, and in Kad's search.
      const paris = await svc.create({ ...base, name: 'Zed', city: 'Paris' }, undefined, { manager: runner.manager });
      const list = { manager: runner.manager };
      assert.deepStrictEqual(await svc.listFilterValues({ fields: 'city' }, list), { city: ['Paris', null] });
      const filters = JSON.stringify({ city: { filterType: 'set', values: [null] } });
      assert.deepStrictEqual((await svc.list({ filters }, list)).items.map((item: { id: string }) => item.id), [created.id]);
      assert.deepStrictEqual((await svc.listIds({ filters }, list)).ids, [created.id]);
      assert.deepStrictEqual((await svc.listIds({ sort: 'city:ASC' }, list)).ids, [paris.id, created.id], 'the blank last');
      const search = new AiEntityService({} as any, { listReadableEntityTypes: async (_context: unknown, types: string[]) => types } as any);
      const summaries = async (query: string) => (await search.searchByEntityTypes(
        { manager: runner.manager, tenantId } as any, { query, entity_types: ['companies'], limitPerType: 5 },
      )).groups.flatMap((group) => group.items.map((item) => [item.summary, item.match_context]));
      assert.deepStrictEqual(await summaries('Acme'), [['FR', 'FR']]);
      assert.deepStrictEqual(await summaries('Zed'), [['Paris, FR', 'Paris, FR']]);
      // An update that sends the empty city back leaves it so, and writes the rest.
      const update = (body: Record<string, unknown>) => svc.update(created.id, body, undefined, { manager: runner.manager });
      for (const city of [null, '', ' ']) await update({ city, notes: `Sent ${JSON.stringify(city)}` });
      assert.deepStrictEqual(await runner.query(`SELECT city, notes FROM companies WHERE id = $1`, [created.id]), [{ city: '', notes: 'Sent " "' }]);
      await update({ city: 'Lyon' });
      await underSavepoint(runner, () => expectRequired('city', () => update({ city: '' })));
    });
  }],
  ['update refuses a null or blank name, country or city, and leaves out the fields it does not send', async () => {
    await inRolledBackTransaction(async (runner) => {
      const svc = service(runner);
      await seedTenant(runner, 'company-required-update');
      const opts = { manager: runner.manager };
      const acme = await svc.create(base, undefined, opts);
      for (const field of FIELDS) {
        for (const empty of [null, '', '  ']) {
          await underSavepoint(runner, () => expectRequired(field, () => svc.update(acme.id, { [field]: empty }, undefined, opts)));
        }
      }
      // A body without the three fields is not refused, and valid values are saved.
      await svc.update(acme.id, { notes: 'Holding' }, undefined, opts);
      await svc.update(acme.id, { city: 'Paris', name: 'Acme SA' }, undefined, opts);
      const rows: Array<{ name: string; country_iso: string; city: string; notes: string }> = await runner.query(
        `SELECT name, country_iso, city, notes FROM companies`,
      );
      assert.deepStrictEqual(rows, [{ name: 'Acme SA', country_iso: 'FR', city: 'Paris', notes: 'Holding' }]);
    });
  }],
]);
