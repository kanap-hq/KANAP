import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import { context, runSpecs, services } from '../../analytics/__tests__/analytics-test-helpers';
import { applyDataAccess } from '../../data-access/data-access';
import { loadLinkedValuesCatalog } from '../../analytics/linked-values';
import { bulkUpdateBudgetLines } from '../budget-line-bulk-edit';
import { ANALYTICS_VALUE_NOT_FOUND } from '../item-analytics.util';
import { resolveItemWrite } from '../item-write.util';
import { budgetService } from './budget-lines.fixtures';
import { loadBudgetFile, preflightBudgetFile } from './budget-file.fixtures';
import { itemService, lineBody, refusal, seedCompany, seedUser } from './cost-center.fixtures';
import { captureAudit, inRolledBackTransaction, seedTenant } from './round-inputs.fixtures';

// The linked fields a budget line write fills (lot B3 of 26.12.2), through the one write gate
// (`resolveItemWrite`, `item-linked-fill.ts`):
// - a new line: the fields the write does not give are filled from the values it gives; a field it
//   gives (a value, or null) keeps the write's choice; the audit row carries the filled values;
// - an update: a value set anew fills the empty fields; a field that holds another value stays; a
//   value the line already holds fills nothing; a field the write gives wins;
// - a disabled linked value, or one for the other type of line, fills nothing;
// - a change of type fills nothing (`mode: 'none'`);
// - a change in bulk fills the empty fields, counts per check the lines left with another value
//   (the dry run as the write), and `update_linked_values` replaces them;
// - a person whose data access is limited: the fill goes through on their line, under their role;
// - the line page's evaluation route answers what a described line expects.

async function seed(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, `lf-${tag}`);
  const company = await seedCompany(runner, tenantId, `Linked ${tag}`);
  const { axes, values, linked } = services(runner.manager);
  const ctx = context(runner.manager, tenantId);
  const orders = await axes.create({ code: 'orders', name: 'Orders' }, ctx);
  const activity = await axes.create({ code: 'activity', name: 'Activity' }, ctx);
  const projects = await values.create({ axis_id: activity.id, name: 'Projects' }, null, ctx);
  const operations = await values.create({ axis_id: activity.id, name: 'Operations' }, null, ctx);
  const capexOnly = await values.create({ axis_id: activity.id, name: 'Assets', applies_to: 'capex' } as any, null, ctx);
  const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, null, ctx);
  const order2 = await values.create({ axis_id: orders.id, name: 'OI-200' }, null, ctx);
  const order3 = await values.create({ axis_id: orders.id, name: 'OI-300' }, null, ctx);
  const runBuild = await linked.addField(orders.id, { field: 'run_build' }, ctx);
  const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
  // OI-100: run, Projects. OI-200: build, Operations. OI-300: build, Assets (CAPEX lines only).
  await linked.setValueLink(order1.id, runBuild.id, { run_build: 'run' }, ctx);
  await linked.setValueLink(order1.id, activityField.id, { target_category_id: projects.id }, ctx);
  await linked.setValueLink(order2.id, runBuild.id, { run_build: 'build' }, ctx);
  await linked.setValueLink(order2.id, activityField.id, { target_category_id: operations.id }, ctx);
  await linked.setValueLink(order3.id, runBuild.id, { run_build: 'build' }, ctx);
  await linked.setValueLink(order3.id, activityField.id, { target_category_id: capexOnly.id }, ctx);
  const audit = captureAudit();
  const service = itemService('opex', audit);
  const opex = {
    create: (body: Record<string, unknown>, userId?: string) => service.create(body, userId, { manager: runner.manager }),
    update: (id: string, body: Record<string, unknown>, userId?: string) => service.update(id, body, userId, { manager: runner.manager }),
  };
  const body = (name: string, extra: Record<string, unknown> = {}) =>
    lineBody('opex', name, { paying_company_id: company.companyId, account_id: company.accountId, ...extra });
  return {
    tenantId, company, orders, activity, projects, operations, order1, order2, order3, audit, opex, body,
  };
}

type Seeded = Awaited<ReturnType<typeof seed>>;

async function held(runner: QueryRunner, s: Seeded, itemId: string) {
  const [line] = await runner.query(`SELECT run_build FROM spend_items WHERE tenant_id = $1 AND id = $2`, [s.tenantId, itemId]);
  const rows: Array<{ axis_id: string; category_id: string }> = await runner.query(
    `SELECT axis_id::text AS axis_id, category_id::text AS category_id FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2`,
    [s.tenantId, itemId],
  );
  const value = (axisId: string) => rows.find((row) => row.axis_id === axisId)?.category_id ?? null;
  return { run_build: line?.run_build ?? null, activity: value(s.activity.id), orders: value(s.orders.id) };
}

