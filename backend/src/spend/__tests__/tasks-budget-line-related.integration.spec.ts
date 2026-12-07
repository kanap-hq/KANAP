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
 * The tasks list finds a budget line of either nature by its name (the related-object name filter
 * matches a CAPEX line), and a sort on the context column sorts by the value it shows: capex,
 * contract, incident, opex, project (a CAPEX task never sorts between two OPEX tasks).
 * A task names a line of either nature `spend_item`: the context column shows the line's nature,
 * its filter and the list export find a task by it, and a `capex_item` sent by an older client is
 * read as `spend_item`.
 */

async function seedTask(runner: QueryRunner, tenantId: string, itemNumber: number, title: string, type: string, objectId: string, id: string = randomUUID()) {
  const [row] = await runner.query(
    `INSERT INTO tasks (id, tenant_id, item_number, title, related_object_type, related_object_id)
     VALUES ($6, $1, $2, $3, $4, $5) RETURNING id`,
    [tenantId, itemNumber, title, type, objectId, id],
  );
  return row.id as string;
}

async function testCapexNameFilterAndContextSort() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-bl');
    const opex = await seedItem(runner, 'opex', tenantId, 1, 'Opex Alpha Vessel');
    const capex = await seedItem(runner, 'capex', tenantId, 2, 'Capex Alpha Vessel');
    // Ids in the order OPEX, CAPEX, OPEX: the tie-break on the id would put the CAPEX task between
    // the two OPEX ones if the sort grouped both natures.
    const prefix = randomUUID().slice(0, 24);
    const opexTask = await seedTask(runner, tenantId, 11, 'First follow-up', 'spend_item', opex, `${prefix}000000000001`);
    const capexTask = await seedTask(runner, tenantId, 12, 'Second follow-up', 'spend_item', capex, `${prefix}000000000002`);
    const otherOpexTask = await seedTask(runner, tenantId, 15, 'Fifth follow-up', 'spend_item', opex, `${prefix}000000000003`);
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
    assert.deepEqual(opexHits.map((row) => row.id).sort(), [opexTask, otherOpexTask].sort(), 'the name filter still finds the OPEX line');
    const both = await rows({ filters: JSON.stringify({ related_object_name: { filter: 'Alpha Vessel' } }) });
    assert.deepEqual(both.map((row) => row.id).sort(), [opexTask, capexTask, otherOpexTask].sort(), 'one filter matches both natures');

    const quick = await rows({ q: 'Capex Alpha' });
    assert.deepEqual(quick.map((row) => row.id), [capexTask], 'the quick search matches the CAPEX line name');

    const sorted = await rows({ sort: 'related_object_type:ASC' });
    const contexts: Record<string, string> = {
      [opexTask]: 'opex', [otherOpexTask]: 'opex', [capexTask]: 'capex', [contractTask]: 'contract', [projectTask]: 'project',
    };
    for (const direction of ['ASC', 'DESC']) {
      const order = (await rows({ sort: `related_object_type:${direction}` })).map((row) => row.id);
      const at = (id: string) => order.indexOf(id);
      const opexAt = [at(opexTask), at(otherOpexTask)];
      assert.ok(at(capexTask) < Math.min(...opexAt) || at(capexTask) > Math.max(...opexAt), `${direction}: the CAPEX task never sorts between two OPEX tasks: ${order.join(',')}`);
      const expected = ['capex', 'contract', 'opex', 'opex', 'project'];
      assert.deepEqual(order.map((id) => contexts[id]), direction === 'ASC' ? expected : [...expected].reverse(), `${direction}: sorted by the context shown`);
    }
    const byId = new Map(sorted.map((row) => [row.id, row]));
    assert.equal(byId.get(opexTask)?.related_object_type, 'spend_item', 'the stored OPEX type stays on the row');
    assert.equal(byId.get(capexTask)?.related_object_type, 'spend_item', 'a task of a CAPEX line carries spend_item');
  });
}

