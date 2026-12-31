// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import type { QueryRunner } from 'typeorm';
import { BudgetLinesService } from '../budget-lines.service';
import { deps } from './budget-lines.fixtures';
import { itemService, refusal, seedCompany, seedUser } from './cost-center.fixtures';
import { inRolledBackTransaction, Kind, runSpecs, seedTenant } from './round-inputs.fixtures';

// A budget line has a title and a currency, whatever the door (#2387): the write gate
// (`resolveItemWrite`) refuses a create without one, and an update that empties one, 400 naming the
// field. A missing one used to reach PostgreSQL (NOT NULL columns) and answer 500, an empty title
// was stored. Doors: `BudgetLinesService` (the columns' names, both types) and the service of each
// type (the API's names: a CAPEX title is `description`). An update that omits them keeps them.

type Seed = { userId: string; companyId: string; accountId: string };
type Door = {
  label: string;
  /** The name of the title in the body of this door. */
  title: string;
  create: (body: Record<string, unknown>) => Promise<any>;
  update: (id: string, body: Record<string, unknown>) => Promise<any>;
};

const NATURES: Kind[] = ['opex', 'capex'];
const EMPTY: Array<[string, unknown]> = [['null', null], ['empty', ''], ['spaces', '   ']];

function doors(runner: QueryRunner, s: Seed, nature: Kind): Door[] {
  const opex = itemService('opex');
  const capex = itemService('capex');
  const lines = new BudgetLinesService(deps.allocationCalculator as any, deps.fxRates as any, undefined as any, undefined as any, opex, capex, undefined as any);
  const items = nature === 'opex' ? opex : capex;
  const opts = { manager: runner.manager };
  return [
    {
      label: `BudgetLinesService ${nature}`,
      title: 'product_name',
      create: (body) => lines.create({ nature, ...body }, s.userId, opts),
      update: (id, body) => lines.update(id, body, s.userId, opts),
    },
    {
      label: `${nature} service`,
      title: nature === 'opex' ? 'product_name' : 'description',
      create: (body) => items.create(body, s.userId, opts),
      update: (id, body) => items.update(id, body, s.userId, opts),
    },
  ];
}

async function eachDoor(run: (runner: QueryRunner, door: Door, body: Record<string, unknown>, tenantId: string) => Promise<void>) {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'title-required');
    const { companyId, accountId } = await seedCompany(runner, tenantId, `${tenantId.slice(0, 8)} company`);
    const userId = await seedUser(runner, tenantId, `title-${tenantId.slice(0, 8)}@example.com`);
    for (const nature of NATURES) {
      for (const door of doors(runner, { userId, companyId, accountId }, nature)) {
        await run(runner, door, {
          [door.title]: `Line of ${door.label}`, currency: 'EUR', effective_start: '2026-01-01', paying_company_id: companyId, account_id: accountId,
        }, tenantId);
      }
    }
  });
}

async function assertRefused(runner: QueryRunner, label: string, expected: { message: string; field: string }, fn: () => Promise<unknown>) {
  const error: any = await refusal(runner, fn);
  assert.equal(error?.getStatus?.(), 400, `${label}: 400 expected, got ${error?.message}`);
  assert.deepEqual(error.getResponse(), expected, label);
}

const countLines = async (runner: QueryRunner, tenantId: string): Promise<number> => {
  const [row] = await runner.query(`SELECT count(*)::int AS n FROM spend_items WHERE tenant_id = $1`, [tenantId]);
  return row.n;
};

const stored = async (runner: QueryRunner, tenantId: string, id: string) => {
  const [row] = await runner.query(`SELECT product_name, currency, notes FROM spend_items WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
  return row as { product_name: string; currency: string; notes: string | null };
};

/** The refusals of one required field, on a create then on an update, by every door. */
async function testRequired(fieldOf: (door: Door) => string, expected: { message: string; field: string }) {
  await eachDoor(async (runner, door, body, tenantId) => {
    const field = fieldOf(door);
    const before = await countLines(runner, tenantId);
    const { [field]: _omitted, ...without } = body;
    await assertRefused(runner, `${door.label}: create, ${field} missing`, expected, () => door.create(without));
    for (const [label, value] of EMPTY) {
      await assertRefused(runner, `${door.label}: create, ${field} ${label}`, expected, () => door.create({ ...body, [field]: value }));
    }
    assert.equal(await countLines(runner, tenantId), before, `${door.label}: nothing written`);

    const { id } = await door.create(body);
    const line = await stored(runner, tenantId, id);
    for (const [label, value] of EMPTY) {
      await assertRefused(runner, `${door.label}: update, ${field} ${label}`, expected, () => door.update(id, { [field]: value }));
      assert.deepEqual(await stored(runner, tenantId, id), line, `${door.label}: update, ${field} ${label}: the line does not change`);
    }
  });
}

const testTitle = () => testRequired((door) => door.title, { message: 'Title is required.', field: 'product_name' });
const testCurrency = () => testRequired(() => 'currency', { message: 'Currency is required.', field: 'currency' });

async function testUpdateWithoutThem() {
  await eachDoor(async (runner, door, body, tenantId) => {
    const { id } = await door.create(body);
    await door.update(id, { notes: 'Edited' });
    assert.deepEqual(
      await stored(runner, tenantId, id),
      { product_name: body[door.title], currency: 'EUR', notes: 'Edited' },
      `${door.label}: an update without the title keeps it`,
    );
    await door.update(id, { [door.title]: 'Renamed', currency: 'USD' });
    assert.deepEqual(
      await stored(runner, tenantId, id),
      { product_name: 'Renamed', currency: 'USD', notes: 'Edited' },
      `${door.label}: a title and a currency given are written`,
    );
  });
}

runSpecs('budget-line-title-required', [
  ['a line without a title is refused, on a create and on an update that empties it', testTitle],
  ['a line without a currency is refused the same way', testCurrency],
  ['an update that omits the title and the currency keeps them', testUpdateWithoutThem],
]);
