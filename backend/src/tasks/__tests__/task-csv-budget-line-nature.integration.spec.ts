import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { taskCsvConfig } from '../task-csv.config';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { inRolledBackTransaction, seedItem, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The task CSV import names a budget line of either nature `spend_item`: a line is found by its id
// or its name whatever its nature, and `capex_item`, the label of a CAPEX line's tasks before, is
// refused as any unknown type (the row's error). Runs the import's `beforeCommit` in a transaction
// rolled back.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

async function testOneTypeForBothNatures() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-csv-nature');
    const opexLine = await seedItem(runner, 'opex', tenantId, 990501, 'OPEX line for tasks');
    const capexLine = await seedItem(runner, 'capex', tenantId, 990502, 'CAPEX line for tasks');
    const unknown = randomUUID();
    const entities: any[] = [
      { title: 'spend_item on a CAPEX line', related_object_type: 'spend_item', related_object_id: capexLine },
      { title: 'Both OPEX', related_object_type: 'spend item', related_object_id: opexLine },
      { title: 'Unknown line', related_object_type: 'spend_item', related_object_id: unknown },
      { title: 'By name, CAPEX line', related_object_type: 'spend_item', _related_object_name: 'CAPEX line for tasks' },
    ];
    await taskCsvConfig.beforeCommit!(entities, {
      tenantId, manager: runner.manager, params: {} as any, resolverCache: new Map(), userId: null,
    } as any);
    assert.deepEqual(
      entities.map((entity) => [entity.title, entity.related_object_type, entity.related_object_id]),
      [
        ['spend_item on a CAPEX line', 'spend_item', capexLine],
        ['Both OPEX', 'spend_item', opexLine],
        ['Unknown line', 'spend_item', unknown],
        ['By name, CAPEX line', 'spend_item', capexLine],
      ],
    );
  });
}

/** The cell of the column: `spend_item` or "Budget" for a line; `capex_item` and its labels of before are refused. */
function testCell() {
  const field = taskCsvConfig.fields.find((f) => f.csvColumn === 'related_object_type')!;
  assert.deepEqual(field.enumValues, ['spend_item', 'contract', 'project', 'incident'], 'the template offers spend_item only for a budget line');
  const service = new CsvImportService(new CsvResolverService(), new CsvJsonValidators());
  const cell = (value: string) => (service as any).parseValue(field, value, { raw: {}, rowNumber: 2 }, { language: 'fr' });
  assert.equal(cell('spend_item'), 'spend_item');
  assert.equal(cell('Budget'), 'spend_item', 'the column\'s name');
  assert.equal(cell('Contrat'), 'contract', 'a screen name in another language');
  for (const value of ['capex_item', 'capex item', 'CAPEX']) {
    assert.throws(() => cell(value), (error: any) => error?.code === 'CSV_ENUM_INVALID', `"${value}" is refused as an unknown type`);
  }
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
