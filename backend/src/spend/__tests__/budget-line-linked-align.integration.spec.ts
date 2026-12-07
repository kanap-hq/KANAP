import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { QueryRunner } from 'typeorm';
import { context, runSpecs, services } from '../../analytics/__tests__/analytics-test-helpers';
import { applyDataAccess } from '../../data-access/data-access';
import { budgetService } from './budget-lines.fixtures';
import { lineBody, refusal, seedCompany, seedUser } from './cost-center.fixtures';
import { captureAudit, inRolledBackTransaction, seedTenant } from './round-inputs.fixtures';

// "Align on linked values" of the budget lines list (lot B5 of 26.12.2, `budget-line-linked-align.ts`):
// - the case of the acceptance test: the linked values change, no line does, the lines show in the
//   "Linked values" check; aligned on the dimension alone, they take the new value, run or build
//   stays, and the check counts fewer lines;
// - a field that expects a value takes it, empty or held; a value without a linked value for the
//   field leaves it as it is; the fields not ticked are not written;
// - a disabled linked value, or one for the other type of line, is neither written nor counted; a
//   CAPEX line is aligned as an OPEX one;
// - the dry run writes nothing and lists the changes by line; a write after the linked values
//   changed is refused (409), as one with a field of another workspace (400);
// - one audit row per line, field by field;
// - a limited person: a line read only is named and left, a line outside the access is counted, unnamed.

async function seed(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, `la-${tag}`);
  const company = await seedCompany(runner, tenantId, `Align ${tag}`);
  const { axes, values, linked } = services(runner.manager);
  const ctx = context(runner.manager, tenantId);
  const orders = await axes.create({ code: 'orders', name: 'Orders' }, ctx);
  const activity = await axes.create({ code: 'activity', name: 'Activity' }, ctx);
  const projects = await values.create({ axis_id: activity.id, name: 'Projects' }, null, ctx);
  const operations = await values.create({ axis_id: activity.id, name: 'Operations' }, null, ctx);
  const assets = await values.create({ axis_id: activity.id, name: 'Assets', applies_to: 'capex' } as any, null, ctx);
  const order1 = await values.create({ axis_id: orders.id, name: 'OI-100' }, null, ctx);
  const order2 = await values.create({ axis_id: orders.id, name: 'OI-200' }, null, ctx);
  const order3 = await values.create({ axis_id: orders.id, name: 'OI-300' }, null, ctx);
  const runBuild = await linked.addField(orders.id, { field: 'run_build' }, ctx);
  const activityField = await linked.addField(orders.id, { field: 'dimension', target_axis_id: activity.id }, ctx);
  // OI-100: run, Projects. OI-200: no run or build, Operations. OI-300: build, Assets (CAPEX lines only).
  await linked.setValueLink(order1.id, runBuild.id, { run_build: 'run' }, ctx);
  await linked.setValueLink(order1.id, activityField.id, { target_category_id: projects.id }, ctx);
  await linked.setValueLink(order2.id, activityField.id, { target_category_id: operations.id }, ctx);
  await linked.setValueLink(order3.id, runBuild.id, { run_build: 'build' }, ctx);
  await linked.setValueLink(order3.id, activityField.id, { target_category_id: assets.id }, ctx);
  const audit = captureAudit();
  const service = budgetService(runner, audit);
  const line = async (name: string, extra: Record<string, unknown>, nature: 'opex' | 'capex' = 'opex', companyRef = company) => (await service.create(
    { nature, ...lineBody(nature, name, { product_name: name, paying_company_id: companyRef.companyId, account_id: companyRef.accountId, ...extra }) },
    undefined, { manager: runner.manager },
  )).id as string;
  const link = (fieldId: string, valueId: string, body: Record<string, unknown>) => linked.setValueLink(valueId, fieldId, body, ctx);
  return {
    tenantId, company, orders, activity, projects, operations, assets, order1, order2, order3, runBuild, activityField, audit, service, line, link,
  };
}

type Seeded = Awaited<ReturnType<typeof seed>>;

