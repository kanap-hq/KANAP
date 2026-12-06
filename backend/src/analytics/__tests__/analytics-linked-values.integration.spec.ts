import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import { evaluateLinkedValuesOfLines } from '../linked-values';
import {
  context,
  linkValue,
  runSpecs,
  seedLine,
  seedTenant,
  services,
  setCurrentTenant,
  withRollback,
} from './analytics-test-helpers';

// Linked values of a dimension (`analytics-linked-values.service.ts`, `linked-values.ts`), against a
// real database, each test in a transaction rolled back at the end:
// - a field is filled by one dimension, never by itself, and a dimension filled by another fills
//   nothing (coded refusals); the default dimension fills and is filled like the others;
// - a value holds one linked value per field; removing a field deletes its linked values, counted
//   before; no write of the setting or of a linked value changes a budget line;
// - deleting a value or a dimension takes its linked values on both sides, counted before, and the
//   history names the changes;
// - the batch reader reads stored lines in a constant number of queries and keeps a disabled value's
//   linked values;
// - another tenant sees and reaches nothing of the two tables.
// @database-spec (the data source opens in analytics-test-helpers).

let savepoints = 0;

/** Runs a call that must be refused with the API code `code`, in its own savepoint. */
async function expectCode(runner: QueryRunner, code: string, run: () => Promise<unknown>) {
  const savepoint = `linked_sp_${(savepoints += 1)}`;
  await runner.query(`SAVEPOINT ${savepoint}`);
  try {
    await run();
  } catch (error: any) {
    await runner.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    assert.equal(error?.response?.code, code, `refused with ${code}: ${error?.message}`);
    return;
  }
  await runner.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  assert.fail(`the call should have been refused with ${code}`);
}

/** Runs a statement that the database must refuse, in its own savepoint; answers the error. */
async function expectDatabaseRefusal(runner: QueryRunner, run: () => Promise<unknown>): Promise<any> {
  const savepoint = `linked_sp_${(savepoints += 1)}`;
  await runner.query(`SAVEPOINT ${savepoint}`);
  try {
    await run();
  } catch (error) {
    await runner.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    return error;
  }
  await runner.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  assert.fail('the statement should have been refused');
}

async function linkedCount(runner: QueryRunner, tenantId: string): Promise<number> {
  const [row] = await runner.query(`SELECT count(*)::int AS n FROM analytics_linked_values WHERE tenant_id = $1`, [tenantId]);
  return Number(row.n);
}

async function lineState(runner: QueryRunner, tenantId: string, itemId: string) {
  const [line] = await runner.query(
    `SELECT row_version, updated_at, run_build FROM spend_items WHERE tenant_id = $1 AND id = $2 AND nature = ANY('{opex,capex}')`,
    [tenantId, itemId],
  );
  const values = await runner.query(
    `SELECT axis_id, category_id FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2 ORDER BY axis_id`,
    [tenantId, itemId],
  );
  return JSON.stringify({ ...line, values });
}

async function auditRows(runner: QueryRunner, tenantId: string, table: string, recordId: string) {
  return runner.query(
    `SELECT action, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND table_name = $2 AND record_id = $3 ORDER BY created_at, id`,
    [tenantId, table, recordId],
  );
}

/** A tenant with an order dimension that fills Run or build and the activity dimension. */
async function seedOrders(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const { axes, values, linked } = services(runner.manager);
  const ctx = context(runner.manager, tenantId);
  const orders = await axes.create({ code: 'orders', name: 'Ordre' }, ctx);
  const activity = await axes.create({ code: 'activity', name: 'Activité' }, ctx);
  const build = await values.create({ axis_id: activity.id, name: 'Projets' }, null, ctx);
  const run = await values.create({ axis_id: activity.id, name: 'Exploitation' }, null, ctx);
  const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, null, ctx);
  const order2 = await values.create({ axis_id: orders.id, name: 'OI-200' }, null, ctx);
  const runBuildField = await linked.addField(orders.id, { field: 'run_build' }, ctx);
  const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
  return { tenantId, ctx, axes, values, linked, orders, activity, build, run, order1, order2, runBuildField, activityField };
}