/** The context column: the nature of the line, its filter (old values included), its values and the export. */
async function testContextByNature() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'task-bl-ctx');
    const opex = await seedItem(runner, 'opex', tenantId, 1, 'Opex Context Line');
    const capex = await seedItem(runner, 'capex', tenantId, 2, 'Capex Context Line');
    const opexTask = await seedTask(runner, tenantId, 21, 'On the OPEX line', 'spend_item', opex);
    const capexTask = await seedTask(runner, tenantId, 22, 'On the CAPEX line', 'spend_item', capex);
    const contractTask = await seedTask(runner, tenantId, 23, 'On a contract', 'contract', randomUUID());

    const svc = new TasksService(undefined as any);
    const opts = { manager: runner.manager, tenantId };
    const rows = (query: Record<string, unknown>) => svc.listAllTasks({ page: 1, limit: 50, ...query }, opts).then((page) => page.items);
    const byContext = async (model: unknown) => (await rows({ filters: JSON.stringify({ related_object_type: model }) }))
      .map((row) => row.id).sort();

    const all = new Map((await rows({})).map((row) => [row.id, row]));
    assert.deepEqual(
      [opexTask, capexTask, contractTask].map((id) => all.get(id)?.related_object_nature ?? null),
      ['opex', 'capex', null], 'each row carries the nature of its line',
    );
    const one = await svc.getOne(capexTask, opts);
    assert.equal(one?.related_object_nature, 'capex', 'the task page reads the nature too');

    assert.deepEqual(await byContext({ filterType: 'set', values: ['capex'] }), [capexTask], 'CAPEX finds the task of the CAPEX line');
    assert.deepEqual(await byContext({ filterType: 'set', values: ['opex'] }), [opexTask], 'OPEX finds the task of the OPEX line');
    assert.deepEqual(await byContext({ filterType: 'set', values: ['capex_item'] }), [capexTask], 'a CAPEX filter kept from before still works');
    assert.deepEqual(await byContext({ filterType: 'set', values: ['spend_item'] }), [opexTask], 'an OPEX filter kept from before still works');
    assert.deepEqual(await byContext({ filterType: 'text', type: 'equals', filter: 'capex' }), [capexTask], 'a text filter reads the nature');
    assert.deepEqual(await byContext({ filterType: 'set', values: ['contract', 'opex'] }), [opexTask, contractTask].sort(), 'mixed values');

    const values = await svc.listFilterValues({ fields: 'related_object_type' }, opts);
    assert.deepEqual(values.related_object_type, ['capex', 'contract', 'opex'], 'the filter offers each nature, never spend_item');
    const otherwise = await svc.listFilterValues(
      { fields: 'related_object_type', filters: JSON.stringify({ title: { filterType: 'text', type: 'contains', filter: 'CAPEX' } }) }, opts,
    );
    assert.deepEqual(otherwise.related_object_type, ['capex'], 'the values follow the other filters');

    const exported = await svc.listIds({ filters: JSON.stringify({ related_object_type: { filterType: 'set', values: ['capex'] } }), __export: true }, opts);
    assert.deepEqual(exported.ids, [capexTask], 'the list export follows the context filter');

    // `GET /tasks/export?related_object_type=`: each value read as the list's filter reads it.
    const csv = new TasksCsvService(runner.manager.getRepository(Task), new CsvExportService(new CsvResolverService()),
      new CsvImportService(new CsvResolverService(), new CsvJsonValidators()));
    const exportedBy = async (type: string) => {
      const file = await csv.export({ manager: runner.manager, tenantId, language: 'en', fields: ['id'], relatedObjectType: type });
      return file.content.replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).sort();
    };
    assert.deepEqual(await exportedBy('capex_item'), [capexTask], 'export: capex_item is the CAPEX lines, as the list filter reads it');
    assert.deepEqual(await exportedBy('spend_item'), [opexTask], 'export: spend_item is the OPEX lines, as the list filter reads it');
    assert.deepEqual(await exportedBy('capex'), [capexTask], 'export: capex');
    assert.deepEqual(await exportedBy('opex'), [opexTask], 'export: opex');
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
  ['testCapexNameFilterAndContextSort', testCapexNameFilterAndContextSort],
  ['testContextByNature', testContextByNature],
  ['testApiReadsFormerCapexType', testApiReadsFormerCapexType],
]);

void dataSource;