async function testCreate() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'create');
    const created = await s.opex.create(s.body('Filled', { analytics_values: { [s.orders.id]: s.order1.id } }));
    assert.deepEqual(await held(runner, s, created.id), { run_build: 'run', activity: s.projects.id, orders: s.order1.id }, 'both linked fields filled');
    const row = s.audit.entries.find((entry) => entry.recordId === created.id && entry.action === 'create') as any;
    assert.equal(row?.after?.run_build, 'run', 'the creation row carries the filled run or build');
    assert.equal(row?.after?.analytics_values?.[s.activity.id], s.projects.id, 'and the filled activity');

    // Given by the write, a value or empty: the write's choice.
    const given = await s.opex.create(s.body('Given', { run_build: 'build', analytics_values: { [s.orders.id]: s.order1.id, [s.activity.id]: null } }));
    assert.deepEqual(await held(runner, s, given.id), { run_build: 'build', activity: null, orders: s.order1.id }, 'given fields are never filled');

    // A linked value for the other type of line fills nothing (OI-300's activity is for CAPEX lines).
    const other = await s.opex.create(s.body('Other type', { analytics_values: { [s.orders.id]: s.order3.id } }));
    assert.deepEqual(await held(runner, s, other.id), { run_build: 'build', activity: null, orders: s.order3.id });

    // A disabled linked value fills nothing.
    await runner.query(`UPDATE analytics_categories SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.projects.id]);
    const disabled = await s.opex.create(s.body('Disabled', { analytics_values: { [s.orders.id]: s.order1.id } }));
    assert.deepEqual(await held(runner, s, disabled.id), { run_build: 'run', activity: null, orders: s.order1.id });
  });
}

async function testUpdate() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'update');
    const line = await s.opex.create(s.body('Line', { run_build: null, analytics_values: { [s.orders.id]: s.order2.id, [s.activity.id]: s.operations.id } }));
    await runner.query(`UPDATE spend_items SET run_build = NULL WHERE tenant_id = $1 AND id = $2`, [s.tenantId, line.id]);
    s.audit.entries.length = 0;

    // OI-200 to OI-100: run or build was empty, filled; the activity holds Operations, kept.
    await s.opex.update(line.id, { analytics_values: { [s.orders.id]: s.order1.id } });
    assert.deepEqual(await held(runner, s, line.id), { run_build: 'run', activity: s.operations.id, orders: s.order1.id });
    const row = s.audit.entries.find((entry) => entry.action === 'update') as any;
    assert.deepEqual([row?.before?.run_build ?? null, row?.after?.run_build], [null, 'run'], 'the history shows the filled field');

    // The value the line holds fills nothing, even with run or build emptied since.
    await s.opex.update(line.id, { run_build: null });
    await s.opex.update(line.id, { analytics_values: { [s.orders.id]: s.order1.id } });
    assert.equal((await held(runner, s, line.id)).run_build, null, 'no new value, nothing filled');

    // A field the write gives wins over the linked value.
    await s.opex.update(line.id, { run_build: 'build', analytics_values: { [s.orders.id]: s.order2.id, [s.activity.id]: null } });
    assert.deepEqual(await held(runner, s, line.id), { run_build: 'build', activity: null, orders: s.order2.id });
  });
}

/** A change of type writes the line's values under the new type and fills nothing (P8). */
async function testChangeOfType() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'type');
    const line = await s.opex.create(s.body('Line', { run_build: null, analytics_values: { [s.orders.id]: s.order2.id, [s.activity.id]: null } }));
    const [existing] = await runner.query(`SELECT * FROM spend_items WHERE tenant_id = $1 AND id = $2`, [s.tenantId, line.id]);
    const change = { analytics_values: { [s.orders.id]: s.order1.id } };
    const none = await resolveItemWrite(runner.manager, 'capex', change, existing, 'columns', { mode: 'none' });
    assert.deepEqual([none.values.run_build, none.analytics], [undefined, [{ axis_id: s.orders.id, category_id: s.order1.id }]]);
    const fill = await resolveItemWrite(runner.manager, 'capex', change, existing, 'columns');
    assert.equal(fill.values.run_build, 'run', 'the same write outside a change of type fills');
  });
}

async function testBulk() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'bulk');
    const empty = await s.opex.create(s.body('Empty', { run_build: null }));
    const other = await s.opex.create(s.body('Other', { run_build: 'build', analytics_values: { [s.activity.id]: s.operations.id } }));
    const both = await s.opex.create(s.body('Both', { run_build: 'build' }));
    const service = budgetService(runner);
    const request = { ids: [empty.id, other.id, both.id], changes: { analytics_values: { [s.orders.id]: s.order1.id } } };

    const count: any = await service.bulkUpdate({ ...request, dry_run: true }, undefined, { manager: runner.manager });
    assert.equal(count.changes, 3);
    assert.deepEqual(count.linked_values, { run_build: 2, linked_values: 1 }, 'per check, the lines left with another value');
    assert.deepEqual(await held(runner, s, empty.id), { run_build: null, activity: null, orders: null }, 'the dry run writes nothing');

    const written: any = await service.bulkUpdate(request, undefined, { manager: runner.manager });
    assert.deepEqual(written.linked_values, { run_build: 2, linked_values: 1 }, 'the write counts as its dry run');
    assert.deepEqual(await held(runner, s, empty.id), { run_build: 'run', activity: s.projects.id, orders: s.order1.id }, 'empty fields filled');
    assert.deepEqual(await held(runner, s, other.id), { run_build: 'build', activity: s.operations.id, orders: s.order1.id }, 'held fields kept');

    // "Update them": the same change from OI-200 back, replacing the values that differ.
    await service.bulkUpdate({ ids: [other.id, both.id], changes: { analytics_values: { [s.orders.id]: s.order2.id } } }, undefined, { manager: runner.manager });
    const replaced: any = await service.bulkUpdate(
      { ids: [other.id, both.id], changes: { analytics_values: { [s.orders.id]: s.order1.id } }, update_linked_values: true },
      undefined, { manager: runner.manager },
    );
    assert.equal(replaced.changed, 2);
    assert.deepEqual(await held(runner, s, other.id), { run_build: 'run', activity: s.projects.id, orders: s.order1.id }, 'replaced');
    assert.deepEqual(await held(runner, s, both.id), { run_build: 'run', activity: s.projects.id, orders: s.order1.id }, 'replaced and filled');
    assert.match(
      (await refusal(runner, () => service.bulkUpdate({ ...request, update_linked_values: 'yes' }, undefined, { manager: runner.manager }))).message,
      /update_linked_values must be true or false/,
    );
  });
}

/** Under a limited person's role, on a line of their access: filled as for anyone. */
async function testLimitedPerson() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'limited');
    const userId = await seedUser(runner, s.tenantId, `limited-${s.tenantId.slice(0, 8)}@example.com`);
    await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, userId]);
    await runner.query(
      `INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, cost_center_id, access) VALUES ($1, $2, 'company', $3, NULL, 'edit')`,
      [s.tenantId, userId, s.company.companyId],
    );
    assert.equal(await applyDataAccess(runner, userId), 'limited');
    const created = await s.opex.create(s.body('Limited', { analytics_values: { [s.orders.id]: s.order1.id } }), userId);
    assert.deepEqual(await held(runner, s, created.id), { run_build: 'run', activity: s.projects.id, orders: s.order1.id });
    await s.opex.update(created.id, { run_build: null, analytics_values: { [s.orders.id]: s.order2.id } }, userId);
    assert.deepEqual(await held(runner, s, created.id), { run_build: null, activity: s.projects.id, orders: s.order2.id }, 'given and held fields kept');
  });
}

/** A required target dimension: the value filled counts, as one written by hand; without it, the same refusal. */
async function testRequiredTarget() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'required');
    await runner.query(`UPDATE analytics_axes SET required = true WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.activity.id]);
    const created = await s.opex.create(s.body('Required', { analytics_values: { [s.orders.id]: s.order1.id } }));
    assert.deepEqual(await held(runner, s, created.id), { run_build: 'run', activity: s.projects.id, orders: s.order1.id }, 'Activity filled before the check');
    assert.match((await refusal(runner, () => s.opex.create(s.body('Missing')))).message, /Activity dimension is required/);
  });
}

