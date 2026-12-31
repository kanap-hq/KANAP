import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import { RecordHistoryService } from '../../audit/record-history.service';
import { evaluateLinkedValuesOfLines, loadLinkedValuesCatalog } from '../linked-values';
import {
  context,
  linkValue,
  runSpecs,
  seedAxis,
  seedLine,
  seedTenant,
  services,
  setCurrentTenant,
  withRollback,
} from './analytics-test-helpers';

// Linked values of a dimension (`analytics-linked-values.service.ts`, `linked-values.ts`), against a
// real database, each test in a transaction rolled back at the end:
// - a field is filled by one dimension, never by itself, and a dimension filled by another fills
//   nothing (coded refusals, ids in any case); the former default dimension fills and is filled
//   like the others;
// - a value holds one linked value per field, of its field's kind (the database holds it too), to
//   an active target value; removing a field deletes its linked values, counted before; no write of
//   the setting or of a linked value changes a budget line;
// - the catalog reads the states and types of the targets;
// - deleting a value or a dimension takes its linked values on both sides, counted before, and the
//   history names the changes;
// - the batch reader reads stored lines in three queries per slice of 1 000 and keeps a disabled
//   value's linked values;
// - another tenant sees and reaches nothing of the two tables, and the policy alone refuses its rows.
// @database-spec (the data source opens in analytics-test-helpers).

let savepoints = 0;

/** Runs a call that must be refused with the API code `code`, in its own savepoint; answers the refusal's body. */
async function expectCode(runner: QueryRunner, code: string, run: () => Promise<unknown>): Promise<any> {
  const savepoint = `linked_sp_${(savepoints += 1)}`;
  await runner.query(`SAVEPOINT ${savepoint}`);
  try {
    await run();
  } catch (error: any) {
    await runner.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    assert.equal(error?.response?.code, code, `refused with ${code}: ${error?.message}`);
    return error.response;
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
    const fourth = await axes.create({ code: 'fourth', name: 'Quatrième' }, ctx);
    // The former default dimension, now an ordinary one.
    const defaultAxis = { id: await seedAxis(runner, ctx.tenantId, 'cost_pool', 'Nature de coût', { sort_order: 0 }) };

    // Declaring the same field again answers it as it is.
    const again = await linked.addField(orders.id, { field: 'run_build' }, ctx);
    assert.equal(again.id, runBuildField.id, 'a field declared twice is the same field');

    await expectCode(runner, 'ANALYTICS_LINK_SELF', () => linked.addField(third.id, { field: 'dimension', target_axis_id: third.id }, ctx));
    // A field is filled by one dimension, named in the refusal.
    const taken = await expectCode(runner, 'ANALYTICS_LINK_FIELD_TAKEN', () => linked.addField(third.id, { field: 'run_build' }, ctx));
    assert.deepEqual(taken.params, { dimension: 'Ordre' });
    await expectCode(runner, 'ANALYTICS_LINK_FIELD_TAKEN', () => linked.addField(third.id, { field: 'dimension', target_axis_id: activity.id }, ctx));
    // No chain: a dimension filled by another fills nothing (another dimension or Run or build), and
    // a filling dimension is not filled.
    await expectCode(runner, 'ANALYTICS_LINK_SOURCE_FILLED', () => linked.addField(activity.id, { field: 'dimension', target_axis_id: third.id }, ctx));
    await linked.removeField(orders.id, runBuildField.id, ctx);
    await expectCode(runner, 'ANALYTICS_LINK_SOURCE_FILLED', () => linked.addField(activity.id, { field: 'run_build' }, ctx));
    await linked.addField(orders.id, { field: 'run_build' }, ctx);
    await expectCode(runner, 'ANALYTICS_LINK_TARGET_FILLS', () => linked.addField(third.id, { field: 'dimension', target_axis_id: orders.id }, ctx));
    // The database holds the first two rules too.
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field) VALUES ($1, $2, 'run_build')`, [ctx.tenantId, third.id]));
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, 'dimension', $2)`, [ctx.tenantId, third.id]));

    // The former default dimension fills a field and is filled like the others; a refusal names it.
    const fromDefault = await linked.addField(defaultAxis.id, { field: 'dimension', target_axis_id: third.id }, ctx);
    assert.equal(fromDefault.axis_id, defaultAxis.id);
    const byDefault = await expectCode(runner, 'ANALYTICS_LINK_FIELD_TAKEN', () =>
      linked.addField(fourth.id, { field: 'dimension', target_axis_id: third.id }, ctx));
    assert.equal(byDefault.variant, undefined, 'no refusal has a variant');
    assert.deepEqual(byDefault.params, { dimension: 'Nature de coût' });
    await linked.removeField(defaultAxis.id, fromDefault.id, ctx);
    const toDefault = await linked.addField(third.id, { field: 'dimension', target_axis_id: defaultAxis.id }, ctx);
    assert.equal(toDefault.target_axis_id, defaultAxis.id);

    const { items } = await linked.listFields(ctx);
    assert.deepEqual(items.map((item) => [item.axis_name, item.field, item.target_axis_name]), [
      ['Ordre', 'run_build', null],
      ['Ordre', 'dimension', 'Activité'],
      ['Troisième', 'dimension', 'Nature de coût'],
    ]);
  });
}

