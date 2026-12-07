// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { CapexItemsService, SpendItemsService } from '../spend-items.service';
import { ItemNumberService } from '../../common/item-number.service';
import { CAPEX_NUMBER_OFFSET, inRolledBackTransaction, runSpecs, seedItem, seedTenant, underSavepoint } from './round-inputs.fixtures';

// The column filter on the number of the CAPEX list, read against a real database, in a
// transaction that is rolled back: the number the list shows is the line's CPX number
// (`legacy_number`), its own number when it has none. Every kind of filter reads that number the
// way the grid reads it: the text kinds compare its text, the set compares its values. No kind
// fails in the database and no kind answers every line.
// The same filter on the OPEX list, whose number is the column the database holds, is unchanged.

const CPX_NUMBERS = [5, 12, 120, 312];
/** The line seeded as `OWN_NUMBER_SEED` with its `legacy_number` emptied: the list shows its own number. */
const OWN_NUMBER_SEED = 7;
const OWN_NUMBER = OWN_NUMBER_SEED + CAPEX_NUMBER_OFFSET;

const noAudit = { log: async () => undefined };
const noFreeze = { assertNotFrozen: async () => undefined };
const identityFx = {
  resolveRates: async () => ({ map: new Map(), settings: { reportingCurrency: 'EUR' } }),
  convertValue: (value: number) => value,
};
const noAllocations = { computeForVersions: async () => new Map() };

function itemService(kind: 'opex' | 'capex'): any {
  // Since lot Z1 the CAPEX service is the OPEX one with its nature: the same constructor.
  const args: any[] = Array.from({ length: 11 }, () => undefined);
  args[3] = noAudit;
  args[4] = noAllocations;
  args[5] = noFreeze;
  args[6] = identityFx;
  args[8] = { syncFromSupplier: async () => undefined };
  args[9] = { notifyStatusChange: () => undefined };
  args[10] = new ItemNumberService();
  return kind === 'opex' ? new (SpendItemsService as any)(...args) : new (CapexItemsService as any)(...args);
}

async function testEveryKindOnTheCpxNumber() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'cpx-number-filter');
    for (const cpx of CPX_NUMBERS) await seedItem(runner, 'capex', tenantId, cpx, `CAPEX ${cpx}`);
    const ownNumberId = await seedItem(runner, 'capex', tenantId, OWN_NUMBER_SEED, 'CAPEX sans numéro');
    await runner.query(`UPDATE spend_items SET legacy_number = NULL WHERE id = $1`, [ownNumberId]);

    const numbersOf = async (model: unknown) => {
      const answer = await itemService('capex').list(
        { filters: JSON.stringify({ item_number: model }), limit: '100' },
        { manager: runner.manager },
      );
      assert.equal(answer.total, answer.items.length, `one page holds the whole list (${JSON.stringify(model)})`);
      return answer.items.map((item: any) => item.item_number).sort((a: number, b: number) => a - b);
    };
    const cases: Array<[kind: string, model: unknown, expected: number[]]> = [
      ['contains', { filterType: 'text', type: 'contains', filter: '12' }, [12, 120, 312]],
      ['notContains', { filterType: 'text', type: 'notContains', filter: '12' }, [5, OWN_NUMBER]],
      ['equals', { filterType: 'text', type: 'equals', filter: '12' }, [12]],
      ['notEqual', { filterType: 'text', type: 'notEqual', filter: '12' }, [5, 120, 312, OWN_NUMBER]],
      ['startsWith', { filterType: 'text', type: 'startsWith', filter: '12' }, [12, 120]],
      ['endsWith', { filterType: 'text', type: 'endsWith', filter: '12' }, [12, 312]],
      ['blank', { filterType: 'text', type: 'blank' }, []],
      ['notBlank', { filterType: 'text', type: 'notBlank' }, [5, 12, 120, 312, OWN_NUMBER]],
      ['set', { filterType: 'set', values: ['12', '312'] }, [12, 312]],
    ];
    // Every kind runs in its own savepoint, so one failing kind does not hide the others.
    const failures: string[] = [];
    for (const [kind, model, expected] of cases) {
      try {
        const got = await underSavepoint(runner, () => numbersOf(model));
        assert.deepEqual(got, expected, `${kind} 12`);
      } catch (err) {
        failures.push(`${kind}: ${(err as Error).message.split('\n').slice(0, 2).join(' ')}`);
      }
    }
    assert.deepEqual(failures, [], 'every kind of the number column of the CAPEX list filters as it says');
  });
}

async function testOpexListIsUnchanged() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'opex-number-filter');
    await seedItem(runner, 'opex', tenantId, 12, 'Licences');
    // The OPEX number is the column the database holds as an integer: a text pattern never reaches
    // a comparison it can run, whatever the kind. Its answer is the database's, and the CAPEX
    // list's contract does not change it (the gap is written in the handover, out of this lot).
    const model = { filterType: 'text', type: 'notContains', filter: '12' };
    await assert.rejects(
      () => underSavepoint(runner, () => itemService('opex').list(
        { filters: JSON.stringify({ item_number: model }), limit: '100' },
        { manager: runner.manager },
      )),
      /operator does not exist: integer/,
      'the OPEX list answers as before',
    );
  });
}

void runSpecs('capex-number-column-filter.integration.spec', [
  ['every kind of filter reads the CPX number the CAPEX list shows', testEveryKindOnTheCpxNumber],
  ['the OPEX list is unchanged', testOpexListIsUnchanged],
]);