async function testDeclarationRules() {
  await withRollback(async (runner) => {
    const { ctx, axes, linked, orders, activity, runBuildField } = await seedOrders(runner, 'link-rules');
    const third = await axes.create({ code: 'third', name: 'Troisième' }, ctx);
    const [defaultAxis] = await runner.query(`SELECT id FROM analytics_axes WHERE tenant_id = $1 AND is_default`, [ctx.tenantId]);

    // Declaring the same field again answers it as it is.
    const again = await linked.addField(orders.id, { field: 'run_build' }, ctx);
    assert.equal(again.id, runBuildField.id, 'a field declared twice is the same field');

    await expectCode(runner, 'ANALYTICS_LINK_SELF', () => linked.addField(third.id, { field: 'dimension', target_axis_id: third.id }, ctx));
    // A field is filled by one dimension.
    await expectCode(runner, 'ANALYTICS_LINK_FIELD_TAKEN', () => linked.addField(third.id, { field: 'run_build' }, ctx));
    await expectCode(runner, 'ANALYTICS_LINK_FIELD_TAKEN', () => linked.addField(third.id, { field: 'dimension', target_axis_id: activity.id }, ctx));
    // No chain: a dimension filled by another fills nothing, and a filling dimension is not filled.
    await expectCode(runner, 'ANALYTICS_LINK_SOURCE_FILLED', () => linked.addField(activity.id, { field: 'dimension', target_axis_id: third.id }, ctx));
    await expectCode(runner, 'ANALYTICS_LINK_TARGET_FILLS', () => linked.addField(third.id, { field: 'dimension', target_axis_id: orders.id }, ctx));
    // The database holds the first two rules too.
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field) VALUES ($1, $2, 'run_build')`, [ctx.tenantId, third.id]));
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, 'dimension', $2)`, [ctx.tenantId, third.id]));

    // The default dimension fills a field and is filled like the others.
    const fromDefault = await linked.addField(defaultAxis.id, { field: 'dimension', target_axis_id: third.id }, ctx);
    assert.equal(fromDefault.axis_id, defaultAxis.id);
    await linked.removeField(defaultAxis.id, fromDefault.id, ctx);
    const toDefault = await linked.addField(third.id, { field: 'dimension', target_axis_id: defaultAxis.id }, ctx);
    assert.equal(toDefault.target_axis_id, defaultAxis.id);

    const { items } = await linked.listFields(ctx);
    assert.deepEqual(items.map((item) => [item.axis_name, item.field, item.target_axis_name]), [
      ['Ordre', 'run_build', null],
      ['Ordre', 'dimension', 'Activité'],
      ['Troisième', 'dimension', null],
    ]);
  });
}

async function testOneLinkedValuePerField() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, values, linked, activity, run, build, order1, runBuildField, activityField } = await seedOrders(runner, 'link-one');
    const empty = await linked.valueLinks(order1.id, ctx);
    assert.deepEqual(empty.items.map((item) => [item.field, item.run_build, item.target_category_id]), [
      ['run_build', null, null],
      ['dimension', null, null],
    ], 'one row per field, none set');

    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'build' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: run.id }, ctx);
    const set = await linked.setValueLink(order1.id, activityField.id, { target_category_id: build.id }, ctx);
    assert.deepEqual(set.items.map((item) => [item.run_build, item.target_category_name]), [['build', null], [null, 'Projets']]);
    assert.equal(await linkedCount(runner, tenantId), 2, 'one linked value per value and field');

    // A value of another dimension is refused, and so is a value of the dimension itself.
    await assert.rejects(linked.setValueLink(order1.id, activityField.id, { target_category_id: order1.id }, ctx), /Choose a value of the Activité dimension/);

    // The list of the dimension's values carries them.
    const list = await values.listWithUsage({ axis_id: order1.axis_id }, ctx);
    const listed = list.items.find((item: any) => item.id === order1.id) as any;
    assert.deepEqual(listed.linked_values.map((item: any) => item.target_category_name ?? item.run_build), ['build', 'Projets']);

    const cleared = await linked.clearValueLink(order1.id, runBuildField.id, ctx);
    assert.equal(cleared.items[0].run_build, null, 'cleared: no linked value');
    assert.equal(await linkedCount(runner, tenantId), 1);

    // The history of the value names the changes, never an id.
    const rows = await auditRows(runner, tenantId, 'analytics_categories', order1.id);
    const updates = rows.filter((row: any) => row.action === 'update');
    assert.equal(updates.length, 5, 'one history row per change');
    assert.deepEqual(updates[3].after_json, { axis_id: order1.axis_id, run_build: 'build', linked_values: ['Activité: Projets'] });
    assert.deepEqual(updates[4].after_json.run_build, null);
    void activity;
  });
}