/**
 * A value a linked field fills, deleted since the linked values were read: refused as a value written
 * by hand (400, never a foreign key error), one write alone; in a change in bulk, that line only is
 * refused (`value_not_found`), the others written. One connection: the catalog read before the delete
 * stands for the read of a concurrent write (two connections would need committed data, which these
 * specs roll back).
 */
async function testTargetDeleted() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'deleted');
    const kept = await s.opex.create(s.body('Kept', { run_build: 'build', analytics_values: { [s.activity.id]: s.operations.id } }));
    const empty = await s.opex.create(s.body('Empty', { run_build: 'build' }));
    const stale = await loadLinkedValuesCatalog(runner.manager, s.tenantId, [s.order1.id]);
    await runner.query(`DELETE FROM analytics_categories WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.projects.id]);
    const [line] = await runner.query(`SELECT * FROM spend_items WHERE tenant_id = $1 AND id = $2`, [s.tenantId, empty.id]);
    const write = () => resolveItemWrite(runner.manager, 'opex', { analytics_values: { [s.orders.id]: s.order1.id } }, line, 'api', { catalog: stale });
    assert.equal((await refusal(runner, write)).message, ANALYTICS_VALUE_NOT_FOUND);

    const service: any = budgetService(runner);
    const result = await bulkUpdateBudgetLines({ ids: [kept.id, empty.id], changes: { analytics_values: { [s.orders.id]: s.order1.id } } }, {
      manager: runner.manager,
      listIds: async () => ({ ids: [] }),
      updateLine: (target, input, linked) => service.updateLine(target, input, undefined, { manager: runner.manager, linked: { ...linked, catalog: stale } }),
    });
    assert.equal(result.changed, 1, 'the line whose held activity fills nothing is written');
    assert.deepEqual(result.refused, { value_not_found: 1 }, 'the line the deleted value would fill is refused alone');
    assert.equal((await held(runner, s, kept.id)).orders, s.order1.id);
    assert.equal((await held(runner, s, empty.id)).orders, null);
  });
}

/**
 * The budget file, from the check to the load: a new line whose required Activity only its order's
 * linked value gives passes the check and is written with it; an existing line's empty fields are
 * filled, listed among its changes by the check, its held fields kept.
 */
async function testBudgetFileLoad() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'file');
    await runner.query(`UPDATE analytics_axes SET required = true WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.activity.id]);
    const stored = await s.opex.create(s.body('Stored', { run_build: null, analytics_values: { [s.activity.id]: s.operations.id } }));
    const [{ item_number: n }] = await runner.query(`SELECT item_number FROM spend_items WHERE tenant_id = $1 AND id = $2`, [s.tenantId, stored.id]);
    const csv = [
      'item_number,name,company_name,account_number,currency,analytics:orders',
      `,New from file,Linked file,6000,EUR,OI-100`,
      `BL-${n},Stored,Linked file,6000,EUR,OI-100`,
    ].join('\n') + '\n';
    const report: any = await preflightBudgetFile(runner.manager, 'opex', s.tenantId, csv);
    assert.equal(report.ok, true, JSON.stringify(report.errors));
    assert.deepEqual([...report.changes.updatedLines[0].fields].sort(), ['analytics:orders', 'run_build'], 'the check lists the field filled');
    const result: any = await loadBudgetFile(runner.manager, 'opex', s.tenantId, csv);
    assert.equal(result.ok, true, JSON.stringify(result));
    const [created] = await runner.query(`SELECT id::text AS id FROM spend_items WHERE tenant_id = $1 AND product_name = 'New from file'`, [s.tenantId]);
    assert.deepEqual(await held(runner, s, created.id), { run_build: 'run', activity: s.projects.id, orders: s.order1.id }, 'the new line, its required Activity filled');
    assert.deepEqual(await held(runner, s, stored.id), { run_build: 'run', activity: s.operations.id, orders: s.order1.id }, 'filled, the held Activity kept');
  });
}

