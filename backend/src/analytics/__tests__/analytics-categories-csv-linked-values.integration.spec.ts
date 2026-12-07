import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import { context, csvFile, runSpecs, seedTenant, services, withRollback } from './analytics-test-helpers';

// The linked values in the values file (`analytics-categories-csv.service.ts`), against a real
// database, each test in a transaction rolled back at the end:
// - the export writes `run_build` and `analytics:<code>` for the fields its dimensions fill, blank
//   for a value whose dimension fills none; imported back, it changes nothing and logs nothing;
// - a cell sets or replaces the linked value, `-` removes it, a blank cell keeps it; a row names a
//   value created further down; one history entry per linked value written;
// - each refusal names its row and column, the same at the check and at the load, and nothing is
//   written;
// - a value of another workspace is never named.
// @database-spec (the data source opens in analytics-test-helpers).

const HEADER = 'axis_code;name;run_build;analytics:activity';

/** A tenant whose order dimension fills Run or build and the activity dimension. */
async function seed(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const { axes, values, linked, csv } = services(runner.manager);
  const ctx = context(runner.manager, tenantId);
  const orders = await axes.create({ code: 'orders', name: 'Ordre' }, ctx);
  const activity = await axes.create({ code: 'activity', name: 'Activité' }, ctx);
  const projects = await values.create({ axis_id: activity.id, name: 'Projets' }, null, ctx);
  const operations = await values.create({ axis_id: activity.id, name: 'Exploitation' }, null, ctx);
  const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, null, ctx);
  const order2 = await values.create({ axis_id: orders.id, name: 'OI-200' }, null, ctx);
  const runBuildField = await linked.addField(orders.id, { field: 'run_build' }, ctx);
  const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
  return { tenantId, ctx, axes, values, linked, csv, orders, activity, projects, operations, order1, order2, runBuildField, activityField };
}

/** Each value's linked values by name: `{ 'OI-100': 'run / Projets' }`. */
async function linkState(runner: QueryRunner, tenantId: string): Promise<Record<string, string>> {
  const rows: Array<{ name: string; run_build: string | null; target: string | null }> = await runner.query(
    `SELECT c.name, max(v.run_build) AS run_build, max(t.name) AS target
       FROM analytics_linked_values v
       JOIN analytics_categories c ON c.tenant_id = v.tenant_id AND c.id = v.category_id
       LEFT JOIN analytics_categories t ON t.tenant_id = v.tenant_id AND t.id = v.target_category_id
      WHERE v.tenant_id = $1 GROUP BY c.name ORDER BY c.name`,
    [tenantId],
  );
  return Object.fromEntries(rows.map((row) => [row.name, `${row.run_build ?? '·'} / ${row.target ?? '·'}`]));
}

async function auditCount(runner: QueryRunner, tenantId: string): Promise<number> {
  const [row] = await runner.query(`SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1`, [tenantId]);
  return Number(row.n);
}

async function testExportThenImportChangesNothing() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, values, linked, csv, order1, order2, projects, operations, runBuildField, activityField } = await seed(runner, 'csv-link-round');
    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: projects.id }, ctx);
    // A linked value disabled since it was set: the export writes it, the import keeps it.
    await linked.setValueLink(order2.id, activityField.id, { target_category_id: operations.id }, ctx);
    await values.update(operations.id, { status: 'disabled' }, null, ctx);

    const exported = await csv.exportCsv('data', ctx, 'en');
    const lines = String(exported.content).replace(/^﻿/, '').trim().split(/\r?\n/);
    assert.equal(lines[0], 'axis_code,name,description,status,disabled_at,applies_to,run_build,analytics:activity');
    assert.ok(lines.includes('orders,OI-100,,enabled,,,run,Projets'), lines.join('\n'));
    assert.ok(lines.includes('orders,OI-200,,enabled,,,,Exploitation'), lines.join('\n'));
    assert.ok(lines.includes('activity,Projets,,enabled,,,,'), 'a dimension that fills nothing leaves the columns blank');

    const template = await csv.exportCsv('template', ctx, 'en');
    assert.equal(String(template.content).replace(/^﻿/, '').trim(), lines[0]);

    const before = { links: await linkState(runner, tenantId), audit: await auditCount(runner, tenantId) };
    const result = await csv.importCsv({ file: csvFile(String(exported.content)), dryRun: false, mode: 'enrich' }, ctx);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual({ inserted: result.inserted, updated: result.updated, unchanged: result.unchanged }, { inserted: 0, updated: 0, unchanged: 4 });
    assert.deepEqual({ links: await linkState(runner, tenantId), audit: await auditCount(runner, tenantId) }, before);
  });
}