async function testUpperCaseIds() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, axes, linked, orders, activity, build, order1, runBuildField, activityField } = await seedOrders(runner, 'link-case');
    const third = await axes.create({ code: 'third', name: 'Troisième' }, ctx);
    const up = (id: string) => id.toUpperCase();
    // The rules see the ids whatever their case.
    await expectCode(runner, 'ANALYTICS_LINK_SOURCE_FILLED', () => linked.addField(up(activity.id), { field: 'dimension', target_axis_id: third.id }, ctx));
    await expectCode(runner, 'ANALYTICS_LINK_TARGET_FILLS', () => linked.addField(third.id, { field: 'dimension', target_axis_id: up(orders.id) }, ctx));
    await expectCode(runner, 'ANALYTICS_LINK_FIELD_TAKEN', () => linked.addField(third.id, { field: 'dimension', target_axis_id: up(activity.id) }, ctx));
    await expectCode(runner, 'ANALYTICS_LINK_SELF', () => linked.addField(up(third.id), { field: 'dimension', target_axis_id: third.id }, ctx));

    // The value routes accept them too.
    await linked.setValueLink(up(order1.id), up(runBuildField.id), { run_build: 'run' }, ctx);
    await linked.setValueLink(up(order1.id), up(activityField.id), { target_category_id: up(build.id) }, ctx);
    assert.deepEqual((await linked.valueLinks(up(order1.id), ctx)).items.map((item) => item.run_build ?? item.target_category_id), ['run', build.id]);
    await linked.clearValueLink(up(order1.id), up(runBuildField.id), ctx);
    assert.deepEqual(await linked.removalCheck(up(orders.id), up(activityField.id), ctx), { linked_values: 1 });

    // A removal with upper-case ids writes the dimension's history.
    const before = (await auditRows(runner, tenantId, 'analytics_axes', orders.id)).length;
    assert.deepEqual(await linked.removeField(up(orders.id), up(activityField.id), ctx), { linked_values: 1 });
    const rows = await auditRows(runner, tenantId, 'analytics_axes', orders.id);
    assert.equal(rows.length, before + 1, 'one history row for the removal');
    assert.deepEqual(rows[rows.length - 1].after_json, { linked_dimensions: null });
  });
}