/** The queries of a change in bulk, per line, where the value set carries linked values (lot B3 review). */
async function testBulkQueries() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'queries');
    const ids: string[] = [];
    for (let n = 0; n < 50; n += 1) ids.push((await s.opex.create(s.body(`Line ${n}`))).id);
    const service = budgetService(runner);
    const query = runner.manager.query.bind(runner.manager) as (sql: string, params?: unknown[]) => Promise<any>;
    let count = 0;
    (runner.manager as any).query = (sql: string, params?: unknown[]) => { count += 1; return query(sql, params); };
    try {
      await service.bulkUpdate({ ids, changes: { analytics_values: { [s.orders.id]: s.order1.id } } }, undefined, { manager: runner.manager });
    } finally {
      (runner.manager as any).query = query;
    }
    console.log(`  bulk write of ${ids.length} lines with linked values: ${(count / ids.length).toFixed(2)} queries per line`);
    assert.deepEqual(await held(runner, s, ids[0]), { run_build: 'run', activity: s.projects.id, orders: s.order1.id });
  });
}

async function testEvaluationRoute() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'route');
    const { items } = await budgetService(runner).draftLinkedValues(
      { nature: 'opex', run_build: null, analytics_values: { [s.orders.id]: s.order1.id, [s.activity.id]: s.operations.id } },
      { manager: runner.manager },
    );
    assert.deepEqual(items.map((item) => [item.field, item.expected, item.state]), [['run_build', 'run', 'empty'], ['dimension', s.projects.id, 'different']]);
    assert.match((await refusal(runner, () => budgetService(runner).draftLinkedValues({ nature: 'both' }, { manager: runner.manager }))).message, /nature/);
  });
}

runSpecs('item-linked-fill.integration.spec', [
  testCreate, testUpdate, testChangeOfType, testBulk, testLimitedPerson, testRequiredTarget, testTargetDeleted, testBudgetFileLoad, testBulkQueries, testEvaluationRoute,
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
