import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { taskCsvConfig } from '../task-csv.config';
import { inRolledBackTransaction, seedItem, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The task CSV import names a budget line of either nature `spend_item`: the codes and labels a
// file wrote for a CAPEX line before one label covered both natures (`capex_item`, `capex item`,
// `CAPEX`) read as `spend_item`, in the cell (the field's transform) and at the commit; a line is
// found by its name whatever its nature. Runs the import's `beforeCommit` in a transaction rolled
// back.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

async function testOneTypeForBothNatures() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-csv-nature');
    const opexLine = await seedItem(runner, 'opex', tenantId, 990501, 'OPEX line for tasks');
    const capexLine = await seedItem(runner, 'capex', tenantId, 990502, 'CAPEX line for tasks');
    const unknown = randomUUID();
    const entities: any[] = [
      { title: 'spend_item on a CAPEX line', related_object_type: 'spend_item', related_object_id: capexLine },
      { title: 'capex_item on an OPEX line', related_object_type: 'capex_item', related_object_id: opexLine },
      { title: 'capex_item on a CAPEX line', related_object_type: 'capex_item', related_object_id: capexLine },
      { title: 'Both OPEX', related_object_type: 'spend item', related_object_id: opexLine },
      { title: 'Unknown line', related_object_type: 'spend_item', related_object_id: unknown },
      { title: 'By name, capex', related_object_type: 'capex', _related_object_name: 'CAPEX line for tasks' },
      { title: 'By name, capex item', related_object_type: 'capex item', _related_object_name: 'CAPEX line for tasks' },
    ];
    await taskCsvConfig.beforeCommit!(entities, {
      tenantId, manager: runner.manager, params: {} as any, resolverCache: new Map(), userId: null,
    } as any);
    assert.deepEqual(
      entities.map((entity) => [entity.title, entity.related_object_type, entity.related_object_id]),
      [
        ['spend_item on a CAPEX line', 'spend_item', capexLine],
        ['capex_item on an OPEX line', 'spend_item', opexLine],
        ['capex_item on a CAPEX line', 'spend_item', capexLine],
        ['Both OPEX', 'spend_item', opexLine],
        ['Unknown line', 'spend_item', unknown],
        ['By name, capex', 'spend_item', capexLine],
        ['By name, capex item', 'spend_item', capexLine],
      ],
    );
  });
}

/** The cell of the column: the former CAPEX codes and labels read as `spend_item`; another value is refused. */
function testCell() {
  const field = taskCsvConfig.fields.find((f) => f.csvColumn === 'related_object_type')!;
  assert.deepEqual(field.enumValues, ['spend_item', 'contract', 'project', 'incident'], 'the template offers spend_item only for a budget line');
  const cell = (value: string) => field.importTransformFn!(value, {}, { language: 'fr' } as any);
  for (const value of ['capex_item', 'CAPEX_ITEM', 'capex item', 'Capex', 'CAPEX', 'spend_item', 'OPEX']) {
    assert.equal(cell(value), 'spend_item', `"${value}" reads as spend_item`);
  }
  assert.equal(cell('Contrat'), 'contract', 'a screen name in another language');
  assert.equal(cell('project'), 'project');
  assert.throws(() => cell('budget'), (error: any) => error?.code === 'CSV_ENUM_INVALID', 'another value is refused');
}

async function main() {
  await dataSource.initialize();
  let failed = false;
  try {
    testCell();
    await testOneTypeForBothNatures();
  } catch (err) {
    failed = true;
    console.error(`task-csv-budget-line-nature.integration.spec: ${(err as Error).message}`);
  } finally {
    await dataSource.destroy();
  }
  if (failed) process.exit(1);
  console.log('task-csv-budget-line-nature.integration.spec: ok');
}

void main();