async function held(runner: QueryRunner, s: Seeded, itemId: string) {
  const [row] = await runner.query(`SELECT run_build FROM spend_items WHERE tenant_id = $1 AND id = $2`, [s.tenantId, itemId]);
  const rows: Array<{ axis_id: string; category_id: string }> = await runner.query(
    `SELECT axis_id::text AS axis_id, category_id::text AS category_id FROM spend_item_analytics_values WHERE tenant_id = $1 AND item_id = $2`,
    [s.tenantId, itemId],
  );
  return { run_build: row?.run_build ?? null, activity: rows.find((value) => value.axis_id === s.activity.id)?.category_id ?? null };
}

/** The lines the "Linked values" check counts, among `ids` (the list's "To check" column, the tile's count). */
async function linkedToCheck(runner: QueryRunner, s: Seeded, ids: string[]): Promise<number> {
  return (await s.service.countLinesToCheck(ids, { manager: runner.manager })).checks.linked_values ?? 0;
}

async function testAcceptanceCase() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'case');
    const a = await s.line('Alpha', { analytics_values: { [s.orders.id]: s.order1.id } });
    const b = await s.line('Beta', { analytics_values: { [s.orders.id]: s.order1.id } });
    assert.deepEqual(await held(runner, s, a), { run_build: 'run', activity: s.projects.id }, 'filled at creation');
    assert.equal(await linkedToCheck(runner, s, [a, b]), 0);

    // The linked value of OI-100 changes: no line changes, both show in the check.
    await s.link(s.activityField.id, s.order1.id, { target_category_id: s.operations.id });
    assert.deepEqual(await held(runner, s, a), { run_build: 'run', activity: s.projects.id }, 'no line written by the setting');
    assert.equal(await linkedToCheck(runner, s, [a, b]), 2);
    // Run or build is set by hand to build on Beta: a difference the alignment on the dimension leaves.
    await s.service.update(b, { run_build: 'build' }, undefined, { manager: runner.manager });

    const request = { ids: [a, b], fields: [s.activityField.id] };
    const count: any = await s.service.alignLinkedValues({ ...request, dry_run: true }, undefined, { manager: runner.manager });
    assert.deepEqual([count.rows, count.changes, count.unchanged, count.refused], [2, 2, 0, {}]);
    assert.deepEqual(count.fields, { [s.activityField.id]: 2 }, 'per field, the lines that change');
    const [first] = count.lines;
    assert.match(first.ref, /^BL-\d+$/);
    assert.deepEqual([first.name, first.nature, first.changes.map((change: any) => [change.field, change.target_axis_name, change.before_name, change.after_name])],
      ['Alpha', 'opex', [['dimension', 'Activity', 'Projects', 'Operations']]], 'line by line: reference, name, field, before, after');
    assert.deepEqual(count.left, []);
    assert.deepEqual(await held(runner, s, a), { run_build: 'run', activity: s.projects.id }, 'the dry run writes nothing');

    s.audit.entries.length = 0;
    const written: any = await s.service.alignLinkedValues(
      { ...request, as_of: count.as_of, expected_rows: count.rows, fingerprint: count.fingerprint }, undefined, { manager: runner.manager },
    );
    assert.deepEqual([written.changed, written.fields], [2, { [s.activityField.id]: 2 }]);
    assert.equal(written.lines, undefined, 'the write answers its counts');
    assert.deepEqual(await held(runner, s, a), { run_build: 'run', activity: s.operations.id });
    assert.deepEqual(await held(runner, s, b), { run_build: 'build', activity: s.operations.id }, 'run or build not ticked: kept');
    assert.equal(await linkedToCheck(runner, s, [a, b]), 0, 'the check counts fewer lines');
    // One audit row per line, field by field.
    const rows = s.audit.entries.filter((entry: any) => entry.action === 'update' && entry.recordId === b) as any[];
    assert.equal(rows.length, 1, 'one history entry per line');
    assert.deepEqual([rows[0].before?.analytics_values?.[s.activity.id], rows[0].after?.analytics_values?.[s.activity.id]], [s.projects.id, s.operations.id]);
    assert.equal(rows[0].after?.run_build, rows[0].before?.run_build, 'run or build left alone');
  });
}