async function testRemovingAFieldDeletesItsLinkedValues() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, linked, orders, run, order1, order2, activityField } = await seedOrders(runner, 'link-remove');
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: run.id }, ctx);
    await linked.setValueLink(order2.id, activityField.id, { target_category_id: run.id }, ctx);
    assert.deepEqual(await linked.removalCheck(orders.id, activityField.id, ctx), { linked_values: 2 }, 'counted before');
    assert.deepEqual(await linked.removeField(orders.id, activityField.id, ctx), { linked_values: 2 });
    assert.equal(await linkedCount(runner, tenantId), 0);

    const dimension = (await auditRows(runner, tenantId, 'analytics_axes', orders.id)).filter((row: any) => row.action === 'update');
    const last = dimension[dimension.length - 1];
    assert.deepEqual([last.before_json, last.after_json], [
      { linked_run_build: true, linked_dimensions: ['Activité'] },
      { linked_run_build: true, linked_dimensions: [] },
    ]);
    const value = (await auditRows(runner, tenantId, 'analytics_categories', order2.id)).filter((row: any) => row.action === 'update');
    assert.deepEqual(value[value.length - 1].after_json.linked_values, [], 'the value history says it lost its linked value');
  });
}

async function testSettingWritesNeverChangeALine() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, linked, orders, activity, build, order1, runBuildField, activityField } = await seedOrders(runner, 'link-lines');
    const line = await seedLine(runner, 'opex', tenantId);
    await runner.query(`UPDATE spend_items SET run_build = 'run' WHERE tenant_id = $1 AND id = $2 AND nature = 'opex'`, [tenantId, line]);
    await linkValue(runner, 'opex', tenantId, line, orders.id, order1.id);
    const before = await lineState(runner, tenantId, line);

    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'build' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: build.id }, ctx);
    await linked.clearValueLink(order1.id, runBuildField.id, ctx);
    await linked.removeField(orders.id, activityField.id, ctx);
    await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
    assert.equal(await lineState(runner, tenantId, line), before, 'the line is untouched');
  });
}

async function testDeletesTakeLinkedValuesOnBothSides() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, axes, values, linked, orders, activity, run, build, order1, order2, runBuildField, activityField } =
      await seedOrders(runner, 'link-delete');
    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: run.id }, ctx);
    await linked.setValueLink(order2.id, activityField.id, { target_category_id: build.id }, ctx);
    const line = await seedLine(runner, 'opex', tenantId);
    await linkValue(runner, 'opex', tenantId, line, orders.id, order1.id);

    // Counted before: a carrying value (2) and a target value (1).
    assert.equal((await values.deleteCheck([order1.id], ctx)).linked_values, 2);
    assert.equal((await values.deleteCheck([run.id], ctx)).linked_values, 1);
    assert.equal((await axes.get(activity.id, ctx)).linked_value_count, 2);
    assert.equal((await axes.get(orders.id, ctx)).linked_value_count, 3);

    // A target value deleted: the value that pointed to it loses that linked value, and its history says so.
    await values.delete(run.id, null, ctx);
    assert.deepEqual((await linked.valueLinks(order1.id, ctx)).items.map((item) => item.run_build ?? item.target_category_id), ['run', null]);
    const history = (await auditRows(runner, tenantId, 'analytics_categories', order1.id)).filter((row: any) => row.action === 'update');
    assert.deepEqual(history[history.length - 1].after_json.linked_values, []);

    // A carrying value in use, forced: its linked values go with it.
    await values.delete(order1.id, null, ctx, { force: true });
    assert.equal(await linkedCount(runner, tenantId), 1, 'only OI-200 → Projets is left');

    // The target dimension, forced: the field that filled it and its last linked value go.
    await axes.delete(activity.id, ctx, { force: true });
    assert.equal(await linkedCount(runner, tenantId), 0);
    assert.deepEqual((await linked.listFields(ctx)).items.map((item) => item.field), ['run_build']);
    const dimension = (await auditRows(runner, tenantId, 'analytics_axes', orders.id)).filter((row: any) => row.action === 'update');
    assert.deepEqual(dimension[dimension.length - 1].after_json, { linked_run_build: true, linked_dimensions: [] });

    // The filling dimension, not forced once it has no value: its fields go with it.
    await values.delete(order2.id, null, ctx);
    await axes.delete(orders.id, ctx);
    assert.deepEqual((await linked.listFields(ctx)).items, []);
  });
}