async function testOneLinkedValuePerField() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, values, linked, orders, activity, run, build, order1, order2, runBuildField, activityField } = await seedOrders(runner, 'link-one');
    const empty = await linked.valueLinks(order1.id, ctx);
    assert.deepEqual(empty.items.map((item) => [item.field, item.run_build, item.target_category_id, item.target_category_active]), [
      ['run_build', null, null, null],
      ['dimension', null, null, null],
    ], 'one row per field, none set');

    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'build' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: run.id }, ctx);
    const set = await linked.setValueLink(order1.id, activityField.id, { target_category_id: build.id }, ctx);
    assert.deepEqual(set.items.map((item) => [item.run_build, item.target_category_name, item.target_category_active]), [
      ['build', null, null],
      [null, 'Projets', true],
    ]);
    assert.equal(await linkedCount(runner, tenantId), 2, 'one linked value per value and field');

    // A value of another dimension is refused, and so is a value of the dimension itself.
    await assert.rejects(linked.setValueLink(order1.id, activityField.id, { target_category_id: order1.id }, ctx), /Choose a value of the Activité dimension/);
    // The database refuses a linked value of the other kind than its field, whoever writes.
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, run_build) VALUES ($1, $2, $3, 'dimension', $4, 'run')`,
      [tenantId, activityField.id, orders.id, order2.id]));
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, run_build) VALUES ($1, $2, $3, 'run_build', $4, 'run')`,
      [tenantId, activityField.id, orders.id, order2.id]));
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, target_axis_id, target_category_id)
       VALUES ($1, $2, $3, 'run_build', $4, $5, $6)`,
      [tenantId, runBuildField.id, orders.id, order2.id, activity.id, run.id]));

    // The list of the dimension's values carries them.
    const list = await values.listWithUsage({ axis_id: order1.axis_id }, ctx);
    const listed = list.items.find((item: any) => item.id === order1.id) as any;
    assert.deepEqual(listed.linked_values.map((item: any) => [item.target_category_name ?? item.run_build, item.target_category_active]), [
      ['build', null],
      ['Projets', true],
    ]);

    const cleared = await linked.clearValueLink(order1.id, runBuildField.id, ctx);
    assert.equal(cleared.items[0].run_build, null, 'cleared: no linked value');
    assert.equal(await linkedCount(runner, tenantId), 1);

    // The history of the value: one row per change, by ids the history names.
    const rows = await auditRows(runner, tenantId, 'analytics_categories', order1.id);
    const updates = rows.filter((row: any) => row.action === 'update');
    assert.equal(updates.length, 5, 'one history row per change');
    assert.deepEqual(updates[3].after_json, { axis_id: order1.axis_id, run_build: 'build', analytics_values: { [activity.id]: build.id } });
    assert.deepEqual(updates[4].after_json.run_build, null);

    // As the history page presents it: the dimension and the value by name, on the value's page and
    // on its dimension's.
    const page = (table: string, id: string) => new RecordHistoryService().list(
      { tenantId, userId: randomUUID(), isAdmin: true, permissions: {}, manager: runner.manager } as any, table, id);
    for (const [table, id] of [['analytics_categories', order1.id], ['analytics_axes', orders.id]]) {
      const items = (await page(table, id)).items;
      const item: any = items.find((entry: any) => entry.changes.some((change: any) => change.field === 'dimension' && change.after === 'Projets'));
      assert.ok(item, `${table}: the linked value is named`);
      const change = item.changes.find((entry: any) => entry.field === 'dimension');
      assert.equal(change.dimension, 'Activité');
      assert.equal(change.before, 'Exploitation');
      // On the dimension's page, the row is a child row named by the value that carries it.
      if (table === 'analytics_axes') assert.deepEqual(item.subject, { kind: 'value', label: 'OI-100' });
    }
    // Its Run or build linked value too.
    const runBuildItem = (await page('analytics_axes', orders.id)).items.find((entry: any) =>
      entry.changes.some((change: any) => change.field === 'run_build'));
    assert.deepEqual(runBuildItem?.subject, { kind: 'value', label: 'OI-100' });
  });
}

async function testInactiveTargetValue() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, values, linked, run, build, order1, order2, activityField } = await seedOrders(runner, 'link-inactive');
    const ended = await values.create({ axis_id: run.axis_id, name: 'Ancienne' }, null, ctx);
    const ending = await values.create({ axis_id: run.axis_id, name: 'Bientôt finie' }, null, ctx);
    await values.update(run.id, { status: 'disabled' }, null, ctx);
    // An end of validity passed before the hourly status sync: the status still says enabled.
    await runner.query(`UPDATE analytics_categories SET disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [tenantId, ended.id]);
    await runner.query(`UPDATE analytics_categories SET disabled_at = now() + interval '30 days' WHERE tenant_id = $1 AND id = $2`, [tenantId, ending.id]);

    for (const target of [run, ended]) {
      const refusal = await expectCode(runner, 'ANALYTICS_LINK_VALUE_INACTIVE', () =>
        linked.setValueLink(order1.id, activityField.id, { target_category_id: target.id }, ctx));
      assert.equal(refusal.field, 'target_category_id');
    }
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: ending.id }, ctx);

    // A linked value set while active stays when its target is disabled later, shown inactive.
    await linked.setValueLink(order2.id, activityField.id, { target_category_id: build.id }, ctx);
    await values.update(build.id, { status: 'disabled' }, null, ctx);
    assert.equal((await linked.valueLinks(order2.id, ctx)).items[1].target_category_active, false);
    assert.equal((await linked.valueLinks(order1.id, ctx)).items[1].target_category_active, true);
    const list = await values.listWithUsage({ axis_id: order2.axis_id }, ctx);
    assert.equal((list.items.find((item: any) => item.id === order2.id) as any).linked_values[1].target_category_active, false);
  });
}