async function testFieldRules() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'rules');
    // Empty fields, held fields, and a value without a linked run or build (OI-200).
    const empty = await s.line('Empty', { run_build: null, analytics_values: { [s.orders.id]: s.order1.id, [s.activity.id]: null } });
    const held2 = await s.line('Held', { run_build: 'build', analytics_values: { [s.orders.id]: s.order1.id, [s.activity.id]: s.operations.id } });
    const noRunBuild = await s.line('No run or build', { run_build: 'run', analytics_values: { [s.orders.id]: s.order2.id, [s.activity.id]: s.projects.id } });
    const version = async (id: string) => Number((await runner.query(`SELECT row_version FROM spend_items WHERE tenant_id = $1 AND id = $2`, [s.tenantId, id]))[0].row_version);
    const before = { held: await version(held2), noRunBuild: await version(noRunBuild) };
    const done: any = await s.service.alignLinkedValues({ ids: [empty, held2, noRunBuild], fields: [s.runBuild.id, s.activityField.id] }, undefined, { manager: runner.manager });
    // As the update of one line from its page: one more version per statement that changes it (the
    // line's columns, then its dimension values).
    const twin = await s.line('Twin', { run_build: 'build', analytics_values: { [s.orders.id]: s.order1.id, [s.activity.id]: s.operations.id } });
    const twinBefore = await version(twin);
    await s.service.update(twin, { run_build: 'run', analytics_values: { [s.activity.id]: s.projects.id } }, undefined, { manager: runner.manager });
    assert.equal((await version(twin)) - twinBefore, 2, 'the update of one line: its columns, then its dimension values');
    assert.equal((await version(held2)) - before.held, 2, 'run or build and a dimension: as the update of one line');
    assert.equal((await version(noRunBuild)) - before.noRunBuild, 1, 'a dimension alone: one more version');
    assert.deepEqual([done.changed, done.fields], [3, { [s.runBuild.id]: 2, [s.activityField.id]: 3 }]);
    assert.deepEqual(await held(runner, s, empty), { run_build: 'run', activity: s.projects.id }, 'empty fields filled');
    assert.deepEqual(await held(runner, s, held2), { run_build: 'run', activity: s.projects.id }, 'held fields replaced');
    assert.deepEqual(await held(runner, s, noRunBuild), { run_build: 'run', activity: s.operations.id }, 'no linked run or build: kept, never emptied');
    const again: any = await s.service.alignLinkedValues({ ids: [empty, held2], fields: [s.runBuild.id], dry_run: true }, undefined, { manager: runner.manager });
    assert.deepEqual([again.changes, again.unchanged], [0, 2], 'lines already aligned: counted unchanged');
  });
}