async function testBatchReader() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, values, linked, orders, activity, run, order1, order2, runBuildField, activityField } = await seedOrders(runner, 'link-batch');
    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'build' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: run.id }, ctx);
    await linked.setValueLink(order2.id, runBuildField.id, { run_build: 'run' }, ctx);
    // OI-100 is disabled: lines that hold it keep its linked values.
    await values.update(order1.id, { status: 'disabled' }, null, ctx);

    const lines: string[] = [];
    for (const kind of ['opex', 'capex', 'opex'] as const) lines.push(await seedLine(runner, kind, tenantId));
    await linkValue(runner, 'opex', tenantId, lines[0], orders.id, order1.id);
    await linkValue(runner, 'opex', tenantId, lines[0], activity.id, run.id);
    await runner.query(`UPDATE spend_items SET run_build = 'run' WHERE tenant_id = $1 AND id = $2 AND nature = 'opex'`, [tenantId, lines[0]]);
    await linkValue(runner, 'capex', tenantId, lines[1], orders.id, order2.id);

    // A constant number of queries, whatever the number of lines.
    const counted = (count: { n: number }) => new Proxy(runner.manager, {
      get(target, key, receiver) {
        if (key === 'query') return (...args: any[]) => { count.n += 1; return (target.query as any)(...args); };
        return Reflect.get(target, key, receiver);
      },
    });
    const one = { n: 0 };
    await evaluateLinkedValuesOfLines(counted(one), tenantId, [lines[0]]);
    const three = { n: 0 };
    const result = await evaluateLinkedValuesOfLines(counted(three), tenantId, lines);
    assert.equal(three.n, one.n, 'the same queries for one line and for three');

    assert.deepEqual(result.get(lines[0])!.map((entry) => [entry.field, entry.source_category_name, entry.expected_name ?? entry.expected, entry.state]), [
      ['run_build', 'OI-100', 'build', 'different'],
      ['dimension', 'OI-100', 'Exploitation', 'match'],
    ]);
    assert.deepEqual(result.get(lines[1])!.map((entry) => [entry.field, entry.expected, entry.actual, entry.state]), [
      ['run_build', 'run', null, 'empty'],
    ]);
    assert.deepEqual(result.get(lines[2]), [], 'a line with no value expects nothing');
  });
}

async function testTenantIsolation() {
  await withRollback(async (runner) => {
    const a = await seedOrders(runner, 'link-iso-a');
    await a.linked.setValueLink(a.order1.id, a.runBuildField.id, { run_build: 'run' }, a.ctx);
    const tenantB = await seedTenant(runner, 'link-iso-b');
    const { axes, values, linked } = services(runner.manager);
    const ctxB = context(runner.manager, tenantB);
    const own = await axes.create({ code: 'own', name: 'Own' }, ctxB);
    const ownValue = await values.create({ axis_id: own.id, name: 'Mine' }, null, ctxB);

    // Nothing of A is seen, even without a tenant predicate.
    const [seen] = await runner.query(
      `SELECT (SELECT count(*) FROM analytics_linked_fields)::int AS fields, (SELECT count(*) FROM analytics_linked_values)::int AS links`,
    );
    assert.deepEqual(seen, { fields: 0, links: 0 });
    assert.deepEqual((await linked.listFields(ctxB)).items, []);
    await assert.rejects(linked.addField(a.orders.id, { field: 'run_build' }, ctxB), /Dimension not found/);
    await assert.rejects(linked.setValueLink(a.order1.id, a.runBuildField.id, { run_build: 'build' }, ctxB), /Analytics value not found/);
    // Neither a row of A nor a row of B that names A's records can be written.
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field) VALUES ($1, $2, 'run_build')`, [a.tenantId, a.activity.id]));
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, 'dimension', $3)`, [tenantB, own.id, a.activity.id]));
    const field = await linked.addField(own.id, { field: 'run_build' }, ctxB);
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, category_id, run_build) VALUES ($1, $2, $3, $4, 'run')`,
      [tenantB, field.id, a.orders.id, a.order2.id]));
    await linked.setValueLink(ownValue.id, field.id, { run_build: 'build' }, ctxB);

    // A's rows are as they were.
    await setCurrentTenant(runner, a.tenantId);
    assert.equal(await linkedCount(runner, a.tenantId), 1);
    assert.equal((await a.linked.valueLinks(a.order1.id, a.ctx)).items[0].run_build, 'run');
  });
}

runSpecs('analytics-linked-values.integration.spec', [
  testDeclarationRules,
  testOneLinkedValuePerField,
  testRemovingAFieldDeletesItsLinkedValues,
  testSettingWritesNeverChangeALine,
  testDeletesTakeLinkedValuesOnBothSides,
  testBatchReader,
  testTenantIsolation,
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
