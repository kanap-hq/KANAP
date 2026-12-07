// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { CapexItemsService, SpendItemsService } from '../spend-items.service';
import { ItemNumberService } from '../../common/item-number.service';
import { CAPEX_NUMBER_OFFSET, inRolledBackTransaction, runSpecs, seedItem, seedTenant, underSavepoint } from './round-inputs.fixtures';

// The column filter on the number of a budget list, read against a real database, in a transaction
// that is rolled back: both natures read the number their list shows, a CAPEX line its CPX number
// (`legacy_number`), its own number when it has none, an OPEX line its own. Every kind reads that
// number the way the grid reads it: the text kinds compare its text, the exact kinds and the set
// compare its value. No kind fails in the database and no kind answers every line.

const NUMBERS = [5, 12, 120, 312];
/** The CAPEX line seeded as `OWN_NUMBER_SEED` with its `legacy_number` emptied: the list shows its own number. */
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

type Kind = [kind: string, model: unknown, expected: number[]];

/** Every kind through the list, each in its own savepoint, so one failing kind hides none of the others. */
async function checkKinds(runner: any, list: (model: unknown) => Promise<number[]>, label: string, cases: Kind[]) {
  const failures: string[] = [];
  for (const [kind, model, expected] of cases) {
    try {
      assert.deepEqual(await underSavepoint(runner, () => list(model)), expected, kind);
    } catch (err) {
      failures.push(`${label} ${kind}: ${(err as Error).message.split('\n').slice(0, 2).join(' ')}`);
    }
  }
  assert.deepEqual(failures, [], 'every kind of the number column filters as it says');
}

/** The numbers the list answers for a filter model, in one page. */
function listOf(runner: any, service: any) {
  return async (model: unknown) => {
    const answer = await service.list({ filters: JSON.stringify({ item_number: model }), limit: '100' }, { manager: runner.manager });
    assert.equal(answer.total, answer.items.length, `one page holds the whole list (${JSON.stringify(model)})`);
    return answer.items.map((item: any) => item.item_number).sort((a: number, b: number) => a - b);
  };
}

async function testCapexListReadsItsCpxNumber() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'line-number-capex');
    for (const number of NUMBERS) await seedItem(runner, 'capex', tenantId, number, `CAPEX ${number}`);
    const ownNumberId = await seedItem(runner, 'capex', tenantId, OWN_NUMBER_SEED, 'CAPEX sans numéro');
    await runner.query(`UPDATE spend_items SET legacy_number = NULL WHERE id = $1`, [ownNumberId]);
    await checkKinds(runner, listOf(runner, itemService('capex')), 'CAPEX', [
      ['contains', { filterType: 'text', type: 'contains', filter: '12' }, [12, 120, 312]],
      ['notContains', { filterType: 'text', type: 'notContains', filter: '12' }, [5, OWN_NUMBER]],
      ['equals', { filterType: 'text', type: 'equals', filter: '12' }, [12]],
      ['notEqual', { filterType: 'text', type: 'notEqual', filter: '12' }, [5, 120, 312, OWN_NUMBER]],
      ['startsWith', { filterType: 'text', type: 'startsWith', filter: '12' }, [12, 120]],
      ['endsWith', { filterType: 'text', type: 'endsWith', filter: '12' }, [12, 312]],
      ['blank', { filterType: 'text', type: 'blank' }, []],
      ['notBlank', { filterType: 'text', type: 'notBlank' }, [5, 12, 120, 312, OWN_NUMBER]],
      ['set', { filterType: 'set', values: ['12', '312'] }, [12, 312]],
    ]);
  });
}

async function testOpexListReadsItsLineNumber() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'line-number-opex');
    for (const number of NUMBERS) await seedItem(runner, 'opex', tenantId, number, `OPEX ${number}`);
    await checkKinds(runner, listOf(runner, itemService('opex')), 'OPEX', [
      ['contains', { filterType: 'text', type: 'contains', filter: '12' }, [12, 120, 312]],
      ['notContains', { filterType: 'text', type: 'notContains', filter: '12' }, [5]],
      ['equals', { filterType: 'text', type: 'equals', filter: '12' }, [12]],
      ['notEqual', { filterType: 'text', type: 'notEqual', filter: '12' }, [5, 120, 312]],
      ['startsWith', { filterType: 'text', type: 'startsWith', filter: '12' }, [12, 120]],
      ['endsWith', { filterType: 'text', type: 'endsWith', filter: '12' }, [12, 312]],
      ['blank', { filterType: 'text', type: 'blank' }, []],
      ['notBlank', { filterType: 'text', type: 'notBlank' }, NUMBERS],
      ['set', { filterType: 'set', values: ['12', '312'] }, [12, 312]],
    ]);
  });
}

void runSpecs('line-number-column-filter.integration.spec', [
  ['the CAPEX list reads the CPX number it shows', testCapexListReadsItsCpxNumber],
  ['the OPEX list reads the line number it shows', testOpexListReadsItsLineNumber],
]);