async function testDisabledAndNatures() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'natures');
    const opex = await s.line('Opex', { run_build: null, analytics_values: { [s.orders.id]: s.order3.id, [s.activity.id]: null } });
    const capex = await s.line('Capex', { analytics_values: { [s.orders.id]: s.order3.id, [s.activity.id]: null } }, 'capex');
    const disabled = await s.line('Disabled', { run_build: 'build', analytics_values: { [s.orders.id]: s.order1.id, [s.activity.id]: s.operations.id } });
    await runner.query(`UPDATE analytics_categories SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.projects.id]);
    const count: any = await s.service.alignLinkedValues({ ids: [opex, capex, disabled], fields: [s.runBuild.id, s.activityField.id], dry_run: true }, undefined, { manager: runner.manager });
    const byName = Object.fromEntries(count.lines.map((line: any) => [line.name, line.changes.map((change: any) => change.field)]));
    assert.deepEqual(byName.Opex, ['run_build'], 'Assets is for CAPEX lines: not written on an OPEX line');
    assert.deepEqual(byName.Disabled, ['run_build'], 'a disabled linked value: neither written nor counted');
    const capexLine = count.lines.find((line: any) => line.nature === 'capex');
    assert.deepEqual(capexLine?.changes.map((change: any) => change.after_name ?? change.after), ['Assets'], 'a CAPEX line takes its linked value (its run or build already matches)');
    await s.service.alignLinkedValues({ ids: [opex, capex, disabled], fields: [s.runBuild.id, s.activityField.id] }, undefined, { manager: runner.manager });
    assert.deepEqual(await held(runner, s, opex), { run_build: 'build', activity: null });
    assert.equal((await held(runner, s, capex)).activity, s.assets.id);
    assert.deepEqual(await held(runner, s, disabled), { run_build: 'run', activity: s.operations.id });
  });
}

async function testConfirmation() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'confirm');
    const a = await s.line('Alpha', { analytics_values: { [s.orders.id]: s.order1.id } });
    await s.link(s.activityField.id, s.order1.id, { target_category_id: s.operations.id });
    const body = { all: true, filters: {}, fields: [s.activityField.id] };
    const count: any = await s.service.alignLinkedValues({ ...body, dry_run: true }, undefined, { manager: runner.manager });
    assert.equal(count.changes, 1);
    // The linked value changes again after the count: the lines would take another value.
    await s.link(s.activityField.id, s.order1.id, { target_category_id: s.assets.id });
    const stale = await refusal(runner, () => s.service.alignLinkedValues(
      { ...body, as_of: count.as_of, expected_rows: count.rows, fingerprint: count.fingerprint }, undefined, { manager: runner.manager },
    ));
    assert.equal((stale as any).response?.code, 'bulk_list_changed', 'a stale fingerprint refuses the write');
    assert.equal((await held(runner, s, a)).activity, s.projects.id, 'nothing written');
    assert.match((await refusal(runner, () => s.service.alignLinkedValues({ ids: [a], fields: [] }, undefined, { manager: runner.manager }))).message, /at least one linked field/);
    const foreign = await refusal(runner, () => s.service.alignLinkedValues({ ids: [a], fields: [s.orders.id] }, undefined, { manager: runner.manager }));
    assert.match(foreign.message, /linked fields of this workspace/);
    assert.equal((foreign as any).response?.code, 'linked_fields_changed', 'coded: the dialog says it in plain words');
  });
}

async function testHeldValueChanged() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'held');
    const third = await services(runner.manager).values.create({ axis_id: s.activity.id, name: 'Third' }, null, context(runner.manager, s.tenantId));
    const a = await s.line('Alpha', { analytics_values: { [s.orders.id]: s.order1.id } });
    await s.link(s.activityField.id, s.order1.id, { target_category_id: s.operations.id });
    const body = { ids: [a], fields: [s.activityField.id] };
    const count: any = await s.service.alignLinkedValues({ ...body, dry_run: true }, undefined, { manager: runner.manager });
    assert.deepEqual(count.lines[0].changes.map((change: any) => [change.before_name, change.after_name]), [['Projects', 'Operations']]);
    // Someone puts another value on the line after the count: the write would overwrite a value the
    // count never showed, so it is refused whole.
    await s.service.update(a, { analytics_values: { [s.activity.id]: third.id } }, undefined, { manager: runner.manager });
    const stale = await refusal(runner, () => s.service.alignLinkedValues(
      { ...body, as_of: count.as_of, expected_rows: count.rows, fingerprint: count.fingerprint }, undefined, { manager: runner.manager },
    ));
    assert.equal((stale as any).response?.code, 'bulk_list_changed', 'a value held since the count refuses the write');
    assert.equal((await held(runner, s, a)).activity, third.id, 'nothing written');
  });
}

async function testTargetDimension() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'target');
    const a = await s.line('Alpha', { analytics_values: { [s.orders.id]: s.order1.id, [s.activity.id]: null } });
    const request = { ids: [a], fields: [s.activityField.id] };
    const expect0 = async (why: string) => {
      const count: any = await s.service.alignLinkedValues({ ...request, dry_run: true }, undefined, { manager: runner.manager });
      assert.deepEqual([count.changes, count.unchanged, count.fields, count.lines], [0, 1, {}, []], `${why}: nothing counted`);
      const done: any = await s.service.alignLinkedValues(request, undefined, { manager: runner.manager });
      assert.deepEqual([done.changed, done.fields], [0, {}], `${why}: nothing written`);
      assert.equal((await held(runner, s, a)).activity, null, `${why}: the field stays empty`);
    };
    // The dimension filled is disabled.
    await runner.query(`UPDATE analytics_axes SET status = 'disabled', disabled_at = now() - interval '1 day' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.activity.id]);
    await expect0('a disabled dimension filled');
    // Enabled again, for CAPEX lines only: an OPEX line is left alone.
    await runner.query(`UPDATE analytics_axes SET status = 'enabled', disabled_at = NULL, applies_to = 'capex' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, s.activity.id]);
    await expect0('a dimension filled for the other type of line');
  });
}

async function testLimitedPerson() {
  await inRolledBackTransaction(async (runner) => {
    const s = await seed(runner, 'limited');
    const readOnly = await seedCompany(runner, s.tenantId, 'Read only company', 6100);
    const outside = await seedCompany(runner, s.tenantId, 'Outside company', 6200);
    const mine = await s.line('Mine', { analytics_values: { [s.orders.id]: s.order1.id } });
    const read = await s.line('Read only', { analytics_values: { [s.orders.id]: s.order1.id } }, 'opex', readOnly);
    await s.link(s.activityField.id, s.order1.id, { target_category_id: s.operations.id });
    // Created after the change of the linked value: already aligned. Reached, it would count as
    // unchanged; out of the person's access, it is not reached and counts as an unknown id does.
    const hidden = await s.line('Hidden', { analytics_values: { [s.orders.id]: s.order1.id } }, 'opex', outside);
    assert.equal((await held(runner, s, hidden)).activity, s.operations.id);
    const userId = await seedUser(runner, s.tenantId, `align-${s.tenantId.slice(0, 8)}@example.com`);
    await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, userId]);
    for (const [companyId, access] of [[s.company.companyId, 'edit'], [readOnly.companyId, 'read']]) {
      await runner.query(
        `INSERT INTO user_data_access_nodes (tenant_id, user_id, node_type, company_id, cost_center_id, access) VALUES ($1, $2, 'company', $3, NULL, $4)`,
        [s.tenantId, userId, companyId, access],
      );
    }
    assert.equal(await applyDataAccess(runner, userId), 'limited');
    const unknown = '00000000-0000-4000-8000-000000000001';
    const body = { ids: [mine, read, hidden, unknown], fields: [s.activityField.id] };
    const count: any = await s.service.alignLinkedValues({ ...body, dry_run: true }, userId, { manager: runner.manager });
    assert.deepEqual([count.rows, count.changes, count.unchanged, count.refused], [4, 1, 0, { not_found: 2, read_only: 1 }],
      'the hidden line counts as the unknown id: not reached');
    assert.deepEqual(count.left.map((line: any) => [line.name, line.reason]), [['Read only', 'read_only']], 'the line read only is named; the hidden one is not');
    assert.equal(JSON.stringify(count).includes(hidden), false, 'nothing of the hidden line');
    const done: any = await s.service.alignLinkedValues(body, userId, { manager: runner.manager });
    assert.equal(done.changed, 1);
    assert.equal((await held(runner, s, mine)).activity, s.operations.id);
    assert.equal((await held(runner, s, read)).activity, s.projects.id, 'the line read only is not written');
  });
}

runSpecs('budget-line-linked-align.integration.spec', [
  testAcceptanceCase, testFieldRules, testDisabledAndNatures, testConfirmation, testHeldValueChanged, testTargetDimension, testLimitedPerson,
]).catch((err) => {
  console.error(err);
  process.exit(1);
});