async function testSetReplaceRemoveKeep() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, linked, csv, order1, order2, projects, runBuildField, activityField } = await seed(runner, 'csv-link-write');
    await linked.setValueLink(order1.id, runBuildField.id, { run_build: 'run' }, ctx);
    await linked.setValueLink(order1.id, activityField.id, { target_category_id: projects.id }, ctx);
    await linked.setValueLink(order2.id, runBuildField.id, { run_build: 'build' }, ctx);
    const audit = await auditCount(runner, tenantId);

    const file = [
      HEADER,
      // Replaces Run or build (any case), keeps the activity (blank cell).
      'orders;OI-100;BUILD;',
      // Removes Run or build, names a value created further down.
      'orders;OI-200;-;Support',
      // A new value with both linked values.
      'orders;OI-300;run;projets',
      'activity;Support;;',
    ].join('\n');
    const dry = await csv.importCsv({ file: csvFile(file), dryRun: true, mode: 'enrich' }, ctx);
    assert.equal(dry.ok, true, JSON.stringify(dry.errors));
    assert.deepEqual(
      { inserted: dry.inserted, updated: dry.updated, unchanged: dry.unchanged, cleared: dry.cleared },
      { inserted: 2, updated: 2, unchanged: 0, cleared: 1 },
    );
    assert.deepEqual(dry.updates?.map((entry) => entry.name), ['OI-100', 'OI-200']);
    assert.equal(await auditCount(runner, tenantId), audit, 'the check writes nothing');

    const loaded = await csv.importCsv({ file: csvFile(file), dryRun: false, mode: 'enrich' }, ctx);
    assert.deepEqual(
      { ok: loaded.ok, inserted: loaded.inserted, updated: loaded.updated, cleared: loaded.cleared },
      { ok: true, inserted: dry.inserted, updated: dry.updated, cleared: dry.cleared },
    );
    assert.deepEqual(await linkState(runner, tenantId), {
      'OI-100': 'build / Projets',
      'OI-200': '· / Support',
      'OI-300': 'run / Projets',
    });
    // History: the two new values, then one entry per linked value set, changed or removed.
    assert.equal(await auditCount(runner, tenantId) - audit, 2 + 5);
    const [history] = await runner.query(
      `SELECT before_json, after_json FROM audit_log
        WHERE tenant_id = $1 AND table_name = 'analytics_categories' AND record_id = $2 AND action = 'update'
        ORDER BY created_at DESC, id DESC LIMIT 1`,
      [tenantId, order2.id],
    );
    assert.equal(history.before_json.run_build, null, 'the last entry of OI-200 sets its activity, Run or build already removed');
    assert.equal(Object.keys(history.after_json.analytics_values).length, 1);

    // The same file again: nothing changes.
    const again = await csv.importCsv({ file: csvFile(file), dryRun: false, mode: 'enrich' }, ctx);
    assert.deepEqual({ updated: again.updated, unchanged: again.unchanged, inserted: again.inserted }, { updated: 0, unchanged: 4, inserted: 0 });
  });
}