async function testCatalogReadsStatesAndTypes() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, values, linked, orders, activity, activityField } = await seedOrders(runner, 'link-catalog');
    // One order per state of its linked value, set while active, changed afterwards in the table.
    const cases = ['disabled', 'ended', 'ending', 'capex only', 'plain'];
    const ids = new Map<string, { order: string; target: string }>();
    for (const name of cases) {
      const target = await values.create({ axis_id: activity.id, name: `Cible ${name}` }, null, ctx);
      const order = await values.create({ axis_id: orders.id, name: `Ordre ${name}` }, null, ctx);
      await linked.setValueLink(order.id, activityField.id, { target_category_id: target.id }, ctx);
      ids.set(name, { order: order.id, target: target.id });
    }
    const set = (sql: string, name: string) => runner.query(`UPDATE analytics_categories SET ${sql} WHERE tenant_id = $1 AND id = $2`, [tenantId, ids.get(name)!.target]);
    await set(`status = 'disabled'`, 'disabled');
    await set(`disabled_at = now() - interval '1 day'`, 'ended');
    await set(`disabled_at = now() + interval '30 days'`, 'ending');
    await set(`applies_to = 'capex'`, 'capex only');
    await runner.query(`UPDATE analytics_axes SET applies_to = 'capex' WHERE tenant_id = $1 AND id = $2`, [tenantId, activity.id]);

    const read = async () => {
      const catalog = await loadLinkedValuesCatalog(runner.manager, tenantId);
      const field = catalog.fields.find((entry) => entry.id === activityField.id)!;
      const byName = new Map(catalog.values.filter((entry) => entry.field_id === activityField.id)
        .map((entry) => [entry.category_name.replace('Ordre ', ''), entry]));
      return { field, byName };
    };
    let { field, byName } = await read();
    assert.deepEqual([field.target_axis_applies_to, field.target_axis_active], ['capex', true]);
    assert.deepEqual(cases.map((name) => byName.get(name)!.target_category_active), [false, false, true, true, true]);
    assert.deepEqual(cases.map((name) => byName.get(name)!.target_category_applies_to), [null, null, null, 'capex', null]);

    await runner.query(`UPDATE analytics_axes SET disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [tenantId, activity.id]);
    ({ field } = await read());
    assert.equal(field.target_axis_active, false, 'a target dimension past its end of validity');
  });
}

/**
 * The line types a linked value is never proposed to, among those that can hold its value, as the
 * value's page reads them: none when both apply, the type the target value or its dimension excludes,
 * every type the value can hold when none is left; null for Run or build and without a linked value.
 */
async function testValueLinksNameTheLineTypesNotProposedTo() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, values, linked, orders, activity, build, order1, order2, runBuildField, activityField } = await seedOrders(runner, 'link-types');
    const notProposed = async (valueId: string) => {
      const rows = (await linked.valueLinks(valueId, ctx)).items;
      return Object.fromEntries(rows.map((row) => [row.field_id === runBuildField.id ? 'run_build' : 'activity', row.not_proposed_to]));
    };
    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: build.id }, ctx);
    assert.deepEqual(await notProposed(order1.id), { run_build: null, activity: [] });
    assert.deepEqual(await notProposed(order2.id), { run_build: null, activity: null }, 'no linked value set');

    const capex = await values.create({ axis_id: activity.id, name: 'Projets CAPEX', applies_to: 'capex' }, null, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: capex.id }, ctx);
    assert.deepEqual((await notProposed(order1.id)).activity, ['opex'], 'a CAPEX-only linked value');
    // A value for OPEX lines only: its linked value goes nowhere.
    await runner.query(`UPDATE analytics_categories SET applies_to = 'opex' WHERE tenant_id = $1 AND id = $2`, [tenantId, order1.id]);
    assert.deepEqual((await notProposed(order1.id)).activity, ['opex']);
    // A value for CAPEX lines only: proposed wherever it goes.
    await runner.query(`UPDATE analytics_categories SET applies_to = 'capex' WHERE tenant_id = $1 AND id = $2`, [tenantId, order1.id]);
    assert.deepEqual((await notProposed(order1.id)).activity, []);
    // The target dimension is for OPEX lines only: a CAPEX value's linked value is never proposed.
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: build.id }, ctx);
    await runner.query(`UPDATE analytics_axes SET applies_to = 'opex' WHERE tenant_id = $1 AND id = $2`, [tenantId, activity.id]);
    assert.deepEqual((await notProposed(order1.id)).activity, ['capex']);
    // The filling dimension is for OPEX lines only: only OPEX lines hold its values.
    await runner.query(`UPDATE analytics_categories SET applies_to = NULL WHERE tenant_id = $1 AND id = $2`, [tenantId, order1.id]);
    await runner.query(`UPDATE analytics_axes SET applies_to = 'capex' WHERE tenant_id = $1 AND id = $2`, [tenantId, activity.id]);
    await runner.query(`UPDATE analytics_axes SET applies_to = 'opex' WHERE tenant_id = $1 AND id = $2`, [tenantId, orders.id]);
    assert.deepEqual((await notProposed(order1.id)).activity, ['opex']);
  });
}

async function testRemovingAFieldDeletesItsLinkedValues() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, linked, orders, activity, run, order1, order2, activityField } = await seedOrders(runner, 'link-remove');
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: run.id }, ctx);
    await linked.setValueLink(order2.id, activityField.id, { target_category_id: run.id }, ctx);
    assert.deepEqual(await linked.removalCheck(orders.id, activityField.id, ctx), { linked_values: 2 }, 'counted before');
    assert.deepEqual(await linked.removeField(orders.id, activityField.id, ctx), { linked_values: 2 });
    assert.equal(await linkedCount(runner, tenantId), 0);

    const dimension = (await auditRows(runner, tenantId, 'analytics_axes', orders.id)).filter((row: any) => row.action === 'update');
    const last = dimension[dimension.length - 1];
    assert.deepEqual([last.before_json, last.after_json], [{ linked_dimensions: activity.id }, { linked_dimensions: null }]);
    const value = (await auditRows(runner, tenantId, 'analytics_categories', order2.id)).filter((row: any) => row.action === 'update');
    assert.deepEqual(value[value.length - 1].after_json.analytics_values, {}, 'the value history says it lost its linked value');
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

async function testConcurrentTargetDeletesAreAttributedOnce() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, axes, values, linked, orders, activity, run, order1, activityField } =
      await seedOrders(runner, 'link-overlap');
    const other = await axes.create({ code: 'other', name: 'Autre' }, ctx);
    const second = await values.create({ axis_id: other.id, name: 'Deux' }, null, ctx);
    const field = await linked.addField(orders.id, { field: 'dimension', target_axis_id: other.id }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: run.id }, ctx);
    await linked.setValueLink(order1.id, field.id, { target_category_id: second.id }, ctx);

    // Reproduce a second deletion becoming visible between the two history reads.
    const query = runner.query.bind(runner);
    let valueRemoved = false;
    let fieldRemoved = false;
    runner.query = (async (sql: string, ...args: any[]) => {
      if (!valueRemoved && /^DELETE FROM analytics_categories /.test(sql)) {
        valueRemoved = true;
        await values.delete(second.id, null, ctx);
      }
      if (!fieldRemoved && /^DELETE FROM analytics_axes /.test(sql)) {
        fieldRemoved = true;
        await axes.delete(other.id, ctx);
      }
      return (query as any)(sql, ...args);
    }) as typeof runner.query;
    try { await axes.delete(activity.id, ctx, { force: true }); }
    finally { runner.query = query; }
    assert.ok(valueRemoved && fieldRemoved);
    const fields = await auditRows(runner, tenantId, 'analytics_axes', orders.id);
    const links = await auditRows(runner, tenantId, 'analytics_categories', order1.id);
    for (const id of [other.id, activity.id]) {
      assert.equal(fields.filter((row: any) => row.before_json?.linked_dimensions === id).length, 1);
      assert.equal(links.filter((row: any) =>
        row.before_json?.analytics_values?.[id] && !row.after_json?.analytics_values?.[id]).length, 1);
    }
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
    const source = await values.get(order1.id, ctx);
    const target = await values.get(run.id, ctx);
    assert.deepEqual([source.linked_value_count, source.linked_from_count], [2, 0]);
    assert.deepEqual([target.linked_value_count, target.linked_from_count], [0, 1]);
    assert.equal((await values.deleteCheck([order1.id], ctx)).linked_values, 2);
    assert.equal((await values.deleteCheck([run.id], ctx)).linked_values, 1);
    assert.equal((await axes.get(activity.id, ctx)).linked_value_count, 2);
    assert.equal((await axes.get(orders.id, ctx)).linked_value_count, 3);

    // A target value deleted: the value that pointed to it loses that linked value, and its history says so.
    await values.delete(run.id, null, ctx);
    assert.deepEqual((await linked.valueLinks(order1.id, ctx)).items.map((item) => item.run_build ?? item.target_category_id), ['run', null]);
    const history = (await auditRows(runner, tenantId, 'analytics_categories', order1.id)).filter((row: any) => row.action === 'update');
    assert.deepEqual(history[history.length - 1].after_json.analytics_values, {});
    // On the history page, the deleted value reads as one, never as an empty change.
    const page = async (table: string, id: string) => (await new RecordHistoryService().list(
      { tenantId, userId: randomUUID(), isAdmin: true, permissions: {}, manager: runner.manager } as any, table, id,
    )).items.flatMap((item: any) => item.changes).filter((change: any) => change.field === 'dimension');
    const deletedValue = { hidden: true, kind: 'analytics_category', deleted: true };
    const lost = await page('analytics_categories', order1.id);
    assert.deepEqual(lost.map((change: any) => [change.dimension, change.before ?? null, change.after ?? null]), [
      // Newest first: its removal, then its setting.
      ['Activité', deletedValue, null],
      ['Activité', null, deletedValue],
    ]);

    // A carrying value in use, forced: its linked values go with it.
    await values.delete(order1.id, null, ctx, { force: true });
    assert.equal(await linkedCount(runner, tenantId), 1, 'only OI-200 → Projets is left');

    // The target dimension, forced: the field that filled it and its last linked value go.
    await axes.delete(activity.id, ctx, { force: true });
    assert.equal(await linkedCount(runner, tenantId), 0);
    assert.deepEqual((await linked.listFields(ctx)).items.map((item) => item.field), ['run_build']);
    const dimension = (await auditRows(runner, tenantId, 'analytics_axes', orders.id)).filter((row: any) => row.action === 'update');
    assert.deepEqual(dimension[dimension.length - 1].before_json, { linked_dimensions: activity.id });
    assert.equal(dimension.filter((row: any) => row.before_json?.linked_dimensions === activity.id).length, 1, 'written once');
    // The deleted target dimension and its values read as deleted references.
    const deletedDimension = { hidden: true, kind: 'analytics_axis', deleted: true };
    assert.deepEqual((await page('analytics_categories', order2.id)).map((change: any) => [change.dimension, change.before ?? null, change.after ?? null]), [
      [deletedDimension, deletedValue, null],
      [deletedDimension, null, deletedValue],
    ]);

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

    // Three queries per slice of 1 000 lines, whatever the number of lines in it.
    const counted = (count: { n: number }) => new Proxy(runner.manager, {
      get(target, key, receiver) {
        if (key === 'query') return (...args: any[]) => { count.n += 1; return (target.query as any)(...args); };
        return Reflect.get(target, key, receiver);
      },
    });
    const one = { n: 0 };
    await evaluateLinkedValuesOfLines(counted(one), tenantId, [lines[0]]);
    const three = { n: 0 };
    const result = await evaluateLinkedValuesOfLines(counted(three), tenantId, [...lines, 'not-an-id']);
    assert.deepEqual([one.n, three.n], [3, 3], 'three queries for one line and for three; an id that is not one is left out');
    // 1 000 unknown ids fill the first slice (no line: one query), the line comes in the second.
    const sliced = { n: 0 };
    const unknown = Array.from({ length: 1000 }, () => randomUUID());
    const second = await evaluateLinkedValuesOfLines(counted(sliced), tenantId, [...unknown, lines[1]]);
    assert.equal(sliced.n, 4);
    assert.deepEqual(Array.from(second.keys()), [lines[1]]);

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

/** Runs a statement that must hit the row level security policy alone (SQLSTATE 42501). */
async function expectPolicyRefusal(runner: QueryRunner, sql: string, params: unknown[]) {
  const error = await expectDatabaseRefusal(runner, () => runner.query(sql, params));
  assert.equal(error?.code, '42501', `refused by the policy: ${error?.message}`);
}

async function testTenantIsolation() {
  await withRollback(async (runner) => {
    const a = await seedOrders(runner, 'link-iso-a');
    await a.linked.setValueLink(a.order1.id, a.runBuildField.id, { run_build: 'run' }, a.ctx);
    const free = await a.axes.create({ code: 'free', name: 'Libre' }, a.ctx);
    const aim = await a.axes.create({ code: 'aim', name: 'Cible' }, a.ctx);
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

    // A row of A that nothing else refuses is refused by the policy, on each table.
    const fieldOfA = [`INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, 'dimension', $3)`,
      [a.tenantId, free.id, aim.id]] as const;
    const valueOfA = [`INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, run_build) VALUES ($1, $2, $3, 'run_build', $4, 'build')`,
      [a.tenantId, a.runBuildField.id, a.orders.id, a.order2.id]] as const;
    await expectPolicyRefusal(runner, fieldOfA[0], [...fieldOfA[1]]);
    await expectPolicyRefusal(runner, valueOfA[0], [...valueOfA[1]]);
    // A row of B that names A's records is refused by the composite keys.
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_fields (tenant_id, axis_id, field, target_axis_id) VALUES ($1, $2, 'dimension', $3)`, [tenantB, own.id, a.activity.id]));
    const field = await linked.addField(own.id, { field: 'run_build' }, ctxB);
    await expectDatabaseRefusal(runner, () => runner.query(
      `INSERT INTO analytics_linked_values (tenant_id, field_id, axis_id, field, category_id, run_build) VALUES ($1, $2, $3, 'run_build', $4, 'run')`,
      [tenantB, field.id, a.orders.id, a.order2.id]));
    await linked.setValueLink(ownValue.id, field.id, { run_build: 'build' }, ctxB);

    // A's rows are as they were, and the two rows refused above are valid in A.
    await setCurrentTenant(runner, a.tenantId);
    assert.equal(await linkedCount(runner, a.tenantId), 1);
    assert.equal((await a.linked.valueLinks(a.order1.id, a.ctx)).items[0].run_build, 'run');
    await runner.query(fieldOfA[0], [...fieldOfA[1]]);
    await runner.query(valueOfA[0], [...valueOfA[1]]);
    assert.equal(await linkedCount(runner, a.tenantId), 2);
  });
}

runSpecs('analytics-linked-values.integration.spec', [
  testDeclarationRules,
  testUpperCaseIds,
  testOneLinkedValuePerField,
  testInactiveTargetValue,
  testCatalogReadsStatesAndTypes,
  testValueLinksNameTheLineTypesNotProposedTo,
  testRemovingAFieldDeletesItsLinkedValues,
  testSettingWritesNeverChangeALine,
  testDeletesTakeLinkedValuesOnBothSides,
  testConcurrentTargetDeletesAreAttributedOnce,
  testBatchReader,
  testTenantIsolation,
]).catch((error) => {
  console.error(error);
  process.exit(1);
});
