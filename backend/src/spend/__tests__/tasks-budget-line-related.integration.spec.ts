// @database-spec
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItemNumberService } from '../../common/item-number.service';
import { PortfolioActivity } from '../../portfolio/portfolio-activity.entity';
import { Task } from '../../tasks/task.entity';
import { TaskActivitiesService } from '../../tasks/task-activities.service';
import { TasksCsvService } from '../../tasks/tasks-csv.service';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { TasksUnifiedService } from '../../tasks/tasks-unified.service';
import { TasksService } from '../tasks.service';
import { seedUser } from './cost-center.fixtures';
import { assert, inRolledBackTransaction, runSpecs, seedItem, seedTenant } from './round-inputs.fixtures';

/**
 * The tasks list treats both natures of a budget line as one family: the related-object
 * name filter matches a CAPEX line, and a sort on the context column groups the two natures.
 * A task names a line of either nature `spend_item`, the one value of the context column, its
 * filter and the list export.
 */

async function seedTask(runner: QueryRunner, tenantId: string, itemNumber: number, title: string, type: string, objectId: string) {
  const [row] = await runner.query(
    `INSERT INTO tasks (tenant_id, item_number, title, related_object_type, related_object_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [tenantId, itemNumber, title, type, objectId],
  );
  return row.id as string;
}

async function testCapexNameFilterAndFamilySort() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-bl');
    const opex = await seedItem(runner, 'opex', tenantId, 1, 'Opex Alpha Vessel');
    const capex = await seedItem(runner, 'capex', tenantId, 2, 'Capex Alpha Vessel');
    const opexTask = await seedTask(runner, tenantId, 11, 'First follow-up', 'spend_item', opex);
    const capexTask = await seedTask(runner, tenantId, 12, 'Second follow-up', 'spend_item', capex);
    const contractTask = await seedTask(runner, tenantId, 13, 'Third follow-up', 'contract', randomUUID());
    const projectTask = await seedTask(runner, tenantId, 14, 'Fourth follow-up', 'project', randomUUID());

    const svc = new TasksService(undefined as any);
    const rows = (query: Record<string, unknown>) => svc.listAllTasks(
      { page: 1, limit: 50, ...query },
      { manager: runner.manager, tenantId },
    ).then((page) => page.items);

    const capexHits = await rows({ filters: JSON.stringify({ related_object_name: { filter: 'Capex Alpha' } }) });
    assert.deepEqual(capexHits.map((row) => row.id), [capexTask], 'the name filter finds the task on the CAPEX line');
    const opexHits = await rows({ filters: JSON.stringify({ related_object_name: { filter: 'Opex Alpha' } }) });
    assert.deepEqual(opexHits.map((row) => row.id), [opexTask], 'the name filter still finds the OPEX line');
    const both = await rows({ filters: JSON.stringify({ related_object_name: { filter: 'Alpha Vessel' } }) });
    assert.deepEqual(both.map((row) => row.id).sort(), [opexTask, capexTask].sort(), 'one filter matches both natures');

    const quick = await rows({ q: 'Capex Alpha' });
    assert.deepEqual(quick.map((row) => row.id), [capexTask], 'the quick search matches the CAPEX line name');

    const sorted = await rows({ sort: 'related_object_type:ASC' });
    const order = sorted.map((row) => row.id);
    const at = (id: string) => order.indexOf(id);
    assert.ok(at(opexTask) < at(contractTask) && at(capexTask) < at(contractTask), `budget lines sort together, before the contract: ${order.join(',')}`);
    assert.ok(at(contractTask) < at(projectTask), `the contract sorts before the project: ${order.join(',')}`);
    const byId = new Map(sorted.map((row) => [row.id, row]));
    assert.equal(byId.get(opexTask)?.related_object_type, 'spend_item', 'the stored OPEX type stays on the row');
    assert.equal(byId.get(capexTask)?.related_object_type, 'spend_item', 'a task of a CAPEX line carries spend_item');
  });
}

/** The context column: one value for a line of either nature, in its filter, its values and the exports. */
async function testOneContextForBothNatures() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-bl-ctx');
    const opex = await seedItem(runner, 'opex', tenantId, 1, 'Opex Context Line');
    const capex = await seedItem(runner, 'capex', tenantId, 2, 'Capex Context Line');
    const opexTask = await seedTask(runner, tenantId, 21, 'On the OPEX line', 'spend_item', opex);
    const capexTask = await seedTask(runner, tenantId, 22, 'On the CAPEX line', 'spend_item', capex);
    const contractTask = await seedTask(runner, tenantId, 23, 'On a contract', 'contract', randomUUID());
    const lineTasks = [opexTask, capexTask].sort();

    const svc = new TasksService(undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const byContext = async (model: unknown) => (await svc.listAllTasks({ page: 1, limit: 50, filters: JSON.stringify({ related_object_type: model }) }, opts))
      .items.map((row) => row.id).sort();

    assert.deepEqual(await byContext({ filterType: 'set', values: ['spend_item'] }), lineTasks, 'the budget value finds the tasks of both natures');
    assert.deepEqual(await byContext({ filterType: 'set', values: ['capex_item'] }), [], 'a value of before is not read');
    const values = await svc.listFilterValues({ fields: 'related_object_type' }, opts);
    assert.deepEqual(values.related_object_type, ['contract', 'spend_item'], 'the filter offers one budget value');
    const exported = await svc.listIds({ filters: JSON.stringify({ related_object_type: { filterType: 'set', values: ['spend_item'] } }), __export: true }, opts);
    assert.deepEqual([...exported.ids].sort(), lineTasks, 'the list export follows the context filter');

    // `GET /tasks/export?related_object_type=`: the stored type, as the list's filter reads it.
    const csv = new TasksCsvService(runner.manager.getRepository(Task), new CsvExportService(new CsvResolverService()),
      new CsvImportService(new CsvResolverService(), new CsvJsonValidators()));
    const exportedBy = async (type: string) => {
      const file = await csv.export({ manager: runner.manager, tenantId, language: 'en', fields: ['id'], relatedObjectType: type });
      return file.content.replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).sort();
    };
    assert.deepEqual(await exportedBy('spend_item'), lineTasks, 'export: spend_item is the lines of both natures');
    assert.deepEqual(await exportedBy('capex_item'), [], 'export: a value of before is not read');
    assert.deepEqual(await exportedBy('contract'), [contractTask], 'export: another type as it is');
  });
}

function unifiedService(runner: QueryRunner) {
  const audit = new AuditService(runner.manager.getRepository(AuditLog));
  const notifications = {
    notifyTaskAssigned: async () => undefined,
    getTaskRecipients: async () => [],
    notifyStatusChange: async () => undefined,
    notifyUnifiedAction: async () => undefined,
    notifyComment: async () => undefined,
  };
  const activities = new TaskActivitiesService(
    runner.manager.getRepository(PortfolioActivity), runner.manager.getRepository(Task), notifications as any, {} as any, audit,
  );
  const none = undefined as any;
  const timeTotals = { recalculateForTask: async () => undefined } as any;
  return new TasksUnifiedService(runner.manager.getRepository(Task), audit, none, timeTotals, notifications as any, new ItemNumberService(), activities, none, none);
}

/** The API: a `spend_item` target on a CAPEX line is valid; `capex_item` is read as `spend_item`. */
async function testApiReadsFormerCapexType() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-bl-api');
    const opex = await seedItem(runner, 'opex', tenantId, 1, 'Opex Api Line');
    const capex = await seedItem(runner, 'capex', tenantId, 2, 'Capex Api Line');
    const userId = await seedUser(runner, tenantId, 'task-bl-api@example.test');
    const tasks = unifiedService(runner);
    const opts = { manager: runner.manager, tenantId };
    const stored = async (id: string) => (await runner.query(
      `SELECT related_object_type AS type, related_object_id AS id FROM tasks WHERE tenant_id = $1 AND id = $2`, [tenantId, id],
    ))[0];

    const onCapex: any = await tasks.createForTarget({ type: 'spend_item', id: capex, payload: { title: 'spend_item on CAPEX' } as any }, userId, opts);
    assert.deepEqual(await stored(onCapex.id), { type: 'spend_item', id: capex }, 'a spend_item target on a CAPEX line is accepted');
    const former: any = await tasks.createForTarget({ type: 'capex_item' as any, id: capex, payload: { title: 'capex_item on CAPEX' } as any }, userId, opts);
    assert.deepEqual(await stored(former.id), { type: 'spend_item', id: capex }, 'capex_item is saved as spend_item');
    const onOpex: any = await tasks.createForTarget({ type: 'capex_item' as any, id: opex, payload: { title: 'capex_item on OPEX' } as any }, userId, opts);
    assert.deepEqual(await stored(onOpex.id), { type: 'spend_item', id: opex }, 'capex_item names a line of either nature');

    await tasks.updateById(onOpex.id, { related_object_type: 'capex_item', related_object_id: capex } as any, userId, opts);
    assert.deepEqual(await stored(onOpex.id), { type: 'spend_item', id: capex }, 'a move to capex_item is saved as spend_item');
    const listed = await tasks.listForTarget({ type: 'capex_item' as any, id: capex }, opts as any);
    const listedIds = (Array.isArray(listed) ? listed : (listed as any).items).map((task: any) => task.id).sort();
    assert.deepEqual(listedIds, [onCapex.id, former.id, onOpex.id].sort(), 'the line\'s tasks under the former type too');
  });
}

void runSpecs('tasks-budget-line-related', [
  ['testCapexNameFilterAndFamilySort', testCapexNameFilterAndFamilySort],
  ['testOneContextForBothNatures', testOneContextForBothNatures],
  ['testApiReadsFormerCapexType', testApiReadsFormerCapexType],
]);

void dataSource;