async function testRefusalsNameTheirRowTheSameAtCheckAndLoad() {
  await withRollback(async (runner) => {
    const { tenantId, ctx, axes, values, csv, operations } = await seed(runner, 'csv-link-refuse');
    await values.update(operations.id, { status: 'disabled' }, null, ctx);
    await axes.create({ code: 'other', name: 'Autre' }, ctx);
    const file = [
      HEADER,
      'orders;OI-100;maybe;',
      'orders;OI-200;;Inconnue',
      'orders;OI-300;;Exploitation',
      // A value of the order dimension is not a value of the activity dimension.
      'orders;OI-400;;OI-100',
      // The activity dimension fills no field: its cells stay blank.
      'activity;Projets;run;',
      'other;Seule;;Projets',
      // `-` on a value of a dimension that fills nothing removes nothing, and passes.
      'activity;Exploitation;-;',
    ].join('\n');
    const before = { links: await linkState(runner, tenantId), audit: await auditCount(runner, tenantId) };
    const dry = await csv.importCsv({ file: csvFile(file), dryRun: true, mode: 'enrich' }, ctx);
    const load = await csv.importCsv({ file: csvFile(file), dryRun: false, mode: 'enrich' }, ctx);
    assert.equal(dry.ok, false);
    // A dimension column comes back named by its dimension's name (`columnName`), the Run or build column by its own key.
    assert.deepEqual(dry.errors.map(({ row, column, columnName, code, params }) => ({ row, column, columnName, code, params })), [
      { row: 2, column: 'run_build', columnName: undefined, code: 'CSV_ENUM_INVALID', params: { value: 'maybe', allowed: 'run, build' } },
      { row: 3, column: 'analytics:activity', columnName: 'Activité', code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'Inconnue' } },
      { row: 4, column: 'analytics:activity', columnName: 'Activité', code: 'CSV_REFERENCE_DISABLED', params: { value: 'Exploitation' } },
      { row: 5, column: 'analytics:activity', columnName: 'Activité', code: 'CSV_REFERENCE_NOT_FOUND', params: { value: 'OI-100' } },
      { row: 6, column: 'run_build', columnName: undefined, code: 'CSV_DIMENSION_NO_LINK', params: { name: 'Activité' } },
      // The column names the activity dimension, the row's own dimension is the « Autre » one.
      { row: 7, column: 'analytics:activity', columnName: 'Activité', code: 'CSV_DIMENSION_NO_LINK', params: { name: 'Autre' } },
    ]);
    assert.deepEqual(load.errors, dry.errors, 'the load refuses what the check refuses');
    assert.equal(load.ok, false);
    assert.deepEqual({ links: await linkState(runner, tenantId), audit: await auditCount(runner, tenantId) }, before, 'nothing is written');

    // A value of the file refused on its own row is not refused again where another row names it.
    const named = await csv.importCsv({
      file: csvFile(['axis_code;name;status;analytics:activity', 'orders;OI-500;;Nouvelle', 'activity;Nouvelle;maybe;', 'orders;OI-600;;Absente'].join('\n')),
      dryRun: true,
      mode: 'enrich',
    }, ctx);
    assert.deepEqual(named.errors.map(({ row, code }) => [row, code]), [[3, 'CSV_ENUM_INVALID'], [4, 'CSV_REFERENCE_NOT_FOUND']]);
  });
}

async function testAnotherWorkspaceIsNeverNamed() {
  await withRollback(async (runner) => {
    const other = await seed(runner, 'csv-link-other');
    await other.values.create({ axis_id: other.activity.id, name: 'Chez l’autre' }, null, other.ctx);
    const { tenantId, ctx, csv, projects } = await seed(runner, 'csv-link-own');
    const refused = await csv.importCsv({ file: csvFile([HEADER, 'orders;OI-100;;Chez l’autre'].join('\n')), dryRun: true, mode: 'enrich' }, ctx);
    assert.deepEqual(refused.errors.map(({ row, code }) => [row, code]), [[2, 'CSV_REFERENCE_NOT_FOUND']]);
    // Both workspaces hold a value « Projets »: the row names its own.
    const loaded = await csv.importCsv({ file: csvFile([HEADER, 'orders;OI-100;;Projets'].join('\n')), dryRun: false, mode: 'enrich' }, ctx);
    assert.equal(loaded.ok, true, JSON.stringify(loaded.errors));
    const [link] = await runner.query(`SELECT target_category_id FROM analytics_linked_values WHERE tenant_id = $1`, [tenantId]);
    assert.equal(link.target_category_id, projects.id);
    assert.deepEqual(await linkState(runner, other.tenantId), {}, 'the other workspace is untouched');
  });
}

runSpecs('analytics-categories-csv-linked-values.integration.spec', [
  testExportThenImportChangesNothing,
  testSetReplaceRemoveKeep,
  testRefusalsNameTheirRowTheSameAtCheckAndLoad,
  testAnotherWorkspaceIsNeverNamed,
]);
